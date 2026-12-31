import { Cube, FACE_NAMES, f2lSolved, simplify } from '@rubik/engine';
import { recognizeF2L } from './f2l-recognition';
import { layerRing, recognizeOLL } from './oll';
import { fastCanonicalLLCost16, getCanonicalLL16Indices } from './onelll-bank';
import { recognizePLL } from './pll';
import { RAW_LAST_SLOT_ALGS } from './winter-variation';

type Position = ReturnType<typeof recognizeF2L>;
type Pair = Position['slots'][number];

export interface LastSlotLookaheadCandidate {
  moves: string[];
  /** Exact combined estimate (f2lLen - joinSave + llCost) used to rank joint last-slot + LL quality. */
  jointScore: number;
  /** Exact LL cost predicted in O(1) (0=solved, 1=AUF, 6..18=1LLL, 10=pure PLL). */
  llCost: number;
  technique?: 'sledge' | 'wv' | 'ollSkip';
}

export interface LastSlotBankStats {
  coveredPairs: number;
  totalAlgs: number;
  avgPerPair: number;
  minPerPair: number;
  maxPerPair: number;
}

const OUTER_MOVES = [
  'U', "U'", 'U2',
  'R', "R'", 'R2',
  'F', "F'", 'F2',
  'D', "D'", 'D2',
  'L', "L'", 'L2',
  'B', "B'", 'B2',
] as const;
const MOVE_SUFFIXES = ['', "'", '2'] as const;
const INV_MOVE = [1, 0, 2, 4, 3, 5, 7, 6, 8, 10, 9, 11, 13, 12, 14, 16, 15, 17] as const;
const URF_INV = [1, 0, 2, 4, 3, 5, 7, 6, 8] as const;
const URF_FACE = [0, 0, 0, 1, 1, 1, 2, 2, 2] as const;
const MOVE_TO_IDX = new Map<string, number>(OUTER_MOVES.map((m, i) => [m, i]));

// Precompute 18 outer-face forward sticker permutations and reverse pull permutations once
const forwardPerms: Uint8Array[] = [];
const pullPerms: Uint8Array[] = [];
for (let m = 0; m < 18; m++) {
  const c = new Cube(3);
  for (let i = 0; i < 54; i++) c.state[i] = i;
  c.applyMove(OUTER_MOVES[m]!);
  const pull = new Uint8Array(c.state);
  const fwd = new Uint8Array(54);
  for (let i = 0; i < 54; i++) fwd[pull[i]!] = i;
  pullPerms.push(pull);
  forwardPerms.push(fwd);
}

interface LastSlotAlgEntry {
  moves: Uint8Array;
  firstMove: number;
  /** Pull permutation mapping each of the 16 canonical LL stickers to its source sticker index (0..53) before the alg. */
  llPull16: Uint8Array;
  /** Subtle tie-break penalty for non-<R,U,F> moves (L/D/B) to prefer ergonomic fingertricks on equal HTM. */
  ergoPenalty: number;
}

interface SlotHoldMap {
  /** Maps user sticker index 0..53 -> canonical z2 (D=white, FR=open slot) sticker index. */
  toCanonSticker: Uint8Array;
  /** Maps canonical z2 sticker index 0..53 -> user sticker index. */
  fromCanonSticker: Uint8Array;
  /** Maps canonical face 0..5 -> user face 0..5. */
  canonFaceToUser: Uint8Array;
}

interface LastSlotBank {
  /** Lists of distinct-LL-effect last-slot algorithms keyed by canonical `frCorner * 54 + frEdge`, sorted by length. */
  byPair: Map<number, LastSlotAlgEntry[]>;
  /** Maps `crossFace * 6 + frontFace` -> SlotHoldMap for all 24 valid (crossFace, slotFrontFace) frames. */
  holdMaps: (SlotHoldMap | undefined)[];
  /** Canonical z2 FR corner & edge target stickers. */
  frCTarget: number;
  frETarget: number;
  /** Canonical z2 center colors for faces 0..5. */
  canonCenterColors: Uint8Array;
  /** Canonical z2 PLL side-ring face indices [F, R, B, L] matching `recognizePLL(base, 0, 2).sides`. */
  canonRingFaces: Uint8Array;
  /** Precomputed 4 U-turn forward permutations on canonical z2 frame: id, U, U2, U'. */
  uFwdPerms: Uint8Array[];
  /** Precomputed 4 U-turn pull permutations on canonical z2 frame: id, U, U2, U'. */
  uPullPerms: Uint8Array[];
  /** Canonical LL 16 sticker indices from onelll-bank. */
  ll16Indices: Uint8Array;
}

let cachedLastSlotBank: LastSlotBank | undefined;

function buildSlotHoldMaps(): (SlotHoldMap | undefined)[] {
  const maps = new Array<SlotHoldMap | undefined>(36);
  const canonCube = new Cube(3).applyMove('z2');
  const canonCenterColors = [0, 1, 2, 3, 4, 5].map(f => canonCube.state[f * 9 + 4]!);
  const bases = [[], ['x'], ['x2'], ["x'"], ['z'], ["z'"]];
  const yRots = [[], ['y'], ['y2'], ["y'"]];

  for (const b of bases) {
    for (const y of yRots) {
      const rotMoves = [...b, ...y];
      const cColor = canonCube.clone().applyMoves(rotMoves);
      const userCrossFace = [0, 1, 2, 3, 4, 5].find(f => cColor.state[f * 9 + 4] === canonCenterColors[3])!;
      const userFrontFace = [0, 1, 2, 3, 4, 5].find(f => cColor.state[f * 9 + 4] === canonCenterColors[2])!;
      const canonFaceToUser = new Uint8Array(6);
      for (let cf = 0; cf < 6; cf++) {
        canonFaceToUser[cf] = [0, 1, 2, 3, 4, 5].find(f => cColor.state[f * 9 + 4] === canonCenterColors[cf])!;
      }
      const cIdx = new Cube(3);
      for (let i = 0; i < 54; i++) cIdx.state[i] = i;
      cIdx.applyMoves(rotMoves);
      const toCanonSticker = new Uint8Array(54);
      const fromCanonSticker = new Uint8Array(54);
      for (let u = 0; u < 54; u++) {
        const c = cIdx.state[u]!;
        toCanonSticker[u] = c;
        fromCanonSticker[c] = u;
      }
      maps[userCrossFace * 6 + userFrontFace] = { toCanonSticker, fromCanonSticker, canonFaceToUser };
    }
  }
  return maps;
}

function mirrorLRMove(m: string): string {
  const f = m[0]!;
  const suf = m.slice(1);
  const mf = f === 'R' ? 'L' : f === 'L' ? 'R' : f;
  const msuf = suf === '2' ? '2' : suf === "'" ? '' : "'";
  return mf + msuf;
}

function getLastSlotBank(): LastSlotBank {
  if (cachedLastSlotBank) return cachedLastSlotBank;

  const base = new Cube(3).applyMove('z2');
  const f2lBase = recognizeF2L(base.state, 0);
  const frSlot = f2lBase.slots.find(s => s.sides.includes('F') && s.sides.includes('R'))!;
  const otherSlots = f2lBase.slots.filter(s => s !== frSlot);
  const frCTarget = frSlot.corner.targetStickers[0]!;
  const frETarget = frSlot.edge.targetStickers[0]!;
  const allKeep = [28, 30, 32, 34];
  for (const sl of otherSlots) {
    allKeep.push(sl.corner.targetStickers[0]!, sl.edge.targetStickers[0]!);
  }
  const ll16Indices = getCanonicalLL16Indices();

  // Active keep stickers that move under <U, R, F> (only 6 stickers: DF, DR, BR_c, BR_e, FL_c, FL_e!)
  const ak = allKeep.filter(st => {
    for (let m = 0; m < 9; m++) if (forwardPerms[m]![st] !== st) return true;
    return false;
  });
  const ak0 = ak[0]!, ak1 = ak[1]!, ak2 = ak[2]!, ak3 = ak[3]!, ak4 = ak[4]!, ak5 = ak[5]!;
  const kKey = (a0: number, a1: number, a2: number, a3: number, a4: number, a5: number) =>
    (((((a0 * 54 + a1) * 54 + a2) * 54 + a3) * 54 + a4) * 54 + a5);

  // 1. Flat MITM over <U, R, F> depth 1..5 + 1..5 (9,330 nodes total) -> covers ALL 149/149 last-slot states
  //    with 3,352 distinct-LL-effect pure <R, U, F> inserts (3..10 HTM, zero B/slice moves, anti-concatenated)!
  const MAX_N = 9400;
  const nSt = new Uint8Array(MAX_N * 6);
  const nPath = new Uint32Array(MAX_N);
  const nLF = new Int8Array(MAX_N);
  let count = 0;

  const byKeep = new Map<number, number[]>();
  const addK = (kk: number, idx: number) => {
    let arr = byKeep.get(kk);
    if (!arr) { arr = []; byKeep.set(kk, arr); }
    arr.push(idx);
  };

  let startIdx = 0;
  let endIdx = 0;
  // Depth 1: first move != U (since pre-AUF is scanned separately for 0..1 U move)
  for (let ti = 3; ti < 9; ti++) {
    const p = forwardPerms[ti]!;
    const off = count * 6;
    const s0 = p[ak0]!, s1 = p[ak1]!, s2 = p[ak2]!, s3 = p[ak3]!, s4 = p[ak4]!, s5 = p[ak5]!;
    nSt[off] = s0; nSt[off + 1] = s1; nSt[off + 2] = s2; nSt[off + 3] = s3; nSt[off + 4] = s4; nSt[off + 5] = s5;
    nPath[count] = 1 | (ti << 3);
    nLF[count] = URF_FACE[ti]!;
    addK(kKey(s0, s1, s2, s3, s4, s5), count);
    count++;
  }
  endIdx = count;

  for (let d = 2; d <= 5; d++) {
    const shift = 3 + (d - 1) * 4;
    const nextStart = endIdx;
    for (let i = startIdx; i < endIdx; i++) {
      const off = i * 6;
      const s0 = nSt[off]!, s1 = nSt[off + 1]!, s2 = nSt[off + 2]!, s3 = nSt[off + 3]!, s4 = nSt[off + 4]!, s5 = nSt[off + 5]!;
      const lf = nLF[i]!;
      const pp = nPath[i]! & ~7;
      for (let ti = 0; ti < 9; ti++) {
        const tf = URF_FACE[ti]!;
        if (tf === lf) continue;
        const p = forwardPerms[ti]!;
        const r0 = p[s0]!, r1 = p[s1]!, r2 = p[s2]!, r3 = p[s3]!, r4 = p[s4]!, r5 = p[s5]!;
        const no = count * 6;
        nSt[no] = r0; nSt[no + 1] = r1; nSt[no + 2] = r2; nSt[no + 3] = r3; nSt[no + 4] = r4; nSt[no + 5] = r5;
        nPath[count] = pp | d | (ti << shift);
        nLF[count] = tf;
        addK(kKey(r0, r1, r2, r3, r4, r5), count);
        count++;
      }
    }
    startIdx = nextStart;
    endIdx = count;
  }

  // Deduplicate per (frStartCorner, frStartEdge) by exact 16-sticker LL pull permutation
  const dedup = new Map<number, Map<string, LastSlotAlgEntry>>();
  const seqBuf = new Uint8Array(12);
  const pullBuf = new Uint8Array(16);
  const ksBuf = new Uint8Array(allKeep.length);

  const registerAlg = (seq: Uint8Array, len: number, checkAllKeep: boolean) => {
    if (len < 3 || len > 11) return;
    // Canonical core must not start or end with U (pre-AUF handled outside, last move must close FR)
    if (seq[0]! < 3 || seq[len - 1]! < 3) return;

    // Trace backwards from solved: verify all keep stickers stay fixed at start & NO premature f2lSolved inside!
    let c = frCTarget;
    let e = frETarget;
    if (!checkAllKeep) {
      let k0 = ak0, k1 = ak1, k2 = ak2, k3 = ak3, k4 = ak4, k5 = ak5;
      for (let k = len - 1; k >= 0; k--) {
        const p = forwardPerms[INV_MOVE[seq[k]!]!]!;
        c = p[c]!; e = p[e]!;
        k0 = p[k0]!; k1 = p[k1]!; k2 = p[k2]!; k3 = p[k3]!; k4 = p[k4]!; k5 = p[k5]!;
        if (k > 0 && c === frCTarget && e === frETarget && k0 === ak0 && k1 === ak1 && k2 === ak2 && k3 === ak3 && k4 === ak4 && k5 === ak5) {
          return;
        }
      }
      if (c === frCTarget && e === frETarget) return;
    } else {
      const kLen = allKeep.length;
      for (let j = 0; j < kLen; j++) ksBuf[j] = allKeep[j]!;
      for (let k = len - 1; k >= 0; k--) {
        const p = forwardPerms[INV_MOVE[seq[k]!]!]!;
        c = p[c]!; e = p[e]!;
        let allOk = c === frCTarget && e === frETarget;
        for (let j = 0; j < kLen; j++) {
          const nv = p[ksBuf[j]!]!;
          ksBuf[j] = nv;
          if (nv !== allKeep[j]) allOk = false;
        }
        if (k > 0 && allOk) return;
      }
      if (c === frCTarget && e === frETarget) return;
      for (let j = 0; j < kLen; j++) {
        if (ksBuf[j] !== allKeep[j]) return;
      }
    }

    // Compute exact 16-sticker pull permutation directly (only 16 elements x len steps — zero 54-byte copies!)
    for (let j = 0; j < 16; j++) pullBuf[j] = ll16Indices[j]!;
    for (let k = len - 1; k >= 0; k--) {
      const pull = pullPerms[seq[k]!]!;
      for (let j = 0; j < 16; j++) pullBuf[j] = pull[pullBuf[j]!]!;
    }
    const lk = String.fromCharCode(
      48 + pullBuf[0]!, 48 + pullBuf[1]!, 48 + pullBuf[2]!, 48 + pullBuf[3]!,
      48 + pullBuf[4]!, 48 + pullBuf[5]!, 48 + pullBuf[6]!, 48 + pullBuf[7]!,
      48 + pullBuf[8]!, 48 + pullBuf[9]!, 48 + pullBuf[10]!, 48 + pullBuf[11]!,
      48 + pullBuf[12]!, 48 + pullBuf[13]!, 48 + pullBuf[14]!, 48 + pullBuf[15]!,
    );

    let ergoPenalty = 0;
    for (let k = 0; k < len; k++) {
      if (seq[k]! >= 9) ergoPenalty++;
    }

    const pk = c * 54 + e;
    let bucket = dedup.get(pk);
    if (!bucket) { bucket = new Map(); dedup.set(pk, bucket); }
    const prev = bucket.get(lk);
    if (!prev || len < prev.moves.length || (len === prev.moves.length && ergoPenalty < prev.ergoPenalty)) {
      bucket.set(lk, {
        moves: seq.slice(0, len),
        firstMove: seq[0]!,
        llPull16: pullBuf.slice(),
        ergoPenalty,
      });
    }
  };

  for (const arr of byKeep.values()) {
    if (arr.length < 2) continue;
    for (let ia = 0; ia < arr.length; ia++) {
      const idxA = arr[ia]!;
      const lfA = nLF[idxA]!;
      const pA = nPath[idxA]!;
      const lenA = pA & 7;
      for (let ib = 0; ib < arr.length; ib++) {
        if (ia === ib) continue;
        const idxB = arr[ib]!;
        if (lfA === nLF[idxB]!) continue;
        const pB = nPath[idxB]!;
        const lenB = pB & 7;
        const tot = lenA + lenB;
        if (tot < 3 || tot > 10) continue;
        for (let k = 0; k < lenA; k++) seqBuf[k] = (pA >>> (3 + k * 4)) & 15;
        for (let k = 0; k < lenB; k++) seqBuf[lenA + k] = URF_INV[(pB >>> (3 + (lenB - 1 - k) * 4)) & 15]!;
        registerAlg(seqBuf, tot, false);
      }
    }
  }

  // 1b. Flat MITM over <U, R, F, L> depth 1..4 + 1..4 (7,380 nodes total, ~15 ms) -> adds every 3..8 move
  //     <R, U, F, L> commutator / Niklas / OLL-skip / LL-skip insert (e.g. L' U R U' L, R U' L' U R' U' L).
  //     Under <U, R, F, L> exactly 9 keep stickers move (54^9 < 2^53: collision-free safe JS integer!).
  const URFL_MOVES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 13, 14] as const;
  const URFL_FACE = [0, 0, 0, 1, 1, 1, 2, 2, 2, 4, 4, 4] as const;
  const akL = allKeep.filter(st => {
    for (let j = 0; j < 12; j++) if (forwardPerms[URFL_MOVES[j]!]![st] !== st) return true;
    return false;
  });
  if (akL.length === 9) {
    const l0 = akL[0]!, l1 = akL[1]!, l2 = akL[2]!, l3 = akL[3]!, l4 = akL[4]!, l5 = akL[5]!, l6 = akL[6]!, l7 = akL[7]!, l8 = akL[8]!;
    const MAX_L = 7400;
    const lSt = new Uint8Array(MAX_L * 9);
    const lPath = new Uint32Array(MAX_L);
    const lLF = new Int8Array(MAX_L);
    const lHasL = new Uint8Array(MAX_L);
    let lCount = 0;
    const byKeepL = new Map<number, number[]>();
    const addKL = (kk: number, idx: number) => {
      let arr = byKeepL.get(kk);
      if (!arr) { arr = []; byKeepL.set(kk, arr); }
      arr.push(idx);
    };

    let lStart = 0;
    for (let ti = 3; ti < 12; ti++) {
      const m = URFL_MOVES[ti]!;
      const p = forwardPerms[m]!;
      const off = lCount * 9;
      const r0 = p[l0]!, r1 = p[l1]!, r2 = p[l2]!, r3 = p[l3]!, r4 = p[l4]!, r5 = p[l5]!, r6 = p[l6]!, r7 = p[l7]!, r8 = p[l8]!;
      lSt[off] = r0; lSt[off + 1] = r1; lSt[off + 2] = r2; lSt[off + 3] = r3; lSt[off + 4] = r4;
      lSt[off + 5] = r5; lSt[off + 6] = r6; lSt[off + 7] = r7; lSt[off + 8] = r8;
      lPath[lCount] = 1 | (ti << 3);
      lLF[lCount] = URFL_FACE[ti]!;
      lHasL[lCount] = ti >= 9 ? 1 : 0;
      const kk = (((((((r0 * 54 + r1) * 54 + r2) * 54 + r3) * 54 + r4) * 54 + r5) * 54 + r6) * 54 + r7) * 54 + r8;
      addKL(kk, lCount);
      lCount++;
    }
    let lEnd = lCount;
    for (let d = 2; d <= 4; d++) {
      const shift = 3 + (d - 1) * 4;
      const nextStart = lEnd;
      for (let i = lStart; i < lEnd; i++) {
        const off = i * 9;
        const s0 = lSt[off]!, s1 = lSt[off + 1]!, s2 = lSt[off + 2]!, s3 = lSt[off + 3]!, s4 = lSt[off + 4]!;
        const s5 = lSt[off + 5]!, s6 = lSt[off + 6]!, s7 = lSt[off + 7]!, s8 = lSt[off + 8]!;
        const lf = lLF[i]!;
        const pp = lPath[i]! & ~7;
        const hl = lHasL[i]!;
        for (let ti = 0; ti < 12; ti++) {
          const tf = URFL_FACE[ti]!;
          if (tf === lf) continue;
          const p = forwardPerms[URFL_MOVES[ti]!]!;
          const r0 = p[s0]!, r1 = p[s1]!, r2 = p[s2]!, r3 = p[s3]!, r4 = p[s4]!;
          const r5 = p[s5]!, r6 = p[s6]!, r7 = p[s7]!, r8 = p[s8]!;
          const no = lCount * 9;
          lSt[no] = r0; lSt[no + 1] = r1; lSt[no + 2] = r2; lSt[no + 3] = r3; lSt[no + 4] = r4;
          lSt[no + 5] = r5; lSt[no + 6] = r6; lSt[no + 7] = r7; lSt[no + 8] = r8;
          lPath[lCount] = pp | d | (ti << shift);
          lLF[lCount] = tf;
          lHasL[lCount] = hl | (ti >= 9 ? 1 : 0);
          const kk = (((((((r0 * 54 + r1) * 54 + r2) * 54 + r3) * 54 + r4) * 54 + r5) * 54 + r6) * 54 + r7) * 54 + r8;
          addKL(kk, lCount);
          lCount++;
        }
      }
      lStart = nextStart;
      lEnd = lCount;
    }

    for (const arr of byKeepL.values()) {
      if (arr.length < 2) continue;
      for (let ia = 0; ia < arr.length; ia++) {
        const idxA = arr[ia]!;
        const lfA = lLF[idxA]!;
        const pA = lPath[idxA]!;
        const lenA = pA & 7;
        const hA = lHasL[idxA]!;
        for (let ib = 0; ib < arr.length; ib++) {
          if (ia === ib) continue;
          const idxB = arr[ib]!;
          if ((hA | lHasL[idxB]!) === 0) continue; // pure <U,R,F> already exhaustively covered above
          if (lfA === lLF[idxB]!) continue;
          const pB = lPath[idxB]!;
          const lenB = pB & 7;
          const tot = lenA + lenB;
          if (tot < 3 || tot > 8) continue;
          for (let k = 0; k < lenA; k++) seqBuf[k] = URFL_MOVES[(pA >>> (3 + k * 4)) & 15]!;
          for (let k = 0; k < lenB; k++) seqBuf[lenA + k] = INV_MOVE[URFL_MOVES[(pB >>> (3 + (lenB - 1 - k) * 4)) & 15]!]!;
          registerAlg(seqBuf, tot, true);
        }
      }
    }
  }

  // 2. Also fold in curated <R, U, F, L, D> WV/SV/CLS algorithms (and y-shifted LR mirrors) so
  //    short L/D OLL-skip / VLS gems (e.g. L' U R U' L U R', R2 D R' U' R D' R2) are evaluated seamlessly!
  const rotY: Record<string, string> = { L: 'F', F: 'R', R: 'B', B: 'L', U: 'U', D: 'D' };
  const tryRegisterStrMoves = (rawMoves: string[]) => {
    const simp = simplify(rawMoves);
    let beg = 0;
    let end = simp.length;
    while (beg < end && simp[beg]![0] === 'U') beg++;
    while (end > beg && simp[end - 1]![0] === 'U') end--;
    const core = simp.slice(beg, end);
    if (core.length < 3 || core.length > 11) return;
    for (let k = 0; k < core.length; k++) {
      const m = MOVE_TO_IDX.get(core[k]!);
      if (m === undefined) return;
      seqBuf[k] = m;
    }
    registerAlg(seqBuf, core.length, true);
  };
  for (const [, algStr] of RAW_LAST_SLOT_ALGS) {
    const moves = algStr.split(' ');
    tryRegisterStrMoves(moves);
    const mirrored = moves.map(mirrorLRMove).map(m => (rotY[m[0]!] ?? m[0]!) + m.slice(1));
    tryRegisterStrMoves(mirrored);
  }

  const byPair = new Map<number, LastSlotAlgEntry[]>();
  for (const [pk, m] of dedup.entries()) {
    byPair.set(
      pk,
      [...m.values()].sort((a, b) => a.moves.length - b.moves.length || a.ergoPenalty - b.ergoPenalty),
    );
  }

  const idPerm = Uint8Array.from({ length: 54 }, (_, i) => i);
  const uFwdPerms = [idPerm, forwardPerms[0]!, forwardPerms[2]!, forwardPerms[1]!]; // id, U, U2, U'
  const uPullPerms = [idPerm, pullPerms[0]!, pullPerms[2]!, pullPerms[1]!];
  const canonCenterColors = Uint8Array.from([0, 1, 2, 3, 4, 5], f => base.state[f * 9 + 4]!);
  const canonRingFaces = Uint8Array.from(recognizePLL(base.state, 0, 2).sides);

  cachedLastSlotBank = {
    byPair,
    holdMaps: buildSlotHoldMaps(),
    frCTarget,
    frETarget,
    canonCenterColors,
    canonRingFaces,
    uFwdPerms,
    uPullPerms,
    ll16Indices,
  };
  return cachedLastSlotBank;
}

/**
 * Verify on a real Cube that `moves` is a genuine indivisible last-slot F2L solution (anti-concatenation guard):
 * - Start state has Cross solved + exactly 3 F2L pairs solved (1 open slot),
 * - No proper prefix `0..moves.length - 2` solves all 4 F2L pairs (rejects F2L + trailing U/OLL/PLL concatenation!),
 * - End state has all 4 F2L pairs solved (`f2lSolved === true`).
 */
export function isGenuineLastSlotF2L(cube: Cube, moves: readonly string[]): boolean {
  if (!moves.length || moves.length > 12) return false;
  const startF2L = recognizeF2L(cube.state, 0);
  if (!startF2L.crossSolved || startF2L.solvedCount !== 3) return false;
  const crossFace = startF2L.crossFace;
  const probe = cube.clone();
  for (let i = 0; i < moves.length; i++) {
    probe.applyMove(moves[i]!);
    if (i < moves.length - 1 && f2lSolved(probe.state, crossFace)) return false;
  }
  return f2lSolved(probe.state, crossFace);
}

// Reusable scratch buffers (zero per-call heap allocations in the hot lookahead loop)
const canonState54 = new Uint8Array(54);
const uState54 = new Uint8Array(54);
const afterLL16 = new Uint8Array(16);
const userColorToCanon = new Uint8Array(6);

/**
 * Joint Last-Slot F2L + 1LLL / AUF / Natural-Skip lookahead for `xxcross-1lll`:
 * Evaluates all distinct-LL-effect last-slot inserts (~60-90 per position across 4 pre-AUFs) in canonical
 * `(D=white, FR=openSlot)` coordinates using O(1) 16-sticker pulls + O(1) 1LLL length table (~0.03 ms total),
 * accounts for exact intra-F2L turn-joining savings against `prevF2LLastMove`, and strictly verifies the
 * winning top `maxResults` candidates on the real Cube via `isGenuineLastSlotF2L`.
 */
export function findBestLastSlotLookahead(
  cube: Cube,
  position: Position,
  pair: Pair,
  options: {
    maxTotalBudget?: number;
    prevF2LLastMove?: string;
    maxResults?: number;
  } = {},
): LastSlotLookaheadCandidate[] {
  if (!position.crossSolved || position.solvedCount !== 3) return [];
  const bank = getLastSlotBank();
  const { crossFace, topFace } = position;
  const maxResults = options.maxResults ?? 3;
  const hardBudget = options.maxTotalBudget ?? 30;

  // Determine ordered [frontFace, rightFace] around topFace so `pair` sits at canonical FR
  const slotSideIndices = pair.sides.map(ch => FACE_NAMES.indexOf(ch));
  const ring = layerRing(topFace, slotSideIndices[0]!);
  const frontFace = ring[1] === slotSideIndices[1] ? ring[0]! : slotSideIndices[1]!;

  const holdMap = bank.holdMaps[crossFace * 6 + frontFace];
  if (!holdMap) return [];
  const { toCanonSticker, fromCanonSticker, canonFaceToUser } = holdMap;

  // Build color relabeling: userCenterColor[canonFaceToUser[cf]] -> canonCenterColors[cf]
  for (let cf = 0; cf < 6; cf++) {
    const userCenterCol = cube.state[canonFaceToUser[cf]! * 9 + 4]!;
    userColorToCanon[userCenterCol] = bank.canonCenterColors[cf]!;
  }
  for (let c = 0; c < 54; c++) {
    canonState54[c] = userColorToCanon[cube.state[fromCanonSticker[c]!]!]!;
  }

  // Exact y-shift between canonical FR front and the cube's real `frontCenter=2` (green) used by `recognizeLLCase`
  // so OLL-skip PLL HTM lookup is 100% synchronized across all 4 open slots (FR/FL/BR/BL) and all 24 holds.
  let pllFrontShift = 0;
  for (let r = 0; r < 4; r++) {
    if (cube.state[canonFaceToUser[bank.canonRingFaces[r]!]! * 9 + 4] === 2) {
      pllFrontShift = r;
      break;
    }
  }

  // Locate canonical FR corner & edge starting sticker indices (matching target sticker orientation exactly!)
  let cStart = -1;
  for (let j = 0; j < pair.corner.targetStickers.length; j++) {
    if (toCanonSticker[pair.corner.targetStickers[j]!] === bank.frCTarget) {
      cStart = toCanonSticker[pair.corner.stickers[j]!]!;
      break;
    }
  }
  let eStart = -1;
  for (let j = 0; j < pair.edge.targetStickers.length; j++) {
    if (toCanonSticker[pair.edge.targetStickers[j]!] === bank.frETarget) {
      eStart = toCanonSticker[pair.edge.stickers[j]!]!;
      break;
    }
  }
  if (cStart < 0 || eStart < 0) return [];

  // Map prevF2LLastMove (in user frame) into canonical face/quarter for exact join savings calculation
  let prevCanonFace = -1;
  let prevQuarter = 0;
  if (options.prevF2LLastMove) {
    const pm = options.prevF2LLastMove;
    const uFace = FACE_NAMES.indexOf(pm[0]!);
    if (uFace >= 0) {
      for (let cf = 0; cf < 6; cf++) {
        if (canonFaceToUser[cf] === uFace) { prevCanonFace = cf; break; }
      }
      prevQuarter = pm.length === 1 ? 1 : pm[1] === "'" ? 3 : 2;
    }
  }

  const uMoveIdx = [-1, 0, 2, 1]; // id, U (0), U2 (2), U' (1)
  const keepCap = maxResults + 1;
  const topK: { u: number; entry: LastSlotAlgEntry; effTotal: number; llCost: number; f2lLen: number }[] = [];
  let worstTopTotal = hardBudget;

  for (let u = 0; u < 4; u++) {
    const uFwd = bank.uFwdPerms[u]!;
    const cu = uFwd[cStart]!;
    const eu = uFwd[eStart]!;
    const list = bank.byPair.get(cu * 54 + eu);
    if (!list) continue;

    // Apply pre-AUF u onto canonical 54-byte state once per u (4 times total!)
    const uPull = bank.uPullPerms[u]!;
    if (u === 0) {
      uState54.set(canonState54);
    } else {
      for (let i = 0; i < 54; i++) uState54[i] = canonState54[uPull[i]!]!;
    }
    const preLen = u === 0 ? 0 : 1;

    for (let li = 0; li < list.length; li++) {
      const entry = list[li]!;
      const f2lLen = preLen + entry.moves.length;
      // Sorted by length: even with max joinSave=2 and LL-skip=0, cannot beat worstTopTotal once f2lLen - 2 > worstTopTotal!
      if (f2lLen - 2 > worstTopTotal) break;

      const firstMoveIdx = u === 0 ? entry.firstMove : uMoveIdx[u]!;
      let joinSave = 0;
      if (prevCanonFace >= 0 && ((firstMoveIdx / 3) | 0) === prevCanonFace) {
        const q = firstMoveIdx % 3 === 0 ? 1 : firstMoveIdx % 3 === 1 ? 3 : 2;
        joinSave = ((prevQuarter + q) & 3) === 0 ? 2 : 1;
      }

      const llPull = entry.llPull16;
      for (let j = 0; j < 16; j++) afterLL16[j] = uState54[llPull[j]!]!;
      const llCost = fastCanonicalLLCost16(afterLL16, pllFrontShift);
      const effTotal = f2lLen - joinSave + llCost;
      if (effTotal > hardBudget) continue;

      if (topK.length < keepCap || effTotal < worstTopTotal || (effTotal === worstTopTotal && llCost < topK[topK.length - 1]!.llCost)) {
        const cand = { u, entry, effTotal, llCost, f2lLen };
        let pos = topK.length;
        while (pos > 0) {
          const prev = topK[pos - 1]!;
          const cmp =
            cand.effTotal - prev.effTotal ||
            cand.llCost - prev.llCost ||
            cand.entry.ergoPenalty - prev.entry.ergoPenalty ||
            cand.f2lLen - prev.f2lLen;
          if (cmp >= 0) break;
          pos--;
        }
        topK.splice(pos, 0, cand);
        if (topK.length > keepCap) topK.length = keepCap;
        if (topK.length >= keepCap) worstTopTotal = topK[topK.length - 1]!.effTotal;
      }
    }
  }

  // Strictly verify winning candidates on the real Cube and deduplicate by resulting Cube state
  const results: LastSlotLookaheadCandidate[] = [];
  const seenAfter = new Set<string>();
  const uUserName = FACE_NAMES[canonFaceToUser[0]!]!;
  const uUserMoves = ['', uUserName, uUserName + '2', uUserName + "'"];

  for (const item of topK) {
    if (results.length >= maxResults) break;
    const rawMoves: string[] = [];
    if (item.u > 0) rawMoves.push(uUserMoves[item.u]!);
    const mv = item.entry.moves;
    for (let i = 0; i < mv.length; i++) {
      const m = mv[i]!;
      rawMoves.push(FACE_NAMES[canonFaceToUser[(m / 3) | 0]!]! + MOVE_SUFFIXES[m % 3]!);
    }
    const moves = simplify(rawMoves);
    if (!isGenuineLastSlotF2L(cube, moves)) continue;
    const afterCube = cube.clone().applyMoves(moves);
    const afterKey = afterCube.toString();
    if (seenAfter.has(afterKey)) continue;
    seenAfter.add(afterKey);

    let technique: LastSlotLookaheadCandidate['technique'];
    const frontCenter = cube.state[frontFace * 9 + 4]!;
    if (item.llCost <= 1 || recognizeOLL(afterCube.state, position.crossColor, frontCenter).ollSolved) {
      const isTrueWV = pair.caseType === 'top_paired' &&
        recognizeOLL(cube.state, position.crossColor, frontCenter).edgeOrientedCount === 3;
      technique = isTrueWV ? 'wv' : 'ollSkip';
    }
    results.push({
      moves,
      jointScore: item.effTotal,
      llCost: item.llCost,
      ...(technique ? { technique } : {}),
    });
  }

  return results;
}

/** Expose last-slot bank coverage stats for unit tests and telemetry. */
export function lastSlotBankStats(): LastSlotBankStats {
  const bank = getLastSlotBank();
  let totalAlgs = 0;
  let minPerPair = 9999;
  let maxPerPair = 0;
  for (const list of bank.byPair.values()) {
    totalAlgs += list.length;
    if (list.length < minPerPair) minPerPair = list.length;
    if (list.length > maxPerPair) maxPerPair = list.length;
  }
  return {
    coveredPairs: bank.byPair.size,
    totalAlgs,
    avgPerPair: bank.byPair.size ? totalAlgs / bank.byPair.size : 0,
    minPerPair: bank.byPair.size ? minPerPair : 0,
    maxPerPair,
  };
}
