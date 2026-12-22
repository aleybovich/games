// A Coast Air captain's aircraft as the nav map's list of aircraft reads it (js/features/career/company-chase-model.js):
// the live aircraft while the traffic flies it in the world, else where the leg's whole flight puts it, under one id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fillMapAircraft, mapAircraftId } from '../../js/features/career/company-chase-model.js';
import { COMPANY_MAP } from '../../js/features/career/company-config.js';

const captain = { id: 'c1', name: 'Aino' };
const seaEagle = { type: 'seaeagle', registration: 'C-GABC' };
const cruise = { x: 9000, z: -4000, headingDeg: 250, placed: true, at: { x: 9000, z: -4000, y: 412.2, headingDeg: 250, speedMs: 55.6 } };

test('far away: where the whole flight\'s track puts it, with its height and speed, not in the world', () => {
  const e = fillMapAircraft({}, captain, seaEagle, null, cruise);
  assert.deepEqual(e, {
    id: 'captain:c1', name: 'Aino', type: 'Sea Eagle', registration: 'C-GABC', color: COMPANY_MAP.color, live: false, shown: true,
    x: 9000, z: -4000, headingDeg: 250, y: 412.2, speedKt: 55.6 * 1.944, onWater: false, crashed: false,
  });
  assert.equal(e.id, mapAircraftId('c1'));
});

test('in the world: the traffic\'s aircraft as it is now, under the same id', () => {
  const place = { x: 4400, y: 398, z: -2100, headingDeg: 244, speedKt: 106, onWater: false, crashed: false };
  const e = fillMapAircraft(fillMapAircraft({}, captain, seaEagle, null, cruise), captain, seaEagle, place, cruise);
  assert.equal(e.id, 'captain:c1');
  assert.deepEqual([e.live, e.shown, e.x, e.y, e.z, e.headingDeg, e.speedKt], [true, true, 4400, 398, -2100, 244, 106]);
  const wreck = fillMapAircraft({}, captain, seaEagle, Object.assign({}, place, { crashed: true }), cruise);
  assert.equal(wreck.crashed, true);
});

test('at a dock with no track: on the water, standing still; taxiing by its track: on the water', () => {
  const idle = fillMapAircraft({}, captain, { type: 'beaver', registration: 'C-GXYZ' }, null, { x: 10, z: 20, headingDeg: 0, placed: true, at: null });
  assert.deepEqual([idle.type, idle.onWater, idle.y, idle.speedKt, idle.shown], ['Beaver', true, 0, 0, true]);
  const taxi = fillMapAircraft({}, captain, seaEagle, null, { x: 1, z: 2, headingDeg: 90, placed: true, at: { y: 1.8, speedMs: 4 } });
  assert.equal(taxi.onWater, true);
});

test('in the air with no track at hand it has no place: not shown; an aircraft not in the hangar has no type', () => {
  const guess = fillMapAircraft({}, captain, null, null, { x: 1, z: 2, headingDeg: 90, placed: false, at: null });
  assert.deepEqual([guess.shown, guess.type, guess.registration], [false, '', '']);
});
