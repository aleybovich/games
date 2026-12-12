// Pictures of the work game's people (survivors, the mechanic: js/features/missions/rescue/) on the bench
// (tests/harness/lab/figure-lab.html): looks, faces and every pose and move in a row, for looking at (the Read tool
// shows PNGs).
//
//   node tests/harness/figure-lab.mjs                 every sheet, 1280 x 520
//   node tests/harness/figure-lab.mjs looks walk      some sheets
//
// Files: tests/artifacts/figure-lab/lab-<sheet>.png
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { installRoutes, ORIGIN } from './routes.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(SEAPLANE_DIR, 'tests', 'artifacts', 'figure-lab');
const ALL = ['looks', 'backs', 'faces', 'wave', 'walk', 'walkfront', 'narrow', 'work', 'sit', 'climbin', 'climbdown', 'step', 'sitdown'];

const sheets = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 520 } });
await installRoutes(context);
const page = await context.newPage();
const errors = [];
page.on('console', message => message.type() === 'error' && errors.push(message.text()));
page.on('pageerror', error => errors.push(String(error)));
for (const sheet of sheets) {
  await page.goto(`${ORIGIN}/seaplane/tests/harness/lab/figure-lab.html?sheet=${sheet}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.labReady, null, { timeout: 60000 }).catch(() => {});
  const file = path.join(OUT, `lab-${sheet}.png`);
  await page.screenshot({ path: file });
  console.log(path.relative(SEAPLANE_DIR, file));
}
await browser.close();
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
