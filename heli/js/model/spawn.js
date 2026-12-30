// Putting enemies into the state: a wave of drones, a unit on the ground or the water, a gunship on patrol; and a call
// on the radio about them. The missions' scripts (missions.js) and the endless world (front.js) both use it. Pure.
import { GUARDS } from './guard-posts.js';
import { AIR, GROUND, SPAWN, VARY, KA52, SOLID } from './config.js';
import { worldOf } from './world.js';
import { newEntity } from './state.js';
import { clamp, nextRandom } from './rng.js';

const KM = 1000;
const DEG = Math.PI / 180;
export const headingTo = (fromX, fromZ, toX, toZ) => Math.atan2(toX - fromX, -(toZ - fromZ));

// ---- placing things ---------------------------------------------------------------------------------------------

/**
 * The nearest point to (x, z) that is water or land as asked, and (when `occupied` is not null) on the asked side
 * of the front. Searched in rings; the same every time. If nothing fits nearby the asked point is used.
 */
const walls = [];
function standsClear(map, x, z) {
  worldOf(map).near(null, x, z, SOLID.SPAWN_CLEAR_M, walls);
  return walls.length === 0;
}
export function settle(map, x, z, water, occupied) {
  for (let ring = 0; ring * SPAWN.SETTLE_STEP_M <= SPAWN.SETTLE_MAX_M; ring++) {
    const count = Math.max(1, ring * 8);
    for (let k = 0; k < count; k++) {
      const angle = k / count * Math.PI * 2;
      const px = x + Math.sin(angle) * ring * SPAWN.SETTLE_STEP_M, pz = z - Math.cos(angle) * ring * SPAWN.SETTLE_STEP_M;
      if (map.isWater(px, pz) !== water) continue;
      if (occupied !== null && map.isOccupied(px, pz) !== occupied) continue;
      if (!water && !standsClear(map, px, pz)) continue;       // not in a house, nor hard against its wall
      return { x: px, z: pz };
    }
  }
  return { x, z };
}
/** An enemy of a kind, standing at a point; not yet doing anything. */
export function addEntity(state, kind, cls, x, y, z, yaw) {
  const spec = AIR[kind] || GROUND[kind];
  const ent = newEntity(state.nextId++, kind, cls, 'ru');
  ent.x = x;
  ent.y = y;
  ent.z = z;
  ent.yaw = (yaw % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  ent.hp = spec.hp;
  ent.maxHp = spec.hp;
  state.ents.push(ent);
  return ent;
}
export function addGroup(state, goalName, size, quiet) {
  state.groupsMade += 1;
  const group = { id: state.groupsMade, goal: goalName, size, alive: size, leaked: 0, called: false, cleared: false, quiet: Boolean(quiet) };
  state.groups.push(group);
  return group;
}
/** Where a goal is: an asset by its id, a base as 'base:<id>', or a post of our air defence as 'guard:<id>'. */
export function goalPoint(state, goal) {
  if (goal.startsWith('guard:')) return GUARDS.find(post => post.id === goal.slice(6));
  const list = goal.startsWith('base:') ? state.bases : state.assets;
  const id = goal.startsWith('base:') ? goal.slice(5) : goal;
  return list.find(item => item.id === id);
}
export const threatsOff = state => state.options.threats === 'off';

/** An aircraft at `altM` over the ground, already flying. */
export function spawnAir(state, map, kind, x, z, altM, yaw, goal) {
  const spec = AIR[kind];
  const ground = map.heightAt(x, z);
  const ent = addEntity(state, kind, 'air', x, ground + altM, z, yaw);
  ent.speed = spec.speedMs;
  ent.vx = Math.sin(yaw) * ent.speed;
  ent.vz = -Math.cos(yaw) * ent.speed;
  ent.ai.alt = altM;
  ent.ai.gnd = ground;
  ent.missiles = spec.rearMissile ? 1 : 0;
  if (!goal) return ent;
  const point = goalPoint(state, goal);
  ent.goalAsset = goal;
  ent.ai.gx = point.x;
  ent.ai.gz = point.z;
  return ent;
}
/** The point `distM` back along the line from its end, and the index of the line's point that follows it. */
function pointBefore(line, distM) {
  let left = distM;
  for (let i = line.length - 1; i > 0; i--) {
    const a = line[i - 1], b = line[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (left <= length) return { x: b.x + (a.x - b.x) * left / length, z: b.z + (a.z - b.z) * left / length, next: i };
    left -= length;
  }
  return { x: line[0].x, z: line[0].z, next: 1 };
}
// ---- no two flights alike ---------------------------------------------------------------------------------------
// The script says what a mission is: how many come, for which places, from which side. The rest is drawn from the
// sortie's own random numbers: the track, the shape of the group, who flies where in it, height, distance and gaps.

export const between = (state, low, high) => low + (high - low) * nextRandom(state);
export const oneOf = (state, list) => list[Math.floor(nextRandom(state) * list.length)];
/** The same things in another order. */
export function shuffled(state, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const k = Math.floor(nextRandom(state) * (i + 1));
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
}
/** Shapes of a group: the place of number i of n, as [to the right, back], in spacings of SPAWN.FORMATION_M. */
const SHAPES = {
  arrow: i => [(i % 2 ? 1 : -1) * Math.ceil(i / 2), Math.ceil(i / 2) * 0.7],
  line: (i, n) => [i - (n - 1) / 2, 0],
  trail: i => [(i % 2) * 0.4, i * 1.3],
  slant: (i, n) => [i - (n - 1) / 2, i * 0.9],
  halves: (i, n) => [(i < n / 2 ? -2 : 2) + (i % 2) * 0.8, (i % Math.ceil(n / 2)) * 0.9],
};
const SHAPE_NAMES = Object.keys(SHAPES);

/**
 * A wave of drones: { kinds, from, via: [{x, z}], goal, alt, altM, startKm, quiet }; altM: the least and the most its
 * height may come out as, where the briefing names it. They come from `from` (a point of
 * ENTRIES) by way of `via` to the goal; the wave is met `startKm` before the goal along that line, as if it had
 * flown the rest already. Each drone gets its own slot in a loose formation. The whole track is pushed to one side by
 * up to VARY.SIDE_M where it starts, less and less toward the goal.
 */
export function spawnWave(state, map, wave) {
  const goal = goalPoint(state, wave.goal);
  const line = [wave.from, ...(wave.via || []), goal];
  const start = pointBefore(line, wave.startKm * between(state, 1, VARY.FARTHER) * KM);
  const ahead = line[start.next];
  const yaw = headingTo(start.x, start.z, ahead.x, ahead.z);
  const rightX = Math.cos(yaw), rightZ = Math.sin(yaw);
  const group = addGroup(state, wave.goal.startsWith('base:') ? '' : goal.name, wave.kinds.length, wave.quiet);
  const kinds = shuffled(state, wave.kinds), shape = SHAPES[oneOf(state, SHAPE_NAMES)];
  const drawn = wave.alt * between(state, VARY.LOWER, VARY.HIGHER), height = wave.altM ? clamp(drawn, ...wave.altM) : drawn;
  const push = between(state, -VARY.SIDE_M, VARY.SIDE_M);
  const whole = Math.hypot(goal.x - start.x, goal.z - start.z);
  const pushAt = point => push * Math.min(1, Math.hypot(goal.x - point.x, goal.z - point.z) / whole);
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i] === 'geran2armed' && threatsOff(state) ? 'geran2' : kinds[i];
    const [right, behind] = shape(i, kinds.length);
    const side = (right + between(state, -VARY.LOOSE, VARY.LOOSE)) * SPAWN.FORMATION_M;
    const back = (behind + between(state, 0, VARY.LOOSE)) * SPAWN.FORMATION_M;
    const alt = height + (i % 3) * 15;
    const off = side + pushAt(start);
    const x = start.x + rightX * off - Math.sin(yaw) * back, z = start.z + rightZ * off + Math.cos(yaw) * back;
    const ent = spawnAir(state, map, kind, x, z, alt, yaw, wave.goal);
    ent.group = group.id;
    for (let k = start.next; k < line.length - 1; k++) {
      const aside = side * 0.6 + pushAt(line[k]);
      ent.route.push({ x: line[k].x + rightX * aside, z: line[k].z + rightZ * aside, alt });
    }
  }
  return group;
}
/**
 * A ground or sea unit: { kind, x, z, headingDeg, route: [{x, z}], loop, known }. It is moved onto the nearest
 * land held by Russia (a boat: onto water). With threats off, air defence is not placed at all.
 */
export function spawnUnit(state, map, unit) {
  const spec = GROUND[unit.kind];
  if (threatsOff(state) && (spec.sam || unit.kind === 'zu23')) return null;
  const sea = Boolean(spec.sea);
  const spot = settle(map, unit.x, unit.z, sea, sea ? null : true);
  const yaw = unit.route && unit.route.length ? headingTo(spot.x, spot.z, unit.route[0].x, unit.route[0].z) : (unit.headingDeg || 0) * DEG;
  const ent = addEntity(state, unit.kind, sea ? 'sea' : 'ground', spot.x, map.heightAt(spot.x, spot.z), spot.z, yaw);
  ent.missiles = spec.missiles || 0;
  ent.known = Boolean(unit.known);
  ent.loop = Boolean(unit.loop);
  for (const point of unit.route || []) ent.route.push({ x: point.x, z: point.z, alt: 0 });
  return ent;
}
/** A Ka-52 on a patrol loop. With threats off there are none. */
export function spawnGunship(state, map, x, z, route, group) {
  if (threatsOff(state)) return null;
  const yaw = headingTo(x, z, route[0].x, route[0].z);
  const ent = spawnAir(state, map, 'ka52', x, z, AIR.ka52.altM[0] + 40, yaw, '');
  ent.missiles = KA52.MISSILES;
  ent.loop = true;
  ent.ai.mode = 'patrol';
  ent.group = group ? group.id : 0;
  for (const point of route) ent.route.push({ x: point.x, z: point.z, alt: AIR.ka52.altM[0] + 40 });
  return ent;
}

/** A call on the radio. An urgent one (the pilot must hear it now) goes in front of everything else that is being said. */
export function radio(state, text, from = 'control', urgent = false) {
  if (urgent) state.events.push({ type: 'radio', from, urgent: true, text });
  else state.events.push({ type: 'radio', from, text });
}
