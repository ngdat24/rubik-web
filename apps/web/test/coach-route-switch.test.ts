import { crossSolved, Cube, isSolved } from '@rubik/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectCFOPStage } from '../src/coach/cfop-run';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { resolveCoachVisuals } from '../src/coach/guidance-sync';
import { buildLiveAlternatives } from '../src/coach/live-alternatives';
import { LiveGuide } from '../src/coach/live-guide';
import { buildLivePlanWithAlts } from '../src/coach/live-plan';
import {
  advanceKnownRoutes,
  joinFullRunTurns,
  moveCount,
  pickMatchedKnownRoute,
} from '../src/coach/live-route';
import type { KnownRoute, LiveRequest, PlanRow } from '../src/coach/live-route';
import { recognizeOLL } from '../src/coach/oll';
import { ollPreset } from '../src/coach/oll';
import { recognizePLL } from '../src/coach/pll';
import { pllPreset } from '../src/coach/pll';

function verifyGoalReached(cube: Cube, req: LiveRequest): boolean {
  if (req.full || req.goal === 'pll') return isSolved(cube.state, 3);
  if (req.goal === 'cross') {
    const whiteFace = [0, 1, 2, 3, 4, 5].find(f => cube.state[f * 9 + 4] === 0) ?? 0;
    return crossSolved(cube.state, whiteFace);
  }
  if (req.goal === 'f2l') {
    const rec = recognizeF2L(cube.state, 0);
    return rec.crossSolved && rec.f2lSolved;
  }
  const rec = recognizeOLL(cube.state, 0, 2);
  return rec.f2lSolved && rec.ollSolved;
}

describe('coach-route-switch: pure route matching, length guard, shared prefix, half-turn', () => {
  it('enforces length guard so a lucky 1-move prefix never locks into a much longer route', () => {
    const start = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", "F'", 'U', 'F']);
    const afterF = start.clone().applyMove('F');

    const currentRows: PlanRow[] = [{ stage: 'f2l', goal: '0:24', moves: ['R', 'U', "R'", 'U', 'R'] }]; // curLen = 5
    const shortAlt: KnownRoute = {
      rows: [{ stage: 'f2l', goal: '0:24', moves: ['F', "U'", "F'", 'U', "R'"] }], // 5 -> tailLen 4 <= 5 (accept)
      played: [],
    };
    const tooLongAlt: KnownRoute = {
      rows: [{ stage: 'f2l', goal: '0:24', moves: ['F', 'U', 'R', "U'", "R'", "F'", 'U', 'R'] }], // 8 -> tailLen 7 > 5 (reject)
      played: [],
    };

    const advLongOnly = advanceKnownRoutes(start.toString(), [tooLongAlt], 'F', afterF.toString());
    expect(advLongOnly.length).toBe(1);
    expect(pickMatchedKnownRoute(currentRows, advLongOnly)).toBeUndefined();

    const advBoth = advanceKnownRoutes(start.toString(), [tooLongAlt, shortAlt], 'F', afterF.toString());
    const picked = pickMatchedKnownRoute(currentRows, advBoth);
    expect(picked).toBeDefined();
    expect(picked!.rows[0]!.moves).toEqual(["U'", "F'", 'U', "R'"]);
  });

  it('supports shared prefixes, half-turn splitting (U2 -> U + U), and commuting opposite faces', () => {
    const start = new Cube(3).applyMoves(['z2', 'R', 'U2', "R'", 'D', 'L']);
    const current: PlanRow[] = [{ stage: 'cross', moves: ['R', 'U', 'F', "R'"] }];
    const sharedPrefixAlt: KnownRoute = {
      rows: [{ stage: 'cross', moves: ['R', 'U2', 'D', "L'"] }],
      played: [],
    };

    // Move 1: R matches BOTH current and sharedPrefixAlt -> current stays prioritized, alt advances.
    const c1 = start.clone().applyMove('R');
    const adv1 = advanceKnownRoutes(start.toString(), [sharedPrefixAlt], 'R', c1.toString());
    expect(adv1).toHaveLength(1);
    expect(adv1[0]!.played).toEqual(['R']);
    expect(adv1[0]!.rows[0]!.moves).toEqual(['U2', 'D', "L'"]);

    // Move 2: D (commuting opposite of U2) diverges from current (U F R') but matches adv1 via opposite-face commutativity!
    const c2 = c1.clone().applyMove('D');
    const adv2 = advanceKnownRoutes(c1.toString(), adv1, 'D', c2.toString());
    expect(adv2).toHaveLength(1);
    expect(adv2[0]!.rows[0]!.moves).toEqual(['U2', "L'"]);
    expect(adv2[0]!.played).toEqual(['R', 'D']);

    // Move 3: U splits half-turn U2 into U!
    const c3 = c2.clone().applyMove('U');
    const adv3 = advanceKnownRoutes(c2.toString(), adv2, 'U', c3.toString());
    expect(adv3).toHaveLength(1);
    expect(adv3[0]!.rows[0]!.moves).toEqual(['U', "L'"]);
    expect(adv3[0]!.played).toEqual(['R', 'D', 'U']);

    const picked = pickMatchedKnownRoute(current, adv3);
    expect(picked).toBeDefined();
    expect(picked!.rows[0]!.moves).toEqual(['U', "L'"]);
  });
});

describe('coach-route-switch: real Cube pools across all 6 modes & explicitSlot safety', () => {
  it('buildLivePlanWithAlts supplies replay-verified pools across Cross, F2L, F2L-Four, OLL, PLL, and CFOP', () => {
    const cases: { name: string; cube: Cube; req: Omit<LiveRequest, 'state'> }[] = [
      {
        name: 'cross',
        cube: new Cube(3).applyMoves(['R', 'U', "F'", 'D', 'L2', 'B', "U'", 'R']),
        req: { goal: 'cross', trainer: false, full: false },
      },
      {
        name: 'f2l-single',
        cube: new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'U', "L'", "U'", 'L']),
        req: { goal: 'f2l', trainer: false, full: false, fourPairs: false },
      },
      {
        name: 'f2l-four',
        cube: new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'U', "L'", "U'", 'L', 'U2', "R'", "U'", 'R', "U'", 'L', 'U', "L'"]),
        req: { goal: 'f2l', trainer: false, full: false, fourPairs: true },
      },
      {
        name: 'oll',
        cube: new Cube(3).applyMoves(ollPreset('edge_l', 1)),
        req: { goal: 'oll', trainer: false, full: false },
      },
      {
        name: 'pll',
        cube: new Cube(3).applyMoves(pllPreset('edge_ua', 0)),
        req: { goal: 'pll', trainer: false, full: false },
      },
      {
        name: 'cfop',
        cube: new Cube(3).applyMoves(['z2', 'R', 'U', "F'", 'D', 'L2', 'B', "U'", 'R2', 'F', 'L', "D'", 'B2', 'R', "F'", 'U2', 'L', 'D']),
        req: { goal: 'pll', trainer: false, full: true },
      },
    ];

    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      for (const tc of cases) {
        const req: LiveRequest = { state: tc.cube.toString(), ...tc.req };
        const { best, pool } = buildLivePlanWithAlts(req);
        expect(best.length, `${tc.name} best`).toBeGreaterThan(0);
        expect(verifyGoalReached(tc.cube.clone().applyMoves(best.flatMap(r => r.moves)), req), `${tc.name} best valid`).toBe(true);
        expect(pool.length, `${tc.name} pool`).toBeGreaterThanOrEqual(2);
        for (const route of pool) {
          const after = tc.cube.clone().applyMoves(route.flatMap(r => r.moves));
          expect(verifyGoalReached(after, req), `${tc.name} pool route valid`).toBe(true);
        }
      }
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('reaches full f2lSolved in single-pair F2L mode even when >= 2 slots are open (both locked and unlocked)', () => {
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'U', "L'", "U'", 'L']);
    const rec0 = recognizeF2L(cube.state, 0);
    expect(rec0.crossSolved).toBe(true);
    const openSlots = rec0.slots.filter(s => !s.solved);
    const solvedBefore = rec0.slots.filter(s => s.solved).map(s => s.id);
    expect(openSlots.length).toBeGreaterThanOrEqual(2);

    // 1. Unlocked single-pair F2L (`fourPairs: false`, `explicitSlot` unset)
    const unlockedReq: LiveRequest = {
      state: cube.toString(),
      goal: 'f2l',
      trainer: false,
      full: false,
      fourPairs: false,
    };
    const unlocked = buildLivePlanWithAlts(unlockedReq);
    expect(verifyGoalReached(cube.clone().applyMoves(unlocked.best.flatMap(r => r.moves)), unlockedReq)).toBe(true);
    expect(unlocked.pool.length).toBeGreaterThanOrEqual(2);
    for (const route of unlocked.pool) {
      expect(route.length).toBeGreaterThanOrEqual(2); // Must solve all remaining open slots, not stop after 1 pair!
      const afterFirst = recognizeF2L(cube.clone().applyMoves(route[0]!.moves).state, 0);
      expect(afterFirst.crossSolved).toBe(true);
      if (route[0]?.goal) {
        expect(afterFirst.slots.find(s => s.id === route[0]!.goal)?.solved).toBe(true);
      }
      for (const id of solvedBefore) {
        expect(afterFirst.slots.find(s => s.id === id)?.solved).toBe(true);
      }
      expect(verifyGoalReached(cube.clone().applyMoves(route.flatMap(r => r.moves)), unlockedReq)).toBe(true);
    }

    // 2. Locked single-pair F2L (`fourPairs: false`, `slot` + `explicitSlot: true`)
    for (const locked of openSlots) {
      const lockedReq: LiveRequest = {
        state: cube.toString(),
        goal: 'f2l',
        trainer: false,
        full: false,
        fourPairs: false,
        slot: locked.id,
        explicitSlot: true,
      };
      const res = buildLivePlanWithAlts(lockedReq);
      expect(res.best[0]?.stage).toBe('f2l');
      expect(res.best[0]?.goal).toBe(locked.id);
      expect(verifyGoalReached(cube.clone().applyMoves(res.best.flatMap(r => r.moves)), lockedReq)).toBe(true);
      for (const route of res.pool) {
        expect(route[0]?.stage).toBe('f2l');
        expect(route[0]?.goal).toBe(locked.id);
        const afterFirst = recognizeF2L(cube.clone().applyMoves(route[0]!.moves).state, 0);
        expect(afterFirst.crossSolved).toBe(true);
        expect(afterFirst.slots.find(s => s.id === locked.id)?.solved).toBe(true);
        for (const id of solvedBefore) {
          expect(afterFirst.slots.find(s => s.id === id)?.solved).toBe(true);
        }
        expect(verifyGoalReached(cube.clone().applyMoves(route.flatMap(r => r.moves)), lockedReq)).toBe(true);
      }
    }
  });

  it('never switches away from an explicitSlot in buildLivePlanWithAlts pool and completes full f2lSolved', () => {
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'U', "L'", "U'", 'L', 'U2', "R'", "U'", 'R']);
    const rec = recognizeF2L(cube.state, 0);
    const openSlots = rec.slots.filter(s => !s.solved);
    const solvedBefore = rec.slots.filter(s => s.solved).map(s => s.id);
    expect(openSlots.length).toBeGreaterThanOrEqual(2);

    for (const locked of openSlots) {
      const req: LiveRequest = {
        state: cube.toString(),
        goal: 'f2l',
        trainer: false,
        full: false,
        fourPairs: true,
        slot: locked.id,
        explicitSlot: true,
      };
      const { best, pool } = buildLivePlanWithAlts(req);
      expect(best[0]?.stage).toBe('f2l');
      expect(best[0]?.goal).toBe(locked.id);
      expect(verifyGoalReached(cube.clone().applyMoves(best.flatMap(r => r.moves)), req)).toBe(true);
      for (const route of pool) {
        expect(route[0]?.stage).toBe('f2l');
        expect(route[0]?.goal).toBe(locked.id);
        const afterFirst = cube.clone().applyMoves(route[0]!.moves);
        const afterRec = recognizeF2L(afterFirst.state, 0);
        expect(afterRec.crossSolved).toBe(true);
        expect(afterRec.slots.find(s => s.id === locked.id)?.solved).toBe(true);
        for (const id of solvedBefore) {
          expect(afterRec.slots.find(s => s.id === id)?.solved).toBe(true);
        }
        expect(verifyGoalReached(cube.clone().applyMoves(route.flatMap(r => r.moves)), req)).toBe(true);
      }
    }
  });

  it('preserves valid best route cleanly when no backup pool candidates apply (e.g. 1-move AUF or Cross)', () => {
    const aufCube = new Cube(3).applyMoves(['z2', 'U']);
    const aufReq: LiveRequest = { state: aufCube.toString(), goal: 'pll', trainer: false, full: false };
    const aufRes = buildLivePlanWithAlts(aufReq);
    expect(aufRes.best.length).toBeGreaterThan(0);
    expect(verifyGoalReached(aufCube.clone().applyMoves(aufRes.best.flatMap(r => r.moves)), aufReq)).toBe(true);
    expect(aufRes.pool).toEqual([]);

    const oneMoveCross = new Cube(3).applyMoves(['R']);
    const crossReq: LiveRequest = { state: oneMoveCross.toString(), goal: 'cross', trainer: false, full: false };
    const crossRes = buildLivePlanWithAlts(crossReq);
    expect(crossRes.best.length).toBeGreaterThan(0);
    expect(verifyGoalReached(oneMoveCross.clone().applyMoves(crossRes.best.flatMap(r => r.moves)), crossReq)).toBe(true);
  });
});

describe('coach-route-switch: LiveGuide real-time switching, undo, reset, explicitSlot, Try Solo & stale worker', () => {
  const realWorker = globalThis.Worker;
  const realWindow = (globalThis as { window?: unknown }).window;

  interface PostedMsg {
    id: number;
    kind?: 'plan' | 'alternatives';
    request: LiveRequest;
    currentRows?: PlanRow[];
  }

  function installMockWorker() {
    const posted: PostedMsg[] = [];
    let workerRef: { onmessage: ((ev: { data: unknown }) => void) | null } | undefined;
    globalThis.Worker = class {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      onerror: (() => void) | null = null;
      onmessageerror: (() => void) | null = null;
      constructor() { workerRef = this; }
      postMessage(msg: PostedMsg) { posted.push(msg); }
      terminate() {}
    } as unknown as typeof Worker;
    (globalThis as { window?: unknown }).window = globalThis;
    return {
      posted,
      reply(msg: unknown) { workerRef?.onmessage?.({ data: msg }); },
    };
  }

  afterEach(() => {
    vi.useRealTimers();
    globalThis.Worker = realWorker;
    if (realWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = realWindow;
    }
  });

  it('switches immediately from worker pool without clicking Cách khác, handles rapid steps and Undo, and solves on real Cube', () => {
    vi.useFakeTimers();
    const { posted, reply } = installMockWorker();
    const guide = new LiveGuide(() => {});

    // Use a real PLL Ua position where 1-look RU-gen & MU-gen or 2-look routes are in the worker pool.
    const startCube = new Cube(3).applyMoves(pllPreset('edge_ua', 0));
    const req: LiveRequest = { state: startCube.toString(), goal: 'pll', trainer: false, full: false };
    const built = buildLivePlanWithAlts(req);
    const bestMoves = built.best.flatMap(r => r.moves);
    const altRoute = built.pool.find(r =>
      r[0]!.moves[0] !== bestMoves[0]
      && moveCount(r) <= moveCount(built.best) + 2,
    );
    expect(altRoute).toBeDefined();

    guide.sync(req, false);
    vi.advanceTimersByTime(1);
    expect(posted).toHaveLength(1);
    reply({ id: posted[0]!.id, kind: 'plan', rows: built.best, pool: built.pool });
    expect(guide.rows.flatMap(r => r.moves)).toEqual(bestMoves);

    // Learner plays the first 3 moves of `altRoute` rapidly WITHOUT clicking Cách khác -> 0 extra Worker jobs!
    const altMoves = altRoute!.flatMap(r => r.moves);
    let curCube = startCube.clone();
    for (let i = 0; i < Math.min(3, altMoves.length - 1); i++) {
      const m = altMoves[i]!;
      curCube = curCube.clone().applyMove(m);
      guide.advance(m, curCube.toString());
      guide.sync({ ...req, state: curCube.toString() }, false);
      vi.advanceTimersByTime(30);
    }
    expect(posted).toHaveLength(1); // Zero worker replans!
    expect(guide.rows[0]?.recovery).toBeFalsy();
    // Completing the remaining guided moves solves the real Cube!
    const remaining = guide.rows.flatMap(r => r.moves);
    expect(curCube.clone().applyMoves(remaining).isSolved()).toBe(true);

    // Undo step-by-step back to startCube restores original best route AND keeps backup pool alive!
    for (let i = Math.min(3, altMoves.length - 1) - 1; i >= 0; i--) {
      curCube = startCube.clone().applyMoves(altMoves.slice(0, i));
      guide.undo(curCube.toString());
    }
    expect(guide.rows.flatMap(r => r.moves)).toEqual(bestMoves);

    // Now diverging into altRoute again after Undo still switches immediately with 0 Worker calls!
    const c1 = startCube.clone().applyMove(altMoves[0]!);
    guide.advance(altMoves[0]!, c1.toString());
    guide.sync({ ...req, state: c1.toString() }, false);
    vi.advanceTimersByTime(30);
    expect(posted).toHaveLength(1);
    expect(c1.clone().applyMoves(guide.rows.flatMap(r => r.moves)).isSolved()).toBe(true);

    guide.dispose();
  });

  it('switches immediately to another verified route in altRing (including returning to original 1/N)', () => {
    vi.useFakeTimers();
    const { posted, reply } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const startCube = new Cube(3).applyMoves(['z2', 'R', 'U', "F'", 'D', 'L2', 'B', "U'", 'R2', 'F', 'L', "D'", 'B2']);
    const req: LiveRequest = { state: startCube.toString(), goal: 'pll', trainer: false, full: true };
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    let built: ReturnType<typeof buildLivePlanWithAlts>;
    let origDisplayed: PlanRow[];
    let alts: PlanRow[][];
    try {
      built = buildLivePlanWithAlts(req);
      origDisplayed = joinFullRunTurns(built.best);
      alts = buildLiveAlternatives(req, origDisplayed, 3, built.pool);
    } finally {
      nowSpy.mockRestore();
    }
    expect(alts.length).toBeGreaterThanOrEqual(1);

    guide.sync(req, false);
    vi.advanceTimersByTime(1);
    reply({ id: posted[0]!.id, kind: 'plan', rows: built.best, pool: built.pool });

    // User clicks Cách khác -> now displaying alt 2/N.
    guide.cycleAlternative(req);
    expect(posted).toHaveLength(2);
    reply({ id: posted[1]!.id, kind: 'alternatives', alternatives: alts });
    expect(guide.altPosition).toBe(1);
    expect(guide.rows[0]!.moves.join(' ')).not.toBe(origDisplayed[0]!.moves.join(' '));

    // User plays along original 1/N until it diverges from alt 2/N (even across a shared prefix)
    // -> must switch seamlessly back to original 1/N with 0 extra Worker plan jobs!
    const origMoves = origDisplayed.flatMap(r => r.moves);
    const altMoves = guide.rows.flatMap(r => r.moves);
    let divergeAt = 0;
    while (divergeAt < origMoves.length && origMoves[divergeAt] === altMoves[divergeAt]) divergeAt++;
    expect(divergeAt).toBeLessThan(origMoves.length);

    let cur = startCube.clone();
    for (let i = 0; i <= divergeAt; i++) {
      const m = origMoves[i]!;
      cur = cur.clone().applyMove(m);
      guide.advance(m, cur.toString());
      guide.sync({ ...req, state: cur.toString() }, false);
      vi.advanceTimersByTime(30);
    }

    expect(posted).toHaveLength(2); // No extra worker plan job!
    expect(cur.clone().applyMoves(guide.rows.flatMap(r => r.moves)).isSolved()).toBe(true);
    guide.dispose();
  });

  it('prioritizes selected route on shared prefix, then switches cleanly at the branch point', () => {
    vi.useFakeTimers();
    const { posted, reply } = installMockWorker();
    const guide = new LiveGuide(() => {});

    // Synthetic verified routes from the same real Cube state with a shared first move R and branch at move 2.
    const startCube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'"]);
    const afterR = startCube.clone().applyMove('R');
    const routeA: PlanRow[] = [{ stage: 'f2l', goal: '0:24', moves: ['R', "U'", "R'"] }];
    // Construct routeB sharing 'R' then branching to 'U2' (same length 3)
    const start2 = new Cube(3).applyMoves(['z2', "L'", 'U2', 'R', 'U2', 'L']);
    const req: LiveRequest = { state: start2.toString(), goal: 'f2l', trainer: false, full: false, fourPairs: true };
    const rA: PlanRow[] = [{ stage: 'f2l', goal: '0:24', moves: ['R', 'U', "R'", 'L'] }];
    const rB: PlanRow[] = [{ stage: 'f2l', goal: '0:24', moves: ['R', 'U2', "R'", 'L'] }];

    guide.sync(req, false);
    vi.advanceTimersByTime(1);
    reply({ id: posted[0]!.id, kind: 'plan', rows: rA, pool: [rA, rB] });

    // Step 1: R matches both rA and rB -> must stay on rA (prioritize current route)!
    const s1 = start2.clone().applyMove('R');
    guide.advance('R', s1.toString());
    guide.sync({ ...req, state: s1.toString() }, false);
    vi.advanceTimersByTime(30);
    expect(guide.rows[0]!.moves).toEqual(['U', "R'", 'L']);
    expect(guide.queue[0]!.moves).toEqual(['R', 'U', "R'", 'L']);
    expect(posted).toHaveLength(1);

    // Step 2: U2 diverges from rA ('U') and matches rB ('U2') -> instant switch to rB with played = ['R', 'U2']!
    const s2 = s1.clone().applyMove('U2');
    guide.advance('U2', s2.toString());
    guide.sync({ ...req, state: s2.toString() }, false);
    vi.advanceTimersByTime(30);
    expect(posted).toHaveLength(1);
    expect(guide.rows[0]!.moves).toEqual(["R'", 'L']);
    expect(guide.queue[0]!.moves).toEqual(['R', 'U2', "R'", 'L']);

    void afterR;
    void routeA;
    guide.dispose();
  });

  it('rejects pool entries for other slots when explicitSlot is locked, clears pool on goal switch/reset, ignores stale worker, and keeps Try Solo sealed', () => {
    vi.useFakeTimers();
    const { posted, reply } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'U', "L'", "U'", 'L']);
    const rec = recognizeF2L(cube.state, 0);
    const [slotA, slotB] = rec.slots.filter(s => !s.solved);
    expect(slotA && slotB).toBeTruthy();

    const lockedReq: LiveRequest = {
      state: cube.toString(),
      goal: 'f2l',
      trainer: false,
      full: false,
      fourPairs: true,
      slot: slotA!.id,
      explicitSlot: true,
    };
    const rowA: PlanRow[] = [{ stage: 'f2l', goal: slotA!.id, moves: ['R', "U'", "R'"] }];
    const rowOtherSlot: PlanRow[] = [{ stage: 'f2l', goal: slotB!.id, moves: ["L'", 'U', 'L'] }];

    guide.sync(lockedReq, false);
    vi.advanceTimersByTime(1);
    // Even if a malicious/buggy pool contained another slot, storeKnownPool MUST filter it out!
    reply({ id: posted[0]!.id, kind: 'plan', rows: rowA, pool: [rowA, rowOtherSlot] });

    // Playing first move of rowOtherSlot must NOT switch to slotB — it must dispatch a worker replan!
    const afterOther = cube.clone().applyMove("L'");
    guide.advance("L'", afterOther.toString());
    guide.sync({ ...lockedReq, state: afterOther.toString() }, false);
    vi.advanceTimersByTime(30);
    expect(posted).toHaveLength(2);

    // Stale worker reply from job 0 must be ignored and never overwrite current state/rows!
    reply({ id: posted[0]!.id, kind: 'plan', rows: rowA, pool: [rowA] });
    expect(guide.rows).toEqual([]);

    // Switching goal queues a fresh job while worker is busy; when the stale job 1 finishes,
    // its stale reply is ignored and the queued goal-switch job is dispatched cleanly.
    const crossReq: LiveRequest = { state: afterOther.toString(), goal: 'cross', trainer: false, full: false };
    guide.sync(crossReq, false);
    vi.advanceTimersByTime(30);
    expect(posted).toHaveLength(2); // Single-flight keeps job 2 pending while job 1 is in flight.
    reply({ id: posted[1]!.id, kind: 'plan', rows: rowA, pool: [rowA] }); // Stale job 1 finishes & is ignored!
    expect(guide.rows).toEqual([]);
    expect(posted).toHaveLength(3); // Queued crossReq now dispatches!

    // Try Solo (level 0) stays 100% sealed even when LiveGuide holds a switched route.
    reply({ id: posted[2]!.id, kind: 'plan', rows: [{ stage: 'cross', moves: ['R', 'U'] }], pool: [] });
    const vis = resolveCoachVisuals({
      lessonKind: 'cross',
      fullRun: false,
      llTrainer: false,
      assistance: 0,
      showPlan: false,
      finished: false,
      demoRunning: false,
      cubeState: afterOther.state,
      guideRows: guide.rows,
      targetCenter: 0,
      frontCenter: 2,
    });
    expect(vis.arrowMove).toBeUndefined();
    expect(vis.highlight).toBeUndefined();
    expect(vis.target).toBeUndefined();

    // Reset clears everything.
    guide.reset(true);
    expect(guide.rows).toEqual([]);
    guide.dispose();
  });

  it('falls back to worker replan cleanly when learner plays an unknown move not in any known route', () => {
    vi.useFakeTimers();
    const { posted, reply } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "F'", 'D', 'L2', 'B']);
    const req: LiveRequest = { state: cube.toString(), goal: 'pll', trainer: false, full: true };
    const built = buildLivePlanWithAlts(req);

    guide.sync(req, false);
    vi.advanceTimersByTime(1);
    reply({ id: posted[0]!.id, kind: 'plan', rows: built.best, pool: built.pool });

    // Pick a move that is NOT the first move of best or any pool route (e.g. a slice move M).
    const afterUnknown = cube.clone().applyMove('M');
    expect(detectCFOPStage(afterUnknown.state)).toBeTruthy();
    guide.advance('M', afterUnknown.toString());
    guide.sync({ ...req, state: afterUnknown.toString() }, false);
    vi.advanceTimersByTime(30);
    expect(posted).toHaveLength(2);
    guide.dispose();
  });
});
