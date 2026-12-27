import { buildLivePlan } from './live-plan';
import type { LiveRequest } from './live-route';

self.onmessage = ({data}:MessageEvent<{id:number; request:LiveRequest}>) => {
  try {
    const rows = buildLivePlan(data.request);
    self.postMessage({id:data.id, rows});
  } catch {
    self.postMessage({id:data.id, rows:null});
  }
};
