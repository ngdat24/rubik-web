import { Cube } from '@rubik/engine';
import { expect, it } from 'vitest';
import {
  CFOP_RUN_LESSON_ID, CFOP_STAGES, cfopLessonFor, detectCFOPStage, generateCFOPRunScramble,
  recordCFOPCompletion, recordCFOPStageAssist, resolveCFOPActiveStage, summarizeCFOPRun,
} from '../src/coach/cfop-run';
import { solveCross } from '../src/coach/cross-solver';
import { solveF2L } from '../src/coach/f2l-solver';
import { ollPreset } from '../src/coach/oll';
import { solveOLL } from '../src/coach/oll-solver';
import { pllPreset } from '../src/coach/pll';
import { solvePLL } from '../src/coach/pll-solver';
import { isProgressRecord } from '../src/coach/protocol';
import type { CoachRequest, ProgressRecord } from '../src/coach/protocol';

function replay(seed: string): ProgressRecord {
  const scrambleMoves = generateCFOPRunScramble(seed);
  expect(generateCFOPRunScramble(seed)).toEqual(scrambleMoves);
  const run: ProgressRecord = {
    lessonId: CFOP_RUN_LESSON_ID, profileId: 'local', sessionId: seed, method: 'cfop',
    version: 1, revision: 0, targetCenter: 0, frontCenter: 2,
    scrambleMoves, userMoves: ['z2'], assistance: 0, completed: [],
  };
  const cube = new Cube(3).applyMoves(scrambleMoves).applyMoves(run.userMoves);
  expect(detectCFOPStage(cube.state)).toBe('cross');
  let previous = 0;
  // Four Cross edges, four pairs, two OLL steps, two PLL steps and AUF.
  for (let n = 0; n < 13 && !cube.isSolved(); n++) {
    const restored: unknown = JSON.parse(JSON.stringify(run));
    if (!isProgressRecord(restored)) throw new Error('Invalid round trip');
    const { method, targetCenter, frontCenter, sessionId, revision, userMoves } = restored;
    const start = new Cube(3).applyMoves(restored.scrambleMoves).applyMoves(userMoves);
    expect(start.equals(cube)).toBe(true);
    const stage = detectCFOPStage(start.state);
    if (stage === 'solved') throw new Error('Premature completion');
    const index = CFOP_STAGES.indexOf(stage);
    expect(index).toBeGreaterThanOrEqual(previous);
    previous = index;
    const request: CoachRequest = { sessionId, method, targetCenter, frontCenter, revision,
      scrambleMoves, userMoves, intent: 'hint', requestId: String(n) };
    const reply = stage === 'cross' ? solveCross(request)
      : stage === 'f2l' ? solveF2L({ ...request, stage })
        : stage === 'oll' ? solveOLL({ ...request, stage })
          : solvePLL({ ...request, stage: 'pll' });
    if (reply.status !== 'ready') throw new Error(seed + ' ' + stage + ' ' + reply.status);
    for (const move of reply.step.moves) {
      cube.applyMove(move);
      run.userMoves.push(move);
      run.revision++;
    }
    expect(cube.toString()).toBe(reply.step.after);
    run.assistance = 2;
    run.completed = recordCFOPStageAssist(run.completed, stage, run.assistance);
  }
  expect(cube.isSolved()).toBe(true);
  expect(detectCFOPStage(cube.state)).toBe('solved');
  run.completed = recordCFOPCompletion(run.completed, run.revision, run.assistance);
  return run;
}

it.each(['cfop-001', 'cfop-002', 'cfop-003'])('replays one run with all solvers through reloads: %s', seed => {
  const saved: unknown = JSON.parse(JSON.stringify(replay(seed)));
  if (!isProgressRecord(saved)) throw new Error('Invalid assisted run');
  const summary = summarizeCFOPRun('solved', saved.completed, saved.assistance);
  expect(summary.independent).toBe(false);
  expect(summary.stages[0]?.assistance).toBe(2);
  expect(summary.stages.every(s => s.status === 'done')).toBe(true);
  expect(saved.completed).toContain('cfop:assisted:' + saved.revision);
});

it('skips completed goals even in rotated holds, and distinguishes AUF from solved', () => {
  for (const hold of [[], ['x'], ['y', 'z2']]) {
    const stage = (moves: string[]) => detectCFOPStage(new Cube(3).applyMoves([...moves, ...hold]).state);
    expect(stage(['z2', 'R', 'U', "R'"])).toBe('f2l');
    expect(stage(ollPreset('edge_l'))).toBe('oll');
    expect(stage(pllPreset('edge_z'))).toBe('pll');
    expect(stage(['z2', 'U'])).toBe('auf');
    expect(stage(['z2'])).toBe('solved');
  }
  expect(CFOP_STAGES.map(cfopLessonFor)).toEqual(['cross', 'f2l-four', 'oll', 'pll', 'pll']);
});

it('keeps a verified cluster through temporary damage and re-evaluates on deviation or undo', () => {
  const cube = new Cube(3).applyMoves(pllPreset('edge_h'));
  const initial = cube.clone();
  const actual = detectCFOPStage(cube.applyMove('M2').state);
  expect(actual).toBe('cross');
  expect(resolveCFOPActiveStage(actual, 'pll')).toBe('pll');
  expect(resolveCFOPActiveStage(detectCFOPStage(cube.applyMove('R').state))).toBe('cross');
  expect(resolveCFOPActiveStage(detectCFOPStage(initial.state))).toBe('pll');
  expect(resolveCFOPActiveStage('solved', 'pll')).toBe('solved');
});

it('retains independent and assisted results through F5 without accumulating duplicate tags', () => {
  const run: ProgressRecord = { version: 1, sessionId: 'own', revision: 2, method: 'cfop',
    targetCenter: 0, frontCenter: 2, lessonId: CFOP_RUN_LESSON_ID, profileId: 'local',
    scrambleMoves: ['R'], userMoves: ["R'"], assistance: 0, completed: recordCFOPCompletion([], 2, 0) };
  const restored: unknown = JSON.parse(JSON.stringify(run));
  if (!isProgressRecord(restored)) throw new Error('Invalid solo run');
  expect(restored.completed).toEqual(['cfop:independent:2']);
  expect(summarizeCFOPRun('solved', restored.completed, restored.assistance).independent).toBe(true);
  let tags = recordCFOPStageAssist(restored.completed, 'f2l', 3);
  tags = recordCFOPStageAssist(tags, 'f2l', 1);
  tags = recordCFOPStageAssist(tags, 'oll', 0);
  const summary = summarizeCFOPRun('oll', tags, 3);
  expect(summary.stages.map(s => s.status)).toEqual(['done', 'done', 'active', 'pending', 'pending']);
  expect(summary.stages.map(s => s.assistance)).toEqual([0, 3, 0, 0, 0]);
  expect(summarizeCFOPRun('solved', [], 1).independent).toBe(false);
  expect(recordCFOPCompletion(tags, 5, 0)).toEqual(['assist:f2l:3', 'cfop:assisted:5']);
});
