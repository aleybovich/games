#!/usr/bin/env node
// Flies a sample of Coast Air's routes whole, as the ferries' worker flies a captain's leg (docs/ARCHITECTURE.md 4.26,
// *Whole flights*; js/features/traffic/leg-flight-model.js): the pairs of an aircraft type's route table that have a
// ferry both ways, every n-th of them, planned in a calm from the mooring with that type's planner and flown by the
// traffic's pilot with that type's body and numbers on the core's flight model, in node. Prints how many moored, went round, crashed or ran out of time, how long the flights took beside their cruise
// (the fit the balance simulation uses: tests/unit/helpers/work-economy.js), and what a flight costs to work out.
//
//   node tools/measure-leg-flights.mjs [--every 25] [--shard 0/1] [--type beaver] [--out file.json]
//   node tools/measure-leg-flights.mjs --join a.json b.json ...     the summary of several shards' files
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readTable, tableDocks, tableFile } from './gen-ferry-routes.mjs';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = file => import(pathToFileURL(path.join(GAME_DIR, file)).href);

function parseArgs(argv) {
  const o = { every: 25, shard: 0, shards: 1, type: 'beaver', out: null, join: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--every') o.every = Number(argv[++i]);
    else if (argv[i] === '--shard') [o.shard, o.shards] = argv[++i].split('/').map(Number);
    else if (argv[i] === '--type') o.type = argv[++i];
    else if (argv[i] === '--out') o.out = argv[++i];
    else if (argv[i] === '--join') o.join = argv.slice(i + 1);
  }
  return o;
}

/** The table's ordered pairs with a ferry both ways: [from index, to index, km]. */
function bothWays(table) {
  const km = new Map();
  table.docks.forEach((id, i) => {
    for (const entry of table.routes[id] ? table.routes[id].split(' ') : []) {
      const [j, k] = entry.split(':').map(Number);
      km.set(i + '>' + j, k);
    }
  });
  const out = [];
  for (const [key, k] of km) {
    const [i, j] = key.split('>').map(Number);
    if (km.has(j + '>' + i)) out.push([i, j, k]);
  }
  return out;
}

function quantile(sorted, q) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : NaN;
}

/** The least-squares line y = a + b x. */
function fitLine(points) {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p[0], 0) / n;
  const my = points.reduce((s, p) => s + p[1], 0) / n;
  const b = points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / points.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  return { a: my - b * mx, b };
}

function summary(rows) {
  const by = {};
  for (const r of rows) by[r.result] = (by[r.result] || 0) + 1;
  const ok = rows.filter(r => r.result === 'ok');
  const sorted = key => ok.map(r => r[key]).sort((a, b) => a - b);
  const line = fitLine(ok.map(r => [r.km, r.s]));
  const part = key => ({ median: quantile(sorted(key), 0.5), p90: quantile(sorted(key), 0.9), max: quantile(sorted(key), 1) });
  return {
    flights: rows.length, results: by,
    seconds: part('s'), taxiOutS: part('outS'), airS: part('airborneS'), taxiInS: part('inS'),
    fit: { baseS: +line.a.toFixed(1), perKmS: +line.b.toFixed(2) },
    planMs: part('planMs'), flyMs: part('flyMs'), trackPoints: part('points'),
  };
}

async function fly(o) {
  const { loadFlightCore } = await load('tests/unit/helpers/flight-core.js');
  const { typeConfig, typeId } = await load('js/features/traffic/type-config.js');
  const { createTypePlanner } = await load('js/features/traffic/ferry-types-model.js');
  const { flyLeg } = await load('js/features/traffic/leg-flight-model.js');
  const { TRACK_STRIDE } = await load('js/features/traffic/leg-flight-config.js');
  const core = loadFlightCore();
  const type = typeId(o.type);
  const CFG = typeConfig(type);
  const docks = await tableDocks(type);
  const planner = createTypePlanner(core.heightAt, type);
  const pairs = bothWays(readTable(tableFile(type))).filter((p, n) => n % o.every === 0).filter((p, n) => n % o.shards === o.shard);
  const rows = [];
  for (const [i, j, km] of pairs) {
    let t0 = performance.now();
    const plan = planner.plan(docks[i], docks[j], { kind: 'moored', waitS: 0 }, { x: 0, z: 0 });
    const row = { from: docks[i].id, to: docks[j].id, km, planMs: Math.round(performance.now() - t0) };
    rows.push(row);
    if (!plan) {
      row.result = 'noplan';
      continue;
    }
    t0 = performance.now();
    const flight = flyLeg(plan, core, CFG, type);
    row.flyMs = Math.round(performance.now() - t0);
    row.result = flight.ok ? 'ok' : flight.reason;
    row.s = flight.s;
    if (!flight.ok) {
      row.detail = flight.detail;
      continue;
    }
    Object.assign(row, {
      outS: flight.airS, airborneS: +(flight.waterS - flight.airS).toFixed(2), inS: +(flight.s - flight.waterS).toFixed(2),
      points: flight.track.length / TRACK_STRIDE,
    });
    if (rows.length % 20 === 0) process.stderr.write(rows.length + '/' + pairs.length + '\n');
  }
  return rows;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const rows = o.join ? o.join.flatMap(file => JSON.parse(fs.readFileSync(file, 'utf8'))) : await fly(o);
  if (o.out) fs.writeFileSync(o.out, JSON.stringify(rows));
  console.log(JSON.stringify(summary(rows), null, 1));
  for (const r of rows) if (r.result !== 'ok') console.log(JSON.stringify(r));
}

main();
