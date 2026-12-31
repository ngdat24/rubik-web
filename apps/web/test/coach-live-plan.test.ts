import { extendedCross, isGenuineSimultaneousXXCross } from '../src/coach/cross-solver';
import { Cube, simplify } from '@rubik/engine';
import { expect, it, vi } from 'vitest';
import { detectCFOPStage, generateCFOPRunScramble } from '../src/coach/cfop-run';
import { lastLayerName, pllDrillNames, slotCode } from '../src/coach/case-names';
import { pllPreset } from '../src/coach/pll';
import { LiveGuide } from '../src/coach/live-guide';
import { buildLivePlan } from '../src/coach/live-plan';
import { cheaperRoute, followRoute, joinFullRunTurns, moveCount } from '../src/coach/live-route';
import type { LiveRequest } from '../src/coach/live-route';
import { LL_CASES } from '../src/coach/ll-cases';
import { checkLLSolved, llPreset } from '../src/coach/ll-trainer';
import { f2lNumber } from '../src/coach/f2l-cases';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { F2L_FOUR_PRESETS } from '../src/coach/f2l-ui';

function plan(cube:Cube, goal:LiveRequest['goal'], full=false, cfopProfile?:LiveRequest['cfopProfile']) {
  return buildLivePlan({state:cube.toString(),goal,full,...(cfopProfile ? {cfopProfile} : {}),trainer:false});
}

it('rebuilds exactly the prerequisites needed by each lesson after a broken Cross',()=>{
  for (const goal of ['cross','f2l','oll','pll'] as const) {
    const cube = new Cube().applyMoves("z2 R U F2 D L' B U2");
    const rows = plan(cube,goal);
    expect(rows[0]?.stage).toBe('cross');
    expect(rows[0]?.recovery).toBe(goal !== 'cross');
    expect(rows[0]!.moves.length).toBeLessThanOrEqual(8);
    cube.applyMoves(rows.flatMap(row=>row.moves));
    const stage = detectCFOPStage(cube.state);
    expect(({cross:['f2l','oll','pll','auf','solved'],f2l:['oll','pll','auf','solved'],
      oll:['pll','auf','solved'],pll:['solved']})[goal]).toContain(stage);
  }
});

it.each(['z2', 'x', "M E' S", "z2 Rw Fw'"])('replays a complete solution and honors slot choice after %s',hold=>{
  for (let i=0;i<5;i++) {
    const cube = new Cube().applyMoves(generateCFOPRunScramble('live-'+hold+i))
      .applyMoves(hold);
    const state = cube.toString();
    const rows = plan(cube,'pll',true,'xxcross-1lll');
    expect(cube.toString()).toBe(state);
    expect(rows[0]!.moves.length).toBeLessThanOrEqual(rows[0]!.xxCross ? 12 : 8);
    if (rows[0]!.xxCross) {
      expect(isGenuineSimultaneousXXCross(cube, rows[0]!.moves)).toBe(true);
    }
    for (const row of rows) {
      expect(row.stage).toBe(detectCFOPStage(cube.state));
      if (row.stage==='f2l' && i===0) {
        const choice=recognizeF2L(cube.state).slots.filter(s=>!s.solved).at(-1)!;
        const selected=buildLivePlan({state:cube.toString(),goal:'f2l',full:false,trainer:false,slot:choice.id});
        expect(selected[0]!.goal).toBe(choice.id);
      }
      cube.applyMoves(row.moves);
    }
    expect(cube.isSolved()).toBe(true);
  }
});

it('compares first pairs for CFOP and combines shared turns without changing the end state',()=>{
  const cube = new Cube().applyMoves(generateCFOPRunScramble('audit-7')).applyMove('z2');
  const request:LiveRequest = {state:cube.toString(), goal:'pll', trainer:false, full:true, cfopProfile:'xxcross-1lll'};
  const raw = buildLivePlan(request);
  const afterCross = cube.clone().applyMoves(raw[0]!.moves);
  for (const s of recognizeF2L(afterCross.state).slots.filter(s=>!s.solved)) {
    const manual = buildLivePlan({...request,slot:s.id,explicitSlot:true});
    expect(manual[1]?.goal).toBe(s.id);
    expect(moveCount(raw)).toBeLessThanOrEqual(moveCount(manual));
  }
  const before = raw.flatMap(row=>row.moves);
  const joined = joinFullRunTurns(raw);
  const moves = joined.flatMap(row=>row.moves);
  // joinFullRunTurns intentionally preserves XX-Cross / preserveBoundary and 1LLL / preserveStart
  // milestone boundaries while combining all non-protected stage turns (e.g. F2L -> F2L).
  expect(simplify(moves)).toEqual(simplify(before));
  expect(moves.length).toBeLessThanOrEqual(before.length);
  for (let i = 0; i < joined.length - 1; i++) {
    const a = joined[i]!, b = joined[i + 1]!;
    const protectedBoundary = Boolean(a.xxCross || a.preserveBoundary || b.oneLook || b.preserveStart);
    if (!protectedBoundary) {
      expect(a.moves.at(-1)![0]).not.toBe(b.moves[0]![0]);
    }
  }
  expect(raw.flatMap(row=>row.moves)).toEqual(before);
  expect(joined.every(r=>r.moves.length>0)).toBe(true);
  expect(cube.applyMoves(moves).isSolved()).toBe(true);
});

it('uses the actual last layer for every trainer case, including AUF',()=>{
  LL_CASES.forEach((item,i)=>{
    const cube = new Cube().applyMoves(llPreset(item,i%4,(i+1)%4));
    const rows=buildLivePlan({state:cube.toString(),goal:item.kind,trainer:true,full:false});
    expect(rows[0]!.pattern).toBe(item.id);
    expect(rows[0]!.llCaseId).toBe(item.id);
    expect(checkLLSolved(cube.applyMoves(rows.flatMap(row=>row.moves)),item.kind)).toBe(true);
  });
});

it('keeps the verified suffix mid-trigger and compares a correction with replanning',()=>{
  const cube = new Cube().applyMoves("z2 R U R'");
  const rows=plan(cube,'f2l');
  const first=rows[0]!.moves[0]!;
  const before=cube.toString();
  cube.applyMove(first);
  const tail=followRoute(before,rows,first,cube.toString())!;
  expect(moveCount(tail)).toBe(moveCount(rows)-1);
  expect(followRoute(before,rows,first,new Cube().toString())).toBeUndefined();
  cube.applyMove('B');
  const fresh=plan(cube,'f2l');
  const best=cheaperRoute(fresh,tail,'B');
  expect(moveCount(best)).toBeLessThanOrEqual(moveCount(fresh));
  expect(recognizeF2L(cube.applyMoves(best.flatMap(r=>r.moves)).state).f2lSolved).toBe(true);
});

it('rejects stale worker replies, retains the correct turn on undo, and clears the plan on restart',()=>{
  vi.useFakeTimers();
  let worker: { onmessage:(event:unknown)=>void; terminate:()=>void } | undefined;
  const posted: {id:number; request:LiveRequest}[]=[];
  vi.stubGlobal('window',globalThis);
  vi.stubGlobal('Worker',class {
    onmessage=()=>{};
    terminate() {}
    constructor() { worker=this; }
    postMessage(message:typeof posted[number]) { posted.push(message); }
  });
  const changed=vi.fn();
  const guide = new LiveGuide(changed);
  const cube = new Cube().applyMoves("z2 R U R'");
  const request:LiveRequest = {state:cube.toString(),goal:'f2l',full:false,trainer:false};
  try {
    guide.sync({...request,state:cube.clone().applyMove('B').toString()},false);
    vi.advanceTimersByTime(40);
    guide.reset();
    guide.sync(request,false);
    vi.advanceTimersByTime(40);
    const [stale,current]=posted;
    const send = (job:typeof posted[number]) => worker!.onmessage({data:{id:job.id, rows:buildLivePlan(job.request)}});
    send(stale!);
    expect(changed).not.toHaveBeenCalled();
    send(current!);
    const original=guide.rows;
    const m=original[0]!.moves[0]!;
    guide.advance(m,cube.applyMove(m).toString());
    expect(guide.following).toBe(true);
    const mid=cube.toString();
    const remaining=guide.rows;
    guide.advance('D',cube.applyMove('D').toString());
    expect(guide.rows).toEqual([]);
    guide.undo(mid);
    expect(guide.rows).toEqual(remaining);
    guide.undo(request.state);
    expect(guide.rows).toEqual(original);
    guide.reset();
    expect(guide.rows).toEqual([]);
  } finally {
    guide.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it('prioritizes broken completed F2L slots from restoreSlots before normal slots and marks them recovery',()=>{
  const cube = new Cube().applyMoves("z2 R U R' U' L' U' L");
  const unsolved = recognizeF2L(cube.state).slots.filter(s=>!s.solved);
  expect(unsolved.length).toBeGreaterThanOrEqual(2);
  const [normalSlot, brokenCompletedSlot] = unsolved;

  const rows = buildLivePlan({
    state: cube.toString(),
    goal: 'f2l',
    full: false,
    trainer: false,
    slot: normalSlot!.id,
    restoreSlots: [brokenCompletedSlot!.id],
  });
  expect(rows[0]?.stage).toBe('f2l');
  expect(rows[0]?.goal).toBe(brokenCompletedSlot!.id);
  expect(rows[0]?.recovery).toBe(true);
  const laterNormal = rows.slice(1).find(r=>r.stage === 'f2l' && r.goal === normalSlot!.id);
  expect(laterNormal?.recovery).toBe(false);
  expect(recognizeF2L(cube.clone().applyMoves(rows.flatMap(r=>r.moves)).state).f2lSolved).toBe(true);

  const fullRows = buildLivePlan({
    state: cube.toString(),
    goal: 'pll',
    full: true,
    trainer: false,
    slot: normalSlot!.id,
    restoreSlots: [brokenCompletedSlot!.id],
  });
  expect(fullRows[0]?.goal).toBe(brokenCompletedSlot!.id);
  expect(fullRows[0]?.recovery).toBe(true);
});

it('labels cheaperRoute inverse recovery on regression, merges same-face turns, and supports multi-move detours',()=>{
  // Breaking Cross with an unrelated face (D) keeps separate Cross recovery row above previous F2L row
  const prevF2L = [
    {stage:'f2l' as const, goal:'0:24', moves:['R','U',"R'"]},
    {stage:'oll' as const, moves:['F','R','U',"R'","U'","F'"]},
  ];
  const freshCross = [
    {stage:'cross' as const, recovery:true, moves:['D','R','F',"D'",'L']},
    {stage:'f2l' as const, goal:'0:24', moves:['U','R','U',"R'",'U','R',"U'","R'"]},
    {stage:'oll' as const, moves:['F','R','U',"R'","U'","F'"]},
  ];
  const routeCross = cheaperRoute(freshCross, prevF2L, 'D');
  expect(routeCross[0]).toEqual({stage:'cross', recovery:true, moves:["D'"]});
  expect(routeCross.slice(1)).toEqual(prevF2L);

  // When inverse shares a face with previous[0].moves[0] (R' -> R + R U R'), merge to R2 U R' (no back-and-forth)
  const mergedCross = cheaperRoute(freshCross, prevF2L, "R'");
  expect(mergedCross[0]).toEqual({stage:'f2l', goal:'0:24', recovery:true, moves:['R2','U',"R'"]});
  expect(mergedCross.slice(1)).toEqual(prevF2L.slice(1));

  // Breaking F2L while on OLL with an unrelated face (L) labels recovery as f2l (preserving goal) above OLL
  const prevOLL = [{stage:'oll' as const, pattern:'corner_sune', moves:['R','U',"R'",'U','R','U2',"R'"]}];
  const freshF2L = [
    {stage:'f2l' as const, goal:'0:24', recovery:true, moves:['U','R','U',"R'",'U2','R',"U'","R'"]},
    {stage:'oll' as const, pattern:'corner_sune', moves:['R','U',"R'",'U','R','U2',"R'"]},
  ];
  const routeF2L = cheaperRoute(freshF2L, prevOLL, 'L');
  expect(routeF2L[0]).toEqual({stage:'f2l', goal:'0:24', recovery:true, moves:["L'"]});
  expect(routeF2L.slice(1)).toEqual(prevOLL);

  // Multi-move detour and recovery-on-recovery simplify cleanly (e.g. D + D -> D2)
  const routeDoubleD = cheaperRoute(freshCross, prevOLL, ['D', 'D']);
  expect(routeDoubleD[0]).toEqual({stage:'cross', recovery:true, moves:['D2']});
  expect(routeDoubleD.slice(1)).toEqual(prevOLL);
});

it('recovers F2L default L D\' L\' after R U F R in at most 3 moves (R\' F\' R\'), even on fast turns before worker replies',()=>{
  vi.useFakeTimers();
  let worker: { onmessage:(event:unknown)=>void; terminate:()=>void } | undefined;
  const posted: {id:number; request:LiveRequest}[] = [];
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('Worker', class {
    onmessage = () => {};
    terminate() {}
    constructor() { worker = this; }
    postMessage(message: typeof posted[number]) { posted.push(message); }
  });
  const guide = new LiveGuide(() => {});
  // Default F2L preset L D' L' followed by initial z2
  const cube = new Cube().applyMoves(['L', "D'", "L'", 'z2']);
  const baseReq = (c: Cube): LiveRequest => ({state: c.toString(), goal: 'f2l', full: false, trainer: false});
  const flush = () => {
    vi.advanceTimersByTime(40);
    const job = posted.at(-1)!;
    worker!.onmessage({data: {id: job.id, rows: buildLivePlan(job.request)}});
  };
  try {
    guide.sync(baseReq(cube), false);
    flush();
    expect(guide.rows[0]?.moves).toEqual(['R', 'U', "R'"]);

    // Play R U (following), then rapid double mistake F R BEFORE worker responds to F
    for (const m of ['R', 'U', 'F', 'R']) {
      cube.applyMove(m);
      guide.advance(m, cube.toString());
      guide.sync(baseReq(cube), false);
    }
    flush();

    const flat = guide.rows.flatMap(r => r.moves);
    expect(flat.length).toBeLessThanOrEqual(3);
    expect(flat).toEqual(["R'", "F'", "R'"]);
    expect(recognizeF2L(cube.clone().applyMoves(flat).state).f2lSolved).toBe(true);
  } finally {
    guide.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it('keeps lockedStage across 1-move recovery in CFOP T-perm, handles rapid mistakes, respects explicitSlot vs restoreSlots, and blocks stale scope retention',()=>{
  vi.useFakeTimers();
  let worker: { onmessage:(event:unknown)=>void; terminate:()=>void } | undefined;
  const posted: {id:number; request:LiveRequest}[] = [];
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('Worker', class {
    onmessage = () => {};
    terminate() {}
    constructor() { worker = this; }
    postMessage(message: typeof posted[number]) { posted.push(message); }
  });
  const guide = new LiveGuide(() => {});
  const flush = () => {
    vi.advanceTimersByTime(40);
    const job = posted.at(-1)!;
    worker!.onmessage({data: {id: job.id, rows: buildLivePlan(job.request)}});
  };
  try {
    // 1. CFOP T-perm: 10 moves in -> wrong D -> D' recovery keeps lockedStage === 'pll'
    const cube = new Cube().applyMoves(pllPreset('corner_adjacent', 0, 0));
    const reqFor = (c: Cube): LiveRequest => ({state: c.toString(), goal: 'pll', full: true, trainer: false});
    guide.sync(reqFor(cube), false);
    flush();
    const tMoves = guide.rows[0]!.moves;
    expect(tMoves.length).toBeGreaterThanOrEqual(14);
    for (const m of tMoves.slice(0, 10)) {
      cube.applyMove(m);
      guide.advance(m, cube.toString());
      guide.sync(reqFor(cube), false);
    }
    // The user can correct the error before the worker sees it.
    for (const move of ['D', "D'"]) {
      cube.applyMove(move);
      guide.advance(move, cube.toString());
      guide.sync(reqFor(cube), false);
    }
    expect(guide.lockedStage).toBe('pll');
    expect(guide.rows.flatMap(row => row.moves)).toEqual(tMoves.slice(10));

    // Wrong turn D
    cube.applyMove('D');
    guide.advance('D', cube.toString());
    guide.sync(reqFor(cube), false);
    flush();
    expect(guide.rows[0]).toMatchObject({stage: 'cross', recovery: true, moves: ["D'"]});
    expect(guide.rows[1]?.stage).toBe('pll');

    // Wrong second turn D (forgot Shift) -> recovers via D2 + remaining 4 PLL moves instead of 40+ moves!
    cube.applyMove('D');
    guide.advance('D', cube.toString());
    guide.sync(reqFor(cube), false);
    flush();
    expect(guide.rows[0]).toMatchObject({stage: 'cross', recovery: true, moves: ['D2']});
    expect(moveCount(guide.rows)).toBe(1 + (tMoves.length - 10));

    // Apply D2 recovery -> transitions to remaining PLL row with lockedStage === 'pll'
    cube.applyMove('D2');
    guide.advance('D2', cube.toString());
    expect(guide.rows[0]?.stage).toBe('pll');
    expect(guide.lockedStage).toBe('pll');
    expect(cube.clone().applyMoves(guide.rows.flatMap(r => r.moves)).isSolved()).toBe(true);

    // 2. Same state with explicitSlot change must NOT be retained as stale plan; explicitSlot overrides restoreSlots
    guide.reset();
    const f2lCube = new Cube().applyMoves("z2 R U R' U' L' U' L");
    const unsolved = recognizeF2L(f2lCube.state).slots.filter(s => !s.solved);
    const [slotA, slotB] = unsolved;
    const normal:LiveRequest = {state: f2lCube.toString(), goal:'f2l', full:false, trainer:false};
    guide.sync(normal, false);
    flush();
    // Reopening a different pair can return to the exact state before insertion.
    const reopened = unsolved.find(s=>s.id !== guide.rows[0]?.goal)!;
    guide.sync({...normal, restoreSlots:[reopened.id]}, false);
    flush();
    expect(guide.rows[0]).toMatchObject({goal:reopened.id, recovery:true});
    guide.reset();
    guide.sync({state: f2lCube.toString(), goal: 'f2l', full: false, trainer: false, restoreSlots: [slotA!.id]}, false);
    flush();
    expect(guide.rows[0]?.goal).toBe(slotA!.id);
    expect(guide.rows[0]?.recovery).toBe(true);

    // User explicitly picks slotB on the same cube state -> must replan for slotB (not retained!)
    guide.sync({
      state: f2lCube.toString(), goal: 'f2l', full: false, trainer: false,
      slot: slotB!.id, explicitSlot: true, restoreSlots: [slotA!.id],
    }, false);
    flush();
    expect(guide.rows[0]?.goal).toBe(slotB!.id);
    expect(guide.rows[0]?.recovery).toBe(false);
  } finally {
    guide.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it('restores a manually solved BL pair even when breaking it returns to an earlier cached position',()=>{
  vi.useFakeTimers();
  vi.stubGlobal('window',globalThis);
  vi.stubGlobal('Worker',class {
    onmessage = (_event: unknown) => {};
    terminate() {}
    postMessage({id,request}:{id:number;request:LiveRequest}) {
      this.onmessage({data:{id,rows:buildLivePlan(request)}});
    }
  });
  const guide = new LiveGuide(()=>{});
  const cube = new Cube().applyMoves(F2L_FOUR_PRESETS.balanced.moves).applyMove('z2');
  const start = cube.toString();
  const bl = recognizeF2L(cube.state).slots.find(s=>slotCode(s.sides)==='BL')!.id;
  const sync = (restoreSlots:string[])=>{
    guide.sync({state:cube.toString(),goal:'f2l',trainer:false,full:false,restoreSlots},false);
    vi.advanceTimersByTime(40);
  };
  try {
    sync([]);
    expect(guide.rows[0]?.goal).not.toBe(bl);
    for (const move of ['L',"U'","L'"]) {
      guide.advance(move,cube.applyMove(move).toString());
      sync([]);
    }
    expect(recognizeF2L(cube.state).slots.find(s=>s.id===bl)?.solved).toBe(true);
    for (const move of ['L','U',"L'"]) {
      guide.advance(move,cube.applyMove(move).toString());
      sync([bl]);
    }
    expect(cube.toString()).toBe(start);
    expect(guide.rows[0]).toMatchObject({stage:'f2l',goal:bl,recovery:true});
    expect(recognizeF2L(cube.applyMoves(guide.rows[0]!.moves).state).slots.find(s=>s.id===bl)?.solved).toBe(true);
  } finally {
    guide.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it('retains the whole active row in LiveGuide.queue, drops completed rows, restores on undo, and sends restoreSlots',()=>{
  vi.useFakeTimers();
  let worker: { onmessage:(event:unknown)=>void; terminate:()=>void } | undefined;
  const posted: {id:number; request:LiveRequest}[]=[];
  vi.stubGlobal('window',globalThis);
  vi.stubGlobal('Worker',class {
    onmessage=()=>{};
    terminate() {}
    constructor() { worker=this; }
    postMessage(message:typeof posted[number]) { posted.push(message); }
  });
  const guide = new LiveGuide(()=>{});
  const cube = new Cube().applyMoves("z2 R U R' U' L' U' L");
  const startState = cube.toString();
  const baseReq:LiveRequest = {state:startState,goal:'f2l',full:false,trainer:false};
  try {
    guide.sync(baseReq,false);
    vi.advanceTimersByTime(40);
    const firstJob = posted.at(-1)!;
    const initialRows = buildLivePlan(firstJob.request);
    expect(initialRows.length).toBeGreaterThanOrEqual(2);
    expect(initialRows[0]!.moves.length).toBeGreaterThanOrEqual(2);
    worker!.onmessage({data:{id:firstJob.id, rows:initialRows}});

    const row0Moves = initialRows[0]!.moves;
    const states: string[] = [startState];

    // Step through row 0: queue retains full active row while in progress
    for (let i = 0; i < row0Moves.length - 1; i++) {
      const m = row0Moves[i]!;
      cube.applyMove(m);
      const nextState = cube.toString();
      guide.advance(m, nextState);
      states.push(nextState);
      expect(guide.following).toBe(true);
      expect(guide.queue.length).toBe(initialRows.length);
      expect(guide.queue[0]!.moves).toEqual(row0Moves);
      expect(guide.rows[0]!.moves).toEqual(row0Moves.slice(i + 1));
    }

    // Complete row 0: completed row is dropped from queue
    const lastMove = row0Moves.at(-1)!;
    cube.applyMove(lastMove);
    const afterRow0 = cube.toString();
    guide.advance(lastMove, afterRow0);
    expect(guide.following).toBe(false);
    expect(guide.queue.length).toBe(initialRows.length - 1);
    expect(guide.queue[0]).toEqual(initialRows[1]);

    // Undo back into row 0: full active row and following state are restored
    const beforeLastMove = states.at(-1)!;
    guide.undo(beforeLastMove);
    expect(guide.following).toBe(true);
    expect(guide.queue.length).toBe(initialRows.length);
    expect(guide.queue[0]!.moves).toEqual(row0Moves);
    expect(guide.rows[0]!.moves).toEqual([lastMove]);

    // Re-complete row 0, then deviate to verify restoreSlots contains completed F2L slot
    guide.advance(lastMove, afterRow0);
    const brokenCube = Cube.fromString(afterRow0).applyMove('D');
    guide.advance('D', brokenCube.toString());
    guide.sync({...baseReq, state:brokenCube.toString()}, false);
    vi.advanceTimersByTime(40);
    const recoveryJob = posted.at(-1)!;
    expect(recoveryJob.request.restoreSlots).toContain(initialRows[0]!.goal);
  } finally {
    guide.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it('names all 78 actual positions independently of their two-look algorithms',()=>{
  for (const [i,item] of LL_CASES.entries()) {
    const cube = new Cube().applyMoves(llPreset(item, i%4, (i+1)%4));
    const row = plan(cube,item.kind)[0]!;
    expect(row.llCaseId).toBe(item.id);
    expect(lastLayerName(item.id)).toMatch(item.kind === 'pll' ? /^[A-Z][a-d]?-perm$/ : /^OLL [0-9]+/);
    if (item.id === 'PLL Jb') {
      expect(row.pattern).toBe('corner_adjacent');
      expect(lastLayerName(row.llCaseId!)).toBe('Jb-perm');
    }
  }
  expect(lastLayerName('OLL 27')).toBe('OLL 27 · Sune');
});

it('keeps AUF separate and names each PLL practice button after the case it creates',()=>{
  for (const id of Object.keys(pllDrillNames) as (keyof typeof pllDrillNames)[]) {
    const row = plan(new Cube().applyMoves(pllPreset(id,2,1)),'pll')[0]!;
    if (id === 'auf_only') expect(row.llCaseId).toBeUndefined();
    else expect(lastLayerName(row.llCaseId!)).toBe(pllDrillNames[id]);
  }
  const cube = new Cube().applyMoves("z2 R U R'");
  const slots = recognizeF2L(cube.state).slots;
  expect(slots.map(s=>slotCode(s.sides)).sort()).toEqual(['BL','BR','FL','FR']);
  expect(plan(cube,'f2l')[0]?.slotCode).toBe('FR');
});

it('keeps F2L numbers stable under AUF and rotations and leaves other slots unnumbered',()=>{
  for (const hold of ['', 'y', 'y2', "y'", 'x', "z'"]) {
    for (const u of ['', 'U', 'U2', "U'"]) {
      const cube = new Cube().applyMoves("z2 R U R'").applyMoves([u,hold].filter(Boolean));
      const slots = recognizeF2L(cube.state).slots;
      expect(slots.map(f2lNumber).filter(Boolean)).toEqual([1]);
      expect(plan(cube,'f2l')[0]?.f2lCase).toBe(1);
    }
  }
  const cube = new Cube().applyMoves("z2 F' U F U' R' U' R");
  const other = recognizeF2L(cube.state).slots.filter(s=>s.edge.zone === 'other_slot' || s.corner.zone === 'other_slot');
  expect(other.length).toBeGreaterThan(0);
  for (const slot of other) expect(f2lNumber(slot)).toBeUndefined();
});

// Enumerate the FR pair using insertions and U turns. The white corner
// sticker and one edge sticker determine the pair's complete pose.
it('groups all 150 valid FR poses into 41 F2L numbers plus solved',()=>{
  const queue = [new Cube().applyMove('z2')];
  const seen = new Set<string>();
  const numbers = new Set<number>();
  for (const cube of queue) {
    const slot = recognizeF2L(cube.state).slots.find(s=>slotCode(s.sides) === 'FR')!;
    const key = slot.corner.stickers[0] + ':' + slot.edge.stickers[0];
    if (seen.has(key)) continue;
    seen.add(key);
    const id = f2lNumber(slot);
    if (slot.solved) expect(id).toBeUndefined();
    else if (id) numbers.add(id);
    else throw new Error('Missing F2L number for ' + key);
    for (const move of ["R U R'", "F' U F", "U"]) queue.push(cube.clone().applyMoves(move));
  }
  expect(seen.size).toBe(150);
  expect([...numbers].sort((a,b)=>a-b)).toEqual(Array.from({length:41},(_,i)=>i+1));
});
it('optimizes four pairs without losing the Cross or a completed slot',()=>{
  let saved = 0;
  for (const preset of Object.values(F2L_FOUR_PRESETS)) {
    const cube = new Cube().applyMoves(preset.moves).applyMove('z2');
    const baseline = plan(cube,'f2l');
    const rows = buildLivePlan({state:cube.toString(),goal:'f2l',fourPairs:true,full:false,trainer:false});
    if (preset.id === 'balanced') expect(moveCount(rows)).toBeLessThanOrEqual(14);
    if (preset.id === 'hard') expect(moveCount(rows)).toBeLessThanOrEqual(23);
    expect(moveCount(rows)).toBeLessThanOrEqual(moveCount(baseline));
    saved += moveCount(baseline)-moveCount(rows);
    for (const row of rows) {
      const before = recognizeF2L(cube.state);
      cube.applyMoves(row.moves);
      const after = recognizeF2L(cube.state);
      expect(after.crossSolved).toBe(true);
      expect(before.slots.filter(s=>s.solved || s.id === row.goal).every(s=>after.slots[s.slot]!.solved)).toBe(true);
    }
    expect(recognizeF2L(cube.state).f2lSolved).toBe(true);
  }
  expect(saved).toBeGreaterThan(0);
});

it('checks the actual last layer before offering a one-look finish',()=>{
  const seen = new Set<string>();
  for (const item of LL_CASES) {
    const cube = new Cube().applyMoves(llPreset(item,1,2));
    const rows = plan(cube,'pll',true,'xxcross-1lll');
    if (rows[0]?.oneLook) {
      seen.add(rows[0].stage);
      expect(rows).toHaveLength(1);
      expect(rows[0].llCaseId).toBe(item.id);
    }
    expect(cube.applyMoves(rows.flatMap(r=>r.moves)).isSolved()).toBe(true);
  }
  expect([...seen].sort()).toEqual(['oll','pll']);
});


it('finds a joint Cross and pair setup within the turn limit',()=>{
  const cube = new Cube().applyMoves(F2L_FOUR_PRESETS.balanced.moves).applyMove('z2').applyMove('R');
  const candidates = extendedCross(cube,5);
  expect(candidates.length).toBeGreaterThan(0);
  for (const moves of candidates) {
    const result = recognizeF2L(cube.clone().applyMoves(moves).state);
    expect(moves.length).toBeLessThanOrEqual(5);
    expect(result.crossSolved && result.slots.some(s=>s.solved)).toBe(true);
  }
});
