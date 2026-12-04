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

/** Is the engine running? */
export function engineRunning(sim) {
  return sim.aircraft.engine.running;
}
