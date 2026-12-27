import { Cube } from '@rubik/engine';
import { expect, it, vi } from 'vitest';
import { detectCFOPStage, generateCFOPRunScramble } from '../src/coach/cfop-run';
import { lastLayerName, pllDrillNames, slotCode } from '../src/coach/case-names';
import { pllPreset } from '../src/coach/pll';
import { LiveGuide } from '../src/coach/live-guide';
import { buildLivePlan } from '../src/coach/live-plan';
import { cheaperRoute, followRoute, moveCount } from '../src/coach/live-route';
import type { LiveRequest } from '../src/coach/live-route';
import { LL_CASES } from '../src/coach/ll-cases';
import { checkLLSolved, llPreset } from '../src/coach/ll-trainer';
import { f2lNumber } from '../src/coach/f2l-cases';
import { recognizeF2L } from '../src/coach/f2l-recognition';

function plan(cube:Cube, goal:LiveRequest['goal'], full=false) {
  return buildLivePlan({state:cube.toString(),goal,full,trainer:false});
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
    const rows = plan(cube,'pll',true);
    expect(cube.toString()).toBe(state);
    expect(rows[0]!.moves.length).toBeLessThanOrEqual(8);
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

it('labels cheaperRoute inverse recovery as the actual earlier broken stage and keeps it separate on regression',()=>{
  // Breaking Cross while on F2L: even when inverse move merges with previous[0].moves[0], keep separate Cross recovery row above previous
  const prevF2L = [
    {stage:'f2l' as const, goal:'0:24', moves:['R','U',"R'"]},
    {stage:'oll' as const, moves:['F','R','U',"R'","U'","F'"]},
  ];
  const freshCross = [
    {stage:'cross' as const, recovery:true, moves:['R','D','F',"D'",'L']},
    {stage:'f2l' as const, goal:'0:24', moves:['U','R','U',"R'",'U','R',"U'","R'"]},
    {stage:'oll' as const, moves:['F','R','U',"R'","U'","F'"]},
  ];
  const routeCross = cheaperRoute(freshCross, prevF2L, "R'");
  expect(routeCross[0]).toEqual({stage:'cross', recovery:true, moves:['R']});
  expect(routeCross.slice(1)).toEqual(prevF2L);

  // Breaking F2L while on OLL: label recovery as f2l (preserving broken goal) and keep separate above previous OLL row
  const prevOLL = [{stage:'oll' as const, pattern:'corner_sune', moves:['R','U',"R'",'U','R','U2',"R'"]}];
  const freshF2L = [
    {stage:'f2l' as const, goal:'0:24', recovery:true, moves:['U','R','U',"R'",'U2','R',"U'","R'"]},
    {stage:'oll' as const, pattern:'corner_sune', moves:['R','U',"R'",'U','R','U2',"R'"]},
  ];
  const routeF2L = cheaperRoute(freshF2L, prevOLL, 'R');
  expect(routeF2L[0]).toEqual({stage:'f2l', goal:'0:24', recovery:true, moves:["R'"]});
  expect(routeF2L.slice(1)).toEqual(prevOLL);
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
