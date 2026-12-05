// The atmosphere feature in the running game: the three settings, the clock, the weather and
// its blends, what fog does to the picture, overrides, rewind and the 'atmosphere' service.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { prepareLook, placeView, samplePicture } from '../harness/look-presets.mjs';

const CLOUD_CLOCK_S = 100;
const LOW_VIEW = { x: 0, z: 0, headingDeg: 300, y: 25, speed: 45 }; // low over the water, shores all round

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

/** Page-side: presses a button of a setting in the Settings tab; [settingId, label]. */
function clickSetting([id, label]) {
  const buttons = [...document.querySelectorAll(`#settings [data-setting="${id}"] .seg button`)];
  buttons.find(button => button.textContent === label).click();
}

/** Page-side: what the service and sim.env say now. */
function readAtmosphere() {
  const sim = window.SeaplaneSim;
  const service = sim.service('atmosphere');
  const chip = document.querySelector('#slot-top-center [data-widget="clock"]');
  return {
    time: service.time(),
    rate: service.rate(),
    weather: service.weather(),
    changing: service.weatherChanging(),
    daylight: service.daylight(),
    phase: service.phase(),
    minutesToDark: service.minutesToDark(),
    visibility: service.visibility(),
    overridden: service.overridden(),
    sky: JSON.parse(JSON.stringify(sim.env.sky)),
    fog: JSON.parse(JSON.stringify(sim.env.fog)),
    clock: chip ? chip.querySelector('.clock-text').textContent : null,
  };
}

/** Page-side: collects the feature's events in window.__atmosphereEvents from now on. */
function recordEvents() {
  const sim = window.SeaplaneSim;
  window.__atmosphereEvents = [];
  if (window.__atmosphereStop) window.__atmosphereStop();
  const stopTime = sim.on('time:changed', event => window.__atmosphereEvents.push(Object.assign({ name: 'time:changed' }, event)));
  const stopWeather = sim.on('weather:changed', event => window.__atmosphereEvents.push(Object.assign({ name: 'weather:changed' }, event)));
  window.__atmosphereStop = () => {
    stopTime();
    stopWeather();
  };
}

function takeEvents() {
  return window.__atmosphereEvents.splice(0);
}

/** Page-side: back to the default settings, no override, the default weather in force at once. */
function restoreDefaults() {
  const sim = window.SeaplaneSim;
  const press = (id, label) => {
    const buttons = [...document.querySelectorAll(`#settings [data-setting="${id}"] .seg button`)];
    buttons.find(button => button.textContent === label).click();
  };
  sim.service('atmosphere').clearOverride();
  press('time', 'Midday');
  press('daylength', '1 h');
  press('weather', 'Clear');
  // a setting that already had its default was not "changed": put the clock and the sky back by hand
  sim.service('atmosphere').setTime(12);
  sim.service('atmosphere').setRate(0);
  sim.service('atmosphere').setWeather('fog', { seconds: 0 });
  sim.service('atmosphere').setWeather('clear', { seconds: 0 });
}

function near(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} is not within ${tolerance} of ${expected}`);
}

function spreadOf(picture) {
  const mean = picture.rgb.reduce((sum, v) => sum + v, 0) / picture.rgb.length;
  return Math.sqrt(picture.rgb.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / picture.rgb.length);
}

function pictureDifference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.rgb.length; i++) sum += Math.abs(a.rgb[i] - b.rgb[i]);
  return sum / a.rgb.length;
}

test('the defaults are Midday and Clear: the core\'s own sky, untouched, and it stays untouched', async () => {
  const found = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const rowOf = id => document.querySelector(`#settings [data-setting="${id}"]`);
    const labels = id => [...rowOf(id).querySelectorAll('.seg button')].map(button => button.textContent);
    const pressed = id => [...rowOf(id).querySelectorAll('.seg button')].find(button => button.getAttribute('aria-pressed') === 'true').textContent;
    const fresh = window.SeaplaneApi.createEnv();
    fresh.fog.density = 0.00022; // Fast graphics
    return {
      timeLabels: labels('time'),
      weatherLabels: labels('weather'),
      dayLabels: labels('daylength'),
      pressed: [pressed('time'), pressed('daylength'), pressed('weather')],
      dayLengthShown: rowOf('daylength').getBoundingClientRect().height > 0,
      sky: JSON.stringify(sim.env.sky) === JSON.stringify(fresh.sky),
      fog: JSON.stringify(sim.env.fog) === JSON.stringify(fresh.fog),
    };
  });
  assert.deepEqual(found.timeLabels, ['Morning', 'Midday', 'Golden', 'Dusk', 'Night', 'Cycle']);
  assert.deepEqual(found.weatherLabels, ['Clear', 'Haze', 'Overcast', 'Fog', 'Changing']);
  assert.deepEqual(found.dayLabels, ['30 min', '1 h', '3 h']);
  assert.deepEqual(found.pressed, ['Midday', '1 h', 'Clear']);
  assert.equal(found.dayLengthShown, false, 'no Day length row without a cycle');
  assert.equal(found.sky, true, 'sim.env.sky is exactly the core default');
  assert.equal(found.fog, true, 'sim.env.fog is exactly the core default');

  const state = await game.evaluate(readAtmosphere);
  assert.equal(state.time, 12);
  assert.equal(state.rate, 0);
  assert.equal(state.weather, 'clear');
  assert.equal(state.daylight, 1);
  assert.equal(state.phase, 'day');
  assert.equal(state.minutesToDark, Infinity);
  assert.ok(state.visibility > 10000);
  assert.equal(state.clock, null, 'no clock on the HUD while the time stands');

  // nothing is written while nothing changes: whatever else sets sim.env (tests, the look book) keeps it
  await game.startTask('free', { seed: 1 });
  const kept = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const before = sim.env.sky.zenithColor.r;
    sim.env.sky.zenithColor.r = 0.123;
    sim.debug.advance(3);
    const during = sim.env.sky.zenithColor.r;
    sim.env.sky.zenithColor.r = before;
    return during;
  });
  assert.equal(kept, 0.123);
  game.assertNoErrors();
});

test('Time of day puts the sun where the choice says and lights the lamps at dusk', async () => {
  await game.evaluate(recordEvents);
  const seen = {};
  for (const label of ['Morning', 'Golden', 'Dusk', 'Night', 'Midday']) {
    await game.evaluate(clickSetting, ['time', label]);
    seen[label] = await game.evaluate(readAtmosphere);
  }
  const events = await game.evaluate(takeEvents);
  assert.deepEqual(events.map(event => event.phase), ['morning', 'golden', 'dusk', 'night', 'day']);
  assert.ok(events.every(event => event.name === 'time:changed' && event.reason === 'setting'));
  assert.equal(events[2].hours, 18.5);
  assert.equal(events[2].daylight, seen.Dusk.daylight);

  assert.ok(seen.Morning.sky.sunDir.x > 0 && seen.Morning.sky.sunDir.y > 0.2, 'a morning sun in the east');
  assert.ok(seen.Golden.sky.sunDir.x < 0 && seen.Golden.sky.sunDir.y < 0.2, 'a low sun in the west');
  assert.ok(seen.Golden.sky.horizonGlow > 0.3);
  near(seen.Dusk.sky.sunDir.y, 0, 0.02, 'the sun on the horizon');
  assert.ok(seen.Dusk.daylight < 0.5 && seen.Dusk.sky.daylight === seen.Dusk.daylight, 'dusk: windows and boat lights come on');
  assert.ok(seen.Dusk.sky.sunLightIntensity < seen.Golden.sky.sunLightIntensity);
  assert.equal(seen.Night.daylight, 0);
  assert.ok(seen.Night.sky.sunDir.y > 0.15, 'the moon is up');
  assert.ok(seen.Night.sky.sunLightIntensity > 0.4 && seen.Night.sky.ambient > 0.15, 'night is lit: never pitch black');
  assert.equal(seen.Night.minutesToDark, 0);
  assert.equal(seen.Midday.sky.daylight, 1);
  assert.equal(seen.Midday.sky.zenithColor.b, 0.42, 'back at the core default sky');
  game.assertNoErrors();
});

test('Cycle runs the clock while flying, shows it on the HUD and follows Day length', async () => {
  await game.evaluate(clickSetting, ['time', 'Cycle']);
  await game.startTask('free', { seed: 1 });
  const start = await game.evaluate(readAtmosphere);
  assert.equal(start.time, 12, 'a first cycle starts from the default picture');
  assert.equal(start.rate, 24);
  assert.equal(start.clock, '12:00');
  near(start.minutesToDark, (19.22 - 12) * 60 / 24, 0.2, 'minutes of flying until dark');

  await game.advance(150);
  const later = await game.evaluate(readAtmosphere);
  near(later.time, 13, 0.001, 'an hour in 150 s at a day per hour');
  assert.equal(later.clock, '13:00');
  assert.ok(later.sky.sunDir.y < start.sky.sunDir.y, 'the sun has moved on');
  assert.ok(later.minutesToDark < start.minutesToDark);

  const rowShown = await game.evaluate(() => document.querySelector('#settings [data-setting="daylength"]').style.display !== 'none');
  assert.equal(rowShown, true, 'Day length shows with the cycle');
  await game.evaluate(clickSetting, ['daylength', '30 min']);
  assert.equal((await game.evaluate(readAtmosphere)).rate, 48);

  // the day stands still behind the menu
  const paused = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.ui.openMenu('settings');
    const before = sim.service('atmosphere').time();
    sim.debug.advance(5);
    const during = sim.service('atmosphere').time();
    sim.ui.closeMenu();
    return { before, during };
  });
  assert.equal(paused.during, paused.before);
  game.assertNoErrors();
});

test('a cycle goes through dusk and a moonlit night without a jump, the night faster', async () => {
  await game.evaluate(recordEvents);
  const run = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('atmosphere');
    service.setTime(14);
    service.setRate(3600); // an hour a second
    const samples = [];
    let before = null;
    let worst = 0;
    const read = () => [sim.env.sky.zenithColor.b, sim.env.sky.horizonColor.r, sim.env.sky.ambient, sim.env.fog.color.g, sim.env.sky.daylight];
    for (let i = 0; i < 16 * 20; i++) {
      sim.debug.advance(0.05);
      const now = read();
      if (before) now.forEach((value, k) => { worst = Math.max(worst, Math.abs(value - before[k])); });
      before = now;
      samples.push({ time: service.time(), daylight: sim.env.sky.daylight, sunY: sim.env.sky.sunDir.y, light: sim.env.sky.sunLightIntensity });
    }
    return { samples, worst };
  });
  const events = (await game.evaluate(takeEvents)).filter(event => event.reason === 'phase');
  assert.deepEqual(events.map(event => event.phase).slice(0, 6), ['golden', 'dusk', 'night', 'dawn', 'morning', 'day']);
  assert.ok(run.worst < 0.05, `the sky moves in small steps (largest ${run.worst})`);
  const night = run.samples.filter(sample => sample.daylight === 0);
  assert.ok(night.length > 10, 'there is a night');
  assert.ok(night.some(sample => sample.sunY > 0.2 && sample.light > 0.6), 'with a moon in it');
  // 14:00 to 04:00 took less than the 14 s it would at one speed
  const backToMorning = run.samples.findIndex(sample => sample.time > 4 && sample.time < 12);
  assert.ok(backToMorning > 0 && backToMorning * 0.05 < 11, `the night went by in ${(backToMorning * 0.05).toFixed(1)} s`);
  game.assertNoErrors();
});

test('the time of a cycle and the settings survive a reload', async () => {
  const before = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.service('atmosphere').setRate(48);
    sim.service('atmosphere').setTime(15.25);
    sim.ui.openMenu('settings'); // saves, as leaving a flight does
    return sim.service('atmosphere').time();
  });
  await game.evaluate(clickSetting, ['weather', 'Haze']);
  await game.reload();
  const after = await game.evaluate(readAtmosphere);
  near(after.time, before, 1e-9, 'the clock');
  assert.equal(after.rate, 48, 'Cycle at 30 min');
  assert.equal(after.weather, 'haze');
  assert.ok(after.fog.density > 0.0006, 'the haze is there from the first frame');
  await game.evaluate(restoreDefaults);
  const restored = await game.evaluate(readAtmosphere);
  assert.equal(restored.time, 12);
  assert.equal(restored.rate, 0);
  assert.equal(restored.fog.density, 0.00022);
  game.assertNoErrors();
});

test('a weather chosen in the menu blends in: no pop, then exactly that weather', async () => {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(recordEvents);
  await game.evaluate(clickSetting, ['weather', 'Fog']);
  const first = await game.evaluate(readAtmosphere);
  assert.equal(first.weather, 'fog');
  assert.equal(first.changing, true);
  assert.ok(first.fog.density < 0.0005, 'the fog is not there yet');
  const densities = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const list = [];
    for (let i = 0; i < 40; i++) {
      sim.debug.advance(0.1);
      list.push(sim.env.fog.density);
    }
    return list;
  });
  for (let i = 1; i < densities.length; i++) {
    assert.ok(densities[i] >= densities[i - 1], 'the fog only thickens');
    assert.ok(densities[i] - densities[i - 1] < 0.0005, 'in small steps');
  }
  const settled = await game.evaluate(readAtmosphere);
  assert.equal(settled.changing, false);
  near(settled.fog.density, 0.00022 + 0.0048, 1e-9, 'fog on top of the day\'s haze');
  near(settled.fog.heightFalloff, 1 / 55, 1e-9, 'a low bank');
  assert.ok(settled.visibility > 400 && settled.visibility < 900, `sight on the water ${settled.visibility.toFixed(0)} m`);
  const events = await game.evaluate(takeEvents);
  assert.deepEqual(events.map(event => [event.name, event.weather, event.previous, event.reason]), [['weather:changed', 'fog', 'clear', 'setting']]);

  const above = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 0, z: 0, headingDeg: 0, y: 400, speed: 45 });
    return sim.service('atmosphere').visibility();
  });
  assert.ok(above > 20000, 'above the bank the air is clear');

  for (const [label, check] of [
    ['Overcast', state => state.sky.cloudCover > 0.9 && state.sky.daylight < 1],
    ['Haze', state => state.fog.density > 0.0006 && state.fog.density < 0.001],
    ['Clear', state => state.fog.density === 0.00022 && state.sky.cloudCover === 0.5 && state.sky.zenithColor.b === 0.42],
  ]) {
    await game.evaluate(clickSetting, ['weather', label]);
    await game.advance(3);
    const state = await game.evaluate(readAtmosphere);
    assert.equal(state.changing, false);
    assert.ok(check(state), `${label} is in force`);
  }
  game.assertNoErrors();
});

test('fog takes the distance out of the picture and leaves the nav map working', async () => {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(prepareLook);
  await game.evaluate(placeView, LOW_VIEW);
  const clear = await game.evaluate(samplePicture, CLOUD_CLOCK_S);
  await game.evaluate(() => window.SeaplaneSim.service('atmosphere').setWeather('fog', { seconds: 0 }));
  const fog = await game.evaluate(samplePicture, CLOUD_CLOCK_S);
  await game.evaluate(() => window.SeaplaneSim.service('atmosphere').setWeather('haze', { seconds: 0 }));
  const haze = await game.evaluate(samplePicture, CLOUD_CLOCK_S);
  assert.ok(pictureDifference(clear, fog) > 8, `fog changes the picture (${pictureDifference(clear, fog).toFixed(1)})`);
  assert.ok(spreadOf(fog) < spreadOf(clear) * 0.75, `fog flattens the picture (${spreadOf(fog).toFixed(1)} against ${spreadOf(clear).toFixed(1)})`);
  assert.ok(pictureDifference(clear, haze) > 2.5, 'haze shows too');
  assert.ok(pictureDifference(clear, haze) < pictureDifference(clear, fog), 'and less than fog');
  const fogMean = fog.rgb.reduce((sum, v) => sum + v, 0) / fog.rgb.length;
  assert.ok(fogMean > 60 && fogMean < 215, `fog is neither a black nor a white screen (mean ${fogMean.toFixed(0)})`);

  const map = await game.evaluate(() => {
    const canvas = document.querySelector('.nav canvas');
    const box = canvas.getBoundingClientRect();
    return { shown: box.width > 50 && box.height > 50 };
  });
  assert.equal(map.shown, true, 'the nav map is still there');
  await game.evaluate(restoreDefaults);
  game.assertNoErrors();
});

test('the service sets time, rate and weather, and refuses nonsense', async () => {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(recordEvents);
  const result = await game.evaluate(() => {
    const service = window.SeaplaneSim.service('atmosphere');
    return {
      badTime: service.setTime('noon'),
      badWeather: service.setWeather('snow'),
      badRate: service.setRate(NaN),
      time: service.setTime(30.5) && service.time(),
      rate: service.setRate(-4) && service.rate(),
      weather: service.setWeather('overcast') && service.weather(),
      changing: service.weatherChanging(),
    };
  });
  assert.deepEqual(result, { badTime: false, badWeather: false, badRate: false, time: 6.5, rate: 0, weather: 'overcast', changing: true });
  const events = await game.evaluate(takeEvents);
  assert.deepEqual(events.map(event => [event.name, event.reason]), [['time:changed', 'set'], ['weather:changed', 'set']]);
  assert.equal(events[1].seconds, 20);
  await game.advance(21);
  assert.equal((await game.evaluate(readAtmosphere)).changing, false);
  await game.evaluate(restoreDefaults);
  game.assertNoErrors();
});

test('an override fixes the look for a mission and ends with the task', async () => {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(recordEvents);
  await game.evaluate(() => window.SeaplaneSim.service('atmosphere').override({ time: 18.5, weather: 'fog' }));
  const during = await game.evaluate(readAtmosphere);
  assert.equal(during.overridden, true);
  assert.equal(during.time, 18.5);
  assert.equal(during.rate, 0);
  assert.equal(during.weather, 'fog');
  assert.equal(during.changing, false, 'a mission starts in its weather');
  assert.ok(during.fog.density > 0.004 && during.sky.daylight < 0.5);
  const settings = await game.evaluate(() => [window.SeaplaneSim.ui.getSetting('time'), window.SeaplaneSim.ui.getSetting('weather')]);
  assert.deepEqual(settings, ['midday', 'clear'], 'the settings are not touched');

  // what is set meanwhile waits behind the override
  await game.evaluate(() => window.SeaplaneSim.service('atmosphere').setTime(9));
  assert.equal((await game.evaluate(readAtmosphere)).time, 18.5);

  await game.startTask('free', { seed: 1 }); // ends the task that had the override
  const afterwards = await game.evaluate(readAtmosphere);
  assert.equal(afterwards.overridden, false);
  assert.equal(afterwards.time, 9);
  assert.equal(afterwards.weather, 'clear');
  const events = await game.evaluate(takeEvents);
  assert.deepEqual(events.filter(event => event.reason === 'override').map(event => [event.name, event.weather || event.hours]), [
    ['weather:changed', 'fog'], ['time:changed', 18.5], ['weather:changed', 'clear'], ['time:changed', 9],
  ]);

  // an override without a time lets the day run on and hands the clock back where it got to
  const handedBack = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('atmosphere');
    service.setRate(3600);
    service.override({ weather: 'haze' });
    sim.debug.advance(1);
    service.clearOverride();
    const time = service.time();
    service.setRate(0);
    return time;
  });
  near(handedBack, 10, 0.001, 'the clock went on under the override');
  await game.evaluate(restoreDefaults);
  game.assertNoErrors();
});

test('Changing rolls a weather per flight, the same for the same seed, and lets it drift', async () => {
  await game.evaluate(clickSetting, ['weather', 'Changing']);
  const rolled = [];
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 1]) {
    await game.startTask('free', { seed });
    rolled.push((await game.evaluate(readAtmosphere)).weather);
  }
  assert.equal(rolled[8], rolled[0], 'the same seed gives the same weather');
  assert.ok(new Set(rolled).size > 1, `different flights get different weather (${rolled.join(', ')})`);

  await game.evaluate(recordEvents);
  const first = (await game.evaluate(readAtmosphere)).weather;
  await game.advance(430); // longer than any weather stays
  const events = (await game.evaluate(takeEvents)).filter(event => event.name === 'weather:changed');
  assert.ok(events.length >= 1, 'the weather has turned');
  assert.equal(events[0].previous, first);
  assert.equal(events[0].reason, 'changing');
  assert.ok(events[0].seconds >= 60, 'slowly');
  const toast = await game.evaluate(() => document.getElementById('toast').textContent);
  assert.ok(toast.length > 5, 'the pilot is told');
  await game.evaluate(restoreDefaults);
  game.assertNoErrors();
});

test('a rewind takes the clock back with the flight', async () => {
  await game.startTask('free', { seed: 1 });
  const times = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('atmosphere');
    service.setRate(60);
    sim.debug.advance(40);
    const before = service.time();
    const rewound = sim.rewind(30);
    sim.debug.advance(0.1);
    const after = service.time();
    service.setRate(0);
    return { before, after, seconds: rewound && rewound.seconds };
  });
  near(times.before, 12 + 40 / 60, 0.001, 'forty game minutes on');
  near(times.before - times.after, times.seconds / 60, 0.02, 'and back by the rewind');
  await game.evaluate(restoreDefaults);
  game.assertNoErrors();
});

test('the settings rows fit the menu on a phone and the clock chip fits the top bar', async () => {
  await game.evaluate(clickSetting, ['time', 'Cycle']);
  await game.setSize('phone');
  await game.startTask('free', { seed: 1 });
  const hud = await game.evaluate(() => {
    const chip = document.querySelector('#slot-top-center [data-widget="clock"]').getBoundingClientRect();
    const map = document.querySelector('.nav').getBoundingClientRect();
    return { chipRight: chip.right, chipWidth: chip.width, mapLeft: map.left };
  });
  assert.ok(hud.chipWidth > 40 && hud.chipRight < hud.mapLeft, 'the clock sits left of the nav map');
  const rows = await game.evaluate(() => {
    window.SeaplaneSim.ui.openMenu('settings');
    const pane = document.getElementById('settings').getBoundingClientRect();
    return ['time', 'daylength', 'weather'].map(id => {
      const row = document.querySelector(`#settings [data-setting="${id}"]`);
      const seg = row.querySelector('.seg').getBoundingClientRect();
      const label = row.querySelector('.lab').getBoundingClientRect();
      const sameLine = Math.abs((label.top + label.bottom) / 2 - (seg.top + seg.bottom) / 2) < 10;
      return { id, fits: seg.left >= pane.left - 1 && seg.right <= pane.right + 1, sameLine };
    });
  });
  for (const row of rows) {
    assert.ok(row.fits, `${row.id} fits the pane`);
    assert.ok(row.sameLine, `${row.id}: label and buttons share a line`);
  }
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  await game.setSize('desktop');
  await game.evaluate(restoreDefaults);
  game.assertNoErrors();
});
