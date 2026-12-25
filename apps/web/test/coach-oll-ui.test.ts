import { expect, it } from 'vitest';
import { Cube, invert } from '@rubik/engine';
import { explainOLLStep, LEARNING_TRACKS, ollCaseCue, ollCaseName, UI_COPY } from '../src/coach/copy';
import { F2L_FOUR_PRESETS } from '../src/coach/f2l-ui';
import { recognizeOLL } from '../src/coach/oll';
import { solveOLL } from '../src/coach/oll-solver';
import {
  advanceOLLPlan, buildOLLPracticeScramble, createOLLPlanState, formatAufTurn,
  formatEquivalentAufList, generateRandomOLLPractice, isOLLComplete, OLL_CASE_MINI_GRID,
  OLL_CORNER_CASES, OLL_EDGE_CASES, ollMoveHighlights, shouldCarryOverToOLL,
} from '../src/coach/oll-ui';
import { isProgressRecord, OLL_CASES } from '../src/coach/protocol';
import type { OLLRequest, ProgressRecord } from '../src/coach/protocol';

it('unlocks 2-look OLL in Learning Hub while keeping PLL locked', () => {
  const byId = Object.fromEntries(LEARNING_TRACKS.map(t => [t.id, t.active]));
  expect(byId['cfop-oll']).toBe(true);
  expect(byId['cfop-pll']).toBe(false);
});

it('builds all 3 edge and 7 corner practice scrambles with z2 already included and random U angles', () => {
  expect(OLL_EDGE_CASES).toHaveLength(3);
  expect(OLL_CORNER_CASES).toHaveLength(7);
  expect([...OLL_EDGE_CASES, ...OLL_CORNER_CASES].sort()).toEqual([...OLL_CASES].sort());

  let seed = 0.23;
  const rng = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };

  for (const caseId of OLL_CASES) {
    expect(OLL_CASE_MINI_GRID[caseId]).toHaveLength(9);
    const first = buildOLLPracticeScramble(caseId, { random: rng });
    expect(first.scramble[0]).toBe('z2');
    // Must NOT require an extra z2 in userMoves
    const rec = recognizeOLL(new Cube(3).applyMoves(first.scramble).state, 0, 2);
    expect(rec.f2lSolved, caseId).toBe(true);
    expect(rec.ollSolved, caseId).toBe(false);
    expect(rec.caseId, caseId).toBe(caseId);
    expect(isOLLComplete(rec), caseId).toBe(false);

    const rerolled = buildOLLPracticeScramble(caseId, { avoidAuf: first.auf, random: rng });
    expect(rerolled.auf).not.toBe(first.auf);
  }

  const randEdge = generateRandomOLLPractice('edges', rng);
  expect(OLL_EDGE_CASES).toContain(randEdge.caseId);
  const randCorner = generateRandomOLLPractice('corners', rng);
  expect(OLL_CORNER_CASES).toContain(randCorner.caseId);
  const randAll = generateRandomOLLPractice('all', rng);
  expect(OLL_CASES).toContain(randAll.caseId);
});

it('tracks intermediate OLL moves even while F2L is temporarily open, supports half-turn splits and deviation recovery', () => {
  const picked = buildOLLPracticeScramble('corner_sune', { auf: 2 });
  const req: OLLRequest = {
    sessionId: 'oll-ui', requestId: 'q1', revision: 0, method: 'cfop', stage: 'oll',
    targetCenter: 0, frontCenter: 2, intent: 'hint',
    scrambleMoves: picked.scramble, userMoves: [],
  };
  const reply = solveOLL(req);
  expect(reply.status).toBe('ready');
  if (reply.status !== 'ready') return;

  const cube = new Cube(3).applyMoves(picked.scramble);
  let plan = createOLLPlanState(reply.step, cube);
  let sawTempF2LOpen = false;
  let testedHalfTurn = false;

  while (plan.remaining.length > 0) {
    const m = plan.remaining[0]!;
    const h = ollMoveHighlights(m, plan.focus, plan.target);
    expect(h.highlight.length).toBe(reply.step.focus.length);

    if (m.endsWith('2') && !testedHalfTurn) {
      testedHalfTurn = true;
      const half = m[0]!;
      cube.applyMove(half);
      const mid = advanceOLLPlan(plan, half, cube);
      expect(mid).toBeDefined();
      expect(mid!.remaining[0]).toBe(half);
      plan = mid!;
      continue;
    }

    cube.applyMove(m);
    const rec = recognizeOLL(cube.state, 0, 2);
    if (!rec.f2lSolved) sawTempF2LOpen = true;

    const next = advanceOLLPlan(plan, m, cube);
    expect(next).toBeDefined();
    plan = next!;
  }

  expect(sawTempF2LOpen).toBe(true);
  expect(testedHalfTurn).toBe(true);
  const doneRec = recognizeOLL(cube.state, 0, 2);
  expect(isOLLComplete(doneRec)).toBe(true);

  // Stepping back 1 move re-opens OLL so completion becomes false
  cube.applyMove(invert([reply.step.moves.at(-1)!])[0]!);
  expect(isOLLComplete(recognizeOLL(cube.state, 0, 2))).toBe(false);

  // Deviation returns undefined so UI re-analyzes from real state
  const baseCube = new Cube(3).applyMoves(picked.scramble);
  const freshPlan = createOLLPlanState(reply.step, baseCube);
  expect(advanceOLLPlan(freshPlan, 'D', baseCube.clone().applyMove('D'))).toBeUndefined();
});

it('formats VI/EN explanations, equivalent U angles, and valid v1 F5 progress records', () => {
  const picked = buildOLLPracticeScramble('corner_h', { auf: 1 });
  const reply = solveOLL({
    sessionId: 'oll-why', requestId: 'q2', revision: 0, method: 'cfop', stage: 'oll',
    targetCenter: 0, frontCenter: 2, intent: 'alternative',
    scrambleMoves: picked.scramble, userMoves: [],
  });
  expect(reply.status).toBe('ready');
  if (reply.status !== 'ready') return;
  expect(reply.alternative).toBeDefined();

  const rec = recognizeOLL(new Cube(3).applyMoves(picked.scramble).state, 0, 2);
  const aufVi = formatAufTurn(rec.topFace, reply.step.auf, 'vi');
  const equivVi = formatEquivalentAufList(reply.step.equivalentAufs, rec.topFace, 'vi');
  const equivEn = formatEquivalentAufList(reply.step.equivalentAufs, rec.topFace, 'en');
  expect(equivVi.split(' · ')).toHaveLength(2);
  expect(equivEn.split(' · ')).toHaveLength(2);

  const viLines = explainOLLStep(reply.step, aufVi, equivVi, 'vi');
  const enLines = explainOLLStep(reply.step, formatAufTurn(rec.topFace, reply.step.auf, 'en'), equivEn, 'en');
  expect(viLines.length).toBeGreaterThanOrEqual(3);
  expect(enLines.length).toBeGreaterThanOrEqual(3);
  expect(viLines.join(' ')).toContain(ollCaseName('corner_h', 'vi'));
  expect(enLines.join(' ')).toContain(ollCaseCue('corner_h', 'en'));

  const record: ProgressRecord = {
    version: 1, sessionId: 'oll-f5', revision: 1, profileId: 'local', lessonId: 'oll-two-look',
    method: 'cfop', targetCenter: 0, frontCenter: 2,
    scrambleMoves: picked.scramble, userMoves: ['U'], assistance: 1, completed: [],
  };
  expect(isProgressRecord(record)).toBe(true);
});

it('preserves solved cube on Continue to OLL while letting Learning Hub open a fresh practice case', () => {
  // Repro 1: solve full cube by inverting 4-pair F2L preset
  const scramble = F2L_FOUR_PRESETS.balanced.moves;
  const solvedCube = new Cube(3).applyMoves([...scramble, 'z2', ...invert([...scramble, 'z2'])]);
  expect(solvedCube.isSolved()).toBe(true);
  // Clicking coach-next-oll (keepSolvedCube = true) preserves the solved cube instead of replacing with edge_l
  expect(shouldCarryOverToOLL(solvedCube, 0, 2, true)).toBe(true);
  // Entering directly from Learning Hub (keepSolvedCube = false) opens a fresh OLL case to practice
  expect(shouldCarryOverToOLL(solvedCube, 0, 2, false)).toBe(false);

  // An OLL-skipped state (F2L + OLL solved, only U/PLL left) also carries over from Continue, opens fresh from Hub
  const ollSkipped = new Cube(3).applyMoves(['z2', 'U']);
  expect(ollSkipped.isSolved()).toBe(false);
  expect(shouldCarryOverToOLL(ollSkipped, 0, 2, true)).toBe(true);
  expect(shouldCarryOverToOLL(ollSkipped, 0, 2, false)).toBe(false);

  // An unfinished OLL state with F2L solved carries over in both paths
  const pendingOll = new Cube(3).applyMoves(buildOLLPracticeScramble('corner_sune', { auf: 0 }).scramble);
  expect(shouldCarryOverToOLL(pendingOll, 0, 2, true)).toBe(true);
  expect(shouldCarryOverToOLL(pendingOll, 0, 2, false)).toBe(true);

  // Broken F2L never carries over
  const brokenF2L = new Cube(3).applyMoves(['z2', 'R']);
  expect(shouldCarryOverToOLL(brokenF2L, 0, 2, true)).toBe(false);
  expect(shouldCarryOverToOLL(brokenF2L, 0, 2, false)).toBe(false);
});

it('does not leak case name or remaining move count when switching to Try Solo mid-OLL cluster', () => {
  // Repro 2: corner_sune at Level 2, apply first R (F2L temporarily open), switch to Try Solo (assistance = 0)
  const picked = buildOLLPracticeScramble('corner_sune', { auf: 0 });
  const reply = solveOLL({
    sessionId: 'oll-solo-mid', requestId: 'q-solo', revision: 0, method: 'cfop', stage: 'oll',
    targetCenter: 0, frontCenter: 2, intent: 'hint',
    scrambleMoves: picked.scramble, userMoves: [],
  });
  expect(reply.status).toBe('ready');
  if (reply.status !== 'ready') return;

  const cube = new Cube(3).applyMoves(picked.scramble);
  const plan0 = createOLLPlanState(reply.step, cube);
  const firstMove = plan0.remaining[0]!;
  expect(firstMove).toBe('R');
  cube.applyMove(firstMove);
  const plan1 = advanceOLLPlan(plan0, firstMove, cube);
  expect(plan1).toBeDefined();
  expect(plan1!.completedCount).toBe(1);
  expect(recognizeOLL(cube.state, 0, 2).f2lSolved).toBe(false);

  // Solo mid-cluster copy in VI and EN must NOT reveal case name or remaining move count
  for (const l of ['vi', 'en'] as const) {
    const soloText = UI_COPY[l].ollStatusMidClusterSolo;
    expect(soloText).not.toContain('Sune');
    expect(soloText).not.toContain(String(plan1!.remaining.length));
  }

  // Re-enabling Level 2 can still advance the preserved plan cleanly to completion
  let cur = plan1!;
  while (cur.remaining.length > 0) {
    const m = cur.remaining[0]!;
    cube.applyMove(m);
    const next = advanceOLLPlan(cur, m, cube);
    expect(next).toBeDefined();
    cur = next!;
  }
  expect(isOLLComplete(recognizeOLL(cube.state, 0, 2))).toBe(true);
});
