// Look book: renders the game under a set of environment presets and camera views and
// saves one PNG per combination, for looking at (the Read tool shows PNGs) and for
// before/after comparisons of the default picture.
//
//   node tests/harness/lookbook.mjs                         every preset, every view, Fast graphics
//   node tests/harness/lookbook.mjs --quality high --presets default,dusk --views water,air-sun
//   node tests/harness/lookbook.mjs --out tests/artifacts/before
//   node tests/harness/lookbook.mjs --size phone             a touch phone in landscape (844 x 390)
//   node tests/harness/lookbook.mjs --size hd                1280 x 720
//   node tests/harness/lookbook.mjs --presets wind-calm,wind-light,wind-moderate,wind-fresh,wind-strong --views water,air-1500
//
// Files are written to <out>/<quality>-<preset>-<view>.png (default out: tests/artifacts/look);
// pictures at another size than desktop are named <quality>-<size>-<preset>-<view>.png.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';
import { LOOK_PRESETS, LOOK_VIEWS, prepareLook, placeView, applyPreset, settleFrame } from './look-presets.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLOUD_CLOCK_S = 100; // every picture is taken at the same cloud and tree-sway time

function parseArgs(argv) {
  const args = { quality: 'low', out: 'tests/artifacts/look', presets: null, views: null, size: 'desktop' };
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const presets = pick(LOOK_PRESETS, args.presets, 'preset');
  const views = pick(LOOK_VIEWS, args.views, 'view');
  const outDir = path.resolve(SEAPLANE_DIR, args.out);
  const phone = args.size === 'phone';
  const game = await launchGame({ size: args.size, touch: phone, storage: { 'ff.q': JSON.stringify(args.quality) } });
  try {
    await game.startTask('free', { seed: 1 });
    await game.evaluate(prepareLook);
    for (const viewName of views) {
      await game.evaluate(placeView, LOOK_VIEWS[viewName]);
      for (const presetName of presets) {
        await game.evaluate(applyPreset, LOOK_PRESETS[presetName]);
        await game.evaluate(settleFrame, CLOUD_CLOCK_S);
        const sizeTag = args.size === 'desktop' ? '' : `${args.size}-`;
        const file = path.join(outDir, `${args.quality}-${sizeTag}${presetName}-${viewName}.png`);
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
