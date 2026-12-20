// The ferries' planner in a Web Worker (docs/ARCHITECTURE.md 4.26), so that working out a ferry (a quarter of a
// second to a few seconds) never holds up a frame. A module worker: ferry-client.js starts it and sends first
// { op: 'init', terrainSource } (sim.world.terrainSource: the core's own terrain function, the same heights to the
// bit), then jobs { id, op, args } (ferry-jobs-model.js runJob); it answers each { id, result } or { id, error }.
import * as CFG from './config.js';
import { createFerryPlanner } from './ferry-model.js';
import { runJob } from './ferry-jobs-model.js';
import { routeKm } from './ferry-routes-model.js';

let planner = null;

function init(terrainSource) {
  const heightAt = new Function(terrainSource + '\nreturn terrainHeight;')();
  planner = createFerryPlanner(heightAt, CFG);
}

self.onmessage = event => {
  const message = event.data;
  if (message.op === 'init') {
    init(message.terrainSource);
    return;
  }
  try {
    self.postMessage({ id: message.id, result: runJob(planner, message.op, message.args, routeKm) });
  } catch (err) {
    self.postMessage({ id: message.id, error: String(err && err.message || err) });
  }
};
