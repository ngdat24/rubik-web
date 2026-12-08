import {test,expect} from '@playwright/test';

test('shared navigation, mode toggle and responsive layout without vertical dividers',async({page})=>{
 await page.route(/^https:\/\//,r=>r.abort());
 await page.route('**/api/leaderboard?**',r=>r.fulfill({json:{rows:[]}}));
 for(const path of ['/','/leaderboard.html','/time-limit.html','/race.html']){
  await page.setViewportSize({width:1440,height:900});
  await page.goto(path);
  const nav=page.locator('.site-navigation');await expect(nav).toBeVisible();
  const bounds=(await nav.boundingBox())!;
  expect(bounds.width).toBeGreaterThan(1350);
  expect(bounds.height).toBeGreaterThanOrEqual(46);
  expect(bounds.height).toBeLessThanOrEqual(56);
  await expect(nav.locator('.nav-season')).toHaveCount(0);
  await expect(nav.locator('#nav-cube-size')).toHaveCount(0);
  await expect(nav.locator('[data-nav=race-cta]')).toHaveCount(0);
  await expect(nav.locator('[data-nav=home]')).toHaveCSS('border-radius','10px');
  await expect(nav.locator('.nav-modes')).toHaveCSS('border-right-width','0px');
  await expect(nav.locator('[data-nav=board]')).toHaveCSS('border-right-width','0px');
  for(const icon of ['#nav-theme-toggle','.nav-help','.language-menu > summary']){
   const box=(await nav.locator(icon).boundingBox())!;
   expect(Math.round(box.width)).toBe(32);
   expect(Math.round(box.height)).toBe(32);
  }
  const mode=nav.locator('.nav-modes');await mode.locator('summary').click();
  await expect(mode.getByRole('link',{name:'Time Limit',exact:true})).toBeVisible();
  await expect(mode.getByRole('link',{name:'Đấu 1v1',exact:true})).toHaveAttribute('href',/race.html/);
  await mode.locator('summary').click();await expect(mode).not.toHaveAttribute('open','');
  await mode.locator('summary').click();await page.keyboard.press('Escape');await expect(mode).not.toHaveAttribute('open','');
  await page.setViewportSize({width:390,height:844});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
 await page.goto('/leaderboard.html?lang=en');
 await expect(page.locator('.site-navigation').getByRole('link',{name:'Main',exact:true})).toBeVisible();
 await page.screenshot({path:'test-results/navigation-mobile.png',fullPage:true});
 await page.setViewportSize({width:1440,height:900});await page.goto('/');await page.screenshot({path:'test-results/navigation-desktop.png',fullPage:true});
});

test('mobile navigation stays in two rows with wallet, uniform icons and avatar without overflow',async({page})=>{
 await page.route(/^https:\/\//,r=>r.abort());
 for(const lang of ['vi','en']){
  await page.setViewportSize({width:390,height:844});await page.goto('/?lang='+lang);
  const nav=page.locator('.site-navigation'),profile=nav.locator('.profile-nav'),wallet=nav.locator('#economy-wallet');
  // Simulate a loaded account/wallet while keeping this layout test independent of Auth.
  await profile.locator('.nav-item').evaluate(node=>{
   (node as HTMLElement).hidden=false;node.addEventListener('click',()=>{(node as HTMLElement).dataset.clicked='true';});
  });
  await wallet.evaluate(node=>{(node as HTMLOutputElement).hidden=false;node.innerHTML='<span>300 CB</span><span>7 ZN</span>';});
  for(const width of [320,360,390,430,625,850]){
   await page.setViewportSize({width,height:844});
   const brand=(await nav.locator('.brand').boundingBox())!;
   const language=(await nav.locator('.language-menu').boundingBox())!;
   const avatar=(await profile.locator('.nav-item').boundingBox())!;
   expect(Math.abs((brand.y+brand.height/2)-(language.y+language.height/2))).toBeLessThanOrEqual(12);
   expect(Math.abs((language.y+language.height/2)-(avatar.y+avatar.height/2))).toBeLessThanOrEqual(2);
   const money=(await wallet.boundingBox())!;
   expect(money.x).toBeGreaterThanOrEqual(brand.x+brand.width-1);
   expect(money.x+money.width).toBeLessThanOrEqual(language.x+1);
   const rows=await nav.locator('[data-nav=home],.nav-modes,.fashion-nav,[data-nav=board]').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));
   expect(Math.max(...rows)-Math.min(...rows)).toBeLessThanOrEqual(4);
   expect(rows[0]).toBeGreaterThanOrEqual(brand.y+brand.height-2);
   expect((await nav.boundingBox())!.height).toBeLessThanOrEqual(110);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   expect(await nav.locator('[data-nav=home],[data-nav=board],.fashion-nav>.nav-item,.nav-modes>summary').evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth))).toBe(true);
  }
  await page.setViewportSize({width:390,height:844});
  await expect(profile.locator('.nav-item')).toBeVisible();
  await profile.locator('.nav-item').click();
  await expect(profile.locator('.nav-item')).toHaveAttribute('data-clicked','true');
  if(lang==='vi')await page.screenshot({path:'test-results/navigation-mobile-two-rows.png'});
  await page.setViewportSize({width:1440,height:900});
  await expect(wallet).toBeVisible();
  await expect(nav.locator(':scope > #economy-wallet')).toHaveCount(1);
  const avatarDesktop=(await profile.locator('.nav-item').boundingBox())!;
  expect(Math.round(avatarDesktop.width)).toBe(32);
  expect(Math.round(avatarDesktop.height)).toBe(32);
  expect((await nav.boundingBox())!.height).toBeLessThanOrEqual(56);
 }
});
