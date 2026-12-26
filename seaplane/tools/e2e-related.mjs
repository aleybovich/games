#!/usr/bin/env node
// Which e2e test files are related to what changed: a quick check while iterating. The full suite
// (npm run test:e2e) still runs once before a merge. Used by `node tools/e2e.mjs --changed`.
//
//   node tools/e2e-related.mjs [--base <ref>]     prints the files, one per line, and why on stderr
//
// "Changed" is everything that differs from the merge base with the base ref (default origin/main, else main),
// committed or not, plus untracked files. The rules, by the changed path (inside seaplane/ unless said):
//   tests/e2e/x.test.js        that file
//   tests/harness/x.mjs        the files that import it (directly or through another harness module);
//                              game.mjs, routes.mjs and library-cache.mjs: every file
//   tests/fixtures/golden.json golden.test.js
//   js/core, js/api (classic scripts)
//                              the files named after it (trim-model.js: trim.test.js; renderer files: render-env-*;
//                              hud, menu, settings: ui), every file that names one of its
//                              top-level functions, constants or variables, and the smoke files
//   js/core/tasks/x.js         the files that start that task, and the smoke files
//   js/features/<name>/...     the files named after the feature (wind: wind*.test.js), the files that name the feature
//                              or one of the services it provides, and the smoke files; index.js, loader.js: every file
//   index.html, css/x.css      ui, text-size, the files named after x and the smoke files
//   sw.js, manifest, icons, the hub's index.html and sw.js, tools/gen-precache.mjs
//                              offline.test.js
//   docs, tools, unit tests    nothing (run npm run test:unit for unit tests)
// Smoke files (boot.test.js, golden.test.js) run whenever game code changed.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GAME_NAME = path.basename(GAME_DIR);
const E2E_DIR = path.join(GAME_DIR, 'tests', 'e2e');
const HARNESS_DIR = path.join(GAME_DIR, 'tests', 'harness');
const SMOKE = ['boot.test.js', 'golden.test.js'];
const EVERYTHING_HARNESS = new Set(['game.mjs', 'routes.mjs', 'library-cache.mjs']);
const EVERYTHING_FEATURES = new Set(['index.js', 'loader.js']);
// Classic scripts whose tests are not named after them.
const ALSO = {
  hud: ['ui.test.js'], menu: ['ui.test.js'], settings: ['ui.test.js'], ui: ['ui.test.js'], physics: ['flight.test.js'],
};
const RENDERING = new Set(['renderer', 'env-uniforms', 'sky', 'env-map', 'lights', 'water', 'terrain-material', 'postfx',
  'particles', 'textures', 'scenery', 'warmup']);

function git(args) {
  return execFileSync('git', args, { cwd: GAME_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

function tryGit(args) {
  try {
    return git(args);
  } catch {
    return null;
  }
}

function lines(text) {
  return text ? text.split('\n').filter(Boolean) : [];
}

/** Paths (relative to the repository root) that differ from the merge base with `base`, plus untracked files. */
function changedPaths(base) {
  const ref = base || ['origin/main', 'main'].find(candidate => tryGit(['rev-parse', '--verify', '--quiet', candidate]));
  const mergeBase = ref ? tryGit(['merge-base', 'HEAD', ref]) : null;
  const since = mergeBase || 'HEAD';
  const top = git(['rev-parse', '--show-toplevel']);
  const paths = new Set([
    ...lines(git(['diff', '--name-only', since])), // committed since the base and not yet committed
    ...lines(tryGit(['ls-files', '--others', '--exclude-standard', '--full-name', top]) || ''),
  ]);
  return { base: ref ? `${ref} (${since.slice(0, 10)})` : 'HEAD', paths: [...paths].sort() };
}

const e2eFiles = () => fs.readdirSync(E2E_DIR).filter(name => name.endsWith('.test.js')).sort();
const read = file => fs.readFileSync(file, 'utf8');

/** Source text without comments, so that prose does not count as a use. */
function code(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

function e2eSources() {
  return new Map(e2eFiles().map(name => [name, code(read(path.join(E2E_DIR, name)))]));
}

/** Harness modules that import `module`, directly or through each other, including itself. */
function harnessClosure(module) {
  const modules = fs.readdirSync(HARNESS_DIR).filter(name => name.endsWith('.mjs'));
  const found = new Set([module]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const name of modules) {
      if (found.has(name)) continue;
      const text = read(path.join(HARNESS_DIR, name));
      if ([...found].some(dep => text.includes(`./${dep}'`))) {
        found.add(name);
        grew = true;
      }
    }
  }
  return found;
}

/** Top-level names a classic script declares (column 0; in the API files, which wrap themselves in a function, column 2). */
function declaredNames(text) {
  const names = new Set();
  const indent = /^\(function\s*\(\)\s*\{/m.test(text) ? ' {2}' : '';
  const declaration = new RegExp(`^${indent}(?:async\\s+)?(?:function\\*?\\s+|const\\s+|let\\s+|var\\s+|class\\s+)([A-Za-z_$][\\w$]*)`, 'gm');
  for (const match of text.matchAll(declaration)) names.add(match[1]);
  // const a=1,b=2 on one line (column 0 only)
  for (const match of text.matchAll(/^(?:const|let|var)\s+[^;\n]*/gm)) {
    for (const part of match[0].matchAll(/,\s*([A-Za-z_$][\w$]*)\s*=/g)) names.add(part[1]);
  }
  return names;
}

/** Whether code (strings left out: test titles are prose too) uses `name` as a variable. */
function mentions(source, name) {
  const escaped = name.replace(/\$/g, '\\$');
  const withoutStrings = source.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''");
  return new RegExp(`(?<![.\\w$])${escaped}(?![\\w$])(?!\\s*:(?!:))`).test(withoutStrings);
}

/**
 * The e2e files related to the changes since `base`.
 * Returns { base, changed: [paths], files: [names], notes: [why] }.
 */
export function relatedE2eFiles({ base = null } = {}) {
  const { base: since, paths } = changedPaths(base);
  return { base: since, changed: paths, ...relatedToPaths(paths) };
}

/** The e2e files related to a list of changed paths (relative to the repository root): { files, notes }. */
export function relatedToPaths(paths) {
  const all = e2eFiles();
  const sources = e2eSources();
  const picked = new Map(); // file -> reason
  const notes = [];
  const pick = (files, reason) => {
    for (const file of files) if (all.includes(file) && !picked.has(file)) picked.set(file, reason);
  };
  const byWord = word => all.filter(file => file.replace(/\.test\.js$/, '').split('-').some(part => part.startsWith(word)));
  let gameCodeChanged = false;

  for (const repoPath of paths) {
    const inGame = repoPath.startsWith(`${GAME_NAME}/`);
    const rel = inGame ? repoPath.slice(GAME_NAME.length + 1) : null;
    if (!inGame) {
      if (/^(sw\.js|index\.html|manifest\.webmanifest|icons\/)/.test(repoPath)) pick(['offline.test.js'], repoPath);
      continue;
    }
    const abs = path.join(GAME_DIR, rel);
    const exists = fs.existsSync(abs);
    let match;
    if ((match = rel.match(/^tests\/e2e\/([^/]+\.test\.js)$/))) {
      pick([match[1]], rel);
    } else if ((match = rel.match(/^tests\/harness\/([^/]+\.mjs)$/))) {
      const closure = harnessClosure(match[1]);
      if ([...closure].some(name => EVERYTHING_HARNESS.has(name))) {
        pick(all, rel);
        notes.push(`${rel}: the harness every file uses, so every file`);
      } else {
        pick(all.filter(file => [...closure].some(name => sources.get(file).includes(`/harness/${name}'`))), rel);
      }
    } else if (rel === 'tests/fixtures/golden.json') {
      pick(['golden.test.js'], rel);
    } else if ((match = rel.match(/^js\/core\/tasks\/([^/]+)\.js$/))) {
      gameCodeChanged = true;
      const id = exists ? (read(abs).match(/id:\s*'([\w-]+)'/) || [])[1] : null;
      if (id) pick(all.filter(file => sources.get(file).includes(`'${id}'`)), rel);
      pick(['tasks.test.js'], rel);
    } else if ((match = rel.match(/^js\/(core|api)\/([^/]+)\.js$/))) {
      gameCodeChanged = true;
      const base = match[2];
      pick(byWord(base.split('-')[0]), rel); // trim-model.js: trim.test.js
      pick(ALSO[base] || [], rel);
      if (RENDERING.has(base)) pick(['render-env-fast.test.js', 'render-env-high.test.js'], rel);
      if (exists) {
        const names = [...declaredNames(read(abs))];
        pick(all.filter(file => names.some(name => mentions(sources.get(file), name))), rel);
      }
    } else if ((match = rel.match(/^js\/features\/([^/]+)$/))) {
      gameCodeChanged = true;
      if (EVERYTHING_FEATURES.has(match[1])) {
        pick(all, rel);
        notes.push(`${rel}: loads every feature, so every file`);
      }
    } else if ((match = rel.match(/^js\/features\/([^/]+)\//))) {
      gameCodeChanged = true;
      const feature = match[1];
      pick(byWord(feature), rel);
      const services = new Set([feature]);
      if (exists) for (const m of read(abs).matchAll(/provide\(\s*'([\w-]+)'/g)) services.add(m[1]);
      pick(all.filter(file => [...services].some(name => sources.get(file).includes(`service('${name}')`)
        || sources.get(file).includes(`features/${name}/`))), rel);
    } else if (rel === 'index.html' || rel.startsWith('css/')) {
      gameCodeChanged = true;
      pick(['ui.test.js', 'text-size.test.js'], rel);
      if ((match = rel.match(/^css\/([\w-]+)\.css$/))) pick(byWord(match[1]), rel);
    } else if (/^(sw\.js|manifest\.webmanifest|icons\/)/.test(rel) || rel === 'tools/gen-precache.mjs') {
      pick(['offline.test.js'], rel);
    } else if (rel.startsWith('tests/unit/')) {
      notes.push(`${rel}: a unit test (npm run test:unit)`);
    }
  }
  if (gameCodeChanged) pick(SMOKE, 'smoke');
  if (paths.some(p => /\/js\/core\/(physics|main)\.js$/.test(p))) {
    notes.push('the flight model or the main loop changed: run the full suite (npm run test:e2e) before merging');
  }
  const files = all.filter(file => picked.has(file));
  for (const file of files) notes.push(`${file}  <- ${picked.get(file)}`);
  return { files, notes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const baseAt = args.indexOf('--base');
  const result = relatedE2eFiles({ base: baseAt >= 0 ? args[baseAt + 1] : null });
  console.error(`changed since ${result.base}: ${result.changed.length} file(s)`);
  for (const note of result.notes) console.error(`  ${note}`);
  console.log(result.files.join('\n'));
}
