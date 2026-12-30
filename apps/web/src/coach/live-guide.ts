import { Cube, simplify } from '@rubik/engine';
import { LL_CASES, LL_GROUPS } from './ll-cases';
import { lastLayerName } from './case-names';
import { recognizeF2L } from './f2l-recognition';
import type { CFOPStep } from './cfop-run';
import { f2lCaseLabel, ollCaseName, pllCaseName, slotIdToName } from './copy';
import type { CoachLang } from './copy';
import type { OLLCase, PLLCase } from './protocol';
import { cheaperRoute, followRoute, isPureRotationDetour, joinFullRunTurns, madeRealProgress, moveCount } from './live-route';
import type { LiveRequest, PlanRow } from './live-route';
import { formatViewMove, viewFacesKey } from './view-notation';
import type { ViewFaces } from './view-notation';

interface Anchor {
  state: string;
  rows: PlanRow[];
  movesSince: string[];
  scope: string;
}

function scopeKey(request: LiveRequest) {
  return JSON.stringify([request.goal, request.fourPairs, request.full, request.trainer, request.explicitSlot ? (request.slot ?? '') : '', request.slot ?? '']);
}

function goalKey(request: LiveRequest) {
  return JSON.stringify([request.goal, request.fourPairs, request.full, request.trainer]);
}

function cloneAnchors(anchors: readonly Anchor[]): Anchor[] {
  return anchors.map(a => ({state: a.state, rows: a.rows, movesSince: a.movesSince.slice(), scope: a.scope}));
}

function label(row:PlanRow, lang:CoachLang, trainer:boolean) {
  const crossName = row.xxCross ? 'XX-Cross' : row.xCross ? 'X-Cross' : 'Cross';
  const parts = [row.stage === 'cross' ? crossName : row.stage.toUpperCase()];
  if (row.f2lCase) parts[0] += ' ' + row.f2lCase;
  if (row.slotCode) parts.push(row.slotCode);
  if (row.goal) parts.push(slotIdToName(row.goal,lang));
  if (row.llCaseId) {
    const name = lastLayerName(row.llCaseId);
    parts[0] = row.stage === 'pll' && !trainer ? 'PLL · ' + name : name;
    const item = LL_CASES.find(c => c.id === row.llCaseId);
    if (item) parts.push(LL_GROUPS[item.group][lang === 'vi' ? 0 : 1]);
    const vi = lang === 'vi';
    if (row.oneLook) parts.push(row.stage === 'oll' ? '1LLL' : (vi ? 'PLL một lượt' : '1-look PLL'));
    else if (!trainer && row.pattern) {
      const edges = row.pattern.startsWith('edge_');
      if (row.stage === 'oll') {
        parts.push(edges ? (vi ? 'Tạo dấu cộng' : 'Make the cross') : (vi ? 'Lật góc' : 'Orient corners'));
      } else if (row.stage === 'pll') {
        parts.push(edges ? (vi ? 'Đổi vị trí cạnh' : 'Permute edges') : (vi ? 'Đổi vị trí góc' : 'Permute corners'));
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
  }[] = [];
  private played:string[] = [];
  private continued = false;
  private anchors:Anchor[] = [];

  get following() { return this.played.length > 0; }

  get lockedStage():CFOPStep | undefined {
    return this.rows.length && (this.played.length > 0 || this.continued) ? this.rows[0]!.stage : undefined;
  }

  get queue():PlanRow[] {
    const first = this.rows[0];
    if (!first || !this.following) return this.rows;
    return [{...first,moves:[...this.played,...first.moves]},...this.rows.slice(1)];
  }

  private worker?:Worker;
  private workerBusy = false;
  private activeJob: { id:number; apply:(rows:PlanRow[]|null)=>void } | undefined;
  private pendingJob: { id:number; request:LiveRequest; apply:(rows:PlanRow[]|null)=>void } | undefined;
  private seq = 0;
  private timer = 0;
  private key = '';
  private scope = '';
  private goalScope = '';
  private state = '';
  failed = false;
  private painted = '';

  constructor(private onChange:()=>void) {}

  private rememberAnchor(state:string, rows:PlanRow[], scope:string) {
    if (!state || !rows.length || !scope) return;
    const filtered = this.anchors.filter(a => !(a.state === state && a.scope === scope && a.movesSince.length === 0));
    filtered.push({state, rows, movesSince: [], scope});
    this.anchors = filtered.slice(-8);
  }

  private terminateWorker() {
    this.worker?.terminate();
    delete this.worker;
    this.workerBusy = false;
    this.activeJob = undefined;
    this.pendingJob = undefined;
  }

  private sendToWorker(job:{ id:number; request:LiveRequest; apply:(rows:PlanRow[]|null)=>void }) {
    const fail = () => {
      const current = this.activeJob;
      const queued = this.pendingJob;
      this.terminateWorker();
      if (queued && queued.id === this.seq) {
        // Error happened on a superseded job: immediately dispatch the latest pending job on a fresh worker.
        this.sendToWorker(queued);
      } else if (current && current.id === this.seq) {
        this.failed = true;
        this.onChange();
      }
    };
    try {
      const worker = this.worker ??= new Worker(new URL('./live-worker.ts',import.meta.url),{type:'module'});
      worker.onmessage = ({data}:MessageEvent<{id:number;rows:PlanRow[]|null}>) => {
        const finished = this.activeJob;
        // Ignore stray/stale messages that do not match the currently active job.
        if (!finished || data.id !== finished.id) return;
        this.workerBusy = false;
        this.activeJob = undefined;
        if (data.id === this.seq) {
          finished.apply(data.rows);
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
      this.activeJob = { id: job.id, apply: job.apply };
      worker.postMessage({ id: job.id, request: job.request });
    } catch {
      this.terminateWorker();
      if (job.id === this.seq) {
        this.failed = true;
        this.onChange();
      }
    }
  }

  reset(clearHistory = true) {
    if (clearHistory) {
      this.past = [];
      this.anchors = [];
      this.scope = this.goalScope = '';
    }
    clearTimeout(this.timer);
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
    const tail = before && rows.length ? followRoute(before,rows,move,after) : undefined;
    const completedSlot = tail && tail.length < rows.length && head?.stage === 'f2l' ? head.goal : undefined;
    this.past.push({
      played,
      state: before,
      rows,
      continued: prevContinued,
      scope: prevScope,
      goalScope: prevGoalScope,
      anchors: prevAnchors,
      ...(completedSlot ? {completedSlot} : {}),
    });

    const legal = Boolean(before && Cube.fromString(before).applyMove(move).toString() === after);
    const nextAnchors:Anchor[] = [];
    for (const anchor of this.anchors) {
      const movesSince = simplify([...anchor.movesSince, move]);
      if (movesSince.length <= 8) nextAnchors.push({...anchor, movesSince});
    }
    if (!tail && legal && head && prevGoalScope && !nextAnchors.some(a => a.state === before && a.scope === prevGoalScope)) {
      nextAnchors.push({state: before, rows, movesSince: simplify([move]), scope: prevGoalScope});
    }

    this.reset(false);
    this.scope = prevScope;
    this.goalScope = prevGoalScope;
    this.anchors = nextAnchors.slice(-8);

    if (tail) {
      this.rows = tail;
      this.state = after;
      if (tail.length === rows.length) this.played = [...played,move];
      this.continued = Boolean(tail.length < rows.length && (head?.recovery || head?.joinsNext) && tail.length > 0);
      if (tail.length) this.rememberAnchor(after, tail, prevGoalScope);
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
    if (retained) return;
    clearTimeout(this.timer);
    this.state = request.state;
    this.rows = [];
    this.played = [];
    this.continued = false;
    this.failed = false;
    this.pendingJob = undefined;
    const id = ++this.seq;
    const candidateAnchors = cloneAnchors(this.anchors);
    const delay = request.full || request.fourPairs ? 25 : 15;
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

      const apply = (rows: PlanRow[] | null) => {
        if (id !== this.seq) return;
        if (!rows) {
          this.terminateWorker();
          this.failed = true;
          this.onChange();
          return;
        }
        const join = request.full && !request.prefix && !request.explicitSlot;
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
            if (restore && rows[0]?.stage === 'f2l' && rows[0].goal === restore &&
                (cand[0]?.goal !== restore || !cand[0].recovery)) continue;
            if (moveCount(cand) < moveCount(chosen)) chosen = cand;
          }
        }
        this.rows = join && chosen !== fresh ? joinFullRunTurns(chosen) : chosen;
        if (this.rows.length && (!this.rows[0]?.recovery || chosen === fresh)) {
          this.rememberAnchor(request.state, this.rows, gScope);
        }
        this.onChange();
      };

      const job = { id, request: payload, apply };
      if (this.workerBusy) {
        // Coalesce: keep ONLY the latest pending request so rapid bursts never build a FIFO backlog.
        this.pendingJob = job;
      } else {
        this.sendToWorker(job);
      }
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
