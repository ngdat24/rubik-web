import { Cube, invert, simplify } from '@rubik/engine';
import { CFOP_STAGES } from './cfop-run';
import type { CFOPStep } from './cfop-run';

const stepRank = (stage:CFOPStep) => CFOP_STAGES.indexOf(stage);

export type CoachTechnique =
  | 'xcross'
  | 'xxcross'
  | 'keyhole'
  | 'pseudo'
  | 'multislot'
  | 'sledge'
  | 'wv'
  | 'ollSkip'
  | 'oll1';

export interface PlanRow {
  stage:CFOPStep;
  moves:string[];
  goal?:string;
  pattern?:string;
  llCaseId?:string;
  slotCode?:string;
  f2lCase?:number | undefined;
  recovery?:boolean;
  /** Last turn also starts the next row in a continuous full solve. */
  joinsNext?:boolean;
  xCross?:boolean;
  xxCross?:boolean;
  oneLook?:boolean;
  technique?:CoachTechnique;
}
export interface LiveRequest {
  state:string;
  goal:'cross'|'f2l'|'oll'|'pll';
  trainer:boolean;
  full:boolean;
  fourPairs?:boolean;
  prefix?:PlanRow;
  slot?:string;
  explicitSlot?:boolean;
  restoreSlots?:string[];
}
export const moveCount = (rows:PlanRow[]) => rows.reduce((n,row)=>n+row.moves.length,0);

// Only full solves can turn straight through a lesson boundary. Keep the
// individual lesson algorithms intact for drills, hints and explicit choices.
export function joinFullRunTurns(rows:PlanRow[]):PlanRow[] {
  const result:PlanRow[] = [];
  for (const row of rows) {
    const moves = row.moves.slice();
    while (result.length && moves.length) {
      const left = result.at(-1)!;
      const merged = simplify([left.moves.at(-1)!, moves[0]!]);
      if (merged.length === 2) break;
      left.moves.pop();
      moves.shift();
      if (merged.length) left.moves.push(merged[0]!);
      if (!left.moves.length) result.pop();
      else left.joinsNext = true;
      if (merged.length) break;
    }
    if (moves.length) result.push({...row,moves});
  }
  return result;
}

// Carry a verified suffix through the middle of a trigger, even when it
// temporarily opens an earlier layer. Check the actual post-turn snapshot.
export function followRoute(state:string, rows:PlanRow[], move:string, after:string) {
  const head = rows[0];
  if (!head || Cube.fromString(state).applyMove(move).toString() !== after) return;
  const first = head.moves[0]!;
  const inv = invert([move]);
  const consumed = simplify([...inv, first]);
  if (move === first || !consumed.length || (first.endsWith('2') && consumed.length === 1)) {
    const moves = [...(move === first ? [] : consumed), ...head.moves.slice(1)];
    return moves.length ? [{...head, moves}, ...rows.slice(1)] : rows.slice(1);
  }
  // Allow merging across a 1-move recovery row into the next row's first move (e.g. R + R -> R2).
  if (head.recovery && head.moves.length === 1 && rows[1]?.moves.length) {
    const next = rows[1];
    const bridged = simplify([...inv, first, next.moves[0]!]);
    if (!bridged.length) {
      const rest = next.moves.slice(1);
      return rest.length ? [{...next, moves: rest}, ...rows.slice(2)] : rows.slice(2);
    }
    if (bridged.length === 1 && simplify([first, next.moves[0]!]).length === 1 && simplify([first, next.moves[0]!])[0]!.endsWith('2')) {
      return [{...next, moves: [...bridged, ...next.moves.slice(1)]}, ...rows.slice(2)];
    }
  }
}

// A wrong turn (or short detour) in a long algorithm may be cheaper to correct
// than rebuilding every prerequisite. Compare that simplified route with a fresh
// solve, merging adjacent same-face turns to avoid redundant back-and-forth.
export function cheaperRoute(fresh:PlanRow[], previous:PlanRow[], move:string | readonly string[]) {
  const first = previous[0];
  const headFresh = fresh[0];
  if (!headFresh || !first) return fresh;
  const detour = simplify(typeof move === 'string' ? [move] : move);
  if (!detour.length) return moveCount(previous) < moveCount(fresh) ? previous : fresh;
  const inverse = invert(detour);
  const regressed = stepRank(headFresh.stage) < stepRank(first.stage);
  const merged = simplify([...inverse, ...first.moves]);
  let repaired:PlanRow[];
  if (merged.length < inverse.length + first.moves.length) {
    // Correction merges with or cancels into the head row (e.g. R + R -> R2, or R' + R -> []).
    const sameTarget = !regressed && Boolean(first.goal && first.goal === headFresh.goal);
    const start = !regressed && (first.llCaseId || sameTarget) ? headFresh : first;
    repaired = previous.slice(1);
    if (merged.length) {
      const isPureProgress = merged.length < first.moves.length &&
        first.moves.slice(first.moves.length - merged.length).join(' ') === merged.join(' ');
      repaired.unshift({...start, recovery: isPureProgress ? Boolean(first.recovery) : true, moves: merged});
    }
  } else if (regressed) {
    repaired = [
      {stage:headFresh.stage, ...(headFresh.goal ? {goal:headFresh.goal} : {}), recovery:true, moves:inverse},
      ...previous,
    ];
  } else {
    repaired = [{stage:first.stage, recovery:true, moves:inverse}, ...previous];
  }
  return moveCount(repaired) < moveCount(fresh) ? repaired : fresh;
}
