import { buildPredicateTables, compileMove, Cube, FACE_NAMES, parseMove } from '@rubik/engine';
import type { CubeState } from '@rubik/engine';
import { lastLayerName } from './case-names';
import { ollCaseName, pllCaseName, slotIdToName } from './copy';
import type { CoachLang } from './copy';
import { recognizeF2L } from './f2l-recognition';
import { f2lMoveHighlights, f2lPieceCues, isF2LLesson, pickF2LSlot } from './f2l-ui';
import type { CoachLessonKind, F2LPlanState } from './f2l-ui';
import type { PlanRow } from './live-route';
import { LL_CASES, LL_GROUPS } from './ll-cases';
import { recognizeOLL } from './oll';
import { ollMoveHighlights } from './oll-ui';
import type { OLLPlanState } from './oll-ui';
import { isSingleFaceTurn, landingStickers } from './piece-arrow';
import { recognizePLL } from './pll';
import { pllMoveHighlights } from './pll-ui';
import type { PLLPlanState } from './pll-ui';
import type { OLLCase, PLLCase, VerifiedStep } from './protocol';
import { formatViewMove } from './view-notation';
import type { ViewFaces } from './view-notation';

const TABLES = buildPredicateTables();
const SLICE_MOVE_RE = /^[MES]['2]?$/;
const ROTATION_MOVE_RE = /^[xyz]['2]?$/;
const WIDE_MOVE_RE = /^(?:[2-9]?[URFDLB]w|[urfdlb])['2]?$/;

export interface CrossEdgeFocus {
  from: number[];
  to: number[];
  colors: number[];
}

export interface CoachArrowSpec {
  move: string;
  from: number[];
  to: number[];
}

export interface CoachHighlightSpec {
  highlight: number[];
  target: number[];
  dim: boolean;
  outline?: boolean;
  f2l?: boolean;
}

export interface ResolvedCoachVisuals {
  activeSlotId?: string;
  peekStickerId?: number;
  arrow?: CoachArrowSpec;
  highlight?: CoachHighlightSpec;
}

export interface CoachVisualInput {
  cube: Cube;
  lessonKind: CoachLessonKind;
  showPlan: boolean;
  assistance: 0 | 1 | 2 | 3;
  finished: boolean;
  targetCenter?: number;
  frontCenter?: number;
  guideRow?: PlanRow | undefined;
  explicitF2LSlotId?: string | undefined;
  selectedF2LSlotId?: string | undefined;
  currentStep?: VerifiedStep | undefined;
  f2lPlan?: F2LPlanState | undefined;
  ollPlan?: OLLPlanState | undefined;
  pllPlan?: PLLPlanState | undefined;
}

function colorPairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/** Locate all unsolved Cross edges on the real cube state in [crossColor, sideColor] order. */
export function findUnsolvedCrossEdges(state: CubeState, targetCenter = 0): CrossEdgeFocus[] {
  let crossFace = -1;
  for (let f = 0; f < 6; f++) {
    if (state[f * 9 + 4] === targetCenter) {
      crossFace = f;
      break;
    }
  }
  if (crossFace < 0) return [];

  const edgesByColors = new Map<string, number[]>();
  for (const stickers of Object.values(TABLES.edges)) {
    const c0 = state[stickers[0]!]!;
    const c1 = state[stickers[1]!]!;
    edgesByColors.set(colorPairKey(c0, c1), stickers);
  }

  const unsolved: CrossEdgeFocus[] = [];
  const crossEdges = TABLES.faces[FACE_NAMES[crossFace]!]!.crossEdges;
  for (const edge of crossEdges) {
    const s0 = edge.stickers[0]!;
    const s1 = edge.stickers[1]!;
    const targetC0 = state[Math.floor(s0 / 9) * 9 + 4]!;
    const targetC1 = state[Math.floor(s1 / 9) * 9 + 4]!;
    if (state[s0] === targetC0 && state[s1] === targetC1) continue;
    const pos = edgesByColors.get(colorPairKey(targetC0, targetC1));
    if (!pos) continue;
    const from0 = pos.find(i => state[i] === targetC0)!;
    const from1 = pos.find(i => state[i] === targetC1)!;
    unsolved.push({
      from: [from0, from1],
      to: [s0, s1],
      colors: [targetC0, targetC1],
    });
  }
  return unsolved;
}

function pickCrossFocusForMove(
  state: CubeState,
  move: string | undefined,
  targetCenter: number,
): CrossEdgeFocus | undefined {
  const unsolved = findUnsolvedCrossEdges(state, targetCenter);
  if (!unsolved.length) return undefined;
  if (!isSingleFaceTurn(move)) return unsolved[0];

  const perm = compileMove(parseMove(move, 3), 3);
  const moving = unsolved.filter(e => e.from.some(i => perm[i] !== i));
  if (!moving.length) {
    // Move may align a cross destination slot (e.g. D/D' setup) or prepare an X-Cross F2L piece.
    const slotMoved = unsolved.find(e => e.to.some(i => perm[i] !== i));
    return slotMoved ?? unsolved[0];
  }
  // Prefer an edge that this single turn places directly into its solved target.
  const direct = moving.find(e => perm[e.from[0]!] === e.to[0] && perm[e.from[1]!] === e.to[1]);
  if (direct) return direct;
  // Next prefer an edge whose target color lands onto the target cross face.
  const crossFace = Math.floor(moving[0]!.to[0]! / 9);
  const toCrossFace = moving.find(e => Math.floor(perm[e.from[0]!]! / 9) === crossFace);
  return toCrossFace ?? moving[0];
}

function sameMoves(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  return Boolean(a && b && a.length === b.length && a.every((m, idx) => m === b[idx]));
}

function pickF2LSlotForGuide(
  rec: ReturnType<typeof recognizeF2L>,
  guideRow: PlanRow,
  move: string | undefined,
  explicitSlotId?: string,
  selectedSlotId?: string,
) {
  if (guideRow.goal) {
    const byGoal = rec.slots.find(s => s.id === guideRow.goal);
    if (byGoal) return byGoal;
  }
  const preferred = explicitSlotId ?? selectedSlotId;
  if (preferred) {
    const byPref = rec.slots.find(s => !s.solved && s.id === preferred);
    if (byPref) return byPref;
  }
  if (isSingleFaceTurn(move)) {
    const perm = compileMove(parseMove(move, 3), 3);
    const touched = rec.slots.find(s => !s.solved && (
      s.corner.stickers.some(i => perm[i] !== i) || s.edge.stickers.some(i => perm[i] !== i)
    ));
    if (touched) return touched;
  }
  return pickF2LSlot(rec, preferred);
}

/**
 * Single source of truth for 3D visual overlays (highlights, F2L borders, peek target,
 * and 3D turn arrow).
 *
 * Invariants:
 * - Finished or Try Solo (`!showPlan && assistance === 0`): always empty (no hints leaked).
 * - Plan visible (`showPlan === true`): strictly follows `guideRow` (`guide.rows[0]`) and the
 *   live `cube.state`. Clears cleanly while waiting (`!guideRow`) so stale secondary plans
 *   never conflict with move chips, key hint, or Demo.
 * - 3D arrow is emitted ONLY for single outer face turns (`^[URFDLB]['2]?$`), never for
 *   slice turns (`M/E/S`), wide turns (`Rw/Fw/...`), or whole-cube rotations (`x/y/z`).
 * - Spot Piece (`!showPlan && assistance === 1`): highlights pieces/targets only, never emits
 *   a 3D turn arrow.
 */
export function resolveCoachVisuals(input: CoachVisualInput): ResolvedCoachVisuals {
  const {
    cube,
    lessonKind,
    showPlan,
    assistance,
    finished,
    targetCenter = 0,
    frontCenter = 2,
    guideRow,
    explicitF2LSlotId,
    selectedF2LSlotId,
    currentStep,
    f2lPlan,
    ollPlan,
    pllPlan,
  } = input;

  if (finished || (!showPlan && assistance === 0)) {
    return {};
  }

  // --- Mode 1: Active live plan (`showPlan === true`) -> single source of truth is `guideRow`. ---
  if (showPlan) {
    if (!guideRow || !guideRow.moves.length) {
      return {};
    }
    const m0 = guideRow.moves[0]!;
    const canArrow = isSingleFaceTurn(m0);

    if (guideRow.stage === 'cross') {
      const focus = pickCrossFocusForMove(cube.state, m0, targetCenter);
      if (!focus) {
        return canArrow ? { arrow: { move: m0, from: [], to: [] } } : {};
      }
      const peekStickerId = focus.from[0];
      if (canArrow) {
        const rings = landingStickers(m0, focus.from, focus.to);
        return {
          ...(peekStickerId !== undefined ? { peekStickerId } : {}),
          arrow: { move: m0, from: focus.from, to: focus.to },
          highlight: { highlight: rings.highlight, target: rings.target, dim: true, outline: true },
        };
      }
      return {
        ...(peekStickerId !== undefined ? { peekStickerId } : {}),
        highlight: { highlight: focus.from, target: focus.to, dim: true, outline: true },
      };
    }

    if (guideRow.stage === 'f2l') {
      const rec = recognizeF2L(cube.state, targetCenter);
      const slot = pickF2LSlotForGuide(rec, guideRow, m0, explicitF2LSlotId, selectedF2LSlotId);
      if (!slot) {
        return canArrow ? { arrow: { move: m0, from: [], to: [] } } : {};
      }
      const corner = slot.corner.stickers;
      const edge = slot.edge.stickers;
      const targetCorner = slot.corner.targetStickers;
      const targetEdge = slot.edge.targetStickers;
      const cues = f2lPieceCues(corner, edge, targetCorner, targetEdge);
      const hasHighlight = cues.highlight.length > 0 || cues.target.length > 0 || cues.twist.length > 0;
      const arrow = canArrow
        ? (() => {
            const h = f2lMoveHighlights(m0, corner, edge, targetCorner, targetEdge);
            return { move: m0, from: h.arrowFrom, to: h.arrowTo };
          })()
        : undefined;
      const peekStickerId = corner[0];
      return {
        activeSlotId: slot.id,
        ...(peekStickerId !== undefined ? { peekStickerId } : {}),
        ...(arrow ? { arrow } : {}),
        // Preserve approved #156 F2L orange/blue square borders & full bright colors (dim: false).
        ...(hasHighlight
          ? {
              highlight: {
                highlight: cues.highlight,
                target: [...cues.target, ...cues.twist],
                dim: false,
                f2l: true,
              },
            }
          : {}),
      };
    }

    if (guideRow.stage === 'oll') {
      const rec = recognizeOLL(cube.state, targetCenter, frontCenter);
      let focus: number[] = [];
      let target: number[] = [];
      if (rec.f2lSolved && !rec.ollSolved) {
        focus = rec.focus.slice();
        target = rec.target.slice();
      } else if (ollPlan && sameMoves(ollPlan.remaining, guideRow.moves)) {
        focus = ollPlan.focus.slice();
        target = ollPlan.target.slice();
      }
      const peekStickerId = focus[0];
      if (!focus.length && !target.length) {
        // Mid-algorithm when F2L is temporarily open: keep accurate face-turn arrow without dimming wrong stickers.
        return canArrow ? { arrow: { move: m0, from: [], to: [] } } : {};
      }
      if (canArrow) {
        const h = ollMoveHighlights(m0, focus, target);
        return {
          ...(peekStickerId !== undefined ? { peekStickerId } : {}),
          arrow: { move: m0, from: h.arrowFrom, to: h.arrowTo },
          highlight: { highlight: h.highlight, target: h.target, dim: true, outline: true },
        };
      }
      return {
        ...(peekStickerId !== undefined ? { peekStickerId } : {}),
        highlight: { highlight: focus, target, dim: true, outline: true },
      };
    }

    // PLL or AUF
    const rec = recognizePLL(cube.state, targetCenter, frontCenter);
    let focus: number[] = [];
    let target: number[] = [];
    if (rec.f2lSolved && rec.ollSolved && rec.phase !== 'done') {
      focus = rec.focus.slice();
    } else if (pllPlan && sameMoves(pllPlan.remaining, guideRow.moves)) {
      focus = pllPlan.focus.slice();
      target = pllPlan.target.slice();
    }
    const peekStickerId = focus[0];
    if (!focus.length && !target.length) {
      return canArrow ? { arrow: { move: m0, from: [], to: [] } } : {};
    }
    if (canArrow) {
      const h = pllMoveHighlights(m0, focus, target);
      return {
        ...(peekStickerId !== undefined ? { peekStickerId } : {}),
        arrow: { move: m0, from: h.arrowFrom, to: h.arrowTo },
        highlight: { highlight: h.highlight, target: h.target, dim: true, outline: true },
      };
    }
    return {
      ...(peekStickerId !== undefined ? { peekStickerId } : {}),
      highlight: { highlight: focus, target, dim: true, outline: true },
    };
  }

  // --- Mode 2: Spot Piece (`!showPlan && assistance === 1`) -> pieces/targets only, NEVER an arrow. ---
  if (lessonKind === 'pll') {
    let focus: number[] = [];
    let target: number[] = [];
    if (pllPlan) {
      focus = pllPlan.focus.slice();
      target = pllPlan.target.slice();
    } else {
      const rec = recognizePLL(cube.state, targetCenter, frontCenter);
      if (rec.f2lSolved && rec.ollSolved && rec.phase !== 'done') focus = rec.focus.slice();
    }
    if (!focus.length && !target.length) return {};
    return {
      ...(focus[0] !== undefined ? { peekStickerId: focus[0] } : {}),
      highlight: { highlight: focus, target, dim: true, outline: true },
    };
  }

  if (lessonKind === 'oll') {
    let focus: number[] = [];
    let target: number[] = [];
    if (ollPlan) {
      focus = ollPlan.focus.slice();
      target = ollPlan.target.slice();
    } else {
      const rec = recognizeOLL(cube.state, targetCenter, frontCenter);
      if (rec.f2lSolved && !rec.ollSolved) {
        focus = rec.focus.slice();
        target = rec.target.slice();
      }
    }
    if (!focus.length && !target.length) return {};
    return {
      ...(focus[0] !== undefined ? { peekStickerId: focus[0] } : {}),
      highlight: { highlight: focus, target, dim: true, outline: true },
    };
  }

  if (isF2LLesson(lessonKind)) {
    let corner: number[] = [];
    let edge: number[] = [];
    let targetCorner: number[] = [];
    let targetEdge: number[] = [];
    let activeSlotId: string | undefined;
    if (f2lPlan) {
      corner = f2lPlan.corner.slice();
      edge = f2lPlan.edge.slice();
      targetCorner = f2lPlan.targetCorner.slice();
      targetEdge = f2lPlan.targetEdge.slice();
      activeSlotId = f2lPlan.step.goal;
    } else {
      const rec = recognizeF2L(cube.state, targetCenter);
      const slot = pickF2LSlot(rec, explicitF2LSlotId ?? selectedF2LSlotId);
      if (slot && !slot.solved) {
        corner = slot.corner.stickers.slice();
        edge = slot.edge.stickers.slice();
        targetCorner = slot.corner.targetStickers.slice();
        targetEdge = slot.edge.targetStickers.slice();
        activeSlotId = slot.id;
      }
    }
    if (!corner.length && !edge.length) return {};
    const cues = f2lPieceCues(corner, edge, targetCorner, targetEdge);
    if (!cues.highlight.length && !cues.target.length && !cues.twist.length) return {};
    return {
      ...(activeSlotId ? { activeSlotId } : {}),
      ...(corner[0] !== undefined ? { peekStickerId: corner[0] } : {}),
      highlight: {
        highlight: cues.highlight,
        target: [...cues.target, ...cues.twist],
        dim: false,
        f2l: true,
      },
    };
  }

  // Cross Spot Piece
  const stepFocus = currentStep?.focus[0];
  const focus = stepFocus ?? findUnsolvedCrossEdges(cube.state, targetCenter)[0];
  if (!focus) return {};
  return {
    ...(focus.from[0] !== undefined ? { peekStickerId: focus.from[0] } : {}),
    highlight: { highlight: focus.from.slice(), target: focus.to.slice(), dim: true, outline: true },
  };
}

function nonFaceMoveNote(move: string | undefined, lang: CoachLang, faces?: ViewFaces): string {
  if (!move || isSingleFaceTurn(move)) return '';
  const shown = formatViewMove(move, faces);
  const vi = lang === 'vi';
  if (SLICE_MOVE_RE.test(move)) {
    return vi
      ? ` Nước lớp giữa ${shown}: xoay theo ký hiệu/phím gợi ý.`
      : ` Slice turn ${shown}: follow the notation and key hint.`;
  }
  if (WIDE_MOVE_RE.test(move)) {
    return vi
      ? ` Nước xoay 2 lớp ${shown}: xoay theo ký hiệu/phím gợi ý.`
      : ` Wide turn ${shown}: follow the notation and key hint.`;
  }
  if (ROTATION_MOVE_RE.test(move)) {
    return vi
      ? ` Xoay cả khối ${shown}: đổi góc cầm theo ký hiệu/phím gợi ý.`
      : ` Cube rotation ${shown}: regrip following the notation and key hint.`;
  }
  return '';
}

function formatLLIdentity(llCaseId: string, lang: CoachLang): string {
  const name = lastLayerName(llCaseId);
  const item = LL_CASES.find(c => c.id === llCaseId);
  const group = item ? LL_GROUPS[item.group][lang === 'vi' ? 0 : 1] : '';
  return group ? `${name} · ${group}` : name;
}

function formatF2LTargetLabel(row: PlanRow, lang: CoachLang): string {
  const colors = row.goal ? slotIdToName(row.goal, lang) : '';
  if (row.slotCode && colors) return `${row.slotCode} (${colors})`;
  return row.slotCode ?? colors;
}

/**
 * Generate a concise, evidence-based 1–2 sentence explanation (VI/EN) for the active
 * `PlanRow` inside `#coach-status`. Strictly grounded in verified row metadata and
 * real cube state — never fabricates move-saving numbers, and returns `''` for
 * recovery rows (which keep the dedicated recovery banner).
 */
export function explainPlanRow(
  row: PlanRow | undefined,
  cube: Cube,
  lang: CoachLang,
  faces?: ViewFaces,
  targetCenter = 0,
  frontCenter = 2,
): string {
  if (!row || !row.moves.length || row.recovery) return '';
  const vi = lang === 'vi';
  const note = nonFaceMoveNote(row.moves[0], lang, faces);

  if (row.stage === 'cross') {
    if (row.xxCross || row.technique === 'xxcross') {
      return (vi
        ? 'XX-Cross: hoàn thành Cross trắng đồng thời ghép sẵn 2 cặp F2L trong cùng chuỗi nước.'
        : 'XX-Cross: finishes the white Cross while solving 2 F2L pairs in the same sequence.') + note;
    }
    if (row.xCross || row.technique === 'xcross') {
      return (vi
        ? 'X-Cross: hoàn thành Cross trắng đồng thời ghép sẵn 1 cặp F2L ngay trong bước này.'
        : 'X-Cross: finishes the white Cross while solving 1 F2L pair in this step.') + note;
    }
    const missing = findUnsolvedCrossEdges(cube.state, targetCenter).length;
    if (missing > 0) {
      return (vi
        ? `Cross trắng: còn ${missing} cạnh chưa khớp; chuỗi này đưa toàn bộ Cross về đáy đúng màu tâm.`
        : `White Cross: ${missing} edge(s) left; this sequence aligns the Cross with the side centers.`) + note;
    }
    return (vi
      ? 'Cross trắng: hoàn tất căn chỉnh các cạnh đáy khớp đúng màu tâm.'
      : 'White Cross: finishes aligning the bottom edges with the side centers.') + note;
  }

  if (row.stage === 'f2l') {
    const slotTag = formatF2LTargetLabel(row, lang) || (vi ? 'F2L hiện tại' : 'current F2L pair');
    if (row.technique === 'pseudo') {
      return (vi
        ? `Pseudoslot: tạm xoay lệch tầng đáy để ghép và chèn cặp ${slotTag} cùng khe khác, rồi trả đáy về khớp Cross.`
        : `Pseudoslot: offsets the bottom layer to pair and insert ${slotTag} with another slot, then restores the Cross.`) + note;
    }
    if (row.technique === 'keyhole') {
      return (vi
        ? `Keyhole: mượn khe F2L còn trống bằng nước đáy để chèn mảnh còn thiếu cho cặp ${slotTag}, rồi trả đáy về khớp Cross.`
        : `Keyhole: borrows an open F2L slot with a bottom turn to insert the missing piece of ${slotTag}, then restores the Cross.`) + note;
    }
    if (row.technique === 'multislot') {
      return (vi
        ? `Multislot: chuỗi chèn cặp ${slotTag} đồng thời hoàn thành thêm cặp F2L khác trong một mạch.`
        : `Multislot: inserts ${slotTag} while solving an additional F2L pair in the same flow.`) + note;
    }
    if (row.technique === 'wv') {
      return (vi
        ? `WV · OLL Skip: cặp cuối ${slotTag} đã ghép cùng cạnh tầng trên đúng hướng; chèn chuỗi này để lật luôn mặt trên.`
        : `WV · OLL Skip: the last pair ${slotTag} is paired with top edges oriented; this insert orients the top face.`) + note;
    }
    if (row.technique === 'ollSkip') {
      return (vi
        ? `OLL Skip: chèn cặp cuối ${slotTag} đồng thời định hướng toàn bộ mặt trên để bỏ qua bước OLL.`
        : `OLL Skip: inserts the last pair ${slotTag} while orienting the top face to skip OLL.`) + note;
    }
    if (row.technique === 'sledge') {
      return (vi
        ? `Sledgehammer / Edge Control: vừa chèn cặp ${slotTag} vừa điều khiển hướng cạnh tầng trên cho OLL thuận lợi hơn.`
        : `Sledgehammer / Edge Control: inserts ${slotTag} while orienting top-layer edges for a cleaner OLL.`) + note;
    }
    if (row.technique === 'eo') {
      return (vi
        ? `Edge Control: chèn cặp cuối ${slotTag} đồng thời định hướng cả 4 cạnh tầng trên (không cần đúng vị trí) để vào thẳng ZBLL.`
        : `Edge Control: inserts the last pair ${slotTag} while orienting all 4 top edges (regardless of permutation) to set up ZBLL.`) + note;
    }

    const rec = recognizeF2L(cube.state, targetCenter);
    if (!rec.crossSolved) {
      return (vi
        ? `Đang giữa chuỗi chèn cặp ${slotTag}: hoàn tất các nước còn lại để đóng khe và khôi phục Cross.`
        : `Mid-sequence for ${slotTag}: finish the remaining turns to close the slot and restore the Cross.`) + note;
    }
    const slot = row.goal ? rec.slots.find(s => s.id === row.goal) : undefined;
    const caseType = slot?.caseType ?? row.pattern;
    let body: string;
    switch (caseType) {
      case 'top_paired':
        body = vi
          ? `Cặp ${slotTag} đã ghép sẵn trên tầng trên: đưa thẳng vào khe đích mà không phá Cross.`
          : `${slotTag} is already paired on the top layer: insert it directly while preserving the Cross.`;
        break;
      case 'top_separate':
        body = vi
          ? `Cặp ${slotTag} đang tách rời trên tầng trên: ghép góc với cạnh rồi chèn gọn vào khe đích.`
          : `${slotTag} pieces are separated on the top layer: pair the corner and edge, then insert into the slot.`;
        break;
      case 'corner_in_slot':
      case 'edge_in_slot':
        body = vi
          ? `Một mảnh của cặp ${slotTag} đang kẹt trong khe: rút lên tầng trên để ghép cặp rồi chèn lại.`
          : `One piece of ${slotTag} is trapped in a slot: extract it to the top layer to pair and insert.`;
        break;
      case 'corner_twisted':
      case 'edge_flipped':
      case 'both_misoriented':
        body = vi
          ? `Cặp ${slotTag} ở đúng khe nhưng lệch hướng: đưa ra tầng trên xoay đúng chiều rồi chèn lại.`
          : `${slotTag} is in its target slot but misoriented: take it out to reorient and reinsert.`;
        break;
      case 'same_wrong_slot':
      case 'split_slots':
      case 'edge_in_cross':
        body = vi
          ? `Cặp ${slotTag} đang mắc ở khe khác: tách mảnh ra tầng trên để ghép đúng cặp rồi đưa về khe đích.`
          : `${slotTag} is trapped in another slot: free the pieces to the top layer, pair, and insert.`;
        break;
      default:
        body = vi
          ? `Hoàn thiện cặp F2L ${slotTag} và giữ nguyên Cross cùng các khe đã giải.`
          : `Complete F2L pair ${slotTag} while preserving the Cross and solved slots.`;
        break;
    }
    return body + note;
  }

  if (row.stage === 'oll') {
    if (row.technique === 'zbll') {
      const zbllTag = row.llCaseId || 'ZBLL';
      return (vi
        ? `${zbllTag}: cả 4 cạnh mặt trên đã đúng hướng (tạo dấu cộng, chưa cần đúng vị trí); công thức một lượt này giải trọn tầng cuối mà không cần thêm PLL.`
        : `${zbllTag}: all 4 top edges are oriented (regardless of permutation); this single algorithm solves the entire last layer with no PLL needed.`) + note;
    }
    const idLabel = row.llCaseId ? formatLLIdentity(row.llCaseId, lang) : '';
    if (row.oneLook) {
      return (vi
        ? `1LLL${idLabel ? ` (${idLabel})` : ''}: công thức một lượt vừa lật mặt trên vừa giải trọn tầng cuối, không cần thêm PLL.`
        : `1LLL${idLabel ? ` (${idLabel})` : ''}: one-look algorithm that orients the top face and solves the entire last layer.`) + note;
    }
    if (row.technique === 'oll1' || (row.llCaseId && !row.pattern)) {
      if (row.zbllFallback === 'no_eo') {
        return (vi
          ? `OLL một lượt${idLabel ? ` (${idLabel})` : ''}: chưa đủ 4 cạnh mặt trên đúng hướng (EO) cho ZBLL nên giải OLL rồi PLL chuẩn.`
          : `1-look OLL${idLabel ? ` (${idLabel})` : ''}: top edges are not all oriented for ZBLL yet, so solve OLL then PLL.`) + note;
      }
      if (row.zbllFallback === 'unmapped') {
        return (vi
          ? `OLL một lượt${idLabel ? ` (${idLabel})` : ''}: 4 cạnh mặt trên đã đúng hướng nhưng mẫu ZBLL này chưa có trong kho hiện tại, nên giải OLL rồi PLL chuẩn.`
          : `1-look OLL${idLabel ? ` (${idLabel})` : ''}: top edges are oriented, but this ZBLL case is outside the current bank, so solve OLL then PLL.`) + note;
      }
      return (vi
        ? `OLL một lượt${idLabel ? ` (${idLabel})` : ''}: lật toàn bộ mặt trên đồng màu trong một công thức, giữ nguyên F2L.`
        : `1-look OLL${idLabel ? ` (${idLabel})` : ''}: orients the entire top face in one algorithm while preserving F2L.`) + note;
    }
    const rec = recognizeOLL(cube.state, targetCenter, frontCenter);
    const pat = (row.pattern ?? rec.caseId) as OLLCase | undefined;
    const patName = pat ? ollCaseName(pat, lang) : idLabel;
    if (pat?.startsWith('edge_')) {
      return (vi
        ? `OLL 2 lượt · Bước 1 (${patName}): dựng dấu cộng mặt trên trước, giữ nguyên hai tầng đầu.`
        : `2-look OLL · Step 1 (${patName}): builds the top cross first while keeping F2L intact.`) + note;
    }
    if (pat?.startsWith('corner_')) {
      return (vi
        ? `OLL 2 lượt · Bước 2 (${patName}): lật nốt các góc mặt trên để hoàn tất OLL.`
        : `2-look OLL · Step 2 (${patName}): orients the remaining top corners to finish OLL.`) + note;
    }
    return (vi
      ? `OLL${idLabel ? ` (${idLabel})` : ''}: định hướng các viên tầng trên về cùng màu mặt trên, giữ nguyên F2L.`
      : `OLL${idLabel ? ` (${idLabel})` : ''}: orients the top-layer pieces while keeping F2L intact.`) + note;
  }

  if (row.stage === 'pll') {
    const idLabel = row.llCaseId ? formatLLIdentity(row.llCaseId, lang) : '';
    if (row.oneLook || (row.llCaseId && !row.pattern)) {
      return (vi
        ? `PLL một lượt${idLabel ? ` (${idLabel})` : ''}: hoán vị toàn bộ góc và cạnh tầng cuối trong một công thức.`
        : `1-look PLL${idLabel ? ` (${idLabel})` : ''}: permutes all last-layer corners and edges in a single algorithm.`) + note;
    }
    const rec = recognizePLL(cube.state, targetCenter, frontCenter);
    const pat = (row.pattern ?? rec.caseId) as PLLCase | undefined;
    const patName = pat ? pllCaseName(pat, lang) : idLabel;
    if (pat?.startsWith('corner_')) {
      return (vi
        ? `PLL 2 lượt · Bước 1 (${patName}): đưa 4 góc tầng cuối về đúng vị trí tương đối.`
        : `2-look PLL · Step 1 (${patName}): permutes the 4 last-layer corners into position.`) + note;
    }
    if (pat?.startsWith('edge_')) {
      return (vi
        ? `PLL 2 lượt · Bước 2 (${patName}): hoán vị các cạnh tầng cuối để hoàn tất khối.`
        : `2-look PLL · Step 2 (${patName}): permutes the remaining last-layer edges to solve the cube.`) + note;
    }
    return (vi
      ? `PLL${idLabel ? ` (${idLabel})` : ''}: hoán vị tầng cuối trong khi giữ nguyên hai tầng đầu và mặt trên.`
      : `PLL${idLabel ? ` (${idLabel})` : ''}: permutes the last layer while preserving F2L and the top face.`) + note;
  }

  // AUF
  const moveLabel = formatViewMove(row.moves[0]!, faces);
  return vi
    ? `AUF: 4 mặt bên tầng trên đã thành thanh; xoay ${moveLabel} để khớp tâm bên và hoàn tất khối.`
    : `AUF: all four top bars are complete; turn ${moveLabel} to align with the side centers and solve the cube.`;
}
