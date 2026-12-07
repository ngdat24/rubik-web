import { expect, test } from '@playwright/test';

test('Time Limit: focus mode, keyboard tabs and target controls work as a guest', async ({ page }) => {
  await page.goto('/time-limit.html?lang=vi');

  const focusBtn = page.locator('#tl-focus-btn');
  await focusBtn.focus();
  await page.keyboard.press('Space');
  await expect(focusBtn).toHaveAttribute('aria-pressed', 'true');

  const tabBoard = page.locator('#tl-tab-board');
  await tabBoard.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#tl-tab-chat')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#tl-pane-chat')).toBeVisible();
  await expect(page.locator('#tl-tab-chat')).toBeFocused();

  const f2lPill = page.locator('[data-tl-mode="f2lRush"]');
  await f2lPill.focus();
  await page.keyboard.press('Space');
  await expect(f2lPill).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tl-ticket-badge')).toHaveText('Miễn phí');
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
