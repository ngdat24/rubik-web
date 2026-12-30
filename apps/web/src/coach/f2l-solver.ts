import { buildPredicateTables, compileMove, Cube, FACE_NAMES, invert } from '@rubik/engine';
import { recognizeF2L } from './f2l-recognition';
import { F2L_MAX_MOVES, isF2LRequest, ticketOf } from './protocol';
import type { F2LReply, F2LRequest, F2LStep } from './protocol';

type Position = ReturnType<typeof recognizeF2L>;
type Pair = Position['slots'][number];
interface Trigger { moves: string[]; permutation: Uint16Array }
const { faces } = buildPredicateTables();
const cache = new Map<number, Trigger[]>();
const faceOf = (i:number) => Math.floor(i / 9);

// In the current center frame the free layer is opposite the Cross. A
// side turn, free-layer turn and inverse side turn only opens one slot.
function triggers(position: Position, pair: Pair, useOpenSlots:boolean) {
  const { crossFace, topFace, slots } = position;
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
    all = groups.map(moves => {
      const permutation = Uint16Array.from({length:54}, (_, i) => i);
      for (const move of moves) {
        const next = compileMove(move, 3);
        for (let i=0; i<54; i++) permutation[i] = next[permutation[i]!]!;
      }
      return { moves, permutation };
    });
    cache.set(topFace, all);
  }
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

interface Path { corner:number; edge:number; groups:Trigger[] }
const timeout = Symbol('F2L timeout');

// One specific sticker per cubie determines its position and orientation.
// Thus at most 24 × 24 states, with a static set of safe triggers. Integer
// cost buckets prioritize fewer face turns within this teaching method.
function search(position:Position, pair:Pair, deadline:number, omitSide?:string, useOpenSlots=false) {
  const options = triggers(position, pair, useOpenSlots);
  const insertions = new Set(options.filter(t =>
    t.moves[0]![0] !== omitSide && insertsPair(t, pair, position.topFace)));
  const buckets = Array.from({length:F2L_MAX_MOVES + 1}, ():Path[] => []);
  buckets[0]!.push({corner:pair.corner.stickers[0]!, edge:pair.edge.stickers[0]!, groups:[]});
  const visited = new Set<number>();
  for (const [cost, bucket] of buckets.entries()) {
    for (const path of bucket) {
      if (performance.now() >= deadline) throw timeout;
      const key = path.corner * 54 + path.edge;
      if (visited.has(key)) continue;
      visited.add(key);
      for (const trigger of options) {
        const next = buckets[cost + trigger.moves.length];
        if (!next) continue;
        const corner = trigger.permutation[path.corner]!;
        const edge = trigger.permutation[path.edge]!;
        if (corner === pair.corner.targetStickers[0] && edge === pair.edge.targetStickers[0]) {
          // All final inserts cost exactly three turns.
          if (insertions.has(trigger)) return [...path.groups, trigger];
          continue;
        }
        if (!visited.has(corner * 54 + edge)) next.push({corner, edge, groups:[...path.groups, trigger]});
      }
    }
  }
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
      const path = search(position, pair, deadline);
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
