// Work mode: the balance pass (PLAN 1.2 "Balance", piece 10). Journeys played with the game's own boards, pay, slips
// and hangar (tests/unit/helpers/work-economy.js) on a made-up coast with the real coast's cabin density, by a typical
// pilot (the best-paying card every other time, any card otherwise; landings, skill scores, crashes and tows at fixed
// odds), and Coast Air's pilots (PLAN row 55) against the player's rate per hour of play. The targets: the dispatch radio after about 3 to 6 jobs ($300 to start), the Sea Eagle after 17 to 28 on
// Normal, Easy clearly faster; skill jobs, specials and weather bonuses worth taking but not most of the money; a
// repair stings and never ruins. tools/measure-economy.mjs prints the same on the real coast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVEL_BANDS } from '../../js/features/wind/config.js';
import { LEVELS, REPAIR_USD, WEATHER_BONUS_MAX } from '../../js/features/career/config.js';
import { HIRE_USD } from '../../js/features/career/company-config.js';
import { ratePerHourUsd } from '../../js/features/career/company-model.js';
import { mixedConditions, PILOT, playedRatePerHour, playMany, syntheticDocks } from './helpers/work-economy.js';

const RUNS = 60;
const docks = syntheticDocks(5);
const typical = level => playMany({ docks, level, plan: 'radioThenSeaEagle', choose: 'typical' }, RUNS);
const normal = typical('normal');
const easy = typical('easy');

test('the made-up coast is like the real one: about 14 cabins within 7 km of home', () => {
  const near = docks.filter(dock => Math.hypot(dock.x, dock.z) <= 7000).length;
  assert.ok(near >= 10 && near <= 18, String(near));
});

test('Normal: the dispatch radio after about 3 to 6 jobs ($300 to start), the Sea Eagle after 17 to 28', () => {
  assert.ok(normal.boughtAt.radio >= 3 && normal.boughtAt.radio <= 6, 'radio after ' + normal.boughtAt.radio);
  assert.ok(normal.boughtAt.seaeagle >= 17 && normal.boughtAt.seaeagle <= 28, 'Sea Eagle after ' + normal.boughtAt.seaeagle);
});

test('the pilot who takes the best pay is faster, the one who takes any card slower, both near the range', () => {
  const best = playMany({ docks, level: 'normal', plan: 'radioThenSeaEagle', choose: 'bestPay' }, RUNS);
  const any = playMany({ docks, level: 'normal', plan: 'radioThenSeaEagle', choose: 'any' }, RUNS);
  assert.ok(best.boughtAt.seaeagle >= 14 && best.boughtAt.seaeagle <= normal.boughtAt.seaeagle, 'best pay: ' + best.boughtAt.seaeagle);
  assert.ok(any.boughtAt.seaeagle >= normal.boughtAt.seaeagle && any.boughtAt.seaeagle <= 34, 'any card: ' + any.boughtAt.seaeagle);
  assert.ok(best.boughtAt.radio >= 2 && any.boughtAt.radio <= 6, `radio ${best.boughtAt.radio} .. ${any.boughtAt.radio}`);
});

test('buying every upgrade first puts the Sea Eagle later, but not out of reach', () => {
  const all = playMany({ docks, level: 'normal', plan: 'goalLine', choose: 'typical' }, RUNS);
  assert.ok(all.boughtAt.seaeagle > normal.boughtAt.seaeagle && all.boughtAt.seaeagle <= 40, 'Sea Eagle after ' + all.boughtAt.seaeagle);
  assert.ok(all.allBought, 'every journey gets there');
});

test('Easy is clearly faster', () => {
  assert.ok(easy.boughtAt.radio <= normal.boughtAt.radio);
  assert.ok(easy.boughtAt.seaeagle <= normal.boughtAt.seaeagle * 0.88, `Easy ${easy.boughtAt.seaeagle}, Normal ${normal.boughtAt.seaeagle}`);
  assert.ok(easy.hoursToSeaEagle < normal.hoursToSeaEagle);
});

test('skill jobs and specials are worth taking but not most of the money; tips and the streak count', () => {
  for (const result of [normal, easy]) {
    const s = result.shares;
    assert.ok(s.skillJobs >= 0.08 && s.skillJobs <= 0.25, 'skill jobs ' + s.skillJobs.toFixed(2));
    assert.ok(s.specials >= 0.1 && s.specials <= 0.3, 'specials ' + s.specials.toFixed(2));
    assert.ok(s.tips >= 0.04 && s.tips <= 0.15, 'tips ' + s.tips.toFixed(2));
    assert.ok(s.streak >= 0.05 && s.streak <= 0.2, 'streak ' + s.streak.toFixed(2));
    assert.equal(s.weather, 0, 'no weather bonus in the default conditions');
  }
});

test('weather and wind bonuses: on many cards on a rough day, a real but small part of the money', () => {
  const rough = playMany({ docks, level: 'normal', plan: 'radioThenSeaEagle', choose: 'typical', conditions: mixedConditions(LEVEL_BANDS.real) }, RUNS);
  assert.ok(rough.bonusCardShare > 0.3 && rough.bonusCardShare < 0.85, 'cards with a bonus ' + rough.bonusCardShare.toFixed(2));
  assert.ok(rough.meanBonusShare >= 0.1 && rough.meanBonusShare <= WEATHER_BONUS_MAX, 'mean bonus ' + rough.meanBonusShare.toFixed(2));
  assert.ok(rough.shares.weather >= 0.03 && rough.shares.weather <= 0.15, 'of the income ' + rough.shares.weather.toFixed(2));
  assert.ok(rough.boughtAt.seaeagle < normal.boughtAt.seaeagle && rough.boughtAt.seaeagle >= normal.boughtAt.seaeagle * 0.8,
    `the Sea Eagle a little sooner: ${rough.boughtAt.seaeagle} against ${normal.boughtAt.seaeagle}`);
});

test('repairs and tows sting but never ruin: money stays at or above zero, a clumsy pilot still gets the Sea Eagle', () => {
  assert.ok(REPAIR_USD >= normal.perJobUsd * 0.3, `a repair is ${(REPAIR_USD / normal.perJobUsd).toFixed(2)} of a job's pay`);
  assert.ok(normal.shares.repairs > 0 && normal.shares.repairs < 0.08, 'repairs and tows ' + normal.shares.repairs.toFixed(3));
  assert.ok(normal.shares.fuel > 0 && normal.shares.fuel < 0.06, 'fuel ' + normal.shares.fuel.toFixed(3));
  const clumsy = Object.assign({}, PILOT, { crashShare: 0.3, gradeOdds: [['A', 0.05], ['B', 0.25], ['C', 0.7]], towShare: 0.1 });
  const hard = playMany({ docks, level: 'normal', plan: 'radioThenSeaEagle', choose: 'typical', pilot: clumsy }, RUNS);
  assert.ok(hard.lowestUsd >= 0);
  assert.ok(hard.allBought, 'every clumsy journey gets the Sea Eagle in the end');
  assert.ok(hard.boughtAt.seaeagle > normal.boughtAt.seaeagle, `slower: ${hard.boughtAt.seaeagle}`);
});

/** Coast Air on the made-up coast: the mean rate of a pilot over every route of two docks 2 to 15 km apart. */
function companyRate(payFactor) {
  const all = [{ x: 0, z: 0 }].concat(docks);
  const rates = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const km = Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z) / 1000;
      if (km >= 2 && km <= 15) rates.push(ratePerHourUsd(km, payFactor));
    }
  }
  return rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
}

test('Coast Air: one pilot earns 20 to 35 % of the player in the Sea Eagle per hour of play, three less than the player', () => {
  for (const level of ['normal', 'easy']) {
    const player = playedRatePerHour({ docks, level, plan: 'goalLine', choose: 'typical' });
    const pilot = companyRate(LEVELS[level].payFactor);
    const share = pilot / player;
    assert.ok(share >= 0.2 && share <= 0.35, level + ': a pilot ' + pilot.toFixed(0) + ' an hour, the player ' + player.toFixed(0) + ' (' + share.toFixed(2) + ')');
    assert.ok(3 * pilot < player, level + ': three pilots ' + (3 * share).toFixed(2) + ' of the player');
  }
});

test('Coast Air: a pilot pays back in some hours of play, not minutes nor days', () => {
  const hours = HIRE_USD.map(price => price / companyRate(1));
  assert.ok(hours[0] >= 2 && hours[0] <= 6, 'the first pays back in ' + hours[0].toFixed(1) + ' h');
  assert.ok(hours[2] <= 10, 'the third in ' + hours[2].toFixed(1) + ' h');
});
