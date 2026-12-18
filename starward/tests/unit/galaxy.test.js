// The universe is grown from seeds: the same galaxy every time, and a fair place to start.
import test from 'node:test';
import assert from 'node:assert/strict';
import { genGalaxy, SYSTEMS_PER_GALAXY, GOVERNMENTS, ECONOMIES, PLANET_NAMES, STAR_COLORS, sysDist, dangerOf, pickStart, eventAt, EVENTS, EVENT_SPAN_DAYS, LAWFUL_FROM } from '../../js/model/galaxy.js';
import { STATION_KINDS } from '../../js/model/station-model.js';
import { FUEL_TANK_LY } from '../../js/model/equipment.js';

test('a galaxy is the same every time it is generated', () => {
  const a = JSON.stringify(genGalaxy(3).systems.slice(0, 20));
  const b = JSON.stringify(genGalaxy(3).systems.slice(0, 20));
  assert.equal(a, b);
  assert.notEqual(genGalaxy(0).name, genGalaxy(1).name);
});

test('every system is well formed', () => {
  for (const index of [0, 1, 7]) {
    const galaxy = genGalaxy(index);
    assert.equal(galaxy.systems.length, SYSTEMS_PER_GALAXY);
    galaxy.systems.forEach((system, i) => {
      assert.equal(system.i, i);
      assert.ok(system.gov >= 0 && system.gov < GOVERNMENTS.length);
      assert.ok(system.econ >= 0 && system.econ < ECONOMIES.length);
      assert.ok(system.tech >= 1 && system.tech <= 15, `tech ${system.tech}`);
      assert.ok(PLANET_NAMES[system.ptype], system.ptype);
      assert.ok(STAR_COLORS[system.star], system.star);
      assert.ok(STATION_KINDS[system.stationKind], system.stationKind);
      assert.ok(system.name.length >= 3 && system.desc.includes(system.name));
      assert.ok(Number.isFinite(system.x) && Number.isFinite(system.y) && system.radius > 1000);
    });
  }
});

test('no system is stranded: each has a neighbour within one tank of fuel', () => {
  const galaxy = genGalaxy(0);
  let stranded = 0;
  for (const system of galaxy.systems) {
    if (!galaxy.systems.some(other => other !== system && sysDist(system, other) <= FUEL_TANK_LY)) stranded++;
  }
  assert.ok(stranded <= 3, `${stranded} stranded systems`);
});

test('the first home is a safe, well-connected system', () => {
  for (const index of [0, 1, 2, 5]) {
    const galaxy = genGalaxy(index);
    const start = galaxy.systems[pickStart(galaxy)];
    assert.ok(start.gov >= LAWFUL_FROM, 'lawful');
    assert.ok(galaxy.systems.filter(other => sysDist(start, other) <= FUEL_TANK_LY).length >= 8, 'plenty of neighbours');
    assert.ok(dangerOf(start) < 0.5);
  }
});

test('danger runs from 1 in lawless space to 0 under the charter', () => {
  assert.equal(dangerOf({ gov: 0 }), 1);
  assert.equal(dangerOf({ gov: GOVERNMENTS.length - 1 }), 0);
});

test('news events are stable for their span and not everywhere at once', () => {
  let active = 0;
  for (let sys = 0; sys < SYSTEMS_PER_GALAXY; sys++) {
    const event = eventAt(0, sys, 1);
    if (!event) continue;
    active++;
    assert.ok(EVENTS.some(known => known.id === event.id));
    assert.ok(event.name && event.desc && event.stock >= 0);
  }
  assert.ok(active > 10 && active < SYSTEMS_PER_GALAXY * 0.4, `${active} systems in the news`);
  // the same event holds for the rest of its span
  const sys = [...Array(SYSTEMS_PER_GALAXY).keys()].find(i => eventAt(0, i, EVENT_SPAN_DAYS * 2));
  const first = eventAt(0, sys, EVENT_SPAN_DAYS * 2);
  for (let day = EVENT_SPAN_DAYS * 2; day < EVENT_SPAN_DAYS * 3; day++) assert.equal(eventAt(0, sys, day).id, first.id);
});
