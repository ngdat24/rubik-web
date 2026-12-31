import { crossSolved, Cube, isSolved, simplify } from '@rubik/engine';
import { detectCFOPStage, CFOP_STAGES } from './cfop-run';
import type { CFOPStage, CFOPStep } from './cfop-run';
import { slotCode } from './case-names';
import { f2lNumber } from './f2l-cases';
import { extendedCrossPlans, findXXCrossPlans, isGenuineSimultaneousXCross, isGenuineSimultaneousXXCross, shortestCross, shortestCrossPool } from './cross-solver';
import { recognizeF2L } from './f2l-recognition';
import { planF2L, planF2LCandidates } from './f2l-solver';
import { findPseudoslotCandidates } from './pseudoslot';
import { findBestLastSlotLookahead } from './last-slot';
import { findWinterVariationCandidates } from './winter-variation';
import { areLastLayerEdgesOriented, findZBLL } from './zbll-bank';
import { findOLLVariants, findOneLLL, findPLLVariants, findStandardOLLVariants, isGenuineSingleOneLLL, PLL_VARIANT_TRIGGER_LEN } from './ll-advanced';
import { recognizeLLCase } from './ll-trainer';
import { recognizeOLL } from './oll';
import { planOLL } from './oll-solver';
import { recognizePLL } from './pll';
import { planPLL } from './pll-solver';
import {
  joinFullRunTurns,
  matchesCFOPProfile,
  moveCount,
  resolveRequestCFOPProfile,
  shouldJoinFullRunTurns,
  type LiveRequest,
  type PlanRow,
} from './live-route';

const rank = (stage:CFOPStage) => stage === 'solved' ? CFOP_STAGES.length : CFOP_STAGES.indexOf(stage);
const ticket = {sessionId:'plan', revision:0, requestId:'plan', targetCenter:0, frontCenter:2,
  method:'cfop', intent:'hint'} as const;

function bestOneLookPLLRow(cube: Cube): PlanRow | undefined {
  const direct = recognizeLLCase(cube);
  let bestId: string | undefined;
  let bestMoves: string[] | undefined;
  if (direct && direct.item.kind === 'pll') {
    const moves = simplify(direct.moves);
    if (moves.length && cube.clone().applyMoves(moves).isSolved()) {
      bestId = direct.item.id;
      bestMoves = moves;
    }
  }
  if (!bestMoves || bestMoves.length > PLL_VARIANT_TRIGGER_LEN) {
    const filterCaseId = direct && direct.item.kind === 'pll' ? direct.item.id : undefined;
    for (const v of findPLLVariants(cube, { ...(filterCaseId ? { filterCaseId } : {}), maxResults: 4 })) {
      if (!bestMoves || v.moves.length < bestMoves.length) {
        bestId = v.id;
        bestMoves = v.moves;
      }
    }
  }
  return bestId && bestMoves ? { stage: 'pll', llCaseId: bestId, moves: bestMoves, oneLook: true } : undefined;
}

function nextRow(cube:Cube, stage:CFOPStep, request:LiveRequest):PlanRow {
  if (stage === 'cross') return {stage, moves:shortestCross(cube)};
  if (stage === 'f2l') {
    const slots = recognizeF2L(cube.state).slots;
    const explicit = request.explicitSlot ? slots.find(s => !s.solved && s.id === request.slot)?.id : undefined;
    const brokenRestore = request.restoreSlots?.find(id => slots.some(s => !s.solved && s.id === id));
    const preferredGoal = explicit ?? brokenRestore ?? slots.find(s => !s.solved && s.id === request.slot)?.id;
    const reply = planF2L(cube,{...ticket, stage, ...(preferredGoal ? {preferredGoal} : {})});
    if (reply.status === 'ready') {
      const slot = slots.find(s => s.id === reply.step.goal)!;
      return {
        stage,
        goal:slot.id,
        slotCode:slotCode(slot.sides),
        f2lCase:f2lNumber(slot),
        pattern:slot.caseType,
        moves:simplify(reply.step.moves),
        ...(!explicit && brokenRestore && slot.id === brokenRestore ? {recovery:true} : {}),
      };
    }
  } else {
    if (request.trainer && stage !== 'auf') {
      const match = recognizeLLCase(cube);
      if (match) return {stage, pattern:match.item.id, llCaseId:match.item.id, moves:match.moves};
    }
    if (!request.trainer && request.full && stage !== 'auf') {
      const profile = resolveRequestCFOPProfile(request);
      if (stage === 'pll' && (profile === 'xcross-zbll' || profile === 'xxcross-1lll')) {
        const pllRow = bestOneLookPLLRow(cube);
        if (pllRow) return { ...pllRow, preserveStart: true };
      } else if (stage === 'oll' && profile === 'xcross-zbll') {
        const zbll = findZBLL(cube);
        if (zbll) {
          return { stage: 'oll', llCaseId: zbll.id, moves: zbll.moves, oneLook: true, technique: 'zbll' };
        }
        const zbllFallback = areLastLayerEdgesOriented(cube, 0) ? 'unmapped' as const : 'no_eo' as const;
        const stdVariants = findStandardOLLVariants(cube, 4);
        let chosen: { id: string; moves: string[]; total: number } | undefined;
        for (const v of stdVariants) {
          const after = cube.clone().applyMoves(v.moves);
          if (isSolved(after.state, 3)) {
            if (!chosen || v.moves.length < chosen.total) chosen = { id: v.id, moves: v.moves, total: v.moves.length };
            continue;
          }
          const pllRec = recognizePLL(after.state, 0, 2);
          if (pllRec.phase === 'auf') {
            const total = v.moves.length + 1;
            if (!chosen || total < chosen.total) chosen = { id: v.id, moves: v.moves, total };
            continue;
          }
          const pllRow = bestOneLookPLLRow(after);
          const total = v.moves.length + (pllRow ? pllRow.moves.length : 14);
          if (!chosen || total < chosen.total) chosen = { id: v.id, moves: v.moves, total };
        }
        if (chosen) {
          return { stage: 'oll', llCaseId: chosen.id, moves: chosen.moves, technique: 'oll1', preserveStart: true, zbllFallback };
        }
      } else if (stage === 'oll' && profile === 'xxcross-1lll') {
        const direct1LLL = findOneLLL(cube);
        if (direct1LLL) {
          return { stage: 'oll', llCaseId: direct1LLL.id, moves: direct1LLL.moves, oneLook: true };
        }
        const variants = findOLLVariants(cube, 10);
        let best2LLL: { id: string; moves: string[]; total: number } | undefined;
        for (const v of variants) {
          const after = cube.clone().applyMoves(v.moves);
          if (isSolved(after.state, 3) && isGenuineSingleOneLLL(cube, v.moves)) {
            return { stage: 'oll', llCaseId: v.id, moves: v.moves, oneLook: true };
          }
          const pllRow = bestOneLookPLLRow(after);
          const total = v.moves.length + (pllRow ? pllRow.moves.length : 14);
          if (!best2LLL || total < best2LLL.total) best2LLL = { id: v.id, moves: v.moves, total };
        }
        if (best2LLL) {
          return { stage: 'oll', llCaseId: best2LLL.id, moves: best2LLL.moves, technique: 'oll1', preserveStart: true };
        }
      }
    }
    const reply = stage === 'oll' ? planOLL(cube,{...ticket, stage}) : planPLL(cube,{...ticket, stage:'pll'});
    if (reply.status === 'ready') {
      const profile = request.full ? resolveRequestCFOPProfile(request) : undefined;
      const preserve = (stage === 'oll' || stage === 'pll') && (profile === 'xcross-zbll' || profile === 'xxcross-1lll');
      return { stage, pattern: reply.step.caseId, moves: reply.step.moves, ...(preserve ? { preserveStart: true } : {}) };
    }
  }
  throw new Error('No verified step');
}

export interface LivePlanResult {
  best: PlanRow[];
  /** Distinct complete routes discovered during the same beam search (for fast Cách khác reuse). */
  pool: PlanRow[][];
}

// Re-evaluate after every cluster: an insertion can also finish another pair,
// skip OLL, or leave only AUF. Never stop at the first broken prerequisite.
export function buildLivePlan(request:LiveRequest):PlanRow[] {
  return buildLivePlanWithAlts(request).best;
}

export function buildLivePlanWithAlts(
  request:LiveRequest,
  options?: { fastBeam?: boolean },
):LivePlanResult {
  const cube = Cube.fromString(request.state);
  const rec0 = recognizeF2L(cube.state);
  const activeRestoreSlots = request.restoreSlots?.filter(id => rec0.slots.some(s => !s.solved && s.id === id)) ?? [];
  const { restoreSlots: _dropRestore, ...baseReq } = request;
  const effectiveReq: LiveRequest = activeRestoreSlots.length
    ? { ...baseReq, restoreSlots: activeRestoreSlots }
    : baseReq;
  const route = planFrom(cube.clone(), effectiveReq);
  if (effectiveReq.prefix || activeRestoreSlots.length || effectiveReq.trainer) {
    return { best: route, pool: [] };
  }
  if ((!effectiveReq.full && !effectiveReq.fourPairs) || effectiveReq.slot) {
    return { best: route, pool: safeFocusedPool(cube, effectiveReq, route) };
  }

  const profile = effectiveReq.full ? resolveRequestCFOPProfile(effectiveReq) : undefined;
  const useJoin = shouldJoinFullRunTurns(effectiveReq);

  // 1. Standard CFOP (default): strictly stage-by-stage (Cross -> intra-stage optimal F2L -> 2-look OLL -> 2-look PLL).
  //    Never hunts or promotes X/XX-Cross, WV/VLS/OLL-skip, 1LLL, or cross-stage turn blending.
  if (effectiveReq.full && profile === 'standard') {
    const startStage = detectCFOPStage(cube.state);
    if (startStage === 'solved') return { best: [], pool: [] };
    if (startStage === 'oll' || startStage === 'pll' || startStage === 'auf') {
      return { best: route, pool: safeFocusedPool(cube, effectiveReq, route) };
    }

    const llReq: LiveRequest = {
      state: '',
      goal: 'pll',
      trainer: false,
      full: true,
      cfopProfile: 'standard',
    };

    const appendStandardLL = (baseCube: Cube, prefixRows: PlanRow[]): PlanRow[] => {
      const end = baseCube.clone().applyMoves(prefixRows.flatMap(r => r.moves));
      const llRows = planFrom(end, { ...llReq, state: end.toString() });
      return [...prefixRows, ...llRows];
    };

    if (startStage === 'f2l') {
      const f2lReq: LiveRequest = {
        state: cube.toString(),
        goal: 'f2l',
        trainer: false,
        full: false,
        fourPairs: true,
      };
      const f2lRes = buildLivePlanWithAlts(f2lReq, options);
      const bestStd = appendStandardLL(cube, f2lRes.best);
      const poolStd: PlanRow[][] = [];
      const seenHead = new Set<string>();
      const pushPool = (rows: PlanRow[]) => {
        if (!rows.length || !matchesCFOPProfile(rows, effectiveReq)) return;
        const hk = rows[0]!.moves.join(' ');
        if (!hk || seenHead.has(hk)) return;
        seenHead.add(hk);
        poolStd.push(rows);
      };
      pushPool(bestStd);
      for (const cand of f2lRes.pool) {
        if (poolStd.length >= 6) break;
        try {
          pushPool(appendStandardLL(cube, cand));
        } catch { /* skip non-converging candidate */ }
      }
      return { best: bestStd, pool: poolStd };
    }

    // startStage === 'cross': pure shortestCross -> intra-stage F2L -> 2-look OLL -> 2-look PLL.
    const crossMoves = shortestCross(cube);
    const crossRow: PlanRow = { stage: 'cross', moves: crossMoves };
    const buildFromPureCross = (cRow: PlanRow, fast: boolean): PlanRow[] => {
      const afterCross = cube.clone().applyMoves(cRow.moves);
      const recAfter = recognizeF2L(afterCross.state);
      if (recAfter.f2lSolved) {
        return appendStandardLL(cube, [cRow]);
      }
      const f2lRes = buildLivePlanWithAlts(
        {
          state: afterCross.toString(),
          goal: 'f2l',
          trainer: false,
          full: false,
          fourPairs: true,
        },
        fast ? { fastBeam: true } : options,
      );
      return appendStandardLL(cube, [cRow, ...f2lRes.best]);
    };

    const bestStd = buildFromPureCross(crossRow, Boolean(options?.fastBeam));
    const poolStd: PlanRow[][] = [bestStd];
    const seenHead = new Set<string>([crossRow.moves.join(' ')]);
    for (const altCross of shortestCrossPool(cube, 3, 0)) {
      if (poolStd.length >= 3) break;
      const hk = altCross.join(' ');
      if (!hk || seenHead.has(hk)) continue;
      seenHead.add(hk);
      try {
        const built = buildFromPureCross({ stage: 'cross', moves: altCross }, true);
        if (matchesCFOPProfile(built, effectiveReq)) poolStd.push(built);
      } catch { /* skip */ }
    }
    return { best: bestStd, pool: poolStd };
  }

  const scoreRoute = (rows: PlanRow[], joined: number): number => {
    if (!effectiveReq.full || !profile) return joined;
    const hasTwoLookLL = rows.some(r => (r.stage === 'oll' || r.stage === 'pll') && !r.oneLook && r.technique !== 'oll1');
    if (profile === 'xcross-zbll') {
      const hasXCross = rows[0]?.stage === 'cross' && Boolean(rows[0].xCross) && !rows[0].xxCross;
      const hasZBLL = rows.some(r => r.stage === 'oll' && r.technique === 'zbll');
      return joined - (hasXCross ? 2.5 : 0) - (hasZBLL ? 4.5 : 0) + (hasTwoLookLL ? 4 : 0);
    }
    // profile === 'xxcross-1lll': prioritize genuine XX-Cross and genuine 1LLL while keeping natural skips & shorter fallbacks
    const hasXXCross = rows[0]?.stage === 'cross' && Boolean(rows[0].xxCross);
    const hasXCross = rows[0]?.stage === 'cross' && Boolean(rows[0].xCross);
    const has1LLLOrSkip = rows.some(r => r.stage === 'oll' && Boolean(r.oneLook))
      || (!rows.some(r => r.stage === 'oll') && !rows.some(r => r.stage === 'pll'));
    return joined - (hasXXCross ? 4.5 : hasXCross ? 0.5 : 0) - (has1LLLOrSkip ? 3 : 0) + (hasTwoLookLL ? 4 : 0);
  };

  let best = route;
  let bestCost = moveCount(route);
  let bestRawCost = bestCost;
  let bestJoined = useJoin ? moveCount(joinFullRunTurns(route)) : bestCost;
  let bestProfileScore = scoreRoute(route, bestJoined);
  const altPool = new Map<string, { rows: PlanRow[]; cost: number; joined: number; score: number }>();

  const recordAlt = (rows: PlanRow[], cost: number, joined: number, score: number) => {
    if (!matchesCFOPProfile(rows, effectiveReq)) return;
    const headKey = rows[0]?.moves.join(' ');
    if (!headKey) return;
    const prev = altPool.get(headKey);
    if (!prev || score < prev.score || (score === prev.score && (joined < prev.joined || (joined === prev.joined && cost < prev.cost)))) {
      altPool.set(headKey, { rows, cost, joined, score });
    }
  };
  if (matchesCFOPProfile(route, effectiveReq)) {
    recordAlt(route, bestCost, bestJoined, bestProfileScore);
  }

  const consider = (rows:PlanRow[]) => {
    if (!matchesCFOPProfile(rows, effectiveReq)) return;
    const cost = moveCount(rows);
    const joined = useJoin ? moveCount(joinFullRunTurns(rows)) : cost;
    const score = scoreRoute(rows, joined);
    if (cost <= bestCost + 6) {
      recordAlt(rows, cost, joined, score);
    }
    if (effectiveReq.full) {
      if (score > bestProfileScore) return;
      if (
        score < bestProfileScore ||
        (score === bestProfileScore && joined < bestJoined) ||
        (score === bestProfileScore && joined === bestJoined && cost < bestRawCost) ||
        (score === bestProfileScore && joined === bestJoined && cost === bestRawCost && rows.length < best.length)
      ) {
        best = rows;
        bestRawCost = cost;
        bestCost = Math.min(bestCost, cost);
        bestJoined = joined;
        bestProfileScore = score;
      }
      return;
    }
    if (cost > bestCost) return;
    if (
      cost < bestCost ||
      (cost === bestCost && rows.length < best.length)
    ) {
      best = rows;
      bestRawCost = cost;
      bestCost = cost;
      bestJoined = joined;
      bestProfileScore = score;
    }
  };

  // Per-plan memoization tables: eliminate repeated LL evaluations across branches.
  const llSuffixCache = new Map<string, PlanRow[] | null>();
  const visitedCost = new Map<string, number>();

  // Fast budget-pruned Last Layer evaluator:
  // Checks solved/AUF, 1-Look PLL, and up to 8 verified 1-Look OLL / COLL / Mirror OLLCP
  // variants (detecting 1LLL skips and optimal OLL+PLL combos) without running redundant
  // 2-look fallbacks unless needed.
  function bestLLSuffix(position: Cube, maxBudget: number): PlanRow[] | null {
    const key = position.toString();
    const cached = llSuffixCache.get(key);
    if (cached !== undefined) {
      return cached && moveCount(cached) <= maxBudget ? cached : null;
    }

    const startStage = detectCFOPStage(position.state);
    if (startStage === 'solved') {
      llSuffixCache.set(key, []);
      return [];
    }
    if (startStage === 'auf') {
      const auf = [nextRow(position, 'auf', request)];
      llSuffixCache.set(key, auf);
      return moveCount(auf) <= maxBudget ? auf : null;
    }

    let bestSuffix: PlanRow[] | null = null;
    let bestLen = maxBudget + 1;

    const tryCandidate = (cand: PlanRow[]) => {
      const len = moveCount(cand);
      if (len < bestLen || (len === bestLen && bestSuffix && cand.length < bestSuffix.length)) {
        bestSuffix = cand;
        bestLen = len;
      }
    };

    if (startStage === 'pll') {
      const pllRow = bestOneLookPLLRow(position);
      if (pllRow && pllRow.moves.length <= maxBudget) {
        tryCandidate([profile === 'xcross-zbll' || profile === 'xxcross-1lll' ? { ...pllRow, preserveStart: true } : pllRow]);
      }
      if (!bestSuffix) {
        const fallback = planFrom(position.clone(), request);
        if (moveCount(fallback) <= maxBudget) tryCandidate(fallback);
      }
      if (bestSuffix) llSuffixCache.set(key, bestSuffix);
      return bestSuffix && bestLen <= maxBudget ? bestSuffix : null;
    }

    // X-Cross + ZBLL mode: O(1) ZBLL lookup when all 4 LL edges are oriented (EO-solved);
    // otherwise fall back honestly to canonical 1-look OLL -> 1-look PLL with explicit reason.
    if (profile === 'xcross-zbll') {
      const zbll = findZBLL(position);
      if (zbll) {
        const row: PlanRow = { stage: 'oll', llCaseId: zbll.id, moves: zbll.moves, oneLook: true, technique: 'zbll' };
        llSuffixCache.set(key, [row]);
        return zbll.moves.length <= maxBudget ? [row] : null;
      }
      const zbllFallback = areLastLayerEdgesOriented(position, 0) ? 'unmapped' as const : 'no_eo' as const;
      const stdVariants = findStandardOLLVariants(position, 4);
      for (const variant of stdVariants) {
        if (variant.moves.length > bestLen) continue;
        const after = position.clone().applyMoves(variant.moves);
        // Honor a genuine natural PLL skip on canonical OLL without claiming ZBLL or 1LLL.
        if (isSolved(after.state, 3)) {
          tryCandidate([{ stage: 'oll', llCaseId: variant.id, moves: variant.moves, technique: 'oll1', preserveStart: true, zbllFallback }]);
          continue;
        }
        const pllRec = recognizePLL(after.state, 0, 2);
        if (pllRec.phase === 'auf') {
          const aufRow = nextRow(after, 'auf', request);
          tryCandidate([
            { stage: 'oll', llCaseId: variant.id, moves: variant.moves, technique: 'oll1', preserveStart: true, zbllFallback },
            aufRow,
          ]);
          continue;
        }
        const pllMatch = recognizeLLCase(after);
        if (pllMatch && pllMatch.item.kind === 'pll') {
          const pllMoves = simplify(pllMatch.moves);
          if (variant.moves.length + pllMoves.length <= bestLen && after.clone().applyMoves(pllMoves).isSolved()) {
            tryCandidate([
              { stage: 'oll', llCaseId: variant.id, moves: variant.moves, technique: 'oll1', preserveStart: true, zbllFallback },
              { stage: 'pll', llCaseId: pllMatch.item.id, moves: pllMoves, oneLook: true, preserveStart: true },
            ]);
          }
        }
      }
      if (!bestSuffix && stdVariants.length === 0) {
        const twoLook = planFrom(position.clone(), request);
        if (moveCount(twoLook) <= maxBudget) tryCandidate(twoLook);
      }
      if (bestSuffix) llSuffixCache.set(key, bestSuffix);
      return bestSuffix && bestLen <= maxBudget ? bestSuffix : null;
    }

    // xxcross-1lll mode: O(1) direct 1LLL check first (single verified algorithm + AUF if needed).
    // If a verified 1LLL fits budget, return immediately without scanning multi-step OLL+PLL combos!
    const direct1LLL = findOneLLL(position);
    if (direct1LLL) {
      const row: PlanRow = { stage: 'oll', llCaseId: direct1LLL.id, moves: direct1LLL.moves, oneLook: true };
      llSuffixCache.set(key, [row]);
      return direct1LLL.moves.length <= maxBudget ? [row] : null;
    }

    const variants = findOLLVariants(position, 3);
    // Evaluate OLL + 1-Look PLL fallback only when no O(1) 1LLL was found
    for (const variant of variants) {
      if (variant.moves.length + 7 > bestLen) continue;
      const after = position.clone().applyMoves(variant.moves);
      const pllMatch = recognizeLLCase(after);
      if (pllMatch) {
        const pllMoves = simplify(pllMatch.moves);
        if (variant.moves.length + pllMoves.length <= bestLen && after.clone().applyMoves(pllMoves).isSolved()) {
          tryCandidate([
            { stage: 'oll', llCaseId: variant.id, moves: variant.moves, technique: 'oll1', preserveStart: true },
            { stage: 'pll', llCaseId: pllMatch.item.id, moves: pllMoves, oneLook: true, preserveStart: true },
          ]);
        }
      }
    }

    // Fallback to planFrom only if no OLL variant was recognized at all (never re-run on budget-pruned branches!)
    if (!bestSuffix && variants.length === 0) {
      const twoLook = planFrom(position.clone(), request);
      if (moveCount(twoLook) <= maxBudget) tryCandidate(twoLook);
    }

    if (bestSuffix) llSuffixCache.set(key, bestSuffix);
    return bestSuffix && bestLen <= maxBudget ? bestSuffix : null;
  }

  // Global Layered Beam Search over F2L completion levels (solved = 0 -> 1 -> 2 -> 3 -> 4).
  // Combines Cross, X-Cross, XX-Cross, Open-Slot F2L, Keyhole, Sledgehammer/Edge Control,
  // Multislotting, Backslotting, Pseudoslotting, and Winter Variation (OLL Skip) in one unified search.
  interface BeamState {
    cube: Cube;
    stateKey: string;
    rows: PlanRow[];
    cost: number;
    score: number;
    f2l: ReturnType<typeof recognizeF2L>;
    first: boolean;
  }

  const layers: Map<string, BeamState>[] = Array.from({ length: 5 }, () => new Map());

  const addState = (cube: Cube, rows: PlanRow[], first: boolean, bonus = 0, preF2L?: ReturnType<typeof recognizeF2L>) => {
    const cost = moveCount(rows);
    const f2l = preF2L ?? recognizeF2L(cube.state);
    const solved = f2l.solvedCount;
    const isXXBranch = profile === 'xxcross-1lll' && Boolean(rows[0]?.xxCross);
    const isXBranchZBLL = profile === 'xcross-zbll' && Boolean(rows[0]?.xCross && !rows[0]?.xxCross);
    const slack = effectiveReq.full
      ? (isXXBranch ? 6 : profile === 'xxcross-1lll' ? 3 : profile === 'xcross-zbll' ? (isXBranchZBLL ? 5 : 4) : 2)
      : 0;
    if (solved === 4) {
      const headKey = rows[0]?.moves.join(' ') ?? '';
      const needAltDiversity = altPool.size < 5 && headKey !== '' && !altPool.has(headKey);
      const limit = Math.max(bestCost + slack, needAltDiversity ? bestCost + 5 : bestCost);
      if (cost > limit) return;
      const stateKey = isXXBranch ? `xx:${cube.toString()}` : isXBranchZBLL ? `x:${cube.toString()}` : cube.toString();
      const prevBest = visitedCost.get(stateKey);
      if (prevBest !== undefined && cost >= prevBest) return;
      visitedCost.set(stateKey, cost);
      if (!request.full) consider(rows);
      else {
        const budget = limit - cost;
        // Fast 9-byte OLL check: if top face is not uniform (not OLL-solved), OLL needs >= 6 moves!
        const s = cube.state;
        const tBase = f2l.topFace * 9;
        const tColor = s[tBase + 4]!;
        let ollDone = true;
        for (let k = 0; k < 9; k++) {
          if (s[tBase + k] !== tColor) { ollDone = false; break; }
        }
        if (!ollDone && budget < 6) return;
        const suffix = bestLLSuffix(cube, budget);
        if (suffix) {
          // Only keep the Edge Control (`eo`) tag on the final F2L row when the next row is genuinely ZBLL
          // (never when the insert leads to AUF, natural skip, pure PLL, or an unmapped OLL fallback).
          const last = rows.at(-1);
          const nextIsZBLL = suffix[0]?.stage === 'oll' && suffix[0]?.technique === 'zbll';
          if (last?.stage === 'f2l' && last.technique === 'eo' && !nextIsZBLL) {
            const { technique: _dropEo, ...cleanLast } = last;
            consider([...rows.slice(0, -1), cleanLast, ...suffix]);
          } else {
            consider([...rows, ...suffix]);
          }
        }
      }
      return;
    }

    const branchCap = bestCost + (isXXBranch ? 4 : isXBranchZBLL ? 2 : 0);
    if (cost >= branchCap) return;
    const stateKey = isXXBranch ? `xx:${cube.toString()}` : isXBranchZBLL ? `x:${cube.toString()}` : cube.toString();
    const prevBest = visitedCost.get(stateKey);
    if (prevBest !== undefined && cost >= prevBest) return;
    visitedCost.set(stateKey, cost);

    // Admissible conservative lower bound for remaining pairs
    const openCount = 4 - solved;
    if (cost + (openCount === 1 ? 3 : openCount * 2) >= branchCap) return;

    const topPaired = f2l.slots.filter(s => !s.solved && s.caseType === 'top_paired').length;
    const backSolved = f2l.slots.filter(s => s.solved && s.sides.includes('B')).length;
    const xxPriority = isXXBranch ? 3.5 : isXBranchZBLL ? 1.5 : 0;
    const eoBonus = profile === 'xcross-zbll' && solved === 3 && areLastLayerEdgesOriented(cube, 0) ? 0.6 : 0;
    const score = cost - topPaired * 1.3 - backSolved * 0.25 - bonus - xxPriority - eoBonus;

    const bucket = layers[solved]!;
    const existing = bucket.get(stateKey);
    if (!existing || cost < existing.cost || (cost === existing.cost && score < existing.score)) {
      bucket.set(stateKey, { cube, stateKey, rows, cost, score, f2l, first });
    }
  };

  // Seed layer 0..3 with Cross / X-Cross / XX-Cross starts according to the active CFOP profile.
  let xxSeedCount = 0;
  const cross = route[0]?.stage === 'cross' ? route[0] : undefined;
  if (cross) {
    const after = cube.clone().applyMoves(cross.moves);
    const solvedAfterCross = recognizeF2L(after.state).solvedCount;
    if (profile === 'xxcross-1lll') {
      cross.preserveBoundary = true;
      if (solvedAfterCross >= 2 && isGenuineSimultaneousXXCross(cube, cross.moves)) {
        cross.xCross = true;
        cross.xxCross = true;
        cross.technique = 'xxcross';
      } else if (solvedAfterCross === 1 && isGenuineSimultaneousXCross(cube, cross.moves)) {
        cross.xCross = true;
        cross.technique = 'xcross';
      }
    } else if (profile === 'xcross-zbll' && solvedAfterCross === 1 && isGenuineSimultaneousXCross(cube, cross.moves)) {
      cross.xCross = true;
      cross.technique = 'xcross';
      cross.preserveBoundary = true;
    }
    addState(after, [cross], true);
    if (request.full && solvedAfterCross < 4) {
      const seenCross = new Set<string>([cross.moves.join(' ')]);
      if (profile === 'xcross-zbll') {
        const cap = Math.min(8, cross.moves.length + 2);
        for (const cand of extendedCrossPlans(cube, cap, { maxResults: 8, budgetMs: 8, maxPairs: 1 })) {
          const key = cand.moves.join(' ');
          if (seenCross.has(key) || cand.solvedPairs !== 1 || !isGenuineSimultaneousXCross(cube, cand.moves)) continue;
          seenCross.add(key);
          const row: PlanRow = {
            stage: 'cross',
            moves: cand.moves,
            xCross: true,
            technique: 'xcross',
            preserveBoundary: true,
          };
          addState(cube.clone().applyMoves(cand.moves), [row], false, 2);
        }
      } else if (profile === 'xxcross-1lll') {
        // 1. Directed blockbuilding + D-offset-aware unified beam + reverse MITM for genuine simultaneous XX-Cross (<= 12 moves)
        const xxBudget = options?.fastBeam ? 16 : 40;
        const xxMinNodes = options?.fastBeam ? 10000 : 26000;
        for (const cand of findXXCrossPlans(cube, { maxMoves: 12, budgetMs: xxBudget, minNodes: xxMinNodes, maxResults: 12 })) {
          const key = cand.moves.join(' ');
          if (seenCross.has(key) || cand.solvedPairs < 2) continue;
          seenCross.add(key);
          xxSeedCount++;
          const row: PlanRow = {
            stage: 'cross',
            moves: cand.moves,
            xCross: true,
            xxCross: true,
            technique: 'xxcross',
          };
          addState(cube.clone().applyMoves(cand.moves), [row], false, 2);
        }
        // 2. Keep fast X-Cross / short XX-Cross candidates as competitive fallbacks
        const allowXXExtra = cross.moves.length >= 3;
        const cap = Math.min(8, cross.moves.length + (allowXXExtra ? 3 : 2));
        for (const cand of extendedCrossPlans(cube, cap, { maxResults: 6, budgetMs: 6, preferMinPairs: 2 })) {
          const key = cand.moves.join(' ');
          if (seenCross.has(key)) continue;
          const genuineXX = cand.solvedPairs >= 2 && isGenuineSimultaneousXXCross(cube, cand.moves);
          const genuineX = !genuineXX && cand.solvedPairs === 1 && isGenuineSimultaneousXCross(cube, cand.moves);
          if (cand.solvedPairs >= 2 && !genuineXX) continue;
          if (cand.solvedPairs === 1 && (!genuineX || cand.moves.length > Math.min(8, cross.moves.length + 2))) continue;
          seenCross.add(key);
          const row: PlanRow = {
            stage: 'cross',
            moves: cand.moves,
            preserveBoundary: true,
            ...(genuineXX
              ? { xCross: true, xxCross: true, technique: 'xxcross' as const }
              : genuineX
                ? { xCross: true, technique: 'xcross' as const }
                : {}),
          };
          addState(cube.clone().applyMoves(cand.moves), [row], false, genuineXX ? 3.5 : 0.5);
        }
      }
    }
  } else {
    addState(cube, [], true);
  }

  // Layer-by-layer beam expansion (flat-array F2L BFS + budget-pruned LL makes wide beams blazing fast!)
  const beamWidths = options?.fastBeam
    ? (request.full ? [4, 14, 18, 26] : [3, 10, 12, 14])
    : (request.full ? [7, 28, 38, 60] : [4, 18, 22, 22]);

  const hasStrongXX = profile === 'xxcross-1lll' && request.full && !options?.fastBeam && xxSeedCount >= 3;
  for (let solved = 0; solved < 4; solved++) {
    const capWidth =
      profile === 'xxcross-1lll' && request.full && !options?.fastBeam
        ? (solved === 0 && hasStrongXX
            ? 2
            : solved === 1 && hasStrongXX
              ? 8
              : solved === 2 && hasStrongXX
                ? 36
                : solved === 3
                  ? 128
                  : beamWidths[solved]!)
        : beamWidths[solved]!;
    const allLayer = [...layers[solved]!.values()]
      .filter(st => st.cost < bestCost + (
        profile === 'xxcross-1lll' && (st.rows[0]?.xxCross || rec0.solvedCount >= 2)
          ? 4
          : profile === 'xcross-zbll' && st.rows[0]?.xCross && !st.rows[0]?.xxCross
            ? 2
            : 0
      ))
      .sort((a, b) => a.score - b.score || a.cost - b.cost);
    let states: BeamState[];
    if (profile === 'xxcross-1lll' && solved >= 2 && allLayer.length > capWidth) {
      // Reserve ~75-85% of the beam for genuine XX-Cross branches (preserving diversity across
      // distinct XX-Cross starts!) while keeping competitive X-Cross/Cross fallbacks.
      const xxCap = solved === 2 ? Math.ceil(capWidth * 0.75) : Math.ceil(capWidth * 0.85);
      const allXX = allLayer.filter(st => Boolean(st.rows[0]?.xxCross));
      if (solved === 3 && allXX.length > xxCap) {
        // Slightly favor branches descending from shorter XX-Cross starts so a compact 8-9 move XX-Cross
        // retains its deeper 8-9 move F2L #3 branches (which often lead to LL skips / shorter 1LLL).
        allXX.sort((a, b) =>
          (a.score + 0.35 * a.rows[0]!.moves.length) - (b.score + 0.35 * b.rows[0]!.moves.length) ||
          a.cost - b.cost,
        );
      }
      const xxStates: BeamState[] = [];
      const seenHead = new Map<string, number>();
      const perHeadCap = solved === 2 ? 2 : Math.ceil(xxCap * 0.44);
      for (const st of allXX) {
        if (xxStates.length >= xxCap) break;
        const hk = st.rows[0]!.moves.join(' ');
        const cnt = seenHead.get(hk) ?? 0;
        if (cnt >= perHeadCap && allXX.length > xxCap) continue;
        seenHead.set(hk, cnt + 1);
        xxStates.push(st);
      }
      if (xxStates.length < Math.min(xxCap, allXX.length)) {
        const picked = new Set(xxStates);
        for (const st of allXX) {
          if (xxStates.length >= xxCap) break;
          if (!picked.has(st)) xxStates.push(st);
        }
      }
      const nonXxStates = allLayer.filter(st => !st.rows[0]?.xxCross).slice(0, capWidth - xxStates.length);
      states = [...xxStates, ...nonXxStates];
    } else if (profile === 'xcross-zbll' && solved >= 1 && allLayer.length > capWidth) {
      const xCap = Math.ceil(capWidth * 0.6);
      const xStates = allLayer.filter(st => Boolean(st.rows[0]?.xCross && !st.rows[0]?.xxCross)).slice(0, xCap);
      const nonXStates = allLayer.filter(st => !(st.rows[0]?.xCross && !st.rows[0]?.xxCross)).slice(0, capWidth - xStates.length);
      states = [...xStates, ...nonXStates];
    } else {
      states = allLayer.slice(0, capWidth);
    }

    for (let stIdx = 0; stIdx < states.length; stIdx++) {
      const st = states[stIdx]!;
      const isXXBranch = profile === 'xxcross-1lll' && Boolean(st.rows[0]?.xxCross);
      const isXX1LLLPartial = profile === 'xxcross-1lll' && effectiveReq.full && rec0.solvedCount >= 2;
      const isXBranchZBLL = profile === 'xcross-zbll' && Boolean(st.rows[0]?.xCross && !st.rows[0]?.xxCross);
      const branchCap = bestCost + (isXXBranch || isXX1LLLPartial ? 4 : isXBranchZBLL ? 2 : 0);
      if (st.cost >= branchCap) continue;
      const open = st.f2l.slots.filter(slot => !slot.solved);
      if (!open.length) continue;

      // 1. Pseudoslotting (when >= 2 slots open)
      if (open.length >= 2) {
        for (const ps of findPseudoslotCandidates(st.cube, st.f2l, 2)) {
          if (st.cost + ps.moves.length >= branchCap) continue;
          const targetSlot = open.find(s => s.id === ps.goal) ?? open[0]!;
          const row: PlanRow = {
            stage: 'f2l',
            goal: targetSlot.id,
            slotCode: slotCode(targetSlot.sides),
            f2lCase: f2lNumber(targetSlot),
            pattern: targetSlot.caseType,
            moves: ps.moves,
            technique: ps.technique,
          };
          addState(st.cube.clone().applyMoves(ps.moves), [...st.rows, row], false, 0.5);
        }
      }

      // 2. Joint Last-Slot F2L + 1LLL / AUF / Natural-Skip lookahead (XX-Cross + 1LLL mode only).
      //    Evaluates all distinct-LL-effect last-slot inserts (~60-90 per state across 4 pre-AUFs) in O(1)
      //    with exact intra-F2L turn-joining savings and strict anti-concatenation verification!
      if (open.length === 1 && effectiveReq.full && profile === 'xxcross-1lll') {
        const lastSlot = open[0]!;
        const prevRow = st.rows.at(-1);
        const prevF2LLastMove = prevRow?.stage === 'f2l' ? prevRow.moves.at(-1) : undefined;
        const needAltHeads = st.rows.length === 0 ? 6 : 2;
        const lsCands = findBestLastSlotLookahead(st.cube, st.f2l, lastSlot, {
          maxTotalBudget: Math.max(18, branchCap + 6 - st.cost),
          ...(prevF2LLastMove ? { prevF2LLastMove } : {}),
          maxResults: needAltHeads,
        });
        for (const cand of lsCands) {
          if (st.cost + cand.moves.length >= branchCap + 6) continue;
          const nextCube = st.cube.clone().applyMoves(cand.moves);
          const row: PlanRow = {
            stage: 'f2l',
            goal: lastSlot.id,
            slotCode: slotCode(lastSlot.sides),
            f2lCase: f2lNumber(lastSlot),
            pattern: lastSlot.caseType,
            moves: cand.moves,
            ...(cand.technique ? { technique: cand.technique } : {}),
          };
          addState(nextCube, [...st.rows, row], false, cand.llCost <= 1 ? 4 : 0);
        }
        // Only fall back to classic WV + planF2LCandidates if lookahead returned nothing (safety net)
        if (lsCands.length > 0) continue;
        for (const wv of findWinterVariationCandidates(st.cube, st.f2l, lastSlot)) {
          if (st.cost + wv.moves.length >= branchCap) continue;
          const row: PlanRow = {
            stage: 'f2l',
            goal: lastSlot.id,
            slotCode: slotCode(lastSlot.sides),
            f2lCase: f2lNumber(lastSlot),
            pattern: lastSlot.caseType,
            moves: wv.moves,
            technique: wv.technique,
          };
          addState(st.cube.clone().applyMoves(wv.moves), [...st.rows, row], false, 4);
        }
      }

      // 3. Per-slot F2L candidates (open-slot BFS + alternate angle + Keyhole + Sledgehammer)
      // Sort back slots first for Backslotting tie-breaks.
      open.sort((a, b) => Number(b.sides.includes('B')) - Number(a.sides.includes('B')));
      const isZBLLLastSlot = profile === 'xcross-zbll' && open.length === 1;
      const isXX1LLLPartial2 = isXX1LLLPartial && open.length === 2;
      const perSlotMax = isXX1LLLPartial2
        ? 8
        : isXXBranch
          ? (open.length === 1 ? 8 : open.length === 2 ? 6 : 3)
          : isZBLLLastSlot
            ? 8
            : (open.length === 1 ? (request.full ? 4 : 2) : st.first ? 3 : 2);
      const eoBeforeLastSlot = isZBLLLastSlot ? areLastLayerEdgesOriented(st.cube, 0) : false;
      for (const slot of open) {
        const cands = planF2LCandidates(st.cube, st.f2l, slot, {
          useOpenSlots: true,
          includeSledge: true,
          includeKeyhole: open.length >= 2,
          maxCandidates: perSlotMax,
          ...((isXXBranch && open.length <= 2) || isXX1LLLPartial2 || isZBLLLastSlot ? { wideDiversity: true } : {}),
        });
        const isBack = slot.sides.includes('B');
        for (const cand of cands) {
          if (st.cost + cand.moves.length >= branchCap && open.length > 1) continue;
          if (st.cost + cand.moves.length >= branchCap + 5) continue;
          const nextCube = st.cube.clone().applyMoves(cand.moves);
          const nextF2L = recognizeF2L(nextCube.state);
          const gained = nextF2L.solvedCount - solved;
          let technique: PlanRow['technique'] = gained >= 2 ? 'multislot' : cand.technique;
          if (isZBLLLastSlot && nextF2L.f2lSolved && !technique && !eoBeforeLastSlot && areLastLayerEdgesOriented(nextCube, 0)) {
            technique = 'eo';
          }
          const row: PlanRow = {
            stage: 'f2l',
            goal: slot.id,
            slotCode: slotCode(slot.sides),
            f2lCase: f2lNumber(slot),
            pattern: slot.caseType,
            moves: cand.moves,
            ...(technique ? { technique } : {}),
          };
          addState(nextCube, [...st.rows, row], false, isBack ? 0.25 : 0, nextF2L);
        }
      }
    }
  }
  // Keep top 6 by profile score / joined move count first,
  // then add up to 2 extra shortest routes with uncovered first moves (cap 8).
  const sortedPool = [...altPool.values()].sort((a, b) => a.score - b.score || a.joined - b.joined || a.cost - b.cost);
  const pickedEntries = new Set(sortedPool.slice(0, 6));
  const seenFirstMove = new Set<string>();
  for (const entry of pickedEntries) {
    const firstMove = (useJoin ? joinFullRunTurns(entry.rows) : entry.rows)[0]?.moves[0] ?? '';
    if (firstMove) seenFirstMove.add(firstMove);
  }
  for (const entry of sortedPool) {
    if (pickedEntries.size >= 8) break;
    if (pickedEntries.has(entry)) continue;
    const firstMove = (useJoin ? joinFullRunTurns(entry.rows) : entry.rows)[0]?.moves[0] ?? '';
    if (!firstMove || seenFirstMove.has(firstMove)) continue;
    seenFirstMove.add(firstMove);
    pickedEntries.add(entry);
  }
  let pool: PlanRow[][] = [...pickedEntries]
    .sort((a, b) => a.score - b.score || a.joined - b.joined || a.cost - b.cost)
    .map(entry => entry.rows);
  if (effectiveReq.full && rec0.crossSolved && rec0.solvedCount === 4 && pool.length < 3) {
    const extra = safeFocusedPool(cube, effectiveReq, best);
    const seen = new Set(pool.map(r => r[0]?.moves.join(' ') ?? ''));
    for (const cand of extra) {
      const hk = cand[0]?.moves.join(' ') ?? '';
      if (!hk || seen.has(hk)) continue;
      seen.add(hk);
      pool.push(cand);
      if (pool.length >= 6) break;
    }
    pool = pool.slice(0, 6);
  }
  return { best, pool };
}

function safeFocusedPool(cube: Cube, request: LiveRequest, best: PlanRow[]): PlanRow[][] {
  try {
    return buildFocusedPool(cube, request, best);
  } catch {
    return [];
  }
}

function reachesRequestGoal(
  cube: Cube,
  request: LiveRequest,
  rows: readonly PlanRow[],
  solvedBefore?: readonly string[],
): boolean {
  if (!rows.length || rows[0]?.recovery) return false;
  for (const row of rows) {
    if (!row.moves.length) return false;
  }
  if (request.slot && rows[0]?.stage === 'f2l' && rows[0]?.goal !== request.slot) return false;
  const endCube = cube.clone().applyMoves(rows.flatMap(r => r.moves));
  if (request.full || request.goal === 'pll') {
    return endCube.isSolved();
  }
  if (request.goal === 'oll') {
    const ollEnd = recognizeOLL(endCube.state, 0, 2);
    return ollEnd.f2lSolved && ollEnd.ollSolved;
  }
  if (request.goal === 'f2l') {
    const f2lEnd = recognizeF2L(endCube.state);
    if (!f2lEnd.crossSolved || !f2lEnd.f2lSolved) return false;
    if (solvedBefore) {
      for (const id of solvedBefore) {
        if (!f2lEnd.slots.find(s => s.id === id)?.solved) return false;
      }
    }
    return true;
  }
  const whiteFace = [0, 1, 2, 3, 4, 5].find(f => endCube.state[f * 9 + 4] === 0) ?? -1;
  return whiteFace >= 0 && crossSolved(endCube.state, whiteFace);
}

/**
 * Lightweight replay-verified backup route pool for focused lessons
 * (Cross, single-pair / explicit-slot F2L, OLL, PLL) and full CFOP already in LL.
 * Strictly honors `explicitSlot` / `slot`, verifies full lesson goal completion
 * (including full `f2lSolved` even when multiple slots are open), and keeps routes
 * close in length to `best`.
 */
function buildFocusedPool(cube: Cube, request: LiveRequest, best: PlanRow[]): PlanRow[][] {
  if (!best.length || best[0]?.recovery) return [];
  const startStage = detectCFOPStage(cube.state);
  if (startStage === 'solved' || startStage === 'auf') return [];

  const rec0 = recognizeF2L(cube.state);
  const solvedBefore = rec0.crossSolved ? rec0.slots.filter(s => s.solved).map(s => s.id) : undefined;
  const bestLen = moveCount(best);
  const pool: PlanRow[][] = reachesRequestGoal(cube, request, best, solvedBefore) ? [best] : [];
  const seenHead = new Set<string>(pool.length ? [best[0]!.moves.join(' ')] : []);
  const seenFull = new Set<string>(pool.length ? [best.flatMap(r => r.moves).join(' ')] : []);

  const tryAdd = (rows: PlanRow[], maxExtra = 2) => {
    if (!rows.length || rows[0]?.recovery || pool.length >= 6) return;
    if (!matchesCFOPProfile(rows, request)) return;
    if (moveCount(rows) > bestLen + maxExtra) return;
    const headKey = rows[0]!.moves.join(' ');
    const fullKey = rows.flatMap(r => r.moves).join(' ');
    if (!headKey || seenHead.has(headKey) || seenFull.has(fullKey)) return;
    if (!reachesRequestGoal(cube, request, rows, solvedBefore)) return;
    seenHead.add(headKey);
    seenFull.add(fullKey);
    pool.push(rows);
  };

  if (startStage === 'cross' && request.goal === 'cross' && !request.full) {
    for (const moves of shortestCrossPool(cube, 5, 2)) {
      tryAdd([{ stage: 'cross', moves }], 1);
    }
    return pool;
  }

  if (startStage === 'f2l' && (request.goal === 'f2l' || request.slot)) {
    if (!rec0.crossSolved) return pool;
    const targetId = request.slot ?? best[0]?.goal;
    const targetSlot = rec0.slots.find(s => !s.solved && s.id === targetId);
    if (!targetSlot) return pool;
    const open = rec0.slots.filter(s => !s.solved);

    const buildF2LRoute = (row: PlanRow, slotId: string): PlanRow[] | undefined => {
      const after = cube.clone().applyMoves(row.moves);
      const afterRec = recognizeF2L(after.state);
      if (!afterRec.crossSolved) return undefined;
      if (!afterRec.slots.find(s => s.id === slotId)?.solved) return undefined;
      if (solvedBefore) {
        for (const id of solvedBefore) {
          if (!afterRec.slots.find(s => s.id === id)?.solved) return undefined;
        }
      }
      if (afterRec.f2lSolved && !request.full) return [row];
      try {
        const suffixReq: LiveRequest = {
          state: after.toString(),
          goal: request.goal,
          trainer: false,
          full: request.full,
          ...(request.cfopProfile ? { cfopProfile: request.cfopProfile } : {}),
          ...(request.fourPairs ? { fourPairs: true } : {}),
        };
        const suffix = planFrom(after.clone(), suffixReq);
        return [row, ...suffix];
      } catch {
        return undefined;
      }
    };

    const collectSlotCandidates = (slot: typeof targetSlot, maxCandidates: number) => {
      const cands = planF2LCandidates(cube, rec0, slot, {
        useOpenSlots: open.length >= 2,
        includeSledge: true,
        includeKeyhole: open.length >= 2,
        maxCandidates,
      });
      for (const cand of cands) {
        if (pool.length >= 6) break;
        const after = cube.clone().applyMoves(cand.moves);
        const gained = recognizeF2L(after.state).solvedCount - rec0.solvedCount;
        const technique = gained >= 2 ? 'multislot' as const : cand.technique;
        const row: PlanRow = {
          stage: 'f2l',
          goal: slot.id,
          slotCode: slotCode(slot.sides),
          f2lCase: f2lNumber(slot),
          pattern: slot.caseType,
          moves: cand.moves,
          ...(technique ? { technique } : {}),
        };
        const built = buildF2LRoute(row, slot.id);
        if (built) tryAdd(built, 2);
      }

      const altReply = planF2L(cube, { ...ticket, intent: 'alternative', stage: 'f2l', preferredGoal: slot.id });
      if (altReply.status === 'ready' && altReply.alternative && altReply.alternative.goal === slot.id) {
        const row: PlanRow = {
          stage: 'f2l',
          goal: slot.id,
          slotCode: slotCode(slot.sides),
          f2lCase: f2lNumber(slot),
          pattern: slot.caseType,
          moves: simplify(altReply.alternative.moves),
        };
        const built = buildF2LRoute(row, slot.id);
        if (built) tryAdd(built, 2);
      }
    };

    collectSlotCandidates(targetSlot, 5);
    if (!request.explicitSlot && !request.slot && open.length >= 2) {
      for (const other of open) {
        if (other.id === targetSlot.id || pool.length >= 6) continue;
        collectSlotCandidates(other, 2);
      }
    }
    return pool;
  }

  if (startStage === 'oll') {
    const fullProfile = request.full ? resolveRequestCFOPProfile(request) : undefined;
    if (!request.full || fullProfile === 'standard') {
      const ollReply = planOLL(cube, { ...ticket, intent: 'alternative', stage: 'oll' });
      if (ollReply.status === 'ready' && ollReply.alternative) {
        const altRow: PlanRow = { stage: 'oll', pattern: ollReply.alternative.caseId, moves: ollReply.alternative.moves };
        try {
          const after = cube.clone().applyMoves(altRow.moves);
          const suffix = planFrom(after, request);
          tryAdd([altRow, ...suffix], 2);
        } catch { /* skip */ }
      }
      if (fullProfile === 'standard') return pool;
    }
    let hasDirectZBLL = false;
    if (fullProfile === 'xcross-zbll') {
      const zbll = findZBLL(cube);
      if (zbll) {
        hasDirectZBLL = true;
        tryAdd([{ stage: 'oll', llCaseId: zbll.id, moves: zbll.moves, oneLook: true, technique: 'zbll' }], 2);
      }
    }
    const zbllFallback = fullProfile === 'xcross-zbll' && !hasDirectZBLL
      ? (areLastLayerEdgesOriented(cube, 0) ? 'unmapped' as const : 'no_eo' as const)
      : undefined;
    const variants = fullProfile === 'xcross-zbll'
      ? findStandardOLLVariants(cube, 4)
      : findOLLVariants(cube, 6);
    for (const v of variants) {
      if (pool.length >= 6) break;
      const after = cube.clone().applyMoves(v.moves);
      const ollAfter = recognizeOLL(after.state, 0, 2);
      if (!ollAfter.f2lSolved || !ollAfter.ollSolved) continue;
      if (!request.full) {
        const solvedAll = isSolved(after.state, 3);
        tryAdd([{
          stage: 'oll',
          llCaseId: v.id,
          moves: v.moves,
          ...(solvedAll ? { oneLook: true } : { technique: 'oll1' as const }),
        }], 2);
      } else if (fullProfile === 'xcross-zbll') {
        if (isSolved(after.state, 3)) {
          tryAdd([{ stage: 'oll', llCaseId: v.id, moves: v.moves, technique: 'oll1', preserveStart: true, ...(zbllFallback ? { zbllFallback } : {}) }], 2);
          continue;
        }
        const pllRec = recognizePLL(after.state, 0, 2);
        if (pllRec.phase === 'auf') {
          try {
            const aufRow = nextRow(after, 'auf', request);
            tryAdd([{ stage: 'oll', llCaseId: v.id, moves: v.moves, technique: 'oll1', preserveStart: true, ...(zbllFallback ? { zbllFallback } : {}) }, aufRow], 2);
          } catch { /* skip */ }
          continue;
        }
        const pllMatch = recognizeLLCase(after);
        if (pllMatch && pllMatch.item.kind === 'pll') {
          const pllMoves = simplify(pllMatch.moves);
          if (pllMoves.length && after.clone().applyMoves(pllMoves).isSolved()) {
            tryAdd([
              { stage: 'oll', llCaseId: v.id, moves: v.moves, technique: 'oll1', preserveStart: true, ...(zbllFallback ? { zbllFallback } : {}) },
              { stage: 'pll', llCaseId: pllMatch.item.id, moves: pllMoves, oneLook: true, preserveStart: true },
            ], 2);
          }
        }
      } else {
        if (isSolved(after.state, 3) && isGenuineSingleOneLLL(cube, v.moves)) {
          tryAdd([{ stage: 'oll', llCaseId: v.id, moves: v.moves, oneLook: true }], 2);
          continue;
        }
        const pllMatch = recognizeLLCase(after);
        if (pllMatch && pllMatch.item.kind === 'pll') {
          const pllMoves = simplify(pllMatch.moves);
          if (pllMoves.length && after.clone().applyMoves(pllMoves).isSolved()) {
            tryAdd([
              { stage: 'oll', llCaseId: v.id, moves: v.moves, technique: 'oll1', preserveStart: true },
              { stage: 'pll', llCaseId: pllMatch.item.id, moves: pllMoves, oneLook: true, preserveStart: true },
            ], 2);
          }
        }
      }
    }
    return pool;
  }

  if (startStage === 'pll') {
    const fullProfile = request.full ? resolveRequestCFOPProfile(request) : undefined;
    if (!request.full || fullProfile === 'standard') {
      const pllReply = planPLL(cube, { ...ticket, intent: 'alternative', stage: 'pll' });
      if (pllReply.status === 'ready' && pllReply.alternative) {
        const altRow: PlanRow = { stage: 'pll', pattern: pllReply.alternative.caseId, moves: pllReply.alternative.moves };
        try {
          const after = cube.clone().applyMoves(altRow.moves);
          const suffix = planFrom(after, request);
          tryAdd([altRow, ...suffix], 2);
        } catch { /* skip */ }
      }
      if (fullProfile === 'standard') return pool;
    }
    const direct = recognizeLLCase(cube);
    const filterCaseId = direct && direct.item.kind === 'pll' ? direct.item.id : undefined;
    for (const v of findPLLVariants(cube, { ...(filterCaseId ? { filterCaseId } : {}), maxResults: 5 })) {
      const preserve = fullProfile === 'xcross-zbll' || fullProfile === 'xxcross-1lll';
      tryAdd([{ stage: 'pll', llCaseId: v.id, moves: v.moves, oneLook: true, ...(preserve ? { preserveStart: true } : {}) }], 2);
    }
    return pool;
  }

  return pool;
}

function planFrom(cube:Cube, request:LiveRequest):PlanRow[] {
  const rows:PlanRow[] = [];
  const limit = request.goal === 'pll' ? rank('auf') : rank(request.goal);
  for (let i=0; i<14; i++) {
    const stage = detectCFOPStage(cube.state);
    if (stage === 'solved' || rank(stage) > limit) return rows;
    const row = i === 0 && request.prefix ? request.prefix : nextRow(cube,stage,request);
    if (!row.moves.length) throw new Error('Empty step');
    const recovery = Boolean(row.recovery) || (!request.full && rank(row.stage) < rank(request.goal));
    // Identify the position BEFORE this row, independently of the two-look
    // algorithm chosen to teach it. A prefix can be mid-trigger.
    const step:PlanRow = {...row, recovery};
    if (row.stage === stage && (stage === 'oll' || stage === 'pll')) {
      const id = row.llCaseId ?? recognizeLLCase(cube)?.item.id;
      if (id) step.llCaseId = id;
    } else if (row.stage === 'f2l' && row.goal && !row.slotCode) {
      const slot = recognizeF2L(cube.state).slots.find(s=>s.id === row.goal);
      if (slot) {
        step.slotCode = slotCode(slot.sides);
        step.f2lCase = f2lNumber(slot);
      }
    }
    rows.push(step);
    cube.applyMoves(row.moves);
  }
  throw new Error('Lesson did not converge');
}
