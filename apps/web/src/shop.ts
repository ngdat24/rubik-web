import {CubeController} from '@rubik/controller';
import {CubeRenderer} from '@rubik/renderer';
import type {CloudAccount} from './account.js';
import {accessUrl} from './auth-client.js';
import {attachDrag} from './drag.js';
import {attachKeyboard} from './keyboard.js';
import {language, t} from './i18n.js';
import {newId} from './id.js';
import {bindSkinEffects,skinLayout,skinPalette,skinSurface} from './skin-effects.js';
import type {Appearance} from './skin-effects.js';
import './shop.css';
import {prometheusSeasonBanner} from './prometheus-season-banner.js';
import './prometheus-gameplay.css';
import {championInventory} from './champion-inventory.js';
import type {ChampionAward} from './champion-account.js';
import type {ChampionSize} from './champion-design.js';
import {cbCoinSvg,crateSvg,editPencilIcon,isometricCubeSvg,utilitySvg,znGemSvg} from './shop-icons.js';

type Currency = 'CB' | 'ZN';
type Tier = 'white' | 'blue' | 'purple' | 'gold' | 'red';
type Skin = {
  id:string;
  name:string;
  tier:Tier;
  appearance:Appearance;
};
type Crate = 'core' | 'maglev' | 'quantum';
type Offer = {id:string; tier:Tier; skin:Skin|null; price:number; currency:Currency; purchased:boolean};
type Item = {id:string; kind:'skin'|'utility'; equipped:boolean; expiresAt:string|null; skin:Skin|null;customName?:string|null;nameRequired?:boolean};
const starterSakuraId = 's1_epic_maglev_coil_01';
const guestSkinKey = 'rubik.guest-sakura-equipped';
const sakuraAtlases = (kind:'map'|'normal') => Object.fromEntries(
  ['U','R','F','D','L','B'].map(face=>[face,`/assets/skins/s1_epic_japan_sakura_01/${kind}_${face.toLowerCase()}.png`])
);
const STARTER_SAKURA_SKIN:Skin = {
  id:starterSakuraId, name:'Phú Sĩ Anh Đào', tier:'purple',
  appearance:{
    geometry:{borderless:false,sticker_corner_ratio:0.12},
    body:{color:'#141118',roughness:0.3,metalness:0.25},
    layers:{
      layer_1_base:{
        face_colors:{U:'#E6EBF2',D:'#D49B1A',F:'#16855E',B:'#1E52A8',L:'#D4551A',R:'#CF4268'},
        texture_replaces_color:true,tile_atlases:sakuraAtlases('map'),normal_atlases:sakuraAtlases('normal')
      },
      layer_2_surface:{material_type:'translucent',roughness:0.22,metalness:0.08,opacity:1,normal_scale:0.45}
    }
  }
};
type Prize = {skin?:Skin; refund?:{amount:number;currency:Currency}; currency?:Currency; amount?:number; milestone?:number; utility?:string};
type DrawBand = {id:string;weight:number};
type CrateRule = {currency:Currency;single:number;quantity:number;batch:number;purple:number;gold:number;bands:DrawBand[]};
type Catalog = {
  reroll:number[];
  crates:Record<Crate,CrateRule>;
  utilities:Record<string,Partial<Record<Currency,number>> & {days?:number}>;
  wheel:{single:number;batches:number[];bands:DrawBand[]};
};
type Snapshot = {
  catalog:Catalog;
  cb:number; zn:number; offers:Offer[]; rerolls:number; inventory:Item[]; result:Prize[];
  crates:Record<Crate,{enabled:boolean;purpleMisses:number;goldMisses:number}>;
  season:{id:string; name:string; endsAt:string|null; spins:number; milestones:number[]}|null;
};
type Action =
  | {action:'name_prometheus';name:string}
  | {action:'buy_skin'; offerId:string}
  | {action:'equip_skin'; id:string|null}
  | {action:'equip_utility'; id:string|null; slot:'sound'|'trail'}
  | {action:'buy_utility'; id:string; currency:Currency}
  | {action:'open_crate'; crate:Crate; quantity:number}
  | {action:'spin'; season:string; quantity:number}
  | {action:'reroll'};
const tabs = {
  skins:'Mua skin', crates:'Mở hòm', utilities:'Phụ kiện & Tiện ích',
  season:'Vòng quay mùa giải', inventory:'Kho skin'
};
type Tab = keyof typeof tabs;
const tiers = {white:'Phổ thông', blue:'Hiếm', purple:'Sử thi', gold:'Huyền thoại', red:'Tuyệt phẩm mùa giải'};
const crateNames = {core:'Hòm Phôi Lập Phương',maglev:'Hòm Từ Tính',quantum:'Hòm Lượng Tử'};
const utilities:Record<string,string> = {
  fx_sound_purple_01:'Âm thanh xoay bậc tím',
  fx_trail_purple_01:'Vệt sáng / hiệu ứng giải xong bậc tím',
  fx_trail_gold_01:'Vệt sáng / hiệu ứng giải xong bậc vàng',
  util_nameplate_7d:'Khung tên 7 ngày',
  util_nameplate_30d:'Khung tên 30 ngày'
};
const percent=new Intl.NumberFormat(language==='vi'?'vi-VN':'en',{style:'percent',maximumFractionDigits:1});
const odds=(bands:DrawBand[])=>bands.map(({id,weight})=>{
  const label=id==='cb100'?'100 CB':id==='cb200'?'200 CB':tiers[id as Tier];
  return t(label)+' '+percent.format(weight/1000);
}).join(' · ');
const integer = new Intl.NumberFormat(language === 'vi' ? 'vi-VN' : 'en');
const money = (amount:number,currency:Currency) => `${integer.format(amount)} ${currency}`;
const format = (key:string, values:Record<string,string|number>) =>
  t(key).replace(/\{(\w+)\}/g, (match, name:string) => String(values[name] ?? match));
const dateTime = (value:string) => new Date(value).toLocaleString(language === 'vi' ? 'vi-VN' : 'en', {timeZone:'Asia/Ho_Chi_Minh'});
const soundId = (id:string) => id === 'fx_sound_purple_01' ? 'sound_purple_tactile_01' : id;
const trailId = (id:string) => id === 'fx_trail_purple_01' ? 'trail_violet_arc' : 'trail_solar_flare';
const effectSlot = (id:string) => id.startsWith('fx_trail_') ? 'trail'
  : id === 'fx_sound_purple_01' || id.startsWith('sound_') ? 'sound' : undefined;

function countdownUtc7():string {
  const nowMs = Date.now() + 7 * 3600_000;
  const dayMs = 86_400_000;
  const remainSec = Math.max(0, Math.floor((dayMs - (nowMs % dayMs)) / 1000));
  const h = Math.floor(remainSec / 3600);
  const m = Math.floor((remainSec % 3600) / 60);
  const s = remainSec % 60;
  const pad = (n:number) => String(n).padStart(2,'0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function currencyIcon(currency:Currency, size = 15):SVGSVGElement {
  return currency === 'CB' ? cbCoinSvg(size) : znGemSvg(size);
}

function node<K extends keyof HTMLElementTagNameMap>(tag:K, text?:string):HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}
function button(label:string, click:()=>void, disabled=false, className?:string) {
  const element = node('button',label);
  element.type = 'button';
  element.disabled = disabled;
  if (className) element.className = className;
  element.addEventListener('click',click);
  return element;
}
class ShopRequestError extends Error {
  constructor(message:string,readonly retry:boolean) {super(message);}
}

export function mountShop(account:CloudAccount|undefined, equip:(appearance?:Appearance)=>void,
  canPreview:()=>boolean,lowFx:()=>boolean,
  equipChampion:(size:ChampionSize,award?:ChampionAward)=>Promise<void>=async()=>{}
) {
  const dialog = document.querySelector<HTMLDialogElement>('#shop-dialog')!;
  const wallet = document.querySelector<HTMLOutputElement>('#shop-wallet')!;
  const tabBar = document.querySelector<HTMLElement>('#shop-tabs')!;
  const status = document.querySelector<HTMLElement>('#shop-status')!;
  const content = document.querySelector<HTMLElement>('#shop-content')!;
  const confirmation = document.querySelector<HTMLElement>('#shop-confirmation')!;
  const preview = document.querySelector<HTMLElement>('#shop-preview')!;
  const previewCube = document.querySelector<HTMLElement>('#shop-preview-cube')!;
  const shopOpen = document.querySelector<HTMLButtonElement>('#shop-open')!;
  const shopClose = document.querySelector<HTMLButtonElement>('#shop-close')!;
  const previewClose = document.querySelector<HTMLButtonElement>('#shop-preview-close')!;
  shopClose.setAttribute('aria-label',t('Đóng'));
  const abort = new AbortController();
  let active:Tab = 'skins';
  let snapshot:Snapshot|undefined;
  let guestSkinEquipped = false;
  if (!account) {
    try {guestSkinEquipped = sessionStorage.getItem(guestSkinKey) === '1';} catch {/* Use in-memory state. */}
    if (guestSkinEquipped) equip(STARTER_SAKURA_SKIN.appearance);
  }
  let pending:(Action & {requestId:string})|undefined;
  let releasePreview:(()=>void)|undefined;
  let equippedKey = '';
  const missingPreviews = new Set<string>();
  let busy = false;
  let error = '';
  let inventorySize:ChampionSize=3;
  let prometheusReceipt:string|undefined;
  let previewRevision=0;
  let countdownTimer:number|undefined;
  const clearCountdown = () => {
    if (countdownTimer !== undefined) {
      window.clearInterval(countdownTimer);
      countdownTimer = undefined;
    }
  };
  const champions=championInventory(account,()=>render(),equipChampion,canPreview,()=>void load());

  const closePreview = () => {
    previewRevision++;
    releasePreview?.();
    releasePreview = undefined;
    preview.hidden = true;
    content.hidden = false;
  };
  const closeConfirm = () => {
    confirmation.hidden = true;
    confirmation.replaceChildren();
  };
  const switchTab = (tab:Tab) => {
    closePreview();
    closeConfirm();
    active = tab;
    render();
  };
  const showPreview = async(skin:Skin,championSize?:ChampionSize) => {
    if (!canPreview()) {status.textContent=t('Chờ lượt giải kết thúc để xem thử skin.');return;}
    closePreview();
    closeConfirm();
    const revision=previewRevision;
    content.hidden = true;
    preview.hidden = false;
    document.querySelector('#shop-preview-title')!.textContent = t(skin.name);
    let renderer:CubeRenderer|undefined;
    let controller:CubeController|undefined;
    try {
      const prometheus=skin.id==='s1_red_crimson_core'?await import('./prometheus-live.js'):undefined;
      const surface = skinSurface(skin.appearance);
      if (surface && lowFx()) delete surface.pulse;
      const championDesign=championSize?await import('./champion-design.js'):undefined;
      const design=championDesign?await championDesign.loadChampionDesign(championSize):undefined;
      if(revision!==previewRevision||abort.signal.aborted)return;
      renderer = new CubeRenderer(previewCube,design&&championDesign?championDesign.championRendererOptions(design,'borderless',championSize):{size:3,optimize:true,...skinLayout(skin.appearance),theme:skinPalette(skin.appearance),...(surface ? {surface} : {})});
      controller = new CubeController(renderer,championSize??3);
      const motion=design?await import('./champion-motion.js'):undefined;
      if(revision!==previewRevision||abort.signal.aborted){controller.dispose();return;}
      const championMotion=motion&&design?motion.mountChampionMotion(previewCube,renderer,controller,design.interaction_fx.sound_file,()=>!lowFx(),championSize):undefined;
      const livePrometheus=prometheus?.mountPrometheus(previewCube,renderer,controller,lowFx);
      previewCube.classList.toggle('prometheus-gameplay',Boolean(livePrometheus));
      const core=livePrometheus?button(t('Mở lớp xem lõi'),()=>{
        const open=livePrometheus.toggleCore();
        core!.textContent=t(open?'Đóng lớp trên':'Mở lớp xem lõi');
        core!.setAttribute('aria-pressed',String(open));
      }):undefined;
      if(core){core.setAttribute('aria-pressed','false');previewClose.before(core);}
      const detach = attachDrag(renderer,controller,()=>{},championMotion?.commit,livePrometheus?{
        begin:move=>livePrometheus.beginDrag(move),update:angle=>livePrometheus.updateDrag(angle),
        end:()=>livePrometheus.endDrag(),resume:angle=>livePrometheus.resumeDrag(angle),
      }:undefined);
      const detachKeys = attachKeyboard(controller,()=>{},undefined,undefined,previewCube);
      const effects = livePrometheus?undefined:bindSkinEffects(renderer,lowFx()?undefined:skin.appearance);
      renderer.onMoveAnimated = () => effects?.play();
      releasePreview = () => {core?.remove();livePrometheus?.dispose();previewCube.classList.remove('prometheus-gameplay');championMotion?.dispose();effects?.dispose();detachKeys();detach();controller?.dispose();};
      previewCube.focus();
    } catch {
      if (controller) controller.dispose(); else renderer?.dispose();
      if(revision!==previewRevision||abort.signal.aborted)return;
      closePreview();
      status.textContent = t('Chưa thể mở bản xem thử 3D.');
    }
  };
  const canSpend = (price:number,currency:Currency) => Boolean(snapshot) &&
    (currency === 'CB' ? snapshot!.cb : snapshot!.zn) >= price;
  const purchase = (name:string, price:number, currency:Currency, action:Action, label?:string, extraClass?:string) => {
    const text = label ?? money(price,currency);
    const btn = button('', () => {
      if(busy||pending||!canSpend(price,currency))return;
      if(action.action==='spin'){
        closeConfirm();
        void load({...action,requestId:newId()});
        return;
      }
      confirmation.hidden = false;
      const confirm = button(t('Xác nhận'), () => {
        closeConfirm();
        void load({...action,requestId:newId()});
      }, false, 'shop-btn shop-btn-equip');
      const actionsRow = node('div');
      actionsRow.className = 'shop-confirm-actions';
      actionsRow.append(confirm, button(t('Hủy'), closeConfirm, false, 'shop-btn shop-btn-ghost'));
      confirmation.replaceChildren(
        node('p',format('Dùng {price} cho {name}? Giao dịch đã xác nhận không thể hoàn tác.',
          {price:money(price,currency),name})),
        actionsRow
      );
      confirm.focus();
    }, busy || Boolean(pending) || !canSpend(price,currency), `shop-btn shop-btn-price shop-btn-${currency.toLowerCase()}${extraClass ? ' ' + extraClass : ''}`);
    const span = node('span', text);
    btn.append(currencyIcon(currency, 15), span);
    return btn;
  };
  const prometheusNameForm=(item:Item,onCancel?:()=>void)=>{
    const form=node('form');form.className='champion-name-form';
    const label=node('label',t('Tên skin'));const input=node('input');input.type='text';input.maxLength=32;input.required=true;
    const savedValue=()=>pending?.action==='name_prometheus'?pending.name:item.customName??'';
    input.value=savedValue();input.placeholder=language==='en'?'Divine Flame Prometheus':'Lửa thiêng Prometheus';
    input.disabled=busy||Boolean(pending);label.append(input);
    const save=node('button',item.nameRequired?t('Đặt tên & nhận · Miễn phí'):t('Đổi tên · 500 CB'));save.type='submit';
    save.className='shop-btn shop-btn-cb';
    save.disabled=busy||Boolean(pending)||(!item.nameRequired&&!canSpend(500,'CB'));
    const formActions=node('div');formActions.className='shop-rename-actions';
    formActions.append(save);
    if(onCancel)formActions.append(button(t('Hủy'),()=>{input.value=savedValue();onCancel();},false,'shop-btn shop-btn-ghost'));
    form.append(label,formActions,node('p',item.nameRequired?t('Đặt tên để hoàn tất nhận skin. Lần đầu miễn phí.'):t('Đổi tên tốn 500 CB/lần.')));
    form.onsubmit=event=>{event.preventDefault();const name=input.value.trim().normalize('NFC');
      if(busy||pending||!name||Array.from(name).length>32)return;
      const submit=()=>{closeConfirm();void load({action:'name_prometheus',name,requestId:newId()});};
      if(item.nameRequired){submit();return;}
      confirmation.hidden=false;
      const actionsRow=node('div');actionsRow.className='shop-confirm-actions';
      actionsRow.append(button(t('Xác nhận'),submit,false,'shop-btn shop-btn-equip'),button(t('Hủy'),closeConfirm,false,'shop-btn shop-btn-ghost'));
      confirmation.replaceChildren(node('p',t('Xác nhận đổi tên Prometheus với giá 500 CB?')),actionsRow);
      confirmation.scrollIntoView({block:'nearest'});
    };return form;
  };
  const skinCard = (skin:Skin, appendActions:(actions:HTMLElement, card:HTMLElement)=>void, literalName=false) => {
    const card = node('article');
    card.className = 'shop-card shop-skin-card';
    card.dataset.tier = skin.tier;
    const tierBadge = node('p',t(tiers[skin.tier]));
    tierBadge.className = 'shop-card-tier';
    const title = node('h3',literalName?skin.name:t(skin.name));
    const visual = isometricCubeSvg(skinPalette(skin.appearance), 3);
    const actions = node('div');
    actions.className = 'shop-card-actions';
    actions.append(button(t('Thử trên khối 3D'),()=>showPreview(skin),busy,'shop-btn shop-btn-preview'));
    card.append(tierBadge, title, visual, actions);
    if (/^[a-z0-9_-]+$/i.test(skin.id) && !missingPreviews.has(skin.id)) {
      const thumbnail = node('img');
      thumbnail.alt = '';
      thumbnail.decoding = 'async';
      thumbnail.hidden = true;
      thumbnail.onload = () => {
        thumbnail.hidden = false;
        visual.hidden = true;
      };
      thumbnail.onerror = () => {missingPreviews.add(skin.id);thumbnail.remove();};
      thumbnail.src = '/assets/skins/'+skin.id+'/preview.png';
      card.insertBefore(thumbnail, visual);
    }
    appendActions(actions, card);
    return card;
  };
  const showSkins = (state:Snapshot) => {
    const dealsBar = node('div');
    dealsBar.className = 'shop-deals-bar';

    const dealsLeft = node('div');
    dealsLeft.className = 'shop-deals-meta';
    const dealsTitle = node('span', language === 'en' ? 'DAILY DEALS' : 'ƯU ĐÃI NGÀY');
    dealsTitle.className = 'shop-section-pill';
    const countdown = node('span', countdownUtc7());
    countdown.className = 'shop-countdown-pill';
    countdown.setAttribute('role','timer');
    countdown.setAttribute('aria-live','off');
    countdown.title = language === 'en' ? 'Daily reset at 00:00 (UTC+7)' : 'Đổi mẫu vào 00:00 (UTC+7)';
    const infoText = node('p', format('Đổi mẫu vào 00:00 (UTC+7). Đã làm mới {count}/4.', {count:state.rerolls}));
    infoText.className = 'shop-deals-note';
    dealsLeft.append(dealsTitle, countdown, infoText);
    dealsBar.append(dealsLeft);

    const cost = state.catalog.reroll?.[state.rerolls];
    const rerollAvailable = state.offers.some(offer=>offer.skin && !offer.purchased);
    if (cost !== undefined && rerollAvailable) {
      const rerollWrap = node('div');
      rerollWrap.className = 'shop-reroll-wrap';
      const countBadge = node('span', `${state.rerolls}/4`);
      countBadge.className = 'shop-reroll-count';
      rerollWrap.append(
        countBadge,
        purchase(t('Làm mới cửa hàng'),cost,'CB',{action:'reroll'},
          format('Làm mới · {price}',{price:money(cost,'CB')}),'shop-btn-reroll')
      );
      dealsBar.append(rerollWrap);
    }
    content.append(dealsBar);

    clearCountdown();
    if (dialog.open) {
      countdownTimer = window.setInterval(() => {
        if (!dialog.open || !countdown.isConnected) { clearCountdown(); return; }
        const next = countdownUtc7();
        if (countdown.textContent !== next) countdown.textContent = next;
      }, 1000);
    }

    const grid = node('div');
    grid.className = 'shop-grid shop-grid--deals';
    const owned = new Set(state.inventory.filter(item=>item.kind==='skin').map(item=>item.id));
    for (const offer of state.offers) {
      const skin = offer.skin;
      if (!skin) {
        const card = node('article');
        card.className = 'shop-card shop-card--empty';
        card.dataset.tier = offer.tier;
        const badge = node('p', t(tiers[offer.tier]));
        badge.className = 'shop-card-tier';
        const done = node('p', t('Đã sở hữu toàn bộ bậc này'));
        done.className = 'shop-owned-badge';
        card.append(badge, node('h3',t(tiers[offer.tier])), done);
        grid.append(card);
        continue;
      }
      grid.append(skinCard(skin, actions => {
        if (offer.purchased || owned.has(skin.id)) {
          const badge = node('p',t(offer.purchased ? 'Đã mua' : 'Đã sở hữu'));
          badge.className = 'shop-owned-badge';
          actions.append(badge);
        } else {
          actions.append(purchase(t(skin.name),offer.price,offer.currency,{action:'buy_skin',offerId:offer.id}));
        }
      }));
    }
    content.append(grid);
  };
  const pityBar = (label:string, count:number, total:number, variant:'purple'|'gold') => {
    const box = node('div');
    box.className = `shop-pity-box shop-pity-box--${variant}`;
    const text = node('p', label);
    text.className = 'shop-pity-label';
    const track = node('div');
    track.className = 'shop-pity-track';
    const fill = node('span');
    fill.className = 'shop-pity-fill';
    fill.style.width = `${Math.min(100, Math.max(0, (count / Math.max(1, total)) * 100))}%`;
    track.append(fill);
    box.append(text, track);
    return box;
  };
  const showCrates = (state:Snapshot) => {
    const grid = node('div');
    grid.className = 'shop-grid shop-grid--crates';
    const crateTier:Record<Crate,Tier> = {core:'blue', maglev:'purple', quantum:'gold'};
    for (const id of ['core','maglev','quantum'] as const) {
      const rule = state.catalog.crates?.[id];
      const crate={...rule,id,name:crateNames[id]};
      const card = node('article');
      card.className = 'shop-card shop-crate-card';
      card.dataset.crate = crate.id;
      card.dataset.tier = crateTier[crate.id];
      const stats = state.crates?.[crate.id];
      if (!rule || !stats) {
        card.append(node('h3',t(crate.name)),crateSvg(id),node('p',t('Hòm chưa có đủ skin để mở.')));
        grid.append(card);
        continue;
      }
      const oddsEl = node('p', odds(crate.bands));
      oddsEl.className = 'shop-crate-odds';
      const iconWrap = node('div');
      iconWrap.className = 'shop-crate-art';
      iconWrap.append(crateSvg(crate.id));
      const pityGroup = node('div');
      pityGroup.className = 'shop-pity-group';
      pityGroup.append(pityBar(
        format('Bảo hiểm tím trở lên · {count}/{total}',{count:stats.purpleMisses,total:crate.purple}),
        stats.purpleMisses, crate.purple, 'purple'
      ));
      if (crate.gold) {
        pityGroup.append(pityBar(
          format('Bảo hiểm vàng · {count}/{total}',{count:stats.goldMisses,total:crate.gold}),
          stats.goldMisses, crate.gold, 'gold'
        ));
      }
      card.append(node('h3',t(crate.name)), iconWrap, oddsEl, pityGroup);
      if (stats.enabled) {
        const actions = node('div');
        actions.className = 'shop-crate-actions';
        for (const [quantity,price] of [[1,crate.single],[crate.quantity,crate.batch]] as const) {
          actions.append(purchase(t(crate.name),price,crate.currency,{action:'open_crate',crate:crate.id,quantity},
            format('Mở ×{count} · {price}',{count:quantity,price:money(price,crate.currency)})));
        }
        card.append(actions);
      } else {
        const disabledNote = node('p',t('Hòm chưa có đủ skin để mở.'));
        disabledNote.className = 'shop-crate-disabled';
        card.append(disabledNote);
      }
      grid.append(card);
    }
    content.append(grid);
  };
  const showUtilities = (state:Snapshot) => {
    const grid = node('div');
    grid.className = 'shop-grid shop-grid--utilities';
    for (const [id, rule] of Object.entries(state.catalog.utilities ?? {})) {
      const utility={name:utilities[id] ?? id,prices:rule,duration:rule.days};
      const card = node('article');
      card.className = 'shop-card shop-utility-card';
      card.dataset.tier = id.includes('gold') || id.includes('30d') ? 'gold' : id.includes('purple') ? 'purple' : 'blue';
      const iconWrap = node('div');
      iconWrap.className = 'shop-utility-art';
      iconWrap.append(utilitySvg(id));
      card.append(iconWrap, node('h3',t(utility.name)));
      const owned = state.inventory.find(item=>item.kind==='utility' && item.id===id);
      if (owned?.expiresAt) {
        const exp = node('p',format('Hết hạn {date}',{date:dateTime(owned.expiresAt)}));
        exp.className = 'shop-utility-expiry';
        card.append(exp);
      }
      const actions = node('div');
      actions.className = 'shop-card-actions';
      if (owned && !utility.duration) {
        const badge = node('p',t('Đã sở hữu'));
        badge.className = 'shop-owned-badge';
        actions.append(badge);
      } else {
        for (const currency of ['CB','ZN'] as const) {
          const price = utility.prices[currency];
          if (price !== undefined) actions.append(purchase(t(utility.name),price,currency,{action:'buy_utility',id,currency}));
        }
      }
      card.append(actions);
      grid.append(card);
    }
    content.append(grid);
  };
  const showSeason = (state:Snapshot) => {
    const season = state.season;
    if (!season || !state.catalog.wheel) {
      content.append(node('p',t('Vòng quay mùa giải chưa mở.')));
      return;
    }
    const completed = season.milestones.includes(30);
    const panel=node('section');panel.className='shop-season-panel';
    if(season.id==='season_01')panel.append(prometheusSeasonBanner(language));
    const journey=node('div');journey.className='shop-season-progress';panel.append(journey);
    const spinActions=node('div');spinActions.className='shop-season-spin-actions';
    spinActions.setAttribute('aria-label',t('Vòng quay mùa giải'));panel.append(spinActions);
    const body=node('div');body.className='shop-season-panel__body';panel.append(body);content.append(panel);
    const progress = node('progress');
    progress.max = 30;
    progress.value = completed ? 30 : season.spins;
    progress.setAttribute('aria-label',t('Tiến độ vòng quay'));
    const milestones = node('ul');
    milestones.className='shop-season-milestones';
    for (const [n, prize] of [[5,'300 CB'],[10,'Skin tím'],[15,'Âm thanh mùa và 500 CB'],[20,'Skin vàng'],[30,'Skin đỏ mùa giải']] as const) {
      const claim = season.milestones.includes(n) ? ` · ${t('Đã nhận')}` : '';
      const milestone=node('li');milestone.style.left=`${n/30*100}%`;milestone.dataset.claimed=String(season.milestones.includes(n));
      milestone.setAttribute('aria-label',`${n} · ${t(prize)}${claim}`);
      const number=node('strong',String(n));number.className='shop-season-milestone-number';
      const label=node('span',t(prize)+(claim?' ✓':''));label.className='shop-season-milestone-label';milestone.append(number,label);milestones.append(milestone);
    }
    const counter=node('p',format('{count} lượt đã quay',{count:season.spins}));counter.className='shop-season-spin-count';
    const track=node('div');track.className='shop-season-progress-track';track.append(progress,milestones);journey.append(counter,track);
    body.append(node('h3',t(season.name)));
    if(season.endsAt!==null)body.append(node('p',format('Kết thúc {date}',{date:dateTime(season.endsAt)})));
    body.append(node('p',odds(state.catalog.wheel.bands)));
    if (completed) spinActions.append(node('p',t('Bạn đã hoàn thành vòng quay mùa giải.')));
    else for (const selection of state.catalog.wheel.batches.filter(quantity=>quantity===1||quantity===5)) {
      const quantity=Math.min(selection,30-season.spins), cost=quantity*state.catalog.wheel.single;
      if (selection!==1 && quantity<=1) continue;
      spinActions.append(purchase(t('Vòng quay mùa giải'),cost,'ZN',{action:'spin',season:season.id,quantity:selection},
        selection===1 ? t('Quay · 1 ZN') : format('Quay ×{count} · tối đa {price}',{count:quantity,price:money(cost,'ZN')}),
        selection===1 ? 'shop-btn-spin-one' : 'shop-btn-spin-five'));
    }
  };
  const showInventory = (items:Item[]) => {
    const toolbar = node('div');
    toolbar.className = 'shop-inventory-bar';
    const sizes=node('div');sizes.className='shop-size-switch';sizes.setAttribute('aria-label',t('Kích thước skin'));
    for(const size of [2,3] as const){
      const trigger=button(`Skin ${size}×${size}`,()=>{inventorySize=size;closeConfirm();render();},false,'shop-btn shop-btn-size');
      trigger.setAttribute('aria-pressed',String(inventorySize===size));sizes.append(trigger);
    }
    toolbar.append(sizes);
    const equipped = inventorySize===3&&items.some(item=>item.kind === 'skin' && item.equipped);
    if (equipped||champions.isEquipped(inventorySize)) {
      toolbar.append(button(t('Dùng màu Rubik mặc định'),() => {
        if(inventorySize===3)changeSkin(null);
        else if(!canPreview())status.textContent=t('Chờ lượt giải kết thúc để đổi skin.');
        else void champions.clear(inventorySize);
      },busy || champions.busy || Boolean(pending),'shop-btn shop-btn-default'));
    }
    content.append(toolbar);
    if(champions.error)content.append(node('p',champions.error));
    const grid = node('div');
    grid.className = 'shop-grid shop-grid--inventory';
    const championCard=champions.card(inventorySize,()=>void showPreview({id:'champion',name:`Champion ${inventorySize}×${inventorySize}`,tier:'gold',appearance:{}},inventorySize),busy||Boolean(pending));
    if(championCard)grid.append(championCard);
    for (const item of items) {
      if(inventorySize===2)continue;
      if (item.skin) {
        if(item.id==='s1_red_crimson_core'){
          const personal={...item.skin,name:item.customName??(language==='en'?'Divine Flame Prometheus':'Lửa thiêng Prometheus')};
          const card=skinCard(personal,(actions,cardEl)=>{
            const titleEl=cardEl.querySelector('h3');
            const overlay=node('div');overlay.className='shop-rename-overlay';overlay.hidden=pending?.action!=='name_prometheus';
            const closeOverlay=()=>{overlay.hidden=true;closeConfirm();};
            const form=prometheusNameForm(item,closeOverlay);
            overlay.append(form);
            if(titleEl){
              const titleRow=node('div');titleRow.className='shop-card-title-row';
              const editBtn=node('button');editBtn.type='button';editBtn.className='shop-rename-trigger';
              const editLabel=t(item.nameRequired?'Đặt tên':'Đổi tên');
              editBtn.setAttribute('aria-label',editLabel);editBtn.title=editLabel;
              editBtn.disabled=busy||Boolean(pending);
              editBtn.append(editPencilIcon());
              editBtn.onclick=()=>{overlay.hidden=false;const inputEl=form.querySelector('input');inputEl?.focus();inputEl?.select();};
              titleEl.replaceWith(titleRow);titleRow.append(titleEl,editBtn);
            }
            const image=node('img');image.src='/assets/skins/s1_red_prometheus_flame/preview-current.png';image.alt='Lửa thiêng Prometheus';image.width=image.height=240;image.className='prometheus-inventory-image';
            cardEl.querySelector('.shop-cube-visual')?.remove();
            cardEl.insertBefore(image, actions);
            if(item.nameRequired){const p=node('p',t('Đang chờ đặt tên để nhận skin.'));p.className='shop-pending-badge';actions.append(p);}
            else if(item.equipped&&!champions.isEquipped(3)){const p=node('p',t('Đang trang bị'));p.className='shop-owned-badge';actions.append(p);}
            else actions.append(equipSkinButton(item.id));
            cardEl.append(overlay);
          },true);grid.append(card);continue;
        }
        grid.append(skinCard(item.skin,actions=>{
          if (item.equipped&&!champions.isEquipped(3)) {
            const p = node('p',t('Đang trang bị'));
            p.className = 'shop-owned-badge';
            actions.append(p);
          } else actions.append(equipSkinButton(item.id));
        }));
      } else {
        const card = node('article');
        card.className = 'shop-card shop-utility-card';
        card.dataset.tier = item.id.includes('gold') ? 'gold' : item.id.includes('purple') ? 'purple' : 'blue';
        const utility = utilities[item.id];
        const iconWrap = node('div');
        iconWrap.className = 'shop-utility-art';
        iconWrap.append(utilitySvg(item.id));
        card.append(iconWrap, node('h3',utility ? t(utility) : t('Âm thanh mùa giải')));
        if (item.expiresAt) {
          const exp = node('p',format('Hết hạn {date}',{date:dateTime(item.expiresAt)}));
          exp.className = 'shop-utility-expiry';
          card.append(exp);
        }
        const slot = effectSlot(item.id);
        if (slot) {
          const actions = node('div');
          actions.className = 'shop-card-actions';
          actions.append(button(t(item.equipped ? 'Gỡ trang bị' : 'Trang bị'), () =>
            void load({action:'equip_utility',id:item.equipped ? null : item.id,slot,requestId:newId()}),
            busy || Boolean(pending),
            item.equipped ? 'shop-btn shop-btn-ghost' : 'shop-btn shop-btn-equip'));
          card.append(actions);
        }
        grid.append(card);
      }
    }
    if (!grid.children.length) content.append(node('p',t('Kho của bạn chưa có vật phẩm.')));
    else content.append(grid);
  };
  const showPrizes = (prizes:Prize[]) => {
    if (!prizes.length) return;
    const list = node('ul');
    list.className = 'shop-prizes';
    for (const prize of prizes) {
      const parts:string[] = [];
      if (prize.milestone) parts.push(format('Mốc {count}',{count:prize.milestone}));
      if (prize.skin) parts.push(t(prize.skin.name));
      if (prize.currency && prize.amount !== undefined) parts.push(money(prize.amount,prize.currency));
      if (prize.utility) parts.push(t('Âm thanh mùa giải'));
      if (prize.refund) parts.push(format('Trùng · hoàn {price}',{price:money(prize.refund.amount,prize.refund.currency)}));
      list.append(node('li',parts.join(' · ')));
    }
    content.append(node('h3',t('Kết quả')),list);
  };
  function tabBadge(tab:Tab, state?:Snapshot):'green'|'red'|'' {
    if (!state) return '';
    if (tab === 'skins') {
      const owned = new Set(state.inventory.filter(item=>item.kind==='skin').map(item=>item.id));
      return state.offers.some(offer=>offer.skin && !offer.purchased && !owned.has(offer.skin.id) && canSpend(offer.price, offer.currency)) ? 'green' : '';
    }
    if (tab === 'crates') {
      return (['core','maglev','quantum'] as const).some(id=>{
        const rule = state.catalog.crates?.[id];
        return rule && state.crates?.[id]?.enabled && canSpend(rule.single, rule.currency);
      }) ? 'green' : '';
    }
    if (tab === 'utilities') {
      return Object.entries(state.catalog.utilities ?? {}).some(([id, rule])=>{
        const owned = state.inventory.find(item=>item.kind==='utility' && item.id===id);
        if (owned && !rule.days) return false;
        return (rule.CB !== undefined && state.cb >= rule.CB) || (rule.ZN !== undefined && state.zn >= rule.ZN);
      }) ? 'green' : '';
    }
    if (tab === 'season') {
      return state.season && state.zn > 0 && !state.season.milestones.includes(30) ? 'red' : '';
    }
    if (tab === 'inventory') {
      return state.inventory.some(item=>item.id==='s1_red_crimson_core' && item.nameRequired) ? 'red' : '';
    }
    return '';
  }
  function renderWallet(state?:Snapshot) {
    if (!state) {
      wallet.replaceChildren();
      return;
    }
    const cbBadge = node('span');
    cbBadge.className = 'shop-currency-badge shop-currency-badge--cb';
    cbBadge.append(cbCoinSvg(20), node('strong', integer.format(state.cb)), node('span', 'CB'));
    const znBadge = node('span');
    znBadge.className = 'shop-currency-badge shop-currency-badge--zn';
    znBadge.append(znGemSvg(20), node('strong', integer.format(state.zn)), node('span', 'ZN'));
    wallet.replaceChildren(cbBadge, znBadge);
  }
  function render() {
    clearCountdown();
    renderWallet(snapshot);
    shopOpen.classList.toggle('shop-season-ready',Boolean(snapshot?.season && snapshot.zn > 0 && !snapshot.season.milestones.includes(30)));
    if (!dialog.open) return;
    tabBar.replaceChildren();
    for (const tab of Object.keys(tabs) as Tab[]) {
      const trigger = button(t(tabs[tab]),()=>switchTab(tab),busy&&Boolean(pending),'shop-nav-tab');
      trigger.dataset.tab = tab;
      const badge = tabBadge(tab, snapshot);
      if (badge) trigger.dataset.badge = badge;
      trigger.setAttribute('aria-pressed',String(active===tab));
      tabBar.append(trigger);
    }
    status.textContent = busy ? t(pending?.action==='equip_skin'?'Đang lưu trang bị…':'Đang kết nối cửa hàng…') : error;
    content.replaceChildren();
    if (pending && !busy) content.append(button(t('Thử lại giao dịch'),()=>void load(pending),false,'shop-btn shop-btn-cb'));
    if (!account) {
      const login=node('a',t('Đăng nhập để giữ vĩnh viễn skin Phú Sĩ Anh Đào & tích lũy CB/ZN'));
      login.className='shop-login-cta';
      login.href=accessUrl('login');
      content.append(login);
      if (active==='inventory') showInventory([{
        id:starterSakuraId,kind:'skin',equipped:guestSkinEquipped,expiresAt:null,skin:STARTER_SAKURA_SKIN
      }]);
      return;
    }
    if (!snapshot) {
      if (!busy) content.append(button(t('Tải lại cửa hàng'),()=>void load(),false,'shop-btn shop-btn-preview'));
      return;
    }
    showPrizes(snapshot.result);
    if(prometheusReceipt){
      const received=node('article');received.className='shop-card prometheus-claim';received.dataset.tier='red';
      const image=node('img');image.src='/assets/skins/s1_red_prometheus_flame/preview-current.png';image.alt='Lửa thiêng Prometheus';image.width=image.height=240;image.className='prometheus-inventory-image';
      received.append(image,node('h3',prometheusReceipt),node('p',t('Đã hoàn tất nhận Lửa thiêng Prometheus.')));content.append(received);
    }
    const unclaimed=snapshot.inventory.find(item=>item.id==='s1_red_crimson_core'&&item.nameRequired);
    if(unclaimed&&active!=='inventory'){
      const claim=node('article');claim.className='shop-card prometheus-claim';claim.dataset.tier='red';
      const image=node('img');image.src='/assets/skins/s1_red_prometheus_flame/preview-current.png';image.alt='Lửa thiêng Prometheus';image.width=image.height=240;image.className='prometheus-inventory-image';claim.append(image);
      claim.append(node('h3',t('Lửa thiêng Prometheus')),node('p',t('Bạn đã nhận quyền sở hữu. Đặt tên để hoàn tất nhận skin.')),prometheusNameForm(unclaimed));content.append(claim);
    }
    if(active==='inventory') showInventory(snapshot.inventory);
    else ({skins:showSkins,crates:showCrates,utilities:showUtilities,season:showSeason})[active](snapshot);
  }
  function equipFrom(state:Snapshot) {
    const personal=state.inventory.find(item=>item.id==='s1_red_crimson_core'&&item.equipped&&!item.nameRequired);
    let nameplate=document.querySelector<HTMLElement>('#prometheus-personal-name');
    if(!nameplate){nameplate=node('div');nameplate.id='prometheus-personal-name';nameplate.className='prometheus-personal-name';document.querySelector('#viewport,#stage')?.append(nameplate);}
    nameplate.textContent=personal?.customName??'';nameplate.hidden=!personal?.customName;
    const skin = state.inventory.find(item=>item.kind==='skin' && item.equipped)?.skin;
    const viewport=document.querySelector<HTMLElement>('#viewport');
    if(viewport){viewport.dataset.prometheusEquipped=String(skin?.id==='s1_red_crimson_core');viewport.classList.toggle('prometheus-gameplay',skin?.id==='s1_red_crimson_core'&&!champions.isEquipped(3)&&document.querySelector<HTMLSelectElement>('#cube-size')?.value==='3');}
    const effects = state.inventory.filter(item=>item.kind==='utility' && item.equipped);
    const sound = effects.find(item=>effectSlot(item.id)==='sound')?.id;
    const trail = effects.find(item=>effectSlot(item.id)==='trail')?.id;
    const key = [skin?.id,sound,trail].join('|');
    if (equippedKey === key) return;
    equippedKey = key;
    if (!skin && !sound && !trail) {equip();return;}
    equip({...skin?.appearance,interaction_fx:{
      sound_pack_id:sound ? soundId(sound) : skin?.appearance.interaction_fx?.sound_pack_id ?? null,
      trail_effect_id:trail ? trailId(trail) : skin?.appearance.interaction_fx?.trail_effect_id ?? null
    }});
  }
  async function load(action?:Action & {requestId:string}) {
    if (!account || busy || abort.signal.aborted) return;
    busy = true;
    error = '';
    if (action) pending = action;
    render();
    try {
      const response = await fetch('/api/shop',{
        method:action?'POST':'GET',
        headers:{Authorization:'Bearer '+await account.token(),...(action?{'Content-Type':'application/json'}:{})},
        ...(action?{body:JSON.stringify(action)}:{}),
        signal:AbortSignal.any([abort.signal,AbortSignal.timeout(12000)])
      });
      if (!response.ok) {
        const body = await response.json().catch(()=>({}));
        throw new ShopRequestError(body.error ?? 'Chưa kết nối được cửa hàng.',response.status >= 500 || response.status === 429);
      }
      const state:Snapshot = await response.json();
      if (!state || !state.catalog || !Array.isArray(state.offers) ||
        !Array.isArray(state.inventory) || !Array.isArray(state.result)) {
        throw new Error('Invalid shop snapshot');
      }
      if (abort.signal.aborted) return;
      if(action?.action==='equip_skin'&&champions.isEquipped(3))await champions.clear(3);
      const firstPrometheusName=action?.action==='name_prometheus'&&snapshot?.inventory.some(item=>item.id==='s1_red_crimson_core'&&item.nameRequired);
      snapshot = state;
      if(action?.action==='name_prometheus'&&(firstPrometheusName||prometheusReceipt))prometheusReceipt=state.inventory.find(item=>item.id==='s1_red_crimson_core')?.customName??undefined;
      if(!action)await champions.refresh();
      if (action) {
        pending = undefined;
        window.dispatchEvent(new Event('rubik-shop-updated'));
      }
      equipFrom(state);
      if (action && !action.action.startsWith('equip') && !state.result.length) error = t('Giao dịch thành công.');
    } catch (failure) {
      if (failure instanceof ShopRequestError && !failure.retry && action) pending = undefined;
      if (!abort.signal.aborted) error = failure instanceof ShopRequestError ? t(failure.message) : t('Chưa kết nối được cửa hàng.');
    } finally {
      busy = false;
      if (!abort.signal.aborted) render();
    }
  }
  function changeSkin(id:string|null) {
    if(!canPreview()){status.textContent=t('Chờ lượt giải kết thúc để đổi skin.');return;}
    if(account){void load({action:'equip_skin',id,requestId:newId()});return;}
    guestSkinEquipped = id === starterSakuraId;
    try {
      if(guestSkinEquipped) sessionStorage.setItem(guestSkinKey,'1');
      else sessionStorage.removeItem(guestSkinKey);
    } catch {/* Keep the selection in this document. */}
    equip(guestSkinEquipped ? STARTER_SAKURA_SKIN.appearance : undefined);
    render();
  }
  function equipSkinButton(id:string) {
    const saving=busy&&pending?.action==='equip_skin'&&pending.id===id;
    return button(t(saving?'Đang lưu trang bị…':'Trang bị'),()=>changeSkin(id),
      busy||champions.busy||Boolean(pending),'shop-btn shop-btn-equip');
  }
  const open = (tab:Tab) => {
    if (document.querySelector('dialog[open]')) return;
    dialog.showModal();
    switchTab(tab);
    if (!pending) void load();
  };
  shopOpen.onclick = () => open('skins');
  if(new URLSearchParams(location.search).get('panel')==='shop')open('skins');
  shopClose.onclick = () => dialog.close();
  previewClose.onclick = closePreview;
  dialog.onclose = () => {clearCountdown();closePreview();closeConfirm();};
  const profileUpdated = () => {if (!pending) void load();};
  window.addEventListener('rubik-profile-updated',profileUpdated);
  render();
  void load();
  const requestedSize=new URLSearchParams(location.search).get('inventory');
  if(requestedSize==='2'||requestedSize==='3'){inventorySize=Number(requestedSize) as ChampionSize;open('inventory');}
  return {dispose:()=>{
    clearCountdown();
    abort.abort();
    champions.dispose();
    window.removeEventListener('rubik-profile-updated',profileUpdated);
    closePreview();
    closeConfirm();
    if (dialog.open) dialog.close();
    for (const element of [shopOpen,shopClose,previewClose]) element.onclick = null;
    dialog.onclose = null;
  }};
}
