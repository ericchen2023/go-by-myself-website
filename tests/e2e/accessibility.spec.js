import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

for (const route of ['/', '/privacy', '/support']) {
  test(`axe baseline has no serious or critical violations on ${route}`, async ({ page }) => {
    await page.goto(route);
    const results = await new AxeBuilder({ page }).analyze();
    const violations = results.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact ?? ''));
    expect(violations).toEqual([]);
  });
}

test('keyboard can select a map stop and continue', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '進入展示流程' }).click();
  const firstMapStop = page.locator('.map-stop[tabindex="0"]');
  await firstMapStop.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.location-option.is-linked')).toHaveCount(1);
  await expect(page.locator('.location-option.is-linked input')).toHaveValue('HSS2');
  await expect(page.getByRole('button', { name: '繼續填寫投遞資料' })).toBeDisabled();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: '繼續填寫投遞資料' })).toBeEnabled();
});

test('hover previews a matching station without changing the selection', async ({ page }) => {
  await page.goto('/?site=huachuang');
  await page.getByRole('button', { name: '進入展示流程' }).click();
  await page.locator('label[for="pickup-location-MAIN_GATE"]').hover();
  await expect(page.locator('.map-stop.is-linked')).toHaveAttribute('data-location-code', 'MAIN_GATE');
  await page.locator('.map-stop[data-location-code="SIDE_GATE"]').hover();
  await expect(page.locator('.location-option.is-linked input')).toHaveValue('SIDE_GATE');
  await expect(page.locator('.map-stop.is-linked')).toHaveCount(0);
  await expect(page.locator('.location-option input:checked')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '繼續填寫投遞資料' })).toBeDisabled();
});

test('page has no horizontal overflow at required narrow widths', async ({ page }) => {
  for (const width of [320, 375, 390, 768, 901, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client + 1);
    await expect(page.locator('#home-title')).toHaveAccessibleName(/自走車定點投遞\s*GoByMyself/);
    const lettering = page.locator('.hero-title-en');
    await expect(lettering.locator('.wordmark-arrow')).toBeVisible({ visible: width > 900 });
    await expect.poll(() => lettering.evaluate((title) => {
      const box = title.getBoundingClientRect();
      const words = [...title.querySelectorAll('.wordmark-go, .wordmark-by, .wordmark-myself')]
        .map((word) => word.getBoundingClientRect());
      return words.length === 3 && words.every((word) =>
        word.height >= 32 && word.left >= box.left - 1 && word.right <= box.right + 1
        && word.top >= box.top - 1 && word.bottom <= box.bottom + 1)
        && words[0].right < words[1].left
        && (matchMedia('(min-width: 901px)').matches
          ? words[2].top >= words[1].bottom
          : words[2].left > words[1].right && words[2].top === words[0].top);
    })).toBe(true);
  }
});
