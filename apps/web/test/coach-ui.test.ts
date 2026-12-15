import { expect, it } from 'vitest';
import { buildPredicateTables, compileMove } from '@rubik/engine';
import { buildLayout } from '@rubik/renderer';
import { Vector3 } from 'three';
import { explainEvidence, explainStep, formatKeyHint, summarizeComparison } from '../src/coach/copy';
import {
  clearHandoffIfCommitted, clearTabProgress, HANDOFF_KEY, readHandoff, readTabBackup, saveTabBackup, writeHandoff,
} from '../src/coach/handoff';
import { computePieceArrow, landingStickers } from '../src/coach/piece-arrow';
import type { Evidence, ProgressRecord, VerifiedStep } from '../src/coach/protocol';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(k: string) { return map.get(k) ?? null; },
    key(i: number) { return [...map.keys()][i] ?? null; },
    removeItem(k: string) { map.delete(k); },
    setItem(k: string, v: string) { map.set(k, v); },
  };
}

it('reads evidence pieces strictly by role regardless of array order in vi and en', () => {
  const forward: Evidence = {
    reason: 'borrow_and_restore',
    pieces: [{ role: 'target', colors: [0, 1] }, { role: 'borrowed', colors: [0, 2] }],
    steps: [0, 1, 3],
  };
  const reversed: Evidence = { ...forward, pieces: [...forward.pieces].reverse() };

  for (const lang of ['vi', 'en'] as const) {
    expect(explainEvidence(reversed, lang)).toBe(explainEvidence(forward, lang));
  }
  expect(explainEvidence(reversed, 'vi')).toContain('trắng–đỏ');
  expect(explainEvidence(reversed, 'vi')).toContain('trắng–lục');
  expect(explainEvidence(reversed, 'en')).toContain('white–red');
  expect(explainEvidence(reversed, 'en')).toContain('white–green');
});

it('formats all key hint modifiers and step comparison summaries cleanly', () => {
  expect(formatKeyHint('R', 'vi')).toBe('Phím R');
  expect(formatKeyHint('R', 'en')).toBe('Key R');
  expect(formatKeyHint("F'", 'vi')).toBe('Shift + F');
  expect(formatKeyHint('U2', 'en')).toBe('Alt + U');

  const step: VerifiedStep = {
    goal: 'UR',
    moves: ["R'"],
    focus: [{ colors: [0, 1], from: [48, 14], to: [5, 10] }],
    preserved: ['UF', 'UL'],
    after: '0'.repeat(54),
    reasonIds: ['direct_insert'],
    evidence: [{ reason: 'direct_insert', pieces: [{ role: 'target', colors: [0, 1] }], steps: [0, 1] }],
  };
  const alt: VerifiedStep = { ...step, moves: ['D2', 'L', 'D2'] };

  expect(explainStep(step, 'vi').length).toBe(2);
  expect(explainStep(step, 'en').length).toBe(2);
  const comp = summarizeComparison(step, alt, 'en');
  expect(comp.primaryHtm).toBe(1);
  expect(comp.altHtm).toBe(3);
  expect(comp.primaryPreserved).toContain('white–green');
  expect(summarizeComparison(step, undefined, 'vi').altMoves).toBeUndefined();
});

it('keeps handoff until IndexedDB commit matches latest revision and supports tab backup', () => {
  const store = memoryStorage();
  expect(writeHandoff({ version: 1, sessionId: 's1', scrambleMoves: ['R', 'D'], userMoves: [] }, store)).toBe(true);
  expect(readHandoff(store)?.sessionId).toBe('s1');

  // Reject raw sticker strings or illegal moves in handoff
  expect(writeHandoff({ version: 1, sessionId: 'bad', scrambleMoves: ['0'.repeat(54)], userMoves: [] }, store)).toBe(false);

  // Do not delete handoff if confirmed revision is behind latest or session differs
  expect(clearHandoffIfCommitted('s1', 0, 1, store)).toBe(false);
  expect(clearHandoffIfCommitted('other', 1, 1, store)).toBe(false);
  expect(store.getItem(HANDOFF_KEY)).not.toBeNull();

  // Delete once commit matches latest revision for same session
  expect(clearHandoffIfCommitted('s1', 1, 1, store)).toBe(true);
  expect(readHandoff(store)).toBeUndefined();

  // Tab fallback backup for blocked/quota IndexedDB
  const record: ProgressRecord = {
    version: 1,
    sessionId: 's1',
    revision: 3,
    profileId: 'local',
    lessonId: 'cross-white',
    method: 'beginner',
    targetCenter: 0,
    frontCenter: 2,
    scrambleMoves: ['R', 'D'],
    userMoves: ['U'],
    assistance: 1,
    completed: [],
  };
  expect(saveTabBackup(record, store)).toBe(true);
  expect(readTabBackup(store)).toEqual(record);
  clearTabProgress(store);
  expect(readTabBackup(store)).toBeUndefined();
});

it('anchors every 3D arrow directly from the moving piece sticker to its landing destination', () => {
  const layout = buildLayout(3);
  const { edges } = buildPredicateTables();
  const edgePairs = Object.values(edges);

  for (const [faceIdx, face] of [...'URFDLB'].entries()) {
    const normal = new Vector3(...layout.slots[faceIdx * 9 + 4]!.normal);
    const faceEdges = edgePairs.filter(pair => pair.some(i => Math.floor(i / 9) === faceIdx));
    expect(faceEdges.length).toBe(4);

    for (const suffix of ['', "'", '2']) {
      const move = face + suffix;
      const perm = compileMove(move, 3);

      for (const from of faceEdges) {
        const dest = from.map(i => perm[i]!);
        const arrow = computePieceArrow(move, from, dest, layout);
        const startSlot = new Vector3(...layout.slots[arrow.startSticker]!.position);
        const endSlot = new Vector3(...layout.slots[arrow.endSticker]!.position);
        // Project onto the arrow plane (0.08*cellSize above face)
        const startOnPlane = startSlot.clone().addScaledVector(normal, 0.08 * layout.cellSize);
        const endOnPlane = endSlot.clone().addScaledVector(normal, 0.08 * layout.cellSize);

        const shaftStart = arrow.shaftPoints[0]!;
        const coneApex = arrow.tipPosition.clone().addScaledVector(arrow.tipDirection, 0.18 * layout.cellSize);

        // Start of arrow sits right inside the source sticker; cone apex points directly into destination sticker!
        expect(shaftStart.distanceTo(startOnPlane)).toBeLessThan(0.25 * layout.cellSize);
        expect(coneApex.distanceTo(endOnPlane)).toBeLessThan(0.25 * layout.cellSize);
        expect(from).toContain(arrow.startSticker);
        expect(dest).toContain(arrow.endSticker);

        const rings = landingStickers(move, from, [0, 9]);
        expect(rings.highlight).toEqual(from);
        expect(rings.target).toEqual(dest);
      }
    }
  }
});
