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

const SLOT_PAIRS: readonly [number, number][] = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];
const PAIR_INDEX_OF: readonly (readonly number[])[] = (() => {
  const tbl = Array.from({ length: 4 }, () => [-1, -1, -1, -1]);
  SLOT_PAIRS.forEach(([a, b], idx) => {
    tbl[a]![b] = idx;
    tbl[b]![a] = idx;
  });
  return tbl;
})();

const edgeKey4 = (a: number, b: number, c: number, d: number) => ((a * 54 + b) * 54 + c) * 54 + d;

function edgeKey3(skip: number, e0: number, e1: number, e2: number, e3: number): number {
  if (skip === 0) return (e1 * 54 + e2) * 54 + e3;
  if (skip === 1) return (e0 * 54 + e2) * 54 + e3;
  if (skip === 2) return (e0 * 54 + e1) * 54 + e3;
  return (e0 * 54 + e1) * 54 + e2;
}

interface XXCrossTables {
  key: string;
  goalKey: number;
  targetCross: number[];
  cTarget: number[];
  eTarget: number[];
  pairDists: Uint8Array[];
  crossDists: Uint8Array[];
  revXX3: Map<number, Map<number, string[]>>[];
  rev3E1P: Map<number, Map<number, string[]>>[][];
}

const xxTablesCache = new Map<string, XXCrossTables>();

function buildPairDistTable(cTarget: number, eTarget: number): Uint8Array {
  const dist = new Uint8Array(54 * 54).fill(9);
  dist[cTarget * 54 + eTarget] = 0;
  const queue = [cTarget, eTarget];
  for (let head = 0; head < queue.length; head += 2) {
    const c = queue[head]!;
    const e = queue[head + 1]!;
    const d = dist[c * 54 + e]!;
    for (const turn of turns) {
      const nc = turn.permutation[c]!;
      const ne = turn.permutation[e]!;
      const nk = nc * 54 + ne;
      if (dist[nk] !== 9) continue;
      dist[nk] = d + 1;
      queue.push(nc, ne);
    }
  }
  return dist;
}

function buildEdgeDistTable(target: number): Uint8Array {
  const dist = new Uint8Array(54).fill(9);
  dist[target] = 0;
  const queue = [target];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]!;
    const d = dist[cur]!;
    for (const turn of turns) {
      const nxt = turn.permutation[cur]!;
      if (dist[nxt] !== 9) continue;
      dist[nxt] = d + 1;
      queue.push(nxt);
    }
  }
  return dist;
}

function recordNested(map: Map<number, Map<number, string[]>>, k1: number, k2: number, path: string[]) {
  let inner = map.get(k1);
  if (!inner) {
    inner = new Map();
    map.set(k1, inner);
  }
  if (!inner.has(k2)) inner.set(k2, path);
}

function getXXCrossTables(targetCross: number[], cTarget: number[], eTarget: number[]): XXCrossTables {
  const goalKey = edgeKey4(targetCross[0]!, targetCross[1]!, targetCross[2]!, targetCross[3]!);
  const key = `${goalKey}:${cTarget.join(',')}:${eTarget.join(',')}`;
  const hit = xxTablesCache.get(key);
  if (hit) return hit;

  const pairDists = [0, 1, 2, 3].map(k => buildPairDistTable(cTarget[k]!, eTarget[k]!));
  const crossDists = targetCross.map(t => buildEdgeDistTable(t));
  const revXX3: Map<number, Map<number, string[]>>[] = Array.from({ length: 6 }, () => new Map());
  const rev3E1P: Map<number, Map<number, string[]>>[][] = Array.from(
    { length: 4 },
    () => Array.from({ length: 4 }, () => new Map()),
  );

  const start = [...targetCross, ...cTarget, ...eTarget];
  for (let p = 0; p < 6; p++) {
    const [a, b] = SLOT_PAIRS[p]!;
    recordNested(
      revXX3[p]!,
      goalKey,
      (cTarget[a]! * 54 + eTarget[a]!) * 2916 + (cTarget[b]! * 54 + eTarget[b]!),
      [],
    );
  }
  for (let skip = 0; skip < 4; skip++) {
    const k3 = edgeKey3(skip, targetCross[0]!, targetCross[1]!, targetCross[2]!, targetCross[3]!);
    for (let a = 0; a < 4; a++) {
      recordNested(rev3E1P[skip]![a]!, k3, cTarget[a]! * 54 + eTarget[a]!, []);
    }
  }

  let frontier: { s: number[]; path: string[]; lastFace: number }[] = [{ s: start, path: [], lastFace: -1 }];
  for (let depth = 1; depth <= 3; depth++) {
    const nextFrontier: { s: number[]; path: string[]; lastFace: number }[] = [];
    for (const node of frontier) {
      const s = node.s;
      for (const turn of turns) {
        if (turn.face === node.lastFace) continue;
        if (node.lastFace >= 0 && turn.face === opposite(node.lastFace) && turn.face < node.lastFace) continue;
        const perm = turn.permutation;
        const n0 = perm[s[0]!]!, n1 = perm[s[1]!]!, n2 = perm[s[2]!]!, n3 = perm[s[3]!]!;
        const ek = edgeKey4(n0, n1, n2, n3);
        const c0 = perm[s[4]!]!, c1 = perm[s[5]!]!, c2 = perm[s[6]!]!, c3 = perm[s[7]!]!;
        const e0 = perm[s[8]!]!, e1 = perm[s[9]!]!, e2 = perm[s[10]!]!, e3 = perm[s[11]!]!;
        const nextPath = [...node.path, turn.move];
        const pk0 = c0 * 54 + e0;
        const pk1 = c1 * 54 + e1;
        const pk2 = c2 * 54 + e2;
        const pk3 = c3 * 54 + e3;
        const pks = [pk0, pk1, pk2, pk3];

        // Only record reverse XX-Cross tails that keep Cross open until the final forward move.
        if (ek !== goalKey) {
          recordNested(revXX3[0]!, ek, pk0 * 2916 + pk1, nextPath);
          recordNested(revXX3[1]!, ek, pk0 * 2916 + pk2, nextPath);
          recordNested(revXX3[2]!, ek, pk0 * 2916 + pk3, nextPath);
          recordNested(revXX3[3]!, ek, pk1 * 2916 + pk2, nextPath);
          recordNested(revXX3[4]!, ek, pk1 * 2916 + pk3, nextPath);
          recordNested(revXX3[5]!, ek, pk2 * 2916 + pk3, nextPath);
        }

        for (let skip = 0; skip < 4; skip++) {
          const k3 = edgeKey3(skip, n0, n1, n2, n3);
          for (let a = 0; a < 4; a++) {
            recordNested(rev3E1P[skip]![a]!, k3, pks[a]!, nextPath);
          }
        }

        if (depth < 3) {
          nextFrontier.push({
            s: [n0, n1, n2, n3, c0, c1, c2, c3, e0, e1, e2, e3],
            path: nextPath,
            lastFace: turn.face,
          });
        }
      }
    }
    frontier = nextFrontier;
  }

  const built: XXCrossTables = { key, goalKey, targetCross, cTarget, eTarget, pairDists, crossDists, revXX3, rev3E1P };
  xxTablesCache.set(key, built);
  return built;
}

/**
 * Verify on a real Cube that `moves` is a genuine simultaneous X-Cross (exactly 1 pair):
 * - Cross is NOT solved at any proper prefix `0..moves.length - 2` (never concatenates Cross + F2L!),
 * - After the final move, Cross IS solved AND exactly 1 F2L pair is solved.
 */
export function isGenuineSimultaneousXCross(cube: Cube, moves: readonly string[]): boolean {
  if (!moves.length) return false;
  const cf = faceFor(cube, 0);
  if (crossSolved(cube.state, cf)) return false;
  const probe = cube.clone();
  for (let i = 0; i < moves.length; i++) {
    probe.applyMove(moves[i]!);
    const solvedCross = crossSolved(probe.state, cf);
    if (i < moves.length - 1 && solvedCross) return false;
  }
  const rec = recognizeF2L(probe.state, 0);
  return rec.crossSolved && rec.solvedCount === 1;
}

/**
 * Verify on a real Cube that `moves` is a genuine simultaneous XX-Cross:
 * - Cross is NOT solved at any proper prefix `0..moves.length - 2` (never concatenates Cross + F2L!),
 * - After the final move, Cross IS solved AND at least 2 F2L pairs are solved.
 */
export function isGenuineSimultaneousXXCross(cube: Cube, moves: readonly string[]): boolean {
  if (!moves.length) return false;
  const cf = faceFor(cube, 0);
  if (crossSolved(cube.state, cf)) return false;
  const probe = cube.clone();
  for (let i = 0; i < moves.length; i++) {
    probe.applyMove(moves[i]!);
    const solvedCross = crossSolved(probe.state, cf);
    if (i < moves.length - 1 && solvedCross) return false;
  }
  const rec = recognizeF2L(probe.state, 0);
  return rec.crossSolved && rec.solvedCount >= 2;
}

/**
 * Directed two-stage open-edge blockbuilding + depth-3 reverse meet-in-the-middle search
 * for genuine simultaneous XX-Cross solutions (only used by `xxcross-1lll` profile).
 *
 * Stage 1 builds an open-edge block (3 Cross edges + 1 F2L pair while keeping the 4th Cross
 * edge open so `crossSolved === false`). Stage 2 meets the cached depth-3 reverse XX-Cross
 * table to simultaneously insert a 2nd F2L pair while closing the final Cross edge(s).
 * Every returned candidate is verified on a real Cube via `isGenuineSimultaneousXXCross`.
 */
export function findXXCrossPlans(
  cube: Cube,
  options: { maxMoves?: number; budgetMs?: number; maxResults?: number } = {},
): CrossPlanCandidate[] {
  const maxMoves = Math.min(12, Math.max(6, options.maxMoves ?? 12));
  const budgetMs = options.budgetMs ?? 28;
  const maxResults = options.maxResults ?? 5;
  const crossFace = faceFor(cube, 0);
  if (crossSolved(cube.state, crossFace)) return [];

  const edgesList = crossEdges(cube, crossFace);
  const f2l0 = recognizeF2L(cube.state, 0);
  const targetCross = edgesList.map(e => e.to);
  const cTarget = f2l0.slots.map(s => s.corner.targetStickers[0]!);
  const eTarget = f2l0.slots.map(s => s.edge.targetStickers[0]!);

  const tables = getXXCrossTables(targetCross, cTarget, eTarget);
  const { goalKey, pairDists, crossDists, revXX3, rev3E1P } = tables;

  const deadline = performance.now() + budgetMs;
  const stage1Deadline = performance.now() + budgetMs * 0.52;

  const ce0 = edgesList.map(e => e.from);
  const c0 = f2l0.slots.map(s => s.corner.stickers[0]!);
  const e0 = f2l0.slots.map(s => s.edge.stickers[0]!);

  const foundXX = new Map<string, string[]>();
  let bestXXLen = maxMoves + 1;

  interface Stage1Block {
    s: number[];
    moves: string[];
    slotA: number;
    openEdge: number;
    score: number;
  }
  const stage1States: Stage1Block[] = [];
  const seenStage1 = new Set<string>();

  const pushStage1 = (moves: string[], skip: number, slotA: number, maxS1Len: number) => {
    if (moves.length > Math.min(maxS1Len, maxMoves - 2)) return;
    const s = [...ce0, ...c0, ...e0];
    for (let i = 0; i < moves.length; i++) {
      const turn = turnsByMove.get(moves[i]!);
      if (!turn) return;
      const perm = turn.permutation;
      for (let j = 0; j < 12; j++) s[j] = perm[s[j]!]!;
      if (edgeKey4(s[0]!, s[1]!, s[2]!, s[3]!) === goalKey) {
        const solvedPairs = [0, 1, 2, 3].filter(k => s[4 + k] === cTarget[k] && s[8 + k] === eTarget[k]).length;
        if (solvedPairs >= 2 && i === moves.length - 1) {
          const k = moves.join(' ');
          if (!foundXX.has(k)) {
            foundXX.set(k, moves);
            if (moves.length < bestXXLen) bestXXLen = moves.length;
          }
        }
        return;
      }
    }
    let bestRem = 9;
    for (let b = 0; b < 4; b++) {
      if (b === slotA) continue;
      const db = pairDists[b]![s[4 + b]! * 54 + s[8 + b]!]!;
      if (db < bestRem) bestRem = db;
    }
    const dOpen = crossDists[skip]![s[skip]!]!;
    const key = `${edgeKey4(s[0]!, s[1]!, s[2]!, s[3]!)}:${slotA}:${s[4 + slotA]! * 54 + s[8 + slotA]!}`;
    if (seenStage1.has(key)) return;
    seenStage1.add(key);
    stage1States.push({
      s,
      moves,
      slotA,
      openEdge: skip,
      score: moves.length + 1.2 * bestRem + 0.8 * dOpen,
    });
  };

  // Stage 1: 3-ply (and conditional 4-ply when < 56 open-edge blocks found) probing revXX3 & rev3E1P
  let s1Frontier: { s: number[]; path: string[]; lastFace: number; sc: number }[] = [
    { s: [...ce0, ...c0, ...e0], path: [], lastFace: -1, sc: 0 },
  ];
  for (let d = 0; d <= 4; d++) {
    if (performance.now() >= stage1Deadline) break;
    if (d === 4 && (stage1States.length >= 56 || foundXX.size >= 2)) break;
    const maxS1 = d === 4 ? 7 : 6;
    const nextF: { s: number[]; path: string[]; lastFace: number; sc: number }[] = [];

    for (let fi = 0; fi < s1Frontier.length; fi++) {
      if ((fi & 31) === 0 && performance.now() >= stage1Deadline) break;
      const node = s1Frontier[fi]!;
      const s = node.s;
      const ek = edgeKey4(s[0]!, s[1]!, s[2]!, s[3]!);
      if (d > 0 && ek === goalKey) continue;

      const pks = [
        s[4]! * 54 + s[8]!,
        s[5]! * 54 + s[9]!,
        s[6]! * 54 + s[10]!,
        s[7]! * 54 + s[11]!,
      ];

      // Direct depth-3 XX-Cross hit from Stage 1 (length <= 7)
      for (let p = 0; p < 6; p++) {
        const [a, b] = SLOT_PAIRS[p]!;
        const tail = revXX3[p]!.get(ek)?.get(pks[a]! * 2916 + pks[b]!);
        if (tail && d + tail.length <= maxMoves) {
          const moves = simplify([...node.path, ...invert(tail)]);
          if (moves.length > 0 && moves.length <= maxMoves) {
            const k = moves.join(' ');
            if (!foundXX.has(k)) {
              foundXX.set(k, moves);
              if (moves.length < bestXXLen) bestXXLen = moves.length;
            }
          }
        }
      }

      // Probe rev3E1P for open-edge blocks (3 Cross edges + 1 F2L pair, 4th Cross edge open)
      if (stage1States.length < 700) {
        for (let skip = 0; skip < 4; skip++) {
          const k3 = edgeKey3(skip, s[0]!, s[1]!, s[2]!, s[3]!);
          for (let a = 0; a < 4; a++) {
            const tail = rev3E1P[skip]![a]!.get(k3)?.get(pks[a]!);
            if (tail && d + tail.length <= maxS1) {
              const moves = simplify([...node.path, ...invert(tail)]);
              if (moves.length > 0 && moves.length <= maxS1) pushStage1(moves, skip, a, maxS1);
            }
          }
        }
      }

      if (d === 4) continue;
      if (d === 3 && (stage1States.length >= 56 || foundXX.size >= 2)) continue;
      for (let ti = 0; ti < turns.length; ti++) {
        const turn = turns[ti]!;
        if (turn.face === node.lastFace) continue;
        if (node.lastFace >= 0 && turn.face === opposite(node.lastFace) && turn.face < node.lastFace) continue;
        const perm = turn.permutation;
        const ns = [
          perm[s[0]!]!, perm[s[1]!]!, perm[s[2]!]!, perm[s[3]!]!,
          perm[s[4]!]!, perm[s[5]!]!, perm[s[6]!]!, perm[s[7]!]!,
          perm[s[8]!]!, perm[s[9]!]!, perm[s[10]!]!, perm[s[11]!]!,
        ];
        if (d >= 2) {
          const eSum = crossDists[0]![ns[0]!]! + crossDists[1]![ns[1]!]!
            + crossDists[2]![ns[2]!]! + crossDists[3]![ns[3]!]!;
          const pMin = Math.min(
            pairDists[0]![ns[4]! * 54 + ns[8]!]!,
            pairDists[1]![ns[5]! * 54 + ns[9]!]!,
            pairDists[2]![ns[6]! * 54 + ns[10]!]!,
            pairDists[3]![ns[7]! * 54 + ns[11]!]!,
          );
          nextF.push({ s: ns, path: [...node.path, turn.move], lastFace: turn.face, sc: eSum + 1.5 * pMin });
        } else {
          nextF.push({ s: ns, path: [...node.path, turn.move], lastFace: turn.face, sc: 0 });
        }
      }
    }
    s1Frontier = d === 2
      ? nextF.sort((a, b) => a.sc - b.sc).slice(0, 320)
      : d === 3
        ? nextF.sort((a, b) => a.sc - b.sc).slice(0, 220)
        : nextF;
  }

  // Stage 2: Select diverse top Stage-1 open-edge blocks across (openEdge, slotA) buckets
  // and run directed beam (up to 4 forward plies) meeting revXX3 (up to 3 reverse plies).
  stage1States.sort((a, b) => a.score - b.score);
  const bucketCount = new Map<number, number>();
  const topStage1: Stage1Block[] = [];
  for (const st of stage1States) {
    const bk = st.openEdge * 4 + st.slotA;
    const cnt = bucketCount.get(bk) ?? 0;
    if (cnt >= 6) continue;
    bucketCount.set(bk, cnt + 1);
    topStage1.push(st);
    if (topStage1.length >= 64) break;
  }

  for (let si = 0; si < topStage1.length; si++) {
    if (performance.now() >= deadline) break;
    if (foundXX.size >= 6 && bestXXLen <= 9) break;
    const st = topStage1[si]!;
    const remBudget = Math.min(maxMoves, bestXXLen) - st.moves.length;
    if (remBudget < 1) continue;
    const maxS2Forward = Math.min(4, remBudget);

    let f2: { s: number[]; path: string[]; lastFace: number; sc: number }[] = [
      { s: st.s, path: [], lastFace: -1, sc: 0 },
    ];
    for (let d2 = 0; d2 <= maxS2Forward; d2++) {
      if (performance.now() >= deadline) break;
      const nextF2Map = new Map<string, { s: number[]; path: string[]; lastFace: number; sc: number }>();

      for (let fi = 0; fi < f2.length; fi++) {
        const node = f2[fi]!;
        const s = node.s;
        const ek = edgeKey4(s[0]!, s[1]!, s[2]!, s[3]!);
        if (d2 > 0 && ek === goalKey) continue;

        const pkA = s[4 + st.slotA]! * 54 + s[8 + st.slotA]!;
        for (let b = 0; b < 4; b++) {
          if (b === st.slotA) continue;
          const pIdx = PAIR_INDEX_OF[st.slotA]![b]!;
          const pkB = s[4 + b]! * 54 + s[8 + b]!;
          const pairKey = st.slotA < b ? pkA * 2916 + pkB : pkB * 2916 + pkA;
          const tail = revXX3[pIdx]!.get(ek)?.get(pairKey);
          if (tail && st.moves.length + d2 + tail.length <= Math.min(maxMoves, bestXXLen)) {
            const moves = simplify([...st.moves, ...node.path, ...invert(tail)]);
            if (moves.length > 0 && moves.length <= maxMoves) {
              const k = moves.join(' ');
              if (!foundXX.has(k)) {
                foundXX.set(k, moves);
                if (moves.length < bestXXLen) bestXXLen = moves.length;
              }
            }
          }
        }

        if (d2 === maxS2Forward) continue;
        for (let ti = 0; ti < turns.length; ti++) {
          const turn = turns[ti]!;
          if (turn.face === node.lastFace) continue;
          if (node.lastFace >= 0 && turn.face === opposite(node.lastFace) && turn.face < node.lastFace) continue;
          const perm = turn.permutation;
          const n0 = perm[s[0]!]!, n1 = perm[s[1]!]!, n2 = perm[s[2]!]!, n3 = perm[s[3]!]!;
          const ncA = perm[s[4 + st.slotA]!]!, neA = perm[s[8 + st.slotA]!]!;
          const keptEdges = Number(n0 === targetCross[0]) + Number(n1 === targetCross[1])
            + Number(n2 === targetCross[2]) + Number(n3 === targetCross[3]);
          const aDist = pairDists[st.slotA]![ncA * 54 + neA]!;
          if (keptEdges < 2 || aDist > 2) continue;

          const ns = [
            n0, n1, n2, n3,
            perm[s[4]!]!, perm[s[5]!]!, perm[s[6]!]!, perm[s[7]!]!,
            perm[s[8]!]!, perm[s[9]!]!, perm[s[10]!]!, perm[s[11]!]!,
          ];
          let bestB = 9;
          let bestBIdx = -1;
          for (let b = 0; b < 4; b++) {
            if (b === st.slotA) continue;
            const db = pairDists[b]![ns[4 + b]! * 54 + ns[8 + b]!]!;
            if (db < bestB) { bestB = db; bestBIdx = b; }
          }
          const sc = d2 + 1 + 1.3 * bestB + aDist + (4 - keptEdges);
          const nEk = edgeKey4(n0, n1, n2, n3);
          const dedupKey = `${nEk}:${ncA * 54 + neA}:${bestBIdx >= 0 ? ns[4 + bestBIdx]! * 54 + ns[8 + bestBIdx]! : 0}`;
          const prev = nextF2Map.get(dedupKey);
          if (!prev || sc < prev.sc) {
            nextF2Map.set(dedupKey, { s: ns, path: [...node.path, turn.move], lastFace: turn.face, sc });
          }
        }
      }
      f2 = [...nextF2Map.values()].sort((a, b) => a.sc - b.sc).slice(0, 90);
      if (!f2.length) break;
    }
  }

  // Strictly verify every candidate on a real Cube with anti-concatenation guard,
  // favoring diverse solved-slot combinations so downstream F2L+1LLL has strong choices!
  const verified: CrossPlanCandidate[] = [];
  const seenAfter = new Set<string>();
  const maskCount = new Map<string, number>();
  const sortedMoves = [...foundXX.values()].sort((a, b) => a.length - b.length);
  for (const moves of sortedMoves) {
    if (verified.length >= maxResults) break;
    if (!isGenuineSimultaneousXXCross(cube, moves)) continue;
    const afterCube = cube.clone().applyMoves(moves);
    const rec = recognizeF2L(afterCube.state, 0);
    const afterKey = afterCube.toString();
    if (seenAfter.has(afterKey)) continue;
    const mask = rec.slots.filter(s => s.solved).map(s => s.id).join(',');
    const cnt = maskCount.get(mask) ?? 0;
    if (cnt >= 2 && verified.length >= 2) continue;
    seenAfter.add(afterKey);
    maskCount.set(mask, cnt + 1);
    verified.push({ moves, solvedPairs: rec.solvedCount });
  }
  return verified;
}
