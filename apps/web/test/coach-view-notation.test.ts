import { Cube } from '@rubik/engine';
import { displayMove3x3, viewMove } from '@rubik/renderer';
import { expect, it, vi } from 'vitest';
import { formatKeyHint } from '../src/coach/copy';
import { LiveGuide } from '../src/coach/live-guide';
import { LL_CASES } from '../src/coach/ll-cases';
import { llPlanVisibility, splitLLClusters } from '../src/coach/ll-ui';
import { startLLRound } from '../src/coach/ll-trainer';
import { formatAufTurn, formatEquivalentAufList } from '../src/coach/oll-ui';
import {
  formatLLVisibleMoves, formatRecoveryStatus, formatViewMove, IDENTITY_VIEW, viewFacesKey,
} from '../src/coach/view-notation';
import type { FaceName, ViewFaces } from '../src/coach/view-notation';

const ROTATIONS: Record<'x' | 'y' | 'z', ViewFaces> = {
  x: { U: 'F', R: 'R', F: 'D', D: 'B', L: 'L', B: 'U' },
  y: { U: 'U', R: 'B', F: 'R', D: 'D', L: 'F', B: 'L' },
  z: { U: 'L', R: 'U', F: 'F', D: 'R', L: 'D', B: 'B' },
};

function composeView(faces: ViewFaces, axis: 'x' | 'y' | 'z'): ViewFaces {
  const r = ROTATIONS[axis];
  return { U: faces[r.U], R: faces[r.R], F: faces[r.F], D: faces[r.D], L: faces[r.L], B: faces[r.B] };
}

function all24Views(): ViewFaces[] {
  const map = new Map<string, ViewFaces>([[viewFacesKey(IDENTITY_VIEW), IDENTITY_VIEW]]);
  const queue: ViewFaces[] = [IDENTITY_VIEW];
  for (const current of queue) {
    for (const axis of ['x', 'y', 'z'] as const) {
      const next = composeView(current, axis);
      const key = viewFacesKey(next);
      if (!map.has(key)) {
        map.set(key, next);
        queue.push(next);
      }
    }
  }
  return [...map.values()];
}

interface FakeEl {
  tag: string;
  hidden: boolean;
  className: string;
  textContent: string;
  dataset: Record<string, string>;
  attrs: Record<string, string>;
  children: (FakeEl | string)[];
  scrollTop: number;
  classList: { set: Set<string>; add: (c: string) => void; contains: (c: string) => boolean };
  setAttribute: (k: string, v: string) => void;
  append: (...items: (FakeEl | string)[]) => void;
  replaceChildren: () => void;
  getBoundingClientRect: () => { top: number; bottom: number };
  readonly childElementCount: number;
}

function makeFakeEl(tag: string): FakeEl {
  const set = new Set<string>();
  const el: FakeEl = {
    tag,
    hidden: false,
    className: '',
    textContent: '',
    dataset: {},
    attrs: {},
    children: [],
    scrollTop: 0,
    classList: {
      set,
      add(c: string) { set.add(c); },
      contains(c: string) { return set.has(c); },
    },
    setAttribute(k: string, v: string) { this.attrs[k] = v; },
    append(...items: (FakeEl | string)[]) { this.children.push(...items); },
    replaceChildren() { this.children = []; },
    getBoundingClientRect() { return { top: 0, bottom: 200 }; },
    get childElementCount() { return this.children.filter(c => typeof c !== 'string').length; },
  };
  return el;
}

function collectChips(list: FakeEl): FakeEl[] {
  const chips: FakeEl[] = [];
  for (const row of list.children) {
    if (typeof row === 'string') continue;
    for (const child of row.children) {
      if (typeof child !== 'string' && child.className === 'plan-turn') chips.push(child);
    }
  }
  return chips;
}

it('keeps the wide selector in the keyboard hint after changing view', () => {
  expect(formatKeyHint(formatViewMove('Rw', ROTATIONS.y), 'vi')).toBe('Phím W + F');
  expect(formatKeyHint(formatViewMove("Rw'", ROTATIONS.y), 'en')).toBe('Shift + W + F');
  expect(formatKeyHint(formatViewMove('Rw2', ROTATIONS.y), 'vi')).toBe('Alt + W + F');
});

it('round-trips face, prime, double, slice, wide, inner-layer, and rotation moves across all 24 camera views', () => {
  const views = all24Views();
  expect(views).toHaveLength(24);
  const sampleMoves = [
    'U', "U'", 'U2', 'R', "R'", 'R2', 'F', "F'", 'F2', 'D', "D'", 'D2', 'L', "L'", 'L2', 'B', "B'", 'B2',
    'M', "M'", 'M2', 'E', "E'", 'E2', 'S', "S'", 'S2',
    'Rw', "Rw'", 'Rw2', 'Lw', "Lw'", 'Lw2', 'Fw', "Fw'", 'Fw2', 'Uw', "Uw'", 'Uw2', 'Dw', "Dw'", 'Dw2', 'Bw', "Bw'", 'Bw2',
    'r', "r'", 'r2', '2R', "2R'", '2U', '2F',
    'x', "x'", 'x2', 'y', "y'", 'y2', 'z', "z'", 'z2',
  ];
  const baseCube = new Cube(3).applyMoves(['R', 'U', "F'", 'D2', 'L']);

  for (const faces of views) {
    for (const engineMove of sampleMoves) {
      const shown = formatViewMove(engineMove, faces);
      const mappedBack = viewMove(shown, faces as Record<FaceName, FaceName>);
      expect(displayMove3x3(mappedBack), `${engineMove} @ ${viewFacesKey(faces)} -> ${shown}`).toBe(displayMove3x3(engineMove));
      const direct = baseCube.clone().applyMove(engineMove);
      const viaKey = baseCube.clone().applyMove(mappedBack);
      expect(viaKey.equals(direct), `${engineMove} @ ${viewFacesKey(faces)}`).toBe(true);
    }
  }

  // Spot-check concrete Orbit rotations (y = look from right face, y2 = back, x = bottom)
  const viewY = ROTATIONS.y; // F is engine R, R is engine B, L is engine F, B is engine L
  expect(formatViewMove('R', viewY)).toBe('F');
  expect(formatViewMove("R'", viewY)).toBe("F'");
  expect(formatViewMove('R2', viewY)).toBe('F2');
  expect(formatViewMove('Rw', viewY)).toBe('Fw');
  expect(formatViewMove("Rw'", viewY)).toBe("Fw'");
  expect(formatViewMove('Rw2', viewY)).toBe('Fw2');
  expect(formatViewMove('M', viewY)).toBe("S'");
  expect(formatViewMove("M'", viewY)).toBe('S');
  expect(formatViewMove('M2', viewY)).toBe('S2');
  expect(formatViewMove('E', viewY)).toBe('E');
  expect(formatViewMove('S', viewY)).toBe('M');
});

it('repaints LiveGuide playlist for Orbit view changes, caches by view, preserves progress, and keeps engine rows intact', () => {
  const panel = makeFakeEl('section');
  const list = makeFakeEl('div');
  const replaceSpy = vi.spyOn(list, 'replaceChildren');
  vi.stubGlobal('document', {
    getElementById: (id: string) => (id === 'coach-plan' ? panel : id === 'plan-moves' ? list : null),
    createElement: (tag: string) => makeFakeEl(tag),
  });

  const guide = new LiveGuide(() => {});
  try {
    const startCube = new Cube(3).applyMoves(['z2', 'R', 'U', "R'"]);
    const rows = [
      { stage: 'pll' as const, moves: ['M2', 'U', "Rw'", 'F2', "M'"] },
    ];
    guide.rows = rows;
    // Set internal state via advance on a legal first move after seeding state
    const afterM2 = startCube.clone().applyMove('M2');
    // Seed state cleanly through undo/sync-free helper path: simulate first paint, then advance
    (guide as unknown as { state: string }).state = startCube.toString();

    guide.paint('vi', true, false, false, false, undefined, IDENTITY_VIEW);
    expect(panel.hidden).toBe(false);
    expect(collectChips(list).map(c => c.textContent)).toEqual(['M2', 'U', "Rw'", 'F2', "M'"]);
    expect(collectChips(list)[0]!.classList.contains('is-next')).toBe(true);
    expect(replaceSpy).toHaveBeenCalledTimes(1);

    // Calling paint again with the same camera view must hit cache (0 DOM rebuilds)
    guide.paint('vi', true, false, false, false, undefined, IDENTITY_VIEW);
    expect(replaceSpy).toHaveBeenCalledTimes(1);

    // Advance 1 move (M2) -> first chip is-done, second chip is-next
    guide.advance('M2', afterM2.toString());
    expect(guide.following).toBe(true);
    guide.paint('vi', true, false, false, false, undefined, IDENTITY_VIEW);
    expect(replaceSpy).toHaveBeenCalledTimes(2);
    let chips = collectChips(list);
    expect(chips.map(c => c.textContent)).toEqual(['M2', 'U', "Rw'", 'F2', "M'"]);
    expect(chips[0]!.classList.contains('is-done')).toBe(true);
    expect(chips[1]!.classList.contains('is-next')).toBe(true);

    // Orbit to viewY WITHOUT making any cube move -> chips switch to viewer notation & preserve progress!
    const viewY = ROTATIONS.y;
    guide.paint('vi', true, false, false, false, undefined, viewY);
    expect(replaceSpy).toHaveBeenCalledTimes(3);
    chips = collectChips(list);
    expect(chips.map(c => c.textContent)).toEqual(['S2', 'U', "Fw'", 'L2', 'S']);
    expect(chips[0]!.classList.contains('is-done')).toBe(true);
    expect(chips[1]!.classList.contains('is-next')).toBe(true);
    expect(chips[1]!.attrs['aria-current']).toBe('step');

    // Internal engine rows & queue remain strictly in engine coordinates
    expect(guide.rows[0]!.moves).toEqual(['U', "Rw'", 'F2', "M'"]);
    expect(guide.queue[0]!.moves).toEqual(['M2', 'U', "Rw'", 'F2', "M'"]);

    // Repeated paint at viewY hits cache (no extra rebuild)
    guide.paint('vi', true, false, false, false, undefined, viewY);
    expect(replaceSpy).toHaveBeenCalledTimes(3);
  } finally {
    guide.dispose();
    vi.unstubAllGlobals();
  }
});

it('never leaks hidden LL Trainer plan on Orbit and formats LL clusters, recovery status, and AUF notes per view', () => {
  const panel = makeFakeEl('section');
  const list = makeFakeEl('div');
  vi.stubGlobal('document', {
    getElementById: (id: string) => (id === 'coach-plan' ? panel : id === 'plan-moves' ? list : null),
    createElement: (tag: string) => makeFakeEl(tag),
  });

  const guide = new LiveGuide(() => {});
  try {
    const oll24 = LL_CASES.find(c => c.id === 'OLL 24')!; // Rw U R' U' Rw' F R F'
    const round = startLLRound(oll24);
    guide.rows = [{ stage: 'oll', pattern: oll24.id, llCaseId: oll24.id, moves: oll24.algorithm.slice() }];
    const clusters = splitLLClusters(oll24.algorithm);

    // Before requesting hints (chunksShown = 0): Orbiting must NOT reveal #coach-plan
    const hiddenVis = llPlanVisibility(round, 0, false, clusters);
    expect(hiddenVis).toEqual({ visible: false, maxMoves: 0 });
    guide.paint('vi', hiddenVis.visible, true, false, true, hiddenVis.maxMoves, ROTATIONS.y);
    expect(panel.hidden).toBe(true);
    expect(collectChips(list)).toHaveLength(0);

    // After requesting chunk 1: only chunk 1 moves are shown, converted to viewY
    const chunk1Vis = llPlanVisibility(round, 1, false, clusters);
    expect(chunk1Vis.visible).toBe(true);
    guide.paint('vi', chunk1Vis.visible, true, false, false, chunk1Vis.maxMoves, ROTATIONS.y);
    expect(panel.hidden).toBe(false);
    const expectedChunk1Y = clusters[0]!.map(m => formatViewMove(m, ROTATIONS.y));
    expect(collectChips(list).map(c => c.textContent)).toEqual(expectedChunk1Y);
    expect(formatLLVisibleMoves(clusters, 1, ROTATIONS.y)).toBe(expectedChunk1Y.join(' '));

    // Recovery status adapts to view in both VI and EN
    expect(formatRecoveryStatus('cross', "R'", 'vi', ROTATIONS.y)).toContain("Đi F'");
    expect(formatRecoveryStatus('pll', 'M2', 'en', ROTATIONS.y)).toContain('Play S2');

    // Equivalent AUF hints adapt when top face is tilted by Orbit (e.g. x rotation maps engine U to B)
    const viewX = ROTATIONS.x; // U:F, F:D, D:B, B:U -> inverse maps engine U -> B
    expect(formatAufTurn(0, 1, 'vi', viewX)).toBe('B');
    expect(formatAufTurn(0, 2, 'en', viewX)).toBe('B2');
    expect(formatAufTurn(0, 3, 'en', viewX)).toBe("B'");
    expect(formatEquivalentAufList([0, 2], 0, 'vi', viewX)).toBe('Giữ nguyên · B2');
    expect(formatEquivalentAufList([1, 3], 0, 'en', viewX)).toBe("B · B'");
  } finally {
    guide.dispose();
    vi.unstubAllGlobals();
  }
});
