// The governor of the picture (model/governor.js) against made-up devices: each has a screen that shows a frame
// on its own refreshes, and a picture that takes so many milliseconds at each level. The tests fly them for
// minutes and look at where the level goes and how often it moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GOVERNOR, VERDICT, createGovernor, governorFrame, startFlight, resumeFlight, setBounds, forceLevel, barLevel, budgetMs, capped,
} from '../../js/model/governor.js';

const HZ60 = 1000 / 60, HZ120 = 1000 / 120, HZ90 = 1000 / 90, HZ30 = 1000 / 30;
const LEVELS = 10;

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * Flies `g` on a device for `seconds`. device: { refreshMs, capMs (the screen gives a frame no more often than
 * this), cost(level, t) ms to draw a frame, extra(t, i) ms added to a frame for a hitch, busy(t) }.
 * A frame is shown on the first refresh after it is drawn; a frame the governor asked not to draw costs 1 ms.
 * Returns the log: { changes: [{ t, from, to }], blanks, frames, late }.
 */
function fly(g, device, seconds, log = { changes: [], blanks: 0, frames: 0, t: 0, longestBlankRun: 0 }) {
  const period = Math.max(device.refreshMs || HZ60, device.capMs || 0);
  const end = log.t + seconds * 1000;
  let blankRun = 0;
  let work = device.cost(g.level, log.t);
  while (log.t < end) {
    let dt = Math.max(1, Math.ceil(work / period - 1e-9)) * period;
    if (device.extra) dt += device.extra(log.t, log.frames);
    log.t += dt;
    log.frames++;
    const before = g.level;
    const change = governorFrame(g, dt, device.busy ? device.busy(log.t) : false);
    assert.equal(g.level - before, change, 'the change returned is the change made');
    assert.ok(g.frozen || (g.level >= g.min && g.level <= g.max), 'inside its bounds');
    if (change !== 0) log.changes.push({ t: log.t, from: before, to: g.level });
    blankRun = g.blank ? blankRun + 1 : 0;
    if (g.blank) log.blanks++;
    log.longestBlankRun = Math.max(log.longestBlankRun, blankRun);
    work = g.blank ? 1 : device.cost(g.level, log.t);
  }
  return log;
}
const ups = log => log.changes.filter(change => change.to > change.from);
const downs = log => log.changes.filter(change => change.to < change.from);
/**
 * Feeds `g` frame lengths straight from `next(i, g, t)` for `seconds`, as a browser's clock would give them.
 * Returns { changes: ['seconds:level'], blanks, frames, realFps }.
 */
function feed(g, next, seconds, busy = false) {
  const log = { changes: [], blanks: 0, frames: 0, t: 0, realFps: 0 };
  while (log.t < seconds * 1000) {
    const dt = next(log.frames++, g, log.t);
    log.t += dt;
    if (governorFrame(g, dt, typeof busy === 'function' ? busy(log.t) : busy) !== 0) log.changes.push({ t: log.t, to: g.level });
    if (g.blank) log.blanks++;
  }
  log.realFps = log.frames / log.t * 1000;
  return log;
}
/**
 * A clock that stamps each frame up to a few milliseconds early or late (standard deviation `sd`) and in whole
 * milliseconds: the frames come every `period` exactly, and their lengths as read do not.
 */
function unevenClock(period, sd, seed) {
  const random = seeded(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(2 * Math.PI * random());
  let before = 0;
  return () => {
    const off = gauss() * sd;
    const dt = Math.max(1, Math.round(period + off - before));
    before = off;
    return dt;
  };
}
/**
 * For feed(): a device shown on a screen of `period`, read by a clock in whole milliseconds that stamps each frame
 * up to `jitter` ms late. cost(level, t) is the ms a frame takes to draw; a frame not drawn takes 1.
 */
function stamped(cost, { period = HZ60, jitter = 0, seed = 1 } = {}) {
  const random = seeded(seed);
  let t = 0, last = 0;
  return (i, g) => {
    for (;;) {
      const work = g.blank ? 1 : cost(g.level, t);
      t += Math.max(1, Math.ceil(work / period - 1e-9)) * period;
      const stamp = Math.round(t + random() * jitter);
      if (stamp <= last) continue;
      const dt = stamp - last;
      last = stamp;
      return dt;
    }
  };
}
/** A device whose picture takes `base` ms at level 0 and `step` ms more for every level. */
const linear = (base, step) => level => base + step * level;

test('a fast device climbs to the top one level at a time, slowly, and never comes down', () => {
  const g = createGovernor({ levels: LEVELS, level: 3 });
  const log = fly(g, { cost: () => 8 }, 120);
  assert.equal(g.level, LEVELS - 1);
  assert.equal(downs(log).length, 0);
  assert.equal(ups(log).length, 6);
  for (let i = 1; i < log.changes.length; i++) {
    const apart = log.changes[i].t - log.changes[i - 1].t;
    assert.ok(apart >= GOVERNOR.SETTLE_MS + GOVERNOR.UP_WINDOWS * GOVERNOR.WINDOW_MS - 50, `ups are ${Math.round(apart)} ms apart`);
  }
  assert.ok(log.changes[0].t >= GOVERNOR.START_GRACE_MS + GOVERNOR.UP_WINDOWS * GOVERNOR.WINDOW_MS - 50, 'not before it has held for eight seconds');
  assert.equal(log.blanks, 0, 'no frame is left undrawn on a device that keeps up');
  assert.equal(g.settled, LEVELS - 1);
});

test('a slow device comes down quickly to the level it holds, and tries the next one up rarely', () => {
  // levels 0 to 3 take under 16.7 ms; 4 and over miss the refresh and come at 30 a second
  const device = { cost: linear(6, 3) };
  const g = createGovernor({ levels: LEVELS, level: 8 });
  const log = fly(g, device, 20);
  assert.equal(g.level, 3, 'down five levels in twenty seconds');
  assert.equal(ups(log).length, 0);
  assert.equal(log.blanks, GOVERNOR.PROBE_BLANKS, 'one look at the screen with nothing drawn before the first step down');
  for (let i = 1; i < log.changes.length; i++) {
    assert.ok(log.changes[i].t - log.changes[i - 1].t >= GOVERNOR.SETTLE_MS, 'never two changes within the settling time');
  }
  assert.equal(g.settled, 3);
  // ten minutes more: level 4 is tried once more, after 30 s, fails again, and is then left alone for the flight
  const later = fly(g, device, 600, { changes: [], blanks: 0, frames: 0, t: log.t, longestBlankRun: 0 });
  assert.equal(g.level, 3);
  assert.deepEqual(later.changes.map(change => change.to), [4, 3], 'one try');
  assert.ok(later.changes[0].t - log.changes[log.changes.length - 1].t > 30000, 'not within half a minute of its failing');
  assert.ok(later.changes[1].t - later.changes[0].t <= GOVERNOR.SETTLE_MS + 2 * GOVERNOR.WINDOW_MS, 'back down within two seconds');
  assert.equal(later.blanks, 0, 'and the screen is not timed again');
  assert.equal(g.settled, 3, 'a level on trial is never what is remembered');
  // a new flight (another mission, lighter perhaps) may try it again: twice, the second time after a longer wait
  startFlight(g);
  const next = fly(g, device, 900, { changes: [], blanks: 0, frames: 0, t: later.t, longestBlankRun: 0 });
  const tries = ups(next);
  assert.equal(tries.length, 2);
  assert.ok(tries[1].t - tries[0].t > 110000, `${Math.round((tries[1].t - tries[0].t) / 1000)} s between them`);
  assert.equal(g.level, 3);
});

test('a borderline device (one frame in thirty late) is left alone', () => {
  const random = seeded(7);
  const g = createGovernor({ levels: LEVELS, level: 5, max: 5 });
  const log = fly(g, { cost: () => (random() < 0.033 ? 20 : 10) }, 300);
  assert.equal(log.changes.length, 0);
  assert.equal(log.blanks, 0);
});

test('never quite smooth is not left for ever: ten seconds over 1.05 budgets and the level goes down one', () => {
  // at level 5 and over every ninth frame is late: 54 a second, and no second of it holds or fails
  let frames = 0;
  const ninth = level => (level >= 5 && ++frames % 9 === 0 ? 20 : 10);
  const g = createGovernor({ levels: LEVELS, level: 6, max: 6, base: 3 });
  let log = fly(g, { cost: ninth }, 45);
  assert.deepEqual(log.changes.map(change => change.to), [5, 4]);
  assert.ok(log.changes[0].t >= GOVERNOR.START_GRACE_MS + GOVERNOR.GREY_WINDOWS * GOVERNOR.WINDOW_MS - 50, 'not before ten seconds of it');
  assert.ok(log.changes[1].t - log.changes[0].t >= GOVERNOR.GREY_WINDOWS * GOVERNOR.WINDOW_MS, 'nor the next step');
  assert.equal(g.settled, 4);
  assert.equal(log.blanks, 0);
  // the level given up is barred like one that failed: tried once more after half a minute, then left for the flight
  log = fly(g, { cost: ninth }, 600, { changes: [], blanks: 0, frames: 0, t: log.t, longestBlankRun: 0 });
  assert.deepEqual(log.changes.map(change => change.to), [5, 4]);
  // every level like that: down to the base level and no further by this rule (under it go the ground and the clouds)
  const all = createGovernor({ levels: LEVELS, level: 5, max: 5, base: 3 });
  log = fly(all, { cost: () => (++frames % 9 === 0 ? 20 : 10) }, 300);
  assert.equal(all.level, 3);
  assert.equal(downs(log).length, 2);
  // a share of long frames that an uneven clock makes, with the average at 60, is not it
  const uneven = createGovernor({ levels: LEVELS, level: 5, max: 5, base: 3 });
  log = feed(uneven, unevenClock(HZ60, 5, 4), 300);
  assert.equal(log.changes.length, 0);
  // and a screen capped at 30 is not it either
  const cap = createGovernor({ levels: LEVELS, level: 5, max: 5, base: 3 });
  log = fly(cap, { capMs: HZ30, cost: () => (++frames % 9 === 0 ? 40 : 10) }, 120);
  assert.ok(capped(cap));
  assert.equal(log.changes.length, 0);
});

test('a device that drops one frame in four comes down, and does not flap', () => {
  const random = seeded(11);
  // at level 5 and over a quarter of the frames miss their refresh; under it none do
  const g = createGovernor({ levels: LEVELS, level: 5 });
  const log = fly(g, { cost: level => (level >= 5 && random() < 0.25 ? 20 : 10) }, 600);
  assert.equal(log.changes[0].to, 4);
  assert.ok(log.changes[0].t < 5000, 'down within five seconds');
  assert.equal(g.level, 4);
  assert.ok(log.changes.length <= 11, `${log.changes.length} changes in ten minutes`);
  assert.equal(log.blanks, 0, 'frames that are only sometimes late need no look at the screen');
});

test('a hitch now and then does not count: a tile loading, the garbage collector, the page coming back', () => {
  const g = createGovernor({ levels: LEVELS, level: 9 });
  const device = {
    cost: () => 10,
    extra: (t, i) => (i % 120 === 60 ? 110 : 0) + (i % 600 === 300 || i % 600 === 301 ? 60 : 0) + (i === 2000 ? 2500 : 0),
  };
  const log = fly(g, device, 120);
  assert.equal(log.changes.length, 0);
  assert.equal(g.level, 9);
  assert.equal(log.blanks, 0);
});

test('an uneven clock is not slowness: sixty frames a second hold, however they are stamped', () => {
  // whole milliseconds, as some browsers give them: 16, 17, 17
  const coarse = createGovernor({ levels: LEVELS, level: 7 });
  let log = feed(coarse, i => [16, 17, 17][i % 3], 120);
  assert.equal(coarse.level, LEVELS - 1, 'it climbs as on any fast device');
  assert.equal(log.changes.filter(change => change.to < 7).length, 0);
  for (const sd of [1, 2, 3, 4, 5]) {
    const g = createGovernor({ levels: LEVELS, level: 7 });
    log = feed(g, unevenClock(HZ60, sd, 40 + sd), 180);
    assert.ok(g.level >= 7, `stamps ${sd} ms off: level ${g.level + 1}`);
    assert.equal(log.changes.filter(change => change.to < 7).length, 0, `stamps ${sd} ms off: never under where it began`);
    assert.equal(log.blanks, 0);
    assert.ok(Math.abs(g.stats.fps - 60) < 1.5, `and the read-out says ${g.stats.fps.toFixed(1)}`);
  }
  // up to 3 ms off it climbs as if the clock were even
  const even = createGovernor({ levels: LEVELS, level: 3 });
  feed(even, unevenClock(HZ60, 3, 9), 120);
  assert.equal(even.level, LEVELS - 1);
  // and a screen held to 30 is still seen for what it is through such a clock
  const held = createGovernor({ levels: LEVELS, level: 7 });
  log = feed(held, unevenClock(HZ30, 3, 5), 60);
  assert.equal(log.changes.length, 0);
  assert.ok(capped(held));
  assert.equal(log.blanks, GOVERNOR.PROBE_BLANKS);
});

test('real slowness is seen through an uneven clock as soon as through an even one', () => {
  // at level 4 a quarter of the frames take two refreshes, and a tenth more of them with every level over it
  const times = [];
  for (const sd of [0, 3]) {
    const g = createGovernor({ levels: LEVELS, level: 7 });
    const random = seeded(77), clock = unevenClock(HZ60, sd, 78);
    const log = feed(g, (i, gov) => (random() < 0.25 + 0.1 * (gov.level - 4) && gov.level > 3 ? HZ60 : 0) + (sd ? clock() : HZ60), 60);
    assert.equal(g.level, 3, `stamps ${sd} ms off`);
    const down = log.changes.filter(change => change.to <= 3)[0];
    times.push(down.t / 1000);
    assert.ok(log.changes[0].t < 5000, `stamps ${sd} ms off: the first step within five seconds`);
  }
  assert.ok(times[0] < 20 && times[1] < 20 && Math.abs(times[1] - times[0]) < 6, `at the level it holds after ${times.map(Math.round).join(' and ')} s`);
});

test('regular stutter is slowness: only one hitch in a second is forgiven', () => {
  // every other frame takes three refreshes: 29 frames a second, whatever the short ones look like (every
  // third frame one level down, every fourth under that: a lighter picture stutters less)
  const g = createGovernor({ levels: LEVELS, level: 7 });
  let log = feed(g, (i, gov) => (!gov.blank && gov.level > 2 && i % (9 - gov.level) === 0 ? 51 : 17), 60);
  assert.equal(g.level, 2, 'down to where it stops');
  assert.ok(log.changes[0].t < 6000, `the first step at ${Math.round(log.changes[0].t)} ms`);
  // the read-out counts all the time that passed
  const shown = createGovernor({ levels: LEVELS, level: 7, min: 7 });
  log = feed(shown, i => (i % 2 ? 51 : 17), 20);
  assert.ok(Math.abs(shown.stats.fps - log.realFps) < 1 && shown.stats.fps < 31, `${shown.stats.fps.toFixed(1)} shown, ${log.realFps.toFixed(1)} real`);
  assert.ok(shown.stats.longShare > 0.45);
  assert.ok(shown.verdict === VERDICT.BAD || shown.verdict === VERDICT.FAIL);
  // one frame in three
  const third = createGovernor({ levels: LEVELS, level: 7 });
  feed(third, (i, gov) => (gov.level > 2 && i % (10 - gov.level) === 0 ? 51 : 17), 60);
  assert.equal(third.level, 2);
  // a 120 Hz screen whose average is fine and which stutters all the same: one frame in four takes 50 ms (in
  // five and in six on the next levels down)
  const fine = createGovernor({ levels: LEVELS, level: 7 });
  log = feed(fine, (i, gov) => (gov.level > 4 && i % (11 - gov.level) === 0 ? 50 : HZ120), 60);
  assert.ok(fine.level <= 4, `level ${fine.level + 1}`);
  // while one real hitch a second, on a device that otherwise keeps up, changes nothing
  const hitching = createGovernor({ levels: LEVELS, level: 7, max: 7 });
  log = feed(hitching, i => (i % 60 === 59 ? 120 : HZ60), 60);
  assert.equal(log.changes.length, 0);
  assert.equal(hitching.verdict, VERDICT.HOLD);
});

test('stutter that the picture does not cause is not chased down the ladder: two steps for nothing are given back', () => {
  // every other frame takes three refreshes at every level: the game's own sums, not the picture
  const stutter = i => (i % 2 ? 51 : 17);
  const g = createGovernor({ levels: LEVELS, level: 5, base: 3 });
  let log = feed(g, stutter, 600);
  assert.deepEqual(log.changes.map(change => change.to), [4, 3, 5], 'two steps down, and back up to where it was');
  assert.ok(log.changes[2].t < 10000, `given back after ${Math.round(log.changes[2].t)} ms`);
  assert.equal(g.settled, 5, 'the lower levels are never what is remembered');
  assert.equal(g.fails[5] + g.fails[4], 0, 'and no level is marked as failed');
  assert.equal(log.blanks, 0);
  // the stutter stops: it climbs as ever
  log = feed(g, () => HZ60, 30);
  assert.ok(g.level > 5);
  // while it is held, frames that get clearly worse than they were two levels down are the picture's after all
  const worse = createGovernor({ levels: LEVELS, level: 6, base: 3 });
  log = feed(worse, stutter, 30);
  assert.equal(worse.level, 6);
  log = feed(worse, (i, gov) => (gov.level > 4 && !gov.blank ? 51 : 17), 30);
  assert.equal(worse.level, 4, 'let go, and down to where it holds');
  // a new flight looks again
  const again = createGovernor({ levels: LEVELS, level: 5, base: 3 });
  feed(again, stutter, 30);
  startFlight(again);
  log = feed(again, stutter, 30);
  assert.deepEqual(log.changes.map(change => change.to), [4, 3, 5]);
  // every frame late says nothing (30 a second is what a picture a little too heavy looks like, and one far too
  // heavy): that is gone down through, as far as it takes
  const locked = createGovernor({ levels: LEVELS, level: 8 });
  fly(locked, { cost: linear(6, 3) }, 20);
  assert.equal(locked.level, 3);
  // and a step that did bring frames is kept: 20, 22 and 28 a second, then 60
  const helped = createGovernor({ levels: LEVELS, level: 6 });
  const one = [0, 0, 0, 0, 3, 4, 5];           // a frame in so many is on time; the others take three refreshes
  log = feed(helped, (i, gov) => (one[gov.level] && i % one[gov.level] ? 51 : 17), 30);
  assert.deepEqual(log.changes.map(change => change.to), [5, 4, 3]);
  assert.equal(helped.settled, 3);
});

test('a level stepped down to is remembered once it has shown itself the better for it', () => {
  // levels 3 and under hold; over that every frame takes two refreshes
  const g = createGovernor({ levels: LEVELS, level: 6 });
  const seen = [];
  feed(g, (i, gov) => { seen.push(gov.settled); return gov.blank || gov.level <= 3 ? HZ60 : 2 * HZ60; }, 20);
  assert.equal(g.level, 3);
  assert.equal(g.settled, 3);
  assert.ok(seen.every((settled, i) => i === 0 || settled <= seen[i - 1]), 'it only comes down');
  assert.ok(!seen.includes(5), 'one step alone is not yet known to have helped');
  // at the bottom of the range, still failing: that is what is known of the device
  const bottom = createGovernor({ levels: LEVELS, level: 1 });
  feed(bottom, (i, gov) => (gov.blank ? HZ60 : 2 * HZ60), 20);
  assert.equal(bottom.level, 0);
  assert.equal(bottom.settled, 0);
});

test('a stall now and then does not hide a slow picture', () => {
  // 30 frames a second at level 4 and over, and the game stalls for a quarter of a second every 2.4 s
  const g = createGovernor({ levels: LEVELS, level: 7 });
  const log = feed(g, (i, gov) => (i % 65 === 64 ? 260 : gov.blank || gov.level < 4 ? 17 : 33), 60);
  assert.equal(g.level, 3);
  assert.ok(log.changes[0].t < 8000, `the first step at ${Math.round(log.changes[0].t)} ms`);
  // and with stalls as long as the page being away (0.6 s), every 3 s
  const away = createGovernor({ levels: LEVELS, level: 7 });
  feed(away, (i, gov) => (i % 80 === 79 ? 600 : gov.blank || gov.level < 4 ? 17 : 33), 90);
  assert.equal(away.level, 3);
});

test('the first frames of a flight and the frames after a pause say nothing', () => {
  const g = createGovernor({ levels: LEVELS, level: 9 });
  let log = fly(g, { cost: (level, t) => (t < 1300 ? 90 : 10) }, 30);
  assert.equal(log.changes.length, 0, 'shaders and tiles at the start');
  resumeFlight(g);
  log = fly(g, { cost: (level, t) => (t < log.t + 400 ? 45 : 10) }, 30, { ...log, changes: [] });
  assert.equal(log.changes.length, 0, 'the menu closing');
  startFlight(g);
  log = fly(g, { cost: (level, t) => (t < log.t + 1300 ? 45 : 10) }, 30, { ...log, changes: [] });
  assert.equal(log.changes.length, 0, 'a new flight');
});

test('but slowness that stays is slowness, however slow', () => {
  // 12 frames a second: every frame is over the hitch length, and still it must count
  const g = createGovernor({ levels: LEVELS, level: 6 });
  const log = fly(g, { cost: level => (level > 2 ? 80 : 10) }, 30);
  assert.equal(g.level, 2);
  assert.ok(log.changes[0].t < 5000, `first step down at ${Math.round(log.changes[0].t)} ms`);
  // three frames a second: every frame is as long as the page having been away, and that must count too
  const crawl = createGovernor({ levels: LEVELS, level: 4 });
  const crawled = fly(crawl, { cost: level => (level > 1 ? 330 : 10) }, 40);
  assert.equal(crawl.level, 1);
  assert.equal(crawled.blanks, GOVERNOR.PROBE_BLANKS);
});

test('a screen capped at 30 a second is not a heavy picture: one look, no change, no climbing', () => {
  const g = createGovernor({ levels: LEVELS, level: 5 });
  const cappedScreen = { capMs: HZ30, cost: () => 8 };
  const log = fly(g, cappedScreen, 170);
  assert.equal(log.changes.length, 0, 'the level stays');
  assert.equal(log.blanks, GOVERNOR.PROBE_BLANKS, 'five frames not drawn, once');
  assert.equal(log.longestBlankRun, GOVERNOR.PROBE_BLANKS);
  assert.ok(capped(g));
  assert.ok(Math.abs(budgetMs(g) - HZ30) < 0.5, 'the screen\'s own frame time is the budget');
  assert.equal(g.verdict, VERDICT.HOLD);
  // the cap goes (power saving off) and the picture is light enough: frames come faster, and that is seen at once
  const freed = fly(g, { cost: () => 8 }, 60, { ...log, changes: [], blanks: 0 });
  assert.ok(!capped(g));
  assert.ok(Math.abs(budgetMs(g) - HZ60) < 0.5);
  assert.ok(g.level > 5, 'and it climbs again');
  assert.equal(downs(freed).length, 0);
  assert.equal(freed.blanks, 0);
});

test('a capped screen that is also given too heavy a picture comes down under the cap', () => {
  const g = createGovernor({ levels: LEVELS, level: 8 });
  // 30 a second at best; levels over 5 take 40 ms and come at 15
  const log = fly(g, { capMs: HZ30, cost: level => (level > 5 ? 40 : 8) }, 60);
  assert.equal(g.level, 5);
  assert.ok(capped(g));
  assert.equal(ups(log).length, 0);
});

test('a cap that goes while the picture is too heavy for 60 is found at the next look at the screen', () => {
  const g = createGovernor({ levels: LEVELS, level: 6 });
  fly(g, { capMs: HZ30, cost: () => 8 }, 30);
  assert.ok(capped(g) && g.level === 6);
  // no cap now, but level 6 takes 25 ms: frames still come at 30, and nothing in them says the cap has gone
  const device = { cost: level => (level > 3 ? 25 : 10) };
  const log = fly(g, device, GOVERNOR.CAP_RECHECK_MS / 1000 + 30, { changes: [], blanks: 0, frames: 0, t: 30000, longestBlankRun: 0 });
  assert.ok(!capped(g), 'the screen was timed again');
  assert.equal(g.level, 3);
  assert.ok(log.blanks <= 2 * GOVERNOR.PROBE_BLANKS);
});

test('coming back to the page with a capped screen, the cap is looked at again', () => {
  const g = createGovernor({ levels: LEVELS, level: 6 });
  fly(g, { capMs: HZ30, cost: () => 8 }, 20);
  assert.ok(capped(g));
  governorFrame(g, 5000, false);       // the page was away
  const log = fly(g, { cost: level => (level > 3 ? 25 : 10) }, 20, { changes: [], blanks: 0, frames: 0, t: 30000, longestBlankRun: 0 });
  assert.ok(!capped(g));
  assert.equal(g.level, 3);
  assert.equal(log.blanks, GOVERNOR.PROBE_BLANKS);
});

test('a cap that comes on in flight (heat, power saving) takes two levels off once, and gives them back when it goes', () => {
  // a minute at 60: from level 8 it climbs to the top. Then the screen gives 30, whatever is drawn
  const g = createGovernor({ levels: LEVELS, level: 7 });
  let log = feed(g, () => 17, 60);
  assert.equal(g.level, 9);
  log = feed(g, () => 33, 600);
  assert.deepEqual(log.changes.map(change => change.to), [7], 'two levels down, once');
  assert.ok(log.changes[0].t < 5000, `within five seconds (${Math.round(log.changes[0].t)} ms)`);
  assert.ok(capped(g));
  assert.equal(g.settled, 9, 'the level it had proven is still what is remembered');
  assert.equal(g.fails[9] + g.fails[8], 0, 'and no level is marked as failed');
  assert.equal(g.verdict, VERDICT.HOLD);
  // the cap goes: the two levels come back
  log = feed(g, () => 17, 60);
  assert.equal(g.level, 9);
  assert.ok(!capped(g));
  // a second cap is a second relief
  log = feed(g, () => 33, 60);
  assert.deepEqual(log.changes.map(change => change.to), [7]);
  // a screen that was capped from the start gave no reason to think the picture was held at 60: nothing moves
  const fromStart = createGovernor({ levels: LEVELS, level: 7 });
  log = feed(fromStart, () => 33, 120);
  assert.equal(log.changes.length, 0);
  // nor does it go under the base level, the picture every device is known to draw: from one over it, one down;
  // at it or under it, nothing
  for (const [level, to] of [[4, 3], [3, 3], [2, 2]]) {
    const low = createGovernor({ levels: LEVELS, level, max: level, base: 3 });
    feed(low, () => 17, 30);
    feed(low, () => 33, 60);
    assert.ok(capped(low));
    assert.equal(low.level, to, `from ${level}`);
  }
  // and near the bottom of the range it goes no lower than the range
  const high = createGovernor({ levels: LEVELS, level: 8, min: 7 });
  feed(high, () => 17, 30);
  feed(high, () => 33, 60);
  assert.equal(high.level, 7);
});

test('a clock in whole milliseconds does not make 30 a second count as on time', () => {
  // twenty light seconds, then levels 4 and over take 20 ms: 30 a second on a 60 Hz screen, 40 on a 120 Hz one.
  // The frames with nothing drawn read 16 or 17 ms (8 or 9), never 16.7: 16 is one refresh, not a half of two
  const heavy = (level, t) => (t > 20000 && level >= 4 ? 20 : 6);
  for (const period of [HZ60, HZ120]) {
    for (const jitter of [0, 2, 5]) {
      for (let seed = 1; seed <= 40; seed++) {
        const g = createGovernor({ levels: LEVELS, level: 5, max: 5 });
        const log = feed(g, stamped(heavy, { period, jitter, seed }), 50);
        const where = `${Math.round(1000 / period)} Hz, jitter ${jitter}, seed ${seed}`;
        assert.equal(g.level, 3, `${where}: down to the level that holds`);
        assert.equal(log.blanks, GOVERNOR.PROBE_BLANKS, `${where}: one look at the screen`);
        assert.ok(!capped(g) && budgetMs(g) < 19, `${where}: the budget is still 1/60 s (${budgetMs(g).toFixed(1)} ms)`);
      }
    }
  }
});

test('heat that comes after a level was proven brings it back down, through a clock in whole milliseconds', () => {
  // level 6 takes 16.2 ms and is climbed to and proven; from 120 s every frame takes a third more, and only
  // level 2 still fits (15.2 ms)
  const hot = (level, t) => (9 + 1.2 * level) * (t < 120000 ? 1 : 1.33);
  for (const jitter of [0, 5]) {
    for (let seed = 1; seed <= 20; seed++) {
      const g = createGovernor({ levels: LEVELS, level: 3 });
      const next = stamped(hot, { jitter, seed });
      feed(g, next, 120);
      assert.equal(g.level, 6, `jitter ${jitter}, seed ${seed}: climbed`);
      feed(g, next, 30);
      assert.equal(g.level, 2, `jitter ${jitter}, seed ${seed}: back down within half a minute`);
      const after = feed(g, next, 60);
      assert.ok(after.realFps > 57, `jitter ${jitter}, seed ${seed}: ${after.realFps.toFixed(1)} frames a second after it`);
    }
  }
});

test('what one flight read of the screen is not believed in the next without a second look', () => {
  // a screen capped at 30 in one flight and not in the next: timed again in the first seconds, and free to climb
  const g = createGovernor({ levels: LEVELS, level: 5 });
  fly(g, { capMs: HZ30, cost: () => 8 }, 30);
  assert.ok(capped(g));
  startFlight(g);
  assert.ok(capped(g), 'still believed until it has been looked at');
  let log = fly(g, { cost: level => (level > 5 ? 25 : 8) }, 5);
  assert.ok(!capped(g), 'looked at again, and found gone');
  assert.equal(log.blanks, GOVERNOR.PROBE_BLANKS);
  assert.equal(g.level, 5);
  // and a cap that is still there costs the one look and nothing else
  const still = createGovernor({ levels: LEVELS, level: 5 });
  fly(still, { capMs: HZ30, cost: () => 8 }, 30);
  startFlight(still);
  log = fly(still, { capMs: HZ30, cost: () => 8 }, 30);
  assert.ok(capped(still));
  assert.equal(log.blanks, GOVERNOR.PROBE_BLANKS);
  assert.equal(log.changes.length, 0);
  // any other reading is dropped: a 90 Hz screen is 60 Hz again until its frames show otherwise
  const fast = createGovernor({ levels: LEVELS, level: 5, max: 5 });
  fly(fast, { refreshMs: HZ90, cost: () => 8 }, 10);
  assert.ok(budgetMs(fast) === HZ60 && fast.capMs > 0 && fast.capMs < 12);
  startFlight(fast);
  assert.equal(fast.capMs, 0);
  fly(fast, { refreshMs: HZ90, cost: () => 8 }, 5);
  assert.ok(fast.capMs > 0 && fast.capMs < 12, 'learnt again from two seconds of frames');
});

test('120 Hz: 60 is plenty', () => {
  // frames every other refresh: 60 a second on a screen that could show 120. That holds, and is not chased
  const steady = createGovernor({ levels: LEVELS, level: 9 });
  let log = fly(steady, { refreshMs: HZ120, cost: () => 12 }, 60);
  assert.equal(log.changes.length, 0);
  assert.equal(steady.verdict, VERDICT.HOLD);
  assert.ok(Math.abs(budgetMs(steady) - HZ60) < 0.01);
  // a picture light enough for 120 shows there is room: it climbs sooner than a 60 Hz screen lets it
  const roomy = createGovernor({ levels: LEVELS, level: 3 });
  log = fly(roomy, { refreshMs: HZ120, cost: () => 5 }, 45);
  assert.equal(roomy.level, 9);
  assert.ok(Math.abs(roomy.capMs - HZ120) < 0.5, 'the screen was seen to be a fast one');
  assert.ok(Math.abs(budgetMs(roomy) - HZ60) < 0.01, 'and the budget is still 1/60 s');
  assert.equal(log.blanks, 0);
  // three refreshes a frame is 40 a second: too slow
  const slow = createGovernor({ levels: LEVELS, level: 6 });
  log = fly(slow, { refreshMs: HZ120, cost: level => (level > 4 ? 18 : 12) }, 30);
  assert.equal(slow.level, 4);
});

test('90 Hz: frames of 11 and 22 ms that average under 18 hold; 45 a second does not fail, and goes down slowly', () => {
  const random = seeded(3);
  const mixed = createGovernor({ levels: LEVELS, level: 5, max: 5 });
  let log = fly(mixed, { refreshMs: HZ90, cost: () => (random() < 0.5 ? 13 : 9) }, 60);
  assert.equal(log.changes.length, 0);
  assert.equal(mixed.verdict, VERDICT.HOLD);
  const locked = createGovernor({ levels: LEVELS, level: 5, base: 3 });
  // seen to be a 90 Hz screen first, then every frame takes two refreshes: no second of it fails (22 ms is the
  // first refresh after 16.7), but it is not 60 either, and after ten seconds of it a level is given up
  fly(locked, { refreshMs: HZ90, cost: () => 9 }, 5);
  log = fly(locked, { refreshMs: HZ90, cost: () => 14 }, 60, { changes: [], blanks: 0, frames: 0, t: 5000, longestBlankRun: 0 });
  assert.deepEqual(log.changes.map(change => change.to), [4, 3], 'down to the base level');
  assert.ok(log.changes[0].t - 5000 >= GOVERNOR.GREY_WINDOWS * GOVERNOR.WINDOW_MS - 50);
  assert.equal(log.blanks, 0);
  assert.equal(locked.verdict, VERDICT.GREY);
});

test('a change waits for the pilot\'s hands: up for as long as it takes, down for three seconds at most', () => {
  const up = createGovernor({ levels: LEVELS, level: 3 });
  let log = fly(up, { cost: () => 8, busy: t => t < 40000 }, 39);
  assert.equal(log.changes.length, 0, 'no step up in a fight');
  log = fly(up, { cost: () => 8, busy: () => false }, 3, log);
  assert.equal(up.level, 4, 'and at once after it');
  const down = createGovernor({ levels: LEVELS, level: 6 });
  log = fly(down, { cost: random25(6), busy: () => true }, 20);
  assert.equal(down.level, 5);
  const first = log.changes[0].t;
  assert.ok(first > 5000 && first < 9000, `down after ${Math.round(first)} ms`);
});
test('in a fight that goes on, the wait is served once: five steps down take about fifteen seconds, not thirty', () => {
  for (const ms of [33, 50]) {
    const g = createGovernor({ levels: LEVELS, level: 7 });
    const log = feed(g, (i, gov) => (gov.blank || gov.level < 3 ? 17 : ms), 60, true);
    assert.equal(g.level, 2);
    const times = log.changes.map(change => change.t / 1000);
    assert.equal(times.length, 5);
    assert.ok(times[0] > 5 && times[0] < 9, `the first after ${times[0].toFixed(1)} s`);
    assert.ok(times[4] < 17, `the fifth after ${times[4].toFixed(1)} s`);
    for (let i = 1; i < 5; i++) assert.ok(times[i] - times[i - 1] >= 1.9, 'and still a settled second and a judged one between steps');
  }
  // the fight over and the picture holding, the next slowness in a fight waits again
  const g = createGovernor({ levels: LEVELS, level: 7 });
  let heavy = 4;
  feed(g, (i, gov) => (gov.blank || gov.level < heavy ? 17 : 33), 20, true);
  assert.equal(g.level, 3);
  feed(g, () => 17, 5, false);
  heavy = 2;
  const again = feed(g, (i, gov) => (gov.blank || gov.level < heavy ? 17 : 33), 20, true);
  assert.ok(again.changes[0].t > 4000, `waited ${Math.round(again.changes[0].t)} ms`);
});

/** A quarter of the frames late at `from` and over: slow, but with fast frames among them (no look at the screen). */
function random25(from) {
  const random = seeded(5);
  return level => (level >= from && random() < 0.25 ? 20 : 10);
}

test('the range the player allows is kept, and a level held by hand does not move', () => {
  const low = createGovernor({ levels: LEVELS, level: 9, min: 0, max: 2 });
  assert.equal(low.level, 2, 'starts inside it');
  fly(low, { cost: () => 8 }, 60);
  assert.equal(low.level, 2);
  const high = createGovernor({ levels: LEVELS, level: 9, min: 7, max: 9 });
  fly(high, { cost: linear(6, 3) }, 60);
  assert.equal(high.level, 7, 'High gives up pixels and nothing else, however slow');
  assert.equal(setBounds(high, 0, 9), 0);
  fly(high, { cost: linear(6, 3) }, 20);
  assert.equal(high.level, 3);
  assert.equal(setBounds(high, 7, 9), 4);
  assert.equal(high.level, 7);
  assert.equal(forceLevel(high, 1), -6, 'by hand, the bounds do not count');
  const log = fly(high, { cost: () => 8 }, 60);
  assert.equal(log.changes.length, 0);
  assert.equal(high.level, 1);
  assert.ok(high.stats.fps > 55, 'it still measures');
  assert.equal(forceLevel(high, -1), 6, 'let go, it is back in its range');
  assert.equal(high.level, 7);
});

test('at the bottom of its range the screen is not stopped to be timed: there is nothing lighter to go to', () => {
  // Low is one level, held: too slow a device stays on it, and no frame is left undrawn
  const pinned = createGovernor({ levels: LEVELS, level: 3, min: 3, max: 3 });
  let log = feed(pinned, () => 33, 120);
  assert.equal(log.changes.length, 0);
  assert.equal(log.blanks, 0);
  assert.equal(pinned.verdict, VERDICT.BAD, 'it still says what it sees');
  // and a device at the very bottom of the ladder is not stopped again and again
  const bottom = createGovernor({ levels: LEVELS, level: 1 });
  log = feed(bottom, (i, g) => (g.blank ? 17 : 33), 120);
  assert.equal(bottom.level, 0);
  assert.equal(log.blanks, GOVERNOR.PROBE_BLANKS, 'once, before the one step it had');
});

test('last time\'s ceiling is not tried in the first minute', () => {
  const g = createGovernor({ levels: LEVELS, level: 4 });
  barLevel(g, 5, 60000);
  let log = fly(g, { cost: () => 8 }, 55);
  assert.equal(log.changes.length, 0);
  log = fly(g, { cost: () => 8 }, 10, log);
  assert.equal(g.level, 5);
});

test('a device that wanders between two levels changes level a few times a minute at most', () => {
  const random = seeded(21);
  // the scene gets heavier and lighter every forty seconds (a town, then fields), with noise on every frame
  const device = { cost: (level, t) => 5 + 1.7 * level + 3 * Math.sin(t / 6400) + 3 * random() };
  const g = createGovernor({ levels: LEVELS, level: 9 });
  fly(g, device, 30);
  const log = fly(g, device, 900, { changes: [], blanks: 0, frames: 0, t: 30000, longestBlankRun: 0 });
  assert.ok(log.changes.length <= 45, `${log.changes.length} changes in fifteen minutes`);
  const levels = log.changes.map(change => change.to);
  assert.ok(Math.max(...levels) - Math.min(...levels) <= 4, `between ${Math.min(...levels)} and ${Math.max(...levels)}`);
  assert.ok(log.blanks <= GOVERNOR.PROBE_BLANKS * 2);
});

test('the read-out: frames a second, the share of long frames, and percentiles over five seconds', () => {
  const g = createGovernor({ levels: LEVELS, level: 9 });
  const hist = g.hist, stats = g.stats, probe = g.probe;
  fly(g, { cost: () => 8, extra: (t, i) => (i % 50 === 25 ? HZ60 : 0) }, 30);
  assert.ok(Math.abs(stats.fps - 60) < 1.5, `${stats.fps} fps`);
  assert.equal(stats.p50, 16.5);
  assert.equal(stats.p99, 33.5);
  assert.ok(stats.worstMs > 33 && stats.worstMs < 34);
  assert.equal(stats.p95, 16.5);
  assert.ok(stats.longShare > 0.01 && stats.longShare <= 0.04, `${stats.longShare} of the frames long`);
  assert.ok(g.hist === hist && g.stats === stats && g.probe === probe, 'nothing is made anew while it runs');
});
