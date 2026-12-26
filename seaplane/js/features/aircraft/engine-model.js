// Engine failures and fuel starvation. Pure: no DOM, no BABYLON, no sim.
// `engine` is the { running, powerScale } object the flight physics reads (sim.aircraft.engine);
// `state` remembers why this feature stopped it, so that it restarts only what it stopped itself.
import { ENGINE_REASON_DEFAULT, ENGINE_REASON_FUEL, ENGINE_REASON_PILOT } from './config.js';

export function createEngineState() {
  return { reason: null };
}

function cleanReason(reason) {
  const text = reason == null ? '' : String(reason).trim();
  return text || ENGINE_REASON_DEFAULT;
}

/** Stops the engine. Returns true when it was running until now. */
export function failEngine(engine, state, reason) {
  const wasRunning = engine.running;
  engine.running = false;
  state.reason = cleanReason(reason);
  engine.switchedOff = state.reason === ENGINE_REASON_PILOT;
  return wasRunning;
}

/**
 * Starts the engine again. An engine that stopped for lack of fuel stays stopped while the
 * tank is empty. Returns true when the engine is running afterwards.
 */
export function restoreEngine(engine, state, fuelKg) {
  if (state.reason === ENGINE_REASON_FUEL && !(fuelKg > 0)) return false;
  engine.running = true;
  engine.switchedOff = false;
  state.reason = null;
  return true;
}

/** { running, failed, reason }: reason is null while the engine runs. */
export function engineReport(engine, state) {
  const running = !!engine.running;
  return {
    running,
    failed: !running,
    reason: running ? null : state.reason || ENGINE_REASON_DEFAULT,
  };
}

/**
 * What the fuel system has to do to the engine right now: 'stop' when a running engine has
 * nothing left to burn, 'restart' when an engine that starved has fuel again, 'none' otherwise.
 * `burning` is false while fuel consumption is switched off (the tank then never runs dry).
 */
export function fuelActionForEngine(engine, state, fuelKg, burning) {
  const hasFuel = fuelKg > 0;
  if (engine.running) return burning && !hasFuel ? 'stop' : 'none';
  if (state.reason === ENGINE_REASON_FUEL && hasFuel) return 'restart';
  return 'none';
}
