// Stopping and restarting the engine for a mission: through the aircraft service when it is
// there (it announces the change and shows the HUD), else on sim.aircraft directly.

/** Stops the engine. reason: a word for the aircraft service ('failure'). */
export function failEngine(sim, reason) {
  const aircraft = sim.service('aircraft');
  if (aircraft && aircraft.failEngine) {
    aircraft.failEngine({ reason });
    return;
  }
  sim.aircraft.engine.running = false;
}

/** Starts the engine again (every mission that stops it calls this when it ends, however it ends). */
export function restoreEngine(sim) {
  const aircraft = sim.service('aircraft');
  if (aircraft && aircraft.restoreEngine) {
    aircraft.restoreEngine();
    return;
  }
  sim.aircraft.engine.running = true;
}

/** The word for an engine the pilot has stopped on purpose (the aircraft feature shows it as such, not as a failure). */
export const ENGINE_SHUT_DOWN = 'shutdown';

/**
 * An engine a mission stops and starts on purpose (while people climb on and off the floats):
 * createEngineHold(sim) -> { set(stopped), release() }. set(true) stops it, set(false) starts it again; it only
 * ever starts an engine it stopped itself. release(): the mission ends, the engine runs again.
 */
export function createEngineHold(sim) {
  let stopped = false;

  function set(wanted) {
    if (wanted === stopped) return;
    if (wanted && !engineRunning(sim)) return;
    stopped = wanted;
    if (wanted) failEngine(sim, ENGINE_SHUT_DOWN);
    else restoreEngine(sim);
  }

  return { set, release: () => set(false) };
}

/** Is the engine running? */
export function engineRunning(sim) {
  return sim.aircraft.engine.running;
}
