'use strict';
/* Aircraft values the flight physics reads and features write (sim.aircraft).
   Defaults reproduce the original fixed aircraft: 1900 kg all-up, engine always
   available at full rated power, lift and drag scales of exactly 1 (a multiplication
   by 1 changes no bit, so the default flight is the original one). Pure data plus small helpers. */
(function () {
  // DHC-2-class floatplane. The three masses add up to the original 1900 kg.
  const EMPTY_MASS_KG = 1560;
  const DEFAULT_PAYLOAD_KG = 160; // pilot and one passenger
  const DEFAULT_FUEL_KG = 180;
  const FUEL_CAPACITY_KG = 260;
  // physics stays stable above this; a bad value from a feature must not blow up the sim
  const MIN_TOTAL_MASS_KG = 800;

  function createAircraft() {
    return {
      emptyMassKg: EMPTY_MASS_KG,
      payloadKg: DEFAULT_PAYLOAD_KG, // people and cargo
      fuelKg: DEFAULT_FUEL_KG,
      fuelCapacityKg: FUEL_CAPACITY_KG,
      engine: {
        running: true, // false: no thrust, propeller winds down
        powerScale: 1, // multiplies available thrust; 1 = rated power
        // null, or the words to show: a mission has stopped the engine on purpose and holds the power lever at
        // idle until it starts it again (people on the floats). The core keeps the lever at 0 meanwhile.
        idleHold: null,
        // true while the pilot has the engine switched off (STOP, or a cold start): the core holds the lever at idle
        switchedOff: false,
        // true for one frame when the pilot starts the engine: the core puts the power lever to idle then
        idleStart: false,
        // 0..1, sound and picture only (the physics never reads it): how rough the engine runs. The note and the
        // tachometer hunt and the picture shakes a little; the power it has lost is in powerScale.
        roughness: 0,
      },
      // null, or { x, z, headingDeg, pullMs? }: a line made fast to a dock (people or freight going between a float and
      // the deck). The physics holds the aircraft there against wind, waves and current (aircraftMooringSpeed,
      // aircraftMooringTurn) and lets go (sets it back to null) as soon as the pilot opens the throttle above idle.
      // pullMs: the aircraft is drawn in to that place by the line no faster than this (people hauling it to the deck).
      moor: null,
      // the type the physics flies (js/api/airframes.js: its floats, its wing, where it touches a dock); an unknown
      // name is the standard one. The drawn model is the look's `model` (aircraftLook below).
      airframe: window.SeaplaneApi.DEFAULT_AIRFRAME,
      liftScale: 1, // multiplies the wing's lift coefficient; 1 = the original wing (a STOL kit, a bigger wing: above 1)
      dragScale: 1, // multiplies the airframe's parasite drag; 1 = the original airframe (fairings: below 1)
      /** All-up mass in kg used by the physics this step. */
      totalMassKg: function () {
        return totalMassKg(this);
      },
      /** Thrust multiplier used by the physics this step: 0 when the engine is not running. */
      thrustScale: function () {
        return thrustScale(this);
      },
    };
  }

  function totalMassKg(aircraft) {
    const mass = aircraft.emptyMassKg + aircraft.payloadKg + aircraft.fuelKg;
    return mass > MIN_TOTAL_MASS_KG ? mass : MIN_TOTAL_MASS_KG; // also catches NaN
  }

  function thrustScale(aircraft) {
    const scale = aircraft.engine.powerScale;
    return aircraft.engine.running && scale > 0 ? scale : 0; // also catches NaN
  }

  /** A scale a feature wrote, or 1 for anything that is not a positive number (the physics must not blow up). */
  function scaleOr1(value) {
    return value > 0 && value < Infinity ? value : 1; // also catches NaN
  }

  /* ---- the look: proportions and paint (drawn by js/core/aircraft-look.js; the physics never reads it) ---- */
  const LOOK_SCALE_MIN = 0.5; // beyond these the model stops looking like an aircraft on its floats
  const LOOK_SCALE_MAX = 2;
  const PAINT_PARTS = ['body', 'accent', 'trim', 'nose'];
  const COLOR_MAX = 0xffffff;

  function lookScale(value) {
    return value >= LOOK_SCALE_MIN && value <= LOOK_SCALE_MAX ? value : 1; // also catches NaN
  }

  /** The paint parts given as 0xRRGGBB numbers, or null when none is: a part left out keeps the original colour. */
  function lookPaint(paint) {
    const out = {};
    let any = false;
    for (const part of PAINT_PARTS) {
      const color = paint ? paint[part] : null;
      if (!Number.isInteger(color) || color < 0 || color > COLOR_MAX) continue;
      out[part] = color;
      any = true;
    }
    return any ? out : null;
  }

  /**
   * A look made safe: { model, span, length, paint }. model: the airframe drawn (js/api/airframes.js: 'beaver',
   * 'seaeagle'; anything else is the Beaver). span scales the model sideways and in height, length along the
   * fuselage (1 = the original; out of range or not a number reads as 1). paint: null (the original paint) or
   * { body, accent, trim, nose } as 0xRRGGBB, any of them left out. aircraftLook(null) is the default look.
   */
  function aircraftLook(spec) {
    const look = spec && typeof spec === 'object' ? spec : {};
    return { model: window.SeaplaneApi.airframeId(look.model), span: lookScale(look.span), length: lookScale(look.length), paint: lookPaint(look.paint) };
  }

  /* ---- moored to a dock: sim.aircraft.moor (ARCHITECTURE 4.5) ---- */
  const MOOR = Object.freeze({
    /** the line takes up the aircraft's way over this long (1/s): its speed goes toward the line's at this rate */
    holdRate: 4,
    /** off the place it was made fast at, it is drawn back at this speed per metre (1/s), at most maxPullMs */
    pull: 1.5,
    maxPullMs: 0.5,
    /** turned off the heading it was made fast at, it is turned back at this rate per radian (1/s), reached at turnRate */
    turnGain: 2,
    turnRate: 3,
    /** the pilot opening the throttle above this lets the line go; so does the aircraft put this far away (m) */
    letGoThrottle: 0.05,
    letGoM: 6,
    /** a line's own pullMs (drawing the aircraft in from a few metres off) may be at most this (m/s) */
    maxLinePullMs: 1,
  });

  /** The mooring a feature wrote, or null when there is none (or it is not a place and a heading). */
  function aircraftMooring(aircraft) {
    const moor = aircraft && aircraft.moor;
    if (!moor || !Number.isFinite(moor.x) || !Number.isFinite(moor.z) || !Number.isFinite(moor.headingDeg)) return null;
    return moor;
  }

  /** How fast the line may draw the aircraft in (m/s): the line's own pullMs (up to maxLinePullMs), else maxPullMs. */
  function mooringPullMs(moor) {
    const pullMs = moor.pullMs;
    return pullMs > 0 && pullMs <= MOOR.maxLinePullMs ? pullMs : MOOR.maxPullMs; // also catches NaN and undefined
  }

  /**
   * The aircraft's speed over the water with the line made fast, one step on: from (vx, vz) toward the speed that
   * brings it back to where it was made fast (or draws it in there, a line made fast some metres off: at most
   * moor.pullMs). Writes out.x, out.z (m/s) and returns out.
   */
  function aircraftMooringSpeed(moor, x, z, vx, vz, dt, out) {
    let px = (moor.x - x) * MOOR.pull;
    let pz = (moor.z - z) * MOOR.pull;
    const pullMs = Math.hypot(px, pz);
    const maxMs = mooringPullMs(moor);
    if (pullMs > maxMs) {
      px *= maxMs / pullMs;
      pz *= maxMs / pullMs;
    }
    const k = 1 - Math.exp(-dt * MOOR.holdRate);
    out.x = vx + (px - vx) * k;
    out.z = vz + (pz - vz) * k;
    return out;
  }

  /** How fast the heading turns with the line made fast (rad/s, + as the heading grows), one step on from `rate`. */
  function aircraftMooringTurn(moor, headingDeg, rate, dt) {
    const offRad = ((((moor.headingDeg - headingDeg) % 360) + 540) % 360 - 180) * Math.PI / 180;
    return rate + (offRad * MOOR.turnGain - rate) * (1 - Math.exp(-dt * MOOR.turnRate));
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.aircraftMooring = aircraftMooring;
  window.SeaplaneApi.aircraftMooringSpeed = aircraftMooringSpeed;
  window.SeaplaneApi.aircraftMooringTurn = aircraftMooringTurn;
  window.SeaplaneApi.MOOR = MOOR;
  window.SeaplaneApi.aircraftLook = aircraftLook;
  window.SeaplaneApi.createAircraft = createAircraft;
  window.SeaplaneApi.aircraftTotalMassKg = totalMassKg;
  window.SeaplaneApi.aircraftThrustScale = thrustScale;
  window.SeaplaneApi.aircraftLiftScale = function (aircraft) { return scaleOr1(aircraft.liftScale); };
  window.SeaplaneApi.aircraftDragScale = function (aircraft) { return scaleOr1(aircraft.dragScale); };
  window.SeaplaneApi.MIN_TOTAL_MASS_KG = MIN_TOTAL_MASS_KG;
})();
