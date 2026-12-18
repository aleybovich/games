// A flight snapshot from a body's state: what the autopilot, the plan, the avoidance and the views read. Pure: it
// reads plain numbers (the state's vectors are read by their x, y, z only).

import { UNITS } from './config.js';

const R2D = 180 / Math.PI;

/** An empty snapshot, to be filled by readFlight. */
export function createFlight() {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    heightM: 0, headingDeg: 0, trackDeg: 0, pitchDeg: 0, bankDeg: 0, pitchRateRad: 0,
    kt: 0, iasMs: 0, gsMs: 0, vsMs: 0, onWater: true, waterS: 0, airS: 0,
    throttle: 0, rpm: 0, windX: 0, windZ: 0, crashed: false, stall: false,
  };
}

/** Fills f from a flight state (the fields of sim.world.createAircraftBody's state) and returns it. */
export function readFlight(s, f) {
  f.x = s.pos.x;
  f.y = s.pos.y;
  f.z = s.pos.z;
  f.vx = s.vel.x;
  f.vy = s.vel.y;
  f.vz = s.vel.z;
  f.heightM = s.pos.y - UNITS.FLOAT_DEPTH_M;
  f.headingDeg = s.heading;
  f.gsMs = Math.hypot(s.vel.x, s.vel.z);
  f.trackDeg = f.gsMs > 0.5 ? (Math.atan2(s.vel.x, -s.vel.z) * R2D + 360) % 360 : s.heading;
  f.pitchDeg = s.pitch * R2D;
  f.bankDeg = s.bank * R2D;
  f.pitchRateRad = s.w.x;
  f.iasMs = s.ias;
  f.kt = s.ias * UNITS.KT_PER_MS;
  f.vsMs = s.vel.y;
  f.onWater = s.onWater;
  f.waterS = s.waterT;
  f.airS = s.airT;
  f.throttle = s.throttle;
  f.rpm = s.rpm;
  f.windX = s.wind.x;
  f.windZ = s.wind.z;
  f.crashed = s.crashed;
  f.stall = s.stall;
  return f;
}
