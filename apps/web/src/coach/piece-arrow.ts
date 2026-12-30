import { compileMove, parseMove } from '@rubik/engine';
import { buildLayout, rotationFor } from '@rubik/renderer';
import type { CubeLayout, CubeRenderer } from '@rubik/renderer';
import { CatmullRomCurve3, ConeGeometry, Group, Mesh, MeshBasicMaterial, TubeGeometry, Vector3 } from 'three';

export interface PieceArrowGeometry {
  shaftPoints: Vector3[];
  tipPosition: Vector3;
  tipDirection: Vector3;
  startSticker: number;
  endSticker: number;
}

export const SINGLE_FACE_TURN_RE = /^[URFDLB]['2]?$/;

/** True only for standard 3×3 outer single-face turns (U/R/F/D/L/B with optional ' or 2). */
export function isSingleFaceTurn(move: string | null | undefined): move is string {
  return Boolean(move && SINGLE_FACE_TURN_RE.test(move));
}

/**
 * Compute a 3D arc on the rotating face starting directly from the moving piece's
 * current sticker (`from`, or `to` for slot-setup turns) and ending at the exact
 * destination sticker where `move` lands it.
 */
export function computePieceArrow(
  move: string,
  from: readonly number[],
  to: readonly number[],
  layout: CubeLayout = buildLayout(3),
): PieceArrowGeometry {
  if (!isSingleFaceTurn(move)) throw new RangeError('Expected a 3x3 face turn');
  const turnFace = 'URFDLB'.indexOf(move[0]!);
  const parsed = parseMove(move, 3);
  const { axis: rawAxis, angle } = rotationFor(parsed);
  const axis = new Vector3(...rawAxis);
  const perm = compileMove(parsed, 3);
  const normal = new Vector3(...layout.slots[turnFace * 9 + 4]!.normal);

  const fromOnFace = from.find(i => Math.floor(i / 9) === turnFace && perm[i] !== i);
  const toOnFace = to.find(i => Math.floor(i / 9) === turnFace && perm[i] !== i);
  const fallback = [1, 3, 5, 7].map(offset => turnFace * 9 + offset).find(i => perm[i] !== i)!;
  const startSticker = fromOnFace ?? toOnFace ?? fallback;
  const endSticker = perm[startSticker]!;

  const slotPos = new Vector3(...layout.slots[startSticker]!.position);
  const radial = slotPos.clone().addScaledVector(normal, -slotPos.dot(normal));
  const planeCenter = normal.clone().multiplyScalar(layout.edgeLength * 0.5 + layout.cellSize * 0.08);

  const sign = Math.sign(angle);
  const a0 = 0.20 * sign;
  const a1 = angle - 0.40 * sign;
  const steps = 32;
  const shaftPoints = Array.from({ length: steps + 1 }, (_, i) => {
    const theta = a0 + (a1 - a0) * (i / steps);
    return radial.clone().applyAxisAngle(axis, theta).add(planeCenter);
  });

  const shaftEnd = shaftPoints[steps]!;
  const tipTarget = radial.clone().applyAxisAngle(axis, angle - 0.14 * sign).add(planeCenter);
  const tipDirection = tipTarget.clone().sub(shaftEnd).normalize();
  const tipPosition = shaftEnd.clone().addScaledVector(tipDirection, 0.14 * layout.cellSize);

  return { shaftPoints, tipPosition, tipDirection, startSticker, endSticker };
}

/** Compute the immediate landing stickers after `move` so highlight rings match the arrow endpoints. */
export function landingStickers(
  move: string,
  from: readonly number[],
  to: readonly number[],
): { highlight: number[]; target: number[] } {
  const perm = compileMove(parseMove(move, 3), 3);
  const fromMoves = from.some(i => perm[i] !== i);
  if (fromMoves) {
    return {
      highlight: [...from],
      target: from.map(i => perm[i]!),
    };
  }
  const toMoves = to.some(i => perm[i] !== i);
  if (toMoves) {
    return {
      highlight: [...from],
      target: to.map(i => perm[i]!),
    };
  }
  return { highlight: [...from], target: [...to] };
}

export function mountPieceArrow(renderer: CubeRenderer) {
  const layout = buildLayout(3);
  const group = new Group();
  const material = new MeshBasicMaterial({ color: 0xffe468 });
  const head = new ConeGeometry(0.17 * layout.cellSize, 0.36 * layout.cellSize, 24);
  let shaft: TubeGeometry | undefined;
  let lastKey = '';

  const detach = renderer.attachTurnEffect(group, frame => {
    if (frame && group.children.length > 0) {
      clear();
    }
    return false;
  });

  function clear(): void {
    lastKey = '';
    group.clear();
    shaft?.dispose();
    shaft = undefined;
  }

  function show(move: string | null | undefined, from: readonly number[], to: readonly number[]): void {
    if (!isSingleFaceTurn(move)) {
      if (group.children.length > 0) clear();
      return;
    }
    const key = `${move}:${from.join(',')}:${to.join(',')}`;
    if (key === lastKey && group.children.length > 0) return;
    clear();
    lastKey = key;
    const { shaftPoints, tipPosition, tipDirection } = computePieceArrow(move, from, to, layout);
    const curve = new CatmullRomCurve3(shaftPoints);
    shaft = new TubeGeometry(curve, 48, 0.055 * layout.cellSize, 10, false);
    const tip = new Mesh(head, material);
    tip.position.copy(tipPosition);
    tip.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), tipDirection);
    group.add(new Mesh(shaft, material), tip);
  }

  function dispose(): void {
    clear();
    detach();
    head.dispose();
    material.dispose();
  }

  return { show, clear, dispose };
}
