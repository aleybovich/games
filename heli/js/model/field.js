// The buildings the enemy has put up in the field: a drone shed and a command post at every launch site, bunkers at the
// ammunition dumps (places.js: `built`). They stand in the world as houses do: solid, and a shed or a command post that
// is hit burns out like a house (state.ruins, by its lot) and is put up again when houses are; earth over a bunker
// takes what comes. The picture is game/views.js's, with the models of engine/models-units.js. Pure.
import { DUMPS, LAUNCH_SITES } from './places.js';
import { boxSolid, roundSolid } from './solids.js';
import { turnOf } from './unit-rig.js';

/**
 * Each kind in the frame of its model (model/actors: +z its front, +x its left): r: the ground it keeps clear; solid, burnt:
 * its walls whole and burnt out, ['box', x0, y0, z0, x1, y1, z1] or ['round', x, z, r, y0, y1]. burnt null: it does not burn.
 */
const KINDS = {
  shed: {
    what: 'a drone shed', r: 14,
    solid: [['box', -6.2, 0, -10.2, 6.2, 3.7, 10.2], ['box', -4.2, 3.7, -10.2, 4.2, 4.3, 10.2], ['box', -1.7, 4.3, -10.2, 1.7, 4.85, 10.2]],
    burnt: [['box', -6, 0, -10, 6, 1.15, 10]],
  },
  command: {
    what: 'a command post', r: 9,
    solid: [['box', -1.3, 0, -4, 1.3, 3.55, 4], ['box', 2.04, 0, -3.05, 3.24, 1.02, -1.2], ['round', 0, 0.45, 0.9, 3.5, 4.9], ['round', 1.06, -3.4, 0.12, 3.5, 7.8], ['round', -1.06, -3.4, 0.12, 3.5, 5.8]],
    burnt: [['box', -1.3, 0, -4, 1.3, 3.55, 4], ['box', 2.04, 0, -3.05, 3.24, 1.02, -1.2]],
  },
  bunker: {
    what: 'a bunker', r: 11,
    solid: [['box', -4.5, 0, -5.4, 4.5, 1.2, 5.4], ['box', -3.7, 1.2, -4.4, 3.7, 2.4, 4.8], ['box', -2.9, 2.4, -3.4, 2.9, 3.6, 4.4], ['box', -2.5, 0, 3.6, 2.5, 3.05, 6.3], ['round', -1.3, -1, 0.3, 3, 4.1]],
    burnt: null,
  },
};
const DUG_IN_M = 1;                    // a wall goes on this far under the ground, for a slope

function shapesOf(at, parts) {
  const cos = Math.cos(at.turn), sin = Math.sin(at.turn), own = KINDS[at.kind].burnt ? { lot: at.lot, x: at.x, y: at.y, z: at.z } : null;
  return parts.map(part => {
    const round = part[0] === 'round', lx = round ? part[1] : (part[1] + part[4]) / 2, lz = round ? part[2] : (part[3] + part[6]) / 2;
    const x = at.x + lx * cos + lz * sin, z = at.z - lx * sin + lz * cos, y0 = round ? part[4] : part[2], y1 = part[5];
    const foot = at.y + (y0 === 0 ? -DUG_IN_M : y0), { what } = KINDS[at.kind];
    const solid = round ? roundSolid(x, z, part[3], foot, at.y + y1, what) : boxSolid(x, z, at.turn, (part[4] - part[1]) / 2, (part[6] - part[3]) / 2, foot, at.y + y1, what);
    solid.own = own;
    return solid;
  });
}

const laidOut = new WeakMap();
/**
 * Every one of them on a map: { id, kind, place (its site or dump), x, y, z, yaw (the heading of its front), turn, lot (its name among
 * state.ruins), burns, keepOut: [the circle nothing grows or is built in], solids, burnt (its solids once it has burnt out) }.
 */
export function fieldOf(map) {
  if (laidOut.has(map)) return laidOut.get(map);
  const list = [];
  for (const place of [...LAUNCH_SITES, ...DUMPS]) place.built.forEach(([kind, dx, dz, headingDeg], k) => {
    const x = place.x + dx, z = place.z + dz, yaw = headingDeg * Math.PI / 180;
    const at = { id: 'field:' + place.id + ':' + k, kind, place: place.id, x, y: map.heightAt(x, z), z, yaw, turn: turnOf(yaw), lot: Math.round(x) + ':' + Math.round(z), burns: Boolean(KINDS[kind].burnt), keepOut: [{ x, z, r: KINDS[kind].r }] };
    at.solids = shapesOf(at, KINDS[kind].solid);
    at.burnt = at.burns ? shapesOf(at, KINDS[kind].burnt) : at.solids;
    list.push(at);
  });
  laidOut.set(map, list);
  return list;
}
