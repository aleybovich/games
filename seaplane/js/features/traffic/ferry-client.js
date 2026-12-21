// The page's side of the ferries' worker (docs/ARCHITECTURE.md 4.26): the jobs go to ferry-worker.js one at a time
// (ferry-jobs-model.js: a plan before a whole flight before a route, each asked once), and come back as promises.
// Where no worker can run (none in this browser, or it failed), the same jobs are done on the page, one per task, with
// the page's own planner: the same answers, later. A whole flight is then flown in short runs of steps, a task each
// (FLIGHT_SLICE_MS), on a flight model built as the worker builds it, so it gives the worker's answer. Wiring only.
import { addJob, createJobQueue, finishJob, flightJobResult, runJob, startFlightJob, takeJob } from './ferry-jobs-model.js';

/** On the page a whole flight is flown this long at a time (ms), then the page's other work has its turn. */
const FLIGHT_SLICE_MS = 4;
const FLIGHT_SLICE_STEPS = 64;

/**
 * startWorker(): a Worker running ferry-worker.js, or null (none here); terrainSource(): sim.world.terrainSource();
 * planHere(type): the page's own planner for an aircraft type (ferry-types-model.js createTypePlanner), made when first
 * needed; roundKm: the table's rounding (ferry-routes-model.js routeKm); coreHere(): a promise of the flight model
 * built on the page (flight-core.js), cfgOf(type): the traffic's config for an aircraft type (type-config.js), now():
 * ms, for whole flights where no worker runs.
 * -> { ask(key, op, args) -> Promise, usingWorker(), pending() }.
 */
export function createFerryClient({ startWorker, terrainSource, planHere, roundKm, coreHere, cfgOf, now }) {
  const queue = createJobQueue();
  let worker = null;
  let started = false;

  function settle(job, result, error) {
    for (const waiter of job.waiters) {
      if (error) waiter.reject(new Error(error));
      else waiter.resolve(result);
    }
  }

  function onAnswer(event) {
    const answer = event.data;
    const job = finishJob(queue, answer.id);
    if (!job) return;
    settle(job, answer.result, answer.error);
    pump();
  }

  /** The worker failed (it could not load, or broke): the job under way and the rest are done on the page. */
  function onFail(event) {
    if (event && event.preventDefault) event.preventDefault();
    if (worker) worker.terminate();
    worker = null;
    const job = queue.busy;
    if (job) {
      queue.busy = null;
      queue.waiting.unshift(job);
    }
    pump();
  }

  function workerNow() {
    if (started) return worker;
    started = true;
    try {
      worker = startWorker();
    } catch (err) {
      worker = null;
    }
    if (worker) {
      worker.onmessage = onAnswer;
      worker.onerror = onFail;
      worker.postMessage({ op: 'init', terrainSource: terrainSource() });
    }
    return worker;
  }

  function done(job, result, error) {
    if (!finishJob(queue, job.id)) return;
    settle(job, result, error);
    pump();
  }

  /** A whole flight on the page: planned in one task, then flown a short run of steps a task until it ends. */
  function flyHere(job, world) {
    const t0 = now();
    const begun = startFlightJob(planHere(job.args.type), world, job.args, cfgOf(job.args.type));
    let spentMs = now() - t0;
    const fly = () => {
      const from = now();
      while (begun && !begun.flight.step(FLIGHT_SLICE_STEPS) && now() - from < FLIGHT_SLICE_MS) { /* a run of steps */ }
      spentMs += now() - from;
      if (begun && !begun.flight.result()) {
        setTimeout(fly, 0);
        return;
      }
      const result = flightJobResult(begun);
      if (result) result.ms = spentMs;
      done(job, result, null);
    };
    fly();
  }

  function runHere(job) {
    if (job.op === 'flight') {
      coreHere().then(world => flyHere(job, world)).catch(err => done(job, null, String(err && err.message || err)));
      return;
    }
    let result = null;
    let error = null;
    try {
      result = runJob(planHere(job.args.type), job.op, job.args, roundKm);
    } catch (err) {
      error = String(err && err.message || err);
    }
    done(job, result, error);
  }

  function pump() {
    const job = takeJob(queue);
    if (!job) return;
    const w = workerNow();
    if (w) w.postMessage({ id: job.id, op: job.op, args: job.args });
    else setTimeout(() => runHere(job), 0);
  }

  /** A job ('route' { from, to, type } | 'plan' { from, to, start, wind, type } | 'flight' { from, to, type }) worked out
   *  in the background. */
  function ask(key, op, args) {
    return new Promise((resolve, reject) => {
      addJob(queue, key, op, args).waiters.push({ resolve, reject });
      pump();
    });
  }

  return {
    ask,
    usingWorker: () => !!worker,
    pending: () => queue.waiting.length + (queue.busy ? 1 : 0),
  };
}
