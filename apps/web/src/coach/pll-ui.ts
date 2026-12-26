import { compileMove, Cube, parseMove } from '@rubik/engine';
import { pllPreset, recognizePLL } from './pll.js';
import { PLL_CASES } from './protocol.js';
import type { PLLCase, PLLStep } from './protocol.js';

export type PLLPosition = ReturnType<typeof recognizePLL>;

export const PLL_CORNER_CASES: readonly PLLCase[] = ['corner_adjacent', 'corner_diagonal'];
export const PLL_EDGE_CASES: readonly PLLCase[] = ['edge_ua', 'edge_ub', 'edge_h', 'edge_z'];
export const PLL_AUF_CASES: readonly PLLCase[] = ['auf_only'];

/** Compact symbolic badge for each PLL case showing headlights, bar, or swap pattern. */
export const PLL_CASE_GLYPH: Readonly<Record<PLLCase, string>> = {
  corner_adjacent: '▪▪',
  corner_diagonal: '✕',
  edge_ua: '↺',
  edge_ub: '↻',
  edge_h: '✛',
  edge_z: '⇄',
  auf_only: 'U',
};

/**
 * Default combined PLL scramble (already includes `z2` — do NOT add extra `z2`)
 * that goes through all 3 phases: corners -> edges -> AUF -> solved.
 */
export function defaultFullPLLScramble(): string[] {
  return [...pllPreset('edge_ua', 0, 1), ...pllPreset('corner_adjacent', 0).slice(1)];
}

/**
 * Build a complete PLL practice scramble (already includes `z2`).
 * Optionally avoids repeating the previous U rotation on repeated clicks.
 */
export function buildPLLPracticeScramble(
  caseId: PLLCase,
  opts?: { rotation?: number | undefined; offset?: number | undefined; avoidRotation?: number | undefined; random?: (() => number) | undefined },
): { caseId: PLLCase; rotation: number; scramble: string[] } {
  const rng = opts?.random ?? Math.random;
  const pool = caseId === 'auf_only' ? [1, 2, 3] : [0, 1, 2, 3];
  let rotation = opts?.rotation;
  if (rotation === undefined) {
    const filtered = opts?.avoidRotation !== undefined ? pool.filter(v => v !== opts.avoidRotation) : pool;
    const choices = filtered.length ? filtered : pool;
    rotation = choices[Math.floor(rng() * choices.length)]!;
  }
  const offset = caseId === 'auf_only' ? 0 : (opts?.offset ?? Math.floor(rng() * 4));
  return { caseId, rotation, scramble: pllPreset(caseId, rotation, offset) };
}

/** Generate a random PLL practice position for a full 2-look+AUF run or a specific group. */
export function generateRandomPLLPractice(
  group: 'full' | 'corners' | 'edges' | 'auf' | 'all' = 'full',
  random: () => number = Math.random,
): { caseId?: PLLCase; rotation: number; scramble: string[] } {
  if (group === 'full') {
    for (let attempt = 0; attempt < 16; attempt++) {
      const corner = PLL_CORNER_CASES[Math.floor(random() * PLL_CORNER_CASES.length)]!;
      const edge = PLL_EDGE_CASES[Math.floor(random() * PLL_EDGE_CASES.length)]!;
      const offset = 1 + Math.floor(random() * 3);
      const rotation = Math.floor(random() * 4);
      const scramble = [...pllPreset(edge, 0, offset), ...pllPreset(corner, rotation).slice(1)];
      const rec = recognizePLL(new Cube(3).applyMoves(scramble).state, 0, 2);
      if (rec.f2lSolved && rec.ollSolved && rec.phase === 'corners') {
        return { rotation, scramble };
      }
    }
    return { rotation: 0, scramble: defaultFullPLLScramble() };
  }
  const pool: readonly PLLCase[] = group === 'corners'
    ? PLL_CORNER_CASES
    : group === 'edges'
      ? PLL_EDGE_CASES
      : group === 'auf'
        ? PLL_AUF_CASES
        : [...PLL_CASES, 'auf_only'];
  const caseId = pool[Math.floor(random() * pool.length)]!;
  return buildPLLPracticeScramble(caseId, { random });
}

/**
 * Decide whether entering PLL should carry over the current cube state.
 * - From OLL completion button (`keepSolvedCube = true`): always preserve the current
 *   state whenever F2L + OLL are solved, even if the cube is already solved (skip correctly).
 * - From Learning Hub (`keepSolvedCube = false`): carry over unfinished PLL/AUF states
 *   with F2L + OLL solved; otherwise open the combined default practice scramble.
 */
export function shouldCarryOverToPLL(
  cube: Cube,
  targetCenter = 0,
  frontCenter = 2,
  keepSolvedCube = false,
): boolean {
  const rec = recognizePLL(cube.state, targetCenter, frontCenter);
  if (!rec.f2lSolved || !rec.ollSolved) return false;
  return keepSolvedCube || !cube.isSolved();
}

export interface PLLPlanState {
  step: PLLStep;
  /** Remaining moves to execute from the current cube state. */
  remaining: string[];
  /** Number of original step moves already completed. */
  completedCount: number;
  /** Current sticker indices of the tracked side stickers. */
  focus: number[];
  /** Fixed destination sticker indices after the step completes. */
  target: number[];
  /** Snapshot of the cube state before the next expected move. */
  expectedFromCube: Cube;
}

export function createPLLPlanState(step: PLLStep, baseCube: Cube): PLLPlanState {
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
 * Advance the active PLL plan when the player applies a move.
 * Preserves guidance mid-algorithm even while F2L/OLL/centers are temporarily shifted
 * (including M/E/S slice turns in H-perm and Z-perm), supports half-turn splits,
 * and returns undefined on deviation.
 */
export function advancePLLPlan(plan: PLLPlanState, appliedMove: string, nowCube: Cube): PLLPlanState | undefined {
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

/** Compute 3D highlight & arrow sticker sets for a PLL step. */
export function pllMoveHighlights(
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
