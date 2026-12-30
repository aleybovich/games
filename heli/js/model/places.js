// The real places on the map: towns, their landmarks, the things worth defending, the airfields. Pure data.
// Coordinates are [latitude, longitude] from public maps, good to a kilometre or two. Who holds a place follows the
// front of 24 December 2026 (DeepStateMap); the occupied-ground picture in data/aux.png is the authority in play.
import { place } from './geo.js';

const at = (lat, lon) => place(lat, lon);

/** Towns for the map's labels. size 3: city, 2: town, 1: village. held: 'ua' or 'ru'. */
export const TOWNS = [
  { name: 'Odesa', size: 3, held: 'ua', ...at(46.4825, 30.7233) },
  { name: 'Mykolaiv', size: 3, held: 'ua', ...at(46.9750, 31.9946) },
  { name: 'Kherson', size: 3, held: 'ua', ...at(46.6354, 32.6169) },
  { name: 'Chornomorsk', size: 2, held: 'ua', ...at(46.3017, 30.6569) },
  { name: 'Pivdenne', size: 2, held: 'ua', ...at(46.6222, 31.1011) },
  { name: 'Ochakiv', size: 2, held: 'ua', ...at(46.6128, 31.5494) },
  { name: 'Bilhorod-Dnistrovskyi', size: 2, held: 'ua', ...at(46.1900, 30.3450) },
  { name: 'Snihurivka', size: 1, held: 'ua', ...at(47.0756, 32.8053) },
  { name: 'Beryslav', size: 1, held: 'ua', ...at(46.8414, 33.4283) },
  { name: 'Stanislav', size: 1, held: 'ua', ...at(46.5708, 32.1464) },
  { name: 'Koblevo', size: 1, held: 'ua', ...at(46.6686, 31.2169) },
  { name: 'Dobroslav', size: 1, held: 'ua', ...at(46.8236, 30.9408) },
  { name: 'Berezanka', size: 1, held: 'ua', ...at(46.8536, 31.3917) },
  { name: 'Posad-Pokrovske', size: 1, held: 'ua', ...at(46.8000, 32.3300) },
  { name: 'Nova Kakhovka', size: 2, held: 'ru', ...at(46.7547, 33.3486) },
  { name: 'Kakhovka', size: 2, held: 'ru', ...at(46.8136, 33.4869) },
  { name: 'Oleshky', size: 2, held: 'ru', ...at(46.6228, 32.7164) },
  { name: 'Hola Prystan', size: 2, held: 'ru', ...at(46.5208, 32.5236) },
  { name: 'Skadovsk', size: 2, held: 'ru', ...at(46.1161, 32.9122) },
  { name: 'Kalanchak', size: 1, held: 'ru', ...at(46.2556, 33.2906) },
  { name: 'Chaplynka', size: 1, held: 'ru', ...at(46.3650, 33.5400) },
  { name: 'Lazurne', size: 1, held: 'ru', ...at(46.0833, 32.5167) },
  { name: 'Zaliznyi Port', size: 1, held: 'ru', ...at(46.1200, 32.2900) },
  { name: 'Krynky', size: 1, held: 'ru', ...at(46.7300, 33.0900) },
  { name: 'Kinburn Spit', size: 1, held: 'ru', ...at(46.5500, 31.5900) },
];

/** What the drones come for. hp is how many hits it stands before the mission is lost over it. */
/**
 * What each city is known by from the air, where the map (OpenStreetMap) has it. kind names a building of
 * model/town.js; model/osm-town.js stands it on the building that is drawn there. Kherson has no television tower
 * any more.
 */
export const LANDMARKS = [
  { name: 'Odesa opera', kind: 'theatre', ...at(46.48544, 30.74125) },
  { name: 'Odesa cathedral', kind: 'cathedral', ...at(46.4831, 30.7308) },
  { name: 'Odesa station', kind: 'station', ...at(46.46733, 30.74054) },
  { name: 'Odesa television tower', kind: 'mast', ...at(46.45003, 30.74126) },
  { name: 'Mykolaiv cathedral', kind: 'cathedral', ...at(46.97122, 31.99035) },
  { name: 'Mykolaiv theatre', kind: 'theatre', ...at(46.97529, 31.99208) },
  { name: 'Mykolaiv station', kind: 'station', ...at(46.93844, 32.06193) },
  { name: 'Mykolaiv television tower', kind: 'mast', ...at(46.97032, 31.97224) },
  { name: 'Kherson cathedral', kind: 'cathedral', ...at(46.6381, 32.6205) },
  { name: 'Kherson theatre', kind: 'theatre', ...at(46.63356, 32.61262) },
  { name: 'Kherson station', kind: 'station', ...at(46.65618, 32.60488) },
];

export const ASSETS = [
  { id: 'odesa-port', name: 'Odesa port', kind: 'port', hp: 6, ...at(46.4950, 30.7450) },
  { id: 'chornomorsk-port', name: 'Chornomorsk port', kind: 'port', hp: 5, ...at(46.3300, 30.6600) },
  { id: 'pivdennyi-port', name: 'Pivdennyi port', kind: 'port', hp: 5, ...at(46.6100, 31.0100) },
  { id: 'mykolaiv-port', name: 'Mykolaiv port', kind: 'port', hp: 5, ...at(46.9500, 31.9700) },
  // (where the road of data/lines.json crosses the Southern Buh: the bridge is built on that crossing)
  { id: 'varvarivskyi-bridge', name: 'Varvarivskyi bridge', kind: 'bridge', hp: 4, ...at(46.9769, 31.9478) },
  { id: 'mykolaiv-power', name: 'Mykolaiv heat and power plant', kind: 'power', hp: 4, ...at(46.9400, 32.0400) },
  { id: 'kherson-power', name: 'Kherson heat and power plant', kind: 'power', hp: 4, ...at(46.6500, 32.5800) },
  { id: 'odesa-power', name: 'Odesa substation', kind: 'power', hp: 4, ...at(46.5300, 30.6900) },
  { id: 'ochakiv-harbour', name: 'Ochakiv harbour', kind: 'port', hp: 4, ...at(46.6050, 31.5450) },
];

/**
 * Friendly bases. 'airbase' is a real airfield; 'farp' is a forward arming and refuelling point (ours are made up:
 * real ones are not published). headingDeg is the way a parked helicopter faces.
 */
export const BASES = [
  { id: 'kulbakino', name: 'Kulbakino', kind: 'airbase', headingDeg: 60, ...at(46.9380, 32.1000) },
  { id: 'shkilnyi', name: 'Odesa Shkilnyi', kind: 'airbase', headingDeg: 340, ...at(46.4268, 30.6765) },
  { id: 'mykolaiv-airport', name: 'Mykolaiv airport', kind: 'airbase', headingDeg: 50, ...at(47.0580, 31.9200) },
  { id: 'farp-koblevo', name: 'FARP Koblevo', kind: 'farp', headingDeg: 120, ...at(46.7050, 31.2300) },
  { id: 'farp-ochakiv', name: 'FARP Ochakiv', kind: 'farp', headingDeg: 150, ...at(46.6600, 31.5700) },
  { id: 'farp-stanislav', name: 'FARP Stanislav', kind: 'farp', headingDeg: 100, ...at(46.6300, 32.1300) },
  { id: 'farp-snihurivka', name: 'FARP Snihurivka', kind: 'farp', headingDeg: 140, ...at(47.0300, 32.7600) },
  // the three nearest the front, on open fields over the Dnipro
  { id: 'farp-chornobaivka', name: 'FARP Chornobaivka', kind: 'farp', headingDeg: 130, ...at(46.7164, 32.5248) },
  { id: 'farp-tiahynka', name: 'FARP Tiahynka', kind: 'farp', headingDeg: 160, ...at(46.8072, 33.0138) },
  { id: 'farp-beryslav', name: 'FARP Beryslav', kind: 'farp', headingDeg: 190, ...at(46.8700, 33.4000) },
  // the rearm points between them, five to eight kilometres behind the front: a pad, ammunition and fuel, no repairs
  { id: 'point-solonchaky', name: 'Rearm point Solonchaky', kind: 'farp', headingDeg: 150, ...at(46.6141, 31.7930) },
  { id: 'point-kizomys', name: 'Rearm point Kizomys', kind: 'farp', headingDeg: 160, ...at(46.5350, 32.3843) },
  { id: 'point-sadove', name: 'Rearm point Sadove', kind: 'farp', headingDeg: 140, ...at(46.6862, 32.7714) },
  { id: 'point-lvove', name: 'Rearm point Lvove', kind: 'farp', headingDeg: 170, ...at(46.8157, 33.2319) },
  { id: 'point-zmiivka', name: 'Rearm point Zmiivka', kind: 'farp', headingDeg: 180, ...at(46.8733, 33.5458) },
];
/** A small base near the front: it rearms and refuels, and mends nothing. The enemy does not go for it, and Two leaves it to the player. */
export const isPoint = base => base.id.startsWith('point-');

/** Russian-held places that missions build on. Positions of air defence are game design, not published fact. */
export const ENEMY_SITES = [
  { id: 'kinburn', name: 'Kinburn Spit', ...at(46.5450, 31.6200) },
  { id: 'hola-prystan', name: 'Hola Prystan', ...at(46.5208, 32.5236) },
  { id: 'oleshky', name: 'Oleshky', ...at(46.6000, 32.7400) },
  { id: 'skadovsk-airfield', name: 'Skadovsk airfield', ...at(46.1300, 32.9100) },
  { id: 'lazurne', name: 'Lazurne', ...at(46.0900, 32.5300) },
  { id: 'nova-kakhovka', name: 'Nova Kakhovka', ...at(46.7450, 33.3400) },
  { id: 'chaplynka', name: 'Chaplynka airfield', ...at(46.3700, 33.5000) },
];

/**
 * Where the drones of the endless world take off (model/front.js), on open ground beside those places. km: how far
 * behind the front. units: [kind, metres east, metres south] of the middle; `store` is where the drones wait. Two or
 * three launchers each; a radar-guided guard only far behind the front. built: what stands there besides (model/field.js), [kind,
 * metres east, metres south, the heading its front has]: on level open ground, clear of the units, of the way the drones take off
 * and of the lorries' road (tests/unit/units.test.js looks).
 */
const TWO = [['launcher', -150, 0], ['launcher', 150, 40]], THREE = [['launcher', -210, 20], ['launcher', 0, -40], ['launcher', 210, 30]];
const STORE = ['depot', 40, 430], IGLA = ['manpads', -560, -420], ZU = ['zu23', 320, -330];
export const LAUNCH_SITES = [
  { id: 'oleshky', name: 'Oleshky', km: 9, ...at(46.5583, 32.7933), units: [...TWO, STORE, IGLA, ZU], built: [['shed', -90, 190, 20], ['command', 70, 150, 75]] },
  { id: 'hola-prystan', name: 'Hola Prystan', km: 9, ...at(46.4750, 32.5600), units: [...TWO, STORE, IGLA, ZU], built: [['shed', 70, 200, 340], ['command', -60, 150, 290]] },
  { id: 'kinburn', name: 'Kinburn Spit', km: 13, ...at(46.5215, 31.6953), units: [...TWO, STORE, IGLA, ZU], built: [['shed', -120, 150, 35], ['command', 60, 210, 100]] },
  { id: 'nova-kakhovka', name: 'Nova Kakhovka', km: 10, ...at(46.7000, 33.3900), units: [...THREE, STORE, IGLA, ZU, ['strela', -330, -560]], built: [['shed', 90, 220, 350], ['command', -80, 180, 265]] },
  { id: 'lazurne', name: 'Lazurne', km: 47, ...at(46.1000, 32.5600), units: [...TWO, STORE, IGLA, ZU, ['tor', -240, 300]], built: [['shed', 60, 180, 10], ['command', 150, 210, 300]] },
  { id: 'skadovsk', name: 'Skadovsk', km: 53, ...at(46.1522, 32.9267), units: [...THREE, STORE, IGLA, ZU, ['tor', -240, 300]], built: [['shed', -100, 210, 25], ['command', 110, 170, 80]] },
  { id: 'kalanchak', name: 'Kalanchak', km: 54, ...at(46.2778, 33.2700), units: [...TWO, STORE, IGLA, ['strela', -330, -560], ['pantsir', -240, 300]], built: [['shed', 80, 170, 330], ['command', 0, 250, 250]] },
  { id: 'chaplynka', name: 'Chaplynka', km: 46, ...at(46.3700, 33.4967), units: [...THREE, STORE, IGLA, ZU, ['pantsir', -240, 300]], built: [['shed', -70, 240, 15], ['command', 100, 150, 110]] },
];
/**
 * What those sites hang on (model/front-supply.js), standing the same way. A radar: every place in `covers` is its area,
 * and its Tor and Pantsir are ready for a helicopter only while it stands. An ammunition dump: lorries take drones, and
 * whatever has to be replaced, from it to the sites in `feeds`, along the ways of supply-roads.js. A dump's Tor stands
 * some kilometres behind it, so that what lies nearer to the front is out of its reach. The names say where to look.
 */
export const RADARS = [
  { id: 'west-radar', name: 'West radar', km: 9, ...at(46.4200, 32.2000), covers: ['west-dump', 'kinburn', 'hola-prystan', 'oleshky'], units: [['radar', 0, 0], ['manpads', -480, -420], ['zu23', 300, 260]] },
  { id: 'south-radar', name: 'South radar', km: 30, ...at(46.2182, 32.4448), covers: ['south-dump', 'lazurne', 'skadovsk'], units: [['radar', 0, 0], ['manpads', -480, -420], ['zu23', 300, 260]] },
  { id: 'east-radar', name: 'East radar', km: 22, ...at(46.5392, 33.1709), covers: ['east-dump', 'nova-kakhovka', 'kalanchak', 'chaplynka'], units: [['radar', 0, 0], ['manpads', -480, -420], ['strela', 360, 300]] },
];
export const DUMPS = [
  { id: 'west-dump', name: 'West dump', km: 18, ...at(46.3786, 32.5974), feeds: ['oleshky', 'hola-prystan', 'kinburn'], units: [['depot', 0, 0], ['depot', 170, 90], ['manpads', -520, -430], ['zu23', 330, -300], ['tor', 1700, 4800]], built: [['bunker', 60, -60, 200], ['bunker', 110, 150, 340]] },
  { id: 'south-dump', name: 'South dump', km: 38, ...at(46.1838, 32.7957), feeds: ['lazurne', 'skadovsk'], units: [['depot', 0, 0], ['depot', 170, 90], ['manpads', -520, -430], ['zu23', 330, -300], ['tor', -900, 700]], built: [['bunker', -90, 20, 95], ['bunker', 90, 150, 355]] },
  { id: 'east-dump', name: 'East dump', km: 24, ...at(46.4610, 33.0126), feeds: ['nova-kakhovka', 'kalanchak', 'chaplynka'], units: [['depot', 0, 0], ['depot', 170, 90], ['manpads', -520, -430], ['strela', 330, -300], ['tor', -900, 700]], built: [['bunker', 80, -50, 190], ['bunker', 80, 160, 20]] },
];
/**
 * Howitzers that shell one of our forward bases each (model/front-strikes.js): `shells` is its id. A few kilometres
 * behind the front, lightly guarded; nobody knows where they stand until they have fired or been seen.
 */
const HOWITZERS = [['artillery', -140, 0], ['artillery', 0, -30], ['artillery', 140, 10], ['manpads', -460, -330]];
export const BATTERIES = [
  { id: 'oleshky-guns', name: 'Oleshky battery', km: 4, ...at(46.5540, 32.6760), shells: 'farp-chornobaivka', units: HOWITZERS },
  { id: 'krynky-guns', name: 'Krynky battery', km: 7, ...at(46.6620, 33.0440), shells: 'farp-tiahynka', units: HOWITZERS },
  { id: 'kakhovka-guns', name: 'Kakhovka battery', km: 5, ...at(46.7680, 33.4680), shells: 'farp-beryslav', units: HOWITZERS },
];

/** Where waves enter the box: out at sea to the south-east (from Crimea) and from the east (from the Azov coast). */
export const ENTRIES = {
  seaSouth: at(46.03, 31.90),
  seaSouthEast: at(46.04, 32.35),
  crimea: at(46.02, 33.30),
  east: at(46.55, 33.58),
  northEast: at(46.95, 33.58),
};
