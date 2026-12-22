// The nav map panel's size and place (js/core/map-panel-model.js): resizing by a grip inside the screen's safe area,
// the smallest and the largest panel, fitting after the screen turned, and the sizes kept per way of holding it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/map-panel-model.js');
const {
  defaultMapPanelConfig, mapPanelGrips, mapPanelBounds, mapPanelMin, resizeMapPanel, fitMapPanel, fitDockedMapPanel,
  mapPanelOrientation, storedMapSize, withMapSize,
} = globalThis;

const CFG = defaultMapPanelConfig();
const NO_SAFE = { top: 0, right: 0, bottom: 0, left: 0 };
const IPHONE_UPRIGHT = { top: 47, right: 0, bottom: 34, left: 0 };
const IPHONE_SIDEWAYS = { top: 0, right: 47, bottom: 21, left: 47 };
const CHROME = { w: 16, h: 49 }; // the panel's frame around the map: padding, borders, the title bar
const MIN = mapPanelMin(CHROME.w, CHROME.h, 168, CFG);
const box = (l, t, r, b) => ({ l, t, r, b });
const copy = b => ({ l: b.l, t: b.t, r: b.r, b: b.b });
const resize = (from, grip, dx, dy, bounds) => copy(resizeMapPanel(from, grip, dx, dy, bounds, MIN));

test('the bounds are the screen less the safe area (notch, home bar) and the margin', () => {
  assert.deepEqual(mapPanelBounds(390, 844, NO_SAFE, CFG), box(6, 6, 384, 838));
  assert.deepEqual(mapPanelBounds(390, 844, IPHONE_UPRIGHT, CFG), box(6, 53, 384, 804));
  assert.deepEqual(mapPanelBounds(844, 390, IPHONE_SIDEWAYS, CFG), box(53, 6, 791, 363));
  assert.deepEqual(mapPanelBounds(390, 844, null, CFG), box(6, 6, 384, 838), 'no insets known');
});

test('the smallest panel holds the smallest map and is never narrower than its title bar', () => {
  assert.deepEqual(MIN, { w: 168, h: CFG.minMapPx + 49 }, 'the bar is wider than the smallest map');
  assert.deepEqual(mapPanelMin(16, 49, 80, CFG), { w: CFG.minMapPx + 16, h: CFG.minMapPx + 49 }, 'a narrow bar: the map decides');
});

test('a corner grip moves its two edges with the pointer; the other edges stay', () => {
  const bounds = mapPanelBounds(390, 844, NO_SAFE, CFG);
  const docked = box(210, 162, 378, 331); // the default place on an upright phone: the top-right corner
  assert.deepEqual(resize(docked, 'bl', -100, 150, bounds), box(110, 162, 378, 481), 'lower left: grows left and down');
  assert.deepEqual(resize(docked, 'bl', 0, 0, bounds), docked, 'no move: no change');
  const left = box(6, 162, 174, 331);
  assert.deepEqual(resize(left, 'br', 120, 60, bounds), box(6, 162, 294, 391), 'lower right: grows right and down');
  assert.deepEqual(resize(docked, 'l', -50, 999, bounds), box(160, 162, 378, 331), 'the left side: only the width');
  assert.deepEqual(resize(left, 'r', 50, 999, bounds), box(6, 162, 224, 331), 'the right side: only the width');
  assert.deepEqual(resize(docked, 'b', 999, 100, bounds), box(210, 162, 378, 431), 'the lower side: only the height');
  for (const grip of Object.keys(mapPanelGrips())) assert.equal(resize(docked, grip, -30, 30, bounds).t, 162, `${grip}: the title bar stays where it is`);
});

test('a resize stops at the edge of the safe area and at the smallest size', () => {
  const bounds = mapPanelBounds(390, 844, IPHONE_UPRIGHT, CFG);
  const docked = box(210, 209, 378, 378);
  assert.deepEqual(resize(docked, 'bl', -9999, 9999, bounds), box(6, 209, 378, 804), 'as far as the screen goes, clear of the home bar');
  assert.deepEqual(resize(docked, 'br', 9999, 9999, bounds), box(210, 209, 384, 804));
  assert.deepEqual(resize(docked, 'bl', 9999, -9999, bounds), box(378 - MIN.w, 209, 378, 209 + MIN.h), 'never smaller than the title bar needs');
  assert.deepEqual(resize(docked, 'br', -9999, -9999, bounds), box(210, 209, 210 + MIN.w, 209 + MIN.h));
  // an edge that is outside the bounds already (the default place has its own margins) is not pulled in by a resize
  const outside = box(210, 20, 388, 189);
  assert.equal(resize(outside, 'br', 0, 50, bounds).r, 388);
  assert.equal(resize(outside, 'br', 50, 0, bounds).r, 388, 'and goes no further out');
});

test('a box is brought inside the screen after it turned: moved first, made smaller only when it must', () => {
  const upright = mapPanelBounds(390, 844, IPHONE_UPRIGHT, CFG), sideways = mapPanelBounds(844, 390, IPHONE_SIDEWAYS, CFG);
  const tall = box(6, 100, 384, 700); // a large panel on the upright screen
  const fit = copy(fitMapPanel(tall, sideways, MIN));
  assert.deepEqual(fit, box(53, 6, 431, 363), 'sideways: as high as the screen, its width kept, wholly inside');
  assert.ok(fit.t >= sideways.t && fit.r <= sideways.r && fit.b <= sideways.b && fit.l >= sideways.l);
  assert.deepEqual(copy(fitMapPanel(box(600, 20, 800, 220), upright, MIN)), box(184, 53, 384, 253), 'moved in, the size kept');
  assert.deepEqual(copy(fitMapPanel(box(100, 300, 300, 500), upright, MIN)), box(100, 300, 300, 500), 'inside already: untouched');
  // a screen smaller than the smallest panel: the top-left corner (where the title bar begins) stays on screen
  const tiny = box(6, 6, 100, 100);
  const kept = copy(fitMapPanel(box(40, 40, 400, 400), tiny, MIN));
  assert.deepEqual([kept.l, kept.t, kept.r - kept.l, kept.b - kept.t], [6, 6, MIN.w, MIN.h]);
});

test('a panel hung in its corner is made smaller until its left and lower edges are on the screen', () => {
  const sideways = mapPanelBounds(844, 390, IPHONE_SIDEWAYS, CFG);
  const hung = box(-100, 98, 785, 700);
  assert.deepEqual(copy(fitDockedMapPanel(hung, sideways, MIN)), box(53, 98, 785, 363), 'the top-right corner stays');
  assert.deepEqual(copy(fitDockedMapPanel(box(500, 98, 785, 300), sideways, MIN)), box(500, 98, 785, 300), 'inside: untouched');
  assert.deepEqual(copy(fitDockedMapPanel(box(700, 300, 785, 700), sideways, MIN)), box(785 - MIN.w, 300, 785, 300 + MIN.h), 'never under the smallest');
});

test('the largest panel is the bounds: larger than the default on a phone held either way', () => {
  for (const [w, h, safe] of [[390, 844, IPHONE_UPRIGHT], [844, 390, IPHONE_SIDEWAYS], [1280, 720, NO_SAFE]]) {
    const bounds = mapPanelBounds(w, h, safe, CFG);
    const mapW = bounds.r - bounds.l - CHROME.w, mapH = bounds.b - bounds.t - CHROME.h;
    assert.ok(mapW >= 300 && mapH >= 300, `${w}x${h}: the large map is ${mapW}x${mapH}`);
  }
});

test('how the screen is held', () => {
  assert.equal(mapPanelOrientation(390, 844), 'p');
  assert.equal(mapPanelOrientation(844, 390), 'l');
  assert.equal(mapPanelOrientation(1280, 720), 'l');
  assert.equal(mapPanelOrientation(600, 600), 'l', 'a square window counts as sideways');
});

test('a size is kept for each way of holding the screen; damaged records read as the default', () => {
  assert.equal(storedMapSize(null, 'p', CFG), null);
  let record = withMapSize(null, 'p', { w: 300.4, h: 420.6 }, CFG);
  assert.deepEqual(record, { p: { w: 300, h: 421 }, l: null }, 'whole pixels');
  assert.deepEqual(storedMapSize(record, 'p', CFG), { w: 300, h: 421 });
  assert.equal(storedMapSize(record, 'l', CFG), null, 'sideways is still the default');
  record = withMapSize(record, 'l', { w: 500, h: 200 }, CFG);
  assert.deepEqual(record, { p: { w: 300, h: 421 }, l: { w: 500, h: 200 } });
  record = withMapSize(record, 'p', null, CFG);
  assert.deepEqual(record, { p: null, l: { w: 500, h: 200 } }, 'one way back to the default');
  assert.equal(withMapSize(record, 'l', null, CFG), null, 'nothing left: nothing stored');
  for (const bad of ['text', 7, [], { p: 'x' }, { p: { w: -1, h: 100 } }, { p: { w: NaN, h: 100 } }, { p: { w: 100 } }, { p: { w: 1e6, h: 100 } }]) {
    assert.equal(storedMapSize(bad, 'p', CFG), null, JSON.stringify(bad));
  }
  assert.deepEqual(withMapSize({ p: { w: 'a', h: 1 }, l: { w: 200, h: 200 } }, 'p', { w: 150, h: 150 }, CFG), { p: { w: 150, h: 150 }, l: { w: 200, h: 200 } });
});
