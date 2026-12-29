import type { CameraPose, CubeRenderer } from '@rubik/renderer';

export type CachedViewFaces = ReturnType<CubeRenderer['getViewFaces']>;

export interface ViewFacesSource {
  getCameraPose(): CameraPose;
  getViewFaces(): CachedViewFaces;
}

export interface ViewFacesViewport {
  clientWidth: number;
  clientHeight: number;
  querySelector?: (selector: string) => Element | null;
}

export interface ViewFacesReader {
  read(): CachedViewFaces;
  invalidate(): void;
}

/**
 * Memoizes `CubeRenderer.getViewFaces()` while camera position, viewport size,
 * backing canvas dimensions, and cube size remain bit-for-bit identical.
 * Any Orbit/touch/damping movement, resize, size switch, or appearance reset
 * recomputes immediately on the next read.
 */
export function createViewFacesReader(
  source: ViewFacesSource,
  getViewport: () => ViewFacesViewport | null | undefined,
  getSize: () => number,
): ViewFacesReader {
  let cached: CachedViewFaces | undefined;
  let canvas: HTMLCanvasElement | null = null;
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  let lastZ = Number.NaN;
  let lastW = -1;
  let lastH = -1;
  let lastCanvasW = -1;
  let lastCanvasH = -1;
  let lastSize = -1;

  return {
    read(): CachedViewFaces {
      const { position: [x, y, z] } = source.getCameraPose();
      const viewport = getViewport();
      const w = viewport?.clientWidth ?? 0;
      const h = viewport?.clientHeight ?? 0;
      if (viewport && (!canvas || !canvas.isConnected)) {
        const found = viewport.querySelector?.('canvas');
        canvas = found && 'width' in found && 'height' in found ? found as HTMLCanvasElement : null;
      } else if (!viewport) {
        canvas = null;
      }
      const cw = canvas?.width ?? 0;
      const ch = canvas?.height ?? 0;
      const size = getSize();
      if (
        cached !== undefined &&
        x === lastX &&
        y === lastY &&
        z === lastZ &&
        w === lastW &&
        h === lastH &&
        cw === lastCanvasW &&
        ch === lastCanvasH &&
        size === lastSize
      ) {
        return cached;
      }
      cached = source.getViewFaces();
      lastX = x;
      lastY = y;
      lastZ = z;
      lastW = w;
      lastH = h;
      lastCanvasW = cw;
      lastCanvasH = ch;
      lastSize = size;
      return cached;
    },
    invalidate(): void {
      cached = undefined;
    },
  };
}
