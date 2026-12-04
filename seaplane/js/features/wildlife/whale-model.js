// Whales: a group circles its anchor, and each whale goes through a breathing cycle that is
// a pure function of the clock: a long dive, then a few rolls through the surface (a blow at
// the start of each), the last of which may end with the flukes in the air.
// Pure. Headings are radians clockwise from north.
import { HUMPBACK, ORCA, POD_SPACING_M, POD_STAGGER_S } from './config.js';
import { createRng } from './spawn-model.js';

const TWO_PI = Math.PI * 2;
/** Share of the last roll after which the flukes start to rise. */
const FLUKE_FROM = 0.45;

function speciesConfig(species) {
  return species === 'orca' ? ORCA : HUMPBACK;
}

function createWhale(index, count, rand) {
  const rank = index - (count - 1) / 2;
  return {
    /** Offset from the pod's circle, sideways, in metres. */
    sideM: rank * POD_SPACING_M,
    /** Distance behind the pod's lead position along the circle, in metres. */
    lagM: rand() * POD_SPACING_M,
    /** This whale surfaces this many seconds after the pod's cycle says. */
    offsetS: rand() * POD_STAGGER_S,
    pose: {
      x: 0,
      z: 0,
      heading: 0,
      /** How far the back is out of the water: 0 under, 1 at the top of a roll. */
      surface: 0,
      /** Progress through the current roll, 0..1, or -1 while diving. */
      roll: -1,
      rollIndex: 0,
      /** Progress of the fluke-up dive that ends the last roll, 0..1 (0 when there is none). */
      fluke: 0,
      /** Seconds since this whale last blew; large while it is diving. */
      blowAgeS: Infinity,
    },
  };
}

/** A whale group from its spec (spawn-model.js): { id, kind: 'pod', species, config, whales, ... }. */
export function createPod(spec) {
  const config = speciesConfig(spec.species);
  const rand = createRng(spec.seed);
  const whales = [];
  for (let i = 0; i < spec.count; i++) whales.push(createWhale(i, spec.count, rand));
  const sense = spec.clockwise ? 1 : -1;
  return {
    id: spec.id,
    kind: 'pod',
    spec,
    species: spec.species,
    config,
    x: spec.x,
    z: spec.z,
    radiusM: spec.radiusM,
    /** Signed angular speed of the pod round its anchor. */
    angularRadps: (sense * config.speedMps) / spec.radiusM,
    phaseRad: spec.phase * TWO_PI,
    rolls: spec.rolls,
    diveS: spec.diveS,
    fluke: spec.fluke,
    cycleS: spec.rolls * config.rollS + spec.diveS,
    phaseS: spec.phase * (spec.rolls * config.rollS + spec.diveS),
    whales,
    distanceM: 0,
    near: false,
  };
}

function smoothstep(edge0, edge1, value) {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function placeOnCircle(pod, whale, clockS) {
  const pose = whale.pose;
  const radius = pod.radiusM + whale.sideM;
  const sense = Math.sign(pod.angularRadps);
  const angle = pod.phaseRad + pod.angularRadps * clockS - (sense * whale.lagM) / radius;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  pose.x = pod.x + cos * radius;
  pose.z = pod.z + sin * radius;
  pose.heading = Math.atan2(-sin * sense, -cos * sense);
}

/**
 * Updates whale.pose for the clock time. The whale is somewhere on the pod's circle all the
 * time; pose.surface says how much of it shows.
 */
export function updateWhalePose(pod, whale, clockS) {
  const pose = whale.pose;
  const rollS = pod.config.rollS;
  placeOnCircle(pod, whale, clockS);
  const t = (clockS + pod.phaseS + whale.offsetS) % pod.cycleS;
  const surfacingS = pod.rolls * rollS;
  if (t >= surfacingS) {
    pose.surface = 0;
    pose.roll = -1;
    pose.fluke = 0;
    pose.blowAgeS = Infinity;
    return pose;
  }
  const rollIndex = Math.floor(t / rollS);
  const roll = t / rollS - rollIndex;
  const isLastRoll = rollIndex === pod.rolls - 1;
  pose.rollIndex = rollIndex;
  pose.roll = roll;
  pose.surface = Math.sin(Math.PI * roll);
  pose.fluke = isLastRoll && pod.fluke ? smoothstep(FLUKE_FROM, 1, roll) : 0;
  pose.blowAgeS = roll * rollS;
  return pose;
}

/** Updates the pose of every whale of the pod. */
export function updatePod(pod, clockS) {
  for (let i = 0; i < pod.whales.length; i++) updateWhalePose(pod, pod.whales[i], clockS);
}

/** Seconds from clockS until the given whale next starts a roll (0 while it is rolling). */
export function secondsToSurfacing(pod, whale, clockS) {
  const t = (clockS + pod.phaseS + whale.offsetS) % pod.cycleS;
  const surfacingS = pod.rolls * pod.config.rollS;
  return t < surfacingS ? 0 : pod.cycleS - t;
}
