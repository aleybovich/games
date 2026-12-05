// Ridge run ring feedback: through a ring a green tick and a chime, its plane crossed outside it or the next ring
// flown through first a red cross and a low buzz (sim.ui.flash, the core's sound, the Sound setting respected).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

/**
 * Page side: the ridge run at seed 3, then a straight pass at ring `ring` (0-based) `sideM` metres to the side of its
 * centre, coming from 120 m before it; flown for 4 s. Returns the flashes, the sounds and the toast seen.
 */
async function passRing([ring, sideM, soundOn]) {
  const sim = window.SeaplaneSim;
  sim.debug.setTaskSeed(3);
  await sim.startTask('rings');
  const task = sim.tasks.find(t => t.id === 'rings');
  const r = task.rings[ring];
  const flat = Math.hypot(r.dir.x, r.dir.z);
  const ux = r.dir.x / flat;
  const uz = r.dir.z / flat;
  const headingDeg = (Math.atan2(ux, -uz) * 180 / Math.PI + 360) % 360;
  // to the right of the flight line by sideM
  const x = r.c.x - ux * 120 - uz * sideM;
  const z = r.c.z - uz * 120 + ux * sideM;
  sim.debug.reset({ x, z, y: r.c.y, speed: 50, headingDeg });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.6, flaps: 0 });
  const seen = { flashes: [], cues: [] };
  const stop = sim.on('ui:flash', e => seen.flashes.push(e));
  const realCue = sfx.cue;
  sfx.cue = kind => {
    seen.cues.push(kind);
    realCue(kind);
  };
  sim.ui.toast('');
  const before = task.i;
  for (let i = 0; i < 240 && !seen.flashes.length; i++) sim.debug.advance(1 / 60);
  const flash = document.getElementById('flash');
  const shown = { hidden: flash.hidden, classes: flash.className, mark: document.getElementById('flash-m').textContent };
  sim.debug.advance(1.5);
  sfx.cue = realCue;
  stop();
  sim.debug.setControls(null);
  return { ...seen, shown, before, after: task.i, toast: document.getElementById('toast').textContent, soundOn };
}

const setSound = on => game.evaluate(value => {
  document.querySelector('#settings [data-setting="sound"]').querySelectorAll('.seg button')[value ? 0 : 1].click();
}, on);

test('through a ring: a green tick, a chime, on to the next ring', async () => {
  await setSound(true);
  const out = await game.evaluate(passRing, [0, 0, true]);
  assert.deepEqual(out.flashes, [{ kind: 'ok', sound: true }]);
  assert.deepEqual(out.cues, ['ok']);
  assert.equal(out.shown.hidden, false);
  assert.match(out.shown.classes, /\bon\b.*\bok\b/);
  assert.equal(out.shown.mark, '✓');
  assert.equal(out.after, out.before + 1);
  assert.match(out.toast, /^Ring 1 of \d+$/);
  game.assertNoErrors();
});

test('past a ring, outside it: a red cross, a low buzz, the ring still to do', async () => {
  const out = await game.evaluate(passRing, [0, 45, true]);
  assert.deepEqual(out.flashes, [{ kind: 'miss', sound: true }]);
  assert.deepEqual(out.cues, ['miss']);
  assert.equal(out.shown.mark, '✗');
  assert.match(out.shown.classes, /\bmiss\b/);
  assert.equal(out.after, out.before, 'no progress');
  assert.equal(out.toast, 'Missed ring 1: turn back for it');
  game.assertNoErrors();
});

test('through the next ring with this one skipped: a red cross', async () => {
  const out = await game.evaluate(passRing, [1, 0, true]);
  assert.deepEqual(out.flashes.map(f => f.kind), ['miss']);
  assert.equal(out.after, 0);
  assert.equal(out.toast, 'Skipped ring 1: turn back for it');
  game.assertNoErrors();
});

test('with Sound off the flash still shows and the cue plays nothing', async () => {
  await setSound(false);
  const pass = await game.evaluate(passRing, [0, 0, false]);
  assert.deepEqual(pass.flashes, [{ kind: 'ok', sound: true }], 'the flash asks for its sound ...');
  assert.equal(pass.shown.hidden, false);
  const silent = await game.evaluate(() => {
    // ... and the core plays nothing while Sound is Off: no audio node is made
    const ctx = window.AudioContext.prototype;
    const made = [];
    const real = ctx.createOscillator;
    ctx.createOscillator = function () {
      made.push('osc');
      return real.call(this);
    };
    window.SeaplaneSim.ui.flash('ok');
    window.SeaplaneSim.ui.flash('miss');
    ctx.createOscillator = real;
    return made.length;
  });
  assert.equal(silent, 0);
  game.assertNoErrors();
});

test('screenshots: the tick and the cross at 844x390 and 1280x720', async () => {
  for (const [size, touch] of [['phone', true], ['hd', false]]) {
    const shot = await launchGame({ size, touch });
    try {
      await shot.startTask('rings', { seed: 3 });
      await shot.evaluate(() => {
        const sim = window.SeaplaneSim;
        // just past ring 1, as the pilot is when the mark comes up: the ring behind, the course ahead
        const r = sim.tasks.find(t => t.id === 'rings').rings[0];
        const headingDeg = (Math.atan2(r.dir.x, -r.dir.z) * 180 / Math.PI + 360) % 360;
        sim.debug.reset({ x: r.c.x + r.dir.x * 30, z: r.c.z + r.dir.z * 30, y: r.c.y, speed: 50, headingDeg });
        sim.debug.setThrottle(0.6);
        sim.debug.advance(0.2);
      });
      for (const kind of ['ok', 'miss']) {
        await shot.evaluate(async which => {
          const sim = window.SeaplaneSim;
          await sim.debug.renderFrames(2);
          // a long flash, held where it is fully in: the frame the player sees about 0.25 s in
          sim.ui.flash(which, { sound: false, seconds: 40 });
          const animation = document.getElementById('flash').getAnimations()[0];
          animation.pause();
          animation.currentTime = 40000 * 0.3;
        }, kind);
        await shot.page.screenshot({ path: path.join(ARTIFACTS, `ring-flash-${kind}-${size}.png`) });
      }
      shot.assertNoErrors();
    } finally {
      await shot.close();
    }
  }
});
