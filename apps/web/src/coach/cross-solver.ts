import { recognizeF2L } from './f2l-recognition';
import { buildPredicateTables, compileMove, crossSolved, Cube, FACE_NAMES, invert, simplify } from '@rubik/engine';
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
export function verifyStep(
  start:Cube,targetCenter:number,sideCenter:number,moves:string[],restored:Edge[]=[],
):VerifiedStep | undefined {
  if (!moves.length || moves.length>7 || moves.some(m=>!turns.some(t=>t.move===m))) return;
  const face=faceFor(start,targetCenter);
  const edges=crossEdges(start,face);
  const target=edges.find(e=>e.colors[1]===sideCenter);
  if (!target || target.from===target.to) return;
  const keep=edges.filter(e=>e.from===e.to);
  const extra=restored.filter(r=>r.id!==target.id && !keep.some(k=>k.id===r.id));
  const frames=[start];
  for (const move of moves) frames.push(frames.at(-1)!.clone().applyMove(move));
  const last=frames.length-1, end=frames[last]!;
  if ([target,...keep,...extra].some(e=>locate(end,e.colors)!==e.to)) return;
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
  const allMoves=[...request.scrambleMoves,...request.userMoves];
  const cube=new Cube(3).applyMoves(allMoves);
  if (cube.isSolved()) return {...ticket,status:'solved'};
  const face=faceFor(cube,request.targetCenter);
  if (crossSolved(cube.state,face)) return {...ticket,status:'goalReached'};
  const back=opposite(faceFor(cube,request.frontCenter));
  const edges=crossEdges(cube,face);
  const keep=edges.filter(e=>e.from===e.to);
  const prev1=request.userMoves.length>0 ? new Cube(3).applyMoves(allMoves.slice(0,-1)) : undefined;
  const deadline=performance.now()+budgetMs;
  const candidates:Candidate[]=[];
  const alternatives:Candidate[]=[];
  const borrowCandidates:Candidate[]=[];
  const borrowAlternatives:Candidate[]=[];
  const restorePriorityIds=new Set<string>();
  let restored:Edge[]=[];
  let singleDisplaced=false;
  try {
    // Detect if recent user move(s) temporarily displaced solved Cross edge(s) to insert another edge,
    // or just finished inserting the new edge and now need to immediately restore the parked borrowed edge.
    const maxBack=Math.min(3,request.userMoves.length);
    for (let k=1;k<=maxBack;k++) {
      const past=k===1 && prev1 ? prev1 : new Cube(3).applyMoves(allMoves.slice(0,allMoves.length-k));
      const pastFace=faceFor(past,request.targetCenter);
      const pastEdges=crossEdges(past,pastFace);
      const pastKeep=pastEdges.filter(e=>e.from===e.to);
      const displacedFromPast=pastKeep.filter(p=>!keep.some(e=>e.id===p.id));
      if (!displacedFromPast.length) continue;
      const newlySolved=keep.filter(e=>!pastKeep.some(p=>p.id===e.id));

      // Stage 2: A new edge was just inserted while a previously solved edge is still parked waiting for restore.
      if (newlySolved.length>0) {
        for (const d of displacedFromPast) restorePriorityIds.add(d.id);
        continue;
      }

      // Stage 1: No new edge solved yet; check if a new edge has an active borrow-and-restore continuation.
      if (k===1 && displacedFromPast.length===1) singleDisplaced=true;
      const anchorKeepNow=edges.filter(e=>pastKeep.some(p=>p.id===e.id));
      const displacedNow=anchorKeepNow.filter(e=>e.from!==e.to);
      const pastBack=opposite(faceFor(past,request.frontCenter));
      for (const edge of edges) {
        if (pastKeep.some(p=>p.id===edge.id)) continue;
        if (performance.now()>=deadline) throw timeout;
        const pastEdge=pastEdges.find(p=>p.id===edge.id)!;
        const [anchorBest]=search(pastEdge,pastKeep,pastBack,deadline,false);
        const [contFirst,contSecond]=search(edge,anchorKeepNow,back,deadline,request.intent==='alternative');
        const maxLen=anchorBest ? anchorBest.moves.length-Math.max(0,k-1) : 6;
        if (contFirst && contFirst.moves.length<=maxLen
            && (!prev1 || !cube.clone().applyMove(contFirst.moves[0]!).equals(prev1))) {
          borrowCandidates.push(contFirst);
          if (contSecond) borrowAlternatives.push(contSecond);
        }
      }
      if (borrowCandidates.length>0) {
        restored=displacedNow;
        break;
      }
    }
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
  const isPureUndo=(c:Candidate)=>Boolean(singleDisplaced && prev1 && cube.clone().applyMoves(c.moves).equals(prev1));
  const avoidPureUndo=borrowCandidates.length>0 || candidates.some(c=>!isPureUndo(c) && c.moves.length===1);
  const isPendingRestore=(c:Candidate)=>restorePriorityIds.has(c.edge.id) && c.moves.length<=2 && !isPureUndo(c);
  const justMoved=(c:Candidate)=>Boolean(prev1 && !isPureUndo(c) && locate(prev1,c.edge.colors)!==c.edge.from);
  const rankRegular=(a:Candidate,b:Candidate)=>
    (avoidPureUndo ? Number(isPureUndo(a))-Number(isPureUndo(b)) : 0) ||
    Number(!isPendingRestore(a))-Number(!isPendingRestore(b)) ||
    compare(a,b) ||
    Number(!justMoved(a))-Number(!justMoved(b));
  type Tagged = { candidate: Candidate; restore: Edge[] };
  const promoteGoal=(list:Tagged[])=>{
    if (!request.preferredGoal) return list;
    const idx=list.findIndex(item=>item.candidate.edge.id===request.preferredGoal && !isPureUndo(item.candidate));
    if (idx<=0) return list;
    const picked=list[idx]!;
    return [picked,...list.slice(0,idx),...list.slice(idx+1)];
  };
  const primaryPool:Tagged[] = [
    ...promoteGoal(borrowCandidates.sort(compare).map(candidate=>({candidate,restore:restored}))),
    ...promoteGoal(candidates.sort(rankRegular).map(candidate=>({candidate,restore:[]}))),
  ];
  const secondaryPool:Tagged[] = [
    ...borrowAlternatives.sort(compare).map(candidate=>({candidate,restore:restored})),
    ...alternatives.sort(rankRegular).map(candidate=>({candidate,restore:[]})),
  ];
  const [preferred,...rest]=primaryPool;
  if (!preferred) return {...ticket,status:'unsupported'};
  let step:VerifiedStep | undefined;
  const ordered=[preferred,...rest,...secondaryPool];
  const altList:VerifiedStep[]=[];
  const seenMoves=new Set<string>();
  const seenGoals=new Set<string>();
  const distinctEdges=new Set(primaryPool.map(p=>p.candidate.edge.id)).size;
  for (const {candidate:{edge,moves},restore} of ordered) {
    const key=moves.join(' ');
    if (seenMoves.has(key)) continue;
    if (distinctEdges>1 && step && seenGoals.has(edge.id) && altList.length<distinctEdges-1) continue;
    const verified=verifyStep(cube,request.targetCenter,edge.colors[1]!,moves,restore);
    if (!verified) continue;
    seenMoves.add(key);
    seenGoals.add(edge.id);
    if (!step) {
      step=verified;
      if (request.intent!=='alternative') break;
    } else {
      altList.push(verified);
      if (altList.length>=5) break;
    }
  }
  if (!step) return {...ticket,status:'unsupported'};
  return altList.length
    ? {...ticket,status:'ready',step,alternative:altList[0]!,alternatives:altList}
    : {...ticket,status:'ready',step};
}

// A node is the ordered location of the four white edge stickers. Search four
// turns out from the goal once, then meet that frontier from the live state.
// Each face turn (including a half-turn) costs one. No user history is needed.
const edgeKey = (positions:number[]) => positions.reduce((n,i)=>n*54+i,0);
let reverse: {goal:number; paths:Map<number,string[]>} | undefined;

function expand(start:number[], stop?:Map<number,string[]>) {
  const paths = new Map<number,string[]>([[edgeKey(start), []]]);
  const queue = [start];
  for (const current of queue) {
    const key = edgeKey(current);
    const path = paths.get(key)!;
    const tail = stop?.get(key);
    if (tail) return {paths, moves:[...path, ...invert(tail)]};
    if (!stop && path.length === 4) continue;
    for (const turn of turns) {
      if (turn.move[0] === path.at(-1)?.[0]) continue;
      const next = current.map(i=>turn.permutation[i]!);
      const id = edgeKey(next);
      if (paths.has(id)) continue;
      paths.set(id,[...path,turn.move]);
      queue.push(next);
    }
  }
  return {paths};
}

export function shortestCross(cube:Cube) {
  const edges = crossEdges(cube,faceFor(cube,0));
  if (edges.every(e=>e.from===e.to)) return [];
  const single = turns.find(t=>edges.every(e=>t.permutation[e.from]===e.to));
  if (single) return [single.move];
  const target = edges.map(e=>e.to);
  const goal = edgeKey(target);
  if (reverse?.goal !== goal) reverse = {goal, paths:expand(target).paths};
  const result = expand(edges.map(e=>e.from),reverse.paths);
  if (!result.moves) throw new Error('No Cross path');
  return result.moves;
}

// Meet the cached four-turn frontier after a short setup. Only return
// paths which actually solve a pair as well as the Cross.
export function extendedCross(cube:Cube, max:number) {
  const edges = crossEdges(cube,faceFor(cube,0));
  const goal = edgeKey(edges.map(e=>e.to));
  if (reverse?.goal !== goal) reverse = {goal, paths:expand(edges.map(e=>e.to)).paths};
  const paths = reverse.paths;
  const results:string[][] = [];
  let checks = 0;
  function visit(pos:number[], prefix:string[]) {
    const tail = paths.get(edgeKey(pos));
    if (tail && prefix.length + tail.length <= max) {
      const moves = simplify([...prefix,...invert(tail)]);
      if (moves.length && !results.some(r=>r.join() === moves.join())) {
        checks++;
        const state = recognizeF2L(cube.clone().applyMoves(moves).state);
        if (state.crossSolved && state.slots.some(s=>s.solved)) results.push(moves);
      }
    }
    if (prefix.length >= Math.min(4,max)) return;
    for (const turn of turns) {
      if (results.length >= 2 || checks >= 128) return;
      if (turn.move[0] !== prefix.at(-1)?.[0]) visit(pos.map(i=>turn.permutation[i]!),[...prefix,turn.move]);
    }
  }
  visit(edges.map(e=>e.from),[]);
  return results;
}
