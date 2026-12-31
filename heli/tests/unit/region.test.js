// The south's ground, ordered sites and seeded sorties.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { chooseOnce, current, region } from '../../js/model/region.js';
import * as geo from '../../js/model/geo.js';
import * as places from '../../js/model/places.js';
import { GUARDS } from '../../js/model/guard-posts.js';
import { MISSION_ROUTES } from '../../js/model/missions.js';
import { SUPPLY_ROADS } from '../../js/model/supply-roads.js';
import { STEP_S } from '../../js/model/config.js';
import { createSim, stepSim } from '../../js/model/sim.js';
import { idle } from './sim-helpers.mjs';
import { realMap } from './real-map.mjs';
import { checkRegion } from './region-checks.mjs';
import { supplySize } from '../../js/model/front.js';
import { test as madeUp } from '../../js/regions/test/index.js';
import { kharkiv } from '../../js/regions/kharkiv/index.js';
import { donbas } from '../../js/regions/donbas/index.js';
import { FRONTS } from '../../js/regions/list.js';
import { farpItems } from '../../js/model/farps.js';

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function trace(map, mission, seed, steps = 3000, dt = STEP_S) {
  const state = createSim(map, mission, { seed });
  // (without the war on the ground, front-war.test.js: it moves the line, and with it what the drones meet)
  if (state.front) state.front.ground = null;
  const input = idle(), samples = [];
  for (let i = 1; i <= steps; i++) {
    stepSim(state, map, input, dt);
    state.events.length = 0;
    samples.push(state.seed);
    if (i % 300 === 0) samples.push(digest(state.front ? { ...state, front: { ...state.front, ground: undefined, losses: undefined } } : state));
  }
  return digest(samples);
}

test('south box and grid in metres', () => {
  assert.deepEqual(geo.BOX, { lon0: 30.3, lon1: 33.6, lat0: 46, lat1: 47.25 });
  assert.deepEqual([geo.GRID_W, geo.GRID_H], [2048, 1024]);
  assert.deepEqual([geo.WORLD_W_M, geo.WORLD_H_M], [252289, 138956]);
  assert.deepEqual([geo.HALF_W_M, geo.HALF_H_M], [126144.5, 69478]);
  assert.deepEqual([geo.CELL_X_M, geo.CELL_Z_M], [123.18798828125, 135.69921875]);
});

test('south places, posts and routes in order', () => {
  assert.equal(digest(places), 'a795a989fb0fb5bd81956a10f82d38316809e69d76f9155bcd114d053dcf9a4c');
  assert.equal(digest(GUARDS), 'bf8d44139eca0e7776868a51fbcaf6a91c9cba0500e0ffa35c1a6c25a97fd692');
  assert.equal(digest(MISSION_ROUTES), '154920adaa0d3e45d641a2cc0127b331ea22c6b3737a9bba98ee6cd59a3a882b');
  assert.equal(digest(SUPPLY_ROADS), '3909bcb6551d446933c4f48493d624e2d1ed1aa13352ccfb5ad3ba18ecf94ad0');
});

test('south sorties on the real ground', async () => {
  const map = await realMap();
  assert.equal(trace(map, 'world', 7), '88ec127bda0e49c0bbe629bcc00c759a974f081f606ba55e14f3830bf46402ce');
  assert.equal(trace(map, 'world', 31), '78806244763d1f5f463826496f7ffca527fb7d96d4de0676bbab7c3d040aab50');
  assert.equal(trace(map, 'world', 953), '02f31c75b2f7e36304df44a4e791b98add59a4e4d94518e900a6ada245f6e944');
  assert.equal(trace(map, 'world', 5, 108000, 1 / 15), '551c3f14de3ece62d1d001ccbaecbf5848d0a2da043acf716b407ff2d76307dd');           // two hours: raids, our air defence, convoys, strikes
  assert.equal(trace(map, 'first-watch', 19), 'd657fa72037fd49cf1a17902e6133487539d1fcd9887c8feaa0d314cc9fa16a6');
});

test('geometry fixes the default region', () => {
  assert.equal(region.id, 'south');
  assert.throws(() => chooseOnce(region), /already chosen/);
  assert.equal(current(), region);
  assert.equal(geo.BOX, region.box);
});

test('south corners, centre and flight limits', () => {
  for (const lon of [30.3, 31.95, 33.6]) {
    for (const lat of [46, 46.625, 47.25]) {
      const { x, z } = geo.place(lat, lon);
      assert.ok(Math.abs(x - Math.sign(lon - 31.95) * 126144.5) < 1e-8);
      assert.equal(Math.abs(z), lat === 46.625 ? 0 : 69478);
      assert.equal(geo.xToLon(x), lon);
      assert.equal(geo.zToLat(z), lat);
    }
  }
  assert.ok(geo.inBox(126144.5, -69478));
  assert.ok(!geo.inBox(126144.5, -69478, 1));
  assert.ok(!geo.inBox(-126145, 0));
  assert.ok(!geo.inBox(0, 69479));
});

test('a region with only the endless front', () => {
  const child = fileURLToPath(new URL('./world-only.mjs', import.meta.url));
  execFileSync(process.execPath, [child]);
});

/** The help as it was before the line moved: without the three pieces about that. */
function withoutWar(pages) {
  const told = ['The war on the ground', 'Winning and losing', 'Attacks', 'Starving them'], { blocks } = pages.find(page => page.id === 'front'), list = blocks.find(block => block.sections).sections;
  for (const title of told) list.splice(list.findIndex(([one]) => one === title), 1);
  blocks[0].lead = blocks[0].lead.replace('One war on three fronts, and it can be won and lost.', 'One mission that never ends.');
  return pages;
}
test('the south says what it always said: help, briefing and help pictures', async () => {
  const { helpFacts, helpPages } = await import('../../js/ui/help-pages.js');
  const { SCENES } = await import('../../js/ui/help-scenes.js');
  const { WORLD_MISSION } = await import('../../js/model/missions.js');
  assert.equal(digest([[true, false].map(touch => withoutWar(helpPages(touch))), helpFacts(), WORLD_MISSION, SCENES]), 'df070106e7a7693c376a16a79deceda359e6a2d2e746f35d8adcc8e7bb3c9b71');
});

test('a second front: the made-up region, whole and with each thing it may lack', async () => {
  const child = fileURLToPath(new URL('./second-front.mjs', import.meta.url)), run = promisify(execFile);
  const wars = [['3'], ['1', 'guards'], ['1', 'batteries'], ['1', 'city'], ['1', 'power'], ['1', 'port'], ['1', 'bridge']];
  // (three at a time)
  const fight = async () => { while (wars.length) await run(process.execPath, [child, ...wars.shift()]); };
  await Promise.all([fight(), fight(), fight()]);
});

test('missiles come through ports or works, and a region with neither gets what one of them brings', () => {
  const size = (...assets) => supplySize({ assets: assets.map(([kind, hp]) => ({ kind, hp })) });
  assert.deepEqual([size(['port', 2], ['port', 1], ['port', 1]), size(['works', 2], ['works', 1], ['port', 1]), size(['port', 0], ['works', 0])], [2, 2, 0]);
  assert.equal(size(['power', 1]), 1);
});

test('the fronts to choose from are there with all their files, and no two bases of one are laid out alike', () => {
  const heli = new URL('../../', import.meta.url);
  assert.deepEqual(FRONTS.map(front => front.id), ['south', 'kharkiv', 'donbas']);
  for (const [at, one] of [[1, kharkiv], [2, donbas]]) {
    const there = FRONTS[at], files = [...Object.values(one.pictures), one.lines, one.towns];
    assert.deepEqual([...there.files].sort(), files.sort());
    const megabytes = there.files.reduce((sum, file) => sum + statSync(new URL(file, heli)).size, 0) / 1e6;
    assert.ok(Math.abs(megabytes - there.megabytes) < 1, `${there.id}: ${megabytes.toFixed(1)} MB`);
    const farps = one.places.BASES.filter(base => base.kind === 'farp');
    assert.equal(new Set(farps.map(base => JSON.stringify(farpItems(base.id)))).size, farps.length);
  }
});

test('the data of every region holds together, and what does not is named', () => {
  for (const one of [region, madeUp, kharkiv, donbas]) checkRegion(one);
  const { places } = madeUp, first = (list, change) => ({ places: { ...places, [list]: [{ ...places[list][0], ...change }, ...places[list].slice(1)] } });
  checkRegion({ ...madeUp, ...first('ASSETS', { kind: 'works' }) });
  for (const [broken, fault] of [
    [{ label: undefined }, /region test, index\.js: 'label' is missing/],
    [{ firstBase: 'farp-hill' }, /firstBase 'farp-hill' is no base/],
    [{ homeSide: 'up' }, /'homeSide' is 'up'/],
    [{ lines: 'data/test/roads.json' }, /no file data\/test\/roads\.json/],
    [{ places: { ...places, ENTRIES: {} } }, /ENTRIES has no way in/],
    [{ places: { ...places, BASES: [] } }, /no airbase and no farp/],
    [{ places: { ...places, DUMPS: [...places.DUMPS, { ...places.DUMPS[0], id: 'b-dump' }] } }, /North ridge: 2 dumps feed it/],
    [{ supplyRoads: { ...madeUp.supplyRoads, 'south-ridge': [[23800, 500]] } }, /region test, South ridge: it has no supply road/],
    [{ guards: [{ ...madeUp.guards[0], kind: 'patriot' }] }, /Gate gunners: the game has no guard of the kind 'patriot'/],
    [{ guards: [{ ...madeUp.guards[0], x: 33000 }] }, /Gate gunners: 33000, -1500 \(metres\) is not inside/],
    [first('ASSETS', { kind: 'quarry' }), /region test, Westburg port: the game has no asset of the kind 'quarry'/],
    [first('ASSETS', { id: 'west-bridge' }), /Westburg bridge: another place has the id 'west-bridge'/],
    [first('TOWNS', { at: [10, 10] }), /Westburg: \[10,10\] .* is not inside the box/],
    [first('LAUNCH_SITES', { units: [['buk', 0, 0]] }), /North ridge: the game has no unit of the kind 'buk'/],
    [first('RADARS', { covers: ['far-ridge'] }), /Ridge radar: it covers 'far-ridge'/],
    [first('DUMPS', { feeds: ['far-ridge'] }), /Ridge dump: it feeds 'far-ridge'/],
    [first('BATTERIES', { shells: 'farp-hill' }), /Gate battery: it shells 'farp-hill'/],
  ]) assert.throws(() => checkRegion({ ...madeUp, ...broken }), fault);
});

test('the pictures of the made-up region are what its tool paints', async () => {
  const { paintAll } = await import('../../tools/make-test-region.mjs');
  // (what is in a picture, not how it is packed: that differs from one zlib to the next. Its rows come after 33 bytes of head)
  const inside = (name, bytes) => (name.endsWith('.png') ? inflateSync(bytes.subarray(41, 41 + bytes.readUInt32BE(33))) : bytes);
  for (const [name, bytes] of paintAll()) {
    assert.ok(inside(name, readFileSync(new URL('../../data/test/' + name, import.meta.url))).equals(inside(name, bytes)), name);
  }
});
