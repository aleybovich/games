// The red second mark of a distress call taken in flight while a job is aboard (ARCHITECTURE 4.9, 4.18.3): the HUD
// shows it (a pin, or an arrow at the screen's edge) clear of the HUD's boxes, and the nav map shows it, also when the
// survivors lie off the map. The owner, on an iPhone held upright: "while I'm on a job I get a mayday, I accept it,
// but I don't get a red marker for the direction of the survivors". There the nav map stands on the horizon ahead and
// the pin faded under it, the arrow of survivors behind faded under the WORK chip, and the map drew the survivors only
// while they were on it. Desktop and an upright phone (touch), each with its own browser.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const SEED = 381;
const OPEN_WATER = { x: 47.9, z: -475.4 };
const ALTITUDE_M = 330;
const SPEED_MPS = 52;
/** A small map (radius m), so that the survivors (planned 1.2 to 6 km away) are off it. */
const MAP_RADIUS_M = 300;
const UPRIGHT_PHONE = { width: 390, height: 844 };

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

/** A job from the home board aboard, then in the air over open water with a distress call offered on the radio. */
async function jobAboardAndCallOffered(game) {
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
function markSeen() {
  const sim = window.SeaplaneSim;
  const el = document.getElementById('mk2');
  const box = node => {
    const r = node.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
  };
  const blockers = [...document.querySelectorAll('.tl .inst,#slot-left>*,#obj,.tr .btn,#nav,#slot-bottom-left>*,.br .btn,.thr')]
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
    colour: getComputedStyle(el.querySelector('.d')).borderBottomColor,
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
  assert.equal((await game.evaluate(markSeen)).call.state, 'offer', 'the call is on the radio');
  await press(game);
  await game.advance(0.5);
  await flyAtSurvivors(game, 0);
  const ahead = await game.evaluate(markSeen);
  assert.equal(ahead.call.state, 'taken');
  assert.equal(ahead.job && ahead.job.id, job, 'the job stays aboard');
  assert.equal(ahead.edge, false, 'survivors ahead: a pin');
  assertMarkShown(ahead, 'ahead');
  await flyAtSurvivors(game, 180);
  const behind = await game.evaluate(markSeen);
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
