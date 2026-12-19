// Elevator trim (PLAN 1.7, js/core/trim.js + trim-model.js): the trim sets the speed flown hands-off; Manual
// turns it with the keys and the HUD buttons, Auto takes over a pitch input held steady; it starts every task
// at take-off trim and goes back with a rewind.
import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';
import { restoreDefaults } from '../harness/flights.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const HIGH_M = 1500;         // airborne starts high above everything
const START_MS = 40;         // airspeed of the airborne starts, m/s (78 kt)
const SETTLE_S = 60;         // long enough for the speed to settle hands-off (the phugoid dies out)
const TAKEOFF_TRIM_KT = 91;  // hands-off speed clean at take-off trim (PLAN 1.7: about 90 kt)
const WHEEL_STOP_TO_CENTRE_S = 5; // the wheel runs 0.2 of its travel per second

let game;
before(async () => {
  game = await launchGame();
});
afterEach(async () => {
  await game.evaluate(releaseHumanInputs);
  await game.evaluate(restoreDefaults);
  await setTrimMode('Auto');
});
after(() => game && game.close());

/** Clicks Auto or Manual in the Trim setting row (the menu's settings pane), as the player does. */
async function setTrimMode(label) {
  await game.evaluate(wanted => {
    const buttons = [...document.querySelectorAll('#settings [data-setting="trim"] button')];
    buttons.find(button => button.textContent === wanted).click();
  }, label);
}

/** Page-side: a free flight, then the aircraft high up at START_MS with wings level, flaps up and the power given. */
async function flyHigh([highM, startMs, throttle]) {
  const sim = window.SeaplaneSim;
  await sim.startTask('free');
  sim.debug.reset({ x: 0, z: 0, headingDeg: 0, y: highM, speed: startMs });
  sim.debug.setFlaps(0);
  sim.debug.setThrottle(throttle);
  return sim.debug.snapshot();
}

/** Page-side: lets go of the phone-tilt input the tests hold (the human input path in js/core/input.js). */
function releaseHumanInputs() {
  /* global tilt */
  tilt.on = false;
  tilt.raw.p = 0;
  tilt.raw.r = 0;
}

/** Page-side: holds the phone tipped toward the pilot by `deg` degrees (nose up), centred at 0, wings level. */
function holdTiltBack(deg) {
  tilt.on = true;
  tilt.zPitch = 0;
  tilt.zRoll = 0;
  tilt.raw.r = 0;
  tilt.raw.p = -deg * Math.PI / 180;
}

function advance(seconds) {
  return game.advance(seconds);
}

async function speedAfter(seconds) {
  await advance(seconds);
  const s = await game.snapshot();
  assert.equal(s.crashed, false, s.crashReason);
  return s.kt;
}

const hudTrim = () => game.evaluate(() => document.getElementById('h-trim').textContent);

test('a task starts at take-off trim, and that trim flies about 90 kt hands-off', async () => {
  await setTrimMode('Manual');
  const start = await game.evaluate(flyHigh, [HIGH_M, START_MS, 0.5]);
  assert.equal(start.trim, 0);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.plane.trim), 0, 'sim.plane.trim');
  const kt = await speedAfter(SETTLE_S);
  assert.ok(Math.abs(kt - TAKEOFF_TRIM_KT) < 3, `${kt} kt hands-off`);
  assert.equal(await hudTrim(), 'T/O');
});

test('Manual: the ] key trims nose-up to about stall + 5 kt; the ▼ button trims nose-down to fast cruise', async () => {
  await setTrimMode('Manual');
  await game.evaluate(flyHigh, [HIGH_M, START_MS, 0.4]);
  const buttons = await game.evaluate(() => ({
    up: !document.getElementById('b-trim-up').hidden, down: !document.getElementById('b-trim-dn').hidden,
    mode: document.getElementById('trim-mode').textContent,
  }));
  assert.deepEqual(buttons, { up: true, down: true, mode: '' }, 'Manual shows the wheel buttons');

  // the ] key, held for the wheel's travel from take-off trim to the nose-up stop
  await game.page.keyboard.down('BracketRight');
  await advance(WHEEL_STOP_TO_CENTRE_S / 2);
  const halfway = (await game.snapshot()).trim;
  await advance(WHEEL_STOP_TO_CENTRE_S / 2 + 1);
  await game.page.keyboard.up('BracketRight');
  assert.ok(Math.abs(halfway - 0.5) < 0.02, `the wheel runs at its rate: ${halfway} after ${WHEEL_STOP_TO_CENTRE_S / 2} s`);
  assert.equal((await game.snapshot()).trim, 1, 'stops at full nose-up');
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(1));
  assert.equal(await hudTrim(), '▲ 10');
  const noseUpKt = await speedAfter(SETTLE_S);
  assert.ok(noseUpKt > 56 && noseUpKt < 65, `full nose-up trim flies ${noseUpKt} kt hands-off (stall about 55 kt)`);

  // the ▼ button, held with the mouse
  await game.evaluate(() => window.SeaplaneSim.debug.setThrottle(0.8));
  const box = await game.page.locator('#b-trim-dn').boundingBox();
  await game.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await game.page.mouse.down();
  await advance(2 * WHEEL_STOP_TO_CENTRE_S + 1);
  await game.page.mouse.up();
  assert.equal((await game.snapshot()).trim, -1, 'held down to full nose-down');
  await advance(1);
  assert.equal((await game.snapshot()).trim, -1, 'let go: the wheel stays');
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(1));
  assert.equal(await hudTrim(), '▼ 10');
  const noseDownKt = await speedAfter(SETTLE_S);
  assert.ok(noseDownKt > 104 && noseDownKt < 118, `full nose-down trim flies ${noseDownKt} kt hands-off`);
});

test('Auto: hold the phone tilted back at about 65 kt, let go, and it keeps flying 65 kt', async () => {
  await setTrimMode('Auto');
  const TILT_DEG = 4.5;
  await game.evaluate(flyHigh, [HIGH_M, START_MS, 0.45]);
  await game.evaluate(holdTiltBack, TILT_DEG);
  await advance(15);
  assert.equal((await game.snapshot()).trim, 0, 'not trimmed while the aircraft is still slowing down');
  const heldKt = await speedAfter(33);
  const held = await game.snapshot();
  assert.ok(heldKt > 62 && heldKt < 69, `the held tilt flies ${heldKt} kt`);
  assert.ok(held.trim > 0.4, `Auto trimmed nose-up: ${held.trim}`);
  assert.ok(held.trimAbsorbed > 0, 'and took over part of the input');
  assert.equal(await game.evaluate(() => document.getElementById('trim-mode').textContent), 'AUTO');
  assert.equal(await game.evaluate(() => document.getElementById('b-trim-up').hidden), true, 'no wheel buttons on Auto');

  await game.evaluate(releaseHumanInputs);
  for (const seconds of [10, 20, 30]) {
    const kt = await speedAfter(10);
    assert.ok(Math.abs(kt - heldKt) < 3, `${seconds} s after letting go: ${kt} kt (held ${heldKt})`);
  }
  const after = await game.snapshot();
  assert.equal(after.trim, held.trim, 'a centred stick does not move the trim');

  // the same on Manual: let go, and the aircraft goes back to its take-off trim speed
  await setTrimMode('Manual');
  await game.evaluate(flyHigh, [HIGH_M, START_MS, 0.45]);
  await game.evaluate(holdTiltBack, TILT_DEG);
  await advance(48);
  await game.evaluate(releaseHumanInputs);
  const manualKt = await speedAfter(30);
  assert.ok(manualKt > heldKt + 15, `Manual, let go: ${manualKt} kt`);
});

/**
 * Page-side: an approach with flaps 30 from 40 m up, a scripted pilot holding 1 degree nose-up, then a flare at 6 m
 * to 5 degrees and idle, the run-out on the water. Returns the trim on the approach, when the flare began, at the
 * touchdown, and after the run-out (taxi speed).
 */
function flyFlare() {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const FLARE_HEIGHT_M = 6;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  sim.debug.reset({ x: 0, z: 900, headingDeg: 0, y: 40, speed: 36 });
  const LATE_APPROACH_M = 12;
  let approachTrim = null;
  let flareTrim = null;
  let touchTrim = null;
  const stop = sim.on('touchdown', () => {
    if (touchTrim === null) touchTrim = sim.plane.trim;
  });
  sim.debug.setPilot((dt, plane) => {
    const height = plane.pos.y - 2.2;
    if (plane.onWater) return { pitch: 0.5, roll: 0, yaw: 0, throttle: 0, flaps: 2 };
    const flaring = height < FLARE_HEIGHT_M;
    if (height < LATE_APPROACH_M && approachTrim === null) approachTrim = plane.trim;
    if (flaring && flareTrim === null) flareTrim = plane.trim;
    const attitude = (flaring ? 5 : 1) * D2R;
    return { pitch: clamp((attitude - plane.pitch) * 3, 0.5), roll: 0, yaw: 0, throttle: flaring ? 0 : 0.28, flaps: 2 };
  });
  for (let t = 0; t < 60 && touchTrim === null && sim.mode() === 'fly'; t += 0.25) sim.debug.advance(0.25);
  stop();
  for (let t = 0; t < 30 && sim.mode() === 'fly' && sim.plane.groundSpeed > 2; t += 0.5) sim.debug.advance(0.5);
  sim.debug.advance(5);
  sim.debug.setPilot(null);
  const s = sim.debug.snapshot();
  return { approachTrim, flareTrim, touchTrim, taxiTrim: s.trim, taxiMs: s.gs, crashed: s.crashed, crashReason: s.crashReason };
}

test('Auto: trims the approach, hardly moves in the flare, and sets take-off trim again when taxiing', async () => {
  await setTrimMode('Auto');
  await game.startTask('free');
  const flare = await game.evaluate(flyFlare);
  assert.equal(flare.crashed, false, flare.crashReason);
  assert.notEqual(flare.flareTrim, null, 'flared');
  assert.notEqual(flare.touchTrim, null, 'touched down');
  assert.ok(flare.approachTrim > 0.3, `the pull held on the approach was trimmed off: ${flare.approachTrim}`);
  assert.ok(Math.abs(flare.touchTrim - flare.flareTrim) < 0.05, `the trim moved ${flare.touchTrim - flare.flareTrim} in the flare`);
  assert.ok(flare.taxiMs < 8, `slowed to taxi speed: ${flare.taxiMs} m/s`);
  assert.equal(flare.taxiTrim, 0, 'back at take-off trim for the next take-off');
});

test('Auto: no trimming on the water and on the take-off run', async () => {
  await setTrimMode('Auto');
  await game.startTask('free');
  // full power, stick held back steady: a take-off run
  await game.evaluate(() => window.SeaplaneSim.debug.setControls({ pitch: 0.3, roll: 0, yaw: 0, throttle: 1, flaps: 1 }));
  await advance(10);
  const s = await game.snapshot();
  assert.equal(s.onWater, true, 'still on the water');
  assert.ok(s.kt > 30, `on the take-off run at ${s.kt} kt`);
  assert.equal(s.trim, 0);
  assert.equal(s.trimAbsorbed, 0);
});

test('the trim starts every task at take-off trim, and a rewind puts it back as it was', async () => {
  await setTrimMode('Manual');
  await game.evaluate(flyHigh, [HIGH_M, START_MS, 0.5]);
  await game.page.keyboard.down('BracketRight');
  await advance(3);
  await game.page.keyboard.up('BracketRight');
  await advance(12);
  const trimmed = await game.snapshot();
  assert.ok(Math.abs(trimmed.trim - 0.6) < 0.02, `trimmed to ${trimmed.trim}`);

  await game.page.keyboard.down('BracketLeft');
  await advance(6);
  await game.page.keyboard.up('BracketLeft');
  assert.ok((await game.snapshot()).trim < -0.5, 'trimmed nose-down since');

  const rewound = await game.evaluate(() => window.SeaplaneSim.rewind(10));
  assert.ok(rewound, 'rewound');
  const back = await game.snapshot();
  assert.ok(back.time < trimmed.time + 1e-6, `back to ${back.time} s, before ${trimmed.time} s`);
  assert.equal(back.trim, trimmed.trim, 'the trim is as it was then');

  await game.evaluate(() => window.SeaplaneSim.startTask('free'));
  const fresh = await game.snapshot();
  assert.equal(fresh.trim, 0, 'a new task starts at take-off trim');
  assert.equal(fresh.trimAbsorbed, 0);
});

test('the Trim setting is saved, Auto by default', async () => {
  const stored = await game.evaluate(() => window.SeaplaneSim.store.get('set.trim', null));
  assert.equal(stored, 'auto', 'afterEach left it on Auto');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.ui.getSetting('trim')), 'auto');
  await setTrimMode('Manual');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.store.get('set.trim', null)), 'manual');
  const help = await game.evaluate(() => document.getElementById('help').textContent);
  assert.match(help, /Trim, Manual.*Choose it in Settings, Trim/s);
});

for (const size of ['desktop', 'phone']) {
  test(`screenshots: the trim indicator on Manual and Auto (${size})`, async () => {
    const view = await launchGame({ size, touch: size === 'phone' });
    try {
      for (const label of ['Manual', 'Auto']) {
        await view.evaluate(wanted => {
          [...document.querySelectorAll('#settings [data-setting="trim"] button')].find(b => b.textContent === wanted).click();
        }, label);
        await view.evaluate(flyHigh, [600, START_MS, 0.5]);
        await view.evaluate(() => window.SeaplaneSim.debug.setTrim(0.4));
        await view.advance(1);
        await view.screenshot(path.join(ARTIFACTS, `trim-${label.toLowerCase()}-${size}.png`));
        const layout = await view.evaluate(() => {
          const rect = id => document.getElementById(id).getBoundingClientRect();
          const inside = r => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
          const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          const trim = rect('trim');
          return {
            text: document.getElementById('h-trim').textContent,
            inside: inside(trim),
            overThrottle: overlap(trim, rect('thr')),
            overFlaps: overlap(trim, rect('b-flaps')),
            buttonHeight: document.getElementById('b-trim-up').hidden ? null : rect('b-trim-up').height,
          };
        });
        assert.equal(layout.text, '▲ 4');
        assert.equal(layout.inside, true, 'on screen');
        assert.equal(layout.overThrottle, false, 'clear of the throttle');
        assert.equal(layout.overFlaps, false, 'clear of the flaps');
        if (label === 'Manual') assert.ok(layout.buttonHeight >= 28, `buttons ${layout.buttonHeight} px high`);
      }
      view.assertNoErrors();
    } finally {
      await view.close();
    }
  });
}

test('no errors were logged', () => game.assertNoErrors());
