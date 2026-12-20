// The page's side of the ferries' worker (docs/ARCHITECTURE.md 4.26): the jobs go to ferry-worker.js one at a time
// (ferry-jobs-model.js: a flight before a route, each asked once), and come back as promises. Where no worker can run
// (none in this browser, or it failed), the same jobs are done on the page, one per task, with the page's own planner:
// the same answers, later. Wiring only.
import { addJob, createJobQueue, finishJob, runJob, takeJob } from './ferry-jobs-model.js';

/**
 * startWorker(): a Worker running ferry-worker.js, or null (none here); terrainSource(): sim.world.terrainSource();
 * planHere(): the page's own planner (ferry-model.js createFerryPlanner), made when first needed; roundKm: the
 * table's rounding (ferry-routes-model.js routeKm). -> { ask(key, op, args) -> Promise, usingWorker(), pending() }.
 */
export function createFerryClient({ startWorker, terrainSource, planHere, roundKm }) {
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

  function runHere(job) {
    let result = null;
    let error = null;
    try {
      result = runJob(planHere(), job.op, job.args, roundKm);
    } catch (err) {
      error = String(err && err.message || err);
    }
    if (!finishJob(queue, job.id)) return;
    settle(job, result, error);
    pump();
  }

  function pump() {
    const job = takeJob(queue);
    if (!job) return;
    const w = workerNow();
    if (w) w.postMessage({ id: job.id, op: job.op, args: job.args });
    else setTimeout(() => runHere(job), 0);
  }

  /** A job ('route' { from, to } | 'plan' { from, to, start, wind }) worked out in the background. */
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
