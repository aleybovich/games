// How the enemy gets at our air defence (guard.js), the way it is done: a spotter, an Orlan, comes over from behind the
// front and circles until it has found a post; then a Lancet or two are sent at it, or, at a missile battery farther away than
// a Lancet flies, one ballistic missile. Shot down or jammed in time, the spotter finds nothing; and most of what is sent
// misses, is shot down or jammed. It is rare, and there is never more than one hunt at a time. What is hit is out for some hours,
// what is destroyed is replaced a good deal later. Pure; in the ledger:
//
//   front.guard.hunt  { nextH (the hour the next spotter starts), post (the number in GUARDS of what it looks for, or -1: no hunt is
//                     on), at ('search', 'lancets' or 'missile'), spotter (its entity's id), from (the launch site they start
//                     near), due (Lancets still to start), nextT (when the next one starts, or the missile is there) }
//   a unit's outH (the hour it works again, 0: it works) and wreck (it was destroyed, not damaged)
import { GUARD, HUNT } from './config.js';
import { GUARDS } from './guard-posts.js';
import { lightFire } from './obstacles.js';
import { LAUNCH_SITES } from './places.js';
import { nextRandom } from './rng.js';
import { headingTo, radio, spawnAir, threatsOff } from './spawn.js';

export const newHunt = (hours = 0) => ({ nextH: hours + HUNT.FIRST_H, post: -1, at: '', spotter: 0, from: 0, due: 0, nextT: 0 });
export const isOut = unit => unit.outH > 0;

const between = (state, low, high) => low + (high - low) * nextRandom(state);
const away = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** The number of the launch site nearest to a post: where the front is, as far as this goes. */
const siteBy = post => LAUNCH_SITES.reduce((best, place, i) => (away(place, post) < away(LAUNCH_SITES[best], post) ? i : best), 0);
/** What of theirs reaches a post: 'lancet', 'missile', or '' (nothing it is worth). */
export function reachedBy(post) {
  if (away(LAUNCH_SITES[siteBy(post)], post) < HUNT.LANCET_M) return 'lancet';
  return post.kind === 'battery' ? 'missile' : '';
}
function pick(state) {
  const { units } = state.front.guard, weigh = (post, n) => (isOut(units[n]) || !reachedBy(post) ? 0 : HUNT.WORTH[post.kind]);
  let left = nextRandom(state) * GUARDS.reduce((sum, post, n) => sum + weigh(post, n), 0);
  for (let n = 0; n < GUARDS.length; n++) if ((left -= weigh(GUARDS[n], n)) < 0) return n;
  return -1;
}
/** Something of theirs starts behind the front, near a launch site, on its way to a post. */
function send(state, map, kind, post, i, altM) {
  const place = LAUNCH_SITES[i], x = place.x + between(state, -2500, 2500), z = place.z + between(state, -2500, 2500);
  const ent = spawnAir(state, map, kind, x, z, altM, headingTo(x, z, post.x, post.z), 'guard:' + post.id);
  ent.ai.bx = x;
  ent.ai.bz = z;
  return ent;
}
function over(state) {
  Object.assign(state.front.guard.hunt, newHunt(), { nextH: state.front.hours + between(state, ...HUNT.EVERY_H) });
}
/** Something got through to a post, whose ground is at y. missile: the big one. */
export function hitPost(state, id, y, missile = false) {
  const { front } = state, n = GUARDS.findIndex(post => post.id === id), unit = front.guard.units[n], post = GUARDS[n];
  if (!unit || isOut(unit)) return;
  const [destroyed, damaged] = missile ? HUNT.MISSILE : HUNT.LANCET, dice = nextRandom(state);
  if (dice >= destroyed + damaged) { radio(state, `Control: they missed the ${post.name}.`); return; }
  unit.wreck = dice < destroyed;
  unit.outH = front.hours + (unit.wreck ? HUNT.NEW_H : HUNT.MEND_H);
  unit.target = unit.burst = unit.armAt = unit.loadT = 0;
  if (unit.wreck) lightFire(state, post.x, y + 1, post.z, HUNT.FIRE_M);
  radio(state, `Control: the ${post.name} ${unit.wreck ? 'is destroyed. A new one will take a long time.' : 'is hit. It is out for some hours.'}`);
}
/** What was out works again when its hour has come, though not before the eyes of the player. */
export function mendPosts(state) {
  const { front, heli } = state;
  front.guard.units.forEach((unit, n) => {
    if (!isOut(unit) || front.hours < unit.outH || away(heli, GUARDS[n]) < HUNT.UNSEEN_M) return;
    const spec = GUARD[GUARDS[n].kind];
    if (unit.wreck) { unit.left = spec.MAG; unit.store = spec.STORE; unit.dueH = 0; }
    unit.outH = 0;
    unit.wreck = false;
  });
}
const coming = (state, post) => state.ents.some(ent => ent.alive && ent.kind === 'lancet' && ent.goalAsset === 'guard:' + post.id);
/** The spotter circles. When it has found the post, what is sent at it starts; when it is gone, or finds nothing, that is all. */
function search(state, hunt, post, spotter) {
  if (!spotter || spotter.ai.lost) return false;
  if ((spotter.ai.orbitT || 0) < HUNT.FIND_S) return true;
  if (nextRandom(state) >= HUNT.FINDS || isOut(state.front.guard.units[hunt.post])) return false;
  if (reachedBy(post) === 'missile') {
    hunt.at = 'missile';
    hunt.nextT = state.t + HUNT.WARN_S;
    radio(state, `Control: ballistic missile on its way to the ${post.name}!`, 'control', true);
  } else {
    hunt.at = 'lancets';
    hunt.due = nextRandom(state) < HUNT.TWO ? 2 : 1;
    hunt.nextT = state.t;
    radio(state, `Control: the spotter has found the ${post.name}. ${hunt.due === 2 ? 'Two Lancets are' : 'A Lancet is'} on the way there.`);
  }
  return true;
}
function lancets(state, map, hunt, post) {
  if (hunt.due > 0 && state.t >= hunt.nextT) {
    send(state, map, 'lancet', post, hunt.from, between(state, ...HUNT.LANCET_ALT_M));
    hunt.due -= 1;
    hunt.nextT = state.t + HUNT.LANCET_GAP_S;
  }
  return hunt.due > 0 || coming(state, post);
}
function missile(state, map, hunt, post) {
  if (state.t < hunt.nextT) return true;
  const y = map.heightAt(post.x, post.z), off = () => between(state, -HUNT.OFF_M, HUNT.OFF_M);
  state.events.push({ type: 'explode', x: post.x + off(), y, z: post.z + off(), size: HUNT.BLAST_M, kind: 'big' });
  hitPost(state, post.id, y, true);
  return false;
}
/** Once a second. */
export function stepHunt(state, map) {
  const { front } = state, { hunt } = front.guard;
  mendPosts(state);
  // (a spotter that has flown home is gone)
  if (state.ents.some(ent => isHome(state, map, ent))) state.ents = state.ents.filter(ent => !isHome(state, map, ent));
  if (hunt.post < 0) {
    if (front.hours < hunt.nextH || threatsOff(state)) return;
    const n = pick(state);
    if (n < 0) { over(state); return; }
    const post = GUARDS[n], i = siteBy(post), spotter = send(state, map, 'orlan', post, i, between(state, ...HUNT.SPOTTER_ALT_M));
    Object.assign(hunt, { at: 'search', spotter: spotter.id, post: n, from: i });
    radio(state, `Control: a spotter drone is coming over. It is looking for the ${post.name}.`);
    return;
  }
  const post = GUARDS[hunt.post], spotter = state.ents.find(ent => ent.id === hunt.spotter && ent.alive);
  if (hunt.at === 'search' ? search(state, hunt, post, spotter) : hunt.at === 'lancets' ? lancets(state, map, hunt, post) : missile(state, map, hunt, post)) return;
  if (spotter) { spotter.ai.mode = 'home'; spotter.goalAsset = ''; }
  over(state);
}
const isHome = (state, map, ent) => ent.alive && ent.ai.mode === 'home' && away(ent, state.heli) > HUNT.UNSEEN_M && Math.hypot(ent.ai.bx - ent.x, ent.ai.bz - ent.z) < HUNT.HOME_M;
/** Hours in which nobody flies: the hunt that was on is off. */
export function passHunt(state) {
  if (state.front.guard.hunt.post >= 0) over(state);
}
