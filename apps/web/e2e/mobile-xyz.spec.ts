import { expect, test } from '@playwright/test';

type DiagnosticsWindow = Window & { rubikDiagnostics(): { pending: number } };

test('mobile xyz controls are hidden on desktop and always visible in bottom-left of taller mobile 3D viewport', async ({ browser }) => {
  // 1. Desktop (fine pointer, wide viewport): completely hidden
  const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, hasTouch: false });
  const desktopPage = await desktopCtx.newPage();
  await desktopPage.route(/^https:\/\//, r => r.abort());
  await desktopPage.goto('/');
  await expect(desktopPage.getByTestId('mobile-xyz-controls')).toBeHidden();
  await desktopCtx.close();

  // 2. Mobile (375px, touch simulation): always visible directly (no extra toggle), respects Inspection/lock rules
  const mobileCtx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  const page = await mobileCtx.newPage();
  await page.route(/^https:\/\//, r => r.abort());
  await page.goto('/?lang=vi&diagnostics=1');

  const controls = page.getByTestId('mobile-xyz-controls');
  await expect(controls).toBeVisible();
  const viewportBox = (await page.locator('#viewport').boundingBox())!;
  expect(viewportBox.height).toBeGreaterThanOrEqual(410);

  const expectedMoves = ['x', 'y', 'z', "x'", "y'", "z'"];
  for (const move of expectedMoves) {
    const btn = controls.locator(`[data-xyz-move="${move}"]`);
    await expect(btn).toBeVisible();
    const box = (await btn.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(40);
    expect(box.height).toBeGreaterThanOrEqual(40);
  }

  const pendingMoves = () => page.evaluate(() => (window as DiagnosticsWindow).rubikDiagnostics().pending);
  const tapRotation = async (move: string) => {
    const button = controls.locator(`[data-xyz-move="${move}"]`);
    await expect.poll(pendingMoves).toBe(0);
    // Read the queue in the same click, before an animation frame can drain it.
    await button.evaluate(node => {
      node.addEventListener('click', () => {
        node.setAttribute('data-queued-moves', String((window as DiagnosticsWindow).rubikDiagnostics().pending));
      }, { once: true });
    });
    await button.tap();
    await expect(button).toHaveAttribute('data-queued-moves', '1');
  };

  await tapRotation('x');
  await expect(controls).toBeVisible();

  // During Inspection: rotating x/y/z is allowed and must NOT start solving phase
  await page.locator('#timer-start').click();
  await expect(page.locator('#timer-phase')).toContainText('Sẵn sàng');
  await page.locator('#timer-start').click();
  await expect(page.locator('#timer-phase')).toContainText('Inspection');
  await tapRotation('y');
  await tapRotation("z'");
  await expect(page.locator('#timer-phase')).toContainText('Inspection');

  // Check Christmas theme & subpages (/race.html?room=..., /time-limit.html) on mobile 375px
  for (const url of [
    '/?theme=christmas&lang=vi',
    '/time-limit.html?theme=default&lang=vi',
    '/time-limit.html?theme=christmas&lang=vi',
    '/race.html?room=TEST1234&theme=default&lang=vi',
    '/race.html?room=TEST1234&theme=christmas&lang=vi',
  ]) {
    await page.goto(url);
    await expect(page.getByTestId('mobile-xyz-controls')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }

  // Screenshot for visual verification (Christmas theme mobile 375px)
  await page.goto('/?theme=christmas&lang=vi');
  await page.screenshot({ path: 'test-results/mobile-xyz-christmas.png' });

  await mobileCtx.close();
});
