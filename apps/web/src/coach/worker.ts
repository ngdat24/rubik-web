import { isTicket, ticketOf } from './protocol';
import type { CoachRequest, F2LRequest, OLLRequest, PLLRequest, ProgressAction } from './protocol';
import { progress } from './progress-db';

type Task = {kind:'solve'; request:CoachRequest | F2LRequest | OLLRequest | PLLRequest} | {kind:'progress'; id:number; action:ProgressAction};

self.onmessage = async ({data}:MessageEvent<Task>)=>{
  if (data?.kind==='progress') {
    self.postMessage({id:data.id,result:await progress(data.action)});
  } else if (data?.kind==='solve' && isTicket(data.request)) {
    const {request} = data;
    try {
      if (request.stage === 'pll') {
        const {solvePLL}=await import('./pll-solver');
        self.postMessage(solvePLL(request));
      } else if (request.stage === 'oll') {
        const {solveOLL}=await import('./oll-solver');
        self.postMessage(solveOLL(request));
      } else if (request.stage === 'f2l') {
        const {solveF2L}=await import('./f2l-solver');
        self.postMessage(solveF2L(request));
      } else {
        const {solveCross}=await import('./cross-solver');
        self.postMessage(solveCross(request));
      }
    } catch {
      self.postMessage({...ticketOf(request), ...('stage' in request ? {stage:request.stage} : {}), status:'unavailable'});
    }
  }
};
