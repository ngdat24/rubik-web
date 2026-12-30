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
let reverse: {goal:number; paths:Map<number,string[]>; multi:Map<number,string[][]>} | undefined;

function expand(start:number[], stop?:Map<number,string[]>) {
  const paths = new Map<number,string[]>([[edgeKey(start), []]]);
  const multi = !stop ? new Map<number,string[][]>([[edgeKey(start), [[]]]]) : undefined;
  const queue = [start];
  for (const current of queue) {
    const key = edgeKey(current);
    const path = paths.get(key)!;
    const tail = stop?.get(key);
    if (tail) return {paths, multi, moves:[...path, ...invert(tail)]};
    if (!stop && path.length === 4) continue;
    for (const turn of turns) {
      if (turn.move[0] === path.at(-1)?.[0]) continue;
      const next = current.map(i=>turn.permutation[i]!);
      const id = edgeKey(next);
      const existing = paths.get(id);
      if (existing) {
        // Keep up to 3 distinct shortest Cross tails at depth <= 3 to unlock more XX-Crosses!
        if (multi && path.length + 1 <= 3 && existing.length === path.length + 1) {
          const list = multi.get(id)!;
          if (list.length < 3) list.push([...path, turn.move]);
        }
        continue;
      }
      const nextPath = [...path, turn.move];
      paths.set(id, nextPath);
      if (multi && nextPath.length <= 3) multi.set(id, [nextPath]);
      queue.push(next);
    }
  }
  return {paths, multi};
}

export function shortestCross(cube:Cube) {
  const edges = crossEdges(cube,faceFor(cube,0));
  if (edges.every(e=>e.from===e.to)) return [];
  const single = turns.find(t=>edges.every(e=>t.permutation[e.from]===e.to));
  if (single) return [single.move];
  const target = edges.map(e=>e.to);
  const goal = edgeKey(target);
  if (reverse?.goal !== goal) {
    const built = expand(target);
    reverse = {goal, paths:built.paths, multi:built.multi!};
  }
  const result = expand(edges.map(e=>e.from),reverse.paths);
  if (!result.moves) throw new Error('No Cross path');
  return result.moves;
}

/**
 * Collect up to `maxRoutes` optimal (or at most +1 move) Cross solutions with distinct
 * first moves, reusing the already-built `reverse.paths` table with a tight time cap.
 */
export function shortestCrossPool(cube: Cube, maxRoutes = 5, budgetMs = 2): string[][] {
  const crossFace = faceFor(cube, 0);
  const edges = crossEdges(cube, crossFace);
  if (edges.every(e => e.from === e.to)) return [];
  const primary = shortestCross(cube);
  const bestLen = primary.length;
  if (bestLen <= 1) return [primary];
  if (!reverse) return [primary];

  const optimal: string[][] = [primary];
  const near: string[][] = [];
  const seenFirst = new Set<string>([primary[0]!]);
  const seenSeq = new Set<string>([primary.join(' ')]);
  const start = edges.map(e => e.from);

  const tryAdd = (moves: string[]) => {
    if (moves.length < bestLen || moves.length > bestLen + 1) return;
    const first = moves[0]!;
    if (seenFirst.has(first)) return;
    const seq = moves.join(' ');
    if (seenSeq.has(seq)) return;
    const after = cube.clone().applyMoves(moves);
    if (!crossSolved(after.state, faceFor(after, 0))) return;
    seenFirst.add(first);
    seenSeq.add(seq);
    if (moves.length === bestLen) optimal.push(moves);
    else near.push(moves);
  };

  // 1-ply probe directly into the 4-ply reverse table (~0.02 ms).
  if (bestLen <= 5) {
    for (const turn of turns) {
      if (optimal.length >= maxRoutes) break;
      if (seenFirst.has(turn.move)) continue;
      const next = start.map(i => turn.permutation[i]!);
      const id = edgeKey(next);
      const tail = reverse.paths.get(id);
      if (tail && 1 + tail.length <= bestLen + 1) {
        tryAdd([turn.move, ...invert(tail)]);
      }
    }
    if (optimal.length + near.length >= maxRoutes || bestLen <= 4) {
      return [...optimal, ...near].slice(0, maxRoutes);
    }
  }

  // Bounded BFS meeting `reverse.paths` (depth <= 4). Allow depth up to `bestLen - 3`
  // when needed to discover distinct +1 alternatives for 5-move unique Crosses.
  const maxDepth = Math.min(3, Math.max(1, bestLen - 4 + (optimal.length + near.length < 2 ? 1 : 0)));
  const deadline = performance.now() + budgetMs;
  const visited = new Map<string, number>();
  const queue: { pos: number[]; path: string[] }[] = [{ pos: start, path: [] }];
  let visits = 0;

  for (let head = 0; head < queue.length && optimal.length < maxRoutes; head++) {
    if ((++visits & 255) === 0 && performance.now() >= deadline) break;
    const { pos, path } = queue[head]!;
    if (path.length > 0 && seenFirst.has(path[0]!)) continue;
    if (path.length >= maxDepth) continue;
    const lastFace = path.at(-1)?.[0];
    for (const turn of turns) {
      if (turn.move[0] === lastFace) continue;
      if (path.length === 0 && seenFirst.has(turn.move)) continue;
      const next = pos.map(i => turn.permutation[i]!);
      const nextDepth = path.length + 1;
      const nextPath = [...path, turn.move];
      const nextId = edgeKey(next);
      const leafTail = reverse.paths.get(nextId);
      if (leafTail && nextDepth + leafTail.length <= bestLen + 1) {
        tryAdd([...nextPath, ...invert(leafTail)]);
        if (optimal.length >= maxRoutes) break;
        if (seenFirst.has(nextPath[0]!)) continue;
      }
      if (nextDepth >= maxDepth) continue;
      const vKey = `${nextPath[0]}:${nextId}`;
      const prevDepth = visited.get(vKey);
      if (prevDepth !== undefined && prevDepth <= nextDepth) continue;
      visited.set(vKey, nextDepth);
      queue.push({ pos: next, path: nextPath });
    }
  }
  return [...optimal, ...near].slice(0, maxRoutes);
}

const turnsByMove = new Map(turns.map(t => [t.move, t]));
const inverseTurnPerm = new Map(turns.map(t => [t.move, compileMove(invert([t.move])[0]!, 3)]));

export interface CrossPlanCandidate {
  moves: string[];
  solvedPairs: number;
}

// Fast BFS over prefix moves meeting the cached 4-turn reverse Cross frontier
// (with up to 3 distinct shortest tails for depth <= 3).
// Tracks all 4 Cross edges + 4 F2L corners + 4 F2L edges as 12 sticker indices
// so we can scan thousands of Cross completions for X-Cross and XX-Cross in ~3-5ms.
export function extendedCrossPlans(
  cube: Cube,
  max: number,
  options: {
    maxResults?: number;
    budgetMs?: number;
    includeZeroPair?: boolean;
    maxPairs?: number;
    preferMinPairs?: number;
  } = {},
): CrossPlanCandidate[] {
  const cap = Math.min(8, max);
  const maxResults = options.maxResults ?? 6;
  const budgetMs = options.budgetMs ?? 8;
  const crossFace = faceFor(cube, 0);
  const edgesList = crossEdges(cube, crossFace);
  const goal = edgeKey(edgesList.map(e => e.to));
  if (reverse?.goal !== goal) {
    const built = expand(edgesList.map(e => e.to));
    reverse = { goal, paths: built.paths, multi: built.multi! };
  }
  const paths = reverse.paths;
  const multi = reverse.multi;

  const initialF2L = recognizeF2L(cube.state, 0);
  const cTarget = initialF2L.slots.map(s => s.corner.targetStickers[0]!);
  const eTarget = initialF2L.slots.map(s => s.edge.targetStickers[0]!);
  const startState = [
    ...edgesList.map(e => e.from),
    ...initialF2L.slots.map(s => s.corner.stickers[0]!),
    ...initialF2L.slots.map(s => s.edge.stickers[0]!),
  ];

  const found = new Map<string, CrossPlanCandidate>();
  const deadline = performance.now() + budgetMs;

  function evaluatePieces(
    c0: number, c1: number, c2: number, c3: number,
    e0: number, e1: number, e2: number, e3: number,
    prefix: string[],
    extraMove: string | undefined,
    tail: string[],
  ) {
    for (let i = tail.length - 1; i >= 0; i--) {
      const perm = inverseTurnPerm.get(tail[i]!)!;
      c0 = perm[c0]!; c1 = perm[c1]!; c2 = perm[c2]!; c3 = perm[c3]!;
      e0 = perm[e0]!; e1 = perm[e1]!; e2 = perm[e2]!; e3 = perm[e3]!;
    }
    const solvedPairs =
      Number(c0 === cTarget[0] && e0 === eTarget[0]) +
      Number(c1 === cTarget[1] && e1 === eTarget[1]) +
      Number(c2 === cTarget[2] && e2 === eTarget[2]) +
      Number(c3 === cTarget[3] && e3 === eTarget[3]);
    if (solvedPairs === 0 && !options.includeZeroPair) return;
    if (options.maxPairs !== undefined && solvedPairs > options.maxPairs) return;
    const raw = extraMove ? [...prefix, extraMove, ...invert(tail)] : [...prefix, ...invert(tail)];
    const moves = simplify(raw);
    if (!moves.length || moves.length > cap) return;
    const key = moves.join(' ');
    if (found.has(key)) return;
    found.set(key, { moves, solvedPairs });
  }

  function evaluateAllTails(state: number[], prefix: string[], eKey: number, depth: number) {
    const alts = multi.get(eKey);
    if (alts) {
      if (depth + alts[0]!.length <= cap) {
        for (let i = 0; i < alts.length; i++) {
          evaluatePieces(
            state[4]!, state[5]!, state[6]!, state[7]!,
            state[8]!, state[9]!, state[10]!, state[11]!,
            prefix, undefined, alts[i]!,
          );
        }
      }
      return;
    }
    const tail = paths.get(eKey);
    if (tail && depth + tail.length <= cap) {
      evaluatePieces(
        state[4]!, state[5]!, state[6]!, state[7]!,
        state[8]!, state[9]!, state[10]!, state[11]!,
        prefix, undefined, tail,
      );
    }
  }

  interface Node { state: number[]; prefix: string[]; lastFace: number }
  let frontier: Node[] = [{ state: startState, prefix: [], lastFace: -1 }];
  const maxPrefix = Math.min(4, cap);
  let visits = 0;

  for (let depth = 0; depth <= maxPrefix; depth++) {
    const nextFrontier: Node[] = [];
    const atPenultimate = depth === maxPrefix - 1;
    for (const node of frontier) {
      if ((++visits & 1023) === 0 && performance.now() >= deadline) break;
      const s = node.state;
      const eKey = ((s[0]! * 54 + s[1]!) * 54 + s[2]!) * 54 + s[3]!;
      evaluateAllTails(s, node.prefix, eKey, depth);
      if (depth === maxPrefix) continue;
      for (const turn of turns) {
        if (turn.face === node.lastFace) continue;
        // Commutative opposite faces (U/D, R/L, F/B): canonicalize order to avoid duplicate states.
        if (node.lastFace >= 0 && turn.face === opposite(node.lastFace) && turn.face < node.lastFace) continue;
        const perm = turn.permutation;
        const n0 = perm[s[0]!]!, n1 = perm[s[1]!]!, n2 = perm[s[2]!]!, n3 = perm[s[3]!]!;
        if (atPenultimate) {
          // Zero-allocation leaf probe at depth = maxPrefix: only allocate when a solved pair is actually found!
          const leafKey = ((n0 * 54 + n1) * 54 + n2) * 54 + n3;
          const leafAlts = multi.get(leafKey);
          const leafTail = leafAlts ? leafAlts[0] : paths.get(leafKey);
          if (leafTail && maxPrefix + leafTail.length <= cap) {
            const c0 = perm[s[4]!]!, c1 = perm[s[5]!]!, c2 = perm[s[6]!]!, c3 = perm[s[7]!]!;
            const e0 = perm[s[8]!]!, e1 = perm[s[9]!]!, e2 = perm[s[10]!]!, e3 = perm[s[11]!]!;
            if (leafAlts) {
              for (let i = 0; i < leafAlts.length; i++) {
                evaluatePieces(c0, c1, c2, c3, e0, e1, e2, e3, node.prefix, turn.move, leafAlts[i]!);
              }
            } else {
              evaluatePieces(c0, c1, c2, c3, e0, e1, e2, e3, node.prefix, turn.move, leafTail);
            }
          }
          continue;
        }
        const nextState = [
          n0, n1, n2, n3,
          perm[s[4]!]!, perm[s[5]!]!, perm[s[6]!]!, perm[s[7]!]!,
          perm[s[8]!]!, perm[s[9]!]!, perm[s[10]!]!, perm[s[11]!]!,
        ];
        nextFrontier.push({ state: nextState, prefix: [...node.prefix, turn.move], lastFace: turn.face });
      }
    }
    if (atPenultimate || performance.now() >= deadline) break;
    frontier = nextFrontier;
  }

  // Score: each solved pair is worth ~5.5 moves saved on average.
  // When preferMinPairs is set (e.g. 2 for XX-Cross mode), prioritize meeting that threshold first.
  const preferMin = options.preferMinPairs ?? 0;
  const ranked = [...found.values()].sort((a, b) =>
    (preferMin > 0 ? Number(b.solvedPairs >= preferMin) - Number(a.solvedPairs >= preferMin) : 0) ||
    (a.moves.length - a.solvedPairs * 5.5) - (b.moves.length - b.solvedPairs * 5.5) ||
    b.solvedPairs - a.solvedPairs ||
    a.moves.length - b.moves.length);

  // Verify top candidates on the real Cube and keep diverse results.
  const verified: CrossPlanCandidate[] = [];
  const seenAfter = new Set<string>();
  for (const cand of ranked) {
    if (verified.length >= maxResults) break;
    const afterCube = cube.clone().applyMoves(cand.moves);
    const rec = recognizeF2L(afterCube.state, 0);
    if (!rec.crossSolved || rec.solvedCount !== cand.solvedPairs) continue;
    const afterKey = afterCube.toString();
    if (seenAfter.has(afterKey)) continue;
    seenAfter.add(afterKey);
    verified.push(cand);
  }
  return verified;
}

// Meet the cached four-turn frontier after a short setup. Only return
// paths which actually solve a pair as well as the Cross.
export function extendedCross(cube: Cube, max: number) {
  return extendedCrossPlans(cube, max, { maxResults: 4, budgetMs: 8 })
    .filter(c => c.solvedPairs >= 1)
    .map(c => c.moves);
}

void turnsByMove;
