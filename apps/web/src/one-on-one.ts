import './style.css';
import {t} from './i18n.js';
import {browserAccount} from './account.js';
import {accessUrl} from './auth-client.js';
import {mountWallet} from './wallet.js';
import {mountCommunityChat} from './community-chat.js';
import {CubeController,loadSettings} from '@rubik/controller';
import type {CubeRenderer,RendererOptions} from '@rubik/renderer';
import {formatTime,solvedState} from '@rubik/engine';
import type {MoveEvent} from '@rubik/engine';
import {attachKeyboard} from './keyboard.js';
import {mountMobileXyzControls} from './mobile-xyz-controls.js';
import {createViewFacesReader} from './view-faces-cache.js';
import type {ViewFacesReader} from './view-faces-cache.js';
import {bindShadingToggle,readCubeShadingDisabled} from './cube-shading.js';
import type {Appearance} from './skin-effects.js';
import {loadEquippedChampion} from './champion-equipped.js';
import {raceComplete} from '../../../shared/race-rules.mjs';

const modes={twoByTwo:'2×2',fullSolve:'3×3',f2lRush:'F2L',oneFace:t('1 mặt')};
type Mode=keyof typeof modes;
const modeOptions=Object.entries(modes).map(([key,label])=>`<option value="${key}">${label}</option>`).join('');
const modeChips=Object.entries(modes).map(([key,label])=>`<button type="button" class="duel-chip" data-chip-for="duel-mode" data-value="${key}" aria-pressed="${key==='fullSolve'}">${label}</button>`).join('');
const numbers=[1,2,3,4,5].map(n=>`<option value="${n}">${n}</option>`).join('');
const limitChips=[1,3,5].map(n=>`<button type="button" class="duel-chip" data-chip-for="duel-limit" data-value="${n}" aria-pressed="${n===3}">BO${n}</button>`).join('');
const durationChips=[1,2,3,4,5].map(n=>`<button type="button" class="duel-chip" data-chip-for="duel-duration" data-value="${n}" aria-pressed="${n===3}">${n}${t('p')}</button>`).join('');
const currencyChips=[['',t('Không cược')],['CB','CB'],['ZN','ZN']].map(([val,label])=>`<button type="button" class="duel-chip" data-chip-for="duel-currency" data-value="${val}" aria-pressed="${val===''}">${label}</button>`).join('');
const toggle=(name:string,title:string,enabled:boolean)=>`<fieldset><legend>${t(title)}</legend>
  <label><input type="radio" name="${name}" value="yes" ${enabled?'checked':''}><span>${t('Có')}</span></label>
  <label><input type="radio" name="${name}" value="no" ${enabled?'':'checked'}><span>${t('Không')}</span></label></fieldset>`;
const gearSvg=`<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="3"/><path d="M16.2 12.2a1.3 1.3 0 0 0 .26 1.43l.05.05a1.6 1.6 0 1 1-2.26 2.26l-.05-.05a1.3 1.3 0 0 0-1.43-.26 1.3 1.3 0 0 0-.79 1.2v.14a1.6 1.6 0 1 1-3.2 0v-.07a1.3 1.3 0 0 0-.85-1.2 1.3 1.3 0 0 0-1.43.26l-.05.05a1.6 1.6 0 1 1-2.26-2.26l.05-.05a1.3 1.3 0 0 0 .26-1.43 1.3 1.3 0 0 0-1.2-.79H3.1a1.6 1.6 0 1 1 0-3.2h.07a1.3 1.3 0 0 0 1.2-.85 1.3 1.3 0 0 0-.26-1.43l-.05-.05a1.6 1.6 0 1 1 2.26-2.26l.05.05a1.3 1.3 0 0 0 1.43.26h.06a1.3 1.3 0 0 0 .79-1.2V3.1a1.6 1.6 0 1 1 3.2 0v.07a1.3 1.3 0 0 0 .79 1.2 1.3 1.3 0 0 0 1.43-.26l.05-.05a1.6 1.6 0 1 1 2.26 2.26l-.05.05a1.3 1.3 0 0 0-.26 1.43v.06a1.3 1.3 0 0 0 1.2.79h.14a1.6 1.6 0 1 1 0 3.2h-.07a1.3 1.3 0 0 0-1.2.79Z"/></svg>`;

const main=document.querySelector('main')!;
document.title='Rubik Lab — '+t('Đấu 1v1');
main.querySelectorAll(':scope > :not(header)').forEach(element=>element.remove());
main.insertAdjacentHTML('beforeend',`<div class="duel-layout">
  <div class="duel-main">
    <div class="duel-display-bar">
      <button id="duel-shading" type="button" class="duel-shading-btn" aria-pressed="true">${t('Tắt bóng đổ')}</button>
    </div>
    <section class="duel-panel duel-lobby-card" id="duel-lobby">
      <div class="duel-lobby-top">
        <div class="duel-lobby-title">
          <h1>Sảnh đấu</h1>
        </div>
        <div class="duel-gear-wrap">
          <button type="button" id="duel-gear-btn" class="duel-gear-btn" aria-label="Cài đặt hiển thị" aria-expanded="false" aria-controls="duel-prefs-popover">${gearSvg}</button>
          <div id="duel-prefs-popover" class="duel-prefs-popover" hidden>
            <div class="duel-prefs">${toggle('opponent-skin','Hiển thị skin đối phương',true)}${toggle('low-graphics','Giảm đồ họa',false)}</div>
          </div>
        </div>
      </div>

      <form id="duel-join" class="duel-join-bar">
        <label for="duel-code" class="duel-join-label">Vào phòng nhanh</label>
        <input id="duel-code" maxlength="8" pattern="[A-Za-z0-9]{8}" autocomplete="off" autocapitalize="characters" placeholder="A2BC3D4E" required>
        <button type="submit" class="duel-join-btn" disabled>Vào phòng</button>
      </form>

      <div class="duel-lobby-grid">
        <form id="duel-settings" class="duel-settings">
          <div class="duel-field">
            <span class="duel-field-label">Mode</span>
            <div class="duel-chips" role="group" aria-label="Mode">${modeChips}</div>
            <select id="duel-mode" class="sr-only" aria-label="Mode">${modeOptions}</select>
          </div>
          <div class="duel-field">
            <span class="duel-field-label">Số ván</span>
            <div class="duel-chips" role="group" aria-label="Số ván">${limitChips}</div>
            <select id="duel-limit" class="sr-only" aria-label="Số ván">${numbers}</select>
          </div>
          <div class="duel-field">
            <span class="duel-field-label">Thời gian mỗi ván</span>
            <div class="duel-chips" role="group" aria-label="Thời gian mỗi ván">${durationChips}</div>
            <select id="duel-duration" class="sr-only" aria-label="Thời gian mỗi ván">${numbers}</select>
          </div>
          <div class="duel-field">
            <span class="duel-field-label">Cược</span>
            <div class="duel-chips" role="group" aria-label="Cược">${currencyChips}</div>
            <select id="duel-currency" class="sr-only" aria-label="Cược"><option value="">Không cược</option><option>CB</option><option>ZN</option></select>
          </div>
          <div id="duel-stake-label" class="duel-field" hidden>
            <span class="duel-field-label">Mức cược mỗi người</span>
            <div id="duel-stake-chips" class="duel-chips" role="group" aria-label="Mức cược mỗi người"></div>
            <select id="duel-stake" class="sr-only" aria-label="Mức cược mỗi người"></select>
          </div>
        </form>

        <aside class="duel-preview-card" aria-label="Xem trước kèo đấu">
          <span class="duel-preview-eyebrow">MATCH PREVIEW</span>
          <p id="duel-preview-summary" class="duel-preview-summary">3×3 · BO3 · 3 phút · Không cược</p>
          <div class="duel-vs-slots">
            <div class="duel-slot duel-slot--you">
              <span class="duel-slot-dot"></span>
              <div><strong>Bạn</strong><small>Chủ phòng</small></div>
            </div>
            <span class="duel-vs-badge">VS</span>
            <div class="duel-slot duel-slot--wait">
              <span class="duel-slot-dot"></span>
              <div><strong>Chờ đối thủ…</strong><small>Mời qua mã phòng</small></div>
            </div>
          </div>
          <button id="duel-create" type="button" class="duel-create-cta" disabled>Tạo phòng</button>
        </aside>
      </div>
    </section>

    <section id="duel-room" hidden>
      <div class="duel-panel duel-room-header">
        <div class="duel-room-code-bar">
          <strong id="duel-room-code" class="duel-room-code-badge"></strong>
          <div class="duel-copy-group">
            <button id="duel-copy" type="button" aria-label="Sao chép mã phòng">Copy mã</button>
            <button id="duel-copy-link" type="button" aria-label="Sao chép link mời">Copy link mời</button>
          </div>
        </div>
        <div class="duel-toolbar duel-room-actions">
          <button id="duel-ready" type="button" class="duel-primary-btn">Sẵn sàng</button>
          <button id="duel-rematch" type="button" class="duel-primary-btn" hidden>Đấu lại</button>
          <button id="duel-leave" type="button">Thoát</button>
        </div>
        <div class="duel-info">
          <label>Chế độ <select id="duel-next-mode">${modeOptions}</select></label>
          <strong id="duel-score" class="duel-score"></strong>
        </div>
        <p id="duel-match-info"></p><ol id="duel-round-results" class="duel-rounds"></ol>
      </div>
      <div class="duel-panel">
        <div class="duel-cube-header">
          <strong id="duel-own-name">Bạn</strong>
          <span id="duel-scramble" aria-label="Scramble" hidden></span>
          <output id="duel-clock" class="duel-clock">—</output>
        </div>
        <div class="duel-cube" id="duel-cube" aria-label="Rubik của bạn"></div>
        <button id="duel-forfeit" type="button" hidden>Bỏ cuộc</button>
      </div>
    </section>
    <p id="duel-status" role="status"></p>
    <a id="duel-login" class="duel-login-cta" hidden>Đăng nhập Google để chơi 1v1</a>
  </div>
  <div class="duel-side">
    <div class="shared-community-chat" data-community-chat data-quick-chat="true"></div>
    <section class="duel-panel" id="duel-opponent-panel" hidden>
      <h2 id="duel-opponent-name">Đối thủ</h2>
      <div id="duel-opponent" class="duel-opponent" aria-label="Rubik đối thủ"></div>
    </section>
  </div>
</div>
<div id="duel-toast" class="duel-toast" role="status" aria-live="polite" hidden></div>
<dialog id="duel-exit-dialog"><form method="dialog"><h2>Thoát phòng?</h2>
  <p>Thoát giữa trận sẽ tính thua cả trận.</p><button value="cancel">Ở lại</button><button value="leave">Thoát phòng</button>
</form></dialog>`);
const copyWalker=document.createTreeWalker(main,NodeFilter.SHOW_TEXT);
while(copyWalker.nextNode()){
  const node=copyWalker.currentNode;
  const raw=node.textContent??'', copy=raw.trim();
  if(copy&&!node.parentElement?.closest('header'))node.textContent=raw.replace(copy,t(copy));
}
for(const label of main.querySelectorAll<HTMLElement>('.duel-layout [aria-label]')){
  label.setAttribute('aria-label',t(label.getAttribute('aria-label')??''));
}

const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const button=(id:string)=>el<HTMLButtonElement>(id);
const select=(id:string)=>el<HTMLSelectElement>(id);
const form=(id:string)=>el<HTMLFormElement>(id);
const status=el('duel-status');
const invite=new URLSearchParams(location.search).get('match');
const format=(milliseconds:number|null)=>milliseconds===null?'X':formatTime(milliseconds);

function reduceGraphics(options:RendererOptions):RendererOptions {
  const reduced={...options,optimize:true};
  const surface=options.surface;
  if(surface){
    const {pulse:_pulse,glow:_glow,...staticSurface}=surface;
    if(staticSurface.stickers){
      const {normalMap:_normal,normalAtlases:_normalTiles,aoMap:_ao,roughnessMap:_roughness,
        centerBumpMap:_bump,centerMetalnessMap:_metalness,centerRoughnessMap:_centerRoughness,...stickers}=staticSurface.stickers;
      staticSurface.stickers=stickers;
    }
    reduced.surface=staticSurface;
  }
  return reduced;
}

interface Run {k:0;endT:number;preEvents:MoveEvent[];events:MoveEvent[]}
interface Draft {preEvents:MoveEvent[];events:MoveEvent[];pending?:Run}
interface Player {id:string;name:string;ready:boolean;rematch?:boolean;departed?:boolean;skinId?:string;score:{score:number}}
interface Snapshot {
  id:string;round:string;mode:Mode;nextMode:Mode;size:2|3;roundLimit:number;durationMs:number;serverNow:number;startMs:number|null;
  final:boolean;matchFinal:boolean;matchWinner:string|null;owner:string;stake:number;currency:'CB'|'ZN'|null;locked:boolean;
  rounds:{mode:Mode;winner:string|null;a:number|null;b:number|null}[];players:Player[];ownOutcome:'solved'|'forfeit'|null;
  opponent:{state:number[]}|null;scrambles:{moves:string[]}[];ack:number;gone?:boolean;left?:boolean;
}

function preferences(){
  const keys=['opponent-skin','low-graphics'] as const;
  const values=keys.map(key=>{
    const controls=document.querySelectorAll<HTMLInputElement>(`[name=${key}]`);
    try {
      const stored=localStorage.getItem('rubik.duel.'+key);
      if(stored)for(const control of controls)control.checked=control.value===stored;
      for(const control of controls)control.onchange=()=>localStorage.setItem('rubik.duel.'+key,control.value);
    }catch{/* Optional settings storage. */}
    return ()=>controls[0]!.checked;
  });
  return {showOpponent:values[0]!,lowGraphics:values[1]!};
}

async function boot(){
  const prefs=preferences();
  let renderer:CubeRenderer|undefined, opponent:CubeRenderer|undefined;
  const detachShading=bindShadingToggle(button('duel-shading'),disabled=>{
    renderer?.setShadingDisabled(disabled);
    opponent?.setShadingDisabled(disabled);
  });
  const accountReady=browserAccount(false).catch(()=>undefined);
  const disposeChat=mountCommunityChat(accountReady);
  window.addEventListener('pagehide',event=>{if(!event.persisted){disposeChat();detachShading();}});

  // UI đồng bộ 2 chiều chip <-> select, preset, popover bánh răng và toast (chạy cả trước khi đăng nhập để xem preview mượt)
  let toastTimer=0;
  const showToast=(msg:string)=>{
    const toast=el('duel-toast');
    toast.textContent=msg;toast.hidden=false;
    clearTimeout(toastTimer);
    toastTimer=window.setTimeout(()=>{toast.hidden=true;},2400);
  };
  const gearBtn=button('duel-gear-btn'), gearPop=el('duel-prefs-popover');
  const closeGear=()=>{gearPop.hidden=true;gearBtn.setAttribute('aria-expanded','false');};
  gearBtn.onclick=()=>{
    const open=gearPop.hidden;gearPop.hidden=!open;gearBtn.setAttribute('aria-expanded',String(open));
  };
  document.addEventListener('click',e=>{if(!gearPop.hidden&&e.target instanceof Node&&!gearPop.contains(e.target)&&!gearBtn.contains(e.target))closeGear();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!gearPop.hidden){closeGear();gearBtn.focus();}});

  const codeInput=el<HTMLInputElement>('duel-code');
  codeInput.addEventListener('input',()=>{const pos=codeInput.selectionStart;codeInput.value=codeInput.value.toUpperCase();if(pos!==null)codeInput.setSelectionRange(pos,pos);});

  const syncChips=(selectId:string)=>{
    const val=select(selectId).value;
    for(const chip of document.querySelectorAll<HTMLButtonElement>(`[data-chip-for="${selectId}"]`)){
      chip.setAttribute('aria-pressed',String(chip.dataset.value===val));
    }
  };
  const updatePreview=()=>{
    const modeKey=select('duel-mode').value as Mode;
    const limitVal=select('duel-limit').value;
    const durVal=select('duel-duration').value;
    const curVal=select('duel-currency').value;
    const stakeVal=select('duel-stake').value;
    const wagerText=curVal?`${stakeVal} ${curVal}`:t('Không cược');
    el('duel-preview-summary').textContent=`${modes[modeKey]??modeKey} · BO${limitVal} · ${durVal} ${t('phút')} · ${wagerText}`;
  };
  const refreshStakes=()=>{
    const currency=select('duel-currency').value;
    el('duel-stake-label').hidden=!currency;
    const amounts=currency==='CB'?[100,200,300,500]:[1,2];
    const stakeSel=select('duel-stake');
    const prev=stakeSel.value;
    stakeSel.replaceChildren(...amounts.map(n=>new Option(n+' '+currency,String(n))));
    if(amounts.map(String).includes(prev))stakeSel.value=prev;
    el('duel-stake-chips').replaceChildren(...amounts.map(n=>{
      const b=document.createElement('button');b.type='button';b.className='duel-chip';
      b.dataset.chipFor='duel-stake';b.dataset.value=String(n);b.textContent=`${n} ${currency}`;
      b.setAttribute('aria-pressed',String(stakeSel.value===String(n)));
      return b;
    }));
  };
  select('duel-mode').value='fullSolve';
  select('duel-limit').value='3';
  select('duel-duration').value='3';
  select('duel-currency').value='';
  refreshStakes();
  updatePreview();

  el('duel-lobby').addEventListener('click',e=>{
    const chip=(e.target as Element|null)?.closest<HTMLButtonElement>('.duel-chip');
    if(chip&&chip.dataset.chipFor){
      const sel=select(chip.dataset.chipFor);
      sel.value=chip.dataset.value??'';
      sel.dispatchEvent(new Event('change',{bubbles:true}));
    }
  });
  for(const s of ['duel-mode','duel-limit','duel-duration','duel-stake']){
    select(s).addEventListener('change',()=>{syncChips(s);updatePreview();});
  }
  select('duel-currency').addEventListener('change',()=>{
    syncChips('duel-currency');refreshStakes();updatePreview();
  });

  const candidate=await accountReady;
  if(!candidate){
    const login=el<HTMLAnchorElement>('duel-login');
    login.href=accessUrl();login.hidden=false;
    button('duel-create').disabled=true;
    form('duel-join').querySelector('button')!.disabled=true;
    return;
  }
  const account=candidate;
  const wallet=mountWallet(account);
  const settings=form('duel-settings');
  const create=button('duel-create');
  create.onclick=()=>{settings.requestSubmit();};

  let room:Snapshot|undefined, code='', origin:number|undefined, rendered='', busy=false, draft:Draft={preEvents:[],events:[]};
  let waitingForRematch=false;
  let accessToken='';
  let controller:CubeController|undefined;
  let viewFaces:ViewFacesReader|undefined;
  let graphics:typeof import('./race-graphics.js');
  let effects:ReturnType<typeof graphics.bindSkinEffects>|undefined, disposed=false, frame=0, lastProgress='', opponentState='';
  let disposeChampionIce:(()=>void)|undefined;
  let graphicsKey='', loading=false, pendingAction:()=>void=()=>{};
  const detachers:(()=>void)[]=[];
  const appearanceCache=new Map<string,Promise<Appearance>>();
  const prefKey=(room:Snapshot)=>`rubik.duel.${account.id}.${room.id}.${room.round}`;
  const save=()=>{if(room)try{localStorage.setItem(prefKey(room),JSON.stringify(draft));}catch{/* Continue in memory. */}};
  const elapsed=(stamp=performance.now())=>origin===undefined?-18001:Math.floor(stamp-origin);
  const canMove=(s:Snapshot,t:number)=>!s.final&&!s.ownOutcome&&!draft.pending&&t>=-15000&&t<=s.durationMs;
  const getAppearance=(id?:string)=>{
    if(!id)return;
    let pending=appearanceCache.get(id);
    if(!pending){
      pending=fetch('/api/skin-appearance?id='+encodeURIComponent(id),{signal:AbortSignal.timeout(10000)})
        .then(async r=>{if(!r.ok)throw new Error();return (await r.json()).appearance as Appearance;})
        .catch(error=>{appearanceCache.delete(id);throw error;});
      appearanceCache.set(id,pending);
    }
    return pending;
  };
  const mountCubes=(size:2|3)=>{
    if(controller){
      controller.setSize(size);viewFaces?.invalidate();opponent!.setSize(size);opponent!.setState(solvedState(size));return;
    }
    const duelCube=el('duel-cube');
    const {CubeRenderer,viewMove,attachDrag}=graphics;
    const shadingDisabled=readCubeShadingDisabled();
    renderer=new CubeRenderer(duelCube,{optimize:true,disableShading:shadingDisabled});
    renderer.setSpeed(40);
    opponent=new CubeRenderer(el('duel-opponent'),{optimize:true,disableShading:shadingDisabled});
    opponent.setSize(size);opponent.setState(solvedState(size));
    controller=new CubeController(renderer,size);controller.lockInput('race');
    viewFaces=createViewFacesReader(renderer,()=>duelCube,()=>controller?.size??size);
    renderer.onMoveAnimated=()=>effects?.play();
    const bindings=loadSettings(()=>localStorage).settings;
    detachers.push(attachKeyboard(controller,()=>{},()=>bindings.profiles[bindings.activeProfile]!.bindings,move=>viewMove(move,viewFaces!.read())));
    detachers.push(mountMobileXyzControls(duelCube,()=>controller,move=>viewMove(move,viewFaces!.read())));
    detachers.push(attachDrag(renderer,controller,()=>{}));
    controller.setMoveGate((move,stamp)=>{
      const time=elapsed(stamp);
      return !!room&&rendered===room.round&&canMove(room,time)&&
        (time<0 ? move.type==='rotation'&&draft.preEvents.length<200 : draft.events.length<4000);
    });
    detachers.push(controller.onMoveApplied(event=>{
      if(!room||loading)return;
      const time=elapsed(event.t);
      const item={m:event.move,t:time<0?time+15000:time};
      if(time<0)draft.preEvents.push(item);
      else{
        draft.events.push(item);
        if(raceComplete(event.stateAfter,room.mode)){
          draft.pending={k:0,endT:time,preEvents:draft.preEvents,events:draft.events};
          controller!.lockInput('race');
          renderClock();
          void poll();
        }
      }
      save();
    }));
  };
  const refreshGraphics=async(s:Snapshot)=>{
    const {bindSkinEffects,skinLayout,skinPalette,skinSurface,mountChampionIceTurn}=graphics;
    const own=s.players.find(p=>p.id===account.id)?.skinId;
    const other=prefs.showOpponent()?s.players.find(p=>p.id!==account.id)?.skinId:undefined;
    const key=[s.size,own,other,prefs.lowGraphics()].join(':');
    if(graphicsKey===key)return;
    graphicsKey=key;
    try{
      const [mine,theirs,champion]=await Promise.allSettled([getAppearance(own),getAppearance(other),loadEquippedChampion(account,s.size)]);
      if(disposed||graphicsKey!==key||!renderer||!controller||!opponent)return;
      const reduced=prefs.lowGraphics();
      const look=(appearance:Appearance|undefined)=>{
        const surface=skinSurface(appearance);
        return {...skinLayout(appearance),theme:skinPalette(appearance),...(surface?{surface}:{})};
      };
      const ownChampion=champion.status==='fulfilled'?champion.value:undefined;
      const quality=(options:RendererOptions)=>reduced?reduceGraphics(options):{...options,optimize:true};
      if(ownChampion||mine.status==='fulfilled'){
        const appearance=mine.status==='fulfilled'?mine.value:undefined;
        renderer.setAppearance(quality(ownChampion?.options??look(appearance)),controller.cube.state);
        viewFaces?.invalidate();
        effects?.dispose();
        effects=appearance&&!reduced&&!ownChampion?bindSkinEffects(renderer,appearance):undefined;
        disposeChampionIce?.();
        disposeChampionIce=ownChampion&&s.size===2&&!reduced?mountChampionIceTurn(renderer,()=>!prefs.lowGraphics()):undefined;
      }
      if(theirs.status==='fulfilled'){
        const state=room?.opponent?.state;
        opponent.setAppearance(quality(look(theirs.value)),state?.length===6*s.size*s.size?Uint8Array.from(state):solvedState(s.size));
      }
      if((!ownChampion&&mine.status==='rejected')||theirs.status==='rejected')graphicsKey='';
    }catch{if(graphicsKey===key)graphicsKey='';}
  };
  function paint(s:Snapshot){
    const previous=room;
    room=s;
    el('duel-lobby').hidden=true;el('duel-room').hidden=false;el('duel-opponent-panel').hidden=false;
    if(previous?.round!==s.round){
      mountCubes(s.size);
      rendered='';lastProgress='';opponentState='';graphicsKey='';
      draft={preEvents:[],events:[]};
      try {
        const stored=JSON.parse(localStorage.getItem(prefKey(s))??'null') as Draft|null;
        if(stored&&Array.isArray(stored.preEvents)&&Array.isArray(stored.events))draft=stored;
      }catch{/* Fresh round. */}
    }
    if(s.ack>=0||s.final)delete draft.pending;
    const scramble=s.scrambles[0]?.moves;
    if(scramble&&rendered!==s.round){
      loading=true;
      controller!.setMoveGate(undefined);
      controller!.unlockInput('race');
      controller!.reset();
      controller!.sequence([...scramble,...draft.preEvents.map(e=>e.m),...draft.events.map(e=>e.m)].join(' '),0);
      renderer!.setState(controller!.cube.state);
      renderer!.resetCamera();
      loading=false;
      rendered=s.round;
      controller!.setMoveGate((move,stamp)=>{
        const time=elapsed(stamp);
        return !!room&&canMove(room,time)&&(time<0?move.type==='rotation'&&draft.preEvents.length<200:draft.events.length<4000);
      });
    }
    if(s.opponent?.state.length===6*s.size*s.size){
      const key=s.opponent.state.join(',');
      if(opponentState!==key){
        opponent!.setState(Uint8Array.from(s.opponent.state));opponentState=key;
      }
    }
    void refreshGraphics(s);
    const own=s.players.find(p=>p.id===account.id),other=s.players.find(p=>p.id!==account.id);
    waitingForRematch=Boolean(s.matchFinal&&own?.rematch&&other&&!other.departed);
    el('duel-room-code').textContent=t('Mã: ')+s.id;
    el('duel-score').textContent=`${t('Bạn')} ${own?.score.score??0} : ${other?.score.score??0} ${t('Đối thủ')}`;
    el('duel-own-name').textContent=own?.name??t('Bạn');
    el('duel-opponent-name').textContent=other?.name??t('Đang chờ đối thủ');
    const scrambleLabel=el('duel-scramble');
    scrambleLabel.textContent=scramble?.join(' ')??'';
    scrambleLabel.hidden=!scramble?.length||rendered!==s.round;
    const round=Math.min(s.roundLimit,s.rounds.length+(s.final||s.matchFinal?0:1));
    el('duel-match-info').textContent=`${t('Ván')} ${Math.max(1,round)}/${s.roundLimit} · ${s.durationMs/60000} ${t('phút/ván')} · ${s.currency?s.stake+' '+s.currency+' '+t('mỗi người'):t('Không cược')}`;
    const first=s.players[0]?.id===account.id;
    el('duel-round-results').replaceChildren(...s.rounds.map(result=>{
      const line=document.createElement('li');
      const winner=t(result.winner===null?'Hòa':result.winner===account.id?'Thắng':'Thua');
      line.textContent=`${modes[result.mode]} · ${format(first?result.a:result.b)} : ${format(first?result.b:result.a)} · ${winner}`;
      return line;
    }));
    select('duel-next-mode').value=s.nextMode;
    button('duel-ready').hidden=s.matchFinal||s.startMs!==null&&!s.final;
    button('duel-ready').disabled=!!own?.ready||!other;
    button('duel-rematch').hidden=!s.matchFinal;
    button('duel-rematch').disabled=!!own?.rematch||!other||!!other.departed;
    button('duel-forfeit').hidden=s.startMs===null||s.final||!!s.ownOutcome||!!draft.pending;
    if(s.matchFinal)status.textContent=t(s.matchWinner===null?'Trận hòa':s.matchWinner===account.id?'Bạn thắng trận':'Bạn thua trận');
    else if(s.final)status.textContent=t('Ván đã kết thúc. Hai người bấm Sẵn sàng để chơi tiếp.');
    else if(s.startMs===null)status.textContent=t(other?'Hai người bấm Sẵn sàng để bắt đầu.':'Gửi mã phòng cho đối thủ.');
    else status.textContent=t(s.ownOutcome==='solved'?'Đã giải xong. Đang chờ đối thủ.':s.ownOutcome==='forfeit'?'Bạn đã bỏ cuộc ở ván này.':'');
    save();
    renderClock();ensureDraw();
  }
  async function call(action:string,extra:Record<string,unknown>={}){
    const started=performance.now();
    accessToken=await account.token();
    const response=await fetch(action==='get'?`/api/race-match?id=${code}`:'/api/race-match',{
      method:action==='get'?'GET':'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},
      ...(action==='get'?{}:{body:JSON.stringify({id:code,action,round:room?.round,mode:room?.nextMode,...extra})}),
      signal:AbortSignal.timeout(9000)
    });
    const data=await response.json();
    if(!response.ok)throw new Error(data.error??'Không kết nối được phòng.');
    const next=data as Snapshot;
    if(next.gone||next.left){
      room=undefined;code='';origin=undefined;
      waitingForRematch=false;
      el('duel-lobby').hidden=false;el('duel-room').hidden=true;el('duel-opponent-panel').hidden=true;
      history.replaceState(null,'',location.pathname);
      status.textContent=t(next.left?'Đã rời phòng.':'Phòng đã đóng.');
      renderClock();ensureDraw();
      return;
    }
    if(next.round!==room?.round||origin===undefined)origin=next.startMs===null?undefined:started+(performance.now()-started)/2+next.startMs+18000-next.serverNow;
    paint(next);
  }
  async function poll(action='get',extra:Record<string,unknown>={}){
    if(!code||disposed||(action==='get'&&room?.matchFinal&&!waitingForRematch))return;
    if(busy){
      if(action!=='get')pendingAction=()=>{void poll(action,extra);};
      return;
    }
    busy=true;
    // Keep checking if the rematch response is lost after the server accepts it.
    if(action==='rematch')waitingForRematch=true;
    try{
      if(action==='get'&&draft.pending&&room&&!room.final)await call('cube_done',{run:draft.pending});
      else if(action==='get'&&room&&rendered===room.round&&canMove(room,elapsed())){
        const key=draft.preEvents.length+':'+draft.events.length;
        if(key!=='0:0'&&key!==lastProgress){
          await call('progress',{progress:{k:0,preEvents:draft.preEvents,events:draft.events}});
          lastProgress=key;
        }else await call('get');
      }else await call(action,extra);
    }catch(error){
      status.textContent=error instanceof Error?t(error.message):'Mất kết nối. Đồng hồ vẫn chạy.';
      if(action==='get'&&draft.pending&&room&&elapsed()>room.durationMs+3000){
        delete draft.pending;save();renderClock();
      }
    }finally{
      busy=false;
      const next=pendingAction;pendingAction=()=>{};next();
    }
  }
  async function ensureName(){
    const headers={Authorization:'Bearer '+await account.token(),'Content-Type':'application/json'};
    const response=await fetch('/api/player',{headers,signal:AbortSignal.timeout(9000)});
    if(!response.ok)throw new Error('Không tải được tên hiển thị.');
    if((await response.json()).name)return;
    const dialog=el<HTMLDialogElement>('race-name-dialog'), nameForm=form('race-name-form');
    await new Promise<void>(resolve=>{
      nameForm.onsubmit=async event=>{
        event.preventDefault();
        const submit=nameForm.querySelector('button')!;submit.disabled=true;
        try{
          const response=await fetch('/api/player',{method:'POST',headers,body:JSON.stringify({name:el<HTMLInputElement>('race-name').value}),signal:AbortSignal.timeout(9000)});
          if(!response.ok)throw new Error((await response.json()).error);
          dialog.close();resolve();
        }catch(error){el('race-name-error').textContent=error instanceof Error?error.message:'Không lưu được tên.';}
        finally{submit.disabled=false;}
      };
      dialog.oncancel=event=>event.preventDefault();dialog.showModal();
    });
  }
  let entering=false;
  async function enter(action:'create'|'join',id:string,extra:Record<string,unknown>={}){
    if(entering||room)return;
    if(!/^[A-Z0-9]{8}$/.test(id)){status.textContent='Mã phòng gồm 8 ký tự.';return;}
    entering=true;
    try{
      await ensureName();
      // Load before joining so a slow download never uses up inspection time.
      graphics ??= await import('./race-graphics.js');
      if(disposed)return;
      code=id;await poll(action,extra);
      if(room){
        const url=new URL(location.href);url.searchParams.set('match',id);history.replaceState(null,'',url);
      }else code='';
    }catch(error){status.textContent=error instanceof Error?error.message:'Không vào được phòng.';}
    finally{entering=false;}
  }
  form('duel-join').onsubmit=event=>{event.preventDefault();void enter('join',el<HTMLInputElement>('duel-code').value.trim().toUpperCase());};
  settings.onsubmit=event=>{
    event.preventDefault();
    const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const id=Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>alphabet[n%32]).join('');
    const currency=select('duel-currency').value||null;
    void enter('create',id,{mode:select('duel-mode').value,roundLimit:Number(select('duel-limit').value),
      durationMs:Number(select('duel-duration').value)*60000,currency,stake:currency?Number(select('duel-stake').value):0});
  };
  button('duel-copy').onclick=()=>{if(code)void navigator.clipboard.writeText(code).then(
    ()=>{status.textContent=t('Đã sao chép mã phòng.');showToast(t('Đã sao chép mã phòng'));},()=>{status.textContent=t('Mã phòng: ')+code;});};
  button('duel-copy-link').onclick=()=>{
    if(!code)return;
    const inviteUrl=`${location.origin}/race.html?match=${code}`;
    void navigator.clipboard.writeText(inviteUrl).then(
      ()=>{status.textContent=t('Đã sao chép link mời.');showToast(t('Đã sao chép link mời'));},()=>{status.textContent=inviteUrl;});
  };
  button('duel-ready').onclick=()=>{void poll('ready');};
  button('duel-rematch').onclick=()=>{void poll('rematch');};
  button('duel-forfeit').onclick=()=>{void poll('forfeit');};
  select('duel-next-mode').onchange=()=>{void poll('mode',{mode:select('duel-next-mode').value});};
  const exit=el<HTMLDialogElement>('duel-exit-dialog');
  button('duel-leave').onclick=()=>{exit.returnValue='';exit.showModal();};
  exit.onclose=()=>{if(exit.returnValue==='leave')void poll('leave');};
  create.disabled=false;
  form('duel-join').querySelector('button')!.disabled=false;
  const forfeitBtn=button('duel-forfeit');
  const nextModeSelect=select('duel-next-mode');
  const clockEl=el('duel-clock');
  let lastClock='';
  const needsDraw=()=>!disposed&&!document.hidden&&Boolean(room&&!room.final&&origin!==undefined);
  const stopDraw=()=>{if(frame){cancelAnimationFrame(frame);frame=0;}};
  function renderClock(){
    if(disposed)return;
    const time=elapsed(),s=room;
    if(s){
      const hideForfeit=s.startMs===null||s.final||!!s.ownOutcome||!!draft.pending||time>=s.durationMs;
      if(forfeitBtn.hidden!==hideForfeit)forfeitBtn.hidden=hideForfeit;
      const disableNextMode=s.owner!==account.id||(s.startMs!==null&&!s.final&&time>=0);
      if(nextModeSelect.disabled!==disableNextMode)nextModeSelect.disabled=disableNextMode;
    }
    if(controller){
      const unlocked=Boolean(s&&rendered===s.round&&canMove(s,time));
      if(unlocked)controller.unlockInput('race');else controller.lockInput('race');
    }
    const nextClock=!s||origin===undefined?'—':s.final?t('Kết thúc'):time< -15000?`${t('Bắt đầu sau')} ${Math.ceil((-15000-time)/1000)}`:time<0?`Inspection ${Math.ceil(-time/1000)}`:formatTime(Math.max(0,s.durationMs-time));
    if(lastClock!==nextClock){lastClock=nextClock;if(clockEl.textContent!==nextClock)clockEl.textContent=nextClock;}
  }
  function draw(){
    frame=0;
    if(!needsDraw())return;
    renderClock();
    if(needsDraw())frame=requestAnimationFrame(draw);
  }
  function ensureDraw(){
    if(needsDraw()){if(!frame)frame=requestAnimationFrame(draw);}
    else stopDraw();
  }
  const onVisibility=()=>{if(document.hidden)stopDraw();else{renderClock();ensureDraw();}};
  document.addEventListener('visibilitychange',onVisibility);
  detachers.push(()=>document.removeEventListener('visibilitychange',onVisibility));
  if(invite)void enter('join',invite.toUpperCase());
  const timer=setInterval(()=>{if(!entering)void poll();},1000);
  renderClock();ensureDraw();
  window.addEventListener('pagehide',event=>{
    if(room?.owner===account.id&&code&&accessToken){
      void fetch('/api/race-match',{
        method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},
        body:JSON.stringify({id:code,action:'leave'}),keepalive:true
      }).catch(()=>{/* An unreachable server still expires inactive rooms. */});
    }
    if(event.persisted)return;
    disposed=true;clearInterval(timer);stopDraw();
    for(const detach of detachers)detach();
    effects?.dispose();disposeChampionIce?.();controller?.dispose();opponent?.dispose();renderer=undefined;opponent=undefined;wallet.dispose();account.dispose();
  });
}

void boot().catch(error=>{status.textContent=error instanceof Error?error.message:'Không mở được 1v1.';});
