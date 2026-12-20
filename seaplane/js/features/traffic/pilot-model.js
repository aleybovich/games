// A traffic aircraft's pilot: the plan's targets (plan-model.js), kept clear of the ground (terrain-model.js) and
// of the player (avoid-model.js), flown by the autopilot (autopilot-model.js) into controls. Pure.
//
// Order of say: the plan says where to go; the player in the way overrides the heading and the height (on final it
// means a go-around; taxiing, a stop); the ground overrides both: the height never goes below the terrain floor, and
// when the ground ahead cannot be climbed over the aircraft turns toward the lowest way out at full power.

import { createAutopilot, primeAutopilot, stepAutopilot } from './autopilot-model.js';
import { createAvoidance, shouldHoldOnWater, stepAvoidance } from './avoid-model.js';
import { AIR_PHASES, TAXI_PHASES, createPilot, createTargets, finalAheadM, stepPlan, turnFloorM } from './plan-model.js';
import { escapeHeadingDeg, groundAheadM, legEscapeDeg, terrainFloorM } from './terrain-model.js';

/** The pilot of one aircraft flying `plan`. */
export function createTrafficPilot(plan) {
  return {
    pilot: createPilot(plan),
    ap: createAutopilot(),
    avoid: createAvoidance(),
    targets: createTargets(),
    controls: { pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0, trim: 0 },
    primed: false,
    terrainS: Infinity,
    floorM: 0,
    escapeDeg: null,
    holding: false,
  };
}

/** The ground (m, the water 0) under the flight. */
function groundUnderM(heightAt, f) {
  return Math.max(0, heightAt(f.x, f.z));
}

/**
 * The terrain floor and the way out from the heading wanted, looked at every cfg.PILOT.TERRAIN_EVERY_S. Turning away
 * from the player the heading is held only a while: its way is looked along as far as the ground close ahead. A ferry
 * on its planned way looks only as far as the end of its leg (terrain-model.js legEscapeDeg); in a planned descending
 * turn over the water its floor is the one planned for the turn (the ground round the whole circle, plan-model.js
 * turnFloorM), not the ground straight ahead of a turning aircraft; on its last leg, along the centreline to the start
 * of its final, it looks for the ground no farther than that (plan-model.js finalAheadM) and holds PILOT.LINE_UP_
 * CLEARANCE_M over it, as on the final.
 */
function lookAtTerrain(tp, f, wantedDeg, heightAt, dt, cfg) {
  tp.terrainS += dt;
  if (tp.terrainS < cfg.PILOT.TERRAIN_EVERY_S) return;
  tp.terrainS = 0;
  const speed = Math.max(f.gsMs, 30);
  const planned = tp.avoid.active ? null : turnFloorM(tp.pilot);
  const finalM = tp.avoid.active ? null : finalAheadM(tp.pilot, f);
  if (planned != null) tp.floorM = planned;
  else if (finalM != null) tp.floorM = groundAheadM(heightAt, f.x, f.z, f.trackDeg, speed, cfg.TERRAIN, finalM) + cfg.PILOT.LINE_UP_CLEARANCE_M;
  else tp.floorM = terrainFloorM(heightAt, f.x, f.z, f.trackDeg, speed, cfg.TERRAIN);
  const legM = tp.avoid.active ? null : ferryLegM(tp.pilot, f);
  if (legM != null) {
    tp.escapeDeg = legEscapeDeg(heightAt, f.x, f.z, wantedDeg, f.trackDeg, f.heightM, cfg.TERRAIN, tp.escapeDeg, legM);
    return;
  }
  const lookM = tp.avoid.active ? cfg.TERRAIN.CLOSE_LOOK_M : cfg.TERRAIN.ESCAPE_LOOK_M;
  tp.escapeDeg = escapeHeadingDeg(heightAt, f.x, f.z, wantedDeg, f.trackDeg, f.heightM, cfg.TERRAIN, tp.escapeDeg, lookM);
}

/** A ferry on its planned way (ferry-model.js, cleared of the ground by its planner): how far to the leg's end; else null. */
function ferryLegM(pilot, f) {
  const plan = pilot.plan;
  if (plan.kind !== 'ferry' || !plan.route || pilot.done) return null;
  const to = plan.route[pilot.wp];
  return Math.hypot(to.x - f.x, to.z - f.z);
}

function applyAvoidance(t, avoid, cfg) {
  t.lateral = 'air';
  t.headingDeg = avoid.headingDeg;
  t.bankMaxDeg = cfg.AVOID.BANK_DEG;
  if (avoid.vertical !== 0 && t.vertical === 'path') {
    t.heightM = avoid.heightM;
    t.vsRefMs = 0;
  }
}

function applyTerrain(tp, t, f, cfg) {
  if (t.vertical === 'path' && t.heightM < tp.floorM) {
    t.heightM = tp.floorM;
    t.vsRefMs = 0;
  }
  if (tp.escapeDeg != null) {
    t.headingDeg = tp.escapeDeg;
    t.bankMaxDeg = cfg.AVOID.BANK_DEG;
  }
  const far = tp.floorM - f.heightM > cfg.PILOT.CLIMB_FOR_FLOOR_M;
  // already climbing (after a take-off): the plan's climb speed and flaps stay
  if ((tp.escapeDeg == null && !far) || t.vertical === 'climb') return;
  t.vertical = 'climb';
  t.speedKt = cfg.SPEEDS.CLIMB_CLEAN_KT;
  t.speedBy = null;
  t.power = 1;
  t.flaps = 0;
}

/**
 * One step: the controls for the next dt seconds. f: this aircraft's flight (flight-model.js), player: the player's
 * flight seen from outside ({ x, y, z, vx, vy, vz, headingDeg, trackDeg, heightM }, or null), heightAt: the terrain.
 * Returns tp.controls ({ pitch, roll, yaw, throttle, flaps, trim }); tp.targets.engine says whether the engine runs.
 */
export function stepTrafficPilot(tp, f, player, heightAt, dt, cfg) {
  if (!tp.primed) {
    primeAutopilot(tp.ap, f);
    tp.primed = true;
  }
  const phase = tp.pilot.phase;
  const inAir = AIR_PHASES.includes(phase);
  const groundClear = f.heightM - groundUnderM(heightAt, f);
  if (inAir || phase === 'final') {
    stepAvoidance(tp.avoid, f, player, groundClear, dt, cfg.AVOID, phase === 'final' ? cfg.PILOT.FINAL_MISS_M : 0);
  } else if (tp.avoid.active) {
    stepAvoidance(tp.avoid, f, null, groundClear, dt, cfg.AVOID);
  }
  tp.holding = TAXI_PHASES.includes(phase) && shouldHoldOnWater(f, player, cfg.AVOID);
  const t = stepPlan(tp.pilot, f, dt, cfg, tp.targets, tp.avoid.active, tp.holding);
  if (AIR_PHASES.includes(tp.pilot.phase)) {
    if (tp.avoid.active) applyAvoidance(t, tp.avoid, cfg);
    // the first climb out over the water was planned clear of the ground (spawn-model.js climbOutClear)
    if (tp.pilot.phase === 'cruise' || f.heightM > cfg.HEIGHTS.FLAPS_UP_M) {
      lookAtTerrain(tp, f, t.headingDeg, heightAt, dt, cfg);
      applyTerrain(tp, t, f, cfg);
    }
  }
  return stepAutopilot(tp.ap, f, t, dt, cfg.AUTOPILOT, tp.controls);
}
