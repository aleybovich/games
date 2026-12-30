// The helicopter: how the stick becomes motion, the ground assist, landing and taking off, service on a pad,
// fuel, running dry, and the last seconds of a helicopter that has been shot down. Pure.
//
// Easy control is a rule of this model. The stick asks for rates and the helicopter holds what it has: left and
// right turn (the bank is worked out for the turn), forward and back change the speed along the nose, `lift`
// changes the height; let go, and speed and height stay. The assist keeps the wheels above HELI.SAFE_FLOOR_M
// unless the pilot is slow over land and asking to go down, which is how a landing is flown.
import { HELI, LOAD, BASE, FLIGHT, AUTOLAND, SOLID } from './config.js';
import { HALF_W_M, HALF_H_M } from './geo.js';
import { clamp, lerp, angleDelta } from './rng.js';
import { isPoint } from './places.js';
import { hurtHeli, headingOf } from './weapons.js';
import { worldOf } from './world.js';
import { autoStick } from './autopilot.js';
import { heliContact, heliInto, lookAhead, clearAgl, roofBelow, CRASH, STRIKE, BUMP } from './obstacles.js';

const TWO_PI = Math.PI * 2;
const DEG = Math.PI / 180;
const FUEL_SCALE = { off: 0, game: HELI.FUEL_TIME_SCALE, real: 1 };

const stick = { sx: 0, sy: 0, lift: 0 };     // the controls for this step: the pilot's, or the auto-land's

const unit = v => clamp(Number(v) || 0, -1, 1);
const follow = (value, goal, perS, dt) => value + (goal - value) * Math.min(1, perS * dt);

// ---- bases ------------------------------------------------------------------------------------------------------

export function baseById(state, id) {
  const bases = state.bases;
  for (let i = 0; i < bases.length; i++) if (bases[i].id === id) return bases[i];
  return null;
}
export const baseIsOpen = (state, base) => base.closedUntil <= state.t;

/** The nearest base to a point (only open ones when `openOnly`, no rearm points when `whole`), or null. */
export function nearestBase(state, x, z, openOnly = false, whole = false) {
  const bases = state.bases;
  let best = null, bestRange = Infinity;
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    if ((openOnly && !baseIsOpen(state, base)) || (whole && isPoint(base))) continue;
    const range = Math.hypot(base.x - x, base.z - z);
    if (range < bestRange) {
      bestRange = range;
      best = base;
    }
  }
  return best;
}
/** True while the helicopter is on its way in to a base, not leaving it or passing by: when landing there is worth offering. */
export function comesIn(heli, base, offered = false) {
  if (!base) return false;
  const dx = base.x - heli.x, dz = base.z - heli.z, range = Math.hypot(dx, dz);
  if (heli.landed || range > AUTOLAND.RANGE_M) return false;
  if (range < AUTOLAND.OVER_M && Math.abs(heli.speed) < AUTOLAND.OVER_MS) return true;
  const off = Math.abs(angleDelta(heli.yaw, Math.atan2(dx, -dz)));
  return off < (offered ? AUTOLAND.KEEP_OFF_RAD : AUTOLAND.OFFER_OFF_RAD);
}
function padUnder(state, heli) {
  const base = nearestBase(state, heli.x, heli.z, false);
  return base && Math.hypot(base.x - heli.x, base.z - heli.z) <= BASE.PAD_RADIUS_M ? base : null;
}

// ---- the end ----------------------------------------------------------------------------------------------------

function crash(state, map, cause, inAir) {
  const heli = state.heli;
  heli.alive = false;
  heli.landed = false;
  heli.auto = null;
  heli.landing = false;
  heli.firing = false;
  heli.speed = 0;
  heli.vs = 0;
  heli.yawRate = 0;
  heli.cause = cause;
  heli.rotor = 0;
  const kind = inAir ? 'air' : map.isWater(heli.x, heli.z) ? 'water' : 'ground';
  state.events.push({ type: 'crash', cause });
  state.events.push({ type: 'explode', x: heli.x, y: heli.y, z: heli.z, size: 22, kind });
}
/**
 * The helicopter against what stands on the ground (model/obstacles.js): a wall, a mast, a span or a tree's stem
 * ends the flight there, and what was hit burns, falls or takes the hit; leaves brushed slowly are a rotor strike;
 * wheels set gently on a flat roof are thrown back up. lift: the pilot's lift lever. Returns true when the flight
 * has ended.
 */
function meetSolids(state, map, lift, dt) {
  const heli = state.heli;
  heli.strikeT += dt;
  heli.bumpT += dt;
  // (the ground ahead is got ready a piece a step, so that crossing into new ground costs no single step much)
  if (heli.agl < WARM_BELOW_AGL_M) {
    const fx = Math.sin(heli.yaw) * heli.speed * WARM_AHEAD_S, fz = -Math.cos(heli.yaw) * heli.speed * WARM_AHEAD_S;
    worldOf(map).warm(heli.x, heli.z, heli.x + fx, heli.z + fz, true);
  }
  const met = heliContact(state, map);
  if (met.what === CRASH) {
    heli.causeWhat = met.cause;
    const solid = met.solid;
    crash(state, map, 'solid', true);
    heliInto(state, solid);
    return true;
  }
  if (met.what === BUMP) {
    // no landing on a roof: a rough touch, and up again
    heli.y = met.top + HELI.GEAR_HEIGHT_M + 0.05;
    heli.vs = SOLID.ROOF_BOUNCE_MS;
    heli.roofHold = true;
    heli.speed *= 0.5;
    if (heli.bumpT > 1) {
      heli.bumpT = 0;
      state.events.push({ type: 'bump', x: heli.x, y: heli.y - HELI.GEAR_HEIGHT_M, z: heli.z });
      state.events.push({ type: 'radio', from: 'crew', urgent: true, text: 'That was a roof! It will not hold us: climb away.' });
      hurtHeli(state, SOLID.ROOF_DAMAGE, 'roof');
    }
    return false;
  }
  if (met.what === STRIKE) {
    // blades in the leaves: hull at the first touch and again for every STRIKE_REPEAT_S they stay there, said each
    // time; more for sitting in them than for brushing through; and the leaves throw the helicopter up a little,
    // so that letting go of the lift is the way out
    const fresh = heli.strikeT > SOLID.STRIKE_AGAIN_S;
    heli.strikeFor = fresh ? 0 : heli.strikeFor + dt;
    if (fresh || heli.strikeFor >= SOLID.STRIKE_REPEAT_S) {
      heli.strikeFor = 0;
      heli.strikeDmg = (fresh ? 0 : heli.strikeDmg) + SOLID.STRIKE_DAMAGE;
      state.events.push({ type: 'radio', from: 'crew', urgent: true, text: 'Rotor strike! We are in ' + met.cause + (heli.engineOut ? ': hold on!' : ': climb out.') });
    }
    heli.strikeT = 0;
    if (Math.abs(heli.speed) < SOLID.STRIKE_SIT_MS) heli.strikeDmg += SOLID.STRIKE_DAMAGE_PER_S * dt;
    // (with dead engines nothing holds it up there: it goes down through them)
    if (lift > -0.5 && !heli.engineOut) heli.vs = Math.max(heli.vs, SOLID.STRIKE_PUSH_MS);
    heli.speed *= Math.max(0, 1 - SOLID.STRIKE_DRAG_PER_S * dt);
    if (heli.strikeDmg >= STRIKE_LUMP) {
      state.events.push({ type: 'rotorstrike', x: heli.x, y: heli.y + 1.8, z: heli.z });
      hurtHeli(state, heli.strikeDmg, 'tree');
      heli.strikeDmg = 0;
    }
  }
  return false;
}
const WARM_BELOW_AGL_M = 160, WARM_AHEAD_S = 7;   // see meetSolids (a second further than the look ahead reaches)
const STRIKE_LUMP = 3.5;              // a strike's damage is dealt in lumps of this, so each is one blow and one burst of leaves

/**
 * The obstacle call: the path as flown meets something in the time it takes to get over it, or (slow, and going
 * down) there is no room under the blades. heli.obstacle names the thing while it does.
 */
function watchAhead(state, map, dt) {
  const heli = state.heli;
  heli.lookT += dt;
  heli.calledT += dt;
  if (heli.lookT < SOLID.WARN_EVERY_S) return;
  heli.lookT = 0;
  const seen = lookAhead(state, map);
  heli.treeFloor = seen.floor;
  const what = heli.landing ? '' : seen.what;
  // called when something new comes up, and again while it stays ahead; the tone every time, the words when they
  // have not just been said (low over the fields there is a belt of trees every few hundred metres)
  const fresh = what !== heli.said || !heli.obstacle;
  if (what && (heli.calledT > SOLID.WARN_AGAIN_S || (fresh && heli.calledT > SOLID.WARN_NEW_S))) {
    heli.calledT = 0;
    state.events.push({ type: 'warn', kind: 'pullup' });
    if (what !== heli.said || state.t - heli.saidT > SOLID.WARN_WORDS_S) {
      heli.saidT = state.t;
      const words = !seen.below ? 'Obstacle ahead: ' + what + '. Pull up!' : 'No room to go down here: ' + what + (seen.beside ? ' beside the blades.' : ' under the blades.');
      state.events.push({ type: 'radio', from: 'crew', urgent: true, text: words });
    }
    heli.said = what;
  }
  heli.obstacle = what;
}

/** Shot down: the helicopter spins and falls for a few seconds. The path stays finite and ends at the ground. */
function stepFalling(state, map, dt) {
  const heli = state.heli;
  heli.crashT += dt;
  heli.auto = null;
  heli.landing = false;
  if (heli.landed) {
    crash(state, map, heli.cause || 'shot down', false);
    return;
  }
  heli.yawRate = Math.min(FLIGHT.FALL_SPIN_RAD_S, Math.abs(heli.yawRate) + 1.6 * dt) * (heli.yawRate < 0 ? -1 : 1);
  heli.yaw = (heli.yaw + heli.yawRate * dt + TWO_PI) % TWO_PI;
  heli.vs = Math.max(-FLIGHT.FALL_SINK_MS, heli.vs - FLIGHT.FALL_ACCEL_MS2 * dt);
  heli.speed *= Math.max(0, 1 - 0.5 * dt);
  heli.x = clamp(heli.x + Math.sin(heli.yaw) * heli.speed * dt, -HALF_W_M, HALF_W_M);
  heli.z = clamp(heli.z - Math.cos(heli.yaw) * heli.speed * dt, -HALF_H_M, HALF_H_M);
  heli.y += heli.vs * dt;
  heli.pitch = follow(heli.pitch, -0.35, 1.5, dt);
  heli.roll = follow(heli.roll, 0.5, 1.5, dt);
  heli.rotor = Math.max(0.3, heli.rotor - 0.1 * dt);
  const ground = map.heightAt(heli.x, heli.z) + HELI.GEAR_HEIGHT_M;
  heli.agl = Math.max(0, heli.y - ground);
  if (heli.y <= ground) {
    heli.y = ground;
    crash(state, map, heli.cause || 'shot down', false);
    return;
  }
  // what it falls onto burns with it
  const met = heliContact(state, map);
  if (met.what === CRASH || met.what === BUMP) {
    const solid = met.solid;
    crash(state, map, heli.cause || 'shot down', true);
    heliInto(state, solid);
    return;
  }
  if (heli.crashT > FLIGHT.FALL_MAX_S) crash(state, map, heli.cause || 'shot down', true);
}

// ---- standing on the ground -------------------------------------------------------------------------------------

/** The R-60 it can be given: all of them, or in the campaign what the store still has. */
const fullAam = state => (state.store === null ? LOAD.AAM : Math.min(LOAD.AAM, state.heli.aam + state.store));
export function loadIsFull(state) {
  const heli = state.heli;
  return heli.gun >= LOAD.GUN_ROUNDS && heli.aam >= fullAam(state) && heli.atgm >= LOAD.ATGM
    && heli.rockets >= LOAD.ROCKETS && heli.flares >= LOAD.FLARES;
}
function rearm(state) {
  const heli = state.heli, aam = fullAam(state);
  if (state.store !== null) state.store -= aam - heli.aam;
  heli.gun = LOAD.GUN_ROUNDS;
  heli.aam = aam;
  heli.atgm = LOAD.ATGM;
  heli.rockets = LOAD.ROCKETS;
  heli.flares = LOAD.FLARES;
  heli.ammoWarned = false;
  heli.gunHeat = 0;
  heli.gunJam = false;
}
function stopService(heli) {
  heli.serviceOn = false;
  heli.rearmT = 0;
  heli.service = 0;
}
/** A base puts the standing helicopter back in order: fuel and repairs as they go, the weapons when the crew is done. */
function stepService(state, dt) {
  const heli = state.heli;
  const base = heli.baseId ? baseById(state, heli.baseId) : null;
  if (!base || !baseIsOpen(state, base)) {
    if (heli.serviceOn) stopService(heli);
    return;
  }
  heli.stillT += dt;
  if (heli.stillT < FLIGHT.STILL_BEFORE_SERVICE_S) return;
  const point = isPoint(base), fuelFull = heli.fuelL >= HELI.FUEL_L, whole = point || heli.hp >= HELI.HP, armed = loadIsFull(state);
  if (!heli.serviceOn) {
    if (fuelFull && whole && armed) return;
    heli.serviceOn = true;
    heli.rearmT = 0;
    state.events.push({ type: 'service', base: base.id, done: false });
  }
  heli.fuelL = Math.min(HELI.FUEL_L, heli.fuelL + BASE.FUEL_L_PER_S * dt);
  if (!point) heli.hp = Math.min(HELI.HP, heli.hp + BASE.REPAIR_HP_PER_S * dt);
  heli.engineOut = false;
  heli.fuelWarned = false;
  if (!armed) {
    heli.rearmT += dt;
    if (heli.rearmT >= BASE.REARM_S) rearm(state);
  }
  const rearmShare = loadIsFull(state) ? 1 : heli.rearmT / BASE.REARM_S;
  heli.service = Math.min(rearmShare, heli.fuelL / HELI.FUEL_L, point ? 1 : heli.hp / HELI.HP);
  if (heli.service < 1) return;
  heli.serviceOn = false;
  heli.rearmT = 0;
  state.events.push({ type: 'service', base: base.id, done: true });
}
function takeOff(state) {
  const heli = state.heli;
  state.events.push({ type: 'takeoff', base: heli.baseId });
  heli.landed = false;
  heli.baseId = null;
  heli.stillT = 0;
  heli.dryT = 0;
  heli.vs = 1.5;
  stopService(heli);
}
function stepLanded(state, map, input, dt) {
  const heli = state.heli;
  const hasFuel = heli.fuelL > 0 || state.options.fuel === 'off';
  heli.rotor = clamp(heli.rotor + (hasFuel && heli.held !== 'hose' ? dt : -dt) / HELI.ROTOR_SPOOL_S, 0, 1);
  heli.speed = 0;
  heli.vs = 0;
  heli.yawRate = 0;
  heli.pitch = follow(heli.pitch, 0, FLIGHT.PITCH_RESPONSE_PER_S, dt);
  heli.roll = follow(heli.roll, 0, FLIGHT.ROLL_RESPONSE_PER_S, dt);
  heli.y = map.heightAt(heli.x, heli.z) + HELI.GEAR_HEIGHT_M;
  heli.agl = 0;
  heli.landing = false;
  heli.pullUp = false;
  stepService(state, dt);
  heli.dryT = hasFuel ? 0 : heli.dryT + dt;
  if (unit(input.lift) > FLIGHT.TAKEOFF_LIFT && heli.rotor >= FLIGHT.TAKEOFF_ROTOR && hasFuel && !heli.held) takeOff(state);
}

// ---- auto-land --------------------------------------------------------------------------------------------------

function toggleAutoLand(state) {
  const heli = state.heli;
  if (heli.landed) return;
  if (heli.landing) {
    heli.landing = false;
    return;
  }
  const base = nearestBase(state, heli.x, heli.z, true);
  if (!base || Math.hypot(base.x - heli.x, base.z - heli.z) > AUTOLAND.RANGE_M) {
    state.events.push({ type: 'radio', from: 'tower', text: 'No open pad within 2.5 km.' });
    return;
  }
  heli.landing = true;
  heli.auto = null;
  heli.landBaseId = base.id;
  state.events.push({ type: 'radio', from: 'tower', text: base.name + ': cleared to land.' });
}
/** Fills `stick` with what the auto-land wants: fly to the pad slowing down, stop over it, turn to its heading, set down. */
function autoLandStick(state, map, dt) {
  const heli = state.heli;
  const base = baseById(state, heli.landBaseId);
  if (!base || !baseIsOpen(state, base)) {
    heli.landing = false;
    return;
  }
  const dx = base.x - heli.x, dz = base.z - heli.z;
  const range = Math.hypot(dx, dz);
  if (range > AUTOLAND.NEAR_M) {
    const off = angleDelta(heli.yaw, headingOf(dx, dz));
    const turning = Math.abs(off) > 0.6 ? 0.35 : 1;
    let wantSpeed = clamp(Math.sqrt(2 * AUTOLAND.SLOW_MS2 * (range - AUTOLAND.NEAR_M)), AUTOLAND.MIN_SPEED_MS, AUTOLAND.SPEED_MS) * turning;
    // down the glide, but never lower than clears what stands under the approach (a hangar, a mast, the trees)
    const glide = Math.min(clamp(range * AUTOLAND.GLIDE, AUTOLAND.HOVER_AGL_M, AUTOLAND.MAX_AGL_M), Math.max(heli.agl, 30));
    const wantAgl = Math.max(glide, clearAgl(state, map, base.x, base.z));
    // (it climbs before it goes on, when it is well under that height)
    if (wantAgl - heli.agl > 6) wantSpeed = Math.min(wantSpeed, AUTOLAND.MIN_SPEED_MS);
    stick.sx = clamp(off * 2.5, -1, 1);
    stick.sy = clamp((wantSpeed - heli.speed) / 4, -1, 1);
    stick.lift = clamp((wantAgl - heli.agl) / 8, -1, 1);
    return;
  }
  // over the pad: stop, creep onto its centre, face the way a parked helicopter faces, settle
  const creep = Math.min(range, AUTOLAND.SLIDE_MS * dt);
  if (range > 0.01) {
    heli.x += dx / range * creep;
    heli.z += dz / range * creep;
  }
  const off = angleDelta(heli.yaw, base.headingDeg * DEG);
  const steady = Math.abs(heli.speed) < 2 && Math.abs(off) < 0.2 && range < AUTOLAND.CENTRED_M;
  stick.sx = clamp(off * 2, -1, 1);
  stick.sy = clamp(-heli.speed / 2, -1, 1);
  stick.lift = steady ? AUTOLAND.SINK_LIFT : clamp((AUTOLAND.HOVER_AGL_M - heli.agl) / 8, -1, 1);
}
function readControls(state, map, input, dt) {
  const heli = state.heli;
  stick.sx = unit(input.sx);
  stick.sy = unit(input.sy);
  stick.lift = unit(input.lift);
  if (heli.auto && !heli.landing) {
    autoStick(state, map, dt, stick);
    return;
  }
  if (!heli.landing) return;
  const limit = AUTOLAND.CANCEL_STICK;
  if (Math.abs(stick.sx) > limit || Math.abs(stick.sy) > limit || Math.abs(stick.lift) > limit) {
    heli.landing = false;
    return;
  }
  autoLandStick(state, map, dt);
}

// ---- flying -----------------------------------------------------------------------------------------------------

/** The share of power a damaged helicopter still has. */
function powerShare(heli) {
  if (heli.hp >= FLIGHT.DAMAGED_HP) return 1;
  return lerp(FLIGHT.DAMAGED_SHARE, 1, Math.max(0, heli.hp) / FLIGHT.DAMAGED_HP);
}
/** Speed along the nose. Returns the acceleration it used (for the nose attitude the eye sees). */
function stepSpeed(heli, power, dt) {
  const top = HELI.MAX_SPEED_MS * power;
  const before = heli.speed;
  if (heli.engineOut) {
    const brake = stick.sy < 0 ? -stick.sy * HELI.BRAKE_MS2 : 0;
    const slow = heli.agl < FLIGHT.AUTOROT_FLARE_AGL_M ? FLIGHT.AUTOROT_FLARE_SLOW_MS2 : FLIGHT.AUTOROT_SLOW_MS2;
    const floor = heli.agl < FLIGHT.AUTOROT_FLARE_AGL_M ? 0 : Math.min(heli.speed, FLIGHT.AUTOROT_GLIDE_MS);
    heli.speed = Math.max(Math.min(floor, heli.speed), heli.speed - (slow + brake) * dt);
    if (heli.speed < 0) heli.speed = Math.min(0, heli.speed + HELI.BRAKE_MS2 * dt);
  } else if (stick.sy > 0) {
    const room = clamp((top - heli.speed) / FLIGHT.SPEED_TAPER_MS, 0, 1);
    heli.speed += stick.sy * HELI.ACCEL_MS2 * Math.max(room, heli.speed < 0 ? 1 : 0) * dt;
  } else if (stick.sy < 0) {
    if (heli.speed > 0) heli.speed = Math.max(0, heli.speed + stick.sy * HELI.BRAKE_MS2 * dt);
    else heli.speed = Math.max(-HELI.BACK_SPEED_MS, heli.speed + stick.sy * FLIGHT.BACK_ACCEL_MS2 * dt);
  }
  if (heli.speed > top) heli.speed = Math.max(top, heli.speed - HELI.BRAKE_MS2 * 0.5 * dt);
  return (heli.speed - before) / dt;
}
/** How near the edge of the map the helicopter is, metres (negative: outside). */
function edgeRoom(heli) {
  return Math.min(HALF_W_M - Math.abs(heli.x), HALF_H_M - Math.abs(heli.z));
}
function stepTurn(state, dt) {
  const heli = state.heli;
  let ask = stick.sx;
  const room = edgeRoom(heli);
  if (room < FLIGHT.EDGE_WARN_M && !heli.edgeWarned) {
    heli.edgeWarned = true;
    state.events.push({ type: 'radio', from: 'control', text: 'Control: you are leaving the operating area. Turn back.' });
  }
  if (room > FLIGHT.EDGE_WARN_M * 1.3) heli.edgeWarned = false;
  if (room < FLIGHT.EDGE_TURN_M) {
    // at the edge the helicopter is turned for home rather than stopped by a wall
    const home = angleDelta(heli.yaw, headingOf(-heli.x, -heli.z));
    if (Math.abs(home) > 0.35) ask = home > 0 ? 1 : -1;
  }
  const speed = Math.max(Math.abs(heli.speed), 1);
  const maxRate = Math.min(HELI.MAX_YAW_RATE_HOVER_RAD, HELI.TURN_G_MS2 * Math.tan(HELI.MAX_BANK_RAD) / speed);
  heli.yawRate = follow(heli.yawRate, ask * maxRate, HELI.YAW_RESPONSE_PER_S, dt);
  heli.yaw = (heli.yaw + heli.yawRate * dt + TWO_PI) % TWO_PI;
}
/**
 * The height the wheels' owner must keep: the ground under it and the ground it is about to fly over, and the
 * tops of the trees on its way (heli.treeFloor, from the look ahead), which are ground to it.
 */
function floorHeight(heli, map, ground) {
  let floor = ground;
  const dirX = Math.sin(heli.yaw), dirZ = -Math.cos(heli.yaw);
  const give = FLIGHT.ASSIST_CLIMB_MS * FLIGHT.ASSIST_ANTICIPATE;
  for (let i = 0; i < FLIGHT.LOOK_AHEAD_S.length; i++) {
    const time = FLIGHT.LOOK_AHEAD_S[i];
    const ahead = map.heightAt(heli.x + dirX * heli.speed * time, heli.z + dirZ * heli.speed * time) - give * time;
    if (ahead > floor) floor = ahead;
  }
  return Math.max(floor + HELI.GEAR_HEIGHT_M + HELI.SAFE_FLOOR_M, heli.treeFloor);
}
/** The climb or sink asked for, after the engine's limits. */
function wantedClimb(heli, power) {
  if (heli.engineOut) {
    // close to the ground the windmilling rotor has enough left for one soft touch: it is speed that kills
    return heli.agl < FLIGHT.AUTOROT_FLARE_AGL_M ? -FLIGHT.AUTOROT_FLARE_SINK_MS : -FLIGHT.AUTOROT_SINK_MS;
  }
  if (stick.lift <= 0) return stick.lift * HELI.MAX_SINK_MS;
  const fade = clamp((HELI.CEILING_M - heli.y) / FLIGHT.CEILING_FADE_M, 0, 1);
  return stick.lift * HELI.MAX_CLIMB_MS * power * fade;
}
function stepHeight(state, map, power, dt) {
  const heli = state.heli;
  const ground = map.heightAt(heli.x, heli.z);
  const agl = heli.y - HELI.GEAR_HEIGHT_M - ground;
  const overWater = map.isWater(heli.x, heli.z);
  const mayLand = !overWater && Math.abs(heli.speed) < HELI.LAND_MAX_SPEED_MS && stick.lift < 0;
  let want = wantedClimb(heli, power);
  let response = HELI.CLIMB_RESPONSE_PER_S;
  let pulling = false;
  // a flat roof under the wheels: settling onto it is as gentle as onto the ground (it will not hold the
  // helicopter, but meeting it is then a bump and not the end)
  const roof = (mayLand || heli.roofHold) && !heli.engineOut ? roofBelow(state, map) : -Infinity;
  if (heli.engineOut) {
    response = HELI.CLIMB_RESPONSE_PER_S;
  } else if (mayLand) {
    // settling: the nearer the ground, the gentler, so that holding "down" is a landing and never a crash
    const over = roof > ground ? heli.y - HELI.GEAR_HEIGHT_M - roof : agl;
    const cap = lerp(FLIGHT.TOUCH_SINK_MS, HELI.MAX_SINK_MS, clamp((over - 1.5) / FLIGHT.SETTLE_AGL_M, 0, 1));
    if (want < -cap) want = -cap;
    response *= 2;
  } else {
    const room = heli.y - floorHeight(heli, map, ground);
    const cap = Math.max(0, room) * FLIGHT.FLOOR_STIFF_PER_S;
    if (want < -cap) want = -cap;
    if (room < 0) {
      want = Math.max(want, Math.min(FLIGHT.ASSIST_CLIMB_MS, 1 - room * 2.5));
      response *= 2.5;
      pulling = room < -FLIGHT.PULLUP_ROOM_M && heli.speed > FLIGHT.PULLUP_SPEED_MS;
    }
  }
  if (heli.roofHold) {
    // after a bump the helicopter is held a metre over that roof for as long as it stays over it: one bump says
    // what a roof is, and "down" held on does not say it again and again until the hull is gone
    const room = heli.y - HELI.GEAR_HEIGHT_M - roof - SOLID.ROOF_HOVER_M;
    if (roof === -Infinity || room > SOLID.ROOF_CLEAR_M) heli.roofHold = false;
    else {
      const cap = Math.max(0, room) * FLIGHT.FLOOR_STIFF_PER_S;
      if (want < -cap) want = -cap;
      if (room < 0) want = Math.max(want, Math.min(SOLID.ROOF_BOUNCE_MS, -room * 2.5));
    }
  }
  if (pulling && !heli.pullUp) state.events.push({ type: 'warn', kind: 'pullup' });
  heli.pullUp = pulling;
  heli.vs = follow(heli.vs, want, response, dt);
  heli.y += heli.vs * dt;
  if (heli.y > HELI.CEILING_M) {
    heli.y = HELI.CEILING_M;
    heli.vs = Math.min(heli.vs, 0);
  }
  return mayLand;
}
/** Wheels on the surface: a landing, a hard landing, or the end. */
function touchDown(state, map) {
  const heli = state.heli;
  heli.y = map.heightAt(heli.x, heli.z) + HELI.GEAR_HEIGHT_M;
  if (map.isWater(heli.x, heli.z)) {
    crash(state, map, 'ditched', false);
    return;
  }
  const sink = Math.max(0, -heli.vs), fast = Math.abs(heli.speed);
  if (sink > HELI.CRASH_SINK_MS || fast > HELI.LAND_MAX_SPEED_MS * FLIGHT.CRASH_SPEED_FACTOR) {
    crash(state, map, 'crashed', false);
    return;
  }
  if (sink > HELI.LAND_MAX_SINK_MS || fast > HELI.LAND_MAX_SPEED_MS) {
    const dmg = FLIGHT.HARD_LANDING_DAMAGE + Math.max(0, sink - HELI.LAND_MAX_SINK_MS) * FLIGHT.HARD_SINK_DAMAGE_PER_MS
      + Math.max(0, fast - HELI.LAND_MAX_SPEED_MS) * FLIGHT.HARD_SPEED_DAMAGE_PER_MS;
    hurtHeli(state, dmg, 'ground');
    if (heli.hp <= 0) {
      crash(state, map, 'crashed', false);
      return;
    }
  }
  const base = padUnder(state, heli);
  heli.landed = true;
  heli.landing = false;
  heli.baseId = base ? base.id : null;
  heli.speed = 0;
  heli.vs = 0;
  heli.yawRate = 0;
  heli.agl = 0;
  heli.stillT = 0;
  heli.dryT = 0;
  state.events.push({ type: 'landed', base: heli.baseId });
}
/**
 * The last line of the ground assist, for ground that rises faster than the helicopter can climb: it is lifted
 * (quickly, not in one jump) to the least height it may have, and is never inside the ground.
 */
function holdAboveGround(heli, surface, dt) {
  const least = surface + HELI.SAFE_FLOOR_M * FLIGHT.FLOOR_HARD_SHARE;
  if (heli.y >= least) return;
  heli.y = Math.max(surface + FLIGHT.FLOOR_LAST_M, Math.min(least, heli.y + FLIGHT.FLOOR_LIFT_MS * dt));
  heli.vs = Math.max(heli.vs, 0);
}
function burnFuel(state, dt) {
  const heli = state.heli;
  const scale = FUEL_SCALE[state.options.fuel];
  if (!scale || heli.engineOut) return;
  const speed = Math.abs(heli.speed);
  let burn = lerp(HELI.BURN_L_PER_S_HOVER, HELI.BURN_L_PER_S_CRUISE, clamp(speed / HELI.CRUISE_SPEED_MS, 0, 1));
  if (speed > HELI.CRUISE_SPEED_MS) {
    burn *= 1 + FLIGHT.FAST_BURN_SHARE * (speed - HELI.CRUISE_SPEED_MS) / (HELI.MAX_SPEED_MS - HELI.CRUISE_SPEED_MS);
  }
  heli.fuelL = Math.max(0, heli.fuelL - burn * scale * dt);
  if (heli.fuelL < HELI.LOW_FUEL_L && !heli.fuelWarned) {
    heli.fuelWarned = true;
    state.events.push({ type: 'warn', kind: 'fuel' });
  }
  if (heli.fuelL > 0) return;
  heli.engineOut = true;
  heli.landing = false;
  state.events.push({ type: 'radio', from: 'wing', urgent: true, text: 'Engines out! Autorotate: find flat ground.' });
}
function keepInBox(heli) {
  const limitX = HALF_W_M - FLIGHT.EDGE_STOP_M, limitZ = HALF_H_M - FLIGHT.EDGE_STOP_M;
  heli.x = clamp(heli.x, -limitX, limitX);
  heli.z = clamp(heli.z, -limitZ, limitZ);
}
function stepFlying(state, map, input, dt) {
  const heli = state.heli;
  readControls(state, map, input, dt);
  const power = powerShare(heli);
  const accel = stepSpeed(heli, power, dt);
  stepTurn(state, dt);
  heli.x += Math.sin(heli.yaw) * heli.speed * dt;
  heli.z -= Math.cos(heli.yaw) * heli.speed * dt;
  keepInBox(heli);
  const mayLand = stepHeight(state, map, power, dt);
  const surface = map.heightAt(heli.x, heli.z) + HELI.GEAR_HEIGHT_M;
  if (!mayLand && !heli.engineOut) holdAboveGround(heli, surface, dt);
  heli.agl = heli.y - surface;
  heli.rotor = follow(heli.rotor, heli.engineOut ? 0.8 : 1, 0.5, dt);
  // the bank the eye sees, by the same rule that limits the turn: the full turn at speed is the full bank
  const bank = clamp(Math.atan(heli.speed * heli.yawRate / HELI.TURN_G_MS2), -HELI.MAX_BANK_RAD, HELI.MAX_BANK_RAD);
  const nose = -(accel * HELI.PITCH_PER_ACCEL_RAD + heli.speed * HELI.PITCH_PER_SPEED_RAD) + heli.vs * FLIGHT.PITCH_PER_CLIMB_RAD;
  heli.roll = follow(heli.roll, bank, FLIGHT.ROLL_RESPONSE_PER_S, dt);
  heli.pitch = follow(heli.pitch, clamp(nose, -0.45, 0.45), FLIGHT.PITCH_RESPONSE_PER_S, dt);
  burnFuel(state, dt);
  if (meetSolids(state, map, input.lift || 0, dt)) return;
  watchAhead(state, map, dt);
  if (heli.y <= surface) touchDown(state, map);
}

/** One step of the helicopter. Reads the stick and the 'land' command (the simulation empties the commands). */
export function stepFlight(state, map, input, dt) {
  const heli = state.heli;
  heli.hitT += dt;
  if (!heli.alive) return;
  if (state.options.fuel === 'off') heli.engineOut = false;         // (the setting can change with dry tanks)
  const commands = input.cmd;
  for (let i = 0; i < commands.length; i++) if (commands[i] === 'land') toggleAutoLand(state);
  if (heli.crashT > 0) stepFalling(state, map, dt);
  else if (heli.landed) stepLanded(state, map, input, dt);
  else stepFlying(state, map, input, dt);
}

/** Litres the cruise burns in a second under the sortie's fuel rule (0: none). */
export const cruiseBurn = state => HELI.BURN_L_PER_S_CRUISE * FUEL_SCALE[state.options.fuel];
/** How far the fuel on board reaches at the cruise speed, metres. Infinity when fuel is switched off. */
export function rangeLeftM(state) {
  const scale = FUEL_SCALE[state.options.fuel];
  if (!scale) return Infinity;
  return state.heli.fuelL / (HELI.BURN_L_PER_S_CRUISE * scale) * HELI.CRUISE_SPEED_MS;
}
