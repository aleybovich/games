// Search and rescue: the skiff's line and the skiff as a solid thing (js/features/missions/rescue/line-model.js,
// skiff-model.js, skiff-contact-model.js, craft-motion-model.js). An aircraft at rest weathervanes and drifts: the
// skiff rows for where it will be, gets a line onto a float's cleat, is hauled in against the float whatever the
// float does over the ground, lies alongside as part of the aircraft, and is cast off. A float that touches a loose
// skiff shoves it; one that runs into it at speed is left to the core (a crash).
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESCUE } from '../../js/features/missions/config.js';
import { createMotion, pointVelocity, trackMotion } from '../../js/features/missions/rescue/craft-motion-model.js';
import { createFrame, setFrame, toLocal, toWorld } from '../../js/features/missions/rescue/journey-model.js';
import {
  alongsideLocal, bowPoint, canMakeFast, cleatPoint, holdTether, lineGap, linePoints, lineReach, lineSag, shortLineM, throwLine,
} from '../../js/features/missions/rescue/line-model.js';
import { BOARDING, boardingStage, createParty, isAboard, placeInSkiff, startBoarding, stepParty } from '../../js/features/missions/rescue/people-model.js';
import { TOUCH, bumpSkiff, craftParts, nearestPoints, rockSkiff, skiffSolids } from '../../js/features/missions/rescue/skiff-contact-model.js';
import { SKIFF_MODE, castOff, createSkiff, leadGoal, makeFast, rowPace, stepSkiff } from '../../js/features/missions/rescue/skiff-model.js';
import { seededRand } from './helpers/fake-terrain.js';

const DT = 1 / 60;
const KT = 0.5144;

/** An aircraft that drifts at (vx, vz) m/s and turns at w radians/s: { craft, motion, step(dt) }. */
function drifting(x, z, yaw, vx = 0, vz = 0, w = 0) {
  const craft = setFrame(createFrame(), x, 0.5, z, yaw, 0);
  const motion = createMotion();
  trackMotion(motion, craft, 0);
  return {
    craft,
    motion,
    step(dt) {
      setFrame(craft, craft.x + vx * dt, 0.5, craft.z + vz * dt, craft.yaw + w * dt, 0);
      trackMotion(motion, craft, dt);
    },
  };
}

/** The skiff where the aircraft's own (localX, localZ) is, its bow turned `off` from the aircraft's tail. */
function skiffAt(craft, localX, localZ, off = Math.PI) {
  const at = toWorld(craft, localX, localZ, { x: 0, z: 0 });
  return createSkiff(at.x, at.z, craft.yaw + off);
}

test('the aircraft\'s motion is seen from where it was and is: drift, and the swing of a point off its middle', () => {
  const plane = drifting(10, -4, 0.3, 1.2, -0.5, 0.2);
  for (let i = 0; i < 30; i++) plane.step(DT);
  assert.ok(Math.abs(plane.motion.vx - 1.2) < 1e-9 && Math.abs(plane.motion.vz + 0.5) < 1e-9);
  assert.ok(Math.abs(plane.motion.w - 0.2) < 1e-9);
  // a point 3 m out on the right: where it is a step later, against its velocity
  const before = toWorld(plane.craft, 3, 1, { x: 0, z: 0 });
  const speed = pointVelocity(plane.craft, plane.motion, 3, 1, { x: 0, z: 0 });
  plane.step(DT);
  const after = toWorld(plane.craft, 3, 1, { x: 0, z: 0 });
  assert.ok(Math.abs((after.x - before.x) / DT - speed.x) < 0.01 && Math.abs((after.z - before.z) / DT - speed.z) < 0.01);
});

test('they pull harder after an aircraft that is drifting, and row for where it will be', () => {
  assert.equal(rowPace(0), RESCUE.ROW_MS);
  assert.ok(rowPace(0.6) > RESCUE.ROW_MS);
  assert.equal(rowPace(5), RESCUE.ROW_HARD_MS, 'no faster than two people can row a skiff');
  const still = drifting(0, 0, 0);
  const sailing = drifting(0, 0, 0, 0, 1.5);
  still.step(DT);
  sailing.step(DT);
  const skiff = createSkiff(30, 0, 0);
  const a = { x: 0, z: 0 }, b = { x: 0, z: 0 };
  leadGoal(skiff, still.craft, still.motion, 1, a);
  const pace = leadGoal(skiff, sailing.craft, sailing.motion, 1, b);
  assert.ok(b.z - a.z > 3, 'ahead of the drift: ' + (b.z - a.z).toFixed(1) + ' m');
  assert.ok(b.z - a.z <= 1.5 * RESCUE.ROW_LEAD_MAX_S + 0.1, 'but only so far ahead');
  assert.ok(pace > RESCUE.ROW_MS);
});

test('a line gets across from close by, abeam of the float, to a float that is not going by fast', () => {
  const plane = drifting(0, 0, 0);
  plane.step(DT);
  const side = 1;
  const near = skiffAt(plane.craft, 5, 4);
  assert.equal(canMakeFast(near, plane.craft, plane.motion, side), true);
  assert.ok(lineGap(near, plane.craft, side, false) < RESCUE.LINE_REACH_M);
  const far = skiffAt(plane.craft, 5, 14);
  assert.equal(canMakeFast(far, plane.craft, plane.motion, side), false, 'out of reach');
  const across = skiffAt(plane.craft, 0.5, 5);
  assert.equal(canMakeFast(across, plane.craft, plane.motion, side), false, 'astern of the fuselage, not abeam of the float');
  // an aircraft taxiing past
  const taxiing = drifting(0, 0, 0, 0, -5);
  taxiing.step(DT);
  assert.equal(canMakeFast(skiffAt(taxiing.craft, 5, 4), taxiing.craft, taxiing.motion, side), false, 'going by at 5 m/s');
  // a drift the skiff shares does not count: the speed is the one against the float
  const sailing = drifting(0, 0, 0, 0, 2.6);
  sailing.step(DT);
  const along = skiffAt(sailing.craft, 5, 4);
  along.vz = 2.2;
  assert.equal(canMakeFast(along, sailing.craft, sailing.motion, side), true);
});

test('the line goes to the cleat the bow will lie by, and is as long as the gap and a little slack', () => {
  const plane = drifting(3, 7, 1.1);
  const skiff = skiffAt(plane.craft, -5, 3);
  skiff.astern = false;
  const line = throwLine(skiff, plane.craft, -1);
  assert.equal(line.astern, false);
  assert.ok(Math.abs(line.lengthM - lineGap(skiff, plane.craft, -1, false) - RESCUE.LINE_SLACK_M) < 1e-9);
  const cleat = toLocal(plane.craft, ...Object.values(cleatPoint(plane.craft, -1, false, { x: 0, z: 0 })), { x: 0, z: 0 });
  assert.ok(Math.abs(cleat.x + RESCUE.LINE_CLEAT_X_M) < 1e-9 && Math.abs(cleat.z - RESCUE.LINE_CLEAT_FORE_Z_M) < 1e-9, 'the fore cleat of the left float');
  assert.ok(shortLineM(false) > 0.8 && shortLineM(false) < 2.5 && shortLineM(true) > 0.8 && shortLineM(true) < 2.5, 'a short painter alongside');
  assert.equal(lineReach(line), 0);
  line.sinceS = RESCUE.LINE_THROW_S / 2;
  assert.ok(lineReach(line) > 0.4 && lineReach(line) < 0.6);
});

/** Hauls a skiff made fast at (localX, localZ) to the aircraft until it lies alongside: seconds, and what was seen. */
function haul(plane, side, localX, localZ, off, maxS = 60) {
  const skiff = skiffAt(plane.craft, localX, localZ, off);
  skiff.astern = Math.abs(off) < Math.PI / 2;
  skiff.vx = plane.motion.vx;
  skiff.vz = plane.motion.vz;
  makeFast(skiff, plane.craft, side);
  const seen = { s: 0, overM: 0, jumpM: 0, longest: skiff.line.lengthM };
  const local = { x: 0, z: 0 }, was = { x: 0, z: 0 };
  toLocal(plane.craft, skiff.x, skiff.z, was);
  while (skiff.mode !== SKIFF_MODE.ALONGSIDE && seen.s < maxS) {
    const length = skiff.line.lengthM;
    plane.step(DT);
    stepSkiff(skiff, plane.craft, plane.motion, side, true, DT);
    seen.s += DT;
    assert.ok(skiff.line.lengthM <= length + 1e-9, 'the line is only ever taken in');
    seen.overM = Math.max(seen.overM, lineGap(skiff, plane.craft, side, skiff.line.astern) - skiff.line.lengthM);
    toLocal(plane.craft, skiff.x, skiff.z, local);
    seen.jumpM = Math.max(seen.jumpM, Math.hypot(local.x - was.x, local.z - was.z));
    was.x = local.x;
    was.z = local.z;
  }
  return { skiff, seen };
}

test('made fast, the skiff is hauled in to a float that drifts and weathervanes, in any wind the game has', () => {
  // the aircraft sails backward, engine stopped, at up to 3 m/s (22 kt gusting 29), swinging as it weathervanes
  for (const [vz, w] of [[0, 0], [0.5, 0.12], [1.5, -0.2], [3, 0.28], [3 + 4 * KT, -0.28]]) {
    for (const side of [1, -1]) {
      const plane = drifting(100, -40, 0.7, 0.2 * vz, vz, w);
      plane.step(DT);
      const { skiff, seen } = haul(plane, side, side * 6, 5, Math.PI - 0.5);
      assert.equal(skiff.mode, SKIFF_MODE.ALONGSIDE, `alongside with the aircraft drifting at ${vz} m/s`);
      assert.ok(seen.s < 25, 'in ' + seen.s.toFixed(1) + ' s');
      assert.ok(seen.overM < 1e-6, 'the bow never further from the cleat than the line is long: ' + seen.overM);
      // while the line is in the air the skiff is not yet held: the float may leave it at its own speed
      const floatMs = Math.hypot(0.2 * vz, vz) + Math.abs(w) * 8;
      assert.ok(seen.jumpM < (RESCUE.HAUL_MS + 1.2 + floatMs) * DT + 0.06, 'against the float it comes in steadily: ' + seen.jumpM);
      const lies = toLocal(plane.craft, skiff.x, skiff.z, { x: 0, z: 0 });
      const place = alongsideLocal(side, { x: 0, z: 0 });
      assert.ok(Math.hypot(lies.x - place.x, lies.z - place.z) < 1e-6, 'in its place alongside the float');
      assert.ok(Math.abs(skiff.line.lengthM - shortLineM(skiff.line.astern)) < 1e-9);
    }
  }
});

test('alongside, the skiff turns and drifts with the aircraft as if it were part of it', () => {
  const plane = drifting(0, 0, 0, 0.4, 2.5, 0.25);
  plane.step(DT);
  const { skiff } = haul(plane, 1, 5, 4, Math.PI);
  const place = alongsideLocal(1, { x: 0, z: 0 });
  for (let t = 0; t < 20; t += DT) {
    plane.step(DT);
    stepSkiff(skiff, plane.craft, plane.motion, 1, true, DT);
    const lies = toLocal(plane.craft, skiff.x, skiff.z, { x: 0, z: 0 });
    assert.ok(Math.hypot(lies.x - place.x, lies.z - place.z) < 1e-6);
    assert.ok(Math.abs(Math.sin(skiff.yaw - plane.craft.yaw)) < 1e-6, 'parallel to the float');
  }
  // it went with the aircraft: its speed over the ground is the float's
  const speed = pointVelocity(plane.craft, plane.motion, place.x, place.z, { x: 0, z: 0 });
  assert.ok(Math.hypot(skiff.vx - speed.x, skiff.vz - speed.z) < 0.05);
});

test('the line holds a bow that the aircraft pulls away from', () => {
  const plane = drifting(0, 0, 0);
  plane.step(DT);
  const skiff = skiffAt(plane.craft, 6, 5);
  makeFast(skiff, plane.craft, 1);
  const length = skiff.line.lengthM;
  setFrame(plane.craft, 0, 0.5, -4, 0, 0); // the aircraft is suddenly four metres further off
  const pulled = holdTether(skiff, plane.craft, 1);
  assert.ok(pulled > 3, 'pulled after it: ' + pulled);
  assert.ok(Math.abs(lineGap(skiff, plane.craft, 1, false) - length) < 1e-6, 'to the end of the line');
});

test('cast off, the skiff is shoved clear of the float and left to the wind', () => {
  const plane = drifting(0, 0, 0, 0, 1);
  plane.step(DT);
  const { skiff } = haul(plane, -1, -5, 4, Math.PI);
  castOff(skiff, plane.craft, -1);
  assert.equal(skiff.mode, SKIFF_MODE.LEFT);
  assert.equal(skiff.line, null);
  const wind = { x: -6, z: 0 }; // it blows the skiff away from the float it lay at
  let last = null;
  for (let t = 0; t < 30; t += DT) {
    plane.step(DT);
    last = { x: skiff.x, z: skiff.z };
    stepSkiff(skiff, plane.craft, plane.motion, -1, true, DT, RESCUE, wind);
  }
  const lies = toLocal(plane.craft, skiff.x, skiff.z, { x: 0, z: 0 });
  assert.ok(lies.x < -RESCUE.SKIFF_DOCK_X_M - 0.5, 'clear of the float, on its own side: ' + lies.x.toFixed(2));
  const speed = Math.hypot(skiff.x - last.x, skiff.z - last.z) / DT;
  assert.ok(Math.abs(speed - 6 * RESCUE.SKIFF_LEEWAY) < 0.02, 'it has lost its way: only the wind moves it, ' + speed.toFixed(2) + ' m/s');
  castOff(skiff, plane.craft, -1); // once is enough
  assert.equal(skiff.mode, SKIFF_MODE.LEFT);
});

test('the line is drawn from the bow to the cleat, hanging with its slack, never under the water', () => {
  const skiff = createSkiff(0, 0, 0);
  const bow = bowPoint(skiff, { x: 0, z: 0 });
  assert.ok(Math.abs(bow.z - RESCUE.SKIFF_BOW_M) < 1e-9 && bow.x === 0);
  const from = { x: 0, y: 0.7, z: 0 }, to = { x: 4, y: 0.5, z: 0 };
  const taut = linePoints(from, to, 0, 1, 0, 9, new Float32Array(27));
  assert.ok(Math.abs(taut[0]) < 1e-6 && Math.abs(taut[24] - 4) < 1e-6 && Math.abs(taut[25] - 0.5) < 1e-6, 'from end to end');
  assert.ok(Math.abs(taut[13] - 0.6) < 1e-6, 'taut: straight');
  assert.equal(lineSag({ lengthM: 4 }, 4), 0);
  const sag = lineSag({ lengthM: 4.4 }, 4);
  assert.ok(sag > 0.3 && sag < 1, 'slack hangs: ' + sag);
  const slack = linePoints(from, to, 2, 1, 0, 9, new Float32Array(27));
  for (let i = 0; i < 9; i++) assert.ok(slack[i * 3 + 1] >= 0, 'on the water, not under it');
  const thrown = linePoints(from, to, 0, 0.5, 0, 9, new Float32Array(27));
  assert.ok(Math.abs(thrown[24] - 2) < 1e-6, 'in the air: half way across');
  assert.ok(thrown[13] > 1, 'on an arc');
});

/* ---------- the skiff is solid ---------- */

test('the nearest points of two straight parts', () => {
  const out = { ax: 0, az: 0, bx: 0, bz: 0, t: 0 };
  assert.ok(Math.abs(nearestPoints(0, 0, 0, 10, 3, 5, 8, 5, out) - 3) < 1e-9, 'a T');
  assert.ok(Math.abs(out.az - 5) < 1e-9 && Math.abs(out.bx - 3) < 1e-9);
  assert.ok(Math.abs(nearestPoints(0, 0, 0, 10, 2, -4, 2, 20, out) - 2) < 1e-9, 'side by side');
  assert.ok(Math.abs(nearestPoints(0, 0, 0, 10, 3, 14, 3, 18, out) - 5) < 1e-9, 'end to end');
  assert.ok(nearestPoints(0, 0, 0, 10, -2, 5, 2, 5, out) < 1e-9, 'crossing');
});

test('the aircraft is two floats, the bars between them and its nose; the skiff\'s solid is inside its drawn hull', () => {
  const parts = craftParts();
  assert.equal(parts.length, 5);
  assert.ok(parts[0][0] === RESCUE.FLOAT_X_M && parts[1][0] === -RESCUE.FLOAT_X_M);
  const boxes = skiffSolids();
  for (const box of boxes) {
    assert.ok(box.x1 <= 0.85 && box.x0 >= -0.85 && box.z1 <= 2.4 && box.z0 >= -2.4, 'inside a 4.8 m by 1.7 m hull');
    assert.ok(box.y0 < 0 && box.y1 > 0.5 && box.y1 < 0.9, 'from under the water to the gunwale');
  }
});

/** The aircraft taxis at `ms` straight at a skiff lying across its way; -> what happened. */
function taxiInto(ms, mode = SKIFF_MODE.ADRIFT) {
  const plane = drifting(0, 30, 0, 0, -ms); // the nose is toward -z: it goes forward
  plane.step(DT);
  const skiff = createSkiff(RESCUE.FLOAT_X_M, 20, Math.PI / 2); // across the right float's way
  skiff.mode = mode;
  const seen = { touch: TOUCH.NONE, deepest: 0, rock: 0 };
  const reach = RESCUE.FLOAT_HALF_WIDTH_M + RESCUE.SKIFF_HULL_BEAM_M / 2;
  const out = { ax: 0, az: 0, bx: 0, bz: 0, t: 0 };
  for (let t = 0; t < 12 / ms + 3; t += DT) {
    plane.step(DT);
    stepSkiff(skiff, plane.craft, plane.motion, 1, false, DT);
    const touch = bumpSkiff(skiff, plane.craft, plane.motion, true);
    seen.touch = Math.max(seen.touch, touch);
    seen.rock = Math.max(seen.rock, Math.abs(skiff.rock));
    if (touch === TOUCH.STRIKE) break;
    // after the shove no float is inside the hull
    for (const part of craftParts().slice(0, 2)) {
      const a = toWorld(plane.craft, part[0], part[1], { x: 0, z: 0 }), b = toWorld(plane.craft, part[2], part[3], { x: 0, z: 0 });
      const half = (RESCUE.SKIFF_HULL_M - RESCUE.SKIFF_HULL_BEAM_M) / 2;
      const fx = Math.sin(skiff.yaw) * half, fz = Math.cos(skiff.yaw) * half;
      seen.deepest = Math.max(seen.deepest, reach - nearestPoints(a.x, a.z, b.x, b.z, skiff.x - fx, skiff.z - fz, skiff.x + fx, skiff.z + fz, out));
    }
  }
  return { skiff, plane, seen };
}

test('a float that touches the skiff at a taxi shoves it out of the way: it never passes through', () => {
  for (const ms of [0.5, 1.5, 2.8]) {
    const { skiff, plane, seen } = taxiInto(ms);
    assert.equal(seen.touch, TOUCH.BUMP, 'a bump at ' + ms + ' m/s');
    assert.ok(seen.deepest < 0.12, 'the float is never inside the hull: ' + seen.deepest.toFixed(3) + ' m');
    assert.ok(Math.hypot(skiff.x - RESCUE.FLOAT_X_M, skiff.z - 20) > 1, 'shoved away from where it lay');
    assert.ok(seen.rock > 0.01 && seen.rock <= RESCUE.SKIFF_ROCK_MAX_RAD + 1e-9, 'and set rocking: ' + seen.rock.toFixed(3));
    const lies = toLocal(plane.craft, skiff.x, skiff.z, { x: 0, z: 0 });
    assert.ok(Math.abs(lies.x) > 1.2 || lies.z < -5.5, 'beside the aircraft or well ahead of its propeller, not under it');
  }
});

test('adrift, a shoved skiff stays shoved: the drift goes on from there', () => {
  const { skiff } = taxiInto(1.5);
  assert.ok(Math.hypot(skiff.pushX, skiff.pushZ) > 1);
  assert.ok(Math.abs(skiff.x - (RESCUE.FLOAT_X_M + skiff.pushX)) < 1e-9 && Math.abs(skiff.z - (20 + skiff.pushZ)) < 1e-9);
});

test('a float that runs into the skiff at speed is not a shove: the skiff is left where it is (the core crashes the aircraft)', () => {
  const { skiff, seen } = taxiInto(12);
  assert.equal(seen.touch, TOUCH.STRIKE);
  assert.ok(Math.hypot(skiff.x - RESCUE.FLOAT_X_M, skiff.z - 20) < 1e-9, 'not moved');
  assert.ok(RESCUE.SKIFF_STRIKE_MS > 2.5 && RESCUE.SKIFF_STRIKE_MS < 4, 'a fast taxi, as at a dock');
});

test('made fast, the line has the skiff: no shove; and an aircraft flying over touches nothing', () => {
  const plane = drifting(0, 0, 0);
  plane.step(DT);
  const skiff = skiffAt(plane.craft, RESCUE.FLOAT_X_M, 0);
  assert.equal(bumpSkiff(skiff, plane.craft, plane.motion, false), TOUCH.NONE, 'in the air');
  assert.equal(bumpSkiff(skiff, plane.craft, plane.motion, true), TOUCH.BUMP, 'on the water');
  const held = skiffAt(plane.craft, RESCUE.FLOAT_X_M + 1.6, 0);
  held.astern = false;
  makeFast(held, plane.craft, 1);
  const was = { x: held.x, z: held.z };
  assert.equal(bumpSkiff(held, plane.craft, plane.motion, true), TOUCH.NONE);
  assert.ok(held.x === was.x && held.z === was.z);
});

test('the rocking dies away', () => {
  const skiff = createSkiff(0, 0, 0);
  skiff.rockV = 0.6;
  let most = 0;
  for (let t = 0; t < 2; t += DT) {
    rockSkiff(skiff, DT);
    most = Math.max(most, Math.abs(skiff.rock));
  }
  assert.ok(most > 0.05 && most < RESCUE.SKIFF_ROCK_MAX_RAD);
  for (let t = 0; t < 12; t += DT) rockSkiff(skiff, DT);
  assert.ok(Math.abs(skiff.rock) < 0.005, 'still again: ' + skiff.rock);
});

/* ---------- the whole boarding, with the aircraft drifting ---------- */

/** A party in a skiff and an aircraft that sails downwind at `driftMs`, swinging: steps until all aboard. */
function boardWhileDrifting(driftMs, swing, from) {
  const party = createParty({ count: 2, rand: seededRand(11) });
  placeInSkiff(party, 0, 0, 0.8);
  const plane = { x: from.x, y: 2.2, z: from.z, yaw: 0, pitch: 0.03, speed: driftMs, onWater: true };
  const env = { heightAt: () => -30, waveAt: () => 0, timeS: 0, plane, wind: { x: 0, z: driftMs * 4 } };
  stepParty(party, env, DT);
  startBoarding(party);
  const seen = { stages: new Set(), lineS: null, s: 0 };
  while (!isAboard(party) && seen.s < 400) {
    env.timeS += DT;
    seen.s += DT;
    plane.z += driftMs * DT; // the tail goes first: the nose is toward -z, into the wind
    plane.yaw = Math.sin(env.timeS * 0.5) * swing;
    stepParty(party, env, DT);
    seen.stages.add(boardingStage(party));
    if (seen.lineS === null && party.skiff.line) seen.lineS = seen.s;
  }
  return { party, seen };
}

test('boarding from the skiff completes with the aircraft weathervaning and drifting, in calm and in the strongest wind', () => {
  // downwind of the aircraft (it sails onto them), abeam of it, and upwind (it sails away: they pull after it)
  for (const from of [{ x: 4, z: -22 }, { x: 25, z: 3 }, { x: -3, z: 40 }]) {
    for (const [driftMs, swing] of [[0, 0], [0.45, 0.1], [1.2, 0.2], [2.6, 0.3]]) {
      const { party, seen } = boardWhileDrifting(driftMs, swing, from);
      const where = `drift ${driftMs} m/s, aircraft at ${from.x}, ${from.z}`;
      assert.equal(isAboard(party), true, where + ': all aboard');
      assert.ok(seen.s < 240, where + ': in ' + seen.s.toFixed(0) + ' s');
      assert.ok(seen.lineS !== null, where + ': by a line');
      for (const stage of [BOARDING.COMING, BOARDING.LINE, BOARDING.CLIMBING]) assert.ok(seen.stages.has(stage), where + ': ' + stage);
      assert.equal(party.skiff.mode, SKIFF_MODE.LEFT, 'the skiff is cast off');
    }
  }
});

test('an aircraft still taxiing is too fast for the skiff: the oars rest and no line goes across', () => {
  const party = createParty({ count: 2, rand: seededRand(5) });
  placeInSkiff(party, 0, 0, 0);
  const plane = { x: 10, y: 2.2, z: 14, yaw: 0, pitch: 0, speed: 0, onWater: true };
  const env = { heightAt: () => -30, waveAt: () => 0, timeS: 0, plane };
  stepParty(party, env, DT);
  startBoarding(party);
  for (let t = 0; t < 6 && party.skiff.mode !== SKIFF_MODE.ROWING; t += DT) stepParty(party, env, DT); // they sit down to the oars
  assert.equal(party.skiff.mode, SKIFF_MODE.ROWING);
  plane.speed = RESCUE.SKIFF_CHASE_MAX_MS + 1;
  for (let t = 0; t < 5; t += DT) {
    plane.z -= plane.speed * DT;
    stepParty(party, env, DT);
    assert.equal(party.skiff.line, null, 'no line onto a float going by at a taxi');
  }
  assert.equal(boardingStage(party), BOARDING.TOO_FAST);
  assert.equal(party.skiff.rowing, false);
});
