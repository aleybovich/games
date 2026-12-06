// Phone tilt steering: the angle the phone is held at when a flight starts or resumes is "level" for pitch.
// The sensor is faked by dispatching deviceorientation events; the page's own timers run in real time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const D2R = Math.PI / 180;
// With the screen in its natural orientation and gamma 0, the game's pitch reading is 90° - beta.
const pitchForBeta = beta => (90 - beta) * D2R;

let game;
test.before(async () => {
  game = await launchGame({ touch: true, storage: { 'ff.ctl': '"tilt"' } });
  await game.evaluate(() => {
    // headless Chromium asks for sensor permission and refuses it without a real tap: grant it
    DeviceOrientationEvent.requestPermission = () => Promise.resolve('granted');
    window.__tiltBeta = 50;
    setInterval(() => {
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: window.__tiltBeta, gamma: 0 }));
    }, 16);
  });
});
test.after(async () => {
  game.assertNoErrors();
  await game.close();
});

const setBeta = beta => game.evaluate(b => { window.__tiltBeta = b; }, beta);
// Waits on the page's own clock, not a fixed time: the suite runs several browsers on few cores, and a round trip
// to the page can take longer than the game's settle window.
const untilSensorReads = beta => game.page.waitForFunction(p => Math.abs(tilt.raw.p - p) < 1e-4, pitchForBeta(beta));
const untilCentreMeasured = () => game.page.waitForFunction(() => !tiltCentre.active && tilt.zPitch != null);
// pitch command the pilot's hand produces right now (readInput is the core's per-frame input step)
const pitchInput = () => game.evaluate(() => { readInput(1 / 60); return input.pitch; });
const centre = () => game.evaluate(() => tilt.zPitch);

test('the hold after tapping Start becomes level, not the tap and not a flat phone', async () => {
  await setBeta(20); // the thumb on the Start button tips the phone
  await game.evaluate(() => {
    // The first start waits for the sensor permission step. The tap is still felt for 0.2 s after the flight
    // starts, then the hand settles into its natural grip: timed on the page's clock, as the game times its wait.
    const stop = window.SeaplaneSim.on('task:start', () => {
      stop();
      const settlesAt = tiltCentre.startMs + 200;
      const settle = setInterval(() => {
        if (performance.now() < settlesAt) return;
        clearInterval(settle);
        window.__tiltBeta = 50;
      }, 5);
    });
    window.SeaplaneSim.startTask('free');
  });
  await untilCentreMeasured();
  assert.ok(Math.abs((await centre()) - pitchForBeta(50)) < 0.02, 'centre follows the settled grip');
  assert.equal(await pitchInput(), 0, 'holding the grip gives no pitch input');
  await setBeta(62);
  await untilSensorReads(62);
  assert.ok(Math.abs(await pitchInput()) > 0.1, 'tilting away from the grip still steers');
});

test('the centre is measured again when the flight resumes from the menu', async () => {
  await setBeta(50);
  await game.evaluate(() => openMenu(true));
  await setBeta(75); // the phone is held more upright after the pause
  await game.evaluate(() => resume());
  assert.equal(await pitchInput(), 0, 'no tilt input while the new centre is measured');
  await untilCentreMeasured();
  assert.ok(Math.abs((await centre()) - pitchForBeta(75)) < 0.02);
  assert.equal(await pitchInput(), 0);
});

test('Level re-centres at once on the current angle', async () => {
  await setBeta(40);
  await untilSensorReads(40);
  await game.evaluate(() => document.getElementById('b-cal').click());
  assert.ok(Math.abs((await centre()) - pitchForBeta(40)) < 0.02);
});

test('switching to the touch stick in the menu turns tilt off when the flight resumes', async () => {
  await game.evaluate(() => openMenu(true));
  await game.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find(b => b.textContent === 'Touch stick');
    button.click();
  });
  await game.evaluate(() => resume());
  const state = await game.evaluate(() => ({
    tiltOn: tilt.on,
    levelHidden: document.getElementById('b-cal').hidden,
    stickShown: !document.getElementById('stickzone').hidden,
  }));
  assert.deepEqual(state, { tiltOn: false, levelHidden: true, stickShown: true });
  await setBeta(10); // the phone moves a lot: no steering from it now
  await untilSensorReads(10);
  assert.equal(await pitchInput(), 0);
});
