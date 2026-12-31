// They hit back: howitzers behind the river and drones that go for one of our forward bases, and a base that was hit is
// closed for a while. Pure.
//
// It answers what the player does. Every loss of theirs adds to front.anger (front-units.js: rile), which is forgotten
// over the hours; the clock to the next strike runs fast while they are angry and slowly when nobody has touched them.
// There is never more than one strike, and none while a base is closed: so never two bases are out at once, and never
// an airfield. Every strike is announced long enough before it to lift off.
//
//   front.strike  null, or { kind: 'guns' | 'drones', base (its id), guns (number of the battery, or -1), at (state.t of the
//                 next shell), left (shells to come), warned }
//   front.struck  the id of a base a drone has just got through to (air-ai.js), or ''
//   front.shut    null, or { base, by: 'guns' | 'drones', left (hours of work, with the bridge), at (the hour that was worked out) }
import { WORLD } from './config.js';
import { BATTERIES, LAUNCH_SITES, isPoint } from './places.js';
import { nextRandom } from './rng.js';
import { between, oneOf, radio, threatsOff } from './spawn.js';
import { hurtHeli } from './weapons.js';
import { nearestBase } from './flight.js';
import { away, entOf, newUnit, standing } from './front-units.js';
import { tickPost } from './front-supply.js';
import { closeLost, isLost } from './front-war.js';

export const newBattery = place => ({ id: place.id, leftAt: 0, units: place.units.map(([kind]) => newUnit(kind)) });
/** What a new world has of all this. */
export const newStrikes = () => ({ batteries: BATTERIES.map(newBattery), anger: 0, sore: null, strikeIn: WORLD.STRIKE_S, strike: null, struck: '', shut: null });

export const gunsUp = (front, b) => standing(BATTERIES[b], front.batteries[b], 'artillery');
/** Control knows where a battery stands: it has fired, or the crew has seen it. */
export const isPlotted = (front, b) => front.batteries[b].units.some((unit, k) => unit.known && BATTERIES[b].units[k][0] === 'artillery');
export const batteryOf = baseId => BATTERIES.findIndex(place => place.shells === baseId);
const baseOf = (state, id) => state.bases.find(base => base.id === id);
/** Whether the crews have their bridge. A region that never had one is not slowed down for it. */
export function hasBridge(state) {
  const bridges = state.assets.filter(asset => asset.kind === 'bridge');
  return !bridges.length || bridges.some(asset => asset.hp > 0);
}

// ---- a base that is closed --------------------------------------------------------------------------------------

/** Hours until it is open again, as the bridge stands now. */
const shutHours = (state, shut) => shut.left * (hasBridge(state) ? 1 : WORLD.SHUT_NO_BRIDGE);
/** The work on it goes on. The base itself says until when it is closed, in seconds of play, as everywhere else. */
export function mendBase(state) {
  const { front } = state, { shut } = front;
  if (!shut) return;
  const base = baseOf(state, shut.base);
  shut.left -= Math.max(0, front.hours - shut.at) / (hasBridge(state) ? 1 : WORLD.SHUT_NO_BRIDGE);
  shut.at = front.hours;
  if (base && shut.left > 0) { base.closedUntil = state.t + shutHours(state, shut) * 3600 / WORLD.CLOCK; return; }
  front.shut = null;
  front.strikeIn = nextStrike(state);
  if (!base) return;
  base.closedUntil = 0;
  closeLost(state);                    // (mended, but the line has gone over it)
  if (base.closedUntil <= state.t) radio(state, `Control: ${base.name} is open again.`);
}
const nextStrike = state => WORLD.STRIKE_S * between(state, 0.75, 1.25);
function close(state, base, by) {
  const { front } = state;
  front.shut = { base: base.id, by, left: WORLD.SHUT_H, at: front.hours };
  mendBase(state);
  const other = nearestBase(state, base.x, base.z, true), minutes = Math.round((base.closedUntil - state.t) / 60);
  state.events.push({ type: 'shut', id: base.id });
  radio(state, `Control: ${base.name} is hit and closed for about ${minutes} minutes.` + (other ? ` Land at ${other.name} instead.` : ''), 'control', standsOn(state, base));
}

// ---- a strike ---------------------------------------------------------------------------------------------------

const standsOn = (state, base) => state.heli.landed && away(state.heli, base) < 300;
/** Sites that can send drones at a base: far enough from it that there is time to meet them, and nearer rather than farther. */
function sitesFor(state, base) {
  const list = [];
  state.front.sites.forEach((site, i) => {
    const km = away(LAUNCH_SITES[i], base) / 1000, up = standing(LAUNCH_SITES[i], site, 'launcher');
    if (up && site.drones >= 2 && km > WORLD.LEAST_KM && km < WORLD.MOST_KM && !state.front.raids.some(raid => raid.site === i)) list.push({ i, km });
  });
  return list.sort((a, b) => a.km - b.km);
}
/** They leave a base alone that they hold themselves. */
const ours = (state, baseId) => !isLost(state.front.ground, baseId);
/** Begins one, if there is anything to do it with. raid(site, base, size): sends drones, front.js's. */
function begin(state, raid) {
  // ("Air defence off: nothing shoots back" is said of howitzers too)
  const { front } = state, loaded = threatsOff(state) ? [] : BATTERIES.map((place, b) => b).filter(b => gunsUp(front, b) && ours(state, BATTERIES[b].shells));
  if (loaded.length && nextRandom(state) < WORLD.STRIKE_GUNS) {
    const b = oneOf(state, loaded), base = baseOf(state, BATTERIES[b].shells), here = standsOn(state, base);
    front.strike = { kind: 'guns', base: base.id, guns: b, at: state.t + WORLD.SHELL_WARN_S, left: WORLD.SHELLS, warned: true };
    state.events.push({ type: 'alarm', base: base.id, here });
    radio(state, here ? `Control: their howitzers are aiming at ${base.name}. First shells in about a minute. Lift off!`
      : `Control: their howitzers are aiming at ${base.name}. Shells in about a minute, keep away from there.`, 'control', here);
    return true;
  }
  const bases = state.bases.filter(base => base.kind === 'farp' && !isPoint(base) && ours(state, base.id)).map(base => ({ base, from: sitesFor(state, base) })).filter(one => one.from.length);
  if (!bases.length) return false;
  const { base, from } = oneOf(state, bases);
  if (!raid(from[0].i, base, Math.min(WORLD.STRIKE_DRONES, front.sites[from[0].i].drones))) return false;
  front.strike = { kind: 'drones', base: base.id, guns: -1, at: state.t, left: 0, warned: false };
  return true;
}
function shell(state, map, strike, base) {
  const { heli } = state, turn = nextRandom(state) * Math.PI * 2, aside = Math.sqrt(nextRandom(state)) * WORLD.SHELL_SPREAD_M * strike.left / WORLD.SHELLS;      // (they correct their aim)
  const x = base.x + Math.sin(turn) * aside, z = base.z + Math.cos(turn) * aside, y = map.heightAt(x, z);
  strike.left -= 1;
  strike.at += WORLD.SHELL_EVERY_S;
  if (away(base, heli) < WORLD.SHELL_SEEN_M) state.events.push({ type: 'explode', x, y, z, size: 13, kind: 'ground' });
  // (the gun that fired it, when somebody is near enough to see)
  const guns = state.front.batteries[strike.guns].units.map(unit => (unit.ent ? entOf(state, unit.ent) : null)).filter(ent => ent && ent.alive && ent.kind === 'artillery');
  if (guns.length) { const gun = guns[strike.left % guns.length]; state.events.push({ type: 'explode', x: gun.x, y: gun.y + 3, z: gun.z, size: 3, kind: 'air' }); }
  const range = Math.hypot(heli.x - x, heli.z - z);
  if (!threatsOff(state) && range < WORLD.SHELL_BLAST_M && heli.agl < WORLD.SHELL_AGL_M) hurtHeli(state, WORLD.SHELL_DAMAGE * (1 - 0.6 * range / WORLD.SHELL_BLAST_M), 'shell');
}
/** The howitzers fire: from the first shell on everybody knows where they stand. */
function fire(state, map, strike, base) {
  const { front } = state, place = BATTERIES[strike.guns], battery = front.batteries[strike.guns];
  if (!gunsUp(front, strike.guns)) {
    front.strike = null;
    front.strikeIn = nextStrike(state);
    radio(state, `Control: their howitzers are silent. ${base.name} is spared.`);
    return;
  }
  if (state.t < strike.at) return;
  if (!isPlotted(front, strike.guns)) radio(state, `Control: we have seen where they fire from. The ${place.name} is on your map.`);
  battery.units.forEach((unit, k) => {
    if (place.units[k][0] !== 'artillery') return;
    unit.known = true;
    const ent = unit.ent ? entOf(state, unit.ent) : null;
    if (ent) ent.known = true;
  });
  shell(state, map, strike, base);
  if (strike.left > 0) return;
  front.strike = null;
  close(state, base, 'guns');
}
/** Drones on their way to a base: a word to whoever stands on it, and what they have done. */
function watchRaid(state, strike, base) {
  const { front } = state;
  if (front.struck === base.id) {
    front.strike = null;
    close(state, base, 'drones');
    return;
  }
  const goal = 'base:' + base.id;
  let near = Infinity, coming = front.raids.some(raid => raid.goal === goal);
  for (const ent of state.ents) if (ent.alive && ent.goalAsset === goal) { coming = true; near = Math.min(near, away(ent, base)); }
  if (!coming) { front.strike = null; front.strikeIn = nextStrike(state); return; }
  if (strike.warned || near > WORLD.LIFT_OFF_M || !standsOn(state, base)) return;
  strike.warned = true;
  state.events.push({ type: 'alarm', base: base.id, here: true });
  radio(state, `Control: drones are a minute from ${base.name}. Lift off!`, 'control', true);
}
/** Once a second. raid: as begin's. */
export function tickStrikes(state, map, raid) {
  const { front } = state;
  BATTERIES.forEach((place, b) => tickPost(state, map, place, front.batteries[b], kind => {
    if (kind !== 'artillery' || gunsUp(front, b)) return;
    state.events.push({ type: 'post', id: place.id });
    radio(state, `Control: the ${place.name} is out. No more shells on ${baseOf(state, place.shells).name} until they bring new howitzers.`);
  }, () => {}));
  front.anger *= Math.exp(-WORLD.TICK_S * WORLD.CLOCK / 3600 / WORLD.ANGER_H);
  mendBase(state);
  const { strike } = front;
  if (strike && !ours(state, strike.base)) {
    front.strike = null;
    front.strikeIn = nextStrike(state);
  } else if (strike) {
    const base = baseOf(state, strike.base);
    if (strike.kind === 'guns') fire(state, map, strike, base);
    else watchRaid(state, strike, base);
  } else if (!front.shut) {
    front.strikeIn -= WORLD.TICK_S * (WORLD.STRIKE_SLOW + (1 - WORLD.STRIKE_SLOW) * Math.min(1, front.anger / WORLD.ANGER_FULL));
    if (front.strikeIn <= 0 && !front.down && !begin(state, raid)) front.strikeIn = 120;
  }
  front.struck = '';
}
/** Hours go by in which nobody flies: a strike that had begun is over, the work goes on. */
export function passStrikes(state, hours) {
  const { front } = state;
  front.anger *= Math.exp(-hours / WORLD.ANGER_H);
  if (front.strike) { front.strike = null; front.strikeIn = nextStrike(state); }
  mendBase(state);
}
