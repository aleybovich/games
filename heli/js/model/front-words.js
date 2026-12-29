// What the screens say about the endless world: the line of what goes on now, a site in a few words, and where things
// stand. Pure: it reads the state and changes nothing.
import { AIR, WORLD } from './config.js';
import { ASSETS, LAUNCH_SITES } from './places.js';

const NEAR_SITE_M = 13000;
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** What stands of a site: { launchers, launchersAll, store, drones, guards: [names Control knows of], back (hours until the next launcher, or 0) }. */
export function siteFacts(front, i) {
  const site = front.sites[i], { units } = LAUNCH_SITES[i], facts = { launchers: 0, launchersAll: 0, store: false, drones: site.drones, guards: [], back: 0 };
  units.forEach(([kind], k) => {
    const unit = site.units[k];
    if (kind === 'launcher') {
      facts.launchersAll += 1;
      if (!unit.back) facts.launchers += 1;
      else facts.back = facts.back ? Math.min(facts.back, unit.back - front.hours) : unit.back - front.hours;
    } else if (kind === 'depot') facts.store = !unit.back;
    else if (unit.known && !unit.back) facts.guards.push(kind);
  });
  facts.back = facts.launchers ? 0 : Math.max(0, facts.back);
  return facts;
}
const behind = place => `${place.km} km behind the front`;
function siteLine(front, i) {
  const place = LAUNCH_SITES[i], facts = siteFacts(front, i);
  if (!facts.launchers) return facts.store ? `${place.name}: the launchers are gone, the store still stands` : '';
  return `${place.name}: ${count(facts.launchers, 'launcher')} left` + (facts.store ? ', and the store' : ', the store is gone');
}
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
  const nameOf = id => (ASSETS.find(asset => asset.id === id) || { name: 'the coast' }).name;
  return `${count(way[0].n, 'drone')} on the way to ${nameOf(way[0].id)}` + (way[1] ? `, ${way[1].n} to ${nameOf(way[1].id)}` : '');
}
/** What goes on now, or with nothing going on where there is something to do. */
export function nowLine(state) {
  const { front, heli } = state;
  let near = -1, least = Infinity, standing = -1, leastStanding = Infinity;
  for (let i = 0; i < LAUNCH_SITES.length; i++) {
    const range = Math.hypot(LAUNCH_SITES[i].x - heli.x, LAUNCH_SITES[i].z - heli.z), up = siteFacts(front, i).launchers > 0;
    if (range < least) { least = range; near = i; }
    if (up && range < leastStanding) { leastStanding = range; standing = i; }
  }
  const here = least < NEAR_SITE_M ? siteLine(front, near) : '';
  if (here) return here;
  const raid = raidLine(state);
  if (raid) return raid;
  if (standing < 0) return 'Quiet. Every launch site is out, but more can come from beyond the map';
  const place = LAUNCH_SITES[standing];
  return `Quiet. Launch site at ${place.name}: ${count(siteFacts(front, standing).launchers, 'launcher')}, ${behind(place)}`;
}
/** The day and the time in the world: "Day 2, 14:20". */
export function whenLine(front, hour) {
  const minutes = Math.floor(hour * 60), m = minutes % 60;
  return `Day ${Math.floor((WORLD.FIRST_HOUR + front.hours) / 24) + 1}, ${Math.floor(minutes / 60)}:${m < 10 ? '0' : ''}${m}`;
}
/** Hours of the world as the minutes of play they take: "about 20 minutes". */
export function playTime(hours) {
  const minutes = Math.max(1, Math.round(hours * 60 / WORLD.CLOCK));
  return `about ${minutes === 1 ? 'a minute' : minutes + ' minutes'}`;
}
/** Where things stand, for the pause menu and Continue: [[name, value, bad]]. */
export function standLines(state) {
  const { front } = state, up = front.sites.filter((site, i) => siteFacts(front, i).launchers > 0).length;
  const lost = state.assets.filter(asset => asset.hp <= 0), hit = state.assets.filter(asset => asset.hp > 0 && asset.hp < asset.maxHp);
  const rows = [
    ['Launch sites working', `${up} of ${front.sites.length}`, false],
    ['Our places standing', `${state.assets.length - lost.length} of ${state.assets.length}`, lost.length > 0],
  ];
  if (lost.length) rows.push(['Destroyed, being rebuilt', lost.map(asset => asset.name).join(', '), true]);
  if (hit.length) rows.push(['Hit', hit.map(asset => asset.name).join(', '), false]);
  rows.push(['Helicopters in reserve', String(front.spares), front.spares === 0], ['R-60 missiles in store', String(state.store), state.store < 4]);
  return rows;
}
