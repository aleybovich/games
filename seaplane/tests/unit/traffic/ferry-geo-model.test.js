// A ferry's way built from geometry (ferry-geo-model.js): the turn radius, Dubins paths, a turn toward a point, the
// path walked into samples and route points, its pieces joined, each leg's height, and the profile the pilot flies.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advance, dubinsPaths, endOf, floorOverM, flyProfile, joinParts, legHeights, pathLengthM, pathPart, turnRadiusM,
  turnToward, walkPath,
} from '../../../js/features/traffic/ferry-geo-model.js';
import { createGroundGrid } from '../../../js/features/traffic/ferry-path-model.js';
import * as CFG from '../../../js/features/traffic/config.js';

const F = CFG.FERRY;
const R = turnRadiusM(F.TURN_SPEED_MS, F.TURN_BANK_DEG, CFG.UNITS.GRAVITY_MS2);
const sea = () => -30;
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const angleOff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** A small fixed random series (the test's own: the same poses each run). */
function series(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('the turn radius from speed and bank: v squared over g tan(bank)', () => {
  assert.ok(near(turnRadiusM(49, 45, 9.81), 49 * 49 / 9.81, 1e-9));
  assert.ok(R > 380 && R < 470, 'the cruise turn ' + R);
  // a ferry's pilot banks up to FERRY_BANK_MAX_DEG: the aircraft can turn inside the arcs planned
  assert.ok(R >= turnRadiusM(F.TURN_SPEED_MS, CFG.PILOT.FERRY_BANK_MAX_DEG, CFG.UNITS.GRAVITY_MS2));
});

test('along a segment: straight on, a right turn and a left turn of a quarter circle', () => {
  const pose = { x: 0, z: 0, headingDeg: 0 };
  const s = advance(pose, { t: 'S', m: 100 }, 100, R);
  assert.ok(near(s.x, 0, 1e-9) && near(s.z, -100, 1e-9), 'north is -z');
  const right = advance(pose, { t: 'R', m: Math.PI * R / 2 }, Math.PI * R / 2, R);
  assert.ok(near(right.x, R, 1e-6) && near(right.z, -R, 1e-6) && near(right.headingDeg, 90, 1e-9), JSON.stringify(right));
  const left = advance(pose, { t: 'L', m: Math.PI * R / 2 }, Math.PI * R / 2, R);
  assert.ok(near(left.x, -R, 1e-6) && near(left.z, -R, 1e-6) && near(left.headingDeg, 270, 1e-9), JSON.stringify(left));
  const round = endOf(pose, [{ t: 'R', m: 2 * Math.PI * R }], R);
  assert.ok(near(round.x, 0, 1e-6) && near(round.z, 0, 1e-6) && angleOff(round.headingDeg, 0) < 1e-6, 'a whole turn comes back');
});

test('Dubins paths: each word gets to the pose asked, the shortest first, never shorter than the straight line', () => {
  const rand = series(7);
  const words = new Set();
  for (let i = 0; i < 400; i++) {
    const a = { x: (rand() - 0.5) * 8000, z: (rand() - 0.5) * 8000, headingDeg: rand() * 360 };
    const b = { x: (rand() - 0.5) * 8000, z: (rand() - 0.5) * 8000, headingDeg: rand() * 360 };
    const paths = dubinsPaths(a, b, R);
    assert.ok(paths.length >= 1, 'a way between any two poses');
    for (let k = 0; k < paths.length; k++) {
      const end = endOf(a, paths[k].segs, R);
      assert.ok(Math.hypot(end.x - b.x, end.z - b.z) < 0.5 && angleOff(end.headingDeg, b.headingDeg) < 0.5);
      assert.ok(near(pathLengthM(paths[k].segs), paths[k].m, 1e-6));
      if (k > 0) assert.ok(paths[k].m >= paths[k - 1].m);
      words.add(paths[k].word);
    }
    assert.ok(paths[0].m >= Math.hypot(b.x - a.x, b.z - a.z) - 1e-6);
  }
  assert.deepEqual([...words].sort(), ['LRL', 'LSL', 'LSR', 'RLR', 'RSL', 'RSR']);
  const ahead = dubinsPaths({ x: 0, z: 0, headingDeg: 90 }, { x: 5000, z: 0, headingDeg: 90 }, R)[0];
  assert.ok(near(ahead.m, 5000, 1e-6), 'straight ahead: the straight line');
  assert.deepEqual(dubinsPaths({ x: 0, z: 0, headingDeg: 90 }, { x: 5000, z: 0, headingDeg: 90 }, R),
    dubinsPaths({ x: 0, z: 0, headingDeg: 90 }, { x: 5000, z: 0, headingDeg: 90 }, R), 'the same each time');
});

test('a turn toward a point: the shorter turn, then straight to it; straight on to a point ahead', () => {
  const pose = { x: 0, z: 0, headingDeg: 0 };
  const east = turnToward(pose, { x: 4000, z: 0 }, R);
  assert.equal(east[0].t, 'R');
  const end = endOf(pose, east, R);
  assert.ok(Math.hypot(end.x - 4000, end.z) < 0.5);
  assert.equal(turnToward(pose, { x: -4000, z: 0 }, R)[0].t, 'L');
  const close = turnToward(pose, { x: R * 0.5, z: 0 }, R);
  assert.equal(close[0].t, 'L', 'a point inside the right turn: round the other way');
  const ahead = turnToward(pose, { x: 0, z: -3000 }, R);
  assert.ok(ahead.length === 1 && ahead[0].t === 'S' && near(ahead[0].m, 3000, 1e-6), JSON.stringify(ahead));
});

test('a path walked: samples every step and at its end, route points on the arcs and legs, a whole straight in one', () => {
  const pose = { x: 0, z: 0, headingDeg: 0 };
  const segs = [{ t: 'R', m: Math.PI * R / 2 }, { t: 'S', m: 2000 }, { t: 'S', m: 1500, whole: true }];
  const walked = walkPath(pose, segs, R, 100, 30, 800);
  const total = pathLengthM(segs);
  assert.equal(walked.samples[0].s, 0);
  assert.ok(near(walked.samples[walked.samples.length - 1].s, total, 1e-6));
  for (let i = 1; i < walked.samples.length; i++) assert.ok(walked.samples[i].s - walked.samples[i - 1].s <= 100 + 1e-6);
  // 3 points on the quarter turn (every 30 degrees), 3 on the 2 km leg (at most 800 m), one for the whole straight
  assert.equal(walked.points.length, 3 + 3 + 1);
  const last = walked.points[walked.points.length - 1];
  const end = endOf(pose, segs, R);
  assert.ok(near(last.x, end.x, 1e-6) && near(last.z, end.z, 1e-6) && near(last.s, total, 1e-6));
});

test('pieces joined: one after the other, the points and the samples along the whole way, a start point first', () => {
  const grid = createGroundGrid(sea, F.GRID_M);
  const start = { x: 0, z: 0, headingDeg: 0 };
  const turn = pathPart(grid, start, [{ t: 'R', m: 2 * Math.PI * R }], CFG);
  const on = pathPart(grid, start, [{ t: 'S', m: 3000 }], CFG);
  const track = joinParts([turn, on], start);
  assert.deepEqual(track.partS, [0, turn.lengthM]);
  assert.ok(near(track.lengthM, turn.lengthM + 3000, 1e-6));
  assert.equal(track.n, turn.samples.length + on.samples.length - 1);
  assert.deepEqual(track.points[0], { x: 0, z: 0, s: 0 });
  assert.equal(track.points.length, 1 + turn.points.length + on.points.length);
  assert.equal(track.samples[0].leg, 0, 'the first sample: at the start point');
  for (let i = 1; i < track.n; i++) {
    const q = track.samples[i];
    assert.ok(q.s > track.samples[i - 1].s);
    assert.ok(track.points[q.leg].s >= q.s - 1e-6, 'each sample flies toward a point ahead of it');
    assert.ok(q.leg === 0 || track.points[q.leg - 1].s < q.s + 1e-6);
  }
});

/** A ridge across the way north: 500 m high from z -5000 to -4400. */
const ridge = (x, z) => (z < -4400 && z > -5000 ? 500 : -30);

function trackOf(heightAt, segs, start) {
  const grid = createGroundGrid(heightAt, F.GRID_M);
  return { grid, track: joinParts([pathPart(grid, start, segs, CFG)], start) };
}

test('the legs\' heights: the cruise floor over the sea, the ground and its clearance ahead, the last at the final\'s', () => {
  const start = { x: 0, z: 0, headingDeg: 0 };
  const open = trackOf(sea, [{ t: 'S', m: 8000 }], start);
  const flat = legHeights(open.track, -1, 236, CFG);
  assert.equal(flat.length, open.track.points.length);
  assert.ok(flat.slice(0, -1).every(h => h === F.CRUISE_MIN_M));
  assert.equal(flat[flat.length - 1], 236);
  const over = trackOf(ridge, [{ t: 'S', m: 8000 }], start);
  const high = legHeights(over.track, -1, 236, CFG);
  assert.ok(Math.max(...high) >= 500 + F.CLEARANCE_M, 'over the ridge with its clearance');
  for (let k = 1; k < high.length - 1; k++) {
    if (over.track.points[k].s < 4000) assert.ok(high[k] >= high[k - 1] - 1e-9, 'climbing toward it');
  }
  // the legs of the climb turns are flown at the first leg's height after them
  const turned = trackOf(ridge, [{ t: 'R', m: 2 * Math.PI * R }, { t: 'S', m: 8000 }], start);
  const turns = legHeights(turned.track, 2 * Math.PI * R, 236, CFG);
  const after = turned.track.points.findIndex(p => p.s > 2 * Math.PI * R + 1e-6);
  for (let k = 0; k < after; k++) assert.ok(turns[k] >= turns[after]);
});

test('the profile flown: clear over the sea; too low for a ridge while climbing, by how much; too high at the final', () => {
  const start = { x: 0, z: 0, headingDeg: 0 };
  const opts = { startHeightM: 88, climbing: true, joinHeightM: 236, highM: 30, lineUpFromS: 7700 };
  const open = trackOf(sea, [{ t: 'S', m: 8000 }], start);
  const flat = flyProfile(open.grid, open.track, legHeights(open.track, -1, 236, CFG), opts, CFG);
  assert.equal(flat.ok, true, JSON.stringify(flat));
  const over = trackOf(ridge, [{ t: 'S', m: 8000 }], start);
  const low = flyProfile(over.grid, over.track, legHeights(over.track, -1, 236, CFG), opts, CFG);
  assert.equal(low.why, 'low');
  assert.equal(low.climbing, true);
  assert.ok(low.needM > 0 && low.s < 5000, JSON.stringify(low));
  const high = flyProfile(open.grid, open.track, legHeights(open.track, -1, 236, CFG),
    Object.assign({}, opts, { startHeightM: 900, climbing: false }), CFG);
  assert.equal(high.why, 'high');
  assert.ok(high.overM > 0);
  // the same down a longer way: each metre comes down by DESCENT_MS over DESCENT_SPEED_MS
  const longer = trackOf(sea, [{ t: 'S', m: 8000 + high.overM * F.DESCENT_SPEED_MS / F.DESCENT_MS + 200 }], start);
  const down = flyProfile(longer.grid, longer.track, legHeights(longer.track, -1, 236, CFG),
    Object.assign({}, opts, { startHeightM: 900, climbing: false, lineUpFromS: longer.track.lengthM - 300 }), CFG);
  assert.equal(down.ok, true, JSON.stringify(down));
});

test('a line-up whose ground ahead keeps the pilot up: the floor over the final, whatever comes before', () => {
  // a hill 600 m beyond the line-up's end, under the pilot's look ahead
  const hill = (x, z) => (Math.abs(x) < 300 && z < -1100 && z > -1500 ? 300 : -30);
  const grid = createGroundGrid(hill, F.GRID_M);
  const lineUp = pathPart(grid, { x: 0, z: 0, headingDeg: 0 }, [{ t: 'S', m: 500, whole: true }], CFG);
  assert.ok(floorOverM(lineUp, 236 + 30, CFG) > 0);
  const clear = pathPart(createGroundGrid(sea, F.GRID_M), { x: 0, z: 0, headingDeg: 0 }, [{ t: 'S', m: 500, whole: true }], CFG);
  assert.ok(floorOverM(clear, 236 + 30, CFG) <= 0);
  const track = joinParts([pathPart(grid, { x: 0, z: 4000, headingDeg: 0 }, [{ t: 'S', m: 4000 }], CFG), lineUp], { x: 0, z: 4000 });
  const flown = flyProfile(grid, track, legHeights(track, -1, 236, CFG),
    { startHeightM: 236, climbing: false, joinHeightM: 236, highM: 30, lineUpFromS: 4000 }, CFG);
  assert.equal(flown.why, 'floor');
});

test('the line-up as the pilot flies it: the ground beyond the start of the final not looked at, the final\'s clearance', () => {
  const hill = (x, z) => (Math.abs(x) < 300 && z < -1100 && z > -1500 ? 300 : -30);
  const lineUp = pathPart(createGroundGrid(hill, F.GRID_M), { x: 0, z: 0, headingDeg: 0 }, [{ t: 'S', m: 500, whole: true }],
    CFG, R, 'lineUp');
  assert.ok(floorOverM(lineUp, CFG.PILOT.LINE_UP_CLEARANCE_M + 1, CFG) <= 0, 'the hill beyond its end');
  const under = (x, z) => (Math.abs(x) < 300 && z < -100 && z > -300 ? 100 : -30);
  const over = pathPart(createGroundGrid(under, F.GRID_M), { x: 0, z: 0, headingDeg: 0 }, [{ t: 'S', m: 500, whole: true }],
    CFG, R, 'lineUp');
  assert.ok(floorOverM(over, 100, CFG) > 0, 'ground on the line-up itself');
});

test('whole turns: climbed at CLIMB_TURN_GRADIENT, come down in at TURN_DOWN_PLAN_MS, each faster than straight', () => {
  const start = { x: 0, z: 0, headingDeg: 0 };
  const grid = createGroundGrid(sea, F.GRID_M);
  const turnM = 2 * Math.PI * R;
  const opts = { startHeightM: 900, climbing: false, joinHeightM: 150, highM: 0, lineUpFromS: turnM + 1 };
  const flown = turn => {
    const track = joinParts([pathPart(grid, start, [{ t: 'R', m: turnM }], CFG, R, turn, turn === 'down' ? 130 : null)], start);
    return flyProfile(grid, track, legHeights(track, -1, 150, CFG), opts, CFG);
  };
  const down = flown('down');
  const plain = flown(null);
  assert.equal(down.why, 'high');
  assert.equal(plain.why, 'high');
  const knots = CFG.PILOT.TURN_DOWN_KT * 0.514444;
  assert.ok(near(900 - 150 - down.overM, turnM * F.TURN_DOWN_PLAN_MS / knots, 40), 'down by ' + (750 - down.overM));
  assert.ok(down.overM < plain.overM - 100, down.overM + ' ' + plain.overM);
  // a ridge straight on after the turn: the climbing turn leaves it less to climb there
  const wall = (x, z) => (z < -600 && z > -900 ? 450 : -30);
  const wallGrid = createGroundGrid(wall, F.GRID_M);
  const up = turn => {
    const track = joinParts([
      pathPart(wallGrid, start, [{ t: 'R', m: turnM }], CFG, R, turn), pathPart(wallGrid, start, [{ t: 'S', m: 2000 }], CFG),
    ], start);
    return flyProfile(wallGrid, track, legHeights(track, turnM, 150, CFG),
      { startHeightM: 100, climbing: true, joinHeightM: 150, highM: 1000, lineUpFromS: Infinity }, CFG);
  };
  const climbed = up('climb');
  const plainly = up(null);
  assert.equal(climbed.why, 'low');
  assert.equal(plainly.why, 'low');
  assert.ok(near(plainly.needM - climbed.needM, turnM * (F.CLIMB_TURN_GRADIENT - F.CLIMB_GRADIENT), 30),
    climbed.needM + ' ' + plainly.needM);
});
