// The core's own flight model where the page's is not at hand: in the ferries' worker and in node (docs/
// ARCHITECTURE.md 4.26, *Whole flights*). The core's files are classic scripts that share one scope and read the
// page's globals; here their source text is run inside one function with stand-ins for what the flight of an
// aircraft other than the player's never calls (the sound, the spray, the trim wheel's wiring) and for what a far
// flight never meets (docks and trees stand only where the player is). The flight model itself is the page's, file
// for file: a change to js/core/physics.js changes these flights with it. The air is still and the sea is the default
// one (swellScale 1), so a flight depends on nothing but its inputs.
import { Quaternion, Vector3 } from './flight-math.js';

/**
 * The files whose text makes the flight model, relative to the game's folder, in load order: the airframes as numbers,
 * the floats on the ground, the trim, the swell, the flight model, and sim.world.createAircraftBody.
 */
export const FLIGHT_CORE_FILES = Object.freeze([
  'js/api/airframes.js', 'js/core/ground-contact-model.js', 'js/core/trim-model.js', 'js/core/waves.js',
  'js/core/physics.js', 'js/api/other-aircraft.js',
]);
const AFTER = Object.freeze({
  'js/api/airframes.js': 'const SeaplaneApi=window.SeaplaneApi;const MO=new THREE.Vector3(...SeaplaneApi.AIRFRAME_MODEL_ORIGIN);',
  'js/core/trim-model.js': 'const TRIM_CFG=defaultTrimConfig();const trimState=createTrimState(TRIM_CFG);',
});
/** What the flight model names but a far aircraft never uses: no trees, no docks, no spray, no sound. */
const STAND_INS = [
  'const D2R=Math.PI/180;',
  'const treesNear=()=>0,collectDockSolids=()=>0,dockTallestM=0;',
  'const nothing=()=>{};',
  'const spray={emit:nothing,clear:nothing},foam={emit:nothing,clear:nothing},sfx={splash:nothing};',
].join('\n');
const RESULT = 'return {createAircraftBody:SIM.world.createAircraftBody,heightAt:terrainHeight};';

function stillAir(x, y, z, timeS, out) {
  out.x = 0;
  out.y = 0;
  out.z = 0;
  return out;
}

/** The page's `sim` as far as the flight model reads it: still air, the default sea, no events. */
function standInSim() {
  return {
    env: { wind: stillAir, sea: { swellScale: 1 } },
    aircraft: { airframe: 'beaver' },
    world: {},
    emit() {},
  };
}

/**
 * The flight model built from source text. terrainSource: sim.world.terrainSource() (the terrain's own functions);
 * files: { path: text } for every path of FLIGHT_CORE_FILES; math: { Vector3, Quaternion } in place of flight-math.js's
 * (a test gives three.js's own). -> { createAircraftBody(spec) (as sim.world's, 4.26), heightAt(x, z) }.
 */
export function createFlightCore(terrainSource, files, math) {
  const parts = ['\'use strict\';', terrainSource, STAND_INS];
  for (const file of FLIGHT_CORE_FILES) {
    if (typeof files[file] !== 'string') throw new Error('flight core: no source for ' + file);
    parts.push(files[file], AFTER[file] || '');
  }
  parts.push(RESULT);
  const build = new Function('THREE', 'window', 'SIM', parts.join('\n'));
  return build(math || { Vector3, Quaternion }, { SeaplaneApi: {} }, standInSim());
}
