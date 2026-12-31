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
  /** Adjacent Cross-edge indices `[e1, e2]` for each F2L slot `0..3` (for 2x2x2 blockbuilding). */
  slotAdjEdges: [number, number][];
  /** Cross-face rotation permutations `D^0, D^1, D^2, D^3` and their inverses (works on all 24 holds). */
  dPerms: Uint8Array[];
  dInvPerms: Uint8Array[];
  targetCrossRot: number[][];
  pairDists: Uint8Array[];
  crossDists: Uint8Array[];
  /** Unified depth-3 reverse XX-Cross table keyed by `edgeKey4`, mapping to 6 slot-pair submaps. */
  revXX3ByEk: Map<number, (Map<number, string[]> | undefined)[]>;
  /** Unified depth-3 reverse 3-edges + 1-pair table per open edge `0..3`, mapping `edgeKey3` -> 4 slot submaps. */
  rev3E1PBySkip: Map<number, (Map<number, string[]> | undefined)[]>[];
  /** Compact depth-3 reverse 2x2x2 block table per slot `0..3`, mapping `e1*54+e2` -> `pairKey -> path`. */
  rev2E1P: Map<number, Map<number, string[]>>[];
}

const xxTablesCache = new Map<string, XXCrossTables>();
const identityPerm54 = Uint8Array.from({ length: 54 }, (_, i) => i);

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

function recordSubmap(
  outer: Map<number, (Map<number, string[]> | undefined)[]>,
  outerKey: number,
  slotsLen: number,
  slotIdx: number,
  innerKey: number,
  path: string[],
) {
  let arr = outer.get(outerKey);
  if (!arr) {
    arr = new Array<Map<number, string[]> | undefined>(slotsLen);
    outer.set(outerKey, arr);
  }
  let inner = arr[slotIdx];
  if (!inner) {
    inner = new Map<number, string[]>();
    arr[slotIdx] = inner;
  }
  if (!inner.has(innerKey)) inner.set(innerKey, path);
}

function recordNested(map: Map<number, Map<number, string[]>>, k1: number, k2: number, path: string[]) {
  let inner = map.get(k1);
  if (!inner) {
    inner = new Map();
    map.set(k1, inner);
  }
  if (!inner.has(k2)) inner.set(k2, path);
}

function getXXCrossTables(
  crossFace: number,
  targetCross: number[],
  cTarget: number[],
  eTarget: number[],
  slotAdjEdges: [number, number][],
): XXCrossTables {
  const goalKey = edgeKey4(targetCross[0]!, targetCross[1]!, targetCross[2]!, targetCross[3]!);
  const key = `${crossFace}:${goalKey}:${cTarget.join(',')}:${eTarget.join(',')}`;
  const hit = xxTablesCache.get(key);
  if (hit) return hit;

  const cfName = FACE_NAMES[crossFace]!;
  const p1 = new Uint8Array(turnsByMove.get(cfName)!.permutation);
  const p2 = new Uint8Array(turnsByMove.get(cfName + '2')!.permutation);
  const p3 = new Uint8Array(turnsByMove.get(cfName + "'")!.permutation);
  const dPerms = [identityPerm54, p1, p2, p3];
  const dInvPerms = [identityPerm54, p3, p2, p1];
  const targetCrossRot = dPerms.map(perm => targetCross.map(t => perm[t]!));

  const pairDists = [0, 1, 2, 3].map(k => buildPairDistTable(cTarget[k]!, eTarget[k]!));
  const crossDists = targetCross.map(t => buildEdgeDistTable(t));
  const revXX3ByEk = new Map<number, (Map<number, string[]> | undefined)[]>();
  const rev3E1PBySkip: Map<number, (Map<number, string[]> | undefined)[]>[] = Array.from({ length: 4 }, () => new Map());
  const rev2E1P: Map<number, Map<number, string[]>>[] = Array.from({ length: 4 }, () => new Map());

  const start = [...targetCross, ...cTarget, ...eTarget];
  for (let p = 0; p < 6; p++) {
    const [a, b] = SLOT_PAIRS[p]!;
    recordSubmap(
      revXX3ByEk,
      goalKey,
      6,
      p,
      (cTarget[a]! * 54 + eTarget[a]!) * 2916 + (cTarget[b]! * 54 + eTarget[b]!),
      [],
    );
  }
  for (let skip = 0; skip < 4; skip++) {
    const k3 = edgeKey3(skip, targetCross[0]!, targetCross[1]!, targetCross[2]!, targetCross[3]!);
    for (let a = 0; a < 4; a++) {
      recordSubmap(rev3E1PBySkip[skip]!, k3, 4, a, cTarget[a]! * 54 + eTarget[a]!, []);
    }
  }
  for (let a = 0; a < 4; a++) {
    const [ae1, ae2] = slotAdjEdges[a]!;
    recordNested(rev2E1P[a]!, targetCross[ae1]! * 54 + targetCross[ae2]!, cTarget[a]! * 54 + eTarget[a]!, []);
  }

  let frontier: { s: number[]; path: string[]; lastFace: number }[] = [{ s: start, path: [], lastFace: -1 }];
  for (let depth = 1; depth <= 3; depth++) {
    const nextFrontier: { s: number[]; path: string[]; lastFace: number }[] = [];
    for (let fi = 0; fi < frontier.length; fi++) {
      const node = frontier[fi]!;
      const s = node.s;
      for (let ti = 0; ti < turns.length; ti++) {
        const turn = turns[ti]!;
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
        const ne = [n0, n1, n2, n3];

        // Only record reverse XX-Cross tails that keep Cross open until the final forward move.
        if (ek !== goalKey) {
          recordSubmap(revXX3ByEk, ek, 6, 0, pk0 * 2916 + pk1, nextPath);
          recordSubmap(revXX3ByEk, ek, 6, 1, pk0 * 2916 + pk2, nextPath);
          recordSubmap(revXX3ByEk, ek, 6, 2, pk0 * 2916 + pk3, nextPath);
          recordSubmap(revXX3ByEk, ek, 6, 3, pk1 * 2916 + pk2, nextPath);
          recordSubmap(revXX3ByEk, ek, 6, 4, pk1 * 2916 + pk3, nextPath);
          recordSubmap(revXX3ByEk, ek, 6, 5, pk2 * 2916 + pk3, nextPath);
        }

        for (let skip = 0; skip < 4; skip++) {
          const k3 = edgeKey3(skip, n0, n1, n2, n3);
          for (let a = 0; a < 4; a++) {
            recordSubmap(rev3E1PBySkip[skip]!, k3, 4, a, pks[a]!, nextPath);
          }
        }
        for (let a = 0; a < 4; a++) {
          const [ae1, ae2] = slotAdjEdges[a]!;
          recordNested(rev2E1P[a]!, ne[ae1]! * 54 + ne[ae2]!, pks[a]!, nextPath);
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

  const built: XXCrossTables = {
    key,
    goalKey,
    targetCross,
    cTarget,
    eTarget,
    slotAdjEdges,
    dPerms,
    dInvPerms,
    targetCrossRot,
    pairDists,
    crossDists,
    revXX3ByEk,
    rev3E1PBySkip,
    rev2E1P,
  };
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
 * Directed two-stage blockbuilding (3-edge + 1-pair open blocks AND 2x2x2 blocks) +
 * D-offset-aware unified length-ordered beam + depth-3 reverse meet-in-the-middle search
 * across all 6 F2L slot-pair combinations for genuine simultaneous XX-Cross solutions
 * (only used by `xxcross-1lll` profile).
 *
 * Uses a guaranteed minimum node floor alongside wall-clock budgeting so slower CPUs maintain
 * high XX-Cross coverage deterministically, and ranks verified candidates by both XX-Cross HTM
 * and remaining 2-pair F2L distance across diverse slot-pair masks.
 */
export function findXXCrossPlans(
  cube: Cube,
  options: { maxMoves?: number; budgetMs?: number; maxResults?: number; minNodes?: number } = {},
): CrossPlanCandidate[] {
  const maxMoves = Math.min(12, Math.max(6, options.maxMoves ?? 12));
  const budgetMs = options.budgetMs ?? 36;
  const maxResults = options.maxResults ?? 10;
  const minNodes = options.minNodes ?? 18000;
  const crossFace = faceFor(cube, 0);
  if (crossSolved(cube.state, crossFace)) return [];

  const edgesList = crossEdges(cube, crossFace);
  const f2l0 = recognizeF2L(cube.state, 0);
  const targetCross = edgesList.map(e => e.to);
  const cTarget = f2l0.slots.map(s => s.corner.targetStickers[0]!);
  const eTarget = f2l0.slots.map(s => s.edge.targetStickers[0]!);
  const slotAdjEdges: [number, number][] = f2l0.slots.map(slot => {
    const adj: number[] = [];
    for (let e = 0; e < 4; e++) {
      if (slot.corner.colors.includes(edgesList[e]!.colors[1]!)) adj.push(e);
    }
    return [adj[0] ?? 0, adj[1] ?? 1];
  });

  const tables = getXXCrossTables(crossFace, targetCross, cTarget, eTarget, slotAdjEdges);
  const { goalKey, dInvPerms, targetCrossRot, pairDists, crossDists, revXX3ByEk, rev3E1PBySkip, rev2E1P } = tables;

  const deadline = performance.now() + budgetMs;

  const ce0 = edgesList.map(e => e.from);
  const c0 = f2l0.slots.map(s => s.corner.stickers[0]!);
  const e0 = f2l0.slots.map(s => s.edge.stickers[0]!);

  const foundXX = new Map<string, { moves: string[]; remDist: number; mask: number }>();
  const foundMasks = new Set<number>();
  let bestXXLen = maxMoves + 1;

  const recordXXRaw = (moves: string[]) => {
    if (!moves.length || moves.length > maxMoves) return;
    const k = moves.join(' ');
    if (foundXX.has(k)) return;
    // Fast 12-piece simulation verifies Cross stays open until the final move and computes
    // solved slot mask + remaining 2-pair F2L distance in O(1) without Cube.clone().
    let s0 = ce0[0]!, s1 = ce0[1]!, s2 = ce0[2]!, s3 = ce0[3]!;
    let sc0 = c0[0]!, sc1 = c0[1]!, sc2 = c0[2]!, sc3 = c0[3]!;
    let se0 = e0[0]!, se1 = e0[1]!, se2 = e0[2]!, se3 = e0[3]!;
    for (let i = 0; i < moves.length; i++) {
      const turn = turnsByMove.get(moves[i]!);
      if (!turn) return;
      const perm = turn.permutation;
      s0 = perm[s0]!; s1 = perm[s1]!; s2 = perm[s2]!; s3 = perm[s3]!;
      sc0 = perm[sc0]!; sc1 = perm[sc1]!; sc2 = perm[sc2]!; sc3 = perm[sc3]!;
      se0 = perm[se0]!; se1 = perm[se1]!; se2 = perm[se2]!; se3 = perm[se3]!;
      if (i < moves.length - 1 && edgeKey4(s0, s1, s2, s3) === goalKey) return;
    }
    if (edgeKey4(s0, s1, s2, s3) !== goalKey) return;
    const scs = [sc0, sc1, sc2, sc3];
    const ses = [se0, se1, se2, se3];
    let mask = 0;
    let solvedPairs = 0;
    let remDist = 0;
    for (let a = 0; a < 4; a++) {
      if (scs[a] === cTarget[a] && ses[a] === eTarget[a]) {
        mask |= 1 << a;
        solvedPairs++;
      } else {
        remDist += pairDists[a]![scs[a]! * 54 + ses[a]!]!;
      }
    }
    if (solvedPairs < 2) return;
    foundXX.set(k, { moves, remDist, mask });
    foundMasks.add(mask);
    if (moves.length < bestXXLen) bestXXLen = moves.length;
  };

  const probeRevXX3 = (
    ek: number,
    pk0: number,
    pk1: number,
    pk2: number,
    pk3: number,
    prefix: string[],
    extraMove: string | undefined,
    prefixLen: number,
  ) => {
    const submaps = revXX3ByEk.get(ek);
    if (!submaps) return;
    const pks = [pk0, pk1, pk2, pk3];
    for (let p = 0; p < 6; p++) {
      const m = submaps[p];
      if (!m) continue;
      const [a, b] = SLOT_PAIRS[p]!;
      const tail = m.get(pks[a]! * 2916 + pks[b]!);
      if (tail && prefixLen + tail.length <= maxMoves) {
        const raw = extraMove ? [...prefix, extraMove, ...invert(tail)] : [...prefix, ...invert(tail)];
        const moves = simplify(raw);
        if (moves.length > 0 && moves.length <= maxMoves) recordXXRaw(moves);
      }
    }
  };

  interface BlockSeed {
    s: number[];
    moves: string[];
    slotA: number;
    pairBucket: number;
    score: number;
    lastFace: number;
    is3E1P: boolean;
  }
  const blockSeeds = new Map<number, BlockSeed>();

  // Evaluate D-offset-aware block quality across all 4 cross-face offsets (0, D, D2, D').
  // Returns `{ score, bestB }` where `D`-offset Keyhole/pseudo-Cross states score naturally
  // instead of being discarded when raw `keptEdges` drops to 0 after a `D` turn!
  const evalOffsetBlock = (
    n0: number, n1: number, n2: number, n3: number,
    sc0: number, sc1: number, sc2: number, sc3: number,
    se0: number, se1: number, se2: number, se3: number,
    slotA: number,
    curLen: number,
  ): { score: number; bestB: number; minADist: number; maxKept: number } => {
    const scs = [sc0, sc1, sc2, sc3];
    const ses = [se0, se1, se2, se3];
    const cA = scs[slotA]!;
    const eA = ses[slotA]!;
    let bestScore = 999;
    let bestB = (slotA + 1) & 3;
    let bestADist = 9;
    let bestKept = 0;

    for (let k = 0; k < 4; k++) {
      const tRot = targetCrossRot[k]!;
      const kept =
        Number(n0 === tRot[0]) +
        Number(n1 === tRot[1]) +
        Number(n2 === tRot[2]) +
        Number(n3 === tRot[3]);
      if (kept === 0 && k > 0) continue;
      const dInv = dInvPerms[k]!;
      const aDist = pairDists[slotA]![dInv[cA]! * 54 + dInv[eA]!]!;
      let b1 = 9;
      let b2 = 9;
      let b1Idx = (slotA + 1) & 3;
      for (let b = 0; b < 4; b++) {
        if (b === slotA) continue;
        const db = pairDists[b]![dInv[scs[b]!]! * 54 + dInv[ses[b]!]!]!;
        if (db < b1) {
          b2 = b1;
          b1 = db;
          b1Idx = b;
        } else if (db < b2) {
          b2 = db;
        }
      }
      const alignPenalty = k === 0 ? 0 : 0.85;
      const sc = curLen + alignPenalty + 1.25 * (4 - kept) + 1.05 * aDist + 1.25 * b1 + 0.14 * b2;
      if (sc < bestScore) {
        bestScore = sc;
        bestB = b1Idx;
        bestADist = aDist;
        bestKept = kept;
      }
    }
    return { score: bestScore, bestB, minADist: bestADist, maxKept: bestKept };
  };

  const pushBlockSeed = (moves: string[], slotA: number, maxSeedLen: number, is3E1P: boolean) => {
    if (!moves.length || moves.length > Math.min(maxSeedLen, maxMoves - 3)) return;
    let s0 = ce0[0]!, s1 = ce0[1]!, s2 = ce0[2]!, s3 = ce0[3]!;
    let sc0 = c0[0]!, sc1 = c0[1]!, sc2 = c0[2]!, sc3 = c0[3]!;
    let se0 = e0[0]!, se1 = e0[1]!, se2 = e0[2]!, se3 = e0[3]!;
    for (let i = 0; i < moves.length; i++) {
      const turn = turnsByMove.get(moves[i]!);
      if (!turn) return;
      const perm = turn.permutation;
      s0 = perm[s0]!; s1 = perm[s1]!; s2 = perm[s2]!; s3 = perm[s3]!;
      sc0 = perm[sc0]!; sc1 = perm[sc1]!; sc2 = perm[sc2]!; sc3 = perm[sc3]!;
      se0 = perm[se0]!; se1 = perm[se1]!; se2 = perm[se2]!; se3 = perm[se3]!;
      if (edgeKey4(s0, s1, s2, s3) === goalKey) {
        if (i === moves.length - 1) recordXXRaw(moves);
        return;
      }
    }
    const ev = evalOffsetBlock(s0, s1, s2, s3, sc0, sc1, sc2, sc3, se0, se1, se2, se3, slotA, moves.length);
    const ek = edgeKey4(s0, s1, s2, s3);
    // Immediately probe revXX3 on every discovered block seed before Stage-2 quota truncation,
    // so short 7-10 move XX-Crosses finishing 1-3 moves after a 3E1P/2E1P block are never evicted!
    if (revXX3ByEk.has(ek)) {
      probeRevXX3(
        ek,
        sc0 * 54 + se0,
        sc1 * 54 + se1,
        sc2 * 54 + se2,
        sc3 * 54 + se3,
        moves,
        undefined,
        moves.length,
      );
    }
    const pkA = (slotA === 0 ? sc0 * 54 + se0 : slotA === 1 ? sc1 * 54 + se1 : slotA === 2 ? sc2 * 54 + se2 : sc3 * 54 + se3);
    const key = (ek * 2916 + pkA) * 4 + slotA;
    const prev = blockSeeds.get(key);
    if (prev && (prev.moves.length < moves.length || (prev.moves.length === moves.length && prev.score <= ev.score))) return;
    const lastTurn = turnsByMove.get(moves[moves.length - 1]!);
    blockSeeds.set(key, {
      s: [s0, s1, s2, s3, sc0, sc1, sc2, sc3, se0, se1, se2, se3],
      moves,
      slotA,
      pairBucket: PAIR_INDEX_OF[slotA]![ev.bestB]!,
      score: ev.score,
      lastFace: lastTurn ? lastTurn.face : -1,
      is3E1P,
    });
  };

  // Stage 1: COMPLETE depth 0..3 probe (all 3,502 nodes — zero discarded!) + zero-allocation
  // depth-4 leaf probe (~4,500 leaves) over revXX3ByEk, rev3E1PBySkip, and rev2E1P (2x2x2 blocks).
  interface S1Node { s: number[]; path: string[]; lastFace: number; sc: number }
  let s1Frontier: S1Node[] = [{ s: [...ce0, ...c0, ...e0], path: [], lastFace: -1, sc: 0 }];
  let s1Probed = 0;

  for (let d = 0; d <= 3; d++) {
    const nextF: S1Node[] = [];
    const atD3 = d === 3;
    for (let fi = 0; fi < s1Frontier.length; fi++) {
      s1Probed++;
      const node = s1Frontier[fi]!;
      const s = node.s;
      const s0 = s[0]!, s1 = s[1]!, s2 = s[2]!, s3 = s[3]!;
      const ek = edgeKey4(s0, s1, s2, s3);
      if (d > 0 && ek === goalKey) continue;

      const pk0 = s[4]! * 54 + s[8]!;
      const pk1 = s[5]! * 54 + s[9]!;
      const pk2 = s[6]! * 54 + s[10]!;
      const pk3 = s[7]! * 54 + s[11]!;
      const pks = [pk0, pk1, pk2, pk3];

      // 1a. Direct XX-Cross hit (length <= 6)
      probeRevXX3(ek, pk0, pk1, pk2, pk3, node.path, undefined, d);

      // 1b. Open-edge 3E1P blocks (length <= 6)
      for (let skip = 0; skip < 4; skip++) {
        const k3 = edgeKey3(skip, s0, s1, s2, s3);
        const sub = rev3E1PBySkip[skip]!.get(k3);
        if (!sub) continue;
        for (let a = 0; a < 4; a++) {
          const tail = sub[a]?.get(pks[a]!);
          if (tail && d + tail.length <= 6) {
            const moves = simplify([...node.path, ...invert(tail)]);
            if (moves.length > 0 && moves.length <= 6) pushBlockSeed(moves, a, 6, true);
          }
        }
      }

      // 1c. Compact 2x2x2 blocks (length <= 5 at d <= 2; seeded with separate quota so they complement 3E1P)
      if (d <= 2) {
        const seArr = [s0, s1, s2, s3];
        for (let a = 0; a < 4; a++) {
          const [ae1, ae2] = slotAdjEdges[a]!;
          const tail = rev2E1P[a]!.get(seArr[ae1]! * 54 + seArr[ae2]!)?.get(pks[a]!);
          if (tail && d + tail.length <= 5) {
            const moves = simplify([...node.path, ...invert(tail)]);
            if (moves.length > 0 && moves.length <= 5) pushBlockSeed(moves, a, 5, false);
          }
        }
      }

      if (atD3) continue;
      for (let ti = 0; ti < turns.length; ti++) {
        const turn = turns[ti]!;
        if (turn.face === node.lastFace) continue;
        if (node.lastFace >= 0 && turn.face === opposite(node.lastFace) && turn.face < node.lastFace) continue;
        const perm = turn.permutation;
        const n0 = perm[s0]!, n1 = perm[s1]!, n2 = perm[s2]!, n3 = perm[s3]!;
        const nc0 = perm[s[4]!]!, nc1 = perm[s[5]!]!, nc2 = perm[s[6]!]!, nc3 = perm[s[7]!]!;
        const ne0 = perm[s[8]!]!, ne1 = perm[s[9]!]!, ne2 = perm[s[10]!]!, ne3 = perm[s[11]!]!;
        let sc = 0;
        if (d === 2) {
          const eSum = crossDists[0]![n0]! + crossDists[1]![n1]! + crossDists[2]![n2]! + crossDists[3]![n3]!;
          const pMin = Math.min(
            pairDists[0]![nc0 * 54 + ne0]!,
            pairDists[1]![nc1 * 54 + ne1]!,
            pairDists[2]![nc2 * 54 + ne2]!,
            pairDists[3]![nc3 * 54 + ne3]!,
          );
          sc = eSum + 1.4 * pMin;
        }
        nextF.push({
          s: [n0, n1, n2, n3, nc0, nc1, nc2, nc3, ne0, ne1, ne2, ne3],
          path: [...node.path, turn.move],
          lastFace: turn.face,
          sc,
        });
      }
    }
    if (!atD3) s1Frontier = nextF;
  }

  // Stage 1d: Zero-allocation depth-4 leaf probe on top 340 depth-3 states -> finds 7-move direct
  // XX-Crosses and 7-move 3E1P blocks without allocating any depth-4 node objects!
  if (s1Frontier.length > 0 && (s1Probed < minNodes || performance.now() < deadline)) {
    const topD3 = s1Frontier.slice().sort((a, b) => a.sc - b.sc).slice(0, 340);
    for (let fi = 0; fi < topD3.length; fi++) {
      if ((fi & 31) === 0 && s1Probed >= minNodes && performance.now() >= deadline) break;
      const node = topD3[fi]!;
      const s = node.s;
      const s0 = s[0]!, s1 = s[1]!, s2 = s[2]!, s3 = s[3]!;
      for (let ti = 0; ti < turns.length; ti++) {
        const turn = turns[ti]!;
        if (turn.face === node.lastFace) continue;
        if (node.lastFace >= 0 && turn.face === opposite(node.lastFace) && turn.face < node.lastFace) continue;
        s1Probed++;
        const perm = turn.permutation;
        const n0 = perm[s0]!, n1 = perm[s1]!, n2 = perm[s2]!, n3 = perm[s3]!;
        const ek = edgeKey4(n0, n1, n2, n3);
        if (ek === goalKey) continue;
        const subXX = revXX3ByEk.get(ek);
        if (subXX) {
          const pk0 = perm[s[4]!]! * 54 + perm[s[8]!]!;
          const pk1 = perm[s[5]!]! * 54 + perm[s[9]!]!;
          const pk2 = perm[s[6]!]! * 54 + perm[s[10]!]!;
          const pk3 = perm[s[7]!]! * 54 + perm[s[11]!]!;
          probeRevXX3(ek, pk0, pk1, pk2, pk3, node.path, turn.move, 4);
        }
        if (blockSeeds.size < 900) {
          for (let skip = 0; skip < 4; skip++) {
            const k3 = edgeKey3(skip, n0, n1, n2, n3);
            const sub = rev3E1PBySkip[skip]!.get(k3);
            if (!sub) continue;
            const pks = [
              perm[s[4]!]! * 54 + perm[s[8]!]!,
              perm[s[5]!]! * 54 + perm[s[9]!]!,
              perm[s[6]!]! * 54 + perm[s[10]!]!,
              perm[s[7]!]! * 54 + perm[s[11]!]!,
            ];
            for (let a = 0; a < 4; a++) {
              const tail = sub[a]?.get(pks[a]!);
              if (tail && 4 + tail.length <= 7) {
                const moves = simplify([...node.path, turn.move, ...invert(tail)]);
                if (moves.length > 0 && moves.length <= 7) pushBlockSeed(moves, a, 7, true);
              }
            }
          }
        }
      }
    }
  }

  // Stage 2: Unified length-ordered D-offset-aware beam across ALL 6 slot pairs!
  // Because revXX3 covers up to 3 reverse moves, EVERY genuine XX-Cross of length <= maxMoves
  // hits revXX3 at prefixLen <= maxMoves - 3 (i.e. <= 9 for maxMoves = 12).
  // Separate quotas guarantee 3E1P blocks are never crowded out by 2x2x2 blocks!
  const maxPrefixLen = maxMoves - 3;
  const seeds3E1P = [...blockSeeds.values()]
    .filter(s => s.is3E1P)
    .sort((a, b) => a.score - b.score || a.moves.length - b.moves.length);
  const seeds2E1P = [...blockSeeds.values()]
    .filter(s => !s.is3E1P)
    .sort((a, b) => a.score - b.score || a.moves.length - b.moves.length);

  const layers: Map<number, BlockSeed>[] = Array.from({ length: maxPrefixLen + 1 }, () => new Map());
  const addSeedToLayer = (seed: BlockSeed) => {
    const len = seed.moves.length;
    if (len > maxPrefixLen) return;
    const ek = edgeKey4(seed.s[0]!, seed.s[1]!, seed.s[2]!, seed.s[3]!);
    const pkA = seed.s[4 + seed.slotA]! * 54 + seed.s[8 + seed.slotA]!;
    const key = (ek * 2916 + pkA) * 24 + seed.slotA * 6 + seed.pairBucket;
    const existing = layers[len]!.get(key);
    if (!existing || seed.score < existing.score) {
      layers[len]!.set(key, seed);
    }
  };

  const seedPairCount = new Int32Array(6);
  let seeded3E = 0;
  for (const seed of seeds3E1P) {
    if (seeded3E >= 120) break;
    if (seedPairCount[seed.pairBucket]! >= 24 && seeded3E >= 60) continue;
    seedPairCount[seed.pairBucket] = (seedPairCount[seed.pairBucket] ?? 0) + 1;
    seeded3E++;
    addSeedToLayer(seed);
  }
  let seeded2E = 0;
  for (const seed of seeds2E1P) {
    if (seeded2E >= 60) break;
    seeded2E++;
    addSeedToLayer(seed);
  }

  let s2Nodes = s1Probed;
  const layerWidth = maxMoves >= 11 ? 210 : 150;
  const maxPerPairBucket = Math.ceil(layerWidth / 4);

  for (let len = 1; len <= maxPrefixLen; len++) {
    const bucketMap = layers[len]!;
    if (!bucketMap.size) continue;
    if (s2Nodes >= minNodes && performance.now() >= deadline) break;
    // Early-exit only once we already have strong, diverse short XX-Crosses across >= 3-4 slot pairs!
    if (foundXX.size >= 14 && foundMasks.size >= 4 && len > bestXXLen) break;
    if (foundXX.size >= 8 && foundMasks.size >= 3 && len > bestXXLen + 1) break;

    const sortedLayer = [...bucketMap.values()].sort((a, b) => a.score - b.score);
    const picked: BlockSeed[] = [];
    const pCounts = new Int32Array(6);
    for (const st of sortedLayer) {
      if (picked.length >= layerWidth) break;
      if (pCounts[st.pairBucket]! >= maxPerPairBucket && sortedLayer.length > layerWidth) continue;
      pCounts[st.pairBucket] = (pCounts[st.pairBucket] ?? 0) + 1;
      picked.push(st);
    }
    if (picked.length < Math.min(layerWidth, sortedLayer.length)) {
      const pickedSet = new Set(picked);
      for (const st of sortedLayer) {
        if (picked.length >= layerWidth) break;
        if (!pickedSet.has(st)) picked.push(st);
      }
    }

    const nextLen = len + 1;
    const isLeafExpansion = nextLen === maxPrefixLen;
    const nextLayer = nextLen <= maxPrefixLen ? layers[nextLen]! : undefined;
    const remAfterNext = maxMoves - nextLen;

    for (let pi = 0; pi < picked.length; pi++) {
      if ((pi & 15) === 0 && s2Nodes >= minNodes && performance.now() >= deadline) break;
      const st = picked[pi]!;
      const s = st.s;
      const s0 = s[0]!, s1 = s[1]!, s2 = s[2]!, s3 = s[3]!;
      const ek = edgeKey4(s0, s1, s2, s3);

      // Probe revXX3 across ALL 6 slot pairs simultaneously!
      probeRevXX3(
        ek,
        s[4]! * 54 + s[8]!,
        s[5]! * 54 + s[9]!,
        s[6]! * 54 + s[10]!,
        s[7]! * 54 + s[11]!,
        st.moves,
        undefined,
        len,
      );

      if (!nextLayer || remAfterNext < 1) continue;
      const slotA = st.slotA;
      for (let ti = 0; ti < turns.length; ti++) {
        const turn = turns[ti]!;
        if (turn.face === st.lastFace) continue;
        if (st.lastFace >= 0 && turn.face === opposite(st.lastFace) && turn.face < st.lastFace) continue;
        s2Nodes++;
        const perm = turn.permutation;
        const n0 = perm[s0]!, n1 = perm[s1]!, n2 = perm[s2]!, n3 = perm[s3]!;
        const nEk = edgeKey4(n0, n1, n2, n3);
        if (nEk === goalKey) {
          // Check direct completion at nextLen without allocating unless >= 2 pairs solved!
          const nc0 = perm[s[4]!]!, nc1 = perm[s[5]!]!, nc2 = perm[s[6]!]!, nc3 = perm[s[7]!]!;
          const ne0 = perm[s[8]!]!, ne1 = perm[s[9]!]!, ne2 = perm[s[10]!]!, ne3 = perm[s[11]!]!;
          const cnt =
            Number(nc0 === cTarget[0] && ne0 === eTarget[0]) +
            Number(nc1 === cTarget[1] && ne1 === eTarget[1]) +
            Number(nc2 === cTarget[2] && ne2 === eTarget[2]) +
            Number(nc3 === cTarget[3] && ne3 === eTarget[3]);
          if (cnt >= 2) recordXXRaw(simplify([...st.moves, turn.move]));
          continue;
        }

        // Zero-allocation probe into revXX3 (at `isLeafExpansion`, skip all node allocation!)
        if (revXX3ByEk.has(nEk)) {
          const nc0 = perm[s[4]!]!, nc1 = perm[s[5]!]!, nc2 = perm[s[6]!]!, nc3 = perm[s[7]!]!;
          const ne0 = perm[s[8]!]!, ne1 = perm[s[9]!]!, ne2 = perm[s[10]!]!, ne3 = perm[s[11]!]!;
          probeRevXX3(
            nEk,
            nc0 * 54 + ne0,
            nc1 * 54 + ne1,
            nc2 * 54 + ne2,
            nc3 * 54 + ne3,
            st.moves,
            turn.move,
            nextLen,
          );
        }
        if (isLeafExpansion) continue;

        const nc0 = perm[s[4]!]!, nc1 = perm[s[5]!]!, nc2 = perm[s[6]!]!, nc3 = perm[s[7]!]!;
        const ne0 = perm[s[8]!]!, ne1 = perm[s[9]!]!, ne2 = perm[s[10]!]!, ne3 = perm[s[11]!]!;
        const ev = evalOffsetBlock(n0, n1, n2, n3, nc0, nc1, nc2, nc3, ne0, ne1, ne2, ne3, slotA, nextLen);
        // Soft D-offset-aware pruning: allows D/D'/D2 Keyhole shifts (`maxKept` stays >= 2 in offset frame!)
        // while trimming deep states that cannot plausibly finish within remaining moves.
        if (ev.maxKept < 2 || ev.minADist > 3) continue;
        if (remAfterNext <= 4 && ev.minADist > 2) continue;

        const pkA = slotA === 0 ? nc0 * 54 + ne0 : slotA === 1 ? nc1 * 54 + ne1 : slotA === 2 ? nc2 * 54 + ne2 : nc3 * 54 + ne3;
        const pBucket = PAIR_INDEX_OF[slotA]![ev.bestB]!;
        const dedupKey = (nEk * 2916 + pkA) * 24 + slotA * 6 + pBucket;
        const prev = nextLayer.get(dedupKey);
        if (!prev || ev.score < prev.score) {
          nextLayer.set(dedupKey, {
            s: [n0, n1, n2, n3, nc0, nc1, nc2, nc3, ne0, ne1, ne2, ne3],
            moves: [...st.moves, turn.move],
            slotA,
            pairBucket: pBucket,
            score: ev.score,
            lastFace: turn.face,
            is3E1P: st.is3E1P,
          });
        }
      }
    }
  }

  // Strictly verify every candidate on a real Cube with anti-concatenation guard:
  // Pass 0 guarantees the strictly shortest XX-Cross(es) are never dropped,
  // Pass 1 picks the best (HTM + remaining 2-pair ease) per distinct solved slot-pair mask (all 6 masks!),
  // Pass 2 fills remaining slots with diverse runner-ups.
  const verified: CrossPlanCandidate[] = [];
  const seenAfter = new Set<string>();
  const maskCount = new Map<number, number>();
  const byShortest = [...foundXX.values()].sort(
    (a, b) => a.moves.length - b.moves.length || a.remDist - b.remDist,
  );
  const sortedCandidates = [...foundXX.values()].sort(
    (a, b) =>
      (a.moves.length + 0.35 * a.remDist) - (b.moves.length + 0.35 * b.remDist) ||
      a.moves.length - b.moves.length ||
      a.remDist - b.remDist,
  );
  const tryPush = (cand: { moves: string[]; remDist: number; mask: number }) => {
    if (verified.length >= maxResults) return false;
    if (!isGenuineSimultaneousXXCross(cube, cand.moves)) return false;
    const afterCube = cube.clone().applyMoves(cand.moves);
    const rec = recognizeF2L(afterCube.state, 0);
    if (!rec.crossSolved || rec.solvedCount < 2) return false;
    const afterKey = afterCube.toString();
    if (seenAfter.has(afterKey)) return false;
    seenAfter.add(afterKey);
    maskCount.set(cand.mask, (maskCount.get(cand.mask) ?? 0) + 1);
    verified.push({ moves: cand.moves, solvedPairs: rec.solvedCount });
    return true;
  };
  // Pass 0: lock in the top 2 strictly shortest XX-Cross candidates (distinct masks when available)
  for (const cand of byShortest) {
    if (verified.length >= Math.min(2, maxResults)) break;
    if (maskCount.has(cand.mask) && verified.length >= 1) continue;
    tryPush(cand);
  }
  // Pass 1: pick the single best (HTM + remaining F2L ease) candidate for every uncovered slot-pair mask
  for (const cand of sortedCandidates) {
    if (verified.length >= maxResults) break;
    if (maskCount.has(cand.mask)) continue;
    tryPush(cand);
  }
  // Pass 2: fill remaining slots with best diverse secondary candidates (at most 3 per mask)
  for (const cand of sortedCandidates) {
    if (verified.length >= maxResults) break;
    if ((maskCount.get(cand.mask) ?? 0) >= 3) continue;
    tryPush(cand);
  }
  return verified;
}
