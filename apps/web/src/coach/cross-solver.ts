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

const MOVE_SUFFIXES = ['', "'", '2'] as const;
const turnPermsU8: readonly Uint8Array[] = turns.map(t => new Uint8Array(t.permutation));
const turnInvIdx: readonly number[] = turns.map((t, idx) => {
  const s = idx % 3;
  return t.face * 3 + (s === 0 ? 1 : s === 1 ? 0 : 2);
});
const turnFaceOf: readonly number[] = turns.map(t => t.face);

const edgeKey4 = (a: number, b: number, c: number, d: number) => ((a * 54 + b) * 54 + c) * 54 + d;

function edgeKey3(skip: number, e0: number, e1: number, e2: number, e3: number): number {
  if (skip === 0) return (e1 * 54 + e2) * 54 + e3;
  if (skip === 1) return (e0 * 54 + e2) * 54 + e3;
  if (skip === 2) return (e0 * 54 + e1) * 54 + e3;
  return (e0 * 54 + e1) * 54 + e2;
}

interface HoldCanonicalMap {
  /** Maps physical sticker index on the user's cube -> canonical z2 sticker index (white on D, green on F). */
  toCanonSticker: Uint8Array;
  /** Maps canonical face index 0..5 (U,R,F,D,L,B) -> physical face index on the user's cube. */
  canonFaceToUser: Uint8Array;
}

interface CanonicalXXTables {
  goalKey: number;
  targetCross: number[];
  cTarget: number[];
  eTarget: number[];
  slotAdjEdges: [number, number][];
  dInvPerms: Uint8Array[];
  pairDists: Uint8Array[];
  crossDists: Uint8Array[];
  /** Flat open-addressing depth 0..4 reverse XX-Cross table (186,554 entries, 35.6% load). */
  revMask: number;
  revKHi: Uint32Array;
  revKLo: Uint32Array;
  revValPath: Uint32Array;
  /** 1.06 MB 1-bit prefilter indexed by edgeKey4: rejects 99.6% of non-matching states in O(1). */
  ekBits: Uint8Array;
  /** 77 KB 1-bit prefilter indexed by (skip, edgeKey3) for O(1) full depth-4 rev3E1P probing. */
  e3Bits: Uint8Array;
  /** Compact depth-3 reverse 3-edges + 1-pair table (packed uint32 paths, zero string allocations). */
  rev3E1P: Map<number, (Map<number, number> | undefined)[]>[];
  /** Compact depth-3 reverse 2x2x2 block table per slot (packed uint32 paths). */
  rev2E1P: Map<number, Map<number, number>>[];
  /** Lookup table indexed by `whiteFace * 6 + greenFace` for all 24 legal cube holds. */
  holds: (HoldCanonicalMap | undefined)[];
}

let canonicalXXTables: CanonicalXXTables | undefined;
const identityPerm54 = Uint8Array.from({ length: 54 }, (_, i) => i);

function buildPairDistTable(cTarget: number, eTarget: number): Uint8Array {
  const dist = new Uint8Array(54 * 54).fill(9);
  dist[cTarget * 54 + eTarget] = 0;
  const queue = [cTarget, eTarget];
  for (let head = 0; head < queue.length; head += 2) {
    const c = queue[head]!;
    const e = queue[head + 1]!;
    const d = dist[c * 54 + e]!;
    for (let ti = 0; ti < 18; ti++) {
      const perm = turnPermsU8[ti]!;
      const nc = perm[c]!;
      const ne = perm[e]!;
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
    for (let ti = 0; ti < 18; ti++) {
      const nxt = turnPermsU8[ti]![cur]!;
      if (dist[nxt] !== 9) continue;
      dist[nxt] = d + 1;
      queue.push(nxt);
    }
  }
  return dist;
}

function buildHoldCanonicalMaps(): (HoldCanonicalMap | undefined)[] {
  const holds = new Array<HoldCanonicalMap | undefined>(36);
  const canonCube = new Cube(3).applyMove('z2');
  const canonCenterColors = [0, 1, 2, 3, 4, 5].map(f => canonCube.state[f * 9 + 4]!);
  const bases = [[], ['x'], ['x2'], ["x'"], ['z'], ["z'"]];
  const yRots = [[], ['y'], ['y2'], ["y'"]];

  for (const b of bases) {
    for (const y of yRots) {
      const rotMoves = [...b, ...y];
      const cColor = canonCube.clone().applyMoves(rotMoves);
      const wf = faceFor(cColor, 0);
      const gf = faceFor(cColor, 2);
      const canonFaceToUser = new Uint8Array(6);
      for (let cf = 0; cf < 6; cf++) {
        canonFaceToUser[cf] = faceFor(cColor, canonCenterColors[cf]!);
      }
      // Track where each canonical sticker index 0..53 moves under rotMoves:
      // cIdx.state[userPos] === canonPos, so toCanonSticker[userPos] = canonPos!
      const cIdx = new Cube(3);
      for (let i = 0; i < 54; i++) cIdx.state[i] = i;
      cIdx.applyMoves(rotMoves);
      const toCanonSticker = new Uint8Array(54);
      for (let u = 0; u < 54; u++) toCanonSticker[u] = cIdx.state[u]!;
      holds[wf * 6 + gf] = { toCanonSticker, canonFaceToUser };
    }
  }
  return holds;
}

function getCanonicalXXTables(): CanonicalXXTables {
  if (canonicalXXTables) return canonicalXXTables;

  // Canonical frame: z2 (white center 0 on D = face 3, green center 2 on F = face 2)
  const base = new Cube(3).applyMove('z2');
  const edgesBase = crossEdges(base, 3);
  const f2lBase = recognizeF2L(base.state, 0);
  const targetCross = edgesBase.map(e => e.to);
  const cTarget = f2lBase.slots.map(s => s.corner.targetStickers[0]!);
  const eTarget = f2lBase.slots.map(s => s.edge.targetStickers[0]!);
  const slotAdjEdges: [number, number][] = f2lBase.slots.map(slot => {
    const adj: number[] = [];
    for (let e = 0; e < 4; e++) {
      if (slot.corner.colors.includes(edgesBase[e]!.colors[1]!)) adj.push(e);
    }
    return [adj[0] ?? 0, adj[1] ?? 1];
  });

  const goalKey = edgeKey4(targetCross[0]!, targetCross[1]!, targetCross[2]!, targetCross[3]!);
  // D-face turns in canonical z2 frame: indices 9='D', 10="D'", 11='D2'
  const pD1 = turnPermsU8[9]!;
  const pD3 = turnPermsU8[10]!;
  const pD2 = turnPermsU8[11]!;
  const dInvPerms = [identityPerm54, pD3, pD2, pD1];

  const pairDists = [0, 1, 2, 3].map(k => buildPairDistTable(cTarget[k]!, eTarget[k]!));
  const crossDists = targetCross.map(t => buildEdgeDistTable(t));

  // Build flat depth 0..4 reverse XX-Cross table + depth 0..3 rev3E1P & rev2E1P in ONE BFS pass!
  const CAP = 1 << 19; // 524,288 slots (~35.6% load for 186,554 entries)
  const MASK = CAP - 1;
  const revKHi = new Uint32Array(CAP);
  const revKLo = new Uint32Array(CAP);
  const revValPath = new Uint32Array(CAP);
  const ekBits = new Uint8Array(((54 * 54 * 54 * 54) + 7) >>> 3);

  const putRev = (ek: number, p: number, pairVal: number, packedPath: number) => {
    const hi = ((ek << 3) | p) + 1;
    let h = (Math.imul(hi ^ (hi >>> 16), 0x45d9f3b) ^ Math.imul(pairVal ^ (pairVal >>> 15), 0x119de1f3)) & MASK;
    while (true) {
      const cur = revKHi[h]!;
      if (cur === 0) {
        revKHi[h] = hi;
        revKLo[h] = pairVal;
        revValPath[h] = packedPath;
        ekBits[ek >>> 3] = (ekBits[ek >>> 3] ?? 0) | (1 << (ek & 7));
        return;
      }
      if (cur === hi && revKLo[h] === pairVal) return;
      h = (h + 1) & MASK;
    }
  };

  const rev3E1P: Map<number, (Map<number, number> | undefined)[]>[] = Array.from({ length: 4 }, () => new Map());
  const rev2E1P: Map<number, Map<number, number>>[] = Array.from({ length: 4 }, () => new Map());
  const E3_STRIDE = ((54 * 54 * 54) + 7) >>> 3; // 19,683 bytes per skip (~77 KB total, L2-resident)
  const e3Bits = new Uint8Array(4 * E3_STRIDE);
  const rec3 = (skip: number, k3: number, a: number, pkA: number, pack: number) => {
    const bitIdx = skip * E3_STRIDE + (k3 >>> 3);
    e3Bits[bitIdx] = (e3Bits[bitIdx] ?? 0) | (1 << (k3 & 7));
    let arr = rev3E1P[skip]!.get(k3);
    if (!arr) {
      arr = [undefined, undefined, undefined, undefined];
      rev3E1P[skip]!.set(k3, arr);
    }
    let m = arr[a];
    if (!m) {
      m = new Map<number, number>();
      arr[a] = m;
    }
    if (!m.has(pkA)) m.set(pkA, pack);
  };
  const rec2 = (a: number, k2: number, pkA: number, pack: number) => {
    let m = rev2E1P[a]!.get(k2);
    if (!m) {
      m = new Map<number, number>();
      rev2E1P[a]!.set(k2, m);
    }
    if (!m.has(pkA)) m.set(pkA, pack);
  };

  // Depth 0 seeds for rev3E1P and rev2E1P
  for (let skip = 0; skip < 4; skip++) {
    const k3 = edgeKey3(skip, targetCross[0]!, targetCross[1]!, targetCross[2]!, targetCross[3]!);
    for (let a = 0; a < 4; a++) rec3(skip, k3, a, cTarget[a]! * 54 + eTarget[a]!, 0);
  }
  for (let a = 0; a < 4; a++) {
    const [ae1, ae2] = slotAdjEdges[a]!;
    rec2(a, targetCross[ae1]! * 54 + targetCross[ae2]!, cTarget[a]! * 54 + eTarget[a]!, 0);
  }

  let fLen = 1;
  let fState = new Uint8Array(3500 * 12);
  let fPath = new Uint32Array(3500);
  let fLast = new Int8Array(3500);
  for (let i = 0; i < 4; i++) {
    fState[i] = targetCross[i]!;
    fState[4 + i] = cTarget[i]!;
    fState[8 + i] = eTarget[i]!;
  }
  fPath[0] = 0;
  fLast[0] = -1;
  let nState = new Uint8Array(3500 * 12);
  let nPath = new Uint32Array(3500);
  let nLast = new Int8Array(3500);

  for (let depth = 1; depth <= 4; depth++) {
    let nLen = 0;
    const shift = 3 + (depth - 1) * 5;
    for (let fi = 0; fi < fLen; fi++) {
      const off = fi * 12;
      const s0 = fState[off]!, s1 = fState[off + 1]!, s2 = fState[off + 2]!, s3 = fState[off + 3]!;
      const c0 = fState[off + 4]!, c1 = fState[off + 5]!, c2 = fState[off + 6]!, c3 = fState[off + 7]!;
      const e0 = fState[off + 8]!, e1 = fState[off + 9]!, e2 = fState[off + 10]!, e3 = fState[off + 11]!;
      const lf = fLast[fi]!;
      const pp = fPath[fi]!;
      for (let ti = 0; ti < 18; ti++) {
        const tf = turnFaceOf[ti]!;
        if (tf === lf) continue;
        if (lf >= 0 && tf === opposite(lf) && tf < lf) continue;
        const perm = turnPermsU8[ti]!;
        const ns0 = perm[s0]!, ns1 = perm[s1]!, ns2 = perm[s2]!, ns3 = perm[s3]!;
        const ek = edgeKey4(ns0, ns1, ns2, ns3);
        const nc0 = perm[c0]!, nc1 = perm[c1]!, nc2 = perm[c2]!, nc3 = perm[c3]!;
        const ne0 = perm[e0]!, ne1 = perm[e1]!, ne2 = perm[e2]!, ne3 = perm[e3]!;
        const np = (pp & ~7) | depth | (ti << shift);
        const pk0 = nc0 * 54 + ne0;
        const pk1 = nc1 * 54 + ne1;
        const pk2 = nc2 * 54 + ne2;
        const pk3 = nc3 * 54 + ne3;

        // Only record reverse XX-Cross tails that keep Cross open until the final forward move.
        if (ek !== goalKey) {
          putRev(ek, 0, pk0 * 2916 + pk1, np);
          putRev(ek, 1, pk0 * 2916 + pk2, np);
          putRev(ek, 2, pk0 * 2916 + pk3, np);
          putRev(ek, 3, pk1 * 2916 + pk2, np);
          putRev(ek, 4, pk1 * 2916 + pk3, np);
          putRev(ek, 5, pk2 * 2916 + pk3, np);
        }

        if (depth <= 3) {
          const pks = [pk0, pk1, pk2, pk3];
          const nes = [ns0, ns1, ns2, ns3];
          for (let skip = 0; skip < 4; skip++) {
            const k3 = edgeKey3(skip, ns0, ns1, ns2, ns3);
            for (let a = 0; a < 4; a++) rec3(skip, k3, a, pks[a]!, np);
          }
          for (let a = 0; a < 4; a++) {
            const [ae1, ae2] = slotAdjEdges[a]!;
            rec2(a, nes[ae1]! * 54 + nes[ae2]!, pks[a]!, np);
          }
          const no = nLen * 12;
          nState[no] = ns0; nState[no + 1] = ns1; nState[no + 2] = ns2; nState[no + 3] = ns3;
          nState[no + 4] = nc0; nState[no + 5] = nc1; nState[no + 6] = nc2; nState[no + 7] = nc3;
          nState[no + 8] = ne0; nState[no + 9] = ne1; nState[no + 10] = ne2; nState[no + 11] = ne3;
          nPath[nLen] = np;
          nLast[nLen] = tf;
          nLen++;
        }
      }
    }
    if (depth < 4) {
      fLen = nLen;
      const ts = fState; fState = nState; nState = ts;
      const tp = fPath; fPath = nPath; nPath = tp;
      const tl = fLast; fLast = nLast; nLast = tl;
    }
  }

  canonicalXXTables = {
    goalKey,
    targetCross,
    cTarget,
    eTarget,
    slotAdjEdges,
    dInvPerms,
    pairDists,
    crossDists,
    revMask: MASK,
    revKHi,
    revKLo,
    revValPath,
    ekBits,
    e3Bits,
    rev3E1P,
    rev2E1P,
    holds: buildHoldCanonicalMaps(),
  };
  return canonicalXXTables;
}

/**
 * Combine and simplify integer move indices (`0..17`) directly into `out` without string/regex parsing.
 * Handles adjacent same-face cancellation/merging (`R + R' -> empty`, `R + R -> R2`) and opposite-face
 * commuting cancellations (`R + L + R' -> L`). Returns simplified length.
 */
function combineSimplifyIdx(
  fwdArr: Uint8Array,
  fwdLen: number,
  extraIdx: number,
  revPack: number,
  out: Uint8Array,
): number {
  let len = 0;
  const pushMove = (m: number) => {
    const f = turnFaceOf[m]!;
    const q = m % 3 === 0 ? 1 : m % 3 === 1 ? 3 : 2;
    // Check merge against last move or penultimate opposite-face commuting move
    if (len > 0) {
      const prev = out[len - 1]!;
      const pf = turnFaceOf[prev]!;
      if (pf === f) {
        const pq = prev % 3 === 0 ? 1 : prev % 3 === 1 ? 3 : 2;
        const sum = (pq + q) & 3;
        if (sum === 0) len--;
        else out[len - 1] = f * 3 + (sum === 1 ? 0 : sum === 3 ? 1 : 2);
        return;
      }
      if (len > 1 && pf === opposite(f)) {
        const prev2 = out[len - 2]!;
        if (turnFaceOf[prev2] === f) {
          const pq = prev2 % 3 === 0 ? 1 : prev2 % 3 === 1 ? 3 : 2;
          const sum = (pq + q) & 3;
          if (sum === 0) {
            out[len - 2] = prev;
            len--;
          } else {
            out[len - 2] = f * 3 + (sum === 1 ? 0 : sum === 3 ? 1 : 2);
          }
          return;
        }
      }
    }
    out[len++] = m;
  };

  for (let i = 0; i < fwdLen; i++) pushMove(fwdArr[i]!);
  if (extraIdx >= 0) pushMove(extraIdx);
  const revLen = revPack & 7;
  for (let i = revLen - 1; i >= 0; i--) {
    const ti = (revPack >>> (3 + i * 5)) & 31;
    pushMove(turnInvIdx[ti]!);
  }
  return len;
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
 * Color-anchored 24-hold-invariant hybrid XX-Cross solver (only used by `xxcross-1lll` profile):
 * - Canonicalizes any cube hold onto the single D-cross / F-green coordinate frame so all 24 holds
 *   achieve identical XX-Cross discovery and share one compact cached table set (~45 ms once).
 * - Stage 1 performs a depth 0..3 scan (up to 3,502 nodes) against depth-4 flat `revXX4`
 *   (186,554 entries + 1.06 MB bitset), `rev3E1P`, and `rev2E1P` (up to 6-move 2x2x2 blocks),
 *   plus a zero-allocation depth-4 leaf probe meeting `revXX4` (4+4 depth search),
 *   and when `maxMoves >= 7` (`maxPrefixLen >= 3`) seeds free-blockbuilding depth-3 beam states
 *   across all 4 D-offsets and probes depth-4 `rev3E1P` (7-move open-edge blocks when `maxPrefixLen >= 7`).
 * - Stage 2 runs a unified length-ordered D-offset-aware multi-pair beam up to `maxMoves - 4` (8),
 *   with exact admissible lower-bound pruning, adaptive difficulty width, and a deterministic
 *   `minNodes` floor so slower CPUs retain high coverage.
 */
export function findXXCrossPlans(
  cube: Cube,
  options: { maxMoves?: number; budgetMs?: number; maxResults?: number; minNodes?: number } = {},
): CrossPlanCandidate[] {
  const maxMoves = Math.min(12, Math.max(6, options.maxMoves ?? 12));
  const budgetMs = options.budgetMs ?? 36;
  const maxResults = options.maxResults ?? 10;
  const minNodes = options.minNodes ?? 26000;
  const crossFace = faceFor(cube, 0);
  if (crossSolved(cube.state, crossFace)) return [];

  const tables = getCanonicalXXTables();
  const greenFace = faceFor(cube, 2);
  const hold = tables.holds[crossFace * 6 + greenFace];
  if (!hold) return [];

  const { toCanonSticker, canonFaceToUser } = hold;
  const {
    goalKey,
    cTarget,
    eTarget,
    slotAdjEdges,
    dInvPerms,
    pairDists,
    crossDists,
    revMask,
    revKHi,
    revKLo,
    revValPath,
    ekBits,
    e3Bits,
    rev3E1P,
    rev2E1P,
  } = tables;
  const E3_STRIDE = ((54 * 54 * 54) + 7) >>> 3;

  const deadline = performance.now() + budgetMs;

  // Map user's 12 tracked stickers (4 Cross edges + 4 F2L corners + 4 F2L edges) into canonical z2 order!
  // Canonical z2 crossEdges & f2l slots are ordered by colors so we match by canonical target sticker.
  const userEdges = crossEdges(cube, crossFace);
  const f2l0 = recognizeF2L(cube.state, 0);
  const ce0 = [0, 0, 0, 0];
  for (const ue of userEdges) {
    const canonTo = toCanonSticker[ue.to]!;
    const idx = tables.targetCross.indexOf(canonTo);
    if (idx < 0) return [];
    ce0[idx] = toCanonSticker[ue.from]!;
  }
  const c0 = [0, 0, 0, 0];
  const e0 = [0, 0, 0, 0];
  for (const slot of f2l0.slots) {
    let idx = -1;
    let cPos = -1;
    for (let j = 0; j < slot.corner.targetStickers.length; j++) {
      const found = cTarget.indexOf(toCanonSticker[slot.corner.targetStickers[j]!]!);
      if (found >= 0) {
        idx = found;
        cPos = j;
        break;
      }
    }
    if (idx < 0 || cPos < 0) return [];
    let ePos = -1;
    for (let j = 0; j < slot.edge.targetStickers.length; j++) {
      if (toCanonSticker[slot.edge.targetStickers[j]!] === eTarget[idx]) {
        ePos = j;
        break;
      }
    }
    if (ePos < 0) return [];
    c0[idx] = toCanonSticker[slot.corner.stickers[cPos]!]!;
    e0[idx] = toCanonSticker[slot.edge.stickers[ePos]!]!;
  }

  const getRev = (ek: number, p: number, pairVal: number): number => {
    const hi = ((ek << 3) | p) + 1;
    let h = (Math.imul(hi ^ (hi >>> 16), 0x45d9f3b) ^ Math.imul(pairVal ^ (pairVal >>> 15), 0x119de1f3)) & revMask;
    while (true) {
      const cur = revKHi[h]!;
      if (cur === 0) return -1;
      if (cur === hi && revKLo[h] === pairVal) return revValPath[h]!;
      h = (h + 1) & revMask;
    }
  };

  const foundXX = new Map<string, { idxMoves: Uint8Array; remDist: number; mask: number }>();
  const foundMasks = new Set<number>();
  let bestXXLen = maxMoves + 1;
  const simpBuf = new Uint8Array(24);
  const tmpFwd = new Uint8Array(12);

  const recordXXIdx = (arr: Uint8Array, len: number) => {
    if (len < 1 || len > maxMoves) return;
    let s0 = ce0[0]!, s1 = ce0[1]!, s2 = ce0[2]!, s3 = ce0[3]!;
    let sc0 = c0[0]!, sc1 = c0[1]!, sc2 = c0[2]!, sc3 = c0[3]!;
    let se0 = e0[0]!, se1 = e0[1]!, se2 = e0[2]!, se3 = e0[3]!;
    for (let i = 0; i < len; i++) {
      const perm = turnPermsU8[arr[i]!]!;
      s0 = perm[s0]!; s1 = perm[s1]!; s2 = perm[s2]!; s3 = perm[s3]!;
      sc0 = perm[sc0]!; sc1 = perm[sc1]!; sc2 = perm[sc2]!; sc3 = perm[sc3]!;
      se0 = perm[se0]!; se1 = perm[se1]!; se2 = perm[se2]!; se3 = perm[se3]!;
      if (i < len - 1 && edgeKey4(s0, s1, s2, s3) === goalKey) return;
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
    let k = '';
    for (let i = 0; i < len; i++) k += String.fromCharCode(65 + arr[i]!);
    if (foundXX.has(k)) return;
    foundXX.set(k, { idxMoves: arr.slice(0, len), remDist, mask });
    foundMasks.add(mask);
    if (len < bestXXLen) bestXXLen = len;
  };

  const probeRev4 = (
    ek: number,
    pk0: number,
    pk1: number,
    pk2: number,
    pk3: number,
    fwdArr: Uint8Array,
    fwdLen: number,
    extraIdx: number,
  ) => {
    const pLen = fwdLen + (extraIdx >= 0 ? 1 : 0);
    let r: number;
    if ((r = getRev(ek, 0, pk0 * 2916 + pk1)) !== -1 && pLen + (r & 7) <= maxMoves) {
      recordXXIdx(simpBuf, combineSimplifyIdx(fwdArr, fwdLen, extraIdx, r, simpBuf));
    }
    if ((r = getRev(ek, 1, pk0 * 2916 + pk2)) !== -1 && pLen + (r & 7) <= maxMoves) {
      recordXXIdx(simpBuf, combineSimplifyIdx(fwdArr, fwdLen, extraIdx, r, simpBuf));
    }
    if ((r = getRev(ek, 2, pk0 * 2916 + pk3)) !== -1 && pLen + (r & 7) <= maxMoves) {
      recordXXIdx(simpBuf, combineSimplifyIdx(fwdArr, fwdLen, extraIdx, r, simpBuf));
    }
    if ((r = getRev(ek, 3, pk1 * 2916 + pk2)) !== -1 && pLen + (r & 7) <= maxMoves) {
      recordXXIdx(simpBuf, combineSimplifyIdx(fwdArr, fwdLen, extraIdx, r, simpBuf));
    }
    if ((r = getRev(ek, 4, pk1 * 2916 + pk3)) !== -1 && pLen + (r & 7) <= maxMoves) {
      recordXXIdx(simpBuf, combineSimplifyIdx(fwdArr, fwdLen, extraIdx, r, simpBuf));
    }
    if ((r = getRev(ek, 5, pk2 * 2916 + pk3)) !== -1 && pLen + (r & 7) <= maxMoves) {
      recordXXIdx(simpBuf, combineSimplifyIdx(fwdArr, fwdLen, extraIdx, r, simpBuf));
    }
  };

  // Zero-allocation D-offset-aware multi-pair heuristic + exact k=0 admissible lower bound!
  let evScore = 0;
  let evBucket = 0;
  let evLB = 0;
  const evalState = (
    n0: number, n1: number, n2: number, n3: number,
    sc0: number, sc1: number, sc2: number, sc3: number,
    se0: number, se1: number, se2: number, se3: number,
    curLen: number,
  ) => {
    let bestSc = 999;
    let bestBk = 0;
    let lb0 = 99;
    for (let k = 0; k < 4; k++) {
      const dInv = dInvPerms[k]!;
      const e0d = crossDists[0]![dInv[n0]!]!;
      const e1d = crossDists[1]![dInv[n1]!]!;
      const e2d = crossDists[2]![dInv[n2]!]!;
      const e3d = crossDists[3]![dInv[n3]!]!;
      const eSum = e0d + e1d + e2d + e3d;
      const p0 = pairDists[0]![dInv[sc0]! * 54 + dInv[se0]!]!;
      const p1 = pairDists[1]![dInv[sc1]! * 54 + dInv[se1]!]!;
      const p2 = pairDists[2]![dInv[sc2]! * 54 + dInv[se2]!]!;
      const p3 = pairDists[3]![dInv[sc3]! * 54 + dInv[se3]!]!;
      let b1 = p0;
      let i1 = 0;
      let b2 = 9;
      let i2 = 1;
      let b3 = 9;
      if (p1 < b1) { b3 = b2; b2 = b1; i2 = i1; b1 = p1; i1 = 1; } else { b2 = p1; i2 = 1; }
      if (p2 < b1) { b3 = b2; b2 = b1; i2 = i1; b1 = p2; i1 = 2; }
      else if (p2 < b2) { b3 = b2; b2 = p2; i2 = 2; } else { b3 = p2; }
      if (p3 < b1) { b3 = b2; b2 = b1; i2 = i1; b1 = p3; i1 = 3; }
      else if (p3 < b2) { b3 = b2; b2 = p3; i2 = 3; }
      else if (p3 < b3) { b3 = p3; }

      if (k === 0) {
        let maxE = e0d > e1d ? e0d : e1d;
        if (e2d > maxE) maxE = e2d;
        if (e3d > maxE) maxE = e3d;
        lb0 = maxE > b2 ? maxE : b2;
      }
      const sc = curLen + (k === 0 ? 0 : b1 === 0 ? 0.35 : 0.65) + 0.85 * eSum + 1.15 * b1 + 1.25 * b2 + 0.12 * b3;
      if (sc < bestSc) {
        bestSc = sc;
        bestBk = PAIR_INDEX_OF[i1]![i2]!;
      }
    }
    evScore = bestSc;
    evBucket = bestBk;
    evLB = lb0;
  };

  interface BeamNode {
    s0: number; s1: number; s2: number; s3: number;
    sc0: number; sc1: number; sc2: number; sc3: number;
    se0: number; se1: number; se2: number; se3: number;
    /** Move indices 0..5 packed 5 bits each (30 bits). */
    pLo: number;
    /** Move indices 6..8 packed 5 bits each (15 bits). */
    pHi: number;
    lf: number;
    sc: number;
    bk: number;
  }

  const maxPrefixLen = maxMoves - 4; // 8 for maxMoves = 12 (meets depth-4 revXX4!)
  const layers: Map<number, BeamNode>[] = Array.from({ length: maxPrefixLen + 1 }, () => new Map());

  const packMoveLo = (arr: Uint8Array, len: number): number => {
    let lo = 0;
    const lim = len < 6 ? len : 6;
    for (let i = 0; i < lim; i++) lo |= arr[i]! << (i * 5);
    return lo;
  };
  const packMoveHi = (arr: Uint8Array, len: number): number => {
    let hi = 0;
    for (let i = 6; i < len; i++) hi |= arr[i]! << ((i - 6) * 5);
    return hi;
  };
  const unpackBeamPath = (pLo: number, pHi: number, len: number, out: Uint8Array) => {
    const lim = len < 6 ? len : 6;
    for (let i = 0; i < lim; i++) out[i] = (pLo >>> (i * 5)) & 31;
    for (let i = 6; i < len; i++) out[i] = (pHi >>> ((i - 6) * 5)) & 31;
  };

  // Exact collision-free 49-bit integer key covering all 4 Cross edges + BOTH target slots (pkA, pkB) + pair bucket:
  // 54^4 * 2916 * 2916 * 6 = 4.34e14 << Number.MAX_SAFE_INTEGER (9.007e15).
  const beamStateKey = (
    ek: number,
    pk0: number,
    pk1: number,
    pk2: number,
    pk3: number,
    bk: number,
  ): number => {
    const pair = SLOT_PAIRS[bk]!;
    const a = pair[0]!;
    const b = pair[1]!;
    const pkA = a === 0 ? pk0 : a === 1 ? pk1 : a === 2 ? pk2 : pk3;
    const pkB = b === 0 ? pk0 : b === 1 ? pk1 : b === 2 ? pk2 : pk3;
    return ((ek * 2916 + pkA) * 2916 + pkB) * 6 + bk;
  };

  const pushSeedIdx = (arr: Uint8Array, len: number, maxLen: number) => {
    if (len < 1 || len > Math.min(maxLen, maxPrefixLen)) return;
    let s0 = ce0[0]!, s1 = ce0[1]!, s2 = ce0[2]!, s3 = ce0[3]!;
    let sc0 = c0[0]!, sc1 = c0[1]!, sc2 = c0[2]!, sc3 = c0[3]!;
    let se0 = e0[0]!, se1 = e0[1]!, se2 = e0[2]!, se3 = e0[3]!;
    for (let i = 0; i < len; i++) {
      const perm = turnPermsU8[arr[i]!]!;
      s0 = perm[s0]!; s1 = perm[s1]!; s2 = perm[s2]!; s3 = perm[s3]!;
      sc0 = perm[sc0]!; sc1 = perm[sc1]!; sc2 = perm[sc2]!; sc3 = perm[sc3]!;
      se0 = perm[se0]!; se1 = perm[se1]!; se2 = perm[se2]!; se3 = perm[se3]!;
      if (edgeKey4(s0, s1, s2, s3) === goalKey) {
        if (i === len - 1) recordXXIdx(arr, len);
        return;
      }
    }
    const ek = edgeKey4(s0, s1, s2, s3);
    const pk0 = sc0 * 54 + se0;
    const pk1 = sc1 * 54 + se1;
    const pk2 = sc2 * 54 + se2;
    const pk3 = sc3 * 54 + se3;
    if ((ekBits[ek >>> 3]! & (1 << (ek & 7))) !== 0) {
      probeRev4(ek, pk0, pk1, pk2, pk3, arr, len, -1);
    }
    evalState(s0, s1, s2, s3, sc0, sc1, sc2, sc3, se0, se1, se2, se3, len);
    if (evLB > maxMoves - len) return;
    const dKey = beamStateKey(ek, pk0, pk1, pk2, pk3, evBucket);
    const layer = layers[len]!;
    const prev = layer.get(dKey);
    if (!prev || evScore < prev.sc) {
      layer.set(dKey, {
        s0, s1, s2, s3, sc0, sc1, sc2, sc3, se0, se1, se2, se3,
        pLo: packMoveLo(arr, len),
        pHi: packMoveHi(arr, len),
        lf: turnFaceOf[arr[len - 1]!]!,
        sc: evScore,
        bk: evBucket,
      });
    }
  };

  // Stage 1: Complete depth 0..3 scan (all 3,502 states) over revXX4, rev3E1P, and rev2E1P (up to 6 moves!)
  const s1S = [new Uint8Array(12), new Uint8Array(18 * 12), new Uint8Array(243 * 12), new Uint8Array(3240 * 12)];
  const s1P = [new Uint8Array(1), new Uint8Array(18), new Uint8Array(243 * 2), new Uint8Array(3240 * 3)];
  const s1L = [new Int8Array(1), new Int8Array(18), new Int8Array(243), new Int8Array(3240)];
  const s1N = [1, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    s1S[0]![i] = ce0[i]!;
    s1S[0]![4 + i] = c0[i]!;
    s1S[0]![8 + i] = e0[i]!;
  }
  s1L[0]![0] = -1;

  let nodes = 0;
  for (let d = 0; d <= 3; d++) {
    const curS = s1S[d]!;
    const curP = s1P[d]!;
    const curL = s1L[d]!;
    const curN = s1N[d]!;
    const nxtS = d < 3 ? s1S[d + 1]! : undefined;
    const nxtP = d < 3 ? s1P[d + 1]! : undefined;
    const nxtL = d < 3 ? s1L[d + 1]! : undefined;
    let nLen = 0;

    for (let i = 0; i < curN; i++) {
      nodes++;
      const off = i * 12;
      const s0 = curS[off]!, s1 = curS[off + 1]!, s2 = curS[off + 2]!, s3 = curS[off + 3]!;
      const sc0 = curS[off + 4]!, sc1 = curS[off + 5]!, sc2 = curS[off + 6]!, sc3 = curS[off + 7]!;
      const se0 = curS[off + 8]!, se1 = curS[off + 9]!, se2 = curS[off + 10]!, se3 = curS[off + 11]!;
      const ek = edgeKey4(s0, s1, s2, s3);
      if (d > 0 && ek === goalKey) continue;
      const lf = curL[i]!;
      const pOff = i * d;
      for (let k = 0; k < d; k++) tmpFwd[k] = curP[pOff + k]!;

      const pk0 = sc0 * 54 + se0;
      const pk1 = sc1 * 54 + se1;
      const pk2 = sc2 * 54 + se2;
      const pk3 = sc3 * 54 + se3;
      if ((ekBits[ek >>> 3]! & (1 << (ek & 7))) !== 0) {
        probeRev4(ek, pk0, pk1, pk2, pk3, tmpFwd, d, -1);
      }

      const pks = [pk0, pk1, pk2, pk3];
      for (let skip = 0; skip < 4; skip++) {
        const sub = rev3E1P[skip]!.get(edgeKey3(skip, s0, s1, s2, s3));
        if (!sub) continue;
        for (let a = 0; a < 4; a++) {
          const pack = sub[a]?.get(pks[a]!);
          if (pack !== undefined && d + (pack & 7) <= 6) {
            const sLen = combineSimplifyIdx(tmpFwd, d, -1, pack, simpBuf);
            if (sLen > 0 && sLen <= 6) pushSeedIdx(simpBuf, sLen, 6);
          }
        }
      }

      const seArr = [s0, s1, s2, s3];
      for (let a = 0; a < 4; a++) {
        const [ae1, ae2] = slotAdjEdges[a]!;
        const pack = rev2E1P[a]!.get(seArr[ae1]! * 54 + seArr[ae2]!)?.get(pks[a]!);
        if (pack !== undefined && d + (pack & 7) <= 6) {
          const sLen = combineSimplifyIdx(tmpFwd, d, -1, pack, simpBuf);
          if (sLen > 0 && sLen <= 6) pushSeedIdx(simpBuf, sLen, 6);
        }
      }

      if (nxtS && nxtP && nxtL) {
        for (let ti = 0; ti < 18; ti++) {
          const tf = turnFaceOf[ti]!;
          if (tf === lf) continue;
          if (lf >= 0 && tf === opposite(lf) && tf < lf) continue;
          const perm = turnPermsU8[ti]!;
          const no = nLen * 12;
          nxtS[no] = perm[s0]!; nxtS[no + 1] = perm[s1]!; nxtS[no + 2] = perm[s2]!; nxtS[no + 3] = perm[s3]!;
          nxtS[no + 4] = perm[sc0]!; nxtS[no + 5] = perm[sc1]!; nxtS[no + 6] = perm[sc2]!; nxtS[no + 7] = perm[sc3]!;
          nxtS[no + 8] = perm[se0]!; nxtS[no + 9] = perm[se1]!; nxtS[no + 10] = perm[se2]!; nxtS[no + 11] = perm[se3]!;
          const npOff = nLen * (d + 1);
          for (let k = 0; k < d; k++) nxtP[npOff + k] = tmpFwd[k]!;
          nxtP[npOff + d] = ti;
          nxtL[nLen] = tf;
          nLen++;
        }
      }
    }
    if (d < 3) s1N[d + 1] = nLen;
  }

  // Stage 1b: Full depth-4 leaf probe against depth-4 `revXX4` (4+4 depth search) AND O(1) L2-bitset
  // full depth-4 `rev3E1P` probing (recovers ALL 7-move 3E1P open-edge blocks when `maxPrefixLen >= 7`),
  // plus depth-3 free-blockbuilding beam seeding across all 4 D-offsets (only when `maxPrefixLen >= 3`).
  {
    const d3S = s1S[3]!;
    const d3P = s1P[3]!;
    const d3L = s1L[3]!;
    const d3N = s1N[3]!;
    const canSeedLayer3 = maxPrefixLen >= 3;
    const probeDepth4_3E1P = maxPrefixLen >= 7;
    const d3Scored: { i: number; sc: number; bk: number }[] = [];

    for (let i = 0; i < d3N; i++) {
      const off = i * 12;
      const s0 = d3S[off]!, s1 = d3S[off + 1]!, s2 = d3S[off + 2]!, s3 = d3S[off + 3]!;
      const sc0 = d3S[off + 4]!, sc1 = d3S[off + 5]!, sc2 = d3S[off + 6]!, sc3 = d3S[off + 7]!;
      const se0 = d3S[off + 8]!, se1 = d3S[off + 9]!, se2 = d3S[off + 10]!, se3 = d3S[off + 11]!;
      const lf = d3L[i]!;
      const pOff = i * 3;
      tmpFwd[0] = d3P[pOff]!;
      tmpFwd[1] = d3P[pOff + 1]!;
      tmpFwd[2] = d3P[pOff + 2]!;

      if (canSeedLayer3) {
        evalState(s0, s1, s2, s3, sc0, sc1, sc2, sc3, se0, se1, se2, se3, 3);
        if (evLB <= maxMoves - 3) {
          d3Scored.push({ i, sc: evScore, bk: evBucket });
        }
      }

      for (let ti = 0; ti < 18; ti++) {
        const tf = turnFaceOf[ti]!;
        if (tf === lf) continue;
        if (lf >= 0 && tf === opposite(lf) && tf < lf) continue;
        const perm = turnPermsU8[ti]!;
        const ns0 = perm[s0]!, ns1 = perm[s1]!, ns2 = perm[s2]!, ns3 = perm[s3]!;
        const ek = edgeKey4(ns0, ns1, ns2, ns3);
        const hitXX = (ekBits[ek >>> 3]! & (1 << (ek & 7))) !== 0;

        if (hitXX) {
          const nc0 = perm[sc0]!, nc1 = perm[sc1]!, nc2 = perm[sc2]!, nc3 = perm[sc3]!;
          const ne0 = perm[se0]!, ne1 = perm[se1]!, ne2 = perm[se2]!, ne3 = perm[se3]!;
          probeRev4(ek, nc0 * 54 + ne0, nc1 * 54 + ne1, nc2 * 54 + ne2, nc3 * 54 + ne3, tmpFwd, 3, ti);
        }

        if (probeDepth4_3E1P && ek !== goalKey) {
          // O(1) L2-resident 77 KB bitset check rejects ~98% of depth-4 leaves without any Map lookup!
          const k3_0 = (ns1 * 54 + ns2) * 54 + ns3;
          const k3_1 = (ns0 * 54 + ns2) * 54 + ns3;
          const k3_2 = (ns0 * 54 + ns1) * 54 + ns3;
          const k3_3 = (ns0 * 54 + ns1) * 54 + ns2;
          const h0 = (e3Bits[k3_0 >>> 3]! & (1 << (k3_0 & 7))) !== 0;
          const h1 = (e3Bits[E3_STRIDE + (k3_1 >>> 3)]! & (1 << (k3_1 & 7))) !== 0;
          const h2 = (e3Bits[2 * E3_STRIDE + (k3_2 >>> 3)]! & (1 << (k3_2 & 7))) !== 0;
          const h3 = (e3Bits[3 * E3_STRIDE + (k3_3 >>> 3)]! & (1 << (k3_3 & 7))) !== 0;
          if (h0 || h1 || h2 || h3) {
            const pk0 = perm[sc0]! * 54 + perm[se0]!;
            const pk1 = perm[sc1]! * 54 + perm[se1]!;
            const pk2 = perm[sc2]! * 54 + perm[se2]!;
            const pk3 = perm[sc3]! * 54 + perm[se3]!;
            const checkSkip = (skip: number, k3: number) => {
              const sub = rev3E1P[skip]!.get(k3);
              if (!sub) return;
              let pack: number | undefined;
              if ((pack = sub[0]?.get(pk0)) !== undefined && 4 + (pack & 7) <= 7) {
                const sLen = combineSimplifyIdx(tmpFwd, 3, ti, pack, simpBuf);
                if (sLen > 0 && sLen <= 7) pushSeedIdx(simpBuf, sLen, 7);
              }
              if ((pack = sub[1]?.get(pk1)) !== undefined && 4 + (pack & 7) <= 7) {
                const sLen = combineSimplifyIdx(tmpFwd, 3, ti, pack, simpBuf);
                if (sLen > 0 && sLen <= 7) pushSeedIdx(simpBuf, sLen, 7);
              }
              if ((pack = sub[2]?.get(pk2)) !== undefined && 4 + (pack & 7) <= 7) {
                const sLen = combineSimplifyIdx(tmpFwd, 3, ti, pack, simpBuf);
                if (sLen > 0 && sLen <= 7) pushSeedIdx(simpBuf, sLen, 7);
              }
              if ((pack = sub[3]?.get(pk3)) !== undefined && 4 + (pack & 7) <= 7) {
                const sLen = combineSimplifyIdx(tmpFwd, 3, ti, pack, simpBuf);
                if (sLen > 0 && sLen <= 7) pushSeedIdx(simpBuf, sLen, 7);
              }
            };
            if (h0) checkSkip(0, k3_0);
            if (h1) checkSkip(1, k3_1);
            if (h2) checkSkip(2, k3_2);
            if (h3) checkSkip(3, k3_3);
          }
        }
      }
    }

    if (canSeedLayer3) {
      const layer3 = layers[3]!;
      d3Scored.sort((a, b) => a.sc - b.sc);
      const bCnt = new Int32Array(6);
      let seededCount = 0;
      const d3Cap = maxMoves >= 11 ? 210 : 120;
      const d3PerBucket = Math.ceil(d3Cap / 6);

      for (let k = 0; k < d3Scored.length; k++) {
        const item = d3Scored[k]!;
        if (bCnt[item.bk]! >= d3PerBucket) continue;
        bCnt[item.bk] = (bCnt[item.bk] ?? 0) + 1;
        seededCount++;
        const off = item.i * 12;
        const s0 = d3S[off]!, s1 = d3S[off + 1]!, s2 = d3S[off + 2]!, s3 = d3S[off + 3]!;
        const sc0 = d3S[off + 4]!, sc1 = d3S[off + 5]!, sc2 = d3S[off + 6]!, sc3 = d3S[off + 7]!;
        const se0 = d3S[off + 8]!, se1 = d3S[off + 9]!, se2 = d3S[off + 10]!, se3 = d3S[off + 11]!;
        const ek = edgeKey4(s0, s1, s2, s3);
        const dKey = beamStateKey(ek, sc0 * 54 + se0, sc1 * 54 + se1, sc2 * 54 + se2, sc3 * 54 + se3, item.bk);
        const prev = layer3.get(dKey);
        if (!prev || item.sc < prev.sc) {
          const pOff = item.i * 3;
          const pLo = d3P[pOff]! | (d3P[pOff + 1]! << 5) | (d3P[pOff + 2]! << 10);
          layer3.set(dKey, {
            s0, s1, s2, s3, sc0, sc1, sc2, sc3, se0, se1, se2, se3,
            pLo,
            pHi: 0,
            lf: d3L[item.i]!,
            sc: item.sc,
            bk: item.bk,
          });
        }
        if (seededCount >= d3Cap) break;
      }
    }
  }

  // Stage 2: Unified length-ordered D-offset-aware multi-pair beam across len = 1..maxPrefixLen (8)
  // meeting flat depth-4 revXX4 (8 + 4 = 12 moves), plus conditional deep rescue ONLY when 0 XX-Crosses found.
  const expandBeam = (wEmpty: number, wFound: number, passDeadline: number, passMinNodes: number, skipSet?: Set<BeamNode>) => {
    for (let len = 1; len <= maxPrefixLen; len++) {
      const layer = layers[len]!;
      if (!layer.size) continue;
      if (nodes >= passMinNodes && performance.now() >= passDeadline) break;
      if (foundXX.size >= 16 && foundMasks.size >= 4 && len + 1 > bestXXLen) break;
      if (foundXX.size >= 10 && foundMasks.size >= 3 && len + 2 > bestXXLen) break;

      const nextLen = len + 1;
      const isLeaf = nextLen === maxPrefixLen;
      const nextLayer = nextLen <= maxPrefixLen ? layers[nextLen]! : undefined;
      const remAfterNext = maxMoves - nextLen;
      if (!nextLayer) continue;

      const sorted = [...layer.values()].sort((a, b) => a.sc - b.sc);
      // Leaf layer (`nextLen === maxPrefixLen`) skips evalState & nextLayer writes (~10x faster per node),
      // so we can scan wider for free to recover deep 12-move XX-Crosses (e.g. 7-move 3E1P + 1 + 4 revXX4).
      const layerWidth = maxMoves >= 11
        ? (isLeaf ? (foundXX.size === 0 ? 440 : 380) : (foundXX.size === 0 ? wEmpty : wFound))
        : (isLeaf ? 220 : 140);
      const maxPerBucket = Math.ceil(layerWidth / 4);
      const picked: BeamNode[] = [];
      const pCnt = new Int32Array(6);
      for (const st of sorted) {
        if (picked.length >= layerWidth) break;
        if (skipSet && skipSet.has(st)) continue;
        if (pCnt[st.bk]! >= maxPerBucket && sorted.length > layerWidth) continue;
        pCnt[st.bk] = (pCnt[st.bk] ?? 0) + 1;
        picked.push(st);
      }
      if (picked.length < Math.min(layerWidth, sorted.length)) {
        const pickedSet = new Set(picked);
        for (const st of sorted) {
          if (picked.length >= layerWidth) break;
          if (skipSet && skipSet.has(st)) continue;
          if (!pickedSet.has(st)) picked.push(st);
        }
      }

      for (let pi = 0; pi < picked.length; pi++) {
        if ((pi & 15) === 0 && nodes >= passMinNodes && performance.now() >= passDeadline) break;
        const st = picked[pi]!;
        if (skipSet) skipSet.add(st);
        const { s0, s1, s2, s3, sc0, sc1, sc2, sc3, se0, se1, se2, se3, pLo, pHi, lf } = st;
        unpackBeamPath(pLo, pHi, len, tmpFwd);

        for (let ti = 0; ti < 18; ti++) {
          const tf = turnFaceOf[ti]!;
          if (tf === lf) continue;
          if (lf >= 0 && tf === opposite(lf) && tf < lf) continue;
          nodes++;
          const perm = turnPermsU8[ti]!;
          const ns0 = perm[s0]!, ns1 = perm[s1]!, ns2 = perm[s2]!, ns3 = perm[s3]!;
          const ek = edgeKey4(ns0, ns1, ns2, ns3);
          if (ek === goalKey) {
            const nc0 = perm[sc0]!, nc1 = perm[sc1]!, nc2 = perm[sc2]!, nc3 = perm[sc3]!;
            const ne0 = perm[se0]!, ne1 = perm[se1]!, ne2 = perm[se2]!, ne3 = perm[se3]!;
            const cnt =
              Number(nc0 === cTarget[0] && ne0 === eTarget[0]) +
              Number(nc1 === cTarget[1] && ne1 === eTarget[1]) +
              Number(nc2 === cTarget[2] && ne2 === eTarget[2]) +
              Number(nc3 === cTarget[3] && ne3 === eTarget[3]);
            if (cnt >= 2) recordXXIdx(simpBuf, combineSimplifyIdx(tmpFwd, len, ti, 0, simpBuf));
            continue;
          }

          if ((ekBits[ek >>> 3]! & (1 << (ek & 7))) !== 0) {
            const nc0 = perm[sc0]!, nc1 = perm[sc1]!, nc2 = perm[sc2]!, nc3 = perm[sc3]!;
            const ne0 = perm[se0]!, ne1 = perm[se1]!, ne2 = perm[se2]!, ne3 = perm[se3]!;
            probeRev4(ek, nc0 * 54 + ne0, nc1 * 54 + ne1, nc2 * 54 + ne2, nc3 * 54 + ne3, tmpFwd, len, ti);
          }
          if (isLeaf) continue;

          const nc0 = perm[sc0]!, nc1 = perm[sc1]!, nc2 = perm[sc2]!, nc3 = perm[sc3]!;
          const ne0 = perm[se0]!, ne1 = perm[se1]!, ne2 = perm[se2]!, ne3 = perm[se3]!;
          evalState(ns0, ns1, ns2, ns3, nc0, nc1, nc2, nc3, ne0, ne1, ne2, ne3, nextLen);
          if (evLB > remAfterNext) continue;

          const dKey = beamStateKey(ek, nc0 * 54 + ne0, nc1 * 54 + ne1, nc2 * 54 + ne2, nc3 * 54 + ne3, evBucket);
          const prev = nextLayer.get(dKey);
          if (!prev || evScore < prev.sc) {
            const nextLo = len < 6 ? (pLo | (ti << (len * 5))) : pLo;
            const nextHi = len >= 6 ? (pHi | (ti << ((len - 6) * 5))) : pHi;
            nextLayer.set(dKey, {
              s0: ns0, s1: ns1, s2: ns2, s3: ns3,
              sc0: nc0, sc1: nc1, sc2: nc2, sc3: nc3,
              se0: ne0, se1: ne1, se2: ne2, se3: ne3,
              pLo: nextLo,
              pHi: nextHi,
              lf: tf,
              sc: evScore,
              bk: evBucket,
            });
          }
        }
      }
    }
  };

  const expandedNodes = new Set<BeamNode>();
  expandBeam(225, 175, deadline, minNodes, expandedNodes);

  // Conditional deep rescue pass ONLY on rare noXX scrambles (~1% of inputs -> 0 ms cost on 99% of inputs!)
  if (foundXX.size === 0 && maxMoves >= 11 && budgetMs >= 20 && performance.now() < deadline) {
    expandBeam(320, 120, deadline, nodes + 24000, expandedNodes);
  }

  // Strictly verify every candidate on the real Cube (mapping canonical moves back to user's hold!):
  // Pass 0 locks in top 2 strictly shortest XX-Crosses;
  // Pass 1 picks best (HTM + remaining 2-pair ease) per distinct solved slot-pair mask (all 6 masks);
  // Pass 2 fills remaining slots with diverse runner-ups (at most 3 per mask).
  const verified: CrossPlanCandidate[] = [];
  const seenAfter = new Set<string>();
  const maskCount = new Map<number, number>();
  const allFound = [...foundXX.values()];
  const byShortest = allFound.slice().sort(
    (a, b) => a.idxMoves.length - b.idxMoves.length || a.remDist - b.remDist,
  );
  const sortedCandidates = allFound.slice().sort(
    (a, b) =>
      (a.idxMoves.length + 0.42 * a.remDist) - (b.idxMoves.length + 0.42 * b.remDist) ||
      a.idxMoves.length - b.idxMoves.length ||
      a.remDist - b.remDist,
  );

  const mapCanonToUserMoves = (idxMoves: Uint8Array): string[] => {
    const out: string[] = new Array(idxMoves.length);
    for (let i = 0; i < idxMoves.length; i++) {
      const m = idxMoves[i]!;
      const userFace = canonFaceToUser[turnFaceOf[m]!]!;
      out[i] = FACE_NAMES[userFace]! + MOVE_SUFFIXES[m % 3]!;
    }
    return out;
  };

  const tryPush = (cand: { idxMoves: Uint8Array; remDist: number; mask: number }) => {
    if (verified.length >= maxResults) return false;
    const moves = mapCanonToUserMoves(cand.idxMoves);
    if (!isGenuineSimultaneousXXCross(cube, moves)) return false;
    const afterCube = cube.clone().applyMoves(moves);
    const rec = recognizeF2L(afterCube.state, 0);
    if (!rec.crossSolved || rec.solvedCount < 2) return false;
    const afterKey = afterCube.toString();
    if (seenAfter.has(afterKey)) return false;
    seenAfter.add(afterKey);
    maskCount.set(cand.mask, (maskCount.get(cand.mask) ?? 0) + 1);
    verified.push({ moves, solvedPairs: rec.solvedCount });
    return true;
  };

  for (const cand of byShortest) {
    if (verified.length >= Math.min(3, maxResults)) break;
    if (maskCount.has(cand.mask) && verified.length >= 2) continue;
    tryPush(cand);
  }
  for (const cand of sortedCandidates) {
    if (verified.length >= maxResults) break;
    if (maskCount.has(cand.mask)) continue;
    tryPush(cand);
  }
  for (const cand of sortedCandidates) {
    if (verified.length >= maxResults) break;
    if ((maskCount.get(cand.mask) ?? 0) >= 4) continue;
    tryPush(cand);
  }
  return verified;
}
