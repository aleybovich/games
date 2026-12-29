// The Ka-52s of the endless world: when the player has done damage behind the front in the last while, a pair comes to
// look for the helicopter there, sooner the more was destroyed (front.anger). How each of them flies and shoots is air-ai.js's,
// which also turns them back a few kilometres over our ground. Pure.
//
//   front.patrol  { wait (seconds of anger until the next pair), over (seconds the helicopter has been behind the front),
//                 ids (the two, while they are up), since (state.t when they came), told }
import { KA52, WORLD } from './config.js';
import { HALF_H_M, HALF_W_M } from './geo.js';
import { addGroup, between, radio, spawnGunship, threatsOff } from './spawn.js';
import { away, entOf } from './front-units.js';

export const newPatrol = () => ({ wait: WORLD.PATROL_S, over: 0, ids: [], since: 0, told: false });

const theirs = (map, x, z) => Math.abs(x) < HALF_W_M - 3000 && Math.abs(z) < HALF_H_M - 3000 && map.isOccupied(x, z);
/** Where they come from: over their own ground, as far from ours as can be, out of sight of the helicopter. */
function comesFrom(state, map) {
  const { heli } = state;
  let best = null, most = -1;
  for (let k = 0; k < 16; k++) {
    const turn = k * Math.PI / 8, x = heli.x + Math.sin(turn) * WORLD.PATROL_FROM_M, z = heli.z - Math.cos(turn) * WORLD.PATROL_FROM_M;
    if (!theirs(map, x, z)) continue;
    let deep = between(state, 0, 0.9);
    for (let n = 0; n < 8; n++) if (theirs(map, x + Math.sin(n * 0.785) * 5000, z + Math.cos(n * 0.785) * 5000)) deep += 1;
    if (deep > most) { most = deep; best = { x, z }; }
  }
  return best;
}
/** Round and round the place where the helicopter was last known, as far as that is their ground. */
function beat(state, map) {
  const { heli } = state, points = [{ x: heli.x, z: heli.z }];
  for (let k = 0; k < 4; k++) {
    const x = heli.x + Math.sin(k * Math.PI / 2 + 0.6) * WORLD.PATROL_ROUND_M, z = heli.z - Math.cos(k * Math.PI / 2 + 0.6) * WORLD.PATROL_ROUND_M;
    if (theirs(map, x, z)) points.push({ x, z });
  }
  return points;
}
function send(state, map) {
  const { patrol } = state.front, from = comesFrom(state, map);
  if (!from) { patrol.wait = 30; return; }
  const group = addGroup(state, '', 2, true), route = beat(state, map);
  for (const aside of [-1, 1]) patrol.ids.push(spawnGunship(state, map, from.x + aside * 220, from.z + aside * 90, route, group).id);
  Object.assign(patrol, { since: state.t, told: false });
}
const SIDES = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const sideOf = (from, to) => SIDES[(Math.round(Math.atan2(to.x - from.x, -(to.z - from.z)) / (Math.PI / 4)) + 8) % 8];
/** The nearest of the two that Control has told of, for the screens: { n, km } or null. */
export function gunshipsNear(state) {
  let n = 0, least = Infinity;
  for (const id of state.front.patrol.ids) {
    const ent = entOf(state, id);
    if (ent && ent.alive && ent.seen) { n += 1; least = Math.min(least, away(ent, state.heli)); }
  }
  return n ? { n, km: Math.max(1, Math.round(least / 1000)) } : null;
}
function goHome(state, up) {
  const { patrol } = state.front;
  state.ents = state.ents.filter(ent => !up.includes(ent));
  if (up.some(ent => ent.id === state.heli.targetId)) state.heli.targetId = 0;
  if (patrol.told) radio(state, 'Control: the gunships have turned for home.');
  Object.assign(patrol, { ids: [], wait: WORLD.PATROL_S * between(state, 0.8, 1.2), over: 0, told: false });
}
/** Once a second. */
export function tickPatrol(state, map) {
  const { front, heli } = state, { patrol } = front;
  if (!patrol.ids.length) {
    patrol.over = heli.alive && !heli.landed && map.isOccupied(heli.x, heli.z) ? patrol.over + WORLD.TICK_S : 0;
    if (front.anger < WORLD.PATROL_LEAST || threatsOff(state)) return;
    patrol.wait = Math.max(0, patrol.wait - WORLD.TICK_S * Math.min(1, front.anger / WORLD.ANGER_FULL));
    if (patrol.wait <= 0 && patrol.over > WORLD.PATROL_OVER_S) send(state, map);
    return;
  }
  const up = patrol.ids.map(id => entOf(state, id)).filter(ent => ent && ent.alive);
  if (!up.length) {
    Object.assign(patrol, { ids: [], wait: WORLD.PATROL_AGAIN_S, over: 0, told: false });
    radio(state, 'Control: both gunships are down. They will not send others for a while.');
    return;
  }
  let near = Infinity;
  for (const ent of up) {
    near = Math.min(near, away(ent, heli));
    if (patrol.told) ent.ai.told = true;
    // (over water nothing else turns them back: air-ai.js only knows our ground)
    if (theirs(map, ent.x, ent.z)) { ent.ai.ox = ent.x; ent.ai.oz = ent.z; }
    else if (Math.hypot(ent.x - ent.ai.ox, ent.z - ent.ai.oz) > KA52.MAX_INTO_UA_M) { ent.ai.mode = 'patrol'; ent.ai.t2 = 40; }
  }
  if (!patrol.told && heli.alive && near < WORLD.PATROL_TOLD_M) {
    patrol.told = true;
    for (const ent of up) ent.ai.told = true;
    const first = up.reduce((a, b) => (away(a, heli) < away(b, heli) ? a : b));
    state.events.push({ type: 'alarm', here: true });
    radio(state, `Control: two Ka-52 gunships ${Math.round(near / 1000)} km ${sideOf(heli, first)} of you, looking for you. They do not come far over the front.`, 'control', true);
  }
  const fought = state.shots.some(shot => patrol.ids.includes(shot.owner) || patrol.ids.includes(shot.target));
  if (!fought && near > WORLD.PATROL_GONE_M && (state.t - patrol.since > WORLD.PATROL_STAY_S || near > WORLD.SLEEP_M)) goHome(state, up);
}
/** Hours go by in which nobody flies: whoever was up has landed. */
export function passPatrol(front) { Object.assign(front.patrol, newPatrol()); }
