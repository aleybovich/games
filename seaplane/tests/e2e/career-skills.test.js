// Skill jobs in the work mode (PLAN 1.2, row WF; ARCHITECTURE 4.18): about one card in four is a scenic tour, a
// rescue pick-up or a short-lake delivery, marked with its own icon and tag. Each is flown to the end here with the
// debug teleports the other work tests use: the scenic tour's sights are shown and its tip follows the comfort; the
// rescue's person comes aboard at the pickup on open water and the tip follows the landing there; the short lake has
// no dock: stopping at its buoy offers UNLOAD. The plans and the scoring come from the missions feature's service.
// Phone-size screenshots at Small and Medium text go to tests/artifacts/skilljobs/.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts', 'skilljobs');
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const TANK_KG = 260;
const CREW_KG = 80;
const PASSENGER_KG = 85;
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

/** At rest on the water `offsetM` east of a spot. */
function floatAt([spot, offsetM, headingDeg]) {
  window.SeaplaneSim.debug.reset({ x: spot.x + offsetM, z: spot.z, headingDeg: headingDeg || 0 });
}

/** Where the people of a rescue to be seen are: [{ x, y, z }] (the figures carry the name 'rescue-person'). */
function peopleShown() {
  /* global scene */
  const shown = [];
  scene.traverse(object => {
    if (object.name !== 'rescue-person') return;
    for (let o = object; o; o = o.parent) if (!o.visible) return;
    const at = object.getWorldPosition(new THREE.Vector3());
    shown.push({ x: at.x, y: at.y, z: at.z });
  });
  return shown;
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
  const job = await game.evaluate(id => window.SeaplaneSim.service('career').accept(id), found.job.id);
  assert.ok(job, 'taken: ' + found.job.id);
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
  const TAGS = { scenic: 'Scenic tour', rescue: 'Rescue', shortlake: 'Short lake' };
  const NOTES = { scenic: /· \d sights ·/, rescue: /· pick-up at sea ·/, shortlake: /· no dock ·/ };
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
  let state = await game.evaluate(report);
  assert.equal(state.payload.kg, job.kg, 'the sightseers are aboard');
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
  await game.evaluate(parkAt, job.dest.id);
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
  await shootBoth('slip-scenic');
  assert.equal(state.job, null);
  assert.equal(state.payload.kg, 0);
  await game.advance(6.5);
  game.assertNoErrors();
});

test('rescue: fly to the person adrift, land, taxi up and stop, then bring them to the dock', async () => {
  const found = await game.evaluate(findSkillJob, 'rescue');
  assert.ok(found, 'a rescue on a board near home');
  const job = await takeAt(found);
  const pickup = job.skill.pickup;
  let state = await game.evaluate(report);
  assert.equal(state.payload.kg, 0, 'nobody aboard yet');
  assert.equal(state.payload.crewKg, CREW_KG);
  assert.deepEqual(state.target, { x: pickup.x, z: pickup.z, label: 'Pick-up' }, 'the pickup is the target');

  await game.evaluate(approach, [job.origin, pickup, 900, 120]);
  await game.advance(1);
  state = await game.evaluate(report);
  assert.match(state.objective, new RegExp('^Rescue · ' + job.dest.name + ' \\| \\d+\\.\\d km [NESW]{1,2} · land near the skiff'));
  assert.deepEqual(state.target, { x: pickup.x, z: pickup.z, label: 'Pick-up' }, 'the marker stays on them all the way');
  // the person adrift stands in the skiff, waving (the mission's own figure, through the missions service)
  let people = await game.evaluate(peopleShown);
  assert.equal(people.length, 1, 'one seat, one person');
  assert.ok(Math.hypot(people[0].x - pickup.x, people[0].z - pickup.z) < 3, 'in the skiff at the pickup');
  assert.ok(Math.abs(people[0].y) < 1.5, 'on its floor boards');
  await shootBoth('rescue-flight');

  // landed near them (graded B, 80), taxied up and stopped alongside
  await game.evaluate(gradeLanding, ['B', 80]);
  await game.evaluate(floatAt, [pickup, 15, 90]);
  await game.advance(1.5);
  // they sit down to the oars and row over: nobody is aboard until they have climbed in, the engine stopped meanwhile
  state = await game.evaluate(report);
  assert.equal(state.job.skill.aboard, false, 'still in the skiff');
  assert.equal(state.payload.kg, 0);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.aircraft.engine.running), false, 'the engine is stopped while they come over');
  people = await game.evaluate(peopleShown);
  assert.equal(people.length, 1, 'on the way to the aircraft');
  let before = people[0];
  let rowed = 0;
  for (let t = 0; t < 120 && !(await game.evaluate(report)).job.skill.aboard; t += 0.5) {
    await game.advance(0.5);
    const now = (await game.evaluate(peopleShown))[0];
    if (!now) continue;
    const moved = Math.hypot(now.x - before.x, now.z - before.z);
    assert.ok(moved <= 1.3, 'no faster than a skiff is rowed or a person steps: ' + moved.toFixed(2) + ' m in half a second');
    rowed += moved;
    before = now;
  }
  assert.ok(rowed > 5, 'they came over by themselves: ' + rowed.toFixed(1) + ' m');
  const plane = await game.evaluate(() => ({ x: window.SeaplaneSim.plane.pos.x, z: window.SeaplaneSim.plane.pos.z }));
  assert.ok(Math.hypot(before.x - plane.x, before.z - plane.z) < 2.5, 'last seen at the aircraft\'s door');
  state = await game.evaluate(report);
  assert.equal(state.job.skill.aboard, true, 'picked up');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.aircraft.engine.running), true, 'the engine runs again');
  assert.equal(state.job.skill.score, 80, 'the landing beside them is the skill');
  assert.equal(state.payload.kg, PASSENGER_KG, 'aboard');
  assert.equal(state.work.job.skill.aboard, true, 'saved at once');
  assert.deepEqual([state.target.x, state.target.z], [job.dest.x, job.dest.z], 'now to the dock');
  assert.equal(state.action, null, 'nothing to unload out here');
  assert.equal((await game.evaluate(peopleShown)).length, 0, 'in the cabin');

  await game.evaluate(gradeLanding, ['A', 99]); // the landing at the dock does not change the rescue's tip
  await game.evaluate(parkAt, job.dest.id);
  await game.advance(SETTLE_S);
  assert.equal((await game.evaluate(report)).action, 'UNLOAD');
  const slip = await unload();
  const ids = slip.lines.map(line => line.id);
  assert.deepEqual(ids.filter(id => id !== 'streak'), ['pay', 'skill']);
  assert.equal(slip.lines[0].label, 'Rescue flight');
  assert.equal(slip.lines[1].label, 'Rescue landing (80)');
  assert.equal(slip.lines[1].usd, expectedTip(job.pay, 80));
  await game.advance(6.5);
  game.assertNoErrors();
});

test('short lake: no dock; land on the lake, stop at the buoy and UNLOAD there', async () => {
  const found = await game.evaluate(findSkillJob, 'shortlake');
  assert.ok(found, 'a short-lake delivery on a board near home');
  const job = await takeAt(found);
  assert.equal(job.dest.berthless, true);
  assert.match(job.dest.id, /^lake:/);
  let state = await game.evaluate(report);
  assert.equal(state.payload.kg, job.kg, 'loaded');
  assert.deepEqual(state.target, { x: job.dest.x, z: job.dest.z, label: job.dest.name });

  await game.evaluate(approach, [job.origin, job.dest, 1300, 150]);
  await game.advance(1);
  state = await game.evaluate(report);
  assert.match(state.objective, new RegExp('^Short lake · ' + job.dest.name + ' \\| .*land on the lake, stop at the yellow buoy'));
  await shootBoth('shortlake-flight');

  // landed on the lake, rolling: not yet
  await game.evaluate(gradeLanding, ['A', 90]);
  await game.evaluate(floatAt, [job.dest, 120, 0]);
  await game.advance(1.5);
  assert.equal((await game.evaluate(report)).action, null, 'not at the buoy yet');
  await game.evaluate(floatAt, [job.dest, 12, 0]);
  await game.advance(1.5);
  state = await game.evaluate(report);
  assert.equal(state.action, 'UNLOAD', 'stopped at the buoy');
  assert.equal(state.dock, null, 'no dock here');
  assert.match(state.objective, /At the buoy: press UNLOAD\./);
  await shootBoth('shortlake-buoy');
  const before = state.money;
  const slip = await unload();
  assert.deepEqual(slip.lines.map(line => line.id).filter(id => id !== 'streak'), ['pay', 'skill'], 'no fuel: no berth');
  assert.equal(slip.lines[0].label, 'Short-lake delivery');
  assert.equal(slip.lines[1].label, 'Short-lake landing (90)');
  assert.equal(slip.lines[1].usd, expectedTip(job.pay, 90));
  state = await game.evaluate(report);
  assert.equal(state.money, before + slip.totalUsd);
  assert.equal(state.payload.kg, 0, 'unloaded');
  assert.equal(state.job, null);
  assert.equal(state.action, null, 'no board on a lake');
  assert.equal(state.work.lastDock.id, found.dockId, 'the journey goes on from the last dock');
  await shootBoth('slip-shortlake');
  await game.advance(6.5);
  game.assertNoErrors();
});
