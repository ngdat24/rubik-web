import { compileMove, Cube, FACE_NAMES, invert } from '@rubik/engine';
import { topTurn } from './oll';
import { PLL_ALGORITHMS, recognizePLL } from './pll';
import { isPLLRequest, ticketOf } from './protocol';
import type { PLLReply, PLLRequest, PLLStep } from './protocol';

function mapTurn(move:string,frame:number[]) {
  const suffix = move.slice(1);
  if (move[0]!=='M') return FACE_NAMES[frame[FACE_NAMES.indexOf(move[0]!)]!]! + suffix;
  // M turns like L. In the engine the positive slice references are L, D and F.
  const left = FACE_NAMES[frame[4]!]!;
  const slice = 'LR'.includes(left) ? 'M' : 'DU'.includes(left) ? 'E' : 'S';
  return 'LDF'.includes(left) ? slice+suffix : invert([slice+suffix])[0]!;
}

/** Return only the next verified phase. Final alignment is its own one-move prompt. */
export function solvePLL(request:PLLRequest):PLLReply {
  const ticket = {...ticketOf(request),stage:'pll' as const};
  if (!isPLLRequest(request)) return {...ticket,status:'invalid'};
  const cube = new Cube().applyMoves([...request.scrambleMoves,...request.userMoves]);
  return planPLL(cube, request);
}

export function planPLL(cube:Cube, request:Omit<PLLRequest, 'scrambleMoves' | 'userMoves'>):PLLReply {
  const ticket = {...ticketOf(request),stage:'pll' as const};
  const inspect = (c:Cube)=>recognizePLL(c.state,request.targetCenter,request.frontCenter);
  const rec = inspect(cube);
  if (cube.isSolved()) return {...ticket,status:'solved'};
  if (!rec.caseId) return {...ticket,status:'unsupported'};
  const {phase,caseId,topFace,sides,equivalentAufs,focus} = rec;
  const [front,right,back,left] = sides;
  const frame = [topFace,right!,front!,(topFace+3)%6,left!,back!];
  const algorithm = caseId==='auf_only' ? [] : PLL_ALGORITHMS[caseId].split(' ').map(m=>mapTurn(m,frame));
  const verified:PLLStep[] = [];
  for (const auf of equivalentAufs) {
    const moves = [...topTurn(FACE_NAMES[topFace]!,auf),...algorithm];
    const result = cube.clone().applyMoves(moves);
    const after = inspect(result);
    if (!after.ollSolved || after.headlightCount!==4) continue;
    if (phase==='edges' && after.barCount!==4) continue;
    if (phase==='auf' && !result.isSolved()) continue;
    let target = focus.slice();
    for (const move of moves) {
      const permutation = compileMove(move,3);
      target = target.map(i=>permutation[i]!);
    }
    verified.push({phase,caseId,auf,equivalentAufs:[...equivalentAufs],focus,target,moves,after:result.toString()});
    if (request.intent!=='alternative' || verified.length===2) break;
  }
  const [step,alternative] = verified;
  if (!step) return {...ticket,status:'unsupported'};
  return {...ticket,status:'ready',step,...(alternative ? {alternative} : {})};
}
