// How a 125 cc automatic scooter rides: throttle through a CVT, brakes, steering that turns into lean with speed,
// rolling back with your feet when stopped. Pure: no three.js, no DOM (tests/physics.test.mjs runs it in Node).
// Frame: x east, z south; yaw 0 faces +z and the forward vector is (sin yaw, cos yaw). Turning left raises yaw.
// lean > 0 is leaning to the rider's right. Speeds in m/s, angles in radians.
(function (root) {
  'use strict';
  const G = 9.81;
  const PARAMS = {
    wheelbase: 1.28,
    wheelRadius: 0.29,
    vmax: 23,              // the curve tops out ~76 km/h with drag
    accel: 3.4,            // m/s² from a standstill at full throttle
    brake: 7.0,            // m/s² with both brakes
    engineBrake: 0.55,     // m/s² coasting
    rolling: 0.12,         // m/s² tyres on tarmac
    drag: 0.002,           // per metre: aerodynamic, v² term
    maxSteer: 0.62,        // handlebar lock at walking pace
    maxLean: 0.78,         // ~45°
    reverseSpeed: 1.1,     // pushing back with your feet
    idleRpm: 1600, redRpm: 8200,
  };

  function create(p = {}) {
    return { x: p.x || 0, y: p.y || 0, z: p.z || 0, yaw: p.yaw || 0, speed: 0, yawRate: 0, lean: 0, steer: 0,
             wheel: 0, rpm: PARAMS.idleRpm, vy: 0, footDown: 1, stoppedFor: 0, grip: 1 };
  }

  const approach = (v, target, rate, dt) => v + (target - v) * (1 - Math.exp(-rate * dt));

  /**
   * One step. input: {throttle 0..1, brake 0..1, steer -1 (left) .. 1 (right)}.
   * surface: {drag: extra rolling resistance m/s² (sand, grass), vmax: speed cap on it}.
   */
  function step(s, input, dt, surface = {}, P = PARAMS) {
    const throttle = Math.max(0, Math.min(1, input.throttle || 0)), brake = Math.max(0, Math.min(1, input.brake || 0));
    const steerIn = Math.max(-1, Math.min(1, input.steer || 0));
    const vmax = Math.min(P.vmax, surface.vmax || Infinity), extra = surface.drag || 0;
    let v = s.speed;

    // longitudinal
    if (v >= -0.05) {
      if (brake > 0.05 && v < 0.25 && throttle < 0.05) s.stoppedFor += dt; else s.stoppedFor = 0;
      if (s.stoppedFor > 0.45) {                       // held the brake at a standstill: walk it backwards
        v = approach(v, -P.reverseSpeed * brake, 3, dt);
      } else {
        const push = throttle * P.accel * Math.max(0, 1 - (v / vmax) ** 4);
        const resist = (v > 0 ? 1 : 0) * (P.rolling + extra + P.drag * v * v + (1 - throttle) * P.engineBrake * Math.min(1, v / 3));
        v += (push - resist - brake * P.brake * Math.min(1, v / 0.5 + 0.2)) * dt;
        if (v < 0 && s.speed >= 0) v = 0;              // brakes stop you, they do not reverse you
      }
    } else {                                           // rolling back
      if (throttle > 0.05) { v = approach(v, 0, 6, dt); if (v > -0.05) v = 0; s.stoppedFor = 0; }
      else if (brake > 0.05) v = approach(v, -P.reverseSpeed * brake, 3, dt);
      else v = approach(v, 0, 4, dt);
    }
    s.speed = v;

    // steering: at walking pace the bars turn the bike, at speed they set a lean and the lean sets the turn
    const av = Math.abs(v);
    const lowLimit = av * Math.tan(P.maxSteer) / P.wheelbase;            // what the bars can do
    const highLimit = G * Math.tan(P.maxLean) / Math.max(av, 0.1);        // what the lean can hold
    const speedSoften = 1 / (1 + Math.max(0, av - 12) * 0.06);           // calmer steering when fast
    const want = -steerIn * Math.min(lowLimit, highLimit) * speedSoften * Math.sign(v || 1) * s.grip;
    s.yawRate = approach(s.yawRate, want, av < 4 ? 9 : 5, dt);
    s.yaw += s.yawRate * dt;
    const leanWant = Math.max(-P.maxLean, Math.min(P.maxLean, Math.atan(-v * s.yawRate / G)));
    const footLean = s.footDown > 0.5 ? -0.07 : 0;                      // propped on the left foot
    s.lean = approach(s.lean, av < 1 ? footLean + leanWant * av : leanWant, 7, dt);
    const steerGeo = av > 0.3 ? Math.atan(s.yawRate * P.wheelbase / v) : 0;
    s.steer = approach(s.steer, av < 2 ? -steerIn * P.maxSteer * (1 - av / 2) + steerGeo * (av / 2) : steerGeo, 12, dt);

    s.x += Math.sin(s.yaw) * v * dt;
    s.z += Math.cos(s.yaw) * v * dt;
    s.wheel += v / P.wheelRadius * dt;
    s.footDown = approach(s.footDown, av < 0.9 && throttle < 0.2 ? 1 : 0, av < 0.9 ? 5 : 9, dt);

    // engine speed for the sound: the CVT holds revs up under throttle
    const rpmWant = P.idleRpm + throttle * (3600 + 2600 * Math.min(1, av / vmax)) + (1 - throttle) * 2200 * Math.min(1, av / vmax);
    s.rpm = approach(s.rpm, Math.min(P.redRpm, rpmWant), throttle > s.lastThrottle ? 6 : 3, dt);
    s.lastThrottle = throttle;
    return s;
  }

  /** A hit: n is the unit normal pushing the bike out. Glancing blows slide, head-on ones stop it. Returns the impact speed. */
  function hit(s, nx, nz) {
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), into = -(fx * nx + fz * nz) * Math.sign(s.speed || 1);
    if (into <= 0) return 0;
    const impact = Math.abs(s.speed) * into;
    s.speed *= into > 0.7 ? 0.05 : 1 - into * 0.75;
    s.yawRate *= 0.3;
    return impact;
  }

  const api = { PARAMS, create, step, hit };
  (root.DN = root.DN || {}).BikePhysics = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
