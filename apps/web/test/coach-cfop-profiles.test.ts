import { Cube, invert, isSolved } from '@rubik/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CFOP_PROFILES,
  CFOP_RUN_LESSON_ID,
  CFOP_XCROSS_LESSON_ID,
  CFOP_XXCROSS_LESSON_ID,
  cfopLessonIdForProfile,
  cfopProfileFromLessonId,
  cfopProfileFromQueryParam,
  cfopQueryParamForProfile,
  detectCFOPStage,
} from '../src/coach/cfop-run';
import type { CFOPProfile } from '../src/coach/cfop-run';
import { LEARNING_TRACKS, UI_COPY } from '../src/coach/copy';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { buildLiveAlternatives } from '../src/coach/live-alternatives';
import { LiveGuide } from '../src/coach/live-guide';
import { buildLivePlan, buildLivePlanWithAlts } from '../src/coach/live-plan';
import {
  canApplyRefinedRoute,
  matchesCFOPProfile,
  moveCount,
  pickBestRefinedRoute,
  pickShorterChoice,
  shouldJoinFullRunTurns,
} from '../src/coach/live-route';
import type { LiveRequest, PlanRow } from '../src/coach/live-route';

interface PostedMessage {
  id: number;
  kind?: 'plan' | 'refine' | 'alternatives';
  request: LiveRequest;
  currentRows?: PlanRow[];
}

function installMockWorker() {
  const posted: PostedMessage[] = [];
  let active: MockWorker | undefined;
  class MockWorker {
    onmessage: ((ev: MessageEvent) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    terminated = false;
    constructor(_url: URL, _opts?: WorkerOptions) {
      active = this;
    }
    postMessage(msg: PostedMessage) {
      posted.push(msg);
    }
    terminate() {
      this.terminated = true;
    }
  }
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('Worker', MockWorker);
  return {
    posted,
    reply(payload: Record<string, unknown>) {
      active?.onmessage?.({ data: payload } as MessageEvent);
    },
  };
}

function replayAndVerify(cube: Cube, rows: readonly PlanRow[]): Cube {
  const end = cube.clone();
  for (const row of rows) {
    expect(row.moves.length).toBeGreaterThan(0);
    end.applyMoves(row.moves);
  }
  expect(end.isSolved()).toBe(true);
  return end;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('coach-cfop-profiles: metadata, URL/lessonId mapping, and UI copy', () => {
  it('exposes 3 adjacent CFOP profiles in Learning Hub with explicit ZBLL & 1LLL explanations in VI and EN', () => {
    const practiceTracks = LEARNING_TRACKS.filter(t => t.group === 'practice');
    expect(practiceTracks.map(t => t.id)).toEqual([
      CFOP_RUN_LESSON_ID,
      CFOP_XCROSS_LESSON_ID,
      CFOP_XXCROSS_LESSON_ID,
    ]);

    expect(cfopLessonIdForProfile('standard')).toBe('cfop-run');
    expect(cfopLessonIdForProfile('xcross-zbll')).toBe('cfop-run-xcross');
    expect(cfopLessonIdForProfile('xxcross-1lll')).toBe('cfop-run-xxcross');

    expect(cfopProfileFromLessonId('cfop-run')).toBe('standard');
    expect(cfopProfileFromLessonId('cfop-run-xcross')).toBe('xcross-zbll');
    expect(cfopProfileFromLessonId('cfop-run-xxcross')).toBe('xxcross-1lll');
    expect(cfopProfileFromLessonId('cross-white-d')).toBeUndefined();

    expect(cfopQueryParamForProfile('standard')).toBe('cfop');
    expect(cfopQueryParamForProfile('xcross-zbll')).toBe('cfop-xcross');
    expect(cfopQueryParamForProfile('xxcross-1lll')).toBe('cfop-xxcross');

    expect(cfopProfileFromQueryParam('cfop')).toBe('standard');
    expect(cfopProfileFromQueryParam('cfop-xcross')).toBe('xcross-zbll');
    expect(cfopProfileFromQueryParam('cfop-xxcross')).toBe('xxcross-1lll');
    expect(cfopProfileFromQueryParam('cross')).toBeUndefined();

    for (const lang of ['vi', 'en'] as const) {
      const c = UI_COPY[lang];
      expect(c.cfopHeadings['xcross-zbll']).toContain('X-Cross + ZBLL');
      expect(c.cfopHeadings['xcross-zbll']).not.toContain('2LLL');
      expect(c.cfopSubtitles['xcross-zbll']).toContain('ZBLL');
      expect(c.cfopSubtitles['xcross-zbll']).not.toContain('1LLL');
      expect(c.cfopHeadings['xxcross-1lll']).toContain('1LLL');
      expect(c.cfopSubtitles['xxcross-1lll']).toContain('1LLL');
      expect(c.cfopSubtitles.standard).toMatch(/Cross .* F2L .* OLL .* PLL/);
    }
  });
});

describe('coach-cfop-profiles: strict solver differentiation on real Cube positions', () => {
  it('defaults full:true to standard CFOP (stage-by-stage, no X/XX-Cross, no WV/1LLL, no turn joining)', () => {
    const cube = new Cube(3).applyMoves("z2 R U F2 D L' B U2 R' F D2 L");
    const defaultPlan = buildLivePlan({ state: cube.toString(), goal: 'pll', full: true, trainer: false });
    const explicitStd = buildLivePlan({ state: cube.toString(), goal: 'pll', full: true, cfopProfile: 'standard', trainer: false });

    expect(defaultPlan).toEqual(explicitStd);
    expect(shouldJoinFullRunTurns({ full: true })).toBe(false);
    expect(shouldJoinFullRunTurns({ full: true, cfopProfile: 'standard' })).toBe(false);
    expect(shouldJoinFullRunTurns({ full: true, cfopProfile: 'xcross-zbll' })).toBe(true);
    expect(shouldJoinFullRunTurns({ full: true, cfopProfile: 'xxcross-1lll' })).toBe(true);

    expect(matchesCFOPProfile(defaultPlan, { full: true })).toBe(true);
    expect(defaultPlan.some(r => r.xCross || r.xxCross || r.oneLook || r.joinsNext)).toBe(false);
    expect(defaultPlan.some(r => r.technique === 'wv' || r.technique === 'ollSkip' || r.technique === 'oll1')).toBe(false);
    replayAndVerify(cube, defaultPlan);
  });

  it('differentiates all 3 profiles on the SAME position with real X-Cross and XX-Cross options', () => {
    // Build a real Cube starting with 2 solved F2L pairs + 2 scrambled slots, then undo a 4-move Cross setup
    // so an exact XX-Cross (2 pairs) exists in <= 5 moves alongside X-Cross and normal Cross!
    const base = new Cube(3)
      .applyMove('z2')
      // Scramble two F2L slots (FL and BL) + LL while keeping FR and BR intact
      .applyMoves("L' U L U' L' U' L U B U' B' U2 R U R' U' R' F R F'")
      // Displace Cross edges so shortest Cross != XX-Cross setup
      .applyMoves("F D' R' B");
    expect(detectCFOPStage(base.state)).toBe('cross');

    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    let stdRows: PlanRow[];
    let xRows: PlanRow[];
    let xxRows: PlanRow[];
    try {
      stdRows = buildLivePlan({ state: base.toString(), goal: 'pll', full: true, cfopProfile: 'standard', trainer: false });
      xRows = buildLivePlan({ state: base.toString(), goal: 'pll', full: true, cfopProfile: 'xcross-zbll', trainer: false });
      xxRows = buildLivePlan({ state: base.toString(), goal: 'pll', full: true, cfopProfile: 'xxcross-1lll', trainer: false });
    } finally {
      nowSpy.mockRestore();
    }

    // 1. Standard: no X/XX-Cross tags, no 1LLL, no joinsNext, 2-look LL, valid full replay
    expect(matchesCFOPProfile(stdRows, { full: true, cfopProfile: 'standard' })).toBe(true);
    expect(stdRows[0]!.stage).toBe('cross');
    expect(stdRows[0]!.xCross).toBeFalsy();
    expect(stdRows[0]!.xxCross).toBeFalsy();
    replayAndVerify(base, stdRows);

    // 2. X-Cross + ZBLL: strictly never XX-Cross and never non-ZBLL 1LLL; valid full replay
    expect(matchesCFOPProfile(xRows, { full: true, cfopProfile: 'xcross-zbll' })).toBe(true);
    expect(xRows[0]!.stage).toBe('cross');
    expect(xRows[0]!.xxCross).toBeFalsy();
    expect(xRows.some(r => r.stage === 'oll' && r.oneLook && r.technique !== 'zbll')).toBe(false);
    replayAndVerify(base, xRows);

    // 3. XX-Cross + 1LLL: genuinely finds XX-Cross (>= 2 pairs solved after Cross row!) and replays to solved
    expect(xxRows[0]!.stage).toBe('cross');
    expect(xxRows[0]!.xxCross).toBe(true);
    const afterXX = base.clone().applyMoves(xxRows[0]!.moves);
    expect(recognizeF2L(afterXX.state).crossSolved).toBe(true);
    expect(recognizeF2L(afterXX.state).solvedCount).toBeGreaterThanOrEqual(2);
    replayAndVerify(base, xxRows);
  });

  it('differentiates all 3 profiles on the SAME Last Layer position (EO-solved ZBLL & non-EO OLLCP)', () => {
    // 1. EO-solved COLL/ZBLL position (Niklas: R U' L' U R' U' L):
    //    - standard -> 2-look OLL -> 2-look PLL
    //    - xcross-zbll -> 1-alg ZBLL (technique === 'zbll')
    //    - xxcross-1lll -> 1-alg 1LLL (oneLook === true, no zbll tag)
    const eoCube = new Cube(3).applyMove('z2').applyMoves(invert("R U' L' U R' U' L".split(' ')));
    expect(detectCFOPStage(eoCube.state)).toBe('oll');

    const stdRows = buildLivePlan({ state: eoCube.toString(), goal: 'pll', full: true, cfopProfile: 'standard', trainer: false });
    const xZbllRows = buildLivePlan({ state: eoCube.toString(), goal: 'pll', full: true, cfopProfile: 'xcross-zbll', trainer: false });
    const xx1lllRows = buildLivePlan({ state: eoCube.toString(), goal: 'pll', full: true, cfopProfile: 'xxcross-1lll', trainer: false });

    expect(matchesCFOPProfile(stdRows, { full: true, cfopProfile: 'standard' })).toBe(true);
    expect(stdRows.some(r => r.oneLook || r.technique === 'oll1' || r.technique === 'zbll')).toBe(false);
    expect(stdRows.every(r => (r.stage !== 'oll' && r.stage !== 'pll') || Boolean(r.pattern))).toBe(true);
    replayAndVerify(eoCube, stdRows);

    expect(matchesCFOPProfile(xZbllRows, { full: true, cfopProfile: 'xcross-zbll' })).toBe(true);
    expect(xZbllRows).toHaveLength(1);
    expect(xZbllRows[0]!.stage).toBe('oll');
    expect(xZbllRows[0]!.technique).toBe('zbll');
    expect(xZbllRows[0]!.oneLook).toBe(true);
    expect(xZbllRows[0]!.llCaseId).toMatch(/^ZBLL /);
    replayAndVerify(eoCube, xZbllRows);

    expect(xx1lllRows).toHaveLength(1);
    expect(xx1lllRows[0]!.stage).toBe('oll');
    expect(xx1lllRows[0]!.oneLook).toBe(true);
    expect(xx1lllRows[0]!.technique).not.toBe('zbll');
    expect(xx1lllRows[0]!.moves.length).toBeLessThanOrEqual(7);
    replayAndVerify(eoCube, xx1lllRows);

    // 2. Non-EO OLL position (OLL 45 alt: F' L' U' L U F -> 1LLL in xxcross-1lll, honest OLL->PLL fallback in xcross-zbll!)
    const noEoCube = new Cube(3).applyMove('z2').applyMoves(invert("F' L' U' L U F".split(' ')));
    const xNoEoRows = buildLivePlan({ state: noEoCube.toString(), goal: 'pll', full: true, cfopProfile: 'xcross-zbll', trainer: false });
    const xxNoEoRows = buildLivePlan({ state: noEoCube.toString(), goal: 'pll', full: true, cfopProfile: 'xxcross-1lll', trainer: false });
    expect(matchesCFOPProfile(xNoEoRows, { full: true, cfopProfile: 'xcross-zbll' })).toBe(true);
    expect(xNoEoRows[0]!.stage).toBe('oll');
    expect(xNoEoRows[0]!.technique).toBe('oll1');
    expect(xNoEoRows[0]!.oneLook).toBeFalsy();
    expect(xNoEoRows[0]!.zbllFallback).toBe('no_eo');
    replayAndVerify(noEoCube, xNoEoRows);
    expect(xxNoEoRows).toHaveLength(1);
    expect(xxNoEoRows[0]!.oneLook).toBe(true);
    replayAndVerify(noEoCube, xxNoEoRows);
  });

  it('honors natural skips and real progress without breaking solved layers in any profile', () => {
    // OLL already solved (natural OLL skip) -> starts directly at PLL; all 3 profiles skip OLL cleanly.
    const pllOnly = new Cube(3).applyMove('z2').applyMoves("R U R' U' R' F R2 U' R' U' R U R' F'");
    expect(detectCFOPStage(pllOnly.state)).toBe('pll');

    for (const cfopProfile of CFOP_PROFILES) {
      const rows = buildLivePlan({ state: pllOnly.toString(), goal: 'pll', full: true, cfopProfile, trainer: false });
      expect(rows.some(r => r.stage === 'cross' || r.stage === 'f2l' || r.stage === 'oll')).toBe(false);
      expect(matchesCFOPProfile(rows, { full: true, cfopProfile })).toBe(true);
      if (cfopProfile === 'standard') {
        expect(rows.every(r => !r.oneLook)).toBe(true);
      } else {
        expect(rows).toHaveLength(1);
        expect(rows[0]!.oneLook).toBe(true);
      }
      replayAndVerify(pllOnly, rows);
    }

    // Two F2L pairs already solved -> standard, xcross-2lll, and xxcross-1lll all preserve solved pairs.
    const twoPairsCube = new Cube(3).applyMove('z2').applyMoves("L' U L U' L' U' L U B U' B' U2");
    const before = recognizeF2L(twoPairsCube.state);
    expect(before.crossSolved).toBe(true);
    expect(before.solvedCount).toBe(2);
    const solvedIds = before.slots.filter(s => s.solved).map(s => s.id);

    for (const cfopProfile of CFOP_PROFILES) {
      const rows = buildLivePlan({ state: twoPairsCube.toString(), goal: 'pll', full: true, cfopProfile, trainer: false });
      expect(matchesCFOPProfile(rows, { full: true, cfopProfile })).toBe(true);
      expect(rows[0]!.stage).toBe('f2l');
      const afterFirst = recognizeF2L(twoPairsCube.clone().applyMoves(rows[0]!.moves).state);
      for (const id of solvedIds) {
        expect(afterFirst.slots.find(s => s.id === id)?.solved).toBe(true);
      }
      replayAndVerify(twoPairsCube, rows);
    }
  });
});

describe('coach-cfop-profiles: isolation across Cách khác, refine, Ngắn hơn, and LiveGuide mode switching', () => {
  it('keeps Cách khác, refine, and pickShorterChoice strictly within the active CFOP profile', () => {
    // Non-EO OLL 45 alt (F' L' U' L U F): 1LLL in xxcross-1lll, honest OLL->PLL fallback in xcross-zbll, 2-look in standard
    const llCube = new Cube(3).applyMove('z2').applyMoves(invert("F' L' U' L U F".split(' ')));
    const state = llCube.toString();

    const stdReq: LiveRequest = { state, goal: 'pll', trainer: false, full: true, cfopProfile: 'standard' };
    const xReq: LiveRequest = { state, goal: 'pll', trainer: false, full: true, cfopProfile: 'xcross-zbll' };
    const xxReq: LiveRequest = { state, goal: 'pll', trainer: false, full: true, cfopProfile: 'xxcross-1lll' };

    const stdPlan = buildLivePlanWithAlts(stdReq);
    const xPlan = buildLivePlanWithAlts(xReq);
    const xxPlan = buildLivePlanWithAlts(xxReq);

    // Cách khác in standard and xcross-zbll must NEVER leak higher-tier or non-ZBLL 1LLL routes
    const stdAlts = buildLiveAlternatives(stdReq, stdPlan.best, 3, stdPlan.pool);
    for (const alt of stdAlts) {
      expect(matchesCFOPProfile(alt, stdReq)).toBe(true);
      replayAndVerify(llCube, alt);
    }
    const xAlts = buildLiveAlternatives(xReq, xPlan.best, 3, xPlan.pool);
    for (const alt of xAlts) {
      expect(matchesCFOPProfile(alt, xReq)).toBe(true);
      expect(alt.some(r => r.stage === 'oll' && r.oneLook && r.technique !== 'zbll')).toBe(false);
      replayAndVerify(llCube, alt);
    }

    // Even if a shorter non-ZBLL 1LLL candidate is passed to refine/pickShorterChoice, profile guards reject it!
    expect(xxPlan.best[0]!.oneLook).toBe(true);
    expect(moveCount(xxPlan.best)).toBeLessThan(moveCount(stdPlan.best));
    expect(moveCount(xxPlan.best)).toBeLessThan(moveCount(xPlan.best));

    expect(pickShorterChoice(state, stdReq, stdPlan.best, [xPlan.best, xxPlan.best])).toBeUndefined();
    expect(pickShorterChoice(state, xReq, xPlan.best, [xxPlan.best])).toBeUndefined();
    expect(pickShorterChoice(state, xxReq, xPlan.best, [xxPlan.best])?.saved).toBeGreaterThan(0);

    // Refined route guard also enforces profile boundaries
    const sameFirstFake: PlanRow[] = [{ ...xxPlan.best[0]!, moves: [stdPlan.best[0]!.moves[0]!, ...xxPlan.best[0]!.moves.slice(1)] }];
    expect(canApplyRefinedRoute(stdPlan.best, [], sameFirstFake, stdReq)).toBe(false);
    expect(pickBestRefinedRoute(xPlan.best, [], [sameFirstFake], xReq)).toBeUndefined();
  });

  it('isolates LiveGuide scope, clears shorterOffer/altRing on rapid profile switch, and ignores stale Worker replies', () => {
    vi.useFakeTimers();
    const { posted, reply } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const llCube = new Cube(3).applyMove('z2').applyMoves(invert("R U' L' U R' U' L".split(' ')));
    const state = llCube.toString();

    const makeReq = (cfopProfile: CFOPProfile): LiveRequest => ({
      state,
      goal: 'pll',
      trainer: false,
      full: true,
      cfopProfile,
    });

    const stdRows = buildLivePlan(makeReq('standard'));
    const xRows = buildLivePlan(makeReq('xcross-zbll'));
    const xxRows = buildLivePlan(makeReq('xxcross-1lll'));

    // Start in xxcross-1lll
    guide.sync(makeReq('xxcross-1lll'), false);
    vi.advanceTimersByTime(1);
    const xxJobId = posted.at(-1)!.id;
    reply({ id: xxJobId, kind: 'plan', rows: xxRows, pool: [xxRows] });
    expect(guide.rows).toHaveLength(1);
    expect(guide.rows[0]!.oneLook).toBe(true);

    // Rapid switch to standard while xcross-zbll is transiently in-flight -> stale xcross reply must be ignored!
    guide.sync(makeReq('xcross-zbll'), false);
    vi.advanceTimersByTime(1);
    const xJobId = posted.at(-1)!.id;
    expect(posted.at(-1)!.request.cfopProfile).toBe('xcross-zbll');

    guide.sync(makeReq('standard'), false);
    vi.advanceTimersByTime(1);
    expect(guide.rows).toEqual([]);
    expect(guide.shorterOffer).toBeUndefined();

    // Late reply from xcross-zbll arrives after switching to standard -> discarded and drains latest standard job!
    reply({ id: xJobId, kind: 'plan', rows: xRows, pool: [xRows] });
    expect(guide.rows).toEqual([]);
    expect(posted.at(-1)!.request.cfopProfile).toBe('standard');
    const stdJobId = posted.at(-1)!.id;

    // Active standard reply arrives cleanly
    reply({ id: stdJobId, kind: 'plan', rows: stdRows, pool: [stdRows] });
    expect(matchesCFOPProfile(guide.rows, makeReq('standard'))).toBe(true);
    expect(guide.rows.some(r => r.oneLook || r.technique === 'oll1')).toBe(false);
  });

  it('preserves strict ZBLL / 1LLL across locked explicitSlot, restoreSlots recovery, prefix, and Cách khác on OLL & PLL', () => {
    // 1. Locked slot (explicitSlot) + focused pool on an F2L position in xcross-zbll and xxcross-1lll
    const f2lCube = new Cube(3)
      .applyMove('z2')
      .applyMoves("R U R' U' F' U F U' L' U L U2 R U2 R' U' R U R'");
    const rec = recognizeF2L(f2lCube.state);
    expect(rec.crossSolved).toBe(true);
    const open = rec.slots.filter(s => !s.solved);
    expect(open.length).toBeGreaterThanOrEqual(2);
    const lockedSlot = open[0]!.id;

    for (const cfopProfile of ['xcross-zbll', 'xxcross-1lll'] as const) {
      const slotReq: LiveRequest = {
        state: f2lCube.toString(),
        goal: 'pll',
        trainer: false,
        full: true,
        cfopProfile,
        slot: lockedSlot,
        explicitSlot: true,
      };
      const built = buildLivePlanWithAlts(slotReq);
      expect(built.best[0]!.stage).toBe('f2l');
      expect(built.best[0]!.goal).toBe(lockedSlot);
      expect(matchesCFOPProfile(built.best, slotReq)).toBe(true);
      replayAndVerify(f2lCube, built.best);
      // Every backup pool route must also keep the active profile (no 2-look LL downgrade!)
      for (const pooled of built.pool) {
        expect(pooled[0]!.stage).toBe('f2l');
        expect(pooled[0]!.goal).toBe(lockedSlot);
        expect(matchesCFOPProfile(pooled, slotReq)).toBe(true);
        replayAndVerify(f2lCube, pooled);
      }

      // 2. Broken completed slot recovery (restoreSlots) must recover the slot first AND finish LL in the active profile!
      const restoreReq: LiveRequest = {
        state: f2lCube.toString(),
        goal: 'pll',
        trainer: false,
        full: true,
        cfopProfile,
        restoreSlots: [lockedSlot],
      };
      const recovered = buildLivePlan(restoreReq);
      expect(recovered[0]!.stage).toBe('f2l');
      expect(recovered[0]!.goal).toBe(lockedSlot);
      expect(recovered[0]!.recovery).toBe(true);
      expect(matchesCFOPProfile(recovered, restoreReq)).toBe(true);
      if (cfopProfile === 'xcross-zbll') {
        expect(recovered.some(r => r.stage === 'oll' && r.oneLook && r.technique !== 'zbll')).toBe(false);
        expect(recovered.filter(r => r.stage === 'oll').every(r => r.technique === 'zbll' || r.technique === 'oll1')).toBe(true);
        expect(recovered.filter(r => r.stage === 'pll').every(r => r.oneLook === true)).toBe(true);
      }
      replayAndVerify(f2lCube, recovered);
    }

    // 3. Mid-sequence prefix keeps exact first row and finishes subsequent LL in strict xcross-zbll
    const prefixCube = new Cube(3).applyMove('z2').applyMoves(invert("R U' L' U R' U' L".split(' ')));
    const prefixReq: LiveRequest = {
      state: prefixCube.toString(),
      goal: 'pll',
      trainer: false,
      full: true,
      cfopProfile: 'xcross-zbll',
      prefix: { stage: 'oll', moves: ['R', 'U', "R'", 'U', 'R', 'U2', "R'"], technique: 'oll1' },
    };
    const withPrefix = buildLivePlan(prefixReq);
    expect(withPrefix[0]!.moves).toEqual(['R', 'U', "R'", 'U', 'R', 'U2', "R'"]);
    expect(withPrefix.some(r => r.stage === 'pll' && r.oneLook)).toBe(true);
    expect(matchesCFOPProfile(withPrefix, prefixReq)).toBe(true);
    replayAndVerify(prefixCube, withPrefix);

    // 4. Cách khác on OLL and PLL in xcross-zbll & xxcross-1lll must NEVER pad with 2-look OLL/PLL!
    const pllCube = new Cube(3).applyMove('z2').applyMoves("R U R' U' R' F R2 U' R' U' R U R' F'");
    for (const cfopProfile of ['xcross-zbll', 'xxcross-1lll'] as const) {
      const pllReq: LiveRequest = { state: pllCube.toString(), goal: 'pll', trainer: false, full: true, cfopProfile };
      const pllBuilt = buildLivePlanWithAlts(pllReq);
      expect(matchesCFOPProfile(pllBuilt.best, pllReq)).toBe(true);
      const pllAlts = buildLiveAlternatives(pllReq, pllBuilt.best, 3, pllBuilt.pool);
      for (const alt of pllAlts) {
        expect(matchesCFOPProfile(alt, pllReq)).toBe(true);
        expect(alt.every(r => r.stage !== 'pll' || r.oneLook === true)).toBe(true);
        replayAndVerify(pllCube, alt);
      }

      const ollReq: LiveRequest = { state: prefixCube.toString(), goal: 'pll', trainer: false, full: true, cfopProfile };
      const ollBuilt = buildLivePlanWithAlts(ollReq);
      const ollAlts = buildLiveAlternatives(ollReq, ollBuilt.best, 3, ollBuilt.pool);
      for (const alt of ollAlts) {
        expect(matchesCFOPProfile(alt, ollReq)).toBe(true);
        expect(alt.every(r => r.stage !== 'oll' || r.oneLook === true || r.technique === 'oll1')).toBe(true);
        expect(alt.every(r => r.stage !== 'pll' || r.oneLook === true)).toBe(true);
        replayAndVerify(prefixCube, alt);
      }
    }

    // 5. matchesCFOPProfile rejects 2-look OLL/PLL downgrade candidates in xcross-zbll and xxcross-1lll
    const twoLookOllRow: PlanRow = { stage: 'oll', pattern: 'corner_sune', moves: ['R', 'U', "R'", 'U', 'R', 'U2', "R'"] };
    const twoLookPllRow: PlanRow = { stage: 'pll', pattern: 'edge_ua', moves: ['R', "U'", 'R', 'U', 'R', 'U', 'R', "U'", "R'", "U'", 'R2'] };
    expect(matchesCFOPProfile([twoLookOllRow], { full: true, cfopProfile: 'xcross-zbll' })).toBe(false);
    expect(matchesCFOPProfile([twoLookPllRow], { full: true, cfopProfile: 'xcross-zbll' })).toBe(false);
    expect(matchesCFOPProfile([twoLookOllRow], { full: true, cfopProfile: 'xxcross-1lll' })).toBe(false);
    expect(matchesCFOPProfile([twoLookPllRow], { full: true, cfopProfile: 'xxcross-1lll' })).toBe(false);
    expect(matchesCFOPProfile([twoLookOllRow, twoLookPllRow], { full: true, cfopProfile: 'standard' })).toBe(true);
  });
});
