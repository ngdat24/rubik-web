import { Cube, f2lSolved } from '@rubik/engine';
import { expect, it, vi } from 'vitest';
import { CoachClient } from '../src/coach/client';
import { PLL_ALGORITHMS, pllPreset, recognizePLL } from '../src/coach/pll';
import { solvePLL } from '../src/coach/pll-solver';
import { isPLLReply, isPLLRequest, PLL_CASES } from '../src/coach/protocol';
import type { PLLRequest } from '../src/coach/protocol';

function request(scrambleMoves:string[]):PLLRequest {
  return {stage:'pll',method:'cfop',targetCenter:0,frontCenter:2,intent:'alternative',
    scrambleMoves,userMoves:[],sessionId:'pll',revision:0,requestId:'first'};
}

const orientations = ['', 'x','x2',"x'",'z',"z'"].flatMap(tilt=>
  ['', 'y','y2',"y'"].map(yaw=>[tilt,yaw].filter(Boolean)));

it('recognizes six cases with independent U setups, final offsets, and all holds',()=>{
  for (const id of PLL_CASES) for (let u=0;u<4;u++) for (const hold of orientations) {
    const moves = [...pllPreset(id,u,(u+1)%4),...hold];
    const cube = new Cube().applyMoves(moves);
    const rec = recognizePLL(cube.state);
    expect(rec.caseId,moves.join(' ')).toBe(id);
    const count = id==='edge_h' || id==='corner_diagonal' ? 4 : id==='edge_z' ? 2 : 1;
    expect(rec.equivalentAufs).toHaveLength(count);
    expect(rec.equivalentAufs).toContain((4-u)%4);
    const reply = solvePLL(request(moves));
    if (reply.status!=='ready') throw new Error(id+' '+moves.join(' ')+' '+reply.status);
    expect(isPLLReply(reply)).toBe(true);
    expect(Boolean(reply.alternative)).toBe(count>1);
    for (const step of [reply.step,reply.alternative]) {
      if (!step) continue;
      const after = cube.clone().applyMoves(step.moves);
      expect(step.after).toBe(after.toString());
      expect(step.target.map(i=>after.state[i])).toEqual(step.focus.map(i=>cube.state[i]));
      expect(f2lSolved(after.state,(rec.topFace+3)%6)).toBe(true);
      const top = after.state.slice(9*rec.topFace,9*rec.topFace+9);
      expect(top.every(c=>c===3)).toBe(true);
      const next = recognizePLL(after.state);
      expect(next.headlightCount).toBe(4);
      if (step.phase==='edges') expect(next.barCount).toBe(4);
    }
  }
});

it('skips aligned phases and finishes every AUF-only case with one physical top move',()=>{
  for (const hold of orientations) for (const turns of [1,2,3]) {
    const moves = [...pllPreset('auf_only',turns),...hold];
    const reply = solvePLL(request(moves));
    if (reply.status!=='ready') throw new Error(reply.status);
    expect(isPLLReply(reply)).toBe(true);
    expect(reply.step.phase).toBe('auf');
    expect(reply.step.moves).toHaveLength(1);
    expect(new Cube().applyMoves(moves).applyMoves(reply.step.moves).isSolved()).toBe(true);
  }
});

it('replays all 288 legal PLL permutations to isSolved in at most two looks plus AUF',()=>{
  // Generate the orbit without using the recognizer, including PLL skips.
  const changes = [['U'],PLL_ALGORITHMS.corner_adjacent.split(' '),PLL_ALGORITHMS.edge_ua.split(' ')];
  const queue = [['z2']];
  const seen = new Set<string>();
  const phases = ['corners','edges','auf'];
  for (const history of queue) {
    const cube = new Cube().applyMoves(history);
    if (seen.has(cube.toString())) continue;
    seen.add(cube.toString());
    if (seen.size>288) throw new Error('Generator left the last layer');
    for (const change of changes) queue.push([...history,...change]);
    const req = request(history);
    let last = -1;
    for (let n=0;n<3 && !cube.isSolved();n++) {
      const reply = solvePLL(req);
      if (reply.status!=='ready') throw new Error(history.join(' ')+' '+reply.status);
      const {phase,moves} = reply.step;
      expect(phases.indexOf(phase)).toBeGreaterThan(last);
      last = phases.indexOf(phase);
      cube.applyMoves(moves);
      req.userMoves.push(...moves);
      expect(f2lSolved(cube.state,3)).toBe(true);
      expect(cube.state.slice(0,9).every(c=>c===3)).toBe(true);
    }
    expect(cube.isSolved()).toBe(true);
    expect(solvePLL(req).status).toBe('solved');
  }
  expect(seen.size).toBe(288);
});

it('blocks unfinished OLL or F2L, rejects malformed requests, evidence and duplicate alternatives',()=>{
  expect(solvePLL(request(['z2','R'])).status).toBe('unsupported');
  expect(solvePLL(request("z2 R U R' U R U2 R'".split(' '))).status).toBe('unsupported');
  const req = request(pllPreset('edge_h'));
  for (const invalid of [{method:'beginner'},{stage:'oll'},{preferredGoal:'0:24'},{intent:'bad'},
    {frontCenter:3},{userMoves:Array(2001).fill('U')},{userMoves:['?']}]) {
    expect(isPLLRequest({...req,...invalid})).toBe(false);
  }
  const reply = solvePLL(req);
  if (reply.status!=='ready') throw new Error(reply.status);
  expect(isPLLReply({...reply,alternative:reply.step})).toBe(false);
  for (const invalid of [{moves:['x']},{moves:[]},{caseId:'bad'},{phase:'corners'},
    {focus:[100]},{target:[]},{equivalentAufs:[4]},{after:''},{auf:4}]) {
    expect(isPLLReply({...reply,step:{...reply.step,...invalid}})).toBe(false);
  }
});

it('routes PLL in CoachClient, cancels stale requests and rejects a wrong-stage reply',async()=>{
  const workers = [0,1].map(()=>({postMessage:vi.fn(),terminate:vi.fn(),onmessage:vi.fn()}));
  const client = new CoachClient(vi.fn().mockReturnValueOnce(workers[0]).mockReturnValueOnce(workers[1]));
  const req = request(pllPreset('corner_diagonal'));
  const pending = client.solve(req);
  const next = {...req,revision:2};
  const current = client.solve(next);
  await expect(pending).rejects.toMatchObject({name:'AbortError'});
  workers[1]!.onmessage({data:solvePLL(req)});
  workers[1]!.onmessage({data:solvePLL(next)});
  expect((await current).revision).toBe(2);
  const failed = client.solve(req);
  workers[1]!.onmessage({data:{...solvePLL(req),stage:'oll'}});
  await expect(failed).rejects.toThrow('unavailable');
  client.dispose();
});
