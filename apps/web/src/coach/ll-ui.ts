import type { Cube } from '@rubik/engine';
import { lastLayerName } from './case-names.js';
import { LL_CASES } from './ll-cases.js';
import type { LLCase, LLKind } from './ll-cases.js';
import type { PlanRow } from './live-route.js';
import { checkLLSolved, describeLLCase, LL_STATS_KEY, parseLLStats, scoreLLRound } from './ll-trainer.js';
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

/** Hide the live move plan in LL Trainer until the learner explicitly requests hints,
 * and cap visible moves to the revealed clusters so later chunks never leak early. */
export function llPlanVisibility(
  round: LLRound | undefined,
  chunksShown: number,
  liveSolved: boolean,
  clusters: readonly (readonly string[])[],
): { visible: boolean; maxMoves: number } {
  if (!round || liveSolved || chunksShown <= 0) return { visible: false, maxMoves: 0 };
  const count = Math.min(chunksShown, clusters.length);
  const maxMoves = clusters.slice(0, count).reduce((sum, chunk) => sum + chunk.length, 0);
  return { visible: maxMoves > 0, maxMoves };
}

export interface LLLiveAnswerView {
  mode: 'solved' | 'match' | 'shifted' | 'recovery';
  desc: string;
  source: string;
}

/** Match the answer card description and source to the actual cube state so recovery
 * steps or shifted LL cases never display the original prompt's description alongside
 * an unrelated algorithm. */
export function describeLLLiveAnswer(
  round: LLRound,
  liveRows: readonly PlanRow[],
  liveSolved: boolean,
  lang: 'vi' | 'en',
): LLLiveAnswerView {
  const promptName = lastLayerName(round.item.id);
  if (liveSolved) {
    return { mode: 'solved', desc: describeLLCase(round.item, lang), source: round.item.source };
  }
  const head = liveRows[0];
  const isRecovery = Boolean(
    head && (head.recovery || (head.stage !== round.item.kind && head.stage !== 'auf')),
  );
  if (isRecovery) {
    const stageName = head!.stage === 'cross' ? 'Cross' : head!.stage.toUpperCase();
    return {
      mode: 'recovery',
      desc: lang === 'vi'
        ? `Đang khôi phục ${stageName} từ thế hiện tại (mẫu gốc: ${promptName}) · Đi theo chuỗi sửa bên dưới.`
        : `Recovering ${stageName} from the current cube state (prompt: ${promptName}) · Follow the recovery moves below.`,
      source: lang === 'vi' ? 'Kế hoạch tự phục hồi theo thế thật' : 'Live recovery plan from current state',
    };
  }
  if (head?.stage === 'auf') {
    return {
      mode: 'recovery',
      desc: lang === 'vi'
        ? `Chỉ còn chỉnh mặt U (AUF) để hoàn tất (mẫu gốc: ${promptName}).`
        : `Only final U alignment (AUF) remains (prompt: ${promptName}).`,
      source: lang === 'vi' ? 'Kế hoạch tự phục hồi theo thế thật' : 'Live recovery plan from current state',
    };
  }
  const liveId = head?.llCaseId;
  if (liveId && liveId !== round.item.id) {
    const liveCase = LL_CASES.find(c => c.id === liveId);
    if (liveCase) {
      const liveName = lastLayerName(liveCase.id);
      return {
        mode: 'shifted',
        desc: lang === 'vi'
          ? `Thế hiện tại: ${liveName} (khác mẫu gốc ${promptName}) · ${describeLLCase(liveCase, lang)}`
          : `Current state: ${liveName} (shifted from ${promptName}) · ${describeLLCase(liveCase, lang)}`,
        source: liveCase.source,
      };
    }
  }
  return { mode: 'match', desc: describeLLCase(round.item, lang), source: round.item.source };
}
