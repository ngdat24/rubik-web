import {expect,it} from 'vitest';
import {Cube,FACE_NAMES} from '@rubik/engine';
import {FACE_NORMALS,viewFaces,viewMove,inverseViewMove,displayMove3x3,viewRotation} from '../src/view.js';
import type {FaceName,FaceView} from '../src/view.js';

it('describes every camera transition with equivalent rotations of the centres',()=>{
 const faces = (cube:Cube) => Object.fromEntries([...FACE_NAMES].map((face,i)=>
   [face,FACE_NAMES[cube.state[i*9+4]!]])) as Record<FaceName,FaceName>;
 const views: Cube[] = [];
 for(const tilt of ['', 'x', 'x2', "x'", 'z', "z'"]) for(const yaw of ['', 'y', 'y2', "y'"]) {
  views.push(new Cube().applyMoves([tilt,yaw].filter(Boolean).join(' ')));
 }
 for(const a of views) for(const b of views) {
  const moves=viewRotation(faces(a),faces(b));
  expect(faces(a.clone().applyMoves(moves))).toEqual(faces(b));
 }
});

it('labels all 3x3 layers without changing their physical turn',()=>{
 const start = new Cube().applyMoves("R U2 F' L D B2");
 for (const face of 'URFDLB') for (const layer of ['1','2','3']) for (const suffix of ['',"'","2"]) {
  const move = layer+face+suffix;
  const label = displayMove3x3(move);
  expect(label).toMatch(/^[URFDLBMES]['2]?$/);
  expect(start.clone().applyMove(label).state,move).toEqual(start.clone().applyMove(move).state);
 }
 expect(displayMove3x3('3F')).toBe("B'");
 expect(displayMove3x3("3F'")).toBe('B');
 for (const body of ['Rw','Lw','Uw','Dw','Fw','Bw','M','E','S','x','y','z']) {
  for (const suffix of ['',"'","2"]) expect(displayMove3x3(body+suffix)).toBe(body+suffix);
 }
});
const sample=(values:Partial<Record<FaceName,{area:number;x:number;y:number}>>):FaceView[]=>(Object.keys(FACE_NORMALS) as FaceName[]).map(face=>({face,area:0,x:0,y:0,...values[face]}));
it('uses largest projected face; ties prefer top then left',()=>{
 expect(viewFaces(sample({F:{area:0.5,x:0,y:0},R:{area:0.3,x:1,y:0},U:{area:0.2,x:0,y:1}})).F).toBe('F');
 expect(viewFaces(sample({F:{area:0.5,x:-1,y:0},R:{area:0.5,x:1,y:0}})).F).toBe('F');
 expect(viewFaces(sample({F:{area:1/3,x:-1,y:0},R:{area:1/3,x:1,y:0},U:{area:1/3,x:0,y:1}})).F).toBe('U');
});

it('maps face, wide, slice and rotation moves consistently in all 24 orientations',()=>{
 const seen=new Set<string>();
 for(const tilt of ['', 'x', 'x2', "x'", 'z', "z'"])for(const yaw of ['', 'y', 'y2', "y'"]){
  const orientation=[tilt,yaw].filter(Boolean).join(' '),centres=new Cube().applyMoves(orientation).state;
  const faces={} as Record<FaceName,FaceName>;
  for(let face=0;face<6;face++)faces[FACE_NAMES[centres[face*9+4]!]! as FaceName]=FACE_NAMES[face]! as FaceName;
  seen.add(JSON.stringify(faces));
  for(const body of ['U','R','F','D','L','B','Rw','2R','M','E','S','x','y','z'])for(const suffix of ['',"'",'2']){
   const move=body+suffix,base="R U2 F' L D B2";
   expect(viewMove(inverseViewMove(move,faces),faces)).toBe(move);
   const expected=new Cube().applyMoves(base).applyMove(move).applyMoves(orientation);
   const actual=new Cube().applyMoves(base).applyMoves(orientation).applyMove(viewMove(move,faces));
   expect(actual.state,`${orientation}: ${move}`).toEqual(expected.state);
  }
 }
 expect(seen.size).toBe(24);
});

it('uses the documented tie break only inside the area tolerance',()=>{
 expect(viewFaces(sample({F:{area:.5,x:-1,y:0},R:{area:.5+5e-10,x:1,y:0}})).F).toBe('F');
 expect(viewFaces(sample({F:{area:.5,x:-1,y:0},R:{area:.5+2e-9,x:1,y:0}})).F).toBe('R');
});
it('produces a proper cube orientation and maps face/wide/rotation/slice directions',()=>{
 const faces=viewFaces(sample({B:{area:1,x:0,y:0},U:{area:0.4,x:0,y:1},L:{area:0.3,x:-1,y:0}}));
 expect(faces).toEqual({F:'B',B:'F',U:'U',D:'D',R:'L',L:'R'});
 expect(viewMove("3Rw'",faces)).toBe("3Lw'");expect(viewMove('x',faces)).toBe("x'");expect(viewMove('x2',faces)).toBe('x2');expect(viewMove('M',faces)).toBe("M'");
 for(const front of Object.keys(FACE_NORMALS) as FaceName[]){
  const map=viewFaces(sample({[front]:{area:1,x:0,y:0}}));expect(new Set(Object.values(map)).size).toBe(6);
  for(const face of Object.keys(map) as FaceName[]){const a=FACE_NORMALS[map[face]],b=FACE_NORMALS[map[({U:'D',D:'U',R:'L',L:'R',F:'B',B:'F'} as const)[face]]];expect(a.every((v,i)=>v===-b[i]!)).toBe(true);}
 }
});
