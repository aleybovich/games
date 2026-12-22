// What "Rewind 30 s" keeps of the air traffic (docs/ARCHITECTURE.md 4.26, *A rewind*): every aircraft in the world
// as it was at each snapshot of the rewind history, so that after a rewind each is where it was, flying as it flew:
// its body's whole flight (the core keeps and restores that: body.capture, body.restore), its pilot's state (the plan
// and how far along it is, the autopilot's memory, an avoidance under way, the look at the terrain) and what the
// traffic itself knows of it (a wreck, since when). Pure: plain data copied field by field into places made
// once, so a capture makes no object (the engine boxes the numbers a copy by field name reads: some 0.5 kB an
// aircraft, short-lived; tools/measure-rewind.mjs).
import { createTrafficPilot } from './pilot-model.js';

/** The aircraft a snapshot has room for: two of the traffic's own, three of the work game's company, one to spare. */
export const REWIND_AIRCRAFT_MAX = 6;

/** The parts of a traffic pilot (pilot-model.js createTrafficPilot) that are objects of plain values. */
const PILOT_PARTS = ['pilot', 'ap', 'avoid', 'targets', 'controls'];
/** A plan only to make a pilot's state with every field in place. */
const NO_PLAN = Object.freeze({ kind: 'pass', place: Object.freeze({ onWater: false }) });

/** A place for a pilot's whole state (copyPilot fills it). */
export function createPilotCopy() {
  return createTrafficPilot(NO_PLAN);
}

function copyFields(from, to) {
  for (const key in from) to[key] = from[key];
}

/**
 * Makes pilot state `to` what `from` is: the plan it flies (a reference: plans are never changed), its phase and
 * route point, the autopilot's integrators, the avoidance, the targets and the controls.
 */
export function copyPilot(from, to) {
  for (const key in from) {
    if (PILOT_PARTS.indexOf(key) >= 0) copyFields(from[key], to[key]);
    else to[key] = from[key];
  }
  return to;
}

/**
 * A place for one aircraft in a snapshot. bodySnapshot: the core's place for a body's flight
 * (sim.world.createBodySnapshot()).
 */
export function createAircraftSlot(bodySnapshot) {
  return { aircraft: null, plan: null, body: bodySnapshot, tp: createPilotCopy(), crashed: false, crashedS: 0, hitPlayer: false, farSteps: 0 };
}

/** A place for the whole traffic in a snapshot. makeBodySnapshot(): the core's, one for each aircraft. */
export function createTrafficSlot(makeBodySnapshot) {
  const aircraft = [];
  for (let i = 0; i < REWIND_AIRCRAFT_MAX; i++) aircraft.push(createAircraftSlot(makeBodySnapshot()));
  return { count: 0, dueInS: Infinity, flying: false, drawn: 0, aircraft };
}

/** Keeps aircraft `a` ({ plan, body, tp, crashed, crashedS, hitPlayer, farSteps }, the traffic's own record) in `slot`. */
export function captureAircraft(a, slot) {
  slot.aircraft = a;
  slot.plan = a.plan;
  a.body.capture(slot.body);
  copyPilot(a.tp, slot.tp);
  slot.crashed = a.crashed;
  slot.crashedS = a.crashedS;
  slot.hitPlayer = a.hitPlayer;
  slot.farSteps = a.farSteps || 0;
}

/** Makes the aircraft kept in `slot` what it was then (its body, its pilot, whether it was a wreck). -> the aircraft. */
export function restoreAircraft(slot) {
  const a = slot.aircraft;
  a.plan = slot.plan;
  a.body.restore(slot.body);
  copyPilot(slot.tp, a.tp);
  a.crashed = slot.crashed;
  a.crashedS = slot.crashedS;
  a.hitPlayer = slot.hitPlayer;
  a.farSteps = slot.farSteps;
  return a;
}

/**
 * Keeps the traffic in `slot`: fleet ({ list, dueInS, flying }, fleet-model.js), drawn: how many numbers the traffic's
 * random series has given. The first REWIND_AIRCRAFT_MAX aircraft are kept; more than that never fly at once.
 */
export function captureTraffic(fleet, drawn, slot) {
  const n = Math.min(fleet.list.length, slot.aircraft.length);
  for (let i = 0; i < n; i++) captureAircraft(fleet.list[i], slot.aircraft[i]);
  slot.count = n;
  slot.dueInS = fleet.dueInS;
  slot.flying = fleet.flying;
  slot.drawn = drawn;
}

/** Is aircraft `a` one of those kept in `slot`? */
export function isKept(slot, a) {
  for (let i = 0; i < slot.count; i++) if (slot.aircraft[i].aircraft === a) return true;
  return false;
}
