import { Cube, invert } from '@rubik/engine';
import { describe, expect, it, vi } from 'vitest';
import {
  findXXCrossPlans,
  isGenuineSimultaneousXXCross,
  shortestCross,
} from '../src/coach/cross-solver';
import { recognizeF2L } from '../src/coach/f2l-recognition';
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
import { findOneLLL, ollVariantBankStats } from '../src/coach/ll-advanced';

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
 * Verify displayed (post-join) XX-Cross and single-algorithm 1LLL milestones on the real Cube.
 */
function verifyDisplayedMilestones(cube: Cube, disp: readonly PlanRow[]) {
  verifySolved(cube, disp);
  const crossIdx = disp.findIndex(r => r.stage === 'cross');
  if (crossIdx >= 0 && disp[crossIdx]!.xxCross) {
    expect(crossIdx).toBe(0);
    const xxRow = disp[0]!;
    expect(xxRow.joinsNext).toBeFalsy();
    expect(isGenuineSimultaneousXXCross(cube, xxRow.moves)).toBe(true);
    const afterXX = cube.clone().applyMoves(xxRow.moves);
    const rec = recognizeF2L(afterXX.state, 0);
    expect(rec.crossSolved).toBe(true);
    expect(rec.solvedCount).toBeGreaterThanOrEqual(2);
  }

  const ollIdx = disp.findIndex(r => r.stage === 'oll' && r.oneLook);
  if (ollIdx >= 0) {
    expect(disp.some((r, idx) => idx > ollIdx && r.stage === 'pll')).toBe(false);
    const preOll = cube.clone().applyMoves(disp.slice(0, ollIdx).flatMap(r => r.moves));
    const recBeforeOll = recognizeF2L(preOll.state, 0);
    expect(recBeforeOll.f2lSolved).toBe(true);
    const ollMoves = disp[ollIdx]!.moves;
    expect(ollMoves.length).toBeLessThanOrEqual(16);
    expect(preOll.clone().applyMoves(ollMoves).isSolved()).toBe(true);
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

describe('coach-xxcross-search: O(1) single-algorithm 1LLL bank', () => {
  it('verifies expanded 1LLL bank size and solves single-alg 1LLL cases across holds (z2, x, y)', () => {
    const stats = ollVariantBankStats();
    expect(stats.oneLLLCount).toBeGreaterThanOrEqual(2000);

    const testAlgs = [
      "R U R' U R U2 R'", // Sune
      "R2 D' R U2 R' D R U2 R", // U-COLL
      "F R U' R' U' R U R' F' U", // OLL 37 + post-AUF
      "R U' L' U R' U' L U'", // Niklas + post-AUF
    ];
    for (const rot of [[], ['x'], ['y']]) {
      for (const raw of testAlgs) {
        const alg = raw.split(' ');
        const cube = new Cube(3).applyMoves(['z2', ...invert(alg), ...rot]);
        const hit = findOneLLL(cube);
        expect(hit).toBeDefined();
        expect(hit!.moves.length).toBeGreaterThan(0);
        expect(hit!.moves.length).toBeLessThanOrEqual(16);
        expect(cube.clone().applyMoves(hit!.moves).isSolved()).toBe(true);
      }
    }
  });
});

describe('coach-xxcross-search: xxcross-1lll integration, profile isolation, alternatives & shorter choice', () => {
  it('deterministically achieves genuine XX-Cross + single-alg 1LLL post-join in xxcross-1lll without leaking into standard or xcross-2lll', () => {
    const scrambles = [SEED_2004, SEED_2006, SEED_2010, SEED_2016, SEED_2022];
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    let bothCount = 0;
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
        if (hasDispXX && hasDisp1LLL) bothCount++;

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

    expect(bothCount).toBeGreaterThanOrEqual(4);
  });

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
});
