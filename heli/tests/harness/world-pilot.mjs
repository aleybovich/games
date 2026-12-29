// A sortie in the endless world as a player flies it: "Fly there" on the map to a launch site, on by hand from where the
// autopilot hands over, the launchers and the store, home to the nearest base, rearm. For tests and for looking at
// the numbers; run by itself it prints what happened:  node tests/harness/world-pilot.mjs [site id] [seed]
import { LAUNCH_SITES } from '../../js/model/places.js';
import { HELI, STEP_S } from '../../js/model/config.js';
import { createSim, stepSim } from '../../js/model/sim.js';
import { flyThere } from '../../js/model/autopilot.js';
import { launchersUp, newHelicopter, storeUp } from '../../js/model/front.js';
import { angleDelta, clamp } from '../../js/model/rng.js';
import { createPilot, pilotStep } from './pilot.mjs';

/** Flies it to the end, `most` seconds at the longest. each(state, events) is called after every step. Returns the times things happened at. */
export function flySortie(state, map, siteId, most = 1800, each = () => {}) {
  const i = LAUNCH_SITES.findIndex(place => place.id === siteId), place = LAUNCH_SITES[i], times = {}, until = state.t + most;
  const input = { sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] };
  const at = (ent, kinds) => kinds.includes(ent.kind) && Math.hypot(ent.x - place.x, ent.z - place.z) < 1500;
  const pilot = createPilot({ only: ent => at(ent, ['launcher', 'depot', 'strela']) });
  let phase = 'out';
  while (state.t < until && phase !== 'over') {
    const { heli } = state, site = state.front.sites[i];
    Object.assign(input, { sx: 0, sy: 0, lift: 0, fireGun: false });
    if (state.front.down) { times.lost = (times.lost || 0) + 1; newHelicopter(state, map); phase = 'out'; }
    if (phase === 'out') {
      if (heli.landed) { if (!heli.auto) flyThere(state, { x: place.x, z: place.z, name: place.name }); input.lift = heli.serviceOn ? 0 : 1; }
      else if (!heli.auto) { times.handover = state.t; times.handoverKm = Math.hypot(place.x - heli.x, place.z - heli.z) / 1000; phase = 'in'; }
    } else if (phase === 'in') {
      if (Math.hypot(place.x - heli.x, place.z - heli.z) < 6500) phase = 'fight';
      input.sx = clamp(angleDelta(heli.yaw, Math.atan2(place.x - heli.x, -(place.z - heli.z))) * 2.5, -1, 1);
      input.sy = heli.speed < HELI.MAX_SPEED_MS - 4 ? 1 : 0;
      input.lift = clamp((60 - heli.agl) / 25, -1, 1);
      if (heli.obstacle) input.lift = 1;
    } else {
      const done = !launchersUp(site) && !storeUp(site);
      if (done && !times.done) { times.done = state.t; pilot.goingHome = true; }
      if (!done && !launchersUp(site) && !times.out) times.out = state.t;
      pilotStep(pilot, state, map, input);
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
  const map = await realMap(), state = createSim(map, 'world', { seed: Number(process.argv[3]) || 4 });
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
  });
  console.log(times, 'most entities', most, 'state', JSON.stringify(state).length, 'left', { gun: state.heli.gun, atgm: state.heli.atgm, hp: state.heli.hp, store: state.store });
}
