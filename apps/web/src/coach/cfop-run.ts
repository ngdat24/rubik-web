import { Cube, isSolved } from '@rubik/engine';
import type { CubeState } from '@rubik/engine';
import { WCA_SCRAMBLE_GEN_VERSION, wcaScrambleCandidate } from '../../../../shared/wca-scramble.mjs';
import { recognizeF2L } from './f2l-recognition.js';
import { recognizePLL } from './pll.js';
import type { ProgressRecord } from './protocol.js';

export type CFOPProfile = 'standard' | 'xcross-zbll' | 'xxcross-1lll';
export const CFOP_PROFILES = ['standard', 'xcross-zbll', 'xxcross-1lll'] as const;
export const DEFAULT_CFOP_PROFILE: CFOPProfile = 'standard';

export const CFOP_RUN_LESSON_ID = 'cfop-run';
export const CFOP_XCROSS_LESSON_ID = 'cfop-run-xcross';
export const CFOP_XXCROSS_LESSON_ID = 'cfop-run-xxcross';

export function normalizeCFOPProfile(profile?: CFOPProfile | string): CFOPProfile {
  if (profile === 'xcross-zbll' || profile === 'xcross-2lll') return 'xcross-zbll';
  if (profile === 'xxcross-1lll') return 'xxcross-1lll';
  return 'standard';
}

export function cfopLessonIdForProfile(profile: CFOPProfile): string {
  if (profile === 'xcross-zbll') return CFOP_XCROSS_LESSON_ID;
  if (profile === 'xxcross-1lll') return CFOP_XXCROSS_LESSON_ID;
  return CFOP_RUN_LESSON_ID;
}

export function cfopProfileFromLessonId(lessonId?: string): CFOPProfile | undefined {
  if (lessonId === CFOP_RUN_LESSON_ID) return 'standard';
  if (lessonId === CFOP_XCROSS_LESSON_ID) return 'xcross-zbll';
  if (lessonId === CFOP_XXCROSS_LESSON_ID) return 'xxcross-1lll';
  return undefined;
}

export function cfopQueryParamForProfile(profile: CFOPProfile): string {
  if (profile === 'xcross-zbll') return 'cfop-xcross';
  if (profile === 'xxcross-1lll') return 'cfop-xxcross';
  return 'cfop';
}

export function cfopProfileFromQueryParam(raw: string | null): CFOPProfile | undefined {
  if (raw === 'cfop') return 'standard';
  if (raw === 'cfop-xcross') return 'xcross-zbll';
  if (raw === 'cfop-xxcross') return 'xxcross-1lll';
  return undefined;
}

export const CFOP_STAGES = ['cross', 'f2l', 'oll', 'pll', 'auf'] as const;
export type CFOPStep = typeof CFOP_STAGES[number];
export type CFOPStage = CFOPStep | 'solved';
type Assistance = ProgressRecord['assistance'];

/** Return the earliest unmet goal in the current center frame, including skips. */
export function detectCFOPStage(state: CubeState, targetCenter = 0, frontCenter = 2): CFOPStage {
  if (isSolved(state, 3)) return 'solved';
  const pairs = recognizeF2L(state, targetCenter);
  if (!pairs.crossSolved) return 'cross';
  if (!pairs.f2lSolved) return 'f2l';
  const last = recognizePLL(state, targetCenter, frontCenter);
  if (!last.ollSolved) return 'oll';
  return last.phase === 'auf' ? 'auf' : 'pll';
}

/** Pass a plan only after its next move was verified and it still has moves left.
 * A slice can even shift centers mid-plan. Undo and deviation drop the plan. */
export function resolveCFOPActiveStage(
  actual: CFOPStage, remainingPlan?: CFOPStep,
): CFOPStage {
  return actual === 'solved' ? actual : remainingPlan ?? actual;
}

/** Reuse the individual lesson controllers. PLL also owns AUF and the final card. */
export function cfopLessonFor(stage: CFOPStage) {
  if (stage === 'f2l') return 'f2l-four';
  return stage === 'auf' || stage === 'solved' ? 'pll' : stage;
}

/** Generate a deterministic WCA 3x3 random-state scramble from solved White-U / Green-F (no hidden z2). */
export function generateCFOPRunScramble(seed: string): string[] {
  for (let i = 0; i < 128; i++) {
    const moves = wcaScrambleCandidate(seed, 3, i, WCA_SCRAMBLE_GEN_VERSION, 0);
    const cube = new Cube(3).applyMoves(moves);
    if (detectCFOPStage(cube.state) === 'cross') return moves;
  }
  throw new Error('Could not generate unsolved CFOP WCA scramble');
}

// ProgressRecord v1 already stores the overall maximum. Keep at most one
// per-stage tag and one result in completed, even on repeated undo/solve.
function levelFor(tags: readonly string[], stage: CFOPStep): Assistance {
  for (const level of [3, 2, 1] as const) {
    if (tags.includes(`assist:${stage}:${level}`)) return level;
  }
  return 0;
}

export function recordCFOPStageAssist(tags: readonly string[], stage: CFOPStage, level: Assistance): string[] {
  if (stage === 'solved' || level <= levelFor(tags, stage)) return tags.slice();
  const prefix = `assist:${stage}:`;
  return [...tags.filter(tag => !tag.startsWith(prefix)), prefix + level];
}

export function summarizeCFOPRun(stage: CFOPStage, tags: readonly string[], maxAssist: Assistance) {
  const current = stage === 'solved' ? CFOP_STAGES.length : CFOP_STAGES.indexOf(stage);
  const stages = CFOP_STAGES.map((id, i) => ({
    id, assistance: levelFor(tags, id),
    status: i < current ? 'done' : i === current ? 'active' : 'pending',
  } as const));
  const independent = maxAssist === 0 && stages.every(s => s.assistance === 0);
  return { stages, independent };
}

export function recordCFOPCompletion(tags: readonly string[], revision: number, maxAssist: Assistance): string[] {
  const { independent } = summarizeCFOPRun('solved', tags, maxAssist);
  const result = independent ? 'independent' : 'assisted';
  return [...tags.filter(tag => !tag.startsWith('cfop:')), `cfop:${result}:${revision}`];
}
