import { expect, it, vi } from 'vitest';
import { Cube, crossSolved, f2lSolved, pairSolved } from '@rubik/engine';
import { CoachClient } from '../src/coach/client';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { solveF2L, verifyF2LStep } from '../src/coach/f2l-solver';
import { isCoachReply, isCoachRequest, isF2LReply, isF2LRequest } from '../src/coach/protocol';
import type { F2LRequest, F2LStep } from '../src/coach/protocol';

function lesson(moves:string, preferredGoal = '0:24'):F2LRequest {
  return {
    sessionId:'lesson', requestId:'test', revision:3, method:'cfop', stage:'f2l',
    targetCenter:0, frontCenter:2, intent:'hint', preferredGoal,
    scrambleMoves:[], userMoves:['z2', ...moves.split(' ').filter(Boolean)],
  };
}
const cases = [
  ['top_paired', "R U R'"],
  ['top_separate', "R U' R'"],
  ['corner_in_slot', "R U R' L' U' L"],
  ['edge_in_slot', "R U R' L' U L"],
  ['same_wrong_slot', "R U R' B U2 B'"],
  ['split_slots', "R U R' L' U' L2 U2 L' R' U R"],
  ['both_misoriented', "R U' R2 U' R F' U' F"],
  ['edge_flipped', "R U' R' U F' U2 F U2 F' U F"],
  ['corner_twisted', "L' U2 L B U' B' R' U' R F U2 F'"],
];
const start = (req:F2LRequest) => new Cube().applyMoves([...req.scrambleMoves, ...req.userMoves]);
function ready(req:F2LRequest) {
  const reply = solveF2L(req);
  if (reply.status !== 'ready') throw new Error(reply.status + ' on ' + req.userMoves.join(' '));
  expect(isF2LReply(reply)).toBe(true);
  return reply;
}
function replay(req:F2LRequest, step:F2LStep) {
  const cube = start(req);
  const initial = recognizeF2L(cube.state, req.targetCenter);
  const goal = initial.slots.find(s => s.id === step.goal)!;
  const keep = initial.slots.filter(s => s.solved);
  expect(goal.solved).toBe(false);
  if (req.preferredGoal) expect(step.goal).toBe(req.preferredGoal);
  expect(step.preserved).toEqual(['cross', ...keep.map(s => s.id)]);
  expect(step.focus.map(f => f.from)).toEqual([goal.corner.stickers, goal.edge.stickers]);
  for (const e of step.evidence) {
    if (e.reason === 'insert') {
      expect(['top_paired', 'top_separate']).toContain(recognizeF2L(cube.state, req.targetCenter).slots[goal.slot]!.caseType);
    }
    cube.applyMoves(step.moves.slice(...e.steps));
    expect(crossSolved(cube.state, initial.crossFace)).toBe(true);
    for (const s of keep) expect(pairSolved(cube.state, initial.crossFace, s.slot)).toBe(true);
    const current = recognizeF2L(cube.state, req.targetCenter).slots[goal.slot]!;
    expect([e.corner, e.edge]).toEqual([current.corner.stickers, current.edge.stickers]);
    if (e.reason === 'pair') expect(current.caseType).toBe('top_paired');
  }
  expect(pairSolved(cube.state, initial.crossFace, goal.slot)).toBe(true);
  expect(cube.toString()).toBe(step.after);
  return cube;
}

it.each(cases)('inserts the requested pair from %s and verifies a different insertion side', (kind, moves) => {
  const req = lesson(moves!, kind === 'corner_twisted' ? '0:12' : '0:24');
  req.intent = 'alternative';
  expect(recognizeF2L(start(req).state).slots.find(s => s.id === req.preferredGoal)?.caseType).toBe(kind);
  const {step, alternative} = ready(req);
  replay(req, step);
  if (kind === 'top_separate') expect(step.moves).toEqual(['R', 'U', "R'"]);
  expect(alternative).toBeDefined();
  expect(alternative!.moves.at(-1)![0]).not.toBe(step.moves.at(-1)![0]);
  replay(req, alternative!);
});

it('solves four slots in a chosen order and can also select a goal automatically', () => {
  const req = lesson("R U R' L' U L B U B' L U L'");
  const slots = recognizeF2L(start(req).state).slots;
  expect(slots.every(s => !s.solved)).toBe(true);
  delete req.preferredGoal;
  replay(req, ready(req).step);
  for (const slot of [3, 0, 2, 1]) {
    req.preferredGoal = slots[slot]!.id;
    if (recognizeF2L(start(req).state).slots[slot]!.solved) continue;
    const {step} = ready(req);
    replay(req, step);
    req.userMoves.push(...step.moves);
    req.revision++;
  }
  expect(f2lSolved(start(req).state, 3)).toBe(true);
});

it('covers the 150 corner/edge placements with the other three slots locked', () => {
  // Five possible positions per piece (upper layer or RF), with three
  // orientations of the corner and two of the edge: 5 × 3 × 5 × 2.
  const seen = new Set<string>();
  const queue = [''];
  for (const moves of queue) {
    const req = lesson(moves.trim());
    const state = recognizeF2L(start(req).state);
    const pair = state.slots[0]!;
    const key = [pair.corner.stickers[0], pair.edge.stickers[0]].join('/');
    if (seen.has(key)) continue;
    seen.add(key);
    expect(state.slots.slice(1).every(s => s.solved)).toBe(true);
    if (!pair.solved) replay(req, ready(req).step);
    for (const trigger of ['U', "R U R'", "F' U F"]) queue.push(moves + ' ' + trigger);
  }
  expect(seen.size).toBe(150);
});

it('keeps the goal by color in all 24 orientations', () => {
  const seen = new Set<string>();
  const queue:string[][] = [[]];
  for (const rotations of queue) {
    const req = lesson("R U R' L' U' L2 U2 L' R' U R");
    req.userMoves.push(...rotations);
    const key = start(req).toString();
    if (seen.has(key)) continue;
    seen.add(key);
    replay(req, ready(req).step);
    for (const axis of ['x','y','z']) queue.push([...rotations, axis]);
  }
  expect(seen.size).toBe(24);
});

it('takes the Cross color from the request, including after whole-cube rotations', () => {
  const colors = new Set<number>();
  for (const rotation of [[], ['x'], ["x'"], ['x2'], ['z'], ["z'"]]) {
    const req = lesson("R U R'");
    req.scrambleMoves = rotation;
    const cube = start(req);
    req.targetCenter = cube.state[31]!;
    req.frontCenter = cube.state[22]!;
    req.preferredGoal = recognizeF2L(cube.state, req.targetCenter).slots[0]!.id;
    colors.add(req.targetCenter);
    req.userMoves.push('x', 'y');
    replay(req, ready(req).step);
  }
  expect(colors.size).toBe(6);
});

it('reports invalid goals, missing Cross, completed goals and time limits without moves', () => {
  expect(solveF2L(lesson('')).status).toBe('solved');
  expect(solveF2L(lesson('U')).status).toBe('goalReached');
  expect(solveF2L(lesson("R U R'",'0:12')).status).toBe('goalReached');
  expect(solveF2L(lesson("R U R'",'0:14')).status).toBe('invalid');
  expect(solveF2L(lesson('F')).status).toBe('unsupported');
  expect(solveF2L(lesson("R U R'"),0).status).toBe('timeout');
  expect(solveF2L(lesson('invalid')).status).toBe('invalid');
});

it('refuses fake evidence, broken Cross, and disturbed neighboring pairs', () => {
  const req = lesson("R U R'");
  const cube = start(req);
  const original = cube.toString();
  const goal = req.preferredGoal!;
  for (const path of [[['R']], [["U'"]], [["L'", 'U', 'L']], [['x']], [[]]]) {
    expect(verifyF2LStep(cube, 0, goal, path)).toBeUndefined();
  }
  expect(cube.toString()).toBe(original);
  const reply = ready(req);
  expect(isCoachRequest(req)).toBe(false);
  expect(isCoachReply(reply)).toBe(false);
  expect(isF2LRequest({...req, method:'beginner'})).toBe(false);
  expect(isF2LRequest({...req, state:cube.state})).toBe(false);
  for (const patch of [{moves:['x']}, {focus:[]}, {evidence:[]}, {evidence:[{reason:'insert',steps:[1,3]}]}]) {
    expect(isF2LReply({...reply, step:{...reply.step, ...patch}})).toBe(false);
  }
});

it('dispatches through the real worker handler and honors cancellation and tickets', async () => {
  const worker = {postMessage:vi.fn(), terminate:vi.fn(), onmessage:vi.fn()};
  vi.stubGlobal('self', worker);
  const client = new CoachClient(() => worker as unknown as Worker);
  try {
    await import('../src/coach/worker');
    const dispatch = worker.onmessage;
    const req = lesson("R U R'");
    const first = client.solve(req);
    const current = client.solve({...req, revision:4});
    await expect(first).rejects.toMatchObject({name:'AbortError'});
    const task = worker.postMessage.mock.calls.at(-1)![0];
    await dispatch({data:task});
    const response = worker.postMessage.mock.calls.at(-1)![0];
    worker.onmessage({data:{...response, revision:3}});
    worker.onmessage({data:response});
    expect(await current).toMatchObject({stage:'f2l',status:'ready',revision:4});
    const wrong = client.solve(req);
    worker.onmessage({data:ready(lesson("L' U L", '0:12'))});
    await expect(wrong).rejects.toThrow('unavailable');
  } finally {
    client.dispose();
    vi.unstubAllGlobals();
  }
});
