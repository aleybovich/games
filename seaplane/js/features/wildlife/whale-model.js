// Whales: a group circles its anchor, and each whale goes through a breathing cycle that is a
// pure function of its clock: a long dive, then a few rolls through the surface (a blow at the
// start of each), the last of which may end with the flukes in the air. During a roll the body
// travels along a vertical arc (config arcRadiusM, rollArcRad): head first up, back arching
// over, tail last down. The pose says where the body is, so the view draws it and the
// collision test hits it in the same place.
// A whale that is down stays down while an aircraft sits on the water near it, as whales keep
// clear of boats: its clock holds still until the aircraft has moved off.
// Pure. Headings are radians clockwise from north; forward is (sin h, -cos h).
import { HUMPBACK, ORCA, POD_SPACING_M, POD_STAGGER_S, WHALE_AVOID_RADIUS_M, WHALE_DIVE_DEPTH_M } from './config.js';
import { createRng } from './spawn-model.js';

const TWO_PI = Math.PI * 2;
/** Share of the last roll after which the flukes start to rise. */
const FLUKE_FROM = 0.45;
/** Blowholes sit this share of the length ahead of the middle of the body. */
const BLOWHOLE_SHARE = 0.3;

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
    /** Seconds this whale has held its dive (for an aircraft on the water nearby). */
    holdS: 0,
    pose: {
      /** Where the whale is on its circle, and its heading. */
      x: 0,
      z: 0,
      heading: 0,
      /** The middle of its body: position (y: height above the water) and pitch (head up positive). */
      bodyX: 0,
      bodyY: -WHALE_DIVE_DEPTH_M,
      bodyZ: 0,
      pitch: 0,
      /** Height of the back above the water over the middle of the body (negative: under water). */
      backY: -WHALE_DIVE_DEPTH_M,
      /** How much of the back shows: 0 under, 1 at the top of a roll. */
      surface: 0,
      /** Progress through the current roll, 0..1, or -1 while diving. */
      roll: -1,
      rollIndex: 0,
      /** Progress of the fluke-up dive that ends the last roll, 0..1 (0 when there is none). */
      fluke: 0,
      /** Seconds since this whale last blew; Infinity while it is diving. */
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

/** Where the whale is in its breathing cycle: seconds since its cycle began, 0..cycleS. */
function cycleTime(pod, whale, clockS) {
  const t = (clockS - whale.holdS + pod.phaseS + whale.offsetS) % pod.cycleS;
  return t < 0 ? t + pod.cycleS : t;
}

function isDiving(pod, t) {
  return t >= pod.rolls * pod.config.rollS;
}

function aircraftIsClose(pose, avoid) {
  if (!avoid || !avoid.active) return false;
  return Math.hypot(pose.x - avoid.x, pose.z - avoid.z) < WHALE_AVOID_RADIUS_M;
}

function setDiving(pose) {
  pose.bodyX = pose.x;
  pose.bodyZ = pose.z;
  pose.bodyY = -WHALE_DIVE_DEPTH_M;
  pose.pitch = 0;
  pose.backY = -WHALE_DIVE_DEPTH_M;
  pose.surface = 0;
  pose.roll = -1;
  pose.fluke = 0;
  pose.blowAgeS = Infinity;
}

/** The body on its arc for a roll at progress `roll` (0..1). */
function setOnArc(pose, config, roll) {
  const angle = (2 * roll - 1) * config.rollArcRad;
  const ahead = config.arcRadiusM * Math.sin(angle);
  const topY = config.emergeM - config.bodyRadiusM;
  pose.bodyX = pose.x + Math.sin(pose.heading) * ahead;
  pose.bodyZ = pose.z - Math.cos(pose.heading) * ahead;
  pose.bodyY = topY - config.arcRadiusM * (1 - Math.cos(angle));
  pose.pitch = -angle;
  pose.backY = pose.bodyY + config.bodyRadiusM;
  pose.surface = Math.max(0, Math.min(1, pose.backY / config.emergeM));
}

/**
 * Updates whale.pose for the clock time. avoid: { x, z, active } (an aircraft on the water there,
 * when active) or null; dtS: the time since the last update, which a held dive does not count.
 */
export function updateWhalePose(pod, whale, clockS, dtS = 0, avoid = null) {
  const pose = whale.pose;
  const config = pod.config;
  placeOnCircle(pod, whale, clockS);
  let t = cycleTime(pod, whale, clockS);
  if (isDiving(pod, t) && aircraftIsClose(pose, avoid)) {
    whale.holdS += dtS;
    t = cycleTime(pod, whale, clockS);
  }
  if (isDiving(pod, t)) {
    setDiving(pose);
    return pose;
  }
  const rollIndex = Math.floor(t / config.rollS);
  const roll = t / config.rollS - rollIndex;
  const isLastRoll = rollIndex === pod.rolls - 1;
  pose.rollIndex = rollIndex;
  pose.roll = roll;
  setOnArc(pose, config, roll);
  pose.fluke = isLastRoll && pod.fluke ? smoothstep(FLUKE_FROM, 1, roll) : 0;
  pose.blowAgeS = roll * config.rollS;
  return pose;
}

/** Updates the pose of every whale of the pod (see updateWhalePose for dtS and avoid). */
export function updatePod(pod, clockS, dtS = 0, avoid = null) {
  for (let i = 0; i < pod.whales.length; i++) updateWhalePose(pod, pod.whales[i], clockS, dtS, avoid);
}

/** Seconds from clockS until the given whale next starts a roll (0 while it is rolling). */
export function secondsToSurfacing(pod, whale, clockS) {
  const t = cycleTime(pod, whale, clockS);
  return isDiving(pod, t) ? pod.cycleS - t : 0;
}

/** Where the blowholes are (just behind the head) on the water: writes { x, z } into out. */
export function blowholePosition(pod, whale, out) {
  const pose = whale.pose;
  const forward = pod.config.lengthM * BLOWHOLE_SHARE;
  out.x = pose.bodyX + Math.sin(pose.heading) * forward;
  out.z = pose.bodyZ - Math.cos(pose.heading) * forward;
  return out;
}
