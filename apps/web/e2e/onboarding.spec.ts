import {test,expect,type Page} from '@playwright/test';

const tour = (page: Page) => page.locator('#onboarding-tour');
const card = (page: Page) => page.locator('#onboarding-tour .ob-card');
const nextButton = (page: Page) => card(page).locator('.ob-next');
const miniTip = (page: Page) => page.locator('#onboarding-inventory-tip');

async function prepare(page: Page) {
  await page.route(/^https:\/\//, route => route.abort());
  await page.route('**/api/**', route => route.fulfill({json: {rows: []}}));
}

async function placement(page: Page) {
  return page.evaluate(() => {
    const el = document.querySelector('#onboarding-tour .ob-card') as HTMLElement;
    const c = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = innerHeight;
    return {
      inside: c.left >= -0.5 && c.top >= -0.5 && c.right <= vw + 0.5 && c.bottom <= vh + 0.5,
      overflow: document.documentElement.scrollWidth > innerWidth || el.scrollWidth > el.clientWidth + 1
    };
  });
}

test('desktop 9-step tour: free turn, multi-page Time Limit, Shop, Season Wheel and Inventory mini pop-up', async ({page}) => {
  await prepare(page);
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/?tour=1');
  await expect(card(page)).toBeVisible();
  expect(new URL(page.url()).searchParams.has('tour')).toBe(false);

  // 1/9 — Khối 3D: kiểm tra copy mới và xoay tự do thật trước khi bấm Space.
  await expect(card(page).locator('.ob-count')).toHaveText('1/9');
  await expect(card(page)).toContainText("Shift + R = R', Alt + R = R2");
  await expect(card(page).locator('.ob-back')).toBeDisabled();
  await page.keyboard.press('r');
  await expect(page.locator('#cube-description')).toContainText('Đang luyện tập');
  await nextButton(page).click();

  // 2/9 — Timer & Scramble: bấm Space đưa về khối gốc + scramble.
  await expect(card(page).locator('.ob-count')).toHaveText('2/9');
  await page.keyboard.press('Space');
  await expect(page.locator('#timer-phase')).toContainText('Sẵn sàng');
  await expect(page.locator('#cube-description')).toContainText('Đã trộn');
  await nextButton(page).click();

  // 3/9 — Mode: mở menu Mode và bấm Time Limit chuyển trang.
  await expect(card(page).locator('.ob-count')).toHaveText('3/9');
  await page.locator('.site-navigation .nav-modes summary').click();
  await page.getByRole('link', {name: 'Time Limit', exact: true}).click();

  // 4/9 — Trang Time Limit: tự tiếp tục tour trên /time-limit.html.
  await expect(page).toHaveURL(/\/time-limit\.html/);
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('.ob-count')).toHaveText('4/9');
  await expect(card(page)).toContainText('Time Limit');
  await expect(card(page)).toContainText('1v1');
  await nextButton(page).click();

  // 5/9 — Hướng dẫn bấm Trang chủ để quay về.
  await expect(card(page).locator('.ob-count')).toHaveText('5/9');
  await page.locator('.site-navigation [data-nav=home]').click();

  // 6/9 — Nhiệm vụ ngày & Tiền tệ CB/ZN trên Trang chủ.
  await expect(page).toHaveURL(/^[^?]*\/(\?.*)?$/);
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('.ob-count')).toHaveText('6/9');
  await expect(page.locator('#quest-panel')).toHaveAttribute('open', '');
  await expect(card(page)).toContainText('CB');
  await expect(card(page)).toContainText('ZN');
  await nextButton(page).click();

  // 7/9 — BXH & Thời trang: bấm Thời trang mở Shop và tự sang bước 8/9.
  await expect(card(page).locator('.ob-count')).toHaveText('7/9');
  await page.locator('#shop-open').click();

  // 8/9 — Trong Cửa hàng (top-layer #shop-dialog).
  await expect(page.locator('#shop-dialog')).toHaveAttribute('open', '');
  await expect(card(page).locator('.ob-count')).toHaveText('8/9');
  await expect.poll(() => placement(page)).toMatchObject({inside: true, overflow: false});
  await nextButton(page).click();

  // 9/9 — Vòng quay mùa giải + kết thúc bằng "Bắt đầu chơi".
  await expect(card(page).locator('.ob-count')).toHaveText('9/9');
  await expect(page.locator('#shop-tabs [data-tab="season"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(nextButton(page)).toHaveText('Bắt đầu chơi');
  await nextButton(page).click();

  // Tour chính đóng, hiện mini pop-up + mũi tên chỉ vào Kho skin.
  await expect(tour(page)).toBeHidden();
  await expect(miniTip(page)).toBeVisible();
  await page.locator('#shop-tabs [data-tab="inventory"]').click();
  await expect(miniTip(page)).toBeHidden();
});

test('Esc, Bỏ qua, Space on focused tour button and the ? button work properly', async ({page}) => {
  await prepare(page);
  await page.goto('/?tour=1');
  await expect(card(page)).toBeVisible();
  await nextButton(page).focus();
  await page.keyboard.press('Space');
  await expect(card(page).locator('.ob-count')).toHaveText('2/9');
  await expect(page.locator('#timer-phase')).toContainText('Chờ scramble');
  await page.keyboard.press('Escape');
  await expect(tour(page)).toBeHidden();
  const help = page.locator('.site-navigation .nav-help');
  await expect(help).toHaveAccessibleName('Hướng dẫn nhanh');
  await help.click();
  await expect(card(page)).toBeVisible();
  await card(page).getByRole('button', {name: 'Bỏ qua', exact: true}).click();
  await expect(tour(page)).toBeHidden();
  expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('rubik.onboarding.v1:')))).toBe(true);
});

test('tour opens once for a real new visitor and never for automation', async ({page, browser}) => {
  await prepare(page);
  await page.goto('/');
  await page.waitForTimeout(1400);
  await expect(tour(page)).toBeHidden();
  const context = await browser.newContext();
  await context.addInitScript(() => Object.defineProperty(navigator, 'webdriver', {get: () => false}));
  const visitor = await context.newPage();
  await prepare(visitor);
  await visitor.goto('/');
  await expect(card(visitor)).toBeVisible({timeout: 6000});
  await visitor.keyboard.press('Escape');
  await visitor.reload();
  await visitor.waitForTimeout(1400);
  await expect(tour(visitor)).toBeHidden();
  await context.close();
});

test('English tour uses translated copy', async ({page}) => {
  await prepare(page);
  await page.goto('/?tour=1&lang=en');
  await expect(card(page).getByRole('heading', {name: 'Turn the 3D cube'})).toBeVisible();
  await expect(card(page)).toContainText("Shift + R = R', Alt + R = R2");
  await expect(card(page).getByRole('button', {name: 'Skip', exact: true})).toBeVisible();
  await expect(nextButton(page)).toHaveText('Next');
  await expect(page.locator('.site-navigation .nav-help')).toHaveAccessibleName('Quick tour');
});

test('mobile tour stays inside viewport across all 9 steps without horizontal overflow', async ({page}) => {
  await prepare(page);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/?tour=1');
  await expect(card(page)).toBeVisible();
  for (let step = 1; step <= 9; step++) {
    await expect(card(page).locator('.ob-count')).toHaveText(`${step}/9`);
    await expect.poll(() => placement(page)).toMatchObject({inside: true, overflow: false});
    await nextButton(page).click();
  }
  await expect(tour(page)).toBeHidden();
  await expect(miniTip(page)).toBeVisible();
  await miniTip(page).locator('.ob-mini-close').click();
  await expect(miniTip(page)).toBeHidden();
});
