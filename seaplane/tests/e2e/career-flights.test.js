// Work mode, Coast Air's legs as whole flights in the running game (PLAN row 64, ARCHITECTURE 4.18.4 and 4.26): each
// leg is flown ahead of time by the traffic's pilot on the core's flight model in the traffic's worker, and the
// captain follows that flight on played time. The same journey and the same played time give the same legs and the
// same money with a quick worker, a slow one and none at all (the page then flies the same flights a few milliseconds
// at a time), whatever the steps the played time comes in; the nav map and the world show a captain's aircraft where
// its flight's track puts it: in the air on its way, coming in to land near the player, paid when it has moored.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
const SETTLE_S = 2.5;
const FOSSLI = '1,-1';
const CROWBERRY = '-3,-1';
/** The docks found before the game starts (the nearest to home, ferry-routes.json). */
const SITES = [CROWBERRY, FOSSLI, '2,0', '0,-4', '-2,-5', '3,2', '3,-2', '2,-4'];
/** Played for this long in each run's own steps, then on in steps of a second, the worker waited for, to END_S. */
const PLAYED_S = 2400;
const END_S = 2760;

function sitesSave(ids) {
  const sites = {};
  ids.forEach((id, i) => {
    sites[id] = { discovered: true, discoveredAt: 1000 + i };
  });
  return JSON.stringify({ v: 1, sites });
}

/** Before the game loads: every answer of a worker comes this much later (a slow device). */
function slowWorker(lateMs) {
  const Real = window.Worker;
  window.Worker = class extends Real {
    set onmessage(handler) {
      super.onmessage = event => setTimeout(() => handler(event), lateMs);
    }
  };
}

/** Before the game loads: a browser with no workers. */
function noWorker() {
  delete window.Worker;
  window.Worker = undefined;
}

/** Page side: window.coastAir = { idle(), play(stepS, maxS, done) } and the deliveries told (tests/e2e/career-company.test.js). */
function tools() {
  const sim = window.SeaplaneSim;
  const idle = async () => {
    const service = sim.service('traffic');
    for (let i = 0; i < 2400 && service.ferryStats().pending > 0; i++) await new Promise(resolve => setTimeout(resolve, 25));
  };
  const play = async (stepS, maxS, done) => {
    let s = 0;
    for (; s < maxS && !done(); s += stepS) {
      sim.debug.advance(stepS);
      await idle();
    }
    return s;
  };
  window.coastAir = { idle, play, delivered: [] };
  sim.on('company:delivered', e => window.coastAir.delivered.push([e.captainId, e.job.id, e.atS, e.shareUsd]));
}

/** A game in the work journey of seed 7 with `captains` captains (Beavers), at rest at home. before: an init script. */
async function coastAir(captains, storage, before, arg) {
  const game = await launchGame({ size: DESKTOP, boot: false, storage: Object.assign({ 'ff.career': sitesSave(SITES) }, storage) });
  try {
    if (before) await game.context.addInitScript(before, arg);
    await game.boot();
    await game.evaluate(tools);
    await game.startTask('career', { seed: 7 });
    await game.advance(SETTLE_S);
    const assigned = await game.evaluate(async count => {
      const career = window.SeaplaneSim.service('career');
      await career.whenLoaded();
      for (const dock of career.companyDocks()) await career.board(dock.id);
      career.earn(200000, 'test');
      for (let i = 0; i < count; i++) career.buy('beaver');
      return career.freeAircraft().slice(0, count).map(a => career.assign(a.id));
    }, captains);
    assert.deepEqual(assigned, new Array(captains).fill(null), 'assigned');
    return game;
  } catch (err) {
    await game.close();
    throw err;
  }
}

/** Plays PLAYED_S in steps of stepS (the worker waited for after each step, or not at all), then to END_S; what came of it. */
function journey([stepS, waits, playedS, endS]) {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const startS = career.company().clockS;
  const run = async () => {
    const t0 = performance.now();
    for (let s = 0; s < playedS; s += stepS) {
      sim.debug.advance(stepS);
      if (waits) await window.coastAir.idle();
      else await new Promise(resolve => setTimeout(resolve, 5));
    }
    const behind = { jobs: career.company().jobs, legs: career.company().captains.map(c => c.legs) };
    // on in steps of a second with the flights waited for: every choice still due is made, each for its own time
    while (career.company().clockS - startS < endS - 0.5) {
      sim.debug.advance(1);
      await window.coastAir.idle();
    }
    const company = career.company();
    return {
      behind, clockS: company.clockS - startS, jobs: company.jobs, earnedUsd: company.earnedUsd, money: career.money(),
      claims: company.claims.ids.slice().sort(),
      captains: company.captains.map(c => ({
        id: c.id, name: c.name, dock: c.dock.id, legs: c.legs, jobs: c.jobs, grossUsd: c.grossUsd, shareUsd: c.shareUsd,
        waitUntilS: c.waitUntilS - startS, leg: c.leg && Object.assign({}, c.leg, { startS: c.leg.startS - startS,
          deliveredS: c.leg.deliveredS == null ? null : c.leg.deliveredS - startS }),
      })),
      delivered: window.coastAir.delivered.map(([id, job, atS, share]) => [id, job, atS - startS, share]),
      stats: sim.service('traffic').ferryStats(), realMs: Math.round(performance.now() - t0),
    };
  };
  return run();
}

/** Times to the millisecond (the start of each run's clock differs in its last digits). */
function rounded(value) {
  return JSON.parse(JSON.stringify(value, (key, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));
}

test('the same journey gives the same legs and the same money with a quick worker, a slow one and none, in any steps', async () => {
  const runs = [
    { name: 'the worker, steps of 1 s', before: null, args: [1, true] },
    { name: 'a worker 400 ms late, steps of 30 s not waited for', before: slowWorker, arg: 400, args: [30, false] },
    { name: 'no worker, steps of 10 s not waited for', before: noWorker, args: [10, false] },
  ];
  const results = await Promise.all(runs.map(async run => {
    const game = await coastAir(3, {}, run.before, run.arg);
    try {
      const out = await game.evaluate(journey, [...run.args, PLAYED_S, END_S]);
      game.assertNoErrors();
      return out;
    } finally {
      await game.close();
    }
  }));
  const [base, slow, none] = results;
  assert.equal(base.stats.worker, true);
  assert.equal(slow.stats.worker, true);
  assert.equal(none.stats.worker, false, 'flown on the page');
  assert.ok(base.jobs >= 4, 'three captains at work for 46 minutes: ' + base.jobs + ' jobs');
  assert.ok(base.stats.flights.flown >= 6, 'whole flights flown: ' + JSON.stringify(base.stats.flights));
  for (const captain of base.captains) assert.ok(captain.legs >= 2, captain.name + ' flew: ' + captain.legs);
  const same = out => rounded({ jobs: out.jobs, earnedUsd: out.earnedUsd, money: out.money, captains: out.captains, delivered: out.delivered, claims: out.claims });
  runs.forEach((run, i) => {
    if (!i) return;
    assert.ok(Math.abs(results[i].clockS - base.clockS) < 0.05, run.name + ': the same played time');
    assert.deepEqual(same(results[i]), same(base), run.name + ': the same legs, deliveries and money');
  });
  assert.ok(slow.behind.jobs <= base.jobs, 'the slow worker\'s captains were not ahead: ' + JSON.stringify(slow.behind));
  console.log('career-flights: runs', JSON.stringify(results.map((r, i) => ({ run: runs[i].name, jobs: r.jobs, usd: r.earnedUsd, behind: r.behind, flights: r.stats.flights, realMs: r.realMs }))));
});

test('away from the player a captain\'s aircraft is on the map where its flight is; near, it comes into the world there and is paid when it moors', async () => {
  // Crowberry Narrows and Fossli found; the player waits on the bay off Fossli Landing, far from home
  const game = await coastAir(1, { 'ff.set.traffic': '"rare"', 'ff.career': sitesSave([CROWBERRY, FOSSLI]) });
  try {
    const out = await game.evaluate(async fossliId => {
      const sim = window.SeaplaneSim;
      const career = sim.service('career');
      const service = sim.service('traffic');
      const docks = career.companyDocks();
      const fossli = docks.find(d => d.id === fossliId);
      // open water (deep for 300 m around): 7 km or more from every dock found, so nothing of the company is in the
      // world (beyond its HIDE_M); and 500 to 900 m off Fossli Landing, as far from the line of the leg as can be
      const heightAt = new Function(sim.world.terrainSource() + 'return terrainHeight;')();
      const deep = (x, z) => [[0, 0], [300, 0], [-300, 0], [0, 300], [0, -300], [200, 200], [-200, -200], [200, -200], [-200, 200]]
        .every(([dx, dz]) => heightAt(x + dx, z + dz) < -4);
      const water = [];
      for (let x = -14000; x <= 14000; x += 200) for (let z = -14000; z <= 14000; z += 200) if (deep(x, z)) water.push({ x, z });
      const from = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
      const away = water.filter(p => docks.every(d => from(p, d) > 7000)).sort((p, q) => from(p, fossli) - from(q, fossli))[0];
      sim.debug.reset({ x: away.x, z: away.z, headingDeg: 90 });
      const seen = [];
      const far = { rows: 0, shown: 0, air: null };
      let watched = null;
      for (let i = 0; i < 5400 && !watched; i++) {
        sim.debug.advance(1);
        await window.coastAir.idle();
        const [c] = career.company().captains;
        const kept = service.list().filter(a => a.keep);
        far.rows += 1;
        far.shown += kept.length;
        if (c.now.step === 'cruise' && c.now.heightM > 80) far.air = far.air || { x: c.now.x, z: c.now.z, heightM: c.now.heightM, placed: c.now.placed, code: c.now.code };
        // a leg to Fossli Landing in its cruise: the player is put on the bay 600 m off the dock, in its way
        if (c.leg && c.leg.to.id === fossliId && c.now.step === 'cruise' && c.now.fraction > 0.15 && c.now.fraction < 0.5) {
          watched = { n: c.legs, kind: c.leg.kind, startS: c.leg.startS, flight: c.leg.flight, tourS: c.leg.tourS, jobs: career.company().jobs };
        }
      }
      if (!watched) return { far, watched, away };
      const [c0] = career.company().captains;
      const line = { x: fossli.x - c0.now.x, z: fossli.z - c0.now.z };
      const offLine = p => Math.abs((p.x - fossli.x) * line.z - (p.z - fossli.z) * line.x) / Math.hypot(line.x, line.z);
      const near = water.filter(p => from(p, fossli) > 500 && from(p, fossli) < 900).sort((p, q) => offLine(q) - offLine(p))[0];
      sim.debug.reset({ x: near.x, z: near.z, headingDeg: 90 });
      let first = null;
      let last = null;
      let ended = null;
      for (let i = 0; i < 1500 && !ended; i++) {
        sim.debug.advance(1);
        await window.coastAir.idle();
        const company = career.company();
        const [c] = company.captains;
        const [a] = service.list().filter(x => x.keep);
        const phase = a ? a.kind + ':' + a.phase : 'none';
        if (seen[seen.length - 1] !== phase) seen.push(phase);
        if (a && !first && c.legs === watched.n) {
          first = { phase, heightM: a.heightM, trackHeightM: c.now.heightM, offTrackM: Math.hypot(a.x - c.now.x, a.z - c.now.z), fromPlayerM: a.distanceM, step: c.now.step };
        }
        if (a) last = { phase, x: a.x, z: a.z };
        if (c.legs !== watched.n || (c.leg && c.leg.deliveredS != null)) {
          ended = { clockS: company.clockS, jobs: company.jobs, deliveredS: c.leg && c.leg.deliveredS, legs: c.legs };
        }
      }
      return { far, watched, first, last, ended, seen, fossli, away, near };
    }, FOSSLI);
    assert.ok(out.watched, 'a leg to Fossli Landing within an hour and a half: ' + JSON.stringify([out.far, out.away]));
    assert.equal(out.far.shown, 0, 'nothing in the world while the player was far away');
    assert.ok(out.far.air && out.far.air.placed, 'yet on its way in the air for the map: ' + JSON.stringify(out.far.air));
    assert.ok(out.first, 'it came into the world: ' + out.seen.join(' '));
    assert.ok(out.first.offTrackM < 60, 'where its flight\'s track is: ' + JSON.stringify(out.first));
    assert.ok(out.first.heightM > 60 && Math.abs(out.first.heightM - out.first.trackHeightM) < 40, 'in the air at the track\'s height: ' + JSON.stringify(out.first));
    assert.ok(out.first.fromPlayerM > 1400, 'never out of nothing close by: ' + out.first.fromPlayerM);
    for (const phase of ['arrive:final', 'arrive:moored']) assert.ok(out.seen.includes(phase), phase + ' in ' + out.seen.join(' '));
    assert.ok(out.ended, 'the leg ended: ' + out.seen.join(' '));
    assert.equal(out.last.phase, 'arrive:moored', 'ended when the aircraft seen had moored');
    assert.ok(Math.hypot(out.last.x - out.fossli.x, out.last.z - out.fossli.z) < 250, 'off Fossli Landing');
    const dueS = out.watched.startS + (out.watched.kind === 'job' ? 30 : 0) + out.watched.flight.s + out.watched.tourS;
    assert.ok(Math.abs(out.ended.clockS - dueS) < 40, `what is seen and the flight agree: ended ${out.ended.clockS}, the flight ${dueS}`);
    if (out.watched.kind === 'job') assert.equal(out.ended.jobs, out.watched.jobs + 1, 'paid then');
    await game.screenshot(path.join(ARTIFACTS, 'career-flights-moored.png'));
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});
