// Crash debrief (js/features/debrief, PLAN 1.6): scripted crashes, and the crash screen says why next to
// Rewind 30 s; it follows a rewind and a second crash, and leaves other result screens alone.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';
import { restoreDefaults } from '../harness/flights.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');

let game;
before(async () => {
  game = await launchGame();
  await game.evaluate(installPageHelpers);
});
after(async () => {
  if (!game) return;
  await game.evaluate(restoreDefaults);
  await game.close();
});

/**
 * Page-side: scripted crashes over the water at home (and toward the nearest hill), each a reset and a stateless
 * pilot, and a reading of the crash screen.
 */
function installPageHelpers() {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const FLOAT_OFFSET_M = 2.2;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const holdPitch = (deg, throttle, flaps) => (dt, plane) => ({ pitch: clamp((deg * D2R - plane.pitch) * 3, 0.6), roll: -plane.bank, yaw: 0, throttle, flaps });

  /** The first heading from home with open water for 500 m and then ground over 120 m within 3 km. */
  function headingToHill() {
    let best = null;
    for (let heading = 0; heading < 360; heading += 10) {
      const dx = Math.sin(heading * D2R);
      const dz = -Math.cos(heading * D2R);
      let water = true;
      for (let d = 0; d <= 500; d += 50) if (sim.world.heightAt(dx * d, dz * d) > -2) water = false;
      if (!water) continue;
      for (let d = 600; d < 3000; d += 50) {
        if (sim.world.heightAt(dx * d, dz * d) > 120) {
          if (!best || d < best.d) best = { heading, d };
          break;
        }
      }
    }
    return best ? best.heading : null;
  }

  const scenarios = {
    // full power, stick forward, from 120 m: into the water nose first
    dive: { reset: { y: FLOAT_OFFSET_M + 120, speed: 45 }, pilot: () => ({ pitch: -0.6, roll: 0, yaw: 0, throttle: 1, flaps: 0 }) },
    // flaps 30 from 5 m, nose held 6 degrees down: the float bows dig in
    noseDown: { reset: { y: FLOAT_OFFSET_M + 5, speed: 36 }, pilot: holdPitch(-6, 0.3, 2) },
    // power off and the nose held 20 degrees up from 40 m: it stalls and drops onto the water
    stall: { reset: { y: FLOAT_OFFSET_M + 40, speed: 32 }, pilot: holdPitch(20, 0, 1) },
    // level at 60 m, cruise power, straight at the nearest hill
    hill: {
      reset: { y: FLOAT_OFFSET_M + 60, speed: 45 },
      pilot: (dt, plane) => ({ pitch: clamp((60 - (plane.pos.y - FLOAT_OFFSET_M)) * 0.01 - plane.vs * 0.05, 0.4), roll: -plane.bank, yaw: 0, throttle: 0.6, flaps: 0 }),
    },
  };

  function screen() {
    const shown = id => !document.getElementById(id).hidden;
    const box = el => {
      const rect = el.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
    };
    const note = document.querySelector('#r-notes .debrief');
    return {
      mode: sim.mode(),
      result: shown('result'),
      title: document.getElementById('r-title').textContent,
      reason: document.getElementById('r-text').textContent,
      notes: document.getElementById('r-notes').children.length,
      heading: note ? note.querySelector('.db-h').textContent : null,
      lines: note ? [...note.querySelectorAll('.db-line')].map(line => line.textContent) : [],
      cause: note ? note.dataset.cause : null,
      noteBox: note ? box(note) : null,
      rewind: shown('r-rewind') ? box(document.getElementById('r-rewind')) : null,
      viewport: { width: innerWidth, height: innerHeight },
    };
  }

  /** Puts the aircraft in the air at home, flies the scenario until the crash screen: { crash, debrief, screen }. */
  function crash(name, headingDeg = 0) {
    const scenario = scenarios[name];
    const heading = name === 'hill' ? headingToHill() : headingDeg;
    sim.debug.reset(Object.assign({ x: 0, z: 0, headingDeg: heading }, scenario.reset));
    return flyToCrash(scenario.pilot);
  }

  /** Flies on with a pilot from where the aircraft is until the crash screen comes up. */
  function flyToCrash(pilot) {
    let event = null;
    const stop = sim.on('crash', payload => {
      event = payload;
    });
    sim.debug.setPilot(pilot);
    for (let i = 0; i < 400 && sim.mode() === 'fly'; i++) sim.debug.advance(0.25);
    stop();
    sim.debug.setPilot(null);
    return { crash: event, debrief: sim.service('debrief').last(), screen: screen() };
  }

  window.db = { crash, flyToCrash, screen, scenarios, headingToHill };
}

function assertDebriefShown(flown, cause, heading) {
  assert.ok(flown.crash, 'crashed');
  assert.equal(flown.screen.mode, 'result');
  assert.equal(flown.screen.title, 'Crashed');
  assert.equal(flown.screen.reason, flown.crash.reason + '.', 'the reason line stays');
  assert.equal(flown.debrief.cause, cause, flown.debrief.heading + ' / ' + flown.crash.reason);
  assert.equal(flown.screen.heading, heading);
  assert.equal(flown.screen.cause, cause);
  assert.equal(flown.screen.notes, 1);
  assert.ok(flown.screen.lines.length >= 1 && flown.screen.lines.length <= 3, flown.screen.lines.join(' / '));
  assert.ok(flown.screen.rewind, 'Rewind 30 s is offered');
  assert.ok(flown.screen.rewind.bottom <= flown.screen.viewport.height && flown.screen.rewind.top >= 0, 'Rewind 30 s in view');
  assert.ok(flown.screen.noteBox.bottom <= flown.screen.rewind.top, 'the debrief sits above the buttons');
}

test('a fast, steep dive into the water: the crash screen says so, with the sink and the power', async () => {
  await game.startTask('free', { seed: 3 });
  const flown = await game.evaluate(() => window.db.crash('dive'));
  assertDebriefShown(flown, 'dive', 'Why: steep dive into the water');
  assert.match(flown.screen.lines[0], /^Sink [\d,]+ ft\/min, nose \d+° down — level off well above the water/);
  assert.ok(flown.screen.lines.some(line => /^Power 100% in the dive/.test(line)), flown.screen.lines.join(' / '));
  await game.screenshot(path.join(ARTIFACTS, 'debrief-dive-desktop.png'));
});

test('a nose-down touchdown: the floats dug in', async () => {
  await game.startTask('free', { seed: 3 });
  const flown = await game.evaluate(() => window.db.crash('noseDown'));
  assert.match(flown.crash.reason, /nose-down touchdown/);
  assertDebriefShown(flown, 'nose-down', 'Why: nose-down touchdown: the floats dug in');
  assert.match(flown.screen.lines[0], /^Nose \d+° down at the water — flare to about 5° nose-up/);
});

test('a stall from low height names the stall and the airspeed it fell to', async () => {
  await game.startTask('free', { seed: 3 });
  const flown = await game.evaluate(() => window.db.crash('stall'));
  assertDebriefShown(flown, 'stall', 'Why: stalled too low to recover');
  assert.match(flown.screen.lines[0], /^Airspeed fell to \d+ kt — stall is about 52 kt; keep 60 or more/);
  assert.ok(flown.screen.lines.some(line => /^Power 0% at \d+ kt/.test(line)), 'power was off');
  await game.screenshot(path.join(ARTIFACTS, 'debrief-stall-desktop.png'));
});

test('flying level into a hillside: rising ground', async () => {
  await game.startTask('free', { seed: 3 });
  assert.notEqual(await game.evaluate(() => window.db.headingToHill()), null, 'a hill near home');
  const flown = await game.evaluate(() => window.db.crash('hill'));
  assertDebriefShown(flown, 'rising-ground', 'Why: flew into rising ground');
  assert.match(flown.screen.lines[0], /^Ground rose [\d,]+ ft in 10 s; you/);
});

test('after a rewind the debrief is gone; a second crash brings its own', async () => {
  await game.startTask('free', { seed: 3 });
  const first = await game.evaluate(() => window.db.crash('stall'));
  assert.equal(first.debrief.cause, 'stall');
  const rewound = await game.evaluate(() => {
    document.getElementById('r-rewind').click();
    return { mode: window.SeaplaneSim.mode(), last: window.SeaplaneSim.service('debrief').last() };
  });
  assert.equal(rewound.mode, 'fly');
  assert.equal(rewound.last, null, 'the crash was undone');
  const second = await game.evaluate(() => window.db.flyToCrash(window.db.scenarios.dive.pilot));
  assert.equal(second.screen.notes, 1, 'one debrief, not two');
  assert.notEqual(second.debrief.cause, 'stall');
  assert.equal(second.screen.cause, second.debrief.cause);
  assert.equal(second.screen.heading, second.debrief.heading);

  // Fly again: the next flight starts clean; its crash has a debrief of its own
  await game.evaluate(() => document.getElementById('r-retry').click());
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('debrief').last()), null);
  const third = await game.evaluate(() => window.db.crash('noseDown'));
  assert.equal(third.screen.notes, 1);
  assert.equal(third.screen.cause, 'nose-down');
});

test('a result screen that is not a crash has no debrief; resultNote is cleared each time', async () => {
  const screens = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.registerTask({
      id: 'debrief-done', title: 'Done at once', tag: 'Test', brief: '',
      update(ctx) {
        if (ctx.time > 0.5) ctx.complete('Done.', []);
      },
    });
    const notes = [];
    const stop = sim.on('result:show', info => {
      notes.push(info);
      sim.ui.resultNote('test', 'A note for ' + info.id);
    });
    sim.startTask('debrief-done');
    sim.debug.advance(2);
    const complete = window.db.screen();
    const testNotes = [...document.querySelectorAll('#r-notes .r-note')].map(note => note.textContent);
    document.getElementById('r-retry').click();
    sim.debug.advance(2);
    const again = document.querySelectorAll('#r-notes .r-note').length;
    stop();
    sim.ui.resultNote('test', null);
    return { complete, testNotes, again, notes };
  });
  assert.equal(screens.complete.mode, 'result');
  assert.equal(screens.complete.heading, null, 'no debrief');
  assert.deepEqual(screens.testNotes, ['A note for debrief-done']);
  assert.equal(screens.again, 1, 'the second screen has only its own note');
  assert.deepEqual(screens.notes.map(info => [info.id, info.ok, info.crashed]), [['debrief-done', true, false], ['debrief-done', true, false]]);
});

test('on a phone the debrief fits above Rewind 30 s', async () => {
  await game.setSize('phone');
  try {
    for (const [name, cause] of [['dive', 'dive'], ['hill', 'rising-ground'], ['noseDown', 'nose-down']]) {
      await game.startTask('free', { seed: 3 });
      const flown = await game.evaluate(scenario => window.db.crash(scenario), name);
      assertDebriefShown(flown, cause, flown.debrief.heading);
      assert.ok(flown.screen.noteBox.right <= flown.screen.viewport.width, 'no sideways overflow');
      await game.screenshot(path.join(ARTIFACTS, `debrief-${name}-phone.png`));
    }
  } finally {
    await game.setSize('desktop');
  }
  game.assertNoErrors();
});
