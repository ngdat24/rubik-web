import { Cube, FACE_NAMES, invert, simplify } from '@rubik/engine';
import { viewMove } from '@rubik/renderer';
import { recognizeF2L } from './f2l-recognition';
import { layerRing, recognizeOLL, topTurn } from './oll';

type Position = ReturnType<typeof recognizeF2L>;
type Pair = Position['slots'][number];

export interface LastSlotOLLSkip {
  moves: string[];
  name: string;
  technique: 'wv' | 'ollSkip';
}

// Curated Winter Variation (WV), Summer Variation (SV), and short VLS/OLS algorithms
// for the FR slot (white on D, green on F, red on R). Every entry is self-verified
// via Cube replay during lazy table construction: invert(alg) must leave exactly
// 1 unsolved slot (FR), and replaying alg must solve F2L + OLL simultaneously!
export const RAW_LAST_SLOT_ALGS: readonly [string, string][] = [
  // Classic Winter Variation (pair ready for R U' R' insert)
  ['WV 1', "R U' R'"],
  ['WV 2', "U R U2 R'"],
  ['WV 3', "R' F R U R U' R' F'"],
  ['WV 4', "R2 D R' U' R D' R2"],
  ['WV 5', "R U' R' U R' U' R U' R' U2 R"],
  ['WV 6', "R U' R' U2 R U' R' U2 R U R'"],
  ['WV 7', "U R U R' U' R U' R'"],
  ['WV 8', "U2 R U' R' U R U2 R'"],
  ['WV 9', "U2 R2 D R' U R D' R2"],
  ['WV 10', "R U R' U' R U R' U' R U' R'"],
  ['WV 11', "U2 R' F R2 U' R2 F' R"],
  ['WV 12', "U2 L' U R U' R' L"],
  ['WV 13', "U' R U' R' U R U R' U' R U' R'"],
  ['WV 14', "U2 L' U2 R U2 R' U2 L"],
  ['WV 15', "L' U R U' L U2 R'"],
  ['WV 16', "U2 R2 D R' U2 R D' R2"],
  ['WV 17', "R' F' R U2 R U2 R' F"],
  ['WV 18', "U' R U2 R' U R U' R' U R U2 R'"],
  ['WV 19', "U' L' U2 R U' R' U2 L"],
  ['WV 20', "U R U' R' U' R U R' U R U2 R'"],
  ['WV 21', "U R U' R2 U2 R U R' U R"],
  ['WV 22', "R2 D R' U2 R D' R' U R'"],
  ['WV 23', "R2 U R' U' R' U R' U2 R U' R2"],
  ['WV 24', "U2 R U2 R2 U' R U' R' U2 R"],
  ['WV 25', "U2 R U2 R' U' R U R' U' R U' R'"],
  ['WV 26', "U R U' R' U R U2 R'"],
  ['WV 27', "U R U' R' U' R U' R' U R U' R'"],
  // Extra WV variants & mirror-friendly forms
  ['WV 2b', "R U2 R'"],
  ['WV 2c', "U2 R U2 R'"],
  ['WV 2d', "U' R U2 R'"],
  ['WV 12b', "L' U R U' R' L"],
  ['WV 14b', "L' U2 R U2 R' U2 L"],
  ['WV 19b', "L' U2 R U' R' U2 L"],
  ['WV 26b', "R U' R' U R U2 R'"],
  ['WV 16b', "R2 D R' U2 R D' R2"],
  ['WV 9b', "R2 D R' U R D' R2"],
  ['WV 28', "R U' R' U' R U R' U R U2 R'"],
  ['WV 29', "R U' R2 U2 R U R' U R"],
  ['WV 30', "R U2 R2 U' R U' R' U2 R"],
  ['WV 31', "R U2 R' U' R U R' U' R U' R'"],
  ['WV 32', "R U' R' U' R U' R' U R U' R'"],
  ['WV 33', "R U' R' U R U R' U' R U' R'"],
  ['WV 34', "R U2 R' U R U' R' U R U2 R'"],
  ['WV 35', "R' F R2 U' R2 F' R"],
  // Summer Variation (SV) & short VLS/OLS (split-pair & sledgehammer OLL skips)
  ['SV 1', "R U R'"],
  ['SV 2', "R U2 R' U' R U R'"],
  ['SV 3', "R U' R' U2 R U R'"],
  ['SV 4', "R U R' U R U2 R'"],
  ['SV 5', "R U2 R' U' R U' R'"],
  ['SV 6', "L' U R U' L U R'"],
  ['SV 7', "R' F R F' R U' R'"],
  ['SV 8', "R' F R F'"],
  ['SV 9', "F R' F' R"],
  ['SV 10', "R' F R F' U2 R U R'"],
  ['SV 11', "R U' R' F' U' F"],
  ['SV 12', "F' U' F U R U' R'"],
  ['SV 13', "R U R' U R U' R'"],
  ['SV 14', "R U2 R' U2 R U' R'"],
  ['SV 15', "R U2 R' U2 R U R'"],
  ['SV 16', "R U' R' U2 R U' R'"],
  ['SV 17', "R U R' U2 R U R'"],
  ['SV 18', "R U R' U' R U R'"],
  ['SV 19', "R U' R' U R U' R'"],
  ['SV 20', "R' F R F' R U R'"],
  ['SV 21', "F R' F' R U' R U R'"],
  ['SV 22', "R U2 R' F' U' F"],
  ['SV 23', "F' U2 F R U R'"],
  ['SV 24', "R U' R' U' F' U F"],
  ['SV 25', "F' U F U R U' R'"],
  ['SV 26', "R U' R' F' U F"],
  ['SV 27', "R U R' U2 F' U' F"],
  ['SV 28', "R U R' U' F' U' F"],
  ['SV 29', "F' U' F U' R U R'"],
  ['SV 30', "R' U2 R2 U R2 U R"],
  ['SV 31', "R U2 R2 U' R2 U' R'"],
  ['SV 32', "R U' R' U F' U' F"],
  ['SV 33', "R' F R U R' U' F' U R"],
  ['SV 34', "F R U' R' U' R U R' F'"],
  ['SV 35', "R U R' U' R' F R F'"],
  ['SV 36', "R U2 R' U' R U' R' U' R U' R'"],
  ['SV 37', "R U R' U2 R U' R' U R U' R'"],
  ['SV 38', "R U' R' U2 R U R' U' R U R'"],
  ['SV 39', "R U2 R' U R U' R'"],
  ['SV 40', "R U' R' U' R U2 R'"],
  ['SV 41', "R U R' U' R U2 R'"],
  ['SV 42', "R U2 R' U R U R'"],
  ['SV 43', "F' U F U' R U R'"],
  ['SV 44', "R U' R' U F' U F"],
  ['SV 45', "R' F R F' U R U' R'"],
  ['SV 46', "R' F R F' U' R U R'"],
  ['SV 47', "F R' F' R U R U' R'"],
  ['SV 48', "R U' R' U' R' F R F'"],
  ['SV 49', "R U R' U' R' F R F' R U' R'"],
  ['SV 50', "L' U' L U' R U R'"],
  ['SV 51', "R U' R' U' L' U L"],
  ['SV 52', "L' U2 R U R' U2 L"],
  // CLS (Corners of Last Slot — edge already in slot, insert corner + OLL skip!) & short VLS
  ['CLS 1', "R U R' U' R U R'"],
  ['CLS 2', "R U' R' U R U' R'"],
  ['CLS 3', "R U2 R' U' R U R'"],
  ['CLS 4', "R U' R' U2 R U' R'"],
  ['CLS 5', "R U2 R' U2 R U R'"],
  ['CLS 6', "R U2 R' U2 R U' R'"],
  ['CLS 7', "F' U' F U F' U' F"],
  ['CLS 8', "F' U F U' F' U F"],
  ['CLS 9', "F' U2 F U F' U' F"],
  ['CLS 10', "F' U F U2 F' U F"],
  ['CLS 11', "R U R' U2 R U' R'"],
  ['CLS 12', "R U' R' U2 R U R'"],
  ['CLS 13', "R' F R F' U R U' R'"],
  ['CLS 14', "R' F R F' U' R U R'"],
  ['CLS 15', "R U' R' U' R U R' U R U' R'"],
  ['CLS 16', "R U R' U R U' R' U' R U R'"],
  ['CLS 17', "R U2 R' U R U R' U' R U' R'"],
  ['CLS 18', "R U' R' U' R U2 R' U R U' R'"],
  ['VLS 1', "R U' R' F' U F"],
  ['VLS 2', "R U R' F' U' F"],
  ['VLS 3', "F' U' F R U R'"],
  ['VLS 4', "F' U F R U' R'"],
  ['VLS 5', "R' F R F' R U2 R'"],
  ['VLS 6', "F R' F' R U R U' R'"],
  ['VLS 7', "R U2 R' U' R' F R F'"],
  ['VLS 8', "R' F R F' U2 R U' R'"],
  ['VLS 9', "R U' R2 F R F'"],
  ['VLS 10', "F' U F2 R' F' R"],
  ['VLS 11', "R U R2 F R F' R U2 R'"],
  ['VLS 12', "R' F R2 U' R' U' R U R' F'"],
  ['VLS 13', "L' U R U' R' L"],
  ['VLS 14', "R U' L' U R' U' L"],
  ['VLS 15', "L' U2 R U' R' U2 L"],
  ['VLS 16', "R U2 L' U R' U' L"],
  ['VLS 17', "R2 U R' U R U2 R2"],
  ['VLS 18', "R2 U' R U' R' U2 R2"],
];

interface TableEntry {
  name: string;
  moves: string[];
}

// Mirror a move across the R-L plane so FR algorithms also cover FL (and vice-versa).
function mirrorLR(move: string): string {
  const face = move[0]!;
  const suffix = move.slice(1);
  const mapped = face === 'R' ? 'L' : face === 'L' ? 'R' : face;
  const invSuffix = suffix === '2' ? '2' : suffix === "'" ? '' : "'";
  return mapped + invSuffix;
}

// Build a canonical frame-independent signature for a 3-slot-solved F2L cube
// looking at the 1 unsolved slot from a specific (front, right) orientation:
// - Top-color mask on all 21 U/side stickers of the last layer + the 5 target-slot stickers
//   (using frame-mapped sticker indices) + exact relative location of the last pair's corner & edge!
// Wait: even cleaner! Map the cube's sticker colors to binary/role classes:
//   - Top color -> 'T', Cross color -> 'D', Front center color -> 'F', Right center color -> 'R',
//     Back center -> 'B', Left center -> 'L'.
// Then read all 21 top-layer stickers + 5 target-slot stickers in canonical FR frame order!
// Because 3 F2L slots + Cross are already solved, those 26 stickers uniquely identify the
// entire cube's last-slot + OLL orientation state!
const CANONICAL_INDICES = (() => {
  // Standard z2 cube: U=0 (top), R=1, F=2, D=3 (cross), L=4, B=5.
  // Top face (0..8), top rows of F(18..20), R(9..11), B(45..47), L(36..38),
  // plus FR slot corner (26, 15, 29) and FR slot edge (23, 12).
  // Actually let's derive indices purely from a reference Cube(3).applyMove('z2')!
  return [
    // U face (0..8)
    0, 1, 2, 3, 4, 5, 6, 7, 8,
    // R top row (9..11), F top row (18..20), L top row (36..38), B top row (45..47)
    9, 10, 11, 18, 19, 20, 36, 37, 38, 45, 46, 47,
    // FR slot (R: 12,15; F: 23,26; D: 29)
    12, 15, 23, 26, 29,
  ];
})();

function canonicalSignature(cube: Cube, topFace: number, frontFace: number, rightFace: number): string {
  const s = cube.state;
  const bottomFace = (topFace + 3) % 6;
  const backFace = (frontFace + 3) % 6;
  const leftFace = (rightFace + 3) % 6;
  // Map real sticker colors to canonical labels: top='T', cross='D', F='F', R='R', others='X'
  const cTop = s[topFace * 9 + 4]!;
  const cBot = s[bottomFace * 9 + 4]!;
  const cFront = s[frontFace * 9 + 4]!;
  const cRight = s[rightFace * 9 + 4]!;

  // To read stickers in canonical (U, R, F, D, L, B) coordinates regardless of hold/slot,
  // build the exact sticker index map from standard z2 frame to (top, right, front, bottom, left, back).
  // Wait: simpler & 100% exact without manual rotation math:
  // Use the exact same corner/edge/top-sticker reading via recognizeF2L + recognizeOLL!
  const f2l = recognizeF2L(s, cBot);
  const oll = recognizeOLL(s, cBot, cFront);
  const slot = f2l.slots.find(sl => !sl.solved);
  if (!slot) return '';

  // Map any sticker index to its face in canonical frame (0=U, 1=R, 2=F, 3=D, 4=L, 5=B)
  const faceToCanon = new Int8Array(6);
  faceToCanon[topFace] = 0;
  faceToCanon[rightFace] = 1;
  faceToCanon[frontFace] = 2;
  faceToCanon[bottomFace] = 3;
  faceToCanon[leftFace] = 4;
  faceToCanon[backFace] = 5;

  // Describe a cubie's exact pose by the canonical faces of its stickers!
  // Wait: the 3 faces of a corner (in color order [D, side1, side2]) uniquely determine its
  // exact position AND orientation! Same for an edge (2 faces in color order)!
  const colorRole = (c: number) => c === cBot ? 0 : c === cFront ? 1 : c === cRight ? 2 : 3;
  const cPose = slot.corner.stickers
    .map((idx, k) => ({ role: colorRole(slot.corner.colors[k]!), face: faceToCanon[Math.floor(idx / 9)]! }))
    .sort((a, b) => a.role - b.role)
    .map(x => x.face)
    .join('');
  const ePose = slot.edge.stickers
    .map((idx, k) => ({ role: colorRole(slot.edge.colors[k]!), face: faceToCanon[Math.floor(idx / 9)]! }))
    .sort((a, b) => a.role - b.role)
    .map(x => x.face)
    .join('');

  // Now read the top-color presence on all 8 U-layer cubies (4 edges + 4 corners)
  // in canonical ring order (F, R, B, L) from `oll.sides`!
  // In canonical frame, topFace has 4 corners and 4 edges: read top-sticker orientation for
  // each of the 4 U-ring edges and 4 U-ring corners relative to `frontFace`.
  const ring = layerRing(topFace, frontFace); // [F, R, B, L]
  // Note: for each sticker on U-ring, encode whether its color is `cTop`!
  const topBits = getTopLayerBits(s, topFace, ring, cTop);
  void backFace; void leftFace; void CANONICAL_INDICES;
  return `${cPose}|${ePose}|${topBits}`;
}

// Precompute the 20 sticker indices of the U-layer (4 corners × 3 + 4 edges × 2) for every (topFace, frontFace)
import { buildPredicateTables } from '@rubik/engine';
const tables = buildPredicateTables();
const topLayerStickerCache = new Map<string, number[]>();

function getTopLayerBits(state: Uint8Array | readonly number[], topFace: number, ring: number[], topColor: number): string {
  const key = `${topFace}:${ring[0]}`;
  let indices = topLayerStickerCache.get(key);
  if (!indices) {
    indices = [];
    const topName = FACE_NAMES[topFace]!;
    for (let i = 0; i < 4; i++) {
      const f1 = FACE_NAMES[ring[i]!]!;
      const f2 = FACE_NAMES[ring[(i + 1) % 4]!]!;
      // Edge (top, f1)
      const eKey = Object.keys(tables.edges).find(k => k.includes(topName) && k.includes(f1))!;
      const eArr = tables.edges[eKey]!;
      indices.push(eArr[eKey.indexOf(topName)]!, eArr[eKey.indexOf(f1)]!);
      // Corner (top, f1, f2)
      const cKey = Object.keys(tables.corners).find(k => k.includes(topName) && k.includes(f1) && k.includes(f2))!;
      const cArr = tables.corners[cKey]!;
      indices.push(cArr[cKey.indexOf(topName)]!, cArr[cKey.indexOf(f1)]!, cArr[cKey.indexOf(f2)]!);
    }
    topLayerStickerCache.set(key, indices);
  }
  let out = '';
  for (let i = 0; i < indices.length; i++) {
    out += state[indices[i]!] === topColor ? '1' : '0';
  }
  return out;
}

let wvTable: Map<string, TableEntry> | undefined;

function getWVTable(): Map<string, TableEntry> {
  if (wvTable) return wvTable;
  wvTable = new Map<string, TableEntry>();
  const base = new Cube(3).applyMove('z2');

  const register = (name: string, rawMoves: string[]) => {
    const moves = simplify(rawMoves);
    if (!moves.length) return;
    // Strip any leading U turns from the stored algorithm — lookup tries all 4 U setups automatically!
    let start = 0;
    while (start < moves.length && moves[start]![0] === 'U') start++;
    const core = moves.slice(start);
    if (!core.length) return;

    const testCube = base.clone().applyMoves(invert(core));
    const f2l = recognizeF2L(testCube.state, 0);
    if (!f2l.crossSolved || f2l.solvedCount !== 3) return;
    const unsolved = f2l.slots.find(s => !s.solved);
    if (!unsolved) return;
    // Confirm FR slot (sides include F and R on z2, where U=0, R=1, F=2, D=3)
    const after = testCube.clone().applyMoves(core);
    const afterF2L = recognizeF2L(after.state, 0);
    if (!afterF2L.f2lSolved) return;
    const afterOLL = recognizeOLL(after.state, 0, 2);
    if (!afterOLL.ollSolved) return;

    // Identify the (front, right) faces of the unsolved slot so the signature matches FR canonically
    const ring = layerRing(0, 2); // [F=2, R=1, B=5, L=4]
    const slotSides = unsolved.sides.map(ch => FACE_NAMES.indexOf(ch));
    if (!slotSides.includes(ring[0]!) || !slotSides.includes(ring[1]!)) return;

    const sig = canonicalSignature(testCube, 0, ring[0]!, ring[1]!);
    if (!sig) return;
    const existing = wvTable!.get(sig);
    if (!existing || core.length < existing.moves.length) {
      wvTable!.set(sig, { name, moves: core });
    }
  };

  for (const [name, algStr] of RAW_LAST_SLOT_ALGS) {
    const moves = algStr.split(' ');
    register(name, moves);
    // Also register L/R mirror shifted by y' (so mirrored FL algs become FR algs too!)
    // Actually mirrorLR maps FR -> FL; rotate y maps FL -> FR!
    // In standard z2 frame, rotating an FL alg by y maps L->F, F->R, R->B, B->L, U->U, D->D.
    const mirrored = moves.map(mirrorLR).map(m => {
      const f = m[0]!;
      const suf = m.slice(1);
      const rot: Record<string, string> = { L: 'F', F: 'R', R: 'B', B: 'L', U: 'U', D: 'D' };
      return (rot[f] ?? f) + suf;
    });
    register(name + 'm', mirrored);
  }
  return wvTable;
}

/**
 * Given a cube with Cross + 3 F2L pairs solved (only `pair` remaining),
 * check if any verified Winter Variation / Summer Variation / short VLS algorithm
 * inserts `pair` AND simultaneously solves OLL (OLL Skip!).
 * Works for ALL 4 slots (FR, FL, BR, BL) and ANY cube hold orientation.
 */
export function findWinterVariationCandidates(
  cube: Cube,
  position: Position,
  pair: Pair,
): LastSlotOLLSkip[] {
  if (position.solvedCount !== 3) return [];
  const table = getWVTable();
  const { topFace, crossFace } = position;
  const topName = FACE_NAMES[topFace]!;
  const bottomName = FACE_NAMES[crossFace]!;

  // Determine the ordered [frontFace, rightFace] around topFace such that `pair` sits in the FR slot!
  const slotSideIndices = pair.sides.map(ch => FACE_NAMES.indexOf(ch));
  const anyFront = slotSideIndices[0]!;
  const ring = layerRing(topFace, anyFront); // [F, R, B, L] clockwise from top
  let frontFace: number;
  let rightFace: number;
  if (ring[1] === slotSideIndices[1]) {
    frontFace = ring[0]!;
    rightFace = ring[1]!;
  } else {
    // slotSideIndices[1] is to the left of slotSideIndices[0], so slotSideIndices[1] is F and [0] is R!
    frontFace = slotSideIndices[1]!;
    rightFace = slotSideIndices[0]!;
  }
  const backFace = (frontFace + 3) % 6;
  const leftFace = (rightFace + 3) % 6;
  const faceChar = (f: number) => FACE_NAMES[f] as 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
  const frame = {
    U: faceChar(topFace),
    R: faceChar(rightFace),
    F: faceChar(frontFace),
    D: faceChar(crossFace),
    L: faceChar(leftFace),
    B: faceChar(backFace),
  };

  const frontCenter = cube.state[frontFace * 9 + 4]!;
  let trueWVCached: boolean | undefined;
  const getIsTrueWV = () => {
    if (trueWVCached === undefined) {
      // True Winter Variation requires the last pair already paired on U (`top_paired`)
      // and all 3 remaining top-layer edges already oriented (the 4th U edge belongs to the F2L pair).
      trueWVCached = pair.caseType === 'top_paired' &&
        recognizeOLL(cube.state, position.crossColor, frontCenter).edgeOrientedCount === 3;
    }
    return trueWVCached;
  };

  const results: LastSlotOLLSkip[] = [];
  const seen = new Set<string>();
  const probe = cube.clone();

  for (let u = 0; u < 4; u++) {
    if (u > 0) probe.applyMove(topName);
    const sig = canonicalSignature(probe, topFace, frontFace, rightFace);
    const entry = table.get(sig);
    if (!entry) continue;
    const setup = topTurn(topName, u);
    const mapped = entry.moves.map(m => viewMove(m, frame));
    const moves = simplify([...setup, ...mapped]);
    if (!moves.length) continue;
    const key = moves.join(' ');
    if (seen.has(key)) continue;

    // Replay verification on the actual cube
    const after = cube.clone().applyMoves(moves);
    const afterF2L = recognizeF2L(after.state, position.crossColor);
    if (!afterF2L.f2lSolved) continue;
    const afterOLL = recognizeOLL(after.state, position.crossColor, frontCenter);
    if (!afterOLL.ollSolved) continue;

    seen.add(key);
    results.push({ moves, name: entry.name, technique: getIsTrueWV() ? 'wv' : 'ollSkip' });
  }

  void bottomName;
  return results.sort((a, b) => a.moves.length - b.moves.length).slice(0, 2);
}

/** Expose table size for unit tests and diagnostics. */
export function winterVariationTableSize(): number {
  return getWVTable().size;
}
