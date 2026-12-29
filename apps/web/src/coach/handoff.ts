import { newId } from '../id.js';
import { Cube, parseMove } from '@rubik/engine';
import { viewMove } from '@rubik/renderer';
import { isProgressRecord, validId } from './protocol';
import type { ProgressRecord } from './protocol';

// A real scramble can have the same moves as an old starter. Tag new
// sessions so only pre-migration records need the move-based heuristic.
const LIVE_SESSION_PREFIX = 'live:';
export function newCoachSessionId(): string {
  return LIVE_SESSION_PREFIX + newId();
}

export function isLiveSession(id: string): boolean {
  return id.startsWith(LIVE_SESSION_PREFIX);
}

export const HANDOFF_KEY = 'rubik.coach.handoff.v1';
export const ACTIVE_SESSION_KEY = 'rubik.coach.active.v1';
export const TAB_BACKUP_KEY = 'rubik.coach.backup.v1';
const LEGACY_BACKUP_KEY = 'rubik.coach.backup.legacy.v1';

/** Rotate the entire replay into the white-down frame, including slice moves.
 * Keep an explicitly reoriented position and never exceed the v1 replay limit. */
export function cfopMoves(scramble: string[], moves: string[]): string[] {
  if (scramble.length + moves.length >= 2000) return moves.slice();
  const cube = new Cube(3).applyMoves([...scramble, ...moves]);
  if (cube.state[4] !== 0) return moves.slice();
  const flipped = { U: 'D', D: 'U', F: 'F', B: 'B', L: 'R', R: 'L' } as const;
  return ['z2', ...moves.map(move => viewMove(move, flipped))];
}

export interface CoachHandoff {
  version: 1;
  sessionId: string;
  scrambleMoves: string[];
  userMoves: string[];
}

function getStorage(storage?: Storage): Storage | undefined {
  if (storage) return storage;
  try { return sessionStorage; } catch { return undefined; }
}

function validMoveList(list: unknown): list is string[] {
  if (!Array.isArray(list)) return false;
  try {
    for (const move of list) {
      if (typeof move !== 'string' || move.length > 16) return false;
      parseMove(move, 3);
    }
    return true;
  } catch {
    return false;
  }
}

export function isCoachHandoff(value: unknown): value is CoachHandoff {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const h = value as Record<string, unknown>;
  const keys = Object.keys(h);
  if (keys.some(k => !['version', 'sessionId', 'scrambleMoves', 'userMoves'].includes(k))) return false;
  return h.version === 1 && validId(h.sessionId) && validMoveList(h.scrambleMoves) && validMoveList(h.userMoves)
    && (h.scrambleMoves.length + h.userMoves.length <= 2000);
}

export function writeHandoff(handoff: CoachHandoff, storage?: Storage): boolean {
  if (!isCoachHandoff(handoff)) return false;
  const store = getStorage(storage);
  if (!store) return false;
  try {
    store.setItem(HANDOFF_KEY, JSON.stringify(handoff));
    return true;
  } catch {
    return false;
  }
}

export function readHandoff(storage?: Storage): CoachHandoff | undefined {
  const store = getStorage(storage);
  if (!store) return undefined;
  try {
    const raw = store.getItem(HANDOFF_KEY);
    if (!raw) return undefined;
    const parsed: unknown = JSON.parse(raw);
    return isCoachHandoff(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Only clear the handoff payload after IndexedDB confirms commit for the same
 * session and no newer unsaved revision exists, preventing F5 data loss.
 */
export function clearHandoffIfCommitted(
  sessionId: string,
  confirmedRevision: number,
  latestRevision: number,
  storage?: Storage,
): boolean {
  if (confirmedRevision < latestRevision) return false;
  const current = readHandoff(storage);
  if (!current || current.sessionId !== sessionId) return false;
  const store = getStorage(storage);
  if (!store) return false;
  try {
    store.removeItem(HANDOFF_KEY);
    return true;
  } catch {
    return false;
  }
}

export function saveActiveSessionId(sessionId: string, storage?: Storage): boolean {
  if (!validId(sessionId)) return false;
  const store = getStorage(storage);
  if (!store) return false;
  try {
    store.setItem(ACTIVE_SESSION_KEY, sessionId);
    return true;
  } catch {
    return false;
  }
}

export function readActiveSessionId(storage?: Storage): string | undefined {
  const store = getStorage(storage);
  if (!store) return undefined;
  try {
    const id = store.getItem(ACTIVE_SESSION_KEY);
    return validId(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

export function saveTabBackup(record: ProgressRecord, storage?: Storage): boolean {
  if (!isProgressRecord(record)) return false;
  const store = getStorage(storage);
  if (!store) return false;
  try {
    if (record.method === 'cfop') {
      const previous = readTabBackup(store);
      if (previous?.method === 'beginner') {
        store.setItem(LEGACY_BACKUP_KEY, JSON.stringify(previous));
      }
    }
    store.setItem(TAB_BACKUP_KEY, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function readTabBackup(storage?: Storage): ProgressRecord | undefined {
  const store = getStorage(storage);
  if (!store) return undefined;
  try {
    const raw = store.getItem(TAB_BACKUP_KEY);
    if (!raw) return undefined;
    const parsed: unknown = JSON.parse(raw);
    return isProgressRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function clearTabProgress(storage?: Storage): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.removeItem(HANDOFF_KEY);
    store.removeItem(ACTIVE_SESSION_KEY);
    store.removeItem(TAB_BACKUP_KEY);
    store.removeItem(LEGACY_BACKUP_KEY);
  } catch { /* Best-effort cleanup. */ }
}
