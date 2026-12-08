import { expect, test } from '@playwright/test';

test('Christmas theme toggles via snowflake button, persists across pages, supports URL params and fits mobile', async ({ page }) => {
  await page.goto('/?lang=vi');
  const toggle = page.locator('#nav-theme-toggle');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'christmas');

  // Bật Theme Giáng sinh bằng nút bông tuyết
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'christmas');
  await expect(page.locator('#rubik-christmas-snow')).toHaveCount(1);

  // Chuyển sang các trang chính -> theme vẫn đồng bộ và không tràn ngang trên Mobile
  for (const path of ['/race.html?lang=vi', '/time-limit.html?lang=vi', '/leaderboard.html?lang=vi']) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'christmas');
    await expect(page.locator('#nav-theme-toggle')).toHaveAttribute('aria-pressed', 'true');
    if (path.startsWith('/time-limit.html')) {
      await expect(page.locator('.tl-event-badge')).toBeVisible();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 900 });
  }

  // Hỗ trợ ?theme=default và ?theme=christmas
  await page.goto('/?theme=default&lang=vi');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'christmas');
  await expect(page.locator('#nav-theme-toggle')).toHaveAttribute('aria-pressed', 'false');

  await page.goto('/time-limit.html?theme=christmas&lang=en');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'christmas');
  await expect(page.locator('.tl-event-badge')).toHaveText('❄ CHRISTMAS EVENT');

  // Kiểm tra thanh điều hướng mobile với ví ở cả VI/EN trong theme Giáng sinh không vượt 110px
  for (const lang of ['vi', 'en']) {
    await page.goto(`/?theme=christmas&lang=${lang}`);
    const nav = page.locator('.site-navigation');
    const wallet = nav.locator('#economy-wallet');
    await wallet.evaluate((node) => {
      (node as HTMLOutputElement).hidden = false;
      node.innerHTML = '<span>300 CB</span><span>7 ZN</span>';
    });
    for (const width of [320, 360, 390, 430, 625, 850]) {
      await page.setViewportSize({ width, height: 844 });
      expect((await nav.boundingBox())!.height).toBeLessThanOrEqual(110);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
});

test('Christmas snow actually stops drawing on low-fx, duel yes/no setting, and live reduced-motion changes', async ({ page }) => {
  await page.goto('/?theme=christmas&lang=vi');
  const snow = page.locator('#rubik-christmas-snow');
  await expect(snow).toHaveAttribute('data-snow-running', '1');
  await expect.poll(async () => Number(await snow.getAttribute('data-snow-frames'))).toBeGreaterThan(2);

  // 1. Bật Giảm hiệu ứng & âm thanh trên trang chủ -> dừng hẳn vòng vẽ RAF
  await page.locator('#workspace-tools summary').click();
  await page.locator('#skin-low-fx').check();
  await expect(page.locator('html')).toHaveAttribute('data-low-fx', '1');
  await expect(snow).toHaveAttribute('data-snow-running', '0');
  const framesAfterLowFx = Number(await snow.getAttribute('data-snow-frames'));
  await page.waitForTimeout(180);
  expect(Number(await snow.getAttribute('data-snow-frames'))).toBe(framesAfterLowFx);

  // Tắt giảm hiệu ứng -> vòng vẽ khởi động lại đúng 1 lần
  await page.locator('#skin-low-fx').uncheck();
  await expect(page.locator('html')).not.toHaveAttribute('data-low-fx', '1');
  await expect(snow).toHaveAttribute('data-snow-running', '1');
  await expect.poll(async () => Number(await snow.getAttribute('data-snow-frames'))).toBeGreaterThan(framesAfterLowFx + 1);

  // 2. Đổi prefers-reduced-motion trực tiếp -> dừng vẽ ngay, trả lại thì chạy lại
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(snow).toHaveAttribute('data-snow-running', '0');
  const framesAfterReduce = Number(await snow.getAttribute('data-snow-frames'));
  await page.waitForTimeout(180);
  expect(Number(await snow.getAttribute('data-snow-frames'))).toBe(framesAfterReduce);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(snow).toHaveAttribute('data-snow-running', '1');
  await expect.poll(async () => Number(await snow.getAttribute('data-snow-frames'))).toBeGreaterThan(framesAfterReduce + 1);

  // 3. Cấu hình giảm đồ họa 1v1 (yes/no) đồng bộ cả lúc khởi tạo sớm lẫn reload
  await page.evaluate(() => localStorage.setItem('rubik.duel.low-graphics', 'yes'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-low-fx', '1');
  await expect(snow).toHaveAttribute('data-snow-running', '0');
  await page.waitForTimeout(180);
  expect(Number(await snow.getAttribute('data-snow-frames'))).toBe(0);

  await page.evaluate(() => localStorage.setItem('rubik.duel.low-graphics', 'no'));
  await page.reload();
  await expect(page.locator('html')).not.toHaveAttribute('data-low-fx', '1');
  await expect(snow).toHaveAttribute('data-snow-running', '1');
});
