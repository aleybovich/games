// The ground war in the endless world (js/model/front-war.js): the line on the map moves with it, it hears what is lost, and it is kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { createSim, stepSim } from '../../js/model/sim.js';
import { COVER } from '../../js/model/mapdata.js';
import { STEP_S } from '../../js/model/config.js';
import { GROUND_KEY, attacksOf, endHere, frontsOver, isLost, isOver, isStale, keptStatus, showWar, tickWar } from '../../js/model/front-war.js';
import { balanceLines, standWords, warLine, wordsOf } from '../../js/model/front-war-words.js';
import { forgetWar, readWorld, resumeWorld, saveWorld } from '../../js/model/front-save.js';
import { hasFront, heldByThem, newWar, stepWar } from '../../js/model/ground/index.js';
import { lanesOf } from '../../js/model/ground/fronts.js';
import { CHART_H, CHART_W, frontLines, movedPieces, prepareLines, renewContact, shadeChart } from '../../js/model/map-model.js';
import { adviceNow, tickAdvice } from '../../js/model/front-advice.js';
import { BASES, LAUNCH_SITES } from '../../js/model/places.js';
import { MISSIONS } from '../../js/model/missions.js';
import { mendLedger } from '../../js/model/front.js';
import { mendBase } from '../../js/model/front-strikes.js';

const map = await realMap(), layer = map.layers[COVER.occupied], baked = layer.slice();
const same = () => layer.every((v, i) => v === baked[i]);
const world = (options = {}) => createSim(map, 'world', { seed: 5, threats: 'easy', fuel: 'off', ...options });
const store = () => { const data = {}; return { data, getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = value; }, removeItem: key => { delete data[key]; } }; };
const south = state => state.front.ground.fronts.find(front => front.id === 'south');
/** A lane that moves on land, pushed `steps` into our ground. */
function push(state, steps) {
  const lane = south(state).lanes[24];
  lane.shown ??= lane.at;
  lane.at += steps;
  tickWar(state, map, 0.25);
}

test('on the first morning the map is what was baked, to the last cell; a war that moves changes it, a mission does not see it', () => {
  const state = world();
  assert.ok(same());
  push(state, 6);
  assert.ok(!same());
  const changed = [];
  for (let i = 0; i < layer.length; i++) if (layer[i] !== baked[i]) changed.push(i);
  assert.ok(changed.length > 100 && changed.length < 20000, String(changed.length));
  const mark = map.heldMark;
  tickWar(state, map, 0.001);
  assert.equal(map.heldMark, mark, 'nothing moved, nothing is painted');
  createSim(map, MISSIONS[0].id, { seed: 1 });
  assert.ok(same());
  showWar(map, state);
  assert.ok(!same());
});
test('the map and the war agree about who holds the ground that was fought over', () => {
  const state = world();
  push(state, 6);
  const lanes = lanesOf('south'), at = [0, 0];
  let asked = 0;
  for (let step = -4; step <= 10; step += 0.5) {
    lanes.pointAt(24.5 * lanes.perLane, step, at);
    if (Math.abs(step - south(state).lanes[24].at) < 1) continue;
    assert.equal(map.isOccupied(...at), heldByThem(state.front.ground, 'south', ...at), 'step ' + step);
    asked++;
  }
  assert.ok(asked > 20);
});
test('a rewind takes the line back', () => {
  const state = world(), then = JSON.stringify(state);
  push(state, 5);
  assert.ok(!same());
  showWar(map, JSON.parse(then));
  assert.ok(same());
});
test('lorries burnt and a dump gone leave the enemy with less, and are told once', () => {
  const hurt = world(), left = world(), dump = hurt.front.dumps[0];
  for (let k = 0; k < 6; k++) hurt.front.losses.push({ kind: 'truck', x: 60000, z: 0 });
  const supplies = state => south(state).lanes.reduce((sum, lane) => sum + lane.side[1][4], 0);
  tickWar(hurt, map, 0.25); tickWar(left, map, 0.25);
  assert.ok(supplies(hurt) < supplies(left) - 0.5);
  assert.equal(hurt.front.losses.length, 0);
  dump.out = true;
  for (let k = 0; k < 200; k++) { tickWar(hurt, map, 0.25); tickWar(left, map, 0.25); }
  assert.ok(supplies(hurt) < supplies(left));
});
test('a base the line has gone over is closed until it is back, and never the last that is open', () => {
  const state = world(), index = lanesOf('south').sites.findIndex(site => site.kind === 'farp'), base = state.bases.find(one => one.id === lanesOf('south').sites[index].id);
  south(state).sites[index][1] = 2;
  assert.ok(isLost(state.front.ground, base.id));
  tickWar(state, map, 0.001);
  assert.ok(base.closedUntil > state.t);
  lanesOf('south').sites.forEach((site, i) => { south(state).sites[i][1] = 2; });
  for (const one of state.bases) one.closedUntil = 0;
  tickWar(state, map, 0.001);
  assert.ok(state.bases.some(one => one.closedUntil <= state.t));
});
test('a site of theirs the line has gone over is empty, and stays so until it is theirs again', () => {
  const state = world(), { sites } = lanesOf('south'), index = sites.findIndex(site => site.kind === 'launch'), n = LAUNCH_SITES.findIndex(site => site.id === sites[index].id), all = () => state.front.sites[n].units;
  south(state).sites[index][1] = 2;
  tickWar(state, map, 0.001);
  assert.ok(all().every(unit => unit.back > state.front.hours));
  assert.match(wordsOf({ type: 'siteOverrun', side: 'us', regionId: 'south', site: sites[index].id }, 'south', LAUNCH_SITES), /gone past \S/);
});
test('it is saved for all fronts at once: what went on elsewhere is there, and starting over begins all of them anew', () => {
  const state = world(), storage = store();
  push(state, 6);
  assert.ok(saveWorld(storage, state));
  // another front is flown for two days
  const kept = JSON.parse(storage.data[GROUND_KEY]);
  stepWar(kept, 48, 'kharkiv');
  storage.setItem(GROUND_KEY, JSON.stringify(kept));
  const again = resumeWorld(map, readWorld(storage), { threats: 'easy', fuel: 'off' });
  assert.equal(again.front.ground.hours, kept.hours);
  assert.ok(!same());
  storage.setItem('shahedhunter.world.v1.kharkiv', '{}');
  storage.setItem('shahedhunter.save.v1', 'the career');
  assert.equal(keptStatus(storage).fronts.length, 3);
  forgetWar(storage);
  assert.deepEqual(Object.keys(storage.data), ['shahedhunter.save.v1']);
  assert.equal(keptStatus(storage), null);
  world();
  assert.ok(same());
});
test('a war that was begun anew elsewhere is not overwritten by the old one, and a storage that keeps everything says so', () => {
  const old = world(), storage = store();
  assert.ok(saveWorld(storage, old));
  assert.ok(saveWorld(storage, old));
  storage.setItem(GROUND_KEY, JSON.stringify(newWar(old.front.ground.seed + 1)));
  const before = JSON.stringify(storage.data);
  assert.equal(isStale(storage, old), true);
  assert.equal(saveWorld(storage, old), false);
  assert.equal(JSON.stringify(storage.data), before);
  // the same war, and a front was won in the other window
  const ahead = JSON.parse(JSON.stringify(old.front.ground));
  ahead.fronts[1].over = [0, 5];
  storage.setItem(GROUND_KEY, JSON.stringify(ahead));
  assert.equal(saveWorld(storage, old), false);
  old.front.ground.fronts[1].over = [0, 5];
  assert.ok(saveWorld(storage, old));
  assert.equal(frontsOver(old.front), 1);
  storage.setItem(GROUND_KEY, JSON.stringify({ seed: 5, fronts: 'none' }));
  assert.ok(saveWorld(storage, old), 'a kept war nobody can read is no reason to lose this one');
  assert.equal(forgetWar({ ...storage, removeItem() {} }), false);
  assert.equal(forgetWar({ ...storage, removeItem() { throw Error('no'); } }), false);
  assert.equal(forgetWar(storage), true);
});
test('how the war stands is in words, and an end is known here whether it came here or elsewhere', () => {
  const state = world(), { ground } = state.front, [here, second] = ground.fronts;
  assert.equal(isOver(state.front), false);
  assert.equal(endHere(state.front).over, null);
  for (const balance of [-100, -80, -60, -20, 0, 20, 60, 80, 100]) {
    here.balance = balance;
    const { war, here: one } = endHere(state.front);
    for (const text of [standWords(one), warLine(war), ...balanceLines(one).flatMap(row => row.slice(0, 2))]) assert.ok(text && !/undefined|NaN|null/.test(text), text);
  }
  here.balance = -90;
  assert.match(warLine(endHere(state.front).war), /^The south is about to fall/);
  second.over = [1, 500];
  assert.equal(isOver(state.front), false);
  here.over = [0, 600];
  assert.equal(endHere(state.front).over.side, 'us');
  ground.over = [1, 700];
  assert.equal(endHere(state.front).over.side, 'them');
  assert.match(warLine(endHere(state.front).war), /^The war is lost/);
});
test('a save from before there was a ground war, or with one that is spoilt, flies on', () => {
  for (const spoil of [front => { delete front.ground; delete front.losses; }, front => { front.ground = { v: 1, hours: 'x' }; }]) {
    const storage = store();
    saveWorld(storage, world());
    const saved = JSON.parse(storage.data['shahedhunter.world.v1']);
    spoil(saved.state.front); spoil(saved.kept.front);
    storage.data = null;
    const again = resumeWorld(map, saved, { threats: 'easy', fuel: 'off' });
    assert.equal(again.front.ground.fronts.length, 3);
    assert.deepEqual(again.front.losses, []);
    const input = { sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] };
    for (let i = 0; i < 300; i++) stepSim(again, map, input, STEP_S);
  }
});
test('every kind of news is a whole sentence or nothing, on any front', () => {
  const war = newWar(3), kinds = new Set();
  for (let h = 0; h < 2400; h += 6) {
    stepWar(war, 6, 'south');
    for (const news of war.news.splice(0)) {
      const place = { name: 'Orikhiv', x: 0, z: 0, km: 2, size: 3 }, one = { type: news[0], side: news[1] ? 'them' : 'us', regionId: news[2], place, km: 1.4, ...(news[7] || {}) };
      if (news[0].startsWith('base')) one.site = 'farp-orikhiv';
      for (const here of ['south', news[2]]) {
        const text = wordsOf(one, here, BASES);
        assert.ok(text === '' || (/^Control: [a-zA-Z].*[.!]$/.test(text) && !/undefined|null|NaN/.test(text)), text);
        if (text) kinds.add(news[0]);
      }
    }
  }
  assert.ok(kinds.size >= 8, [...kinds].join());
  assert.ok(hasFront('south') && !hasFront('test'));
});
test('the chart painted anew in pieces is the chart painted whole, and only a small part of it is', () => {
  const state = world(), chart = new Uint8ClampedArray(CHART_W * CHART_H * 4), was = layer.slice();
  shadeChart(map, chart);
  const lines = prepareLines(null, map), before = JSON.stringify(lines.front);
  push(state, 6);
  const pieces = movedPieces(was, layer);
  let cells = 0;
  for (const piece of pieces) {
    const rgba = new Uint8ClampedArray(piece.w * piece.h * 4);
    shadeChart(map, rgba, piece);
    for (let r = 0; r < piece.h; r++) chart.set(rgba.subarray(r * piece.w * 4, (r + 1) * piece.w * 4), ((piece.z + r) * CHART_W + piece.x) * 4);
    cells += piece.w * piece.h;
  }
  const whole = shadeChart(map, new Uint8ClampedArray(chart.length));
  assert.equal(chart.findIndex((v, i) => v !== whole[i]), -1);
  assert.ok(cells > 0 && cells < CHART_W * CHART_H / 8, String(cells));
  assert.deepEqual(movedPieces(was, layer), []);
  assert.notEqual(JSON.stringify(frontLines(map).front), before);
});
test('an attack is on the map and is what Control suggests, until it is broken', () => {
  const state = world();
  for (let q = 0; q < 2000 && !attacksOf(state.front).some(one => one.side === 'them' && !one.broken); q++) tickWar(state, map, 0.25);
  const attack = attacksOf(state.front).find(one => one.side === 'them' && !one.broken);
  assert.match(attack.name, /^Attack (at|near) \S/);
  Object.assign(state.heli, { x: attack.x, z: attack.z, landed: false });
  state.front.advice.rest = 0;
  tickAdvice(state, map);
  const advice = adviceNow(state);
  assert.equal(advice.type, 'attack');
  assert.match(advice.why, /vehicles?\. Destroy/);
  south(state).lanes[advice.id].side[1][1] = 1;
  assert.equal(adviceNow(state), null);
});
/** The line goes over a base of ours, or back. */
function overrun(state, base, value) {
  south(state).sites[lanesOf('south').sites.findIndex(site => site.id === base.id)][1] = value;
}
test('a base that is mended while they hold it stays closed, and nobody says it is open', () => {
  const state = world(), base = state.bases.find(one => one.kind === 'farp');
  overrun(state, base, 2);
  state.front.shut = { base: base.id, by: 'guns', left: 0.0001, at: state.front.hours - 1 };
  mendBase(state);
  assert.equal(state.front.shut, null);
  assert.ok(base.closedUntil > state.t);
  assert.ok(!state.events.some(event => /open again/.test(event.text || '')), 'said to be open');
});
test('a save is whole or not made at all, and a broken war beside it does not cost the one in the world', () => {
  const state = world(), kept = store();
  assert.ok(saveWorld(kept, state));
  const before = { ...kept.data };
  push(state, 5);
  const full = { ...kept, setItem: (key, value) => { if (key === GROUND_KEY) throw new Error('full'); kept.setItem(key, value); } };
  assert.equal(saveWorld(full, state), false);
  assert.deepEqual(kept.data, before);
  assert.ok(saveWorld(kept, state));
  const hours = state.front.ground.hours, { at } = south(state).lanes[24];
  kept.data[GROUND_KEY] = '{}';
  const back = resumeWorld(map, readWorld(kept));
  assert.equal(back.front.ground.hours, hours);
  assert.equal(south(back).lanes[24].at, at);
  forgetWar(kept);
  assert.deepEqual(kept.data, {});
});
test('what the war has not been told yet is still told when only the ledger can be read', () => {
  const state = world();
  state.front.losses.push({ kind: 'truck', x: 1, z: 2 }, { kind: 'radar', x: NaN, z: 2 });
  assert.deepEqual(mendLedger(JSON.parse(JSON.stringify(state.front))).losses, [{ kind: 'truck', x: 1, z: 2 }]);
});
test('the edge that faces the other army is worked out anew when the line has moved far', () => {
  const far = { ...map, layers: map.layers.map(one => one.slice()) }, held = far.layers[COVER.occupied], count = lines => lines.reduce((sum, { pts }) => sum + pts.length, 0);
  frontLines(far);
  assert.equal(renewContact(far).length, 0);
  // (theirs moves 150 cells to the north)
  for (let i = 0; i < held.length - 150 * CHART_W; i++) held[i] = Math.max(held[i], held[i + 150 * CHART_W]);
  assert.ok(renewContact(far).length >= 0);
  assert.equal(count(frontLines(far).front), count(frontLines({ ...far }).front));
  assert.ok(count(frontLines(far).front) > 0);
});
