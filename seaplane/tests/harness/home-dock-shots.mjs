// Pictures of the home dock on the shore by the start (js/core/home-site.js), for looking at (the Read tool shows PNGs):
// the menu backdrop, the start of a free flight from behind, the dock from above with the shore, and close views.
//
//   node tests/harness/home-dock-shots.mjs                  a touch phone in landscape (844 x 390), Fast and High graphics
//   node tests/harness/home-dock-shots.mjs --quality high   High graphics only
//
// Files are written to <out>/<quality>-<shot>.png (default out: tests/artifacts/home-dock).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/home-dock', quality: 'low,high' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/** Page side: the menu's orbiting camera at angle `a` (radians) round the aircraft at home. */
function orbitTo(a) {
  /* global orbitA:writable */
  orbitA = a;
}

/**
 * Page side: the camera held at a point given in home model space (x to the aircraft's right, -z ahead, y up),
 * looking at another such point.
 */
function holdCamera([x, y, z, lx, ly, lz]) {
  /* global camera, START, homeToWorld */
  const from = homeToWorld(START, x, z), to = homeToWorld(START, lx, lz);
  window.__camHold = true;
  camera.up.set(0, 1, 0);
  camera.position.set(from.x, y, from.z);
  camera.lookAt(to.x, ly, to.z);
}

async function shoot(game, dir, quality, name) {
  const file = path.join(dir, `${quality}-${name}.png`);
  await game.screenshot(file, { frames: 6 });
  console.log(file);
}

async function shots(quality, dir) {
  const game = await launchGame({ size: 'phone', touch: true, storage: { 'ff.q': JSON.stringify(quality) } });
  try {
    // the menu, over the aircraft berthed at home (the camera orbits it)
    await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(20));
    for (const [name, a] of [['menu', null], ['menu-orbit-a', 1.2], ['menu-orbit-b', 2.4], ['menu-orbit-c', 4.2]]) {
      if (a != null) await game.evaluate(orbitTo, a);
      await shoot(game, dir, quality, name);
    }
    await game.startTask('free', { seed: 1 });
    await game.evaluate(() => { document.getElementById('banner').hidden = true; });
    await shoot(game, dir, quality, 'free-start');
    // from above and behind-left: the shore, the platform, the pier, the gangway and the aircraft at the pontoon
    await game.evaluate(holdCamera, [-20, 55, 55, -18, 0, 0]);
    await shoot(game, dir, quality, 'above-wide');
    await game.evaluate(holdCamera, [-6, 9, 30, -22, 1, 2]);
    await shoot(game, dir, quality, 'pier-low');
    await game.evaluate(holdCamera, [-12, 4, -22, -30, 2, 4]);
    await shoot(game, dir, quality, 'shore-from-water');
    await game.evaluate(holdCamera, [14, 3, -10, -4, 1, 3]);
    await shoot(game, dir, quality, 'berth-close');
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
