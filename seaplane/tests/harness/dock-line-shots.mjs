// Pictures of a line from the dock (js/features/missions/shared/draw-in-model.js), for looking at (the Read tool shows
// PNGs): the aircraft lies a metre or two off a cabin dock with a fuel leak, so its engine will not start, and
//   - mechanic:   REPAIR is pressed; the mechanic throws a line, pulls the aircraft in, walks out onto the float,
//                 mends the leak, fills the tank and goes back up the deck ("Leak mended");
//   - passengers: a passenger job is taken there; the passengers on the dock pull the aircraft in and come aboard.
// Each moment is taken twice: a close camera on the dock and the game's own camera with the HUD.
//
//   node tests/harness/dock-line-shots.mjs --out dir                       phone upright (390 x 844 at 2x) and 1280 x 720
//   node tests/harness/dock-line-shots.mjs --case mechanic --size phone --off 0.7 --label before
//
// Files: <out>/<label>-<case>-<nn>-<moment>-<close|game>-<size>.png. --off: how much further out than a float against
// the dock the aircraft lies (m); --label: a prefix (run it on the code before a change with --label before).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SEED = 381;
const SIZES = { phone: { size: { width: 390, height: 844 }, scale: 2, touch: true }, desktop: { size: 'hd', scale: 1, touch: false } };
/** A cabin dock near home, as the journey records one (as tests/e2e/career-events.test.js has it). */
const DECK = { dockX: 1199.9214114554989, dockZ: -750.9359328942711, waterAngle: 1.5806200528642034 };
/** The float laid against the cabin dock: this far out from its end (m), across it (tests/harness/alongside.mjs). */
const ALONGSIDE_M = 3.6;

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/dock-line', size: 'phone,desktop', case: 'mechanic,passengers', off: '', label: 'after' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/* ---------- page side ---------- */

/** The aircraft at rest on the water off the dock, the engine stopped. */
function parkOff([deck, offM, alongsideM]) {
  const sim = window.SeaplaneSim;
  const r = alongsideM + offM;
  sim.debug.reset({ x: deck.dockX + Math.cos(deck.waterAngle) * r, z: deck.dockZ + Math.sin(deck.waterAngle) * r, headingDeg: (deck.waterAngle * 180 / Math.PI + 180) % 360 });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
  sim.debug.advance(0.5);
  sim.service('aircraft').stopEngine();
}

/** A passenger job on the board of the dock the aircraft sits at, taken. -> the job, or null. */
async function takePassengers() {
  const career = window.SeaplaneSim.service('career');
  const board = await career.board();
  const cards = board ? board.jobs.filter(job => job.kind === 'passengers' && job.seats > 1 && !job.skill) : [];
  return cards.length ? career.accept(cards[0].id) : null;
}

function status() {
  const sim = window.SeaplaneSim;
  const shown = id => !document.getElementById(id).hidden;
  const text = id => document.getElementById(id).textContent;
  const plane = sim.plane;
  return {
    objective: shown('obj') ? text('obj-s') : null,
    action: shown('b-act') ? text('b-act-l') : null,
    toast: text('toast'),
    leak: Boolean(sim.service('aircraft').trouble()),
    moor: sim.aircraft.moor ? { x: +sim.aircraft.moor.x.toFixed(2), z: +sim.aircraft.moor.z.toFixed(2) } : null,
    at: { x: +plane.pos.x.toFixed(2), z: +plane.pos.z.toFixed(2) },
    speed: +plane.groundSpeed.toFixed(2),
  };
}

/**
 * The close camera: beyond the end of the dock's head, a little out over the water, looking back along the gap
 * between the deck's edge and the float (out: m from the head's middle toward the water; side: along the head).
 */
function aim([close, deck, out, side, up]) {
  /* global camera */
  window.__camHold = close;
  if (!close) return;
  const ux = Math.cos(deck.waterAngle);
  const uz = Math.sin(deck.waterAngle);
  camera.up.set(0, 1, 0);
  camera.position.set(deck.dockX + ux * out - uz * side, up, deck.dockZ + uz * out + ux * side);
  camera.lookAt(deck.dockX + ux * 1.6, 0.9, deck.dockZ + uz * 1.6);
}

/* ---------- node side ---------- */

const CAMERAS = { phone: [3.5, 11, 3.6], desktop: [3, 9, 3] };

async function shoot(game, dir, name, sizeName) {
  const [out, side, up] = CAMERAS[sizeName];
  const files = [];
  for (const [camera, close] of [['close', true], ['game', false]]) {
    await game.evaluate(aim, [close, DECK, out, side, up]);
    const file = path.join(dir, `${name}-${camera}-${sizeName}.png`);
    await game.screenshot(file, { frames: 3 });
    files.push(file);
  }
  await game.evaluate(aim, [false]);
  const seen = await game.evaluate(status);
  console.log(name, JSON.stringify(seen));
  return files;
}

/**
 * Advances in small steps and takes a picture at each moment: { name, when(status, sinceS), after } in turn, `after`
 * seconds (default 0) once `when` first holds (or after maxS in all).
 */
async function moments(game, dir, prefix, sizeName, list, maxS = 120) {
  let sinceS = 0;
  let index = 0;
  for (const moment of list) {
    index++;
    let seen = await game.evaluate(status);
    while (!moment.when(seen, sinceS) && sinceS < maxS) {
      await game.advance(0.2);
      sinceS += 0.2;
      seen = await game.evaluate(status);
    }
    if (moment.after) {
      await game.advance(moment.after);
      sinceS += moment.after;
    }
    // the toast's timer runs on the wall clock, and a frame here takes far longer than a game frame: show again the
    // toast the game just put up (its own words), as a player would still see it then
    if (moment.toast) await game.evaluate(() => document.getElementById('toast').classList.add('on'));
    await shoot(game, dir, `${prefix}-${String(index).padStart(2, '0')}-${moment.name}`, sizeName);
  }
}

/** Waits (real time too: the dock's record comes from the world) until the dock's berth counts as reached. */
async function arrive(game, wanted) {
  for (let i = 0; i < 60; i++) {
    const seen = await game.evaluate(status);
    if (wanted(seen)) return seen;
    await game.advance(0.5);
    await game.page.waitForTimeout(150);
  }
  return game.evaluate(status);
}

const has = (seen, words) => Boolean(seen.objective && seen.objective.includes(words));

const MECHANIC_MOMENTS = [
  { name: 'coming-down', when: (seen, s) => s >= 2 },
  { name: 'line-thrown', when: seen => has(seen, 'pulling you in'), after: 0.5 },
  { name: 'pulled-in', when: seen => has(seen, 'pulling you in'), after: 1.5 },
  { name: 'alongside', when: seen => has(seen, 'coming to the float') || has(seen, 'coming aboard') },
  { name: 'onto-float', when: seen => has(seen, 'coming aboard') },
  { name: 'cowling-open', when: (seen, s) => has(seen, 'mending') && s > 0 },
  { name: 'filling', when: seen => has(seen, 'filling the tank') },
  { name: 'back-on-deck', when: seen => has(seen, 'on his way back') },
  { name: 'leak-mended', when: seen => !seen.leak && /Leak mended/.test(seen.toast), toast: true },
];

/** BEFORE the change the mechanic only waits: what the pilot sees then, a while apart. */
const STUCK_MOMENTS = [
  { name: 'waiting', when: (seen, s) => s >= 3 },
  { name: 'still-waiting', when: (seen, s) => s >= 60 },
];

const PASSENGER_MOMENTS = [
  { name: 'coming-down', when: seen => has(seen, 'coming down to throw'), after: 1 },
  { name: 'line-thrown', when: seen => has(seen, 'pulling you in'), after: 0.5 },
  { name: 'pulled-in', when: seen => has(seen, 'pulling you in'), after: 2.5 },
  { name: 'alongside', when: seen => !has(seen, 'pulling you in') && seen.speed < 0.2, after: 1 },
  { name: 'boarding', when: (seen, s) => s > 0, after: 4 },
  { name: 'aboard', when: seen => /aboard\./.test(seen.toast), toast: true },
];

async function mechanicCase(game, dir, sizeName, offM, label) {
  await game.evaluate(parkOff, [DECK, offM, ALONGSIDE_M]);
  await arrive(game, seen => seen.action === 'BOARD');
  await game.evaluate(() => window.SeaplaneSim.service('aircraft').startTrouble('leak', 0.5));
  await game.advance(1);
  await shoot(game, dir, `${label}-mechanic-00-leak`, sizeName);
  await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
  const list = label === 'before' ? STUCK_MOMENTS : MECHANIC_MOMENTS;
  await moments(game, dir, `${label}-mechanic`, sizeName, list);
}

async function passengersCase(game, dir, sizeName, offM, label) {
  await game.evaluate(parkOff, [DECK, offM, ALONGSIDE_M]);
  await arrive(game, seen => seen.action === 'BOARD');
  await game.evaluate(() => window.SeaplaneSim.service('aircraft').startTrouble('leak', 0.5));
  await game.advance(1);
  const job = await game.evaluate(takePassengers);
  if (!job) throw new Error('no passenger job on the board');
  console.log('job:', job.goods, job.seats, 'seats');
  await moments(game, dir, `${label}-passengers`, sizeName, label === 'before' ? STUCK_MOMENTS : PASSENGER_MOMENTS);
}

async function shots(sizeName, dir, cases, args) {
  const spec = SIZES[sizeName];
  const game = await launchGame({ size: spec.size, scale: spec.scale, touch: spec.touch, storage: { 'ff.q': '"high"', 'ff.set.fuel': '"real"' } });
  try {
    for (const which of cases) {
      await game.startTask('career', { seed: SEED });
      await game.advance(2);
      if (which === 'mechanic') await mechanicCase(game, dir, sizeName, Number(args.off || 0.7), args.label);
      else await passengersCase(game, dir, sizeName, Number(args.off || 1.25), args.label);
    }
    if (game.errors.length) console.log('PAGE ERRORS:\n' + game.errors.join('\n'));
  } finally {
    await game.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = path.resolve(SEAPLANE_DIR, args.out);
  for (const sizeName of args.size.split(',')) await shots(sizeName, dir, args.case.split(','), args);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
