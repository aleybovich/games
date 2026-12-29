// A scripted pilot for tests and for tests/harness/sim-run.mjs: it flies the helicopter through the same input the
// player has (stick, lift, fire, commands) and nothing else. Simple on purpose: chase the nearest contact, shoot,
// go home to rearm, land when Control says the job is done. Development only; nothing here ships.
import { HELI, LOAD, GUN, AIR } from '../../js/model/config.js';
import { angleDelta, clamp } from '../../js/model/rng.js';
import { interceptPoint, nearestBase, entityById, rocketImpactPoint } from '../../js/model/sim.js';
import { worldOf } from '../../js/model/world.js';

const heading = (dx, dz) => Math.atan2(dx, -dz);

export function createPilot(options = {}) {
  return {
    only: options.only || null,       // go for these alone: ent => boolean
    lowM: options.lowM || 0,          // > 0: stay at this height over the ground (for missions with air defence)
    flareT: 0, landT: 0, fired: 0, goingHome: false, log: options.log || null,
  };
}
const RAIDER = ent => ent.cls === 'air' && ent.kind !== 'ka52';
/** Low on fuel, hurt, or out of what the enemies still about have to be shot with. */
function needsService(state) {
  const heli = state.heli;
  if (heli.fuelL < HELI.FUEL_L * 0.3 || heli.hp < 50) return true;
  const airSpent = heli.gun < 140 && heli.aam === 0;
  const groundSpent = heli.gun < 140 && heli.atgm === 0 && heli.rockets === 0;
  const hardLeft = state.ents.some(ent => ent.alive && ent.seen && isArmour(state, ent));
  const raiders = state.ents.some(ent => ent.alive && RAIDER(ent));
  return raiders ? airSpent : groundSpent || (hardLeft && heli.atgm === 0);
}
const ARMOUR = ['tor', 'pantsir', 'strela'];
/** Worth keeping the Shturms for. (In the endless world the next place's air defence is about too, far off.) */
const isArmour = (state, ent) => ARMOUR.includes(ent.kind) && (!state.front || Math.hypot(ent.x - state.heli.x, ent.z - state.heli.z) < 9000);
function fullyServed(heli) {
  return heli.gun === LOAD.GUN_ROUNDS && heli.aam === LOAD.AAM && heli.atgm === LOAD.ATGM && heli.fuelL > HELI.FUEL_L * 0.97 && heli.hp >= HELI.HP - 1;
}
/** What to go for: the raider that can be met soonest; on the ground, air defence within reach before the rest. */
function pickQuarry(state, only) {
  const heli = state.heli;
  let best = null, bestScore = Infinity;
  for (const ent of state.ents) {
    if (!ent.alive || ent.side !== 'ru' || !ent.seen || (only && !only(ent))) continue;
    let score = Math.hypot(ent.x - heli.x, ent.z - heli.z);
    if (RAIDER(ent)) {
      const meet = interceptPoint(heli, ent);
      const goal = Math.hypot(ent.ai.gx - ent.x, ent.ai.gz - ent.z) / Math.max(ent.speed, 1);
      score = meet.t * 75 + (meet.t > goal ? 60000 : 0);       // it will be home before we can be there
    } else if (ent.cls === 'air') {
      score += score < 6000 ? -8000 : 20000;                   // a gunship only when it comes for us
    } else {
      score += ARMOUR.includes(ent.kind) ? -6000 : 0;
      if (ent.kind === 'manpads' || ent.kind === 'zu23' || ent.kind === 'btr') score += 4000;
    }
    if (ent.kind === 'gerbera') score += 1500;                 // decoys last
    if (ent.id === heli.targetId) score -= 800;
    if (score < bestScore) {
      bestScore = score;
      best = ent;
    }
  }
  return best;
}
function steer(input, heli, want) {
  input.sx = clamp(angleDelta(heli.yaw, want) * 2.5, -1, 1);
}
function holdSpeed(input, heli, want) {
  input.sy = heli.speed < want - 2 ? 1 : heli.speed > want + 3 ? -1 : 0;
}
function holdHeight(input, heli, wantY) {
  input.lift = clamp((wantY - heli.y) / 25, -1, 1);
}
/** What a pilot flying low flies over: the ground, or the top of a wood, here and for the next few seconds. */
const seen = [];
export function lowOver(state, map, heli) {
  const world = worldOf(map);
  let over = -Infinity;
  for (let k = 0; k <= 4; k++) {
    const far = Math.max(heli.speed, 0) * k, x = heli.x + Math.sin(heli.yaw) * far, z = heli.z - Math.cos(heli.yaw) * far;
    over = Math.max(over, map.heightAt(x, z));
    world.near(state, x, z, 14, seen, true);
    for (let i = 0; i < seen.length; i++) if (seen[i].soft === 1 && seen[i].y1 > over) over = seen[i].y1;
  }
  return over;
}
function flyHome(pilot, state, map, input) {
  const heli = state.heli;
  const base = nearestBase(state, heli.x, heli.z, true);
  if (!base) return;
  const groundY = map.heightAt(heli.x, heli.z);
  const range = Math.hypot(base.x - heli.x, base.z - heli.z);
  if (heli.landing) return;                                 // hands off: the auto-land has it
  if (range < 2300 && heli.speed < 60 && state.t - pilot.landT > 3) {
    pilot.landT = state.t;
    input.cmd.push('land');
    return;
  }
  steer(input, heli, heading(base.x - heli.x, base.z - heli.z));
  holdSpeed(input, heli, range < 4000 ? 45 : HELI.MAX_SPEED_MS);
  if (pilot.lowM) holdHeight(input, heli, lowOver(state, map, heli) + HELI.GEAR_HEIGHT_M + pilot.lowM);
  else holdHeight(input, heli, base.y + 120);
}
function attack(pilot, state, map, input, quarry) {
  const heli = state.heli;
  const air = quarry.cls === 'air';
  const range = Math.hypot(quarry.x - heli.x, quarry.y - heli.y, quarry.z - heli.z);
  const meet = range > 2500 && air ? interceptPoint(heli, quarry) : quarry;
  steer(input, heli, heading(meet.x - heli.x, meet.z - heli.z));
  const ground = map.heightAt(heli.x, heli.z);
  // the pop-up: just high enough for a clear sight of a ground target, still under a radar's floor
  const popM = !air && range < 4800 ? 10 : 0;
  if (pilot.lowM) holdHeight(input, heli, lowOver(state, map, heli) + HELI.GEAR_HEIGHT_M + pilot.lowM + popM);
  else holdHeight(input, heli, air ? Math.max(quarry.y - 25, ground + 40) : ground + 60);
  // close fast, then sit behind a drone at a safe distance; stand off from things on the ground
  const hard = ARMOUR.includes(quarry.kind);
  const stand = air ? 380 : hard ? 3800 : 900;
  const pace = air ? AIR[quarry.kind].speedMs : 0;
  holdSpeed(input, heli, range > stand * 2 ? HELI.MAX_SPEED_MS : range > stand ? Math.max(pace + 14, 30) : Math.max(pace - 6, 0));
  if (heli.targetId !== quarry.id && state.t - pilot.fired > 0.5) {
    pilot.fired = state.t;
    if (range < 8500) input.cmd.push('target');
    return;
  }
  if (heli.targetId !== quarry.id) return;
  if (heli.lock >= 1 && heli.missileCd <= 0 && wantsMissile(pilot, state, quarry, range)) input.cmd.push('missile');
  input.fireGun = range < GUN.RANGE_M * 0.8 && !heli.gunJam && Math.abs(heli.turretYaw) < 1;
  if (!air && heli.rockets > 0 && range < 2200) {
    const mark = rocketImpactPoint(state, map);
    const time = range / 560;
    if (mark.ok && heli.rocketCd <= 0 && Math.hypot(mark.x - quarry.x - quarry.vx * time, mark.z - quarry.z - quarry.vz * time) < 12) input.cmd.push('rockets');
  }
}
/** One missile a target at a time; the Shturms are kept for what can shoot back while any of that is about. */
function wantsMissile(pilot, state, quarry, range) {
  if (state.shots.some(shot => shot.owner === -1 && shot.target === quarry.id && shot.kind !== 's8')) return false;
  if (quarry.cls === 'air') return range > 900 || quarry.kind === 'geran3' || quarry.kind === 'ka52';
  if (ARMOUR.includes(quarry.kind)) return true;
  return !state.ents.some(ent => ent.alive && isArmour(state, ent) && (!pilot.only || !state.front || pilot.only(ent))) && range > 1500;
}
/** What a pilot does when the crew calls an obstacle (heli.obstacle): up, and no faster. The auto-land looks after itself. */
function heedObstacle(heli, input) {
  if (!heli.obstacle || heli.landing) return;
  input.lift = 1;
  if (input.sy > 0) input.sy = 0;
}
/** Fills `input` for this step. */
export function pilotStep(pilot, state, map, input) {
  const heli = state.heli, mission = state.mission;
  input.sx = 0;
  input.sy = 0;
  input.lift = 0;
  input.fireGun = false;
  if (!heli.alive || heli.crashT > 0) return;
  const done = mission.phase === 'home' || mission.phase === 'over';
  if (heli.landed) {
    pilot.goingHome = false;
    const waiting = heli.serviceOn || (heli.baseId && !fullyServed(heli) && heli.stillT < 4);
    if (!done && !waiting) input.lift = 1;
    return;
  }
  if (heli.warn.missiles > 0 && state.t - pilot.flareT > 1.2) {
    pilot.flareT = state.t;
    input.cmd.push('flare');
  }
  if (needsService(state)) pilot.goingHome = true;
  const quarry = done || pilot.goingHome ? null : pickQuarry(state, pilot.only);
  if (quarry) {
    attack(pilot, state, map, input, quarry);
    heedObstacle(heli, input);
    return;
  }
  if (done || pilot.goingHome) {
    flyHome(pilot, state, map, input);
    heedObstacle(heli, input);
    return;
  }
  // nothing to chase yet: wait over the field
  holdSpeed(input, heli, 30);
  holdHeight(input, heli, (pilot.lowM ? lowOver(state, map, heli) : map.heightAt(heli.x, heli.z)) + (pilot.lowM || 200));
  input.sx = 0.3;
  heedObstacle(heli, input);
}
/** True when the auto-land is flying and the pilot must keep hands off. */
export const pilotHandsOff = state => state.heli.landing;
export { entityById };
