import { buildPredicateTables, compileMove, crossSolved, Cube, FACE_NAMES } from '@rubik/engine';
import { isCoachRequest, ticketOf } from './protocol';
import type { CoachReply, CoachRequest, Evidence, ReasonId, VerifiedStep } from './protocol';

const {edges,faces} = buildPredicateTables();
const mate = new Map<number,number>();
for (const pair of Object.values(edges)) {
  mate.set(pair[0]!,pair[1]!);
  mate.set(pair[1]!,pair[0]!);
}
const turns = [...FACE_NAMES].flatMap((name,face)=>['',"'",'2'].map(suffix=>{
  const move = name+suffix;
  return {move,face,permutation:compileMove(move,3)};
}));
const faceOf = (index:number)=>Math.floor(index/9);
const opposite = (face:number)=>(face+3)%6;
const center = (cube:Cube,face:number)=>cube.state[face*9+4]!;
const faceFor = (cube:Cube,color:number)=>[0,1,2,3,4,5].find(face=>center(cube,face)===color)!;

// A single sticker location identifies both the slot and orientation of an edge.
interface Edge { id:string; colors:number[]; from:number; to:number }
function locate(cube:Cube,colors:number[]) {
  for (const [i,j] of mate) if (cube.state[i]===colors[0] && cube.state[j]===colors[1]) return i;
  throw new Error('Missing edge in legal history');
}
function crossEdges(cube:Cube,face:number):Edge[] {
  return faces[FACE_NAMES[face]!]!.crossEdges.map(({stickers})=>{
    const colors = stickers.map(i=>center(cube,faceOf(i)));
    return {id:colors.map(c=>FACE_NAMES[c]).join(''),colors,from:locate(cube,colors),to:stickers[0]!};
  });
}

// Exact single-edge distances give an admissible lower bound for the combined search.
function distances(to:number) {
  const distance = new Int8Array(54).fill(-1);
  const queue = [to];
  distance[to]=0;
  for (const i of queue) for (const turn of turns) {
    const j = turn.permutation[i]!;
    if (distance[j]!==-1) continue;
    distance[j]=distance[i]!+1;
    queue.push(j);
  }
  return distance;
}

interface Candidate { edge:Edge; moves:string[]; auxiliary:number; hidden:number; disrupted:number }
function compare(a:Candidate,b:Candidate) {
  // Prefer a direct insert over every multi-turn plan, even on the back face.
  return Number(a.moves.length>1)-Number(b.moves.length>1) ||
    a.auxiliary-b.auxiliary || a.hidden-b.hidden || a.disrupted-b.disrupted ||
    a.moves.length-b.moves.length;
}

// Iterative deepening over just the target and already solved edges. Ignore moves
// that cannot change any of these pieces and never follow a turn by the same face.
function search(edge:Edge, keep:Edge[], back:number, deadline:number, alternative:boolean) {
  const tracked = [edge,...keep];
  const bounds = tracked.map(e=>distances(e.to));
  const path:string[] = [];
  const best:Candidate[] = [];
  let visits=0;
  function visit(indices:number[],left:number,previous:number,auxiliary:number,hidden:number,disrupted:number) {
    if ((++visits & 255)===0 && performance.now()>deadline) throw timeout;
    let solved=true;
    for (let i=0;i<indices.length;i++) {
      const need = bounds[i]![indices[i]!]!;
      if (need>left) return;
      if (need) solved=false;
    }
    if (solved) {
      if (left===0) {
        best.push({edge,moves:path.slice(),auxiliary,hidden,disrupted});
        best.sort(compare);
        if (best.length>2) best.pop();
      }
      return;
    }
    for (const turn of turns) {
      if (previous===turn.face) continue;
      const next=indices.map(i=>turn.permutation[i]!);
      if (next.every((v,i)=>v===indices[i])) continue;
      let broken=0;
      for (let i=1;i<next.length;i++) if (next[i]!==tracked[i]!.to) broken++;
      path.push(turn.move);
      visit(next,left-1,turn.face,auxiliary+Number(next[0]===indices[0]),
        hidden+Number(turn.face===back),disrupted+broken);
      path.pop();
    }
  }
  let primary:Candidate | undefined;
  for (let depth=1;depth<=7;depth++) {
    visit(tracked.map(e=>e.from),depth,-1,0,0,0);
    primary ??= best[0];
    if (primary && (!alternative || best.length===2 || depth>=primary.moves.length+2)) break;
  }
  return primary ? [primary,...best.filter(c=>c!==primary).slice(0,1)] : [];
}

const pair = (i:number)=>[i,mate.get(i)!];

// Reconstruct the explanation from engine snapshots, independently of search scores.
export function verifyStep(start:Cube,targetCenter:number,sideCenter:number,moves:string[]):VerifiedStep | undefined {
  if (!moves.length || moves.length>7 || moves.some(m=>!turns.some(t=>t.move===m))) return;
  const face=faceFor(start,targetCenter);
  const edges=crossEdges(start,face);
  const target=edges.find(e=>e.colors[1]===sideCenter);
  if (!target || target.from===target.to) return;
  const keep=edges.filter(e=>e.from===e.to);
  const frames=[start];
  for (const move of moves) frames.push(frames.at(-1)!.clone().applyMove(move));
  const last=frames.length-1, end=frames[last]!;
  if ([target,...keep].some(e=>locate(end,e.colors)!==e.to)) return;
  const positions=frames.map(c=>locate(c,target.colors));
  const evidence:Evidence[]=[];
  function record(reason:ReasonId,steps:number[],borrowed?:Edge) {
    const pieces:Evidence['pieces']=[{role:'target',colors:target!.colors}];
    if (borrowed) pieces.push({role:'borrowed',colors:borrowed.colors});
    evidence.push({reason,pieces,steps});
  }
  if (last===1) record('direct_insert',[0,1]);
  for (const edge of keep) {
    const moved=frames.findIndex(c=>locate(c,edge.colors)!==edge.to);
    if (moved>0) record('borrow_and_restore',[0,moved,last],edge);
  }
  const flipped=target.from===mate.get(target.to);
  if (flipped) {
    const out=positions.findIndex(i=>!pair(target.to).includes(i));
    if (out>0) record('flip_in_place',[0,out,last]);
  }
  const inFreeLayer=(i:number)=>pair(i).some(n=>faceOf(n)===opposite(face));
  if (last>1 && !flipped && !inFreeLayer(target.from) && inFreeLayer(positions[1]!) &&
      !evidence.some(e=>e.reason==='borrow_and_restore')) record('setup_to_layer',[0,1,last]);
  const aligned=(i:number)=>faceOf(mate.get(i)!)===faceFor(start,sideCenter);
  const beforeInsert=positions[last-1]!;
  if (last>1 && inFreeLayer(beforeInsert) && aligned(beforeInsert) && !aligned(positions[last-2]!)) {
    record('align_then_insert',[last-2,last-1,last]);
  }
  return {
    goal:target.id, moves:moves.slice(), preserved:keep.map(e=>e.id), after:end.toString(),
    focus:[{colors:target.colors,from:pair(target.from),to:pair(target.to)}],
    reasonIds:[...new Set(evidence.map(e=>e.reason))],evidence,
  };
}

const timeout = Symbol('search timeout');
export function solveCross(request:CoachRequest,budgetMs=1500):CoachReply {
  const ticket=ticketOf(request);
  if (!isCoachRequest(request)) return {...ticket,status:'invalid'};
  const cube=new Cube(3).applyMoves([...request.scrambleMoves,...request.userMoves]);
  if (cube.isSolved()) return {...ticket,status:'solved'};
  const face=faceFor(cube,request.targetCenter);
  if (crossSolved(cube.state,face)) return {...ticket,status:'goalReached'};
  const back=opposite(faceFor(cube,request.frontCenter));
  const edges=crossEdges(cube,face);
  const keep=edges.filter(e=>e.from===e.to);
  const deadline=performance.now()+budgetMs;
  const candidates:Candidate[]=[];
  const alternatives:Candidate[]=[];
  try {
    for (const edge of edges) {
      if (edge.from===edge.to) continue;
      if (performance.now()>=deadline) throw timeout;
      const [first,second]=search(edge,keep,back,deadline,request.intent==='alternative');
      if (first) candidates.push(first);
      if (second) alternatives.push(second);
    }
  } catch (error) {
    if (error!==timeout) throw error;
    return {...ticket,status:'timeout'};
  }
  let step:VerifiedStep | undefined;
  const [preferred,...rest]=candidates.sort(compare);
  if (!preferred) return {...ticket,status:'unsupported'};
  for (const {edge,moves} of [preferred,...rest.concat(alternatives).sort(compare)]) {
    const verified=verifyStep(cube,request.targetCenter,edge.colors[1]!,moves);
    if (!verified) continue;
    if (!step) {
      step=verified;
      if (request.intent!=='alternative') break;
    } else if (moves.join(' ')!==step.moves.join(' ')) {
      return {...ticket,status:'ready',step,alternative:verified};
    }
  }
  return step ? {...ticket,status:'ready',step} : {...ticket,status:'unsupported'};
}
