// What Control suggests in the endless world (model/front-advice.js): one thing at a time, the easy ones first, and
// never for a reason that is not so. On the real map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { ofType, run } from './sim-helpers.mjs';
import { createSim } from '../../js/model/sim.js';
import { WORLD } from '../../js/model/config.js';
import { BATTERIES, LAUNCH_SITES, RADARS } from '../../js/model/places.js';
import { adviceNow } from '../../js/model/front-advice.js';
import { nowLine } from '../../js/model/front-words.js';

const map = await realMap();
/** A quiet world: no raid comes, nobody strikes. */
function begin(options = {}) {
  const state = createSim(map, 'world', { seed: 7, threats: 'easy', fuel: 'off', ...options });
  state.wing = null;
  state.front.raidT = 1e9;
  state.front.calmT = 1e9;
  state.front.strikeIn = 1e9;
  return state;
}
const suggestions = events => ofType(events, 'radio').filter(event => /We suggest/.test(event.text));
const index = id => LAUNCH_SITES.findIndex(place => place.id === id);

test('with nothing near, Control suggests one easy thing near by, says so once, and the line says it too', () => {
  const state = begin(), told = suggestions(run(state, map, 90));
  assert.equal(told.length, 1);
  const now = adviceNow(state);
  assert.ok(now.type === 'site' && ['oleshky', 'hola-prystan'].includes(now.id), now.id);
  assert.ok(told[0].text.includes(now.name) && told[0].text.includes(now.why) && /marked on your map/.test(told[0].text));
  assert.match(nowLine(state, now), new RegExp('^Quiet\\. Control suggests: ' + now.name + ', \\d+ km from you$'));
  assert.equal(suggestions(run(state, map, 400)).length, 0, 'it does not nag');
  assert.equal(adviceNow(state).id, now.id, 'and it stays the same');
});
test('it is dropped when it is done or its reason has gone, and another comes after a while', () => {
  const state = begin();
  run(state, map, 40);
  const first = adviceNow(state), site = state.front.sites[index(first.id)];
  site.units.forEach((unit, k) => { if (LAUNCH_SITES[index(first.id)].units[k][0] === 'launcher') unit.back = 1e6; });
  assert.equal(adviceNow(state), null, 'not a second longer');
  run(state, map, WORLD.ADVICE_REST_S + 3);
  const next = adviceNow(state);
  assert.ok(next && next.id !== first.id);
  // half done it stays, for the reason that is true then
  state.front.advice.pick = { type: 'site', id: 'nova-kakhovka', key: 'plain' };
  assert.match(adviceNow(state).why, /three launchers and only small guards, 10 km/);
  state.front.sites[index('nova-kakhovka')].units[0].back = 1e6;
  assert.match(adviceNow(state).why, /Only two launchers left/);
  run(state, map, 1);
  assert.deepEqual(state.front.advice.pick, { type: 'site', id: 'nova-kakhovka', key: 'last' });
});
test('what it says of a place is so: the radar that is down, guards without missiles, howitzers once they are known', () => {
  const state = begin(), { front } = state, look = (type, id, key) => { front.advice.pick = { type, id, key }; return adviceNow(state); };
  assert.equal(look('site', 'skadovsk', 'blind'), null, 'its radar stands: harder than it was said to be');
  assert.equal(look('dump', 'south-dump', 'blind'), null);
  assert.match(look('site', 'skadovsk', 'deep').why, /Tor-M2 guards it: fly low/);
  front.radars[RADARS.findIndex(radar => radar.id === 'south-radar')].units[0].back = 1e6;
  assert.match(look('site', 'skadovsk', 'blind').why, /radar of its area is down/);
  assert.match(look('dump', 'south-dump', 'blind').why, /feeds Lazurne and Skadovsk/);
  assert.doesNotMatch(look('site', 'oleshky', 'spent').why, /no missiles/);
  const site = front.sites[index('oleshky')];
  site.units.forEach((unit, k) => { if (LAUNCH_SITES[index('oleshky')].units[k][0] === 'manpads') Object.assign(unit, { known: true, missiles: 0 }); });
  const hidden = front.sites[index('nova-kakhovka')], kinds = LAUNCH_SITES[index('nova-kakhovka')].units.map(([kind]) => kind);
  Object.assign(hidden.units[kinds.indexOf('strela')], { known: true, missiles: 0 });
  assert.doesNotMatch(look('site', 'nova-kakhovka', 'plain').why, /no missiles/, 'an Igla team it has not seen still has two');
  assert.match(look('site', 'oleshky', 'spent').why, /no missiles left: a good moment/);
  front.hours += WORLD.RELOAD_H + 0.1;
  assert.doesNotMatch(look('site', 'oleshky', 'spent').why, /no missiles/, 'they have new ones by now');
  assert.equal(look('guns', BATTERIES[0].id, 'guns'), null, 'nobody knows where it stands');
  front.batteries[0].units[0].known = true;
  assert.match(look('guns', BATTERIES[0].id, 'guns').why, /reach FARP Chornobaivka/);
});
test('a convoy is suggested only while it can be met, and goes with it', () => {
  const state = begin(), { front } = state, to = index('oleshky');
  front.convoys.push({ id: 900, to, at: 300, units: [{ kind: 'truck', hp: 30, ent: 0, load: 0, part: 0, fell: 0 }], known: true, said: true, there: false });
  Object.assign(front.sites[to].units[0], { back: 5, sent: 1 });
  run(state, map, WORLD.ADVICE_FIRST_S + 3);
  const now = adviceNow(state);
  assert.ok(now.type === 'convoy' && /a new launcher is on the road to Oleshky/.test(now.why), JSON.stringify(now));
  front.convoys.length = 0;
  assert.equal(adviceNow(state), null);
});
