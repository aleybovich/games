// Pictures of the work game's people (survivors, the mechanic: js/features/missions/rescue/) on the bench
// (tests/harness/lab/figure-lab.js): looks, faces and every pose and move in a row, for looking at (the Read tool
// shows PNGs).
//
//   node tests/harness/figure-lab.mjs                 every sheet, 1280 x 520
//   node tests/harness/figure-lab.mjs looks walk      some sheets
//
// Files: tests/artifacts/figure-lab/lab-<sheet>.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';
import { ORIGIN } from './routes.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(SEAPLANE_DIR, 'tests', 'artifacts', 'figure-lab');
const ALL = ['looks', 'backs', 'faces', 'wave', 'walk', 'walkfront', 'narrow', 'work', 'sit', 'climbin', 'climbdown', 'step', 'sitdown'];

const sheets = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
fs.mkdirSync(OUT, { recursive: true });
const game = await launchGame({ size: { width: 1280, height: 520 } });
try {
  await game.startTask('free', { seed: 1 });
  for (const sheet of sheets) {
    await game.evaluate(async ([module, name]) => {
      document.querySelectorAll('body > *:not(canvas)').forEach(element => { element.style.visibility = 'hidden'; });
      const lab = await import(module);
      lab.showSheet(name);
    }, [`${ORIGIN}/seaplane/tests/harness/lab/figure-lab.js`, sheet]);
    const file = path.join(OUT, `lab-${sheet}.png`);
    await game.screenshot(file, { frames: 3 });
    console.log(path.relative(SEAPLANE_DIR, file));
  }
  game.assertNoErrors();
} finally {
  await game.close();
}
