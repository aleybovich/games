// The enemy: drones reach what they came for when ignored, the armed Geran and the Orlan do what they are there
// for, radar missiles are beaten by getting low, by ground in between and by range, the Ka-52 keeps to its side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AIR, DRONE, GROUND, SAM, KA52, HELI } from '../../js/model/config.js';
import { threatRings, interceptPoint, bearingDeg } from '../../js/model/sim.js';
import { stepGround } from '../../js/model/ground-ai.js';
import { fakeMap, emptySim, airborne, addEnemy, run, ofType } from './sim-helpers.mjs';

const flat = fakeMap();

/** A drone `metres` south of Odesa port, flying at it. */
function raider(state, map, kind, metres) {
  const asset = state.assets.find(item => item.id === 'odesa-port');
  const ent = addEnemy(state, map, kind, asset.x, asset.z + metres, { up: 200, yaw: 0 });
  ent.ai.gx = asset.x;
  ent.ai.gz = asset.z;
  ent.goalAsset = asset.id;
  return { asset, ent };
}

test('a strike drone that is ignored reaches its asset and costs it a hit; a decoy costs nothing', () => {
  for (const kind of ['geran2', 'gerbera', 'geran3', 'kh101']) {
    const state = emptySim(flat);
    const { asset, ent } = raider(state, flat, kind, 5000);
    const before = asset.hp;
    const events = run(state, flat, 160);
    assert.equal(ent.alive, false, kind);
    assert.equal(ofType(events, 'impact')[0].asset, asset.id, kind);
    assert.equal(ofType(events, 'kill').length, 0, 'nobody shot it');
    assert.equal(before - asset.hp, AIR[kind].decoy ? 0 : 1, kind);
  }
});

test('the armed Geran fires its one missile at a hunter that sits behind it, and never with threats off', () => {
  for (const threats of ['real', 'off']) {
    const state = emptySim(flat, { threats });
    airborne(state, flat, { x: 0, z: 0, agl: 400, speed: AIR.geran2armed.speedMs });
    addEnemy(state, flat, 'geran2armed', 0, -900, { up: 400 });
    const events = run(state, flat, 25);
    const launches = ofType(events, 'launch').filter(event => event.kind === 'r60ru');
    assert.equal(launches.length, threats === 'off' ? 0 : 1);
  }
  assert.ok(DRONE.REAR_MISSILE_AIM_S >= 4, 'time to notice and move off');
});

test('an Orlan left alone calls a strike that closes the base, with a warning first', () => {
  const state = emptySim(flat);
  const base = state.bases[0];
  const heli = state.heli;
  heli.hp = 100;
  const orlan = addEnemy(state, flat, 'orlan', base.x + 3000, base.z, { up: 1800 });
  orlan.goalAsset = 'base:' + base.id;
  orlan.ai.gx = base.x;
  orlan.ai.gz = base.z;
  let warned = 0, struck = 0;
  const events = run(state, flat, DRONE.SPOTTER_CALL_S + 90, (input, s) => {
    if (!struck && base.closedUntil > s.t) struck = s.t;
  });
  for (const event of ofType(events, 'radio')) {
    if (!event.text.includes('20 seconds')) continue;
    warned += 1;
    assert.equal(event.urgent, true, 'a strike seconds away is an urgent call: it does not wait behind other messages');
  }
  assert.equal(warned, 1);
  assert.equal(ofType(events, 'strike')[0].base, base.id);
  assert.ok(struck > DRONE.SPOTTER_CALL_S);
  assert.ok(heli.hp < 50, 'parked on the pad: badly hurt');
});

/** A Tor at the origin and the helicopter 8 km south of it at `agl`, for `seconds`; control flies. */
function underTor(map, agl, seconds, control) {
  const state = emptySim(map);
  const heli = airborne(state, map, { x: 0, z: 8000, agl, yaw: Math.PI / 2, speed: 60 });
  addEnemy(state, map, 'tor', 0, 0);
  const events = run(state, map, seconds, control);
  return { state, heli, events };
}
test('a Tor hits a helicopter that stays high, and tells it first', () => {
  const { heli, events } = underTor(flat, 300, 30);
  assert.ok(ofType(events, 'hit').some(event => event.by === 'samRadar'));
  const kinds = ofType(events, 'warn').map(event => event.kind);
  assert.ok(kinds.indexOf('radar') >= 0 && kinds.indexOf('radar') < kinds.indexOf('missile'));
  assert.ok(heli.hp < HELI.HP);
});
test('the warning points at the radar that sees the helicopter: the one that tracks it, then the nearest, and a missile first', () => {
  const lookers = (...at) => {
    const state = emptySim(flat), heli = airborne(state, flat, { x: 0, z: 0, agl: 300, yaw: 1, speed: 0 });
    for (const [x, z] of at) addEnemy(state, flat, 'tor', x, z);
    return { state, warn: heli.warn };
  };
  const { rangeM, radarM } = GROUND.tor, seen = (rangeM + radarM) / 2, near = rangeM * 0.8, east = Math.PI / 2;
  const points = (warn, radar, bearing) => { assert.equal(warn.radar, radar); assert.ok(Math.abs(warn.bearing - bearing) < 0.05, `${warn.bearing} for ${bearing}`); };
  const first = at => { const { state, warn } = lookers(...at); run(state, flat, 0.1); return warn; };
  points(first([[seen, 0]]), 1, east);
  points(first([[0, seen + 200], [seen, 0]]), 1, east);
  points(first([[0, -seen], [near, 0]]), 2, east);
  points(first([[near, 0], [0, -seen]]), 2, east);
  const { state, warn } = lookers([near, 0], [0, -seen]);
  run(state, flat, 0.1);
  warn.missiles = 1;
  warn.bearing = -2;
  stepGround(state, flat, 0.05);
  points(warn, 2, -2);
});
test('flying low a Tor never sees the helicopter', () => {
  const { heli, events } = underTor(flat, 15, 40);
  assert.equal(heli.warn.radar, 0);
  assert.equal(ofType(events, 'launch').length, 0);
});
test('diving to the deck within four seconds of the launch warning beats the missile', () => {
  let launchedAt = -1;
  const { heli, events } = underTor(flat, 80, 40, (input, state) => {
    if (launchedAt < 0 && state.heli.warn.missiles > 0) launchedAt = state.t;
    input.lift = launchedAt >= 0 && state.t - launchedAt > 3.5 ? -1 : 0;
  });
  assert.ok(launchedAt > SAM.radar.TRACK_S - 0.5);
  assert.equal(ofType(events, 'hit').length, 0);
  assert.equal(heli.hp, HELI.HP);
});
test('getting behind a bluff beats the missile too', () => {
  const bluff = fakeMap({ height: x => (x > 500 && x < 900 ? 260 : 40) });
  const state = emptySim(bluff);
  // flying east past the end of the ridge: ground comes between the helicopter and the Tor as the missile flies
  const heli = airborne(state, bluff, { x: -300, z: 7000, agl: 200, yaw: Math.PI / 2, speed: 89 });
  addEnemy(state, bluff, 'tor', -300, 0);
  heli.agl = 200;
  const events = run(state, bluff, 40);
  assert.ok(ofType(events, 'launch').length > 0, 'it was shot at');
  assert.equal(ofType(events, 'hit').length, 0);
});
test('units keep quiet outside their envelope and with threats off', () => {
  const far = emptySim(flat);
  airborne(far, flat, { x: 0, z: GROUND.tor.rangeM + 14000, agl: 500 });
  addEnemy(far, flat, 'tor', 0, 0);
  addEnemy(far, flat, 'strela', 0, 200);
  assert.equal(ofType(run(far, flat, 20), 'launch').length, 0);
  const off = emptySim(flat, { threats: 'off' });
  airborne(off, flat, { x: 0, z: 3000, agl: 300 });
  for (const kind of ['tor', 'pantsir', 'strela', 'manpads', 'zu23']) addEnemy(off, flat, kind, 0, 0);
  const events = run(off, flat, 30);
  assert.equal(ofType(events, 'launch').length + ofType(events, 'gun').length, 0);
  assert.equal(off.heli.hp, HELI.HP);
  assert.deepEqual(threatRings(off), []);
});

test('an anti-aircraft gun hurts a helicopter in its reach, less when it crosses fast', () => {
  const hurt = speed => {
    const state = emptySim(flat);
    const heli = airborne(state, flat, { x: 0, z: 900, agl: 150, yaw: Math.PI / 2, speed });
    addEnemy(state, flat, 'zu23', 0, 0);
    let still = 0;
    run(state, flat, 8, () => { still += 1; if (speed === 0) heli.x = 0; });
    return HELI.HP - heli.hp;
  };
  const hovering = hurt(0), crossing = hurt(85);
  assert.ok(hovering > 15 && hovering < 75, 'hovering ' + hovering);
  assert.ok(crossing < hovering * 0.75, 'crossing ' + crossing);
});

test('the Ka-52 comes for a helicopter it sees, but not deep over Ukrainian-held ground', () => {
  const front = fakeMap({ occupied: (x, z) => z > 0 });
  const state = emptySim(front);
  const heli = airborne(state, front, { x: 0, z: -9000, agl: 200, speed: 0 });
  const ka = addEnemy(state, front, 'ka52', 0, -500, { up: 100, yaw: 0, speed: 60 });
  ka.ai.mode = 'patrol';
  ka.loop = true;
  ka.route = [{ x: 0, z: 3000, alt: 80 }, { x: 6000, z: 3000, alt: 80 }];
  ka.missiles = 4;
  let deepest = 0, attacked = false;
  run(state, front, 200, () => {
    heli.hp = 100;
    heli.z = Math.max(heli.z, -9000);
    deepest = Math.min(deepest, ka.z);
    if (ka.ai.mode === 'attack') attacked = true;
  });
  assert.equal(attacked, true);
  assert.ok(deepest < -1500 && deepest > -KA52.MAX_INTO_UA_M - 500, 'deepest ' + deepest);
});

test('the helpers for the map: bearings, rings and the meeting point', () => {
  assert.equal(bearingDeg(0, 0, 0, -10), 0);
  assert.equal(bearingDeg(0, 0, 10, 0), 90);
  assert.equal(bearingDeg(0, 0, 0, 10), 180);
  const state = emptySim(flat);
  addEnemy(state, flat, 'tor', 100, 200);
  const rings = threatRings(state);
  assert.deepEqual([rings.length, rings[0].x, rings[0].z, rings[0].rangeM, rings[0].kind], [1, 100, 200, GROUND.tor.rangeM, 'tor']);
  const heli = { x: 0, z: 0, speed: 0 };
  const meet = interceptPoint(heli, { x: 0, z: -10000, vx: 50, vz: 0 });
  assert.equal(meet.ok, true);
  assert.ok(Math.abs(Math.hypot(meet.x, meet.z) - HELI.CRUISE_SPEED_MS * meet.t) < 1);
  assert.equal(interceptPoint(heli, { x: 0, z: -10000, vx: 0, vz: -125 }).ok, false);
});
