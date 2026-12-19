// Pictures of the Complete note (js/features/career/transfer-note-*.js), for looking at (the Read tool shows PNGs):
// the note at the bottom of the screen while freight is loaded and unloaded and passengers board and get out, and the
// moment after Complete is pressed. The last case is back to back: passengers get out at a cabin dock while the next
// job (taken from that dock's board) waits; Complete, and its own note follows.
//
//   node tests/harness/complete-shots.mjs --out dir                 phone upright (390 x 844 at 2x) and 1280 x 720
//   node tests/harness/complete-shots.mjs --size phone --case loading,unloading
//
// Files: <out>/<case>-<n>-<moment>-<size>.png and <out>/contact-<size>.png (ImageMagick's montage).
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { layAlongside } from './alongside.mjs';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SEED = 381;
const SIZES = { phone: { size: { width: 390, height: 844 }, scale: 2, touch: true }, desktop: { size: 'hd', scale: 1, touch: false } };
/** A cabin dock near home, as the journey records one (as tests/e2e/career-events.test.js has it). */
const DOCK = { id: '1,-1', name: 'Fossli Landing', x: 1199.862470047123, z: -744.9362224087245 };
const CASES = ['loading', 'unloading', 'boarding', 'backToBack'];

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/complete', size: 'phone,desktop', case: CASES.join(','), quality: 'high' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/* ---------- page side ---------- */

/** A card of the board of the dock the aircraft sits at, taken: the heaviest freight, or the fullest passenger flight. */
async function take(kind) {
  const career = window.SeaplaneSim.service('career');
  const board = await career.board();
  const cards = board ? board.jobs.filter(job => job.kind === kind && !job.skill && (kind === 'supply' ? job.kg > 0 : job.seats > 1)) : [];
  cards.sort((a, b) => (b.kg - a.kg) || (b.seats - a.seats));
  return cards.length ? career.accept(cards[0].id) : null;
}

function status() {
  const sim = window.SeaplaneSim;
  const shown = id => !document.getElementById(id).hidden;
  const text = id => document.getElementById(id).textContent;
  const part = name => {
    const node = document.querySelector('#slot-bottom .wk-xfer-' + name);
    return node && !node.hidden ? node.textContent : '';
  };
  const career = sim.service('career');
  return {
    note: part('w') ? [part('w'), part('n')].filter(Boolean).join(' · ') : null,
    objective: shown('obj') ? text('obj-s') : null,
    action: shown('b-act') ? text('b-act-l') : null,
    toast: text('toast'),
    job: career.job() && career.job().label,
    aboard: career.job() ? career.job().aboard !== false : null,
    money: career.money(),
    slip: career.lastSlip() && career.lastSlip().jobId,
    engineHeld: Boolean(sim.aircraft.engine.idleHold),
    moored: Boolean(sim.aircraft.moor),
  };
}

/** Presses the note's Complete button as a pilot would. */
function pressComplete() {
  const button = document.querySelector('#slot-bottom .wk-xfer-b');
  if (button) button.click();
  return Boolean(button);
}

/* ---------- node side ---------- */

async function shoot(game, dir, files, name, sizeName, toast = false) {
  // the toast's timer runs on the wall clock, and a frame here takes far longer than a game frame: show again the
  // toast the game just put up (its own words), as a player would still see it then
  await game.evaluate(on => document.getElementById('toast').classList.toggle('on', on), toast);
  const file = path.join(dir, `${name}-${sizeName}.png`);
  await game.screenshot(file, { frames: 3 });
  files.push(file);
  console.log(name, JSON.stringify(await game.evaluate(status)));
}

/** Advances until `wanted(status)` (real time too: a dock's record comes from the world), at most maxS. */
async function until(game, wanted, maxS = 90, stepS = 0.5) {
  let seen = await game.evaluate(status);
  for (let s = 0; s < maxS && !wanted(seen); s += stepS) {
    await game.advance(stepS);
    await game.page.waitForTimeout(60);
    seen = await game.evaluate(status);
  }
  return seen;
}

/** The saved journey with `change(work)` made to it, loaded again and carried on. */
async function restage(game, change) {
  const saved = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    if (sim.activeTaskId() === 'career') sim.ui.openMenu();
    sim.store.lock();
    return localStorage.getItem('ff.career');
  });
  const career = JSON.parse(saved);
  change(career.work);
  await game.evaluate(text => localStorage.setItem('ff.career', text), JSON.stringify(career));
  await game.reload();
  await game.evaluate(() => window.SeaplaneSim.service('career').whenLoaded());
  await game.startTask('career', { seed: SEED });
}

const toDock = work => {
  work.job = Object.assign(work.job, { dest: { id: DOCK.id, name: DOCK.name, x: DOCK.x, z: DOCK.z }, aboard: true });
  work.where = null;
};

/** At the home dock: a job of `kind` taken, the note up and `moved` of them where they go. */
async function takeAtHome(game, kind, moved) {
  await game.startTask('career', { seed: SEED });
  await game.advance(3);
  await game.page.waitForTimeout(500);
  const job = await game.evaluate(take, kind);
  if (!job) throw new Error('no ' + kind + ' job on the home board');
  return until(game, seen => seen.note && seen.note.includes(' ' + moved + ' of '));
}

async function completeAndShoot(game, dir, files, prefix, sizeName, toast) {
  await game.evaluate(pressComplete);
  await game.advance(0.1);
  await shoot(game, dir, files, prefix, sizeName, toast);
}

const SHOTS = {
  async loading(game, dir, files, sizeName) {
    await takeAtHome(game, 'supply', 1);
    await shoot(game, dir, files, 'loading-1-note', sizeName);
    await completeAndShoot(game, dir, files, 'loading-2-completed', sizeName);
  },
  async unloading(game, dir, files, sizeName) {
    await takeAtHome(game, 'supply', 1);
    await restage(game, work => {
      toDock(work);
      Object.assign(work.job, { kg: 320, goods: 'Groceries' });
    });
    await game.evaluate(layAlongside, [DOCK.id]);
    await until(game, seen => seen.action === 'UNLOAD', 30);
    await game.advance(1);
    await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
    await until(game, seen => seen.note && seen.note.includes(' 2 of '));
    await shoot(game, dir, files, 'unloading-1-note', sizeName);
    await completeAndShoot(game, dir, files, 'unloading-2-completed', sizeName);
  },
  async boarding(game, dir, files, sizeName) {
    await takeAtHome(game, 'passengers', 1);
    await shoot(game, dir, files, 'boarding-1-note', sizeName);
    await completeAndShoot(game, dir, files, 'boarding-2-completed', sizeName, true);
  },
  async backToBack(game, dir, files, sizeName) {
    await takeAtHome(game, 'passengers', 0);
    await restage(game, toDock);
    await game.evaluate(layAlongside, [DOCK.id]);
    await until(game, seen => seen.action === 'UNLOAD', 30);
    await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
    await until(game, seen => seen.note && seen.note.includes(' 1 of '));
    // the next job, from this dock's board, while the people of the last one still get out
    const next = (await game.evaluate(take, 'passengers')) || (await game.evaluate(take, 'supply'));
    if (!next) throw new Error('no job on the board of ' + DOCK.name);
    await game.advance(0.3);
    await shoot(game, dir, files, 'back-to-back-1-getting-out', sizeName);
    await game.evaluate(pressComplete);
    await until(game, seen => seen.note && !seen.note.includes('getting out'), 20, 0.1);
    await game.advance(4);
    await shoot(game, dir, files, 'back-to-back-2-next-note', sizeName);
    await completeAndShoot(game, dir, files, 'back-to-back-3-completed', sizeName, true);
  },
};

function contactSheet(dir, sizeName, files) {
  const sheet = path.join(dir, `contact-${sizeName}.png`);
  const tile = sizeName === 'phone' ? '9x1' : '3x3';
  const geometry = sizeName === 'phone' ? '390x844+6+6' : '640x360+6+6';
  try {
    execFileSync('montage', [...files, '-tile', tile, '-geometry', geometry, '-background', '#10181c', '-fill', '#dfe9ec', '-label', '%t', sheet]);
    console.log(sheet);
  } catch (error) {
    console.log('no contact sheet (ImageMagick montage):', error.message);
  }
}

async function shots(sizeName, dir, cases, quality) {
  const spec = SIZES[sizeName];
  const files = [];
  for (const which of cases) {
    // a game of its own for each case: every one starts from a new journey at the home dock
    const game = await launchGame({ size: spec.size, scale: spec.scale, touch: spec.touch, storage: { 'ff.q': JSON.stringify(quality) } });
    try {
      await SHOTS[which](game, dir, files, sizeName);
      if (game.errors.length) console.log('PAGE ERRORS:\n' + game.errors.join('\n'));
    } finally {
      await game.close();
    }
  }
  contactSheet(dir, sizeName, files);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = path.resolve(SEAPLANE_DIR, args.out);
  for (const sizeName of args.size.split(',')) await shots(sizeName, dir, args.case.split(','), args.quality);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
