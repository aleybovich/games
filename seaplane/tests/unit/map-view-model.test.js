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
