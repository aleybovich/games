// The hub's offline list for Catalyst is current, and lists every three.js module the game needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { listGameFiles, addonImports, ADDON_DEPENDENCIES, libraryUrls } from '../../tools/gen-precache.mjs';
import { ensureThree } from '../harness/three-cache.mjs';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('the hub service worker is up to date (run "node tools/gen-precache.mjs" if this fails)', () => {
  const run = spawnSync(process.execPath, [path.join(GAME, 'tools', 'gen-precache.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test('every local file index.html loads is listed; nothing from tests, tools or docs is', () => {
  const files = listGameFiles();
  const html = fs.readFileSync(path.join(GAME, 'index.html'), 'utf8');
  for (const m of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
    if (/^https?:|^\.\.\//.test(m[1])) continue;
    assert.ok(files.includes(m[1]), `${m[1]} is listed`);
  }
  for (const f of files) assert.doesNotMatch(f, /^(tests|tools|docs)\//);
  assert.ok(files.includes('cover.jpg') && files.includes('js/model/game.js'));
});

test('ADDON_DEPENDENCIES is exactly what the imported add-ons pull in', () => {
  const jsm = path.join(ensureThree(), 'examples', 'jsm');
  const seen = new Set();
  const queue = addonImports();
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const m of fs.readFileSync(path.join(jsm, file), 'utf8').matchAll(/from\s+'([^']+)'/g)) {
      if (m[1] !== 'three') queue.push(path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1])));
    }
  }
  const direct = new Set(addonImports());
  assert.deepEqual([...seen].filter(f => !direct.has(f)).sort(), [...ADDON_DEPENDENCIES].sort());
  assert.equal(libraryUrls().length, seen.size + 1);
});
