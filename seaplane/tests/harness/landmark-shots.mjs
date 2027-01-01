// Pictures of the landmarks and of the settlements (the cabin sites that are a village, a lighthouse station, a
// logging camp, a research station or an anchored boat), from the air and from the water, for looking at.
//
//   node tests/harness/landmark-shots.mjs                       every place, High graphics, a phone in landscape
//   node tests/harness/landmark-shots.mjs --only village,wreck  only the places whose name starts with one of these
//   node tests/harness/landmark-shots.mjs --views air,water,dusk
//   node tests/harness/landmark-shots.mjs --only waterfall,hotspring --views motion   (<place>-motion-1.png ...)
//   node tests/harness/landmark-shots.mjs --quality low
//   node tests/harness/landmark-shots.mjs --only glacier --glacier -9,-5 --views close,above,far,cloud,night
//   node tests/harness/landmark-shots.mjs --only glacier --glacier all --views air --preview 1
//
// Files are written to <out>/<place>-<view>.png (default out: tests/artifacts/landmarks).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// name, 'site' (a cabin record) or 'landmark', the chunk it is in: the nearest of its kind to home
const PLACES = [
  ['village', 'site', 2, 0],
  ['lighthouse-station', 'site', -7, 3],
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
  water: { distanceM: 85, upM: 5, hours: 13 },
  head: { distanceM: 178, upM: 151, hours: 13, head: true },
  shore: { distanceM: 45, upM: 9, hours: 13, shore: true },
  close: { distanceM: 39, upM: 6, hours: 13, front: true },
  far: { distanceM: 3000, upM: 670, hours: 13, survey: true },
  above: { distanceM: 5, upM: 790, hours: 13, survey: true },
  night: { distanceM: 250, upM: 60, hours: 0 },
  cloud: { distanceM: 135, upM: 30, hours: 13, weather: 'overcast' },
  dusk: { distanceM: 300, upM: 70, hours: 21.8 },
  // three pictures a few seconds apart, the simulation running between them: mist, spray and steam on the move
  motion: { distanceM: 170, upM: 45, hours: 13, frames: 3, everyS: 2.5 },
};

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/landmarks', quality: 'high', only: '', glacier: '-2,1', preview: '', views: 'air,water' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/** Page side: the camera looking at a place from over the water; the aircraft parked out of the picture. */
async function lookAtPlace([type, cx, cz, view]) {
  /* global placeCamera, terrainHeight, ENV_MAP */
  const sim = window.SeaplaneSim;
  const place = type === 'site' ? await sim.world.cabinInChunk(cx, cz) : sim.world.landmarkInChunk(cx, cz);
  if (!place) return null;
  const atmosphere = sim.service('atmosphere');
  if (atmosphere) {
    ENV_MAP.minIntervalS = 0;
    atmosphere.setTime(view.hours);
    atmosphere.setWeather(view.weather || 'clear', { seconds: 0 });
  }
  // the centre of what there is to see, and how high it is
  let x = place.x, z = place.z, y = place.y || 0, scale = 1;
  if (place.kind === 'waterfall') { y = place.dropM * 0.45; x -= place.dirX * place.runM * 0.5; z -= place.dirZ * place.runM * 0.5; scale = Math.max(1, place.dropM / 110); }
  if (place.kind === 'glacier') {
    // from the air the lower third of the tongue; from the water its front
    const mid = place.path[view.upM < 20 ? 2 : Math.floor(place.path.length / 3)];
    x = mid.x; z = mid.z; y = terrainHeight(x, z); scale = view.upM < 20 ? 1.6 : 1.5;
  }
  if (place.kind === 'glacier' && (view.front || view.survey)) {
    const at = view.front ? place.path[0] : place;
    x = at.x; z = at.z; y = view.front ? 13 : place.y; scale = 1;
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
  if (place.kind === 'glacier') best = Math.atan2(place.path[0].z - place.path[2].z, place.path[0].x - place.path[2].x) + (view.upM < 20 ? 0.3 : -0.3);
  if (place.kind === 'glacier' && view.head) {
    const top = place.path.at(-1), lower = place.path.at(-4);
    x = top.x; z = top.z; y = terrainHeight(x, z) + 8; scale = 1;
    best = Math.atan2(lower.z - z, lower.x - x) - 0.19;
  }
  if (place.kind === 'glacier' && view.shore) {
    const [tip, beach] = place.path;
    const angle = Math.atan2(tip.z - beach.z, tip.x - beach.x);
    x = tip.x - 68 * Math.sin(angle); z = tip.z + 68 * Math.cos(angle);
    y = Math.max(0, terrainHeight(x, z)) + 7; scale = 1;
    best = angle - 0.36;
  }
  const d = view.distanceM * scale;
  const camX = x + Math.cos(best) * d, camZ = z + Math.sin(best) * d;
  let camY = Math.max(terrainHeight(camX, camZ), 0) + (view.upM < 20 ? view.upM : view.upM * scale) + (view.upM < 20 ? 0 : y * 0.5);
  if (view.head) camY = Math.max(camY, y + view.upM);
  if (steep) camY = Math.max(camY, y + d * 0.7);
  if (overTrees) camY = Math.max(camY, y + 14);
  // the aircraft: on the water near the place if there is some, behind the camera, so the chunks round it are detailed
  // (for pictures in motion it flies off, high up, so the simulation can run)
  sim.debug.reset({ x: x + Math.cos(best) * (d + 60), z: z + Math.sin(best) * (d + 60), headingDeg: 0, y: view.frames ? 1600 : 900, speed: view.frames ? 55 : 0 });
  await sim.debug.renderFrames(view.preview ? 3 : view.hours > 20 ? 40 : 14);
  window.__camHold = true;
  placeCamera(camX, camY, camZ, x, y, z);
  return { kind: place.kind, x: Math.round(place.x), z: Math.round(place.z), cam: [Math.round(camX), Math.round(camY), Math.round(camZ)] };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = path.resolve(SEAPLANE_DIR, args.out);
  const glacier = PLACES.find(p => p[0] === 'glacier');
  if (args.glacier === 'all') {
    for (const [cx, cz] of [[12, -12], [-9, -5], [-20, -2], [2, 16], [-8, 18]]) {
      PLACES.push(['glacier-' + cx + ',' + cz, 'landmark', cx, cz]);
    }
  } else {
    [glacier[2], glacier[3]] = args.glacier.split(',').map(Number);
  }
  if (args.glacier !== 'all' && args.glacier !== '-2,1') glacier[0] += '-' + args.glacier;
  args.preview = args.preview === '1';
  const wanted = args.only ? args.only.split(',') : null;
  const game = await launchGame({ size: 'phone', touch: true, storage: { 'ff.q': JSON.stringify(args.quality) } });
  try {
    await game.startTask('free', { seed: 1 });
    // nothing over the picture
    await game.evaluate(() => { document.getElementById('hud').style.visibility = 'hidden'; });
    for (const [name, type, cx, cz] of PLACES) {
      if (wanted && !wanted.some(w => name.startsWith(w))) continue;
      for (const viewName of args.views.split(',')) {
        const seen = await game.evaluate(lookAtPlace, [type, cx, cz, { ...VIEWS[viewName], preview: args.preview }]);
        if (!seen) { console.log(`${name}: nothing in chunk ${cx},${cz}`); continue; }
        const view = VIEWS[viewName];
        for (let frame = 1; frame <= (view.frames || 1); frame++) {
          if (view.frames) await game.evaluate(seconds => { window.SeaplaneSim.debug.advance(seconds); }, frame === 1 ? 9 : view.everyS);
          const file = path.join(dir, `${name}-${viewName}${view.frames ? '-' + frame : ''}.png`);
          await game.screenshot(file, { frames: args.preview ? 2 : 4 });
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
