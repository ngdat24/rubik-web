import {Cube,stickerGeometry,NORMALS,isSolved,f2lSolvedAny} from '../packages/engine/dist/index.js';
import {WCA_SCRAMBLE_GEN_VERSION,wcaScrambleCandidate} from './wca-scramble.mjs';

export const RACE_DURATION_MS=180000;
const faceLayers=Array.from({length:6},(_,face)=>Array.from({length:54},(_,i)=>i).filter(i=>{
  const p=stickerGeometry(i,3).cubie;
  return NORMALS[face].reduce((sum,n,axis)=>sum+n*p[axis],0)===2;
}));
/** Includes side stickers of each edge/corner, relative to current centers. */
export function faceSolved(state,face){
  if(state.length!==54||!Number.isInteger(face)||face<0||face>5)throw new RangeError('One face requires 3x3 and a valid face');
  return faceLayers[face].every(i=>state[i]===state[Math.floor(i/9)*9+4]);
}
export function oneFaceSolved(state){return [0,1,2,3,4,5].some(face=>faceSolved(state,face));}
export function raceComplete(state,mode){
  if(mode==='oneFace')return oneFaceSolved(state);
  if(mode==='fullSolve')return isSolved(state,3);
  if(mode==='twoByTwo')return isSolved(state,2);
  if(mode==='f2lRush')return f2lSolvedAny(state);
  throw new Error('Unsupported race mode');
}
// Polling and replay request the same few puzzles repeatedly within a match.
const recentScrambles=new Map();
const maxRecentScrambles=128;
export function raceScramble(seed,k,mode){
  const key=JSON.stringify([seed,k,mode]);
  let moves=recentScrambles.get(key);
  if(!moves){
    moves=generateRaceScramble(seed,k,mode);
    if(recentScrambles.size>=maxRecentScrambles)recentScrambles.delete(recentScrambles.keys().next().value);
    recentScrambles.set(key,moves);
  }
  return moves.slice();
}
function generateRaceScramble(seed,k,mode){
  if(mode==='twoByTwo')return wcaScrambleCandidate(seed,2,k,WCA_SCRAMBLE_GEN_VERSION,0);
  if(mode==='fullSolve')return wcaScrambleCandidate(seed,3,k,WCA_SCRAMBLE_GEN_VERSION,0);
  for(let j=0;j<1000;j++){
    const moves=wcaScrambleCandidate(seed,3,k,WCA_SCRAMBLE_GEN_VERSION,j);
    const state=new Cube(3).applyMoves(moves).state;
    if(isSolved(state,3)||f2lSolvedAny(state))continue;
    if(mode==='oneFace'&&oneFaceSolved(state))continue;
    return moves;
  }
  throw new Error(`Could not generate valid ${mode} race scramble`);
}
