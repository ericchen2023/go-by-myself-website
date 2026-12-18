import { el, PROJECT_NAME } from './dom.js';

// Custom lettering on a 100-unit grid. Shared baseline at 75, descenders down to 96.
const go = [
  'M74 35v5c0 22-15 36-36 36C16 76 0 60 0 39S16 2 38 2c18 0 31 10 35 25H53c-3-6-8-9-15-9-12 0-20 9-20 21s8 21 20 21c9 0 15-4 17-11H36V35Z',
  'M108 20c17 0 29 12 29 28s-12 28-29 28-29-12-29-28 12-28 29-28Zm0 15c-7 0-12 5-12 13s5 13 12 13 12-5 12-13-5-13-12-13Z'
];
const y = 'h18l12 33 11-33h18l-23 58q-6 17-24 17h-7V81h7q7 0 9-6Z';
const by = [
  'M0 3h34c16 0 25 7 25 19 0 7-4 12-10 15 8 2 13 9 13 17 0 13-10 21-26 21H0Zm18 15v13h14c6 0 9-2 9-7s-3-6-9-6Zm0 27v15h16q10 0 10-8 0-7-10-7Z',
  'M65 21' + y
];
const myself = [
  'M0 75V3h20l20 35L60 3h20v72H62V32L44 63h-8L18 32v43Z',
  'M85 21' + y,
  'M143 58h16q1 6 10 6c5 0 8-2 8-5 0-8-32-1-32-22 0-10 9-17 23-17 15 0 24 7 25 18h-16q-1-6-9-6c-4 0-7 2-7 4 0 8 33 1 33 22 0 11-10 18-25 18s-25-7-26-18Z',
  'M254 53h-39c1 7 5 10 12 10 5 0 8-2 10-5h16c-3 11-13 18-27 18-16 0-28-11-28-28s12-28 28-28c18 0 30 13 28 33Zm-39-11h22q-2-9-11-9t-11 9Z',
  'M260 3h17v72h-17Z',
  'M291 75V36h-8V21h8c0-13 8-20 23-20h10v14h-8q-8 0-8 6h15v15h-15v39Z'
];

/** @param {string} name @param {number} width @param {string[]} outlines */
function lettering(name, width, outlines) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} 100`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', `wordmark-${name}`);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('fill-rule', 'evenodd');
  path.setAttribute('d', outlines.join(' '));
  svg.append(path);
  return svg;
}

export function wordmark(display = false) {
  return el('span', { className: 'wordmark' },
    el('span', { className: 'sr-only' }, PROJECT_NAME),
    lettering('go', 138, go),
    lettering('by', 124, by),
    display ? lettering('arrow', 72, [
      'M0 33h45L30 18h19l22 22-22 22H30l15-15H0Z',
      'M11 19h12l8 8H11ZM5 53h26l-8 8H5Z'
    ]) : null,
    lettering('myself', 324, myself)
  );
}
