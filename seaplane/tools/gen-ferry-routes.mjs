#!/usr/bin/env node
// Builds the table of the routes Coast Air can fly (docs/ARCHITECTURE.md 4.18.4, 4.26): for home and every cabin dock
// within TABLE.RADIUS_M of home, every ordered pair 1 to 25 km apart (berth to berth), the length of the ferry's
// cruise as the traffic's planner works it out in a calm (createFerryPlanner(...).route), or none. The world is the
// same for every player (the terrain's noise has fixed seeds, the cabins are placed by a fixed rule), so this is done
// once here instead of in every player's browser; the game reads js/features/traffic/ferry-routes.json and works out
// only the pairs of docks beyond it, in a Web Worker.
//
//   node tools/gen-ferry-routes.mjs                   rebuild the Beaver's table (all cores; some minutes)
//   node tools/gen-ferry-routes.mjs --type seaeagle   rebuild another type's (ferry-routes-seaeagle.json)
//   node tools/gen-ferry-routes.mjs -j 2              with 2 processes
//   node tools/gen-ferry-routes.mjs --check           change nothing; exit 1 when a table is missing or out of date
//
// Each aircraft type (js/features/traffic/type-config.js) has a table of its own: a type plans with its own turn
// radii, speeds and runs, so its routes and their km are its own. A table carries a version: a hash of the planner's
// source (the traffic files ferry-model.js imports, and config.js), of the core's terrain, cabin and home placement,
// and of TABLE below; a type other than the Beaver also of type-config.js and its name (the Beaver's numbers are
// config.js itself, so its version is what it was before types). Any change to one of those makes the table out of
// date (tests/unit/ferry-routes.test.js fails) until it is built again.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TRAFFIC_DIR = path.join(GAME_DIR, 'js', 'features', 'traffic');
/** The type whose numbers are config.js itself, and whose table has no type in its name. */
export const DEFAULT_TYPE = 'beaver';
/** The types a table is built for (js/features/traffic/type-config.js TYPE_BODIES). */
export const TABLE_TYPES = Object.freeze(['beaver', 'seaeagle']);
/** The file of a type's table (js/features/traffic/ferry-types-model.js tableFileOf names the same). */
export function tableFile(type = DEFAULT_TYPE) {
  return path.join(TRAFFIC_DIR, type === DEFAULT_TYPE ? 'ferry-routes.json' : 'ferry-routes-' + type + '.json');
}
export const TABLE_FILE = tableFile();
const PLANNER_ENTRY = 'js/features/traffic/ferry-model.js';
const PLANNER_CONFIG = 'js/features/traffic/config.js';
/** What a type other than the Beaver plans with besides: its own numbers laid over config.js. */
const TYPE_CONFIG = 'js/features/traffic/type-config.js';
const TYPES_MODEL = 'js/features/traffic/ferry-types-model.js';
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

/** The version a type's table built now would carry: a hash of everything its routes depend on. */
export function tableVersion(type = DEFAULT_TYPE) {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify(TABLE));
  const own = type === DEFAULT_TYPE ? [] : [TYPE_CONFIG, TYPES_MODEL];
  for (const file of [...CORE_FILES, PLANNER_CONFIG, ROUTES_MODEL, ...plannerFiles(), ...own]) {
    hash.update(file);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(GAME_DIR, file)));
    hash.update('\0');
  }
  if (type !== DEFAULT_TYPE) hash.update('type:' + type);
  return hash.digest('hex').slice(0, HASH_LENGTH);
}

/** A table as shipped (the Beaver's when no file is named), or null when there is none. */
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

/** The planner and the config a type plans with: config.js itself for the Beaver, type-config.js's for another. */
async function plannerModules(type = DEFAULT_TYPE) {
  const load = file => import(pathToFileURL(path.join(GAME_DIR, file)).href);
  const ferry = await load(PLANNER_ENTRY);
  const cfg = type === DEFAULT_TYPE ? await load(PLANNER_CONFIG) : (await load(TYPE_CONFIG)).typeConfig(type);
  const routes = await load(ROUTES_MODEL);
  const planner = heightAt => (type === DEFAULT_TYPE ? ferry.createFerryPlanner(heightAt, cfg) : load(TYPES_MODEL).then(m => m.createTypePlanner(heightAt, type)));
  return { ferry, cfg, routes, planner };
}

/** The docks of a table: home (its record, as the traffic plans with it) and the cabins near it. */
export async function tableDocks(type = DEFAULT_TYPE) {
  const { ferry, cfg } = await plannerModules(type);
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
async function buildPart(indexes, type) {
  const modules = await plannerModules(type);
  const { routes } = modules;
  const docks = await tableDocks(type);
  const planner = await modules.planner(loadWorld().heightAt);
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

function runPart(indexes, type) {
  return new Promise((resolve, reject) => {
    const args = [fileURLToPath(import.meta.url), '--part', indexes.join(','), '--type', type];
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    child.stdout.on('data', chunk => {
      text += chunk;
    });
    child.on('close', code => (code === 0 ? resolve(JSON.parse(text)) : reject(new Error('part failed: ' + code))));
  });
}

/** A type's table: { v, version, type (not the Beaver's), radiusM, minM, maxM, docks: [ids], routes: { from id: 'to
 *  index:km ...' } }. */
async function build(jobs, type) {
  const docks = await tableDocks(type);
  const pairs = docks.reduce((n, d, i) => n + endsOf(docks, i).length, 0);
  process.stderr.write(`${docks.length} docks, ${pairs} ordered pairs, ${jobs} processes\n`);
  const t0 = Date.now();
  const parts = await Promise.all(shareOut(docks, jobs).map(indexes => runPart(indexes, type)));
  const merged = Object.assign({}, ...parts);
  const routes = {};
  docks.forEach((d, i) => {
    routes[d.id] = merged[i];
  });
  process.stderr.write(`\n${Math.round((Date.now() - t0) / 1000)} s\n`);
  return Object.assign({ v: TABLE.V, version: tableVersion(type) }, type === DEFAULT_TYPE ? {} : { type }, {
    radiusM: TABLE.RADIUS_M, minM: TABLE.MIN_M, maxM: TABLE.MAX_M, docks: docks.map(d => d.id), routes,
  });
}

function formatTable(table) {
  const head = Object.assign({}, table, { docks: undefined, routes: undefined });
  const lines = Object.entries(table.routes).map(([id, entries]) => '    ' + JSON.stringify(id) + ': ' + JSON.stringify(entries));
  return '{\n' + Object.entries(head).filter(([, v]) => v !== undefined).map(([k, v]) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(v) + ',\n').join('')
    + '  "docks": ' + JSON.stringify(table.docks) + ',\n  "routes": {\n' + lines.join(',\n') + '\n  }\n}\n';
}

/** Says whether a type's table is current; -> true when it is. */
function check(type) {
  const file = tableFile(type);
  const name = path.basename(file);
  const table = readTable(file);
  const want = tableVersion(type);
  if (table && table.version === want) {
    console.log(name + ' is up to date (' + want + ')');
    return true;
  }
  const how = type === DEFAULT_TYPE ? '' : ' --type ' + type;
  console.log(`${name} is out of date (has ${table ? table.version : 'none'}, wants ${want}): run "node tools/gen-ferry-routes.mjs${how}"`);
  return false;
}

async function main(args) {
  const t = args.indexOf('--type');
  const type = t >= 0 ? args[t + 1] : DEFAULT_TYPE;
  if (!TABLE_TYPES.includes(type)) throw new Error('unknown type: ' + type);
  if (args[0] === '--part') {
    process.stdout.write(JSON.stringify(await buildPart(args[1].split(',').map(Number), type)));
    return;
  }
  if (args.includes('--check')) {
    if (!TABLE_TYPES.map(check).every(Boolean)) process.exitCode = 1;
    return;
  }
  const j = args.indexOf('-j');
  const jobs = j >= 0 ? Number(args[j + 1]) : os.cpus().length;
  const table = await build(Math.max(1, jobs), type);
  const file = tableFile(type);
  fs.writeFileSync(file, formatTable(table));
  console.log(`wrote ${path.relative(GAME_DIR, file)} (${table.version}, ${fs.statSync(file).size} bytes)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
