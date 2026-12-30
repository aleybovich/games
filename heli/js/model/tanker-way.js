// The ground a fuel truck works on: where it stops beside a helicopter in a field, the way it comes in by and the
// way it leaves by, kept clear of walls, trees, water and steep ground. All of it is worked out once, when the
// truck is called, into a plan of a few numbers (planVisit); where the truck is on its way is then a formula
// (wayAt). Pure.
//
// The truck and its driver are models that face their own +z with +x to their left. `turn` is the angle such a
// model is turned by about the upright axis: it looks along (sin turn, cos turn) and its left is (cos turn, -sin
// turn). (A heading, as the rest of the simulation has it, is PI - turn.)
import { worldOf } from './world.js';
import { planDistance, CROWN } from './solids.js';
import { HELI, TANKER } from './config.js';
import { angleDelta } from './rng.js';
import { POINTS as TRUCK } from './actors/fuel-truck.js';

/**
 * The fuel fillers of the Mi-24, one each side of the hull behind the wing (engine/models-mi24.js draws them):
 * out from the middle line, back from the mast, and up from the ground.
 */
export const FILLER = { x: 0.82, z: 2.75, up: 1.5 };
/** Where a person stands to hold the nozzle in it: so far back from it, and so far to their own left (actors/person-moves.js: fuelHold). */
const HOLD_BACK_M = 0.55, HOLD_ASIDE_M = 0.23;
export const REAR_M = 2.1, WHEELBASE_M = 5.1;      // the middle of the two rear axles behind the truck's origin, and the front one ahead of that
export const STRIDE_M = 1.34;         // a cycle of the walk with the hose
/** The length of the walk with the hose: whole strides, so that it starts and ends with the feet where the next move has them. */
export const hoseWalkM = strides => STRIDE_M * (strides + 0.5);

const HALF_M = 262, CELL_M = 2;       // the ground looked at, a square about the helicopter, and its cells
const SIDE = Math.ceil(2 * HALF_M / CELL_M);
const WIDE_M = 1.75;                  // half the truck and a little
const ROOF_M = 3.4;                   // what hangs higher than this over the ground does not touch it
const FREE = 0, LEAVES = 1, WALL = 2;
const COST = { [FREE]: 0, [LEAVES]: 20, [WALL]: 100 };
const WATER_COST = 60, STEEP_COST = 8, STEEP = 0.17;
const STEP_M = 4;
const BENDS = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 1.9, -1.9, 2.5, -2.5];
const LEADS_M = [12, 24, 40];
const RUNS = [1, 0.72, 0.5];          // where the full run cannot be had: a shorter one
const SWINGS = [0, 0.3, 0.6];         // the truck may stand turned away from the helicopter by this
const STRIDES = [6, 7];
const IN_VIEW_COST = 1.5, IN_VIEW_RAD = 0.6, OFF_ROAD_COST = 0.6;

const cells = new Uint8Array(SIDE * SIDE);
const solids = [];
const spot = { x: 0, z: 0, turn: 0, bend: 0 };

/** The place `m` metres along a way: { x, z, turn (the way it runs there), bend: -1, 0 or 1 }. way: { x, z, turn, lead, bend }: straight for `lead`, round by `bend` radians (left is positive), and straight on. */
export function wayAt(way, m, out = spot) {
  const straight = Math.min(m, way.lead), sin = Math.sin(way.turn), cos = Math.cos(way.turn);
  out.x = way.x + sin * straight;
  out.z = way.z + cos * straight;
  out.turn = way.turn;
  out.bend = 0;
  let left = m - way.lead;
  if (left <= 0 || way.bend === 0) {
    if (left > 0) { out.x += sin * left; out.z += cos * left; }
    return out;
  }
  const side = Math.sign(way.bend), r = TANKER.BEND_R_M, round = Math.min(left / r, Math.abs(way.bend));
  const turn = way.turn + side * round;
  out.x += side * r * (cos - Math.cos(turn));
  out.z += side * r * (Math.sin(turn) - sin);
  out.turn = turn;
  left -= round * r;
  if (left > 1e-9) { out.x += Math.sin(turn) * left; out.z += Math.cos(turn) * left; }
  else out.bend = side;
  return out;
}

/** Marks what stands near the helicopter on the square: everything a truck would touch. */
function survey(state, map) {
  const heli = state.heli;
  cells.fill(FREE);
  worldOf(map).near(state, heli.x, heli.z, HALF_M, solids, true);
  for (const solid of solids) {
    const ground = map.heightAt(solid.x, solid.z);
    if (solid.y0 > ground + ROOF_M || solid.y1 < ground + 0.3) continue;
    stamp(heli, solid, solid.r, solid.soft === CROWN ? LEAVES : WALL, planDistance);
  }
  // what a wheel of the helicopter may touch on a forward base, and the truck may not: fuel bladders, sandbags, the crew's places
  for (const site of worldOf(map).sites.bases) {
    if (site.kind !== 'farp' || Math.hypot(site.x - heli.x, site.z - heli.z) > HALF_M + 60) continue;
    for (const item of site.items) if (LOW[item.type]) stamp(heli, item, Math.hypot(...LOW[item.type]), WALL, fromLow);
    for (const place of [...site.crew.home, site.crew.cart]) stamp(heli, place, CREW_M, WALL, fromCrew);
  }
}
/** Half the width and the depth of the low things of a forward base (farps.js, KIT). */
const LOW = { bladder: [2.6, 2.8], sandbags: [2.8, 0.4] }, CREW_M = 0.8;
const fromCrew = (place, x, z) => Math.hypot(place.x - x, place.z - z) - CREW_M;
function fromLow(item, x, z) {
  const dx = x - item.x, dz = z - item.z, cos = Math.cos(item.heading), sin = Math.sin(item.heading), [wide, deep] = LOW[item.type];
  return Math.hypot(Math.max(0, Math.abs(dx * cos + dz * sin) - wide), Math.max(0, Math.abs(-dx * sin + dz * cos) - deep));
}
/** Marks the cells where the truck would touch something about `thing`; distance(thing, x, z) is how far a point is from it. */
function stamp(heli, thing, sizeM, mark, distance) {
  const x0 = heli.x - HALF_M, z0 = heli.z - HALF_M, reach = sizeM + WIDE_M;
  const i0 = Math.max(0, Math.floor((thing.x - reach - x0) / CELL_M)), i1 = Math.min(SIDE - 1, Math.floor((thing.x + reach - x0) / CELL_M));
  const j0 = Math.max(0, Math.floor((thing.z - reach - z0) / CELL_M)), j1 = Math.min(SIDE - 1, Math.floor((thing.z + reach - z0) / CELL_M));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const at = j * SIDE + i;
    if (cells[at] >= mark || distance(thing, x0 + (i + 0.5) * CELL_M, z0 + (j + 0.5) * CELL_M) > WIDE_M + CELL_M / 2) continue;
    cells[at] = mark;
  }
}
/** What standing on a point costs the truck: nothing on clear, level, dry ground. */
function groundCost(heli, map, x, z) {
  const i = Math.floor((x - heli.x + HALF_M) / CELL_M), j = Math.floor((z - heli.z + HALF_M) / CELL_M);
  let cost = i >= 0 && j >= 0 && i < SIDE && j < SIDE ? COST[cells[j * SIDE + i]] : 0;
  if (map.isWater(x, z)) cost += WATER_COST;
  const y = map.heightAt(x, z);
  if (Math.hypot(map.heightAt(x + 4, z) - y, map.heightAt(x, z + 4) - y) > STEEP * 4) cost += STEEP_COST;
  return cost + nearHeli(heli, x, z);
}
/** The helicopter itself: under the blades and along the tail is no place for a truck. */
function nearHeli(heli, x, z) {
  const dx = x - heli.x, dz = z - heli.z, sin = Math.sin(heli.yaw), cos = Math.cos(heli.yaw);
  const across = Math.abs(dx * cos + dz * sin), back = -dx * sin + dz * cos;
  if (Math.hypot(dx, dz) < HELI.ROTOR_RADIUS_M + 1.5) return COST[WALL];
  return across < 5 && back > 0 && back < 16 ? COST[WALL] : 0;
}
/** What a whole way costs, given up as soon as it is more than `most`. */
function wayCost(heli, map, way, runM, most) {
  let cost = 0;
  for (let m = 0; m <= runM && cost < most; m += STEP_M) {
    const at = wayAt(way, m);
    cost += groundCost(heli, map, at.x, at.z);
  }
  return cost;
}
const road = { road: 0, rail: 0, roadPiece: 0, railPiece: 0 };
function startCost(heli, map, way, runM) {
  const at = wayAt(way, runM);
  const heading = Math.atan2(at.x - heli.x, heli.z - at.z);
  const ahead = Math.abs(angleDelta(heli.yaw, heading)) < IN_VIEW_RAD ? IN_VIEW_COST : 0;      // (it is not there one moment and there the next: better behind the pilot)
  return ahead + (map.roads && map.roads.near(at.x, at.z, road).road === Infinity ? OFF_ROAD_COST : 0);
}
/** The cheapest way from (x, z) along `turn`; `cost` with it. coming: it is driven the other way round, toward that place. */
function bestWay(heli, map, x, z, turn, fullM, coming) {
  let best = null, least = Infinity;
  for (let s = 0; s < RUNS.length; s++) {
    for (let b = 0; b < BENDS.length; b++) {
      for (let l = 0; l < LEADS_M.length; l++) {
        const own = s * 30 + Math.abs(BENDS[b]) * 0.15 + l * 0.1;
        if (own >= least || (b === 0 && l > 0)) continue;
        const way = { x, z, turn, lead: LEADS_M[l], bend: BENDS[b] }, runM = fullM * RUNS[s];
        const start = own + (coming ? startCost(heli, map, way, runM) : 0);
        const cost = start >= least ? start : start + wayCost(heli, map, way, runM, least - start);
        if (cost < least) { least = cost; best = way; best.run = runM; }
      }
    }
  }
  best.cost = least;
  return best;
}

/** Where everybody stands for one way of parking: side (1: the helicopter's right), the hose walk's strides, the truck's swing. */
function standAt(heli, side, strides, swing) {
  const rx = Math.cos(heli.yaw), rz = Math.sin(heli.yaw), bx = -Math.sin(heli.yaw), bz = Math.cos(heli.yaw);
  const fillX = heli.x + rx * side * FILLER.x + bx * FILLER.z, fillZ = heli.z + rz * side * FILLER.x + bz * FILLER.z;
  const lookX = -side * rx, lookZ = -side * rz, turn = Math.atan2(lookX, lookZ);
  // the person's own left is (lookZ, -lookX)
  const kx = fillX - lookX * HOLD_BACK_M + lookZ * HOLD_ASIDE_M, kz = fillZ - lookZ * HOLD_BACK_M - lookX * HOLD_ASIDE_M;
  const walk = hoseWalkM(strides), sx = kx - lookX * walk, sz = kz - lookZ * walk;
  const truckTurn = turn - Math.PI / 2 - swing, sin = Math.sin(truckTurn), cos = Math.cos(truckTurn);
  const [px, , pz] = TRUCK.cabinetStand.at;
  return {
    side, strides, swing, fillX, fillZ, kx, kz, kturn: turn, sx, sz,
    x: sx - (px * cos + pz * sin), z: sz - (-px * sin + pz * cos), turn: truckTurn,
  };
}
/**
 * Plans the truck's visit to the standing helicopter. Always an answer: where no clean one exists, the least bad.
 * { x z turn: the truck where it stops; sx sz: the driver at its cabinet; kx kz kturn: at the filler; fillX fillZ:
 * the filler; side, strides, swing; come, go: the ways in and out (wayAt), of the middle of the rear axles; cost }
 */
export function planVisit(state, map) {
  const heli = state.heli;
  survey(state, map);
  let best = null, least = Infinity;
  for (const swing of SWINGS) for (const strides of STRIDES) for (const side of [1, -1]) {
    const own = swing * 2 + (strides - STRIDES[0]) * 0.5 + (side < 0 ? 0.3 : 0);
    if (own >= least) continue;
    const stand = standAt(heli, side, strides, swing);
    const sin = Math.sin(stand.turn), cos = Math.cos(stand.turn);
    let cost = own;
    for (const along of [-4, -2, 0, 2, 4]) cost += 3 * groundCost(heli, map, stand.x + sin * along, stand.z + cos * along);
    // (the driver's walks: round the back of the truck, and over to the helicopter)
    for (const share of [0, 0.4, 0.7]) cost += 0.5 * cellCost(heli, stand.sx + (stand.kx - stand.sx) * share, stand.sz + (stand.kz - stand.sz) * share);
    cost += Math.abs(map.heightAt(stand.kx, stand.kz) - map.heightAt(heli.x, heli.z)) * 6;
    if (cost >= least) continue;
    const x = stand.x - sin * REAR_M, z = stand.z - cos * REAR_M;
    const come = bestWay(heli, map, x, z, stand.turn + Math.PI, TANKER.RUN_M, true);
    if (cost + come.cost >= least) continue;
    const go = bestWay(heli, map, x, z, stand.turn, TANKER.GONE_M, false);
    cost += come.cost + go.cost;
    if (cost < least) { least = cost; best = { ...stand, come, go, cost }; }
  }
  return best;
}
/** What stands on a point, helicopter and slope apart. */
function cellCost(heli, x, z) {
  const i = Math.floor((x - heli.x + HALF_M) / CELL_M), j = Math.floor((z - heli.z + HALF_M) / CELL_M);
  return COST[cells[j * SIDE + i]];
}
/** Has the world work out a piece of the ground planVisit asks about; `n` counts the calls. Changes no answer. */
export function readyGround(state, map, n) {
  const heli = state.heli, angle = (n % 8) * Math.PI / 4, far = n % 2 ? HALF_M * 1.3 : HALF_M * 0.95;
  worldOf(map).warm(heli.x, heli.z, heli.x + Math.sin(angle) * far, heli.z + Math.cos(angle) * far, true);
}
