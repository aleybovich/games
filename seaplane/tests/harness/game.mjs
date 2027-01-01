// Test harness: runs the real game in headless Chromium and drives it through
// `window.SeaplaneSim` (see docs/ARCHITECTURE.md, "Testing").
//
//   const game = await launchGame();          // boots to the menu, sim frozen
//   await game.startTask('free', { seed: 1 });
//   await game.advance(20);                   // 20 simulated seconds, no rendering
//   const s = await game.snapshot();
//   game.assertNoErrors();
//   await game.close();
//
// Headless Chromium renders with software GL (about one frame per second), so the
// harness freezes the real-time loop from the start and tests fast-forward the
// simulation with `advance()`. Rendering is switched on only for screenshots.
import { installFireTask } from './fire-task.mjs';
import { installSceneTools } from './scene-tools.mjs';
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
};

const BOOT_TIMEOUT_MS = 180000;
// Fast graphics and no sound; touch-stick steering so a touch context does not wait for tilt sensors.
// No air traffic (docs/ARCHITECTURE.md 4.26): a test that wants it sets ff.set.traffic or spawns an aircraft itself.
const DEFAULT_STORAGE = { 'ff.q': '"low"', 'ff.snd': 'false', 'ff.set.engineStart': '"running"', 'ff.set.traffic': '"off"' };
const TOUCH_STORAGE = { 'ff.ctl': '"stick"' };

/**
 * Launches a browser, opens the game and (by default) waits until the menu is up.
 * Options:
 *   size       'desktop' | 'phone' | 'hd' | { width, height }   (default 'desktop'; hd is 1280x720)
 *   storage    extra localStorage entries, raw strings, set before the game loads
 *              (only when the key is not there yet, so reloads keep what the game saved)
 *   touch      emulate a touch device (default false)
 *   scale      device pixels per CSS pixel (deviceScaleFactor, default 1); 3 is a modern phone
 *   userAgent  the browser the page thinks it runs in (Babylon.js turns features off by it, tests/e2e/mac-chrome.test.js)
 *   boot       wait for the menu and freeze the sim (default true)
 *   serviceWorkers  'block' (default) or 'allow'
 *   launchArgs  extra command-line switches for the browser (a fake camera for the import, ARCHITECTURE 4.27)
 *   permissions extra permissions granted to the page, e.g. ['camera']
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
    this.browser = null;
    this.context = null;
    this.page = null;
  }

  async open() {
    const viewport = resolveSize(this.options.size || 'desktop');
    this.browser = await chromium.launch({ args: this.options.launchArgs || [] });
    this.context = await this.browser.newContext({
      viewport,
      hasTouch: !!this.options.touch,
      deviceScaleFactor: this.options.scale || 1,
      serviceWorkers: this.options.serviceWorkers || 'block',
      permissions: this.options.permissions || [],
      ...(this.options.userAgent ? { userAgent: this.options.userAgent } : {}),
    });
    await installRoutes(this.context, this.net);
    const storage = { ...DEFAULT_STORAGE, ...(this.options.touch ? TOUCH_STORAGE : {}), ...(this.options.storage || {}) };
    await this.context.addInitScript(entries => {
      for (const [key, value] of Object.entries(entries)) {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
      }
    }, storage);
    await this.context.addInitScript(freezeFromTheStart);
    await this.context.addInitScript(installFireTask);
    await this.context.addInitScript(installSceneTools);
    this.page = await this.context.newPage();
    this.watchErrors(this.page);
  }

  watchErrors(page) {
    page.on('console', msg => {
      if (msg.type() === 'error') this.errors.push(msg.text());
    });
    page.on('pageerror', err => this.errors.push(`pageerror: ${err.message}`));
  }

  /** Loads the game and waits for the menu. Freezes the real-time loop unless `realtime` is set. */
  async boot({ realtime = false } = {}) {
    await this.page.goto(GAME_URL, { waitUntil: 'load', timeout: BOOT_TIMEOUT_MS });
    await this.waitForMenu();
    await this.freeze(!realtime);
  }

  async reload({ realtime = false } = {}) {
    await this.page.reload({ waitUntil: 'load', timeout: BOOT_TIMEOUT_MS });
    await this.waitForMenu();
    await this.freeze(!realtime);
  }

  async waitForMenu() {
    await this.page.waitForFunction(
      () => document.getElementById('loading').hidden
        && window.SeaplaneSim && (!window.SeaplaneSim.features || window.SeaplaneSim.features.ready),
      null,
      { timeout: BOOT_TIMEOUT_MS },
    );
  }

  /** Stops (or restarts) the real-time loop: no physics from real frames and no rendering. */
  freeze(on = true) {
    return this.page.evaluate(frozen => {
      const debug = window.SeaplaneSim.debug;
      debug.setRealtime(!frozen);
      debug.setRendering(!frozen);
    }, on);
  }

  /** Starts a mission as the Start button would, optionally with a fixed random seed. Returns a snapshot. */
  startTask(id, { seed = null } = {}) {
    return this.page.evaluate(async ([taskId, taskSeed]) => {
      const sim = window.SeaplaneSim;
      if (taskId === 'fire') window.__registerFireTask(); // the test fire (tests/harness/fire-task.mjs)
      sim.debug.setTaskSeed(taskSeed);
      await sim.startTask(taskId);
      return sim.debug.snapshot();
    }, [id, seed]);
  }

  /** Fast-forwards the simulation; returns `{ frames, mode }`. */
  advance(seconds) {
    return this.page.evaluate(s => window.SeaplaneSim.debug.advance(s), seconds);
  }

  snapshot() {
    return this.page.evaluate(() => window.SeaplaneSim.debug.snapshot());
  }

  /** Runs a function in the page. `sim` is available there as `window.SeaplaneSim`. */
  evaluate(fn, arg) {
    return this.page.evaluate(fn, arg);
  }

  async setSize(size) {
    // starting a task on a touch device goes fullscreen, and a fullscreen window cannot be resized
    await this.page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : null));
    await this.page.setViewportSize(resolveSize(size));
  }

  /**
   * Renders the current state and saves a PNG. Rendering is switched on for a few
   * frames (so terrain can stream in and the HUD refreshes) and off again.
   */
  async screenshot(file, { frames = 3, timeout } = {}) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await this.page.evaluate(n => window.SeaplaneSim.debug.renderFrames(n), frames);
    // `timeout` (ms): more than the browser's 30 s for a page that keeps drawing (a camera picture) on a busy machine
    await this.page.screenshot(timeout ? { path: file, timeout } : { path: file });
    return file;
  }

  /** Fails when the page logged console errors or threw since the last clearErrors(). */
  assertNoErrors() {
    assert.deepEqual(this.errors, [], 'the page logged errors');
  }

  /** Forgets the errors seen so far (after a test that provokes one on purpose); returns them. */
  clearErrors() {
    return this.errors.splice(0);
  }

  async close() {
    if (this.browser) await this.browser.close();
    this.browser = null;
  }
}

/**
 * Page-side init script: the real-time loop is frozen (no simulation from real frames, nothing drawn) from the moment
 * `SeaplaneSim.debug` exists, before the first frame. Software GL draws about a frame a second, and the frames the
 * menu drew while the feature modules were still loading made a boot take 30 to 50 s instead of about 5. A test that wants the
 * real-time loop asks for it (`boot({ realtime: true })`, `freeze(false)`).
 */
function freezeFromTheStart() {
  let sim;
  Object.defineProperty(window, 'SeaplaneSim', {
    configurable: true,
    enumerable: true,
    get: () => sim,
    set(value) {
      sim = value;
      Object.defineProperty(window, 'SeaplaneSim', { value, writable: true, configurable: true, enumerable: true });
      if (!value || typeof value !== 'object') return;
      let debug;
      Object.defineProperty(value, 'debug', {
        configurable: true,
        enumerable: true,
        get: () => debug,
        set(api) {
          debug = api;
          Object.defineProperty(value, 'debug', { value: api, writable: true, configurable: true, enumerable: true });
          if (api && api.setRealtime && api.setRendering) {
            api.setRealtime(false);
            api.setRendering(false);
          }
        },
      });
    },
  });
}

function resolveSize(size) {
  if (typeof size === 'string') {
    assert.ok(SIZES[size], `unknown size "${size}"`);
    return SIZES[size];
  }
  return size;
}
