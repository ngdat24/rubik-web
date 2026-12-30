import { describe, expect, it } from 'vitest';
import { Mesh, MeshStandardMaterial, RingGeometry, ShapeGeometry, Vector3 } from 'three';
import { parseMove } from '@rubik/engine';
import { arrowPath, CoachOverlay } from '../src/coach-overlay.js';
import { WESTERN_COLORS } from '../src/colors.js';
import { buildLayout, rotationFor } from '../src/layout.js';

function makeStickers(layout: ReturnType<typeof buildLayout>) {
  const geom = new ShapeGeometry();
  const baseMats = WESTERN_COLORS.map(color => new MeshStandardMaterial({ color, roughness: 0.65 }));
  const stickers = layout.slots.map(slot => {
    const mesh = new Mesh(geom, baseMats[slot.face]!);
    mesh.position.set(...slot.position);
    return mesh;
  });
  return {
    stickers,
    baseMats,
    cleanup: () => {
      geom.dispose();
      baseMats.forEach(m => m.dispose());
    },
  };
}

describe('CoachOverlay', () => {
  it('draws each arrow above the selected face in engine rotation order', () => {
    const layout = buildLayout(3);
    for (const [index, face] of [...'URFDLB'].entries()) for (const suffix of ['', "'", '2']) {
      const move = face + suffix;
      const points = arrowPath(move, layout);
      const normal = new Vector3(...layout.slots[index * 9 + 4]!.normal);
      const { axis, angle } = rotationFor(parseMove(move, 3));
      for (const [i, point] of points.entries()) {
        expect(point.dot(normal)).toBeGreaterThan(layout.edgeLength / 2);
        const expected = points[0]!.clone().applyAxisAngle(new Vector3(...axis), angle * i / (points.length - 1));
        expect(point.distanceTo(expected)).toBeLessThan(1e-8);
      }
    }
    expect(() => arrowPath('x', layout)).toThrow();
  });

  it('renders crisp orange/blue square outlines in F2L mode, nests on overlap and preserves other sticker colors when dim is false', () => {
    const layout = buildLayout(3);
    const { stickers, baseMats, cleanup } = makeStickers(layout);
    const overlay = new CoachOverlay(layout, stickers);

    // UB edge [1, 46] -> orange; FR edge destination [23, 12] -> blue; twisted FRD corner [26, 29, 15] -> nested orange inside blue.
    overlay.setHighlight({
      highlight: [1, 46, 26, 29, 15],
      target: [23, 12, 26, 29, 15],
      dim: false,
      f2l: true,
    });

    const ringsGroup = overlay.group.children[0]!;
    const rings = ringsGroup.children as Mesh[];
    // 2 orange + 2 blue + 3 * 2 nested (orange inner + blue outer) = 10 square rings
    expect(rings).toHaveLength(10);
    expect(rings.every(m => m.geometry instanceof RingGeometry)).toBe(true);
    expect(rings.filter(m => m.scale.x < 1)).toHaveLength(3);

    // With dim: false, all stickers keep their original full-color materials for sightreading
    expect(stickers.every((s, idx) => s.material === baseMats[layout.slots[idx]!.face])).toBe(true);

    overlay.clear();
    expect(ringsGroup.children).toHaveLength(0);
    overlay.dispose();
    cleanup();
  });
});
