import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  remove: vi.fn(), append: vi.fn(), attribute: vi.fn(), render: vi.fn(), size: vi.fn(), ratio: vi.fn(),
  dispose: vi.fn(), contextLoss: vi.fn(), controlsDispose: vi.fn(), update: vi.fn(), observe: vi.fn(), disconnect: vi.fn(),
  request: vi.fn(() => 9), cancel: vi.fn(), add: vi.fn(), removeListener: vi.fn(),
}));

vi.mock('three', async importOriginal => {
  const original = await importOriginal<typeof import('three')>();
  return {
    ...original,
    WebGLRenderer: class {
      domElement = { remove: mocks.remove, setAttribute: mocks.attribute, addEventListener: vi.fn(), removeEventListener: vi.fn() };
      outputColorSpace = '';
      setPixelRatio = mocks.ratio;
      setSize = mocks.size;
      render = mocks.render;
      dispose = mocks.dispose;
      forceContextLoss = mocks.contextLoss;
    },
  };
});

vi.mock('three/addons/controls/OrbitControls.js', () => ({
  OrbitControls: class {
    enabled = true; enablePan = true; enableDamping = false; minDistance = 0; maxDistance = 0;
    target = { set: vi.fn() }; dispose = mocks.controlsDispose; update = mocks.update; reset = vi.fn(); addEventListener = vi.fn();
  },
}));

import { AmbientLight, DirectionalLight, Group, InstancedMesh, Mesh, MeshStandardMaterial, Scene, ShapeGeometry } from 'three';
import { Cube } from '@rubik/engine';
import { CubeRenderer } from '../src/index.js';
import type { RendererOptions } from '../src/index.js';

function stubBrowser(): void {
  vi.stubGlobal('window', { devicePixelRatio: 1, addEventListener: mocks.add, removeEventListener: mocks.removeListener });
  vi.stubGlobal('requestAnimationFrame', mocks.request);
  vi.stubGlobal('cancelAnimationFrame', mocks.cancel);
  vi.stubGlobal('ResizeObserver', class { observe = mocks.observe; disconnect = mocks.disconnect; });
}

function createRenderer(options: RendererOptions = {}): { renderer: CubeRenderer; scene: Scene; draw: (time?: number) => void } {
  stubBrowser();
  const renderer = new CubeRenderer({ clientWidth: 800, clientHeight: 500, append: mocks.append } as unknown as HTMLElement, options);
  const draw = mocks.request.mock.calls.at(-1)![0] as unknown as (time?: number) => void;
  draw(0);
  const scene = mocks.render.mock.calls.at(-1)![0] as Scene;
  return { renderer, scene, draw };
}

function sceneLights(scene: Scene): { ambient: AmbientLight; key: DirectionalLight; fill?: DirectionalLight } {
  const ambient = scene.children.find((c): c is AmbientLight => c instanceof AmbientLight)!;
  const directional = scene.children.filter((c): c is DirectionalLight => c instanceof DirectionalLight);
  return { ambient, key: directional[0]!, fill: directional[1] };
}

function stickerMaterials(scene: Scene): MeshStandardMaterial[] {
  const group = scene.children.find((c): c is Group => c instanceof Group)!;
  const instanced = group.children.find(
    (c): c is InstancedMesh<ShapeGeometry, MeshStandardMaterial> => c instanceof InstancedMesh && c.geometry instanceof ShapeGeometry,
  );
  if (instanced) return [instanced.material];
  const meshes = group.children.filter(
    (c): c is Mesh<ShapeGeometry, MeshStandardMaterial> => c instanceof Mesh && c.geometry instanceof ShapeGeometry,
  );
  return [...new Set(meshes.map(m => m.material))];
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('CubeRenderer shading toggle', () => {
  it('preserves default lighting when disableShading is omitted', () => {
    const { renderer, scene } = createRenderer({ fillLightIntensity: 1.2 });
    const { ambient, key, fill } = sceneLights(scene);

    expect(renderer.isShadingDisabled).toBe(false);
    expect(ambient.intensity).toBe(2);
    expect(key.visible).toBe(true);
    expect(key.intensity).toBe(3);
    expect(fill?.visible).toBe(true);
    expect(fill?.intensity).toBe(1.2);

    renderer.dispose();
  });

  it('toggles shading instantly without resetting camera, state or pending animation queue', () => {
    const { renderer, scene } = createRenderer({ disableShading: true, fillLightIntensity: 1.15 });
    const { ambient, key, fill } = sceneLights(scene);

    expect(renderer.isShadingDisabled).toBe(true);
    expect(key.visible).toBe(false);
    expect(fill?.visible).toBe(false);
    expect(ambient.intensity).toBeCloseTo(Math.PI);

    const lowPose = { position: [-5, -4, 6] as [number, number, number] };
    renderer.setCameraPose(lowPose);
    const afterR = new Cube(3).applyMove('R').state;
    renderer.enqueueMove('R', afterR);
    expect(renderer.isAnimating).toBe(true);
    expect(renderer.pendingMoveCount).toBe(1);

    renderer.setShadingDisabled(false);
    expect(renderer.isShadingDisabled).toBe(false);
    expect(key.visible).toBe(true);
    expect(key.intensity).toBe(3);
    expect(fill?.visible).toBe(true);
    expect(fill?.intensity).toBe(1.15);
    expect(ambient.intensity).toBe(2);
    expect(renderer.getCameraPose()).toEqual(lowPose);
    expect(renderer.isAnimating).toBe(true);
    expect(renderer.pendingMoveCount).toBe(1);

    renderer.setShadingDisabled(true);
    expect(key.visible).toBe(false);
    expect(fill?.visible).toBe(false);
    expect(ambient.intensity).toBeCloseTo(Math.PI);
    expect(renderer.getCameraPose()).toEqual(lowPose);
    expect(renderer.isAnimating).toBe(true);
    expect(renderer.pendingMoveCount).toBe(1);

    renderer.dispose();
    expect(() => renderer.setShadingDisabled(false)).toThrow('disposed');
  });

  it('maintains flat lighting across setSurface updates and restores skin ambient and metalness when re-enabled', () => {
    const { renderer, scene } = createRenderer({ disableShading: true });
    const { ambient, key } = sceneLights(scene);

    renderer.setSurface({
      ambientLightIntensity: 2.3,
      stickers: { roughness: 0.14, metalness: 0.92, opacity: 1, normalScale: 0 },
    });

    expect(key.visible).toBe(false);
    expect(ambient.intensity).toBeCloseTo(Math.PI * (2.3 / 2));
    expect(stickerMaterials(scene).every(m => m.metalness === 0)).toBe(true);

    renderer.setShadingDisabled(false);
    expect(key.visible).toBe(true);
    expect(ambient.intensity).toBe(2.3);
    expect(stickerMaterials(scene).every(m => m.metalness === 0.92)).toBe(true);

    renderer.setShadingDisabled(true);
    expect(stickerMaterials(scene).every(m => m.metalness === 0)).toBe(true);

    renderer.setSurface(undefined);
    expect(key.visible).toBe(false);
    expect(ambient.intensity).toBeCloseTo(Math.PI);

    renderer.setShadingDisabled(false);
    expect(key.visible).toBe(true);
    expect(ambient.intensity).toBe(2);
    expect(stickerMaterials(scene).every(m => m.metalness === 0)).toBe(true);

    renderer.dispose();
  });

  it('preserves shading preference across setAppearance, setSize, detailSize and both mesh/instanced paths', () => {
    const { renderer, scene } = createRenderer({ disableShading: true, instancing: true });
    const state3 = new Cube(3).applyMoves('R U').state;

    renderer.setAppearance({
      fillLightIntensity: 1.15,
      detailSize: 3,
      surface: {
        ambientLightIntensity: 2.2,
        stickers: { roughness: 0.25, metalness: 0.75, opacity: 1, normalScale: 0 },
      },
    }, state3);

    const lights = sceneLights(scene);
    expect(renderer.isShadingDisabled).toBe(true);
    expect(lights.key.visible).toBe(false);
    expect(lights.fill?.visible).toBe(false);
    expect(lights.ambient.intensity).toBeCloseTo(Math.PI * 1.1);
    expect(stickerMaterials(scene).every(m => m.metalness === 0)).toBe(true);

    // Switch to 6x6 (instanced path) while shading is disabled.
    renderer.setSize(6);
    expect(lights.key.visible).toBe(false);
    expect(lights.fill?.visible).toBe(false);
    expect(lights.ambient.intensity).toBeCloseTo(Math.PI * 1.1);
    expect(stickerMaterials(scene).every(m => m.metalness === 0)).toBe(true);

    // Re-enable shading on 6x6: detailSize=3 keeps fillLight hidden while restoring key & metalness.
    renderer.setShadingDisabled(false);
    expect(lights.key.visible).toBe(true);
    expect(lights.fill?.visible).toBe(false);
    expect(lights.ambient.intensity).toBe(2.2);
    expect(stickerMaterials(scene).every(m => m.metalness === 0.75)).toBe(true);

    // Switch back to 3x3: detailSize matches so fillLight is restored too.
    renderer.setSize(3);
    expect(lights.key.visible).toBe(true);
    expect(lights.fill?.visible).toBe(true);
    expect(lights.fill?.intensity).toBe(1.15);
    expect(lights.ambient.intensity).toBe(2.2);
    expect(stickerMaterials(scene).every(m => m.metalness === 0.75)).toBe(true);

    renderer.dispose();

    // Non-instanced path on 6x6
    const meshOnly = createRenderer({ size: 6, instancing: false, disableShading: true });
    const meshLights = sceneLights(meshOnly.scene);
    expect(meshLights.key.visible).toBe(false);
    expect(meshLights.ambient.intensity).toBeCloseTo(Math.PI);
    meshOnly.renderer.setShadingDisabled(false);
    expect(meshLights.key.visible).toBe(true);
    expect(meshLights.ambient.intensity).toBe(2);
    meshOnly.renderer.dispose();
  });
});
