import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bindShadingToggle,
  CUBE_SHADING_KEY,
  readCubeShadingDisabled,
  subscribeCubeShading,
  writeCubeShadingDisabled,
} from '../src/cube-shading.js';
import { UI_COPY } from '../src/coach/copy.js';
import { english } from '../src/translations.js';

function createFakeWindow() {
  const map = new Map<string, Set<EventListener>>();
  const addEventListener = vi.fn((type: string, listener: EventListener) => {
    let set = map.get(type);
    if (!set) {
      set = new Set();
      map.set(type, set);
    }
    set.add(listener);
  });
  const removeEventListener = vi.fn((type: string, listener: EventListener) => {
    map.get(type)?.delete(listener);
  });
  const dispatch = (type: string, event: Record<string, unknown> = {}) => {
    for (const listener of [...(map.get(type) ?? [])]) {
      listener(event as unknown as Event);
    }
  };
  return {
    window: { addEventListener, removeEventListener },
    addEventListener,
    removeEventListener,
    dispatch,
    listenerCount: (type: string) => map.get(type)?.size ?? 0,
  };
}

function createFakeStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    storage: {
      getItem: vi.fn((key: string) => data.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
      removeItem: vi.fn((key: string) => { data.delete(key); }),
      clear: vi.fn(() => { data.clear(); }),
    },
  };
}

function createFakeButton() {
  const attrs = new Map<string, string>();
  const handlers = new Map<string, Set<() => void>>();
  return {
    setAttribute: vi.fn((name: string, value: string) => { attrs.set(name, value); }),
    getAttribute: (name: string) => attrs.get(name) ?? null,
    addEventListener: vi.fn((type: string, fn: () => void) => {
      let set = handlers.get(type);
      if (!set) { set = new Set(); handlers.set(type, set); }
      set.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => { handlers.get(type)?.delete(fn); }),
    click: () => { for (const fn of [...(handlers.get('click') ?? [])]) fn(); },
    clickListenerCount: () => handlers.get('click')?.size ?? 0,
  };
}

function createFakeCheckbox(checked = true) {
  const handlers = new Map<string, Set<() => void>>();
  return {
    checked,
    addEventListener: vi.fn((type: string, fn: () => void) => {
      let set = handlers.get(type);
      if (!set) { set = new Set(); handlers.set(type, set); }
      set.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => { handlers.get(type)?.delete(fn); }),
    toggle: function toggle(next: boolean) {
      this.checked = next;
      for (const fn of [...(handlers.get('change') ?? [])]) fn();
    },
    changeListenerCount: () => handlers.get('change')?.size ?? 0,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Shared cube shading preference', () => {
  it('uses rubik.home.disable-shading, defaults to true, and persists across reads/writes', () => {
    const fakeStorage = createFakeStorage();
    const fakeWin = createFakeWindow();
    vi.stubGlobal('localStorage', fakeStorage.storage);
    vi.stubGlobal('window', fakeWin.window);

    expect(CUBE_SHADING_KEY).toBe('rubik.home.disable-shading');
    expect(readCubeShadingDisabled()).toBe(true);

    writeCubeShadingDisabled(false);
    expect(fakeStorage.data.get(CUBE_SHADING_KEY)).toBe('0');
    expect(readCubeShadingDisabled()).toBe(false);

    writeCubeShadingDisabled(true);
    expect(fakeStorage.data.get(CUBE_SHADING_KEY)).toBe('1');
    expect(readCubeShadingDisabled()).toBe(true);

    // Invalid value falls back to default (disabled = true)
    fakeStorage.data.set(CUBE_SHADING_KEY, 'unexpected');
    expect(readCubeShadingDisabled()).toBe(true);
  });

  it('syncs checkbox and toggle buttons across tab storage events, pageshow (bfcache), and prevents duplicate listeners', () => {
    const fakeStorage = createFakeStorage();
    const fakeWin = createFakeWindow();
    vi.stubGlobal('localStorage', fakeStorage.storage);
    vi.stubGlobal('window', fakeWin.window);

    const checkbox = createFakeCheckbox(false);
    const button = createFakeButton();
    const homeApply = vi.fn();
    const modeApply = vi.fn();

    const disposeHome = bindShadingToggle(checkbox as unknown as HTMLInputElement, homeApply);
    const disposeModeFirst = bindShadingToggle(button as unknown as HTMLButtonElement, modeApply);
    // Re-binding the same control replaces the prior binding without duplicating listeners.
    const disposeMode = bindShadingToggle(button as unknown as HTMLButtonElement, modeApply);

    expect(checkbox.checked).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.clickListenerCount()).toBe(1);
    expect(fakeWin.listenerCount('storage')).toBe(1);
    expect(fakeWin.listenerCount('pageshow')).toBe(1);

    // Toggle via button updates both controls and callbacks once each.
    button.click();
    expect(fakeStorage.data.get(CUBE_SHADING_KEY)).toBe('0');
    expect(checkbox.checked).toBe(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(homeApply).toHaveBeenCalledTimes(1);
    expect(homeApply).toHaveBeenLastCalledWith(false);
    expect(modeApply).toHaveBeenCalledTimes(1);
    expect(modeApply).toHaveBeenLastCalledWith(false);

    // Cross-tab storage event for another key is ignored.
    fakeWin.dispatch('storage', { key: 'rubik.theme', newValue: 'christmas' });
    expect(homeApply).toHaveBeenCalledTimes(1);

    // Cross-tab storage event for shading key updates both controls.
    fakeStorage.data.set(CUBE_SHADING_KEY, '1');
    fakeWin.dispatch('storage', { key: CUBE_SHADING_KEY, newValue: '1' });
    expect(checkbox.checked).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(homeApply).toHaveBeenLastCalledWith(true);
    expect(modeApply).toHaveBeenLastCalledWith(true);

    // bfcache pageshow re-reads latest storage state and syncs UI + renderers.
    fakeStorage.data.set(CUBE_SHADING_KEY, '0');
    fakeWin.dispatch('pageshow', { persisted: true });
    expect(checkbox.checked).toBe(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(homeApply).toHaveBeenLastCalledWith(false);
    expect(modeApply).toHaveBeenLastCalledWith(false);

    // Cross-tab storage clear resets to default (true).
    fakeStorage.data.clear();
    fakeWin.dispatch('storage', { key: null, newValue: null });
    expect(checkbox.checked).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');

    // Disposing all bindings cleans up both DOM and global window listeners idempotently.
    disposeModeFirst();
    disposeHome();
    disposeHome();
    disposeMode();
    expect(checkbox.changeListenerCount()).toBe(0);
    expect(button.clickListenerCount()).toBe(0);
    expect(fakeWin.listenerCount('storage')).toBe(0);
    expect(fakeWin.listenerCount('pageshow')).toBe(0);
  });

  it('continues toggling cleanly in memory when localStorage is blocked', () => {
    const fakeWin = createFakeWindow();
    const blockedStorage = {
      getItem: vi.fn(() => { throw new Error('SecurityError'); }),
      setItem: vi.fn(() => { throw new Error('SecurityError'); }),
    };
    vi.stubGlobal('localStorage', blockedStorage);
    vi.stubGlobal('window', fakeWin.window);

    // Ensure clean default in memory first.
    writeCubeShadingDisabled(true);
    const button = createFakeButton();
    const onApply = vi.fn();
    const dispose = bindShadingToggle(button as unknown as HTMLButtonElement, onApply);

    expect(readCubeShadingDisabled()).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');

    button.click();
    expect(readCubeShadingDisabled()).toBe(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(onApply).toHaveBeenLastCalledWith(false);

    // A later pageshow keeps the in-memory toggle when storage remains blocked.
    fakeWin.dispatch('pageshow', { persisted: true });
    expect(readCubeShadingDisabled()).toBe(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');

    button.click();
    expect(readCubeShadingDisabled()).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(onApply).toHaveBeenLastCalledWith(true);

    const extraSub = vi.fn();
    const unsub = subscribeCubeShading(extraSub);
    dispose();
    expect(fakeWin.listenerCount('storage')).toBe(1);
    unsub();
    expect(fakeWin.listenerCount('storage')).toBe(0);
    expect(fakeWin.listenerCount('pageshow')).toBe(0);
  });

  it('toggles both ways and serves in-memory state to late renderers when getItem succeeds but setItem throws QuotaExceededError', () => {
    const fakeWin = createFakeWindow();
    const okStorage = createFakeStorage({ [CUBE_SHADING_KEY]: '1' });
    vi.stubGlobal('localStorage', okStorage.storage);
    vi.stubGlobal('window', fakeWin.window);
    // Reset module storageWriteFailed state with a successful write before simulating quota failure.
    writeCubeShadingDisabled(true);

    const quotaStorage = {
      getItem: vi.fn((key: string) => (key === CUBE_SHADING_KEY ? '1' : null)),
      setItem: vi.fn(() => {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }),
    };
    vi.stubGlobal('localStorage', quotaStorage);

    const button = createFakeButton();
    const onApply = vi.fn();
    const dispose = bindShadingToggle(button as unknown as HTMLButtonElement, onApply);

    expect(readCubeShadingDisabled()).toBe(true);
    expect(quotaStorage.getItem).toHaveBeenCalledWith(CUBE_SHADING_KEY);
    expect(button.getAttribute('aria-pressed')).toBe('true');

    // First click: true -> false despite QuotaExceededError; late-mounted renderer reads false.
    button.click();
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(onApply).toHaveBeenLastCalledWith(false);
    expect(readCubeShadingDisabled()).toBe(false);

    // Second click: false -> true (must flip back instead of sticking at stale getItem('1')!).
    button.click();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(onApply).toHaveBeenLastCalledWith(true);
    expect(readCubeShadingDisabled()).toBe(true);

    // Third click + bfcache pageshow preserves in-memory false when storage still cannot persist.
    button.click();
    expect(readCubeShadingDisabled()).toBe(false);
    fakeWin.dispatch('pageshow', { persisted: true });
    expect(readCubeShadingDisabled()).toBe(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');

    dispose();
  });

  it('wires one compact shading toggle per page with VI/EN copy and keeps Shop and Skin Preview untouched', () => {
    const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

    expect(read('index.html')).toContain('id="cube-flat-shading"');
    expect(read('learn.html')).toContain('id="coach-shading"');
    expect(read('time-limit.html')).toContain('id="race-shading"');
    expect(read('race.html')).toContain('id="race-shading"');
    expect(read('src/one-on-one.ts')).toContain("id=\"duel-shading\"");
    expect(read('src/one-on-one.ts')).toContain("${t('Tắt bóng đổ')}");

    // VI/EN translations for both Coach copy and main i18n table.
    expect(UI_COPY.vi.disableShadows).toBe('Tắt bóng đổ');
    expect(UI_COPY.en.disableShadows).toBe('Disable shadows');
    expect(english['Tắt bóng đổ']).toBe('Disable shadows');
    expect(english[' Tắt bóng đổ']).toBe(' Disable shadows');

    // Shop and Skin Preview remain independent of shared disableShading preference.
    expect(read('src/shop.ts')).not.toContain('cube-shading');
    expect(read('src/skin-preview.ts')).not.toContain('cube-shading');
  });
});
