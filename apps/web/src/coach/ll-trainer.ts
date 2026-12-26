import { Cube, FACE_NAMES, invert } from '@rubik/engine';
import { viewMove } from '@rubik/renderer';
import { LL_CASES, LL_GROUPS } from './ll-cases.js';
import type { LLCase, LLKind } from './ll-cases.js';
import { topTurn } from './oll.js';
import { recognizePLL } from './pll.js';

type Ring = ReturnType<typeof recognizePLL>;

/** Includes white-down z2. The optional pre-permutation U creates a final AUF. */
export function llPreset(item: LLCase, rotation = 0, offset = 0): string[] {
  if (![rotation, offset].every(n => Number.isInteger(n) && n >= 0 && n < 4)) {
    throw new RangeError('Expected quarter turns from 0 to 3');
  }
  return ['z2', ...topTurn('U', offset), ...invert(item.algorithm), ...topTurn('U', rotation)];
}

// Read the twelve side stickers in F R B L order. For OLL retain only the
// top color. For PLL subtract the first color so final AUF is immaterial.
function pattern(cube: Cube, ring: Ring, kind: LLKind, turn: number): string {
  const s = cube.state;
  const top = s[ring.topFace * 9 + 4];
  const colors = ring.sides.map(face => s[face * 9 + 4]);
  const rows = [...ring.rows.slice(turn), ...ring.rows.slice(0, turn)];
  const first = colors.indexOf(s[rows[0]!.left]);
  return rows.map(row => [row.left, row.edge, row.right].map(i => kind === 'oll'
    ? Number(s[i] === top) : (colors.indexOf(s[i]) - first + 4) % 4).join('')).join(' ');
}

// Cache only one 12-sticker pattern per case, on first use of the selected set.
const references = new Map<LLKind, Map<string, LLCase>>();
function patternsFor(kind: LLKind) {
  const cached = references.get(kind);
  if (cached) return cached;
  const patterns = new Map<string, LLCase>();
  for (const item of LL_CASES) {
    if (item.kind !== kind) continue;
    const cube = new Cube().applyMoves(llPreset(item));
    const key = pattern(cube, recognizePLL(cube.state), kind, 0);
    patterns.set(key, item);
  }
  references.set(kind, patterns);
  return patterns;
}

export function describeLLCase(item: LLCase, lang: 'vi' | 'en'): string {
  const group = LL_GROUPS[item.group][lang === 'vi' ? 0 : 1];
  const cube = new Cube().applyMoves(llPreset(item));
  const key = pattern(cube, recognizePLL(cube.state), item.kind, 0);
  const marks = item.kind === 'oll' ? key.replaceAll('1', '●').replaceAll('0', '·')
    : key.replace(/[0-3]/g, n => 'ABCD'[Number(n)]!);
  const legend = item.kind === 'oll'
    ? (lang === 'vi' ? '● là ô vàng' : '● marks yellow')
    : (lang === 'vi' ? 'chữ giống nhau là cùng màu' : 'matching letters mean the same color');
  const pose = lang === 'vi' ? 'Sau khi căn U' : 'After U setup';
  return `${group} · ${pose} · F R B L (${legend}) · ${marks}`;
}

export function checkLLSolved(cube: Cube, kind: LLKind): boolean {
  return kind === 'pll' ? cube.isSolved() : recognizePLL(cube.state).ollSolved;
}

/** Match the real cube, not the requested preset. Replay the suggested
 * sequence on a copy in the player's current hold before exposing it. */
export function recognizeLLCase(cube: Cube) {
  const ring = recognizePLL(cube.state);
  if (!ring.f2lSolved || ring.phase === 'done' || ring.phase === 'auf') return;
  const kind = ring.ollSolved ? 'pll' : 'oll';
  const face = (n: number) => FACE_NAMES[n] as 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
  const [front, right, back, left] = ring.sides;
  const frame = { U: face(ring.topFace), R: face(right!), F: face(front!),
    D: face((ring.topFace + 3) % 6), L: face(left!), B: face(back!) };
  const patterns = patternsFor(kind);
  for (let turn = 0; turn < 4; turn++) {
    const item = patterns.get(pattern(cube, ring, kind, turn));
    if (!item) continue;
    const setup = topTurn(frame.U, turn);
    const algorithm = item.algorithm.map(m => viewMove(m, frame));
    const result = cube.clone().applyMoves([...setup, ...algorithm]);
    const end = recognizePLL(result.state);
    const auf = kind === 'pll' && end.phase === 'auf'
      ? topTurn(face(end.topFace), end.equivalentAufs[0]!) : [];
    if (checkLLSolved(result.applyMoves(auf), kind)) {
      return { item, setup, algorithm, auf, moves: [...setup, ...algorithm, ...auf] };
    }
  }
}

export interface LLScore {
  guesses: number;
  correct: number;
  solved: number;
  solo: number;
  hints: number;
}
export type LLStats = Partial<Record<string, LLScore>>;
export const LL_STATS_KEY = 'rubik.coach.ll-stats.v1';
const empty = (): LLScore => ({ guesses: 0, correct: 0, solved: 0, solo: 0, hints: 0 });

export function parseLLStats(raw: string | null): LLStats {
  const stats: LLStats = {};
  try {
    const data = JSON.parse(raw ?? '{}');
    for (const { id } of LL_CASES) {
      const value = data?.[id];
      if (!value) continue;
      const { guesses, correct, solved, solo, hints } = value;
      if ([guesses, correct, solved, solo, hints].every(n => Number.isSafeInteger(n) && n >= 0)
        && correct <= guesses && solo <= solved) stats[id] = { guesses, correct, solved, solo, hints };
    }
  } catch { /* Ignore malformed local data. */ }
  return stats;
}

export interface LLRound {
  item: LLCase;
  guess?: string;
  revealed: boolean;
  solved: boolean;
}

export function startLLRound(item: LLCase): LLRound {
  return { item, revealed: false, solved: false };
}

/** One guess before reveal, one hint count and one completion per round.
 * The UI calls solve only after checkLLSolved on the live, non-demo cube. */
export function scoreLLRound(round: LLRound, stats: LLStats, action: 'guess' | 'reveal' | 'solve', guess?: string) {
  const { id, kind } = round.item;
  if (round.solved) return;
  const score = { ...(stats[id] ?? empty()) };
  if (action === 'guess') {
    if (round.revealed || round.guess || !guess || !LL_CASES.some(c => c.kind === kind && c.id === guess)) return;
    round.guess = guess;
    score.guesses++;
    if (guess === id) score.correct++;
  } else if (action === 'reveal') {
    if (round.revealed) return;
    round.revealed = true;
    score.hints++;
  } else {
    round.solved = true;
    score.solved++;
    if (!round.revealed) score.solo++;
  }
  stats[id] = score;
}

function shuffled(items: readonly LLCase[], random: () => number) {
  const pool = items.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool;
}

export function buildLLChoices(item: LLCase, random = Math.random) {
  const others = shuffled(LL_CASES.filter(c => c.kind === item.kind && c.id !== item.id), random);
  others.sort((a, b) => Number(b.group === item.group) - Number(a.group === item.group));
  return shuffled([item, ...others.slice(0, 3)], random);
}

export function pickNextLLCase(kind: LLKind, mode: 'mix' | 'weak' | 'group', stats: LLStats,
  group?: LLCase['group'], previousId?: string, random = Math.random): LLCase | undefined {
  let pool = LL_CASES.filter(item => item.kind === kind && (mode !== 'group' || item.group === group));
  if (mode === 'weak') pool = pool.filter(item => {
    const s = stats[item.id];
    return s && (s.guesses > s.correct || s.hints > 0);
  });
  if (pool.length > 1) pool = pool.filter(item => item.id !== previousId);
  return pool[Math.floor(random() * pool.length)];
}
