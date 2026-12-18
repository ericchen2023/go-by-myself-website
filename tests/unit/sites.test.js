// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createRoutePreview, createRouteSelector } from '../../src/map/map-view.js';
import {
  assertRouteGraphIntegrity,
  DEFAULT_SITE_ID,
  edgesForSite,
  journeyToDraw,
  locationsForSite,
  SITES,
  shortestRoute,
  siteOfCode,
  sitesWithService
} from '../../src/map/route-graph.js';

const CAMPUS_PAIRS = [
  { fromStopCode: 'LIBRARY', toStopCode: 'HSS2' }, { fromStopCode: 'HSS2', toStopCode: 'LIBRARY' }
];
const HUACHUANG_PAIRS = [
  { fromStopCode: 'MAIN_GATE', toStopCode: 'SIDE_GATE' }, { fromStopCode: 'SIDE_GATE', toStopCode: 'MAIN_GATE' }
];

const codes = (node, selector) =>
  [...node.querySelectorAll(selector)].map((item) => item.getAttribute('data-location-code')).sort();
const edgeIds = (node) =>
  [...node.querySelectorAll('.route-edge')].map((item) => item.getAttribute('data-edge-id')).sort();

describe('two sites that never share a road', () => {
  it('keeps the campus as the default site and adds Huachuang beside it', () => {
    expect(DEFAULT_SITE_ID).toBe('campus');
    expect(SITES.map((site) => [site.id, site.name])).toEqual([['campus', '校園'], ['huachuang', '花創展場']]);
    expect(assertRouteGraphIntegrity()).toBe(true);
  });

  it('gives Huachuang exactly the main gate and the side gate', () => {
    expect(locationsForSite('huachuang').map((location) => [location.code, location.name]))
      .toEqual([['MAIN_GATE', '大門'], ['SIDE_GATE', '側門']]);
    expect(siteOfCode('MAIN_GATE')).toBe('huachuang');
    expect(siteOfCode('LIBRARY')).toBe('campus');
    expect(siteOfCode('NOWHERE')).toBeNull();
  });

  it('drives the one road around the hall in both directions', () => {
    expect(shortestRoute('MAIN_GATE', 'SIDE_GATE').map((part) => [part.edgeId, part.forward]))
      .toEqual([['edge-main-gate-side-gate', true]]);
    expect(shortestRoute('SIDE_GATE', 'MAIN_GATE').map((part) => [part.edgeId, part.forward]))
      .toEqual([['edge-main-gate-side-gate', false]]);
  });

  it('has no route at all between the campus and Huachuang', () => {
    for (const campus of locationsForSite('campus')) {
      for (const gate of locationsForSite('huachuang')) {
        expect(shortestRoute(campus.routeNodeId, gate.routeNodeId)).toEqual([]);
        expect(shortestRoute(gate.routeNodeId, campus.routeNodeId)).toEqual([]);
      }
    }
    expect(journeyToDraw({ pickupCode: 'LIBRARY', dropoffCode: 'SIDE_GATE' }).parts).toEqual([]);
  });

  it('only offers a site that has a bookable pair', () => {
    expect(sitesWithService(CAMPUS_PAIRS).map((site) => site.id)).toEqual(['campus']);
    expect(sitesWithService([...HUACHUANG_PAIRS, ...CAMPUS_PAIRS]).map((site) => site.id)).toEqual(['campus', 'huachuang']);
    expect(sitesWithService(undefined)).toEqual([]);
  });

  it('pins the Huachuang contract to its checksum', () => {
    const graph = JSON.parse(readFileSync('contracts/route-graph.huachuang-v1.json', 'utf8'));
    const expected = graph.checksum;
    delete graph.checksum;
    expect(`sha256:${createHash('sha256').update(JSON.stringify(graph)).digest('hex')}`).toBe(expected);
    expect(graph.version).toBe('huachuang-two-stop-route-v1');
  });
});

describe('a map draws one site only', () => {
  it('has two wheels per side in the illustration and both site previews', () => {
    const artwork = new DOMParser().parseFromString(readFileSync('src/app/rover.svg', 'utf8'), 'image/svg+xml');
    for (const side of ['near', 'far']) {
      expect(artwork.querySelectorAll(`#${side}-wheels use[href="#tire"]`)).toHaveLength(2);
    }
    for (const site of SITES) {
      const wheels = [...createRoutePreview(site.id).querySelectorAll('.vehicle-wheel')];
      expect(wheels).toHaveLength(4);
      expect(new Set(wheels.map((wheel) => wheel.getAttribute('x'))).size).toBe(2);
      expect(new Set(wheels.map((wheel) => wheel.getAttribute('y'))).size).toBe(2);
    }
  });

  it('draws Huachuang alone once a gate is chosen', () => {
    const node = createRouteSelector({ id: 'hc', label: '測試', pickupCode: 'MAIN_GATE', interactive: true });
    expect(codes(node, '.map-stop')).toEqual(['MAIN_GATE', 'SIDE_GATE']);
    expect(edgeIds(node)).toEqual(edgesForSite('huachuang').map((edge) => edge.id));
    expect(node.querySelector('.map-landmark')).not.toBeNull();
    expect([...node.querySelectorAll('.location-option strong')].map((item) => item.textContent)).toEqual(['大門', '側門']);
  });

  it('draws the campus alone when asked for it, with no Huachuang hall', () => {
    const node = createRouteSelector({ id: 'campus', label: '測試', siteId: 'campus', interactive: true });
    expect(codes(node, '.map-stop')).toEqual(['ADMIN', 'HSS1', 'HSS2', 'LIBRARY']);
    expect(edgeIds(node)).not.toContain('edge-main-gate-side-gate');
    expect(node.querySelector('.map-landmark')).toBeNull();
  });

  it('follows the explicit site over the stops when the sender switches site', () => {
    const node = createRouteSelector({ id: 'switch', label: '測試', siteId: 'huachuang', interactive: true });
    expect(codes(node, '.map-stop')).toEqual(['MAIN_GATE', 'SIDE_GATE']);
  });
});

it('hides a stale vehicle and route from a different venue', () => {
  const node = createRouteSelector({
    id: 'separate', label: '測試', siteId: 'huachuang', interactive: false,
    activeRouteParts: shortestRoute('LIBRARY', 'ADMIN'),
    vehiclePosition: { segmentId: 'edge-hss2-hss1', progress: 0.5 }
  });
  expect(node.querySelector('.vehicle-marker')).toBeNull();
  expect(node.querySelector('.journey-motion-path')).toBeNull();
  expect(edgeIds(node)).toEqual(['edge-main-gate-side-gate']);
});
