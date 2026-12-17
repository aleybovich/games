// The games hub: it lists this game and saves every file the game loads for offline play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HUB_DIR = path.resolve(GAME_DIR, '..');
const NOT_PLAYED = new Set(['tests', 'tools', 'docs', 'node_modules', 'package.json', 'package-lock.json', 'README.md']);

function filesOf(dir, prefix = '') {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || (prefix === '' && NOT_PLAYED.has(entry.name))) continue;
    if (entry.isDirectory()) found.push(...filesOf(path.join(dir, entry.name), prefix + entry.name + '/'));
    else found.push(prefix + entry.name);
  }
  return found;
}

test('the hub saves every file of the game, and nothing from its tests or tools', () => {
  const worker = fs.readFileSync(path.join(HUB_DIR, 'sw.js'), 'utf8');
  const saved = new Set([...worker.matchAll(/'\.\/glasswright\/([^']*)'/g)].map(match => match[1]));
  assert.ok(saved.has(''), 'the folder itself, which is the address of the page');
  for (const file of filesOf(GAME_DIR)) assert.ok(saved.has(file), `${file} is saved by the hub`);
  for (const url of saved) assert.doesNotMatch(url, /^(tests|tools)\//);
  assert.equal(saved.size, filesOf(GAME_DIR).length + 1);
});

test('the hub service worker is up to date (run "node seaplane/tools/gen-precache.mjs" if this fails)', () => {
  const run = spawnSync(process.execPath, [path.join(HUB_DIR, 'seaplane', 'tools', 'gen-precache.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test('every file the page names exists', () => {
  const html = fs.readFileSync(path.join(GAME_DIR, 'index.html'), 'utf8');
  const local = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]).filter(url => !/^(https?:|\.\.\/)/.test(url));
  assert.ok(local.length >= 5);
  for (const url of local) assert.ok(fs.existsSync(path.join(GAME_DIR, url)), `${url} exists`);
  const scripts = fs.readdirSync(path.join(GAME_DIR, 'js'));
  for (const script of scripts) {
    const source = fs.readFileSync(path.join(GAME_DIR, 'js', script), 'utf8');
    for (const [, from] of source.matchAll(/from '(\.\/[^']+)'/g)) assert.ok(fs.existsSync(path.join(GAME_DIR, 'js', from)), `${script} imports ${from}`);
  }
});

test('the hub page shows the game', () => {
  const hub = fs.readFileSync(path.join(HUB_DIR, 'index.html'), 'utf8');
  assert.match(hub, /path: 'glasswright\/'/);
  assert.match(hub, /cover: 'glasswright\/cover\.jpg'/);
  assert.ok(fs.statSync(path.join(GAME_DIR, 'cover.jpg')).size > 10000);
  const manifest = JSON.parse(fs.readFileSync(path.join(GAME_DIR, 'manifest.webmanifest'), 'utf8'));
  for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(GAME_DIR, icon.src)), `${icon.src} exists`);
});
