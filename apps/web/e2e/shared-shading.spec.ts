import { expect, test } from '@playwright/test';

const SHADING_KEY = 'rubik.home.disable-shading';

test('shared shading syncs across Home, all 7 Coach lessons, Time Limit, Race fallback, VI/EN and mobile', async ({ page }) => {
  await page.goto('/?lang=vi');

  const homeCheckbox = page.locator('#cube-flat-shading');
  await expect(homeCheckbox).toBeVisible();
  await expect(homeCheckbox).toBeChecked();

  // Changing size preserves preference; unchecking persists '0' without affecting solved status.
  await page.locator('#cube-size').selectOption('4');
  await expect(homeCheckbox).toBeChecked();
  await homeCheckbox.uncheck();
  await expect(homeCheckbox).not.toBeChecked();
  expect(await page.evaluate(k => localStorage.getItem(k), SHADING_KEY)).toBe('0');
  await expect(page.locator('#cube-description')).toContainText('4×4');

  // Coach inherits '0' (aria-pressed="false"), toggles live without changing scramble or blocking face keys.
  await page.goto('/learn.html?lesson=cross&lang=vi');
  const coachBtn = page.locator('#coach-shading');
  await expect(coachBtn).toBeVisible();
  await expect(coachBtn).toHaveText('Tắt bóng đổ');
  await expect(coachBtn).toHaveAttribute('aria-pressed', 'false');

  const scrambleBefore = await page.locator('#scramble-display').innerText();
  await expect(page.locator('#undo')).toBeHidden();
  await coachBtn.click();
  await expect(coachBtn).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(k => localStorage.getItem(k), SHADING_KEY)).toBe('1');
  expect(await page.locator('#scramble-display').innerText()).toBe(scrambleBefore);

  // Face keys still work right after clicking the shading button, and toggling again preserves progress.
  await page.keyboard.press('KeyR');
  await expect(page.locator('#undo')).toBeVisible();
  await coachBtn.click();
  await expect(coachBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#undo')).toBeVisible();
  await coachBtn.click();
  await expect(coachBtn).toHaveAttribute('aria-pressed', 'true');

  // Verify button visibility & state across all 7 Coach lessons (including LL Trainer) on desktop & 375px mobile.
  for (const lesson of ['f2l', 'f2l-four', 'oll', 'pll', 'cfop', 'll'] as const) {
    await page.goto(`/learn.html?lesson=${lesson}&lang=vi`);
    await expect(coachBtn).toBeVisible();
    await expect(coachBtn).toHaveAttribute('aria-pressed', 'true');
  }
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(coachBtn).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });

  // English translation on Coach.
  await page.goto('/learn.html?lesson=cross&lang=en');
  await expect(coachBtn).toHaveText('Disable shadows');
  await expect(coachBtn).toHaveAttribute('aria-pressed', 'true');

  // Time Limit inherits state, translates VI/EN, fits mobile 375px, and toggles back to false.
  await page.goto('/time-limit.html?lang=vi');
  const tlBtn = page.locator('#race-shading');
  await expect(tlBtn).toBeVisible();
  await expect(tlBtn).toHaveText('Tắt bóng đổ');
  await expect(tlBtn).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await tlBtn.click();
  await expect(tlBtn).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(k => localStorage.getItem(k), SHADING_KEY)).toBe('0');

  await page.goto('/time-limit.html?lang=en');
  await expect(tlBtn).toHaveText('Disable shadows');
  await expect(tlBtn).toHaveAttribute('aria-pressed', 'false');

  // Race fallback (?room=...) inherits state, translates VI/EN, fits mobile 375px.
  await page.goto('/race.html?room=ABCD1234&lang=vi');
  const raceBtn = page.locator('#race-shading');
  await expect(raceBtn).toBeVisible();
  await expect(raceBtn).toHaveText('Tắt bóng đổ');
  await expect(raceBtn).toHaveAttribute('aria-pressed', 'false');
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto('/race.html?room=ABCD1234&lang=en');
  await expect(raceBtn).toHaveText('Disable shadows');
  await expect(raceBtn).toHaveAttribute('aria-pressed', 'false');

  // Returning to Home keeps the updated preference.
  await page.goto('/?lang=en');
  await expect(homeCheckbox).not.toBeChecked();
  await expect(page.locator('#move-controls')).toContainText('Disable shadows');
});

test('shared shading syncs live across open tabs via storage events', async ({ context }) => {
  const homePage = await context.newPage();
  const coachPage = await context.newPage();

  await homePage.goto('/?lang=vi');
  await coachPage.goto('/learn.html?lesson=cross&lang=vi');

  const homeCheckbox = homePage.locator('#cube-flat-shading');
  const coachBtn = coachPage.locator('#coach-shading');
  await expect(homeCheckbox).toBeChecked();
  await expect(coachBtn).toHaveAttribute('aria-pressed', 'true');

  // Uncheck on Home -> Coach updates immediately without reload.
  await homeCheckbox.uncheck();
  await expect(coachBtn).toHaveAttribute('aria-pressed', 'false');

  // Toggle back on Coach -> Home updates immediately without reload.
  await coachBtn.click();
  await expect(homeCheckbox).toBeChecked();

  await homePage.close();
  await coachPage.close();
});

test('shared shading toggles both ways when setItem throws QuotaExceededError or localStorage is blocked', async ({ page }) => {
  // Case 1: getItem succeeds ('1') while setItem throws QuotaExceededError.
  await page.addInitScript(key => {
    const proto = Storage.prototype;
    const origGet = proto.getItem;
    proto.getItem = function getItem(k: string) {
      if (k === key) return '1';
      return origGet.call(this, k);
    };
    proto.setItem = function setItem() {
      const err = new DOMException('Quota exceeded', 'QuotaExceededError');
      throw err;
    };
  }, SHADING_KEY);

  await page.goto('/learn.html?lesson=cross&lang=vi');
  const coachBtn = page.locator('#coach-shading');
  await expect(coachBtn).toHaveAttribute('aria-pressed', 'true');

  await coachBtn.click();
  await expect(coachBtn).toHaveAttribute('aria-pressed', 'false');

  await coachBtn.click();
  await expect(coachBtn).toHaveAttribute('aria-pressed', 'true');

  // Case 2: localStorage getter completely blocked.
  const blockedPage = await page.context().newPage();
  await blockedPage.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() { throw new Error('Storage blocked'); },
    });
  });
  await blockedPage.goto('/time-limit.html?lang=vi');
  const tlBtn = blockedPage.locator('#race-shading');
  await expect(tlBtn).toHaveAttribute('aria-pressed', 'true');
  await tlBtn.click();
  await expect(tlBtn).toHaveAttribute('aria-pressed', 'false');
  await tlBtn.click();
  await expect(tlBtn).toHaveAttribute('aria-pressed', 'true');
  await blockedPage.close();
});

test('1v1 route exposes compact shading toggle in VI/EN and fits 375px mobile', async ({ page }) => {
  await page.goto('/race.html?lang=vi');
  const btn = page.locator('#duel-shading, #race-shading').first();
  await expect(btn).toBeVisible();
  await expect(btn).toHaveText('Tắt bóng đổ');
  await expect(btn).toHaveAttribute('aria-pressed', 'true');

  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(k => localStorage.getItem(k), SHADING_KEY)).toBe('0');

  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto('/race.html?lang=en');
  await expect(btn).toBeVisible();
  await expect(btn).toHaveText('Disable shadows');
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
});
