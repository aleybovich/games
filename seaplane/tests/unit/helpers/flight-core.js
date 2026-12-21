// The core's flight model in the test process (js/features/traffic/flight-core.js), built from the game's own files
// as the ferries' worker builds it: the terrain's source and the text of each file of the flight model.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadWorld } from '../../../tools/gen-ferry-routes.mjs';
import { FLIGHT_CORE_FILES, createFlightCore } from '../../../js/features/traffic/flight-core.js';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
let core = null;

/** The text of each file of the flight model, by its path. */
export function flightCoreSources() {
  const files = {};
  for (const file of FLIGHT_CORE_FILES) files[file] = fs.readFileSync(path.join(SEAPLANE_DIR, file), 'utf8');
  return files;
}

/** The terrain's source as sim.world.terrainSource() gives it (the world loaded as the route table's tool loads it). */
export function terrainSource() {
  loadWorld();
  return vm.runInThisContext('TERRAIN_SRC');
}

/** -> { createAircraftBody, heightAt }: one core for the whole test process. */
export function loadFlightCore() {
  if (!core) core = createFlightCore(terrainSource(), flightCoreSources());
  return core;
}
