import { compileMove, Cube, parseMove } from '@rubik/engine';
import { recognizeF2L } from './f2l-recognition.js';
import type { F2LStep } from './protocol.js';

export type CoachLessonKind = 'cross' | 'f2l';
export type F2LPosition = ReturnType<typeof recognizeF2L>;
export type F2LSlotView = F2LPosition['slots'][number];
export type F2LCaseType = F2LSlotView['caseType'];
export type F2LReason = F2LStep['evidence'][number]['reason'];

export interface F2LPreset {
  id: 'top' | 'slot';
  moves: string[];
  goal?: string;
}

const Z2_MAP: Record<string, string> = { U: 'D', D: 'U', F: 'F', B: 'B', L: 'R', R: 'L' };

/** Convert white-down (post-z2) F2L setup moves into pre-z2 scrambleMoves so userMoves starts cleanly at ['z2']. */
export function f2lMovesToScramble(whiteDownMoves: readonly string[]): string[] {
  return whiteDownMoves
    .filter(m => m !== 'z2')
    .map(m => (Z2_MAP[m[0]!] ?? m[0]!) + m.slice(1));
}

/**
 * Freeze a carried-over history (e.g. from Cross completion or direct handoff)
 * as the F2L starting scramble with empty `userMoves`, preserving rotations,
 * slice moves, and F5 reload fidelity while preventing Undo/Restart from
 * crossing back into the pre-F2L history.
 */
export function f2lCarryOverHistory(
  scrambleMoves: readonly string[],
  userMoves: readonly string[],
): { scramble: string[]; moves: string[] } {
  return {
    scramble: [...scrambleMoves, ...userMoves],
    moves: [],
  };
}

/**
 * Whether an F2L session uses a pre-z2 scramble whose initial `userMoves[0]`
 * is the synthetic `'z2'` orientation move (presets, generated cases, and
 * legacy saved records), as opposed to a carried-over history where the
 * starting orientation is already baked into `scrambleMoves`.
 */
export function f2lNeedsInitialZ2(
  scrambleMoves: readonly string[],
  userMoves: readonly string[],
  targetCenter = 0,
): boolean {
  if (userMoves[0] !== 'z2') return false;
  if (scrambleMoves.some(m => /^[xyz]/.test(m))) return false;
  return new Cube(3).applyMoves(scrambleMoves).state[4] === targetCenter;
}

/** Starting `userMoves` to use when restarting the current F2L session. */
export function f2lRestartMoves(
  scrambleMoves: readonly string[],
  userMoves: readonly string[],
  targetCenter = 0,
): string[] {
  return f2lNeedsInitialZ2(scrambleMoves, userMoves, targetCenter) ? ['z2'] : [];
}

/** Valid CFOP (white-down) F2L starter positions with Cross already solved. */
export const F2L_PRESETS: Record<F2LPreset['id'], F2LPreset> = {
  top: { id: 'top', moves: f2lMovesToScramble(['R', "U'", "R'"]), goal: '0:24' },
  slot: { id: 'slot', moves: f2lMovesToScramble(['R', 'U', "R'", "L'", "U'", 'L']), goal: '0:24' },
};

const SAFE_F2L_TRIGGERS: readonly (readonly string[])[] = [
  ['U'], ["U'"], ['U2'],
  ['R', 'U', "R'"], ['R', "U'", "R'"], ['R', 'U2', "R'"],
  ["L'", 'U', 'L'], ["L'", "U'", 'L'], ["L'", 'U2', 'L'],
  ["F'", 'U', 'F'], ["F'", "U'", 'F'], ["F'", 'U2', 'F'],
  ['B', 'U', "B'"], ['B', "U'", "B'"], ['B', 'U2', "B'"],
];

/**
 * Generate a legal F2L practice sequence (always starting with z2 so white is on D)
 * where Cross is solved and at least one F2L pair is unsolved.
 */
export function generateF2LPracticeMoves(random: () => number = Math.random): string[] {
  for (let attempt = 0; attempt < 24; attempt++) {
    const whiteDown: string[] = [];
    const count = 4 + Math.floor(random() * 4);
    for (let i = 0; i < count; i++) {
      const trig = SAFE_F2L_TRIGGERS[Math.floor(random() * SAFE_F2L_TRIGGERS.length)]!;
      whiteDown.push(...trig);
    }
    const scramble = f2lMovesToScramble(whiteDown);
    const cube = new Cube(3).applyMoves([...scramble, 'z2']);
    const rec = recognizeF2L(cube.state, 0);
    if (rec.crossSolved && !rec.f2lSolved) return scramble;
  }
  return F2L_PRESETS.slot.moves.slice();
}

export interface F2LPlanState {
  step: F2LStep;
  /** Remaining moves to execute from the current cube state. */
  remaining: string[];
  /** Number of original step moves already completed (for evidence cluster tracking). */
  completedCount: number;
  /** Current corner sticker indices (length 3, color-ordered). */
  corner: number[];
  /** Current edge sticker indices (length 2, color-ordered). */
  edge: number[];
  /** Target corner sticker indices (length 3). */
  targetCorner: number[];
  /** Target edge sticker indices (length 2). */
  targetEdge: number[];
  /** Snapshot of the cube state before the next expected move. */
  expectedFromCube: Cube;
}

export function createF2LPlanState(step: F2LStep, baseCube: Cube): F2LPlanState {
  const [cornerFocus, edgeFocus] = step.focus;
  return {
    step,
    remaining: step.moves.slice(),
    completedCount: 0,
    corner: cornerFocus ? cornerFocus.from.slice() : [],
    edge: edgeFocus ? edgeFocus.from.slice() : [],
    targetCorner: cornerFocus ? cornerFocus.to.slice() : [],
    targetEdge: edgeFocus ? edgeFocus.to.slice() : [],
    expectedFromCube: baseCube.clone(),
  };
}

function advanceStickers(stickers: readonly number[], move: string): number[] {
  const perm = compileMove(parseMove(move, 3), 3);
  return stickers.map(i => perm[i]!);
}

/**
 * Advance the active F2L plan when the player applies a move.
 * Returns the updated plan if the move followed the guided cluster (even while Cross
 * is temporarily open mid-trigger), or undefined if the player deviated.
 */
export function advanceF2LPlan(plan: F2LPlanState, appliedMove: string, nowCube: Cube): F2LPlanState | undefined {
  const expected = plan.remaining[0];
  if (!expected) return undefined;

  // Exact match with the next move in the plan
  if (plan.expectedFromCube.clone().applyMove(expected).equals(nowCube)) {
    return {
      step: plan.step,
      remaining: plan.remaining.slice(1),
      completedCount: plan.completedCount + 1,
      corner: advanceStickers(plan.corner, appliedMove),
      edge: advanceStickers(plan.edge, appliedMove),
      targetCorner: plan.targetCorner.slice(),
      targetEdge: plan.targetEdge.slice(),
      expectedFromCube: nowCube.clone(),
    };
  }

  // Half-turn split: if plan expects X2 and player turned X or X', keep the remaining quarter turn
  if (expected.endsWith('2')) {
    const face = expected[0]!;
    for (const half of [face, face + "'"]) {
      if (plan.expectedFromCube.clone().applyMove(half).equals(nowCube)) {
        return {
          step: plan.step,
          remaining: [half, ...plan.remaining.slice(1)],
          completedCount: plan.completedCount,
          corner: advanceStickers(plan.corner, appliedMove),
          edge: advanceStickers(plan.edge, appliedMove),
          targetCorner: plan.targetCorner.slice(),
          targetEdge: plan.targetEdge.slice(),
          expectedFromCube: nowCube.clone(),
        };
      }
    }
  }

  return undefined;
}

/**
 * Find the active evidence cluster index for the current progress through `step`.
 */
export function activeEvidenceIndex(plan: F2LPlanState): number {
  const idx = plan.step.evidence.findIndex(e => plan.completedCount >= e.steps[0] && plan.completedCount < e.steps[1]);
  return idx >= 0 ? idx : Math.max(0, plan.step.evidence.length - 1);
}

/**
 * Compute sticker highlights for an F2L pair move so both corner and edge stay visible
 * and the landing destination of the moving piece(s) is shown cleanly.
 */
export function f2lMoveHighlights(
  move: string | undefined,
  corner: readonly number[],
  edge: readonly number[],
  targetCorner: readonly number[],
  targetEdge: readonly number[],
): { highlight: number[]; target: number[]; arrowFrom: number[]; arrowTo: number[] } {
  const allFrom = [...corner, ...edge];
  const allTo = [...targetCorner, ...targetEdge];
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

/** Pick the active F2L slot: keep user's chosen slot if valid & unsolved, else first unsolved slot. */
export function pickF2LSlot(position: F2LPosition, preferredId?: string): F2LSlotView | undefined {
  if (preferredId) {
    const exact = position.slots.find(s => s.id === preferredId);
    if (exact && !exact.solved) return exact;
  }
  return position.slots.find(s => !s.solved) ?? position.slots[0];
}
