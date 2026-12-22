#!/usr/bin/env node
// What a snapshot of the rewind history costs (docs/ARCHITECTURE.md 4.6 *Rewind*, 4.18 *A rewind takes the whole world
// back*, PLAN row 69), measured in the running game with the largest state: the work game with three Coast Air
// captains at work, their aircraft in the world with Air traffic on, and the boards of every dock found looked at
// (their weather cards kept). A snapshot is taken twice a second of flight (REWIND.recordEveryS); this times the
// capture itself, the same call the frame makes, and counts the bytes it allocates.
//
//   node tools/measure-rewind.mjs [--game <path to a seaplane directory>] [--captures 30000]
//
// --game: measure another checkout (for a figure of before a change). Prints one JSON object.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const o = { game: HERE, captures: 30000 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--game') o.game = path.resolve(argv[++i]);
    else if (argv[i] === '--captures') o.captures = Number(argv[++i]);
  }
  return o;
}

/** The docks found before the game starts (the nearest to home): work for three captains. */
const SITES = ['-3,-1', '1,-1', '2,0', '0,-4', '-2,-5', '3,2', '3,-2', '2,-4'];

function sitesSave() {
  const sites = {};
  SITES.forEach((id, i) => {
    sites[id] = { discovered: true, discoveredAt: 1000 + i };
  });
  return JSON.stringify({ v: 1, sites });
}

/** Page side: three captains at work, every board looked at, some minutes played. -> what the state is. */
async function setUp() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const traffic = sim.service('traffic');
  await career.whenLoaded();
  career.earn(90000, 'measure');
  const bought = [career.buy('beaver'), career.buy('seaeagle'), career.buy('beaver'), career.fly('a1')];
  const given = ['a2', 'a3', 'a4'].map(id => career.assign(id));
  for (let s = 0; s < 240; s += 2) {
    sim.debug.advance(2);
    await new Promise(resolve => setTimeout(resolve, 5));
    for (let j = 0; j < 100 && traffic.ferryStats().pending > 0; j++) await new Promise(resolve => setTimeout(resolve, 30));
    if (s % 60 === 0) for (const dock of career.companyDocks()) await career.board(dock.id);
  }
  const saved = JSON.parse(localStorage.getItem('ff.career'));
  return {
    bought, given,
    captains: career.company().captains.map(c => (c.leg ? c.leg.kind : 'waiting')),
    aircraftInWorld: traffic.list().length,
    outlookCards: saved.work.outlook && saved.work.outlook.cards ? Object.keys(saved.work.outlook.cards).length : 0,
    journeyBytes: JSON.stringify(saved.work).length,
    /* global rewindParts */
    rewindStates: rewindParts.length,
  };
}

/**
 * Page side: `captures` snapshots taken into one slot, as the frame takes them (the core's own functions: the
 * aircraft, the view, every registered state). -> { msEach, bytesEach } with nothing changing between them, and
 * { msChanged, bytesChanged } when the journey changed before each one (money moved: the costliest capture).
 */
function measure(captures) {
  /* global flightSlots, captureAircraft, captureView, captureParts, gc */
  const slot = flightSlots[0];
  const career = window.SeaplaneSim.service('career');
  const one = () => {
    captureAircraft(slot);
    captureView(slot);
    captureParts(slot);
  };
  const run = n => {
    for (let i = 0; i < n; i++) one();
  };
  const heap = () => performance.memory.usedJSHeapSize;
  run(5000); // the optimiser has seen it
  // rounds small enough that no collection runs inside one (a collection makes the heap smaller: a round with one
  // reads too low); the median of the rounds that grew
  const perRound = 1000;
  const grown = [];
  for (let round = 0; round < 15; round++) {
    gc();
    const before = heap();
    run(perRound);
    const bytes = (heap() - before) / perRound;
    if (bytes >= 0) grown.push(bytes);
  }
  grown.sort((a, b) => a - b);
  const bytesEach = grown.length ? grown[grown.length >> 1] : null;
  const t0 = performance.now();
  run(captures);
  const msEach = (performance.now() - t0) / captures;

  const changes = 300;
  let ms = 0;
  let bytes = 0;
  let counted = 0;
  for (let i = 0; i < changes; i++) {
    career.earn(1, 'measure');
    if (i % 50 === 0) gc();
    const before = heap();
    const t = performance.now();
    one();
    ms += performance.now() - t;
    const grown = heap() - before;
    if (grown >= 0) {
      bytes += grown;
      counted += 1;
    }
  }
  return { msEach, bytesEach, msChanged: ms / changes, bytesChanged: counted ? bytes / counted : null };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { launchGame } = await import(pathToFileURL(path.join(options.game, 'tests/harness/game.mjs')).href);
  const game = await launchGame({
    size: { width: 1280, height: 720 },
    storage: { 'ff.set.traffic': '"normal"', 'ff.set.engineStart': '"off"', 'ff.career': sitesSave() },
    launchArgs: ['--enable-precise-memory-info', '--js-flags=--expose-gc'],
  });
  try {
    await game.startTask('career', { seed: 7 });
    await game.advance(2.5);
    const state = await game.evaluate(setUp);
    const cost = await game.evaluate(measure, options.captures);
    const round = (value, digits) => (value === null ? null : Number(value.toFixed(digits)));
    console.log(JSON.stringify({
      game: options.game,
      state,
      capture: {
        msEach: round(cost.msEach, 5), bytesEach: round(cost.bytesEach, 1),
        // a snapshot is taken every 0.5 s of flight: 2 in 60 frames
        msPerFrameOnAverage: round(cost.msEach / 30, 6),
        msWhenTheJourneyChanged: round(cost.msChanged, 4), bytesWhenTheJourneyChanged: round(cost.bytesChanged, 0),
      },
      errors: game.errors,
    }, null, 2));
  } finally {
    await game.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
