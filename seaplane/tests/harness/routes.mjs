// Serves the game to the test browser without an HTTP server.
// Every request is intercepted and answered from disk:
//   https://game.test/...        -> the repository checkout
//   jsdelivr three@<version>     -> the cached npm copy of three.js (ES modules: the library and its add-ons)
//   cdnjs qrcode-generator, jsqr -> the cached npm copies of the two QR libraries (loaded only by the export / import)
//   Google Fonts                 -> an empty stylesheet (system fallback fonts are used)
// Anything else is refused, so a test can never depend on the network.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureQrLibraries, ensureThree, THREE_VERSION } from './three-cache.mjs';

export const ORIGIN = 'https://game.test';
export const GAME_URL = `${ORIGIN}/seaplane/`;

const HARNESS_DIR = path.dirname(fileURLToPath(import.meta.url));
/** The repository root (the folder that holds the hub page and `seaplane/`). */
export const REPO_ROOT = path.resolve(HARNESS_DIR, '..', '..', '..');

/** The two QR libraries on cdnjs (js/features/devicemove/config.js LIBS) and which cached file answers each. */
const QR_LIBRARY_PATHS = {
  '/ajax/libs/qrcode-generator/2.0.4/qrcode.min.js': 'maker',
  '/ajax/libs/jsqr/1.4.0/jsQR.min.js': 'reader',
};

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

/** What a CDN sends with a file: a module script is a cross-origin request and is only run with this. */
const CDN_HEADERS = { 'access-control-allow-origin': '*' };

function fulfillFile(route, file, headers = {}) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return route.fulfill({ status: 404, contentType: 'text/plain', body: `not found: ${file}` });
  }
  const contentType = CONTENT_TYPES[path.extname(file)] || 'application/octet-stream';
  return route.fulfill({ status: 200, contentType, headers, body: fs.readFileSync(file) });
}

function repoFile(pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(REPO_ROOT, rel);
  // never serve anything outside the checkout
  return file.startsWith(REPO_ROOT + path.sep) ? file : null;
}

/**
 * Installs the request router on a Playwright browser context.
 * `net.offline` can be flipped to true later to make every same-origin request fail
 * (used by the offline test; CDN and font requests fail too).
 */
export async function installRoutes(context, net = { offline: false }) {
  const threeDir = ensureThree();
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (net.offline) return route.abort('internetdisconnected');
    if (url.origin === ORIGIN) {
      const file = repoFile(url.pathname);
      return file ? fulfillFile(route, file) : route.fulfill({ status: 403, body: 'forbidden' });
    }
    if (url.hostname === 'cdnjs.cloudflare.com' && QR_LIBRARY_PATHS[url.pathname]) {
      return fulfillFile(route, ensureQrLibraries()[QR_LIBRARY_PATHS[url.pathname]]);
    }
    if (url.hostname === 'cdn.jsdelivr.net') {
      // only the version the tests keep: a page that asks for another one would otherwise be tested with this one
      const prefix = `/npm/three@${THREE_VERSION}/`;
      if (!url.pathname.startsWith(prefix)) return route.fulfill({ status: 404, contentType: 'text/plain', body: `not the tested three.js: ${url.pathname}` });
      return fulfillFile(route, path.join(threeDir, url.pathname.slice(prefix.length)), CDN_HEADERS);
    }
    if (/(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    }
    return route.abort();
  });
  return net;
}
