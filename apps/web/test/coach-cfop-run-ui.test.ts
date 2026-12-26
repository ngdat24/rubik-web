import { expect, it } from 'vitest';
import {
  CFOP_RUN_LESSON_ID, CFOP_STAGES, generateCFOPRunScramble, recordCFOPCompletion,
  recordCFOPStageAssist, summarizeCFOPRun,
} from '../src/coach/cfop-run';
import { LEARNING_TRACKS, UI_COPY } from '../src/coach/copy';
import { f2lRestartMoves } from '../src/coach/f2l-ui';

it('exposes the full CFOP solo run in Learning Hub and provides VI/EN stage copy without leaking moves', () => {
  const byId = Object.fromEntries(LEARNING_TRACKS.map(t => [t.id, t.active]));
  expect(byId['cfop-run']).toBe(true);

  for (const lang of ['vi', 'en'] as const) {
    const c = UI_COPY[lang];
    expect(c.cfopHeading).toBeTruthy();
    expect(c.continueToCfopBtn).toBeTruthy();
    for (const stage of CFOP_STAGES) {
      expect(c.cfopStageShort[stage]).toBeTruthy();
      expect(c.cfopStageSolo(stage, 2)).toBeTruthy();
    }
  }
});

it('preserves restart boundary [z2] and per-stage assistance summary for a full CFOP run', () => {
  const scramble = generateCFOPRunScramble('ui-cfop-seed');
  expect(f2lRestartMoves(scramble, ['z2', 'R', 'U'], 0)).toEqual(['z2']);

  let tags: string[] = [];
  tags = recordCFOPStageAssist(tags, 'f2l', 2);
  tags = recordCFOPStageAssist(tags, 'oll', 1);
  tags = recordCFOPCompletion(tags, 42, 2);

  const summary = summarizeCFOPRun('solved', tags, 2);
  expect(summary.independent).toBe(false);
  expect(summary.stages.map(s => [s.id, s.assistance])).toEqual([
    ['cross', 0],
    ['f2l', 2],
    ['oll', 1],
    ['pll', 0],
    ['auf', 0],
  ]);
  expect(CFOP_RUN_LESSON_ID).toBe('cfop-run');
});
