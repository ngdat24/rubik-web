import { buildLiveAlternatives } from './live-alternatives';
import { buildLivePlanWithAlts } from './live-plan';
import type { LiveRequest, PlanRow } from './live-route';

const MAX_CACHE = 64;
const planCache = new Map<string, { rows: PlanRow[]; pool: PlanRow[][] }>();
const altCache = new Map<string, PlanRow[][]>();

function cloneRows(rows: PlanRow[]): PlanRow[] {
  return rows.map(row => ({ ...row, moves: row.moves.slice() }));
}

type WorkerInbound =
  | { id: number; kind?: 'plan' | 'refine'; request: LiveRequest }
  | { id: number; kind: 'alternatives'; request: LiveRequest; currentRows: PlanRow[] };

self.onmessage = ({ data }: MessageEvent<WorkerInbound>) => {
  if (data.kind === 'alternatives') {
    try {
      const reqKey = JSON.stringify(data.request);
      const displayedSeq = data.currentRows.flatMap(r => r.moves).join(' ');
      const key = `${reqKey}|${displayedSeq}`;
      let alternatives = altCache.get(key);
      if (alternatives) {
        altCache.delete(key);
        altCache.set(key, alternatives);
      } else {
        const pooled = planCache.get(reqKey)?.pool;
        alternatives = buildLiveAlternatives(data.request, data.currentRows, 3, pooled);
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

  const replyKind = data.kind === 'refine' ? 'refine' : 'plan';
  try {
    const key = JSON.stringify(data.request);
    let entry = planCache.get(key);
    if (entry) {
      // Refresh LRU recency
      planCache.delete(key);
      planCache.set(key, entry);
    } else {
      const built = buildLivePlanWithAlts(data.request);
      entry = { rows: built.best, pool: built.pool };
      planCache.set(key, entry);
      if (planCache.size > MAX_CACHE) {
        const oldest = planCache.keys().next().value;
        if (oldest !== undefined) planCache.delete(oldest);
      }
    }
    self.postMessage({
      id: data.id,
      kind: replyKind,
      rows: cloneRows(entry.rows),
      pool: entry.pool.map(cloneRows),
    });
  } catch {
    self.postMessage({ id: data.id, kind: replyKind, rows: null });
  }
};
