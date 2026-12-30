import { buildPredicateTables, crossSolved, Cube, FACE_NAMES, invert, simplify } from '@rubik/engine';
import { CFOP_STAGES, detectCFOPStage, normalizeCFOPProfile } from './cfop-run';
import type { CFOPProfile, CFOPStep } from './cfop-run';
import { recognizeF2L } from './f2l-recognition';
import { recognizeOLL } from './oll';
import { recognizePLL } from './pll';

const stepRank = (stage:CFOPStep) => CFOP_STAGES.indexOf(stage);
const OPPOSITE_FACE: Readonly<Record<string, string>> = {
  U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F',
};
const SIMPLE_FACE_MOVE = /^[URFDLB]['2]?$/;
const PURE_ROTATION_MOVE = /^[xyz]['2]?$/;
const { faces: PREDICATE_FACES } = buildPredicateTables();

export function isPureRotationDetour(moves: readonly string[]): boolean {
  return moves.length > 0 && moves.every(m => PURE_ROTATION_MOVE.test(m));
}

function solvedCrossEdgeKeys(state: Uint8Array, targetCenter = 0): Set<string> {
  let crossFace = -1;
  for (let f = 0; f < 6; f++) {
    if (state[f * 9 + 4] === targetCenter) { crossFace = f; break; }
  }
  const solved = new Set<string>();
  if (crossFace < 0) return solved;
  const edges = PREDICATE_FACES[FACE_NAMES[crossFace]!]!.crossEdges;
  for (const edge of edges) {
    const c0 = state[Math.floor(edge.stickers[0]! / 9) * 9 + 4]!;
    const c1 = state[Math.floor(edge.stickers[1]! / 9) * 9 + 4]!;
    if (state[edge.stickers[0]!] === c0 && state[edge.stickers[1]!] === c1) {
      solved.add(c0 < c1 ? `${c0}:${c1}` : `${c1}:${c0}`);
    }
  }
  return solved;
}

/**
 * Detect whether moving from `anchorState` to `nowState` represents genuine
 * forward CFOP progress (higher stage, more Cross edges by color without breaking
 * solved ones, more F2L pairs by color ID across whole-cube rotations, completed
 * OLL cross, or solved PLL corners).
 * Passing `anchorPlanStage` preserves mid-algorithm recovery (e.g. a mistake while
 * mid-PLL/OLL/F2L temporarily opening Cross must never count as Cross progress).
 */
export function madeRealProgress(
  anchorState: string,
  nowState: string,
  _goal: LiveRequest['goal'],
  anchorPlanStage?: CFOPStep,
  targetCenter = 0,
  frontCenter = 2,
): boolean {
  const before = Cube.fromString(anchorState).state;
  const after = Cube.fromString(nowState).state;
  const stageBefore = detectCFOPStage(before, targetCenter, frontCenter);
  const stageAfter = detectCFOPStage(after, targetCenter, frontCenter);
  const rankOf = (s: ReturnType<typeof detectCFOPStage>) => s === 'solved' ? CFOP_STAGES.length : CFOP_STAGES.indexOf(s);
  const rBefore = Math.max(rankOf(stageBefore), anchorPlanStage ? rankOf(anchorPlanStage) : 0);
  const rAfter = rankOf(stageAfter);
  if (rAfter > rBefore) return true;
  if (rAfter < rBefore) return false;

  if (stageAfter === 'cross') {
    // Only count Cross edge progress when the anchor itself was genuinely in Cross (not mid-F2L/OLL/PLL).
    const beforeEdges = solvedCrossEdgeKeys(before, targetCenter);
    const afterEdges = solvedCrossEdgeKeys(after, targetCenter);
    if (afterEdges.size <= beforeEdges.size) return false;
    for (const key of beforeEdges) if (!afterEdges.has(key)) return false;
    return true;
  }
  if (stageAfter === 'f2l') {
    const fBefore = recognizeF2L(before, targetCenter);
    const fAfter = recognizeF2L(after, targetCenter);
    if (fAfter.solvedCount <= fBefore.solvedCount) return false;
    // Track solved pairs by color ID (`s.id`), invariant under whole-cube rotations (x/y/z).
    const solvedAfterIds = new Set(fAfter.slots.filter(s => s.solved).map(s => s.id));
    return fBefore.slots.every(s => !s.solved || solvedAfterIds.has(s.id));
  }
  if (stageAfter === 'oll') {
    const oBefore = recognizeOLL(before, targetCenter, frontCenter);
    const oAfter = recognizeOLL(after, targetCenter, frontCenter);
    return oBefore.edgeOrientedCount < 4 && oAfter.edgeOrientedCount === 4;
  }
  if (stageAfter === 'pll') {
    const pBefore = recognizePLL(before, targetCenter, frontCenter);
    const pAfter = recognizePLL(after, targetCenter, frontCenter);
    return pBefore.headlightCount < 4 && pAfter.headlightCount === 4;
  }
  return false;
}

/**
 * Consume a single player move against a planned move sequence, supporting:
 * 1) exact head match,
 * 2) half-turn splitting (e.g. U or U' when U2 is expected),
 * 3) opposite-face commutative reordering (U↔D, R↔L, F↔B),
 * always verified against actual Cube replay.
 */
export function consumeStepMove(
  before: Cube,
  moves: readonly string[],
  move: string,
  after: Cube,
): { remaining: string[]; completed: boolean } | undefined {
  if (!moves.length || !before.clone().applyMove(move).equals(after)) return undefined;
  const inv = invert([move]);

  const tryAt = (index: number): { remaining: string[]; completed: boolean } | undefined => {
    const target = moves[index]!;
    const consumed = simplify([...inv, target]);
    if (move === target || !consumed.length || (target.endsWith('2') && consumed.length === 1)) {
      const replacement = move === target ? [] : consumed;
      const remaining = [...moves.slice(0, index), ...replacement, ...moves.slice(index + 1)];
      // Always prove state equivalence by Cube replay when reordering across opposite faces.
      if (index > 0 && !after.clone().applyMoves(remaining).equals(before.clone().applyMoves(moves))) {
        return undefined;
      }
      return { remaining, completed: replacement.length === 0 };
    }
    return undefined;
  };

  const direct = tryAt(0);
  if (direct) return direct;

  if (!SIMPLE_FACE_MOVE.test(move)) return undefined;
  const opp = OPPOSITE_FACE[move[0]!];
  if (!opp) return undefined;

  for (let i = 0; i < moves.length; i++) {
    const cur = moves[i]!;
    if (!SIMPLE_FACE_MOVE.test(cur)) break;
    if (cur[0] === opp) continue;
    if (cur[0] === move[0] && i > 0) return tryAt(i);
    break;
  }
  return undefined;
}

export type CoachTechnique =
  | 'xcross'
  | 'xxcross'
  | 'keyhole'
  | 'pseudo'
  | 'multislot'
  | 'sledge'
  | 'eo'
  | 'wv'
  | 'ollSkip'
  | 'oll1'
  | 'zbll';

export interface PlanRow {
  stage:CFOPStep;
  moves:string[];
  goal?:string;
  pattern?:string;
  llCaseId?:string;
  slotCode?:string;
  f2lCase?:number | undefined;
  recovery?:boolean;
  /** Last turn also starts the next row in a continuous full solve. */
  joinsNext?:boolean;
  /** Keep this row's ending milestone intact across joinFullRunTurns (e.g. X-Cross in X-Cross + ZBLL). */
  preserveBoundary?:boolean;
  /** Keep the milestone immediately BEFORE this row intact across joinFullRunTurns (e.g. OLL fallback / PLL in X-Cross + ZBLL). */
  preserveStart?:boolean;
  xCross?:boolean;
  xxCross?:boolean;
  oneLook?:boolean;
  technique?:CoachTechnique;
  /** Honest reason when X-Cross + ZBLL falls back to OLL -> PLL instead of ZBLL. */
  zbllFallback?:'no_eo' | 'unmapped';
}
export interface LiveRequest {
  state:string;
  goal:'cross'|'f2l'|'oll'|'pll';
  trainer:boolean;
  full:boolean;
  cfopProfile?:CFOPProfile;
  fourPairs?:boolean;
  prefix?:PlanRow;
  slot?:string;
  explicitSlot?:boolean;
  restoreSlots?:string[];
}
export const moveCount = (rows:PlanRow[]) => rows.reduce((n,row)=>n+row.moves.length,0);

export function resolveRequestCFOPProfile(
  request: Pick<LiveRequest, 'full' | 'cfopProfile'>,
): CFOPProfile {
  return request.full ? normalizeCFOPProfile(request.cfopProfile) : 'standard';
}

/**
 * Only advanced full-CFOP profiles merge turns across stage boundaries.
 * Standard CFOP strictly plans stage-by-stage (Cross -> F2L -> OLL -> PLL) without stage blending.
 */
export function shouldJoinFullRunTurns(
  request: Pick<LiveRequest, 'full' | 'cfopProfile' | 'prefix' | 'explicitSlot'>,
): boolean {
  return Boolean(
    request.full
    && !request.prefix
    && !request.explicitSlot
    && resolveRequestCFOPProfile(request) !== 'standard',
  );
}

/**
 * Verify that a candidate route strictly obeys the active CFOP profile boundaries so
 * initial plans, backup pools, Cách khác, background refine, and Shorter-route offers
 * never leak cross-stage or higher-tier techniques into a lower profile.
 */
export function matchesCFOPProfile(
  rows: readonly PlanRow[],
  request?: Pick<LiveRequest, 'full' | 'cfopProfile'>,
): boolean {
  if (!request?.full) return true;
  const profile = resolveRequestCFOPProfile(request);
  for (const row of rows) {
    if (profile === 'standard') {
      if (row.xCross || row.xxCross || row.oneLook || row.joinsNext) return false;
      if (
        row.technique === 'xcross'
        || row.technique === 'xxcross'
        || row.technique === 'eo'
        || row.technique === 'wv'
        || row.technique === 'ollSkip'
        || row.technique === 'oll1'
        || row.technique === 'zbll'
      ) return false;
      // Standard CFOP uses 2-look OLL and 2-look PLL rows (always tagged with a 2-look pattern).
      if ((row.stage === 'oll' || row.stage === 'pll') && !row.recovery && !row.pattern) return false;
    } else if (profile === 'xcross-zbll') {
      // Strictly no XX-Cross, no WV/OLL-Skip, no non-ZBLL 1LLL, and no downgrade to 2-look OLL/PLL.
      if (row.xxCross || row.technique === 'xxcross') return false;
      if (row.technique === 'wv' || row.technique === 'ollSkip') return false;
      if (row.stage === 'oll' && !row.recovery) {
        const isZBLL = row.technique === 'zbll' && Boolean(row.oneLook);
        const isOLLFallback = row.technique === 'oll1' && !row.oneLook;
        if (!isZBLL && !isOLLFallback) return false;
      }
      if (row.stage === 'pll' && !row.recovery && !row.oneLook) return false;
    } else if (profile === 'xxcross-1lll') {
      // Advanced XX-Cross + 1LLL uses 1LLL or 2LLL (1-look OLL -> 1-look PLL), never ZBLL-mode tags or 2-look.
      if (row.technique === 'zbll' || row.technique === 'eo') return false;
      if (row.stage === 'oll' && !row.recovery && !row.oneLook && row.technique !== 'oll1') return false;
      if (row.stage === 'pll' && !row.recovery && !row.oneLook) return false;
    }
  }
  return true;
}

// Only full solves can turn straight through a lesson boundary. Keep the
// individual lesson algorithms intact for drills, hints and explicit choices.
export function joinFullRunTurns(rows:PlanRow[]):PlanRow[] {
  const result:PlanRow[] = [];
  for (const row of rows) {
    const moves = row.moves.slice();
    const keepBefore = Boolean(row.preserveStart)
      || (row.stage === 'oll' && (Boolean(row.oneLook) || row.technique === 'zbll'));
    while (result.length && moves.length) {
      const left = result.at(-1)!;
      // Preserve displayed XX-Cross, boundary-marked X-Cross, and milestones before
      // 1LLL / ZBLL / X-Cross+ZBLL fallback OLL & PLL rows so replaying displayed rows keeps exact milestones.
      if (left.xxCross || left.preserveBoundary || keepBefore) break;
      const merged = simplify([left.moves.at(-1)!, moves[0]!]);
      if (merged.length === 2) break;
      left.moves.pop();
      moves.shift();
      if (merged.length) left.moves.push(merged[0]!);
      if (!left.moves.length) result.pop();
      else left.joinsNext = true;
      if (merged.length) break;
    }
    if (moves.length) result.push({...row,moves});
  }
  return result;
}

// Carry a verified suffix through the middle of a trigger, even when it
// temporarily opens an earlier layer, splits a half-turn, or reorders
// commuting opposite faces (U/D, R/L, F/B). Check the actual post-turn snapshot.
export function followRoute(state:string, rows:PlanRow[], move:string, after:string) {
  const head = rows[0];
  if (!head) return;
  const beforeCube = Cube.fromString(state);
  const afterCube = Cube.fromString(after);
  if (!beforeCube.clone().applyMove(move).equals(afterCube)) return;
  const direct = consumeStepMove(beforeCube, head.moves, move, afterCube);
  if (direct) {
    return direct.remaining.length ? [{...head, moves: direct.remaining}, ...rows.slice(1)] : rows.slice(1);
  }
  const first = head.moves[0]!;
  const inv = invert([move]);
  // Allow merging across a 1-move recovery row into the next row's first move (e.g. R + R -> R2).
  if (head.recovery && head.moves.length === 1 && rows[1]?.moves.length) {
    const next = rows[1];
    const bridged = simplify([...inv, first, next.moves[0]!]);
    if (!bridged.length) {
      const rest = next.moves.slice(1);
      return rest.length ? [{...next, moves: rest}, ...rows.slice(2)] : rows.slice(2);
    }
    if (bridged.length === 1 && simplify([first, next.moves[0]!]).length === 1 && simplify([first, next.moves[0]!])[0]!.endsWith('2')) {
      return [{...next, moves: [...bridged, ...next.moves.slice(1)]}, ...rows.slice(2)];
    }
  }
}

// A wrong turn (or short detour) in a long algorithm may be cheaper to correct
// than rebuilding every prerequisite. Compare that simplified route with a fresh
// solve, merging adjacent same-face turns to avoid redundant back-and-forth.
export function cheaperRoute(fresh:PlanRow[], previous:PlanRow[], move:string | readonly string[]) {
  const first = previous[0];
  const headFresh = fresh[0];
  if (!headFresh || !first) return fresh;
  const detour = simplify(typeof move === 'string' ? [move] : move);
  if (!detour.length) return moveCount(previous) < moveCount(fresh) ? previous : fresh;
  const inverse = invert(detour);
  const regressed = stepRank(headFresh.stage) < stepRank(first.stage);
  const merged = simplify([...inverse, ...first.moves]);
  let repaired:PlanRow[];
  if (merged.length < inverse.length + first.moves.length) {
    // Correction merges with or cancels into the head row (e.g. R + R -> R2, or R' + R -> []).
    const sameTarget = !regressed && Boolean(first.goal && first.goal === headFresh.goal);
    const start = !regressed && (first.llCaseId || sameTarget) ? headFresh : first;
    repaired = previous.slice(1);
    if (merged.length) {
      const isPureProgress = merged.length < first.moves.length &&
        first.moves.slice(first.moves.length - merged.length).join(' ') === merged.join(' ');
      repaired.unshift({...start, recovery: isPureProgress ? Boolean(first.recovery) : true, moves: merged});
    }
  } else if (regressed) {
    repaired = [
      {stage:headFresh.stage, ...(headFresh.goal ? {goal:headFresh.goal} : {}), recovery:true, moves:inverse},
      ...previous,
    ];
  } else {
    repaired = [{stage:first.stage, recovery:true, moves:inverse}, ...previous];
  }
  return moveCount(repaired) < moveCount(fresh) ? repaired : fresh;
}

export interface KnownRoute {
  rows: PlanRow[];
  played: string[];
  /** True when the learner already loaded this route via Cách khác for the current state. */
  fromAltRing?: boolean;
  /** True when this entry is index 0 (the original optimal route) in the active altRing. */
  isOriginal?: boolean;
}

export interface AdvancedKnownRoute extends KnownRoute {
  /** Head row completed by the just-applied move, if the move crossed a row boundary. */
  completedHead?: PlanRow;
}

/**
 * Advance every verified backup route from `beforeState` across `move` -> `afterState`.
 * Only routes that actually match the post-turn Cube state (supporting exact head,
 * half-turn splits, and commuting opposite-face reordering via `followRoute`) survive.
 */
export function advanceKnownRoutes(
  beforeState: string,
  routes: readonly KnownRoute[],
  move: string,
  afterState: string,
): AdvancedKnownRoute[] {
  if (!beforeState || !routes.length) return [];
  const next: AdvancedKnownRoute[] = [];
  const seen = new Map<string, number>();

  for (const route of routes) {
    const head = route.rows[0];
    if (!head || head.recovery) continue;
    const tail = followRoute(beforeState, route.rows, move, afterState);
    if (!tail || !tail.length) continue;
    const crossed = tail.length < route.rows.length;
    const nextPlayed = crossed ? [] : [...route.played, move];
    const key = `${tail.map(r => `${r.stage}:${r.goal ?? ''}:${r.moves.join(' ')}`).join('|')}`;
    const existingIdx = seen.get(key);
    if (existingIdx !== undefined) {
      // Preserve stronger provenance flags if the same remaining route appears twice.
      const prev = next[existingIdx]!;
      if (route.fromAltRing) prev.fromAltRing = true;
      if (route.isOriginal) prev.isOriginal = true;
      continue;
    }
    seen.set(key, next.length);
    next.push({
      rows: tail,
      played: nextPlayed,
      ...(route.fromAltRing ? { fromAltRing: true } : {}),
      ...(route.isOriginal ? { isOriginal: true } : {}),
      ...(crossed ? { completedHead: head } : {}),
    });
  }
  return next;
}

/**
 * Pick the best already-verified backup route after the learner diverges from `currentRows`.
 * Enforces strict length bounds so a lucky 1-move prefix match never drags the learner
 * into a significantly longer route instead of letting the worker replan.
 */
export function pickMatchedKnownRoute(
  currentRows: readonly PlanRow[],
  advanced: readonly AdvancedKnownRoute[],
): AdvancedKnownRoute | undefined {
  if (!advanced.length) return undefined;
  const curLen = moveCount(currentRows as PlanRow[]);
  // Auto-switch from background pool never allows more remaining moves than the current
  // route had before the turn (i.e. at most +1 total move over the selected route).
  const autoMaxRemaining = curLen;
  const ringMaxRemaining = curLen + 2;

  let best: AdvancedKnownRoute | undefined;
  let bestLen = Infinity;

  for (const cand of advanced) {
    if (!cand.rows.length || cand.rows[0]?.recovery) continue;
    const len = moveCount(cand.rows);
    const allowed = cand.isOriginal
      ? true
      : cand.fromAltRing
        ? len <= ringMaxRemaining
        : len <= autoMaxRemaining;
    if (!allowed) continue;
    if (
      !best
      || len < bestLen
      || (len === bestLen && cand.rows.length < best.rows.length)
      || (len === bestLen && cand.rows.length === best.rows.length && Boolean(cand.isOriginal) && !best.isOriginal)
    ) {
      best = cand;
      bestLen = len;
    }
  }
  return best;
}

/**
 * Check whether a background-refined route from the Worker can safely replace the
 * currently displayed route without jolting the learner's upcoming move or
 * hijacking a mid-algorithm / slot-locked sequence.
 */
export function canApplyRefinedRoute(
  currentRows: readonly PlanRow[],
  played: readonly string[],
  refinedRows: readonly PlanRow[],
  request?: Pick<LiveRequest, 'full' | 'cfopProfile'>,
): boolean {
  const curHead = currentRows[0];
  const refHead = refinedRows[0];
  if (!curHead || !refHead || curHead.recovery || refHead.recovery) return false;
  if (!curHead.moves.length || !refHead.moves.length) return false;
  if (!matchesCFOPProfile(refinedRows, request)) return false;
  // Must strictly shorten the actually displayed move count.
  if (moveCount(refinedRows as PlanRow[]) >= moveCount(currentRows as PlanRow[])) return false;
  // Never change the immediate next turn the learner is about to execute.
  if (refHead.moves[0] !== curHead.moves[0]) return false;
  // If already mid-row, never hijack stage, F2L slot goal, or mid-LL algorithm.
  if (played.length > 0) {
    if (refHead.stage !== curHead.stage) return false;
    if (curHead.stage === 'oll' || curHead.stage === 'pll') return false;
    if (curHead.stage === 'f2l' && curHead.goal && refHead.goal !== curHead.goal) return false;
  }
  return true;
}

/**
 * Pick the shortest candidate among Worker-refined routes (`best` and its `pool`)
 * that safely shortens `currentRows` without changing the upcoming move.
 */
export function pickBestRefinedRoute(
  currentRows: readonly PlanRow[],
  played: readonly string[],
  candidates: readonly PlanRow[][],
  request?: Pick<LiveRequest, 'full' | 'cfopProfile'>,
): PlanRow[] | undefined {
  let best: PlanRow[] | undefined;
  let bestLen = Infinity;
  for (const cand of candidates) {
    if (!canApplyRefinedRoute(currentRows, played, cand, request)) continue;
    const len = moveCount(cand);
    if (!best || len < bestLen || (len === bestLen && cand.length < best.length)) {
      best = cand;
      bestLen = len;
    }
  }
  return best;
}

export interface ShorterChoice {
  rows: PlanRow[];
  saved: number;
  applied: boolean;
  previousRows: PlanRow[];
  previousPlayed: string[];
}

/**
 * Pick the shortest replay-verified candidate route from already-computed Worker results
 * that is strictly shorter than `currentRows` (in displayed move count), reaches the
 * full lesson goal on the real Cube, and preserves explicit slots and solved F2L pairs.
 */
export function pickShorterChoice(
  state: string,
  request: LiveRequest,
  currentRows: readonly PlanRow[],
  candidates: readonly PlanRow[][],
): { rows: PlanRow[]; saved: number } | undefined {
  if (!state || !currentRows.length || currentRows[0]?.recovery || !candidates.length) return undefined;
  const curLen = moveCount(currentRows as PlanRow[]);
  const startCube = Cube.fromString(state);
  const f2lBefore = recognizeF2L(startCube.state, 0);
  const solvedBefore = f2lBefore.crossSolved
    ? f2lBefore.slots.filter(s => s.solved).map(s => s.id)
    : [];

  let best: PlanRow[] | undefined;
  let bestLen = curLen;

  for (const cand of candidates) {
    if (!cand.length || cand[0]?.recovery) continue;
    if (cand.some(r => !r.moves.length)) continue;
    if (!matchesCFOPProfile(cand, request)) continue;
    const len = moveCount(cand);
    if (len >= bestLen) continue;
    if (request.explicitSlot && request.slot && (cand[0]?.stage !== 'f2l' || cand[0]?.goal !== request.slot)) {
      continue;
    }

    // Verify first-row F2L slot safety when starting from a Cross-solved state.
    if (f2lBefore.crossSolved && cand[0]?.stage === 'f2l') {
      const afterFirst = startCube.clone().applyMoves(cand[0].moves);
      const recFirst = recognizeF2L(afterFirst.state, 0);
      if (!recFirst.crossSolved) continue;
      if (cand[0].goal && !recFirst.slots.find(s => s.id === cand[0]!.goal)?.solved) continue;
      if (solvedBefore.some(id => !recFirst.slots.find(s => s.id === id)?.solved)) continue;
    }

    // Verify full lesson goal completion via real Cube replay.
    const endCube = startCube.clone().applyMoves(cand.flatMap(r => r.moves));
    let validGoal = false;
    if (request.full || request.goal === 'pll') {
      validGoal = endCube.isSolved();
    } else if (request.goal === 'oll') {
      const ollEnd = recognizeOLL(endCube.state, 0, 2);
      validGoal = ollEnd.f2lSolved && ollEnd.ollSolved;
    } else if (request.goal === 'f2l') {
      const f2lEnd = recognizeF2L(endCube.state, 0);
      validGoal = f2lEnd.crossSolved
        && f2lEnd.f2lSolved
        && solvedBefore.every(id => Boolean(f2lEnd.slots.find(s => s.id === id)?.solved));
    } else {
      const whiteFace = [0, 1, 2, 3, 4, 5].find(f => endCube.state[f * 9 + 4] === 0) ?? -1;
      validGoal = whiteFace >= 0 && crossSolved(endCube.state, whiteFace);
    }
    if (!validGoal) continue;

    best = cand.map(r => ({ ...r, moves: r.moves.slice() }));
    bestLen = len;
  }

  return best ? { rows: best, saved: curLen - bestLen } : undefined;
}
