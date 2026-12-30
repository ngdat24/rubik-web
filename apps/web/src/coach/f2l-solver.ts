import { buildPredicateTables, compileMove, Cube, FACE_NAMES, invert, simplify } from '@rubik/engine';
import { recognizeF2L } from './f2l-recognition';
import { F2L_MAX_MOVES, isF2LRequest, ticketOf } from './protocol';
import type { F2LReply, F2LRequest, F2LStep } from './protocol';

type Position = ReturnType<typeof recognizeF2L>;
type Pair = Position['slots'][number];
interface Trigger { moves: string[]; permutation: Uint16Array; sledge?: boolean; doubleTurn?: boolean }
const { faces } = buildPredicateTables();
const cache = new Map<number, Trigger[]>();
const advCache = new Map<number, Trigger[]>();
const permCache = new Map<string, Uint16Array>();
const faceOf = (i:number) => Math.floor(i / 9);

function movePerm(move: string): Uint16Array {
  let perm = permCache.get(move);
  if (!perm) {
    perm = Uint16Array.from(compileMove(move, 3));
    permCache.set(move, perm);
  }
  return perm;
}

function composeMoves(moves: readonly string[]): Uint16Array {
  const permutation = Uint16Array.from({length:54}, (_, i) => i);
  for (const move of moves) {
    const next = movePerm(move);
    for (let i=0; i<54; i++) permutation[i] = next[permutation[i]!]!;
  }
  return permutation;
}

function baseTriggers(topFace: number, crossFace: number): Trigger[] {
  let all = cache.get(topFace);
  if (!all) {
    const top = FACE_NAMES[topFace]!;
    const sides = [...FACE_NAMES].filter((_, i) => i !== topFace && i !== crossFace);
    const groups: string[][] = [];
    for (const turn of [top, top + "'", top + '2']) {
      groups.push([turn]);
      for (const side of sides) for (const open of [side, side + "'"]) {
        groups.push([open, turn, ...invert([open])]);
      }
    }
    all = groups.map(moves => ({ moves, permutation: composeMoves(moves) }));
    cache.set(topFace, all);
  }
  return all;
}

function advancedTriggers(topFace: number, crossFace: number): Trigger[] {
  let extra = advCache.get(topFace);
  if (!extra) {
    const top = FACE_NAMES[topFace]!;
    const crossName = FACE_NAMES[crossFace]!;
    const sides = [...FACE_NAMES].filter((_, i) => i !== topFace && i !== crossFace);
    const crossStickers = faces[crossName]!.crossEdges.flatMap(e => e.stickers);
    const seen = new Set<string>();
    extra = [];
    // Double-turn open-slot triggers (e.g. R2 U2 R2, R2 U R2, R2 U' R2)
    for (const side of sides) {
      for (const turn of [top, top + "'", top + '2']) {
        const moves = [side + '2', turn, side + '2'];
        const perm = composeMoves(moves);
        if (crossStickers.every(i => perm[i] === i)) {
          extra.push({ moves, permutation: perm, doubleTurn: true });
        }
      }
      // 16 canonical 5-move same-face open-slot & multislot triggers (e.g. R U R2 U' R, R' U' R2 U R')
      // Sum of quarter turns on `side` is 0 mod 4 and u2 = invert(u1), preserving Cross & opposite slots!
      for (const dir of [side, side + "'"]) {
        for (const [u1, u2] of [[top, top + "'"], [top + "'", top]] as const) {
          const moves = [dir, u1, side + '2', u2, dir];
          const perm = composeMoves(moves);
          if (crossStickers.every(i => perm[i] === i)) {
            extra.push({ moves, permutation: perm, doubleTurn: true });
          }
        }
      }
    }
    // Sledgehammer & Hedgeslammer commutators for all 4 slots (preserve Cross & 3 other slots)
    const slotDefs = faces[crossName]!.slots;
    for (const slot of slotDefs) {
      const [s0, s1] = slot.sides;
      const otherFixed = slotDefs
        .filter(o => o.slot !== slot.slot)
        .flatMap(o => [...o.corner, ...o.edge]);
      const keep = [...crossStickers, ...otherFixed];
      for (const a of [s0!, s0! + "'"]) {
        for (const b of [s1!, s1! + "'"]) {
          for (const moves of [
            [a, b, ...invert([a]), ...invert([b])],
            [b, a, ...invert([b]), ...invert([a])],
          ]) {
            const key = moves.join(' ');
            if (seen.has(key)) continue;
            const perm = composeMoves(moves);
            if (keep.every(i => perm[i] === i)) {
              seen.add(key);
              extra.push({ moves, permutation: perm, sledge: true });
            }
          }
        }
      }
    }
    advCache.set(topFace, extra);
  }
  return extra;
}

// In the current center frame the free layer is opposite the Cross. A
// side turn, free-layer turn and inverse side turn only opens one slot.
function triggers(position: Position, pair: Pair, useOpenSlots:boolean, includeAdvanced=false) {
  const { crossFace, topFace, slots } = position;
  const all = includeAdvanced
    ? [...baseTriggers(topFace, crossFace), ...advancedTriggers(topFace, crossFace)]
    : baseTriggers(topFace, crossFace);
  // In a multi-pair route we can also use another unsolved slot as workspace.
  const allowed = [pair.slot, pair.corner.slot, pair.edge.slot];
  const fixed = faces[FACE_NAMES[crossFace]!]!.crossEdges.flatMap(e => e.stickers);
  for (const s of slots) {
    if (s.solved || (!useOpenSlots && !allowed.includes(s.slot))) fixed.push(...s.corner.targetStickers, ...s.edge.targetStickers);
  }
  return all.filter(t => fixed.every(i => t.permutation[i] === i));
}

// Work backwards from the solved slot to admit standard 3-move insertions
// (both paired and basic top-layer split triggers such as R U R' / F' U' F).
function insertsPair(t: Trigger, pair: Pair, top: number) {
  const sourceFace = (i:number) => faceOf(t.permutation.indexOf(i));
  const corner = pair.corner.targetStickers.map(sourceFace);
  const edge = pair.edge.targetStickers.map(sourceFace);
  return corner.includes(top) && edge.includes(top);
}

const timeout = Symbol('F2L timeout');

// Fast flat-array bucket BFS over the 54×54 (24×24 reachable) sticker state space.
// Zero per-node array allocations + Uint8Array visited table (~6–10× faster than Set + array spread).
function searchFlat(
  position: Position,
  pair: Pair,
  deadline: number,
  options: Trigger[],
  omitSide: string | undefined,
  maxCost: number,
  maxSolutions: number,
): Trigger[][] {
  const cap = Math.min(F2L_MAX_MOVES, maxCost);
  const cTarget = pair.corner.targetStickers[0]!;
  const eTarget = pair.edge.targetStickers[0]!;
  const optLen = options.length;
  const isInsert = new Uint8Array(optLen);
  const optCost = new Uint8Array(optLen);
  const optFirstFace = new Array<string>(optLen);
  for (let i = 0; i < optLen; i++) {
    const t = options[i]!;
    optCost[i] = t.moves.length;
    optFirstFace[i] = t.moves[0]![0]!;
    if (t.moves[0]![0] !== omitSide && (t.sledge || t.doubleTurn || insertsPair(t, pair, position.topFace))) {
      isInsert[i] = 1;
    }
  }

  // Node pools stored in flat arrays (max ~3500 nodes across all buckets)
  const MAX_NODES = 4096;
  const nodeCorner = new Uint8Array(MAX_NODES);
  const nodeEdge = new Uint8Array(MAX_NODES);
  const nodeParent = new Int32Array(MAX_NODES);
  const nodeTrig = new Uint8Array(MAX_NODES);
  const visited = new Uint8Array(54 * 54);
  const buckets: number[][] = Array.from({ length: cap + 1 }, () => []);

  nodeCorner[0] = pair.corner.stickers[0]!;
  nodeEdge[0] = pair.edge.stickers[0]!;
  nodeParent[0] = -1;
  nodeTrig[0] = 255;
  buckets[0]!.push(0);
  let nodeCount = 1;

  const solutions: Trigger[][] = [];
  const usedInsertFaces = new Set<string>();
  let bestCostFound = cap;
  let visits = 0;

  const reconstruct = (parentIdx: number, finalTrigIdx: number): Trigger[] => {
    const path: Trigger[] = [options[finalTrigIdx]!];
    let cur = parentIdx;
    while (cur > 0) {
      path.push(options[nodeTrig[cur]!]!);
      cur = nodeParent[cur]!;
    }
    return path.reverse();
  };

  for (let cost = 0; cost <= cap; cost++) {
    if (performance.now() >= deadline) throw timeout;
    if (solutions.length >= maxSolutions) break;
    // Once we have a primary solution, don't search more than +3 moves past it for alternates
    if (solutions.length > 0 && cost > bestCostFound + 3) break;
    const bucket = buckets[cost]!;
    for (let bi = 0; bi < bucket.length; bi++) {
      if ((++visits & 255) === 0 && performance.now() >= deadline) throw timeout;
      const idx = bucket[bi]!;
      const c = nodeCorner[idx]!;
      const e = nodeEdge[idx]!;
      const key = c * 54 + e;
      if (visited[key]) continue;
      visited[key] = 1;

      for (let ti = 0; ti < optLen; ti++) {
        const nextCost = cost + optCost[ti]!;
        if (nextCost > cap) continue;
        const perm = options[ti]!.permutation;
        const nc = perm[c]!;
        const ne = perm[e]!;
        if (nc === cTarget && ne === eTarget) {
          if (isInsert[ti]) {
            const face = optFirstFace[ti]!;
            if (!usedInsertFaces.has(face)) {
              usedInsertFaces.add(face);
              if (solutions.length === 0) bestCostFound = nextCost;
              solutions.push(reconstruct(idx, ti));
              if (solutions.length >= maxSolutions) return solutions;
            }
          }
          continue;
        }
        if (visited[nc * 54 + ne] || nodeCount >= MAX_NODES) continue;
        const child = nodeCount++;
        nodeCorner[child] = nc;
        nodeEdge[child] = ne;
        nodeParent[child] = idx;
        nodeTrig[child] = ti;
        buckets[nextCost]!.push(child);
      }
    }
  }
  return solutions;
}

// One specific sticker per cubie determines its position and orientation.
// Thus at most 24 × 24 states, with a static set of safe triggers. Integer
// cost buckets prioritize fewer face turns within this teaching method.
function search(
  position:Position,
  pair:Pair,
  deadline:number,
  omitSide?:string,
  useOpenSlots=false,
  includeAdvanced=false,
  maxCost=F2L_MAX_MOVES,
) {
  const options = triggers(position, pair, useOpenSlots, includeAdvanced);
  return searchFlat(position, pair, deadline, options, omitSide, maxCost, 1)[0];
}

export interface F2LCandidate {
  moves: string[];
  technique?: 'keyhole' | 'sledge';
  insertFace?: string;
}

// Keyhole F2L: when either the corner OR the edge of `pair` is already solved
// in its home slot and another slot is open, offset D to align an open slot,
// insert the missing piece in 3-4 turns, and restore D (5-6 turns total).
export function keyholeCandidates(cube: Cube, position: Position, pair: Pair): F2LCandidate[] {
  const openOthers = position.slots.filter(s => !s.solved && s.slot !== pair.slot);
  if (!openOthers.length) return [];
  const cornerReady = pair.corner.inSlot && Boolean(pair.corner.oriented);
  const edgeReady = pair.edge.inSlot && Boolean(pair.edge.oriented);
  if (cornerReady === edgeReady) return []; // Need exactly one of corner/edge already solved in slot

  const { crossFace, topFace, slots } = position;
  const crossName = FACE_NAMES[crossFace]!;
  const topName = FACE_NAMES[topFace]!;
  const dTurns = [crossName, crossName + "'", crossName + '2'];
  const uTurns = [[], [topName], [topName + "'"], [topName + '2']];
  const base = baseTriggers(topFace, crossFace).filter(t => t.moves.length === 3);
  const solvedSlots = slots.filter(s => s.solved);
  const crossStickers = faces[crossName]!.crossEdges.flatMap(e => e.stickers);

  const cStart = pair.corner.stickers[0]!;
  const eStart = pair.edge.stickers[0]!;
  const cGoal = pair.corner.targetStickers[0]!;
  const eGoal = pair.edge.targetStickers[0]!;

  // Track stickers of already-solved slots + the already-solved piece of target pair
  const preserveStart = [
    ...crossStickers,
    ...solvedSlots.flatMap(s => [s.corner.targetStickers[0]!, s.edge.targetStickers[0]!]),
  ];

  const results: F2LCandidate[] = [];
  const seen = new Set<string>();

  for (const d of dTurns) {
    const dInv = invert([d])[0]!;
    const pD = movePerm(d);
    const pDInv = movePerm(dInv);
    const cAfterD = pD[cStart]!;
    const eAfterD = pD[eStart]!;
    // Preserve cross edges & all solved slots across d -> insert -> dInv
    const keepAfterD = preserveStart.map(i => pD[i]!);

    for (const u of uTurns) {
      let cAfterU = cAfterD;
      let eAfterU = eAfterD;
      if (u.length) {
        const pU = movePerm(u[0]!);
        cAfterU = pU[cAfterU]!;
        eAfterU = pU[eAfterU]!;
      }
      for (const trig of base) {
        const pT = trig.permutation;
        // Check target pair reaches goal after d -> u -> trig -> dInv
        if (pDInv[pT[cAfterU]!] !== cGoal || pDInv[pT[eAfterU]!] !== eGoal) continue;
        // Check all previously solved pieces return to their start positions
        let ok = true;
        for (let k = 0; k < preserveStart.length; k++) {
          if (pDInv[pT[keepAfterD[k]!]!] !== preserveStart[k]) { ok = false; break; }
        }
        if (!ok) continue;

        const moves = simplify([d, ...u, ...trig.moves, dInv]);
        if (moves.length > 7) continue;
        const key = moves.join(' ');
        if (seen.has(key)) continue;
        seen.add(key);

        // Full cube verification
        const test = cube.clone().applyMoves(moves);
        const after = recognizeF2L(test.state, position.crossColor);
        if (!after.crossSolved || !after.slots[pair.slot]!.solved) continue;
        if (solvedSlots.some(s => !after.slots[s.slot]!.solved)) continue;
        results.push({ moves, technique: 'keyhole', insertFace: trig.moves[0]![0]! });
      }
    }
  }
  return results.sort((a, b) => a.moves.length - b.moves.length).slice(0, 2);
}

// Generate diverse verified F2L candidates for a slot: shortest open-slot route,
// alternate insertion angle, Keyhole F2L, and Sledgehammer / Hedgeslammer (for Edge Control).
export function planF2LCandidates(
  cube: Cube,
  position: Position,
  pair: Pair,
  options: { useOpenSlots?: boolean; includeSledge?: boolean; includeKeyhole?: boolean; maxCandidates?: number; budgetMs?: number } = {},
): F2LCandidate[] {
  const useOpenSlots = options.useOpenSlots ?? true;
  const includeSledge = options.includeSledge ?? true;
  const includeKeyhole = options.includeKeyhole ?? true;
  const maxCandidates = options.maxCandidates ?? 4;
  const deadline = performance.now() + (options.budgetMs ?? 120);

  const solvedSlots = position.slots.filter(s => s.solved);
  const candidates: F2LCandidate[] = [];
  const seen = new Set<string>();

  const crossStickers = faces[FACE_NAMES[position.crossFace]!]!.crossEdges.flatMap(e => e.stickers);
  const keepStickers = [
    ...crossStickers,
    ...solvedSlots.flatMap(s => [s.corner.targetStickers[0]!, s.edge.targetStickers[0]!]),
  ];
  const cStart = pair.corner.stickers[0]!;
  const eStart = pair.edge.stickers[0]!;
  const cGoal = pair.corner.targetStickers[0]!;
  const eGoal = pair.edge.targetStickers[0]!;

  const pushVerified = (movesRaw: string[], technique?: 'keyhole' | 'sledge', insertFace?: string) => {
    const moves = simplify(movesRaw);
    if (!moves.length || moves.length > F2L_MAX_MOVES) return false;
    const key = moves.join(' ');
    if (seen.has(key)) return false;
    // Fast permutation check (orders of magnitude faster than Cube.clone + recognizeF2L)
    const perm = composeMoves(moves);
    if (perm[cStart] !== cGoal || perm[eStart] !== eGoal) return false;
    for (let i = 0; i < keepStickers.length; i++) {
      const idx = keepStickers[i]!;
      if (perm[idx] !== idx) return false;
    }
    seen.add(key);
    candidates.push({
      moves,
      ...(technique ? { technique } : {}),
      ...(insertFace ? { insertFace } : {}),
    });
    return true;
  };

  // 1 & 2. Single-pass multi-angle search (primary + diverse insertion faces in ONE BFS!)
  let bestLen = F2L_MAX_MOVES;
  try {
    const opts = triggers(position, pair, useOpenSlots, includeSledge);
    const paths = searchFlat(position, pair, deadline, opts, undefined, F2L_MAX_MOVES, Math.min(3, maxCandidates));
    for (const path of paths) {
      const usedSledge = path.some(t => t.sledge);
      const flat = path.flatMap(t => t.moves);
      if (pushVerified(flat, usedSledge ? 'sledge' : undefined, path.at(-1)!.moves[0]![0])) {
        if (candidates.at(-1)!.moves.length < bestLen) bestLen = candidates.at(-1)!.moves.length;
      }
    }
  } catch { /* timeout */ }

  // 3. Keyhole F2L shortcut (5-6 moves when corner or edge is already solved in slot)
  if (includeKeyhole) {
    for (const kh of keyholeCandidates(cube, position, pair)) {
      if (kh.moves.length <= bestLen + 1) {
        const key = kh.moves.join(' ');
        if (!seen.has(key)) {
          seen.add(key);
          candidates.push(kh);
          if (kh.moves.length < bestLen) bestLen = kh.moves.length;
        }
      }
    }
  }

  // 4. Dedicated Sledgehammer / Hedgeslammer insertion (for Edge Control on last slot or short 4-5 move inserts)
  if (includeSledge && !candidates.some(c => c.technique === 'sledge')) {
    const { topFace, crossFace } = position;
    const topName = FACE_NAMES[topFace]!;
    const uTurns = [[], [topName], [topName + "'"], [topName + '2']];
    const sledges = advancedTriggers(topFace, crossFace).filter(t => t.sledge);
    for (const u of uTurns) {
      let c = cStart, e = eStart;
      if (u.length) {
        const pU = movePerm(u[0]!);
        c = pU[c]!;
        e = pU[e]!;
      }
      for (const s of sledges) {
        if (s.permutation[c] === cGoal && s.permutation[e] === eGoal) {
          pushVerified([...u, ...s.moves], 'sledge', s.moves[0]![0]);
        }
      }
    }
  }

  return candidates
    .sort((a, b) => a.moves.length - b.moves.length)
    .slice(0, maxCandidates);
}

function reason(before:Pair, after:Pair): F2LStep['evidence'][number]['reason'] {
  if (after.solved) return 'insert';
  if (after.caseType === 'top_paired') return before.caseType === 'top_paired' ? 'align' : 'pair';
  if (before.corner.slot !== null && after.corner.zone === 'top_layer' ||
      before.edge.slot !== null && after.edge.zone === 'top_layer') return 'extract';
  return 'setup';
}

// Replay on the full cube independently of the two-sticker search.
export function verifyF2LStep(start:Cube, color:number, goal:string, groups:string[][]):F2LStep | undefined {
  const moves = groups.flat();
  if (!moves.length || moves.length > F2L_MAX_MOVES || moves.some(m => !/^[URFDLB]['2]?$/.test(m))) return;
  const cube = start.clone();
  const initial = recognizeF2L(cube.state, color);
  const target = initial.slots.find(s => s.id === goal);
  if (!initial.crossSolved || !target || target.solved) return;
  const keep = initial.slots.filter(s => s.solved);
  const evidence: F2LStep['evidence'] = [];
  let before = target, cursor = 0;
  for (const group of groups) {
    if (!group.length || before.solved) return;
    cube.applyMoves(group);
    const next = recognizeF2L(cube.state, color);
    const after = next.slots[target.slot]!;
    if (!next.crossSolved || keep.some(s => !next.slots[s.slot]!.solved)) return;
    if (after.solved && before.caseType !== 'top_paired' && before.caseType !== 'top_separate') return;
    evidence.push({reason:reason(before, after), steps:[cursor, cursor + group.length],
      corner:after.corner.stickers, edge:after.edge.stickers});
    cursor += group.length;
    before = after;
  }
  if (!before.solved) return;
  return {
    goal, moves, after:cube.toString(), preserved:['cross', ...keep.map(s => s.id)], evidence,
    focus:[target.corner, target.edge].map(p => ({colors:p.colors, from:p.stickers, to:p.targetStickers})),
  };
}

export function solveF2L(request:F2LRequest, budgetMs=1500):F2LReply {
  const ticket = {...ticketOf(request), stage:'f2l' as const};
  if (!isF2LRequest(request)) return {...ticket, status:'invalid'};
  const cube = new Cube(3).applyMoves([...request.scrambleMoves, ...request.userMoves]);
  return planF2L(cube, request, budgetMs);
}

export function planF2L(cube:Cube, request:Omit<F2LRequest, 'scrambleMoves' | 'userMoves'>, budgetMs=1500, useOpenSlots=false):F2LReply {
  const ticket = {...ticketOf(request), stage:'f2l' as const};
  const deadline = performance.now() + budgetMs;
  const position = recognizeF2L(cube.state, request.targetCenter);
  const chosen = position.slots.find(s => s.id === request.preferredGoal);
  if (request.preferredGoal !== undefined && !chosen) return {...ticket, status:'invalid'};
  if (cube.isSolved()) return {...ticket, status:'solved'};
  if (!position.crossSolved) return {...ticket, status:'unsupported'};
  if (position.f2lSolved || chosen?.solved) return {...ticket, status:'goalReached'};
  try {
    const candidates = chosen ? [chosen] : position.slots.filter(s => !s.solved);
    const back = FACE_NAMES[(Array.from(FACE_NAMES).findIndex((_, i) =>
      cube.state[i * 9 + 4] === request.frontCenter) + 3) % 6]!;
    const plans = candidates.flatMap(pair => {
      const path = search(position, pair, deadline, undefined, useOpenSlots);
      if (!path) return [];
      const moves = path.flatMap(t => t.moves);
      return [{pair, groups:path.map(t => t.moves), cost:moves.length,
        rearTurns:moves.filter(m => m[0] === back).length}];
    });
    const best = plans.sort((a,b) => a.cost - b.cost || a.groups.length - b.groups.length ||
      a.rearTurns - b.rearTurns)[0];
    if (!best) return {...ticket, status:'unsupported'};
    const verify = (groups:string[][]) => verifyF2LStep(cube, request.targetCenter, best.pair.id, groups);
    const step = verify(best.groups);
    if (!step) return {...ticket, status:'unsupported'};
    if (request.intent === 'alternative') {
      const other = search(position, best.pair, deadline, best.groups.at(-1)![0]![0], useOpenSlots);
      const alternative = other && verify(other.map(t => t.moves));
      if (alternative) return {...ticket, status:'ready', step, alternative};
    }
    return {...ticket, status:'ready', step};
  } catch (error) {
    if (error !== timeout) throw error;
    return {...ticket, status:'timeout'};
  }
}
