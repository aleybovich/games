// What the launch sites of the endless world hang on (model/front-supply.js, front-units.js): the radars and the air
// defence of their areas, the ammunition dumps, the lorries on their roads. On the real map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { notFinite, ofType, run } from './sim-helpers.mjs';
import { createSim, threatRings } from '../../js/model/sim.js';
import { GROUND, WORLD } from '../../js/model/config.js';
import { DUMPS, LAUNCH_SITES, RADARS } from '../../js/model/places.js';
import { launchersUp, paceAt, sitesAtWork } from '../../js/model/front.js';
import { cargoOf, convoyAt, isOnRoad, launcherIn, meetConvoy, pointOn, roomAt, travelS, wayTo } from '../../js/model/front-supply.js';
import { POSTS, holderAt } from '../../js/model/front-units.js';
import { cargoWords, convoyFacts, dumpFacts, feederOf, nowLine, radarFacts, siteFacts, standLines } from '../../js/model/front-words.js';
import { packWorld, readWorld, resumeWorld, saveWorld, WORLD_KEY } from '../../js/model/front-save.js';
import { killEntity } from '../../js/model/weapons.js';
import { worldOf } from '../../js/model/world.js';

const map = await realMap();
const begin = (options = {}) => createSim(map, 'world', { seed: 7, threats: 'easy', fuel: 'off', ...options });
const site = id => LAUNCH_SITES.findIndex(place => place.id === id);
const said = (events, pattern) => ofType(events, 'radio').some(event => pattern.test(event.text));
function hang(state, x, z, agl = 3000) {
  Object.assign(state.heli, { x, z, landed: false, baseId: null, speed: 0, vs: 0, agl, y: map.heightAt(x, z) + agl });
}
const entsOf = (state, holder) => holder.units.map(unit => state.ents.find(ent => ent.id === unit.ent)).filter(Boolean);
const memory = () => {
  const kept = new Map();
  return { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => kept.set(key, String(value)) };
};
/** Destroys the units of a kind at a place, the helicopter being there. */
function destroy(state, place, holder, kind) {
  hang(state, place.x, place.z + 7000);
  run(state, map, 8);
  for (const ent of entsOf(state, holder)) if (ent.kind === kind) killEntity(state, ent, 'gun');
  return run(state, map, 2);
}

test('radars and dumps stand on dry open ground behind the front; every site has one of each', () => {
  for (const place of [...RADARS, ...DUMPS]) for (const [kind, east, south] of place.units) {
    const x = place.x + east, z = place.z + south;
    assert.ok(!map.isWater(x, z) && map.isOccupied(x, z), `${place.id} ${kind}`);
    assert.equal(worldOf(map).near(null, x, z, 6, [], true).length, 0, `${place.id} ${kind} stands in nothing`);
  }
  for (const { id } of LAUNCH_SITES) {
    assert.equal(RADARS.filter(radar => radar.covers.includes(id)).length, 1, id);
    assert.equal(DUMPS.filter(dump => dump.feeds.includes(id)).length, 1, id);
  }
  for (const { id } of DUMPS) assert.equal(RADARS.filter(radar => radar.covers.includes(id)).length, 1, id);
});
test('there are ways in: no radar, and no site near the front, lies in the reach of radar missiles', () => {
  const heavy = POSTS.flatMap(place => place.units.filter(([kind]) => GROUND[kind].sam === 'radar').map(([kind, east, south]) => ({ x: place.x + east, z: place.z + south, r: GROUND[kind].rangeM, id: place.id })));
  assert.ok(heavy.length >= 6);
  for (const place of [...RADARS, ...LAUNCH_SITES.filter(one => one.km < 30)]) for (const one of heavy) {
    assert.ok(Math.hypot(one.x - place.x, one.z - place.z) > one.r, `${place.id} and what stands at ${one.id}`);
  }
});
test('the ways of the lorries are dry, mostly road where there is one, and end at their site', () => {
  const at = {}, look = {};
  LAUNCH_SITES.forEach((place, i) => {
    const dump = DUMPS.find(one => one.feeds.includes(place.id)), lengthM = travelS(i) * WORLD.CONVOY_MS;
    pointOn(i, 0, at);
    assert.ok(Math.hypot(at.x - dump.x, at.z - dump.z) < 400, place.id);
    pointOn(i, lengthM, at);
    assert.ok(Math.hypot(at.x - place.x, at.z - place.z) < 500, place.id);
    let road = 0, n = 0;
    for (let s = 0; s < lengthM; s += 40, n++) {
      pointOn(i, s, at);
      assert.ok(at.deck || !map.isWater(at.x, at.z), `${place.id}: water after ${s} m`);
      if (map.roads.near(at.x, at.z, look).road < 5) road += 1;
    }
    if (place.id !== 'kinburn' && place.id !== 'lazurne') assert.ok(road / n > 0.55, `${place.id}: ${(road / n * 100).toFixed(0)} % road`);
    assert.ok(wayTo(i).length < 600);
  });
});
test('without its radar a Tor sees late: its ring is small, and it lets a helicopter come nearer', () => {
  const state = begin({ threats: 'real' }), i = 2, dump = DUMPS[i], radar = RADARS.findIndex(one => one.covers.includes(dump.id));
  const ring = () => threatRings(state).find(one => one.kind === 'tor' && Math.hypot(one.x - dump.x - dump.units[4][1], one.z - dump.z - dump.units[4][2]) < 100);
  assert.equal(ring().rangeM, GROUND.tor.rangeM);
  const lockedAt = km => {
    hang(state, dump.x - 900, dump.z + 700 - km * 1000, 300);
    for (let k = 0; k < 12; k++) { hang(state, state.heli.x, state.heli.z, 300); run(state, map, 1); if (state.heli.warn.radar === 2) return true; }
    return false;
  };
  assert.ok(lockedAt(9), 'far off with the radar');
  state.shots.length = 0;
  Object.assign(state.heli, { hp: 100, alive: true });
  const events = destroy(state, RADARS[radar], state.front.radars[radar], 'radar');
  assert.ok(said(events, /East radar is down.*Nova Kakhovka, Kalanchak and Chaplynka/));
  assert.ok(ring().rangeM < GROUND.tor.rangeM / 2);
  state.shots.length = 0;
  Object.assign(state.heli, { hp: 100, alive: true });
  assert.ok(!lockedAt(9), 'and not without');
  assert.ok(lockedAt(3.5), 'but near it is as deadly as ever');
});
test('most raids fly low; now and then one climbs over the reach of the gun trucks, and Control says so in time', () => {
  let high = 0, low = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const state = begin({ seed: seed * 7919 });
    const events = run(state, map, 40), up = state.ents.filter(ent => ent.cls === 'air' && ent.goalAsset && ent.ai.alt);
    if (!up.length) continue;
    const isHigh = up.every(ent => ent.ai.alt >= WORLD.HIGH_ALT_M[0]);
    assert.ok(isHigh || up.every(ent => ent.ai.alt <= WORLD.ALT_M[1] + 30));
    assert.equal(said(events, /(climb|coming in) high.* \d+ metres/), isHigh);
    if (isHigh) high += 1; else low += 1;
  }
  assert.ok(high >= 3 && low > high, `${high} high, ${low} low`);
});
test('raids follow each other faster at night than by day', () => {
  for (const hour of [20, 23, 3]) assert.equal(paceAt(hour), WORLD.NIGHT);
  for (const hour of [6, 12, 19.9]) assert.equal(paceAt(hour), WORLD.DAY);
  assert.ok(WORLD.NIGHT.gap < WORLD.DAY.gap && WORLD.NIGHT.air > WORLD.DAY.air);
});
test('lorries bring the drones: what arrives is in the store, what is stopped on the road is not', () => {
  const state = begin(), i = site('hola-prystan'), ledger = state.front.sites[i];
  state.front.raidT = 1e9;
  ledger.drones = 0;
  run(state, map, 2);
  let convoy = state.front.convoys.find(one => one.to === i);
  const { drones } = cargoOf(convoy);
  assert.ok(drones > 0 && drones <= roomAt(state.front, i, true));
  assert.equal(ledger.drones, 0, 'nothing by the clock');
  run(state, map, travelS(i) + 5);
  assert.equal(ledger.drones, drones);
  // the next one is met on the road
  ledger.drones = 0;
  ledger.nextAt = 0;
  run(state, map, 2);
  convoy = state.front.convoys.find(one => one.to === i && !one.there);
  convoy.at = 6000;
  const at = convoyAt(convoy, {});
  hang(state, at.x, at.z + 3000);
  run(state, map, 3);
  const lorries = entsOf(state, convoy);
  assert.ok(lorries.length === convoy.units.length && lorries.every(ent => ent.known), 'they drive there, and are on the map');
  const before = lorries.map(ent => [ent.x, ent.z]);
  run(state, map, 10);
  lorries.forEach((ent, k) => assert.ok(Math.abs(Math.hypot(ent.x - before[k][0], ent.z - before[k][1]) - 10 * WORLD.CONVOY_MS) < 25, 'at their pace'));
  assert.ok(lorries.every(ent => map.roads.near(ent.x, ent.z, {}).road < 6), 'on the road');
  for (const ent of lorries) killEntity(state, ent, 'gun');
  const events = run(state, map, 2);
  assert.ok(said(events, /convoy is gone.*Hola Prystan/));
  run(state, map, 600);
  assert.equal(ledger.drones, 0, 'the site stays short');
  assert.equal(notFinite(state), '');
});
test('a new launcher comes on a lorry; stop the lorry and there is none', () => {
  const state = begin(), i = site('oleshky'), place = LAUNCH_SITES[i], ledger = state.front.sites[i];
  state.front.raidT = 1e9;
  destroy(state, place, ledger, 'launcher');
  assert.equal(launchersUp(ledger), 0);
  assert.ok(Math.abs(launcherIn(state.front, i) - WORLD.LAUNCHER_H) < 0.5);
  hang(state, place.x, place.z - 45000);
  state.front.hours += WORLD.LAUNCHER_H - 1;
  run(state, map, 3);
  const convoy = state.front.convoys.find(one => one.to === i);
  assert.equal(cargoOf(convoy).launchers, 2);
  assert.ok(said(run(state, map, 1), /./) || convoy.known);
  convoy.at = 20000;
  const at = convoyAt(convoy, {});
  hang(state, at.x, at.z + 3000);
  run(state, map, 3);
  for (const ent of entsOf(state, convoy)) killEntity(state, ent, 'gun');
  assert.ok(said(run(state, map, 2), /with it the new launcher for Oleshky/));
  assert.ok(launcherIn(state.front, i) > WORLD.AGAIN_H);
  hang(state, place.x, place.z - 45000);
  run(state, map, WORLD.AGAIN_H * 3600 / WORLD.CLOCK - 60);
  assert.equal(launchersUp(ledger), 0);
  const events = run(state, map, 2 * travelS(i) + 200);
  assert.equal(launchersUp(ledger), 2, 'but one day it gets there');
  assert.ok(said(events, /new launcher at Oleshky/));
});
test('with a dump gone nothing leaves it for a day, and its sites run dry; then it is there again', () => {
  const state = begin({ seed: 3, raids: 'many' }), dump = DUMPS[0], ledger = state.front.dumps[0];
  state.wing = null;
  const events = destroy(state, dump, ledger, 'depot');
  assert.ok(ledger.out && said(events, /West dump is gone.*Oleshky, Hola Prystan and Kinburn Spit/));
  const made = state.front.convoys.length;
  hang(state, 0, -30000);
  const ids = dump.feeds.map(site), stock = () => ids.reduce((sum, i) => sum + state.front.sites[i].drones, 0), had = stock();
  run(state, map, 150 * 60);
  assert.ok(!state.front.convoys.some(convoy => ids.includes(convoy.to)), `${made} were on the road, none is`);
  assert.ok(ids.some(i => state.front.sites[i].drones === 0) && stock() < had / 3, `dry: ${had}, then ${stock()}`);
  assert.ok(sitesAtWork(state.front) < LAUNCH_SITES.length - 1);
  state.front.hours += WORLD.DUMP_H;
  assert.ok(said(run(state, map, 3), /filled the West dump again/));
  assert.ok(!ledger.out && state.front.convoys.some(convoy => ids.includes(convoy.to)));
});
test('a save from before all this goes on, in the air, with the damage it had', () => {
  const state = begin(), storage = memory(), i = site('oleshky');
  hang(state, LAUNCH_SITES[i].x, LAUNCH_SITES[i].z - 15000);
  run(state, map, 40);
  const saved = JSON.parse(packWorld(state));
  // as step 1 wrote it
  for (const front of [saved.state.front, saved.kept.front]) {
    for (const key of ['radars', 'dumps', 'convoys', 'convoysMade']) delete front[key];
    front.sites.forEach((one, k) => {
      delete one.nextAt;
      one.refill = 0;
      if (['lazurne', 'kalanchak'].includes(LAUNCH_SITES[k].id)) one.units.pop();
      for (const unit of one.units) delete unit.sent;
    });
    front.sites[i].units[0].back = front.hours + 3;
  }
  saved.state.ents = saved.state.ents.filter(ent => ent.ai.mode !== 'convoy');
  saved.v = 1;
  for (const inTheAir of [true, false]) {
    const old = JSON.parse(JSON.stringify(saved));
    if (!inTheAir) delete old.state;
    storage.setItem(WORLD_KEY, JSON.stringify(old));
    const again = resumeWorld(map, readWorld(storage), { threats: 'easy', fuel: 'off' });
    assert.equal(!again.heli.landed, inTheAir);
    assert.equal(launchersUp(again.front.sites[i]), 1);
    POSTS.forEach((place, k) => assert.equal(holderAt(again.front, k).units.length, place.units.length, place.id));
    run(again, map, 120);
    assert.ok(again.front.convoys.length > 0 || again.front.sites.every((one, k) => one.drones >= roomAt(again.front, k, true) - 3));
    assert.equal(notFinite(again), '');
  }
});
test('with convoys about it is kept and taken up again to the same moment', () => {
  const state = begin(), storage = memory();
  state.front.sites[0].drones = 0;
  hang(state, LAUNCH_SITES[1].x, LAUNCH_SITES[1].z);
  run(state, map, 300);
  assert.ok(state.front.convoys.length > 0);
  saveWorld(storage, state);
  const again = resumeWorld(map, readWorld(storage), { threats: 'easy', fuel: 'off' });
  run(state, map, 30);
  run(again, map, 30);
  assert.equal(JSON.stringify(again), JSON.stringify(state));
});
test('the words say what a radar, a dump and a convoy do, and what is changed without them', () => {
  const state = begin(), { front } = state, rows = () => Object.fromEntries(standLines(state));
  assert.match(radarFacts(front, 0).note, /^Without it .* sees you late, also round Kinburn Spit, Hola Prystan and Oleshky\.$/);
  assert.equal(dumpFacts(front, 0).feeds, 'Oleshky, Hola Prystan and Kinburn Spit');
  assert.equal(feederOf(front, site('oleshky')), 'West dump');
  assert.equal(rows()['Their radars standing'], '3 of 3');
  front.radars[0].units[0].back = front.hours + 24;
  for (const k of [0, 1]) front.dumps[0].units[k].back = front.hours + 24;
  front.sites[0].units[0].back = front.sites[0].units[1].back = front.hours + 6;
  assert.match(radarFacts(front, 0).note, /new radar comes in about 3 hours of play/);
  assert.match(dumpFacts(front, 0).note, /filled again in about 3 hours/);
  assert.equal(feederOf(front, site('oleshky')), 'West dump, destroyed');
  assert.ok(siteFacts(front, 0).back > 24, 'no launcher before the dump is there again');
  assert.equal(rows()['Their radars standing'], '2 of 3');
  assert.equal(rows()['Their dumps standing'], '2 of 3');
  assert.equal(cargoWords({ lorries: 3, drones: 4, launchers: 2, store: true, guards: 0 }), '2 new launchers, a new store and 4 drones');
  hang(state, DUMPS[1].x, DUMPS[1].z + 5000);
  assert.equal(nowLine(state), 'South dump: 2 stacks left');
  front.sites[1].drones = 0;
  const other = begin();
  other.front.sites[1].drones = 0;
  run(other, map, 20);
  const convoy = other.front.convoys.find(one => one.to === 1);
  convoy.at = 8000;
  const at = convoyAt(convoy, {});
  assert.match(convoyFacts(state.front, convoy).note, /^Stop it, and Hola Prystan/);
  hang(other, at.x + 2000, at.z);
  convoy.known = true;
  assert.match(nowLine(other), /^\d lorr(y|ies) on the road to Hola Prystan, 2 km from you$/);
  const meet = meetConvoy(convoy, { x: at.x + 20000, z: at.z }, 70, {});
  assert.ok(Math.hypot(meet.x - at.x, meet.z - at.z) > 1000, 'the way leads ahead of it');
});
test('what is said about convoys is so: a launcher short, burnt on arrival, only guards, only the escort left', () => {
  const state = begin(), i = site('oleshky'), place = LAUNCH_SITES[i], ledger = state.front.sites[i];
  state.front.raidT = 1e9;
  const [first, second] = place.units.flatMap(([kind], k) => (kind === 'launcher' ? [k] : []));
  hang(state, place.x, place.z - 45000);
  run(state, map, 3);
  ledger.units[first].back = state.front.hours + 0.1;
  state.front.convoys.length = 0;
  ledger.nextAt = 0;
  run(state, map, 3);
  const convoy = state.front.convoys.find(one => one.to === i);
  assert.equal(cargoOf(convoy).launchers, 1);
  assert.match(convoyFacts(state.front, convoy).note, /stay a launcher short/);
  ledger.units[second].back = state.front.hours + 50;
  assert.match(convoyFacts(state.front, convoy).note, /nothing takes off there/);
  // it arrives under the eyes of the pilot: it is set up when they are gone, unless the lorries burn first
  convoy.at = 1e9;
  hang(state, place.x, place.z + 4000);
  run(state, map, 3);
  assert.ok(convoy.there && siteFacts(state.front, i).there && launchersUp(ledger) === 0);
  const home = JSON.parse(JSON.stringify(state));
  hang(home, place.x, place.z - 45000);
  run(home, map, 5);
  assert.equal(launchersUp(home.front.sites[i]), 1);
  for (const ent of entsOf(state, convoy)) killEntity(state, ent, 'gun');
  assert.ok(said(run(state, map, 2), /burnt with its lorry/));
  hang(state, place.x, place.z - 45000);
  run(state, map, 5);
  assert.equal(launchersUp(ledger), 0);
  // an escort without its lorries is no convoy to stop
  const row = { id: 999, to: 0, at: 9000, units: [{ kind: 'btr', hp: 5, ent: 0, load: 0, part: -1, fell: 0 }, { kind: 'truck', hp: 0, ent: 0, load: 0, part: -1, fell: 8000 }], known: true, said: false, there: false };
  assert.ok(!isOnRoad(row));
  row.units[1].hp = 5;
  assert.ok(isOnRoad(row));
});
test('both stacks in one blast are one call', () => {
  const state = begin(), events = destroy(state, DUMPS[0], state.front.dumps[0], 'depot');
  assert.ok(!said(events, /one stack of the West dump/));
  assert.equal(ofType(events, 'radio').filter(event => /West dump is gone/.test(event.text)).length, 1);
});
