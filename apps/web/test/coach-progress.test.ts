import {afterEach,expect,it,vi} from 'vitest';
import {progress} from '../src/coach/progress-db';
import type {ProgressRecord} from '../src/coach/protocol';

const record:ProgressRecord={version:1,sessionId:'s',profileId:'local',lessonId:'cross',revision:5,
  targetCenter:0,frontCenter:2,scrambleMoves:['F','D'],userMoves:[],method:'beginner',assistance:0,completed:[]};
afterEach(()=>vi.unstubAllGlobals());

// Drive request and commit separately so an early acknowledgement is observable.
function database(current?:ProgressRecord) {
  const read={result:current,onsuccess:vi.fn()};
  const store={get:vi.fn(()=>read),put:vi.fn(),delete:vi.fn()};
  const tx={objectStore:()=>store,oncomplete:vi.fn(),onabort:vi.fn(),error:new DOMException('full','QuotaExceededError')};
  const db={transaction:vi.fn(()=>tx),close:vi.fn()};
  const open={result:db,onsuccess:vi.fn(),onblocked:vi.fn()};
  vi.stubGlobal('indexedDB',{open:()=>open});
  return {open,db,tx,store,read};
}
it('acknowledges a new session only after transaction completion',async()=>{
  const {open,db,tx,store,read}=database();
  const received=vi.fn();
  const result=progress({action:'save',record}).then(received);
  open.onsuccess();
  read.onsuccess();
  expect(db.transaction).toHaveBeenCalledWith('sessions','readwrite');
  expect(store.put).toHaveBeenCalledWith(record);
  await Promise.resolve();
  expect(received).not.toHaveBeenCalled();
  tx.oncomplete();
  await result;
  expect(received).toHaveBeenCalledWith({status:'saved',record});
});
it.each([4,5])('prevents revision %i overwriting the latest record',async revision=>{
  const {open,tx,store,read}=database(record);
  const result=progress({action:'save',record:{...record,revision}});
  open.onsuccess();read.onsuccess();tx.oncomplete();
  expect(store.put).not.toHaveBeenCalled();
  expect(await result).toEqual({status:'stale',record});
});
it('reads and deletes only the requested session',async()=>{
  const {open,tx,store,read}=database(record);
  const found=progress({action:'read',sessionId:'s'});
  open.onsuccess();read.onsuccess();tx.oncomplete();
  expect(await found).toEqual({status:'found',record});
  const removed=progress({action:'delete',sessionId:'s'});
  open.onsuccess();tx.oncomplete();
  expect(store.delete).toHaveBeenCalledWith('s');
  expect(await removed).toEqual({status:'deleted'});
});
it('reports blocked, quota and invalid data without acknowledging a save',async()=>{
  const {open,tx,db,read}=database();
  const blocked=progress({action:'save',record});
  open.onblocked();open.onsuccess();
  expect(await blocked).toEqual({status:'blocked'});
  expect(db.transaction).not.toHaveBeenCalled();
  const quota=progress({action:'save',record});
  open.onsuccess();read.onsuccess();tx.onabort();
  expect(await quota).toEqual({status:'quota'});
  expect(await progress({action:'save',record:{...record,userMoves:['bad']}})).toEqual({status:'invalid'});
});
