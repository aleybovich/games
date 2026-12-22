// The flash detector (js/core/flash-probe-model.js): a part of the picture that turns white, blank, or much brighter or darker for
// a moment and comes back is a flash; white that comes in slowly, or stays, is scenery.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/flash-probe-model.js');
const {
  defaultFlashConfig, flashGridStats, flashTiles, flashFrameStats, createFlashDetector, flashDetectorStep,
  flashTileMap, flashHitLine, flashEventsBetween, allFinite,
} = globalThis;

const CFG = defaultFlashConfig();
const TILE_COUNT = CFG.tilesX * CFG.tilesY;

/** A grid of RGBA bytes: paint(x, y) -> [r, g, b]. */
function grid(paint) {
  const rgba = new Uint8ClampedArray(CFG.cols * CFG.rows * 4);
  for (let y = 0; y < CFG.rows; y++) {
    for (let x = 0; x < CFG.cols; x++) {
      const [r, g, b] = paint(x, y);
      rgba.set([r, g, b, 255], (y * CFG.cols + x) * 4);
    }
  }
  return rgba;
}
// a picture with detail in every tile: a dark checker of two greens
const scenery = (x, y) => ((x + y) % 2 ? [40, 90, 60] : [70, 130, 90]);
const WHITE = [250, 250, 250];

function statsOf(paint) {
  return flashGridStats(grid(paint), CFG, flashTiles(CFG));
}

/** Runs frames [{ t, paint }] through a new detector; returns the hits. */
function run(frames) {
  const detector = createFlashDetector(CFG);
  const hits = [];
  for (const f of frames) {
    const hit = flashDetectorStep(detector, f.t, statsOf(f.paint));
    if (hit) hits.push(hit);
  }
  return hits;
}

/** Frames at 60 per second from t0 to t1 with one picture. */
function span(t0, t1, paint) {
  const out = [];
  for (let t = t0; t < t1 - 1e-9; t += 1 / 60) out.push({ t, paint });
  return out;
}

test('the grid statistics tell white, textured and flat tiles apart', () => {
  const tiles = statsOf((x, y) => (x < CFG.cols / 2 ? WHITE : scenery(x, y)));
  assert.equal(tiles.length, TILE_COUNT);
  assert.equal(tiles[0].white, 1, 'a white tile');
  assert.ok(tiles[0].spread < CFG.flatSpread, 'a white tile is flat');
  assert.equal(tiles[3].white, 0, 'a tile of scenery');
  assert.ok(tiles[3].spread >= CFG.texturedSpread, 'scenery has detail');
  assert.equal(flashFrameStats(tiles).white, 0.5);
});

test('the whole screen white for half a second, then back: one flash', () => {
  const hits = run([...span(0, 1, scenery), ...span(1, 1.5, () => WHITE), ...span(1.5, 2.5, scenery)]);
  assert.equal(hits.length, 1);
  const hit = hits[0];
  assert.equal(hit.kind, 'white');
  assert.equal(hit.share, 1, 'every tile');
  assert.ok(Math.abs(hit.durationS - 0.5) < 0.05, `half a second, got ${hit.durationS}`);
  assert.equal(hit.peakWhite, 1);
});

test('one frame of white is a flash too', () => {
  const hits = run([...span(0, 1, scenery), { t: 1, paint: () => WHITE }, ...span(1 + 1 / 60, 2, scenery)]);
  assert.equal(hits.length, 1);
  assert.ok(hits[0].durationS < 0.05);
});

test('a part of the screen (the lower half, the water) counts by itself', () => {
  const lowerWhite = (x, y) => (y >= CFG.rows / 2 ? WHITE : scenery(x, y));
  const hits = run([...span(0, 1, scenery), ...span(1, 1.4, lowerWhite), ...span(1.4, 2.5, scenery)]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].share, 0.5);
  assert.equal(flashTileMap(CFG, hits[0].tiles), '0000/0000/1111/1111');
});

test('a picture that goes blank (one flat dark colour) and comes back is a flash of kind "flat"', () => {
  const hits = run([...span(0, 1, (x, y) => ((x + y) % 2 ? [120, 150, 160] : [160, 190, 200])),
    ...span(1, 1.3, () => [11, 20, 24]), ...span(1.3, 2.5, (x, y) => ((x + y) % 2 ? [120, 150, 160] : [160, 190, 200]))]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, 'flat');
  assert.equal(hits[0].share, 1);
});

test('white that stays is scenery (snow, a cloud): no flash', () => {
  const hits = run([...span(0, 1, scenery), ...span(1, 6, () => WHITE), ...span(6, 7, scenery)]);
  assert.deepEqual(hits, []);
});

test('white that comes in slowly and leaves slowly is scenery: no flash', () => {
  // a snow field that slides down over the picture in 4 s and off again in 4 s
  const frames = [];
  for (let t = 0; t < 10; t += 1 / 60) {
    const edge = (t < 5 ? Math.max(0, t - 1) : Math.max(0, 9 - t)) / 4 * CFG.rows;
    frames.push({ t, paint: (x, y) => (y < edge ? WHITE : scenery(x, y)) });
  }
  assert.deepEqual(run(frames), []);
});

test('a steady picture gives no flash, bright or dark', () => {
  assert.deepEqual(run(span(0, 3, scenery)), []);
  assert.deepEqual(run(span(0, 3, () => WHITE)), []);
});

test('frames far apart (a slow device, a test that draws ten frames a second) still find the flash', () => {
  const frames = [];
  for (let i = 0; i < 40; i++) frames.push({ t: i * 0.1, paint: i >= 20 && i < 25 ? () => WHITE : scenery });
  const hits = run(frames);
  assert.equal(hits.length, 1);
  assert.ok(Math.abs(hits[0].durationS - 0.5) < 0.11);
});

test('a jump that builds up over a few frames is found', () => {
  // the white share of every tile climbs to 1 in 0.2 s, holds 0.3 s, falls in 0.2 s
  const frames = [];
  for (let t = 0; t < 3; t += 1 / 60) {
    const k = Math.max(0, Math.min(1, (t - 1) / 0.2, (1.7 - t) / 0.2));
    frames.push({ t, paint: (x, y) => ((x % 6) / 6 < k ? WHITE : scenery(x, y)) });
  }
  const hits = run(frames);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].share, 1);
});

test('calm water that turns into pale foam for a moment is a flash, though it is not white', () => {
  // the fault of the height map (ARCHITECTURE 4.4.7): water with little detail goes one pale grey, below the white level
  const calmWater = (x, y) => ((x + y) % 2 ? [52, 84, 96] : [62, 96, 108]);
  const paleFoam = () => [196, 204, 206];
  const frames = [...span(0, 1, calmWater), ...span(1, 1.25, (x, y) => (y >= CFG.rows / 2 ? paleFoam() : calmWater(x, y))),
    ...span(1.25, 3, calmWater)];
  const hits = run(frames);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, 'flat');
  assert.equal(hits[0].share, 0.5, 'the lower half');
  assert.equal(hits[0].peakWhite, 0);
});

test('a picture that gets much brighter or darker for a moment and keeps its detail is a flash', () => {
  const brighter = (x, y) => scenery(x, y).map(c => c + 110);
  const bright = run([...span(0, 1, scenery), ...span(1, 1.2, brighter), ...span(1.2, 3, scenery)]);
  assert.deepEqual(bright.map(h => [h.kind, h.share]), [['bright', 1]]);
  const dark = run([...span(0, 1, brighter), ...span(1, 1.2, scenery), ...span(1.2, 3, brighter)]);
  assert.deepEqual(dark.map(h => [h.kind, h.share]), [['dark', 1]]);
  // one or two tiles of it are scenery that moves (a plume of spray, a patch of the sun's glitter)
  const corner = (x, y) => (x >= CFG.cols / 2 && y >= (CFG.rows * 3) / 4 ? brighter(x, y) : scenery(x, y));
  assert.deepEqual(run([...span(0, 1, scenery), ...span(1, 1.2, corner), ...span(1.2, 3, scenery)]), []);
  // three tiles are a part of the screen
  const band = (x, y) => (x >= CFG.cols / 4 && y >= (CFG.rows * 3) / 4 ? brighter(x, y) : scenery(x, y));
  assert.deepEqual(run([...span(0, 1, scenery), ...span(1, 1.2, band), ...span(1.2, 3, scenery)]).map(h => h.tiles), [[13, 14, 15]]);
  // nor are three tiles one after another (spray that drifts through them)
  const one = n => (x, y) => (Math.floor(x / (CFG.cols / 4)) === n && y >= (CFG.rows * 3) / 4 ? brighter(x, y) : scenery(x, y));
  assert.deepEqual(run([...span(0, 1, scenery), ...span(1, 1.4, one(1)), ...span(1.4, 1.8, one(2)), ...span(1.8, 2.2, one(3)),
    ...span(2.2, 4, scenery)]), []);
  // a change that stays (the camera looks somewhere else) is not one
  assert.deepEqual(run([...span(0, 1, scenery), ...span(1, 4, brighter)]), []);
});

test('the line for the player names the time, the kind, the length, the share and the events', () => {
  const hit = { kind: 'white', durationS: 0.42, share: 0.75, peakWhite: 0.96, tiles: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
  assert.equal(flashHitLine(CFG, hit, '12:04:31', ['rung 2>3', 'bake +1']),
    '12:04:31 white 0.4s 75% peak 96% [1111/1111/1111/0000] rung 2>3, bake +1');
  assert.match(flashHitLine(CFG, hit, '12:04:31', []), /\(no event\)$/);
});

test('the events of a frame are what changed since the last one', () => {
  const labels = { size: 'change', rung: 'change', bake: 'delta', prog: 'delta' };
  const before = { size: '585x1266', rung: 0, bake: 3, prog: 40 };
  assert.deepEqual(flashEventsBetween(before, { ...before }, labels), []);
  assert.deepEqual(flashEventsBetween(before, { size: '527x1139', rung: 1, bake: 4, prog: 42 }, labels),
    ['size 585x1266>527x1139', 'rung 0>1', 'bake +1', 'prog +2']);
});

test('allFinite finds a NaN or an infinity', () => {
  assert.equal(allFinite([0, 1, -2.5]), true);
  assert.equal(allFinite(new Float32Array([0, NaN])), false);
  assert.equal(allFinite([Infinity]), false);
});
