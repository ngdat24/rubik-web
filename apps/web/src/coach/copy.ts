import { moveHtmCost, parseMove } from '@rubik/engine';
import type { Evidence, F2LStep, OLLCase, OLLStep, PLLCase, PLLStep, ReasonId, VerifiedStep } from './protocol';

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
  const [, , symbol, wide, suffix = ''] = match;
  const keys = wide ? `W + ${symbol}` : symbol;
  if (suffix === "'") return `Shift + ${keys}`;
  if (suffix === '2') return `Alt + ${keys}`;
  return lang === 'vi' ? `Phím ${keys}` : `Key ${keys}`;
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

export function ollCaseName(caseId: OLLCase, lang: CoachLang): string {
  const names: Record<CoachLang, Record<OLLCase, string>> = {
    vi: {
      edge_dot: 'Chấm',
      edge_l: 'Chữ L',
      edge_line: 'Đường thẳng',
      corner_sune: 'Sune',
      corner_antisune: 'Anti-Sune',
      corner_h: 'Chữ H',
      corner_pi: 'Pi',
      corner_u: 'Chữ U',
      corner_t: 'Chữ T',
      corner_l: 'Chữ L (góc)',
    },
    en: {
      edge_dot: 'Dot',
      edge_l: 'L-shape',
      edge_line: 'Line',
      corner_sune: 'Sune',
      corner_antisune: 'Anti-Sune',
      corner_h: 'H',
      corner_pi: 'Pi',
      corner_u: 'U',
      corner_t: 'T',
      corner_l: 'L (bowtie)',
    },
  };
  return names[lang][caseId];
}

export function ollCaseCue(caseId: OLLCase, lang: CoachLang): string {
  const cues: Record<CoachLang, Record<OLLCase, string>> = {
    vi: {
      edge_dot: '0 cạnh đúng chiều trên mặt trên; xoay 2 cụm cạnh liên tiếp để dựng dấu cộng mặt trên.',
      edge_l: '2 cạnh đúng chiều tạo góc vuông (chữ L); đặt hai cạnh ở góc sau–trái rồi xoay cụm dựng cạnh.',
      edge_line: '2 cạnh đúng chiều nằm thẳng hàng; đặt đường thẳng nằm ngang rồi xoay cụm dựng cạnh.',
      corner_sune: '1 góc đúng chiều trên mặt trên, mặt bên còn lại có màu trên hướng thuận chiều kim đồng hồ.',
      corner_antisune: '1 góc đúng chiều trên mặt trên, mặt bên có màu trên hướng ngược chiều kim đồng hồ.',
      corner_h: '0 góc đúng chiều, hai cặp màu trên nằm đối diện nhau ở hai mặt bên song song.',
      corner_pi: '0 góc đúng chiều, có một cặp màu trên cùng mặt bên và hai viên còn lại hướng ngược nhau.',
      corner_u: '2 góc kề đúng chiều, hai sticker màu trên còn lại cùng hướng về một mặt bên (đèn pha).',
      corner_t: '2 góc kề đúng chiều, hai sticker màu trên còn lại hướng ra ngoài ngược chiều nhau.',
      corner_l: '2 góc đối chéo đúng chiều (hình nơ), phân biệt bằng vị trí hai sticker màu trên ở mặt bên.',
    },
    en: {
      edge_dot: '0 oriented top edges; combine the two edge triggers to form the top cross.',
      edge_l: '2 adjacent oriented edges (L-shape); place them at back-left before the edge trigger.',
      edge_line: '2 opposite oriented edges (line); align the line horizontally before the edge trigger.',
      corner_sune: '1 oriented corner on top with the remaining top-color side stickers cycling clockwise.',
      corner_antisune: '1 oriented corner on top with the remaining top-color side stickers cycling counter-clockwise.',
      corner_h: '0 oriented corners, with two parallel pairs of top-color headlights on opposite sides.',
      corner_pi: '0 oriented corners, with one pair of headlights on one side and two opposite side stickers.',
      corner_u: '2 adjacent oriented corners, with the two unoriented top stickers forming headlights on one side.',
      corner_t: '2 adjacent oriented corners, with the two unoriented top stickers pointing opposite ways.',
      corner_l: '2 diagonally oriented corners (bowtie); use the side top-color stickers to pick the right U angle.',
    },
  };
  return cues[lang][caseId];
}

export function explainOLLStep(
  step: OLLStep,
  aufLabel: string,
  equivLabel: string,
  lang: CoachLang,
): string[] {
  const name = ollCaseName(step.caseId, lang);
  const phaseText = step.phase === 'edges'
    ? (lang === 'vi' ? 'Bước 1 (OLL cạnh)' : 'Step 1 (OLL edges)')
    : (lang === 'vi' ? 'Bước 2 (OLL góc)' : 'Step 2 (OLL corners)');
  const lines = [
    lang === 'vi'
      ? `${phaseText} · Nhận diện mẫu ${name}: ${ollCaseCue(step.caseId, lang)}`
      : `${phaseText} · Recognized ${name}: ${ollCaseCue(step.caseId, lang)}`,
  ];
  if (step.auf > 0) {
    lines.push(lang === 'vi'
      ? `Chỉnh hướng mặt trên trước bằng ${aufLabel}, rồi thực hiện chuỗi ${step.moves.slice(1).join(' ')}.`
      : `Align the top face first with ${aufLabel}, then execute ${step.moves.slice(1).join(' ')}.`);
  } else {
    lines.push(lang === 'vi'
      ? `Hướng mặt trên đã khớp sẵn (${aufLabel}), thực hiện ngay ${step.moves.join(' ')}.`
      : `Top-face alignment is already set (${aufLabel}); execute ${step.moves.join(' ')}.`);
  }
  if (step.equivalentAufs.length > 1) {
    lines.push(lang === 'vi'
      ? `Các hướng xoay U tương đương cho mẫu này: ${equivLabel} (bấm Cách khác để đổi hướng).`
      : `Equivalent U alignments for this case: ${equivLabel} (press Another way to switch).`);
  }
  lines.push(lang === 'vi'
    ? 'Toàn bộ Cross và 4 cặp F2L ở hai tầng đầu được bảo toàn nguyên vẹn sau khi kết thúc cụm.'
    : 'The Cross and all 4 F2L pairs remain intact once the sequence finishes.');
  return lines;
}

export function pllCaseName(caseId: PLLCase, lang: CoachLang): string {
  const names: Record<CoachLang, Record<PLLCase, string>> = {
    vi: {
      corner_adjacent: 'Đổi góc kề',
      corner_diagonal: 'Đổi góc chéo',
      edge_ua: 'Ua (3 cạnh ngược chiều)',
      edge_ub: 'Ub (3 cạnh thuận chiều)',
      edge_h: 'H (đổi cạnh đối diện)',
      edge_z: 'Z (đổi 2 cặp cạnh kề)',
      auf_only: 'Chỉnh U cuối (AUF)',
    },
    en: {
      corner_adjacent: 'Adjacent corners',
      corner_diagonal: 'Diagonal corners',
      edge_ua: 'Ua (CCW 3-edge)',
      edge_ub: 'Ub (CW 3-edge)',
      edge_h: 'H (opposite edges)',
      edge_z: 'Z (adjacent swaps)',
      auf_only: 'Final U alignment (AUF)',
    },
  };
  return names[lang][caseId];
}

export function pllCaseCue(caseId: PLLCase, lang: CoachLang): string {
  const cues: Record<CoachLang, Record<PLLCase, string>> = {
    vi: {
      corner_adjacent: 'Tìm đúng 1 mặt bên có cặp đèn pha (2 góc cùng màu); đưa cặp đèn pha sang bên trái rồi đổi 2 góc còn lại.',
      corner_diagonal: 'Không có mặt bên nào có cặp đèn pha (0/4); thực hiện cụm đổi góc chéo từ bất kỳ hướng U nào.',
      edge_ua: '4 góc đã khớp, có đúng 1 thanh đầy 3 ô cùng màu; đưa thanh về mặt sau, 3 cạnh còn lại xoay vòng ngược chiều kim đồng hồ.',
      edge_ub: '4 góc đã khớp, có đúng 1 thanh đầy 3 ô cùng màu; đưa thanh về mặt sau, 3 cạnh còn lại xoay vòng thuận chiều kim đồng hồ.',
      edge_h: '4 góc đã khớp, 0 thanh đầy; mỗi cạnh mang màu đối diện với 2 góc kề nó (đổi chéo 2 cặp cạnh đối diện bằng lớp giữa M).',
      edge_z: '4 góc đã khớp, 0 thanh đầy; 2 cặp cạnh kề nhau đổi chỗ qua lại (dùng lớp giữa M để hoán vị).',
      auf_only: 'Cả 4 mặt bên tầng trên đã tạo thành 4 thanh đầy; chỉ cần 1 nước xoay mặt trên đưa trùng màu tâm bên để hoàn tất khối.',
    },
    en: {
      corner_adjacent: 'Spot the single pair of corner headlights (2 matching corner stickers); place them on the left to swap the other two corners.',
      corner_diagonal: 'No headlights on any side (0/4); apply the diagonal corner swap from any U alignment.',
      edge_ua: 'All 4 corners match with 1 solid bar; place the bar in the back and cycle the remaining 3 edges counter-clockwise.',
      edge_ub: 'All 4 corners match with 1 solid bar; place the bar in the back and cycle the remaining 3 edges clockwise.',
      edge_h: 'All 4 corners match with 0 bars; every edge shows the opposite color of its adjacent corners (swap opposite edges with M turns).',
      edge_z: 'All 4 corners match with 0 bars; two pairs of adjacent edges trade places (swap using M turns).',
      auf_only: 'All 4 top-layer bars are complete; a single top-face turn aligns them with the side centers to solve the cube.',
    },
  };
  return cues[lang][caseId];
}

export function explainPLLStep(
  step: PLLStep,
  aufLabel: string,
  equivLabel: string,
  lang: CoachLang,
): string[] {
  const name = pllCaseName(step.caseId, lang);
  const phaseText = step.phase === 'corners'
    ? (lang === 'vi' ? 'Bước 1 (PLL góc)' : 'Step 1 (PLL corners)')
    : step.phase === 'edges'
      ? (lang === 'vi' ? 'Bước 2 (PLL cạnh)' : 'Step 2 (PLL edges)')
      : (lang === 'vi' ? 'Bước cuối (AUF)' : 'Final step (AUF)');
  const lines = [
    lang === 'vi'
      ? `${phaseText} · Nhận diện ${name}: ${pllCaseCue(step.caseId, lang)}`
      : `${phaseText} · Recognized ${name}: ${pllCaseCue(step.caseId, lang)}`,
  ];
  if (step.phase === 'auf') {
    lines.push(lang === 'vi'
      ? `Thực hiện đúng 1 nước ${step.moves[0]} để khớp tâm bên và hoàn tất toàn bộ khối 3×3.`
      : `Apply a single ${step.moves[0]} turn to align the side centers and solve the 3×3 cube.`);
  } else if (step.auf > 0) {
    lines.push(lang === 'vi'
      ? `Căn mặt trên trước bằng ${aufLabel}, rồi thực hiện ${step.moves.slice(1).join(' ')}.`
      : `Align the top face first with ${aufLabel}, then execute ${step.moves.slice(1).join(' ')}.`);
  } else {
    lines.push(lang === 'vi'
      ? `Hướng mặt trên đã khớp sẵn (${aufLabel}), thực hiện ngay ${step.moves.join(' ')}.`
      : `Top-face alignment is already set (${aufLabel}); execute ${step.moves.join(' ')}.`);
  }
  if (step.equivalentAufs.length > 1) {
    lines.push(lang === 'vi'
      ? `Các hướng xoay U tương đương: ${equivLabel} (bấm Cách khác để đổi hướng).`
      : `Equivalent U alignments: ${equivLabel} (press Another way to switch).`);
  }
  lines.push(lang === 'vi'
    ? 'Hai tầng đầu (F2L) và mặt trên đồng màu (OLL) đều được bảo toàn sau khi kết thúc cụm.'
    : 'Both the first two layers (F2L) and solid top face (OLL) remain intact once the sequence finishes.');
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
  group: 'lesson' | 'practice';
  active: boolean;
  title: Record<CoachLang, string>;
  meta: Record<CoachLang, string>;
  subtitle: Record<CoachLang, string>;
}

export const LEARNING_TRACKS: readonly LessonTrack[] = [
  {
    id: 'cfop-cross',
    group: 'lesson',
    active: true,
    title: { vi: 'Cross trắng', en: 'White Cross' },
    meta: { vi: 'đáy D', en: 'bottom D' },
    subtitle: { vi: 'Cross trắng đáy D', en: 'White cross on bottom D' },
  },
  {
    id: 'cfop-f2l',
    group: 'lesson',
    active: true,
    title: { vi: 'F2L', en: 'F2L' },
    meta: { vi: '1 cặp', en: '1 pair' },
    subtitle: { vi: 'F2L 1 cặp', en: 'F2L single pair' },
  },
  {
    id: 'cfop-f2l-four',
    group: 'lesson',
    active: true,
    title: { vi: 'F2L', en: 'F2L' },
    meta: { vi: '4 cặp', en: '4 pairs' },
    subtitle: { vi: 'F2L 4 cặp', en: 'F2L four pairs' },
  },
  {
    id: 'cfop-oll',
    group: 'lesson',
    active: true,
    title: { vi: 'OLL', en: 'OLL' },
    meta: { vi: '2 bước', en: '2-look' },
    subtitle: { vi: 'OLL 2 bước', en: '2-look OLL' },
  },
  {
    id: 'cfop-pll',
    group: 'lesson',
    active: true,
    title: { vi: 'PLL', en: 'PLL' },
    meta: { vi: '2 bước · AUF', en: '2-look · AUF' },
    subtitle: { vi: 'PLL 2 bước & AUF', en: '2-look PLL & AUF' },
  },
  {
    id: 'cfop-run',
    group: 'practice',
    active: true,
    title: { vi: 'CFOP · Thường', en: 'CFOP · Standard' },
    meta: { vi: 'Mặc định · Cross → F2L → OLL → PLL', en: 'Default · Cross → F2L → OLL → PLL' },
    subtitle: { vi: 'CFOP thường theo từng chặng (2-look OLL & PLL)', en: 'Stage-by-stage standard CFOP (2-look OLL & PLL)' },
  },
  {
    id: 'cfop-run-xcross',
    group: 'practice',
    active: true,
    title: { vi: 'CFOP Nâng cao · X-Cross + ZBLL', en: 'Advanced CFOP · X-Cross + ZBLL' },
    meta: { vi: 'ZBLL: xong 4 cạnh mặt trên → 1 công thức', en: 'ZBLL: oriented LL edges → 1-alg finish' },
    subtitle: { vi: 'Cross kèm 1 cặp (X-Cross), hướng cạnh F2L cuối và ZBLL', en: 'X-Cross (1 pair), last-slot edge control, and ZBLL' },
  },
  {
    id: 'cfop-run-xxcross',
    group: 'practice',
    active: true,
    title: { vi: 'CFOP Nâng cao · XX-Cross + 1LLL', en: 'Advanced CFOP · XX-Cross + 1LLL' },
    meta: { vi: '1LLL: 1 công thức tầng cuối nếu có thể', en: '1LLL: 1-alg last layer when feasible' },
    subtitle: { vi: 'Cross kèm 2 cặp (XX-Cross) và 1LLL khi khả thi', en: 'XX-Cross (2 pairs) and 1LLL when feasible' },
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
    hubSummary: 'Lộ trình học',
    hubGroupLessons: 'Bài học CFOP',
    hubGroupPractice: 'Luyện tập',
    activeTag: 'Mở',
    soonTag: 'Sắp mở',
    startSourcePrompt: 'Đã nhận scramble từ trang chủ:',
    startFromScramble: 'Từ đầu scramble',
    startFromCurrent: 'Từ thế hiện tại',
    scrambleLabel: 'Scramble',
    newScramble: 'Đề mới',
    disableShadows: 'Tắt bóng đổ',
    selfPracticeBanner: 'Tự thử — mở gợi ý khi cần.',
    assistTitle: 'Mức trợ giúp',
    level0: 'Tự thử',
    level1: '1. Tìm viên',
    level2: '2. Chỉ nước',
    level3: '3. Làm mẫu',
    stopDemo: 'Dừng mẫu',
    peekOpen: 'Nhìn gần viên khuất',
    peekBack: 'Trả góc nhìn cũ',
    altBtn: 'Cách khác',
    altBtnLoading: 'Đang tìm cách khác…',
    altBtnCount: (index: number, total: number) => `Cách khác (${index}/${total})`,
    shorterRouteBtn: (saved: number) => `Ngắn hơn ${saved} nước`,
    shorterRouteBack: 'Quay lại đường trước',
    undoBtn: 'Hoàn tác',
    restartBtn: 'Làm lại',
    clearProgressBtn: 'Xóa tiến độ',
    clearProgressDone: 'Đã xóa tiến độ AI Coach trên thiết bị.',
    clearProgressFailed: 'Chưa xóa được tiến độ (bộ nhớ đang bị chặn).',
    stepSuggested: 'Nước gợi ý',
    stepLastMove: 'Vừa xoay',
    stepCluster: 'Cụm nước cho cạnh này',
    keyHintWaiting: 'Tự thử',
    keyHintDone: 'Hoàn tất',
    statusAnalyzing: 'Đang tính đường giải…',
    statusPlanFailed: 'Chưa tính được đường giải. Thế khối vẫn được giữ nguyên.',
    statusReadyLevel0: 'Tìm và ghép cạnh trắng tiếp theo.',
    statusReadyLevel1: (edge: string) => `Tìm cạnh ${edge} (viền ngọc) và đưa về khe đích (viền vàng).`,
    statusReadyLevel2: (edge: string, moves: string) => `Cạnh ${edge}: ${moves}.`,
    statusGoalReached: 'Đã xong Cross trắng!',
    statusSolved: 'Đã giải xong khối 3×3!',
    statusIndependentTag: 'Hoàn thành tự lực!',
    statusAssistedTag: 'Hoàn thành bài Cross.',
    tryNewBlindBtn: 'Đề mới',
    statusTimeout: 'Chưa tìm được đường giải kịp lúc. Thử lại hoặc xoay tiếp.',
    statusOfflineWorker: 'Cần mạng lần đầu để tải bộ giải.',
    statusInvalid: 'Lịch sử không hợp lệ, đã giữ nguyên thế hiện tại.',
    statusUnsupported: 'Thế khối hiện chưa thuộc phạm vi bài này.',
    retryBtn: 'Thử lại',
    altHeading: 'So sánh hai phương án',
    altPrimary: 'Phương án chính',
    altSecondary: 'Phương án khác',
    altNone: 'Chưa có phương án khác cho thế này.',
    altMidSequence: 'Đang giữa chuỗi nước hoặc cần khôi phục tầng trước — giữ nguyên tuyến hiện tại.',
    altHtm: (n: number) => `${n} HTM`,
    altPreservedLabel: 'Bảo toàn',
    storageTabOnly: 'IndexedDB đang bị chặn — tiến độ chỉ lưu tạm trong tab này.',
    storageMemoryOnly: 'Bộ nhớ trình duyệt bị chặn — F5 sẽ mất tiến độ.',
    storageSavedLocal: 'Tiến độ lưu cục bộ trên thiết bị.',
    contextLost: 'Mất kết nối đồ họa 3D, đang chờ khôi phục…',
    scopeNotice: 'Đã mở đủ lộ trình CFOP 3×3.',
    f2lMilestoneBadge: 'Mốc 2 · F2L một cặp',
    f2lFourMilestoneBadge: 'Mốc 2 · F2L bốn cặp',
    f2lHeading: 'F2L · Một cặp',
    f2lFourHeading: 'F2L · Bốn cặp',
    f2lNewScramble: 'Đề mới',
    f2lFourNewScramble: 'Đề mới',
    f2lSlotsLabel: 'Khe F2L hiện tại',
    f2lProgressCount: (done: number) => `${done}/4 khe`,
    f2lSelfPracticeBanner: 'Tự ghép cặp F2L.',
    f2lFourSelfPracticeBanner: 'Tự giải đủ 4 khe F2L.',
    f2lDrillBanner: (pair: string) => `Luyện lại ca khó: ${pair}.`,
    f2lDrillLabel: 'Luyện lại từ mốc trước cặp',
    f2lDrillHardTag: 'Ca khó',
    f2lDrillMoves: (n: number) => `${n} nước`,
    f2lStatusReadyLevel0: (pair: string, stateText: string) => `Khe ${pair} (${stateText}).`,
    f2lStatusReadyLevel1: (pair: string, stateText: string) => `Cặp ${pair} (viền cam) → khe đích (viền xanh dương) · ${stateText}.`,
    f2lStatusReadyLevel2: (pair: string, moves: string) => `Cặp ${pair}: ${moves}.`,
    f2lStatusMidCluster: (pair: string, left: number) => `Đang ghép ${pair} (còn ${left} nước) — Cross tự khôi phục khi xong.`,
    f2lStatusMidClusterSolo: 'Đang giữa chuỗi xoay (Cross tạm mở). Xoay tiếp hoàn tất cụm hoặc mở gợi ý.',
    f2lStatusCrossBroken: 'Cross đang tạm mở — hoàn tất chuỗi xoay hoặc bật Chỉ nước để khôi phục.',
    f2lStatusSlotSolved: (pair: string) => `Đã xong khe ${pair}!`,
    f2lPairJustSolved: (pair: string, done: number) => `Xong khe ${pair} (${done}/4).`,
    f2lStatusAllSolved: 'Đã hoàn thành Cross + 4 cặp F2L!',
    f2lStatusAssistedTag: 'Hoàn thành F2L.',
    f2lStatusIndependentTag: 'Hoàn thành F2L tự lực!',
    f2lStatusUnavailable: 'Bộ giải F2L tạm lỗi. Bấm Thử lại.',
    f2lStepCluster: 'Cụm nước cho cặp này',
    continueToF2LBtn: 'Học tiếp F2L · 4 cặp',
    continueToOllBtn: 'Học tiếp OLL · 2 bước',
    ollMilestoneBadge: 'Mốc 3 · OLL hai bước',
    ollHeading: 'OLL · Hai bước',
    ollNewScramble: 'Đề mới',
    ollSectionLabel: 'Mẫu OLL',
    ollEdgesGroup: '3 mẫu cạnh',
    ollCornersGroup: '7 mẫu góc',
    ollPhaseEdges: (n: number) => `Cạnh (${n}/4)`,
    ollPhaseCorners: (n: number) => `Góc (${n}/4)`,
    ollPhaseDone: 'Xong mặt trên',
    ollPhaseBlocked: 'F2L chưa xong',
    ollSelfPracticeBanner: 'Tự nhận diện và xoay OLL.',
    ollStatusReadyLevel0: (phase: 'edges' | 'corners') => phase === 'edges'
      ? 'Bước 1: nhận diện mẫu cạnh mặt trên.'
      : 'Bước 2: nhận diện mẫu góc mặt trên.',
    ollStatusReadyLevel1: (name: string, equiv: string) => equiv
      ? `${name} · hướng U tương đương: ${equiv}.`
      : `${name} — tô sáng sticker vàng mặt bên và đích trên mặt trên.`,
    ollStatusReadyLevel2: (name: string, moves: string) => `${name}: ${moves}.`,
    ollStatusMidCluster: (name: string, left: number) => `Đang đi tiếp ${name} (còn ${left} nước) — F2L tự khôi phục khi xong.`,
    ollStatusMidClusterSolo: 'Đang giữa chuỗi xoay (F2L tạm mở). Xoay tiếp hoàn tất cụm hoặc mở gợi ý.',
    ollStatusF2LBroken: 'F2L đang tạm mở — hoàn tất chuỗi xoay hoặc bật Chỉ nước để khôi phục.',
    ollStatusEdgesJustSolved: 'Xong 4 cạnh mặt trên! Sang Bước 2 (góc).',
    ollStatusGoalReached: 'Đã hoàn thành OLL (mặt trên đồng màu, F2L nguyên vẹn)!',
    ollStatusAssistedTag: 'Hoàn thành OLL hai bước.',
    ollStatusIndependentTag: 'Hoàn thành OLL hai bước tự lực!',
    ollStatusUnavailable: 'Bộ giải OLL tạm lỗi. Bấm Thử lại.',
    ollStepCluster: 'Chuỗi nước OLL',
    ollTryNewBlindBtn: 'Đề OLL mới',
    continueToPllBtn: 'Học tiếp PLL · 2 bước',
    pllMilestoneBadge: 'Mốc 3 · PLL hai bước & AUF',
    pllHeading: 'PLL · Hai bước & AUF',
    pllNewScramble: 'Đề mới',
    pllSectionLabel: 'Mẫu PLL & AUF',
    pllCornersGroup: '2 mẫu góc',
    pllEdgesGroup: '4 mẫu cạnh & AUF',
    pllPhaseCorners: (headlights: number) => `Góc (${headlights}/4 đèn pha)`,
    pllPhaseEdges: (bars: number) => `Cạnh (${bars}/4 thanh)`,
    pllPhaseAuf: 'Chỉnh U (AUF)',
    pllPhaseDone: 'Hoàn tất',
    pllPhaseBlocked: 'Cần xong F2L + OLL',
    pllSelfPracticeBanner: 'Tự nhận diện và xoay PLL.',
    pllStatusReadyLevel0: (phase: 'corners' | 'edges' | 'auf') => phase === 'corners'
      ? 'Bước 1: tìm đèn pha góc.'
      : phase === 'edges'
        ? 'Bước 2: tìm thanh đầy và chiều vòng cạnh.'
        : 'Bước cuối: chỉnh U (AUF).',
    pllStatusReadyLevel1: (name: string, equiv: string) => equiv
      ? `${name} · hướng U tương đương: ${equiv}.`
      : `${name} — tô sáng sticker bên cần hoán vị.`,
    pllStatusReadyLevel2: (name: string, moves: string) => `${name}: ${moves}.`,
    pllStatusMidCluster: (name: string, left: number) => `Đang đi tiếp ${name} (còn ${left} nước) — tầng dưới tự khôi phục khi xong.`,
    pllStatusMidClusterSolo: 'Đang giữa chuỗi xoay (tầng dưới/tâm tạm dịch). Xoay tiếp hoàn tất cụm hoặc mở gợi ý.',
    pllStatusBlocked: 'Tầng dưới đang tạm mở — hoàn tất chuỗi xoay hoặc bật Chỉ nước để khôi phục.',
    pllStatusCornersJustSolved: 'Xong 4 góc! Sang Bước 2 (cạnh).',
    pllStatusEdgesJustSolved: 'Xong cạnh! Còn 1 nước chỉnh U (AUF).',
    pllStatusAssistedTag: 'Hoàn thành PLL + AUF.',
    pllStatusIndependentTag: 'Hoàn thành PLL + AUF tự lực!',
    pllStatusUnavailable: 'Bộ giải PLL tạm lỗi. Bấm Thử lại.',
    pllStepCluster: 'Chuỗi nước PLL',
    pllTryNewBlindBtn: 'Đề PLL mới',
    continueToCfopBtn: 'Tự giải trọn khối 3×3',
    cfopMilestoneBadge: 'Mốc 3 · Tự giải trọn khối CFOP',
    cfopHeading: 'CFOP · Thường',
    cfopHeadings: {
      standard: 'CFOP · Thường',
      'xcross-zbll': 'CFOP Nâng cao · X-Cross + ZBLL',
      'xxcross-1lll': 'CFOP Nâng cao · XX-Cross + 1LLL',
    } as const,
    cfopSubtitles: {
      standard: 'Mặc định: lập kế hoạch từng chặng Cross → F2L → OLL 2 bước → PLL 2 bước.',
      'xcross-zbll': 'ZBLL: ưu tiên Cross kèm 1 cặp, hướng cạnh mặt trên ở cặp cuối rồi giải trọn tầng cuối trong 1 công thức khi đủ 4 cạnh đúng hướng (không cần đúng vị trí) và có mẫu trong kho; thiếu sẽ giải OLL rồi PLL chuẩn.',
      'xxcross-1lll': '1LLL: ưu tiên Cross kèm 2 cặp và 1 công thức cả tầng cuối khi khả thi; thiếu sẽ hạ dần về X-Cross/Cross hoặc OLL rồi PLL.',
    } as const,
    cfopNewScramble: 'Đề mới',
    cfopRunLabel: 'Tiến trình CFOP',
    cfopAssistIndependent: 'Tự lực',
    cfopAssistUsed: (level: number) => `Mức ${level}`,
    cfopStageShort: { cross: 'Cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL', auf: 'AUF' } as const,
    cfopStageSolo: (stage: 'cross' | 'f2l' | 'oll' | 'pll' | 'auf', f2lCount: number) => stage === 'cross'
      ? 'Cross trắng'
      : stage === 'f2l'
        ? `F2L (${f2lCount}/4 khe)`
        : stage === 'oll'
          ? 'OLL hai bước'
          : stage === 'pll'
            ? 'PLL hai bước'
            : 'Chỉnh U (AUF)',
    cfopSelfPracticeBanner: 'Tự giải Cross → F2L → OLL → PLL → AUF.',
    cfopStatusIndependentTag: 'Tự giải trọn khối 3×3 tự lực!',
    cfopStatusAssistedTag: 'Hoàn thành trọn khối 3×3.',
    cfopSummaryTitle: 'Tóm tắt từng chặng',
    cfopSummaryIndependent: 'Tự lực',
    cfopSummaryAssisted: (level: number) => `Mức ${level}`,
    cfopTryNewBlindBtn: 'Đề mới',
    llMilestoneBadge: 'Mốc 3 · Luyện 57 OLL & 21 PLL',
    llHeading: 'Luyện 57 OLL / 21 PLL',
    llKindOll: '57 OLL',
    llKindPll: '21 PLL',
    llModeMix: 'Trộn',
    llModeGroup: 'Theo nhóm',
    llModeWeak: 'Hay nhầm',
    llModeSpecific: 'Chọn mẫu',
    llGroupLabel: 'Nhóm hình',
    llCaseLabel: 'Mẫu cụ thể',
    llRotateUBtn: 'Đổi góc U',
    llNextCaseBtn: 'Mẫu mới',
    llGuessLabel: 'Đoán tên mẫu',
    llGuessDisabledSpecific: 'Chế độ chọn mẫu không chấm đoán.',
    llGuessLockedAfterReveal: 'Đã mở gợi ý — lượt này không cộng điểm đoán.',
    llGuessCorrectMsg: (id: string) => `Đúng! ${id}.`,
    llGuessWrongMsg: (guess: string, actual: string) => `Chọn ${guess} · Đáp án: ${actual}.`,
    llHintChunkBtn: (shown: number, total: number) => shown === 0
      ? `Mở cụm 1/${total}`
      : shown < total
        ? `Cụm tiếp (${shown + 1}/${total})`
        : `Đã mở đủ (${total}/${total})`,
    llDemoBtn: 'Xem mẫu chậm',
    llStopDemoBtn: 'Dừng mẫu',
    llStatusPrompt: (kind: 'oll' | 'pll') => kind === 'oll'
      ? 'Đoán mẫu và xoay mặt trên đồng màu.'
      : 'Đoán mẫu và hoàn chỉnh khối 3×3.',
    llStatusWeakEmpty: (kind: 'oll' | 'pll') => `Chưa có mẫu ${kind.toUpperCase()} hay nhầm. Luyện Trộn hoặc Theo nhóm trước.`,
    llStatusSolvedSolo: (id: string) => `Xong ${id} tự lực!`,
    llStatusSolvedHinted: (id: string) => `Hoàn tất ${id} (có gợi ý).`,
    llAnswerHeading: 'Đáp án & gợi ý',
    llSourceLabel: 'Nguồn',
    llStatsGuess: (c: number, t: number) => `Đoán: ${c}/${t}`,
    llStatsSolo: (s: number, t: number) => `Tự xoay: ${s}/${t}`,
    llStatsHints: (h: number) => `Gợi ý: ${h}`,
    llStatsWeak: (w: number) => `Hay nhầm: ${w}`,
    llStorageLocalNote: 'Thống kê lưu riêng trên thiết bị.',
    llStorageMemoryNote: 'Bộ nhớ bị chặn — thống kê chỉ giữ trong phiên này.',
    legendPLLPiece: 'Màu bên cần hoán vị',
    legendPLLSlot: 'Vị trí đích sau cụm',
    ollEquivHint: (equiv: string) => `Hướng U tương đương: ${equiv}`,
    legendOLLPiece: 'Màu mặt trên ở mặt bên',
    legendOLLSlot: 'Vị trí đích mặt trên',
    f2lTryNewBlindBtn: 'Đề F2L mới',
    f2lFourTryNewBlindBtn: 'Đề 4 cặp mới',
    backToCrossBtn: 'Quay lại Cross',
    legendF2LPiece: 'Góc & cạnh mục tiêu',
    legendF2LSlot: 'Vị trí đích',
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
    hubSummary: 'Learning Hub',
    hubGroupLessons: 'CFOP Lessons',
    hubGroupPractice: 'Practice',
    activeTag: 'Open',
    soonTag: 'Soon',
    startSourcePrompt: 'Imported scramble from Home:',
    startFromScramble: 'From scramble start',
    startFromCurrent: 'From current state',
    scrambleLabel: 'Scramble',
    newScramble: 'New scramble',
    disableShadows: 'Disable shadows',
    selfPracticeBanner: 'Try solo — open hints if needed.',
    assistTitle: 'Help level',
    level0: 'Try solo',
    level1: '1. Find piece',
    level2: '2. Show move',
    level3: '3. Watch demo',
    stopDemo: 'Stop demo',
    peekOpen: 'Peek hidden piece',
    peekBack: 'Restore view',
    altBtn: 'Another way',
    altBtnLoading: 'Finding another way…',
    altBtnCount: (index: number, total: number) => `Another way (${index}/${total})`,
    shorterRouteBtn: (saved: number) => (saved === 1 ? '1 move shorter' : `${saved} moves shorter`),
    shorterRouteBack: 'Back to previous',
    undoBtn: 'Undo',
    restartBtn: 'Restart',
    clearProgressBtn: 'Clear progress',
    clearProgressDone: 'Cleared local AI Coach progress.',
    clearProgressFailed: 'Could not clear progress (storage blocked).',
    stepSuggested: 'Suggested move',
    stepLastMove: 'Last move',
    stepCluster: 'Moves for this edge',
    keyHintWaiting: 'Try solo',
    keyHintDone: 'Complete',
    statusAnalyzing: 'Planning route…',
    statusPlanFailed: 'Could not plan a solution. Your cube is unchanged.',
    statusReadyLevel0: 'Find and place the next white edge.',
    statusReadyLevel1: (edge: string) => `Locate ${edge} edge (cyan) → target slot (amber).`,
    statusReadyLevel2: (edge: string, moves: string) => `${edge} edge: ${moves}.`,
    statusGoalReached: 'White Cross complete!',
    statusSolved: '3×3 cube solved!',
    statusIndependentTag: 'Completed solo!',
    statusAssistedTag: 'Completed Cross.',
    tryNewBlindBtn: 'New scramble',
    statusTimeout: 'Timed out planning this state. Retry or keep turning.',
    statusOfflineWorker: 'Connect once to load the local solver.',
    statusInvalid: 'Invalid history payload. Kept current state.',
    statusUnsupported: 'State is outside this lesson scope.',
    retryBtn: 'Retry',
    altHeading: 'Compare two plans',
    altPrimary: 'Primary',
    altSecondary: 'Alternative',
    altNone: 'No other plan found for this state.',
    altMidSequence: 'Mid-sequence or recovery in progress — keeping the current route.',
    altHtm: (n: number) => `${n} HTM`,
    altPreservedLabel: 'Preserved',
    storageTabOnly: 'IndexedDB blocked — progress saved in this tab only.',
    storageMemoryOnly: 'Storage blocked — reloading will lose progress.',
    storageSavedLocal: 'Progress saved locally on this device.',
    contextLost: '3D graphics context lost. Waiting to recover…',
    scopeNotice: 'Full 3×3 CFOP track unlocked.',
    f2lMilestoneBadge: 'Milestone 2 · F2L Single Pair',
    f2lFourMilestoneBadge: 'Milestone 2 · F2L Four Pairs',
    f2lHeading: 'F2L · Single Pair',
    f2lFourHeading: 'F2L · Four Pairs',
    f2lNewScramble: 'New case',
    f2lFourNewScramble: 'New scramble',
    f2lSlotsLabel: 'Current F2L slots',
    f2lProgressCount: (done: number) => `${done}/4 slots`,
    f2lSelfPracticeBanner: 'Solve the F2L pair solo.',
    f2lFourSelfPracticeBanner: 'Solve all 4 F2L slots.',
    f2lDrillBanner: (pair: string) => `Drilling tough pair: ${pair}.`,
    f2lDrillLabel: 'Retry from before a pair',
    f2lDrillHardTag: 'Tough',
    f2lDrillMoves: (n: number) => `${n} moves`,
    f2lStatusReadyLevel0: (pair: string, stateText: string) => `${pair} slot (${stateText}).`,
    f2lStatusReadyLevel1: (pair: string, stateText: string) => `${pair} pair (orange) → target slot (blue) · ${stateText}.`,
    f2lStatusReadyLevel2: (pair: string, moves: string) => `${pair} pair: ${moves}.`,
    f2lStatusMidCluster: (pair: string, left: number) => `Continuing ${pair} (${left} left) — Cross restores at the end.`,
    f2lStatusMidClusterSolo: 'Mid-sequence (Cross temporarily open). Finish the trigger or open a hint.',
    f2lStatusCrossBroken: 'Cross is temporarily open — finish the sequence or open Show move to recover.',
    f2lStatusSlotSolved: (pair: string) => `${pair} slot solved!`,
    f2lPairJustSolved: (pair: string, done: number) => `${pair} solved (${done}/4).`,
    f2lStatusAllSolved: 'Cross + all 4 F2L pairs complete!',
    f2lStatusAssistedTag: 'Completed F2L.',
    f2lStatusIndependentTag: 'Completed F2L solo!',
    f2lStatusUnavailable: 'Local F2L solver unavailable. Retry.',
    f2lStepCluster: 'Moves for this pair',
    continueToF2LBtn: 'Next: F2L · 4 pairs',
    continueToOllBtn: 'Next: OLL · 2-Look',
    ollMilestoneBadge: 'Milestone 3 · 2-Look OLL',
    ollHeading: 'OLL · Two-Look',
    ollNewScramble: 'New case',
    ollSectionLabel: 'OLL cases',
    ollEdgesGroup: '3 Edge cases',
    ollCornersGroup: '7 Corner cases',
    ollPhaseEdges: (n: number) => `Edges (${n}/4)`,
    ollPhaseCorners: (n: number) => `Corners (${n}/4)`,
    ollPhaseDone: 'Top oriented',
    ollPhaseBlocked: 'F2L incomplete',
    ollSelfPracticeBanner: 'Recognize and solve OLL solo.',
    ollStatusReadyLevel0: (phase: 'edges' | 'corners') => phase === 'edges'
      ? 'Step 1: recognize edge pattern.'
      : 'Step 2: recognize corner pattern.',
    ollStatusReadyLevel1: (name: string, equiv: string) => equiv
      ? `${name} · equivalent U: ${equiv}.`
      : `${name} — highlighting side top-color stickers and targets.`,
    ollStatusReadyLevel2: (name: string, moves: string) => `${name}: ${moves}.`,
    ollStatusMidCluster: (name: string, left: number) => `Continuing ${name} (${left} left) — F2L restores at the end.`,
    ollStatusMidClusterSolo: 'Mid-sequence (F2L temporarily open). Finish the trigger or open a hint.',
    ollStatusF2LBroken: 'F2L is temporarily open — finish the sequence or open Show move to recover.',
    ollStatusEdgesJustSolved: 'Top edges done! Moving to Step 2 (corners).',
    ollStatusGoalReached: 'OLL complete (top solid, F2L intact)!',
    ollStatusAssistedTag: 'Completed 2-Look OLL.',
    ollStatusIndependentTag: 'Completed 2-Look OLL solo!',
    ollStatusUnavailable: 'Local OLL solver unavailable. Retry.',
    ollStepCluster: 'OLL moves',
    ollTryNewBlindBtn: 'New OLL case',
    continueToPllBtn: 'Next: PLL · 2-Look',
    pllMilestoneBadge: 'Milestone 3 · 2-Look PLL & AUF',
    pllHeading: 'PLL · Two-Look & AUF',
    pllNewScramble: 'New case',
    pllSectionLabel: 'PLL & AUF cases',
    pllCornersGroup: '2 Corner cases',
    pllEdgesGroup: '4 Edge cases & AUF',
    pllPhaseCorners: (headlights: number) => `Corners (${headlights}/4 headlights)`,
    pllPhaseEdges: (bars: number) => `Edges (${bars}/4 bars)`,
    pllPhaseAuf: 'AUF',
    pllPhaseDone: 'Solved',
    pllPhaseBlocked: 'Needs F2L + OLL',
    pllSelfPracticeBanner: 'Recognize and solve PLL solo.',
    pllStatusReadyLevel0: (phase: 'corners' | 'edges' | 'auf') => phase === 'corners'
      ? 'Step 1: spot corner headlights.'
      : phase === 'edges'
        ? 'Step 2: check bar and edge cycle.'
        : 'Final step: align U (AUF).',
    pllStatusReadyLevel1: (name: string, equiv: string) => equiv
      ? `${name} · equivalent U: ${equiv}.`
      : `${name} — highlighting side stickers to permute.`,
    pllStatusReadyLevel2: (name: string, moves: string) => `${name}: ${moves}.`,
    pllStatusMidCluster: (name: string, left: number) => `Continuing ${name} (${left} left) — lower layers restore at the end.`,
    pllStatusMidClusterSolo: 'Mid-sequence (layers/centers shifted). Finish the trigger or open a hint.',
    pllStatusBlocked: 'Lower layers are temporarily open — finish the sequence or open Show move to recover.',
    pllStatusCornersJustSolved: 'Corners aligned! Moving to Step 2 (edges).',
    pllStatusEdgesJustSolved: 'Edges done! One final U turn (AUF) left.',
    pllStatusAssistedTag: 'Completed PLL + AUF.',
    pllStatusIndependentTag: 'Completed PLL + AUF solo!',
    pllStatusUnavailable: 'Local PLL solver unavailable. Retry.',
    pllStepCluster: 'PLL moves',
    pllTryNewBlindBtn: 'New PLL case',
    continueToCfopBtn: 'Full Solo Solve (CFOP)',
    cfopMilestoneBadge: 'Milestone 3 · Full CFOP Solo',
    cfopHeading: 'CFOP · Standard',
    cfopHeadings: {
      standard: 'CFOP · Standard',
      'xcross-zbll': 'Advanced CFOP · X-Cross + ZBLL',
      'xxcross-1lll': 'Advanced CFOP · XX-Cross + 1LLL',
    } as const,
    cfopSubtitles: {
      standard: 'Default: stage-by-stage Cross → F2L → 2-look OLL → 2-look PLL.',
      'xcross-zbll': 'ZBLL: prioritizes X-Cross (1 pair), last-slot edge control, and a 1-alg ZBLL finish when all 4 top edges are oriented (regardless of permutation) and the case is in the bank; otherwise falls back to OLL then PLL.',
      'xxcross-1lll': '1LLL: prioritizes XX-Cross (2 pairs) and a 1-alg last layer when feasible; falls back to X-Cross/Cross or OLL then PLL.',
    } as const,
    cfopNewScramble: 'New scramble',
    cfopRunLabel: 'CFOP progress',
    cfopAssistIndependent: 'Solo',
    cfopAssistUsed: (level: number) => `Lv.${level}`,
    cfopStageShort: { cross: 'Cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL', auf: 'AUF' } as const,
    cfopStageSolo: (stage: 'cross' | 'f2l' | 'oll' | 'pll' | 'auf', f2lCount: number) => stage === 'cross'
      ? 'White Cross'
      : stage === 'f2l'
        ? `F2L (${f2lCount}/4 slots)`
        : stage === 'oll'
          ? '2-Look OLL'
          : stage === 'pll'
            ? '2-Look PLL'
            : 'AUF',
    cfopSelfPracticeBanner: 'Solve Cross → F2L → OLL → PLL → AUF solo.',
    cfopStatusIndependentTag: 'Solved 3×3 cube solo!',
    cfopStatusAssistedTag: 'Completed 3×3 cube.',
    cfopSummaryTitle: 'Stage breakdown',
    cfopSummaryIndependent: 'Solo',
    cfopSummaryAssisted: (level: number) => `Lv.${level}`,
    cfopTryNewBlindBtn: 'New scramble',
    llMilestoneBadge: 'Milestone 3 · 57 OLL & 21 PLL',
    llHeading: '57 OLL / 21 PLL Trainer',
    llKindOll: '57 OLL',
    llKindPll: '21 PLL',
    llModeMix: 'Mix all',
    llModeGroup: 'By group',
    llModeWeak: 'Weak cases',
    llModeSpecific: 'Pick case',
    llGroupLabel: 'Group',
    llCaseLabel: 'Case',
    llRotateUBtn: 'Rotate U',
    llNextCaseBtn: 'New case',
    llGuessLabel: 'Guess the case',
    llGuessDisabledSpecific: 'Specific mode disables recognition scoring.',
    llGuessLockedAfterReveal: 'Hint revealed — recognition score locked.',
    llGuessCorrectMsg: (id: string) => `Correct! ${id}.`,
    llGuessWrongMsg: (guess: string, actual: string) => `Picked ${guess} · Answer: ${actual}.`,
    llHintChunkBtn: (shown: number, total: number) => shown === 0
      ? `Chunk 1/${total}`
      : shown < total
        ? `Next chunk (${shown + 1}/${total})`
        : `All shown (${total}/${total})`,
    llDemoBtn: 'Slow demo',
    llStopDemoBtn: 'Stop demo',
    llStatusPrompt: (kind: 'oll' | 'pll') => kind === 'oll'
      ? 'Guess the OLL case and orient the top face.'
      : 'Guess the PLL case and finish the cube.',
    llStatusWeakEmpty: (kind: 'oll' | 'pll') => `No weak ${kind.toUpperCase()} cases yet. Practice Mix or By group first.`,
    llStatusSolvedSolo: (id: string) => `Solved ${id} solo!`,
    llStatusSolvedHinted: (id: string) => `Completed ${id} (with hints).`,
    llAnswerHeading: 'Answer & hints',
    llSourceLabel: 'Source',
    llStatsGuess: (c: number, t: number) => `Guessed: ${c}/${t}`,
    llStatsSolo: (s: number, t: number) => `Clean: ${s}/${t}`,
    llStatsHints: (h: number) => `Hints: ${h}`,
    llStatsWeak: (w: number) => `Weak: ${w}`,
    llStorageLocalNote: 'Trainer stats saved separately on this device.',
    llStorageMemoryNote: 'Storage blocked — trainer stats kept in session only.',
    legendPLLPiece: 'Side stickers to permute',
    legendPLLSlot: 'Destination after cluster',
    ollEquivHint: (equiv: string) => `Equivalent U: ${equiv}`,
    legendOLLPiece: 'Top color on sides',
    legendOLLSlot: 'Top-face target',
    f2lTryNewBlindBtn: 'New F2L case',
    f2lFourTryNewBlindBtn: 'New 4-pair scramble',
    backToCrossBtn: 'Back to Cross',
    legendF2LPiece: 'Target corner & edge',
    legendF2LSlot: 'Target slot',
  },
} as const;
