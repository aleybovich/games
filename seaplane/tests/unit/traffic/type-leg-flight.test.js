// A captain's leg flown whole by an aircraft type (PLAN rows 64 and 65, ARCHITECTURE 4.26 *Whole flights*, *Per
// type*): the worker's job with the type's planner, body and pilot's numbers. A Sea Eagle's leg is the Sea Eagle's
// own flight (faster in the cruise than a Beaver ever is), a type not known flies as the Beaver.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as CFG from '../../../js/features/traffic/config.js';
import { runFlightJob } from '../../../js/features/traffic/ferry-jobs-model.js';
import { createTypePlanner } from '../../../js/features/traffic/ferry-types-model.js';
import { trackAt } from '../../../js/features/traffic/leg-track-model.js';
import { typeConfig } from '../../../js/features/traffic/type-config.js';
import { tableDocks } from '../../../tools/gen-ferry-routes.mjs';
import { loadFlightCore } from '../helpers/flight-core.js';

const core = loadFlightCore();
const KT_PER_MS = CFG.UNITS.KT_PER_MS;

/** The whole flight from home to Fossli Landing as the worker flies it for `type` (its planner, its config). */
async function flightOf(type, flownAs = type) {
  const docks = await tableDocks(type);
  const dock = id => docks.find(d => d.id === id);
  const args = { from: dock('home'), to: dock('1,-1'), type: flownAs };
  return runFlightJob(createTypePlanner(core.heightAt, type), core, args, typeConfig(type));
}

/** The fastest the flight is over the ground between the lift-off and the touchdown (kt). */
function fastestKt(flight) {
  let ms = 0;
  for (let tS = flight.airS; tS < flight.waterS; tS += 2) ms = Math.max(ms, trackAt(flight.track, tS).speedMs);
  return ms * KT_PER_MS;
}

const beaver = await flightOf('beaver');
const seaEagle = await flightOf('seaeagle');

test('a Sea Eagle\'s leg is flown whole to the mooring with the Sea Eagle\'s own body and numbers', () => {
  assert.equal(seaEagle.ok, true, JSON.stringify(seaEagle).slice(0, 200));
  const marks = [0, seaEagle.rollS, seaEagle.airS, seaEagle.finalS, seaEagle.waterS, seaEagle.s];
  assert.deepEqual(marks.slice().sort((a, b) => a - b), marks, 'the marks in the order of a flight');
  assert.equal(seaEagle.plan.kind, 'ferry');
  const kt = fastestKt(seaEagle);
  assert.ok(kt > typeConfig('seaeagle').SPEEDS.CRUISE_KT - 3 && kt < 122, 'it cruises at its own 108 kt: ' + kt.toFixed(1));
});

test('the Beaver\'s leg is not the Sea Eagle\'s: slower in the cruise, another flight', () => {
  assert.equal(beaver.ok, true);
  const kt = fastestKt(beaver);
  assert.ok(kt < 103, 'the Beaver stays at its 95 kt cruise: ' + kt.toFixed(1));
  assert.ok(fastestKt(seaEagle) - kt > 8, 'the Sea Eagle is the faster in the air');
  assert.notEqual(seaEagle.s, beaver.s);
  assert.ok(seaEagle.waterS - seaEagle.airS < beaver.waterS - beaver.airS, 'and the shorter time in the air on this leg');
});

test('the same leg and type give the same flight; a type not known flies as the Beaver', async () => {
  const again = await flightOf('seaeagle');
  assert.deepEqual(again, seaEagle);
  assert.deepEqual(await flightOf('beaver', 'zeppelin'), beaver);
});
