import {afterEach,expect,it,vi} from 'vitest';
import {CubeController} from '@rubik/controller';
import {invert,scrambleAt} from '@rubik/engine';

let lastHistory:{edit:(id:string,penalty:null|'none'|'+2'|'DNF')=>unknown;entries:()=>{solve:{id:string}}[]}|undefined;
let lastHistoryMutate:((entry?:unknown,deleted?:boolean)=>void)|undefined;
vi.mock('../src/i18n.js',()=>({t:(text:string)=>text}));
vi.mock('../src/leaderboard.js',()=>({attachLeaderboard:()=>({completed:vi.fn(),dispose:vi.fn()})}));
vi.mock('../src/history-controls.js',()=>({attachHistory:(history:{edit:(id:string,penalty:null|'none'|'+2'|'DNF')=>unknown;entries:()=>{solve:{id:string}}[]},_size:()=>number,onMutate:(entry?:unknown,deleted?:boolean)=>void)=>{
  lastHistory=history;lastHistoryMutate=onMutate;
  return {changed:vi.fn(),render:vi.fn(),dispose:vi.fn()};
}}));
vi.mock('../src/history-storage.js',()=>({scopeHistory:vi.fn()}));
vi.mock('../src/cloud-controls.js',()=>({attachCloudHistory:()=>({completed:vi.fn(),dispose:vi.fn()})}));
import {attachTimer} from '../src/timer-controls.js';

class Element extends EventTarget {
  disabled=false;hidden=true;textWrites=0;
  private _text='';
  get textContent(){return this._text;}
  set textContent(value:string){this._text=value;this.textWrites+=1;}
  blur(){} close(){this.hidden=true;} showModal(){this.hidden=false;}
  matches(){return false;}
}
const cleanups:(()=>void)[]=[];
afterEach(()=>{lastHistory=undefined;lastHistoryMutate=undefined;for(const off of cleanups.splice(0))off();vi.unstubAllGlobals();vi.clearAllMocks();});

function setup(manual=false,asynchronous=false,completion?:Promise<void>){
  const elements=new Map<string,Element>();
  const element=(id:string)=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id)!;};
  const document=Object.assign(new EventTarget(),{hidden:false,activeElement:new Element(),
    getElementById:element,querySelector:()=>null,
    querySelectorAll:()=>['cube-size','reset','key-settings-open'].map(element)});
  const window=Object.assign(new EventTarget(),{setTimeout});
  let rafId=0;
  const rafQueue=new Map<number,FrameRequestCallback>();
  const raf=vi.fn((cb:FrameRequestCallback)=>{const id=++rafId;rafQueue.set(id,cb);return id;});
  const caf=vi.fn((id:number)=>{rafQueue.delete(id);});
  const flushFrame=()=>{const pending=[...rafQueue.entries()];rafQueue.clear();for(const [,cb] of pending)cb(performance.now());};
  vi.stubGlobal('document',document);vi.stubGlobal('window',window);vi.stubGlobal('HTMLElement',Element);
  vi.stubGlobal('requestAnimationFrame',raf);vi.stubGlobal('cancelAnimationFrame',caf);
  const controller=new CubeController({setSize:vi.fn(),setState:vi.fn(),isAnimating:false,
    enqueueMove:vi.fn(),enqueueMoves:vi.fn(),dispose:vi.fn()},3);
  let release=()=>{};
  const prepare=vi.fn(()=>{
    controller.scramble('prometheus-flow');
    if(asynchronous)return new Promise<void>(resolve=>{release=()=>{ui.scrambled('prometheus-flow');resolve();};});
    ui.scrambled('prometheus-flow');
  });
  const ui=attachTimer(controller,prepare,undefined,()=>completion,()=>!manual);
  cleanups.push(()=>{ui.dispose();controller.dispose();});
  const click=()=>element('timer-start').dispatchEvent(new Event('click'));
  const solve=()=>{for(const [i,move] of invert(scrambleAt('prometheus-flow',3,0),3).entries())
    expect(controller.applyMove(move,performance.now()+100+i*10)).toBe(true);};
  return {element,document,window,controller,ui,prepare,click,solve,raf,caf,rafQueue,flushFrame,release:()=>release()};
}

it('blocks inspection and duplicate prepares until asynchronous preparation finishes',async()=>{
  const f=setup(true,true);f.click();
  expect(f.prepare).toHaveBeenCalledOnce();expect(f.element('timer-start').disabled).toBe(true);
  expect(f.ui.isRunning()).toBe(true);expect(f.controller.applyMove('R',performance.now())).toBe(false);
  const space=new Event('keydown',{cancelable:true});Object.defineProperty(space,'code',{value:'Space'});
  f.window.dispatchEvent(space);expect(f.prepare).toHaveBeenCalledOnce();
  f.release();await Promise.resolve();await Promise.resolve();
  expect(f.element('timer-start').disabled).toBe(false);expect(f.ui.isRunning()).toBe(false);
  f.click();expect(f.element('timer-phase').textContent).toContain('Inspection');
});

it('keeps the completed Prometheus solve after celebration and requires an explicit new prepare',async()=>{
  let complete!:()=>void;const completion=new Promise<void>(resolve=>{complete=resolve;});
  const f=setup(true,false,completion);f.click();f.click();f.solve();
  expect(f.element('timer-start').disabled).toBe(true);expect(f.prepare).toHaveBeenCalledOnce();
  expect(f.controller.applyMove('R',performance.now()+1000)).toBe(false);
  complete();await Promise.resolve();await Promise.resolve();
  expect(f.element('timer-start').disabled).toBe(false);
  expect(f.element('timer-phase').textContent).toBe('Đã kết thúc');
  expect(f.controller.isSolved()).toBe(true);expect(f.prepare).toHaveBeenCalledOnce();
  const result=f.element('timer-readout').textContent;
  expect(f.controller.applyMove('R',performance.now()+1000)).toBe(true);
  expect(f.controller.isSolved()).toBe(false);
  expect(f.element('timer-phase').textContent).toBe('Đã kết thúc');
  expect(f.element('timer-readout').textContent).toBe(result);
  f.click();expect(f.prepare).toHaveBeenCalledTimes(2);
  expect(f.element('timer-phase').textContent).toContain('Sẵn sàng');
});

it('preserves automatic next-scramble behavior for other skins',()=>{
  const f=setup();f.click();f.click();f.solve();
  expect(f.prepare).toHaveBeenCalledTimes(2);expect(f.controller.isSolved()).toBe(false);
  expect(f.element('timer-phase').textContent).toContain('Sẵn sàng');
});

it('runs rAF only while inspecting or solving and avoids redundant readout DOM writes',()=>{
  const f=setup(true);
  const readout=f.element('timer-readout');
  expect(f.raf).not.toHaveBeenCalled();
  expect(readout.textContent).toBe('0.00');
  const initialWrites=readout.textWrites;

  // Arming scramble stays idle with zero rAF and no redundant readout writes.
  f.click();
  expect(f.raf).not.toHaveBeenCalled();
  expect(readout.textWrites).toBe(initialWrites);

  // Inspection starts the rAF loop; hiding tab pauses it; showing resumes it.
  f.click();
  expect(f.raf).toHaveBeenCalledTimes(1);
  expect(f.rafQueue.size).toBe(1);
  const writesDuringInspection=readout.textWrites;
  f.flushFrame();
  expect(f.raf).toHaveBeenCalledTimes(2);
  expect(readout.textWrites).toBe(writesDuringInspection);

  f.document.hidden=true;
  f.document.dispatchEvent(new Event('visibilitychange'));
  expect(f.caf).toHaveBeenCalledTimes(1);
  expect(f.rafQueue.size).toBe(0);

  f.document.hidden=false;
  f.document.dispatchEvent(new Event('visibilitychange'));
  expect(f.raf).toHaveBeenCalledTimes(3);
  expect(f.rafQueue.size).toBe(1);

  // Finishing stops rAF immediately so idle finished state schedules zero frames.
  f.solve();
  expect(f.rafQueue.size).toBe(0);
  const callsAfterSolve=f.raf.mock.calls.length;
  f.flushFrame();
  expect(f.raf.mock.calls.length).toBe(callsAfterSolve);
});

it('updates readout immediately on idle history penalty changes without rAF',()=>{
  const f=setup(true);
  const readout=f.element('timer-readout');
  f.click();f.click();f.solve();
  expect(f.rafQueue.size).toBe(0);
  const baseText=readout.textContent;
  const entries=lastHistory!.entries();
  expect(entries).toHaveLength(1);
  const id=entries[0]!.solve.id;

  lastHistory!.edit(id,'+2');
  lastHistoryMutate?.();
  expect(readout.textContent).toContain('(+2)');
  expect(readout.textContent).not.toBe(baseText);

  lastHistory!.edit(id,'DNF');
  lastHistoryMutate?.();
  expect(readout.textContent).toBe('DNF');
  expect(f.rafQueue.size).toBe(0);
});
