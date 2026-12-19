// Pictures of a freight job's load going aboard at the home dock and coming out at a cabin dock (the dock hands of
// js/features/missions/cargo/), for looking at (the Read tool shows PNGs): a close camera and the chase camera, at
// moments through the work.
//
//   node tests/harness/cargo-shots.mjs                          desktop (1280 x 720) and phone (844 x 390), High
//   node tests/harness/cargo-shots.mjs --size phone --out dir   one size, another folder
//   node tests/harness/cargo-shots.mjs --load 2,10,20 --unload 5,30,60   the moments (s after the work may begin)
//
// Files are written to <out>/<load|unload>-<nn>-<close|chase>-<size>.png (default out: tests/artifacts/cargo).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SEED = 381;
const SIZES = { desktop: 'hd', phone: 'phone' };
/** A cabin dock near home, as the journey records one (as tests/e2e/career-events.test.js has it). */
const DOCK = { id: '1,-1', name: 'Fossli Landing', x: 1199.862470047123, z: -744.9362224087245, headingDeg: 180.56285804286392,
  deck: { shape: 'cabin', dockX: 1199.9214114554989, dockZ: -750.9359328942711, waterAngle: 1.5806200528642034, deckY: 1.1, dockLengthM: 15.1 } };
/** The float laid against the cabin dock: this far out from its end (m), across it. */
const ALONGSIDE_M = 3.6;

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/cargo', size: 'desktop,phone', load: '2,8,14,20,28,40', unload: '4,16,30,46,62,85' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/* ---------- page side ---------- */

/** The heaviest freight card on the board of the dock the aircraft sits at, taken. -> the job, or null. */
async function takeFreight() {
  const career = window.SeaplaneSim.service('career');
  const board = await career.board();
  const cards = board ? board.jobs.filter(job => job.kind === 'supply' && job.kg > 0 && !job.skill) : [];
  cards.sort((a, b) => b.kg - a.kg);
  return cards.length ? career.accept(cards[0].id) : null;
}

/** The aircraft at rest on the water, the engine stopped. */
function parkAt([x, z, headingDeg]) {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x, z, headingDeg });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
  sim.debug.advance(0.5);
  sim.service('aircraft').stopEngine();
}

/**
 * The close camera: on the dock beyond the pallet, looking past it at the aircraft's door, `awayM` back, `sideM`
 * aside and `upM` up; or the chase camera.
 */
function aim([close, awayM, upM, sideM]) {
  /* global camera, scene */
  window.__camHold = close;
  if (!close) return true;
  let pallet = null;
  scene.traverse(object => {
    if (object.name === 'cargo-pallet' && object.parent && object.parent.visible) pallet = object;
  });
  if (!pallet) return false;
  const at = new THREE.Vector3();
  pallet.getWorldPosition(at);
  const plane = window.SeaplaneSim.plane.pos;
  const dx = at.x - plane.x;
  const dz = at.z - plane.z;
  const length = Math.hypot(dx, dz) || 1;
  const ux = dx / length;
  const uz = dz / length;
  const mid = { x: (at.x + plane.x) / 2, y: at.y + 0.7, z: (at.z + plane.z) / 2 };
  camera.up.set(0, 1, 0);
  camera.position.set(at.x + ux * awayM - uz * sideM, at.y + upM, at.z + uz * awayM + ux * sideM);
  camera.lookAt(mid.x, mid.y, mid.z);
  return true;
}

function status() {
  const sim = window.SeaplaneSim;
  const text = id => document.getElementById(id).textContent;
  return { objective: document.getElementById('obj').hidden ? null : text('obj-s'), action: document.getElementById('b-act').hidden ? null : text('b-act-l'), job: sim.service('career').job() };
}

/* ---------- node side ---------- */

async function shoot(game, dir, name, sizeName) {
  await game.evaluate(() => window.SeaplaneSim.ui.toast(null));
  for (const [camera, close, awayM, upM, sideM] of [['close', true, 4.5, 2.6, 2.5], ['chase', false, 0, 0, 0]]) {
    const aimed = await game.evaluate(aim, [close, awayM, upM, sideM]);
    if (!aimed) continue;
    const file = path.join(dir, `${name}-${camera}-${sizeName}.png`);
    await game.screenshot(file, { frames: 3 });
    console.log(file);
  }
  await game.evaluate(aim, [false]);
  console.log('   ', JSON.stringify((await game.evaluate(status)).objective));
}

/** Advances to each moment in `at` (s from now) and takes the pictures. */
async function sequence(game, dir, prefix, at, sizeName) {
  let nowS = 0;
  for (let i = 0; i < at.length; i++) {
    await game.advance(at[i] - nowS);
    await game.page.waitForTimeout(100);
    nowS = at[i];
    await shoot(game, dir, `${prefix}-${String(i + 1).padStart(2, '0')}`, sizeName);
  }
}

async function restageAt(game, job) {
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    if (sim.activeTaskId() === 'career') sim.ui.openMenu();
    sim.store.lock();
  });
  const saved = JSON.parse(await game.evaluate(() => localStorage.getItem('ff.career')));
  // a bigger load of two kinds than the home board may have had: more pieces to carry out
  saved.work.job = Object.assign(job, { kg: 380, goods: 'Groceries', dest: { id: DOCK.id, name: DOCK.name, x: DOCK.x, z: DOCK.z } });
  saved.work.where = null;
  await game.evaluate(text => localStorage.setItem('ff.career', text), JSON.stringify(saved));
  await game.reload();
  await game.evaluate(() => window.SeaplaneSim.service('career').whenLoaded());
  await game.startTask('career', { seed: SEED });
}

async function shots(sizeName, dir, at) {
  const game = await launchGame({ size: SIZES[sizeName], touch: sizeName === 'phone', storage: { 'ff.q': '"high"' } });
  try {
    await game.startTask('career', { seed: SEED });
    await game.advance(3);
    await game.page.waitForTimeout(500);
    const job = await game.evaluate(takeFreight);
    if (!job) throw new Error('no freight job on the home board');
    console.log('load:', job.goods, job.kg, 'kg');
    await sequence(game, dir, 'load', at.load, sizeName);

    await restageAt(game, job);
    const angle = DOCK.deck.waterAngle;
    await game.evaluate(parkAt, [DOCK.deck.dockX + Math.cos(angle) * ALONGSIDE_M, DOCK.deck.dockZ + Math.sin(angle) * ALONGSIDE_M, DOCK.headingDeg + 90]);
    for (let i = 0; i < 40 && (await game.evaluate(status)).action !== 'UNLOAD'; i++) {
      await game.advance(0.5);
      await game.page.waitForTimeout(150); // the dock's record comes from the world in real time
    }
    console.log('at the dock:', JSON.stringify(await game.evaluate(status)).slice(0, 120));
    await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
    await sequence(game, dir, 'unload', at.unload, sizeName);
    if (game.errors.length) console.log('PAGE ERRORS:\n' + game.errors.join('\n'));
  } finally {
    await game.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = path.resolve(SEAPLANE_DIR, args.out);
  const at = { load: args.load.split(',').map(Number), unload: args.unload.split(',').map(Number) };
  for (const sizeName of args.size.split(',')) await shots(sizeName, dir, at);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
