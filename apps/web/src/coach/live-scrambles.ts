import { crossSolved, Cube, scrambleAt } from '@rubik/engine';
import { newId } from '../id.js';
import { generateCFOPRunScramble } from './cfop-run.js';
import { recognizeF2L } from './f2l-recognition.js';
import {
  F2L_FOUR_PRESETS, F2L_PRESETS, generateF2LFourPairsMoves, generateF2LPracticeMoves,
} from './f2l-ui.js';
import { isLiveSession, type CoachHandoff } from './handoff.js';
import { buildOLLPracticeScramble, generateRandomOLLPractice } from './oll-ui.js';
import { defaultFullPLLScramble, generateRandomPLLPractice } from './pll-ui.js';
import type { OLLCase, ProgressRecord } from './protocol.js';

const LEGACY_CROSS_FD = ['F', 'D'] as const;
const LEGACY_OLL_STARTER = buildOLLPracticeScramble('edge_l', { auf: 1 }).scramble;
const LEGACY_PLL_STARTER = defaultFullPLLScramble();
const CROSS_FALLBACK_A = ['R', 'U', 'F', 'D', "L'"];
const CROSS_FALLBACK_B = ['U', 'R', 'B', "D'", 'L'];

export function sameMoveSequence(a: readonly string[], b: readonly string[] | undefined): boolean {
  return Boolean(b && a.length === b.length && a.every((m, i) => m === b[i]));
}

function whiteFaceIndex(cube: Cube, targetCenter = 0): number {
  return [0, 1, 2, 3, 4, 5].find(face => cube.state[face * 9 + 4] === targetCenter) ?? 0;
}

/**
 * Matches the old hardcoded Cross starter `['F', 'D']` or a carry-over frozen
 * directly from it (`['F', 'D', 'z2', ...]`, e.g. `F D z2 F'` into F2L 4 pairs).
 * Never matches real random scrambles (which never contain `z2`) or short real
 * scrambles like `['R', 'U']`.
 */
export function isLegacyCrossFDScramble(scramble: readonly string[], sessionId?: string): boolean {
  if (sessionId && isLiveSession(sessionId)) return false;
  if (sameMoveSequence(scramble, LEGACY_CROSS_FD)) return true;
  return scramble.length > 2 && scramble[0] === 'F' && scramble[1] === 'D' && scramble[2] === 'z2';
}

/**
 * Whether a saved Coach session has real learner progress: at least one
 * completed goal or at least one real user move (including wrong moves, and
 * including a manual `z2` when the scramble already contains `z2` or in
 * beginner mode). Viewing hints (`assistance`) or metadata saves (`revision`)
 * alone do NOT count as real progress.
 */
export function hasSessionProgress(record: ProgressRecord): boolean {
  if (record.completed.length > 0) return true;
  if (record.userMoves.length === 0) return false;
  if (
    record.method !== 'beginner'
    && record.userMoves.length === 1
    && record.userMoves[0] === 'z2'
    && !record.scrambleMoves.includes('z2')
  ) {
    return false;
  }
  return true;
}

/**
 * Returns true ONLY when a saved record is an untouched legacy hardcoded starter
 * (Cross `F D`, carry-over `F D z2 ...`, or old F2L/OLL/PLL default presets)
 * with no completed goals and no real user moves (even if hints/`assistance`
 * or `revision` increased). Real scrambles (even short ones) and any session
 * with real moves or completions return false.
 */
export function isUntouchedLegacySampleRecord(record: ProgressRecord): boolean {
  if (isLiveSession(record.sessionId) || hasSessionProgress(record)) return false;
  const { scrambleMoves, lessonId } = record;
  if (isLegacyCrossFDScramble(scrambleMoves)) return true;
  if (lessonId === 'f2l-pair' && sameMoveSequence(scrambleMoves, F2L_PRESETS.top.moves)) return true;
  if (lessonId === 'f2l-four' && sameMoveSequence(scrambleMoves, F2L_FOUR_PRESETS.balanced.moves)) return true;
  if (lessonId === 'oll-two-look' && sameMoveSequence(scrambleMoves, LEGACY_OLL_STARTER)) return true;
  if (lessonId === 'pll-two-look' && sameMoveSequence(scrambleMoves, LEGACY_PLL_STARTER)) return true;
  return false;
}

/**
 * Whether a Home 3x3 handoff represents a real, non-solved scramble or state
 * worth carrying into AI Coach.
 */
export function isUsableHandoff(handoff: CoachHandoff | undefined): handoff is CoachHandoff {
  if (!handoff) return false;
  if (handoff.scrambleMoves.length === 0 && handoff.userMoves.length === 0) return false;
  try {
    const atScramble = new Cube(3).applyMoves(handoff.scrambleMoves);
    if (!atScramble.isSolved()) return true;
    if (handoff.userMoves.length > 0) {
      return !atScramble.applyMoves(handoff.userMoves).isSolved();
    }
    return false;
  } catch {
    return false;
  }
}

export function generateLiveCrossScramble(
  avoidScramble?: readonly string[],
  seedFn: () => string = newId,
): string[] {
  for (let i = 0; i < 32; i++) {
    const moves = scrambleAt(seedFn(), 3, i);
    if (isLegacyCrossFDScramble(moves) || sameMoveSequence(moves, avoidScramble)) continue;
    const cube = new Cube(3).applyMoves(moves);
    cube.applyMove('z2');
    if (!crossSolved(cube.state, whiteFaceIndex(cube))) return moves;
  }
  return sameMoveSequence(CROSS_FALLBACK_A, avoidScramble)
    ? CROSS_FALLBACK_B.slice()
    : CROSS_FALLBACK_A.slice();
}

export function generateLiveF2LPracticeScramble(
  avoidScramble?: readonly string[],
  random: () => number = Math.random,
): string[] {
  let fallback: string[] | undefined;
  for (let i = 0; i < 16; i++) {
    const moves = generateF2LPracticeMoves(random);
    fallback ??= moves;
    if (sameMoveSequence(moves, avoidScramble)) continue;
    if (!avoidScramble && sameMoveSequence(moves, F2L_PRESETS.top.moves)) continue;
    return moves;
  }
  return fallback ?? generateF2LPracticeMoves(random);
}

/** Generate a fresh 4-pair F2L scramble with Cross solved and 0/4 slots solved. */
export function generateLiveF2LFourScramble(
  avoidScramble?: readonly string[],
  random: () => number = Math.random,
): string[] {
  let fallback: string[] | undefined;
  for (let i = 0; i < 16; i++) {
    const moves = generateF2LFourPairsMoves(random);
    const rec = recognizeF2L(new Cube(3).applyMoves([...moves, 'z2']).state, 0);
    if (!rec.crossSolved || rec.solvedCount !== 0) continue;
    fallback ??= moves;
    if (sameMoveSequence(moves, avoidScramble)) continue;
    if (!avoidScramble && sameMoveSequence(moves, F2L_FOUR_PRESETS.balanced.moves)) continue;
    return moves;
  }
  return fallback ?? generateF2LFourPairsMoves(random);
}

export function generateLiveOLLPracticeScramble(
  avoidScramble?: readonly string[],
  avoidCase?: { caseId: OLLCase; auf: number },
  random: () => number = Math.random,
): { caseId: OLLCase; auf: number; scramble: string[] } {
  let fallback: { caseId: OLLCase; auf: number; scramble: string[] } | undefined;
  for (let i = 0; i < 24; i++) {
    const picked = generateRandomOLLPractice('all', random);
    fallback ??= picked;
    if (sameMoveSequence(picked.scramble, avoidScramble)) continue;
    if (avoidCase && picked.caseId === avoidCase.caseId && picked.auf === avoidCase.auf) continue;
    if (!avoidScramble && sameMoveSequence(picked.scramble, LEGACY_OLL_STARTER)) continue;
    return picked;
  }
  return fallback ?? generateRandomOLLPractice('all', random);
}

export function generateLivePLLPracticeScramble(
  avoidScramble?: readonly string[],
  random: () => number = Math.random,
): { caseId?: string; rotation: number; scramble: string[] } {
  let fallback: { caseId?: string; rotation: number; scramble: string[] } | undefined;
  for (let i = 0; i < 24; i++) {
    const picked = generateRandomPLLPractice('full', random);
    fallback ??= picked;
    if (sameMoveSequence(picked.scramble, avoidScramble)) continue;
    if (!avoidScramble && sameMoveSequence(picked.scramble, LEGACY_PLL_STARTER)) continue;
    return picked;
  }
  return fallback ?? generateRandomPLLPractice('full', random);
}

export function generateLiveCFOPRunScramble(
  avoidScramble?: readonly string[],
  seedFn: () => string = newId,
): string[] {
  let fallback: string[] | undefined;
  for (let i = 0; i < 16; i++) {
    const moves = generateCFOPRunScramble(seedFn());
    fallback ??= moves;
    if (!sameMoveSequence(moves, avoidScramble)) return moves;
  }
  return fallback ?? generateCFOPRunScramble(seedFn());
}
