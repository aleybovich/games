// The pilot's engine switch (js/features/aircraft): STOP / START on the HUD and the I key, and the
// "Engine at start" setting (Off: a flight starts with the engine off). The harness pins the setting to
// Running for every other test; here it is switched in the menu. And the engine's sound: a stopped engine goes
// quiet also while the flight is paused behind the menu or a board (the Sea Eagle's twin turboprop and the Beaver).
import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { Game, launchGame } from '../harness/game.mjs';

let game;
before(async () => {
  game = await launchGame();
});
afterEach(async () => {
  await game.evaluate(setStart, 'running');
});
after(() => game && game.close());

/** Page-side: clicks the Engine at start setting ('off' | 'running'). */
function setStart(value) {
  const row = document.querySelector('#settings [data-setting="engineStart"]');
  row.querySelectorAll('.seg button')[value === 'off' ? 0 : 1].click();
  return row.querySelector('.seg button[aria-pressed="true"], .seg button.on')?.textContent || null;
}

/** Page-side: the engine, the lever and the switch as shown. */
function readEngine() {
  const sim = window.SeaplaneSim;
  const button = document.getElementById('b-eng');
  return {
    running: sim.aircraft.engine.running,
    reason: sim.service('aircraft').engine().reason,
    throttle: sim.debug.snapshot().throttle,
    label: button ? document.getElementById('h-eng').textContent : null,
    visible: !!button && button.offsetParent !== null,
  };
}

const press = () => game.evaluate(() => document.getElementById('b-eng').click());

/** Page-side: the toast shown now (null when none). The switch and the HUD's engine box tell the engine's state: no message does. */
function shownToast() {
  const toast = document.getElementById('toast');
  return toast.classList.contains('on') ? toast.textContent : null;
}

test('the setting is in the menu, Off by default for a player (the harness pins Running)', async () => {
  const row = await game.evaluate(() => {
    const element = document.querySelector('#settings [data-setting="engineStart"]');
    return { label: element.querySelector('.lab').textContent, options: [...element.querySelectorAll('.seg button')].map(b => b.textContent) };
  });
  assert.deepEqual(row, { label: 'Engine at start', options: ['Off', 'Running'] });
});

test('Engine at start Off: a new flight starts with the engine off and the switch reads START', async () => {
  await game.evaluate(setStart, 'off');
  await game.startTask('free', { seed: 1 });
  await game.advance(0.5);
  const cold = await game.evaluate(readEngine);
  assert.equal(cold.running, false);
  assert.equal(cold.reason, 'pilot');
  assert.equal(cold.label, 'START');
  assert.equal(cold.visible, true);

  // the lever does nothing while it is off
  await game.evaluate(() => window.SeaplaneSim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 1 }));
  await game.advance(3);
  assert.ok(await game.evaluate(() => window.SeaplaneSim.plane.groundSpeed) < 0.5, 'no thrust with the engine off');

  // START: running, at idle, the switch reads STOP (the pilot's lever is left where it was pushed)
  await game.evaluate(() => window.SeaplaneSim.debug.setControls(null));
  await game.evaluate(() => window.SeaplaneSim.ui.toast(null)); // the start's hint, still up in real time
  await press();
  await game.advance(0.2);
  const started = await game.evaluate(readEngine);
  assert.equal(started.running, true);
  assert.equal(started.throttle, 0, 'starts at idle whatever the lever was');
  assert.equal(started.label, 'STOP');
  assert.equal(await game.evaluate(shownToast), null, 'no "Engine running" message');
});

test('STOP kills the engine in flight (not just idle), START brings it back at idle', async () => {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => window.SeaplaneSim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.8 }));
  await game.advance(2);
  assert.equal((await game.evaluate(readEngine)).label, 'STOP');
  await game.evaluate(() => window.SeaplaneSim.ui.toast(null)); // an earlier toast, still up in real time
  await press();
  await game.advance(2);
  const off = await game.evaluate(readEngine);
  assert.equal(off.running, false);
  assert.equal(off.reason, 'pilot');
  assert.equal(off.label, 'START');
  assert.ok(await game.evaluate(() => window.SeaplaneSim.plane.rpm) < 0.12, 'the propeller winds down below idle');
  assert.equal(await game.evaluate(shownToast), null, 'no "Engine off" message');

  // the lever goes to idle and stays there until START: W does not move it, and says why
  await game.evaluate(() => window.SeaplaneSim.debug.setControls(null));
  await game.advance(0.2);
  assert.equal((await game.evaluate(readEngine)).throttle, 0, 'the lever is at idle');
  await game.page.keyboard.down('KeyW');
  await game.advance(1);
  await game.page.keyboard.up('KeyW');
  assert.equal((await game.evaluate(readEngine)).throttle, 0, 'no power while the engine is off');
  assert.match(await game.evaluate(() => document.body.textContent), /press START/);

  // the I key works too
  await game.page.keyboard.press('KeyI');
  await game.advance(0.2);
  const on = await game.evaluate(readEngine);
  assert.equal(on.running, true);
  assert.equal(on.throttle, 0);
  assert.equal(on.label, 'STOP');
});

test('an engine out of the pilot’s hands (a failure) is not started by START', async () => {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => window.SeaplaneSim.service('aircraft').failEngine({ reason: 'failure' }));
  await game.advance(0.2);
  assert.equal((await game.evaluate(readEngine)).label, 'START');
  await press();
  await game.advance(0.2);
  assert.equal((await game.evaluate(readEngine)).running, false);
  await game.evaluate(() => window.SeaplaneSim.service('aircraft').restoreEngine());
});

/* ---- the engine's sound once the engine stops ---- */

/** Page-side, before the game loads: counts the audio sources started and not stopped (the engine's voices). */
function countLiveSources() {
  const live = new Set();
  window.__liveSources = live;
  for (const make of ['createOscillator', 'createBufferSource']) {
    const real = BaseAudioContext.prototype[make];
    BaseAudioContext.prototype[make] = function () {
      const node = real.call(this);
      const start = node.start.bind(node);
      const stop = node.stop.bind(node);
      node.start = (...args) => { live.add(node); return start(...args); };
      node.stop = (...args) => { live.delete(node); return stop(...args); };
      return node;
    };
  }
}

/** Page-side: plays the sound as the real loop does (every 50 ms) for ms of real time; the engine voices then. */
async function listen(ms) {
  const end = performance.now() + ms;
  for (;;) {
    sfx.update(); // eslint-disable-line no-undef -- the core's sound (js/core/audio.js)
    if (performance.now() >= end) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return { ...sfx.engineLevels(), mode: window.SeaplaneSim.mode(), sources: window.__liveSources.size }; // eslint-disable-line no-undef
}

/** Page-side: stops the engine the pilot's way ('STOP', the switch) or by running the tank dry at idle ('fuel', Fuel & weight Real). */
function stopEngine(way) {
  const sim = window.SeaplaneSim;
  if (way === 'STOP') {
    document.getElementById('b-eng').click();
    return;
  }
  document.querySelector('#settings [data-setting="fuel"]').querySelectorAll('.seg button')[1].click();
  sim.service('aircraft').setFuel(0.05);
  for (let i = 0; i < 600 && sim.aircraft.engine.running; i++) sim.debug.advance(0.1);
  if (sim.service('aircraft').engine().reason !== 'fuel') throw new Error('the tank did not run dry');
}

/** The loudest engine voice of the type flown ({ radial, hum, whine, hiss }; the twin's null before it is heard). */
const loudest = levels => Math.max(...['radial', 'hum', 'whine', 'hiss'].map(voice => levels[voice] || 0));
const SILENT = 1e-4;

test('the Sea Eagle: a stopped engine goes quiet behind the menu too, every voice; no voice left over by a change of type', async () => {
  const heard = new Game({ storage: { 'ff.snd': 'true' } });
  await heard.open();
  await heard.page.addInitScript(countLiveSources);
  await heard.boot();
  try {
    await heard.evaluate(() => {
      const sim = window.SeaplaneSim;
      sim.startTask('career');
      const home = sim.world.home;
      sim.debug.reset({ x: home.x, z: home.z, headingDeg: home.heading * 180 / Math.PI });
      sim.debug.advance(2.5);
      sim.service('career').earn(20000, 'test');
    });
    assert.equal(await heard.evaluate(() => window.SeaplaneSim.service('career').buy('seaeagle')), null);
    await heard.advance(1);
    const running = await heard.evaluate(listen, 300);
    assert.ok(running.hum > 0.01 && running.whine > 0 && running.hiss > 0, `the twin heard at idle: ${JSON.stringify(running)}`);
    assert.ok(running.radial < SILENT, 'not the Beaver\'s radial');

    // the ways an engine stops: the pilot's STOP, and an engine out of fuel. Each time the flight is paused a moment
    // later (the menu, as BOARD opens it), the propeller still winding down: its speed stands still there
    for (const stop of ['STOP', 'fuel']) {
      await heard.evaluate(stopEngine, stop);
      await heard.advance(0.3);
      const winding = await heard.evaluate(() => window.SeaplaneSim.plane.rpm);
      assert.ok(winding > 0.03, `${stop}: the propeller still turning when the flight pauses (${winding})`);
      await heard.evaluate(() => window.SeaplaneSim.ui.openMenu());
      const paused = await heard.evaluate(listen, 4000);
      assert.equal(paused.mode, 'menu');
      assert.equal(await heard.evaluate(() => window.SeaplaneSim.plane.rpm), winding, 'the paused propeller stood still');
      assert.ok(loudest(paused) < SILENT, `${stop}: every voice silent behind the menu: ${JSON.stringify(paused)}`);
      await heard.evaluate(() => window.SeaplaneSim.ui.closeMenu());
      await heard.advance(3);
      assert.ok(loudest(await heard.evaluate(listen, 300)) < SILENT, `${stop}: and silent back in the flight`);
      await heard.evaluate(way => {
        if (way === 'STOP') document.getElementById('b-eng').click();
        else window.SeaplaneSim.service('aircraft').refuel(30);
      }, stop);
      await heard.advance(1);
      assert.ok((await heard.evaluate(listen, 300)).hum > 0.01, `${stop}: heard again once it runs`);
    }

    // a change of type and the menu opening and closing make no new voice: the twin's graph is made once
    const voices = (await heard.evaluate(listen, 100)).sources;
    for (const plane of ['beaver', 'seaeagle', 'beaver']) {
      assert.equal(await heard.evaluate(id => window.SeaplaneSim.service('career').fly(id), plane), null);
      await heard.advance(1);
      const flown = await heard.evaluate(listen, 1200); // the other type's voices fade in a tenth of a second or two
      if (plane === 'beaver') assert.ok(flown.radial > 0.01 && flown.hum < SILENT && flown.whine < SILENT && flown.hiss < SILENT, `the Beaver alone: ${JSON.stringify(flown)}`);
      else assert.ok(flown.hum > 0.01 && flown.radial < SILENT, `the Sea Eagle alone: ${JSON.stringify(flown)}`);
      await heard.evaluate(() => window.SeaplaneSim.ui.openMenu());
      await heard.evaluate(listen, 100);
      await heard.evaluate(() => window.SeaplaneSim.ui.closeMenu());
      assert.equal((await heard.evaluate(listen, 100)).sources, voices, `${plane}: no voice made again or left over`);
    }
    heard.assertNoErrors();
  } finally {
    await heard.close();
  }
});
