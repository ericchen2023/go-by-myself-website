import { expect, test } from '@playwright/test';

test('the film stays idle until requested and supports chapters and captions', async ({ page }) => {
  const media = [];
  page.on('request', (request) => {
    if (request.url().endsWith('.mp4')) media.push(request.url());
  });
  await page.goto('/?site=huachuang#film');
  await expect(page.locator('.film-cover')).toBeInViewport();
  await expect(page.locator('.film-cover img')).toHaveJSProperty('naturalWidth', 1280);
  expect(media).toHaveLength(0);

  const chapter = page.getByRole('button', { name: /追蹤車輛到側門/ });
  await chapter.focus();
  await page.keyboard.press('Enter');
  const video = page.locator('#film video');
  await expect(video).toBeFocused();
  await expect(video).toHaveJSProperty('paused', false);
  await expect(chapter).toHaveAttribute('aria-current', 'step');
  await expect(video).toHaveJSProperty('duration', 85);
  // A home redraw must keep the playing element, including its position.
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
  await expect(video).toHaveJSProperty('paused', false);
  await expect(chapter).toHaveAttribute('aria-current', 'step');
  await video.evaluate((node) => {
    const player = /** @type {HTMLVideoElement} */ (node);
    player.pause();
    player.textTracks[0].mode = 'showing';
  });
  await expect.poll(() => video.evaluate((node) =>
    /** @type {HTMLVideoElement} */ (node).textTracks[0].activeCues?.length
  )).toBe(1);
  await page.locator('.film-chapters button').first().click();
  await expect(page.locator('.film-chapters button').first()).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('.site-picker [aria-pressed="true"]')).toContainText('花創展場');
});

test('hero playback can recover from an unavailable film', async ({ page }) => {
  await page.route('**/media/huachuang.mp4', (route) => route.fulfill({ status: 503 }));
  await page.goto('/');
  await page.getByRole('button', { name: /觀看影片/ }).click();
  await expect(page.getByRole('link', { name: '下載影片' })).toBeVisible();
  await page.unroute('**/media/huachuang.mp4');
  await page.locator('.film-cover').click();
  await expect(page.locator('#film video')).toHaveJSProperty('paused', false);
  await expect(page.locator('.film-notice')).toBeEmpty();
});
