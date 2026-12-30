import { Cube, FACE_NAMES, invert, isSolved, simplify } from '@rubik/engine';
import { viewMove } from '@rubik/renderer';
import { LL_CASES } from './ll-cases';
import type { LLCase } from './ll-cases';
import { recognizeLLCase } from './ll-trainer';
import { topTurn } from './oll';
import { recognizePLL } from './pll';

type FaceName = 'U' | 'R' | 'F' | 'D' | 'L' | 'B';

export interface PLLVariant {
  id: string;
  moves: string[];
}

// Standard speedcubing 1-look PLL alternate algorithms (canonical U-top, F-front frame).
// Every candidate is mapped to the cube's actual center frame and verified by Cube replay.
const EXTRA_PLL_ALGS: readonly [string, string][] = [
  ['PLL Ua', "M2 U M U2 M' U M2"],
  ['PLL Ua', "R U' R U R U R U' R' U' R2"],
  ['PLL Ua', "R2 U' R' U' R U R U R U' R"],
  ['PLL Ub', "M2 U' M U2 M' U' M2"],
  ['PLL Ub', "R2 U R U R' U' R' U' R' U R'"],
  ['PLL Ub', "R' U R' U' R' U' R' U R U R2"],
  ['PLL H', "M2 U M2 U2 M2 U M2"],
  ['PLL H', "R2 U2 R U2 R2 U2 R2 U2 R U2 R2"],
  ['PLL Z', "M' U' M2 U' M2 U' M' U2 M2"],
  ['PLL Z', "M2 U M2 U M' U2 M2 U2 M'"],
  ['PLL T', "R U R' U' R' F R2 U' R' U' R U R' F'"],
  ['PLL T', "L' U' L U L F' L2 U L U L' U' L F"],
  ['PLL Jb', "R U R' F' R U R' U' R' F R2 U' R'"],
  ['PLL Ja', "L' U' L F L' U' L U L F' L2 U L"],
  ['PLL Ja', "R' U L' U2 R U' R' U2 R L"],
  ['PLL F', "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R"],
  ['PLL Y', "F R U' R' U' R U R' F' R U R' U' R' F R F'"],
  ['PLL V', "R' U R' U' y R' F' R2 U' R' U R' F R F y'"],
  ['PLL Aa', "R' F R' B2 R F' R' B2 R2"],
  ['PLL Ab', "R B' R F2 R' B R F2 R2"],
  ['PLL Ra', "R U' R' U' R U R D R' U' R D' R' U2 R'"],
  ['PLL Rb', "R' U2 R U2 R' F R U R' U' R' F' R2"],
  ['PLL Na', "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'"],
  ['PLL Nb', "R' U R U' R' F' U' F R U R' F R' F' R U' R"],
];

function mapAlgToFrame(alg: readonly string[], topFace: number, sides: readonly number[]): string[] {
  const [front, right, back, left] = sides;
  const faces: Record<FaceName, FaceName> = {
    U: FACE_NAMES[topFace] as FaceName,
    R: FACE_NAMES[right!] as FaceName,
    F: FACE_NAMES[front!] as FaceName,
    D: FACE_NAMES[(topFace + 3) % 6] as FaceName,
    L: FACE_NAMES[left!] as FaceName,
    B: FACE_NAMES[back!] as FaceName,
  };
  return alg.map(m => viewMove(m, faces));
}

/**
 * Find replay-verified 1-look PLL variants for `cube`.
 * Passing `filterCaseId` restricts the scan to that recognized PLL case (~0.25 ms).
 */
export function findPLLVariants(
  cube: Cube,
  options?: { filterCaseId?: string; maxResults?: number },
): PLLVariant[] {
  const rec = recognizePLL(cube.state, 0, 2);
  if (!rec.f2lSolved || !rec.ollSolved || rec.phase === 'done' || rec.phase === 'auf') return [];
  const found: PLLVariant[] = [];
  const seen = new Set<string>();
  const topName = FACE_NAMES[rec.topFace]!;
  const maxResults = options?.maxResults ?? 24;

  const direct = recognizeLLCase(cube);
  if (direct && direct.item.kind === 'pll') {
    const moves = simplify(direct.moves);
    if (moves.length && cube.clone().applyMoves(moves).isSolved()) {
      seen.add(moves.join(' '));
      found.push({ id: direct.item.id, moves });
    }
  }
  const caseFilter = options?.filterCaseId;
  for (const [id, raw] of EXTRA_PLL_ALGS) {
    if (caseFilter && id !== caseFilter) continue;
    const tokens = raw.split(' ');
    for (let rot = 0; rot < 4; rot++) {
      const rotatedSides = [
        rec.sides[rot]!,
        rec.sides[(rot + 1) % 4]!,
        rec.sides[(rot + 2) % 4]!,
        rec.sides[(rot + 3) % 4]!,
      ];
      let mapped: string[];
      try {
        mapped = mapAlgToFrame(tokens, rec.topFace, rotatedSides);
      } catch {
        continue;
      }
      for (let pre = 0; pre < 4; pre++) {
        const preMoves = topTurn(topName, pre);
        const mid = cube.clone().applyMoves([...preMoves, ...mapped]);
        if (isSolved(mid.state, 3)) {
          const moves = simplify([...preMoves, ...mapped]);
          const key = moves.join(' ');
          if (moves.length && !seen.has(key) && cube.clone().applyMoves(moves).isSolved()) {
            seen.add(key);
            found.push({ id, moves });
          }
          continue;
        }
        for (let post = 1; post < 4; post++) {
          const postMoves = topTurn(topName, post);
          if (mid.clone().applyMoves(postMoves).isSolved()) {
            const moves = simplify([...preMoves, ...mapped, ...postMoves]);
            const key = moves.join(' ');
            if (moves.length && !seen.has(key) && cube.clone().applyMoves(moves).isSolved()) {
              seen.add(key);
              found.push({ id, moves });
            }
            break;
          }
        }
      }
    }
  }
  found.sort((a, b) => a.moves.length - b.moves.length);
  return found.slice(0, maxResults);
}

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

// Mirror a move across the F-B plane so every OLL/COLL/ZBLL algorithm also yields
// a valid F/B-mirrored and 180-degree rotated single-algorithm variant.
function mirrorMoveFB(move: string): string {
  const m = move.match(/^([URFDLBMESxyz])(w)?(['2])?$/);
  if (!m) return move;
  const [, face, wide = '', suf = ''] = m;
  const mapFace: Record<string, string> = {
    R: 'R', L: 'L', U: 'U', D: 'D', F: 'B', B: 'F',
    M: 'M', E: 'E', S: 'S', x: 'x', y: 'y', z: 'z',
  };
  const flipDir = face !== 'S' && face !== 'z';
  const newSuf = !flipDir || suf === '2' ? suf : (suf === "'" ? '' : "'");
  return (mapFace[face!] ?? face!) + wide + newSuf;
}

// Curated single-algorithm COLL, OLLCP, and ZBLL-lite triggers (<= 15 moves each, never OLL+PLL concatenations).
// Every algorithm and its symmetries/inverses are self-verified via Cube replay during lazy initialization.
const EXTRA_OLL_COLL_ALGS: readonly [string, string][] = [
  // Niklas & Sune / Anti-Sune COLL & ZBLL
  ['COLL Sune-1', "R U' L' U R' U' L"],
  ['COLL Sune-2', "L' U R U' L U R'"],
  ['COLL Sune-3', "R' U2 R U2 R' F R F'"],
  ['COLL Sune-4', "R U2 R' U2 R' F R F'"],
  ['COLL Sune-5', "L' U2 L U2 L F' L' F"],
  ['COLL Sune-6', "R U R' U R U' R D R' U' R D' R2"],
  ['COLL Sune-7', "R' U' R U' R' U2 R"],
  ['COLL Sune-8', "R' U2 R U R' U R"],
  ['ZBLL AS-1', "R U2 R' U' R U' R'"],
  ['ZBLL AS-2', "R' U' R U' R' U R U' R' U2 R"],
  ['ZBLL AS-3', "R U R' U R U' R' U R U2 R'"],
  ['ZBLL AS-4', "R U2 R' U2 R' F R2 U' R' U' R U R' F'"],
  ['ZBLL AS-5', "R' F R U R' U' R' F' R2 U' R' U2 R"],
  ['ZBLL AS-6', "R U' R' U2 R U' R' U2 R' D' R U R' D R"],
  // H-COLL & ZBLL
  ['COLL H-1', "F R U R' U' R U R' U' R U R' U' F'"],
  ['COLL H-2', "F R U' R' U R U2 R' U' R U R' U' F'"],
  ['COLL H-3', "R U R' U R U' R' U R U2 R'"],
  ['COLL H-4', "R U2 R' U' R U R' U' R U' R'"],
  ['ZBLL H-3', "R U R' U R U2 R' U' R U2 R' U' R U' R'"],
  ['ZBLL H-4', "R' U2 R U R' U R U R U R' U R U2 R'"],
  // Pi-COLL & ZBLL
  ['COLL Pi-1', "F U R U' R' U R U' R' F'"],
  ['COLL Pi-2', "R U2 R' U' R U R' U2 R' F R F'"],
  ['COLL Pi-3', "R' F2 R U2 R U2 R' F2 U' R U' R'"],
  ['COLL Pi-4', "R U R' U' R' F R2 U R' U' R U R' U' F'"],
  ['COLL Pi-5', "R' U' F' R U R' U' R' F R2 U2 R' U2 R"],
  ['COLL Pi-6', "R U2 R2 U' R2 U' R2 U2 R"],
  ['ZBLL Pi-5', "R U2 R' U' R U' R2 U2 R U R' U R"],
  ['ZBLL Pi-6', "R' U2 R U R' U R2 U2 R' U' R U' R'"],
  ['ZBLL Pi-7', "R U R' U R U2 R2 U' R U' R' U2 R"],
  // U-COLL & ZBLL
  ['COLL U-1', "R2 D' R U2 R' D R U2 R"],
  ['COLL U-2', "R2 D R' U2 R D' R' U2 R'"],
  ['COLL U-3', "R' U' R U' R' U2 R2 U R' U R U2 R'"],
  ['COLL U-4', "F R U' R' U R U R' U R U' R' F'"],
  ['ZBLL U-6', "R U R' U R U' R' U2 R' D' R U2 R' D R2"],
  ['ZBLL U-7', "R' U' R U' R' U R U2 R D R' U2 R D' R2"],
  // T-COLL & ZBLL
  ['COLL T-1', "R' U R U2 R' L' U R U' L"],
  ['COLL T-2', "R U2 R' U' R U' R2 U2 R U R' U R"],
  ['COLL T-3', "F R U R' U' R U' R' U' R U R' F'"],
  ['COLL T-4', "Rw U R' U' Rw' F R F'"],
  ['ZBLL T-5', "R U R' U' R' F R2 U' R' U2 R U R' F'"],
  ['ZBLL T-6', "R' U' R U R B' R2 U R U2 R' U' R B"],
  // L-COLL & ZBLL
  ['COLL L-1', "R U2 R D R' U2 R D' R2"],
  ['COLL L-2', "R' U2 R' D' R U2 R' D R2"],
  ['COLL L-3', "R' F' R U R' U' R' F R2 U' R' U2 R"],
  ['COLL L-4', "F' Rw U R' U' Rw' F R"],
  ['COLL L-5', "R U2 R' U' R U R' U' R U R' U' R U' R'"],
  ['ZBLL L-6', "R U R' U R U' R' U R U' R' U R U2 R'"],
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
  ['OLLCP 17', "F R U' R' U' R U R' F'"],
  ['OLLCP 18', "R U R' U' R' F R F'"],
  ['OLLCP 19', "R' U' R' F R F' U R"],
  ['OLLCP 20', "R U2 R2 F R F' R U2 R'"],
  ['OLLCP 21', "R' U2 R2 B' R' B R' U2 R"],
  ['OLLCP 22', "F R U R' U' R U R' U' F'"],
  ['OLLCP 23', "R U R' U' M' U R U' Rw'"],
  ['OLLCP 24', "Rw U R' U R U2 Rw'"],
  ['OLLCP 25', "Rw' U' R U' R' U2 Rw"],
  ['OLLCP 26', "R' F R U R' F' R F U' F'"],
  ['OLLCP 27', "R B' R' U' R B R' B' U B"],
  ['OLLCP 28', "R U R' U R U' R' U' R' F R F'"],
  ['OLLCP 29', "L' U' L U' L' U L U L F' L' F"],
  ['OLLCP 30', "R' U' R U' R' U R U R B' R' B"],
  ['OLLCP 31', "R U2 R' U' R U' R' U' R' F R F'"],
  ['OLLCP 32', "F U R U' R2 F' R U R U' R'"],
  // Expanded single-algorithm ZBLL / 2GLL / COLL / OLLCP triggers (<= 15 moves, verified on Cube)
  // 2GLL & Sune/AS ZBLL
  ['ZBLL 2G-S1', "R U R' U R U2 R' U' R U2 R' U' R U' R'"],
  ['ZBLL 2G-S2', "R U2 R' U' R U' R' U R U R' U R U2 R'"],
  ['ZBLL 2G-S3', "R U R' U R U2 R2 U' R2 U' R2 U2 R"],
  ['ZBLL 2G-S4', "R' U2 R2 U R2 U R2 U2 R' U' R U' R'"],
  ['ZBLL 2G-S5', "R U2 R' U2 R' U' R U R U' R' U2 R' U2 R"],
  ['ZBLL 2G-S6', "R' U' R U' R' U2 R2 U R' U R U2 R'"],
  ['ZBLL S-6', "R U R' U R U' R' U' R' F R2 U' R' U' R U R' F'"],
  ['ZBLL S-7', "R U' R' U' R U R D R' U R D' R2"],
  ['ZBLL S-8', "R U R' U' R' F R F' R' U' R U' R' U2 R"],
  ['ZBLL S-9', "R U2 R' U' R U' R' F R U R' U' F'"],
  ['ZBLL S-10', "R' U2 R U R' U R F R U R' U' F'"],
  ['ZBLL S-11', "R U R' U R U2 R' F' L' U' L U F"],
  ['ZBLL S-12', "R' U' R U' R' U2 R F R U R' U' F'"],
  ['ZBLL S-13', "R U2 R' U' R U' R2 F' R U R U' R' F"],
  ['ZBLL S-14', "R U R' F' R U R' U' R' F R U' R' U2 R"],
  ['ZBLL S-15', "R U' L' U R' U' L U R U R' U R U2 R'"],
  ['ZBLL S-16', "R U' L' U R' U L U' L' U2 L"],
  ['ZBLL S-17', "R' F R U R' U' R' F' R2 U' R' U R U' R'"],
  ['ZBLL S-18', "R U R2 U' R2 U' R2 U2 R2 U' R' U R U2 R'"],
  // T-ZBLL & COLL
  ['ZBLL T-7', "R U R' U' R U' R' U2 R U' R' U2 R U R'"],
  ['ZBLL T-8', "R' U' R U R' U R U2 R' U R U2 R' U' R"],
  ['ZBLL T-9', "R U2 R' U' R U' R2 U' R U' R' U2 R"],
  ['ZBLL T-10', "R' U2 R U R' U R2 U R' U R U2 R'"],
  ['ZBLL T-11', "F R U' R' U R U2 R' U' R U R' U' F'"],
  ['ZBLL T-12', "R U R' U R U2 R' U R' U' R U' R' U2 R"],
  ['ZBLL T-13', "R U2 R' U' R U' R' U' R' U2 R U R' U R"],
  ['ZBLL T-14', "R' U R U2 R' U' R U2 R' U' R U' R' U R"],
  ['ZBLL T-15', "R U' R' U2 R U R' U2 R U R' U R U' R'"],
  ['ZBLL T-16', "R U R D R' U' R D' R' U2 R' U' R U' R'"],
  ['ZBLL T-17', "R' U' R' D' R U R' D R U2 R U R' U R"],
  ['ZBLL T-18', "F R U R' U' R' F' R U R U' R'"],
  ['ZBLL T-19', "R U R' U' R' F R2 U R' U' F'"],
  ['ZBLL T-20', "R' F' R U R' U' R' F R2 U' R' U2 R"],
  // U-ZBLL & COLL
  ['ZBLL U-8', "R U2 R' U' R U' R2 U2 R U R' U R"],
  ['ZBLL U-9', "R' U2 R U R' U R2 U2 R' U' R U' R'"],
  ['ZBLL U-10', "R U R' U R U2 R' U' R' U' R U' R' U2 R"],
  ['ZBLL U-11', "R' U' R U' R' U2 R U R U R' U R U2 R'"],
  ['ZBLL U-12', "R U R' U' R U' R' U2 R U' R' U2 R U R'"],
  ['ZBLL U-13', "R U2 R' U' R U R' U' R U R' U' R U' R'"],
  ['ZBLL U-14', "R2 D' R U' R' D R U R U' R' U' R"],
  ['ZBLL U-15', "R2 D R' U R D' R' U' R' U R U R'"],
  ['ZBLL U-16', "R' U' R U' R' U R U' R' U R U' R' U2 R"],
  ['ZBLL U-17', "R U R' U R U' R' U R U' R' U R U2 R'"],
  ['ZBLL U-18', "R' U2 R F U' R' U R U F' R' U R"],
  ['ZBLL U-19', "F R U' R' U R U R' U R U' R' F'"],
  ['ZBLL U-20', "R U R' U' R' F R2 U' R' U' R U R' F'"],
  // L-ZBLL & COLL
  ['ZBLL L-7', "R U R' U R U' R' U R U' R' U R U2 R'"],
  ['ZBLL L-8', "R' U' R U' R' U R U' R' U R U' R' U2 R"],
  ['ZBLL L-9', "R U2 R' U' R U R' U' R U' R'"],
  ['ZBLL L-10', "R' U2 R U R' U' R U R' U R"],
  ['ZBLL L-11', "R U R' U' R U' R' U' R U R' U R U2 R'"],
  ['ZBLL L-12', "R' U' R U R' U R U R' U' R U' R' U2 R"],
  ['ZBLL L-13', "R' U2 R U R' U' R U2 R' U' R U' R' U2 R"],
  ['ZBLL L-14', "R U2 R' U' R U R' U2 R U R' U R U2 R'"],
  ['ZBLL L-15', "R U2 R D R' U R D' R' U' R' U2 R"],
  ['ZBLL L-16', "R' U2 R' D' R U' R' D R U R U2 R'"],
  ['ZBLL L-17', "R' F' R U R' U' R' F R U R U' R'"],
  ['ZBLL L-18', "R U R' F' R U R' U' R' F R2 U' R'"],
  // Pi-ZBLL & COLL
  ['ZBLL Pi-8', "R U2 R2 U' R2 U' R2 U2 R"],
  ['ZBLL Pi-9', "R' U2 R2 U R2 U R2 U2 R'"],
  ['ZBLL Pi-10', "R U R' U' R' F R2 U R' U' R U R' U' F'"],
  ['ZBLL Pi-11', "R U2 R' U' R U R' U2 R' F R F'"],
  ['ZBLL Pi-12', "R' U2 R U R' U' R U2 R B' R' B"],
  ['ZBLL Pi-13', "R U R' U R U2 R' U' R U R' U R U2 R'"],
  ['ZBLL Pi-14', "R' U' R U' R' U2 R U R' U' R U' R' U2 R"],
  ['ZBLL Pi-15', "F U R U' R' U R U2 R' U' R U R' F'"],
  ['ZBLL Pi-16', "R U R' U R U' R' U2 R' F R F'"],
  ['ZBLL Pi-17', "R' U' R U' R' U R U2 R B' R' B"],
  ['ZBLL Pi-18', "R U2 R' U' R U' R' U' R U2 R' U' R U' R'"],
  // H-ZBLL & COLL
  ['ZBLL H-5', "R U2 R' U' R U R' U' R U' R'"],
  ['ZBLL H-6', "R' U2 R U R' U' R U R' U R"],
  ['ZBLL H-7', "R U R' U R U' R' U R U2 R'"],
  ['ZBLL H-8', "R' U' R U' R' U R U' R' U2 R"],
  ['ZBLL H-9', "F R U R' U' R U R' U' R U R' U' F'"],
  ['ZBLL H-10', "R U2 R' U' R U R' U' R U R' U' R U' R'"],
  ['ZBLL H-11', "R U R' U R U2 R' U R U2 R' U' R U' R'"],
  ['ZBLL H-12', "R' U' R U' R' U2 R U' R' U2 R U R' U R"],
  ['ZBLL H-13', "R U R' U R U2 R' U2 R U2 R' U' R U' R'"],
  // OLLCP & 1LLL non-cross short triggers (6-13 moves)
  ['OLLCP 33', "F R U R' U' F' U F R U R' U' F'"],
  ['OLLCP 34', "F U R U' R' F' U' F R U R' U' F'"],
  ['OLLCP 35', "R U R' U' R' F R F' U R U R' U' R' F R F'"],
  ['OLLCP 36', "R U2 R' U' R U' R' U R' F R F'"],
  ['OLLCP 37', "R' U2 R U R' U R U' R B' R' B"],
  ['OLLCP 38', "R U R' U R U2 R' U' F R U R' U' F'"],
  ['OLLCP 39', "F R U R' U' S R U R' U' Fw'"],
  ['OLLCP 40', "R U R' U' B' R' F R F' B"],
  ['OLLCP 41', "Rw U R' U' M U R U' R'"],
  ['OLLCP 42', "R U R' U' M' U R U' Rw'"],
  ['OLLCP 43', "Rw U2 R' U' R U' Rw'"],
  ['OLLCP 44', "Rw' U2 R U R' U Rw"],
  ['OLLCP 45', "Rw' U' R U' R' U2 Rw"],
  ['OLLCP 46', "Rw U R' U R U2 Rw'"],
  ['OLLCP 47', "Rw U R' U R U' R' U R U2 Rw'"],
  ['OLLCP 48', "Rw' U' R U' R' U R U' R' U2 Rw"],
  ['OLLCP 49', "Rw U2 R' U' R U R' U' R U' Rw'"],
  ['OLLCP 50', "Rw' U2 R U R' U' R U R' U Rw"],
  ['OLLCP 51', "F R U R' U' R U' R' U' R U R' F'"],
  ['OLLCP 52', "F' L' U' L U L' U L U L' U' L F"],
  ['OLLCP 53', "R' F R U R' U' F' U R"],
  ['OLLCP 54', "R U R' U R' F R F' R U2 R'"],
  ['OLLCP 55', "R' U' R U' R B' R' B R' U2 R"],
  ['OLLCP 56', "R U R' U' R' F R2 U R' U' F'"],
  ['OLLCP 57', "R U2 R2 F R F' U2 R' F R F'"],
  ['OLLCP 58', "F R' F' R U R U' R'"],
  ['OLLCP 59', "F' L F L' U' L' U L"],
  ['OLLCP 60', "R' F R F' U' F' U F"],
  ['OLLCP 61', "R U R' U' R' F R F'"],
  ['OLLCP 62', "R U2 R' F R' F' R2 U2 R'"],
  ['OLLCP 63', "R' F R2 B' R2 F' R2 B R'"],
  ['OLLCP 64', "R B' R2 F R2 B R2 F' R"],
  ['OLLCP 65', "R U R' U R U' R' U' R' F R F'"],
  ['OLLCP 66', "R' U' R U' R' U R U R B' R' B"],
  ['OLLCP 67', "M U R U R' U' M' R' F R F'"],
  ['OLLCP 68', "M U R U R' U' M2 U R U' Rw'"],
  ['OLLCP 69', "F R U R' U' R F' Rw U R' U' Rw'"],
  ['OLLCP 70', "Rw U R' U' Rw' R U R U' R'"],
  ['OLLCP 71', "R U R' U' R U' R' F' U' F R U R'"],
  ['OLLCP 72', "F U R U' R' U R U' R' F'"],
  ['OLLCP 73', "R' F R U R' F' R F U' F'"],
  ['OLLCP 74', "L F' L' U' L F L' F' U F"],
  ['OLLCP 75', "R U2 R' U' R U' R' U R U R' U' R' F R F'"],
  ['OLLCP 76', "F R U' R' U' R U R' F'"],
  ['OLLCP 77', "R' U' R U' R' U2 R F R U R' U' F'"],
  ['OLLCP 78', "R U R' U R U2 R' F R U R' U' F'"],
  ['OLLCP 79', "R U R' U' R' F R F' U R U R' U R U2 R'"],
  ['OLLCP 80', "R' U' R' F R F' U R"],
  ['OLLCP 81', "R U R B' R' B U' R'"],
  ['OLLCP 82', "F' U' L' U L U' L' U L F"],
  ['OLLCP 83', "R' U' F R' F' R U R"],
  ['OLLCP 84', "R U B' R B R' U' R'"],
  ['OLLCP 85', "R U R' U' B' R' F R F' B"],
  ['OLLCP 86', "R' F R F' R' F R F' R U R' U' R U R'"],
  ['OLLCP 87', "Rw U' Rw' U' Rw U Rw' F' U F"],
  ['OLLCP 88', "Rw' U Rw U Rw' U' Rw F U' F'"],
  ['OLLCP 89', "Rw U R' U R U2 Rw'"],
  ['OLLCP 90', "F R U R' U' F' R' U' R U' R' U2 R"],
];

function ollPattern(cube: Cube, ring: Ring, turn: number): string {
  const s = cube.state;
  const top = s[ring.topFace * 9 + 4];
  const rows = [...ring.rows.slice(turn), ...ring.rows.slice(0, turn)];
  return rows.map(row => [row.left, row.edge, row.right].map(i => Number(s[i] === top)).join('')).join(' ');
}

/**
 * Rotation- and hold-invariant full Last Layer state key (exact OLL + PLL + AUF signature)
 * for O(1) verified single-algorithm 1LLL lookup across all 24 cube holds.
 */
function fullLLKey(cube: Cube, ring: Ring, turn: number): string {
  const s = cube.state;
  const topColor = s[ring.topFace * 9 + 4]!;
  const sideColors = [
    s[ring.sides[turn]! * 9 + 4]!,
    s[ring.sides[(turn + 1) % 4]! * 9 + 4]!,
    s[ring.sides[(turn + 2) % 4]! * 9 + 4]!,
    s[ring.sides[(turn + 3) % 4]! * 9 + 4]!,
  ];
  const encode = (c: number) => {
    if (c === topColor) return '4';
    if (c === sideColors[0]) return '0';
    if (c === sideColors[1]) return '1';
    if (c === sideColors[2]) return '2';
    if (c === sideColors[3]) return '3';
    return '5';
  };
  const rows = [...ring.rows.slice(turn), ...ring.rows.slice(0, turn)];
  let out = '';
  for (let r = 0; r < 4; r++) {
    const row = rows[r]!;
    out += encode(s[row.left]!) + encode(s[row.edge]!) + encode(s[row.right]!);
  }
  return out;
}

let ollBank: Map<string, StoredOLLAlg[]> | undefined;
let standardOllBank: Map<string, StoredOLLAlg[]> | undefined;
let oneLLLBank: Map<string, StoredOLLAlg> | undefined;
let canonicalIdByPattern: Map<string, string> | undefined;

function getOLLBank() {
  if (ollBank && standardOllBank && oneLLLBank && canonicalIdByPattern) {
    return { bank: ollBank, standardBank: standardOllBank, oneLLL: oneLLLBank, ids: canonicalIdByPattern };
  }
  ollBank = new Map<string, StoredOLLAlg[]>();
  standardOllBank = new Map<string, StoredOLLAlg[]>();
  oneLLLBank = new Map<string, StoredOLLAlg>();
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
    const sig = ollPattern(start, ring, 0);
    const alg = simplify(item.algorithm);
    if (alg.length) {
      const list = standardOllBank.get(sig) ?? [];
      if (!list.some(x => x.algorithm.join(' ') === alg.join(' '))) {
        list.push({ id: item.id, algorithm: alg });
        list.sort((a, b) => a.algorithm.length - b.algorithm.length);
        standardOllBank.set(sig, list);
      }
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

    // Register into O(1) direct 1LLL lookup table across all 4 post-AUF offsets (0, U, U2, U').
    // Every entry is ONE single verified algorithm (+ optional AUF), never OLL+PLL concatenated!
    for (let post = 0; post < 4; post++) {
      const postMoves = topTurn('U', post);
      const algWithAuf = post ? simplify([...algorithm, ...postMoves]) : algorithm;
      if (!algWithAuf.length || algWithAuf.length > 16) continue;
      const startPost = post ? base.clone().applyMoves(invert(algWithAuf)) : start;
      const ringPost = post ? recognizePLL(startPost.state) : ring;
      if (!ringPost.f2lSolved || ringPost.ollSolved) continue;
      const llKey = fullLLKey(startPost, ringPost, 0);
      const existing = oneLLLBank!.get(llKey);
      if (!existing || algWithAuf.length < existing.algorithm.length) {
        oneLLLBank!.set(llKey, { id: officialId, algorithm: algWithAuf });
      }
    }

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

  const registerSymmetries = (id: string, moves: string[]) => {
    const lr = moves.map(mirrorMoveLR);
    const fb = moves.map(mirrorMoveFB);
    const rot180 = lr.map(mirrorMoveFB);
    for (const variant of [moves, lr, fb, rot180]) {
      registerAlg(id, variant);
      try {
        registerAlg(id, invert(variant));
      } catch { /* skip non-invertible edge token if any */ }
    }
  };

  // 1. Register all 57 official OLLs + LR/FB mirrors + 180 rotations + inverses
  for (const item of ollItems) {
    registerSymmetries(item.id, item.algorithm);
  }
  // 2. Register curated COLL / OLLCP / ZBLL single-algorithm variants + symmetries + inverses
  for (const [name, algStr] of EXTRA_OLL_COLL_ALGS) {
    registerSymmetries(name, algStr.split(' '));
  }

  return { bank: ollBank, standardBank: standardOllBank, oneLLL: oneLLLBank, ids: canonicalIdByPattern };
}

function queryOLLBank(cube: Cube, bank: Map<string, StoredOLLAlg[]>, maxVariants: number): OLLVariant[] {
  const ring = recognizePLL(cube.state);
  if (!ring.f2lSolved || ring.ollSolved) return [];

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
    const take = Math.min(list.length, maxVariants);
    for (let i = 0; i < take; i++) {
      const entry = list[i]!;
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

/**
 * Return multiple verified 1-Look OLL / COLL / OLLCP variants for the current cube.
 * Different variants orient the last layer identically while yielding distinct PLL
 * permutations, dramatically raising PLL-skip (1LLL) and short-EPLL rates.
 */
export function findOLLVariants(cube: Cube, maxVariants = 5): OLLVariant[] {
  return queryOLLBank(cube, getOLLBank().bank, maxVariants);
}

/**
 * Return ONLY canonical 57-case 1-Look OLL algorithms (no COLL / OLLCP / ZBLL / mirror hunting)
 * for strict Two-Look Last Layer (2LLL: 1-look OLL -> 1-look PLL) mode.
 */
export function findStandardOLLVariants(cube: Cube, maxVariants = 4): OLLVariant[] {
  return queryOLLBank(cube, getOLLBank().standardBank, maxVariants);
}

/**
 * O(1) lookup for a verified single-algorithm 1LLL solution (+ pre/post AUF if needed, <= 16 moves,
 * never OLL+PLL concatenated) across all 24 cube holds.
 */
export function findOneLLL(cube: Cube): { id: string; moves: string[] } | undefined {
  const ring = recognizePLL(cube.state);
  if (!ring.f2lSolved || ring.ollSolved) return undefined;
  const { oneLLL } = getOLLBank();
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

  let best: { id: string; moves: string[] } | undefined;
  for (let turn = 0; turn < 4; turn++) {
    const entry = oneLLL.get(fullLLKey(cube, ring, turn));
    if (!entry) continue;
    const setup = topTurn(frame.U, turn);
    const mapped = entry.algorithm.map(m => viewMove(m, frame));
    const moves = simplify([...setup, ...mapped]);
    if (!moves.length || moves.length > 16) continue;
    if (best && moves.length >= best.moves.length) continue;
    if (cube.clone().applyMoves(moves).isSolved()) {
      best = { id: entry.id, moves };
    }
  }
  return best;
}

export function ollVariantBankStats(): { patterns: number; algorithms: number; oneLLLCount: number } {
  const { bank, oneLLL } = getOLLBank();
  let algorithms = 0;
  for (const list of bank.values()) algorithms += list.length;
  return { patterns: bank.size, algorithms, oneLLLCount: oneLLL.size };
}
