import './navigation.css';
import {getTheme,initTheme,toggleTheme} from './theme.js';

function buildChristmasLightsSvg():string{
 const width=1440,segment=120,count=width/segment;
 const parts:string[]=[];
 for(let i=0;i<count;i++){
  const x0=i*segment,xm=x0+segment/2,x1=x0+segment;
  parts.push(i===0?`M${x0} 3 Q${xm} 14 ${x1} 3`:`Q${xm} 14 ${x1} 3`);
 }
 const colors=['red','green','white'] as const;
 const bulbs:string[]=[];
 for(let i=0;i<36;i++){
  const x=20+i*40;
  const local=(x%segment)/segment;
  // Exact quadratic Bezier y(t) for P0=3, P1=14, P2=3: 3 + 22*t*(1-t)
  const y=3+22*local*(1-local)+3.5;
  const color=colors[i%3];
  const delay=((i%6)*0.45).toFixed(2);
  bulbs.push(`<g class="xmas-bulb xmas-bulb--${color}" style="--d:${delay}s"><circle class="xmas-bulb-halo" cx="${x}" cy="${y.toFixed(1)}" r="5.2"/><circle class="xmas-bulb-core" cx="${x}" cy="${y.toFixed(1)}" r="2.2"/></g>`);
 }
 return `<svg class="nav-lights-svg" viewBox="0 0 ${width} 24" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><path class="xmas-wire" d="${parts.join(' ')}" fill="none"/>${bulbs.join('')}</svg>`;
}

export function mountNavigation(en:boolean):()=>void{
 initTheme();
 const header=document.querySelector('header');if(!header)return()=>{};
 const home=location.pathname==='/'||location.pathname.endsWith('/index.html');
 const learn=location.pathname.endsWith('/learn.html');
 const board=location.pathname.endsWith('/leaderboard.html');
 const race=location.pathname.endsWith('/race.html'),solo=location.pathname.endsWith('/time-limit.html');
 const account=header.querySelector<HTMLElement>('#account-open');
 const shop=header.querySelector<HTMLElement>('#shop-open');

 header.classList.add('site-navigation');header.replaceChildren();
 header.innerHTML=
  `<a class="brand" href="/" aria-label="Rubik Lab"><span class="brand-cube" aria-hidden="true">▦<svg class="brand-santa-hat" viewBox="0 0 36 26" aria-hidden="true"><path d="M5 19 C7 7 18 2 29 9 C25 11 23 14 23.5 19 Z" fill="#e11d48" stroke="#9f1239" stroke-width="1.2" stroke-linejoin="round"/><path d="M3.5 18.5 Q14 15.5 24.8 18.5 Q25.6 21 24 22 Q14 19.6 4.2 22 Q2.6 21 3.5 18.5 Z" fill="#ffffff" stroke="#e2e8f0" stroke-width="0.6"/><circle cx="30.5" cy="10.5" r="3.4" fill="#ffffff" stroke="#e2e8f0" stroke-width="0.6"/></svg></span>rubik<span class="brand-light">lab</span><span class="brand-period">.</span></a>`+
  `<nav class="site-links" aria-label="${en?'Navigation':'Điều hướng'}">`+
   `<a class="nav-item" data-nav="home" href="/">${en?'Main':'Trang chủ'}</a>`+
   `<a class="nav-item" data-nav="learn" href="/learn.html">${en?'Learn':'Học'}</a>`+
   `<details class="nav-modes"><summary class="nav-item">Mode</summary><div class="mode-options"><a class="nav-item" href="/time-limit.html" ${solo?'aria-current="page"':''}>Time Limit</a><a class="nav-item" href="/race.html" ${race?'aria-current="page"':''}>${en?'1v1':'Đấu 1v1'}</a></div></details>`+
   `<a class="nav-item" data-nav="board" href="/leaderboard.html">${en?'Leaderboard':'BXH'}</a>`+
   `<div class="fashion-nav"></div>`+
  `</nav>`+
  `<output id="economy-wallet" class="nav-wallet" aria-live="polite" hidden></output>`+
  `<span class="profile-nav" id="nav-profile-panel"></span>`+
  `<div class="nav-christmas-lights" aria-hidden="true">${buildChristmasLightsSvg()}</div>`;

 const fashion=header.querySelector('.fashion-nav')!;
 const profile=header.querySelector('.profile-nav')!;
 const shopLink=shop??Object.assign(document.createElement('a'),{href:'/?panel=shop'});
 const profileLink=account??Object.assign(document.createElement('a'),{href:'/?panel=profile'});
 shopLink.textContent='Shop';
 profileLink.textContent=en?'Profile':'Hồ sơ';
 shopLink.classList.add('nav-item');
 profileLink.classList.add('nav-item','nav-icon-btn','nav-avatar');
 profileLink.title=en?'Profile':'Hồ sơ';
 fashion.append(shopLink);
 profile.append(profileLink);

 const themeBtn=document.createElement('button');
 themeBtn.type='button';
 themeBtn.id='nav-theme-toggle';
 themeBtn.className='nav-icon-btn nav-theme-toggle';
 themeBtn.textContent='❄';
 const syncThemeBtn=()=>{
  const active=getTheme()==='christmas';
  themeBtn.setAttribute('aria-pressed',String(active));
  const label=en?(active?'Switch to default theme':'Switch to Christmas theme'):(active?'Chuyển về giao diện mặc định':'Bật giao diện Giáng sinh');
  themeBtn.setAttribute('aria-label',label);themeBtn.title=label;
 };
 syncThemeBtn();
 themeBtn.addEventListener('click',()=>{toggleTheme();syncThemeBtn();});
 window.addEventListener('rubik-theme-change',syncThemeBtn);

 const help=document.createElement('a');
 help.className='nav-icon-btn nav-help';
 help.href='/?tour=1';
 help.textContent='?';
 help.setAttribute('aria-label',en?'Quick tour':'Hướng dẫn nhanh');
 help.title=en?'Quick tour':'Hướng dẫn nhanh';
 // Trang chủ mở tour tại chỗ; trang khác (hoặc tour chưa sẵn sàng) quay về /?tour=1.
 help.addEventListener('click',event=>{if(!home)return;event.preventDefault();if(window.dispatchEvent(new CustomEvent('rubik-open-tour',{cancelable:true})))location.assign(help.href);});

 profile.before(themeBtn,help);

 const updateActive=()=>{
  const shopOpen=document.querySelector('#shop-dialog')?.hasAttribute('open');
  const profileOpen=document.querySelector('#account-dialog')?.hasAttribute('open');
  const currentHome=header.querySelector('[data-nav=home]')!;
  if(home&&!shopOpen&&!profileOpen)currentHome.setAttribute('aria-current','page');else currentHome.removeAttribute('aria-current');
  if(learn)header.querySelector('[data-nav=learn]')!.setAttribute('aria-current','page');
  if(board)header.querySelector('[data-nav=board]')!.setAttribute('aria-current','page');
  shopLink.classList.toggle('nav-active',!!shopOpen);
  profileLink.classList.toggle('nav-active',!!profileOpen);
 };
 updateActive();
 if(race||solo)header.querySelector('.nav-modes')!.classList.add('nav-active');

 const observer=new MutationObserver(updateActive);
 for(const id of ['shop-dialog','account-dialog']){const d=document.getElementById(id);if(d)observer.observe(d,{attributes:true,attributeFilter:['open']});}

 const modes=header.querySelector<HTMLDetailsElement>('.nav-modes')!;
 const onDocClick=(e:MouseEvent)=>{if(e.target instanceof Node&&!modes.contains(e.target))modes.open=false;};
 document.addEventListener('click',onDocClick);
 modes.addEventListener('keydown',e=>{if(e.key==='Escape'){modes.open=false;modes.querySelector<HTMLElement>('summary')!.focus();}});
 const onPageShow=(event:PageTransitionEvent)=>{if(event.persisted)syncThemeBtn();};
 const dispose=()=>{observer.disconnect();window.removeEventListener('rubik-theme-change',syncThemeBtn);window.removeEventListener('pageshow',onPageShow);window.removeEventListener('pagehide',onPageHide);document.removeEventListener('click',onDocClick);};
 const onPageHide=(event:PageTransitionEvent)=>{if(!event.persisted)dispose();};
 window.addEventListener('pageshow',onPageShow);
 window.addEventListener('pagehide',onPageHide);
 return dispose;
}
