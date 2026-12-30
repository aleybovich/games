// The places of the Donbas region: towns, landmarks, what the drones come for, the bases, and the enemy's. Pure data.
// at: [latitude, longitude]. Towns, landmarks, power stations, works, rail yards, bridges and the three airfields are real, from
// OpenStreetMap, good to a kilometre or two. Who holds a town follows data/donbas/aux.png (DeepStateMap, 30 December 2026).
//
// THIS IS A GAME, NOT A MAP OF THE WAR. Every military place in this file is made up: the forward bases and rearm points on
// our side, and the launch sites, radars, dumps and howitzers on theirs. They were put where the game needs them
// (distances from the line, from each other and from what they are for) and where a program found level, dry, open ground clear of
// houses and roads. No report, map or list of real positions, of either side, was looked for or used. The airfields are the
// long published civil ones; nothing is said about their use today. The names only say where to look.
//
// tools/check-places-donbas.mjs checks all of it on the baked map: run it after moving anything.

/** Towns for the map's labels. size 3: city, 2: town, 1: village. held: 'ua' or 'ru'. */
export const TOWNS = [
  { name: 'Dnipro', size: 3, held: 'ua', at: [48.4680, 35.0418] },
  { name: 'Zaporizhzhia', size: 3, held: 'ua', at: [47.8508, 35.1183] },
  { name: 'Kramatorsk', size: 2, held: 'ua', at: [48.7389, 37.5844] },
  { name: 'Sloviansk', size: 2, held: 'ua', at: [48.8523, 37.6058] },
  { name: 'Pavlohrad', size: 2, held: 'ua', at: [48.5317, 35.8704] },
  { name: 'Samar', size: 2, held: 'ua', at: [48.6317, 35.2245] },
  { name: 'Synelnykove', size: 2, held: 'ua', at: [48.3269, 35.5247] },
  { name: 'Lozova', size: 2, held: 'ua', at: [48.8842, 36.3160] },
  { name: 'Druzhkivka', size: 2, held: 'ua', at: [48.6199, 37.5250] },
  { name: 'Kostiantynivka', size: 2, held: 'ua', at: [48.5349, 37.6924] },
  { name: 'Dobropillia', size: 2, held: 'ua', at: [48.4683, 37.0903] },
  { name: 'Lyman', size: 2, held: 'ua', at: [48.9801, 37.8168] },
  { name: 'Vilniansk', size: 1, held: 'ua', at: [47.9433, 35.4316] },
  { name: 'Orikhiv', size: 1, held: 'ua', at: [47.5754, 35.7856] },
  { name: 'Novomykolaivka', size: 1, held: 'ua', at: [47.9759, 35.9060] },
  { name: 'Pokrovske', size: 1, held: 'ua', at: [47.9809, 36.2334] },
  { name: 'Chaplyne', size: 1, held: 'ua', at: [48.1284, 36.2267] },
  { name: 'Shakhtarske', size: 1, held: 'ua', at: [48.3506, 36.4023] },
  { name: 'Petropavlivka', size: 1, held: 'ua', at: [48.4586, 36.4248] },
  { name: 'Mezhova', size: 1, held: 'ua', at: [48.2554, 36.7323] },
  { name: 'Barvinkove', size: 1, held: 'ua', at: [48.9030, 37.0246] },
  { name: 'Sviatohirsk', size: 1, held: 'ua', at: [49.0356, 37.5654] },
  { name: 'Donetsk', size: 3, held: 'ru', at: [48.0158, 37.8023] },
  { name: 'Makiivka', size: 2, held: 'ru', at: [48.0448, 37.9635] },
  { name: 'Horlivka', size: 2, held: 'ru', at: [48.3059, 38.0028] },
  { name: 'Pokrovsk', size: 2, held: 'ru', at: [48.2771, 37.1773] },
  { name: 'Bakhmut', size: 2, held: 'ru', at: [48.5894, 38.0021] },
  { name: 'Toretsk', size: 2, held: 'ru', at: [48.3971, 37.8501] },
  { name: 'Huliaipole', size: 1, held: 'ru', at: [47.6655, 36.2657] },
  { name: 'Velyka Novosilka', size: 1, held: 'ru', at: [47.8437, 36.8397] },
  { name: 'Kurakhove', size: 1, held: 'ru', at: [47.9835, 37.2826] },
  { name: 'Vuhledar', size: 1, held: 'ru', at: [47.7810, 37.2461] },
  { name: 'Volnovakha', size: 1, held: 'ru', at: [47.6015, 37.4934] },
  { name: 'Avdiivka', size: 1, held: 'ru', at: [48.1339, 37.7467] },
  { name: 'Siversk', size: 1, held: 'ru', at: [48.8676, 38.0902] },
];

/**
 * What the land is known by from the air. kind names a building of js/model/town.js where that has one ('cathedral' for the
 * monastery on its chalk cliff). 'dam', 'menorah', 'towers' and 'square' it has not: index.js keeps those from the game until it does.
 */
export const LANDMARKS = [
  { name: 'Zaporizhzhia dam', kind: 'dam', at: [47.8690, 35.0868] },
  { name: 'Menorah Center', kind: 'menorah', at: [48.46396, 35.05356] },
  { name: 'Dnipro embankment towers', kind: 'towers', at: [48.46284, 35.06465] },
  { name: 'Kramatorsk main square', kind: 'square', at: [48.73876, 37.58492] },
  { name: 'Sviatohirsk monastery', kind: 'cathedral', at: [49.02801, 37.56781] },
];

/** What the drones come for: well-known civilian places. hp is how many hits it stands. 'works' plays the part the ports play in the south. */
export const ASSETS = [
  { id: 'zaporizhzhia-dam', name: 'Zaporizhzhia dam', kind: 'power', hp: 6, at: [47.8690, 35.0868], dam: { eastM: 72, southM: 63, headingDeg: 213, lowM: 2.4 } },
  { id: 'prydniprovska-power', model: 'power-cooling', headingDeg: 45, eastM: 433, southM: -250, name: 'Prydniprovska power station', kind: 'power', hp: 5, at: [48.4061, 35.1110] },
  { id: 'sloviansk-power', model: 'power-cooling', headingDeg: 135, eastM: 60, southM: 20, name: 'Sloviansk power station', kind: 'power', hp: 4, at: [48.8723, 37.7648] },
  // (where the roads of data/donbas/lines.json cross the Dnipro: the bridges are built on those crossings)
  { id: 'dnipro-bridge', name: 'Central bridge at Dnipro', kind: 'bridge', hp: 5, at: [48.4762, 35.0560] },
  { id: 'zaporizhzhia-bridge', name: 'Zaporizhzhia cable bridge', kind: 'bridge', hp: 4, at: [47.8426, 35.0857] },
  { id: 'zaporizhzhia-steel', model: 'steelworks', headingDeg: 60, eastM: 400, southM: 0, name: 'Zaporizhzhia steelworks', kind: 'works', hp: 6, at: [47.8760, 35.1500] },
  { id: 'kramatorsk-works', name: 'Kramatorsk machine works', kind: 'works', hp: 5, at: [48.7499, 37.5679] },
  { id: 'dnipro-yard', name: 'Dnipro rail yard', kind: 'works', hp: 5, at: [48.48147, 35.11718] },
  { id: 'synelnykove-yard', name: 'Synelnykove rail yard', kind: 'works', hp: 5, at: [48.31650, 35.52610] },
  { id: 'pavlohrad-yard', name: 'Pavlohrad rail yard', kind: 'works', hp: 4, at: [48.54980, 35.85594] },
  { id: 'lozova-yard', name: 'Lozova rail yard', kind: 'works', hp: 5, at: [48.89191, 36.31959] },
];

/**
 * Friendly bases. 'airbase' is a real airfield; 'farp' is a forward arming and refuelling point, made up; one whose id starts
 * with point- is a rearm point close behind the line: ammunition and fuel, no repairs. headingDeg is the way a parked helicopter faces.
 */
export const BASES = [
  { id: 'dnipro-airport', name: 'Dnipro airport', kind: 'airbase', headingDeg: 83, at: [48.3572, 35.1006] },
  { id: 'zaporizhzhia-airport', name: 'Zaporizhzhia airport', kind: 'airbase', headingDeg: 21, at: [47.8670, 35.3157] },
  { id: 'pidhorodne', name: 'Pidhorodne airfield', kind: 'airbase', headingDeg: 100, at: [48.5435, 35.1031] },
  { id: 'farp-komyshuvakha', name: 'FARP Komyshuvakha', kind: 'farp', headingDeg: 150, at: [47.7400, 35.5234] },
  { id: 'farp-novomykolaivka', name: 'FARP Novomykolaivka', kind: 'farp', headingDeg: 150, at: [47.8778, 36.0732] },
  { id: 'farp-pokrovske', name: 'FARP Pokrovske', kind: 'farp', headingDeg: 140, at: [47.9685, 36.4437] },
  { id: 'farp-mezhova', name: 'FARP Mezhova', kind: 'farp', headingDeg: 110, at: [48.2200, 36.7500] },
  { id: 'farp-novodonetske', name: 'FARP Novodonetske', kind: 'farp', headingDeg: 130, at: [48.6500, 37.0000] },
  { id: 'farp-cherkaske', name: 'FARP Cherkaske', kind: 'farp', headingDeg: 110, at: [48.8463, 37.4229] },
  // the rearm points, six to nine kilometres behind the line: no part of the front is more than 35 from one
  { id: 'point-orikhiv', name: 'Rearm point Orikhiv', kind: 'farp', headingDeg: 170, at: [47.6097, 35.6988] },
  { id: 'point-haichul', name: 'Rearm point Haichul', kind: 'farp', headingDeg: 160, at: [47.8600, 36.3600] },
  { id: 'point-novopavlivka', name: 'Rearm point Novopavlivka', kind: 'farp', headingDeg: 90, at: [48.1542, 36.8197] },
  { id: 'point-druzhkivka', name: 'Rearm point Druzhkivka', kind: 'farp', headingDeg: 170, at: [48.5578, 37.4500] },
  { id: 'point-mykolaivka', name: 'Rearm point Mykolaivka', kind: 'farp', headingDeg: 100, at: [48.8166, 37.7025] },
];

const TWO = [['launcher', -150, 0], ['launcher', 150, 40]], THREE = [['launcher', -210, 20], ['launcher', 0, -40], ['launcher', 210, 30]];
const STORE = ['depot', 40, 430], IGLA = ['manpads', -560, -420], ZU = ['zu23', 320, -330];
/**
 * Where their drones take off, on open ground. km: how far behind the line. units: [kind, metres east, metres south] of the
 * middle; built: what stands there besides, [kind, metres east, metres south, the heading its front has]. The sets are the south's.
 */
export const LAUNCH_SITES = [
  { id: 'huliaipole', name: 'Huliaipole', km: 18, at: [47.5923, 36.3483], units: [...TWO, STORE, IGLA, ZU], built: [['shed', -90, 190, 20], ['command', 70, 150, 75]] },
  { id: 'uspenivka', name: 'Uspenivka', km: 11, at: [47.7378, 36.6000], units: [...THREE, STORE, IGLA, ZU, ['tor', -240, 300]], built: [['shed', -100, 210, 25], ['command', 110, 170, 80]] },
  { id: 'novosilka', name: 'Velyka Novosilka', km: 12, at: [47.9400, 36.9666], units: [...TWO, STORE, IGLA, ZU], built: [['shed', 70, 200, 340], ['command', -60, 150, 290]] },
  { id: 'selydove', name: 'Selydove', km: 18, at: [48.1300, 37.1600], units: [...THREE, STORE, IGLA, ZU, ['strela', -330, -560]], built: [['shed', 90, 220, 350], ['command', -80, 180, 265]] },
  { id: 'hrodivka', name: 'Hrodivka', km: 22, at: [48.2685, 37.4337], units: [...TWO, STORE, IGLA, ZU, ['tor', -240, 300]], built: [['shed', 60, 180, 10], ['command', 150, 210, 300]] },
  { id: 'zaitseve', name: 'Zaitseve', km: 22, at: [48.3822, 37.9800], units: [...TWO, STORE, IGLA, ['strela', -330, -560], ['pantsir', -240, 300]], built: [['shed', 80, 170, 330], ['command', 0, 250, 250]] },
  { id: 'bakhmut', name: 'Bakhmut', km: 19, at: [48.6200, 38.0600], units: [...THREE, STORE, IGLA, ZU, ['pantsir', -240, 300]], built: [['shed', -70, 240, 15], ['command', 100, 150, 110]] },
  { id: 'siversk', name: 'Siversk', km: 17, at: [48.8084, 38.1202], units: [...TWO, STORE, IGLA, ZU], built: [['shed', -120, 150, 35], ['command', 60, 210, 100]] },
];
/** A radar: every place in `covers` is its area. A dump: lorries take drones from it to the sites in `feeds`. */
export const RADARS = [
  { id: 'south-radar', name: 'South radar', km: 22, at: [47.6778, 36.8000], covers: ['south-dump', 'huliaipole', 'uspenivka', 'novosilka'], units: [['radar', 0, 0], ['manpads', -480, -420], ['zu23', 300, 260]] },
  { id: 'centre-radar', name: 'Centre radar', km: 31, at: [48.1800, 37.4500], covers: ['centre-dump', 'selydove', 'hrodivka'], units: [['radar', 0, 0], ['manpads', -480, -420], ['strela', 360, 300]] },
  { id: 'north-radar', name: 'North radar', km: 17, at: [48.5791, 38.0420], covers: ['north-dump', 'zaitseve', 'bakhmut', 'siversk'], units: [['radar', 0, 0], ['manpads', -480, -420], ['zu23', 300, 260]] },
];
export const DUMPS = [
  { id: 'south-dump', name: 'South dump', km: 33, at: [47.6137, 36.9464], feeds: ['huliaipole', 'uspenivka'], units: [['depot', 0, 0], ['depot', 170, 90], ['manpads', -520, -430], ['zu23', 330, -300], ['tor', -900, -700]], built: [['bunker', 60, -60, 200], ['bunker', 110, 150, 340]] },
  { id: 'centre-dump', name: 'Centre dump', km: 40, at: [48.0861, 37.5466], feeds: ['novosilka', 'selydove', 'hrodivka'], units: [['depot', 0, 0], ['depot', 170, 90], ['manpads', -520, -430], ['strela', 330, -300], ['tor', 900, -700]], built: [['bunker', 80, -50, 190], ['bunker', 80, 160, 20]] },
  { id: 'north-dump', name: 'North dump', km: 25, at: [48.5000, 38.1300], feeds: ['zaitseve', 'bakhmut', 'siversk'], units: [['depot', 0, 0], ['depot', 170, 90], ['manpads', -520, -430], ['zu23', 330, -300], ['tor', -900, -700]], built: [['bunker', -90, 20, 95], ['bunker', 90, 150, 355]] },
];
/** Howitzers that shell one of our forward bases each: `shells` is its id. */
const HOWITZERS = [['artillery', -140, 0], ['artillery', 0, -30], ['artillery', 140, 10], ['manpads', -460, -330]];
export const BATTERIES = [
  { id: 'novomykolaivka-guns', name: 'Novomykolaivka battery', km: 3, at: [47.7400, 36.2000], shells: 'farp-novomykolaivka', units: HOWITZERS },
  { id: 'pokrovske-guns', name: 'Pokrovske battery', km: 2, at: [47.8469, 36.6127], shells: 'farp-pokrovske', units: HOWITZERS },
  { id: 'mezhova-guns', name: 'Mezhova battery', km: 2, at: [48.1911, 36.9677], shells: 'farp-mezhova', units: HOWITZERS },
];

/** Where waves from outside the box come in, [latitude, longitude]: over the south edge and over the east one. */
export const ENTRIES = {
  southWest: [47.556, 35.360],
  south: [47.560, 36.600],
  southEast: [47.560, 37.750],
  east: [48.200, 38.160],
  northEast: [48.880, 38.160],
};
