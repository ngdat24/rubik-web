import { compileMove, Cube, FACE_NAMES, parseMove } from '@rubik/engine';
import { ollPreset, recognizeOLL } from './oll.js';
import { OLL_CASES } from './protocol.js';
import type { OLLCase, OLLStep } from './protocol.js';
import { formatViewMove } from './view-notation.js';
import type { ViewFaces } from './view-notation.js';

export type OLLPosition = ReturnType<typeof recognizeOLL>;

export const OLL_EDGE_CASES: readonly OLLCase[] = ['edge_dot', 'edge_l', 'edge_line'];
export const OLL_CORNER_CASES: readonly OLLCase[] = [
  'corner_sune',
  'corner_antisune',
  'corner_h',
  'corner_pi',
  'corner_u',
  'corner_t',
  'corner_l',
];

/**
 * 3x3 top-face visual pattern (1 = top color facing up, 0 = not facing up)
 * for compact visual recognition badges in the case selector.
 */
export const OLL_CASE_MINI_GRID: Readonly<Record<OLLCase, readonly number[]>> = {
  edge_dot:        [0, 0, 0, 0, 1, 0, 0, 0, 0],
  edge_l:          [0, 1, 0, 1, 1, 0, 0, 0, 0],
  edge_line:       [0, 0, 0, 1, 1, 1, 0, 0, 0],
  corner_sune:     [0, 1, 0, 1, 1, 1, 1, 1, 0],
  corner_antisune: [0, 1, 1, 1, 1, 1, 0, 1, 0],
  corner_h:        [0, 1, 0, 1, 1, 1, 0, 1, 0],
  corner_pi:       [0, 1, 0, 1, 1, 1, 0, 1, 0],
  corner_u:        [1, 1, 1, 1, 1, 1, 0, 1, 0],
  corner_t:        [0, 1, 1, 1, 1, 1, 0, 1, 1],
  corner_l:        [1, 1, 0, 1, 1, 1, 0, 1, 1],
};

/**
 * Build a complete OLL practice scramble (already includes `z2` — do NOT add extra `z2`).
 * Optionally avoids repeating the previous AUF when re-rolling the same case.
 */
export function buildOLLPracticeScramble(
  caseId: OLLCase,
  opts?: { auf?: number | undefined; avoidAuf?: number | undefined; random?: (() => number) | undefined },
): { caseId: OLLCase; auf: number; scramble: string[] } {
  const rng = opts?.random ?? Math.random;
  let auf = opts?.auf;
  if (auf === undefined) {
    if (opts?.avoidAuf !== undefined && opts.avoidAuf >= 0 && opts.avoidAuf <= 3) {
      const choices = [0, 1, 2, 3].filter(v => v !== opts.avoidAuf);
      auf = choices[Math.floor(rng() * choices.length)]!;
    } else {
      auf = Math.floor(rng() * 4);
    }
  }
  return { caseId, auf, scramble: ollPreset(caseId, auf) };
}

/** Pick a random OLL case from the chosen group with a random U orientation (0..3). */
export function generateRandomOLLPractice(
  group: 'all' | 'edges' | 'corners' = 'all',
  random: () => number = Math.random,
): { caseId: OLLCase; auf: number; scramble: string[] } {
  const pool = group === 'edges' ? OLL_EDGE_CASES : group === 'corners' ? OLL_CORNER_CASES : OLL_CASES;
  const caseId = pool[Math.floor(random() * pool.length)]!;
  return buildOLLPracticeScramble(caseId, { random });
}

/** OLL lesson is complete only when both F2L and OLL are solved. */
export function isOLLComplete(position: OLLPosition): boolean {
  return position.f2lSolved && position.ollSolved;
}

/**
 * Decide whether entering OLL should carry over the current cube state.
 * - From the F2L completion button (`keepSolvedCube = true`): always preserve the
 *   current state whenever F2L is solved, even if the cube is already solved or OLL is skipped.
 * - From Learning Hub (`keepSolvedCube = false`): carry over only unfinished OLL states
 *   with F2L solved; otherwise open a fresh practice case so the user can practice.
 */
export function shouldCarryOverToOLL(
  cube: Cube,
  targetCenter = 0,
  frontCenter = 2,
  keepSolvedCube = false,
): boolean {
  const rec = recognizeOLL(cube.state, targetCenter, frontCenter);
  if (!rec.f2lSolved) return false;
  return keepSolvedCube || (!cube.isSolved() && !rec.ollSolved);
}

export interface OLLPlanState {
  step: OLLStep;
  /** Remaining moves to execute from the current cube state. */
  remaining: string[];
  /** Number of original step moves already completed. */
  completedCount: number;
  /** Current sticker indices of the misoriented top-color stickers being tracked. */
  focus: number[];
  /** Fixed destination sticker indices on the top face. */
  target: number[];
  /** Snapshot of the cube state before the next expected move. */
  expectedFromCube: Cube;
}

export function createOLLPlanState(step: OLLStep, baseCube: Cube): OLLPlanState {
  return {
    step,
    remaining: step.moves.slice(),
    completedCount: 0,
    focus: step.focus.slice(),
    target: step.target.slice(),
    expectedFromCube: baseCube.clone(),
  };
}

function advanceStickers(stickers: readonly number[], move: string): number[] {
  const perm = compileMove(parseMove(move, 3), 3);
  return stickers.map(i => perm[i]!);
}

/**
 * Advance the active OLL plan when the player applies a move.
 * Preserves guidance mid-algorithm even while F2L is temporarily open,
 * supports half-turn splits (X2 -> X + X), and returns undefined on deviation.
 */
export function advanceOLLPlan(plan: OLLPlanState, appliedMove: string, nowCube: Cube): OLLPlanState | undefined {
  const expected = plan.remaining[0];
  if (!expected) return undefined;

  if (plan.expectedFromCube.clone().applyMove(expected).equals(nowCube)) {
    return {
      step: plan.step,
      remaining: plan.remaining.slice(1),
      completedCount: plan.completedCount + 1,
      focus: advanceStickers(plan.focus, appliedMove),
      target: plan.target.slice(),
      expectedFromCube: nowCube.clone(),
    };
  }

  if (expected.endsWith('2')) {
    const face = expected[0]!;
    for (const half of [face, face + "'"]) {
      if (plan.expectedFromCube.clone().applyMove(half).equals(nowCube)) {
        return {
          step: plan.step,
          remaining: [half, ...plan.remaining.slice(1)],
          completedCount: plan.completedCount,
          focus: advanceStickers(plan.focus, appliedMove),
          target: plan.target.slice(),
          expectedFromCube: nowCube.clone(),
        };
      }
    }
  }

  return undefined;
}

/**
 * Compute 3D highlight & arrow sticker sets for an OLL step.
 */
export function ollMoveHighlights(
  move: string | undefined,
  focus: readonly number[],
  target: readonly number[],
): { highlight: number[]; target: number[]; arrowFrom: number[]; arrowTo: number[] } {
  const allFrom = focus.slice();
  const allTo = target.slice();
  if (!move) {
    return { highlight: allFrom, target: allTo, arrowFrom: allFrom, arrowTo: allTo };
  }
  const perm = compileMove(parseMove(move, 3), 3);
  const movedFrom = allFrom.filter(i => perm[i] !== i);
  if (movedFrom.length > 0) {
    return {
      highlight: allFrom,
      target: movedFrom.map(i => perm[i]!),
      arrowFrom: movedFrom,
      arrowTo: movedFrom.map(i => perm[i]!),
    };
  }
  return { highlight: allFrom, target: allTo, arrowFrom: allFrom, arrowTo: allTo };
}

/** Format a clockwise setup turn count (0..3) about `topFace` for display in the active view. */
export function formatAufTurn(topFace: number, turns: number, lang: 'vi' | 'en', faces?: ViewFaces): string {
  if (turns === 0) return lang === 'vi' ? 'Giữ nguyên' : 'No turn';
  const face = FACE_NAMES[topFace] ?? 'U';
  const suffix = ['', '', '2', "'"][turns] ?? '';
  return formatViewMove(face + suffix, faces);
}

/** Format all equivalent U-setup orientations (e.g. "Giữ nguyên · U2") in the active view. */
export function formatEquivalentAufList(
  equivalentAufs: readonly number[],
  topFace: number,
  lang: 'vi' | 'en',
  faces?: ViewFaces,
): string {
  return equivalentAufs.map(t => formatAufTurn(topFace, t, lang, faces)).join(' · ');
}
