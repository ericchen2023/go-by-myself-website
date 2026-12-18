import { expect, test } from '@playwright/test';
import { expectLeftRoute } from './huachuang-route.js';

async function beginDispatch(page) {
  await page.goto('/');
  await page.getByRole('button', { name: '進入展示流程' }).click();
  await page.locator('input[name="pickup-location"][value="LIBRARY"]').check();
  await page.getByRole('button', { name: '繼續填寫投遞資料' }).click();
  await page.locator('input[name="dropoff-location"][value="ADMIN"]').check();
  await page.getByLabel('收件人姓名').fill('動畫測試收件人');
  await page.getByLabel('台灣手機號碼').fill('0912345678');
  await page.getByLabel('Email').fill('motion.recipient@example.com');
  await page.getByLabel('物品類型').selectOption('document');
  await page.getByRole('button', { name: '檢查並前往確認' }).click();
  await expect(page.getByRole('heading', { name: '確認投遞內容' })).toBeVisible();
  await page.getByRole('button', { name: '確認投遞' }).click();
  await page.getByRole('button', { name: '呼叫車輛' }).click();
}

test('normal motion is deliberate, finite, and follows the live route', async ({ page }) => {
  await page.goto('/');
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(false);
  const previewMotion = page.locator('.preview-vehicle animateMotion');
  const letters = await page.locator('.hero-title-en .wordmark svg').evaluateAll((words) =>
    words.map((word) => {
      const style = getComputedStyle(word);
      return [style.animationName, style.animationIterationCount];
    }));
  expect(letters).toEqual(Array(4).fill(['letter-in', '1']));
  await expect(previewMotion).toHaveAttribute('dur', '4.6s');
  await expect(previewMotion).toHaveAttribute('repeatCount', '1');
  const map = page.locator('#home-route-preview');
  await map.evaluate((svg) => /** @type {SVGSVGElement} */ (svg).setCurrentTime(6));
  await page.getByRole('button', { name: '重播路線' }).click();
  expect(await map.evaluate((svg) => /** @type {SVGSVGElement} */ (svg).getCurrentTime())).toBeLessThan(4.6);

  await beginDispatch(page);
  const mapBox = await page.locator('.status-primary .route-map').boundingBox();
  expect(mapBox?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(await page.evaluate(() => innerHeight));

  const marker = page.locator('.vehicle-marker');
  await expect(marker).toBeVisible();
  await expect(marker).toHaveClass(/is-moving/);
  const firstTransform = await marker.getAttribute('transform');
  await expect.poll(() => marker.getAttribute('transform'), { timeout: 2_000 }).not.toBe(firstTransform);

  const trailError = await page.locator('.status-primary .route-map').evaluate((svg) => {
    const path = /** @type {SVGPathElement} */ (svg.querySelector('.journey-segment--traveled'));
    const marker = /** @type {SVGGElement} */ (svg.querySelector('.vehicle-marker')).transform.baseVal.consolidate().matrix;
    const progress = 1 - Number(path.getAttribute('stroke-dashoffset'));
    const tip = path.getPointAtLength(progress * path.getTotalLength());
    return Math.hypot(tip.x - marker.e, tip.y - marker.f);
  });
  expect(trailError).toBeLessThan(1);
  const routeFlow = page.locator('.journey-segment--flow').first();
  await expect(routeFlow).toBeVisible();
  // The map is replaced at each position update. Resolve and read in the same frame.
  const routeFlowMotion = await page.evaluate(() => {
    const style = getComputedStyle(document.querySelector('.journey-segment--flow'));
    return { name: style.animationName, iterations: style.animationIterationCount };
  });
  expect(routeFlowMotion).toEqual({ name: 'route-flow', iterations: '4' });

  const unsafeTransitions = await page.locator('body *').evaluateAll((elements) => elements.filter((element) => {
    const style = getComputedStyle(element);
    return style.transitionProperty.split(',').map((value) => value.trim()).includes('all')
      && style.transitionDuration.split(',').some((value) => Number.parseFloat(value) > 0);
  }).length);
  expect(unsafeTransitions).toBe(0);
  await expect(page.getByRole('heading', { name: '確認車輛後再開艙' })).toBeVisible({ timeout: 8_000 });
});

test('exhibition preview follows the graph around both corners in either direction', async ({ page }) => {
  await page.goto('/?site=huachuang');
  for (const reverse of [false, true]) {
    if (reverse) await page.getByRole('button', { name: '反向' }).click();
    await expectLeftRoute(page, reverse ? '側門' : '大門');
    const error = await page.locator('#home-route-preview').evaluate((svg) => {
      if (!(svg instanceof SVGSVGElement)) throw new Error('Missing route preview');
      const route = /** @type {SVGPathElement} */ (svg.querySelector('.journey-motion-path'));
      const vehicle = /** @type {SVGGElement} */ (svg.querySelector('.preview-vehicle'));
      svg.pauseAnimations();
      return Math.max(...[0, .2, .4, .6, .8, 1].map((p) => {
        svg.setCurrentTime(p * 4.6);
        const expected = route.getPointAtLength(p * route.getTotalLength());
        const actual = route.getCTM().inverse().multiply(vehicle.getCTM());
        return Math.hypot(expected.x - actual.e, expected.y - actual.f);
      }));
    });
    expect(error).toBeLessThan(1);
  }
});
