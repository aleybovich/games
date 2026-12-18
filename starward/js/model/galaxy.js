// The universe: galaxies without end, each a spiral of SYSTEMS_PER_GALAXY star systems grown from its index.
// Pure: no rendering, no saved state. genGalaxy(n) always returns the same galaxy.
import { mulberry32, hash2, hashf, pick, clamp } from './rng.js';

export const SYSTEMS_PER_GALAXY = 300;
export const MAP_CENTER = { x: 50, y: 34 };

/** Governments, from no law at all (0) to heavily policed (7). The index is the system's safety. */
export const GOVERNMENTS = ['Lawless', 'Clan Holds', 'Free Port', 'Warlord State', 'Syndicate', 'Confederation', 'Republic', 'Core Charter'];
export const LAWFUL_FROM = 4; // restricted goods are contraband from this government up

/** What a system lives on. Drives its market (see economy.js) and its kind of world. */
export const ECONOMIES = [
  { id: 'agrarian', name: 'Agrarian', tech: 3 },
  { id: 'mining', name: 'Mining', tech: 4 },
  { id: 'refinery', name: 'Refinery', tech: 6 },
  { id: 'industrial', name: 'Industrial', tech: 8 },
  { id: 'hightech', name: 'High-tech', tech: 11 },
  { id: 'resort', name: 'Resort', tech: 7 },
  { id: 'garrison', name: 'Garrison', tech: 9 },
  { id: 'frontier', name: 'Frontier', tech: 2 },
];

export const PLANET_NAMES = { terran: 'Terran', ocean: 'Oceanic', desert: 'Desert', ice: 'Glacial', lava: 'Volcanic', toxic: 'Toxic', gas: 'Gas giant', barren: 'Barren' };
const PLANETS_BY_ECONOMY = [
  ['terran', 'terran', 'ocean', 'terran'],
  ['desert', 'ice', 'barren', 'lava', 'barren'],
  ['lava', 'toxic', 'gas', 'desert'],
  ['desert', 'toxic', 'terran', 'barren'],
  ['terran', 'ice', 'ocean', 'terran'],
  ['ocean', 'terran', 'ocean', 'gas'],
  ['desert', 'ice', 'terran', 'barren', 'toxic'],
  ['ice', 'barren', 'desert', 'gas', 'lava'],
];

export const STAR_COLORS = { B: '#a9c8ff', A: '#e3ecff', F: '#fff7e2', G: '#ffe9a6', K: '#ffc27a', M: '#ff946a' };

const SYLLABLES = ['ar', 've', 'zo', 'qu', 'ti', 'len', 'ra', 'dis', 'or', 'ce', 'xe', 'ma', 'bi', 'us', 'on', 'ge', 'la', 'ri', 'an', 'te', 'so', 'is', 'ed', 'in', 'ul', 'ka', 'ex', 'mo', 'tha', 'vor', 'el', 'sun', 'dra', 'kel', 'ny', 'os', 're', 'at', 'ix', 'ae'];
const GALAXY_SUFFIXES = ['Reach', 'Expanse', 'Cluster', 'Drift', 'Spiral', 'Veil', 'Crown', 'Deep', 'Cascade', 'Halo'];
const FAME = ['famous', 'notorious', 'quietly admired', 'celebrated', 'infamous', 'widely mocked', 'mildly famous'];
const SIGHTS = ['ancient rainforests', 'glass deserts', 'carnivorous orchids', 'tidal storms', 'zero-g racing', 'spiced eel cuisine', 'floating cities', 'crystal canyons', 'endless night markets', 'singing dunes', 'ice geysers', 'bioluminescent seas', 'labyrinthine bureaucracy', 'orbital casinos', 'starship graveyards', 'migrating sky-whales', 'volcanic hot springs', 'fungal wine', 'hover-sled derbies', 'silent monasteries'];
const TROUBLED = ['plagued by', 'troubled by', 'haunted by', 'beset by'];
const TROUBLES = ['solar flares', 'pirate raids', 'civil unrest', 'frequent quakes', 'a stubborn tax rebellion', 'rogue mining drones', 'a mysterious radio signal', 'acid monsoons', 'a plague of rock-eating beetles'];

const MAX_NAME_LENGTH = 10;

/** A pronounceable name of `count` syllables (2 or 3 when not given). */
export function makeName(rand, count) {
  const syllables = count || (2 + (rand() < 0.42 ? 1 : 0));
  let name = '';
  for (let i = 0; i < syllables; i++) name += pick(rand, SYLLABLES);
  if (name.length > MAX_NAME_LENGTH) name = name.slice(0, MAX_NAME_LENGTH);
  return name[0].toUpperCase() + name.slice(1);
}

const galaxyCache = new Map();
const CACHED_GALAXIES = 4;

export function genGalaxy(index) {
  if (galaxyCache.has(index)) return galaxyCache.get(index);
  const rand = mulberry32(hash2(index + 11, 4242));
  const galaxy = {
    index,
    name: makeName(rand, 2) + ' ' + pick(rand, GALAXY_SUFFIXES),
    arms: 2 + Math.floor(rand() * 3),
    twist: 1.4 + rand() * 2.6,
    hue: rand(),
    systems: [],
  };
  for (let i = 0; i < SYSTEMS_PER_GALAXY; i++) galaxy.systems.push(genSystem(galaxy, i));
  if (galaxyCache.size >= CACHED_GALAXIES) galaxyCache.delete(galaxyCache.keys().next().value);
  galaxyCache.set(index, galaxy);
  return galaxy;
}

function genSystem(galaxy, i) {
  const rand = mulberry32(hash2(galaxy.index * 7919 + 3, i * 104729 + 17));
  // position: along one of the spiral arms, denser toward the core
  const arm = Math.floor(rand() * galaxy.arms);
  const t = Math.pow(rand(), 0.75);
  const radius = 3 + t * 47;
  const angle = arm / galaxy.arms * Math.PI * 2 + t * galaxy.twist + (rand() - 0.5) * 0.6;
  const x = MAP_CENTER.x + Math.cos(angle) * radius + (rand() - 0.5) * 6;
  const y = MAP_CENTER.y + Math.sin(angle) * radius * 0.66 + (rand() - 0.5) * 5;

  const gov = Math.floor(rand() * GOVERNMENTS.length);
  let econ = Math.floor(rand() * ECONOMIES.length);
  if (gov <= 1 && (econ === 4 || econ === 5)) econ = 7; // nobody builds labs or resorts where there is no law
  const tech = clamp(Math.round(ECONOMIES[econ].tech + gov * 0.45 + (rand() - 0.5) * 5), 1, 15);
  const pop = ((tech * 4 + gov * 2 + (econ === 7 ? -8 : 6)) * 0.1 + rand() * 0.8);

  const starRoll = rand();
  const star = starRoll < 0.3 ? 'M' : starRoll < 0.55 ? 'K' : starRoll < 0.75 ? 'G' : starRoll < 0.87 ? 'F' : starRoll < 0.95 ? 'A' : 'B';
  const ptype = pick(rand, PLANETS_BY_ECONOMY[econ]);
  const name = makeName(rand);

  const first = pick(rand, SIGHTS);
  let second = pick(rand, SIGHTS);
  if (second === first) second = SIGHTS[(SIGHTS.indexOf(first) + 3) % SIGHTS.length];
  const desc = rand() < 0.58
    ? `${name} is ${pick(rand, FAME)} for its ${first} and ${second}.`
    : `${name} is ${pick(rand, FAME)} for its ${first}, but ${pick(rand, TROUBLED)} ${pick(rand, TROUBLES)}.`;

  const seed = rand() * 90 + 5;
  const planetRadius = ptype === 'gas' ? 12500 : 4600 + rand() * 2800;
  // what else is in the system: purely a function of the same seed, so it can be shown on the map
  const ringed = ptype === 'gas' ? rand() < 0.7 : rand() < 0.08;
  const moons = ptype === 'gas' ? 1 + Math.floor(rand() * 2) : rand() < 0.45 ? 1 : 0;
  const belt = econ === 1 || econ === 2 ? rand() < 0.85 : rand() < 0.35;
  const stationKind = tech >= 10 ? 'citadel' : tech >= 5 ? 'ring' : 'spindle';
  return { i, x, y, gov, econ, tech, pop: Math.max(0.1, pop).toFixed(1), star, ptype, name, desc, seed, radius: planetRadius, ringed, moons, belt, stationKind };
}

export const sysDist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** How dangerous the space lanes of a system are, 0 (safe) to 1. */
export const dangerOf = system => (GOVERNMENTS.length - 1 - system.gov) / (GOVERNMENTS.length - 1);

const START_NEIGHBOUR_RANGE_LY = 7;
/** A good first home: lawful, decent tech, and many neighbours within one tank of fuel. */
export function pickStart(galaxy) {
  let best = 0;
  let bestScore = -1;
  galaxy.systems.forEach((system, i) => {
    if (system.gov < 5 || system.tech < 6) return;
    let neighbours = 0;
    for (const other of galaxy.systems) if (other !== system && sysDist(system, other) <= START_NEIGHBOUR_RANGE_LY) neighbours++;
    const score = neighbours + (system.ptype === 'terran' || system.ptype === 'ocean' ? 6 : 0);
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return best;
}

/* ---------- news: things that happen to a system for a few days and move its market ---------- */

export const EVENT_SPAN_DAYS = 6;
const EVENT_CHANCE = 0.2;
/** price: multipliers by good id; stock: multiplier on everything in stock; danger: added to the lane danger. */
export const EVENTS = [
  { id: 'famine', name: 'Famine', desc: 'Harvests failed. Food sells for whatever the seller asks.', price: { grain: 1.9, spirits: 1.25 }, stock: 1, danger: 0 },
  { id: 'epidemic', name: 'Epidemic', desc: 'Clinics are overrun and medicine is rationed.', price: { medicine: 2.1 }, stock: 1, danger: 0 },
  { id: 'rush', name: 'Ore rush', desc: 'A rich strike flooded the market with metal. Miners need machines.', price: { ore: 0.6, gold: 0.7, gems: 0.75, machinery: 1.5 }, stock: 1.3, danger: 0.1 },
  { id: 'festival', name: 'Festival', desc: 'The whole system is celebrating and the cellars are dry.', price: { spirits: 1.7, luxuries: 1.5, pelts: 1.3 }, stock: 1, danger: 0 },
  { id: 'blockade', name: 'Blockade', desc: 'Warships hold the lanes. Little gets in, and arms fetch a fortune.', price: { weapons: 1.7, alloys: 1.35, medicine: 1.3 }, stock: 0.45, danger: 0.25 },
  { id: 'glut', name: 'Factory glut', desc: 'Warehouses are overflowing with unsold tech.', price: { electronics: 0.62, robotics: 0.7, machinery: 0.75 }, stock: 1.6, danger: 0 },
  { id: 'raids', name: 'Pirate surge', desc: 'Raiders are everywhere. Bounties are paid double.', price: { weapons: 1.3 }, stock: 0.8, danger: 0.45, bounty: 2 },
  { id: 'boom', name: 'Building boom', desc: 'New habitats are going up and they need everything.', price: { alloys: 1.6, machinery: 1.35, textiles: 1.3 }, stock: 1, danger: 0 },
];

/** The event running in a system on a day, or null. Events last EVENT_SPAN_DAYS and are known galaxy-wide. */
export function eventAt(galaxyIndex, systemIndex, day) {
  const epoch = Math.floor(day / EVENT_SPAN_DAYS);
  if (hashf(galaxyIndex, systemIndex, epoch, 7701) >= EVENT_CHANCE) return null;
  const event = EVENTS[Math.floor(hashf(galaxyIndex, systemIndex, epoch, 7702) * EVENTS.length)];
  return { ...event, endsDay: (epoch + 1) * EVENT_SPAN_DAYS };
}
