import { Cube, invert } from '@rubik/engine';
import { describe, expect, it, vi } from 'vitest';
import { normalizeCFOPProfile } from '../src/coach/cfop-run';
import { UI_COPY } from '../src/coach/copy';
import { isGenuineSimultaneousXCross } from '../src/coach/cross-solver';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { explainPlanRow } from '../src/coach/guidance-sync';
import { buildLiveAlternatives } from '../src/coach/live-alternatives';
import { buildLivePlan, buildLivePlanWithAlts } from '../src/coach/live-plan';
import {
  joinFullRunTurns,
  matchesCFOPProfile,
  shouldJoinFullRunTurns,
} from '../src/coach/live-route';
import type { LiveRequest, PlanRow } from '../src/coach/live-route';
import { recognizeOLL } from '../src/coach/oll';
import {
  areLastLayerEdgesOriented,
  findZBLL,
  isGenuineSingleZBLL,
  zbllBankStats,
} from '../src/coach/zbll-bank';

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

function verifyDisplayedXCrossZBLL(cube: Cube, disp: readonly PlanRow[]) {
  expect(disp.length).toBeGreaterThan(0);
  const end = cube.clone();
  for (let i = 0; i < disp.length; i++) {
    const row = disp[i]!;
    expect(row.moves.length).toBeGreaterThan(0);
    expect(row.xxCross).toBeFalsy();
    if (row.stage === 'cross' && row.xCross) {
      expect(row.joinsNext).toBeFalsy();
      expect(isGenuineSimultaneousXCross(end, row.moves)).toBe(true);
      const rec = recognizeF2L(end.clone().applyMoves(row.moves).state, 0);
      expect(rec.crossSolved).toBe(true);
      expect(rec.solvedCount).toBe(1);
    }
    if (row.stage === 'f2l' && row.technique === 'eo') {
      const next = disp[i + 1];
      expect(next?.stage).toBe('oll');
      expect(next?.technique).toBe('zbll');
    }
    if (row.stage === 'oll') {
      expect(recognizeF2L(end.state, 0).f2lSolved).toBe(true);
      if (row.oneLook) {
        expect(row.technique).toBe('zbll');
      }
      if (row.technique === 'zbll') {
        expect(disp.some((r, j) => j > i && r.stage === 'pll')).toBe(false);
        expect(areLastLayerEdgesOriented(end, 0)).toBe(true);
        expect(isGenuineSingleZBLL(end, row.moves)).toBe(true);
      } else if (row.zbllFallback === 'no_eo') {
        expect(areLastLayerEdgesOriented(end, 0)).toBe(false);
      } else if (row.zbllFallback === 'unmapped') {
        expect(areLastLayerEdgesOriented(end, 0)).toBe(true);
        expect(findZBLL(end)).toBeUndefined();
      }
    }
    if (row.stage === 'pll') {
      const oll = recognizeOLL(end.state, 0, 2);
      expect(oll.f2lSolved).toBe(true);
      expect(oll.ollSolved).toBe(true);
    }
    end.applyMoves(row.moves);
  }
  expect(end.isSolved()).toBe(true);
}

describe('coach-xcross-zbll: ZBLL bank integrity, 7 subsets, holds & anti-concatenation guard', () => {
  it('covers ALL 472/472 canonical non-PLL ZBLL cases (7,488 EO states) across all 7 subsets, 16 pre×post AUF alignments, and all 24 holds', () => {
    const stats = zbllBankStats();
    expect(stats.totalCases).toBe(472);
    expect(stats.totalWithAuf).toBe(7488);
    expect(stats.bySubset).toEqual({
      T: 72,
      U: 72,
      L: 72,
      Pi: 72,
      H: 40,
      Sune: 72,
      'Anti-Sune': 72,
    });

    // Regression: Sune with all 4 U alignments must all hit ZBLL
    const suneInv = invert("R U R' U R U2 R'".split(' '));
    const suneAufHits = ['', 'U', 'U2', "U'"].map(u => {
      const c = new Cube(3).applyMoves(u ? ['z2', ...suneInv, u] : ['z2', ...suneInv]);
      const hit = findZBLL(c);
      return Boolean(hit && hit.subset === 'Sune' && isGenuineSingleZBLL(c, hit.moves));
    });
    expect(suneAufHits).toEqual([true, true, true, true]);

    // All 7 subsets across all 4 pre-U alignments × 4 y-rotations × multiple holds
    const reps: [string, string][] = [
      ['Sune', "R U R' U R U2 R'"],
      ['Anti-Sune', "R U2 R' U' R U' R'"],
      ['T', "F R U R' U' R U' R' U' R U R' F'"],
      ['U', "R2 D' R U2 R' D R U2 R"],
      ['L', "F' Rw U R' U' Rw' F R"],
      ['Pi', "R U2 R2 U' R2 U' R2 U2 R"],
      ['H', "F R U R' U' R U R' U' R U R' U' F'"],
    ];
    for (const [expectedSub, raw] of reps) {
      const alg = raw.split(' ');
      for (const yRot of [[], ['y'], ['y2'], ["y'"]]) {
        for (const preU of [[], ['U'], ['U2'], ["U'"]]) {
          const cube = new Cube(3).applyMoves(['z2', ...yRot, ...invert(alg), ...preU]);
          expect(areLastLayerEdgesOriented(cube, 0)).toBe(true);
          const hit = findZBLL(cube);
          expect(hit).toBeDefined();
          expect(hit!.subset).toBe(expectedSub);
          expect(hit!.id).toBe(`ZBLL ${expectedSub}`);
          expect(hit!.moves.length).toBeLessThanOrEqual(17);
          expect(isGenuineSingleZBLL(cube, hit!.moves)).toBe(true);
        }
      }
    }

    // 15-move ZBLL core wrapped in both pre-AUF and post-AUF (up to 17 HTM) must still be matched & verified
    const core15 = "R U R' U' R' F R2 U R' U' R U R' U' F'".split(' ');
    expect(core15).toHaveLength(15);
    const wrapped17 = ['U', ...core15, "U'"];
    expect(wrapped17).toHaveLength(17);
    const wrapped17Cube = new Cube(3).applyMoves(['z2', ...invert(wrapped17)]);
    expect(isGenuineSingleZBLL(wrapped17Cube, wrapped17)).toBe(true);
    for (const preU of ['', 'U', 'U2', "U'"]) {
      for (const postU of ['', 'U', 'U2', "U'"]) {
        const seq = [
          ...(preU ? [preU] : []),
          ...core15,
          ...(postU ? [postU] : []),
        ];
        const cube = new Cube(3).applyMoves(['z2', ...invert(seq)]);
        const hit = findZBLL(cube);
        expect(hit).toBeDefined();
        expect(hit!.moves.length).toBeLessThanOrEqual(17);
        expect(isGenuineSingleZBLL(cube, hit!.moves)).toBe(true);
      }
    }

    // All 24 cube holds on a previously-unmapped EO-solved ZBLL case (Sune + U + T-perm)
    const hardSetup = invert("R U R' U R U2 R' U R U R' U' R' F R2 U' R' U' R U R' F'".split(' '));
    const bases24 = [[], ['x'], ['x2'], ["x'"], ['z'], ["z'"]];
    const yRots = [[], ['y'], ['y2'], ["y'"]];
    for (const b of bases24) {
      for (const y of yRots) {
        const cube = new Cube(3).applyMoves(['z2', ...hardSetup, ...b, ...y]);
        const hit = findZBLL(cube);
        expect(hit).toBeDefined();
        expect(hit!.moves.length).toBeLessThanOrEqual(17);
        expect(isGenuineSingleZBLL(cube, hit!.moves)).toBe(true);
      }
    }
  });

  it('strictly rejects OLL+PLL and two-alg mid-core F2L concatenations, non-EO states, pure PLLs, AUF, and solved states as ZBLL', () => {
    // 1a. OLL (Sune) + PLL (Ua-perm) concatenated solves the cube yet MUST be rejected by isGenuineSingleZBLL!
    const ollPlusPll = "R U R' U R U2 R' R U' R U R U R U' R' U' R2".split(' ');
    const concatCube = new Cube(3).applyMoves(['z2', ...invert(ollPlusPll)]);
    expect(areLastLayerEdgesOriented(concatCube, 0)).toBe(true);
    expect(concatCube.clone().applyMoves(ollPlusPll).isSolved()).toBe(true);
    expect(isGenuineSingleZBLL(concatCube, ollPlusPll)).toBe(false);

    // 1b. Two intact LL algorithms concatenated (Niklas + Niklas, 14 HTM, re-solves F2L mid-core at move 7)
    //     MUST also be rejected by isGenuineSingleZBLL!
    const doubleNiklas = "R U' L' U R' U' L R U' L' U R' U' L".split(' ');
    const doubleNiklasCube = new Cube(3).applyMoves(['z2', ...invert(doubleNiklas)]);
    expect(areLastLayerEdgesOriented(doubleNiklasCube, 0)).toBe(true);
    expect(doubleNiklasCube.clone().applyMoves(doubleNiklas).isSolved()).toBe(true);
    expect(isGenuineSingleZBLL(doubleNiklasCube, doubleNiklas)).toBe(false);
    // Yet findZBLL MUST still solve this exact state with a genuine indivisible single algorithm!
    const cleanNiklasHit = findZBLL(doubleNiklasCube);
    expect(cleanNiklasHit).toBeDefined();
    expect(isGenuineSingleZBLL(doubleNiklasCube, cleanNiklasHit!.moves)).toBe(true);

    // 2. Non-EO state (OLL 45: only 2 top edges oriented) -> findZBLL MUST return undefined
    const nonEo = new Cube(3).applyMoves(['z2', ...invert("F R U R' U' F'".split(' '))]);
    expect(areLastLayerEdgesOriented(nonEo, 0)).toBe(false);
    expect(findZBLL(nonEo)).toBeUndefined();

    // 3. Pure PLL (OLL already solved) -> findZBLL MUST return undefined; xcross-zbll emits pure PLL row
    const purePll = new Cube(3).applyMoves(['z2', ..."R U R' U' R' F R2 U' R' U' R U R' F'".split(' ')]);
    expect(findZBLL(purePll)).toBeUndefined();
    const pllRows = buildLivePlan({ state: purePll.toString(), goal: 'pll', full: true, cfopProfile: 'xcross-zbll', trainer: false });
    expect(pllRows).toHaveLength(1);
    expect(pllRows[0]!.stage).toBe('pll');
    expect(pllRows[0]!.oneLook).toBe(true);
    expect(pllRows[0]!.technique).toBeUndefined();

    // 4. Pure AUF -> findZBLL MUST return undefined; xcross-zbll emits pure AUF row
    const pureAuf = new Cube(3).applyMoves(['z2', 'U']);
    expect(findZBLL(pureAuf)).toBeUndefined();
    const aufRows = buildLivePlan({ state: pureAuf.toString(), goal: 'pll', full: true, cfopProfile: 'xcross-zbll', trainer: false });
    expect(aufRows).toHaveLength(1);
    expect(aufRows[0]!.stage).toBe('auf');
    expect(aufRows[0]!.technique).toBeUndefined();

    // 5. Solved cube -> empty plan (natural skip)
    const solved = new Cube(3).applyMove('z2');
    expect(findZBLL(solved)).toBeUndefined();
    expect(buildLivePlan({ state: solved.toString(), goal: 'pll', full: true, cfopProfile: 'xcross-zbll', trainer: false })).toEqual([]);
  });

  it('solves previously-unmapped EO-solved cases with a single genuine ZBLL and falls back honestly when EO is missing', () => {
    // A. Missing EO (OLL 45) -> zbllFallback === 'no_eo' with accurate VI/EN explanations
    const noEoCube = new Cube(3).applyMoves(['z2', ...invert("F' L' U' L U F".split(' '))]);
    const noEoRows = buildLivePlan({ state: noEoCube.toString(), goal: 'pll', full: true, cfopProfile: 'xcross-zbll', trainer: false });
    expect(noEoRows[0]!.stage).toBe('oll');
    expect(noEoRows[0]!.technique).toBe('oll1');
    expect(noEoRows[0]!.oneLook).toBeFalsy();
    expect(noEoRows[0]!.zbllFallback).toBe('no_eo');
    expect(explainPlanRow(noEoRows[0], noEoCube, 'vi')).toContain('chưa đủ 4 cạnh');
    expect(explainPlanRow(noEoRows[0], noEoCube, 'en')).toContain('not all oriented');

    // B. Previously-unmapped EO-solved cases (Sune/Anti-Sune/U + PLL combos) now ALL solve in 1 genuine indivisible ZBLL!
    const previouslyUnmapped = [
      "R U R' U R U2 R' U R U R' U' R' F R2 U' R' U' R U R' F'",
      "R U R' U R U2 R' U2 F R U' R' U' R U R' F' R U R' U' R' F R F'",
      "R U2 R' U' R U' R' U R' U2 R U2 R' F R U R' U' R' F' R2",
      "R2 D' R U2 R' D R U2 R U R U' R' U' R U R D R' U' R D' R' U2 R'",
    ];
    for (const seq of previouslyUnmapped) {
      const cube = new Cube(3).applyMoves(['z2', ...invert(seq.split(' '))]);
      expect(areLastLayerEdgesOriented(cube, 0)).toBe(true);
      const hit = findZBLL(cube);
      expect(hit).toBeDefined();
      expect(isGenuineSingleZBLL(cube, hit!.moves)).toBe(true);
      const rows = buildLivePlan({
        state: cube.toString(),
        goal: 'pll',
        full: true,
        cfopProfile: 'xcross-zbll',
        trainer: false,
      });
      expect(matchesCFOPProfile(rows, { full: true, cfopProfile: 'xcross-zbll' })).toBe(true);
      expect(rows).toHaveLength(1);
      expect(rows[0]!.stage).toBe('oll');
      expect(rows[0]!.technique).toBe('zbll');
      expect(rows[0]!.oneLook).toBe(true);
      expect(rows[0]!.zbllFallback).toBeUndefined();
      verifyDisplayedXCrossZBLL(cube, rows);
    }

    // C. Exhaustive BFS over ALL 7,776 EO-solved LL states proves 100% (7,488 / 7,488) non-PLL coverage & 0 PLL/skip leaks
    const base = new Cube(3).applyMove('z2');
    const gens = [
      ['U'],
      "R U R' U R U2 R'".split(' '),
      "R U R' U' R' F R2 U' R' U' R U R' F'".split(' '),
      "R U' R U R U R U' R' U' R2".split(' '),
    ];
    const visited = new Map<string, Cube>([[base.toString(), base]]);
    const queue: Cube[] = [base];
    for (let qi = 0; qi < queue.length; qi++) {
      const cur = queue[qi]!;
      for (const g of gens) {
        const nxt = cur.clone().applyMoves(g);
        const ks = nxt.toString();
        if (!visited.has(ks)) {
          visited.set(ks, nxt);
          queue.push(nxt);
        }
      }
    }
    expect(visited.size).toBe(7776);
    let pllOrSkip = 0;
    let nonPllMatched = 0;
    for (const c of visited.values()) {
      const oll = recognizeOLL(c.state, 0, 2);
      const hit = findZBLL(c);
      if (oll.ollSolved) {
        pllOrSkip++;
        expect(hit).toBeUndefined();
      } else {
        expect(hit).toBeDefined();
        expect(hit!.moves.length).toBeLessThanOrEqual(17);
        nonPllMatched++;
      }
    }
    expect(pllOrSkip).toBe(288);
    expect(nonPllMatched).toBe(7488);
  });
});

describe('coach-xcross-zbll: post-join boundary preservation, real scrambles & legacy compatibility', () => {
  it('maps legacy xcross-2lll profile string safely to xcross-zbll and preserves X-Cross / ZBLL boundaries across joinFullRunTurns', () => {
    expect(normalizeCFOPProfile('xcross-2lll')).toBe('xcross-zbll');
    expect(normalizeCFOPProfile('xcross-zbll')).toBe('xcross-zbll');

    const rows: PlanRow[] = [
      { stage: 'cross', xCross: true, technique: 'xcross', preserveBoundary: true, moves: ['U', 'F', 'D', 'R'] },
      { stage: 'f2l', goal: '0:12', moves: ["R'", 'U', 'R'] },
      { stage: 'f2l', goal: '0:24', moves: ['R', "U'", "R'"] },
      { stage: 'oll', llCaseId: 'ZBLL Sune', oneLook: true, technique: 'zbll', moves: ['R', 'U', "R'", 'U', 'R', 'U2', "R'"] },
    ];
    const joined = joinFullRunTurns(rows);
    expect(joined).toHaveLength(4);
    // 1. X-Cross stays intact (R not cancelled with F2L #2's R')
    expect(joined[0]!.moves).toEqual(rows[0]!.moves);
    expect(joined[0]!.joinsNext).toBeFalsy();
    // 2. F2L #2 -> F2L #3 still merges R + R -> R2 smoothly
    expect(joined[1]!.moves).toEqual(["R'", 'U', 'R2']);
    expect(joined[1]!.joinsNext).toBe(true);
    // 3. F2L #3 -> ZBLL stays intact (R' not cancelled with ZBLL's R!)
    expect(joined[2]!.moves).toEqual(["U'", "R'"]);
    expect(joined[2]!.joinsNext).toBeFalsy();
    expect(joined[3]!.moves).toEqual(rows[3]!.moves);

    // 4. OLL fallback and PLL boundaries marked with preserveStart MUST NOT merge with preceding turns
    const fallbackRows: PlanRow[] = [
      { stage: 'f2l', goal: '0:24', moves: ['R', "U'", "R'"] },
      { stage: 'oll', llCaseId: 'OLL 45', technique: 'oll1', preserveStart: true, zbllFallback: 'no_eo', moves: ['R', 'U', "R'", 'U'] },
      { stage: 'pll', llCaseId: 'PLL T', oneLook: true, preserveStart: true, moves: ["U'", 'R', 'U', "R'"] },
    ];
    const joinedFallback = joinFullRunTurns(fallbackRows);
    expect(joinedFallback).toHaveLength(3);
    expect(joinedFallback[0]!.moves).toEqual(fallbackRows[0]!.moves);
    expect(joinedFallback[0]!.joinsNext).toBeFalsy();
    expect(joinedFallback[1]!.moves).toEqual(fallbackRows[1]!.moves);
    expect(joinedFallback[1]!.joinsNext).toBeFalsy();
    expect(joinedFallback[2]!.moves).toEqual(fallbackRows[2]!.moves);
  });

  it('never mislabels Cách khác OLL->PLL alternatives as unmapped when ZBLL exists, and preserves Sledgehammer / accurate ZBLL copy', () => {
    const suneCube = new Cube(3).applyMoves(['z2', ...invert("R U R' U R U2 R'".split(' '))]);
    const zbll = findZBLL(suneCube);
    expect(zbll).toBeDefined();
    const req: LiveRequest = {
      state: suneCube.toString(),
      goal: 'pll',
      full: true,
      cfopProfile: 'xcross-zbll',
      trainer: false,
    };
    const current: PlanRow[] = [{ stage: 'oll', llCaseId: zbll!.id, moves: zbll!.moves, oneLook: true, technique: 'zbll' }];
    const alts = buildLiveAlternatives(req, current, 4);
    for (const altRows of alts) {
      expect(matchesCFOPProfile(altRows, req)).toBe(true);
      verifyDisplayedXCrossZBLL(suneCube, altRows);
      for (const row of altRows) {
        if (row.stage === 'oll' && row.technique === 'oll1') {
          expect(row.zbllFallback).toBeUndefined();
        }
      }
    }

    // Sledgehammer explanation remains unchanged for other modes/lessons
    const dummy = new Cube(3).applyMove('z2');
    const sledgeRow: PlanRow = { stage: 'f2l', goal: '0:12', technique: 'sledge', moves: ["R'", 'F', 'R', "F'"] };
    expect(explainPlanRow(sledgeRow, dummy, 'vi')).toContain('cho OLL thuận lợi hơn');
    expect(explainPlanRow(sledgeRow, dummy, 'en')).toContain('for a cleaner OLL');

    // VI/EN ZBLL descriptions explicitly clarify oriented edges regardless of permutation & no-EO fallback
    expect(UI_COPY.vi.cfopSubtitles['xcross-zbll']).toContain('không cần đúng vị trí');
    expect(UI_COPY.vi.cfopSubtitles['xcross-zbll']).toContain('chưa đủ 4 cạnh');
    expect(UI_COPY.en.cfopSubtitles['xcross-zbll']).toContain('regardless of permutation');
    expect(UI_COPY.en.cfopSubtitles['xcross-zbll']).toContain('not oriented');
    const zbllRow: PlanRow = { stage: 'oll', llCaseId: zbll!.id, oneLook: true, technique: 'zbll', moves: zbll!.moves };
    expect(explainPlanRow(zbllRow, suneCube, 'vi')).toContain('chưa cần đúng vị trí');
    expect(explainPlanRow(zbllRow, suneCube, 'en')).toContain('regardless of permutation');
  });

  it('deterministically achieves genuine X-Cross + ZBLL post-join on real scrambles across best, pool, and Cách khác', () => {
    // Includes 2002, 2003, 2005 which previously reproduced OLL fallback merge & EO-before-AUF bugs
    const seeds = [2001, 2002, 2003, 2004, 2005, 2006, 2010];
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    let bothCount = 0;
    try {
      for (const seed of seeds) {
        const cube = new Cube(3).applyMoves(['z2', ...seededScramble(seed, 18)]);
        const req: LiveRequest = {
          state: cube.toString(),
          goal: 'pll',
          full: true,
          cfopProfile: 'xcross-zbll',
          trainer: false,
        };
        const built = buildLivePlanWithAlts(req);
        const disp = shouldJoinFullRunTurns(req) ? joinFullRunTurns(built.best) : built.best;
        expect(matchesCFOPProfile(disp, req)).toBe(true);
        verifyDisplayedXCrossZBLL(cube, disp);

        const hasX = Boolean(disp[0]?.stage === 'cross' && disp[0]?.xCross);
        const hasZBLL = disp.some(r => r.stage === 'oll' && r.technique === 'zbll');
        if (hasX && hasZBLL) bothCount++;

        // Backup pool routes must all preserve displayed milestones
        for (const pooled of built.pool) {
          const dispPool = shouldJoinFullRunTurns(req) ? joinFullRunTurns(pooled) : pooled;
          expect(matchesCFOPProfile(dispPool, req)).toBe(true);
          verifyDisplayedXCrossZBLL(cube, dispPool);
        }

        // Cách khác routes (already post-join) must all preserve displayed milestones
        const alts = buildLiveAlternatives(req, disp, 4, built.pool);
        for (const altRows of alts) {
          expect(matchesCFOPProfile(altRows, req)).toBe(true);
          verifyDisplayedXCrossZBLL(cube, altRows);
        }
      }
    } finally {
      nowSpy.mockRestore();
    }
    expect(bothCount).toBeGreaterThanOrEqual(4);
  });
});
