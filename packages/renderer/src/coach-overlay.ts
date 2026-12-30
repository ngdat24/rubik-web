import { parseMove } from '@rubik/engine';
import { CatmullRomCurve3, ConeGeometry, DoubleSide, Group, RingGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, TubeGeometry, Vector3 } from 'three';
import type { CubeLayout } from './layout.js';
import { rotationFor } from './layout.js';

export interface CameraPose { position: [number, number, number] }
export interface CoachHighlight {
  highlight: readonly number[];
  target: readonly number[];
  dim?: boolean;
  outline?: boolean;
  f2l?: boolean;
}

export function arrowPath(move: string, layout: CubeLayout) {
  if (!/^[URFDLB]['2]?$/.test(move)) throw new RangeError('Expected a face turn');
  const rotation = rotationFor(parseMove(move, 3));
  const axis = new Vector3(...rotation.axis);
  const normal = new Vector3(...layout.slots['URFDLB'.indexOf(move[0]!) * 9 + 4]!.normal);
  const centre = normal.clone().multiplyScalar(layout.edgeLength * .54);
  const radius = new Vector3(0, 1, 0);
  if (normal.y) radius.set(0, 0, 1);
  // End the arc at the top edge for Cross inserts, leaving room for the tip.
  radius.multiplyScalar(layout.cellSize * 1.32);
  return Array.from({length: 33}, (_,i) => radius.clone()
    .applyAxisAngle(axis, rotation.angle * (i/32 - 1) - Math.sign(rotation.angle)*.22).add(centre));
}

/** Separate scene group keeps coach geometry out of sticker raycasts. */
export class CoachOverlay {
  readonly group = new Group();
  private readonly rings = new Group();
  private readonly arrow = new Group();
  private readonly dim = new Map<MeshStandardMaterial, MeshStandardMaterial>();
  private readonly original = new Map<Mesh, MeshStandardMaterial>();
  private readonly highlight = new MeshBasicMaterial({color: 0x38fbea});
  private readonly target = new MeshBasicMaterial({color: 0xffbb48});
  private readonly direction = new MeshBasicMaterial({color: 0xffe468});
  private readonly outline: RingGeometry;
  private readonly head: ConeGeometry;
  private shaft: TubeGeometry | undefined;

  constructor(private readonly layout: CubeLayout, private readonly stickers: Mesh[]) {
    // Four segments rotated 45 degrees give a square with constant-width sides.
    const outer = Math.min(layout.stickerSize * .56, layout.cellSize * .485);
    const inner = outer - layout.cellSize * .065;
    this.outline = new RingGeometry(inner * Math.SQRT2, outer * Math.SQRT2, 4, 1, Math.PI / 4);
    this.highlight.side = this.target.side = DoubleSide;
    this.head = new ConeGeometry(.19*layout.cellSize,.43*layout.cellSize,24);
    this.group.add(this.rings,this.arrow);
  }

  setHighlight({highlight,target,dim,outline=true,f2l=false}:CoachHighlight) {
    for (const index of [...highlight,...target]) {
      if (!Number.isInteger(index) || !this.stickers[index]) throw new RangeError('Invalid sticker');
    }
    this.resetHighlight();
    this.highlight.color.setHex(f2l ? 0xff911a : 0x38fbea);
    this.target.color.setHex(f2l ? 0x2486ff : 0xffbb48);
    this.stickers.forEach((mesh,index) => {
      const material = highlight.includes(index) ? this.highlight : target.includes(index) ? this.target : null;
      if (material) {
        if (!outline) return;
        const ring = new Mesh(this.outline,material);
        ring.position.copy(mesh.position);
        ring.quaternion.copy(mesh.quaternion);
        ring.translateZ(this.layout.cellSize*.035);
        this.rings.add(ring);
        if (f2l && material === this.highlight && target.includes(index)) {
          const destination = ring.clone();
          destination.material = this.target;
          ring.scale.setScalar(.80);
          this.rings.add(destination);
        }
      } else if (dim) {
        const base = mesh.material as MeshStandardMaterial;
        let muted = this.dim.get(base);
        if (!muted) {
          muted = base.clone();
          muted.color.multiplyScalar(.26);
          this.dim.set(base,muted);
        }
        this.original.set(mesh,base);
        mesh.material = muted;
      }
    });
  }

  setArrow(move: string | null) {
    const points = move ? arrowPath(move,this.layout) : null;
    this.arrow.clear();
    this.shaft?.dispose();
    this.shaft = undefined;
    if (!points) return;
    const path = new CatmullRomCurve3(points);
    this.shaft = new TubeGeometry(path,48,.058*this.layout.cellSize,10,false);
    const tip = new Mesh(this.head,this.direction);
    const tangent = path.getTangent(1);
    tip.position.copy(path.getPoint(1)).addScaledVector(tangent,.12*this.layout.cellSize);
    tip.quaternion.setFromUnitVectors(new Vector3(0,1,0),tangent);
    this.arrow.add(new Mesh(this.shaft,this.direction),tip);
  }

  private resetHighlight() {
    this.rings.clear();
    for (const [mesh,material] of this.original) mesh.material = material;
    this.original.clear();
  }

  clear() {
    this.resetHighlight();
    this.setArrow(null);
  }

  dispose() {
    this.clear();
    this.group.removeFromParent();
    this.dim.forEach(material=>material.dispose());
    this.dim.clear();
    for (const resource of [this.outline,this.head,this.highlight,this.target,this.direction]) resource.dispose();
  }
}
