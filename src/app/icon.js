// All glyphs accompany a text label. Keep the set local to both builds.
const strokes = {
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  play: 'M7 4.5 19 12 7 19.5Z',
  back: 'M20 12H4m6-6-6 6 6 6',
  down: 'M12 4v16m-6-6 6 6 6-6',
  chevron: 'm6 9 6 6 6-6',
  check: 'm4 12 5 5L20 6',
  close: 'm6 6 12 12M6 18 18 6',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 2.83c-1 .37-1 1-1 2.17m0 3h.01',
  alert: 'M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3ZM12 9v4m0 4h.01',
  logout: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  replay: 'M3 4v6h6m-6 0a9 9 0 1 1 .8 6',
  box: 'm12 2 9 5v10l-9 5-9-5V7Zm-9 5 9 5 9-5m-9 5v10M7.5 4.5l9 5V14',
  pickup: 'M12 2v11m-4-4 4 4 4-4M6 6H5l-3 9v6h20v-6l-3-9h-1M2 15h6l2 3h4l2-3h6',
  shield: 'M12 2c3 2 6 3 9 3v6c0 5-4 9-9 11-5-2-9-6-9-11V5c3 0 6-1 9-3Zm-4 10 3 3 5-6',
  route: 'M8 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0m0 0h9.5a3.5 3.5 0 1 1 0 7h-11a3.5 3.5 0 0 0 0 7H16m6 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  map: 'M2 6 9 3l6 3 7-3v15l-7 3-6-3-7 3ZM9 3v15m6-12v15',
  robot: 'M5 6h14a3 3 0 0 1 3 3v7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a3 3 0 0 1 3-3Zm4-3h6m-7 8v2m8-2v2M5 18v3h3v-3m8 0v3h3v-3',
  signal: 'M4 19v-2m5 2v-6m5 6V9m5 10V5',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  phone: 'M6 2h12v20H6zm5 17h2',
  mail: 'M2 5h20v14H2zm0 1 10 7L22 6',
  edit: 'm4 15 12-12 5 5L9 20l-6 1Zm9-9 5 5',
  key: 'M14 14a6 6 0 1 0-4-4l-8 8v4h4v-3h3v-3h3Zm2-6h.01',
  unlock: 'M6 10V8a6 6 0 0 1 11.6-2M4 10h16v11H4zm8 4v3',
  hall: 'M2 21V8l5-4 5 4 5-4 5 4v13H2Zm10-13v13M6 12h2m8 0h2M6 16h2m8 0h2',
  campus: 'm2 9 10-5 10 5-10 5L2 9Zm4 2v6q6 5 12 0v-6m4-2v7',
  swap: 'M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zm6 10h4v6h-4z'
};

/** @param {keyof typeof strokes} name */
export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', strokes[name]);
  svg.append(path);
  return svg;
}
