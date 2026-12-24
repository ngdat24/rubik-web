import { buildPredicateTables, crossSolved, FACE_NAMES, f2lSolved, pairSolved } from '@rubik/engine';
import type { CubeState } from '@rubik/engine';

const { faces, corners, edges } = buildPredicateTables();
const faceOf = (sticker: number) => Math.floor(sticker / 9);
const centerAt = (sticker: number) => faceOf(sticker) * 9 + 4;
const colorKey = (colors: number[]) => colors.slice().sort().join('');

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

function indexPieces(state: CubeState, pieces: Record<string, number[]>) {
  const index = new Map<string, number[]>();
  for (const stickers of Object.values(pieces)) {
    const key = colorKey(stickers.map(i => state[i]!));
    if (index.has(key)) throw new RangeError('Duplicate F2L piece');
    index.set(key, stickers);
  }
  return index;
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
    return edge.stickers.every((i, k) => faceOf(i) === faceOf(corner.stickers[k + 1]!))
      ? 'top_paired' : 'top_separate';
  }
  if (corner.zone === 'top_layer') return 'edge_in_slot';
  if (edge.zone === 'top_layer') return 'corner_in_slot';
  return corner.slot === edge.slot ? 'same_wrong_slot' : 'split_slots';
}

/** Recognize a replayed 3×3 position. Color 0 is white, wherever its center is now. */
export function recognizeF2L(state: CubeState, crossColor = 0) {
  if (state.length !== 54 || state.some(color => color > 5)) throw new RangeError('Invalid 3×3 colors');
  if (!Number.isInteger(crossColor) || crossColor < 0 || crossColor > 5) {
    throw new RangeError('Invalid Cross color');
  }
  const centers = Array.from(FACE_NAMES, (_, face) => state[face * 9 + 4]!);
  if (new Set(centers).size !== 6) throw new RangeError('Duplicate centers');
  const crossFace = centers.indexOf(crossColor);
  const topFace = (crossFace + 3) % 6;
  const targets = faces[FACE_NAMES[crossFace]!]!.slots;
  const byColor = { corner: indexPieces(state, corners), edge: indexPieces(state, edges) };

  function locate(kind: 'corner' | 'edge', target: number[]): F2LPiece {
    const colors = target.map(i => state[centerAt(i)]!);
    const position = byColor[kind].get(colorKey(colors));
    if (!position) throw new RangeError('Missing F2L ' + kind);
    const stickers = colors.map(color => position.find(i => state[i] === color)!);
    const inSlot = target.includes(stickers[0]!);
    const slot = targets.find(t => t[kind].includes(stickers[0]!))?.slot ?? null;
    const zone = inSlot ? 'target_slot' : slot !== null ? 'other_slot'
      : stickers.some(i => faceOf(i) === topFace) ? 'top_layer' : 'cross_layer';
    const oriented = inSlot ? stickers.every((i, k) => i === target[k]) : null;
    return { colors, stickers, targetStickers: target.slice(), zone, slot, inSlot, oriented };
  }

  const slots = targets.map(target => {
    const corner = locate('corner', target.corner);
    const edge = locate('edge', target.edge);
    return {
      slot: target.slot, id: crossColor + ':' + colorKey(edge.colors),
      sides: target.sides.slice(), colors: edge.colors.slice(), corner, edge,
      solved: pairSolved(state, crossFace, target.slot), caseType: classify(corner, edge),
    };
  });
  return {
    crossColor, crossFace, topFace, slots, solvedCount: slots.filter(s => s.solved).length,
    crossSolved: crossSolved(state, crossFace), f2lSolved: f2lSolved(state, crossFace),
  };
}
