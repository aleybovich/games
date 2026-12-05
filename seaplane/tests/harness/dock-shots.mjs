// Pictures of the wooden docks and of the target marker in view and behind terrain, for looking at (the Read tool
// shows PNGs).
//
//   node tests/harness/dock-shots.mjs                  a touch phone in landscape (844 x 390), Fast and High graphics
//   node tests/harness/dock-shots.mjs --quality high   High graphics only
//
// Files are written to <out>/<quality>-<shot>.png (default out: tests/artifacts/docks).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CABIN_CHUNK = [1, -1]; // the cabin nearest to home

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/docks', quality: 'low,high' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/** Page side: the aircraft at the cabin's berth, the camera on the water looking at the dock from (sideM, backM, upM). */
async function cabinDockView([cx, cz, sideM, backM, upM]) {
  /* global camera */
  const sim = window.SeaplaneSim;
  const r = await sim.world.cabinInChunk(cx, cz);
  sim.debug.reset({ x: r.berthX, z: r.berthZ, headingDeg: (r.approachHeadingDeg + 180) % 360 });
  await sim.debug.renderFrames(12);
  const out = { x: Math.cos(r.waterAngle), z: Math.sin(r.waterAngle) }; // from the dock toward the water
  const across = { x: -out.z, z: out.x };
  window.__camHold = true;
  camera.up.set(0, 1, 0);
  camera.position.set(r.dockX + out.x * backM + across.x * sideM, r.deckY + upM, r.dockZ + out.z * backM + across.z * sideM);
  camera.lookAt(r.dockX - out.x * 2, r.deckY, r.dockZ - out.z * 2);
}

/** Page side: back to the chase camera, the aircraft at (x, z) heading for the target at (tx, tz), at height y. */
async function flyToward([x, z, tx, tz, y]) {
  const sim = window.SeaplaneSim;
  window.__camHold = false;
  const headingDeg = (Math.atan2(tx - x, -(tz - z)) * 180 / Math.PI + 360) % 360;
  sim.debug.reset(y ? { x, z, headingDeg, y, speed: 50 } : { x, z, headingDeg });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: y ? 0.7 : 0, flaps: 0 });
  sim.map.setTarget({ x: tx, z: tz, label: 'Target' }, 'shots');
  await sim.debug.renderFrames(12);
}

/** Page side: a point on the water 1.5 to 4 km from home with high ground between (as in tests/e2e/docks.test.js). */
function pointBehindRidge() {
  /* global terrainHeight */
  for (let deg = 200; deg <= 340; deg += 5) {
    const a = deg * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a);
    for (let d = 1500; d <= 4000; d += 250) {
      const x = dx * d, z = dz * d;
      if (terrainHeight(x, z) > -2) continue;
      let highest = -Infinity;
      for (let s = 50; s < d - 50; s += 5) highest = Math.max(highest, terrainHeight(dx * s, dz * s));
      if (highest > 80) return { x, z };
    }
  }
  return null;
}

/** Page side: the camera beside the supply run's dock (a tracked map mark), looking along it. */
async function supplyDockView() {
  /* global camera, MAP */
  const sim = window.SeaplaneSim;
  const dock = MAP.marks.find(m => m.k === 'dock');
  const facing = dock.o.rotation.y;
  const toShore = { x: Math.sin(facing), z: Math.cos(facing) }; // local +z
  sim.debug.reset({ x: dock.x - toShore.x * 30, z: dock.z - toShore.z * 30, headingDeg: 0 });
  await sim.debug.renderFrames(12);
  window.__camHold = true;
  camera.up.set(0, 1, 0);
  camera.position.set(dock.x - toShore.x * 22 + toShore.z * 9, 4, dock.z - toShore.z * 22 - toShore.x * 9);
  camera.lookAt(dock.x, 1, dock.z);
}

async function shoot(game, dir, quality, name) {
  // the start-of-task banner would sit over the marker
  await game.evaluate(() => { document.getElementById('banner').hidden = true; });
  const file = path.join(dir, `${quality}-${name}.png`);
  await game.screenshot(file, { frames: 4 });
  console.log(file);
}

async function shots(quality, dir) {
  const game = await launchGame({ size: 'phone', touch: true, storage: { 'ff.q': JSON.stringify(quality) } });
  try {
    await game.startTask('free', { seed: 1 });
    await shoot(game, dir, quality, 'home-dock');
    await game.evaluate(cabinDockView, [...CABIN_CHUNK, 9, 10, 2.5]);
    await shoot(game, dir, quality, 'cabin-dock');
    await game.evaluate(cabinDockView, [...CABIN_CHUNK, -4, 5, 1.2]);
    await shoot(game, dir, quality, 'cabin-dock-close');
    await game.evaluate(cabinDockView, [...CABIN_CHUNK, 25, 45, 12]);
    await shoot(game, dir, quality, 'cabin-dock-wide');
    await game.evaluate(flyToward, [0, 0, 0, -1500, 120]);
    await shoot(game, dir, quality, 'target-clear');
    const ridge = await game.evaluate(pointBehindRidge);
    await game.evaluate(flyToward, [0, 0, ridge.x, ridge.z, 60]);
    await shoot(game, dir, quality, 'target-blocked');
    await game.startTask('cargo', { seed: 3 });
    await game.evaluate(supplyDockView);
    await shoot(game, dir, quality, 'supply-dock');
    if (game.errors.length) console.log('PAGE ERRORS:\n' + game.errors.join('\n'));
  } finally {
    await game.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = path.resolve(SEAPLANE_DIR, args.out);
  for (const quality of args.quality.split(',')) await shots(quality, dir);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
