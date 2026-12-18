import { expect } from '@playwright/test';

/** @param {import('@playwright/test').Page} page @param {'大門'|'側門'} from */
export async function expectLeftRoute(page, from) {
  // The linked SVG artwork loads independently of the route geometry.
  await expect(page.locator('.map-hall')).toBeVisible();
  const { clearance, descending } = await page.locator('.journey-motion-path').evaluate((path) => {
    if (!(path instanceof SVGPathElement)) throw new Error('Missing Huachuang route');
    const hall = path.ownerSVGElement.querySelector('.map-hall').getBoundingClientRect();
    const length = path.getTotalLength();
    const middle = path.getPointAtLength(length / 2).matrixTransform(path.getScreenCTM());
    return {
      clearance: hall.left - middle.x,
      descending: path.getPointAtLength(0).y < path.getPointAtLength(length).y
    };
  });
  expect(clearance).toBeGreaterThan(0);
  expect(descending).toBe(from === '大門');
}
