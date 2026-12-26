import { buildPredicateTables, FACE_NAMES, invert, isSolved } from '@rubik/engine';
import type { CubeState } from '@rubik/engine';
import { recognizeOLL, topTurn } from './oll';
import type { PLLCase } from './protocol';

export const PLL_ALGORITHMS: Readonly<Record<Exclude<PLLCase,'auf_only'>,string>> = {
  corner_adjacent: "R U R' U' R' F R2 U' R' U' R U R' F'",
  corner_diagonal: "F R U' R' U' R U R' F' R U R' U' R' F R F'",
  edge_ua: "R U' R U R U R U' R' U' R2",
  edge_ub: "R2 U R U R' U' R' U' R' U R'",
  edge_h: "M2 U M2 U2 M2 U M2",
  edge_z: "M2 U M2 U M' U2 M2 U2 M' U2",
};

/** Complete white-down setup. A turn before the inverse leaves a final AUF to practice. */
export function pllPreset(caseId:PLLCase, rotation=0, offset=0):string[] {
  for (const n of [rotation,offset]) {
    if (!Number.isInteger(n) || n<0 || n>3) throw new RangeError('Invalid U turn');
  }
  if (caseId==='auf_only') return ['z2',...topTurn('U',rotation || 1)];
  return ['z2',...topTurn('U',offset),...invert(PLL_ALGORITHMS[caseId]),...topTurn('U',rotation)];
}

const tables = buildPredicateTables();
function sideSticker(face:number, top:number, neighbor?:number) {
  const names = neighbor===undefined ? tables.edges : tables.corners;
  const side = FACE_NAMES[face]!;
  const key = Object.keys(names).find(k=>k.includes(side) && k.includes(FACE_NAMES[top]!) &&
    (neighbor===undefined || k.includes(FACE_NAMES[neighbor]!)))!;
  return names[key]![key.indexOf(side)]!;
}

/** Read left corner, edge and right corner in the real top ring, ordered F R B L. */
export function recognizePLL(state:CubeState, targetCenter=0, frontCenter=2) {
  const {ollSolved,f2lSolved,topFace,sides} = recognizeOLL(state,targetCenter,frontCenter);
  const rows = sides.map((face,i)=>{
    const left = sideSticker(face,topFace,sides[(i+3)%4]!);
    const edge = sideSticker(face,topFace);
    const right = sideSticker(face,topFace,sides[(i+1)%4]!);
    const headlights = state[left]===state[right];
    return {face,left,edge,right,headlights,bar:headlights && state[left]===state[edge]};
  });
  const pairs = rows.filter(row=>row.headlights);
  const bars = rows.filter(row=>row.bar);
  const base = {topFace,sides,rows,f2lSolved,ollSolved,headlightCount:pairs.length,barCount:bars.length};
  const terminal = (phase:'blocked'|'done')=>({...base,phase,caseId:undefined,
    equivalentAufs:[] as number[],focus:[] as number[]});
  if (!ollSolved) return terminal('blocked');
  if (isSolved(state,3)) return terminal('done');

  if (pairs.length!==4) {
    const adjacent = pairs.length===1;
    // A U turn moves the old R row to F. T-perm expects the matching pair on L.
    const equivalentAufs = adjacent ? [(rows.indexOf(pairs[0]!)+1)%4] : [0,1,2,3];
    const focus = rows.filter(row=>!row.headlights).flatMap(row=>[row.left,row.right]);
    return {...base,phase:'corners',caseId:adjacent ? 'corner_adjacent' : 'corner_diagonal',
      equivalentAufs,focus} as const;
  }

  if (bars.length===4) {
    // All four bars match internally. Bring the one matching the front center to F.
    const turn = rows.findIndex(r=>state[r.edge]===frontCenter);
    return {...base,phase:'auf',caseId:'auf_only',equivalentAufs:[turn],focus:rows.map(r=>r.edge)} as const;
  }

  // Compare each edge to the corner colors, not the centers, until final alignment.
  const destinations = rows.map(row=>rows.findIndex(r=>state[r.left]===state[row.edge]));
  const focus = rows.filter(row=>!row.bar).map(row=>row.edge);
  if (bars.length===1) {
    const turn = (rows.indexOf(bars[0]!)+2)%4;
    const ua = destinations[turn]===(turn+1)%4;
    return {...base,phase:'edges',caseId:ua ? 'edge_ua' : 'edge_ub',equivalentAufs:[turn],focus} as const;
  }
  const opposite = destinations.every((dest,i)=>dest===(i+2)%4);
  return {...base,phase:'edges',caseId:opposite ? 'edge_h' : 'edge_z',focus,
    equivalentAufs:opposite ? [0,1,2,3] : destinations[0]===1 ? [0,2] : [1,3]} as const;
}
