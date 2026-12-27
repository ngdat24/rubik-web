import { Cube } from '@rubik/engine';
import { displayMove3x3 } from '@rubik/renderer';
import { lastLayerName } from './case-names';
import { f2lCaseLabel, ollCaseName, pllCaseName, slotIdToName } from './copy';
import type { CoachLang } from './copy';
import type { OLLCase, PLLCase } from './protocol';
import { cheaperRoute, followRoute } from './live-route';
import type { LiveRequest, PlanRow } from './live-route';

function label(row:PlanRow, lang:CoachLang, trainer:boolean) {
  const parts = [row.stage === 'cross' ? 'Cross' : row.stage.toUpperCase()];
  if (row.f2lCase) parts[0] += ' ' + row.f2lCase;
  if (row.slotCode) parts.push(row.slotCode);
  if (row.goal) parts.push(slotIdToName(row.goal,lang));
  if (row.llCaseId) {
    const name = lastLayerName(row.llCaseId);
    parts[0] = row.stage === 'pll' && !trainer ? 'PLL · ' + name : name;
    if (row.stage === 'oll' && row.pattern?.startsWith('edge_')) {
      parts.push(ollCaseName(row.pattern as OLLCase,lang));
    }
  } else if (row.pattern && !row.f2lCase && row.stage !== 'auf') {
    if (row.stage === 'f2l') parts.push(f2lCaseLabel(row.pattern,lang));
    else if (trainer) parts[0] = lastLayerName(row.pattern);
    else if (row.stage === 'oll') parts.push(ollCaseName(row.pattern as OLLCase,lang));
    else if (row.stage === 'pll') parts.push(pllCaseName(row.pattern as PLLCase,lang));
  }
  if (row.recovery) parts.unshift(lang === 'vi' ? 'Khôi phục' : 'Recover');
  return parts.join(' · ');
}

// The planning worker is independent of hint cancellation and IndexedDB writes.
// Never leave a previous scramble on screen while a new snapshot is pending.
export class LiveGuide {
  rows:PlanRow[] = [];
  // Undo keeps snapshots across rows. Only the active row owns a visible prefix.
  private past: {played:string[]; state:string; rows:PlanRow[]; completedSlot?:string}[] = [];
  private played:string[] = [];

  get following() { return this.played.length > 0; }

  get queue():PlanRow[] {
    const first = this.rows[0];
    if (!first || !this.following) return this.rows;
    return [{...first,moves:[...this.played,...first.moves]},...this.rows.slice(1)];
  }

  private worker?:Worker;
  private seq = 0;
  private timer = 0;
  private key = '';
  private state = '';
  failed = false;
  private repair: {rows:PlanRow[];move:string} | undefined;
  private painted = '';

  constructor(private onChange:()=>void) {}

  reset(clearHistory = true) {
    if (clearHistory) this.past = [];
    clearTimeout(this.timer);
    this.seq++;
    this.rows = [];
    this.key = this.state = this.painted = '';
    this.repair = undefined;
    this.played = [];
    this.failed = false;
  }

  dispose() {
    this.reset();
    this.worker?.terminate();
  }

  advance(move:string, after:string) {
    const rows = this.rows;
    const before = this.state;
    const tail = before && rows.length ? followRoute(before,rows,move,after) : undefined;
    const head = rows[0];
    const played = this.played;
    const completedSlot = tail && tail.length < rows.length && head?.stage === 'f2l' ? head.goal : undefined;
    this.past.push({played,state:before,rows,...(completedSlot ? {completedSlot} : {})});
    this.reset(false);
    if (tail) {
      this.rows = tail;
      this.state = after;
      if (tail.length === rows.length) this.played = [...played,move];
    } else if (head && before && Cube.fromString(before).applyMove(move).toString() === after) {
      this.repair = {rows,move};
    }
  }

  undo(state:string) {
    const old = this.past.pop();
    this.reset(false);
    if (old?.state === state) {
      this.state = state;
      this.rows = old.rows;
      this.played = old.played;
    }
  }

  sync(request:LiveRequest, finished:boolean) {
    if (finished) {
      if (this.key || this.rows.length) this.reset(false);
      return;
    }
    const key = JSON.stringify(request);
    if (key === this.key) return;
    const retained = this.state === request.state && this.rows.length &&
      (!request.prefix || request.prefix.moves.join(' ') === this.rows[0]!.moves.join(' '));
    const repair = this.repair;
    this.key = key;
    this.repair = undefined;
    if (retained) return;
    clearTimeout(this.timer);
    this.state = request.state;
    this.rows = [];
    this.played = [];
    this.failed = false;
    const id = ++this.seq;
    this.timer = window.setTimeout(()=>{
      const fail = () => {
        if (id !== this.seq) return;
        this.worker?.terminate();
        delete this.worker;
        this.failed = true;
        this.onChange();
      };
      try {
        const worker = this.worker ??= new Worker(new URL('./live-worker.ts',import.meta.url),{type:'module'});
        worker.onmessage = ({data}:MessageEvent<{id:number;rows:PlanRow[]|null}>) => {
          if (id !== this.seq || data.id !== id) return;
          if (!data.rows) return fail();
          this.rows = repair && !request.prefix ? cheaperRoute(data.rows,repair.rows,repair.move) : data.rows;
          this.onChange();
        };
        worker.onerror = worker.onmessageerror = fail;
        const restoreSlots = this.past.flatMap(item=>item.completedSlot ?? []).reverse();
        worker.postMessage({id,request:restoreSlots.length ? {...request,restoreSlots} : request});
      } catch { fail(); }
    },35);
  }

  paint(lang:CoachLang, visible:boolean, trainer:boolean, finished:boolean, guessing=false) {
    const panel = document.getElementById('coach-plan')!;
    const list = document.getElementById('plan-moves')!;
    panel.hidden = !visible || finished || !this.rows.length;
    if (panel.hidden) {
      if (list.childElementCount) list.replaceChildren();
      this.painted = '';
      return;
    }
    const key = JSON.stringify([lang,trainer,guessing,this.played,this.rows]);
    if (this.painted === key) return;
    this.painted = key;
    panel.setAttribute('aria-label',lang === 'vi' ? 'Thứ tự nước đi' : 'Move sequence');
    list.replaceChildren();
    let index = 0;
    let active:HTMLElement | undefined;
    for (const row of this.queue) {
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
        const chip = document.createElement('span');
        chip.className = 'plan-turn';
        chip.textContent = displayMove3x3(move);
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
