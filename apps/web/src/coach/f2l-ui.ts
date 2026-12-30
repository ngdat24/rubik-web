import { compileMove, Cube, parseMove } from '@rubik/engine';
import { recognizeF2L } from './f2l-recognition.js';
import type { F2LStep } from './protocol.js';

export type CoachLessonKind = 'cross' | 'f2l' | 'f2l-four' | 'oll' | 'pll';
export type F2LPosition = ReturnType<typeof recognizeF2L>;
export type F2LSlotView = F2LPosition['slots'][number];
export type F2LCaseType = F2LSlotView['caseType'];
export type F2LReason = F2LStep['evidence'][number]['reason'];

export function isF2LLesson(kind: CoachLessonKind): boolean {
  return kind === 'f2l' || kind === 'f2l-four';
}

export interface F2LPreset {
  id: 'top' | 'slot';
  moves: string[];
  goal?: string;
}

export interface F2LFourPreset {
  id: 'balanced' | 'hard';
  moves: string[];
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

/** Valid CFOP (white-down) 4-pair F2L presets with Cross solved and 0/4 slots solved. */
export const F2L_FOUR_PRESETS: Record<F2LFourPreset['id'], F2LFourPreset> = {
  balanced: {
    id: 'balanced',
    moves: f2lMovesToScramble(['R', 'U', "R'", 'U', "L'", "U'", 'L', 'U2', "R'", "U'", 'R', "U'", 'L', 'U', "L'"]),
  },
  hard: {
    id: 'hard',
    moves: f2lMovesToScramble(['R', "U'", "R'", "L'", 'U', 'L', "R'", 'U2', 'R', 'L', "U'", "L'", 'U', 'R', 'U', "R'", "L'", "U'", 'L']),
  },
};

const SAFE_F2L_TRIGGERS: readonly (readonly string[])[] = [
  ['U'], ["U'"], ['U2'],
  ['R', 'U', "R'"], ['R', "U'", "R'"], ['R', 'U2', "R'"],
  ["L'", 'U', 'L'], ["L'", "U'", 'L'], ["L'", 'U2', 'L'],
  ["F'", 'U', 'F'], ["F'", "U'", 'F'], ["F'", 'U2', 'F'],
  ['B', 'U', "B'"], ['B', "U'", "B'"], ['B', 'U2', "B'"],
];

const FOUR_SLOT_TRIGGERS: readonly (readonly (readonly string[])[])[] = [
  [['R', 'U', "R'"], ['R', "U'", "R'"], ['R', 'U2', "R'"]],
  [["L'", 'U', 'L'], ["L'", "U'", 'L'], ["L'", 'U2', 'L']],
  [["R'", 'U', 'R'], ["R'", "U'", 'R'], ["R'", 'U2', 'R']],
  [['L', 'U', "L'"], ['L', "U'", "L'"], ['L', 'U2', "L'"]],
];

const U_TURNS: readonly string[] = ['U', "U'", 'U2'];

/**
 * Generate a legal 4-pair F2L practice scramble (pre-z2) where Cross is solved
 * and all 4 F2L slots are unsolved (0/4).
 */
export function generateF2LFourPairsMoves(random: () => number = Math.random): string[] {
  for (let attempt = 0; attempt < 32; attempt++) {
    const whiteDown: string[] = [];
    // Touch all 4 slots in a shuffled order, separated by U turns, then add 2-3 extra triggers.
    const order = [0, 1, 2, 3];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    for (const slotIdx of order) {
      const choices = FOUR_SLOT_TRIGGERS[slotIdx]!;
      whiteDown.push(...choices[Math.floor(random() * choices.length)]!);
      whiteDown.push(U_TURNS[Math.floor(random() * U_TURNS.length)]!);
    }
    const extra = 2 + Math.floor(random() * 2);
    for (let i = 0; i < extra; i++) {
      const group = FOUR_SLOT_TRIGGERS[Math.floor(random() * FOUR_SLOT_TRIGGERS.length)]!;
      whiteDown.push(...group[Math.floor(random() * group.length)]!);
      whiteDown.push(U_TURNS[Math.floor(random() * U_TURNS.length)]!);
    }
    const scramble = f2lMovesToScramble(whiteDown);
    const cube = new Cube(3).applyMoves([...scramble, 'z2']);
    const rec = recognizeF2L(cube.state, 0);
    if (rec.crossSolved && rec.solvedCount === 0) return scramble;
  }
  return F2L_FOUR_PRESETS.balanced.moves.slice();
}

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

export interface F2LVisualCues {
  /** Stickers of pieces not yet placed or misoriented in place -> soft orange glow preserving sticker color. */
  highlight: number[];
  /** Destination slot stickers for pieces not yet in their slot -> glowing ocean-blue dot. */
  target: number[];
  /** Target slot stickers for pieces already in place but misoriented -> blue twist icon instead of dot. */
  twist: number[];
}

/**
 * Evaluate corner and edge independently against their target slot:
 * - In slot & oriented: turn off all effects on that piece.
 * - In slot & misoriented: keep orange glow + show blue twist icon instead of destination dot.
 * - Not in slot: orange glow on current stickers + glowing blue dot on destination slot.
 */
export function f2lPieceCues(
  corner: readonly number[],
  edge: readonly number[],
  targetCorner: readonly number[],
  targetEdge: readonly number[],
): F2LVisualCues {
  const highlight: number[] = [];
  const target: number[] = [];
  const twist: number[] = [];

  const classifyPiece = (piece: readonly number[], dest: readonly number[]) => {
    if (!piece.length || piece.length !== dest.length) return;
    const inSlot = piece.every(s => dest.includes(s));
    if (inSlot) {
      const oriented = piece.every((s, idx) => s === dest[idx]);
      if (oriented) return;
      highlight.push(...piece);
      twist.push(...dest);
      return;
    }
    highlight.push(...piece);
    target.push(...dest);
  };

  classifyPiece(corner, targetCorner);
  classifyPiece(edge, targetEdge);
  return { highlight, target, twist };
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

/** OLL transition is unlocked only when Cross and all 4 F2L pairs are actually solved. */
export function canProceedToOll(position: F2LPosition): boolean {
  return position.crossSolved && position.f2lSolved;
}

const HARD_F2L_CASES: ReadonlySet<F2LCaseType> = new Set([
  'corner_in_slot',
  'edge_in_slot',
  'corner_twisted',
  'edge_flipped',
  'both_misoriented',
  'same_wrong_slot',
  'split_slots',
  'edge_in_cross',
]);

export function isHardF2LCase(caseType: F2LCaseType): boolean {
  return HARD_F2L_CASES.has(caseType);
}

export interface F2LPairCheckpoint {
  slotId: string;
  caseType: F2LCaseType;
  /** Number of entries from `userMoves` to replay to reach the state right before this pair. */
  startMoveIndex: number;
  /** Moves spent from the checkpoint to solving this pair. */
  movesUsed: number;
  /** True when the starting case was trapped/misoriented or took >= 10 moves. */
  hard: boolean;
}

/**
 * Derive per-pair retry checkpoints purely by replaying `scrambleMoves` + `userMoves`.
 * Works identically before and after F5 without changing the v1 ProgressRecord schema.
 */
export function extractF2LPairCheckpoints(
  scrambleMoves: readonly string[],
  userMoves: readonly string[],
  targetCenter = 0,
): F2LPairCheckpoint[] {
  if (!userMoves.length) return [];
  try {
    const startOffset = f2lNeedsInitialZ2(scrambleMoves, userMoves, targetCenter) ? 1 : 0;
    const cube = new Cube(3).applyMoves(scrambleMoves);
    if (startOffset === 1) cube.applyMove(userMoves[0]!);

    const solvedKey = (rec: F2LPosition) => rec.slots.map(s => (s.solved ? '1' : '0')).join('');
    let anchorRec: F2LPosition | undefined;
    let anchorIndex = startOffset;
    let anchorKey = '';

    const initialRec = recognizeF2L(cube.state, targetCenter);
    if (initialRec.crossSolved) {
      anchorRec = initialRec;
      anchorKey = solvedKey(initialRec);
    }

    const bySlot = new Map<string, F2LPairCheckpoint>();
    for (let i = startOffset; i < userMoves.length; i++) {
      cube.applyMove(userMoves[i]!);
      const rec = recognizeF2L(cube.state, targetCenter);
      if (!rec.crossSolved) continue;
      const key = solvedKey(rec);
      if (!anchorRec) {
        anchorRec = rec;
        anchorIndex = i + 1;
        anchorKey = key;
        continue;
      }
      if (key !== anchorKey) {
        for (const slot of rec.slots) {
          const prev = anchorRec.slots.find(s => s.id === slot.id);
          if (prev && !prev.solved && slot.solved) {
            const movesUsed = (i + 1) - anchorIndex;
            bySlot.set(slot.id, {
              slotId: slot.id,
              caseType: prev.caseType,
              startMoveIndex: anchorIndex,
              movesUsed,
              hard: isHardF2LCase(prev.caseType) || movesUsed >= 10,
            });
          }
        }
        anchorRec = rec;
        anchorIndex = i + 1;
        anchorKey = key;
      }
    }
    return [...bySlot.values()];
  } catch {
    return [];
  }
}
