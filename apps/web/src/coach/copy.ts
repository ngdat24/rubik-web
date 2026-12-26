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

export function pllCaseShortName(caseId: PLLCase, lang: CoachLang): string {
  const names: Record<CoachLang, Record<PLLCase, string>> = {
    vi: {
      corner_adjacent: 'Góc kề',
      corner_diagonal: 'Góc chéo',
      edge_ua: 'Ua',
      edge_ub: 'Ub',
      edge_h: 'H',
      edge_z: 'Z',
      auf_only: 'Chỉ AUF',
    },
    en: {
      corner_adjacent: 'Adj. corners',
      corner_diagonal: 'Diag. corners',
      edge_ua: 'Ua',
      edge_ub: 'Ub',
      edge_h: 'H',
      edge_z: 'Z',
      auf_only: 'AUF only',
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
    active: true,
    title: { vi: 'OLL · Định hướng tầng cuối (2 bước)', en: 'OLL · Orient the last layer (2-look)' },
    subtitle: { vi: '3 ca cạnh → 7 ca góc, đưa màu vàng lên mặt trên và giữ nguyên F2L', en: '3 edge cases → 7 corner cases, turning the top face solid while keeping F2L' },
  },
  {
    id: 'cfop-pll',
    active: true,
    title: { vi: 'PLL · Hoán vị tầng cuối & AUF (2 bước)', en: 'PLL · Permute the last layer & AUF (2-look)' },
    subtitle: { vi: '2 ca góc → 4 ca cạnh (Ua/Ub/H/Z) → chỉnh U cuối để hoàn tất khối', en: '2 corner cases → 4 edge cases (Ua/Ub/H/Z) → final AUF to solve the cube' },
  },
  {
    id: 'cfop-run',
    active: true,
    title: { vi: 'CFOP · Tự giải trọn khối (Cross → PLL)', en: 'CFOP · Full Solo Solve (Cross → PLL)' },
    subtitle: { vi: 'Một đề xuyên suốt Cross, 4 cặp F2L, OLL, PLL và AUF; tự thử mặc định', en: 'One scramble through Cross, 4 F2L pairs, OLL, PLL, and AUF; solo by default' },
  },
  {
    id: 'cfop-ll-trainer',
    active: true,
    title: { vi: 'Luyện tầng cuối · 57 OLL & 21 PLL', en: 'Last Layer Trainer · 57 OLL & 21 PLL' },
    subtitle: { vi: 'Đoán mẫu trước khi mở công thức, ôn mẫu hay nhầm và tự xoay ở mọi góc U', en: 'Guess before revealing, drill weak cases, and practice from any U angle' },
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
    scopeNotice: 'Đã mở đủ lộ trình CFOP 3×3: Cross, F2L, OLL, PLL và Tự giải trọn khối trên một đề.',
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
    continueToOllBtn: 'Học tiếp OLL · Hai bước',
    ollMilestoneBadge: 'Mốc 3 · OLL hai bước',
    ollHeading: 'OLL · Hai bước',
    ollPresetEdge: 'Mẫu cạnh ngẫu nhiên',
    ollPresetCorner: 'Mẫu góc ngẫu nhiên',
    ollNewScramble: 'Đề OLL mới',
    ollSectionLabel: 'Luyện mẫu OLL (chọn mẫu sẽ đổi ngẫu nhiên hướng U)',
    ollEdgesGroup: '3 mẫu cạnh (Bước 1)',
    ollCornersGroup: '7 mẫu góc (Bước 2)',
    ollPhaseEdges: (n: number) => `Bước 1 · Cạnh (${n}/4)`,
    ollPhaseCorners: (n: number) => `Bước 2 · Góc (${n}/4)`,
    ollPhaseDone: 'Mặt trên đồng màu',
    ollPhaseBlocked: 'F2L chưa xong',
    ollSelfPracticeBanner: 'Chế độ tự luyện OLL (ẩn đáp án) — Tự nhìn mặt trên và màu bên để nhận diện mẫu, chỉ mở gợi ý khi cần.',
    ollStatusReadyLevel0: (phase: 'edges' | 'corners') => phase === 'edges'
      ? 'Bước 1 (Cạnh): quan sát mặt trên để nhận diện mẫu cạnh, tự xoay hoặc mở Mức 1.'
      : 'Bước 2 (Góc · đã xong 4 cạnh): quan sát mặt trên và màu bên để phân biệt mẫu góc, tự xoay hoặc mở Mức 1.',
    ollStatusReadyLevel1: (name: string, equiv: string) => equiv
      ? `Nhận diện mẫu ${name} — tô sáng các sticker màu mặt trên ở mặt bên. Hướng U tương đương: ${equiv}.`
      : `Nhận diện mẫu ${name} — tô sáng các sticker màu mặt trên ở mặt bên và vị trí đích trên mặt trên.`,
    ollStatusReadyLevel2: (name: string, moves: string) => `Mẫu ${name}: thực hiện ${moves}.`,
    ollStatusMidCluster: (name: string, left: number) => `Đang đi tiếp cụm ${name} (còn ${left} nước) — hai tầng đầu (F2L) sẽ tự khôi phục khi xong cụm.`,
    ollStatusMidClusterSolo: 'Đang ở giữa chuỗi xoay (F2L tạm mở). Hãy tự xoay tiếp hoàn tất cụm hoặc mở Mức 1/2 nếu cần gợi ý.',
    ollStatusF2LBroken: 'Hai tầng đầu (F2L) đang tạm lệch. Bấm Hoàn tác hoặc khôi phục F2L để tiếp tục bài OLL.',
    ollStatusEdgesJustSolved: 'Đã dựng xong 4 cạnh mặt trên! Chuyển tiếp sang Bước 2 (OLL góc) — tự quan sát hoặc mở Mức 1.',
    ollStatusGoalReached: 'Tuyệt vời! Mặt trên đã đồng màu và hai tầng đầu (Cross + 4 cặp F2L) nguyên vẹn.',
    ollStatusAssistedTag: 'Hoàn thành OLL hai bước với trợ giúp.',
    ollStatusIndependentTag: 'Hoàn thành OLL hai bước độc lập (không dùng gợi ý)!',
    ollStatusUnavailable: 'Bộ giải OLL trên thiết bị tạm không khả dụng. Hãy bấm Thử lại.',
    ollStepCluster: 'Chuỗi nước cho mẫu OLL này',
    ollWhyHeading: 'Cách nhận diện & giải thích OLL',
    ollTryNewBlindBtn: 'Thử tự làm đề OLL mới (ẩn đáp án)',
    continueToPllBtn: 'Học tiếp PLL · Hai bước & AUF',
    pllMilestoneBadge: 'Mốc 3 · PLL hai bước & AUF',
    pllHeading: 'PLL · Hai bước & AUF',
    pllPresetFull: 'Đề đủ 2 bước',
    pllPresetAuf: 'Chỉ chỉnh AUF',
    pllNewScramble: 'Đề PLL mới',
    pllSectionLabel: 'Luyện mẫu PLL & AUF (chọn mẫu đổi ngẫu nhiên hướng U)',
    pllCornersGroup: '2 mẫu góc (Bước 1 · Đèn pha)',
    pllEdgesGroup: '4 mẫu cạnh & AUF (Bước 2 · Thanh & vòng cạnh)',
    pllPhaseCorners: (headlights: number) => `Bước 1 · Góc (${headlights}/4 đèn pha)`,
    pllPhaseEdges: (bars: number) => `Bước 2 · Cạnh (${bars}/4 thanh)`,
    pllPhaseAuf: 'Bước cuối · Chỉnh U (AUF)',
    pllPhaseDone: 'Khối đã hoàn tất',
    pllPhaseBlocked: 'Cần xong F2L + OLL',
    pllSelfPracticeBanner: 'Chế độ tự luyện PLL (ẩn đáp án) — Quan sát màu bên, đèn pha và thanh để nhận diện, chỉ mở gợi ý khi cần.',
    pllStatusReadyLevel0: (phase: 'corners' | 'edges' | 'auf') => phase === 'corners'
      ? 'Bước 1 (Góc): tìm cặp đèn pha (2 góc cùng màu bên) để nhận diện đổi góc kề hay chéo, tự xoay hoặc mở Mức 1.'
      : phase === 'edges'
        ? 'Bước 2 (Cạnh · 4 góc đã khớp): tìm thanh đầy và chiều vòng màu cạnh (Ua/Ub/H/Z), tự xoay hoặc mở Mức 1.'
        : 'Bước cuối (AUF · đã xong PLL): xoay 1 nước mặt trên khớp màu tâm bên để giải hoàn chỉnh khối.',
    pllStatusReadyLevel1: (name: string, equiv: string) => equiv
      ? `Nhận diện ${name} — tô sáng các sticker màu bên cần đổi chỗ. Hướng U tương đương: ${equiv}.`
      : `Nhận diện ${name} — tô sáng các sticker màu bên cần đổi chỗ và vị trí đích.`,
    pllStatusReadyLevel2: (name: string, moves: string) => `${name}: thực hiện ${moves}.`,
    pllStatusMidCluster: (name: string, left: number) => `Đang đi tiếp cụm ${name} (còn ${left} nước) — tầng dưới và mặt trên sẽ tự khôi phục khi xong cụm.`,
    pllStatusMidClusterSolo: 'Đang ở giữa chuỗi xoay (tầng dưới/tâm tạm dịch). Hãy tự xoay tiếp hoàn tất cụm hoặc mở Mức 1/2 nếu cần gợi ý.',
    pllStatusBlocked: 'F2L hoặc mặt trên (OLL) đang tạm lệch. Bấm Hoàn tác hoặc khôi phục hai tầng đầu + mặt trên để tiếp tục PLL.',
    pllStatusCornersJustSolved: 'Đã khớp xong 4 góc tầng cuối! Chuyển sang Bước 2 (PLL cạnh) — tự quan sát thanh & màu cạnh hoặc mở Mức 1.',
    pllStatusEdgesJustSolved: 'Đã xong hoán vị cạnh! Chỉ còn 1 nước chỉnh U cuối (AUF) để hoàn tất toàn bộ khối.',
    pllStatusAssistedTag: 'Hoàn thành PLL + AUF (giải trọn khối 3×3) với trợ giúp.',
    pllStatusIndependentTag: 'Hoàn thành PLL + AUF (giải trọn khối 3×3) độc lập!',
    pllStatusUnavailable: 'Bộ giải PLL trên thiết bị tạm không khả dụng. Hãy bấm Thử lại.',
    pllStepCluster: 'Chuỗi nước cho bước PLL này',
    pllWhyHeading: 'Cách nhận diện & giải thích PLL',
    pllTryNewBlindBtn: 'Thử tự giải đề PLL mới (ẩn đáp án)',
    continueToCfopBtn: 'Thử tự giải trọn khối 3×3 (CFOP)',
    cfopMilestoneBadge: 'Mốc 3 · Tự giải trọn khối CFOP',
    cfopHeading: 'Tự giải trọn khối · CFOP',
    cfopNewScramble: 'Đề mới',
    cfopRunLabel: 'Tiến trình trên cùng một đề',
    cfopAssistIndependent: 'Tự lực',
    cfopAssistUsed: (level: number) => `Đã mở Mức ${level}`,
    cfopStageShort: { cross: 'Cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL', auf: 'AUF' } as const,
    cfopStageSolo: (stage: 'cross' | 'f2l' | 'oll' | 'pll' | 'auf', f2lCount: number) => stage === 'cross'
      ? 'Chặng 1/5 · Cross trắng: tự dựng dấu cộng ở đáy D, chỉ mở gợi ý khi thật sự bí.'
      : stage === 'f2l'
        ? `Chặng 2/5 · F2L (${f2lCount}/4 khe): tự ghép các cặp còn lại, chỉ mở gợi ý khi cần.`
        : stage === 'oll'
          ? 'Chặng 3/5 · OLL hai bước: tự đưa mặt trên về đồng màu vàng, giữ nguyên F2L.'
          : stage === 'pll'
            ? 'Chặng 4/5 · PLL hai bước: tự hoán vị góc rồi cạnh tầng cuối.'
            : 'Chặng 5/5 · AUF: xoay 1 nước mặt trên khớp tâm bên để hoàn tất khối!',
    cfopSelfPracticeBanner: 'Chế độ tự giải trọn khối (mặc định ẩn gợi ý) — Tự đi hết Cross → F2L → OLL → PLL → AUF trên cùng đề.',
    cfopStatusIndependentTag: 'Tự giải trọn khối 3×3 độc lập (không dùng gợi ý)!',
    cfopStatusAssistedTag: 'Hoàn thành trọn khối 3×3 (có dùng trợ giúp).',
    cfopSummaryTitle: 'Tóm tắt từng chặng',
    cfopSummaryIndependent: 'Tự lực',
    cfopSummaryAssisted: (level: number) => `Mức ${level}`,
    cfopTryNewBlindBtn: 'Tự giải đề trọn khối mới (ẩn gợi ý)',
    llMilestoneBadge: 'Mốc 3 · Luyện 57 OLL & 21 PLL',
    llHeading: 'Luyện tầng cuối · 57 OLL / 21 PLL',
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
    llGuessLabel: 'Đoán tên mẫu trước khi mở đáp án (1 lần chấm/lượt)',
    llGuessDisabledSpecific: 'Chế độ chọn mẫu đã hiện tên — tắt chấm đoán nhận diện.',
    llGuessLockedAfterReveal: 'Đã mở gợi ý — lượt này không cộng điểm nhận diện.',
    llGuessCorrectMsg: (id: string) => `Chính xác! Đây là ${id}. Hãy tự xoay giải trên khối 3D.`,
    llGuessWrongMsg: (guess: string, actual: string) => `Bạn chọn ${guess}, đáp án đúng là ${actual}. Tự xoay tiếp hoặc mở cụm gợi ý.`,
    llHintChunkBtn: (shown: number, total: number) => shown === 0
      ? `Mở cụm 1/${total}`
      : shown < total
        ? `Mở cụm tiếp (${shown + 1}/${total})`
        : `Đã mở hết (${total}/${total})`,
    llDemoBtn: 'Xem mẫu chậm',
    llStopDemoBtn: 'Dừng mẫu',
    llStatusPrompt: (kind: 'oll' | 'pll') => kind === 'oll'
      ? 'Quan sát mặt trên và màu bên để đoán mẫu OLL, rồi tự xoay đưa mặt trên đồng màu (chấp nhận mọi lời giải giữ F2L).'
      : 'Quan sát đèn pha, thanh và màu bên để đoán mẫu PLL, rồi tự xoay giải hoàn chỉnh khối 3×3.',
    llStatusWeakEmpty: (kind: 'oll' | 'pll') => `Chưa có mẫu ${kind.toUpperCase()} hay nhầm nào (đoán sai hoặc đã mở gợi ý). Hãy luyện ở chế độ Trộn hoặc Theo nhóm trước.`,
    llStatusSolvedSolo: (id: string) => `Tuyệt vời! Bạn đã tự xoay xong ${id} không cần gợi ý.`,
    llStatusSolvedHinted: (id: string) => `Đã hoàn tất ${id} (có mở gợi ý). Bấm Đổi góc U hoặc Mẫu mới để ôn tiếp.`,
    llAnswerHeading: 'Đáp án & cụm gợi ý',
    llSourceLabel: 'Nguồn công thức',
    llStatsGuess: (c: number, t: number) => `Đoán đúng: ${c}/${t}`,
    llStatsSolo: (s: number, t: number) => `Tự xoay: ${s}/${t}`,
    llStatsHints: (h: number) => `Gợi ý: ${h}`,
    llStatsWeak: (w: number) => `Hay nhầm: ${w}`,
    llStorageLocalNote: 'Thống kê luyện 57 OLL / 21 PLL lưu riêng trên thiết bị (không ghi đè bài CFOP hay lịch sử thi đấu).',
    llStorageMemoryNote: 'Trình duyệt đang chặn lưu cục bộ — thống kê luyện tầng cuối chỉ giữ trong phiên hiện tại.',
    legendPLLPiece: 'Màu bên cần hoán vị',
    legendPLLSlot: 'Vị trí đích sau cụm',
    ollEquivHint: (equiv: string) => `Hướng U tương đương: ${equiv}`,
    legendOLLPiece: 'Màu mặt trên ở mặt bên',
    legendOLLSlot: 'Vị trí đích mặt trên',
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
    scopeNotice: 'Full 3×3 CFOP track unlocked: Cross, F2L, OLL, PLL, and Full Solo Solve on one scramble.',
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
    continueToOllBtn: 'Continue to OLL · 2-Look',
    ollMilestoneBadge: 'Milestone 3 · 2-Look OLL',
    ollHeading: 'OLL · Two-Look',
    ollPresetEdge: 'Random edge',
    ollPresetCorner: 'Random corner',
    ollNewScramble: 'New OLL case',
    ollSectionLabel: 'Practice OLL cases (randomizes U angle on click)',
    ollEdgesGroup: '3 Edge cases (Step 1)',
    ollCornersGroup: '7 Corner cases (Step 2)',
    ollPhaseEdges: (n: number) => `Step 1 · Edges (${n}/4)`,
    ollPhaseCorners: (n: number) => `Step 2 · Corners (${n}/4)`,
    ollPhaseDone: 'Top face oriented',
    ollPhaseBlocked: 'F2L incomplete',
    ollSelfPracticeBanner: 'OLL self-practice (answer hidden) — Read the top & side stickers to recognize the case; open help only if stuck.',
    ollStatusReadyLevel0: (phase: 'edges' | 'corners') => phase === 'edges'
      ? 'Step 1 (Edges): read the top face to recognize the edge pattern, turn solo or open Level 1.'
      : 'Step 2 (Corners · 4 edges done): read top and side stickers to identify the corner case, turn solo or open Level 1.',
    ollStatusReadyLevel1: (name: string, equiv: string) => equiv
      ? `Recognized ${name} — highlighting side top-color stickers. Equivalent U angles: ${equiv}.`
      : `Recognized ${name} — highlighting side top-color stickers and their top-face targets.`,
    ollStatusReadyLevel2: (name: string, moves: string) => `${name}: apply ${moves}.`,
    ollStatusMidCluster: (name: string, left: number) => `Continuing ${name} (${left} move(s) left) — F2L restores when the sequence finishes.`,
    ollStatusMidClusterSolo: 'Mid-sequence (F2L is temporarily open). Continue turning on your own or open Level 1/2 if you need a hint.',
    ollStatusF2LBroken: 'The first two layers (F2L) are currently open. Press Undo or restore F2L to continue OLL.',
    ollStatusEdgesJustSolved: 'All 4 top edges are oriented! Continuing to Step 2 (OLL corners) — try solo or open Level 1.',
    ollStatusGoalReached: 'Awesome! The top face is solid and the first two layers (Cross + 4 F2L pairs) are intact.',
    ollStatusAssistedTag: 'Completed 2-Look OLL with assistance.',
    ollStatusIndependentTag: 'Completed 2-Look OLL independently (no hints used)!',
    ollStatusUnavailable: 'The local OLL solver is temporarily unavailable. Please press Retry.',
    ollStepCluster: 'Algorithm for this OLL case',
    ollWhyHeading: 'Recognition & OLL explanation',
    ollTryNewBlindBtn: 'Try a new OLL case solo (answer hidden)',
    continueToPllBtn: 'Continue to PLL · 2-Look & AUF',
    pllMilestoneBadge: 'Milestone 3 · 2-Look PLL & AUF',
    pllHeading: 'PLL · Two-Look & AUF',
    pllPresetFull: 'Full 2-look case',
    pllPresetAuf: 'AUF only',
    pllNewScramble: 'New PLL case',
    pllSectionLabel: 'Practice PLL & AUF cases (randomizes U angle)',
    pllCornersGroup: '2 Corner cases (Step 1 · Headlights)',
    pllEdgesGroup: '4 Edge cases & AUF (Step 2 · Bars & cycle)',
    pllPhaseCorners: (headlights: number) => `Step 1 · Corners (${headlights}/4 headlights)`,
    pllPhaseEdges: (bars: number) => `Step 2 · Edges (${bars}/4 bars)`,
    pllPhaseAuf: 'Final step · Align U (AUF)',
    pllPhaseDone: 'Cube solved',
    pllPhaseBlocked: 'Needs F2L + OLL',
    pllSelfPracticeBanner: 'PLL self-practice (answer hidden) — Read side colors, headlights, and bars; open help only if stuck.',
    pllStatusReadyLevel0: (phase: 'corners' | 'edges' | 'auf') => phase === 'corners'
      ? 'Step 1 (Corners): look for corner headlights to tell adjacent vs diagonal swap; turn solo or open Level 1.'
      : phase === 'edges'
        ? 'Step 2 (Edges · corners aligned): check for a solid bar and edge cycle (Ua/Ub/H/Z); turn solo or open Level 1.'
        : 'Final step (AUF · PLL done): turn the top face once to match side centers and finish the cube.',
    pllStatusReadyLevel1: (name: string, equiv: string) => equiv
      ? `Recognized ${name} — highlighting side stickers to permute. Equivalent U angles: ${equiv}.`
      : `Recognized ${name} — highlighting side stickers to permute and their landing spots.`,
    pllStatusReadyLevel2: (name: string, moves: string) => `${name}: apply ${moves}.`,
    pllStatusMidCluster: (name: string, left: number) => `Continuing ${name} (${left} move(s) left) — lower layers and top face restore when the sequence finishes.`,
    pllStatusMidClusterSolo: 'Mid-sequence (layers/centers temporarily shifted). Continue turning on your own or open Level 1/2 if you need a hint.',
    pllStatusBlocked: 'F2L or the top face (OLL) is currently broken. Press Undo or restore F2L + OLL to continue PLL.',
    pllStatusCornersJustSolved: 'All 4 last-layer corners aligned! Moving to Step 2 (PLL edges) — read the bar & edges or open Level 1.',
    pllStatusEdgesJustSolved: 'Edges permuted! Only one final U alignment (AUF) remains to solve the cube.',
    pllStatusAssistedTag: 'Completed PLL + AUF (full 3×3 solved) with assistance.',
    pllStatusIndependentTag: 'Completed PLL + AUF (full 3×3 solved) independently!',
    pllStatusUnavailable: 'The local PLL solver is temporarily unavailable. Please press Retry.',
    pllStepCluster: 'Algorithm for this PLL step',
    pllWhyHeading: 'Recognition & PLL explanation',
    pllTryNewBlindBtn: 'Try a new PLL case solo (answer hidden)',
    continueToCfopBtn: 'Try Full Solo Solve (CFOP 3×3)',
    cfopMilestoneBadge: 'Milestone 3 · Full CFOP Solo',
    cfopHeading: 'Full Solo Solve · CFOP',
    cfopNewScramble: 'New scramble',
    cfopRunLabel: 'Progress on this scramble',
    cfopAssistIndependent: 'Solo',
    cfopAssistUsed: (level: number) => `Used Lv.${level}`,
    cfopStageShort: { cross: 'Cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL', auf: 'AUF' } as const,
    cfopStageSolo: (stage: 'cross' | 'f2l' | 'oll' | 'pll' | 'auf', f2lCount: number) => stage === 'cross'
      ? 'Stage 1/5 · White Cross: build the bottom cross solo; open hints only if stuck.'
      : stage === 'f2l'
        ? `Stage 2/5 · F2L (${f2lCount}/4 slots): pair and insert the remaining slots solo.`
        : stage === 'oll'
          ? 'Stage 3/5 · 2-Look OLL: orient the top face solid yellow while keeping F2L intact.'
          : stage === 'pll'
            ? 'Stage 4/5 · 2-Look PLL: permute last-layer corners then edges.'
            : 'Stage 5/5 · AUF: align the top face with side centers to finish the cube!',
    cfopSelfPracticeBanner: 'Full solo solve (hints off by default) — Go all the way from Cross → F2L → OLL → PLL → AUF on one scramble.',
    cfopStatusIndependentTag: 'Solved the full 3×3 cube independently (no hints used)!',
    cfopStatusAssistedTag: 'Completed the full 3×3 cube (with assistance).',
    cfopSummaryTitle: 'Stage breakdown',
    cfopSummaryIndependent: 'Solo',
    cfopSummaryAssisted: (level: number) => `Lv.${level}`,
    cfopTryNewBlindBtn: 'Start a new full solo scramble (hints off)',
    llMilestoneBadge: 'Milestone 3 · 57 OLL & 21 PLL',
    llHeading: 'Last Layer · 57 OLL / 21 PLL',
    llKindOll: '57 OLL',
    llKindPll: '21 PLL',
    llModeMix: 'Mix all',
    llModeGroup: 'By group',
    llModeWeak: 'Weak cases',
    llModeSpecific: 'Pick case',
    llGroupLabel: 'Case group',
    llCaseLabel: 'Specific case',
    llRotateUBtn: 'Rotate U',
    llNextCaseBtn: 'New case',
    llGuessLabel: 'Guess the case before revealing (scored once per round)',
    llGuessDisabledSpecific: 'Specific case mode shows the name — recognition guessing is disabled.',
    llGuessLockedAfterReveal: 'Hint revealed — recognition score is locked for this round.',
    llGuessCorrectMsg: (id: string) => `Correct! That is ${id}. Now solve it on the 3D cube.`,
    llGuessWrongMsg: (guess: string, actual: string) => `You picked ${guess}; the case is ${actual}. Keep solving or reveal a trigger.`,
    llHintChunkBtn: (shown: number, total: number) => shown === 0
      ? `Reveal chunk 1/${total}`
      : shown < total
        ? `Next chunk (${shown + 1}/${total})`
        : `All revealed (${total}/${total})`,
    llDemoBtn: 'Slow demo',
    llStopDemoBtn: 'Stop demo',
    llStatusPrompt: (kind: 'oll' | 'pll') => kind === 'oll'
      ? 'Read the top face and side stickers to guess the OLL case, then orient the top face (any F2L-preserving solution counts).'
      : 'Read headlights, bars, and side colors to guess the PLL case, then finish the 3×3 cube.',
    llStatusWeakEmpty: (kind: 'oll' | 'pll') => `No weak ${kind.toUpperCase()} cases yet (missed guesses or revealed hints). Practice in Mix or By group first.`,
    llStatusSolvedSolo: (id: string) => `Awesome! You solved ${id} cleanly without hints.`,
    llStatusSolvedHinted: (id: string) => `Completed ${id} (with hints). Press Rotate U or New case to keep drilling.`,
    llAnswerHeading: 'Answer & trigger hints',
    llSourceLabel: 'Algorithm source',
    llStatsGuess: (c: number, t: number) => `Guessed: ${c}/${t}`,
    llStatsSolo: (s: number, t: number) => `Clean: ${s}/${t}`,
    llStatsHints: (h: number) => `Hints: ${h}`,
    llStatsWeak: (w: number) => `Weak: ${w}`,
    llStorageLocalNote: '57 OLL / 21 PLL trainer stats are stored separately on this device (never overwrites CFOP progress or solve history).',
    llStorageMemoryNote: 'Local storage is unavailable — last-layer trainer stats are kept in memory for this session only.',
    legendPLLPiece: 'Side stickers to permute',
    legendPLLSlot: 'Destination after cluster',
    ollEquivHint: (equiv: string) => `Equivalent U turns: ${equiv}`,
    legendOLLPiece: 'Top color on sides',
    legendOLLSlot: 'Top-face target',
    f2lTryNewBlindBtn: 'Try a new F2L case solo (hints off)',
    f2lFourTryNewBlindBtn: 'Try a new 4-pair scramble solo (0/4, hints off)',
    backToCrossBtn: 'Back to Cross lesson',
    legendF2LPiece: 'Target corner & edge',
    legendF2LSlot: 'Target slot / landing',
  },
} as const;
