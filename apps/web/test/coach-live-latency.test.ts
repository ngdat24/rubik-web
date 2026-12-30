import { Cube } from '@rubik/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { planF2LCandidates } from '../src/coach/f2l-solver';
import { buildLiveAlternatives } from '../src/coach/live-alternatives';
import { LiveGuide } from '../src/coach/live-guide';
import { buildLivePlan, buildLivePlanWithAlts } from '../src/coach/live-plan';
import { joinFullRunTurns, moveCount } from '../src/coach/live-route';
import type { LiveRequest, PlanRow } from '../src/coach/live-route';

describe('coach-live-latency: pool reuse, cache safety, and zero quality regression', () => {
  it('buildLivePlanWithAlts returns a valid best route matching buildLivePlan plus verified distinct pool routes', () => {
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "F'", 'D', 'L2', 'B', "U'", 'R2', 'F']);
    const req: LiveRequest = { state: cube.toString(), goal: 'pll', trainer: false, full: true };

    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    let best: PlanRow[];
    let pool: PlanRow[][];
    let plain: PlanRow[];
    try {
      ({ best, pool } = buildLivePlanWithAlts(req));
      plain = buildLivePlan(req);
    } finally {
      nowSpy.mockRestore();
    }
    expect(cube.clone().applyMoves(best.flatMap(r => r.moves)).isSolved()).toBe(true);
    expect(cube.clone().applyMoves(plain.flatMap(r => r.moves)).isSolved()).toBe(true);
    expect(moveCount(best)).toBe(moveCount(plain));
    expect(best.flatMap(r => r.moves)).toEqual(plain.flatMap(r => r.moves));

    expect(pool.length).toBeGreaterThanOrEqual(1);
    const headKeys = new Set<string>();
    for (const rows of pool) {
      expect(rows.length).toBeGreaterThan(0);
      expect(cube.clone().applyMoves(rows.flatMap(r => r.moves)).isSolved()).toBe(true);
      const hk = rows[0]!.moves.join(' ');
      expect(headKeys.has(hk)).toBe(false);
      headKeys.add(hk);
    }

    const displayed = joinFullRunTurns(best);
    const alts = buildLiveAlternatives(req, displayed, 3, pool);
    expect(alts.length).toBeGreaterThanOrEqual(1);
    const dispSeq = displayed.flatMap(r => r.moves).join(' ');
    const dispHead = displayed[0]!.moves.join(' ');
    for (const alt of alts) {
      expect(alt.flatMap(r => r.moves).join(' ')).not.toBe(dispSeq);
      expect(alt[0]!.moves.join(' ')).not.toBe(dispHead);
      expect(cube.clone().applyMoves(alt.flatMap(r => r.moves)).isSolved()).toBe(true);
    }
  });

  it('rejects stale or wrong-orientation precomputedPool entries safely via replay verification', () => {
    const cubeA = new Cube(3).applyMoves(['z2', 'R', 'U', "F'", 'D', 'L2', 'B']);
    const cubeB = new Cube(3).applyMoves(['x', 'R', 'U', "F'", 'D', 'L2', 'B']); // different hold orientation!
    const reqA: LiveRequest = { state: cubeA.toString(), goal: 'pll', trainer: false, full: true };
    const reqB: LiveRequest = { state: cubeB.toString(), goal: 'pll', trainer: false, full: true };

    const builtA = buildLivePlanWithAlts(reqA);
    const builtB = buildLivePlanWithAlts(reqB);
    const displayedB = joinFullRunTurns(builtB.best);

    // Deliberately pass cubeA's pool into cubeB's request -> every returned alt must STILL solve cubeB!
    const altsB = buildLiveAlternatives(reqB, displayedB, 3, builtA.pool);
    expect(altsB.length).toBeGreaterThanOrEqual(1);
    for (const alt of altsB) {
      expect(cubeB.clone().applyMoves(alt.flatMap(r => r.moves)).isSolved()).toBe(true);
    }
  });

  it('planF2LCandidates memo returns immutable copies and stays 100% valid across different holds and repeated calls', () => {
    const holds: string[][] = [
      ['z2', 'R', 'U', "R'", 'L', "U'", "L'"],
      ['z2', 'R', 'U', "R'", 'L', "U'", "L'", 'y'],
      ['z2', 'R', 'U', "R'", 'L', "U'", "L'", 'x'],
    ];

    for (const setup of holds) {
      const cube = new Cube(3).applyMoves(setup);
      const rec = recognizeF2L(cube.state, 0);
      expect(rec.crossSolved).toBe(true);
      const solvedBefore = rec.slots.filter(s => s.solved).map(s => s.id);
      const open = rec.slots.filter(s => !s.solved);
      expect(open.length).toBeGreaterThan(0);

      for (const slot of open) {
        const first = planF2LCandidates(cube, rec, slot, {
          useOpenSlots: true,
          includeSledge: true,
          includeKeyhole: open.length >= 2,
          maxCandidates: 4,
        });
        expect(first.length).toBeGreaterThan(0);

        // Mutate returned array to confirm cache isolation
        const snapshot = first.map(c => c.moves.join(' '));
        first[0]!.moves.push('U', 'U', 'U');

        const second = planF2LCandidates(cube, rec, slot, {
          useOpenSlots: true,
          includeSledge: true,
          includeKeyhole: open.length >= 2,
          maxCandidates: 4,
        });
        expect(second.map(c => c.moves.join(' '))).toEqual(snapshot);

        for (const cand of second) {
          const after = cube.clone().applyMoves(cand.moves);
          const recAfter = recognizeF2L(after.state, 0);
          expect(recAfter.crossSolved).toBe(true);
          expect(recAfter.slots.find(s => s.id === slot.id)?.solved).toBe(true);
          for (const id of solvedBefore) {
            expect(recAfter.slots.find(s => s.id === id)?.solved).toBe(true);
          }
        }
      }
    }
  });

  it('does not poison f2lCandMemo when searchFlat times out (budgetMs=0) on a fresh key', () => {
    // Use a fresh uncached geometry with sledge & keyhole disabled so timeout returns []
    const cube = new Cube(3).applyMoves(['z2', 'F', 'U2', "F'", 'U', 'B', "U'", "B'"]);
    const rec = recognizeF2L(cube.state, 0);
    expect(rec.crossSolved).toBe(true);
    const solvedBefore = rec.slots.filter(s => s.solved).map(s => s.id);
    const slot = rec.slots.find(s => !s.solved)!;

    const timedOutResult = planF2LCandidates(cube, rec, slot, {
      useOpenSlots: true,
      includeSledge: false,
      includeKeyhole: false,
      maxCandidates: 3,
      budgetMs: 0,
    });
    expect(timedOutResult).toEqual([]);

    // Subsequent normal call on the exact same geometry key must compute full valid candidates
    const normalResult = planF2LCandidates(cube, rec, slot, {
      useOpenSlots: true,
      includeSledge: false,
      includeKeyhole: false,
      maxCandidates: 3,
      budgetMs: 120,
    });
    expect(normalResult.length).toBeGreaterThan(0);

    // Mutate returned moves array and verify cached follow-up is isolated and replay-valid
    const expectedMoves = normalResult.map(c => c.moves.join(' '));
    normalResult[0]!.moves.push('D2');
    const cachedResult = planF2LCandidates(cube, rec, slot, {
      useOpenSlots: true,
      includeSledge: false,
      includeKeyhole: false,
      maxCandidates: 3,
      budgetMs: 120,
    });
    expect(cachedResult.map(c => c.moves.join(' '))).toEqual(expectedMoves);
    for (const cand of cachedResult) {
      const recAfter = recognizeF2L(cube.clone().applyMoves(cand.moves).state, 0);
      expect(recAfter.crossSolved).toBe(true);
      expect(recAfter.slots.find(s => s.id === slot.id)?.solved).toBe(true);
      for (const id of solvedBefore) {
        expect(recAfter.slots.find(s => s.id === id)?.solved).toBe(true);
      }
    }
  });
});

describe('coach-live-latency: LiveGuide fresh-load dispatch vs rapid-turn debounce', () => {
  const realWorker = globalThis.Worker;
  const realWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    vi.useRealTimers();
    globalThis.Worker = realWorker;
    if (realWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = realWindow;
    }
  });

  it('dispatches fresh lesson immediately (0ms debounce) while coalescing rapid mid-lesson detours', () => {
    vi.useFakeTimers();
    const posted: { id: number; request: LiveRequest }[] = [];
    let workerRef: { onmessage: ((ev: { data: unknown }) => void) | null } | undefined;
    globalThis.Worker = class {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      onerror: (() => void) | null = null;
      onmessageerror: (() => void) | null = null;
      constructor() { workerRef = this; }
      postMessage(msg: { id: number; request: LiveRequest }) { posted.push(msg); }
      terminate() {}
    } as unknown as typeof Worker;
    (globalThis as { window?: unknown }).window = globalThis;

    const guide = new LiveGuide(() => {});
    const start = new Cube(3).applyMoves(['z2', 'R', 'U', "F'"]);
    const req0: LiveRequest = { state: start.toString(), goal: 'pll', trainer: false, full: true };

    // Fresh lesson -> dispatched at 0ms timer (no 25ms wait)
    guide.sync(req0, false);
    vi.advanceTimersByTime(1);
    expect(posted.length).toBe(1);
    const origRows: PlanRow[] = [{ stage: 'cross', moves: ['F', "U'", "R'"] }];
    workerRef!.onmessage?.({ data: { id: posted[0]!.id, kind: 'plan', rows: origRows } });

    // Rapid detour turns -> coalesced by 20ms debounce so only the final state is posted
    const c1 = start.clone().applyMove('L');
    guide.advance('L', c1.toString());
    guide.sync({ ...req0, state: c1.toString() }, false);
    vi.advanceTimersByTime(5);
    expect(posted.length).toBe(1); // still debouncing

    const c2 = c1.clone().applyMove('D');
    guide.advance('D', c2.toString());
    guide.sync({ ...req0, state: c2.toString() }, false);
    vi.advanceTimersByTime(25);
    expect(posted.length).toBe(2);
    expect(posted[1]!.request.state).toBe(c2.toString());
    guide.dispose();
  });
});
