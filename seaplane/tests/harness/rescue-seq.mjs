// Frame sequences of the rescue's people for looking at their motion (the Read tool shows PNGs): the party on a
// beach wading and swimming out and climbing aboard, the skiff rowed over and its crew stepping across, the party
// stepping out at the pier and walking up it to the shed. Every sequence is a row of screenshots a fixed time
// apart on a phone in landscape (844 x 390), put together into contact sheets.
//
//   node tests/harness/rescue-seq.mjs                       all sequences, Fast graphics
//   node tests/harness/rescue-seq.mjs --only shore,pier     shore | boat | pier | pierend
//   node tests/harness/rescue-seq.mjs --quality high        High graphics (slow: about a minute a frame)
//   node tests/harness/rescue-seq.mjs --take swim           only the takes whose name contains this
//
// Sheets are written to <out>/<sequence>-<take>-<n>.png (default out: tests/artifacts/rescue-seq).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';
import { RESCUE } from '../../js/features/missions/config.js';
import { pierPoint } from '../../js/features/missions/rescue/pier-model.js';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** A sheet: tiles of the whole frame scaled down, or (close-ups) of the middle of the frame as it was drawn. */
const SHEET = { across: 4, down: 4, tile: '422x195', crop: '422x195' };

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/rescue-seq', quality: 'low', shore: '6', boat: '2', only: 'shore,boat,pier,pierend', take: '', frames: '2' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/* ---------- page side ---------- */

async function startRescue(seed) {
  const sim = window.SeaplaneSim;
  let plan = null;
  const stop = sim.on('mission:planned', planned => {
    plan = planned;
  });
  sim.debug.setTaskSeed(seed);
  await sim.startTask('rescue');
  stop();
  window.__camHold = false;
  return plan;
}

/** The aircraft at rest on the water at (x, z) on a heading (degrees); the flight goes on for `seconds`. */
function parkAt([x, z, headingDeg, seconds]) {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x, z, headingDeg });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
  sim.debug.advance(seconds);
  return { mode: sim.mode(), target: (sim.map.target() || {}).label, text: document.getElementById('obj-s').textContent };
}

function holdCamera([x, y, z, lookX, lookY, lookZ]) {
  /* global camera */
  window.__camHold = true;
  camera.up.set(0, 1, 0);
  camera.position.set(x, y, z);
  camera.lookAt(lookX, lookY, lookZ);
}

function releaseCamera() {
  window.__camHold = false;
}

/** Where everything is: the figures (in order), the aircraft, the target's label. */
function sceneNow() {
  /* global scene */
  const sim = window.SeaplaneSim;
  const people = [];
  scene.traverse(object => {
    if (object.name !== 'rescue-person') return;
    let shown = true;
    for (let o = object; o && shown; o = o.parent) shown = o.visible;
    const p = object.getWorldPosition(new THREE.Vector3());
    people.push({ x: p.x, y: p.y, z: p.z, shown });
  });
  const plane = sim.plane;
  return {
    people,
    plane: { x: plane.pos.x, y: plane.pos.y, z: plane.pos.z, heading: plane.heading },
    target: (sim.map.target() || {}).label,
    mode: sim.mode(),
    text: document.getElementById('obj-s').textContent,
  };
}

/* ---------- cameras: (state) -> [x, y, z, lookX, lookY, lookZ] or null for the game's own chase view ---------- */

const chase = () => null;

/** Beside one of the people: `backM` from them along a world bearing (degrees), `upM` above their feet. */
function beside(index, bearingDeg, backM, upM) {
  return state => {
    const person = state.people[index];
    const rad = bearingDeg * Math.PI / 180;
    return [person.x + Math.sin(rad) * backM, Math.max(0.5, person.y + upM), person.z - Math.cos(rad) * backM, person.x, person.y + 1.0, person.z];
  };
}

/** Off the aircraft: `rightM` to its right and `aheadM` ahead of it, `upM` over the water, looking at a spot of it. */
function offPlane(rightM, aheadM, upM, lookRightM = 0, lookAheadM = 0, lookUpM = -0.8) {
  return state => {
    const plane = state.plane;
    const rad = plane.heading * Math.PI / 180;
    const fwd = { x: Math.sin(rad), z: -Math.cos(rad) };
    const right = { x: Math.cos(rad), z: Math.sin(rad) };
    const at = (r, a) => [plane.x + right.x * r + fwd.x * a, plane.z + right.z * r + fwd.z * a];
    const [x, z] = at(rightM, aheadM);
    const [lookX, lookZ] = at(lookRightM, lookAheadM);
    return [x, upM, z, lookX, plane.y + lookUpM, lookZ];
  };
}

/** Fixed in the world. */
function fixed(x, y, z, lookX, lookY, lookZ) {
  return () => [x, y, z, lookX, lookY, lookZ];
}

/* ---------- sequences ---------- */

function montage(files, sheetBase, crop) {
  const perSheet = SHEET.across * SHEET.down;
  const sheets = [];
  for (let i = 0; i * perSheet < files.length; i++) {
    const sheet = `${sheetBase}-${i + 1}.png`;
    const group = files.slice(i * perSheet, (i + 1) * perSheet);
    const labelled = group.flatMap(file => ['-label', path.basename(file, '.png').replace(/^.*-t/, 't = ') + ' s', file]);
    const cut = crop ? ['-gravity', 'center', '-crop', `${SHEET.crop}+0+0`, '+repage'] : [];
    execFileSync('montage', [...labelled, ...cut, '-tile', `${SHEET.across}x`, '-geometry', `${SHEET.tile}+2+2`, '-background', '#101418', '-fill', 'white', '-pointsize', '13', sheet]);
    sheets.push(sheet);
  }
  return sheets;
}

/**
 * One take: `count` frames `stepS` apart with a camera. The simulation goes on between the frames, so takes follow
 * one another in time. skip: seconds to let pass before the first frame.
 */
async function take(game, ctx, name, { camera, stepS, count, skip = 0 }) {
  const crop = camera !== chase;
  if (skip) await game.advance(skip);
  ctx.clock += skip;
  if (ctx.args.take && !name.includes(ctx.args.take)) {
    await game.advance(stepS * count);
    ctx.clock += stepS * count;
    return;
  }
  const dir = path.join(ctx.out, 'frames');
  const files = [];
  for (let i = 0; i < count; i++) {
    const state = await game.evaluate(sceneNow);
    const view = camera(state);
    if (view) await game.evaluate(holdCamera, view);
    else await game.evaluate(releaseCamera);
    const file = path.join(dir, `${ctx.sequence}-${name}-t${ctx.clock.toFixed(2).padStart(6, '0')}.png`);
    files.push(await game.screenshot(file, { frames: Number(ctx.args.frames) }));
    await game.advance(stepS);
    ctx.clock += stepS;
  }
  for (const sheet of montage(files, path.join(ctx.out, `${ctx.sequence}-${name}`), crop)) console.log(path.relative(SEAPLANE_DIR, sheet));
}

function bearingDeg(from, to) {
  return (Math.atan2(to.x - from.x, -(to.z - from.z)) * 180 / Math.PI + 360) % 360;
}

/** The party on a beach: the aircraft stops at the marker, they wade in, swim out, climb onto the float and in. */
async function shoreSequence(game, ctx) {
  const plan = await game.evaluate(startRescue, Number(ctx.args.shore));
  const pickup = plan.target.pickup;
  await game.advance(0.5);
  const people = plan.target;
  const toPlane = bearingDeg(people, pickup);
  // the aircraft across their way, its side to the beach
  console.log('shore: stopped', JSON.stringify(await game.evaluate(parkAt, [pickup.x, pickup.z, (toPlane + 90) % 360, 1])));
  const stood = (await game.evaluate(sceneNow)).people[1];
  console.log('  people to aircraft: ' + Math.hypot(stood.x - pickup.x, stood.z - pickup.z).toFixed(1) + ' m');
  await take(game, ctx, 'a-wade', { camera: beside(0, toPlane + 75, 6.5, 1.5), stepS: 0.25, count: 32 });
  await take(game, ctx, 'b-swim', { camera: beside(0, toPlane + 70, 6, 1.3), stepS: 0.5, count: 16 });
  await take(game, ctx, 'c-chase', { camera: chase, stepS: 1, count: 8 });
  await take(game, ctx, 'd-float', { camera: offPlane(6.5, 1, 1.6, 1.2, -1.2), stepS: 0.5, count: 48 });
  console.log('shore: after', JSON.stringify((({ target, text }) => ({ target, text }))(await game.evaluate(sceneNow))));
  return plan;
}

/** The skiff: the aircraft stops near it, the crew sits down and rows over, lies alongside, steps across. */
async function boatSequence(game, ctx) {
  const plan = await game.evaluate(startRescue, Number(ctx.args.boat));
  await game.advance(0.5);
  const skiff = plan.target;
  const stopAt = { x: skiff.x + 16, z: skiff.z + 9 };
  console.log('boat: stopped', JSON.stringify(await game.evaluate(parkAt, [stopAt.x, stopAt.z, 20, 1])));
  const toPlane = bearingDeg(skiff, stopAt);
  await take(game, ctx, 'a-sit-row', { camera: beside(0, toPlane + 80, 6, 1.6), stepS: 0.25, count: 32 });
  await take(game, ctx, 'b-chase', { camera: chase, stepS: 1, count: 16 });
  await take(game, ctx, 'c-alongside', { camera: offPlane(-8, 2, 1.7, -1.6, -1.2), stepS: 0.5, count: 64 });
  console.log('boat: after', JSON.stringify((({ target, text }) => ({ target, text }))(await game.evaluate(sceneNow))));
}

/** Gets the people aboard without looking, then puts the aircraft at the pier at a place of the dock's own axes. */
async function berthAt(game, ctx, localX, localZ, headingOffDeg) {
  const plan = await game.evaluate(startRescue, Number(ctx.args.shore));
  const pickup = plan.target.pickup;
  await game.advance(0.5);
  await game.evaluate(parkAt, [pickup.x, pickup.z, 0, 1]);
  for (let t = 0; t < 200 && (await game.evaluate(sceneNow)).target !== 'Pier'; t += 4) await game.advance(4);
  const pier = plan.pier;
  const at = pierPoint(pier, localX, localZ, { x: 0, z: 0 });
  const shoreward = (Math.atan2(Math.sin(pier.facing), -Math.cos(pier.facing)) * 180 / Math.PI + 360) % 360;
  console.log(ctx.sequence + ': berthed', JSON.stringify(await game.evaluate(parkAt, [at.x, at.z, (shoreward + headingOffDeg + 360) % 360, 2.1])));
  return pier;
}

function pierCamera(pier, localX, localZ, upM, lookX, lookZ, lookUpM) {
  const from = pierPoint(pier, localX, localZ, { x: 0, z: 0 });
  const to = pierPoint(pier, lookX, lookZ, { x: 0, z: 0 });
  return fixed(from.x, upM, from.z, to.x, lookUpM, to.z);
}

/** Alongside the pier: they climb down out of the door, step up onto the deck, walk to the shed, wave. */
async function pierSequence(game, ctx) {
  const pier = await berthAt(game, ctx, RESCUE.PIER_BERTH_X_M, RESCUE.PIER_BERTH_Z_M, 0);
  await take(game, ctx, 'a-out', { camera: pierCamera(pier, 7.5, -9.5, 3.1, -1.6, -4.5, 1.5), stepS: 0.25, count: 48 });
  await take(game, ctx, 'b-walk', { camera: pierCamera(pier, 7, 3, 2.9, 0, 6.5, 1.9), stepS: 0.5, count: 32 });
  console.log('pier: after', JSON.stringify((({ mode, text }) => ({ mode, text }))(await game.evaluate(sceneNow))));
}

/** Off the end of the pier, across it: they get out where the aircraft lies and walk the whole pier. */
async function pierEndSequence(game, ctx) {
  const pier = await berthAt(game, ctx, 0.4, -15.3, 90);
  await take(game, ctx, 'a-out', { camera: pierCamera(pier, 7, -19, 3.2, 0, -13.5, 1.4), stepS: 0.5, count: 16 });
  await take(game, ctx, 'b-chase', { camera: chase, stepS: 1, count: 8 });
  await take(game, ctx, 'c-walk', { camera: pierCamera(pier, 6.5, 2, 2.9, 0, 6.5, 1.9), stepS: 0.5, count: 32 });
  console.log('pierend: after', JSON.stringify((({ mode, text }) => ({ mode, text }))(await game.evaluate(sceneNow))));
}

const SEQUENCES = { shore: shoreSequence, boat: boatSequence, pier: pierSequence, pierend: pierEndSequence };

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const out = path.resolve(SEAPLANE_DIR, args.out);
  fs.mkdirSync(path.join(out, 'frames'), { recursive: true });
  const game = await launchGame({ size: 'phone', touch: true, storage: { 'ff.q': JSON.stringify(args.quality) } });
  try {
    for (const name of args.only.split(',')) {
      await SEQUENCES[name](game, { args, out, sequence: name, clock: 0 });
    }
    game.assertNoErrors();
  } finally {
    await game.close();
  }
}

await main();
