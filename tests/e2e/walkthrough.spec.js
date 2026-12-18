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
  await page.route('**/media/overview.mp4', (route) => route.fulfill({ status: 503 }));
  await page.goto('/');
  await page.getByRole('button', { name: /觀看影片/ }).click();
  await expect(page.getByRole('link', { name: '下載影片' })).toBeVisible();
  await page.unroute('**/media/overview.mp4');
  await page.locator('.film-cover').click();
  await expect(page.locator('#film video')).toHaveJSProperty('paused', false);
  await expect(page.locator('.film-notice')).toBeEmpty();
});

test('each film has its own link, captions and chapters without competing downloads', async ({ page }) => {
  const requests = [];
  page.on('request', (request) => {
    if (request.url().endsWith('.mp4')) requests.push(request.url());
  });
  await page.goto('/?site=campus#overview');
  const gallery = page.locator('#film');
  const overview = gallery.getByRole('button', { name: /專題介紹/, pressed: true });
  const flow = gallery.getByRole('button', { name: /流程展示/, pressed: false });
  await expect(overview).toBeInViewport();
  await expect(gallery.locator('.film-chapters button')).toHaveCount(6);
  await expect(gallery.locator('.film-cover img')).toHaveJSProperty('naturalWidth', 1280);
  expect(requests).toHaveLength(0);
  await gallery.getByRole('button', { name: /地圖更新與開鎖取件/ }).click();
  const player = gallery.locator('video');
  await expect(player).toHaveJSProperty('duration', 238);
  await expect(player).toHaveJSProperty('paused', false);
  await expect(gallery.locator('[aria-current]')).toContainText('02:52');
  await expect.poll(() => player.evaluate((v) => {
    const track = /** @type {HTMLVideoElement} */ (v).textTracks[0];
    return [track.mode, track.cues?.length];
  })).toEqual(['showing', 81]);
  const previous = await player.elementHandle();
  await flow.press('Enter');
  await expect(page).toHaveURL(/site=campus#film$/);
  await expect(player).toHaveCount(0);
  await expect.poll(() => previous.evaluate((v) => /** @type {HTMLVideoElement} */ (v).paused)).toBe(true);
  await expect(gallery.locator('.film-chapters button')).toHaveCount(4);
  expect(requests.every((url) => url.endsWith('/overview.mp4'))).toBe(true);
  await gallery.locator('.film-cover').click();
  await expect(player).toHaveJSProperty('duration', 85);
  await expect(player).toHaveJSProperty('paused', false);
  await gallery.getByRole('button', { name: /專題介紹/, pressed: false }).click();
  await expect(page).toHaveURL(/site=campus#overview$/);
  await expect(player).toHaveCount(0);
  await expect(overview).toBeFocused();
  await expect(gallery.locator('[aria-current]')).toHaveCount(0);
  await page.reload();
  await expect(overview).toBeInViewport();
  await expect(player).toHaveCount(0);
});
