// The endless front on the made-up region (js/regions/test), in a process of its own because a page holds one region.
// node second-front.mjs <hours of play> [one of LACKS]: what a region may do without. Each has another side for its F-16.
import assert from 'node:assert/strict';
import { chooseOnce } from '../../js/model/region.js';
import { test as whole } from '../../js/regions/test/index.js';

const without = kind => ({ places: { ...whole.places, ASSETS: whole.places.ASSETS.filter(asset => asset.kind !== kind) } });
const LACKS = {
  nothing: { homeSide: 'west' },
  guards: { guards: [], homeSide: 'east' },
  batteries: { places: { ...whole.places, BATTERIES: [] }, homeSide: 'south' },
  city: { places: { ...whole.places, TOWNS: whole.places.TOWNS.filter(town => town.size < 3) } },
  power: without('power'),
  port: without('port'),
  bridge: without('bridge'),
};
const [hours, lack = 'nothing'] = process.argv.slice(2);
chooseOnce({ ...whole, ...LACKS[lack] });
const { realMap } = await import('./real-map.mjs');
const { createSim, stepSim } = await import('../../js/model/sim.js');
const { ASSETS, BASES, LAUNCH_SITES, RADARS, DUMPS, BATTERIES } = await import('../../js/model/places.js');
const { GUARD, WORLD } = await import('../../js/model/config.js');
const { askFighter, stepFighter } = await import('../../js/model/fighter.js');
const { repairHours } = await import('../../js/model/front.js');
const { shutNote } = await import('../../js/model/front-words.js');
const { helpPages } = await import('../../js/ui/help-pages.js');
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
assert.equal(!bridge, lack === 'bridge');
if (bridge) assert.ok(map.isWater(bridge.x, bridge.z), 'the bridge crosses water');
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
sim.store = 0;
run(sim, hours * 3600);
assert.ok(sim.store > 0, 'missiles come for the store, with a port and without');
const flew = [...seen.values()].filter(kind => /geran|gerbera/.test(kind)).length;
assert.ok(flew > 6 * hours && flew < 60 * hours, `${flew} drones in ${hours} hours`);
assert.ok(sim.front.convoysMade > 0, 'convoys drive');
assert.ok(said.some(text => text.includes('ridge')) && !said.some(text => /undefined|NaN|null/.test(text)), 'Control names the places of this region');
if (lack === 'bridge') {
  // nobody mends more slowly for a bridge that never was, and nobody speaks of it
  assert.equal(repairHours(sim), WORLD.REPAIR_H);
  sim.front.shut = { base: BASES[0].id, by: 'guns', left: WORLD.SHUT_H, at: sim.front.hours };
  assert.match(shutNote(sim, BASES[0]), /until it is mended/);
  for (const text of [shutNote(sim, BASES[0]), ...said, JSON.stringify(helpPages(true))]) assert.doesNotMatch(text, /the bridge (is )?(gone|down)/);
  sim.front.shut = null;
}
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

// ---- the F-16 comes in from its own side and flies home there, also when the page was closed on the way ------------
const side = { ...whole, ...LACKS[lack] }.homeSide || 'north', edge = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[side];
const beyond = ({ x, z }) => (edge[0] ? x * edge[0] - WORLD_W_M / 2 : z * edge[1] - WORLD_H_M / 2);
let late = createSim(map, 'world', { seed: 4 }), last = null;
const jet = { x: 3000, z: 2000, ai: { gx: 3000, gz: 2000 } };
function fly(seconds, fast) {
  for (let i = 0; i < seconds * 5 && late.front.guard.f16.on; i++) {
    const { f16 } = late.front.guard;
    stepFighter(late, fast, 0.2, () => true, () => {});       // (a missile is on its way to the jet: it goes on as it is)
    last = { x: f16.x, z: f16.z };
  }
}
while (!late.front.guard.f16.on) { jet.ai.asked = false; askFighter(late, [jet]); }
assert.equal(beyond(late.front.guard.f16), GUARD.f16.FAR_M, 'it comes from the ' + side);
fly(20, [jet]);
assert.ok(beyond(last) < 0 && saveWorld(storage, late), 'over the map');
late = resumeWorld(map, readWorld(storage));
assert.ok(late.front.guard.f16.on);
// (nearly over another edge: that one does not count)
if (side !== 'north') Object.assign(late.front.guard.f16, edge[0] ? { z: WORLD_H_M / 2 + GUARD.f16.FAR_M - 50 } : { x: WORLD_W_M / 2 + GUARD.f16.FAR_M - 50 }, { yaw: edge[0] ? Math.PI : Math.PI / 2 });
fly(600, []);
assert.ok(!late.front.guard.f16.on && beyond(last) > GUARD.f16.FAR_M, 'it goes home to the ' + side);

// ---- everything of ours gone, everything of theirs gone ----------------------------------------------------------
for (const asset of again.assets) asset.hp = 0;
run(again, 300);
for (const kind of ['sites', 'radars', 'dumps', 'batteries']) for (const one of again.front[kind]) for (const unit of one.units) unit.back = again.front.hours + 500;
run(again, 900);
