import { isProgressRecord, validId } from './protocol';
import type { ProgressAction, ProgressResult } from './protocol';

const storeName='sessions';
function failure(error:unknown):ProgressResult {
  const name=(error as DOMException | null)?.name;
  return {status:name==='QuotaExceededError' ? 'quota' : name==='SecurityError' ? 'blocked' : 'unavailable'};
}

export function progress(action:ProgressAction):Promise<ProgressResult> {
  if (!action || !['save','read','delete','clear'].includes(action.action)) return Promise.resolve({status:'invalid'});
  if (action.action==='save' && !isProgressRecord(action.record)) return Promise.resolve({status:'invalid'});
  const id=action.action==='clear' ? '' : action.action==='save' ? action.record.sessionId : action.sessionId;
  if (action.action!=='clear' && !validId(id)) return Promise.resolve({status:'invalid'});

  return new Promise(resolve=>{
    let blocked=false;
    try {
      const open=indexedDB.open('rubik-coach',1);
      open.onupgradeneeded=()=>open.result.createObjectStore(storeName,{keyPath:'sessionId'});
      open.onblocked=()=>{
        blocked=true;
        resolve({status:'blocked'});
      };
      open.onerror=()=>resolve(failure(open.error));
      open.onsuccess=()=>{
        const db=open.result;
        if (blocked) { db.close(); return; }
        db.onversionchange=()=>db.close();
        try {
          const tx=db.transaction(storeName,action.action==='read'?'readonly':'readwrite');
          const store=tx.objectStore(storeName);
          let result:ProgressResult={status:'missing'};
          // Requests can succeed before the transaction fails (e.g. quota on commit).
          tx.oncomplete=()=>resolve(result);
          tx.onabort=()=>resolve(failure(tx.error));
          if (action.action==='clear') {
            store.clear();
            result={status:'deleted'};
            return;
          }
          if (action.action==='delete') {
            store.delete(id);
            result={status:'deleted'};
            return;
          }
          const read=store.get(id);
          read.onsuccess=()=>{
            const current:unknown=read.result;
            if (current!==undefined && (!isProgressRecord(current) || current.sessionId!==id)) {
              result={status:'invalid'};
              return;
            }
            if (action.action!=='save') {
              if (current) result={status:'found',record:current};
              return;
            }
            if (current && current.revision>=action.record.revision) {
              result={status:'stale',record:current};
              return;
            }
            store.put(action.record);
            result={status:'saved',record:action.record};
          };
        } catch (error) {
          resolve(failure(error));
        } finally {
          // close() waits for this transaction to finish.
          db.close();
        }
      };
    } catch (error) {
      resolve(failure(error));
    }
  });
}
