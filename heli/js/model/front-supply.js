// What the launch sites of the endless world hang on: the radars, the ammunition dumps, and the lorries that bring
// drones, and whatever has to be replaced, from a dump to its sites by road. Pure.
//
// A convoy is a row in the ledger (front.convoys) that moves along its way (supply-roads.js) at the same pace whether
// anybody sees it or not. Near the helicopter its lorries are entities, set down on the road where the row says they are:
// they have no route of their own. A site gets nothing by the clock: what does not arrive is not there.
import { GROUND, WORLD } from './config.js';
import { DUMPS, LAUNCH_SITES, RADARS, isPoint } from './places.js';
import { SUPPLY_ROADS } from './supply-roads.js';
import { addEntity, radio } from './spawn.js';
import { nextRandom } from './rng.js';
import { away, entOf, isFought, note, replace, rile, standing, takeAway, unitAt, wakeOrSleep } from './front-units.js';

/** What a new world has of them. leftAt: when their units last went back to numbers. out: every stack of a dump gone. */
export const newRadar = (place, newUnit) => ({ id: place.id, leftAt: 0, units: place.units.map(([kind]) => newUnit(kind)) });
export const newDump = (place, newUnit) => ({ id: place.id, leftAt: 0, out: false, units: place.units.map(([kind]) => newUnit(kind)) });

// ---- the ways ---------------------------------------------------------------------------------------------------

const ways = LAUNCH_SITES.map(place => {
  const points = SUPPLY_ROADS[place.id], along = new Float64Array(points.length);
  for (let i = 1; i < points.length; i++) along[i] = along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return { points, along, lengthM: along[points.length - 1], dump: DUMPS.findIndex(dump => dump.feeds.includes(place.id)) };
});
export const dumpOf = i => ways[i].dump;
/** The points [x, z] of the way to a launch site, for the map. */
export const wayTo = i => ways[i].points;
/** Seconds of play a convoy needs from its dump to site i, and the hours of the world. */
export const travelS = i => ways[i].lengthM / WORLD.CONVOY_MS;
const travelH = i => travelS(i) * WORLD.CLOCK / 3600;
/** The point `s` metres along the way to site i, into out { x, z, deck: the height of the bridge it is on, or 0 }. */
export function pointOn(i, s, out) {
  const { points, along, lengthM } = ways[i], at = Math.min(lengthM, Math.max(0, s));
  let low = 0, high = points.length - 1;
  while (high - low > 1) { const mid = (low + high) >> 1; if (along[mid] <= at) low = mid; else high = mid; }
  const a = points[low], b = points[high], t = (at - along[low]) / (along[high] - along[low] || 1);
  out.x = a[0] + (b[0] - a[0]) * t;
  out.z = a[1] + (b[1] - a[1]) * t;
  out.deck = a.length > 2 && b.length > 2 ? a[2] + (b[2] - a[2]) * t : 0;
  return out;
}

// ---- radars and dumps -------------------------------------------------------------------------------------------

const names = ids => {
  const list = ids.map(id => LAUNCH_SITES.find(place => place.id === id)).filter(Boolean).map(place => place.name);
  return list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0] || '';
};
/** "Oleshky, Hola Prystan and Kinburn Spit": the launch sites of a dump or of a radar's area. */
export const sitesOf = place => names(place.feeds || place.covers);
/** ", also round Oleshky and Kinburn Spit" for a radar; nothing for one that warns no launch site. */
export const alsoRound = radar => (sitesOf(radar) ? `, also round ${sitesOf(radar)}` : '');
/** Everything a radar warns, by name: launch sites and dumps. */
export const areaOf = radar => [...DUMPS, ...LAUNCH_SITES].filter(place => radar.covers.includes(place.id));
const POST_H = { artillery: WORLD.BATTERY_H, radar: WORLD.RADAR_H, depot: WORLD.DUMP_H, tor: WORLD.RADAR_GUARD_H, pantsir: WORLD.RADAR_GUARD_H };
export const stacksUp = (front, d) => standing(DUMPS[d], front.dumps[d], 'depot');

/** What a radar, a dump or a battery has lost and gets back. lost(kind), back(kind): what is said of it. */
export function tickPost(state, map, place, holder, lost, back) {
  const { front, heli } = state;
  const gone = [];                              // (said when all of it is counted: one blast can take both stacks)
  note(state, place, holder, (k, kind) => {
    holder.units[k].back = front.hours + (POST_H[kind] || WORLD.GUARD_H);
    rile(front, kind, place);
    if (!gone.includes(kind)) gone.push(kind);
  });
  gone.forEach(lost);
  for (let k = 0; k < holder.units.length; k++) {
    const unit = holder.units[k];
    if (!unit.back || unit.back > front.hours || away(heli, unitAt(place, k)) < WORLD.UNSEEN_M) continue;
    replace(state, place, holder, k);
    back(place.units[k][0]);
  }
  wakeOrSleep(state, map, place, holder);
}
export function tickPosts(state, map) {
  const { front } = state;
  RADARS.forEach((place, i) => tickPost(state, map, place, front.radars[i], kind => {
    if (kind !== 'radar') return;
    state.events.push({ type: 'post', id: place.id });
    radio(state, `Control: the ${place.name} is down. The Tors and Pantsirs of its area see you late now${alsoRound(place)}.`);
  }, kind => {
    if (kind === 'radar') radio(state, `Control: they have a new radar at the ${place.name}. Its Tors and Pantsirs are awake again.`);
  }));
  DUMPS.forEach((place, i) => {
    const dump = front.dumps[i];
    tickPost(state, map, place, dump, kind => {
      if (kind !== 'depot') return;
      if (stacksUp(front, i)) { radio(state, `Control: one stack of the ${place.name} is gone. The other still feeds their sites.`); return; }
      dump.out = true;
      state.events.push({ type: 'post', id: place.id });
      radio(state, `Control: the ${place.name} is gone. ${sitesOf(place)} get no more drones and no new launchers until they have built it again.`);
    }, kind => {
      if (kind !== 'depot' || !dump.out) return;
      dump.out = false;
      radio(state, `Control: they have filled the ${place.name} again. Lorries will drive from there.`);
    });
  });
}

// ---- what is sent -----------------------------------------------------------------------------------------------

const FIRST = { launcher: 0, depot: 1, tor: 2, pantsir: 2, strela: 3 };
const coming = unit => !unit.back || unit.sent > 0;
/** How many drones a site can keep: four or so a launcher in its store, without a store one on each launcher. all: with what is on its way. */
export function roomAt(front, i, all) {
  const place = LAUNCH_SITES[i], { units } = front.sites[i];
  let launchers = 0, store = false;
  for (let k = 0; k < units.length; k++) {
    if (!(all ? coming(units[k]) : !units[k].back || units[k].sent === 2)) continue;
    if (place.units[k][0] === 'launcher') launchers += 1;
    else if (place.units[k][0] === 'depot') store = true;
  }
  return launchers * (store ? WORLD.DRONES : 1);
}
const lorry = (kind, load, part) => ({ kind, hp: GROUND[kind].hp, ent: 0, load, part, fell: 0 });
/** Loads what a site wants, once it is time: first what has to be replaced, then drones. */
function send(state, i) {
  const { front } = state, site = front.sites[i], place = LAUNCH_SITES[i], d = dumpOf(i);
  if (front.hours < site.nextAt || front.convoys.length >= WORLD.CONVOYS || !stacksUp(front, d) || away(state.heli, DUMPS[d]) < WORLD.UNSEEN_M) return;
  const due = [];
  for (let k = 0; k < site.units.length; k++) {
    const unit = site.units[k];
    if (unit.back && unit.sent === 0 && unit.back - front.hours <= travelH(i) + (due.length ? WORLD.SEND_H : 0)) due.push(k);
  }
  const rank = k => FIRST[place.units[k][0]] ?? 4;
  due.sort((a, b) => rank(a) - rank(b));
  due.length = Math.min(due.length, WORLD.LORRIES);
  for (const k of due) site.units[k].sent = 1;
  let onWay = 0;
  for (const convoy of front.convoys) if (convoy.to === i) for (const unit of convoy.units) onWay += unit.load;
  const wanted = Math.floor((roomAt(front, i, true) - site.drones - onWay) / WORLD.LOAD), loads = Math.min(Math.max(0, wanted), WORLD.LORRIES - due.length);
  if (!due.length && loads < WORLD.LEAST) return;
  const units = nextRandom(state) < WORLD.BTR_SHARE ? [lorry('btr', 0, -1)] : [];
  for (const k of due) units.push(lorry('truck', 0, k));
  for (let n = 0; n < loads; n++) units.push(lorry('truck', WORLD.LOAD, -1));
  front.convoysMade += 1;
  front.convoys.push({ id: front.convoysMade, to: i, at: (units.length - 1) * WORLD.CONVOY_GAP_M, units, known: false, said: false, there: false });
  site.nextAt = front.hours + WORLD.SEND_H;
}
/** Whether there is anything to stop: known, on the road, and a lorry left (an escort alone carries nothing). */
export const isOnRoad = convoy => convoy.known && !convoy.there && lorriesLeft(convoy) > 0;
const lorriesLeft = convoy => convoy.units.reduce((sum, unit) => sum + (unit.kind === 'truck' && unit.hp > 0 ? 1 : 0), 0);
/** What a convoy has on board: { lorries, drones, launchers, store, guards }. */
export function cargoOf(convoy) {
  const cargo = { lorries: lorriesLeft(convoy), drones: 0, launchers: 0, store: false, guards: 0 }, { units } = LAUNCH_SITES[convoy.to];
  for (const unit of convoy.units) {
    if (unit.hp <= 0) continue;
    cargo.drones += unit.load;
    if (unit.part < 0) continue;
    const kind = units[unit.part][0];
    if (kind === 'launcher') cargo.launchers += 1;
    else if (kind === 'depot') cargo.store = true;
    else cargo.guards += 1;
  }
  return cargo;
}
const fallen = { x: 0, z: 0, deck: 0 };
/** A lorry burns: what was on it has to be sent again, after a while. */
function lose(state, convoy, unit, s) {
  const { front } = state, site = front.sites[convoy.to], place = LAUNCH_SITES[convoy.to];
  unit.hp = 0;
  unit.ent = 0;
  unit.fell = s;
  rile(front, unit.kind, convoyAt(convoy, fallen));
  // (one that has arrived may be set up already: then only the empty lorry burns)
  if (unit.part >= 0 && convoy.there && !site.units[unit.part].back) unit.part = -1;
  if (unit.part >= 0) Object.assign(site.units[unit.part], { sent: 0, back: front.hours + WORLD.AGAIN_H + travelH(convoy.to) });
  const wasLauncher = unit.part >= 0 && place.units[unit.part][0] === 'launcher';
  convoy.lostLauncher = convoy.lostLauncher || wasLauncher;
  unit.load = 0;
  unit.part = -1;
  if (convoy.there && wasLauncher) radio(state, `Control: that was the new launcher for ${place.name}, burnt with its lorry. It will be a long time before they send another.`);
  if (unit.kind !== 'truck' || convoy.there) return;
  site.nextAt = Math.max(site.nextAt, front.hours + WORLD.AGAIN_H);
  if (lorriesLeft(convoy)) return;
  state.events.push({ type: 'convoy', to: place.id });
  radio(state, convoy.lostLauncher ? `Control: that convoy is gone, and with it the new launcher for ${place.name}. It will be a long time before they send another.`
    : `Control: that convoy is gone. ${place.name} has to do with the drones it has.`);
}
function arrive(state, convoy) {
  const { front } = state, site = front.sites[convoy.to];
  convoy.there = true;
  for (const unit of convoy.units) if (unit.hp > 0 && unit.part >= 0) Object.assign(site.units[unit.part], { sent: 2, back: front.hours });
  const room = roomAt(front, convoy.to, false);
  for (const unit of convoy.units) {
    if (unit.hp > 0) site.drones = Math.max(site.drones, Math.min(room, site.drones + unit.load));
    unit.load = 0;                            // (what replaces something stays on its lorry until it is set up: burnt there, it is lost)
  }
}

// ---- on the road ------------------------------------------------------------------------------------------------

const nose = { x: 0, z: 0, deck: 0 }, tail = { x: 0, z: 0, deck: 0 }, HALF_M = 4;
/** Where a convoy's first vehicle is, into out { x, z }. */
export const convoyAt = (convoy, out) => pointOn(convoy.to, convoy.at, out);
/** Sets a vehicle down on the road, `s` metres along it. Its nose and its tail are both on the line, so it turns with the bends. */
function setDown(convoy, ent, s, moves) {
  pointOn(convoy.to, s + HALF_M, nose);
  pointOn(convoy.to, s - HALF_M, tail);
  const dx = nose.x - tail.x, dz = nose.z - tail.z, length = Math.hypot(dx, dz) || 1, { side } = ent.ai;
  ent.x = (nose.x + tail.x) / 2 - dz / length * side;
  ent.z = (nose.z + tail.z) / 2 + dx / length * side;
  ent.yaw = (Math.atan2(dx, -dz) + Math.PI * 2) % (Math.PI * 2);
  ent.speed = moves ? WORLD.CONVOY_MS : 0;
  ent.vx = dx / length * ent.speed;
  ent.vz = dz / length * ent.speed;
  ent.ai.deck = nose.deck && tail.deck ? (nose.deck + tail.deck) / 2 : 0;
}
/** Out of the lane, round a wreck of its own convoy that lies ahead. */
function sideOf(convoy, s) {
  let near = 0;
  for (const unit of convoy.units) if (unit.fell > 0) near = Math.max(near, 1 - Math.abs(unit.fell - s) / 70);
  return WORLD.LANE_M - WORLD.SWERVE_M * Math.min(1, near * 2);
}
/** Every step: the convoys move, and those in the field are where they should be. */
export function driveConvoys(state, dt) {
  const { convoys } = state.front;
  for (let c = 0; c < convoys.length; c++) {
    const convoy = convoys[c], end = ways[convoy.to].lengthM, moves = !convoy.there && convoy.at < end;
    if (moves) convoy.at = Math.min(end, convoy.at + WORLD.CONVOY_MS * dt);
    for (let i = 0; i < convoy.units.length; i++) {
      const unit = convoy.units[i], ent = unit.ent ? entOf(state, unit.ent) : null, s = convoy.at - i * WORLD.CONVOY_GAP_M;
      if (!ent) continue;
      if (!ent.alive) { lose(state, convoy, unit, s); continue; }
      unit.hp = ent.hp;
      ent.ai.side = sideOf(convoy, s);
      setDown(convoy, ent, s, moves);
    }
  }
}
const spot = { x: 0, z: 0, deck: 0 };
/** What stopping a new launcher does: with another one still standing there, drones go on coming. */
export const stopIt = (front, to) => (front.sites[to].units.some((unit, k) => LAUNCH_SITES[to].units[k][0] === 'launcher' && !unit.back)
  ? 'Stop it, and they stay a launcher short.' : 'Stop it, and nothing takes off there for a long time.');
/** Whether Control knows of a convoy: seen by the crew, or near one of our forward bases. */
function lookAt(state, convoy) {
  for (const base of state.bases) if (base.kind === 'farp' && !isPoint(base) && base.closedUntil <= state.t && away(base, spot) < WORLD.WATCHED_M) convoy.known = true;
  for (const unit of convoy.units) {
    const ent = unit.ent ? entOf(state, unit.ent) : null;
    if (ent && ent.seen) convoy.known = true;
    if (ent) ent.known = convoy.known;
  }
  if (!convoy.known || convoy.said || convoy.there) return;
  const { launchers, drones } = cargoOf(convoy), { name } = LAUNCH_SITES[convoy.to], { front, heli } = state;
  if (launchers) radio(state, `Control: a convoy with a new launcher is on the road to ${name}. It is on your map. ${stopIt(front, convoy.to)}`);
  else if (!heli.landed && away(heli, spot) < WORLD.TELL_M) radio(state, `Control: ${drones ? 'lorries with drones' : 'supply lorries'} for ${name} on the road near you.`);
  else return;
  convoy.said = true;
}
function wakeConvoy(state, map, convoy) {
  const range = away(state.heli, spot), awake = convoy.units.some(unit => unit.ent);
  if (range < WORLD.WAKE_M && !awake) {
    convoy.units.forEach((unit, i) => {
      if (unit.hp <= 0) return;
      const ent = addEntity(state, unit.kind, 'ground', spot.x, 0, spot.z, 0);
      Object.assign(ent, { hp: unit.hp, known: convoy.known });
      Object.assign(ent.ai, { mode: 'convoy', side: WORLD.LANE_M, deck: 0 });
      setDown(convoy, ent, convoy.at - i * WORLD.CONVOY_GAP_M, !convoy.there);
      ent.y = ent.ai.deck || map.heightAt(ent.x, ent.z);
      unit.ent = ent.id;
    });
  } else if (awake && range > WORLD.SLEEP_M && !convoy.units.some(unit => unit.ent && isFought(state, unit))) {
    for (const unit of convoy.units) if (unit.ent) takeAway(state, unit);
  }
}
/** Once a second: what is sent, what arrives, who is seen, and which of them are in the field. */
export function tickConvoys(state, map) {
  const { front, heli } = state;
  for (let i = 0; i < front.sites.length; i++) send(state, i);
  let over = false;
  for (const convoy of front.convoys) {
    convoyAt(convoy, spot);
    if (!convoy.there && convoy.at >= ways[convoy.to].lengthM) arrive(state, convoy);
    // (those that have unloaded stand there until nobody looks)
    if (!lorriesLeft(convoy) && !convoy.units.some(unit => unit.ent) || (convoy.there && away(heli, spot) > WORLD.UNSEEN_M)) {
      for (const unit of convoy.units) if (unit.ent) takeAway(state, unit);
      over = convoy.over = true;
      continue;
    }
    lookAt(state, convoy);
    wakeConvoy(state, map, convoy);
  }
  if (over) front.convoys = front.convoys.filter(convoy => !convoy.over);
  // burnt lorries lie on the road until the helicopter is gone
  const at = state.ents.findIndex(ent => !ent.alive && (ent.kind === 'truck' || ent.kind === 'btr') && away(ent, heli) > WORLD.UNSEEN_M);
  if (at >= 0) state.ents.splice(at, 1);
}
/** Hours go by in which nobody looks. */
export function passConvoys(front, hours) {
  for (const convoy of front.convoys) if (!convoy.there) convoy.at = Math.min(ways[convoy.to].lengthM, convoy.at + WORLD.CONVOY_MS * hours * 3600 / WORLD.CLOCK);
}
/** Seconds of play until a convoy is at its site. */
export const arrivesIn = convoy => (ways[convoy.to].lengthM - convoy.at) / WORLD.CONVOY_MS;
/** Hours until a launch site has a launcher again, when nobody stops it: by its lorry, or by the next one that can be sent. */
export function launcherIn(front, i) {
  const place = LAUNCH_SITES[i], { units } = front.sites[i], dump = front.dumps[dumpOf(i)];
  const ready = dump.units.reduce((least, unit, k) => (DUMPS[dumpOf(i)].units[k][0] === 'depot' ? Math.min(least, Math.max(0, unit.back - front.hours)) : least), Infinity);
  let least = Infinity;
  for (let k = 0; k < units.length; k++) {
    if (place.units[k][0] !== 'launcher' || !units[k].back) continue;
    const convoy = units[k].sent === 1 ? front.convoys.find(one => one.to === i && one.units.some(unit => unit.part === k)) : null;
    least = Math.min(least, units[k].sent === 2 ? 0 : convoy ? arrivesIn(convoy) * WORLD.CLOCK / 3600 : Math.max(units[k].back - front.hours, ready + travelH(i)));
  }
  return least;
}
/** Where a helicopter at `speedMs` meets a convoy on its way, into out { x, z }: the site when it gets there first. */
export function meetConvoy(convoy, heli, speedMs, out) {
  const left = convoy.there ? 0 : arrivesIn(convoy);
  for (let t = 0; t <= left; t += 5) {
    pointOn(convoy.to, convoy.at + t * WORLD.CONVOY_MS, out);
    if (away(out, heli) <= speedMs * t) return out;
  }
  return pointOn(convoy.to, ways[convoy.to].lengthM, out);
}
