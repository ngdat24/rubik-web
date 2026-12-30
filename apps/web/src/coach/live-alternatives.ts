import { crossSolved, Cube, FACE_NAMES, invert, isSolved, simplify } from '@rubik/engine';
import { viewMove } from '@rubik/renderer';

type FaceName = 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
import { slotCode } from './case-names';
import { CFOP_STAGES, detectCFOPStage } from './cfop-run';
import type { CFOPStage } from './cfop-run';
import { extendedCrossPlans, shortestCross } from './cross-solver';
import { f2lNumber } from './f2l-cases';
import { recognizeF2L } from './f2l-recognition';
import { planF2L, planF2LCandidates } from './f2l-solver';
import { findOLLVariants } from './ll-advanced';
import { recognizeLLCase } from './ll-trainer';
import { buildLivePlanWithAlts } from './live-plan';
import { joinFullRunTurns, moveCount } from './live-route';
import type { LiveRequest, PlanRow } from './live-route';
import { OLL_ALGORITHMS, recognizeOLL, topTurn } from './oll';
import { PLL_ALGORITHMS, recognizePLL } from './pll';
import { findPseudoslotCandidates } from './pseudoslot';
import { findWinterVariationCandidates } from './winter-variation';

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

// Standard speedcubing 1-look PLL alternate algorithms (canonical U-top, F-front frame).
// Every candidate is mapped to the cube's actual center frame and verified by Cube replay.
const EXTRA_PLL_ALGS: readonly [string, string][] = [
  ['PLL Ua', "M2 U M U2 M' U M2"],
  ['PLL Ua', "R U' R U R U R U' R' U' R2"],
  ['PLL Ua', "R2 U' R' U' R U R U R U' R"],
  ['PLL Ub', "M2 U' M U2 M' U' M2"],
  ['PLL Ub', "R2 U R U R' U' R' U' R' U R'"],
  ['PLL Ub', "R' U R' U' R' U' R' U R U R2"],
  ['PLL H', "M2 U M2 U2 M2 U M2"],
  ['PLL H', "R2 U2 R U2 R2 U2 R2 U2 R U2 R2"],
  ['PLL Z', "M' U' M2 U' M2 U' M' U2 M2"],
  ['PLL Z', "M2 U M2 U M' U2 M2 U2 M'"],
  ['PLL T', "R U R' U' R' F R2 U' R' U' R U R' F'"],
  ['PLL T', "L' U' L U L F' L2 U L U L' U' L F"],
  ['PLL Jb', "R U R' F' R U R' U' R' F R2 U' R'"],
  ['PLL Ja', "L' U' L F L' U' L U L F' L2 U L"],
  ['PLL Ja', "R' U L' U2 R U' R' U2 R L"],
  ['PLL F', "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R"],
  ['PLL Y', "F R U' R' U' R U R' F' R U R' U' R' F R F'"],
  ['PLL V', "R' U R' U' y R' F' R2 U' R' U R' F R F y'"],
  ['PLL Aa', "R' F R' B2 R F' R' B2 R2"],
  ['PLL Ab', "R B' R F2 R' B R F2 R2"],
  ['PLL Ra', "R U' R' U' R U R D R' U' R D' R' U2 R'"],
  ['PLL Rb', "R' U2 R U2 R' F R U R' U' R' F' R2"],
  ['PLL Na', "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'"],
  ['PLL Nb', "R' U R U' R' F' U' F R U R' F R' F' R U' R"],
];

interface PLLVariant {
  id: string;
  moves: string[];
}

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

function mapAlgToFrame(alg: readonly string[], topFace: number, sides: readonly number[]): string[] {
  const [front, right, back, left] = sides;
  const faces: Record<FaceName, FaceName> = {
    U: FACE_NAMES[topFace] as FaceName,
    R: FACE_NAMES[right!] as FaceName,
    F: FACE_NAMES[front!] as FaceName,
    D: FACE_NAMES[(topFace + 3) % 6] as FaceName,
    L: FACE_NAMES[left!] as FaceName,
    B: FACE_NAMES[back!] as FaceName,
  };
  return alg.map(m => viewMove(m, faces));
}

function findExtraPLLVariants(cube: Cube): PLLVariant[] {
  const rec = recognizePLL(cube.state, 0, 2);
  if (!rec.f2lSolved || !rec.ollSolved || rec.phase === 'done') return [];
  const found: PLLVariant[] = [];
  const seen = new Set<string>();
  const topName = FACE_NAMES[rec.topFace]!;
  const direct = recognizeLLCase(cube);
  if (direct && direct.item.kind === 'pll') {
    const moves = simplify(direct.moves);
    if (moves.length && cube.clone().applyMoves(moves).isSolved()) {
      seen.add(moves.join(' '));
      found.push({ id: direct.item.id, moves });
    }
  }
  for (const [id, raw] of EXTRA_PLL_ALGS) {
    const tokens = raw.split(' ');
    for (let rot = 0; rot < 4; rot++) {
      const rotatedSides = [
        rec.sides[rot]!,
        rec.sides[(rot + 1) % 4]!,
        rec.sides[(rot + 2) % 4]!,
        rec.sides[(rot + 3) % 4]!,
      ];
      let mapped: string[];
      try {
        mapped = mapAlgToFrame(tokens, rec.topFace, rotatedSides);
      } catch {
        continue;
      }
      for (let pre = 0; pre < 4; pre++) {
        const preMoves = topTurn(topName, pre);
        const mid = cube.clone().applyMoves([...preMoves, ...mapped]);
        if (isSolved(mid.state, 3)) {
          const moves = simplify([...preMoves, ...mapped]);
          const key = moves.join(' ');
          if (moves.length && !seen.has(key) && cube.clone().applyMoves(moves).isSolved()) {
            seen.add(key);
            found.push({ id, moves });
          }
          continue;
        }
        // Check 1-turn AUF suffix
        for (let post = 1; post < 4; post++) {
          const postMoves = topTurn(topName, post);
          if (mid.clone().applyMoves(postMoves).isSolved()) {
            const moves = simplify([...preMoves, ...mapped, ...postMoves]);
            const key = moves.join(' ');
            if (moves.length && !seen.has(key) && cube.clone().applyMoves(moves).isSolved()) {
              seen.add(key);
              found.push({ id, moves });
            }
            break;
          }
        }
      }
    }
  }
  found.sort((a, b) => a.moves.length - b.moves.length);
  return found;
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
  return request.full && !request.explicitSlot ? joinFullRunTurns(clean) : clean;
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

  const tryAccept = (rawRows: PlanRow[], priority: number) => {
    const finalized = finalizeCandidate(rawRows, request);
    if (!finalized.length) return;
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

    // 1. Direct shortest Cross (often a great simpler alternative when displayed route is X-Cross/XX-Cross).
    if (shortMoves.length) {
      const afterShort = cube.clone().applyMoves(shortMoves);
      const solvedPairs = recognizeF2L(afterShort.state, 0).solvedCount;
      pushCross({
        stage: 'cross',
        moves: shortMoves,
        ...(solvedPairs >= 1 ? { xCross: true, technique: solvedPairs >= 2 ? 'xxcross' as const : 'xcross' as const } : {}),
        ...(solvedPairs >= 2 ? { xxCross: true } : {}),
      }, 0);
    }

    // 2. Extended Cross (X-Cross / XX-Cross) candidates from existing cross-solver.
    const xCap = Math.min(8, shortMoves.length + 2);
    for (const cand of extendedCrossPlans(cube, xCap, { maxResults: 6, budgetMs: 6 })) {
      pushCross({
        stage: 'cross',
        moves: cand.moves,
        xCross: cand.solvedPairs >= 1,
        ...(cand.solvedPairs >= 2 ? { xxCross: true, technique: 'xxcross' as const } : { technique: 'xcross' as const }),
      }, cand.solvedPairs >= 2 ? 0 : 1);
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
      pushCross({
        stage: 'cross',
        moves: combined,
        ...(solvedPairs >= 1 ? { xCross: true, technique: solvedPairs >= 2 ? 'xxcross' as const : 'xcross' as const } : {}),
        ...(solvedPairs >= 2 ? { xxCross: true } : {}),
      }, 2);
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

      // Winter Variation / OLL Skip on last slot
      if (open.length === 1) {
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
    // 1. 1-look OLL / COLL / Mirror OLLCP / 1LLL variants
    const variants = findOLLVariants(cube, 12);
    const ollCandidates: { rows: PlanRow[]; priority: number }[] = [];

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
      } else {
        // Full CFOP: check direct 1LLL, 1LLL + AUF, or OLL + 1-look PLL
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
                { stage: 'oll', llCaseId: v.id, moves: v.moves, technique: 'oll1' },
                { stage: 'pll', llCaseId: pllMatch.item.id, moves: pllMoves, oneLook: true },
              ],
              priority: 1,
            });
          }
        }
      }
    }

    // 2. 2-look OLL steps (all equivalent U alignments) — useful both as simpler fallback in CFOP
    //    and as alternative U-angle in dedicated OLL.
    for (const twoLookRow of twoLookOLLSteps(cube)) {
      try {
        const suffix = buildSuffix(cube.clone().applyMoves(twoLookRow.moves), request);
        ollCandidates.push({ rows: [twoLookRow, ...suffix], priority: 2 });
      } catch { /* skip */ }
    }

    ollCandidates.sort((a, b) => a.priority - b.priority || moveCount(a.rows) - moveCount(b.rows));
    for (const cand of ollCandidates) {
      if (accepted.length >= maxAlternatives) break;
      tryAccept(cand.rows, cand.priority);
    }
  } else if (startStage === 'pll') {
    const pllCandidates: { rows: PlanRow[]; priority: number }[] = [];

    // 1. 1-look PLL variants (primary LL library + speedcubing alternates)
    for (const v of findExtraPLLVariants(cube)) {
      pllCandidates.push({
        rows: [{ stage: 'pll', llCaseId: v.id, moves: v.moves, oneLook: true }],
        priority: 0,
      });
    }

    // 2. 2-look PLL steps (all equivalent U alignments)
    for (const twoLookRow of twoLookPLLSteps(cube)) {
      try {
        const suffix = buildSuffix(cube.clone().applyMoves(twoLookRow.moves), request);
        pllCandidates.push({ rows: [twoLookRow, ...suffix], priority: 1 });
      } catch { /* skip */ }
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
