// Pictures of the other aircraft on the nav map and of the chase (docs/ARCHITECTURE.md 4.9, Aircraft and the chase),
// for looking at: an upright phone (390x844, touch) and a desktop (1280x720).
//
//   node tests/harness/chase-shots.mjs --out <dir> [--tag after] [--sizes phone,desktop] [--scenes map,chase]
//
// Files: <out>/<tag>-<scene>-<size>.png (the whole screen) and <out>/<tag>-<scene>-<size>-map.png (the map panel).
import path from 'node:path';
import { launchGame } from './game.mjs';

const SIZES = {
  phone: { size: { width: 390, height: 844 }, touch: true, scale: 2 },
  desktop: { size: { width: 1280, height: 720 }, touch: false, scale: 1 },
  landscape: { size: { width: 844, height: 390 }, touch: true, scale: 2 },
};

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/chase', tag: 'after', sizes: 'phone,desktop', scenes: 'map,chase' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/* ---------------- page side ---------------- */

/** The player level at heightM over (x, z) toward headingDeg, held there by a simple pilot. */
function placePlayer([x, z, heightM, headingDeg]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  sim.debug.reset({ x, z, headingDeg, y: heightM + 2.2, speed: 48 });
  sim.debug.setPilot((dt, plane) => {
    const err = ((((headingDeg - plane.heading) % 360) + 540) % 360) - 180;
    const bank = Math.max(-25, Math.min(25, err * 1.5)) * D2R;
    const roll = Math.max(-0.5, Math.min(0.5, (bank - plane.bank) * 1.5));
    const vsWant = Math.max(-3, Math.min(3, (heightM - (plane.pos.y - 2.2)) * 0.1));
    const pitch = Math.max(-0.4, Math.min(0.4, (vsWant - plane.vs) * 0.12 + 0.05));
    return { pitch, roll, yaw: 0, throttle: 0.75, flaps: 0 };
  });
}

/**
 * Aircraft round the player: each [east m, north m, headingDeg, heightM (0: moored on the water), type]. A flying one
 * cruises straight on; one on the water stays moored.
 */
function spawnRound(list) {
  const sim = window.SeaplaneSim;
  const svc = sim.service('traffic');
  const p = sim.plane.pos;
  const D2R = Math.PI / 180;
  return list.map(([east, north, headingDeg, heightM, type]) => {
    let x = p.x + east;
    let z = p.z - north;
    const choice = { type: type || 'beaver', livery: 'red' };
    if (!heightM) {
      // the nearest deep water to the place asked for
      search: for (let r = 0; r < 1500; r += 40) {
        for (let k = 0; k < 16; k++) {
          const tx = p.x + east + Math.cos(k * Math.PI / 8) * r;
          const tz = p.z - north + Math.sin(k * Math.PI / 8) * r;
          const deep = [[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60]].every(([dx, dz]) => sim.world.heightAt(tx + dx, tz + dz) < -4);
          if (deep) { x = tx; z = tz; break search; }
        }
      }
      return svc.spawn({
        kind: 'depart', place: { x, y: 0, z, headingDeg, speedMs: 0, onWater: true }, taxi: [{ x, z }],
        runway: { x, z, headingDeg }, route: [{ x, z }], cruiseHeightM: 300, waitS: 1e6,
      }, choice);
    }
    const far = { x: x + Math.sin(headingDeg * D2R) * 30000, z: z - Math.cos(headingDeg * D2R) * 30000 };
    return svc.spawn({
      kind: 'pass', place: { x, y: heightM + 2.2, z, headingDeg, speedMs: 48, onWater: false }, route: [far], cruiseHeightM: heightM,
    }, choice);
  });
}

/** The map shown at radiusM, large or small, drawn now. */
async function showMap([radiusM, big]) {
  /* global MAP, setMap, setMapRadius, drawMap, placeNav */
  const sim = window.SeaplaneSim;
  setMap(true);
  if (MAP.big !== !!big) document.getElementById('nav-big').click();
  setMapRadius(radiusM);
  await sim.debug.renderFrames(3);
  // the terrain tiles come from a worker: wait for them, then draw again
  for (let i = 0; i < 40 && MAP.pending.size; i++) await new Promise(r => setTimeout(r, 100));
  await new Promise(r => setTimeout(r, 300));
  drawMap();
  await new Promise(r => setTimeout(r, 300));
  drawMap();
  placeNav();
}

/* ---------------- node side ---------------- */

async function shot(game, out, name) {
  const file = path.join(out, `${name}.png`);
  await game.screenshot(file, { frames: 2, timeout: 120000 });
  await game.evaluate(() => { /* global drawMap */ drawMap(); });
  await game.page.locator('#nav').screenshot({ path: path.join(out, `${name}-map.png`) });
  console.log(file);
}

// two places: over open water near home, and over land
const PLACES = {
  water: { at: [0, 0, 350, 20], rel: true },
  land: { at: [0, 0, 700, 200], rel: true, east: 2600, north: 1400 },
};
const AIRCRAFT = [
  [520, 640, 250, 300, 'beaver'],
  [-900, 1500, 110, 420, 'seaeagle'],
  [1500, -700, 320, 500, 'beaver'],
  [420, -480, 60, 0, 'beaver'],
  [5200, 4100, 200, 600, 'beaver'],
];

async function mapScene(game, out, tag, sizeName) {
  for (const [placeName, place] of Object.entries(PLACES)) {
    await game.startTask('free', { seed: 7 });
    const home = await game.evaluate(() => ({ x: window.SeaplaneSim.plane.pos.x, z: window.SeaplaneSim.plane.pos.z }));
    const x = home.x + (place.east || 0);
    const z = home.z - (place.north || 0);
    await game.evaluate(placePlayer, [x, z, place.at[2], place.at[3]]);
    await game.evaluate(() => window.SeaplaneSim.debug.loadTerrain());
    await game.evaluate(spawnRound, AIRCRAFT);
    await game.advance(0.5);
    for (const radiusM of [1600, 6400]) {
      await game.evaluate(showMap, [radiusM, false]);
      await shot(game, out, `${tag}-map-${placeName}-${radiusM}-${sizeName}`);
    }
    await game.evaluate(showMap, [3200, true]);
    await shot(game, out, `${tag}-map-${placeName}-large-${sizeName}`);
    await game.evaluate(showMap, [1600, false]);
  }
}

/** Page side: where the mark of aircraft `id` is on the screen (client px), from the map's last redraw. */
function markOf(id) {
  /* global CHASE */
  const r = document.getElementById('nav-c').getBoundingClientRect();
  const i = CHASE.ids.indexOf(id);
  return i < 0 ? null : { x: r.left + CHASE.spots[4 * i], y: r.top + CHASE.spots[4 * i + 1] };
}

/** A tap (a touch on a phone, a click on a desktop) on the mark of aircraft `id` on the map. */
async function tapMark(game, id) {
  const at = await game.evaluate(markOf, id);
  if (!at) throw new Error(`no mark for ${id}`);
  if (game.options.touch) await game.page.touchscreen.tap(at.x, at.y);
  else await game.page.mouse.click(at.x, at.y);
  await game.advance(0.2);
}

async function startOverWater(game) {
  await game.startTask('free', { seed: 7 });
  const home = await game.evaluate(() => ({ x: window.SeaplaneSim.plane.pos.x, z: window.SeaplaneSim.plane.pos.z }));
  await game.evaluate(placePlayer, [home.x, home.z, 350, 20]);
  await game.evaluate(() => window.SeaplaneSim.debug.loadTerrain());
}

/** A job's yellow target for the picture: `east`, `north` of the player (m). */
function setJobTarget([east, north]) {
  const sim = window.SeaplaneSim;
  const p = sim.plane.pos;
  sim.map.setTarget({ x: p.x + east, z: p.z - north, label: 'Kvitnes' }, 'shots');
}

async function chaseScene(game, out, tag, sizeName) {
  // one ahead (in view), one moored, one far behind: the first is picked on the map
  await startOverWater(game);
  const ids = await game.evaluate(spawnRound, [[100, 720, 20, 385, 'beaver'], [420, -480, 60, 0, 'beaver'], [-900, 1500, 110, 420, 'seaeagle']]);
  await game.advance(0.5);
  await game.evaluate(showMap, [1600, false]);
  await tapMark(game, ids[0]);
  await shot(game, out, `${tag}-chase-inview-${sizeName}`);
  await game.evaluate(setJobTarget, [-500, 1700]); // ahead and to the left
  await game.advance(0.2);
  await shot(game, out, `${tag}-chase-with-job-${sizeName}`);
  await game.evaluate(showMap, [3200, true]);
  await shot(game, out, `${tag}-chase-large-map-${sizeName}`);
  await game.evaluate(showMap, [1600, false]);
  // the moored one, behind: an arrow at the screen's edge
  await tapMark(game, ids[1]);
  await shot(game, out, `${tag}-chase-edge-arrow-${sizeName}`);
  // the job's place behind and to the right too: two arrows at the same edge
  await game.evaluate(setJobTarget, [1500, -2700]);
  await game.advance(0.2);
  await shot(game, out, `${tag}-chase-two-arrows-${sizeName}`);
  await game.evaluate(setJobTarget, [-500, 1700]);
  await game.advance(0.2);
  // zoomed in: the one chased is off the map, an arrow on its rim
  await game.evaluate(showMap, [300, false]);
  await shot(game, out, `${tag}-chase-off-map-${sizeName}`);
}

const SCENES = { map: mapScene, chase: chaseScene };

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const out = path.resolve(args.out);
  for (const sizeName of args.sizes.split(',')) {
    const S = SIZES[sizeName];
    const game = await launchGame({ size: S.size, touch: S.touch, scale: S.scale, storage: { 'ff.q': '"low"' } });
    try {
      for (const scene of args.scenes.split(',')) {
        if (SCENES[scene]) await SCENES[scene](game, out, args.tag, sizeName);
      }
      if (game.errors.length) console.log('page errors:', game.errors);
    } finally {
      await game.close();
    }
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
