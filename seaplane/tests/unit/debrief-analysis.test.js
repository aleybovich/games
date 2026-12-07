// Crash debrief (PLAN 1.6): the analysis of synthetic flights, one per cause, and the record it reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as debriefConfig from '../../js/features/debrief/config.js';
import * as flightlogConfig from '../../js/features/flightlog/config.js';
import { MAX_TAKEOFF_MASS_KG as AIRCRAFT_MAX_TAKEOFF_MASS_KG } from '../../js/features/aircraft/config.js';
import * as missionsConfig from '../../js/features/missions/config.js';
import * as schoolConfig from '../../js/features/school/config.js';
import { analyseCrash, debriefSummary } from '../../js/features/debrief/debrief-model.js';
import { crashKind, stallSpeedKt } from '../../js/features/debrief/facts-model.js';
import { formatFpm, groupThousands } from '../../js/features/debrief/format-model.js';
import { createFlightRecord, createSample, sampleDue } from '../../js/features/debrief/record-model.js';
import { CRASH_T, flight, impactSample, sampleAt } from './helpers/debrief-flights.js';

const lineIds = debrief => debrief.lines.map(line => line.id);

/* ---- landings ---- */

test('hard landing, too fast and steep on final: sink first, then speed and the steep approach', () => {
  const history = flight(14, () => ({ iasKt: 86, vsFpm: -1400, flaps: 0, pitchDeg: -2 }));
  const impact = impactSample({ iasKt: 84, vsFpm: -1147, flaps: 0, pitchDeg: 1, aglFt: 0, onWater: true });
  const debrief = analyseCrash('Hard landing — 1147 ft/min', history, impact, { touchdown: true });
  assert.equal(debrief.known, true);
  assert.equal(debrief.cause, 'hard-landing');
  assert.equal(debrief.heading, 'Why: too fast and steep on final');
  assert.deepEqual(lineIds(debrief), ['sink', 'fast', 'steep']);
  assert.equal(debrief.lines[0].text, 'Sink 1,150 ft/min');
  assert.equal(debrief.lines[0].safe, 'keep it under 300');
  assert.match(debrief.lines[1].text, /^Airspeed 84 kt$/);
  assert.match(debrief.lines[2].text, /^Descending 1,400 ft\/min on final$/);
  for (const line of debrief.lines) assert.ok(line.tip.length > 10 && line.tip.length < 70, line.tip);
  assert.equal(debrief.lines[0].also, 'at 84 kt, nose 1° up', 'the speed and the angle go with the sink');
  assert.equal(debrief.lines[1].also, 'with flaps up, nose 1° up');
  assert.equal(debrief.lines[1].safe, 'land at 55–65 kt');
  assert.equal(debrief.lines[1].tip, 'Power back to about 25% and slow to 63 kt before final.');
  assert.equal(debrief.lines[2].also, 'at 86 kt');
  assert.equal(debriefSummary(debrief), 'too fast and steep on final (sink 1,150 ft/min)');
});

test('hard landing with no flare: nose flat at the water', () => {
  const history = flight(14, () => ({ vsFpm: -600, pitchDeg: 0 }));
  const impact = impactSample({ vsFpm: -880, pitchDeg: 0, onWater: true, aglFt: 0 });
  const debrief = analyseCrash('Hard landing — 880 ft/min', history, impact, { touchdown: true });
  assert.equal(debrief.heading, 'Why: no flare: it sank onto the water');
  assert.deepEqual(lineIds(debrief).slice(0, 2), ['sink', 'nose']);
  assert.equal(debrief.lines[1].text, 'Nose level at the water');
  assert.equal(debrief.lines[1].safe, 'flare to about 5° nose-up');
});

test('hard landing with flaps up and power on names them', () => {
  const history = flight(14, () => ({ vsFpm: -700, flaps: 0, throttle: 0.8, iasKt: 66 }));
  const impact = impactSample({ vsFpm: -900, pitchDeg: 4, flaps: 0, throttle: 0.8, iasKt: 66, onWater: true });
  const debrief = analyseCrash('Hard landing — 900 ft/min', history, impact, { touchdown: true });
  assert.equal(debrief.heading, 'Why: sank onto the water too hard');
  assert.deepEqual(lineIds(debrief), ['sink', 'power', 'flaps']);
  assert.equal(debrief.lines[2].text, 'Flaps up to land');
  assert.equal(debrief.lines[1].text, 'Power 80% at the water');
});

test('nose-down touchdown: the floats dug in', () => {
  const history = flight(14, () => ({ iasKt: 78, pitchDeg: -3 }));
  const impact = impactSample({ iasKt: 78, vsFpm: -350, pitchDeg: -6.4, onWater: true });
  const debrief = analyseCrash('Floats dug in — nose-down touchdown', history, impact, { touchdown: true });
  assert.equal(debrief.cause, 'nose-down');
  assert.equal(debrief.heading, 'Why: nose-down touchdown: the floats dug in');
  assert.equal(debrief.lines[0].id, 'nose');
  assert.equal(debrief.lines[0].text, 'Nose 6° down at the water');
  assert.match(debrief.lines[0].tip, /stick back/);
  assert.ok(lineIds(debrief).includes('fast'), 'too fast as well');
});

test('banked touchdown: a float and the wingtip dug in', () => {
  const history = flight(14, () => ({ bankDeg: 8 }));
  const impact = impactSample({ bankDeg: 13, vsFpm: -300, pitchDeg: 4, onWater: true });
  const debrief = analyseCrash('Wingtip caught the water', history, impact, { touchdown: true });
  assert.equal(debrief.heading, 'Why: wing down at the water');
  assert.equal(debrief.lines[0].text, 'Bank 13° right at the water');
  assert.equal(debrief.lines[0].safe, 'wings level, under 3°');
});

test('steep turn low over the water: wingtip in', () => {
  const history = flight(10, () => ({ bankDeg: -40, aglFt: 30, iasKt: 80 }));
  const impact = impactSample({ bankDeg: -42, vsFpm: -200, iasKt: 80, aglFt: 5 });
  const debrief = analyseCrash('Wingtip caught the water', history, impact, {});
  assert.equal(debrief.heading, 'Why: steep turn too close to the water');
  assert.equal(debrief.lines[0].text, 'Bank 42° left close to the ground');
});

test('tailwind, heavy and engine out are named as context', () => {
  const history = flight(14, () => ({ headwindKt: -9, massKg: 2450, engineOn: false }));
  const impact = impactSample({ vsFpm: -850, pitchDeg: 4, headwindKt: -9, massKg: 2450, engineOn: false, onWater: true });
  const debrief = analyseCrash('Hard landing — 850 ft/min', history, impact, { touchdown: true, engineReason: 'fuel', maxTakeoffMassKg: 2310 });
  assert.equal(debrief.lines[0].id, 'sink');
  assert.deepEqual(lineIds(debrief).slice(1).sort(), ['engine', 'heavy']);
  assert.equal(debrief.lines.find(line => line.id === 'engine').text, 'Engine stopped: out of fuel');
  assert.equal(debrief.lines.find(line => line.id === 'heavy').safe, 'at most 2,310 kg');
});

/* ---- in flight ---- */

test('stall from low height: airspeed decays, the warning sounds, then a high sink', () => {
  const history = flight(12, before => ({
    iasKt: 44 + before * 2, vsFpm: before > 3 ? -100 : -1500, pitchDeg: 14, aglFt: 120 + before * 3, stall: before < 3.5, flaps: 1,
  }));
  const impact = impactSample({ iasKt: 46, vsFpm: -1600, pitchDeg: 6, aglFt: 0, flaps: 1, stall: true });
  const debrief = analyseCrash('Hard landing — 1600 ft/min', history, impact, { touchdown: true });
  assert.equal(debrief.cause, 'stall');
  assert.equal(debrief.heading, 'Why: stalled too low to recover');
  assert.equal(debrief.lines[0].text, 'Airspeed fell to 45 kt');
  assert.equal(debrief.lines[0].safe, 'stall is about 52 kt; keep 60 or more');
  assert.match(debrief.lines[0].tip, /^At STALL/);
  assert.deepEqual(lineIds(debrief), ['stall'], 'power was on: nothing else to say');
  const idle = flight(12, before => ({ iasKt: 44 + before * 2, aglFt: 120 + before * 3, stall: before < 3.5, flaps: 1, throttle: 0 }));
  const withoutPower = analyseCrash('Hard landing — 1600 ft/min', idle, impact, { touchdown: true });
  assert.equal(withoutPower.lines[1].text, 'Power 0% at 45 kt');
});

test('a flare held too high stalls onto the water', () => {
  const history = flight(12, before => ({ iasKt: 48 + before, aglFt: before < 2 ? 15 : 40, stall: before < 1.5, vsFpm: before < 1 ? -900 : -300 }));
  const impact = impactSample({ iasKt: 47, vsFpm: -900, pitchDeg: 9, aglFt: 0, stall: true, onWater: true });
  const debrief = analyseCrash('Hard landing — 900 ft/min', history, impact, { touchdown: true });
  assert.equal(debrief.heading, 'Why: stalled onto the water');
});

test('a steep turn that stalls names the bank too', () => {
  const history = flight(10, before => ({ bankDeg: 55, iasKt: 58, stall: before < 3, aglFt: 500, vsFpm: -400, flaps: 0 }));
  const impact = impactSample({ bankDeg: 60, iasKt: 62, vsFpm: -2600, pitchDeg: -25, flaps: 0 });
  const debrief = analyseCrash('Nosed into the water', history, impact, {});
  assert.equal(debrief.cause, 'stall');
  assert.equal(debrief.heading, 'Why: stalled and lost control');
  assert.ok(lineIds(debrief).includes('steep-bank'));
});

test('a dive into the water, fast and nose-down', () => {
  const history = flight(10, before => ({ iasKt: 140 - before * 6, vsFpm: -3000, pitchDeg: -18, throttle: 1, flaps: 0 }));
  const impact = impactSample({ iasKt: 141, vsFpm: -3480, pitchDeg: -20, throttle: 1, flaps: 0 });
  const debrief = analyseCrash('Propeller struck the water', history, impact, {});
  assert.equal(debrief.cause, 'dive');
  assert.equal(debrief.heading, 'Why: steep dive into the water');
  assert.equal(debrief.lines[0].text, 'Sink 3,480 ft/min, nose 20° down');
  assert.equal(debrief.lines[1].text, 'Power 100% in the dive, 141 kt');
});

test('a spiral: steep bank and a fast sink', () => {
  const history = flight(10, before => ({ iasKt: 120, bankDeg: -75, vsFpm: -2200, pitchDeg: -15, flaps: 0 }));
  const impact = impactSample({ iasKt: 125, bankDeg: -70, vsFpm: -2400, pitchDeg: -12, flaps: 0 });
  const debrief = analyseCrash('Wingtip caught the water', history, impact, {});
  assert.equal(debrief.cause, 'spiral');
  assert.equal(debrief.heading, 'Why: steep spiral dive');
  assert.equal(debrief.lines[0].text, 'Bank 75° left');
});

/* ---- terrain ---- */

test('flew into rising ground: level flight, the hillside comes up', () => {
  const history = flight(14, before => ({ iasKt: 90, vsFpm: 0, pitchDeg: 2, flaps: 0, altM: 200, groundM: Math.max(0, 200 - before * 20), aglFt: before * 20 * 3.281 }));
  const impact = impactSample({ iasKt: 90, vsFpm: 0, pitchDeg: 2, flaps: 0, altM: 200, groundM: 200, aglFt: 0 });
  const debrief = analyseCrash('Collided with terrain', history, impact, {});
  assert.equal(debrief.cause, 'rising-ground');
  assert.equal(debrief.heading, 'Why: flew into rising ground');
  assert.equal(debrief.lines[0].text, 'Ground rose 660 ft in 10 s; you did not climb');
  assert.match(debrief.lines[0].tip, /Climb earlier/);
});

test('the floats hitting a hillside in flight is flying into terrain, not running aground', () => {
  const history = flight(14, before => ({ iasKt: 95, vsFpm: 0, flaps: 0, altM: 60, groundM: Math.max(0, 60 - before * 6), aglFt: before * 20 }));
  const impact = impactSample({ iasKt: 95, gsKt: 95, vsFpm: 0, flaps: 0, altM: 60, groundM: 59, aglFt: 3 });
  const debrief = analyseCrash('Ran aground at speed', history, impact, {});
  assert.equal(debrief.heading, 'Why: flew into rising ground');
});

test('descended into the hillside: ground level, the aircraft comes down', () => {
  const history = flight(14, before => ({ iasKt: 85, vsFpm: -900, flaps: 0, groundM: 150, altM: 150 + before * 4.6, aglFt: before * 15 }));
  const impact = impactSample({ iasKt: 85, vsFpm: -900, flaps: 0, groundM: 150, altM: 150, aglFt: 0 });
  const debrief = analyseCrash('Collided with terrain', history, impact, {});
  assert.equal(debrief.heading, 'Why: descended into the hillside');
  assert.equal(debrief.lines[0].text, 'Descending 900 ft/min');
  assert.equal(debrief.lines[0].safe, 'stay 250 ft above the ground');
});

test('wingtip into the slope in a steep turn', () => {
  const history = flight(8, () => ({ iasKt: 80, bankDeg: 48, vsFpm: 0, groundM: 90, altM: 120, aglFt: 90 }));
  const impact = impactSample({ iasKt: 80, bankDeg: 50, vsFpm: 0, groundM: 110, altM: 120, aglFt: 30 });
  const debrief = analyseCrash('Wingtip hit the terrain', history, impact, {});
  assert.equal(debrief.cause, 'low-turn');
  assert.equal(debrief.heading, 'Why: steep turn too close to the slope');
  assert.equal(debrief.lines[0].text, 'Bank 50° right close to the ground');
});

/* ---- on the water ---- */

test('ran aground at speed and struck the bottom', () => {
  const history = flight(10, () => ({ onWater: true, iasKt: 25, gsKt: 25, vsFpm: 0, aglFt: 0, altM: 0, throttle: 0.6 }));
  const aground = analyseCrash('Ran aground at speed', history, impactSample({ onWater: true, gsKt: 24.6, iasKt: 24, vsFpm: 0, aglFt: 0 }), {});
  assert.equal(aground.heading, 'Why: too fast near the shore');
  assert.equal(aground.lines[0].text, '25 kt into the shallows');
  assert.equal(aground.lines[0].safe, 'under 8 kt near the shore');
  const bottom = analyseCrash('Floats struck the bottom', history, impactSample({ onWater: true, gsKt: 12, vsFpm: 0 }), {});
  assert.equal(bottom.heading, 'Why: water too shallow for the floats');
});

test('collisions with a boat, a ferry and a whale', () => {
  const history = flight(10, () => ({ onWater: true, iasKt: 20, gsKt: 20, vsFpm: 0, aglFt: 0 }));
  const boat = analyseCrash('Collided with a fishing boat', history, impactSample({ onWater: true, gsKt: 20, vsFpm: 0 }), {});
  assert.equal(boat.cause, 'collision');
  assert.equal(boat.heading, 'Why: too fast near the fishing boat');
  assert.equal(boat.lines[0].text, '20 kt on the water');
  assert.equal(boat.lines[0].tip, 'Keep a lookout; taxi slowly near boats.');
  const ferry = analyseCrash('Collided with a ferry', history, impactSample({ onWater: true, gsKt: 4, vsFpm: 0 }), {});
  assert.equal(ferry.heading, "Why: in the ferry's path");
  assert.match(ferry.lines[0].tip, /give way/);
  const whale = analyseCrash('Collided with a whale', history, impactSample({ onWater: true, gsKt: 30, vsFpm: 0 }), {});
  assert.match(whale.lines[0].tip, /whales/);
});

/* ---- unknown and edge cases ---- */

test('an unknown reason gets the facts at impact, the timeline and a general recipe, and no made-up cause', () => {
  const history = flight(5, () => ({}));
  const debrief = analyseCrash('Struck by lightning', history, impactSample({ iasKt: 72, vsFpm: -400, pitchDeg: 3, bankDeg: 5 }), {});
  assert.equal(debrief.known, false);
  assert.equal(debrief.cause, null);
  assert.equal(debrief.heading, 'Cause not known');
  assert.deepEqual(debrief.lines, [], 'no made-up cause');
  assert.equal(debrief.situation, 'flight');
  const rows = Object.fromEntries(debrief.atImpact.map(row => [row.id, row]));
  assert.deepEqual(Object.keys(rows).slice(0, 4), ['speed', 'sink', 'nose', 'bank']);
  assert.equal(rows.speed.value, '72 kt');
  assert.equal(rows.sink.value, '400 ft/min');
  assert.equal(rows.nose.value, '3° up');
  assert.equal(rows.bank.value, '5° right');
  assert.ok(debrief.atImpact.every(row => ['ok', 'marginal', 'bad', 'info'].includes(row.status)));
  assert.equal(debrief.recipe.title, 'Flying it safely');
  assert.equal(debrief.recipe.steps.length, 4);
  assert.ok(debrief.recipe.steps.every(item => !item.focus), 'nothing to stress');
  assert.ok(debrief.timeline.length >= 2);
  assert.equal(debriefSummary(debrief), '');
});

test('works without any history and with missing fields', () => {
  const impact = Object.assign(createSample(), { t: 5, iasKt: 70, vsFpm: -1000, pitchDeg: 2, onWater: true });
  const debrief = analyseCrash('Hard landing — 1000 ft/min', [], impact, null);
  assert.equal(debrief.cause, 'hard-landing');
  assert.equal(debrief.lines[0].text, 'Sink 1,000 ft/min');
  const odd = analyseCrash(undefined, undefined, { t: 0 }, undefined);
  assert.equal(odd.known, false);
  assert.equal(odd.atImpact[0].value, '0 kt');
  assert.deepEqual(odd.timeline.map(moment => moment.id), ['impact']);
  assert.ok(odd.recipe.steps.length >= 3);
});

test('samples newer than the impact are ignored', () => {
  const history = flight(10, () => ({})).concat([sampleAt(CRASH_T + 1, 0, () => ({ stall: true, iasKt: 30 }))]);
  const debrief = analyseCrash('Hard landing — 900 ft/min', history, impactSample({ vsFpm: -900, pitchDeg: 4, onWater: true }), {});
  assert.equal(debrief.cause, 'hard-landing');
});

/* ---- reasons, thresholds, formats ---- */

test('every crash reason of the core and of the wildlife has a kind', () => {
  const physics = readFileSync(new URL('../../js/core/physics.js', import.meta.url), 'utf8');
  const core = ['Ran aground at speed', 'Floats struck the bottom', 'Wingtip hit the terrain', 'Collided with terrain',
    'Wingtip caught the water', 'Propeller struck the water', 'Nosed into the water', 'Hard landing — ', 'Floats dug in — nose-down touchdown'];
  for (const reason of core) {
    assert.ok(physics.includes("'" + reason + "'"), 'physics.js still says ' + reason);
    assert.notEqual(crashKind(reason + '900 ft/min'), 'unknown', reason);
  }
  assert.equal(crashKind('Collided with a fishing boat'), 'boat');
  assert.equal(crashKind('Collided with a ferry'), 'ferry');
  assert.equal(crashKind('Collided with a whale'), 'whale');
  assert.equal(crashKind('Collided with terrain'), 'terrain');
  assert.equal(crashKind('Something else'), 'unknown');
});

test('the crashes into trees, docks and the shore have kinds', () => {
  const physics = readFileSync(new URL('../../js/core/physics.js', import.meta.url), 'utf8');
  const ground = readFileSync(new URL('../../js/core/ground-contact-model.js', import.meta.url), 'utf8');
  const kinds = {
    'Wingtip hit a tree': 'wingtip-terrain', 'Wing hit a tree': 'terrain', 'Propeller hit a tree': 'terrain',
    'Fuselage hit a tree': 'terrain', 'Tail hit a tree': 'terrain',
    'Struck the dock': 'dock', 'Wing struck the dock': 'dock', 'Wingtip struck the dock': 'dock', 'Tail struck the dock': 'dock',
  };
  for (const [reason, kind] of Object.entries(kinds)) {
    assert.ok(physics.includes("'" + reason + "'"), 'physics.js says ' + reason);
    assert.equal(crashKind(reason), kind, reason);
  }
  for (const reason of ['Ran aground', 'Ran aground on a steep bank']) {
    assert.ok(ground.includes("'" + reason + "'"), 'ground-contact-model.js says ' + reason);
    assert.equal(crashKind(reason), 'aground', reason);
  }
});

test('a lighthouse, rocks or a building struck has a kind of its own, not the dock', () => {
  const view = readFileSync(new URL('../../js/core/landmark-view.js', import.meta.url), 'utf8');
  const cabins = readFileSync(new URL('../../js/core/cabin-view.js', import.meta.url), 'utf8');
  for (const what of ['the lighthouse', 'rocks', 'ice', 'the wreck', 'the cannery']) assert.ok(view.includes("'" + what + "'"), what);
  for (const what of ['a building', 'the logging camp', 'the research station', 'the fishing boat']) assert.ok(cabins.includes("'" + what + "'"), what);
  for (const reason of ['Struck the lighthouse', 'Wingtip struck rocks', 'Wing struck ice', 'Tail struck the wreck',
    'Struck the cannery', 'Struck a building', 'Wing struck the logging camp', 'Struck the research station']) {
    assert.equal(crashKind(reason), 'obstacle', reason);
  }
  assert.equal(crashKind('Struck the fishing boat'), 'boat');
  assert.equal(crashKind('Struck by lightning'), 'unknown');
  // flown into in the air: flying into the terrain; on the water: a collision
  const flying = analyseCrash('Struck the lighthouse', flight(10, () => ({ iasKt: 90, aglFt: 60 })), impactSample({ iasKt: 90 }), {});
  assert.notEqual(flying.cause, 'collision');
  assert.ok(flying.known);
  const taxiing = analyseCrash('Wing struck rocks', flight(10, () => ({ onWater: true, iasKt: 14, gsKt: 14, vsFpm: 0, aglFt: 0 })),
    impactSample({ onWater: true, gsKt: 14, iasKt: 14, vsFpm: 0 }), {});
  assert.equal(taxiing.cause, 'collision');
  assert.match(taxiing.heading, /rocks and buildings/);
});

test('a dock struck too fast is a collision with the dock', () => {
  const history = flight(10, () => ({ onWater: true, iasKt: 9, gsKt: 9, vsFpm: 0, aglFt: 0 }));
  const debrief = analyseCrash('Struck the dock', history, impactSample({ onWater: true, gsKt: 9, iasKt: 9, vsFpm: 0 }), {});
  assert.equal(debrief.cause, 'collision');
  assert.equal(debrief.heading, 'Why: too fast near the dock');
});

test('the limits agree with the flight log, the physics and the aircraft', () => {
  assert.equal(debriefConfig.SINK_SAFE_FPM, flightlogConfig.SINK_FIRM_FPM);
  assert.equal(debriefConfig.PITCH_SAFE_MIN_DEG, flightlogConfig.PITCH_FLAT_FREE_DEG);
  assert.equal(debriefConfig.PITCH_DIG_IN_DEG, flightlogConfig.PITCH_FLAT_WORST_DEG);
  assert.equal(debriefConfig.PITCH_ADVICE, flightlogConfig.PITCH_ADVICE);
  assert.equal(debriefConfig.BANK_SAFE_DEG, flightlogConfig.BANK_FREE_DEG);
  assert.equal(debriefConfig.BANK_WORST_DEG, flightlogConfig.BANK_WORST_DEG);
  assert.equal(debriefConfig.SPEED_SAFE_KT, flightlogConfig.SPEED_FREE_KT);
  assert.equal(debriefConfig.SPEED_WORST_KT, flightlogConfig.SPEED_WORST_KT);
  assert.equal(debriefConfig.TAILWIND_NOTABLE_KT, flightlogConfig.CROSSWIND_NOTABLE_KT);
  assert.equal(debriefConfig.MAX_TAKEOFF_MASS_KG, AIRCRAFT_MAX_TAKEOFF_MASS_KG);
  assert.equal(Math.round(4.2 * debriefConfig.MS_TO_FPM), debriefConfig.SINK_BREAK_FPM, 'physics: hard landing above 4.2 m/s');
  assert.equal(Math.floor(4.5 * debriefConfig.MS_TO_KT), debriefConfig.GROUNDING_SPEED_KT, 'physics: aground above 4.5 m/s');
  // the targets of the "At impact" panel
  assert.equal(debriefConfig.SINK_HARD_FPM, flightlogConfig.SINK_HARD_FPM);
  assert.equal(debriefConfig.PITCH_SAFE_MAX_DEG, flightlogConfig.PITCH_HIGH_FREE_DEG);
  assert.equal(debriefConfig.PITCH_HIGH_WORST_DEG, flightlogConfig.PITCH_HIGH_WORST_DEG);
  assert.equal(debriefConfig.DRIFT_SAFE_KT, flightlogConfig.DRIFT_FREE_KT);
  assert.equal(debriefConfig.DRIFT_WORST_KT, flightlogConfig.DRIFT_WORST_KT);
  assert.equal(flightlogConfig.PITCH_ADVICE, 'about ' + debriefConfig.PITCH_FLARE_DEG + '° nose-up');
  assert.equal(debriefConfig.BEST_GLIDE_KT, missionsConfig.DEADSTICK.BEST_GLIDE_KT, 'the glide speed the Dead stick mission tells');
  assert.equal(debriefConfig.FAIR_GLIDE_RATIO, missionsConfig.DEADSTICK.FAIR_GLIDE_RATIO);
});

test('the advice agrees with Landing school, the help text, the trim and the physics', () => {
  const { SPEEDS, CIRCUIT, HEIGHTS, AUTOPILOT, COACH } = schoolConfig;
  assert.equal(SPEEDS.APPROACH_KT, debriefConfig.APPROACH_SPEED_KT);
  assert.equal(AUTOPILOT.POWER_APPROACH, debriefConfig.APPROACH_POWER_SHARE);
  assert.ok(AUTOPILOT.POWER_FLARE <= debriefConfig.POWER_FLARE_SHARE, 'the instructor\'s flare power is fine by the debrief');
  assert.equal(SPEEDS.FLAPS_15_BELOW_KT, debriefConfig.FLAPS_15_BELOW_KT);
  assert.equal(SPEEDS.FLAPS_30_BELOW_KT, debriefConfig.FLAPS_30_BELOW_KT);
  assert.deepEqual([...SPEEDS.STALL_KT_BY_FLAPS], [...debriefConfig.STALL_KT_BY_FLAPS]);
  assert.equal(SPEEDS.STALL_MARGIN_KT, debriefConfig.STALL_MARGIN_KT);
  assert.ok(COACH.FAST_KT < debriefConfig.APPROACH_FAST_MARGIN_KT, 'the coach speaks up before the go-around gate');
  assert.equal(Math.round(CIRCUIT.HEIGHT_M * debriefConfig.M_TO_FT / 10) * 10, debriefConfig.FINAL_START_FT, 'set up at circuit height');
  const sinkFpm = SPEEDS.APPROACH_KT / debriefConfig.MS_TO_KT * Math.tan(CIRCUIT.GLIDE_DEG * Math.PI / 180) * debriefConfig.M_TO_FT * 60;
  assert.ok(Math.abs(sinkFpm - debriefConfig.APPROACH_SINK_FPM) < 25, 'the glide sinks about ' + sinkFpm + ' ft/min');
  assert.equal(Math.round(HEIGHTS.FLARE_M * debriefConfig.M_TO_FT / 10) * 10, debriefConfig.FLARE_HEIGHT_FT, 'Landing school flares below 6 m');
  const help = readFileSync(new URL('../../js/core/menu.js', import.meta.url), 'utf8');
  assert.ok(help.includes('Land at ' + debriefConfig.LANDING_SPEED_KT + ' kt with flaps 30'));
  const trim = readFileSync(new URL('../../js/core/trim-model.js', import.meta.url), 'utf8');
  assert.ok(trim.includes('stall + ' + debriefConfig.STALL_MARGIN_KT + ' kt'), 'the trim\'s slowest hands-off speed');
  const physics = readFileSync(new URL('../../js/core/physics.js', import.meta.url), 'utf8');
  assert.ok(physics.includes('aStall:' + debriefConfig.NOSE_HIGH_WORST_DEG + '*D2R'), 'the wing stalls at 15°');
  assert.ok(debriefConfig.STALL_KT_BY_FLAPS[2] + debriefConfig.STALL_MARGIN_KT <= debriefConfig.LANDING_SPEED_KT);
});

test('stall speeds follow the physics lift curve and the mass', () => {
  // physics.js PHY: S 23.2 m², CL0 0.28, CLa 4.9 per rad, stall at 15° less 1.2° per flap notch; flap lift 0.38 / 0.65
  const flapLift = [0, 0.38, 0.65];
  for (let notch = 0; notch < 3; notch++) {
    const clMax = 0.28 + flapLift[notch] + 4.9 * (15 - 1.2 * notch) * Math.PI / 180;
    const ms = Math.sqrt(2 * 1900 * 9.81 / (1.225 * 23.2 * clMax));
    assert.ok(Math.abs(ms * 1.944 - stallSpeedKt(notch, 1900)) < 0.6, 'notch ' + notch);
  }
  assert.ok(stallSpeedKt(0, 2400) > stallSpeedKt(0, 1900) + 5);
});

test('formats: thousands and ft/min to the nearest 10', () => {
  assert.equal(groupThousands(1150), '1,150');
  assert.equal(groupThousands(999), '999');
  assert.equal(groupThousands(1234567), '1,234,567');
  assert.equal(groupThousands(-2500), '-2,500');
  assert.equal(formatFpm(1147), '1,150');
  assert.equal(formatFpm(87), '87');
});

/* ---- the record ---- */

test('the record keeps the newest samples in preallocated slots', () => {
  const record = createFlightRecord(4);
  const slots = new Set();
  for (let i = 0; i < 10; i++) {
    const slot = record.next();
    slot.t = i;
    slots.add(slot);
  }
  assert.equal(slots.size, 4, 'four objects, reused');
  assert.equal(record.size(), 4);
  assert.deepEqual([0, 1, 2, 3].map(i => record.at(i).t), [6, 7, 8, 9]);
  assert.equal(record.newest().t, 9);
  const copies = record.toArray();
  assert.deepEqual(copies.map(sample => sample.t), [6, 7, 8, 9]);
  assert.ok(!slots.has(copies[0]), 'copies, not the slots');
});

test('the record drops samples after a rewound time and clears', () => {
  const record = createFlightRecord(8);
  for (let i = 0; i < 6; i++) record.next().t = i * 0.25;
  record.dropAfter(0.6);
  assert.deepEqual(record.toArray().map(sample => sample.t), [0, 0.25, 0.5]);
  assert.equal(sampleDue(record, 0.6, 0.25, 1e-6), false);
  assert.equal(sampleDue(record, 0.75, 0.25, 1e-6), true);
  record.clear();
  assert.equal(record.size(), 0);
  assert.equal(record.newest(), null);
  assert.equal(sampleDue(record, 5, 0.25, 1e-6), true);
});
