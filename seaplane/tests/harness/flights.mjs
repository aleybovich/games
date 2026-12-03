// Page-side helpers shared by the e2e tests. Each function is passed to
// game.evaluate(), so it runs inside the page and must be self-contained
// (no closures over this module). `window.SeaplaneSim` is the public API.

/**
 * Flies a standard take-off from where the aircraft sits: full throttle, flaps 15,
 * rotate at 55 kt indicated, hold 8 degrees nose-up. Stops when the core announces
 * the take-off (or after maxSeconds). Returns the take-off event plus the length of
 * the run in metres, or null when the aircraft never left the water.
 */
export function flyTakeoff(maxSeconds = 90) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const ROTATE_KT = 55;
  const CLIMB_PITCH = 8 * D2R;
  const start = { x: sim.plane.pos.x, z: sim.plane.pos.z };
  let takeoff = null;
  const stopListening = sim.on('takeoff', event => {
    takeoff = event;
  });
  let rotated = false;
  sim.debug.setPilot((dt, plane) => {
    if (plane.kt > ROTATE_KT) rotated = true;
    const pitch = rotated ? Math.max(-0.5, Math.min(0.5, (CLIMB_PITCH - plane.pitch) * 3)) : 0;
    return { pitch, roll: 0, yaw: 0, throttle: 1, flaps: 1 };
  });
  for (let t = 0; t < maxSeconds && !takeoff && sim.mode() === 'fly'; t += 0.5) sim.debug.advance(0.5);
  stopListening();
  sim.debug.setPilot(null);
  if (!takeoff) return null;
  return {
    runM: Math.hypot(takeoff.x - start.x, takeoff.z - start.z),
    liftoffTime: takeoff.time,
    ias: takeoff.ias,
    gs: takeoff.gs,
    state: sim.debug.snapshot(),
  };
}

/** Puts every environment and aircraft value back to its default (still air, 1900 kg, engine running). */
export function restoreDefaults() {
  const sim = window.SeaplaneSim;
  const fresh = window.SeaplaneApi.createAircraft();
  sim.env.wind = window.SeaplaneApi.calmWind;
  sim.env.sea.swellScale = 1;
  sim.aircraft.emptyMassKg = fresh.emptyMassKg;
  sim.aircraft.payloadKg = fresh.payloadKg;
  sim.aircraft.fuelKg = fresh.fuelKg;
  sim.aircraft.engine.running = true;
  sim.aircraft.engine.powerScale = 1;
  sim.debug.setPilot(null);
}
