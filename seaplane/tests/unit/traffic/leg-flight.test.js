// A captain's leg flown whole (PLAN row 64, ARCHITECTURE 4.26 *Whole flights*): the core's flight model built outside
// the page from the game's own files (flight-core.js), the traffic's pilot flying a ferry on it from the mooring to
// moored (leg-flight-model.js), the track it leaves (leg-track-model.js), the plan cut from a moment of it, the job
// that does it all (ferry-jobs-model.js), and the page's side with a worker and with none (ferry-client.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as CFG from '../../../js/features/traffic/config.js';
import { createFerryPlanner } from '../../../js/features/traffic/ferry-model.js';
import { createFerryClient } from '../../../js/features/traffic/ferry-client.js';
import { JOB_ORDER, addJob, createJobQueue, runFlightJob, startFlightJob, takeJob } from '../../../js/features/traffic/ferry-jobs-model.js';
import { Quaternion, Vector3 } from '../../../js/features/traffic/flight-math.js';
import { createFlightCore } from '../../../js/features/traffic/flight-core.js';
import { LEG_FLIGHT, TRACK_CODE, TRACK_STRIDE } from '../../../js/features/traffic/leg-flight-config.js';
import { createLegFlight, flightLimitS, flyLeg } from '../../../js/features/traffic/leg-flight-model.js';
import { flightFrom, trackAt, trackEndS, trackPath } from '../../../js/features/traffic/leg-track-model.js';
import { routeKm } from '../../../js/features/traffic/ferry-routes-model.js';
import { tableDocks } from '../../../tools/gen-ferry-routes.mjs';
import { flightCoreSources, loadFlightCore, terrainSource } from '../helpers/flight-core.js';
import { THREE_VERSION } from '../../harness/three-cache.mjs';

const core = loadFlightCore();
const planner = createFerryPlanner(core.heightAt, CFG);
const docks = await tableDocks();
const dock = id => docks.find(d => d.id === id);
const HOME = dock('home');
const CROWBERRY = dock('-3,-1');
const ARGS = { from: HOME, to: CROWBERRY, type: 'beaver' };
/** The flight every test here looks at: home to Crowberry Narrows, flown once. */
const whole = runFlightJob(planner, core, ARGS, CFG);
const C = TRACK_CODE;
/** three.js as the e2e tests keep it (tests/harness/three-cache.mjs); not fetched for a unit test. */
const THREE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.cache', `three-${THREE_VERSION}`, 'package', 'build', 'three.core.js');

function codesOf(track) {
  const codes = [];
  for (let i = 0; i < track.length; i += TRACK_STRIDE) if (codes[codes.length - 1] !== track[i + 5]) codes.push(track[i + 5]);
  return codes;
}

test('the flight model outside the page is the game\'s own: the same files, the same numbers as with three.js', async t => {
  if (!fs.existsSync(THREE_FILE)) {
    t.skip('three.js is not at hand (the e2e tests fetch it)');
    return;
  }
  const three = await import(pathToFileURL(THREE_FILE).href);
  assert.equal('0.' + three.REVISION + '.0', THREE_VERSION);
  // the arithmetic the flight model uses, op by op
  const pairs = [[0.3, -1.2, 2.5, 0.7, 0.1, -0.4], [-7, 3, 0.02, 1e-3, 50, -9]];
  for (const [x, y, z, a, b, c] of pairs) {
    const mine = new Vector3(x, y, z).crossVectors(new Vector3(x, y, z), new Vector3(a, b, c)).addScaledVector(new Vector3(a, b, c), 0.37).normalize();
    const theirs = new three.Vector3(x, y, z).crossVectors(new three.Vector3(x, y, z), new three.Vector3(a, b, c)).addScaledVector(new three.Vector3(a, b, c), 0.37).normalize();
    assert.deepEqual([mine.x, mine.y, mine.z], [theirs.x, theirs.y, theirs.z]);
    const q = new Quaternion().setFromAxisAngle(new Vector3(a, b, c).normalize(), 0.83).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -2.1)).normalize();
    const tq = new three.Quaternion().setFromAxisAngle(new three.Vector3(a, b, c).normalize(), 0.83).multiply(new three.Quaternion().setFromAxisAngle(new three.Vector3(0, 1, 0), -2.1)).normalize();
    assert.deepEqual([q.x, q.y, q.z, q.w], [tq.x, tq.y, tq.z, tq.w]);
    const turned = new Vector3(x, y, z).applyQuaternion(q.invert());
    const theirTurned = new three.Vector3(x, y, z).applyQuaternion(tq.invert());
    assert.deepEqual([turned.x, turned.y, turned.z], [theirTurned.x, theirTurned.y, theirTurned.z]);
  }
  // and a whole flight on the model built with three.js itself: the same answer to the last digit
  const withThree = createFlightCore(terrainSource(), flightCoreSources(), three);
  const flown = runFlightJob(createFerryPlanner(withThree.heightAt, CFG), withThree, ARGS, CFG);
  assert.deepEqual(flown, whole);
});

test('a leg flown whole: from the mooring to moored at the far dock, its marks in order, the same every time', () => {
  assert.equal(whole.ok, true, JSON.stringify(whole).slice(0, 300));
  const { s, rollS, airS, finalS, waterS, track, plan } = whole;
  assert.ok(rollS > 5 && rollS < airS && airS < finalS && finalS < waterS && waterS < s, JSON.stringify({ s, rollS, airS, finalS, waterS }));
  assert.ok(s > 300 && s < 900, 'a short hop takes minutes: ' + s);
  assert.equal(plan.kind, 'ferry');
  assert.equal(track.length % TRACK_STRIDE, 0);
  assert.ok(track.length / TRACK_STRIDE < 600, 'a few hundred points: ' + track.length / TRACK_STRIDE);
  assert.equal(trackEndS(track), s);
  assert.deepEqual(codesOf(track), [C.MOORED, C.TAXI_OUT, C.LINEUP, C.TAKEOFF, C.CLIMB, C.CRUISE, C.FINAL, C.FLARE, C.ROLLOUT, C.TAXI_IN, C.ARRIVED]);
  for (let i = TRACK_STRIDE; i < track.length; i += TRACK_STRIDE) assert.ok(track[i] > track[i - TRACK_STRIDE], 'time goes on');
  const first = trackAt(track, 0);
  assert.ok(Math.hypot(first.x - plan.place.x, first.z - plan.place.z) < 0.2, 'it begins at the plan\'s mooring');
  const last = trackAt(track, s);
  const offDockM = Math.hypot(last.x - CROWBERRY.x, last.z - CROWBERRY.z);
  assert.ok(offDockM < 250, 'moored off the far dock: ' + offDockM);
  assert.equal(last.code, C.ARRIVED);
  // flown again, whole or a few steps at a time (the page with no worker): the same answer
  assert.deepEqual(runFlightJob(planner, core, ARGS, CFG), whole);
  const job = startFlightJob(planner, core, ARGS, CFG);
  let runs = 0;
  while (!job.flight.step(7)) runs += 1;
  assert.ok(runs > 1000, 'flown in many short runs: ' + runs);
  assert.deepEqual(Object.assign({ plan: job.plan }, job.flight.result()), whole);
  assert.deepEqual(flyLeg(job.plan, core, CFG, 'beaver'), job.flight.result());
  assert.ok(flightLimitS(plan) > s * 1.5, 'well inside its time limit');
});

test('the track: where the flight is at any time, between the points it kept', () => {
  const { track, s, airS, finalS, waterS } = whole;
  const mid = trackAt(track, (airS + finalS) / 2);
  assert.ok(mid.y > 60, 'in the air in the cruise: ' + mid.y);
  assert.ok(mid.speedMs > 35 && mid.speedMs < 70, 'at a flying speed: ' + mid.speedMs);
  assert.ok([C.CLIMB, C.CRUISE].includes(mid.code));
  assert.ok(trackAt(track, waterS + 1).y < 5, 'on the water after the touchdown');
  // between two kept points: on the line between them
  const i = 40 * TRACK_STRIDE;
  const [t0, t1] = [track[i], track[i + TRACK_STRIDE]];
  const half = trackAt(track, (t0 + t1) / 2);
  assert.ok(Math.abs(half.x - (track[i + 1] + track[i + TRACK_STRIDE + 1]) / 2) < 1e-9);
  assert.equal(half.code, track[i + 5], 'the phase of the point before');
  // before the start and after the end: the ends
  const place = at => [at.x, at.z, at.y, at.headingDeg, at.code];
  assert.deepEqual(place(trackAt(track, -5)), place(trackAt(track, 0)));
  assert.deepEqual(place(trackAt(track, s + 99)), place(trackAt(track, s)));
  // into an object given (no allocation each frame)
  const out = {};
  assert.equal(trackAt(track, 100, out), out);
  // never more than a second's flight between the track and a straight line through its points: the path for the map
  const path = trackPath(track);
  assert.equal(path.length, track.length / TRACK_STRIDE);
  assert.deepEqual(path[0], { x: track[1], z: track[2] });
});

test('a plan cut from the flight at a moment: the live pilot begins there, in the same phase, and moors when the flight does', () => {
  const { track, plan, s, rollS, airS, finalS, waterS } = whole;
  const cut = tS => flightFrom(plan, trackAt(track, tS), CFG);
  const moored = cut(1);
  assert.equal(moored.waitS, -1, 'moored: the engine started that long ago');
  assert.equal(moored.place, plan.place);
  const taxi = cut(rollS / 2);
  assert.deepEqual([taxi.begin, taxi.place.onWater, taxi.waitS], ['taxi', true, 0]);
  assert.ok(taxi.beginTaxi >= 0 && taxi.beginTaxi <= plan.taxi.length);
  assert.equal(cut((rollS + airS) / 2), null, 'not in the take-off run');
  const cruise = cut((airS + finalS) / 2);
  assert.ok(['climb', 'cruise'].includes(cruise.begin));
  assert.equal(cruise.place.onWater, false);
  assert.ok(cruise.place.y > 60);
  assert.equal(cut(airS + 1), null, 'not just off the water');
  const final = cut(finalS + 5);
  assert.equal(final.kind, 'arrive');
  assert.equal(cut(waterS - 3), null, 'not in the flare');
  const taxiIn = cut(s - 30);
  assert.deepEqual([taxiIn.kind, taxiIn.begin, taxiIn.place.onWater], ['arrive', 'taxi', true]);
  assert.deepEqual([cut(s).kind, cut(s).begin], ['arrive', 'moored']);
  // flown on from each cut on the same flight model: moored at the same dock, about when the whole flight is
  for (const tS of [rollS / 2, (airS + finalS) / 2, finalS + 5, s - 30]) {
    const rest = flyLeg(cut(tS), core, CFG, 'beaver');
    assert.equal(rest.ok, true, 'from ' + tS + ': ' + JSON.stringify(rest).slice(0, 200));
    const end = trackAt(rest.track, rest.s);
    const whereWhole = trackAt(track, s);
    assert.ok(Math.hypot(end.x - whereWhole.x, end.z - whereWhole.z) < 5, 'at the same mooring');
    assert.ok(Math.abs(tS + rest.s - s) < 25, `from ${tS}: moored ${tS + rest.s} against ${s}`);
  }
});

test('a flight that cannot end moored is told so: out of time, the reason given, no track', () => {
  const plan = planner.plan(HOME, CROWBERRY, { kind: 'moored', waitS: 0 }, { x: 0, z: 0 });
  const short = createLegFlight(plan, core, CFG, 'beaver', Object.assign({}, LEG_FLIGHT, { LIMIT_BASE_S: 60, LIMIT_PER_M: 0 }));
  while (!short.step(1000)) { /* to its end */ }
  const result = short.result();
  assert.deepEqual([result.ok, result.reason], [false, 'timeout']);
  assert.equal(result.track, undefined);
  assert.equal(runFlightJob({ plan: () => null }, core, ARGS, CFG), null, 'no ferry planned: no flight');
});

test('the jobs: a plan the player waits for goes before a whole flight, a flight before a route', () => {
  assert.deepEqual(JOB_ORDER, { plan: 0, flight: 1, route: 2 });
  const queue = createJobQueue();
  addJob(queue, 'r', 'route', {});
  addJob(queue, 'f', 'flight', {});
  addJob(queue, 'p', 'plan', {});
  assert.equal(addJob(queue, 'f', 'flight', {}), queue.byKey.get('f'), 'asked once');
  assert.deepEqual([takeJob(queue).op, (queue.busy = null, takeJob(queue)).op, (queue.busy = null, takeJob(queue)).op], ['plan', 'flight', 'route']);
});

/* ---- the page's side ---- */

function clientWith(startWorker) {
  return createFerryClient({
    startWorker, terrainSource: () => '', planHere: () => planner, roundKm: routeKm, coreHere: () => Promise.resolve(core), cfgOf: () => CFG,
    now: () => performance.now(),
  });
}

test('with no worker the page flies the same flight a few milliseconds at a time: the same answer', async () => {
  const client = clientWith(() => null);
  let tasks = 0;
  const longest = { ms: 0 };
  const realSetTimeout = globalThis.setTimeout;
  // each task the client asks for is timed
  globalThis.setTimeout = (fn, ms) => realSetTimeout(() => {
    const t0 = performance.now();
    fn();
    tasks += 1;
    longest.ms = Math.max(longest.ms, performance.now() - t0);
  }, ms);
  let result;
  try {
    const asked = client.ask('home>crowberry|beaver', 'flight', ARGS);
    assert.equal(client.pending(), 1);
    result = await asked;
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }
  assert.equal(client.usingWorker(), false);
  assert.equal(client.pending(), 0);
  assert.ok(result.ms > 0);
  delete result.ms;
  assert.deepEqual(result, whole);
  assert.ok(tasks > 20, 'flown in many tasks: ' + tasks);
});

test('with a worker the flight is asked of it once; a worker that breaks hands its jobs to the page', async () => {
  const posted = [];
  const worker = {
    postMessage(message) {
      posted.push(message);
      if (message.op === 'flight') setTimeout(() => worker.onmessage({ data: { id: message.id, result: { ok: true, s: 1 } } }), 5);
    },
    terminate() {},
  };
  const client = clientWith(() => worker);
  const [a, b] = await Promise.all([client.ask('k', 'flight', ARGS), client.ask('k', 'flight', ARGS)]);
  assert.deepEqual([a, b], [{ ok: true, s: 1 }, { ok: true, s: 1 }]);
  assert.deepEqual(posted.map(m => m.op), ['init', 'flight'], 'one job for the two who asked');
  assert.equal(client.usingWorker(), true);
  // a worker that breaks: the job under way is done on the page
  const broken = { postMessage(message) { if (message.op === 'flight') setTimeout(() => broken.onerror({ preventDefault() {} }), 5); }, terminate() {} };
  const fallback = clientWith(() => broken);
  const result = await fallback.ask('k', 'flight', ARGS);
  assert.equal(fallback.usingWorker(), false);
  delete result.ms;
  assert.deepEqual(result, whole);
});
