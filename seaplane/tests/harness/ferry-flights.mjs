#!/usr/bin/env node
// Coast Air's ferries flown for real (docs/ARCHITECTURE.md 4.26): every ordered pair of docks 1 to 25 km apart among
// home and the cabins within a radius of home, planned by the traffic service (planFerry, from the mooring) and flown
// by the traffic's pilot on the core's own flight model, no player about. One that goes round is given the way back
// from where it is, as the company does (company-wiring.js: every 15 s, six times at most).
//
//   node tests/harness/ferry-flights.mjs [--radius 12] [--shard 0/1] [--out file.json] [--pairs 'a:b;c:d']
//                                        [--type seaeagle] [--mass 2465] [--over '{"AUTOPILOT":{...}}']
//
// --type: the aircraft type (js/features/traffic/type-config.js: its body, its pilot's and its planner's numbers), the
// Beaver when left out; --mass: its mass in kg (the type's standard when left out); --over: numbers laid over the
// type's config for the pilot only (the plan is the service's, with the type's own numbers): to try a pilot's number.
//
// Prints a line per eight pairs and, at the end, the count of each result: ok (moored at the far dock),
// ok-after-goaround, goaround (never got back down), timeout, crash, noplan. Writes each pair's result to --out.
import fs from 'node:fs';
import { launchGame } from './game.mjs';

const BATCH = 8;
const RETRY_S = 15;
const RETRIES_MAX = 6;
const ROUTE_MIN_M = 1000;
const ROUTE_MAX_M = 25000;

function parseArgs(argv) {
  const o = { radiusKm: 12, shard: 0, shards: 1, out: null, pairs: null, type: 'beaver', massKg: null, over: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--radius') o.radiusKm = Number(argv[++i]);
    else if (argv[i] === '--shard') [o.shard, o.shards] = argv[++i].split('/').map(Number);
    else if (argv[i] === '--out') o.out = argv[++i];
    else if (argv[i] === '--pairs') o.pairs = argv[++i].split(';').map(p => p.split(':'));
    else if (argv[i] === '--type') o.type = argv[++i];
    else if (argv[i] === '--mass') o.massKg = Number(argv[++i]);
    else if (argv[i] === '--over') o.over = JSON.parse(argv[++i]);
  }
  return o;
}

/** In the page: the ordered pairs of docks within radiusM of home, 1 to 25 km apart ([from id, to id, km]). */
async function listPairs(game, o) {
  return game.evaluate(async ([radiusM, minM, maxM]) => {
    const sim = window.SeaplaneSim;
    const recs = await sim.world.cabinsWithin(sim.world.home.x, sim.world.home.z, radiusM);
    window.__ferryRecs = new Map(recs.map(r => [r.id, r]));
    const all = [{ id: 'home', berthX: sim.world.home.x, berthZ: sim.world.home.z }].concat(recs);
    const out = [];
    for (const a of all) {
      for (const b of all) {
        const m = Math.hypot(a.berthX - b.berthX, a.berthZ - b.berthZ);
        if (a !== b && m >= minM && m <= maxM) out.push([a.id, b.id, m / 1000]);
      }
    }
    return out;
  }, [o.radiusKm * 1000, ROUTE_MIN_M, ROUTE_MAX_M]);
}

/** In the page: plans and flies each pair of the batch; -> [{ a, b, km, planMs, kind, routeKm, cruise, s, result, ... }]. */
async function flyBatch(game, batch, o) {
  return game.evaluate(async ([batch, retryS, retriesMax, type, massKg, over]) => {
    const sim = window.SeaplaneSim;
    const traffic = sim.service('traffic');
    const { configWith, typeBody, typeConfig } = await import('/seaplane/js/features/traffic/type-config.js');
    const CFG = over ? configWith(typeConfig(type), over) : typeConfig(type);
    const kind = typeBody(type);
    const { createTrafficPilot, stepTrafficPilot } = await import('/seaplane/js/features/traffic/pilot-model.js');
    const { createFlight, readFlight } = await import('/seaplane/js/features/traffic/flight-model.js');
    const rec = id => (id === 'home' ? 'home' : window.__ferryRecs.get(id));
    const out = [];
    for (const [a, b, km] of batch) {
      const t0 = performance.now();
      const plan = traffic.planFerry({ from: rec(a), to: rec(b), start: { kind: 'moored', waitS: 0 }, type });
      const r = { a, b, km, planMs: Math.round(performance.now() - t0), kind: plan ? plan.kind : null };
      out.push(r);
      if (!plan) continue;
      let len = 0;
      let prev = plan.place;
      for (const q of plan.route) {
        len += Math.hypot(q.x - prev.x, q.z - prev.z);
        prev = q;
      }
      r.routeKm = +(len / 1000).toFixed(2);
      r.cruise = Math.round(plan.cruiseHeightM);
      const body = sim.world.createAircraftBody(Object.assign({ massKg: massKg || kind.massKg, airframe: kind.airframe }, kind.fit));
      let time = 1000;
      body.placeOnWater({ x: plan.place.x, z: plan.place.z }, plan.place.headingDeg, time);
      body.setEngine(false);
      let crashed = null;
      body.onCrash(reason => {
        crashed = reason;
      });
      let tp = createTrafficPilot(plan);
      const f = createFlight();
      const limitS = 400 + len / 40 + 900;
      let s = 0;
      let nextTryS = 0;
      let retries = 0;
      let wentAround = false;
      let maxH = 0;
      while (s < limitS && !crashed) {
        const dt = body.state.onWater ? 1 / 120 : 1 / 30;
        readFlight(body.state, f);
        const c = stepTrafficPilot(tp, f, null, sim.world.heightAt, dt, CFG);
        body.command(c, dt);
        body.setTrim(c.trim);
        body.setEngine(tp.targets.engine);
        body.setClock(time);
        body.step(dt);
        time += dt;
        s += dt;
        maxH = Math.max(maxH, f.heightM);
        if (tp.pilot.wentAround && !wentAround) {
          // where it gave the landing up: metres along the landing's line from the touchdown point, off it, its height and speed
          const w = (tp.pilot.plan.runway) || plan.arrival.runway;
          const h = w.headingDeg * Math.PI / 180;
          const dx = f.x - w.x;
          const dz = f.z - w.z;
          r.wentAroundAt = {
            alongM: Math.round(dx * Math.sin(h) - dz * Math.cos(h)), offM: Math.round(dx * Math.cos(h) + dz * Math.sin(h)),
            heightM: Math.round(f.heightM), kt: Math.round(f.kt), s: Math.round(s),
          };
        }
        if (tp.pilot.wentAround) wentAround = true;
        if (tp.pilot.plan.kind === 'arrive' && tp.pilot.phase === 'moored') break;
        if (tp.pilot.plan.kind === 'pass' && tp.pilot.phase === 'cruise' && s >= nextTryS) {
          nextTryS = s + retryS;
          if (++retries > retriesMax) break;
          const again = traffic.planFerry({
            from: rec(a), to: rec(b),
            start: { kind: 'air', x: f.x, z: f.z, headingDeg: f.trackDeg, heightM: f.heightM }, type,
          });
          if (again) tp = createTrafficPilot(again);
        }
      }
      const moored = tp.pilot.plan.kind === 'arrive' && tp.pilot.phase === 'moored';
      r.s = Math.round(s);
      r.maxH = Math.round(maxH);
      r.result = crashed ? 'crash' : moored ? (wentAround ? 'ok-after-goaround' : 'ok') : wentAround ? 'goaround' : 'timeout';
      if (crashed) r.crash = crashed;
      if (r.result !== 'ok') r.at = [Math.round(body.state.pos.x), Math.round(body.state.pos.z), Math.round(body.state.pos.y)];
    }
    return out;
  }, [batch, RETRY_S, RETRIES_MAX, o.type, o.massKg, o.over]);
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const game = await launchGame({ storage: { 'ff.set.traffic': '"rare"' } });
  try {
    await game.startTask('career', { seed: 7 });
    let pairs = await listPairs(game, o);
    if (o.pairs) pairs = pairs.filter(p => o.pairs.some(q => q[0] === p[0] && q[1] === p[1]));
    pairs = pairs.filter((p, i) => i % o.shards === o.shard);
    const results = [];
    const t0 = Date.now();
    for (let i = 0; i < pairs.length; i += BATCH) {
      results.push(...await flyBatch(game, pairs.slice(i, i + BATCH), o));
      const ok = results.filter(r => r.result === 'ok').length;
      console.error(`${results.length}/${pairs.length} ok ${ok} ${Math.round((Date.now() - t0) / 1000)} s`);
    }
    if (o.out) fs.writeFileSync(o.out, JSON.stringify(results));
    const by = {};
    for (const r of results) {
      const k = r.kind ? r.result : 'noplan';
      by[k] = (by[k] || 0) + 1;
    }
    console.log(JSON.stringify(by));
  } finally {
    await game.close();
  }
}

main();
