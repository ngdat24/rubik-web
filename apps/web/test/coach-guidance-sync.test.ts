import { Cube } from '@rubik/engine';
import type { CubeRenderer } from '@rubik/renderer';
import { describe, expect, it } from 'vitest';
import {
  explainPlanRow,
  findUnsolvedCrossEdges,
  resolveCoachVisuals,
} from '../src/coach/guidance-sync';
import { recognizeF2L } from '../src/coach/f2l-recognition';
import { createF2LPlanState } from '../src/coach/f2l-ui';
import { buildLivePlan } from '../src/coach/live-plan';
import type { PlanRow } from '../src/coach/live-route';
import { ollPreset } from '../src/coach/oll';
import { createOLLPlanState } from '../src/coach/oll-ui';
import { isSingleFaceTurn, mountPieceArrow } from '../src/coach/piece-arrow';
import { pllPreset } from '../src/coach/pll';
import { createPLLPlanState } from '../src/coach/pll-ui';
import type { F2LStep, OLLStep, PLLStep, VerifiedStep } from '../src/coach/protocol';

function createMockRenderer(): CubeRenderer {
  return {
    attachTurnEffect: () => () => {},
  } as unknown as CubeRenderer;
}

describe('guidance-sync: single source of truth across all 6 modes', () => {
  it('follows guideRow over stale currentStep in Cross and X-Cross/XX-Cross', () => {
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', 'F']);
    const edges = findUnsolvedCrossEdges(cube.state, 0);
    expect(edges.length).toBeGreaterThan(0);

    const staleStep: VerifiedStep = {
      goal: 'edge:stale',
      moves: ['L', "D'"],
      focus: [{ from: [0, 1], to: [27, 28], colors: [0, 1] }],
      preserved: [],
      evidence: [],
    };
    const guideRow: PlanRow = {
      stage: 'cross',
      moves: ["F'", "U'", "R'"],
      xCross: true,
      technique: 'xcross',
    };

    const visuals = resolveCoachVisuals({
      cube,
      lessonKind: 'cross',
      showPlan: true,
      assistance: 2,
      finished: false,
      guideRow,
      currentStep: staleStep,
    });

    expect(visuals.arrow?.move).toBe("F'");
    expect(visuals.highlight).toBeDefined();
    expect(visuals.peekStickerId).toBeDefined();
  });

  it('follows guideRow slot and move over stale f2lPlan (Keyhole/Pseudoslot) while preserving #156 F2L borders', () => {
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'L', "U'", "L'"]);
    const rec = recognizeF2L(cube.state, 0);
    const unsolved = rec.slots.filter(s => !s.solved);
    expect(unsolved.length).toBeGreaterThanOrEqual(2);
    const slotA = unsolved[0]!;
    const slotB = unsolved[1]!;

    const staleF2LStep: F2LStep = {
      goal: slotA.id,
      moves: ['U2', 'R', 'U', "R'"],
      focus: [
        { from: slotA.corner.stickers, to: slotA.corner.targetStickers, colors: slotA.corner.colors },
        { from: slotA.edge.stickers, to: slotA.edge.targetStickers, colors: slotA.edge.colors },
      ],
      preserved: ['cross'],
      evidence: [],
    };
    const stalePlan = createF2LPlanState(staleF2LStep, cube);

    const guideRow: PlanRow = {
      stage: 'f2l',
      goal: slotB.id,
      moves: ['D', 'L', "U'", "L'", "D'"],
      technique: 'keyhole',
    };

    const visuals = resolveCoachVisuals({
      cube,
      lessonKind: 'f2l-four',
      showPlan: true,
      assistance: 2,
      finished: false,
      guideRow,
      f2lPlan: stalePlan,
    });

    // Must follow guideRow slot B and Keyhole move D, NOT stale f2lPlan slot A / U2.
    expect(visuals.activeSlotId).toBe(slotB.id);
    expect(visuals.arrow?.move).toBe('D');
    // Must preserve approved #156 F2L orange/blue square border style (dim: false, f2l: true).
    expect(visuals.highlight?.f2l).toBe(true);
    expect(visuals.highlight?.dim).toBe(false);
    expect(visuals.highlight?.highlight).toEqual(expect.arrayContaining(slotB.corner.stickers));
    expect(visuals.highlight?.target).toEqual(expect.arrayContaining(slotB.corner.targetStickers));
  });

  it('follows guideRow (1-look OLL / 1LLL) over stale 2-look ollPlan', () => {
    const cube = new Cube(3).applyMoves(ollPreset('corner_sune', 0));
    const staleOLL: OLLStep = {
      phase: 'corners',
      caseId: 'corner_sune',
      auf: 1,
      equivalentAufs: [0],
      moves: ['U', 'R', 'U', "R'", 'U', 'R', 'U2', "R'"],
      focus: [9, 18, 27],
      target: [0, 2, 6],
      preserved: ['f2l'],
    };
    const stalePlan = createOLLPlanState(staleOLL, cube);
    const guideRow: PlanRow = {
      stage: 'oll',
      llCaseId: 'OLL 27',
      oneLook: true,
      moves: ['R', 'U', "R'", 'U', 'R', 'U2', "R'"],
    };

    const visuals = resolveCoachVisuals({
      cube,
      lessonKind: 'oll',
      showPlan: true,
      assistance: 2,
      finished: false,
      guideRow,
      ollPlan: stalePlan,
    });

    expect(visuals.arrow?.move).toBe('R');
    expect(visuals.highlight?.dim).toBe(true);
    expect(visuals.highlight?.outline).toBe(true);
  });

  it('follows guideRow (1-look PLL / AUF) over stale 2-look pllPlan', () => {
    const cube = new Cube(3).applyMoves(pllPreset('edge_ua', 0, 0));
    const stalePLL: PLLStep = {
      phase: 'edges',
      caseId: 'edge_ua',
      auf: 2,
      equivalentAufs: [0],
      moves: ['U2', 'R', "U'", 'R', 'U', 'R'],
      focus: [19, 10, 46],
      target: [],
      preserved: ['f2l', 'oll'],
    };
    const stalePlan = createPLLPlanState(stalePLL, cube);
    const guideRow: PlanRow = {
      stage: 'pll',
      llCaseId: 'PLL Ua',
      oneLook: true,
      moves: ['R', "U'", 'R', 'U', 'R', 'U', 'R', "U'", "R'", "U'", 'R2'],
    };

    const visuals = resolveCoachVisuals({
      cube,
      lessonKind: 'pll',
      showPlan: true,
      assistance: 2,
      finished: false,
      guideRow,
      pllPlan: stalePlan,
    });

    expect(visuals.arrow?.move).toBe('R');
    expect(visuals.highlight?.dim).toBe(true);
  });

  it('follows guideRow.stage even when lessonKind differs (full CFOP cross recovery or AUF)', () => {
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'F']);
    const guideRow: PlanRow = {
      stage: 'cross',
      recovery: true,
      moves: ["F'"],
    };

    const visuals = resolveCoachVisuals({
      cube,
      lessonKind: 'f2l-four',
      showPlan: true,
      assistance: 2,
      finished: false,
      guideRow,
    });

    expect(visuals.arrow?.move).toBe("F'");
    expect(visuals.highlight?.f2l).toBeUndefined();
  });

  it('clears visuals cleanly while waiting for guideRow (no stale overlays or arrows)', () => {
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'"]);
    const rec = recognizeF2L(cube.state, 0);
    const slot = rec.slots.find(s => !s.solved)!;
    const stalePlan = createF2LPlanState({
      goal: slot.id,
      moves: ['U', 'R', "U'", "R'"],
      focus: [
        { from: slot.corner.stickers, to: slot.corner.targetStickers, colors: slot.corner.colors },
        { from: slot.edge.stickers, to: slot.edge.targetStickers, colors: slot.edge.colors },
      ],
      preserved: ['cross'],
      evidence: [],
    }, cube);

    const waiting = resolveCoachVisuals({
      cube,
      lessonKind: 'f2l',
      showPlan: true,
      assistance: 2,
      finished: false,
      guideRow: undefined,
      f2lPlan: stalePlan,
    });
    expect(waiting).toEqual({});

    const emptyMoves = resolveCoachVisuals({
      cube,
      lessonKind: 'f2l',
      showPlan: true,
      assistance: 2,
      finished: false,
      guideRow: { stage: 'f2l', goal: slot.id, moves: [] },
      f2lPlan: stalePlan,
    });
    expect(emptyMoves).toEqual({});
  });
});

describe('guidance-sync: 3D arrow safety for slice, wide, and rotation moves', () => {
  const nonFaceMoves = ['M', "M'", 'M2', 'E', "E'", 'S', "S'", 'Rw', "Rw'", 'Rw2', 'Fw', "Lw'", 'Uw', 'x', "x'", 'y', 'y2', 'z'];

  it('classifies single face turns accurately', () => {
    for (const m of ['U', "U'", 'U2', 'R', "R'", 'R2', 'F', "D'", 'L2', 'B']) {
      expect(isSingleFaceTurn(m)).toBe(true);
    }
    for (const m of nonFaceMoves) {
      expect(isSingleFaceTurn(m)).toBe(false);
    }
    expect(isSingleFaceTurn(undefined)).toBe(false);
    expect(isSingleFaceTurn(null)).toBe(false);
    expect(isSingleFaceTurn('')).toBe(false);
  });

  it('never emits a 3D arrow for M/E/S, wide, or rotation moves across OLL, PLL, F2L, and Cross', () => {
    const ollCube = new Cube(3).applyMoves(ollPreset('edge_l', 0));
    const pllCube = new Cube(3).applyMoves(pllPreset('edge_h', 0, 0));
    const f2lCube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'"]);
    const crossCube = new Cube(3).applyMoves(['z2', 'R', 'F']);

    for (const move of nonFaceMoves) {
      const ollV = resolveCoachVisuals({
        cube: ollCube,
        lessonKind: 'oll',
        showPlan: true,
        assistance: 2,
        finished: false,
        guideRow: { stage: 'oll', llCaseId: 'OLL 5', moves: [move, 'U'] },
      });
      expect(ollV.arrow, `OLL ${move}`).toBeUndefined();
      expect(ollV.highlight, `OLL ${move} keeps sticker highlight`).toBeDefined();

      const pllV = resolveCoachVisuals({
        cube: pllCube,
        lessonKind: 'pll',
        showPlan: true,
        assistance: 2,
        finished: false,
        guideRow: { stage: 'pll', llCaseId: 'PLL H', oneLook: true, moves: [move, 'U'] },
      });
      expect(pllV.arrow, `PLL ${move}`).toBeUndefined();
      expect(pllV.highlight, `PLL ${move} keeps sticker highlight`).toBeDefined();

      const f2lV = resolveCoachVisuals({
        cube: f2lCube,
        lessonKind: 'f2l',
        showPlan: true,
        assistance: 2,
        finished: false,
        guideRow: { stage: 'f2l', moves: [move, 'U'] },
      });
      expect(f2lV.arrow, `F2L ${move}`).toBeUndefined();

      const crossV = resolveCoachVisuals({
        cube: crossCube,
        lessonKind: 'cross',
        showPlan: true,
        assistance: 2,
        finished: false,
        guideRow: { stage: 'cross', moves: [move, 'U'] },
      });
      expect(crossV.arrow, `Cross ${move}`).toBeUndefined();
    }
  });

  it('mountPieceArrow.show never throws on slice, wide, rotation, or empty moves', () => {
    const arrow = mountPieceArrow(createMockRenderer());
    expect(() => arrow.show('R', [1, 2], [3, 4])).not.toThrow();
    for (const move of [...nonFaceMoves, '', null, undefined]) {
      expect(() => arrow.show(move, [1, 2], [3, 4]), String(move)).not.toThrow();
    }
    arrow.dispose();
  });

  it('keeps an accurate face-turn arrow mid-algorithm when F2L is temporarily open in OLL/PLL', () => {
    const ollMid = new Cube(3).applyMoves([...ollPreset('corner_sune', 0), 'R']);
    const visuals = resolveCoachVisuals({
      cube: ollMid,
      lessonKind: 'oll',
      showPlan: true,
      assistance: 2,
      finished: false,
      guideRow: { stage: 'oll', llCaseId: 'OLL 27', moves: ['U', "R'", 'U', 'R', 'U2', "R'"] },
    });
    expect(visuals.arrow?.move).toBe('U');
    expect(visuals.highlight).toBeUndefined();

    // Non-face turn mid-algorithm (e.g. M' inside OLL 28 or H-perm) must clear arrow safely.
    const midSlice = resolveCoachVisuals({
      cube: ollMid,
      lessonKind: 'oll',
      showPlan: true,
      assistance: 2,
      finished: false,
      guideRow: { stage: 'oll', llCaseId: 'OLL 28', moves: ['M', 'U', 'R', "U'", "R'"] },
    });
    expect(midSlice.arrow).toBeUndefined();
  });
});

describe('guidance-sync: strict mode invariants (Try Solo, Spot Piece, Finished)', () => {
  it('seals Try Solo (level 0) completely across all 6 modes', () => {
    const cube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'"]);
    const modes: ('cross' | 'f2l' | 'f2l-four' | 'oll' | 'pll')[] = ['cross', 'f2l', 'f2l-four', 'oll', 'pll'];
    for (const lessonKind of modes) {
      const visuals = resolveCoachVisuals({
        cube,
        lessonKind,
        showPlan: false,
        assistance: 0,
        finished: false,
        guideRow: { stage: lessonKind === 'f2l-four' ? 'f2l' : lessonKind, moves: ['R', 'U', "R'"] },
      });
      expect(visuals, lessonKind).toEqual({});
    }
  });

  it('Spot Piece (level 1) highlights pieces/targets without ever emitting a 3D turn arrow', () => {
    const crossCube = new Cube(3).applyMoves(['z2', 'R', 'F']);
    const crossV = resolveCoachVisuals({
      cube: crossCube,
      lessonKind: 'cross',
      showPlan: false,
      assistance: 1,
      finished: false,
      guideRow: { stage: 'cross', moves: ["F'", "R'"] },
    });
    expect(crossV.arrow).toBeUndefined();
    expect(crossV.highlight?.highlight.length).toBeGreaterThan(0);

    const f2lCube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'"]);
    const f2lV = resolveCoachVisuals({
      cube: f2lCube,
      lessonKind: 'f2l',
      showPlan: false,
      assistance: 1,
      finished: false,
      guideRow: { stage: 'f2l', moves: ['R', "U'", "R'"] },
    });
    expect(f2lV.arrow).toBeUndefined();
    expect(f2lV.highlight?.f2l).toBe(true);
    expect(f2lV.highlight?.dim).toBe(false);

    const ollCube = new Cube(3).applyMoves(ollPreset('corner_sune', 0));
    const ollV = resolveCoachVisuals({
      cube: ollCube,
      lessonKind: 'oll',
      showPlan: false,
      assistance: 1,
      finished: false,
      guideRow: { stage: 'oll', moves: ['R', 'U', "R'", 'U', 'R', 'U2', "R'"] },
    });
    expect(ollV.arrow).toBeUndefined();
    expect(ollV.highlight?.highlight.length).toBeGreaterThan(0);

    const pllCube = new Cube(3).applyMoves(pllPreset('edge_ua', 0, 0));
    const pllV = resolveCoachVisuals({
      cube: pllCube,
      lessonKind: 'pll',
      showPlan: false,
      assistance: 1,
      finished: false,
      guideRow: { stage: 'pll', moves: ['R', "U'", 'R'] },
    });
    expect(pllV.arrow).toBeUndefined();
    expect(pllV.highlight?.highlight.length).toBeGreaterThan(0);
  });

  it('clears all visuals when the lesson is finished', () => {
    const solved = new Cube(3).applyMoves(['z2']);
    const visuals = resolveCoachVisuals({
      cube: solved,
      lessonKind: 'pll',
      showPlan: true,
      assistance: 2,
      finished: true,
      guideRow: { stage: 'auf', moves: ['U'] },
    });
    expect(visuals).toEqual({});
  });

  it('stays 100% synced step-by-step with real buildLivePlan output across CFOP and H-Perm', () => {
    const hCube = new Cube(3).applyMoves(pllPreset('edge_h', 0, 0));
    const hRows = buildLivePlan({ state: hCube.toString(), goal: 'pll', trainer: false, full: false });
    expect(hRows.length).toBeGreaterThan(0);
    const first = hRows[0]!;
    const v = resolveCoachVisuals({
      cube: hCube,
      lessonKind: 'pll',
      showPlan: true,
      assistance: 2,
      finished: false,
      guideRow: first,
    });
    if (isSingleFaceTurn(first.moves[0])) {
      expect(v.arrow?.move).toBe(first.moves[0]);
    } else {
      expect(v.arrow).toBeUndefined();
    }

    const cfopCube = new Cube(3).applyMoves(['z2', 'R', 'U', "F'", 'D', 'L2', 'B', "U'"]);
    const cfopRows = buildLivePlan({ state: cfopCube.toString(), goal: 'pll', trainer: false, full: true });
    expect(cfopRows.length).toBeGreaterThan(0);
    let cursor = cfopCube.clone();
    for (const row of cfopRows) {
      for (let i = 0; i < row.moves.length; i++) {
        const subRow: PlanRow = { ...row, moves: row.moves.slice(i) };
        const stepVis = resolveCoachVisuals({
          cube: cursor,
          lessonKind: row.stage === 'f2l' ? 'f2l-four' : row.stage === 'auf' ? 'pll' : row.stage,
          showPlan: true,
          assistance: 2,
          finished: false,
          guideRow: subRow,
        });
        const expectedMove = subRow.moves[0]!;
        if (isSingleFaceTurn(expectedMove)) {
          expect(stepVis.arrow?.move).toBe(expectedMove);
        } else {
          expect(stepVis.arrow).toBeUndefined();
        }
        cursor = cursor.clone().applyMove(expectedMove);
      }
    }
    expect(cursor.isSolved()).toBe(true);
  });
});

describe('guidance-sync: evidence-based VI/EN step explanations', () => {
  const f2lCube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'"]);
  const f2lSlot = recognizeF2L(f2lCube.state, 0).slots.find(s => !s.solved)!;
  const crossCube = new Cube(3).applyMoves(['z2', 'R', 'F']);
  const ollCube = new Cube(3).applyMoves(ollPreset('edge_l', 0));
  const pllCube = new Cube(3).applyMoves(pllPreset('edge_h', 0, 0));

  const cases: { name: string; cube: Cube; row: PlanRow; viMatch: RegExp; enMatch: RegExp }[] = [
    {
      name: 'Cross standard',
      cube: crossCube,
      row: { stage: 'cross', moves: ["F'", "R'"] },
      viMatch: /Cross trắng.*cạnh chưa khớp/i,
      enMatch: /White Cross.*edge/i,
    },
    {
      name: 'X-Cross',
      cube: crossCube,
      row: { stage: 'cross', xCross: true, technique: 'xcross', moves: ['R', 'U', 'F'] },
      viMatch: /X-Cross.*1 cặp F2L/i,
      enMatch: /X-Cross.*1 F2L pair/i,
    },
    {
      name: 'XX-Cross',
      cube: crossCube,
      row: { stage: 'cross', xCross: true, xxCross: true, technique: 'xxcross', moves: ['R', 'U', 'F'] },
      viMatch: /XX-Cross.*2 cặp F2L/i,
      enMatch: /XX-Cross.*2 F2L pairs/i,
    },
    {
      name: 'F2L Keyhole',
      cube: f2lCube,
      row: { stage: 'f2l', goal: f2lSlot.id, slotCode: 'FR', technique: 'keyhole', moves: ['D', 'R', 'U', "R'", "D'"] },
      viMatch: /Keyhole.*FR/i,
      enMatch: /Keyhole.*FR/i,
    },
    {
      name: 'F2L Pseudoslot',
      cube: f2lCube,
      row: { stage: 'f2l', goal: f2lSlot.id, slotCode: 'FR', technique: 'pseudo', moves: ['D2', 'R', 'U', "R'", 'D2'] },
      viMatch: /Pseudoslot.*FR/i,
      enMatch: /Pseudoslot.*FR/i,
    },
    {
      name: 'F2L Multislot',
      cube: f2lCube,
      row: { stage: 'f2l', goal: f2lSlot.id, slotCode: 'FR', technique: 'multislot', moves: ['R', 'U', 'R2', "U'", 'R'] },
      viMatch: /Multislot.*FR/i,
      enMatch: /Multislot.*FR/i,
    },
    {
      name: 'F2L WV OLL Skip',
      cube: f2lCube,
      row: { stage: 'f2l', goal: f2lSlot.id, slotCode: 'FR', technique: 'wv', moves: ['U', "L'", 'U2', 'R', "U'", "R'", 'U2', 'L'] },
      viMatch: /WV · OLL Skip/i,
      enMatch: /WV · OLL Skip/i,
    },
    {
      name: 'F2L OLL Skip',
      cube: f2lCube,
      row: { stage: 'f2l', goal: f2lSlot.id, slotCode: 'FR', technique: 'ollSkip', moves: ['R', "U'", "R'"] },
      viMatch: /OLL Skip/i,
      enMatch: /OLL Skip/i,
    },
    {
      name: 'F2L Sledgehammer',
      cube: f2lCube,
      row: { stage: 'f2l', goal: f2lSlot.id, slotCode: 'FR', technique: 'sledge', moves: ["R'", 'F', 'R', "F'"] },
      viMatch: /Sledgehammer.*Edge Control/i,
      enMatch: /Sledgehammer.*Edge Control/i,
    },
    {
      name: 'OLL 1LLL',
      cube: ollCube,
      row: { stage: 'oll', llCaseId: 'OLL 27', oneLook: true, moves: ['R', 'U', "R'", 'U', 'R', 'U2', "R'"] },
      viMatch: /1LLL.*OLL 27/i,
      enMatch: /1LLL.*OLL 27/i,
    },
    {
      name: 'OLL 1-look with wide turn note',
      cube: ollCube,
      row: { stage: 'oll', llCaseId: 'OLL 5', technique: 'oll1', moves: ["Rw'", 'U2', 'R', 'U', "R'", 'U', 'Rw'] },
      viMatch: /OLL một lượt.*OLL 5.*2 lớp/i,
      enMatch: /1-look OLL.*OLL 5.*Wide turn/i,
    },
    {
      name: 'OLL 2-look edges',
      cube: ollCube,
      row: { stage: 'oll', pattern: 'edge_l', moves: ['F', 'U', 'R', "U'", "R'", "F'"] },
      viMatch: /OLL 2 lượt · Bước 1/i,
      enMatch: /2-look OLL · Step 1/i,
    },
    {
      name: 'OLL 2-look corners',
      cube: new Cube(3).applyMoves(ollPreset('corner_sune', 0)),
      row: { stage: 'oll', pattern: 'corner_sune', moves: ['R', 'U', "R'", 'U', 'R', 'U2', "R'"] },
      viMatch: /OLL 2 lượt · Bước 2.*Sune/i,
      enMatch: /2-look OLL · Step 2.*Sune/i,
    },
    {
      name: 'PLL 1-look with slice turn note',
      cube: pllCube,
      row: { stage: 'pll', llCaseId: 'PLL H', oneLook: true, moves: ['M2', "U'", 'M2', 'U2', 'M2', "U'", 'M2'] },
      viMatch: /PLL một lượt.*H-perm.*lớp giữa/i,
      enMatch: /1-look PLL.*H-perm.*Slice turn/i,
    },
    {
      name: 'PLL 2-look corners',
      cube: new Cube(3).applyMoves(pllPreset('corner_adjacent', 0, 0)),
      row: { stage: 'pll', pattern: 'corner_adjacent', moves: ['R', 'U', "R'", "U'"] },
      viMatch: /PLL 2 lượt · Bước 1/i,
      enMatch: /2-look PLL · Step 1/i,
    },
    {
      name: 'PLL 2-look edges',
      cube: new Cube(3).applyMoves(pllPreset('edge_ua', 0, 0)),
      row: { stage: 'pll', pattern: 'edge_ua', moves: ['R', "U'", 'R'] },
      viMatch: /PLL 2 lượt · Bước 2/i,
      enMatch: /2-look PLL · Step 2/i,
    },
    {
      name: 'AUF',
      cube: new Cube(3).applyMoves(['z2', 'U']),
      row: { stage: 'auf', moves: ["U'"] },
      viMatch: /AUF.*U'/i,
      enMatch: /AUF.*U'/i,
    },
  ];

  it('produces accurate VI and EN explanations without fabricating move-savings numbers', () => {
    const fabricatedSavingsRe = /(tiết kiệm\s+\d+|saves?\s+\d+\s+moves?)/i;
    for (const tc of cases) {
      const vi = explainPlanRow(tc.row, tc.cube, 'vi');
      const en = explainPlanRow(tc.row, tc.cube, 'en');
      expect(vi, `${tc.name} (vi)`).toMatch(tc.viMatch);
      expect(en, `${tc.name} (en)`).toMatch(tc.enMatch);
      expect(vi, `${tc.name} (vi) must not fabricate move savings`).not.toMatch(fabricatedSavingsRe);
      expect(en, `${tc.name} (en) must not fabricate move savings`).not.toMatch(fabricatedSavingsRe);
    }
  });

  it('returns empty string for recovery rows or empty rows', () => {
    expect(explainPlanRow({ stage: 'f2l', recovery: true, moves: ["R'"] }, f2lCube, 'vi')).toBe('');
    expect(explainPlanRow({ stage: 'f2l', recovery: true, moves: ["R'"] }, f2lCube, 'en')).toBe('');
    expect(explainPlanRow({ stage: 'cross', moves: [] }, crossCube, 'vi')).toBe('');
    expect(explainPlanRow(undefined, crossCube, 'vi')).toBe('');
  });

  it('adapts AUF and non-face turn notation to the active camera ViewFaces', () => {
    // Camera rotated upside down (z2): physical U' maps to D' in view notation.
    const upsideDown = { U: 'D', R: 'L', F: 'F', D: 'U', L: 'R', B: 'B' } as const;
    const text = explainPlanRow({ stage: 'auf', moves: ["U'"] }, new Cube(3).applyMoves(['z2', 'U']), 'en', upsideDown);
    expect(text).toContain("D'");
  });
});
