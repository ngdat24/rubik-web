import {expect, test} from '@playwright/test';

test('guest can equip and preview the starter skin and open sign-in', async ({page}) => {
  await page.route(/^https:\/\//, route => route.abort());
  const shopRequests:string[] = [];
  page.on('request',request => {
    if (new URL(request.url()).pathname==='/api/shop') shopRequests.push(request.method());
  });
  await page.goto('/?lang=en');
  const shop=page.locator('#shop-dialog');
  const card=shop.locator('.shop-card').filter({has:page.getByRole('heading',{name:'Mt. Fuji Sakura',exact:true})});
  const login=shop.getByRole('link',{name:'Sign in to keep Mt. Fuji Sakura permanently & earn CB/ZN'});

  await page.locator('#shop-open').click();
  await expect(login).toBeVisible();
  await expect(shop.locator('#shop-wallet')).toBeEmpty();
  await expect(shop.getByText(/Đăng nhập để tích lũy Cubit/)).toHaveCount(0);
  await shop.getByRole('button',{name:'Inventory',exact:true}).click();
  await expect(card).toBeVisible();

  const texture=page.waitForResponse(response =>
    response.url().includes('/s1_epic_japan_sakura_01/map_') && response.ok()
  );
  await card.getByRole('button',{name:'Equip',exact:true}).click();
  await texture;
  await expect(card.getByText('Equipped',{exact:true})).toBeVisible();
  await page.reload();
  await page.locator('#shop-open').click();
  await shop.getByRole('button',{name:'Inventory',exact:true}).click();
  await expect(card.getByText('Equipped',{exact:true})).toBeVisible();

  await card.getByRole('button',{name:'Try on the 3D cube',exact:true}).click();
  await expect(page.locator('#shop-preview-cube canvas')).toBeVisible();
  await page.locator('#shop-preview-close').click();
  await shop.getByRole('button',{name:'Use default cube colors',exact:true}).click();
  await expect(card.getByRole('button',{name:'Equip',exact:true})).toBeVisible();
  expect(shopRequests).toEqual([]);

  await login.click();
  await expect(page).toHaveURL(/\/account-access\.html\?mode=login&lang=en$/);
});
