import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { crossSolved, Cube } from '@rubik/engine';
import { detectCFOPStage } from '../src/coach/cfop-run.js';
import { recognizeF2L } from '../src/coach/f2l-recognition.js';
import {
  F2L_FOUR_PRESETS, F2L_PRESETS, f2lCarryOverHistory, f2lRestartMoves,
} from '../src/coach/f2l-ui.js';
import {
  generateLiveCFOPRunScramble, generateLiveCrossScramble, generateLiveF2LFourScramble,
  generateLiveF2LPracticeScramble, generateLiveOLLPracticeScramble, generateLivePLLPracticeScramble,
  hasSessionProgress, isLegacyCrossFDScramble, isUntouchedLegacySampleRecord, isUsableHandoff,
  sameMoveSequence,
} from '../src/coach/live-scrambles.js';
import { newCoachSessionId } from '../src/coach/handoff.js';
import { pickNextLLCase } from '../src/coach/ll-trainer.js';
import { recognizeOLL } from '../src/coach/oll.js';
import { buildOLLPracticeScramble } from '../src/coach/oll-ui.js';
import { recognizePLL } from '../src/coach/pll.js';
import { defaultFullPLLScramble } from '../src/coach/pll-ui.js';
import type { ProgressRecord } from '../src/coach/protocol.js';

function makeRng(initial = 0.23): () => number {
  let seed = initial;
  return () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
}

function makeRecord(overrides: Partial<ProgressRecord>): ProgressRecord {
  return {
    version: 1,
    sessionId: 'sess-1',
    revision: 0,
    profileId: 'local',
    lessonId: 'cross-white',
    method: 'cfop',
    targetCenter: 0,
    frontCenter: 2,
    scrambleMoves: ['R', 'U', 'F', 'D', "L'"],
    userMoves: ['z2'],
    assistance: 0,
    completed: [],
    ...overrides,
  };
}

describe('Coach live scrambles & legacy sample filtering', () => {
  it('generates valid live scrambles for Cross, F2L 1/4, OLL, PLL, CFOP and LL Trainer without fixed starters', () => {
    let seedCount = 0;
    const nextSeed = () => `live-seed-${++seedCount}`;
    const rng = makeRng(0.41);

    // Cross: unsolved after z2, never legacy F D
    const cross = generateLiveCrossScramble(undefined, nextSeed);
    const crossCube = new Cube(3).applyMoves([...cross, 'z2']);
    expect(crossSolved(crossCube.state, 3)).toBe(false);
    expect(isLegacyCrossFDScramble(cross)).toBe(false);

    // F2L 1 pair: Cross solved, at least 1 unsolved pair, not legacy top preset
    const f2lOne = generateLiveF2LPracticeScramble(undefined, rng);
    const f2lOneRec = recognizeF2L(new Cube(3).applyMoves([...f2lOne, 'z2']).state, 0);
    expect(f2lOneRec.crossSolved).toBe(true);
    expect(f2lOneRec.f2lSolved).toBe(false);
    expect(sameMoveSequence(f2lOne, F2L_PRESETS.top.moves)).toBe(false);

    // F2L 4 pairs: ALWAYS Cross solved and 0/4 slots solved across 20 generations
    for (let i = 0; i < 20; i++) {
      const f2lFour = generateLiveF2LFourScramble(undefined, rng);
      const rec = recognizeF2L(new Cube(3).applyMoves([...f2lFour, 'z2']).state, 0);
      expect(rec.crossSolved).toBe(true);
      expect(rec.solvedCount).toBe(0);
      expect(sameMoveSequence(f2lFour, F2L_FOUR_PRESETS.balanced.moves)).toBe(false);
    }

    // OLL: F2L solved, OLL unsolved, not hardcoded edge_l AUF 1 starter
    const legacyOll = buildOLLPracticeScramble('edge_l', { auf: 1 }).scramble;
    const oll = generateLiveOLLPracticeScramble(undefined, undefined, rng);
    const ollRec = recognizeOLL(new Cube(3).applyMoves(oll.scramble).state, 0, 2);
    expect(ollRec.f2lSolved).toBe(true);
    expect(ollRec.ollSolved).toBe(false);
    expect(sameMoveSequence(oll.scramble, legacyOll)).toBe(false);

    // PLL: F2L + OLL solved, corners phase, not defaultFullPLLScramble starter
    const legacyPll = defaultFullPLLScramble();
    const pll = generateLivePLLPracticeScramble(undefined, rng);
    const pllRec = recognizePLL(new Cube(3).applyMoves(pll.scramble).state, 0, 2);
    expect(pllRec.f2lSolved).toBe(true);
    expect(pllRec.ollSolved).toBe(true);
    expect(pllRec.phase).toBe('corners');
    expect(sameMoveSequence(pll.scramble, legacyPll)).toBe(false);

    // CFOP full run starts at Cross stage
    const cfop = generateLiveCFOPRunScramble(undefined, nextSeed);
    expect(detectCFOPStage(new Cube(3).applyMoves([...cfop, 'z2']).state)).toBe('cross');

    // LL Trainer mix mode picks varied cases rather than a fixed starter
    const llPicks = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const picked = pickNextLLCase('oll', 'mix', {}, undefined, undefined, rng);
      if (picked) llPicks.add(picked.id);
    }
    expect(llPicks.size).toBeGreaterThan(2);
  });

  it('always changes the scramble on New Scramble while Restart preserves the current scramble', () => {
    let seedCount = 0;
    const nextSeed = () => `new-seed-${++seedCount}`;
    const rng = makeRng(0.67);

    const c1 = generateLiveCrossScramble(undefined, nextSeed);
    const c2 = generateLiveCrossScramble(c1, nextSeed);
    expect(sameMoveSequence(c1, c2)).toBe(false);

    const f1 = generateLiveF2LPracticeScramble(undefined, rng);
    const f2 = generateLiveF2LPracticeScramble(f1, rng);
    expect(sameMoveSequence(f1, f2)).toBe(false);

    const f4a = generateLiveF2LFourScramble(undefined, rng);
    const f4b = generateLiveF2LFourScramble(f4a, rng);
    expect(sameMoveSequence(f4a, f4b)).toBe(false);
    expect(recognizeF2L(new Cube(3).applyMoves([...f4b, 'z2']).state, 0).solvedCount).toBe(0);

    const o1 = generateLiveOLLPracticeScramble(undefined, undefined, rng);
    const o2 = generateLiveOLLPracticeScramble(o1.scramble, { caseId: o1.caseId, auf: o1.auf }, rng);
    expect(sameMoveSequence(o1.scramble, o2.scramble)).toBe(false);

    const p1 = generateLivePLLPracticeScramble(undefined, rng);
    const p2 = generateLivePLLPracticeScramble(p1.scramble, rng);
    expect(sameMoveSequence(p1.scramble, p2.scramble)).toBe(false);

    const r1 = generateLiveCFOPRunScramble(undefined, nextSeed);
    const r2 = generateLiveCFOPRunScramble(r1, nextSeed);
    expect(sameMoveSequence(r1, r2)).toBe(false);

    // Restart preserves exact pre-z2 vs carried-over starting boundary without regenerating
    expect(f2lRestartMoves(f4a, ['z2', 'R', 'U'], 0)).toEqual(['z2']);
    const carried = f2lCarryOverHistory(c1, ['z2', 'R', 'U']);
    expect(f2lRestartMoves(carried.scramble, ['U'], 0)).toEqual([]);
  });

  it('skips untouched legacy F D and F D z2 carry-over samples without mistaking real short scrambles or practiced sessions', () => {
    // Untouched legacy Cross F D (CFOP and beginner)
    expect(isUntouchedLegacySampleRecord(makeRecord({ scrambleMoves: ['F', 'D'], userMoves: ['z2'] }))).toBe(true);
    expect(isUntouchedLegacySampleRecord(makeRecord({ method: 'beginner', scrambleMoves: ['F', 'D'], userMoves: [] }))).toBe(true);

    // Exact screenshot scenario: untouched carry-over F D z2 F' in F2L 4 pairs (3/4 solved)
    const carriedFd = makeRecord({
      lessonId: 'f2l-four',
      scrambleMoves: ['F', 'D', 'z2', "F'"],
      userMoves: [],
      revision: 0,
    });
    const carriedRec = recognizeF2L(new Cube(3).applyMoves(carriedFd.scrambleMoves).state, 0);
    expect(carriedRec.crossSolved).toBe(true);
    expect(carriedRec.solvedCount).toBe(3);
    expect(isUntouchedLegacySampleRecord(carriedFd)).toBe(true);

    // Untouched legacy F2L 1, F2L 4, OLL, PLL starters
    expect(isUntouchedLegacySampleRecord(makeRecord({
      lessonId: 'f2l-pair', scrambleMoves: F2L_PRESETS.top.moves, userMoves: ['z2'],
    }))).toBe(true);
    expect(isUntouchedLegacySampleRecord(makeRecord({
      lessonId: 'f2l-four', scrambleMoves: F2L_FOUR_PRESETS.balanced.moves, userMoves: ['z2'],
    }))).toBe(true);
    expect(isUntouchedLegacySampleRecord(makeRecord({
      lessonId: 'oll-two-look', scrambleMoves: buildOLLPracticeScramble('edge_l', { auf: 1 }).scramble, userMoves: [],
    }))).toBe(true);
    expect(isUntouchedLegacySampleRecord(makeRecord({
      lessonId: 'pll-two-look', scrambleMoves: defaultFullPLLScramble(), userMoves: [],
    }))).toBe(true);

    // Real short scrambles (length 2!) must NEVER be classified as legacy samples
    for (const shortReal of [['R', 'U'], ['F', "U'"], ['D', 'F']]) {
      expect(isLegacyCrossFDScramble(shortReal)).toBe(false);
      expect(isUntouchedLegacySampleRecord(makeRecord({
        scrambleMoves: shortReal, userMoves: ['z2'], revision: 0,
      }))).toBe(false);
    }

    // Any real learner progress (including a wrong move!) must be preserved even on old F D
    const wrongMoveOnCross = makeRecord({
      scrambleMoves: ['F', 'D'], userMoves: ['z2', 'R'], revision: 1,
    });
    expect(hasSessionProgress(wrongMoveOnCross)).toBe(true);
    expect(isUntouchedLegacySampleRecord(wrongMoveOnCross)).toBe(false);

    const wrongMoveOnCarry = makeRecord({
      lessonId: 'f2l-four', scrambleMoves: ['F', 'D', 'z2', "F'"], userMoves: ['D'], revision: 1, assistance: 2,
    });
    expect(hasSessionProgress(wrongMoveOnCarry)).toBe(true);
    expect(isUntouchedLegacySampleRecord(wrongMoveOnCarry)).toBe(false);

    const wrongMoveOnPreset = makeRecord({
      lessonId: 'f2l-four', scrambleMoves: F2L_FOUR_PRESETS.balanced.moves, userMoves: ['z2', "U'"], revision: 1,
    });
    expect(hasSessionProgress(wrongMoveOnPreset)).toBe(true);
    expect(isUntouchedLegacySampleRecord(wrongMoveOnPreset)).toBe(false);

    // Manual z2 pressed by the learner in a scramble that already includes z2 counts as a real move
    const manualZ2OnCarry = makeRecord({
      lessonId: 'f2l-four', scrambleMoves: ['F', 'D', 'z2', "F'"], userMoves: ['z2'], revision: 1,
    });
    expect(hasSessionProgress(manualZ2OnCarry)).toBe(true);
    expect(isUntouchedLegacySampleRecord(manualZ2OnCarry)).toBe(false);

    const manualZ2OnOll = makeRecord({
      lessonId: 'oll-two-look', scrambleMoves: buildOLLPracticeScramble('edge_l', { auf: 1 }).scramble, userMoves: ['z2'],
    });
    expect(hasSessionProgress(manualZ2OnOll)).toBe(true);
    expect(isUntouchedLegacySampleRecord(manualZ2OnOll)).toBe(false);

    // Completed results must always be preserved
    const completedLegacy = makeRecord({
      lessonId: 'f2l-four', scrambleMoves: ['F', 'D', 'z2', "F'"], userMoves: [], completed: ['f2l-four'], revision: 1, assistance: 2,
    });
    expect(hasSessionProgress(completedLegacy)).toBe(true);
    expect(isUntouchedLegacySampleRecord(completedLegacy)).toBe(false);

    // Viewing hints alone (assistance/revision increased, no real moves, no completions)
    // must NOT lock in a legacy sample on reload
    const hintOnlyCarryRepro = makeRecord({
      lessonId: 'f2l-four',
      scrambleMoves: ['F', 'D', 'z2', "F'"],
      userMoves: [],
      completed: [],
      assistance: 2,
      revision: 1,
    });
    expect(recognizeF2L(new Cube(3).applyMoves(hintOnlyCarryRepro.scrambleMoves).state, 0).solvedCount).toBe(3);
    expect(hasSessionProgress(hintOnlyCarryRepro)).toBe(false);
    expect(isUntouchedLegacySampleRecord(hintOnlyCarryRepro)).toBe(true);

    const hintOnlyPreset = makeRecord({
      lessonId: 'f2l-four',
      scrambleMoves: F2L_FOUR_PRESETS.balanced.moves,
      userMoves: ['z2'],
      completed: [],
      assistance: 2,
      revision: 1,
    });
    expect(hasSessionProgress(hintOnlyPreset)).toBe(false);
    expect(isUntouchedLegacySampleRecord(hintOnlyPreset)).toBe(true);

    // Real scrambles with hints viewed (and no moves yet) are still preserved
    const hintOnlyRealScramble = makeRecord({
      lessonId: 'f2l-four',
      scrambleMoves: ['R', 'U', "R'", 'F', "U'", "F'"],
      userMoves: ['z2'],
      completed: [],
      assistance: 2,
      revision: 1,
    });
    expect(hasSessionProgress(hintOnlyRealScramble)).toBe(false);
    expect(isUntouchedLegacySampleRecord(hintOnlyRealScramble)).toBe(false);
  });

  it('keeps new sessions even when their moves match a retired starter', () => {
    const sessionId = newCoachSessionId();
    for (const scrambleMoves of [['F', 'D'], ['F', 'D', 'z2', "F'"]]) {
      expect(isLegacyCrossFDScramble(scrambleMoves, sessionId)).toBe(false);
      expect(isUntouchedLegacySampleRecord(makeRecord({ sessionId, scrambleMoves }))).toBe(false);
    }
    const oll = makeRecord({
      sessionId, lessonId: 'oll-two-look', userMoves: [],
      scrambleMoves: buildOLLPracticeScramble('edge_l', { auf: 1 }).scramble,
    });
    expect(isUntouchedLegacySampleRecord(oll)).toBe(false);
  });

  it('validates real 3x3 Home handoffs and rejects solved/empty handoffs', () => {
    expect(isUsableHandoff({ version: 1, sessionId: 'h1', scrambleMoves: ['R', 'U', "F'"], userMoves: [] })).toBe(true);
    expect(isUsableHandoff({ version: 1, sessionId: 'h2', scrambleMoves: ['R', 'U'], userMoves: ["U'", "R'"] })).toBe(true);
    expect(isUsableHandoff({ version: 1, sessionId: 'h3', scrambleMoves: [], userMoves: ['R', 'U'] })).toBe(true);
    expect(isUsableHandoff({ version: 1, sessionId: 'h4', scrambleMoves: [], userMoves: [] })).toBe(false);
    expect(isUsableHandoff({ version: 1, sessionId: 'h5', scrambleMoves: [], userMoves: ['R', "R'"] })).toBe(false);
    expect(isUsableHandoff({ version: 1, sessionId: 'h6', scrambleMoves: ['R', "R'"], userMoves: [] })).toBe(false);
    expect(isUsableHandoff(undefined)).toBe(false);
  });

  it('keeps learn.html free of initial sample scramble text and learn.ts free of F D / preset starters', () => {
    const html = readFileSync(resolve(process.cwd(), 'learn.html'), 'utf8');
    expect(html).toContain('<code id="scramble-display" class="scramble-code"></code>');
    expect(html).not.toMatch(/scramble-display[^>]*>[^<]+</);

    const learnTs = readFileSync(resolve(process.cwd(), 'src/learn.ts'), 'utf8');
    expect(learnTs).not.toMatch(/\['F',\s*'D'\]/);
    expect(learnTs).not.toContain('F2L_PRESETS');
    expect(learnTs).not.toContain('F2L_FOUR_PRESETS');
    expect(learnTs).not.toContain('defaultFullPLLScramble');
  });
});
