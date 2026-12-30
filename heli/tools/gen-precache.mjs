#!/usr/bin/env node
// Regenerates the offline file lists and cache versions of both service workers:
//   heli/sw.js   CORE (every file the game loads) and VERSION
//   sw.js (the hub)  the heli part of GAMES_FILES and VERSION
//   heli/js/build.js the version Settings shows: a content hash, and when that content was first stamped
// Run it after adding, removing or changing any file the game loads:
//   node tools/gen-precache.mjs          rewrite what is out of date
//   node tools/gen-precache.mjs --check  change nothing; exit 1 when something is out of date
// The versions are content hashes, so a second run changes nothing.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HUB_DIR = path.resolve(GAME_DIR, '..');
const GAME_NAME = path.basename(GAME_DIR);
const GAME_SW = path.join(GAME_DIR, 'sw.js');
const HUB_SW = path.join(HUB_DIR, 'sw.js');
const BUILD_FILE = 'js/build.js';

/** Folders of the game that are never loaded by the game itself. */
const SKIPPED_DIRS = new Set(['tests', 'tools', 'docs', 'node_modules']);
/** Top-level files that are not part of the running game. */
const SKIPPED_FILES = new Set(['sw.js', 'package.json', 'package-lock.json', 'README.txt', 'README.md']);
/** Game files only the hub page shows (the cover pictures on the game's card). */
const HUB_ONLY = /^cover(-\d+)?\.jpg$/;
/** The made-up region for the checks: no player's phone loads it. */
const CHECKS_ONLY = /^js\/regions\/test\//;
/** A region's own data, megabytes of it: the workers save it when it is first loaded, for those who play there. */
const REGION_DATA = /^data\/[^/]+\//;
const HASH_LENGTH = 12;
const LIST_INDENT = '  ';
const LIST_LINE_WIDTH = 118;

/* ---------- which files ---------- */

function isHidden(name) {
  return name.startsWith('.');
}

/** Every file under `dir` as a sorted list of paths relative to `root`, with forward slashes. */
function walk(root, dir = root) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isHidden(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const atTop = dir === root;
    if (entry.isDirectory()) {
      if (atTop && SKIPPED_DIRS.has(entry.name)) continue;
      found.push(...walk(root, full));
    } else if (entry.isFile()) {
      if (atTop && SKIPPED_FILES.has(entry.name)) continue;
      found.push(path.relative(root, full).split(path.sep).join('/'));
    }
  }
  return found.sort();
}

/** Files the game needs offline, relative to the game folder. */
export function listGameFiles(gameDir = GAME_DIR) {
  return listHubFilesOfGame(gameDir).filter(file => !HUB_ONLY.test(file));
}

/** Files the hub saves for this game: the game's own files plus what the hub shows of it. */
export function listHubFilesOfGame(gameDir = GAME_DIR) {
  return walk(gameDir).filter(file => !CHECKS_ONLY.test(file) && !REGION_DATA.test(file));
}

/** Precache URLs for a list of files: the folder itself first (the page's address), then every file. */
export function toUrls(files, prefix = './') {
  return [prefix, ...files.map(file => prefix + file)];
}

/* ---------- versions ---------- */

/** A short hash of the names and contents of `files` (paths relative to `baseDir`). */
export function hashFiles(baseDir, files) {
  const hash = crypto.createHash('sha256');
  for (const file of [...files].sort()) {
    hash.update(file);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(baseDir, file)));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, HASH_LENGTH);
}

/** The local files named by the './…' strings of a service worker source (folders count as their index.html). */
export function localFilesNamedIn(source) {
  const files = new Set();
  for (const match of source.matchAll(/['"]\.\/([^'"]*)['"]/g)) {
    const url = match[1];
    files.add(url === '' || url.endsWith('/') ? url + 'index.html' : url);
  }
  return [...files];
}

/* ---------- rewriting the service workers ---------- */

/** A JavaScript array body: quoted strings, comma separated, wrapped to the line width. */
export function formatList(urls, indent = LIST_INDENT) {
  const lines = [];
  let line = indent;
  for (const url of urls) {
    const item = `'${url}',`;
    if (line.length > indent.length && line.length + 1 + item.length > LIST_LINE_WIDTH) {
      lines.push(line);
      line = indent;
    }
    line += (line.length > indent.length ? ' ' : '') + item;
  }
  if (line.length > indent.length) lines.push(line);
  return lines.join('\n');
}

// Replaces the lines between the comment lines that open with `name:begin` and `name:end`.
export function replaceRegion(source, name, body) {
  const pattern = new RegExp(`(/\\* ${name}:begin[^\\n]*\\n)[\\s\\S]*?([ \\t]*/\\* ${name}:end \\*/)`);
  if (!pattern.test(source)) throw new Error(`markers "${name}:begin" / "${name}:end" not found`);
  return source.replace(pattern, (whole, begin, end) => `${begin}${body}\n${end}`);
}

/** Replaces the quoted value in the one line `const VERSION = … '<value>';`. */
export function replaceVersion(source, value) {
  const pattern = /(const VERSION = [^'\n]*')[^']*(';)/;
  if (!pattern.test(source)) throw new Error('VERSION line not found');
  return source.replace(pattern, (whole, before, after) => before + value + after);
}

/* ---------- merge conflicts ---------- */
// Parallel branches all regenerate VERSION, so merging them conflicts on that line. The tool regenerates it
// anyway, so a conflict whose two sides are each just a VERSION line is settled by keeping either one. Any other
// conflict marker is left for a person and makes the tool fail: a service worker that does not parse breaks
// offline play without any other sign.
const CONFLICT_HUNK = /^<<<<<<< [^\n]*\n([\s\S]*?)^=======\n([\s\S]*?)^>>>>>>> [^\n]*\n/gm;
const VERSION_LINE_ONLY = /^const VERSION = [^\n]*\n$/;
const CONFLICT_MARKER = /^(<<<<<<<|=======|>>>>>>>)( |$)/m;

/** Settles conflicts that are only about the generated VERSION line (keeps the first side). */
export function resolveVersionConflicts(source) {
  return source.replace(CONFLICT_HUNK, (hunk, ours, theirs) => {
    const bothVersion = VERSION_LINE_ONLY.test(ours) && VERSION_LINE_ONLY.test(theirs);
    return bothVersion ? ours : hunk;
  });
}

export function hasConflictMarkers(source) {
  return CONFLICT_MARKER.test(source);
}

/** js/build.js for a game whose other files hash to `id`. The same id keeps its time, so a second run changes nothing. */
export function stampBuild(source, id, now = new Date()) {
  if (source.includes(`id: '${id}'`)) return source;
  return '// Generated by tools/gen-precache.mjs, do not edit by hand: the version Settings shows.\n'
    + `export const BUILD = { id: '${id}', made: '${now.toISOString().slice(0, 16)}Z' };\n`;
}

function renderBuild(source) {
  // with the regions' data, which is in no list: so new data, too, makes a new version of both workers, and they fetch it
  const others = [...listGameFiles(), ...walk(GAME_DIR).filter(file => REGION_DATA.test(file))].filter(file => file !== BUILD_FILE);
  return stampBuild(source, hashFiles(GAME_DIR, others).slice(0, 6));
}

function renderGameWorker(source) {
  const files = listGameFiles();
  const withList = replaceRegion(source, 'precache', `const CORE = [\n${formatList(toUrls(files))}\n];`);
  return replaceVersion(withList, 'shahedhunter-' + hashFiles(GAME_DIR, files));
}

function renderHubWorker(source) {
  const urls = toUrls(listHubFilesOfGame(), `./${GAME_NAME}/`);
  const withList = replaceRegion(source, GAME_NAME, formatList(urls));
  // the hub's version covers everything it saves: its own page and every game file it lists
  const version = hashFiles(HUB_DIR, localFilesNamedIn(withList));
  return replaceVersion(withList, version);
}

/* ---------- command line ---------- */

function update(file, render, checkOnly) {
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const label = path.relative(HUB_DIR, file);
  const after = render(resolveVersionConflicts(before));
  if (hasConflictMarkers(after)) throw new Error(`${label}: unresolved merge conflict; resolve it by hand, then run the tool again`);
  if (after === before) {
    console.log(`${label}: up to date`);
    return false;
  }
  if (checkOnly) {
    console.log(`${label}: OUT OF DATE (run: node tools/gen-precache.mjs)`);
  } else {
    fs.writeFileSync(file, after);
    console.log(`${label}: updated`);
  }
  return true;
}

function main(args) {
  const checkOnly = args.includes('--check');
  try {
    // first: both workers save this file, so their versions depend on it
    const buildChanged = update(path.join(GAME_DIR, BUILD_FILE), renderBuild, checkOnly);
    const gameChanged = update(GAME_SW, renderGameWorker, checkOnly);
    const hubChanged = update(HUB_SW, renderHubWorker, checkOnly);
    if (checkOnly && (buildChanged || gameChanged || hubChanged)) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
