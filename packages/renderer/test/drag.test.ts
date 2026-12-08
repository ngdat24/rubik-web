import { describe, expect, it } from 'vitest';
import { parseMove, stickerGeometry } from '@rubik/engine';
import { buildLayout, dragTurn, pickedSlot, rotationFor } from '../src/layout.js';

describe.each([2, 3, 4, 5, 6, 7, 8, 9, 10])('drag on size %i', size => {
  it.each([0, 1, 2, 3, 4, 5])('preserves slot identity and reverses tangents on face %i', face => {
    const slotsPerFace = size * size;
    const start = face * slotsPerFace;
    const slots = buildLayout(size).slots.slice(start, start + slotsPerFace);
    expect(slots).toHaveLength(slotsPerFace);

    for (const slot of slots) {
      expect(pickedSlot(size, slot.index)).toEqual(slot);
      expect(slot.normal).toEqual(stickerGeometry(slot.index, size).normal);

      for (let tangent = 0; tangent < 3; tangent++) {
        if (slot.normal[tangent]) continue;
        const delta = [0, 0, 0];
        delta[tangent] = 1;
        const forward = dragTurn(size, slot.index, delta)!;
        const reverse = dragTurn(size, slot.index, delta.map(value => -value))!;
        const forwardAngle = rotationFor(parseMove(forward.move, size)).angle;
        const reverseAngle = rotationFor(parseMove(reverse.move, size)).angle;

        expect(forward.axis).toBe(reverse.axis);
        expect(forward.layer).toBe(reverse.layer);
        expect(forwardAngle).toBe(-reverseAngle);
        expect(Math.sign(forwardAngle)).toBe(forward.sign);
      }
    }
  });
});

it('rejects an invalid slot index and a zero-length drag', () => {
  expect(pickedSlot(3, -1)).toBeNull();
  expect(dragTurn(3, 0, [0, 0, 0])).toBeNull();
});
