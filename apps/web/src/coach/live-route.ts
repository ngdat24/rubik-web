import { Cube, invert, simplify } from '@rubik/engine';
import { CFOP_STAGES } from './cfop-run';
import type { CFOPStep } from './cfop-run';

const stepRank = (stage:CFOPStep) => CFOP_STAGES.indexOf(stage);

export interface PlanRow {
  stage:CFOPStep;
  moves:string[];
  goal?:string;
  pattern?:string;
  llCaseId?:string;
  slotCode?:string;
  f2lCase?:number | undefined;
  recovery?:boolean;
}
export interface LiveRequest {
  state:string;
  goal:'cross'|'f2l'|'oll'|'pll';
  trainer:boolean;
  full:boolean;
  prefix?:PlanRow;
  slot?:string;
  restoreSlots?:string[];
}
export const moveCount = (rows:PlanRow[]) => rows.reduce((n,row)=>n+row.moves.length,0);

// Carry a verified suffix through the middle of a trigger, even when it
// temporarily opens an earlier layer. Check the actual post-turn snapshot.
export function followRoute(state:string, rows:PlanRow[], move:string, after:string) {
  const head = rows[0];
  if (!head || Cube.fromString(state).applyMove(move).toString() !== after) return;
  const first = head.moves[0]!;
  const consumed = simplify([...invert([move]),first]);
  if (move === first || !consumed.length || (first.endsWith('2') && consumed.length === 1)) {
    const moves = [...(move === first ? [] : consumed),...head.moves.slice(1)];
    return moves.length ? [{...head,moves},...rows.slice(1)] : rows.slice(1);
  }
}

// A wrong turn in a long algorithm may be cheaper to correct than rebuilding
// every prerequisite. Compare that route with a fresh solve, never stack undos.
export function cheaperRoute(fresh:PlanRow[], previous:PlanRow[], move:string) {
  const first = previous[0];
  const headFresh = fresh[0];
  if (!headFresh || !first || first.recovery) return fresh;
  const regressed = stepRank(headFresh.stage) < stepRank(first.stage);
  const inverse = invert([move]);
  let repaired:PlanRow[];
  if (regressed) {
    repaired = [
      {stage:headFresh.stage, ...(headFresh.goal ? {goal:headFresh.goal} : {}), recovery:true, moves:inverse},
      ...previous,
    ];
  } else {
    const moves = simplify([...inverse, ...first.moves]);
    if (moves.length === first.moves.length + 1) {
      repaired = [{stage:first.stage, recovery:true, moves:inverse}, ...previous];
    } else {
      // A correction merged into a row starts from a different position.
      const sameTarget = first.goal && first.goal === headFresh.goal;
      const start = first.llCaseId || sameTarget ? headFresh : first;
      repaired = previous.slice(1);
      if (moves.length) repaired.unshift({...start, recovery:true, moves});
    }
  }
  return moveCount(repaired) < moveCount(fresh) ? repaired : fresh;
}
