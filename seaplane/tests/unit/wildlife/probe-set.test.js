// The aircraft's probe points for the airframe flown (probe-set-model.js): the Beaver keeps its own list to the bit,
// another type's points come from its airframe (js/api/airframes.js), and the collision test uses them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from '../helpers/load-classic.js';
import { aircraftHitsVessel, createProbes, placeProbes, useProbeSet } from '../../../js/features/wildlife/collision-model.js';
import { FLOAT_PROBE_STEP_M, floatMiddleY, probeSetFor, probeSetFrom } from '../../../js/features/wildlife/probe-set-model.js';
import { findCollision, createLivingWorld, spawnManual } from '../../../js/features/wildlife/world-model.js';
import { manualSpec } from '../../../js/features/wildlife/manual-model.js';
import { AIRCRAFT, BOAT_SHAPE } from '../../../js/features/wildlife/config.js';

const api = loadClassicScripts('js/api/airframes.js');
const { beaver, seaeagle } = api.AIRFRAMES;
const ON_WATER_Y = AIRCRAFT.floatDepthM;

/** The Beaver's probe points as the game has always had them. */
const BEAVER_PROBES = [
  [-1.35, -1.9, -2.75], [1.35, -1.9, -2.75],
  [-1.35, -2.45, 0.2], [1.35, -2.45, 0.2],
  [-1.35, -2.0, 4.8], [1.35, -2.0, 4.8],
  [0, -0.4, -2.6], [0, 0.6, 0.5], [0, 0.3, 6.8], [0, 2.0, 6.35],
  [-1.2, 1.0, 0.35], [1.2, 1.0, 0.35], [-2.4, 1.0, 0.35], [2.4, 1.0, 0.35],
  [-3.6, 1.0, 0.35], [3.6, 1.0, 0.35], [-4.8, 1.0, 0.35], [4.8, 1.0, 0.35],
  [-6.0, 1.0, 0.35], [6.0, 1.0, 0.35], [-7.25, 1.0, 0.35], [7.25, 1.0, 0.35],
];

/** A mast (a thin box from the water to 6.2 m) standing at (x, z). */
function mastAt(x, z) {
  const mast = { aheadM: 0, halfLengthM: 0.1, halfBeamM: 0.1, topM: 6.2 };
  return { x, z, heading: 0, halfLengthM: 0.1, halfBeamM: 0.1, solids: [mast] };
}

function hits(set, aircraft, vessel) {
  return aircraftHitsVessel(aircraft, placeProbes(aircraft, createProbes(set)), vessel);
}

test('the Beaver keeps its probe set exactly: config AIRCRAFT itself, the same points, reach and span', () => {
  assert.equal(probeSetFor(beaver), AIRCRAFT);
  assert.equal(probeSetFor(null), AIRCRAFT, 'no airframe: the standard one');
  assert.equal(probeSetFor({ id: 'beaver' }), AIRCRAFT);
  assert.deepEqual(AIRCRAFT.probes, BEAVER_PROBES);
  assert.deepEqual([AIRCRAFT.floatDepthM, AIRCRAFT.probeRadiusM, AIRCRAFT.reachM, AIRCRAFT.halfSpanM], [2.3, 0.65, 7.9, 7.25]);
  assert.equal(createProbes().set, AIRCRAFT);
});

test('the Sea Eagle\'s probes come from its airframe: wing to its 9.8 m tips at their height, its wider and longer floats', () => {
  const set = probeSetFor(seaeagle);
  assert.equal(set, probeSetFor(seaeagle), 'the same object every time');
  assert.notEqual(set, AIRCRAFT);
  assert.equal(set.id, 'seaeagle');
  assert.ok(Object.isFrozen(set) && Object.isFrozen(set.probes) && Object.isFrozen(set.probes[0]));
  const origin = seaeagle.modelOrigin;
  assert.deepEqual([...origin], [0, -0.15, 0.95]);
  // the wingtips: the hard points' own, moved into body axes
  const tip = seaeagle.hardPts.find(p => p[3] === 'wingtip' && p[0] > 0);
  const tipBody = [tip[0] + origin[0], tip[1] + origin[1], tip[2] + origin[2]];
  assert.ok(set.probes.some(p => p.every((v, i) => Math.abs(v - tipBody[i]) < 1e-12)), 'right wingtip');
  assert.equal(set.halfSpanM, 9.8);
  // the wing along its span every 1.2 m at most, no gap a mast could pass through between probes
  const wing = set.probes.filter(p => p[1] > 1.5 && Math.abs(p[2] - 0.53) < 0.05).map(p => p[0]).sort((a, b) => a - b);
  assert.ok(wing[0] <= -9.8 && wing[wing.length - 1] >= 9.8);
  for (let i = 1; i < wing.length; i++) assert.ok(wing[i] - wing[i - 1] <= 1.2 + 1e-9, `wing gap at ${wing[i]}`);
  // the floats: on their 1.98 m track, bow to stern, a point at most every FLOAT_PROBE_STEP_M
  const floats = set.probes.filter(p => p[0] === seaeagle.floatTrackM);
  assert.ok(floats.length >= 4);
  const zs = floats.map(p => p[2]).sort((a, b) => a - b);
  assert.ok(Math.abs(zs[0] - (seaeagle.floatTipPts[0][1] + origin[2])) < 1e-12, 'from the bow');
  assert.ok(Math.abs(zs[zs.length - 1] - (seaeagle.floatTipPts[1][1] + origin[2])) < 1e-12, 'to the stern');
  for (let i = 1; i < zs.length; i++) assert.ok(zs[i] - zs[i - 1] <= FLOAT_PROBE_STEP_M + 1e-9);
  // the fin top and the tailplane's tips
  assert.ok(set.probes.some(p => p[0] === 0 && p[1] > 4.5), 'fin');
  assert.ok(set.probes.some(p => p[0] === 3.4 && p[1] > 2), 'tailplane tip');
  // nothing reaches further than reachM, with the probe radius
  for (const p of set.probes) assert.ok(Math.hypot(p[0], p[2]) + set.probeRadiusM <= set.reachM + 1e-9);
  assert.ok(set.reachM > 11, 'the tail is the furthest point');
  assert.equal(set.probeRadiusM, AIRCRAFT.probeRadiusM);
  assert.equal(set.floatDepthM, AIRCRAFT.floatDepthM, 'every type\'s keel is at the same height');
});

test('a float\'s middle height follows its stations between deck and keel', () => {
  const shape = [[-2, 0.1, -1, -1.2], [0, 0.4, -1.6, -2.4], [2, 0.1, -1.4, -1.6]];
  assert.equal(floatMiddleY(shape, 0), -2);
  assert.ok(Math.abs(floatMiddleY(shape, -1) - (-1.3 + -1.8) / 2) < 1e-12);
  assert.equal(floatMiddleY(shape, 5), -1.5, 'past the stern: the last station');
});

test('derived from the Beaver\'s airframe, the points reach as far as its own list (the derivation agrees with it)', () => {
  const derived = probeSetFrom(beaver);
  assert.equal(derived.halfSpanM, AIRCRAFT.halfSpanM);
  assert.ok(Math.abs(derived.reachM - AIRCRAFT.reachM) < 0.05);
});

test('a mast 9 m out from the middle: the Sea Eagle\'s wingtip strikes it, the Beaver\'s wing passes it', () => {
  // level, heading north, on the water; the wing's line is 0.5 m behind the reference point
  const aircraft = { x: 0, y: ON_WATER_Y, z: 0, q: null };
  const mast = mastAt(9, 0.5);
  assert.equal(hits(probeSetFor(seaeagle), aircraft, mast), true, 'Sea Eagle');
  assert.equal(hits(probeSetFor(beaver), aircraft, mast), false, 'Beaver');
  assert.equal(hits(probeSetFor(seaeagle), aircraft, mastAt(-9, 0.5)), true, 'the left wing too');
  assert.equal(hits(probeSetFor(seaeagle), aircraft, mastAt(11, 0.5)), false, 'beyond the tip');
});

test('the probes follow a change of type: room is made anew for a different count', () => {
  const probes = createProbes();
  const set = probeSetFor(seaeagle);
  assert.equal(useProbeSet(probes, set), probes);
  assert.equal(probes.count, set.probes.length);
  assert.equal(probes.x.length, set.probes.length);
  placeProbes({ x: 0, y: ON_WATER_Y, z: 0, q: null }, probes);
  assert.equal(Math.max(...probes.x), 9.8);
  useProbeSet(probes, AIRCRAFT);
  placeProbes({ x: 0, y: ON_WATER_Y, z: 0, q: null }, probes);
  assert.equal(probes.count, AIRCRAFT.probes.length);
  assert.equal(Math.max(...probes.x), 7.25);
});

test('in the living world, a boat\'s mast beside the wing ends a Sea Eagle\'s flight and not a Beaver\'s', () => {
  const world = createLivingWorld({ heightAt: () => -50, quality: 'high', worldSeed: 1 });
  // a drifting boat (layout 0) lying north: its mast 3 m ahead of its middle
  const mastAheadM = -BOAT_SHAPE.layouts[0].mastZ;
  spawnManual(world, manualSpec('boat', { x: 9.3, z: 0.5 + mastAheadM, headingDeg: 0, variant: 0 }, 0));
  world.lists.boat[0].heading = 0;
  const aircraft = { x: 0, y: ON_WATER_Y, z: 0, q: null };
  assert.equal(findCollision(world, { ...aircraft, probeSet: probeSetFor(beaver) }), null, 'Beaver');
  assert.equal(findCollision(world, aircraft), null, 'no probe set: the Beaver');
  const hit = findCollision(world, { ...aircraft, probeSet: probeSetFor(seaeagle) });
  assert.equal(hit && hit.kind, 'boat', 'Sea Eagle');
});
