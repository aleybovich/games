// The tables of Coast Air's routes shipped with the game (js/features/traffic/ferry-routes.json for the Beaver and
// ferry-routes-seaeagle.json for the Sea Eagle, built by tools/gen-ferry-routes.mjs): current with the planner and the
// world, well formed, and their routes the planner's own, each type's with its own numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TABLE, TABLE_TYPES, cabinsNearHome, endsOf, loadWorld, plannerFiles, readTable, tableDocks, tableFile, tableVersion,
} from '../../tools/gen-ferry-routes.mjs';
import * as CFG from '../../js/features/traffic/config.js';
import { createFerryPlanner } from '../../js/features/traffic/ferry-model.js';
import { readRouteTable, routeKm, tableRoute } from '../../js/features/traffic/ferry-routes-model.js';
import { createTypePlanner, dockTakesType, tableFileOf } from '../../js/features/traffic/ferry-types-model.js';
import { TYPE_BODIES } from '../../js/features/traffic/type-config.js';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TOOL = path.join(GAME_DIR, 'tools', 'gen-ferry-routes.mjs');

test('the route table is up to date (run "node tools/gen-ferry-routes.mjs" if this fails)', () => {
  const run = spawnSync(process.execPath, [TOOL, '--check'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test('the version covers the planner\'s files and changes with them', () => {
  const files = plannerFiles();
  for (const file of ['js/features/traffic/ferry-model.js', 'js/features/traffic/ferry-geo-model.js',
    'js/features/traffic/ferry-path-model.js', 'js/features/traffic/ferry-docks-model.js']) {
    assert.ok(files.includes(file), file);
  }
  assert.match(tableVersion(), /^[0-9a-f]{12}$/);
  assert.equal(tableVersion(), tableVersion(), 'the same files, the same version');
});

test('the table holds home and every cabin within its radius, and only pairs 1 to 25 km apart', async () => {
  const json = readTable();
  assert.ok(json, 'there is a table');
  const docks = await tableDocks();
  assert.deepEqual(json.docks, docks.map(d => d.id));
  assert.equal(json.docks[0], 'home');
  assert.equal(json.docks.length, cabinsNearHome().length + 1);
  assert.deepEqual([json.v, json.radiusM, json.minM, json.maxM], [TABLE.V, TABLE.RADIUS_M, TABLE.MIN_M, TABLE.MAX_M]);
  const table = readRouteTable(json);
  let routes = 0;
  docks.forEach((a, i) => {
    const ends = new Set(endsOf(docks, i));
    for (const entry of json.routes[a.id] ? json.routes[a.id].split(' ') : []) {
      const [j, km] = entry.split(':').map(Number);
      assert.ok(ends.has(j), `${a.id} to ${json.docks[j]} is a route the company may fly`);
      assert.ok(km > 0 && km === routeKm(km), `${a.id}: ${entry}`);
      assert.equal(tableRoute(table, a.id, json.docks[j]), km);
      routes++;
    }
  });
  assert.ok(routes > 1000, 'routes: ' + routes);
});

test('the table\'s routes are the planner\'s own: some pairs worked out again', async () => {
  const json = readTable();
  const table = readRouteTable(json);
  const docks = await tableDocks();
  const planner = createFerryPlanner(loadWorld().heightAt, CFG);
  // home and its nearest docks both ways, and a far pair: the same km, or none
  const pairs = [[0, 1], [1, 0], [0, 2], [2, 0], [3, 1]];
  const far = endsOf(docks, docks.length - 1);
  pairs.push([docks.length - 1, far[far.length - 1]]);
  for (const [i, j] of pairs) {
    if (!endsOf(docks, i).includes(j)) continue;
    const route = planner.route(docks[i], docks[j]);
    assert.equal(tableRoute(table, docks[i].id, docks[j].id), route ? routeKm(route.km) : null, `${docks[i].id} to ${docks[j].id}`);
  }
});

/* ---------- a table for each type ---------- */

const SEA_EAGLE = 'seaeagle';

test('each type the traffic can fly has a table of its own, with a version of its own', () => {
  assert.deepEqual([...TABLE_TYPES].sort(), Object.keys(TYPE_BODIES).sort());
  const versions = TABLE_TYPES.map(type => tableVersion(type));
  assert.equal(new Set(versions).size, TABLE_TYPES.length, 'no two types share a version');
  for (const type of TABLE_TYPES) {
    assert.equal(path.basename(tableFile(type)), tableFileOf(type), 'the tool and the game name the same file');
    const json = readTable(tableFile(type));
    assert.ok(json, 'there is a table for ' + type);
    assert.equal(json.version, tableVersion(type), type);
  }
});

test('the Sea Eagle\'s table has the Beaver\'s docks and its own routes, each one a pair the company may fly', async () => {
  const beaver = readTable();
  const json = readTable(tableFile(SEA_EAGLE));
  const docks = await tableDocks(SEA_EAGLE);
  assert.deepEqual(json.docks, beaver.docks, 'the same docks in the same order');
  assert.deepEqual(json.docks, docks.map(d => d.id));
  assert.deepEqual([json.v, json.radiusM, json.minM, json.maxM], [TABLE.V, TABLE.RADIUS_M, TABLE.MIN_M, TABLE.MAX_M]);
  const table = readRouteTable(json);
  let routes = 0;
  let differ = 0;
  const other = readRouteTable(beaver);
  docks.forEach((a, i) => {
    const ends = new Set(endsOf(docks, i));
    for (const j of ends) if (tableRoute(table, a.id, json.docks[j]) !== tableRoute(other, a.id, json.docks[j])) differ++;
    for (const entry of json.routes[a.id] ? json.routes[a.id].split(' ') : []) {
      const [j, km] = entry.split(':').map(Number);
      assert.ok(ends.has(j), `${a.id} to ${json.docks[j]} is a route the company may fly`);
      assert.ok(km > 0 && km === routeKm(km), `${a.id}: ${entry}`);
      routes++;
    }
  });
  assert.ok(routes > 1000, 'routes: ' + routes);
  assert.ok(differ > 100, 'the two types do not fly the same table: ' + differ + ' pairs differ');
});

test('the Sea Eagle\'s routes are its own planner\'s: some pairs worked out again, and none at a dock that does not take it', async () => {
  const json = readTable(tableFile(SEA_EAGLE));
  const table = readRouteTable(json);
  const docks = await tableDocks(SEA_EAGLE);
  const heightAt = loadWorld().heightAt;
  const planner = createTypePlanner(heightAt, SEA_EAGLE);
  for (const [i, j] of [[0, 1], [1, 0], [0, 2], [2, 0], [3, 1]]) {
    if (!endsOf(docks, i).includes(j)) continue;
    const route = planner.route(docks[i], docks[j]);
    assert.equal(tableRoute(table, docks[i].id, docks[j].id), route ? routeKm(route.km) : null, `${docks[i].id} to ${docks[j].id}`);
  }
  docks.forEach((dock, i) => {
    if (dockTakesType(heightAt, dock, SEA_EAGLE)) return;
    assert.equal(json.routes[dock.id] || '', '', 'no route from ' + dock.id);
    for (const j of endsOf(docks, i)) assert.equal(tableRoute(table, docks[j].id, dock.id), null, 'no route to ' + dock.id);
  });
});
