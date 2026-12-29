// The second helicopter over there (the endless world, told to come along): it takes the guards and then the launchers
// where the player attacks, keeps out of the reach of the big radar missiles, and flies home when it is hurt. How it
// flies and shoots is wingman.js's. It is never lost: hurt enough, it leaves. Pure.
import { GROUND, WING } from './config.js';
import { clamp, nextRandom } from './rng.js';
import { threatRings } from './ground-ai.js';

/** Told to come along in the endless world, it attacks what stands on the ground too. */
export const comesAlong = (state, wing) => Boolean(state.front) && wing.order === 'stay';
const byRadar = kind => GROUND[kind].sam === 'radar';
export const shoots = kind => Boolean(GROUND[kind].gunRangeM || GROUND[kind].sam);

/** Looks up, now and then, which reaches of radar missiles it must keep out of: those the map shows. */
export function lookOut(state, wing) {
  if (!comesAlong(state, wing) && !wing.keep.length) return;
  wing.keep = threatRings(state).filter(ring => byRadar(ring.kind) && Math.hypot(ring.x - wing.x, ring.z - wing.z) < WING.KEEP_LOOK_M)
    .map(ring => ({ x: Math.round(ring.x), z: Math.round(ring.z), r: Math.round(ring.rangeM) + WING.KEEP_M }));
}
export const isKeptOut = (wing, x, z) => wing.keep.some(ring => Math.hypot(ring.x - x, ring.z - z) < ring.r);
const point = { x: 0, z: 0 };
/** Where to steer for (x, z) without flying through one of those: round it, or up to its edge. */
export function roundAbout(wing, x, z) {
  point.x = x;
  point.z = z;
  for (const { x: cx, z: cz, r } of wing.keep) {
    const wx = wing.x - cx, wz = wing.z - cz, far = Math.hypot(wx, wz) || 1;
    if (far < r) { point.x = cx + wx / far * (r + 1500); point.z = cz + wz / far * (r + 1500); return point; }
    const tx = point.x - cx, tz = point.z - cz, deep = Math.hypot(tx, tz) || 1;
    if (deep < r) { point.x = cx + tx / deep * r; point.z = cz + tz / deep * r; }
    const dx = point.x - wing.x, dz = point.z - wing.z, along = clamp(-(wx * dx + wz * dz) / (dx * dx + dz * dz || 1), 0, 1);
    if (Math.hypot(wx + dx * along, wz + dz * along) >= r - 1) continue;
    // along the tangent, on the side the point lies
    const side = wx * (point.z - cz) - wz * (point.x - cx) >= 0 ? 1 : -1, turn = Math.acos(Math.min(1, r / far)) * side, k = (r + 200) / far;
    point.x = cx + (wx * Math.cos(turn) - wz * Math.sin(turn)) * k;
    point.z = cz + (wx * Math.sin(turn) + wz * Math.cos(turn)) * k;
  }
  return point;
}
/** What it shoots at on the ground: near the player, seen, not what the player has marked; who shoots first, then launchers, then the rest. */
export function chooseGround(state, wing) {
  const { heli } = state;
  if (heli.landed || !heli.alive) return null;
  let best = null, least = Infinity, marked = null;
  for (const ent of state.ents) {
    if (!ent.alive || !ent.seen || ent.cls === 'air' || ent.side !== 'ru' || byRadar(ent.kind)) continue;
    if (Math.hypot(ent.x - heli.x, ent.z - heli.z) > WING.ALONG_M || isKeptOut(wing, ent.x, ent.z)) continue;
    if (ent.id === heli.targetId) { marked = ent; continue; }
    const cost = Math.hypot(ent.x - wing.x, ent.z - wing.z) + (shoots(ent.kind) ? 0 : ent.kind === 'launcher' ? 5000 : 9000);
    if (cost < least) { least = cost; best = ent; }
  }
  return best || marked;
}
/** Where it flies for a target on the ground: at it, and close to it away for a breath, to come round again. */
export function attackRun(wing, ent, dt) {
  wing.awayT = Math.max(0, wing.awayT - dt);
  const dx = ent.x - wing.x, dz = ent.z - wing.z, range = Math.hypot(dx, dz) || 1;
  if (range < WING.RUN_BREAK_M && !wing.awayT) wing.awayT = WING.RUN_AWAY_S;
  if (!wing.awayT) return { x: ent.x, z: ent.z, speed: range > 2500 ? 80 : WING.RUN_MS };
  return { x: wing.x + Math.sin(wing.yaw) * 900, z: wing.z - Math.cos(wing.yaw) * 900, speed: WING.RUN_MS };
}
/** Once a second over there: what the guns and the heat seekers in reach do to it. */
export function takeFire(state, map, wing) {
  if (!comesAlong(state, wing) || state.options.threats === 'off' || wing.mode === 'pad') return;
  const share = state.options.threats === 'easy' ? 0.6 : 1;
  for (const ent of state.ents) {
    if (!ent.alive || ent.cls === 'air' || !shoots(ent.kind)) continue;
    const spec = GROUND[ent.kind], range = Math.hypot(ent.x - wing.x, ent.y - wing.y, ent.z - wing.z), byGun = !spec.sam && range < spec.gunRangeM;
    if (!byGun && !(spec.sam && range < spec.rangeM * 0.8 && ent.missiles > 0)) continue;
    if (nextRandom(wing) > (byGun ? WING.GUN_HITS : WING.MISSILE_HITS) * share || !map.lineOfSight(ent.x, ent.y + 3, ent.z, wing.x, wing.y, wing.z)) continue;
    if (!byGun) ent.missiles -= 1;
    wing.hp = Math.max(1, wing.hp - (byGun ? WING.GUN_COSTS : WING.MISSILE_COSTS));
    state.events.push({ type: 'explode', x: wing.x, y: wing.y - 2, z: wing.z, size: byGun ? 2 : 5, kind: 'air' });
  }
}
