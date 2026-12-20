// Pictures of the aircraft's shadow and reflection on the water (ARCHITECTURE 4.4.6), for looking at (the Read tool
// shows PNGs) and for before / after sheets: at the home dock, taxiing, low passes at 30 m and 100 m, a bank turn and
// close to a shore, in the morning, at noon with the game's midday sun and with a high summer sun, under an overcast,
// on calm and choppy water, from the chase and the wide camera.
//
//   node tests/harness/water-shadow-shots.mjs --out <dir>                      desktop 1280 x 720 and a phone held
//                                                                              upright (390 x 844 at scale 2), High
//   node tests/harness/water-shadow-shots.mjs --sizes desktop --shots dock-noon-chase,low30-noon-chase
//   node tests/harness/water-shadow-shots.mjs --quality low                     Fast graphics
//   node tests/harness/water-shadow-shots.mjs --perf 1                          also frame time and draw calls
//
// Files: <out>/<size>-<shot>.png; with --perf, <out>/<size>-perf.json.
import fs from 'node:fs';
import path from 'node:path';
import { launchGame } from './game.mjs';

const SIZES = {
  desktop: { size: { width: 1280, height: 720 }, scale: 1, touch: false },
  phone: { size: { width: 390, height: 844 }, scale: 2, touch: true },
};

// scene: where the aircraft is and what it does; light: time of day / weather; sea: calm, default or choppy water.
const SHOTS = [
  ['dock-noon-chase', 'dock', 'noon', 'chase'],
  ['dock-noon-wide', 'dock', 'noon', 'wide'],
  ['dock-morning-wide', 'dock', 'morning', 'wide'],
  ['dock-overcast-wide', 'dock', 'overcast', 'wide'],
  ['dock-calm-wide', 'dock', 'noon', 'wide', 'calm'],
  ['taxi-noon-chase', 'taxi', 'noon', 'chase'],
  ['taxi-high-chase', 'taxi', 'high', 'chase'],
  ['taxi-morning-chase', 'taxi', 'morning', 'chase'],
  ['taxi-calm-wide', 'taxi', 'noon', 'wide', 'calm'],
  ['taxi-choppy-wide', 'taxi', 'noon', 'wide', 'choppy'],
  ['taxi-sunward-wide', 'taxi-sunward', 'noon', 'wide'],
  ['low30-noon-chase', 'low30', 'noon', 'chase'],
  ['low30-high-wide', 'low30', 'high', 'wide'],
  ['low30-morning-wide', 'low30', 'morning', 'wide'],
  ['low30-overcast-chase', 'low30', 'overcast', 'chase'],
  ['low30-calm-wide', 'low30', 'noon', 'wide', 'calm'],
  ['low100-noon-chase', 'low100', 'noon', 'chase'],
  ['low100-noon-wide', 'low100', 'noon', 'wide'],
  ['low100-morning-wide', 'low100', 'morning', 'wide'],
  ['bank-noon-chase', 'bank', 'noon', 'chase'],
  ['bank-high-wide', 'bank', 'high', 'wide'],
  ['shore-noon-chase', 'shore', 'noon', 'chase'],
  ['shore-morning-wide', 'shore', 'morning', 'wide'],
];

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/water-shadow', sizes: 'desktop,phone', shots: null, quality: 'high', perf: '0' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

// ---- page side: each is passed to game.evaluate(), so it must be self-contained ----

/** The light of a shot: the game's Morning (sun 15 degrees up) and Midday (24 degrees), a high summer sun, overcast. */
function applyLight(light) {
  /* global ENV_MAP */
  const sim = window.SeaplaneSim;
  const atmosphere = sim.service('atmosphere');
  ENV_MAP.minIntervalS = 0;
  atmosphere.setWeather(light === 'overcast' ? 'overcast' : 'clear', { seconds: 0 });
  atmosphere.setTime(6); // a jump first, so the sky of the hour is written again (and a high sun of the last shot goes)
  atmosphere.setTime(light === 'morning' ? 8.5 : 12);
  window.__shotHighSun = light === 'high';
}

/** Writes the sea of a shot: calm (glassy, a little ripple), the default, or choppy (a fresh breeze). */
function applySea(sea) {
  const s = window.SeaplaneSim.env.sea;
  const values = {
    calm: { chop: 0.12, swellScale: 0.15, whitecaps: 0, windDirX: 0, windDirZ: 0 },
    default: { chop: 1, swellScale: 1, whitecaps: 0, windDirX: 0, windDirZ: 0 },
    choppy: { chop: 1.6, swellScale: 1.4, whitecaps: 0.35, windDirX: 1, windDirZ: 0.25 },
  }[sea];
  Object.assign(s, values);
}

/** Puts the aircraft where the scene says, the sun behind it (so the chase camera sees its shadow ahead); `model` is the
 *  type flown ('beaver' or 'seaeagle'; a reset puts the task's own back, so it is fitted after each). */
async function placeScene([scene, cam, model = 'beaver']) {
  /* global st, START, terrainHeight, camMode:writable, camInit:writable, forgetPreviousPose, ENV_STATE, U */
  const sim = window.SeaplaneSim;
  if (window.__shotHighSun) {
    // a summer noon: the sun 55 degrees up, where the game's midday sun stands (sim.env is read every frame)
    const d = sim.env.sky.sunDir, flat = Math.hypot(d.x, d.z) || 1, up = 55 * Math.PI / 180;
    Object.assign(d, { x: (d.x / flat) * Math.cos(up), y: Math.sin(up), z: (d.z / flat) * Math.cos(up) });
  }
  await sim.debug.renderFrames(1); // the light direction of this sky
  const L = ENV_STATE.lightDir;
  const awayDeg = ((Math.atan2(-L.x, L.z) * 180) / Math.PI + 360) % 360; // the direction the shadows fall
  const toward = (awayDeg + 180) % 360;
  const open = { x: 1200, z: -500 };
  const shadowDir = { x: -L.x / Math.hypot(L.x, L.z), z: -L.z / Math.hypot(L.x, L.z) }; // where shadows fall, flat
  const shore = () => {
    // the first land from the home berth the way the shadows fall: the waterline the shadow will reach
    for (let d = 20; d < 3000; d += 2) {
      const x = START.x + shadowDir.x * d, z = START.z + shadowDir.z * d;
      if (terrainHeight(x, z) > 0.3) return { x, z };
    }
    return { x: START.x + shadowDir.x * 300, z: START.z + shadowDir.z * 300 };
  };
  const pose = { x: open.x, z: open.z, headingDeg: (awayDeg + 25) % 360 };
  let bankDeg = 0, pitchDeg = 0, speed = 0, height = null;
  if (scene === 'dock') Object.assign(pose, { x: START.x, z: START.z, headingDeg: (START.heading * 180) / Math.PI });
  if (scene === 'taxi') speed = 5;
  if (scene === 'taxi-sunward') { speed = 5; pose.headingDeg = (toward + 20) % 360; }
  if (scene === 'low30') { height = 30; speed = 45; }
  if (scene === 'low100') { height = 100; speed = 45; }
  if (scene === 'bank') { height = 25; speed = 45; bankDeg = 32; pitchDeg = 3; }
  if (scene === 'shore') {
    // at 15 m, heading for the shore at a slant (it lies ahead and to the right), placed so that the shadow falls
    // across the waterline: part on the water, part on the beach
    const p = shore();
    height = 15; speed = 40;
    const reach = (height * Math.hypot(L.x, L.z)) / Math.max(0.1, L.y);
    Object.assign(pose, { x: p.x - shadowDir.x * reach, z: p.z - shadowDir.z * reach, headingDeg: (awayDeg + 330) % 360 });
  }
  const fit = () => sim.service('aircraft').fit({ airframe: model, look: { model } });
  if (height == null) {
    sim.debug.reset(pose);
    fit();
    if (speed) {
      sim.debug.setThrottle(0.25);
      await sim.debug.advance(6);
      sim.debug.setThrottle(0.12);
    } else {
      await sim.debug.advance(3);
    }
  } else {
    sim.debug.reset({ ...pose, y: height, speed });
    fit();
    // the attitude: heading, then pitch, then bank (right wing down), as the aircraft's own axes
    const D = Math.PI / 180, h = pose.headingDeg * D;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -h);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitchDeg * D));
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -bankDeg * D));
    st.q.copy(q);
    st.rpm = 0.8;
    forgetPreviousPose();
  }
  camMode = cam === 'wide' ? 2 : 0;
  camInit = false;
  await sim.debug.renderFrames(6);
  U.uTime.value = 100;
  U.uCloudShift.value.set(-500, -180);
  await sim.debug.renderFrames(2);
}

/** Frame time and draw calls of the next frames, as drawn (software GL: only the proportions mean anything). */
async function measureFrames(count) {
  /* global renderer */
  const sim = window.SeaplaneSim;
  await sim.debug.renderFrames(2);
  renderer.info.autoReset = false;
  renderer.info.reset();
  const t0 = performance.now();
  await sim.debug.renderFrames(count);
  const ms = (performance.now() - t0) / count;
  const calls = renderer.info.render.calls / count, triangles = renderer.info.render.triangles / count;
  renderer.info.autoReset = true;
  return { ms: Math.round(ms * 10) / 10, calls: Math.round(calls), triangles: Math.round(triangles) };
}

async function shoot(game, dir, sizeName, [name, scene, light, cam, sea = 'default']) {
  await game.evaluate(applyLight, light);
  await game.evaluate(applySea, sea);
  await game.evaluate(placeScene, [scene, cam]);
  const file = path.join(dir, `${sizeName}-${name}.png`);
  await game.page.screenshot({ path: file });
  console.log(file);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = path.resolve(args.out);
  fs.mkdirSync(dir, { recursive: true });
  const wanted = args.shots ? new Set(args.shots.split(',')) : null;
  const shots = SHOTS.filter(s => !wanted || wanted.has(s[0]));
  for (const sizeName of args.sizes.split(',')) {
    const setup = SIZES[sizeName];
    if (!setup) throw new Error(`unknown size "${sizeName}"`);
    const game = await launchGame({
      size: setup.size, scale: setup.scale, touch: setup.touch, storage: { 'ff.q': JSON.stringify(args.quality) },
    });
    try {
      await game.startTask('free', { seed: 1 });
      await game.evaluate(() => window.SeaplaneSim.ui.toast(null));
      for (const shot of shots) await shoot(game, dir, sizeName, shot);
      if (args.perf === '1') {
        const perf = {};
        for (const shot of SHOTS.filter(s => ['dock-noon-chase', 'taxi-noon-chase', 'low30-noon-chase', 'low100-noon-chase'].includes(s[0]))) {
          await shoot(game, dir, sizeName, shot);
          perf[shot[0]] = await game.evaluate(measureFrames, 8);
        }
        const file = path.join(dir, `${sizeName}-perf.json`);
        fs.writeFileSync(file, JSON.stringify(perf, null, 2));
        console.log(file, JSON.stringify(perf));
      }
      if (game.errors.length) console.log('PAGE ERRORS:\n' + game.errors.join('\n'));
    } finally {
      await game.close();
    }
  }
}

export { SHOTS, SIZES, applyLight, applySea, placeScene, measureFrames };

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    console.error(error);
    process.exit(1);
  });
}
