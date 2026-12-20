#!/usr/bin/env node
// Builds the table of the routes Coast Air can fly (docs/ARCHITECTURE.md 4.18.4, 4.26): for home and every cabin dock
// within TABLE.RADIUS_M of home, every ordered pair 1 to 25 km apart (berth to berth), the length of the ferry's
// cruise as the traffic's planner works it out in a calm (createFerryPlanner(...).route), or none. The world is the
// same for every player (the terrain's noise has fixed seeds, the cabins are placed by a fixed rule), so this is done
// once here instead of in every player's browser; the game reads js/features/traffic/ferry-routes.json and works out
// only the pairs of docks beyond it, in a Web Worker.
//
//   node tools/gen-ferry-routes.mjs            rebuild the table (all cores; some minutes)
//   node tools/gen-ferry-routes.mjs -j 2       with 2 processes
//   node tools/gen-ferry-routes.mjs --check    change nothing; exit 1 when the table is missing or out of date
//
// The table carries a version: a hash of the planner's source (the traffic files ferry-model.js imports, and
// config.js), of the core's terrain, cabin and home placement, and of TABLE below. Any change to one of those makes it
// out of date (tests/unit/ferry-routes.test.js fails) until the table is built again.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TABLE_FILE = path.join(GAME_DIR, 'js', 'features', 'traffic', 'ferry-routes.json');
const PLANNER_ENTRY = 'js/features/traffic/ferry-model.js';
const PLANNER_CONFIG = 'js/features/traffic/config.js';
/** How the game reads the table and rounds a route's km (its rounding is the table's). */
const ROUTES_MODEL = 'js/features/traffic/ferry-routes-model.js';
/** The core's classic scripts the docks and the terrain come from, in load order. */
const CORE_FILES = ['js/core/util.js', 'js/core/terrain.js', 'js/core/cabin-sites.js', 'js/core/dock-model.js', 'js/core/home-site.js'];
/** What the table holds: the docks within RADIUS_M of home (m), the pairs MIN_M to MAX_M apart berth to berth (the
 *  company's routes, career/company-config.js); chunks CHUNK_M a side. A route's km is rounded as the game rounds it
 *  (ferry-routes-model.js routeKm). */
export const TABLE = Object.freeze({ V: 1, RADIUS_M: 25000, MIN_M: 1000, MAX_M: 25000, CHUNK_M: 1000 });
const HASH_LENGTH = 12;

/* ---------- the version ---------- */

/** The traffic files the planner imports (relative to the game folder), found by following its imports. */
export function plannerFiles(entry = PLANNER_ENTRY) {
  const seen = new Set();
  const walk = file => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = fs.readFileSync(path.join(GAME_DIR, file), 'utf8');
    for (const match of source.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+'(\.[^']+)'/gm)) {
      walk(path.posix.join(path.posix.dirname(file), match[1]));
    }
  };
  walk(entry);
  return [...seen].sort();
}

/** The version a table built now would carry: a hash of everything its routes depend on. */
export function tableVersion() {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify(TABLE));
  for (const file of [...CORE_FILES, PLANNER_CONFIG, ROUTES_MODEL, ...plannerFiles()]) {
    hash.update(file);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(GAME_DIR, file)));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, HASH_LENGTH);
}

/** The table as shipped, or null when there is none. */
export function readTable(file = TABLE_FILE) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

/* ---------- the world, as the game has it ---------- */

let world = null;

/** The game's own terrain, cabin search and home berth, run in this process as the browser runs them. */
export function loadWorld() {
  if (world) return world;
  if (!globalThis.window) globalThis.window = globalThis;
  if (!globalThis.matchMedia) globalThis.matchMedia = () => ({ matches: false });
  for (const file of CORE_FILES) {
    const full = path.join(GAME_DIR, file);
    vm.runInThisContext(fs.readFileSync(full, 'utf8'), { filename: full });
  }
  world = {
    heightAt: vm.runInThisContext('terrainHeight'),
    sites: vm.runInThisContext('createCabinSiteSearch(terrainHeight)'),
    home: vm.runInThisContext('START'),
  };
  return world;
}

/** The cabin records within radiusM of home, nearest first (as sim.world.cabinsWithin gives them). */
export function cabinsNearHome(radiusM = TABLE.RADIUS_M) {
  const { sites, home } = loadWorld();
  const size = TABLE.CHUNK_M;
  const found = [];
  for (let cz = Math.floor((home.z - radiusM) / size); cz <= Math.floor((home.z + radiusM) / size); cz++) {
    for (let cx = Math.floor((home.x - radiusM) / size); cx <= Math.floor((home.x + radiusM) / size); cx++) {
      const cabin = sites.findSite(cx, cz, size);
      if (cabin && Math.hypot(cabin.x - home.x, cabin.z - home.z) <= radiusM) found.push(cabin);
    }
  }
  const away = cabin => Math.hypot(cabin.x - home.x, cabin.z - home.z);
  return found.sort((a, b) => away(a) - away(b) || (a.id < b.id ? -1 : 1));
}

async function plannerModules() {
  const ferry = await import(pathToFileURL(path.join(GAME_DIR, PLANNER_ENTRY)).href);
  const cfg = await import(pathToFileURL(path.join(GAME_DIR, PLANNER_CONFIG)).href);
  const routes = await import(pathToFileURL(path.join(GAME_DIR, ROUTES_MODEL)).href);
  return { ferry, cfg, routes };
}

/** The docks of the table: home (its record, as the traffic plans with it) and the cabins near it. */
export async function tableDocks() {
  const { ferry, cfg } = await plannerModules();
  return [ferry.homeDockRecord(loadWorld().home, cfg)].concat(cabinsNearHome());
}

/** The indexes of the docks a route from dock i may go to (MIN_M to MAX_M apart, berth to berth). */
export function endsOf(docks, i) {
  const a = docks[i];
  const out = [];
  docks.forEach((b, j) => {
    const m = Math.hypot(a.berthX - b.berthX, a.berthZ - b.berthZ);
    if (j !== i && m >= TABLE.MIN_M && m <= TABLE.MAX_M) out.push(j);
  });
  return out;
}

/* ---------- building ---------- */

/** In a child process: the routes from the docks given, one planner for them all. -> { from index: 'j:km ...' }. */
async function buildPart(indexes) {
  const { ferry, cfg, routes } = await plannerModules();
  const docks = await tableDocks();
  const planner = ferry.createFerryPlanner(loadWorld().heightAt, cfg);
  const out = {};
  for (const i of indexes) {
    const entries = [];
    for (const j of endsOf(docks, i)) {
      const route = planner.route(docks[i], docks[j]);
      if (route) entries.push(j + ':' + routes.routeKm(route.km));
    }
    out[i] = entries.join(' ');
    process.stderr.write('.');
  }
  return out;
}

/** The docks shared among `jobs` processes, each about as many pairs (the docks with most pairs first, in turn). */
function shareOut(docks, jobs) {
  const order = docks.map((d, i) => ({ i, n: endsOf(docks, i).length })).sort((a, b) => b.n - a.n || a.i - b.i);
  const parts = Array.from({ length: jobs }, () => ({ n: 0, indexes: [] }));
  for (const item of order) {
    const part = parts.reduce((least, p) => (p.n < least.n ? p : least), parts[0]);
    part.indexes.push(item.i);
    part.n += item.n;
  }
  return parts.map(p => p.indexes.sort((a, b) => a - b));
}

function runPart(indexes) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--part', indexes.join(',')], { stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    child.stdout.on('data', chunk => {
      text += chunk;
    });
    child.on('close', code => (code === 0 ? resolve(JSON.parse(text)) : reject(new Error('part failed: ' + code))));
  });
}

/** The table: { v, version, radiusM, minM, maxM, docks: [ids], routes: { from id: 'to index:km ...' } }. */
async function build(jobs) {
  const docks = await tableDocks();
  const pairs = docks.reduce((n, d, i) => n + endsOf(docks, i).length, 0);
  process.stderr.write(`${docks.length} docks, ${pairs} ordered pairs, ${jobs} processes\n`);
  const t0 = Date.now();
  const parts = await Promise.all(shareOut(docks, jobs).map(runPart));
  const merged = Object.assign({}, ...parts);
  const routes = {};
  docks.forEach((d, i) => {
    routes[d.id] = merged[i];
  });
  process.stderr.write(`\n${Math.round((Date.now() - t0) / 1000)} s\n`);
  return {
    v: TABLE.V, version: tableVersion(), radiusM: TABLE.RADIUS_M, minM: TABLE.MIN_M, maxM: TABLE.MAX_M,
    docks: docks.map(d => d.id), routes,
  };
}

function formatTable(table) {
  const head = Object.assign({}, table, { docks: undefined, routes: undefined });
  const lines = Object.entries(table.routes).map(([id, entries]) => '    ' + JSON.stringify(id) + ': ' + JSON.stringify(entries));
  return '{\n' + Object.entries(head).filter(([, v]) => v !== undefined).map(([k, v]) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(v) + ',\n').join('')
    + '  "docks": ' + JSON.stringify(table.docks) + ',\n  "routes": {\n' + lines.join(',\n') + '\n  }\n}\n';
}

async function main(args) {
  if (args[0] === '--part') {
    process.stdout.write(JSON.stringify(await buildPart(args[1].split(',').map(Number))));
    return;
  }
  if (args.includes('--check')) {
    const table = readTable();
    const want = tableVersion();
    if (!table || table.version !== want) {
      console.log(`ferry-routes.json is out of date (has ${table ? table.version : 'none'}, wants ${want}): run "node tools/gen-ferry-routes.mjs"`);
      process.exitCode = 1;
    } else {
      console.log('ferry-routes.json is up to date (' + want + ')');
    }
    return;
  }
  const j = args.indexOf('-j');
  const jobs = j >= 0 ? Number(args[j + 1]) : os.cpus().length;
  const table = await build(Math.max(1, jobs));
  fs.writeFileSync(TABLE_FILE, formatTable(table));
  console.log(`wrote ${path.relative(GAME_DIR, TABLE_FILE)} (${table.version}, ${fs.statSync(TABLE_FILE).size} bytes)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
