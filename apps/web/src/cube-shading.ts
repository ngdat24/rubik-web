export const CUBE_SHADING_KEY = 'rubik.home.disable-shading';

type ShadingListener = (disabled: boolean) => void;

let memoryDisabled: boolean | undefined;
let storageWriteFailed = false;
const listeners = new Set<ShadingListener>();
const activeControls = new WeakMap<HTMLElement, () => void>();
let windowListenersAttached = false;

function parseStored(raw: string | null): boolean | undefined {
  if (raw === '0') return false;
  if (raw === '1') return true;
  return undefined;
}

function notify(disabled: boolean): void {
  for (const listener of [...listeners]) {
    listener(disabled);
  }
}

function onStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== CUBE_SHADING_KEY) return;
  const next = parseStored(event.newValue) ?? true;
  storageWriteFailed = false;
  memoryDisabled = next;
  notify(next);
}

function onPageShow(): void {
  notify(readCubeShadingDisabled());
}

function ensureWindowListeners(): void {
  if (windowListenersAttached || typeof window === 'undefined') return;
  window.addEventListener('storage', onStorage);
  window.addEventListener('pageshow', onPageShow);
  windowListenersAttached = true;
}

function releaseWindowListeners(): void {
  if (!windowListenersAttached || listeners.size > 0 || typeof window === 'undefined') return;
  window.removeEventListener('storage', onStorage);
  window.removeEventListener('pageshow', onPageShow);
  windowListenersAttached = false;
}

/**
 * Reads the shared cube shading preference across Home, AI Coach and Modes.
 * Defaults to `true` (shading disabled) when unset or when storage is blocked.
 */
export function readCubeShadingDisabled(): boolean {
  if (storageWriteFailed && memoryDisabled !== undefined) return memoryDisabled;
  try {
    const value = parseStored(localStorage.getItem(CUBE_SHADING_KEY)) ?? true;
    memoryDisabled = value;
    return value;
  } catch {
    return memoryDisabled ?? true;
  }
}

/**
 * Persists the shared preference (falling back to in-memory state if storage is
 * blocked or throws QuotaExceededError) and notifies every active subscriber in
 * the current tab.
 */
export function writeCubeShadingDisabled(disabled: boolean): boolean {
  const next = Boolean(disabled);
  memoryDisabled = next;
  try {
    localStorage.setItem(CUBE_SHADING_KEY, next ? '1' : '0');
    storageWriteFailed = false;
  } catch {
    storageWriteFailed = true;
  }
  notify(next);
  return next;
}

/**
 * Subscribes to shading changes from the current tab, cross-tab `storage`
 * events, and `pageshow` (bfcache restore). Returns an idempotent unsubscribe.
 */
export function subscribeCubeShading(listener: ShadingListener): () => void {
  listeners.add(listener);
  ensureWindowListeners();
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    listeners.delete(listener);
    releaseWindowListeners();
  };
}

function syncControl(control: HTMLInputElement | HTMLButtonElement | null | undefined, disabled: boolean): void {
  if (!control) return;
  if ('checked' in control) control.checked = disabled;
  else control.setAttribute('aria-pressed', String(disabled));
}

/**
 * Binds a checkbox or toggle button to the shared shading preference with
 * duplicate-listener protection, cross-tab sync, bfcache sync, and cleanup.
 */
export function bindShadingToggle(
  control: HTMLInputElement | HTMLButtonElement | null | undefined,
  onApply?: ShadingListener,
): () => void {
  if (control) activeControls.get(control)?.();
  syncControl(control, readCubeShadingDisabled());

  const unsubscribe = subscribeCubeShading(disabled => {
    syncControl(control, disabled);
    onApply?.(disabled);
  });

  const isCheckbox = Boolean(control && 'checked' in control);
  const onInteraction = (): void => {
    if (!control) return;
    const next = isCheckbox
      ? (control as HTMLInputElement).checked
      : !readCubeShadingDisabled();
    writeCubeShadingDisabled(next);
  };

  const eventName = isCheckbox ? 'change' : 'click';
  control?.addEventListener(eventName, onInteraction);

  let active = true;
  const dispose = (): void => {
    if (!active) return;
    active = false;
    control?.removeEventListener(eventName, onInteraction);
    if (control && activeControls.get(control) === dispose) activeControls.delete(control);
    unsubscribe();
  };

  if (control) activeControls.set(control, dispose);
  return dispose;
}
