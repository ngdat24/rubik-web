import { Cube, simplify } from '@rubik/engine';
import { detectCFOPStage, CFOP_STAGES } from './cfop-run';
import type { CFOPStage, CFOPStep } from './cfop-run';
import { slotCode } from './case-names';
import { f2lNumber } from './f2l-cases';
import { shortestCross } from './cross-solver';
import { recognizeF2L } from './f2l-recognition';
import { planF2L } from './f2l-solver';
import { recognizeLLCase } from './ll-trainer';
import { planOLL } from './oll-solver';
import { planPLL } from './pll-solver';
import { moveCount, type LiveRequest, type PlanRow } from './live-route';

const rank = (stage:CFOPStage) => stage === 'solved' ? CFOP_STAGES.length : CFOP_STAGES.indexOf(stage);
const ticket = {sessionId:'plan', revision:0, requestId:'plan', targetCenter:0, frontCenter:2,
  method:'cfop', intent:'hint'} as const;

function nextRow(cube:Cube, stage:CFOPStep, request:LiveRequest):PlanRow {
  if (stage === 'cross') return {stage, moves:shortestCross(cube)};
  if (stage === 'f2l') {
    const slots = recognizeF2L(cube.state).slots;
    const explicit = request.explicitSlot ? slots.find(s => !s.solved && s.id === request.slot)?.id : undefined;
    const brokenRestore = request.restoreSlots?.find(id => slots.some(s => !s.solved && s.id === id));
    const preferredGoal = explicit ?? brokenRestore ?? slots.find(s => !s.solved && s.id === request.slot)?.id;
    const reply = planF2L(cube,{...ticket, stage, ...(preferredGoal ? {preferredGoal} : {})});
    if (reply.status === 'ready') {
      const slot = slots.find(s => s.id === reply.step.goal)!;
      return {
        stage,
        goal:slot.id,
        slotCode:slotCode(slot.sides),
        f2lCase:f2lNumber(slot),
        pattern:slot.caseType,
        moves:simplify(reply.step.moves),
        ...(!explicit && brokenRestore && slot.id === brokenRestore ? {recovery:true} : {}),
      };
    }
  } else {
    if (request.trainer && stage !== 'auf') {
      const match = recognizeLLCase(cube);
      if (match) return {stage, pattern:match.item.id, llCaseId:match.item.id, moves:match.moves};
    }
    const reply = stage === 'oll' ? planOLL(cube,{...ticket, stage}) : planPLL(cube,{...ticket, stage:'pll'});
    if (reply.status === 'ready') return {stage, pattern:reply.step.caseId, moves:reply.step.moves};
  }
  throw new Error('No verified step');
}

// Re-evaluate after every cluster: an insertion can also finish another pair,
// skip OLL, or leave only AUF. Never stop at the first broken prerequisite.
export function buildLivePlan(request:LiveRequest):PlanRow[] {
  const cube = Cube.fromString(request.state);
  const route = planFrom(cube.clone(),request);
  // In a full solve, the quickest first pair can leave a much longer last
  // layer. Compare at most three other first slots, reusing the same Cross.
  // Keep each row independently playable and respect manual choices.
  if (!request.full || request.slot || request.prefix || request.restoreSlots?.length) return route;
  const index = route.findIndex(row => row.stage === 'f2l');
  if (index < 0 || route[index+1]?.stage !== 'f2l') return route;
  const cross = route.slice(0,index);
  for (const row of cross) cube.applyMoves(row.moves);
  let best = route;
  for (const slot of recognizeF2L(cube.state).slots) {
    if (slot.solved || slot.id === route[index]!.goal) continue;
    const candidate = [...cross,...planFrom(cube.clone(),{...request,slot:slot.id})];
    if (moveCount(candidate) < moveCount(best)) best = candidate;
  }
  return best;
}

function planFrom(cube:Cube, request:LiveRequest):PlanRow[] {
  const rows:PlanRow[] = [];
  const limit = request.goal === 'pll' ? rank('auf') : rank(request.goal);
  for (let i=0; i<14; i++) {
    const stage = detectCFOPStage(cube.state);
    if (stage === 'solved' || rank(stage) > limit) return rows;
    const row = i === 0 && request.prefix ? request.prefix : nextRow(cube,stage,request);
    if (!row.moves.length) throw new Error('Empty step');
    const recovery = Boolean(row.recovery) || (!request.full && rank(row.stage) < rank(request.goal));
    // Identify the position BEFORE this row, independently of the two-look
    // algorithm chosen to teach it. A prefix can be mid-trigger.
    const step:PlanRow = {...row, recovery};
    if (row.stage === stage && (stage === 'oll' || stage === 'pll')) {
      const id = row.llCaseId ?? recognizeLLCase(cube)?.item.id;
      if (id) step.llCaseId = id;
    } else if (row.stage === 'f2l' && row.goal && !row.slotCode) {
      const slot = recognizeF2L(cube.state).slots.find(s=>s.id === row.goal);
      if (slot) {
        step.slotCode = slotCode(slot.sides);
        step.f2lCase = f2lNumber(slot);
      }
    }
    rows.push(step);
    cube.applyMoves(row.moves);
  }
  throw new Error('Lesson did not converge');
}
