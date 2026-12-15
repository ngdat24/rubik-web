import { CubeController } from '@rubik/controller';
import { crossSolved, invert } from '@rubik/engine';
import { CubeRenderer, displayMove3x3, inverseViewMove, viewMove, viewRotation, WESTERN_COLORS } from '@rubik/renderer';
import type { CameraPose } from '@rubik/renderer';
import { attachDrag } from './drag.js';
import { attachKeyboard } from './keyboard.js';
import './learn.css';

const el = (id:string) => document.getElementById(id)!;
const button = (id:string) => el(id) as HTMLButtonElement;
const renderer = new CubeRenderer(el('viewport'), {theme:WESTERN_COLORS, optimize:true, fillLightIntensity:1.2});
const controller = new CubeController(renderer);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const examples = {
  rd: {face:'R', highlight:[48,14], target:[5,10], color:'đỏ'},
  fd: {face:'F', highlight:[12,23], target:[7,19], color:'lục'},
};
const switches = {mark:true,dim:true,arrow:true};
const initialPose = renderer.getCameraPose();
let pose:CameraPose | undefined;
let example = examples.fd;
const demoLock = 'COACH_DEMO_PLAYING';
const history: string[] = [];
let start = controller.cube;
let atStart = true;
let disposed = false;
let demo: {camera:CameraPose; state:Uint8Array; timeout?:number} | undefined;

let previousView = renderer.getViewFaces();
let pendingView = previousView;
let hideTurn: number | undefined;

function resetViewHint() {
  previousView = pendingView = renderer.getViewFaces();
  clearTimeout(hideTurn);
  el('view-turn').textContent = '';
}

function showKey() {
  if (demo || renderer.isAnimating) return;
  const faces = renderer.getViewFaces();
  // Wait for the same face pair on consecutive samples to skip transient angles.
  if (faces.U === pendingView.U && faces.F === pendingView.F) {
    const rotation = viewRotation(previousView,faces);
    if (rotation) {
      previousView = faces;
      el('view-turn').textContent = 'Đổi góc nhìn · '+rotation;
      clearTimeout(hideTurn);
      hideTurn = window.setTimeout(()=>{ el('view-turn').textContent=''; },3000);
    }
  }
  pendingView = faces;
  if (!atStart) return;
  const key = inverseViewMove(example.face+"'",faces);
  const label = 'Shift + '+key[0];
  if (el('key-hint').textContent !== label) el('key-hint').textContent = label;
}

function refresh() {
  if (disposed) return;
  const busy = !controller.inputEnabled || renderer.isAnimating;
  const cube = controller.cube;
  if (!busy) atStart = cube.equals(start);
  for (const id of ['rd','fd','mark','dim','arrow','peek','turn','undo']) {
    button(id).disabled = busy || (!atStart && ['mark','dim','arrow','peek'].includes(id));
  }
  if (demo) {
    button('turn').disabled=false;
    el('turn').textContent='Dừng làm mẫu';
    return;
  }
  if (busy) return;
  const white = [0,1,2,3,4,5].find(face=>cube.state[face*9+4]===0)!;
  const finished = crossSolved(cube.state,white);
  button('undo').hidden = atStart || finished;
  el('peek').querySelector('span')!.textContent = pose ? 'Trả góc nhìn' : 'Nhìn gần viên cạnh';
  el('turn').textContent = atStart ? 'Làm mẫu' : 'Thử lại';
  el('feedback').textContent = finished ? 'Đã hoàn thành dấu cộng trắng!' : '';
  const last = history.at(-1);
  el('move').textContent = atStart ? example.face+"'" : last ? displayMove3x3(last) : '';
  el('step-label').textContent = atStart ? 'Nước gợi ý' : 'Vừa xoay';
  if (!atStart) {
    renderer.clearCoachOverlays();
    el('key-hint').textContent = finished ? 'Hoàn tất' : 'Tự thử';
    return;
  }
  history.length=0;
  const {highlight,target,face} = example;
  renderer.setCoachHighlight({highlight,target,dim:switches.dim,outline:switches.mark});
  renderer.setCoachArrow(switches.arrow ? face+"'" : null);
  showKey();
}

function load(id:keyof typeof examples) {
  if (!controller.inputEnabled || renderer.isAnimating) return;
  example = examples[id];
  pose = undefined;
  renderer.setCameraPose(initialPose);
  resetViewHint();
  if (!controller.loadHistory({version:1,scrambleMoves:[example.face,'D'],userMoves:[]})) {
    throw new Error('Không thể nạp bài Cross');
  }
  start=controller.cube;
  for (const name of Object.keys(examples)) button(name).setAttribute('aria-pressed',String(id===name));
  el('prompt').textContent = 'Đưa cạnh trắng–'+example.color+' về giữa hai tâm cùng màu.';
  refresh();
}

function stopDemo() {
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
    controller.unlockInput(demoLock);
    refresh();
  }
}

button('turn').onclick=()=>{
  if (demo) return stopDemo();
  if (renderer.isAnimating || !controller.inputEnabled) return;
  if (!atStart) return load(example===examples.rd?'rd':'fd');
  const copy = controller.cube;
  demo = {camera:renderer.getCameraPose(),state:copy.state.slice()};
  controller.lockInput(demoLock);
  try {
    renderer.enableOrbit(false);
    renderer.setSpeed(650);
    const move = example.face+"'";
    renderer.enqueueMove(move,copy.applyMove(move).state);
    refresh();
  } catch (error) {
    stopDemo();
    throw error;
  }
};

renderer.onIdle = () => {
  if (demo) demo.timeout = window.setTimeout(stopDemo,900);
  else refresh();
};
const syncMotion = () => renderer.setInstant(reduced.matches);
syncMotion();
reduced.addEventListener('change',syncMotion);
load('fd');
controller.onMoveApplied(({move})=>{
  history.push(move);
  refresh();
});
button('undo').onclick=()=>{
  const last=history.at(-1);
  if (!last || !controller.inputEnabled || renderer.isAnimating) return;
  if (controller.applyMove(invert([last])[0]!,performance.now())) history.splice(-2);
};
const detachKeyboard = attachKeyboard(controller,()=>{},undefined,move=>viewMove(move,renderer.getViewFaces()));
const detachDrag = attachDrag(renderer,controller,refresh,undefined,{
  begin:()=>{refresh();},
  update:()=>{},
  // Also restore overlays when a short drag or pointer cancellation commits no move.
  end:()=>queueMicrotask(refresh),
  resume:()=>{},
});
renderer.canvas.addEventListener('webglcontextlost',stopDemo);
for (const id of ['rd','fd'] as const) button(id).onclick=()=>load(id);
for (const id of ['mark','dim','arrow'] as const) {
  const toggle = button(id);
  toggle.setAttribute('aria-pressed',String(switches[id]));
  toggle.onclick=()=>{
    switches[id]=!switches[id];
    toggle.setAttribute('aria-pressed',String(switches[id]));
    refresh();
  };
}
button('peek').onclick=()=>{
  if (pose) {
    renderer.setCameraPose(pose);
    pose=undefined;
  } else pose=renderer.peekSticker(example.highlight[0]!);
  resetViewHint();
  refresh();
};
const update = window.setInterval(showKey,150);
window.addEventListener('pagehide',event=>{
  stopDemo();
  if (!event.persisted) {
    disposed=true;
    clearInterval(update);
    clearTimeout(hideTurn);
    reduced.removeEventListener('change',syncMotion);
    renderer.canvas.removeEventListener('webglcontextlost',stopDemo);
    detachKeyboard();
    detachDrag();
    controller.dispose();
  }
});
