// Work mode: the balance pass (PLAN 1.2 "Balance", piece 10). Journeys played with the game's own boards, pay, slips
// and hangar (tests/unit/helpers/work-economy.js) on a made-up coast with the real coast's cabin density, by a typical
// pilot (the best-paying card every other time, any card otherwise; landings, skill scores, crashes and tows at fixed
// odds), and Coast Air's captains (PLAN rows 60 and 64) against the player's rate per hour of play. The targets: the dispatch radio after about 3 to 6 jobs ($300 to start), the Sea Eagle after 17 to 28 on
// Normal, Easy clearly faster; skill jobs, specials and weather bonuses worth taking but not most of the money; a
// repair stings and never ruins. tools/measure-economy.mjs prints the same on the real coast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVEL_BANDS } from '../../js/features/wind/config.js';
import { LEVELS, REPAIR_USD, WEATHER_BONUS_MAX } from '../../js/features/career/config.js';
import { CAPTAIN } from '../../js/features/career/company-config.js';
import { PLANES } from '../../js/features/career/hangar-config.js';
import {
  fittedFlight, LEG_FLIGHT_FIT, mixedConditions, PILOT, playCaptains, playedRatePerHour, playMany, syntheticDocks,
} from './helpers/work-economy.js';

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

/**
 * Coast Air's captains in Beavers beside the player for six hours of play, on 20 journeys (work-economy.js
 * playCaptains). Every leg is a whole flight (PLAN row 64) with the times measured on the real coast (work-economy.js
 * LEG_FLIGHT_FIT: a flight takes 400 s and 20.8 s a km of ferry, the median one 13 minutes, where the timer of PLAN
 * row 60 gave 240 s and the cruise); over.timer: by that timer, to compare.
 *
 * What the measured flights changed (Normal; the limits below were set for the timer and all still hold, so none was
 * moved): one captain's pay $3,232 -> $2,327 an hour, the player's share of it $808 -> $582 an hour (7.2 % -> 5.2 %
 * of the $11,206 the player earns flying); three captains' share $1,621 an hour (14.5 %; the limit is under 50 %); a
 * Beaver given to a captain pays back in 6.9 h of play, not 4.9 h. Easy: $709 an hour for one (4.8 %), $2,116 for
 * three (14.3 %).
 */
function captainRuns(level, captains, foundLimit, over) {
  const runs = [];
  for (let i = 0; i < 20; i++) runs.push(playCaptains(Object.assign({ docks, seed: 1000 + i * 7919, level, captains, hours: 6, foundLimit }, over)));
  const mean = key => runs.reduce((sum, run) => sum + run[key], 0) / runs.length;
  return { runs, share: mean('shareUsdPerHour'), gross: mean('grossUsdPerHour'), idle: mean('idleShare') };
}

test('Coast Air: one Beaver captain earns the player a modest share of their own hour, three together far less than the player', () => {
  for (const level of ['normal', 'easy']) {
    const player = playedRatePerHour({ docks, level, plan: 'goalLine', choose: 'typical' });
    const one = captainRuns(level, 1);
    const three = captainRuns(level, 3);
    const share = one.share / player;
    const what = level + ': the player ' + player.toFixed(0) + ' an hour; one captain ' + one.share.toFixed(0) + ' (' + share.toFixed(3)
      + '), three ' + three.share.toFixed(0) + ' (' + (three.share / player).toFixed(3) + ')';
    assert.ok(share >= 0.03 && share <= 0.12, what);
    assert.ok(three.share < player * 0.5, what);
    assert.ok(three.share > one.share * 2.4, 'three captains share the boards but still earn near three times one: ' + what);
    assert.ok(Math.abs(one.share - one.gross * CAPTAIN.SHARE) < 1, 'the player\'s share is 25 % of the captain\'s pay');
  }
});

test('Coast Air: whole flights take longer than the timer did: a captain earns about 0.7 of what the timer gave, never more', () => {
  const flown = captainRuns('normal', 1);
  const timed = captainRuns('normal', 1, undefined, { timer: true });
  const ratio = flown.share / timed.share;
  assert.ok(ratio > 0.6 && ratio < 0.85, 'a real flight against the timer: ' + flown.share.toFixed(0) + ' / ' + timed.share.toFixed(0) + ' = ' + ratio.toFixed(2));
  // the fit: a ferry of 19 km (the median of the routes measured) takes 13 minutes from the mooring to moored
  const flight = fittedFlight(19, 'home', '1,-1');
  assert.ok(flight.s > 780 && flight.s < 810, 'the median flight: ' + flight.s);
  assert.ok(flight.rollS < flight.airS && flight.airS < flight.finalS && flight.finalS < flight.waterS && flight.waterS < flight.s);
  assert.equal(LEG_FLIGHT_FIT.NO_FLIGHT, 2 / 764, 'two of the 764 flights measured went round: not flown by a captain');
});

test('Coast Air: with the docks of a journey found, a captain always finds work; with three found it still works', () => {
  const later = captainRuns('normal', 3);
  assert.ok(later.idle < 0.05, 'idle at a dock ' + later.idle.toFixed(3) + ' of the time');
  const early = captainRuns('normal', 1, 3);
  assert.ok(early.runs.every(run => run.jobs > 0), 'every captain delivers: ' + early.runs.map(run => run.jobs).join(' '));
  assert.ok(early.share < later.share / 3, 'fewer docks found, less work');
});

test('boards posted on played time (PLAN 60) pay the player as boards drawn anew at each delivery did, within 3 %', () => {
  for (const level of ['normal', 'easy']) {
    const options = { docks, level, plan: 'goalLine', choose: 'typical' };
    const posted = playedRatePerHour(options);
    const perDelivery = playedRatePerHour(Object.assign({ posting: false }, options));
    assert.ok(Math.abs(posted / perDelivery - 1) < 0.03, level + ': ' + posted.toFixed(0) + ' an hour against ' + perDelivery.toFixed(0));
  }
});

test('Coast Air is deterministic: the same journey and played time give the same legs, however the time is cut and however slow the background', () => {
  const options = { docks, seed: 1000 + 3 * 7919, level: 'normal', captains: 3, hours: 3 };
  const legsOf = over => playCaptains(Object.assign({}, options, over)).legs;
  const base = legsOf({});
  assert.ok(base.length > 40 && new Set(base.map(leg => leg[0])).size === 3, 'three captains, many legs: ' + base.length);
  assert.deepEqual(legsOf({}), base, 'played again');
  assert.deepEqual(legsOf({ stepS: 1 / 3 }), base, 'in frames');
  assert.deepEqual(legsOf({ stepS: 2.7 }), base, 'in Turbo-sized frames');
  assert.deepEqual(legsOf({ stepS: 900 }), base, 'in twelve long steps');
  assert.deepEqual(legsOf({ routeDelayS: 11 }), base, 'routes worked out in the background: the same legs at the same times');
  assert.deepEqual(legsOf({ routeDelayS: 11, stepS: 1 / 3 }), base);
  assert.deepEqual(legsOf({ flightDelayS: 23 }), base, 'whole flights flown in the background, late: the same legs at the same times');
  assert.deepEqual(legsOf({ flightDelayS: 23, routeDelayS: 11, stepS: 2.7 }), base);
  // a worker far too slow for the leaps of the played time: the captains fall behind, but every leg they begin is
  // the leg they would have begun, at its own time (they catch up when the answers come: career-flights-determinism)
  const late = legsOf({ flightDelayS: 1900, stepS: 900 });
  assert.ok(late.length >= 3 && late.length < base.length, 'behind: ' + late.length + ' of ' + base.length);
  for (const leg of late) assert.ok(base.some(other => JSON.stringify(other) === JSON.stringify(leg)), 'a leg of the same journey: ' + leg);
  // no card is flown twice
  const jobs = base.filter(leg => leg[1] === 'job').map(leg => leg[5]);
  assert.equal(new Set(jobs).size, jobs.length, 'each card taken once');
});

test('Coast Air: a Beaver given to a captain pays back in some hours of play, not minutes nor days', () => {
  const hours = PLANES.beaver.priceUsd / captainRuns('normal', 1).share;
  assert.ok(hours >= 3 && hours <= 15, 'a Beaver pays back in ' + hours.toFixed(1) + ' h');
});
