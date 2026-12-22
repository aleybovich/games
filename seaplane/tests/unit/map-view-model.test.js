// The nav map's camera and drawing helpers (js/core/map-view-model.js): following, zoom about a point, pan,
// re-centring (by the button only), the tile level and the tiles a map of any shape shows, the range ring, bearing
// and distance, the clipping of the course line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/map-view-model.js');
const {
  defaultMapViewConfig, createMapCamera, updateMapCamera, zoomMapCamera, panMapCamera, setMapCameraRadius,
  recentreMapCamera, mapTileLevel, mapTileLevelFor, mapTileShows, mapTileCount, mapRingM, formatMapMetres, mapBearingDeg,
  mapDistanceStep, formatMapDistance, formatMapBearing, clipMapSegment, clipMapSegmentBox, mapEdgePoint, mapEdgePointBox,
  wrapAngleRad,
} = globalThis;

const CFG = defaultMapViewConfig();
const SIZE = 200; // map side, CSS px
const close = (a, b, tol, label) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b}`);

/** Offset from the map centre (px) of a world point, as nav-map.js projects it. */
function screenOffset(cam, wx, wz) {
  const k = SIZE / (2 * cam.radiusM), dx = wx - cam.cx, dz = wz - cam.cz, c = Math.cos(cam.rot), s = Math.sin(cam.rot);
  return [k * (dx * c + dz * s), k * (-dx * s + dz * c)];
}
/** World point at an offset from the map centre (the inverse of screenOffset). */
function worldAt(cam, ax, ay) {
  const k = SIZE / (2 * cam.radiusM), c = Math.cos(cam.rot), s = Math.sin(cam.rot);
  return [cam.cx + (ax * c - ay * s) / k, cam.cz + (ax * s + ay * c) / k];
}

test('the zoom range reaches 150 m across and 12.8 km across; the radius is clamped', () => {
  assert.equal(CFG.minRadiusM * 2, 150);
  assert.equal(CFG.maxRadiusM * 2, 12800);
  assert.equal(createMapCamera(CFG, 10).radiusM, CFG.minRadiusM);
  assert.equal(createMapCamera(CFG, 1e6).radiusM, CFG.maxRadiusM);
  assert.equal(createMapCamera(CFG, NaN).radiusM, CFG.defaultRadiusM);
  const cam = createMapCamera(CFG, 1600);
  assert.equal(setMapCameraRadius(cam, CFG, 20), true);
  assert.equal(cam.radiusM, 75);
  assert.equal(setMapCameraRadius(cam, CFG, 20), false, 'no change at the limit');
});

test('a following camera sits on the aircraft, heading-up', () => {
  const cam = createMapCamera(CFG, 1600);
  assert.equal(updateMapCamera(cam, CFG, 120, -40, 1.2, 0), false);
  assert.deepEqual([cam.cx, cam.cz, cam.rot, cam.follow], [120, -40, 1.2, true]);
});

test('zooming about the centre keeps following; about another point keeps that point under it and lets go', () => {
  const cam = createMapCamera(CFG, 1600);
  updateMapCamera(cam, CFG, 500, 300, 0.7, 0);
  const near = CFG.keepFollowingShare * SIZE * 0.9; // a pinch roughly about the middle
  assert.equal(zoomMapCamera(cam, CFG, 2, near * 0.6, -near * 0.6, SIZE), true);
  assert.equal(cam.radiusM, 800);
  assert.equal(cam.follow, true, 'within keepFollowingShare of the side from the centre');
  assert.deepEqual([cam.cx, cam.cz], [500, 300], 'about the centre: still on the aircraft');
  const anchor = [60, -30];
  const before = worldAt(cam, ...anchor);
  assert.equal(zoomMapCamera(cam, CFG, 1.7, ...anchor, SIZE), true);
  assert.equal(cam.follow, false);
  const after = screenOffset(cam, ...before);
  close(after[0], anchor[0], 1e-9, 'x stays under the fingers');
  close(after[1], anchor[1], 1e-9, 'y stays under the fingers');
  // once let go, a point near the centre stays under the fingers too
  const close2 = [3, 2];
  const under = worldAt(cam, ...close2);
  assert.equal(zoomMapCamera(cam, CFG, 1.3, ...close2, SIZE), true);
  const kept = screenOffset(cam, ...under);
  close(kept[0], close2[0], 1e-9, 'x near the centre stays under the fingers');
  close(kept[1], close2[1], 1e-9, 'y near the centre stays under the fingers');
  // zooming out again past the limit stops at the limit
  assert.equal(zoomMapCamera(cam, CFG, 1e-6, 0, 0, SIZE), true);
  assert.equal(cam.radiusM, CFG.maxRadiusM);
  assert.equal(zoomMapCamera(cam, CFG, 0.5, 0, 0, SIZE), false);
  assert.equal(zoomMapCamera(cam, CFG, 0, 0, 0, SIZE), false, 'a bad factor is ignored');
});

test('a pan moves the map with the fingers, in the rotated frame, and lets go of the aircraft', () => {
  const cam = createMapCamera(CFG, 1000);
  updateMapCamera(cam, CFG, 0, 0, Math.PI / 2, 0); // heading east: east is up
  const point = worldAt(cam, 20, 10);
  panMapCamera(cam, 15, -25, SIZE);
  assert.equal(cam.follow, false);
  const moved = screenOffset(cam, ...point);
  close(moved[0], 35, 1e-9, 'x moved with the fingers');
  close(moved[1], -15, 1e-9, 'y moved with the fingers');
  // a detached camera stays where it was put while the aircraft flies on
  updateMapCamera(cam, CFG, 900, 900, 0, 1000);
  close(cam.rot, Math.PI / 2, 1e-12, 'rotation frozen');
  assert.notEqual(cam.cx, 900);
});

test('a map the pilot moved stays where it was put, however long it is left alone; the button glides it back', () => {
  const cam = createMapCamera(CFG, 1000);
  updateMapCamera(cam, CFG, 0, 0, 0, 0);
  panMapCamera(cam, 50, 0, SIZE);
  const startX = cam.cx;
  for (const t of [1000, 13000, 3600e3, 24 * 3600e3]) {
    assert.equal(updateMapCamera(cam, CFG, 500, 500, 1, t), false, `still at ${t} ms`);
    assert.deepEqual([cam.follow, cam.cx, cam.cz, cam.rot], [false, startX, 0, 0], 'no timer brings it back');
  }
  const t = 5000;
  recentreMapCamera(cam, t, true);
  assert.equal(updateMapCamera(cam, CFG, 0, 0, 0.4, t), true, 'gliding');
  assert.equal(cam.follow, true);
  close(cam.cx, startX, 1e-9, 'the glide starts where the map was');
  updateMapCamera(cam, CFG, 0, 0, 0.4, t + CFG.recentreS * 500);
  assert.ok(cam.cx > startX && cam.cx < 0, 'half way');
  assert.equal(updateMapCamera(cam, CFG, 0, 0, 0.4, t + CFG.recentreS * 1000), false, 'arrived');
  assert.deepEqual([cam.cx, cam.cz, cam.rot], [0, 0, 0.4]);
});

test('re-centring at once, or by the button, follows the aircraft again', () => {
  const cam = createMapCamera(CFG, 1000);
  panMapCamera(cam, 10, 10, SIZE);
  recentreMapCamera(cam, 0, false);
  updateMapCamera(cam, CFG, 7, 8, 0.1, 0);
  assert.deepEqual([cam.cx, cam.cz, cam.rot, cam.follow], [7, 8, 0.1, true]);
  panMapCamera(cam, 10, 10, SIZE);
  recentreMapCamera(cam, 50, true);
  assert.equal(updateMapCamera(cam, CFG, 7, 8, 0.1, 60), true, 'the button glides');
});

test('the glide back turns the short way round', () => {
  const cam = createMapCamera(CFG, 1000);
  updateMapCamera(cam, CFG, 0, 0, 3.0, 0);
  panMapCamera(cam, 1, 0, SIZE);
  recentreMapCamera(cam, 0, true);
  updateMapCamera(cam, CFG, 0, 0, -3.0, CFG.recentreS * 500);
  assert.ok(Math.abs(wrapAngleRad(cam.rot - Math.PI)) < 0.3, `through 180 degrees, not through 0: ${cam.rot}`);
});

test('the tile level is the coarsest that is sharp enough; closer zooms use finer tiles', () => {
  const levels = CFG.tileLevels;
  const at = radiusM => mapTileLevel(levels, (2 * radiusM) / 420, CFG.maxUpscale);
  assert.equal(at(6400), 0);
  assert.equal(at(1600), 0);
  assert.equal(at(800), 1);
  assert.equal(at(400), 2);
  assert.equal(at(200), 3);
  assert.equal(at(100), 4);
  assert.equal(at(75), 4, 'the finest level at the closest zoom');
  // at the closest zoom the finest tiles are upscaled at most about 2.2 times on a phone-sized map
  const finest = levels[levels.length - 1];
  assert.ok(finest.sizeM / finest.px / ((2 * CFG.minRadiusM) / 420) < 2.3);
});

test('the range ring is a round number near half the radius', () => {
  assert.equal(mapRingM(1600, CFG), 1000);
  assert.equal(mapRingM(800, CFG), 500);
  assert.equal(mapRingM(75, CFG), 50);
  assert.equal(mapRingM(6400, CFG), 2500);
  assert.equal(formatMapMetres(2500), '2.5 km');
  assert.equal(formatMapMetres(50), '50 m');
});

test('bearing and distance as the map shows them', () => {
  close(mapBearingDeg(0, 0, 0, -100), 0, 1e-9, 'north');
  close(mapBearingDeg(0, 0, 100, 0), 90, 1e-9, 'east');
  close(mapBearingDeg(0, 0, 0, 100), 180, 1e-9, 'south');
  close(mapBearingDeg(0, 0, -100, 0), 270, 1e-9, 'west');
  assert.equal(formatMapBearing(4.4), '004°');
  assert.equal(formatMapBearing(359.7), '000°');
  assert.equal(mapDistanceStep(643), 640);
  assert.equal(formatMapDistance(mapDistanceStep(643)), '640 m');
  assert.equal(formatMapDistance(mapDistanceStep(3249)), '3.2 km');
  assert.equal(formatMapDistance(mapDistanceStep(14260)), '14 km');
});

test('the course line is clipped to the map; the edge point lies on the rim toward the target', () => {
  const out = [0, 0, 0, 0];
  assert.equal(clipMapSegment(50, 50, 150, 50, 10, 190, out), true);
  assert.deepEqual(out, [50, 50, 150, 50], 'inside: unchanged');
  assert.equal(clipMapSegment(100, 100, 400, 100, 10, 190, out), true);
  assert.deepEqual(out, [100, 100, 190, 100], 'ends on the rim');
  assert.equal(clipMapSegment(-100, 100, 400, 100, 10, 190, out), true);
  assert.deepEqual(out, [10, 100, 190, 100], 'crosses the whole map');
  assert.equal(clipMapSegment(-100, -100, -50, 300, 10, 190, out), false, 'misses the map');
  const edge = mapEdgePoint(100, 100, 100, -500, 10, 190, [0, 0]);
  assert.deepEqual(edge, [100, 10]);
  const corner = mapEdgePoint(100, 100, 400, 400, 10, 190, [0, 0]);
  assert.deepEqual(corner, [190, 190]);
});

test('the tiles a map of any shape shows: every tile under it at any rotation, and none far from it', () => {
  const T = 100;
  for (const [halfW, halfH] of [[300, 300], [600, 200], [150, 500]]) {
    for (const rot of [0, 0.4, Math.PI / 4, 1.2, Math.PI / 2, 2.6]) {
      const cx = 37, cz = -412, c = Math.cos(rot), s = Math.sin(rot);
      // points of the map (in its own frame), as world points: the tile under each must show
      for (let u = -1; u <= 1; u += 0.125) for (let v = -1; v <= 1; v += 0.125) {
        const ax = u * halfW, ay = v * halfH;
        const wx = cx + ax * c - ay * s, wz = cz + ax * s + ay * c;
        assert.ok(mapTileShows(Math.floor(wx / T), Math.floor(wz / T), T, cx, cz, c, s, halfW, halfH), `tile under (${u}, ${v}) at rot ${rot}`);
      }
      // and the tiles counted as shown are not many more than the map's area in tiles
      let shown = 0;
      for (let tz = -20; tz <= 20; tz++) for (let tx = -20; tx <= 20; tx++) if (mapTileShows(tx, tz, T, cx, cz, c, s, halfW, halfH)) shown++;
      assert.ok(shown <= mapTileCount(2 * halfW, 2 * halfH, T), `${shown} tiles shown, at most ${mapTileCount(2 * halfW, 2 * halfH, T)} expected`);
      assert.ok(!mapTileShows(Math.floor((cx + 3 * (halfW + halfH)) / T), Math.floor(cz / T), T, cx, cz, c, s, halfW, halfH), 'a far tile does not show');
    }
  }
});

test('a large map takes a coarser tile level before it would show more tiles than are kept', () => {
  const L = CFG.tileLevels, budget = L.map((lv, i) => (i ? 176 : 224));
  // a small square map: the level its scale asks for
  assert.equal(mapTileLevelFor(L, 1, CFG.maxUpscale, 300, 300, budget), mapTileLevel(L, 1, CFG.maxUpscale));
  // the same scale on a map ten times as wide and high: coarser, and within the budget
  const fine = mapTileLevel(L, 1, CFG.maxUpscale);
  const level = mapTileLevelFor(L, 1, CFG.maxUpscale, 3000, 3000, budget);
  assert.ok(level < fine, `coarser than ${fine}: ${level}`);
  assert.ok(mapTileCount(3000, 3000, L[level].sizeM) <= budget[level]);
  assert.ok(mapTileCount(3000, 3000, L[level + 1].sizeM) > budget[level + 1], 'and no coarser than it must be');
  // the coarsest level has no way out
  assert.equal(mapTileLevelFor(L, 100, CFG.maxUpscale, 1e6, 1e6, budget), 0);
});

test('the course line and the edge arrow on a map that is not square', () => {
  const seg = [0, 0, 0, 0];
  assert.equal(clipMapSegmentBox(-50, 50, 450, 50, 10, 10, 390, 190, seg), true);
  [10, 50, 390, 50].forEach((v, i) => close(seg[i], v, 1e-9, 'cut at the left and right edges of a wide map'));
  assert.equal(clipMapSegmentBox(200, -100, 200, 500, 10, 10, 390, 190, seg), true);
  [200, 10, 200, 190].forEach((v, i) => close(seg[i], v, 1e-9, 'and at its top and bottom'));
  assert.equal(clipMapSegmentBox(0, 195, 400, 195, 10, 10, 390, 190, seg), false, 'below the map');
  const out = [0, 0];
  assert.deepEqual(mapEdgePointBox(200, 100, 1200, 100, 10, 10, 390, 190, out), [390, 100]);
  assert.deepEqual(mapEdgePointBox(200, 100, 200, -900, 10, 10, 390, 190, out), [200, 10]);
  mapEdgePointBox(200, 100, 400, 300, 10, 10, 390, 190, out);
  assert.deepEqual(out, [290, 190], 'a diagonal leaves a wide map by its bottom');
  // the square forms are the same functions
  assert.equal(clipMapSegment(-50, 50, 450, 50, 10, 190, seg), true);
  [10, 50, 190, 50].forEach((v, i) => close(seg[i], v, 1e-9, 'the square form'));
  assert.deepEqual(mapEdgePoint(100, 100, 300, 100, 10, 190, out), [190, 100]);
});

/* ---------- tracking another aircraft (the buttons in the title bar: js/core/map-shortcuts.js) ---------- */
const { trackMapCamera, mapCameraHolds, mapTileCacheFor, mapMaxRadiusFor } = globalThis;

/** Redraws 15 times a second for `seconds`, the place tracked given by placeAt(t); returns the largest step of the centre (m). */
function trackFor(cam, seconds, t0, placeAt) {
  let step = 0;
  for (let i = 1; i <= Math.round(seconds * 15); i++) {
    const t = t0 + i / 15, [x, z] = placeAt(t), bx = cam.cx, bz = cam.cz;
    updateMapCamera(cam, CFG, 0, 0, 0, t * 1000, x, z);
    step = Math.max(step, Math.hypot(cam.cx - bx, cam.cz - bz));
  }
  return step;
}

test('tracking: the camera glides to the aircraft from where it is, then stays on it; the rotation is frozen', () => {
  const cam = createMapCamera(CFG, 1600);
  updateMapCamera(cam, CFG, 100, 200, 0.7, 0); // following the own aircraft, heading-up
  const radius = trackMapCamera(cam, CFG, 'captain:c1', 1000);
  assert.equal(radius, 1600);
  assert.equal(cam.follow, false);
  assert.equal(cam.track, 'captain:c1');
  assert.ok(mapCameraHolds(cam));
  assert.equal(updateMapCamera(cam, CFG, 100, 200, 0.7, 1000, 9100, -3800), true, 'on its way');
  close(cam.cx, 100, 1e-9, 'the first redraw does not jump');
  const far = Math.hypot(9000, 4000);
  const largest = trackFor(cam, 1.5, 1, () => [9100, -3800]);
  assert.ok(largest < far * 0.6, `no step is most of the way: ${largest}`);
  close(cam.cx, 9100, 1e-6, 'on the aircraft');
  close(cam.cz, -3800, 1e-6, 'on the aircraft');
  assert.equal(cam.rot, 0.7, 'the rotation stays as it was');
  // the own aircraft turns and flies on: the camera stays with the one tracked
  assert.equal(updateMapCamera(cam, CFG, 500, 900, 2.1, 3000, 9100, -3800), false);
  assert.deepEqual([cam.cx, cam.cz, cam.rot], [9100, -3800, 0.7]);
});

test('tracking: an aircraft in the cruise is followed with no lag', () => {
  const cam = createMapCamera(CFG, 1600);
  trackMapCamera(cam, CFG, 'a', 0);
  const at = t => [1000 + 60 * t, -500 - 20 * t]; // 63 m/s
  trackFor(cam, 2, 0, at);
  for (let i = 1; i <= 30; i++) {
    const t = 2 + i / 15, [x, z] = at(t);
    updateMapCamera(cam, CFG, 0, 0, 0, t * 1000, x, z);
    assert.deepEqual([cam.cx, cam.cz], [x, z]);
  }
});

test('tracking: a jump of the place (the aircraft came into the world 2 km from its track) is glided over', () => {
  const cam = createMapCamera(CFG, 1600);
  trackMapCamera(cam, CFG, 'a', 0);
  trackFor(cam, 1.5, 0, () => [0, 0]);
  assert.deepEqual([cam.cx, cam.cz], [0, 0]);
  updateMapCamera(cam, CFG, 0, 0, 0, 1567, 1500, 1400);
  assert.ok(Math.hypot(cam.cx, cam.cz) < 1300, `the centre did not jump the 2 km: ${cam.cx}, ${cam.cz}`);
  const largest = trackFor(cam, 1.5, 1.567, () => [1500, 1400]);
  assert.ok(largest < 1000, `glided: ${largest}`);
  assert.deepEqual([cam.cx, cam.cz], [1500, 1400]);
  // the small step at a mooring (the dock's place, then the aircraft 57 m off it) is glided over too
  updateMapCamera(cam, CFG, 0, 0, 0, 3200, 1557, 1400);
  assert.ok(cam.cx < 1557 && cam.cx > 1500, `on its way: ${cam.cx}`);
});

test('tracking: an aircraft with no place for a moment keeps the camera where it is, and is found again', () => {
  const cam = createMapCamera(CFG, 1600);
  trackMapCamera(cam, CFG, 'a', 0);
  trackFor(cam, 1.5, 0, () => [800, 800]);
  assert.equal(updateMapCamera(cam, CFG, 0, 0, 0, 2000, NaN, NaN), false);
  assert.deepEqual([cam.cx, cam.cz, cam.track], [800, 800, 'a']);
  trackFor(cam, 1.5, 2, () => [900, 800]);
  assert.deepEqual([cam.cx, cam.cz], [900, 800]);
  // tracked before it ever had a place: the camera waits where it was
  const waiting = createMapCamera(CFG, 1600);
  updateMapCamera(waiting, CFG, 10, 20, 0, 0);
  trackMapCamera(waiting, CFG, 'b', 0);
  updateMapCamera(waiting, CFG, 10, 20, 0, 100, NaN, NaN);
  assert.deepEqual([waiting.cx, waiting.cz], [10, 20]);
});

test('tracking: the map zooms to a radius that shows the aircraft in its surroundings, and only when it must', () => {
  for (const [from, to] of [[6400, CFG.trackMaxRadiusM], [75, CFG.trackMinRadiusM], [1600, 1600], [800, 800]]) {
    const cam = createMapCamera(CFG, from);
    assert.equal(trackMapCamera(cam, CFG, 'a', 0), to);
    assert.equal(cam.radiusM, from, 'not at once');
    trackFor(cam, 2, 0, () => [0, 0]);
    assert.equal(cam.radiusM, to, `${from} m`);
    assert.equal(cam.zoomTo, 0);
  }
  // the pilot's own zoom during the glide wins
  const cam = createMapCamera(CFG, 6400);
  trackMapCamera(cam, CFG, 'a', 0);
  updateMapCamera(cam, CFG, 0, 0, 0, 66, 0, 0);
  setMapCameraRadius(cam, CFG, 6400);
  trackFor(cam, 2, 0.066, () => [0, 0]);
  assert.equal(cam.radiusM, 6400);
});

test('tracking ends with a pan, a zoom about a point off the middle, and a re-centre; a zoom about the middle keeps it', () => {
  const tracked = () => {
    const cam = createMapCamera(CFG, 1600);
    trackMapCamera(cam, CFG, 'a', 0);
    trackFor(cam, 1.5, 0, () => [5000, 5000]);
    return cam;
  };
  let cam = tracked();
  panMapCamera(cam, 20, 0, SIZE);
  assert.deepEqual([cam.track, cam.follow, mapCameraHolds(cam)], [null, false, false], 'a pan lets go: the map stays where it was put');
  cam = tracked();
  assert.ok(zoomMapCamera(cam, CFG, 2, 3, 3, SIZE));
  assert.equal(cam.track, 'a', 'a zoom about the middle keeps it');
  assert.deepEqual([cam.cx, cam.cz, cam.radiusM], [5000, 5000, 800]);
  assert.ok(zoomMapCamera(cam, CFG, 2, 60, 0, SIZE));
  assert.equal(cam.track, null, 'a zoom about a point off the middle lets go');
  cam = tracked();
  assert.ok(setMapCameraRadius(cam, CFG, 3200));
  assert.equal(cam.track, 'a', 'the - and + buttons keep it');
  recentreMapCamera(cam, 5000, true);
  assert.deepEqual([cam.track, cam.follow], [null, true], 're-centre: back to the own aircraft');
  for (let i = 1; i <= 10; i++) updateMapCamera(cam, CFG, 40, 50, 0, 5000 + i * 66);
  assert.deepEqual([cam.cx, cam.cz], [40, 50]);
});

/* ---------- the whole map shows terrain: the base, the coarse cache, the widest zoom of a strip ---------- */
test('the base tiles are larger and coarser than every level of the map, and few cover the widest map', () => {
  const base = CFG.baseTile, coarsest = CFG.tileLevels[0];
  assert.ok(base.sizeM > coarsest.sizeM && base.sizeM / base.px > coarsest.sizeM / coarsest.px);
  // the tall large map of a phone held upright (362 x 783 px) at the widest zoom, with the margin for a turn
  const k = 2 * CFG.maxRadiusM / 362 * 1.2;
  assert.ok(mapTileCount(362 * k, 783 * k, base.sizeM) <= 40, `base tiles: ${mapTileCount(362 * k, 783 * k, base.sizeM)}`);
});

test('the coarsest level\'s cache holds what the map shows at every size and zoom, with tiles to spare', () => {
  const T = CFG.tileLevels[0].sizeM, base = 280;
  assert.equal(mapTileCacheFor(100, base, CFG.tileKeepShare), base, 'a small map: the cache as it was');
  const panels = [[152, 120], [362, 783], [816, 329], [1268, 660], [1908, 1030], [3428, 1380], [816, 96], [96, 783]];
  for (const [w, h] of panels) {
    const radiusM = mapMaxRadiusFor(CFG, w, h), k = 2 * radiusM / Math.min(w, h) * 1.2;
    const shown = mapTileCount(w * k, h * k, T), kept = mapTileCacheFor(shown, base, CFG.tileKeepShare);
    assert.ok(kept * 0.75 >= shown, `${w}x${h}: the quarter dropped when the cache is full is never a tile shown (${shown} of ${kept})`);
    assert.ok(kept <= 480, `${w}x${h}: the cache stays bounded: ${kept}`);
  }
});

test('the widest zoom: 6400 m for every panel near a square, less for a strip, never under the closest', () => {
  assert.equal(mapMaxRadiusFor(CFG, 152, 120), CFG.maxRadiusM);
  assert.equal(mapMaxRadiusFor(CFG, 362, 783), CFG.maxRadiusM, 'the tall large map of a phone');
  assert.equal(mapMaxRadiusFor(CFG, 816, 329), CFG.maxRadiusM, 'the wide large map of a phone held sideways');
  assert.equal(mapMaxRadiusFor(CFG, 1268, 660), CFG.maxRadiusM);
  const strip = mapMaxRadiusFor(CFG, 816, 96);
  assert.ok(strip < CFG.maxRadiusM);
  close(2 * strip * 816 / 96, CFG.maxLongSideM, 1e-6, 'a strip shows 32 km along its longer side');
  assert.equal(mapMaxRadiusFor(CFG, 96, 816), strip, 'the same for a tall strip');
  assert.equal(mapMaxRadiusFor(CFG, 4000, 1), CFG.minRadiusM);
  assert.equal(mapMaxRadiusFor(CFG, 0, 0), CFG.maxRadiusM);
});
