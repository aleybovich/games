// The ferries worked out in the background (docs/ARCHITECTURE.md 4.26): the jobs waiting for the planner's worker, one
// at a time, a plan before a whole flight before a route (an aircraft about to show waits for nobody; a captain's
// choice waits for its flight), each asked once however often it is asked; and what a job does with a planner (the
// worker's and the page's own do the same). Pure.
import { createLegFlight } from './leg-flight-model.js';

/** Job kinds, first done first: a plan for an aircraft to show (PLAN), a whole flight for a captain's leg (FLIGHT),
 *  then a route (ROUTE). */
export const JOB_ORDER = Object.freeze({ plan: 0, flight: 1, route: 2 });
const CALM = Object.freeze({ x: 0, z: 0 });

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
 * What a job does with a planner (ferry-model.js createFerryPlanner; the caller gives the planner of the job's aircraft
 * type, args.type): 'route' { from, to } -> { km (rounded as the table, roundKm), path } or null; 'plan' { from, to,
 * start, wind } -> the plan, or null.
 */
export function runJob(planner, op, args, roundKm) {
  if (op === 'route') {
    const route = planner.route(args.from, args.to);
    return route ? { km: roundKm(route.km), path: route.path } : null;
  }
  if (op === 'plan') return planner.plan(args.from, args.to, args.start, args.wind);
  throw new Error('unknown ferry job: ' + op);
}

/**
 * A 'flight' job begun: the ferry from dock args.from to args.to planned in a calm from the mooring, and its flight
 * ready to be flown in steps (leg-flight-model.js) by an aircraft of args.type. world: { createAircraftBody, heightAt }
 * (flight-core.js); planner and trafficCfg: that type's (ferry-types-model.js createTypePlanner, type-config.js
 * typeConfig). -> { plan, flight }, or null when no ferry can be planned.
 */
export function startFlightJob(planner, world, args, trafficCfg) {
  const plan = planner.plan(args.from, args.to, { kind: 'moored', waitS: 0 }, CALM);
  return plan ? { plan, flight: createLegFlight(plan, world, trafficCfg, args.type) } : null;
}

/**
 * What a 'flight' job answers once flown to its end: null (no plan), { ok: false, reason, detail, s } (the flight went
 * round, crashed or ran out of time: no captain flies it), or { ok: true, s, rollS, airS, finalS, waterS, track, plan }.
 */
export function flightJobResult(job) {
  if (!job) return null;
  const result = job.flight.result();
  return result.ok ? Object.assign({ plan: job.plan }, result) : result;
}

/** A 'flight' job done at once, start to end (the worker). */
export function runFlightJob(planner, world, args, trafficCfg) {
  const job = startFlightJob(planner, world, args, trafficCfg);
  while (job && !job.flight.step(4096)) { /* flown in runs of steps */ }
  return flightJobResult(job);
}
