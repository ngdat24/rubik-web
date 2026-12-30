import { Cube, isSolved } from '@rubik/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { LiveGuide } from '../src/coach/live-guide';
import { buildLivePlanWithAlts } from '../src/coach/live-plan';
import {
  canApplyRefinedRoute,
  joinFullRunTurns,
  moveCount,
  pickBestRefinedRoute,
} from '../src/coach/live-route';
import type { LiveRequest, PlanRow } from '../src/coach/live-route';

describe('coach-route-quality: canApplyRefinedRoute & pickBestRefinedRoute guards', () => {
  it('accepts strictly shorter same-next-move route and picks shortest among [best, ...pool]', () => {
    const current: PlanRow[] = [
      { stage: 'cross', moves: ["L'", 'F', 'R', "U'", 'L2', 'B', 'D'] },
      { stage: 'f2l', goal: '0:24', moves: ['R', 'U', "R'", 'U', 'F', "U'", "F'"] },
    ]; // len = 14

    const diffNextShorter: PlanRow[] = [
      { stage: 'cross', moves: ['R', 'D2', 'F', 'B'] },
      { stage: 'f2l', goal: '0:24', moves: ['U', 'R', "U'", "R'"] },
    ]; // len = 8, different next move ('R' !== "L'") -> MUST REJECT

    const sameNextShorterA: PlanRow[] = [
      { stage: 'cross', moves: ["L'", 'D2', 'F', "L'", 'R'] },
      { stage: 'f2l', goal: '0:24', moves: ['R', 'U', "R'", 'U', 'R', "U'", "R'"] },
    ]; // len = 12, same next "L'"

    const sameNextShorterB: PlanRow[] = [
      { stage: 'cross', moves: ["L'", 'D2', 'F', 'B'] },
      { stage: 'f2l', goal: '0:24', moves: ['R', 'U', "R'", 'U', 'R', "U'", "R'"] },
    ]; // len = 11, same next "L'" (shortest valid!)

    const sameLen: PlanRow[] = [
      { stage: 'cross', moves: ["L'", 'F', 'R', "U'", 'L2', 'B', 'D'] },
      { stage: 'f2l', goal: '0:24', moves: ['R', 'U', "R'", 'U', 'F', "U'", "F'"] },
    ]; // len = 14 (not strictly shorter)

    expect(canApplyRefinedRoute(current, ["R'"], diffNextShorter)).toBe(false);
    expect(canApplyRefinedRoute(current, ["R'"], sameLen)).toBe(false);
    expect(canApplyRefinedRoute(current, ["R'"], [{ stage: 'cross', recovery: true, moves: ["L'"] }])).toBe(false);
    expect(canApplyRefinedRoute(current, ["R'"], sameNextShorterB)).toBe(true);

    const chosen = pickBestRefinedRoute(current, ["R'"], [diffNextShorter, sameNextShorterA, sameNextShorterB, sameLen]);
    expect(chosen).toBe(sameNextShorterB);
  });

  it('never hijacks mid-row stage, locked F2L slot goal, or mid-OLL/PLL algorithms', () => {
    const midF2L: PlanRow[] = [
      { stage: 'f2l', goal: '0:24', moves: ['U', "R'", 'U', 'R'] },
      { stage: 'f2l', goal: '0:12', moves: ['L', "U'", "L'", 'U', 'L', "U'", "L'"] },
    ];
    const otherSlot: PlanRow[] = [
      { stage: 'f2l', goal: '0:12', moves: ['U', "L'", 'U', 'L'] },
    ];
    const sameSlotShorter: PlanRow[] = [
      { stage: 'f2l', goal: '0:24', moves: ['U', "R'"] },
      { stage: 'f2l', goal: '0:12', moves: ['L', "U'", "L'"] },
    ];
    // While played.length > 0, switching slot goal is forbidden; shortening tail of same slot is allowed.
    expect(canApplyRefinedRoute(midF2L, ['R'], otherSlot)).toBe(false);
    expect(canApplyRefinedRoute(midF2L, ['R'], sameSlotShorter)).toBe(true);

    // Never replace mid-OLL or mid-PLL when played.length > 0
    const midOLL: PlanRow[] = [{ stage: 'oll', moves: ['U', "R'", 'U', 'R', 'U2', "R'"] }];
    const shorterOLL: PlanRow[] = [{ stage: 'oll', moves: ['U', "R'", 'U'] }];
    expect(canApplyRefinedRoute(midOLL, ['R'], shorterOLL)).toBe(false);
  });
});

describe('coach-route-quality: joined-move initial & pool validity on real Cubes', () => {
  it('produces valid joined-ranked CFOP and F2L4 plans with up to 8 diverse pool routes', () => {
    const cfopCube = new Cube(3).applyMoves(['z2', 'R', 'U', "F'", 'D', 'L2', 'B', "U'", 'R2', 'F', 'L', "D'", 'B2', 'R', "F'", 'U2', 'L', 'D']);
    const cfopReq: LiveRequest = { state: cfopCube.toString(), goal: 'pll', trainer: false, full: true };

    const f2lCube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'U', "L'", "U'", 'L', 'U2', "R'", "U'", 'R', "U'", 'L', 'U', "L'"]);
    const f2lReq: LiveRequest = { state: f2lCube.toString(), goal: 'f2l', trainer: false, full: false, fourPairs: true };

    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      const cfop = buildLivePlanWithAlts(cfopReq);
      const cfopDisp = joinFullRunTurns(cfop.best);
      expect(isSolved(cfopCube.clone().applyMoves(cfopDisp.flatMap(r => r.moves)).state, 3)).toBe(true);
      expect(cfop.pool.length).toBeGreaterThanOrEqual(2);
      expect(cfop.pool.length).toBeLessThanOrEqual(8);
      for (const route of cfop.pool) {
        const joined = joinFullRunTurns(route);
        expect(isSolved(cfopCube.clone().applyMoves(joined.flatMap(r => r.moves)).state, 3)).toBe(true);
      }

      const f2l = buildLivePlanWithAlts(f2lReq);
      expect(recognizeF2L(f2lCube.clone().applyMoves(f2l.best.flatMap(r => r.moves)).state, 0).f2lSolved).toBe(true);
      for (const route of f2l.pool) {
        expect(recognizeF2L(f2lCube.clone().applyMoves(route.flatMap(r => r.moves)).state, 0).f2lSolved).toBe(true);
      }
    } finally {
      nowSpy.mockRestore();
    }
  });
});

describe('coach-route-quality: LiveGuide safe background refinement on real Cubes', () => {
  const realWorker = globalThis.Worker;
  const realWindow = (globalThis as { window?: unknown }).window;

  interface PostedMsg {
    id: number;
    kind?: 'plan' | 'refine' | 'alternatives';
    request: LiveRequest;
  }

  function installMockWorker() {
    const posted: PostedMsg[] = [];
    const instances: {
      onmessage: ((ev: { data: unknown }) => void) | null;
      onerror: (() => void) | null;
      terminated: boolean;
    }[] = [];
    globalThis.Worker = class {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      onerror: (() => void) | null = null;
      onmessageerror: (() => void) | null = null;
      terminated = false;
      constructor() { instances.push(this); }
      postMessage(msg: PostedMsg) { posted.push(msg); }
      terminate() { this.terminated = true; }
    } as unknown as typeof Worker;
    (globalThis as { window?: unknown }).window = globalThis;
    return {
      posted,
      instances,
      reply(msg: unknown, idx = instances.length - 1) { instances[idx]?.onmessage?.({ data: msg }); },
      error(idx = instances.length - 1) { instances[idx]?.onerror?.(); },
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

  it('silently shortens tail after unprompted pool switch without changing upcoming move, and cancels on rapid typing', () => {
    vi.useFakeTimers();
    const { posted, reply } = installMockWorker();
    let changes = 0;
    const guide = new LiveGuide(() => { changes++; });

    // Real F2L4 position with two valid routes: best and backup alt starting with a different turn.
    const startCube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'U', "L'", "U'", 'L', 'U2', "R'", "U'", 'R', "U'", 'L', 'U', "L'"]);
    const req: LiveRequest = { state: startCube.toString(), goal: 'f2l', trainer: false, full: false, fourPairs: true };

    const bestRoute: PlanRow[] = [
      { stage: 'f2l', goal: '0:24', moves: ['L', "U'", "L'", 'U', 'R', "U'", "R'"] },
      { stage: 'f2l', goal: '0:12', moves: ["R'", 'U', 'R', 'U2', 'L', "U'", "L'"] },
    ]; // len = 14
    const backupRoute: PlanRow[] = [
      { stage: 'f2l', goal: '0:12', moves: ["L'", 'U', 'L', 'U2', 'R', 'U', "R'"] },
      { stage: 'f2l', goal: '0:24', moves: ['U', "R'", "U'", 'R', 'U', 'F', "U'", "F'"] },
    ]; // len = 15 (after L', tailLen = 14 <= curLen 14 -> accepted!)
    // Refined route from afterL': same stage/goal, SAME next move 'U', shorter tail (len = 11 < 14)!
    const refinedShorter: PlanRow[] = [
      { stage: 'f2l', goal: '0:12', moves: ['U', 'L', 'U2', 'R', 'U', "R'"] },
      { stage: 'f2l', goal: '0:24', moves: ['U', "R'", "U'", 'R', 'U'] },
    ]; // len = 11

    guide.sync(req, false);
    vi.advanceTimersByTime(1);
    expect(posted).toHaveLength(1);
    reply({ id: posted[0]!.id, kind: 'plan', rows: bestRoute, pool: [bestRoute, backupRoute] });

    // Learner diverges to backupRoute's first move L' -> instant 0 ms switch!
    const afterL = startCube.clone().applyMove("L'");
    guide.advance("L'", afterL.toString());
    guide.sync({ ...req, state: afterL.toString() }, false);
    expect(guide.rows[0]!.moves[0]).toBe('U');
    expect(moveCount(guide.rows)).toBe(14);
    expect(posted).toHaveLength(1); // Not yet dispatched (< 50ms debounce)

    // After 50ms pause, background refine fires once.
    vi.advanceTimersByTime(55);
    expect(posted).toHaveLength(2);
    expect(posted[1]!.kind).toBe('refine');

    const changesBefore = changes;
    reply({ id: posted[1]!.id, kind: 'refine', rows: refinedShorter, pool: [refinedShorter] });
    // Upcoming move 'U' and played ["L'"] stay untouched, while tail shrinks 14 -> 11!
    expect(guide.rows[0]!.moves[0]).toBe('U');
    expect(guide.queue[0]!.moves[0]).toBe("L'");
    expect(moveCount(guide.rows)).toBe(11);
    expect(changes).toBeGreaterThan(changesBefore);

    // Undo back to start, diverge again, then rapidly play the 2nd move within 20ms -> 0 refine jobs sent!
    guide.undo(startCube.toString());
    const afterL2 = startCube.clone().applyMove("L'");
    guide.advance("L'", afterL2.toString());
    guide.sync({ ...req, state: afterL2.toString() }, false);
    vi.advanceTimersByTime(20);
    const afterLU = afterL2.clone().applyMove('U');
    guide.advance('U', afterLU.toString());
    guide.sync({ ...req, state: afterLU.toString() }, false);
    vi.advanceTimersByTime(100);
    expect(posted).toHaveLength(2); // Rapid typing cancelled the refine timer at zero Worker cost!

    guide.dispose();
  });

  it('never jolts upcoming move when refined route starts differently, caches it in knownRoutes, and respects Cách khác, Undo, explicitSlot & errors', () => {
    vi.useFakeTimers();
    const { posted, reply, error } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const startCube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'U', "L'", "U'", 'L']);
    const req: LiveRequest = { state: startCube.toString(), goal: 'f2l', trainer: false, full: false, fourPairs: true };

    const bestRoute: PlanRow[] = [{ stage: 'f2l', goal: '0:24', moves: ['R', 'U', "R'", 'U', 'L', "U'", "L'"] }]; // len 7
    const backupRoute: PlanRow[] = [{ stage: 'f2l', goal: '0:12', moves: ['U', "L'", 'U', 'L', 'R', 'U', "R'", 'U'] }]; // len 8 -> tail 7 <= 7
    const diffNextShorter: PlanRow[] = [{ stage: 'f2l', goal: '0:24', moves: ['F', "U'", "F'", 'L', "U'", "L'"] }]; // len 6, starts with 'F' !== "L'"!

    guide.sync(req, false);
    vi.advanceTimersByTime(1);
    reply({ id: posted[0]!.id, kind: 'plan', rows: bestRoute, pool: [bestRoute, backupRoute] });

    const afterU = startCube.clone().applyMove('U');
    guide.advance('U', afterU.toString());
    guide.sync({ ...req, state: afterU.toString() }, false);
    vi.advanceTimersByTime(55);
    expect(posted).toHaveLength(2);
    expect(posted[1]!.kind).toBe('refine');

    // Reply starts with 'F' !== "L'" -> must NOT change guide.rows[0].moves[0], but caches diffNextShorter in knownRoutes!
    reply({ id: posted[1]!.id, kind: 'refine', rows: diffNextShorter, pool: [diffNextShorter] });
    expect(guide.rows[0]!.moves[0]).toBe("L'");

    // If learner now naturally plays 'F', Coach catches the cached 6-move route immediately with 0 Worker jobs!
    const afterUF = afterU.clone().applyMove('F');
    guide.advance('F', afterUF.toString());
    guide.sync({ ...req, state: afterUF.toString() }, false);
    expect(guide.rows[0]!.moves).toEqual(["U'", "F'", 'L', "U'", "L'"]);
    expect(posted).toHaveLength(2); // Instant switch!

    // Worker error during refine must stay silent (never flip guide.failed = true or lose displayed route).
    vi.advanceTimersByTime(55);
    expect(posted).toHaveLength(3);
    expect(posted[2]!.kind).toBe('refine');
    error();
    expect(guide.failed).toBe(false);
    expect(guide.rows[0]!.moves).toEqual(["U'", "F'", 'L', "U'", "L'"]);

    // Undo back to startCube (played = []), then open Cách khác -> alternatives runs cleanly and no refine interferes!
    guide.undo(afterU.toString());
    guide.undo(startCube.toString());
    guide.cycleAlternative(req);
    vi.advanceTimersByTime(100);
    expect(posted.at(-1)!.kind).toBe('alternatives');

    // Locked explicitSlot must never dispatch refine after switching within same-slot pool.
    const lockedReq: LiveRequest = { ...req, slot: '0:24', explicitSlot: true };
    const slotA: PlanRow[] = [{ stage: 'f2l', goal: '0:24', moves: ['R', 'U', "R'", 'U'] }];
    const slotB: PlanRow[] = [{ stage: 'f2l', goal: '0:24', moves: ['U', 'R', "U'", "R'"] }];
    guide.reset(true);
    guide.sync(lockedReq, false);
    vi.advanceTimersByTime(1);
    const countAfterLockedPlan = posted.length;
    reply({ id: posted.at(-1)!.id, kind: 'plan', rows: slotA, pool: [slotA, slotB] });
    const afterU2 = startCube.clone().applyMove('U');
    guide.advance('U', afterU2.toString());
    guide.sync({ ...lockedReq, state: afterU2.toString() }, false);
    vi.advanceTimersByTime(100);
    expect(posted).toHaveLength(countAfterLockedPlan); // Zero refine jobs when explicitSlot is locked!

    guide.dispose();
  });

  it('preempts an in-flight slow refine immediately on new foreground plan or Cách khác, ignores late stale reply/error, and skips refine when restoreSlots is active', () => {
    vi.useFakeTimers();
    const { posted, instances, reply, error } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const startCube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'U', "L'", "U'", 'L']);
    const req: LiveRequest = { state: startCube.toString(), goal: 'f2l', trainer: false, full: false, fourPairs: true };
    const bestRoute: PlanRow[] = [{ stage: 'f2l', goal: '0:24', moves: ['R', 'U', "R'", 'U', 'L', "U'", "L'"] }];
    const backupRoute: PlanRow[] = [{ stage: 'f2l', goal: '0:12', moves: ['U', "L'", 'U', 'L', 'R', 'U', "R'", 'U'] }];

    guide.sync(req, false);
    vi.advanceTimersByTime(1);
    reply({ id: posted[0]!.id, kind: 'plan', rows: bestRoute, pool: [bestRoute, backupRoute] });

    // 1. Trigger unprompted pool switch and let background refine start (without replying yet!).
    const afterU = startCube.clone().applyMove('U');
    guide.advance('U', afterU.toString());
    guide.sync({ ...req, state: afterU.toString() }, false);
    vi.advanceTimersByTime(55);
    expect(posted).toHaveLength(2);
    expect(posted[1]!.kind).toBe('refine');
    const slowRefineWorkerIdx = instances.length - 1;
    const slowRefineWorker = instances[slowRefineWorkerIdx]!;
    const savedOnMessage = slowRefineWorker.onmessage;
    const savedOnError = slowRefineWorker.onerror;
    expect(slowRefineWorker.terminated).toBe(false);

    // 2. While slow refine is still in flight, learner plays an unknown move needing a real foreground plan!
    const afterDetour = afterU.clone().applyMove('B');
    guide.advance('B', afterDetour.toString());
    guide.sync({ ...req, state: afterDetour.toString() }, false);
    vi.advanceTimersByTime(25);

    // Refine worker MUST be preempted and the new foreground plan dispatched immediately (never queued behind refine!).
    expect(slowRefineWorker.terminated).toBe(true);
    expect(posted).toHaveLength(3);
    expect(posted[2]!.kind).toBe('plan');
    expect(posted[2]!.request.state).toBe(afterDetour.toString());

    // Even if the old preempted worker delivers a late message or late error, it must have zero effect.
    const freshPlan: PlanRow[] = [{ stage: 'f2l', goal: '0:24', moves: ["B'", 'R', 'U', "R'"] }];
    reply({ id: posted[2]!.id, kind: 'plan', rows: freshPlan, pool: [] });
    savedOnMessage?.({ data: { id: posted[1]!.id, kind: 'refine', rows: bestRoute, pool: [] } });
    savedOnError?.();
    expect(guide.failed).toBe(false);
    expect(guide.rows).toEqual(freshPlan);

    // 3. Also preempt in-flight refine immediately when learner clicks Cách khác (played = [] after crossing a 1-move row).
    const oneMoveBest: PlanRow[] = [
      { stage: 'cross', moves: ['R', 'F'] },
      { stage: 'f2l', goal: '0:24', moves: ['U', 'R', "U'", "R'"] },
    ];
    const oneMoveBackup: PlanRow[] = [
      { stage: 'cross', moves: ['U'] },
      { stage: 'f2l', goal: '0:24', moves: ['R', 'U', "R'", 'U', 'L'] },
    ];
    guide.reset(true);
    guide.sync(req, false);
    vi.advanceTimersByTime(1);
    reply({ id: posted.at(-1)!.id, kind: 'plan', rows: oneMoveBest, pool: [oneMoveBest, oneMoveBackup] });
    guide.advance('U', afterU.toString()); // Crosses row 0 -> played = [] so Cách khác is allowed!
    guide.sync({ ...req, state: afterU.toString() }, false);
    vi.advanceTimersByTime(55);
    expect(posted.at(-1)!.kind).toBe('refine');
    const refineWorker2 = instances.at(-1)!;
    guide.cycleAlternative({ ...req, state: afterU.toString() });
    expect(refineWorker2.terminated).toBe(true);
    expect(posted.at(-1)!.kind).toBe('alternatives');

    // 4. Never dispatch refine when restoreSlots contains an actually broken F2L slot.
    const recAfterU = recognizeF2L(afterU.state, 0);
    const openSlotId = recAfterU.slots.find(s => !s.solved)!.id;
    guide.reset(true);
    guide.sync(req, false);
    vi.advanceTimersByTime(1);
    reply({ id: posted.at(-1)!.id, kind: 'plan', rows: bestRoute, pool: [bestRoute, backupRoute] });
    const beforeRestoreCount = posted.length;
    guide.advance('U', afterU.toString());
    guide.sync({ ...req, state: afterU.toString(), restoreSlots: [openSlotId] }, false);
    vi.advanceTimersByTime(100);
    expect(posted).toHaveLength(beforeRestoreCount); // Refine skipped because active restoreSlot is broken!

    guide.dispose();
  });
});
