import { Cube, FACE_NAMES, invert, simplify } from '@rubik/engine';
import { viewMove } from '@rubik/renderer';
import { LL_CASES } from './ll-cases';
import type { LLCase } from './ll-cases';
import { topTurn } from './oll';
import { recognizePLL } from './pll';

type Ring = ReturnType<typeof recognizePLL>;

export interface OLLVariant {
  id: string;
  moves: string[];
  setup: string[];
  algorithm: string[];
}

interface StoredOLLAlg {
  id: string;
  algorithm: string[];
}

// Mirror a move across the R-L plane so every OLL algorithm automatically yields
// a valid mirrored OLLCP variant with a different PLL permutation outcome.
function mirrorMoveLR(move: string): string {
  const m = move.match(/^([URFDLBMESxyz])(w)?(['2])?$/);
  if (!m) return move;
  const [, face, wide = '', suf = ''] = m;
  const mapFace: Record<string, string> = {
    R: 'L', L: 'R', U: 'U', D: 'D', F: 'F', B: 'B',
    M: 'M', E: 'E', S: 'S', x: 'x', y: 'y', z: 'z',
  };
  const flipDir = face !== 'M' && face !== 'x';
  const newSuf = !flipDir || suf === '2' ? suf : (suf === "'" ? '' : "'");
  return (mapFace[face!] ?? face!) + wide + newSuf;
}

// Extra COLL & OLLCP algorithms (corners oriented + permuted simultaneously, or alternate
// OLL triggers that alter corner permutation to increase EPLL / PLL-skip probability).
// Every algorithm is self-verified via Cube replay during lazy initialization.
const EXTRA_OLL_COLL_ALGS: readonly [string, string][] = [
  // Niklas & Sune / Anti-Sune COLL
  ['COLL Sune-1', "R U' L' U R' U' L"],
  ['COLL Sune-2', "L' U R U' L U R'"],
  ['COLL Sune-3', "R' U2 R U2 R' F R F'"],
  ['COLL Sune-4', "R U2 R' U2 R' F R F'"],
  ['COLL Sune-5', "L' U2 L U2 L F' L' F"],
  ['COLL Sune-6', "R U R' U R U' R D R' U' R D' R2"],
  ['COLL Sune-7', "R' U' R U' R' U2 R"],
  ['COLL Sune-8', "R' U2 R U R' U R"],
  // H-COLL
  ['COLL H-1', "F R U R' U' R U R' U' R U R' U' F'"],
  ['COLL H-2', "F R U' R' U R U2 R' U' R U R' U' F'"],
  ['COLL H-3', "R U R' U R U' R' U R U2 R'"],
  ['COLL H-4', "R U2 R' U' R U R' U' R U' R'"],
  // Pi-COLL
  ['COLL Pi-1', "F U R U' R' U R U' R' F'"],
  ['COLL Pi-2', "R U2 R' U' R U R' U2 R' F R F'"],
  ['COLL Pi-3', "R' F2 R U2 R U2 R' F2 U' R U' R'"],
  ['COLL Pi-4', "R U R' U' R' F R2 U R' U' R U R' U' F'"],
  ['COLL Pi-5', "R' U' F' R U R' U' R' F R2 U2 R' U2 R"],
  ['COLL Pi-6', "R U2 R2 U' R2 U' R2 U2 R"],
  // U-COLL
  ['COLL U-1', "R2 D' R U2 R' D R U2 R"],
  ['COLL U-2', "R2 D R' U2 R D' R' U2 R'"],
  ['COLL U-3', "R' U' R U' R' U2 R2 U R' U R U2 R'"],
  ['COLL U-4', "F R U' R' U R U R' U R U' R' F'"],
  // T-COLL
  ['COLL T-1', "R' U R U2 R' L' U R U' L"],
  ['COLL T-2', "R U2 R' U' R U' R2 U2 R U R' U R"],
  ['COLL T-3', "F R U R' U' R U' R' U' R U R' F'"],
  ['COLL T-4', "Rw U R' U' Rw' F R F'"],
  // L-COLL
  ['COLL L-1', "R U2 R D R' U2 R D' R2"],
  ['COLL L-2', "R' U2 R' D' R U2 R' D R2"],
  ['COLL L-3', "R' F' R U R' U' R' F R2 U' R' U2 R"],
  ['COLL L-4', "F' Rw U R' U' Rw' F R"],
  ['COLL L-5', "R U2 R' U' R U R' U' R U R' U' R U' R'"],
  // Short OLLCP alternates for common non-cross OLLs
  ['OLL 45 alt', "F' L' U' L U F"],
  ['OLL 44 alt', "F' U' L' U L F"],
  ['OLL 43 alt', "F U R U' R' F'"],
  ['OLL 33 alt', "L' U' L U L F' L' F"],
  ['OLL 37 alt', "F' L' U L U L' U' L F"],
  ['OLL 31 alt', "L U F' U' L' U L F L'"],
  ['OLL 32 alt', "R U B' U' R' U R B R'"],
  ['OLL 28 alt', "M' U M U2 M' U M"],
  ['OLL 57 alt', "M' U' M U2 M' U' M"],
  // Additional short ZBLL-lite / OLLCP / COLL algorithms (8-12 moves) to boost 1LLL & short EPLL rates
  ['ZBLL S-1', "R U R' U R U' R' U R U2 R'"],
  ['ZBLL S-2', "R U2 R' U' R U R' U' R U' R'"],
  ['ZBLL S-3', "R' U' R U' R' U R U' R' U2 R"],
  ['ZBLL S-4', "R' U2 R U R' U' R U R' U R"],
  ['ZBLL S-5', "R U R' U' R' F R F' R U R' U R U2 R'"],
  ['ZBLL T-1', "R U R2 D' R U2 R' D R2 U' R'"],
  ['ZBLL T-2', "R' U' R2 D R' U2 R D' R2 U R"],
  ['ZBLL T-3', "R' U2 R U R' U R2 U2 R' U' R U' R'"],
  ['ZBLL T-4', "R U2 R' U' R U' R2 U2 R U R' U R"],
  ['ZBLL U-1', "R' U' R U' R' U2 R2 U R' U R U2 R'"],
  ['ZBLL U-2', "R U R' U R U2 R2 U' R U' R' U2 R"],
  ['ZBLL U-3', "R2 D' R U2 R' D R U2 R"],
  ['ZBLL U-4', "R2 D R' U2 R D' R' U2 R'"],
  ['ZBLL U-5', "R' U2 R F U' R' U' R U F'"],
  ['ZBLL L-1', "R U2 R' U' R U R' U' R U R' U' R U' R'"],
  ['ZBLL L-2', "R' U' R U R' F' R U R' U' R' F R2"],
  ['ZBLL L-3', "R U R' U' R' F R2 U' R' U' R U R' F'"],
  ['ZBLL L-4', "R' U2 R' D' R U2 R' D R2"],
  ['ZBLL L-5', "R U2 R D R' U2 R D' R2"],
  ['ZBLL Pi-1', "R U R' U' R' F R2 U R' U' F'"],
  ['ZBLL Pi-2', "F R U R' U' R U R' U' F'"],
  ['ZBLL Pi-3', "F' L' U' L U L' U' L U F"],
  ['ZBLL Pi-4', "R' U' F' U F R"],
  ['ZBLL H-1', "R U R' U R U' R' U R U2 R'"],
  ['ZBLL H-2', "R U2 R' U' R U R' U' R U' R'"],
  ['OLLCP 1', "R U2 R' U' R U' R' F R U R' U' F'"],
  ['OLLCP 2', "F R U R' U' F' R U R' U R U2 R'"],
  ['OLLCP 3', "R' U' F' U F R"],
  ['OLLCP 4', "L U F U' F' L'"],
  ['OLLCP 5', "R U B' U' R' U R B R'"],
  ['OLLCP 6', "L' U' B U L U' L' B' L"],
  ['OLLCP 7', "F U R U' R' U R U' R' F'"],
  ['OLLCP 8', "F' U' L' U L U' L' U L F"],
  ['OLLCP 9', "Rw U R' U' Rw' F R F'"],
  ['OLLCP 10', "Lw' U' L U Lw F' L' F"],
  ['OLLCP 11', "R' F R U R' U' F' U R"],
  ['OLLCP 12', "L F' L' U' L U F U' L'"],
  ['OLLCP 13', "R' U' R' F R F' U R"],
  ['OLLCP 14', "L U L F' L' F U' L'"],
  ['OLLCP 15', "R U R' U' M' U R U' Rw'"],
  ['OLLCP 16', "L' U' L U M' U' L' U Lw"],
];

function ollPattern(cube: Cube, ring: Ring, turn: number): string {
  const s = cube.state;
  const top = s[ring.topFace * 9 + 4];
  const rows = [...ring.rows.slice(turn), ...ring.rows.slice(0, turn)];
  return rows.map(row => [row.left, row.edge, row.right].map(i => Number(s[i] === top)).join('')).join(' ');
}

let ollBank: Map<string, StoredOLLAlg[]> | undefined;
let canonicalIdByPattern: Map<string, string> | undefined;

function getOLLBank() {
  if (ollBank && canonicalIdByPattern) return { bank: ollBank, ids: canonicalIdByPattern };
  ollBank = new Map<string, StoredOLLAlg[]>();
  canonicalIdByPattern = new Map<string, string>();
  const base = new Cube(3).applyMove('z2');

  // Map every 12-sticker OLL pattern (across all 4 U rotations) to its official OLL case id
  const ollItems: LLCase[] = LL_CASES.filter(c => c.kind === 'oll');
  for (const item of ollItems) {
    const start = base.clone().applyMoves(invert(item.algorithm));
    const ring = recognizePLL(start.state);
    for (let t = 0; t < 4; t++) {
      canonicalIdByPattern.set(ollPattern(start, ring, t), item.id);
    }
  }

  const seenPermKey = new Map<string, Set<string>>();

  const registerAlg = (fallbackId: string, rawMoves: string[]) => {
    const algorithm = simplify(rawMoves);
    if (!algorithm.length || algorithm.length > 16) return;
    let start: Cube;
    try {
      start = base.clone().applyMoves(invert(algorithm));
    } catch {
      return;
    }
    const ring = recognizePLL(start.state);
    if (!ring.f2lSolved || ring.ollSolved) return;
    const after = start.clone().applyMoves(algorithm);
    const afterRing = recognizePLL(after.state);
    if (!afterRing.f2lSolved || !afterRing.ollSolved) return;

    const sig = ollPattern(start, ring, 0);
    const officialId = canonicalIdByPattern!.get(sig) ?? fallbackId;

    // Deduplicate algorithms that produce the exact same cube transition (keep shorter one)
    const outcomeKey = start.toString();
    let seen = seenPermKey.get(sig);
    if (!seen) {
      seen = new Set();
      seenPermKey.set(sig, seen);
    }
    if (seen.has(outcomeKey)) {
      const list = ollBank!.get(sig)!;
      const idx = list.findIndex(x => base.clone().applyMoves(invert(x.algorithm)).toString() === outcomeKey);
      if (idx >= 0 && algorithm.length < list[idx]!.algorithm.length) {
        list[idx] = { id: officialId, algorithm };
      }
      return;
    }
    seen.add(outcomeKey);
    const list = ollBank!.get(sig) ?? [];
    list.push({ id: officialId, algorithm });
    list.sort((a, b) => a.algorithm.length - b.algorithm.length);
    ollBank!.set(sig, list);
  };

  // 1. Register all 57 official OLLs + their L/R mirrors
  for (const item of ollItems) {
    registerAlg(item.id, item.algorithm);
    registerAlg(item.id, item.algorithm.map(mirrorMoveLR));
  }
  // 2. Register curated COLL & OLLCP alternates + their L/R mirrors
  for (const [name, algStr] of EXTRA_OLL_COLL_ALGS) {
    const moves = algStr.split(' ');
    registerAlg(name, moves);
    registerAlg(name, moves.map(mirrorMoveLR));
  }

  return { bank: ollBank, ids: canonicalIdByPattern };
}

/**
 * Return multiple verified 1-Look OLL / COLL / OLLCP variants for the current cube.
 * Different variants orient the last layer identically while yielding distinct PLL
 * permutations, dramatically raising PLL-skip (1LLL) and short-EPLL rates.
 */
export function findOLLVariants(cube: Cube, maxVariants = 5): OLLVariant[] {
  const ring = recognizePLL(cube.state);
  if (!ring.f2lSolved || ring.ollSolved) return [];

  const { bank } = getOLLBank();
  const face = (n: number) => FACE_NAMES[n] as 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
  const [front, right, back, left] = ring.sides;
  const frame = {
    U: face(ring.topFace),
    R: face(right!),
    F: face(front!),
    D: face((ring.topFace + 3) % 6),
    L: face(left!),
    B: face(back!),
  };

  const results: OLLVariant[] = [];
  const seenMoves = new Set<string>();

  for (let turn = 0; turn < 4; turn++) {
    const list = bank.get(ollPattern(cube, ring, turn));
    if (!list) continue;
    const setup = topTurn(frame.U, turn);
    for (const entry of list) {
      const algorithm = entry.algorithm.map(m => viewMove(m, frame));
      const moves = simplify([...setup, ...algorithm]);
      const key = moves.join(' ');
      if (seenMoves.has(key)) continue;
      seenMoves.add(key);
      results.push({ id: entry.id, moves, setup, algorithm });
    }
  }

  return results
    .sort((a, b) => a.moves.length - b.moves.length)
    .slice(0, maxVariants);
}

export function ollVariantBankStats(): { patterns: number; algorithms: number } {
  const { bank } = getOLLBank();
  let algorithms = 0;
  for (const list of bank.values()) algorithms += list.length;
  return { patterns: bank.size, algorithms };
}
