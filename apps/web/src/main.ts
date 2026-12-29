import {t, language} from './i18n.js';
import { newId } from './id.js';
import { newCoachSessionId, writeHandoff } from './coach/handoff.js';
import { Cube, ENGINE_VERSION } from '@rubik/engine';
import { CubeRenderer, viewMove } from '@rubik/renderer';
import { CubeController } from '@rubik/controller';
import './style.css';
import { attachDrag } from './drag.js';

import { attachKeyboard } from './keyboard.js';
import { mountMobileXyzControls } from './mobile-xyz-controls.js';
import { attachTimer } from './timer-controls.js';
import { mountKeySettings } from './key-settings.js';
import {mountAccount} from './account.js';
import {mountCommunityChat} from './community-chat.js';
import {mountChampionFrame} from './champion-frame.js';
import {mountChampionMotion} from './champion-motion.js';
import {mountWallet} from './wallet.js';
import {mountDailyQuests} from './daily-quests.js';
import {mountShop} from './shop.js';
import {mountOnboardingTour} from './onboarding-tour.js';
import {bindSkinEffects,readSkinLowFx,skinFxKey,skinLayout,skinPalette,skinSurface} from './skin-effects.js';
import type {Appearance} from './skin-effects.js';
import {createViewFacesReader} from './view-faces-cache.js';
import type {ViewFacesReader} from './view-faces-cache.js';

let detachDrag: (()=>void) | undefined;
let timerUI: ReturnType<typeof attachTimer> | undefined;

const keySettings = mountKeySettings();
const workspaceTools=document.querySelector<HTMLDetailsElement>('#workspace-tools')!;
const viewKeyToggle=document.querySelector<HTMLInputElement>('#view-keys')!;
const shadingStorageKey='rubik.home.disable-shading';
const readShadingDisabled=():boolean=>{
  try {
    const stored=localStorage.getItem(shadingStorageKey);
    if(stored!==null)return stored==='1';
  } catch {/* Keep default when storage is blocked. */}
  return true;
};
const shadingToggle=document.querySelector<HTMLInputElement>('#cube-flat-shading')!;
shadingToggle.checked=readShadingDisabled();
const viewLabel=document.querySelector('#view-key-map')!;
let viewLabelTimer=0;
let viewFaces:ViewFacesReader|undefined;
const readViewFaces=()=>viewFaces?.read()??renderer!.getViewFaces();
const stopViewLabelTimer=():void=>{if(viewLabelTimer){clearInterval(viewLabelTimer);viewLabelTimer=0;}};
const updateViewLabel=()=>{
  if(!workspaceTools.open||document.hidden)return;
  const value=renderer&&!viewKeyToggle.checked
    ? Object.entries(readViewFaces()).map(([key,face])=>`${key} → ${face}`).join(' · ')
    : t('Phím theo hệ trục khối');
  if(viewLabel.textContent!==value)viewLabel.textContent=value;
};
const syncViewLabelTimer=()=>{
  updateViewLabel();
  if(!pageDisposed&&workspaceTools.open&&!viewKeyToggle.checked&&!document.hidden){
    if(!viewLabelTimer)viewLabelTimer=window.setInterval(updateViewLabel,150);
  }else stopViewLabelTimer();
};
workspaceTools.addEventListener('toggle',syncViewLabelTimer);
viewKeyToggle.addEventListener('change',syncViewLabelTimer);
document.addEventListener('visibilitychange',syncViewLabelTimer);

let detachKeyboard: (() => void) | undefined;
let detachMobileXyz: (() => void) | undefined;

const container = document.querySelector<HTMLElement>('#viewport')!;
const loading = document.querySelector<HTMLElement>('#loading')!;
let controller: CubeController | undefined;
let renderer: CubeRenderer | undefined;
const accountReady=mountAccount().catch(()=>{document.querySelector('#cloud-message')!.textContent=t("Chưa tạo được hồ sơ tự động; kiểm tra mạng hoặc bật Anonymous Sign-Ins trong Supabase. Kết quả vẫn lưu trên thiết bị.");return undefined;});
const disposeCommunityChat=mountCommunityChat(accountReady);
type ChampionStyle={options:import('@rubik/renderer').RendererOptions;name:string;sound:string;size:2|3};
const championStyles=new Map<number,ChampionStyle>();
let champion:ChampionStyle|undefined;
let championSize:2|3=3;
let championFrame:ReturnType<typeof import('./champion-frame.js').mountChampionFrame>|undefined;
let championMotion:ReturnType<typeof import('./champion-motion.js').mountChampionMotion>|undefined;
let appearanceKey='';
const championRevisions=new Map<number,number>();
document.querySelector('#engine-version')!.textContent = `Engine ${ENGINE_VERSION}`;
let equippedAppearance:Appearance|undefined;
let equippedEffects:ReturnType<typeof bindSkinEffects>|undefined;
let livePrometheus:ReturnType<typeof import('./prometheus-live.js').mountPrometheus>|undefined;
let prometheusPending=false, pageDisposed=false;
const lowFx=document.querySelector<HTMLInputElement>('#skin-low-fx')!;
lowFx.checked=readSkinLowFx();
const sizeSelect = document.querySelector<HTMLSelectElement>('#cube-size')!;

const description = document.querySelector<HTMLElement>('#cube-description')!;
const resetButton = document.querySelector<HTMLButtonElement>('#reset')!;
const coachButton = document.querySelector<HTMLButtonElement>('#coach-open');
let currentScrambleMoves: string[] = [];
let practiceMoves: string[] = [];
const syncCoachButton = (): void => {
  if (!coachButton) return;
  const blocked = !controller || controller.size !== 3 || Boolean(timerUI?.isRunning());
  coachButton.disabled = blocked;
  coachButton.hidden = controller ? controller.size !== 3 : false;
};
const scrambleText = document.querySelector<HTMLElement>('#scramble-text')!;
const moveControls = document.querySelector<HTMLFieldSetElement>('#move-controls')!;
const speed = document.querySelector<HTMLInputElement>('#speed')!;
const speedValue = document.querySelector<HTMLOutputElement>('#speed-value')!;
const instant = document.querySelector<HTMLInputElement>('#instant')!;
const contextMessage = document.querySelector<HTMLElement>('#context-message')!;
const disableControls = (): void => {
  sizeSelect.disabled = resetButton.disabled = true;
  moveControls.disabled = true;
};
const diagnosticsEnabled = new URLSearchParams(location.search).has('diagnostics');
try {
  renderer = new CubeRenderer(container, {optimize: !diagnosticsEnabled, measurePerformance: diagnosticsEnabled,
    instancing: !(diagnosticsEnabled && new URLSearchParams(location.search).has('mesh')),
    disableShading: shadingToggle.checked});
  if (diagnosticsEnabled) Object.defineProperty(window, 'rubikDiagnostics', {value: (picking=false) => ({...renderer?.getDiagnostics(),...(picking?{pickTargets:renderer?.getPickTargets()}:{})}), configurable: true});
  renderer.setSpeed(Number(speed.value));
  controller = new CubeController(renderer,3);
  viewFaces = createViewFacesReader(renderer, () => container, () => controller?.size ?? 3);
  syncViewLabelTimer();
  controller.onMoveApplied(({move}) => {
    if (controller?.size === 3) practiceMoves.push(move);
  });
  syncCoachButton();
  detachDrag = attachDrag(renderer,controller,() => {},(move,stamp,x,y)=>championMotion?championMotion.commit(move,stamp,x,y):controller!.applyMove(move,stamp),{
    begin:move=>livePrometheus?.beginDrag(move),update:angle=>livePrometheus?.updateDrag(angle),
    end:()=>livePrometheus?.endDrag(),resume:angle=>livePrometheus?.resumeDrag(angle),
  });
  detachKeyboard = attachKeyboard(controller, () => {}, keySettings.getKeymap,
    move=>!viewKeyToggle.checked?viewMove(move,readViewFaces()):move);
  detachMobileXyz = mountMobileXyzControls(container, () => controller,
    move=>!viewKeyToggle.checked?viewMove(move,readViewFaces()):move);
  renderer.onContextChange = available => {
    if(available) controller!.unlockInput('context'); else controller!.lockInput('context');
    contextMessage.hidden = available;
    contextMessage.textContent = available ? '' : t("Kết nối đồ họa tạm mất. Đang chờ trình duyệt khôi phục; bạn có thể tải lại trang nếu cần.");
    moveControls.disabled = !available;
  };
  renderer.onMoveAnimated = () => equippedEffects?.play();
  renderer.onIdle = () => {
    description.textContent = `Rubik ${sizeSelect.value}×${sizeSelect.value} · ${controller!.isSolved() ? t("Đã giải") : t("Đang luyện tập")}`;
  };
  moveControls.disabled = false;
  loading.remove();
} catch (error) {
  loading.textContent = t("Không khởi tạo được WebGL. Hãy thử bật tăng tốc đồ họa hoặc dùng trình duyệt khác.");
  disableControls();
  console.error(error);
}
const updateAppearance=()=>{
  if (!renderer||timerUI?.isRunning()) return;
  equippedEffects?.dispose();
  equippedEffects=undefined;
  const detailed=controller?.size===3;
  champion=championStyles.get(controller!.size);
  const usePrometheus=!champion&&detailed&&container.dataset.prometheusEquipped==='true';
  container.classList.toggle('prometheus-gameplay',usePrometheus);
  if(!usePrometheus&&livePrometheus){livePrometheus.dispose();livePrometheus=undefined;}
  if(usePrometheus&&!livePrometheus&&!prometheusPending){
    prometheusPending=true;
    void import('./prometheus-live.js').then(module=>{
      if(pageDisposed||!renderer||controller?.size!==3||champion||container.dataset.prometheusEquipped!=='true')return;
      livePrometheus=module.mountPrometheus(container,renderer,controller,()=>lowFx.checked);
      renderer.setSurface();
      equippedEffects?.dispose();equippedEffects=undefined;
    }).catch(console.error).finally(()=>{prometheusPending=false;});
  }
  const key=champion?`${champion.size}:${champion.name}`:`normal:${detailed?'detailed':'plain'}:${JSON.stringify(skinLayout(detailed?equippedAppearance:undefined))}`;
  if(appearanceKey!==key){
    appearanceKey=key;
    championMotion?.dispose();championFrame?.dispose();championMotion=undefined;championFrame=undefined;
    renderer.setAppearance(champion?.options??{...skinLayout(detailed?equippedAppearance:undefined),optimize:!diagnosticsEnabled},controller!.cube.state);
    viewFaces?.invalidate();
    if(champion){
      championSize=champion.size;
      championFrame=mountChampionFrame(container,champion.name,champion.size);
      championMotion=mountChampionMotion(container,renderer,controller!,champion.sound,()=>!lowFx.checked,champion.size);
    }
  }
  if(champion||livePrometheus)return;
  renderer.setTheme(skinPalette(equippedAppearance));
  const surface=detailed?skinSurface(equippedAppearance):undefined;
  if (surface && lowFx.checked) delete surface.pulse;
  renderer.setSurface(surface);
  if (detailed&&equippedAppearance&&!lowFx.checked&&!livePrometheus) equippedEffects=bindSkinEffects(renderer,equippedAppearance);
};
const onShadingToggle=()=>{
  try {localStorage.setItem(shadingStorageKey,shadingToggle.checked?'1':'0');} catch {/* Preference remains applied for this page. */}
  renderer?.setShadingDisabled(shadingToggle.checked);
};
shadingToggle.addEventListener('change',onShadingToggle);
const onLowFx=()=>{
  try {localStorage.setItem(skinFxKey,lowFx.checked?'1':'0');} catch {/* Preference remains applied for this page. */}
  livePrometheus?.setQuality();
  updateAppearance();
};
lowFx.addEventListener('change',onLowFx);
const onSizeChange = (): void => {
  try {
    const size = Number(sizeSelect.value);
    controller?.setSize(size);
    currentScrambleMoves = [];
    practiceMoves = [];
    syncCoachButton();
    updateAppearance();
    description.textContent = `Rubik ${size}×${size}${t(" · Đã giải")}`;
    scrambleText.textContent = '';
  } catch (error) {
    description.textContent = t("Không dựng được khối. Hãy tải lại trang để thử lại.");
    disableControls();
    console.error(error);
  }
};
sizeSelect.addEventListener('change', onSizeChange);
const onReset = (): void => {
  controller?.reset();
  currentScrambleMoves = [];
  practiceMoves = [];
  syncCoachButton();
  description.textContent = `Rubik ${sizeSelect.value}×${sizeSelect.value}${t(" · Đã giải")}`;
  scrambleText.textContent = '';
};
const onOpenCoach = (): void => {
  if (!controller || controller.size !== 3 || timerUI?.isRunning()) return;
  if (currentScrambleMoves.length > 0 || (practiceMoves.length > 0 && !controller.cube.isSolved())) {
    let movesToPass = practiceMoves.slice();
    try {
      const replayed = new Cube(3).applyMoves([...currentScrambleMoves, ...movesToPass]);
      if (!replayed.equals(controller.cube)) movesToPass = [];
    } catch {
      movesToPass = [];
    }
    const handoffScramble = currentScrambleMoves.length > 0 ? currentScrambleMoves.slice() : movesToPass;
    const handoffUserMoves = currentScrambleMoves.length > 0 ? movesToPass : [];
    if (handoffScramble.length > 0) {
      const saved = writeHandoff({
        version: 1,
        sessionId: newCoachSessionId(),
        scrambleMoves: handoffScramble,
        userMoves: handoffUserMoves,
      });
      if (!saved) {
        description.textContent = t('Không thể chuyển scramble do bộ nhớ tạm trình duyệt đang bị chặn.');
        return;
      }
    }
  }
  const target = new URL('/learn.html', location.href);
  if (language === 'en') target.searchParams.set('lang', 'en');
  location.assign(target.href);
};
coachButton?.addEventListener('click', onOpenCoach);
const onScramble = (seed: string): void|Promise<void> => {
  if(livePrometheus){
    const display=livePrometheus;
    return display.prepareScramble(seed).then(moves=>{
      if(!moves||pageDisposed||livePrometheus!==display)return;
      currentScrambleMoves = moves.slice();
      practiceMoves = [];
      syncCoachButton();
      timerUI?.scrambled(seed);
      scrambleText.textContent=moves.join(' ');
      description.textContent=`Rubik 3×3${t(' · Đã trộn')}`;
    });
  }
  const moves = controller?.scramble(seed);
  if (!moves) return;
  currentScrambleMoves = moves.slice();
  practiceMoves = [];
  syncCoachButton();
  timerUI?.scrambled(seed);
  scrambleText.textContent = moves.join(' ');
  description.textContent = `Rubik ${sizeSelect.value}×${sizeSelect.value}${t(" · Đã trộn")}`;
};
const onSpeed = (): void => { renderer?.setSpeed(Number(speed.value)); speedValue.value = `${speed.value} ms`; };
const onInstant = (): void => { renderer?.setInstant(instant.checked); };
speed.addEventListener('input', onSpeed);
instant.addEventListener('change', onInstant);


resetButton.addEventListener('click', onReset);
const account=await accountReady;
if(new URLSearchParams(location.search).get('panel')==='profile')document.querySelector<HTMLButtonElement>('#account-open')?.click();
const wallet=mountWallet(account);
const disposeDailyQuests=mountDailyQuests(account);
const shop=mountShop(account,appearance=>{equippedAppearance=appearance;updateAppearance();},
  ()=>!timerUI?.isRunning(),()=>lowFx.checked,async(size,award)=>{
    const revision=(championRevisions.get(size)??0)+1;championRevisions.set(size,revision);
    if(!award){championStyles.delete(size);updateAppearance();return;}
    const style=await import('./champion-design.js');
    const design=await style.loadChampionDesign(size);
    if(revision!==championRevisions.get(size))return;
    championStyles.set(size,{options:style.championRendererOptions(design,'borderless',size),name:award.name??design.name,sound:design.interaction_fx.sound_file,size});
    updateAppearance();
  });
const tour=mountOnboardingTour(account);
if(controller) timerUI=attachTimer(controller,()=>onScramble(newId()),account,
  solve=>{
    queueMicrotask(updateAppearance);
    if(solve.penalty!=='DNF'){
      if(solve.size===championSize&&!lowFx.checked)championFrame?.celebrate();
      equippedEffects?.play(true);
      return livePrometheus?.finishSolve();
    }
  },()=>false);
const onPageHide = (event: PageTransitionEvent): void => {
  if (!event.persisted) {pageDisposed=true;livePrometheus?.dispose();disposeCommunityChat();}
  if (!event.persisted) { championMotion?.dispose(); championFrame?.dispose(); wallet.dispose(); disposeDailyQuests(); shop.dispose(); tour.dispose(); equippedEffects?.dispose(); lowFx.removeEventListener('change',onLowFx); shadingToggle.removeEventListener('change',onShadingToggle); account?.dispose();stopViewLabelTimer(); workspaceTools.removeEventListener('toggle',syncViewLabelTimer); viewKeyToggle.removeEventListener('change',syncViewLabelTimer); document.removeEventListener('visibilitychange',syncViewLabelTimer); timerUI?.dispose(); detachDrag?.(); detachKeyboard?.(); detachMobileXyz?.(); keySettings.dispose(); controller?.dispose(); }
};
window.addEventListener('pagehide', onPageHide);
if (import.meta.hot) import.meta.hot.dispose(() => {
  pageDisposed=true;livePrometheus?.dispose();
  disposeCommunityChat();
  championMotion?.dispose();championFrame?.dispose();
  wallet.dispose();
  disposeDailyQuests();
  shop.dispose(); tour.dispose();
  equippedEffects?.dispose();
  lowFx.removeEventListener('change',onLowFx);
  shadingToggle.removeEventListener('change',onShadingToggle);
  account?.dispose();
  stopViewLabelTimer();
  workspaceTools.removeEventListener('toggle',syncViewLabelTimer);
  viewKeyToggle.removeEventListener('change',syncViewLabelTimer);
  document.removeEventListener('visibilitychange',syncViewLabelTimer);
  timerUI?.dispose();
  detachDrag?.();
  detachKeyboard?.();
  detachMobileXyz?.();
  keySettings.dispose();
  window.removeEventListener('pagehide', onPageHide);
  sizeSelect.removeEventListener('change', onSizeChange);
  resetButton.removeEventListener('click', onReset);
  coachButton?.removeEventListener('click', onOpenCoach);
  speed.removeEventListener('input', onSpeed);
  instant.removeEventListener('change', onInstant);


  Reflect.deleteProperty(window, 'rubikDiagnostics');
  controller?.dispose();
});
