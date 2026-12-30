import { f2lNumber } from './coach/f2l-cases.js';
import { lastLayerName, pllDrillNames, slotCode } from './coach/case-names.js';
import { LiveGuide } from './coach/live-guide.js';
import type { PlanRow } from './coach/live-route.js';
import {
  formatLLVisibleMoves, formatRecoveryStatus, formatViewMove, viewFacesKey,
} from './coach/view-notation.js';
import type { ViewFaces } from './coach/view-notation.js';
import { CubeController } from '@rubik/controller';
import { crossSolved, Cube, invert } from '@rubik/engine';
import { CubeRenderer, displayMove3x3, viewMove, viewRotation, WESTERN_COLORS } from '@rubik/renderer';
import type { CameraPose } from '@rubik/renderer';
import {
  CFOP_RUN_LESSON_ID, cfopLessonFor, detectCFOPStage,
  recordCFOPCompletion, recordCFOPStageAssist, resolveCFOPActiveStage, summarizeCFOPRun,
} from './coach/cfop-run.js';
import type { CFOPStage, CFOPStep } from './coach/cfop-run.js';
import { CoachClient } from './coach/client.js';
import {
  f2lCaseLabel, formatKeyHint,
  LEARNING_TRACKS, ollCaseName, pieceName, pllCaseName, readCoachLang,
  saveCoachLang, slotIdToName, UI_COPY,
} from './coach/copy.js';
import type { CoachLang } from './coach/copy.js';
import { recognizeF2L } from './coach/f2l-recognition.js';
import {
  advanceF2LPlan, canProceedToOll, createF2LPlanState, extractF2LPairCheckpoints,
  f2lCarryOverHistory, f2lMoveHighlights, f2lNeedsInitialZ2, f2lPieceCues,
  f2lRestartMoves, isF2LLesson, pickF2LSlot,
} from './coach/f2l-ui.js';
import type { CoachLessonKind, F2LPlanState } from './coach/f2l-ui.js';
import {
  cfopMoves, clearHandoffIfCommitted, clearTabProgress, newCoachSessionId, readActiveSessionId, readHandoff, readTabBackup, saveActiveSessionId, saveTabBackup,
} from './coach/handoff.js';
import type { CoachHandoff } from './coach/handoff.js';
import {
  generateLiveCFOPRunScramble, generateLiveCrossScramble, generateLiveF2LFourScramble,
  generateLiveF2LPracticeScramble, generateLiveOLLPracticeScramble, generateLivePLLPracticeScramble,
  isLegacyCrossFDScramble, isUntouchedLegacySampleRecord, isUsableHandoff,
} from './coach/live-scrambles.js';
import { LL_GROUPS } from './coach/ll-cases.js';
import type { LLCase, LLKind } from './coach/ll-cases.js';
import {
  buildLLChoices, checkLLSolved, llPreset, pickNextLLCase,
  scoreLLRound, startLLRound,
} from './coach/ll-trainer.js';
import type { LLRound, LLStats } from './coach/ll-trainer.js';
import {
  advanceLLHintChunk, applyLLGuess, canGuessLLRound, casesForLLKind, describeLLLiveAnswer,
  evaluateLLCubeStatus, groupsForLLKind, llPlanVisibility, nextLLRotation, readLLStats,
  splitLLClusters, summarizeLLStats, writeLLStats,
} from './coach/ll-ui.js';
import type { LLPracticeMode } from './coach/ll-ui.js';
import { recognizeOLL } from './coach/oll.js';
import {
  advanceOLLPlan, buildOLLPracticeScramble, createOLLPlanState, formatEquivalentAufList,
  isOLLComplete, OLL_CASE_MINI_GRID, OLL_CORNER_CASES, OLL_EDGE_CASES,
  ollMoveHighlights, shouldCarryOverToOLL,
} from './coach/oll-ui.js';
import type { OLLPlanState } from './coach/oll-ui.js';
import { recognizePLL } from './coach/pll.js';
import {
  advancePLLPlan, buildPLLPracticeScramble, createPLLPlanState,
  PLL_AUF_CASES, PLL_CASE_GLYPH, PLL_CORNER_CASES, PLL_EDGE_CASES,
  pllMoveHighlights, shouldCarryOverToPLL,
} from './coach/pll-ui.js';
import type { PLLPlanState } from './coach/pll-ui.js';
import { landingStickers, mountPieceArrow } from './coach/piece-arrow.js';
import type {
  CoachReply, F2LReply, F2LStep, OLLCase, OLLReply, OLLStep, PLLCase, PLLReply, PLLStep, ProgressRecord, VerifiedStep,
} from './coach/protocol.js';
import './theme-tokens.css';
import { mountNavigation } from './navigation.js';
import { attachDrag } from './drag.js';
import { attachKeyboard } from './keyboard.js';
import { createViewFacesReader } from './view-faces-cache.js';
import { bindShadingToggle, readCubeShadingDisabled } from './cube-shading.js';
import './learn.css';

const DEMO_LOCK = 'COACH_DEMO_PLAYING';
const PROFILE_ID = 'local';
const CROSS_LESSON_ID = 'cross-white';
const F2L_LESSON_ID = 'f2l-pair';
const F2L_FOUR_LESSON_ID = 'f2l-four';
const OLL_LESSON_ID = 'oll-two-look';
const PLL_LESSON_ID = 'pll-two-look';
const SWATCH_HEX = ['#f8fafc', '#dc2626', '#16a34a', '#facc15', '#f97316', '#2563eb'] as const;

const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;

const viewport = el('viewport');
const renderer = new CubeRenderer(viewport, {
  theme: WESTERN_COLORS,
  optimize: true,
  fillLightIntensity: 1.2,
  disableShading: readCubeShadingDisabled(),
});
const detachShading = bindShadingToggle(
  document.getElementById('coach-shading') as HTMLButtonElement | null,
  disabled => renderer.setShadingDisabled(disabled),
);
const viewFaces = createViewFacesReader(renderer, () => viewport, () => 3);
const readViewFaces = () => viewFaces.read();
const pieceArrow = mountPieceArrow(renderer);
const controller = new CubeController(renderer);
const client = new CoachClient();
const guide = new LiveGuide(renderState);
let showPlan = true;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const initialPose = renderer.getCameraPose();

let lang: CoachLang = readCoachLang();
let lessonKind: CoachLessonKind = 'cross';
let fullRun = false;
let cfopStage: CFOPStage = 'cross';
let llTrainer = false;
let llKind: LLKind = 'oll';
let llMode: LLPracticeMode = 'mix';
let llGroup: LLCase['group'] = 'dot';
const llStats: LLStats = readLLStats();
let llStatsPersisted = true;
let llRound: LLRound | undefined;
let llRotation = 0;
let llOffset = 0;
let llSetupMoves: string[] = [];
let llUserMoves: string[] = [];
let llChoices: LLCase[] = [];
let llClusters: string[][] = [];
let llChunksShown = 0;
let llWeakEmpty = false;
let sessionId = newCoachSessionId();
let revision = 0;
let requestSeq = 0;
const method = 'cfop';
let lessonReady = false;
const targetCenter = 0; // White
const frontCenter = 2; // Green
let scrambleMoves: string[] = [];
let userMoves: string[] = [];
let assistance: 0 | 1 | 2 | 3 = 0;
let maxAssistanceUsed: 0 | 1 | 2 | 3 = 0;
let completed: string[] = [];
let selfPractice = false;
let pendingHandoff: CoachHandoff | undefined;

let currentStep: VerifiedStep | undefined;
let stepBaseCube: Cube | undefined;
let pickedGoal: string | undefined;
let stepRing: VerifiedStep[] = [];
let ringIndex = 0;
let altLoadedForRev = -1;
let f2lPlan: F2LPlanState | undefined;
let f2lAltRing: F2LStep[] = [];
let f2lAltIndex = 0;
let f2lAltBaseCube: Cube | undefined;
let f2lAltLoadedForRev = -1;
let selectedF2LSlotId: string | undefined;
let explicitF2LSlotId: string | undefined;
let justSolvedSlotId: string | undefined;
let drillSlotId: string | undefined;
let f2lSolvedIds = new Set<string>();
let f2lKnownSolvedOrder: string[] = [];
let explicitAltActive = false;
let ollPlan: OLLPlanState | undefined;
let ollAltRing: OLLStep[] = [];
let ollAltIndex = 0;
let ollAltBaseCube: Cube | undefined;
let ollAltLoadedForRev = -1;
let lastOLLPracticeCase: { caseId: OLLCase; auf: number } | undefined;
let ollPrevPhase: 'blocked' | 'edges' | 'corners' | 'done' | undefined;
let ollEdgesJustSolved = false;
let pllPlan: PLLPlanState | undefined;
let pllAltRing: PLLStep[] = [];
let pllAltIndex = 0;
let pllAltBaseCube: Cube | undefined;
let pllAltLoadedForRev = -1;
let lastPLLPracticeCase: { caseId: PLLCase; rotation: number } | undefined;
let pllPrevPhase: 'blocked' | 'corners' | 'edges' | 'auf' | 'done' | undefined;
let pllTransitionNote: 'corners' | 'edges' | undefined;
let noAltNotice = false;
let lastStatus: CoachReply['status'] | F2LReply['status'] | OLLReply['status'] | PLLReply['status'] | 'idle' | 'loading' | 'offline' = 'idle';
let isUndoing = false;
let storageMode: 'indexeddb' | 'tab' | 'memory' = 'indexeddb';
let customFooterNote = '';

let peekReturnPose: CameraPose | undefined;
let demo: { camera: CameraPose; state: Uint8Array; timeout?: number } | undefined;
let saveTimer: number | undefined;
let saveGen = 0;
let progressCleared = false;
let disposed = false;

let previousView = readViewFaces();
let pendingView = previousView;
let renderedViewKey = viewFacesKey(previousView);
let keyHintVersion = 0;
let lastKeyHintVersion = -1;
let lastKeyHintViewKey = '';
let hideTurn: number | undefined;
let unmountHeader: (() => void) | undefined;

function copy() { return UI_COPY[lang]; }

function whiteFaceIndex(cube: Cube): number {
  return [0, 1, 2, 3, 4, 5].find(face => cube.state[face * 9 + 4] === targetCenter) ?? 0;
}

function nextRequestId(): string {
  return `r-${++requestSeq}`;
}

function resetViewHint(): void {
  previousView = pendingView = readViewFaces();
  keyHintVersion += 1;
  clearTimeout(hideTurn);
  el('view-turn').textContent = '';
}

function currentLessonId(): string {
  if (fullRun) return CFOP_RUN_LESSON_ID;
  if (lessonKind === 'pll') return PLL_LESSON_ID;
  if (lessonKind === 'oll') return OLL_LESSON_ID;
  if (lessonKind === 'f2l-four') return F2L_FOUR_LESSON_ID;
  return lessonKind === 'f2l' ? F2L_LESSON_ID : CROSS_LESSON_ID;
}

function syncLessonUrl(): void {
  try {
    const url = new URL(location.href);
    url.searchParams.set('lesson', llTrainer ? 'll' : fullRun ? 'cfop' : lessonKind);
    history.replaceState(history.state, '', url);
  } catch { /* Non-browser environments. */ }
}

function isLessonFinished(cube: Cube): boolean {
  if (cube.isSolved()) return true;
  if (fullRun || lessonKind === 'pll') return false;
  if (lessonKind === 'oll') return isOLLComplete(recognizeOLL(cube.state, targetCenter, frontCenter));
  if (isF2LLesson(lessonKind)) return recognizeF2L(cube.state, targetCenter).f2lSolved;
  return crossSolved(cube.state, whiteFaceIndex(cube));
}

function activeCFOPPlanStage(): CFOPStep | undefined {
  if (guide.lockedStage) return guide.lockedStage;
  if (f2lPlan?.remaining.length) return 'f2l';
  if (ollPlan?.remaining.length) return 'oll';
  if (pllPlan?.remaining.length) return pllPlan.step.phase === 'auf' ? 'auf' : 'pll';
  return undefined;
}

function syncF2LKnownSolved(state: Uint8Array, reset = false): void {
  const rec = recognizeF2L(state, targetCenter);
  if (!rec.crossSolved) {
    if (reset) {
      f2lSolvedIds = new Set();
      f2lKnownSolvedOrder = [];
    }
    return;
  }
  const solvedNow = rec.slots.filter(s => s.solved).map(s => s.id);
  f2lSolvedIds = new Set(solvedNow);
  if (reset) {
    f2lKnownSolvedOrder = solvedNow.slice();
  } else {
    for (const id of solvedNow) {
      if (!f2lKnownSolvedOrder.includes(id)) f2lKnownSolvedOrder.push(id);
    }
  }
}

function clearStagePlans(): void {
  explicitAltActive = false;
  currentStep = undefined;
  stepBaseCube = undefined;
  pickedGoal = undefined;
  stepRing = [];
  ringIndex = 0;
  altLoadedForRev = -1;
  f2lPlan = undefined;
  f2lAltRing = [];
  f2lAltIndex = 0;
  f2lAltBaseCube = undefined;
  f2lAltLoadedForRev = -1;
  selectedF2LSlotId = undefined;
  explicitF2LSlotId = undefined;
  ollPlan = undefined;
  ollAltRing = [];
  ollAltIndex = 0;
  ollAltBaseCube = undefined;
  ollAltLoadedForRev = -1;
  ollEdgesJustSolved = false;
  pllPlan = undefined;
  pllAltRing = [];
  pllAltIndex = 0;
  pllAltBaseCube = undefined;
  pllAltLoadedForRev = -1;
  pllTransitionNote = undefined;
}

function syncFullRunStage(resetAssistOnChange = false): CFOPStage {
  const actual = detectCFOPStage(controller.cube.state, targetCenter, frontCenter);
  const nextStage = resolveCFOPActiveStage(actual, activeCFOPPlanStage());
  const prevStage = cfopStage;
  const nextLesson = cfopLessonFor(nextStage);
  cfopStage = nextStage;
  if (lessonKind !== nextLesson) {
    lessonKind = nextLesson;
    clearStagePlans();
    if (resetAssistOnChange) {
      assistance = 0;
      noAltNotice = false;
    }
    if (isF2LLesson(lessonKind)) {
      syncF2LKnownSolved(controller.cube.state, true);
    } else if (lessonKind === 'oll') {
      ollPrevPhase = recognizeOLL(controller.cube.state, targetCenter, frontCenter).phase;
    } else if (lessonKind === 'pll') {
      pllPrevPhase = recognizePLL(controller.cube.state, targetCenter, frontCenter).phase;
    }
    renderStaticText();
  } else if (resetAssistOnChange && prevStage !== nextStage) {
    assistance = 0;
    noAltNotice = false;
  }
  return nextStage;
}

function buildRecord(): ProgressRecord {
  return {
    version: 1,
    sessionId,
    revision,
    profileId: PROFILE_ID,
    lessonId: currentLessonId(),
    method,
    targetCenter,
    frontCenter,
    scrambleMoves: scrambleMoves.slice(),
    userMoves: userMoves.slice(),
    assistance: maxAssistanceUsed,
    completed: completed.slice(),
  };
}

function persistProgress(immediate = false): void {
  clearTimeout(saveTimer);
  if (llTrainer || !lessonReady || disposed || demo || progressCleared) return;
  const gen = saveGen;
  const run = () => {
    if (disposed || demo || progressCleared || gen !== saveGen) return;
    const record = buildRecord();
    saveActiveSessionId(record.sessionId);
    if (storageMode !== 'indexeddb') {
      if (!saveTabBackup(record)) storageMode = 'memory';
      renderStorageNotice();
    }
    void client.progress({ action: 'save', record }).then(res => {
      if (disposed || progressCleared || gen !== saveGen) return;
      if (res.status === 'saved' || res.status === 'stale') {
        storageMode = 'indexeddb';
        clearHandoffIfCommitted(record.sessionId, res.record.revision, revision);
      } else if (res.status === 'blocked' || res.status === 'quota' || res.status === 'unavailable') {
        storageMode = saveTabBackup(buildRecord()) ? 'tab' : 'memory';
      }
      renderStorageNotice();
    });
  };
  if (immediate) run();
  else saveTimer = window.setTimeout(run, 260);
}

function bumpAssistance(level: 1 | 2 | 3): void {
  let changed = false;
  if (level > maxAssistanceUsed) {
    maxAssistanceUsed = level;
    changed = true;
  }
  if (fullRun) {
    const nextCompleted = recordCFOPStageAssist(completed, cfopStage, level);
    if (nextCompleted.length !== completed.length || nextCompleted.some((t, i) => t !== completed[i])) {
      completed = nextCompleted;
      changed = true;
    }
  }
  if (changed) {
    revision += 1;
    progressCleared = false;
    persistProgress(true);
  }
}

function renderStorageNotice(): void {
  const c = copy();
  const node = el('coach-storage-notice');
  let text = '';
  if (llTrainer) {
    if (!llStatsPersisted) text = c.llStorageMemoryNote;
  } else if (customFooterNote) {
    text = customFooterNote;
  } else if (storageMode === 'memory') {
    text = c.storageMemoryOnly;
  } else if (storageMode === 'tab') {
    text = c.storageTabOnly;
  }
  node.textContent = text;
  node.hidden = !text;
  const footer = document.querySelector<HTMLElement>('.panel-footer');
  if (footer) footer.hidden = node.hidden;
}

function hubStageIcon(trackId: string): string {
  const dim = 'rgba(148,163,184,0.28)';
  const white = '#f8fafc';
  const teal = '#2dd4bf';
  const yellow = '#facc15';
  const cell = (x: number, y: number, fill: string) =>
    `<rect x="${x}" y="${y}" width="4.5" height="4.5" rx="1" fill="${fill}"/>`;
  const grid = (fills: readonly string[]) => {
    const pos = [2, 7.75, 13.5];
    let out = '';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) out += cell(pos[c]!, pos[r]!, fills[r * 3 + c]!);
    }
    return out;
  };
  switch (trackId) {
    case 'cfop-cross':
      return `<svg class="hub-icon" viewBox="0 0 20 20" aria-hidden="true">${grid([dim, white, dim, white, white, white, dim, white, dim])}</svg>`;
    case 'cfop-f2l':
      return `<svg class="hub-icon" viewBox="0 0 20 20" aria-hidden="true">${grid([dim, dim, dim, dim, dim, teal, white, white, teal])}</svg>`;
    case 'cfop-f2l-four':
      return `<svg class="hub-icon" viewBox="0 0 20 20" aria-hidden="true">${grid([dim, dim, dim, teal, teal, teal, teal, teal, teal])}</svg>`;
    case 'cfop-oll':
      return `<svg class="hub-icon" viewBox="0 0 20 20" aria-hidden="true">${grid([yellow, yellow, yellow, yellow, yellow, yellow, yellow, yellow, yellow])}</svg>`;
    case 'cfop-pll':
      return `<svg class="hub-icon" viewBox="0 0 20 20" aria-hidden="true">`
        + `<rect x="3" y="3" width="14" height="14" rx="2.5" fill="rgba(250,204,21,0.18)" stroke="${yellow}" stroke-width="1.4"/>`
        + `<path d="M6.5 8h7m0 0-2-2m2 2-2 2M13.5 12h-7m0 0 2-2m-2 2 2 2" fill="none" stroke="${teal}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`
        + `</svg>`;
    case 'cfop-run':
      return `<svg class="hub-icon" viewBox="0 0 20 20" aria-hidden="true">`
        + `<polygon points="10,2 17,6 10,10 3,6" fill="${yellow}" opacity="0.9"/>`
        + `<polygon points="3,6 10,10 10,18 3,14" fill="${teal}" opacity="0.85"/>`
        + `<polygon points="17,6 10,10 10,18 17,14" fill="${white}" opacity="0.8"/>`
        + `</svg>`;
    default:
      return `<svg class="hub-icon" viewBox="0 0 20 20" aria-hidden="true">`
        + `<rect x="4" y="4" width="12" height="12" rx="2" fill="${yellow}" opacity="0.88"/>`
        + `<rect x="4" y="1.5" width="12" height="1.6" rx="0.8" fill="#ef4444"/>`
        + `<rect x="4" y="16.9" width="12" height="1.6" rx="0.8" fill="#3b82f6"/>`
        + `<rect x="1.5" y="4" width="1.6" height="12" rx="0.8" fill="#22c55e"/>`
        + `<rect x="16.9" y="4" width="1.6" height="12" rx="0.8" fill="#f97316"/>`
        + `</svg>`;
  }
}

function renderHubTracks(): void {
  const c = copy();
  const host = el('hub-tracks');
  host.innerHTML = '';
  const groups: readonly { key: 'lesson' | 'practice'; label: string }[] = [
    { key: 'lesson', label: c.hubGroupLessons },
    { key: 'practice', label: c.hubGroupPractice },
  ];
  for (const grp of groups) {
    const items = LEARNING_TRACKS.filter(track => track.group === grp.key);
    if (!items.length) continue;
    const section = document.createElement('div');
    section.className = 'hub-group';
    section.setAttribute('role', 'group');
    section.setAttribute('aria-label', grp.label);

    const heading = document.createElement('span');
    heading.className = 'hub-group-title';
    heading.textContent = grp.label;
    section.append(heading);

    const list = document.createElement('div');
    list.className = 'hub-list';
    for (const track of items) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'hub-item';
      item.disabled = !track.active;
      item.dataset.active = String(track.active);
      const isCurrent = (!llTrainer && track.id === 'cfop-run' && fullRun)
        || (!llTrainer && !fullRun && track.id === 'cfop-cross' && lessonKind === 'cross')
        || (!llTrainer && !fullRun && track.id === 'cfop-f2l' && lessonKind === 'f2l')
        || (!llTrainer && !fullRun && track.id === 'cfop-f2l-four' && lessonKind === 'f2l-four')
        || (!llTrainer && !fullRun && track.id === 'cfop-oll' && lessonKind === 'oll')
        || (!llTrainer && !fullRun && track.id === 'cfop-pll' && lessonKind === 'pll');
      item.dataset.current = String(isCurrent);
      if (isCurrent) item.setAttribute('aria-current', 'page');

      const main = document.createElement('span');
      main.className = 'hub-item-main';
      const title = document.createElement('span');
      title.className = 'hub-item-title';
      title.textContent = track.title[lang];
      const meta = document.createElement('span');
      meta.className = 'hub-item-meta';
      meta.textContent = track.meta[lang];
      main.append(title, meta);

      const chevron = document.createElement('span');
      chevron.className = 'hub-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.textContent = '›';

      item.innerHTML = hubStageIcon(track.id);
      item.append(main, chevron);

      if (track.active) {
        item.onclick = () => {
          (el('learning-hub') as HTMLDetailsElement).open = false;
          if (track.id === 'cfop-run' && (llTrainer || !fullRun)) {
            enterCFOPRunLesson(!llTrainer);
          } else if (track.id === 'cfop-pll' && (llTrainer || fullRun || lessonKind !== 'pll')) {
            enterPLLLesson(!llTrainer, false);
          } else if (track.id === 'cfop-oll' && (llTrainer || fullRun || lessonKind !== 'oll')) {
            enterOLLLesson(!llTrainer, false);
          } else if (track.id === 'cfop-f2l-four' && (llTrainer || fullRun || lessonKind !== 'f2l-four')) {
            enterF2LFourLesson(!llTrainer);
          } else if (track.id === 'cfop-f2l' && (llTrainer || fullRun || lessonKind !== 'f2l')) {
            enterF2LLesson(!llTrainer);
          } else if (track.id === 'cfop-cross' && (llTrainer || fullRun || lessonKind !== 'cross')) {
            enterCrossLesson(!llTrainer);
          }
        };
      }
      list.append(item);
    }
    section.append(list);
    host.append(section);
  }
}

function mountSharedHeader(): void {
  unmountHeader?.();
  unmountHeader = mountNavigation(lang === 'en');
  const header = document.querySelector('header');
  if (!header) return;
  const c = copy();
  const langBtn = document.createElement('button');
  langBtn.id = 'coach-lang';
  langBtn.type = 'button';
  langBtn.className = 'nav-icon-btn coach-lang-nav';
  langBtn.textContent = c.langSwitch;
  langBtn.setAttribute('aria-label', c.langSwitchAria);
  langBtn.title = c.langSwitchAria;
  langBtn.onclick = () => {
    lang = lang === 'vi' ? 'en' : 'vi';
    saveCoachLang(lang);
    const url = new URL(location.href);
    url.searchParams.set('lang', lang);
    history.replaceState(history.state, '', url);
    mountSharedHeader();
    renderStaticText();
    renderState();
    button('coach-lang').focus({ preventScroll: true });
  };
  const profile = header.querySelector('#nav-profile-panel');
  if (profile) profile.before(langBtn);
  else header.append(langBtn);
  for (const link of header.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const target = new URL(link.href, location.href);
    if (target.origin === location.origin && !target.hash) {
      target.searchParams.set('lang', lang);
      link.href = target.href;
    }
  }
}

function renderStaticText(): void {
  const c = copy();
  const isF2L = isF2LLesson(lessonKind);
  const isF2LFour = lessonKind === 'f2l-four';
  const isOLL = lessonKind === 'oll';
  const isPLL = lessonKind === 'pll';
  document.documentElement.lang = lang;
  document.title = c.pageTitle;
  const langBtn = document.getElementById('coach-lang');
  if (langBtn) {
    langBtn.textContent = c.langSwitch;
    langBtn.setAttribute('aria-label', c.langSwitchAria);
    langBtn.title = c.langSwitchAria;
  }
  el('legend-piece').parentElement?.classList.toggle('f2l', isF2L);
  el('legend-piece').textContent = isPLL ? c.legendPLLPiece : isOLL ? c.legendOLLPiece : isF2L ? c.legendF2LPiece : c.legendTargetPiece;
  el('legend-slot').textContent = isPLL ? c.legendPLLSlot : isOLL ? c.legendOLLSlot : isF2L ? c.legendF2LSlot : c.legendTargetSlot;
  el('orbit-desktop').textContent = c.orbitDesktop;
  el('orbit-mobile').textContent = c.orbitMobile;
  el('hub-summary').textContent = c.hubSummary;
  el('lesson-heading').textContent = llTrainer
    ? c.llHeading
    : fullRun
      ? c.cfopHeading
      : isPLL
        ? c.pllHeading
        : isOLL
          ? c.ollHeading
          : isF2LFour
            ? c.f2lFourHeading
            : isF2L ? c.f2lHeading : (lang === 'vi' ? 'Cross trắng' : 'White Cross');
  el('handoff-text').textContent = c.startSourcePrompt;
  button('start-from-scramble').textContent = c.startFromScramble;
  button('start-from-current').textContent = c.startFromCurrent;
  el('scramble-label').textContent = c.scrambleLabel;
  const shadingBtn = document.getElementById('coach-shading');
  if (shadingBtn) shadingBtn.textContent = c.disableShadows;
  button('new-scramble').textContent = fullRun
    ? c.cfopNewScramble
    : isPLL
      ? c.pllNewScramble
      : isOLL
        ? c.ollNewScramble
        : isF2LFour
          ? c.f2lFourNewScramble
          : isF2L ? c.f2lNewScramble : c.newScramble;
  el('cfop-run-label').textContent = c.cfopRunLabel;
  el('cfop-summary-title').textContent = c.cfopSummaryTitle;
  el('f2l-slots-label').textContent = c.f2lSlotsLabel;
  el('f2l-drill-label').textContent = c.f2lDrillLabel;
  el('oll-section-label').textContent = c.ollSectionLabel;
  el('oll-edges-label').textContent = c.ollEdgesGroup;
  el('oll-corners-label').textContent = c.ollCornersGroup;
  el('pll-section-label').textContent = c.pllSectionLabel;
  el('pll-corners-label').textContent = c.pllCornersGroup;
  el('pll-edges-label').textContent = c.pllEdgesGroup;
  el('self-practice-banner').textContent = drillSlotId
    ? c.f2lDrillBanner(slotIdToName(drillSlotId, lang))
    : '';
  el('assist-label').textContent = c.assistTitle;
  button('level-0').textContent = c.level0;
  button('level-1').textContent = c.level1;
  button('level-2').textContent = c.level2;
  button('coach-alt').textContent = c.altBtn;
  button('undo').textContent = c.undoBtn;
  button('restart').textContent = c.restartBtn;
  button('coach-retry').textContent = c.retryBtn;
  button('coach-next-f2l').textContent = c.continueToF2LBtn;
  button('coach-next-oll').textContent = c.continueToOllBtn;
  button('coach-next-pll').textContent = c.continueToPllBtn;
  button('coach-next-cfop').textContent = c.continueToCfopBtn;
  button('coach-blind-next').textContent = fullRun
    ? c.cfopTryNewBlindBtn
    : isPLL
      ? c.pllTryNewBlindBtn
      : isOLL
        ? c.ollTryNewBlindBtn
        : isF2LFour
          ? c.f2lFourTryNewBlindBtn
          : isF2L ? c.f2lTryNewBlindBtn : c.tryNewBlindBtn;
  button('ll-kind-oll').textContent = c.llKindOll;
  button('ll-kind-pll').textContent = c.llKindPll;
  button('ll-mode-mix').textContent = c.llModeMix;
  button('ll-mode-group').textContent = c.llModeGroup;
  button('ll-mode-weak').textContent = c.llModeWeak;
  button('ll-mode-specific').textContent = c.llModeSpecific;
  el('ll-group-label').textContent = c.llGroupLabel;
  el('ll-case-label').textContent = c.llCaseLabel;
  button('ll-rotate-u').textContent = c.llRotateUBtn;
  button('ll-next-case').textContent = c.llNextCaseBtn;
  el('ll-guess-label').textContent = c.llGuessLabel;
  el('ll-answer-heading').textContent = c.llAnswerHeading;
  button('coach-clear-progress').textContent = c.clearProgressBtn;
  renderHubTracks();
  renderStorageNotice();
}

function syncViewNotation(faces: ViewFaces): void {
  if (disposed) return;
  const c = copy();
  const cube = controller.cube;
  if (llTrainer) {
    const liveSolved = Boolean(llRound && checkLLSolved(cube, llRound.item.kind));
    if (llRound) {
      const guessing = canGuessLLRound(llMode, llRound);
      const vis = llPlanVisibility(llRound, llChunksShown, liveSolved, llClusters);
      guide.paint(lang, vis.visible, true, liveSolved, guessing, vis.maxMoves, faces);
      if (llChunksShown > 0 && !guide.failed && !liveSolved) {
        const shownCount = Math.min(llChunksShown, llClusters.length);
        const visibleMoves = formatLLVisibleMoves(llClusters, shownCount, faces);
        el('ll-answer-moves').textContent = visibleMoves || c.statusAnalyzing;
      }
    } else {
      guide.paint(lang, false, true, false, false, undefined, faces);
    }
    return;
  }
  const finished = isLessonFinished(cube);
  if (lessonReady) guide.paint(lang, showPlan, false, finished, false, undefined, faces);
  if (finished) return;
  const statusBox = el('coach-status');
  if (showPlan && guide.rows[0]?.recovery) {
    const row = guide.rows[0];
    statusBox.textContent = formatRecoveryStatus(row.stage, row.moves[0]!, lang, faces);
    return;
  }
  const canUpdateLevel1Status = !showPlan && assistance === 1 && lastStatus !== 'loading' && !noAltNotice && statusBox.dataset.tone !== 'warn';
  if (assistance >= 1 && lessonKind === 'oll') {
    const rec = recognizeOLL(cube.state, targetCenter, frontCenter);
    const equivList = rec.f2lSolved && !rec.ollSolved && rec.equivalentAufs.length > 0
      ? formatEquivalentAufList(rec.equivalentAufs, rec.topFace, lang, faces)
      : '';
    if (!fullRun) {
      const equivNote = el('oll-equiv-note');
      if (equivList) {
        equivNote.textContent = c.ollEquivHint(equivList);
        equivNote.hidden = false;
      } else {
        equivNote.hidden = true;
      }
    }
    if (canUpdateLevel1Status && rec.f2lSolved && !rec.ollSolved) {
      const activeCase = ollPlan?.step.caseId ?? rec.caseId;
      const activeName = activeCase ? ollCaseName(activeCase, lang) : '';
      const equiv = rec.equivalentAufs.length > 1 ? equivList : '';
      statusBox.textContent = c.ollStatusReadyLevel1(activeName, equiv);
    }
  } else if (assistance >= 1 && lessonKind === 'pll') {
    const rec = recognizePLL(cube.state, targetCenter, frontCenter);
    const ready = rec.f2lSolved && rec.ollSolved && rec.phase !== 'done';
    const equivList = ready && rec.equivalentAufs.length > 0
      ? formatEquivalentAufList(rec.equivalentAufs, rec.topFace, lang, faces)
      : '';
    if (!fullRun) {
      const equivNote = el('pll-equiv-note');
      if (equivList) {
        equivNote.textContent = c.ollEquivHint(equivList);
        equivNote.hidden = false;
      } else {
        equivNote.hidden = true;
      }
    }
    if (canUpdateLevel1Status && ready) {
      const activeCase = pllPlan?.step.caseId ?? rec.caseId;
      const activeName = activeCase ? pllCaseName(activeCase, lang) : '';
      const equiv = rec.equivalentAufs.length > 1 ? equivList : '';
      statusBox.textContent = c.pllStatusReadyLevel1(activeName, equiv);
    }
  }
}

function updateKeyHint(): void {
  if (disposed || document.hidden || demo || renderer.isAnimating) return;
  const faces = readViewFaces();
  const nextViewKey = viewFacesKey(faces);
  if (nextViewKey !== renderedViewKey) {
    renderedViewKey = nextViewKey;
    syncViewNotation(faces);
  }
  const viewSettled = faces.U === pendingView.U && faces.F === pendingView.F;
  if (viewSettled) {
    const rotation = viewRotation(previousView, faces);
    if (rotation) {
      previousView = faces;
      el('view-turn').textContent = `${copy().viewTurnPrefix} · ${rotation}`;
      clearTimeout(hideTurn);
      hideTurn = window.setTimeout(() => { el('view-turn').textContent = ''; }, 3000);
    }
  }
  pendingView = faces;
  if (viewSettled && nextViewKey === lastKeyHintViewKey && keyHintVersion === lastKeyHintVersion) return;
  lastKeyHintViewKey = nextViewKey;
  lastKeyHintVersion = keyHintVersion;
  const keyHint = el('key-hint');
  const cube = controller.cube;
  let label: string;
  if (llTrainer) {
    const liveSolved = Boolean(llRound && checkLLSolved(cube, llRound.item.kind));
    label = liveSolved ? copy().keyHintDone : copy().keyHintWaiting;
  } else if (isLessonFinished(cube)) {
    label = copy().keyHintDone;
  } else {
    const nextMove = guide.rows[0]?.moves[0];
    if (showPlan && nextMove) {
      const viewKey = formatViewMove(nextMove, faces);
      label = formatKeyHint(viewKey, lang);
    } else {
      label = copy().keyHintWaiting;
    }
  }
  if (keyHint.textContent !== label) keyHint.textContent = label;
}

function renderF2LSlots(busy: boolean, finished: boolean): void {
  const section = el('f2l-slot-section');
  if (finished || !isF2LLesson(lessonKind) || (fullRun && assistance === 0)) {
    section.hidden = true;
    return;
  }
  const c = copy();
  const rec = recognizeF2L(controller.cube.state, targetCenter);
  if (explicitF2LSlotId && rec.slots.find(s => s.id === explicitF2LSlotId)?.solved) {
    explicitF2LSlotId = undefined;
  }
  if (selectedF2LSlotId && rec.slots.find(s => s.id === selectedF2LSlotId)?.solved) {
    selectedF2LSlotId = undefined;
  }
  const picked = pickF2LSlot(rec, explicitF2LSlotId ?? selectedF2LSlotId);
  const unsolvedCount = rec.slots.filter(s => !s.solved).length;
  if (!fullRun && lessonKind === 'f2l' && showPlan && unsolvedCount <= 1) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  el('f2l-progress').textContent = c.f2lProgressCount(rec.solvedCount);
  const guideGoal = showPlan && guide.rows[0]?.stage === 'f2l' ? guide.rows[0].goal : undefined;
  const activeId = explicitF2LSlotId ?? f2lPlan?.step.goal ?? guideGoal ?? selectedF2LSlotId ?? picked?.id;

  const grid = el('f2l-slots');
  grid.innerHTML = '';
  for (const slot of rec.slots) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'f2l-slot-btn';
    btn.dataset.slotId = slot.id;
    btn.dataset.solved = String(slot.solved);
    btn.setAttribute('aria-pressed', String(!slot.solved && slot.id === activeId));
    btn.disabled = busy || Boolean(demo) || slot.solved;

    const top = document.createElement('span');
    top.className = 'f2l-slot-top';
    const swatches = document.createElement('span');
    swatches.className = 'f2l-swatches';
    swatches.setAttribute('aria-hidden', 'true');
    for (const color of slot.colors) {
      const dot = document.createElement('span');
      dot.className = 'f2l-swatch';
      dot.style.background = SWATCH_HEX[color] ?? '#94a3b8';
      swatches.append(dot);
    }
    const name = document.createElement('span');
    name.textContent = slotCode(slot.sides) + ' · ' + slotIdToName(slot.id, lang);
    top.append(swatches, name);

    const state = document.createElement('span');
    state.className = 'f2l-slot-state';
    const caseNumber = rec.crossSolved ? f2lNumber(slot) : undefined;
    state.textContent = caseNumber ? 'F2L ' + caseNumber : f2lCaseLabel(slot.caseType, lang);

    btn.append(top, state);
    if (!slot.solved) {
      btn.onclick = () => {
        if (demo || renderer.isAnimating || !controller.inputEnabled) return;
        guide.reset(false);
        guide.clearAnchors();
        explicitF2LSlotId = slot.id;
        selectedF2LSlotId = slot.id;
        explicitAltActive = false;
        justSolvedSlotId = undefined;
        f2lPlan = undefined;
        f2lAltRing = [];
        f2lAltIndex = 0;
        f2lAltBaseCube = undefined;
        f2lAltLoadedForRev = -1;
        noAltNotice = false;
        peekReturnPose = undefined;
        if (assistance >= 1 && rec.crossSolved) {
          void requestAnalysis('hint', slot.id);
        } else {
          renderState();
        }
      };
    }
    grid.append(btn);
  }
}

function renderF2LDrillCheckpoints(busy: boolean): void {
  const section = el('f2l-drill-section');
  if (fullRun || !isF2LLesson(lessonKind)) {
    section.hidden = true;
    return;
  }
  const checkpoints = extractF2LPairCheckpoints(scrambleMoves, userMoves, targetCenter);
  if (!checkpoints.length) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  const c = copy();
  const list = el('f2l-drill-list');
  list.innerHTML = '';
  for (const cp of checkpoints) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'f2l-drill-btn';
    btn.dataset.slotId = cp.slotId;
    btn.dataset.hard = String(cp.hard);
    btn.disabled = busy || Boolean(demo);

    const label = document.createElement('span');
    label.textContent = `${slotIdToName(cp.slotId, lang)} · ${c.f2lDrillMoves(cp.movesUsed)}`;
    btn.append(label);

    if (cp.hard) {
      const tag = document.createElement('span');
      tag.className = 'f2l-drill-tag';
      tag.textContent = c.f2lDrillHardTag;
      btn.append(tag);
    }

    btn.title = `${slotIdToName(cp.slotId, lang)} (${f2lCaseLabel(cp.caseType, lang)})`;
    btn.onclick = () => {
      if (demo || renderer.isAnimating || !controller.inputEnabled) return;
      const start = f2lCarryOverHistory(scrambleMoves, userMoves.slice(0, cp.startMoveIndex));
      applySessionState({
        lesson: lessonKind,
        sessionId: newCoachSessionId(),
        scramble: start.scramble,
        moves: start.moves,
        resetCamera: false,
        selfPractice: false,
        keepRevision: 0,
        maxAssist: 0,
        completed: [],
        preferredSlotId: cp.slotId,
        drillSlotId: cp.slotId,
      });
    };
    list.append(btn);
  }
}

function renderOLLPanel(busy: boolean): void {
  const section = el('oll-section');
  if (fullRun || lessonKind !== 'oll') {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  const c = copy();
  const rec = recognizeOLL(controller.cube.state, targetCenter, frontCenter);
  const badge = el('oll-phase-badge');
  if (rec.phase === 'done') badge.textContent = c.ollPhaseDone;
  else if (rec.phase === 'blocked') badge.textContent = c.ollPhaseBlocked;
  else if (rec.phase === 'edges') badge.textContent = c.ollPhaseEdges(rec.edgeOrientedCount);
  else badge.textContent = c.ollPhaseCorners(rec.cornerOrientedCount);

  // Never reveal the active case highlight in Try Solo (level 0).
  const revealCaseId = assistance >= 1 ? (ollPlan?.step.caseId ?? rec.caseId) : undefined;

  const renderGroup = (hostId: string, cases: readonly OLLCase[]) => {
    const host = el(hostId);
    host.innerHTML = '';
    for (const caseId of cases) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'oll-case-btn';
      btn.dataset.caseId = caseId;
      btn.setAttribute('aria-pressed', String(revealCaseId === caseId));
      btn.disabled = busy || Boolean(demo);

      const mini = document.createElement('span');
      mini.className = 'oll-mini';
      mini.setAttribute('aria-hidden', 'true');
      for (const bit of OLL_CASE_MINI_GRID[caseId]) {
        const cell = document.createElement('i');
        cell.dataset.on = String(bit);
        mini.append(cell);
      }
      const label = document.createElement('span');
      label.textContent = ollCaseName(caseId, lang);
      btn.append(mini, label);
      btn.onclick = () => {
        if (demo || renderer.isAnimating || !controller.inputEnabled) return;
        const avoidAuf = lastOLLPracticeCase?.caseId === caseId ? lastOLLPracticeCase.auf : undefined;
        const picked = buildOLLPracticeScramble(caseId, { avoidAuf });
        lastOLLPracticeCase = { caseId: picked.caseId, auf: picked.auf };
        startFreshOLLLesson(picked.scramble, false);
      };
      host.append(btn);
    }
  };

  renderGroup('oll-edge-cases', OLL_EDGE_CASES);
  renderGroup('oll-corner-cases', OLL_CORNER_CASES);

  const equivNote = el('oll-equiv-note');
  if (assistance >= 1 && rec.f2lSolved && !rec.ollSolved && rec.equivalentAufs.length > 0) {
    const equivList = formatEquivalentAufList(rec.equivalentAufs, rec.topFace, lang, readViewFaces());
    equivNote.textContent = c.ollEquivHint(equivList);
    equivNote.hidden = false;
  } else {
    equivNote.hidden = true;
  }
}

function renderPLLPanel(busy: boolean): void {
  const section = el('pll-section');
  if (fullRun || lessonKind !== 'pll') {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  const c = copy();
  const rec = recognizePLL(controller.cube.state, targetCenter, frontCenter);
  const badge = el('pll-phase-badge');
  if (rec.phase === 'done') badge.textContent = c.pllPhaseDone;
  else if (rec.phase === 'blocked') badge.textContent = c.pllPhaseBlocked;
  else if (rec.phase === 'corners') badge.textContent = c.pllPhaseCorners(rec.headlightCount);
  else if (rec.phase === 'edges') badge.textContent = c.pllPhaseEdges(rec.barCount);
  else badge.textContent = c.pllPhaseAuf;

  // Two-look corner swaps alone cannot distinguish T from Jb and friends.
  const actual = guide.rows[0];
  const activeName = actual?.llCaseId ? lastLayerName(actual.llCaseId)
    : actual?.stage === 'auf' ? 'AUF' : undefined;

  const renderGroup = (hostId: string, cases: readonly PLLCase[]) => {
    const host = el(hostId);
    host.innerHTML = '';
    for (const caseId of cases) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'oll-case-btn';
      btn.dataset.caseId = caseId;
      btn.setAttribute('aria-pressed', String((showPlan || assistance >= 1) && activeName === pllDrillNames[caseId]));
      btn.disabled = busy || Boolean(demo);

      const glyph = document.createElement('span');
      glyph.className = 'pll-glyph';
      glyph.setAttribute('aria-hidden', 'true');
      glyph.textContent = PLL_CASE_GLYPH[caseId];

      const label = document.createElement('span');
      label.textContent = pllDrillNames[caseId];
      btn.append(glyph, label);
      btn.title = pllCaseName(caseId, lang);
      btn.onclick = () => {
        if (demo || renderer.isAnimating || !controller.inputEnabled) return;
        const avoidRotation = lastPLLPracticeCase?.caseId === caseId ? lastPLLPracticeCase.rotation : undefined;
        const picked = buildPLLPracticeScramble(caseId, { avoidRotation });
        lastPLLPracticeCase = { caseId: picked.caseId, rotation: picked.rotation };
        startFreshPLLLesson(picked.scramble, false);
      };
      host.append(btn);
    }
  };

  renderGroup('pll-corner-cases', PLL_CORNER_CASES);
  renderGroup('pll-edge-cases', [...PLL_EDGE_CASES, ...PLL_AUF_CASES]);

  const equivNote = el('pll-equiv-note');
  if (assistance >= 1 && rec.f2lSolved && rec.ollSolved && rec.phase !== 'done' && rec.equivalentAufs.length > 0) {
    const equivList = formatEquivalentAufList(rec.equivalentAufs, rec.topFace, lang, readViewFaces());
    equivNote.textContent = c.ollEquivHint(equivList);
    equivNote.hidden = false;
  } else {
    equivNote.hidden = true;
  }
}

function renderCFOPRunBar(finished: boolean): void {
  const section = el('cfop-run-section');
  if (!fullRun || finished) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  const c = copy();
  const summary = summarizeCFOPRun(cfopStage, completed, maxAssistanceUsed);
  const f2lCount = recognizeF2L(controller.cube.state, targetCenter).solvedCount;
  el('cfop-run-assist-badge').textContent = summary.independent
    ? c.cfopAssistIndependent
    : c.cfopAssistUsed(maxAssistanceUsed || Math.max(...summary.stages.map(s => s.assistance)));

  const list = el('cfop-run-steps');
  list.innerHTML = '';
  for (const item of summary.stages) {
    const li = document.createElement('li');
    li.className = 'cfop-step';
    li.dataset.stage = item.id;
    li.dataset.status = item.status;
    li.dataset.assisted = String(item.assistance > 0);
    const title = document.createElement('span');
    title.textContent = c.cfopStageShort[item.id];
    const meta = document.createElement('span');
    meta.className = 'cfop-step-meta';
    if (item.id === 'f2l') {
      meta.textContent = `${f2lCount}/4`;
    } else if (item.assistance > 0) {
      meta.textContent = c.cfopSummaryAssisted(item.assistance);
    } else if (item.status === 'done') {
      meta.textContent = '✓';
    } else {
      meta.textContent = '·';
    }
    li.append(title, meta);
    list.append(li);
  }
}

function renderCFOPSummary(visible: boolean): void {
  const box = el('cfop-summary');
  if (!visible) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const c = copy();
  const summary = summarizeCFOPRun('solved', completed, maxAssistanceUsed);
  const list = el('cfop-summary-list');
  list.innerHTML = '';
  for (const item of summary.stages) {
    const li = document.createElement('li');
    li.className = 'cfop-summary-item';
    li.dataset.assisted = String(item.assistance > 0);
    const name = document.createElement('span');
    name.textContent = c.cfopStageShort[item.id];
    const tag = document.createElement('span');
    tag.className = 'cfop-summary-tag';
    tag.textContent = item.assistance > 0
      ? c.cfopSummaryAssisted(item.assistance)
      : c.cfopSummaryIndependent;
    li.append(name, tag);
    list.append(li);
  }
}

function renderAlternativeLabel(): void {
  const c = copy();
  const isF2L = isF2LLesson(lessonKind);
  const isOLL = lessonKind === 'oll';
  const isPLL = lessonKind === 'pll';
  const ringLen = isPLL ? pllAltRing.length : isOLL ? ollAltRing.length : isF2L ? f2lAltRing.length : stepRing.length;
  const ringPos = isPLL ? pllAltIndex : isOLL ? ollAltIndex : isF2L ? f2lAltIndex : ringIndex;
  button('coach-alt').textContent = ringLen > 1
    ? c.altBtnCount(ringPos + 1, ringLen)
    : c.altBtn;

}

function applyVisualOverlays(): void {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  const cube = controller.cube;
  const finished = isLessonFinished(cube);
  const visualAssist = showPlan ? 2 : assistance;
  if (finished || visualAssist === 0) {
    pieceArrow.clear();
    renderer.clearCoachOverlays();
    return;
  }
  if (lessonKind === 'pll') {
    let focus: number[] = [];
    let target: number[] = [];
    let m0: string | undefined;
    if (pllPlan) {
      focus = pllPlan.focus;
      target = pllPlan.target;
      m0 = pllPlan.remaining[0];
    } else {
      const rec = recognizePLL(cube.state, targetCenter, frontCenter);
      if (rec.f2lSolved && rec.ollSolved && rec.phase !== 'done') {
        focus = rec.focus;
      }
    }
    if (!focus.length && !target.length) {
      pieceArrow.clear();
      renderer.clearCoachOverlays();
      return;
    }
    if (visualAssist >= 2 && m0) {
      const h = pllMoveHighlights(m0, focus, target);
      if (/^[URFDLB]['2]?$/.test(m0)) pieceArrow.show(m0, h.arrowFrom, h.arrowTo);
      else pieceArrow.clear();
      renderer.setCoachHighlight({ highlight: h.highlight, target: h.target, dim: true, outline: true });
    } else {
      pieceArrow.clear();
      renderer.setCoachHighlight({ highlight: focus, target, dim: true, outline: true });
    }
    return;
  }
  if (lessonKind === 'oll') {
    let focus: number[] = [];
    let target: number[] = [];
    let m0: string | undefined;
    if (ollPlan) {
      focus = ollPlan.focus;
      target = ollPlan.target;
      m0 = ollPlan.remaining[0];
    } else {
      const rec = recognizeOLL(cube.state, targetCenter, frontCenter);
      if (rec.f2lSolved && !rec.ollSolved) {
        focus = rec.focus;
        target = rec.target;
      }
    }
    if (!focus.length && !target.length) {
      pieceArrow.clear();
      renderer.clearCoachOverlays();
      return;
    }
    if (visualAssist >= 2 && m0) {
      const h = ollMoveHighlights(m0, focus, target);
      pieceArrow.show(m0, h.arrowFrom, h.arrowTo);
      renderer.setCoachHighlight({ highlight: h.highlight, target: h.target, dim: true, outline: true });
    } else {
      pieceArrow.clear();
      renderer.setCoachHighlight({ highlight: focus, target, dim: true, outline: true });
    }
    return;
  }

  if (isF2LLesson(lessonKind)) {
    let corner: number[] = [];
    let edge: number[] = [];
    let targetCorner: number[] = [];
    let targetEdge: number[] = [];
    let m0: string | undefined;
    if (f2lPlan) {
      corner = f2lPlan.corner;
      edge = f2lPlan.edge;
      targetCorner = f2lPlan.targetCorner;
      targetEdge = f2lPlan.targetEdge;
      m0 = f2lPlan.remaining[0];
    } else {
      const rec = recognizeF2L(cube.state, targetCenter);
      const guideRow = showPlan && guide.rows[0]?.stage === 'f2l' ? guide.rows[0] : undefined;
      const slot = pickF2LSlot(rec, explicitF2LSlotId ?? guideRow?.goal ?? selectedF2LSlotId);
      if (slot && !slot.solved) {
        corner = slot.corner.stickers;
        edge = slot.edge.stickers;
        targetCorner = slot.corner.targetStickers;
        targetEdge = slot.edge.targetStickers;
        if (!m0 && guideRow && guideRow.goal === slot.id) m0 = guideRow.moves[0];
      }
    }
    if (!corner.length && !edge.length) {
      pieceArrow.clear();
      renderer.clearCoachOverlays();
      return;
    }
    if (visualAssist >= 2 && m0) {
      const h = f2lMoveHighlights(m0, corner, edge, targetCorner, targetEdge);
      pieceArrow.show(m0, h.arrowFrom, h.arrowTo);
    } else {
      pieceArrow.clear();
    }
    const cues = f2lPieceCues(corner, edge, targetCorner, targetEdge);
    if (!cues.highlight.length && !cues.target.length && !cues.twist.length) {
      renderer.clearCoachOverlays();
      return;
    }
    // Keep full cube colors un-dimmed in F2L for lookahead/sightread;
    // solved piece has no outline, misoriented piece nests orange inside blue.
    renderer.setCoachHighlight({
      highlight: cues.highlight,
      target: [...cues.target, ...cues.twist],
      dim: false,
      f2l: true,
    });
    return;
  }

  if (!currentStep) {
    pieceArrow.clear();
    renderer.clearCoachOverlays();
    return;
  }
  const focus = currentStep.focus[0];
  const m0 = currentStep.moves[0];
  if (focus) {
    if (visualAssist >= 2 && m0) {
      const rings = landingStickers(m0, focus.from, focus.to);
      pieceArrow.show(m0, focus.from, focus.to);
      renderer.setCoachHighlight({ highlight: rings.highlight, target: rings.target, dim: true, outline: true });
    } else {
      pieceArrow.clear();
      renderer.setCoachHighlight({ highlight: focus.from, target: focus.to, dim: true, outline: true });
    }
  } else {
    pieceArrow.clear();
    renderer.clearCoachOverlays();
  }
}

function setCfopElementsHidden(hidden: boolean): void {
  const cfopSelectors = ['.scramble-bar', '.legend'];
  for (const sel of cfopSelectors) {
    const node = document.querySelector<HTMLElement>(sel);
    if (node) node.hidden = hidden;
  }
  button('new-scramble').hidden = hidden;
  button('coach-clear-progress').hidden = hidden;
  if (hidden) {
    const assistEl = document.querySelector<HTMLElement>('.assist-section');
    if (assistEl) assistEl.hidden = true;
    const stepEl = document.querySelector<HTMLElement>('.step');
    if (stepEl) stepEl.hidden = true;
    const toolsEl = document.querySelector<HTMLElement>('.assist-tools');
    if (toolsEl) toolsEl.hidden = true;
    button('coach-alt').hidden = true;
    for (const id of [
      'handoff-bar',
      'cfop-run-section',
      'f2l-slot-section',
      'f2l-drill-section',
      'oll-section',
      'pll-section',
      'self-practice-banner',
      'retry-wrap',
      'peek',
      'completion-card',
    ]) {
      el(id).hidden = true;
    }
  }
}

function populateLLSelects(): void {
  const groups = groupsForLLKind(llKind);
  if (!groups.includes(llGroup)) llGroup = groups[0] ?? 'dot';
  const groupSelect = el('ll-group-select') as HTMLSelectElement;
  groupSelect.innerHTML = '';
  for (const g of groups) {
    const opt = document.createElement('option');
    opt.value = g;
    const labels = LL_GROUPS[g];
    opt.textContent = labels ? labels[lang === 'vi' ? 0 : 1] : g;
    if (g === llGroup) opt.selected = true;
    groupSelect.append(opt);
  }

  const cases = casesForLLKind(llKind);
  const caseSelect = el('ll-case-select') as HTMLSelectElement;
  const currentSelected = llMode === 'specific' && llRound?.item.kind === llKind
    ? llRound.item.id
    : (cases.some(c => c.id === caseSelect.value) ? caseSelect.value : cases[0]?.id ?? '');
  caseSelect.innerHTML = '';
  for (const item of cases) {
    const opt = document.createElement('option');
    opt.value = item.id;
    opt.textContent = lastLayerName(item.id);
    if (item.id === currentSelected) opt.selected = true;
    caseSelect.append(opt);
  }
}

function renderLLTrainerState(busy: boolean): void {
  const c = copy();
  setCfopElementsHidden(true);
  el('ll-trainer-section').hidden = false;

  button('ll-kind-oll').setAttribute('aria-pressed', String(llKind === 'oll'));
  button('ll-kind-pll').setAttribute('aria-pressed', String(llKind === 'pll'));
  button('ll-mode-mix').setAttribute('aria-pressed', String(llMode === 'mix'));
  button('ll-mode-group').setAttribute('aria-pressed', String(llMode === 'group'));
  button('ll-mode-weak').setAttribute('aria-pressed', String(llMode === 'weak'));
  button('ll-mode-specific').setAttribute('aria-pressed', String(llMode === 'specific'));

  el('ll-group-wrap').hidden = llMode !== 'group';
  el('ll-case-wrap').hidden = llMode !== 'specific';
  populateLLSelects();

  const locked = busy || Boolean(demo);
  for (const id of ['ll-kind-oll', 'll-kind-pll', 'll-mode-mix', 'll-mode-group', 'll-mode-weak', 'll-mode-specific', 'll-next-case']) {
    button(id).disabled = locked;
  }
  (el('ll-group-select') as HTMLSelectElement).disabled = locked;
  (el('ll-case-select') as HTMLSelectElement).disabled = locked;
  button('ll-rotate-u').disabled = locked || !llRound;

  const guessBox = el('ll-guess-box');
  const choicesEl = el('ll-choices');
  choicesEl.innerHTML = '';
  const faces = readViewFaces();
  renderedViewKey = viewFacesKey(faces);
  const liveSolved = Boolean(llRound && checkLLSolved(controller.cube, llRound.item.kind));
  if (llRound) {
    guide.sync({state: controller.cube.toString(), goal: llKind, trainer: true, full: false}, liveSolved);
    llClusters = liveSolved ? [] : splitLLClusters(guide.queue.flatMap(row => row.moves));
    const guessing = canGuessLLRound(llMode, llRound);
    const vis = llPlanVisibility(llRound, llChunksShown, liveSolved, llClusters);
    guide.paint(lang, vis.visible, true, liveSolved, guessing, vis.maxMoves, faces);
  } else {
    llClusters = [];
    guide.paint(lang, false, true, false, false, undefined, faces);
  }
  const fullClusters = llRound ? splitLLClusters(llRound.item.algorithm) : [];
  el('ll-guess-label').textContent = c.llGuessLabel;
  if (llRound && llMode !== 'specific' && (!liveSolved || Boolean(llRound.guess))) {
    guessBox.hidden = false;
    const guessLocked = locked || !canGuessLLRound(llMode, llRound);
    for (const choice of llChoices) {
      const id = choice.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'll-choice-btn';
      btn.textContent = lastLayerName(id);
      btn.dataset.caseId = id;
      btn.disabled = guessLocked;
      if (llRound.guess) {
        if (id === llRound.item.id) btn.dataset.result = 'correct';
        else if (id === llRound.guess) btn.dataset.result = 'wrong';
      }
      btn.onclick = () => {
        if (demo || renderer.isAnimating) return;
        if (!applyLLGuess(llMode, llRound, llStats, id)) return;
        llStatsPersisted = writeLLStats(llStats);
        renderState();
      };
      choicesEl.append(btn);
    }
  } else {
    guessBox.hidden = true;
  }

  const hintRow = el('ll-hint-row');
  const showHintRow = Boolean(llRound) && ((!liveSolved && !guide.failed) || Boolean(demo));
  hintRow.hidden = !showHintRow;
  const hintBtn = button('ll-hint-chunk');
  const totalChunks = llClusters.length;
  const shownActive = Math.min(llChunksShown, totalChunks);
  hintBtn.textContent = liveSolved && fullClusters.length
    ? c.llHintChunkBtn(fullClusters.length, fullClusters.length)
    : totalChunks > 0
      ? c.llHintChunkBtn(shownActive, totalChunks)
      : c.statusAnalyzing;
  hintBtn.disabled = locked || !llRound || liveSolved || totalChunks === 0 || shownActive >= totalChunks;

  const demoBtn = button('ll-demo');
  demoBtn.setAttribute('aria-pressed', String(Boolean(demo)));
  demoBtn.textContent = demo ? c.llStopDemoBtn : c.llDemoBtn;
  demoBtn.disabled = !demo && (busy || !llRound || !guide.rows.length || liveSolved);

  const actionRow = el('ll-action-row');
  actionRow.hidden = llWeakEmpty && !llRound;
  button('ll-next-case').className = liveSolved ? 'btn-primary' : 'btn-secondary';

  const answerCard = el('ll-answer-card');
  if (llRound && ((llChunksShown > 0 && !guide.failed) || liveSolved)) {
    answerCard.hidden = false;
    const answerView = describeLLLiveAnswer(llRound, guide.rows, liveSolved, lang);
    el('ll-answer-desc').textContent = answerView.desc;
    const answerClusters = liveSolved ? fullClusters : llClusters;
    const shownCount = liveSolved ? answerClusters.length : Math.min(llChunksShown, answerClusters.length);
    const visibleMoves = liveSolved
      ? formatLLVisibleMoves(answerClusters, shownCount)
      : formatLLVisibleMoves(answerClusters, shownCount, faces);
    el('ll-answer-moves').textContent = visibleMoves || (liveSolved ? c.statusSolved : c.statusAnalyzing);
    el('ll-answer-source').textContent = answerView.source.startsWith('http')
      ? `${c.llSourceLabel}: ${answerView.source}`
      : answerView.source;
  } else {
    answerCard.hidden = true;
  }

  const summary = summarizeLLStats(llKind, llStats);
  el('ll-stat-guess').textContent = c.llStatsGuess(summary.correct, summary.guesses);
  el('ll-stat-solo').textContent = c.llStatsSolo(summary.solo, summary.solved);
  el('ll-stat-hints').textContent = c.llStatsHints(summary.hints);
  el('ll-stat-weak').textContent = c.llStatsWeak(summary.weakCount);

  const statusBox = el('coach-status');
  const retryWrap = el('retry-wrap');
  retryWrap.hidden = true;
  delete statusBox.dataset.tone;
  let llStatusText = '';
  if (llWeakEmpty) {
    llStatusText = c.llStatusWeakEmpty(llKind);
    statusBox.dataset.tone = 'warn';
  } else if (llRound && liveSolved) {
    llStatusText = llRound.revealed
      ? c.llStatusSolvedHinted(lastLayerName(llRound.item.id))
      : c.llStatusSolvedSolo(lastLayerName(llRound.item.id));
    statusBox.dataset.tone = 'success';
  } else if (llRound && guide.failed) {
    llStatusText = c.statusPlanFailed;
    statusBox.dataset.tone = 'warn';
    retryWrap.hidden = false;
    button('coach-retry').disabled = locked;
  } else if (llRound?.guess) {
    if (llRound.guess === llRound.item.id) {
      llStatusText = c.llGuessCorrectMsg(lastLayerName(llRound.item.id));
      statusBox.dataset.tone = 'success';
    } else {
      llStatusText = c.llGuessWrongMsg(lastLayerName(llRound.guess), lastLayerName(llRound.item.id));
      statusBox.dataset.tone = 'warn';
    }
  } else if (llRound?.revealed && llMode !== 'specific') {
    llStatusText = c.llGuessLockedAfterReveal;
  }
  statusBox.textContent = llStatusText;
  statusBox.hidden = !llStatusText;

  const hasMoves = llUserMoves.length > 0 && !demo;
  const controlsEl = document.querySelector<HTMLElement>('.controls');
  if (controlsEl) controlsEl.hidden = !hasMoves;
  button('undo').hidden = !hasMoves;
  button('undo').disabled = locked;
  button('restart').disabled = locked || !llRound;

  pieceArrow.clear();
  renderer.clearCoachOverlays();
  renderStorageNotice();
  updateKeyHint();
}

function guidedPrefix(): PlanRow | undefined {
  if (lessonKind === 'pll' && pllPlan && (explicitAltActive || pllPlan.completedCount > 0)) return {
    stage:pllPlan.step.phase === 'auf' ? 'auf' : 'pll', pattern:pllPlan.step.caseId, moves:pllPlan.remaining,
  };
  if (lessonKind === 'oll' && ollPlan && (explicitAltActive || ollPlan.completedCount > 0)) {
    return {stage:'oll',pattern:ollPlan.step.caseId,moves:ollPlan.remaining};
  }
  if (isF2LLesson(lessonKind) && f2lPlan && (explicitAltActive || f2lPlan.completedCount > 0)) {
    return {stage:'f2l',goal:f2lPlan.step.goal,moves:f2lPlan.remaining};
  }
  if (lessonKind === 'cross' && currentStep && explicitAltActive) return {stage:'cross',moves:currentStep.moves};
}

function updateGuide(cube:Cube, finished:boolean, faces:ViewFaces = readViewFaces()) {
  const prefix = !llTrainer && assistance >= 1 ? guidedPrefix() : undefined;
  const goal = llTrainer ? llKind : fullRun ? 'pll' : lessonKind === 'f2l-four' ? 'f2l' : lessonKind;
  const inF2L = !llTrainer && (isF2LLesson(lessonKind) || (fullRun && cfopStage === 'f2l'));
  let slot: string | undefined;
  let explicitSlot = false;
  let restoreSlots: string[] = [];
  if (inF2L) {
    const rec = recognizeF2L(cube.state, targetCenter);
    restoreSlots = [...f2lKnownSolvedOrder].reverse().filter(id => rec.slots.some(s => !s.solved && s.id === id));
    if (explicitF2LSlotId && rec.slots.some(s => !s.solved && s.id === explicitF2LSlotId)) {
      slot = explicitF2LSlotId;
      explicitSlot = true;
    } else if (drillSlotId && rec.slots.some(s => !s.solved && s.id === drillSlotId)) {
      slot = drillSlotId;
    } else if (selectedF2LSlotId && !fullRun && lessonKind === 'f2l' && rec.slots.some(s => !s.solved && s.id === selectedF2LSlotId)) {
      slot = selectedF2LSlotId;
    }
  }
  guide.sync({
    state: cube.toString(),
    goal,
    trainer: llTrainer,
    full: fullRun,
    fourPairs: lessonKind === 'f2l-four',
    ...(prefix ? {prefix} : {}),
    ...(slot ? {slot} : {}),
    ...(explicitSlot ? {explicitSlot: true} : {}),
    ...(restoreSlots.length ? {restoreSlots} : {}),
  }, finished);
  const guessing = llTrainer && canGuessLLRound(llMode,llRound);
  guide.paint(lang,llTrainer ? Boolean(llRound) : showPlan,llTrainer,finished,guessing,undefined,faces);
}

function renderState(): void {
  if (disposed) return;
  keyHintVersion += 1;
  const c = copy();
  const busy = !controller.inputEnabled || renderer.isAnimating;
  if (llTrainer) {
    renderLLTrainerState(busy);
    return;
  }
  el('ll-trainer-section').hidden = true;
  setCfopElementsHidden(false);
  const faces = readViewFaces();
  renderedViewKey = viewFacesKey(faces);
  const cube = controller.cube;
  const solved = cube.isSolved();
  const isF2L = isF2LLesson(lessonKind);
  const isOLL = lessonKind === 'oll';
  const isPLL = lessonKind === 'pll';
  const f2lRec = isF2L ? recognizeF2L(cube.state, targetCenter) : undefined;
  const ollRec = isOLL ? recognizeOLL(cube.state, targetCenter, frontCenter) : undefined;
  const pllRec = isPLL ? recognizePLL(cube.state, targetCenter, frontCenter) : undefined;
  const crossDone = isF2L ? Boolean(f2lRec?.crossSolved) : crossSolved(cube.state, whiteFaceIndex(cube));
  const f2lDone = isPLL ? Boolean(pllRec?.f2lSolved) : isOLL ? Boolean(ollRec?.f2lSolved) : Boolean(f2lRec?.f2lSolved);
  const ollDone = isPLL ? Boolean(pllRec?.ollSolved) : Boolean(ollRec && isOLLComplete(ollRec));
  const pllReady = Boolean(pllRec && pllRec.f2lSolved && pllRec.ollSolved);
  const canOpenOll = !fullRun && isF2L && Boolean(f2lRec && canProceedToOll(f2lRec));
  const canOpenPll = !fullRun && isOLL && (solved || ollDone);
  const canOpenCfop = !fullRun && isPLL && solved;
  const finished = fullRun ? solved : isPLL ? solved : isOLL ? (solved || ollDone) : isF2L ? (solved || f2lDone) : (solved || crossDone);


  renderCFOPRunBar(finished);
  renderF2LSlots(busy, finished);
  if (lessonReady) updateGuide(cube,finished,faces);
  renderF2LDrillCheckpoints(busy);
  renderOLLPanel(busy);
  renderPLLPanel(busy);

  button('new-scramble').hidden = finished;
  el('scramble-display').textContent = scrambleMoves.join(' ') || '—';
  el('self-practice-banner').hidden = !drillSlotId || finished;
  el('handoff-bar').hidden = !pendingHandoff;
  const assistSection = document.querySelector<HTMLElement>('.assist-section');
  if (assistSection) assistSection.hidden = finished;
  button('level-0').setAttribute('aria-pressed', String(!showPlan && assistance === 0 && !demo));
  button('level-1').setAttribute('aria-pressed', String(!showPlan && assistance === 1 && !demo));
  button('level-2').setAttribute('aria-pressed', String(showPlan && !demo));
  const demoBtn = button('coach-demo');
  demoBtn.setAttribute('aria-pressed', String(Boolean(demo)));
  demoBtn.dataset.running = String(Boolean(demo));
  demoBtn.textContent = demo ? c.stopDemo : c.level3;

  for (const id of ['new-scramble',
    'level-0', 'level-1', 'level-2', 'coach-alt', 'undo', 'restart', 'peek', 'coach-next-f2l', 'coach-next-oll', 'coach-next-pll', 'coach-next-cfop', 'coach-blind-next']) {
    button(id).disabled = busy || Boolean(demo);
  }
  demoBtn.disabled = !demo && (busy || finished || !guide.rows.length);

  if (finished) {
    button('level-1').disabled = true;
    button('level-2').disabled = true;
  }

  const prereqBlocked = (isF2L && !crossDone) || (isOLL && !f2lDone) || (isPLL && !pllReady);
  const altExhausted = isPLL
    ? (pllAltLoadedForRev === revision && pllAltRing.length <= 1)
    : isOLL
      ? (ollAltLoadedForRev === revision && ollAltRing.length <= 1)
      : isF2L
        ? (f2lAltLoadedForRev === revision && f2lAltRing.length <= 1)
        : (altLoadedForRev === revision && stepRing.length <= 1);
  const canShowAlt = !finished && (showPlan || assistance >= 1) && !prereqBlocked && !guide.rows[0]?.recovery && !altExhausted;
  const altBtn = button('coach-alt');
  altBtn.hidden = !canShowAlt;

  const lastMove = lastPlayerMove();
  const hasPlayerMoves = Boolean(lastMove) && !demo;
  const controlsEl = document.querySelector<HTMLElement>('.controls');
  if (controlsEl) controlsEl.hidden = !hasPlayerMoves;
  button('undo').hidden = !hasPlayerMoves;
  const peekStickerId = isPLL
    ? (pllPlan?.focus[0] ?? pllRec?.focus[0])
    : isOLL
      ? (ollPlan?.focus[0] ?? ollRec?.focus[0])
      : isF2L
        ? (f2lPlan?.corner[0] ?? pickF2LSlot(f2lRec!, selectedF2LSlotId)?.corner.stickers[0])
        : currentStep?.focus[0]?.from[0];
  const canPeek = !finished && assistance >= 1 && peekStickerId !== undefined;
  const peekBtn = button('peek');
  peekBtn.hidden = !canPeek && !peekReturnPose;
  el('peek-label').textContent = peekReturnPose ? c.peekBack : c.peekOpen;
  const toolsEl = document.querySelector<HTMLElement>('.assist-tools');
  if (toolsEl) toolsEl.hidden = peekBtn.hidden && altBtn.hidden;

  // Step readout: hide duplicate suggested move row while playlist is shown or finished.
  const stepEl = document.querySelector<HTMLElement>('.step');
  const showLastMove = !finished && !showPlan && Boolean(lastMove);
  if (stepEl) stepEl.hidden = !showLastMove;
  if (showLastMove && lastMove) {
    el('step-label').textContent = c.stepLastMove;
    el('move').textContent = displayMove3x3(lastMove);
  }

  // Status box: show only actionable feedback, warnings, errors, recovery, or level-1 cues.
  // When finished, completion-card owns the completion banner so we avoid duplicating it here.
  const statusBox = el('coach-status');
  const retryWrap = el('retry-wrap');
  retryWrap.hidden = true;
  delete statusBox.dataset.tone;
  let statusText = '';

  if (finished) {
    statusText = '';
  } else if (showPlan && !guide.rows.length) {
    statusText = guide.failed ? c.statusPlanFailed : c.statusAnalyzing;
    if (guide.failed) statusBox.dataset.tone = 'warn';
    retryWrap.hidden = !guide.failed;
  } else if (showPlan && guide.rows[0]?.recovery) {
    const row = guide.rows[0];
    statusText = formatRecoveryStatus(row.stage, row.moves[0]!, lang, faces);
    statusBox.dataset.tone = 'warn';
  } else if (lastStatus === 'timeout') {
    statusText = c.statusTimeout;
    statusBox.dataset.tone = 'warn';
    retryWrap.hidden = false;
  } else if (lastStatus === 'unavailable') {
    statusText = isPLL ? c.pllStatusUnavailable : isOLL ? c.ollStatusUnavailable : c.f2lStatusUnavailable;
    statusBox.dataset.tone = 'warn';
    retryWrap.hidden = false;
  } else if (lastStatus === 'offline') {
    statusText = c.statusOfflineWorker;
    statusBox.dataset.tone = 'warn';
    retryWrap.hidden = false;
  } else if (lastStatus === 'invalid') {
    statusText = c.statusInvalid;
    statusBox.dataset.tone = 'warn';
  } else if (lastStatus === 'unsupported') {
    statusText = c.statusUnsupported;
    statusBox.dataset.tone = 'warn';
  } else if (noAltNotice) {
    statusText = c.altNone;
  } else if (showPlan && guide.rows.length > 0) {
    // Playlist below the cube already displays the live sequence and next move.
    statusText = '';
  } else if (lastStatus === 'loading') {
    statusText = c.statusAnalyzing;
  } else if (isPLL) {
    const activeCase = pllPlan?.step.caseId ?? pllRec?.caseId;
    const activeName = activeCase ? pllCaseName(activeCase, lang) : '';
    if (pllPlan && pllPlan.completedCount > 0 && !pllReady) {
      statusText = assistance === 0
        ? c.pllStatusMidClusterSolo
        : c.pllStatusMidCluster(activeName, pllPlan.remaining.length);
    } else if (!pllReady) {
      statusText = c.pllStatusBlocked;
      statusBox.dataset.tone = 'warn';
    } else if (pllTransitionNote && assistance === 0) {
      statusText = pllTransitionNote === 'corners'
        ? c.pllStatusCornersJustSolved
        : c.pllStatusEdgesJustSolved;
      statusBox.dataset.tone = 'success';
    } else if (assistance === 1) {
      const equiv = pllRec && pllRec.equivalentAufs.length > 1
        ? formatEquivalentAufList(pllRec.equivalentAufs, pllRec.topFace, lang, faces)
        : '';
      statusText = c.pllStatusReadyLevel1(activeName, equiv);
    }
  } else if (isOLL) {
    const activeCase = ollPlan?.step.caseId ?? ollRec?.caseId;
    const activeName = activeCase ? ollCaseName(activeCase, lang) : '';
    if (ollPlan && ollPlan.completedCount > 0 && !f2lDone) {
      statusText = assistance === 0
        ? c.ollStatusMidClusterSolo
        : c.ollStatusMidCluster(activeName, ollPlan.remaining.length);
    } else if (!f2lDone) {
      statusText = c.ollStatusF2LBroken;
      statusBox.dataset.tone = 'warn';
    } else if (ollEdgesJustSolved && assistance === 0) {
      statusText = c.ollStatusEdgesJustSolved;
      statusBox.dataset.tone = 'success';
    } else if (assistance === 1) {
      const equiv = ollRec && ollRec.equivalentAufs.length > 1
        ? formatEquivalentAufList(ollRec.equivalentAufs, ollRec.topFace, lang, faces)
        : '';
      statusText = c.ollStatusReadyLevel1(activeName, equiv);
    }
  } else if (isF2L) {
    const slot = pickF2LSlot(f2lRec!, selectedF2LSlotId);
    const pairLabel = slotIdToName(f2lPlan?.step.goal ?? slot?.id ?? '', lang);
    if (f2lPlan && f2lPlan.completedCount > 0 && !crossDone) {
      statusText = c.f2lStatusMidCluster(pairLabel, f2lPlan.remaining.length);
    } else if (!crossDone) {
      statusText = c.f2lStatusCrossBroken;
      statusBox.dataset.tone = 'warn';
    } else if (justSolvedSlotId && assistance === 0) {
      statusText = c.f2lPairJustSolved(slotIdToName(justSolvedSlotId, lang), f2lRec!.solvedCount);
      statusBox.dataset.tone = 'success';
    } else if (assistance === 1) {
      statusText = c.f2lStatusReadyLevel1(pairLabel, slot ? f2lCaseLabel(slot.caseType, lang) : '');
    }
  } else if (assistance === 1 && currentStep) {
    const focus = currentStep.focus[0];
    const edge = focus ? pieceName(focus.colors, lang) : '';
    statusText = c.statusReadyLevel1(edge);
  }
  statusBox.textContent = statusText;
  statusBox.hidden = !statusText;

  // Completion card
  const compCard = el('completion-card');
  const nextF2LBtn = button('coach-next-f2l');
  const nextOllBtn = button('coach-next-oll');
  const nextPllBtn = button('coach-next-pll');
  const nextCfopBtn = button('coach-next-cfop');
  if (finished) {
    compCard.hidden = false;
    nextF2LBtn.hidden = fullRun || isF2L || isOLL || isPLL;
    nextOllBtn.hidden = !canOpenOll;
    nextPllBtn.hidden = !canOpenPll;
    nextCfopBtn.hidden = !canOpenCfop;
    renderCFOPSummary(fullRun && solved);
    button('coach-blind-next').className = fullRun || (isF2L && !canOpenOll) || (isOLL && !canOpenPll) || (isPLL && !canOpenCfop)
      ? 'btn-primary'
      : 'btn-secondary';
    if (fullRun) {
      const summary = summarizeCFOPRun('solved', completed, maxAssistanceUsed);
      el('completion-badge').textContent = summary.independent
        ? c.cfopStatusIndependentTag
        : c.cfopStatusAssistedTag;
    } else {
      el('completion-badge').textContent = isPLL
        ? (maxAssistanceUsed === 0 ? c.pllStatusIndependentTag : c.pllStatusAssistedTag)
        : isOLL
          ? (maxAssistanceUsed === 0 ? c.ollStatusIndependentTag : c.ollStatusAssistedTag)
          : isF2L
            ? (maxAssistanceUsed === 0 ? c.f2lStatusIndependentTag : c.f2lStatusAssistedTag)
            : (maxAssistanceUsed === 0 ? c.statusIndependentTag : c.statusAssistedTag);
    }
  } else {
    compCard.hidden = true;
    nextF2LBtn.hidden = true;
    nextOllBtn.hidden = true;
    nextPllBtn.hidden = true;
    nextCfopBtn.hidden = true;
    renderCFOPSummary(false);
  }

  renderStorageNotice();
  renderAlternativeLabel();
  applyVisualOverlays();
  updateKeyHint();
}

async function requestF2LAnalysis(intent: 'hint' | 'alternative', preferredGoal?: string): Promise<F2LStep | undefined> {
  if (disposed || demo) return undefined;
  const cube = controller.cube;
  if (cube.isSolved()) {
    lastStatus = 'solved';
    f2lPlan = undefined;
    f2lAltRing = [];
    renderState();
    return undefined;
  }
  const rec = recognizeF2L(cube.state, targetCenter);
  if (rec.f2lSolved) {
    lastStatus = 'goalReached';
    f2lPlan = undefined;
    f2lAltRing = [];
    renderState();
    return undefined;
  }
  if (!rec.crossSolved) {
    lastStatus = 'idle';
    f2lPlan = undefined;
    f2lAltRing = [];
    renderState();
    return undefined;
  }

  const guideGoal = guide.rows[0]?.stage === 'f2l' && rec.slots.some(s => !s.solved && s.id === guide.rows[0]!.goal)
    ? guide.rows[0]!.goal
    : undefined;
  const brokenGoal = [...f2lKnownSolvedOrder].reverse().find(id => rec.slots.some(s => !s.solved && s.id === id));
  const desiredGoal = preferredGoal ?? explicitF2LSlotId ?? brokenGoal ?? guideGoal ?? drillSlotId ??
    (!fullRun && lessonKind === 'f2l' ? selectedF2LSlotId : undefined);
  const slot = desiredGoal ? rec.slots.find(s => !s.solved && s.id === desiredGoal) : undefined;
  if (desiredGoal && !slot) {
    lastStatus = 'goalReached';
    f2lPlan = undefined;
    renderState();
    return undefined;
  }
  if (slot) selectedF2LSlotId = slot.id;

  const reqRev = revision;
  const reqSession = sessionId;
  const requestId = nextRequestId();
  lastStatus = 'loading';
  noAltNotice = false;
  renderState();

  try {
    const reply = await client.solve({
      stage: 'f2l',
      sessionId: reqSession,
      revision: reqRev,
      requestId,
      scrambleMoves: scrambleMoves.slice(),
      userMoves: userMoves.slice(),
      method,
      targetCenter,
      frontCenter,
      intent,
      ...(slot ? { preferredGoal: slot.id } : {}),
    });
    if (disposed || reqSession !== sessionId || reqRev !== revision) return undefined;
    lastStatus = reply.status;
    if (reply.status === 'ready') {
      const base = controller.cube;
      f2lAltBaseCube = base.clone();
      if (intent === 'alternative') {
        f2lAltRing = reply.alternative ? [reply.step, reply.alternative] : [reply.step];
        f2lAltLoadedForRev = reqRev;
        if (f2lAltRing.length > 1) {
          f2lAltIndex = 1;
          f2lPlan = createF2LPlanState(f2lAltRing[1]!, base);
          explicitAltActive = true;
        } else {
          f2lAltIndex = 0;
          f2lPlan = createF2LPlanState(reply.step, base);
          explicitAltActive = false;
          noAltNotice = true;
        }
      } else {
        f2lAltRing = [reply.step];
        f2lAltIndex = 0;
        f2lPlan = createF2LPlanState(reply.step, base);
      }
      selectedF2LSlotId = f2lPlan.step.goal;
      renderState();
      return f2lPlan.step;
    }
    f2lPlan = undefined;
    f2lAltRing = [];
    f2lAltIndex = 0;
    renderState();
    return undefined;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return undefined;
    if (disposed || reqSession !== sessionId || reqRev !== revision) return undefined;
    lastStatus = 'offline';
    f2lPlan = undefined;
    f2lAltRing = [];
    f2lAltIndex = 0;
    renderState();
    return undefined;
  }
}

async function requestOLLAnalysis(intent: 'hint' | 'alternative'): Promise<OLLStep | undefined> {
  if (disposed || demo) return undefined;
  const cube = controller.cube;
  if (cube.isSolved()) {
    lastStatus = 'solved';
    ollPlan = undefined;
    ollAltRing = [];
    renderState();
    return undefined;
  }
  const rec = recognizeOLL(cube.state, targetCenter, frontCenter);
  if (isOLLComplete(rec)) {
    lastStatus = 'goalReached';
    ollPlan = undefined;
    ollAltRing = [];
    renderState();
    return undefined;
  }
  if (!rec.f2lSolved) {
    lastStatus = 'idle';
    ollPlan = undefined;
    ollAltRing = [];
    renderState();
    return undefined;
  }

  const reqRev = revision;
  const reqSession = sessionId;
  const requestId = nextRequestId();
  lastStatus = 'loading';
  noAltNotice = false;
  renderState();

  try {
    const reply = await client.solve({
      stage: 'oll',
      sessionId: reqSession,
      revision: reqRev,
      requestId,
      scrambleMoves: scrambleMoves.slice(),
      userMoves: userMoves.slice(),
      method,
      targetCenter,
      frontCenter,
      intent,
    });
    if (disposed || reqSession !== sessionId || reqRev !== revision) return undefined;
    lastStatus = reply.status;
    if (reply.status === 'ready') {
      const base = controller.cube;
      ollAltBaseCube = base.clone();
      if (intent === 'alternative') {
        ollAltRing = reply.alternative ? [reply.step, reply.alternative] : [reply.step];
        ollAltLoadedForRev = reqRev;
        if (ollAltRing.length > 1) {
          ollAltIndex = 1;
          ollPlan = createOLLPlanState(ollAltRing[1]!, base);
          explicitAltActive = true;
        } else {
          ollAltIndex = 0;
          ollPlan = createOLLPlanState(reply.step, base);
          explicitAltActive = false;
          noAltNotice = true;
        }
      } else {
        ollAltRing = [reply.step];
        ollAltIndex = 0;
        ollPlan = createOLLPlanState(reply.step, base);
      }
      renderState();
      return ollPlan.step;
    }
    ollPlan = undefined;
    ollAltRing = [];
    ollAltIndex = 0;
    renderState();
    return undefined;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return undefined;
    if (disposed || reqSession !== sessionId || reqRev !== revision) return undefined;
    lastStatus = 'offline';
    ollPlan = undefined;
    ollAltRing = [];
    ollAltIndex = 0;
    renderState();
    return undefined;
  }
}

async function requestPLLAnalysis(intent: 'hint' | 'alternative'): Promise<PLLStep | undefined> {
  if (disposed || demo) return undefined;
  const cube = controller.cube;
  if (cube.isSolved()) {
    lastStatus = 'solved';
    pllPlan = undefined;
    pllAltRing = [];
    renderState();
    return undefined;
  }
  const rec = recognizePLL(cube.state, targetCenter, frontCenter);
  if (!rec.f2lSolved || !rec.ollSolved) {
    lastStatus = 'idle';
    pllPlan = undefined;
    pllAltRing = [];
    renderState();
    return undefined;
  }

  const reqRev = revision;
  const reqSession = sessionId;
  const requestId = nextRequestId();
  lastStatus = 'loading';
  noAltNotice = false;
  renderState();

  try {
    const reply = await client.solve({
      stage: 'pll',
      sessionId: reqSession,
      revision: reqRev,
      requestId,
      scrambleMoves: scrambleMoves.slice(),
      userMoves: userMoves.slice(),
      method,
      targetCenter,
      frontCenter,
      intent,
    });
    if (disposed || reqSession !== sessionId || reqRev !== revision) return undefined;
    lastStatus = reply.status;
    if (reply.status === 'ready') {
      const base = controller.cube;
      pllAltBaseCube = base.clone();
      if (intent === 'alternative') {
        pllAltRing = reply.alternative ? [reply.step, reply.alternative] : [reply.step];
        pllAltLoadedForRev = reqRev;
        if (pllAltRing.length > 1) {
          pllAltIndex = 1;
          pllPlan = createPLLPlanState(pllAltRing[1]!, base);
          explicitAltActive = true;
        } else {
          pllAltIndex = 0;
          pllPlan = createPLLPlanState(reply.step, base);
          explicitAltActive = false;
          noAltNotice = true;
        }
      } else {
        pllAltRing = [reply.step];
        pllAltIndex = 0;
        pllPlan = createPLLPlanState(reply.step, base);
      }
      renderState();
      return pllPlan.step;
    }
    pllPlan = undefined;
    pllAltRing = [];
    pllAltIndex = 0;
    renderState();
    return undefined;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return undefined;
    if (disposed || reqSession !== sessionId || reqRev !== revision) return undefined;
    lastStatus = 'offline';
    pllPlan = undefined;
    pllAltRing = [];
    pllAltIndex = 0;
    renderState();
    return undefined;
  }
}

async function requestAnalysis(intent: 'hint' | 'alternative', preferredGoal?: string): Promise<VerifiedStep | F2LStep | OLLStep | PLLStep | undefined> {
  if (lessonKind === 'pll') return requestPLLAnalysis(intent);
  if (lessonKind === 'oll') return requestOLLAnalysis(intent);
  if (isF2LLesson(lessonKind)) return requestF2LAnalysis(intent, preferredGoal);
  if (disposed || demo) return undefined;
  const cube = controller.cube;
  if (cube.isSolved()) {
    lastStatus = 'solved';
    currentStep = undefined;
    stepBaseCube = undefined;
    pickedGoal = undefined;
    stepRing = [];
    ringIndex = 0;
    renderState();
    return undefined;
  }
  if (crossSolved(cube.state, whiteFaceIndex(cube))) {
    lastStatus = 'goalReached';
    currentStep = undefined;
    stepBaseCube = undefined;
    pickedGoal = undefined;
    stepRing = [];
    ringIndex = 0;
    renderState();
    return undefined;
  }

  const reqRev = revision;
  const reqSession = sessionId;
  const requestId = nextRequestId();
  lastStatus = 'loading';
  noAltNotice = false;
  renderState();

  try {
    const goalHint = intent === 'alternative' ? undefined : (preferredGoal ?? pickedGoal);
    const reply = await client.solve({
      sessionId: reqSession,
      revision: reqRev,
      requestId,
      scrambleMoves: scrambleMoves.slice(),
      userMoves: userMoves.slice(),
      method,
      targetCenter,
      frontCenter,
      intent,
      ...(goalHint ? { preferredGoal: goalHint } : {}),
    });
    if (disposed || reqSession !== sessionId || reqRev !== revision) return undefined;
    lastStatus = reply.status;
    if (reply.status === 'ready') {
      stepBaseCube = controller.cube;
      if (intent === 'alternative') {
        const extras = reply.alternatives ?? (reply.alternative ? [reply.alternative] : []);
        stepRing = [reply.step, ...extras];
        altLoadedForRev = reqRev;
        if (stepRing.length > 1) {
          ringIndex = 1;
          currentStep = stepRing[1];
          pickedGoal = currentStep?.goal;
          explicitAltActive = true;
        } else {
          ringIndex = 0;
          currentStep = reply.step;
          explicitAltActive = false;
          noAltNotice = true;
        }
      } else {
        stepRing = [reply.step];
        ringIndex = 0;
        currentStep = reply.step;
        if (pickedGoal && reply.step.goal !== pickedGoal) pickedGoal = undefined;
      }
      renderState();
      return currentStep;
    }
    currentStep = undefined;
    stepRing = [];
    ringIndex = 0;
    renderState();
    return undefined;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return undefined;
    if (disposed || reqSession !== sessionId || reqRev !== revision) return undefined;
    lastStatus = 'offline';
    currentStep = undefined;
    stepRing = [];
    ringIndex = 0;
    renderState();
    return undefined;
  }
}

function recordCompletionIfFinished(): void {
  const cube = controller.cube;
  if (!isLessonFinished(cube)) return;
  if (fullRun) {
    completed = recordCFOPCompletion(completed, revision, maxAssistanceUsed);
    persistProgress(true);
    return;
  }
  const prefix = lessonKind === 'pll' ? 'pll' : lessonKind === 'oll' ? 'oll' : lessonKind === 'f2l-four' ? 'f2l-four' : lessonKind === 'f2l' ? 'f2l' : 'cross';
  const tag = maxAssistanceUsed === 0 ? `${prefix}:independent:${revision}` : `${prefix}:assisted:${revision}`;
  if (!completed.includes(tag)) completed.push(tag);
  persistProgress(true);
}

function applySessionState(next: {
  lesson?: CoachLessonKind;
  fullRun?: boolean;
  sessionId?: string;
  scramble: string[];
  moves: string[];
  resetCamera?: boolean;
  selfPractice?: boolean;
  keepRevision?: number;
  maxAssist?: 0 | 1 | 2 | 3;
  completed?: string[];
  preferredSlotId?: string | undefined;
  drillSlotId?: string | undefined;
}): boolean {
  stopDemo();
  client.cancel();
  guide.reset();
  llTrainer = false;
  llRound = undefined;
  llWeakEmpty = false;
  if (!controller.loadHistory({ version: 1, scrambleMoves: next.scramble, userMoves: next.moves })) {
    lastStatus = 'invalid';
    renderState();
    return false;
  }
  if (next.fullRun !== undefined) fullRun = next.fullRun;
  if (fullRun) {
    cfopStage = detectCFOPStage(controller.cube.state, targetCenter, frontCenter);
    lessonKind = cfopLessonFor(cfopStage);
  } else if (next.lesson) {
    lessonKind = next.lesson;
  }
  if (next.sessionId) sessionId = next.sessionId;
  scrambleMoves = next.scramble.slice();
  userMoves = next.moves.slice();
  lessonReady = true;
  selfPractice = Boolean(next.selfPractice);
  showPlan = !selfPractice;
  revision = next.keepRevision ?? revision + 1;
  assistance = 0;
  maxAssistanceUsed = next.maxAssist ?? 0;
  completed = next.completed ? next.completed.slice() : [];
  currentStep = undefined;
  stepBaseCube = undefined;
  pickedGoal = undefined;
  stepRing = [];
  ringIndex = 0;
  altLoadedForRev = -1;
  f2lPlan = undefined;
  f2lAltRing = [];
  f2lAltIndex = 0;
  f2lAltBaseCube = undefined;
  f2lAltLoadedForRev = -1;
  selectedF2LSlotId = next.preferredSlotId;
  explicitF2LSlotId = undefined;
  explicitAltActive = false;
  justSolvedSlotId = undefined;
  drillSlotId = next.drillSlotId;
  if (isF2LLesson(lessonKind)) {
    syncF2LKnownSolved(controller.cube.state, true);
  } else {
    f2lSolvedIds = new Set();
    f2lKnownSolvedOrder = [];
  }
  ollPlan = undefined;
  ollAltRing = [];
  ollAltIndex = 0;
  ollAltBaseCube = undefined;
  ollAltLoadedForRev = -1;
  ollEdgesJustSolved = false;
  ollPrevPhase = lessonKind === 'oll'
    ? recognizeOLL(controller.cube.state, targetCenter, frontCenter).phase
    : undefined;
  pllPlan = undefined;
  pllAltRing = [];
  pllAltIndex = 0;
  pllAltBaseCube = undefined;
  pllAltLoadedForRev = -1;
  pllTransitionNote = undefined;
  pllPrevPhase = lessonKind === 'pll'
    ? recognizePLL(controller.cube.state, targetCenter, frontCenter).phase
    : undefined;
  noAltNotice = false;
  lastStatus = 'idle';
  peekReturnPose = undefined;
  customFooterNote = '';
  progressCleared = false;

  syncLessonUrl();
  if (next.resetCamera !== false) {
    renderer.setCameraPose(initialPose);
    resetViewHint();
  }
  renderStaticText();
  renderState();
  persistProgress(true);
  return true;
}

function startFreshF2LLesson(scramble: string[], solo = false, preferredSlotId?: string): void {
  pendingHandoff = undefined;
  applySessionState({
    fullRun: false,
    lesson: 'f2l',
    sessionId: newCoachSessionId(),
    scramble,
    moves: ['z2'],
    selfPractice: solo,
    keepRevision: 0,
    maxAssist: 0,
    completed: [],
    preferredSlotId,
  });
}

function startFreshF2LFourLesson(scramble: string[], solo = false, preferredSlotId?: string): void {
  pendingHandoff = undefined;
  applySessionState({
    fullRun: false,
    lesson: 'f2l-four',
    sessionId: newCoachSessionId(),
    scramble,
    moves: ['z2'],
    selfPractice: solo,
    keepRevision: 0,
    maxAssist: 0,
    completed: [],
    preferredSlotId,
  });
}

function enterF2LLesson(keepSolvedCross = true): void {
  pendingHandoff = undefined;
  const cube = controller.cube;
  if (keepSolvedCross && !llTrainer && !isLegacyCrossFDScramble(scrambleMoves, sessionId) && !cube.isSolved()) {
    const rec = recognizeF2L(cube.state, targetCenter);
    if (rec.crossSolved && !rec.f2lSolved) {
      const start = f2lCarryOverHistory(scrambleMoves, userMoves);
      applySessionState({
        fullRun: false,
        lesson: 'f2l',
        sessionId: newCoachSessionId(),
        scramble: start.scramble,
        moves: start.moves,
        resetCamera: false,
        selfPractice: false,
        keepRevision: 0,
        maxAssist: 0,
        completed: [],
      });
      return;
    }
  }
  startFreshF2LLesson(generateLiveF2LPracticeScramble(scrambleMoves), false);
}

function enterF2LFourLesson(keepSolvedCross = true): void {
  pendingHandoff = undefined;
  const cube = controller.cube;
  if (keepSolvedCross && !llTrainer && !isLegacyCrossFDScramble(scrambleMoves, sessionId) && !cube.isSolved()) {
    const rec = recognizeF2L(cube.state, targetCenter);
    if (rec.crossSolved && !rec.f2lSolved) {
      const start = f2lCarryOverHistory(scrambleMoves, userMoves);
      applySessionState({
        fullRun: false,
        lesson: 'f2l-four',
        sessionId: newCoachSessionId(),
        scramble: start.scramble,
        moves: start.moves,
        resetCamera: false,
        selfPractice: false,
        keepRevision: 0,
        maxAssist: 0,
        completed: [],
      });
      return;
    }
  }
  startFreshF2LFourLesson(generateLiveF2LFourScramble(scrambleMoves), false);
}

/** Start a fresh OLL lesson. `scramble` (from `ollPreset`) already includes `z2` — keep `moves: []`. */
function startFreshOLLLesson(scramble: string[], solo = false): void {
  pendingHandoff = undefined;
  applySessionState({
    fullRun: false,
    lesson: 'oll',
    sessionId: newCoachSessionId(),
    scramble,
    moves: [],
    selfPractice: solo,
    keepRevision: 0,
    maxAssist: 0,
    completed: [],
  });
}

function enterOLLLesson(keepSolvedF2L = true, keepSolvedCube = false): void {
  pendingHandoff = undefined;
  const cube = controller.cube;
  if (keepSolvedF2L && !llTrainer && !isLegacyCrossFDScramble(scrambleMoves, sessionId) && shouldCarryOverToOLL(cube, targetCenter, frontCenter, keepSolvedCube)) {
    const start = f2lCarryOverHistory(scrambleMoves, userMoves);
    applySessionState({
      fullRun: false,
      lesson: 'oll',
      sessionId: newCoachSessionId(),
      scramble: start.scramble,
      moves: start.moves,
      resetCamera: false,
      selfPractice: false,
      keepRevision: 0,
      maxAssist: 0,
      completed: [],
    });
    return;
  }
  const picked = generateLiveOLLPracticeScramble(scrambleMoves, lastOLLPracticeCase);
  lastOLLPracticeCase = { caseId: picked.caseId, auf: picked.auf };
  startFreshOLLLesson(picked.scramble, false);
}

/** Start a fresh PLL lesson. `scramble` (from `pllPreset`) already includes `z2` — keep `moves: []`. */
function startFreshPLLLesson(scramble: string[], solo = false): void {
  pendingHandoff = undefined;
  applySessionState({
    fullRun: false,
    lesson: 'pll',
    sessionId: newCoachSessionId(),
    scramble,
    moves: [],
    selfPractice: solo,
    keepRevision: 0,
    maxAssist: 0,
    completed: [],
  });
}

function enterPLLLesson(keepSolvedOLL = true, keepSolvedCube = false): void {
  pendingHandoff = undefined;
  const cube = controller.cube;
  if (keepSolvedOLL && !llTrainer && !isLegacyCrossFDScramble(scrambleMoves, sessionId) && shouldCarryOverToPLL(cube, targetCenter, frontCenter, keepSolvedCube)) {
    const start = f2lCarryOverHistory(scrambleMoves, userMoves);
    applySessionState({
      fullRun: false,
      lesson: 'pll',
      sessionId: newCoachSessionId(),
      scramble: start.scramble,
      moves: start.moves,
      resetCamera: false,
      selfPractice: false,
      keepRevision: 0,
      maxAssist: 0,
      completed: [],
    });
    return;
  }
  const picked = generateLivePLLPracticeScramble(scrambleMoves);
  lastPLLPracticeCase = undefined;
  startFreshPLLLesson(picked.scramble, false);
}

function startFreshCFOPRun(scramble?: string[], solo = false): void {
  pendingHandoff = undefined;
  applySessionState({
    fullRun: true,
    sessionId: newCoachSessionId(),
    scramble: scramble ?? generateLiveCFOPRunScramble(scrambleMoves),
    moves: ['z2'],
    selfPractice: solo,
    keepRevision: 0,
    maxAssist: 0,
    completed: [],
  });
}

function enterCFOPRunLesson(keepUnsolvedCross = false): void {
  pendingHandoff = undefined;
  const cube = controller.cube;
  if (keepUnsolvedCross && !llTrainer && !isLegacyCrossFDScramble(scrambleMoves, sessionId) && !cube.isSolved()
    && detectCFOPStage(cube.state, targetCenter, frontCenter) === 'cross') {
    const start = f2lCarryOverHistory(scrambleMoves, userMoves);
    applySessionState({
      fullRun: true,
      sessionId: newCoachSessionId(),
      scramble: start.scramble,
      moves: start.moves,
      resetCamera: false,
      selfPractice: false,
      keepRevision: 0,
      maxAssist: 0,
      completed: [],
    });
    return;
  }
  startFreshCFOPRun();
}

function enterCrossLesson(keepUnsolvedCross = false): void {
  pendingHandoff = undefined;
  const cube = controller.cube;
  if (keepUnsolvedCross && !llTrainer && !isLegacyCrossFDScramble(scrambleMoves, sessionId) && !cube.isSolved()
    && !crossSolved(cube.state, whiteFaceIndex(cube))) {
    const start = f2lCarryOverHistory(scrambleMoves, userMoves);
    applySessionState({
      fullRun: false,
      lesson: 'cross',
      sessionId: newCoachSessionId(),
      scramble: start.scramble,
      moves: start.moves,
      resetCamera: false,
      selfPractice: false,
      keepRevision: 0,
      maxAssist: 0,
      completed: [],
    });
    return;
  }
  startFreshLesson(generateLiveCrossScramble(scrambleMoves), false);
}

function loadLLCase(item: LLCase, rotation: number, offset: number, keepRound = false): void {
  stopDemo();
  client.cancel();
  guide.reset();
  const setup = llPreset(item, rotation, offset);
  if (!controller.loadHistory({ version: 1, scrambleMoves: setup, userMoves: [] })) return;
  llSetupMoves = setup.slice();
  llUserMoves = [];
  llRotation = ((rotation % 4) + 4) % 4;
  llOffset = ((offset % 4) + 4) % 4;
  llClusters = [];
  if (!keepRound || !llRound || llRound.item.id !== item.id) {
    llRound = startLLRound(item);
    llChoices = buildLLChoices(item);
    llChunksShown = 0;
  } else {
    llChunksShown = llRound.revealed ? Math.max(1, llChunksShown) : 0;
  }
  llWeakEmpty = false;
  renderer.setCameraPose(initialPose);
  resetViewHint();
  renderStaticText();
  renderState();
}

function startNextLLRound(kind: LLKind, mode: LLPracticeMode, specificId?: string): void {
  llKind = kind;
  llMode = mode;
  const groups = groupsForLLKind(kind);
  if (!groups.includes(llGroup)) llGroup = groups[0] ?? 'dot';
  const previousId = llRound?.item.kind === kind ? llRound.item.id : undefined;

  let picked: LLCase | undefined;
  if (mode === 'specific') {
    const cases = casesForLLKind(kind);
    picked = (specificId ? cases.find(c => c.id === specificId) : undefined) ?? cases[0];
  } else {
    picked = pickNextLLCase(kind, mode, llStats, mode === 'group' ? llGroup : undefined, previousId);
  }

  if (!picked) {
    stopDemo();
    client.cancel();
    guide.reset();
    llRound = undefined;
    llChoices = [];
    llClusters = [];
    llChunksShown = 0;
    llSetupMoves = [];
    llUserMoves = [];
    llWeakEmpty = mode === 'weak';
    renderStaticText();
    renderState();
    return;
  }

  const rotation = Math.floor(Math.random() * 4);
  const offset = kind === 'pll' ? Math.floor(Math.random() * 4) : 0;
  loadLLCase(picked, rotation, offset, false);
}

function startLLDemo(): void {
  if (demo) { stopDemo(); return; }
  if (!llRound || renderer.isAnimating || !controller.inputEnabled) return;
  const demoMoves = guide.rows.flatMap(row=>row.moves);
  if (!demoMoves.length) return;
  if (!llRound.revealed && !llRound.solved) {
    scoreLLRound(llRound, llStats, 'reveal');
    llStatsPersisted = writeLLStats(llStats);
  }
  llChunksShown = llClusters.length ? Math.min(llClusters.length, Math.max(1, llChunksShown)) : Math.max(1, llChunksShown);

  const copyCube = controller.cube;

  const currentSnapshot = controller.cube.state.slice();
  demo = { camera: renderer.getCameraPose(), state: currentSnapshot };
  controller.lockInput(DEMO_LOCK);
  try {
    pieceArrow.clear();
    renderer.clearCoachOverlays();
    renderer.enableOrbit(false);
    renderer.setSpeed(550);
    renderer.setState(copyCube.state.slice());
    const snapshots = demoMoves.map(move => {
      copyCube.applyMove(move);
      return { move, stateAfter: copyCube.state.slice() };
    });
    renderer.enqueueMoves(snapshots);
    renderState();
  } catch (error) {
    stopDemo();
    throw error;
  }
}

// The v1 CFOP record stores the initial z2 before any player moves for pre-z2 scrambles.
// Carried-over sessions bake the full history into scrambleMoves and start with userMoves = [].
function lastPlayerMove(): string | undefined {
  if (userMoves.length === 0) return undefined;
  if (fullRun) {
    const hasInitialZ2 = f2lNeedsInitialZ2(scrambleMoves, userMoves, targetCenter);
    return userMoves.length === 1 && hasInitialZ2 ? undefined : userMoves.at(-1);
  }
  if (lessonKind === 'oll' || lessonKind === 'pll') return userMoves.at(-1);
  const hasInitialZ2 = f2lNeedsInitialZ2(scrambleMoves, userMoves, targetCenter);
  return userMoves.length === 1 && hasInitialZ2 ? undefined : userMoves.at(-1);
}

function startFreshLesson(moves: string[], solo = false): void {
  pendingHandoff = undefined;
  applySessionState({
    fullRun: false,
    lesson: 'cross',
    sessionId: newCoachSessionId(),
    scramble: moves,
    moves: ['z2'],
    selfPractice: solo,
    keepRevision: 0,
    maxAssist: 0,
    completed: [],
  });
}

function stopDemo(): void {
  if (!demo) return;
  const snapshot = demo;
  demo = undefined;
  clearTimeout(snapshot.timeout);
  try {
    renderer.setState(snapshot.state);
    renderer.setCameraPose(snapshot.camera);
  } finally {
    renderer.setSpeed(150);
    renderer.enableOrbit(true);
    controller.unlockInput(DEMO_LOCK);
    renderState();
  }
}

async function startDemo(): Promise<void> {
  if (demo) { stopDemo(); return; }
  if (renderer.isAnimating || !controller.inputEnabled) return;
  bumpAssistance(3);
  const demoMoves = guide.rows[0]?.moves;
  if (!demoMoves?.length || disposed || renderer.isAnimating || !controller.inputEnabled) return;

  const copyCube = controller.cube;
  demo = { camera: renderer.getCameraPose(), state: copyCube.state.slice() };
  controller.lockInput(DEMO_LOCK);
  try {
    pieceArrow.clear();
    renderer.clearCoachOverlays();
    renderer.enableOrbit(false);
    renderer.setSpeed(550);
    const snapshots = demoMoves.map(move => {
      copyCube.applyMove(move);
      return { move, stateAfter: copyCube.state.slice() };
    });
    renderer.enqueueMoves(snapshots);
    renderState();
  } catch (error) {
    stopDemo();
    throw error;
  }
}

async function setAssistanceLevel(level: 0 | 1 | 2): Promise<void> {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  showPlan = level === 2;
  assistance = level;
  if (level === 0) {
    client.cancel();
    explicitAltActive = false;
    noAltNotice = false;
    renderState();
    return;
  }
  bumpAssistance(level);
  noAltNotice = false;
  if (lessonKind === 'pll') {
    if (pllPlan?.remaining.length) {
      renderState();
      return;
    }
    const rec = recognizePLL(controller.cube.state, targetCenter, frontCenter);
    if (!rec.f2lSolved || !rec.ollSolved) {
      renderState();
      return;
    }
    await requestPLLAnalysis('hint');
    return;
  }
  if (lessonKind === 'oll') {
    if (ollPlan?.remaining.length) {
      renderState();
      return;
    }
    const rec = recognizeOLL(controller.cube.state, targetCenter, frontCenter);
    if (!rec.f2lSolved) {
      renderState();
      return;
    }
    await requestOLLAnalysis('hint');
    return;
  }
  if (isF2LLesson(lessonKind)) {
    if (f2lPlan?.remaining.length) {
      renderState();
      return;
    }
    const rec = recognizeF2L(controller.cube.state, targetCenter);
    if (!rec.crossSolved) {
      renderState();
      return;
    }
    await requestF2LAnalysis('hint', explicitF2LSlotId);
    return;
  }
  if (!currentStep) await requestAnalysis('hint');
  else renderState();
}

// Event bindings
renderer.onIdle = () => {
  if (demo) demo.timeout = window.setTimeout(stopDemo, 900);
  else renderState();
};

renderer.onContextChange = available => {
  if (available) controller.unlockInput('context');
  else {
    stopDemo();
    controller.lockInput('context');
  }
  const msg = el('context-message');
  msg.hidden = available;
  msg.textContent = available ? '' : copy().contextLost;
  renderState();
};

controller.onMoveApplied(({ move }) => {
  if (isUndoing) return;
  const nowCube = controller.cube;
  const usedGuide = !demo && !llTrainer && showPlan && guide.rows.length > 0;
  const guideAssistStage = guide.rows[0]?.recovery && guide.rows[1] ? guide.rows[1].stage : cfopStage;
  if (!demo) guide.advance(move,nowCube.toString());

  if (llTrainer) {
    if (demo) return;
    llUserMoves.push(move);
    const { statsChanged } = evaluateLLCubeStatus(nowCube, llRound, llStats, Boolean(demo));
    if (statsChanged) llStatsPersisted = writeLLStats(llStats);
    renderState();
    return;
  }

  if (usedGuide) {
    if (maxAssistanceUsed < 2) maxAssistanceUsed = 2;
    if (fullRun) completed = recordCFOPStageAssist(completed,guideAssistStage,2);
  }

  if (lessonKind === 'pll') {
    userMoves.push(move);
    revision += 1;
    pendingHandoff = undefined;
    customFooterNote = '';
    progressCleared = false;
    noAltNotice = false;
    pllTransitionNote = undefined;

    const advanced = pllPlan ? advancePLLPlan(pllPlan, move, nowCube) : undefined;
    if (advanced && advanced.remaining.length > 0) {
      // Preserve guided algorithm mid-sequence even while M/E/S temporarily shifts centers.
      pllPlan = advanced;
      pllAltRing = [];
      pllAltIndex = 0;
      pllAltBaseCube = undefined;
      pllAltLoadedForRev = -1;
      lastStatus = 'ready';
      persistProgress();
      renderState();
      return;
    }

    pllPlan = undefined;
    explicitAltActive = false;
    pllAltRing = [];
    pllAltIndex = 0;
    pllAltBaseCube = undefined;
    pllAltLoadedForRev = -1;

    if (nowCube.isSolved()) {
      pllPrevPhase = 'done';
      if (fullRun) syncFullRunStage(false);
      recordCompletionIfFinished();
      renderState();
      return;
    }

    if (fullRun) {
      syncFullRunStage(true);
      persistProgress();
      if (assistance >= 1) {
        void requestAnalysis('hint', isF2LLesson(lessonKind) ? explicitF2LSlotId : undefined);
      } else {
        lastStatus = 'idle';
        renderState();
      }
      return;
    }

    const rec = recognizePLL(nowCube.state, targetCenter, frontCenter);
    if (pllPrevPhase === 'corners' && rec.phase === 'edges') pllTransitionNote = 'corners';
    else if ((pllPrevPhase === 'corners' || pllPrevPhase === 'edges') && rec.phase === 'auf') pllTransitionNote = 'edges';
    pllPrevPhase = rec.phase;

    persistProgress();
    if (!rec.f2lSolved || !rec.ollSolved) {
      lastStatus = 'idle';
      renderState();
      return;
    }
    if (assistance >= 1) {
      void requestPLLAnalysis('hint');
    } else {
      lastStatus = 'idle';
      renderState();
    }
    return;
  }

  if (lessonKind === 'oll') {
    userMoves.push(move);
    revision += 1;
    pendingHandoff = undefined;
    customFooterNote = '';
    progressCleared = false;
    noAltNotice = false;
    ollEdgesJustSolved = false;

    const advanced = ollPlan ? advanceOLLPlan(ollPlan, move, nowCube) : undefined;
    if (advanced && advanced.remaining.length > 0) {
      // Preserve guided algorithm mid-sequence even while F2L is temporarily open.
      ollPlan = advanced;
      ollAltRing = [];
      ollAltIndex = 0;
      ollAltBaseCube = undefined;
      ollAltLoadedForRev = -1;
      lastStatus = 'ready';
      persistProgress();
      renderState();
      return;
    }

    ollPlan = undefined;
    explicitAltActive = false;
    ollAltRing = [];
    ollAltIndex = 0;
    ollAltBaseCube = undefined;
    ollAltLoadedForRev = -1;

    const rec = recognizeOLL(nowCube.state, targetCenter, frontCenter);
    if (ollPrevPhase === 'edges' && rec.phase === 'corners') {
      ollEdgesJustSolved = true;
    }
    ollPrevPhase = rec.phase;

    if (fullRun) {
      if (nowCube.isSolved()) {
        syncFullRunStage(false);
        recordCompletionIfFinished();
        renderState();
        return;
      }
      syncFullRunStage(true);
      persistProgress();
      if (assistance >= 1) {
        void requestAnalysis('hint', isF2LLesson(lessonKind) ? explicitF2LSlotId : undefined);
      } else {
        lastStatus = 'idle';
        renderState();
      }
      return;
    }

    if (nowCube.isSolved() || isOLLComplete(rec)) {
      recordCompletionIfFinished();
      renderState();
      return;
    }
    persistProgress();
    if (!rec.f2lSolved) {
      lastStatus = 'idle';
      renderState();
      return;
    }
    if (assistance >= 1) {
      void requestOLLAnalysis('hint');
    } else {
      lastStatus = 'idle';
      renderState();
    }
    return;
  }

  if (isF2LLesson(lessonKind)) {
    userMoves.push(move);
    revision += 1;
    pendingHandoff = undefined;
    customFooterNote = '';
    progressCleared = false;
    noAltNotice = false;

    const advanced = f2lPlan ? advanceF2LPlan(f2lPlan, move, nowCube) : undefined;
    if (advanced && advanced.remaining.length > 0) {
      // Preserve guided cluster even while Cross is temporarily open mid-trigger.
      f2lPlan = advanced;
      f2lAltRing = [];
      f2lAltIndex = 0;
      f2lAltBaseCube = undefined;
      f2lAltLoadedForRev = -1;
      lastStatus = 'ready';
      persistProgress();
      renderState();
      return;
    }

    f2lPlan = undefined;
    explicitAltActive = false;
    f2lAltRing = [];
    f2lAltIndex = 0;
    f2lAltBaseCube = undefined;
    f2lAltLoadedForRev = -1;

    const rec = recognizeF2L(nowCube.state, targetCenter);
    const prevSolvedSet = new Set(f2lSolvedIds);
    const newlySolved = rec.crossSolved
      ? rec.slots.find(s => s.solved && !prevSolvedSet.has(s.id))
      : undefined;
    const newlyBroken = rec.crossSolved
      ? rec.slots.find(s => !s.solved && prevSolvedSet.has(s.id))
      : undefined;
    if (rec.crossSolved) {
      syncF2LKnownSolved(nowCube.state, false);
      if (newlyBroken && explicitF2LSlotId && explicitF2LSlotId !== newlyBroken.id) {
        explicitF2LSlotId = undefined;
      }
      if (explicitF2LSlotId && rec.slots.find(s => s.id === explicitF2LSlotId)?.solved) {
        explicitF2LSlotId = undefined;
      }
    }
    justSolvedSlotId = newlySolved && !rec.f2lSolved ? newlySolved.id : undefined;
    if (drillSlotId && rec.crossSolved && rec.slots.find(s => s.id === drillSlotId)?.solved) {
      drillSlotId = undefined;
      renderStaticText();
    }

    if (fullRun) {
      if (nowCube.isSolved()) {
        syncFullRunStage(false);
        recordCompletionIfFinished();
        renderState();
        return;
      }
      syncFullRunStage(true);
      if (isF2LLesson(lessonKind)) {
        selectedF2LSlotId = explicitF2LSlotId;
      }
      persistProgress();
      if (assistance >= 1) {
        void requestAnalysis('hint', isF2LLesson(lessonKind) ? explicitF2LSlotId : undefined);
      } else {
        lastStatus = 'idle';
        renderState();
      }
      return;
    }

    if (nowCube.isSolved() || rec.f2lSolved) {
      selectedF2LSlotId = undefined;
      explicitF2LSlotId = undefined;
      recordCompletionIfFinished();
      renderState();
      return;
    }
    selectedF2LSlotId = explicitF2LSlotId ?? drillSlotId ?? (!fullRun && lessonKind === 'f2l' && selectedF2LSlotId && !rec.slots.find(s => s.id === selectedF2LSlotId)?.solved ? selectedF2LSlotId : undefined);
    persistProgress();
    if (!rec.crossSolved) {
      lastStatus = 'idle';
      renderState();
      return;
    }
    if (assistance >= 1) {
      void requestF2LAnalysis('hint', explicitF2LSlotId);
    } else {
      lastStatus = 'idle';
      renderState();
    }
    return;
  }

  let followedGoal: string | undefined;
  if (currentStep && stepBaseCube) {
    const m0 = currentStep.moves[0];
    if (m0) {
      if (stepBaseCube.clone().applyMove(m0).equals(nowCube)) {
        followedGoal = currentStep.goal;
      } else if (m0.endsWith('2')) {
        const f = m0[0]!;
        if (stepBaseCube.clone().applyMove(f).equals(nowCube) || stepBaseCube.clone().applyMove(f + "'").equals(nowCube)) {
          followedGoal = currentStep.goal;
        }
      }
    }
  }
  userMoves.push(move);
  revision += 1;
  currentStep = undefined;
  explicitAltActive = false;
  stepBaseCube = undefined;
  stepRing = [];
  ringIndex = 0;
  altLoadedForRev = -1;
  noAltNotice = false;
  pendingHandoff = undefined;
  customFooterNote = '';
  progressCleared = false;

  if (fullRun) {
    if (nowCube.isSolved()) {
      syncFullRunStage(false);
      recordCompletionIfFinished();
      renderState();
      return;
    }
    syncFullRunStage(true);
    persistProgress();
    if (assistance >= 1) {
      void requestAnalysis('hint', isF2LLesson(lessonKind) ? explicitF2LSlotId : followedGoal);
    } else {
      lastStatus = 'idle';
      renderState();
    }
    return;
  }

  const finished = nowCube.isSolved() || crossSolved(nowCube.state, whiteFaceIndex(nowCube));
  if (finished) {
    pickedGoal = undefined;
    recordCompletionIfFinished();
    renderState();
    return;
  }
  persistProgress();
  if (assistance >= 1) {
    void requestAnalysis('hint', followedGoal);
  } else {
    lastStatus = 'idle';
    renderState();
  }
});

button('start-from-scramble').onclick = () => {
  if (!pendingHandoff) return;
  const h = pendingHandoff;
  pendingHandoff = undefined;
  applySessionState({
    sessionId: h.sessionId,
    scramble: h.scrambleMoves,
    moves: ['z2'],
    selfPractice: false,
  });
};

button('start-from-current').onclick = () => {
  pendingHandoff = undefined;
  renderState();
};

button('new-scramble').onclick = () => {
  if (fullRun) {
    startFreshCFOPRun();
    return;
  }
  if (lessonKind === 'pll') {
    const picked = generateLivePLLPracticeScramble(scrambleMoves);
    lastPLLPracticeCase = undefined;
    startFreshPLLLesson(picked.scramble, false);
  } else if (lessonKind === 'oll') {
    const picked = generateLiveOLLPracticeScramble(scrambleMoves, lastOLLPracticeCase);
    lastOLLPracticeCase = { caseId: picked.caseId, auf: picked.auf };
    startFreshOLLLesson(picked.scramble, false);
  } else if (lessonKind === 'f2l-four') startFreshF2LFourLesson(generateLiveF2LFourScramble(scrambleMoves), false);
  else if (lessonKind === 'f2l') startFreshF2LLesson(generateLiveF2LPracticeScramble(scrambleMoves), false);
  else startFreshLesson(generateLiveCrossScramble(scrambleMoves), false);
};
button('coach-next-f2l').onclick = () => enterF2LFourLesson(true);
button('coach-next-oll').onclick = () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  const rec = recognizeF2L(controller.cube.state, targetCenter);
  if (!canProceedToOll(rec)) {
    renderState();
    return;
  }
  enterOLLLesson(true, true);
};
button('coach-next-pll').onclick = () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  const rec = recognizeOLL(controller.cube.state, targetCenter, frontCenter);
  if (!isOLLComplete(rec) && !controller.cube.isSolved()) {
    renderState();
    return;
  }
  enterPLLLesson(true, true);
};
button('coach-next-cfop').onclick = () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  enterCFOPRunLesson(false);
};
button('coach-blind-next').onclick = () => {
  if (fullRun) {
    startFreshCFOPRun(undefined,true);
    return;
  }
  if (lessonKind === 'pll') {
    const picked = generateLivePLLPracticeScramble(scrambleMoves);
    lastPLLPracticeCase = undefined;
    startFreshPLLLesson(picked.scramble, true);
  } else if (lessonKind === 'oll') {
    const picked = generateLiveOLLPracticeScramble(scrambleMoves, lastOLLPracticeCase);
    lastOLLPracticeCase = { caseId: picked.caseId, auf: picked.auf };
    startFreshOLLLesson(picked.scramble, true);
  } else if (lessonKind === 'f2l-four') startFreshF2LFourLesson(generateLiveF2LFourScramble(scrambleMoves), true);
  else if (lessonKind === 'f2l') startFreshF2LLesson(generateLiveF2LPracticeScramble(scrambleMoves), true);
  else startFreshLesson(generateLiveCrossScramble(scrambleMoves), true);
};

button('level-0').onclick = () => { void setAssistanceLevel(0); };
button('level-1').onclick = () => { void setAssistanceLevel(1); };
button('level-2').onclick = () => { void setAssistanceLevel(2); };
button('coach-demo').onclick = () => { void startDemo(); };

button('coach-alt').onclick = async () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  showPlan = true;
  if (assistance < 1) assistance = 1;
  bumpAssistance(1);
  if (lessonKind === 'pll') {
    if (pllAltLoadedForRev === revision && pllAltRing.length > 1 && pllAltBaseCube) {
      pllAltIndex = (pllAltIndex + 1) % pllAltRing.length;
      pllPlan = createPLLPlanState(pllAltRing[pllAltIndex]!, pllAltBaseCube);
      explicitAltActive = true;
      noAltNotice = false;
      peekReturnPose = undefined;
      renderState();
      return;
    }
    peekReturnPose = undefined;
    await requestPLLAnalysis('alternative');
    return;
  }
  if (lessonKind === 'oll') {
    if (ollAltLoadedForRev === revision && ollAltRing.length > 1 && ollAltBaseCube) {
      ollAltIndex = (ollAltIndex + 1) % ollAltRing.length;
      ollPlan = createOLLPlanState(ollAltRing[ollAltIndex]!, ollAltBaseCube);
      explicitAltActive = true;
      noAltNotice = false;
      peekReturnPose = undefined;
      renderState();
      return;
    }
    peekReturnPose = undefined;
    await requestOLLAnalysis('alternative');
    return;
  }
  if (isF2LLesson(lessonKind)) {
    if (f2lAltLoadedForRev === revision && f2lAltRing.length > 1 && f2lAltBaseCube) {
      f2lAltIndex = (f2lAltIndex + 1) % f2lAltRing.length;
      f2lPlan = createF2LPlanState(f2lAltRing[f2lAltIndex]!, f2lAltBaseCube);
      explicitAltActive = true;
      noAltNotice = false;
      peekReturnPose = undefined;
      renderState();
      return;
    }
    peekReturnPose = undefined;
    const altSlot = explicitF2LSlotId ?? (guide.rows[0]?.stage === 'f2l' ? guide.rows[0].goal : selectedF2LSlotId);
    await requestF2LAnalysis('alternative', altSlot);
    return;
  }
  // If ring is already loaded for this revision, cycle immediately like a circular queue.
  if (altLoadedForRev === revision && stepRing.length > 1) {
    ringIndex = (ringIndex + 1) % stepRing.length;
    currentStep = stepRing[ringIndex];
    pickedGoal = currentStep?.goal;
    explicitAltActive = true;
    noAltNotice = false;
    peekReturnPose = undefined;
    renderState();
    return;
  }
  peekReturnPose = undefined;
  await requestAnalysis('alternative');
};

button('coach-retry').onclick = () => {
  if (guide.failed) { guide.reset(false); renderState(); return; }
  void requestAnalysis('hint', isF2LLesson(lessonKind) ? selectedF2LSlotId : undefined);
};

button('peek').onclick = () => {
  if (peekReturnPose) {
    renderer.setCameraPose(peekReturnPose);
    peekReturnPose = undefined;
  } else if (lessonKind === 'pll') {
    const sticker = pllPlan?.focus[0] ?? recognizePLL(controller.cube.state, targetCenter, frontCenter).focus[0];
    if (sticker !== undefined) peekReturnPose = renderer.peekSticker(sticker);
  } else if (lessonKind === 'oll') {
    const sticker = ollPlan?.focus[0] ?? recognizeOLL(controller.cube.state, targetCenter, frontCenter).focus[0];
    if (sticker !== undefined) peekReturnPose = renderer.peekSticker(sticker);
  } else if (isF2LLesson(lessonKind)) {
    const sticker = f2lPlan?.corner[0] ?? pickF2LSlot(recognizeF2L(controller.cube.state, targetCenter), selectedF2LSlotId)?.corner.stickers[0];
    if (sticker !== undefined) peekReturnPose = renderer.peekSticker(sticker);
  } else if (currentStep?.focus[0]?.from[0] !== undefined) {
    peekReturnPose = renderer.peekSticker(currentStep.focus[0].from[0]);
  }
  resetViewHint();
  renderState();
};

button('undo').onclick = () => {
  if (llTrainer) {
    const last = llUserMoves.at(-1);
    if (!last || !controller.inputEnabled || renderer.isAnimating || demo) return;
    const inv = invert([last])[0]!;
    isUndoing = true;
    let applied = false;
    try {
      applied = controller.applyMove(inv, performance.now());
    } finally {
      isUndoing = false;
    }
    if (!applied) return;
    guide.undo(controller.cube.toString());
    llUserMoves.pop();
    renderState();
    return;
  }
  const last = lastPlayerMove();
  if (!last || !controller.inputEnabled || renderer.isAnimating || demo) return;
  const inv = invert([last])[0]!;
  isUndoing = true;
  let applied = false;
  try {
    applied = controller.applyMove(inv, performance.now());
  } finally {
    isUndoing = false;
  }
  if (!applied) return;
  client.cancel();
  guide.undo(controller.cube.toString());
  userMoves.pop();
  revision += 1;
  explicitAltActive = false;
  pickedGoal = undefined;
  currentStep = undefined;
  stepBaseCube = undefined;
  stepRing = [];
  ringIndex = 0;
  altLoadedForRev = -1;
  f2lPlan = undefined;
  f2lAltRing = [];
  f2lAltIndex = 0;
  f2lAltBaseCube = undefined;
  f2lAltLoadedForRev = -1;
  justSolvedSlotId = undefined;
  ollPlan = undefined;
  ollAltRing = [];
  ollAltIndex = 0;
  ollAltBaseCube = undefined;
  ollAltLoadedForRev = -1;
  ollEdgesJustSolved = false;
  pllPlan = undefined;
  pllAltRing = [];
  pllAltIndex = 0;
  pllAltBaseCube = undefined;
  pllAltLoadedForRev = -1;
  pllTransitionNote = undefined;
  if (fullRun) {
    syncFullRunStage(true);
  } else if (lessonKind === 'pll') {
    pllPrevPhase = recognizePLL(controller.cube.state, targetCenter, frontCenter).phase;
  } else if (lessonKind === 'oll') {
    ollPrevPhase = recognizeOLL(controller.cube.state, targetCenter, frontCenter).phase;
  } else if (isF2LLesson(lessonKind)) {
    const rec = recognizeF2L(controller.cube.state, targetCenter);
    syncF2LKnownSolved(controller.cube.state, true);
    if (explicitF2LSlotId && rec.slots.find(s => s.id === explicitF2LSlotId)?.solved) {
      explicitF2LSlotId = undefined;
    }
    selectedF2LSlotId = explicitF2LSlotId ?? drillSlotId;
  }
  noAltNotice = false;
  persistProgress();
  if (assistance >= 1 && !isLessonFinished(controller.cube)) {
    void requestAnalysis('hint', isF2LLesson(lessonKind) ? explicitF2LSlotId : undefined);
  } else {
    lastStatus = 'idle';
    renderState();
  }
};

button('restart').onclick = () => {
  if (llTrainer) {
    if (!llRound || !controller.inputEnabled || renderer.isAnimating || demo) return;
    if (!controller.loadHistory({ version: 1, scrambleMoves: llSetupMoves, userMoves: [] })) return;
    guide.reset();
    llClusters = [];
    llUserMoves = [];
    renderState();
    return;
  }
  if (fullRun) {
    applySessionState({
      fullRun: true,
      sessionId,
      scramble: scrambleMoves,
      moves: f2lRestartMoves(scrambleMoves, userMoves, targetCenter),
      selfPractice,
      maxAssist: maxAssistanceUsed,
      completed,
    });
    return;
  }
  const isF2L = isF2LLesson(lessonKind);
  const crossRestartMoves = scrambleMoves.length > 0 && new Cube(3).applyMoves(scrambleMoves).state[4] !== targetCenter
    ? []
    : ['z2'];
  applySessionState({
    fullRun: false,
    lesson: lessonKind,
    scramble: scrambleMoves,
    moves: lessonKind === 'oll' || lessonKind === 'pll'
      ? []
      : isF2L ? f2lRestartMoves(scrambleMoves, userMoves, targetCenter) : crossRestartMoves,
    selfPractice,
    preferredSlotId: isF2L ? selectedF2LSlotId : undefined,
    drillSlotId,
  });
};

button('ll-kind-oll').onclick = () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  if (llKind === 'oll' && !llWeakEmpty) return;
  startNextLLRound('oll', llMode);
};
button('ll-kind-pll').onclick = () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  if (llKind === 'pll' && !llWeakEmpty) return;
  startNextLLRound('pll', llMode);
};
button('ll-mode-mix').onclick = () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  startNextLLRound(llKind, 'mix');
};
button('ll-mode-group').onclick = () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  startNextLLRound(llKind, 'group');
};
button('ll-mode-weak').onclick = () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  startNextLLRound(llKind, 'weak');
};
button('ll-mode-specific').onclick = () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  const select = el('ll-case-select') as HTMLSelectElement;
  startNextLLRound(llKind, 'specific', select.value || undefined);
};
(el('ll-group-select') as HTMLSelectElement).onchange = event => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  llGroup = (event.target as HTMLSelectElement).value as LLCase['group'];
  if (llMode === 'group') startNextLLRound(llKind, 'group');
};
(el('ll-case-select') as HTMLSelectElement).onchange = event => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  const chosenId = (event.target as HTMLSelectElement).value;
  if (llMode === 'specific') startNextLLRound(llKind, 'specific', chosenId);
};
button('ll-rotate-u').onclick = () => {
  if (!llRound || demo || renderer.isAnimating || !controller.inputEnabled) return;
  const nextRot = nextLLRotation(llRotation);
  loadLLCase(llRound.item, nextRot, llOffset, true);
};
button('ll-next-case').onclick = () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  if (llMode === 'specific') {
    const cases = casesForLLKind(llKind);
    const idx = llRound ? cases.findIndex(item => item.id === llRound!.item.id) : -1;
    const nextItem = cases[(idx + 1) % cases.length];
    startNextLLRound(llKind, 'specific', nextItem?.id);
  } else {
    startNextLLRound(llKind, llMode);
  }
};
button('ll-hint-chunk').onclick = () => {
  if (!llRound || !llClusters.length || demo || renderer.isAnimating || !controller.inputEnabled) return;
  const next = advanceLLHintChunk(llRound, llStats, Math.min(llChunksShown, llClusters.length), llClusters.length);
  llChunksShown = next.chunksShown;
  if (next.statsChanged) llStatsPersisted = writeLLStats(llStats);
  renderState();
};
button('ll-demo').onclick = () => {
  startLLDemo();
};

button('coach-clear-progress').onclick = async () => {
  clearTimeout(saveTimer);
  saveGen += 1;
  progressCleared = true;
  const gen = saveGen;
  const res = await client.progress({ action: 'clear' });
  if (disposed || gen !== saveGen) return;
  if (res.status === 'deleted') {
    clearTabProgress();
    customFooterNote = copy().clearProgressDone;
  } else {
    customFooterNote = copy().clearProgressFailed;
  }
  renderStorageNotice();
};

const syncMotion = () => renderer.setInstant(reduced.matches);
syncMotion();
reduced.addEventListener('change', syncMotion);

const detachKeyboard = attachKeyboard(controller, () => {}, undefined, move => viewMove(move, readViewFaces()));
const detachDrag = attachDrag(renderer, controller, renderState, undefined, {
  begin: () => { pieceArrow.clear(); renderState(); },
  update: () => {},
  end: () => queueMicrotask(renderState),
  resume: () => {},
});

// Orbit consumes pointerup on the canvas. Refresh before the next keydown,
// keeping the timer for camera damping and programmatic view changes.
viewport.addEventListener('pointerup', updateKeyHint, true);
let keyPoll = 0;
const syncKeyPoll = (): void => {
  if (disposed || document.hidden) {
    if (keyPoll) { clearInterval(keyPoll); keyPoll = 0; }
    return;
  }
  updateKeyHint();
  if (!keyPoll) keyPoll = window.setInterval(updateKeyHint, 150);
};
document.addEventListener('visibilitychange', syncKeyPoll);
syncKeyPoll();

window.addEventListener('pagehide', event => {
  stopDemo();
  if (!llTrainer && lessonReady && !progressCleared) {
    const record = buildRecord();
    saveActiveSessionId(record.sessionId);
    saveTabBackup(record);
    persistProgress(true);
  }
  if (!event.persisted) {
    disposed = true;
    viewport.removeEventListener('pointerup', updateKeyHint, true);
    document.removeEventListener('visibilitychange', syncKeyPoll);
    clearInterval(keyPoll);
    keyPoll = 0;
    clearTimeout(hideTurn);
    clearTimeout(saveTimer);
    reduced.removeEventListener('change', syncMotion);
    detachKeyboard();
    detachDrag();
    detachShading();
    unmountHeader?.();
    unmountHeader = undefined;
    pieceArrow.dispose();
    guide.dispose();
    client.dispose();
    controller.dispose();
  }
});

// Bootstrapping: URL ?lesson=cfop|pll|oll|f2l|f2l-four|cross → Handoff from Home → Active IndexedDB / Tab Backup → Live generated scramble
async function bootstrap(): Promise<void> {
  const rawLesson = (() => {
    try { return new URLSearchParams(location.search).get('lesson'); }
    catch { return null; }
  })();
  const requestedLL = rawLesson === 'll';
  const requestedCFOP = rawLesson === 'cfop';
  const requestedLesson: CoachLessonKind | undefined =
    requestedLL ? 'oll' : rawLesson === 'pll' || rawLesson === 'oll' || rawLesson === 'f2l' || rawLesson === 'f2l-four' || rawLesson === 'cross'
      ? rawLesson
      : undefined;
  if (requestedCFOP) fullRun = true;
  else if (requestedLesson) lessonKind = requestedLesson;

  mountSharedHeader();
  renderStaticText();
  const handoff = readHandoff();
  const usableHandoff = isUsableHandoff(handoff) ? handoff : undefined;
  const tabBackup = readTabBackup();
  const activeId = usableHandoff?.sessionId ?? readActiveSessionId() ?? tabBackup?.sessionId;

  let stored: ProgressRecord | undefined;
  if (activeId) {
    const res = await client.progress({ action: 'read', sessionId: activeId });
    if (res.status === 'found') stored = res.record;
    else if (res.status === 'blocked' || res.status === 'quota' || res.status === 'unavailable') {
      storageMode = tabBackup ? 'tab' : 'memory';
    }
  }

  // Pick newest valid record between IndexedDB and tab backup for the same session.
  let best = stored;
  if (tabBackup && (!best
    ? (!activeId || tabBackup.sessionId === activeId)
    : (tabBackup.sessionId === best.sessionId && tabBackup.revision > best.revision))) {
    best = tabBackup;
  }

  // Never resurrect untouched legacy sample records (e.g. old F D or F D z2 F' carry-over),
  // without deleting any stored data.
  const usableBest = best && !isUntouchedLegacySampleRecord(best) ? best : undefined;
  const hasFreshHandoff = Boolean(
    usableHandoff && (!usableBest || usableBest.sessionId !== usableHandoff.sessionId
      || (usableBest.method === method && usableBest.revision === 0)),
  );

  if (requestedCFOP) {
    if (usableBest && usableBest.method === method && usableBest.lessonId === CFOP_RUN_LESSON_ID) {
      applySessionState({
        fullRun: true,
        sessionId: usableBest.sessionId,
        scramble: usableBest.scrambleMoves,
        moves: usableBest.userMoves,
        selfPractice: false,
        keepRevision: usableBest.revision,
        maxAssist: usableBest.assistance,
        completed: usableBest.completed,
      });
      return;
    }
    if (hasFreshHandoff && usableHandoff) {
      applySessionState({
        fullRun: true,
        sessionId: usableHandoff.sessionId,
        scramble: usableHandoff.scrambleMoves,
        moves: cfopMoves(usableHandoff.scrambleMoves, usableHandoff.userMoves),
        selfPractice: false,
        keepRevision: 0,
      });
      return;
    }
    startFreshCFOPRun();
    return;
  }

  if (requestedLesson === 'pll') {
    if (usableBest && usableBest.method === method && usableBest.lessonId === PLL_LESSON_ID) {
      applySessionState({
        lesson: 'pll',
        sessionId: usableBest.sessionId,
        scramble: usableBest.scrambleMoves,
        moves: usableBest.userMoves,
        keepRevision: usableBest.revision,
        maxAssist: usableBest.assistance,
        completed: usableBest.completed,
      });
      return;
    }
    if (usableHandoff) {
      const moves = cfopMoves(usableHandoff.scrambleMoves, usableHandoff.userMoves);
      const probe = new Cube(3).applyMoves([...usableHandoff.scrambleMoves, ...moves]);
      const rec = recognizePLL(probe.state, targetCenter, frontCenter);
      if (rec.f2lSolved && rec.ollSolved && !probe.isSolved()) {
        const start = f2lCarryOverHistory(usableHandoff.scrambleMoves, moves);
        applySessionState({
          lesson: 'pll',
          sessionId: usableHandoff.sessionId,
          scramble: start.scramble,
          moves: start.moves,
          keepRevision: 0,
        });
        return;
      }
    }
    if (usableBest && !isLegacyCrossFDScramble(usableBest.scrambleMoves, usableBest.sessionId)) {
      const moves = usableBest.method === method ? usableBest.userMoves : cfopMoves(usableBest.scrambleMoves, usableBest.userMoves);
      const probe = new Cube(3).applyMoves([...usableBest.scrambleMoves, ...moves]);
      if (shouldCarryOverToPLL(probe, targetCenter, frontCenter, false)) {
        const start = f2lCarryOverHistory(usableBest.scrambleMoves, moves);
        applySessionState({
          lesson: 'pll',
          sessionId: newCoachSessionId(),
          scramble: start.scramble,
          moves: start.moves,
          keepRevision: 0,
        });
        return;
      }
    }
    const picked = generateLivePLLPracticeScramble();
    lastPLLPracticeCase = undefined;
    startFreshPLLLesson(picked.scramble, false);
    return;
  }

  if (requestedLesson === 'oll') {
    if (usableBest && usableBest.method === method && usableBest.lessonId === OLL_LESSON_ID) {
      applySessionState({
        lesson: 'oll',
        sessionId: usableBest.sessionId,
        scramble: usableBest.scrambleMoves,
        moves: usableBest.userMoves,
        keepRevision: usableBest.revision,
        maxAssist: usableBest.assistance,
        completed: usableBest.completed,
      });
      return;
    }
    if (usableHandoff) {
      const moves = cfopMoves(usableHandoff.scrambleMoves, usableHandoff.userMoves);
      const probe = new Cube(3).applyMoves([...usableHandoff.scrambleMoves, ...moves]);
      const rec = recognizeOLL(probe.state, targetCenter, frontCenter);
      if (rec.f2lSolved && !rec.ollSolved && !probe.isSolved()) {
        const start = f2lCarryOverHistory(usableHandoff.scrambleMoves, moves);
        applySessionState({
          lesson: 'oll',
          sessionId: usableHandoff.sessionId,
          scramble: start.scramble,
          moves: start.moves,
          keepRevision: 0,
        });
        return;
      }
    }
    if (usableBest && !isLegacyCrossFDScramble(usableBest.scrambleMoves, usableBest.sessionId)) {
      const moves = usableBest.method === method ? usableBest.userMoves : cfopMoves(usableBest.scrambleMoves, usableBest.userMoves);
      const probe = new Cube(3).applyMoves([...usableBest.scrambleMoves, ...moves]);
      if (shouldCarryOverToOLL(probe, targetCenter, frontCenter, false)) {
        const start = f2lCarryOverHistory(usableBest.scrambleMoves, moves);
        applySessionState({
          lesson: 'oll',
          sessionId: newCoachSessionId(),
          scramble: start.scramble,
          moves: start.moves,
          keepRevision: 0,
        });
        return;
      }
    }
    const picked = generateLiveOLLPracticeScramble();
    lastOLLPracticeCase = { caseId: picked.caseId, auf: picked.auf };
    startFreshOLLLesson(picked.scramble, false);
    return;
  }

  if (requestedLesson === 'f2l' || requestedLesson === 'f2l-four') {
    const targetLessonId = requestedLesson === 'f2l-four' ? F2L_FOUR_LESSON_ID : F2L_LESSON_ID;
    if (usableBest && usableBest.method === method && usableBest.lessonId === targetLessonId) {
      applySessionState({
        lesson: requestedLesson,
        sessionId: usableBest.sessionId,
        scramble: usableBest.scrambleMoves,
        moves: usableBest.userMoves,
        keepRevision: usableBest.revision,
        maxAssist: usableBest.assistance,
        completed: usableBest.completed,
      });
      return;
    }
    if (usableHandoff) {
      const moves = cfopMoves(usableHandoff.scrambleMoves, usableHandoff.userMoves);
      const probe = new Cube(3).applyMoves([...usableHandoff.scrambleMoves, ...moves]);
      const rec = recognizeF2L(probe.state, targetCenter);
      if (rec.crossSolved && !rec.f2lSolved && !probe.isSolved()) {
        const start = f2lCarryOverHistory(usableHandoff.scrambleMoves, moves);
        applySessionState({
          lesson: requestedLesson,
          sessionId: usableHandoff.sessionId,
          scramble: start.scramble,
          moves: start.moves,
          keepRevision: 0,
        });
        return;
      }
    }
    if (usableBest && !isLegacyCrossFDScramble(usableBest.scrambleMoves, usableBest.sessionId)) {
      const moves = usableBest.method === method ? usableBest.userMoves : cfopMoves(usableBest.scrambleMoves, usableBest.userMoves);
      const probe = new Cube(3).applyMoves([...usableBest.scrambleMoves, ...moves]);
      const rec = recognizeF2L(probe.state, targetCenter);
      if (rec.crossSolved && !rec.f2lSolved && !probe.isSolved()) {
        const start = f2lCarryOverHistory(usableBest.scrambleMoves, moves);
        applySessionState({
          lesson: requestedLesson,
          sessionId: newCoachSessionId(),
          scramble: start.scramble,
          moves: start.moves,
          keepRevision: 0,
        });
        return;
      }
    }
    if (requestedLesson === 'f2l-four') {
      startFreshF2LFourLesson(generateLiveF2LFourScramble(), false);
    } else {
      startFreshF2LLesson(generateLiveF2LPracticeScramble(), false);
    }
    return;
  }

  if (hasFreshHandoff && usableHandoff) {
    if (usableHandoff.userMoves.length > 0) pendingHandoff = usableHandoff;
    applySessionState({
      lesson: 'cross',
      sessionId: usableHandoff.sessionId,
      scramble: usableHandoff.scrambleMoves,
      moves: cfopMoves(usableHandoff.scrambleMoves, usableHandoff.userMoves),
      keepRevision: 0,
    });
    return;
  }

  const isBestNonCross = usableBest?.lessonId === F2L_LESSON_ID
    || usableBest?.lessonId === F2L_FOUR_LESSON_ID
    || usableBest?.lessonId === OLL_LESSON_ID
    || usableBest?.lessonId === PLL_LESSON_ID
    || usableBest?.lessonId === CFOP_RUN_LESSON_ID;
  if (usableBest && (!requestedLesson || (requestedLesson === 'cross' && !isBestNonCross))) {
    // Fork the old lesson. Never relabel or overwrite its saved record.
    const legacy = usableBest.method !== method;
    if (!legacy && usableBest.lessonId === CFOP_RUN_LESSON_ID) {
      applySessionState({
        fullRun: true,
        sessionId: usableBest.sessionId,
        scramble: usableBest.scrambleMoves,
        moves: usableBest.userMoves,
        selfPractice: false,
        keepRevision: usableBest.revision,
        maxAssist: usableBest.assistance,
        completed: usableBest.completed,
      });
      return;
    }
    const restoredLesson: CoachLessonKind = !legacy && usableBest.lessonId === PLL_LESSON_ID
      ? 'pll'
      : !legacy && usableBest.lessonId === OLL_LESSON_ID
        ? 'oll'
        : !legacy && usableBest.lessonId === F2L_FOUR_LESSON_ID
          ? 'f2l-four'
          : !legacy && usableBest.lessonId === F2L_LESSON_ID ? 'f2l' : 'cross';
    applySessionState({
      fullRun: false,
      lesson: restoredLesson,
      sessionId: legacy ? newCoachSessionId() : usableBest.sessionId,
      scramble: usableBest.scrambleMoves,
      moves: legacy ? cfopMoves(usableBest.scrambleMoves, usableBest.userMoves) : usableBest.userMoves,
      keepRevision: legacy ? 0 : usableBest.revision,
      maxAssist: usableBest.assistance,
      completed: usableBest.completed,
    });
    return;
  }

  startFreshLesson(generateLiveCrossScramble(), false);
}

void bootstrap();
