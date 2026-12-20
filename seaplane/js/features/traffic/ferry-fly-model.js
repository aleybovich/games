// A ferry's way flown in the planner's head (ferry-model.js), before it is ever flown: the pilot of plan-model.js and
// pilot-model.js as a point that turns and climbs as its aircraft does, over a ground grid (ferry-path-model.js).
// Pure. It turns toward the next point of the route (passing each as plan-model.js pointPassed does, joining the
// centreline on the last leg), at the bank the autopilot would hold, and holds each leg's height, never below the
// ground ahead plus TERRAIN.CLEARANCE_M (the pilot's terrain floor), climbing at FLY_CLIMB_GRADIENT when far below
// (after the take-off, at the clean climb speed, or a leg much higher than the last); low down after the take-off it
// holds the run's heading. The way fails where it comes closer to the ground than PROFILE_CLEARANCE_M (low down 0.6
// of its height) PROFILE_SWATH_M either side, where it would turn more than TURN_MAX_DEG at a point (which way round
// is then the wind's) without room for both ways, or when it is not lined up and down to the glide path at the start
// of the final. Where its pilot would find the way to the next point blocked (terrain-model.js legEscapeDeg) it turns
// away and climbs as the pilot does, but not for longer than ESCAPE_STEPS_MAX steps in all.

import { alongLineM, angleDiffDeg, bearingDeg, headingVector, joinLineDeg, offLineM } from './geo-model.js';
import { groundWithin } from './ferry-path-model.js';
import { pointPassed } from './plan-model.js';
import { groundAheadM, legEscapeDeg } from './terrain-model.js';

const D2R = Math.PI / 180;
const KT_PER_MS = 1.943844;
const _dir = { x: 0, z: 0 };

/** The ground (m, the water 0) at (x, z) and swathM either side of the track. */
function groundAcross(heightAt, x, z, trackDeg, swathM) {
  headingVector(trackDeg, _dir);
  let highest = 0;
  for (let side = -1; side <= 1; side++) highest = Math.max(highest, heightAt(x - _dir.z * swathM * side, z + _dir.x * swathM * side));
  return highest;
}

/** The turn rate (degrees per second) the autopilot makes for a heading error at speedMs (bank BANK_PER_HEADING_DEG per degree, at most bankMaxDeg). */
function turnRateDegS(errorDeg, speedMs, bankMaxDeg, cfg) {
  const bank = Math.min(bankMaxDeg, Math.abs(errorDeg) * cfg.AUTOPILOT.BANK_PER_HEADING_DEG) * D2R;
  return cfg.UNITS.GRAVITY_MS2 * Math.tan(bank) / speedMs / D2R;
}

/** Is the ground within TURN_ROOM_M low enough for a turn either way round at this height (as PROFILE_CLEARANCE_M)? */
function roomToTurn(grid, x, z, h, cfg) {
  const F = cfg.FERRY;
  return groundWithin(grid, x, z, F.TURN_ROOM_M) + Math.min(F.PROFILE_CLEARANCE_M, h * 0.6) <= h;
}

/**
 * Flies a ferry's way. start: { x, z, trackDeg, heightM, holdDeg (the run's heading, held until FLAPS_UP_M; or null),
 * climbing (still in the climb after a take-off) }; plan: { route, legHeightsM, arrival: { runway, cruiseHeightM } },
 * finalM: the final's length; trace: an array the points flown are pushed to ({ x, z, heightM }), or omitted.
 * -> { ok, why ('ground' | 'blocked' | 'turn' | 'line' | 'high' | 'lost'), x, z, heightM }.
 */
export function flyWay(grid, start, plan, finalM, cfg, trace) {
  const F = cfg.FERRY;
  const T = cfg.TERRAIN;
  const v = F.DESCENT_SPEED_MS;
  const climbV = cfg.SPEEDS.CLIMB_CLEAN_KT / KT_PER_MS;
  const dt = F.FLY_STEP_S;
  const route = plan.route;
  const r = plan.arrival.runway;
  const joinAlong = alongLineM(r.x, r.z, r.headingDeg, route[route.length - 1].x, route[route.length - 1].z);
  let x = start.x;
  let z = start.z;
  let track = start.trackDeg;
  let h = start.heightM;
  let climbing = !!start.climbing;
  let wp = 0;
  let floorM = 0;
  let escapeDeg = null;
  let escapes = 0;
  let length = 0;
  for (let i = 1; i < route.length; i++) length += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
  const steps = Math.ceil((Math.hypot(route[0].x - x, route[0].z - z) + length) * F.FLY_LONGEST / v / dt) + 60;
  const lookEvery = Math.max(1, Math.round(cfg.PILOT.TERRAIN_EVERY_S * 2 / dt));
  const plan2 = { kind: 'ferry', route };
  for (let n = 0; n < steps; n++) {
    while (wp < route.length - 1 && pointPassed(plan2, wp, x, z, track, cfg)) {
      wp++;
      // a turn of nearly the whole way round may go either way (the pilot's wind and drift decide): only with room
      // for both
      const next = route[wp];
      const onto = wp === route.length - 1
        ? joinLineDeg(r.x, r.z, r.headingDeg, x, z, cfg.AUTOPILOT.LINE_DEG_PER_M, cfg.AUTOPILOT.LINE_MAX_DEG)
        : bearingDeg(next.x - x, next.z - z);
      if (Math.abs(angleDiffDeg(onto, track)) > F.TURN_MAX_DEG && !roomToTurn(grid, x, z, h, cfg)) return { ok: false, why: 'turn', x, z, heightM: h };
    }
    const last = wp === route.length - 1;
    const to = route[wp];
    if (last && alongLineM(r.x, r.z, r.headingDeg, x, z) >= joinAlong) {
      const off = Math.abs(offLineM(r.x, r.z, r.headingDeg, x, z));
      if (off > F.CAPTURE_OFF_M || Math.abs(angleDiffDeg(track, r.headingDeg)) > F.CAPTURE_DEG) return { ok: false, why: 'line', x, z, heightM: h };
      if (h > plan.arrival.cruiseHeightM + finalM * F.ARRIVE_HIGH_SHARE) return { ok: false, why: 'high', x, z, heightM: h };
      return { ok: true, why: null, x, z, heightM: h };
    }
    let wanted = last
      ? joinLineDeg(r.x, r.z, r.headingDeg, x, z, cfg.AUTOPILOT.LINE_DEG_PER_M, cfg.AUTOPILOT.LINE_MAX_DEG)
      : bearingDeg(to.x - x, to.z - z);
    if (start.holdDeg != null && climbing && h < cfg.HEIGHTS.FLAPS_UP_M) wanted = start.holdDeg;
    if (n % lookEvery === 0) {
      floorM = groundAheadM(grid.heightAt, x, z, track, v, T) + T.CLEARANCE_M;
      escapeDeg = h > cfg.HEIGHTS.FLAPS_UP_M
        ? legEscapeDeg(grid.heightAt, x, z, wanted, track, h, T, escapeDeg, Math.hypot(to.x - x, to.z - z))
        : null;
    }
    if (escapeDeg != null && ++escapes > F.ESCAPE_STEPS_MAX) return { ok: false, why: 'blocked', x, z, heightM: h };
    if (escapeDeg != null) wanted = escapeDeg;
    const error = angleDiffDeg(wanted, track);
    const bankMax = escapeDeg != null ? cfg.AVOID.BANK_DEG : cfg.AUTOPILOT.BANK_MAX_DEG;
    // in the climb after the take-off it flies slower, so it turns tighter
    const speed = climbing ? climbV : v;
    const turn = Math.min(Math.abs(error), turnRateDegS(error, speed, bankMax, cfg) * dt);
    track = (track + Math.sign(error) * turn + 360) % 360;
    headingVector(track, _dir);
    x += _dir.x * speed * dt;
    z += _dir.z * speed * dt;
    const target = last ? plan.arrival.cruiseHeightM : plan.legHeightsM[wp];
    const want = Math.max(target, floorM);
    if (climbing && h >= target - 15) climbing = false;
    if (!climbing && target - h > cfg.PILOT.CLIMB_FOR_FLOOR_M) climbing = true;
    const fullClimb = climbing || escapeDeg != null || floorM - h > cfg.PILOT.CLIMB_FOR_FLOOR_M;
    const rate = fullClimb ? F.FLY_CLIMB_GRADIENT * speed
      : Math.max(-F.DESCENT_MS, Math.min(cfg.AUTOPILOT.PATH_VS_MAX_MS, (want - h) * cfg.AUTOPILOT.PATH_VS_PER_M));
    h = fullClimb && escapeDeg == null ? Math.min(Math.max(h, want), h + rate * dt) : h + rate * dt;
    if (trace) trace.push({ x, z, heightM: h });
    const ground = groundAcross(grid.heightAt, x, z, track, Math.min(F.PROFILE_SWATH_M, F.PROFILE_SWATH_LOW_M + h));
    if (ground + Math.min(F.PROFILE_CLEARANCE_M, h * 0.6) > h) return { ok: false, why: 'ground', x, z, heightM: h };
  }
  return { ok: false, why: 'lost', x, z, heightM: h };
}
