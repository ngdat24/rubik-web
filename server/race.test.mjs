import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Cube,invert,f2lSolvedAny} from '../packages/engine/dist/index.js';
import {verifyRaceCube,verifyRaceProgress,publicRace,handleRace} from './race.mjs';
import {faceSolved,oneFaceSolved,raceScramble} from '../shared/race-rules.mjs';
import {wcaScrambleAt} from '../shared/wca-scramble.mjs';

test('repeat polls isolate returned scrambles by seed, index and mode',()=>{
  const expected=wcaScrambleAt('poll-a',3,0);
  const first=raceScramble('poll-a',0,'fullSolve');
  assert.deepEqual(first,expected);
  first.pop();
  assert.deepEqual(raceScramble('poll-a',0,'fullSolve'),expected);
  assert.deepEqual(raceScramble('poll-a',0,'twoByTwo'),wcaScrambleAt('poll-a',2,0));
  assert.deepEqual(raceScramble('poll-a',1,'fullSolve'),wcaScrambleAt('poll-a',3,1));
  assert.deepEqual(raceScramble('poll-b',0,'fullSolve'),wcaScrambleAt('poll-b',3,0));
});

const fixture=()=>({id:'a'.repeat(32),seed:'server-private',mode:'fullSolve',duration_ms:120000,start_ms:100000,forfeit:null,
  players:[{id:'a',name:'An',ready:true,runs:[]},{id:'b',name:'Bình',ready:true,runs:[]}]});
function solved(room,k=0,start=0){
  const moves=invert(raceScramble(room.seed,k,room.mode),3);
  const events=moves.map((m,i)=>({m,t:start+i+1}));return {k,endT:events.at(-1).t,preEvents:[],events};
}
test('server replays exact challenge; cutoff inclusive and grace exclusive',()=>{
  const room=fixture(),p=room.players[0],run=solved(room);run.events=run.events.map(e=>({...e,t:room.duration_ms}));run.endT=room.duration_ms;
  assert.equal(verifyRaceCube(room,p,run,room.start_ms+18000+room.duration_ms).endT,120000);
  assert.doesNotThrow(()=>verifyRaceCube(room,p,run,room.start_ms+21000+room.duration_ms-1));
  assert.throws(()=>verifyRaceCube(room,p,run,room.start_ms+21000+room.duration_ms));
  assert.throws(()=>verifyRaceCube(room,p,{...run,endT:120001,events:run.events.map(e=>({...e,t:120001}))},300000));
});
test('rejects unsolved, extra moves, future/backwards stamps, invalid preEvents and skipped cubes',()=>{
  const room=fixture(),p=room.players[0],run=solved(room),now=120000;
  assert.throws(()=>verifyRaceCube(room,p,{...run,events:run.events.slice(0,-1)},now));
  assert.throws(()=>verifyRaceCube(room,p,{...run,events:[...run.events,{m:'R',t:50}],endT:50},now));
  assert.throws(()=>verifyRaceCube(room,p,{...run,events:[{m:'R',t:5},{m:'U',t:4}]},now));
  assert.throws(()=>verifyRaceCube(room,p,{...run,preEvents:[{m:'R',t:100}]},now));
  assert.throws(()=>verifyRaceCube(room,p,{...run,k:2},now));
  assert.throws(()=>verifyRaceCube(room,p,{...run,events:run.events.map(e=>({...e,t:10000})),endT:10000},now));
});
test('acknowledged duplicates remain retryable after grace, conflicting receipts rejected',()=>{
  const room=fixture(),p=room.players[0],run=solved(room),verified=verifyRaceCube(room,p,run,120000);
  p.runs.push(verified);
  // PostgreSQL JSONB property ordering differs from insertion ordering.
  p.runs[0]={result:verified.result,events:verified.events,preEvents:[],endT:verified.endT,startT:0,k:0};
  assert.deepEqual(verifyRaceCube(room,p,run,999999),verified);
  assert.throws(()=>verifyRaceCube(room,p,{...run,endT:1000},999999));
  const next=solved(room,1,verified.endT);assert.equal(verifyRaceCube(room,p,next,120000).startT,verified.endT);
});
test('F2L stops at first predicate completion',()=>{
  const room=fixture();room.mode='f2lRush';room.duration_ms=45000;
  const run=solved(room),cube=new Cube(3).applyMoves(raceScramble(room.seed,0,room.mode));
  const events=[];for(const event of run.events){cube.applyMove(event.m);events.push(event);if(f2lSolvedAny(cube.state))break;}
  assert.equal(verifyRaceCube(room,room.players[0],{...run,events,endT:events.at(-1).t},120000).result,'f2l');
});
test('lobby/countdown hides all scramble and seed; inspection exposes three only, own events only',()=>{
  const room=fixture();room.players[1].runs=[{events:[{m:'R',t:5}],preEvents:[],endT:5,result:'solved'}];
  for(const now of [100000,102999])assert.equal(publicRace(room,'a',now).scrambles.length,0);
  const view=publicRace(room,'a',103000);
  assert.equal(view.phase,'inspecting');assert.equal(view.scrambles.length,3);
  assert.equal(JSON.stringify(view).includes('server-private'),false);
  assert.equal(JSON.stringify(view.players).includes('events'),false);
  assert.throws(()=>publicRace(room,'stranger',103000));
});
test('server final score and forfeit; no premature result during grace',()=>{
  const room=fixture();room.players[0].runs=[{events:[{m:'R',t:5}],endT:5,result:'solved'}];
  assert.equal(publicRace(room,'a',238000).result,null);
  assert.equal(publicRace(room,'a',241000).result,'A');
  room.forfeit='a';assert.equal(publicRace(room,'a',120000).result,'B');
});
test('route validates invite and action before RPC; does not trust player identity from body',async()=>{
  const room=fixture(),calls=[];
  const request=async(path,{body})=>{calls.push(body);return {room,now_ms:100000};};
  await handleRace({request,user:{id:'a'},method:'POST',body:{action:'ready',id:room.id,user:'b'},url:new URL('https://test/api/race')});
  assert.equal(calls[0].p_user,'a');
  await assert.rejects(handleRace({request,user:{id:'a'},method:'POST',body:{action:'start',id:room.id},url:new URL('https://test')}));
  assert.equal(calls.length,1);
});
test('live opponent state is replayed, private before inspection, and never changes scores',()=>{
  const room=fixture(),player=room.players[1],progress={k:0,preEvents:[{m:'y',t:500}],events:[{m:'R',t:50}]};
  const live=verifyRaceProgress(room,player,{...progress,state:Array(54).fill(0)},119000);
  assert.deepEqual(live.state,Array.from(new Cube(3).applyMoves(raceScramble(room.seed,0,room.mode)).applyMoves(['y','R']).state));
  player.live={...live,updatedAt:119000};
  assert.equal(publicRace(room,'a',102999).opponent,null);
  const view=publicRace(room,'a',119000);
  assert.deepEqual(view.opponent.state,live.state);assert.equal(view.opponent.id,'b');
  assert.equal(view.players[1].score.score,0);assert.equal('events' in view.opponent,false);
  assert.throws(()=>verifyRaceProgress(room,player,{...progress,k:1},119000));
  assert.throws(()=>verifyRaceProgress(room,player,{...progress,preEvents:[{m:'R',t:0}]},119000));
  assert.throws(()=>verifyRaceProgress(room,player,{...progress,events:[{m:'R',t:3000}]},119000));
  assert.throws(()=>verifyRaceProgress(room,player,progress,102999));
  player.runs.push(verifyRaceCube(room,player,solved(room),119000));
  assert.equal(verifyRaceProgress(room,player,progress,119000),null);
  assert.equal(publicRace(room,'a',119000).opponent.k,1);
  assert.deepEqual(publicRace(room,'a',119000).opponent.state,Array.from(new Cube(3).applyMoves(raceScramble(room.seed,1,room.mode)).state));
});
test('one face requires correctly placed corners/edges and follows rotated centers',()=>{
  const uniformButMisplaced=new Cube(3).applyMoves('U D').state;
  assert.equal(new Set(uniformButMisplaced.slice(0,9)).size,1);
  assert.equal(faceSolved(uniformButMisplaced,0),false);assert.equal(oneFaceSolved(uniformButMisplaced),false);
  for(const [move,opposite] of [['U',3],['R',4],['F',5],['D',0],['L',1],['B',2]]){
    const state=new Cube(3).applyMove(move).state;assert.equal(faceSolved(state,opposite),true);
    assert.equal(oneFaceSolved(new Cube(3).applyMoves([move,'x','y','z']).state),true);
  }
  assert.throws(()=>oneFaceSolved(new Cube(2).state));
});
test('one-face scramble, first completion, replay scoring and 180s cutoff',()=>{
  const room=fixture();room.mode='oneFace';room.duration_ms=180000;
  for(let k=0;k<20;k++)assert.equal(oneFaceSolved(new Cube(3).applyMoves(raceScramble(room.seed,k,room.mode)).state),false);
  const original=solved(room),cube=new Cube(3).applyMoves(raceScramble(room.seed,0,room.mode)),events=[];
  for(const e of original.events){events.push(e);cube.applyMove(e.m);if(oneFaceSolved(cube.state))break;}
  assert.equal(cube.isSolved(),false);assert.ok(events.length<original.events.length);
  const run=verifyRaceCube(room,room.players[0],{...original,events,endT:events.at(-1).t},room.start_ms+19000);
  assert.equal(run.result,'face');room.players[0].runs.push(run);
  const result=publicRace(room,'a',room.start_ms+201000);
  assert.equal(result.durationMs,180000);assert.equal(result.players[0].score.score,1);assert.equal(result.result,'A');
  const last={k:1,preEvents:[],events:[]},next=new Cube(3).applyMoves(raceScramble(room.seed,1,room.mode));
  for(const m of invert(raceScramble(room.seed,1,room.mode),3)){next.applyMove(m);last.events.push({m,t:180000});if(oneFaceSolved(next.state))break;}
  last.endT=180000;assert.equal(verifyRaceCube(room,room.players[0],last,room.start_ms+198000).endT,180000);
  assert.throws(()=>verifyRaceCube(room,room.players[0],last,room.start_ms+201000));
});
