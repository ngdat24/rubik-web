import { expect, it } from 'vitest';
import { crossSolved, Cube, f2lSolved, pairSolved, scrambleAt } from '@rubik/engine';
import { recognizeF2L } from '../src/coach/f2l-recognition';

function lesson(moves = '') {
  return new Cube(3).applyMoves(['z2', ...moves.split(' ').filter(Boolean)]);
}

it('keeps engine slot numbering, center colors and sticker order in the white-down frame', () => {
  const { slots, topFace, crossFace, solvedCount } = recognizeF2L(lesson().state);
  expect([topFace, crossFace, solvedCount]).toEqual([0, 3, 4]);
  expect(slots.map(s => s.sides.join(''))).toEqual(['RF', 'RB', 'FL', 'LB']);
  expect(slots[0]).toMatchObject({
    slot: 0, id: '0:24', colors: [4, 2], solved: true, caseType: 'solved',
    corner: { colors: [0, 4, 2], stickers: [29, 15, 26], targetStickers: [29, 15, 26] },
    edge: { colors: [4, 2], stickers: [12, 23], targetStickers: [12, 23] },
  });
});

it.each([
  ['top_paired', "R U R'", 'top_layer', 'top_layer'],
  ['top_separate', "R U' R'", 'top_layer', 'top_layer'],
  ['corner_in_slot', "R U R' L' U' L", 'other_slot', 'top_layer'],
  ['edge_in_slot', "R U R' L' U L", 'top_layer', 'other_slot'],
  ['same_wrong_slot', "R U R' B U2 B'", 'other_slot', 'other_slot'],
  ['split_slots', "R U R' L' U' L2 U2 L' R' U R", 'other_slot', 'other_slot'],
  ['both_misoriented', "R U' R2 U' R F' U' F", 'target_slot', 'target_slot'],
  ['edge_in_cross', 'F', 'other_slot', 'cross_layer'],
])('recognizes %s from legal moves', (caseType, moves, cornerZone, edgeZone) => {
  const result = recognizeF2L(lesson(moves).state);
  const pair = result.slots[0]!;
  expect(result.crossSolved).toBe(caseType !== 'edge_in_cross');
  expect(pair.caseType).toBe(caseType);
  expect(pair.solved).toBe(false);
  expect([pair.corner.zone, pair.edge.zone]).toEqual([cornerZone, edgeZone]);
  if (caseType === 'split_slots') expect([pair.corner.slot, pair.edge.slot]).toEqual([2, 3]);
  if (caseType === 'same_wrong_slot') expect([pair.corner.slot, pair.edge.slot]).toEqual([1, 1]);
  if (caseType === 'edge_in_cross') {
    expect(pair.corner.stickers).toEqual([44, 27, 24]);
    expect(pair.edge.stickers).toEqual([28, 25]);
  }
});

it('distinguishes correct positions from twisted corners and flipped edges', () => {
  const twisted = recognizeF2L(lesson("L' U2 L B U' B' R' U' R F U2 F'").state);
  expect(twisted.slots[2]).toMatchObject({
    caseType: 'corner_twisted', solved: false,
    corner: { stickers: [44, 27, 24], inSlot: true, oriented: false },
    edge: { inSlot: true, oriented: true },
  });
  const flipped = recognizeF2L(lesson("R U R' U2 R U2 R' U F' U' F").state);
  expect(flipped.slots[0]).toMatchObject({
    caseType: 'edge_flipped', solved: false,
    corner: { inSlot: true, oriented: true },
    edge: { stickers: [23, 12], inSlot: true, oriented: false },
  });
});

it('requires the Cross even when all four pairs match', () => {
  // Flip two edges in place, one in the Cross and one in the opposite layer.
  const { state } = lesson();
  for (const [i, j] of [[28, 25], [7, 19]] as const) [state[i], state[j]] = [state[j]!, state[i]!];
  expect(recognizeF2L(state)).toMatchObject({ solvedCount: 4, crossSolved: false, f2lSolved: false });
});

it('tracks the same pairs through all 24 orientations for every Cross color', () => {
  const seen = new Set<string>();
  const queue: string[][] = [[]];
  const source = lesson("R U R' L' U' L");
  const signature = (cube: Cube, color: number) => recognizeF2L(cube.state, color).slots
    .map(s => [s.id, s.caseType, s.corner.zone, s.edge.zone].join('/')).sort();
  for (const path of queue) {
    const rotated = source.clone().applyMoves(path);
    const key = rotated.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    for (let color = 0; color < 6; color++) {
      expect(signature(rotated, color)).toEqual(signature(source, color));
    }
    for (const axis of ['x', 'y', 'z']) queue.push([...path, axis]);
  }
  expect(seen.size).toBe(24);
});

it('agrees with engine predicates without mutating replays or leaking cached arrays', () => {
  const samples = [[], ['z2'], ['M'], ['E'], ['S'], ['M', 'E', "S'", 'x', 'z2'],
    ...Array.from({ length: 12 }, (_, i) => scrambleAt('coach-f2l', 3, i))];
  for (const moves of samples) {
    const { state } = new Cube(3).applyMoves(moves);
    const before = state.slice();
    for (let color = 0; color < 6; color++) {
      const result = recognizeF2L(state, color);
      const face = result.crossFace;
      expect(state[face * 9 + 4]).toBe(color);
      expect(result.crossSolved).toBe(crossSolved(state, face));
      expect(result.f2lSolved).toBe(f2lSolved(state, face));
      expect(result.solvedCount).toBe(result.slots.filter(s => s.solved).length);
      expect(new Set(result.slots.map(s => s.id)).size).toBe(4);
      for (const s of result.slots) {
        expect(s.solved).toBe(pairSolved(state, face, s.slot));
        expect(s.caseType === 'solved').toBe(s.solved);
        for (const p of [s.corner, s.edge]) {
          expect(p.stickers.map(i => state[i])).toEqual(p.colors);
          expect(p.targetStickers.map(i => state[Math.floor(i / 9) * 9 + 4])).toEqual(p.colors);
          expect(p.inSlot).toBe(p.slot === s.slot);
        }
      }
    }
    expect(state).toEqual(before);
  }
  const state = lesson().state;
  recognizeF2L(state).slots[0]!.corner.targetStickers.pop();
  expect(recognizeF2L(state).slots[0]!.corner.targetStickers).toHaveLength(3);
});

it('rejects invalid size, color, duplicate centers and missing pieces', () => {
  expect(() => recognizeF2L(new Cube(2).state)).toThrow(RangeError);
  for (const color of [-1, 0.5, 6]) expect(() => recognizeF2L(lesson().state, color)).toThrow(RangeError);
  for (const index of [4, 29, 12]) {
    const { state } = lesson();
    state[index] = state[22]!;
    expect(() => recognizeF2L(state)).toThrow(RangeError);
  }
});
