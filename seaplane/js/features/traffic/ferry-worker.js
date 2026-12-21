// The ferries' planner in a Web Worker (docs/ARCHITECTURE.md 4.26), so that working out a ferry (a quarter of a
// second to a few seconds) never holds up a frame. A module worker: ferry-client.js starts it and sends first
// { op: 'init', terrainSource } (sim.world.terrainSource: the core's own terrain function, the same heights to the
// bit), then jobs { id, op, args } (ferry-jobs-model.js runJob); it answers each { id, result } or { id, error }.
// A 'flight' job (a captain's whole leg, leg-flight-model.js) is flown here on the core's own flight model, built
// from the text of the core's files when the first one is asked (flight-core.js): the answer carries `ms`, what
// the plan and the flight cost here.
import * as CFG from './config.js';
import { createFerryPlanner } from './ferry-model.js';
import { runFlightJob, runJob } from './ferry-jobs-model.js';
import { routeKm } from './ferry-routes-model.js';
import { FLIGHT_CORE_FILES, createFlightCore } from './flight-core.js';

const GAME_URL = new URL('../../../', import.meta.url);
let planner = null;
let terrain = '';
let core = null;

function init(terrainSource) {
  const heightAt = new Function(terrainSource + '\nreturn terrainHeight;')();
  terrain = terrainSource;
  planner = createFerryPlanner(heightAt, CFG);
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
  const result = runFlightJob(planner, world, args, CFG);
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
    else answer(runJob(planner, message.op, message.args, routeKm));
  } catch (err) {
    fail(err);
  }
};
