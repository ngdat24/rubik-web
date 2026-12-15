import { expect,it } from 'vitest';
import { Vector3 } from 'three';
import { parseMove } from '@rubik/engine';
import { arrowPath } from '../src/coach-overlay.js';
import { buildLayout,rotationFor } from '../src/layout.js';

it('draws each arrow above the selected face in engine rotation order',()=>{
  const layout=buildLayout(3);
  for (const [index,face] of [...'URFDLB'].entries()) for (const suffix of ['',"'","2"]) {
    const move=face+suffix;
    const points=arrowPath(move,layout);
    const normal=new Vector3(...layout.slots[index*9+4]!.normal);
    const {axis,angle}=rotationFor(parseMove(move,3));
    for (const [i,point] of points.entries()) {
      expect(point.dot(normal)).toBeGreaterThan(layout.edgeLength/2);
      const expected=points[0]!.clone().applyAxisAngle(new Vector3(...axis),angle*i/(points.length-1));
      expect(point.distanceTo(expected)).toBeLessThan(1e-8);
    }
  }
  expect(()=>arrowPath('x',layout)).toThrow();
});
