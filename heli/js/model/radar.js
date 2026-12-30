// The radar picture: which enemies friendly radar and the crew's own eyes have (`seen`), and what ground control
// says on the radio about them. Pure.
//
// An aircraft is seen when it is inside ground control's range of an open base and either high enough or near
// enough to that base to be over its radar horizon, or when the crew can see it. Ground and sea units are seen
// only by the crew, unless a mission has marked them `known`; a unit that never moves stays plotted once seen.
import { RADAR, CONTROL, GROUND, DEFENCE, WORLD } from './config.js';
import { headingDeg } from './geo.js';
import { isPoint } from './places.js';
import { clearSight } from './obstacles.js';

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** Compass bearing in whole degrees (0 north, 90 east) from one point to another. */
export function bearingDeg(fromX, fromZ, toX, toZ) {
  return Math.round(headingDeg(toX - fromX, toZ - fromZ)) % 360;
}
/** The word ground control uses for a height over the ground. */
export function altitudeBand(aglM) {
  if (aglM < CONTROL.VERY_LOW_M) return 'very low';
  if (aglM < CONTROL.LOW_M) return 'low';
  return aglM < CONTROL.MEDIUM_M ? 'medium height' : 'high';
}
const spokenBearing = deg => String(Math.round(deg / 5) * 5 % 360).padStart(3, '0');
const spokenCount = n => (n < NUMBER_WORDS.length ? NUMBER_WORDS[n] : String(n));

function say(state, text) {
  state.events.push({ type: 'radio', from: 'control', text: 'Control: ' + text });
}

// ---- who is seen ------------------------------------------------------------------------------------------------

function controlSees(state, map, ent) {
  const bases = state.bases;
  let low = -1;
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    if (base.closedUntil > state.t || isPoint(base)) continue;
    const range = Math.hypot(base.x - ent.x, base.z - ent.z);
    if (range > RADAR.GROUND_CONTROL_RANGE_M * state.radarShare) continue;
    if (range <= RADAR.HORIZON_M) return true;
    if (low < 0) low = ent.y - map.heightAt(ent.x, ent.z) < RADAR.LOW_BLIND_AGL_M ? 1 : 0;
    if (low === 0) return true;
  }
  return false;
}
function crewSees(state, map, ent, rangeM) {
  const heli = state.heli;
  if (Math.hypot(heli.x - ent.x, heli.y - ent.y, heli.z - ent.z) > rangeM) return false;
  return clearSight(state, map, heli.x, heli.y, heli.z, ent.x, ent.y + DEFENCE.UNIT_TOP_M, ent.z);
}
function lookAt(state, map, ent) {
  if (!ent.alive) return;
  if (ent.cls === 'air') {
    ent.seen = Boolean(ent.ai.told) || controlSees(state, map, ent) || crewSees(state, map, ent, CONTROL.EYES_AIR_M);
    return;
  }
  if (ent.known) {
    ent.seen = true;
    return;
  }
  ent.seen = crewSees(state, map, ent, CONTROL.EYES_GROUND_M);
  if (ent.seen && !GROUND[ent.kind].speedMs) ent.known = true;
}

// ---- what ground control says -----------------------------------------------------------------------------------

const sum = { n: 0, alive: 0, x: 0, y: 0, z: 0 };
/** The seen, living members of a group: how many, and where their middle is. */
function groupPicture(state, groupId) {
  const ents = state.ents;
  sum.n = 0;
  sum.alive = 0;
  sum.x = 0;
  sum.y = 0;
  sum.z = 0;
  for (let i = 0; i < ents.length; i++) {
    const ent = ents[i];
    if (ent.group !== groupId || !ent.alive) continue;
    sum.alive += 1;
    if (!ent.seen) continue;
    sum.n += 1;
    sum.x += ent.x;
    sum.y += ent.y;
    sum.z += ent.z;
  }
  if (sum.n === 0) return;
  sum.x /= sum.n;
  sum.y /= sum.n;
  sum.z /= sum.n;
}
function whereText(state, map) {
  const heli = state.heli;
  const km = Math.max(1, Math.round(Math.hypot(sum.x - heli.x, sum.z - heli.z) / 1000));
  const band = altitudeBand(sum.y - map.heightAt(sum.x, sum.z));
  return 'bearing ' + spokenBearing(headingDeg(sum.x - heli.x, sum.z - heli.z)) + ', ' + km + ' km, ' + band;
}
function firstCall(state, map, group) {
  const what = sum.n === 1 ? 'one contact ' : spokenCount(sum.n) + ' contacts ';
  say(state, what + whereText(state, map) + (group.goal ? ', heading for ' + group.goal + '.' : '.'));
}
function lastCall(state, group, othersLeft) {
  const count = spokenCount(group.leaked);
  const leaked = group.leaked > 0 ? ' ' + count[0].toUpperCase() + count.slice(1) + ' got through.' : '';
  if (group.leaked >= group.size) say(state, 'that group got through.');
  else say(state, (othersLeft ? 'that group is down.' : 'the last of them is down.') + leaked);
}
/** Once a sweep: new groups are called, finished ones signed off, and now and then a steer to the nearest. */
function controlSpeaks(state, map) {
  const groups = state.groups, heli = state.heli, radar = state.radar;
  let nearest = null, nearestRange = Infinity, spoke = false, living = 0;
  for (let i = 0; i < groups.length; i++) if (!groups[i].cleared) living += 1;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    if (group.cleared) continue;
    groupPicture(state, group.id);
    group.alive = sum.alive;
    if (sum.alive === 0) {
      if (group.more) continue;                // (the rest of it is still taking off: front.js)
      group.cleared = true;
      living -= 1;
      if (group.called && !spoke) lastCall(state, group, living > 0);
      spoke = true;
      continue;
    }
    if (sum.n === 0 || group.quiet) continue;
    if (!group.called) {
      group.called = true;
      if (!spoke) firstCall(state, map, group);
      spoke = true;
      continue;
    }
    const range = Math.hypot(sum.x - heli.x, sum.z - heli.z);
    if (range < nearestRange) {
      nearestRange = range;
      nearest = group;
    }
  }
  radar.vectorT = spoke ? 0 : (radar.vectorT || 0) + RADAR.SWEEP_S;
  if (!nearest || radar.vectorT < (state.front ? WORLD.VECTOR_EVERY_S : CONTROL.VECTOR_EVERY_S) || !heli.alive) return;
  radar.vectorT = 0;
  groupPicture(state, nearest.id);
  say(state, 'nearest group ' + whereText(state, map) + '.');
}

/** One step: a few contacts are looked at again (so the whole picture turns over several times a second). */
export function stepRadar(state, map, dt) {
  const ents = state.ents, radar = state.radar;
  const count = Math.min(ents.length, CONTROL.ENTS_PER_STEP);
  for (let i = 0; i < count; i++) {
    radar.cursor = ((radar.cursor || 0) + 1) % ents.length;
    lookAt(state, map, ents[radar.cursor]);
  }
  radar.sweepT += dt;
  if (radar.sweepT < RADAR.SWEEP_S) return;
  radar.sweepT -= RADAR.SWEEP_S;
  controlSpeaks(state, map);
}
/** Looks at every contact at once: used when a mission is set up, so the first frame already has its picture. */
export function sweepAll(state, map) {
  for (let i = 0; i < state.ents.length; i++) lookAt(state, map, state.ents[i]);
}
