// Look book: renders the game under a set of environment presets and camera views and
// saves one PNG per combination, for looking at (the Read tool shows PNGs) and for
// before/after comparisons of the default picture.
//
//   node tests/harness/lookbook.mjs                         every preset, every view, Fast graphics
//   node tests/harness/lookbook.mjs --quality high --presets default,dusk --views water,air-sun
//   node tests/harness/lookbook.mjs --out tests/artifacts/before
//
// Files are written to <out>/<quality>-<preset>-<view>.png (default out: tests/artifacts/look).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';
import { LOOK_PRESETS, LOOK_VIEWS } from './look-presets.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLOUD_CLOCK_S = 100; // every picture is taken at the same cloud and tree-sway time

function parseArgs(argv) {
  const args = { quality: 'low', out: 'tests/artifacts/look', presets: null, views: null };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

function pick(table, names, what) {
  if (!names) return Object.keys(table);
  const list = names.split(',');
  for (const name of list) {
    if (!table[name]) throw new Error(`unknown ${what} "${name}" (known: ${Object.keys(table).join(', ')})`);
  }
  return list;
}

/** Page side: puts the aircraft (and so the chase camera) where the view says and lets terrain load. */
async function placeView(view) {
  /* global camInit:writable */
  const sim = window.SeaplaneSim;
  sim.debug.reset(view);
  camInit = false; // the chase camera jumps to the new place instead of easing toward it
  await sim.debug.renderFrames(8);
}

/** Page side: resets sim.env to its defaults, then applies a preset (a plain nested object). */
function applyPreset(preset) {
  const sim = window.SeaplaneSim;
  const assign = (target, source) => {
    for (const key of Object.keys(source)) {
      const value = source[key];
      if (value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object') assign(target[key], value);
      else target[key] = value;
    }
  };
  const fresh = window.SeaplaneApi.createEnv();
  fresh.fog.density = window.__lookDefaultFogDensity;
  delete fresh.wind;
  delete fresh.shelterRule;
  assign(sim.env, fresh);
  assign(sim.env, preset);
}

/** Page side: draws the final frames at a fixed cloud time. */
async function settleFrame(clock) {
  /* global U */
  const sim = window.SeaplaneSim;
  await sim.debug.renderFrames(3);
  U.uTime.value = clock;
  await sim.debug.renderFrames(1);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const presets = pick(LOOK_PRESETS, args.presets, 'preset');
  const views = pick(LOOK_VIEWS, args.views, 'view');
  const outDir = path.resolve(SEAPLANE_DIR, args.out);
  const game = await launchGame({ storage: { 'ff.q': JSON.stringify(args.quality) } });
  try {
    await game.startTask('free', { seed: 1 });
    await game.evaluate(() => {
      /* global ENV_MAP */
      window.__lookDefaultFogDensity = window.SeaplaneSim.env.fog.density;
      ENV_MAP.minIntervalS = 0; // every preset gets its own environment map at once
    });
    for (const viewName of views) {
      await game.evaluate(placeView, LOOK_VIEWS[viewName]);
      for (const presetName of presets) {
        await game.evaluate(applyPreset, LOOK_PRESETS[presetName]);
        await game.evaluate(settleFrame, CLOUD_CLOCK_S);
        const file = path.join(outDir, `${args.quality}-${presetName}-${viewName}.png`);
        await game.page.screenshot({ path: file });
        console.log(file);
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
