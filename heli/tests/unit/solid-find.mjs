// What the tests of solid things share: the real map, the simulation's world on it, a quiet sortie, and ways to find
// a building or a tree to fly at without pinning where any stands.
import { realMap } from './real-map.mjs';
import { createSim } from '../../js/model/sim.js';
import { worldOf } from '../../js/model/world.js';
import { CROWN, TRUNK, HARD } from '../../js/model/solids.js';
import { TILE_M } from '../../js/model/pattern.js';
import { TOWNS } from '../../js/model/places.js';

export const map = await realMap();
export const world = worldOf(map);
const found = [];
export const quietSim = (options = {}) => {
  const state = createSim(map, 'long-night', { seed: 3, threats: 'real', fuel: 'off', ...options });
  state.mission.flags.nextT = 1e9;
  state.wing = null;                   // alone, and nobody chats
  state.talk = null;
  return state;
};

/** The first building of a kind round a town's middle: { x, y, z, yaw, top: its highest solid, solids }. */
export function findBuilding(town, kinds, reachM = 5000, good = () => true) {
  let best = null;
  for (let r = 0; r * TILE_M <= reachM && !best; r++) {
    for (let j = -r; j <= r && !best; j++) for (let i = -r; i <= r && !best; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const x0 = (Math.floor(town.x / TILE_M) + i) * TILE_M, z0 = (Math.floor(town.z / TILE_M) + j) * TILE_M;
      world.town.buildingsIn(x0, z0, x0 + TILE_M, z0 + TILE_M, (rec, k) => {
        if (best || !kinds.includes(rec.kind[k]) || rec.sink[k] !== 0) return;
        const one = { x: rec.x_[k], y: rec.y[k], z: rec.z_[k], yaw: rec.yaw[k], kind: rec.kind[k] };
        candidates.push(one);
      });
      // (the town is not asked again while it is being asked: the candidates are looked at afterwards)
      while (candidates.length && !best) {
        const one = candidates.shift();
        one.solids = world.lotSolids(null, one.x, one.z, []).slice();
        one.top = Math.max(...one.solids.map(s => s.y1));
        if (good(one)) best = one;
      }
      candidates.length = 0;
    }
  }
  return best;
}
const candidates = [];
/** Where to start a straight run at a building from `far` metres out, `up` over its foot, with nothing else in the way: { x, z, y, yaw }. */
export function runAt(block, far, up) {
  for (let k = 0; k < 16; k++) {
    const a = block.yaw + k * Math.PI / 8, x = block.x + Math.sin(a) * far, z = block.z + Math.cos(a) * far, y = block.y + up;
    const mine = h => h && h.solid.own && h.solid.own.lot === block.solids[0].own.lot;
    // the way must be clear the whole width of the rotor, at the blades' height and at the belly's
    let clear = true;
    for (let side = -11; side <= 11; side += 2) for (const dy of [3, 1.8, -1.5, -4.5]) {
      const ox = Math.cos(a) * side, oz = -Math.sin(a) * side;
      const hit = world.firstHit(null, x + ox, y + dy, z + oz, block.x + ox, y + dy, block.z + oz);
      clear = clear && (Math.abs(side) < 1.5 ? mine(hit) : !hit || mine(hit));
    }
    // and nothing may stand where the run starts
    world.near(null, x, z, 16, found, true);
    clear = clear && !found.some(s => s.y1 > y - 6);
    world.near(null, (x + block.x) / 2, (z + block.z) / 2, far / 2 + 12, found, true);
    const off = s => Math.abs((s.x - x) * Math.cos(a) - (s.z - z) * Math.sin(a));
    const trees = found.some(s => s.soft !== HARD && s.y1 > y - 3 && off(s) < 12 + s.r);
    if (clear && !trees) return { x, z, y, yaw: Math.atan2(block.x - x, -(block.z - z)) };
  }
  return null;
}
/** A single tree with nothing else within `clearM` of it, round a point. */
export function findTree(x, z, clearM = 30) {
  for (let r = 0; r < 30; r++) {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const cx = x + i * TILE_M, cz = z + j * TILE_M;
      world.near(null, cx, cz, TILE_M / 2, found, true);
      const crowns = found.filter(s => s.soft === CROWN && s.y1 - s.y0 > 5);
      for (const crown of crowns) {
        world.near(null, crown.x, crown.z, clearM, found, true);
        if (found.every(s => s.own === crown.own)) return { crown, stem: found.find(s => s.soft === TRUNK) };
      }
    }
  }
  return null;
}
/**
 * Runs along the real streets within `reachM` of a point: each a list of { x, z, yaw } every `stepM` metres along one
 * line of the map, `aside` metres to its right, long enough to be flown along.
 */
export function streetRuns(town, reachM, stepM, aside = 0, leastM = 150) {
  const data = map.towns, corner = {}, runs = [];
  for (let slot = 0; slot < data.tiles; slot++) {
    const x0 = (data.colOf[slot] + 0.5) * data.tileM, z0 = (data.rowOf[slot] + 0.5) * data.tileM;
    if (Math.max(Math.abs(x0 - town.x), Math.abs(z0 - town.z)) > reachM) continue;
    let run = [], ax = 0, az = 0, along = 0, next = 0;
    const end = () => { if (run.length * stepM >= leastM) runs.push(run); run = []; along = next = 0; };
    for (let k = 0, n = data.cornersOf(slot); k < n; k++) {
      data.corner(slot, k, corner);
      if (corner.cls !== 0) end();
      else {
        const length = Math.hypot(corner.x - ax, corner.z - az), ux = (corner.x - ax) / length, uz = (corner.z - az) / length;
        for (; length > 0 && next < along + length; next += stepM) run.push({ x: ax + ux * (next - along) - uz * aside, z: az + uz * (next - along) + ux * aside, yaw: (Math.atan2(ux, -uz) + Math.PI * 2) % (Math.PI * 2) });
        along += length;
      }
      ax = corner.x; az = corner.z;
    }
    end();
  }
  return runs;
}
export const odesa = TOWNS.find(t => t.name === 'Odesa');
export const mykolaiv = TOWNS.find(t => t.name === 'Mykolaiv');

