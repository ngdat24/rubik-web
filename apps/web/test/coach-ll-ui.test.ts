import { expect, it } from 'vitest';
import { Cube } from '@rubik/engine';
import { LEARNING_TRACKS, UI_COPY } from '../src/coach/copy';
import { LL_CASES, LL_GROUPS } from '../src/coach/ll-cases';
import {
  buildLLChoices, checkLLSolved, describeLLCase, LL_STATS_KEY,
  llPreset, pickNextLLCase, recognizeLLCase, scoreLLRound, startLLRound,
} from '../src/coach/ll-trainer';
import {
  advanceLLHintChunk, applyLLGuess, canGuessLLRound, casesForLLKind, describeLLLiveAnswer,
  evaluateLLCubeStatus, groupsForLLKind, llPlanVisibility, nextLLRotation, readLLStats,
  splitLLClusters, summarizeLLStats, writeLLStats,
} from '../src/coach/ll-ui';
import { buildLivePlan } from '../src/coach/live-plan';

it('unlocks Last Layer Trainer in Learning Hub alongside all CFOP tracks', () => {
  const byId = Object.fromEntries(LEARNING_TRACKS.map(t => [t.id, t.active]));
  expect(byId['cfop-ll-trainer']).toBe(true);
  expect(byId['cfop-cross']).toBe(true);
  expect(byId['cfop-run']).toBe(true);
});

it('exposes all 57 OLL and 21 PLL cases with valid groups and VI/EN labels', () => {
  const oll = casesForLLKind('oll');
  const pll = casesForLLKind('pll');
  expect(oll).toHaveLength(57);
  expect(pll).toHaveLength(21);
  expect(oll.length + pll.length).toBe(LL_CASES.length);

  for (const kind of ['oll', 'pll'] as const) {
    const groups = groupsForLLKind(kind);
    expect(groups.length).toBeGreaterThan(2);
    for (const g of groups) {
      expect(LL_GROUPS[g]?.[0]).toBeTruthy();
      expect(LL_GROUPS[g]?.[1]).toBeTruthy();
    }
  }
});

it('rotates U angle cleanly, splits algorithm clusters without losing moves, and verifies solution from initial state', () => {
  for (const cur of [0, 1, 2, 3]) {
    const next = nextLLRotation(cur);
    expect([0, 1, 2, 3]).toContain(next);
    expect(next).not.toBe(cur);
  }

  const sune = casesForLLKind('oll').find(c => c.id === 'OLL 27')!;
  const tPerm = casesForLLKind('pll').find(c => c.id === 'PLL T')!;
  for (const item of [sune, tPerm]) {
    const setup = llPreset(item, 2, item.kind === 'pll' ? 1 : 0);
    expect(setup[0]).toBe('z2');
    const cube = new Cube(3).applyMoves(setup);
    const recognized = recognizeLLCase(cube);
    expect(recognized?.item.id).toBe(item.id);

    const clusters = splitLLClusters(recognized!.moves);
    expect(clusters.length).toBeGreaterThanOrEqual(2);
    expect(clusters.flat()).toEqual(recognized!.moves);

    cube.applyMoves(recognized!.moves);
    expect(checkLLSolved(cube, item.kind)).toBe(true);
    expect(describeLLCase(item, 'vi')).toBeTruthy();
    expect(describeLLCase(item, 'en')).toBeTruthy();
  }
});

it('summarizes LL stats separately per kind, supports weak-case review, and persists safely via LL_STATS_KEY', () => {
  const bag = new Map<string, string>();
  const mockStorage: Pick<Storage, 'getItem' | 'setItem'> = {
    getItem: k => bag.get(k) ?? null,
    setItem: (k, v) => { bag.set(k, v); },
  };
  const stats = readLLStats(mockStorage);
  expect(summarizeLLStats('oll', stats)).toEqual({
    guesses: 0, correct: 0, solved: 0, solo: 0, hints: 0, weakCount: 0,
  });
  expect(pickNextLLCase('oll', 'weak', stats)).toBeUndefined();

  const item = casesForLLKind('oll')[0]!;
  const round = startLLRound(item);
  const choices = buildLLChoices(item);
  const wrongId = choices.find(c => c.id !== item.id)!.id;

  // Wrong guess counted once, then reveal, then solve -> assisted
  scoreLLRound(round, stats, 'guess', wrongId);
  scoreLLRound(round, stats, 'guess', item.id);
  scoreLLRound(round, stats, 'reveal');
  scoreLLRound(round, stats, 'reveal');
  scoreLLRound(round, stats, 'solve');
  scoreLLRound(round, stats, 'solve');

  expect(writeLLStats(stats, mockStorage)).toBe(true);
  expect(bag.has(LL_STATS_KEY)).toBe(true);

  const reloaded = readLLStats(mockStorage);
  const ollSummary = summarizeLLStats('oll', reloaded);
  const pllSummary = summarizeLLStats('pll', reloaded);
  expect(ollSummary).toEqual({
    guesses: 1, correct: 0, solved: 1, solo: 0, hints: 1, weakCount: 1,
  });
  expect(pllSummary.guesses).toBe(0);
  expect(pickNextLLCase('oll', 'weak', reloaded)?.id).toBe(item.id);

  // Storage failure degrades cleanly to memory without throwing
  const broken: Pick<Storage, 'getItem' | 'setItem'> = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('quota'); },
  };
  expect(readLLStats(broken)).toEqual({});
  expect(writeLLStats(stats, broken)).toBe(false);
});

it('provides complete VI and EN UI copy for LL Trainer', () => {
  for (const lang of ['vi', 'en'] as const) {
    const c = UI_COPY[lang];
    expect(c.llHeading).toBeTruthy();
    expect(c.llKindOll).toBeTruthy();
    expect(c.llKindPll).toBeTruthy();
    expect(c.llHintChunkBtn(0, 3)).toBeTruthy();
    expect(c.llHintChunkBtn(3, 3)).toBeTruthy();
    expect(c.llStatusWeakEmpty('oll')).toBeTruthy();
    expect(c.llStatusWeakEmpty('pll')).toBeTruthy();
    expect(c.llGuessCorrectMsg('OLL 27')).toContain('OLL 27');
    expect(c.llGuessWrongMsg('OLL 26', 'OLL 27')).toContain('OLL 27');
    expect(c.llGuessDisabledSpecific).toBeTruthy();
    expect(c.llStatusSolvedSolo('OLL 27')).toContain('OLL 27');
    expect(c.llStatusSolvedHinted('OLL 27')).toContain('OLL 27');
  }
});

it('disables recognition scoring in specific mode and prevents re-scoring after Rotate U', () => {
  const oll27 = casesForLLKind('oll').find(c => c.id === 'OLL 27')!;
  const stats: Record<string, { guesses: number; correct: number; solved: number; solo: number; hints: number }> = {};

  // Specific mode shows case name -> guess must be disabled and never scored
  const specificRound = startLLRound(oll27);
  expect(canGuessLLRound('specific', specificRound)).toBe(false);
  expect(applyLLGuess('specific', specificRound, stats, 'OLL 27')).toBe(false);
  expect(stats['OLL 27']).toBeUndefined();

  // Mix mode scores once; keeping the same round on Rotate U prevents re-scoring the known case
  const mixRound = startLLRound(oll27);
  expect(canGuessLLRound('mix', mixRound)).toBe(true);
  expect(applyLLGuess('mix', mixRound, stats, 'OLL 27')).toBe(true);
  expect(stats['OLL 27']?.guesses).toBe(1);
  expect(stats['OLL 27']?.correct).toBe(1);

  expect(canGuessLLRound('mix', mixRound)).toBe(false);
  expect(applyLLGuess('mix', mixRound, stats, 'OLL 27')).toBe(false);
  expect(stats['OLL 27']?.guesses).toBe(1);
  expect(stats['OLL 27']?.correct).toBe(1);
});

it('tracks live solved state separately from scored state across undo/restart, allows hints after solo solve, and never scores demo', () => {
  const oll27 = casesForLLKind('oll').find(c => c.id === 'OLL 27')!;
  const setup = llPreset(oll27, 0, 0);
  const cube = new Cube(3).applyMoves(setup);
  const sol = recognizeLLCase(cube)!;
  const clusters = splitLLClusters(sol.moves);
  const stats: Record<string, { guesses: number; correct: number; solved: number; solo: number; hints: number }> = {};

  // Demo must never score a round even if cube reaches solved state
  const demoRound = startLLRound(oll27);
  const demoCube = cube.clone().applyMoves(sol.moves);
  expect(evaluateLLCubeStatus(demoCube, demoRound, stats, true)).toEqual({ liveSolved: true, statsChanged: false });
  expect(demoRound.solved).toBe(false);
  expect(stats['OLL 27']).toBeUndefined();

  // Live solo solve scores once
  const round = startLLRound(oll27);
  cube.applyMoves(sol.moves);
  expect(evaluateLLCubeStatus(cube, round, stats, false)).toEqual({ liveSolved: true, statsChanged: true });
  expect(stats['OLL 27']).toEqual({ guesses: 0, correct: 0, solved: 1, solo: 1, hints: 0 });

  // Undo / extra move breaks OLL -> liveSolved becomes false while preserving historical score
  cube.applyMove('R');
  expect(evaluateLLCubeStatus(cube, round, stats, false)).toEqual({ liveSolved: false, statsChanged: false });
  expect(stats['OLL 27']).toEqual({ guesses: 0, correct: 0, solved: 1, solo: 1, hints: 0 });

  // Restart resets cube to unsolved -> liveSolved is false and hint chunks still work without mutating solo score
  const restarted = new Cube(3).applyMoves(setup);
  expect(evaluateLLCubeStatus(restarted, round, stats, false)).toEqual({ liveSolved: false, statsChanged: false });
  const h1 = advanceLLHintChunk(round, stats, 0, clusters.length);
  expect(h1).toEqual({ chunksShown: 1, statsChanged: false });
  const h2 = advanceLLHintChunk(round, stats, h1.chunksShown, clusters.length);
  expect(h2).toEqual({ chunksShown: Math.min(2, clusters.length), statsChanged: false });
  expect(stats['OLL 27']).toEqual({ guesses: 0, correct: 0, solved: 1, solo: 1, hints: 0 });

  // Solving again after restart/undo restores liveSolved without double-scoring
  restarted.applyMoves(sol.moves);
  expect(evaluateLLCubeStatus(restarted, round, stats, false)).toEqual({ liveSolved: true, statsChanged: false });
  expect(stats['OLL 27']).toEqual({ guesses: 0, correct: 0, solved: 1, solo: 1, hints: 0 });
});

it('hides LL Trainer move sequence until hint is requested, never scores solo after hint, and separates prompt description from recovery/shifted cases in VI and EN', () => {
  const oll27 = casesForLLKind('oll').find(c => c.id === 'OLL 27')!;
  const round = startLLRound(oll27);
  const cube = new Cube(3).applyMoves(llPreset(oll27, 0, 0));
  const initialRows = buildLivePlan({ state: cube.toString(), goal: 'oll', trainer: true, full: false });
  const clusters = splitLLClusters(initialRows.flatMap(r => r.moves));

  // Before requesting hints (chunksShown = 0): plan must be completely hidden
  expect(llPlanVisibility(round, 0, false, clusters)).toEqual({ visible: false, maxMoves: 0 });

  // Request chunk 1: marks revealed (no solo credit) and reveals ONLY chunk 1 moves
  const stats: Record<string, { guesses: number; correct: number; solved: number; solo: number; hints: number }> = {};
  const h1 = advanceLLHintChunk(round, stats, 0, clusters.length);
  expect(h1.chunksShown).toBe(1);
  expect(round.revealed).toBe(true);
  expect(llPlanVisibility(round, h1.chunksShown, false, clusters)).toEqual({
    visible: true,
    maxMoves: clusters[0]!.length,
  });

  // Matching live state shows original prompt description and source
  for (const lang of ['vi', 'en'] as const) {
    const matchView = describeLLLiveAnswer(round, initialRows, false, lang);
    expect(matchView.mode).toBe('match');
    expect(matchView.source).toBe(oll27.source);
  }

  // Breaking F2L produces recovery plan: description & source must clearly indicate recovery (not original prompt's F R B L pattern)
  const broken = cube.clone().applyMoves(['R', 'F']);
  const recoveryRows = buildLivePlan({ state: broken.toString(), goal: 'oll', trainer: true, full: false });
  for (const lang of ['vi', 'en'] as const) {
    const recView = describeLLLiveAnswer(round, recoveryRows, false, lang);
    expect(recView.mode).toBe('recovery');
    expect(recView.source).not.toBe(oll27.source);
    expect(recView.desc).toContain('OLL 27');
  }

  // Shifting to a different OLL case reports the shifted case's description & source
  const shifted = cube.clone().applyMoves("F R U R' U' F'".split(' '));
  const shiftedRows = buildLivePlan({ state: shifted.toString(), goal: 'oll', trainer: true, full: false });
  expect(shiftedRows[0]?.llCaseId).toBeTruthy();
  expect(shiftedRows[0]?.llCaseId).not.toBe('OLL 27');
  for (const lang of ['vi', 'en'] as const) {
    const shiftedView = describeLLLiveAnswer(round, shiftedRows, false, lang);
    expect(shiftedView.mode).toBe('shifted');
    expect(shiftedView.desc).toContain(shiftedRows[0]!.llCaseId!);
  }

  // Completing after hint never increments solo
  const solved = cube.clone().applyMoves(initialRows.flatMap(r => r.moves));
  evaluateLLCubeStatus(solved, round, stats, false);
  expect(stats['OLL 27']).toEqual({ guesses: 0, correct: 0, solved: 1, solo: 0, hints: 1 });
  expect(llPlanVisibility(round, h1.chunksShown, true, clusters)).toEqual({ visible: false, maxMoves: 0 });
});
