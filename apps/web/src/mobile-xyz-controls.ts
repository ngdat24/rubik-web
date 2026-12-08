import './mobile-xyz-controls.css';
import type { CubeController } from '@rubik/controller';
import { applyMoveInput } from './keyboard.js';
import { t } from './i18n.js';

const ROTATIONS = ['x', 'y', 'z', "x'", "y'", "z'"] as const;

export function mountMobileXyzControls(
  container: HTMLElement,
  getController: () => CubeController | undefined,
  transform: (move: string) => string = move => move,
): () => void {
  container.classList.add('has-mobile-xyz');
  const root = document.createElement('div');
  root.className = 'mobile-xyz-controls';
  root.dataset.testid = 'mobile-xyz-controls';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', t('Xoay toàn khối'));

  for (const move of ROTATIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mobile-xyz-btn';
    btn.dataset.xyzMove = move;
    btn.textContent = move;
    btn.setAttribute('aria-label', `${t('Xoay toàn khối')} ${move}`);
    // Unified single click event avoids touchstart + click double-firing.
    btn.addEventListener('click', event => {
      event.stopPropagation();
      const controller = getController();
      if (!controller) return;
      applyMoveInput(controller, move, event.timeStamp, transform);
    });
    root.append(btn);
  }

  // Prevent touches/pointers on the overlay from leaking to canvas drag or OrbitControls.
  const stopTouchLeak = (event: Event): void => {
    event.stopPropagation();
  };
  const blockedEvents = ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove', 'touchend', 'mousedown'] as const;
  for (const type of blockedEvents) {
    root.addEventListener(type, stopTouchLeak);
  }

  container.append(root);

  return () => {
    for (const type of blockedEvents) {
      root.removeEventListener(type, stopTouchLeak);
    }
    root.remove();
    container.classList.remove('has-mobile-xyz');
  };
}
