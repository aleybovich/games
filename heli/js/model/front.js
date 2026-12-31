// The endless world: launch sites behind the front, the raids that take off from them, what is hit on our side and
// mended again, the helicopters there are. Pure.
//
// All of it that lasts is the ledger, state.front: a few numbers for each site. A site has units (state.ents) only
// while the helicopter is near; what happens to them is written back every second, so nothing is lost when the site
// goes back to numbers (front-units.js). What the sites hang on, the radars, the dumps and the lorries that bring
// everything, has rules of its own: front-supply.js; how they hit back, front-strikes.js and front-patrol.js. Two clocks: state.t is
// seconds of play, front.hours the hours of this world (WORLD.CLOCK times as fast), by which things are replaced and mended.
//
//   ports     each two standing bring an R-60 for the store every few hours; so do works (a rail yard, a factory), which a
//             region inland has in their place
//   power     each one standing keeps its city lit, and Control's radar seeing far
//   bridge    while it stands the repair crews are three times as fast
// A region without one of these is served as if it stood (of the ports: as if there were one).
import { AIR, FLIGHT, GROUND, HELI, LOAD, WING, WORLD } from './config.js';
import { BASES, DUMPS, ENTRIES, LAUNCH_SITES, RADARS } from './places.js';
import { newHeli } from './state.js';
import { baseById, nearestBase } from './flight.js';
import { outOfReach } from './tanker.js';
import { killEntity } from './weapons.js';
import { nextRandom } from './rng.js';
import { addGroup, between, goalPoint, headingTo, oneOf, radio, spawnAir, spawnWave } from './spawn.js';
import { RACK_UP_RAD, RAILS, onRack, railOf } from './unit-rig.js';
import { away, entOf, newUnit, note, replace, rile, standing, planned, unitAt, wakeOrSleep } from './front-units.js';
import { driveConvoys, newDump, newRadar, passConvoys, roomAt, tickConvoys, tickPosts } from './front-supply.js';
import { hasBridge, mendBase, newStrikes, passStrikes, tickStrikes } from './front-strikes.js';
import { newPatrol, passPatrol, tickPatrol } from './front-patrol.js';
import { adviceNow, newAdvice, tickAdvice } from './front-advice.js';
import { newDay, tickDay } from './front-day.js';
import { newBorder, tickBorder } from './front-border.js';
import { groundFor, showWar, tickWar } from './front-war.js';
import { tickTroops } from './front-field.js';
import { endFpv, newFpv, tickFpv } from './fpv.js';
import { mendPosts, passHunt } from './guard-hunt.js';
import { mendGuard, newGuard, passGuard, restGuard, stepGuard } from './guard.js';
import { nowLine } from './front-words.js';

const KM = 1000;
export const LEDGER_VERSION = 3;
const REPLACED_H = { launcher: WORLD.LAUNCHER_H, depot: WORLD.STORE_H, tor: WORLD.RADAR_GUARD_H, pantsir: WORLD.RADAR_GUARD_H };
const isRaider = ent => ent.cls === 'air' && !AIR[ent.kind].gunship && !AIR[ent.kind].fpv;

// ---- the ledger -------------------------------------------------------------------------------------------------

const newSite = place => ({ id: place.id, drones: planned(place, 'launcher') * WORLD.DRONES, nextAt: 0, leftAt: 0, out: false, units: place.units.map(([kind]) => newUnit(kind)) });

/**
 * A new world's ledger.
 *   hours      since the first morning. sites: in the order of places.js: { id, drones, nextAt (the hour the next lorries
 *              may leave for it), leftAt (when its units last went back to numbers), out (every launcher gone, and said
 *              so), units: front-units.js newUnit }. radars, dumps: the same, in their order, as front-supply.js has them
 *   convoys    on the road: { id, to (the number of the site), at (metres along the way), units: [{ kind, hp, ent, load
 *              (drones), part (the unit of the site it replaces, or -1), fell (where on the way it was destroyed) }],
 *              known, said, there (it has arrived) }. convoysMade: how many there have been
 *   raidT      state.t of the next raid. calmT: none before this (a site was just put out of action). raids: those still taking off: { site, goal, kinds, nextT, alt, aside, group, up }
 *   spares     helicopters left; spareAt, supplyAt, repairAt: the hours of the next delivery and repair
 *   sky        the weather: { from, to, at (the hour it began to turn), until }
 *   batteries, anger, strike, shut ...: front-strikes.js. patrol: front-patrol.js. advice: front-advice.js. border: front-border.js. guard: guard.js. day, word: front-day.js. ground, losses: front-war.js
 *   lost       helicopters lost. outs: times a site was put out of action. down: why the present one is lost, or ''
 */
export function newLedger() {
  return {
    v: LEDGER_VERSION, hours: 0, tickT: 0, sites: LAUNCH_SITES.map(newSite),
    radars: RADARS.map(place => newRadar(place, newUnit)), dumps: DUMPS.map(place => newDump(place, newUnit)), convoys: [], convoysMade: 0,
    raidT: WORLD.FIRST_RAID_S, calmT: 0, raids: [],
    spares: WORLD.SPARES, spareAt: 0, supplyAt: WORLD.SUPPLY_H, repairAt: 0, sky: { from: 'fair', to: 'fair', at: 0, until: WORLD.SKY_H[0] },
    ...newStrikes(), patrol: newPatrol(), advice: newAdvice(), border: newBorder(), fpv: newFpv(), guard: newGuard(), day: newDay(), word: null, ground: null, losses: [], lost: 0, outs: 0, down: '',
  };
}
const placeOf = site => LAUNCH_SITES.find(place => place.id === site.id);
/** The launchers of a site that stand. */
export const launchersUp = site => standing(placeOf(site), site, 'launcher');
export const storeUp = site => standing(placeOf(site), site, 'depot') > 0;
export const sitesUp = front => front.sites.reduce((sum, site) => sum + (launchersUp(site) > 0 ? 1 : 0), 0);
/** Sites something can take off from now: a launcher that stands, and a drone to put on it. */
export const sitesAtWork = front => front.sites.reduce((sum, site) => sum + (site.drones > 0 && launchersUp(site) > 0 ? 1 : 0), 0);

/** A ledger that was saved, by this version of the game or another: what is still known of it is taken over, the rest is new. */
export function mendLedger(saved) {
  const front = newLedger(), number = (value, fallback) => (Number.isFinite(value) ? value : fallback);
  if (!saved || typeof saved !== 'object') return front;
  for (const key of ['hours', 'spareAt', 'supplyAt', 'repairAt', 'lost', 'outs', 'anger']) front[key] = Math.max(0, number(saved[key], front[key]));
  front.spares = Math.min(WORLD.SPARES, Math.max(0, Math.round(number(saved.spares, front.spares))));
  front.guard = mendGuard(saved.guard, front.hours);
  front.sky.at = front.hours;
  front.sky.until = front.hours + WORLD.SKY_H[0];
  // (a save from before there were radars, dumps and more guards has the ones it knew; the rest is new. Lorries that were
  // on the road start again)
  const mendUnits = (holder, list) => {
    const was = Array.isArray(list) ? list.find(one => one && one.id === holder.id) : null;
    if (!was || !Array.isArray(was.units) || was.units.length > holder.units.length) return null;
    was.units.forEach((old, k) => {
      const unit = holder.units[k];
      if (!old) return;
      unit.hp = Math.min(unit.hp, Math.max(1, number(old.hp, unit.hp)));
      unit.missiles = Math.min(unit.missiles, Math.max(0, number(old.missiles, unit.missiles)));
      unit.back = Math.max(0, number(old.back, 0));
      unit.sent = unit.back && old.sent === 2 ? 2 : 0;
      unit.known = unit.known || Boolean(old.known);
    });
    return was;
  };
  for (const site of front.sites) {
    const was = mendUnits(site, saved.sites);
    if (was) site.drones = Math.min(site.drones, Math.max(0, Math.round(number(was.drones, 0))));
    site.out = launchersUp(site) === 0;
  }
  for (const radar of front.radars) mendUnits(radar, saved.radars);
  front.dumps.forEach((dump, i) => { mendUnits(dump, saved.dumps); dump.out = !standing(DUMPS[i], dump, 'depot'); });
  for (const battery of front.batteries) mendUnits(battery, saved.batteries);
  // (what the war has not been told yet)
  if (Array.isArray(saved.losses)) front.losses = saved.losses.filter(one => one && typeof one.kind === 'string' && Number.isFinite(one.x) && Number.isFinite(one.z)).map(({ kind, x, z }) => ({ kind, x, z }));
  const { shut } = saved;
  if (shut && BASES.some(base => base.id === shut.base && base.kind === 'farp') && shut.left > 0 && shut.left <= WORLD.SHUT_H) front.shut = { base: shut.base, by: shut.by === 'guns' ? 'guns' : 'drones', left: shut.left, at: front.hours };
  return front;
}
/** Fills the state for the world, with a ledger kept from before or a new one. */
export function setupFront(state, map, kept, ground = null) {
  state.front = kept ? mendLedger(kept.front) : newLedger();
  state.front.ground = map.layers ? groundFor(state.seed, ground, kept && kept.front.ground) : null;
  showWar(map, state);
  for (const asset of state.assets) {
    asset.maxHp = WORLD.PLACE_HP;
    asset.hp = kept && Number.isFinite(kept.places[asset.id]) ? kept.places[asset.id] : WORLD.PLACE_HP;
  }
  if (kept) {
    state.heli.aam = Math.min(state.heli.aam, kept.store);
    state.store = kept.store - state.heli.aam;
  } else state.store = WORLD.STORE_FIRST;
  mendBase(state);
  state.mission.objectives[0].text = nowLine(state, adviceNow(state));
  state.radarShare = radarShare(state);
}

// ---- a site -----------------------------------------------------------------------------------------------------

/** What of a site has been destroyed since the last look. */
function noteSite(state, place, site) {
  const front = state.front;
  note(state, place, site, (k, kind) => {
    Object.assign(site.units[k], { back: front.hours + (REPLACED_H[kind] || WORLD.GUARD_H), sent: 0 });
    rile(front, kind, place);
    if (kind !== 'depot') return;
    // with the store goes what waited in it: what stands on the launchers is all there is
    site.drones = Math.min(site.drones, launchersUp(site));
    for (const ent of launchersAwake(state, place, site)) ent.load = -1;       // (fillRacks shares them out anew)
    if (launchersUp(site)) radio(state, 'Control: the drone store at ' + place.name + ' is gone. They have only what is on the launchers.');
  });
  if (site.out || launchersUp(site)) return;
  site.out = true;
  front.outs += 1;
  front.calmT = state.t + WORLD.RESPITE_S;
  front.raidT = Math.max(front.raidT, front.calmT);
  state.events.push({ type: 'site', id: site.id, name: place.name });
  radio(state, 'Control: the launch site at ' + place.name + ' is out. Nothing will come from there until lorries bring a new launcher.');
}
/** What lorries have brought to replace something is set up once nobody sees it. */
function rebuild(state, place, site) {
  for (let k = 0; k < site.units.length; k++) {
    if (!site.units[k].back || site.units[k].sent !== 2 || away(state.heli, unitAt(place, k)) < WORLD.UNSEEN_M) continue;
    replace(state, place, site, k);
    if (place.units[k][0] !== 'launcher' || !site.out) continue;
    site.out = false;
    site.drones = Math.max(site.drones, 1);
    radio(state, 'Control: they have a new launcher at ' + place.name + '. Drones will come from there again.');
  }
}
function tickSite(state, map, i) {
  const site = state.front.sites[i], place = LAUNCH_SITES[i];
  noteSite(state, place, site);
  rebuild(state, place, site);
  site.drones = Math.min(site.drones, Math.max(1, roomAt(state.front, i, false)));
  wakeOrSleep(state, map, place, site);
  fillRacks(state, place, site);
}
/** The launchers of a site that are in the field, in their order. */
function launchersAwake(state, place, site) {
  const list = [];
  for (let k = 0; k < place.units.length; k++) {
    const ent = place.units[k][0] === 'launcher' && !site.units[k].back && site.units[k].ent ? entOf(state, site.units[k].ent) : null;
    if (ent && ent.alive) list.push(ent);
  }
  return list;
}
/** The site's drones stand on its launchers' racks, shared out evenly. With the helicopter near only what takes off changes anything: nothing comes or goes before its eyes. */
function fillRacks(state, place, site) {
  const list = launchersAwake(state, place, site), far = away(state.heli, place) > WORLD.RACK_FAR_M;
  if (!far && list.every(ent => ent.load >= 0)) return;
  list.forEach((ent, i) => { ent.load = Math.min(RAILS.length, Math.max(0, Math.floor((site.drones + list.length - 1 - i) / list.length))); });
}

// ---- the raids --------------------------------------------------------------------------------------------------

function countRaiders(state) {
  let n = 0;
  for (let i = 0; i < state.ents.length; i++) if (state.ents[i].alive && isRaider(state.ents[i]) && state.ents[i].kind !== 'orlan' && state.ents[i].kind !== 'lancet') n += 1;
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
    const armed = state.options.threats === 'real' && state.front.hours > WORLD.ARMED_AFTER_H && nextRandom(state) < 0.12;
    kinds.push(armed ? 'geran2armed' : NOT_FAST(nextRandom(state)));
  }
  if (kinds.every(kind => kind === 'gerbera')) kinds[0] = 'geran2';
  return kinds;
}
/** They come at night above all: { gap, air } for this hour. */
export const paceAt = hour => (hour >= WORLD.NIGHT_H[0] || hour < WORLD.NIGHT_H[1] ? WORLD.NIGHT : WORLD.DAY);
const paceOf = state => WORLD.PACE[state.options.raids] || WORLD.PACE.normal;
function sizeOf(state, standing) {
  const ramp = Math.min(1, 0.55 + 0.45 * state.t / WORLD.RAMP_S);
  return Math.max(2, Math.round((WORLD.SIZE + standing * WORLD.SIZE_MORE + nextRandom(state) * WORLD.SIZE_VARY) * ramp * paceOf(state).size));
}
function raidFromSite(state, map, i, standing) {
  const goal = pickGoal(state, LAUNCH_SITES[i]);
  return goal ? sendRaid(state, map, i, goal, goal.id, Math.min(state.front.sites[i].drones, sizeOf(state, standing))) : false;
}
/** How high a raid flies: low under the radar, or now and then over the reach of the gun trucks. */
const heightOf = state => Math.round(between(state, ...(nextRandom(state) < WORLD.HIGH_SHARE ? WORLD.HIGH_ALT_M : WORLD.ALT_M)));
/** Drones from a site to a place of ours, whose goal id is goalId. */
function sendRaid(state, map, i, goal, goalId, size) {
  const front = state.front, place = LAUNCH_SITES[i], kinds = kindsOf(state, size);
  const group = addGroup(state, goal.name, kinds.length, false);
  // (Control has seen them take off and says so itself: raids in front.js, not the radar's first call)
  group.called = true;
  const raid = { site: i, goal: goalId, kinds, nextT: state.t, alt: heightOf(state), aside: between(state, -WORLD.ASIDE_M, WORLD.ASIDE_M), group: group.id, up: 0 };
  front.raids.push(raid);
  const many = kinds.length === 2 ? 'two drones' : kinds.length === 1 ? 'one drone' : (COUNT[kinds.length] || kinds.length) + ' drones';
  radio(state, 'Control: ' + many + ' taking off at ' + place.name + ', for ' + goal.name + (raid.alt >= WORLD.HIGH_ALT_M[0] ? `. They climb high, to ${hundreds(raid.alt)} metres: start climbing now.` : '.'));
  launch(state, map, raid);
  return true;
}
const hundreds = metres => Math.round(metres / 100) * 100;
const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
/** From the sea or the east, as in the missions: launched somewhere this map does not reach. */
function raidFromBeyond(state, map, standing) {
  const from = oneOf(state, Object.values(ENTRIES)), goal = pickGoal(state, from);
  if (!goal) return false;
  const jets = state.front.hours > WORLD.JETS_AFTER_H && nextRandom(state) < paceOf(state).jets;
  const kinds = jets ? ['geran3', 'geran3'] : kindsOf(state, sizeOf(state, standing));
  const whole = away(from, goal) / KM, near = Math.min(whole, WORLD.BEYOND_KM), share = near / whole;
  const start = { x: goal.x + (from.x - goal.x) * share, z: goal.z + (from.z - goal.z) * share };
  const alt = jets ? 2600 : heightOf(state), high = !jets && alt >= WORLD.HIGH_ALT_M[0];
  const group = spawnWave(state, map, { kinds, from, goal: goal.id, alt, altM: jets ? null : [alt, alt], startKm: away(start, state.heli) > WORLD.BEYOND_CLEAR_M ? near : whole });
  if (high) {
    group.called = true;
    radio(state, `Control: drones are coming in high from outside your map, for ${goal.name}, at ${hundreds(alt)} metres: start climbing now.`);
  }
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
  // (the next launcher in turn, but rather one that has something on its rack)
  const awake = launchersAwake(state, place, site), k = ready[raid.up % ready.length];
  const from = awake.find(ent => ent.id === site.units[k].ent && onRack(ent)) || awake.find(onRack) || awake[0] || null, spot = from || unitAt(place, k);
  // (what stands on a rack is a Geran: the decoys go last while somebody is near enough to see)
  const next = from && away(state.heli, place) < WORLD.RACK_FAR_M ? Math.max(0, raid.kinds.findIndex(one => one !== 'gerbera')) : 0;
  const [kind] = raid.kinds.splice(next, 1), yaw = headingTo(spot.x, spot.z, goal.x, goal.z);
  const ent = spawnAir(state, map, state.options.threats === 'off' && kind === 'geran2armed' ? 'geran2' : kind, spot.x, spot.z, WORLD.LAUNCH_UP_M, yaw, raid.goal);
  ent.group = raid.group;
  ent.ai.alt = raid.alt + (raid.up % 3) * 15;
  ent.speed = WORLD.LAUNCH_MS;
  if (from) {
    // straight off the rack, the topmost first (air-ai.js: offTheRack)
    railOf(from, onRack(from) - 1, ent);
    Object.assign(ent, { yaw: from.yaw, pitch: RACK_UP_RAD, speed: WORLD.RACK_SLOW_MS });
    ent.ai.rack = true;
    if (from.load > 0) from.load -= 1;
  }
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
  const standing = sitesAtWork(front), all = front.sites.length, pace = paceOf(state), now = paceAt(state.hour), slow = pace.gap * now.gap, quiet = WORLD.QUIET_S * slow + (all - standing) * WORLD.QUIET_MORE_S;
  if (!inAir && !front.raids.length && !heli.landed && !map.isOccupied(heli.x, heli.z)) front.raidT = Math.min(front.raidT, Math.max(state.t + quiet, front.calmT));
  if (state.t < front.raidT || inAir >= WORLD.AIR_LEAST + standing * WORLD.AIR_MORE * pace.air * now.air) return;
  const beyond = nextRandom(state) < 1 - (1 - pace.beyond) * standing / all && front.hours > 1;
  let gone = false;
  if (!beyond) {
    // the nearer a site is to the helicopter the likelier it is the next, so that what comes can be met
    const i = draw(state, front.sites.map((site, at) => at), at => {
      const site = front.sites[at];
      return site.drones > 0 && launchersUp(site) && !front.raids.some(raid => raid.site === at) ? (12 + away(heli, LAUNCH_SITES[at]) / KM) ** -2 : 0;
    });
    if (i !== null) gone = raidFromSite(state, map, i, standing);
  } else gone = raidFromBeyond(state, map, standing);
  const gap = slow * (WORLD.GAP_S - standing * WORLD.GAP_LESS_S) * between(state, 1 - WORLD.GAP_VARY, 1 + WORLD.GAP_VARY);
  front.raidT = state.t + (gone ? gap : WORLD.QUIET_S / 2);
}
/** The guns round a base of ours that drones go for: every one that comes near meets them once, and some do not get past. (Round the places: guard.js.) */
function tickGuns(state) {
  for (let i = 0; i < state.ents.length; i++) {
    const ent = state.ents[i];
    if (!ent.alive || !isRaider(ent) || !ent.goalAsset.startsWith('base:') || ent.ai.guns) continue;
    const reach = WORLD.GUNS_M * Math.max(1, ent.speed / AIR.geran2.speedMs);
    if (Math.hypot(ent.x - ent.ai.gx, ent.z - ent.ai.gz) > reach) continue;
    ent.ai.guns = true;
    if (nextRandom(state) < WORLD.GUNS_SHARE) killEntity(state, ent, 'guns');
  }
}

// ---- our side ---------------------------------------------------------------------------------------------------

const oursOf = (state, ...kinds) => state.assets.filter(asset => kinds.includes(asset.kind));
const upOf = assets => assets.filter(asset => asset.hp > 0).length;
function radarShare(state) {
  const plants = oursOf(state, 'power');
  return plants.length ? Math.max(0.2, upOf(plants) / plants.length) : 1;
}
export const repairHours = state => (hasBridge(state) ? WORLD.REPAIR_H : WORLD.REPAIR_NO_BRIDGE_H);
export function supplySize(state) {
  const gates = oursOf(state, 'port', 'works');
  return gates.length ? Math.ceil(upOf(gates) / 2) : 1;
}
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
/** The enemy's side of the ledger, once a second. */
function tickLedger(state, map) {
  tickPosts(state, map);
  for (let i = 0; i < state.front.sites.length; i++) tickSite(state, map, i);
  tickConvoys(state, map);
}
/** The clock goes on by so many hours in which nobody flies: what was in the air is gone, everything else goes its way. */
function passHours(state, map, hours) {
  const front = state.front, steps = Math.ceil(hours / 0.25);
  state.ents = state.ents.filter(ent => ent.cls !== 'air');
  front.raids = [];
  passPatrol(front);
  passGuard(front);
  passHunt(state);
  endFpv(state);
  for (const group of state.groups) group.more = false;
  for (let i = 0; i < steps; i++) {
    front.hours += hours / steps;
    passConvoys(front, hours / steps);
    passStrikes(state, hours / steps);
    mendPosts(state);
    restGuard(front, hours / steps);
    tickLedger(state, map);
    tickWar(state, map, hours / steps, true);
    repair(state);
    deliver(state);
    tickDay(state, true);
  }
  state.hour = (state.hour + hours) % 24;
  front.raidT = state.t + WORLD.QUIET_S;
}
/** Hours until there is a helicopter to give: 0 while one is in reserve. */
export const hoursToSpare = front => (front.spares > 0 ? 0 : Math.max(0.1, front.spareAt - front.hours));
/** A new helicopter at the nearest open base. With none in reserve the clock moves on to the next delivery first. */
export function newHelicopter(state, map) {
  const front = state.front, was = state.heli, aimed = front.strike ? front.strike.base : '';
  // (not where shells or drones are about to come down)
  const base = nearestBase({ ...state, bases: state.bases.filter(one => one.id !== aimed) }, was.x, was.z, true) || state.bases[0];
  state.events.length = 0;
  state.shots = state.shots.filter(shot => shot.target !== -1);
  state.tanker = null;
  state.crew = null;
  endFpv(state);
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
  driveConvoys(state, dt);
  stepGuard(state, map, dt);
  if (front.tickT < WORLD.TICK_S) return;
  const passed = front.tickT * WORLD.CLOCK / 3600;
  front.tickT = 0;
  tickLedger(state, map);
  tickWar(state, map, passed);
  tickTroops(state, map);
  tickStrikes(state, map, (i, base, size) => sendRaid(state, map, i, base, 'base:' + base.id, size));
  tickRaids(state, map);
  tickPatrol(state, map);
  tickBorder(state, map);
  tickFpv(state, map, WORLD.TICK_S);
  tickGuns(state);
  tickAdvice(state, map);
  repair(state);
  deliver(state);
  tickDay(state);
  turnSky(state);
  tidy(state);
  state.radarShare = radarShare(state);
  const goals = state.mission.defended;
  goals.length = 0;
  for (const ent of state.ents) if (ent.alive && ent.goalAsset && !ent.goalAsset.startsWith('guard:') && !goals.includes(ent.goalAsset)) goals.push(ent.goalAsset);
  state.mission.objectives[0].text = nowLine(state, adviceNow(state));
}
