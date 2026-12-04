#!/usr/bin/env node
// Keeps Catalyst's part of the games hub service worker (../sw.js) current:
//   GAMES_FILES  the catalyst:begin/end region: every file the game loads, plus its cover pictures
//   LIBS         the catalyst-libs:begin/end region: the three.js modules it loads from the CDN
// then runs the seaplane tool, which recomputes the hub's VERSION from every file it lists.
//   node tools/gen-precache.mjs          rewrite what is out of date
//   node tools/gen-precache.mjs --check  change nothing; exit 1 when something is out of date
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HUB_DIR = path.resolve(GAME_DIR, '..');
const HUB_SW = path.join(HUB_DIR, 'sw.js');
const SEAPLANE_TOOL = path.join(HUB_DIR, 'seaplane', 'tools', 'gen-precache.mjs');
const SKIPPED_DIRS = new Set(['tests', 'tools', 'docs', 'node_modules']);
const SKIPPED_FILES = new Set(['package.json', 'package-lock.json', 'README.md']);
const WIDTH = 118;

/** Every file the hub saves for Catalyst, relative to the game folder, sorted. */
export function listGameFiles(dir = GAME_DIR, root = GAME_DIR) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    const top = dir === root;
    if (e.isDirectory()) { if (!(top && SKIPPED_DIRS.has(e.name))) out.push(...listGameFiles(full, root)); }
    else if (!(top && SKIPPED_FILES.has(e.name))) out.push(path.relative(root, full).split(path.sep).join('/'));
  }
  return out.sort();
}

/** The importmap's CDN prefixes, from index.html. */
export function importMap(html = fs.readFileSync(path.join(GAME_DIR, 'index.html'), 'utf8')) {
  const json = html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1];
  return JSON.parse(json).imports;
}

/** The three.js add-on paths the game imports (directly), e.g. 'postprocessing/RenderPass.js'. */
export function addonImports(dir = path.join(GAME_DIR, 'js')) {
  const found = new Set();
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { for (const a of addonImports(full)) found.add(a); continue; }
    for (const m of fs.readFileSync(full, 'utf8').matchAll(/from 'three\/addons\/([^']+)'/g)) found.add(m[1]);
  }
  return [...found].sort();
}

/** What those add-ons import in turn (inside three's examples/jsm); kept by hand, checked by a test. */
export const ADDON_DEPENDENCIES = ['postprocessing/MaskPass.js', 'postprocessing/Pass.js', 'postprocessing/ShaderPass.js',
  'shaders/CopyShader.js', 'shaders/LuminosityHighPassShader.js', 'shaders/OutputShader.js'];

export function libraryUrls() {
  const map = importMap();
  const addons = [...new Set([...addonImports(), ...ADDON_DEPENDENCIES])].sort();
  return [map.three, ...addons.map(a => map['three/addons/'] + a)];
}

function wrap(items, quote) {
  const lines = [];
  let line = '  ';
  for (const item of items.map(i => `${quote}${i}${quote},`)) {
    if (line.length > 2 && line.length + 1 + item.length > WIDTH) { lines.push(line); line = '  '; }
    line += (line.length > 2 ? ' ' : '') + item;
  }
  if (line.length > 2) lines.push(line);
  return lines.join('\n');
}

function replaceRegion(source, name, body) {
  const pattern = new RegExp(`(/\\* ${name}:begin[^\\n]*\\n)[\\s\\S]*?([ \\t]*/\\* ${name}:end \\*/)`);
  if (!pattern.test(source)) throw new Error(`markers "${name}:begin" / "${name}:end" not found in ${HUB_SW}`);
  return source.replace(pattern, (whole, begin, end) => `${begin}${body}\n${end}`);
}

export function render(source) {
  const files = ['./catalyst/', ...listGameFiles().map(f => './catalyst/' + f)];
  const withFiles = replaceRegion(source, 'catalyst', wrap(files, "'"));
  return replaceRegion(withFiles, 'catalyst-libs', wrap(libraryUrls(), '"').replace(/,$/, ''));
}

function main(args) {
  const check = args.includes('--check');
  const before = fs.readFileSync(HUB_SW, 'utf8');
  const after = render(before);
  if (after !== before) {
    if (check) { console.log('sw.js: catalyst part OUT OF DATE (run: node catalyst/tools/gen-precache.mjs)'); process.exitCode = 1; }
    else { fs.writeFileSync(HUB_SW, after); console.log('sw.js: catalyst part updated'); }
  } else console.log('sw.js: catalyst part up to date');
  // the hub VERSION hashes every file it lists, so it changes with ours
  const run = spawnSync(process.execPath, [SEAPLANE_TOOL, ...(check ? ['--check'] : [])], { encoding: 'utf8' });
  process.stdout.write(run.stdout); process.stderr.write(run.stderr);
  if (run.status !== 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
