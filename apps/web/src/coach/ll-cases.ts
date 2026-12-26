export type LLKind = 'oll' | 'pll';

export const LL_GROUPS = {
  dot: ['Chấm', 'Dot'], square: ['Hình vuông', 'Square'], lightning: ['Tia chớp', 'Lightning'],
  fish: ['Hình cá', 'Fish'], knight: ['Nước mã', 'Knight move'], cross: ['Dấu cộng', 'Cross'],
  edges: ['Đủ bốn góc', 'Corners oriented'], awkward: ['Bất đối xứng', 'Awkward'],
  p: ['Chữ P', 'P shape'], t: ['Chữ T', 'T shape'], c: ['Chữ C', 'C shape'],
  w: ['Chữ W', 'W shape'], l: ['Chữ L', 'L shape'], line: ['Đường thẳng', 'Line'],
  corners: ['Chỉ đổi góc', 'Corners only'], edgeSwap: ['Chỉ đổi cạnh', 'Edges only'],
  diagonal: ['Đổi góc chéo và cạnh', 'Diagonal corners and edges'],
  adjacent: ['Đổi góc kề và cạnh', 'Adjacent corners and edges'],
} as const;

export interface LLCase {
  id: string;
  kind: LLKind;
  group: keyof typeof LL_GROUPS;
  algorithm: string[];
  source: string;
}

// Standard move notation, normalized to the engine's wide turns. The final y
// on 13 and 52 restores the frame. Use the alternative V without a regrip.
// 43 and 44 use the P cases from SpeedCubingWorld (44, alternate without y2).
const entries: [string, LLCase['group'], string][] = [
  ['OLL 1', 'dot', "R U2 R2 F R F' U2 R' F R F'"],
  ['OLL 2', 'dot', "F R U R' U' F' Fw R U R' U' Fw'"],
  ['OLL 3', 'dot', "Fw R U R' U' Fw' U' F R U R' U' F'"],
  ['OLL 4', 'dot', "Fw R U R' U' Fw' U F R U R' U' F'"],
  ['OLL 5', 'square', "Rw' U2 R U R' U Rw"],
  ['OLL 6', 'square', "Rw U2 R' U' R U' Rw'"],
  ['OLL 7', 'lightning', "Rw U R' U R U2 Rw'"],
  ['OLL 8', 'lightning', "Rw' U' R U' R' U2 Rw"],
  ['OLL 9', 'fish', "R U R' U' R' F R2 U R' U' F'"],
  ['OLL 10', 'fish', "R U R' U R' F R F' R U2 R'"],
  ['OLL 11', 'lightning', "Rw' R2 U R' U R U2 R' U M'"],
  ['OLL 12', 'lightning', "M' R' U' R U' R' U2 R U' M"],
  ['OLL 13', 'knight', "Rw U' Rw' U' Rw U Rw' y' R' U R y"],
  ['OLL 14', 'knight', "R' F R U R' F' R F U' F'"],
  ['OLL 15', 'knight', "Rw' U' Rw R' U' R U Rw' U Rw"],
  ['OLL 16', 'knight', "Rw U Rw' R U R' U' Rw U' Rw'"],
  ['OLL 17', 'dot', "R U R' U R' F R F' U2 R' F R F'"],
  ['OLL 18', 'dot', "R U2 R2 F R F' U2 M' U R U' Rw'"],
  ['OLL 19', 'dot', "M U R U R' U' M' R' F R F'"],
  ['OLL 20', 'dot', "M U R U R' U' M2 U R U' Rw'"],
  ['OLL 21', 'cross', "R U2 R' U' R U R' U' R U' R'"],
  ['OLL 22', 'cross', "R U2 R2 U' R2 U' R2 U2 R"],
  ['OLL 23', 'cross', "R2 D R' U2 R D' R' U2 R'"],
  ['OLL 24', 'cross', "Rw U R' U' Rw' F R F'"],
  ['OLL 25', 'cross', "F' Rw U R' U' Rw' F R"],
  ['OLL 26', 'cross', "R U2 R' U' R U' R'"],
  ['OLL 27', 'cross', "R U R' U R U2 R'"],
  ['OLL 28', 'edges', "Rw U R' U' M U R U' R'"],
  ['OLL 29', 'awkward', "R U2 R2 F R F' R U' R' U R U2 R'"],
  ['OLL 30', 'awkward', "F U R U2 R' U' R U2 R' U' F'"],
  ['OLL 31', 'p', "R' U' F U R U' R' F' R"],
  ['OLL 32', 'p', "S R U R' U' R' F R Fw'"],
  ['OLL 33', 't', "R U R' U' R' F R F'"],
  ['OLL 34', 'c', "R U R2 U' R' F R U R U' F'"],
  ['OLL 35', 'fish', "R U2 R2 F R F' R U2 R'"],
  ['OLL 36', 'w', "R' U' R U' R' U R U Lw U' R' U x"],
  ['OLL 37', 'fish', "F R U' R' U' R U R' F'"],
  ['OLL 38', 'w', "R U R' U R U' R' U' R' F R F'"],
  ['OLL 39', 'lightning', "L F' L' U' L U F U' L'"],
  ['OLL 40', 'lightning', "R' F R U R' U' F' U R"],
  ['OLL 41', 'awkward', "R U R' U R U2 R' F R U R' U' F'"],
  ['OLL 42', 'awkward', "R' U' R U' R' U2 R F R U R' U' F'"],
  ['OLL 43', 'p', "F' U' L' U L F"],
  ['OLL 44', 'p', "F U R U' R' F'"],
  ['OLL 45', 't', "F R U R' U' F'"],
  ['OLL 46', 'c', "R' U' R' F R F' U R"],
  ['OLL 47', 'l', "F' L' U' L U L' U' L U F"],
  ['OLL 48', 'l', "F R U R' U' R U R' U' F'"],
  ['OLL 49', 'l', "Rw U' Rw2 U Rw2 U Rw2 U' Rw"],
  ['OLL 50', 'l', "Rw' U Rw2 U' Rw2 U' Rw2 U Rw'"],
  ['OLL 51', 'line', "Fw R U R' U' R U R' U' Fw'"],
  ['OLL 52', 'line', "R' U' R U' R' U y' R' U R B y"],
  ['OLL 53', 'l', "Rw' U' R U' R' U R U' R' U2 Rw"],
  ['OLL 54', 'l', "Rw U R' U R U' R' U R U2 Rw'"],
  ['OLL 55', 'line', "F U' R2 D R' U2 R D' R2 U F'"],
  ['OLL 56', 'line', "Rw' U' Rw U' R' U R U' R' U R Rw' U Rw"],
  ['OLL 57', 'edges', "R U R' U' M' U R U' Rw'"],
  ['PLL Aa', 'corners', "Lw' U R' D2 R U' R' D2 R2 x'"],
  ['PLL Ab', 'corners', "x R2 D2 R U R' D2 R U' R x'"],
  ['PLL E', 'corners', "Lw U' R' D R U R' D' R U R' D R U' R' D' x"],
  ['PLL F', 'adjacent', "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R"],
  ['PLL Ga', 'adjacent', "R2 U R' U R' U' R U' R2 D U' R' U R D'"],
  ['PLL Gb', 'adjacent', "R' U' R U D' R2 U R' U R U' R U' R2 D"],
  ['PLL Gc', 'adjacent', "R2 U' R U' R U R' U R2 D' U R U' R' D"],
  ['PLL Gd', 'adjacent', "R U R' U' D R2 U' R U' R' U R' U R2 D'"],
  ['PLL H', 'edgeSwap', "M2 U' M2 U2 M2 U' M2"],
  ['PLL Ja', 'adjacent', "x R2 F R F' R U2 Rw' U Rw U2 x'"],
  ['PLL Jb', 'adjacent', "R U R' F' R U R' U' R' F R2 U' R'"],
  ['PLL Na', 'diagonal', "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'"],
  ['PLL Nb', 'diagonal', "R' U R U' R' F' U' F R U R' F R' F' R U' R"],
  ['PLL Ra', 'adjacent', "R U' R' U' R U R D R' U' R D' R' U2 R'"],
  ['PLL Rb', 'adjacent', "R' U2 R' D' R U' R' D R U R U' R' U' R"],
  ['PLL T', 'adjacent', "R U R' U' R' F R2 U' R' U' R U R' F'"],
  ['PLL Ua', 'edgeSwap', "R U' R U R U R U' R' U' R2"],
  ['PLL Ub', 'edgeSwap', "R2 U R U R' U' R' U' R' U R'"],
  ['PLL V', 'diagonal', "R U2 R' D R U' R U' R U R2 D R' U' R D2"],
  ['PLL Y', 'diagonal', "F R U' R' U' R U R' F' R U R' U' R' F R F'"],
  ['PLL Z', 'edgeSwap', "M2 U' M2 U' M' U2 M2 U2 M'"],
];

export const LL_CASES: readonly LLCase[] = entries.map(([id, group, moves]) => {
  const kind = id.startsWith('OLL') ? 'oll' : 'pll';
  const source = id === 'OLL 43' || id === 'OLL 44'
    ? 'https://speedcubingworld.com/algorithms/oll'
    : 'https://speedcubing.org/pages/full-' + kind;
  return { id, group, kind, algorithm: moves.split(' '), source };
});
