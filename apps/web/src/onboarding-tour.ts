import './onboarding-tour.css';
import type {CloudAccount} from './account.js';
import {language} from './i18n.js';

/**
 * Onboarding Tour đa trang & trong Cửa hàng (9 bước + pop-up nhỏ chỉ Kho skin):
 * - Home (/): 1 Khối 3D → 2 Đồng hồ & Scramble → 3 Chế độ chơi (Mode)
 * - Time Limit (/time-limit.html): 4 Time Limit & Đấu 1v1 → 5 Quay về Trang chủ
 * - Home (/): 6 Nhiệm vụ ngày & Tiền tệ (CB/ZN) → 7 BXH & Thời trang
 * - Trong #shop-dialog: 8 Cửa hàng (Mua skin, Mở hòm, Phụ kiện) → 9 Vòng quay mùa giải
 * - Hậu hướng dẫn: đóng lớp tối nền, hiện mini pop-up + mũi tên nhỏ chỉ vào tab Kho skin.
 */

type Side = 'top' | 'bottom' | 'left' | 'right';
type Device = 'pc' | 'mobile';
type PageKind = 'home' | 'time-limit';
type StepId =
  | 'cube'
  | 'timer'
  | 'modes'
  | 'time-limit'
  | 'return-home'
  | 'quests'
  | 'fashion'
  | 'shop-overview'
  | 'shop-season';

interface Box {left: number; top: number; right: number; bottom: number}
interface Step {
  id: StepId;
  page: PageKind;
  inShop?: boolean;
  prefer: Side[];
  targets: () => HTMLElement[];
  enter?: () => void;
  leave?: () => void;
}
interface StepText {title: string; body: string; rows: {device: Device; text: string}[]; hint?: string}
interface Copy {
  skip: string; back: string; next: string; done: string; label: string; pc: string; mobile: string;
  miniTitle: string; miniBody: string; miniDismiss: string;
  steps: Record<StepId, StepText>;
}
interface Placement {side: Side | 'dock'; gap: number; left: number; top: number; width: number; height: number}

export const OPEN_TOUR_EVENT = 'rubik-open-tour';
const STORAGE_PREFIX = 'rubik.onboarding.v1:';
const SESSION_STEP_KEY = 'rubik.onboarding.session.v1';
const STEP_ORDER: readonly StepId[] = [
  'cube', 'timer', 'modes', 'time-limit', 'return-home', 'quests', 'fashion', 'shop-overview', 'shop-season'
];

const PAD = 8;
const MARGIN = 12;
const GAP = 52;
const MIN_GAP = 26;
const MAX_CARD = 368;
const MIN_CARD = 232;
const MIN_ROOM = 120;

const COPY: Record<'vi' | 'en', Copy> = {
  vi: {
    skip: 'Bỏ qua', back: 'Trước', next: 'Tiếp', done: 'Bắt đầu chơi', label: 'Hướng dẫn làm quen', pc: 'PC', mobile: 'Mobile',
    miniTitle: 'Mở Kho skin',
    miniBody: 'Chọn & trang bị skin 3D cho khối Rubik của bạn ngay tại đây.',
    miniDismiss: 'Đã hiểu',
    steps: {
      cube: {
        title: 'Xoay khối Rubik 3D',
        body: 'Khi chưa bấm Space, bạn có thể xoay từng lớp tự do ngay trên khối đang sáng. Bấm Space để đưa về khối gốc và trộn scramble.',
        rows: [
          {device: 'pc', text: "Kéo chuột trái vào khối để xoay 1 lớp · chuột phải xoay góc nhìn · cuộn thu phóng · phím U R L F D B (Shift + R = R', Alt + R = R2)."},
          {device: 'mobile', text: 'Vuốt 1 ngón vào khối để xoay 1 lớp · vuốt 1 ngón ở nền trống để xoay góc nhìn · chụm 2 ngón để thu phóng.'}
        ]
      },
      timer: {
        title: 'Đồng hồ & Scramble',
        body: 'Trộn khối và bấm giờ giải. Giải xong bạn lại xoay tự do cho tới khi bấm Space trộn ván mới.',
        rows: [
          {device: 'pc', text: 'Space lần 1: đưa về gốc & trộn scramble → Space lần 2: bắt đầu inspection → xoay lớp đầu tiên để chạy giờ. Esc: hủy lượt.'},
          {device: 'mobile', text: 'Chạm “Chuẩn bị scramble”, chạm lần nữa để bắt đầu inspection rồi xoay lớp đầu tiên để chạy giờ.'}
        ]
      },
      modes: {
        title: 'Chọn chế độ chơi (Mode)',
        body: 'Ngoài luyện tập tự do ở Trang chủ, menu Mode có Time Limit (giải 3 phút) và Đấu 1v1 (đua trực tiếp cùng bạn bè).',
        rows: [],
        hint: 'Bấm vào Mode → chọn “Time Limit” (hoặc bấm Tiếp) để sang xem trực tiếp.'
      },
      'time-limit': {
        title: 'Time Limit & Đấu 1v1',
        body: 'Time Limit: giải liên tục trong 3 phút theo mục tiêu Full, F2L hoặc 1 mặt (có 1 vé miễn phí mỗi ngày, 3 lượt đầu có thưởng CB/ZN). Ngoài ra menu Mode còn có Đấu 1v1 để tạo phòng mã mời và đua 3 phút cùng bạn bè.',
        rows: [],
        hint: 'Bấm Tiếp để quay về Trang chủ.'
      },
      'return-home': {
        title: 'Quay về Trang chủ',
        body: 'Bạn có thể chuyển về không gian luyện tập bất cứ lúc nào từ thanh điều hướng.',
        rows: [],
        hint: 'Bấm vào “Trang chủ” (hoặc bấm Tiếp) để xem Nhiệm vụ, Tiền tệ & Cửa hàng.'
      },
      quests: {
        title: 'Nhiệm vụ ngày & Tiền tệ',
        body: 'Hoàn thành Nhiệm vụ ngày để kiếm CB (Cubit — mua skin, mở hòm, đổi tên) và ZN (Zenith — mở hòm Lượng Tử, quay mùa giải). Ví CB / ZN hiển thị trên thanh điều hướng sau khi đăng nhập.',
        rows: []
      },
      fashion: {
        title: 'BXH Toàn Cầu & Thời trang',
        body: 'BXH Toàn Cầu hiển thị top tốc độ 2×2 và 3×3. Mục Thời trang mở Cửa hàng skin 3D, hòm quà và vòng quay mùa giải.',
        rows: [],
        hint: 'Bấm vào “Thời trang” (hoặc bấm Tiếp) để mở Cửa hàng.'
      },
      'shop-overview': {
        title: 'Cửa hàng: Skin, Hòm & Phụ kiện',
        body: '• Mua skin: ưu đãi đổi mới lúc 00:00 mỗi ngày, bấm “Thử trên khối 3D” để xem trước.\n• Mở hòm: 3 hạng hòm kèm thanh bảo hiểm tím/vàng.\n• Phụ kiện: âm thanh & vệt xoay hiệu ứng.',
        rows: [],
        hint: 'Bạn có thể bấm thử các tab bên dưới, hoặc bấm Tiếp để xem Vòng quay mùa giải.'
      },
      'shop-season': {
        title: 'Vòng quay mùa giải',
        body: 'Dùng ZN để quay các mốc thưởng cố định (5 · 10 · 15 · 20 · 30 lượt), nhận skin hiếm và skin đỏ độc quyền Lửa thiêng Prometheus.',
        rows: [],
        hint: 'Bấm “Bắt đầu chơi” để kết thúc hướng dẫn và xem Kho skin.'
      }
    }
  },
  en: {
    skip: 'Skip', back: 'Back', next: 'Next', done: 'Start playing', label: 'Quick tour', pc: 'PC', mobile: 'Mobile',
    miniTitle: 'Open Inventory',
    miniBody: 'Pick and equip 3D skins for your Rubik’s cube right here.',
    miniDismiss: 'Got it',
    steps: {
      cube: {
        title: 'Turn the 3D cube',
        body: 'Before pressing Space, you can turn any layer freely right on the highlighted cube. Pressing Space resets and scrambles it.',
        rows: [
          {device: 'pc', text: "Drag with the left mouse button to turn a layer · right button to orbit · scroll to zoom · keys U R L F D B (Shift + R = R', Alt + R = R2)."},
          {device: 'mobile', text: 'Swipe with 1 finger on the cube to turn a layer · swipe on the empty background to orbit · pinch with 2 fingers to zoom.'}
        ]
      },
      timer: {
        title: 'Timer & Scramble',
        body: 'Scramble and time your solve. Once solved, you can turn freely again until you press Space for the next scramble.',
        rows: [
          {device: 'pc', text: 'Space once: reset & scramble → Space again: start inspection → turn the first layer to start the clock. Esc: cancel.'},
          {device: 'mobile', text: 'Tap “Prepare scramble”, tap again to start inspection, then turn the first layer to start the clock.'}
        ]
      },
      modes: {
        title: 'Pick a game mode',
        body: 'Alongside free practice on Main, the Mode menu opens Time Limit (3-minute rush) and 1v1 (head-to-head room race).',
        rows: [],
        hint: 'Open Mode → choose “Time Limit” (or click Next) to see it live.'
      },
      'time-limit': {
        title: 'Time Limit & 1v1',
        body: 'Time Limit: solve as many cubes as you can in 3 minutes (Full, F2L, or One Face; 1 free ticket daily, rewards on the first 3 runs). The Mode menu also has 1v1 to race a friend with a room code.',
        rows: [],
        hint: 'Click Next to head back to Main.'
      },
      'return-home': {
        title: 'Return to Main',
        body: 'Jump back to your practice workspace anytime from the navigation bar.',
        rows: [],
        hint: 'Click “Main” (or click Next) to explore Quests, Currencies & Fashion.'
      },
      quests: {
        title: 'Daily quests & Currencies',
        body: 'Complete Daily Quests to earn CB (Cubit — buy skins, open crates, rename) and ZN (Zenith — Quantum crates & Season Wheel). Your CB / ZN wallet appears in the header once signed in.',
        rows: []
      },
      fashion: {
        title: 'Leaderboard & Fashion',
        body: 'Global leaderboard tracks top 2×2 and 3×3 times. Fashion opens the 3D skin shop, crates, and Season Wheel.',
        rows: [],
        hint: 'Click “Fashion” (or click Next) to open the Shop.'
      },
      'shop-overview': {
        title: 'Shop: Skins, Crates & Utilities',
        body: '• Skins: daily deals refresh at 00:00 with 3D cube previews.\n• Crates: 3 tiers with purple/gold pity bars.\n• Utilities: sound packs and turn trails.',
        rows: [],
        hint: 'Explore the tabs below, or click Next to view the Season Wheel.'
      },
      'shop-season': {
        title: 'Season Wheel',
        body: 'Spend ZN to reach guaranteed milestones (5 · 10 · 15 · 20 · 30 spins) and unlock the exclusive red Divine Flame Prometheus skin.',
        rows: [],
        hint: 'Click “Start playing” to finish and check your Inventory.'
      }
    }
  }
};

const storageKey = (account?: CloudAccount): string => STORAGE_PREFIX + (account?.id ?? 'guest');
const wasSeen = (key: string): boolean => {try {return localStorage.getItem(key) === '1';} catch {return false;}};
const markSeen = (key: string): boolean => {try {localStorage.setItem(key, '1'); return true;} catch {return false;}};
const readSessionStep = (): StepId | null => {
  try {
    const raw = sessionStorage.getItem(SESSION_STEP_KEY);
    return raw && (STEP_ORDER as readonly string[]).includes(raw) ? (raw as StepId) : null;
  } catch {return null;}
};
const writeSessionStep = (step: StepId | null): void => {
  try {
    if (step) sessionStorage.setItem(SESSION_STEP_KEY, step);
    else sessionStorage.removeItem(SESSION_STEP_KEY);
  } catch {/* Session persistence optional when storage is blocked. */}
};

const html = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string> = {}): SVGElementTagNameMap[K] => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
};
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const place = (node: HTMLElement, box: Box): void => {
  node.style.left = box.left + 'px'; node.style.top = box.top + 'px';
  node.style.width = Math.max(0, box.right - box.left) + 'px'; node.style.height = Math.max(0, box.bottom - box.top) + 'px';
};
const pageUrl = (path: string): string => {
  const url = new URL(path, location.origin);
  url.searchParams.set('lang', language);
  return url.href;
};

export function mountOnboardingTour(account?: CloudAccount, page: PageKind = 'home'): {open: (startId?: StepId) => boolean; dispose: () => void} {
  const text = COPY[language];
  const key = storageKey(account);
  const coarse = matchMedia('(pointer: coarse)');
  const pick = (...selectors: string[]): HTMLElement[] =>
    selectors.flatMap(selector => [...document.querySelectorAll<HTMLElement>(selector)]);
  const modes = (): HTMLDetailsElement | null => document.querySelector<HTMLDetailsElement>('.site-navigation .nav-modes');
  const shopDialog = (): HTMLDialogElement | null => document.querySelector<HTMLDialogElement>('#shop-dialog');
  const questPanel = (): HTMLDetailsElement | null => document.querySelector<HTMLDetailsElement>('#quest-panel');

  let questWasOpen = false;
  const ensureShopOpen = (): void => {
    const dialog = shopDialog();
    if (dialog && !dialog.open) document.querySelector<HTMLButtonElement>('#shop-open')?.click();
  };
  const selectShopTab = (tab: string): void => {
    const btn = document.querySelector<HTMLButtonElement>(`#shop-tabs [data-tab="${tab}"]`);
    if (btn && btn.getAttribute('aria-pressed') !== 'true') btn.click();
  };

  const steps: Record<StepId, Step> = {
    cube: {id: 'cube', page: 'home', prefer: ['right', 'left', 'bottom', 'top'], targets: () => pick('#viewport')},
    timer: {id: 'timer', page: 'home', prefer: ['right', 'left', 'top', 'bottom'], targets: () => pick('.timer-panel')},
    modes: {
      id: 'modes', page: 'home', prefer: ['bottom', 'right', 'left', 'top'],
      leave: () => {const d = modes(); if (d) d.open = false;},
      targets: () => {
        const details = modes();
        if (!details) return [];
        const options = details.open ? details.querySelector<HTMLElement>('.mode-options') : null;
        return options ? [details, options] : [details];
      }
    },
    'time-limit': {
      id: 'time-limit', page: 'time-limit', prefer: ['right', 'bottom', 'left', 'top'],
      targets: () => {
        const modeBox = pick('.time-limit-mode');
        return modeBox.length ? modeBox : pick('.solve-space');
      }
    },
    'return-home': {
      id: 'return-home', page: 'time-limit', prefer: ['bottom', 'right', 'left', 'top'],
      targets: () => pick('.site-navigation [data-nav=home]')
    },
    quests: {
      id: 'quests', page: 'home', prefer: ['right', 'bottom', 'left', 'top'],
      enter: () => {
        const q = questPanel();
        if (q) {questWasOpen = q.open; q.open = true;}
      },
      leave: () => {
        const q = questPanel();
        if (q && !questWasOpen) q.open = false;
      },
      targets: () => pick('#quest-panel')
    },
    fashion: {
      id: 'fashion', page: 'home', prefer: ['bottom', 'left', 'right', 'top'],
      targets: () => pick('.site-navigation [data-nav=board]', '.site-navigation .fashion-nav')
    },
    'shop-overview': {
      id: 'shop-overview', page: 'home', inShop: true, prefer: ['top', 'bottom', 'right', 'left'],
      enter: () => {ensureShopOpen(); selectShopTab('skins');},
      targets: () => pick('#shop-tabs')
    },
    'shop-season': {
      id: 'shop-season', page: 'home', inShop: true, prefer: ['top', 'bottom', 'left', 'right'],
      enter: () => {ensureShopOpen(); selectShopTab('season');},
      targets: () => {
        const tab = pick('#shop-tabs [data-tab="season"]');
        const panel = pick('#shop-content .shop-season-progress');
        return panel.length ? panel : tab;
      }
    }
  };

  let root: HTMLElement, dim: HTMLElement, ring: HTMLElement, blockers: HTMLElement[], card: HTMLElement;
  let arrow: SVGSVGElement, arrowPath: SVGPathElement, gradient: SVGLinearGradientElement;
  let countEl: HTMLElement, titleEl: HTMLElement, bodyEl: HTMLElement, rowsEl: HTMLElement, hintEl: HTMLElement, dotsEl: HTMLElement;
  let skipButton: HTMLButtonElement, backButton: HTMLButtonElement, nextButton: HTMLButtonElement;
  let miniRoot: HTMLElement | null = null;
  let miniCleanup: (() => void) | undefined;
  let built = false, isOpen = false, paused = false, disposed = false;
  let currentId: StepId = 'cube';
  let frame = 0, settle = 0, autoTimer = 0;
  let previousFocus: HTMLElement | null = null;
  let resizeObserver: ResizeObserver | undefined, dialogObserver: MutationObserver | undefined;

  const dismissMiniTip = (): void => {
    miniCleanup?.();
    miniCleanup = undefined;
    miniRoot?.remove();
    miniRoot = null;
  };

  const attachRoot = (inShop: boolean): void => {
    const dialog = shopDialog();
    const host = inShop && dialog?.open ? dialog : document.body;
    if (root.parentElement !== host) host.append(root);
  };

  const build = (): void => {
    root = html('div', 'ob-root'); root.id = 'onboarding-tour'; root.hidden = true;
    dim = html('div', 'ob-dim'); ring = html('div', 'ob-ring');
    blockers = (['top', 'right', 'bottom', 'left'] as const).map(side => html('div', `ob-blocker ob-blocker--${side}`));
    arrow = svg('svg', {class: 'ob-arrow', 'aria-hidden': 'true', focusable: 'false'});
    const defs = svg('defs');
    gradient = svg('linearGradient', {id: 'ob-arrow-gradient', gradientUnits: 'userSpaceOnUse'});
    gradient.append(svg('stop', {offset: '0', 'stop-color': '#2dd4bf'}), svg('stop', {offset: '1', 'stop-color': '#f59e0b'}));
    const head = svg('marker', {id: 'ob-arrow-head', viewBox: '0 0 10 10', refX: '7.5', refY: '5', markerWidth: '9', markerHeight: '9', orient: 'auto'});
    head.append(svg('path', {class: 'ob-arrow-head', d: 'M1.5 1.5 L8.5 5 L1.5 8.5'}));
    defs.append(gradient, head);
    arrowPath = svg('path', {class: 'ob-arrow-path', 'marker-end': 'url(#ob-arrow-head)'});
    arrow.append(defs, arrowPath);

    card = html('section', 'ob-card'); card.tabIndex = -1;
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'false'); card.setAttribute('aria-label', text.label);
    const meta = html('div', 'ob-meta');
    countEl = html('span', 'ob-count'); skipButton = html('button', 'ob-skip', text.skip); skipButton.type = 'button';
    meta.append(countEl, skipButton);
    titleEl = html('h2', 'ob-title'); titleEl.id = 'ob-title'; bodyEl = html('p', 'ob-body'); bodyEl.id = 'ob-body';
    rowsEl = html('div', 'ob-rows'); hintEl = html('p', 'ob-hint');
    card.setAttribute('aria-labelledby', 'ob-title'); card.setAttribute('aria-describedby', 'ob-body');
    const footer = html('div', 'ob-footer');
    dotsEl = html('span', 'ob-dots'); dotsEl.setAttribute('aria-hidden', 'true');
    const buttons = html('div', 'ob-buttons');
    backButton = html('button', 'ob-back', text.back); backButton.type = 'button';
    nextButton = html('button', 'ob-next', text.next); nextButton.type = 'button';
    buttons.append(backButton, nextButton);
    footer.append(dotsEl, buttons);
    card.append(meta, titleEl, bodyEl, rowsEl, hintEl, footer);
    root.append(dim, ...blockers, ring, arrow, card);
    document.body.append(root);
    skipButton.addEventListener('click', () => close(true));
    backButton.addEventListener('click', () => go(-1));
    nextButton.addEventListener('click', () => go(1));
    built = true;
  };

  /** Pop-up nhỏ hậu hướng dẫn + mũi tên cong nhỏ chỉ vào tab Kho skin (không khóa màn hình). */
  const showInventoryMiniTip = (): void => {
    dismissMiniTip();
    const dialog = shopDialog();
    const invBtn = document.querySelector<HTMLButtonElement>('#shop-tabs [data-tab="inventory"]');
    if (!dialog?.open || !invBtn) return;

    const wrap = html('div', 'ob-mini-root'); wrap.id = 'onboarding-inventory-tip';
    const miniArrow = svg('svg', {class: 'ob-mini-arrow', 'aria-hidden': 'true', focusable: 'false'});
    const defs = svg('defs');
    const grad = svg('linearGradient', {id: 'ob-mini-grad', gradientUnits: 'userSpaceOnUse'});
    grad.append(svg('stop', {offset: '0', 'stop-color': '#2dd4bf'}), svg('stop', {offset: '1', 'stop-color': '#f59e0b'}));
    const head = svg('marker', {id: 'ob-mini-head', viewBox: '0 0 10 10', refX: '7.5', refY: '5', markerWidth: '8', markerHeight: '8', orient: 'auto'});
    head.append(svg('path', {class: 'ob-arrow-head', d: 'M1.5 1.5 L8.5 5 L1.5 8.5'}));
    defs.append(grad, head);
    const path = svg('path', {class: 'ob-arrow-path', 'marker-end': 'url(#ob-mini-head)'});
    miniArrow.append(defs, path);

    const tip = html('aside', 'ob-mini-card');
    tip.setAttribute('role', 'status');
    const top = html('div', 'ob-mini-head');
    const dismiss = html('button', 'ob-mini-close', text.miniDismiss); dismiss.type = 'button';
    top.append(html('strong', 'ob-mini-title', text.miniTitle), dismiss);
    tip.append(top, html('p', 'ob-mini-body', text.miniBody));
    wrap.append(miniArrow, tip);
    dialog.append(wrap);
    miniRoot = wrap;

    const positionMini = (): void => {
      const target = document.querySelector<HTMLButtonElement>('#shop-tabs [data-tab="inventory"]');
      if (!target || !dialog.open) {dismissMiniTip(); return;}
      const r = target.getBoundingClientRect();
      const vw = document.documentElement.clientWidth, vh = window.innerHeight;
      const w = Math.min(264, vw - MARGIN * 2);
      tip.style.width = w + 'px';
      const h = tip.offsetHeight;
      const left = clamp(r.right - w, MARGIN, vw - MARGIN - w);
      const topY = Math.max(MARGIN, r.top - 40 - h);
      tip.style.left = left + 'px';
      tip.style.top = topY + 'px';
      const sx = clamp(r.left + r.width / 2, left + 18, left + w - 18);
      const sy = topY + h;
      const tx = r.left + r.width / 2;
      const ty = Math.min(vh - 4, r.top - 4);
      const cx = (sx + tx) / 2 - 14;
      const cy = (sy + ty) / 2;
      path.setAttribute('d', `M${sx.toFixed(1)} ${sy.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`);
      grad.setAttribute('x1', sx.toFixed(1)); grad.setAttribute('y1', sy.toFixed(1));
      grad.setAttribute('x2', tx.toFixed(1)); grad.setAttribute('y2', ty.toFixed(1));
    };

    const onTabClick = (event: Event): void => {
      if (event.target instanceof Element && event.target.closest('#shop-tabs [data-tab="inventory"]')) dismissMiniTip();
    };
    const onEsc = (event: KeyboardEvent): void => {if (event.key === 'Escape') dismissMiniTip();};
    const onDialogClose = (): void => dismissMiniTip();
    dismiss.addEventListener('click', dismissMiniTip);
    dialog.addEventListener('click', onTabClick, true);
    dialog.addEventListener('close', onDialogClose);
    window.addEventListener('resize', positionMini);
    window.addEventListener('keydown', onEsc);
    miniCleanup = () => {
      dismiss.removeEventListener('click', dismissMiniTip);
      dialog.removeEventListener('click', onTabClick, true);
      dialog.removeEventListener('close', onDialogClose);
      window.removeEventListener('resize', positionMini);
      window.removeEventListener('keydown', onEsc);
    };
    positionMini();
  };

  const targetBox = (step: Step): Box | undefined => {
    let box: Box | undefined;
    for (const element of step.targets()) {
      const r = element.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      box = box
        ? {left: Math.min(box.left, r.left), top: Math.min(box.top, r.top), right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom)}
        : {left: r.left, top: r.top, right: r.right, bottom: r.bottom};
    }
    return box;
  };

  const measure = (width: number, maxHeight: number): {width: number; height: number} | undefined => {
    card.style.width = width + 'px';
    card.classList.remove('ob-card--compact');
    let height = card.offsetHeight;
    if (height > maxHeight) {card.classList.add('ob-card--compact'); height = card.offsetHeight;}
    return height <= maxHeight ? {width: card.offsetWidth, height} : undefined;
  };

  const choosePlacement = (hole: Box, vw: number, vh: number, step: Step): Placement => {
    const maxWidth = Math.min(MAX_CARD, vw - MARGIN * 2);
    const sides: Side[] = [...step.prefer, ...(['right', 'left', 'bottom', 'top'] as Side[]).filter(side => !step.prefer.includes(side))];
    const space: Record<Side, number> = {
      left: hole.left - MARGIN, right: vw - hole.right - MARGIN, top: hole.top - MARGIN, bottom: vh - hole.bottom - MARGIN
    };
    const cx = (hole.left + hole.right) / 2, cy = (hole.top + hole.bottom) / 2;
    for (const gap of [GAP, MIN_GAP]) {
      for (const side of sides) {
        const horizontal = side === 'left' || side === 'right';
        const room = space[side] - gap;
        if (room < (horizontal ? MIN_CARD : MIN_ROOM)) continue;
        const size = measure(horizontal ? Math.min(maxWidth, room) : maxWidth, horizontal ? vh - MARGIN * 2 : room);
        if (!size) continue;
        const left = clamp(
          side === 'right' ? hole.right + gap : side === 'left' ? hole.left - gap - size.width : cx - size.width / 2,
          MARGIN,
          Math.max(MARGIN, vw - MARGIN - size.width)
        );
        const top = clamp(
          side === 'bottom' ? hole.bottom + gap : side === 'top' ? hole.top - gap - size.height : cy - size.height / 2,
          MARGIN,
          Math.max(MARGIN, vh - MARGIN - size.height)
        );
        return {side, gap, left, top, ...size};
      }
    }
    const size = measure(maxWidth, vh - MARGIN * 2) ?? {width: card.offsetWidth, height: card.offsetHeight};
    const below = vh - hole.bottom >= hole.top;
    return {
      side: 'dock', gap: 0, width: size.width, height: size.height,
      left: clamp((vw - size.width) / 2, MARGIN, Math.max(MARGIN, vw - MARGIN - size.width)),
      top: below ? Math.max(MARGIN, vh - MARGIN - size.height) : MARGIN
    };
  };

  const drawArrow = (placed: Placement, hole: Box, vw: number, vh: number): void => {
    if (placed.side === 'dock' || placed.gap < MIN_GAP) {arrow.classList.remove('ob-arrow--on'); return;}
    const cardBox: Box = {left: placed.left, top: placed.top, right: placed.left + placed.width, bottom: placed.top + placed.height};
    const hx = (hole.left + hole.right) / 2, hy = (hole.top + hole.bottom) / 2;
    const inset = clamp(Math.min(hole.right - hole.left, hole.bottom - hole.top) / 4, 6, 14);
    let sx: number, sy: number, tx: number, ty: number;
    if (placed.side === 'right' || placed.side === 'left') {
      sy = clamp(hy, cardBox.top + 18, cardBox.bottom - 18); ty = clamp(sy, hole.top + inset, hole.bottom - inset);
      sx = placed.side === 'right' ? cardBox.left : cardBox.right;
      tx = placed.side === 'right' ? hole.right - inset : hole.left + inset;
    } else {
      sx = clamp(hx, cardBox.left + 18, cardBox.right - 18); tx = clamp(sx, hole.left + inset, hole.right - inset);
      sy = placed.side === 'bottom' ? cardBox.top : cardBox.bottom;
      ty = placed.side === 'bottom' ? hole.bottom - inset : hole.top + inset;
    }
    const dx = tx - sx, dy = ty - sy, length = Math.hypot(dx, dy) || 1;
    const bulge = clamp(length * 0.32, 12, 46);
    const mx = (sx + tx) / 2, my = (sy + ty) / 2, px = -dy / length, py = dx / length;
    const a = {x: mx + px * bulge, y: my + py * bulge}, b = {x: mx - px * bulge, y: my - py * bulge};
    const center = {x: vw / 2, y: vh / 2};
    const control = Math.hypot(a.x - center.x, a.y - center.y) <= Math.hypot(b.x - center.x, b.y - center.y) ? a : b;
    arrowPath.setAttribute('d', `M${sx.toFixed(1)} ${sy.toFixed(1)} Q${control.x.toFixed(1)} ${control.y.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`);
    gradient.setAttribute('x1', sx.toFixed(1)); gradient.setAttribute('y1', sy.toFixed(1));
    gradient.setAttribute('x2', tx.toFixed(1)); gradient.setAttribute('y2', ty.toFixed(1));
    arrow.classList.add('ob-arrow--on');
  };

  const layout = (): void => {
    frame = 0;
    if (!isOpen || paused) return;
    const step = steps[currentId];
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const box = targetBox(step);
    const hole: Box = box
      ? {left: Math.max(0, box.left - PAD), top: Math.max(0, box.top - PAD), right: Math.min(vw, box.right + PAD), bottom: Math.min(vh, box.bottom + PAD)}
      : {left: vw / 2, top: vh / 2, right: vw / 2, bottom: vh / 2};
    place(dim, hole); place(ring, hole);
    ring.hidden = dim.hidden = !box;
    const [top, right, bottom, left] = blockers as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    place(top, {left: 0, top: 0, right: vw, bottom: hole.top});
    place(bottom, {left: 0, top: hole.bottom, right: vw, bottom: vh});
    place(left, {left: 0, top: hole.top, right: hole.left, bottom: hole.bottom});
    place(right, {left: hole.right, top: hole.top, right: vw, bottom: hole.bottom});
    card.style.maxHeight = (vh - MARGIN * 2) + 'px';
    const placed = choosePlacement(hole, vw, vh, step);
    card.style.width = placed.width + 'px';
    card.style.left = placed.left + 'px'; card.style.top = placed.top + 'px';
    card.dataset.side = placed.side;
    if (box) drawArrow(placed, hole, vw, vh); else arrow.classList.remove('ob-arrow--on');
  };
  const schedule = (): void => {if (!frame && isOpen) frame = requestAnimationFrame(layout);};

  const observe = (step: Step): void => {
    resizeObserver?.disconnect();
    resizeObserver ??= new ResizeObserver(schedule);
    resizeObserver.observe(document.body);
    for (const element of step.targets()) resizeObserver.observe(element);
  };

  const show = (nextId: StepId): void => {
    const prev = steps[currentId];
    const next = steps[nextId];
    if (next.page !== page) {
      writeSessionStep(nextId);
      location.assign(pageUrl(next.page === 'time-limit' ? '/time-limit.html' : '/'));
      return;
    }
    if (prev && prev.id !== nextId) prev.leave?.();
    if (prev?.inShop && !next.inShop) {
      const dialog = shopDialog();
      if (dialog?.open) dialog.close();
    }
    currentId = nextId;
    writeSessionStep(nextId);
    next.enter?.();
    attachRoot(Boolean(next.inShop));

    const idx = STEP_ORDER.indexOf(nextId);
    const total = STEP_ORDER.length;
    const copy = text.steps[nextId];
    const last = idx === total - 1;
    countEl.textContent = `${idx + 1}/${total}`;
    titleEl.textContent = copy.title;
    bodyEl.textContent = copy.body;
    const currentDevice: Device = coarse.matches ? 'mobile' : 'pc';
    rowsEl.replaceChildren(...copy.rows.map(row => {
      const node = html('p', row.device === currentDevice ? 'ob-row ob-row--current' : 'ob-row');
      node.append(html('span', 'ob-device', row.device === 'pc' ? text.pc : text.mobile), html('span', 'ob-row-text', row.text));
      return node;
    }));
    rowsEl.hidden = copy.rows.length === 0;
    hintEl.textContent = copy.hint ?? ''; hintEl.hidden = !copy.hint;
    dotsEl.replaceChildren(...STEP_ORDER.map((_, i) => html('span', i === idx ? 'ob-dot ob-dot--on' : 'ob-dot')));
    backButton.disabled = idx === 0;
    nextButton.textContent = last ? text.done : text.next;
    card.dataset.step = nextId;
    arrow.classList.remove('ob-arrow--on');
    observe(next);

    const box = targetBox(next);
    const vh = window.innerHeight;
    if (!next.inShop && box && (box.top < MARGIN || box.bottom > vh - MARGIN)) {
      next.targets()[0]?.scrollIntoView({block: 'center', inline: 'nearest', behavior: 'auto'});
    }
    syncPause();
    card.focus({preventScroll: true});
    layout();
    clearTimeout(settle);
    settle = window.setTimeout(schedule, 150);
  };

  const go = (delta: -1 | 1): void => {
    const idx = STEP_ORDER.indexOf(currentId);
    const targetIdx = idx + delta;
    if (targetIdx < 0) return;
    if (targetIdx >= STEP_ORDER.length) {
      close(false);
      showInventoryMiniTip();
      return;
    }
    show(STEP_ORDER[targetIdx]!);
  };

  const syncPause = (): void => {
    const step = steps[currentId];
    const openDialogs = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')];
    const blocked = openDialogs.some(dialog => !(step.inShop && dialog.id === 'shop-dialog'));
    if (blocked === paused) return;
    paused = blocked;
    root.dataset.paused = String(blocked);
    if (!blocked) {attachRoot(Boolean(step.inShop)); schedule(); card.focus({preventScroll: true});}
  };

  const focusable = (): HTMLElement[] => [...card.querySelectorAll<HTMLElement>('button:not(:disabled)')];
  const onKey = (event: KeyboardEvent): void => {
    if (paused || event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key !== 'Tab') return;
    const items = focusable(), first = items[0], last = items[items.length - 1];
    if (!first || !last) return;
    const current = document.activeElement;
    if (current === card || !card.contains(current)) {event.preventDefault(); (event.shiftKey ? last : first).focus(); return;}
    if (event.shiftKey && current === first) {event.preventDefault(); last.focus();}
    else if (!event.shiftKey && current === last) {event.preventDefault(); first.focus();}
  };
  const onModesToggle = (): void => {
    if (currentId === 'modes') observe(steps.modes);
    schedule();
  };
  const onDocClick = (event: MouseEvent): void => {
    if (!isOpen || !(event.target instanceof Element)) return;
    // Bấm Time Limit trong bước 3 → lưu bước 4 để tự tiếp tục khi trang mới mở.
    if (currentId === 'modes' && event.target.closest('.mode-options a[href*="time-limit"]')) {
      writeSessionStep('time-limit');
      return;
    }
    // Bấm Trang chủ ở bước 5 → lưu bước 6 để tự tiếp tục khi quay về /.
    if (currentId === 'return-home' && event.target.closest('.site-navigation [data-nav=home]')) {
      writeSessionStep('quests');
      return;
    }
    // Bấm Thời trang ở bước 7 → chuyển thẳng sang bước 8 trong Cửa hàng.
    if (currentId === 'fashion' && event.target.closest('#shop-open')) {
      window.setTimeout(() => {if (isOpen && currentId === 'fashion' && shopDialog()?.open) show('shop-overview');}, 60);
    }
  };
  const onShopClose = (): void => {
    if (isOpen && steps[currentId].inShop) close(true);
  };

  const open = (startId: StepId = page === 'time-limit' ? 'time-limit' : 'cube'): boolean => {
    if (disposed) return false;
    dismissMiniTip();
    if (!built) build();
    markSeen(key);
    const alreadyOpen = isOpen;
    isOpen = true; paused = false; root.dataset.paused = 'false';
    if (!alreadyOpen) {
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      root.hidden = false;
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', schedule);
      window.addEventListener('scroll', schedule, {capture: true, passive: true});
      document.addEventListener('click', onDocClick, true);
      modes()?.addEventListener('toggle', onModesToggle);
      shopDialog()?.addEventListener('close', onShopClose);
      dialogObserver = new MutationObserver(syncPause);
      for (const dialog of document.querySelectorAll('dialog')) dialogObserver.observe(dialog, {attributes: true, attributeFilter: ['open']});
    }
    root.classList.add('ob-instant');
    show(startId);
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('ob-instant')));
    return true;
  };

  function close(clearShop = false, clearSession = true): void {
    if (!isOpen) return;
    isOpen = false;
    const step = steps[currentId];
    step.leave?.();
    if (clearSession) writeSessionStep(null);
    root.hidden = true;
    attachRoot(false);
    if (clearShop && step.inShop && shopDialog()?.open) shopDialog()?.close();
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('scroll', schedule, true);
    document.removeEventListener('click', onDocClick, true);
    modes()?.removeEventListener('toggle', onModesToggle);
    shopDialog()?.removeEventListener('close', onShopClose);
    dialogObserver?.disconnect(); dialogObserver = undefined;
    resizeObserver?.disconnect();
    cancelAnimationFrame(frame); frame = 0; clearTimeout(settle);
    if (previousFocus?.isConnected && previousFocus !== document.body) previousFocus.focus({preventScroll: true});
    previousFocus = null;
  }

  const onOpenRequest = (event: Event): void => {
    if (page !== 'home') return;
    event.preventDefault();
    open('cube');
  };
  window.addEventListener(OPEN_TOUR_EVENT, onOpenRequest);

  const params = new URLSearchParams(location.search);
  const resumed = readSessionStep();
  if (resumed && steps[resumed].page === page) {
    autoTimer = window.setTimeout(() => open(resumed), 250);
  } else if (page === 'home' && params.get('tour') === '1') {
    writeSessionStep(null);
    params.delete('tour');
    const query = params.toString();
    history.replaceState(history.state, '', location.pathname + (query ? '?' + query : '') + location.hash);
    autoTimer = window.setTimeout(() => open('cube'), 250);
  } else if (page === 'home' && !navigator.webdriver && !wasSeen(key) && !params.has('panel') && !params.has('inventory')) {
    autoTimer = window.setTimeout(() => {
      if (disposed || document.querySelector('dialog[open]') || !markSeen(key)) return;
      open('cube');
    }, 700);
  }

  return {
    open,
    dispose(): void {
      disposed = true;
      clearTimeout(autoTimer);
      dismissMiniTip();
      close(false, false);
      window.removeEventListener(OPEN_TOUR_EVENT, onOpenRequest);
      if (built) root.remove();
    }
  };
}
