'use strict';
/* Other aircraft in the world (ARCHITECTURE 4.26): sim.world.createAircraftBody, a body that the core's own flight
   model steps (js/core/physics.js stepAircraft, the player's model, the same code path), and sim.world.aircraftCopy,
   a copy of the aircraft model with its own paint (js/core/aircraft-copies.js). Loaded after the core files it reads. */
(function () {
  /** How fast the controls follow a command, 1/s: as the player's stick (js/core/input.js readInput). */
  const CONTROL_FOLLOW_PER_S = 9;
  const FLAP_NOTCHES = 2;

  function ease(from, to, share) {
    return from + (to - from) * share;
  }

  /* ---- a body's flight kept and put back (a rewind: sim.addRewindState of whoever flies the body) ---- */

  /** The fields of a flight state: the vectors and the quaternion (copied into), and the plain values (assigned). */
  const STATE_VECTORS = [];
  const STATE_VALUES = [];
  (function sortStateFields() {
    const fresh = newFlightState();
    for (const key in fresh) (fresh[key] && typeof fresh[key].copy === 'function' ? STATE_VECTORS : STATE_VALUES).push(key);
  })();

  /** lastTouch and liftoff are records made anew at each touchdown and lift-off, never changed: kept as they are. */
  function copyFlightState(from, to) {
    for (let i = 0; i < STATE_VALUES.length; i++) to[STATE_VALUES[i]] = from[STATE_VALUES[i]];
    for (let i = 0; i < STATE_VECTORS.length; i++) to[STATE_VECTORS[i]].copy(from[STATE_VECTORS[i]]);
  }

  /**
   * A place for the whole flight of any body at one moment (body.capture fills it, body.restore puts it back): the
   * flight state, the smoothed controls, the engine, the mass, the trim, and the hold the ground has on each float
   * point. Made once; filling it allocates nothing (but the float points' places, the first time a body is kept in it).
   */
  function createBodySnapshot() {
    return { st: newFlightState(), ctrl: { pitch: 0, roll: 0, yaw: 0 }, power: 1, mass: 0, trim: 0, grips: [], dryRunM: 0, dryS: 0 };
  }

  /** The first `count` grips of `from` into `to`. */
  function copyGrips(from, to, count) {
    for (let i = 0; i < count; i++) {
      to[i].on = from[i].on;
      to[i].x = from[i].x;
      to[i].y = from[i].y;
      to[i].z = from[i].z;
    }
  }

  function captureBody(B, snapshot) {
    copyFlightState(B.st, snapshot.st);
    snapshot.ctrl.pitch = B.ctrl.pitch;
    snapshot.ctrl.roll = B.ctrl.roll;
    snapshot.ctrl.yaw = B.ctrl.yaw;
    snapshot.power = B.power;
    snapshot.mass = B.mass;
    snapshot.trim = B.trim;
    while (snapshot.grips.length < B.grips.length) snapshot.grips.push(createGroundGrip());
    copyGrips(B.grips, snapshot.grips, B.grips.length);
    snapshot.dryRunM = B.groundRun.dryRunM;
    snapshot.dryS = B.groundRun.dryS;
    return snapshot;
  }

  /** The body as the snapshot has it: a wreck since then flies again, floats aground are aground as they were. */
  function restoreBody(B, snapshot) {
    copyFlightState(snapshot.st, B.st);
    B.ctrl.pitch = snapshot.ctrl.pitch;
    B.ctrl.roll = snapshot.ctrl.roll;
    B.ctrl.yaw = snapshot.ctrl.yaw;
    B.power = snapshot.power;
    B.mass = snapshot.mass;
    B.trim = snapshot.trim;
    releaseBodyFloats(B);
    if (snapshot.grips.length >= B.grips.length) copyGrips(snapshot.grips, B.grips, B.grips.length);
    B.groundRun.dryRunM = snapshot.dryRunM;
    B.groundRun.dryS = snapshot.dryS;
  }

  /**
   * A body flown by the core's flight model. spec: { massKg } (default 1900), { airframe } (js/api/airframes.js, the
   * Beaver's when left out) and the type's fit { powerScale, liftScale, dragScale } (factors on the engine's thrust,
   * the wing's lift and the airframe's drag, as the aircraft service's fit gives the player's: 4.13; 1 when left out).
   * The state is live and read only; change it only through the methods.
   */
  function createBodyHandle(spec) {
    const B = createAircraftBody(spec); // the core's (js/core/physics.js)
    const handle = {
      /** The flight state, the same fields as the player's (sim.debug.snapshot names them): pos, vel, q, w, ias, vs,
       *  gs, heading (degrees), pitch, bank (radians), alpha, stall, onWater, crashed, crashReason, rpm, throttle,
       *  flaps, flapPos, time, airT, waterT, lastTouch, flying, wind. */
      state: B.st,
      /** The smoothed stick and rudder { pitch, roll, yaw } (-1..1), as the controls stand now. */
      controls: B.ctrl,
      /** In the air at pos { x, y, z }, level along headingDeg at airspeedMs; timeS: the world clock. */
      placeAirborne(pos, headingDeg, airspeedMs, timeS) {
        placeBodyAirborne(B, new THREE.Vector3(pos.x, pos.y, pos.z), headingDeg * D2R, airspeedMs, timeS);
      },
      /** At rest on the water at { x, z }, its nose along headingDeg, engine idling. */
      placeOnWater(pos, headingDeg, timeS) {
        placeBodyOnWater(B, pos.x, pos.z, headingDeg * D2R, timeS);
      },
      /**
       * A pilot's hands for the next dt seconds: { pitch, roll, yaw } -1..1 (the stick eases toward them as the
       * player's does), throttle 0..1, flaps 0, 1 or 2.
       */
      command(c, dt) {
        const share = 1 - Math.exp(-dt * CONTROL_FOLLOW_PER_S);
        B.ctrl.pitch = ease(B.ctrl.pitch, clamp(c.pitch || 0, -1, 1), share);
        B.ctrl.roll = ease(B.ctrl.roll, clamp(c.roll || 0, -1, 1), share);
        B.ctrl.yaw = ease(B.ctrl.yaw, clamp(c.yaw || 0, -1, 1), share);
        if (c.throttle != null) B.st.throttle = clamp(c.throttle, 0, 1);
        if (c.flaps != null) B.st.flaps = clamp(Math.round(c.flaps), 0, FLAP_NOTCHES);
      },
      /** Elevator trim position -1 (nose down) .. 0 (take-off) .. 1 (nose up), as the player's trim wheel. */
      setTrim(position) {
        B.trim = trimAlphaRad(clamp(position, -1, 1), TRIM_CFG);
      },
      /** Engine running (true) or stopped (false): with it stopped the propeller winds down and pushes nothing. */
      setEngine(on) {
        B.power = on ? 1 : 0;
      },
      engineOn() {
        return B.power > 0;
      },
      setMassKg(kg) {
        if (kg > 0) B.mass = kg;
      },
      /** Spray and foam from the floats, as the player's aircraft throws (only worth it near the camera). */
      setEffects(on) {
        B.effects = !!on;
      },
      /** Sets the body's clock (the water's and the wind's time) to the world's: call before a frame's steps. */
      setClock(timeS) {
        B.st.time = timeS;
      },
      /** One step of the flight model, dt seconds (the player's step is sim.debug.stepSeconds). */
      step(dt) {
        stepAircraft(B, dt);
      },
      /** fn(reason) when the body crashes (into the terrain, the water, a dock, a hard landing). */
      onCrash(fn) {
        B.onCrash = fn || null;
      },
      /** Makes it crash now (a collision the feature found): it stops flying and settles. */
      crash(reason) {
        crashBody(B, String(reason));
      },
      /** Fills `snapshot` (sim.world.createBodySnapshot) with the whole flight as it is now; allocates nothing. */
      capture(snapshot) {
        return captureBody(B, snapshot);
      },
      /** Puts the flight back as `snapshot` has it (a rewind): the same place, speed, attitude, controls and engine. */
      restore(snapshot) {
        restoreBody(B, snapshot);
      },
    };
    return handle;
  }

  /**
   * A copy of the aircraft model (js/core/aircraft-copies.js), not yet in the scene:
   * { root, setLook, setRegistration, registration, animate, dispose }. registration: { text, ink } (ink 0xRRGGBB),
   * the letters it wears where the player's aircraft wears its own; none: no letters.
   */
  function aircraftCopy(look, registration) {
    return buildAircraftCopy(look, registration);
  }

  Object.assign(SIM.world, {
    createAircraftBody: createBodyHandle,
    createBodySnapshot: createBodySnapshot,
    aircraftCopy: aircraftCopy,
  });
})();
