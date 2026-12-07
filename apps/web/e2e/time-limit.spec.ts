import { expect, test } from '@playwright/test';

test('Time Limit: Space on focused buttons/tabs activates control without triggering start', async ({ page }) => {
  await page.goto('/time-limit.html?lang=vi');

  // Bật tạm #race-create để chắc chắn nếu Space bị chặn sai thì click sẽ nổ ngay
  await page.evaluate(() => {
    const btn = document.getElementById('race-create') as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = false;
      (window as unknown as { __tlCreateClicks?: number }).__tlCreateClicks = 0;
      btn.addEventListener('click', () => {
        (window as unknown as { __tlCreateClicks?: number }).__tlCreateClicks =
          ((window as unknown as { __tlCreateClicks?: number }).__tlCreateClicks ?? 0) + 1;
      });
    }
  });

  // 1. Focus nút Focus rồi bấm Space -> bật Focus Mode, không kích hoạt #race-create
  const focusBtn = page.locator('#tl-focus-btn');
  await focusBtn.focus();
  await page.keyboard.press('Space');
  await expect(focusBtn).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => (window as unknown as { __tlCreateClicks?: number }).__tlCreateClicks)).toBe(0);

  // 2. Điều hướng ArrowRight trên tablist BXH -> Kênh chat, rồi bấm Space -> không kích hoạt #race-create
  const tabBoard = page.locator('#tl-tab-board');
  await tabBoard.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#tl-tab-chat')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#tl-pane-chat')).toBeVisible();
  await page.keyboard.press('Space');
  expect(await page.evaluate(() => (window as unknown as { __tlCreateClicks?: number }).__tlCreateClicks)).toBe(0);

  // 3. Focus nút chọn mục tiêu F2L rồi bấm Space -> đổi sang F2L, không kích hoạt #race-create
  const f2lPill = page.locator('[data-tl-mode="f2lRush"]');
  await f2lPill.focus();
  await page.keyboard.press('Space');
  await expect(f2lPill).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tl-ticket-badge')).toHaveText('Miễn phí');
  expect(await page.evaluate(() => (window as unknown as { __tlCreateClicks?: number }).__tlCreateClicks)).toBe(0);
});

test('Time Limit: ticket badge avoids false 1/1 on load/reload and updates per mode', async ({ page }) => {
  await page.goto('/time-limit.html?lang=vi');
  const badge = page.locator('#tl-ticket-badge');

  // Không bao giờ khẳng định "Vé miễn phí: 1/1" khi chưa có trạng thái server
  await expect(badge).toHaveText('1 vé miễn phí/ngày · 100 CB');

  await page.locator('[data-tl-mode="f2lRush"]').click();
  await expect(badge).toHaveText('Miễn phí');

  await page.locator('[data-tl-mode="oneFace"]').click();
  await expect(badge).toHaveText('Miễn phí');

  await page.locator('[data-tl-mode="fullSolve"]').click();
  await expect(badge).toHaveText('1 vé miễn phí/ngày · 100 CB');

  // Reload trang vẫn giữ thông tin chung, không báo sai 1/1
  await page.reload();
  await expect(badge).toHaveText('1 vé miễn phí/ngày · 100 CB');
});
