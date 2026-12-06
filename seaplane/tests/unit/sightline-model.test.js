// Line of sight to the navigation target (js/core/sightline-model.js), on made-up terrain.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/sightline-model.js');
const { defaultSightConfig, createSightState, measureSightLine, updateSight, resetSight, sightClearAboveFt } = globalThis;

const CFG = defaultSightConfig();
const SEA = () => -20;
/** Open sea with a ridge across it at x = ridgeX: peakM high, about 200 m wide. */
const ridge = (ridgeX, peakM) => x => -20 + (peakM + 20) * Math.exp(-(((x - ridgeX) / 100) ** 2));
/** The aircraft on the water at x = 0 (its reference point 2.2 m up), the target on the water at x = toX. */
const onWater = { x: 0, y: 2.2, z: 0 };
const target = toX => ({ x: toX, y: 0, z: 0 });

function sightOf(heightAt, eye, to) {
  const state = createSightState();
  updateSight(state, 0, heightAt, eye, to, CFG);
  return state;
}

test('over open water the target is in view', () => {
  const s = sightOf(SEA, onWater, target(1500));
  assert.equal(s.hidden, false);
  assert.ok(s.excessM < -10, `the line is well clear: ${s.excessM}`);
  assert.equal(sightClearAboveFt(s, CFG, 100), null, 'no climb hint for a target in view');
});

test('a ridge between the aircraft and the target hides it; one beyond the target does not', () => {
  const hidden = sightOf(ridge(600, 300), onWater, target(1200));
  assert.equal(hidden.hidden, true);
  assert.ok(Math.abs(hidden.blockAtM - 600) <= CFG.minStepM, `blocked near the ridge: ${hidden.blockAtM} m`);
  assert.ok(hidden.excessM > 250, `the ridge stands ${hidden.excessM} m above the line`);
  assert.equal(sightOf(ridge(1800, 300), onWater, target(1200)).hidden, false, 'the ridge is behind the target');
});

test('"clear above" is a height from which the line clears the ridge, and it is not far above that', () => {
  const heightAt = ridge(600, 300);
  const s = sightOf(heightAt, onWater, target(1200));
  const out = {};
  measureSightLine(heightAt, 0, s.clearAboveY, 0, 1200, CFG.targetRaiseM, 0, CFG, out);
  assert.ok(out.excessM <= -CFG.clearMarginM + 1e-6, `from there the line clears the ridge by the margin: ${out.excessM}`);
  // the target is at the far side, the ridge in the middle: the eye must be about twice the ridge height up
  assert.ok(s.clearAboveY > 560 && s.clearAboveY < 700, `${s.clearAboveY} m`);
  const ft = sightClearAboveFt(s, CFG, 100);
  assert.equal(ft % 100, 0, 'rounded to 100 ft');
  assert.ok(ft >= (s.clearAboveY - CFG.eyeAboveM - 2.2) * 3.281, 'rounded up, never down');
  // flying higher than that, the target shows
  assert.equal(sightOf(heightAt, { x: 0, y: s.clearAboveY, z: 0 }, target(1200)).hidden, false);
});

test('the target height counts: a target on a hilltop is seen over a lower hill', () => {
  // a lower hill half way, and a peak with the target on its top
  const twoHills = x => Math.max(80 * Math.exp(-(((x - 500) / 100) ** 2)), 150 * Math.exp(-(((x - 1200) / 40) ** 2)));
  const eye = { x: 0, y: 100, z: 0 };
  assert.equal(sightOf(twoHills, eye, { x: 1200, y: 150, z: 0 }).hidden, false, 'on the hill top');
  assert.equal(sightOf(twoHills, eye, { x: 1200, y: 0, z: 0 }).hidden, true, 'the same point at sea level is not');
});

test('terrain right at either end does not count: the berth\'s own shore, the beach under the floats', () => {
  const bumpAtEnds = x => (x < CFG.endClearM - 2 || x > 800 - CFG.endClearM + 2 ? 8 : -20);
  assert.equal(sightOf(bumpAtEnds, onWater, target(800)).hidden, false);
  const spit = x => (Math.abs(x - 200) < 20 ? 6 : -20); // a low spit 200 m out
  assert.equal(sightOf(spit, onWater, target(800)).hidden, true, 'but a spit between them hides it from the water');
});

test('the march samples a bounded number of points, spaced by the step, and allocates nothing per call', () => {
  let calls = 0;
  const counting = () => { calls++; return -20; };
  const out = {};
  measureSightLine(counting, 0, 3, 0, 50000, 2, 0, CFG, out);
  assert.ok(calls <= CFG.maxSamples, `${calls} samples over 50 km`);
  calls = 0;
  measureSightLine(counting, 0, 3, 0, 600, 2, 0, CFG, out);
  assert.equal(calls, Math.ceil(600 / CFG.minStepM) - 1, 'every minStepM over a short line');
  assert.equal(measureSightLine(counting, 0, 3, 0, 600, 2, 0, CFG, out), out, 'writes into the object given');
});

test('a few times a second: not again before the interval, at once when the target changes', () => {
  let calls = 0;
  const counting = x => { calls++; return SEA(x); };
  const state = createSightState();
  updateSight(state, 0, counting, onWater, target(1500), CFG);
  const first = calls;
  assert.ok(first > 0, 'the first target is measured at once');
  updateSight(state, CFG.intervalS / 3, counting, onWater, target(1500), CFG);
  updateSight(state, CFG.intervalS / 3, counting, onWater, target(1500 + CFG.retargetM / 2), CFG);
  assert.equal(calls, first, 'neither the same target nor one that hardly moved is measured again early');
  updateSight(state, CFG.intervalS / 2, counting, onWater, target(1500), CFG);
  assert.equal(calls, 2 * first, 'but once the interval is up');
  updateSight(state, 0.01, counting, onWater, target(3000), CFG);
  assert.ok(calls > 2 * first, 'and at once for a new target');
  const afterNew = calls;
  updateSight(state, 0.01, counting, { x: 0, y: 2.2 + CFG.jumpM * 2, z: 0 }, target(3000), CFG);
  assert.ok(calls > afterNew, 'and at once when the aircraft is put somewhere else');
  resetSight(state);
  assert.equal(state.hidden, false);
  assert.ok(Number.isNaN(state.tx), 'reset forgets the target');
});

test('a line grazing a ridge does not flicker: hidden until it clears by the margin', () => {
  let peak = 0;
  const heightAt = x => (Math.abs(x - 500) < 30 ? peak : -20);
  const eye = { x: 0, y: CFG.targetRaiseM - CFG.eyeAboveM, z: 0 }; // eye and target point at the same height: a level line
  const to = target(1000);
  const state = createSightState();
  const at = height => { peak = height; state.timerS = 0; updateSight(state, 0, heightAt, eye, to, CFG); return state.hidden; };
  const line = CFG.targetRaiseM;
  assert.equal(at(line - 1), false, 'below the line');
  assert.equal(at(line + 0.3), false, 'grazing, within the margin: still in view');
  assert.equal(at(line + 1), true, 'clearly above: hidden');
  assert.equal(at(line - 0.2), true, 'just below the line again: still hidden');
  assert.equal(at(line - 2), false, 'clear by the margin: in view');
});
