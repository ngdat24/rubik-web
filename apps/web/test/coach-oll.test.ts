import { Cube, f2lSolved, invert } from '@rubik/engine';
import { expect, it, vi } from 'vitest';
import { CoachClient } from '../src/coach/client';
import { ollPreset, recognizeOLL } from '../src/coach/oll';
import { solveOLL } from '../src/coach/oll-solver';
import { isOLLReply, isOLLRequest, OLL_CASES } from '../src/coach/protocol';
import type { OLLRequest } from '../src/coach/protocol';

function request(scrambleMoves:string[]):OLLRequest {
  return {stage:'oll',method:'cfop',targetCenter:0,frontCenter:2,intent:'alternative',
    scrambleMoves,userMoves:[],sessionId:'test',revision:1,requestId:'first'};
}

const orientations = ['', 'x','x2',"x'",'z',"z'"].flatMap(tilt=>
  ['', 'y','y2',"y'"].map(yaw=>[tilt,yaw].filter(Boolean)));

it('recognizes ten cases under every U setup and all 24 holds, and verifies both options',()=>{
  for (const id of OLL_CASES) for (let auf=0;auf<4;auf++) for (const rotation of orientations) {
    const moves = [...ollPreset(id,auf),...rotation];
    const cube = new Cube().applyMoves(moves);
    const rec = recognizeOLL(cube.state);
    expect(rec.caseId,moves.join(' ')).toBe(id);
    expect(rec.equivalentAufs).toContain((4-auf)%4);
    const count = id==='edge_dot' ? 4 : id==='edge_line' || id==='corner_h' ? 2 : 1;
    expect(rec.equivalentAufs).toHaveLength(count);
    const reply = solveOLL(request(moves));
    if (reply.status!=='ready') throw new Error(id+' '+reply.status);
    expect(isOLLReply(reply)).toBe(true);
    expect(Boolean(reply.alternative)).toBe(count>1);
    for (const step of [reply.step,reply.alternative]) {
      if (!step) continue;
      const after = cube.clone().applyMoves(step.moves);
      expect(step.after).toBe(after.toString());
      expect(step.focus.every(i=>cube.state[i]===3)).toBe(true);
      expect(step.target.every(i=>cube.state[i]!==3 && Math.floor(i/9)===rec.topFace)).toBe(true);
      expect(f2lSolved(after.state,(rec.topFace+3)%6)).toBe(true);
      const indices = step.phase==='edges' ? [1,3,5,7] : [0,1,2,3,4,5,6,7,8];
      expect(indices.every(i=>after.state[rec.topFace*9+i]===3)).toBe(true);
    }
  }
});

it('finishes all 216 last-layer orientation patterns in at most two steps including skips',()=>{
  const variants = (prefix:string) => [[], ...OLL_CASES.filter(id=>id.startsWith(prefix))
    .flatMap(id=>[0,1,2,3].map(turns=>ollPreset(id,turns).slice(1)))];
  const patterns = new Set<string>();
  for (const corners of variants('corner')) for (const edges of variants('edge')) {
    const req = request(['z2',...corners,...edges]);
    const cube = new Cube().applyMoves(req.scrambleMoves);
    patterns.add(cube.state.map(color=>Number(color===3)).join(''));
    for (let i=0;i<2;i++) {
      const reply = solveOLL(req);
      if (reply.status==='goalReached'||reply.status==='solved') break;
      if (reply.status!=='ready') throw new Error(reply.status);
      req.userMoves.push(...reply.step.moves);
      cube.applyMoves(reply.step.moves);
      expect(f2lSolved(cube.state,3)).toBe(true);
    }
    expect(cube.state.slice(0,9).every(color=>color===3)).toBe(true);
  }
  expect(patterns.size).toBe(216);
});

it('rejects broken F2L and malformed messages, and distinguishes OLL from PLL completion',()=>{
  expect(solveOLL(request(['z2','R'])).status).toBe('unsupported');
  expect(recognizeOLL(new Cube().applyMoves('z2 R').state)).toMatchObject({phase:'blocked',focus:[],target:[]});
  expect(solveOLL(request(['z2','U'])).status).toBe('goalReached');
  expect(solveOLL(request(['z2'])).status).toBe('solved');
  const req = request(invert("R U R' U R U2 R'"));
  expect(solveOLL({...req,targetCenter:3}).status).toBe('ready');
  expect(solveOLL({...req,userMoves:['?']}).status).toBe('invalid');
  for (const invalid of [{method:'beginner'},{stage:'f2l'},{preferredGoal:'0:24'},{intent:'bad'},
    {frontCenter:3},{userMoves:Array(2001).fill('U')}]) {
    expect(isOLLRequest({...req,...invalid})).toBe(false);
  }
  const reply = solveOLL(request(ollPreset('corner_h')));
  if (reply.status!=='ready') throw new Error(reply.status);
  expect(isOLLReply({...reply,alternative:reply.step})).toBe(false);
  for (const invalid of [{moves:['x']},{moves:[]},{caseId:'bad'},{phase:'edges'},
    {focus:[100]},{target:reply.step.focus},{equivalentAufs:[4]},{after:''}]) {
    expect(isOLLReply({...reply,step:{...reply.step,...invalid}})).toBe(false);
  }
});

it('routes OLL through the client, ignores stale requests and rejects a wrong-stage reply',async()=>{
  const workers = [0,1].map(()=>({postMessage:vi.fn(),terminate:vi.fn(),onmessage:vi.fn()}));
  const client = new CoachClient(vi.fn().mockReturnValueOnce(workers[0]).mockReturnValueOnce(workers[1]));
  const req = request(ollPreset('edge_line'));
  const pending = client.solve(req);
  const next = {...req,revision:2};
  const current = client.solve(next);
  await expect(pending).rejects.toMatchObject({name:'AbortError'});
  workers[1]!.onmessage({data:solveOLL(req)});
  workers[1]!.onmessage({data:solveOLL(next)});
  expect((await current).revision).toBe(2);
  const failed = client.solve(req);
  workers[1]!.onmessage({data:{...solveOLL(req),stage:'f2l'}});
  await expect(failed).rejects.toThrow('unavailable');
  client.dispose();
});
