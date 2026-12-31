// What Control suggests in the endless world: one thing to go for, the easier ones first, with one line of why. Taking it
// is the player's choice. It stays the same until it is done or the reason for it is no longer so. Pure.
//
// Nothing of the words is kept: they are made from what stands at that moment, so they cannot say what is not so.
//   front.advice  { pick: null or { type, id, key (which reason) }, rest (seconds until it looks for another), quiet (seconds
//                 nothing has gone on), told (state.t when it last spoke of one), said (this one has been told) }
import { GROUND, HELI, WORLD } from './config.js';
import { BASES, BATTERIES, DUMPS, LAUNCH_SITES, RADARS } from './places.js';
import { radio } from './spawn.js';
import { POSTS, away, hasRadar, holderAt, standing, unitAt } from './front-units.js';
import { arrivesIn, cargoOf, isOnRoad, meetConvoy, sitesOf, stacksUp } from './front-supply.js';
import { gunsUp, isPlotted } from './front-strikes.js';
import { cargoWords, siteFacts } from './front-words.js';
import { attacksOf } from './front-war.js';

export const newAdvice = () => ({ pick: null, rest: WORLD.ADVICE_FIRST_S, quiet: 0, told: -1e6, said: false });
const DUMP_BLIND = 30;
const WORDS = ['no', 'one', 'two', 'three', 'four'];
const many = (n, one) => `${WORDS[n] || n} ${one}${n === 1 ? '' : 's'}`;
const isBig = kind => kind === 'tor' || kind === 'pantsir';
const bigOne = (place, holder) => place.units.findIndex(([kind], k) => isBig(kind) && !holder.units[k].back);
/** The guards of a site that Control knows of have fired every missile they had, and have not got new ones yet. */
function hasSpent(front, place, site) {
  if (!site.units.some(unit => unit.ent) && front.hours - site.leftAt > WORLD.RELOAD_H) return false;
  const armed = site.units.filter((unit, k) => !unit.back && GROUND[place.units[k][0]].missiles);
  // (one it has not seen that still has some: then it says nothing of the sort)
  return armed.some(unit => unit.known) && armed.every(unit => unit.missiles === 0);
}
function ofSite(state, i) {
  const { front } = state, place = LAUNCH_SITES[i], site = front.sites[i], facts = siteFacts(front, i), { name } = place;
  if (!facts.launchers) return null;
  const big = bigOne(place, site), blind = big >= 0 && !hasRadar(front, place.id), launchers = many(facts.launchers, 'launcher');
  const cost = (place.km < 30 ? 20 : 48) + (big < 0 ? 0 : blind ? 6 : 24) + facts.guards.length * 2, thing = { type: 'site', id: place.id, name, x: place.x, z: place.z };
  if (hasSpent(front, place, site)) return { ...thing, key: 'spent', cost: cost - 12, why: `${name} has ${launchers} left, and its guards have no missiles left: a good moment.` };
  if (facts.launchers < facts.launchersAll) return { ...thing, key: 'last', cost: cost - 8, why: `Only ${launchers} left there. Destroy what is left, and nothing takes off from ${name}.` };
  if (blind) return { ...thing, key: 'blind', cost: cost - 6, why: `The radar of its area is down, so its ${GROUND[place.units[big][0]].name} sees you late.` };
  if (big >= 0) return { ...thing, key: 'deep', cost, why: `It has ${launchers}. A ${GROUND[place.units[big][0]].name} guards it: fly low.` };
  return { ...thing, key: 'plain', cost, why: `It has ${launchers} and only small guards, ${place.km} km behind the front.` };
}
function ofRadar({ front }, i) {
  const place = RADARS[i];
  if (!standing(place, front.radars[i], 'radar')) return null;
  return { type: 'radar', id: place.id, name: place.name, x: place.x, z: place.z, key: 'radar', cost: 30 + place.km * 0.3, why: 'It has only small guards. Without it the big air defence of its area sees you late.' };
}
function ofDump({ front }, i) {
  const place = DUMPS[i], blind = !hasRadar(front, place.id), big = bigOne(place, front.dumps[i]) >= 0;
  if (!stacksUp(front, i)) return null;
  const thing = { type: 'dump', id: place.id, name: place.name, x: place.x, z: place.z };
  if (blind && big) return { ...thing, key: 'blind', cost: DUMP_BLIND, why: `The radar of its area is down, so its ${place.units.some(([kind]) => kind === 'tor') ? 'Tor' : 'big air defence'} sees you late. It feeds ${sitesOf(place)}.` };
  return { ...thing, key: 'dump', cost: big ? 52 : 28, why: `It feeds ${sitesOf(place)}: without it they run dry.` };
}
function ofBattery({ front }, b) {
  const place = BATTERIES[b];
  if (!gunsUp(front, b) || !isPlotted(front, b)) return null;
  return { type: 'guns', id: place.id, name: place.name, x: place.x, z: place.z, key: 'guns', cost: 10, why: `Its howitzers reach ${BASES.find(base => base.id === place.shells).name}. Destroy them, and no shells fall there for a long time.` };
}
const meet = { x: 0, z: 0, deck: 0 };
/** Whether a Tor or a Pantsir that is ready reaches a point. */
const isCovered = (state, point) => POSTS.some((place, n) => place.units.some(([kind], k) => isBig(kind) && !holderAt(state.front, n).units[k].back && hasRadar(state.front, place.id) && away(unitAt(place, k), point) < GROUND[kind].rangeM));
function ofConvoy(state, convoy, still) {
  if (!isOnRoad(convoy)) return null;
  const cargo = cargoOf(convoy), to = LAUNCH_SITES[convoy.to].name;
  if (!cargo.launchers && cargo.drones < 4) return null;
  // (one that is as good as there is not worth setting out for; who has set out may go on)
  meetConvoy(convoy, state.heli, HELI.CRUISE_SPEED_MS, meet);
  if (arrivesIn(convoy) - away(meet, state.heli) / HELI.CRUISE_SPEED_MS < (still ? 0 : 90)) return null;
  if (!still && isCovered(state, meet)) return null;
  return { type: 'convoy', id: convoy.id, name: 'Convoy to ' + to, x: meet.x, z: meet.z, key: 'convoy', cost: cargo.launchers ? 8 : 14, why: `A convoy with ${cargoWords(cargo)} is on the road to ${to}.` };
}
/** An attack on our line, while there are vehicles left to destroy: before everything else that is as near. */
function ofAttack({ front }, attack) {
  if (!attack || attack.side !== 'them' || attack.broken) return null;
  const { id, name, x, z, vehicles, phase } = attack, going = phase === 'attacking';
  return { type: 'attack', id, name, x, z, key: 'attack', cost: going ? 2 : 9, why: `${going ? 'They are coming with' : 'They are gathering'} about ${many(vehicles, 'vehicle')}. ${going ? 'The fewer get through, the likelier the line holds' : 'Destroy more than half of them, and it is called off'}.` };
}
function every(state) {
  const { front } = state;
  return [...LAUNCH_SITES.map((place, i) => ofSite(state, i)), ...RADARS.map((place, i) => ofRadar(state, i)), ...DUMPS.map((place, i) => ofDump(state, i)),
    ...BATTERIES.map((place, b) => ofBattery(state, b)), ...front.convoys.map(convoy => ofConvoy(state, convoy, false)), ...attacksOf(front).map(attack => ofAttack(state, attack))].filter(Boolean);
}
const at = (list, id) => list.findIndex(place => place.id === id);
/**
 * What a kept suggestion is now: { type, id, name, x, z, why }, or null when it is done or has become a harder one (the
 * guards have missiles again, the radar is back). Half done it stays, with the reason that is true now.
 */
function look(state, { type, id, key }) {
  const { front } = state, convoy = type === 'convoy' ? front.convoys.find(one => one.id === id) : null;
  const now = type === 'site' ? ofSite(state, at(LAUNCH_SITES, id)) : type === 'radar' ? ofRadar(state, at(RADARS, id)) : type === 'dump' ? ofDump(state, at(DUMPS, id))
    : type === 'guns' ? ofBattery(state, at(BATTERIES, id)) : type === 'attack' ? ofAttack(state, attacksOf(front).find(one => one.id === id && one.side === 'them')) : convoy ? ofConvoy(state, convoy, true) : null;
  const harder = now && now.key !== key && (now.key === 'deep' || (now.key === 'dump' && now.cost > DUMP_BLIND));
  return harder ? null : now;
}
/** What Control suggests at this moment, for the screens. */
export const adviceNow = state => (state.front && state.front.advice.pick ? look(state, state.front.advice.pick) : null);

/** On our side, and no drone near, no fight, nobody hunting. */
function isQuiet(state, map) {
  const { heli, front } = state;
  if (!heli.alive || front.strike || front.patrol.told || state.shots.length || (heli.auto && !heli.landed) || map.isOccupied(heli.x, heli.z)) return false;
  return !state.ents.some(ent => ent.alive && ent.seen && ent.cls === 'air' && away(ent, heli) < WORLD.ADVICE_CLEAR_M);
}
const saidName = ({ type, name }) => (type === 'site' ? 'the launch site at ' + name : type === 'convoy' ? 'a convoy' : type === 'attack' ? 'the attack' + name.slice(6) : 'the ' + name);
/** Once a second. */
export function tickAdvice(state, map) {
  const { advice } = state.front;
  advice.quiet = isQuiet(state, map) ? advice.quiet + WORLD.TICK_S : 0;
  let now = adviceNow(state);
  if (advice.pick && !now) Object.assign(advice, { pick: null, rest: WORLD.ADVICE_REST_S, said: false });
  else if (now) advice.pick.key = now.key;
  if (!advice.pick) {
    advice.rest -= WORLD.TICK_S;
    if (advice.rest > 0) return;
    let least = Infinity;
    for (const one of every(state)) {
      const cost = one.cost + away(one, state.heli) / 1000 * WORLD.ADVICE_KM;
      if (cost < least) { least = cost; now = one; }
    }
    if (!now) { advice.rest = WORLD.ADVICE_REST_S; return; }
    advice.pick = { type: now.type, id: now.id, key: now.key };
  }
  if (advice.said || advice.quiet < WORLD.ADVICE_QUIET_S || state.t - advice.told < WORLD.ADVICE_AGAIN_S) return;
  advice.said = true;
  advice.told = state.t;
  radio(state, `Control: nothing near you now. We suggest ${saidName(now)}. ${now.why} It is marked on your map.`);
}
