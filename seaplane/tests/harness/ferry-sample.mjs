#!/usr/bin/env node
// The ferries of a type planned for every pair of docks near home, and the fixed sample of the hardest of them
// (docs/ARCHITECTURE.md 4.26, "Checked by real flights"): node, the game's own terrain and planner, no browser.
//
//   node tests/harness/ferry-sample.mjs --type seaeagle [--radius 12] [-j 3] --out plans.json
//       plans every ordered pair 1 to 25 km apart among home and the cabins within the radius (km) with the type's
//       numbers (js/features/traffic/type-config.js) and writes [{ a, b, km, planned, routeKm, cruiseM, peakM, awayDeg,
//       shape }] (km berth to berth; routeKm from the mooring to the start of the final; peakM the highest ground on
//       the straight line; awayDeg how far the take-off points away from the other dock)
//   node tests/harness/ferry-sample.mjs --pick plans.json [--other plans-of-the-other-type.json]
//       prints the sample for tests/harness/ferry-flights.mjs --pairs: 18 short hops (under 2.5 km, the longest ways
//       first), 18 over the highest ground, 18 of the longest detours, 14 taking off more than 135 degrees away from
//       the other dock, 8 each with climbing turns, a longer climb-out, descending turns and a longer line-up; with
//       --other, the pairs that only this type flies come first in each group
//   node tests/harness/ferry-sample.mjs --compare a.json b.json
//       how many pairs each plans, both, only one; the ways' lengths side by side
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cabinsNearHome, loadWorld } from '../../tools/gen-ferry-routes.mjs';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TRAFFIC = path.join(GAME_DIR, 'js', 'features', 'traffic');
const MIN_M = 1000;
const MAX_M = 25000;
const CALM = { x: 0, z: 0 };
const GROUPS = [
  { name: 'short', n: 18, filter: p => p.km < 2.5, by: p => -p.routeKm },
  { name: 'ridge', n: 18, filter: () => true, by: p => -p.peakM },
  { name: 'detour', n: 18, filter: () => true, by: p => -p.routeKm / p.km },
  { name: 'away', n: 14, filter: p => p.awayDeg > 135, by: p => -p.awayDeg },
  { name: 'climbTurns', n: 8, filter: p => p.shape.climb > 0, by: p => -p.shape.climb },
  { name: 'climbOut', n: 8, filter: p => p.shape.outM > 0, by: p => -p.shape.outM },
  { name: 'descentTurns', n: 8, filter: p => p.shape.descent > 0, by: p => -p.shape.descent },
  { name: 'lineUp', n: 8, filter: p => p.shape.lineUpM > 300, by: p => -p.shape.lineUpM },
];

const mod = file => import(pathToFileURL(path.join(TRAFFIC, file)).href);

function parseArgs(argv) {
  const o = { type: 'beaver', radiusKm: 12, jobs: 3, out: null, pick: null, other: null, compare: null, part: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--type') o.type = argv[++i];
    else if (argv[i] === '--radius') o.radiusKm = Number(argv[++i]);
    else if (argv[i] === '-j') o.jobs = Number(argv[++i]);
    else if (argv[i] === '--out') o.out = argv[++i];
    else if (argv[i] === '--pick') o.pick = argv[++i];
    else if (argv[i] === '--other') o.other = argv[++i];
    else if (argv[i] === '--compare') o.compare = [argv[++i], argv[++i]];
    else if (argv[i] === '--part') o.part = argv[++i].split('/').map(Number);
  }
  return o;
}

async function docksWithin(radiusKm, cfg) {
  const { homeDockRecord } = await mod('ferry-model.js');
  return [homeDockRecord(loadWorld().home, cfg)].concat(cabinsNearHome(radiusKm * 1000));
}

function angleBetween(aDeg, bDeg) {
  return Math.abs(((aDeg - bDeg + 540) % 360) - 180);
}

function peakBetween(heightAt, a, b) {
  const m = Math.hypot(b.berthX - a.berthX, b.berthZ - a.berthZ);
  let peak = 0;
  for (let d = 0; d <= m; d += 100) peak = Math.max(peak, heightAt(a.berthX + (b.berthX - a.berthX) * d / m, a.berthZ + (b.berthZ - a.berthZ) * d / m));
  return Math.round(peak);
}

function lengthFrom(place, route) {
  let m = 0;
  let last = place;
  for (const q of route) {
    m += Math.hypot(q.x - last.x, q.z - last.z);
    last = q;
  }
  return m;
}

/** In a child process: the pairs whose first dock's index is i (mod n). */
async function planPart(o) {
  const { typeConfig } = await mod('type-config.js');
  const { createTypePlanner } = await mod('ferry-types-model.js');
  const cfg = typeConfig(o.type);
  const { heightAt } = loadWorld();
  const docks = await docksWithin(o.radiusKm, cfg);
  const planner = createTypePlanner(heightAt, o.type);
  const [part, parts] = o.part;
  const out = [];
  docks.forEach((a, i) => {
    if (i % parts !== part) return;
    for (const b of docks) {
      const m = Math.hypot(a.berthX - b.berthX, a.berthZ - b.berthZ);
      if (a === b || m < MIN_M || m > MAX_M) continue;
      const plan = planner.plan(a, b, { kind: 'moored', waitS: 0 }, CALM);
      const r = { a: a.id, b: b.id, km: +(m / 1000).toFixed(3), planned: !!plan, peakM: peakBetween(heightAt, a, b) };
      if (plan) {
        const toward = Math.atan2(b.berthX - a.berthX, -(b.berthZ - a.berthZ)) * 180 / Math.PI;
        Object.assign(r, {
          routeKm: +(lengthFrom(plan.place, plan.route) / 1000).toFixed(2), cruiseM: Math.round(plan.cruiseHeightM),
          awayDeg: Math.round(angleBetween(plan.runway.headingDeg, toward)), shape: plan.shape,
        });
      }
      out.push(r);
    }
    process.stderr.write('.');
  });
  return out;
}

function runPart(o, part) {
  return new Promise((resolve, reject) => {
    const args = [fileURLToPath(import.meta.url), '--type', o.type, '--radius', String(o.radiusKm), '--part', part + '/' + o.jobs];
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    child.stdout.on('data', chunk => {
      text += chunk;
    });
    child.on('close', code => (code === 0 ? resolve(JSON.parse(text)) : reject(new Error('part failed: ' + code))));
  });
}

async function planAll(o) {
  const parts = await Promise.all(Array.from({ length: o.jobs }, (_, i) => runPart(o, i)));
  const all = parts.flat().sort((p, q) => (p.a + '>' + p.b < q.a + '>' + q.b ? -1 : 1));
  fs.writeFileSync(o.out, JSON.stringify(all));
  const planned = all.filter(p => p.planned);
  console.log(`\n${o.type}: ${all.length} pairs, ${planned.length} planned`);
}

const key = p => p.a + ':' + p.b;

/** The sample: each group's hardest pairs not taken by a group before; `first` (a set of keys) before the others. */
export function pickSample(plans, first) {
  const taken = new Set();
  const out = [];
  for (const group of GROUPS) {
    const pool = plans.filter(p => p.planned && group.filter(p) && !taken.has(key(p)))
      .sort((p, q) => (first.has(key(q)) - first.has(key(p))) || group.by(p) - group.by(q) || (key(p) < key(q) ? -1 : 1));
    for (const p of pool.slice(0, group.n)) {
      taken.add(key(p));
      out.push({ group: group.name, pair: key(p) });
    }
  }
  return out;
}

function pick(o) {
  const plans = JSON.parse(fs.readFileSync(o.pick, 'utf8'));
  const other = o.other ? JSON.parse(fs.readFileSync(o.other, 'utf8')) : [];
  const otherPlanned = new Set(other.filter(p => p.planned).map(key));
  const first = new Set(o.other ? plans.filter(p => p.planned && !otherPlanned.has(key(p))).map(key) : []);
  const sample = pickSample(plans, first);
  const count = {};
  for (const s of sample) count[s.group] = (count[s.group] || 0) + 1;
  console.error(JSON.stringify(count), 'only this type:', sample.filter(s => first.has(s.pair)).length);
  console.log(sample.map(s => s.pair).join(';'));
}

function compare(o) {
  const [a, b] = o.compare.map(file => new Map(JSON.parse(fs.readFileSync(file, 'utf8')).map(p => [key(p), p])));
  let both = 0;
  let onlyA = 0;
  let onlyB = 0;
  let neither = 0;
  const ratios = [];
  for (const [k, p] of a) {
    const q = b.get(k);
    if (p.planned && q && q.planned) {
      both++;
      ratios.push(q.routeKm / p.routeKm);
    } else if (p.planned) onlyA++;
    else if (q && q.planned) onlyB++;
    else neither++;
  }
  ratios.sort((x, y) => x - y);
  const at = share => ratios[Math.min(ratios.length - 1, Math.floor(share * ratios.length))];
  console.log(JSON.stringify({
    pairs: a.size, both, onlyFirst: onlyA, onlySecond: onlyB, neither,
    secondOverFirstKm: { p10: +at(0.1).toFixed(2), median: +at(0.5).toFixed(2), p90: +at(0.9).toFixed(2), max: +ratios[ratios.length - 1].toFixed(2) },
  }));
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.part) process.stdout.write(JSON.stringify(await planPart(o)));
  else if (o.pick) pick(o);
  else if (o.compare) compare(o);
  else await planAll(o);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
