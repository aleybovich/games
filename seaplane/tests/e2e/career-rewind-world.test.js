// Work mode with Air traffic on, "Rewind 30 s" takes the whole world back (PLAN row 69, ARCHITECTURE 4.18 *A rewind
// takes the whole world back*, 4.26 *A rewind*): Coast Air and its captains' aircraft in the world. After a rewind a
// captain given an aircraft since has none, one taken back since flies again, a captain paid since is not paid yet
// (played again: paid once, and it chooses the same next leg), an aircraft lost since (wrecked on the water, or in a
// collision with the player) is in the fleet and in the world again where it was, and the card that told of the loss
// is gone. The aircraft in the world is exactly where it was at the moment gone back to. The journey's own part is
// tests/e2e/career-rewind.test.js.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const DESKTOP = { width: 1280, height: 720 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const FOSSLI = '1,-1'; // Fossli Landing, 1.9 km north-east of home across the bay

// only Fossli found: a captain flies between home and Fossli in sight of the player, whose engine is off at the berth
const SITES = JSON.stringify({ v: 1, sites: { [FOSSLI]: { discovered: true, discoveredAt: 1000 } } });
const STORAGE = { 'ff.set.traffic': '"rare"', 'ff.set.engineStart': '"off"', 'ff.career': SITES };

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP, storage: STORAGE });
  await game.evaluate(listen);
  await game.startTask('career', { seed: 7 });
  await game.advance(SETTLE_S);
  await game.evaluate(async () => {
    const career = window.SeaplaneSim.service('career');
    await career.whenLoaded();
    for (const dock of career.companyDocks()) await career.board(dock.id);
  });
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

/**
 * Keeps what the company tells, and for the end of each frame of flight, by the flight's time: the company's clock
 * and where the captain's aircraft in the world is. A rewind goes back to the start of a frame, which is the end of
 * the one before. Also window.play(stepS, maxS, done): played time in steps with real moments for the traffic's
 * worker, which flies the captains' whole flights ahead.
 */
function listen() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const traffic = sim.service('traffic');
  window.told = { lost: [], delivered: [], clock: new Map(), at: new Map() };
  sim.on('company:lost', event => window.told.lost.push(event.text));
  sim.on('company:delivered', event => window.told.delivered.push({ id: event.job.id, shareUsd: event.shareUsd, atS: event.atS }));
  sim.on('frame', () => {
    if (sim.mode() !== 'fly' || sim.plane.crashed) return;
    const time = sim.plane.time;
    const a = traffic.list().find(x => x.keep);
    window.told.clock.set(time, career.company().clockS);
    window.told.at.set(time, a ? [a.id, a.x, a.y, a.z, a.headingDeg, a.crashed] : null);
  });
  window.play = async (stepS, maxS, done) => {
    let s = 0;
    for (; s < maxS && !done(); s += stepS) {
      sim.debug.advance(stepS);
      await new Promise(resolve => setTimeout(resolve, 10));
      for (let j = 0; j < 200 && traffic.ferryStats().pending > 0; j++) await new Promise(resolve => setTimeout(resolve, 30));
    }
    return done() ? s : null;
  };
}

/** What the game holds and shows of the company, the fleet, the money and the world. */
function state() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const card = document.querySelector('.wk-loss');
  const toast = document.getElementById('toast');
  const saved = JSON.parse(localStorage.getItem('ff.career')).work;
  const [captain] = career.company().captains;
  return {
    mode: sim.mode(),
    time: sim.plane.time,
    crashed: sim.plane.crashed,
    turbo: sim.turbo.rate(),
    money: career.money(),
    fleet: career.hangar().fleet.map(a => a.type + ' ' + a.registration),
    free: career.freeAircraft().length,
    company: career.company(),
    leg: captain ? captain.leg : null,
    card: card ? card.querySelector('.wk-loss-t').textContent : null,
    toast: toast.classList.contains('on') ? toast.textContent : null,
    chased: sim.map.chasedId(),
    kept: sim.service('traffic').list().filter(a => a.keep).map(a => [a.id, a.x, a.y, a.z, a.headingDeg, a.crashed]),
    tags: sim.service('traffic').list().filter(a => a.keep).map(a => a.tag),
    told: { lost: window.told.lost.slice(), delivered: window.told.delivered.slice() },
    saved: { money: saved.money, fleet: saved.hangar.fleet.length, captains: saved.company.captains.length, losses: saved.company.losses.length,
      jobs: saved.company.jobs, clockS: saved.company.clockS },
  };
}

/** Rewinds; -> what the core tells, with the clock and the captain's aircraft as they were at the end of the frame gone back to. */
function rewind(seconds) {
  const info = window.SeaplaneSim.rewind(seconds);
  return info && Object.assign({}, info, { clockThenS: window.told.clock.get(info.toTime), atThen: window.told.at.get(info.toTime) });
}

/**
 * Played time, a second at a time, until the captain's aircraft is in the world (at most 600 s: none is put on the
 * water right beside the player's aircraft, so it comes when its flight has left the home mooring).
 */
function playUntilShown() {
  const sim = window.SeaplaneSim;
  return window.play(1, 600, () => sim.service('traffic').list().some(a => a.keep));
}

/**
 * Played time, a second at a time, until the captain's aircraft in the world is `wanted` ('takeoff': fast in its
 * take-off run; 'air': climbing or cruising well off the water), at most 1,500 s. -> what it is then, or null.
 */
async function playUntil(wanted) {
  const sim = window.SeaplaneSim;
  const ready = {
    takeoff: a => a.kind === 'ferry' && a.phase === 'takeoff' && a.speedKt > 25,
    air: a => a.kind === 'ferry' && ['climb', 'cruise'].includes(a.phase) && !a.onWater && a.heightM > 40,
  }[wanted];
  const now = () => sim.service('traffic').list().find(a => a.keep && !a.crashed);
  const s = await window.play(1, 1500, () => !!now() && ready(now()));
  const a = now();
  return s === null ? null : { id: a.id, x: a.x, y: a.y, z: a.z, headingDeg: a.headingDeg };
}

/** A solid on the water 45 m ahead of the aircraft at { x, z, headingDeg }; played time until something is lost. */
function wreckOnTheWater(at) {
  const sim = window.SeaplaneSim;
  const heading = at.headingDeg * Math.PI / 180;
  const group = new window.THREE.Group();
  group.position.set(at.x + Math.sin(heading) * 45, 0, at.z - Math.cos(heading) * 45);
  sim.world.add(group);
  const wall = sim.world.addSolid(group, [{ x0: -15, x1: 15, y0: -2, y1: 8, z0: -15, z1: 15 }], { what: 'a test wall' });
  for (let i = 0; i < 80 && !window.told.lost.length; i++) sim.debug.advance(0.25);
  wall.remove();
  group.parent.remove(group);
  return window.told.lost.length;
}

/** The player's aircraft put where the traffic's aircraft `id` is, a frame at a time, until the two have touched. */
function collideWith(id) {
  const sim = window.SeaplaneSim;
  const service = sim.service('traffic');
  let reason = null;
  const stop = sim.on('crash', event => { reason = event.reason; });
  for (let i = 0; i < 30 && !reason; i++) {
    const a = service.list().find(x => x.id === id);
    sim.plane.pos.set(a.x, a.y, a.z);
    sim.debug.advance(1 / 60);
  }
  stop();
  return reason;
}

/** The aircraft in the world is the one of that moment, where it was then, to the last digit, and no wreck. */
function assertWhereItWas(now, info, label) {
  assert.ok(info.atThen, label + ': an aircraft was in the world at that moment');
  assert.deepEqual(now.kept, [info.atThen], label + ': the captain\'s aircraft is where it was, as it was');
  assert.equal(info.atThen[5], false, label + ': not a wreck');
  assert.deepEqual(now.tags, ['company:c1']);
}

/* ---------- the tests ---------- */

test('a captain given an aircraft after the moment has none after a rewind; one taken back since flies again', async () => {
  const given = await game.evaluate(() => {
    const career = window.SeaplaneSim.service('career');
    career.earn(30000, 'test');
    return [career.buy('seaeagle'), career.fly('a1')];
  });
  assert.deepEqual(given, [null, null]);
  await game.advance(1);
  const start = await game.evaluate(state);
  assert.deepEqual([start.fleet, start.free, start.company.captains.length], [['beaver C-GFLT', 'seaeagle C-GFLA'], 1, 0]);

  // given to a captain. No real time passes in the first 1.5 s, so the traffic's worker has not planned the mooring
  // yet and the aircraft cannot be in the world: a moment with the captain and without its aircraft
  const assigned = await game.evaluate(() => {
    const block = window.SeaplaneSim.service('career').assign('a2');
    window.SeaplaneSim.debug.advance(1.5);
    return block;
  });
  assert.equal(assigned, null);
  const waiting = await game.evaluate(state);
  assert.deepEqual([waiting.free, waiting.company.captains.length, waiting.kept], [0, 1, []], 'a captain, its aircraft not in the world yet');
  assert.ok((await game.evaluate(playUntilShown)) !== null, 'the captain\'s aircraft in the world');
  const shown = await game.evaluate(state);
  assert.equal(shown.kept.length, 1);

  // a rewind to before the aircraft came takes it out of the world; the captain is at work, and it comes again, once
  const before = await game.evaluate(rewind, shown.time - waiting.time + 0.5);
  assert.ok(before.toTime > start.time && before.toTime <= waiting.time, 'a moment after the captain came: ' + before.toTime);
  assert.equal(before.atThen, null, 'no aircraft in the world at that moment');
  const gone = await game.evaluate(state);
  assert.deepEqual(gone.kept, [], 'the aircraft that came since is not there');
  assert.equal(gone.company.captains.length, 1, 'its captain is at work as before');
  assert.ok((await game.evaluate(playUntilShown)) !== null, 'it comes again');
  await game.advance(2);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.map.chase('captain:c1')), true, 'the pilot chases the captain on the map');
  const working = await game.evaluate(state);
  assert.equal(working.kept.length, 1, 'one aircraft, not two');
  assert.deepEqual([working.free, working.company.captains.length, working.chased], [0, 1, 'captain:c1']);
  assert.equal(working.company.claims.ids.length, working.leg && working.leg.job ? 1 : 0);

  // a rewind to before the captain was given the aircraft: no captain, the aircraft free, nothing of it in the world
  const first = await game.evaluate(rewind, working.time - start.time + 0.1);
  assert.ok(first.toTime <= start.time);
  const none = await game.evaluate(state);
  assert.deepEqual([none.free, none.company.captains.length], [1, 0], 'the aircraft is free again, no captain');
  assert.deepEqual(none.company.claims.ids, [], 'the card the captain took is on its board');
  assert.deepEqual(none.kept, [], 'and no aircraft of the company is in the world');
  assert.deepEqual([none.chased, none.toast], [null, null], 'the chase of a captain who is not there ends, with no note');
  assert.deepEqual([none.saved.captains, none.saved.fleet], [0, 2], 'saved so');
  assert.equal(none.company.clockS, first.clockThenS);

  // given again, for the rest of this file
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').assign('a2')), null);
  assert.ok((await game.evaluate(playUntilShown)) !== null, 'the captain\'s aircraft in the world again');
  await game.advance(8);
  const flying = await game.evaluate(state);
  assert.equal(flying.kept.length, 1, 'one aircraft');

  // taken back, and that taken back by a rewind
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').takeBack('c1')), null);
  await game.advance(2);
  const taken = await game.evaluate(state);
  assert.deepEqual([taken.free, taken.company.captains.length, taken.kept.length], [1, 0, 0], 'taken back: the aircraft is the player\'s');
  const second = await game.evaluate(rewind, 2.5);
  assert.ok(second.toTime <= flying.time && second.toTime > flying.time - 1);
  const again = await game.evaluate(state);
  assert.deepEqual([again.free, again.company.captains.length], [0, 1], 'the captain flies it again');
  assert.deepEqual(again.leg, flying.leg, 'on the same leg');
  assert.equal(again.money, flying.money, 'the part paid at the take back is not paid');
  assert.deepEqual(again.company.claims.ids, flying.company.claims.ids);
  assertWhereItWas(again, second, 'take back');
  assert.equal(again.company.clockS, second.clockThenS);
  game.assertNoErrors();
});

test('a captain paid after the moment is not paid after a rewind; played again it is paid once and takes the same next leg', async () => {
  const start = await game.evaluate(state);
  const jobs = start.company.jobs;
  // to the first delivery, then on until the captain has its next leg
  const tookS = await game.evaluate(n => window.play(1, 3000, () => window.SeaplaneSim.service('career').company().jobs > n), jobs);
  assert.ok(tookS !== null, 'a job delivered');
  await game.evaluate(() => window.play(1, 20, () => {
    const [captain] = window.SeaplaneSim.service('career').company().captains;
    return !!captain.leg && captain.legs > 1;
  }));
  const paid = await game.evaluate(state);
  const [delivered] = paid.told.delivered.slice(-1);
  assert.equal(paid.company.jobs, jobs + 1);
  assert.equal(paid.money, start.money + delivered.shareUsd);
  assert.ok(paid.leg, 'the next leg is chosen');
  assert.match(paid.toast || '', /^Coast Air: .+ delivered /);

  const info = await game.evaluate(rewind, paid.company.clockS - delivered.atS + 3);
  const back = await game.evaluate(state);
  assert.ok(back.company.clockS < delivered.atS, 'before the delivery');
  assert.equal(back.company.clockS, info.clockThenS, 'the company\'s clock of that moment, to the last digit');
  assert.deepEqual([back.company.jobs, back.company.earnedUsd], [jobs, start.company.earnedUsd], 'the job is not delivered');
  assert.equal(back.money, start.money, 'the share is not paid');
  assert.deepEqual([back.saved.money, back.saved.jobs, back.saved.clockS], [start.money, jobs, back.company.clockS], 'the save says so');
  assert.equal(back.toast, null, 'the note of the delivery is gone');
  assert.ok(back.leg.job && back.leg.job.id === delivered.id, 'the captain is on that leg again');
  assertWhereItWas(back, info, 'pay');

  // played again: the same delivery at the same played time for the same money, once; then the same choice
  await game.evaluate(n => window.play(1, 60, () => window.SeaplaneSim.service('career').company().jobs > n), jobs);
  await game.evaluate(() => window.play(1, 20, () => {
    const [captain] = window.SeaplaneSim.service('career').company().captains;
    return !!captain.leg && captain.legs > 1;
  }));
  const again = await game.evaluate(state);
  assert.equal(again.company.jobs, jobs + 1, 'one job, not two');
  assert.equal(again.money, paid.money, 'paid once');
  assert.equal(again.company.earnedUsd, paid.company.earnedUsd);
  assert.deepEqual(again.told.delivered.slice(-2), [delivered, delivered], 'told twice, as it happened twice: the same job, share and time');
  assert.deepEqual(again.leg, paid.leg, 'the captain chose the same next leg, with the same times');
  assert.deepEqual(again.company.claims, paid.company.claims);
  game.assertNoErrors();
});

test('Turbo: a rewind from a Turbo flight is the same rewind', async () => {
  assert.ok(await game.evaluate(() => window.SeaplaneSim.turbo.set(4)) !== false);
  await game.evaluate(() => {
    for (let i = 0; i < 120; i++) window.SeaplaneSim.debug.frame(1 / 60);
  });
  const fast = await game.evaluate(state);
  const info = await game.evaluate(rewind, 5);
  const back = await game.evaluate(state);
  assert.equal(back.turbo, 1, 'a rewind ends Turbo');
  assert.equal(back.company.clockS, info.clockThenS);
  assert.ok(fast.company.clockS - back.company.clockS >= 5 && fast.company.clockS - back.company.clockS < 8.5);
  assert.deepEqual(back.kept, info.atThen ? [info.atThen] : []);
  assert.equal(back.money, fast.money);
  game.assertNoErrors();
});

test('a captain\'s aircraft wrecked on the water after the moment: a rewind brings it back, in the fleet and in the world', async () => {
  const rolling = await game.evaluate(playUntil, 'takeoff');
  assert.ok(rolling, 'the captain\'s Sea Eagle in its take-off run, in sight');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.map.chase('captain:c1')), true);
  await game.advance(0.1);
  const flying = await game.evaluate(state);
  assert.equal(await game.evaluate(wreckOnTheWater, rolling), 1, 'a real wreck: the aircraft is lost');
  const lost = await game.evaluate(state);
  assert.equal(lost.chased, null, 'the chase of it ended');
  assert.match(lost.toast, /is wrecked\. Chase ended\.$/);
  assert.deepEqual([lost.fleet, lost.company.captains.length, lost.company.losses.length], [['beaver C-GFLT'], 0, 1]);
  assert.match(lost.card, /wrecked Sea Eagle C-GFLA taking off from/);
  assert.equal(lost.kept[0][5], true, 'the wreck lies in the world');
  assert.deepEqual([lost.saved.fleet, lost.saved.losses], [1, 1]);

  const info = await game.evaluate(rewind, lost.time - flying.time + 0.5);
  assert.ok(info.toTime <= flying.time);
  const back = await game.evaluate(state);
  assert.deepEqual(back.fleet, ['beaver C-GFLT', 'seaeagle C-GFLA'], 'the Sea Eagle is in the fleet again');
  assert.equal(back.company.captains.length, 1, 'with its captain');
  assert.deepEqual(back.leg, flying.leg, 'on the leg of that moment');
  assert.deepEqual(back.company.losses, [], 'no loss');
  assert.equal(back.card, null, 'the card that told of it is gone');
  assert.deepEqual([back.chased, back.toast], ['captain:c1', null], 'the chase is on again, and the note of its end is gone');
  assert.deepEqual([back.saved.fleet, back.saved.captains, back.saved.losses], [2, 1, 0], 'the save says so');
  assert.equal(back.money, flying.money);
  assertWhereItWas(back, info, 'wreck');
  assert.equal(back.company.clockS, info.clockThenS);

  // the wall is gone: this time the take-off goes well; nothing is lost and no card comes
  await game.advance(25);
  const on = await game.evaluate(state);
  assert.deepEqual([on.fleet.length, on.company.captains.length, on.company.losses.length, on.card], [2, 1, 0, null]);
  assert.equal(on.kept.length, 1);
  assert.equal(on.kept[0][5], false, 'it flies');
  assert.equal(on.told.lost.length, 1, 'told once, when it happened');
  assert.equal(on.chased, 'captain:c1', 'the chase goes on');
  await game.evaluate(() => window.SeaplaneSim.map.chase(null));
  game.assertNoErrors();
});

test('a collision with the player wrecks both; Rewind on the crash screen brings both back; a second rewind goes further', async () => {
  const flying = await game.evaluate(playUntil, 'air');
  assert.ok(flying, 'the captain\'s aircraft in the air, in sight');
  const before = await game.evaluate(state);
  assert.equal(await game.evaluate(collideWith, flying.id), 'Collided with another aircraft');
  const hit = await game.evaluate(state);
  assert.equal(hit.crashed, true, 'the player is a wreck');
  assert.deepEqual([hit.fleet, hit.company.captains.length, hit.company.losses.length], [['beaver C-GFLT'], 0, 1], 'the captain\'s aircraft is lost');
  assert.equal(hit.kept[0][5], true);

  const info = await game.evaluate(rewind, 10);
  assert.equal(info.crashed, true);
  const back = await game.evaluate(state);
  assert.deepEqual([back.mode, back.crashed], ['fly', false], 'the player flies again');
  assert.deepEqual(back.fleet, ['beaver C-GFLT', 'seaeagle C-GFLA'], 'and the captain\'s aircraft is not lost');
  assert.equal(back.company.captains.length, 1);
  assert.deepEqual(back.leg, before.leg);
  assert.deepEqual(back.company.losses, []);
  assert.deepEqual([back.saved.fleet, back.saved.captains, back.saved.losses], [2, 1, 0]);
  assertWhereItWas(back, info, 'collision');
  assert.equal(back.company.clockS, info.clockThenS);
  await game.advance(1);
  const on = await game.evaluate(state);
  assert.equal(on.card, null, 'no card for a loss that did not happen');
  assert.equal(on.kept[0][5], false);

  // again at once, no frame between the two rewinds
  await game.advance(3);
  const one = await game.evaluate(rewind, 1);
  const two = await game.evaluate(rewind, 2);
  assert.ok(two.toTime < one.toTime - 1.4);
  const further = await game.evaluate(state);
  assertWhereItWas(further, two, 'the second rewind');
  assert.equal(further.company.clockS, two.clockThenS);
  assert.deepEqual([further.fleet.length, further.company.captains.length], [2, 1]);
  game.assertNoErrors();
});
