import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Make browser Math.random and crypto.randomUUID deterministic within each test
 * so generated live scrambles are reproducible and never flake across runs.
 */
async function seedDeterministicRng(page: Page, seed: number) {
  await page.addInitScript((initialSeed: number) => {
    let state = initialSeed >>> 0;
    const next = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    Math.random = next;
    const hex = (n: number) => {
      let out = '';
      for (let i = 0; i < n; i++) out += Math.floor(next() * 16).toString(16);
      return out;
    };
    const fakeUuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
    try {
      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        configurable: true,
        value: fakeUuid,
      });
    } catch {
      // Fallback if crypto.randomUUID is non-configurable.
    }
  }, seed);
}

async function waitForCoachPlan(page: Page) {
  await expect(page.locator('#plan-moves .plan-turn.is-next')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#coach-status')).not.toContainText(/Đang tính|Planning/i);
}

async function pressNotation(page: Page, token: string) {
  const m = token.match(/^([URFDLBMESxyz])(w)?(['2])?$/);
  if (!m) throw new Error(`Unsupported notation token: ${token}`);
  const [, face, wide, suf = ''] = m;
  const key = face!.toLowerCase();
  if (wide) await page.keyboard.down('KeyW');
  try {
    if (suf === "'") await page.keyboard.press(`Shift+${face!.toUpperCase()}`);
    else if (suf === '2') await page.keyboard.press(`Alt+${key}`);
    else await page.keyboard.press(key);
  } finally {
    if (wide) await page.keyboard.up('KeyW');
  }
  await expect(page.locator('#restart')).toBeEnabled({ timeout: 8000 });
}

test.describe('AI Coach real session journeys', () => {
  test('solves Cross to completion and cleanly resumes after Undo from completion', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

    await seedDeterministicRng(page, 101);
    await page.goto('/learn.html?lesson=cross&lang=vi');
    await waitForCoachPlan(page);

    for (let i = 0; i < 20; i++) {
      if (await page.locator('#completion-card').isVisible()) break;
      const next = (await page.locator('#plan-moves .plan-turn.is-next').innerText()).trim();
      await pressNotation(page, next);
      await expect.poll(
        async () =>
          (await page.locator('#completion-card').isVisible())
          || (await page.locator('#plan-moves .plan-turn.is-next').isVisible()),
        { timeout: 10000 },
      ).toBe(true);
    }

    await expect(page.locator('#completion-card')).toBeVisible();
    await expect(page.locator('#coach-plan')).toBeHidden();
    await expect(page.locator('#coach-alt')).toBeHidden();
    await expect(page.locator('#coach-demo')).toBeDisabled();
    await expect(page.locator('#key-hint')).toHaveText('Hoàn tất');

    // Undo from completion returns to the pre-final step with live plan restored.
    await page.locator('#undo').click();
    await expect(page.locator('#completion-card')).toBeHidden();
    await waitForCoachPlan(page);
    expect(errors).toEqual([]);
  });

  test('Try Solo mid-algorithm never shows hanging replanning text, and Restart/New Scramble preserve Try Solo', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

    await seedDeterministicRng(page, 202);
    await page.goto('/learn.html?lesson=oll&lang=vi');
    await waitForCoachPlan(page);

    // Select a deterministic OLL corner case (Sune) so the first non-U move always opens F2L.
    await page.locator('#oll-corner-cases').getByRole('button', { name: 'Sune', exact: true }).click();
    await waitForCoachPlan(page);

    // Step into the middle of the OLL trigger so F2L is temporarily open.
    let next = (await page.locator('#plan-moves .plan-turn.is-next').innerText()).trim();
    if (/^U/.test(next)) {
      await pressNotation(page, next);
      await waitForCoachPlan(page);
      next = (await page.locator('#plan-moves .plan-turn.is-next').innerText()).trim();
    }
    await pressNotation(page, next);

    // Switch to Try Solo mid-algorithm: must seal hints and never display hanging "Đang tính lại..."
    await page.locator('#level-0').click();
    await expect(page.locator('#level-0')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#coach-plan')).toBeHidden();
    await expect(page.locator('#coach-alt')).toBeHidden();
    await expect(page.locator('#peek')).toBeHidden();
    await expect(page.locator('#key-hint')).toHaveText('Tự thử');
    await expect(page.locator('#coach-status')).not.toContainText(/Đang tính lại|Đang tính đường giải/i);
    await expect(page.locator('#oll-section button[aria-pressed="true"]')).toHaveCount(0);

    // Restart while in Try Solo must keep Try Solo (never flip back to Show Moves).
    await page.locator('#restart').click();
    await expect(page.locator('#level-0')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#level-2')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#coach-plan')).toBeHidden();
    await expect(page.locator('#key-hint')).toHaveText('Tự thử');

    // New Scramble while in Try Solo must also preserve Try Solo.
    await page.locator('#new-scramble').click();
    await expect(page.locator('#level-0')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#coach-plan')).toBeHidden();

    // Quick Spot Piece -> Try Solo switch must never stick on "Đang tính đường giải…".
    await page.locator('#level-1').click();
    await page.locator('#level-0').click();
    await expect(page.locator('#level-0')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#coach-status')).not.toContainText(/Đang tính đường giải/i);
    expect(errors).toEqual([]);
  });

  test('Cách khác + Demo restore state, recovery unblocks cleanly, reload & clear-progress work, and mobile fits cleanly', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

    await seedDeterministicRng(page, 303);

    // 1. F2L-Four: deterministic scramble -> Cách khác + Demo -> stop Demo preserves exact alternative route.
    await page.goto('/learn.html?lesson=f2l-four&lang=vi');
    await waitForCoachPlan(page);
    await expect(page.locator('#coach-alt')).toBeVisible();
    await page.locator('#coach-alt').click();
    await expect(page.locator('#coach-alt')).toContainText('(2/');
    const altMovesBefore = await page.locator('#plan-moves .plan-row').first().innerText();
    await page.locator('#coach-demo').click();
    await expect(page.locator('#coach-demo')).toHaveAttribute('data-running', 'true');
    await page.locator('#coach-demo').click();
    await expect(page.locator('#coach-demo')).toHaveAttribute('data-running', 'false');
    await expect(page.locator('#plan-moves .plan-row').first()).toHaveText(altMovesBefore);

    // 2. Deterministic OLL case (Sune): wrong L move always breaks left F2L slot -> recovery L' unblocks cleanly.
    await page.goto('/learn.html?lesson=oll&lang=vi');
    await waitForCoachPlan(page);
    await page.locator('#oll-corner-cases').getByRole('button', { name: 'Sune', exact: true }).click();
    await waitForCoachPlan(page);
    await pressNotation(page, 'L');
    await expect(page.locator('#plan-moves .plan-row').first()).toHaveAttribute('data-recovery', 'true');
    const recMove = (await page.locator('#plan-moves .plan-turn.is-next').innerText()).trim();
    await pressNotation(page, recMove);
    await expect(page.locator('#plan-moves .plan-row').first()).toHaveAttribute('data-recovery', 'false');
    await waitForCoachPlan(page);

    // 3. Reload mid-CFOP preserves scramble & real moves; Clear Progress + reload does not resurrect old session.
    await page.goto('/learn.html?lesson=cfop&lang=vi');
    await waitForCoachPlan(page);
    const scramble = (await page.locator('#scramble-display').innerText()).trim();
    const firstTurn = (await page.locator('#plan-moves .plan-turn.is-next').innerText()).trim();
    await pressNotation(page, firstTurn);
    await expect(page.locator('#undo')).toBeVisible();
    await page.reload();
    await waitForCoachPlan(page);
    await expect(page.locator('#scramble-display')).toHaveText(scramble);
    await expect(page.locator('#undo')).toBeVisible();

    await page.locator('#hub-summary').click();
    await page.locator('#coach-clear-progress').click();
    await expect(page.locator('#coach-storage-notice')).toContainText('Đã xóa tiến độ');
    await page.reload();
    await waitForCoachPlan(page);
    await expect(page.locator('#undo')).toBeHidden();

    // 4. Narrow mobile 390x844 has zero horizontal overflow.
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('switches routes seamlessly in real Worker on PLL and loads all 6 modes cleanly on desktop & mobile', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

    await seedDeterministicRng(page, 404);

    // 1. PLL: switch seamlessly from alt (2/N) back to original (1/N) by playing original moves directly, then Undo.
    await page.goto('/learn.html?lesson=pll&lang=vi');
    await waitForCoachPlan(page);
    const readTurns = () => page.locator('#plan-moves .plan-turn').allInnerTexts();
    const origTurns = (await readTurns()).map(s => s.trim());
    expect(origTurns.length).toBeGreaterThan(0);

    await expect(page.locator('#coach-alt')).toBeVisible();
    await page.locator('#coach-alt').click();
    await expect(page.locator('#coach-alt')).toContainText('(2/');
    const altTurns = (await readTurns()).map(s => s.trim());

    let divergeAt = 0;
    while (divergeAt < origTurns.length && origTurns[divergeAt] === altTurns[divergeAt]) divergeAt++;
    expect(divergeAt).toBeLessThan(origTurns.length);

    for (let i = 0; i <= divergeAt; i++) {
      await pressNotation(page, origTurns[i]!);
    }
    await waitForCoachPlan(page);
    await expect(page.locator('#plan-moves .plan-row').first()).toHaveAttribute('data-recovery', 'false');
    if (divergeAt + 1 < origTurns.length) {
      await expect(page.locator('#plan-moves .plan-turn.is-next')).toHaveText(origTurns[divergeAt + 1]!);
    }

    // Undo all played moves back to the start -> restores clean state with no errors.
    for (let i = 0; i <= divergeAt; i++) {
      await page.locator('#undo').click();
    }
    await expect(page.locator('#undo')).toBeHidden();
    await waitForCoachPlan(page);

    // 2. Smoke-check all 6 modes on desktop (1280x800) and narrow mobile (390x844).
    const modes = ['cross', 'f2l', 'f2l-four', 'oll', 'pll', 'cfop'] as const;
    for (const mode of modes) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`/learn.html?lesson=${mode}&lang=vi`);
      await waitForCoachPlan(page);
      await page.setViewportSize({ width: 390, height: 844 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        `${mode} mobile overflow`,
      ).toBe(true);
    }
    expect(errors).toEqual([]);
  });

  test('opt-in shorter route on real F2L-Four seed 3010: compact VI/EN UI, zero layout shift, toggle back, sealed in Try Solo/Spot Piece, and clears after Demo', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

    // Exact deterministic F2L-Four seed 3010 scramble (no wall-clock cross budget, 100% reproducible on any CPU).
    const seed3010Scramble = [
      'L', "D'", "L'", 'D', "R'", "D'", 'R', 'D', "L'", "D'", 'L', 'D2',
      'R', 'D2', "R'", 'D2', "R'", 'D2', 'R', 'D2', "L'", "D'", 'L', 'D', 'z2',
    ];

    await page.addInitScript((scramble: string[]) => {
      sessionStorage.setItem('rubik.coach.handoff.v1', JSON.stringify({
        version: 1,
        sessionId: 'live:e2e-seed-3010',
        scrambleMoves: scramble,
        userMoves: [],
      }));
    }, seed3010Scramble);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/learn.html?lesson=f2l-four&lang=vi');
    await waitForCoachPlan(page);
    await expect(page.locator('#coach-shorter')).toBeHidden();

    // Diverge with U (triggers immediate pool switch to 23-move route + background refine finding a 20-move route).
    await pressNotation(page, 'U');
    const beforeNext = (await page.locator('#plan-moves .plan-turn.is-next').innerText()).trim();
    const undoBefore = await page.locator('#undo').evaluate(el => Math.round(el.getBoundingClientRect().top));
    const level2Before = await page.locator('#level-2').evaluate(el => Math.round(el.getBoundingClientRect().top));

    // Wait for opt-in button to appear without altering the learner's upcoming move!
    const shorterBtn = page.locator('#coach-shorter');
    await expect(shorterBtn).toBeVisible({ timeout: 15000 });
    await expect(shorterBtn).toHaveText('Ngắn hơn 3 nước');
    await expect(shorterBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#plan-moves .plan-turn.is-next')).toHaveText(beforeNext);

    // Active controls must not shift vertically when the opt-in button appears.
    const undoAfter = await page.locator('#undo').evaluate(el => Math.round(el.getBoundingClientRect().top));
    const level2After = await page.locator('#level-2').evaluate(el => Math.round(el.getBoundingClientRect().top));
    expect(Math.abs(undoAfter - undoBefore)).toBeLessThanOrEqual(1);
    expect(Math.abs(level2After - level2Before)).toBeLessThanOrEqual(1);

    // Sealed in Try Solo (level-0) and Spot Piece (level-1), restored in Show Moves (level-2).
    await page.locator('#level-0').click();
    await expect(shorterBtn).toBeHidden();
    await page.locator('#level-1').click();
    await expect(shorterBtn).toBeHidden();
    await page.locator('#level-2').click();
    await expect(shorterBtn).toBeVisible();

    // Opt in -> route switches cleanly, upcoming move & button label update; toggle back restores exact previous route.
    const prevKeyHint = (await page.locator('#key-hint').innerText()).trim();
    await shorterBtn.click();
    await expect(shorterBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(shorterBtn).toHaveText('Quay lại đường trước');
    const optedNext = (await page.locator('#plan-moves .plan-turn.is-next').innerText()).trim();
    expect(optedNext).not.toBe(beforeNext);
    await expect(page.locator('#key-hint')).not.toHaveText(prevKeyHint);

    await shorterBtn.click();
    await expect(shorterBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(shorterBtn).toHaveText('Ngắn hơn 3 nước');
    await expect(page.locator('#plan-moves .plan-turn.is-next')).toHaveText(beforeNext);
    await expect(page.locator('#key-hint')).toHaveText(prevKeyHint);

    // Verify EN translation & mobile 390x844 layout (zero horizontal overflow).
    await page.locator('#coach-lang').click();
    await expect(shorterBtn).toHaveText('3 moves shorter');
    await shorterBtn.click();
    await expect(shorterBtn).toHaveText('Back to previous');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    // Starting and stopping Demo keeps the chosen shorter route and clears any stale offer.
    await page.locator('#coach-demo').click();
    await expect(shorterBtn).toBeHidden();
    await expect(page.locator('#coach-demo')).toHaveAttribute('data-running', 'true');
    await page.locator('#coach-demo').click();
    await expect(page.locator('#coach-demo')).toHaveAttribute('data-running', 'false');
    await expect(shorterBtn).toBeHidden();
    await expect(page.locator('#plan-moves .plan-turn.is-next')).toHaveText(optedNext);

    expect(errors).toEqual([]);
  });

  test('switches cleanly across all 3 CFOP profiles (Standard, X-Cross + ZBLL, XX-Cross + 1LLL) on the same EO-solved LL cube, preserves reload/Try Solo/New Scramble, and fits desktop + mobile', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

    // Real EO-solved ZBLL/1LLL cube state (white-down z2 first, then invert of Niklas R U' L' U R' U' L).
    const coll1lllScramble = ['z2', "L'", 'U', 'R', "U'", 'L', 'U', "R'"];

    await page.addInitScript((scramble: string[]) => {
      if (!sessionStorage.getItem('rubik.e2e.seeded.profiles')) {
        sessionStorage.setItem('rubik.e2e.seeded.profiles', '1');
        sessionStorage.setItem('rubik.coach.handoff.v1', JSON.stringify({
          version: 1,
          sessionId: 'live:e2e-cfop-profiles',
          scrambleMoves: scramble,
          userMoves: [],
        }));
      }
    }, coll1lllScramble);

    // 1. Default legacy link ?lesson=cfop -> CFOP Standard (2-look OLL -> 2-look PLL, never ZBLL or 1LLL)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/learn.html?lesson=cfop&lang=vi');
    await waitForCoachPlan(page);

    await expect(page.locator('#lesson-heading')).toHaveText('CFOP · Thường');
    await expect(page.locator('#lesson-subtitle')).toBeVisible();
    await expect(page.locator('#lesson-subtitle')).toContainText('Cross → F2L → OLL 2 bước → PLL 2 bước');
    await expect(page.locator('#plan-moves')).not.toContainText('1LLL');
    await expect(page.locator('#plan-moves')).not.toContainText('ZBLL');
    await expect(page.locator('#plan-moves')).not.toContainText('PLL một lượt');

    // Verify all 3 CFOP profiles sit adjacent in Learning Hub
    await page.locator('#hub-summary').click();
    const hubStd = page.locator('#hub-tracks button').filter({ hasText: 'CFOP · Thường' });
    const hubX = page.locator('#hub-tracks button').filter({ hasText: 'X-Cross + ZBLL' });
    const hubXX = page.locator('#hub-tracks button').filter({ hasText: 'XX-Cross + 1LLL' });
    await expect(hubStd).toHaveAttribute('aria-current', 'page');
    await expect(hubX).toContainText('ZBLL');
    await expect(hubX).not.toContainText('2LLL');
    await expect(hubXX).toContainText('1LLL');

    // 2. Switch to CFOP Advanced: X-Cross + ZBLL on the SAME EO-solved cube -> 1-row ZBLL (never 1LLL or 2LLL label)
    await hubX.click();
    await waitForCoachPlan(page);
    expect(page.url()).toContain('lesson=cfop-xcross');
    await expect(page.locator('#lesson-heading')).toHaveText('CFOP Nâng cao · X-Cross + ZBLL');
    await expect(page.locator('#lesson-subtitle')).toContainText('ZBLL:');
    await expect(page.locator('#plan-moves')).toContainText('ZBLL');
    await expect(page.locator('#plan-moves')).not.toContainText('1LLL');
    expect(await page.locator('#plan-moves .plan-row').count()).toBe(1);

    // Reload must restore X-Cross + ZBLL without falling back to standard
    await page.reload();
    await waitForCoachPlan(page);
    expect(page.url()).toContain('lesson=cfop-xcross');
    await expect(page.locator('#lesson-heading')).toHaveText('CFOP Nâng cao · X-Cross + ZBLL');
    await expect(page.locator('#plan-moves')).toContainText('ZBLL');
    await expect(page.locator('#plan-moves')).not.toContainText('1LLL');

    // EN toggle & narrow mobile 390x844 layout check on X-Cross + ZBLL (zero horizontal overflow)
    await page.locator('#coach-lang').click();
    await expect(page.locator('#lesson-heading')).toHaveText('Advanced CFOP · X-Cross + ZBLL');
    await expect(page.locator('#lesson-subtitle')).toContainText('ZBLL:');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.locator('#coach-lang').click();
    await page.setViewportSize({ width: 1280, height: 800 });

    // 3. Switch to CFOP Advanced: XX-Cross + 1LLL on the SAME cube -> immediately finds 1LLL in 1 row!
    await page.locator('#hub-summary').click();
    await hubXX.click();
    await waitForCoachPlan(page);
    expect(page.url()).toContain('lesson=cfop-xxcross');
    await expect(page.locator('#lesson-heading')).toHaveText('CFOP Nâng cao · XX-Cross + 1LLL');
    await expect(page.locator('#lesson-subtitle')).toContainText('1LLL');
    await expect(page.locator('#plan-moves')).toContainText('1LLL');
    await expect(page.locator('#plan-moves')).not.toContainText('ZBLL');
    expect(await page.locator('#plan-moves .plan-row').count()).toBe(1);

    // Try Solo seals plan; returning to Show Moves restores it
    await page.locator('#level-0').click();
    await expect(page.locator('#coach-plan')).toBeHidden();
    await page.locator('#level-2').click();
    await expect(page.locator('#coach-plan')).toBeVisible();

    // New Scramble keeps the active XX-Cross + 1LLL profile
    await page.locator('#new-scramble').click();
    await waitForCoachPlan(page);
    expect(page.url()).toContain('lesson=cfop-xxcross');
    await expect(page.locator('#lesson-heading')).toHaveText('CFOP Nâng cao · XX-Cross + 1LLL');

    // EN toggle + narrow mobile 390x844 layout check (zero horizontal overflow)
    await page.locator('#coach-lang').click();
    await expect(page.locator('#lesson-heading')).toHaveText('Advanced CFOP · XX-Cross + 1LLL');
    await expect(page.locator('#lesson-subtitle')).toContainText('1LLL');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    expect(errors).toEqual([]);
  });
});
