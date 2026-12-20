// The HUD's marks of a job (ARCHITECTURE 4.9, 4.18.3). The red second mark of a distress call taken in flight while a
// job is aboard: the HUD shows it (a pin, or an arrow at the screen's edge) clear of the HUD's boxes, and the nav map
// shows it, also when the survivors lie off the map. The owner, on an iPhone held upright: "while I'm on a job I get a
// mayday, I accept it, but I don't get a red marker for the direction of the survivors". There the nav map stands on
// the horizon ahead and the pin faded under it, the arrow of survivors behind faded under the WORK chip, and the map
// drew the survivors only while they were on it. The yellow target marker of the job: the owner again, upright ("at
// times I still lose the yellow marker"), high over the dock: the dock lay far below the view, and its arrow at the
// foot of the screen faded under the throttle and the WORK chip. Desktop and an upright phone (touch), each with its
// own browser.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');

const SEED = 381;
const OPEN_WATER = { x: 47.9, z: -475.4 };
const ALTITUDE_M = 330;
const SPEED_MPS = 52;
/** A small map (radius m), so that the survivors (planned 1.2 to 6 km away) are off it. */
const MAP_RADIUS_M = 300;
const UPRIGHT_PHONE = { width: 390, height: 844 };
/** The HUD's boxes a marker keeps clear of (MARKER_BOXES in js/core/hud.js). */
const HUD_BOXES = '.tl .inst,#slot-left>*,#slot-top-center>*,#obj,.tr .btn,#nav,.toast.on,#slot-card>*,#coach,.thr-col,.thr .rd,.br .btn,#slot-bottom-left>*,#slot-bottom>*';

const games = [];
after(async () => {
  for (const game of games) await game.close();
});

/** Lets `change(work)` edit the saved journey, then loads the game again and goes on with the journey. */
async function restage(game, change) {
  const saved = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    if (sim.activeTaskId() === 'career') sim.ui.openMenu(); // pausing saves
    sim.store.lock(); // the page must not save over the staged journey as it unloads
    return localStorage.getItem('ff.career');
  });
  const career = saved ? JSON.parse(saved) : { v: 1, sites: {} };
  career.work = career.work || {};
  change(career.work);
  await game.evaluate(text => localStorage.setItem('ff.career', text), JSON.stringify(career));
  await game.reload();
  await game.evaluate(() => window.SeaplaneSim.service('career').whenLoaded());
  return game.startTask('career', { seed: SEED });
}

/** A job from the home board aboard; returns its id. */
async function jobAboard(game) {
  await game.startTask('career', { seed: SEED });
  await game.advance(3.5);
  await game.page.waitForTimeout(500); // the dock's board is asked of the world in real time
  await game.advance(0.5);
  const job = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const career = sim.service('career');
    sim.ui.pressAction(); // BOARD
    const plain = (await career.board()).jobs.find(j => !j.skill);
    const taken = career.accept(plain.id);
    sim.ui.closeMenu();
    return taken ? taken.id : null;
  });
  assert.ok(job, 'a job from the home board is aboard');
  await game.advance(1);
  return job;
}

/** A job from the home board aboard, then in the air over open water with a distress call offered on the radio. */
async function jobAboardAndCallOffered(game) {
  const job = await jobAboard(game);
  await restage(game, work => {
    work.where = { kind: 'air', x: OPEN_WATER.x, y: ALTITUDE_M, z: OPEN_WATER.z, headingDeg: 40, airspeedMps: SPEED_MPS, throttle: 0.7 };
    work.legOpen = true;
    work.legs = 4;
    work.quietLegs = 0;
    work.event = { kind: 'call', leg: 4, atS: 0.6, flownS: 0, roll: 0.5, fired: false };
  });
  // the docks around are looked up in real time (many chunks): short steps, so that a loaded machine has the time
  for (let s = 0; s < 30; s += 0.25) {
    await game.advance(0.25);
    await game.page.waitForTimeout(250);
    if (await game.evaluate(() => window.SeaplaneSim.service('career').call())) break;
  }
  await game.advance(0.25); // the radio card goes up on the next frame
  return job;
}

/** The aircraft over the same place, flying `offDeg` right of the way to the survivors (the second mark); a few
 * frames drawn. */
async function flyAtSurvivors(game, offDeg) {
  await game.evaluate(([offset, altitude, speed]) => {
    const sim = window.SeaplaneSim;
    const p = sim.plane.pos;
    const to = sim.map.mark();
    const heading = Math.atan2(to.x - p.x, -(to.z - p.z)) * 180 / Math.PI + offset;
    sim.debug.reset({ x: p.x, y: altitude, z: p.z, headingDeg: heading, speed });
  }, [offDeg, ALTITUDE_M, SPEED_MPS]);
  await game.advance(0.3);
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(3));
}

/** Page side: the second mark on the HUD and the map, and the HUD boxes it must not hide under. */
function markSeen(hudBoxes) {
  const sim = window.SeaplaneSim;
  const el = document.getElementById('mk2');
  const box = node => {
    const r = node.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
  };
  const blockers = [...document.querySelectorAll(hudBoxes)]
    .map(node => ({ id: node.id || node.className, ...box(node) })).filter(b => b.w && b.h);
  const target = document.getElementById('mk');
  if (!target.hidden && !target.classList.contains('under-hud')) blockers.push({ id: 'target marker', ...box(target) });
  const canvas = document.getElementById('nav-c');
  const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  let red = 0;
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 220 && pixels[i + 1] > 60 && pixels[i + 1] < 110 && pixels[i + 2] < 100) red++;
  return {
    call: sim.service('career').call(),
    job: sim.service('career').job(),
    mark: sim.map.mark(),
    hidden: el.hidden,
    underHud: el.classList.contains('under-hud'),
    edge: el.classList.contains('edge'),
    opacity: getComputedStyle(el).opacity,
    colour: (s => (el.classList.contains('edge') ? s.backgroundColor : s.borderBottomColor))(getComputedStyle(el.querySelector('.d'))),
    label: document.getElementById('mk2-k').textContent,
    box: box(el),
    viewport: { w: innerWidth, h: innerHeight },
    covers: blockers.filter(b => b.l < box(el).r && b.r > box(el).l && b.t < box(el).b && b.b > box(el).t).map(b => b.id),
    mapRed: red,
  };
}

/** The red mark shows on the HUD, whole, on the screen and on none of its boxes, and on the map. */
function assertMarkShown(seen, where) {
  assert.equal(seen.mark && seen.mark.kind, 'alert', `${where}: the survivors are the red second mark`);
  assert.equal(seen.hidden, false, `${where}: the HUD shows the mark`);
  assert.equal(seen.underHud, false, `${where}: the mark does not fade under a HUD box`);
  assert.equal(seen.opacity, '1', `${where}: the mark is drawn in full`);
  assert.equal(seen.colour, 'rgb(255, 83, 71)', `${where}: in red`);
  assert.match(seen.label, /^\S.* · \d\.\d km$/, `${where}: with its name and distance`);
  const b = seen.box;
  assert.ok(b.l >= 0 && b.t >= 0 && b.r <= seen.viewport.w && b.b <= seen.viewport.h, `${where}: whole on the screen: ${JSON.stringify(b)}`);
  assert.deepEqual(seen.covers, [], `${where}: on none of the HUD's boxes`);
  assert.ok(seen.mapRed >= 8, `${where}: the nav map shows the survivors off the map (red pixels: ${seen.mapRed})`);
}

async function takeCallAndLook(options, press) {
  const game = await launchGame({ ...options, storage: { 'ff.set.fuel': '"real"', 'ff.mapr': String(MAP_RADIUS_M), 'ff.map': 'true' } });
  games.push(game);
  const job = await jobAboardAndCallOffered(game);
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
  assert.equal((await game.evaluate(markSeen, HUD_BOXES)).call.state, 'offer', 'the call is on the radio');
  await press(game);
  await game.advance(0.5);
  await flyAtSurvivors(game, 0);
  const ahead = await game.evaluate(markSeen, HUD_BOXES);
  assert.equal(ahead.call.state, 'taken');
  assert.equal(ahead.job && ahead.job.id, job, 'the job stays aboard');
  assert.equal(ahead.edge, false, 'survivors ahead: a pin');
  assertMarkShown(ahead, 'ahead');
  await flyAtSurvivors(game, 180);
  const behind = await game.evaluate(markSeen, HUD_BOXES);
  assert.equal(behind.edge, true, 'survivors behind: an arrow at the edge');
  assertMarkShown(behind, 'behind');
  game.assertNoErrors();
}

test('desktop: a call taken in flight with a job aboard has the red mark on the HUD and the map', async () => {
  await takeCallAndLook({ size: 'desktop' }, game => game.page.keyboard.press('KeyY'));
});

test('a phone held upright: the red mark shows clear of the nav map and the boxes, and on the map', async () => {
  await takeCallAndLook({ size: UPRIGHT_PHONE, touch: true }, game => game.page.tap('.wk-radio-take'));
});

/* ---------- the yellow target marker of the job ---------- */

/**
 * Page side: the aircraft `backM` short of the job's target (its next stop) on the way to it, `altM` up, and the
 * camera held (window.__camHold) 12 m behind it and 3 m up, looking level `turnDeg` right of the way to the target
 * (0 ahead, 180 behind) or, with lookAt, straight at it. Draws, then says where the marker is and what it covers.
 * The camera stays held for a screenshot; releaseCamera lets it go.
 */
async function targetSeen({ backM, altM, turnDeg = 0, lookAt = false, hudBoxes }) {
  const sim = window.SeaplaneSim;
  const t = sim.map.target();
  const way = Math.atan2(t.x - sim.plane.pos.x, -(t.z - sim.plane.pos.z));
  sim.debug.reset({ x: t.x - Math.sin(way) * backM, y: altM, z: t.z + Math.cos(way) * backM, headingDeg: way * 180 / Math.PI, speed: 40 });
  const p = sim.plane.pos, look = way + turnDeg * Math.PI / 180;
  window.__camHold = true;
  /* global camera, THREE */
  camera.position.set(p.x - Math.sin(look) * 12, p.y + 3, p.z + Math.cos(look) * 12);
  camera.up.set(0, 1, 0);
  if (lookAt) camera.lookAt(t.x, t.y || 3, t.z);
  else camera.lookAt(p.x + Math.sin(look) * 1000, p.y + 3, p.z - Math.cos(look) * 1000);
  camera.updateMatrixWorld();
  await sim.debug.renderFrames(3);
  const target = new THREE.Vector3(t.x, t.y || 3, t.z).applyMatrix4(camera.matrixWorldInverse);
  const mk = document.getElementById('mk');
  const r = mk.getBoundingClientRect();
  const box = { l: r.left, t: r.top, r: r.right, b: r.bottom };
  const covers = [...document.querySelectorAll(hudBoxes)].map(node => ({ id: node.id || node.className, b: node.getBoundingClientRect() }))
    .filter(({ b }) => b.width && b.height && b.left < box.r && b.right > box.l && b.top < box.b && b.bottom > box.t).map(({ id }) => id);
  const on = new THREE.Vector3(t.x, t.y || 3, t.z).project(camera);
  return {
    label: t.label, box, covers, viewport: { w: innerWidth, h: innerHeight },
    hidden: mk.hidden, edge: mk.classList.contains('edge'), underHud: mk.classList.contains('under-hud'),
    opacity: getComputedStyle(mk).opacity, colour: (s => (mk.classList.contains('edge') ? s.backgroundColor : s.borderBottomColor))(getComputedStyle(mk.querySelector('.d'))),
    angleDeg: parseFloat(mk.style.getPropertyValue('--a')), distance: document.getElementById('mk-k').textContent,
    eye: { x: target.x, y: target.y, z: target.z },
    pinAt: { x: (on.x * 0.5 + 0.5) * innerWidth, y: (-on.y * 0.5 + 0.5) * innerHeight },
  };
}

function releaseCamera() {
  window.__camHold = false;
}

/** The yellow marker shows, whole on the screen, on none of the HUD's boxes, with its distance. */
function assertTargetShown(seen, where) {
  assert.equal(seen.hidden, false, `${where}: the HUD shows the target marker`);
  assert.equal(seen.underHud, false, `${where}: it does not fade`);
  assert.equal(seen.opacity, '1', `${where}: drawn in full`);
  assert.equal(seen.colour, 'rgb(253, 231, 76)', `${where}: in yellow`);
  assert.match(seen.distance, /^\d+ m$|^\d+\.\d km$/, `${where}: with its distance`);
  const b = seen.box;
  assert.ok(b.l >= 0 && b.t >= 0 && b.r <= seen.viewport.w && b.b <= seen.viewport.h, `${where}: whole on the screen: ${JSON.stringify(b)}`);
  assert.deepEqual(seen.covers, [], `${where}: on none of the HUD's boxes`);
}

/** The arrow points the way to turn: toward the target's side of the view (its direction in the camera's frame). */
function assertPointsAtTarget(seen, where) {
  const a = seen.angleDeg * Math.PI / 180; // an arrow drawn pointing up, turned clockwise
  const arrow = { x: Math.sin(a), y: Math.cos(a) }; // up on the screen is +y here, as in the camera's frame
  const len = Math.hypot(seen.eye.x, seen.eye.y);
  const want = { x: seen.eye.x / len, y: seen.eye.y / len };
  assert.ok(arrow.x * want.x + arrow.y * want.y > 0.98, `${where}: the arrow points the way to the target: ${JSON.stringify({ arrow, want })}`);
  const mid = { x: (seen.box.l + seen.box.r) / 2 - seen.viewport.w / 2, y: seen.viewport.h / 2 - (seen.box.t + seen.box.b) / 2 };
  assert.ok(mid.x * want.x + mid.y * want.y > 0, `${where}: on the target's side of the screen: ${JSON.stringify(mid)}`);
}

async function lookForTarget(options) {
  const game = await launchGame({ ...options, storage: { 'ff.map': 'true' } });
  games.push(game);
  await jobAboard(game);
  // the passengers board first (no target meanwhile); then the job's next stop is the target
  for (let s = 0; s < 120 && !(await game.evaluate(() => window.SeaplaneSim.map.target())); s++) await game.advance(1);
  assert.ok(await game.evaluate(() => window.SeaplaneSim.map.target()), 'the job has a target');
  const shot = name => game.screenshot(path.join(ARTIFACTS, `target-marker-${options.name}-${name}.png`), { frames: 1 });

  // the owner's case: 400 m short of the stop, 475 m over it, the camera level: the stop is 50 degrees down
  const below = await game.evaluate(targetSeen, { backM: 400, altM: 477, hudBoxes: HUD_BOXES });
  assert.equal(below.edge, true, 'far below the view: an arrow at the edge');
  assert.ok(below.eye.z < 0, 'ahead of the camera');
  assertTargetShown(below, 'far below');
  assertPointsAtTarget(below, 'far below');
  assert.ok(below.box.b > below.viewport.h * 0.75, `at the foot of the screen: ${JSON.stringify(below.box)}`);
  await shot('below');

  // behind and to the left: an arrow on the left, not mirrored to the right
  const behind = await game.evaluate(targetSeen, { backM: 300, altM: 150, turnDeg: 150, hudBoxes: HUD_BOXES });
  assert.ok(behind.eye.z > 0 && behind.eye.x < 0, 'behind the camera and to its left');
  assert.equal(behind.edge, true, 'behind: an arrow at the edge');
  assertTargetShown(behind, 'behind');
  assertPointsAtTarget(behind, 'behind');
  await shot('behind');

  // in view: a pin whose stem ends on the target
  const ahead = await game.evaluate(targetSeen, { backM: 1500, altM: 250, lookAt: true, hudBoxes: HUD_BOXES });
  assert.equal(ahead.edge, false, 'in view: a pin');
  assertTargetShown(ahead, 'in view');
  assert.ok(Math.abs((ahead.box.l + ahead.box.r) / 2 - ahead.pinAt.x) < 1.5 && Math.abs(ahead.box.b - ahead.pinAt.y) < 1.5,
    `the pin stands on the target: ${JSON.stringify([ahead.box, ahead.pinAt])}`);
  await shot('ahead');
  await game.evaluate(releaseCamera);
  game.assertNoErrors();
}

test('desktop: the job\'s yellow marker shows far below the view, behind and in view', async () => {
  await lookForTarget({ size: 'desktop', name: 'desktop' });
});

test('a phone held upright: the job\'s yellow marker shows far below the view, behind and in view, clear of the HUD', async () => {
  await lookForTarget({ size: UPRIGHT_PHONE, touch: true, name: 'phone' });
});
