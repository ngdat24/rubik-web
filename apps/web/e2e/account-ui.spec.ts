import { expect, test } from '@playwright/test';

const vietnamese = /[ăâđêôơưĂÂĐÊÔƠƯ\u1ea0-\u1ef9]/;

test('profile dialog and account access page render modern controls cleanly in both themes and languages', async ({ page }) => {
  await page.route(/^https:\/\//, r => r.abort());

  // 1. Profile dialog (#account-dialog) visual & structure check in Christmas theme
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/?theme=christmas&lang=vi');
  await page.evaluate(() => {
    const dialog = document.querySelector<HTMLDialogElement>('#account-dialog')!;
    document.querySelector<HTMLElement>('#account-legacy-note')!.hidden = true;
    document.querySelector<HTMLAnchorElement>('#account-credentials')!.hidden = false;
    dialog.showModal();
  });
  const dialog = page.locator('#account-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#account-rename')).toBeVisible();
  await expect(dialog.locator('#account-credentials')).toBeVisible();
  await expect(dialog.locator('#account-close')).toBeVisible();
  await page.screenshot({ path: 'test-results/profile-dialog-christmas.png' });

  // Open Danger Zone collapsible and verify controls
  await dialog.locator('.account-danger-zone > summary').click();
  await expect(dialog.locator('#account-delete-confirm')).toBeVisible();
  await expect(dialog.locator('#account-delete')).toBeVisible();

  // 2. Account access page (/account-access.html) — Login & Sign Up with Google buttons
  for (const theme of ['default', 'christmas']) {
    await page.goto(`/account-access.html?theme=${theme}&lang=vi`);
    await page.evaluate(() => {
      document.getElementById('access-status')!.textContent = '';
      document.getElementById('login')!.hidden = false;
    });
    await expect(page.locator('#google-sign-in')).toBeVisible();
    await expect(page.locator('#google-sign-in svg')).toHaveCount(1);
    await expect(page.locator('#login .auth-tabs a')).toHaveCount(2);
    if (theme === 'default') await page.screenshot({ path: 'test-results/auth-login-default.png' });
    if (theme === 'christmas') await page.screenshot({ path: 'test-results/auth-login-christmas.png' });

    await expect(page.locator('#login .auth-tabs [data-mode=signup]')).toHaveAttribute('href', /[?&]mode=signup(&|$)/);
    // Render the sign-up form without requiring a live auth service.
    await page.evaluate(() => {
      document.getElementById('login')!.hidden = true;
      document.getElementById('signup')!.hidden = false;
    });
    await expect(page.locator('#google-sign-up')).toBeVisible();
    await expect(page.locator('#google-sign-up svg')).toHaveCount(1);

    // Mobile 375px zero horizontal overflow
    await page.setViewportSize({ width: 375, height: 812 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 900 });
  }

  // 3. English translation check on /account-access.html
  await page.goto('/account-access.html?lang=en');
  await page.evaluate(() => {
    document.getElementById('login')!.hidden = false;
  });
  expect(await page.locator('.account-card').innerText()).not.toMatch(vietnamese);
});
