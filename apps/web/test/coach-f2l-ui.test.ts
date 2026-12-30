import { expect, it } from 'vitest';
import { Cube, invert } from '@rubik/engine';
import { explainF2LStep, f2lCaseLabel, LEARNING_TRACKS, slotIdToName, UI_COPY } from '../src/coach/copy';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { solveF2L } from '../src/coach/f2l-solver';
import {
  activeEvidenceIndex, advanceF2LPlan, canProceedToOll, createF2LPlanState, extractF2LPairCheckpoints,
  F2L_FOUR_PRESETS, F2L_PRESETS, f2lCarryOverHistory, f2lMoveHighlights, f2lNeedsInitialZ2, f2lPieceCues,
  f2lRestartMoves, generateF2LFourPairsMoves, generateF2LPracticeMoves, isHardF2LCase, pickF2LSlot,
} from '../src/coach/f2l-ui';
import { cfopMoves } from '../src/coach/handoff';
import { isProgressRecord } from '../src/coach/protocol';
import type { F2LRequest, ProgressRecord } from '../src/coach/protocol';

it('unlocks all CFOP tracks (Cross, F2L, OLL, PLL) in Learning Hub', () => {
  const byId = Object.fromEntries(LEARNING_TRACKS.map(t => [t.id, t.active]));
  expect(byId).toEqual({
    'cfop-cross': true,
    'cfop-f2l': true,
    'cfop-f2l-four': true,
    'cfop-oll': true,
    'cfop-pll': true,
    'cfop-run': true,
    'cfop-run-xcross': true,
    'cfop-run-xxcross': true,
  });
});

it('builds valid F2L starter presets and generated practice cases with Cross solved', () => {
  for (const preset of Object.values(F2L_PRESETS)) {
    const cube = new Cube(3).applyMoves([...preset.moves, 'z2']);
    const rec = recognizeF2L(cube.state, 0);
    expect(rec.crossSolved).toBe(true);
    expect(rec.f2lSolved).toBe(false);
    if (preset.goal) {
      const slot = rec.slots.find(s => s.id === preset.goal);
      expect(slot?.solved).toBe(false);
    }
  }
  let seed = 0.17;
  const rng = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = 0; i < 10; i++) {
    const moves = generateF2LPracticeMoves(rng);
    const rec = recognizeF2L(new Cube(3).applyMoves([...moves, 'z2']).state, 0);
    expect(rec.crossSolved).toBe(true);
    expect(rec.f2lSolved).toBe(false);
  }
});

it('tracks intermediate cluster moves even when Cross is temporarily open and supports half-turn splits', () => {
  const req: F2LRequest = {
    sessionId: 'f2l-ui', requestId: 'q1', revision: 0, method: 'cfop', stage: 'f2l',
    targetCenter: 0, frontCenter: 2, intent: 'hint', preferredGoal: '0:24',
    scrambleMoves: F2L_PRESETS.slot.moves, userMoves: ['z2'],
  };
  const reply = solveF2L(req);
  expect(reply.status).toBe('ready');
  if (reply.status !== 'ready') return;

  const cube = new Cube(3).applyMoves([...req.scrambleMoves, ...req.userMoves]);
  let plan = createF2LPlanState(reply.step, cube);
  let sawTemporaryCrossBreak = false;

  for (let i = 0; i < reply.step.moves.length; i++) {
    const m = plan.remaining[0]!;
    const clusterIdx = activeEvidenceIndex(plan);
    expect(clusterIdx).toBeGreaterThanOrEqual(0);
    expect(clusterIdx).toBeLessThan(reply.step.evidence.length);

    const h = f2lMoveHighlights(m, plan.corner, plan.edge, plan.targetCorner, plan.targetEdge);
    expect(h.highlight.length).toBe(5);
    expect(h.arrowFrom.length).toBeGreaterThan(0);

    cube.applyMove(m);
    const rec = recognizeF2L(cube.state, 0);
    if (!rec.crossSolved) sawTemporaryCrossBreak = true;

    const next = advanceF2LPlan(plan, m, cube);
    expect(next).toBeDefined();
    plan = next!;
  }

  expect(sawTemporaryCrossBreak).toBe(true);
  expect(plan.remaining).toEqual([]);
  expect(recognizeF2L(cube.state, 0).crossSolved).toBe(true);
  expect(recognizeF2L(cube.state, 0).slots.find(s => s.id === '0:24')?.solved).toBe(true);

  // Deviation returns undefined
  const baseCube = new Cube(3).applyMoves([...req.scrambleMoves, ...req.userMoves]);
  const freshPlan = createF2LPlanState(reply.step, baseCube);
  const deviated = baseCube.clone().applyMove('D');
  expect(advanceF2LPlan(freshPlan, 'D', deviated)).toBeUndefined();
});

it('explains F2L evidence clusters cleanly in VI and EN and picks unsolved slots', () => {
  const req: F2LRequest = {
    sessionId: 'f2l-ui', requestId: 'q2', revision: 0, method: 'cfop', stage: 'f2l',
    targetCenter: 0, frontCenter: 2, intent: 'why', preferredGoal: '0:24',
    scrambleMoves: F2L_PRESETS.top.moves, userMoves: ['z2'],
  };
  const reply = solveF2L(req);
  expect(reply.status).toBe('ready');
  if (reply.status !== 'ready') return;

  const viLines = explainF2LStep(reply.step, 'vi');
  const enLines = explainF2LStep(reply.step, 'en');
  expect(viLines.length).toBe(reply.step.evidence.length + 1);
  expect(enLines.length).toBe(reply.step.evidence.length + 1);
  expect(viLines.join(' ')).toContain(slotIdToName('0:24', 'vi'));
  expect(enLines.join(' ')).toContain(slotIdToName('0:24', 'en'));
  expect(f2lCaseLabel('top_separate', 'vi')).toBeTruthy();
  expect(f2lCaseLabel('corner_twisted', 'en')).toBeTruthy();

  const rec = recognizeF2L(new Cube(3).applyMoves([...req.scrambleMoves, ...req.userMoves]).state, 0);
  expect(pickF2LSlot(rec, '0:24')?.id).toBe('0:24');
  // Choosing an already-solved slot falls back to an unsolved slot
  expect(pickF2LSlot(rec, '0:12')?.solved).toBe(false);
});

it('ensures the slot preset genuinely has a stuck piece and targets that slot', () => {
  const topRec = recognizeF2L(new Cube(3).applyMoves([...F2L_PRESETS.top.moves, 'z2']).state, 0);
  const topSlot = topRec.slots.find(s => s.id === F2L_PRESETS.top.goal);
  expect(topSlot?.solved).toBe(false);
  expect(topSlot?.caseType).toBe('top_separate');
  expect(topSlot?.corner.zone).toBe('top_layer');
  expect(topSlot?.edge.zone).toBe('top_layer');

  const slotRec = recognizeF2L(new Cube(3).applyMoves([...F2L_PRESETS.slot.moves, 'z2']).state, 0);
  const stuckSlot = slotRec.slots.find(s => s.id === F2L_PRESETS.slot.goal);
  expect(stuckSlot?.solved).toBe(false);
  expect(stuckSlot?.caseType).toBe('corner_in_slot');
  expect(stuckSlot?.corner.zone).toBe('other_slot');
  expect(stuckSlot?.corner.slot).not.toBeNull();
  expect(pickF2LSlot(slotRec, F2L_PRESETS.slot.goal)?.id).toBe(F2L_PRESETS.slot.goal);

  const reply = solveF2L({
    sessionId: 'f2l-slot-preset', requestId: 'q-slot', revision: 0, method: 'cfop', stage: 'f2l',
    targetCenter: 0, frontCenter: 2, intent: 'why', preferredGoal: F2L_PRESETS.slot.goal,
    scrambleMoves: F2L_PRESETS.slot.moves, userMoves: ['z2'],
  });
  expect(reply.status).toBe('ready');
  if (reply.status !== 'ready') return;
  expect(reply.step.goal).toBe(F2L_PRESETS.slot.goal);
  expect(['extract', 'pair']).toContain(reply.step.evidence[0]?.reason);
  expect(reply.step.evidence.at(-1)?.reason).toBe('insert');
});

it('freezes carried-over Cross history as F2L start so Restart, Undo, and F5 preserve Cross', () => {
  // Exact repro: F D z2 U' F' R U R' solves Cross on D
  const crossScramble = ['F', 'D'];
  const crossUserMoves = ['z2', "U'", "F'", 'R', 'U', "R'"];
  const expectedStart = new Cube(3).applyMoves([...crossScramble, ...crossUserMoves]);
  expect(recognizeF2L(expectedStart.state, 0).crossSolved).toBe(true);
  expect(recognizeF2L(expectedStart.state, 0).f2lSolved).toBe(false);

  const start = f2lCarryOverHistory(crossScramble, crossUserMoves);
  expect(start.scramble).toEqual(['F', 'D', 'z2', "U'", "F'", 'R', 'U', "R'"]);
  expect(start.moves).toEqual([]);
  expect(f2lNeedsInitialZ2(start.scramble, start.moves, 0)).toBe(false);

  // Even if the player makes F2L moves (or turns z2 as their first F2L move),
  // Restart returns [] and never reverts to F D z2.
  for (const played of [[], ['R', 'U'], ['z2']]) {
    expect(f2lNeedsInitialZ2(start.scramble, played, 0)).toBe(false);
    const restartMoves = f2lRestartMoves(start.scramble, played, 0);
    expect(restartMoves).toEqual([]);
    const afterRestart = new Cube(3).applyMoves([...start.scramble, ...restartMoves]);
    expect(afterRestart.equals(expectedStart)).toBe(true);
    expect(recognizeF2L(afterRestart.state, 0).crossSolved).toBe(true);
  }

  // F5 persistence round-trip & solver compatibility
  const record: ProgressRecord = {
    version: 1, sessionId: 'f2l-carry', revision: 1, profileId: 'local', lessonId: 'f2l-pair',
    method: 'cfop', targetCenter: 0, frontCenter: 2,
    scrambleMoves: start.scramble, userMoves: ['U'], assistance: 0, completed: [],
  };
  expect(isProgressRecord(record)).toBe(true);
  const reloaded = new Cube(3).applyMoves([...record.scrambleMoves, ...record.userMoves]);
  expect(reloaded.equals(expectedStart.clone().applyMove('U'))).toBe(true);
  expect(f2lRestartMoves(record.scrambleMoves, record.userMoves, 0)).toEqual([]);

  const reply = solveF2L({
    sessionId: 'f2l-carry', requestId: 'q-carry', revision: 0, method: 'cfop', stage: 'f2l',
    targetCenter: 0, frontCenter: 2, intent: 'hint',
    scrambleMoves: start.scramble, userMoves: start.moves,
  });
  expect(reply.status).toBe('ready');

  // Legacy / preset pre-z2 records keep ['z2'] on restart
  expect(f2lNeedsInitialZ2(F2L_PRESETS.top.moves, ['z2'], 0)).toBe(true);
  expect(f2lRestartMoves(F2L_PRESETS.top.moves, ['z2', 'U'], 0)).toEqual(['z2']);
  expect(f2lRestartMoves(F2L_PRESETS.slot.moves, ['z2'], 0)).toEqual(['z2']);
});

it('preserves exact replay for direct F2L handoff with rotations and slice moves', () => {
  const cases: { name: string; scramble: string[]; user: string[] }[] = [
    { name: 'white-up with y rotation', scramble: ['F', 'D'], user: ['y', "D'", "L'", 'F', 'D', "F'"] },
    { name: 'white-down with z2 and slice M', scramble: ['F', 'D'], user: ['z2', "U'", "F'", 'R', 'U', "R'", 'M', "M'"] },
  ];

  for (const c of cases) {
    const orig = new Cube(3).applyMoves([...c.scramble, ...c.user]);
    const normalized = cfopMoves(c.scramble, c.user);
    const start = f2lCarryOverHistory(c.scramble, normalized);
    const replayed = new Cube(3).applyMoves([...start.scramble, ...start.moves]);

    const expected = orig.state[4] === 0 ? orig.clone().applyMove('z2') : orig;
    expect(replayed.equals(expected), c.name).toBe(true);

    const rec = recognizeF2L(replayed.state, 0);
    expect(rec.crossSolved, c.name).toBe(true);
    expect(rec.f2lSolved, c.name).toBe(false);
    expect(start.moves, c.name).toEqual([]);
    expect(f2lRestartMoves(start.scramble, ['U'], 0), c.name).toEqual([]);

    const record: ProgressRecord = {
      version: 1, sessionId: 'f2l-handoff', revision: 0, profileId: 'local', lessonId: 'f2l-pair',
      method: 'cfop', targetCenter: 0, frontCenter: 2,
      scrambleMoves: start.scramble, userMoves: start.moves, assistance: 0, completed: [],
    };
    expect(isProgressRecord(record), c.name).toBe(true);

    const reply = solveF2L({
      sessionId: 'f2l-handoff', requestId: 'q-h', revision: 0, method: 'cfop', stage: 'f2l',
      targetCenter: 0, frontCenter: 2, intent: 'hint',
      scrambleMoves: start.scramble, userMoves: start.moves,
    });
    expect(reply.status, c.name).toBe('ready');
  }
});

it('builds 4-pair presets and generated scrambles with Cross solved and 0/4 slots', () => {
  for (const preset of Object.values(F2L_FOUR_PRESETS)) {
    const rec = recognizeF2L(new Cube(3).applyMoves([...preset.moves, 'z2']).state, 0);
    expect(rec.crossSolved, preset.id).toBe(true);
    expect(rec.solvedCount, preset.id).toBe(0);
    expect(canProceedToOll(rec), preset.id).toBe(false);
  }
  const hardRec = recognizeF2L(new Cube(3).applyMoves([...F2L_FOUR_PRESETS.hard.moves, 'z2']).state, 0);
  expect(hardRec.slots.filter(s => isHardF2LCase(s.caseType)).length).toBeGreaterThanOrEqual(2);

  let seed = 0.31;
  const rng = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = 0; i < 12; i++) {
    const moves = generateF2LFourPairsMoves(rng);
    const rec = recognizeF2L(new Cube(3).applyMoves([...moves, 'z2']).state, 0);
    expect(rec.crossSolved).toBe(true);
    expect(rec.solvedCount).toBe(0);
  }
});

it('solves all 4 pairs in arbitrary order with deviation recovery, tough-pair drill checkpoints, and OLL gate lock on undo', () => {
  const scramble = F2L_FOUR_PRESETS.hard.moves;
  const userMoves: string[] = ['z2'];
  const cube = new Cube(3).applyMoves([...scramble, ...userMoves]);
  const order = ['0:12', '0:45', '0:15', '0:24'];

  for (const [idx, goal] of order.entries()) {
    // Inject a deliberate deviation before the second pair and verify recovery from real state.
    if (idx === 1) {
      cube.applyMove('U');
      userMoves.push('U');
      const midRec = recognizeF2L(cube.state, 0);
      expect(midRec.crossSolved).toBe(true);
      expect(midRec.solvedCount).toBe(1);
      expect(canProceedToOll(midRec)).toBe(false);
    }

    const reply = solveF2L({
      sessionId: 'f2l-four-run', requestId: `q-${idx}`, revision: idx, method: 'cfop', stage: 'f2l',
      targetCenter: 0, frontCenter: 2, intent: 'hint', preferredGoal: goal,
      scrambleMoves: scramble, userMoves: userMoves.slice(),
    });
    expect(reply.status, goal).toBe('ready');
    if (reply.status !== 'ready') return;
    expect(reply.step.goal).toBe(goal);

    for (const m of reply.step.moves) {
      cube.applyMove(m);
      userMoves.push(m);
    }

    const rec = recognizeF2L(cube.state, 0);
    expect(rec.crossSolved, goal).toBe(true);
    expect(rec.solvedCount, goal).toBe(idx + 1);
    expect(canProceedToOll(rec), goal).toBe(idx === 3);
  }

  // F5 persistence record is valid v1 without schema changes
  const record: ProgressRecord = {
    version: 1, sessionId: 'f2l-four-run', revision: userMoves.length, profileId: 'local',
    lessonId: 'f2l-four', method: 'cfop', targetCenter: 0, frontCenter: 2,
    scrambleMoves: scramble, userMoves: userMoves.slice(), assistance: 2, completed: ['f2l-four:assisted:1'],
  };
  expect(isProgressRecord(record)).toBe(true);

  // Extract tough-pair retry checkpoints purely from replay (works identically after F5)
  const checkpoints = extractF2LPairCheckpoints(record.scrambleMoves, record.userMoves, 0);
  expect(checkpoints.map(cp => cp.slotId)).toEqual(order);
  const hardCp = checkpoints.find(cp => cp.slotId === '0:12')!;
  expect(hardCp.hard).toBe(true);
  const drillStart = f2lCarryOverHistory(record.scrambleMoves, record.userMoves.slice(0, hardCp.startMoveIndex));
  expect(drillStart.moves).toEqual([]);
  const drillRec = recognizeF2L(new Cube(3).applyMoves(drillStart.scramble).state, 0);
  expect(drillRec.crossSolved).toBe(true);
  expect(drillRec.slots.find(s => s.id === '0:12')?.solved).toBe(false);
  expect(drillRec.slots.find(s => s.id === '0:12')?.caseType).toBe(hardCp.caseType);
  expect(f2lRestartMoves(drillStart.scramble, ['U'], 0)).toEqual([]);

  // Stepping back (Undo) from 4/4 immediately re-locks OLL and recounts accurately
  const lastMove = userMoves.at(-1)!;
  cube.applyMove(invert([lastMove])[0]!);
  const afterUndo = recognizeF2L(cube.state, 0);
  expect(canProceedToOll(afterUndo)).toBe(false);
  expect(afterUndo.f2lSolved).toBe(false);
});

it('evaluates F2L corner and edge cues independently for placed-oriented, placed-misoriented and unplaced states', () => {
  const destCorner = [29, 15, 24];
  const destEdge = [12, 23];

  // 1. Both unplaced: glow on both pieces + blue dot on both targets, no twist icon.
  const bothOut = f2lPieceCues([2, 11, 20], [5, 10], destCorner, destEdge);
  expect(bothOut).toEqual({
    highlight: [2, 11, 20, 5, 10],
    target: [...destCorner, ...destEdge],
    twist: [],
  });

  // 2. Corner placed & oriented, edge unplaced: corner cues turned completely off.
  const cornerSolved = f2lPieceCues(destCorner, [5, 10], destCorner, destEdge);
  expect(cornerSolved).toEqual({
    highlight: [5, 10],
    target: destEdge,
    twist: [],
  });

  // 3. Edge placed & oriented, corner unplaced: edge cues turned completely off.
  const edgeSolved = f2lPieceCues([2, 11, 20], destEdge, destCorner, destEdge);
  expect(edgeSolved).toEqual({
    highlight: [2, 11, 20],
    target: destCorner,
    twist: [],
  });

  // 4. Corner placed but twisted, edge placed & oriented: corner gets orange glow + blue twist icon (no dot).
  const cornerTwisted = f2lPieceCues([15, 24, 29], destEdge, destCorner, destEdge);
  expect(cornerTwisted).toEqual({
    highlight: [15, 24, 29],
    target: [],
    twist: destCorner,
  });

  // 5. Edge placed but flipped, corner unplaced: edge gets orange glow + blue twist icon, corner gets glow + blue dot.
  const edgeFlipped = f2lPieceCues([2, 11, 20], [23, 12], destCorner, destEdge);
  expect(edgeFlipped).toEqual({
    highlight: [2, 11, 20, 23, 12],
    target: destCorner,
    twist: destEdge,
  });

  // 6. Both placed & oriented: all cues off.
  const bothSolved = f2lPieceCues(destCorner, destEdge, destCorner, destEdge);
  expect(bothSolved).toEqual({ highlight: [], target: [], twist: [] });

  // Verify VI/EN legend copy stays synced.
  expect(UI_COPY.vi.legendF2LPiece).toBeTruthy();
  expect(UI_COPY.vi.legendF2LSlot).toBeTruthy();
  expect(UI_COPY.en.legendF2LPiece).toBeTruthy();
  expect(UI_COPY.en.legendF2LSlot).toBeTruthy();
});
