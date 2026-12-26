import { Cube, f2lSolved } from '@rubik/engine';
import { expect, it } from 'vitest';
import { LL_CASES } from '../src/coach/ll-cases';
import {
  buildLLChoices, checkLLSolved, describeLLCase, llPreset, parseLLStats, pickNextLLCase,
  recognizeLLCase, scoreLLRound, startLLRound,
} from '../src/coach/ll-trainer';
import type { LLStats } from '../src/coach/ll-trainer';

// Independent fixtures from the common algorithms at
// https://speedcubingworld.com/algorithms/oll and /algorithms/pll.
// Smallest cyclic side-ring code, using a yellow mask or relative colors.
// Read raw facelets here, independently of the trainer's ring geometry.
const expected: Record<string, string> = {
  1: '010111010111', 2: '010110111011', 3: '010011011011', 4: '010110110110',
  5: '000001011011', 6: '000110110100', 7: '000011011001', 8: '000100110110',
  9: '010100100110', 10: '001001010011', 11: '001001011010', 12: '010110100100',
  13: '000011001011', 14: '000110100110', 15: '001010001011', 16: '010100110100',
  17: '010010110011', 18: '010010010111', 19: '010011010110', 20: '010010010010',
  21: '000101000101', 22: '000100101001', 23: '000000000101', 24: '000001000100',
  25: '000000100001', 26: '000100100100', 27: '000001001001', 28: '000000010010',
  29: '000110010001', 30: '000100010011', 31: '000001010110', 32: '000011010100',
  33: '000011000110', 34: '001010100010', 35: '001010010100', 36: '000100011010',
  37: '000000110011', 38: '000010110001', 39: '000010100011', 40: '000110001010',
  41: '000010010101', 42: '000101010010', 43: '000000111010', 44: '000000010111',
  45: '000010101010', 46: '000010000111', 47: '001010110101', 48: '010100101011',
  49: '000100111011', 50: '000110111001', 51: '000110101011', 52: '001010100111',
  53: '000101010111', 54: '000111010101', 55: '000111000111', 56: '010101010101',
  57: '000010000010', Aa: '002310121233', Ab: '001212320133', E: '012321230103',
  F: '000132321213', Ga: '011230102323', Gb: '020132311203', Gc: '001232310123',
  Gd: '002320131213', H: '020131202313', Ja: '000112331223', Jb: '000122311233',
  Na: '022311200133', Nb: '002331220113', Ra: '001210132323', Rb: '010102321233',
  T: '001230122313', Ua: '000121232313', Ub: '000131212323', V: '002321210133',
  Y: '002311230123', Z: '010101232323',
};

it('matches all 78 reference patterns with distinct names and bilingual guides', () => {
  expect(LL_CASES.filter(item => item.kind === 'oll')).toHaveLength(57);
  expect(LL_CASES.filter(item => item.kind === 'pll')).toHaveLength(21);
  expect(new Set(LL_CASES.map(item => item.id)).size).toBe(78);
  for (const item of LL_CASES) {
    const cube = new Cube().applyMoves(llPreset(item));
    const codes: string[] = [];
    for (let n = 0; n < 4; n++) {
      const colors = [2, 1, 5, 4].map(face => cube.state[9 * face + 4]);
      const stickers = [2, 1, 5, 4].flatMap(face => Array.from(cube.state.slice(face * 9, face * 9 + 3)));
      codes.push(stickers.map(v => item.kind === 'oll' ? Number(v === 3)
        : (colors.indexOf(v) - colors.indexOf(stickers[0]) + 4) % 4).join(''));
      cube.applyMove('U');
    }
    expect(codes.sort()[0], item.id).toBe(expected[item.id.split(' ')[1]!]);
    expect(item.source).toMatch(/^https:\/\//);
    expect(describeLLCase(item, 'vi')).not.toBe(describeLLCase(item, 'en'));
    expect(checkLLSolved(cube, item.kind)).toBe(false);
    expect(cube.applyMoves(item.algorithm).isSolved(), item.id).toBe(true);
  }
});

const holds = ['', 'x', 'x2', "x'", 'z', "z'"].flatMap(tilt =>
  ['', 'y', 'y2', "y'"].map(yaw => [tilt, yaw].filter(Boolean)));

it('recognizes and verifies 78 cases × four U setups × 24 holds with varying final offsets', () => {
  for (const item of LL_CASES) for (let u = 0; u < 4; u++) for (const [i, hold] of holds.entries()) {
    const cube = new Cube().applyMoves([...llPreset(item, u, (i + u) % 4), ...hold]);
    const original = cube.toString();
    const step = recognizeLLCase(cube);
    if (step?.item.id !== item.id || cube.toString() !== original) {
      throw new Error([item.id, u, ...hold, step?.item.id].join(' '));
    }
    cube.applyMoves(step.moves);
    const down = [0, 1, 2, 3, 4, 5].find(face => cube.state[face * 9 + 4] === 0)!;
    if (!f2lSolved(cube.state, down) || !checkLLSolved(cube, item.kind)) throw new Error(item.id);
  }
}, 15000);

it('allows other permutations under OLL, skips AUF-only states and rejects broken F2L', () => {
  const cube = new Cube().applyMoves(llPreset(LL_CASES.find(item => item.id === 'PLL T')!));
  expect(checkLLSolved(cube, 'oll')).toBe(true);
  expect(checkLLSolved(cube, 'pll')).toBe(false);
  cube.applyMoves(llPreset(LL_CASES.find(item => item.id === 'OLL 27')!).slice(1));
  expect(recognizeLLCase(cube)?.item.id).toBe('OLL 27');
  cube.applyMoves("R U R' U R U2 R'".split(' '));
  expect(checkLLSolved(cube, 'oll')).toBe(true);
  expect(cube.isSolved()).toBe(false);
  for (const moves of [[], ['z2', 'U'], ['z2', 'R']]) {
    expect(recognizeLLCase(new Cube().applyMoves(moves))).toBeUndefined();
  }
});

it('counts each decision once and never rewards a guess after reveal', () => {
  const stats: LLStats = {};
  const a = LL_CASES[0]!, b = LL_CASES[1]!;
  expect(pickNextLLCase('oll', 'weak', stats)).toBeUndefined();
  const first = startLLRound(a);
  scoreLLRound(first, stats, 'reveal');
  scoreLLRound(first, stats, 'reveal');
  scoreLLRound(first, stats, 'guess', a.id);
  scoreLLRound(first, stats, 'solve');
  scoreLLRound(first, stats, 'solve');
  expect(stats[a.id]).toEqual({ guesses: 0, correct: 0, solved: 1, solo: 0, hints: 1 });
  const next = startLLRound(b);
  scoreLLRound(next, stats, 'guess', a.id);
  scoreLLRound(next, stats, 'guess', b.id);
  scoreLLRound(next, stats, 'solve');
  expect(stats[b.id]).toEqual({ guesses: 1, correct: 0, solved: 1, solo: 1, hints: 0 });
  expect(pickNextLLCase('oll', 'weak', stats, undefined, a.id)).toBe(b);
  expect(pickNextLLCase('pll', 'weak', stats)).toBeUndefined();
  const correct = startLLRound(a);
  scoreLLRound(correct, stats, 'guess', a.id);
  scoreLLRound(correct, stats, 'solve');
  expect(stats[a.id]).toEqual({ guesses: 1, correct: 1, solved: 2, solo: 1, hints: 1 });
  expect(parseLLStats(JSON.stringify(stats))).toEqual(stats);
  expect(parseLLStats('{')).toEqual({});
  expect(parseLLStats(JSON.stringify({ [a.id]: { ...stats[a.id], correct: 10 } }))).toEqual({});
  for (const item of LL_CASES) {
    const choices = buildLLChoices(item);
    expect(new Set(choices).size).toBe(4);
    expect(choices).toContain(item);
    expect(choices.every(c => c.kind === item.kind)).toBe(true);
    expect(pickNextLLCase(item.kind, 'group', stats, item.group)?.group).toBe(item.group);
  }
});
