import { expect, it } from 'vitest';
import { Cube, invert } from '@rubik/engine';
import { explainPLLStep, LEARNING_TRACKS, pllCaseCue, pllCaseName, UI_COPY } from '../src/coach/copy';
import { formatAufTurn, formatEquivalentAufList } from '../src/coach/oll-ui';
import { recognizePLL } from '../src/coach/pll';
import { solvePLL } from '../src/coach/pll-solver';
import {
  advancePLLPlan, buildPLLPracticeScramble, createPLLPlanState, defaultFullPLLScramble,
  generateRandomPLLPractice, PLL_AUF_CASES, PLL_CASE_GLYPH, PLL_CORNER_CASES, PLL_EDGE_CASES,
  pllMoveHighlights, shouldCarryOverToPLL,
} from '../src/coach/pll-ui';
import { isProgressRecord, PLL_CASES } from '../src/coach/protocol';
import type { PLLCase, PLLRequest, ProgressRecord } from '../src/coach/protocol';

it('unlocks 2-look PLL & AUF in Learning Hub alongside Cross, F2L, and OLL', () => {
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

it('default combined PLL scramble traverses corners -> edges -> AUF -> isSolved without extra z2', () => {
  const scramble = defaultFullPLLScramble();
  expect(scramble[0]).toBe('z2');

  const cube = new Cube(3).applyMoves(scramble);
  const userMoves: string[] = [];
  const phases: string[] = [];

  for (let i = 0; i < 3; i++) {
    const rec = recognizePLL(cube.state, 0, 2);
    expect(rec.f2lSolved).toBe(true);
    expect(rec.ollSolved).toBe(true);
    expect(cube.isSolved()).toBe(false);

    const reply = solvePLL({
      sessionId: 'pll-full', requestId: `q-${i}`, revision: i, method: 'cfop', stage: 'pll',
      targetCenter: 0, frontCenter: 2, intent: 'hint',
      scrambleMoves: scramble, userMoves: userMoves.slice(),
    });
    expect(reply.status).toBe('ready');
    if (reply.status !== 'ready') return;
    phases.push(reply.step.phase);
    cube.applyMoves(reply.step.moves);
    userMoves.push(...reply.step.moves);
  }

  expect(phases).toEqual(['corners', 'edges', 'auf']);
  expect(cube.isSolved()).toBe(true);
});

it('builds all 2 corner, 4 edge, and AUF-only practice cases with z2 included and randomized U angles', () => {
  expect(PLL_CORNER_CASES).toHaveLength(2);
  expect(PLL_EDGE_CASES).toHaveLength(4);
  expect(PLL_AUF_CASES).toEqual(['auf_only']);
  expect([...PLL_CORNER_CASES, ...PLL_EDGE_CASES].sort()).toEqual([...PLL_CASES].sort());

  let seed = 0.41;
  const rng = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };

  for (const caseId of [...PLL_CASES, 'auf_only'] as PLLCase[]) {
    expect(PLL_CASE_GLYPH[caseId]).toBeTruthy();
    const first = buildPLLPracticeScramble(caseId, { random: rng });
    expect(first.scramble[0]).toBe('z2');
    const rec = recognizePLL(new Cube(3).applyMoves(first.scramble).state, 0, 2);
    expect(rec.f2lSolved, caseId).toBe(true);
    expect(rec.ollSolved, caseId).toBe(true);
    expect(rec.caseId, caseId).toBe(caseId);

    const rerolled = buildPLLPracticeScramble(caseId, { avoidRotation: first.rotation, random: rng });
    expect(rerolled.rotation).not.toBe(first.rotation);
  }

  const randFull = generateRandomPLLPractice('full', rng);
  const fullRec = recognizePLL(new Cube(3).applyMoves(randFull.scramble).state, 0, 2);
  expect(fullRec.phase).toBe('corners');
});

it('keeps PLL guidance through M/E/S center shifts (H-perm), supports half-turn splits, and hides answers in Try Solo', () => {
  const picked = buildPLLPracticeScramble('edge_h', { rotation: 0, offset: 0 });
  const req: PLLRequest = {
    sessionId: 'pll-h', requestId: 'qh', revision: 0, method: 'cfop', stage: 'pll',
    targetCenter: 0, frontCenter: 2, intent: 'alternative',
    scrambleMoves: picked.scramble, userMoves: [],
  };
  const reply = solvePLL(req);
  expect(reply.status).toBe('ready');
  if (reply.status !== 'ready') return;
  expect(reply.alternative).toBeDefined();

  const cube = new Cube(3).applyMoves(picked.scramble);
  let plan = createPLLPlanState(reply.step, cube);
  let sawCenterShift = false;
  let testedHalfSlice = false;

  while (plan.remaining.length > 0) {
    const m = plan.remaining[0]!;
    const h = pllMoveHighlights(m, plan.focus, plan.target);
    expect(h.highlight.length).toBe(reply.step.focus.length);

    if (m === 'M2' && !testedHalfSlice) {
      testedHalfSlice = true;
      cube.applyMove('M');
      const mid = advancePLLPlan(plan, 'M', cube);
      expect(mid).toBeDefined();
      expect(mid!.remaining[0]).toBe('M');
      // Center temporarily shifted during half M2
      if (cube.state[4] !== 3) sawCenterShift = true;
      plan = mid!;
      continue;
    }

    cube.applyMove(m);
    const next = advancePLLPlan(plan, m, cube);
    expect(next).toBeDefined();
    plan = next!;
  }

  expect(testedHalfSlice).toBe(true);
  expect(sawCenterShift).toBe(true);
  expect(cube.isSolved()).toBe(true);

  // Mid-cluster Try Solo copy must NOT leak case name or remaining move count
  for (const l of ['vi', 'en'] as const) {
    const soloText = UI_COPY[l].pllStatusMidClusterSolo;
    expect(soloText).not.toContain(pllCaseName('edge_h', l));
    expect(soloText).not.toContain('6');
  }

  // Deviation returns undefined so UI re-analyzes from real state
  const baseCube = new Cube(3).applyMoves(picked.scramble);
  const freshPlan = createPLLPlanState(reply.step, baseCube);
  expect(advancePLLPlan(freshPlan, 'D', baseCube.clone().applyMove('D'))).toBeUndefined();
});

it('preserves solved cube on Continue from OLL while Hub opens practice, and validates VI/EN copy & F5 record', () => {
  const solved = new Cube(3).applyMoves(['z2']);
  expect(solved.isSolved()).toBe(true);
  expect(shouldCarryOverToPLL(solved, 0, 2, true)).toBe(true);
  expect(shouldCarryOverToPLL(solved, 0, 2, false)).toBe(false);

  const aufOnly = new Cube(3).applyMoves(buildPLLPracticeScramble('auf_only', { rotation: 1 }).scramble);
  expect(shouldCarryOverToPLL(aufOnly, 0, 2, true)).toBe(true);
  expect(shouldCarryOverToPLL(aufOnly, 0, 2, false)).toBe(true);

  const brokenOll = new Cube(3).applyMoves(['z2', ...invert("R U R' U R U2 R'")]);
  expect(shouldCarryOverToPLL(brokenOll, 0, 2, true)).toBe(false);

  const picked = buildPLLPracticeScramble('edge_z', { rotation: 0, offset: 0 });
  const reply = solvePLL({
    sessionId: 'pll-why', requestId: 'qw', revision: 0, method: 'cfop', stage: 'pll',
    targetCenter: 0, frontCenter: 2, intent: 'why',
    scrambleMoves: picked.scramble, userMoves: [],
  });
  expect(reply.status).toBe('ready');
  if (reply.status !== 'ready') return;

  const rec = recognizePLL(new Cube(3).applyMoves(picked.scramble).state, 0, 2);
  const viLines = explainPLLStep(
    reply.step,
    formatAufTurn(rec.topFace, reply.step.auf, 'vi'),
    formatEquivalentAufList(reply.step.equivalentAufs, rec.topFace, 'vi'),
    'vi',
  );
  const enLines = explainPLLStep(
    reply.step,
    formatAufTurn(rec.topFace, reply.step.auf, 'en'),
    formatEquivalentAufList(reply.step.equivalentAufs, rec.topFace, 'en'),
    'en',
  );
  expect(viLines.join(' ')).toContain(pllCaseName('edge_z', 'vi'));
  expect(enLines.join(' ')).toContain(pllCaseCue('edge_z', 'en'));

  const record: ProgressRecord = {
    version: 1, sessionId: 'pll-f5', revision: 1, profileId: 'local', lessonId: 'pll-two-look',
    method: 'cfop', targetCenter: 0, frontCenter: 2,
    scrambleMoves: picked.scramble, userMoves: ['U'], assistance: 1, completed: [],
  };
  expect(isProgressRecord(record)).toBe(true);
});
