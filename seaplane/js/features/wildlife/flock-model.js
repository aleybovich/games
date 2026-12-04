// Birds: a flock wheels round a centre that wanders about its home. Each bird steers along
// its own circle, keeps apart from its neighbours and holds its own height, turning no
// faster than its kind can, so the flock circles loosely instead of moving as one.
// Pure, and allocation-free after createFlock. Positions are relative to the flock's home.
import { BIRD_MAX_CLIMB_SHARE, BOAT_GULLS, EAGLE, GULL } from './config.js';
import { createRng } from './spawn-model.js';

const TWO_PI = Math.PI * 2;
const GRAVITY_MPS2 = 9.81;
/** How strongly a bird off its circle steers back to it, and the most that may add to its course. */
const RING_PULL = 1.5;
const RING_PULL_MAX = 1.2;
/** How strongly a bird steers away from a neighbour inside the separation distance. */
const SEPARATION_PUSH = 1.6;
/** Rate (1/s) at which a bird closes the gap to its wanted height, and at which its bank follows its turn. */
const CLIMB_RATE = 0.6;
const BANK_RATE = 4;
const MAX_BANK_RAD = 1.0;
/** The centre's north-south wander runs at this share of the east-west rate, so it never repeats quickly. */
const WANDER_Z_RATE = 0.73;
/** Slow rise and fall of each bird's wanted height. */
const HEIGHT_WAVE_RADPS = 0.31;
const HEIGHT_WAVE_SHARE = 0.4;

function speciesConfig(species) {
  return species === 'eagle' ? EAGLE : GULL;
}

function between(rand, min, max) {
  return min + rand() * (max - min);
}

/**
 * A flock from its spec (spawn-model.js { species, x, z, floorM, count, seed }).
 * spec.aroundBoat makes it a small, low flock for a fishing boat (see follow()).
 * Bird state lives in typed arrays indexed by bird: x, y, z (relative to home), course
 * (radians, direction of flight in the x-z plane measured from +x toward +z), speed, bank.
 */
export function createFlock(spec) {
  const config = speciesConfig(spec.species);
  const rand = createRng(spec.seed);
  const count = spec.count;
  const aroundBoat = !!spec.aroundBoat;
  const flock = {
    id: spec.id,
    kind: 'flock',
    spec,
    species: spec.species,
    config,
    count,
    homeX: spec.x,
    homeZ: spec.z,
    /** Height of the flock's middle above sea level. */
    homeY: aroundBoat ? BOAT_GULLS.heightM : spec.floorM + between(rand, config.heightMinM, config.heightMaxM),
    wanderM: aroundBoat ? 0 : config.wanderM,
    wanderPhase: rand() * TWO_PI,
    /** +1: the flock circles from +x toward +z; -1: the other way. */
    sense: rand() < 0.5 ? 1 : -1,
    centerX: 0,
    centerZ: 0,
    x: new Float32Array(count),
    y: new Float32Array(count),
    z: new Float32Array(count),
    course: new Float32Array(count),
    speed: new Float32Array(count),
    bank: new Float32Array(count),
    ringM: new Float32Array(count),
    heightM: new Float32Array(count),
    /** A random number per bird, for the view (wing beat) and the height wave. */
    seed: new Float32Array(count),
    distanceM: 0,
    active: false,
    follows: null,
  };
  for (let i = 0; i < count; i++) {
    const angle = rand() * TWO_PI;
    flock.ringM[i] = aroundBoat ? BOAT_GULLS.ringM * between(rand, 0.6, 1.2) : between(rand, config.ringMinM, config.ringMaxM);
    flock.heightM[i] = (rand() * 2 - 1) * config.heightSpreadM * (aroundBoat ? 0.4 : 1);
    flock.speed[i] = config.speedMps + (rand() * 2 - 1) * config.speedSpreadMps;
    flock.seed[i] = rand();
    flock.x[i] = Math.cos(angle) * flock.ringM[i];
    flock.z[i] = Math.sin(angle) * flock.ringM[i];
    flock.y[i] = flock.heightM[i];
    flock.course[i] = angle + (flock.sense * Math.PI) / 2;
  }
  return flock;
}

function wrapAngle(angle) {
  let a = angle % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  if (a <= -Math.PI) a += TWO_PI;
  return a;
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function moveCenter(flock, clockS) {
  const angle = (clockS / flock.config.wanderPeriodS) * TWO_PI + flock.wanderPhase;
  flock.centerX = Math.cos(angle) * flock.wanderM;
  flock.centerZ = Math.sin(angle * WANDER_Z_RATE) * flock.wanderM;
}

// the course a bird wants: along its circle round the centre, corrected toward the circle
// and away from close neighbours. Written to these two module variables to avoid allocating.
let wantedX = 0;
let wantedZ = 0;

function wantCircle(flock, i) {
  const relX = flock.x[i] - flock.centerX;
  const relZ = flock.z[i] - flock.centerZ;
  const distance = Math.hypot(relX, relZ);
  const outX = distance > 1e-3 ? relX / distance : 1;
  const outZ = distance > 1e-3 ? relZ / distance : 0;
  const pull = clamp(((flock.ringM[i] - distance) / flock.ringM[i]) * RING_PULL, -RING_PULL_MAX, RING_PULL_MAX);
  wantedX = -outZ * flock.sense + outX * pull;
  wantedZ = outX * flock.sense + outZ * pull;
}

function wantSpace(flock, i) {
  const reach = flock.config.separationM;
  if (reach <= 0) return;
  for (let j = 0; j < flock.count; j++) {
    if (j === i) continue;
    const dx = flock.x[i] - flock.x[j];
    const dz = flock.z[i] - flock.z[j];
    const dy = flock.y[i] - flock.y[j];
    const gapSq = dx * dx + dy * dy + dz * dz;
    if (gapSq >= reach * reach || gapSq < 1e-6) continue;
    const gap = Math.sqrt(gapSq);
    const push = ((1 - gap / reach) * SEPARATION_PUSH) / gap;
    wantedX += dx * push;
    wantedZ += dz * push;
  }
}

function stepBird(flock, i, dt, clockS) {
  wantCircle(flock, i);
  wantSpace(flock, i);
  const error = wrapAngle(Math.atan2(wantedZ, wantedX) - flock.course[i]);
  const maxTurn = flock.config.turnRateRadps * dt;
  const turn = clamp(error, -maxTurn, maxTurn);
  flock.course[i] = wrapAngle(flock.course[i] + turn);
  const speed = flock.speed[i];
  const turnRate = dt > 0 ? turn / dt : 0;
  const wantedBank = clamp(Math.atan((turnRate * speed) / GRAVITY_MPS2), -MAX_BANK_RAD, MAX_BANK_RAD);
  flock.bank[i] += (wantedBank - flock.bank[i]) * Math.min(1, dt * BANK_RATE);
  const wave = Math.sin(clockS * HEIGHT_WAVE_RADPS + flock.seed[i] * TWO_PI);
  const wantedY = flock.heightM[i] + wave * flock.config.heightSpreadM * HEIGHT_WAVE_SHARE;
  const climb = clamp((wantedY - flock.y[i]) * CLIMB_RATE, -speed * BIRD_MAX_CLIMB_SHARE, speed * BIRD_MAX_CLIMB_SHARE);
  flock.x[i] += Math.cos(flock.course[i]) * speed * dt;
  flock.z[i] += Math.sin(flock.course[i]) * speed * dt;
  flock.y[i] += climb * dt;
}

/** Advances every bird of the flock by dt seconds. */
export function stepFlock(flock, dt, clockS) {
  moveCenter(flock, clockS);
  for (let i = 0; i < flock.count; i++) stepBird(flock, i, dt, clockS);
}

/** Moves the flock's home (a flock round a boat follows it). */
export function moveFlockHome(flock, x, z) {
  flock.homeX = x;
  flock.homeZ = z;
}
