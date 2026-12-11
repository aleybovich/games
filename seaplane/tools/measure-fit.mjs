// Measures what an airframe fit (aircraft.fit: an upgrade, another aircraft type) does in the real flight
// physics, headless through the test harness: the take-off run at a given load (flaps 15, still air) and
// the level cruise speed at 80 % power. Use it when changing the numbers in
// js/features/career/hangar-config.js, so the effects quoted in the hangar stay true.
//   node tools/measure-fit.mjs                 the hangar's aircraft and upgrades
//   node tools/measure-fit.mjs '{"liftScale":1.2}' 400      one fit (JSON) with 400 kg of cargo
import { launchGame } from '../tests/harness/game.mjs';
import { PLANES, UPGRADES } from '../js/features/career/hangar-config.js';
import { capacityOf, fitOf } from '../js/features/career/hangar-model.js';

/** Page side: the pilot alone, `cargoKg` aboard, the fit fitted; a standard take-off, then 80 % power held level. */
function measure([fit, cargoKg]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const service = sim.service('aircraft');
  const home = sim.world.home;
  const prepare = reset => {
    sim.debug.reset(reset);
    service.fit(fit);
    service.setCrew(80);
    if (cargoKg > 0) service.load({ kg: cargoKg, label: 'Test cargo' });
  };
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

  // take-off: full power, flaps 15, rotate at 90 % of the lift-off speed for this mass and wing, hold 8 degrees
  prepare({ x: home.x, z: home.z, headingDeg: home.heading / D2R });
  const massKg = sim.aircraft.totalMassKg();
  const rotateKt = 55 * Math.sqrt(massKg / 1900 / (sim.aircraft.liftScale || 1));
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 1 });
  sim.debug.advance(1);
  const estimateM = service.estimateRun({}); // the aircraft service's estimate for this mass and fit, in still air
  sim.debug.setControls(null);
  const start = { x: sim.plane.pos.x, z: sim.plane.pos.z };
  let takeoff = null;
  const stop = sim.on('takeoff', event => { takeoff = event; });
  let rotated = false;
  sim.debug.setPilot((dt, plane) => {
    if (plane.kt > rotateKt) rotated = true;
    return { pitch: rotated ? clamp((8 * D2R - plane.pitch) * 3, 0.5) : 0, roll: 0, yaw: 0, throttle: 1, flaps: 1 };
  });
  for (let t = 0; t < 150 && !takeoff && sim.mode() === 'fly'; t += 0.5) sim.debug.advance(0.5);
  stop();
  const runM = takeoff ? Math.hypot(takeoff.x - start.x, takeoff.z - start.z) : null;

  // cruise: level and well above every ridge, 80 % power, flaps up; the airspeed once it has settled
  const CRUISE_HEIGHT_M = 2000;
  prepare({ x: home.x, z: home.z, y: CRUISE_HEIGHT_M, speed: 55, headingDeg: home.heading / D2R });
  let wantedPitch = 0.03; // eased towards the attitude that holds the height
  sim.debug.setPilot((dt, plane) => {
    const wantedVs = clamp((CRUISE_HEIGHT_M - plane.pos.y) * 0.1, 2);
    wantedPitch = clamp(wantedPitch + (wantedVs - plane.vs) * 0.01 * dt, 0.2);
    return { pitch: clamp((wantedPitch - plane.pitch) * 3, 0.5), roll: clamp(-plane.bank * 2, 0.3), yaw: 0, throttle: 0.8, flaps: 0 };
  });
  sim.debug.advance(90);
  let sum = 0;
  for (let i = 0; i < 20; i++) {
    sim.debug.advance(1);
    sum += sim.plane.kt;
  }
  sim.debug.setPilot(null);
  return { massKg, runM, liftoffKt: takeoff ? takeoff.ias / 0.514444 : null, estimateM, cruiseKt: sum / 20, crashed: sim.plane.crashed };
}

function row(name, result) {
  const run = result.runM == null ? 'no lift-off' : result.runM.toFixed(0) + ' m (estimate ' + result.estimateM.toFixed(0) + ' m) at ' + result.liftoffKt.toFixed(0) + ' kt';
  console.log(`${name.padEnd(34)} ${result.massKg.toFixed(0)} kg  take-off ${run}  cruise ${result.cruiseKt.toFixed(0)} kt${result.crashed ? '  CRASHED' : ''}`);
}

/** The cases of the hangar: each aircraft empty and full, then the first aircraft with each upgrade, full. */
function hangarCases(defaultFit) {
  const cases = [];
  for (const plane of Object.values(PLANES)) {
    const hangar = { plane: plane.id, planes: [plane.id], upgrades: [] };
    cases.push([plane.name + ', empty', fitOf(hangar, defaultFit), 0]);
    cases.push([plane.name + ', full', fitOf(hangar, defaultFit), capacityOf(hangar).cargoKg]);
  }
  const first = Object.keys(PLANES)[0];
  for (const upgrade of UPGRADES) {
    const hangar = { plane: first, planes: [first], upgrades: [upgrade.id] };
    cases.push([PLANES[first].name + ' + ' + upgrade.name + ', full', fitOf(hangar, defaultFit), capacityOf(hangar).cargoKg]);
  }
  return cases;
}

// Trim Manual at take-off trim: the scripted pilot measures the flight model itself, not what Auto trim adds.
const game = await launchGame({ storage: { 'ff.set.trim': '"manual"' } });
try {
  await game.startTask('free', { seed: 1 });
  const defaultFit = await game.evaluate(() => window.SeaplaneSim.service('aircraft').defaultFit());
  const cases = process.argv[2] ? [['fit ' + process.argv[2], JSON.parse(process.argv[2]), Number(process.argv[3]) || 0]] : hangarCases(defaultFit);
  for (const [name, fit, cargoKg] of cases) row(name, await game.evaluate(measure, [fit, cargoKg]));
} finally {
  await game.close();
}
