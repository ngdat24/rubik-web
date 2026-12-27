import { Cube, FACE_NAMES } from '@rubik/engine';
import { OLL_ALGORITHMS, recognizeOLL, topTurn } from './oll';
import { isOLLRequest, ticketOf } from './protocol';
import type { OLLReply, OLLRequest, OLLStep } from './protocol';

/** At most four setup turns. Replay each suggested algorithm in the actual center frame. */
export function solveOLL(request:OLLRequest):OLLReply {
  const ticket = {...ticketOf(request),stage:'oll' as const};
  if (!isOLLRequest(request)) return {...ticket,status:'invalid'};
  const cube = new Cube(3).applyMoves([...request.scrambleMoves,...request.userMoves]);
  return planOLL(cube, request);
}

export function planOLL(cube:Cube, request:Omit<OLLRequest, 'scrambleMoves' | 'userMoves'>):OLLReply {
  const ticket = {...ticketOf(request),stage:'oll' as const};
  const inspect = (c:Cube)=>recognizeOLL(c.state,request.targetCenter,request.frontCenter);
  const {phase,caseId,topFace,sides,equivalentAufs,focus,target} = inspect(cube);
  if (cube.isSolved()) return {...ticket,status:'solved'};
  if (phase==='done') return {...ticket,status:'goalReached'};
  if (!caseId || phase==='blocked') return {...ticket,status:'unsupported'};

  const [front,right,back,left] = sides;
  const frame = [topFace,right!,front!,(topFace+3)%6,left!,back!];
  const algorithm = OLL_ALGORITHMS[caseId].split(' ').map(move=>
    FACE_NAMES[frame[FACE_NAMES.indexOf(move[0]!)]!]! + move.slice(1));
  const verified:OLLStep[] = [];
  for (const auf of equivalentAufs) {
    const moves = [...topTurn(FACE_NAMES[topFace]!,auf),...algorithm];
    const result = cube.clone().applyMoves(moves);
    const after = inspect(result);
    if (!after.f2lSolved || after.edgeOrientedCount!==4 || (phase==='corners' && !after.ollSolved)) continue;
    verified.push({phase,caseId,auf,equivalentAufs,focus,target,moves,after:result.toString()});
    if (request.intent!=='alternative' || verified.length===2) break;
  }
  const [step,alternative] = verified;
  if (!step) return {...ticket,status:'unsupported'};
  return {...ticket,status:'ready',step,...(alternative ? {alternative} : {})};
}
