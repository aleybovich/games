// Test harness: runs the real game in headless Chromium and drives it through `window.Starward`
// (see docs/ARCHITECTURE.md, "Testing").
//
//   const game = await launchGame();                 // boots to the title, loop frozen
//   await game.newCareer();                          // docked at the first station
//   await game.launch();
//   await game.advance(10);                          // ten simulated seconds, no rendering
//   const s = await game.snapshot();
//   game.assertNoErrors();
//   await game.close();
//
// Headless Chromium renders with software GL (slow), so the harness stops the real-time loop
// and tests fast-forward the simulation with advance(). Rendering happens only for screenshots.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { installRoutes, GAME_URL } from './routes.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

export const SIZES = {
  desktop: { width: 1100, height: 620 },
  phone: { width: 844, height: 390 },
  hd: { width: 1280, height: 720 },
  iphone16: { width: 393, height: 852 },       // upright
  iphone16land: { width: 852, height: 393 },   // on its side
  iphone16app: { width: 393, height: 740 },    // upright inside the Claude app's viewer
};
const BOOT_TIMEOUT_MS = 180000;
const QUIET_SETTINGS = { sound: false, music: false, quality: 'low' };

/**
 * Options:
 *   size      'desktop' | 'phone' | 'hd' | 'iphone16' | 'iphone16land' | 'iphone16app' | { width, height }
 *   settings  game settings merged over the quiet, low-graphics defaults
 *   career    a saved career object to start from (written to storage before the game loads)
 *   touch     emulate a touch device
 *   scale     deviceScaleFactor (default 1)
 *   userAgent what the browser says it is (default: Chromium's own)
 *   serviceWorkers  'block' (default) or 'allow'
 */
export async function launchGame(options = {}) {
  const game = new Game(options);
  await game.open();
  if (options.boot !== false) await game.boot();
  return game;
}

export class Game {
  constructor(options = {}) {
    this.options = options;
    this.errors = [];
    this.net = { offline: false };
  }

  async open() {
    const size = this.options.size || 'desktop';
    const viewport = typeof size === 'string' ? SIZES[size] : size;
    this.browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    this.context = await this.browser.newContext({
      viewport,
      hasTouch: !!this.options.touch,
      ...(this.options.userAgent ? { userAgent: this.options.userAgent } : {}),
      deviceScaleFactor: this.options.scale || 1,
      serviceWorkers: this.options.serviceWorkers || 'block',
    });
    await installRoutes(this.context, this.net);
    const storage = { 'starward.settings.v1': JSON.stringify({ ...QUIET_SETTINGS, ...(this.options.settings || {}) }) };
    if (this.options.career) storage['starward.save.v1'] = JSON.stringify(this.options.career);
    await this.context.addInitScript(entries => {
      for (const [key, value] of Object.entries(entries)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    }, storage);
    this.page = await this.context.newPage();
    this.page.on('console', msg => { if (msg.type() === 'error') this.errors.push(msg.text()); });
    this.page.on('pageerror', err => this.errors.push(`pageerror: ${err.message}\n${err.stack || ''}`));
  }

  async boot() {
    await this.page.goto(GAME_URL);
    await this.page.waitForFunction(() => document.documentElement.dataset.ready === '1' || !document.getElementById('fatal').hidden, null, { timeout: BOOT_TIMEOUT_MS });
    await this.page.evaluate(() => window.Starward && window.Starward.stopLoop());
  }

  eval(fn, arg) { return this.page.evaluate(fn, arg); }

  /** A new career, docked at the first station. */
  async newCareer(patch = {}) {
    await this.eval(extra => { const S = Object.assign(Starward.newCareer(), extra); Starward.startCareer(S); }, patch);
  }
  async launch() { await this.page.click('#btnLaunch'); }

  /** Fast-forwards the simulation without drawing. */
  async advance(seconds, stepSeconds = 1 / 30) {
    await this.eval(([total, dt]) => { for (let t = 0; t < total; t += dt) Starward.step(dt); }, [seconds, stepSeconds]);
  }

  snapshot() {
    return this.eval(() => {
      const { game } = Starward;
      const p = game.player, S = game.S;
      return {
        mode: game.mode, paused: game.paused, cruise: game.cruise, autopilot: game.autopilot,
        hyper: game.hyper ? game.hyper.phase : null, deep: game.world.deep,
        speed: p.speed, throttle: p.throttle, view: p.view, boost: p.boost,
        position: p.obj.position.toArray(),
        stationDistance: game.world.station ? p.obj.position.distanceTo(game.world.station.pos) : null,
        npcs: game.npcs.map(n => ({ type: n.type, role: n.role, hp: n.hp, distance: n.pos.distanceTo(p.obj.position) })),
        bolts: game.bolts.length, cans: game.cans.length,
        career: JSON.parse(JSON.stringify(S)),
      };
    });
  }

  /** Draws one frame (twice, so trails and bloom settle) and saves a PNG. */
  async screenshot(file, frames = 2) {
    await this.eval(n => { for (let i = 0; i < n; i++) Starward.renderOnce(); }, frames);
    if (file) fs.mkdirSync(path.dirname(file), { recursive: true });
    return this.page.screenshot(file ? { path: file } : {});
  }

  assertNoErrors() { assert.deepEqual(this.errors, [], 'the page logged errors'); }
  async close() { if (this.browser) await this.browser.close(); }
}
