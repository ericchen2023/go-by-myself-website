import { expect, test } from '@playwright/test';
import { expectLeftRoute } from './huachuang-route.js';

test.describe('protected production-shaped staging', () => {
  test.skip(!process.env.E2E_BASE_URL, 'E2E_BASE_URL is required for hosted staging checks');

  test('serves health and the production shell through deployment protection', async ({ page, request }) => {
    const health = await request.get('/health.json');
    expect(health.ok()).toBe(true);
    await expect(health.json()).resolves.toMatchObject({ status: 'ok' });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: '自走車定點投遞' })).toBeVisible();
    await expect(page.locator('.site-header .project-mark')).toBeVisible();
    await expect(page.locator('.hero-title-en')).toHaveText('GoByMyself');
    await expect(page.locator('.preview-vehicle .vehicle-wheel')).toHaveCount(4);
    await expect(page.locator('body')).not.toContainText(/NDHU|東華|Dong\s*Hwa/i);
    await expect(page.getByRole('button', { name: '使用 Google 帳號登入' })).toBeEnabled();
    await expect(page.getByText('整合測試環境使用獨立資料庫與受信任控制服務').first()).toBeVisible();
    await expect(page.getByRole('button', { name: '進入展示流程' })).toHaveCount(0);

    await page.getByRole('button', { name: /花創展場/ }).click();
    await expectLeftRoute(page, '大門');
    await page.getByRole('button', { name: '反向' }).click();
    await expectLeftRoute(page, '側門');

    await page.getByRole('button', { name: /觀看影片/ }).click();
    const gallery = page.locator('#film');
    await expect(gallery.locator('video')).toHaveJSProperty('duration', 238);
    await expect(gallery.locator('video')).toHaveJSProperty('paused', false);
    await gallery.getByRole('button', { name: '流程展示', exact: false, pressed: false }).click();
    await gallery.locator('.film-cover').click();
    await expect(gallery.locator('video')).toHaveJSProperty('duration', 85);
    await expect(page.locator('#film video')).toHaveJSProperty('paused', false);
    await expect(page.getByRole('button', { name: '使用 Google 帳號登入' })).toBeEnabled();
  });
});
