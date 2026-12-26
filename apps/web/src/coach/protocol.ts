import { parseMove } from '@rubik/engine';

export type Method = 'beginner' | 'cfop';
const reasons = ['direct_insert','align_then_insert','borrow_and_restore','flip_in_place','setup_to_layer'] as const;
export type ReasonId = typeof reasons[number];
export interface Ticket { sessionId: string; revision: number; requestId: string }
interface Lesson {
  scrambleMoves: string[];
  userMoves: string[];
  method: Method;
  targetCenter: number;
  frontCenter: number;
}
export interface CoachRequest extends Ticket, Lesson {
  stage?: never;
  intent: 'hint' | 'why' | 'alternative';
  preferredGoal?: string;
}
export interface F2LRequest extends Omit<CoachRequest, 'stage'> {
  stage: 'f2l';
  method: 'cfop';
}
export interface OLLRequest extends Omit<F2LRequest, 'stage' | 'preferredGoal'> {
  stage: 'oll';
}
export interface PLLRequest extends Omit<OLLRequest,'stage'> {
  stage: 'pll';
}
export const PLL_CASES = ['corner_adjacent','corner_diagonal','edge_ua','edge_ub','edge_h','edge_z'] as const;
export type PLLCase = typeof PLL_CASES[number] | 'auf_only';
export const OLL_CASES = ['edge_dot','edge_l','edge_line','corner_sune','corner_antisune',
  'corner_h','corner_pi','corner_u','corner_t','corner_l'] as const;
export type OLLCase = typeof OLL_CASES[number];
export interface OLLStep {
  phase: 'edges' | 'corners';
  caseId: OLLCase;
  moves: string[];
  /** Clockwise setup quarter turns about the actual top face, including zero. */
  auf: number;
  equivalentAufs: number[];
  /** Side stickers with the top color and the top positions on those same pieces. */
  focus: number[];
  target: number[];
  after: string;
}
export type OLLReply = Ticket & {stage:'oll'} & (
  | {status:'ready'; step:OLLStep; alternative?:OLLStep}
  | {status:'goalReached'|'solved'|'unsupported'|'invalid'|'unavailable'}
);
export interface PLLStep extends Omit<OLLStep,'caseId'|'phase'> {
  phase: 'corners' | 'edges' | 'auf';
  caseId: PLLCase;
}
export type PLLReply = Ticket & {stage:'pll'} & (
  | {status:'ready'; step:PLLStep; alternative?:PLLStep}
  | {status:'solved'|'unsupported'|'invalid'|'unavailable'}
);
export interface ProgressRecord extends Lesson {
  version: 1;
  sessionId: string;
  revision: number;
  profileId: string;
  lessonId: string;
  assistance: 0 | 1 | 2 | 3;
  completed: string[];
}
export interface Evidence {
  reason: ReasonId;
  pieces: { role: 'target' | 'borrowed' | 'blocker'; colors: number[] }[];
  steps: number[];
}
export interface VerifiedStep {
  goal: string;
  moves: string[];
  focus: { colors: number[]; from: number[]; to: number[] }[];
  preserved: string[];
  after: string;
  reasonIds: ReasonId[];
  evidence: Evidence[];
}
export type CoachReply = Ticket & (
  | { status: 'ready'; step: VerifiedStep; alternative?: VerifiedStep; alternatives?: VerifiedStep[] }
  | { status: 'goalReached' | 'solved' | 'unsupported' | 'timeout' | 'invalid' }
);
// A pair needs two pieces and several verified triggers. Keep the Cross
// contract (one edge, at most seven moves) independent of this lesson.
export const F2L_MAX_MOVES = 18;
const pairReasons = ['extract','setup','pair','align','insert'] as const;
export interface F2LStep {
  goal: string;
  moves: string[];
  focus: VerifiedStep['focus'];
  preserved: string[];
  after: string;
  evidence: {
    reason: typeof pairReasons[number];
    steps: [number, number];
    corner: number[];
    edge: number[];
  }[];
}
export type F2LReply = Ticket & {stage:'f2l'} & (
  | {status:'ready'; step:F2LStep; alternative?:F2LStep}
  | {status:'goalReached'|'solved'|'unsupported'|'timeout'|'invalid'|'unavailable'}
);
export type ProgressAction = { action: 'save'; record: ProgressRecord } |
  { action: 'read' | 'delete'; sessionId: string } |
  { action: 'clear' };
export type ProgressResult =
  | {status: 'saved' | 'stale' | 'found'; record: ProgressRecord}
  | {status: 'deleted' | 'missing' | 'invalid' | 'quota' | 'blocked' | 'unavailable'};

export function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128 && !!value.trim();
}
function revision(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
export function isTicket(value: unknown): value is Ticket {
  if (!value || typeof value !== 'object') return false;
  const t = value as Partial<Ticket>;
  return validId(t.sessionId) && validId(t.requestId) && revision(t.revision);
}
export function ticketOf({sessionId,revision,requestId}: Ticket): Ticket {
  return {sessionId,revision,requestId};
}
export function sameTicket(a: Ticket,b: Ticket) {
  return a.sessionId === b.sessionId && a.revision === b.revision && a.requestId === b.requestId;
}

const lessonKeys = ['sessionId','revision','method','targetCenter','frontCenter','scrambleMoves','userMoves'];
function validLesson(value: unknown, extra: string[]): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const allowed = [...lessonKeys,...extra];
  if (Object.keys(value).some(key=>!allowed.includes(key))) return false;
  const {sessionId,revision:rev,method,targetCenter:a,frontCenter:b,scrambleMoves,userMoves} = value as CoachRequest;
  if (!validId(sessionId) || !revision(rev) || (method !== 'beginner' && method !== 'cfop')) return false;
  if (![a,b].every(n=>Number.isInteger(n) && n>=0 && n<6) || a%3===b%3) return false;
  if (!Array.isArray(scrambleMoves) || !Array.isArray(userMoves) || scrambleMoves.length+userMoves.length>2000) return false;
  try {
    for (const moves of [scrambleMoves,userMoves]) for (const move of moves) {
      if (typeof move !== 'string' || move.length>16) return false;
      parseMove(move,3);
    }
    return true;
  } catch { return false; }
}

export function isCoachRequest(value: unknown): value is CoachRequest {
  if (!isTicket(value) || !validLesson(value,['intent','requestId','preferredGoal'])) return false;
  const req = value as CoachRequest;
  return ['hint','why','alternative'].includes(req.intent) &&
    (req.preferredGoal === undefined || validId(req.preferredGoal));
}
export function isF2LRequest(value: unknown): value is F2LRequest {
  if (!isTicket(value) || !('stage' in value) || value.stage !== 'f2l') return false;
  const {stage, ...lesson} = value;
  return isCoachRequest(lesson) && lesson.method === 'cfop' &&
    (lesson.preferredGoal === undefined || /^[0-5]:[0-5]{2}$/.test(lesson.preferredGoal));
}
function lastLayerRequest(value:unknown,stage:'oll'|'pll'):boolean {
  return isTicket(value) && validLesson(value,['stage','intent','requestId']) &&
    'stage' in value && value.stage === stage && 'method' in value && value.method === 'cfop' &&
    'intent' in value && (value.intent === 'hint' || value.intent === 'why' || value.intent === 'alternative');
}
export function isOLLRequest(value:unknown):value is OLLRequest {
  return lastLayerRequest(value,'oll');
}
export function isPLLRequest(value:unknown):value is PLLRequest {
  return lastLayerRequest(value,'pll');
}
export function isProgressRecord(value: unknown): value is ProgressRecord {
  if (!validLesson(value,['version','profileId','lessonId','assistance','completed'])) return false;
  const r = value as ProgressRecord;
  return r.version===1 && validId(r.profileId) && validId(r.lessonId) &&
    [0,1,2,3].includes(r.assistance) && Array.isArray(r.completed) &&
    r.completed.length<=256 && Array.from(r.completed).every(validId);
}

function numbers(items:unknown,count:number,limit:number):items is number[] {
  return Array.isArray(items) && items.length===count &&
    Array.from(items).every(i=>Number.isInteger(i) && i>=0 && i<limit);
}

// The worker verifies semantics by replay. Check the wire format before the UI
// uses indices or selects a translation, even for a correctly addressed reply.
function validStep(step:VerifiedStep):boolean {
  if (!step || !validId(step.goal) || !Array.isArray(step.moves) || !step.moves.length ||
      step.moves.length>7 || !step.moves.every(m=>typeof m==='string' && /^[URFDLB]['2]?$/.test(m)) ||
      typeof step.after!=='string' || !/^[0-5]{54}$/.test(step.after)) return false;
  if (!Array.isArray(step.focus) || !step.focus.length || !step.focus.every(f=>f &&
      numbers(f.colors,2,6) && numbers(f.from,2,54) && numbers(f.to,2,54))) return false;
  if (!Array.isArray(step.preserved) || !step.preserved.every(validId) ||
      !Array.isArray(step.reasonIds) || !Array.isArray(step.evidence)) return false;
  return step.evidence.every(e=>e && reasons.includes(e.reason) && step.reasonIds.includes(e.reason) &&
    Array.isArray(e.steps) && e.steps.length>=2 && numbers(e.steps,e.steps.length,step.moves.length+1) &&
    Array.isArray(e.pieces) && e.pieces.every(p=>p && ['target','borrowed','blocker'].includes(p.role) &&
      numbers(p.colors,2,6)) && e.pieces.some(p=>p.role==='target') &&
    (e.reason!=='borrow_and_restore' || e.pieces.some(p=>p.role==='borrowed'))) &&
    step.reasonIds.every(id=>step.evidence.some(e=>e.reason===id));
}

export function isCoachReply(value:unknown):value is CoachReply {
  if (!isTicket(value) || 'stage' in value) return false;
  const reply=value as CoachReply;
  return reply.status==='ready'
    ? validStep(reply.step)
      && (reply.alternative===undefined || validStep(reply.alternative))
      && (reply.alternatives===undefined || (Array.isArray(reply.alternatives) && reply.alternatives.length<=6 && reply.alternatives.every(validStep)))
    : ['goalReached','solved','unsupported','timeout','invalid'].includes(reply.status);
}

function validPairStep(step:F2LStep):boolean {
  if (!step || typeof step.goal !== 'string' || !/^[0-5]:[0-5]{2}$/.test(step.goal) ||
      !Array.isArray(step.moves) || !step.moves.length || step.moves.length > F2L_MAX_MOVES ||
      !Array.from(step.moves).every(m => typeof m === 'string' && /^[URFDLB]['2]?$/.test(m)) ||
      typeof step.after !== 'string' || !/^[0-5]{54}$/.test(step.after) ||
      !Array.isArray(step.preserved) || step.preserved[0] !== 'cross' || !step.preserved.every(validId) ||
      !Array.isArray(step.focus) || step.focus.length !== 2 ||
      !Array.isArray(step.evidence) || !step.evidence.length || step.evidence.length > step.moves.length) return false;
  for (const [i, size] of [3, 2].entries()) {
    const part = step.focus[i];
    if (!part || !numbers(part.colors,size,6) || !numbers(part.from,size,54) || !numbers(part.to,size,54)) return false;
  }
  const [corner, edge] = step.focus;
  if (corner!.colors.slice(1).join() !== edge!.colors.join() ||
      step.goal !== corner!.colors[0] + ':' + edge!.colors.slice().sort().join('')) return false;
  let cursor = 0;
  for (const e of step.evidence) {
    if (!e || !pairReasons.includes(e.reason) || !numbers(e.steps,2,step.moves.length+1) ||
        e.steps[0] !== cursor || e.steps[1] <= cursor || !numbers(e.corner,3,54) || !numbers(e.edge,2,54)) return false;
    cursor = e.steps[1];
    if ((e.reason === 'insert') !== (cursor === step.moves.length)) return false;
  }
  const last = step.evidence.at(-1)!;
  return cursor === step.moves.length && last.corner.join() === corner!.to.join() &&
    last.edge.join() === edge!.to.join();
}

export function isF2LReply(value:unknown):value is F2LReply {
  if (!isTicket(value)) return false;
  const reply = value as F2LReply;
  if (reply.stage !== 'f2l') return false;
  return reply.status === 'ready'
    ? validPairStep(reply.step) && (reply.alternative === undefined ||
      (validPairStep(reply.alternative) && reply.alternative.goal === reply.step.goal))
    : ['goalReached','solved','unsupported','timeout','invalid','unavailable'].includes(reply.status);
}

function validOLLStep(s:OLLStep):boolean {
  if (!s || !OLL_CASES.includes(s.caseId) ||
      s.phase !== (s.caseId.startsWith('edge_') ? 'edges' : 'corners')) return false;
  const n = s.caseId === 'edge_dot' || s.caseId === 'corner_h' || s.caseId === 'corner_pi' ? 4
    : s.caseId === 'corner_sune' || s.caseId === 'corner_antisune' ? 3 : 2;
  return numbers(s.focus,n,54) && numbers(s.target,n,54) && new Set([...s.focus,...s.target]).size === n*2 &&
    Array.isArray(s.moves) && s.moves.length > 0 && s.moves.length <= 16 &&
    Array.from(s.moves).every(m => typeof m === 'string' && /^[URFDLB]['2]?$/.test(m)) &&
    Array.isArray(s.equivalentAufs) && s.equivalentAufs.length <= 4 &&
    numbers(s.equivalentAufs,s.equivalentAufs.length,4) && s.equivalentAufs.includes(s.auf) &&
    new Set(s.equivalentAufs).size === s.equivalentAufs.length &&
    typeof s.after === 'string' && /^[0-5]{54}$/.test(s.after);
}

export function isOLLReply(value:unknown):value is OLLReply {
  if (!isTicket(value)) return false;
  const reply = value as OLLReply;
  if (reply.stage !== 'oll') return false;
  return reply.status === 'ready' ? validOLLStep(reply.step) &&
    (reply.alternative === undefined || (validOLLStep(reply.alternative) &&
      reply.alternative.caseId === reply.step.caseId && reply.alternative.auf !== reply.step.auf &&
      reply.step.equivalentAufs.includes(reply.alternative.auf)))
    : ['goalReached','solved','unsupported','invalid','unavailable'].includes(reply.status);
}

function validPLLStep(step:PLLStep):boolean {
  if (!step || (step.caseId!=='auf_only' && !PLL_CASES.includes(step.caseId))) return false;
  const {caseId,phase,focus,target,moves,equivalentAufs,auf,after} = step;
  const count = caseId==='corner_diagonal' || caseId==='edge_h' ? 4 : caseId==='edge_z' ? 2 : 1;
  if (!numbers(equivalentAufs,count,4) || new Set(equivalentAufs).size!==count ||
      !equivalentAufs.includes(auf) || typeof after!=='string' || !/^[0-5]{54}$/.test(after)) return false;
  const n = caseId==='corner_adjacent' ? 6 : caseId==='corner_diagonal' ? 8
    : caseId==='edge_ua' || caseId==='edge_ub' ? 3 : 4;
  if (!numbers(focus,n,54) || !numbers(target,n,54) || new Set(focus).size!==n ||
      new Set(target).size!==n || !Array.isArray(moves) || !moves.length || moves.length>18 ||
      !Array.from(moves).every(m=>typeof m==='string' && /^[URFDLBMES]['2]?$/.test(m))) return false;
  if (caseId==='auf_only') return phase==='auf' && auf!==0 && moves.length===1 &&
    /^[URFDLB]/.test(moves[0]!) && moves[0]!.slice(1)===['','','2',"'"][auf];
  return phase===(caseId.startsWith('corner_') ? 'corners' : 'edges') && moves.length>1;
}

export function isPLLReply(value:unknown):value is PLLReply {
  if (!isTicket(value)) return false;
  const reply = value as PLLReply;
  if (reply.stage!=='pll') return false;
  if (reply.status!=='ready') return ['solved','unsupported','invalid','unavailable'].includes(reply.status);
  const {step,alternative} = reply;
  return validPLLStep(step) && (alternative===undefined || (validPLLStep(alternative) &&
    alternative.caseId===step.caseId && alternative.auf!==step.auf && step.equivalentAufs.includes(alternative.auf)));
}
