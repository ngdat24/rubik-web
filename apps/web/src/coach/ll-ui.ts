import type { Cube } from '@rubik/engine';
import { LL_CASES } from './ll-cases.js';
import type { LLCase, LLKind } from './ll-cases.js';
import { checkLLSolved, LL_STATS_KEY, parseLLStats, scoreLLRound } from './ll-trainer.js';
import type { LLRound, LLStats } from './ll-trainer.js';

export type LLPracticeMode = 'mix' | 'group' | 'weak' | 'specific';

/** Ordered unique groups available for the chosen last-layer set (57 OLL or 21 PLL). */
export function groupsForLLKind(kind: LLKind): LLCase['group'][] {
  const seen = new Set<LLCase['group']>();
  const groups: LLCase['group'][] = [];
  for (const item of LL_CASES) {
    if (item.kind !== kind || seen.has(item.group)) continue;
    seen.add(item.group);
    groups.push(item.group);
  }
  return groups;
}

export function casesForLLKind(kind: LLKind): LLCase[] {
  return LL_CASES.filter(item => item.kind === kind);
}

/** Pick a U-angle quarter turn (0..3) different from `current`. */
export function nextLLRotation(current: number, random = Math.random): number {
  const choices = [0, 1, 2, 3].filter(v => v !== current);
  return choices[Math.floor(random() * choices.length)]!;
}

/** Split an algorithm into short 3–4 move trigger clusters for progressive hint reveal. */
export function splitLLClusters(moves: readonly string[]): string[][] {
  if (moves.length <= 4) return moves.length ? [moves.slice()] : [];
  const clusters: string[][] = [];
  let i = 0;
  while (i < moves.length) {
    const left = moves.length - i;
    const size = left <= 4 ? left : left === 5 ? 3 : left === 6 ? 3 : 4;
    clusters.push(moves.slice(i, i + size));
    i += size;
  }
  return clusters;
}

export interface LLStatsSummary {
  guesses: number;
  correct: number;
  solved: number;
  solo: number;
  hints: number;
  weakCount: number;
}

export function summarizeLLStats(kind: LLKind, stats: LLStats): LLStatsSummary {
  const summary: LLStatsSummary = { guesses: 0, correct: 0, solved: 0, solo: 0, hints: 0, weakCount: 0 };
  for (const item of LL_CASES) {
    if (item.kind !== kind) continue;
    const s = stats[item.id];
    if (!s) continue;
    summary.guesses += s.guesses;
    summary.correct += s.correct;
    summary.solved += s.solved;
    summary.solo += s.solo;
    summary.hints += s.hints;
    if (s.guesses > s.correct || s.hints > 0) summary.weakCount++;
  }
  return summary;
}

type SimpleStorage = Pick<Storage, 'getItem' | 'setItem'>;

function getLocalStorage(storage?: SimpleStorage): SimpleStorage | undefined {
  if (storage) return storage;
  try { return localStorage; } catch { return undefined; }
}

export function readLLStats(storage?: SimpleStorage): LLStats {
  const store = getLocalStorage(storage);
  if (!store) return {};
  try {
    return parseLLStats(store.getItem(LL_STATS_KEY));
  } catch {
    return {};
  }
}

export function writeLLStats(stats: LLStats, storage?: SimpleStorage): boolean {
  const store = getLocalStorage(storage);
  if (!store) return false;
  try {
    store.setItem(LL_STATS_KEY, JSON.stringify(stats));
    return true;
  } catch {
    return false;
  }
}

/** Guessing is disabled in specific mode (case name is already shown) and once guessed/revealed/solved. */
export function canGuessLLRound(mode: LLPracticeMode, round: LLRound | undefined): boolean {
  return Boolean(round && mode !== 'specific' && !round.guess && !round.revealed && !round.solved);
}

/** Score a recognition guess only when allowed for the current mode and round. */
export function applyLLGuess(
  mode: LLPracticeMode,
  round: LLRound | undefined,
  stats: LLStats,
  guessId: string,
): boolean {
  if (!canGuessLLRound(mode, round)) return false;
  scoreLLRound(round!, stats, 'guess', guessId);
  return true;
}

/** Advance progressive trigger hints without mutating already-scored solo completion stats. */
export function advanceLLHintChunk(
  round: LLRound | undefined,
  stats: LLStats,
  chunksShown: number,
  totalChunks: number,
): { chunksShown: number; statsChanged: boolean } {
  if (!round || totalChunks <= 0 || chunksShown >= totalChunks) {
    return { chunksShown, statsChanged: false };
  }
  if (!round.solved && !round.revealed) {
    scoreLLRound(round, stats, 'reveal');
    return { chunksShown: Math.min(totalChunks, Math.max(1, chunksShown)), statsChanged: true };
  }
  return { chunksShown: Math.min(totalChunks, chunksShown + 1), statsChanged: false };
}

/** Evaluate live cube completion separately from whether the round was already scored. */
export function evaluateLLCubeStatus(
  cube: Cube,
  round: LLRound | undefined,
  stats: LLStats,
  isDemo: boolean,
): { liveSolved: boolean; statsChanged: boolean } {
  const liveSolved = Boolean(round && checkLLSolved(cube, round.item.kind));
  if (liveSolved && !isDemo && round && !round.solved) {
    scoreLLRound(round, stats, 'solve');
    return { liveSolved: true, statsChanged: true };
  }
  return { liveSolved, statsChanged: false };
}
