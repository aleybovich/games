// Passengers of the work game's jobs (js/features/missions/passengers/): where they wait on a dock and the way to the
// shore (route-model.js), how they look (looks-model.js), and their journeys (passengers-model.js): down from the
// shore fading in, standing about, aboard by the float that lies against the deck and the cabin door, out again at
// another dock and off up it, fading out. Nobody goes faster than a person walks, jumps, walks through somebody, gets
// wet or stands on a float beside a turning propeller.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESCUE } from '../../js/features/missions/config.js';
import { DOING } from '../../js/features/missions/rescue/journey-model.js';
import { PHASE, landingNow } from '../../js/features/missions/rescue/people-model.js';
import { apartM } from '../../js/features/missions/passengers/file-model.js';
import { cabinDeck, homeDeck } from '../../js/features/missions/rescue/deck-model.js';
import { pierLocal } from '../../js/features/missions/rescue/pier-model.js';
import { FADE_M, HOME_SHORE, clearWalk, fadeShare, hasShoreWay, shoreFrames, waitSpot, wayAshore, wayDown } from '../../js/features/missions/passengers/route-model.js';
import { passengerLooks } from '../../js/features/missions/passengers/looks-model.js';
import {
  allGone, arriveOnDeck, askAboard, createPassengers, isAboard, isAshore, putAshore, seatPassengers, stepPassengers,
  wantsEngineStopped, wantsMooring,
} from '../../js/features/missions/passengers/passengers-model.js';
import { loadClassicScripts } from './helpers/load-classic.js';
import { seededRand } from './helpers/fake-terrain.js';

loadClassicScripts('js/core/dock-model.js');

const DT = 1 / 60;
const TOP_SPEED_MS = 1.5;
const TOP_STEP_MS = 1.9;
const TOP_RISE_MS = 1.9;
/** Two people are never closer than this (m, between their middles): shoulders apart. */
const APART_M = 0.5;

const CABIN = cabinDeck({ dockX: -400, dockZ: 250, waterAngle: 0.6, deckY: 1.1, dockLengthM: 15 });
const HOME = homeDeck({ x: 60, z: -90, heading: 0.8 });

function world(plane) {
  return { waveAt: () => 0, timeS: 0, plane };
}

function planeAt(x, z, yaw) {
  return { x, y: 2.2, z, yaw, pitch: 0.03, speed: 0, onWater: true };
}

/** A point of the dock's own axes in the world (the reverse of pierLocal). */
function deckPoint(deck, x, z) {
  const cos = Math.cos(deck.facing);
  const sin = Math.sin(deck.facing);
  return { x: deck.x + x * cos + z * sin, z: deck.z - x * sin + z * cos };
}

/** The aircraft at a place of a deck's own axes, its nose turned `off` radians from pointing along the deck's +z. */
function lyingAt(deck, localX, localZ, off = 0) {
  const at = deckPoint(deck, localX, localZ);
  return planeAt(at.x, at.z, deck.facing + Math.PI + off);
}

/** Where each dock has the aircraft lying with a float against it (the left float at the home pontoon, as at the start). */
const ALONGSIDE = [
  { name: 'a cabin dock', deck: CABIN, lie: [0, -3.45, Math.PI / 2] },
  { name: 'the home pontoon', deck: HOME, lie: [0, 0, Math.PI] },
];

/** Steps the passengers for `seconds`, or until done(); each(member, before) sees every person after every step. */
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
    stepPassengers(party, env, DT);
    if (each) party.members.forEach((member, i) => each(member, before[i]));
  }
  return env.timeS;
}

/** Fails when somebody goes faster than a person can, moves without crossing the ground between or walks into somebody. */
function watchMotion(party) {
  return (member, before) => {
    if (!member.visible || !before.visible) return;
    const speed = Math.hypot(member.x - before.x, member.z - before.z) / DT;
    const rise = Math.abs(member.baseY + member.pose.pelvisY * member.scale - before.hips) / DT;
    const top = member.doing === DOING.MOVE ? TOP_STEP_MS : TOP_SPEED_MS;
    assert.ok(speed <= top, `${member.doing}: ${speed.toFixed(2)} m/s over the ground`);
    assert.ok(rise <= TOP_RISE_MS, `${member.doing}: the hips move ${rise.toFixed(2)} m/s up or down`);
    assert.ok(member.baseY > 0.3, `${member.doing}: feet above the water (${member.baseY.toFixed(2)} m)`);
    for (const other of party.members) {
      if (other === member || !other.visible || other.opacity < 0.5 || member.opacity < 0.5) continue;
      if (member.doing === DOING.MOVE || other.doing === DOING.MOVE) continue;
      const apart = Math.hypot(other.x - member.x, other.z - member.z);
      assert.ok(apart > APART_M, `${member.index} and ${other.index} ${apart.toFixed(2)} m apart (${member.doing}, ${other.doing})`);
    }
  };
}

function onRect(point, rect, inM = 0) {
  return point.x >= rect.x0 + inM && point.x <= rect.x1 - inM && point.z >= rect.z0 + inM && point.z <= rect.z1 - inM;
}

function clearOf(point, clutter) {
  return clutter.every(([x, z, radius]) => Math.hypot(point.x - x, point.z - z) >= radius + 0.25);
}

function passengersOn(deck, count, env) {
  const party = createPassengers({ count, rand: seededRand(11), scale: RESCUE.PEOPLE_SCALE });
  arriveOnDeck(party, deck, env.waveAt);
  return party;
}

/* ---------- the dock ---------- */

test('the way to the shore of the home dock is the core\'s: the gangway from the pontoon\'s outer edge up to the pier', () => {
  const core = globalThis.defaultDockConfig().home;
  assert.equal(HOME_SHORE.lineZ, core.gangway.lineZM);
  assert.equal(HOME_SHORE.footX, core.innerXM - core.widthM);
  assert.equal(HOME_SHORE.rampM, core.gangway.lengthM);
  assert.equal(HOME_SHORE.pierY, core.pier.deckM);
  const [ramp, pier] = shoreFrames(HOME);
  assert.equal(ramp.id, 'ramp');
  assert.equal(pier.x, ramp.x - ramp.runM, 'the pier begins where the ramp ends');
  assert.ok(Math.abs(HOME_SHORE.laneX - (core.innerXM - core.widthM / 2)) < 0.3, 'the lane is down the middle of the pontoon');
  assert.deepEqual(shoreFrames(CABIN), [], 'a cabin dock is one deck');
  assert.equal(hasShoreWay(CABIN) && hasShoreWay(HOME), true);
});

test('eight passengers wait on a dock each in a place of their own, on the deck, clear of what stands on it', () => {
  for (const deck of [CABIN, HOME]) {
    const spots = [0, 1, 2, 3, 4, 5, 6, 7].map(i => waitSpot(deck, i));
    for (const spot of spots) {
      assert.ok(onRect(spot, deck.rects[0], 0.35), `${deck.shape}: on the deck: ${spot.x}, ${spot.z}`);
      assert.ok(clearOf(spot, deck.clutter), `${deck.shape}: clear of the crates, the drum, the lamp`);
    }
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z) > 0.8, `${deck.shape}: room for ${i} and ${j}`);
    }
  }
  // on the cabin dock's head they wait on its shoreward side, leaving the berth face to the aircraft
  for (let i = 0; i < 8; i++) assert.ok(waitSpot(CABIN, i).z > 0.2);
});

test('the way to the shore: up a cabin dock\'s walk, or across the pontoon, up the gangway and along the pier', () => {
  const cabin = wayAshore(CABIN, { x: 2.5, z: -1.1 });
  assert.equal(cabin.length, 1);
  const corners = cabin[0].corners;
  assert.equal(corners[corners.length - 2], 0, 'up the middle of the walk');
  assert.ok(corners[corners.length - 1] > 5 && corners[corners.length - 1] <= CABIN.rects[1].z1, 'up the walk, on it: ' + corners[corners.length - 1]);
  assert.equal(cabin[0].fade, true);
  const short = cabinDeck({ dockX: 0, dockZ: 0, waterAngle: 0, deckY: 1.1, dockLengthM: 3 });
  const end = wayAshore(short, { x: 0, z: -1.1 })[0].corners.slice(-1)[0];
  assert.ok(end <= short.rects[1].z1 - 1.5, 'on a short walk, short of its shore end: ' + end);
  const home = wayAshore(HOME, { x: -2.65, z: 0.9 });
  assert.deepEqual(home.map(leg => leg.frame), ['dock', 'ramp', 'pier']);
  assert.deepEqual(home.map(leg => leg.fade), [false, false, true]);
  const down = wayDown(HOME, waitSpot(HOME, 0));
  assert.equal(down.start.frame, 'pier');
  assert.deepEqual(down.legs.map(leg => leg.frame), ['pier', 'ramp', 'dock']);
  assert.equal(fadeShare(false, FADE_M * 2, 0), 1);
  assert.equal(fadeShare(false, 0, 9), 0);
  assert.ok(Math.abs(fadeShare(true, 0, FADE_M / 2) - 0.5) < 1e-9);
});

test('a walk on a deck goes round what stands in its way', () => {
  const clutter = [[1, 0, 0.5]];
  const corners = clearWalk({ x: 0, z: 0 }, { x: 2, z: 0.1 }, clutter, []);
  assert.equal(corners.length, 4, 'one corner round it');
  const [cx, cz] = corners;
  assert.ok(Math.hypot(cx - 1, cz) >= 0.9, 'past its edge');
  assert.deepEqual(clearWalk({ x: 0, z: 2 }, { x: 2, z: 2 }, clutter, []), [2, 2], 'nothing in the way: straight');
});

test('passengers look like people going somewhere: no life jacket, some with a day pack, no two alike', () => {
  const looks = passengerLooks(8, seededRand(3));
  assert.equal(looks.length, 8);
  assert.ok(looks.every(look => look.jacket === false));
  assert.ok(looks.some(look => look.bag === 'backpack') && looks.some(look => look.bag === null));
  assert.equal(new Set(looks.slice(0, 6).map(look => look.shirt)).size, 6, 'shirts differ');
  assert.deepEqual(passengerLooks(3, seededRand(9)), passengerLooks(3, seededRand(9)), 'the same seed, the same people');
});

/* ---------- coming down to the dock ---------- */

test('they come down from the shore one after the other, fading in, and stand in their places on the dock', () => {
  for (const { name, deck } of ALONGSIDE) {
    const far = deckPoint(deck, 0, -400);
    const env = world(planeAt(far.x, far.z, 0));
    const party = passengersOn(deck, 5, env);
    assert.ok(party.members.every(member => !member.visible), `${name}: nobody there yet`);
    let seen = 0;
    let fadingIn = false;
    live(party, env, 60, () => party.members.every(member => member.ready), (member, before) => {
      watchMotion(party)(member, before);
      if (member.visible) seen = Math.max(seen, party.members.filter(other => other.visible).length);
      if (member.visible && member.opacity > 0 && member.opacity < 1) fadingIn = true;
    });
    assert.ok(party.members.every(member => member.ready), `${name}: all down in ${env.timeS.toFixed(1)} s`);
    assert.ok(fadingIn, `${name}: they fade in`);
    party.members.forEach((member, index) => {
      const at = pierLocal(deck, member.x, member.z, { x: 0, z: 0 });
      const spot = waitSpot(deck, index);
      assert.ok(Math.hypot(at.x - spot.x, at.z - spot.z) < 0.05, `${name}: in their place`);
      assert.ok(Math.abs(member.baseY - deck.deckY) < 1e-9, `${name}: feet on the deck`);
      assert.equal(member.opacity, 1);
      assert.equal(member.doing, DOING.IDLE, 'standing about: nobody waves or hails');
    });
    assert.equal(wantsEngineStopped(party), false);
  }
});

test('on the home dock they come along the pier and down the gangway: the feet follow its slope', () => {
  const env = world(lyingAt(HOME, 0, 0, Math.PI));
  const party = passengersOn(HOME, 1, env);
  const member = party.members[0];
  let onRamp = false;
  live(party, env, 40, () => member.ready, () => {
    if (member.frame !== party.ramp || !member.visible) return;
    onRamp = true;
    const share = (member.localZ) / HOME_SHORE.rampM;
    const expected = HOME.deckY + (HOME_SHORE.pierY - HOME.deckY) * share;
    assert.ok(Math.abs(member.baseY - expected) < 1e-6, 'on the ramp');
    assert.ok(Math.abs(member.localX) < 0.05, 'down its middle, between the rails');
  });
  assert.ok(onRamp, 'down the gangway');
  assert.equal(member.ready, true);
});

/* ---------- coming aboard ---------- */

function waitDown(party, env) {
  live(party, env, 60, () => party.members.every(member => member.ready));
}

/** On a float people walk in single file at least this far apart (their feet, m: file-model.js apartM). */
const FILE_GAP_M = 0.7;

/** Fails when two people on the float are closer than FILE_GAP_M; returns how many are on it. */
function watchFile(party, name) {
  const onFloat = party.members.filter(m => m.visible && !m.aboard && m.frame === party.craft);
  for (let i = 0; i < onFloat.length; i++) {
    for (let j = i + 1; j < onFloat.length; j++) {
      const gap = apartM(onFloat[i], onFloat[j]);
      assert.ok(gap >= FILE_GAP_M, `${name}: ${onFloat[i].index} and ${onFloat[j].index} ${gap.toFixed(2)} m apart on the float`);
    }
  }
  return onFloat.length;
}

/** The orders of the passengers in the order they got in (`into`, an array), as they go through the door. */
function watchAboard(party, into) {
  for (const member of party.members) if (member.aboard && !into.includes(member.order)) into.push(member.order);
}

const inTurn = orders => orders.every((order, i) => i === 0 || order > orders[i - 1]);

test('aboard by the float against the dock and the door: in single file, one after the other, at a walk, the engine stopped', () => {
  for (const { name, deck, lie } of ALONGSIDE) {
    const env = world(lyingAt(deck, lie[0], lie[1], lie[2]));
    const party = passengersOn(deck, 4, env);
    waitDown(party, env);
    assert.equal(landingNow(party, deck).ok, true, `${name}: a float within a step (gap ${landingNow(party, deck).gapM.toFixed(2)} m)`);
    askAboard(party);
    const startS = env.timeS;
    const did = new Set();
    const aboard = [];
    live(party, env, 120, () => isAboard(party), (member, before) => {
      watchMotion(party)(member, before);
      did.add(member.doing);
      watchAboard(party, aboard);
      if (watchFile(party, name)) {
        assert.equal(wantsEngineStopped(party), true, `${name}: nobody on a float beside a turning propeller`);
        assert.equal(wantsMooring(party), true, `${name}: the aircraft held to the dock while they are on the float`);
      }
    });
    assert.equal(isAboard(party), true, `${name}: all in`);
    for (const doing of [DOING.MOVE, DOING.WALK, DOING.GONE]) assert.ok(did.has(doing), `${name}: they ${doing}`);
    assert.ok(inTurn(aboard), `${name}: in their turn, nobody passing anybody (${aboard.join(', ')})`);
    // one after the other, each climbing in as soon as the one before is through the door (all were waiting at the edge)
    const tookS = env.timeS - startS;
    assert.ok(tookS > 8 && tookS < 18, `${name}: four take ${tookS.toFixed(1)} s`);
    assert.equal(wantsEngineStopped(party), false, 'all in: the engine may run');
    assert.equal(wantsMooring(party), false, 'all in: the line is let go');
  }
});

test('with the deck against the end of a float they walk it in single file to the door, a step apart, and back out the same way', () => {
  // the aircraft lies turned off the dock: only the float's nose is against it, three metres and more from the door
  const lie = [0, -3.9, Math.PI / 2 - 0.3];
  const env = world(lyingAt(CABIN, ...lie));
  const party = passengersOn(CABIN, 4, env);
  waitDown(party, env);
  askAboard(party);
  let most = 0;
  const aboard = [];
  live(party, env, 120, () => isAboard(party), (member, before) => {
    watchMotion(party)(member, before);
    watchAboard(party, aboard);
    most = Math.max(most, watchFile(party, 'in'));
  });
  assert.equal(isAboard(party), true);
  assert.ok(most >= 2, `several on the float at once (${most})`);
  assert.ok(inTurn(aboard), `in their turn (${aboard.join(', ')})`);

  const off = createPassengers({ count: 4, rand: seededRand(5), scale: RESCUE.PEOPLE_SCALE });
  const outEnv = world(lyingAt(CABIN, ...lie));
  seatPassengers(off);
  stepPassengers(off, outEnv, 0);
  putAshore(off, CABIN, outEnv.waveAt);
  const ashore = [];
  most = 0;
  live(off, outEnv, 120, () => off.members.every(m => m.arrived), (member, before) => {
    watchMotion(off)(member, before);
    most = Math.max(most, watchFile(off, 'out'));
    for (const m of off.members) if (m.visible && m.frame === off.dock && !ashore.includes(m.order)) ashore.push(m.order);
  });
  assert.ok(off.members.every(m => m.arrived), 'all out');
  assert.ok(most >= 2, `several on the float at once (${most})`);
  assert.deepEqual(ashore, [0, 1, 2, 3], 'up onto the dock in their order');
});

test('asked aboard while they still come down, an aircraft lying against the dock has its engine stopped at once', () => {
  for (const { name, deck, lie } of ALONGSIDE) {
    const env = world(lyingAt(deck, lie[0], lie[1], lie[2]));
    const party = passengersOn(deck, 3, env);
    askAboard(party);
    live(party, env, 0.5);
    assert.equal(party.phase, PHASE.WAIT, `${name}: still coming down`);
    assert.equal(wantsEngineStopped(party), true, `${name}: it stays where they can reach it`);
    let running = false;
    live(party, env, 120, () => isAboard(party), () => {
      if (!isAboard(party) && !wantsEngineStopped(party)) running = true;
    });
    assert.equal(isAboard(party), true);
    assert.equal(running, false, `${name}: not started again in between`);
    assert.equal(wantsEngineStopped(party), false, 'all in: the engine may run');
  }
});

test('eight passengers board in a queue, nearest first, within a minute and a half', () => {
  const env = world(lyingAt(HOME, 0, 0, Math.PI));
  const party = passengersOn(HOME, 8, env);
  waitDown(party, env);
  askAboard(party);
  const order = [];
  live(party, env, 200, () => isAboard(party), (member, before) => {
    watchMotion(party)(member, before);
    if (member.aboard && !order.includes(member.index)) order.push(member.index);
  });
  assert.equal(isAboard(party), true);
  const landing = landingNow(party, HOME);
  const away = index => Math.hypot(waitSpot(HOME, index).x - landing.x, waitSpot(HOME, index).z - landing.z);
  for (let i = 1; i < order.length; i++) assert.ok(away(order[i]) >= away(order[i - 1]) - 1e-9, 'nearest first: ' + order.join(', '));
});

test('with no float against the dock they stand and wait, and the engine runs; brought alongside, they come', () => {
  const env = world(lyingAt(CABIN, 0, -9, Math.PI / 2));
  const party = passengersOn(CABIN, 2, env);
  waitDown(party, env);
  askAboard(party);
  live(party, env, 15);
  assert.equal(landingNow(party, CABIN).ok, false);
  assert.equal(wantsEngineStopped(party), false, 'the pilot has to bring a float against it');
  for (const member of party.members) assert.ok(Math.abs(member.baseY - CABIN.deckY) < 1e-9, 'still on the deck');
  env.plane = lyingAt(CABIN, 0, -3.45, Math.PI / 2);
  live(party, env, 60, () => isAboard(party), watchMotion(party));
  assert.equal(isAboard(party), true);
});

test('an aircraft that drifts off before they step down is waited for on the dock', () => {
  const env = world(lyingAt(CABIN, 0, -3.45, Math.PI / 2));
  const party = passengersOn(CABIN, 3, env);
  waitDown(party, env);
  askAboard(party);
  live(party, env, 0.5);
  env.plane = lyingAt(CABIN, 0, -3.45 - RESCUE.BOARD_GIVE_UP_M - 5, Math.PI / 2);
  live(party, env, 3);
  assert.equal(party.phase, PHASE.WAIT, 'they wait again');
  assert.ok(party.members.every(member => !member.aboard && member.frame === party.dock), 'on the dock');
  env.plane = lyingAt(CABIN, 0, -3.45, Math.PI / 2);
  askAboard(party);
  live(party, env, 60, () => isAboard(party), watchMotion(party));
  assert.equal(isAboard(party), true, 'back alongside, they come aboard');
});

/* ---------- getting out ---------- */

test('put down at a dock they climb out onto the float, step up onto the deck and walk off up it, fading out', () => {
  for (const { name, deck, lie } of ALONGSIDE) {
    const env = world(lyingAt(deck, lie[0], lie[1], lie[2]));
    const party = createPassengers({ count: 3, rand: seededRand(5), scale: RESCUE.PEOPLE_SCALE });
    seatPassengers(party);
    stepPassengers(party, env, 0);
    putAshore(party, deck, env.waveAt);
    let stopped = false;
    let lastOnDeck = null;
    const did = new Set();
    live(party, env, 90, () => allGone(party), (member, before) => {
      watchMotion(party)(member, before);
      did.add(member.doing);
      if (member.visible && member.frame === party.craft) stopped = stopped || wantsEngineStopped(party);
      if (member.visible && member.opacity < 1) {
        // they fade only far up the dock: never beside the aircraft
        assert.ok(Math.hypot(member.x - env.plane.x, member.z - env.plane.z) > 6, `${name}: fading ${Math.hypot(member.x - env.plane.x, member.z - env.plane.z).toFixed(1)} m from the aircraft`);
      }
      if (member.visible && member.frame === party.dock) lastOnDeck = pierLocal(deck, member.x, member.z, { x: 0, z: 0 });
    });
    assert.equal(allGone(party), true, `${name}: all gone in ${env.timeS.toFixed(0)} s`);
    assert.ok(stopped, `${name}: the engine was stopped while they were on the float`);
    assert.equal(isAshore(party), true);
    assert.equal(wantsEngineStopped(party), false, 'all off: the engine may run');
    for (const doing of [DOING.MOVE, DOING.WALK, DOING.GONE]) assert.ok(did.has(doing), `${name}: they ${doing}`);
    assert.ok(lastOnDeck && deck.rects.some(rect => onRect(lastOnDeck, rect, -0.01)), `${name}: on the deck all the way`);
  }
});

test('four get out one after the other: the next climbs out as soon as the one before is out of the door\'s way', () => {
  for (const { name, deck, lie } of ALONGSIDE) {
    const env = world(lyingAt(deck, lie[0], lie[1], lie[2]));
    const party = createPassengers({ count: 4, rand: seededRand(5), scale: RESCUE.PEOPLE_SCALE });
    seatPassengers(party);
    stepPassengers(party, env, 0);
    putAshore(party, deck, env.waveAt);
    const ashore = [];
    live(party, env, 60, () => party.members.every(m => m.arrived), (member, before) => {
      watchMotion(party)(member, before);
      watchFile(party, name);
      for (const m of party.members) if (m.visible && m.frame === party.dock && !ashore.includes(m.order)) ashore.push(m.order);
      if (party.members.some(m => m.visible && m.frame === party.craft)) {
        assert.equal(wantsMooring(party), true, `${name}: held to the dock while they are on the float`);
      }
    });
    assert.ok(party.members.every(m => m.arrived), `${name}: all on the dock`);
    assert.deepEqual(ashore, [0, 1, 2, 3], `${name}: in their order`);
    assert.ok(env.timeS < 15, `${name}: the last on the dock after ${env.timeS.toFixed(1)} s`);
  }
});

test('the aircraft drifts off with one of them out on the float: he goes back in, and back alongside he comes out first again', () => {
  const lie = [0, -3.45, Math.PI / 2];
  const env = world(lyingAt(CABIN, ...lie));
  const party = createPassengers({ count: 2, rand: seededRand(5), scale: RESCUE.PEOPLE_SCALE });
  seatPassengers(party);
  stepPassengers(party, env, 0);
  putAshore(party, CABIN, env.waveAt);
  const outOnFloat = () => party.members.find(m => m.visible && m.frame === party.craft && m.outOfDoor && !m.climbing);
  live(party, env, 30, () => Boolean(outOnFloat()));
  const first = outOnFloat();
  assert.ok(first, 'one is out on the float');
  assert.equal(first.order, 0, 'the first to come out');
  // the line let go and the aircraft blown off the dock (shared/mooring.js holds it there unless the pilot leaves)
  env.plane = lyingAt(CABIN, 0, -3.45 - RESCUE.BOARD_GIVE_UP_M - 2, Math.PI / 2);
  live(party, env, 30, () => party.members.every(m => !m.visible));
  assert.ok(party.members.every(m => !m.visible), 'both in the cabin again');
  live(party, env, 0.5);
  assert.equal(wantsMooring(party), false, 'off the dock: no line');
  env.plane = lyingAt(CABIN, ...lie);
  const ashore = [];
  live(party, env, 60, () => party.members.every(m => m.arrived), () => {
    for (const m of party.members) if (m.visible && m.frame === party.dock && !ashore.includes(m.index)) ashore.push(m.index);
    const out = party.members.filter(m => m.visible);
    if (out.length === 1) assert.equal(out[0], first, 'the same one comes out first again');
  });
  assert.deepEqual(ashore, [first.index, 1 - first.index], 'he is the first on the dock');
});

test('with no float against the dock they stay in the cabin', () => {
  const env = world(lyingAt(CABIN, 0, -9, Math.PI / 2));
  const party = createPassengers({ count: 2, rand: seededRand(5) });
  seatPassengers(party);
  stepPassengers(party, env, 0);
  putAshore(party, CABIN, env.waveAt);
  live(party, env, 20);
  assert.ok(party.members.every(member => !member.visible), 'nobody out');
  assert.equal(wantsEngineStopped(party), false);
  assert.equal(allGone(party), false);
});
