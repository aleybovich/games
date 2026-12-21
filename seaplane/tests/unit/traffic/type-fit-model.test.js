// A place planned for the traffic with the Beaver's numbers, and the type picked to fly it
// (js/features/traffic/type-fit-model.js): a Sea Eagle flies it only where there is water enough for a Sea Eagle;
// elsewhere the Beaver flies it, in the same livery.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as CFG from '../../../js/features/traffic/config.js';
import { namedLook } from '../../../js/features/traffic/livery-model.js';
import { lookThatFits, planFitsType } from '../../../js/features/traffic/type-fit-model.js';
import { typeConfig } from '../../../js/features/traffic/type-config.js';

const EAGLE = typeConfig('seaeagle');
/** Water north of the runway's point (heading 0 is toward -z) for `runM`, land beyond; open sea everywhere else. */
const waterFor = runM => (x, z) => (z < -runM ? 20 : -30);
const runway = { x: 0, z: 0, headingDeg: 0 };

test('an arrival fits a type where the water past the touchdown point is as long as its landing wants', () => {
  const beaverRun = CFG.APPROACH.RUN_MIN_M;
  const eagleRun = EAGLE.APPROACH.RUN_MIN_M;
  assert.ok(eagleRun > beaverRun);
  const between = waterFor((beaverRun + eagleRun) / 2);
  assert.equal(planFitsType({ kind: 'arrive', runway }, between, CFG), true);
  assert.equal(planFitsType({ kind: 'arrive', runway }, between, EAGLE), false);
  assert.equal(planFitsType({ kind: 'arrive', runway }, waterFor(eagleRun + 100), EAGLE), true);
});

test('a departure fits where the water and the climb-out do; a pass fits every type', () => {
  assert.equal(planFitsType({ kind: 'depart', runway }, () => -30, EAGLE), true);
  assert.equal(planFitsType({ kind: 'depart', runway }, waterFor(EAGLE.DEPARTURE.RUN_MIN_M - 100), EAGLE), false, 'too little water');
  const hill = (x, z) => (z < -1500 ? 400 : -30);
  assert.equal(planFitsType({ kind: 'depart', runway }, hill, EAGLE), false, 'high ground in the climb-out');
  assert.equal(planFitsType({ kind: 'pass', runway: null }, () => 500, EAGLE), true);
});

test('where the plan does not fit the type picked, the Beaver flies it in the same livery', () => {
  const eagle = namedLook({ type: 'seaeagle', livery: 'coast' });
  const beaver = namedLook({ type: 'beaver', livery: eagle.livery });
  const short = waterFor((CFG.APPROACH.RUN_MIN_M + EAGLE.APPROACH.RUN_MIN_M) / 2);
  const plan = { kind: 'arrive', runway };
  assert.equal(lookThatFits(eagle, plan, () => -30), eagle, 'water enough: the look picked');
  const flown = lookThatFits(eagle, plan, short);
  assert.equal(flown.look.model, 'beaver');
  assert.deepEqual(flown, beaver);
  assert.equal(flown.livery, eagle.livery);
  assert.equal(lookThatFits(beaver, plan, short), beaver, 'the Beaver flies what was planned for it');
});
