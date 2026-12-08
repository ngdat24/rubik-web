export type SiteTheme = 'default' | 'christmas';

export const THEME_KEY = 'rubik.theme';
const LOW_FX_KEY = 'rubik.skin.low-effects';
const DUEL_LOW_FX_KEY = 'rubik.duel.low-graphics';
const SNOW_ID = 'rubik-christmas-snow';

interface Flake {
  x: number;
  y: number;
  r: number;
  depth: number; // 0.35 (xa) -> 1.0 (gần)
  vy: number;
  vx: number;
  phase: number;
  swaySpeed: number;
  swayAmp: number;
  alpha: number;
  crystal: boolean;
}

let snowRaf = 0;
let snowCleanup: (() => void) | null = null;
let snowToken = 0;

function readStoredLowFx(): boolean {
  try {
    return localStorage.getItem(LOW_FX_KEY) === '1' || localStorage.getItem(DUEL_LOW_FX_KEY) === 'yes';
  } catch {
    return false;
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function shouldAnimateSnow(): boolean {
  return (
    !document.hidden &&
    getTheme() === 'christmas' &&
    document.documentElement.dataset.lowFx !== '1' &&
    !prefersReducedMotion()
  );
}

function setSnowCanvasState(running: boolean): void {
  const canvas = document.getElementById(SNOW_ID);
  if (canvas) canvas.dataset.snowRunning = running ? '1' : '0';
}

export function syncLowFxState(): void {
  const skinCheck = document.getElementById('skin-low-fx') as HTMLInputElement | null;
  const duelLow = document.querySelector<HTMLInputElement>('input[name="low-graphics"][value="yes"]');
  const low = Boolean(skinCheck?.checked || duelLow?.checked || readStoredLowFx());
  if (low) document.documentElement.dataset.lowFx = '1';
  else delete document.documentElement.dataset.lowFx;
  if (getTheme() === 'christmas') {
    if (shouldAnimateSnow()) startSnowLoop();
    else stopSnowLoop();
  }
}

function stopSnowLoop(): void {
  snowToken += 1;
  if (snowRaf) {
    cancelAnimationFrame(snowRaf);
    snowRaf = 0;
  }
  snowCleanup?.();
  snowCleanup = null;
  setSnowCanvasState(false);
}

function destroySnow(): void {
  stopSnowLoop();
  document.getElementById(SNOW_ID)?.remove();
}

function drawCrystal(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = (Math.PI / 3) * i;
    const dx = Math.cos(a) * r;
    const dy = Math.sin(a) * r;
    ctx.moveTo(x - dx, y - dy);
    ctx.lineTo(x + dx, y + dy);
  }
  ctx.stroke();
}

function startSnowLoop(): void {
  const canvas = document.getElementById(SNOW_ID) as HTMLCanvasElement | null;
  if (!canvas || !shouldAnimateSnow()) {
    stopSnowLoop();
    return;
  }
  // Đảm bảo chỉ có duy nhất 1 vòng RAF và 1 bộ listener tại mọi thời điểm
  if (snowRaf && snowCleanup) return;
  stopSnowLoop();

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const activeToken = ++snowToken;
  let width = 0;
  let height = 0;
  let dpr = 1;
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  const count = width < 760 ? 42 : 68;
  const flakes: Flake[] = Array.from({ length: count }, (_, i) => {
    const depth = 0.35 + ((i * 37) % 65) / 100;
    const r = (1.1 + depth * 2.1) * (0.85 + Math.random() * 0.35);
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      r,
      depth,
      vy: 14 + depth * 36 + Math.random() * 10,
      vx: (Math.random() - 0.5) * 8 * depth,
      phase: Math.random() * Math.PI * 2,
      swaySpeed: 0.55 + Math.random() * 0.9,
      swayAmp: 8 + depth * 18,
      alpha: 0.16 + depth * 0.42,
      crystal: depth > 0.78 && i % 5 === 0,
    };
  });

  let scrollImpulseY = 0;
  let scrollImpulseX = 0;
  let lastScrollY = window.scrollY;

  const onScroll = () => {
    const dy = window.scrollY - lastScrollY;
    lastScrollY = window.scrollY;
    scrollImpulseY = Math.max(-420, Math.min(420, scrollImpulseY - dy * 2.6));
    scrollImpulseX = Math.max(-120, Math.min(120, scrollImpulseX + dy * 0.35));
  };
  const onWheel = (event: WheelEvent) => {
    const dy = Math.max(-140, Math.min(140, event.deltaY));
    scrollImpulseY = Math.max(-460, Math.min(460, scrollImpulseY - dy * 1.45));
    scrollImpulseX = Math.max(-130, Math.min(130, scrollImpulseX + dy * 0.22));
  };

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('wheel', onWheel, { passive: true });
  snowCleanup = () => {
    window.removeEventListener('resize', resize);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('wheel', onWheel);
  };

  let lastTime = performance.now();
  let frames = Number(canvas.dataset.snowFrames ?? '0') || 0;
  setSnowCanvasState(true);

  const step = (now: number) => {
    if (activeToken !== snowToken || !shouldAnimateSnow()) {
      if (activeToken === snowToken) stopSnowLoop();
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    const decay = Math.exp(-dt * 5.2);
    scrollImpulseY *= decay;
    scrollImpulseX *= decay;

    ctx.clearRect(0, 0, width, height);

    for (const f of flakes) {
      f.phase += f.swaySpeed * dt;
      const sway = Math.sin(f.phase) * f.swayAmp;
      f.y += (f.vy + scrollImpulseY * f.depth) * dt;
      f.x += (f.vx + sway * 0.65 + scrollImpulseX * f.depth) * dt;

      if (f.y > height + 10) {
        f.y = -10;
        f.x = Math.random() * width;
      } else if (f.y < -14) {
        f.y = height + 10;
        f.x = Math.random() * width;
      }
      if (f.x > width + 10) f.x = -10;
      else if (f.x < -10) f.x = width + 10;

      const twinkle = 0.85 + 0.15 * Math.sin(f.phase * 1.7);
      const alpha = f.alpha * twinkle;

      if (f.crystal) {
        ctx.strokeStyle = `rgba(248, 250, 252, ${(alpha * 0.85).toFixed(3)})`;
        ctx.lineWidth = 0.85;
        drawCrystal(ctx, f.x, f.y, f.r * 1.55);
      } else {
        const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.4);
        grad.addColorStop(0, `rgba(248, 250, 252, ${alpha.toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(226, 232, 240, ${(alpha * 0.55).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(248, 250, 252, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    frames += 1;
    canvas.dataset.snowFrames = String(frames);
    snowRaf = requestAnimationFrame(step);
  };

  snowRaf = requestAnimationFrame(step);
}

function ensureSnowLayer(active: boolean): void {
  if (active) {
    let canvas = document.getElementById(SNOW_ID) as HTMLCanvasElement | null;
    if (!canvas && document.body) {
      canvas = document.createElement('canvas');
      canvas.id = SNOW_ID;
      canvas.className = 'christmas-snow';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.dataset.snowRunning = '0';
      canvas.dataset.snowFrames = '0';
      document.body.append(canvas);
    }
    if (shouldAnimateSnow()) startSnowLoop();
    else stopSnowLoop();
  } else {
    destroySnow();
  }
}

export function readInitialTheme(): SiteTheme {
  const param = new URLSearchParams(location.search).get('theme');
  if (param === 'christmas' || param === 'default') {
    try { localStorage.setItem(THEME_KEY, param); } catch {/* Storage optional. */}
    return param;
  }
  try {
    return localStorage.getItem(THEME_KEY) === 'christmas' ? 'christmas' : 'default';
  } catch {
    return 'default';
  }
}

export function getTheme(): SiteTheme {
  return document.documentElement.dataset.theme === 'christmas' ? 'christmas' : 'default';
}

export function applyTheme(theme: SiteTheme, persist = true): SiteTheme {
  if (theme === 'christmas') {
    document.documentElement.dataset.theme = 'christmas';
  } else {
    delete document.documentElement.dataset.theme;
  }
  if (persist) {
    try { localStorage.setItem(THEME_KEY, theme); } catch {/* Storage optional. */}
  }
  syncLowFxState();
  ensureSnowLayer(theme === 'christmas');
  window.dispatchEvent(new CustomEvent('rubik-theme-change', { detail: theme }));
  return theme;
}

export function toggleTheme(): SiteTheme {
  return applyTheme(getTheme() === 'christmas' ? 'default' : 'christmas', true);
}

let initialized = false;
export function initTheme(): SiteTheme {
  const theme = applyTheme(readInitialTheme(), false);
  if (!initialized) {
    initialized = true;
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reconcileSnow = () => {
      if (getTheme() !== 'christmas') {
        destroySnow();
        return;
      }
      if (shouldAnimateSnow()) startSnowLoop();
      else stopSnowLoop();
    };
    motionQuery.addEventListener('change', reconcileSnow);
    document.addEventListener('visibilitychange', reconcileSnow);
    document.addEventListener('change', event => {
      const target = event.target;
      if (target instanceof HTMLInputElement && (target.id === 'skin-low-fx' || target.name === 'low-graphics')) {
        syncLowFxState();
      }
    });
    window.addEventListener('storage', event => {
      if (event.key === THEME_KEY) {
        applyTheme(event.newValue === 'christmas' ? 'christmas' : 'default', false);
      } else if (event.key === LOW_FX_KEY || event.key === DUEL_LOW_FX_KEY) {
        syncLowFxState();
      }
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted) {
        applyTheme(readInitialTheme(), false);
      }
    });
    window.addEventListener('pagehide', event => {
      if (event.persisted) stopSnowLoop();
      else destroySnow();
    });
  }
  return theme;
}
