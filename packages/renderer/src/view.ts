import { parseMove } from '@rubik/engine';

/** Name a single layer by its physical face or slice, without changing the recorded move. */
export function displayMove3x3(move:string):string {
 const turn = parseMove(move,3);
 if (turn.type !== 'face') return turn.canonical;
 const name = {x:'RML',y:'UED',z:'FSB'}[turn.axis][turn.layerStart-1]!;
 if (Math.abs(turn.quarterTurns) === 2) return name+'2';
 return turn.quarterTurns === parseMove(name,3).quarterTurns ? name : name+"'";
}

export type FaceName = 'U'|'R'|'F'|'D'|'L'|'B';
type Faces = Record<FaceName,FaceName>;

// The old face occupying each new position after a whole-cube turn.
const rotations: Record<string,Faces> = {
 x:{U:'F',R:'R',F:'D',D:'B',L:'L',B:'U'},
 y:{U:'U',R:'B',F:'R',D:'D',L:'F',B:'L'},
 z:{U:'L',R:'U',F:'F',D:'R',L:'D',B:'B'},
};

/** Shortest equivalent regrip between two discrete views, in viewer coordinates. */
export function viewRotation(before: Faces, after: Faces): string {
 const matches = (faces:Faces) => faces.F===after.F && faces.U===after.U;
 if (matches(before)) return '';
 let level = [{faces:before, moves:''}];
 // The 24 orientations are reachable in at most two rotations including half turns.
 for (let depth=0;depth<2;depth++) {
  const next:typeof level=[];
  for (const entry of level) for (const [axis,rotation] of Object.entries(rotations)) {
   let faces = entry.faces;
   for (const suffix of ['', '2', "'"]) {
    const {U,R,F,D,L,B} = rotation;
    faces = {U:faces[U],R:faces[R],F:faces[F],D:faces[D],L:faces[L],B:faces[B]};
    const moves = (entry.moves+' '+axis+suffix).trim();
    if (matches(faces)) return moves;
    next.push({faces,moves});
   }
  }
  level = next;
 }
 throw new RangeError('Invalid cube orientation');
}
export interface FaceView {face:FaceName;area:number;x:number;y:number}
export const FACE_NORMALS:Record<FaceName,readonly [number,number,number]>={U:[0,1,0],R:[1,0,0],F:[0,0,1],D:[0,-1,0],L:[-1,0,0],B:[0,0,-1]};
const opposite:Record<FaceName,FaceName>={U:'D',D:'U',R:'L',L:'R',F:'B',B:'F'};
/** Area ties prefer the upper centre, then the left centre. y grows upwards. */
export function viewFaces(views:readonly FaceView[]):Record<FaceName,FaceName>{
 const sorted=[...views].sort((a,b)=>Math.abs(a.area-b.area)>1e-9?b.area-a.area:Math.abs(a.y-b.y)>1e-9?b.y-a.y:a.x-b.x);
 const front=sorted[0]!.face,n=FACE_NORMALS[front];
 const up=[...views].filter(v=>v.face!==front&&v.face!==opposite[front]).sort((a,b)=>Math.abs(a.y-b.y)>1e-9?b.y-a.y:a.x-b.x)[0]!.face;
 const u=FACE_NORMALS[up],right=[u[1]*n[2]-u[2]*n[1],u[2]*n[0]-u[0]*n[2],u[0]*n[1]-u[1]*n[0]];
 const r=(Object.keys(FACE_NORMALS) as FaceName[]).find(f=>FACE_NORMALS[f].every((v,i)=>v===right[i]))!;
 return {F:front,B:opposite[front],U:up,D:opposite[up],R:r,L:opposite[r]};
}
export function viewMove(move:string,faces:Record<FaceName,FaceName>):string{
 const match=move.match(/^(\d+)?([URFDLBMESxyz])(w)?(['2])?$/);if(!match)return move;
 const [,prefix='',symbol,wide='',suffix='']=match;
 if(symbol && Object.hasOwn(FACE_NORMALS,symbol))return prefix+faces[symbol as FaceName]+wide+suffix;
 const source={x:'R',y:'U',z:'F',M:'R',E:'U',S:'F'}[symbol!] as FaceName;
 const normal=FACE_NORMALS[faces[source]],axis=normal.findIndex(v=>v!==0),sign=normal[axis]!;
 const slice='MES'.includes(symbol!);const target=slice?['M','E','S'][axis]!:['x','y','z'][axis]!;
 const sourceBase=slice?(symbol==='S'?-1:1):-1,targetBase=slice?(target==='S'?-1:1):-1;
 const reverse=sourceBase*sign!==targetBase;
 return target+(suffix==='2'?'2':reverse?(suffix==="'"?'':"'"):suffix);
}
/** Convert an engine move to the key notation for this camera orientation. */
export function inverseViewMove(move:string, faces:Record<FaceName,FaceName>):string {
 const inverse = {} as Record<FaceName,FaceName>;
 for (const face of Object.keys(FACE_NORMALS) as FaceName[]) inverse[faces[face]]=face;
 return viewMove(move,inverse);
}
