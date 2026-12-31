// Pictures of a burning spot fire (the Water bomber job's fire, sim.world.addFireDrop), for looking at.
//
//   node tests/harness/fire-shots.mjs                          every view, High graphics, a phone in landscape
//   node tests/harness/fire-shots.mjs --views near,dusk        only these views
//   node tests/harness/fire-shots.mjs --quality low
//
// Files are written to <out>/<view>[-<frame>].png (default out: tests/artifacts/fire-look).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// distance from the fire (m), height above it (m), how high above the fire the camera looks (m), hour of the day,
// what is left of the fire; frames: that many pictures, everyS apart, to see it move
const VIEWS = {
  near: { distanceM: 90, upM: 28, lookUpM: 16, hours: 13, strength: 1 },
  pass: { distanceM: 240, upM: 70, lookUpM: 30, hours: 13, strength: 1 },
  far: { distanceM: 1100, upM: 160, lookUpM: 90, hours: 13, strength: 1 },
  above: { distanceM: 60, upM: 130, lookUpM: 0, hours: 13, strength: 1 },
  weak: { distanceM: 150, upM: 45, lookUpM: 18, hours: 13, strength: 0.35 },
  dusk: { distanceM: 240, upM: 60, lookUpM: 30, hours: 21.8, strength: 1 },
  night: { distanceM: 240, upM: 60, lookUpM: 30, hours: 0.5, strength: 1 },
  motion: { distanceM: 120, upM: 35, lookUpM: 22, hours: 13, strength: 1, frames: 4, everyS: 0.25 },
};
const BURN_IN_S = 20; // the smoke column has its full height by then

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/fire-look', quality: 'high', views: Object.keys(VIEWS).join(',') };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/** Page side: the camera looking at the fire over the lowest ground; the aircraft high up and out of the picture. */
async function lookAtFire([view, burnInS]) {
  /* global placeCamera, terrainHeight, ENV_MAP */
  const sim = window.SeaplaneSim;
  const fire = sim.tasks.find(t => t.id === 'fire').fire;
  const atmosphere = sim.service('atmosphere');
  if (atmosphere) {
    ENV_MAP.minIntervalS = 0;
    atmosphere.setTime(view.hours);
    atmosphere.setWeather('clear', { seconds: 0 });
  }
  let best = 0, lowest = Infinity;
  for (let i = 0; i < 48; i++) {
    const a = i / 48 * Math.PI * 2;
    let top = -Infinity;
    for (let r = 0.2; r <= 1; r += 0.1) top = Math.max(top, terrainHeight(fire.x + Math.cos(a) * view.distanceM * r, fire.z + Math.sin(a) * view.distanceM * r));
    if (top < lowest) { lowest = top; best = a; }
  }
  const camX = fire.x + Math.cos(best) * view.distanceM, camZ = fire.z + Math.sin(best) * view.distanceM;
  const camY = Math.max(fire.y + view.upM, Math.max(0, terrainHeight(camX, camZ)) + 12);
  fire.strength = view.strength;
  sim.debug.reset({ x: camX + Math.cos(best) * 300, z: camZ + Math.sin(best) * 300, y: 1500, speed: 55, headingDeg: 0 });
  sim.debug.advance(burnInS);
  window.__camHold = true;
  await sim.debug.renderFrames(view.hours > 20 || view.hours < 4 ? 40 : 14);
  placeCamera(camX, camY, camZ, fire.x, fire.y + view.lookUpM, fire.z);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = path.resolve(SEAPLANE_DIR, args.out);
  const game = await launchGame({ size: 'phone', touch: true, storage: { 'ff.q': JSON.stringify(args.quality) } });
  try {
    await game.startTask('fire', { seed: 7 });
    await game.evaluate(() => { document.getElementById('hud').style.visibility = 'hidden'; });
    for (const name of args.views.split(',')) {
      const view = VIEWS[name];
      if (!view) throw new Error(`unknown view ${name}`);
      await game.evaluate(lookAtFire, [view, BURN_IN_S]);
      for (let frame = 1; frame <= (view.frames || 1); frame++) {
        if (frame > 1) await game.evaluate(seconds => { window.SeaplaneSim.debug.advance(seconds); }, view.everyS);
        const file = path.join(dir, view.frames ? `${name}-${frame}.png` : `${name}.png`);
        await game.screenshot(file, { frames: 2, timeout: 120000 });
        console.log(path.relative(SEAPLANE_DIR, file));
      }
    }
    game.assertNoErrors();
  } finally {
    await game.close();
  }
}

await main();
