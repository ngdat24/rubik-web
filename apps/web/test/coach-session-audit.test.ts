import { Cube } from '@rubik/engine';
import { describe, expect, it } from 'vitest';
import { UI_COPY } from '../src/coach/copy';
import { resolveCoachVisuals } from '../src/coach/guidance-sync';
import { ollPreset } from '../src/coach/oll';
import { pllPreset } from '../src/coach/pll';

describe('coach-session-audit: mid-algorithm Try Solo & honest status invariants', () => {
  it('never claims to be replanning when showing non-plan broken-prerequisite copy in VI or EN', () => {
    for (const lang of ['vi', 'en'] as const) {
      const c = UI_COPY[lang];
      for (const msg of [c.f2lStatusCrossBroken, c.ollStatusF2LBroken, c.pllStatusBlocked]) {
        expect(msg, `${lang} status must not hang on replanning`).not.toMatch(/Đang tính lại|Replanning/i);
      }
      expect(c.f2lStatusMidClusterSolo.length).toBeGreaterThan(10);
      expect(c.ollStatusMidClusterSolo.length).toBeGreaterThan(10);
      expect(c.pllStatusMidClusterSolo.length).toBeGreaterThan(10);
    }
  });

  it('seals visuals completely when switching level-2 -> level-0 mid-algorithm and restores cleanly on level-2', () => {
    const midF2L = new Cube(3).applyMoves(['z2', 'R', 'U', "R'", 'R']);
    const midOLL = new Cube(3).applyMoves([...ollPreset('corner_sune', 0), 'R']);
    const midPLL = new Cube(3).applyMoves([...pllPreset('edge_ua', 0, 0), 'R']);

    const cases = [
      { lessonKind: 'f2l-four' as const, cube: midF2L, stage: 'f2l' as const, moves: ["R'", 'U', "R'"] },
      { lessonKind: 'oll' as const, cube: midOLL, stage: 'oll' as const, moves: ['U', "R'", 'U', 'R', 'U2', "R'"] },
      { lessonKind: 'pll' as const, cube: midPLL, stage: 'pll' as const, moves: ["U'", 'R', 'U', 'R'] },
    ];

    for (const tc of cases) {
      const lv0 = resolveCoachVisuals({
        cube: tc.cube,
        lessonKind: tc.lessonKind,
        showPlan: false,
        assistance: 0,
        finished: false,
        guideRow: { stage: tc.stage, moves: tc.moves },
      });
      expect(lv0, `${tc.lessonKind} level-0 must leak nothing`).toEqual({});

      const lv1 = resolveCoachVisuals({
        cube: tc.cube,
        lessonKind: tc.lessonKind,
        showPlan: false,
        assistance: 1,
        finished: false,
        guideRow: { stage: tc.stage, moves: tc.moves },
      });
      expect(lv1.arrow, `${tc.lessonKind} level-1 must not emit arrow`).toBeUndefined();

      const lv2 = resolveCoachVisuals({
        cube: tc.cube,
        lessonKind: tc.lessonKind,
        showPlan: true,
        assistance: 2,
        finished: false,
        guideRow: { stage: tc.stage, moves: tc.moves },
      });
      expect(lv2.arrow?.move, `${tc.lessonKind} level-2 must restore exact arrow`).toBe(tc.moves[0]);
    }
  });
});
