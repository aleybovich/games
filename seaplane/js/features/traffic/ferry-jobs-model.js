// The ferries worked out in the background (docs/ARCHITECTURE.md 4.26): the jobs waiting for the planner's worker, one
// at a time, a flight before a route (an aircraft about to show waits for nobody), each asked once however often it
// is asked; and what a job does with a planner (the worker's and the page's own do the same). Pure.

/** Job kinds, first done first: a flight to show (PLAN), then a route for the company's picker (ROUTE). */
export const JOB_ORDER = Object.freeze({ plan: 0, route: 1 });

/** An empty queue: { waiting: [], byKey: Map, busy: null, nextId }. */
export function createJobQueue() {
  return { waiting: [], byKey: new Map(), busy: null, nextId: 1 };
}

/**
 * Asks for a job: { key (the same key asked again is the same job), op ('plan' | 'route'), args }. -> the job
 * ({ id, key, op, args, waiters: [] }), the one already waiting or under way when there is one.
 */
export function addJob(queue, key, op, args) {
  const known = queue.byKey.get(key);
  if (known) return known;
  const job = { id: queue.nextId++, key, op, args, waiters: [] };
  queue.byKey.set(key, job);
  queue.waiting.push(job);
  return job;
}

/** The next job to do (a flight before a route, else the first asked), now under way; null when busy or none waits. */
export function takeJob(queue) {
  if (queue.busy || !queue.waiting.length) return null;
  let best = 0;
  for (let i = 1; i < queue.waiting.length; i++) {
    if (JOB_ORDER[queue.waiting[i].op] < JOB_ORDER[queue.waiting[best].op]) best = i;
  }
  const [job] = queue.waiting.splice(best, 1);
  queue.busy = job;
  return job;
}

/** The job under way is done (its id): -> the job, or null when that is not the one under way. */
export function finishJob(queue, id) {
  const job = queue.busy;
  if (!job || job.id !== id) return null;
  queue.busy = null;
  queue.byKey.delete(job.key);
  return job;
}

/**
 * What a job does with a planner (ferry-model.js createFerryPlanner): 'route' { from, to } -> { km (rounded as the
 * table, roundKm), path } or null; 'plan' { from, to, start, wind } -> the plan, or null.
 */
export function runJob(planner, op, args, roundKm) {
  if (op === 'route') {
    const route = planner.route(args.from, args.to);
    return route ? { km: roundKm(route.km), path: route.path } : null;
  }
  if (op === 'plan') return planner.plan(args.from, args.to, args.start, args.wind);
  throw new Error('unknown ferry job: ' + op);
}
