// The real game in a real browser, for pictures and walks through the screens: headless Chromium (Playwright),
// which draws with software WebGL 2. The page is served straight from the checkout, and three.js from the local
// copy of the package (three-cache.mjs); fonts and anything else come from the network when there is one.
// Needs the npm package `playwright` where Node can find it (it is not a dependency of the game). Software WebGL
// takes up to a second a frame, so a script may stop the real-time loop and draw frames one at a time through the
// `globalThis.ShahedHunter` handle. What this cannot show: real frame rates, sound, and how a thumb feels.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureThree, THREE_VERSION } from './three-cache.mjs';

const require = createRequire(import.meta.url);
const HARNESS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const GAME_DIR = path.resolve(HARNESS_DIR, '..', '..');
const ORIGIN = 'https://game.test';
const GAME_URL = `${ORIGIN}/heli/`;
const THREE_URL = `/npm/three@${THREE_VERSION}/`;
const BOOT_TIMEOUT_MS = 180000;
/** A picture waits for the software GPU to finish every frame asked of it, which can take a minute. */
export const SHOT_TIMEOUT_MS = 180000;
const SETTINGS_KEY = 'shahedhunter.settings.v1';
const PHONE = { width: 402, height: 750, dpr: 2 }, DESKTOP = { width: 1280, height: 720, dpr: 1 };
const SOFTWARE_GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'];
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg',
};
// not the game's doing: taking a screenshot reads the canvas back, and the software driver says so every time; and
// these pages get no service worker (serviceWorkers: 'block' below), which the browser says when the game asks for one
const DRIVER_NOISE = /GPU stall due to ReadPixels|Service Worker registration blocked by Playwright/;

function fulfillFile(route, file, headers = {}) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, contentType: 'text/plain', body: `not found: ${file}` });
  return route.fulfill({ status: 200, contentType: CONTENT_TYPES[path.extname(file)] || 'application/octet-stream', headers, body: fs.readFileSync(file) });
}

/** Answers the page's requests: the game from `gameDir`, this version of three.js from the local package. */
async function installRoutes(context, gameDir) {
  const threeDir = ensureThree();
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN) {
      const rel = decodeURIComponent(url.pathname).replace(/^\/heli\//, '').replace(/(^|\/)$/, '$1index.html');
      const file = path.join(gameDir, rel);
      return file.startsWith(gameDir + path.sep) ? fulfillFile(route, file) : route.fulfill({ status: 403, body: 'forbidden' });
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith(THREE_URL)) {
      // a module from another origin is only run when it comes with this header, as the CDN sends it
      return fulfillFile(route, path.join(threeDir, url.pathname.slice(THREE_URL.length)), { 'access-control-allow-origin': '*' });
    }
    return route.continue();
  });
}

/**
 * Runs in the page before any of its scripts: Math.random gives the same numbers on every run, so the dust and the
 * sparks of two runs can be compared, and `reseedRandom()` starts them again (a script does at a mission's start).
 * It has to be this one function from the beginning: modules keep the Math.random they found when they loaded.
 */
function seedRandom() {
  const SEED = 12345;
  let state = SEED;
  Math.random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  globalThis.reseedRandom = () => { state = SEED; };
}

/**
 * Runs in the page before any of its scripts: stops the real-time loop the moment the game has started it, before
 * its first frame. Frames then come only from `ShahedHunter.frameOnce(dt)`, so a run does not depend on how long
 * the page took to load.
 */
function freezeLoop() {
  let handle;
  Object.defineProperty(globalThis, 'ShahedHunter', {
    configurable: true,
    get: () => handle,
    set: value => { handle = value; value.stopLoop(); },
  });
}

/**
 * Command-line options shared by the scripts: --desktop (a 1280 x 720 page with a mouse, one device pixel a pixel;
 * without it a 402 x 750 phone with touch, two device pixels a pixel), --w, --h, --dpr, --quality auto|high|low,
 * --game <folder> (another checkout of the game, to compare two versions).
 */
export function parseOptions(args) {
  const value = name => { const i = args.indexOf('--' + name); return i < 0 ? undefined : args[i + 1]; };
  const number = (name, fallback) => (value(name) === undefined ? fallback : Number(value(name)));
  const desktop = args.includes('--desktop');
  const size = desktop ? DESKTOP : PHONE;
  return {
    desktop, width: number('w', size.width), height: number('h', size.height), dpr: number('dpr', size.dpr),
    quality: value('quality'), gameDir: value('game') ? path.resolve(value('game')) : GAME_DIR,
  };
}

/**
 * Opens the game and waits until the title is up. A phone is a touch device, a desktop is not; `quality` is the
 * Graphics setting ('high' or 'low' instead of 'auto', which here, with no graphics chip, starts at a light level); `frozen` stops the real-time
 * loop before its first frame (the caller then draws with ShahedHunter.frameOnce).
 * Returns { page, problems, close }: `problems` collects every console error or warning and every page error.
 */
export async function openGame(options = {}) {
  const { desktop = false, quality, gameDir = GAME_DIR, frozen = false } = options;
  const size = desktop ? DESKTOP : PHONE;
  const { width = size.width, height = size.height, dpr = size.dpr } = options;
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ args: SOFTWARE_GL });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: !desktop, isMobile: !desktop, serviceWorkers: 'block' });
  await installRoutes(context, gameDir);
  await context.addInitScript(seedRandom);
  if (frozen) await context.addInitScript(freezeLoop);
  if (quality) {
    await context.addInitScript(([key, wanted]) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({ v: 2, quality: wanted }));
    }, [SETTINGS_KEY, quality]);
  }
  const page = await context.newPage();
  const problems = [];
  const note = text => { problems.push(text); console.log(text); };
  page.on('console', message => {
    const kind = message.type();
    if ((kind === 'error' || kind === 'warning') && !DRIVER_NOISE.test(message.text())) note(`${kind.toUpperCase()} ${message.text()}`);
  });
  page.on('pageerror', error => note(`PAGE ERROR ${error.message}`));
  await page.goto(GAME_URL);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: BOOT_TIMEOUT_MS });
  return { page, problems, close: () => browser.close() };
}
