import { buildPredicateTables, Cube, FACE_NAMES, f2lSolved, invert, NORMALS } from '@rubik/engine';
import type { CubeState } from '@rubik/engine';
import { OLL_CASES } from './protocol';
import type { OLLCase } from './protocol';

// Face turns only. Use the same two triggers to teach the composite cases.
const line = "F R U R' U' F'";
const elbow = "F U R U' R' F'";
const sune = "R U R' U R U2 R'";
const anti = "R U2 R' U' R U' R'";
export const OLL_ALGORITHMS: Readonly<Record<OLLCase,string>> = {
  edge_dot: line + ' U2 ' + elbow,
  edge_line: line,
  edge_l: elbow,
  corner_sune: sune,
  corner_antisune: anti,
  corner_pi: "R U2 R2 U' R2 U' R2 U2 R",
  corner_h: "R U R' U R U' R' U R U2 R'",
  corner_u: "R2 D R' U2 R D' R' U2 R'",
  corner_t: sune + " U' " + anti,
  corner_l: sune + ' U2 ' + anti,
};

/** Complete starting history, including the white-down rotation. No extra z2 needed. */
export function ollPreset(caseId:OLLCase, auf=0):string[] {
  if (!Number.isInteger(auf) || auf < 0 || auf > 3) throw new RangeError('Invalid top turn');
  return ['z2', ...invert(OLL_ALGORITHMS[caseId]), ...topTurn('U',auf)];
}

export function topTurn(face:string, turns:number):string[] {
  return turns === 0 ? [] : [face + ['', '', '2', "'"][turns]!];
}

const tables = buildPredicateTables();
const opposite = (face:number) => (face+3)%6;
const center = (state:CubeState, face:number) => state[9*face+4]!;
const faceOf = (state:CubeState, color:number) =>
  Array.from(FACE_NAMES).findIndex((_,i) => center(state,i) === color);

// View the ring from the last layer. A clockwise U brings the old R to F.
export function layerRing(top:number, front:number) {
  const [x,y,z] = NORMALS[top]!;
  const [a,b,c] = NORMALS[front]!;
  const right = NORMALS.findIndex(([i,j,k]) => i===y*c-z*b && j===z*a-x*c && k===x*b-y*a);
  if (right < 0) throw new RangeError('Front must be adjacent to the last layer');
  return [front,right,opposite(front),opposite(right)];
}

function readOrientation(state:CubeState, top:number, sides:number[]) {
  const topColor = center(state,top);
  const face = FACE_NAMES[top]!;
  const pieces = (kind:'edges'|'corners') => sides.map((side,i)=>{
    const names = [face,FACE_NAMES[side]!];
    if (kind === 'corners') names.push(FACE_NAMES[sides[(i+1)%4]!]!);
    const group = Object.entries(tables[kind]).find(([key])=>names.every(n=>key.includes(n)))!;
    const indices = names.map(n=>group[1][group[0].indexOf(n)]!);
    const orientation = indices.findIndex(k=>state[k]===topColor);
    return {orientation, indices};
  });
  return {edges:pieces('edges'), corners:pieces('corners')};
}

type RingPiece = ReturnType<typeof readOrientation>['edges'][number];
const pattern = (pieces:RingPiece[]) => pieces.map(p=>p.orientation).join('');
const references = OLL_CASES.map(caseId=>{
  const state = new Cube(3).applyMoves(ollPreset(caseId)).state;
  const phase = caseId.startsWith('edge_') ? 'edges' as const : 'corners' as const;
  return {caseId,phase,signature:pattern(readOrientation(state,0,layerRing(0,2))[phase])};
});

/** Left/right side stickers distinguish twists with the same top-face pattern. */
export function recognizeOLL(state:CubeState, targetCenter=0, frontCenter=2) {
  const bottom = faceOf(state,targetCenter);
  const front = faceOf(state,frontCenter);
  if (state.length !== 54 || bottom < 0 || front < 0) throw new RangeError('Invalid OLL frame');
  const topFace = opposite(bottom);
  const sides = layerRing(topFace,front);
  const ready = f2lSolved(state,bottom);
  const {edges,corners} = readOrientation(state,topFace,sides);
  const edgeOrientedCount = edges.filter(p=>p.orientation===0).length;
  const cornerOrientedCount = corners.filter(p=>p.orientation===0).length;
  const phase = !ready ? 'blocked' : edgeOrientedCount<4 ? 'edges' :
    cornerOrientedCount<4 ? 'corners' : 'done';
  const pieces = phase==='edges' ? edges : phase==='corners' ? corners : [];
  const missed = pieces.filter(p=>p.orientation>0);
  const signature = pattern(pieces);
  const equivalentAufs:number[] = [];
  let caseId:OLLCase | undefined;
  for (let turns=0; turns<4 && pieces.length; turns++) {
    const key = signature.slice(turns)+signature.slice(0,turns);
    const match = references.find(r=>r.phase===phase && r.signature===key);
    if (match) {
      caseId = match.caseId;
      equivalentAufs.push(turns);
    }
  }
  return {phase,caseId,equivalentAufs,topFace,topColor:center(state,topFace),sides,
    f2lSolved:ready,ollSolved:phase==='done',edgeOrientedCount,cornerOrientedCount,
    focus:missed.map(p=>p.indices[p.orientation]!),target:missed.map(p=>p.indices[0]!)} as const;
}
