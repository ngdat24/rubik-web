import { Cube, simplify } from '@rubik/engine';
import { LL_CASES, LL_GROUPS } from './ll-cases';
import { lastLayerName } from './case-names';
import { recognizeF2L } from './f2l-recognition';
import type { CFOPStep } from './cfop-run';
import { f2lCaseLabel, ollCaseName, pllCaseName, slotIdToName } from './copy';
import type { CoachLang } from './copy';
import type { OLLCase, PLLCase } from './protocol';
import {
  advanceKnownRoutes,
  cheaperRoute,
  followRoute,
  isPureRotationDetour,
  joinFullRunTurns,
  madeRealProgress,
  matchesCFOPProfile,
  moveCount,
  pickBestRefinedRoute,
  pickMatchedKnownRoute,
  pickShorterChoice,
  resolveRequestCFOPProfile,
  shouldJoinFullRunTurns,
} from './live-route';
import type { KnownRoute, LiveRequest, PlanRow, ShorterChoice } from './live-route';
import { formatViewMove, viewFacesKey } from './view-notation';
import type { ViewFaces } from './view-notation';

interface Anchor {
  state: string;
  rows: PlanRow[];
  movesSince: string[];
  scope: string;
}

function scopeKey(request: LiveRequest) {
  return JSON.stringify([
    request.goal,
    request.fourPairs,
    request.full,
    request.full ? resolveRequestCFOPProfile(request) : '',
    request.trainer,
    request.explicitSlot ? (request.slot ?? '') : '',
    request.slot ?? '',
  ]);
}

function goalKey(request: LiveRequest) {
  return JSON.stringify([
    request.goal,
    request.fourPairs,
    request.full,
    request.full ? resolveRequestCFOPProfile(request) : '',
    request.trainer,
  ]);
}

function cloneRows(rows: readonly PlanRow[]): PlanRow[] {
  return rows.map(row => ({ ...row, moves: row.moves.slice() }));
}

function cloneAnchors(anchors: readonly Anchor[]): Anchor[] {
  return anchors.map(a => ({state: a.state, rows: a.rows, movesSince: a.movesSince.slice(), scope: a.scope}));
}

function cloneKnownRoutes(routes: readonly KnownRoute[]): KnownRoute[] {
  return routes.map(r => ({
    rows: cloneRows(r.rows),
    played: r.played.slice(),
    ...(r.fromAltRing ? { fromAltRing: true } : {}),
    ...(r.isOriginal ? { isOriginal: true } : {}),
  }));
}

export type AltNotice = 'none' | 'mid_sequence' | 'failed';

type WorkerJob =
  | { id: number; kind: 'plan' | 'refine'; request: LiveRequest; apply: (rows: PlanRow[] | null, pool?: PlanRow[][]) => void }
  | { id: number; kind: 'alternatives'; request: LiveRequest; currentRows: PlanRow[]; apply: (alts: PlanRow[][] | null) => void };

type WorkerOutbound = {
  id: number;
  kind?: 'plan' | 'refine' | 'alternatives';
  rows?: PlanRow[] | null;
  pool?: PlanRow[][] | null;
  alternatives?: PlanRow[][] | null;
};

function label(row:PlanRow, lang:CoachLang, trainer:boolean) {
  const crossName = row.xxCross ? 'XX-Cross' : row.xCross ? 'X-Cross' : 'Cross';
  const parts = [row.stage === 'cross' ? crossName : row.stage.toUpperCase()];
  if (row.f2lCase) parts[0] += ' ' + row.f2lCase;
  if (row.slotCode) parts.push(row.slotCode);
  if (row.goal) parts.push(slotIdToName(row.goal,lang));
  if (row.llCaseId) {
    const vi = lang === 'vi';
    if (row.stage === 'oll' && row.technique === 'zbll') {
      parts[0] = row.llCaseId.startsWith('ZBLL') ? row.llCaseId : `ZBLL · ${lastLayerName(row.llCaseId)}`;
    } else {
      const name = lastLayerName(row.llCaseId);
      parts[0] = row.stage === 'pll' && !trainer ? 'PLL · ' + name : name;
      const item = LL_CASES.find(c => c.id === row.llCaseId);
      if (item) parts.push(LL_GROUPS[item.group][lang === 'vi' ? 0 : 1]);
      if (row.oneLook) parts.push(row.stage === 'oll' ? '1LLL' : (vi ? 'PLL một lượt' : '1-look PLL'));
      else if (!trainer && row.stage === 'oll' && row.technique === 'oll1') {
        parts.push(vi ? 'OLL một lượt' : '1-look OLL');
      } else if (!trainer && row.pattern) {
        const edges = row.pattern.startsWith('edge_');
        if (row.stage === 'oll') {
          parts.push(edges ? (vi ? 'Tạo dấu cộng' : 'Make the cross') : (vi ? 'Lật góc' : 'Orient corners'));
        } else if (row.stage === 'pll') {
          parts.push(edges ? (vi ? 'Đổi vị trí cạnh' : 'Permute edges') : (vi ? 'Đổi vị trí góc' : 'Permute corners'));
        }
      }
    }
  } else if (row.pattern && !row.f2lCase && row.stage !== 'auf') {
    if (row.stage === 'f2l') parts.push(f2lCaseLabel(row.pattern,lang));
    else if (trainer) parts[0] = lastLayerName(row.pattern);
    else if (row.stage === 'oll') parts.push(ollCaseName(row.pattern as OLLCase,lang));
    else if (row.stage === 'pll') parts.push(pllCaseName(row.pattern as PLLCase,lang));
  }
  if (row.stage === 'f2l' && row.technique) {
    const tag = row.technique === 'keyhole' ? 'Keyhole'
      : row.technique === 'pseudo' ? 'Pseudoslot'
      : row.technique === 'multislot' ? 'Multislot'
      : row.technique === 'sledge' ? 'Sledgehammer'
      : row.technique === 'eo' ? (lang === 'vi' ? 'Hướng cạnh (EO)' : 'Edge Control')
      : row.technique === 'wv' ? 'WV · OLL Skip'
      : row.technique === 'ollSkip' ? 'OLL Skip'
      : undefined;
    if (tag) parts.push(tag);
  }
  if (row.recovery) parts.unshift(lang === 'vi' ? 'Khôi phục' : 'Recover');
  return parts.join(' · ');
}

// The planning worker is independent of hint cancellation and IndexedDB writes.
// Never leave a previous scramble on screen while a new snapshot is pending.
export class LiveGuide {
  rows:PlanRow[] = [];
  // Undo keeps snapshots across rows. Only the active row owns a visible prefix.
  private past: {
    played:string[];
    state:string;
    rows:PlanRow[];
    continued:boolean;
    scope:string;
    goalScope:string;
    anchors:Anchor[];
    completedSlot?:string;
    altRing:PlanRow[][];
    altIndex:number;
    altState:string;
    altScope:string;
    altLoaded:boolean;
    knownRoutes:KnownRoute[];
    knownState:string;
    knownScope:string;
  }[] = [];
  private played:string[] = [];
  private continued = false;
  private anchors:Anchor[] = [];
  private altRing:PlanRow[][] = [];
  private altIndex = 0;
  private altState = '';
  private altScope = '';
  private altLoaded = false;
  private altLoading = false;
  private altNotice: AltNotice | undefined;
  private knownRoutes:KnownRoute[] = [];
  private knownState = '';
  private knownScope = '';
  private shorterChoice:ShorterChoice | undefined;
  private shorterState = '';
  private shorterScope = '';

  get following() { return this.played.length > 0; }

  get lockedStage():CFOPStep | undefined {
    return this.rows.length && (this.played.length > 0 || this.continued) ? this.rows[0]!.stage : undefined;
  }

  get altCount(): number { return this.altRing.length; }
  get altPosition(): number { return this.altIndex; }
  get isAltLoading(): boolean { return this.altLoading; }
  get altExhausted(): boolean { return this.altLoaded && this.altRing.length <= 1; }
  get altStatusNotice(): AltNotice | undefined { return this.altNotice; }
  get shorterOffer(): { saved: number; applied: boolean } | undefined {
    if (
      !this.shorterChoice
      || this.shorterState !== this.state
      || this.shorterScope !== this.scope
      || !this.rows.length
      || this.rows[0]?.recovery
    ) return undefined;
    return { saved: this.shorterChoice.saved, applied: this.shorterChoice.applied };
  }

  get queue():PlanRow[] {
    const first = this.rows[0];
    if (!first || !this.following) return this.rows;
    return [{...first,moves:[...this.played,...first.moves]},...this.rows.slice(1)];
  }

  private worker?:Worker;
  private workerBusy = false;
  private activeJob: WorkerJob | undefined;
  private pendingJob: WorkerJob | undefined;
  private seq = 0;
  private timer = 0;
  private refineTimer = 0;
  private needsRefine = false;
  private key = '';
  private scope = '';
  private goalScope = '';
  private state = '';
  failed = false;
  private painted = '';

  constructor(private onChange:()=>void) {}

  private clearAlternatives() {
    this.altRing = [];
    this.altIndex = 0;
    this.altState = '';
    this.altScope = '';
    this.altLoaded = false;
    this.altLoading = false;
    this.altNotice = undefined;
  }

  private clearKnownRoutes() {
    this.knownRoutes = [];
    this.knownState = '';
    this.knownScope = '';
  }

  /** Discard any pending/active shorter-route offer (e.g. when starting Demo or moving on). */
  clearShorterChoice() {
    this.shorterChoice = undefined;
    this.shorterState = '';
    this.shorterScope = '';
  }

  /**
   * Toggle between the learner's current route and an already-verified shorter route
   * discovered during background refinement, without dispatching any Worker job.
   */
  toggleShorterChoice(): boolean {
    if (
      !this.shorterChoice
      || this.shorterState !== this.state
      || this.shorterScope !== this.scope
      || !this.rows.length
      || this.rows[0]?.recovery
    ) {
      this.clearShorterChoice();
      return false;
    }
    clearTimeout(this.refineTimer);
    this.needsRefine = false;
    if (!this.shorterChoice.applied) {
      this.shorterChoice.previousRows = cloneRows(this.rows);
      this.shorterChoice.previousPlayed = this.played.slice();
      this.rows = cloneRows(this.shorterChoice.rows);
      this.played = [];
      this.continued = false;
      this.shorterChoice.applied = true;
    } else {
      this.rows = cloneRows(this.shorterChoice.previousRows);
      this.played = this.shorterChoice.previousPlayed.slice();
      this.continued = false;
      this.shorterChoice.applied = false;
    }
    this.rememberAnchor(this.state, this.rows, this.goalScope);
    this.onChange();
    return true;
  }

  private mergeKnownPool(state: string, scope: string, request: LiveRequest, candidates: readonly PlanRow[][], join: boolean) {
    if (!state || !scope || !candidates.length || this.rows[0]?.recovery) return;
    const base = this.knownState === state && this.knownScope === scope ? this.knownRoutes : [];
    const currentKey = this.rows.map(r => `${r.stage}:${r.goal ?? ''}:${r.moves.join(' ')}`).join('|');
    const seen = new Set<string>([currentKey]);
    const list: KnownRoute[] = [];
    for (const raw of candidates) {
      const norm = join ? joinFullRunTurns(raw) : cloneRows(raw);
      if (!norm.length || norm[0]?.recovery) continue;
      if (!matchesCFOPProfile(norm, request)) continue;
      if (request.explicitSlot && request.slot && (norm[0]?.stage !== 'f2l' || norm[0]?.goal !== request.slot)) continue;
      if (request.slot && !request.full && !request.fourPairs && norm[0]?.stage === 'f2l' && norm[0]?.goal !== request.slot) continue;
      const k = norm.map(r => `${r.stage}:${r.goal ?? ''}:${r.moves.join(' ')}`).join('|');
      if (seen.has(k)) continue;
      seen.add(k);
      list.push({ rows: norm, played: [] });
      if (list.length >= 8) break;
    }
    for (const existing of base) {
      if (list.length >= 8) break;
      const k = existing.rows.map(r => `${r.stage}:${r.goal ?? ''}:${r.moves.join(' ')}`).join('|');
      if (seen.has(k)) continue;
      seen.add(k);
      list.push(existing);
    }
    this.knownRoutes = list;
    this.knownState = list.length ? state : '';
    this.knownScope = list.length ? scope : '';
  }

  private storeKnownPool(state: string, scope: string, request: LiveRequest, candidates: readonly PlanRow[][], join: boolean) {
    if (!state || !scope || !candidates.length || this.rows[0]?.recovery) {
      this.clearKnownRoutes();
      return;
    }
    const currentKey = this.rows.map(r => `${r.stage}:${r.goal ?? ''}:${r.moves.join(' ')}`).join('|');
    const seen = new Set<string>([currentKey]);
    const list: KnownRoute[] = [];
    for (const raw of candidates) {
      const norm = join ? joinFullRunTurns(raw) : cloneRows(raw);
      if (!norm.length || norm[0]?.recovery) continue;
      if (!matchesCFOPProfile(norm, request)) continue;
      if (request.explicitSlot && request.slot && (norm[0]?.stage !== 'f2l' || norm[0]?.goal !== request.slot)) continue;
      if (request.slot && !request.full && !request.fourPairs && norm[0]?.stage === 'f2l' && norm[0]?.goal !== request.slot) continue;
      const k = norm.map(r => `${r.stage}:${r.goal ?? ''}:${r.moves.join(' ')}`).join('|');
      if (seen.has(k)) continue;
      seen.add(k);
      list.push({ rows: norm, played: [] });
      if (list.length >= 8) break;
    }
    this.knownRoutes = list;
    this.knownState = list.length ? state : '';
    this.knownScope = list.length ? scope : '';
  }

  /** Cancel any in-flight alternative search (e.g., when switching to Try Solo / Spot Piece). */
  cancelAlternatives() {
    if (this.altLoading) {
      this.seq++;
      this.pendingJob = undefined;
    }
    this.altLoading = false;
    this.altNotice = undefined;
  }

  private rememberAnchor(state:string, rows:PlanRow[], scope:string) {
    if (!state || !rows.length || !scope) return;
    const filtered = this.anchors.filter(a => !(a.state === state && a.scope === scope && a.movesSince.length === 0));
    filtered.push({state, rows, movesSince: [], scope});
    this.anchors = filtered.slice(-8);
  }

  private terminateWorker() {
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.onmessageerror = null;
      this.worker.terminate();
      delete this.worker;
    }
    this.workerBusy = false;
    this.activeJob = undefined;
    this.pendingJob = undefined;
  }

  /**
   * Dispatch a foreground user job (`plan` or `alternatives`).
   * Preempts an obsolete background `refine` job immediately so real user input
   * never waits behind background refinement, while preserving single-flight
   * and warm cache for normal foreground jobs.
   */
  private dispatchForeground(job: WorkerJob) {
    if (this.workerBusy && this.activeJob?.kind === 'refine') {
      this.terminateWorker();
      this.sendToWorker(job);
    } else if (this.workerBusy) {
      this.pendingJob = job;
    } else {
      this.sendToWorker(job);
    }
  }

  private sendToWorker(job: WorkerJob) {
    let workerRef: Worker | undefined;
    const fail = () => {
      if (!workerRef || this.worker !== workerRef) return;
      const current = this.activeJob;
      const queued = this.pendingJob;
      this.terminateWorker();
      if (queued && queued.id === this.seq) {
        // Error happened on a superseded job: immediately dispatch the latest pending job on a fresh worker.
        this.sendToWorker(queued);
      } else if (current && current.id === this.seq) {
        if (current.kind === 'alternatives') {
          current.apply(null);
        } else if (current.kind === 'refine') {
          // Silent fallback: keep the already-displayed verified route intact.
        } else {
          this.failed = true;
          this.onChange();
        }
      }
    };
    try {
      const worker = this.worker ??= new Worker(new URL('./live-worker.ts',import.meta.url),{type:'module'});
      workerRef = worker;
      worker.onmessage = ({data}:MessageEvent<WorkerOutbound>) => {
        if (this.worker !== worker) return;
        const finished = this.activeJob;
        // Ignore stray/stale messages that do not match the currently active job.
        if (!finished || data.id !== finished.id) return;
        this.workerBusy = false;
        this.activeJob = undefined;
        if (data.id === this.seq) {
          if (finished.kind === 'alternatives') {
            finished.apply(data.alternatives ?? null);
          } else {
            finished.apply(data.rows ?? null, data.pool ?? undefined);
          }
        }
        // Drain at most ONE latest pending job (prevents FIFO backlog during rapid bursts).
        const next = this.pendingJob;
        this.pendingJob = undefined;
        if (next && next.id === this.seq) {
          this.sendToWorker(next);
        }
      };
      worker.onerror = worker.onmessageerror = fail;
      this.workerBusy = true;
      this.activeJob = job;
      if (job.kind === 'alternatives') {
        worker.postMessage({ id: job.id, kind: 'alternatives', request: job.request, currentRows: job.currentRows });
      } else {
        worker.postMessage({ id: job.id, kind: job.kind, request: job.request });
      }
    } catch {
      this.terminateWorker();
      if (job.id === this.seq) {
        if (job.kind === 'alternatives') {
          job.apply(null);
        } else if (job.kind !== 'refine') {
          this.failed = true;
          this.onChange();
        }
      }
    }
  }

  /**
   * Cycle through verified, genuinely distinct alternatives for the current cube state,
   * preserving the exact original optimal route at index 0 so cycling returns to it cleanly.
   */
  cycleAlternative(request: LiveRequest, blockedReason?: 'mid_sequence') {
    if (blockedReason === 'mid_sequence' || this.following || this.rows[0]?.recovery || !this.rows.length) {
      this.altNotice = 'mid_sequence';
      this.onChange();
      return;
    }
    clearTimeout(this.refineTimer);
    this.needsRefine = false;
    this.clearShorterChoice();
    const scope = scopeKey(request);
    if (this.altLoaded && this.altState === request.state && this.altScope === scope) {
      if (this.altRing.length > 1) {
        this.altIndex = (this.altIndex + 1) % this.altRing.length;
        this.rows = cloneRows(this.altRing[this.altIndex]!);
        this.altNotice = undefined;
        this.rememberAnchor(request.state, this.rows, this.goalScope || goalKey(request));
        this.onChange();
      } else {
        this.altNotice = 'none';
        this.onChange();
      }
      return;
    }
    if (this.altLoading && this.altState === request.state && this.altScope === scope) {
      return;
    }

    const original = cloneRows(this.rows);
    const id = ++this.seq;
    this.altState = request.state;
    this.altScope = scope;
    this.altLoaded = false;
    this.altLoading = true;
    this.altNotice = undefined;
    this.onChange();

    const job: WorkerJob = {
      id,
      kind: 'alternatives',
      request,
      currentRows: original,
      apply: (alts) => {
        if (id !== this.seq || this.state !== request.state || this.scope !== scope) return;
        this.altLoading = false;
        if (!alts) {
          this.altNotice = 'failed';
          this.onChange();
          return;
        }
        this.altLoaded = true;
        if (alts.length > 0) {
          this.altRing = [original, ...alts.map(cloneRows)];
          this.altIndex = 1;
          this.rows = cloneRows(this.altRing[1]!);
          this.altNotice = undefined;
          this.rememberAnchor(request.state, this.rows, this.goalScope || goalKey(request));
        } else {
          this.altRing = [original];
          this.altIndex = 0;
          this.rows = original;
          this.altNotice = 'none';
        }
        this.onChange();
      },
    };

    this.dispatchForeground(job);
  }

  reset(clearHistory = true) {
    if (clearHistory) {
      this.past = [];
      this.anchors = [];
      this.scope = this.goalScope = '';
    }
    clearTimeout(this.timer);
    clearTimeout(this.refineTimer);
    this.needsRefine = false;
    this.seq++;
    // Hard-reset / lesson switch cancels an in-flight worker so an old slow job
    // never blocks the new lesson. Mid-lesson advance/undo keeps the warm worker alive
    // while clearing any superseded pending job.
    this.pendingJob = undefined;
    if (clearHistory && this.workerBusy) this.terminateWorker();
    this.rows = [];
    this.key = this.state = this.painted = '';
    this.played = [];
    this.continued = false;
    this.failed = false;
    this.clearAlternatives();
    this.clearKnownRoutes();
    this.clearShorterChoice();
  }

  clearAnchors() {
    this.anchors = [];
  }

  dispose() {
    this.reset();
    this.terminateWorker();
  }

  advance(move:string, after:string) {
    const rows = this.rows;
    const before = this.state;
    const head = rows[0];
    const played = this.played;
    const prevScope = this.scope;
    const prevGoalScope = this.goalScope;
    const prevContinued = this.continued;
    const prevAnchors = cloneAnchors(this.anchors);
    const prevAltRing = this.altRing.map(cloneRows);
    const prevAltIndex = this.altIndex;
    const prevAltState = this.altState;
    const prevAltScope = this.altScope;
    const prevAltLoaded = this.altLoaded;
    const prevKnownRoutes = cloneKnownRoutes(this.knownRoutes);
    const prevKnownState = this.knownState;
    const prevKnownScope = this.knownScope;

    // Collect verified backup routes valid for this exact (before, prevScope) state:
    // both the worker-supplied pool (with any shared-prefix progression) and any loaded Cách khác ring.
    const backupCandidates: KnownRoute[] = [];
    if (before && prevScope) {
      if (prevKnownState === before && prevKnownScope === prevScope) {
        backupCandidates.push(...prevKnownRoutes);
      }
      if (prevAltLoaded && prevAltState === before && prevAltScope === prevScope && prevAltRing.length > 1) {
        for (let i = 0; i < prevAltRing.length; i++) {
          if (i === prevAltIndex) continue;
          backupCandidates.push({
            rows: prevAltRing[i]!,
            played: [],
            fromAltRing: true,
            ...(i === 0 ? { isOriginal: true } : {}),
          });
        }
      }
    }

    // 1) Always prioritize the currently selected route if it still matches.
    const tail = before && rows.length ? followRoute(before,rows,move,after) : undefined;
    // 2) Advance backup routes across the same verified move so shared prefixes stay alive
    //    and an unprompted switch to another valid known route can follow immediately.
    const advancedBackups = before && backupCandidates.length
      ? advanceKnownRoutes(before, backupCandidates, move, after)
      : [];
    const switched = !tail && rows.length > 0 && !head?.recovery
      ? pickMatchedKnownRoute(rows, advancedBackups)
      : undefined;

    const completedSlot = tail && tail.length < rows.length && head?.stage === 'f2l'
      ? head.goal
      : switched?.completedHead?.stage === 'f2l'
        ? switched.completedHead.goal
        : undefined;

    this.past.push({
      played,
      state: before,
      rows,
      continued: prevContinued,
      scope: prevScope,
      goalScope: prevGoalScope,
      anchors: prevAnchors,
      ...(completedSlot ? {completedSlot} : {}),
      altRing: prevAltRing,
      altIndex: prevAltIndex,
      altState: prevAltState,
      altScope: prevAltScope,
      altLoaded: prevAltLoaded,
      knownRoutes: prevKnownRoutes,
      knownState: prevKnownState,
      knownScope: prevKnownScope,
    });

    const legal = Boolean(before && Cube.fromString(before).applyMove(move).toString() === after);
    const nextAnchors:Anchor[] = [];
    for (const anchor of this.anchors) {
      const movesSince = simplify([...anchor.movesSince, move]);
      if (movesSince.length <= 8) nextAnchors.push({...anchor, movesSince});
    }
    if (!tail && !switched && legal && head && prevGoalScope && !nextAnchors.some(a => a.state === before && a.scope === prevGoalScope)) {
      nextAnchors.push({state: before, rows, movesSince: simplify([move]), scope: prevGoalScope});
    }

    this.reset(false);
    this.scope = prevScope;
    this.goalScope = prevGoalScope;
    this.anchors = nextAnchors.slice(-8);

    const storeSurvivingBackups = (activeRows: PlanRow[], exclude?: unknown) => {
      if (!activeRows.length || !prevScope) return;
      const activeKey = activeRows.map(r => `${r.stage}:${r.goal ?? ''}:${r.moves.join(' ')}`).join('|');
      const surviving: KnownRoute[] = [];
      for (const item of advancedBackups) {
        if (item === exclude) continue;
        const k = item.rows.map(r => `${r.stage}:${r.goal ?? ''}:${r.moves.join(' ')}`).join('|');
        if (k === activeKey) continue;
        surviving.push({
          rows: item.rows,
          played: item.played,
          ...(item.fromAltRing ? { fromAltRing: true } : {}),
          ...(item.isOriginal ? { isOriginal: true } : {}),
        });
        if (surviving.length >= 8) break;
      }
      this.knownRoutes = surviving;
      this.knownState = surviving.length ? after : '';
      this.knownScope = surviving.length ? prevScope : '';
    };

    if (tail) {
      this.rows = tail;
      this.state = after;
      if (tail.length === rows.length) this.played = [...played,move];
      this.continued = Boolean(tail.length < rows.length && (head?.recovery || head?.joinsNext) && tail.length > 0);
      if (tail.length) {
        this.rememberAnchor(after, tail, prevGoalScope);
        storeSurvivingBackups(tail);
      }
    } else if (switched) {
      this.rows = switched.rows;
      this.state = after;
      this.played = switched.played;
      this.continued = Boolean(
        switched.completedHead
        && (switched.completedHead.recovery || switched.completedHead.joinsNext)
        && switched.rows.length > 0,
      );
      this.rememberAnchor(after, switched.rows, prevGoalScope);
      storeSurvivingBackups(switched.rows, switched);
      // Only consider silent background tail refinement after an unprompted pool switch.
      this.needsRefine = !switched.fromAltRing && switched.rows.length > 0 && !switched.rows[0]?.recovery;
    } else if (prevGoalScope) {
      const returned = [...this.anchors].reverse().find(a =>
        a.scope === prevGoalScope && a.movesSince.length === 0 && a.state === after && a.rows.length > 0);
      if (returned) {
        this.rows = returned.rows;
        this.state = after;
        // A rapid D D' can return mid-PLL before a recovery row even arrives.
        // Keep the verified suffix in charge of the stage in that case too.
        this.continued = true;
      }
    }
  }

  undo(state:string) {
    const old = this.past.pop();
    this.reset(false);
    if (old?.state === state) {
      this.state = state;
      this.rows = old.rows;
      this.played = old.played;
      this.continued = old.continued;
      this.scope = old.scope;
      this.goalScope = old.goalScope;
      this.anchors = cloneAnchors(old.anchors);
      this.altRing = old.altRing.map(cloneRows);
      this.altIndex = old.altIndex;
      this.altState = old.altState;
      this.altScope = old.altScope;
      this.altLoaded = old.altLoaded;
      this.knownRoutes = cloneKnownRoutes(old.knownRoutes);
      this.knownState = old.knownState;
      this.knownScope = old.knownScope;
    } else {
      this.anchors = [];
    }
  }

  sync(request:LiveRequest, finished:boolean) {
    if (finished) {
      if (this.key || this.rows.length) this.reset(false);
      return;
    }
    const key = JSON.stringify(request);
    if (key === this.key) return;
    const scope = scopeKey(request);
    const gScope = goalKey(request);
    if (this.goalScope && this.goalScope !== gScope) this.anchors = [];
    if (request.explicitSlot && this.scope && this.scope !== scope) this.anchors = [];
    // Returning to the same cube does not imply the same priority: the learner
    // may have solved and reopened a different pair since the last visit.
    const restore = !request.explicitSlot && !this.following && request.restoreSlots?.length &&
      recognizeF2L(Cube.fromString(request.state).state).crossSolved ? request.restoreSlots[0] : undefined;
    const priority = request.explicitSlot ? request.slot : restore;
    const slotOk = !priority || this.rows[0]?.stage !== 'f2l' ||
      (this.rows[0].goal === priority && (!restore || this.rows[0].recovery));
    const retained = this.scope === scope && slotOk && this.state === request.state && this.rows.length > 0 &&
      (!request.prefix || request.prefix.moves.join(' ') === this.rows[0]!.moves.join(' '));
    this.key = key;
    this.scope = scope;
    this.goalScope = gScope;
    if (retained) {
      if (
        this.needsRefine
        && (request.full || request.fourPairs)
        && !request.explicitSlot
        && !request.prefix
        && !request.trainer
        && !this.altLoaded
        && !this.altLoading
        && !this.rows[0]?.recovery
      ) {
        this.needsRefine = false;
        clearTimeout(this.refineTimer);
        // Never silently refine past an actual broken completed-slot restore requirement.
        const pastSlots = this.past.flatMap(item => item.completedSlot ?? []);
        const recNow = recognizeF2L(Cube.fromString(request.state).state);
        const hasActiveRestore = [...new Set([...(request.restoreSlots ?? []), ...pastSlots])]
          .some(slotId => recNow.slots.some(s => !s.solved && s.id === slotId));
        if (hasActiveRestore) return;
        const refineState = request.state;
        const refineScope = scope;
        const refineGoalScope = gScope;
        const { restoreSlots: _drop, ...cleanReq } = request;
        // Wait briefly so rapid consecutive moves cancel refinement at zero Worker cost.
        this.refineTimer = window.setTimeout(() => {
          if (
            this.state !== refineState
            || this.scope !== refineScope
            || this.workerBusy
            || this.altLoaded
            || this.altLoading
            || !this.rows.length
            || this.rows[0]?.recovery
          ) return;
          const id = ++this.seq;
          const join = shouldJoinFullRunTurns(cleanReq);
          const job: WorkerJob = {
            id,
            kind: 'refine',
            request: cleanReq,
            apply: (rows, pool) => {
              if (
                id !== this.seq
                || this.state !== refineState
                || this.scope !== refineScope
                || this.altLoaded
                || this.altLoading
                || !rows?.length
                || !this.rows.length
                || this.rows[0]?.recovery
              ) return;
              const refinedDisp = join ? joinFullRunTurns(rows) : rows;
              const refinedPoolDisp = (pool ?? []).map(r => (join ? joinFullRunTurns(r) : r));
              const chosenRefined = pickBestRefinedRoute(this.rows, this.played, [refinedDisp, ...refinedPoolDisp], cleanReq);
              if (chosenRefined) {
                this.rows = chosenRefined;
                this.clearShorterChoice();
                this.rememberAnchor(refineState, this.rows, refineGoalScope);
                this.storeKnownPool(refineState, refineScope, cleanReq, [rows, ...(pool ?? [])], join);
                this.onChange();
              } else {
                // Keep the learner's upcoming move untouched, cache the shorter routes in knownRoutes,
                // and surface a replay-verified opt-in shorter choice if strictly shorter.
                this.mergeKnownPool(refineState, refineScope, cleanReq, [rows, ...(pool ?? [])], join);
                const offer = pickShorterChoice(refineState, cleanReq, this.rows, [refinedDisp, ...refinedPoolDisp]);
                if (offer) {
                  this.shorterChoice = {
                    rows: offer.rows,
                    saved: offer.saved,
                    applied: false,
                    previousRows: cloneRows(this.rows),
                    previousPlayed: this.played.slice(),
                  };
                  this.shorterState = refineState;
                  this.shorterScope = refineScope;
                  this.onChange();
                }
              }
            },
          };
          this.sendToWorker(job);
        }, 50);
      }
      return;
    }
    clearTimeout(this.timer);
    clearTimeout(this.refineTimer);
    this.needsRefine = false;
    this.state = request.state;
    this.rows = [];
    this.played = [];
    this.continued = false;
    this.failed = false;
    this.pendingJob = undefined;
    this.clearAlternatives();
    this.clearKnownRoutes();
    this.clearShorterChoice();
    const id = ++this.seq;
    const candidateAnchors = cloneAnchors(this.anchors);
    // Fresh lesson/slot load has no rapid-turn burst to coalesce; dispatch immediately.
    const delay = this.past.length === 0 ? 0 : (request.full || request.fourPairs ? 20 : 15);
    this.timer = window.setTimeout(()=>{
      if (id !== this.seq) return;
      const { restoreSlots: _prevRestore, ...baseReq } = request;
      const pastSlots = this.past.flatMap(item=>item.completedSlot ?? []).reverse();
      const recNow = recognizeF2L(Cube.fromString(request.state).state);
      // Only pass restoreSlots that are ACTUALLY currently broken (!solved) so intact
      // completed slots never disable advanced F2L4/CFOP optimization!
      const activeRestore = [...new Set([...(request.restoreSlots ?? []), ...pastSlots])]
        .filter(slotId => recNow.slots.some(s => !s.solved && s.id === slotId));
      const payload: LiveRequest = activeRestore.length ? {...baseReq, restoreSlots: activeRestore} : baseReq;

      const apply = (rows: PlanRow[] | null, pool?: PlanRow[][]) => {
        if (id !== this.seq || this.state !== request.state || this.scope !== scope) return;
        if (!rows) {
          this.terminateWorker();
          this.failed = true;
          this.onChange();
          return;
        }
        const join = shouldJoinFullRunTurns(request);
        const fresh = join ? joinFullRunTurns(rows) : rows;
        let chosen = fresh;
        if (!request.prefix) {
          for (const anchor of [...candidateAnchors].reverse()) {
            if (anchor.scope !== gScope || !anchor.movesSince.length || !anchor.rows.length) continue;
            if (isPureRotationDetour(anchor.movesSince)) continue;
            if (request.explicitSlot && request.slot && anchor.rows[0]?.stage === 'f2l' && anchor.rows[0]?.goal !== request.slot) continue;
            try {
              if (Cube.fromString(anchor.state).applyMoves(anchor.movesSince).toString() !== request.state) continue;
            } catch { continue; }
            // Respect the player's own real progress (higher stage, more Cross edges,
            // solved F2L pair by color ID, OLL cross, or PLL corners), while preserving
            // mid-algorithm recovery by passing `anchor.rows[0].stage`.
            if (madeRealProgress(anchor.state, request.state, request.goal, anchor.rows[0]?.stage)) continue;
            const cand = cheaperRoute(fresh, anchor.rows, anchor.movesSince);
            if (!matchesCFOPProfile(cand, request)) continue;
            if (restore && rows[0]?.stage === 'f2l' && rows[0].goal === restore &&
                (cand[0]?.goal !== restore || !cand[0].recovery)) continue;
            if (moveCount(cand) < moveCount(chosen)) chosen = cand;
          }
        }
        this.rows = join && chosen !== fresh ? joinFullRunTurns(chosen) : chosen;
        if (this.rows.length && (!this.rows[0]?.recovery || chosen === fresh)) {
          this.rememberAnchor(request.state, this.rows, gScope);
        }
        if (chosen === fresh && !this.rows[0]?.recovery && pool?.length) {
          this.storeKnownPool(request.state, scope, request, pool, join);
        } else {
          this.clearKnownRoutes();
        }
        this.onChange();
      };

      const job: WorkerJob = { id, kind: 'plan', request: payload, apply };
      this.dispatchForeground(job);
    }, delay);
  }

  paint(
    lang:CoachLang,
    visible:boolean,
    trainer:boolean,
    finished:boolean,
    guessing=false,
    maxMoves?:number,
    faces?:ViewFaces,
  ) {
    const panel = document.getElementById('coach-plan')!;
    const list = document.getElementById('plan-moves')!;
    const limited = maxMoves !== undefined ? Math.max(0, maxMoves) : Infinity;
    panel.hidden = !visible || finished || !this.rows.length || limited === 0;
    if (panel.hidden) {
      if (list.childElementCount) list.replaceChildren();
      this.painted = '';
      return;
    }
    const viewKey = viewFacesKey(faces);
    const key = JSON.stringify([lang,trainer,guessing,limited,viewKey,this.played,this.rows]);
    if (this.painted === key) return;
    this.painted = key;
    panel.setAttribute('aria-label',lang === 'vi' ? 'Thứ tự nước đi' : 'Move sequence');
    list.replaceChildren();
    let index = 0;
    let shown = 0;
    let active:HTMLElement | undefined;
    for (const row of this.queue) {
      if (shown >= limited) break;
      const line = document.createElement('div');
      line.className = 'plan-row';
      line.setAttribute('role','listitem');
      line.dataset.recovery = String(Boolean(row.recovery));
      line.dataset.stage = row.stage;
      const name = document.createElement('span');
      name.className = 'plan-label';
      name.textContent = guessing ? row.stage.toUpperCase() : label(row,lang,trainer);
      line.append(name);
      for (const move of row.moves) {
        if (shown >= limited) break;
        shown++;
        const chip = document.createElement('span');
        chip.className = 'plan-turn';
        chip.textContent = formatViewMove(move, faces);
        if (index < this.played.length) chip.classList.add('is-done');
        if (index++ === this.played.length) {
          active = chip;
          chip.classList.add('is-next');
          chip.setAttribute('aria-current','step');
        }
        line.append(' ',chip);
      }
      list.append(line);
    }
    list.scrollTop = 0;
    if (active) {
      const bounds = list.getBoundingClientRect();
      const rect = active.getBoundingClientRect();
      if (rect.top < bounds.top || rect.bottom > bounds.bottom) {
        list.scrollTop += rect.top - bounds.top - 16;
      }
    }
  }
}
