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

/** What the pilot is told when pushing the power lever while the engine is stopped for people on the floats. */
export const ENGINE_HOLD_HINT = 'Engine stopped while people board: power stays at idle';

/**
 * An engine a mission stops and starts on purpose (while people climb on and off the floats):
 * createEngineHold(sim, hint) -> { set(stopped), release() }. set(true) stops it and holds the power lever at idle
 * (sim.aircraft.engine.idleHold: the core keeps it at 0 and shows `hint` when the pilot pushes it), set(false) lets
 * go of the lever and starts the engine again, at idle; it only ever starts an engine it stopped itself.
 * release(): the mission ends, the engine runs again.
 */
export function createEngineHold(sim, hint = ENGINE_HOLD_HINT) {
  let stopped = false;

  function set(wanted) {
    if (wanted === stopped) return;
    if (wanted && !engineRunning(sim)) return;
    stopped = wanted;
    sim.aircraft.engine.idleHold = wanted ? hint : null;
    if (wanted) failEngine(sim, ENGINE_SHUT_DOWN);
    else restoreEngine(sim);
  }

  return { set, release: () => set(false) };
}

/** Is the engine running? */
export function engineRunning(sim) {
  return sim.aircraft.engine.running;
}

/**
 * Can the pilot not move the aircraft on the water now? The engine is off and will not start (a fuel leak not yet
 * mended: the aircraft service's trouble, 4.13; a rough engine that stopped and has not rested), or a mission holds
 * it stopped (sim.aircraft.engine.idleHold). An engine the pilot merely switched off can be started: not this.
 */
export function pilotCannotTaxi(sim) {
  const engine = sim.aircraft.engine;
  if (engine.running) return false;
  if (engine.idleHold) return true;
  const service = sim.service('aircraft');
  const trouble = service && service.trouble ? service.trouble() : null;
  if (!trouble) return false;
  return trouble.kind === 'leak' || (trouble.kind === 'rough' && Boolean(trouble.stopped));
}
