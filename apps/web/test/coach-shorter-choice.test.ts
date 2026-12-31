import { Cube, isSolved } from '@rubik/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UI_COPY } from '../src/coach/copy';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { resolveCoachVisuals } from '../src/coach/guidance-sync';
import { LiveGuide } from '../src/coach/live-guide';
import { buildLivePlanWithAlts } from '../src/coach/live-plan';
import {
  joinFullRunTurns,
  moveCount,
  pickShorterChoice,
} from '../src/coach/live-route';
import type { LiveRequest, PlanRow } from '../src/coach/live-route';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededScramble(seed: number, len: number): string[] {
  const rng = mulberry32(seed);
  const faces = ['U', 'R', 'F', 'D', 'L', 'B'];
  const sufs = ['', "'", '2'];
  const out: string[] = [];
  let last = -1;
  for (let i = 0; i < len; i++) {
    let f = Math.floor(rng() * 6);
    while (f === last) f = Math.floor(rng() * 6);
    last = f;
    out.push(faces[f]! + sufs[Math.floor(rng() * 3)]!);
  }
  return out;
}

describe('coach-shorter-choice: pickShorterChoice verification & slot safety', () => {
  it('verifies full goal completion on real Cube and rejects invalid, non-shorter, recovery, or slot-breaking candidates', () => {
    const startCube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'U', "L'", "U'", 'L']);
    const rec = recognizeF2L(startCube.state, 0);
    const [slotA, slotB] = rec.slots.filter(s => !s.solved);
    expect(slotA && slotB).toBeTruthy();

    const req: LiveRequest = {
      state: startCube.toString(),
      goal: 'f2l',
      trainer: false,
      full: false,
      fourPairs: true,
    };
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    let realBest: PlanRow[];
    try {
      realBest = buildLivePlanWithAlts(req).best;
    } finally {
      nowSpy.mockRestore();
    }
    expect(recognizeF2L(startCube.clone().applyMoves(realBest.flatMap(r => r.moves)).state, 0).f2lSolved).toBe(true);

    // Construct a longer current route so `realBest` is genuinely shorter.
    const longerCurrent: PlanRow[] = [
      { stage: 'f2l', goal: slotA!.id, moves: ['U', "U'", ...realBest[0]!.moves] },
      ...realBest.slice(1),
    ];

    // 1. Invalid candidate (does NOT reach f2lSolved) MUST be rejected even if shorter!
    const invalidShort: PlanRow[] = [{ stage: 'f2l', goal: slotA!.id, moves: ['U'] }];
    expect(pickShorterChoice(startCube.toString(), req, longerCurrent, [invalidShort])).toBeUndefined();

    // 2. Recovery candidate MUST be rejected.
    const recShort: PlanRow[] = [{ ...realBest[0]!, recovery: true }, ...realBest.slice(1)];
    expect(pickShorterChoice(startCube.toString(), req, longerCurrent, [recShort])).toBeUndefined();

    // 3. Equal-length candidate MUST be rejected.
    expect(pickShorterChoice(startCube.toString(), req, realBest, [realBest])).toBeUndefined();

    // 4. Valid strictly shorter candidate MUST be accepted with exact move savings.
    const offer = pickShorterChoice(startCube.toString(), req, longerCurrent, [invalidShort, realBest]);
    expect(offer).toBeDefined();
    expect(offer!.saved).toBe(moveCount(longerCurrent) - moveCount(realBest));
    expect(offer!.saved).toBeGreaterThanOrEqual(2);

    // 5. Locked explicitSlot MUST reject a shorter route that starts with a different slot.
    const otherGoal = realBest[0]?.goal === slotA!.id ? slotB!.id : slotA!.id;
    const lockedReq: LiveRequest = { ...req, slot: otherGoal, explicitSlot: true };
    expect(pickShorterChoice(startCube.toString(), lockedReq, longerCurrent, [realBest])).toBeUndefined();
  });

  it('provides concise VI and EN button labels', () => {
    expect(UI_COPY.vi.shorterRouteBtn(9)).toBe('Ngắn hơn 9 nước');
    expect(UI_COPY.vi.shorterRouteBack).toBe('Quay lại đường trước');
    expect(UI_COPY.en.shorterRouteBtn(1)).toBe('1 move shorter');
    expect(UI_COPY.en.shorterRouteBtn(9)).toBe('9 moves shorter');
    expect(UI_COPY.en.shorterRouteBack).toBe('Back to previous');
  });
});

describe('coach-shorter-choice: real CFOP seed 2033 opt-in toggle, sync, and stale-offer protection', () => {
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
    }[] = [];
    globalThis.Worker = class {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      onerror: (() => void) | null = null;
      onmessageerror: (() => void) | null = null;
      constructor() { instances.push(this); }
      postMessage(msg: PostedMsg) { posted.push(msg); }
      terminate() {}
    } as unknown as typeof Worker;
    (globalThis as { window?: unknown }).window = globalThis;
    return {
      posted,
      reply(msg: unknown) { instances.at(-1)?.onmessage?.({ data: msg }); },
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

  function findRealShorterChoiceFixture() {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      for (const seed of [2027, 2009, 2039, 2018, 2033, 2001]) {
        const startCube = new Cube(3).applyMoves(['z2', ...seededScramble(seed, 18)]);
        const req: LiveRequest = { state: startCube.toString(), goal: 'pll', trainer: false, full: true, cfopProfile: 'xxcross-1lll' };
        const initialBuilt = buildLivePlanWithAlts(req);
        const bestDisp = joinFullRunTurns(initialBuilt.best);
        const bestFirst = bestDisp[0]?.moves[0];
        const bestLen = moveCount(bestDisp);
        for (const p of initialBuilt.pool) {
          const dispP = joinFullRunTurns(p);
          const divMove = dispP[0]?.moves[0];
          if (!divMove || !bestFirst || divMove[0] === bestFirst[0]) continue;
          if (moveCount(dispP) > bestLen + 1) continue;
          const immNext = dispP[0]!.moves[1] ?? dispP[1]?.moves[0];
          if (!immNext) continue;
          const afterDiv = startCube.clone().applyMove(divMove);
          const refinedBuilt = buildLivePlanWithAlts({ ...req, state: afterDiv.toString() });
          const refinedDisp = joinFullRunTurns(refinedBuilt.best);
          const refNext = refinedDisp[0]?.moves[0];
          const saved = (moveCount(dispP) - 1) - moveCount(refinedDisp);
          if (saved >= 3 && refNext && refNext !== immNext) {
            return { startCube, req, divMove, afterDiv, initialBuilt, refinedBuilt };
          }
        }
      }
      throw new Error('No real shorter-choice fixture found');
    } finally {
      nowSpy.mockRestore();
    }
  }

  it('proves real CFOP opt-in shorter route: keeps current route until user opts in, syncs visuals, toggles back, and never adds Worker jobs', () => {
    vi.useFakeTimers();
    const { posted, reply } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const { req, divMove, afterDiv, initialBuilt, refinedBuilt } = findRealShorterChoiceFixture();

    guide.sync(req, false);
    vi.advanceTimersByTime(1);
    expect(posted).toHaveLength(1);
    reply({ id: posted[0]!.id, kind: 'plan', rows: initialBuilt.best, pool: initialBuilt.pool });

    // Learner diverges with a real pooled first move -> immediate pool switch.
    guide.advance(divMove, afterDiv.toString());
    guide.sync({ ...req, state: afterDiv.toString() }, false);
    const immMoves = guide.rows.flatMap(r => r.moves);
    const immNext = guide.rows[0]!.moves[0]!;
    expect(immMoves.length).toBeGreaterThan(0);
    expect(isSolved(afterDiv.clone().applyMoves(immMoves).state, 3)).toBe(true);
    expect(guide.shorterOffer).toBeUndefined();

    // Background refine runs once after 50ms -> finds strictly shorter route!
    vi.advanceTimersByTime(55);
    expect(posted).toHaveLength(2);
    expect(posted[1]!.kind).toBe('refine');
    reply({ id: posted[1]!.id, kind: 'refine', rows: refinedBuilt.best, pool: refinedBuilt.pool });

    const refinedDisp = joinFullRunTurns(refinedBuilt.best);
    const refinedDispLen = moveCount(refinedDisp);
    const expectedSaved = immMoves.length - refinedDispLen;
    expect(expectedSaved).toBeGreaterThanOrEqual(3);
    const refNext = refinedDisp[0]!.moves[0]!;
    expect(refNext).not.toBe(immNext);

    // MUST NOT alter the learner's route before they actively opt in!
    expect(guide.rows[0]!.moves[0]).toBe(immNext);
    expect(guide.queue[0]!.moves[0]).toBe(divMove);
    expect(guide.shorterOffer).toEqual({ saved: expectedSaved, applied: false });

    // Learner opts in -> switches to shorter route with ZERO extra Worker jobs!
    expect(guide.toggleShorterChoice()).toBe(true);
    expect(posted).toHaveLength(2);
    expect(guide.shorterOffer).toEqual({ saved: expectedSaved, applied: true });
    expect(guide.rows[0]!.moves[0]).toBe(refNext);
    expect(moveCount(guide.rows)).toBe(refinedDispLen);
    expect(isSolved(afterDiv.clone().applyMoves(guide.rows.flatMap(r => r.moves)).state, 3)).toBe(true);

    // Visuals stay 100% synced in Show Moves, and 100% sealed in Try Solo!
    const visShow = resolveCoachVisuals({
      cube: afterDiv,
      lessonKind: 'cross',
      showPlan: true,
      assistance: 2,
      finished: false,
      guideRow: guide.rows[0],
      targetCenter: 0,
      frontCenter: 2,
    });
    expect(visShow.arrow?.move).toBe(refNext);

    const visSolo = resolveCoachVisuals({
      cube: afterDiv,
      lessonKind: 'cross',
      showPlan: false,
      assistance: 0,
      finished: false,
      guideRow: guide.rows[0],
      targetCenter: 0,
      frontCenter: 2,
    });
    expect(visSolo.arrow).toBeUndefined();
    expect(visSolo.highlight).toBeUndefined();

    // Learner toggles back -> restores exact previous route and played [divMove] with ZERO Worker jobs!
    expect(guide.toggleShorterChoice()).toBe(true);
    expect(posted).toHaveLength(2);
    expect(guide.shorterOffer).toEqual({ saved: expectedSaved, applied: false });
    expect(guide.rows[0]!.moves[0]).toBe(immNext);
    expect(guide.queue[0]!.moves[0]).toBe(divMove);
    expect(moveCount(guide.rows)).toBe(immMoves.length);

    // Moving forward, Undo, Reset, Cách khác, or Demo clear any stale offer cleanly.
    const afterNext = afterDiv.clone().applyMove(immNext);
    guide.advance(immNext, afterNext.toString());
    expect(guide.shorterOffer).toBeUndefined();
    expect(guide.toggleShorterChoice()).toBe(false);

    // Undo back to afterDiv must NOT resurrect a stale offer.
    guide.undo(afterDiv.toString());
    expect(guide.shorterOffer).toBeUndefined();
    expect(guide.toggleShorterChoice()).toBe(false);

    guide.dispose();
  });

  it('clears shorterOffer immediately on Cách khác, Demo (clearShorterChoice), reset, and goal switch', () => {
    vi.useFakeTimers();
    const { posted, reply } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const { req, divMove, afterDiv, initialBuilt, refinedBuilt } = findRealShorterChoiceFixture();

    const setupOffer = () => {
      guide.reset(true);
      guide.sync(req, false);
      vi.advanceTimersByTime(1);
      reply({ id: posted.at(-1)!.id, kind: 'plan', rows: initialBuilt.best, pool: initialBuilt.pool });
      guide.advance(divMove, afterDiv.toString());
      guide.sync({ ...req, state: afterDiv.toString() }, false);
      vi.advanceTimersByTime(55);
      reply({ id: posted.at(-1)!.id, kind: 'refine', rows: refinedBuilt.best, pool: refinedBuilt.pool });
      expect(guide.shorterOffer?.saved).toBeGreaterThanOrEqual(3);
    };

    // 1. Demo clears offer
    setupOffer();
    guide.clearShorterChoice();
    expect(guide.shorterOffer).toBeUndefined();

    // 2. Cách khác clears offer once active (after toggling to shorter route, played = [] so Cách khác runs)
    setupOffer();
    expect(guide.toggleShorterChoice()).toBe(true);
    guide.cycleAlternative({ ...req, state: afterDiv.toString() });
    expect(guide.shorterOffer).toBeUndefined();

    // 3. Reset clears offer
    setupOffer();
    guide.reset(true);
    expect(guide.shorterOffer).toBeUndefined();

    // 4. Switching lesson/goal clears offer
    setupOffer();
    guide.sync({ state: afterDiv.toString(), goal: 'cross', trainer: false, full: false }, false);
    expect(guide.shorterOffer).toBeUndefined();

    guide.dispose();
  });
});
