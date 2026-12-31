// What the screens say about the endless world: the line of what goes on now, a site in a few words, and where things
// stand. Pure: it reads the state and changes nothing.
import { isLost } from './front-war.js';
import { WORDS } from './words.js';
import { isHunted } from './fpv.js';
import { GUARDS } from './guard-posts.js';
import { AIR, WORLD } from './config.js';
import { nearestBase } from './flight.js';
import { ASSETS, BASES, BATTERIES, DUMPS, LAUNCH_SITES, RADARS } from './places.js';
import { away, planned, standing } from './front-units.js';
import { gunsUp, hasBridge, isPlotted } from './front-strikes.js';
import { gunshipsNear } from './front-patrol.js';
import { alsoRound, arrivesIn, cargoOf, convoyAt, dumpOf, isOnRoad, launcherIn, sitesOf, stacksUp, stopIt } from './front-supply.js';

const NEAR_SITE_M = 13000, NEAR_CONVOY_M = 7000;
export const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** What stands of a site: { launchers, launchersAll, store, drones, guards: [names Control knows of], back (hours until a lorry can bring the next launcher, or 0), sent (it is on the road), there (it has arrived, and is set up when nobody looks) }. */
export function siteFacts(front, i) {
  const site = front.sites[i], { units } = LAUNCH_SITES[i], facts = { launchers: 0, launchersAll: 0, store: false, drones: site.drones, guards: [], back: 0, sent: false, there: false };
  units.forEach(([kind], k) => {
    const unit = site.units[k];
    if (kind === 'launcher') {
      facts.launchersAll += 1;
      if (!unit.back) facts.launchers += 1;
      else if (unit.sent) { facts.sent = true; facts.there = facts.there || unit.sent === 2; }
    } else if (kind === 'depot') facts.store = !unit.back;
    else if (unit.known && !unit.back) facts.guards.push(kind);
  });
  if (!facts.launchers) facts.back = launcherIn(front, i);
  return facts;
}
/** The guards of a radar or a dump that Control knows of: [kinds]. */
const guardsOf = (place, holder) => place.units.map(([kind], k) => (holder.units[k].known && !holder.units[k].back ? kind : '')).filter(kind => kind && kind !== 'radar' && kind !== 'depot');
const backIn = (front, place, holder, kind) => Math.max(0, Math.min(...holder.units.map((unit, k) => (place.units[k][0] === kind && unit.back ? unit.back - front.hours : Infinity))));
/** A radar: { up, guards, back (hours until there is a new one), note: what it does, or what its loss has done }. */
export function radarFacts(front, i) {
  const place = RADARS[i], holder = front.radars[i], up = standing(place, holder, 'radar') > 0, back = up ? 0 : backIn(front, place, holder, 'radar');
  return {
    up, guards: guardsOf(place, holder), back,
    note: up ? `Without it the air defence of its area sees you late${alsoRound(place)}.`
      : `The air defence of its area sees you late now${alsoRound(place)}. A new radar comes in ${playTime(back)} of play.`,
  };
}
/** An ammunition dump: { stacks, stacksAll, out, guards, back, feeds, note }. */
export function dumpFacts(front, i) {
  const place = DUMPS[i], holder = front.dumps[i], stacks = stacksUp(front, i), back = stacks ? 0 : backIn(front, place, holder, 'depot');
  return {
    stacks, stacksAll: planned(place, 'depot'), out: !stacks, guards: guardsOf(place, holder), back, feeds: sitesOf(place),
    note: stacks ? 'Lorries take drones and new launchers from here to its sites. Without it they get nothing, and run dry.'
      : `Its sites get nothing now, and run dry. It is filled again in ${playTime(back)} of play.`,
  };
}
/** A battery of howitzers: { guns, gunsAll, guards, back, base: the name of the one it shells, note }. */
export function batteryFacts(front, b) {
  const place = BATTERIES[b], holder = front.batteries[b], guns = gunsUp(front, b), back = guns ? 0 : backIn(front, place, holder, 'artillery');
  const base = BASES.find(one => one.id === place.shells).name;
  return {
    guns, gunsAll: planned(place, 'artillery'), guards: guardsOf(place, holder).filter(kind => kind !== 'artillery'), back, base,
    note: guns ? `Its howitzers reach ${base} and can close it. Destroy all of them, and no shells fall there for a long time.` : `It is silent: no shells on ${base}. New howitzers come in ${playTime(back)} of play.`,
  };
}
/** What hit a closed base of ours, how long it takes and where to go instead; '' for one that is open. */
export function shutNote(state, base) {
  const { shut, ground } = state.front, other = nearestBase(state, base.x, base.z, true);
  if (isLost(ground, base.id)) return 'The front has gone past it. It opens again some hours after our side has driven them back.' + (other ? ` The nearest open one is ${other.name}.` : '');
  if (!shut || shut.base !== base.id) return '';
  return `${shut.by === 'guns' ? 'Shelled by howitzers' : 'Hit by drones'}: no fuel or weapons here until it is mended.`
    + (hasBridge(state) ? '' : ' With the bridge down that takes longer.') + (other ? ` The nearest open one is ${other.name}.` : '');
}
/** What a convoy carries, in words: "8 drones and a new launcher". */
export function cargoWords(cargo) {
  const list = [];
  if (cargo.launchers) list.push(cargo.launchers === 1 ? 'a new launcher' : `${cargo.launchers} new launchers`);
  if (cargo.store) list.push('a new store');
  if (cargo.guards) list.push('new guards');
  if (cargo.drones) list.push(count(cargo.drones, 'drone'));
  return list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0] || 'nothing any more';
}
/** A convoy on the road: { cargo, to, time (seconds of play until it is there), note }. */
export function convoyFacts(front, convoy) {
  const cargo = cargoOf(convoy), to = LAUNCH_SITES[convoy.to].name;
  return {
    cargo, to, time: arrivesIn(convoy),
    note: convoy.there ? 'It has arrived and is empty.' : cargo.launchers ? stopIt(front, convoy.to) : `Stop it, and ${to} has to do with what it has.`,
  };
}
/** Who feeds a launch site: "West dump", or "West dump, gone". */
export const feederOf = (front, i) => DUMPS[dumpOf(i)].name + (stacksUp(front, dumpOf(i)) ? '' : ', destroyed');
const behind = place => `${place.km} km behind the front`;
function siteLine(front, i) {
  const place = LAUNCH_SITES[i], facts = siteFacts(front, i);
  if (!facts.launchers) return facts.store ? `${place.name}: the launchers are gone, the store still stands` : '';
  return `${place.name}: ${count(facts.launchers, 'launcher')} left` + (!facts.store ? ', the store is gone' : facts.drones ? ', and the store' : ', but no drones in the store');
}
/** A radar, a dump or lorries near the helicopter, nearest first, when nearer than `least`: what it is, or ''. */
function postLine(state, least) {
  const { front, heli } = state;
  let line = '';
  RADARS.forEach((place, i) => {
    const range = away(place, heli);
    if (range < least && radarFacts(front, i).up) { least = range; line = `${place.name}: it still stands`; }
  });
  DUMPS.forEach((place, i) => {
    const range = away(place, heli), stacks = stacksUp(front, i);
    if (range < least && stacks) { least = range; line = `${place.name}: ${count(stacks, 'stack')} left`; }
  });
  BATTERIES.forEach((place, b) => {
    const range = away(place, heli), guns = gunsUp(front, b);
    if (range < least && guns && isPlotted(front, b)) { least = range; line = `${place.name}: ${count(guns, 'howitzer')} left`; }
  });
  for (const convoy of front.convoys) {
    const range = away(convoyAt(convoy, spot), heli);
    if (convoy.there || !convoy.known || range > Math.min(least, NEAR_CONVOY_M)) continue;
    const { lorries } = cargoOf(convoy);
    if (lorries) { least = range; line = `${count(lorries, 'lorry', 'lorries')} on the road to ${LAUNCH_SITES[convoy.to].name}, ${Math.max(1, Math.round(range / 1000))} km from you`; }
  }
  return line;
}
const spot = { x: 0, z: 0 };
const to = { way: [] };
/** Who is on the way to what, the ones that get there first in front: "5 drones on the way to Odesa port, 2 to Ochakiv harbour". */
function raidLine(state) {
  const way = to.way;
  way.length = 0;
  for (const ent of state.ents) {
    if (!ent.alive || !ent.seen || ent.cls !== 'air' || !ent.goalAsset) continue;
    const time = Math.hypot(ent.x - ent.ai.gx, ent.z - ent.ai.gz) / AIR[ent.kind].speedMs;
    let row = way.find(one => one.id === ent.goalAsset);
    if (!row) way.push(row = { id: ent.goalAsset, n: 0, time });
    row.n += 1;
    row.time = Math.min(row.time, time);
  }
  if (!way.length) return '';
  way.sort((a, b) => a.time - b.time);
  const nameOf = id => ([...ASSETS, ...BASES, ...GUARDS].find(one => one.id === id || 'base:' + one.id === id || 'guard:' + one.id === id) || { name: WORDS.home }).name;
  return `${count(way[0].n, 'drone')} on the way to ${nameOf(way[0].id)}` + (way[1] ? `, ${way[1].n} to ${nameOf(way[1].id)}` : '');
}
/** What goes on now, or with nothing going on where there is something to do: what Control suggests (front-advice.js), or the nearest launch site. */
export function nowLine(state, advice = null) {
  const { front, heli } = state, hunters = gunshipsNear(state);
  if (isHunted(state)) return 'Small drones are hunting here: lift off!';
  if (hunters && hunters.km < 14) return `${hunters.n === 1 ? 'A Ka-52 gunship' : 'Two Ka-52 gunships'}, ${hunters.km} km from you`;
  let near = -1, least = Infinity, standing = -1, leastStanding = Infinity;
  for (let i = 0; i < LAUNCH_SITES.length; i++) {
    const range = Math.hypot(LAUNCH_SITES[i].x - heli.x, LAUNCH_SITES[i].z - heli.z), up = siteFacts(front, i).launchers > 0;
    if (range < least) { least = range; near = i; }
    if (up && range < leastStanding) { leastStanding = range; standing = i; }
  }
  const beside = postLine(state, Math.min(least, NEAR_SITE_M)), here = beside || (least < NEAR_SITE_M ? siteLine(front, near) : '');
  if (here) return here;
  if (front.strike && front.strike.kind === 'guns') return `Howitzers are aiming at ${BASES.find(base => base.id === front.strike.base).name}`;
  const raid = raidLine(state);
  if (raid) return raid;
  if (advice) return `Quiet. Control suggests: ${advice.name}, ${Math.max(1, Math.round(away(advice, heli) / 1000))} km from you`;
  if (standing < 0) return 'Quiet. Every launch site is out, but more can come from beyond the map';
  const place = LAUNCH_SITES[standing];
  return `Quiet. Launch site at ${place.name}: ${count(siteFacts(front, standing).launchers, 'launcher')}, ${behind(place)}`;
}
/** The day and the time in the world: "Day 2, 14:20". */
export function whenLine(front, hour) {
  const minutes = Math.floor(hour * 60), m = minutes % 60;
  return `Day ${Math.floor((WORLD.FIRST_HOUR + front.hours) / 24) + 1}, ${Math.floor(minutes / 60)}:${m < 10 ? '0' : ''}${m}`;
}
/** Hours of the world as the time of play they take: "about 20 minutes", "about 3 hours". */
export function playTime(hours) {
  const minutes = Math.max(1, Math.round(hours * 60 / WORLD.CLOCK));
  if (minutes >= 100) return `about ${Math.round(minutes / 60)} hours`;
  return `about ${minutes === 1 ? 'a minute' : minutes + ' minutes'}`;
}
/** Where things stand, for the pause menu and Continue: [[name, value, bad]]. */
export function standLines(state) {
  const { front } = state, up = front.sites.filter((site, i) => siteFacts(front, i).launchers > 0).length;
  const known = front.convoys.filter(isOnRoad).length;
  const plotted = BATTERIES.map((place, b) => b).filter(b => isPlotted(front, b)), shut = front.shut ? state.bases.find(base => base.id === front.shut.base) : null;
  const lost = state.assets.filter(asset => asset.hp <= 0), hit = state.assets.filter(asset => asset.hp > 0 && asset.hp < asset.maxHp);
  const rows = [
    ['Launch sites working', `${up} of ${front.sites.length}`, false],
    ['Their radars standing', `${front.radars.filter((radar, i) => standing(RADARS[i], radar, 'radar')).length} of ${RADARS.length}`, false],
    ['Their dumps standing', `${front.dumps.filter((dump, i) => stacksUp(front, i)).length} of ${DUMPS.length}`, false],
    ['Convoys we know of', String(known), false],
    ...(plotted.length ? [['Their batteries, of those we know', `${plotted.filter(b => gunsUp(front, b)).length} of ${plotted.length}`, false]] : []),
    ['Our places standing', `${state.assets.length - lost.length} of ${state.assets.length}`, lost.length > 0],
  ];
  if (shut) rows.push(['Base closed', `${shut.name}, open in ${playTime((shut.closedUntil - state.t) * WORLD.CLOCK / 3600)}`, true]);
  if (lost.length) rows.push(['Destroyed, being rebuilt', lost.map(asset => asset.name).join(', '), true]);
  if (hit.length) rows.push(['Hit', hit.map(asset => asset.name).join(', '), false]);
  rows.push(['Helicopters in reserve', String(front.spares), front.spares === 0], ['R-60 missiles in store', String(state.store), state.store < 4]);
  return rows;
}
