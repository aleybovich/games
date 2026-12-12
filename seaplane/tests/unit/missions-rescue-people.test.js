// Search and rescue: how the people move (js/features/missions/rescue/people-model.js and the journeys, the skiff
// and the pier under it). They never go faster than somebody walks, wades or swims, never jump from one place to
// another, come aboard by the float on their side and the cabin door, row the skiff alongside, get out of the door
// where the aircraft actually lies at the pier, walk its deck and then stand still.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESCUE } from '../../js/features/missions/config.js';
import { BODY } from '../../js/features/missions/rescue/body-model.js';
import { ankleOfLeg } from '../../js/features/missions/rescue/body-model.js';
import { DOING, PACE, createMember, hold, path, placeMember, setJourney, stepMember, toLocal, toWorld } from '../../js/features/missions/rescue/journey-model.js';
import {
  PHASE, createParty, isAboard, isAshore, isBoarding, landingNow, placeInSkiff, placeOnShore, startAshore, startBoarding, stepParty,
  wantsEngineStopped,
} from '../../js/features/missions/rescue/people-model.js';
import { DECK, pierLocal, pierOffShore, pierPoint, standOnPier } from '../../js/features/missions/rescue/pier-model.js';
import { SKIFF_MODE } from '../../js/features/missions/rescue/skiff-model.js';
import { seededRand } from './helpers/fake-terrain.js';

const DT = 1 / 60;
/** A beach: dry land north of z = 0, the sea bed falling away to the south. */
const beach = (x, z) => -z * 0.22;
const deepSea = () => -20;
/**
 * The fastest anybody goes: a swimmer's surge after the kick (a walker is slower), and the body in the middle of a
 * long step across a gap. Riders move with what they ride.
 */
const TOP_SPEED_MS = 1.5;
const TOP_STEP_MS = 1.9;
/** The fastest somebody's hips rise or sink: climbing onto a float, stepping down from a door. */
const TOP_RISE_MS = 1.9;

function world(heightAt, plane) {
  return { heightAt, waveAt: () => 0, timeS: 0, plane };
}

function planeAt(x, z, yaw) {
  return { x, y: 2.2, z, yaw, pitch: 0.03, speed: 0, onWater: true };
}

/** Steps the party for `seconds`, or until done(); each(member, before, moved) sees every person after every step. */
function live(party, env, seconds, done, each) {
  const before = party.members.map(() => ({ x: 0, z: 0, hips: 0, visible: false }));
  for (let t = 0; t < seconds && !(done && done()); t += DT) {
    party.members.forEach((member, i) => {
      before[i].x = member.x;
      before[i].z = member.z;
      before[i].hips = member.baseY + member.pose.pelvisY * member.scale;
      before[i].visible = member.visible;
    });
    env.timeS += DT;
    stepParty(party, env, DT);
    if (each) party.members.forEach((member, i) => each(member, before[i]));
  }
}

/** Fails when somebody goes faster than a person can or moves without crossing the ground between. */
function watchMotion(craftSpeed = 0) {
  const seen = { speed: 0, rise: 0 };
  return {
    seen,
    each(member, before) {
      if (!member.visible || !before.visible) return;
      const speed = Math.hypot(member.x - before.x, member.z - before.z) / DT;
      const rise = Math.abs(member.baseY + member.pose.pelvisY * member.scale - before.hips) / DT;
      seen.speed = Math.max(seen.speed, speed);
      seen.rise = Math.max(seen.rise, rise);
      const top = member.doing === DOING.MOVE ? TOP_STEP_MS : TOP_SPEED_MS;
      assert.ok(speed <= top + craftSpeed, `${member.doing}: ${speed.toFixed(2)} m/s over the ground`);
      assert.ok(rise <= TOP_RISE_MS, `${member.doing}: the hips move ${rise.toFixed(2)} m/s up or down`);
    },
  };
}

function shoreParty(count = 3) {
  const party = createParty({ count, rand: seededRand(7) });
  const stands = [];
  for (let i = 0; i < count; i++) stands.push({ x: (i - (count - 1) / 2) * 1.5, z: -1.4 });
  placeOnShore(party, stands, 0);
  return party;
}

/* ---------- waiting ---------- */

test('waiting, they signal with both arms from afar and wave when the aircraft is close; nobody leaves the ground', () => {
  const party = shoreParty();
  const env = world(beach, planeAt(0, 2000, 0));
  const hips = [];
  live(party, env, 3, null, member => hips.push(member.pose.pelvisY));
  assert.ok(party.members.every(member => member.doing === DOING.HAIL), 'far off: both arms');
  env.plane = planeAt(0, 200, 0);
  live(party, env, 3, null, member => hips.push(member.pose.pelvisY));
  assert.ok(party.members.every(member => member.doing === DOING.WAVE), 'close: a wave');
  assert.ok(Math.max(...hips) - Math.min(...hips) < 0.08, 'they stand: the hips hardly move, ' + (Math.max(...hips) - Math.min(...hips)));
  for (const member of party.members) {
    assert.equal(member.z, -1.4, 'where they were put');
    assert.ok(Math.abs(member.baseY - beach(member.x, member.z)) < 1e-9, 'feet on the beach');
  }
  assert.equal(wantsEngineStopped(party), false);
});

/* ---------- coming aboard from a beach ---------- */

test('from a beach they walk in, wade, swim out and climb aboard: at a person\'s speed, without a jump', () => {
  const party = shoreParty();
  const env = world(beach, planeAt(3, 30, Math.PI / 2 + 0.2));
  stepParty(party, env, DT);
  startBoarding(party);
  assert.equal(isBoarding(party), true);
  assert.equal(wantsEngineStopped(party), true, 'nobody swims up to a turning propeller');
  const motion = watchMotion();
  const did = new Set();
  let swimmingLow = 0;
  live(party, env, 200, () => isAboard(party), (member, before) => {
    motion.each(member, before);
    did.add(member.doing);
    if (member.doing === DOING.SWIM) swimmingLow = Math.min(swimmingLow, member.pose.pelvisY);
  });
  assert.equal(isAboard(party), true, 'everybody is in');
  for (const doing of [DOING.WADE, DOING.SWIM, DOING.MOVE, DOING.WALK, DOING.GONE]) assert.ok(did.has(doing), 'they ' + doing);
  assert.ok(swimmingLow < -0.1, 'a swimmer lies in the water: the hips ' + swimmingLow.toFixed(2) + ' m under it');
  assert.ok(env.timeS > 25 && env.timeS < 110, 'about a minute for 30 m and three people: ' + env.timeS.toFixed(0) + ' s');
  assert.ok(motion.seen.speed > 0.9, 'they did move: ' + motion.seen.speed);
  assert.equal(wantsEngineStopped(party), false, 'all in: the engine may run again');
  assert.ok(party.members.every(member => !member.visible && member.aboard));
});

test('they come aboard by the float on their side and the cabin door, one at a time on the float', () => {
  for (const yaw of [Math.PI / 2, -Math.PI / 2, 0.3, Math.PI - 0.4]) {
    const party = shoreParty();
    const env = world(beach, planeAt(2, 28, yaw));
    stepParty(party, env, DT);
    startBoarding(party);
    const local = { x: 0, z: 0 };
    const beachSide = toLocal(party.craft, 0, -1.4, local).x >= 0 ? 1 : -1;
    assert.equal(party.side, beachSide, 'the float toward the beach');
    const last = party.members.map(() => ({ x: 0, z: 0 }));
    let onFloat = 0;
    live(party, env, 240, () => isAboard(party), member => {
      if (!member.visible) return;
      toLocal(party.craft, member.x, member.z, last[member.index]);
      const at = last[member.index];
      // on the aircraft they are on that float, or going in at the door: never across its middle or on the far float
      if (member.frame === party.craft) assert.ok(party.side * at.x > 0, 'on their side of the aircraft');
      // in the water they keep clear of the propeller: never close in front of the nose
      if (!member.frame) assert.ok(!(Math.abs(at.x) < 1 && at.z < -2.5 && at.z > -7), 'not under the propeller');
    });
    party.members.forEach(member => {
      if (member.frame === party.craft && member.visible) onFloat++;
    });
    assert.equal(onFloat, 0);
    assert.equal(isAboard(party), true, 'yaw ' + yaw);
    for (const at of last) {
      assert.ok(Math.abs(at.z - RESCUE.DOOR_Z_M) < 0.05, 'they vanish at the door: ' + at.z);
      assert.ok(Math.abs(at.x - party.side * RESCUE.CABIN_X_M) < 0.05, 'inside the cabin: ' + at.x);
    }
  }
});

test('on the float they keep out of each other\'s way, and swimmers keep apart', () => {
  const party = shoreParty();
  const env = world(beach, planeAt(3, 30, Math.PI / 2));
  stepParty(party, env, DT);
  startBoarding(party);
  let closest = Infinity;
  live(party, env, 200, () => isAboard(party), () => {
    // one climbs in at the door while the next hauls themselves out of the water further aft: never more
    const riders = party.members.filter(member => member.visible && (member.frame === party.craft || member.doing === DOING.MOVE));
    assert.ok(riders.length <= 2, 'two on the aircraft at most');
    if (riders.length === 2) assert.ok(Math.hypot(riders[0].x - riders[1].x, riders[0].z - riders[1].z) > 0.9, 'apart');
    const swimmers = party.members.filter(member => member.visible && !member.frame && member.doing === DOING.SWIM);
    for (const a of swimmers) for (const b of swimmers) if (a !== b) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
  });
  assert.ok(closest > 0.7, 'swimmers do not swim into each other: ' + closest.toFixed(2) + ' m');
});

test('an aircraft that still drifts a little is boarded all the same; one that drifts off is given up until it is back', () => {
  const party = shoreParty();
  const env = world(beach, planeAt(3, 26, Math.PI / 2));
  stepParty(party, env, DT);
  startBoarding(party);
  env.plane.speed = 0.3;
  const motion = watchMotion(0.3);
  live(party, env, 300, () => isAboard(party), (member, before) => {
    if (member.index === 0) env.plane.x += 0.3 * DT / 3;
    motion.each(member, before);
  });
  assert.equal(isAboard(party), true, 'boarded while drifting at 0.3 m/s');
  // drifting away faster than anybody swims
  const left = shoreParty();
  const off = world(beach, planeAt(3, 26, Math.PI / 2));
  stepParty(left, off, DT);
  startBoarding(left);
  off.plane.speed = 2.5;
  live(left, off, 120, () => !isBoarding(left), member => {
    if (member.index === 0) off.plane.z += 2.5 * DT;
  });
  assert.equal(left.phase, PHASE.WAIT, 'they wait again');
  assert.equal(wantsEngineStopped(left), false, 'the engine is started for the pilot to come back');
  assert.ok(left.planeAwayM > RESCUE.BOARD_GIVE_UP_M);
  off.plane.speed = 0;
  off.plane.z = left.members[0].z + 20;
  stepParty(left, off, DT);
  startBoarding(left);
  live(left, off, 300, () => isAboard(left), watchMotion().each);
  assert.equal(isAboard(left), true, 'and come aboard when it is back');
});

/* ---------- coming aboard from the skiff ---------- */

test('the skiff is rowed over, made fast and hauled alongside the float; its crew steps across and climbs in, and it is cast off', () => {
  for (const [count, yaw] of [[2, 0.4], [1, 2.6], [2, -1.9]]) {
    const party = createParty({ count, rand: seededRand(3) });
    placeInSkiff(party, 0, 0, yaw);
    const env = world(deepSea, planeAt(15, 9, 1.1));
    live(party, env, 1);
    assert.equal(party.skiff.mode, SKIFF_MODE.ADRIFT);
    for (const member of party.members) assert.ok(Math.abs(member.baseY - 0.17) < 1e-6, 'standing on the floor boards');
    startBoarding(party);
    const motion = watchMotion(RESCUE.ROW_MS);
    const did = new Set();
    const skiffWas = { x: 0, z: 0 };
    const modes = new Set();
    let topRow = 0;
    live(party, env, 240, () => isAboard(party), (member, before) => {
      motion.each(member, before);
      did.add(member.doing);
      if (member.index !== 0) return;
      const skiff = party.skiff;
      modes.add(skiff.mode);
      if (skiff.mode === SKIFF_MODE.ALONGSIDE) {
        const held = toLocal(party.craft, skiff.x, skiff.z, { x: 0, z: 0 });
        assert.ok(Math.abs(Math.abs(held.x) - RESCUE.SKIFF_DOCK_X_M) < 1e-6 && Math.abs(held.z - RESCUE.SKIFF_DOCK_Z_M) < 1e-6, 'held alongside the float');
        assert.equal(Math.sign(held.x), party.side);
      }
      if (skiffWas.x || skiffWas.z) {
        const moved = Math.hypot(skiff.x - skiffWas.x, skiff.z - skiffWas.z);
        assert.ok(moved <= RESCUE.ROW_MS * DT + 0.06, 'the skiff does not jump: ' + moved);
        topRow = Math.max(topRow, skiff.speed);
      }
      skiffWas.x = skiff.x;
      skiffWas.z = skiff.z;
    });
    assert.equal(isAboard(party), true, count + ' aboard');
    assert.ok(topRow <= RESCUE.ROW_MS + 1e-9 && topRow > 0.8, 'rowed, no faster than a rowing boat: ' + topRow);
    assert.ok(did.has(DOING.ROW) && did.has(DOING.MOVE) && did.has(DOING.WALK), [...did].join());
    assert.ok(!did.has(DOING.SWIM) && !did.has(DOING.WADE), 'nobody gets wet');
    for (const mode of [SKIFF_MODE.ROWING, SKIFF_MODE.LINE, SKIFF_MODE.ALONGSIDE, SKIFF_MODE.LEFT]) assert.ok(modes.has(mode), 'the skiff was ' + mode);
    assert.equal(party.skiff.mode, SKIFF_MODE.LEFT, 'the empty skiff is cast off');
    assert.equal(party.skiff.line, null);
    const lies = toLocal(party.craft, party.skiff.x, party.skiff.z, { x: 0, z: 0 });
    assert.ok(Math.abs(lies.x) > RESCUE.SKIFF_DOCK_X_M + 0.2 && Math.abs(lies.x) < RESCUE.SKIFF_DOCK_X_M + 4, 'shoved clear of the float: ' + lies.x.toFixed(2));
    assert.ok(Math.abs(lies.z - RESCUE.SKIFF_DOCK_Z_M) < 1, 'beside where it lay');
    assert.equal(Math.sign(lies.x), party.side);
  }
});

test('one person in the skiff rows it themselves; passengers sit while the first rows', () => {
  const party = createParty({ count: 2, rand: seededRand(5) });
  placeInSkiff(party, 0, 0, 0);
  const env = world(deepSea, planeAt(20, 5, 0.5));
  live(party, env, 0.5);
  startBoarding(party);
  live(party, env, 8);
  assert.equal(party.skiff.mode, SKIFF_MODE.ROWING);
  assert.equal(party.members[0].doing, DOING.ROW);
  assert.equal(party.members[1].doing, DOING.SIT);
  // the aircraft is taxiing: the oars rest
  env.plane.speed = RESCUE.SKIFF_CHASE_MAX_MS + 1;
  live(party, env, 4);
  assert.equal(party.members[0].doing, DOING.SIT);
  assert.ok(party.skiff.speed < 0.2, 'the skiff loses its way: ' + party.skiff.speed);
});

/* ---------- coming ashore at the pier ---------- */

const WATER = { x: 1000, z: 500, shoreAng: 0, shoreDist: 120 }; // the shore is to the east
const pier = pierOffShore(WATER);

/** The aircraft at a place of the dock's own axes, its nose turned `off` radians from pointing at the shore. */
function berthedAt(localX, localZ, off = 0) {
  const at = pierPoint(pier, localX, localZ, { x: 0, z: 0 });
  return planeAt(at.x, at.z, pier.facing + Math.PI + off);
}

function partyAboard(env, count = 3) {
  const party = createParty({ count, rand: seededRand(11) });
  stepParty(party, env, DT);
  startAshore(party, pier);
  return party;
}

const onDeck = (at, rect, slack = 0.02) => at.x >= rect.x0 - slack && at.x <= rect.x1 + slack && at.z >= rect.z0 - slack && at.z <= rect.z1 + slack;

test('at the pier they get out of the cabin door where the aircraft lies, not at the end of the pier', () => {
  const berths = [[RESCUE.PIER_BERTH_X_M, RESCUE.PIER_BERTH_Z_M, 0], [-3.3, 4, 0], [3.2, -2, Math.PI], [0.4, -15.3, Math.PI / 2]];
  for (const [x, z, off] of berths) {
    const env = world(deepSea, berthedAt(x, z, off));
    const party = partyAboard(env);
    assert.ok(party.members.every(member => !member.visible), 'in the cabin');
    const first = party.members.map(() => null);
    live(party, env, 30, () => first.every(Boolean), member => {
      if (member.visible && !first[member.index]) first[member.index] = { x: member.x, z: member.z, y: member.baseY };
    });
    const door = toWorld(party.craft, party.side * RESCUE.CABIN_X_M, RESCUE.DOOR_Z_M, { x: 0, z: 0 });
    for (const at of first) {
      assert.ok(at, 'everybody gets out');
      assert.ok(Math.hypot(at.x - door.x, at.z - door.z) < 0.15, 'they appear at the door: ' + Math.hypot(at.x - door.x, at.z - door.z).toFixed(2) + ' m off');
      assert.ok(at.y > 0.9 && at.y < 2.6, 'up in the cabin, not on the deck or in the water: ' + at.y);
      const local = pierLocal(pier, at.x, at.z, { x: 0, z: 0 });
      assert.ok(!onDeck(local, DECK.pier, -0.3), 'not on the pier yet');
    }
  }
});

test('they step down onto the float, across onto the deck beside it, walk the deck to the shed and stand still', () => {
  for (const [x, z, off] of [[RESCUE.PIER_BERTH_X_M, RESCUE.PIER_BERTH_Z_M, 0], [0.4, -15.3, Math.PI / 2], [3.3, 6, Math.PI]]) {
    const env = world(deepSea, berthedAt(x, z, off));
    const party = partyAboard(env);
    assert.equal(party.side, landingNow(party, pier).side, 'the float against the pier');
    const motion = watchMotion();
    const local = { x: 0, z: 0 };
    const steppedOn = party.members.map(() => null);
    let closest = Infinity;
    live(party, env, 120, () => isAshore(party), (member, before) => {
      motion.each(member, before);
      if (!member.visible) return;
      const gettingOut = party.members.filter(other => other.visible && other.frame !== party.dock);
      assert.ok(gettingOut.length <= 1, 'one at a time out of the door and across');
      pierLocal(pier, member.x, member.z, local);
      if (member.frame === party.craft) assert.ok(party.side * toLocal(party.craft, member.x, member.z, { x: 0, z: 0 }).x > 0.1, 'on the side by the pier');
      if (member.frame !== party.dock) return;
      if (!steppedOn[member.index]) steppedOn[member.index] = { x: local.x, z: local.z };
      assert.ok(onDeck(local, DECK.pier) || onDeck(local, DECK.platform), `on the deck: ${local.x.toFixed(2)}, ${local.z.toFixed(2)}`);
      assert.ok(!onDeck(local, DECK.shed, -0.15), 'not through the shed');
      assert.ok(Math.abs(member.baseY - RESCUE.PIER_DECK_M) < 1e-6, 'feet on the deck');
      for (const other of party.members) {
        if (other !== member && other.frame === party.dock) closest = Math.min(closest, Math.hypot(other.x - member.x, other.z - member.z));
      }
    });
    assert.equal(isAshore(party), true, 'everybody stands on the pier');
    assert.ok(closest > 0.75, 'they keep apart on the deck: ' + closest.toFixed(2) + ' m');
    // where they stepped onto the deck is beside the aircraft, a step from its float
    const plane = pierLocal(pier, env.plane.x, env.plane.z, { x: 0, z: 0 });
    for (const at of steppedOn) assert.ok(Math.hypot(at.x - plane.x, at.z - plane.z) < 5.5, 'beside the aircraft');
    // arrived: each at a place of their own in front of the shed, standing
    const stood = party.members.map(member => ({ x: member.x, z: member.z, strides: member.strides }));
    const doing = new Set();
    live(party, env, 12, null, member => doing.add(member.doing));
    party.members.forEach((member, i) => {
      const place = pierPoint(pier, standOnPier(i, 3).x, standOnPier(i, 3).z, { x: 0, z: 0 });
      assert.ok(Math.hypot(member.x - place.x, member.z - place.z) < 0.03, 'at their place');
      assert.equal(member.x, stood[i].x);
      assert.equal(member.z, stood[i].z);
      assert.equal(member.strides, stood[i].strides, 'no walking on the spot');
      assert.equal(member.speed, 0);
      assert.ok(Math.abs(member.pose.hipL - member.pose.hipR) < 0.12, 'the legs are at rest');
    });
    assert.deepEqual([...doing].sort(), [DOING.IDLE, DOING.WAVE].sort(), 'they stand and wave');
    assert.equal(wantsEngineStopped(party), false);
  }
});

test('they stay in the cabin until a float lies against the pier, and the engine is stopped only then', () => {
  const env = world(deepSea, berthedAt(-9, -6));
  const party = partyAboard(env);
  live(party, env, 6);
  assert.ok(party.members.every(member => !member.visible), 'six metres off: nobody gets out');
  assert.equal(wantsEngineStopped(party), false, 'the pilot can still taxi in');
  const landing = landingNow(party, pier);
  assert.equal(landing.ok, false);
  assert.ok(landing.gapM > 5 && landing.gapM < 7.5, 'the nearer float is ' + landing.gapM.toFixed(1) + ' m from the deck');
  Object.assign(env.plane, berthedAt(RESCUE.PIER_BERTH_X_M, RESCUE.PIER_BERTH_Z_M));
  live(party, env, 3);
  assert.equal(wantsEngineStopped(party), true, 'alongside');
  assert.ok(party.members.some(member => member.visible), 'out they come');
  live(party, env, 120, () => isAshore(party));
  assert.equal(isAshore(party), true);
});

test('an aircraft that slides along the pier while they get out does not carry anybody through the air', () => {
  const env = world(deepSea, berthedAt(RESCUE.PIER_BERTH_X_M, -8));
  const party = partyAboard(env);
  const along = pierPoint(pier, 0, 1, { x: 0, z: 0 });
  const way = { x: along.x - pier.x, z: along.z - pier.z };
  env.plane.speed = 0.25;
  const motion = watchMotion(0.25);
  live(party, env, 200, () => isAshore(party), (member, before) => {
    if (member.index === 0 && env.timeS < 30) {
      env.plane.x += way.x * 0.25 * DT;
      env.plane.z += way.z * 0.25 * DT;
    }
    motion.each(member, before);
  });
  assert.equal(isAshore(party), true);
});

test('end-on or at the platform, they get out by whichever float lies against the deck, and all get ashore', () => {
  // land() is called as the aircraft comes in (its floats not yet where they will rest), then it lies:
  const rests = [
    [0, RESCUE.PIER_BERTH_Z_M - 9, 0, 0, DECK.pier.z0 - 2.4, Math.PI / 2], // across the pier's end
    [0, RESCUE.PIER_BERTH_Z_M - 9, 0, 0.6, DECK.pier.z0 - 4.1, 0], // nose in to it
    [6, 13.4, 0, DECK.platform.x1 + 1.9, 13.4, 0], // along the platform's side, the right float against it
  ];
  for (const [x0, z0, off0, x, z, off] of rests) {
    const env = world(deepSea, berthedAt(x0, z0, off0));
    const party = partyAboard(env);
    Object.assign(env.plane, berthedAt(x, z, off));
    const motion = watchMotion();
    live(party, env, 150, () => isAshore(party), (member, before) => {
      motion.each(member, before);
      if (member.visible && member.frame === party.craft) {
        assert.ok(party.side * toLocal(party.craft, member.x, member.z, { x: 0, z: 0 }).x > 0.1, 'out by the float against the deck');
      }
    });
    assert.equal(isAshore(party), true, `all ashore from ${x}, ${z}`);
    assert.equal(party.side, landingNow(party, pier).side);
  }
});

test('if the aircraft drifts off with somebody on the float, they climb back in, the engine is released, and they get out again once it is back', () => {
  const env = world(deepSea, berthedAt(RESCUE.PIER_BERTH_X_M, RESCUE.PIER_BERTH_Z_M));
  const party = partyAboard(env);
  let onFloat = null;
  live(party, env, 20, () => party.members.some(m => m.visible && m.frame === party.craft && (onFloat = m)));
  assert.ok(onFloat, 'somebody is out on the float');
  assert.equal(wantsEngineStopped(party), true);
  // the aircraft drifts four metres off the pier, slowly, and stops there
  const off = pierPoint(pier, -1, 0, { x: 0, z: 0 });
  const way = { x: off.x - pier.x, z: off.z - pier.z };
  const motion = watchMotion(0.5);
  let backIn = false, drifted = 0;
  live(party, env, 40, () => backIn && !wantsEngineStopped(party), (member, before) => {
    if (member.index === 0) {
      const d = Math.min(4 - drifted, 0.5 * DT);
      drifted += d;
      env.plane.x += way.x * d;
      env.plane.z += way.z * d;
      env.plane.speed = d > 0 ? 0.5 : 0;
    }
    motion.each(member, before);
    if (member === onFloat && !member.visible) backIn = true;
  });
  assert.equal(backIn, true, 'back in the cabin, not left standing on the float');
  assert.ok(party.members.every(m => !m.visible || m.frame === party.dock), 'nobody out on the float');
  assert.equal(wantsEngineStopped(party), false, 'the pilot can taxi in again');
  const landing = landingNow(party, pier);
  assert.ok(!landing.ok && landing.gapM > 3, 'the gap is there for the objective to tell: ' + landing.gapM.toFixed(1) + ' m');
  // brought alongside again (nobody is out while it is moved): out they come, and all get ashore
  Object.assign(env.plane, berthedAt(RESCUE.PIER_BERTH_X_M, RESCUE.PIER_BERTH_Z_M + 3));
  live(party, env, 150, () => isAshore(party), watchMotion().each);
  assert.equal(isAshore(party), true);
});

/* ---------- walking ---------- */

test('walking, the planted foot stays where it was put, and the walk ends standing', () => {
  const member = createMember(0, seededRand(2));
  placeMember(member, 0, 0, 0);
  setJourney(member, [path({ frame: null, points: (m, env, corners) => corners.push(0, 9) }), hold({})]);
  const env = { heightAt: () => 0.4, waveAt: () => 0, timeS: 0 };
  const ankle = { fwd: 0, up: 0 };
  const feet = { L: null, R: null };
  let planted = 0;
  let topSpeed = 0;
  for (let t = 0; t < 12; t += DT) {
    const before = member.z;
    env.timeS += DT;
    stepMember(member, env, DT);
    topSpeed = Math.max(topSpeed, (member.z - before) / DT);
    for (const side of ['L', 'R']) {
      ankleOfLeg(member.pose['hip' + side], member.pose['knee' + side], ankle);
      const foot = { z: member.z + ankle.fwd, down: member.pose.pelvisY + ankle.up <= BODY.ankleM + 1e-4 };
      if (member.speed > 1.2 && foot.down && feet[side] && feet[side].down) {
        planted++;
        assert.ok(Math.abs(foot.z - feet[side].z) < 2e-3, 'a planted foot does not slide: ' + (foot.z - feet[side].z));
      }
      feet[side] = foot;
    }
  }
  assert.ok(planted > 200, 'feet were on the ground: ' + planted);
  assert.ok(topSpeed <= PACE.walkMs + 1e-6 && topSpeed > 1.2, 'at a walk: ' + topSpeed);
  assert.ok(Math.abs(member.z - 9) < 0.02, 'to the end of the line');
  assert.equal(member.doing, DOING.IDLE);
  assert.equal(member.speed, 0);
});
