// Prices follow what a world makes and wants, and an honest trader can make a living.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GOODS, GOOD_INDEX, marketFor, bestCargoes, routeMargin, isContraband } from '../../js/model/economy.js';
import { genGalaxy, ECONOMIES, sysDist, LAWFUL_FROM, pickStart } from '../../js/model/galaxy.js';
import { FUEL_TANK_LY } from '../../js/model/equipment.js';

const galaxy = genGalaxy(0);

test('every good has a price habit for every economy', () => {
  for (const good of GOODS) {
    assert.equal(good.m.length, ECONOMIES.length, good.id);
    assert.ok(good.b > 0 && good.n);
    assert.equal(GOODS[GOOD_INDEX[good.id]], good);
  }
});

test('a market is stable within a day and stations buy back under their asking price', () => {
  const system = galaxy.systems[12];
  const a = marketFor(galaxy, system, 4), b = marketFor(galaxy, system, 4);
  assert.deepEqual(a, b);
  a.forEach(row => {
    assert.ok(row.price >= 2 && row.sell >= 1 && row.sell < row.price + 1e-9);
    assert.ok(row.qty >= 0 && Number.isInteger(row.qty));
  });
});

test('goods are cheap where they are made and dear where they are not', () => {
  const grain = GOOD_INDEX.grain, machinery = GOOD_INDEX.machinery;
  const mean = (econ, k) => {
    const rows = galaxy.systems.filter(s => s.econ === econ).map(s => marketFor(galaxy, s, 1)[k].price);
    return rows.reduce((a, b) => a + b, 0) / rows.length;
  };
  const agrarian = ECONOMIES.findIndex(e => e.id === 'agrarian'), industrial = ECONOMIES.findIndex(e => e.id === 'industrial');
  assert.ok(mean(agrarian, grain) < mean(industrial, grain));
  assert.ok(mean(industrial, machinery) < mean(agrarian, machinery));
});

test('restricted goods are contraband under lawful governments and never on sale there', () => {
  const weapons = GOODS[GOOD_INDEX.weapons];
  assert.equal(isContraband(weapons, { gov: LAWFUL_FROM }), true);
  assert.equal(isContraband(weapons, { gov: LAWFUL_FROM - 1 }), false);
  assert.equal(isContraband(GOODS[GOOD_INDEX.grain], { gov: 7 }), false);
  const lawful = galaxy.systems.find(s => s.gov >= LAWFUL_FROM);
  assert.equal(marketFor(galaxy, lawful, 1)[GOOD_INDEX.weapons].qty, 0);
});

test('rare finds are never sold, only bought', () => {
  for (const system of galaxy.systems.slice(0, 60)) {
    const market = marketFor(galaxy, system, 2);
    GOODS.forEach((good, k) => { if (good.rare) assert.equal(market[k].qty, 0); });
  }
});

test('a new pilot can turn a profit from the first station', () => {
  const start = galaxy.systems[pickStart(galaxy)];
  const near = galaxy.systems.filter(s => s !== start && sysDist(start, s) <= FUEL_TANK_LY);
  const best = Math.max(...near.map(to => (bestCargoes(galaxy, start, to, 1, 1)[0] || { margin: 0 }).margin));
  assert.ok(best >= 10, `best starter margin ${best} cr/t`);
  // and the best cargo list agrees with the per-good margin
  const to = near[0];
  for (const row of bestCargoes(galaxy, start, to, 1, 3)) {
    assert.equal(row.margin, routeMargin(galaxy, start, to, 1, GOOD_INDEX[row.good.id]));
    assert.ok(row.margin > 0);
  }
});

test('trade pays, but not absurdly: the best one-jump margin stays within reason', () => {
  let top = 0;
  for (const from of galaxy.systems.slice(0, 80)) {
    for (const to of galaxy.systems) {
      if (to === from || sysDist(from, to) > FUEL_TANK_LY) continue;
      const best = bestCargoes(galaxy, from, to, 3, 1)[0];
      if (best) top = Math.max(top, best.margin / best.good.b);
    }
  }
  assert.ok(top > 0.3 && top < 6, `best margin is ${top.toFixed(2)}x the base price`);
});
