import { buildLiveAlternatives } from './live-alternatives';
import { buildLivePlan } from './live-plan';
import type { LiveRequest, PlanRow } from './live-route';

const MAX_CACHE = 64;
const planCache = new Map<string, PlanRow[]>();
const altCache = new Map<string, PlanRow[][]>();

function cloneRows(rows: PlanRow[]): PlanRow[] {
  return rows.map(row => ({ ...row, moves: row.moves.slice() }));
}

type WorkerInbound =
  | { id: number; kind?: 'plan'; request: LiveRequest }
  | { id: number; kind: 'alternatives'; request: LiveRequest; currentRows: PlanRow[] };

self.onmessage = ({ data }: MessageEvent<WorkerInbound>) => {
  if (data.kind === 'alternatives') {
    try {
      const displayedSeq = data.currentRows.flatMap(r => r.moves).join(' ');
      const key = `${JSON.stringify(data.request)}|${displayedSeq}`;
      let alternatives = altCache.get(key);
      if (alternatives) {
        altCache.delete(key);
        altCache.set(key, alternatives);
      } else {
        alternatives = buildLiveAlternatives(data.request, data.currentRows);
        altCache.set(key, alternatives);
        if (altCache.size > MAX_CACHE) {
          const oldest = altCache.keys().next().value;
          if (oldest !== undefined) altCache.delete(oldest);
        }
      }
      self.postMessage({
        id: data.id,
        kind: 'alternatives',
        alternatives: alternatives.map(cloneRows),
      });
    } catch {
      self.postMessage({ id: data.id, kind: 'alternatives', alternatives: null });
    }
    return;
  }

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
    self.postMessage({ id: data.id, kind: 'plan', rows: cloneRows(rows) });
  } catch {
    self.postMessage({ id: data.id, kind: 'plan', rows: null });
  }
};
