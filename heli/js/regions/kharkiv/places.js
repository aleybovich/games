// The places of the Kharkiv region: towns, landmarks, what the drones come for, the bases, and the enemy's. Pure data.
// at: [latitude, longitude]. Towns, landmarks, power plants, rail yards, bridges and the three airfields are real, from
// OpenStreetMap, good to a kilometre or two. Who holds a town follows data/kharkiv/aux.png (DeepStateMap, 30 December 2026).
//
// THIS IS A GAME, NOT A MAP OF THE WAR. Every military place in this file is made up: the forward bases and rearm points on
// our side, and the launch sites, radars, dumps and howitzers on theirs. They were put where the game needs them
// (distances from the line, from each other and from what they are for) and where a program found level, dry, open ground clear of
// houses and roads. No report, map or list of real positions, of either side, was looked for or used. The airfields are the
// long published civil and military ones; nothing is said about their use today. The names only say where to look.
//
// tools/check-places-kharkiv.mjs checks all of it on the baked map: run it after moving anything.

/** Towns for the map's labels. size 3: city, 2: town, 1: village. held: 'ua' or 'ru'. */
export const TOWNS = [
  { name: 'Kharkiv', size: 3, held: 'ua', at: [49.9923, 36.2310] },
  { name: 'Chuhuiv', size: 2, held: 'ua', at: [49.8366, 36.6899] },
  { name: 'Kupiansk', size: 2, held: 'ua', at: [49.7133, 37.6142] },
  { name: 'Bohodukhiv', size: 2, held: 'ua', at: [50.1602, 35.5221] },
  { name: 'Merefa', size: 2, held: 'ua', at: [49.8183, 36.0629] },
  { name: 'Liubotyn', size: 2, held: 'ua', at: [49.9436, 35.9185] },
  { name: 'Derhachi', size: 2, held: 'ua', at: [50.1071, 36.1206] },
  { name: 'Zmiiv', size: 2, held: 'ua', at: [49.7019, 36.3633] },
  { name: 'Slobozhanske', size: 1, held: 'ua', at: [49.5990, 36.5242] },
  { name: 'Nova Vodolaha', size: 1, held: 'ua', at: [49.7181, 35.8602] },
  { name: 'Valky', size: 1, held: 'ua', at: [49.8306, 35.6088] },
  { name: 'Krasnokutsk', size: 1, held: 'ua', at: [50.0626, 35.1648] },
  { name: 'Zolochiv', size: 1, held: 'ua', at: [50.2791, 35.9824] },
  { name: 'Velyka Pysarivka', size: 1, held: 'ua', at: [50.4253, 35.4839] },
  { name: 'Rohan', size: 1, held: 'ua', at: [49.9035, 36.4791] },
  { name: 'Lyptsi', size: 1, held: 'ua', at: [50.2037, 36.4244] },
  { name: 'Staryi Saltiv', size: 1, held: 'ua', at: [50.0719, 36.7861] },
  { name: 'Pechenihy', size: 1, held: 'ua', at: [49.8655, 36.9398] },
  { name: 'Bilyi Kolodiaz', size: 1, held: 'ua', at: [50.2049, 37.1145] },
  { name: 'Velykyi Burluk', size: 1, held: 'ua', at: [50.0597, 37.3855] },
  { name: 'Shevchenkove', size: 1, held: 'ua', at: [49.6950, 37.1753] },
  { name: 'Belgorod', size: 3, held: 'ru', at: [50.5956, 36.5873] },
  { name: 'Shebekino', size: 2, held: 'ru', at: [50.4049, 36.8797] },
  { name: 'Valuyki', size: 2, held: 'ru', at: [50.2113, 38.1002] },
  { name: 'Stroitel', size: 2, held: 'ru', at: [50.7852, 36.4854] },
  { name: 'Novy Oskol', size: 2, held: 'ru', at: [50.7645, 37.8632] },
  { name: 'Vovchansk', size: 2, held: 'ru', at: [50.2929, 36.9370] },
  { name: 'Borisovka', size: 1, held: 'ru', at: [50.6089, 36.0125] },
  { name: 'Grayvoron', size: 1, held: 'ru', at: [50.4838, 35.6712] },
  { name: 'Tomarovka', size: 1, held: 'ru', at: [50.6830, 36.2322] },
  { name: 'Volokonovka', size: 1, held: 'ru', at: [50.4862, 37.8411] },
  { name: 'Urazovo', size: 1, held: 'ru', at: [50.0832, 38.0390] },
  { name: 'Troitske', size: 1, held: 'ru', at: [49.9074, 38.2868] },
  { name: 'Dvorichna', size: 1, held: 'ru', at: [49.8509, 37.6826] },
];

/**
 * What Kharkiv is known by from the air, on the buildings OpenStreetMap has. kind names a building of js/model/town.js, but for
 * 'derzhprom', which that has not yet: the great block of concrete towers round the square. The television tower lost its
 * upper part to a missile in April 2024 and is to be mended after the war; its spot is given all the same.
 */
export const LANDMARKS = [
  { name: 'Derzhprom', kind: 'derzhprom', at: [50.0065, 36.2271] },
  { name: 'Kharkiv station', kind: 'station', at: [49.9896, 36.2044] },
  { name: 'Annunciation cathedral', kind: 'cathedral', at: [49.9906, 36.2241] },
  { name: 'Kharkiv opera', kind: 'theatre', at: [49.99917, 36.23219] },
  { name: 'Kharkiv television tower', kind: 'mast', at: [50.04369, 36.23492] },
];

/** What the drones come for: well-known civilian places. hp is how many hits it stands. 'works' plays the part the ports play in the south. */
export const ASSETS = [
  { id: 'kharkiv-fifth-plant', name: 'Kharkiv plant No 5', kind: 'power', hp: 4, at: [49.9711, 36.1129] },
  { id: 'kharkiv-third-plant', name: 'Kharkiv plant No 3', kind: 'power', hp: 4, at: [49.9670, 36.2982] },
  { id: 'zmiiv-power', name: 'Zmiiv power plant', kind: 'power', hp: 5, at: [49.5854, 36.5274] },
  { id: 'eskhar-power', name: 'Eskhar power plant', kind: 'power', hp: 4, at: [49.8033, 36.5997] },
  { id: 'osnova-yard', name: 'Osnova rail yard', kind: 'works', hp: 6, at: [49.9305, 36.2480] },
  { id: 'tractor-works', name: 'Kharkiv tractor works', kind: 'works', hp: 5, at: [49.9568, 36.3795] },
  { id: 'liubotyn-yard', name: 'Liubotyn rail yard', kind: 'works', hp: 5, at: [49.94126, 35.92709] },
  { id: 'bohodukhiv-yard', name: 'Bohodukhiv station', kind: 'works', hp: 4, at: [50.15672, 35.48991] },
  { id: 'shevchenkove-yard', name: 'Shevchenkove station', kind: 'works', hp: 4, at: [49.69462, 37.17561] },
  // (where the main road of data/kharkiv/lines.json crosses the Siverskyi Donets: the bridge is built on that crossing)
  { id: 'chuhuiv-bridge', name: 'Chuhuiv bridge', kind: 'bridge', hp: 4, at: [49.8440, 36.7025] },
];

/**
 * Friendly bases. 'airbase' is a real airfield; 'farp' is a forward arming and refuelling point, made up; one whose id starts
 * with point- is a rearm point close behind the line: ammunition and fuel, no repairs. headingDeg is the way a parked helicopter faces.
 */
export const BASES = [
  { id: 'chuhuiv', name: 'Chuhuiv', kind: 'airbase', headingDeg: 353, at: [49.8376, 36.6417] },
  { id: 'kharkiv-airport', name: 'Kharkiv airport', kind: 'airbase', headingDeg: 82, at: [49.9264, 36.2917] },
  { id: 'sokilnyky', name: 'Kharkiv Sokilnyky', kind: 'airbase', headingDeg: 32, at: [50.0264, 36.2694] },
  { id: 'farp-bohodukhiv', name: 'FARP Bohodukhiv', kind: 'farp', headingDeg: 350, at: [50.1900, 35.4542] },
  { id: 'farp-zolochiv', name: 'FARP Zolochiv', kind: 'farp', headingDeg: 10, at: [50.2574, 36.0314] },
  { id: 'farp-tsyrkuny', name: 'FARP Tsyrkuny', kind: 'farp', headingDeg: 20, at: [50.1242, 36.4256] },
  { id: 'farp-pechenihy', name: 'FARP Pechenihy', kind: 'farp', headingDeg: 5, at: [49.9917, 36.9639] },
  { id: 'farp-burluk', name: 'FARP Velykyi Burluk', kind: 'farp', headingDeg: 70, at: [50.0832, 37.4667] },
  { id: 'farp-shevchenkove', name: 'FARP Shevchenkove', kind: 'farp', headingDeg: 80, at: [49.6800, 37.2500] },
  // the rearm points between them, six to nine kilometres behind the line
  { id: 'point-pysarivka', name: 'Rearm point Pysarivka', kind: 'farp', headingDeg: 30, at: [50.3890, 35.4628] },
  { id: 'point-slatyne', name: 'Rearm point Slatyne', kind: 'farp', headingDeg: 15, at: [50.2535, 36.1589] },
  { id: 'point-saltiv', name: 'Rearm point Saltiv', kind: 'farp', headingDeg: 10, at: [50.1621, 36.7148] },
  { id: 'point-kolodiaz', name: 'Rearm point Kolodiaz', kind: 'farp', headingDeg: 350, at: [50.2378, 37.0779] },
  { id: 'point-kindrashivka', name: 'Rearm point Kindrashivka', kind: 'farp', headingDeg: 70, at: [49.7919, 37.5000] },
];

const TWO = [['launcher', -150, 0], ['launcher', 150, 40]], THREE = [['launcher', -210, 20], ['launcher', 0, -40], ['launcher', 210, 30]];
const STORE = ['depot', 40, 430], IGLA = ['manpads', -560, -420], ZU = ['zu23', 320, -330];
/**
 * Where their drones take off, on open ground. km: how far behind the line. units: [kind, metres east, metres south] of the
 * middle; built: what stands there besides, [kind, metres east, metres south, the heading its front has]. The sets are the south's.
 */
export const LAUNCH_SITES = [
  { id: 'grayvoron', name: 'Grayvoron', km: 12, at: [50.5187, 35.7158], units: [...TWO, STORE, IGLA, ZU], built: [['shed', -90, 190, 20], ['command', 70, 150, 75]] },
  { id: 'borisovka', name: 'Borisovka', km: 26, at: [50.6883, 36.0837], units: [...THREE, STORE, IGLA, ZU, ['tor', -240, 300]], built: [['shed', -100, 210, 25], ['command', 110, 170, 80]] },
  { id: 'zhuravlyovka', name: 'Zhuravlyovka', km: 11, at: [50.4079, 36.3790], units: [...TWO, STORE, IGLA, ZU], built: [['shed', 70, 200, 340], ['command', -60, 150, 290]] },
  { id: 'shebekino', name: 'Shebekino', km: 14, at: [50.4754, 37.0516], units: [...THREE, STORE, IGLA, ZU, ['strela', -330, -560]], built: [['shed', 90, 220, 350], ['command', -80, 180, 265]] },
  { id: 'korocha', name: 'Korocha', km: 38, at: [50.7686, 37.1858], units: [...TWO, STORE, IGLA, ZU, ['tor', -240, 300]], built: [['shed', 60, 180, 10], ['command', 150, 210, 300]] },
  { id: 'volokonovka', name: 'Volokonovka', km: 21, at: [50.4888, 37.7339], units: [...TWO, STORE, IGLA, ['strela', -330, -560], ['pantsir', -240, 300]], built: [['shed', 80, 170, 330], ['command', 0, 250, 250]] },
  { id: 'valuyki', name: 'Valuyki', km: 20, at: [50.1700, 37.9937], units: [...THREE, STORE, IGLA, ZU, ['pantsir', -240, 300]], built: [['shed', -70, 240, 15], ['command', 100, 150, 110]] },
  { id: 'troitske', name: 'Troitske', km: 22, at: [49.8346, 38.0600], units: [...TWO, STORE, IGLA, ZU], built: [['shed', -120, 150, 35], ['command', 60, 210, 100]] },
];
/** A radar: every place in `covers` is its area. A dump: lorries take drones from it to the sites in `feeds`. */
export const RADARS = [
  { id: 'west-radar', name: 'West radar', km: 14, at: [50.5522, 36.2070], covers: ['west-dump', 'grayvoron', 'borisovka', 'zhuravlyovka'], units: [['radar', 0, 0], ['manpads', -480, -420], ['zu23', 300, 260]] },
  { id: 'north-radar', name: 'North radar', km: 18, at: [50.6008, 37.3549], covers: ['north-dump', 'shebekino', 'korocha', 'volokonovka'], units: [['radar', 0, 0], ['manpads', -480, -420], ['zu23', 300, 260]] },
  { id: 'east-radar', name: 'East radar', km: 20, at: [50.0296, 38.0507], covers: ['east-dump', 'valuyki', 'troitske'], units: [['radar', 0, 0], ['manpads', -480, -420], ['strela', 360, 300]] },
];
export const DUMPS = [
  { id: 'west-dump', name: 'West dump', km: 20, at: [50.6196, 35.8717], feeds: ['grayvoron', 'borisovka', 'zhuravlyovka'], units: [['depot', 0, 0], ['depot', 170, 90], ['manpads', -520, -430], ['zu23', 330, -300], ['tor', -900, -700]], built: [['bunker', 60, -60, 200], ['bunker', 110, 150, 340]] },
  { id: 'north-dump', name: 'North dump', km: 26, at: [50.6760, 37.4091], feeds: ['shebekino', 'korocha', 'volokonovka'], units: [['depot', 0, 0], ['depot', 170, 90], ['manpads', -520, -430], ['zu23', 330, -300], ['tor', -900, -700]], built: [['bunker', -90, 20, 95], ['bunker', 90, 150, 355]] },
  { id: 'east-dump', name: 'East dump', km: 35, at: [50.0347, 38.2744], feeds: ['valuyki', 'troitske'], units: [['depot', 0, 0], ['depot', 170, 90], ['manpads', -520, -430], ['strela', 330, -300], ['tor', 900, -700]], built: [['bunker', 80, -50, 190], ['bunker', 80, 160, 20]] },
];
/** Howitzers that shell one of our forward bases each: `shells` is its id. */
const HOWITZERS = [['artillery', -140, 0], ['artillery', 0, -30], ['artillery', 140, 10], ['manpads', -460, -330]];
export const BATTERIES = [
  { id: 'zolochiv-guns', name: 'Zolochiv battery', km: 3, at: [50.3453, 36.2561], shells: 'farp-zolochiv', units: HOWITZERS },
  { id: 'tsyrkuny-guns', name: 'Tsyrkuny battery', km: 3, at: [50.2791, 36.4458], shells: 'farp-tsyrkuny', units: HOWITZERS },
  { id: 'burluk-guns', name: 'Burluk battery', km: 3, at: [50.1919, 37.6838], shells: 'farp-burluk', units: HOWITZERS },
];

/** Where waves from outside the box come in: over the north edge and over the east one. */
export const ENTRIES = {
  northWest: { at: [50.77, 35.80] },
  north: { at: [50.77, 36.65] },
  northEast: { at: [50.77, 37.60] },
  east: { at: [50.40, 38.36] },
  southEast: { at: [49.75, 38.36] },
};
