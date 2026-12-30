// Our air defence posts, their walls and shooters.
import { current } from './region.js';
import { boxSolid, roundSolid } from './solids.js';
import { turnOf } from './unit-rig.js';

export const GUARDS = current().guards;

/** What stands at a post of a kind: [model, metres to the left of the middle, metres ahead]. */
const STANDS = { truck: [['guntruck', 0, 0]], gepard: [['gepard', 0, 0]], battery: [['samlauncher', 14, 0], ['samradar', -16, -8]], team: [['stand', 0, 0]], jammer: [['jammer', 0, 0]] };
/** Their walls in the frame of the model (+z its front, +x its left), as model/field.js has them. The launcher's tubes stand upright. */
const MODELS = {
  guntruck: { what: 'a gun truck', r: 8, solid: [['box', -1.05, 0, -2.85, 1.05, 1.35, 2.8], ['box', -0.95, 1.35, -0.6, 0.95, 2, 1.6], ['box', -0.5, 1.35, -2.4, 0.5, 2.6, -0.9]] },
  gepard: { what: 'a Gepard', r: 9, solid: [['box', -1.75, 0, -3.85, 1.75, 1.72, 3.85], ['box', -1.75, 1.72, -2, 1.75, 3.25, 1.5]] },
  samlauncher: { what: 'a missile launcher', r: 12, solid: [['box', -1.55, 0, -5.2, 1.55, 3.3, 5.1], ['box', -1.25, 1.4, -6.1, 1.25, 7.95, -4.7]] },
  samradar: { what: 'a radar', r: 12, solid: [['box', -1.55, 0, -5.2, 1.55, 3.65, 5.1], ['round', 0, -2.755, 0.6, 3.6, 5.9], ['round', 0, -2.755, 2.75, 5.8, 8.9]] },
  jammer: { what: 'a jamming station', r: 8, solid: [['box', -1.05, 0, -2.75, 1.05, 1.85, 2.76], ['box', -0.12, 1.85, -1.8, 0.12, 4.75, -1.56], ['box', -0.55, 4.7, -2.23, 0.55, 5.5, -1.13]] },
  stand: { what: 'a launch frame', r: 7, solid: [['box', -1.7, 0, -0.4, 0, 1, 0.45], ['box', 0.1, 0, 0.7, 1.75, 0.6, 1.25]] },
};
const DUG_IN_M = 1;

function wallsOf(at, parts, what) {
  const cos = Math.cos(at.turn), sin = Math.sin(at.turn);
  return parts.map(part => {
    const round = part[0] === 'round', lx = round ? part[1] : (part[1] + part[4]) / 2, lz = round ? part[2] : (part[3] + part[6]) / 2;
    const x = at.x + lx * cos + lz * sin, z = at.z - lx * sin + lz * cos, y0 = round ? part[4] : part[2], foot = at.y + (y0 === 0 ? -DUG_IN_M : y0);
    const solid = round ? roundSolid(x, z, part[3], foot, at.y + part[5], what) : boxSolid(x, z, at.turn, (part[4] - part[1]) / 2, (part[6] - part[3]) / 2, foot, at.y + part[5], what);
    solid.guard = true;                 // (world.js: only where there is a front)
    return solid;
  });
}

const laidOut = new WeakMap();
/**
 * What stands at the posts on a map, in the order of GUARDS: { id, kind (the model), post (its number), x, y, z, yaw (the
 * heading of its front), turn, keepOut, solids, burnt }: filed among the walls of the world as model/field.js's are.
 */
export function guardsOf(map) {
  if (laidOut.has(map)) return laidOut.get(map);
  const list = [];
  GUARDS.forEach((post, n) => {
    const yaw = post.headingDeg * Math.PI / 180, turn = turnOf(yaw), cos = Math.cos(turn), sin = Math.sin(turn);
    for (const [kind, left, ahead] of STANDS[post.kind]) {
      const x = post.x + left * cos + ahead * sin, z = post.z - left * sin + ahead * cos;
      const at = { id: 'guard:' + post.id + ':' + kind, kind, post: n, x, y: map.heightAt(x, z), z, yaw, turn, lot: '', keepOut: [{ x, z, r: MODELS[kind].r }] };
      at.solids = at.burnt = wallsOf(at, MODELS[kind].solid, MODELS[kind].what);
      list.push(at);
    }
  });
  laidOut.set(map, list);
  return list;
}
/** The thing at a post that shoots: its launcher, its gun, its frame. */
const shooters = new WeakMap();
export function shootersOf(map) {
  if (!shooters.has(map)) shooters.set(map, GUARDS.map((post, n) => guardsOf(map).find(at => at.post === n)));
  return shooters.get(map);
}
