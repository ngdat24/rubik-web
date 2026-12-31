import { buildPredicateTables, countPressMoves, Cube, FACE_NAMES, invert } from '@rubik/engine';
import { describe, expect, it, vi } from 'vitest';
import { detectCFOPStage, generateCFOPRunScramble } from '../src/coach/cfop-run';
import {
  findXXCrossPlans,
  isGenuineSimultaneousXCross,
  isGenuineSimultaneousXXCross,
  shortestCross,
} from '../src/coach/cross-solver';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import {
  findBestLastSlotLookahead,
  isGenuineLastSlotF2L,
  lastSlotBankStats,
} from '../src/coach/last-slot';
import { LL_CASES } from '../src/coach/ll-cases';
import { fastCanonicalLLCost16, getCanonicalLL16Indices } from '../src/coach/onelll-bank';
import { recognizeOLL } from '../src/coach/oll';
import { recognizePLL } from '../src/coach/pll';
import { buildLiveAlternatives } from '../src/coach/live-alternatives';
import { buildLivePlanWithAlts } from '../src/coach/live-plan';
import {
  joinFullRunTurns,
  matchesCFOPProfile,
  moveCount,
  pickShorterChoice,
  shouldJoinFullRunTurns,
} from '../src/coach/live-route';
import type { LiveRequest, PlanRow } from '../src/coach/live-route';
import {
  findOneLLL,
  isGenuineSingleOneLLL,
  MAX_ONELLL_CORE_MOVES,
  MAX_ONELLL_TOTAL_MOVES,
  ollVariantBankStats,
  oneLLLBankStats,
} from '../src/coach/ll-advanced';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
const SUFS = ['', "'", '2'];
function seededScramble(seed: number, len = 18): string[] {
  const rng = mulberry32(seed);
  const out: string[] = [];
  let prev = -1;
  let prev2 = -1;
  while (out.length < len) {
    const f = Math.floor(rng() * 6);
    if (f === prev || (f === prev2 && (f % 3) === (prev % 3))) continue;
    prev2 = prev;
    prev = f;
    out.push(FACES[f]! + SUFS[Math.floor(rng() * 3)]!);
  }
  return out;
}

const SEED_2004 = seededScramble(2004, 18);
const SEED_2006 = seededScramble(2006, 18);
const SEED_2010 = seededScramble(2010, 18);
const SEED_2016 = seededScramble(2016, 18);
const SEED_2022 = seededScramble(2022, 18);

function verifySolved(cube: Cube, rows: readonly PlanRow[]) {
  expect(rows.length).toBeGreaterThan(0);
  const end = cube.clone();
  for (const row of rows) {
    expect(row.moves.length).toBeGreaterThan(0);
    end.applyMoves(row.moves);
  }
  expect(end.isSolved()).toBe(true);
}

/**
 * Verify ALL displayed (post-join) milestones on the real Cube in xxcross-1lll:
 * - Cross / X-Cross / XX-Cross fallback rows never merge into F2L and leave Cross solved
 *   (with genuine simultaneous checks for X-Cross / XX-Cross);
 * - Both 1LLL and OLL fallback rows start strictly at detectCFOPStage === 'oll';
 * - OLL fallback never merges into PLL; PLL rows start strictly at detectCFOPStage === 'pll'.
 */
function verifyDisplayedMilestones(cube: Cube, disp: readonly PlanRow[]) {
  verifySolved(cube, disp);
  const cur = cube.clone();
  for (let i = 0; i < disp.length; i++) {
    const row = disp[i]!;
    const stageBefore = detectCFOPStage(cur.state);
    if (row.stage === 'cross') {
      expect(row.joinsNext).toBeFalsy();
      const after = cur.clone().applyMoves(row.moves);
      const rec = recognizeF2L(after.state, 0);
      expect(rec.crossSolved).toBe(true);
      if (row.xxCross) {
        expect(i).toBe(0);
        expect(isGenuineSimultaneousXXCross(cur, row.moves)).toBe(true);
        expect(rec.solvedCount).toBeGreaterThanOrEqual(2);
      } else if (row.xCross) {
        expect(isGenuineSimultaneousXCross(cur, row.moves)).toBe(true);
        expect(rec.solvedCount).toBeGreaterThanOrEqual(1);
      }
    }
    if (row.stage === 'oll') {
      expect(stageBefore).toBe('oll');
      const recBeforeOll = recognizeOLL(cur.state, 0, 2);
      expect(recBeforeOll.f2lSolved).toBe(true);
      expect(recBeforeOll.ollSolved).toBe(false);
      if (row.oneLook) {
        expect(disp.some((r, idx) => idx > i && r.stage === 'pll')).toBe(false);
        expect(row.technique).not.toBe('zbll');
        expect(row.llCaseId ?? '').not.toContain('ZBLL');
        expect(row.moves.length).toBeLessThanOrEqual(MAX_ONELLL_TOTAL_MOVES);
        expect(isGenuineSingleOneLLL(cur, row.moves)).toBe(true);
      } else {
        expect(row.joinsNext).toBeFalsy();
      }
    }
    if (row.stage === 'pll') {
      expect(stageBefore).toBe('pll');
    }
    cur.applyMoves(row.moves);
  }
}

describe('coach-xxcross-search: genuine simultaneous XX-Cross & anti-concatenation guard', () => {
  it('rejects Cross + F2L1 + F2L2 concatenations and already-solved Cross', () => {
    const solved = new Cube(3).applyMove('z2');
    expect(isGenuineSimultaneousXXCross(solved, ['R', "R'"])).toBe(false);

    const cube = new Cube(3).applyMoves(['z2', ...SEED_2010]);
    const crossMoves = shortestCross(cube);
    expect(crossMoves.length).toBeGreaterThan(0);
    expect(recognizeF2L(cube.clone().applyMoves(crossMoves).state, 0).crossSolved).toBe(true);

    // Build a genuine Cross + F2L1 + F2L2 sequence from standard CFOP
    const stdReq: LiveRequest = {
      state: cube.toString(),
      goal: 'pll',
      full: true,
      cfopProfile: 'standard',
      trainer: false,
    };
    const stdPlan = buildLivePlanWithAlts(stdReq).best;
    const crossRow = stdPlan.find(r => r.stage === 'cross')!;
    const f2lRows = stdPlan.filter(r => r.stage === 'f2l');
    expect(crossRow).toBeDefined();
    expect(f2lRows.length).toBeGreaterThanOrEqual(2);

    // Concatenating Cross + F2L1 + F2L2 solves Cross + 2 pairs at the end,
    // yet MUST be rejected because Cross was already solved after crossRow!
    const fakeConcat = [...crossRow.moves, ...f2lRows[0]!.moves, ...f2lRows[1]!.moves];
    const recAfterFake = recognizeF2L(cube.clone().applyMoves(fakeConcat).state, 0);
    expect(recAfterFake.crossSolved).toBe(true);
    expect(recAfterFake.solvedCount).toBeGreaterThanOrEqual(2);
    expect(isGenuineSimultaneousXXCross(cube, fakeConcat)).toBe(false);
  });

  it('finds genuine simultaneous XX-Cross plans across multiple cube holds (z2, x, y)', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      // Rotate the SAME scrambled cube to different holds so the Cross face moves around
      const holdRotations: string[][] = [[], ['x'], ['y']];
      for (const rot of holdRotations) {
        const cube = new Cube(3).applyMoves(['z2', ...SEED_2010, ...rot]);
        const plans = findXXCrossPlans(cube, { maxMoves: 12, budgetMs: 40, maxResults: 5 });
        expect(plans.length).toBeGreaterThan(0);
        for (const cand of plans) {
          expect(cand.moves.length).toBeGreaterThan(0);
          expect(cand.moves.length).toBeLessThanOrEqual(12);
          expect(cand.solvedPairs).toBeGreaterThanOrEqual(2);
          expect(isGenuineSimultaneousXXCross(cube, cand.moves)).toBe(true);
          const rec = recognizeF2L(cube.clone().applyMoves(cand.moves).state, 0);
          expect(rec.crossSolved).toBe(true);
          expect(rec.solvedCount).toBe(cand.solvedPairs);
        }
      }
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('deterministically finds genuine XX-Crosses across diverse slot pairs even under budgetMs=0 (slow-CPU stability) and solves D-offset Keyhole XX-Crosses across holds', () => {
    // 1. Previously-missed scrambles from baseline 8367597 now deterministically find genuine XX-Crosses
    //    even with wall-clock budgetMs = 0 (relying purely on deterministic minNodes floor!).
    const previouslyMissed = [2001, 2005, 2008, 2009, 2013, 5004, 7009];
    let hitCount = 0;
    const distinctMasks = new Set<string>();
    for (const seed of previouslyMissed) {
      const cube = new Cube(3).applyMoves(['z2', ...seededScramble(seed, 18)]);
      const plans = findXXCrossPlans(cube, { maxMoves: 12, budgetMs: 0, minNodes: 18000, maxResults: 12 });
      if (plans.length > 0) hitCount++;
      for (const cand of plans) {
        expect(cand.moves.length).toBeLessThanOrEqual(12);
        expect(cand.solvedPairs).toBeGreaterThanOrEqual(2);
        expect(isGenuineSimultaneousXXCross(cube, cand.moves)).toBe(true);
        const rec = recognizeF2L(cube.clone().applyMoves(cand.moves).state, 0);
        expect(rec.crossSolved).toBe(true);
        expect(rec.solvedCount).toBe(cand.solvedPairs);
        distinctMasks.add(rec.slots.filter(s => s.solved).map(s => s.id).join(','));
      }
    }
    expect(hitCount).toBeGreaterThanOrEqual(6);
    expect(distinctMasks.size).toBeGreaterThanOrEqual(5);

    // 2. D-offset Keyhole XX-Cross (Cross only closes on final D' turn!) works across holds (z2, x, y)
    const keyholeAlg = ['U', 'F', "U'", 'D', "R'", "D'"];
    const keyholeSetup = invert(keyholeAlg);
    expect(isGenuineSimultaneousXXCross(new Cube(3).applyMoves(['z2', ...keyholeSetup]), keyholeAlg)).toBe(true);
    for (const rot of [[], ['x'], ['y']]) {
      const cube = new Cube(3).applyMoves(['z2', ...keyholeSetup, ...rot]);
      const plans = findXXCrossPlans(cube, { maxMoves: 10, budgetMs: 0, minNodes: 12000, maxResults: 6 });
      expect(plans.length).toBeGreaterThan(0);
      expect(plans[0]!.moves.length).toBeLessThanOrEqual(6);
      expect(isGenuineSimultaneousXXCross(cube, plans[0]!.moves)).toBe(true);
    }
  });
});

describe('coach-xxcross-search: joinFullRunTurns milestone preservation (post-join XX-Cross & 1LLL)', () => {
  it('never merges turns across XX-Cross -> F2L or F2L -> 1LLL boundaries while still merging F2L -> F2L', () => {
    // Reproduces the exact boundary-merging bug (e.g. seed 2010 where XX-Cross ended in R2 and F2L started with R,
    // plus an F2L -> 1LLL boundary where F2L ended in R' and 1LLL started with R).
    const rows: PlanRow[] = [
      { stage: 'cross', xCross: true, xxCross: true, technique: 'xxcross', moves: ["L'", 'F', "L'", 'D', "B'", 'L2', "R'", "U'", 'R2'] },
      { stage: 'f2l', goal: '0:12', moves: ['R', "U'", "R'", 'F', "R'", "F'", 'R'] },
      { stage: 'f2l', goal: '0:24', moves: ['R', 'U', "R'"] },
      { stage: 'oll', llCaseId: 'OLL 45', oneLook: true, moves: ['R', 'B', 'U', "B'", "U'", "R'"] },
    ];
    const joined = joinFullRunTurns(rows);
    expect(joined).toHaveLength(4);
    // 1. XX-Cross row stays 100% intact (R2 is NOT merged with F2L's R!)
    expect(joined[0]!.moves).toEqual(rows[0]!.moves);
    expect(joined[0]!.joinsNext).toBeFalsy();
    // 2. F2L #3 -> F2L #4 still merges R + R -> R2 smoothly
    expect(joined[1]!.moves).toEqual(['R', "U'", "R'", 'F', "R'", "F'", 'R2']);
    expect(joined[1]!.joinsNext).toBe(true);
    expect(joined[2]!.moves).toEqual(['U', "R'"]);
    // 3. F2L #4 -> 1LLL stays 100% intact (R' is NOT cancelled with 1LLL's R!)
    expect(joined[2]!.joinsNext).toBeFalsy();
    expect(joined[3]!.moves).toEqual(rows[3]!.moves);

    // 4. Fallback X-Cross (preserveBoundary) and fallback OLL/PLL (preserveStart) never merge across milestones,
    //    while F2L -> F2L still merges smoothly.
    const fallbackRows: PlanRow[] = [
      { stage: 'cross', xCross: true, preserveBoundary: true, moves: ['R', 'D', 'F', 'R2'] },
      { stage: 'f2l', goal: '0:12', moves: ['R', 'U', "R'"] },
      { stage: 'f2l', goal: '0:24', moves: ['R', 'F', "R'"] },
      { stage: 'oll', llCaseId: 'OLL 21', preserveStart: true, moves: ['R', 'U', "R'", 'U', 'R', 'U2', "R'"] },
      { stage: 'pll', llCaseId: 'Ua', preserveStart: true, moves: ['R', "U'", 'R', 'U', 'R', 'U', 'R', "U'", "R'", "U'", 'R2'] },
    ];
    const joinedFallback = joinFullRunTurns(fallbackRows);
    expect(joinedFallback).toHaveLength(5);
    expect(joinedFallback[0]!.moves).toEqual(fallbackRows[0]!.moves);
    expect(joinedFallback[0]!.joinsNext).toBeFalsy();
    // F2L #2 -> F2L #3 cancels R' + R smoothly
    expect(joinedFallback[1]!.moves).toEqual(['R', 'U']);
    expect(joinedFallback[1]!.joinsNext).toBe(true);
    expect(joinedFallback[2]!.moves).toEqual(['F', "R'"]);
    // F2L #3 -> OLL fallback and OLL fallback -> PLL stay 100% intact
    expect(joinedFallback[2]!.joinsNext).toBeFalsy();
    expect(joinedFallback[3]!.moves).toEqual(fallbackRows[3]!.moves);
    expect(joinedFallback[3]!.joinsNext).toBeFalsy();
    expect(joinedFallback[4]!.moves).toEqual(fallbackRows[4]!.moves);
  });

  it('preserves Cross/X-Cross, OLL fallback, and PLL milestones in xxcross-1lll on seed 2005, x-check-736207, and x-check-736230 + z2 (best, pool, Cách khác)', () => {
    const reproCubes = [
      new Cube(3).applyMoves(['z2', ...seededScramble(2005, 18)]),
      new Cube(3).applyMoves([...generateCFOPRunScramble('x-check-736207'), 'z2']),
      new Cube(3).applyMoves([...generateCFOPRunScramble('x-check-736230'), 'z2']),
    ];
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      for (const cube of reproCubes) {
        const req: LiveRequest = {
          state: cube.toString(),
          goal: 'pll',
          full: true,
          cfopProfile: 'xxcross-1lll',
          trainer: false,
        };
        const built = buildLivePlanWithAlts(req);
        const disp = shouldJoinFullRunTurns(req) ? joinFullRunTurns(built.best) : built.best;
        expect(matchesCFOPProfile(disp, req)).toBe(true);
        verifyDisplayedMilestones(cube, disp);

        for (const pooled of built.pool) {
          const dispPool = shouldJoinFullRunTurns(req) ? joinFullRunTurns(pooled) : pooled;
          expect(matchesCFOPProfile(dispPool, req)).toBe(true);
          verifyDisplayedMilestones(cube, dispPool);
        }

        const alts = buildLiveAlternatives(req, disp, 4, built.pool);
        for (const altRows of alts) {
          expect(matchesCFOPProfile(altRows, req)).toBe(true);
          verifyDisplayedMilestones(cube, altRows);
        }
      }
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('recovers short 8-move XX-Cross and natural LL-skip route on seed 5008 in xxcross-1lll', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      const cube = new Cube(3).applyMoves(['z2', ...seededScramble(5008, 18)]);
      const xxPlans = findXXCrossPlans(cube, { maxMoves: 12, budgetMs: 40, maxResults: 12 });
      expect(xxPlans.length).toBeGreaterThan(0);
      expect(xxPlans[0]!.moves.length).toBeLessThanOrEqual(8);
      expect(isGenuineSimultaneousXXCross(cube, xxPlans[0]!.moves)).toBe(true);

      const req: LiveRequest = {
        state: cube.toString(),
        goal: 'pll',
        full: true,
        cfopProfile: 'xxcross-1lll',
        trainer: false,
      };
      const built = buildLivePlanWithAlts(req);
      const disp = joinFullRunTurns(built.best);
      expect(matchesCFOPProfile(disp, req)).toBe(true);
      verifyDisplayedMilestones(cube, disp);
      expect(disp[0]?.xxCross).toBe(true);
      expect(disp[0]!.moves.length).toBeLessThanOrEqual(8);
      expect(moveCount(disp)).toBeLessThanOrEqual(28);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('preserves real XX-Cross and 1LLL displayed milestones after joinFullRunTurns across affected seeds (best, pool, Cách khác)', () => {
    // Seeds previously affected when joinFullRunTurns merged across the XX-Cross boundary
    const affectedSeeds = [2003, 2010, 2022, 2029, 5015, 5050];
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      let dispXXCount = 0;
      for (const seed of affectedSeeds) {
        const cube = new Cube(3).applyMoves(['z2', ...seededScramble(seed, 18)]);
        const req: LiveRequest = {
          state: cube.toString(),
          goal: 'pll',
          full: true,
          cfopProfile: 'xxcross-1lll',
          trainer: false,
        };
        const built = buildLivePlanWithAlts(req);
        const disp = shouldJoinFullRunTurns(req) ? joinFullRunTurns(built.best) : built.best;
        expect(matchesCFOPProfile(disp, req)).toBe(true);
        verifyDisplayedMilestones(cube, disp);
        if (disp[0]?.xxCross) dispXXCount++;

        // Every backup route in pool MUST also preserve displayed milestones after joinFullRunTurns!
        for (const pooled of built.pool) {
          const dispPool = shouldJoinFullRunTurns(req) ? joinFullRunTurns(pooled) : pooled;
          expect(matchesCFOPProfile(dispPool, req)).toBe(true);
          verifyDisplayedMilestones(cube, dispPool);
        }

        // Every Cách khác route (already post-join) MUST also preserve displayed milestones!
        const alts = buildLiveAlternatives(req, disp, 4, built.pool);
        for (const altRows of alts) {
          expect(matchesCFOPProfile(altRows, req)).toBe(true);
          verifyDisplayedMilestones(cube, altRows);
        }
      }
      expect(dispXXCount).toBeGreaterThanOrEqual(4);
    } finally {
      nowSpy.mockRestore();
    }
  });
});

describe('coach-xxcross-search: O(1) genuine single-algorithm 1LLL bank (full 62,208-state coverage)', () => {
  it('covers ALL 3,894 canonical non-PLL 1LLL cases (61,920/61,920 LL states, 0/288 PLL/skip leaks, exact OLL IDs, 24 holds)', () => {
    const bankStats = oneLLLBankStats();
    expect(bankStats.totalCases).toBe(3894);
    expect(bankStats.totalWithAuf).toBe(61920);
    expect(bankStats.generatorCount).toBe(1198);
    expect(ollVariantBankStats().oneLLLCount).toBe(61920);

    // 1. Exhaustive BFS over ALL 62,208 LL states generated by {U, Sune, F R U R' U' F', T-perm, Ua}
    const base = new Cube(3).applyMove('z2');
    const baseRing = recognizePLL(base.state);
    const topColor = base.state[baseRing.topFace * 9 + 4]!;
    const sideColors = baseRing.sides.map(f => base.state[f * 9 + 4]!);
    const topFaceName = FACE_NAMES[baseRing.topFace]!;
    const tables = buildPredicateTables();
    const topEdgeIndices = baseRing.sides.map(sf => {
      const names = [topFaceName, FACE_NAMES[sf]!];
      const entry = Object.entries(tables.edges).find(([k]) => names.every(n => k.includes(n)))!;
      return entry[1][entry[0].indexOf(topFaceName)]!;
    });

    const ollPat = (st: Uint8Array, turn: number) => {
      let out = '';
      for (let r = 0; r < 4; r++) {
        const row = baseRing.rows[(r + turn) & 3]!;
        out += `${Number(st[row.left] === topColor)}${Number(st[row.edge] === topColor)}${Number(st[row.right] === topColor)}`;
      }
      return out;
    };
    const ollIdByPat = new Map<string, string>();
    for (const item of LL_CASES) {
      if (item.kind !== 'oll') continue;
      const st = base.clone().applyMoves(invert(item.algorithm)).state;
      for (let t = 0; t < 4; t++) ollIdByPat.set(ollPat(st, t), item.id);
    }

    const colorCode = (c: number) => (c === sideColors[0] ? 0 : c === sideColors[1] ? 1 : c === sideColors[2] ? 2 : 3);
    const encode12Full = (st: Uint8Array) => {
      let s = '';
      for (let r = 0; r < 4; r++) {
        const row = baseRing.rows[r]!;
        const cL = st[row.left]!;
        const cE = st[row.edge]!;
        const cR = st[row.right]!;
        const vL = cL === topColor ? 4 : colorCode(cL);
        const vR = cR === topColor ? 4 : colorCode(cR);
        const vE = cE === topColor ? 4 + colorCode(st[topEdgeIndices[r]!]!) : colorCode(cE);
        s += `${vL}${vE}${vR}`;
      }
      return s;
    };

    const gens = [
      ['U'],
      "R U R' U R U2 R'".split(' '),
      "F R U R' U' F'".split(' '),
      "R U R' U' R' F R2 U' R' U' R U R' F'".split(' '),
      "R U' R U R U R U' R' U' R2".split(' '),
    ];
    const genPerms = gens.map(g => {
      const tmp = new Cube(3);
      for (let i = 0; i < 54; i++) tmp.state[i] = i;
      tmp.applyMoves(g);
      return new Uint8Array(tmp.state);
    });

    const visited = new Map<string, Uint8Array>();
    const startSt = new Uint8Array(base.state);
    visited.set(encode12Full(startSt), startSt);
    const queue: Uint8Array[] = [startSt];
    for (let qi = 0; qi < queue.length; qi++) {
      const cur = queue[qi]!;
      for (const perm of genPerms) {
        const nxt = new Uint8Array(54);
        for (let i = 0; i < 54; i++) nxt[i] = cur[perm[i]!]!;
        const k = encode12Full(nxt);
        if (!visited.has(k)) {
          visited.set(k, nxt);
          queue.push(nxt);
        }
      }
    }
    expect(visited.size).toBe(62208);

    let pllOrSkip = 0;
    let nonPllMatched = 0;
    let maxLen = 0;
    const ollIdsSeen = new Set<string>();
    const outerMoveRe = /^[URFDLB]['2]?$/;
    const probe = new Cube(3);
    for (const st of visited.values()) {
      let ollSolved = true;
      for (let i = 0; i < 9; i++) {
        if (st[i] !== topColor) { ollSolved = false; break; }
      }
      probe.state.set(st);
      const hit = findOneLLL(probe);
      if (ollSolved) {
        pllOrSkip++;
        expect(hit).toBeUndefined();
      } else {
        expect(hit).toBeDefined();
        expect(hit!.id).toBe(ollIdByPat.get(ollPat(st, 0)));
        expect(hit!.id).not.toContain('ZBLL');
        expect(hit!.moves.length).toBeGreaterThan(0);
        expect(hit!.moves.length).toBeLessThanOrEqual(MAX_ONELLL_TOTAL_MOVES);
        expect(hit!.moves.every(m => outerMoveRe.test(m))).toBe(true);
        if (hit!.moves.length > maxLen) maxLen = hit!.moves.length;
        // Verify genuine indivisibility & engine HTM on ALL long (>= 16) states plus dense sample;
        // findOneLLL already replay-verifies isSolved() on every returned hit across all 61,920 states.
        if (hit!.moves.length >= 16 || nonPllMatched % 64 === 0) {
          expect(countPressMoves(hit!.moves, 3)).toBe(hit!.moves.length);
          expect(isGenuineSingleOneLLL(probe, hit!.moves)).toBe(true);
        }
        ollIdsSeen.add(hit!.id);
        nonPllMatched++;
      }
    }
    expect(pllOrSkip).toBe(288);
    expect(nonPllMatched).toBe(61920);
    expect(ollIdsSeen.size).toBe(57);
    expect(maxLen).toBeLessThanOrEqual(18);

    // 2. Regression: pre-AUF × y-rotation alignments + Dot OLL distinct edge permutations + 24 cube holds
    const dotAndHardAlgs = [
      "R U R' U R U2 R'", // OLL 27 (Sune)
      "R2 D' R U2 R' D R U2 R", // OLL 23 (U-COLL)
      "F R U' R' U' R U R' F'", // OLL 37
      "R U2 R F2 U2 R F2 R F R' F2 R' U2 F2 R' U2 R'", // Hard 17-move Dot OLL 1
      "R F2 U2 F R' F' R' U2 F2 R2 F' R' F R F U2 R", // Hard 17-move Dot OLL 20
      "R U' F2 R' F' U R F' U R2 F2 R F2 U2 F U F'", // Hard 17-move Dot OLL 19
    ];
    for (const raw of dotAndHardAlgs) {
      const alg = raw.split(' ');
      for (const yRot of [[], ['y'], ['y2'], ["y'"]]) {
        for (const preU of [[], ['U'], ['U2'], ["U'"]]) {
          const cube = new Cube(3).applyMoves(['z2', ...yRot, ...invert(alg), ...preU]);
          const hit = findOneLLL(cube);
          expect(hit).toBeDefined();
          expect(hit!.moves.length).toBeLessThanOrEqual(MAX_ONELLL_TOTAL_MOVES);
          expect(isGenuineSingleOneLLL(cube, hit!.moves)).toBe(true);
        }
      }
    }

    // All 24 cube holds across multiple OLL families (including Dot OLL 1, 20 and Sune)
    const bases24 = [[], ['x'], ['x2'], ["x'"], ['z'], ["z'"]];
    const yRots = [[], ['y'], ['y2'], ["y'"]];
    const holdSamples = LL_CASES.filter(c => c.kind === 'oll' && ['OLL 1', 'OLL 19', 'OLL 20', 'OLL 27', 'OLL 37', 'OLL 45', 'OLL 57'].includes(c.id));
    for (const item of holdSamples) {
      const setup = invert(item.algorithm);
      for (const b of bases24) {
        for (const y of yRots) {
          const cube = new Cube(3).applyMoves(['z2', ...setup, 'U', ...b, ...y]);
          const hit = findOneLLL(cube);
          expect(hit).toBeDefined();
          expect(hit!.id).toBe(item.id);
          expect(isGenuineSingleOneLLL(cube, hit!.moves)).toBe(true);
        }
      }
    }
  }, 30_000);

  it('strictly rejects OLL+PLL, mid-core F2L concatenations, pure PLLs, AUF, and solved states as 1LLL', () => {
    // 1. OLL (Sune) + PLL (Ua-perm) concatenated -> solves cube yet MUST be rejected!
    const ollPlusPll = "R U R' U R U2 R' R U' R U R U R U' R' U' R2".split(' ');
    const concatCube = new Cube(3).applyMoves(['z2', ...invert(ollPlusPll)]);
    expect(concatCube.clone().applyMoves(ollPlusPll).isSolved()).toBe(true);
    expect(isGenuineSingleOneLLL(concatCube, ollPlusPll)).toBe(false);
    // Yet findOneLLL MUST solve this exact state with a single indivisible algorithm!
    const cleanHit = findOneLLL(concatCube);
    expect(cleanHit).toBeDefined();
    expect(isGenuineSingleOneLLL(concatCube, cleanHit!.moves)).toBe(true);

    // 2. Previously leaked mid-core F2L 2-alg concatenation (Sledgehammer + Sune, 15 moves, re-solves F2L at move 8)
    const sledgePlusSune = "R U R' U' R' F R F' R' U' R U' R' U2 R".split(' ');
    const midF2lCube = new Cube(3).applyMoves(['z2', ...invert(sledgePlusSune)]);
    expect(midF2lCube.clone().applyMoves(sledgePlusSune).isSolved()).toBe(true);
    expect(isGenuineSingleOneLLL(midF2lCube, sledgePlusSune)).toBe(false);
    const cleanMidHit = findOneLLL(midF2lCube);
    expect(cleanMidHit).toBeDefined();
    expect(isGenuineSingleOneLLL(midF2lCube, cleanMidHit!.moves)).toBe(true);

    // 3. Double Niklas (mid-core F2L at move 7)
    const doubleNiklas = "R U' L' U R' U' L R U' L' U R' U' L".split(' ');
    const niklasCube = new Cube(3).applyMoves(['z2', ...invert(doubleNiklas)]);
    expect(isGenuineSingleOneLLL(niklasCube, doubleNiklas)).toBe(false);

    // 4. Core exceeding MAX_ONELLL_CORE_MOVES -> rejected
    expect(MAX_ONELLL_CORE_MOVES).toBe(17);
    expect(MAX_ONELLL_TOTAL_MOVES).toBe(19);

    // 5. Pure PLL, pure AUF, solved cube -> findOneLLL returns undefined & guard rejects
    const purePll = new Cube(3).applyMoves(['z2', ..."R U R' U' R' F R2 U' R' U' R U R' F'".split(' ')]);
    expect(findOneLLL(purePll)).toBeUndefined();
    expect(isGenuineSingleOneLLL(purePll, "R U R' U' R' F R2 U' R' U' R U R' F'".split(' '))).toBe(false);

    const pureAuf = new Cube(3).applyMoves(['z2', 'U']);
    expect(findOneLLL(pureAuf)).toBeUndefined();
    expect(isGenuineSingleOneLLL(pureAuf, ["U'"])).toBe(false);

    const solved = new Cube(3).applyMove('z2');
    expect(findOneLLL(solved)).toBeUndefined();
  });
});

describe('coach-xxcross-search: xxcross-1lll integration, profile isolation, alternatives & shorter choice', () => {
  it('deterministically achieves genuine XX-Cross + single-alg 1LLL post-join in xxcross-1lll without leaking into standard or xcross-2lll', () => {
    const scrambles = [SEED_2004, SEED_2006, SEED_2010, SEED_2016, SEED_2022];
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    let bothOrSkipCount = 0;
    let oneLLLCount = 0;
    try {
      for (const scramble of scrambles) {
        const cube = new Cube(3).applyMoves(['z2', ...scramble]);

        // 1. xxcross-1lll: verify BOTH pre-join and displayed (post-join) milestones
        const xxReq: LiveRequest = {
          state: cube.toString(),
          goal: 'pll',
          full: true,
          cfopProfile: 'xxcross-1lll',
          trainer: false,
        };
        const builtXX = buildLivePlanWithAlts(xxReq);
        const dispXX = shouldJoinFullRunTurns(xxReq) ? joinFullRunTurns(builtXX.best) : builtXX.best;
        verifyDisplayedMilestones(cube, builtXX.best);
        verifyDisplayedMilestones(cube, dispXX);
        expect(matchesCFOPProfile(dispXX, xxReq)).toBe(true);

        const hasDispXX = Boolean(dispXX[0]?.stage === 'cross' && dispXX[0]?.xxCross);
        const hasDisp1LLL = dispXX.some(r => r.stage === 'oll' && r.oneLook);
        const hasNaturalSkip = !dispXX.some(r => r.stage === 'oll' || r.stage === 'pll');
        if (hasDisp1LLL) oneLLLCount++;
        if (hasDispXX && (hasDisp1LLL || hasNaturalSkip)) bothOrSkipCount++;

        // 2. standard remains strictly pure Cross + 2-look LL
        const stdReq: LiveRequest = { ...xxReq, cfopProfile: 'standard' };
        const builtStd = buildLivePlanWithAlts(stdReq);
        verifySolved(cube, builtStd.best);
        expect(matchesCFOPProfile(builtStd.best, stdReq)).toBe(true);
        expect(builtStd.best.some(r => r.xCross || r.xxCross || r.oneLook)).toBe(false);

        // 3. xcross-zbll never emits XX-Cross or non-ZBLL 1LLL
        const xReq: LiveRequest = { ...xxReq, cfopProfile: 'xcross-zbll' };
        const builtX = buildLivePlanWithAlts(xReq);
        const dispX = shouldJoinFullRunTurns(xReq) ? joinFullRunTurns(builtX.best) : builtX.best;
        verifySolved(cube, builtX.best);
        verifySolved(cube, dispX);
        expect(matchesCFOPProfile(dispX, xReq)).toBe(true);
        expect(builtX.best.some(r => r.xxCross)).toBe(false);
        expect(builtX.best.some(r => r.stage === 'oll' && r.oneLook && r.technique !== 'zbll')).toBe(false);
      }
    } finally {
      nowSpy.mockRestore();
    }

    expect(bothOrSkipCount).toBeGreaterThanOrEqual(4);
    expect(oneLLLCount).toBeGreaterThanOrEqual(2);
  }, 15_000);

  it('preserves validity, post-join XX-Cross/1LLL milestones, and profile isolation in Cách khác, Ngắn hơn, and restoreSlots', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      const cube = new Cube(3).applyMoves(['z2', ...SEED_2010]);
      const xxReq: LiveRequest = {
        state: cube.toString(),
        goal: 'pll',
        full: true,
        cfopProfile: 'xxcross-1lll',
        trainer: false,
      };
      const builtXX = buildLivePlanWithAlts(xxReq);
      const dispXX = joinFullRunTurns(builtXX.best);
      const altsXX = buildLiveAlternatives(xxReq, dispXX, 5, builtXX.pool);
      expect(altsXX.length).toBeGreaterThan(0);
      for (const rows of altsXX) {
        expect(matchesCFOPProfile(rows, xxReq)).toBe(true);
        verifyDisplayedMilestones(cube, rows);
      }

      // Ngắn hơn respects profile contract
      const shorter = pickShorterChoice(
        cube.toString(),
        xxReq,
        dispXX,
        builtXX.pool.map(r => joinFullRunTurns(r)),
      );
      if (shorter) {
        expect(moveCount(shorter.rows)).toBeLessThan(moveCount(dispXX));
        expect(matchesCFOPProfile(shorter.rows, xxReq)).toBe(true);
        verifyDisplayedMilestones(cube, shorter.rows);
      }

      // xcross-zbll Cách khác & restoreSlots never leak XX-Cross or non-ZBLL 1LLL
      const xReq: LiveRequest = { ...xxReq, cfopProfile: 'xcross-zbll' };
      const builtX = buildLivePlanWithAlts(xReq);
      const altsX = buildLiveAlternatives(xReq, joinFullRunTurns(builtX.best), 5, builtX.pool);
      for (const rows of altsX) {
        verifySolved(cube, rows);
        expect(matchesCFOPProfile(rows, xReq)).toBe(true);
        expect(rows.some(r => r.xxCross || (r.stage === 'oll' && r.oneLook && r.technique !== 'zbll'))).toBe(false);
      }

      // Mid-solve recovery (restoreSlots) in xcross-zbll stays strictly within xcross-zbll
      const afterCrossX = cube.clone().applyMoves(builtX.best[0]!.moves);
      const f2lAfter = recognizeF2L(afterCrossX.state, 0);
      const firstOpen = f2lAfter.slots.find(s => !s.solved);
      if (firstOpen) {
        const broken = afterCrossX.clone().applyMove('R');
        const restoreReq: LiveRequest = {
          state: broken.toString(),
          goal: 'pll',
          full: true,
          cfopProfile: 'xcross-zbll',
          trainer: false,
          restoreSlots: f2lAfter.slots.filter(s => s.solved).map(s => s.id),
        };
        const restored = buildLivePlanWithAlts(restoreReq).best;
        verifySolved(broken, restored);
        expect(matchesCFOPProfile(restored, restoreReq)).toBe(true);
        expect(restored.some(r => r.stage === 'oll' && r.oneLook && r.technique !== 'zbll')).toBe(false);
      }
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('achieves exact 24-hold invariance (6 bases x 4 y-rotations) on previously missed scrambles (seeds 2014, 2032)', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      const bases: string[][] = [[], ['x'], ['x2'], ["x'"], ['z'], ["z'"]];
      const yRots: string[][] = [[], ['y'], ['y2'], ["y'"]];
      for (const seed of [2014, 2032]) {
        const scramble = seededScramble(seed, 18);
        const shortestLens = new Set<number>();
        for (const b of bases) {
          for (const y of yRots) {
            const cube = new Cube(3).applyMoves(['z2', ...scramble, ...b, ...y]);
            const plans = findXXCrossPlans(cube, { maxMoves: 12, budgetMs: 0, minNodes: 26000, maxResults: 6 });
            expect(plans.length).toBeGreaterThan(0);
            const best = plans[0]!;
            expect(best.moves.length).toBeLessThanOrEqual(12);
            expect(best.solvedPairs).toBeGreaterThanOrEqual(2);
            expect(isGenuineSimultaneousXXCross(cube, best.moves)).toBe(true);
            shortestLens.add(best.moves.length);
          }
        }
        // Color-anchored canonicalization guarantees identical shortest XX-Cross length across all 24 holds
        expect(shortestLens.size).toBe(1);
      }
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('rescues previously missed noXX scrambles (2011, 2012, 2014, 2032) under budgetMs=0 and avoids forcing XX-Cross on seed 2008 when X-Cross is genuinely shorter', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      // 1. All 4 former noXX scrambles on 2001..2040 now find genuine simultaneous XX-Crosses
      //    deterministically even with budgetMs=0 (slow-CPU floor) and pass full post-join milestones.
      for (const seed of [2011, 2012, 2014, 2032]) {
        const cube = new Cube(3).applyMoves(['z2', ...seededScramble(seed, 18)]);
        const plans = findXXCrossPlans(cube, { maxMoves: 12, budgetMs: 0, minNodes: 26000, maxResults: 12 });
        expect(plans.length).toBeGreaterThan(0);
        expect(plans[0]!.moves.length).toBeLessThanOrEqual(12);
        expect(isGenuineSimultaneousXXCross(cube, plans[0]!.moves)).toBe(true);

        const req: LiveRequest = {
          state: cube.toString(),
          goal: 'pll',
          full: true,
          cfopProfile: 'xxcross-1lll',
          trainer: false,
        };
        const built = buildLivePlanWithAlts(req);
        const disp = joinFullRunTurns(built.best);
        expect(matchesCFOPProfile(disp, req)).toBe(true);
        verifyDisplayedMilestones(cube, disp);
        expect(disp[0]?.xxCross).toBe(true);
        for (const pooled of built.pool) {
          const dispPool = joinFullRunTurns(pooled);
          expect(matchesCFOPProfile(dispPool, req)).toBe(true);
          verifyDisplayedMilestones(cube, dispPool);
        }
        const alts = buildLiveAlternatives(req, disp, 4, built.pool);
        for (const altRows of alts) {
          expect(matchesCFOPProfile(altRows, req)).toBe(true);
          verifyDisplayedMilestones(cube, altRows);
        }
      }

      // 2. Seed 2008 has genuine XX-Crosses, yet X-Cross yields a genuinely much shorter route (<= 29 moves);
      //    xxcross-1lll must NOT force a longer XX-Cross over a clearly shorter X-Cross route.
      const cube2008 = new Cube(3).applyMoves(['z2', ...seededScramble(2008, 18)]);
      const xx2008 = findXXCrossPlans(cube2008, { maxMoves: 12, budgetMs: 0, minNodes: 26000, maxResults: 12 });
      expect(xx2008.length).toBeGreaterThan(0);
      const req2008: LiveRequest = {
        state: cube2008.toString(),
        goal: 'pll',
        full: true,
        cfopProfile: 'xxcross-1lll',
        trainer: false,
      };
      const built2008 = buildLivePlanWithAlts(req2008);
      const disp2008 = joinFullRunTurns(built2008.best);
      expect(matchesCFOPProfile(disp2008, req2008)).toBe(true);
      verifyDisplayedMilestones(cube2008, disp2008);
      expect(moveCount(disp2008)).toBeLessThanOrEqual(29);
      expect(disp2008[0]?.xCross).toBe(true);
      expect(disp2008[0]?.xxCross).toBeFalsy();
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('handles maxMoves bounds 6..12 safely without layers[3] crash, enforces <= maxMoves, and works under budgetMs=0/minNodes=0 across all 24 holds', () => {
    // Repro state from round-1 review (witness solution: D R)
    const reproCube = Cube.fromString('555333533443544051122221544322000002050311221444051311');
    expect(isGenuineSimultaneousXXCross(reproCube, ['D', 'R'])).toBe(true);

    // 1. Test every maxMoves bound 6..12 on the repro cube (and with budgetMs=0, minNodes=0 slow-load floor)
    for (let cap = 6; cap <= 12; cap++) {
      for (const opts of [
        { maxMoves: cap, budgetMs: 40, maxResults: 8 },
        { maxMoves: cap, budgetMs: 0, minNodes: 0, maxResults: 8 },
      ]) {
        const plans = findXXCrossPlans(reproCube, opts);
        expect(plans.length).toBeGreaterThan(0);
        expect(plans[0]!.moves.length).toBeLessThanOrEqual(2);
        for (const cand of plans) {
          expect(cand.moves.length).toBeGreaterThan(0);
          expect(cand.moves.length).toBeLessThanOrEqual(cap);
          expect(cand.solvedPairs).toBeGreaterThanOrEqual(2);
          expect(isGenuineSimultaneousXXCross(reproCube, cand.moves)).toBe(true);
        }
      }
    }

    // 2. Test maxMoves 6..12 on a deeper scramble (SEED_2010) under both normal and slow (budgetMs=0, minNodes=0) budgets:
    //    must never throw and every returned candidate must strictly obey <= maxMoves & genuine XX-Cross.
    const deepCube = new Cube(3).applyMoves(['z2', ...SEED_2010]);
    for (let cap = 6; cap <= 12; cap++) {
      const normalPlans = findXXCrossPlans(deepCube, { maxMoves: cap, budgetMs: 25, maxResults: 6 });
      const slowPlans = findXXCrossPlans(deepCube, { maxMoves: cap, budgetMs: 0, minNodes: 0, maxResults: 6 });
      for (const cand of [...normalPlans, ...slowPlans]) {
        expect(cand.moves.length).toBeGreaterThan(0);
        expect(cand.moves.length).toBeLessThanOrEqual(cap);
        expect(cand.solvedPairs).toBeGreaterThanOrEqual(2);
        expect(isGenuineSimultaneousXXCross(deepCube, cand.moves)).toBe(true);
      }
    }

    // 3. Verify all 24 holds (6 bases x 4 y-rotations) at maxMoves=6 with budgetMs=0 & minNodes=0
    const bases: string[][] = [[], ['x'], ['x2'], ["x'"], ['z'], ["z'"]];
    const yRots: string[][] = [[], ['y'], ['y2'], ["y'"]];
    for (const b of bases) {
      for (const y of yRots) {
        const held = reproCube.clone().applyMoves([...b, ...y]);
        const plans = findXXCrossPlans(held, { maxMoves: 6, budgetMs: 0, minNodes: 0, maxResults: 6 });
        expect(plans.length).toBeGreaterThan(0);
        expect(plans[0]!.moves.length).toBe(2);
        for (const cand of plans) {
          expect(cand.moves.length).toBeLessThanOrEqual(6);
          expect(isGenuineSimultaneousXXCross(held, cand.moves)).toBe(true);
        }
      }
    }
  }, 15_000);

  it('recovers compact XX-Cross routes (2017<=27, 2018<=30, x-check-942166<=29 skip), preserves 5008<=26 & 2008<=29 across holds, and rescues former noXX cases (9014, x-check-736246, x-check-968416) across all 24 holds', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      const checkRoute = (cube: Cube, maxHtm: number, expectXX: boolean) => {
        const req: LiveRequest = {
          state: cube.toString(),
          goal: 'pll',
          full: true,
          cfopProfile: 'xxcross-1lll',
          trainer: false,
        };
        const built = buildLivePlanWithAlts(req);
        const disp = joinFullRunTurns(built.best);
        expect(matchesCFOPProfile(disp, req)).toBe(true);
        verifyDisplayedMilestones(cube, disp);
        expect(moveCount(disp)).toBeLessThanOrEqual(maxHtm);
        if (expectXX) expect(disp[0]?.xxCross).toBe(true);
        else expect(disp[0]?.xxCross).toBeFalsy();
      };

      // 1. Recovered compact XX-Cross routes from full depth-4 rev3E1P + 49-bit 2-slot dedup + wide leaf scan
      checkRoute(new Cube(3).applyMoves(['z2', ...seededScramble(2017, 18)]), 27, true);
      checkRoute(new Cube(3).applyMoves(['z2', ...seededScramble(2018, 18)]), 30, true);
      checkRoute(new Cube(3).applyMoves([...generateCFOPRunScramble('x-check-942166'), 'z2']), 29, true);

      // 2. Preserve 5008 (<=26 skip) and 2008 (<=29 X-Cross, never forced XX) across multiple holds
      for (const rot of [[], ['x'], ['y']]) {
        checkRoute(new Cube(3).applyMoves(['z2', ...seededScramble(5008, 18), ...rot]), 26, true);
        checkRoute(new Cube(3).applyMoves(['z2', ...seededScramble(2008, 18), ...rot]), 29, false);
      }

      // 3. Former noXX cases rescued across ALL 24 holds with identical shortest length
      const bases: string[][] = [[], ['x'], ['x2'], ["x'"], ['z'], ["z'"]];
      const yRots: string[][] = [[], ['y'], ['y2'], ["y'"]];
      const formerNoXX: Cube[] = [
        new Cube(3).applyMoves(['z2', ...seededScramble(9014, 18)]),
        new Cube(3).applyMoves([...generateCFOPRunScramble('x-check-736246'), 'z2']),
        new Cube(3).applyMoves([...generateCFOPRunScramble('x-check-968416'), 'z2']),
      ];
      for (const baseCube of formerNoXX) {
        const bestLens = new Set<number>();
        for (const b of bases) {
          for (const y of yRots) {
            const held = baseCube.clone().applyMoves([...b, ...y]);
            const plans = findXXCrossPlans(held, { maxMoves: 12, budgetMs: 40, minNodes: 26000, maxResults: 6 });
            expect(plans.length).toBeGreaterThan(0);
            expect(plans[0]!.moves.length).toBeLessThanOrEqual(12);
            expect(isGenuineSimultaneousXXCross(held, plans[0]!.moves)).toBe(true);
            bestLens.add(plans[0]!.moves.length);
          }
        }
        expect(bestLens.size).toBe(1);
      }
    } finally {
      nowSpy.mockRestore();
    }
  }, 15_000);
});

describe('coach-xxcross-search: joint last-slot F2L + 1LLL/AUF/skip lookahead (Dot 18)', () => {
  it('covers 149/149 last-slot states, enforces strict anti-concatenation, and matches fastCanonicalLLCost16 across OLL/PLL/AUF/skip', () => {
    const stats = lastSlotBankStats();
    expect(stats.coveredPairs).toBe(149);
    expect(stats.totalAlgs).toBeGreaterThanOrEqual(3400);
    expect(stats.minPerPair).toBeGreaterThanOrEqual(5);

    // Anti-concatenation guard on last-slot F2L
    const oneSlotOpen = new Cube(3).applyMoves(['z2', 'R', "U'", "R'"]);
    expect(isGenuineLastSlotF2L(oneSlotOpen, ['R', 'U', "R'"])).toBe(true);
    // Reject trailing U after F2L4
    expect(isGenuineLastSlotF2L(oneSlotOpen, ['R', 'U', "R'", 'U'])).toBe(false);
    // Reject F2L4 + OLL concatenation
    expect(isGenuineLastSlotF2L(oneSlotOpen, ['R', 'U', "R'", 'R', 'U', "R'", 'U', 'R', 'U2', "R'"])).toBe(false);
    // Reject already-solved F2L and 2-slot-open state
    expect(isGenuineLastSlotF2L(new Cube(3).applyMove('z2'), ['R', 'U', "R'"])).toBe(false);
    const twoSlotsOpen = new Cube(3).applyMoves(['z2', 'R', "U'", "R'", "L'", 'U', 'L']);
    expect(isGenuineLastSlotF2L(twoSlotsOpen, ['R', 'U', "R'"])).toBe(false);

    // fastCanonicalLLCost16 exact parity on solved, AUF, PLL, and diverse 1LLL states
    const ll16 = getCanonicalLL16Indices();
    const s16 = new Uint8Array(16);
    const costOf = (c: Cube) => {
      for (let i = 0; i < 16; i++) s16[i] = c.state[ll16[i]!]!;
      return fastCanonicalLLCost16(s16);
    };
    expect(costOf(new Cube(3).applyMove('z2'))).toBe(0);
    for (const u of ['U', "U'", 'U2']) {
      expect(costOf(new Cube(3).applyMoves(['z2', u]))).toBe(1);
    }

    // Exhaustive exact parity across ALL 288 PLL/AUF/solved z2 states (4 solved/AUF + 284 non-solved PLLs)
    // against real `countPressMoves(joinFullRunTurns(buildLivePlanWithAlts(...).best))`
    const pllSeen = new Map<string, Cube>();
    const pllQueue: Cube[] = [new Cube(3).applyMove('z2')];
    pllSeen.set(pllQueue[0]!.toString(), pllQueue[0]!);
    const pllGens: string[][] = [
      ['U'],
      ['R', 'U', "R'", "U'", "R'", 'F', 'R2', "U'", "R'", "U'", 'R', 'U', "R'", "F'"],
      ['R', "U'", 'R', 'U', 'R', 'U', 'R', "U'", "R'", "U'", 'R2'],
    ];
    for (let qi = 0; qi < pllQueue.length; qi++) {
      for (const gen of pllGens) {
        const next = pllQueue[qi]!.clone().applyMoves(gen);
        const key = next.toString();
        if (!pllSeen.has(key)) {
          pllSeen.set(key, next);
          pllQueue.push(next);
        }
      }
    }
    expect(pllSeen.size).toBe(288);

    let pllChecked = 0;
    let pllMismatches = 0;
    let minPllCost = 99;
    let maxPllCost = 0;
    for (const pllCube of pllSeen.values()) {
      const pred = costOf(pllCube);
      const disp = joinFullRunTurns(buildLivePlanWithAlts({
        state: pllCube.toString(),
        goal: 'pll',
        trainer: false,
        full: true,
        cfopProfile: 'xxcross-1lll',
      }).best);
      const actual = countPressMoves(disp.flatMap(r => r.moves));
      if (pred !== actual) pllMismatches++;
      if (actual > 1) {
        pllChecked++;
        if (pred < minPllCost) minPllCost = pred;
        if (pred > maxPllCost) maxPllCost = pred;
      }
    }
    expect(pllChecked).toBe(284);
    expect(pllMismatches).toBe(0);
    expect(minPllCost).toBeLessThanOrEqual(11);
    expect(maxPllCost).toBeGreaterThanOrEqual(14);
    // Explicitly assert the two states reported in review match exact actual HTM (14 and 13)
    expect(costOf(Cube.fromString('333333333542444444214222222000000000121111111455555555'))).toBe(14);
    expect(costOf(Cube.fromString('333333333111444444545222222000000000424111111252555555'))).toBe(13);

    // Exact match against findOneLLL across diverse OLL + Dot-OLL + ZBLL scrambles
    const llSetups: string[][] = [
      ['R', 'U', "R'", 'U', 'R', 'U2', "R'"],
      ['F', 'R', 'U', "R'", "U'", "F'"],
      ['R', 'U2', 'R2', 'F', 'R', "F'", 'U2', "R'", 'F', 'R', "F'"],
      ['R', 'U', "R'", "U'", 'R', "U'", "R'", "F'", "U'", 'F', 'R', 'U', "R'"],
      ['F', 'R', 'U', "R'", "U'", "F'", 'U', 'R', 'U', "R'", 'U', 'R', 'U2', "R'"],
    ];
    for (const setup of llSetups) {
      const c = new Cube(3).applyMoves(['z2', ...setup]);
      const exact = findOneLLL(c);
      expect(exact).toBeDefined();
      expect(costOf(c)).toBe(exact!.moves.length);
    }
  }, 15_000);

  it('produces verified anti-concatenated last-slot lookahead with exact LL cost parity across all 24 cube holds and all 4 open slots', () => {
    // Include both non-OLL and OLL-skip->PLL setups across all 4 open slots (FR, FL, BR, BL)
    const slotSetups: string[][] = [
      ['R', "U'", "R'", 'U', 'F', 'R', 'U', "R'", "U'", "F'"],
      ["L'", 'U', 'L', "U'", 'R', 'U', "R'", 'U', 'R', 'U2', "R'"],
      ["R'", 'U', 'R', 'U2', 'F', 'R', 'U', "R'", "U'", "F'"],
      ['L', "U'", "L'", 'U', 'R', 'U', "R'", "U'", "R'", 'F', 'R', "F'"],
      // OLL-solved -> asymmetric PLL (T-perm / Ra-perm) + 1 open slot on FL/BL/BR/FR
      ['R', 'U', "R'", "U'", "R'", 'F', 'R2', "U'", "R'", "U'", 'R', 'U', "R'", "F'", 'U', 'L', "U'", "L'"],
      ['R', 'U', "R'", "U'", "R'", 'F', 'R2', "U'", "R'", "U'", 'R', 'U', "R'", "F'", 'U', "R'", 'U', 'R'],
    ];
    const bases: string[][] = [[], ['x'], ['x2'], ["x'"], ['z'], ["z'"]];
    const yRots: string[][] = [[], ['y'], ['y2'], ["y'"]];

    for (const setup of slotSetups) {
      const baseCube = new Cube(3).applyMoves(['z2', ...setup]);
      for (const b of bases) {
        for (const y of yRots) {
          const held = baseCube.clone().applyMoves([...b, ...y]);
          const pos = recognizeF2L(held.state, 0);
          expect(pos.crossSolved).toBe(true);
          expect(pos.solvedCount).toBe(3);
          const openSlot = pos.slots.find(s => !s.solved)!;
          const cands = findBestLastSlotLookahead(held, pos, openSlot, { maxResults: 3 });
          expect(cands.length).toBeGreaterThan(0);
          for (const cand of cands) {
            expect(isGenuineLastSlotF2L(held, cand.moves)).toBe(true);
            const after = held.clone().applyMoves(cand.moves);
            expect(recognizeF2L(after.state, 0).f2lSolved).toBe(true);
            const dispAfter = joinFullRunTurns(buildLivePlanWithAlts({
              state: after.toString(),
              goal: 'pll',
              trainer: false,
              full: true,
              cfopProfile: 'xxcross-1lll',
            }).best);
            expect(cand.llCost).toBe(countPressMoves(dispAfter.flatMap(r => r.moves)));
          }
        }
      }
    }
  }, 20_000);

  it('improves user-solved 1-slot/2-slot F2L and spotlight full solves without anti-concatenation leaks or profile regressions', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      // 1. User-solved 2-slot-left and 1-slot-left positions
      for (const seed of [15001, 15005, 15012, 15019]) {
        const sc = seededScramble(seed, 18);
        const fullCube = new Cube(3).applyMoves(['z2', ...sc]);
        const stdPlan = buildLivePlanWithAlts({
          state: fullCube.toString(),
          goal: 'pll',
          full: true,
          cfopProfile: 'standard',
          trainer: false,
        }).best;

        const cursor = fullCube.clone();
        for (const row of stdPlan) {
          cursor.applyMoves(row.moves);
          const f = recognizeF2L(cursor.state, 0);
          if (f.crossSolved && (f.solvedCount === 2 || f.solvedCount === 3)) {
            const req: LiveRequest = {
              state: cursor.toString(),
              goal: 'pll',
              full: true,
              cfopProfile: 'xxcross-1lll',
              trainer: false,
            };
            const built = buildLivePlanWithAlts(req);
            const disp = joinFullRunTurns(built.best);
            expect(matchesCFOPProfile(disp, req)).toBe(true);
            verifyDisplayedMilestones(cursor, disp);

            // Verify strict anti-concatenation on the last-slot F2L row
            const replay = cursor.clone();
            for (let i = 0; i < disp.length; i++) {
              const r = disp[i]!;
              const fBefore = recognizeF2L(replay.state, 0);
              if (r.stage === 'f2l' && fBefore.crossSolved && fBefore.solvedCount === 3 && !(i > 0 && disp[i - 1]?.joinsNext)) {
                expect(isGenuineLastSlotF2L(replay, r.moves)).toBe(true);
              }
              replay.applyMoves(r.moves);
            }
            expect(replay.isSolved()).toBe(true);

            // Alternatives & shorter choice also valid
            const alts = buildLiveAlternatives(req, built.best, built.pool);
            for (const altRows of alts) {
              const dAlt = joinFullRunTurns(altRows);
              expect(matchesCFOPProfile(dAlt, req)).toBe(true);
              verifyDisplayedMilestones(cursor, dAlt);
            }
            const shorter = pickShorterChoice(built.best, built.pool, alts, req);
            if (shorter) {
              const dShort = joinFullRunTurns(shorter);
              expect(matchesCFOPProfile(dShort, req)).toBe(true);
              verifyDisplayedMilestones(cursor, dShort);
            }
          }
        }
      }

      // 2. Spotlight full solves improved naturally (no special-casing)
      const checkSpot = (cube: Cube, maxHtm: number) => {
        const req: LiveRequest = {
          state: cube.toString(),
          goal: 'pll',
          full: true,
          cfopProfile: 'xxcross-1lll',
          trainer: false,
        };
        const built = buildLivePlanWithAlts(req);
        const disp = joinFullRunTurns(built.best);
        expect(matchesCFOPProfile(disp, req)).toBe(true);
        verifyDisplayedMilestones(cube, disp);
        expect(moveCount(disp)).toBeLessThanOrEqual(maxHtm);
      };
      checkSpot(new Cube(3).applyMoves(['z2', ...seededScramble(5034, 18)]), 33);
      checkSpot(new Cube(3).applyMoves([...generateCFOPRunScramble('x-check-736248'), 'z2']), 30);
      checkSpot(new Cube(3).applyMoves([...generateCFOPRunScramble('x-check-968420'), 'z2']), 30);
      checkSpot(new Cube(3).applyMoves(['z2', ...seededScramble(2017, 18)]), 26);
      checkSpot(new Cube(3).applyMoves([...generateCFOPRunScramble('x-check-942166'), 'z2']), 27);
    } finally {
      nowSpy.mockRestore();
    }
  }, 15_000);
});
