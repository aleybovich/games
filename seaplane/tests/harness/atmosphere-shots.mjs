// Pictures of every time of day and every weather, for looking at (the Read tool shows PNGs).
//
//   node tests/harness/atmosphere-shots.mjs                      desktop 1280 x 720, High graphics
//   node tests/harness/atmosphere-shots.mjs --size phone         a touch phone in landscape (844 x 390), Fast graphics
//   node tests/harness/atmosphere-shots.mjs --looks dusk,night-fog --views water
//
// A look is a time of the Time of day setting, optionally with a weather: "dusk", "midday-fog".
// Files are written to <out>/<size>-<look>-<view>.png (default out: tests/artifacts/atmosphere).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';
import { placeView } from './look-presets.mjs';
import { TIME_HOURS } from '../../js/features/atmosphere/config.js';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SIZES = {
  desktop: { size: { width: 1280, height: 720 }, quality: 'high', touch: false },
  phone: { size: 'phone', quality: 'low', touch: true },
};
const VIEWS = {
  water: { x: 0, z: 0, headingDeg: 300 }, // afloat at home
  air: { x: 0, z: 0, headingDeg: 250, y: 140, speed: 45 }, // low over the fjord, toward the evening sun
  high: { x: 0, z: 0, headingDeg: 40, y: 700, speed: 45 }, // above a fog bank
};
const DEFAULT_LOOKS = [
  'morning', 'midday', 'golden', 'dusk', 'night',
  'midday-haze', 'midday-overcast', 'midday-fog', 'dusk-overcast', 'dusk-fog', 'night-overcast', 'night-fog',
];

function parseArgs(argv) {
  const args = { size: 'desktop', out: 'tests/artifacts/atmosphere', looks: DEFAULT_LOOKS.join(','), views: 'water,air' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/** Page-side: puts the clock and the weather where the look says, at once. */
function applyLook([hours, weather]) {
  /* global ENV_MAP */
  const atmosphere = window.SeaplaneSim.service('atmosphere');
  ENV_MAP.minIntervalS = 0; // reflections follow at once
  atmosphere.setTime(hours);
  atmosphere.setWeather(weather, { seconds: 0 });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const setup = SIZES[args.size];
  if (!setup) throw new Error(`unknown size "${args.size}"`);
  const game = await launchGame({ size: setup.size, touch: setup.touch, storage: { 'ff.q': JSON.stringify(setup.quality) } });
  try {
    await game.startTask('free', { seed: 1 });
    for (const viewName of args.views.split(',')) {
      if (!VIEWS[viewName]) throw new Error(`unknown view "${viewName}"`);
      await game.evaluate(placeView, VIEWS[viewName]);
      for (const lookName of args.looks.split(',')) {
        const [time, weather = 'clear'] = lookName.split('-');
        if (!(time in TIME_HOURS)) throw new Error(`unknown time "${time}"`);
        await game.evaluate(applyLook, [TIME_HOURS[time], weather]);
        const file = path.join(path.resolve(SEAPLANE_DIR, args.out), `${args.size}-${lookName}-${viewName}.png`);
        await game.screenshot(file, { frames: 4 });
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
