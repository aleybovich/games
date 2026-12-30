// A front with its own airfields and no scripted sorties.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { chooseOnce, region } from '../../js/model/region.js';

const places = {
  TOWNS: [
    { name: 'Hill', size: 3, held: 'ua', at: [46.8, 31] },
    { name: 'Vale', size: 2, held: 'ua', at: [46.6, 32] },
  ],
  BASES: [
    { id: 'oak', name: 'Oak', kind: 'airbase', headingDeg: 90, at: [46.7, 31] },
    { id: 'elm', name: 'Elm', kind: 'airbase', headingDeg: 45, at: [46.5, 32] },
  ],
  ENTRIES: { ridge: [47, 31], lake: [46.2, 32] },
  ASSETS: [], LANDMARKS: [], ENEMY_SITES: [], LAUNCH_SITES: [], RADARS: [], DUMPS: [], BATTERIES: [],
};
chooseOnce({ ...region, id: 'hills', label: 'Hills', words: null, campaign: false, firstBase: 'oak', places, guards: [], supplyRoads: {}, heightStepsPerM: 64 });

const model = new URL('../../js/model/', import.meta.url);
for (const file of readdirSync(model, { recursive: true })) {
  if (file.endsWith('.js')) await import(new URL(file, model));
}
await import('../../js/ui/help-pages.js');
await import('../../js/ui/map-orders.js');

const { MISSIONS, WORLD_MISSION, MISSION_ROUTES, missionById, hasWing, startsUpM } = await import('../../js/model/missions.js');
assert.deepEqual(MISSIONS, [WORLD_MISSION]);
assert.equal(missionById('world'), WORLD_MISSION);
assert.deepEqual(MISSION_ROUTES, {});
const { on, emit } = await import('../../js/game/bus.js');
for (const command of ['cmd:brief', 'cmd:start']) {
  const seen = [];
  on(command, id => seen.push(id));
  for (const id of ['campaign', 'first-watch', 'long-night', 'unknown']) {
    assert.equal(missionById(id), null);
    assert.equal(hasWing(id), false);
    assert.equal(startsUpM(id), 0);
    emit(command, id);
  }
  emit(command, 'world');
  assert.deepEqual(seen, ['world']);
}

const { NIGHTS, loadCampaign, saveCampaign } = await import('../../js/model/campaign.js');
assert.deepEqual(NIGHTS, []);
const calls = [];
const storage = { getItem: key => calls.push(key), setItem: key => calls.push(key) };
assert.equal(loadCampaign(storage), null);
saveCampaign(storage, {});
assert.deepEqual(calls, []);

const { fakeMap } = await import('./sim-helpers.mjs');
const { createSim } = await import('../../js/model/sim.js');
const state = createSim(fakeMap(), 'world');
assert.equal(state.mission.id, 'world');
assert.ok(state.front);

// high ground: this region's height picture has 64 steps a metre, for whoever reads it (the shader takes the same number)
const { createMapData, HEIGHT_STEPS_PER_M } = await import('../../js/model/mapdata.js');
const { GRID_W, GRID_H } = await import('../../js/model/geo.js');
const blank = new Uint8Array(GRID_W * GRID_H * 4), height = blank.slice();
for (let i = 0; i < height.length; i += 4) height[i] = 100;
assert.equal(HEIGHT_STEPS_PER_M, 64);
assert.equal(createMapData({ height, cover1: blank, cover2: blank, aux: blank }).heightAt(0, 0), 100 * 256 / 64 - 32);

// nothing that is said here names the south
const { south } = await import('../../js/regions/south/index.js');
const { helpPages } = await import('../../js/ui/help-pages.js');
const { SCENES } = await import('../../js/ui/help-scenes.js');
const { WORDS } = await import('../../js/model/words.js');
const { readFileSync } = await import('node:fs');
const names = ['TOWNS', 'ENEMY_SITES', 'LAUNCH_SITES'].flatMap(list => south.places[list].map(one => one.name));
names.push('Dnipro', 'coast', 'Black Sea', 'estuary', 'Chornobaivka', 'Tiahynka', 'Kulbakino');
const said = JSON.stringify([[true, false].map(helpPages), SCENES, WORLD_MISSION, WORDS]);
for (const name of names) assert.ok(!said.includes(name), name + ' is said in another region');
// (and none is written into what speaks in the endless front)
for (const file of ['front', 'front-words', 'front-advice', 'front-supply', 'front-strikes', 'front-day', 'front-patrol', 'chatter', 'guard', 'guard-hunt', 'fighter', 'fpv', 'wingman']) {
  const code = readFileSync(new URL(file + '.js', model), 'utf8').split('\n').map(line => line.replace(/(^|\s)\/\/.*|^\s*\/?\*.*/, '')).join('\n');
  for (const name of names) assert.ok(!new RegExp("['`][^'`\n]*" + name + " ?[^'`\n]*['`]").test(code.replace(/'coast'/g, '')), `${name} in ${file}.js`);
}
