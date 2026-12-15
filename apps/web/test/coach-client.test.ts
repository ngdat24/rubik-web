import {expect,it,vi} from 'vitest';
import {CoachClient} from '../src/coach/client';
import type {CoachRequest} from '../src/coach/protocol';

const request:CoachRequest={sessionId:'s',revision:1,requestId:'q',method:'beginner',
  scrambleMoves:['R'],userMoves:[],intent:'hint',targetCenter:0,frontCenter:2};

function worker() {
  return {postMessage:vi.fn(),terminate:vi.fn(),onmessage:vi.fn(),onerror:vi.fn()};
}
it('lazily starts, cancels stale search and ignores any mismatched ticket field',async()=>{
  const first=worker(),second=worker();
  const spawn=vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
  const client=new CoachClient(spawn);
  expect(spawn).not.toHaveBeenCalled();
  const old=client.solve(request);
  const next={...request,revision:2,requestId:'r'};
  const reply=client.solve(next);
  await expect(old).rejects.toMatchObject({name:'AbortError'});
  expect(first.terminate).toHaveBeenCalledOnce();
  first.onmessage({data:{...next,status:'invalid'}});
  for (const wrong of [{sessionId:'other'},{revision:1},{requestId:'q'}]) {
    second.onmessage({data:{...next,...wrong,status:'invalid'}});
  }
  second.onmessage({data:{...next,status:'goalReached'}});
  expect((await reply).status).toBe('goalReached');
  client.dispose();
});

it('recovers after worker errors and cancellation never interrupts progress',async()=>{
  const one=worker(),storage=worker(),two=worker();
  const spawn=vi.fn().mockReturnValueOnce(one).mockReturnValueOnce(storage).mockReturnValueOnce(two);
  const client=new CoachClient(spawn);
  const failed=client.solve(request);
  one.onerror();
  await expect(failed).rejects.toThrow('unavailable');
  const read=client.progress({action:'read',sessionId:'s'});
  const retry=client.solve({...request,requestId:'retry'});
  client.cancel();
  await expect(retry).rejects.toMatchObject({name:'AbortError'});
  expect(storage.terminate).not.toHaveBeenCalled();
  storage.onmessage({data:{id:storage.postMessage.mock.calls[0]![0].id,result:{status:'missing'}}});
  expect(await read).toEqual({status:'missing'});
  const pending=client.progress({action:'delete',sessionId:'s'});
  storage.onerror();
  expect(await pending).toEqual({status:'unavailable'});
  client.dispose();
});
