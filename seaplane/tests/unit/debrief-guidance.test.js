// Crash debrief (PLAN 1.6): what the crash screen adds to the cause. For every cause, the figures at impact against
// their targets and the recipe for next time; the targets per mass and flaps; the key moments of the timeline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseCrash } from '../../js/features/debrief/debrief-model.js';
import { crashFacts } from '../../js/features/debrief/facts-model.js';
import { formatBefore, formatFromDeg, formatPercentNear, formatWind } from '../../js/features/debrief/format-model.js';
import { recipeFor } from '../../js/features/debrief/recipe-model.js';
import { phaseOf, situationOf } from '../../js/features/debrief/situation-model.js';
import {
  approachSpeedKt,
  climbSpeedKt,
  minFlyingSpeedKt,
  stallSpeedKt,
  touchdownBandKt,
  touchdownLimitKt,
} from '../../js/features/debrief/speeds-model.js';
import { impactRows, statusOf } from '../../js/features/debrief/targets-model.js';
import { biggestChange, flareMoment, keyMoments, timelineWindow } from '../../js/features/debrief/timeline-model.js';
import { CRASH_T, flight, impactSample, sampleAt } from './helpers/debrief-flights.js';

const rowsOf = debrief => Object.fromEntries(debrief.atImpact.map(row => [row.id, row]));
const statusesOf = debrief => Object.fromEntries(debrief.atImpact.map(row => [row.id, row.status]));
const focusOf = debrief => debrief.recipe.steps.filter(item => item.focus).map(item => item.id);

/* ---- every cause: its facts and its recipe ---- */

/**
 * One synthetic crash per cause (the same flights as debrief-analysis.test.js), with what the crash screen should say
 * beyond the cause: the situation, the recipe and the step it stresses, and the status of some figures at impact.
 */
const CASES = [
  {
    name: 'too fast and steep on final',
    reason: 'Hard landing — 1147 ft/min', context: { touchdown: true },
    history: flight(14, () => ({ iasKt: 86, vsFpm: -1400, flaps: 0, pitchDeg: -2 })),
    impact: { iasKt: 84, vsFpm: -1147, flaps: 0, pitchDeg: 1, aglFt: 0, onWater: true },
    situation: 'landing', title: 'How to land', focus: 'slow',
    statuses: { speed: 'bad', sink: 'bad', nose: 'marginal', bank: 'ok', flaps: 'bad', power: 'marginal' },
  },
  {
    name: 'no flare',
    reason: 'Hard landing — 880 ft/min', context: { touchdown: true },
    history: flight(14, () => ({ vsFpm: -600, pitchDeg: 0 })),
    impact: { vsFpm: -880, pitchDeg: 0, onWater: true, aglFt: 0, throttle: 0 },
    situation: 'landing', title: 'How to land', focus: 'flare',
    statuses: { speed: 'ok', sink: 'bad', nose: 'marginal', flaps: 'ok', power: 'ok' },
  },
  {
    name: 'nose-down touchdown',
    reason: 'Floats dug in — nose-down touchdown', context: { touchdown: true },
    history: flight(14, () => ({ iasKt: 78, pitchDeg: -3 })),
    impact: { iasKt: 78, vsFpm: -350, pitchDeg: -6.4, onWater: true },
    situation: 'landing', title: 'How to land', focus: 'flare',
    statuses: { nose: 'bad', sink: 'marginal', speed: 'marginal' },
  },
  {
    name: 'wing down at the water',
    reason: 'Wingtip caught the water', context: { touchdown: true },
    history: flight(14, () => ({ bankDeg: 8 })),
    impact: { bankDeg: 13, vsFpm: -300, pitchDeg: 4, onWater: true },
    situation: 'landing', title: 'How to land', focus: 'path',
    statuses: { bank: 'bad', sink: 'ok', nose: 'ok' },
  },
  {
    name: 'steep turn low over the water',
    reason: 'Wingtip caught the water', context: {},
    history: flight(10, () => ({ bankDeg: -40, aglFt: 30, iasKt: 80 })),
    impact: { bankDeg: -42, vsFpm: -200, iasKt: 80, aglFt: 5 },
    situation: 'terrain', title: 'Clear of the ground', focus: 'turn',
    statuses: { bank: 'marginal', speed: 'ok' },
  },
  {
    name: 'engine out, heavy, tailwind',
    reason: 'Hard landing — 850 ft/min', context: { touchdown: true, engineReason: 'fuel', maxTakeoffMassKg: 2310, wind: { speedKt: 9, fromDeg: 180 } },
    history: flight(14, () => ({ headwindKt: -9, massKg: 2450, engineOn: false })),
    impact: { vsFpm: -850, pitchDeg: 4, headwindKt: -9, massKg: 2450, engineOn: false, onWater: true },
    situation: 'deadstick', title: 'Engine out: glide and land', focus: 'flare',
    statuses: { sink: 'bad', mass: 'bad', wind: 'bad', engine: 'info' },
  },
  {
    name: 'stall from low height',
    reason: 'Hard landing — 1600 ft/min', context: { touchdown: true },
    history: flight(12, before => ({ iasKt: 44 + before * 2, vsFpm: before > 3 ? -100 : -1500, pitchDeg: 14, aglFt: 120 + before * 3, stall: before < 3.5, flaps: 1 })),
    impact: { iasKt: 46, vsFpm: -1600, pitchDeg: 6, aglFt: 0, flaps: 1, stall: true },
    situation: 'stall', title: 'Staying clear of the stall', focus: 'speed',
    statuses: { lowest: 'bad', speed: 'bad', sink: 'bad', power: 'ok', height: 'bad' },
  },
  {
    name: 'stall with the power off',
    reason: 'Hard landing — 1600 ft/min', context: { touchdown: true },
    history: flight(12, before => ({ iasKt: 44 + before * 2, aglFt: 120 + before * 3, stall: before < 3.5, flaps: 1, throttle: 0 })),
    impact: { iasKt: 46, vsFpm: -1600, pitchDeg: 6, aglFt: 0, flaps: 1, stall: true, throttle: 0 },
    situation: 'stall', title: 'Staying clear of the stall', focus: 'power',
    statuses: { power: 'bad' },
  },
  {
    name: 'stalled in the flare',
    reason: 'Hard landing — 900 ft/min', context: { touchdown: true },
    history: flight(12, before => ({ iasKt: 48 + before, aglFt: before < 2 ? 15 : 40, stall: before < 1.5, vsFpm: before < 1 ? -900 : -300 })),
    impact: { iasKt: 47, vsFpm: -900, pitchDeg: 9, aglFt: 0, stall: true, onWater: true },
    situation: 'landing', title: 'How to land', focus: 'settle',
    statuses: { speed: 'marginal', sink: 'bad', nose: 'ok' },
  },
  {
    name: 'stall in a steep turn',
    reason: 'Nosed into the water', context: {},
    history: flight(10, before => ({ bankDeg: 55, iasKt: 58, stall: before < 3, aglFt: 500, vsFpm: -400, flaps: 0 })),
    impact: { bankDeg: 60, iasKt: 62, vsFpm: -2600, pitchDeg: -25, flaps: 0 },
    situation: 'stall', title: 'Staying clear of the stall', focus: 'turns',
    statuses: { bank: 'bad', nose: 'bad', sink: 'bad' },
  },
  {
    name: 'dive with full power',
    reason: 'Propeller struck the water', context: {},
    history: flight(10, before => ({ iasKt: 140 - before * 6, vsFpm: -3000, pitchDeg: -18, throttle: 1, flaps: 0 })),
    impact: { iasKt: 141, vsFpm: -3480, pitchDeg: -20, throttle: 1, flaps: 0 },
    situation: 'dive', title: 'Out of a dive', focus: 'power',
    statuses: { speed: 'bad', sink: 'bad', nose: 'bad', power: 'bad' },
  },
  {
    name: 'spiral',
    reason: 'Wingtip caught the water', context: {},
    history: flight(10, () => ({ iasKt: 120, bankDeg: -75, vsFpm: -2200, pitchDeg: -15, flaps: 0, throttle: 0.2 })),
    impact: { iasKt: 125, bankDeg: -70, vsFpm: -2400, pitchDeg: -12, flaps: 0, throttle: 0.2 },
    situation: 'dive', title: 'Out of a dive', focus: 'level',
    statuses: { bank: 'bad', power: 'ok' },
  },
  {
    name: 'rising ground',
    reason: 'Collided with terrain', context: {},
    history: flight(14, before => ({ iasKt: 90, vsFpm: 0, pitchDeg: 2, flaps: 0, altM: 200, groundM: Math.max(0, 200 - before * 20), aglFt: before * 20 * 3.281 })),
    impact: { iasKt: 90, vsFpm: 0, pitchDeg: 2, flaps: 0, altM: 200, groundM: 200, aglFt: 0 },
    situation: 'terrain', title: 'Clear of the ground', focus: 'climb',
    statuses: { speed: 'ok', sink: 'ok', height: 'ok', power: 'info' },
  },
  {
    name: 'descended into the hillside',
    reason: 'Collided with terrain', context: {},
    history: flight(14, before => ({ iasKt: 85, vsFpm: -900, flaps: 0, groundM: 150, altM: 150 + before * 4.6, aglFt: before * 15 })),
    impact: { iasKt: 85, vsFpm: -900, flaps: 0, groundM: 150, altM: 150, aglFt: 0 },
    situation: 'terrain', title: 'Clear of the ground', focus: 'height',
    statuses: { sink: 'bad', height: 'bad' },
  },
  {
    name: 'wingtip into the slope',
    reason: 'Wingtip hit the terrain', context: {},
    history: flight(8, () => ({ iasKt: 80, bankDeg: 48, vsFpm: 0, groundM: 90, altM: 120, aglFt: 90 })),
    impact: { iasKt: 80, bankDeg: 50, vsFpm: 0, groundM: 110, altM: 120, aglFt: 30 },
    situation: 'terrain', title: 'Clear of the ground', focus: 'turn',
    statuses: { bank: 'bad', height: 'bad' },
  },
  {
    name: 'ran aground at speed',
    reason: 'Ran aground at speed', context: { wind: { speedKt: 14, fromDeg: 240 } },
    history: flight(10, () => ({ onWater: true, iasKt: 25, gsKt: 25, vsFpm: 0, aglFt: 0, altM: 0, throttle: 0.6 })),
    impact: { onWater: true, gsKt: 24.6, iasKt: 24, vsFpm: 0, aglFt: 0, throttle: 0.6 },
    situation: 'water', title: 'On the water', focus: 'slow',
    statuses: { speed: 'bad', power: 'info', wind: 'info' },
  },
  {
    name: "in the ferry's path",
    reason: 'Collided with a ferry', context: {},
    history: flight(10, () => ({ onWater: true, iasKt: 4, gsKt: 4, vsFpm: 0, aglFt: 0 })),
    impact: { onWater: true, gsKt: 4, vsFpm: 0, aglFt: 0 },
    situation: 'water', title: 'On the water', focus: 'boats',
    statuses: { speed: 'ok' },
  },
];

for (const item of CASES) {
  test('facts and recipe: ' + item.name, () => {
    const debrief = analyseCrash(item.reason, item.history, impactSample(item.impact), item.context);
    assert.equal(debrief.situation, item.situation, debrief.heading);
    assert.equal(debrief.recipe.title, item.title);
    assert.deepEqual(focusOf(debrief), [item.focus], debrief.recipe.steps.map(step => step.id).join(','));
    const statuses = statusesOf(debrief);
    for (const [id, status] of Object.entries(item.statuses)) {
      assert.equal(statuses[id], status, id + ': ' + JSON.stringify(rowsOf(debrief)[id]));
    }
    assert.ok(debrief.recipe.steps.length >= 3 && debrief.recipe.steps.length <= 5, 'three to five steps');
    for (const step of debrief.recipe.steps) assert.ok(step.text.length > 20 && step.text.length < 150, step.text);
    for (const row of debrief.atImpact) assert.ok(row.label && row.value, JSON.stringify(row));
    assert.ok(debrief.timeline.length >= 2 && debrief.timeline.length <= 4, debrief.timeline.map(moment => moment.text).join(' / '));
    assert.equal(debrief.timeline[debrief.timeline.length - 1].id, 'impact');
  });
}

test('the fast landing recipe is filled with this flight’s numbers, the wind and the trim setting', () => {
  const history = flight(14, () => ({ iasKt: 86, vsFpm: -1400, flaps: 0, pitchDeg: -2 }));
  const impact = impactSample({ iasKt: 84, vsFpm: -1147, flaps: 0, pitchDeg: 1, aglFt: 0, onWater: true });
  const auto = analyseCrash('Hard landing — 1147 ft/min', history, impact, { touchdown: true, wind: { speedKt: 12, fromDeg: 238 } });
  assert.equal(auto.recipe.intro, 'Rewind 30 s and try:');
  assert.deepEqual(auto.recipe.steps.map(step => step.id), ['slow', 'path', 'flare', 'settle', 'go-around']);
  assert.equal(auto.recipe.steps[0].text,
    'By 800 ft: flaps 15 below 82 kt, flaps 30 below 74, slow to 63 kt (hold the nose there a moment: Auto trim takes it over).');
  assert.equal(auto.recipe.steps[1].text, 'Power about 25%, sink about 500 ft/min, wings level, into the wind (from 240° at 12 kt).');
  assert.equal(auto.recipe.steps[2].text, 'At 20 ft: power to idle, ease the nose up to about 5°.');
  assert.equal(auto.recipe.steps[3].text, 'Hold it off; let it settle under 300 ft/min at 55–65 kt.');
  assert.match(auto.recipe.steps[4].text, /^Faster than 73 kt or sinking over 1,000 ft\/min at 300 ft\? Go around/);
  const manual = analyseCrash('Hard landing — 1147 ft/min', history, impact, { touchdown: true, trimMode: 'manual', canRewind: false });
  assert.match(manual.recipe.steps[0].text, /trim with ▲ ▼ or \] \[ until it holds that hands-off/);
  assert.doesNotMatch(manual.recipe.steps[1].text, /wind/, 'no wind: nothing about it');
  assert.equal(manual.recipe.intro, 'Next time:');
});

test('the recipes scale with the mass and name the flaps', () => {
  const heavy = flight(14, () => ({ iasKt: 90, vsFpm: 0, flaps: 0, massKg: 2400, altM: 200, groundM: 0, aglFt: 600 }));
  const terrain = analyseCrash('Collided with terrain', heavy.map(sample => Object.assign(sample, { groundM: Math.max(0, 200 - (CRASH_T - sample.t) * 20) })),
    impactSample({ iasKt: 90, vsFpm: 0, flaps: 0, massKg: 2400, altM: 200, groundM: 200, aglFt: 0 }), {});
  const climb = terrain.recipe.steps.find(step => step.id === 'climb');
  assert.equal(climb.text, 'Ground rising ahead: full power early and climb at 79 kt; at 2,400 kg it climbs less than 1,100 ft/min, so start sooner.');
  const stall = recipeFor('stall', crashFacts('x', [], impactSample({ flaps: 0, massKg: 2400 }), {}), 'stall', ['stall']);
  assert.equal(stall.steps[0].text, 'Keep 68 kt or more: the stall is about 63 kt with flaps up at 2,400 kg.');
  const deadstick = recipeFor('deadstick', crashFacts('x', [], impactSample({ engineOn: false }), {}), null, []);
  assert.match(deadstick.steps[0].text, /^Nose down to 68 kt at once, flaps up/);
  assert.match(deadstick.steps[1].text, /within about 6 times your height/);
  assert.match(deadstick.steps[3].text, /hold 60 kt/);
  const dive = analyseCrash('Propeller struck the water', flight(10, () => ({ iasKt: 130, vsFpm: -3000, pitchDeg: -18, flaps: 0 })),
    impactSample({ iasKt: 141, vsFpm: -3480, pitchDeg: -20, flaps: 0 }), {});
  assert.equal(dive.recipe.steps.find(step => step.id === 'height').text, 'At 3,480 ft/min it loses 58 ft every second: start the recovery high.');
  const water = recipeFor('water', crashFacts('Ran aground at speed', [], impactSample({ onWater: true }), { wind: { speedKt: 15, fromDeg: 90 } }), 'aground', []);
  assert.match(water.steps[water.steps.length - 1].text, /^Wind from 090° at 15 kt: at idle it pushes you downwind/);
});

/* ---- situations and targets ---- */

test('the situation follows the cause, the engine and where the aircraft was', () => {
  const air = crashFacts('x', [], impactSample({}), {});
  const water = crashFacts('x', [], impactSample({ onWater: true, vsFpm: 0 }), {});
  const landed = crashFacts('x', [], impactSample({ onWater: true }), { touchdown: true });
  const deadAir = crashFacts('x', [], impactSample({ engineOn: false }), {});
  assert.equal(situationOf(air, null), 'flight');
  assert.equal(situationOf(water, null), 'water');
  assert.equal(situationOf(landed, null), 'landing');
  assert.equal(situationOf(deadAir, 'descent'), 'deadstick');
  assert.equal(situationOf(crashFacts('x', [], impactSample({ engineOn: false, onWater: true }), {}), 'collision'), 'water', 'a boat is a boat');
  assert.equal(phaseOf(landed, 'landing'), 'touchdown');
  assert.equal(phaseOf(air, 'deadstick'), 'air');
  assert.equal(phaseOf(landed, 'deadstick'), 'touchdown');
  assert.equal(phaseOf(air, 'stall'), 'air');
});

test('speeds scale with the square root of the mass, like the stall', () => {
  assert.deepEqual(touchdownBandKt(1900), { low: 55, high: 65 });
  assert.deepEqual(touchdownBandKt(2400), { low: 62, high: 72 });
  assert.equal(touchdownLimitKt(1900), 68, 'the flight log free limit');
  assert.equal(touchdownLimitKt(2400), 72, 'heavier: the band reaches past it');
  assert.equal(approachSpeedKt(1900), 63);
  assert.equal(approachSpeedKt(2310), 69);
  assert.equal(climbSpeedKt(1900), 70);
  assert.equal(minFlyingSpeedKt(2, 1900), 60);
  assert.equal(minFlyingSpeedKt(1, 1900), 60);
  assert.equal(minFlyingSpeedKt(0, 1900), 61, 'flaps up: stall 56 + 5');
  assert.ok(minFlyingSpeedKt(0, 2400) > stallSpeedKt(0, 2400) + 4);
  assert.equal(approachSpeedKt(0), 63, 'mass unknown: the reference');
});

test('touchdown targets per mass and flaps', () => {
  const facts = (fields, context) => crashFacts('Hard landing', [], impactSample(Object.assign({ onWater: true, aglFt: 0 }, fields)), context || { touchdown: true });
  const rows = (fields, context) => Object.fromEntries(impactRows(facts(fields, context), 'landing').map(row => [row.id, row]));
  const light = rows({ iasKt: 70 });
  assert.equal(light.speed.target, '55–65 kt, flaps 30');
  assert.equal(light.speed.status, 'marginal', '70 kt: past the flight log free 68');
  const heavy = rows({ iasKt: 70, massKg: 2400 });
  assert.equal(heavy.speed.target, '62–72 kt, flaps 30');
  assert.equal(heavy.speed.status, 'ok', 'at 2,400 kg 70 kt is fine');
  assert.equal(rows({ iasKt: 45, flaps: 2 }).speed.status, 'marginal', 'below the flaps 30 stall');
  assert.equal(rows({ iasKt: 52, flaps: 2 }).speed.status, 'ok');
  assert.equal(rows({ flaps: 1 }).flaps.status, 'marginal');
  assert.equal(rows({ flaps: 0 }).flaps.status, 'bad');
  assert.equal(rows({ flaps: 0 }).flaps.value, 'up');
  assert.equal(rows({ vsFpm: -280 }).sink.status, 'ok');
  assert.equal(rows({ vsFpm: -450 }).sink.status, 'marginal', 'firm');
  assert.equal(rows({ vsFpm: -600 }).sink.status, 'bad', 'hard (flight log 550)');
  assert.equal(rows({ pitchDeg: 5 }).nose.status, 'ok');
  assert.equal(rows({ pitchDeg: 13 }).nose.status, 'marginal');
  assert.equal(rows({ pitchDeg: -3 }).nose.status, 'bad');
  assert.equal(rows({ throttle: 0.2 }).power.status, 'ok');
  assert.equal(rows({ throttle: 0.4 }).power.status, 'marginal');
  assert.equal(rows({ throttle: 0.8 }).power.status, 'bad');
  assert.equal(rows({ driftKt: -6 }).drift.value, '6 kt left');
  assert.equal(rows({ driftKt: -6 }).drift.status, 'marginal');
  assert.equal(rows({}).wind, undefined, 'no wind row with the wind off');
  const windy = rows({ headwindKt: 8 }, { touchdown: true, wind: { speedKt: 10, fromDeg: 0 } });
  assert.equal(windy.wind.value, '8 kt headwind');
  assert.equal(windy.wind.status, 'ok');
  assert.equal(rows({ headwindKt: -6 }, { touchdown: true, wind: { speedKt: 6, fromDeg: 0 } }).wind.status, 'marginal');
  assert.equal(rows({ headwindKt: 0 }, { touchdown: true, wind: { speedKt: 0.4, fromDeg: 0 } }).wind.value, 'calm');
});

test('in-flight targets: the slowest speed for the flaps, the dive, the height before', () => {
  const rows = (fields, situation) => Object.fromEntries(impactRows(crashFacts('x', [], impactSample(fields), {}), situation).map(row => [row.id, row]));
  assert.equal(rows({ iasKt: 58, flaps: 0 }, 'stall').speed.target, '61 kt or more');
  assert.equal(rows({ iasKt: 58, flaps: 0 }, 'stall').speed.status, 'marginal');
  assert.equal(rows({ iasKt: 50, flaps: 0 }, 'stall').speed.status, 'bad');
  assert.equal(rows({ iasKt: 125 }, 'dive').speed.target, 'under 117 kt');
  assert.equal(rows({ iasKt: 125 }, 'dive').speed.status, 'marginal');
  assert.equal(rows({ iasKt: 150 }, 'dive').speed.status, 'bad');
  assert.equal(rows({ iasKt: 70 }, 'deadstick').speed.target, 'glide at 68 kt');
  assert.equal(rows({ vsFpm: -400 }, 'terrain').sink.status, 'marginal', 'near the ground any descent is marginal');
  assert.equal(rows({ vsFpm: -400 }, 'flight').sink.status, 'ok');
  assert.equal(rows({ vsFpm: 600 }, 'flight').sink.value, 'climbing 600 ft/min');
  assert.equal(rows({ vsFpm: 20 }, 'flight').sink.value, 'level');
  assert.equal(rows({ pitchDeg: -10 }, 'dive').nose.status, 'bad');
  assert.equal(rows({ pitchDeg: 13 }, 'stall').nose.status, 'marginal');
  assert.equal(rows({ bankDeg: 40 }, 'terrain').bank.status, 'marginal', '30° at most low down');
  assert.equal(rows({ bankDeg: 40 }, 'flight').bank.status, 'ok', '45° higher up');
  const history = flight(8, () => ({ aglFt: 180 }));
  const before = Object.fromEntries(impactRows(crashFacts('x', history, impactSample({ aglFt: 0 }), {}), 'terrain').map(row => [row.id, row]));
  assert.equal(before.height.label, 'Height −5 s');
  assert.equal(before.height.value, '180 ft');
  assert.equal(before.height.status, 'marginal');
  assert.equal(statusOf(0), 'ok');
  assert.equal(statusOf(0.3), 'marginal');
  assert.equal(statusOf(0.5), 'bad');
  assert.equal(statusOf(NaN), 'ok');
});

/* ---- the timeline ---- */

test('the timeline picks the start, the dive, the level-off and the impact', () => {
  const history = flight(14, before => {
    if (before > 8) return { iasKt: 92, vsFpm: 0, aglFt: 600, flaps: 0, throttle: 0.45, pitchDeg: 2 };
    if (before > 2) return { iasKt: 92 + (8 - before) * 2.5, vsFpm: -1800, aglFt: 20 + (before - 2) * 95, flaps: 0, throttle: 0.45, pitchDeg: -8 };
    return { iasKt: 98, vsFpm: -100, aglFt: 20, flaps: 0, throttle: 0.45, pitchDeg: 1 };
  });
  const impact = impactSample({ iasKt: 96, vsFpm: -1150, pitchDeg: -1, aglFt: 0, onWater: true, flaps: 0, throttle: 0.45 });
  const moments = keyMoments(history.concat([impact]));
  assert.deepEqual(moments.map(moment => moment.id), ['start', 'change', 'flare', 'impact']);
  assert.equal(moments[0].when, '−12 s');
  assert.equal(moments[0].text, '92 kt, 600 ft up, level, flaps up, power 45%');
  assert.match(moments[1].text, /^dived: \d+ kt, [\d,]+ ft up, sink 1,800 ft\/min$/);
  assert.match(moments[2].text, /^levelled at 20 ft: 98 kt, level, nose 1° up$/);
  assert.equal(moments[3].when, 'impact');
  assert.equal(moments[3].text, '96 kt, sink 1,150 ft/min, nose 1° down');
  assert.ok(moments[2].atS > 0 && moments[2].atS <= 2);
});

test('the timeline finds a stall warning, a flare, and keeps moments apart', () => {
  const stalled = flight(12, before => ({ iasKt: 44 + before * 2, vsFpm: -200, aglFt: 120, stall: before < 3.5, flaps: 1 }));
  const stallImpact = impactSample({ iasKt: 46, vsFpm: -1600, pitchDeg: 6, aglFt: 0, flaps: 1 });
  const change = biggestChange(timelineWindow(stalled.concat([stallImpact])));
  assert.equal(change.kind, 'stall', 'a stall warning outweighs the speed it lost');
  assert.equal(change.event, 'stall warning');
  const flaring = flight(10, before => ({ vsFpm: before < 2 ? -150 : -700, aglFt: before < 2 ? 8 : 60 }));
  const flare = flareMoment(timelineWindow(flaring.concat([impactSample({ vsFpm: -350, aglFt: 0, onWater: true })])));
  assert.match(flare.event, /^(flared|levelled) at \d+ ft$/);
  const steady = keyMoments(flight(14, () => ({})).concat([impactSample({ aglFt: 0 })]));
  assert.deepEqual(steady.map(moment => moment.id), ['start', 'impact'], 'nothing changed: nothing in between');
  for (let i = 1; i < steady.length; i++) assert.ok(steady[i - 1].atS - steady[i].atS >= 1);
  // the stall warning came first, so the start is too close to it: the next change fills in
  const early = flight(12, before => ({ iasKt: 60, vsFpm: before > 3 ? -200 : -2000, pitchDeg: before > 3 ? 12 : -10, aglFt: 150, stall: before < 11.5 && before > 3, flaps: 1 }));
  const earlyMoments = keyMoments(early.concat([impactSample({ iasKt: 62, vsFpm: -1900, pitchDeg: -6, aglFt: 0, flaps: 1 })]));
  assert.deepEqual(earlyMoments.map(moment => moment.id), ['change', 'change', 'impact']);
  assert.match(earlyMoments[0].text, /^stall warning: 60 kt/);
  assert.match(earlyMoments[1].text, /^(dived|nose dropped|sink built up): /);
  // a cliff: the ground rises late, the moment before it is shown
  const cliff = flight(12, before => ({ iasKt: 90, vsFpm: 0, flaps: 0, altM: 60, groundM: before < 1.3 ? 40 : 0, aglFt: before < 1.3 ? 66 : 197 }));
  const cliffMoments = keyMoments(cliff.concat([impactSample({ iasKt: 90, vsFpm: 0, flaps: 0, altM: 60, groundM: 60, aglFt: 0 })]));
  assert.deepEqual(cliffMoments.map(moment => moment.id), ['start', 'change', 'impact']);
  assert.match(cliffMoments[1].text, /^ground rising below: 90 kt, 66 ft up, level$/);
  const short = keyMoments(flight(0.5, () => ({})).concat([impactSample({})]));
  assert.deepEqual(short.map(moment => moment.id), ['impact'], 'too short a record: only the impact');
});

test('the timeline on the water talks ground speed and power', () => {
  const history = flight(10, before => ({ onWater: true, gsKt: before > 5 ? 10 : 25, iasKt: 20, vsFpm: 0, aglFt: 0, throttle: before > 5 ? 0.2 : 0.7 }));
  const moments = keyMoments(history.concat([impactSample({ onWater: true, gsKt: 25, vsFpm: 0, aglFt: 0, throttle: 0.7 })]));
  assert.equal(moments[0].text, '10 kt on the water, power 20%');
  assert.match(moments[1].text, /^power up to 70%: 25 kt on the water, power 70%$/);
  assert.equal(moments[moments.length - 1].text, '25 kt on the water, power 70%');
});

/* ---- formats ---- */

test('formats: seconds before, wind, power to the nearest 5%', () => {
  assert.equal(formatBefore(12.2), '−12 s');
  assert.equal(formatBefore(1.5), '−1.5 s');
  assert.equal(formatBefore(0), 'now');
  assert.equal(formatFromDeg(238), '240°');
  assert.equal(formatFromDeg(2), '360°');
  assert.equal(formatFromDeg(95), '100°');
  assert.equal(formatFromDeg(-90), '270°');
  assert.equal(formatWind({ speedKt: 12.4, fromDeg: 238 }), 'from 240° at 12 kt');
  assert.equal(formatWind({ speedKt: 0.3, fromDeg: 0 }), 'calm');
  assert.equal(formatWind(null), 'calm');
  assert.equal(formatPercentNear(0.23), '25%');
  assert.equal(formatPercentNear(0.31), '30%');
  assert.equal(sampleAt(CRASH_T, 0).driftKt, 0, 'samples carry the drift');
});
