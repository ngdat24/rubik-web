import { isCoachReply, isCoachRequest, isF2LReply, isF2LRequest, isOLLReply, isOLLRequest,
  isPLLReply, isPLLRequest, isTicket, sameTicket, ticketOf } from './protocol';
import type { CoachReply, CoachRequest, F2LReply, F2LRequest, OLLReply, OLLRequest,
  PLLReply, PLLRequest, ProgressAction, ProgressResult } from './protocol';

type SolveRequest = CoachRequest | F2LRequest | OLLRequest | PLLRequest;
type SolveReply = CoachReply | F2LReply | OLLReply | PLLReply;

function createWorker() {
  return new Worker(new URL('./worker.ts', import.meta.url), {type:'module'});
}

// Hard cancellation interrupts synchronous search. A separate lazy instance keeps
// in-flight IndexedDB commits alive when the next turn supersedes a hint.
export class CoachClient {
  private solver:Worker | undefined;
  private storage:Worker | undefined;
  private rejectSolve:((reason:Error)=>void) | undefined;
  private nextId=0;
  private pending=new Map<number,(result:ProgressResult)=>void>();

  constructor(private readonly spawn:()=>Worker=createWorker) {}

  cancel() {
    if (!this.rejectSolve) return;
    this.solver?.terminate();
    this.solver=undefined;
    this.rejectSolve(new DOMException('Superseded coach request','AbortError'));
    this.rejectSolve=undefined;
  }

  solve(request:PLLRequest):Promise<PLLReply>;
  solve(request:OLLRequest):Promise<OLLReply>;
  solve(request:F2LRequest):Promise<F2LReply>;
  solve(request:CoachRequest):Promise<CoachReply>;
  solve(request:SolveRequest):Promise<SolveReply> {
    this.cancel();
    const pair = isF2LRequest(request);
    const accepts: ((value:unknown) => value is SolveReply) | undefined =
      pair ? isF2LReply : isOLLRequest(request) ? isOLLReply : isPLLRequest(request) ? isPLLReply
        : isCoachRequest(request) ? isCoachReply : undefined;
    if (!accepts) return Promise.reject(new TypeError('Invalid coach request'));
    const ticket=ticketOf(request);
    return new Promise((resolve,reject)=>{
      const worker=this.solver ??= this.spawn();
      this.rejectSolve=reject;
      worker.onmessage=({data}:MessageEvent<unknown>)=>{
        if (worker!==this.solver || !isTicket(data) || !sameTicket(ticket,data)) return;
        if (!accepts(data)) return failed();
        if (pair && data.status === 'ready' && request.preferredGoal &&
            (!('goal' in data.step) || data.step.goal !== request.preferredGoal)) return failed();
        this.rejectSolve=undefined;
        worker.onmessage=null;
        resolve(data);
      };
      const failed=()=>{
        if (worker!==this.solver) return;
        worker.terminate();
        this.solver=undefined;
        this.rejectSolve=undefined;
        reject(new Error('Coach worker unavailable'));
      };
      worker.onerror=worker.onmessageerror=failed;
      try { worker.postMessage({kind:'solve',request}); } catch { failed(); }
    });
  }

  progress(action:ProgressAction):Promise<ProgressResult> {
    return new Promise(resolve=>{
      try {
        const worker=this.storage ??= this.spawn();
        const id=++this.nextId;
        this.pending.set(id,resolve);
        worker.onmessage=({data}:MessageEvent<{id:number;result:ProgressResult}>)=>{
          if (worker!==this.storage) return;
          this.pending.get(data.id)?.(data.result);
          this.pending.delete(data.id);
        };
        worker.onerror=worker.onmessageerror=()=>{
          if (worker===this.storage) this.stopStorage();
        };
        worker.postMessage({kind:'progress',id,action});
      } catch {
        this.stopStorage();
        resolve({status:'unavailable'});
      }
    });
  }

  private stopStorage() {
    this.storage?.terminate();
    this.storage=undefined;
    for (const resolve of this.pending.values()) resolve({status:'unavailable'});
    this.pending.clear();
  }

  dispose() {
    this.cancel();
    this.solver?.terminate();
    this.solver=undefined;
    this.stopStorage();
  }
}
