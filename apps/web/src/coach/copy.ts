import { moveHtmCost, parseMove } from '@rubik/engine';
import type { Evidence, Method, ReasonId, VerifiedStep } from './protocol';

export type CoachLang = 'vi' | 'en';

const LANG_KEY = 'rubik.language';

export function readCoachLang(): CoachLang {
  try {
    const requested = new URLSearchParams(location.search).get('lang');
    if (requested === 'en' || requested === 'vi') return requested;
  } catch { /* Non-browser test environments fall back to storage/default. */ }
  try {
    return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'vi';
  } catch {
    return 'vi';
  }
}

export function saveCoachLang(lang: CoachLang): void {
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* Keep in-memory selection. */ }
}

const COLORS: Record<CoachLang, readonly string[]> = {
  vi: ['trắng', 'đỏ', 'lục', 'vàng', 'cam', 'xanh dương'],
  en: ['white', 'red', 'green', 'yellow', 'orange', 'blue'],
};

const FACES: Record<CoachLang, readonly string[]> = {
  vi: ['mặt trên (U)', 'mặt phải (R)', 'mặt trước (F)', 'mặt dưới (D)', 'mặt trái (L)', 'mặt sau (B)'],
  en: ['top face (U)', 'right face (R)', 'front face (F)', 'bottom face (D)', 'left face (L)', 'back face (B)'],
};

const FACE_CODE = 'URFDLB';

export function colorName(color: number, lang: CoachLang): string {
  return COLORS[lang][color] ?? String(color);
}

export function pieceName(colors: readonly number[], lang: CoachLang): string {
  return colors.map(c => colorName(c, lang)).join('–');
}

export function edgeCodeToName(code: string, lang: CoachLang): string {
  const names = [...code].map(ch => {
    const idx = FACE_CODE.indexOf(ch);
    return idx >= 0 ? colorName(idx, lang) : ch;
  });
  return names.join('–');
}

export function stickerFaceName(index: number, lang: CoachLang): string {
  const face = Math.floor(index / 9);
  return FACES[lang][face] ?? '';
}

export function formatKeyHint(viewMoveStr: string, lang: CoachLang): string {
  const match = viewMoveStr.match(/^(\d+)?([URFDLBMESxyz])(w)?(['2])?$/);
  if (!match) return viewMoveStr;
  const [, , symbol, , suffix = ''] = match;
  if (suffix === "'") return `Shift + ${symbol}`;
  if (suffix === '2') return `Alt + ${symbol}`;
  return lang === 'vi' ? `Phím ${symbol}` : `Key ${symbol}`;
}

export function stepHtm(moves: readonly string[]): number {
  return moves.reduce((sum, move) => sum + moveHtmCost(parseMove(move, 3), 3), 0);
}

function findPiece(evidence: Evidence, role: 'target' | 'borrowed' | 'blocker'): number[] | undefined {
  return evidence.pieces.find(p => p.role === role)?.colors;
}

export function explainEvidence(evidence: Evidence, lang: CoachLang): string {
  const target = findPiece(evidence, 'target');
  const borrowed = findPiece(evidence, 'borrowed');
  const tName = target ? pieceName(target, lang) : (lang === 'vi' ? 'cạnh đích' : 'target edge');
  const bName = borrowed ? pieceName(borrowed, lang) : (lang === 'vi' ? 'cạnh đã ghép' : 'solved edge');

  const templates: Record<ReasonId, () => string> = {
    direct_insert: () => lang === 'vi'
      ? `Một nước xoay đưa thẳng cạnh ${tName} về đúng vị trí và khớp tâm.`
      : `A single turn inserts the ${tName} edge directly into its aligned slot.`,
    setup_to_layer: () => lang === 'vi'
      ? `Cạnh ${tName} đang kẹt ở tầng bên; bước đầu đẩy nó ra tầng tự do để dễ căn tâm rồi chèn.`
      : `The ${tName} edge is trapped in a side slot; the first turn frees it to the open layer before insertion.`,
    align_then_insert: () => lang === 'vi'
      ? `Xoay căn màu bên hông của cạnh ${tName} khớp với tâm trước, sau đó đưa thẳng về khe đích.`
      : `Align the side color of the ${tName} edge with its center first, then insert it cleanly.`,
    borrow_and_restore: () => lang === 'vi'
      ? `Tạm mượn đường qua cạnh ${bName} đã ghép để đưa cạnh ${tName} vào, rồi trả ngay cạnh ${bName} về chỗ cũ.`
      : `Temporarily move the solved ${bName} edge aside to place ${tName}, then immediately restore ${bName}.`,
    flip_in_place: () => lang === 'vi'
      ? `Cạnh ${tName} đã đứng đúng khe nhưng ngược màu; đẩy ra cạnh bên để lật lại chiều rồi đưa về đích.`
      : `The ${tName} edge is in the right slot but flipped; kick it out to reorient it and reinsert.`,
  };
  return templates[evidence.reason]();
}

export function explainStep(step: VerifiedStep, lang: CoachLang): string[] {
  const lines = step.evidence.map(item => explainEvidence(item, lang));
  if (!lines.length) {
    const focus = step.focus[0];
    if (focus) {
      const name = pieceName(focus.colors, lang);
      const fromFace = stickerFaceName(focus.from[0]!, lang);
      const toFace = stickerFaceName(focus.to[0]!, lang);
      lines.push(lang === 'vi'
        ? `Đưa cạnh ${name} từ ${fromFace} về đúng vị trí ở ${toFace}.`
        : `Move the ${name} edge from ${fromFace} to its solved slot on ${toFace}.`);
    }
  }
  if (step.preserved.length) {
    const kept = step.preserved.map(id => edgeCodeToName(id, lang)).join(', ');
    lines.push(lang === 'vi'
      ? `Bảo toàn ${step.preserved.length} cạnh đã khớp: ${kept}.`
      : `Preserves ${step.preserved.length} solved edge(s): ${kept}.`);
  }
  return lines;
}

export interface ComparisonSummary {
  primaryMoves: string;
  primaryHtm: number;
  primaryPreserved: string;
  altMoves?: string;
  altHtm?: number;
  altPreserved?: string;
}

export function summarizeComparison(step: VerifiedStep, alt: VerifiedStep | undefined, lang: CoachLang): ComparisonSummary {
  const formatPreserved = (ids: string[]) => ids.length
    ? ids.map(id => edgeCodeToName(id, lang)).join(', ')
    : (lang === 'vi' ? 'Chưa có cạnh cũ' : 'None yet');
  const summary: ComparisonSummary = {
    primaryMoves: step.moves.join(' '),
    primaryHtm: stepHtm(step.moves),
    primaryPreserved: formatPreserved(step.preserved),
  };
  if (alt) {
    summary.altMoves = alt.moves.join(' ');
    summary.altHtm = stepHtm(alt.moves);
    summary.altPreserved = formatPreserved(alt.preserved);
  }
  return summary;
}

export interface LessonTrack {
  id: string;
  method: Method;
  active: boolean;
  title: Record<CoachLang, string>;
  subtitle: Record<CoachLang, string>;
}

export const LEARNING_TRACKS: readonly LessonTrack[] = [
  {
    id: 'beginner-cross',
    method: 'beginner',
    active: true,
    title: { vi: 'Beginner · Cross trắng (trên U)', en: 'Beginner · White Cross (top U)' },
    subtitle: { vi: 'Ghép từng cạnh trắng khớp tâm bên hông', en: 'Place each white edge aligned with side centers' },
  },
  {
    id: 'cfop-cross',
    method: 'cfop',
    active: true,
    title: { vi: 'CFOP · Cross trắng (đáy D)', en: 'CFOP · White Cross (bottom D)' },
    subtitle: { vi: 'Giải dấu cộng trắng ở mặt đáy chuẩn tốc độ', en: 'Build the white cross on the bottom face' },
  },
  {
    id: 'beginner-full',
    method: 'beginner',
    active: false,
    title: { vi: 'Beginner · Tầng 1, Tầng 2 & Tầng cuối', en: 'Beginner · First Layer, F2L & Last Layer' },
    subtitle: { vi: 'Mốc 2 · Đang phát triển', en: 'Milestone 2 · Coming next' },
  },
  {
    id: 'cfop-full',
    method: 'cfop',
    active: false,
    title: { vi: 'CFOP · F2L, OLL & PLL', en: 'CFOP · F2L, OLL & PLL' },
    subtitle: { vi: 'Mốc 3 · Sau hoàn thiện Beginner', en: 'Milestone 3 · Planned after Beginner' },
  },
];

export const UI_COPY = {
  vi: {
    pageTitle: 'AI Coach · Learning Hub · Rubik Lab',
    homeAria: 'Về trang chủ Rubik Lab',
    hubTitle: 'Learning Hub',
    milestoneBadge: 'Mốc 1 · Cross 3×3',
    localBadge: 'Chạy cục bộ · 0 request',
    langSwitch: 'EN',
    langSwitchAria: 'Chuyển sang tiếng Anh',
    legendTargetPiece: 'Viên cần tìm',
    legendTargetSlot: 'Vị trí đích',
    orbitDesktop: 'Kéo chuột trái để xoay lớp · Chuột phải để đổi góc nhìn',
    orbitMobile: 'Vuốt trên khối để xoay lớp · Vuốt nền để đổi góc',
    viewTurnPrefix: 'Đổi góc nhìn',
    hubSummary: 'Lộ trình học (Learning Hub)',
    activeTag: 'Đang mở',
    soonTag: 'Sắp ra mắt',
    methodLabel: 'Phương pháp',
    methodBeginner: 'Beginner (Trắng U)',
    methodCfop: 'CFOP (Trắng D)',
    switchMethodPrompt: 'Bạn muốn đổi phương pháp theo cách nào?',
    switchKeepState: 'Giữ thế hiện tại',
    switchResetScramble: 'Quay về đầu scramble',
    startSourcePrompt: 'Bạn mang sang một thế đang xoay dở từ trang chủ:',
    startFromScramble: 'Từ đầu scramble',
    startFromCurrent: 'Từ thế hiện tại',
    scrambleLabel: 'Đề luyện tập',
    newScramble: 'Đề mới',
    presetRd: 'Ví dụ R D',
    presetFd: 'Ví dụ F D',
    selfPracticeBanner: 'Chế độ tự luyện (ẩn gợi ý) — Tự giải Cross, chỉ bật trợ giúp khi cần.',
    assistTitle: 'Mức trợ giúp (chủ động mở)',
    level0: 'Tự thử',
    level1: '1. Tìm viên',
    level2: '2. Chỉ nước',
    level3: '3. Làm mẫu',
    stopDemo: 'Dừng làm mẫu',
    peekOpen: 'Nhìn gần viên khuất',
    peekBack: 'Trả góc nhìn cũ',
    whyBtn: 'Vì sao?',
    altBtn: 'Cách khác',
    altBtnCount: (index: number, total: number) => `Cách khác (${index}/${total})`,
    undoBtn: 'Hoàn tác',
    restartBtn: 'Làm lại từ đầu',
    clearProgressBtn: 'Xóa tiến độ Coach',
    clearProgressDone: 'Đã xóa riêng tiến độ AI Coach trên thiết bị.',
    clearProgressFailed: 'Chưa xóa được tiến độ AI Coach trên thiết bị (bộ nhớ đang bị chặn hoặc lỗi).',
    stepSuggested: 'Nước gợi ý',
    stepLastMove: 'Vừa xoay',
    stepCluster: 'Cụm nước cho cạnh này',
    keyHintWaiting: 'Tự thử',
    keyHintDone: 'Hoàn tất',
    statusAnalyzing: 'Đang phân tích thế khối trên thiết bị…',
    statusReadyLevel0: 'Hãy tự tìm và ghép cạnh trắng tiếp theo, hoặc mở Mức 1 nếu cần gợi ý.',
    statusReadyLevel1: (edge: string) => `Hãy tìm cạnh ${edge} (viền xanh ngọc) và đưa về khe đích (viền vàng).`,
    statusReadyLevel2: (edge: string, moves: string) => `Cạnh ${edge}: thực hiện ${moves}.`,
    statusGoalReached: 'Đã hoàn thành dấu cộng trắng! Kiểm tra lại cả 4 cặp màu bên hông khớp tâm.',
    statusSolved: 'Tuyệt vời! Toàn bộ khối Rubik 3×3 đã được giải hoàn chỉnh.',
    statusIndependentTag: 'Hoàn thành độc lập (không dùng gợi ý)!',
    statusAssistedTag: 'Hoàn thành bài Cross với trợ giúp.',
    tryNewBlindBtn: 'Thử tự làm scramble mới (ẩn gợi ý)',
    statusTimeout: 'Mình chưa tìm được cách phù hợp cho thế này. Bạn có thể thử lại hoặc tự xoay tiếp.',
    statusOfflineWorker: 'Cần kết nối mạng để tải bộ giải lần đầu. Các bài đã tải vẫn học ngoại tuyến bình thường.',
    statusInvalid: 'Lịch sử nạp vào không hợp lệ. Đã giữ nguyên trạng thái hiện tại.',
    statusUnsupported: 'Thế khối hiện tại chưa thuộc phạm vi hỗ trợ của bài học này.',
    retryBtn: 'Thử lại',
    altHeading: 'So sánh hai phương án (cùng thế khối)',
    altPrimary: 'Phương án chính',
    altSecondary: 'Phương án khác',
    altNone: 'Chưa tìm thấy cách khác tốt hơn hoặc khác biệt cho thế này.',
    altHtm: (n: number) => `${n} HTM`,
    altPreservedLabel: 'Bảo toàn',
    whyHeading: 'Giải thích nước xoay',
    storageTabOnly: 'IndexedDB đang bị chặn hoặc đầy — tiến độ đang lưu tạm trong tab này (xóa trình duyệt hoặc đổi thiết bị sẽ mất).',
    storageMemoryOnly: 'Không thể lưu vào IndexedDB hoặc bộ nhớ tab — bạn vẫn học bình thường nhưng F5 sẽ mất tiến độ.',
    storageSavedLocal: 'Tiến độ lưu cục bộ trên thiết bị (xóa dữ liệu trình duyệt hoặc đổi thiết bị có thể làm mất).',
    contextLost: 'Kết nối đồ họa 3D tạm mất. Đang chờ trình duyệt khôi phục…',
    scopeNotice: 'Mốc 1 hỗ trợ bài Cross trắng 3×3 (Beginner & CFOP). Các giai đoạn tiếp theo sẽ mở ở các mốc kế tiếp.',
  },
  en: {
    pageTitle: 'AI Coach · Learning Hub · Rubik Lab',
    homeAria: 'Back to Rubik Lab Home',
    hubTitle: 'Learning Hub',
    milestoneBadge: 'Milestone 1 · 3×3 Cross',
    localBadge: 'Local-first · 0 requests',
    langSwitch: 'VI',
    langSwitchAria: 'Switch to Vietnamese',
    legendTargetPiece: 'Target piece',
    legendTargetSlot: 'Target slot',
    orbitDesktop: 'Left-drag cube to turn a layer · Right-drag to orbit',
    orbitMobile: 'Swipe cube to turn a layer · Swipe background to orbit',
    viewTurnPrefix: 'View rotation',
    hubSummary: 'Learning Hub Roadmap',
    activeTag: 'Available',
    soonTag: 'Upcoming',
    methodLabel: 'Method',
    methodBeginner: 'Beginner (White U)',
    methodCfop: 'CFOP (White D)',
    switchMethodPrompt: 'How would you like to switch method?',
    switchKeepState: 'Keep current state',
    switchResetScramble: 'Restart scramble',
    startSourcePrompt: 'Imported an in-progress scramble from Home:',
    startFromScramble: 'From scramble start',
    startFromCurrent: 'From current state',
    scrambleLabel: 'Practice scramble',
    newScramble: 'New scramble',
    presetRd: 'Sample R D',
    presetFd: 'Sample F D',
    selfPracticeBanner: 'Self-practice mode (hints hidden) — Solve the Cross on your own; open help only if stuck.',
    assistTitle: 'Assistance level (on demand)',
    level0: 'Try solo',
    level1: '1. Find piece',
    level2: '2. Show move',
    level3: '3. Watch demo',
    stopDemo: 'Stop demo',
    peekOpen: 'Peek hidden piece',
    peekBack: 'Restore view',
    whyBtn: 'Why?',
    altBtn: 'Another way',
    altBtnCount: (index: number, total: number) => `Another way (${index}/${total})`,
    undoBtn: 'Undo',
    restartBtn: 'Restart',
    clearProgressBtn: 'Clear Coach progress',
    clearProgressDone: 'Cleared local AI Coach progress on this device.',
    clearProgressFailed: 'Could not clear local AI Coach progress (storage blocked or unavailable).',
    stepSuggested: 'Suggested move',
    stepLastMove: 'Last move',
    stepCluster: 'Moves for this edge',
    keyHintWaiting: 'Try solo',
    keyHintDone: 'Complete',
    statusAnalyzing: 'Analyzing cube state locally…',
    statusReadyLevel0: 'Find and place the next white edge on your own, or open Level 1 for a cue.',
    statusReadyLevel1: (edge: string) => `Locate the ${edge} edge (cyan ring) and bring it to its target slot (amber ring).`,
    statusReadyLevel2: (edge: string, moves: string) => `${edge} edge: apply ${moves}.`,
    statusGoalReached: 'White Cross complete! Verify all 4 side colors match their centers.',
    statusSolved: 'Awesome! The entire 3×3 cube is solved.',
    statusIndependentTag: 'Completed independently (no hints used)!',
    statusAssistedTag: 'Completed Cross with assistance.',
    tryNewBlindBtn: 'Try a new scramble solo (hints off)',
    statusTimeout: 'Could not find a suitable plan in time. You can retry or keep turning.',
    statusOfflineWorker: 'An internet connection is needed to load the solver once. Already-loaded lessons work offline.',
    statusInvalid: 'Invalid history payload. Kept your current cube state intact.',
    statusUnsupported: 'This cube state is outside the supported scope of this lesson.',
    retryBtn: 'Retry',
    altHeading: 'Compare two verified plans (same state)',
    altPrimary: 'Primary plan',
    altSecondary: 'Alternative',
    altNone: 'No distinct alternative plan was found for this state.',
    altHtm: (n: number) => `${n} HTM`,
    altPreservedLabel: 'Preserved',
    whyHeading: 'Why this move?',
    storageTabOnly: 'IndexedDB is blocked or full — progress is backed up in this tab only (clearing browser data or switching devices loses progress).',
    storageMemoryOnly: 'Both IndexedDB and tab storage are unavailable — you can still practice, but reloading will lose progress.',
    storageSavedLocal: 'Progress is stored locally on this device (clearing browser data or changing devices may remove it).',
    contextLost: '3D graphics context was temporarily lost. Waiting for browser recovery…',
    scopeNotice: 'Milestone 1 covers 3×3 White Cross (Beginner & CFOP). Later stages unlock in upcoming milestones.',
  },
} as const;
