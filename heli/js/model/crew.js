// The ground crew of the forward base near the helicopter: what they are at, and what makes them go over to something
// else. They follow the rules and make none: the base rearms, refuels and repairs as it always did (flight.js), and
// lifting off is never held up. Where everybody is at a moment is crew-act.js's. Pure.
//
//   state.crew  null (nobody is near, they are at home), or plain data:
//     base          the base's id. stage, t: what they are at (crew-act.js), and for how many seconds
//     stands        a helicopter stands on the pad, at hx, hz, heading hyaw
//     gun, stores   the belt is to be fed; rockets or missiles are to be brought
//     way, cart     the pose { x, z, yaw } the trolley was last brought to, or null, and how far along that way it is, metres (0: at home)
//     from          where each of them stood when the stage began
import { STEP_S, LOAD } from './config.js';
import { baseById, baseIsOpen, loadIsFull, nearestBase } from './flight.js';
import { worldOf } from './world.js';
import { cartReaches, crewAct, newCrewAct, stageOver, standings } from './crew-act.js';
import { inHull } from './crew-way.js';

const NEAR_M = 700, GONE_M = 900;     // a helicopter this near is theirs, and this far no more
const MEET_M = 330, MEET_AGL_M = 80, MEET_MS = 45, LOST_M = 420;
const LEAVES_VS = 0.6, CLOSES_MS = 2;  // climbing faster than this, or nearing the pad slower, it is not coming in
const AWAY_VS = 3;                    // and climbing so fast it is leaving
const PAD_OFF_M = 6;                  // farther off the pad's middle nobody can work on it
const TOO_NEAR_M = 9, LOW_M = 7;      // coming down on top of whoever marshals it: he runs
const FETCH_M = 45;                   // the trolley is fetched once it is this far off
const COVER_S = 14, DRONE_NEAR_M = 2500, LOOK_S = 0.5;      // shells: into cover so long before the first; drones: so near
const SAME_M = 0.4, SAME_RAD = 0.1;

const act = newCrewAct(), nobody = [];
const siteOf = (map, base) => worldOf(map).sites.bases.find(site => site.kind === 'farp' && Math.hypot(site.x - base.x, site.z - base.z) < 1);

/** Shells or drones are about to come down on a base. */
function underFire(state, base) {
  const strike = state.front && state.front.strike;
  if (strike && strike.base === base.id && strike.kind === 'guns' && strike.left > 0 && state.t > strike.at - COVER_S) return true;
  const goal = 'base:' + base.id;
  return (state.ents || nobody).some(ent => ent.alive && ent.goalAsset === goal && Math.hypot(ent.x - base.x, ent.z - base.z) < DRONE_NEAR_M);
}
/** How fast the helicopter nears a base, m/s. */
const closing = (heli, base) => heli.speed * (Math.sin(heli.yaw) * (base.x - heli.x) - Math.cos(heli.yaw) * (base.z - heli.z)) / Math.max(1, Math.hypot(base.x - heli.x, base.z - heli.z));
/** Goes over to another stage from where everybody is now; not while somebody goes over from one move to the next (then false: a step later will do). */
function begin(state, map, site, base, stage, more = {}) {
  const was = state.crew;
  crewAct(site, was, state.heli, state.t, map, act);
  if (act.people.some(person => person.mix < 1)) return false;
  state.crew = {
    base: base.id, stands: false, hx: 0, hz: 0, hyaw: 0, gun: false, stores: false, way: null, ...was, ...more, stage, t: 0, cart: act.cart.m, from: standings(act),
  };
  if (state.crew.cart === 0 && !state.crew.stores) state.crew.way = null;
  return true;
}
/** The helicopter has come to stand on the pad: who has anything to do? */
function takeOn(state, map, site, base) {
  const { heli, crew } = state, pose = { x: heli.x, z: heli.z, yaw: heli.yaw };
  const middle = Math.hypot(heli.x - base.x, heli.z - base.z) < PAD_OFF_M;
  const gun = middle && heli.gun < LOAD.GUN_ROUNDS, short = middle && (heli.rockets < LOAD.ROCKETS || heli.atgm < LOAD.ATGM || heli.aam < LOAD.AAM || heli.flares < LOAD.FLARES);
  let way = null, dropped = crew ? act.cart.m : 0;
  if (dropped > 0) {
    // it came back: the trolley may stand where it is wanted, or in the wrong place, or under the hull (then it was never left there)
    const { x, z, yaw } = crew.way;
    if (inHull(pose, act.cart.x, act.cart.z, 0.7) && Math.hypot(x - heli.x, z - heli.z) > SAME_M) dropped = 0;
    else if (Math.hypot(x - heli.x, z - heli.z) > SAME_M || Math.abs(Math.sin((yaw - heli.yaw) / 2)) * 2 > SAME_RAD) { begin(state, map, site, base, 'work', { stands: true, hx: heli.x, hz: heli.z, hyaw: heli.yaw, gun, stores: false }); return; }
    else way = crew.way;
  }
  const stores = short && (way !== null || cartReaches(site, pose));
  if (begin(state, map, site, base, 'work', { stands: true, hx: heli.x, hz: heli.z, hyaw: heli.yaw, gun, stores, way: way || (stores ? pose : null) }) && !way) state.crew.cart = 0;
}
/** One step. Runs after the helicopter's and the front's. */
export function stepCrew(state, map, dt = STEP_S) {
  const { heli } = state;
  let { crew } = state;
  if (crew) crew.t += dt;
  else if (Math.floor(state.t / LOOK_S) === Math.floor((state.t - dt) / LOOK_S) && !heli.landed) return;
  const base = crew ? baseById(state, crew.base) : nearestBase(state, heli.x, heli.z);
  if (!base || base.kind !== 'farp') { state.crew = null; return; }
  const far = Math.hypot(heli.x - base.x, heli.z - base.z);
  if (far > (crew ? GONE_M : NEAR_M)) { state.crew = null; return; }
  const site = siteOf(map, base), stage = crew ? crew.stage : '', open = baseIsOpen(state, base), here = heli.alive && heli.landed && heli.baseId === base.id;
  if (!site) return;
  if (underFire(state, base)) { if (stage !== 'cover') begin(state, map, site, base, 'cover'); return; }
  if (stage === 'cover') { if (stageOver(site, crew)) begin(state, map, site, base, 'clear'); return; }
  if (here && open) {
    const busy = stage === 'work' || stage === 'done';
    if (!busy && !loadIsFull(state)) { crewAct(site, crew, heli, state.t, map, act); takeOn(state, map, site, base); return; }
    if (stage === 'meet') { begin(state, map, site, base, 'clear', { stands: true, hx: heli.x, hz: heli.z, hyaw: heli.yaw }); return; }
    if (stage === 'work' && loadIsFull(state)) { begin(state, map, site, base, 'done'); return; }
    if (stage === 'done' && stageOver(site, crew)) begin(state, map, site, base, 'clear');
    return;
  }
  if (stage === 'work' || stage === 'done') { begin(state, map, site, base, 'clear'); return; }
  const over = !crew || stageOver(site, crew);
  if (stage === 'meet') {
    crewAct(site, crew, heli, state.t, map, act);
    const boy = act.people[0], under = heli.agl < LOW_M && Math.hypot(heli.x - boy.x, heli.z - boy.z) < TOO_NEAR_M;
    if (under || heli.landed || !heli.alive || far > LOST_M || (heli.vs > AWAY_VS && !heli.landing) || !open) begin(state, map, site, base, 'clear');
    return;
  }
  if (over && open && heli.alive && !heli.landed && far < MEET_M && heli.agl < MEET_AGL_M && Math.abs(heli.speed) < MEET_MS && heli.vs < LEAVES_VS && (heli.landing ? heli.landBaseId === base.id : closing(heli, base) > CLOSES_MS)) {
    begin(state, map, site, base, 'meet', { stands: false });
    return;
  }
  if (!over || !crew) return;
  if (crew.cart > 0) { if (stage !== 'tidy' && (far > FETCH_M || heli.agl > FETCH_M)) begin(state, map, site, base, 'tidy', { stands: false }); }
  else state.crew = null;
}
