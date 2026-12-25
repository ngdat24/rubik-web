import { moveHtmCost, parseMove } from '@rubik/engine';
import type { Evidence, F2LStep, ReasonId, VerifiedStep } from './protocol';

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

export function slotIdToName(id: string, lang: CoachLang): string {
  const pairPart = id.split(':')[1] ?? '';
  const colors = [...pairPart].map(ch => Number(ch)).filter(n => Number.isInteger(n) && n >= 0 && n < 6);
  return colors.length ? pieceName(colors, lang) : id;
}

export function f2lCaseLabel(caseType: string, lang: CoachLang): string {
  const map: Record<CoachLang, Record<string, string>> = {
    vi: {
      solved: 'Đã ghép',
      top_paired: 'Cặp sẵn tầng trên',
      top_separate: 'Tách rời tầng trên',
      corner_in_slot: 'Góc kẹt khe',
      edge_in_slot: 'Cạnh kẹt khe',
      corner_twisted: 'Góc xoắn tại khe',
      edge_flipped: 'Cạnh lật tại khe',
      both_misoriented: 'Cả hai lệch chiều',
      same_wrong_slot: 'Kẹt chung khe khác',
      split_slots: 'Mắc hai khe khác nhau',
      edge_in_cross: 'Cạnh rơi vào Cross',
    },
    en: {
      solved: 'Solved',
      top_paired: 'Paired on top',
      top_separate: 'Split on top',
      corner_in_slot: 'Corner in slot',
      edge_in_slot: 'Edge in slot',
      corner_twisted: 'Twisted corner',
      edge_flipped: 'Flipped edge',
      both_misoriented: 'Both misoriented',
      same_wrong_slot: 'Trapped in wrong slot',
      split_slots: 'Split across slots',
      edge_in_cross: 'Edge in Cross',
    },
  };
  return map[lang][caseType] ?? caseType;
}

export function explainF2LEvidence(
  entry: F2LStep['evidence'][number],
  moves: readonly string[],
  pairLabel: string,
  lang: CoachLang,
): string {
  const seq = moves.slice(entry.steps[0], entry.steps[1]).join(' ');
  const templates: Record<F2LStep['evidence'][number]['reason'], () => string> = {
    extract: () => lang === 'vi'
      ? `${seq} — Rút viên của cặp ${pairLabel} đang kẹt trong khe lên tầng trên để dễ ghép.`
      : `${seq} — Extract the trapped ${pairLabel} piece to the top layer so it can be paired.`,
    setup: () => lang === 'vi'
      ? `${seq} — Điều chỉnh vị trí góc và cạnh ${pairLabel} trên tầng trên để chuẩn bị ghép cặp.`
      : `${seq} — Reposition the ${pairLabel} corner and edge on the top layer to set up pairing.`,
    pair: () => lang === 'vi'
      ? `${seq} — Ghép góc và cạnh ${pairLabel} thành cặp đồng màu trên tầng trên.`
      : `${seq} — Pair the ${pairLabel} corner and edge cleanly on the top layer.`,
    align: () => lang === 'vi'
      ? `${seq} — Xoay tầng trên đưa cặp ${pairLabel} đã ghép vào đúng hướng chuẩn bị chèn.`
      : `${seq} — Align the paired ${pairLabel} block on the top layer above its target slot.`,
    insert: () => lang === 'vi'
      ? `${seq} — Chèn cặp ${pairLabel} vào khe đích và đóng khe, giữ nguyên Cross.`
      : `${seq} — Insert the ${pairLabel} pair into its target slot and close the slot, preserving the Cross.`,
  };
  return templates[entry.reason]();
}

export function explainF2LStep(step: F2LStep, lang: CoachLang): string[] {
  const pairLabel = slotIdToName(step.goal, lang);
  const lines = step.evidence.map(entry => explainF2LEvidence(entry, step.moves, pairLabel, lang));
  const keptPairs = step.preserved.filter(id => id !== 'cross').map(id => slotIdToName(id, lang));
  lines.push(lang === 'vi'
    ? (keptPairs.length
      ? `Bảo toàn Cross và ${keptPairs.length} khe đã giải: ${keptPairs.join(', ')}.`
      : 'Bảo toàn toàn bộ 4 cạnh Cross sau khi đóng khe.')
    : (keptPairs.length
      ? `Preserves the Cross and ${keptPairs.length} solved slot(s): ${keptPairs.join(', ')}.`
      : 'Preserves all 4 Cross edges after closing the slot.'));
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
  active: boolean;
  title: Record<CoachLang, string>;
  subtitle: Record<CoachLang, string>;
}

export const LEARNING_TRACKS: readonly LessonTrack[] = [
  {
    id: 'cfop-cross',
    active: true,
    title: { vi: 'CFOP · Cross trắng (đáy D)', en: 'CFOP · White Cross (bottom D)' },
    subtitle: { vi: 'Giải dấu cộng trắng ở mặt đáy chuẩn tốc độ', en: 'Build the white cross on the bottom face' },
  },
  {
    id: 'cfop-f2l',
    active: true,
    title: { vi: 'F2L · Học một cặp', en: 'F2L · Solve a pair' },
    subtitle: { vi: 'Chọn khe, ghép góc với cạnh ở tầng trên rồi chèn vào đúng khe', en: 'Pick a slot, pair corner and edge on top, then insert into the slot' },
  },
  {
    id: 'cfop-f2l-four',
    active: true,
    title: { vi: 'F2L · Bốn cặp (sau Cross)', en: 'F2L · All four pairs' },
    subtitle: { vi: 'Giải đủ 4 khe theo thứ tự tùy chọn, sửa khi lệch và luyện lại ca khó', en: 'Solve all 4 slots in any order, recover from deviations, and drill tough pairs' },
  },
  {
    id: 'cfop-oll',
    active: false,
    title: { vi: 'OLL · Định hướng tầng cuối', en: 'OLL · Orient the last layer' },
    subtitle: { vi: 'Đưa màu vàng lên trên theo hai bước', en: 'Turn all yellow stickers up in two steps' },
  },
  {
    id: 'cfop-pll',
    active: false,
    title: { vi: 'PLL · Hoán vị tầng cuối', en: 'PLL · Permute the last layer' },
    subtitle: { vi: 'Đổi chỗ các viên và chỉnh mặt U', en: 'Position the pieces and align the U face' },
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
    scopeNotice: 'Hiện có bài Cross trắng, F2L một cặp và F2L bốn cặp 3×3. OLL và PLL sẽ mở tiếp theo.',
    f2lMilestoneBadge: 'Mốc 2 · F2L một cặp',
    f2lFourMilestoneBadge: 'Mốc 2 · F2L bốn cặp',
    f2lHeading: 'F2L · Một cặp',
    f2lFourHeading: 'F2L · Bốn cặp',
    f2lPresetTop: 'Cặp tầng trên',
    f2lPresetSlot: 'Viên kẹt khe',
    f2lFourPresetBalanced: 'Đề 4 khe (0/4)',
    f2lFourPresetHard: 'Ca khó 4 khe',
    f2lNewScramble: 'Đề F2L mới',
    f2lFourNewScramble: 'Đề 4 cặp mới',
    f2lSlotsLabel: 'Chọn khe F2L',
    f2lProgressCount: (done: number) => `${done}/4 khe`,
    f2lSelfPracticeBanner: 'Chế độ tự luyện F2L (ẩn gợi ý) — Tự tìm góc, cạnh và ghép cặp, chỉ mở gợi ý khi cần.',
    f2lFourSelfPracticeBanner: 'Chế độ tự luyện 4 cặp F2L (ẩn gợi ý) — Tự giải đủ 4 khe theo thứ tự bạn chọn, chỉ mở gợi ý khi cần.',
    f2lDrillBanner: (pair: string) => `Đang luyện lại ca khó: cặp ${pair} từ mốc ngay trước cặp (gợi ý đang ẩn).`,
    f2lDrillLabel: 'Luyện lại từ mốc trước cặp',
    f2lDrillHardTag: 'Ca khó',
    f2lDrillMoves: (n: number) => `${n} nước`,
    f2lStatusReadyLevel0: (pair: string, stateText: string) => `Khe ${pair} (${stateText}): hãy tự tìm góc và cạnh rồi ghép cặp, hoặc mở Mức 1.`,
    f2lStatusReadyLevel1: (pair: string, stateText: string) => `Tìm góc và cạnh của cặp ${pair} (viền xanh ngọc) cùng khe đích (viền vàng) — ${stateText}.`,
    f2lStatusReadyLevel2: (pair: string, moves: string) => `Cặp ${pair}: làm tiếp ${moves}.`,
    f2lStatusMidCluster: (pair: string, left: number) => `Đang đi tiếp cụm cho cặp ${pair} (còn ${left} nước) — Cross sẽ tự khôi phục khi đóng khe.`,
    f2lStatusCrossBroken: 'Cross đang tạm lệch (chưa đóng khe). Bấm Hoàn tác hoặc tự khôi phục Cross để Coach sửa tiếp từ thế thật.',
    f2lStatusSlotSolved: (pair: string) => `Khe ${pair} đã khớp! Chọn khe còn lại ở trên để luyện tiếp.`,
    f2lPairJustSolved: (pair: string, done: number) => `Đã ghép xong khe ${pair} (${done}/4 khe)! Chọn khe tiếp theo hoặc xoay tiếp bất kỳ thứ tự nào.`,
    f2lStatusAllSolved: 'Tuyệt vời! Cả 4 cặp F2L và Cross đều đã hoàn thành.',
    f2lStatusAssistedTag: 'Hoàn thành F2L với trợ giúp.',
    f2lStatusIndependentTag: 'Hoàn thành F2L độc lập (không dùng gợi ý)!',
    f2lStatusUnavailable: 'Bộ giải F2L trên thiết bị tạm không khả dụng. Hãy bấm Thử lại.',
    f2lStepCluster: 'Cụm nước cho cặp này',
    f2lWhyHeading: 'Giải thích từng cụm F2L',
    continueToF2LBtn: 'Học tiếp F2L · Giải 4 cặp',
    continueToOllBtn: 'Chuyển sang OLL · Giới thiệu mục tiêu',
    ollIntroHeading: 'Mục tiêu OLL · Tầng cuối (sắp mở ở LL-01)',
    ollIntroBody: 'Bạn đã hoàn thành Cross + cả 4 cặp F2L (hai tầng đầu). Bước OLL tiếp theo sẽ xoay toàn bộ mặt trên về đồng màu vàng mà vẫn giữ nguyên hai tầng đầu theo 2 bước: định hướng cạnh rồi định hướng góc.',
    ollIntroNote: 'Bộ giải và bài tương tác OLL hai bước (LL-01) sẽ mở ở mốc kế tiếp.',
    f2lTryNewBlindBtn: 'Thử tự làm đề F2L mới (ẩn gợi ý)',
    f2lFourTryNewBlindBtn: 'Thử tự giải đề 4 cặp mới (0/4, ẩn gợi ý)',
    backToCrossBtn: 'Quay lại bài Cross',
    legendF2LPiece: 'Góc & cạnh mục tiêu',
    legendF2LSlot: 'Khe đích / điểm đến',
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
    scopeNotice: '3×3 White Cross, F2L Single Pair, and F2L Four Pairs are available now. OLL and PLL come next.',
    f2lMilestoneBadge: 'Milestone 2 · F2L Single Pair',
    f2lFourMilestoneBadge: 'Milestone 2 · F2L Four Pairs',
    f2lHeading: 'F2L · Single Pair',
    f2lFourHeading: 'F2L · Four Pairs',
    f2lPresetTop: 'Top pair',
    f2lPresetSlot: 'Trapped piece',
    f2lFourPresetBalanced: '4 slots (0/4)',
    f2lFourPresetHard: 'Tough 4 slots',
    f2lNewScramble: 'New F2L case',
    f2lFourNewScramble: 'New 4-pair scramble',
    f2lSlotsLabel: 'Pick an F2L slot',
    f2lProgressCount: (done: number) => `${done}/4 slots`,
    f2lSelfPracticeBanner: 'F2L self-practice (hints hidden) — Find the corner and edge on your own; open help only if stuck.',
    f2lFourSelfPracticeBanner: 'F2L 4-pair self-practice (hints hidden) — Solve all 4 slots in any order; open help only if stuck.',
    f2lDrillBanner: (pair: string) => `Drilling tough pair: ${pair} from right before the pair (hints hidden).`,
    f2lDrillLabel: 'Retry from before a pair',
    f2lDrillHardTag: 'Tough',
    f2lDrillMoves: (n: number) => `${n} moves`,
    f2lStatusReadyLevel0: (pair: string, stateText: string) => `${pair} slot (${stateText}): find the corner and edge yourself, or open Level 1.`,
    f2lStatusReadyLevel1: (pair: string, stateText: string) => `Locate the ${pair} corner & edge (cyan ring) and target slot (amber ring) — ${stateText}.`,
    f2lStatusReadyLevel2: (pair: string, moves: string) => `${pair} pair: apply ${moves}.`,
    f2lStatusMidCluster: (pair: string, left: number) => `Continuing ${pair} cluster (${left} move(s) left) — Cross restores when the slot closes.`,
    f2lStatusCrossBroken: 'The Cross is currently open. Press Undo or restore the Cross manually so Coach can continue from the real state.',
    f2lStatusSlotSolved: (pair: string) => `${pair} slot solved! Pick another open slot above to continue.`,
    f2lPairJustSolved: (pair: string, done: number) => `${pair} slot solved (${done}/4)! Pick any remaining slot or continue in your own order.`,
    f2lStatusAllSolved: 'Awesome! All 4 F2L pairs and the Cross are complete.',
    f2lStatusAssistedTag: 'Completed F2L with assistance.',
    f2lStatusIndependentTag: 'Completed F2L independently (no hints used)!',
    f2lStatusUnavailable: 'The local F2L solver is temporarily unavailable. Please press Retry.',
    f2lStepCluster: 'Moves for this pair',
    f2lWhyHeading: 'Why these F2L clusters?',
    continueToF2LBtn: 'Continue to F2L · All 4 pairs',
    continueToOllBtn: 'Continue to OLL · Goal preview',
    ollIntroHeading: 'OLL Goal · Last Layer (coming in LL-01)',
    ollIntroBody: 'You finished the Cross and all 4 F2L pairs (first two layers). Next, OLL orients the entire top face to solid yellow while keeping the first two layers intact in two steps: edges first, then corners.',
    ollIntroNote: 'Interactive 2-look OLL coaching and solver (LL-01) unlock in the next milestone.',
    f2lTryNewBlindBtn: 'Try a new F2L case solo (hints off)',
    f2lFourTryNewBlindBtn: 'Try a new 4-pair scramble solo (0/4, hints off)',
    backToCrossBtn: 'Back to Cross lesson',
    legendF2LPiece: 'Target corner & edge',
    legendF2LSlot: 'Target slot / landing',
  },
} as const;
