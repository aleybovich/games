// The ground crew of a forward base (model/crew.js, crew-act.js, crew-way.js, crew-rig.js): they do their work at each
// of the seven, nobody jumps, slides on his feet or walks through the helicopter, the trolley or what stands about, the
// player may lift off at any moment, shells send them behind the sandbags, and a moment kept as JSON goes on the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { emptySim, airborne, run, notFinite, fakeMap } from './sim-helpers.mjs';
import { BASES } from '../../js/model/places.js';
import { HELI, BASE, STEP_S } from '../../js/model/config.js';
import { worldOf } from '../../js/model/world.js';
import { crewAct, newCrewAct } from '../../js/model/crew-act.js';
import { poseCrew, MOVE } from '../../js/model/crew-rig.js';
import { inHull, inCart, inPose, cartWay } from '../../js/model/crew-way.js';
import { PUSHER_M } from '../../js/model/farps.js';
import { planDistance } from '../../js/model/solids.js';
import { createSim } from '../../js/model/sim.js';
import { saveWorld, readWorld, resumeWorld } from '../../js/model/front-save.js';
import { createHistory, record, poseAt, span } from '../../js/model/rewind.js';

const map = await realMap(), farps = BASES.filter(base => base.kind === 'farp');
const siteOf = base => worldOf(map).sites.bases[BASES.indexOf(base)];
const copy = value => JSON.parse(JSON.stringify(value));
const empty = heli => Object.assign(heli, { gun: 200, rockets: 4, atgm: 0, fuelL: 700 });
const crewOf = (state, base) => (state.crew && state.crew.base === base.id ? state.crew : null);

/** Coming in from a bearing with next to nothing left, the auto-land on. */
function comingIn(base, bearing, range = 900) {
  const state = emptySim(map);
  empty(airborne(state, map, { x: base.x + Math.sin(bearing) * range, z: base.z - Math.cos(bearing) * range, agl: 60, yaw: bearing + Math.PI, speed: 35 }));
  return state;
}
/** Standing on a base's pad, turned by `off` from the way the pad points. */
function standing(base, off = 0, right = 0, ahead = 0) {
  const state = emptySim(map), site = siteOf(base), { heli } = state, x = site.worldX(right, ahead), z = site.worldZ(right, ahead);
  Object.assign(heli, { x, z, yaw: site.yaw + off, y: map.heightAt(x, z) + HELI.GEAR_HEIGHT_M, speed: 0, vs: 0, agl: 0, landed: true, baseId: base.id, rotor: 1 });
  empty(heli);
  return state;
}
const LEG = 0.44;
/** Both feet of a posed person: how high the ankles are over where they stand, and how far ahead of the place. */
function feet(out) {
  return ['L', 'R'].map(side => {
    const hip = out.joints['hip' + side][0], shin = hip + out.joints['knee' + side][0];
    return { up: out.root[1] + 2 * LEG - LEG * (Math.cos(hip) + Math.cos(shin)), ahead: out.root[2] - LEG * (Math.sin(hip) + Math.sin(shin)) };
  });
}
/** Looks on while something goes on, and complains of whatever the crew does that nobody can. */
function watcher(base) {
  const site = siteOf(base), act = newCrewAct(), out = {}, before = [], solids = site.solids;
  const seen = { stages: new Set(), moves: [new Set(), new Set(), new Set()], slid: 0, walked: 0, loaded: 0, cartNear: Infinity, act };
  let last = null;
  return { seen, look(state) {
    const crew = crewOf(state, base), { heli } = state, tell = who => `${base.name}, ${crew ? `${crew.stage} ${crew.t.toFixed(2)} s` : 'at home'}, ${who} (${act.people[who].move})`;
    crewAct(site, crew, heli, state.t, map, act);
    if (crew) seen.stages.add(crew.stage);
    const pose = { x: heli.x, z: heli.z, yaw: heli.yaw }, { cart } = act;
    if (last && Math.hypot(cart.x - last.x, cart.z - last.z) > 0.08) assert.fail(`${tell(1)}: the trolley jumps ${Math.hypot(cart.x - last.x, cart.z - last.z).toFixed(2)} m`);
    last = { x: cart.x, z: cart.z };
    if (heli.landed) assert.ok(!inHull(pose, cart.x, cart.z, 0) || crew.cart > 0 || cart.m > 0, 'the trolley is under the hull only when it was brought there');
    act.people.forEach((person, who) => {
      poseCrew(person, out);
      seen.moves[who].add(person.move);
      const both = feet(out), sin = Math.sin(person.turn), cos = Math.cos(person.turn), was = before[who];
      let straight = false;
      if (was) {
        const by = Math.hypot(person.x - was.x, person.z - was.z), turned = Math.abs(Math.atan2(Math.sin(person.turn - was.turn), Math.cos(person.turn - was.turn)));
        assert.ok(by < 3.4 * STEP_S, `${tell(who)} jumps ${by.toFixed(2)} m`);
        assert.ok(turned < 12 * STEP_S, `${tell(who)} spins ${turned.toFixed(2)} rad at ${JSON.stringify(inPose({ ...site }, person.x, person.z))}`);
        for (const joint of ['hipL', 'kneeR', 'shoulderL', 'spine', 'elbowR']) assert.ok(Math.abs(out.joints[joint][0] - was[joint]) < 32 * STEP_S, `${tell(who)}: ${joint} snaps by ${(out.joints[joint][0] - was[joint]).toFixed(2)}`);
        // a foot that is down stays where it is (round a corner it turns a little under him)
        straight = turned < 0.4 * STEP_S;
        if (straight && person.mix === 1 && was.mix === 1 && was.move === person.move && MOVE[person.move].cycleM) {
          seen.walked += by;
          both.forEach((foot, i) => { if (foot.up < 0.004 && was.feet[i].up < 0.004) seen.slid += Math.hypot(person.x + sin * foot.ahead - was.feet[i].x, person.z + cos * foot.ahead - was.feet[i].z); });
        }
      }
      before[who] = { x: person.x, z: person.z, turn: person.turn, move: person.move, mix: person.mix, feet: both.map(foot => ({ up: foot.up, x: person.x + sin * foot.ahead, z: person.z + cos * foot.ahead })), hipL: out.joints.hipL[0], kneeR: out.joints.kneeR[0], shoulderL: out.joints.shoulderL[0], spine: out.joints.spine[0], elbowR: out.joints.elbowR[0] };
      if (heli.landed) assert.ok(!inHull(pose, person.x, person.z, 0.2), `${tell(who)} is in the helicopter at ${JSON.stringify(inPose(pose, person.x, person.z))}`);
      assert.ok(!inCart(cart, person.x, person.z, 0.12), `${tell(who)} is in the trolley at ${JSON.stringify([inPose(site, person.x, person.z), inPose(site, cart.x, cart.z)])}`);
      for (const solid of solids) assert.ok(planDistance(solid, person.x, person.z) > 0.2, `${tell(who)} is in ${solid.what}`);
      act.people.forEach((other, k) => { if (k > who) assert.ok(Math.hypot(other.x - person.x, other.z - person.z) > 0.45, `${tell(who)} is ${Math.hypot(other.x - person.x, other.z - person.z).toFixed(2)} m from ${k} (${other.move}) at ${JSON.stringify(inPose({ ...site }, person.x, person.z))}`); });
    });
    if (act.people[1].move === 'loadRocket') { seen.loaded += STEP_S; seen.cartNear = Math.min(seen.cartNear, Math.hypot(cart.x - heli.x, cart.z - heli.z)); }
  } };
}

test('at each of the seven the crew marshals, loads, feeds, waves off and is gone when the helicopter leaves', () => {
  for (const base of farps) for (const bearing of [0.5, 3.6]) {
    const state = comingIn(base, bearing), { seen, look } = watcher(base), { heli } = state;
    let served = -1, gone = false;
    run(state, map, 130, (input, s, i) => {
      if (i === 0) input.cmd.push('land');
      look(s);
      if (served < 0 && heli.landed && heli.gun > 1000) served = s.t;
      if (served > 0 && s.t > served + 25) { input.lift = 1; input.sy = heli.agl > 4 && heli.speed < 30 ? 1 : 0; }
      if (served > 0 && !heli.landed && !s.crew) gone = true;
    });
    const where = `${base.name} from ${bearing}`;
    assert.ok(heli.alive && served > 0 && gone, `${where}: served ${served}, gone ${gone}`);
    for (const stage of ['meet', 'work', 'done']) assert.ok(seen.stages.has(stage), `${where}: ${stage}`);
    assert.ok(seen.moves[0].has('marshalIn') && seen.moves[0].has('allDone') && seen.moves[2].has('loadBelt'), where + ': ' + seen.moves.map(moves => [...moves].join(' ')).join(' | ') + ' ' + [...seen.stages]);
    assert.ok(seen.loaded > 4, `${where}: rockets are loaded for ${seen.loaded.toFixed(1)} s`);
    assert.ok(seen.cartNear < 4, `${where}: the trolley comes to ${seen.cartNear.toFixed(1)} m`);
    assert.ok(seen.slid < 0.03 * seen.walked, `${where}: feet slide ${seen.slid.toFixed(2)} m in ${seen.walked.toFixed(0)}`);
    assert.equal(notFinite(state), '');
  }
});

test('they work on a helicopter however it stands, and one far off the middle they let be', () => {
  let reached = 0, all = 0;
  for (const base of [farps[0], farps[3]]) for (let k = 0; k < 8; k++) {
    const state = standing(base, k * Math.PI / 4, k % 3 - 1, k % 2 * 2 - 1), { seen, look } = watcher(base);
    run(state, map, BASE.REARM_S + 25, (input, s) => look(s));
    all++;
    if (seen.loaded > 0) reached++;
    assert.ok(seen.moves[2].has('loadBelt'), `${base.name} ${k}`);
  }
  assert.ok(reached >= all * 0.6, `the trolley got to ${reached} of ${all}`);
  const off = standing(farps[0], 0, 0, 20), { seen, look } = watcher(farps[0]);
  run(off, map, 20, (input, s) => look(s));
  assert.ok(!seen.moves[2].has('loadBelt') && seen.loaded === 0);
});

test('lifting off at any moment is allowed: nobody jumps, all go home, and the trolley is fetched', () => {
  const base = farps[1];
  for (let at = 1; at < 46; at += 6.3) {
    const state = standing(base), { heli } = state, { look } = watcher(base);
    run(state, map, at + 95, (input, s) => { look(s); if (s.t > at) { input.lift = heli.agl < 60 ? 1 : 0; input.sy = heli.agl > 4 && heli.speed < 12 ? 1 : 0; } });
    assert.ok(heli.alive && !heli.landed, `${at}`);
    assert.equal(state.crew, null, `off after ${at} s they are home again: ${state.crew && state.crew.stage}`);
  }
});

test('down again before they are home, and turned another way: they go on from where they are', () => {
  const base = farps[4], state = standing(base), { heli } = state, { look, seen } = watcher(base);
  let hops = 0;
  run(state, map, 150, (input, s, i) => {
    look(s);
    const k = i * STEP_S % 30;
    if (k > 17 && k < 19.5) { input.lift = 1; input.sx = 1; if (heli.landed) hops++; } else if (!heli.landed) input.lift = -0.6;
    if (heli.landed && heli.gun > 1000) empty(heli);
  });
  assert.ok(hops > 2 && heli.alive , `${hops} ${heli.causeWhat} ${seen.loaded}`);
});

test('shells send everybody behind the sandbags before the first of them, and afterwards they get up', () => {
  const base = farps[2], state = standing(base), site = siteOf(base), { seen, look } = watcher(base);
  run(state, map, 90, (input, s) => {
    // (only what the crew reads of the front: the rest of it has nothing to do here)
    if (s.t > 14 && s.t < 50) s.front = { strike: { kind: 'guns', base: base.id, at: Math.max(30, s.t + 1), left: 5 } }; else s.front = null;
    look(s);
    if (s.t > 29 && s.t < 50) seen.act.people.forEach((person, k) => {
      assert.ok(person.move === 'takeCover' && person.phase > 0.2, `${k} at ${s.t.toFixed(1)} s: ${person.move}`);
      assert.ok(Math.hypot(person.x - site.crew.home[k].x, person.z - site.crew.home[k].z) < 1.4);
    });
  });
  assert.ok(seen.stages.has('cover'));
});

test('a moment kept as JSON goes on to the same end, a replay finds everybody where they were', () => {
  const base = farps[5], state = standing(base), history = createHistory(), act = newCrewAct(), then = newCrewAct(), site = siteOf(base), kept = [];
  run(state, map, 40, (input, s, i) => { record(history, s); if (i % 97 === 0) kept.push({ t: s.t, act: copy(crewAct(site, crewOf(s, base), s.heli, s.t, map, act)) }); });
  for (const { t, act: was } of kept) {
    if (t < span(history).from) continue;
    const pose = poseAt(history, t);
    crewAct(site, pose.crew, pose.heli, pose.t, map, then);
    was.people.forEach((person, k) => assert.ok(Math.hypot(person.x - then.people[k].x, person.z - then.people[k].z) < 0.8, `${t}: ${k}`));
  }
  const one = standing(base);
  run(one, map, 21);
  const two = copy(one);
  run(one, map, 20); run(two, map, 20);
  assert.deepEqual(two.crew, one.crew);
  assert.ok(JSON.stringify(one.crew).length < 1200, 'a small thing to keep');
});

test('the way of the trolley is worked out quickly, and nothing of the crew is made where there is no base', () => {
  const site = siteOf(farps[0]);
  const t0 = performance.now();
  for (let k = 0; k < 40; k++) cartWay(site.crew.cart, { x: site.x + k * 0.05, z: site.z, yaw: k }, PUSHER_M);
  assert.ok((performance.now() - t0) / 40 < 12);
  const sim = emptySim(fakeMap());
  run(sim, fakeMap(), 3);
  assert.equal(sim.crew, null);
});

test('a world kept before there were crews is gone on with', () => {
  const state = createSim(map, 'world'), kept = {}, storage = { setItem: (key, text) => { kept[key] = text; }, getItem: key => kept[key] ?? null, removeItem: key => { delete kept[key]; } };
  run(state, map, 1);
  saveWorld(storage, state);
  const saved = readWorld(storage);
  delete saved.state.crew;
  saved.state.score = 1234;
  const again = resumeWorld(map, saved);
  assert.equal(again.crew, null);
  assert.equal(again.score, 1234, 'the same world, not a new one');
});
