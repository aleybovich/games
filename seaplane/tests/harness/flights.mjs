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

/**
 * Flies a straight-in approach and landing on `headingDeg` from 900 m out and 40 m up, aimed at `at`
 * ({ x, z }, the middle of the bay unless given)
 * (flaps 30, 28% power, flare at 6 m, idle on the water with the stick held back), then lets the aircraft run out.
 * technique: 'straight' ignores any crosswind; 'wing-low' holds the ground track with bank
 * and the nose along the track with rudder, as a pilot does in a crosswind.
 * Returns { touchdown, rollOutM, crashed, crashReason, state }; touchdown is null when the
 * aircraft never reached the water in 70 s, rollOutM is the distance from touchdown to
 * walking pace (null when it never slowed down).
 */
export function flyLanding([headingDeg, technique, at = { x: 0, z: 0 }]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const START_BACK_M = 900;
  const START_HEIGHT_M = 40;
  const APPROACH_MS = 36;
  const FLARE_HEIGHT_M = 6;
  const APPROACH_THROTTLE = 0.28; // a powered approach on a shallow path down to the flare (about 52 kt at touchdown)
  const RUN_OUT_PITCH = 0.5; // stick held well back on the water, so the nose does not dig in at speed
  const SLOW_MS = 3;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const offBy = (deg, wanted) => ((deg - wanted + 540) % 360) - 180;
  const headingRad = headingDeg * D2R;
  sim.debug.reset({
    x: at.x - Math.sin(headingRad) * START_BACK_M, z: at.z + Math.cos(headingRad) * START_BACK_M, headingDeg, y: START_HEIGHT_M, speed: APPROACH_MS,
  });
  let touchdown = null;
  const stopListening = sim.on('touchdown', event => {
    touchdown = touchdown || { ...event, heading: sim.plane.heading };
  });
  sim.debug.setPilot((dt, plane) => {
    const height = plane.pos.y - 2.2;
    const headingOff = offBy(plane.heading, headingDeg);
    if (plane.onWater) return { pitch: RUN_OUT_PITCH, roll: 0, yaw: clamp(-headingOff * 0.1, 1), throttle: 0, flaps: 2 };
    const attitude = (height < FLARE_HEIGHT_M ? 5 : 1) * D2R;
    const throttle = height < FLARE_HEIGHT_M ? 0 : APPROACH_THROTTLE;
    const command = { pitch: clamp((attitude - plane.pitch) * 3, 0.5), roll: 0, yaw: 0, throttle, flaps: 2 };
    if (technique === 'wing-low') {
      const trackOff = offBy(Math.atan2(plane.vel.x, -plane.vel.z) / D2R, headingDeg);
      command.roll = clamp(-trackOff * 0.06, 0.35);
      command.yaw = clamp(-headingOff * 0.2, 1);
    }
    return command;
  });
  let stoppedAt = null;
  for (let t = 0; t < 70 && sim.mode() === 'fly'; t += 0.25) {
    sim.debug.advance(0.25);
    if (touchdown && !stoppedAt && sim.plane.groundSpeed < SLOW_MS) stoppedAt = { x: sim.plane.pos.x, z: sim.plane.pos.z };
  }
  stopListening();
  sim.debug.setPilot(null);
  const state = sim.debug.snapshot();
  return {
    touchdown,
    rollOutM: touchdown && stoppedAt ? Math.hypot(stoppedAt.x - touchdown.x, stoppedAt.z - touchdown.z) : null,
    crashed: state.crashed,
    crashReason: state.crashReason,
    state,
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

/**
 * Measures a take-off run from rest at the home dock, flown like flyTakeoff (full throttle,
 * rotate at 55 kt, hold 8 degrees nose-up) with the flap notch given, at an all-up mass
 * (payload adjusted, default fuel; or cargoKg put aboard through the aircraft service) and in a steady wind blowing straight down the run
 * (headwindMs > 0 into the nose, < 0 from behind). Leaves the steady wind installed.
 * Returns { runM, ias, gs, massKg, estimateM } or null when it never lifted off; estimateM
 * is the aircraft service's takeoffRun() at the start (null without the service).
 */
export function measureTakeoff({ massKg, cargoKg, flaps = 1, headwindMs = 0, maxSeconds = 150 }) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const ROTATE_KT = 55;
  const CLIMB_PITCH = 8 * D2R;
  const home = sim.world.home;
  const headingRad = home.heading;
  const airX = -Math.sin(headingRad) * headwindMs;
  const airZ = Math.cos(headingRad) * headwindMs;
  sim.env.wind = (x, y, z, t, out) => {
    out.x = airX;
    out.y = 0;
    out.z = airZ;
    return out;
  };
  sim.debug.reset({ x: home.x, z: home.z, headingDeg: headingRad / D2R });
  if (massKg) sim.aircraft.payloadKg = massKg - sim.aircraft.emptyMassKg - sim.aircraft.fuelKg;
  if (cargoKg) sim.service('aircraft').load({ kg: cargoKg, label: 'Test cargo' });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps });
  sim.debug.advance(1); // flaps out, wind read at the aircraft
  const service = sim.service('aircraft');
  const estimateM = service ? service.takeoffRun() : null;
  sim.debug.setControls(null);
  const start = { x: sim.plane.pos.x, z: sim.plane.pos.z };
  let takeoff = null;
  const stopListening = sim.on('takeoff', event => {
    takeoff = event;
  });
  let rotated = false;
  sim.debug.setPilot((dt, plane) => {
    if (plane.kt > ROTATE_KT) rotated = true;
    const pitch = rotated ? Math.max(-0.5, Math.min(0.5, (CLIMB_PITCH - plane.pitch) * 3)) : 0;
    return { pitch, roll: 0, yaw: 0, throttle: 1, flaps };
  });
  for (let t = 0; t < maxSeconds && !takeoff && sim.mode() === 'fly'; t += 0.5) sim.debug.advance(0.5);
  stopListening();
  sim.debug.setPilot(null);
  if (!takeoff) return null;
  return {
    runM: Math.hypot(takeoff.x - start.x, takeoff.z - start.z),
    ias: takeoff.ias,
    gs: takeoff.gs,
    massKg: sim.plane.massKg,
    estimateM,
  };
}
