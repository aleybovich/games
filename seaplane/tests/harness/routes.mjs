// Serves the game to the test browser without an HTTP server.
// Every request is intercepted and answered from disk:
//   https://game.test/...        -> the repository checkout
//   cdnjs / jsdelivr three@0.128 -> the cached npm copy of three.js
//   Google Fonts                 -> an empty stylesheet (system fallback fonts are used)
// Anything else is refused, so a test can never depend on the network.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureThree } from './three-cache.mjs';

export const ORIGIN = 'https://game.test';
export const GAME_URL = `${ORIGIN}/seaplane/`;

const HARNESS_DIR = path.dirname(fileURLToPath(import.meta.url));
/** The repository root (the folder that holds the hub page and `seaplane/`). */
export const REPO_ROOT = path.resolve(HARNESS_DIR, '..', '..', '..');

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

function fulfillFile(route, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return route.fulfill({ status: 404, contentType: 'text/plain', body: `not found: ${file}` });
  }
  const contentType = CONTENT_TYPES[path.extname(file)] || 'application/octet-stream';
  return route.fulfill({ status: 200, contentType, body: fs.readFileSync(file) });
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
    if (url.hostname === 'cdnjs.cloudflare.com' && url.pathname.endsWith('/three.min.js')) {
      return fulfillFile(route, path.join(threeDir, 'build', 'three.min.js'));
    }
    if (url.hostname === 'cdn.jsdelivr.net') {
      const rel = url.pathname.replace(/^\/npm\/three@[^/]+\//, '');
      return fulfillFile(route, path.join(threeDir, rel));
    }
    if (/(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    }
    return route.abort();
  });
  return net;
}
