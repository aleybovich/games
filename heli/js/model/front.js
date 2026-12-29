// The endless world: launch sites behind the front, the raids that take off from them, what is hit on our side and
// mended again, the helicopters there are. Pure.
//
// All of it that lasts is the ledger, state.front: a few numbers for each site. A site has units (state.ents) only
// while the helicopter is near; what happens to them is written back every second, so nothing is lost when the site
// goes back to numbers. Two clocks: state.t is seconds of play, front.hours the hours of this world (WORLD.CLOCK
// times as fast), by which things are replaced and mended.
//
//   ports     each two standing bring an R-60 for the store every few hours
//   power     each one standing keeps its city lit, and Control's radar seeing far
//   bridge    while it stands the repair crews are three times as fast
import { AIR, FLIGHT, GROUND, HELI, LOAD, WING, WORLD } from './config.js';
import { ENTRIES, LAUNCH_SITES } from './places.js';
import { newHeli } from './state.js';
import { baseById, nearestBase } from './flight.js';
import { outOfReach } from './tanker.js';
import { killEntity } from './weapons.js';
import { nextRandom } from './rng.js';
import { addGroup, addEntity, between, goalPoint, headingTo, oneOf, radio, spawnAir, spawnUnit, spawnWave } from './spawn.js';
import { nowLine } from './front-words.js';

const KM = 1000;
export const LEDGER_VERSION = 1;
/** What Control knows of from the first day; the small guards have to be found. */
const PLOTTED = new Set(['launcher', 'depot', 'strela', 'tor', 'pantsir']);
const REPLACED_H = { launcher: WORLD.LAUNCHER_H, depot: WORLD.STORE_H, tor: WORLD.RADAR_GUARD_H, pantsir: WORLD.RADAR_GUARD_H };
const isRaider = ent => ent.cls === 'air' && !AIR[ent.kind].gunship;
const away = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ---- the ledger -------------------------------------------------------------------------------------------------

const newUnit = kind => ({ hp: GROUND[kind].hp, missiles: GROUND[kind].missiles || 0, known: PLOTTED.has(kind), back: 0, ent: 0 });
const newSite = place => ({ id: place.id, drones: launchersOf(place) * WORLD.DRONES, refill: 0, leftAt: 0, out: false, units: place.units.map(([kind]) => newUnit(kind)) });
const launchersOf = place => place.units.filter(([kind]) => kind === 'launcher').length;

/**
 * A new world's ledger.
 *   hours      since the first morning. sites: in the order of places.js: { id, drones, refill (hours towards the
 *              next one), leftAt (when its units last went back to numbers), out (every launcher gone, and said so),
 *              units: [{ hp, missiles, known, back (the hour a destroyed one is replaced, 0: it stands), ent (its
 *              entity while the site is awake, or 0) }] }
 *   raidT      state.t of the next raid. raids: those still taking off: { site, goal, kinds, nextT, alt, aside, group, up }
 *   spares     helicopters left; spareAt, supplyAt, repairAt: the hours of the next delivery and repair
 *   sky        the weather: { from, to, at (the hour it began to turn), until }
 *   lost       helicopters lost. outs: times a site was put out of action. down: why the present one is lost, or ''
 */
export function newLedger() {
  return {
    v: LEDGER_VERSION, hours: 0, tickT: 0, sites: LAUNCH_SITES.map(newSite), raidT: WORLD.FIRST_RAID_S, raids: [],
    spares: WORLD.SPARES, spareAt: 0, supplyAt: WORLD.SUPPLY_H, repairAt: 0, sky: { from: 'fair', to: 'fair', at: 0, until: WORLD.SKY_H[0] },
    lost: 0, outs: 0, down: '',
  };
}
/** The launchers of a site that stand. */
export function launchersUp(site) {
  const { units } = LAUNCH_SITES[indexOf(site)];
  let up = 0;
  for (let k = 0; k < units.length; k++) if (units[k][0] === 'launcher' && !site.units[k].back) up += 1;
  return up;
}
const indexOf = site => LAUNCH_SITES.findIndex(place => place.id === site.id);
export const storeUp = site => LAUNCH_SITES[indexOf(site)].units.every(([kind], k) => kind !== 'depot' || !site.units[k].back);
export const sitesUp = front => front.sites.reduce((sum, site) => sum + (launchersUp(site) > 0 ? 1 : 0), 0);
const unitAt = (place, k) => ({ x: place.x + place.units[k][1], z: place.z + place.units[k][2] });

/** A ledger that was saved, by this version of the game or another: what is still known of it is taken over, the rest is new. */
export function mendLedger(saved) {
  const front = newLedger(), number = (value, fallback) => (Number.isFinite(value) ? value : fallback);
  if (!saved || typeof saved !== 'object') return front;
  for (const key of ['hours', 'spareAt', 'supplyAt', 'repairAt', 'lost', 'outs']) front[key] = Math.max(0, number(saved[key], front[key]));
  front.spares = Math.min(WORLD.SPARES, Math.max(0, Math.round(number(saved.spares, front.spares))));
  front.sky.at = front.hours;
  front.sky.until = front.hours + WORLD.SKY_H[0];
  for (const site of front.sites) {
    const was = Array.isArray(saved.sites) ? saved.sites.find(one => one && one.id === site.id) : null;
    if (!was || !Array.isArray(was.units) || was.units.length !== site.units.length) continue;
    site.drones = Math.min(site.drones, Math.max(0, Math.round(number(was.drones, 0))));
    site.out = Boolean(was.out);
    site.units.forEach((unit, k) => {
      const old = was.units[k] || {};
      unit.hp = Math.min(unit.hp, Math.max(1, number(old.hp, unit.hp)));
      unit.missiles = Math.min(unit.missiles, Math.max(0, number(old.missiles, unit.missiles)));
      unit.back = Math.max(0, number(old.back, 0));
      unit.known = unit.known || Boolean(old.known);
    });
    site.out = launchersUp(site) === 0;
  }
  return front;
}
/** Fills the state for the world, with a ledger kept from before or a new one. */
export function setupFront(state, kept) {
  state.front = kept ? mendLedger(kept.front) : newLedger();
  for (const asset of state.assets) {
    asset.maxHp = WORLD.PLACE_HP;
    asset.hp = kept && Number.isFinite(kept.places[asset.id]) ? kept.places[asset.id] : WORLD.PLACE_HP;
  }
  if (kept) {
    state.heli.aam = Math.min(state.heli.aam, kept.store);
    state.store = kept.store - state.heli.aam;
  } else state.store = WORLD.STORE_FIRST;
  state.mission.objectives[0].text = nowLine(state);
  state.radarShare = radarShare(state);
}

// ---- a site's units ---------------------------------------------------------------------------------------------

const entOf = (state, id) => { for (let i = 0; i < state.ents.length; i++) if (state.ents[i].id === id) return state.ents[i]; return null; };
function putUnit(state, map, place, unit, k) {
  const kind = place.units[k][0], spot = unitAt(place, k);
  if (unit.back) {
    // what is left of it still stands there, burnt out
    const wreck = addEntity(state, kind, 'ground', spot.x, map.heightAt(spot.x, spot.z), spot.z, 0);
    Object.assign(wreck, { alive: false, hp: 0, burning: true, deadT: 99 });
    wreck.ai.mode = 'wreck';
    unit.ent = wreck.id;
    return;
  }
  const ent = spawnUnit(state, map, { kind, x: spot.x, z: spot.z, headingDeg: 340 + k * 13, known: unit.known });
  if (!ent) return;                                    // (air defence with the threats off)
  ent.hp = unit.hp;
  ent.missiles = unit.missiles;
  unit.ent = ent.id;
}
function takeAway(state, unit) {
  const at = state.ents.findIndex(ent => ent.id === unit.ent);
  if (at >= 0) state.ents.splice(at, 1);
  if (state.heli.targetId === unit.ent) state.heli.targetId = 0;
  unit.ent = 0;
}
/** What has become of the units in the field, written into the ledger. */
function note(state, place, site) {
  const front = state.front;
  for (let k = 0; k < site.units.length; k++) {
    const unit = site.units[k], ent = unit.ent ? entOf(state, unit.ent) : null;
    if (!ent) { unit.ent = 0; continue; }
    unit.known = unit.known || ent.known;
    if (ent.alive) {
      unit.hp = ent.hp;
      unit.missiles = ent.missiles;
      continue;
    }
    if (unit.back) continue;
    const kind = place.units[k][0];
    unit.back = front.hours + (REPLACED_H[kind] || WORLD.GUARD_H);
    if (kind !== 'depot') continue;
    // with the store goes what waited in it: what stands on the launchers is all there is
    site.drones = Math.min(site.drones, launchersUp(site));
    if (launchersUp(site)) radio(state, 'Control: the drone store at ' + place.name + ' is gone. They have only what is on the launchers.');
  }
  if (site.out || launchersUp(site)) return;
  site.out = true;
  front.outs += 1;
  front.raidT = Math.max(front.raidT, state.t + WORLD.RESPITE_S);
  state.events.push({ type: 'site', id: site.id, name: place.name });
  radio(state, 'Control: the launch site at ' + place.name + ' is out. Nothing will come from there for a while.');
}
/** Somebody is shooting at it, or it at us: it is not taken off the field. */
function isFought(state, unit) {
  for (const shot of state.shots) if (shot.owner === unit.ent || shot.target === unit.ent) return true;
  return false;
}
function rebuild(state, place, site) {
  const { front, heli } = state;
  for (let k = 0; k < site.units.length; k++) {
    const unit = site.units[k];
    if (!unit.back || unit.back > front.hours) continue;
    const spot = unitAt(place, k);
    if (away(heli, spot) < WORLD.UNSEEN_M) continue;
    takeAway(state, unit);
    Object.assign(unit, newUnit(place.units[k][0]), { known: unit.known });
    if (place.units[k][0] !== 'launcher' || !site.out) continue;
    site.out = false;
    site.drones = Math.max(site.drones, 1);
    radio(state, 'Control: they have a new launcher at ' + place.name + '. Drones will come from there again.');
  }
}
function tickSite(state, map, i, dh) {
  const { front, heli } = state, site = front.sites[i], place = LAUNCH_SITES[i], range = away(heli, place);
  note(state, place, site);
  rebuild(state, place, site);
  const most = launchersUp(site) * WORLD.DRONES;
  site.refill = storeUp(site) && site.drones < most ? site.refill + dh : 0;
  if (site.refill >= WORLD.REFILL_H) {
    site.refill = 0;
    site.drones += 1;
  }
  const awake = site.units.some(unit => unit.ent);
  if (range < WORLD.WAKE_M) {
    if (!awake && front.hours - site.leftAt > WORLD.RELOAD_H) site.units.forEach((unit, k) => { unit.missiles = GROUND[place.units[k][0]].missiles || 0; });
    // one unit at a time: the ground it stands on may have to be worked out first
    const k = site.units.findIndex((unit, at) => !unit.ent && !(state.options.threats === 'off' && !PEACEFUL.has(place.units[at][0])));
    if (k >= 0) putUnit(state, map, place, site.units[k], k);
  } else if (awake && range > WORLD.SLEEP_M && !site.units.some(unit => unit.ent && isFought(state, unit))) {
    for (const unit of site.units) if (unit.ent) takeAway(state, unit);
    site.leftAt = front.hours;
  }
}
const PEACEFUL = new Set(['launcher', 'depot']);

// ---- the raids --------------------------------------------------------------------------------------------------

function countRaiders(state) {
  let n = 0;
  for (let i = 0; i < state.ents.length; i++) if (state.ents[i].alive && isRaider(state.ents[i])) n += 1;
  return n;
}
/** One of the list, each as likely as weight(it) says; null when none has any. */
function draw(state, list, weight) {
  let sum = 0;
  for (const one of list) sum += weight(one);
  if (!(sum > 0)) return null;
  let left = nextRandom(state) * sum;
  for (const one of list) { left -= weight(one); if (left <= 0) return one; }
  return list[list.length - 1];
}
/** What a raid that starts at `from` goes for: something that stands, nearer rather than farther, and not always the same. */
function pickGoal(state, from) {
  const standing = state.assets.some(asset => asset.hp > 0);
  return draw(state, state.assets, asset => {
    const km = away(asset, from) / KM;
    if (km < WORLD.LEAST_KM || km > WORLD.MOST_KM || (standing && asset.hp <= 0)) return 0;
    const wanted = state.ents.some(ent => ent.alive && ent.goalAsset === asset.id);
    return (wanted ? 0.35 : 1) / km ** 1.5;
  });
}
const NOT_FAST = roll => (roll < 0.35 ? 'gerbera' : 'geran2');
function kindsOf(state, size) {
  const kinds = [];
  for (let i = 0; i < size; i++) {
    const armed = state.front.hours > WORLD.ARMED_AFTER_H && nextRandom(state) < 0.12;
    kinds.push(armed ? 'geran2armed' : NOT_FAST(nextRandom(state)));
  }
  if (kinds.every(kind => kind === 'gerbera')) kinds[0] = 'geran2';
  return kinds;
}
function sizeOf(state, standing) {
  const ramp = Math.min(1, 0.55 + 0.45 * state.t / WORLD.RAMP_S);
  return Math.max(2, Math.round((WORLD.SIZE + standing * WORLD.SIZE_MORE + nextRandom(state) * WORLD.SIZE_VARY) * ramp));
}
function raidFromSite(state, map, i, standing) {
  const front = state.front, site = front.sites[i], place = LAUNCH_SITES[i], goal = pickGoal(state, place);
  if (!goal) return false;
  const kinds = kindsOf(state, Math.min(site.drones, sizeOf(state, standing)));
  const group = addGroup(state, goal.name, kinds.length, false);
  // (Control has seen them take off and says so itself: raids in front.js, not the radar's first call)
  group.called = true;
  const raid = { site: i, goal: goal.id, kinds, nextT: state.t, alt: Math.round(between(state, ...WORLD.ALT_M)), aside: between(state, -WORLD.ASIDE_M, WORLD.ASIDE_M), group: group.id, up: 0 };
  front.raids.push(raid);
  const many = kinds.length === 2 ? 'two drones' : kinds.length === 1 ? 'one drone' : COUNT[kinds.length] + ' drones';
  radio(state, 'Control: ' + many + ' taking off at ' + place.name + ', for ' + goal.name + '.');
  launch(state, map, raid);
  return true;
}
const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
/** From the sea or the east, as in the missions: launched somewhere this map does not reach. */
function raidFromBeyond(state, map, standing) {
  const from = oneOf(state, Object.values(ENTRIES)), goal = pickGoal(state, from);
  if (!goal) return false;
  const jets = state.front.hours > WORLD.JETS_AFTER_H && nextRandom(state) < WORLD.JETS_SHARE;
  const kinds = jets ? ['geran3', 'geran3'] : kindsOf(state, sizeOf(state, standing));
  const whole = away(from, goal) / KM, near = Math.min(whole, WORLD.BEYOND_KM), share = near / whole;
  const start = { x: goal.x + (from.x - goal.x) * share, z: goal.z + (from.z - goal.z) * share };
  spawnWave(state, map, { kinds, from, goal: goal.id, alt: jets ? 2600 : between(state, ...WORLD.ALT_M), startKm: away(start, state.heli) > WORLD.BEYOND_CLEAR_M ? near : whole });
  return true;
}
/** The next drone of a raid leaves the next launcher that stands. With none left the rest of the raid stays down. */
function launch(state, map, raid) {
  const site = state.front.sites[raid.site], place = LAUNCH_SITES[raid.site], goal = goalPoint(state, raid.goal);
  const ready = [];
  for (let k = 0; k < place.units.length; k++) if (place.units[k][0] === 'launcher' && !site.units[k].back) ready.push(k);
  const group = state.groups.find(one => one.id === raid.group);
  if (!ready.length || site.drones <= 0) raid.kinds.length = 0;
  if (group) group.more = raid.kinds.length > 1;
  if (!raid.kinds.length) return;
  const spot = unitAt(place, ready[raid.up % ready.length]);
  const kind = raid.kinds.shift(), yaw = headingTo(spot.x, spot.z, goal.x, goal.z);
  const ent = spawnAir(state, map, state.options.threats === 'off' && kind === 'geran2armed' ? 'geran2' : kind, spot.x, spot.z, WORLD.LAUNCH_UP_M, yaw, raid.goal);
  ent.group = raid.group;
  ent.ai.alt = raid.alt + (raid.up % 3) * 15;
  ent.speed = WORLD.LAUNCH_MS;
  // out to one side of the straight line, each a little apart from the one before it
  const aside = raid.aside + ((raid.up % 3) - 1) * 260;
  ent.route.push({ x: (spot.x + goal.x) / 2 + Math.cos(yaw) * aside, z: (spot.z + goal.z) / 2 + Math.sin(yaw) * aside, alt: ent.ai.alt });
  site.drones -= 1;
  raid.up += 1;
  raid.nextT = state.t + WORLD.LAUNCH_EVERY_S;
}
function tickRaids(state, map) {
  const front = state.front, heli = state.heli;
  for (const raid of front.raids) if (raid.nextT <= state.t) launch(state, map, raid);
  front.raids = front.raids.filter(raid => raid.kinds.length > 0);
  const inAir = countRaiders(state);
  if (!inAir && !front.raids.length && !heli.landed && !map.isOccupied(heli.x, heli.z)) front.raidT = Math.min(front.raidT, state.t + WORLD.QUIET_S);
  const standing = sitesUp(front), all = front.sites.length;
  if (state.t < front.raidT || inAir >= WORLD.AIR_LEAST + standing * WORLD.AIR_MORE) return;
  const beyond = nextRandom(state) < 1 - (1 - WORLD.BEYOND) * standing / all && front.hours > 1;
  let gone = false;
  if (!beyond) {
    // the nearer a site is to the helicopter the likelier it is the next, so that what comes can be met
    const i = draw(state, front.sites.map((site, at) => at), at => {
      const site = front.sites[at];
      return site.drones > 0 && launchersUp(site) && !front.raids.some(raid => raid.site === at) ? (12 + away(heli, LAUNCH_SITES[at]) / KM) ** -2 : 0;
    });
    if (i !== null) gone = raidFromSite(state, map, i, standing);
  } else gone = raidFromBeyond(state, map, standing);
  const gap = (WORLD.GAP_S - standing * WORLD.GAP_LESS_S) * between(state, 1 - WORLD.GAP_VARY, 1 + WORLD.GAP_VARY);
  front.raidT = state.t + (gone ? gap : WORLD.QUIET_S / 2);
}
/** The guns round each place: every drone that comes near meets them once, and some do not get past. */
function tickGuns(state) {
  for (let i = 0; i < state.ents.length; i++) {
    const ent = state.ents[i];
    if (!ent.alive || !isRaider(ent) || !ent.goalAsset || ent.ai.guns) continue;
    const reach = WORLD.GUNS_M * Math.max(1, ent.speed / AIR.geran2.speedMs);
    if (Math.hypot(ent.x - ent.ai.gx, ent.z - ent.ai.gz) > reach) continue;
    ent.ai.guns = true;
    if (nextRandom(state) < WORLD.GUNS_SHARE) killEntity(state, ent, 'guns');
  }
}

// ---- our side ---------------------------------------------------------------------------------------------------

const upOf = (state, kind) => state.assets.reduce((sum, asset) => sum + (asset.kind === kind && asset.hp > 0 ? 1 : 0), 0);
const radarShare = state => Math.max(0.2, upOf(state, 'power') / 3);
export const repairHours = state => (upOf(state, 'bridge') ? WORLD.REPAIR_H : WORLD.REPAIR_NO_BRIDGE_H);
export const supplySize = state => Math.ceil(upOf(state, 'port') / 2);
function repair(state) {
  const front = state.front;
  let worst = null;
  for (const asset of state.assets) {
    if (asset.hp >= asset.maxHp || (asset.hp <= 0 && away(asset, state.heli) < WORLD.UNSEEN_M)) continue;
    // the bridge first, then what is hit worst
    if (!worst || asset.kind === 'bridge' || (worst.kind !== 'bridge' && asset.hp < worst.hp)) worst = asset;
  }
  if (!worst) { front.repairAt = 0; return; }
  if (!front.repairAt) { front.repairAt = front.hours + repairHours(state); return; }
  if (front.hours < front.repairAt) return;
  worst.hp += 1;
  front.repairAt = 0;
  if (worst.hp === 1) radio(state, 'Control: the crews have ' + worst.name + ' working again.');
}
function deliver(state) {
  const front = state.front;
  if (front.hours >= front.supplyAt) {
    front.supplyAt = front.hours + WORLD.SUPPLY_H;
    state.store = Math.max(state.store, Math.min(WORLD.STORE_MOST, state.store + supplySize(state)));
  }
  if (front.spares >= WORLD.SPARES) { front.spareAt = 0; return; }
  if (!front.spareAt) front.spareAt = front.hours + WORLD.SPARE_H;
  if (front.hours < front.spareAt) return;
  front.spares += 1;
  front.spareAt = 0;
  radio(state, 'Control: another helicopter has come in. We have ' + COUNT[front.spares] + ' in reserve.');
}
/** Nothing is kept for ever: old ruins are built up again out of sight, waves that are over are forgotten. */
function tidy(state) {
  const old = state.t - WORLD.RUINS_H * 3600 / WORLD.CLOCK;
  for (const kept of [state.ruins, state.felled]) {
    const at = kept.list.findIndex((one, i) => away(one, state.heli) > WORLD.UNSEEN_M && (one.t === undefined ? i === 0 && kept.list.length > 120 : one.t < old));
    if (at < 0) continue;
    kept.list.splice(at, 1);
    kept.mark += 1;
  }
  const raids = state.front.raids;
  if (state.groups.some(group => group.cleared)) state.groups = state.groups.filter(group => !group.cleared || raids.some(raid => raid.group === group.id));
  if (state.talk && state.talk.sight.length > 40) state.talk.sight.splice(0, 20);
}
const SKIES = [
  [4, 7, ['mist', 'fair']], [7, 17, ['fair', 'cold', 'fair', 'overcast']], [17, 20, ['golden', 'golden', 'overcast']], [20, 21.5, ['afterglow']], [21.5, 28, ['moonlit', 'moonlit', 'broken']],
];
/** Picks the next weather when the present one has lasted: one that suits the hour it will be. */
function turnSky(state) {
  const { sky, hours } = state.front;
  if (hours < sky.until) return;
  const hour = (state.hour + 20) % 24 + 4, fit = SKIES.find(([from, to]) => hour >= from && hour < to) || SKIES[0];
  sky.from = sky.to;
  sky.to = oneOf(state, fit[2]);
  sky.at = hours;
  sky.until = hours + between(state, ...WORLD.SKY_H);
}
/** How far the weather has turned from sky.from to sky.to, 0..1. */
export const skyShare = front => Math.min(1, Math.max(0, (front.hours - front.sky.at) / WORLD.BLEND_H));

// ---- losing a helicopter and getting another --------------------------------------------------------------------

function onOpenBase(state) {
  const base = state.heli.landed && state.heli.baseId ? baseById(state, state.heli.baseId) : null;
  return Boolean(base && base.closedUntil <= state.t);
}
function watchHeli(state, map) {
  const { front, heli } = state;
  if (front.down) return;
  const dry = heli.alive && heli.landed && heli.dryT > FLIGHT.NO_FUEL_END_S && !onOpenBase(state) && outOfReach(state, map);
  if (heli.alive && !dry) return;
  front.down = dry ? 'front' : 'heli';
  front.lost += 1;
  if (dry) radio(state, 'Control: you are down behind their lines. We will get you out. The helicopter is lost.', 'control', true);
  state.events.push({ type: 'down', reason: front.down });
}
/** The clock goes on by so many hours in which nobody flies: what was in the air is gone, everything else goes its way. */
function passHours(state, map, hours) {
  const front = state.front, steps = Math.ceil(hours / 0.25);
  state.ents = state.ents.filter(ent => ent.cls !== 'air');
  front.raids = [];
  for (const group of state.groups) group.more = false;
  for (let i = 0; i < steps; i++) {
    front.hours += hours / steps;
    for (let k = 0; k < front.sites.length; k++) tickSite(state, map, k, hours / steps);
    repair(state);
    deliver(state);
  }
  state.hour = (state.hour + hours) % 24;
  front.raidT = state.t + WORLD.QUIET_S;
}
/** Hours until there is a helicopter to give: 0 while one is in reserve. */
export const hoursToSpare = front => (front.spares > 0 ? 0 : Math.max(0.1, front.spareAt - front.hours));
/** A new helicopter at the nearest open base. With none in reserve the clock moves on to the next delivery first. */
export function newHelicopter(state, map) {
  const front = state.front, was = state.heli, base = nearestBase(state, was.x, was.z, true) || state.bases[0];
  state.events.length = 0;
  state.shots = state.shots.filter(shot => shot.target !== -1);
  state.tanker = null;
  front.down = '';
  const heli = state.heli = newHeli();
  Object.assign(heli, { x: base.x, z: base.z, y: base.y + HELI.GEAR_HEIGHT_M, yaw: base.headingDeg * Math.PI / 180, rotor: 1, baseId: base.id, autoTarget: was.autoTarget });
  if (front.spares <= 0) {
    if (!front.spareAt) front.spareAt = front.hours + WORLD.SPARE_H;
    passHours(state, map, hoursToSpare(front) + 0.01);
    state.events.length = 0;                   // (what was said in those hours nobody heard)
    radio(state, 'Control: we had to wait for a helicopter. This is the only one, take care of it.');
  } else radio(state, 'Control: you have a new helicopter at ' + base.name + '. ' + LEFT[Math.min(LEFT.length - 1, front.spares - 1)]);
  // Two may be on that very pad, or coming in to it: it makes room
  const { wing } = state;
  if (wing && (wing.mode === 'pad' || wing.mode === 'home') && away(wing, base) < WING.PAD_CLEAR_M) {
    Object.assign(wing, { mode: 'cover', busyT: 0 });
    wing.y = Math.max(wing.y, base.y + WING.CLEAR_UP_M);
  }
  front.spares -= 1;
  if (!front.spareAt) front.spareAt = front.hours + WORLD.SPARE_H;
  heli.aam = Math.min(LOAD.AAM, state.store);
  state.store -= heli.aam;
  if (state.talk) { state.talk.hp = heli.hp; state.talk.waiting = null; }
}
const LEFT = ['That was the last one in reserve.', 'One more is in reserve.', 'Two more are in reserve.'];

// ---- a step -----------------------------------------------------------------------------------------------------

/** One step of the world: the clocks every step, everything else once a second. */
export function stepFront(state, map, dt) {
  const front = state.front, dh = dt * WORLD.CLOCK / 3600;
  front.hours += dh;
  state.hour = (state.hour + dh - dt / 3600) % 24;          // (sim.js has counted the step itself already)
  front.tickT += dt;
  if (!state.heli.alive || state.heli.dryT > 0) watchHeli(state, map);
  if (front.tickT < WORLD.TICK_S) return;
  const passed = front.tickT * WORLD.CLOCK / 3600;
  front.tickT = 0;
  for (let i = 0; i < front.sites.length; i++) tickSite(state, map, i, passed);
  tickRaids(state, map);
  tickGuns(state);
  repair(state);
  deliver(state);
  turnSky(state);
  tidy(state);
  state.radarShare = radarShare(state);
  const goals = state.mission.defended;
  goals.length = 0;
  for (const ent of state.ents) if (ent.alive && ent.goalAsset && !goals.includes(ent.goalAsset)) goals.push(ent.goalAsset);
  state.mission.objectives[0].text = nowLine(state);
}
