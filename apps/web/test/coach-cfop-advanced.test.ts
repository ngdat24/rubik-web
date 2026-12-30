import { Cube, invert } from '@rubik/engine';
import { describe, expect, it } from 'vitest';
import { detectCFOPStage, generateCFOPRunScramble } from '../src/coach/cfop-run';
import { extendedCrossPlans } from '../src/coach/cross-solver';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { keyholeCandidates, planF2LCandidates } from '../src/coach/f2l-solver';
import { findOLLVariants, ollVariantBankStats } from '../src/coach/ll-advanced';
import { LL_CASES } from '../src/coach/ll-cases';
import { llPreset } from '../src/coach/ll-trainer';
import { buildLivePlan } from '../src/coach/live-plan';
import { joinFullRunTurns, moveCount } from '../src/coach/live-route';
import { recognizeOLL } from '../src/coach/oll';
import { findPseudoslotCandidates } from '../src/coach/pseudoslot';
import { findWinterVariationCandidates, winterVariationTableSize } from '../src/coach/winter-variation';

describe('Advanced CFOP Coach techniques', () => {
  it('finds verified X-Cross and XX-Cross plans within <= 8 moves across holds', () => {
    // Construct an XX-Cross position (2 pairs + cross solvable in 5 moves)
    for (const hold of ['z2', 'x', "z2 Rw Fw'"]) {
      const setup = invert(['R', 'U', "R'", 'D', 'F']);
      const cube = new Cube(3).applyMoves(setup).applyMove('z2');
      if (hold !== 'z2') cube.applyMoves(hold.replace(/^z2\s*/, '').split(' ').filter(Boolean));
      const plans = extendedCrossPlans(cube, 8, { maxResults: 6, budgetMs: 12 });
      expect(plans.length).toBeGreaterThan(0);
      expect(plans.some(p => p.solvedPairs >= 2)).toBe(true);
      for (const p of plans) {
        expect(p.moves.length).toBeLessThanOrEqual(8);
        const after = recognizeF2L(cube.clone().applyMoves(p.moves).state, 0);
        expect(after.crossSolved).toBe(true);
        expect(after.solvedCount).toBe(p.solvedPairs);
      }
    }
  });

  it('finds short Keyhole F2L insertions when corner or edge is already solved in slot', () => {
    // Solve cube on z2, leave FL open, then create a keyhole state for FR (corner solved, edge on U)
    const keyholeSetup = invert(['D', 'R', "U'", "R'", "D'"]);
    const cube = new Cube(3).applyMove('z2').applyMoves("L' U' L").applyMoves(keyholeSetup);
    const pos = recognizeF2L(cube.state, 0);
    expect(pos.crossSolved).toBe(true);
    const target = pos.slots.find(s => !s.solved && s.corner.inSlot && s.corner.oriented);
    expect(target).toBeDefined();

    const cands = keyholeCandidates(cube, pos, target!);
    expect(cands.length).toBeGreaterThan(0);
    expect(cands[0]!.technique).toBe('keyhole');
    expect(cands[0]!.moves.length).toBeLessThanOrEqual(6);

    const after = recognizeF2L(cube.clone().applyMoves(cands[0]!.moves).state, 0);
    expect(after.crossSolved).toBe(true);
    expect(after.slots[target!.slot]!.solved).toBe(true);
  });

  it('finds verified closed-D Pseudoslotting sequences solving 2 pairs simultaneously', () => {
    // Build a clean D2 2-cycle pseudoslot state: D2 + insert 2 pseudo pairs + D2 solves 2 opposite F2L pairs
    const pseudoSolution = ['D2', 'R', 'U', "R'", 'L', "U'", "L'", 'D2'];
    const cube = new Cube(3).applyMove('z2').applyMoves(invert(pseudoSolution));
    const pos = recognizeF2L(cube.state, 0);
    expect(pos.crossSolved).toBe(true);
    expect(pos.solvedCount).toBe(2);

    const cands = findPseudoslotCandidates(cube, pos, 3);
    expect(cands.length).toBeGreaterThan(0);
    const best = cands[0]!;
    expect(best.technique).toBe('pseudo');
    expect(best.solvedGained).toBeGreaterThanOrEqual(2);
    expect(best.moves.length).toBeLessThanOrEqual(9);

    const after = recognizeF2L(cube.clone().applyMoves(best.moves).state, 0);
    expect(after.crossSolved).toBe(true);
    expect(after.f2lSolved).toBe(true);
  });

  it('recognizes and solves Winter Variation / CLS OLL skips across all 4 slots and holds', () => {
    expect(winterVariationTableSize()).toBeGreaterThanOrEqual(100);

    // Test WV on all 4 slots by rotating the cube with y/y2/y' and also x hold
    for (const slotRot of ['', 'y', 'y2', "y'", 'x']) {
      const cube = new Cube(3).applyMove('z2').applyMoves(invert("U' L' U2 R U' R' U2 L"));
      if (slotRot) cube.applyMove(slotRot);
      const pos = recognizeF2L(cube.state, 0);
      expect(pos.solvedCount).toBe(3);
      const lastSlot = pos.slots.find(s => !s.solved)!;

      const wvList = findWinterVariationCandidates(cube, pos, lastSlot);
      expect(wvList.length).toBeGreaterThan(0);
      expect(wvList[0]!.technique).toBe('wv');
      const after = cube.clone().applyMoves(wvList[0]!.moves);
      const afterF2L = recognizeF2L(after.state, 0);
      expect(afterF2L.f2lSolved).toBe(true);
      const frontCenter = cube.state[2 * 9 + 4]!;
      const topCenter = cube.state[pos.topFace * 9 + 4]!;
      const safeFront = frontCenter === 0 || frontCenter === topCenter ? cube.state[1 * 9 + 4]! : frontCenter;
      expect(recognizeOLL(after.state, 0, safeFront).ollSolved).toBe(true);
    }

    // Non-paired last-slot OLL skip (e.g. Summer Variation split pair R U R') must be tagged 'ollSkip', not 'wv'
    const svCube = new Cube(3).applyMove('z2').applyMoves(invert("R U R'"));
    const svPos = recognizeF2L(svCube.state, 0);
    const svLast = svPos.slots.find(s => !s.solved)!;
    const svList = findWinterVariationCandidates(svCube, svPos, svLast);
    expect(svList.length).toBeGreaterThan(0);
    expect(svList[0]!.technique).toBe('ollSkip');
  });

  it('provides multiple verified OLL/COLL/Mirror-OLLCP variants matching official OLL IDs across holds', () => {
    const stats = ollVariantBankStats();
    expect(stats.patterns).toBeGreaterThanOrEqual(57);
    expect(stats.algorithms).toBeGreaterThanOrEqual(130);

    const ollCases = LL_CASES.filter(c => c.kind === 'oll');
    for (const [i, item] of ollCases.entries()) {
      const cube = new Cube(3).applyMoves(llPreset(item, i % 4, (i + 1) % 4));
      const variants = findOLLVariants(cube, 6);
      expect(variants.length).toBeGreaterThan(0);
      for (const v of variants) {
        expect(v.id).toBe(item.id);
        const after = cube.clone().applyMoves(v.moves);
        expect(recognizeF2L(after.state, 0).f2lSolved).toBe(true);
        expect(recognizeOLL(after.state, 0, 2).ollSolved).toBe(true);
      }
    }
    // Also verify symmetric & asymmetric OLL IDs under non-default whole-cube holds (x, y', z)
    for (const hold of ['x', "y'", 'z']) {
      for (const id of ['OLL 21', 'OLL 27', 'OLL 33', 'OLL 43', 'OLL 44', 'OLL 45']) {
        const item = ollCases.find(c => c.id === id)!;
        const cube = new Cube(3).applyMoves(llPreset(item, 1, 2)).applyMoves(hold);
        const variants = findOLLVariants(cube, 6);
        expect(variants.length).toBeGreaterThan(0);
        for (const v of variants) expect(v.id).toBe(id);
      }
    }
  });

  it('uses Sledgehammer and 5-move empty-slot triggers safely in planF2LCandidates', () => {
    // 5-move empty-slot setup: R U R2 U' R on FR with BR open
    const cube = new Cube(3).applyMove('z2').applyMoves("R' U R").applyMoves(invert(['R', 'U', 'R2', "U'", 'R']));
    const pos = recognizeF2L(cube.state, 0);
    const fr = pos.slots.find(s => !s.solved && s.sides.includes('F') && s.sides.includes('R'))!;
    const cands = planF2LCandidates(cube, pos, fr, { useOpenSlots: true, includeSledge: true, maxCandidates: 4 });
    expect(cands.length).toBeGreaterThan(0);
    expect(cands[0]!.moves.length).toBeLessThanOrEqual(5);
    const after = recognizeF2L(cube.clone().applyMoves(cands[0]!.moves).state, 0);
    expect(after.crossSolved).toBe(true);
    expect(after.slots[fr.slot]!.solved).toBe(true);
  });

  it('solves 25 full CFOP scrambles under 42 average joined moves with 100% stage validity', () => {
    let totalJoined = 0;
    const N = 25;
    for (let i = 0; i < N; i++) {
      const cube = new Cube(3).applyMoves(generateCFOPRunScramble(`adv-test-${i}`)).applyMove('z2');
      const rows = buildLivePlan({ state: cube.toString(), goal: 'pll', full: true, cfopProfile: 'xxcross-1lll', trainer: false });
      expect(rows[0]!.moves.length).toBeLessThanOrEqual(rows[0]!.xxCross ? 12 : 8);
      const replay = cube.clone();
      for (const row of rows) {
        expect(row.stage).toBe(detectCFOPStage(replay.state));
        replay.applyMoves(row.moves);
      }
      expect(replay.isSolved()).toBe(true);
      const joined = joinFullRunTurns(rows);
      expect(cube.clone().applyMoves(joined.flatMap(r => r.moves)).isSolved()).toBe(true);
      totalJoined += moveCount(joined);
    }
    expect(totalJoined / N).toBeLessThan(42);
  }, 30_000);
});
