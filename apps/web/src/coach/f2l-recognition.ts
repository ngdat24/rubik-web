import { buildPredicateTables, crossSolved, FACE_NAMES, f2lSolved, pairSolved } from '@rubik/engine';
import type { CubeState } from '@rubik/engine';

const { faces, corners, edges } = buildPredicateTables();
const CORNER_LIST: readonly (readonly number[])[] = Object.values(corners);
const EDGE_LIST: readonly (readonly number[])[] = Object.values(edges);
const TARGETS_BY_FACE = Array.from(FACE_NAMES, name => faces[name]!.slots);

const faceOf = (sticker: number) => (sticker / 9) | 0;
const centerAt = (sticker: number) => ((sticker / 9) | 0) * 9 + 4;

// Fast collision-free integer keys for 2-color (0..35) and 3-color (0..215) piece lookup — zero string/array allocations.
const edgeColorKey = (a: number, b: number) => (a < b ? a * 6 + b : b * 6 + a);
const cornerColorKey = (a: number, b: number, c: number) => {
  let x = a, y = b, z = c;
  if (x > y) { const t = x; x = y; y = t; }
  if (y > z) { const t = y; y = z; z = t; }
  if (x > y) { const t = x; x = y; y = t; }
  return (x * 6 + y) * 6 + z;
};

// Reusable stamped lookup tables (zero Map/Set allocations per recognizeF2L call).
const cornerStamp = new Uint32Array(216);
const cornerIdx = new Uint8Array(216);
const edgeStamp = new Uint32Array(36);
const edgeIdx = new Uint8Array(36);
let recStamp = 0;

export interface F2LPiece {
  /** All three arrays use the same color order, independent of the current orientation. */
  colors: number[];
  stickers: number[];
  targetStickers: number[];
  zone: 'target_slot' | 'top_layer' | 'other_slot' | 'cross_layer';
  /** Index of the occupied slot, even if it belongs to a different pair. */
  slot: number | null;
  inSlot: boolean;
  /** Orientation relative to the target is only evaluated in that slot. */
  oriented: boolean | null;
}

function classify(corner: F2LPiece, edge: F2LPiece) {
  if (edge.zone === 'cross_layer') return 'edge_in_cross';
  if (corner.inSlot && edge.inSlot) {
    if (!corner.oriented && !edge.oriented) return 'both_misoriented';
    if (!corner.oriented) return 'corner_twisted';
    if (!edge.oriented) return 'edge_flipped';
    return 'solved';
  }
  if (corner.zone === 'top_layer' && edge.zone === 'top_layer') {
    // The two shared colors must face the same way, not just touch.
    return faceOf(edge.stickers[0]!) === faceOf(corner.stickers[1]!)
      && faceOf(edge.stickers[1]!) === faceOf(corner.stickers[2]!)
      ? 'top_paired' : 'top_separate';
  }
  if (corner.zone === 'top_layer') return 'edge_in_slot';
  if (edge.zone === 'top_layer') return 'corner_in_slot';
  return corner.slot === edge.slot ? 'same_wrong_slot' : 'split_slots';
}

/** Recognize a replayed 3×3 position. Color 0 is white, wherever its center is now. */
export function recognizeF2L(state: CubeState, crossColor = 0) {
  if (state.length !== 54) throw new RangeError('Invalid 3×3 colors');
  for (let i = 0; i < 54; i++) {
    if (state[i]! > 5) throw new RangeError('Invalid 3×3 colors');
  }
  if (!Number.isInteger(crossColor) || crossColor < 0 || crossColor > 5) {
    throw new RangeError('Invalid Cross color');
  }
  let centerMask = 0;
  let crossFace = -1;
  for (let face = 0; face < 6; face++) {
    const c = state[face * 9 + 4]!;
    const bit = 1 << c;
    if ((centerMask & bit) !== 0) throw new RangeError('Duplicate centers');
    centerMask |= bit;
    if (c === crossColor) crossFace = face;
  }
  const topFace = (crossFace + 3) % 6;
  const targets = TARGETS_BY_FACE[crossFace]!;

  if (++recStamp === 0xffffffff) {
    cornerStamp.fill(0);
    edgeStamp.fill(0);
    recStamp = 1;
  }
  const stamp = recStamp;

  for (let i = 0; i < 8; i++) {
    const st = CORNER_LIST[i]!;
    const k = cornerColorKey(state[st[0]!]!, state[st[1]!]!, state[st[2]!]!);
    if (cornerStamp[k] === stamp) throw new RangeError('Duplicate F2L piece');
    cornerStamp[k] = stamp;
    cornerIdx[k] = i;
  }
  for (let i = 0; i < 12; i++) {
    const st = EDGE_LIST[i]!;
    const k = edgeColorKey(state[st[0]!]!, state[st[1]!]!);
    if (edgeStamp[k] === stamp) throw new RangeError('Duplicate F2L piece');
    edgeStamp[k] = stamp;
    edgeIdx[k] = i;
  }

  function locateCorner(target: readonly number[]): F2LPiece {
    const t0 = target[0]!, t1 = target[1]!, t2 = target[2]!;
    const c0 = state[centerAt(t0)]!, c1 = state[centerAt(t1)]!, c2 = state[centerAt(t2)]!;
    const k = cornerColorKey(c0, c1, c2);
    if (cornerStamp[k] !== stamp) throw new RangeError('Missing F2L corner');
    const pos = CORNER_LIST[cornerIdx[k]!]!;
    const p0 = pos[0]!, p1 = pos[1]!, p2 = pos[2]!;
    const v0 = state[p0]!, v1 = state[p1]!;
    const s0 = v0 === c0 ? p0 : v1 === c0 ? p1 : p2;
    const s1 = v0 === c1 ? p0 : v1 === c1 ? p1 : p2;
    const s2 = v0 === c2 ? p0 : v1 === c2 ? p1 : p2;
    const inSlot = s0 === t0 || s0 === t1 || s0 === t2;
    let slot: number | null = null;
    for (let i = 0; i < 4; i++) {
      const tc = targets[i]!.corner;
      if (s0 === tc[0] || s0 === tc[1] || s0 === tc[2]) { slot = targets[i]!.slot; break; }
    }
    const zone = inSlot ? 'target_slot' : slot !== null ? 'other_slot'
      : (faceOf(s0) === topFace || faceOf(s1) === topFace || faceOf(s2) === topFace) ? 'top_layer' : 'cross_layer';
    const oriented = inSlot ? (s0 === t0 && s1 === t1 && s2 === t2) : null;
    return {
      colors: [c0, c1, c2],
      stickers: [s0, s1, s2],
      targetStickers: [t0, t1, t2],
      zone,
      slot,
      inSlot,
      oriented,
    };
  }

  function locateEdge(target: readonly number[]): F2LPiece {
    const t0 = target[0]!, t1 = target[1]!;
    const c0 = state[centerAt(t0)]!, c1 = state[centerAt(t1)]!;
    const k = edgeColorKey(c0, c1);
    if (edgeStamp[k] !== stamp) throw new RangeError('Missing F2L edge');
    const pos = EDGE_LIST[edgeIdx[k]!]!;
    const p0 = pos[0]!, p1 = pos[1]!;
    const s0 = state[p0] === c0 ? p0 : p1;
    const s1 = s0 === p0 ? p1 : p0;
    const inSlot = s0 === t0 || s0 === t1;
    let slot: number | null = null;
    for (let i = 0; i < 4; i++) {
      const te = targets[i]!.edge;
      if (s0 === te[0] || s0 === te[1]) { slot = targets[i]!.slot; break; }
    }
    const zone = inSlot ? 'target_slot' : slot !== null ? 'other_slot'
      : (faceOf(s0) === topFace || faceOf(s1) === topFace) ? 'top_layer' : 'cross_layer';
    const oriented = inSlot ? (s0 === t0 && s1 === t1) : null;
    return {
      colors: [c0, c1],
      stickers: [s0, s1],
      targetStickers: [t0, t1],
      zone,
      slot,
      inSlot,
      oriented,
    };
  }

  let solvedCount = 0;
  const slots = new Array(4);
  for (let i = 0; i < 4; i++) {
    const target = targets[i]!;
    const corner = locateCorner(target.corner);
    const edge = locateEdge(target.edge);
    const solved = pairSolved(state, crossFace, target.slot);
    if (solved) solvedCount++;
    const ec0 = edge.colors[0]!, ec1 = edge.colors[1]!;
    slots[i] = {
      slot: target.slot,
      id: `${crossColor}:${ec0 < ec1 ? `${ec0}${ec1}` : `${ec1}${ec0}`}`,
      sides: target.sides.slice(),
      colors: [ec0, ec1],
      corner,
      edge,
      solved,
      caseType: classify(corner, edge),
    };
  }
  return {
    crossColor,
    crossFace,
    topFace,
    slots: slots as {
      slot: number;
      id: string;
      sides: string[];
      colors: number[];
      corner: F2LPiece;
      edge: F2LPiece;
      solved: boolean;
      caseType: ReturnType<typeof classify>;
    }[],
    solvedCount,
    crossSolved: crossSolved(state, crossFace),
    f2lSolved: f2lSolved(state, crossFace),
  };
}
