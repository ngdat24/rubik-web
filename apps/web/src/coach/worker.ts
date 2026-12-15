import { isTicket, ticketOf } from './protocol';
import type { CoachRequest, ProgressAction } from './protocol';
import { progress } from './progress-db';

type Task = {kind:'solve'; request:CoachRequest} | {kind:'progress'; id:number; action:ProgressAction};

self.onmessage = async ({data}:MessageEvent<Task>)=>{
  if (data?.kind==='progress') {
    self.postMessage({id:data.id,result:await progress(data.action)});
  } else if (data?.kind==='solve' && isTicket(data.request)) {
    try {
      const {solveCross}=await import('./cross-solver');
      self.postMessage(solveCross(data.request));
    } catch {
      self.postMessage({...ticketOf(data.request),status:'unavailable'});
    }
  }
};
