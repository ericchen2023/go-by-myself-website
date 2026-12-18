import { expect, test } from '@playwright/test';

test('canonical SVG geometry supports path length and point projection', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '進入展示流程' }).click();
  const geometry = await page.locator('.route-edge').evaluateAll((paths) => paths.map((path) => {
    const geometryPath = /** @type {SVGPathElement} */ (path);
    const length = geometryPath.getTotalLength();
    return [0, 0.25, 0.5, 0.75, 1].map((progress) => {
      const point = geometryPath.getPointAtLength(length * progress);
      return { progress, x: point.x, y: point.y, finite: Number.isFinite(point.x) && Number.isFinite(point.y) };
    });
  }));
  expect(geometry.flat().every((point) => point.finite)).toBe(true);
  await expect(page.locator('.map-stop')).toHaveCount(4);
  await expect(page.locator('.origin-capsule')).toHaveCount(0);
  await expect(page.locator('.stop-approach')).toHaveCount(2);
  const stopDistances = await page.locator('.route-map').evaluate((svg) => {
    const paths = [...svg.querySelectorAll('.route-edge, .stop-approach')];
    return [...svg.querySelectorAll('.map-stop')].map((stop) => {
      const matrix = /** @type {SVGGElement} */ (stop).transform.baseVal.consolidate()?.matrix;
      const location = { x: matrix?.e ?? Number.NaN, y: matrix?.f ?? Number.NaN };
      let closest = Number.POSITIVE_INFINITY;
      for (const path of paths) {
        const route = /** @type {SVGPathElement} */ (path);
        const length = route.getTotalLength();
        for (let index = 0; index <= 1000; index += 1) {
          const point = route.getPointAtLength(length * index / 1000);
          closest = Math.min(closest, Math.hypot(location.x - point.x, location.y - point.y));
        }
      }
      return closest;
    });
  });
  expect(stopDistances.every((distance) => distance <= 1.5)).toBe(true);
  const visibleMapText = await page.locator('.route-map text').allTextContents();
  expect(visibleMapText).not.toContain('P');
  expect(visibleMapText).not.toContain('HSS');
  expect(visibleMapText).not.toContain('LIBRARY');
  expect(visibleMapText).not.toContain('ADMIN');
});

test('vehicle marker advances along the active canonical route', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '進入展示流程' }).click();
  await page.locator('input[name="pickup-location"][value="LIBRARY"]').check();
  await page.getByRole('button', { name: '繼續填寫投遞資料' }).click();
  await page.locator('input[name="dropoff-location"][value="ADMIN"]').check();
  await page.getByLabel('收件人姓名').fill('展示收件人');
  await page.getByLabel('台灣手機號碼').fill('0912345678');
  // 取件碼寄到這個信箱，所以它現在是必填。
  await page.getByLabel('Email', { exact: true }).fill('recipient@example.com');
  await page.getByRole('button', { name: '檢查並前往確認' }).click();
  await page.getByRole('button', { name: '確認投遞' }).click();
  await page.getByRole('button', { name: '呼叫車輛' }).click();

  const marker = page.locator('.vehicle-marker');
  await expect(marker).toBeVisible();
  const arrowOffset = await page.locator('.journey-motion-path').evaluate((path) => {
    const line = /** @type {SVGPathElement} */ (path);
    const midpoint = line.getPointAtLength(line.getTotalLength() * .65);
    const arrow = /** @type {SVGPathElement} */ (document.querySelector('.route-arrow'));
    const point = arrow.transform.baseVal.consolidate().matrix;
    return Math.hypot(point.e - midpoint.x, point.f - midpoint.y);
  });
  expect(arrowOffset).toBeLessThan(1);
  const firstTransform = await marker.getAttribute('transform');
  await page.waitForTimeout(450);
  const nextTransform = await page.locator('.vehicle-marker').getAttribute('transform');
  expect(nextTransform).not.toBe(firstTransform);
  const distanceFromJourney = await page.locator('.journey-motion-path').evaluate((path, transform) => {
    const geometryPath = /** @type {SVGPathElement} */ (path);
    const match = String(transform).match(/translate\(([-.\d]+) ([-.\d]+)\)/);
    if (!match) return Number.POSITIVE_INFINITY;
    const markerPoint = { x: Number(match[1]), y: Number(match[2]) };
    const length = geometryPath.getTotalLength();
    let closest = Number.POSITIVE_INFINITY;
    for (let index = 0; index <= 1000; index += 1) {
      const point = geometryPath.getPointAtLength(length * index / 1000);
      closest = Math.min(closest, Math.hypot(markerPoint.x - point.x, markerPoint.y - point.y));
    }
    return closest;
  }, nextTransform);
  expect(distanceFromJourney).toBeLessThanOrEqual(1.5);
  const activeEdges = page.locator('.route-edge.is-active');
  expect(await activeEdges.count()).toBe(2);
  // The whole corridor stays drawn, with only the journey's edges highlighted.
  // Hiding the rest left stops attached to nothing and read as a broken map.
  await expect(page.locator('.route-edge')).toHaveCount(3);
  // 站點則相反：狀態頁只留這筆投遞的放件與收件地點。中途經過的兩站在這裡沒有
  // 作用，而它們的引道短線只屬於那兩站，所以也一起消失。
  await expect(page.locator('.map-stop')).toHaveCount(2);
  await expect(page.locator('.stop-approach')).toHaveCount(0);
  expect(await activeEdges.first().evaluate((path) => getComputedStyle(path).stroke)).not.toBe('none');
  await expect(page.locator('.journey-segment--remaining')).not.toHaveCount(0);
  await expect(page.locator('.journey-segment--traveled')).not.toHaveCount(0);
  await expect(page.locator('.status-actions')).not.toContainText('null');
});
