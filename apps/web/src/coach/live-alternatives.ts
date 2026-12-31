import { crossSolved, Cube, FACE_NAMES, invert, isSolved, simplify } from '@rubik/engine';
import { slotCode } from './case-names';
import { CFOP_STAGES, detectCFOPStage } from './cfop-run';
import type { CFOPStage } from './cfop-run';
import { extendedCrossPlans, findXXCrossPlans, isGenuineSimultaneousXCross, isGenuineSimultaneousXXCross, shortestCross } from './cross-solver';
import { f2lNumber } from './f2l-cases';
import { recognizeF2L } from './f2l-recognition';
import { planF2L, planF2LCandidates } from './f2l-solver';
import { findOLLVariants, findOneLLL, findPLLVariants, findStandardOLLVariants } from './ll-advanced';
import { recognizeLLCase } from './ll-trainer';
import { buildLivePlanWithAlts } from './live-plan';
import {
  joinFullRunTurns,
  matchesCFOPProfile,
  moveCount,
  resolveRequestCFOPProfile,
  shouldJoinFullRunTurns,
} from './live-route';
import type { LiveRequest, PlanRow } from './live-route';
import { OLL_ALGORITHMS, recognizeOLL, topTurn } from './oll';
import { PLL_ALGORITHMS, recognizePLL } from './pll';
import { findPseudoslotCandidates } from './pseudoslot';
import { findWinterVariationCandidates } from './winter-variation';
import { areLastLayerEdgesOriented, findZBLL, isGenuineSingleZBLL } from './zbll-bank';

const TICKET = {
  sessionId: 'alt',
  revision: 0,
  requestId: 'alt',
  targetCenter: 0,
  frontCenter: 2,
  method: 'cfop',
  intent: 'alternative',
} as const;

const FACE_TURNS = [...FACE_NAMES].flatMap(f => [f, f + "'", f + '2']);

function rank(stage: CFOPStage): number {
  return stage === 'solved' ? CFOP_STAGES.length : CFOP_STAGES.indexOf(stage);
}

function faceForColor(state: Uint8Array, color: number): number {
  for (let f = 0; f < 6; f++) {
    if (state[f * 9 + 4] === color) return f;
  }
  return -1;
}

function mapTwoLookPLLMove(move: string, frame: number[]): string {
  const suffix = move.slice(1);
  if (move[0] !== 'M') return FACE_NAMES[frame[FACE_NAMES.indexOf(move[0]!)]!]! + suffix;
  const left = FACE_NAMES[frame[4]!]!;
  const slice = 'LR'.includes(left) ? 'M' : 'DU'.includes(left) ? 'E' : 'S';
  return 'LDF'.includes(left) ? slice + suffix : invert([slice + suffix])[0]!;
}

function findExtraPLLVariants(cube: Cube) {
  return findPLLVariants(cube);
}

function twoLookOLLSteps(cube: Cube): PlanRow[] {
  const rec = recognizeOLL(cube.state, 0, 2);
  if (!rec.f2lSolved || rec.ollSolved || !rec.caseId) return [];
  const [front, right, back, left] = rec.sides;
  const frame = [rec.topFace, right!, front!, (rec.topFace + 3) % 6, left!, back!];
  const alg = OLL_ALGORITHMS[rec.caseId].split(' ').map(m =>
    FACE_NAMES[frame[FACE_NAMES.indexOf(m[0]!)]!]! + m.slice(1));
  const llId = recognizeLLCase(cube)?.item.id;
  const rows: PlanRow[] = [];
  for (const auf of rec.equivalentAufs) {
    const moves = simplify([...topTurn(FACE_NAMES[rec.topFace]!, auf), ...alg]);
    if (!moves.length) continue;
    const after = cube.clone().applyMoves(moves);
    const afterRec = recognizeOLL(after.state, 0, 2);
    if (!afterRec.f2lSolved || afterRec.edgeOrientedCount !== 4) continue;
    if (rec.phase === 'corners' && !afterRec.ollSolved) continue;
    rows.push({
      stage: 'oll',
      pattern: rec.caseId,
      ...(llId ? { llCaseId: llId } : {}),
      moves,
    });
  }
  return rows;
}

function twoLookPLLSteps(cube: Cube): PlanRow[] {
  const rec = recognizePLL(cube.state, 0, 2);
  if (!rec.f2lSolved || !rec.ollSolved || !rec.caseId || rec.phase === 'auf') return [];
  const [front, right, back, left] = rec.sides;
  const frame = [rec.topFace, right!, front!, (rec.topFace + 3) % 6, left!, back!];
  const alg = PLL_ALGORITHMS[rec.caseId as Exclude<typeof rec.caseId, 'auf_only'>]
    .split(' ')
    .map(m => mapTwoLookPLLMove(m, frame));
  const llId = recognizeLLCase(cube)?.item.id;
  const rows: PlanRow[] = [];
  for (const auf of rec.equivalentAufs) {
    const moves = simplify([...topTurn(FACE_NAMES[rec.topFace]!, auf), ...alg]);
    if (!moves.length) continue;
    const after = cube.clone().applyMoves(moves);
    const afterRec = recognizePLL(after.state, 0, 2);
    if (!afterRec.f2lSolved || !afterRec.ollSolved || afterRec.headlightCount !== 4) continue;
    if (rec.phase === 'edges' && afterRec.barCount !== 4) continue;
    rows.push({
      stage: 'pll',
      pattern: rec.caseId,
      ...(llId ? { llCaseId: llId } : {}),
      moves,
    });
  }
  return rows;
}

function verifyCandidateRoute(
  startCube: Cube,
  rows: readonly PlanRow[],
  request: LiveRequest,
  previouslySolvedSlots: ReadonlySet<string>,
  requiredSlotId?: string,
): boolean {
  if (!rows.length || rows.some(r => !r.moves.length)) return false;
  if (requiredSlotId && (rows[0]!.stage !== 'f2l' || rows[0]!.goal !== requiredSlotId)) return false;

  const afterFirst = startCube.clone();
  try {
    afterFirst.applyMoves(rows[0]!.moves);
  } catch {
    return false;
  }

  const endCube = startCube.clone();
  try {
    for (const row of rows) endCube.applyMoves(row.moves);
  } catch {
    return false;
  }

  const startStage = detectCFOPStage(startCube.state, 0, 2);

  // Preserve solved progress after step 0 (unless step 0 intentionally joins into next stage on full CFOP).
  if (!request.full || !rows[0]!.joinsNext) {
    if (startStage === 'f2l' && rows[0]!.stage === 'f2l') {
      const f2lAfterFirst = recognizeF2L(afterFirst.state, 0);
      if (!f2lAfterFirst.crossSolved) return false;
      for (const solvedId of previouslySolvedSlots) {
        if (!f2lAfterFirst.slots.find(s => s.id === solvedId)?.solved) return false;
      }
      if (rows[0]!.goal && !f2lAfterFirst.slots.find(s => s.id === rows[0]!.goal)?.solved) return false;
    } else if (startStage === 'oll' && rows[0]!.stage === 'oll') {
      const ollAfterFirst = recognizeOLL(afterFirst.state, 0, 2);
      if (!ollAfterFirst.f2lSolved) return false;
      if (rows[0]!.oneLook && !afterFirst.isSolved()) return false;
      if (rows[0]!.technique === 'oll1' && !ollAfterFirst.ollSolved) return false;
    } else if (startStage === 'pll' && rows[0]!.stage === 'pll') {
      const pllAfterFirst = recognizePLL(afterFirst.state, 0, 2);
      if (!pllAfterFirst.f2lSolved || !pllAfterFirst.ollSolved) return false;
      if (rows[0]!.oneLook && !afterFirst.isSolved()) return false;
    }
  }

  // Strictly verify displayed XX-Cross, boundary-preserved Cross/X-Cross, 1LLL, and ZBLL milestones after any turn joining.
  if (rows[0]!.stage === 'cross' && rows[0]!.xxCross) {
    if (!isGenuineSimultaneousXXCross(startCube, rows[0]!.moves)) return false;
  } else if (rows[0]!.stage === 'cross' && rows[0]!.preserveBoundary && rows[0]!.xCross) {
    if (!isGenuineSimultaneousXCross(startCube, rows[0]!.moves)) return false;
  } else if (rows[0]!.stage === 'cross' && rows[0]!.preserveBoundary) {
    const cf = faceForColor(afterFirst.state, 0);
    if (cf < 0 || !crossSolved(afterFirst.state, cf)) return false;
  }
  const oneLookOllIdx = rows.findIndex(r => r.stage === 'oll' && (r.oneLook || r.technique === 'zbll'));
  if (oneLookOllIdx >= 0) {
    if (rows.some((r, idx) => idx > oneLookOllIdx && r.stage === 'pll')) return false;
    const preOll = startCube.clone();
    try {
      for (let i = 0; i < oneLookOllIdx; i++) preOll.applyMoves(rows[i]!.moves);
    } catch {
      return false;
    }
    const f2lBeforeOll = recognizeF2L(preOll.state, 0);
    if (!f2lBeforeOll.f2lSolved) return false;
    const ollRow = rows[oneLookOllIdx]!;
    if (ollRow.technique === 'zbll') {
      if (!isGenuineSingleZBLL(preOll, ollRow.moves)) return false;
    } else {
      const ollMoves = ollRow.moves;
      if (ollMoves.length > 16 || !preOll.clone().applyMoves(ollMoves).isSolved()) return false;
    }
  }
  // Verify displayed milestones before boundary-protected OLL fallback / PLL rows and EO tags (X-Cross + ZBLL).
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.stage === 'f2l' && row.technique === 'eo') {
      const next = rows[i + 1];
      if (!next || next.stage !== 'oll' || next.technique !== 'zbll') return false;
    }
    if (row.preserveStart && (row.stage === 'oll' || row.stage === 'pll')) {
      const pre = startCube.clone();
      try {
        for (let j = 0; j < i; j++) pre.applyMoves(rows[j]!.moves);
      } catch {
        return false;
      }
      if (row.stage === 'oll') {
        const ollPre = recognizeOLL(pre.state, 0, 2);
        if (!ollPre.f2lSolved || ollPre.ollSolved) return false;
        if (row.zbllFallback === 'no_eo' && areLastLayerEdgesOriented(pre, 0)) return false;
        if (row.zbllFallback === 'unmapped' && (!areLastLayerEdgesOriented(pre, 0) || Boolean(findZBLL(pre)))) return false;
      } else if (row.stage === 'pll') {
        const pllPre = recognizePLL(pre.state, 0, 2);
        if (!pllPre.f2lSolved || !pllPre.ollSolved) return false;
      }
    }
  }

  // Final goal verification by lesson type
  if (request.full || request.goal === 'pll') {
    return endCube.isSolved();
  }
  if (request.goal === 'oll') {
    const ollEnd = recognizeOLL(endCube.state, 0, 2);
    return ollEnd.f2lSolved && ollEnd.ollSolved;
  }
  if (request.goal === 'f2l') {
    const f2lEnd = recognizeF2L(endCube.state, 0);
    if (!f2lEnd.crossSolved) return false;
    for (const solvedId of previouslySolvedSlots) {
      if (!f2lEnd.slots.find(s => s.id === solvedId)?.solved) return false;
    }
    return f2lEnd.f2lSolved;
  }
  // goal === 'cross'
  const crossFace = faceForColor(endCube.state, 0);
  return crossFace >= 0 && crossSolved(endCube.state, crossFace);
}

function finalizeCandidate(rows: PlanRow[], request: LiveRequest): PlanRow[] {
  const clean = rows.map(r => ({ ...r, moves: r.moves.slice() }));
  return shouldJoinFullRunTurns(request) ? joinFullRunTurns(clean) : clean;
}

function buildSuffix(afterFirst: Cube, request: LiveRequest): PlanRow[] {
  const stage = detectCFOPStage(afterFirst.state, 0, 2);
  const limit = request.goal === 'pll' ? rank('auf') : rank(request.goal);
  if (stage === 'solved' || rank(stage) > limit) return [];
  const subReq: LiveRequest = {
    state: afterFirst.toString(),
    goal: request.goal,
    trainer: false,
    full: request.full,
    ...(request.cfopProfile ? { cfopProfile: request.cfopProfile } : {}),
    ...(request.fourPairs ? { fourPairs: true } : {}),
  };
  return buildLivePlanWithAlts(subReq, { fastBeam: true }).best;
}

/**
 * Compute genuinely distinct, replay-verified alternative routes from the real cube state,
 * comparing against the exact currently displayed move sequence (post-join for full CFOP).
 *
 * Returns ONLY alternatives (never duplicates the displayed route). Callers prepend the
 * exact original route at index 0 so cycling always returns to the original optimal plan.
 */
export function buildLiveAlternatives(
  request: LiveRequest,
  displayedRows: readonly PlanRow[],
  maxAlternatives = 3,
  precomputedPool?: readonly PlanRow[][],
): PlanRow[][] {
  if (request.trainer || maxAlternatives <= 0) return [];
  const cube = Cube.fromString(request.state);
  if (cube.isSolved()) return [];

  const startStage = detectCFOPStage(cube.state, 0, 2);
  const limit = request.goal === 'pll' ? rank('auf') : rank(request.goal);
  if (startStage === 'solved' || rank(startStage) > limit) return [];

  // Mid-algorithm or prerequisite-broken states must not fabricate fake alternatives.
  if (!request.full && rank(startStage) < rank(request.goal)) return [];
  if (displayedRows[0]?.recovery) return [];
  if (startStage === 'auf') return [];

  const displayedNormalized = displayedRows.length ? displayedRows.map(r => ({ ...r, moves: r.moves.slice() })) : [];
  const displayedFullSeq = displayedNormalized.flatMap(r => r.moves).join(' ');
  const displayedHeadSeq = displayedNormalized[0]?.moves.join(' ') ?? '';
  const f2lNow = recognizeF2L(cube.state, 0);
  const previouslySolvedSlots = new Set(f2lNow.slots.filter(s => s.solved).map(s => s.id));
  const requiredSlotId = request.explicitSlot && request.slot ? request.slot : undefined;

  const seenFull = new Set<string>(displayedFullSeq ? [displayedFullSeq] : []);
  const seenHead = new Set<string>(displayedHeadSeq ? [displayedHeadSeq] : []);
  const accepted: { rows: PlanRow[]; cost: number; priority: number }[] = [];

  const profile = request.full ? resolveRequestCFOPProfile(request) : undefined;

  const tryAccept = (rawRows: PlanRow[], priority: number) => {
    const finalized = finalizeCandidate(rawRows, request);
    if (!finalized.length) return;
    if (!matchesCFOPProfile(finalized, request)) return;
    const fullSeq = finalized.flatMap(r => r.moves).join(' ');
    const headSeq = finalized[0]!.moves.join(' ');
    if (seenFull.has(fullSeq) || seenHead.has(headSeq)) return;
    if (!verifyCandidateRoute(cube, finalized, request, previouslySolvedSlots, requiredSlotId)) return;
    seenFull.add(fullSeq);
    seenHead.add(headSeq);
    accepted.push({ rows: finalized, cost: moveCount(finalized), priority });
  };

  // Reuse verified distinct routes already discovered during the primary beam search
  // (e.g. X-Cross / XX-Cross / alternate Cross / alternate F2L starts for CFOP and F2L4).
  if (precomputedPool?.length) {
    for (const pooledRows of precomputedPool) {
      if (accepted.length >= maxAlternatives) break;
      tryAccept(pooledRows, 0);
    }
    if (accepted.length >= maxAlternatives) {
      accepted.sort((a, b) => a.priority - b.priority || a.cost - b.cost);
      return accepted.slice(0, maxAlternatives).map(a => a.rows);
    }
  }

  if (startStage === 'cross') {
    const shortMoves = shortestCross(cube);
    const crossCandidates: { row: PlanRow; priority: number }[] = [];
    const seenCrossMoves = new Set<string>();
    const pushCross = (row: PlanRow, priority: number) => {
      const key = row.moves.join(' ');
      if (!row.moves.length || seenCrossMoves.has(key)) return;
      seenCrossMoves.add(key);
      crossCandidates.push({ row, priority });
    };

    const tagCross = (moves: string[], solvedPairs: number): PlanRow => {
      if (profile === 'standard') return { stage: 'cross', moves };
      if (profile === 'xcross-zbll') {
        const genuineX = solvedPairs === 1 && isGenuineSimultaneousXCross(cube, moves);
        return genuineX
          ? { stage: 'cross', moves, xCross: true, technique: 'xcross', preserveBoundary: true }
          : { stage: 'cross', moves };
      }
      const genuineXX = solvedPairs >= 2 && isGenuineSimultaneousXXCross(cube, moves);
      const genuineX = !genuineXX && solvedPairs === 1 && isGenuineSimultaneousXCross(cube, moves);
      return {
        stage: 'cross',
        moves,
        preserveBoundary: true,
        ...(genuineXX
          ? { xCross: true, xxCross: true, technique: 'xxcross' as const }
          : genuineX
            ? { xCross: true, technique: 'xcross' as const }
            : {}),
      };
    };

    // 1. Direct shortest Cross (often a great simpler alternative when displayed route is X-Cross/XX-Cross).
    if (shortMoves.length) {
      const afterShort = cube.clone().applyMoves(shortMoves);
      const solvedPairs = recognizeF2L(afterShort.state, 0).solvedCount;
      pushCross(tagCross(shortMoves, solvedPairs), 0);
    }

    // 2. Extended Cross (X-Cross / XX-Cross) candidates — strictly gated by CFOP profile.
    if (!request.full || profile === 'xcross-zbll' || profile === 'xxcross-1lll') {
      if (profile === 'xxcross-1lll') {
        const xxMax = Math.min(12, Math.max(10, shortMoves.length + 6));
        for (const cand of findXXCrossPlans(cube, { maxMoves: xxMax, budgetMs: 16, maxResults: 4 })) {
          pushCross(tagCross(cand.moves, cand.solvedPairs), 0);
        }
      }
      const xCap = profile === 'xxcross-1lll'
        ? Math.min(8, shortMoves.length + 3)
        : Math.min(8, shortMoves.length + 2);
      const xOpts = profile === 'xcross-zbll'
        ? { maxResults: 7, budgetMs: 8, maxPairs: 1 }
        : profile === 'xxcross-1lll'
          ? { maxResults: 7, budgetMs: 6, preferMinPairs: 2 }
          : { maxResults: 6, budgetMs: 6 };
      for (const cand of extendedCrossPlans(cube, xCap, xOpts)) {
        if (profile === 'xcross-zbll' && (cand.solvedPairs !== 1 || !isGenuineSimultaneousXCross(cube, cand.moves))) continue;
        if (cand.solvedPairs >= 2 && !isGenuineSimultaneousXXCross(cube, cand.moves)) continue;
        pushCross(tagCross(cand.moves, cand.solvedPairs), cand.solvedPairs >= 2 ? 0 : 1);
      }
    }

    // 3. Alternate pure Cross sequences starting with a different first turn.
    const maxPureLen = Math.min(8, shortMoves.length + 2);
    for (const firstTurn of FACE_TURNS) {
      if (firstTurn === shortMoves[0]) continue;
      const next = cube.clone().applyMove(firstTurn);
      const rest = shortestCross(next);
      const combined = simplify([firstTurn, ...rest]);
      if (!combined.length || combined.length > maxPureLen) continue;
      const after = cube.clone().applyMoves(combined);
      const solvedPairs = recognizeF2L(after.state, 0).solvedCount;
      pushCross(tagCross(combined, solvedPairs), 2);
    }

    crossCandidates.sort((a, b) => a.priority - b.priority || a.row.moves.length - b.row.moves.length);
    const maxTry = request.full ? Math.min(crossCandidates.length, maxAlternatives + 2) : crossCandidates.length;
    let builtSuffixCount = 0;
    for (let i = 0; i < maxTry && accepted.length < maxAlternatives; i++) {
      const { row, priority } = crossCandidates[i]!;
      if (seenHead.has(row.moves.join(' '))) continue;
      if (!request.full) {
        tryAccept([row], priority);
      } else {
        if (builtSuffixCount >= maxAlternatives + 1) break;
        builtSuffixCount++;
        try {
          const suffix = buildSuffix(cube.clone().applyMoves(row.moves), request);
          tryAccept([row, ...suffix], priority);
        } catch { /* skip non-converging candidate */ }
      }
    }
  } else if (startStage === 'f2l') {
    const open = f2lNow.slots.filter(s => !s.solved);
    const primaryGoal = requiredSlotId
      ?? (displayedNormalized[0]?.stage === 'f2l' ? displayedNormalized[0].goal : undefined)
      ?? (request.slot && open.some(s => s.id === request.slot) ? request.slot : undefined)
      ?? open[0]?.id;
    const primarySlot = open.find(s => s.id === primaryGoal) ?? open[0];
    const stepCandidates: { row: PlanRow; priority: number }[] = [];
    const seenStep = new Set<string>();

    const pushF2L = (row: PlanRow, priority: number) => {
      const key = `${row.goal ?? ''}|${row.moves.join(' ')}`;
      if (!row.moves.length || seenStep.has(key)) return;
      seenStep.add(key);
      stepCandidates.push({ row, priority });
    };

    const collectForSlot = (slot: typeof open[number], basePriority: number, maxCands: number) => {
      // Advanced open-slot / keyhole / sledgehammer / multislot candidates
      const cands = planF2LCandidates(cube, f2lNow, slot, {
        useOpenSlots: open.length >= 2,
        includeSledge: true,
        includeKeyhole: open.length >= 2,
        maxCandidates: maxCands,
      });
      for (const cand of cands) {
        const after = cube.clone().applyMoves(cand.moves);
        const gained = recognizeF2L(after.state, 0).solvedCount - f2lNow.solvedCount;
        const technique = gained >= 2 ? 'multislot' as const : cand.technique;
        pushF2L({
          stage: 'f2l',
          goal: slot.id,
          slotCode: slotCode(slot.sides),
          f2lCase: f2lNumber(slot),
          pattern: slot.caseType,
          moves: cand.moves,
          ...(technique ? { technique } : {}),
        }, basePriority + (technique ? 0 : 1));
      }

      // Winter Variation / OLL Skip on last slot (dedicated F2L or XX-Cross + 1LLL only)
      if (open.length === 1 && (!request.full || profile === 'xxcross-1lll')) {
        for (const wv of findWinterVariationCandidates(cube, f2lNow, slot)) {
          pushF2L({
            stage: 'f2l',
            goal: slot.id,
            slotCode: slotCode(slot.sides),
            f2lCase: f2lNumber(slot),
            pattern: slot.caseType,
            moves: wv.moves,
            technique: wv.technique,
          }, basePriority);
        }
      }

      // Standard F2L solver primary + alternative (strictly preserving all other slots)
      const stdReply = planF2L(cube, { ...TICKET, stage: 'f2l', preferredGoal: slot.id });
      if (stdReply.status === 'ready') {
        for (const step of [stdReply.step, stdReply.alternative]) {
          if (!step || step.goal !== slot.id) continue;
          pushF2L({
            stage: 'f2l',
            goal: slot.id,
            slotCode: slotCode(slot.sides),
            f2lCase: f2lNumber(slot),
            pattern: slot.caseType,
            moves: simplify(step.moves),
          }, basePriority + 2);
        }
      }
    };

    if (primarySlot) {
      collectForSlot(primarySlot, 0, 6);
    }

    // Pseudoslotting candidates (when >= 2 slots open)
    if (open.length >= 2) {
      for (const ps of findPseudoslotCandidates(cube, f2lNow, 3)) {
        if (requiredSlotId && ps.goal !== requiredSlotId) continue;
        const target = open.find(s => s.id === ps.goal) ?? primarySlot;
        if (!target) continue;
        pushF2L({
          stage: 'f2l',
          goal: target.id,
          slotCode: slotCode(target.sides),
          f2lCase: f2lNumber(target),
          pattern: target.caseType,
          moves: ps.moves,
          technique: ps.technique,
        }, target.id === primaryGoal ? 0 : 2);
      }
    }

    // In F2L 4-pair or full CFOP without an explicit slot lock, also offer starting with another open slot.
    if (!requiredSlotId && (request.fourPairs || request.full)) {
      for (const slot of open) {
        if (slot.id === primaryGoal) continue;
        collectForSlot(slot, 3, 2);
      }
    }

    stepCandidates.sort((a, b) => a.priority - b.priority || a.row.moves.length - b.row.moves.length);
    for (const { row, priority } of stepCandidates) {
      if (accepted.length >= maxAlternatives) break;
      if (seenHead.has(row.moves.join(' '))) continue;
      // Quick pre-check before building expensive suffix
      const afterFirst = cube.clone().applyMoves(row.moves);
      const afterRec = recognizeF2L(afterFirst.state, 0);
      if (!afterRec.crossSolved) continue;
      if (row.goal && !afterRec.slots.find(s => s.id === row.goal)?.solved) continue;
      if ([...previouslySolvedSlots].some(id => !afterRec.slots.find(s => s.id === id)?.solved)) continue;

      try {
        const suffix = buildSuffix(afterFirst, request);
        tryAccept([row, ...suffix], priority);
      } catch { /* skip non-converging candidate */ }
    }
  } else if (startStage === 'oll') {
    const ollCandidates: { rows: PlanRow[]; priority: number }[] = [];

    if (profile !== 'standard') {
      let hasDirectZBLL = false;
      if (profile === 'xcross-zbll') {
        const directZBLL = findZBLL(cube);
        if (directZBLL) {
          hasDirectZBLL = true;
          ollCandidates.push({
            rows: [{ stage: 'oll', llCaseId: directZBLL.id, moves: directZBLL.moves, oneLook: true, technique: 'zbll' }],
            priority: 0,
          });
        }
      } else if (profile === 'xxcross-1lll') {
        const direct1LLL = findOneLLL(cube);
        if (direct1LLL) {
          ollCandidates.push({
            rows: [{ stage: 'oll', llCaseId: direct1LLL.id, moves: direct1LLL.moves, oneLook: true }],
            priority: 0,
          });
        }
      }
      // Only tag zbllFallback when ZBLL is genuinely unavailable (never mark `unmapped` when
      // a ZBLL exists and the learner simply asks Cách khác for an alternate OLL -> PLL route!).
      const zbllFallback = profile === 'xcross-zbll' && !hasDirectZBLL
        ? (areLastLayerEdgesOriented(cube, 0) ? 'unmapped' as const : 'no_eo' as const)
        : undefined;
      const variants = profile === 'xcross-zbll'
        ? findStandardOLLVariants(cube, 6)
        : findOLLVariants(cube, 12);

      for (const v of variants) {
        const after = cube.clone().applyMoves(v.moves);
        const ollAfter = recognizeOLL(after.state, 0, 2);
        if (!ollAfter.f2lSolved || !ollAfter.ollSolved) continue;

        if (!request.full) {
          // Dedicated OLL lesson: 1-look OLL (or 1LLL if it happens to solve the whole cube)
          const solvedAll = isSolved(after.state, 3);
          ollCandidates.push({
            rows: [{
              stage: 'oll',
              llCaseId: v.id,
              moves: v.moves,
              ...(solvedAll ? { oneLook: true } : { technique: 'oll1' as const }),
            }],
            priority: solvedAll ? 0 : 1,
          });
        } else if (profile === 'xcross-zbll') {
          // Honest OLL -> PLL fallback when EO is missing or the ZBLL case is outside the current bank.
          if (isSolved(after.state, 3)) {
            ollCandidates.push({
              rows: [{ stage: 'oll', llCaseId: v.id, moves: v.moves, technique: 'oll1', preserveStart: true, ...(zbllFallback ? { zbllFallback } : {}) }],
              priority: 1,
            });
            continue;
          }
          const pllAfter = recognizePLL(after.state, 0, 2);
          if (pllAfter.phase === 'auf') {
            const aufRows = buildSuffix(after, request);
            ollCandidates.push({
              rows: [{ stage: 'oll', llCaseId: v.id, moves: v.moves, technique: 'oll1', preserveStart: true, ...(zbllFallback ? { zbllFallback } : {}) }, ...aufRows],
              priority: 1,
            });
            continue;
          }
          const directPll = recognizeLLCase(after);
          const filterCaseId = directPll && directPll.item.kind === 'pll' ? directPll.item.id : undefined;
          for (const pv of findPLLVariants(after, { ...(filterCaseId ? { filterCaseId } : {}), maxResults: 3 })) {
            ollCandidates.push({
              rows: [
                { stage: 'oll', llCaseId: v.id, moves: v.moves, technique: 'oll1', preserveStart: true, ...(zbllFallback ? { zbllFallback } : {}) },
                { stage: 'pll', llCaseId: pv.id, moves: pv.moves, oneLook: true, preserveStart: true },
              ],
              priority: 1,
            });
          }
        } else {
          // xxcross-1lll: check direct 1LLL, 1LLL + AUF, or OLL + 1-look PLL
          if (isSolved(after.state, 3)) {
            ollCandidates.push({
              rows: [{ stage: 'oll', llCaseId: v.id, moves: v.moves, oneLook: true }],
              priority: 0,
            });
            continue;
          }
          const pllAfter = recognizePLL(after.state, 0, 2);
          if (pllAfter.phase === 'auf') {
            const aufRow = buildSuffix(after, request);
            const combined = simplify([...v.moves, ...aufRow.flatMap(r => r.moves)]);
            if (combined.length && cube.clone().applyMoves(combined).isSolved()) {
              ollCandidates.push({
                rows: [{ stage: 'oll', llCaseId: v.id, moves: combined, oneLook: true }],
                priority: 0,
              });
              continue;
            }
          }
          const pllMatch = recognizeLLCase(after);
          if (pllMatch && pllMatch.item.kind === 'pll') {
            const pllMoves = simplify(pllMatch.moves);
            if (pllMoves.length && after.clone().applyMoves(pllMoves).isSolved()) {
              ollCandidates.push({
                rows: [
                  { stage: 'oll', llCaseId: v.id, moves: v.moves, technique: 'oll1', preserveStart: true },
                  { stage: 'pll', llCaseId: pllMatch.item.id, moves: pllMoves, oneLook: true, preserveStart: true },
                ],
                priority: 1,
              });
            }
          }
        }
      }
    }

    // 2. 2-look OLL steps — primary for standard CFOP & dedicated OLL,
    //    fallback for advanced modes ONLY when zero valid mode-appropriate candidates exist.
    if (!request.full || profile === 'standard' || ollCandidates.length === 0) {
      for (const twoLookRow of twoLookOLLSteps(cube)) {
        try {
          const suffix = buildSuffix(cube.clone().applyMoves(twoLookRow.moves), request);
          ollCandidates.push({ rows: [twoLookRow, ...suffix], priority: profile === 'standard' ? 0 : 2 });
        } catch { /* skip */ }
      }
    }

    ollCandidates.sort((a, b) => a.priority - b.priority || moveCount(a.rows) - moveCount(b.rows));
    for (const cand of ollCandidates) {
      if (accepted.length >= maxAlternatives) break;
      tryAccept(cand.rows, cand.priority);
    }
  } else if (startStage === 'pll') {
    const pllCandidates: { rows: PlanRow[]; priority: number }[] = [];

    // 1. 1-look PLL variants (advanced CFOP & dedicated PLL; never in standard CFOP)
    if (profile !== 'standard') {
      const preserve = profile === 'xcross-zbll' || profile === 'xxcross-1lll';
      for (const v of findExtraPLLVariants(cube)) {
        pllCandidates.push({
          rows: [{ stage: 'pll', llCaseId: v.id, moves: v.moves, oneLook: true, ...(preserve ? { preserveStart: true } : {}) }],
          priority: 0,
        });
      }
    }

    // 2. 2-look PLL steps (primary for standard CFOP & dedicated PLL; fallback ONLY if advanced has none)
    if (!request.full || profile === 'standard' || pllCandidates.length === 0) {
      for (const twoLookRow of twoLookPLLSteps(cube)) {
        try {
          const suffix = buildSuffix(cube.clone().applyMoves(twoLookRow.moves), request);
          pllCandidates.push({ rows: [twoLookRow, ...suffix], priority: profile === 'standard' ? 0 : 1 });
        } catch { /* skip */ }
      }
    }

    pllCandidates.sort((a, b) => a.priority - b.priority || moveCount(a.rows) - moveCount(b.rows));
    for (const cand of pllCandidates) {
      if (accepted.length >= maxAlternatives) break;
      tryAccept(cand.rows, cand.priority);
    }
  }

  accepted.sort((a, b) => a.priority - b.priority || a.cost - b.cost);
  return accepted.slice(0, maxAlternatives).map(a => a.rows);
}
