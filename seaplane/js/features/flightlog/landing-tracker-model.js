// Follows a landing from the touchdown until it is over, so that bounces, a harder second
// contact, a go-around or a crash become part of what is graded. Pure: no DOM, no BABYLON, no sim.
import { BOUNCE_MIN_AIR_S, GO_AROUND_S, MS_TO_FPM, MS_TO_KT, RAD_TO_DEG, SETTLE_S } from './config.js';

const DEG_TO_RAD = Math.PI / 180;

function sinkFpm(verticalSpeedMs) {
  const sink = -verticalSpeedMs * MS_TO_FPM;
  return sink > 0 ? sink : 0;
}

/** Speed along the aircraft's right-hand side of a horizontal vector, for an aircraft on `headingDeg`. */
function rightComponent(x, z, headingDeg) {
  const heading = headingDeg * DEG_TO_RAD;
  return x * Math.cos(heading) + z * Math.sin(heading);
}

/**
 * The gradeable facts of a touchdown.
 * touch: the core's touchdown event { x, z, vs, ias, gs, time, pitch, bank } (m, m/s, radians).
 * motion: { velX, velZ, headingDeg, windX, windZ }: ground velocity, heading and air velocity then.
 */
export function touchdownFacts(touch, motion) {
  return {
    sinkFpm: sinkFpm(touch.vs),
    pitchDeg: touch.pitch * RAD_TO_DEG,
    bankDeg: touch.bank * RAD_TO_DEG,
    speedKt: touch.ias * MS_TO_KT,
    groundSpeedKt: touch.gs * MS_TO_KT,
    driftKt: rightComponent(motion.velX, motion.velZ, motion.headingDeg) * MS_TO_KT,
    // air moving to the right means the wind comes from the left: positive
    crosswindKt: rightComponent(motion.windX || 0, motion.windZ || 0, motion.headingDeg) * MS_TO_KT,
    bounces: 0,
    crashed: false,
    crashReason: '',
    touchAndGo: false,
    x: touch.x,
    z: touch.z,
    time: touch.time,
  };
}

export function createLandingTracker() {
  let facts = null;
  let waterS = 0;
  let airS = 0;
  let inBounce = false;
  let lastAirVerticalSpeedMs = 0;

  /** Starts following a landing. `touchFacts` comes from touchdownFacts(). */
  function begin(touchFacts) {
    facts = Object.assign({}, touchFacts);
    waterS = 0;
    airS = 0;
    inBounce = false;
    lastAirVerticalSpeedMs = 0;
  }

  function isActive() {
    return facts !== null;
  }

  function onWaterFor(seconds) {
    if (inBounce) facts.sinkFpm = Math.max(facts.sinkFpm, sinkFpm(lastAirVerticalSpeedMs));
    inBounce = false;
    airS = 0;
    waterS += seconds;
    return waterS >= SETTLE_S ? 'settled' : null;
  }

  function inAirFor(seconds, verticalSpeedMs) {
    waterS = 0;
    airS += seconds;
    lastAirVerticalSpeedMs = verticalSpeedMs;
    if (!inBounce && airS >= BOUNCE_MIN_AIR_S) {
      inBounce = true;
      facts.bounces += 1;
    }
    return airS >= GO_AROUND_S ? 'gone' : null;
  }

  /**
   * Advances by `seconds`. Returns null while the landing is still going on, 'settled' when
   * the aircraft has stayed on the water, 'gone' when it flew off again (touch-and-go).
   */
  function update(seconds, onWater, verticalSpeedMs) {
    if (!facts) return null;
    return onWater ? onWaterFor(seconds) : inAirFor(seconds, verticalSpeedMs);
  }

  /**
   * Ends the landing and returns its facts. outcome: 'settled', 'gone' (the last excursion was
   * the departure, not a bounce) or 'crashed' (pass the reason).
   */
  function finish(outcome, crashReason) {
    const done = facts;
    facts = null;
    if (!done) return null;
    if (outcome === 'gone') {
      done.touchAndGo = true;
      done.bounces = Math.max(0, done.bounces - 1);
    }
    if (outcome === 'crashed') {
      done.crashed = true;
      done.crashReason = crashReason || '';
    }
    return done;
  }

  /** Drops a landing that can no longer be judged (the aircraft was moved somewhere else). */
  function cancel() {
    facts = null;
  }

  return { begin, isActive, update, finish, cancel };
}
