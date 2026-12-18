import { el } from '../app/dom.js';
import { icon } from '../app/icon.js';
import hallArtwork from './huachuang.svg';
import { DEFAULT_SITE_ID, SITES, edgesForSite, locationsForSite, nodesForSite, pointAlongEdge, shortestRoute, siteById, siteOfCode } from './route-graph.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const nodeById = new Map(SITES.flatMap((site) => nodesForSite(site.id)).map((node) => [node.id, node]));
const vehicleMotionStates = new Map();

/** @param {string} id */
export function clearVehicleMotionState(id) {
  const state = vehicleMotionStates.get(id);
  if (state?.frameId) globalThis.cancelAnimationFrame?.(state.frameId);
  vehicleMotionStates.delete(id);
}

// The robot contract remains pinned to the surveyed corridor. These offsets
// are presentation-only station approaches, so restoring the two HSS branches
// cannot change segment ids, progress or the v5 checksum.
const STOP_APPROACHES = Object.freeze({
  LIBRARY: Object.freeze({ dx: 0, dy: 0, bendDx: 0, bendDy: 0 }),
  HSS2: Object.freeze({ dx: 48, dy: 82, bendDx: 14, bendDy: 29 }),
  HSS1: Object.freeze({ dx: 44, dy: 88, bendDx: 12, bendDy: 31 }),
  ADMIN: Object.freeze({ dx: 0, dy: 0, bendDx: 0, bendDy: 0 }),
  MAIN_GATE: Object.freeze({ dx: 0, dy: 0, bendDx: 0, bendDy: 0 }),
  SIDE_GATE: Object.freeze({ dx: 0, dy: 0, bendDx: 0, bendDy: 0 })
});

const hallCenter = nodeById.get('MAIN_GATE').x;
const STOP_LABELS = Object.freeze({
  LIBRARY: { x: 128, y: 354, anchor: 'middle' },
  HSS2: { x: 430, y: 570, anchor: 'middle' },
  HSS1: { x: 695, y: 474, anchor: 'middle' },
  ADMIN: { x: 887, y: 94, anchor: 'middle' },
  MAIN_GATE: { x: hallCenter, y: 68, anchor: 'middle' },
  SIDE_GATE: { x: hallCenter, y: 606, anchor: 'middle' }
});

// Decorative context behind the two gates. Only the graph supplies geometry.
/** @param {SVGSVGElement} svg @param {string} siteId */
function appendSiteLandmarks(svg, siteId) {
  if (siteId !== 'huachuang') return;
  const layer = svgElement('g', { class: 'map-landmark', 'aria-hidden': 'true', transform: `translate(${hallCenter} 0)` });
  const label = svgElement('text', { x: 0, y: 455, 'text-anchor': 'middle', class: 'map-landmark__label' });
  label.textContent = siteById(siteId)?.name;
  layer.append(
    svgElement('path', { class: 'map-landmark__wall', d: 'M -55 180 H -288 V 470 H -55 M 55 180 H 288 V 470 H 55' }),
    svgElement('image', { href: hallArtwork, x: -265, y: 185, width: 530, height: 254, class: 'map-hall' }),
    label
  );
  svg.append(layer);
}

/** @param {string} code */
function stopApproach(code) {
  return STOP_APPROACHES[code] ?? STOP_APPROACHES.LIBRARY;
}

/** @param {string} code */
function stopApproachVertices(code) {
  const node = nodeById.get(code);
  const offset = stopApproach(code);
  if (!node) return [];
  if (!offset.dx && !offset.dy) return [[node.x, node.y]];
  return [
    [node.x, node.y],
    [node.x + offset.bendDx, node.y + offset.bendDy],
    [node.x + offset.dx, node.y + offset.dy]
  ];
}

/** @param {string} code */
function stopPoint(code) {
  const point = stopApproachVertices(code).at(-1);
  return point ? { x: point[0], y: point[1] } : null;
}

/** @param {string} name @param {Record<string, string|number>} attributes */
function svgElement(name, attributes = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

/** @param {SVGSVGElement} svg @param {string} id */
function appendMapFoundation(svg, id) {
  const defs = svgElement('defs');
  const gridId = `${id}-map-grid`;
  const shadowId = `${id}-vehicle-shadow`;
  const grid = svgElement('pattern', { id: gridId, width: 42, height: 42, patternUnits: 'userSpaceOnUse' });
  grid.append(svgElement('circle', { cx: 2, cy: 2, r: 1.35, class: 'map-grid-dot' }));
  const shadow = svgElement('filter', { id: shadowId, x: '-60%', y: '-60%', width: '220%', height: '220%' });
  shadow.append(svgElement('feDropShadow', { dx: 0, dy: 5, stdDeviation: 4, 'flood-color': '#042d23', 'flood-opacity': .28 }));
  defs.append(grid, shadow);
  svg.append(
    defs,
    svgElement('rect', { width: 1000, height: 650, class: 'map-paper', 'aria-hidden': 'true' }),
    svgElement('rect', { width: 1000, height: 650, class: 'map-grid', fill: `url(#${gridId})`, 'aria-hidden': 'true' })
  );
}

const edgeById = new Map(SITES.flatMap((site) => edgesForSite(site.id)).map((edge) => [edge.id, edge]));

/** @param {ReadonlyArray<readonly number[]>} vertices */
function toPath(vertices) {
  const [head, ...rest] = vertices;
  return head ? rest.reduce((path, point) => `${path} L ${point[0]} ${point[1]}`, `M ${head[0]} ${head[1]}`) : '';
}

/** @param {{edgeId: string, forward: boolean}} part */
function partVertices(part) {
  const edge = edgeById.get(part.edgeId);
  if (!edge) return /** @type {number[][]} */ ([]);
  const ordered = edge.vertices.map((point) => [point[0], point[1]]);
  return part.forward ? ordered : ordered.reverse();
}

/**
 * @param {Array<{edgeId: string, fromNodeId: string, toNodeId: string, forward: boolean}>} parts
 * @param {number} index
 */
function orientedPartVertices(parts, index) {
  const part = parts[index];
  let vertices = partVertices(part);
  if (!vertices.length) return [];
  if (index === 0) {
    const originApproach = stopApproachVertices(part.fromNodeId);
    if (originApproach.length > 1) vertices = [...originApproach.reverse().slice(0, -1), ...vertices];
  }
  if (index === parts.length - 1) {
    const destinationApproach = stopApproachVertices(part.toNodeId);
    if (destinationApproach.length > 1) vertices = [...vertices, ...destinationApproach.slice(1)];
  }
  return vertices;
}

/** @param {Array<{edgeId: string, fromNodeId: string, toNodeId: string, forward: boolean}>} parts */
function journeyVertices(parts) {
  const journey = [];
  parts.forEach((_part, index) => {
    const vertices = orientedPartVertices(parts, index);
    journey.push(...(journey.length ? vertices.slice(1) : vertices));
  });
  return journey;
}

/** @param {ReadonlyArray<readonly number[]>} vertices */
function polylineLength(vertices) {
  return vertices.slice(1).reduce((length, point, index) => length + Math.hypot(point[0] - vertices[index][0], point[1] - vertices[index][1]), 0);
}

/** @param {{segmentId: string, progress: number}} position */
export function markerPointForPosition(position) {
  const point = pointAlongEdge(position.segmentId, position.progress);
  return point ? { x: point.x, y: point.y } : null;
}

/** @param {{segmentId: string, progress: number}} position */
function markerHeading(position) {
  return pointAlongEdge(position.segmentId, position.progress)?.headingDeg ?? 0;
}

/** @param {SVGSVGElement} svg @param {{segmentId:string,progress:number}} position */
function markerPointFromSvg(svg, position) {
  const path = /** @type {SVGPathElement|undefined} */ ([...svg.querySelectorAll('.route-edge')].find((candidate) => candidate.getAttribute('data-edge-id') === position.segmentId));
  if (path && typeof path.getTotalLength === 'function' && typeof path.getPointAtLength === 'function') {
    const length = path.getTotalLength();
    const point = path.getPointAtLength(length * Math.max(0, Math.min(1, position.progress)));
    if (Number.isFinite(point.x) && Number.isFinite(point.y)) return { x: point.x, y: point.y };
  }
  return markerPointForPosition(position);
}

/** @param {SVGSVGElement} svg @param {Set<string>} activeEdges @param {string} id */
function appendRouteNetwork(svg, activeEdges, id, showWholeNetwork = true, siteId = DEFAULT_SITE_ID) {
  const routeLayer = svgElement('g', { class: 'route-layer', 'aria-hidden': 'true' });
  const siteEdges = edgesForSite(siteId);
  const visibleEdges = showWholeNetwork ? siteEdges : siteEdges.filter((edge) => activeEdges.has(edge.id));
  for (const edge of visibleEdges) {
    routeLayer.append(svgElement('path', {
      d: edge.svgPathD,
      class: activeEdges.has(edge.id) ? 'route-edge-shadow is-active' : 'route-edge-shadow'
    }));
    routeLayer.append(svgElement('path', {
      id: `${id}-${edge.id}`,
      d: edge.svgPathD,
      class: activeEdges.has(edge.id) ? 'route-edge is-active' : 'route-edge',
      'data-edge-id': edge.id
    }));
  }
  svg.append(routeLayer);
}

/** @param {SVGSVGElement} svg */
function appendStopApproaches(svg, shownCodes, siteId = DEFAULT_SITE_ID) {
  const layer = svgElement('g', { class: 'approach-layer', 'aria-hidden': 'true' });
  for (const location of locationsForSite(siteId)) {
    if (shownCodes && !shownCodes.has(location.code)) continue;
    const vertices = stopApproachVertices(location.code);
    if (vertices.length < 2) continue;
    const d = toPath(vertices);
    layer.append(
      svgElement('path', { d, class: 'stop-approach-shadow' }),
      svgElement('path', { d, class: 'stop-approach', 'data-location-code': location.code })
    );
  }
  svg.append(layer);
}

/** @param {SVGSVGElement} svg @param {Array<{edgeId:string,fromNodeId:string,toNodeId:string,forward:boolean,length:number}>} parts @param {{segmentId:string,progress:number}|null|undefined} position */
function appendJourneyRoute(svg, parts, position) {
  if (!parts?.length) return;
  const layer = svgElement('g', { class: 'journey-route', 'aria-hidden': 'true' });
  const motionPath = continuousRoutePath(parts);
  if (motionPath) layer.append(svgElement('path', { d: motionPath, class: 'journey-motion-path', 'data-route-signature': routeSignature(parts) }));
  // One path for the line and the marker so their tips meet even at turns.
  const traveled = progressAlongJourney(parts, position);
  layer.append(
    svgElement('path', { d: motionPath, class: 'journey-segment journey-segment--halo' }),
    svgElement('path', { d: motionPath, class: 'journey-segment journey-segment--remaining' }),
    svgElement('path', { d: motionPath, pathLength: 1, class: 'journey-segment journey-segment--flow', 'stroke-dasharray': '.018 .038' })
  );
  if (traveled > 0) {
    layer.append(svgElement('path', {
      d: motionPath, pathLength: 1, class: 'journey-segment journey-segment--traveled',
      'stroke-dasharray': 1, 'stroke-dashoffset': String(1 - traveled)
    }));
  }
  svg.append(layer);
}

/** @param {SVGSVGElement} svg */
function appendStationLabels(svg, shownCodes, siteId = DEFAULT_SITE_ID) {
  const layer = svgElement('g', { class: 'map-station-labels', 'aria-hidden': 'true' });
  for (const location of locationsForSite(siteId)) {
    if (shownCodes && !shownCodes.has(location.code)) continue;
    const label = STOP_LABELS[location.code];
    if (!label) continue;
    const text = svgElement('text', { x: label.x, y: label.y, 'text-anchor': label.anchor, class: 'map-station-label' });
    text.textContent = location.name;
    layer.append(text);
  }
  svg.append(layer);
}

/** @param {number} value */
function easeTowardTarget(value) {
  return 1 - Math.pow(1 - value, 3);
}

/** @param {Array<{edgeId:string,fromNodeId:string,toNodeId:string,forward:boolean,length:number}>} parts */
function routeSignature(parts) {
  return parts.map((part) => `${part.edgeId}:${part.forward ? 'f' : 'r'}`).join('|');
}

/**
 * How far along the *whole* journey the vehicle is, given which edge it is on.
 *
 * The vehicle only ever reports one edge and a fraction of that edge. A journey
 * crossing several edges — LIBRARY to ADMIN crosses three — therefore looks like
 * it restarts at every stop if that fraction is shown directly: the figure snaps
 * back on arrival at HSS2, and an ETA extrapolated from it counts down to the
 * next stop rather than to the destination.
 *
 * Measured against the drawn polyline, so it matches where the marker actually
 * is on screen. That makes it a fraction of the schematic, not of metres driven.
 *
 * @param {Array<{edgeId:string,fromNodeId:string,toNodeId:string,forward:boolean,length:number}>} parts
 * @param {{segmentId:string,progress:number}|null|undefined} position
 * @returns {number|null} 0..1, or null when the position is not on this journey
 */
export function progressAlongJourney(parts, position) {
  if (!Array.isArray(parts) || !position) return null;
  const visualLengths = parts.map((_part, index) => polylineLength(orientedPartVertices(parts, index)));
  const total = visualLengths.reduce((sum, length) => sum + length, 0);
  if (!total) return null;
  let traveled = 0;
  for (const [index, part] of parts.entries()) {
    if (part.edgeId === position.segmentId) {
      const local = part.forward ? position.progress : 1 - position.progress;
      return Math.max(0, Math.min(1, (traveled + Math.max(0, Math.min(1, local)) * visualLengths[index]) / total));
    }
    traveled += visualLengths[index];
  }
  return null;
}

/** @param {SVGPathElement} path @param {number} progress */
function pointAndHeadingOnPath(path, progress) {
  const length = path.getTotalLength();
  const distance = length * Math.max(0, Math.min(1, progress));
  const point = path.getPointAtLength(distance);
  const before = path.getPointAtLength(Math.max(0, distance - 8));
  const after = path.getPointAtLength(Math.min(length, distance + 8));
  return { x: point.x, y: point.y, heading: Math.atan2(after.y - before.y, after.x - before.x) * (180 / Math.PI) };
}

/** @param {number} from @param {number} to */
function nearestHeading(from, to) {
  let result = to;
  while (result - from > 180) result -= 360;
  while (result - from < -180) result += 360;
  return result;
}

/** @param {number} heading */
function vehicleTransform(heading) {
  return `rotate(${heading})`;
}

// Two axles, with the lights facing the direction of travel.
function roverGlyph() {
  const rover = svgElement('g', { class: 'rover-glyph' });
  rover.append(svgElement('circle', { class: 'vehicle-halo', r: 35 }));
  for (const x of [-23, 8]) {
    for (const y of [-24, 14]) {
      rover.append(svgElement('rect', { class: 'vehicle-wheel', x, y, width: 15, height: 10, rx: 3 }));
    }
  }
  rover.append(
    svgElement('path', { class: 'vehicle-body', d: 'M-18-17H14Q25-17 26-7V7Q25 17 14 17H-18Q-26 17-26 10V-10Q-26-17-18-17Z' }),
    svgElement('rect', { class: 'vehicle-window', x: -17, y: -11, width: 23, height: 22, rx: 6 }),
    svgElement('path', { class: 'vehicle-light', d: 'M11-7 19 0 11 7' })
  );
  return rover;
}

/** @param {SVGSVGElement} svg @param {string} id @param {{segmentId:string,progress:number}|null|undefined} position @param {Array<{edgeId:string,fromNodeId:string,toNodeId:string,forward:boolean,length:number}>} parts @param {boolean} animateVehicle */
function appendVehicle(svg, id, position, parts, animateVehicle = true) {
  if (!position) {
    clearVehicleMotionState(id);
    return;
  }
  const path = /** @type {SVGPathElement|null} */ (svg.querySelector('.journey-motion-path'));
  const targetProgress = progressAlongJourney(parts, position);
  const signature = routeSignature(parts);
  const canSampleJourney = path && targetProgress !== null && typeof path.getTotalLength === 'function';
  const fallback = markerPointFromSvg(svg, position);
  if (!canSampleJourney && !fallback) return;
  const prior = vehicleMotionStates.get(id);
  const now = performance.now();
  let startProgress = targetProgress ?? 0;
  if (animateVehicle && prior && prior.signature === signature && targetProgress !== null && targetProgress >= prior.targetProgress) {
    const elapsed = Math.max(0, now - prior.startedAt);
    const ratio = Math.min(1, elapsed / prior.duration);
    startProgress = prior.startProgress + (prior.targetProgress - prior.startProgress) * easeTowardTarget(ratio);
    if (prior.frameId) globalThis.cancelAnimationFrame?.(prior.frameId);
  }

  const initial = canSampleJourney ? pointAndHeadingOnPath(path, startProgress) : { ...fallback, heading: markerHeading(position) };

  const marker = svgElement('g', {
    class: 'vehicle-marker',
    transform: `translate(${initial.x} ${initial.y})`,
    role: 'img',
    'aria-label': '車輛在固定路線上的動態示意位置'
  });
  const beacon = svgElement('circle', { class: 'vehicle-beacon', r: 30, 'aria-hidden': 'true' });
  const vehicle = svgElement('g', {
    class: 'vehicle-marker__body',
    transform: vehicleTransform(initial.heading),
    filter: `url(#${id}-vehicle-shadow)`,
    'aria-hidden': 'true'
  });
  vehicle.append(roverGlyph());
  marker.append(beacon, vehicle);
  svg.append(marker);

  const routeLength = canSampleJourney ? path.getTotalLength() : 0;
  const distance = targetProgress === null ? 0 : Math.abs(targetProgress - startProgress) * routeLength;
  const duration = Math.max(240, Math.min(620, 220 + distance * 2.4));
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (animateVehicle && !reduced && distance >= .25) marker.classList.add('is-moving');
  const movingSince = prior?.signature === signature && prior.marker.classList.contains('is-moving')
    ? prior.movingSince : now;
  const state = { movingSince, startProgress, targetProgress: targetProgress ?? startProgress, signature, startedAt: now, duration, frameId: 0, marker, vehicle, lastHeading: initial.heading };
  vehicleMotionStates.set(id, state);
  if (!animateVehicle || !canSampleJourney || reduced || distance < 0.25 || typeof globalThis.requestAnimationFrame !== 'function') {
    const target = canSampleJourney ? pointAndHeadingOnPath(path, state.targetProgress) : initial;
    marker.setAttribute('transform', `translate(${target.x} ${target.y})`);
    state.lastHeading = nearestHeading(state.lastHeading, target.heading);
    vehicle.setAttribute('transform', vehicleTransform(state.lastHeading));
    state.startProgress = state.targetProgress;
    return;
  }
  const trail = svg.querySelector('.journey-segment--traveled');
  trail?.setAttribute('stroke-dashoffset', String(1 - startProgress));
  let firstFrame = true;
  const animate = (timestamp) => {
    if (vehicleMotionStates.get(id) !== state || !state.marker.isConnected) return;
    // The application replaces the SVG at every reading. Continue the same
    // finite pulse and flow instead of restarting them on each replacement.
    if (firstFrame) {
      firstFrame = false;
      for (const animation of svg.getAnimations?.({ subtree: true }) ?? []) {
        if ('animationName' in animation && (animation.animationName === 'vehicle-beacon' || animation.animationName === 'route-flow')) {
          animation.currentTime = Math.max(0, timestamp - movingSince);
        }
      }
    }
    const ratio = Math.min(1, Math.max(0, (timestamp - state.startedAt) / state.duration));
    const eased = easeTowardTarget(ratio);
    const visualProgress = state.startProgress + (state.targetProgress - state.startProgress) * eased;
    trail?.setAttribute('stroke-dashoffset', String(1 - visualProgress));
    const sample = pointAndHeadingOnPath(path, visualProgress);
    state.lastHeading = nearestHeading(state.lastHeading, sample.heading);
    state.marker.setAttribute('transform', `translate(${sample.x} ${sample.y})`);
    state.vehicle.setAttribute('transform', vehicleTransform(state.lastHeading));
    if (ratio < 1) state.frameId = requestAnimationFrame(animate);
    else {
      state.startProgress = state.targetProgress;
      marker.classList.remove('is-moving');
    }
  };
  state.frameId = requestAnimationFrame(animate);
}

/** @param {Array<{edgeId:string,fromNodeId:string,toNodeId:string,forward:boolean,length:number}>} route */
function continuousRoutePath(route) {
  return toPath(journeyVertices(route));
}

/** @returns {HTMLElement} */
export function createRoutePreview(siteId = DEFAULT_SITE_ID, reverse = false) {
  const stops = locationsForSite(siteId);
  if (reverse) stops.reverse();
  const wrapper = el('div', { className: 'route-preview', 'data-site': siteId });
  const svg = /** @type {SVGSVGElement} */ (svgElement('svg', {
    id: 'home-route-preview',
    viewBox: '0 0 1000 650',
    role: 'img',
    'aria-label': `${siteById(siteId)?.name}路線示意，${stops.map((stop) => stop.name).join('、')}`
  }));
  appendMapFoundation(svg, 'home-preview');
  // The approach halo must sit below the corridor. If it is painted later,
  // its opaque stroke masks the junction and makes one connected route look
  // like several broken lines.
  appendSiteLandmarks(svg, siteId);
  appendStopApproaches(svg, null, siteId);
  appendRouteNetwork(svg, new Set(), 'home-preview', true, siteId);
  const route = shortestRoute(stops[0].routeNodeId, stops.at(-1).routeNodeId);
  appendJourneyRoute(svg, route, null);
  appendStationLabels(svg, null, siteId);
  for (const location of stops) {
    const point = stopPoint(location.routeNodeId);
    if (!point) continue;
    svg.append(svgElement('circle', { class: 'preview-stop', cx: point.x, cy: point.y, r: 16, 'aria-hidden': 'true' }));
  }
  const motionVertices = journeyVertices(route);
  const motionOrigin = motionVertices[0] ?? [0, 0];
  const relativeMotionPath = toPath(motionVertices.map((point) => [point[0] - motionOrigin[0], point[1] - motionOrigin[1]]));
  const vehicleShell = svgElement('g', { transform: `translate(${motionOrigin[0]} ${motionOrigin[1]})`, 'aria-hidden': 'true' });
  const vehicle = svgElement('g', { class: 'preview-vehicle', 'aria-hidden': 'true' });
  vehicle.append(
    svgElement('path', { class: 'preview-speed', d: 'M-41 -10h-22M-36 0h-50M-41 10h-25' }),
    svgElement('circle', { class: 'preview-radio', r: 42 }),
    roverGlyph()
  );
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (reduced) {
    // Direction still matters in a static preview, including the return leg.
    const [dx, dy] = motionVertices[1].map((value, i) => value - motionOrigin[i]);
    vehicle.setAttribute('transform', `rotate(${Math.atan2(dy, dx) * 180 / Math.PI})`);
  } else if (relativeMotionPath) {
    vehicle.append(svgElement('animateMotion', { dur: '4.6s', repeatCount: '1', fill: 'freeze', path: relativeMotionPath, rotate: 'auto' }));
    const trail = svgElement('path', { d: toPath(motionVertices), pathLength: 1, class: 'preview-trail', 'stroke-dasharray': 1 });
    trail.append(svgElement('animate', { attributeName: 'stroke-dashoffset', from: 1, to: 0, dur: '4.6s', repeatCount: '1', fill: 'freeze' }));
    svg.querySelector('.journey-route')?.append(trail);
    const end = motionVertices.at(-1);
    const ripple = svgElement('circle', { class: 'preview-arrival', cx: end[0], cy: end[1], r: 18, opacity: 0 });
    ripple.append(
      svgElement('animate', { attributeName: 'r', from: 18, to: 60, begin: '4.23s', dur: '.7s' }),
      svgElement('animate', { attributeName: 'opacity', values: '0;1;0', begin: '4.23s', dur: '.7s' })
    );
    svg.append(ripple);
  }
  vehicleShell.append(vehicle);
  svg.append(vehicleShell);
  wrapper.append(svg);
  return wrapper;
}

/** @param {{id:string,label:string,siteId?:string,hint?:string,selectedCode?:string,pickupCode?:string,dropoffCode?:string,disabledCodes?:string[],interactive?:boolean,compact?:boolean,showLocationList?:boolean,footer?:Node|null,activeEdgeIds?:string[],onlyDeliveryStops?:boolean,activeRouteParts?:Array<{edgeId:string,fromNodeId:string,toNodeId:string,forward:boolean,length:number}>,vehiclePosition?:{segmentId:string,progress:number}|null,animateVehicle?:boolean,onSelect?:(code:string)=>void}} options */
export function createRouteSelector(options) {
  // 一張地圖只畫一個場地。沒有明說時，從已選的站推出場地；都沒有就用預設。
  const siteId = options.siteId
    ?? siteOfCode(options.selectedCode) ?? siteOfCode(options.pickupCode) ?? siteOfCode(options.dropoffCode)
    ?? DEFAULT_SITE_ID;
  const siteLocations = locationsForSite(siteId);
  const disabled = new Set(options.disabledCodes ?? []);
  const activeEdges = new Set(options.activeEdgeIds ?? []);
  const interactive = options.interactive ?? true;
  const headingId = `${options.id}-heading`;
  const heading = el('h2', { id: headingId, className: 'section-title' }, icon(interactive ? 'pin' : 'route'), options.label);
  const mapHint = el('p', { className: 'map-hint', id: `${options.id}-hint` }, options.hint ?? (interactive
    ? '點選站點清單或地圖，兩邊會同步。'
    : '僅顯示沿線位置，不公開精確座標。'));
  const keyboardHint = interactive ? el('p', { className: 'sr-only' }, '地圖可用方向鍵切換站點，按 Enter 或空白鍵選取。') : null;
  const svg = /** @type {SVGSVGElement} */ (svgElement('svg', {
    id: `${options.id}-svg`, 'data-site': siteId, viewBox: '0 0 1000 650', class: 'route-map', role: interactive ? 'group' : 'img', 'aria-labelledby': headingId, 'aria-describedby': `${options.id}-hint`
  }));
  appendMapFoundation(svg, options.id);
  appendSiteLandmarks(svg, siteId);
  // 只留這筆投遞用到的站（狀態頁用）。由呼叫端明確指定，不從 interactive 推論
  // —— 營運端的路線驗證頁同樣是非互動的，但它需要四站都看得到。
  const shownStops = options.onlyDeliveryStops
    ? new Set([options.pickupCode, options.dropoffCode].filter(Boolean))
    : null;
  const parts = options.activeRouteParts ?? [];
  const journeyParts = parts.every((part) => edgeById.get(part.edgeId)?.siteId === siteId) ? parts : [];
  // A vehicle's last known site can differ from the delivery's site.
  const position = options.vehiclePosition && edgeById.get(options.vehiclePosition.segmentId)?.siteId === siteId
    && Number.isFinite(options.vehiclePosition.progress) ? options.vehiclePosition : null;
  const journeyEdges = new Set([...activeEdges, ...journeyParts.map((part) => part.edgeId)]);
  // 路網本身永遠完整畫出來 —— 只畫用到的路段會讓其他道路整條消失，地圖看起來
  // 像壞掉。被隱藏的只有「站點」：狀態頁上，中途經過的站沒有作用。
  appendStopApproaches(svg, shownStops, siteId);
  appendRouteNetwork(svg, journeyEdges, options.id, true, siteId);
  appendJourneyRoute(svg, journeyParts, position);
  // A marker at the very end gets covered by the stop. Place the arrow on
  // the actual line, including on return trips and on the exhibition loop.
  const motionPath = /** @type {SVGPathElement|null} */ (svg.querySelector('.journey-motion-path'));
  if (motionPath && typeof motionPath.getTotalLength === 'function') {
    const { x, y, heading: angle } = pointAndHeadingOnPath(motionPath, .65);
    svg.append(svgElement('path', {
      class: 'route-arrow', 'aria-hidden': 'true', d: 'M -16 -16 18 0 -16 16 -9 0 Z',
      transform: `translate(${x} ${y}) rotate(${angle})`
    }));
  }
  appendStationLabels(svg, shownStops, siteId);

  const stopLayer = svgElement('g', { class: 'stop-layer' });
  const enabledLocations = siteLocations.filter((location) => !disabled.has(location.code));
  let rovingIndex = Math.max(0, enabledLocations.findIndex((location) => location.code === options.selectedCode));
  /** @type {SVGGElement[]} */
  const stopGroups = [];
  // Choosing a stop re-renders the selector. Keep the same input surface open
  // and return keyboard focus to its new instance.
  function selectStop(code, onMap) {
    const expanded = svg.closest('details')?.open;
    const restoreFocus = onMap || document.activeElement?.matches('input[type="radio"]');
    options.onSelect?.(code);
    const nextSvg = document.getElementById(svg.id);
    const overview = nextSvg?.closest('details');
    if (overview && expanded) overview.open = true;
    if (!restoreFocus) return;
    const target = onMap ? nextSvg?.querySelector('.map-stop[tabindex="0"]') : document.getElementById(`${options.id}-${code}`);
    if (target instanceof SVGElement || target instanceof HTMLElement) target.focus({ preventScroll: true });
  }
  siteLocations.forEach((location, index) => {
    if (shownStops && !shownStops.has(location.code)) return;
    const point = stopPoint(location.routeNodeId);
    if (!point) return;
    const isDisabled = disabled.has(location.code);
    const isPickup = location.code === options.pickupCode;
    const isDropoff = location.code === options.dropoffCode;
    const isSelected = location.code === options.selectedCode;
    const disabledReason = isPickup ? '與放件地點相同，不可選' : '車端尚未支援這組直達路線，不可選';
    const group = /** @type {SVGGElement} */ (svgElement('g', {
      class: ['map-stop', isPickup ? 'is-pickup' : '', isDropoff ? 'is-dropoff' : '', isSelected ? 'is-selected' : '', isDisabled ? 'is-disabled' : ''].filter(Boolean).join(' '),
      transform: `translate(${point.x} ${point.y})`, role: interactive ? 'button' : 'img',
      tabindex: interactive && !isDisabled && enabledLocations[rovingIndex]?.code === location.code ? '0' : '-1',
      'aria-label': `${location.name}，${location.detail}${isDisabled ? `，${disabledReason}` : ''}`,
      'aria-disabled': isDisabled ? 'true' : 'false', 'data-location-code': location.code
    }));
    const hit = svgElement('circle', { class: 'stop-hit', r: 30, 'aria-hidden': 'true' });
    const circle = svgElement('circle', { class: 'stop-dot', r: isSelected || isPickup || isDropoff ? 15 : 11, 'aria-hidden': 'true' });
    const badge = svgElement('text', { class: 'stop-badge', x: 0, y: 5, 'text-anchor': 'middle', 'aria-hidden': 'true' });
    badge.textContent = isPickup ? '放' : isDropoff ? '收' : interactive && !options.compact ? String(index + 1) : '';
    if (interactive && !options.compact) group.classList.add('is-numbered');
    group.append(hit, circle, badge);
    if (interactive && !isDisabled) {
      group.setAttribute('aria-pressed', String(isSelected));
      const choose = () => selectStop(location.code, true);
      group.addEventListener('click', choose);
      group.addEventListener('keydown', (event) => {
        const keyboardEvent = /** @type {KeyboardEvent} */ (event);
        if (['Enter', ' '].includes(keyboardEvent.key)) { keyboardEvent.preventDefault(); choose(); return; }
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(keyboardEvent.key)) return;
        keyboardEvent.preventDefault();
        const direction = ['ArrowRight', 'ArrowDown'].includes(keyboardEvent.key) ? 1 : -1;
        const current = enabledLocations.findIndex((item) => item.code === location.code);
        rovingIndex = (current + direction + enabledLocations.length) % enabledLocations.length;
        for (const candidate of stopGroups) candidate.setAttribute('tabindex', '-1');
        const target = stopGroups.find((candidate) => candidate.dataset.locationCode === enabledLocations[rovingIndex]?.code);
        target?.setAttribute('tabindex', '0');
        target?.focus();
      });
      stopGroups.push(group);
    }
    stopLayer.append(group);
  });
  svg.append(stopLayer);
  appendVehicle(svg, options.id, position, journeyParts, options.animateVehicle ?? true);
  if (options.animateVehicle === false) svg.classList.add('route-map--still');

  const list = el('fieldset', { className: `location-list${interactive ? '' : ' location-list--legend'}` },
    el('legend', { className: 'sr-only' }, options.label),
    ...siteLocations.map((location, index) => {
      const inputId = `${options.id}-${location.code}`;
      const disabledReason = location.code === options.pickupCode ? '與放件地點相同，不可選' : '車端尚未支援這組直達路線，不可選';
      const input = el('input', { type: 'radio', id: inputId, name: options.id, value: location.code, checked: options.selectedCode === location.code, disabled: !interactive || disabled.has(location.code), onchange: () => selectStop(location.code, false) });
      const label = el('label', { className: `location-option${options.selectedCode === location.code ? ' is-selected' : ''}${disabled.has(location.code) ? ' is-disabled' : ''}`, htmlFor: inputId },
        input,
        el('span', { className: 'location-symbol', 'aria-hidden': 'true' }, options.pickupCode === location.code ? '放' : options.dropoffCode === location.code ? '收' : String(index + 1).padStart(2, '0')),
        el('span', { className: 'location-copy' },
          el('strong', {}, location.name),
          el('span', {}, location.detail),
          disabled.has(location.code) ? el('small', {}, disabledReason) : null
        ),
        interactive ? el('span', { className: 'option-indicator', 'aria-hidden': 'true' },
          options.selectedCode === location.code ? icon('check') : null) : null
      );
      // Pair the two views for preview only. Selection still requires an explicit action.
      const stop = stopGroups.find((group) => group.dataset.locationCode === location.code);
      if (stop) {
        for (const [source, peer] of [[label, stop], [stop, label]]) {
          for (const event of ['pointerenter', 'pointerleave', 'focusin', 'focusout']) {
            source.addEventListener(event, () => {
              peer.classList.toggle('is-linked', source.matches(':hover, :focus-visible, :has(:focus-visible)'));
            });
          }
        }
      }
      return label;
    })
  );
  const mapPanel = el('div', { className: 'map-panel' }, svg,
    options.onlyDeliveryStops && journeyParts.length ? el('div', { className: 'map-legend' },
      progressAlongJourney(journeyParts, position) === 1 ? null : el('span', { className: 'key-remaining' }, '待行駛'),
      svg.querySelector('.journey-segment--traveled') ? el('span', { className: 'key-traveled' }, '已行駛') : null,
      svg.querySelector('.vehicle-marker') ? el('span', { className: 'key-vehicle' }, '車輛位置') : null
    ) : null
  );
  const listPanel = el('div', { className: 'list-panel' }, list);
  let content;
  if (options.compact) {
    content = el('div', { className: 'compact-destination-layout' },
      listPanel,
      el('details', { className: 'route-overview' },
        el('summary', {}, icon('map'), `查看${siteById(siteId)?.name ?? ''}路線`, icon('chevron')),
        mapPanel
      )
    );
  } else {
    const showLocationList = options.showLocationList ?? true;
    content = el('div', {
      className: [
        'map-list-layout',
        options.footer ? 'map-list-layout--with-footer' : '',
        !showLocationList ? 'map-list-layout--map-only' : ''
      ].filter(Boolean).join(' ')
    }, mapPanel, showLocationList ? listPanel : null, options.footer ?? null);
  }
  return el('section', { className: `route-selector${options.compact ? ' route-selector--compact' : ''}`, 'aria-labelledby': headingId },
    el('div', { className: 'route-selector__heading' }, heading, mapHint, keyboardHint),
    content
  );
}
