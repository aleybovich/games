// The wind feature in the running game: the setting, the wind the aircraft feels, the
// HUD read-out (its arrow turns with the nose; no message in the middle of the view) and the 'wind' service.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { flyTakeoff } from '../harness/flights.mjs';

const KT_PER_MS = 1.944;
const LIVE_TEXT = /^(Calm|(N|NE|E|SE|S|SW|W|NW) \d+ kt)$/;
const FORECAST_TEXT = /^(Calm|(N|NE|E|SE|S|SW|W|NW) \d+–\d+ kt)$/;

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

/** Page-side: picks a wind level by clicking its button in the Settings tab. */
function clickWindLevel(label) {
  const buttons = [...document.querySelectorAll('#settings [data-setting="wind"] .seg button')];
  buttons.find(button => button.textContent === label).click();
  return window.SeaplaneSim.service('wind').level();
}

/** Page-side: what the pilot sees of the wind. */
function readHud() {
  const chip = document.querySelector('#slot-top-center [data-widget="wind"]');
  const arrow = chip && chip.querySelector('.wind-arrow');
  const toast = document.getElementById('toast');
  return {
    chipShown: !!chip && chip.getBoundingClientRect().width > 0,
    text: chip && chip.querySelector('.wind-text').textContent,
    arrowShown: !!arrow && arrow.style.visibility !== 'hidden',
    arrowTransform: arrow && arrow.style.transform,
    // a wind message would be a toast now (there is no other message): there is none, the chip tells the wind
    windMessage: toast.classList.contains('on') && /wind|kt/i.test(toast.textContent) ? toast.textContent : null,
  };
}

/** Page-side: flies `seconds` at rest on the water and returns the wind speeds felt, in knots. */
function feelWind(seconds) {
  const sim = window.SeaplaneSim;
  const speeds = [];
  for (let t = 0; t < seconds; t += 0.5) {
    sim.debug.advance(0.5);
    speeds.push(Math.hypot(sim.plane.wind.x, sim.plane.wind.z) * 1.944);
  }
  return { speeds, vertical: sim.plane.wind.y, report: sim.service('wind').report() };
}

function speedOf(state) {
  return Math.hypot(state.wind[0], state.wind[2]) * KT_PER_MS;
}

test('Off is the default: still air, the core sampler untouched, no read-out', async () => {
  const found = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const row = document.querySelector('#settings [data-setting="wind"]');
    return {
      labels: [...row.querySelectorAll('.seg button')].map(button => button.textContent),
      pressed: [...row.querySelectorAll('.seg button')].map(button => button.getAttribute('aria-pressed')),
      level: sim.service('wind').level(),
      coreSampler: sim.env.wind === window.SeaplaneApi.calmWind,
    };
  });
  assert.deepEqual(found.labels, ['Off', 'Easy', 'Real']);
  assert.deepEqual(found.pressed, ['true', 'false', 'false']);
  assert.equal(found.level, 'off');
  assert.equal(found.coreSampler, true);

  await game.startTask('free', { seed: 5 });
  await game.advance(10);
  const state = await game.snapshot();
  assert.deepEqual(state.wind, [0, 0, 0]);
  const hud = await game.evaluate(readHud);
  assert.equal(hud.chipShown, false);
  assert.equal(hud.windMessage, null, 'no wind message when the wind is off');
  const service = await game.evaluate(() => {
    const wind = window.SeaplaneSim.service('wind');
    return { report: wind.report(), override: wind.override({ speedKt: 20, fromDeg: 0 }), sea: window.SeaplaneSim.env.sea };
  });
  assert.deepEqual(service.report, { speedKt: 0, fromDeg: 0, gustKt: 0, calm: true });
  assert.equal(service.override, false, 'an override is ignored when the level is off');
  assert.deepEqual(service.sea, { swellScale: 1, chop: 1, whitecaps: 0, windDirX: 0, windDirZ: 0 });
  assert.deepEqual((await game.snapshot()).wind, [0, 0, 0]);
});

test('Easy: a light, steady wind the pilot sees on the HUD chip, with no message in the middle of the view', async () => {
  assert.equal(await game.evaluate(clickWindLevel, 'Easy'), 'easy');
  await game.startTask('free', { seed: 5 });
  const start = await game.evaluate(readHud);
  assert.equal(start.windMessage, null, 'the chip tells the wind: no start-of-flight message');

  const felt = await game.evaluate(feelWind, 60);
  assert.ok(Math.max(...felt.speeds) <= 10, `strongest ${Math.max(...felt.speeds)} kt`);
  assert.ok(Math.max(...felt.speeds) > 0.5, 'there is some wind');
  assert.ok(felt.report.speedKt >= 0 && felt.report.speedKt <= 9, `mean ${felt.report.speedKt} kt`);
  assert.ok(felt.report.gustKt - felt.report.speedKt <= 2, 'small gusts');

  const hud = await game.evaluate(readHud);
  assert.equal(hud.chipShown, true);
  assert.match(hud.text, LIVE_TEXT);
  if (hud.text !== 'Calm') {
    const shownKt = Number(hud.text.match(/(\d+) kt/)[1]);
    const lastKt = felt.speeds[felt.speeds.length - 1];
    assert.ok(Math.abs(shownKt - lastKt) <= 2, `chip says ${shownKt} kt, the aircraft feels ${lastKt} kt`);
    assert.equal(hud.arrowShown, true);
    assert.match(hud.arrowTransform, /^rotate\(\d+deg\)$/);
  }
});

/**
 * Page-side: a steady wind from `fromDeg`, the aircraft put in level flight at 300 m on `headingDeg`; returns the
 * arrow's rotation after a few seconds, and how often the page was touched to turn it meanwhile.
 */
async function arrowOn([fromDeg, headingDeg]) {
  const sim = window.SeaplaneSim;
  sim.service('wind').override({ speedKt: 12, fromDeg });
  sim.debug.reset({ x: 0, z: 0, headingDeg, y: 300, speed: 50 });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.7 });
  sim.debug.advance(2);
  const arrow = document.querySelector('.wind-chip .wind-arrow');
  let writes = 0;
  const watch = new MutationObserver(records => { writes += records.length; });
  watch.observe(arrow, { attributes: true, attributeFilter: ['style'] });
  const { frames } = sim.debug.advance(3);
  await Promise.resolve();
  writes += watch.takeRecords().length;
  watch.disconnect();
  sim.debug.setControls(null);
  const turned = Number(arrow.style.transform.match(/rotate\((-?\d+)deg\)/)[1]);
  return { turned, heading: sim.plane.heading, writes, frames };
}

test('the arrow turns with the nose: up is a tailwind, down a headwind, sideways a crosswind; the page is touched only when it moved', async () => {
  assert.equal(await game.evaluate(clickWindLevel, 'Easy'), 'easy');
  await game.startTask('free', { seed: 5 });
  const offBy = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  // a wind from the east (090): blowing west
  const cases = [
    { heading: 270, want: 0, what: 'flying west: a tailwind, up' },
    { heading: 90, want: 180, what: 'flying east: a headwind, down' },
    { heading: 0, want: 270, what: 'flying north: from the right, pointing left' },
    { heading: 180, want: 90, what: 'flying south: from the left, pointing right' },
  ];
  for (const { heading, want, what } of cases) {
    const seen = await game.evaluate(arrowOn, [90, heading]);
    const expected = (want + heading - seen.heading + 360) % 360; // allow for the heading it has drifted to
    assert.ok(offBy(seen.turned, expected) <= 4, `${what}: arrow at ${seen.turned} deg, heading ${seen.heading.toFixed(1)}`);
    assert.ok(seen.writes * 4 < seen.frames, `${what}: turned on the page ${seen.writes} times in ${seen.frames} frames`);
  }
  await game.evaluate(() => window.SeaplaneSim.service('wind').clearOverride());
});

test('the conditions of a flight repeat for a seed and differ between seeds', async () => {
  const reportFor = async seed => {
    await game.startTask('free', { seed });
    return game.evaluate(() => window.SeaplaneSim.service('wind').report());
  };
  const first = await reportFor(11);
  const again = await reportFor(11);
  const other = await reportFor(12);
  assert.deepEqual(first, again);
  assert.notDeepEqual(first, other);
});

test('Real: a wider range across flights, and the HUD shows only the forecast', async () => {
  assert.equal(await game.evaluate(clickWindLevel, 'Real'), 'real');
  const flights = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const seen = [];
    for (let seed = 1; seed <= 24; seed++) {
      sim.debug.setTaskSeed(seed);
      await sim.startTask('free');
      sim.debug.advance(0.5);
      const wind = sim.service('wind');
      seen.push({
        report: wind.report(),
        forecast: wind.forecast(),
        chip: document.querySelector('.wind-chip .wind-text').textContent,
        message: document.getElementById('toast').classList.contains('on') ? document.getElementById('toast').textContent : null,
      });
    }
    return seen;
  });
  const means = flights.map(flight => flight.report.speedKt);
  assert.ok(Math.min(...means) < 2, `calmest flight ${Math.min(...means)} kt`);
  assert.ok(Math.max(...means) > 17 && Math.max(...means) <= 22, `windiest flight ${Math.max(...means)} kt`);
  assert.ok(means.some(kt => kt >= 10 && kt <= 16), 'a moderate day occurs');
  for (const flight of flights) {
    assert.match(flight.chip, FORECAST_TEXT);
    assert.equal(flight.chip, flight.forecast.text);
    assert.ok(!/wind|kt/i.test(flight.message || ''), `no start-of-flight wind message: ${flight.message}`);
    assert.ok(flight.report.speedKt >= flight.forecast.minKt - 1e-9 && flight.report.speedKt <= flight.forecast.maxKt);
    assert.ok(flight.report.gustKt <= 30);
  }
  assert.ok(flights.some(flight => flight.chip === 'Calm'));
});

test('Real: on a strong day the aircraft feels gusts and lulls within the range of the day', async () => {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => window.SeaplaneSim.service('wind').override({ speedKt: 20, fromDeg: 0, gustKt: 26 }));
  // four minutes: the gust pattern runs on the simulation clock, which earlier tests move on, and in two minutes
  // some stretches of it span barely 5 kt; in four every stretch spans more than 6
  const felt = await game.evaluate(feelWind, 240);
  assert.ok(Math.min(...felt.speeds) >= 14 - 0.01 && Math.max(...felt.speeds) <= 26 + 0.01);
  assert.ok(Math.max(...felt.speeds) - Math.min(...felt.speeds) > 5, 'gusts and lulls');
  const hud = await game.evaluate(readHud);
  assert.equal(hud.text, 'N 20–25 kt', 'the chip keeps showing the forecast, not the gusts');
});

test('the setting survives a reload', async () => {
  await game.reload();
  const found = await game.evaluate(() => ({
    level: window.SeaplaneSim.service('wind').level(),
    stored: localStorage.getItem('ff.set.wind'),
    pressed: [...document.querySelectorAll('#settings [data-setting="wind"] .seg button')]
      .map(button => button.getAttribute('aria-pressed')),
    windBeforeTheFirstFlight: window.SeaplaneSim.service('wind').report(),
  }));
  assert.equal(found.level, 'real');
  assert.equal(found.stored, '"real"');
  assert.deepEqual(found.pressed, ['false', 'false', 'true']);
  assert.equal(found.windBeforeTheFirstFlight.speedKt, 0, 'the air is still behind the menu until a flight starts');
});

test('switching to Off in the middle of a flight stops the wind and hides the read-out', async () => {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => window.SeaplaneSim.service('wind').override({ speedKt: 15, fromDeg: 90 }));
  await game.advance(2);
  assert.ok(speedOf(await game.snapshot()) > 14);
  assert.equal(await game.evaluate(clickWindLevel, 'Off'), 'off');
  await game.advance(1);
  assert.deepEqual((await game.snapshot()).wind, [0, 0, 0]);
  const after = await game.evaluate(() => ({
    coreSampler: window.SeaplaneSim.env.wind === window.SeaplaneApi.calmWind,
    chipHidden: document.querySelector('.wind-chip') === null,
    widgets: document.querySelectorAll('[data-widget]:not([data-widget="engine-switch"])').length, // the engine switch always shows
    report: window.SeaplaneSim.service('wind').report(),
  }));
  assert.equal(after.coreSampler, true);
  assert.equal(after.chipHidden, true);
  assert.equal(after.widgets, 0, 'the HUD slot is empty again');
  assert.equal(after.report.calm, true);
});

test('switching the wind on in the middle of a flight starts it and shows it on the chip, without a message', async () => {
  await game.evaluate(() => window.SeaplaneSim.ui.toast(null));
  assert.equal(await game.evaluate(clickWindLevel, 'Easy'), 'easy');
  await game.evaluate(() => window.SeaplaneSim.emit('menu:close'));
  await game.advance(1);
  const hud = await game.evaluate(readHud);
  assert.equal(hud.windMessage, null);
  assert.equal(hud.chipShown, true);
  assert.match(hud.text, LIVE_TEXT);
});

test('service: override, clearOverride, sampleAt and the wind:changed event', async () => {
  await game.startTask('free', { seed: 3 });
  const seen = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const wind = sim.service('wind');
    const events = [];
    const stop = sim.on('wind:changed', event => events.push({ reason: event.reason, level: event.level, kt: event.report.speedKt }));
    const rolled = wind.report();
    const accepted = wind.override({ speedKt: 12, fromDeg: 270, gustKt: 12 });
    const fixed = wind.report();
    const sample = wind.sampleAt({ x: 100, y: 3000, z: -200 }); // high above the terrain and its effects
    const reused = { x: 0, y: 0, z: 0 };
    const returned = wind.sampleAt(sim.plane.pos, reused);
    wind.clearOverride();
    const cleared = wind.report();
    const rerolled = wind.roll(() => 0.99);
    stop();
    return { rolled, accepted, fixed, sample, sameObject: returned === reused, cleared, rerolled, events, keys: Object.keys(wind).sort() };
  });
  assert.deepEqual(seen.keys, ['addWindsock', 'clearOverride', 'forecast', 'level', 'override', 'report', 'roll', 'sampleAt', 'waves', 'windsocks']);
  assert.equal(seen.accepted, true);
  assert.deepEqual(seen.fixed, { speedKt: 12, fromDeg: 270, gustKt: 12, calm: false });
  assert.ok(Math.abs(seen.sample.x - 12 / KT_PER_MS) < 1e-6 && Math.abs(seen.sample.z) < 1e-6, JSON.stringify(seen.sample));
  assert.ok(Math.abs(seen.sample.y) < 0.01, `vertical ${seen.sample.y} m/s`);
  assert.equal(seen.sameObject, true);
  assert.deepEqual(seen.cleared, seen.rolled);
  assert.ok(seen.rerolled.speedKt > 7 && seen.rerolled.speedKt <= 8, 'roll(rand) uses the given random source');
  assert.deepEqual(seen.events.map(event => event.reason), ['override', 'override', 'roll']);
  assert.ok(seen.events.every(event => event.level === 'easy'));
});

test('an override ends with the task that had it', async () => {
  await game.startTask('free', { seed: 3 });
  await game.evaluate(() => window.SeaplaneSim.service('wind').override({ speedKt: 20, fromDeg: 0 }));
  await game.startTask('free', { seed: 3 });
  const report = await game.evaluate(() => window.SeaplaneSim.service('wind').report());
  assert.ok(report.speedKt <= 8, `back to the rolled wind: ${report.speedKt} kt`);
});

/** Page-side: surveys a 16 km square of the world in a steady 20 kt west wind. */
function surveyTerrainEffects() {
  const sim = window.SeaplaneSim;
  const wind = sim.service('wind');
  wind.override({ speedKt: 20, fromDeg: 270 });
  const out = { x: 0, y: 0, z: 0 };
  const speedKtAt = (x, y, z) => Math.hypot(wind.sampleAt({ x, y, z }, out).x, out.z) * 1.944;
  const survey = { lee: null, open: null, strongestLift: 0, strongestSink: 0, verticalOnWater: 0 };
  for (let x = -8000; x <= 8000; x += 400) {
    for (let z = -8000; z <= 8000; z += 400) {
      const ground = sim.world.heightAt(x, z);
      if (ground < -2) {
        const kt = speedKtAt(x, 2, z);
        survey.verticalOnWater = Math.max(survey.verticalOnWater, Math.abs(out.y));
        if (kt < 8 && !survey.lee) survey.lee = { x, z, kt, aloftKt: speedKtAt(x, 400, z) };
        if (kt > 19.5 && !survey.open) survey.open = { x, z, kt };
      }
      const vertical = wind.sampleAt({ x, y: Math.max(0, ground) + 150, z }, out).y;
      survey.strongestLift = Math.max(survey.strongestLift, vertical);
      survey.strongestSink = Math.min(survey.strongestSink, vertical);
    }
  }
  return survey;
}

test('terrain: calm water in the lee of land, full wind on open water, lift and sink around the ridges', async () => {
  assert.equal(await game.evaluate(clickWindLevel, 'Real'), 'real');
  await game.startTask('free', { seed: 1 });
  const survey = await game.evaluate(surveyTerrainEffects);
  assert.ok(survey.lee, 'there is sheltered water somewhere');
  assert.ok(survey.open, 'and open water with the full wind');
  assert.ok(survey.lee.aloftKt > 17, `400 m above the sheltered water the wind is back: ${survey.lee.aloftKt} kt`);
  assert.ok(survey.strongestLift > 1 && survey.strongestLift < 5, `lift up to ${survey.strongestLift} m/s`);
  assert.ok(survey.strongestSink < -1 && survey.strongestSink > -6, `sink down to ${survey.strongestSink} m/s`);
  assert.ok(survey.verticalOnWater < 0.15, `next to no vertical wind at the water surface: ${survey.verticalOnWater} m/s`);

  // the aircraft, sitting in that lee, feels what the survey found
  const felt = await game.evaluate(lee => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: lee.x, z: lee.z, headingDeg: 270 });
    sim.debug.advance(2);
    return Math.hypot(sim.plane.wind.x, sim.plane.wind.z) * 1.944;
  }, survey.lee);
  assert.ok(Math.abs(felt - survey.lee.kt) < 2, `aircraft feels ${felt} kt, the survey said ${survey.lee.kt} kt`);

  // Easy has the same shelter but milder lift and sink
  assert.equal(await game.evaluate(clickWindLevel, 'Easy'), 'easy');
  const easy = await game.evaluate(surveyTerrainEffects);
  assert.ok(Math.abs(easy.lee.kt - survey.lee.kt) < 1e-6, 'shelter is the same in Easy');
  assert.ok(Math.abs(easy.strongestLift - survey.strongestLift * 0.4) < 1e-6, `Easy lift ${easy.strongestLift} m/s`);
});

test('taking off into a 15 kt wind is clearly shorter than taking off downwind', async () => {
  const runWith = async fromDeg => {
    await game.startTask('free', { seed: 1 });
    await game.evaluate(from => {
      const sim = window.SeaplaneSim;
      resetPlane(0, 0, 0); /* global resetPlane */ // the middle of the bay, the nose north, as a start there used to
      sim.service('wind').override({ speedKt: 15, fromDeg: from });
    }, fromDeg);
    return game.evaluate(flyTakeoff, 150);
  };
  const intoWind = await runWith(0);
  const downwind = await runWith(180);
  assert.ok(intoWind && downwind, 'took off both ways');
  assert.ok(intoWind.runM < downwind.runM * 0.6, `into wind ${intoWind.runM} m, downwind ${downwind.runM} m`);
  assert.ok(intoWind.gs < intoWind.ias - 6 && downwind.gs > downwind.ias + 6, 'ground speed shows the wind');
});

test('no errors were logged', () => game.assertNoErrors());
