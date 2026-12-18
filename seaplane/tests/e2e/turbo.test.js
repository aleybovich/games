// Turbo, the time fast-forward (ARCHITECTURE 4.21): more simulation frames per drawn frame, each an ordinary one,
// so the flight is bit-identical to flying the same frames at 1x; the clock and the rest of the world speed up
// with it; every auto-off rule; the CPU budget and the measured rate; holding the button or the key (time is fast
// only while held, ramping up 2x, 4x, 8x; letting go, losing the pointer or the page, or an auto-off rule ends it);
// the setting.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const HIGH_M = 1500; // above every summit: nothing ahead to stop Turbo
let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

/** Page side: free flight, level at `y` m, 50 m/s northward, steady controls, the Turbo record cleared. */
function cruise({ y, x = 0, z = -2000, throttle = 0.6, pitch = 0 }) {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x, z, y, speed: 50, headingDeg: 0 });
  sim.debug.setTrim(0);
  sim.debug.setControls({ pitch, roll: 0, yaw: 0, throttle, flaps: 0 });
  window.turboLog = [];
  window.stopTurboLog && window.stopTurboLog();
  window.stopTurboLog = sim.on('turbo:changed', change => window.turboLog.push(change));
  document.getElementById('toast').textContent = '';
}

/** Page side: real frames of 1/60 s until Turbo drops or `limit` frames have run. -> { frames, reason, toast } */
function frameUntilOff(limit) {
  const sim = window.SeaplaneSim;
  let frames = 0;
  while (sim.turbo.rate() > 1 && frames < limit && sim.mode() === 'fly') {
    sim.debug.frame(1 / 60);
    frames++;
  }
  const last = window.turboLog[window.turboLog.length - 1];
  return { frames, rate: sim.turbo.rate(), reason: last ? last.reason : null, toast: document.getElementById('toast').textContent };
}

async function startFree() {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => {
    const trim = document.querySelector('#settings [data-setting="trim"]');
    trim.querySelectorAll('.seg button')[1].click(); // Manual: steady scripted inputs are flown as given
  });
}

async function restoreTrim() {
  await game.evaluate(() => {
    const trim = document.querySelector('#settings [data-setting="trim"]');
    trim.querySelectorAll('.seg button')[0].click();
    window.SeaplaneSim.debug.setControls(null);
  });
}

test('Turbo 4x runs four ordinary frames per drawn frame, bit-identical to flying them at 1x', async () => {
  await startFree();
  const result = await game.evaluate(([cruiseSrc, y]) => {
    const sim = window.SeaplaneSim;
    const fly = new Function('return ' + cruiseSrc)();
    const pick = s => ({ pos: s.pos, vel: s.vel, q: s.q, angVel: s.angVel, time: s.time, ias: s.ias, rpm: s.rpm });
    fly({ y });
    const set = sim.turbo.set(4);
    const counts = [];
    for (let i = 0; i < 90; i++) counts.push(sim.debug.frame(1 / 60).frames);
    const turbo = pick(sim.debug.snapshot());
    const rate = sim.turbo.rate();
    fly({ y });
    for (let i = 0; i < 360; i++) sim.debug.frame(1 / 60);
    const normal = pick(sim.debug.snapshot());
    fly({ y });
    sim.debug.advance(6);
    const advanced = pick(sim.debug.snapshot());
    return { set, counts, rate, turbo, normal, advanced };
  }, [cruise.toString(), HIGH_M]);
  assert.equal(result.set, null, 'Turbo engaged');
  assert.equal(result.rate, 4, 'still on after 6 s of flight');
  assert.ok(result.counts.every(n => n === 4), `4 frames each: ${result.counts.join(',')}`);
  assert.deepEqual(result.turbo, result.normal, 'the same flight, bit for bit');
  assert.deepEqual(result.turbo, result.advanced, 'the same as sim.debug.advance');
  assert.ok(Math.abs(result.turbo.time - 6) < 1e-9, `6 s of flight in 90 drawn frames: ${result.turbo.time}`);
  assert.ok(result.turbo.ias > 45, 'flown at its real speed');
  await restoreTrim();
  game.assertNoErrors();
});

test('the world runs on the same time: the clock goes 4 times as fast', async () => {
  await startFree();
  const result = await game.evaluate(([cruiseSrc, y]) => {
    const sim = window.SeaplaneSim;
    const fly = new Function('return ' + cruiseSrc)();
    const atmosphere = sim.service('atmosphere');
    const run = rate => {
      fly({ y });
      atmosphere.override({ time: 10, rate: 240 }); // a day every 6 min of flying
      sim.turbo.set(rate);
      const before = atmosphere.time();
      const t0 = sim.plane.time;
      for (let i = 0; i < 60; i++) sim.debug.frame(1 / 60);
      return { hours: atmosphere.time() - before, flown: sim.plane.time - t0 };
    };
    const normal = run(1);
    const fast = run(4);
    atmosphere.clearOverride();
    return { normal, fast };
  }, [cruise.toString(), HIGH_M]);
  assert.ok(Math.abs(result.fast.flown - 4 * result.normal.flown) < 1e-9, JSON.stringify(result));
  assert.ok(Math.abs(result.fast.hours - 4 * result.normal.hours) < 1e-6, JSON.stringify(result));
  await restoreTrim();
  game.assertNoErrors();
});

test('Turbo is refused on the water and low down, with a note', async () => {
  await startFree();
  const onWater = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    return { why: sim.turbo.set(2), rate: sim.turbo.rate() };
  });
  assert.deepEqual(onWater, { why: 'water', rate: 1 });
  const low = await game.evaluate(([cruiseSrc]) => {
    const sim = window.SeaplaneSim;
    new Function('return ' + cruiseSrc)()({ y: 60 });
    sim.debug.frame(1 / 60);
    sim.turbo.press();
    // the note comes with the press (a later toast, such as a landmark found near by, may replace it)
    const toast = document.getElementById('toast').textContent;
    for (let i = 0; i < 90; i++) sim.debug.frame(1 / 60); // held on: it still does not engage
    const out = { rate: sim.turbo.rate(), toast };
    sim.turbo.release();
    return out;
  }, [cruise.toString()]);
  assert.deepEqual(low, { rate: 1, toast: 'Turbo: climb above 300 ft first' });
  await restoreTrim();
  game.assertNoErrors();
});

/** Starts cruising high with Turbo at `rate`, runs `setup` (page-side source) and frames until Turbo drops. */
async function dropAfter(setupSrc, { rate = 4, limit = 3000, start = {} } = {}) {
  await startFree();
  return game.evaluate(([cruiseSrc, setup, turboRate, frames, cruiseOptions, frameSrc]) => {
    const sim = window.SeaplaneSim;
    new Function('return ' + cruiseSrc)()(Object.assign({ y: 1500 }, cruiseOptions));
    sim.debug.frame(1 / 60);
    const engaged = sim.turbo.set(turboRate);
    new Function('sim', setup)(sim);
    const out = new Function('return ' + frameSrc)()(frames);
    out.engaged = engaged;
    out.plane = { altFt: sim.plane.altFt, stall: sim.plane.stall, pos: sim.debug.snapshot().pos };
    return out;
  }, [cruise.toString(), setupSrc, rate, limit, start, frameUntilOff.toString()]);
}

test('auto-off: approaching the target, within a minute', async () => {
  const out = await dropAfter(`sim.map.setTarget({ x: 0, z: -2000 - 5000, label: 'Test' }, 'test');`);
  assert.equal(out.engaged, null);
  assert.equal(out.reason, 'target');
  assert.equal(out.toast, 'Turbo off: approaching target');
  const left = -7000 - out.plane.pos[2];
  assert.ok(Math.abs(left) > 2500 && Math.abs(left) < 3100, `about a minute out: ${left} m`);
  await game.evaluate(() => window.SeaplaneSim.map.clearTarget('test'));
  const near = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.map.setTarget({ x: sim.plane.pos.x, z: sim.plane.pos.z - 800 }, 'test');
    const why = sim.turbo.set(2);
    sim.map.clearTarget('test');
    return why;
  });
  assert.equal(near, 'target');
  await restoreTrim();
  game.assertNoErrors();
});

test('auto-off: descending toward the water, terrain ahead, below 300 ft', async () => {
  const dive = await dropAfter('', { start: { pitch: -0.6, throttle: 0.2, y: 600, x: 0, z: -2000 } });
  assert.ok(['descent', 'terrain'].includes(dive.reason), JSON.stringify(dive));
  assert.ok(dive.plane.altFt > 300, `dropped before it got low: ${dive.plane.altFt} ft`);
  assert.match(dive.toast, /^Turbo off: (descending low|terrain ahead)$/);
  // a summit straight ahead: find one on the real terrain and fly at it level, below its top
  const ridge = await game.evaluate(() => {
    const height = window.SeaplaneSim.world.heightAt;
    for (let z = -2000; z > -40000; z -= 50) {
      for (let x = -6000; x <= 6000; x += 250) {
        if (height(x, z) > 500 && height(x, z + 3000) < 0) return { x, z: z + 3000 };
      }
    }
    return null;
  });
  assert.ok(ridge, 'a summit with water before it');
  const terrain = await dropAfter('', { start: { y: 400, x: ridge.x, z: ridge.z } });
  assert.equal(terrain.reason, 'terrain', JSON.stringify(terrain));
  await restoreTrim();
  game.assertNoErrors();
});

test('auto-off: stall, low fuel, engine failure, an action, the menu, a crash', async () => {
  const stall = await dropAfter('', { start: { pitch: 1, throttle: 0 } });
  assert.equal(stall.reason, 'stall', JSON.stringify(stall));
  assert.equal(stall.toast, 'Turbo off: stall warning');

  const fuel = await dropAfter(`sim.emit('aircraft:fuel-low', { kg: 10, cruiseEnduranceMin: 4 });`, { limit: 3 });
  assert.equal(fuel.reason, 'fuel');
  assert.equal(fuel.toast, 'Turbo off: low fuel');

  const engine = await dropAfter(`sim.service('aircraft').failEngine({ reason: 'test' });`, { limit: 3 });
  assert.equal(engine.reason, 'engine');
  // the engine-out toast comes after Turbo's note and replaces it: it says why, and what to do
  assert.equal(engine.toast, 'Engine out: glide to open water and land');

  const action = await dropAfter(`sim.ui.action('DROP', () => {}, 'test');`, { limit: 3 });
  assert.equal(action.reason, 'action');
  assert.equal(action.toast, 'Turbo off: action ready');
  await game.evaluate(() => window.SeaplaneSim.ui.action(null, null, 'test'));

  const crash = await dropAfter(`sim.world.crash('Flew into a test');`, { limit: 3 });
  assert.equal(crash.reason, 'crash');

  await startFree();
  const menu = await game.evaluate(([cruiseSrc]) => {
    const sim = window.SeaplaneSim;
    new Function('return ' + cruiseSrc)()({ y: 1500 });
    sim.debug.frame(1 / 60);
    sim.turbo.set(8);
    const before = sim.turbo.rate();
    sim.ui.openMenu();
    const after = sim.turbo.rate();
    sim.ui.closeMenu();
    return { before, after, stillOne: sim.turbo.rate() };
  }, [cruise.toString()]);
  assert.deepEqual(menu, { before: 8, after: 1, stillOne: 1 });
  await restoreTrim();
  game.clearErrors(); // the engine failure and the crash log nothing, but keep this test independent of them
});

test('the CPU budget: a frame that cannot fit the extra frames runs fewer, and the HUD shows the real rate', async () => {
  await startFree();
  const out = await game.evaluate(async ([cruiseSrc]) => {
    const sim = window.SeaplaneSim;
    new Function('return ' + cruiseSrc)()({ y: 1500 });
    sim.debug.frame(1 / 60);
    sim.turbo.set(8);
    const counts = [];
    for (let i = 0; i < 180; i++) counts.push(sim.debug.frame(1 / 60, { budgetMs: 0 }).frames);
    // the read-out is refreshed every 0.25 s of drawn frames (a drawn frame counts 0.1 s at most): draw that long
    let drawnS = 0;
    const stop = sim.on('render', dt => {
      drawnS += dt;
    });
    while (drawnS < 0.3) await sim.debug.renderFrames(1);
    stop();
    return {
      counts, rate: sim.turbo.rate(), actual: sim.turbo.actual(),
      value: document.getElementById('h-turbo').textContent, label: document.getElementById('h-turbo-l').textContent,
    };
  }, [cruise.toString()]);
  assert.ok(out.counts.every(n => n === 1), 'one frame a drawn frame');
  assert.equal(out.rate, 8, 'still chosen');
  assert.ok(out.actual < 1.2, String(out.actual));
  assert.equal(out.label, 'TURBO 8×', 'the rate chosen moves into the label ...');
  assert.match(out.value, /^1\.[0-2]×$/, '... and the rate measured shows');
  await restoreTrim();
  game.assertNoErrors();
});

/** Page side: what the TURBO button shows. */
function turboShown() {
  const button = document.getElementById('b-turbo');
  return {
    rate: window.SeaplaneSim.turbo.rate(), on: button.classList.contains('on'), held: button.classList.contains('held'),
    pressed: button.getAttribute('aria-pressed'), value: document.getElementById('h-turbo').textContent,
  };
}

/** Starts cruising high, with nothing ahead to stop Turbo. */
async function cruiseHigh() {
  await startFree();
  await game.evaluate(([cruiseSrc]) => {
    new Function('return ' + cruiseSrc)()({ y: 1500 });
    window.SeaplaneSim.debug.frame(1 / 60);
  }, [cruise.toString()]);
}

async function installShown() {
  await game.evaluate(src => { window.turboShownNow = new Function('return ' + src)(); }, turboShown.toString());
}

test('holding the button: 2x at once, 4x after a second, 8x after 2.5 s, back to 1x when let go', async () => {
  await cruiseHigh();
  await installShown();
  const box = await game.page.locator('#b-turbo').boundingBox();
  await game.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await game.page.mouse.down();
  const pressed = await game.evaluate(() => window.turboShownNow());
  assert.deepEqual(pressed, { rate: 2, on: true, held: true, pressed: 'true', value: '2×' });
  const ramp = await game.evaluate(() => {
    const seen = [];
    for (let i = 0; i < 180; i++) {
      window.SeaplaneSim.debug.frame(1 / 60);
      const rate = window.SeaplaneSim.turbo.rate();
      if (rate !== (seen.length ? seen[seen.length - 1][1] : 2)) seen.push([i + 1, rate]);
    }
    return seen;
  });
  // the hold timer counts real frames from the press: 60 frames = 1 s, 150 frames = 2.5 s
  assert.deepEqual(ramp, [[60, 4], [150, 8]], 'the steps of the config, on real time');
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(1));
  assert.equal(await game.evaluate(() => document.getElementById('h-turbo').textContent), '8×');
  await game.page.mouse.up();
  const released = await game.evaluate(() => window.turboShownNow());
  assert.deepEqual(released, { rate: 1, on: false, held: false, pressed: 'false', value: 'HOLD' }, 'let go: 1x at once');
  // no more taps to cycle: a click does nothing on its own
  const click = await game.evaluate(() => {
    document.getElementById('b-turbo').click();
    for (let i = 0; i < 30; i++) window.SeaplaneSim.debug.frame(1 / 60);
    return window.SeaplaneSim.turbo.rate();
  });
  assert.equal(click, 1, 'a click is not a hold');
  await restoreTrim();
  game.assertNoErrors();
});

test('holding T: the same ramp, and 1x on keyup', async () => {
  await cruiseHigh();
  await installShown();
  await game.page.keyboard.down('t');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.turbo.rate()), 2);
  await game.page.keyboard.down('t'); // auto-repeat changes nothing
  const held = await game.evaluate(() => { for (let i = 0; i < 61; i++) window.SeaplaneSim.debug.frame(1 / 60); return window.SeaplaneSim.turbo.rate(); });
  assert.equal(held, 4);
  await game.page.keyboard.up('t');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.turbo.rate()), 1);
  await restoreTrim();
  game.assertNoErrors();
});

test('an auto-off rule cuts a hold: holding on does not bring it back, letting go and pressing again does', async () => {
  await cruiseHigh();
  await game.page.keyboard.down('t');
  const cut = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    for (let i = 0; i < 70; i++) sim.debug.frame(1 / 60);
    const before = sim.turbo.rate();
    sim.ui.action('DROP', () => {}, 'test');
    sim.debug.frame(1 / 60);
    const toast = document.getElementById('toast').textContent;
    for (let i = 0; i < 200; i++) sim.debug.frame(1 / 60);
    sim.ui.action(null, null, 'test');
    return { before, toast, held: sim.turbo.held(), after: sim.turbo.rate() };
  });
  assert.deepEqual(cut, { before: 4, toast: 'Turbo off: action ready', held: true, after: 1 });
  await game.page.keyboard.up('t');
  await game.page.keyboard.down('t');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.turbo.rate()), 2, 'pressed again: on again');
  await game.page.keyboard.up('t');
  await restoreTrim();
  game.assertNoErrors();
});

test('losing the pointer, the window or the page, or opening the menu, lets go', async () => {
  await cruiseHigh();
  const out = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const button = document.getElementById('b-turbo');
    const pointer = (type, id) => button.dispatchEvent(new PointerEvent(type, { pointerId: id, button: 0, isPrimary: true, bubbles: true, cancelable: true }));
    const hold = (start, end) => {
      start();
      for (let i = 0; i < 70; i++) sim.debug.frame(1 / 60);
      const during = sim.turbo.rate();
      end();
      const result = [during, sim.turbo.rate(), sim.turbo.held()];
      pointer('pointerup', 7);
      sim.turbo.release();
      return result;
    };
    const hiddenOnce = () => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
    };
    return {
      up: hold(() => pointer('pointerdown', 7), () => pointer('pointerup', 7)),
      otherFinger: hold(() => pointer('pointerdown', 7), () => pointer('pointerup', 8)),
      blurWithFinger: hold(() => pointer('pointerdown', 7), () => window.dispatchEvent(new Event('blur'))),
      // the window lost with a finger down: no pointerup ever comes for it, and the next finger still holds TURBO
      afterBlur: hold(() => { pointer('pointerdown', 6); window.dispatchEvent(new Event('blur')); pointer('pointerdown', 9); },
        () => pointer('pointerup', 9)),
      cancel: hold(() => pointer('pointerdown', 7), () => pointer('pointercancel', 7)),
      lost: hold(() => pointer('pointerdown', 7), () => pointer('lostpointercapture', 7)),
      blur: hold(() => sim.turbo.press(), () => window.dispatchEvent(new Event('blur'))),
      hidden: hold(() => sim.turbo.press(), hiddenOnce),
      menu: hold(() => sim.turbo.press(), () => { sim.ui.openMenu(); sim.ui.closeMenu(); }),
    };
  });
  assert.deepEqual(out.up, [4, 1, false]);
  assert.deepEqual(out.otherFinger, [4, 4, true], 'another finger lifting is not this one');
  assert.deepEqual(out.cancel, [4, 1, false]);
  assert.deepEqual(out.lost, [4, 1, false]);
  assert.deepEqual(out.blur, [4, 1, false]);
  assert.deepEqual(out.blurWithFinger, [4, 1, false]);
  assert.deepEqual(out.afterBlur, [4, 1, false], 'a finger lost with the window does not block the next one');
  assert.deepEqual(out.hidden, [4, 1, false]);
  assert.deepEqual(out.menu, [4, 1, false]);
  await restoreTrim();
  game.assertNoErrors();
});

test('the setting: Off hides the button and holding does nothing', async () => {
  await cruiseHigh();
  const off = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const row = document.querySelector('#settings [data-setting="turbo"]');
    row.querySelectorAll('.seg button')[1].click();
    sim.turbo.press();
    for (let i = 0; i < 70; i++) sim.debug.frame(1 / 60);
    const result = { rate: sim.turbo.rate(), hidden: document.getElementById('b-turbo').hidden, refused: sim.turbo.set(4) };
    sim.turbo.release();
    row.querySelectorAll('.seg button')[0].click();
    result.back = !document.getElementById('b-turbo').hidden;
    return result;
  });
  assert.deepEqual(off, { rate: 1, hidden: true, refused: 'off', back: true });
  await restoreTrim();
  game.assertNoErrors();
});

test('screenshots: TURBO held at 4x on the HUD at 844x390 and 1280x720; a button a thumb can hold', async () => {
  for (const [size, touch] of [['phone', true], ['hd', false]]) {
    const shot = await launchGame({ size, touch });
    try {
      await shot.startTask('free', { seed: 3 });
      await shot.evaluate(() => {
        const sim = window.SeaplaneSim;
        sim.debug.reset({ x: 0, z: -2000, y: 700, speed: 50, headingDeg: 0 });
        sim.debug.setThrottle(0.6);
        sim.debug.frame(1 / 60);
        sim.turbo.press(); // held as a thumb holds it: 4x after a second
        for (let i = 0; i < 120; i++) sim.debug.frame(1 / 60); // 2 s held: 4x, and the measured rate settles
      });
      const layout = await shot.evaluate(() => {
        const r = el => el.getBoundingClientRect();
        const button = r(document.getElementById('b-turbo'));
        const hits = ['thr', 'b-flaps', 'b-act', 'stickzone', 'nav', 'obj', 'slot-left'].filter(id => {
          const el = document.getElementById(id);
          if (!el || el.hidden || !el.getClientRects().length) return false;
          const o = r(el);
          return button.left < o.right && o.left < button.right && button.top < o.bottom && o.top < button.bottom;
        });
        const el = document.getElementById('b-turbo');
        const style = getComputedStyle(el);
        const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        el.dispatchEvent(menu);
        return {
          hits, rate: window.SeaplaneSim.turbo.rate(), held: el.classList.contains('held'),
          big: button.width >= 64 && button.height >= 44,
          touch: [style.touchAction, style.userSelect || style.webkitUserSelect, menu.defaultPrevented],
        };
      });
      assert.deepEqual(layout, { hits: [], rate: 4, held: true, big: true, touch: ['none', 'none', true] },
        `${size}: the button stays clear of the controls, big enough to hold, no selection, scrolling or menu`);
      await shot.screenshot(path.join(ARTIFACTS, `turbo-hud-${size}.png`));
      await shot.evaluate(() => window.SeaplaneSim.turbo.release());
      shot.assertNoErrors();
    } finally {
      await shot.close();
    }
  }
});
