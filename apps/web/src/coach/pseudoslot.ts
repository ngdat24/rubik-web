import { buildPredicateTables, compileMove, Cube, FACE_NAMES, invert, simplify } from '@rubik/engine';
import { recognizeF2L } from './f2l-recognition';

type Position = ReturnType<typeof recognizeF2L>;

export interface PseudoslotCandidate {
  moves: string[];
  /** Primary slot id (first newly solved slot, used as PlanRow.goal). */
  goal: string;
  /** Number of F2L slots solved by this closed D-offset sequence. */
  solvedGained: number;
  technique: 'pseudo' | 'keyhole';
}

interface Trigger {
  moves: string[];
  perm: Uint16Array;
}

const { faces } = buildPredicateTables();
const permCache = new Map<string, Uint16Array>();
const trigCache = new Map<number, Trigger[]>();

function movePerm(move: string): Uint16Array {
  let perm = permCache.get(move);
  if (!perm) {
    perm = Uint16Array.from(compileMove(move, 3));
    permCache.set(move, perm);
  }
  return perm;
}

function compose(moves: readonly string[]): Uint16Array {
  const perm = Uint16Array.from({ length: 54 }, (_, i) => i);
  for (const move of moves) {
    const next = movePerm(move);
    for (let i = 0; i < 54; i++) perm[i] = next[perm[i]!]!;
  }
  return perm;
}

function slotTriggers(topFace: number, crossFace: number): Trigger[] {
  let cached = trigCache.get(topFace);
  if (!cached) {
    const top = FACE_NAMES[topFace]!;
    const sides = [...FACE_NAMES].filter((_, i) => i !== topFace && i !== crossFace);
    const groups: string[][] = [];
    for (const u of [top, top + "'", top + '2']) {
      for (const side of sides) {
        for (const open of [side, side + "'"]) {
          groups.push([open, u, ...invert([open])]);
        }
      }
    }
    cached = groups.map(moves => ({ moves, perm: compose(moves) }));
    trigCache.set(topFace, cached);
  }
  return cached;
}

// Find short (<= maxCost, up to 7 moves) insertion taking (cPos, ePos) -> (cGoal, eGoal)
// using a pre-filtered list of safe triggers.
function findShortPseudoInsert(
  cPos: number,
  ePos: number,
  cGoal: number,
  eGoal: number,
  uMoves: readonly (readonly string[])[],
  safeTrigs: readonly Trigger[],
  maxCost = 4,
): { moves: string[]; perm: Uint16Array } | undefined {
  if (cPos === cGoal && ePos === eGoal) {
    return { moves: [], perm: Uint16Array.from({ length: 54 }, (_, i) => i) };
  }
  let best: { moves: string[]; perm: Uint16Array } | undefined;

  // 1-trigger search (3-4 moves)
  for (const u of uMoves) {
    let c1 = cPos;
    let e1 = ePos;
    let pU: Uint16Array | undefined;
    if (u.length) {
      pU = movePerm(u[0]!);
      c1 = pU[c1]!;
      e1 = pU[e1]!;
    }
    for (const t of safeTrigs) {
      if (t.perm[c1] !== cGoal || t.perm[e1] !== eGoal) continue;
      const moves = [...u, ...t.moves];
      if (best && moves.length >= best.moves.length) continue;
      if (pU) {
        const comb = new Uint16Array(54);
        for (let i = 0; i < 54; i++) comb[i] = t.perm[pU[i]!]!;
        best = { moves, perm: comb };
      } else {
        best = { moves, perm: t.perm };
      }
      if (moves.length === 3) return best;
    }
  }
  if (best || maxCost <= 4) return best;

  // 2-trigger search (6-7 moves): [t1, optional U, t2] — handles paired/separated pseudo-pairs!
  for (const t1 of safeTrigs) {
    const c1 = t1.perm[cPos]!;
    const e1 = t1.perm[ePos]!;
    for (const u of uMoves) {
      if (3 + u.length + 3 > maxCost) continue;
      let c2 = c1;
      let e2 = e1;
      if (u.length) {
        const pU = movePerm(u[0]!);
        c2 = pU[c2]!;
        e2 = pU[e2]!;
      }
      for (const t2 of safeTrigs) {
        if (t2.perm[c2] !== cGoal || t2.perm[e2] !== eGoal) continue;
        const moves = simplify([...t1.moves, ...u, ...t2.moves]);
        if (moves.length > maxCost) continue;
        if (!best || moves.length < best.moves.length) {
          best = { moves, perm: compose(moves) };
        }
      }
    }
  }
  return best;
}

/**
 * Search for closed Pseudoslotting sequences `[dOffset, ...pseudoInserts, dRestore]`
 * that preserve Cross and all already-solved slots while solving 2 (or 1 very cheaply)
 * F2L slots simultaneously.
 *
 * Math: Applying `dOffset` shifts the D-layer corners while keeping middle-layer edges fixed.
 * After `dRestore = invert(dOffset)`, a corner placed in physical slot `s` lands in the
 * real slot `cOwner` whose target corner sticker equals `dRestore(s.corner[0])`, while the
 * edge placed in physical slot `s` stays in real slot `s`. Thus `(cOwner.corner, s.edge)`
 * forms a valid pseudo-pair for physical slot `s`.
 */
export function findPseudoslotCandidates(
  cube: Cube,
  position: Position,
  maxResults = 3,
): PseudoslotCandidate[] {
  const open = position.slots.filter(s => !s.solved);
  if (open.length < 2) return [];

  const { crossFace, topFace, slots } = position;
  const crossName = FACE_NAMES[crossFace]!;
  const topName = FACE_NAMES[topFace]!;
  const crossStickers = faces[crossName]!.crossEdges.flatMap(e => e.stickers);
  const solvedSlots = slots.filter(s => s.solved);
  const dTurns = [crossName, crossName + "'", crossName + '2'];
  const uMoves: readonly (readonly string[])[] = [[], [topName], [topName + "'"], [topName + '2']];
  const allTrigs = slotTriggers(topFace, crossFace);

  const results: PseudoslotCandidate[] = [];
  const seen = new Set<string>();

  for (const d of dTurns) {
    const dInv = invert([d])[0]!;
    const pD = movePerm(d);
    const pDInv = movePerm(dInv);

    // Build mapping for each physical slot `phys`: which real slot owns its edge (`phys`)
    // and which real slot's corner should be placed in `phys` so `dInv` carries it home.
    interface PseudoSlot {
      phys: number;
      edgeSlot: number;
      cornerSlot: number;
      cGoal: number; // physical target sticker in offset frame
      eGoal: number; // physical target sticker in offset frame
      cStart: number; // current sticker of cornerSlot's corner after d
      eStart: number; // current sticker of edgeSlot's edge after d
    }

    const baseFixed: number[] = crossStickers.map(i => pD[i]!);
    for (const s of solvedSlots) {
      baseFixed.push(pD[s.corner.targetStickers[0]!]!, pD[s.edge.targetStickers[0]!]!);
    }

    const pseudoSlots: PseudoSlot[] = [];
    for (const physSlot of slots) {
      if (physSlot.solved) continue; // Edge of this physical slot belongs to a solved pair
      const physCornerTarget = physSlot.corner.targetStickers[0]!;
      const landedCornerTarget = pDInv[physCornerTarget]!;
      const cornerOwner = slots.find(s => s.corner.targetStickers[0] === landedCornerTarget);
      if (!cornerOwner || cornerOwner.solved) continue; // Corner slot already solved
      pseudoSlots.push({
        phys: physSlot.slot,
        edgeSlot: physSlot.slot,
        cornerSlot: cornerOwner.slot,
        cGoal: physCornerTarget,
        eGoal: physSlot.edge.targetStickers[0]!,
        cStart: pD[cornerOwner.corner.stickers[0]!]!,
        eStart: pD[physSlot.edge.stickers[0]!]!,
      });
    }

    if (pseudoSlots.length < 2) continue;

    // Pre-filter triggers that preserve cross & solved slots once per `d` offset
    const baseSafeTrigs = allTrigs.filter(t => baseFixed.every(i => t.perm[i] === i));

    // 1. Try solving 2 pseudo-slots in sequence:
    //    first insert <= 4 moves (0, 3, or 4 moves), second insert up to 7 moves (total <= 11 moves for 2 F2L pairs!).
    for (const first of pseudoSlots) {
      const ins1 = findShortPseudoInsert(
        first.cStart,
        first.eStart,
        first.cGoal,
        first.eGoal,
        uMoves,
        baseSafeTrigs,
        4,
      );
      if (!ins1 || ins1.moves.length > 4) continue;

      // Fast check if solving just `first` + dInv already finishes >= 1 real slot in <= 6 moves
      if (ins1.moves.length > 0 && ins1.moves.length <= 4) {
        const oneMoves = simplify([d, ...ins1.moves, dInv]);
        if (oneMoves.length <= 6) {
          const oneKey = oneMoves.join(' ');
          if (!seen.has(oneKey)) {
            const pOne = compose(oneMoves);
            const gainedSlots = open.filter(s =>
              pOne[s.corner.stickers[0]!] === s.corner.targetStickers[0] &&
              pOne[s.edge.stickers[0]!] === s.edge.targetStickers[0]);
            if (gainedSlots.length >= 1) {
              const afterOne = recognizeF2L(cube.clone().applyMoves(oneMoves).state, position.crossColor);
              if (afterOne.crossSolved && !solvedSlots.some(s => !afterOne.slots[s.slot]!.solved)) {
                const verifiedGained = open.filter(s => afterOne.slots[s.slot]!.solved);
                if (verifiedGained.length >= 1) {
                  seen.add(oneKey);
                  results.push({
                    moves: oneMoves,
                    goal: verifiedGained[0]!.id,
                    solvedGained: verifiedGained.length,
                    technique: verifiedGained.length >= 2 ? 'pseudo' : 'keyhole',
                  });
                }
              }
            }
          }
        }
      }

      const safeAfter1 = baseSafeTrigs.filter(t => t.perm[first.cGoal] === first.cGoal && t.perm[first.eGoal] === first.eGoal);
      const maxSecond = Math.min(7, 9 - ins1.moves.length);
      for (const second of pseudoSlots) {
        if (second.phys === first.phys) continue;
        // Require the two pseudo-slots to close a pair dependency (either 2-cycle or chained corner/edge)
        const closesPair = first.cornerSlot === second.edgeSlot || second.cornerSlot === first.edgeSlot;
        if (!closesPair) continue;
        const c2 = ins1.perm[second.cStart]!;
        const e2 = ins1.perm[second.eStart]!;
        const ins2 = findShortPseudoInsert(
          c2,
          e2,
          second.cGoal,
          second.eGoal,
          uMoves,
          safeAfter1,
          maxSecond,
        );
        if (!ins2 || ins1.moves.length + ins2.moves.length > 9) continue;

        const moves = simplify([d, ...ins1.moves, ...ins2.moves, dInv]);
        if (moves.length < 4 || moves.length > 11) continue;
        const key = moves.join(' ');
        if (seen.has(key)) continue;

        // Fast permutation pre-check before full Cube verification
        const pAll = compose(moves);
        let preGained = 0;
        for (const s of open) {
          if (pAll[s.corner.stickers[0]!] === s.corner.targetStickers[0] &&
              pAll[s.edge.stickers[0]!] === s.edge.targetStickers[0]) preGained++;
        }
        if (preGained < 2) continue;

        // Full verification on real Cube
        const after = recognizeF2L(cube.clone().applyMoves(moves).state, position.crossColor);
        if (!after.crossSolved) continue;
        if (solvedSlots.some(s => !after.slots[s.slot]!.solved)) continue;
        const newlySolved = open.filter(s => after.slots[s.slot]!.solved);
        if (newlySolved.length < 2) continue;

        seen.add(key);
        results.push({
          moves,
          goal: newlySolved[0]!.id,
          solvedGained: newlySolved.length,
          technique: 'pseudo',
        });
      }
    }
  }

  return results
    .sort((a, b) => (a.moves.length - a.solvedGained * 5) - (b.moves.length - b.solvedGained * 5) || a.moves.length - b.moves.length)
    .slice(0, maxResults);
}
