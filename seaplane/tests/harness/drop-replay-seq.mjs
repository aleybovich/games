// Frame sequences of the water bomber's drop replay (js/core/drop-replay-view.js), for looking at it as a whole: a
// full hit, a partial hit and a miss, each from the pilot's view at the moment the water lands, through the replay,
// to the flight going on again. Frames every 0.25 s of the replay on a phone in landscape (844 x 390), put together
// into contact sheets (the Read tool shows PNGs).
//
//   node tests/harness/drop-replay-seq.mjs                     every take, High graphics
//   node tests/harness/drop-replay-seq.mjs --only miss         hit | partial | miss (comma-separated)
//   node tests/harness/drop-replay-seq.mjs --quality low       Fast graphics (quicker)
//   node tests/harness/drop-replay-seq.mjs --every 0.5         another step between frames (s)
//
// Sheets are written to <out>/<take>-<n>.png and the frames to <out>/<take>/ (default out: tests/artifacts/drop-replay).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHEET = { across: 4, down: 4, tile: '422x195' };
// [seed, metres before the fire the DROP is pressed (null: where it lands on the fire), metres to the right of it,
//  height above the fire (m), speed (m/s)]
export const DROP_TAKES = {
  hit: [7, null, 0, 80, 50],
  partial: [7, null, 34, 80, 50],
  miss: [7, 220, 0, 80, 50],
};

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/drop-replay', quality: 'high', only: 'hit,partial,miss', every: '0.25' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/* ---------- page side ---------- */

/**
 * The test fire (tests/harness/fire-task.mjs) with a full tank, the aircraft level over the fire along the approach with the lowest ground, DROP
 * pressed `shortM` before it (null: where the model puts the water on it), flown until the water lands. The replay
 * has then begun (unless the setting is Off). Returns what happened.
 */
export async function flyDropToLanding([seed, shortM, sideM, aglM, speed]) {
  const sim = window.SeaplaneSim;
  sim.debug.setTaskSeed(seed);
  window.__registerFireTask(); // the test fire (tests/harness/fire-task.mjs)
  await sim.startTask('fire');
  const task = sim.tasks.find(t => t.id === 'fire');
  const fire = task.fire;
  let best = null;
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2;
    const ux = Math.sin(a);
    const uz = -Math.cos(a);
    let top = -1e9;
    for (let d = -600; d <= 300; d += 20) top = Math.max(top, sim.world.heightAt(fire.x + ux * d, fire.z + uz * d));
    if (!best || top < best.top) best = { top, ux, uz, headingDeg: a * 180 / Math.PI };
  }
  const { ux, uz, headingDeg } = best;
  const y = fire.y + aglM;
  if (shortM == null) {
    const cfg = WATER_DROP_CFG;
    const release = dropRelease({ x: 0, y, z: 0 }, { x: ux * speed, y: 0, z: uz * speed }, 0, 0, cfg);
    shortM = dropImpact(release, () => fire.y, cfg).throwM;
  }
  const runUp = 100;
  sim.debug.reset({
    x: fire.x - ux * (shortM + runUp) - uz * sideM,
    z: fire.z - uz * (shortM + runUp) + ux * sideM,
    y,
    speed,
    headingDeg,
  });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.6, flaps: 0 });
  task.tank = 1;
  task.phase = 'fly';
  const before = p => (fire.x - p.x) * ux + (fire.z - p.z) * uz;
  for (let i = 0; i < 600 && before(sim.plane.pos) > shortM; i++) sim.debug.advance(1 / 60);
  const flashes = [];
  const stop = sim.on('ui:flash', e => flashes.push(e.kind));
  sim.ui.pressAction();
  for (let i = 0; i < 12 * 60 && !flashes.length; i++) sim.debug.advance(1 / 60);
  stop();
  sim.debug.setControls(null);
  const last = task.lastDrop;
  return {
    flashes,
    replaying: sim.cinematic.active(),
    verdict: last && { coverage: last.verdict.coverage, out: last.verdict.out, text: last.verdict.text, miss: last.verdict.miss },
  };
}

/** Plays the replay on for `seconds` of real time in frames of 1/60 s (as the screen would). Returns its clock. */
export function playReplayFor(seconds) {
  const sim = window.SeaplaneSim;
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames && sim.cinematic.active(); i++) sim.debug.frame(1 / 60);
  return { active: sim.cinematic.active(), clock: sim.cinematic.clock() };
}

/* ---------- Node side ---------- */

function montage(files, sheetBase) {
  const per = SHEET.across * SHEET.down;
  const sheets = [];
  for (let i = 0; i < files.length; i += per) {
    const part = files.slice(i, i + per);
    const sheet = `${sheetBase}-${sheets.length + 1}.png`;
    const labelled = part.flatMap(f => ['-label', path.basename(f, '.png'), f]);
    execFileSync('montage', [...labelled, '-tile', `${SHEET.across}x`, '-geometry', `${SHEET.tile}+2+2`, '-background', '#101418', '-fill', 'white', '-pointsize', '13', sheet]);
    sheets.push(sheet);
  }
  return sheets;
}

async function takeSequence(game, name, take, out, everyS) {
  const dir = path.join(out, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const landed = await game.evaluate(flyDropToLanding, take);
  console.log(name, JSON.stringify(landed));
  const files = [];
  let t = 0;
  const shot = async label => files.push(await game.screenshot(path.join(dir, `${String(files.length).padStart(2, '0')}-${label}.png`), { frames: 2 }));
  await shot('t0.00');
  for (let k = 1; k < 60; k++) {
    const state = await game.evaluate(playReplayFor, everyS);
    t += everyS;
    await shot(state.active ? `t${t.toFixed(2)}` : 'resumed');
    if (!state.active) break;
  }
  return montage(files, path.join(out, name));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const out = path.resolve(SEAPLANE_DIR, args.out);
  fs.mkdirSync(out, { recursive: true });
  const game = await launchGame({ size: 'phone', storage: { 'ff.q': JSON.stringify(args.quality) } });
  try {
    for (const name of args.only.split(',')) {
      const sheets = await takeSequence(game, name, DROP_TAKES[name], out, Number(args.every));
      for (const sheet of sheets) console.log(path.relative(SEAPLANE_DIR, sheet));
    }
    game.assertNoErrors();
  } finally {
    await game.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
