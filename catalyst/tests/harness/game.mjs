// Test harness: runs the real game in headless Chromium and drives it through window.Catalyst.
//
//   const game = await launchGame();        // page loaded, real-time loop frozen
//   await game.eval(c => c.game.start(0));
//   await game.advance(2);                  // 2 game seconds, then one rendered frame
//   await game.screenshot('name');          // tests/artifacts/name.png
//   game.assertNoErrors(); await game.close();
//
// Headless Chromium renders with software GL (slow), so the harness freezes the real-time loop and
// tests move time with advance().
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { installRoutes, GAME_URL } from './routes.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
export const ARTIFACTS = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'artifacts');
export const SIZES = { desktop: { width: 1280, height: 720 }, phone: { width: 844, height: 390 }, portrait: { width: 390, height: 844 } };

export async function launchGame({ size = 'desktop', query = '', scale = 1, freeze = true } = {}) {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const viewport = typeof size === 'string' ? SIZES[size] : size;
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale });
  await installRoutes(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(GAME_URL + (query ? '?' + query : ''));
  await page.waitForFunction(() => window.Catalyst && window.Catalyst.ready, null, { timeout: 120000 });
  if (freeze) await page.evaluate(() => window.Catalyst.debug.freeze(true));
  return new Game(browser, page, errors);
}

class Game {
  constructor(browser, page, errors) { this.browser = browser; this.page = page; this.errors = errors; }
  eval(fn, arg) { return this.page.evaluate(`(${fn})(window.Catalyst, ${JSON.stringify(arg ?? null)})`); }
  advance(seconds, dt) { return this.page.evaluate(([s, d]) => window.Catalyst.debug.advance(s, d), [seconds, dt]); }
  state() { return this.eval(c => JSON.parse(JSON.stringify(c.game.state, (k, v) => (v === Infinity ? 'inf' : k === 'level' ? v.id : v)))); }
  async screenshot(name) {
    fs.mkdirSync(ARTIFACTS, { recursive: true });
    const file = path.join(ARTIFACTS, name + '.png');
    await this.page.screenshot({ path: file });
    return file;
  }
  assertNoErrors() { assert.deepEqual(this.errors, [], 'page errors'); }
  close() { return this.browser.close(); }
}
