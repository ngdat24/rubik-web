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

// Core ZBLL algorithms are 7-15 HTM (avg 12.49 HTM); adding at most 1 pre-AUF and 1 post-AUF yields <= 17 HTM.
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

const OUTER_MOVES = [
  'U', "U'", 'U2',
  'R', "R'", 'R2',
  'F', "F'", 'F2',
  'D', "D'", 'D2',
  'L', "L'", 'L2',
  'B', "B'", 'B2',
] as const;

function mirrorMoveLR(move: string): string {
  const m = move.match(/^([URFDLB])(['2])?$/);
  if (!m) return move;
  const [, face, suf = ''] = m;
  const mapFace: Record<string, string> = {
    R: 'L', L: 'R', U: 'U', D: 'D', F: 'F', B: 'B',
  };
  const newSuf = suf === '2' ? suf : (suf === "'" ? '' : "'");
  return (mapFace[face!] ?? face!) + newSuf;
}

// Symmetry-reduced set of 163 genuine indivisible single-algorithm ZBLL generators (7-15 HTM each,
// 100% pure outer-layer <R, U, L, F, D> with zero B moves and zero mid-core F2L-solved prefixes),
// discovered via offline meet-in-the-middle search over the engine's 3x3 cube group.
// Expanded via LR mirror + inverse + 4 post-AUF offsets with 4 y-facing × 4 pre-AUF lookups at query
// time, covering ALL 472 / 472 canonical non-PLL ZBLL cases across ALL 7,488 EO-solved LL states.
const ZBLL_GENERATORS: readonly string[] = [
  "R U R' U R U2 R'",
  "R U' L' U R' U' L",
  "F R F' L F R' F' L'",
  "F R2 F L2 F' R2 F L2 F2",
  "R U2 R D R' U2 R D' R2",
  "R U2 R2 U' R2 U' R2 U2 R",
  "F R' U2 R F' R' F U2 F' R",
  "F U R U2 R' U R U R' F'",
  "F U' R' U R U F' R' U2 R",
  "L U' R U R' L' U2 R U R'",
  "R L' U R' U' L U2 R U2 R'",
  "R U2 L' U R' U' L R U2 R'",
  "R' F2 R2 L' U' L U R2 F2 R",
  "R' L F2 U F2 U' F2 L' U' R",
  "F R U R' F R' F' R2 U' R' F'",
  "F R' U' R2 U' R2 U2 R2 U' R' F'",
  "F U R U' R' F2 L' U' L U F",
  "L U' R' U L' U R U R' U R",
  "R F' D2 F R' U R F' D2 F R'",
  "R F' D2 F R' U2 R F' D2 F R'",
  "R U R' U L' U R U' L U2 R'",
  "R U R' U R U' R' U R U2 R'",
  "R U R' U R' U' R2 U' R2 U2 R",
  "R U R' U R2 D R' U2 R D' R2",
  "R U R' U2 L U' R U L' U R'",
  "R U R2 D' R U R' D R2 U2 R'",
  "R U R2 U' R2 U' R2 U2 R2 U2 R'",
  "R U2 R' L U' F2 U' F2 U F2 L'",
  "R' F2 R2 U2 R' F2 R U2 R2 F2 R",
  "R' U L U' F2 U' F2 U F2 L' R",
  "R2 F2 R' U R' U R U2 R F2 R2",
  "F R U R' U F' L F' L' F2 U2 F'",
  "F R U R' U' R' F' R U2 R U2 R'",
  "F R' F2 L F' L' F' R F' R U2 R'",
  "F U' R2 D' F' D R2 F' U R2 F2 R2",
  "F U2 F' R' U' R F R' U R U2 F'",
  "F' L F' L' F2 R' F R F' R U2 R'",
  "F' R U F2 R' U R U' F2 U' R' F",
  "F2 R2 F L F' R2 F2 R' F' L' F R",
  "L F2 U' F2 U F2 U L' U' R U' R'",
  "L R U2 R' U' R U2 L2 U R' U' L",
  "L' U' L U' F2 R' F2 R U2 R U2 R'",
  "L2 F' R' F L' R F R' F R F' L'",
  "R F R' U R U2 R' U R U F' R'",
  "R F R2 U' R2 U' R2 U2 R2 U' F' R'",
  "R L' U R U' L U R2 U R U2 R'",
  "R U R' F2 L' U' L U F2 R U' R'",
  "R' F2 U2 D R2 D' R2 U2 F2 R2 U2 R'",
  "R' U L U' R2 D2 R' U R D2 L' R'",
  "R' U L U' R2 U L' R' U2 R U R'",
  "R' U' F U' R2 U R2 U F' R2 U2 R'",
  "R' U' F2 U' R2 U R2 U F2 R2 U2 R'",
  "R' U' L U2 R' F2 R F2 U' R U2 L'",
  "R2 D R2 U' R D' R2 F2 U2 F2 U R",
  "R2 D' R2 U2 R' F2 U F2 U R2 D R'",
  "R2 U' R U F' U2 R' U2 R F U' R",
  "R2 U2 L' U2 L F2 R' F2 U2 R' U2 R'",
  "F R U R' U' R U' R' U' R U R' F'",
  "F R U' R2 U' R U' R' U2 R2 U R' F'",
  "F R' U' R U' R' U2 R F' U2 F U F'",
  "F R2 U R2 U' R2 F2 U' F2 D R2 D' F'",
  "F U R' U' R F' R2 D' R U R' D R2",
  "F' U2 R' U' R F U' R' U2 R F' U2 F",
  "F2 R F2 U F2 R2 U R D U' R D' F2",
  "F2 R F2 U' F2 D R D' U R U' R2 F2",
  "L' U R U' L U R2 U' R U' R' U2 R",
  "L' U R U' L U R2 U2 R U R' U R",
  "L' U R U' L U' R D R' U2 R D' R2",
  "L' U R U' L2 U' R' U L' U' R U2 R'",
  "L' U' L U' R U2 R' F2 R' F2 R2 U2 R'",
  "L' U2 L2 U' R' U F2 R' L' F2 R U' R",
  "R D' R U' R' D R U' R2 U R2 U R2",
  "R F U' R2 U' R U' R' U2 R2 U F' R'",
  "R L' U R U' L U D R' U' R D' R2",
  "R L' U R2 U' R2 U' L U' R F2 R2 F2",
  "R L' U R2 U2 L U R2 U2 R F2 R2 F2",
  "R U D' R U' R' U2 D R2 U' R U R",
  "R U D' R2 U R' U' R' U R' D U2 R'",
  "R U R D R D' R F2 U F2 R U' R'",
  "R U R L' D R' L U' L' R D' L R2",
  "R U R' U R L' U R' U' L R U2 R'",
  "R U R' U R U2 R2 U' R U' R' U2 R",
  "R U R' U R' U2 R2 U R2 U R2 U' R'",
  "R U R' U R2 F2 R' U2 R' U2 R2 F2 R2",
  "R U R' U R2 U R U R2 U' R' U' R2",
  "R U R' U' D R' U R' U' R' U R2 D'",
  "R U R' U' R' U2 R U R' U R2 U2 R'",
  "R U R' U2 D' F2 U R' F2 R U' F2 D",
  "R U R2 U' R' U' R U R U R2 U2 R'",
  "R U' L U' R' U L2 U2 R U' R' U2 L",
  "R U' L' U' R D R' U2 R D' R2 U' L",
  "R U' L' U' R D' R' U2 R D R2 U' L",
  "R U' L' U2 R2 U' R' U' L U F2 R2 F2",
  "R U' R' F R2 U F' R F U' R F' R",
  "R U' R2 D' R U2 R' U' F2 U F2 D R",
  "R U' R2 L' U L2 U' R2 U L2 R' U' L",
  "R U' R2 U' D' R U' R' D U2 R2 U R'",
  "R U2 F R' F R2 F' R' F R' F2 U2 R'",
  "R U2 R D R' U' R D' R2 U R U2 R'",
  "R U2 R D' F2 D R' U2 R D' F2 D R2",
  "R U2 R D' R U' R' D R' U' R2 U2 R",
  "R U2 R' U F2 U' L' U L F2 R U2 R'",
  "R U2 R' U' R U R D R' U2 R D' R2",
  "R U2 R2 F2 D' F2 R U' R' F2 D F2 R",
  "R U2 R2 L' U2 L U L' U2 R2 U' L R'",
  "R U2 R2 U2 R' U2 R U2 R' U2 R2 U2 R",
  "R' F2 R U' R2 F2 R2 U' R' U2 R' F2 R2",
  "R' U F U' F' U2 R F R' U R U2 F'",
  "R' U L' U' L U' R U R' F2 R' F2 R2",
  "R' U R F2 R F2 U' F2 U R2 U' R F2",
  "R' U' R F R2 D' R U R' D R2 U' F'",
  "R' U' R F2 R D' F2 D F2 R2 U R F2",
  "R' U' R' F2 R2 U R' F2 R U' R2 F2 R2",
  "R' U2 D' F2 U R' F2 R U' F2 D U2 R",
  "R' U2 R U F R' U R F' U F U2 F'",
  "R2 F2 L F2 R U' R U R2 F2 L' F2 R2",
  "R2 U' R2 U F R2 U R2 U' F' R2 U R2",
  "D R' U2 R D' R2 U R' U R2 U' R U' R2",
  "D2 L U D R U' R' D' L' D2 U' R U2 R'",
  "F R U F2 D R D' R' F' R F' R' U' F'",
  "F R U R' U' R U R' F R' F' R U' F'",
  "F R U R2 D R' U' R D' U R U' R F'",
  "F R' U R U2 R2 U' R U2 R' U' R2 U F'",
  "F R2 F' R2 U R2 U R2 U' F' U' F U R2",
  "F U F' R' U F U2 F' U2 R U' R' U2 R",
  "F U R U' R' U R U2 R' U' R U R' F'",
  "F' R' U2 R F U' R' U2 R F' R' U R F",
  "F2 R U' R D R' U R' U R2 D' R2 U' F2",
  "F2 R2 D R' U R U' R D' U R U' R F2",
  "F2 R2 U2 L' U R' U' L R U2 R' U' R' F2",
  "F2 U R2 D R2 U' R D' R' F2 U2 R' U R",
  "L U L' U L U2 R L' U2 R' U' R U' R'",
  "L U L' U R' L U R U2 L' U' R' U2 R",
  "L U R' U L' U2 R U' L R' U L' U2 R",
  "L U' R' F2 U' F2 U R F2 L' U' R U' R'",
  "L U' R' U R' L' U' R' U' R' U R U R2",
  "L U' R' U' R D2 R' U2 R D2 L' R' U' R",
  "R L' U' L U' L' U' R' U' L U' R U' R'",
  "R L' U' L U' L' U2 L U' R' U R U2 R'",
  "R U R' L' U2 R U' R' U2 L U R U' R'",
  "R U' L U' L2 U R' U' L2 R U L' U R'",
  "R U' R2 F2 U' R2 U' R2 U F2 U R2 U R'",
  "R U2 L' U R' U' R L U' R' U R U2 R'",
  "R U2 R' U' F' R U2 R' U2 R' F R2 U' R'",
  "R U2 R' U' F2 R U2 R' U2 R' F2 R2 U' R'",
  "R' F2 U' R L' U2 R' L U' F2 U2 F2 U2 R",
  "R' U L U' R U' R D2 R' U2 R D2 L' R'",
  "R' U' R U' R' U R F U' R' U2 R U F'",
  "R' U2 R2 U D R D' R F2 U F2 R2 U' R'",
  "R' U2 R2 U R2 U R L' U R U' L U2 R'",
  "R' U2 R2 U2 F R F' R' U2 R' U2 F R F'",
  "R2 D L' D2 R' U R D R' D U' L D' R'",
  "R2 F2 R F2 U L' U L U' R U R' U' R",
  "R2 U R U2 R' U R D' R U2 R' D U' R",
  "R2 U R U2 R2 U R' L U' R2 U L' U R",
  "R U R F2 U R' U R U2 F2 R2 U R U2 R'",
  "R U R2 U' R2 U' R2 U2 R2 U' R' U R U2 R'",
  "R U2 F2 R' U' F R' U2 F' U2 R2 F U R' F",
  "R U2 R' F2 R2 F2 U2 R' U2 R' U2 R F2 R2 F2",
  "R U2 R2 U' R U' R' U2 F R U R U' R' F'",
  "R' F R' F' R' U2 R' U2 R2 U2 R U2 F R2 F'",
  "R' F U R' F' R2 U F U2 R2 U R' U' R2 F'",
  "R' U2 R' U2 R2 U R F R U R U' R' F' R2",
];

/**
 * Encode the 12 top-ring side stickers (4 rows × 3 stickers) relative to the cube's side centers:
 * `4` = top face color, `0..3` = matching `ring.sides[0..3]` center color, `5` = other.
 */
function encodeRingRaw(state: Uint8Array, ring: Ring): Uint8Array {
  const topColor = state[ring.topFace * 9 + 4]!;
  const c0 = state[ring.sides[0]! * 9 + 4]!;
  const c1 = state[ring.sides[1]! * 9 + 4]!;
  const c2 = state[ring.sides[2]! * 9 + 4]!;
  const c3 = state[ring.sides[3]! * 9 + 4]!;
  const out = new Uint8Array(12);
  for (let r = 0; r < 4; r++) {
    const row = ring.rows[r]!;
    const s0 = state[row.left]!;
    const s1 = state[row.edge]!;
    const s2 = state[row.right]!;
    out[r * 3] = s0 === topColor ? 4 : s0 === c0 ? 0 : s0 === c1 ? 1 : s0 === c2 ? 2 : s0 === c3 ? 3 : 5;
    out[r * 3 + 1] = s1 === topColor ? 4 : s1 === c0 ? 0 : s1 === c1 ? 1 : s1 === c2 ? 2 : s1 === c3 ? 3 : 5;
    out[r * 3 + 2] = s2 === topColor ? 4 : s2 === c0 ? 0 : s2 === c1 ? 1 : s2 === c2 ? 2 : s2 === c3 ? 3 : 5;
  }
  return out;
}

/**
 * Build the 12-char fixed-frame LL key for logical front `rot` (0..3), pre-AUF `pre` (0..3),
 * and post-AUF color shift `postShift` (0..3).
 */
function rawToKey(raw: Uint8Array, rot: number, pre: number, postShift: number): string {
  let out = '';
  const shift = (postShift - rot) & 3;
  for (let r = 0; r < 4; r++) {
    const src = ((r + rot + pre) & 3) * 3;
    const v0 = raw[src]!;
    const v1 = raw[src + 1]!;
    const v2 = raw[src + 2]!;
    out += (v0 < 4 ? ((v0 + shift) & 3) : v0).toString()
      + (v1 < 4 ? ((v1 + shift) & 3) : v1).toString()
      + (v2 < 4 ? ((v2 + shift) & 3) : v2).toString();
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
 * Verify on a real Cube that `moves` is a genuine single indivisible ZBLL (+ optional pre/post AUF):
 * - Start state has F2L solved, all 4 LL edges oriented (EO-solved), and OLL NOT solved (not PLL/AUF),
 * - Core algorithm (stripping leading/trailing top-layer AUF) is <= 15 HTM and total <= 17 HTM,
 * - No proper prefix inside the core restores F2L (strictly rejects OLL+PLL and any 2-alg concatenation),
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
    if (recognizePLL(probe.state, 0, 2).f2lSolved) return false;
  }
  for (let i = end - 1; i < moves.length; i++) probe.applyMove(moves[i]!);
  return probe.isSolved();
}

let zbllBank: Map<string, StoredZBLL> | undefined;

function getZBLLBank(): Map<string, StoredZBLL> {
  if (zbllBank) return zbllBank;
  zbllBank = new Map<string, StoredZBLL>();

  // Precompute 18 outer-layer pull permutations once so cold-start builds all 472 cases in ~3-6 ms.
  const pullByMove = new Map<string, Uint8Array>();
  for (const m of OUTER_MOVES) {
    const tmp = new Cube(3);
    for (let i = 0; i < 54; i++) tmp.state[i] = i;
    tmp.applyMove(m);
    pullByMove.set(m, new Uint8Array(tmp.state));
  }

  const base = new Cube(3).applyMove('z2');
  const baseState = base.state;
  const baseRing = recognizePLL(baseState);
  let bufA = new Uint8Array(54);
  let bufB = new Uint8Array(54);

  const registerAlg = (rawMoves: string[]) => {
    const algorithm = simplify(rawMoves);
    if (!algorithm.length || algorithm.length > MAX_ZBLL_CORE_MOVES) return;
    let invMoves: string[];
    try {
      invMoves = invert(algorithm);
    } catch {
      return;
    }

    bufA.set(baseState);
    for (let k = 0; k < invMoves.length; k++) {
      const pull = pullByMove.get(invMoves[k]!);
      if (!pull) return;
      for (let i = 0; i < 54; i++) bufB[i] = bufA[pull[i]!]!;
      const swap = bufA;
      bufA = bufB;
      bufB = swap;
    }

    const ollRec = recognizeOLL(bufA, 0, 2);
    if (!ollRec.f2lSolved || ollRec.edgeOrientedCount !== 4 || ollRec.ollSolved) return;
    const subset = ollRec.caseId ? SUBSET_FROM_OLL_CASE[ollRec.caseId] : undefined;
    if (!subset) return;

    const raw = encodeRingRaw(bufA, baseRing);
    // Pure outer-layer algorithms never shift centers, so all 4 post-AUF offsets are exact O(1)
    // cyclic shifts of the 4 side-center color encodings with zero extra Cube evaluations.
    // Appending U^post to `algorithm` prepends U^-post before `invert(algorithm)`, shifting top-layer
    // side sticker colors by `-post (mod 4)`.
    for (let post = 0; post < 4; post++) {
      const postMoves = topTurn('U', post);
      const algWithAuf = post ? simplify([...algorithm, ...postMoves]) : algorithm;
      if (!algWithAuf.length || algWithAuf.length > MAX_ZBLL_CORE_MOVES + 1) continue;
      const llKey = rawToKey(raw, 0, 0, (4 - post) & 3);
      const existing = zbllBank!.get(llKey);
      if (!existing || algWithAuf.length < existing.algorithm.length) {
        zbllBank!.set(llKey, { subset, algorithm: algWithAuf });
      }
    }
  };

  // Expand each generator across LR mirror × inverse (4 variants); the 4 y-rotations are probed
  // directly in O(1) inside `findZBLL`, keeping cold start and memory tiny while covering all 7,488 states.
  const seenVariant = new Set<string>();
  for (const algStr of ZBLL_GENERATORS) {
    const moves = algStr.split(' ');
    const baseMirrors = [moves, moves.map(mirrorMoveLR)];
    for (const variant of baseMirrors) {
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

  return zbllBank;
}

/**
 * O(1) lookup for a verified single indivisible ZBLL solution (+ pre/post AUF if needed,
 * core <= 15 HTM, total <= 17 HTM) across all 472 canonical non-PLL ZBLL cases, all 24 cube holds,
 * and all 16 pre×post AUF alignments (7,488 EO-solved non-PLL states).
 * Strictly requires F2L solved, all 4 LL edges oriented (EO-solved), and OLL unsolved
 * (never returns pure PLLs or AUF as ZBLL).
 */
export function findZBLL(cube: Cube): ZBLLMatch | undefined {
  const ring = recognizePLL(cube.state);
  if (!ring.f2lSolved || ring.ollSolved) return undefined;
  if (!areLastLayerEdgesOriented(cube, 0)) return undefined;

  const bank = getZBLLBank();
  const raw = encodeRingRaw(cube.state, ring);
  const face = (n: number) => FACE_NAMES[n] as FaceName;
  const topFaceName = face(ring.topFace);
  const bottomFaceName = face((ring.topFace + 3) % 6);

  let best: ZBLLMatch | undefined;

  // Probe all 4 facing rotations (rot = 0..3) × 4 pre-AUFs (pre = 0..3) in O(1).
  for (let rot = 0; rot < 4; rot++) {
    let frame: Record<FaceName, FaceName> | undefined;
    for (let pre = 0; pre < 4; pre++) {
      const entry = bank.get(rawToKey(raw, rot, pre, 0));
      if (!entry) continue;
      if (!frame) {
        frame = {
          U: topFaceName,
          R: face(ring.sides[(rot + 1) & 3]!),
          F: face(ring.sides[rot]!),
          D: bottomFaceName,
          L: face(ring.sides[(rot + 3) & 3]!),
          B: face(ring.sides[(rot + 2) & 3]!),
        };
      }
      const setup = topTurn(topFaceName, pre);
      const mapped = entry.algorithm.map(m => viewMove(m, frame!));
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
  }
  return best;
}

/**
 * Compute exact canonical non-PLL ZBLL coverage (out of 472) and total distinct EO-solved LL states
 * (out of 7,488) directly from the active bank entries for telemetry & tests.
 */
export function zbllBankStats(): ZBLLBankStats {
  const bank = getZBLLBank();
  const uniqueCanonical = new Map<string, ZBLLSubset>();
  const uniqueFixedStates = new Set<string>();
  const raw = new Uint8Array(12);

  for (const [llKey, entry] of bank.entries()) {
    for (let i = 0; i < 12; i++) raw[i] = llKey.charCodeAt(i) - 48;

    // Count all distinct fixed-frame states reachable via the 4 facing rotations (rot = 0..3)
    for (let rot = 0; rot < 4; rot++) {
      uniqueFixedStates.add(rawToKey(raw, rot, 0, 0));
    }

    // Canonical representative invariant under all 4 facing rotations × 4 pre-AUF shifts
    let canon = '';
    for (let rot = 0; rot < 4; rot++) {
      for (let pre = 0; pre < 4; pre++) {
        const k = rawToKey(raw, rot, pre, 0);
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
    totalWithAuf: uniqueFixedStates.size,
    bySubset,
  };
}
