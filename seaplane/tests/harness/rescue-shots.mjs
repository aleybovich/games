// Pictures of the search and rescue mission for looking at (the Read tool shows PNGs): the start with its marker,
// the stranded people waving and jumping up close, the pickup, the people on the pier.
//
//   node tests/harness/rescue-shots.mjs                    a phone in landscape (844 x 390), High graphics
//   node tests/harness/rescue-shots.mjs --quality low      Fast graphics
//   node tests/harness/rescue-shots.mjs --shore 6 --boat 2 the seeds of the shore camp and of the skiff
//   node tests/harness/rescue-shots.mjs --only boat        one part only: shore (with the pier), pier or boat
//
// Files are written to <out>/<shot>-<text size>.png (default out: tests/artifacts/rescue).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FRAMES = 14;

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/rescue', quality: 'high', shore: '6', boat: '2', only: 'shore,boat' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/** Page side: starts the rescue with a seed and returns its plan (mission:planned). */
async function startRescue(seed) {
  const sim = window.SeaplaneSim;
  let plan = null;
  const stop = sim.on('mission:planned', planned => {
    plan = planned;
  });
  sim.debug.setTaskSeed(seed);
  await sim.startTask('rescue');
  stop();
  window.__camHold = false;
  return plan;
}

/** Page side: the aircraft at rest on the water at (x, z), nose toward (tx, tz); the flight goes on for `seconds`. */
function parkAt([x, z, tx, tz, seconds]) {
  const sim = window.SeaplaneSim;
  const headingDeg = (Math.atan2(tx - x, -(tz - z)) * 180 / Math.PI + 360) % 360;
  sim.debug.reset({ x, z, headingDeg });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
  sim.debug.advance(seconds);
  return sim.mode();
}

/** Page side: the aircraft in the air `distanceM` short of (tx, tz), heading for it, `heightM` up. */
function flyAt([tx, tz, fromX, fromZ, distanceM, heightM]) {
  const sim = window.SeaplaneSim;
  const length = Math.hypot(fromX - tx, fromZ - tz) || 1;
  const x = tx + (fromX - tx) / length * distanceM;
  const z = tz + (fromZ - tz) / length * distanceM;
  const headingDeg = (Math.atan2(tx - x, -(tz - z)) * 180 / Math.PI + 360) % 360;
  sim.debug.reset({ x, z, headingDeg, y: heightM, speed: 45 });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.7, flaps: 0 });
  sim.debug.advance(1);
}

/** Page side: holds the camera at one point looking at another (world metres). */
function holdCamera([x, y, z, lookX, lookY, lookZ]) {
  /* global camera */
  window.__camHold = true;
  camera.up.set(0, 1, 0);
  camera.position.set(x, y, z);
  camera.lookAt(lookX, lookY, lookZ);
}

function releaseCamera() {
  window.__camHold = false;
}

/** Page side: where the people stand now: the middle of the visible figures and the ground or deck under them. */
function peopleSpot() {
  /* global scene */
  const figures = [];
  scene.traverse(object => {
    let shown = object.name === 'rescue-person';
    for (let o = object; o && shown; o = o.parent) shown = o.visible;
    if (shown) figures.push(object);
  });
  if (!figures.length) return null;
  const sum = { x: 0, y: 0, z: 0 };
  for (const figure of figures) {
    const p = figure.getWorldPosition(new THREE.Vector3());
    sum.x += p.x;
    sum.y += p.y;
    sum.z += p.z;
  }
  const n = figures.length;
  return { x: sum.x / n, y: sum.y / n, z: sum.z / n, count: n };
}

/**
 * A point on water known to be clear, about awayM from the pickup: on the taxi line from the landing water, or (a
 * skiff: the landing water is where it floats) along the landing lane.
 */
function waterNear(target, awayM) {
  const pickup = target.pickup;
  const dx = target.landing.x - pickup.x;
  const dz = target.landing.z - pickup.z;
  const length = Math.hypot(dx, dz);
  if (length >= awayM) return { x: pickup.x + dx / length * awayM, z: pickup.z + dz / length * awayM };
  return { x: target.landing.x + Math.sin(target.landing.heading) * awayM, z: target.landing.z - Math.cos(target.landing.heading) * awayM };
}

async function shoot(game, out, name) {
  for (const size of ['small', 'medium']) {
    await game.evaluate(value => window.SeaplaneSim.ui.setTextSize(value), size);
    const file = await game.screenshot(path.join(out, `${name}-${size}.png`), { frames: FRAMES });
    console.log(path.relative(SEAPLANE_DIR, file));
  }
  await game.evaluate(() => window.SeaplaneSim.ui.setTextSize('small'));
}

/** The camera `backM` from the people toward (fromX, fromZ), `upM` above them, looking at their chests. */
async function closeUp(game, from, backM, upM, sideM = 0) {
  const spot = await game.evaluate(peopleSpot);
  if (!spot) throw new Error('no people in the scene');
  const length = Math.hypot(from.x - spot.x, from.z - spot.z) || 1;
  const ux = (from.x - spot.x) / length;
  const uz = (from.z - spot.z) / length;
  await game.evaluate(holdCamera, [spot.x + ux * backM - uz * sideM, spot.y + upM, spot.z + uz * backM + ux * sideM, spot.x, spot.y + 1.45, spot.z]);
  return spot;
}

/** The waiting party: from the air with the marker, waving, jumping as the aircraft stops near, coming aboard. */
async function partyShots(game, out, seed, name) {
  const plan = await game.evaluate(startRescue, seed);
  const target = plan.target;
  const pickup = target.pickup;
  await game.advance(0.5);
  if (name === 'shore') await shoot(game, out, 'start-marker');
  await game.evaluate(flyAt, [pickup.x, pickup.z, target.landing.x, target.landing.z, 900, 120]);
  await shoot(game, out, `${name}-approach`);
  // the aircraft still in the air, far off: they wave
  const from = waterNear(target, 150);
  await game.evaluate(flyAt, [pickup.x, pickup.z, from.x, from.z, 700, 150]);
  await closeUp(game, from, 3.6, 1.7, 1.6);
  await shoot(game, out, `${name}-waving`);
  // on the water close by: they jump; then alongside: they come aboard
  const near = waterNear(target, 150);
  await game.evaluate(parkAt, [near.x, near.z, pickup.x, pickup.z, 1.37]);
  await closeUp(game, near, 3.8, 1.8, -1.8);
  await shoot(game, out, `${name}-cheering`);
  await closeUp(game, near, 9, 2.4, 3);
  await shoot(game, out, `${name}-cheering-wide`);
  const beside = waterNear(target, 24);
  await game.evaluate(parkAt, [beside.x, beside.z, pickup.x, pickup.z, 1.6]);
  await game.evaluate(releaseCamera);
  await shoot(game, out, `${name}-pickup`);
  const spot = await closeUp(game, beside, 7, 2.2, 4);
  if (spot) await shoot(game, out, `${name}-pickup-close`);
  await game.evaluate(releaseCamera);
  return { plan, beside };
}

/** The pier: the approach with its marker, berthed with the people climbing out, and them waving on the deck. */
async function pierShots(game, out, plan, beside) {
  await game.evaluate(parkAt, [beside.x, beside.z, plan.target.pickup.x, plan.target.pickup.z, 9]);
  const pier = plan.pier;
  const out2 = { x: pier.berth.x - Math.sin(pier.facing), z: pier.berth.z - Math.cos(pier.facing) };
  await game.evaluate(flyAt, [pier.berth.x, pier.berth.z, out2.x + (out2.x - pier.berth.x) * 500, out2.z + (out2.z - pier.berth.z) * 500, 700, 90]);
  await shoot(game, out, 'pier-approach');
  // berthed a little off the end of the pier and to one side, nose toward it: the people are ahead in the chase view
  const side = { x: Math.cos(pier.facing), z: -Math.sin(pier.facing) };
  const berth = { x: pier.berth.x - Math.sin(pier.facing) * 6 + side.x * 7, z: pier.berth.z - Math.cos(pier.facing) * 6 + side.z * 7 };
  await game.evaluate(parkAt, [berth.x, berth.z, pier.x, pier.z, 3.4]);
  await shoot(game, out, 'pier-arrival');
  const seaward = { x: pier.x - Math.sin(pier.facing) * 40 - side.x * 30, z: pier.z - Math.cos(pier.facing) * 40 - side.z * 30 };
  await closeUp(game, seaward, 6, 1.9, 0);
  await shoot(game, out, 'pier-climbing-out');
  await game.advance(5.2);
  await game.evaluate(releaseCamera);
  await shoot(game, out, 'pier-thanks-chase');
  await closeUp(game, pier.berth, 4.4, 1.7, 1.2);
  await shoot(game, out, 'pier-thanks');
  await game.evaluate(releaseCamera);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const out = path.resolve(SEAPLANE_DIR, args.out);
  const game = await launchGame({ size: 'phone', touch: true, storage: { 'ff.q': JSON.stringify(args.quality) } });
  try {
    const only = args.only.split(',');
    if (only.includes('shore')) {
      const shore = await partyShots(game, out, Number(args.shore), 'shore');
      await pierShots(game, out, shore.plan, shore.beside);
    } else if (only.includes('pier')) {
      const plan = await game.evaluate(startRescue, Number(args.shore));
      await pierShots(game, out, plan, waterNear(plan.target, 24));
    }
    if (only.includes('boat')) await partyShots(game, out, Number(args.boat), 'boat');
    game.assertNoErrors();
  } finally {
    await game.close();
  }
}

await main();
