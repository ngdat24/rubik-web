import { buildLivePlan } from './live-plan';
import type { LiveRequest, PlanRow } from './live-route';

const MAX_CACHE = 64;
const planCache = new Map<string, PlanRow[]>();

function cloneRows(rows: PlanRow[]): PlanRow[] {
  return rows.map(row => ({ ...row, moves: row.moves.slice() }));
}

self.onmessage = ({ data }: MessageEvent<{ id: number; request: LiveRequest }>) => {
  try {
    const key = JSON.stringify(data.request);
    let rows = planCache.get(key);
    if (rows) {
      // Refresh LRU recency
      planCache.delete(key);
      planCache.set(key, rows);
    } else {
      rows = buildLivePlan(data.request);
      planCache.set(key, rows);
      if (planCache.size > MAX_CACHE) {
        const oldest = planCache.keys().next().value;
        if (oldest !== undefined) planCache.delete(oldest);
      }
    }
    self.postMessage({ id: data.id, rows: cloneRows(rows) });
  } catch {
    self.postMessage({ id: data.id, rows: null });
  }
};
