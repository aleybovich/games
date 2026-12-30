// The forward bases, dressed: what of the designer's kit (actors/base-kit.js) stands where on each of the seven,
// on each of the five rearm points too, and where its ground crew lives and keeps its trolley (crew.js, crew-act.js). A base is a pad with the helicopter in its
// middle, stores on one side and fuel and tents on the other, so that the ways in and out over the nose and the tail
// stay free. Pure numbers: sites.js makes a layout of them, engine/scenery-sites.js draws it.
//
// All places are in the pad's own frame: [right, ahead, turn], metres and radians, the helicopter parked looking ahead.
// `turn` is which way a thing's front looks: 0 ahead, a quarter turn (QUARTER) to the right.

const QUARTER = Math.PI / 2;
/** The kit's things by the names the layouts use, and which of its variants each is. */
export const KIT = { pad: 0, bigTent: 1, bladder: 2, ammo: 3, trolley: 4, sandbags: 5, floodlight: 6, sock: 7, cabin: 8, dugout: 9, crater: 10 };
/** What every base keeps: nothing taller than LOW_M nearer the pad's middle than CLEAR_M, and nothing at all taller within FREE_RAD either side of straight ahead and straight behind. */
export const FARP = { CLEAR_M: 16, LOW_M: 1.2, FREE_RAD: Math.PI / 6, REACH_M: 45 };

// ---- the solids of each thing, in an item's own frame as sites.js has it: x to its right, y up, z toward its back.
// (The kit has its front along +z and +x to its left: both turned about.) What stands lower than a wheel is not solid.
export const KIT_HULL = {
  pad: () => [], bladder: () => [], sandbags: () => [],
  bigTent: () => [['box', -3, 0, -5, 3, 2.05, 5], ['box', -2, 2.05, -5, 2, 2.75, 5], ['box', -0.9, 2.75, -5, 0.9, 3.36, 5]],
  ammo: () => [['box', -1.95, 0, -1.2, 1.95, 1.5, 1.2]],
  floodlight: () => [['round', 0, 0, 0.2, 0, 5.05], ['box', -0.75, 4.55, -0.25, 0.75, 5.05, 0.2]],
  sock: () => [['round', 0, 0, 0.3, 0, 6.5]],
  cabin: () => [['box', -2.6, 0, -2, 2.6, 2.9, 2], ['round', -1.89, 1, 0.15, 2.9, 5.95]],
  dugout: () => [['box', -3.3, 0, -3.8, 3.3, 1.2, 3.4], ['box', -2.95, 1.2, -3.8, 2.95, 2.8, 3.7]],
};
export const KIT_WHAT = { bigTent: 'a tent', ammo: 'the ammunition', floodlight: 'a lamp mast', sock: 'a windsock', cabin: 'the control hut', dugout: 'a dugout' };

// ---- where things stand
// Each base has its stores on one side (`side`: 1 right, -1 left): the rows below are written for the right and
// mirrored. Two plans, and each base moves some of it about.

/** The stores, which are the same everywhere (the crew's ways go through them): two stacks with the trolley between, a wall of sandbags behind each. */
const STORES = [['ammo', 18.6, 3.2, -QUARTER], ['ammo', 18.6, -3.2, -QUARTER], ['sandbags', 22.6, 3.9, -QUARTER], ['sandbags', 22.6, -3.2, -QUARTER]];
/** The crew's shelter: a wall of sandbags between it and the pad. */
const SHELTER = [18.4, 13.5, QUARTER];
export const CART = [14.4, 0, -QUARTER];

const BASES = {
  'farp-koblevo': { side: 1, rest: [
    ['bladder', -21.5, -5, QUARTER], ['sandbags', -27.6, -5, QUARTER], ['floodlight', -17.6, 12.5, 2.2], ['sock', -25, 24, 0],
    ['bigTent', -31, 9, 0], ['bigTent', -39.5, 8, 0.05], ['cabin', 31, 11, -QUARTER], ['dugout', 31, -16, -1.2], ['floodlight', 18.6, -12.5, -0.95]] },
  'farp-ochakiv': { side: -1, rest: [
    ['bladder', -22, 6, QUARTER], ['sandbags', -28.2, 6, QUARTER], ['floodlight', -18, -13, 0.9], ['sock', 27, 25, 0],
    ['bigTent', -33, -7, 0.35], ['bigTent', -30, -19, 0.35], ['cabin', -32, 17, 1.9], ['dugout', 32, 8, -QUARTER]] },
  'farp-stanislav': { side: 1, rest: [
    ['bladder', -20.8, 0, QUARTER], ['sandbags', -27, 0, QUARTER], ['floodlight', -17.5, 11.5, 2.2], ['sock', 27, 26, 0],
    ['bigTent', 32, 9, -QUARTER], ['bigTent', 32, 17.5, -QUARTER], ['cabin', -30, 15, 2], ['dugout', -31, -14, 1.2], ['floodlight', 18.6, -13.5, -0.95]] },
  'farp-snihurivka': { side: -1, rest: [
    ['bladder', -21.5, -8, QUARTER + 0.2], ['bladder', -21.5, 4, QUARTER - 0.2], ['sandbags', -28, -2, QUARTER], ['floodlight', 18.6, -14, -0.95], ['sock', -26, 26, 0],
    ['bigTent', 33, 6, 0.1], ['bigTent', -36, 9, 0], ['cabin', -30, 16, 2.2], ['dugout', 32, -9, -QUARTER]] },
  'farp-chornobaivka': { side: 1, rest: [
    ['bladder', -21.5, -6, QUARTER], ['sandbags', -27.6, -6, QUARTER], ['floodlight', -17.4, 11.5, 2.2], ['sock', -24.5, 23, 0],
    ['bigTent', -30.5, 6, QUARTER], ['bigTent', -30.5, 14, QUARTER], ['cabin', 30, 13, -1.9], ['dugout', 32, -5, -QUARTER], ['floodlight', 19, -19, -0.8]] },
  'farp-tiahynka': { side: -1, rest: [
    ['bladder', -22, -3, QUARTER], ['sandbags', -28.2, -3, QUARTER], ['floodlight', -17.8, 12, 2.2], ['sock', 26, 24.5, 0],
    ['bigTent', 32, -4, 0.2], ['cabin', -28.5, 15.5, 2.1], ['dugout', -31.5, -16, 1], ['dugout', 32, 10, -QUARTER]] },
  // the rearm points: the stores, a bladder, a lamp and a windsock, and nothing to live in
  'point-solonchaky': { side: 1, rest: [['bladder', -21.5, 2, QUARTER], ['sandbags', -27.6, 2, QUARTER], ['floodlight', -17.6, -12.5, 0.9], ['sock', -25, 24, 0]] },
  'point-kizomys': { side: -1, rest: [['bladder', -21.5, -5, QUARTER], ['sandbags', -27.6, -5, QUARTER], ['floodlight', -17.6, 12.5, 2.2], ['sock', 26, 25, 0]] },
  'point-sadove': { side: 1, rest: [['bladder', -22, 6, QUARTER], ['sandbags', -28.2, 6, QUARTER], ['floodlight', 18.6, -12.5, -0.95], ['sock', -26, -24, 0]] },
  'point-lvove': { side: -1, rest: [['bladder', -21.5, 0, QUARTER], ['sandbags', -27.7, 0, QUARTER], ['floodlight', 18.6, -13, -0.95], ['sock', -25, 25, 0]] },
  'point-zmiivka': { side: 1, rest: [['bladder', -21.5, -6, QUARTER], ['sandbags', -27.6, -6, QUARTER], ['floodlight', -17.8, 11.8, 2.2], ['sock', 26, 26, 0]] },
  'farp-beryslav': { side: 1, rest: [
    ['bladder', -21.5, 3, QUARTER], ['sandbags', -27.6, 3, QUARTER], ['floodlight', 18.8, -13, -0.95], ['sock', -26, -25, 0],
    ['bigTent', -32, -9, 0.6], ['bigTent', 33, 14, -0.4], ['cabin', -28, 16, 2.1], ['dugout', 32, -6, -QUARTER], ['dugout', 31, -17, -1.2]] },
};
// (the bases of another front are laid out as these are, each as another one)
const LIKE = {
  'farp-bohodukhiv': 'farp-koblevo', 'farp-zolochiv': 'farp-ochakiv', 'farp-tsyrkuny': 'farp-stanislav', 'farp-pechenihy': 'farp-snihurivka',
  'farp-burluk': 'farp-tiahynka', 'farp-shevchenkove': 'farp-beryslav',
  'farp-komyshuvakha': 'farp-koblevo', 'farp-novomykolaivka': 'farp-tiahynka', 'farp-pokrovske': 'farp-beryslav', 'farp-mezhova': 'farp-stanislav',
  'farp-novodonetske': 'farp-snihurivka', 'farp-cherkaske': 'farp-ochakiv',
  'point-orikhiv': 'point-solonchaky', 'point-haichul': 'point-kizomys', 'point-novopavlivka': 'point-sadove', 'point-druzhkivka': 'point-lvove', 'point-mykolaivka': 'point-zmiivka',
  'point-pysarivka': 'point-solonchaky', 'point-slatyne': 'point-kizomys', 'point-saltiv': 'point-sadove', 'point-kolodiaz': 'point-lvove', 'point-kindrashivka': 'point-zmiivka',
};
const planOf = id => BASES[id] || BASES[LIKE[id]] || BASES['farp-chornobaivka'];

/** The things of one base: [name, right, ahead, turn], the pad first. */
export function farpItems(id) {
  const { side, rest } = planOf(id);
  return [['pad', 0, 0, 0], ...STORES, ['sandbags', ...SHELTER], ...rest].map(([name, right, ahead, turn]) => [name, right * side, ahead, turn * side]);
}

/** Where the shells of a strike lie that has closed a base: [right, ahead, turned by, how big]. Two on the pad, and none on the crew's ways or under a tent. */
export const CRATERS = [[4.6, 5.2, 0.4, 1], [-6.8, -7.4, 2, 0.85], [-9.5, 21, 3.3, 1.1], [7, -25.5, 1.2, 1], [9.5, 30, 5, 0.75]];

// ---- the crew's places

/** How far behind the trolley's middle whoever pushes it stands (its handle, and the arms: crew-moves.js). */
export const PUSHER_M = 1.77;
/**
 * Where the crew of a base lives, in the world: { base (its id), side, cart: the trolley at home, home: a place behind the sandbags for each of three, lane: how each
 * comes to it behind the others' backs, exit and corner: the way round the end of that wall }. Each is { x, z, turn }, `turn` as the actors have it (they look along (sin turn, cos turn)).
 * site: { x, z, yaw }, the pad.
 */
export function crewPlaces(id, site) {
  const { side } = planOf(id), sin = Math.sin(site.yaw), cos = Math.cos(site.yaw);
  const at = (right, ahead, look) => ({ x: site.x + cos * right + sin * ahead, z: site.z + sin * right - cos * ahead, turn: Math.PI - (site.yaw + look) });
  // the shelter's own frame: `out` away from the pad, from the wall's middle; `along` toward its open end
  const [sr, sa] = SHELTER, open = side;
  const behind = (out, along, look) => at((sr + out) * side, sa + along * open, look);
  const toWall = -QUARTER * side;
  const lanes = [2.3, 0.75, -0.8];
  return {
    base: id, side, cart: at(CART[0] * side, CART[1], CART[2] * side),
    home: lanes.map(along => behind(0.95, along, toWall)), lane: lanes.map(along => behind(2.4, along, toWall)), exit: behind(1.6, 4.6, toWall), corner: behind(-2.6, 4.4, toWall),
  };
}
