// Serves the game to the test browser without an HTTP server. Every request is answered from disk:
//   https://game.test/...          -> the repository checkout
//   jsdelivr three@<version>       -> the cached npm copy of three.js
//   Google Fonts                   -> an empty stylesheet (system fonts are used)
// Anything else is refused, so a test never depends on the network.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureThree, THREE_VERSION } from './three-cache.mjs';

export const ORIGIN = 'https://game.test';
export const GAME_URL = `${ORIGIN}/catalyst/`;
const HARNESS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HARNESS_DIR, '..', '..', '..');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

function fulfillFile(route, file) {
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: 'not found' });
  return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
}

function inside(root, rel) {
  const file = path.join(root, rel);
  return file.startsWith(root + path.sep) ? file : null;
}

export async function installRoutes(context) {
  const threeDir = ensureThree();
  const threePrefix = `/npm/three@${THREE_VERSION}/`;
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN) {
      let rel = decodeURIComponent(url.pathname);
      if (rel.endsWith('/')) rel += 'index.html';
      return fulfillFile(route, inside(REPO_ROOT, rel));
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith(threePrefix)) {
      return fulfillFile(route, inside(threeDir, url.pathname.slice(threePrefix.length)));
    }
    if (url.hostname === 'fonts.googleapis.com') return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.abort('blockedbyclient');
  });
}
