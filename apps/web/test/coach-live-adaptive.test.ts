import { Cube } from '@rubik/engine';
import { describe, expect, it, vi } from 'vitest';
import { generateCFOPRunScramble } from '../src/coach/cfop-run';
import { shortestCross } from '../src/coach/cross-solver';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { advanceF2LPlan, createF2LPlanState } from '../src/coach/f2l-ui';
import { LiveGuide } from '../src/coach/live-guide';
import { buildLivePlan } from '../src/coach/live-plan';
import {
  consumeStepMove,
  followRoute,
  isPureRotationDetour,
  madeRealProgress,
  moveCount,
} from '../src/coach/live-route';
import type { LiveRequest, PlanRow } from '../src/coach/live-route';
import { ollPreset } from '../src/coach/oll';
import { advanceOLLPlan, createOLLPlanState } from '../src/coach/oll-ui';
import { pllPreset } from '../src/coach/pll';
import { advancePLLPlan, createPLLPlanState } from '../src/coach/pll-ui';
import type { F2LStep, OLLStep, PLLStep } from '../src/coach/protocol';

describe('Adaptive per-move Coach response across all modes', () => {
  it('follows commuting opposite-face moves (U/D, R/L, F/B) and half-turn splits while rejecting non-commuting swaps', () => {
    const start = new Cube(3).applyMove('z2');

    // U D -> player plays D first -> remaining is U (verified equal end state)
    const afterD = start.clone().applyMove('D');
    const ud = consumeStepMove(start, ['U', 'D', 'R'], 'D', afterD);
    expect(ud).toEqual({ remaining: ['U', 'R'], completed: true });
    expect(afterD.clone().applyMoves(ud!.remaining).equals(start.clone().applyMoves(['U', 'D', 'R']))).toBe(true);

    // U D2 -> player plays D first -> remaining is U D
    const ud2 = consumeStepMove(start, ['U', 'D2', 'R'], 'D', afterD);
    expect(ud2).toEqual({ remaining: ['U', 'D', 'R'], completed: false });
    expect(afterD.clone().applyMoves(ud2!.remaining).equals(start.clone().applyMoves(['U', 'D2', 'R']))).toBe(true);

    // R L' -> player plays L' first in followRoute across a multi-row plan
    const rows: PlanRow[] = [
      { stage: 'cross', moves: ['R', "L'", 'F'] },
      { stage: 'f2l', moves: ['U', 'R', "U'", "R'"] },
    ];
    const afterLp = start.clone().applyMove("L'");
    const tail = followRoute(start.toString(), rows, "L'", afterLp.toString());
    expect(tail).toBeDefined();
    expect(tail![0]!.moves).toEqual(['R', 'F']);
    expect(afterLp.clone().applyMoves(tail!.flatMap(r => r.moves)).equals(
      start.clone().applyMoves(rows.flatMap(r => r.moves)),
    )).toBe(true);

    // Non-commuting faces (R U -> player plays U first) MUST be rejected!
    const afterU = start.clone().applyMove('U');
    expect(consumeStepMove(start, ['R', 'U', "R'"], 'U', afterU)).toBeUndefined();
    expect(followRoute(start.toString(), [{ stage: 'f2l', moves: ['R', 'U', "R'"] }], 'U', afterU.toString())).toBeUndefined();
  });

  it('supports opposite-face reordering in advanceF2LPlan, advanceOLLPlan, and advancePLLPlan', () => {
    const base = new Cube(3).applyMove('z2');

    // F2L plan with commuting prefix D U R U' R' D'
    const f2lStep: F2LStep = {
      goal: '0:12',
      moves: ['D', 'U', 'R', "U'", "R'", "D'"],
      after: base.clone().applyMoves(['D', 'U', 'R', "U'", "R'", "D'"]).toString(),
      preserved: ['cross'],
      evidence: [],
      focus: [{ colors: [0, 1, 2], from: [0, 1, 2], to: [0, 1, 2] }, { colors: [1, 2], from: [3, 4], to: [3, 4] }],
    };
    const f2lState = createF2LPlanState(f2lStep, base);
    const afterU = base.clone().applyMove('U');
    const f2lNext = advanceF2LPlan(f2lState, 'U', afterU);
    expect(f2lNext?.remaining).toEqual(['D', 'R', "U'", "R'", "D'"]);

    // OLL plan with commuting prefix D U'
    const ollStep: OLLStep = {
      phase: 'corners',
      caseId: 'corner_u',
      auf: 0,
      equivalentAufs: [0],
      focus: [0],
      target: [0],
      moves: ['D', "U'", 'R'],
      after: base.clone().applyMoves(['D', "U'", 'R']).toString(),
    };
    const ollNext = advanceOLLPlan(createOLLPlanState(ollStep, base), "U'", base.clone().applyMove("U'"));
    expect(ollNext?.remaining).toEqual(['D', 'R']);

    // PLL plan with commuting prefix D U' (as in G-perms)
    const pllStep: PLLStep = {
      phase: 'corners',
      caseId: 'corner_adjacent',
      auf: 0,
      equivalentAufs: [0],
      focus: [0],
      target: [0],
      moves: ['D', "U'", "R'"],
      after: base.clone().applyMoves(['D', "U'", "R'"]).toString(),
    };
    const pllNext = advancePLLPlan(createPLLPlanState(pllStep, base), "U'", base.clone().applyMove("U'"));
    expect(pllNext?.remaining).toEqual(['D', "R'"]);
  });

  it('filters intact completed slots out of restoreSlots so advanced CFOP/F2L4 optimization stays active', () => {
    const start = new Cube(3).applyMoves(generateCFOPRunScramble('impact-0')).applyMove('z2');
    const afterCross = start.clone().applyMoves(shortestCross(start));
    const pair1 = buildLivePlan({ state: afterCross.toString(), goal: 'f2l', full: false, trainer: false })[0]!;
    const slot1 = pair1.goal!;
    const afterPair1 = afterCross.clone().applyMoves(pair1.moves);
    expect(recognizeF2L(afterPair1.state).slots.find(s => s.id === slot1)?.solved).toBe(true);

    // Passing intact slot1 in restoreSlots must NOT disable CFOP optimizer!
    const withIntactRestore = buildLivePlan({
      state: afterPair1.toString(),
      goal: 'pll',
      full: true,
      trainer: false,
      restoreSlots: [slot1],
    });
    const withoutRestore = buildLivePlan({
      state: afterPair1.toString(),
      goal: 'pll',
      full: true,
      trainer: false,
    });
    expect(moveCount(withIntactRestore)).toBe(moveCount(withoutRestore));

    // LiveGuide must NOT send intact pastSlots in worker request.restoreSlots,
    // while STILL sending it if slot1 is actually broken!
    vi.useFakeTimers();
    const posted: { id: number; request: LiveRequest }[] = [];
    let worker: { onmessage: (ev: unknown) => void; terminate: () => void } | undefined;
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('Worker', class {
      onmessage = () => {};
      terminate() {}
      constructor() { worker = this; }
      postMessage(msg: typeof posted[number]) { posted.push(msg); }
    });
    const guide = new LiveGuide(() => {});
    const flush = () => {
      vi.advanceTimersByTime(40);
      const job = posted.at(-1)!;
      worker!.onmessage({ data: { id: job.id, rows: buildLivePlan(job.request) } });
    };
    try {
      const cube = afterCross.clone();
      const req = (): LiveRequest => ({ state: cube.toString(), goal: 'f2l', fourPairs: true, full: false, trainer: false });
      guide.sync(req(), false);
      flush();
      const row0 = guide.rows[0]!;
      for (const m of row0.moves) {
        cube.applyMove(m);
        guide.advance(m, cube.toString());
        guide.sync(req(), false);
      }
      // Slot0 is solved & intact. Make a harmless U deviation on pair 2.
      const nextExp = guide.rows[0]?.moves[0] ?? 'R';
      const uDev = nextExp === 'U' ? "U'" : 'U';
      cube.applyMove(uDev);
      guide.advance(uDev, cube.toString());
      guide.sync(req(), false);
      flush();
      const afterIntactDev = posted.at(-1)!;
      expect(afterIntactDev.request.restoreSlots).toBeUndefined();

      // Now actually break slot0 with D -> restoreSlots MUST include row0.goal!
      cube.applyMove('D');
      guide.advance('D', cube.toString());
      guide.sync(req(), false);
      vi.advanceTimersByTime(40);
      const afterBroken = posted.at(-1)!;
      expect(afterBroken.request.restoreSlots).toContain(row0.goal);
    } finally {
      guide.dispose();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('respects real player progress and pure camera rotations instead of forcing backtrack recovery', () => {
    // 1. Cross -> F2L transition is real progress
    const crossCube = new Cube(3).applyMoves(generateCFOPRunScramble('prog-cross-0')).applyMove('z2');
    const solvedCrossCube = crossCube.clone().applyMoves(shortestCross(crossCube));
    expect(madeRealProgress(crossCube.toString(), solvedCrossCube.toString(), 'pll')).toBe(true);

    // 2. OLL edges -> corners transition is real progress
    const dotOll = new Cube(3).applyMoves(ollPreset('edge_line', 0));
    const afterEdgeOll = dotOll.clone().applyMoves("F R U R' U' F'");
    expect(madeRealProgress(dotOll.toString(), afterEdgeOll.toString(), 'oll')).toBe(true);

    // 3. PLL corners -> edges transition is real progress
    const pllDiag = new Cube(3).applyMoves(pllPreset('corner_diagonal', 0, 0));
    const afterCorners = pllDiag.clone().applyMoves("F R U' R' U' R U R' F' R U R' U' R' F R F'");
    expect(madeRealProgress(pllDiag.toString(), afterCorners.toString(), 'pll')).toBe(true);

    // 4. Pure whole-cube rotations are recognized so anchor recovery never forces rotating back
    expect(isPureRotationDetour(['y'])).toBe(true);
    expect(isPureRotationDetour(['x', "y'"])).toBe(true);
    expect(isPureRotationDetour(['y', 'R'])).toBe(false);

    // 5. End-to-end LiveGuide: if user solves Cross via shortestCross when anchor had a longer X-Cross,
    //    LiveGuide must continue in F2L instead of telling the user to undo their completed Cross!
    vi.useFakeTimers();
    const posted: { id: number; request: LiveRequest }[] = [];
    let worker: { onmessage: (ev: unknown) => void; terminate: () => void } | undefined;
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('Worker', class {
      onmessage = () => {};
      terminate() {}
      constructor() { worker = this; }
      postMessage(msg: typeof posted[number]) { posted.push(msg); }
    });
    const guide = new LiveGuide(() => {});
    const flush = () => {
      vi.advanceTimersByTime(40);
      const job = posted.at(-1)!;
      worker!.onmessage({ data: { id: job.id, rows: buildLivePlan(job.request) } });
    };
    try {
      const reqFor = (c: Cube): LiveRequest => ({ state: c.toString(), goal: 'pll', full: true, trainer: false });
      guide.sync(reqFor(crossCube), false);
      flush();
      const cur = crossCube.clone();
      for (const m of shortestCross(crossCube)) {
        cur.applyMove(m);
        guide.advance(m, cur.toString());
      }
      guide.sync(reqFor(cur), false);
      flush();
      expect(guide.rows[0]?.recovery).not.toBe(true);
      expect(guide.rows[0]?.stage).not.toBe('cross');
    } finally {
      guide.dispose();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('coalesces 15 rapid moves on a slow worker into single-flight + latest pending (no FIFO backlog) and handles reset/undo/error cleanly', () => {
    vi.useFakeTimers();
    let terminates = 0;
    const posted: { id: number; request: LiveRequest }[] = [];
    let worker: { onmessage: (ev: unknown) => void; onerror?: () => void; terminate: () => void } | undefined;
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('Worker', class {
      onmessage = () => {};
      onerror?: () => void;
      terminate() { terminates++; }
      constructor() { worker = this; }
      postMessage(msg: typeof posted[number]) { posted.push(msg); }
    });
    const changed = vi.fn();
    const guide = new LiveGuide(changed);
    try {
      // 1. Slow worker + 15 rapid moves spaced 40ms apart (each past debounce, worker still busy on job 1)
      const cube = new Cube(3).applyMoves("z2 R U R'");
      const moves = ['F', 'L', 'D', 'B', 'U', 'R', "F'", "L'", "D'", "B'", "U'", "R'", 'F', 'U', 'R'];
      const states: string[] = [cube.toString()];
      for (const m of moves) {
        cube.applyMove(m);
        states.push(cube.toString());
        guide.advance(m, cube.toString());
        guide.sync({ state: cube.toString(), goal: 'pll', full: true, trainer: false }, false);
        vi.advanceTimersByTime(40);
      }
      // Single-flight: only job 1 was dispatched; moves 2..15 coalesced into 1 latest pending slot!
      expect(terminates).toBe(0);
      expect(posted.length).toBe(1);

      // Slow job 1 finally replies: its stale result is ignored, and ONLY the latest move (15) is dispatched!
      const job1 = posted[0]!;
      worker!.onmessage({ data: { id: job1.id, rows: buildLivePlan(job1.request) } });
      expect(changed).not.toHaveBeenCalled();
      expect(posted.length).toBe(2);
      const latest = posted[1]!;
      expect(latest.request.state).toBe(cube.toString());

      // Latest job replies and solves the exact current state
      worker!.onmessage({ data: { id: latest.id, rows: buildLivePlan(latest.request) } });
      expect(changed).toHaveBeenCalledTimes(1);
      expect(cube.clone().applyMoves(guide.rows.flatMap(r => r.moves)).isSolved()).toBe(true);

      // 2. Undo while a slow job is in flight: late reply must not overwrite undo or block next sync
      changed.mockClear();
      const beforeUndo = states.at(-2)!;
      const afterWrong = Cube.fromString(states.at(-1)!).applyMove('B');
      guide.advance('B', afterWrong.toString());
      guide.sync({ state: afterWrong.toString(), goal: 'pll', full: true, trainer: false }, false);
      vi.advanceTimersByTime(40);
      expect(posted.length).toBe(3);
      const slowWrongJob = posted[2]!;
      // Undo back before slowWrongJob returns
      guide.undo(states.at(-1)!);
      guide.sync({ state: states.at(-1)!, goal: 'pll', full: true, trainer: false }, false);
      vi.advanceTimersByTime(40);
      // Late reply from slowWrongJob is ignored
      worker!.onmessage({ data: { id: slowWrongJob.id, rows: buildLivePlan(slowWrongJob.request) } });
      expect(changed).not.toHaveBeenCalled();
      // And current state already retained its plan without blocking!
      expect(guide.rows.length).toBeGreaterThan(0);

      // 3. Hard reset (lesson switch) cancels an in-flight slow worker so new lesson starts immediately
      const slowCube = Cube.fromString(beforeUndo).applyMove('D');
      guide.sync({ state: slowCube.toString(), goal: 'pll', full: true, trainer: false }, false);
      vi.advanceTimersByTime(40);
      const preResetPosted = posted.length;
      guide.reset(true);
      expect(terminates).toBe(1);
      guide.sync({ state: new Cube(3).applyMoves("z2 R U R'").toString(), goal: 'f2l', full: false, trainer: false }, false);
      vi.advanceTimersByTime(40);
      expect(posted.length).toBe(preResetPosted + 1);
      const newLessonJob = posted.at(-1)!;
      worker!.onmessage({ data: { id: newLessonJob.id, rows: buildLivePlan(newLessonJob.request) } });
      expect(changed).toHaveBeenCalledTimes(1);

      // 4. Worker error on a superseded job immediately retries the latest pending job on a fresh worker
      changed.mockClear();
      const cA = new Cube(3).applyMoves("z2 R U R' F");
      const cB = cA.clone().applyMove('U');
      guide.sync({ state: cA.toString(), goal: 'pll', full: true, trainer: false }, false);
      vi.advanceTimersByTime(40);
      guide.sync({ state: cB.toString(), goal: 'pll', full: true, trainer: false }, false);
      vi.advanceTimersByTime(40);
      const countBeforeErr = posted.length;
      worker!.onerror?.();
      expect(posted.length).toBe(countBeforeErr + 1);
      expect(posted.at(-1)!.request.state).toBe(cB.toString());
      worker!.onmessage({ data: { id: posted.at(-1)!.id, rows: buildLivePlan(posted.at(-1)!.request) } });
      expect(changed).toHaveBeenCalledTimes(1);
      expect(guide.failed).toBe(false);
    } finally {
      guide.dispose();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('tracks Cross progress in CFOP (goal=pll), preserves F2L pairs by color ID across whole-cube rotations, and keeps mid-algorithm recovery', () => {
    // 1. Cross edge progress during CFOP (goal = 'pll', anchorPlanStage = 'cross')
    const crossStart = new Cube(3).applyMove('z2').applyMoves("R F L' D2");
    const afterOneEdge = crossStart.clone().applyMove('D2');
    // Verify afterOneEdge increases solved Cross edges without breaking solved ones
    expect(madeRealProgress(crossStart.toString(), afterOneEdge.toString(), 'pll', 'cross')).toBe(true);

    // 2. F2L pair progress across a whole-cube rotation (`y` and `x`) tracks solved pairs by color ID, not slot index!
    const twoSolved = new Cube(3).applyMove('z2').applyMoves("R U R' U' L' U' L");
    const afterYAndSolveOne = twoSolved.clone().applyMove('y');
    const recAfterY = recognizeF2L(afterYAndSolveOne.state);
    const unsolvedAfterY = recAfterY.slots.find(s => !s.solved)!;
    const solveOne = buildLivePlan({
      state: afterYAndSolveOne.toString(),
      goal: 'f2l',
      full: false,
      trainer: false,
      slot: unsolvedAfterY.id,
      explicitSlot: true,
    })[0]!;
    afterYAndSolveOne.applyMoves(solveOne.moves);
    expect(madeRealProgress(twoSolved.toString(), afterYAndSolveOne.toString(), 'pll', 'f2l')).toBe(true);

    // Also verify if a previously solved pair WAS broken while another was solved (even after `y`), it is NOT real progress
    const swappedBreak = twoSolved.clone().applyMove('y').applyMoves(solveOne.moves);
    // Break one of the originally solved pairs
    const origSolved = recognizeF2L(twoSolved.state).slots.find(s => s.solved)!;
    const origInNewHold = recognizeF2L(swappedBreak.state).slots.find(s => s.id === origSolved.id)!;
    swappedBreak.applyMoves([origInNewHold.sides[0]!, 'U', origInNewHold.sides[0]! + "'"]);
    expect(madeRealProgress(twoSolved.toString(), swappedBreak.toString(), 'pll', 'f2l')).toBe(false);

    // 3. Mid-algorithm recovery protection: during PLL (anchorPlanStage = 'pll'), a mistake that leaves Cross open
    //    (even if it accidentally matches a Cross edge) must NEVER count as real progress!
    const midTPerm = new Cube(3).applyMoves(pllPreset('corner_adjacent', 0, 0))
      .applyMoves("R U R' U' R' F R2 U' R' U'");
    const afterWrongR2 = midTPerm.clone().applyMove('R2'); // closes Cross edge mid-T-perm by accident!
    expect(madeRealProgress(midTPerm.toString(), afterWrongR2.toString(), 'pll', 'pll')).toBe(false);
  });
});
