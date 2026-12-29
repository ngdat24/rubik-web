import { describe, expect, it, vi } from 'vitest';
import type { CameraPose } from '@rubik/renderer';
import { createViewFacesReader } from '../src/view-faces-cache.js';
import type { CachedViewFaces } from '../src/view-faces-cache.js';

const IDENTITY: CachedViewFaces = { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' };
const ROTATED_Y: CachedViewFaces = { U: 'U', R: 'B', F: 'R', D: 'D', L: 'F', B: 'L' };

describe('createViewFacesReader', () => {
  it('reuses cached faces while camera pose, viewport, canvas, and size are unchanged', () => {
    const pose: CameraPose = { position: [5.5, 4.2, 6.1] };
    const canvas = { width: 640, height: 480, isConnected: true };
    const viewport = {
      clientWidth: 640,
      clientHeight: 480,
      querySelector: () => canvas as unknown as Element,
    };
    const getViewFaces = vi.fn(() => ({ ...IDENTITY }));
    const reader = createViewFacesReader(
      { getCameraPose: () => ({ position: [...pose.position] as [number, number, number] }), getViewFaces },
      () => viewport,
      () => 3,
    );

    const first = reader.read();
    const second = reader.read();
    const third = reader.read();
    expect(first).toEqual(IDENTITY);
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(getViewFaces).toHaveBeenCalledTimes(1);
  });

  it('recomputes immediately on any Orbit/touch camera movement, resize, size change, or invalidate', () => {
    let position: [number, number, number] = [5.5, 4.2, 6.1];
    let size = 3;
    let currentFaces: CachedViewFaces = IDENTITY;
    const canvas = { width: 640, height: 480, isConnected: true };
    const viewport = {
      clientWidth: 640,
      clientHeight: 480,
      querySelector: () => canvas as unknown as Element,
    };
    const getViewFaces = vi.fn(() => ({ ...currentFaces }));
    const reader = createViewFacesReader(
      { getCameraPose: () => ({ position: [...position] as [number, number, number] }), getViewFaces },
      () => viewport,
      () => size,
    );

    expect(reader.read()).toEqual(IDENTITY);
    expect(getViewFaces).toHaveBeenCalledTimes(1);

    // Subtle Orbit / damping step invalidates cache immediately.
    position = [5.5001, 4.2, 6.1];
    currentFaces = ROTATED_Y;
    expect(reader.read()).toEqual(ROTATED_Y);
    expect(getViewFaces).toHaveBeenCalledTimes(2);
    expect(reader.read()).toEqual(ROTATED_Y);
    expect(getViewFaces).toHaveBeenCalledTimes(2);

    // Viewport resize invalidates cache immediately.
    viewport.clientWidth = 800;
    expect(reader.read()).toEqual(ROTATED_Y);
    expect(getViewFaces).toHaveBeenCalledTimes(3);

    // Async ResizeObserver updating canvas backing size also invalidates cache.
    canvas.width = 1600;
    expect(reader.read()).toEqual(ROTATED_Y);
    expect(getViewFaces).toHaveBeenCalledTimes(4);

    // Switching cube size invalidates cache.
    size = 2;
    expect(reader.read()).toEqual(ROTATED_Y);
    expect(getViewFaces).toHaveBeenCalledTimes(5);

    // Explicit invalidation (e.g. appearance change) forces fresh read.
    reader.invalidate();
    expect(reader.read()).toEqual(ROTATED_Y);
    expect(getViewFaces).toHaveBeenCalledTimes(6);
  });
});
