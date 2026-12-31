// Fast time and the enemy: it ends when a target comes near that the player knows of. Pure; the caller keeps the list of
// those that were near already, so that each says so once and the player may go fast again beside it.
export const TARGET_NEAR_M = 4830;    // three miles
const FORGET_M = 5600;                // farther off than this it is new again
const TROOPS_M = 2200;
const GROUP_M = 1500;                 // what stands or flies this near one that is on the list already belongs to it
const ON_THE_MAP = new Set(['launcher', 'depot', 'radar']);     // in the endless world these are on the map before anybody sees them

const isKnown = (state, ent) => ent.alive && ent.side === 'ru' && (ent.seen || ent.known || (Boolean(state.front) && ON_THE_MAP.has(ent.kind)));

// (the troops along the line stop nobody who flies by: only what can shoot, once it nearly can)
const nearM = ent => (!(ent.ai && ent.ai.war) ? TARGET_NEAR_M : ent.kind === 'ifv' || ent.kind === 'nest' ? TROOPS_M : 0);
/** Brings the list (ids of targets that are near) up to date; true when one has come near that belongs to none on it. */
export function targetComesNear(state, near) {
  const { heli, ents } = state, range = ent => Math.hypot(ent.x - heli.x, ent.z - heli.z);
  for (let i = near.length - 1; i >= 0; i--) {
    const ent = ents.find(one => one.id === near[i]);
    if (!ent || !ent.alive || range(ent) > FORGET_M) near.splice(i, 1);
  }
  const before = near.length;
  let news = false;
  for (const ent of ents) {
    if (range(ent) > nearM(ent) || near.includes(ent.id) || !isKnown(state, ent)) continue;
    let joins = false;
    for (let i = 0; i < before && !joins; i++) {
      const one = ents.find(other => other.id === near[i]);
      joins = Math.hypot(one.x - ent.x, one.z - ent.z) < GROUP_M;
    }
    near.push(ent.id);
    if (!joins) news = true;
  }
  return news;
}
