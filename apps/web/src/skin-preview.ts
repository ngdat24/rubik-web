import {Cube, scrambleAt} from '@rubik/engine';
import {wcaScrambleAt} from '../../../shared/wca-scramble.mjs';
import {CubeRenderer} from '@rubik/renderer';
import type {RendererOptions} from '@rubik/renderer';
import {Group, Vector3} from 'three';
import {skinLayout, skinPalette, skinSurface} from './skin-effects.js';
import {loadPreviewSkins} from './skin-preview-registry.js';
import type {PreviewSkin} from './skin-preview-registry.js';

const skinSelect = document.querySelector<HTMLSelectElement>('#skin')!;
const sizeSelect = document.querySelector<HTMLSelectElement>('#size')!;
const scramble = document.querySelector<HTMLButtonElement>('#scramble')!;
const reset = document.querySelector<HTMLButtonElement>('#reset')!;
const turn = document.querySelector<HTMLButtonElement>('#turn')!;
const spin = document.querySelector<HTMLButtonElement>('#spin')!;
const background = document.querySelector<HTMLButtonElement>('#background')!;
const stage = document.querySelector<HTMLElement>('#stage')!;
const status = document.querySelector<HTMLElement>('#status')!;
const controls = [skinSelect, sizeSelect, scramble, reset, turn, spin, background];
const lifecycle = new AbortController();
const listener = {signal: lifecycle.signal};
let renderer: CubeRenderer | undefined;
let stopSpin: (() => void) | undefined;

function optionsFor(skin: PreviewSkin): RendererOptions {
  const surface = skinSurface(skin);
  return {optimize: true, ...skinLayout(skin), theme: skinPalette(skin), ...(surface ? {surface} : {})};
}

function dispose() {
  lifecycle.abort();
  stopSpin?.();
  stopSpin = undefined;
  renderer?.dispose();
  renderer = undefined;
}

window.addEventListener('pagehide', event => { if (!event.persisted) dispose(); }, listener);
if (import.meta.hot) import.meta.hot.dispose(dispose);

async function mount() {
  const url = new URL(window.location.href);
  const skins = await loadPreviewSkins(lifecycle.signal);
  if (lifecycle.signal.aborted) return;

  let skin = skins.find(entry => entry.skin_id === url.searchParams.get('skin')) ?? skins[0]!;
  let cube = new Cube(url.searchParams.get('size') === '2' ? 2 : 3);
  const scene = renderer = new CubeRenderer(stage, {size: cube.size, ...optionsFor(skin)});
  scene.setState(cube.state);

  function syncSelection() {
    url.searchParams.set('skin', skin.skin_id);
    url.searchParams.set('size', String(cube.size));
    history.replaceState(history.state, '', url);
    status.textContent = '';
  }

  for (const entry of skins) skinSelect.add(new Option(entry.name, entry.skin_id));
  skinSelect.value = skin.skin_id;
  sizeSelect.value = String(cube.size);
  syncSelection();

  skinSelect.addEventListener('change', () => {
    skin = skins.find(entry => entry.skin_id === skinSelect.value)!;
    scene.setAppearance(optionsFor(skin), cube.state);
    syncSelection();
  }, listener);
  sizeSelect.addEventListener('change', () => {
    cube = new Cube(Number(sizeSelect.value));
    scene.setSize(cube.size);
    scene.setState(cube.state);
    syncSelection();
  }, listener);
  scramble.addEventListener('click', () => {
    const seed = String(Math.random());
    const moves = cube.size <= 3 ? wcaScrambleAt(seed, cube.size, 0) : scrambleAt(seed, cube.size, 0);
    cube = new Cube(cube.size).applyMoves(moves);
    scene.setState(cube.state);
    if (cube.size <= 3) scene.resetCamera();
    status.textContent = moves.join(' ');
  }, listener);
  reset.addEventListener('click', () => {
    cube = new Cube(cube.size);
    scene.setState(cube.state);
    scene.resetCamera();
    status.textContent = '';
  }, listener);
  turn.addEventListener('click', () => {
    if (scene.pendingMoveCount) return;
    const move = 'R';
    cube.applyMove(move);
    scene.enqueueMove(move, cube.state);
    status.textContent = move;
  }, listener);
  spin.addEventListener('click', () => {
    if (stopSpin) {
      stopSpin();
      stopSpin = undefined;
    } else {
      const up = new Vector3(0, 1, 0);
      let previous: number | undefined;
      stopSpin = scene.attachTurnEffect(new Group(), (_turn, camera, time) => {
        const elapsed = Math.min(50, time - (previous ?? time));
        previous = time;
        camera.position.applyAxisAngle(up, elapsed * 0.00045);
        camera.lookAt(0, 0, 0);
        return true;
      });
    }
    spin.setAttribute('aria-pressed', String(Boolean(stopSpin)));
  }, listener);
  background.addEventListener('click', () => {
    const light = stage.toggleAttribute('data-light');
    background.setAttribute('aria-pressed', String(light));
  }, listener);
  for (const control of controls) control.disabled = false;
}

void mount().catch(error => {
  if (lifecycle.signal.aborted) return;
  dispose();
  console.error(error);
  status.textContent = 'Không mở được preview skin. Tải lại trang và kiểm tra WebGL.';
});
