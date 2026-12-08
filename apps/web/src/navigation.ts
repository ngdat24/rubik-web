import './navigation.css';
import {getTheme,initTheme,toggleTheme} from './theme.js';
export function mountNavigation(en:boolean){
 initTheme();
 const header=document.querySelector('header');if(!header)return;
 const home=location.pathname==='/'||location.pathname.endsWith('/index.html');
 const board=location.pathname.endsWith('/leaderboard.html');
 const race=location.pathname.endsWith('/race.html'),solo=location.pathname.endsWith('/time-limit.html');
 const account=header.querySelector('#account-open'),shop=header.querySelector('#shop-open');
 header.classList.add('site-navigation');header.replaceChildren();
 header.innerHTML=`<a class="brand" href="/" aria-label="Rubik Lab"><span class="brand-cube" aria-hidden="true">▦<svg class="brand-santa-hat" viewBox="0 0 36 26" aria-hidden="true"><path d="M5 19 C7 7 18 2 29 9 C25 11 23 14 23.5 19 Z" fill="#e11d48" stroke="#9f1239" stroke-width="1.2" stroke-linejoin="round"/><path d="M3.5 18.5 Q14 15.5 24.8 18.5 Q25.6 21 24 22 Q14 19.6 4.2 22 Q2.6 21 3.5 18.5 Z" fill="#ffffff" stroke="#e2e8f0" stroke-width="0.6"/><circle cx="30.5" cy="10.5" r="3.4" fill="#ffffff" stroke="#e2e8f0" stroke-width="0.6"/></svg></span>rubik<span class="brand-light">lab</span>.</a><nav class="site-links" aria-label="${en?'Navigation':'Điều hướng'}"><a class="nav-item" data-nav="home" href="/">${en?'Main':'Trang chủ'}</a><details class="nav-modes"><summary class="nav-item">Mode</summary><div class="mode-options"><a class="nav-item" href="/time-limit.html" ${solo?'aria-current="page"':''}>Time Limit</a><a class="nav-item" href="/race.html" ${race?'aria-current="page"':''}>${en?'1v1':'Đấu 1v1'}</a></div></details><a class="nav-item" data-nav="board" href="/leaderboard.html">${en?'Global leaderboard':'BXH Toàn Cầu'}</a><div class="fashion-nav"></div><span class="profile-nav"></span></nav><output id="economy-wallet" class="nav-wallet" aria-live="polite" hidden></output><div class="nav-christmas-lights" aria-hidden="true"></div>`;
 const fashion=header.querySelector('.fashion-nav')!,profile=header.querySelector('.profile-nav')!;
 const shopLink=shop??Object.assign(document.createElement('a'),{href:'/?panel=shop'});
 const profileLink=account??Object.assign(document.createElement('a'),{href:'/?panel=profile'});
 shopLink.textContent=en?'Fashion':'Thời trang';profileLink.textContent=en?'Profile':'Hồ sơ';
 shopLink.classList.add('nav-item');profileLink.classList.add('nav-item');fashion.append(shopLink);profile.append(profileLink);
 const themeBtn=document.createElement('button');themeBtn.type='button';themeBtn.id='nav-theme-toggle';themeBtn.className='nav-theme-toggle';themeBtn.textContent='❄';
 const syncThemeBtn=()=>{
  const active=getTheme()==='christmas';
  themeBtn.setAttribute('aria-pressed',String(active));
  const label=en?(active?'Switch to default theme':'Switch to Christmas theme'):(active?'Chuyển về giao diện mặc định':'Bật giao diện Giáng sinh');
  themeBtn.setAttribute('aria-label',label);themeBtn.title=label;
 };
 syncThemeBtn();
 themeBtn.addEventListener('click',()=>{toggleTheme();syncThemeBtn();});
 window.addEventListener('rubik-theme-change',syncThemeBtn);
 header.append(themeBtn);
 const help=document.createElement('a');help.className='nav-help';help.href='/?tour=1';help.textContent='?';
 help.setAttribute('aria-label',en?'Quick tour':'Hướng dẫn nhanh');help.title=en?'Quick tour':'Hướng dẫn nhanh';
 // Trang chủ mở tour tại chỗ; trang khác (hoặc tour chưa sẵn sàng) quay về /?tour=1.
 help.addEventListener('click',event=>{if(!home)return;event.preventDefault();if(window.dispatchEvent(new CustomEvent('rubik-open-tour',{cancelable:true})))location.assign(help.href);});
 const lights=header.querySelector<HTMLElement>('.nav-christmas-lights');
 if(lights){
  const bulbs=['red','green','white','red','green','white','red','green','white','red','green','white','red','green','white','red','green','white'];
  lights.innerHTML=bulbs.map((c,i)=>`<span class="xmas-bulb xmas-bulb--${c}" style="--d:${(i%6)*0.45}s"></span>`).join('');
 }
 header.append(help);
 const more=document.createElement('button');more.type='button';more.className='nav-more-toggle';
 more.setAttribute('aria-label',en?'Open profile menu':'Mở menu hồ sơ');more.setAttribute('aria-expanded','false');
 more.setAttribute('aria-controls','nav-profile-panel');more.innerHTML='<span aria-hidden="true">▾</span>';
 profile.id='nav-profile-panel';profile.before(more);
 const mobile=matchMedia('(max-width:850px)');
 const closeProfile=()=>{more.setAttribute('aria-expanded','false');profile.classList.remove('profile-open');};
 mobile.addEventListener('change',closeProfile);
 more.addEventListener('click',()=>{
  const open=more.getAttribute('aria-expanded')!=='true';
  more.setAttribute('aria-expanded',String(open));profile.classList.toggle('profile-open',open);
  header.querySelector<HTMLDetailsElement>('.nav-modes')!.open=false;
 });
 profileLink.addEventListener('click',closeProfile);
 const updateActive=()=>{
  const shopOpen=document.querySelector('#shop-dialog')?.hasAttribute('open'),profileOpen=document.querySelector('#account-dialog')?.hasAttribute('open');
  const currentHome=header.querySelector('[data-nav=home]')!;
  if(home&&!shopOpen&&!profileOpen)currentHome.setAttribute('aria-current','page');else currentHome.removeAttribute('aria-current');
  if(board)header.querySelector('[data-nav=board]')!.setAttribute('aria-current','page');
  shopLink.classList.toggle('nav-active',!!shopOpen);profileLink.classList.toggle('nav-active',!!profileOpen);
 };
 updateActive();if(race||solo)header.querySelector('.nav-modes')!.classList.add('nav-active');
 const observer=new MutationObserver(updateActive);for(const id of ['shop-dialog','account-dialog']){const d=document.getElementById(id);if(d)observer.observe(d,{attributes:true,attributeFilter:['open']});}
 const modes=header.querySelector<HTMLDetailsElement>('.nav-modes')!;
 document.addEventListener('click',e=>{if(e.target instanceof Node){if(!modes.contains(e.target))modes.open=false;if(!more.contains(e.target)&&!profile.contains(e.target))closeProfile();}});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&more.getAttribute('aria-expanded')==='true'){closeProfile();more.focus();}});
 modes.addEventListener('keydown',e=>{if(e.key==='Escape'){modes.open=false;modes.querySelector<HTMLElement>('summary')!.focus();}});
 window.addEventListener('pageshow',event=>{if(event.persisted)syncThemeBtn();});
 window.addEventListener('pagehide',event=>{if(!event.persisted){observer.disconnect();window.removeEventListener('rubik-theme-change',syncThemeBtn);mobile.removeEventListener('change',closeProfile);}});
}
