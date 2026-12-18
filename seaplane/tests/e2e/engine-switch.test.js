// The pilot's engine switch (js/features/aircraft): STOP / START on the HUD and the I key, and the
// "Engine at start" setting (Off: a flight starts with the engine off). The harness pins the setting to
// Running for every other test; here it is switched in the menu.
import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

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
