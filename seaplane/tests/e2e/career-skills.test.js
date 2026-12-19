// Special jobs in the work game (PLAN 1.2; ARCHITECTURE 4.18): some cards on a board are a scenic tour, a supply run
// to an outpost pier or a water bomber job, marked with their own icon and tag. Each is flown to the end here with
// the debug teleports the other work tests use: the scenic tour's sights are shown and its tip follows the comfort;
// the supply run ends at a pier with no board, where stopping at its berth offers UNLOAD; the water bomber scoops,
// drops, and is paid by radio when the fire is out. (A paid rescue is a card only when a distress call reaches the
// dock: tests/unit/career-rescue.test.js, tests/e2e/career-events.test.js.)
// Phone-size screenshots at Small and Medium text go to tests/artifacts/skilljobs/.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { layAlongside, unloadAll } from '../harness/alongside.mjs';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts', 'skilljobs');
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
/** SKILL_TIP_MAX and SKILL_TIP_FROM_SCORE (career config.js). */
const SKILL_TIP_MAX = 0.3;
const SKILL_TIP_FROM = 50;
const SCREENSHOT_FRAMES = 6;

let game;
before(async () => {
  game = await launchGame({ size: 'phone', touch: true, storage: { 'ff.set.fuel': '"real"' } });
  await game.evaluate(() => window.SeaplaneSim.debug.setTaskSeed(7));
  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.advance(SETTLE_S);
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

/** The first card of this skill kind on the boards of home and the cabins within 7 km: { dockId, job }, or null. */
async function findSkillJob(kind) {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const records = await sim.world.cabinsWithin(0, 0, 7000);
  for (const id of ['home'].concat(records.map(record => record.id))) {
    const board = await career.board(id);
    const job = board && board.jobs.find(card => card.skill && card.skill.kind === kind);
    if (job) return { dockId: id, job };
  }
  return null;
}

/** The dock near home whose board has the most skill cards: its id. */
async function richestSkillBoard() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const records = await sim.world.cabinsWithin(0, 0, 7000);
  let best = null;
  for (const id of ['home'].concat(records.map(record => record.id))) {
    const board = await career.board(id);
    const count = board ? board.jobs.filter(card => card.skill).length : 0;
    if (count && (!best || count > best.count)) best = { id, count };
  }
  return best && best.id;
}

/** At rest at a dock's berth ('home' or a cabin id), nose out, with a full tank. */
async function parkAt(id) {
  const sim = window.SeaplaneSim;
  let berth = { x: sim.world.home.x, z: sim.world.home.z, headingDeg: sim.world.home.heading * 180 / Math.PI };
  if (id !== 'home') {
    const [cx, cz] = id.split(',').map(Number);
    const record = await sim.world.cabinInChunk(cx, cz);
    berth = { x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 };
  }
  sim.debug.reset(berth);
  sim.service('aircraft').setFuel(260);
  return berth;
}

/**
 * At rest with a float against a dock's deck: at a cabin dock across its head, 3.45 m off its middle; at home the
 * berth (the left float lies against the pontoon there).
 */
async function alongside(id) {
  const sim = window.SeaplaneSim;
  if (id === 'home') {
    sim.debug.reset({ x: sim.world.home.x, z: sim.world.home.z, headingDeg: sim.world.home.heading * 180 / Math.PI });
  } else {
    const [cx, cz] = id.split(',').map(Number);
    const record = await sim.world.cabinInChunk(cx, cz);
    // the dock's own axes (missions rescue/deck-model.js): +z toward the shore
    const facing = Math.atan2(-Math.cos(record.waterAngle), -Math.sin(record.waterAngle));
    const x = record.dockX - 3.45 * Math.sin(facing);
    const z = record.dockZ - 3.45 * Math.cos(facing);
    const yaw = facing + Math.PI * 1.5;
    sim.debug.reset({ x, z, headingDeg: ((-yaw * 180 / Math.PI) % 360 + 360) % 360 });
  }
  sim.service('aircraft').setFuel(260);
}

/** Level in the air `backM` short of `spot` { x, y, z } along the way from `from`, heightM above it, heading for it. */
function approach([from, spot, backM, heightM]) {
  const sim = window.SeaplaneSim;
  const dx = spot.x - from.x;
  const dz = spot.z - from.z;
  const length = Math.hypot(dx, dz) || 1;
  const x = spot.x - (dx / length) * backM;
  const z = spot.z - (dz / length) * backM;
  let ground = 0;
  for (let i = 0; i <= 20; i++) ground = Math.max(ground, sim.world.heightAt(x + (spot.x - x) * i / 20, z + (spot.z - z) * i / 20));
  const headingDeg = (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
  const y = Math.max(ground + 60, (spot.y || 0) + heightM);
  sim.debug.reset({ x, z, y, speed: 48, headingDeg });
  sim.debug.setThrottle(0.6);
  return { x, z, y, headingDeg };
}

/** A landing graded by the flight log (as it reports a real one). */
function gradeLanding([grade, score]) {
  window.SeaplaneSim.emit('landing:graded', { grade, score, crashed: false, touchAndGo: false });
}

/** What the work mode shows and holds now. */
function report() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const text = id => document.getElementById(id).textContent;
  const slip = document.querySelector('.wk-slip');
  const target = sim.map.target();
  const saved = JSON.parse(localStorage.getItem('ff.career') || 'null');
  return {
    mode: sim.mode(),
    job: career.job(),
    dock: career.dock() ? career.dock().id : null,
    money: career.money(),
    action: document.getElementById('b-act').hidden ? null : text('b-act-l'),
    objective: document.getElementById('obj').hidden ? null : text('obj-t') + ' | ' + text('obj-s'),
    target: target ? { x: target.x, z: target.z, label: target.label } : null,
    slip: slip && !slip.hidden ? slip.innerText : null,
    payload: sim.service('aircraft').payload(),
    work: saved && saved.work,
  };
}

function pressAction() {
  return window.SeaplaneSim.ui.pressAction();
}

/** Takes a job off the board of the dock it is posted at (parked there first). */
async function takeAt(found) {
  await game.evaluate(parkAt, found.dockId);
  await game.advance(SETTLE_S);
  // a dock far from where the aircraft was is asked of the world, which answers in real time
  const atDock = () => game.evaluate(() => (window.SeaplaneSim.service('career').dock() || {}).id);
  for (let tries = 0; tries < 20 && (await atDock()) !== found.dockId; tries++) {
    await game.page.waitForTimeout(250);
    await game.advance(0.5);
  }
  const job = await game.evaluate(id => window.SeaplaneSim.service('career').accept(id), found.job.id);
  const here = job ? null : await game.evaluate(async () => {
    const career = window.SeaplaneSim.service('career');
    const board = await career.board();
    return { dock: career.dock() && career.dock().id, cards: board && board.jobs.map(card => card.id), job: career.job() && career.job().id, call: career.call(), event: career.event(), crashed: window.SeaplaneSim.plane.crashed };
  });
  assert.ok(job, 'taken: ' + found.job.id + ' ' + JSON.stringify(here));
  await game.advance(0.3);
  return job;
}

/** UNLOAD where the job ends; returns the slip. */
async function unload() {
  assert.equal(await game.evaluate(pressAction), true, 'UNLOAD');
  await game.advance(0.1);
  return game.evaluate(() => window.SeaplaneSim.service('career').lastSlip());
}

function expectedTip(pay, score) {
  const share = Math.min(1, Math.max(0, (score - SKILL_TIP_FROM) / (100 - SKILL_TIP_FROM)));
  return Math.round(pay * SKILL_TIP_MAX * share);
}

/** Screenshots at the phone size with Small and Medium text. */
async function shootBoth(name) {
  for (const size of ['small', 'medium']) {
    await game.evaluate(value => window.SeaplaneSim.ui.setTextSize(value), size);
    // the view has settled for the first picture; the second only changes the text size (two frames for the HUD)
    await game.screenshot(path.join(ARTIFACTS, `${name}-${size}.png`), { frames: size === 'small' ? SCREENSHOT_FRAMES : 2 });
  }
  await game.evaluate(() => window.SeaplaneSim.ui.setTextSize('small'));
}

/* ---------- the tests ---------- */

test('boards offer skill cards: their own icon and tag, the route, what they ask for and a higher pay', async () => {
  const dockId = await game.evaluate(richestSkillBoard);
  assert.ok(dockId, 'a board near home has a skill card');
  await game.evaluate(parkAt, dockId);
  await game.advance(SETTLE_S);
  assert.equal(await game.evaluate(pressAction), true, 'BOARD');
  await game.page.waitForSelector('.wk-card.wk-skill', { timeout: 30000 });
  const cards = await game.evaluate(() => [...document.querySelectorAll('.wk-card')].map(card => ({
    skill: card.dataset.skill || null,
    icon: !!card.querySelector('.wk-skill-icon svg'),
    tag: card.querySelector('.wk-tag-skill') ? card.querySelector('.wk-tag-skill').textContent : null,
    text: card.innerText.replace(/\s+/g, ' '),
  })));
  assert.equal(cards[0].skill, null, 'never the first card');
  const skills = cards.filter(card => card.skill);
  assert.ok(skills.length >= 1);
  const TAGS = { scenic: 'Scenic tour', supplyrun: 'Supply run', bomber: 'Water bomber' };
  const NOTES = { scenic: /· \d sights ·/, supplyrun: /· outpost pier ·/, bomber: /· scoop and drop ·/ };
  for (const card of skills) {
    assert.equal(card.icon, true, 'a skill icon');
    assert.equal(card.tag, TAGS[card.skill]);
    assert.match(card.text, /\$[\d,]+ \d+\.\d km [NESW]{1,2} · /, card.text);
    assert.match(card.text, NOTES[card.skill], card.text);
  }
  await shootBoth('board');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  game.assertNoErrors();
});

test('scenic tour: the sights lead the way, UNLOAD waits for them, and the tip follows the comfort', async () => {
  const found = await game.evaluate(findSkillJob, 'scenic');
  assert.ok(found, 'a scenic tour on a board near home');
  const job = await takeAt(found);
  const points = job.skill.points;
  assert.ok(points.length >= 2 && points.length <= 3, 'two or three sights');
  assert.equal(job.kind, 'passengers');
  await game.advance(1);
  let state = await game.evaluate(report);
  assert.equal(state.job.aboard, false, 'the sightseers come down the dock first');
  assert.equal(state.payload.kg, 0, 'their weight goes on when they are in');
  assert.deepEqual([state.target.x, state.target.z], [job.origin.x, job.origin.z], 'the dock is the target until they are in');
  assert.equal(state.action, 'BOARD', 'nothing to unload');

  // a float laid against the dock: they step down onto it one after the other and climb in
  await game.evaluate(alongside, found.dockId);
  await game.advance(1);
  state = await game.evaluate(report);
  assert.match(state.objective, /Hold still: your passengers are coming aboard/);
  assert.equal(state.target, null, 'no target while they come aboard at the dock the float lies against');
  for (let waitedS = 0; waitedS < 150 && !state.job.aboard; waitedS += 5) {
    await game.advance(5);
    state = await game.evaluate(report);
  }
  assert.equal(state.job.aboard, true, 'all of them came aboard');
  assert.equal(state.work.job.aboard, true, 'saved');
  assert.equal(state.payload.kg, job.kg, 'the sightseers are aboard');
  await game.advance(0.5);
  state = await game.evaluate(report);
  assert.deepEqual([state.target.x, state.target.z, state.target.label], [points[0].x, points[0].z, points[0].name], 'the first sight is the target');

  // straight to the destination: no UNLOAD before the sights
  await game.evaluate(parkAt, job.dest.id);
  await game.advance(SETTLE_S);
  state = await game.evaluate(report);
  assert.equal(state.action, 'BOARD', 'not UNLOAD: the sights first');
  assert.match(state.objective, new RegExp('^Scenic tour · ' + job.dest.name + ' \\| .*' + points[0].name + ' \\(1\\sof\\s' + points.length + '\\): fly past low'));

  // on the way to the first sight
  await game.evaluate(approach, [job.origin, points[0], 1400, 180]);
  await game.advance(1);
  state = await game.evaluate(report);
  assert.match(state.objective, /comfort \d+/);
  await shootBoth('scenic-flight');

  for (let i = 0; i < points.length; i++) {
    await game.evaluate(approach, [job.origin, points[i], 150, 150]);
    await game.advance(1.5);
    const now = await game.evaluate(report);
    assert.equal(now.job.skill.points[i].seen, true, 'shown: ' + points[i].name);
    const next = i + 1 < points.length ? points[i + 1] : job.dest;
    assert.deepEqual([now.target.x, now.target.z], [next.x, next.z], 'the target moves on');
  }
  const smooth = (await game.evaluate(report)).job.skill.score;
  assert.ok(smooth >= 90, `gentle flying keeps the sightseers happy: ${smooth}`);

  // rough handling costs comfort
  await game.evaluate(approach, [job.origin, job.dest, 2500, 600]);
  await game.evaluate(() => window.SeaplaneSim.debug.setControls({ pitch: 0, roll: 1, yaw: 0, throttle: 0.6, flaps: 0 }));
  await game.advance(3);
  await game.evaluate(() => window.SeaplaneSim.debug.setControls(null));
  const shaken = (await game.evaluate(report)).job.skill.score;
  assert.ok(shaken < smooth - 3, `a steep, sudden bank costs comfort: ${smooth} -> ${shaken}`);

  await game.evaluate(gradeLanding, ['A', 96]);
  await game.evaluate(alongside, job.dest.id); // a float against the dock, for the sightseers to get out
  await game.advance(SETTLE_S);
  state = await game.evaluate(report);
  assert.equal(state.action, 'UNLOAD');
  const score = state.job.skill.score;
  const slip = await unload();
  assert.deepEqual(slip.lines.map(line => line.id), ['pay', 'skill'], 'the skill tip takes the place of the landing tip');
  assert.equal(slip.lines[0].label, 'Scenic tour');
  assert.equal(slip.lines[0].usd, job.pay);
  assert.equal(slip.lines[1].label, 'Smooth flying (' + Math.round(score) + ')');
  assert.equal(slip.lines[1].usd, expectedTip(job.pay, score));
  state = await game.evaluate(report);
  assert.match(state.slip, /Smooth flying \(\d+\)\s+\+\$\d+/);
  assert.match(state.objective, /Hold still: your passengers are getting out/, 'paid; now they get out');
  await shootBoth('slip-scenic');
  assert.equal(state.job, null);
  assert.equal(state.payload.kg, 0);
  assert.equal(state.target, null, 'at a dock with a board: no target');
  await game.advance(6.5);
  // they climb out onto the float, step up onto the dock and walk off up it
  state = await game.evaluate(report);
  for (let waitedS = 0; waitedS < 120 && /passengers/.test(state.objective); waitedS += 5) {
    await game.advance(5);
    state = await game.evaluate(report);
  }
  assert.doesNotMatch(state.objective, /passengers|Lay a float/, 'all of them out on the dock');
  game.assertNoErrors();
});

test('supply run: an urgent load to an outpost pier with no board; stopped at its berth, UNLOAD there', async () => {
  const found = await game.evaluate(findSkillJob, 'supplyrun');
  assert.ok(found, 'a supply run on a board near home');
  const job = await takeAt(found);
  assert.equal(job.dest.berthless, true, 'no board at the pier');
  let state = await game.evaluate(report);
  assert.equal(state.payload.kg, job.kg, 'the load is aboard');
  assert.deepEqual([state.target.x, state.target.z], [job.dest.x, job.dest.z], 'the pier is the target');

  await game.evaluate(gradeLanding, ['A', 90]);
  await game.evaluate(spot => {
    // on the water 150 m off the pier, whichever way the water lies
    const sim = window.SeaplaneSim;
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * Math.PI * 2;
      const at = { x: spot.x + Math.sin(a) * 150, z: spot.z - Math.cos(a) * 150 };
      const mid = { x: spot.x + Math.sin(a) * 75, z: spot.z - Math.cos(a) * 75 };
      if (sim.world.heightAt(at.x, at.z) < -1.5 && sim.world.heightAt(mid.x, mid.z) < -1) return sim.debug.reset({ x: at.x, z: at.z, headingDeg: 0 });
    }
    throw new Error('no water 150 m off the pier');
  }, job.dest);
  await game.advance(1.5);
  state = await game.evaluate(report);
  assert.equal(state.action, null, 'not at the pier yet');
  // against the pier, lying along it by its seaward end: where the dock hands can reach the float
  await game.evaluate(layAlongside, [{ pier: job.skill.pier }]);
  await game.advance(1.5);
  state = await game.evaluate(report);
  assert.equal(state.action, 'UNLOAD', 'stopped at the pier');
  assert.equal(state.dock, null, 'no dock with a board here');
  await shootBoth('supplyrun-pier');
  const before = state.money;
  const slip = await unloadAll(game); // the dock hands carry the load out onto the pier first
  assert.ok(slip, 'paid when the load is on the pier');
  assert.equal(slip.lines[0].id, 'pay');
  assert.equal(slip.lines[0].usd, job.pay);
  assert.ok(!slip.lines.some(line => line.id === 'fuel'), 'no fuel: no berth with a pump');
  state = await game.evaluate(report);
  assert.equal(state.money, before + slip.totalUsd);
  assert.equal(state.job, null);
  assert.equal(state.payload.kg, 0);
  assert.ok(state.target, 'an outpost pier has no board: the yellow target leads to a dock with work');
  assert.ok(state.objective.startsWith('Work | Work is posted at docks: ' + state.target.label + ', '), `that dock is named: ${state.objective}`);
  await game.advance(6.5);
  assert.equal((await game.evaluate(report)).mode, 'fly', 'lying at the pier, the aircraft comes to no harm');
  game.assertNoErrors();
});

/** Page side: on the step in the home bay until the tank is full (the DROP button comes). -> the seconds it took. */
function scoopUntilFull() {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x: 47.9, z: -475.4, headingDeg: 40, speed: 24 }); // open water north-east of home
  let seconds = 0;
  const full = () => !document.getElementById('b-act').hidden && document.getElementById('b-act-l').textContent === 'DROP';
  for (; seconds < 40 && !full(); seconds += 0.1) {
    // held on the step just under flying speed: power on below 23.5 m/s, off above
    sim.debug.setControls({ pitch: -0.2, roll: 0, yaw: 0, throttle: sim.plane.groundSpeed < 23.5 ? 1 : 0.2, flaps: 0 });
    sim.debug.advance(0.1);
  }
  sim.debug.setControls(null);
  return { seconds, full: full(), onWater: sim.debug.snapshot().onWater };
}

/** Page side: level over the fire along the approach with the lowest ground; DROP where the water will land on it. */
function dropOnFire(fire) {
  const sim = window.SeaplaneSim;
  let best = null;
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2;
    const ux = Math.sin(a);
    const uz = -Math.cos(a);
    let top = -1e9;
    for (let d = -700; d <= 300; d += 20) top = Math.max(top, sim.world.heightAt(fire.x + ux * d, fire.z + uz * d));
    if (!best || top < best.top) best = { top, ux, uz, headingDeg: a * 180 / Math.PI };
  }
  /* global WATER_DROP_CFG, dropRelease, dropImpact */
  const groundM = Math.max(0, sim.world.heightAt(fire.x, fire.z));
  const y = Math.max(groundM + 80, best.top + 50);
  const speed = 50;
  // where the model says a load released level at this height and speed lands: that far before the fire
  const release = dropRelease({ x: 0, y, z: 0 }, { x: best.ux * speed, y: 0, z: best.uz * speed }, 0, 0, WATER_DROP_CFG);
  const throwM = dropImpact(release, () => groundM, WATER_DROP_CFG).throwM;
  sim.debug.reset({ x: fire.x - best.ux * (throwM + 100), z: fire.z - best.uz * (throwM + 100), y, speed, headingDeg: best.headingDeg });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.6, flaps: 0 });
  const before = () => (fire.x - sim.plane.pos.x) * best.ux + (fire.z - sim.plane.pos.z) * best.uz;
  for (let i = 0; i < 600 && before() > throwM; i++) sim.debug.advance(1 / 60);
  const released = sim.ui.pressAction();
  for (let i = 0; i < 12 * 60 && sim.service('career').job() && sim.service('career').job().skill.drops < 1; i++) sim.debug.advance(1 / 60);
  sim.debug.setControls(null);
  return { released, crashed: sim.plane.crashed };
}

test('water bomber: no load; scoop on the step, drop on the fire, and the job is paid by radio when it is out', async () => {
  await game.evaluate(() => window.SeaplaneSim.store.set('set.dropReplay', 'off')); // the replay is tests/e2e/drop-replay.test.js
  const found = await game.evaluate(findSkillJob, 'bomber');
  assert.ok(found, 'a water bomber job on a board near home');
  const job = await takeAt(found);
  assert.equal(job.kg, 0, 'no load');
  let state = await game.evaluate(report);
  assert.equal(state.payload.kg, 0);
  assert.deepEqual([state.target.x, state.target.z], [job.skill.fire.x, job.skill.fire.z], 'the fire is the target');
  assert.equal(state.action === 'DROP', false, 'no DROP with an empty tank');
  const before = state.money;

  const scoop = await game.evaluate(scoopUntilFull);
  assert.equal(scoop.full, true, `the tank fills on the step: ${JSON.stringify(scoop)}`);
  const pass = await game.evaluate(dropOnFire, job.skill.fire);
  assert.equal(pass.released, true, 'DROP released the load');
  assert.equal(pass.crashed, false);
  await game.advance(0.5);
  state = await game.evaluate(report);
  assert.equal(state.job, null, 'the fire is out: the job is done by itself');
  const slip = await game.evaluate(() => window.SeaplaneSim.service('career').lastSlip());
  assert.equal(slip.lines[0].id, 'pay');
  assert.equal(slip.lines[0].usd, job.pay);
  assert.equal(state.money, before + slip.totalUsd, 'paid by radio');
  assert.ok(state.target, 'the fire is out: the yellow target leads to a dock with work');
  assert.ok(state.objective.startsWith('Work | Work is posted at docks: ' + state.target.label + ', '), `that dock is named: ${state.objective}`);
  await shootBoth('bomber-paid');
  await game.advance(6.5);
  game.assertNoErrors();
});
