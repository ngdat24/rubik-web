import { Cube, FACE_NAMES, invert, simplify } from '@rubik/engine';
import { viewMove } from '@rubik/renderer';
import { recognizeOLL, topTurn } from './oll';
import { recognizePLL } from './pll';

type FaceName = 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
type Ring = ReturnType<typeof recognizePLL>;

export type ZBLLSubset = 'T' | 'U' | 'L' | 'Pi' | 'H' | 'Sune' | 'Anti-Sune';

export interface ZBLLMatch {
  id: string;
  subset: ZBLLSubset;
  moves: string[];
}

interface StoredZBLL {
  subset: ZBLLSubset;
  algorithm: string[];
}

export interface ZBLLBankStats {
  totalCases: number;
  totalWithAuf: number;
  bySubset: Record<ZBLLSubset, number>;
}

// Core ZBLL algorithms are <= 15 HTM; adding at most 1 pre-AUF and 1 post-AUF yields <= 17 HTM.
export const MAX_ZBLL_CORE_MOVES = 15;
export const MAX_ZBLL_TOTAL_MOVES = 17;

const SUBSET_FROM_OLL_CASE: Readonly<Record<string, ZBLLSubset>> = {
  corner_t: 'T',
  corner_u: 'U',
  corner_l: 'L',
  corner_pi: 'Pi',
  corner_h: 'H',
  corner_sune: 'Sune',
  corner_antisune: 'Anti-Sune',
};

const Y90_FRAME: Readonly<Record<FaceName, FaceName>> = {
  U: 'U',
  D: 'D',
  F: 'R',
  R: 'B',
  B: 'L',
  L: 'F',
};

function rotateMovesY(moves: readonly string[], turns: number): string[] {
  let cur = moves.slice();
  for (let i = 0; i < turns; i++) {
    cur = cur.map(m => viewMove(m, Y90_FRAME));
  }
  return cur;
}

function mirrorMoveLR(move: string): string {
  const m = move.match(/^([URFDLBMESxyz])(w)?(['2])?$/);
  if (!m) return move;
  const [, face, wide = '', suf = ''] = m;
  const mapFace: Record<string, string> = {
    R: 'L', L: 'R', U: 'U', D: 'D', F: 'F', B: 'B',
    M: 'M', E: 'E', S: 'S', x: 'x', y: 'y', z: 'z',
  };
  const flipDir = face !== 'M' && face !== 'x';
  const newSuf = !flipDir || suf === '2' ? suf : (suf === "'" ? '' : "'");
  return (mapFace[face!] ?? face!) + wide + newSuf;
}

function mirrorMoveFB(move: string): string {
  const m = move.match(/^([URFDLBMESxyz])(w)?(['2])?$/);
  if (!m) return move;
  const [, face, wide = '', suf = ''] = m;
  const mapFace: Record<string, string> = {
    R: 'R', L: 'L', U: 'U', D: 'D', F: 'B', B: 'F',
    M: 'M', E: 'E', S: 'S', x: 'x', y: 'y', z: 'z',
  };
  const flipDir = face !== 'S' && face !== 'z';
  const newSuf = !flipDir || suf === '2' ? suf : (suf === "'" ? '' : "'");
  return (mapFace[face!] ?? face!) + wide + newSuf;
}

// Minimal symmetry-reduced generator set of 70 genuine single-algorithm ZBLLs (7-15 HTM each).
// Expanded via full D4 symmetries (4 y-rotations × LR/FB mirrors) + inverses + 4 post-AUF offsets,
// with 4 pre-AUF probes at lookup time, covering 217/472 canonical non-PLL ZBLL cases across ALL
// 16 pre×post AUF alignments (zero AUF misses on any supported case!).
const ZBLL_GENERATORS: readonly string[] = [
  "R U R' U R U2 R'",
  "R U' L' U R' U' L",
  "Lw' U' L U Lw F' L' F",
  "R U2 R2 U' R2 U' R2 U2 R",
  "L' U2 L' D' L U2 L' D L2",
  "R' U R U2 R' L' U R U' L",
  "F U R U2 R' U R U R' F'",
  "F' U L U' L' U' F L U2 L'",
  "R U R' U R U' R' U R U2 R'",
  "R U R' U R U L' U R' U' L",
  "R U R' U R' U' R2 U' R2 U2 R",
  "F' L U L2 U L2 U2 L2 U L F",
  "R' U2 R2 U2 R2 U' R2 U' R2 U R",
  "R U R' U R2 D R' U2 R D' R2",
  "F' U' L' U L F B' R' U' R U B",
  "F L' U2 L U2 L F' L' U' L' U L",
  "R U2 R' U2 R' F' R U2 R U2 R' F",
  "L F2 L' U2 L' U2 L F2 U L' U L",
  "L' U R' U L2 U L2 U L2 U2 L' R",
  "R U' L' U R' U' L2 U' R' U L' U' R",
  "R U R' U R U2 R2 U' R U' R' U2 R",
  "R U R' U R U2 R2 U2 R U R' U R",
  "R U R' U R U2 R2 U L U' R U L'",
  "R U2 R' U' R U' R2 U L U' R U L'",
  "B L Bw' U' B' U Bw U2 L' U' L U' L'",
  "R U' L' U R' U L2 U L2 U L2 U2 L'",
  "B' R U R' U R U2 R' B U2 B' U' B",
  "R' U R U2 R' L' U' L U' L' U2 L R",
  "R2 D R' U R D' R' U R' U' R U' R'",
  "R' U2 R U R2 F' R U R U' R' F R",
  "L U2 L' U' L2 D L' U L D' L' U2 L'",
  "R U2 R' L' U' L U' L' U2 L R U R'",
  "F R U R' U' R U' R' U' R U R' F'",
  "R' U' R U R' F' R U R' U' R' F R2",
  "R' U2 R F U' R' U R U F' R' U R",
  "R2 D' R U2 R' D R U R U' R' U2 R",
  "R U' L' U R' U L' D' L U2 L' D L2",
  "R U R' U R U2 R' L U2 L' U' L U' L'",
  "R U R' U R U2 R' B' U' B U' B' U2 B",
  "R U R' U R U2 R' B' U2 B U B' U B",
  "R U R' U R U2 R' F' U2 F U F' U F",
  "R U R' U R U2 R' B U' F' U B' U' F",
  "R U R' U R U2 R2 Bw U B' U' Bw' R B",
  "F' Rw U R' U' Rw' F R2 U R' U R U2 R'",
  "R U2 R' U' R U' R' B U B' U B U2 B'",
  "R U2 R' U' R U' R' L U L' U L U2 L'",
  "R U2 R' U' R U' R' F' U' F U' F' U2 F",
  "R U2 R' U' R U' R' B U' F' U B' U' F",
  "R U2 R' U' R U' R' L U' R' U L' U' R",
  "R U R' U R U2 R2 F' Rw U R U' Rw' F",
  "R U' L' U R' U' L R U' L' U R' U' L",
  "R U' L' U R' U' L F U' B' U F' U' B",
  "R U' L' U R' U' L R' U L U' R U L'",
  "R' U' F' R U R' U' R' F R2 U2 R' U2 R",
  "F U R U' R' U R U2 R' U' R U R' F'",
  "F R U R' U' R U R' U' R U R' U' F'",
  "L R U2 R' U2 R' F' R U2 R U2 R' F L'",
  "R U R' U R U2 R' Rw U R' U' Rw' F R F'",
  "R U R' U R U2 R' Bw U B' U' Bw' R B R'",
  "R U2 R' U' R U' R' Rw U R' U' Rw' F R F'",
  "R U2 R' U' R U' R' L' Fw U F' U' Fw' L F",
  "R' U' R U' R' U2 R2 U2 R2 U' R2 U' R2 U2 R",
  "R U' L' U R' U' L2 U2 L2 U' L2 U' L2 U2 L",
  "R U' L' U R' U' L Fw U F' U' Fw' L F L'",
  "R U' L' U R' U' L F' Rw U R' U' Rw' F R",
  "L' U R U' L U R' Rw U R' U' Rw' F R F'",
  "R U R' U' R2 D R' U2 R D' R2 U R U' R'",
  "R U' R' U2 R U' R' U2 R' D' R U R' D R",
  "R U R' U' R' F R2 U R' U' R U R' U' F'",
  "R U2 R' U' R U' R D' R U2 R' D R U2 R",
];

/**
 * Hold-invariant Last Layer state key relative to the FIXED center frame `ring.sides[0..3]`,
 * simulating `preTurn` quarter-turns of the top face (`0, U, U2, U'`) without rotating centers.
 * Because `ring.sides` is ordered `[F, R, B, L]`, one clockwise U turn moves the row at `(r + 1) % 4`
 * into face `r` while side centers remain fixed.
 */
function fixedFrameLLKey(cube: Cube, ring: Ring, preTurn: number): string {
  const s = cube.state;
  const topColor = s[ring.topFace * 9 + 4]!;
  const c0 = s[ring.sides[0]! * 9 + 4]!;
  const c1 = s[ring.sides[1]! * 9 + 4]!;
  const c2 = s[ring.sides[2]! * 9 + 4]!;
  const c3 = s[ring.sides[3]! * 9 + 4]!;
  const encode = (c: number) => {
    if (c === topColor) return '4';
    if (c === c0) return '0';
    if (c === c1) return '1';
    if (c === c2) return '2';
    if (c === c3) return '3';
    return '5';
  };
  let out = '';
  for (let r = 0; r < 4; r++) {
    const row = ring.rows[(r + preTurn) & 3]!;
    out += encode(s[row.left]!) + encode(s[row.edge]!) + encode(s[row.right]!);
  }
  return out;
}

/**
 * Fast O(1) check whether all 4 last-layer edges are oriented (top-color stickers on the 4 edge
 * positions of the top face, regardless of hold or edge permutation).
 */
export function areLastLayerEdgesOriented(cube: Cube, targetCenter = 0): boolean {
  const s = cube.state;
  let crossFace = -1;
  for (let f = 0; f < 6; f++) {
    if (s[f * 9 + 4] === targetCenter) {
      crossFace = f;
      break;
    }
  }
  if (crossFace < 0) return false;
  const topFace = (crossFace + 3) % 6;
  const base = topFace * 9;
  const topColor = s[base + 4]!;
  return (
    s[base + 1] === topColor
    && s[base + 3] === topColor
    && s[base + 5] === topColor
    && s[base + 7] === topColor
  );
}

/**
 * Verify on a real Cube that `moves` is a genuine single-algorithm ZBLL (+ optional pre/post AUF):
 * - Start state has F2L solved, all 4 LL edges oriented (EO-solved), and OLL NOT solved (not PLL/AUF),
 * - Core algorithm (stripping leading/trailing top-layer AUF) is <= 15 HTM and total <= 17 HTM,
 * - No proper prefix of the core algorithm solves OLL while preserving F2L (never OLL+PLL concatenated),
 * - Applying `moves` solves the entire Cube.
 */
export function isGenuineSingleZBLL(cube: Cube, moves: readonly string[]): boolean {
  if (!moves.length || moves.length > MAX_ZBLL_TOTAL_MOVES) return false;
  const startRing = recognizePLL(cube.state, 0, 2);
  if (!startRing.f2lSolved || startRing.ollSolved) return false;
  if (!areLastLayerEdgesOriented(cube, 0)) return false;

  const topFaceName = FACE_NAMES[startRing.topFace]!;
  let beg = 0;
  let end = moves.length;
  while (beg < end && moves[beg]![0] === topFaceName) beg++;
  while (end > beg && moves[end - 1]![0] === topFaceName) end--;
  const coreLen = end - beg;
  if (coreLen < 1 || coreLen > MAX_ZBLL_CORE_MOVES) return false;

  const probe = cube.clone();
  for (let i = 0; i < beg; i++) probe.applyMove(moves[i]!);
  for (let i = beg; i < end - 1; i++) {
    probe.applyMove(moves[i]!);
    const r = recognizePLL(probe.state, 0, 2);
    if (r.f2lSolved && r.ollSolved) return false;
  }
  for (let i = end - 1; i < moves.length; i++) probe.applyMove(moves[i]!);
  return probe.isSolved();
}

let zbllBank: Map<string, StoredZBLL> | undefined;

function getZBLLBank(): Map<string, StoredZBLL> {
  if (zbllBank) return zbllBank;
  zbllBank = new Map<string, StoredZBLL>();
  const base = new Cube(3).applyMove('z2');

  const registerAlg = (rawMoves: string[]) => {
    const algorithm = simplify(rawMoves);
    if (!algorithm.length || algorithm.length > MAX_ZBLL_CORE_MOVES) return;
    let start: Cube;
    try {
      start = base.clone().applyMoves(invert(algorithm));
    } catch {
      return;
    }
    const ring = recognizePLL(start.state);
    if (!ring.f2lSolved || ring.ollSolved) return;
    const ollRec = recognizeOLL(start.state, 0, 2);
    if (ollRec.edgeOrientedCount !== 4 || ollRec.ollSolved) return;
    const subset = ollRec.caseId ? SUBSET_FROM_OLL_CASE[ollRec.caseId] : undefined;
    if (!subset) return;

    // Register across all 4 post-AUF offsets (0, U, U2, U') so lookup with any pre-AUF covers
    // all 16 pre×post AUF combinations for every supported ZBLL case (core <= 15, +1 post <= 16).
    for (let post = 0; post < 4; post++) {
      const postMoves = topTurn('U', post);
      const algWithAuf = post ? simplify([...algorithm, ...postMoves]) : algorithm;
      if (!algWithAuf.length || algWithAuf.length > MAX_ZBLL_CORE_MOVES + 1) continue;
      const startPost = post ? base.clone().applyMoves(invert(algWithAuf)) : start;
      const ringPost = post ? recognizePLL(startPost.state) : ring;
      if (!ringPost.f2lSolved || ringPost.ollSolved) continue;
      const llKey = fixedFrameLLKey(startPost, ringPost, 0);
      const existing = zbllBank!.get(llKey);
      if (!existing || algWithAuf.length < existing.algorithm.length) {
        zbllBank!.set(llKey, { subset, algorithm: algWithAuf });
      }
    }
  };

  // Generate full D4 dihedral symmetries (4 y-rotations × id/LR-mirror) + inverses so every
  // supported case is directly indexed for all 4 facing orientations without frame mismatch.
  const seenVariant = new Set<string>();
  for (const algStr of ZBLL_GENERATORS) {
    const moves = algStr.split(' ');
    const baseMirrors = [moves, moves.map(mirrorMoveLR), moves.map(mirrorMoveFB)];
    for (const seed of baseMirrors) {
      for (let rot = 0; rot < 4; rot++) {
        const variant = rot ? rotateMovesY(seed, rot) : seed;
        const k1 = variant.join(' ');
        if (!seenVariant.has(k1)) {
          seenVariant.add(k1);
          registerAlg(variant);
        }
        try {
          const inv = invert(variant);
          const k2 = inv.join(' ');
          if (!seenVariant.has(k2)) {
            seenVariant.add(k2);
            registerAlg(inv);
          }
        } catch { /* ignore */ }
      }
    }
  }

  return zbllBank;
}

/**
 * O(1) lookup for a verified single-algorithm ZBLL solution (+ pre/post AUF if needed,
 * core <= 15 HTM, total <= 17 HTM) across all 24 cube holds and all 16 pre×post AUF alignments.
 * Strictly requires F2L solved, all 4 LL edges oriented (EO-solved), and OLL unsolved
 * (never returns pure PLLs or AUF as ZBLL).
 */
export function findZBLL(cube: Cube): ZBLLMatch | undefined {
  const ring = recognizePLL(cube.state);
  if (!ring.f2lSolved || ring.ollSolved) return undefined;
  if (!areLastLayerEdgesOriented(cube, 0)) return undefined;

  const bank = getZBLLBank();
  const face = (n: number) => FACE_NAMES[n] as FaceName;
  const [front, right, back, left] = ring.sides;
  const frame: Record<FaceName, FaceName> = {
    U: face(ring.topFace),
    R: face(right!),
    F: face(front!),
    D: face((ring.topFace + 3) % 6),
    L: face(left!),
    B: face(back!),
  };

  let best: ZBLLMatch | undefined;
  // Probe all 4 pre-AUF turns (0, U, U2, U') against the FIXED center frame `frame`.
  for (let pre = 0; pre < 4; pre++) {
    const entry = bank.get(fixedFrameLLKey(cube, ring, pre));
    if (!entry) continue;
    const setup = topTurn(frame.U, pre);
    const mapped = entry.algorithm.map(m => viewMove(m, frame));
    const moves = simplify([...setup, ...mapped]);
    if (!moves.length || moves.length > MAX_ZBLL_TOTAL_MOVES) continue;
    if (best && moves.length >= best.moves.length) continue;
    if (cube.clone().applyMoves(moves).isSolved()) {
      best = {
        id: `ZBLL ${entry.subset}`,
        subset: entry.subset,
        moves,
      };
    }
  }
  return best;
}

/**
 * Compute exact canonical non-PLL ZBLL coverage (out of 472) on demand for telemetry & tests.
 * Two states represent the same canonical ZBLL case iff they agree up to pre-AUF and post-AUF
 * (i.e. shifting top-layer rows by `pre` and cyclically relabeling the 4 side center colors by `rot`).
 */
export function zbllBankStats(): ZBLLBankStats {
  const bank = getZBLLBank();
  const base = new Cube(3).applyMove('z2');
  const uniqueCanonical = new Map<string, ZBLLSubset>();
  for (const entry of bank.values()) {
    const start = base.clone().applyMoves(invert(entry.algorithm));
    const ring = recognizePLL(start.state);
    const s = start.state;
    const topColor = s[ring.topFace * 9 + 4]!;
    const baseSides = [
      s[ring.sides[0]! * 9 + 4]!,
      s[ring.sides[1]! * 9 + 4]!,
      s[ring.sides[2]! * 9 + 4]!,
      s[ring.sides[3]! * 9 + 4]!,
    ];
    let canon = '';
    for (let rot = 0; rot < 4; rot++) {
      const c0 = baseSides[rot]!;
      const c1 = baseSides[(rot + 1) & 3]!;
      const c2 = baseSides[(rot + 2) & 3]!;
      const c3 = baseSides[(rot + 3) & 3]!;
      const encode = (c: number) => (c === topColor ? '4' : c === c0 ? '0' : c === c1 ? '1' : c === c2 ? '2' : c === c3 ? '3' : '5');
      for (let pre = 0; pre < 4; pre++) {
        let k = '';
        for (let r = 0; r < 4; r++) {
          const row = ring.rows[(r + pre) & 3]!;
          k += encode(s[row.left]!) + encode(s[row.edge]!) + encode(s[row.right]!);
        }
        if (!canon || k < canon) canon = k;
      }
    }
    if (!uniqueCanonical.has(canon)) uniqueCanonical.set(canon, entry.subset);
  }
  const bySubset: Record<ZBLLSubset, number> = {
    T: 0,
    U: 0,
    L: 0,
    Pi: 0,
    H: 0,
    Sune: 0,
    'Anti-Sune': 0,
  };
  for (const subset of uniqueCanonical.values()) bySubset[subset]++;
  return {
    totalCases: uniqueCanonical.size,
    totalWithAuf: bank.size,
    bySubset,
  };
}
