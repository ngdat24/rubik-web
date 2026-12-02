import type {CloudAccount} from './account.js';
import {championAwards,ChampionRequestError} from './champion-account.js';
import type {ChampionAward} from './champion-account.js';
import type {ChampionSize} from './champion-design.js';
import {newId} from './id.js';
import {t} from './i18n.js';
import {championPreferenceKey} from './champion-equipped.js';
import {editPencilIcon,isometricCubeSvg} from './shop-icons.js';

export function championInventory(account:CloudAccount|undefined,changed:()=>void,
  equip:(size:ChampionSize,award?:ChampionAward)=>Promise<void>,canChange:()=>boolean,transactionDone:()=>void) {
  let awards:ChampionAward[]=[],disposed=false,busy=false,error='';
  const selected=new Set<ChampionSize>();
  const pending=new Map<ChampionSize,{action:'rename';size:ChampionSize;name:string;requestId:string}>();
  const key=(size:ChampionSize)=>championPreferenceKey(account?.id,size);
  for(const size of [2,3] as const)try{if(localStorage.getItem(key(size))==='1')selected.add(size);}catch{/* Optional preference. */}
  const apply=async(size:ChampionSize,enabled:boolean)=>{
    const award=awards.find(row=>row.size===size);
    await equip(size,enabled?award:undefined);
    if(enabled)selected.add(size);else selected.delete(size);
    try{localStorage.setItem(key(size),enabled?'1':'0');}catch{/* Session preference remains active. */}
    changed();
  };
  return {
    isEquipped:(size:ChampionSize)=>selected.has(size),
    clear:(size:ChampionSize)=>apply(size,false),
    async refresh(){
      if(!account||disposed)return;
      try{
        const result=await championAwards(account);
        if(disposed)return;
        awards=result;error='';
        for(const size of [2,3] as const){
          if(selected.has(size))await apply(size,Boolean(awards.find(row=>row.size===size)?.variant));
        }
      }catch(failure){error=failure instanceof Error?t(failure.message):t('Không tải được quyền nhận Champion.');}
      if(!disposed)changed();
    },
    card(size:ChampionSize,preview:()=>void,shopBusy:boolean):HTMLElement|undefined {
      const award=awards.find(row=>row.size===size);
      if(!award)return;
      const card=document.createElement('article');card.className='shop-card champion-card';card.dataset.tier='gold';card.dataset.champion=String(size);
      const rarity=document.createElement('p');rarity.className='shop-card-tier';rarity.textContent=t('Huyền thoại');
      const titleRow=document.createElement('div');titleRow.className='shop-card-title-row';
      const heading=document.createElement('h3');heading.className='champion-skin-name';heading.textContent=award.name||`Champion ${size}×${size}`;
      const controlsDisabled = busy || shopBusy;
      const editButton=document.createElement('button');
      editButton.type='button';
      editButton.className='shop-rename-trigger';
      const editLabel=t(award.variant?'Đổi tên':'Đặt tên');
      editButton.setAttribute('aria-label',editLabel);
      editButton.title=editLabel;
      editButton.disabled=controlsDisabled;
      editButton.append(editPencilIcon());
      titleRow.append(heading,editButton);
      const colors=isometricCubeSvg(['#ffffff','#ff1744','#00db70','#ffd700','#ff7900','#0096ff'],size);
      const thumbnail=document.createElement('img');
      thumbnail.alt='';
      thumbnail.decoding='async';
      thumbnail.hidden=true;
      thumbnail.onload=()=>{thumbnail.hidden=false;colors.hidden=true;};
      thumbnail.onerror=()=>{thumbnail.remove();};
      thumbnail.src=`/assets/skins/champion_${size}/preview.png`;
      const action=(label:string,click:()=>void,className?:string)=>{const button=document.createElement('button');button.type='button';button.textContent=t(label);button.disabled=controlsDisabled;button.onclick=click;if(className)button.className=className;return button;};
      const equipButton=action(selected.has(size)?'Đang trang bị':'Trang bị',()=>{
        if(!canChange()){error=t('Chờ lượt giải kết thúc để đổi skin.');changed();return;}
        busy=true;changed();void (async()=>{
          if(!award.variant&&account){
            awards=await championAwards(account,{size,variant:'borderless',name:`Champion ${size}×${size}`});
          }
          if(!disposed)await apply(size,true);
        })().catch(failure=>{error=failure instanceof Error?t(failure.message):String(failure);}).finally(()=>{busy=false;if(!disposed)changed();});
      },selected.has(size)?'shop-btn shop-btn-equipped':'shop-btn shop-btn-equip');
      equipButton.disabled=controlsDisabled||selected.has(size);
      const overlay=document.createElement('div');overlay.className='shop-rename-overlay';overlay.hidden=!pending.has(size);
      const form=document.createElement('form');form.className='champion-name-form';
      const label=document.createElement('label');label.textContent=t('Tên skin');
      const input=document.createElement('input');input.type='text';input.maxLength=32;input.required=Boolean(award.variant);input.value=pending.get(size)?.name??award.name??'';input.placeholder=`Champion ${size}×${size}`;input.disabled=busy||pending.has(size);label.append(input);
      const save=document.createElement('button');save.type='submit';save.className='shop-btn shop-btn-cb';save.textContent=t(pending.has(size)?'Thử lại giao dịch':award.variant?'Đổi tên · 500 CB':'Đặt tên & nhận');save.disabled=controlsDisabled;
      const closeOverlay=()=>{overlay.hidden=true;confirmation.hidden=true;input.value=pending.get(size)?.name??award.name??'';};
      const cancel=action('Hủy',closeOverlay,'shop-btn shop-btn-ghost');
      const formActions=document.createElement('div');formActions.className='shop-rename-actions';formActions.append(save,cancel);
      const note=document.createElement('p');note.textContent=t(award.variant?'Đổi tên tốn 500 CB/lần.':'Tên trống dùng tên mặc định. Sau khi nhận, đổi tên tốn 500 CB.');
      const confirmation=document.createElement('div');confirmation.className='shop-confirmation';confirmation.hidden=true;
      editButton.onclick=()=>{overlay.hidden=false;confirmation.hidden=true;input.focus();input.select();};
      const submit=async()=>{
        if(!account||busy||shopBusy)return;
        if(!canChange()){error=t('Chờ lượt giải kết thúc để đổi skin.');changed();return;}
        const choice=award.variant?(pending.get(size)??{action:'rename' as const,size,name:input.value.trim(),requestId:newId()}):{size,variant:'borderless' as const,name:input.value.trim()||`Champion ${size}×${size}`};
        if('requestId' in choice)pending.set(size,choice);
        busy=true;error='';changed();
        try{
          const result=await championAwards(account,choice);
          if(disposed)return;
          awards=result;pending.delete(size);
          if(selected.has(size))await apply(size,true);
          window.dispatchEvent(new Event('rubik-shop-updated'));transactionDone();
        }catch(failure){
          if(failure instanceof ChampionRequestError&&!failure.retry)pending.delete(size);
          error=failure instanceof Error?t(failure.message):t('Không lưu được lựa chọn. Hãy thử lại.');
        }finally{busy=false;if(!disposed)changed();}
      };
      form.onsubmit=event=>{
        event.preventDefault();
        if (busy || shopBusy) return;
        if(pending.has(size)){void submit();return;}
        if(award.variant&&!input.value.trim())return;
        confirmation.hidden=false;
        const copy=document.createElement('p');copy.textContent=award.variant?t('Xác nhận đổi tên Champion với giá 500 CB?'):t('Xác nhận tên Champion này?');
        const confirmActions=document.createElement('div');confirmActions.className='shop-confirm-actions';
        confirmActions.append(action('Xác nhận',()=>void submit(),'shop-btn shop-btn-equip'),action('Hủy',()=>{confirmation.hidden=true;},'shop-btn shop-btn-ghost'));
        confirmation.replaceChildren(copy,confirmActions);
      };
      form.append(label,formActions,note,confirmation);
      overlay.append(form);
      const actions=document.createElement('div');actions.className='shop-card-actions';
      actions.append(action('Thử trên khối 3D',preview,'shop-btn shop-btn-preview'),equipButton);
      card.append(rarity,titleRow,thumbnail,colors,actions,overlay);
      return card;
    },
    get error(){return error;},
    get busy(){return busy;},
    dispose(){disposed=true;}
  };
}
