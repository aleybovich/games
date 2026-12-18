// The living galaxy: who holds each system, who is at war, where the pirates gather, what your trading did
// to each market, how each power regards you, and the news of it all.
// Pure. The state (`world`) is plain data that lives in the saved career; nothing here keeps anything else,
// except caches of things that follow from a galaxy alone.
import { mulberry32, hash2, pick, clamp } from './rng.js';
import { makeName, sysDist, dangerOf, eventAt, EVENTS, EVENT_SPAN_DAYS, GOVERNMENTS } from './galaxy.js';
import { GOOD_INDEX } from './economy.js';

export const FACTIONS_PER_GALAXY = 5;
export const NEIGHBOUR_LY = 7;            // one tank of fuel: what counts as next door
export const UNCLAIMED = 0;
const CLAIM_RANGE_LY = 24;                // a capital's reach when the borders are first drawn
const NEWS_KEPT = 40;
const WARMUP_DAYS = 45;                   // history simulated before a career begins, so the galaxy has a past
const MAX_CATCH_UP_DAYS = 90;

const FACTION_STYLES = ['League', 'Combine', 'Dominion', 'Compact', 'Concord', 'Assembly', 'Directorate', 'Commonwealth', 'Covenant', 'Union'];
const FACTION_COLORS = ['#5aa9ff', '#ff7d5a', '#b68cff', '#6fdc8c', '#ffd166'];
const UNCLAIMED_FACTION = { id: UNCLAIMED, name: 'Unclaimed space', short: 'Unclaimed', color: '#7c8a8c', capital: -1, aggression: 0, order: 0.3 };

/* ---------- what follows from the galaxy alone ---------- */

const neighbourCache = new Map(), factionCache = new Map();
const remember = (cache, galaxy, make) => {
  if (!cache.has(galaxy.index)) { if (cache.size >= 4) cache.delete(cache.keys().next().value); cache.set(galaxy.index, make()); }
  return cache.get(galaxy.index);
};

/** For each system, the systems within one jump of it. */
export function neighboursOf(galaxy) {
  return remember(neighbourCache, galaxy, () => galaxy.systems.map(a => {
    const near = [];
    for (const b of galaxy.systems) if (a !== b && sysDist(a, b) <= NEIGHBOUR_LY) near.push(b.i);
    return near;
  }));
}

/**
 * The powers of a galaxy, index = id; [0] is unclaimed space. Each has a capital that never falls, an
 * `aggression` (how readily it goes to war) and an `order` (how hard it keeps pirates down), both 0..1.
 */
export function factionsOf(galaxy) {
  return remember(factionCache, galaxy, () => {
    const rand = mulberry32(hash2(galaxy.index * 613 + 29, 90210));
    // capitals: lawful, advanced worlds with plenty of neighbours, as far from each other as the map allows
    const crowd = system => galaxy.systems.reduce((n, other) => n + (sysDist(system, other) <= 12 ? 1 : 0), 0);
    const seats = galaxy.systems.filter(s => s.gov >= 4 && s.tech >= 7).map(system => ({ system, crowd: crowd(system) }));
    const pool = seats.length >= FACTIONS_PER_GALAXY * 2 ? seats : galaxy.systems.map(system => ({ system, crowd: crowd(system) }));
    pool.sort((a, b) => b.crowd - a.crowd);
    const capitals = [pool[Math.floor(rand() * Math.min(6, pool.length))].system];
    while (capitals.length < FACTIONS_PER_GALAXY) {
      let best = null, bestScore = -1;
      for (const candidate of pool) {
        const gap = Math.min(...capitals.map(c => sysDist(c, candidate.system)));
        const score = Math.min(gap, 30) * Math.sqrt(candidate.crowd);     // far from the others, but not out in the empty rim
        if (score > bestScore) { bestScore = score; best = candidate.system; }
      }
      capitals.push(best);
    }
    const styles = FACTION_STYLES.slice();
    const factions = [UNCLAIMED_FACTION];
    capitals.forEach((capital, k) => {
      const style = styles.splice(Math.floor(rand() * styles.length), 1)[0];
      const stem = makeName(rand, 2);
      factions.push({ id: k + 1, name: `${stem} ${style}`, short: stem, color: FACTION_COLORS[k], capital: capital.i, aggression: 0.25 + rand() * 0.75, order: 0.2 + rand() * 0.8 });
    });
    return factions;
  });
}

/* ---------- the state ---------- */

/** A new world for a galaxy on `day`, with its recent history already lived. */
export function newWorld(galaxy, day = 1) {
  const factions = factionsOf(galaxy);
  const owner = galaxy.systems.map(system => {
    if (system.gov <= 1) return UNCLAIMED;                       // nobody governs the lawless
    let best = UNCLAIMED, bestDistance = CLAIM_RANGE_LY;
    for (let id = 1; id < factions.length; id++) {
      const distance = sysDist(system, galaxy.systems[factions[id].capital]);
      if (distance < bestDistance) { bestDistance = distance; best = id; }
    }
    return best;
  });
  for (let id = 1; id < factions.length; id++) owner[factions[id].capital] = id;
  const world = {
    gal: galaxy.index, day: day - WARMUP_DAYS, owner,
    wars: [],        // { a, b, since, until }
    truces: {},      // 'a-b' -> day until which the two will not fight again
    sieges: [],      // { sys, by, since, until, tilt }: `tilt` is what the player did to the odds
    unrest: {},      // sys -> day until which a system that changed hands stays unsettled
    heat: {},        // sys -> { v, day, quiet }: pirates above (+) or below (-) what is usual there
    markets: {},     // sys -> { day, m: [tonnes per good] }: what the player sold (+) or bought (-) there
    relief: {},      // sys -> { epoch, n, done }: progress toward ending the trouble there
    rep: {},         // faction id -> standing, -100..100
    news: [],        // { day, sys, kind, text, you }
  };
  advanceWorld(world, galaxy, day);
  return world;
}

/** Lives the days up to `day`. Deterministic: the same world and day always give the same history. */
export function advanceWorld(world, galaxy, day) {
  if (day - world.day > MAX_CATCH_UP_DAYS) world.day = day - MAX_CATCH_UP_DAYS;
  while (world.day < day) tick(world, galaxy);
  return world;
}

/* ---------- reading it ---------- */

export const ownerOf = (world, systemIndex) => world.owner[systemIndex] || UNCLAIMED;
export const siegeAt = (world, systemIndex) => world.sieges.find(siege => siege.sys === systemIndex) || null;
export const atWar = (world, a, b) => world.wars.some(war => (war.a === a && war.b === b) || (war.a === b && war.b === a));
export const enemiesOf = (world, id) => world.wars.filter(war => war.a === id || war.b === id).map(war => (war.a === id ? war.b : war.a));
export function holdings(world) {
  const count = new Array(FACTIONS_PER_GALAXY + 1).fill(0);
  for (const id of world.owner) count[id]++;
  return count;
}

const BLOCKADE = EVENTS.find(event => event.id === 'blockade');
/**
 * What is going on in a system on a day, in the shape of an EVENTS entry, or null. A siege is a blockade;
 * otherwise the system's own trouble or luck (eventAt), unless the player has already put an end to it.
 */
export function conditionAt(world, galaxy, systemIndex, day) {
  const siege = siegeAt(world, systemIndex);
  if (siege) {
    const by = factionsOf(galaxy)[siege.by];
    return { ...BLOCKADE, name: 'Under blockade', desc: `${by.name} warships hold the lanes. Little gets in, and arms and medicine fetch a fortune.`, endsDay: siege.until, siege: true, by: siege.by };
  }
  const event = eventAt(galaxy.index, systemIndex, day);
  if (!event) return null;
  const relief = world.relief[systemIndex];
  if (relief && relief.done && relief.epoch === Math.floor(day / EVENT_SPAN_DAYS)) return null;
  return event;
}

const HEAT_HALF_LIFE = 0.92;              // per day: how fast the lanes drift back to what is usual
function heatNow(world, systemIndex, day) {
  const heat = world.heat[systemIndex];
  return heat ? heat.v * Math.pow(HEAT_HALF_LIFE, Math.max(0, day - heat.day)) : 0;
}
/** How dangerous the lanes of a system are on a day, 0 (safe) to 1. */
export function piracyAt(world, galaxy, systemIndex, day) {
  const system = galaxy.systems[systemIndex];
  const faction = factionsOf(galaxy)[ownerOf(world, systemIndex)];
  const condition = conditionAt(world, galaxy, systemIndex, day);
  const unsettled = (world.unrest[systemIndex] || 0) > day ? 0.15 : 0;
  return clamp(dangerOf(system) + (faction.id ? (0.5 - faction.order) * 0.2 : 0.08) + heatNow(world, systemIndex, day) + unsettled + (condition ? condition.danger : 0), 0, 1);
}
/** Whether the player's doings have the pirates of a system 'falling', 'rising' or neither ('steady'). */
export function piracyTrend(world, systemIndex, day) {
  const heat = heatNow(world, systemIndex, day);
  return heat < -0.08 ? 'falling' : heat > 0.08 ? 'rising' : 'steady';
}

/* ---------- standing ---------- */

export const STANDINGS = [
  { id: 'hostile', name: 'Hostile', from: -100 },
  { id: 'distrusted', name: 'Distrusted', from: -50 },
  { id: 'neutral', name: 'Neutral', from: -15 },
  { id: 'known', name: 'Known', from: 15 },
  { id: 'trusted', name: 'Trusted', from: 40 },
  { id: 'honoured', name: 'Honoured', from: 75 },
];
const PRICE_FAVOUR = 0.03;                // the most a standing moves prices, either way (well inside the station's own spread, so friends cannot farm a market)
export const repOf = (world, id) => (id ? world.rep[id] || 0 : 0);
/** Your standing with a power: its value, the tier it falls in, and `terms`: what you pay, as a multiplier (you are paid 2 - terms). */
export function standing(world, id) {
  const value = repOf(world, id);
  let tier = STANDINGS[0];
  for (const candidate of STANDINGS) if (value >= candidate.from) tier = candidate;
  if (!id) tier = STANDINGS[2];
  return { value, tier, terms: 1 - value / 100 * PRICE_FAVOUR, hostile: !!id && tier.id === 'hostile' };
}
function addRep(world, id, amount) {
  if (!id || !amount) return;
  world.rep[id] = clamp((world.rep[id] || 0) + amount, -100, 100);
}

/* ---------- markets that remember ---------- */

const MARKET_RECOVERY = 0.86;             // per day: how much of what you did to a market is still felt
/** What the player's trading has left in a system's market today: tonnes per good, sold (+) or bought (-); null when nothing. */
export function movedAt(world, systemIndex, day) {
  const memory = world.markets[systemIndex];
  if (!memory) return null;
  const fade = Math.pow(MARKET_RECOVERY, Math.max(0, day - memory.day));
  return memory.m.map(tonnes => tonnes * fade);
}

/** Everything a market needs to know about a system today: pass it to economy.marketFor. */
export function marketTerms(world, galaxy, systemIndex, day) {
  return { event: conditionAt(world, galaxy, systemIndex, day), moved: movedAt(world, systemIndex, day), terms: standing(world, ownerOf(world, systemIndex)).terms };
}

/* ---------- what the player does ---------- */

const RELIEF_TONNES = 24;                 // this much of what a troubled system is crying out for ends the trouble
const RELIEF_KILLS = 5;                   // and this many dead raiders ends a pirate surge
const HEAT_PER_KILL = -0.05, HEAT_FLOOR = -0.45, HEAT_DISPLACED = 0.025;
const HEAT_PER_CREDIT = 1 / 22000, HEAT_CEILING = 0.3;

function addNews(world, item) {
  world.news.unshift(item);
  if (world.news.length > NEWS_KEPT) world.news.length = NEWS_KEPT;
  return item;
}
function addHeat(world, systemIndex, day, amount) {
  const heat = world.heat[systemIndex] || (world.heat[systemIndex] = { v: 0, day, quiet: false, loud: false });
  heat.v = clamp(heatNow(world, systemIndex, day) + amount, HEAT_FLOOR, HEAT_CEILING);
  heat.day = day;
  return heat;
}
function reliefOf(world, systemIndex, day) {
  const epoch = Math.floor(day / EVENT_SPAN_DAYS);
  const relief = world.relief[systemIndex];
  if (!relief || relief.epoch !== epoch) return (world.relief[systemIndex] = { epoch, n: 0, done: false });
  return relief;
}

/**
 * The player sold (`tonnes` > 0) or bought (< 0) a good at a station for `credits` in all.
 * Returns what came of it beyond the sale, for the caller to announce and pay:
 * [{ kind: 'relief' | 'arms' | 'raiders', text, bonus }].
 */
export function recordTrade(world, galaxy, systemIndex, goodIndex, tonnes, credits, day) {
  const outcomes = [];
  const system = galaxy.systems[systemIndex], owner = ownerOf(world, systemIndex), factions = factionsOf(galaxy);
  const moved = movedAt(world, systemIndex, day) || new Array(16).fill(0);
  moved[goodIndex] += tonnes;
  world.markets[systemIndex] = { day, m: moved.map(v => Math.round(v * 100) / 100) };
  if (tonnes <= 0) return outcomes;

  const condition = conditionAt(world, galaxy, systemIndex, day);
  const wanted = condition && Object.keys(condition.price).some(id => GOOD_INDEX[id] === goodIndex && condition.price[id] > 1.2);
  if (condition && condition.siege && wanted) {
    // running the blockade: the garrison holds out longer, and both sides notice whose ship it was
    const siege = siegeAt(world, systemIndex);
    const weight = goodIndex === GOOD_INDEX.weapons ? 0.012 : 0.006;
    siege.tilt = clamp(siege.tilt - tonnes * weight, -0.4, 0.4);
    addRep(world, owner, tonnes * 0.5);
    addRep(world, siege.by, -tonnes * 0.3);
    outcomes.push({ kind: 'arms', bonus: 0, text: `${factions[owner].short} quartermasters note who ran the blockade. The ${factions[siege.by].short} fleet notes it too.` });
  } else if (condition && wanted) {
    const relief = reliefOf(world, systemIndex, day);
    if (!relief.done) {
      relief.n += tonnes;
      if (relief.n >= RELIEF_TONNES) {
        relief.done = true;
        const bonus = 250 + system.tech * 60;
        addRep(world, owner, 8);
        const text = `Relief reaches ${system.name}: the ${condition.name.toLowerCase()} is over. A grateful council paid the pilot who brought it.`;
        addNews(world, { day, sys: systemIndex, kind: 'relief', text, you: true });
        outcomes.push({ kind: 'relief', bonus, text: `The ${condition.name.toLowerCase()} on ${system.name} is over, and it was your cargo that ended it.` });
      }
    }
  }
  // piracy follows money: a hold that sells for a fortune is talked about
  const heat = addHeat(world, systemIndex, day, credits * HEAT_PER_CREDIT);
  if (heat.v > 0.2 && !heat.loud) {
    heat.loud = true;
    const text = `Word of rich cargoes has drawn raiders to the lanes of ${system.name}.`;
    addNews(world, { day, sys: systemIndex, kind: 'raiders', text, you: true });
    outcomes.push({ kind: 'raiders', bonus: 0, text });
  }
  if (heat.v < 0.1) heat.loud = false;
  return outcomes;
}

/**
 * The player destroyed a ship in a system. `role`: 'pirate', 'wanted', 'kryl', 'police', 'trader' or 'navy';
 * `shipFaction`: whose warship it was, for 'navy'. Returns outcomes as recordTrade does.
 */
export function recordKill(world, galaxy, systemIndex, role, day, shipFaction = UNCLAIMED) {
  const outcomes = [];
  const system = galaxy.systems[systemIndex], owner = ownerOf(world, systemIndex), factions = factionsOf(galaxy);
  const siege = siegeAt(world, systemIndex);
  if (role === 'pirate' || role === 'wanted') {
    addRep(world, owner, role === 'wanted' ? 4 : 1);
    const heat = addHeat(world, systemIndex, day, HEAT_PER_KILL);
    // the survivors do not retire: they move next door
    const near = neighboursOf(galaxy)[systemIndex];
    if (near.length) addHeat(world, near[hash2(systemIndex * 31 + day, Math.round(heat.v * 1000)) % near.length], day, HEAT_DISPLACED);
    if (heat.v < -0.25 && !heat.quiet) {
      heat.quiet = true;
      addRep(world, owner, 5);
      const text = `The lanes of ${system.name} are quiet. Traders say one pilot's guns did it.`;
      addNews(world, { day, sys: systemIndex, kind: 'lanes', text, you: true });
      outcomes.push({ kind: 'lanes', bonus: 0, text });
    }
    if (heat.v > -0.1) heat.quiet = false;
    const condition = conditionAt(world, galaxy, systemIndex, day);
    if (condition && condition.id === 'raids' && !condition.siege) {
      const relief = reliefOf(world, systemIndex, day);
      if (!relief.done && ++relief.n >= RELIEF_KILLS) {
        relief.done = true;
        addRep(world, owner, 6);
        const text = `The raiders who plagued ${system.name} are scattered. The surge is over.`;
        addNews(world, { day, sys: systemIndex, kind: 'relief', text, you: true });
        outcomes.push({ kind: 'relief', bonus: 200 + system.tech * 50, text });
      }
    }
  } else if (role === 'navy' && siege && shipFaction === siege.by) {
    siege.tilt = clamp(siege.tilt - 0.08, -0.4, 0.4);
    addRep(world, owner, 3);
    addRep(world, siege.by, -6);
    outcomes.push({ kind: 'defence', bonus: 120 + system.tech * 10, text: `${factions[owner].short} command pays for a blockader destroyed.` });
  } else if (role === 'navy') {
    addRep(world, shipFaction, -10);
  } else if (role === 'police') {
    addRep(world, owner, -15);
    if (siege) { siege.tilt = clamp(siege.tilt + 0.08, -0.4, 0.4); addRep(world, siege.by, 3); }
  } else if (role === 'trader') {
    addRep(world, owner, -10);
  }
  return outcomes;
}

/** Contraband was found on the player, or sold by them, in a system. */
export function recordSmuggling(world, systemIndex, tonnes) { addRep(world, ownerOf(world, systemIndex), -Math.min(8, 1 + tonnes * 0.4)); }
/** The player completed a contract that ended in a system. */
export function recordContract(world, systemIndex) { addRep(world, ownerOf(world, systemIndex), 3); }

/* ---------- a day in the life ---------- */

const pairKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const MAX_WARS = 2, MAX_SIEGES_PER_WAR = 1, MIN_HOLDING = 6;

function strengths(world, galaxy) {
  const strength = new Array(FACTIONS_PER_GALAXY + 1).fill(0);
  world.owner.forEach((id, i) => { const econ = galaxy.systems[i].econ; strength[id] += econ === 6 || econ === 3 ? 1.5 : 1; });   // garrisons and factories count for more
  return strength;
}
/** For each pair of powers that touch: the systems of each that are within a jump of the other's. */
function borders(world, galaxy) {
  const near = neighboursOf(galaxy), found = new Map();
  world.owner.forEach((a, i) => {
    if (!a) return;
    for (const j of near[i]) {
      const b = world.owner[j];
      if (!b || b === a) continue;
      const key = pairKey(a, b);
      if (!found.has(key)) found.set(key, { a: Math.min(a, b), b: Math.max(a, b), of: { [a]: new Set(), [b]: new Set() } });
      found.get(key).of[a].add(i);
    }
  });
  return found;
}

function tick(world, galaxy) {
  const day = ++world.day;
  const rand = mulberry32(hash2(galaxy.index * 131 + 7, (day + 100000) * 7919 + 13));   // days before a career begins are negative: keep the seed's input positive
  const factions = factionsOf(galaxy), near = neighboursOf(galaxy), name = i => galaxy.systems[i].name;
  const capitals = new Set(factions.slice(1).map(f => f.capital));
  const strength = strengths(world, galaxy);

  // sieges that end today: the system falls, or holds
  for (const siege of world.sieges.slice()) {
    if (day < siege.until) continue;
    world.sieges.splice(world.sieges.indexOf(siege), 1);
    const holder = world.owner[siege.sys], by = siege.by;
    const odds = clamp(0.45 + 0.3 * (strength[by] - strength[holder]) / (strength[by] + strength[holder] || 1) + siege.tilt, 0.08, 0.92);
    const yours = Math.abs(siege.tilt) >= 0.1;
    if (rand() < odds) {
      world.owner[siege.sys] = by;
      world.unrest[siege.sys] = day + 6;
      addNews(world, { day, sys: siege.sys, kind: 'fall', you: yours && siege.tilt > 0, text: `${name(siege.sys)} has fallen to the ${factions[by].name}. The ${factions[holder].short} garrison has pulled out.${yours && siege.tilt > 0 ? ' Your guns helped open the way.' : ''}` });
      if (yours && siege.tilt > 0) { addRep(world, by, 6); addRep(world, holder, -6); }
    } else {
      addNews(world, { day, sys: siege.sys, kind: 'held', you: yours && siege.tilt < 0, text: `The blockade of ${name(siege.sys)} is broken. The ${factions[by].short} fleet is withdrawing.${yours && siege.tilt < 0 ? ' The garrison says it could not have held without you.' : ''}` });
      if (yours && siege.tilt < 0) { addRep(world, holder, 8); addRep(world, by, -4); }
    }
  }

  // wars that end today
  for (const war of world.wars.slice()) {
    if (day < war.until) continue;
    world.wars.splice(world.wars.indexOf(war), 1);
    world.truces[pairKey(war.a, war.b)] = day + 25;
    world.sieges = world.sieges.filter(siege => !((siege.by === war.a && world.owner[siege.sys] === war.b) || (siege.by === war.b && world.owner[siege.sys] === war.a)));
    addNews(world, { day, sys: factions[rand() < 0.5 ? war.a : war.b].capital, kind: 'peace', text: `Armistice: the ${factions[war.a].name} and the ${factions[war.b].name} have signed terms after ${day - war.since} days of war.` });
  }

  // new wars, between powers that touch and have no truce
  const touching = borders(world, galaxy);
  if (world.wars.length < MAX_WARS) {
    for (const [key, border] of touching) {
      if (world.wars.length >= MAX_WARS) break;
      if (atWar(world, border.a, border.b) || (key in world.truces && world.truces[key] > day)) continue;
      if (rand() >= 0.004 + 0.02 * Math.min(factions[border.a].aggression, factions[border.b].aggression)) continue;
      world.wars.push({ a: border.a, b: border.b, since: day, until: day + 16 + Math.floor(rand() * 22) });
      const front = [...border.of[border.a]][0];
      addNews(world, { day, sys: front, kind: 'war', text: `War: the ${factions[border.a].name} and the ${factions[border.b].name} have broken off talks. Their border worlds are bracing.` });
    }
  }

  // new sieges along the fronts
  for (const war of world.wars) {
    const border = touching.get(pairKey(war.a, war.b));
    if (!border) continue;
    const running = world.sieges.filter(siege => (siege.by === war.a && world.owner[siege.sys] === war.b) || (siege.by === war.b && world.owner[siege.sys] === war.a)).length;
    if (running >= MAX_SIEGES_PER_WAR || rand() >= 0.16) continue;
    const by = rand() < strength[war.a] / (strength[war.a] + strength[war.b]) ? war.a : war.b;
    const holder = by === war.a ? war.b : war.a;
    const targets = [...border.of[holder]].filter(i => !capitals.has(i) && !siegeAt(world, i));
    if (!targets.length || strength[holder] <= MIN_HOLDING) continue;         // a power down to its last few worlds is left alone
    const sys = targets[Math.floor(rand() * targets.length)];
    world.sieges.push({ sys, by, since: day, until: day + 3 + Math.floor(rand() * 4), tilt: 0 });
    for (const j of near[sys]) if (rand() < 0.5) addHeat(world, j, day, 0.06);      // chaos draws raiders to the worlds around
    addNews(world, { day, sys, kind: 'siege', text: `${factions[by].name} warships have blockaded ${name(sys)}. The ${factions[holder].short} garrison is holding. Arms and medicine fetch a fortune there.` });
  }

  // the map is never finished: flags go up over unclaimed worlds, and far provinces break away
  if (rand() < 0.05) {
    const id = 1 + Math.floor(rand() * FACTIONS_PER_GALAXY);
    const open = [];
    world.owner.forEach((owner, i) => { if (owner === id) for (const j of near[i]) if (!world.owner[j] && galaxy.systems[j].gov >= 2) open.push(j); });
    if (open.length) {
      const sys = open[Math.floor(rand() * open.length)];
      world.owner[sys] = id;
      addNews(world, { day, sys, kind: 'flag', text: `The ${factions[id].name} has raised its flag over ${name(sys)}.` });
    }
  }
  if (rand() < 0.025) {
    const restless = [];
    world.owner.forEach((owner, i) => {
      if (owner && strength[owner] > MIN_HOLDING * 2 && !capitals.has(i) && !siegeAt(world, i) && galaxy.systems[i].gov <= 3 && sysDist(galaxy.systems[i], galaxy.systems[factions[owner].capital]) > 16) restless.push(i);
    });
    if (restless.length) {
      const sys = restless[Math.floor(rand() * restless.length)], was = world.owner[sys];
      world.owner[sys] = UNCLAIMED;
      world.unrest[sys] = day + 6;
      addNews(world, { day, sys, kind: 'free', text: `${name(sys)} has sent its ${factions[was].short} governor home and declared itself a ${GOVERNMENTS[galaxy.systems[sys].gov].toLowerCase()} of its own.` });
    }
  }

  // time heals: grudges fade, and what is no longer felt is forgotten
  for (const id in world.rep) { if (world.rep[id] < -15) world.rep[id] = Math.min(-15, world.rep[id] + 0.5); }
  for (const key in world.unrest) if (world.unrest[key] <= day) delete world.unrest[key];
  for (const key in world.truces) if (world.truces[key] <= day) delete world.truces[key];
  for (const key in world.heat) if (Math.abs(heatNow(world, +key, day)) < 0.01) delete world.heat[key];
  for (const key in world.markets) { const moved = movedAt(world, +key, day); if (!moved.some(tonnes => Math.abs(tonnes) >= 0.5)) delete world.markets[key]; }
  for (const key in world.relief) if (world.relief[key].epoch < Math.floor(day / EVENT_SPAN_DAYS)) delete world.relief[key];
}

/* ---------- the news, for a reader in one place ---------- */

/**
 * What a station's news screen shows: the stored stories plus the troubles of nearby systems today,
 * newest first, each with its distance from `fromIndex`. [{ day, sys, kind, text, you, distance }]
 */
export function newsFor(world, galaxy, fromIndex, day, { nearbyLY = 14, count = 14 } = {}) {
  const here = galaxy.systems[fromIndex];
  const items = world.news.map(item => ({ ...item, distance: sysDist(here, galaxy.systems[item.sys]) }));
  for (const system of galaxy.systems) {
    const distance = sysDist(here, system);
    if (distance > nearbyLY) continue;
    const condition = conditionAt(world, galaxy, system.i, day);
    if (!condition || condition.siege) continue;
    items.push({ day, sys: system.i, kind: 'event', you: false, distance, text: `${condition.name} on ${system.name}, until day ${condition.endsDay}. ${condition.desc}` });
  }
  // newest first; on the same day, what you did, then what is nearest
  items.sort((a, b) => b.day - a.day || (b.you ? 1 : 0) - (a.you ? 1 : 0) || a.distance - b.distance);
  return items.slice(0, count);
}

void pick;
