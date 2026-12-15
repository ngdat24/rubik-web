import {afterEach,expect,it,vi} from 'vitest';
import {progress} from '../src/coach/progress-db';
import type {ProgressRecord} from '../src/coach/protocol';

const record:ProgressRecord={version:1,sessionId:'s',profileId:'local',lessonId:'cross',revision:5,
  targetCenter:0,frontCenter:2,scrambleMoves:['F','D'],userMoves:[],method:'beginner',assistance:0,completed:[]};
afterEach(()=>vi.unstubAllGlobals());

// Drive request and commit separately so an early acknowledgement is observable.
function database(current?:ProgressRecord) {
  const read={result:current,onsuccess:vi.fn()};
  const store={get:vi.fn(()=>read),put:vi.fn(),delete:vi.fn(),clear:vi.fn()};
  const tx={objectStore:()=>store,oncomplete:vi.fn(),onabort:vi.fn(),error:new DOMException('full','QuotaExceededError')};
  const db={transaction:vi.fn(()=>tx),close:vi.fn()};
  const open={result:db,onsuccess:vi.fn(),onblocked:vi.fn()};
  const openSpy=vi.fn(()=>open);
  vi.stubGlobal('indexedDB',{open:openSpy});
  return {open,openSpy,db,tx,store,read};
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

it('clears all coach sessions only in rubik-coach DB after commit and reports errors accurately',async()=>{
  const {open,openSpy,tx,store}=database(record);
  const received=vi.fn();
  const clearing=progress({action:'clear'}).then(received);
  open.onsuccess();
  expect(openSpy).toHaveBeenCalledWith('rubik-coach',1);
  expect(store.clear).toHaveBeenCalledTimes(1);
  await Promise.resolve();
  expect(received).not.toHaveBeenCalled();
  tx.oncomplete();
  await clearing;
  expect(received).toHaveBeenCalledWith({status:'deleted'});

  const failed=progress({action:'clear'});
  open.onsuccess();
  tx.onabort();
  expect(await failed).toEqual({status:'quota'});
});

it('persists bumped assistance level when revision increments while preserving stale guard',async()=>{
  const initial:ProgressRecord={...record,revision:0,assistance:0};
  const {open,tx,store,read}=database(initial);
  const staleSameRev=progress({action:'save',record:{...initial,assistance:1}});
  open.onsuccess();read.onsuccess();tx.oncomplete();
  expect(await staleSameRev).toEqual({status:'stale',record:initial});
  expect(store.put).not.toHaveBeenCalled();

  const bumped:ProgressRecord={...initial,revision:1,assistance:1};
  const saved=progress({action:'save',record:bumped});
  open.onsuccess();read.onsuccess();tx.oncomplete();
  expect(store.put).toHaveBeenCalledWith(bumped);
  expect(await saved).toEqual({status:'saved',record:bumped});
});
