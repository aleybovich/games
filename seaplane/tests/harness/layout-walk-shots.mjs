// Pictures of the work game's people on every kind of cabin dock (js/core/cabin-sites.js `dock`): passengers coming
// down the walk to a job's dock, and the dock hands carrying a load aboard, on a straight jetty, an L-shaped pier, a
// stone quay, a floating pontoon with its ramp and at lighthouse stations, for looking at (the Read tool shows PNGs).
// The scenes are the missions service's own (showPassengers, showCargo) at the dock of a real site, the aircraft
// laid against the head; the camera stands on the water off the dock.
//
//   node tests/harness/layout-walk-shots.mjs                       desktop HD (1280 x 720), High
//   node tests/harness/layout-walk-shots.mjs --out dir --quality low
//
// Files: <out>/<site>-passengers.png, <site>-cargo.png, and contact.png (all of them on one sheet, with ImageMagick's
// montage where it is installed). Default out: tests/artifacts/layout-walks.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';
import { layAlongside } from './alongside.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/**
 * [name, chunk x, chunk z, from the water]: the sites (as the site search has them; printed as found in the page).
 * from the water: the passengers seen from off the head, the house and its tower behind them.
 */
const SITES = [
  ['jetty', 3, -2],
  ['lpier', 1, -1],
  ['quay', 4, 1],
  ['pontoon', 2, 4],
  ['lighthouse', 3, 2, true],
  ['lighthouse-pontoon', -2, 10],
];
/** Seconds after the scene begins: the passengers part way down, the hands part way through the load. */
const PASSENGERS_S = 5;
const CARGO_S = 9;

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/layout-walks', quality: 'high', sites: SITES.map(s => s[0]).join(',') };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/* ---------- page side ---------- */

/** The record's dock as the work game hands it to the missions service (career/dock-wiring.js cabinDeck). */
async function deckSpecOf([cx, cz]) {
  const r = await window.SeaplaneSim.world.cabinInChunk(cx, cz);
  return {
    record: { dock: r.dock, kind: r.kind, house: r.house, houseSide: r.houseSide },
    spec: { shape: 'cabin', dockX: r.dockX, dockZ: r.dockZ, waterAngle: r.waterAngle, deckY: r.deckY, dockLengthM: r.dockLengthM, dockWalk: r.dockWalk, deckFloats: r.deckFloats },
  };
}

/** Starts a scene of the missions service at the dock: 'passengers' (coming down for the aircraft) or 'cargo' (loading). */
function startScene([kind, spec]) {
  const sim = window.SeaplaneSim;
  const service = sim.service('missions');
  if (window.__walkScene) window.__walkScene.dispose();
  const scene = kind === 'passengers'
    ? service.showPassengers({ count: 6, seed: { x: spec.dockX, z: spec.dockZ }, at: spec })
    : service.showCargo({ dock: spec, count: 8, kinds: ['crate', 'carton', 'sack'], mode: 'load' });
  if (kind === 'cargo') scene.start();
  else scene.board();
  window.__walkScene = scene;
  window.__walkTimeS = 0;
  if (!window.__walkHooked) {
    window.__walkHooked = true;
    sim.on('frame', dt => {
      window.__walkTimeS += dt || 0;
      if (window.__walkScene) window.__walkScene.update(window.__walkTimeS);
    });
  }
}

/**
 * The camera at a point of the cabin's model space (x along the shore, z out along the dock line; here from the
 * middle of the dock head, so the shore is at -z), `upM` above the head, looking at (lookX, lookZ), 0.6 m above it.
 */
function aimAt([spec, camX, camZ, upM, lookX, lookZ]) {
  /* global camera */
  const out = { x: Math.cos(spec.waterAngle), z: Math.sin(spec.waterAngle) };
  const along = { x: Math.sin(spec.waterAngle), z: -Math.cos(spec.waterAngle) }; // the cabin's model +x
  const at = (x, z) => ({ x: spec.dockX + along.x * x + out.x * z, z: spec.dockZ + along.z * x + out.z * z });
  const eye = at(camX, camZ);
  const look = at(lookX, lookZ);
  window.__camHold = true;
  camera.up.set(0, 1, 0);
  camera.position.set(eye.x, spec.deckY + upM, eye.z);
  camera.lookAt(look.x, spec.deckY + 0.6, look.z);
}

/* ---------- node side ---------- */

async function shoot(game, file) {
  await game.evaluate(() => window.SeaplaneSim.ui.toast(null));
  await game.screenshot(file, { frames: 3 });
  console.log(file);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = path.resolve(SEAPLANE_DIR, args.out);
  const wanted = new Set(args.sites.split(','));
  const game = await launchGame({ size: 'hd', storage: { 'ff.q': JSON.stringify(args.quality) } });
  const files = [];
  try {
    await game.startTask('free', { seed: 3 });
    for (const [name, cx, cz, fromWater] of SITES.filter(s => wanted.has(s[0]))) {
      const { record, spec } = await game.evaluate(deckSpecOf, [cx, cz]);
      console.log(name, `${cx},${cz}`, JSON.stringify(record));
      for (const [kind, atS] of [['passengers', PASSENGERS_S], ['cargo', CARGO_S]]) {
        await game.evaluate(layAlongside, [`${cx},${cz}`]);
        await game.advance(0.5);
        await game.page.waitForTimeout(300); // the chunk's buildings come from the world in real time
        await game.evaluate(startScene, [kind, spec]);
        await game.advance(atS);
        // from above the beach on the shore side (away from a boathouse), the dock and its people before the aircraft
        const side = -(record.houseSide || 1);
        if (kind === 'passengers' && fromWater) await game.evaluate(aimAt, [spec, side * 9, 9, 6, 0, -9]);
        else if (kind === 'passengers') await game.evaluate(aimAt, [spec, side * 8, -12, 7, 0.5 * side, -3.5]);
        else await game.evaluate(aimAt, [spec, side * 6.5, -6.5, 4, 0.5 * side, 0.3]);
        const file = path.join(dir, `${name}-${kind}.png`);
        await shoot(game, file);
        files.push(file);
      }
    }
    await game.evaluate(() => {
      if (window.__walkScene) window.__walkScene.dispose();
      window.__walkScene = null;
    });
    if (game.errors.length) console.log('PAGE ERRORS:\n' + game.errors.join('\n'));
  } finally {
    await game.close();
  }
  try {
    const sheet = path.join(dir, 'contact.png');
    execFileSync('montage', ['-label', '%t', ...files, '-tile', '2x', '-geometry', '640x360+4+4', sheet]);
    console.log(sheet);
  } catch (error) {
    console.log('no contact sheet (ImageMagick montage):', error.message);
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
