// The daily word of the endless world (model/front-day.js) and the tip about rockets (model/tips.js). On the real map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { ofType, run } from './sim-helpers.mjs';
import { createSim } from '../../js/model/sim.js';
import { WORLD } from '../../js/model/config.js';
import { killEntity } from '../../js/model/weapons.js';
import { spawnAir } from '../../js/model/spawn.js';
import { dayLines, theirLosses } from '../../js/model/front-day.js';
import { rocketTip } from '../../js/model/tips.js';

const map = await realMap();
function begin() {
  const state = createSim(map, 'world', { seed: 7, threats: 'easy', fuel: 'off' });
  state.wing = null;
  Object.assign(state.front, { raidT: 1e9, calmT: 1e9, strikeIn: 1e9 });
  return state;
}
test('at midnight Control says what the day was: drones, what was hit on both sides, what comes back', () => {
  const state = begin(), { front } = state;
  run(state, map, 3);
  assert.equal(front.day.n, 1);
  assert.deepEqual(dayLines(state), [['Drones today', 'none came', false]]);
  for (let i = 0; i < 3; i++) killEntity(state, spawnAir(state, map, 'geran2', 0, 0, 300, 0, 'odesa-port'), i ? 'guns' : 'gun');
  const drone = spawnAir(state, map, 'geran2', 0, 0, 300, 0, 'odesa-port');
  killEntity(state, drone, 'wall');
  state.leaks += 2;
  state.assets[0].hp -= 1;
  front.radars[0].units[0].back = front.hours + 40;
  front.radars[0].units[0].sent = 0;
  front.day.theirs = { radar: 1, manpads: 2, truck: 1 };
  run(state, map, 2);
  state.assets[0].hp += 1;                   // (mended the same day: it was hit all the same)
  front.hours = 24 - WORLD.FIRST_HOUR - 0.001;
  const told = ofType(run(state, map, 4), 'radio').filter(event => /day 1 is over/.test(event.text));
  assert.equal(told.length, 1);
  assert.match(told[0].text, new RegExp(`Drones: 3 stopped, 2 got through\\. They hit ${state.assets[0].name}\\. They lost 1 radar, 1 lorry and 2 guards\\. Next to come back: West radar, in about \\d+ `));
  assert.deepEqual([front.day.n, front.day.stopped, front.day.ours.length], [2, 0, 0]);
  const rows = Object.fromEntries(dayLines(state));
  assert.equal(rows['Drones on day 1'], '3 stopped, 2 got through');
  assert.equal(rows['Hit on day 1'], state.assets[0].name);
  assert.match(rows['West radar back'], /^in about \d+ (minutes|hours) at the earliest$/);
  assert.equal(ofType(run(state, map, 30), 'radio').filter(event => /is over/.test(event.text)).length, 0, 'once');
});
test('a day without anything says so', () => {
  const state = begin();
  run(state, map, 2);
  state.front.hours = 24 - WORLD.FIRST_HOUR - 0.001;
  assert.ok(ofType(run(state, map, 4), 'radio').some(event => /Drones: none came\. Nothing of ours was hit\. They lost nothing on the ground\.$/.test(event.text)));
  assert.equal(theirLosses({ launcher: 2 }), '2 launchers');
});
test('the tip about rockets fits what is marked and the aim help in use', () => {
  assert.match(rocketTip('air', 'full', true), /behind the marked drone.*tap Rkt\.$/);
  assert.match(rocketTip('ground', 'full', false), /on the ground.*300 m to 2\.6 km.*press G\.$/);
  assert.match(rocketTip('ground', 'light', true), /fall where the amber ring is/);
  assert.doesNotMatch(rocketTip('ground', 'light', true) + rocketTip('ground', 'full', true), /drone/);
});
