// A sortie in the endless world as a player flies it: "Fly there" on the map to a launch site, a radar, a dump or a
// convoy, on by hand from where the autopilot hands over, what stands there destroyed, home to the nearest base, rearm.
// For tests and for looking at the numbers; run by itself it prints what happened:
//   node tests/harness/world-pilot.mjs [what] [seed] [how low, m] [threats] [x,z/x,z: round by there]
// what: the id of a place (oleshky, west-radar, west-dump ...), convoy:<site id>, or tor:<place id> for its Tor alone.
import { LAUNCH_SITES } from '../../js/model/places.js';
import { HELI, STEP_S } from '../../js/model/config.js';
import { createSim, stepSim } from '../../js/model/sim.js';
import { flyThere } from '../../js/model/autopilot.js';
import { newHelicopter } from '../../js/model/front.js';
import { POSTS, holderAt, standing, unitAt } from '../../js/model/front-units.js';
import { cargoOf, convoyAt, meetConvoy } from '../../js/model/front-supply.js';
import { angleDelta, clamp } from '../../js/model/rng.js';
import { createPilot, lowOver, pilotStep } from './pilot.mjs';

/** What a sortie is for: { spot() where it is now, aim() where to fly for it, mine(ent), done(), out() the most of it is done }. */
function targetOf(state, what) {
  const [id, of] = what.split(':');
  if (id === 'convoy') {
    const site = LAUNCH_SITES.findIndex(place => place.id === of), spot = { x: 0, z: 0 };
    const convoy = state.front.convoys.filter(one => one.to === site && !one.there).sort((a, b) => a.at - b.at)[0];
    const left = () => !convoy.there && cargoOf(convoy).lorries > 0;
    return { spot: () => convoyAt(convoy, spot), aim: () => meetConvoy(convoy, state.heli, HELI.CRUISE_SPEED_MS, {}), mine: ent => convoy.units.some(unit => unit.ent === ent.id), done: () => !left(), out: () => !left() };
  }
  const i = POSTS.findIndex(place => place.id === (id === 'tor' ? of : id)), place = POSTS[i], holder = () => holderAt(state.front, i);
  const k = place.units.findIndex(([kind]) => kind === 'tor'), spot = id === 'tor' ? unitAt(place, k) : place, first = place.units[0][0];
  const kinds = id === 'tor' ? ['tor'] : place.id.endsWith('dump') ? ['depot', 'strela', 'zu23', 'manpads'] : ['launcher', 'depot', 'radar', 'strela', 'artillery'];
  const near = ent => Math.hypot(ent.x - spot.x, ent.z - spot.z) < 1500, GUARDS = ['strela', 'zu23', 'manpads'];      // (at a dump they go first)
  const gone = kind => !standing(place, holder(), kind);
  return {
    spot: () => spot, aim: () => spot, mine: ent => near(ent) && kinds.includes(ent.kind) && (ent.kind !== 'depot' || !place.id.endsWith('dump') || !state.ents.some(one => one.alive && GUARDS.includes(one.kind) && near(one))),
    done: () => (id === 'tor' ? gone('tor') : gone(first) && gone('depot')), out: () => gone(id === 'tor' ? 'tor' : first),
  };
}
function goTo(state, map, input, spot, lowM) {
  const { heli } = state;
  input.sx = clamp(angleDelta(heli.yaw, Math.atan2(spot.x - heli.x, -(spot.z - heli.z))) * 2.5, -1, 1);
  input.sy = heli.speed < HELI.MAX_SPEED_MS - 4 ? 1 : 0;
  input.lift = lowM ? clamp((lowOver(state, map, heli) + HELI.GEAR_HEIGHT_M + lowM - heli.y) / 25, -1, 1) : clamp((60 - heli.agl) / 25, -1, 1);
  if (heli.obstacle) input.lift = 1;
}
/**
 * Flies it to the end, `most` seconds at the longest. each(state, events) is called after every step. lowM: how high in the reach of radar missiles, 0: it does not care. via: points it goes round by on
 * the way in and the way home, [{ x, z }]. Returns the times things happened at.
 */
export function flySortie(state, map, what, most = 1800, each = () => {}, lowM = 0, via = []) {
  const target = targetOf(state, what), times = {}, until = state.t + most;
  const input = { sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] };
  const pilot = createPilot({ only: ent => target.mine(ent), lowM });
  let phase = 'out', leg = 0;
  while (state.t < until && phase !== 'over') {
    const { heli } = state, name = what, turn = via[leg] || null, spot = turn || target.spot();
    if (turn && Math.hypot(turn.x - heli.x, turn.z - heli.z) < 1500) leg += 1;
    Object.assign(input, { sx: 0, sy: 0, lift: 0, fireGun: false });
    if (state.front.down) { times.lost = (times.lost || 0) + 1; times.by = heli.cause; newHelicopter(state, map); phase = 'out'; leg = 0; }
    if (phase === 'out') {
      if (heli.landed) { if (!heli.auto) flyThere(state, { ...(turn || target.aim()), name }); input.lift = heli.serviceOn ? 0 : 1; }
      else if (!heli.auto) { times.handover = state.t; times.handoverKm = Math.hypot(spot.x - heli.x, spot.z - heli.z) / 1000; phase = 'in'; }
    } else if (phase === 'home') {
      const turn = via[leg - 1];
      if (!turn || Math.hypot(turn.x - heli.x, turn.z - heli.z) < 1500) leg -= 1;
      if (leg <= 0) phase = 'fight';
      else goTo(state, map, input, turn, lowM);
    } else if (phase === 'in') {
      if (target.done()) { phase = 'fight'; continue; }
      if (!turn && Math.hypot(spot.x - heli.x, spot.z - heli.z) < 6500) phase = 'fight';
      goTo(state, map, input, spot, lowM);
    } else {
      const done = target.done();
      if (done && !times.done) { times.done = state.t; pilot.goingHome = true; }
      if (!done && target.out() && !times.out) times.out = state.t;
      pilotStep(pilot, state, map, input);
      if (pilot.goingHome && leg > 0 && !heli.landed) phase = 'home';
      if (heli.landed && heli.baseId) {
        times.home = times.home || state.t;
        input.lift = 0;
        if (heli.stillT > 3 && !heli.serviceOn) { times.ready = state.t; phase = done ? 'over' : 'out'; }
      }
    }
    stepSim(state, map, input, STEP_S);
    each(state, state.events);
    state.events.length = 0;
  }
  return times;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const { realMap } = await import('../unit/real-map.mjs');
  const map = await realMap(), state = createSim(map, 'world', { seed: Number(process.argv[3]) || 4, threats: process.argv[5] || 'easy' }), low = Number(process.argv[4]) || 0;
  // (for a convoy: until there is one)
  if (/^convoy/.test(process.argv[2])) for (let i = 0; i < 700 / STEP_S; i++) { stepSim(state, map, { sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] }, STEP_S); state.events.length = 0; }
  let objective = '', most = 0, slowest = 0, last = performance.now();
  const times = flySortie(state, map, process.argv[2] || 'oleshky', 2400, (now, events) => {
    const t = performance.now(), clock = `${Math.floor(now.t / 60)}:${String(Math.floor(now.t % 60)).padStart(2, '0')}`;
    if (t - last > slowest) { slowest = t - last; console.log(clock, '  slowest step so far', slowest.toFixed(1), 'ms'); }
    most = Math.max(most, now.ents.length);
    for (const event of events) {
      if (event.type === 'radio') console.log(clock, event.text);
      if (event.type === 'kill' && event.by !== 'wing') console.log(clock, '  killed', event.kind);
      if (['hit', 'down', 'auto', 'site', 'service', 'landed', 'takeoff'].includes(event.type)) console.log(clock, ' ', JSON.stringify(event));
    }
    const { text } = now.mission.objectives[0];
    if (text !== objective) { objective = text; console.log(clock, '  >', text); }
    last = performance.now();
  }, low, (process.argv[6] || '').split('/').filter(Boolean).map(one => one.split(',').map(Number)).map(([x, z]) => ({ x, z })));
  console.log(times, 'most entities', most, 'state', JSON.stringify(state).length, 'left', { gun: state.heli.gun, atgm: state.heli.atgm, hp: state.heli.hp, store: state.store });
}
