// What the data of a region must have for the game to run on it. checkRegion(region) throws an error that names the
// region, the place and the fault. For the tests alone: the game trusts its regions.
// (config.js, which knows the kinds of units, chooses the process's region: call chooseOnce before importing this.)
import { existsSync } from 'node:fs';
import { GROUND, GUARD } from '../../js/model/config.js';

const GAME = new URL('../../', import.meta.url);
const FIELDS = ['id', 'label', 'firstBase', 'places', 'guards', 'supplyRoads', 'box', 'gridW', 'gridH', 'worldWM', 'worldHM', 'pictures', 'lines', 'towns'];
const LISTS = ['TOWNS', 'LANDMARKS', 'ASSETS', 'BASES', 'ENEMY_SITES', 'LAUNCH_SITES', 'RADARS', 'DUMPS', 'BATTERIES'];
const PICTURES = ['height', 'cover1', 'cover2', 'aux'];
const BASE_KINDS = ['airbase', 'farp'];
const ASSET_KINDS = ['port', 'power', 'bridge', 'works'];              // what model/sites.js: layoutAsset can build
const GUARD_KINDS = ['truck', 'gepard', 'battery', 'team', 'jammer'];
const BUILT_KINDS = ['shed', 'command', 'bunker'];            // model/field.js
const SIDES = ['north', 'south', 'east', 'west'];

export function checkRegion(region) {
  const need = (fine, place, fault) => { if (!fine) throw new Error(`region ${region.id || '?'}, ${place}: ${fault}`); };
  const known = (kind, kinds, place, what) => need(kinds.includes(kind), place, `the game has no ${what} of the kind '${kind}' (it has ${kinds.join(', ')})`);

  // ---- all there
  for (const field of FIELDS) need(region[field] !== undefined, 'index.js', `'${field}' is missing`);
  const { places, guards, supplyRoads, box, pictures } = region;
  for (const list of LISTS) need(Array.isArray(places[list]), 'places.js', `the list ${list} is missing`);
  need(places.ENTRIES && Object.keys(places.ENTRIES).length > 0, 'places.js', 'ENTRIES has no way in for the drones');
  for (const field of ['gridW', 'gridH', 'worldWM', 'worldHM']) need(region[field] > 0, 'index.js', `'${field}' is not a size`);
  need(box.lon0 < box.lon1 && box.lat0 < box.lat1, 'index.js', "'box' has its corners the wrong way round");
  need(region.heightStepsPerM === undefined || region.heightStepsPerM > 0, 'index.js', "'heightStepsPerM' is not a number of steps");
  need(region.heightBaseM === undefined || Number.isFinite(region.heightBaseM), 'index.js', "'heightBaseM' is not a height");
  need(region.homeSide === undefined || SIDES.includes(region.homeSide), 'index.js', `'homeSide' is '${region.homeSide}', not one of ${SIDES.join(', ')}`);

  // ---- files, from the game's folder
  for (const name of PICTURES) need(pictures[name], 'pictures', `'${name}' is missing`);
  for (const file of [...PICTURES.map(name => pictures[name]), region.lines, region.towns]) {
    need(!file || existsSync(new URL(file, GAME)), 'index.js', `there is no file ${file}`);
  }

  // ---- where things are
  const inBox = (at, place) => need(Array.isArray(at) && at[0] >= box.lat0 && at[0] <= box.lat1 && at[1] >= box.lon0 && at[1] <= box.lon1,
    place, `[${at}] (latitude, longitude) is not inside the box`);
  const onMap = (x, z, place) => need(Math.abs(x) <= region.worldWM / 2 && Math.abs(z) <= region.worldHM / 2, place, `${x}, ${z} (metres) is not inside the box`);
  for (const list of LISTS) for (const place of places[list]) {
    need(place.name, `${list} ${place.id || '?'}`, 'it has no name');
    inBox(place.at, place.name);
  }
  for (const [name, at] of Object.entries(places.ENTRIES)) inBox(at, `the entry ${name}`);
  for (const post of guards) onMap(post.x, post.z, post.name);

  // ---- ids: one name for one thing (the missions' ENEMY_SITES have a list to themselves)
  const { ASSETS, BASES, ENEMY_SITES, LAUNCH_SITES, RADARS, DUMPS, BATTERIES } = places;
  for (const list of [[...ASSETS, ...BASES, ...LAUNCH_SITES, ...RADARS, ...DUMPS, ...BATTERIES, ...guards], ENEMY_SITES]) {
    const seen = new Set();
    for (const { id, name } of list) {
      need(id, name, 'it has no id');
      need(!seen.has(id), name, `another place has the id '${id}' too`);
      seen.add(id);
    }
  }

  // ---- kinds
  for (const { kind, name } of ASSETS) known(kind, ASSET_KINDS, name, 'asset');
  for (const { kind, name } of BASES) known(kind, BASE_KINDS, name, 'base');
  for (const { kind, name } of guards) known(kind, GUARD_KINDS.filter(one => GUARD[one]), name, 'guard');
  for (const place of [...LAUNCH_SITES, ...RADARS, ...DUMPS, ...BATTERIES]) {
    need(Array.isArray(place.units), place.name, "'units' is missing");
    for (const [kind] of place.units) known(kind, Object.keys(GROUND), place.name, 'unit');
  }
  for (const place of [...LAUNCH_SITES, ...DUMPS]) {
    need(Array.isArray(place.built), place.name, "'built' is missing (it may be empty)");
    for (const [kind] of place.built) known(kind, BUILT_KINDS, place.name, 'building');
  }

  // ---- what hangs on what
  need(LAUNCH_SITES.length > 0, 'LAUNCH_SITES', 'no drones take off anywhere');
  need(BASES.length > 0, 'BASES', 'there is no airbase and no farp');
  need(BASES.some(base => base.id === region.firstBase), 'index.js', `firstBase '${region.firstBase}' is no base`);
  const isSite = id => LAUNCH_SITES.some(site => site.id === id);
  for (const { name, feeds } of DUMPS) {
    need(feeds && feeds.length, name, 'it feeds no launch site');
    for (const id of feeds) need(isSite(id), name, `it feeds '${id}', which is no launch site`);
  }
  for (const { name, covers } of RADARS) {
    need(Array.isArray(covers), name, "'covers' is missing");
    for (const id of covers) need(isSite(id) || DUMPS.some(dump => dump.id === id), name, `it covers '${id}', which is no launch site and no dump`);
  }
  for (const { name, shells } of BATTERIES) need(BASES.some(base => base.id === shells), name, `it shells '${shells}', which is no base`);
  for (const { id, name } of LAUNCH_SITES) {
    const feeding = DUMPS.filter(dump => dump.feeds.includes(id)).length, road = supplyRoads[id];
    need(feeding === 1, name, `${feeding} dumps feed it, not one`);
    need(road && road.length >= 2, name, 'it has no supply road of at least two points');
    for (const [x, z] of road) onMap(x, z, `${name}, its supply road`);
  }
}
