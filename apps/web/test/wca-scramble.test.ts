import { Cube, ENGINE_VERSION, invert, parseMoves, scrambleAt } from '@rubik/engine';
import { CubeController } from '@rubik/controller';
import type { CubeDisplay } from '@rubik/controller';
import { SolveTimer, validateHistoryBackup } from '@rubik/timer';
import { describe, expect, it } from 'vitest';
import {
  defaultGenVersionForSize,
  scrambleForVersion,
  solve2x2OptimalLength,
  WCA_SCRAMBLE_GEN_VERSION,
  wcaScrambleAt,
  wcaScrambleCandidate,
} from '../../../shared/wca-scramble.mjs';
import { generateCFOPRunScramble } from '../src/coach/cfop-run';
import { generateLiveCrossScramble } from '../src/coach/live-scrambles';
import { buildLivePlanWithAlts } from '../src/coach/live-plan';
import { joinFullRunTurns, matchesCFOPProfile, shouldJoinFullRunTurns } from '../src/coach/live-route';
import type { LiveRequest } from '../src/coach/live-route';

function makeMockView(): CubeDisplay & { state: Uint8Array | null; size: number } {
  let state: Uint8Array | null = null;
  let size = 3;
  return {
    get state() { return state; },
    get size() { return size; },
    isAnimating: false,
    setSize(n: number) { size = n; },
    setState(s: Uint8Array) { state = s.slice(); },
    enqueueMove(_m: string, s: Uint8Array) { state = s.slice(); },
    enqueueMoves(moves) { const last = moves.at(-1); if (last) state = last.stateAfter.slice(); },
    dispose() {},
  };
}

function minMovesAtMostOne3x3(base: Cube): boolean {
  if (base.isSolved()) return true;
  const faces = ['U', 'R', 'F', 'D', 'L', 'B'];
  const mods = ['', "'", '2'];
  for (const f of faces) {
    for (const mod of mods) {
      if (base.clone().applyMove(f + mod).isSolved()) return true;
    }
  }
  return false;
}

describe('WCA 4b3 / 4d1 scramble (2x2 & 3x3 only; 4..10 stay v1)', () => {
  it('defaultGenVersionForSize returns 2 for 2x2/3x3 and 1 for 4..10', () => {
    expect(WCA_SCRAMBLE_GEN_VERSION).toBe(2);
    expect(defaultGenVersionForSize(2)).toBe(2);
    expect(defaultGenVersionForSize(3)).toBe(2);
    for (let size = 4; size <= 10; size++) {
      expect(defaultGenVersionForSize(size)).toBe(1);
    }
  });

  it('2x2 (WCA 4b3b): uniform <U,R,F>, optimal distance >= 4, deterministic, 256-bit seed sensitive', () => {
    const allowed = new Set(['U', "U'", 'U2', 'R', "R'", 'R2', 'F', "F'", 'F2']);
    for (let i = 0; i < 40; i++) {
      const seed = `wca-2x2-test-${i}`;
      const moves = wcaScrambleAt(seed, 2, 0);
      expect(moves).toEqual(wcaScrambleAt(seed, 2, 0));
      expect(moves.length).toBeGreaterThanOrEqual(4);
      expect(moves.length).toBeLessThanOrEqual(11);
      for (const m of moves) expect(allowed.has(m)).toBe(true);
      for (let j = 1; j < moves.length; j++) {
        expect(moves[j]![0]).not.toBe(moves[j - 1]![0]);
      }
      const cube = new Cube(2).applyMoves(moves);
      expect(cube.isSolved()).toBe(false);
      expect(solve2x2OptimalLength(cube)).toBeGreaterThanOrEqual(4);
    }
    const s1 = 'a'.repeat(63) + '0';
    const s2 = 'a'.repeat(63) + '1';
    expect(wcaScrambleAt(s1, 2, 0)).not.toEqual(wcaScrambleAt(s2, 2, 0));
  });

  it('keeps v2 replay states stable across generator changes', () => {
    const seed = 'WCA-audit-39861';
    const state = (size: number) => new Cube(size).applyMoves(scrambleForVersion(seed, size, 0, 2)).toString();
    expect(state(2)).toBe('524211240354133032400155');
    expect(state(3)).toBe('230105420134212555512224250301431533100440104213355443');
  });

  it('3x3 (WCA 4b3): valid <U,R,F,D,L,B>, >= 2 moves from solved, deterministic, 256-bit seed sensitive', () => {
    const allowedFaces = new Set(['U', 'R', 'F', 'D', 'L', 'B']);
    for (let i = 0; i < 20; i++) {
      const seed = `wca-3x3-test-${i}`;
      const moves = wcaScrambleAt(seed, 3, 0);
      expect(moves).toEqual(wcaScrambleAt(seed, 3, 0));
      expect(moves.length).toBeGreaterThanOrEqual(2);
      expect(moves.length).toBeLessThanOrEqual(25);
      for (const m of moves) {
        expect(allowedFaces.has(m[0]!)).toBe(true);
        expect(() => parseMoves(m, 3)).not.toThrow();
      }
      for (let j = 1; j < moves.length; j++) {
        expect(moves[j]![0]).not.toBe(moves[j - 1]![0]);
      }
      const cube = new Cube(3).applyMoves(moves);
      expect(minMovesAtMostOne3x3(cube)).toBe(false);
    }
    const s1 = 'b'.repeat(63) + '0';
    const s2 = 'b'.repeat(63) + '1';
    expect(wcaScrambleAt(s1, 3, 0)).not.toEqual(wcaScrambleAt(s2, 3, 0));
  });

  it('4..10 stay on legacy v1 and reject genVersion=2; legacy v1 preserved for 2..10', () => {
    for (let size = 4; size <= 10; size++) {
      const v1 = scrambleAt('legacy-seed', size, 0, 1);
      expect(wcaScrambleAt('legacy-seed', size, 0)).toEqual(v1);
      expect(scrambleForVersion('legacy-seed', size, 0, 1)).toEqual(v1);
      expect(() => scrambleForVersion('legacy-seed', size, 0, 2)).toThrow(RangeError);
    }
    for (const size of [2, 3]) {
      expect(scrambleForVersion('legacy-seed', size, 0, 1)).toEqual(scrambleAt('legacy-seed', size, 0, 1));
      expect(scrambleForVersion('legacy-seed', size, 0, 2)).toEqual(wcaScrambleAt('legacy-seed', size, 0));
      expect(wcaScrambleCandidate('legacy-seed', size, 0, 2, 0)).not.toEqual(
        wcaScrambleCandidate('legacy-seed', size, 0, 2, 1),
      );
    }
  });

  it('CubeController.loadScramble always resets to solved White-U/Green-F and never stacks on played moves', () => {
    const view = makeMockView();
    const controller = new CubeController(view, 3);
    controller.applyMove('z2', 10);
    controller.applyMove('R', 20);
    controller.applyMove('U', 30);

    const wca = wcaScrambleAt('no-stack-seed', 3, 0);
    const applied = controller.loadScramble(wca);
    expect(applied).toEqual(wca);

    const expected = new Cube(3).applyMoves(wca);
    expect(controller.cube.state).toEqual(expected.state);
    // Centers stay White-U (0) and Green-F (2) since WCA face turns never rotate centers
    expect(controller.cube.state[4]).toBe(0);
    expect(controller.cube.state[22]).toBe(2);
    controller.dispose();
  });

  it('SolveTimer and validateHistoryBackup support genVersion=2 for 2x2/3x3, preserve v1, and reject v2 on 4x4+', () => {
    const view = makeMockView();
    const controller = new CubeController(view, 3);
    const timer = new SolveTimer({ newId: () => 'wca-solve-1', now: () => new Date('2027-01-02T00:00:00Z') });
    const unsub = controller.onMoveApplied(e => timer.recordMove(e.move, e.stateAfter, e.t));
    const seed = 'timer-wca-3';
    const wca = wcaScrambleAt(seed, 3, 0);
    controller.loadScramble(wca);
    timer.arm({ size: 3, seed, scrambleIndex: 0, genVersion: 2 });
    timer.startInspection(1000);
    const solution = invert(wca, 3);
    let now = 1000;
    for (const m of solution) {
      now += 50;
      controller.applyMove(m, now);
    }
    const solve = timer.result;
    expect(solve).toBeDefined();
    expect(solve!.genVersion).toBe(2);
    expect(solve!.size).toBe(3);

    const backup = validateHistoryBackup({ version: 1, entries: [{ solve: solve!, penaltyOverride: null }] });
    expect(backup.entries[0]!.solve.genVersion).toBe(2);

    // Reject genVersion=2 for 4x4 in timer.arm and backup validation
    controller.setSize(4);
    expect(() => timer.arm({ size: 4, seed: 'bad4', scrambleIndex: 0, genVersion: 2 })).toThrow(RangeError);
    expect(() =>
      validateHistoryBackup({
        version: 1,
        entries: [
          {
            solve: {
              ...solve!,
              id: 'bad-4x4-v2',
              size: 4,
              genVersion: 2,
              engineVersion: ENGINE_VERSION,
            },
            penaltyOverride: null,
          },
        ],
      }),
    ).toThrow();

    unsub();
    controller.dispose();
  });

  it('Coach full-cube scrambles start directly on White-U/Green-F with zero hidden z2 and solve cleanly', () => {
    const cfopMoves = generateCFOPRunScramble('coach-wca-cfop-1');
    expect(cfopMoves.includes('z2')).toBe(false);
    const cfopCube = new Cube(3).applyMoves(cfopMoves);
    // Centers are strictly WCA 4d1 (U=white=0, F=green=2)
    expect(cfopCube.state[4]).toBe(0);
    expect(cfopCube.state[22]).toBe(2);

    const crossMoves = generateLiveCrossScramble();
    expect(crossMoves.includes('z2')).toBe(false);
    const crossCube = new Cube(3).applyMoves(crossMoves);
    expect(crossCube.state[4]).toBe(0);
    expect(crossCube.state[22]).toBe(2);

    for (const profile of ['standard', 'xcross-zbll', 'xxcross-1lll'] as const) {
      const req: LiveRequest = {
        state: cfopCube.toString(),
        goal: 'pll',
        full: true,
        cfopProfile: profile,
        trainer: false,
      };
      const built = buildLivePlanWithAlts(req);
      const disp = shouldJoinFullRunTurns(req) ? joinFullRunTurns(built.best) : built.best;
      expect(matchesCFOPProfile(disp, req)).toBe(true);
      const check = cfopCube.clone();
      for (const row of disp) check.applyMoves(row.moves);
      expect(check.isSolved()).toBe(true);
    }
  }, 15_000);
});
