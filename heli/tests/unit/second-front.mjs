// The endless front on the made-up region (js/regions/test), in a process of its own because a page holds one region.
// node second-front.mjs <hours of play> [one of LACKS]: what a region may do without.
import assert from 'node:assert/strict';
import { chooseOnce } from '../../js/model/region.js';
import { test as whole } from '../../js/regions/test/index.js';

const LACKS = {
  nothing: {},
  guards: { guards: [] },
  batteries: { places: { ...whole.places, BATTERIES: [] } },
  city: { places: { ...whole.places, TOWNS: whole.places.TOWNS.filter(town => town.size < 3) } },
  power: { places: { ...whole.places, ASSETS: whole.places.ASSETS.filter(asset => asset.kind !== 'power') } },
};
const [hours, lack = 'nothing'] = process.argv.slice(2);
chooseOnce({ ...whole, ...LACKS[lack] });
const { realMap } = await import('./real-map.mjs');
const { createSim, stepSim } = await import('../../js/model/sim.js');
const { ASSETS, BASES, LAUNCH_SITES, RADARS, DUMPS, BATTERIES } = await import('../../js/model/places.js');
const { GUARDS } = await import('../../js/model/guard-posts.js');
const { GRID_W, GRID_H, WORLD_W_M, WORLD_H_M } = await import('../../js/model/geo.js');
const { COVER } = await import('../../js/model/mapdata.js');
const { resumeWorld, saveWorld, readWorld, WORLD_KEY } = await import('../../js/model/front-save.js');
const { pointOn, travelS } = await import('../../js/model/front-supply.js');

// ---- the land -----------------------------------------------------------------------------------------------------
const map = await realMap();
assert.deepEqual([GRID_W, GRID_H, WORLD_W_M, WORLD_H_M], [512, 256, 64000, 32000]);
for (const place of [...BASES, ...GUARDS]) assert.ok(!map.isOccupied(place.x, place.z) && !map.isWater(place.x, place.z), place.name + ' stands on dry land of ours');
for (const place of [...LAUNCH_SITES, ...RADARS, ...DUMPS, ...BATTERIES]) assert.ok(map.isOccupied(place.x, place.z) && !map.isWater(place.x, place.z), place.name + ' stands on dry land of theirs');
const bridge = ASSETS.find(asset => asset.kind === 'bridge');
assert.ok(map.isWater(bridge.x, bridge.z), 'the bridge crosses water');
assert.ok(map.coverAt(COVER.occupied, 0, 0) > 0.2 && map.coverAt(COVER.occupied, 0, 0) < 0.8, 'the front runs through the middle');
LAUNCH_SITES.forEach((place, i) => {
  const end = pointOn(i, Infinity, {}), middle = pointOn(i, travelS(i) * 5, {});
  assert.ok(Math.hypot(end.x - place.x, end.z - place.z) < 600, 'the lorries get to ' + place.name);
  assert.ok(!map.isWater(middle.x, middle.z));
});

// ---- the war with nobody flying -----------------------------------------------------------------------------------
const sim = createSim(map, 'world', { seed: 3, threats: 'real', raids: 'normal', fuel: 'off' }), still = { sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] };
const seen = new Map(), said = [];
function run(state, seconds) {
  for (let i = 0; i < seconds * 15; i++) {
    stepSim(state, map, still, 1 / 15);
    for (const event of state.events) if (event.type === 'radio') said.push(event.text);
    state.events.length = 0;
    for (const ent of state.ents) {
      if (!seen.has(ent.id)) seen.set(ent.id, ent.kind);
      assert.ok(Number.isFinite(ent.x + ent.y + ent.z), ent.kind + ' is nowhere');
    }
    for (const value of Object.values(state.heli)) assert.ok(typeof value !== 'number' || Number.isFinite(value));
  }
}
run(sim, hours * 3600);
const flew = [...seen.values()].filter(kind => /geran|gerbera/.test(kind)).length;
assert.ok(flew > 6 * hours && flew < 60 * hours, `${flew} drones in ${hours} hours`);
assert.ok(sim.front.convoysMade > 0, 'convoys drive');
assert.ok(said.some(text => text.includes('ridge')) && !said.some(text => /undefined|NaN|null/.test(text)), 'Control names the places of this region');
if (lack === 'guards') assert.equal(sim.front.guard.units.length, 0);
if (lack === 'nothing') assert.ok(sim.front.guard.stopped > 0, 'our posts stop some');

// ---- what stood stays: saved, read, gone on with -----------------------------------------------------------------
const kept = {}, storage = { getItem: key => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; }, removeItem: key => { delete kept[key]; } };
assert.equal(WORLD_KEY, 'shahedhunter.world.v1.test');
assert.ok(saveWorld(storage, sim));
assert.equal(readWorld(storage).region, 'test');
const again = resumeWorld(map, readWorld(storage));
assert.ok(again && again.t === sim.t && again.front.sites.length === LAUNCH_SITES.length);
run(again, 120);

// ---- everything of ours gone, everything of theirs gone ----------------------------------------------------------
for (const asset of again.assets) asset.hp = 0;
run(again, 300);
for (const kind of ['sites', 'radars', 'dumps', 'batteries']) for (const one of again.front[kind]) for (const unit of one.units) unit.back = again.front.hours + 500;
run(again, 900);
