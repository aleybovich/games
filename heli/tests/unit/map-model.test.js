// Tests of the tactical map's model: the view, picking, label fitting, the graticule, the vector layers and the chart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GRID_W, GRID_H, WORLD_W_M, WORLD_H_M, HALF_W_M, HALF_H_M, CELL_X_M, CELL_Z_M, BOX, lonToX, latToZ, place } from '../../js/model/geo.js';
import { COVER } from '../../js/model/mapdata.js';
import { newState, newEntity } from '../../js/model/state.js';
import { GROUND, HELI } from '../../js/model/config.js';
import { TOWNS } from '../../js/model/places.js';
import {
  CHART_W, CHART_H, MIN_M_PER_PX, createMapView, clampView, resizeView, fit, worldToScreen, screenToWorld, zoomAt, pan, centreOn,
  chartRect, boxOnScreen, pickAt, placeLabels, overlaps, townShown, graticule, graticuleStepDeg, formatLon, formatLat, formatPosition,
  scaleBar, distanceM, bearingDeg, etaSeconds, formatEta, formatKm, formatBearing, formatHour, nearestOpenBase, knownThreatRings,
  interceptAt, fuelRangeM, prepareLines, traceContours, simplifyLine, shadeChart,
} from '../../js/model/map-model.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const viewOf = (W, H) => fit(createMapView(), W, H);

test('fit shows the whole map, centred, on any screen shape', () => {
  for (const [W, H] of [[1366, 768], [844, 390], [390, 844], [2560, 1080]]) {
    const view = viewOf(W, H);
    const a = worldToScreen(view, -HALF_W_M, -HALF_H_M, {}), b = worldToScreen(view, HALF_W_M, HALF_H_M, {});
    assert.ok(a.x >= -0.5 && a.y >= -0.5 && b.x <= W + 0.5 && b.y <= H + 0.5, `corners on a ${W}x${H} screen`);
    near((a.x + b.x) / 2, W / 2, 1e-6);
    near((a.y + b.y) / 2, H / 2, 1e-6);
    // one of the two directions is filled exactly
    assert.ok(Math.abs(b.x - a.x - W) < 0.5 || Math.abs(b.y - a.y - H) < 0.5);
  }
});

test('world to screen and back is the same point', () => {
  const view = viewOf(1000, 600);
  zoomAt(view, 3.7, 420, 180);
  pan(view, -75, 33);
  for (const [x, z] of [[0, 0], [-90000, 40000], [120000.5, -65000.25]]) {
    const p = worldToScreen(view, x, z, {});
    const w = screenToWorld(view, p.x, p.y, {});
    near(w.x, x, 1e-6);
    near(w.z, z, 1e-6);
  }
  // metres on the ground are the same number of pixels both ways: the map is not stretched
  const o = worldToScreen(view, 0, 0, {}), e = worldToScreen(view, 10000, 0, {}), s = worldToScreen(view, 0, 10000, {});
  near(e.x - o.x, s.y - o.y, 1e-6);
});

test('the chart picture lands where the world does', () => {
  const view = viewOf(900, 500);
  zoomAt(view, 2, 100, 100);
  const rect = chartRect(view, {});
  const a = worldToScreen(view, -HALF_W_M, -HALF_H_M, {});
  near(rect.x, a.x, 1e-6);
  near(rect.y, a.y, 1e-6);
  near(rect.w, WORLD_W_M / view.mPerPx, 1e-6);
  near(rect.h, WORLD_H_M / view.mPerPx, 1e-6);
  assert.equal(CHART_W, GRID_W);
  assert.equal(CHART_H, GRID_H);
});

test('zoom keeps the point under the finger where it is', () => {
  const view = viewOf(1200, 700);
  const before = screenToWorld(view, 800, 250, {});
  zoomAt(view, 2.5, 800, 250);
  const after = screenToWorld(view, 800, 250, {});
  near(after.x, before.x, 1e-3);
  near(after.z, before.z, 1e-3);
  near(view.mPerPx, WORLD_W_M / 1200 / 2.5, 1e-6);
});

test('zoom stops at its limits', () => {
  const view = viewOf(1200, 700);
  for (let i = 0; i < 40; i++) zoomAt(view, 2, 600, 350);
  assert.equal(view.mPerPx, MIN_M_PER_PX);
  for (let i = 0; i < 40; i++) zoomAt(view, 0.5, 600, 350);
  assert.equal(view.mPerPx, view.maxMPerPx);
  assert.ok(view.maxMPerPx >= WORLD_W_M / 1200, 'the whole map can always be seen');
  assert.ok(view.maxMPerPx < WORLD_W_M / 1200 * 1.3, 'but not shrunk to a stamp');
});

test('a drag moves the map with the finger', () => {
  const view = viewOf(1000, 600);
  zoomAt(view, 4, 500, 300);
  const before = worldToScreen(view, 1000, 2000, {});
  pan(view, 40, -25);
  const after = worldToScreen(view, 1000, 2000, {});
  near(after.x - before.x, 40, 1e-6);
  near(after.y - before.y, -25, 1e-6);
});

test('the map cannot be dragged off the screen', () => {
  for (const zoom of [1, 3, 12]) {
    for (const [dx, dy] of [[1e7, 0], [-1e7, 0], [0, 1e7], [0, -1e7], [1e7, -1e7]]) {
      const view = viewOf(1000, 600);
      zoomAt(view, zoom, 500, 300);
      pan(view, dx, dy);
      const rect = chartRect(view, {});
      const seenW = Math.min(1000, rect.x + rect.w) - Math.max(0, rect.x);
      const seenH = Math.min(600, rect.y + rect.h) - Math.max(0, rect.y);
      assert.ok(seenW >= 1000 * 0.3 && seenH >= 600 * 0.3, `zoom ${zoom}, drag ${dx},${dy}: ${seenW.toFixed(0)}x${seenH.toFixed(0)} of the map left in view`);
    }
  }
});

test('centreOn puts a point in the middle, as far as the edges allow', () => {
  const view = viewOf(1000, 600);
  zoomAt(view, 8, 500, 300);
  centreOn(view, 30000, -12000);
  const p = worldToScreen(view, 30000, -12000, {});
  near(p.x, 500, 1e-6);
  near(p.y, 300, 1e-6);
  centreOn(view, 9e9, 9e9);
  assert.ok(view.cx < HALF_W_M + 1 && view.cz < HALF_H_M + 1);
});

test('a resize keeps the middle and the zoom', () => {
  const view = viewOf(1000, 600);
  zoomAt(view, 4, 500, 300);
  centreOn(view, 20000, 5000);
  const zoom = view.mPerPx;
  resizeView(view, 600, 1000);
  assert.equal(view.mPerPx, zoom);
  const p = worldToScreen(view, 20000, 5000, {});
  near(p.x, 300, 1e-6);
  near(p.y, 500, 1e-6);
  assert.equal(clampView(view), view);
});

test('boxOnScreen tells what is worth drawing', () => {
  const view = viewOf(1000, 600);
  zoomAt(view, 10, 500, 300);
  assert.ok(boxOnScreen(view, -500, -500, 500, 500));
  assert.ok(!boxOnScreen(view, 90000, 60000, 91000, 61000));
});

test('pickAt takes the nearest item within reach', () => {
  const view = viewOf(1000, 600);
  const items = [{ id: 'a', x: 0, z: 0 }, { id: 'b', x: 3000, z: 0 }, { id: 'c', x: -60000, z: 20000 }];
  const at = worldToScreen(view, 1000, 0, {});
  assert.equal(pickAt(view, at.x, at.y, items, 30).id, 'a');
  const far = worldToScreen(view, 40000, -30000, {});
  assert.equal(pickAt(view, far.x, far.y, items, 30), null);
  const c = worldToScreen(view, -60000, 20000, {});
  assert.equal(pickAt(view, c.x + 10, c.y - 10, items, 30).id, 'c');
  assert.equal(pickAt(view, c.x + 10, c.y - 10, items, 30, 2), null, 'only the first `count` items are looked at');
});

test('pickAt gives a moving contact a head start, but not past the reach', () => {
  const view = viewOf(1000, 600);
  const town = { id: 'town', x: 0, z: 0 }, contact = { id: 'contact', x: 2500, z: 0, bias: 8 };
  const p = worldToScreen(view, 1000, 0, {});                  // nearer the town by a few pixels
  assert.equal(pickAt(view, p.x, p.y, [town], 30).id, 'town');
  assert.equal(pickAt(view, p.x, p.y, [town, contact], 30).id, 'contact');
  assert.equal(pickAt(view, p.x - 200, p.y, [contact], 30), null);
});

test('town names appear as the map comes closer: cities always', () => {
  const far = viewOf(600, 300), close = viewOf(600, 300);
  zoomAt(close, 6, 300, 150);
  const city = { size: 3 }, town = { size: 2 }, village = { size: 1 };
  assert.ok(townShown(city, far) && !townShown(town, far) && !townShown(village, far));
  assert.ok(townShown(city, close) && townShown(town, close) && townShown(village, close));
});

function assertNoOverlap(labels) {
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i], b = labels[j];
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      assert.ok(apart, `${a.item.name} and ${b.item.name} overlap`);
    }
  }
}
test('labels never overlap, and stay on the screen', () => {
  for (const [W, H, zoom] of [[1366, 768, 1], [844, 390, 1], [844, 390, 3], [390, 844, 2]]) {
    const view = viewOf(W, H);
    zoomAt(view, zoom, W / 2, H / 2);
    const labels = placeLabels(TOWNS.map(town => ({ ...town, fontPx: 11 })), view);
    assert.ok(labels.length >= 3, 'some labels fit');
    assertNoOverlap(labels);
    for (const label of labels) assert.ok(label.x >= 0 && label.y >= 0 && label.x + label.w <= W && label.y + label.h <= H);
  }
});

test('when names crowd, the city wins', () => {
  const view = viewOf(800, 400);
  // a city and four villages on top of each other: only so many names fit round one spot
  const items = [];
  for (let i = 0; i < 30; i++) items.push({ name: 'Village number ' + i, size: 1, x: i * 40, z: i * 30, fontPx: 11 });
  items.push({ name: 'Metropolis', size: 3, x: 500, z: 400, fontPx: 13 });
  const labels = placeLabels(items, view);
  assert.ok(labels.length < items.length, 'not everything fits');
  assert.equal(labels[0].item.name, 'Metropolis');
  assertNoOverlap(labels);
  // an explicit rank beats size
  items[3].rank = 99;
  assert.equal(placeLabels(items, view)[0].item.name, 'Village number 3');
});

test('labels keep clear of what is already there, and the output array is reused', () => {
  const view = viewOf(800, 400);
  const item = { name: 'Alone', size: 2, x: 0, z: 0, fontPx: 12 };
  const out = [];
  const free = placeLabels([item], view, { out });
  assert.equal(free, out);
  assert.equal(free.length, 1);
  assert.equal(free[0].spot, 0, 'the first choice is to the right of the mark');
  assert.ok(free[0].x > 400);
  const first = free[0];
  // the right-hand spot is taken: the label moves somewhere else
  const taken = [{ x: first.x, y: first.y, w: first.w, h: first.h }];
  const moved = placeLabels([item], view, { out, taken });
  assert.equal(moved.length, 1);
  assert.equal(moved[0], first, 'the same object is refilled');
  assert.ok(!overlaps(taken, 1, moved[0].x, moved[0].y, moved[0].w, moved[0].h));
  // everything round the mark is taken: no label
  assert.equal(placeLabels([item], view, { out, taken: [{ x: 0, y: 0, w: 800, h: 400 }] }).length, 0);
  // a measure function sets the width
  const wide = placeLabels([item], view, { measure: () => 300 });
  assert.ok(wide[0].w >= 300);
});

test('the graticule: half degrees from afar, quarters close in, inside the map box', () => {
  const view = viewOf(1366, 768);
  assert.equal(graticuleStepDeg(view), 0.5);
  const far = graticule(view);
  assert.deepEqual(far.lons, [30.5, 31, 31.5, 32, 32.5, 33, 33.5]);
  assert.deepEqual(far.lats, [46, 46.5, 47]);
  zoomAt(view, 4, 683, 384);
  const close = graticule(view, far);
  assert.equal(close, far, 'the same object is refilled');
  assert.equal(close.step, 0.25);
  assert.ok(close.lons.length >= 2 && close.lats.length >= 1);
  for (const lon of close.lons) {
    assert.ok(lon >= BOX.lon0 && lon <= BOX.lon1 && Math.abs(lon / 0.25 - Math.round(lon / 0.25)) < 1e-9);
    const x = worldToScreen(view, lonToX(lon), 0, {}).x;
    assert.ok(x >= -1 && x <= 1367, 'a line that is drawn is on the screen');
  }
  for (const lat of close.lats) {
    const y = worldToScreen(view, 0, latToZ(lat), {}).y;
    assert.ok(y >= -1 && y <= 769);
  }
});

test('positions and angles are written the way a chart writes them', () => {
  assert.equal(formatLon(31.5), '31°30′E');
  assert.equal(formatLat(46.75), '46°45′N');
  assert.equal(formatLat(47), '47°00′N');
  assert.equal(formatLon(-0.999), '1°00′W');
  const odesa = place(46.4825, 30.7233);
  assert.equal(formatPosition(odesa.x, odesa.z), '46°29′N 30°43′E');
  assert.equal(formatBearing(7.4), '007°');
  assert.equal(formatBearing(359.7), '000°');
  assert.equal(formatHour(19.4), '19:24');
  assert.equal(formatHour(24.5), '00:30');
});

test('the scale bar is a round length that fits', () => {
  const view = viewOf(1366, 768);
  const bar = scaleBar(view, 150);
  assert.equal(bar.m, 20000);
  assert.equal(bar.label, '20 km');
  near(bar.px, 20000 / view.mPerPx, 1e-9);
  assert.ok(bar.px <= 150);
  view.mPerPx = 3;
  assert.equal(scaleBar(view, 150).label, '200 m');
  for (let m = 5; m < 500; m *= 1.37) {
    view.mPerPx = m;
    const b = scaleBar(view, 150);
    assert.ok(b.px <= 150 && b.px > 150 * 0.39, `at ${m.toFixed(1)} m/px the bar is ${b.px.toFixed(0)} px`);
    assert.ok([1, 2, 5].includes(Number(String(b.m)[0])));
  }
});

test('distance, bearing and time to fly', () => {
  near(distanceM(0, 0, 3000, 4000), 5000);
  near(bearingDeg(0, 0, 0, -1000), 0);
  near(bearingDeg(0, 0, 1000, 0), 90);
  near(bearingDeg(0, 0, 0, 1000), 180);
  near(bearingDeg(0, 0, -1000, 0), 270);
  near(etaSeconds(7500, 75), 100);
  assert.equal(etaSeconds(7500, 0), Infinity);
  assert.equal(formatEta(165), '2:45');
  assert.equal(formatEta(3727), '1:02:07');
  assert.equal(formatEta(Infinity), '--:--');
  assert.equal(formatKm(849), '850 m');
  assert.equal(formatKm(12449), '12.4 km');
  assert.equal(formatKm(128400), '128 km');
});

test('the nearest open base skips a closed one', () => {
  const bases = [{ id: 'near', x: 1000, z: 0, closedUntil: 500 }, { id: 'far', x: 9000, z: 0, closedUntil: 0 }];
  assert.equal(nearestOpenBase(bases, 0, 0, 100).id, 'far');
  assert.equal(nearestOpenBase(bases, 0, 0, 600).id, 'near');
  assert.equal(nearestOpenBase([bases[0]], 0, 0, 100), null);
});

test('known air defence: only what is alive and has been seen', () => {
  const state = newState(1);
  const add = (kind, cls, more) => state.ents.push(Object.assign(newEntity(state.nextId++, kind, cls, 'ru'), more));
  add('tor', 'ground', { x: 100, z: 200, seen: true });
  add('strela', 'ground', { seen: false });
  add('manpads', 'ground', { seen: true, alive: false });
  add('truck', 'ground', { seen: true });
  add('geran2', 'air', { seen: true });
  const rings = knownThreatRings(state);
  assert.equal(rings.length, 1);
  assert.deepEqual({ ...rings[0], id: 0 }, { id: 0, kind: 'tor', name: GROUND.tor.name, x: 100, z: 200, rangeM: GROUND.tor.rangeM, sam: 'radar' });
});

test('the intercept point is where chaser and target arrive together', () => {
  const target = { x: 20000, z: 0, yaw: 0, speed: 50 };       // going north, 20 km east of the chaser
  const meet = interceptAt(0, 0, 75, target);
  assert.ok(meet.t > 0);
  near(Math.hypot(meet.x, meet.z), 75 * meet.t, 1e-3);         // the chaser gets there in the same time
  near(meet.x, 20000, 1e-6);
  near(meet.z, -50 * meet.t, 1e-6);
  // a target running away faster than the chaser is never caught
  assert.equal(interceptAt(0, 0, 40, { x: 0, z: -5000, yaw: 0, speed: 50 }), null);
  // one coming straight at the chaser is met in between
  const headOn = interceptAt(0, 0, 75, { x: 0, z: -12500, yaw: Math.PI, speed: 50 });
  near(headOn.t, 100, 1e-6);
  near(headOn.z, -7500, 1e-3);
});

test('fuel range follows the fuel on board', () => {
  const state = newState(1);
  const full = fuelRangeM(state);
  near(full, HELI.FUEL_L / (HELI.BURN_L_PER_S_CRUISE * HELI.FUEL_TIME_SCALE) * HELI.CRUISE_SPEED_MS, 1e-6);
  state.heli.fuelL /= 2;
  near(fuelRangeM(state), full / 2, 1e-6);
  state.heli.fuelL = -5;
  assert.equal(fuelRangeM(state), 0);
});

test('contours: a disc gives one closed ring of the right size', () => {
  const w = 40, h = 30, field = new Uint8Array(w * h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) field[r * w + c] = Math.hypot(c - 20, r - 15) < 8.5 ? 255 : 0;
  const lines = traceContours(field, w, h, 127.5);
  assert.equal(lines.length, 1);
  const line = lines[0];
  near(line[0], line[line.length - 2], 1e-6);
  near(line[1], line[line.length - 1], 1e-6);
  for (let i = 0; i < line.length; i += 2) {
    const d = Math.hypot(line[i] - 20, line[i + 1] - 15);
    assert.ok(d > 7.4 && d < 9.2, `a point of the ring is ${d.toFixed(2)} cells from the middle`);
  }
  // two separate blobs give two lines, a blob cut by the edge an open one
  const two = new Uint8Array(w * h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) two[r * w + c] = Math.hypot(c - 8, r - 8) < 4 || c > 33 ? 255 : 0;
  const pair = traceContours(two, w, h, 127.5);
  assert.equal(pair.length, 2);
  const open = pair.find(l => Math.abs(l[0] - l[l.length - 2]) > 1e-6 || Math.abs(l[1] - l[l.length - 1]) > 1e-6);
  assert.ok(open, 'the line along the strip at the edge is open');
  assert.equal(open.length / 2, h, 'and runs the whole height');
});

test('simplifyLine drops what does not bend the line', () => {
  const straight = new Float32Array([0, 0, 10, 0.2, 20, -0.1, 30, 0, 40, 0]);
  assert.deepEqual([...simplifyLine(straight, 1)], [0, 0, 40, 0]);
  const corner = new Float32Array([0, 0, 10, 0, 20, 0, 20, 10, 20, 20]);
  assert.deepEqual([...simplifyLine(corner, 1)], [0, 0, 20, 0, 20, 20]);
  const zigzag = new Float32Array([0, 0, 10, 3, 20, -3, 30, 3, 40, 0]);
  assert.equal(simplifyLine(zigzag, 1).length, zigzag.length, 'every bend bigger than the tolerance stays');
  assert.deepEqual([...simplifyLine(zigzag, 5)], [0, 0, 40, 0]);
});

function syntheticMap() {
  // west third: sea; the rest land rising to the east; the south-east quarter Russian-held; a town in the middle
  const n = GRID_W * GRID_H;
  const layers = [];
  for (let i = 0; i < 9; i++) layers.push(new Uint8Array(n));
  const h = new Float32Array(n), shoreDepth = new Uint8Array(n);
  const coast = Math.floor(GRID_W / 3);
  for (let r = 0; r < GRID_H; r++) {
    for (let c = 0; c < GRID_W; c++) {
      const i = r * GRID_W + c;
      if (c < coast) {
        layers[COVER.water][i] = 255;
        shoreDepth[i] = Math.min(255, coast - c);
      } else {
        h[i] = (c - coast) * 0.05;
        layers[COVER.crop][i] = 200;
        if (c > GRID_W * 0.6 && r > GRID_H / 2) layers[COVER.occupied][i] = 255;
        if (Math.hypot(c - 1000, r - 300) < 12) layers[COVER.built][i] = 255;
      }
    }
  }
  return { h, shoreDepth, layers };
}

test('the chart: sea is blue, land is not, held ground is red, the front is a bright line', () => {
  const map = syntheticMap();
  const rgba = new Uint8ClampedArray(GRID_W * GRID_H * 4);
  assert.equal(shadeChart(map, rgba), rgba);
  const pixel = (c, r) => [...rgba.subarray((r * GRID_W + c) * 4, (r * GRID_W + c) * 4 + 4)];
  const sea = pixel(100, 500), shallows = pixel(Math.floor(GRID_W / 3) - 2, 500), land = pixel(900, 200), held = pixel(1800, 800), town = pixel(1000, 300);
  for (const p of [sea, shallows, land, held, town]) assert.equal(p[3], 255);
  assert.ok(sea[2] > sea[0] * 2 && sea[2] > sea[1], 'deep water is blue-black');
  assert.ok(shallows[2] > sea[2] + 15, 'the shallows are lighter than the deep');
  assert.ok(land[1] >= land[2] && land[1] > sea[1], 'fields are olive');
  assert.ok(held[0] > held[1] * 1.3 && held[0] > land[0] + 15, 'held ground is tinted red');
  assert.ok(town[0] > land[0] + 40, 'a town is lighter and warmer than the fields');
  // the front: the north edge of the held quarter, where free land is across the line
  const frontRow = GRID_H / 2 + 1;
  const front = pixel(1700, frontRow), inside = pixel(1700, frontRow + 40);
  assert.ok(front[0] > 200 && front[0] > inside[0] + 60, 'the front line is bright red');
  // hatching: along a row of held ground the red goes up and down with a period of six pixels
  let hatched = 0;
  for (let c = 1600; c < 1660; c++) if (pixel(c, 900)[0] > pixel(c + 1, 900)[0] + 10) hatched++;
  assert.equal(hatched, 10);
});

test('prepareLines: roads and rails in world metres, the front and the coast traced from the grid', () => {
  const lines = { roads: [[[30.3, 47.25], [31.95, 46.625], [33.6, 46.0]]], rails: [[[31, 46.5], [32, 46.5]]] };
  const plain = prepareLines(lines);
  assert.equal(plain.roads.length, 1);
  const whole = v => Math.round(v) || 0;
  assert.deepEqual([...plain.roads[0].pts].map(whole), [-HALF_W_M, -HALF_H_M, 0, 0, HALF_W_M, HALF_H_M].map(whole));
  assert.equal(plain.roads[0].minX, plain.roads[0].pts[0]);
  assert.equal(plain.roads[0].maxZ, plain.roads[0].pts[5]);
  assert.equal(plain.rails.length, 1);
  assert.deepEqual([plain.front.length, plain.rear.length, plain.coast.length, plain.coastFar.length], [0, 0, 0, 0]);
  assert.deepEqual(prepareLines(null).roads, []);

  const traced = prepareLines(lines, syntheticMap());
  const coastX = (Math.floor(GRID_W / 3) - 0.5 + 0.5) * CELL_X_M - HALF_W_M;
  assert.ok(traced.coast.length >= 1 && traced.coastFar.length >= 1);
  for (const chunk of traced.coast) for (let i = 0; i < chunk.pts.length; i += 2) near(chunk.pts[i], coastX, CELL_X_M);
  // the held quarter: its north and west edges face free land (the front); its east and south edges are the map's edge
  assert.ok(traced.front.length >= 1);
  const frontZ = (GRID_H / 2 + 0.5 + 0.5) * CELL_Z_M - HALF_H_M;
  let alongNorth = 0;
  for (const chunk of traced.front) {
    assert.ok(chunk.minX <= chunk.maxX && chunk.minZ <= chunk.maxZ);
    for (let i = 0; i < chunk.pts.length; i += 2) if (Math.abs(chunk.pts[i + 1] - frontZ) < CELL_Z_M) alongNorth++;
  }
  assert.ok(alongNorth >= 2, 'the front runs along the north edge of the held ground');
  // long lines are cut into pieces that can be skipped one by one
  const long = { roads: [Array.from({ length: 200 }, (_, i) => [30.3 + i * 0.016, 46.5])] };
  const cut = prepareLines(long).roads;
  assert.ok(cut.length >= 4);
  for (let i = 1; i < cut.length; i++) {
    const before = cut[i - 1].pts;
    assert.equal(cut[i].pts[0], before[before.length - 2], 'each piece starts where the last one ended');
  }
});
