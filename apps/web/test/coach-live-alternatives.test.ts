import { crossSolved, Cube } from '@rubik/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { explainPlanRow, resolveCoachVisuals } from '../src/coach/guidance-sync';
import { buildLiveAlternatives } from '../src/coach/live-alternatives';
import { LiveGuide } from '../src/coach/live-guide';
import { buildLivePlan } from '../src/coach/live-plan';
import { joinFullRunTurns } from '../src/coach/live-route';
import type { LiveRequest, PlanRow } from '../src/coach/live-route';
import { ollPreset, recognizeOLL } from '../src/coach/oll';
import { pllPreset, recognizePLL } from '../src/coach/pll';

function displayedFor(request: LiveRequest): PlanRow[] {
  const raw = buildLivePlan(request);
  return request.full && !request.explicitSlot ? joinFullRunTurns(raw) : raw;
}

describe('buildLiveAlternatives: replay-verified distinct routes across all 6 modes', () => {
  it('Cross: produces genuinely distinct replay-verified Cross / X-Cross alternatives', () => {
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "F'", 'D', 'L', 'B2']);
    const req: LiveRequest = { state: cube.toString(), goal: 'cross', trainer: false, full: false };
    const orig = displayedFor(req);
    const alts = buildLiveAlternatives(req, orig, 3);

    expect(alts.length).toBeGreaterThanOrEqual(1);
    const origSeq = orig.flatMap(r => r.moves).join(' ');
    const seen = new Set<string>([origSeq]);
    for (const alt of alts) {
      const seq = alt.flatMap(r => r.moves).join(' ');
      expect(seen.has(seq)).toBe(false);
      seen.add(seq);
      const after = cube.clone().applyMoves(alt.flatMap(r => r.moves));
      const crossFace = [0, 1, 2, 3, 4, 5].find(f => after.state[f * 9 + 4] === 0)!;
      expect(crossSolved(after.state, crossFace)).toBe(true);
    }
  });

  it('F2L 1-pair & explicitSlot lock: keeps target slot, preserves solved pairs, and differs from displayed route', () => {
    // Two pairs already solved, two pairs open
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", "U'", 'L', "U'", "L'", 'U2']);
    const recBefore = recognizeF2L(cube.state, 0);
    const solvedBefore = recBefore.slots.filter(s => s.solved).map(s => s.id);
    const openSlot = recBefore.slots.find(s => !s.solved)!;

    const req: LiveRequest = {
      state: cube.toString(),
      goal: 'f2l',
      trainer: false,
      full: false,
      slot: openSlot.id,
      explicitSlot: true,
    };
    const orig = displayedFor(req);
    const alts = buildLiveAlternatives(req, orig, 3);

    expect(alts.length).toBeGreaterThanOrEqual(1);
    const origHead = orig[0]!.moves.join(' ');
    for (const alt of alts) {
      expect(alt[0]!.stage).toBe('f2l');
      expect(alt[0]!.goal).toBe(openSlot.id);
      expect(alt[0]!.moves.join(' ')).not.toBe(origHead);

      const afterFirst = cube.clone().applyMoves(alt[0]!.moves);
      const recFirst = recognizeF2L(afterFirst.state, 0);
      expect(recFirst.crossSolved).toBe(true);
      expect(recFirst.slots.find(s => s.id === openSlot.id)?.solved).toBe(true);
      for (const id of solvedBefore) {
        expect(recFirst.slots.find(s => s.id === id)?.solved).toBe(true);
      }

      const afterEnd = cube.clone().applyMoves(alt.flatMap(r => r.moves));
      expect(recognizeF2L(afterEnd.state, 0).f2lSolved).toBe(true);
    }
  });

  it('F2L 4-pair: yields distinct valid alternatives preserving Cross and solving all 4 pairs', () => {
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'L', "U'", "L'", 'F', 'U2', "F'", 'B', "U'", "B'"]);
    const req: LiveRequest = { state: cube.toString(), goal: 'f2l', trainer: false, full: false, fourPairs: true };
    const orig = displayedFor(req);
    const alts = buildLiveAlternatives(req, orig, 3);

    expect(alts.length).toBeGreaterThanOrEqual(1);
    const origSeq = orig.flatMap(r => r.moves).join(' ');
    for (const alt of alts) {
      expect(alt.flatMap(r => r.moves).join(' ')).not.toBe(origSeq);
      expect(alt[0]!.moves.join(' ')).not.toBe(orig[0]!.moves.join(' '));
      const after = cube.clone().applyMoves(alt.flatMap(r => r.moves));
      expect(recognizeF2L(after.state, 0).f2lSolved).toBe(true);
    }
  });

  it('OLL dedicated lesson: offers 1-look OLL / COLL alternatives while preserving F2L', () => {
    const cube = new Cube(3).applyMoves(ollPreset('edge_l', 0));
    const req: LiveRequest = { state: cube.toString(), goal: 'oll', trainer: false, full: false };
    const orig = displayedFor(req);
    const alts = buildLiveAlternatives(req, orig, 3);

    expect(alts.length).toBeGreaterThanOrEqual(1);
    for (const alt of alts) {
      expect(alt[0]!.moves.join(' ')).not.toBe(orig[0]!.moves.join(' '));
      const after = cube.clone().applyMoves(alt.flatMap(r => r.moves));
      const rec = recognizeOLL(after.state, 0, 2);
      expect(rec.f2lSolved).toBe(true);
      expect(rec.ollSolved).toBe(true);
    }
  });

  it('PLL dedicated lesson: offers 1-look PLL / alternate speedcubing alg solving the cube cleanly', () => {
    const cube = new Cube(3).applyMoves(pllPreset('edge_ua', 0, 0));
    const req: LiveRequest = { state: cube.toString(), goal: 'pll', trainer: false, full: false };
    const orig = displayedFor(req);
    const alts = buildLiveAlternatives(req, orig, 3);

    expect(alts.length).toBeGreaterThanOrEqual(1);
    expect(alts.some(a => a[0]?.oneLook)).toBe(true);
    for (const alt of alts) {
      expect(alt[0]!.moves.join(' ')).not.toBe(orig[0]!.moves.join(' '));
      const after = cube.clone().applyMoves(alt.flatMap(r => r.moves));
      expect(after.isSolved()).toBe(true);
    }
  });

  it('Full CFOP: compares against post-join displayed sequence and keeps every alternative 100% solved', () => {
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "F'", 'D', 'L2', 'B', "U'", 'R2']);
    const req: LiveRequest = { state: cube.toString(), goal: 'pll', trainer: false, full: true };
    const orig = displayedFor(req);
    const alts = buildLiveAlternatives(req, orig, 2);

    expect(alts.length).toBeGreaterThanOrEqual(1);
    const origFull = orig.flatMap(r => r.moves).join(' ');
    const origHead = orig[0]!.moves.join(' ');
    for (const alt of alts) {
      expect(alt.flatMap(r => r.moves).join(' ')).not.toBe(origFull);
      expect(alt[0]!.moves.join(' ')).not.toBe(origHead);
      expect(cube.clone().applyMoves(alt.flatMap(r => r.moves)).isSolved()).toBe(true);
    }
  });

  it('never fabricates fake alternatives for AUF, mid-algorithm broken prerequisites, or recovery rows', () => {
    const aufCube = new Cube(3).applyMoves(['z2', 'U']);
    const aufReq: LiveRequest = { state: aufCube.toString(), goal: 'pll', trainer: false, full: false };
    expect(buildLiveAlternatives(aufReq, [{ stage: 'auf', moves: ["U'"] }])).toEqual([]);

    // Mid-OLL (F2L broken) in OLL lesson -> empty
    const brokenOll = new Cube(3).applyMoves([...ollPreset('corner_sune', 0), 'R']);
    const ollReq: LiveRequest = { state: brokenOll.toString(), goal: 'oll', trainer: false, full: false };
    expect(buildLiveAlternatives(ollReq, [{ stage: 'oll', moves: ['U', "R'"] }])).toEqual([]);

    // Recovery row active -> empty
    const crossCube = new Cube(3).applyMoves(['z2', 'R', 'F']);
    const crossReq: LiveRequest = { state: crossCube.toString(), goal: 'cross', trainer: false, full: false };
    expect(buildLiveAlternatives(crossReq, [{ stage: 'cross', recovery: true, moves: ["F'"] }])).toEqual([]);
  });

  it('syncs guidance-sync visuals and VI/EN explanations when switching to an alternative (including M2/Rw)', () => {
    const hCube = new Cube(3).applyMoves(pllPreset('edge_h', 0, 0));
    const req: LiveRequest = { state: hCube.toString(), goal: 'pll', trainer: false, full: false };
    const orig = displayedFor(req);
    const alts = buildLiveAlternatives(req, orig, 3);
    expect(alts.length).toBeGreaterThanOrEqual(1);

    for (const alt of alts) {
      const head = alt[0]!;
      const visuals = resolveCoachVisuals({
        cube: hCube,
        lessonKind: 'pll',
        showPlan: true,
        assistance: 2,
        finished: false,
        guideRow: head,
      });
      if (/^[URFDLB]['2]?$/.test(head.moves[0]!)) {
        expect(visuals.arrow?.move).toBe(head.moves[0]);
      } else {
        expect(visuals.arrow).toBeUndefined();
      }
      expect(explainPlanRow(head, hCube, 'vi').length).toBeGreaterThan(10);
      expect(explainPlanRow(head, hCube, 'en').length).toBeGreaterThan(10);
      expect(recognizePLL(hCube.clone().applyMoves(alt.flatMap(r => r.moves)).state, 0, 2).phase).toBe('done');
    }
  });
});

interface MockMsg {
  id: number;
  kind?: 'plan' | 'alternatives';
  request: LiveRequest;
  currentRows?: PlanRow[];
}

describe('LiveGuide.cycleAlternative: original route preservation & stale-result guards', () => {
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

  function installMockWorker() {
    const inbox: { worker: MockWorker; data: MockMsg }[] = [];
    class MockWorker {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      onerror: (() => void) | null = null;
      onmessageerror: (() => void) | null = null;
      terminated = false;
      postMessage(data: MockMsg) {
        inbox.push({ worker: this, data });
      }
      terminate() {
        this.terminated = true;
      }
      reply(data: unknown) {
        if (!this.terminated) this.onmessage?.({ data });
      }
      fail() {
        if (!this.terminated) this.onerror?.();
      }
    }
    globalThis.Worker = MockWorker as unknown as typeof Worker;
    (globalThis as { window?: unknown }).window = globalThis;
    return { inbox };
  }

  it('preserves exact original optimal route at 1/N when cycling, and honors Undo back to 2/N', () => {
    vi.useFakeTimers();
    const { inbox } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "F'"]);
    const req: LiveRequest = { state: cube.toString(), goal: 'cross', trainer: false, full: false };
    const originalRows: PlanRow[] = [{ stage: 'cross', xCross: true, technique: 'xcross', moves: ['F', "U'", "R'"] }];
    const alt1: PlanRow[] = [{ stage: 'cross', moves: ["R'", 'F', "U'"] }];
    const alt2: PlanRow[] = [{ stage: 'cross', moves: ['U', 'F', "R'"] }];

    guide.sync(req, false);
    vi.advanceTimersByTime(30);
    expect(inbox.length).toBe(1);
    inbox[0]!.worker.reply({ id: inbox[0]!.data.id, kind: 'plan', rows: originalRows });
    expect(guide.rows).toEqual(originalRows);

    // First click: requests alternatives via Worker, deduplicates rapid double clicks
    guide.cycleAlternative(req);
    expect(guide.isAltLoading).toBe(true);
    guide.cycleAlternative(req); // rapid second click while loading -> ignored
    expect(inbox.length).toBe(2);
    expect(inbox[1]!.data.kind).toBe('alternatives');
    expect(inbox[1]!.data.currentRows).toEqual(originalRows);

    // Worker returns 2 distinct alternatives -> switches to 2/3 (index 1)
    inbox[1]!.worker.reply({ id: inbox[1]!.data.id, kind: 'alternatives', alternatives: [alt1, alt2] });
    expect(guide.isAltLoading).toBe(false);
    expect(guide.altCount).toBe(3);
    expect(guide.altPosition).toBe(1);
    expect(guide.rows).toEqual(alt1);

    // Advance 1 move along alt1, then Undo -> restores alt1 + ring position 2/3
    const afterOne = cube.clone().applyMove("R'");
    guide.advance("R'", afterOne.toString());
    guide.undo(cube.toString());
    expect(guide.rows).toEqual(alt1);
    expect(guide.altCount).toBe(3);
    expect(guide.altPosition).toBe(1);

    // Cycle to 3/3 -> alt2, then cycle back to 1/3 -> EXACT original X-Cross route!
    guide.cycleAlternative(req);
    expect(guide.altPosition).toBe(2);
    expect(guide.rows).toEqual(alt2);

    guide.cycleAlternative(req);
    expect(guide.altPosition).toBe(0);
    expect(guide.rows).toEqual(originalRows);
    expect(guide.rows[0]?.xCross).toBe(true);
    expect(guide.rows[0]?.technique).toBe('xcross');
    // No extra worker calls needed after ring is cached
    expect(inbox.length).toBe(2);
    guide.dispose();
  });

  it('keeps original route and reports exhausted when no distinct alternatives exist', () => {
    vi.useFakeTimers();
    const { inbox } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const cube = new Cube(3).applyMoves(['z2', 'U']);
    const req: LiveRequest = { state: cube.toString(), goal: 'pll', trainer: false, full: false };
    const orig: PlanRow[] = [{ stage: 'auf', moves: ["U'"] }];

    guide.sync(req, false);
    vi.advanceTimersByTime(30);
    inbox[0]!.worker.reply({ id: inbox[0]!.data.id, kind: 'plan', rows: orig });

    guide.cycleAlternative(req);
    inbox[1]!.worker.reply({ id: inbox[1]!.data.id, kind: 'alternatives', alternatives: [] });
    expect(guide.altExhausted).toBe(true);
    expect(guide.altStatusNotice).toBe('none');
    expect(guide.rows).toEqual(orig);
    guide.dispose();
  });

  it('keeps active route and notifies clearly when mid-sequence or recovery, without calling Worker', () => {
    vi.useFakeTimers();
    const { inbox } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const cube = new Cube(3).applyMoves(['z2', 'R', 'U']);
    const req: LiveRequest = { state: cube.toString(), goal: 'cross', trainer: false, full: false };
    const orig: PlanRow[] = [{ stage: 'cross', moves: ["U'", "R'"] }];

    guide.sync(req, false);
    vi.advanceTimersByTime(30);
    inbox[0]!.worker.reply({ id: inbox[0]!.data.id, kind: 'plan', rows: orig });

    // Follow 1 move -> now mid-sequence
    const mid = cube.clone().applyMove("U'");
    guide.advance("U'", mid.toString());
    expect(guide.following).toBe(true);

    guide.cycleAlternative({ ...req, state: mid.toString() });
    expect(inbox.length).toBe(1); // no worker call sent
    expect(guide.altStatusNotice).toBe('mid_sequence');
    expect(guide.rows).toEqual([{ stage: 'cross', moves: ["R'"] }]);
    guide.dispose();
  });

  it('discards stale alternative replies after player turn, slot/lesson change, Undo, cancelAlternatives, or worker error', () => {
    vi.useFakeTimers();
    const { inbox } = installMockWorker();
    const guide = new LiveGuide(() => {});

    const cube = new Cube(3).applyMoves(['z2', 'R', 'U']);
    const req: LiveRequest = { state: cube.toString(), goal: 'cross', trainer: false, full: false };
    const orig: PlanRow[] = [{ stage: 'cross', moves: ["U'", "R'"] }];
    const staleAlt: PlanRow[] = [{ stage: 'cross', moves: ['L', "L'", "U'", "R'"] }];

    guide.sync(req, false);
    vi.advanceTimersByTime(30);
    inbox[0]!.worker.reply({ id: inbox[0]!.data.id, kind: 'plan', rows: orig });

    // Case 1: cancelAlternatives (switching to Try Solo while loading) discards reply
    guide.cycleAlternative(req);
    const altJob1 = inbox[1]!;
    guide.cancelAlternatives();
    altJob1.worker.reply({ id: altJob1.data.id, kind: 'alternatives', alternatives: [staleAlt] });
    expect(guide.rows).toEqual(orig);
    expect(guide.altCount).toBe(0);

    // Case 2: Player turns cube while loading -> stale reply ignored
    guide.cycleAlternative(req);
    const altJob2 = inbox[2]!;
    const afterU = cube.clone().applyMove("U'");
    guide.advance("U'", afterU.toString());
    altJob2.worker.reply({ id: altJob2.data.id, kind: 'alternatives', alternatives: [staleAlt] });
    expect(guide.rows).toEqual([{ stage: 'cross', moves: ["R'"] }]);

    // Case 3: Undo back to cube, trigger alternatives, worker fails -> original route preserved & failed notice shown
    guide.undo(cube.toString());
    expect(guide.rows).toEqual(orig);
    guide.cycleAlternative(req);
    const altJob3 = inbox[3]!;
    altJob3.worker.fail();
    expect(guide.rows).toEqual(orig);
    expect(guide.isAltLoading).toBe(false);
    expect(guide.altStatusNotice).toBe('failed');
    guide.dispose();
  });
});
