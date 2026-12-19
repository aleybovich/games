// Close pictures of the windsocks (js/features/wind/windsock-view.js), for looking at (the Read tool shows PNGs):
// the one floating beside the start and the one on the nearest cabin dock, in a steady wind of 0, 4, 8 and 15 kt,
// from the side and from three quarters ahead, on a desktop and on an upright phone.
//
//   node tests/harness/windsock-shots.mjs                       both sizes, all winds
//   node tests/harness/windsock-shots.mjs --sizes desktop --winds 0,8 --out /tmp/socks
//   node tests/harness/windsock-shots.mjs --floating 1          also the sock of the nearest floating dock head
//
// Files are written to <out>/<size>-<sock>-<kt>kt-<view>.png (default out: tests/artifacts/windsock).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SIZES = {
  desktop: { size: { width: 1280, height: 720 }, scale: 1, touch: false },
  phone: { size: { width: 390, height: 844 }, scale: 2, touch: true },
};
const SETTLE_S = 8;
const MOUTH_ABOVE_POST_M = 9.8; // WINDSOCK.postHeightM + mouthRadiusM
const DOCK_SCALE = 0.6; // DOCK_SOCK.scale
// where the camera looks from: along the sock (downwind), across it and up
const VIEWS = {
  side: { along: 0, across: 1, up: 0.05 },
  quarter: { along: -0.62, across: 0.72, up: 0.3 },
};

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/windsock', sizes: 'desktop,phone', winds: '0,4,8,15', quality: 'high', floating: '0' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/** Page side: the HUD and menus out of the way, so only the world is in the picture. */
function hideOverlays() {
  const style = document.createElement('style');
  style.textContent = 'body * { visibility: hidden !important; }';
  document.head.appendChild(style);
  const canvases = [...document.querySelectorAll('canvas')];
  const world = canvases.sort((a, b) => b.width * b.height - a.width * a.height)[0]; // the 3D view, not the minimap
  world.style.setProperty('visibility', 'visible', 'important');
}

/**
 * Page side: a steady wind of speedKt at the sock at (x, y, z), from the direction the land shelters least there
 * (the override is raised by the shelter, so the sock shows about speedKt), run until it has settled.
 * -> the windsocks listed.
 */
function steadyWind([speedKt, x, y, z, seconds]) {
  const sim = window.SeaplaneSim;
  const wind = sim.service('wind');
  window.__camHold = false;
  let best = { fromDeg: 0, share: 0 };
  for (let fromDeg = 0; fromDeg < 360; fromDeg += 15) {
    wind.override({ speedKt: 10, fromDeg, gustKt: 10 });
    const air = wind.sampleAt({ x, y, z });
    const share = Math.hypot(air.x, air.z) * 1.944 / 10;
    if (share > best.share) best = { fromDeg, share };
  }
  wind.override({ speedKt: 4, fromDeg: best.fromDeg, gustKt: 4 }); // turned to it, also when it is to hang limp
  sim.debug.advance(3);
  const raised = speedKt / Math.max(0.2, best.share);
  wind.override({ speedKt: raised, fromDeg: best.fromDeg, gustKt: raised });
  sim.debug.advance(seconds);
  return wind.windsocks();
}

/** Page side: the nearest cabin with (floating true) or without a floating head; the aircraft parked at its berth. */
async function parkAtCabin(floating) {
  const sim = window.SeaplaneSim;
  const cabins = await sim.world.cabinsWithin(sim.world.home.x, sim.world.home.z, 9000);
  const record = cabins.find(c => !!c.deckFloats === floating);
  if (!record) return null;
  sim.debug.reset({ x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 });
  await sim.debug.renderFrames(2);
  sim.debug.advance(1);
  return { dockX: record.dockX, dockZ: record.dockZ, deckY: record.deckY };
}

/** Page side: the camera held looking at (x, y, z) from distanceM along the direction (dx, dy, dz). */
function holdCamera([x, y, z, dx, dy, dz, distanceM]) {
  /* global camera */
  const length = Math.hypot(dx, dy, dz);
  window.__camHold = true;
  camera.up.set(0, 1, 0);
  camera.position.set(x + (dx / length) * distanceM, y + (dy / length) * distanceM, z + (dz / length) * distanceM);
  camera.lookAt(x, y, z);
  return camera.aspect;
}

/** How far back the camera stands so a box sizeM wide and high fills most of the picture (vertical fov 60). */
function distanceFor(sizeM, aspect) {
  const halfTan = Math.tan(Math.PI / 6);
  return (sizeM / 2 / halfTan / Math.min(1, aspect)) * 1.15;
}

async function shootSock(game, dir, prefix, sock, scale) {
  // the box round the sock: from the post 6 m downwind and 7 m down from the mouth, at the sock's scale
  const mouthY = sock.y + MOUTH_ABOVE_POST_M * scale + (sock.floating ? 0.45 : 0);
  const toward = (sock.towardDeg * Math.PI) / 180;
  const down = { x: Math.sin(toward), z: -Math.cos(toward) }; // where the sock points
  const centre = [sock.x + down.x * 2.6 * scale, mouthY - 2.6 * scale, sock.z + down.z * 2.6 * scale];
  const sizeM = 8.5 * scale;
  for (const [name, view] of Object.entries(VIEWS)) {
    const look = [view.along * down.x - view.across * down.z, view.up, view.along * down.z + view.across * down.x];
    const aspect = await game.evaluate(holdCamera, [...centre, ...look, 1]);
    await game.evaluate(holdCamera, [...centre, ...look, distanceFor(sizeM, aspect)]);
    const file = path.join(dir, `${prefix}-${name}.png`);
    await game.screenshot(file, { frames: 3 });
    console.log(file, `(shows ${sock.speedKt.toFixed(1)} kt)`);
  }
}

const nearestTo = (socks, at) =>
  socks.filter(s => !s.floating).sort((a, b) => Math.hypot(a.x - at.dockX, a.z - at.dockZ) - Math.hypot(b.x - at.dockX, b.z - at.dockZ))[0];

async function shots(sizeName, args, dir) {
  const spec = SIZES[sizeName];
  const storage = { 'ff.q': JSON.stringify(args.quality), 'ff.set.wind': '"easy"' };
  const game = await launchGame({ size: spec.size, scale: spec.scale, touch: spec.touch, storage });
  try {
    await game.startTask('free', { seed: 1 });
    await game.evaluate(hideOverlays);
    const winds = args.winds.split(',').map(Number);
    for (const kt of winds) {
      const start = (await game.evaluate(() => window.SeaplaneSim.service('wind').windsocks())).find(s => s.floating);
      const socks = await game.evaluate(steadyWind, [kt, start.x, start.y + 10, start.z, SETTLE_S]);
      await shootSock(game, dir, `${sizeName}-start-${kt}kt`, socks.find(s => s.floating), 1);
    }
    const kinds = args.floating === '1' ? [['dock', false], ['float', true]] : [['dock', false]];
    for (const [label, floating] of kinds) {
      const at = await game.evaluate(parkAtCabin, floating);
      if (!at) {
        console.log(`no ${label} cabin found`);
        continue;
      }
      for (const kt of winds) {
        const here = nearestTo(await game.evaluate(() => window.SeaplaneSim.service('wind').windsocks()), at);
        const socks = await game.evaluate(steadyWind, [kt, here.x, here.y + 6, here.z, SETTLE_S]);
        await shootSock(game, dir, `${sizeName}-${label}-${kt}kt`, nearestTo(socks, at), DOCK_SCALE);
      }
    }
    if (game.errors.length) console.log('PAGE ERRORS:\n' + game.errors.join('\n'));
  } finally {
    await game.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = path.resolve(SEAPLANE_DIR, args.out);
  for (const sizeName of args.sizes.split(',')) await shots(sizeName, args, dir);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
