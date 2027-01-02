import type { Move } from '@rubik/engine';
import type { Cube } from '@rubik/engine';

export const WCA_SCRAMBLE_GEN_VERSION: 2;
export function defaultGenVersionForSize(size: number): 1 | 2;
export function wcaScrambleCandidate(seed: string, size: number, k: number, genVersion?: number, j?: number): Move[];
export function wcaScrambleAt(seed: string, size: number, k?: number): Move[];
export function scrambleForVersion(seed: string, size: number, k?: number, genVersion?: number): Move[];
export function solve2x2OptimalLength(cube: Cube): number;
