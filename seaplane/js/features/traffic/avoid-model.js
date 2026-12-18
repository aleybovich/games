// Seeing the player and keeping clear of them (docs/ARCHITECTURE.md 4.26). Pure.
//
// A traffic aircraft looks at the player's position and velocity and works out the closest approach if both fly on
// as they are. A threat is a closest approach nearer than AVOID.MISS_M across and AVOID.VERTICAL_M up or down,
// within AVOID.LOOK_S. Then it turns away by the right-of-way rules (head-on: turn right; the player on our right:
// we give way and turn right, behind them; the player on our left or behind: the turn that opens the miss more,
// right when it is a tie) and climbs or descends away from the player's height. The manoeuvre is held at least
// AVOID.HOLD_S and until the player is past (no longer closing) or beyond AVOID.LOOK_M; a threat that is still there
// after HOLD_S turns it further the same way. It is flown by the autopilot through the controls, within the physics.

import { angleDiffDeg, bearingDeg } from './geo-model.js';

const D2R = Math.PI / 180;

/**
 * The closest approach of `other` to `own` ({ x, y, z, vx, vy, vz }) if both fly straight on: written into out
 * { tS (>= 0), missM (across, at that time), verticalM (other above own, at that time), distanceM (now, 3D),
 *   closing (true while they close) } and returned.
 */
export function closestApproach(own, other, out) {
  const rx = other.x - own.x;
  const ry = other.y - own.y;
  const rz = other.z - own.z;
  const vx = other.vx - own.vx;
  const vy = other.vy - own.vy;
  const vz = other.vz - own.vz;
  const v2 = vx * vx + vy * vy + vz * vz;
  const rv = rx * vx + ry * vy + rz * vz;
  const t = v2 > 1e-6 ? Math.max(0, -rv / v2) : 0;
  const o = out || {};
  o.tS = t;
  o.missM = Math.hypot(rx + vx * t, rz + vz * t);
  o.verticalM = ry + vy * t;
  o.distanceM = Math.hypot(rx, ry, rz);
  o.closing = rv < 0;
  return o;
}

/** Where the other is from our heading: degrees, -180..180, positive to the right. */
export function relativeBearingDeg(own, other) {
  return angleDiffDeg(bearingDeg(other.x - own.x, other.z - own.z), own.headingDeg);
}

/** The encounter: 'head-on', 'right' (the other on our right), 'left', or 'astern' (it comes from behind). */
export function classifyEncounter(own, other, cfg) {
  const bearing = relativeBearingDeg(own, other);
  const course = angleDiffDeg(other.trackDeg, own.trackDeg);
  if (Math.abs(bearing) <= cfg.HEAD_ON_BEARING_DEG && 180 - Math.abs(course) <= cfg.HEAD_ON_COURSE_DEG) return 'head-on';
  if (Math.abs(bearing) >= 180 - cfg.ASTERN_DEG) return 'astern';
  return bearing > 0 ? 'right' : 'left';
}

/** Is the closest approach `cpa` a threat (within missM across)? */
export function isThreat(cpa, cfg, missM) {
  return cpa.closing && cpa.distanceM < cfg.LOOK_M && cpa.tS < cfg.LOOK_S
    && cpa.missM < (missM || cfg.MISS_M) && Math.abs(cpa.verticalM) < cfg.VERTICAL_M;
}

const _look = {};
const _turned = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
const _cpa = {};
/** The miss (m, across) if `own` flew on along trackDeg at its speed now. */
export function missAfterTurnM(own, other, trackDeg) {
  const speed = Math.hypot(own.vx, own.vz);
  _turned.x = own.x;
  _turned.y = own.y;
  _turned.z = own.z;
  _turned.vx = Math.sin(trackDeg * D2R) * speed;
  _turned.vy = own.vy;
  _turned.vz = -Math.cos(trackDeg * D2R) * speed;
  return closestApproach(_turned, other, _cpa).missM;
}

/** Which way to turn (+1 right, -1 left) in an encounter of this kind. */
export function turnDirection(kind, own, other, cfg) {
  if (kind === 'head-on' || kind === 'right') return 1;
  const right = missAfterTurnM(own, other, own.trackDeg + cfg.TURN_DEG);
  const left = missAfterTurnM(own, other, own.trackDeg - cfg.TURN_DEG);
  return left > right * 1.25 ? -1 : 1;
}

/**
 * Up (+1) or down (-1), away from the other's height at the closest approach, and only down with room above the
 * ground. groundClearM: our height above the ground now (m).
 */
export function verticalDirection(cpa, groundClearM, cfg) {
  const roomBelow = groundClearM - cfg.HEIGHT_CHANGE_M > cfg.MIN_GROUND_M;
  if (cpa.verticalM > 15 && roomBelow) return -1;
  return 1;
}

/** A fresh avoidance state. */
export function createAvoidance() {
  return { active: false, kind: '', turn: 0, headingDeg: 0, heightM: 0, vertical: 0, heldS: 0, turns: 0 };
}

function begin(state, own, other, cpa, groundClearM, cfg) {
  state.active = true;
  state.kind = classifyEncounter(own, other, cfg);
  state.turn = turnDirection(state.kind, own, other, cfg);
  state.headingDeg = (own.trackDeg + state.turn * cfg.TURN_DEG + 360) % 360;
  state.vertical = verticalDirection(cpa, groundClearM, cfg);
  state.heightM = own.heightM + state.vertical * cfg.HEIGHT_CHANGE_M;
  state.heldS = 0;
  state.turns = 1;
}

function release(state) {
  state.active = false;
  state.kind = '';
  state.turn = 0;
  state.vertical = 0;
  state.heldS = 0;
  state.turns = 0;
}

/**
 * One look at the player. own: our flight ({ x, y, z, vx, vy, vz, headingDeg, trackDeg, heightM }), other: the
 * player's (the same fields; null when there is none to see), groundClearM: our height above the ground. missM: a
 * smaller miss to count as a threat (on final, the player sitting on the water beside the lane). Returns the state.
 */
export function stepAvoidance(state, own, other, groundClearM, dt, cfg, missM) {
  if (!other) {
    if (state.active) release(state);
    return state;
  }
  const cpa = closestApproach(own, other, _look);
  const threat = isThreat(cpa, cfg, missM);
  if (!state.active) {
    if (threat) begin(state, own, other, cpa, groundClearM, cfg);
    return state;
  }
  state.heldS += dt;
  if (state.heldS < cfg.HOLD_S) return state;
  if (threat && state.turns < 2) {
    // still closing in after the first turn: turn on the same way
    state.headingDeg = (state.headingDeg + state.turn * cfg.TURN_DEG + 360) % 360;
    state.heldS = 0;
    state.turns++;
    return state;
  }
  // let go once the player is past (no longer closing) or far off; a near miss still closing is held
  if (!threat && (!cpa.closing || cpa.distanceM > cfg.LOOK_M)) release(state);
  return state;
}

/** Taxiing: hold still while the player is this close on the water and coming closer. */
export function shouldHoldOnWater(own, other, cfg) {
  if (!other) return false;
  const cpa = closestApproach(own, other, _cpa);
  return cpa.distanceM < cfg.WATER_M && (cpa.closing || cpa.distanceM < cfg.WATER_M * 0.5)
    && Math.abs(other.y - own.y) < 20;
}

