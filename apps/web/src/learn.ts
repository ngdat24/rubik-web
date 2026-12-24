import { CubeController } from '@rubik/controller';
import { crossSolved, Cube, invert, scrambleAt } from '@rubik/engine';
import { CubeRenderer, displayMove3x3, inverseViewMove, viewMove, viewRotation, WESTERN_COLORS } from '@rubik/renderer';
import type { CameraPose } from '@rubik/renderer';
import { CoachClient } from './coach/client.js';
import {
  explainStep, formatKeyHint, LEARNING_TRACKS, pieceName, readCoachLang, saveCoachLang, UI_COPY,
} from './coach/copy.js';
import type { CoachLang } from './coach/copy.js';
import {
  clearHandoffIfCommitted, clearTabProgress, readActiveSessionId, readHandoff, readTabBackup, saveActiveSessionId, saveTabBackup,
} from './coach/handoff.js';
import type { CoachHandoff } from './coach/handoff.js';
import { landingStickers, mountPieceArrow } from './coach/piece-arrow.js';
import type { CoachReply, Method, ProgressRecord, VerifiedStep } from './coach/protocol.js';
import './theme-tokens.css';
import { mountNavigation } from './navigation.js';
import { attachDrag } from './drag.js';
import { newId } from './id.js';
import { attachKeyboard } from './keyboard.js';
import './learn.css';

const DEMO_LOCK = 'COACH_DEMO_PLAYING';
const PROFILE_ID = 'local';
const LESSON_ID = 'cross-white';

const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;

const renderer = new CubeRenderer(el('viewport'), { theme: WESTERN_COLORS, optimize: true, fillLightIntensity: 1.2 });
const pieceArrow = mountPieceArrow(renderer);
const controller = new CubeController(renderer);
const client = new CoachClient();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const initialPose = renderer.getCameraPose();

let lang: CoachLang = readCoachLang();
let sessionId = newId();
let revision = 0;
let requestSeq = 0;
let method: Method = 'beginner';
const targetCenter = 0; // White
const frontCenter = 2; // Green
let scrambleMoves: string[] = ['F', 'D'];
let userMoves: string[] = [];
let assistance: 0 | 1 | 2 | 3 = 0;
let maxAssistanceUsed: 0 | 1 | 2 | 3 = 0;
let completed: string[] = [];
let selfPractice = false;
let pendingHandoff: CoachHandoff | undefined;
let pendingMethodSwitch: Method | undefined;

let currentStep: VerifiedStep | undefined;
let stepBaseCube: Cube | undefined;
let pickedGoal: string | undefined;
let stepRing: VerifiedStep[] = [];
let ringIndex = 0;
let altLoadedForRev = -1;
let noAltNotice = false;
let lastStatus: CoachReply['status'] | 'idle' | 'loading' | 'offline' = 'idle';
let whyOpen = false;
let storageMode: 'indexeddb' | 'tab' | 'memory' = 'indexeddb';
let customFooterNote = '';

let peekReturnPose: CameraPose | undefined;
let demo: { camera: CameraPose; state: Uint8Array; timeout?: number } | undefined;
let saveTimer: number | undefined;
let saveGen = 0;
let progressCleared = false;
let disposed = false;

let previousView = renderer.getViewFaces();
let pendingView = previousView;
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
  previousView = pendingView = renderer.getViewFaces();
  clearTimeout(hideTurn);
  el('view-turn').textContent = '';
}

function buildRecord(): ProgressRecord {
  return {
    version: 1,
    sessionId,
    revision,
    profileId: PROFILE_ID,
    lessonId: LESSON_ID,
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
  if (disposed || demo || progressCleared) return;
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
  if (level > maxAssistanceUsed) {
    maxAssistanceUsed = level;
    revision += 1;
    progressCleared = false;
    persistProgress(true);
  }
}

function renderStorageNotice(): void {
  const c = copy();
  const node = el('coach-storage-notice');
  if (customFooterNote) {
    node.textContent = customFooterNote;
    return;
  }
  node.textContent = storageMode === 'memory'
    ? c.storageMemoryOnly
    : storageMode === 'tab'
      ? c.storageTabOnly
      : c.storageSavedLocal;
}

function renderHubTracks(): void {
  const c = copy();
  const host = el('hub-tracks');
  host.innerHTML = '';
  for (const track of LEARNING_TRACKS) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'hub-item';
    item.disabled = !track.active;
    item.dataset.active = String(track.active && track.method === method);
    item.innerHTML = `<span><span class="hub-item-title">${track.title[lang]}</span><span class="hub-item-sub">${track.subtitle[lang]}</span></span><span class="hub-tag ${track.active ? 'hub-tag-open' : ''}">${track.active ? c.activeTag : c.soonTag}</span>`;
    if (track.active) {
      item.onclick = () => {
        requestMethodSwitch(track.method);
        (el('learning-hub') as HTMLDetailsElement).open = false;
      };
    }
    host.append(item);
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
    mountSharedHeader();
    renderStaticText();
    renderState();
  };
  const profile = header.querySelector('#nav-profile-panel');
  if (profile) profile.before(langBtn);
  else header.append(langBtn);
  for (const link of header.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const target = new URL(link.href, location.href);
    if (target.origin === location.origin && !target.hash) {
      if (lang === 'en') target.searchParams.set('lang', 'en');
      else target.searchParams.delete('lang');
      link.href = target.href;
    }
  }
}

function renderStaticText(): void {
  const c = copy();
  document.documentElement.lang = lang;
  document.title = c.pageTitle;
  el('milestone-badge').textContent = c.milestoneBadge;
  el('local-badge').textContent = c.localBadge;
  const langBtn = document.getElementById('coach-lang');
  if (langBtn) {
    langBtn.textContent = c.langSwitch;
    langBtn.setAttribute('aria-label', c.langSwitchAria);
    langBtn.title = c.langSwitchAria;
  }
  el('legend-piece').textContent = c.legendTargetPiece;
  el('legend-slot').textContent = c.legendTargetSlot;
  el('orbit-desktop').textContent = c.orbitDesktop;
  el('orbit-mobile').textContent = c.orbitMobile;
  el('hub-summary').textContent = c.hubSummary;
  el('scope-notice').textContent = c.scopeNotice;
  el('lesson-eyebrow').textContent = `${method.toUpperCase()}  /  3 × 3`;
  el('lesson-heading').textContent = lang === 'vi' ? 'Cross trắng' : 'White Cross';
  el('method-group').setAttribute('aria-label', c.methodLabel);
  button('method-beginner').textContent = c.methodBeginner;
  button('method-cfop').textContent = c.methodCfop;
  el('method-switch-text').textContent = c.switchMethodPrompt;
  button('method-keep').textContent = c.switchKeepState;
  button('method-reset').textContent = c.switchResetScramble;
  el('handoff-text').textContent = c.startSourcePrompt;
  button('start-from-scramble').textContent = c.startFromScramble;
  button('start-from-current').textContent = c.startFromCurrent;
  el('scramble-label').textContent = c.scrambleLabel;
  button('preset-rd').textContent = c.presetRd;
  button('preset-fd').textContent = c.presetFd;
  button('new-scramble').textContent = c.newScramble;
  el('self-practice-banner').textContent = c.selfPracticeBanner;
  el('assist-label').textContent = c.assistTitle;
  button('level-0').textContent = c.level0;
  button('level-1').textContent = c.level1;
  button('level-2').textContent = c.level2;
  button('coach-why').textContent = c.whyBtn;
  button('coach-alt').textContent = c.altBtn;
  button('undo').textContent = c.undoBtn;
  button('restart').textContent = c.restartBtn;
  button('coach-retry').textContent = c.retryBtn;
  button('coach-blind-next').textContent = c.tryNewBlindBtn;
  button('coach-clear-progress').textContent = c.clearProgressBtn;
  el('why-heading').textContent = c.whyHeading;
  renderHubTracks();
  renderStorageNotice();
}

function updateKeyHint(): void {
  if (demo || renderer.isAnimating) return;
  const faces = renderer.getViewFaces();
  if (faces.U === pendingView.U && faces.F === pendingView.F) {
    const rotation = viewRotation(previousView, faces);
    if (rotation) {
      previousView = faces;
      el('view-turn').textContent = `${copy().viewTurnPrefix} · ${rotation}`;
      clearTimeout(hideTurn);
      hideTurn = window.setTimeout(() => { el('view-turn').textContent = ''; }, 3000);
    }
  }
  pendingView = faces;
  const cube = controller.cube;
  const finished = cube.isSolved() || crossSolved(cube.state, whiteFaceIndex(cube));
  if (finished) {
    el('key-hint').textContent = copy().keyHintDone;
    return;
  }
  if (assistance >= 2 && currentStep?.moves[0]) {
    const viewKey = inverseViewMove(currentStep.moves[0], faces);
    const label = formatKeyHint(viewKey, lang);
    if (el('key-hint').textContent !== label) el('key-hint').textContent = label;
  } else {
    el('key-hint').textContent = copy().keyHintWaiting;
  }
}

function renderExplanation(): void {
  const c = copy();
  const whyBox = el('why-box');
  button('coach-why').setAttribute('aria-expanded', String(whyOpen));
  button('coach-alt').textContent = stepRing.length > 1
    ? c.altBtnCount(ringIndex + 1, stepRing.length)
    : c.altBtn;

  if (whyOpen && currentStep) {
    whyBox.hidden = false;
    const list = el('why-list');
    list.innerHTML = '';
    for (const line of explainStep(currentStep, lang)) {
      const li = document.createElement('li');
      li.textContent = line;
      list.append(li);
    }
  } else {
    whyBox.hidden = true;
  }
}

function applyVisualOverlays(): void {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  const cube = controller.cube;
  const finished = cube.isSolved() || crossSolved(cube.state, whiteFaceIndex(cube));
  if (finished || assistance === 0 || !currentStep) {
    pieceArrow.clear();
    renderer.clearCoachOverlays();
    return;
  }
  const focus = currentStep.focus[0];
  const m0 = currentStep.moves[0];
  if (focus) {
    if (assistance >= 2 && m0) {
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

function renderState(): void {
  if (disposed) return;
  const c = copy();
  const busy = !controller.inputEnabled || renderer.isAnimating;
  const cube = controller.cube;
  const solved = cube.isSolved();
  const crossDone = crossSolved(cube.state, whiteFaceIndex(cube));
  const finished = solved || crossDone;

  el('scramble-display').textContent = scrambleMoves.join(' ') || '—';
  el('self-practice-banner').hidden = !selfPractice || finished;
  el('handoff-bar').hidden = !pendingHandoff;
  el('method-switch-bar').hidden = !pendingMethodSwitch;

  button('method-beginner').setAttribute('aria-pressed', String(method === 'beginner'));
  button('method-cfop').setAttribute('aria-pressed', String(method === 'cfop'));
  button('level-0').setAttribute('aria-pressed', String(assistance === 0 && !demo));
  button('level-1').setAttribute('aria-pressed', String(assistance === 1 && !demo));
  button('level-2').setAttribute('aria-pressed', String(assistance === 2 && !demo));
  const demoBtn = button('coach-demo');
  demoBtn.setAttribute('aria-pressed', String(Boolean(demo)));
  demoBtn.dataset.running = String(Boolean(demo));
  demoBtn.textContent = demo ? c.stopDemo : c.level3;

  for (const id of ['method-beginner', 'method-cfop', 'preset-rd', 'preset-fd', 'new-scramble',
    'level-0', 'level-1', 'level-2', 'coach-why', 'coach-alt', 'undo', 'restart', 'peek', 'coach-blind-next']) {
    button(id).disabled = busy || Boolean(demo);
  }
  demoBtn.disabled = !demo && (busy || finished);

  if (finished) {
    button('level-1').disabled = true;
    button('level-2').disabled = true;
    button('coach-why').disabled = true;
    button('coach-alt').disabled = true;
  }

  button('undo').hidden = userMoves.length === 0 || Boolean(demo);
  const canPeek = !finished && assistance >= 1 && Boolean(currentStep?.focus[0]?.from[0] !== undefined);
  button('peek').hidden = !canPeek && !peekReturnPose;
  el('peek-label').textContent = peekReturnPose ? c.peekBack : c.peekOpen;

  // Step readout
  const lastMove = userMoves.at(-1);
  if (!finished && assistance >= 2 && currentStep?.moves[0]) {
    el('step-label').textContent = c.stepSuggested;
    el('move').textContent = displayMove3x3(currentStep.moves[0]);
    const cluster = el('step-cluster');
    if (currentStep.moves.length > 1) {
      cluster.hidden = false;
      cluster.textContent = `${c.stepCluster}: ${currentStep.moves.map(displayMove3x3).join(' ')}`;
    } else {
      cluster.hidden = true;
    }
  } else {
    el('step-label').textContent = lastMove ? c.stepLastMove : c.stepSuggested;
    el('move').textContent = lastMove ? displayMove3x3(lastMove) : '—';
    el('step-cluster').hidden = true;
  }

  // Status box
  const statusBox = el('coach-status');
  const retryWrap = el('retry-wrap');
  retryWrap.hidden = true;
  delete statusBox.dataset.tone;

  if (solved) {
    statusBox.textContent = c.statusSolved;
    statusBox.dataset.tone = 'success';
  } else if (crossDone) {
    statusBox.textContent = c.statusGoalReached;
    statusBox.dataset.tone = 'success';
  } else if (lastStatus === 'loading') {
    statusBox.textContent = c.statusAnalyzing;
  } else if (lastStatus === 'timeout') {
    statusBox.textContent = c.statusTimeout;
    statusBox.dataset.tone = 'warn';
    retryWrap.hidden = false;
  } else if (lastStatus === 'offline') {
    statusBox.textContent = c.statusOfflineWorker;
    statusBox.dataset.tone = 'warn';
    retryWrap.hidden = false;
  } else if (lastStatus === 'invalid') {
    statusBox.textContent = c.statusInvalid;
    statusBox.dataset.tone = 'warn';
  } else if (lastStatus === 'unsupported') {
    statusBox.textContent = c.statusUnsupported;
    statusBox.dataset.tone = 'warn';
  } else if (assistance === 0 || !currentStep) {
    statusBox.textContent = c.statusReadyLevel0;
  } else if (noAltNotice) {
    statusBox.textContent = c.altNone;
  } else if (assistance === 1) {
    const focus = currentStep.focus[0];
    const edge = focus ? pieceName(focus.colors, lang) : '';
    statusBox.textContent = c.statusReadyLevel1(edge);
  } else {
    const focus = currentStep.focus[0];
    const edge = focus ? pieceName(focus.colors, lang) : '';
    statusBox.textContent = c.statusReadyLevel2(edge, currentStep.moves.map(displayMove3x3).join(' '));
  }

  // Completion card with "Thử tự làm scramble mới (ẩn gợi ý)"
  const compCard = el('completion-card');
  if (finished) {
    compCard.hidden = false;
    el('completion-badge').textContent = maxAssistanceUsed === 0 ? c.statusIndependentTag : c.statusAssistedTag;
    whyOpen = false;
  } else {
    compCard.hidden = true;
  }

  renderExplanation();
  applyVisualOverlays();
  updateKeyHint();
}

async function requestAnalysis(intent: 'hint' | 'why' | 'alternative', preferredGoal?: string): Promise<VerifiedStep | undefined> {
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
        } else {
          ringIndex = 0;
          currentStep = reply.step;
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
  if (!cube.isSolved() && !crossSolved(cube.state, whiteFaceIndex(cube))) return;
  const tag = maxAssistanceUsed === 0 ? `cross:independent:${revision}` : `cross:assisted:${revision}`;
  if (!completed.includes(tag)) completed.push(tag);
  persistProgress(true);
}

function applySessionState(next: {
  sessionId?: string;
  scramble: string[];
  moves: string[];
  method: Method;
  resetCamera?: boolean;
  selfPractice?: boolean;
  keepRevision?: number;
  maxAssist?: 0 | 1 | 2 | 3;
  completed?: string[];
}): boolean {
  stopDemo();
  client.cancel();
  if (!controller.loadHistory({ version: 1, scrambleMoves: next.scramble, userMoves: next.moves })) {
    lastStatus = 'invalid';
    renderState();
    return false;
  }
  if (next.sessionId) sessionId = next.sessionId;
  scrambleMoves = next.scramble.slice();
  userMoves = next.moves.slice();
  method = next.method;
  selfPractice = Boolean(next.selfPractice);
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
  noAltNotice = false;
  lastStatus = 'idle';
  whyOpen = false;
  pendingMethodSwitch = undefined;
  peekReturnPose = undefined;
  customFooterNote = '';
  progressCleared = false;

  if (next.resetCamera !== false) {
    renderer.setCameraPose(initialPose);
    resetViewHint();
  }
  renderStaticText();
  renderState();
  persistProgress(true);
  return true;
}

function generateUnsolvedCrossScramble(): string[] {
  for (let i = 0; i < 32; i++) {
    const moves = scrambleAt(newId(), 3, i);
    const cube = new Cube(3).applyMoves(moves);
    if (method === 'cfop') cube.applyMove('z2');
    if (!crossSolved(cube.state, whiteFaceIndex(cube))) return moves;
  }
  return ['R', 'U', 'F', 'D', "L'"];
}

function startFreshLesson(moves: string[], solo = false): void {
  pendingHandoff = undefined;
  const initialUserMoves = method === 'cfop' ? ['z2'] : [];
  applySessionState({
    sessionId: newId(),
    scramble: moves,
    moves: initialUserMoves,
    method,
    selfPractice: solo,
    keepRevision: 0,
    maxAssist: 0,
    completed: [],
  });
}

function requestMethodSwitch(nextMethod: Method): void {
  if (nextMethod === method) return;
  const hasProgress = userMoves.filter(m => m !== 'z2').length > 0;
  if (hasProgress) {
    pendingMethodSwitch = nextMethod;
    renderState();
    return;
  }
  method = nextMethod;
  const initialUser = method === 'cfop' ? ['z2'] : [];
  applySessionState({
    scramble: scrambleMoves,
    moves: initialUser,
    method,
    selfPractice,
    maxAssist: maxAssistanceUsed,
    completed,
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
  const step = currentStep ?? await requestAnalysis('hint');
  if (!step || disposed || renderer.isAnimating || !controller.inputEnabled) return;

  const copyCube = controller.cube;
  demo = { camera: renderer.getCameraPose(), state: copyCube.state.slice() };
  controller.lockInput(DEMO_LOCK);
  try {
    pieceArrow.clear();
    renderer.clearCoachOverlays();
    renderer.enableOrbit(false);
    renderer.setSpeed(550);
    const snapshots = step.moves.map(move => {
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
  assistance = level;
  if (level === 0) {
    whyOpen = false;
    noAltNotice = false;
    renderState();
    return;
  }
  bumpAssistance(level);
  noAltNotice = false;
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
  const nowCube = controller.cube;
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
  stepBaseCube = undefined;
  stepRing = [];
  ringIndex = 0;
  altLoadedForRev = -1;
  noAltNotice = false;
  pendingHandoff = undefined;
  pendingMethodSwitch = undefined;
  customFooterNote = '';
  progressCleared = false;

  const finished = nowCube.isSolved() || crossSolved(nowCube.state, whiteFaceIndex(nowCube));
  if (finished) {
    pickedGoal = undefined;
    recordCompletionIfFinished();
    renderState();
    return;
  }
  persistProgress();
  if (assistance >= 1) {
    void requestAnalysis(whyOpen ? 'why' : 'hint', followedGoal);
  } else {
    lastStatus = 'idle';
    renderState();
  }
});

button('method-beginner').onclick = () => requestMethodSwitch('beginner');
button('method-cfop').onclick = () => requestMethodSwitch('cfop');

button('method-keep').onclick = () => {
  if (!pendingMethodSwitch) return;
  const nextMethod = pendingMethodSwitch;
  pendingMethodSwitch = undefined;
  method = nextMethod;
  revision += 1;
  progressCleared = false;
  currentStep = undefined;
  stepRing = [];
  ringIndex = 0;
  altLoadedForRev = -1;
  noAltNotice = false;
  renderStaticText();
  renderState();
  persistProgress(true);
  if (assistance >= 1) void requestAnalysis('hint');
};

button('method-reset').onclick = () => {
  if (!pendingMethodSwitch) return;
  const nextMethod = pendingMethodSwitch;
  pendingMethodSwitch = undefined;
  method = nextMethod;
  const initialUser = method === 'cfop' ? ['z2'] : [];
  applySessionState({ scramble: scrambleMoves, moves: initialUser, method, selfPractice: false });
};

button('start-from-scramble').onclick = () => {
  if (!pendingHandoff) return;
  const h = pendingHandoff;
  pendingHandoff = undefined;
  applySessionState({
    sessionId: h.sessionId,
    scramble: h.scrambleMoves,
    moves: method === 'cfop' ? ['z2'] : [],
    method,
    selfPractice: false,
  });
};

button('start-from-current').onclick = () => {
  pendingHandoff = undefined;
  renderState();
};

button('preset-rd').onclick = () => startFreshLesson(['R', 'D'], false);
button('preset-fd').onclick = () => startFreshLesson(['F', 'D'], false);
button('new-scramble').onclick = () => startFreshLesson(generateUnsolvedCrossScramble(), false);
button('coach-blind-next').onclick = () => startFreshLesson(generateUnsolvedCrossScramble(), true);

button('level-0').onclick = () => { void setAssistanceLevel(0); };
button('level-1').onclick = () => { void setAssistanceLevel(1); };
button('level-2').onclick = () => { void setAssistanceLevel(2); };
button('coach-demo').onclick = () => { void startDemo(); };

button('coach-why').onclick = async () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  whyOpen = !whyOpen;
  if (whyOpen) {
    if (assistance < 1) assistance = 1;
    bumpAssistance(1);
    if (!currentStep) await requestAnalysis('why');
    else renderState();
  } else {
    renderState();
  }
};

button('coach-alt').onclick = async () => {
  if (demo || renderer.isAnimating || !controller.inputEnabled) return;
  if (assistance < 1) assistance = 1;
  bumpAssistance(1);
  // If ring is already loaded for this revision, cycle immediately like a circular queue.
  if (altLoadedForRev === revision && stepRing.length > 1) {
    ringIndex = (ringIndex + 1) % stepRing.length;
    currentStep = stepRing[ringIndex];
    pickedGoal = currentStep?.goal;
    noAltNotice = false;
    peekReturnPose = undefined;
    renderState();
    return;
  }
  peekReturnPose = undefined;
  await requestAnalysis('alternative');
};

button('coach-retry').onclick = () => {
  void requestAnalysis(whyOpen ? 'why' : 'hint');
};

button('peek').onclick = () => {
  if (peekReturnPose) {
    renderer.setCameraPose(peekReturnPose);
    peekReturnPose = undefined;
  } else if (currentStep?.focus[0]?.from[0] !== undefined) {
    peekReturnPose = renderer.peekSticker(currentStep.focus[0].from[0]);
  }
  resetViewHint();
  renderState();
};

button('undo').onclick = () => {
  const last = userMoves.at(-1);
  if (!last || !controller.inputEnabled || renderer.isAnimating || demo) return;
  const inv = invert([last])[0]!;
  // Pop last move before applying its inverse, then remove the inverse pushed by onMoveApplied.
  if (controller.applyMove(inv, performance.now())) {
    userMoves.splice(-2);
    persistProgress();
  }
};

button('restart').onclick = () => {
  applySessionState({
    scramble: scrambleMoves,
    moves: method === 'cfop' ? ['z2'] : [],
    method,
    selfPractice,
  });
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

const detachKeyboard = attachKeyboard(controller, () => {}, undefined, move => viewMove(move, renderer.getViewFaces()));
const detachDrag = attachDrag(renderer, controller, renderState, undefined, {
  begin: () => { pieceArrow.clear(); renderState(); },
  update: () => {},
  end: () => queueMicrotask(renderState),
  resume: () => {},
});

const keyPoll = window.setInterval(updateKeyHint, 150);

window.addEventListener('pagehide', event => {
  stopDemo();
  if (!progressCleared) {
    const record = buildRecord();
    saveActiveSessionId(record.sessionId);
    saveTabBackup(record);
    persistProgress(true);
  }
  if (!event.persisted) {
    disposed = true;
    clearInterval(keyPoll);
    clearTimeout(hideTurn);
    clearTimeout(saveTimer);
    reduced.removeEventListener('change', syncMotion);
    detachKeyboard();
    detachDrag();
    unmountHeader?.();
    unmountHeader = undefined;
    pieceArrow.dispose();
    client.dispose();
    controller.dispose();
  }
});

// Bootstrapping: Handoff from Home → IndexedDB / Tab Backup → Default starter
async function bootstrap(): Promise<void> {
  mountSharedHeader();
  renderStaticText();
  const handoff = readHandoff();
  const tabBackup = readTabBackup();
  const activeId = handoff?.sessionId ?? readActiveSessionId() ?? tabBackup?.sessionId;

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

  if (handoff) {
    if (best && best.sessionId === handoff.sessionId && best.revision > 0) {
      applySessionState({
        sessionId: best.sessionId,
        scramble: best.scrambleMoves,
        moves: best.userMoves,
        method: best.method,
        keepRevision: best.revision,
        maxAssist: best.assistance,
        completed: best.completed,
      });
      return;
    }
    if (handoff.userMoves.length > 0) pendingHandoff = handoff;
    applySessionState({
      sessionId: handoff.sessionId,
      scramble: handoff.scrambleMoves,
      moves: handoff.userMoves,
      method: 'beginner',
      keepRevision: 0,
      maxAssist: 0,
      completed: [],
    });
    return;
  }

  if (best) {
    applySessionState({
      sessionId: best.sessionId,
      scramble: best.scrambleMoves,
      moves: best.userMoves,
      method: best.method,
      keepRevision: best.revision,
      maxAssist: best.assistance,
      completed: best.completed,
    });
    return;
  }

  // Default 1-minute sample (F D -> F')
  startFreshLesson(['F', 'D'], false);
}

void bootstrap();
