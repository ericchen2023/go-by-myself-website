import { expect } from '@playwright/test';

/** @param {import('@playwright/test').Page} page @param {'大門'|'側門'} from */
export async function expectLeftRoute(page, from) {
  // Telemetry replaces the SVG. Resolve and measure the current path in one browser task.
  await expect.poll(() => page.evaluate(() => {
    const path = document.querySelector('.journey-motion-path');
    if (!(path instanceof SVGPathElement)) return null;
    const hall = path.ownerSVGElement.querySelector('.map-hall').getBoundingClientRect();
    if (!hall.width || !hall.height) return null;
    const length = path.getTotalLength();
    const middle = path.getPointAtLength(length / 2).matrixTransform(path.getScreenCTM());
    return {
      leftOfHall: middle.x < hall.left,
      descending: path.getPointAtLength(0).y < path.getPointAtLength(length).y
    };
  })).toEqual({ leftOfHall: true, descending: from === '大門' });
}
