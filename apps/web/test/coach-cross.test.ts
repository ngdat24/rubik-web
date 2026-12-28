import { expect,it } from 'vitest';
import { buildPredicateTables, crossSolved, Cube, FACE_NAMES, scrambleAt } from '@rubik/engine';
import { explainStep } from '../src/coach/copy';
import { solveCross, verifyStep } from '../src/coach/cross-solver';
import { isCoachReply, isCoachRequest } from '../src/coach/protocol';
import type { CoachRequest, ReasonId } from '../src/coach/protocol';

const base:CoachRequest={sessionId:'lesson',requestId:'q1',revision:0,method:'beginner',
  targetCenter:0,frontCenter:2,intent:'hint',scrambleMoves:['R','D'],userMoves:[]};
function ready(request:CoachRequest) {
  const reply=solveCross(request);
  if (reply.status!=='ready') throw new Error(reply.status);
  expect(isCoachReply(reply)).toBe(true);
  return reply;
}

it('accepts legal histories only and limits the lesson to three intents',()=>{
  expect(isCoachRequest(base)).toBe(true);
  for (const patch of [{intent:'tryMoves'},{intent:'whatBroke'},{state:new Cube().toString()},
    {userMoves:[new Cube().toString()]},{scrambleMoves:'F'},{userMoves:['4R']},
    {revision:-1},{sessionId:''},{frontCenter:3},{frontCenter:0},{targetCenter:6},
    {method:'roux'},{userMoves:Array(1999).fill('U')}]) {
    expect(isCoachRequest({...base,...patch})).toBe(false);
  }
  expect(isCoachRequest({...base,userMoves:Array(1998).fill('U')})).toBe(true);
  expect(solveCross({...base,frontCenter:3}).status).toBe('invalid');
  expect(solveCross(base,0).status).toBe('timeout');
});

it('replans on deviation and distinguishes a completed Cross from a solved cube',()=>{
  for(const face of ['R','F']) for(const userMoves of [[],['D']]) {
    const request={...base,scrambleMoves:[face,'D'],userMoves};
    const {step}=ready(request);
    expect(step.moves).toEqual([face+"'"]);
    expect(ready({...request,intent:'why'}).step).toEqual(step);
    expect(solveCross({...request,userMoves:[...userMoves,...step.moves]}).status).toBe('goalReached');
  }
  expect(solveCross({...base,userMoves:["D'","R'"]}).status).toBe('solved');
  expect(ready({...base,scrambleMoves:['U']}).step.moves).toEqual(["U'"]);
  const {step,alternative,alternatives}=ready({...base,intent:'alternative'});
  expect(alternative?.moves).not.toEqual(step.moves);
  expect(alternatives?.[0]).toEqual(alternative);
  expect(alternative?.preserved).toEqual(step.preserved);
  expect(new Cube().applyMoves(base.scrambleMoves).applyMoves(alternative!.moves).toString()).toBe(alternative!.after);
  // Multi-edge scramble returns distinct edge options for circular switching
  const multi=ready({...base,scrambleMoves:['R','U','F','L'],intent:'alternative'});
  expect((multi.alternatives?.length ?? 0)).toBeGreaterThanOrEqual(2);
  expect(new Set([multi.step.goal,...(multi.alternatives ?? []).map(s=>s.goal)]).size).toBeGreaterThanOrEqual(3);
});

const cases:[ReasonId,string,number,string][]=[
  ['direct_insert','R D',1,"R'"],
  ['align_then_insert','L2 D2',4,'D2 L2'],
  ['borrow_and_restore',"F2 R' F2",1,'F2 R F2'],
  ['setup_to_layer','R2 D2 L2',1,'L2 D2 R2'],
  ['flip_in_place',"L U' F U",4,"U' F' U L'"],
];
it.each(cases)('requires intermediate proof for %s',(reason,setup,side,solution)=>{
  const cube=new Cube().applyMoves(setup);
  const step=verifyStep(cube,0,side,solution.split(' '))!;
  expect(step.reasonIds).toContain(reason);
  const evidence=step.evidence.find(e=>e.reason===reason)!;
  const pieces=[...evidence.pieces].reverse();
  const reply={...base,status:'ready',step};
  expect(isCoachReply(reply)).toBe(true);
  expect(isCoachReply({...reply,step:{...step,evidence:[]}})).toBe(false);
  evidence.pieces=pieces;
  expect(isCoachReply(reply)).toBe(true);
  if (reason==='borrow_and_restore') {
    const missing={...evidence,pieces:pieces.filter(p=>p.role!=='borrowed')};
    expect(isCoachReply({...reply,step:{...step,evidence:[missing]}})).toBe(false);
  }
  expect(pieces.find(p=>p.role==='target')?.colors).toEqual([0,side]);
  if (reason==='borrow_and_restore') expect(pieces.find(p=>p.role==='borrowed')?.colors).toEqual([0,2]);
  expect(evidence.steps.at(-1)).toBe(step.moves.length);
  const other=reason==='direct_insert'?cases[1]!:cases[0]!;
  const valid=verifyStep(new Cube().applyMoves(other[1]),0,other[2],other[3].split(' '))!;
  expect(valid.reasonIds).not.toContain(reason);
  expect(verifyStep(cube,0,side,step.moves.slice(0,-1))).toBeUndefined();
});

it('uses the current centre after all 24 orientations and whole-cube turns',()=>{
  const seen=new Set<string>();
  for (const tilt of ['', 'x','x2',"x'",'z',"z'"]) for(const yaw of ['','y','y2',"y'"]) {
    const userMoves=[tilt,yaw].filter(Boolean);
    const start=new Cube().applyMoves([...base.scrambleMoves,...userMoves]);
    const centres=[0,1,2,3,4,5].map(i=>start.state[i*9+4]);
    seen.add(centres.join(''));
    const step=ready({...base,userMoves}).step;
    expect(step.focus[0]!.colors).toEqual([0,1]);
    expect(crossSolved(start.applyMoves(step.moves).state,centres.indexOf(0))).toBe(true);
  }
  expect(seen.size).toBe(24);
});

it('strictly grows the Cross on seeded scrambles and preserves every completed edge',()=>{
  const tables=buildPredicateTables();
  for(let n=0;n<48;n++) {
    const request:CoachRequest={...base,scrambleMoves:scrambleAt('coach-v1',3,n),
      userMoves:['M','E2','S', 'x','y','z'],targetCenter:n%6,frontCenter:(n+1)%6};
    const cube=new Cube().applyMoves([...request.scrambleMoves,...request.userMoves]);
    const face=[0,1,2,3,4,5].find(f=>cube.state[f*9+4]===request.targetCenter)!;
    const done=()=>tables.faces[FACE_NAMES[face]!]!.crossEdges.filter(e=>
      e.stickers.every(i=>cube.state[i]===cube.state[Math.floor(i/9)*9+4]));
    for(let i=0;i<4 && !crossSolved(cube.state,face);i++) {
      const before=done();
      const {step}=ready(request);
      cube.applyMoves(step.moves);
      request.userMoves.push(...step.moves);
      expect(cube.toString()).toBe(step.after);
      expect(done()).toEqual(expect.arrayContaining(before));
      expect(done().length).toBeGreaterThan(before.length);
    }
    expect(crossSolved(cube.state,face)).toBe(true);
  }
});

it('continues inserting the target edge instead of ping-ponging when a solved edge is moved aside',()=>{
  // Setup: UF (white-green) is solved; UL (white-orange) sits at DF needing F L' F' (borrowing UF)
  // Inverse of F L' F' from solved is F L F'; also scramble UR/UB so Cross isn't trivial
  const scrambleMoves = ['R2', 'B2', 'F', 'L', "F'"];
  // Before user moves: UF is solved, UL needs F L' F'
  const initial = ready({ ...base, scrambleMoves, userMoves: [] });
  const preCube = new Cube().applyMoves(scrambleMoves);
  expect(preCube.state[7]).toBe(0); // UF white on U
  expect(preCube.state[19]).toBe(2); // UF green on F

  // Player moves UF (white-green) aside with 'F' to insert UL (white-orange) first!
  const afterBorrowSetup = ready({ ...base, scrambleMoves, userMoves: ['F'] });
  // Must NOT tell player to undo with F' back to preCube! Must insert white-orange (UL) and restore UF!
  expect(afterBorrowSetup.step.goal).toBe('UL');
  expect(afterBorrowSetup.step.moves[0]).not.toBe("F'");
  expect(afterBorrowSetup.step.moves).toEqual(["L'", "F'"]);
  // UF was already displaced at step 0: must NOT claim UF was preserved or emit borrow_and_restore!
  expect(afterBorrowSetup.step.preserved).not.toContain('UF');
  expect(afterBorrowSetup.step.reasonIds).not.toContain('borrow_and_restore');
  const viLines = explainStep(afterBorrowSetup.step, 'vi').join(' ');
  const enLines = explainStep(afterBorrowSetup.step, 'en').join(' ');
  expect(viLines).toContain('trắng–cam');
  expect(viLines).not.toContain('Tạm mượn đường');
  expect(enLines).toContain('white–orange');
  expect(enLines).not.toContain('Temporarily move');
  // Applying L' F' still solves both UL and restores UF
  const afterBoth = new Cube().applyMoves([...scrambleMoves, 'F', ...afterBorrowSetup.step.moves]);
  expect(afterBoth.state[7]).toBe(0);
  expect(afterBoth.state[19]).toBe(2);
  expect(afterBoth.state[3]).toBe(0);
  expect(afterBoth.state[37]).toBe(4);

  // Player executes L' (inserting white-orange); next step restores white-green with F'
  const afterInsert = ready({ ...base, scrambleMoves, userMoves: ['F', "L'"] });
  expect(afterInsert.step.goal).toBe('UF');
  expect(afterInsert.step.moves).toEqual(["F'"]);
  expect(initial).toBeDefined();

  // Even when a user rotates U to push white-orange (at UR) toward UL, displacing UF (no 2-move restore),
  // solver finishes inserting white-orange ('U') rather than telling user to undo 'U''!
  const ulAtUrScramble = ['R2', 'B2', 'L2', 'D2', 'R2'];
  const afterPushU = ready({ ...base, scrambleMoves: ulAtUrScramble, userMoves: ['U'] });
  expect(afterPushU.step.goal).toBe('UL');
  expect(afterPushU.step.moves).toEqual(['U']);

  // Preferred goal keeps multi-move edge sticky across moves
  const sticky = ready({ ...base, scrambleMoves: ['R', 'L2', 'D'], userMoves: ["D'"], preferredGoal: 'UL' });
  expect(sticky.step.goal).toBe('UL');
  expect(sticky.step.moves).toEqual(['L2']);
});

it('restores a displaced bottom Cross edge when every other insertion takes more moves',()=>{
  const scrambleMoves=['z2','R2','U2'];
  const before=new Cube().applyMoves(scrambleMoves);
  const after=before.clone().applyMove('F');
  const solvedEdges=(cube:Cube)=>buildPredicateTables().faces.D!.crossEdges.filter(e=>
    e.stickers.every(i=>cube.state[i]===cube.state[Math.floor(i/9)*9+4])).length;
  expect(solvedEdges(before)).toBe(3);
  expect(solvedEdges(after)).toBe(2);
  const {step}=ready({...base,method:'cfop',scrambleMoves,userMoves:['F']});
  expect(step.moves).toEqual(["F'"]);
  expect(after.applyMoves(step.moves).equals(before)).toBe(true);
});
