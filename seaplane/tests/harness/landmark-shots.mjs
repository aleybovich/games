// Pictures of the landmarks and of the settlements (the cabin sites that are a village, a lighthouse station, a
// logging camp, a research station or an anchored boat), from the air and from the water, for looking at.
//
//   node tests/harness/landmark-shots.mjs                       every place, High graphics, a phone in landscape
//   node tests/harness/landmark-shots.mjs --only village,wreck  only the places whose name starts with one of these
//   node tests/harness/landmark-shots.mjs --views air,mid,near,water,dusk   (mid: 150 m, near: 60 m on the water;
//                                                    morning, evening: the mid view at 8 h and at 18.5 h;
//                                                    lip: a waterfall's top from 55 m)
//   node tests/harness/landmark-shots.mjs --only waterfall,hotspring --views motion   (<place>-motion-1.png ...)
//   node tests/harness/landmark-shots.mjs --quality low
//
// Files are written to <out>/<place>-<view>.png (default out: tests/artifacts/landmarks).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// name, 'site' (a cabin record) or 'landmark', the chunk it is in: the nearest of its kind to home
const PLACES = [
  ['village', 'site', 2, 0],
  ['lighthouse-station', 'site', -3, -1],
  ['fishing-boat', 'site', 0, -4],
  ['research-station', 'site', -2, 5],
  ['logging-camp', 'site', 6, 6],
  ['lighthouse', 'landmark', -1, -2],
  ['glacier', 'landmark', -2, 1],
  ['waterfall', 'landmark', 2, -3],
  ['cannery', 'landmark', -2, 4],
  ['hotspring', 'landmark', -5, 2],
  ['stacks', 'landmark', -1, -4],
  ['wreck', 'landmark', -5, -3],
];
// distance from the place (m), height above it (m), hour of the day
const VIEWS = {
  air: { distanceM: 400, upM: 150, hours: 13 },
  // from mid distance and from close by on the water, without the scaling for big places
  mid: { distanceM: 150, upM: 40, hours: 13, fixed: true },
  near: { distanceM: 60, upM: 4, hours: 13, fixed: true },
  water: { distanceM: 85, upM: 5, hours: 13 },
  dusk: { distanceM: 300, upM: 70, hours: 21.8 },
  // the mid view with the sun elsewhere (what is in shade at midday may be lit, and the other way round)
  morning: { distanceM: 150, upM: 40, hours: 8, fixed: true },
  evening: { distanceM: 150, upM: 40, hours: 18.5, fixed: true },
  // a waterfall's top from close by: the water curling over the lip
  lip: { distanceM: 55, upM: 6, hours: 13, fixed: true, lip: true },
  // three pictures a few seconds apart, the simulation running between them: mist, spray and steam on the move
  motion: { distanceM: 170, upM: 45, hours: 13, frames: 3, everyS: 2.5 },
};

// a waterfall's stills: the simulation runs this long first, so its mist has built up
const STILL_RUN_S = 12;

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/landmarks', quality: 'high', only: '', views: 'air,water' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/** Page side: the camera looking at a place from over the water; the aircraft parked out of the picture. */
async function lookAtPlace([type, cx, cz, view]) {
  /* global camera, terrainHeight, ENV_MAP */
  const sim = window.SeaplaneSim;
  const place = type === 'site' ? await sim.world.cabinInChunk(cx, cz) : sim.world.landmarkInChunk(cx, cz);
  if (!place) return null;
  const atmosphere = sim.service('atmosphere');
  if (atmosphere) {
    ENV_MAP.minIntervalS = 0;
    atmosphere.setTime(view.hours);
    atmosphere.setWeather('clear', { seconds: 0 });
  }
  // the centre of what there is to see, and how high it is
  let x = place.x, z = place.z, y = place.y || 0, scale = 1;
  if (place.kind === 'waterfall') {
    // the fall runs from where the cliff stops climbing (js/core/waterfall-model.js), often well above the record's lip
    /* global waterfallCrest */
    const crest = waterfallCrest(place, (gx, gz) => terrainHeight(place.x + gx, place.z + gz));
    const low = view.upM < 20 || view.fixed;
    // in motion: low on the fall, so its foot and the cloud of spray are in the picture
    y = view.upM < 20 ? 30 : view.fixed ? Math.min(crest.y * 0.3, 90) : view.frames ? Math.min(crest.y * 0.2, 70) : crest.y * 0.45;
    x -= place.dirX * crest.run * (low ? 0.15 : 0.5); z -= place.dirZ * crest.run * (low ? 0.15 : 0.5);
    scale = view.fixed ? 1 : Math.max(1, place.dropM / 110);
    if (view.lip) { y = crest.y - 6; x = place.x - place.dirX * crest.run; z = place.z - place.dirZ * crest.run; }
  }
  if (place.kind === 'glacier') {
    // from the air the lower third of the tongue; from the water its front
    const mid = place.path[view.fixed ? 0 : view.upM < 20 ? 2 : Math.floor(place.path.length / 3)];
    x = mid.x; z = mid.z; y = Math.max(terrainHeight(x, z), view.fixed ? 12 : 0); scale = view.upM < 20 ? 1.6 : 1.5;
  }
  if (place.kind === 'stacks') y = 15;
  // a pool in a hollow: from closer and steeper, over the rim
  const steep = place.kind === 'hotspring' && view.upM >= 20 && !view.frames;
  if (steep) scale = 0.6;
  // from the ground: nearer, over the trees round it
  const overTrees = place.kind === 'hotspring' && view.upM < 20;
  if (overTrees) scale = 0.6;
  if (place.kind === 'lighthouse' && type === 'landmark') y = place.groundHigh + 10;
  if (type === 'site') y = 4;
  // from where the water is: the lowest ground on a ring round the place
  let best = 0, lowest = Infinity;
  for (let i = 0; i < 48; i++) {
    const a = i / 48 * Math.PI * 2;
    let sum = 0;
    for (const r of [0.5, 1, 1.5]) sum += Math.min(2, terrainHeight(place.x + Math.cos(a) * view.distanceM * r, place.z + Math.sin(a) * view.distanceM * r));
    if (sum < lowest) { lowest = sum; best = a; }
  }
  if (type === 'site') best = place.waterAngle + 0.35;
  if (place.kind === 'glacier') best = Math.atan2(place.path[0].z - place.path[2].z, place.path[0].x - place.path[2].x) + (view.upM < 20 || view.fixed ? 0.3 : -0.3);
  if (view.fixed && place.kind !== 'waterfall') scale = 1;
  const d = view.distanceM * scale;
  const camX = x + Math.cos(best) * d, camZ = z + Math.sin(best) * d;
  let camY = Math.max(terrainHeight(camX, camZ), 0) + (view.upM < 20 ? view.upM : view.upM * scale) + (view.upM < 20 || view.fixed ? 0 : y * 0.5);
  if (view.lip) camY = y + view.upM;
  if (steep) camY = Math.max(camY, y + d * 0.7);
  if (overTrees) camY = Math.max(camY, y + 14);
  // the aircraft: on the water near the place if there is some, behind the camera, so the chunks round it are detailed
  // (for pictures in motion it flies off, high up, so the simulation can run)
  // (so too for a waterfall's stills: its mist and spray take seconds to build up)
  const flying = view.frames || place.kind === 'waterfall';
  sim.debug.reset({ x: x + Math.cos(best) * (d + 60), z: z + Math.sin(best) * (d + 60), headingDeg: 0, y: flying ? 1600 : 900, speed: flying ? 55 : 0 });
  await sim.debug.renderFrames(view.hours > 20 ? 40 : 14);
  window.__camHold = true;
  camera.up.set(0, 1, 0);
  camera.position.set(camX, camY, camZ);
  camera.lookAt(x, y, z);
  return { kind: place.kind, x: Math.round(place.x), z: Math.round(place.z), cam: [Math.round(camX), Math.round(camY), Math.round(camZ)] };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = path.resolve(SEAPLANE_DIR, args.out);
  const wanted = args.only ? args.only.split(',') : null;
  const game = await launchGame({ size: 'phone', touch: true, storage: { 'ff.q': JSON.stringify(args.quality) } });
  try {
    await game.startTask('free', { seed: 1 });
    // nothing over the picture
    await game.evaluate(() => { document.getElementById('hud').style.visibility = 'hidden'; });
    for (const [name, type, cx, cz] of PLACES) {
      if (wanted && !wanted.some(w => name.startsWith(w))) continue;
      for (const viewName of args.views.split(',')) {
        const seen = await game.evaluate(lookAtPlace, [type, cx, cz, VIEWS[viewName]]);
        if (!seen) { console.log(`${name}: nothing in chunk ${cx},${cz}`); continue; }
        const view = VIEWS[viewName];
        for (let frame = 1; frame <= (view.frames || 1); frame++) {
          const runS = view.frames ? (frame === 1 ? 9 : view.everyS) : seen.kind === 'waterfall' ? STILL_RUN_S : 0;
          if (runS) await game.evaluate(seconds => { window.SeaplaneSim.debug.advance(seconds); }, runS);
          const file = path.join(dir, `${name}-${viewName}${view.frames ? '-' + frame : ''}.png`);
          await game.screenshot(file, { frames: 4 });
          console.log(file, JSON.stringify(seen));
        }
      }
    }
    if (game.errors.length) console.log('PAGE ERRORS:\n' + game.errors.join('\n'));
  } finally {
    await game.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
