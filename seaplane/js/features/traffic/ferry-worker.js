// The ferries' planner in a Web Worker (docs/ARCHITECTURE.md 4.26), so that working out a ferry (a quarter of a
// second to a few seconds) never holds up a frame. A module worker: ferry-client.js starts it and sends first
// { op: 'init', terrainSource } (sim.world.terrainSource: the core's own terrain function, the same heights to the
// bit), then jobs { id, op, args } (ferry-jobs-model.js runJob; args.type: the aircraft type, the Beaver when left
// out); it answers each { id, result } or { id, error }.
// A 'flight' job (a captain's whole leg, leg-flight-model.js) is flown here on the core's own flight model, built
// from the text of the core's files when the first one is asked (flight-core.js), by an aircraft of the job's type
// with that type's pilot numbers: the answer carries `ms`, what the plan and the flight cost here.
import { runFlightJob, runJob } from './ferry-jobs-model.js';
import { routeKm } from './ferry-routes-model.js';
import { createTypePlanner } from './ferry-types-model.js';
import { FLIGHT_CORE_FILES, createFlightCore } from './flight-core.js';
import { typeConfig, typeId } from './type-config.js';

const GAME_URL = new URL('../../../', import.meta.url);
let heightAt = null;
/** A planner for each aircraft type asked for (type-config.js: its own turn radii, speeds and runs), made when first needed. */
const planners = new Map();
let terrain = '';
let core = null;

function init(terrainSource) {
  heightAt = new Function(terrainSource + '\nreturn terrainHeight;')();
  terrain = terrainSource;
  planners.clear();
}

function plannerOf(type) {
  const id = typeId(type);
  if (!planners.has(id)) planners.set(id, createTypePlanner(heightAt, id));
  return planners.get(id);
}

async function sourceOf(file) {
  const response = await fetch(new URL(file, GAME_URL));
  if (!response.ok) throw new Error('flight core: ' + file + ' ' + response.status);
  return [file, await response.text()];
}

/** The flight model, built once from the core's files (a promise). */
function coreNow() {
  if (!core) {
    core = Promise.all(FLIGHT_CORE_FILES.map(sourceOf)).then(entries => createFlightCore(terrain, Object.fromEntries(entries)));
    core.catch(() => {
      core = null; // asked again by the next flight
    });
  }
  return core;
}

async function flight(args) {
  const world = await coreNow();
  const t0 = performance.now();
  const result = runFlightJob(plannerOf(args.type), world, args, typeConfig(args.type));
  if (result) result.ms = performance.now() - t0;
  return result;
}

self.onmessage = event => {
  const message = event.data;
  if (message.op === 'init') {
    init(message.terrainSource);
    return;
  }
  const answer = result => self.postMessage({ id: message.id, result });
  const fail = err => self.postMessage({ id: message.id, error: String(err && err.message || err) });
  try {
    if (message.op === 'flight') flight(message.args).then(answer, fail);
    else answer(runJob(plannerOf(message.args.type), message.op, message.args, routeKm));
  } catch (err) {
    fail(err);
  }
};
