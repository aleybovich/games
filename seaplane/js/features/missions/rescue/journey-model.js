// Search and rescue: how one person gets from place to place. A person follows a list of stages, one after the
// other: standing by (hold), making for a point over the beach and through the water (pursue: walking, wading where
// it is shallow, swimming where it is deep), walking a line on a deck or a float (path), and the moves that take a
// moment (act: climbing onto a float, in at a door, a step across a gap). Places can ride on something that moves (a
// frame: the aircraft, the skiff). Nobody is ever moved faster than they could go: speeds have a top and build up,
// bodies turn before they go, and poses blend into each other. Pure: nothing is allocated once a journey is made.
import {
  copyPose, createPose, mixPose, strideLength, strokeSurge, writeIdle, writeMove, writeRow, writeSit, writeSwim, writeTread,
  writeWalk, writeWave,
} from './pose-model.js';

export const PACE = Object.freeze({
  /** top speeds (m/s): on dry ground, on a float or a gunwale, wading chest-deep, swimming */
  walkMs: 1.3,
  narrowMs: 0.75,
  wadeMs: 0.65,
  swimMs: 1.1,
  /** how fast a walker picks up speed and slows (m/s^2), a swimmer the same */
  accelMs2: 1.6,
  /** how fast somebody turns on their feet, and in the water (radians/s) */
  turnRadS: 3.2,
  swimTurnRadS: 1.5,
  /** wading starts in water this deep (m); swimming where it is deeper than swimFromM, until it is shallower than swimBackM */
  wadeFromM: 0.05,
  swimFromM: 1.0,
  swimBackM: 0.82,
  /** getting from the feet onto the belly, and back, takes this long (s) */
  swimBlendS: 0.8,
  /** a pose gives way to the next over this long (s) */
  fadeS: 0.35,
  /** nearing a goal the speed comes down to slowMs + distance * easeRate */
  slowMs: 0.3,
  easeRate: 1.3,
  /** people in the water keep this far apart (m): closer than gapM they slow, at gapStopM they wait */
  gapM: 1.5,
  gapStopM: 0.95,
  /** corners of a walked line are rounded over this much of the way either side (m) */
  cornerM: 0.3,
});

/** What somebody is doing, for the view and the tests. */
export const DOING = Object.freeze({
  IDLE: 'idle', WAVE: 'wave', HAIL: 'hail', WALK: 'walk', WADE: 'wade', SWIM: 'swim', TREAD: 'tread', SIT: 'sit', ROW: 'row',
  MOVE: 'move', GONE: 'gone',
});

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function smooth(t) {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function approach(value, goal, step) {
  return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step);
}

/** The shortest way round from one angle to another, -PI..PI. */
export function angleBetween(from, to) {
  let turn = (to - from) % (Math.PI * 2);
  if (turn > Math.PI) turn -= Math.PI * 2;
  if (turn < -Math.PI) turn += Math.PI * 2;
  return turn;
}

function turnToward(yaw, goal, step) {
  const turn = angleBetween(yaw, goal);
  return Math.abs(turn) <= step ? goal : yaw + Math.sign(turn) * step;
}

/* ---------- frames: things people ride on ---------- */

/**
 * A frame: something with a place and a direction that people stand on (the aircraft's floats, the skiff, a dock).
 * x, z: where it is; yaw: its rotation about the vertical (a THREE rotation.y); y: the height of what is stood on at
 * its origin, rising by `slope` per metre of its own z.
 */
export function createFrame() {
  return { x: 0, y: 0, z: 0, yaw: 0, slope: 0, cos: 1, sin: 0 };
}

export function setFrame(frame, x, y, z, yaw, slope) {
  frame.x = x;
  frame.y = y;
  frame.z = z;
  frame.yaw = yaw;
  frame.slope = slope || 0;
  frame.cos = Math.cos(yaw);
  frame.sin = Math.sin(yaw);
  return frame;
}

/** A point of a frame's own axes in the world: writes out.x, out.z. No frame: the world itself. */
export function toWorld(frame, localX, localZ, out) {
  if (!frame) {
    out.x = localX;
    out.z = localZ;
    return out;
  }
  out.x = frame.x + localX * frame.cos + localZ * frame.sin;
  out.z = frame.z - localX * frame.sin + localZ * frame.cos;
  return out;
}

/** A point of the world in a frame's own axes: writes out.x, out.z. */
export function toLocal(frame, x, z, out) {
  if (!frame) {
    out.x = x;
    out.z = z;
    return out;
  }
  const dx = x - frame.x;
  const dz = z - frame.z;
  out.x = dx * frame.cos - dz * frame.sin;
  out.z = dx * frame.sin + dz * frame.cos;
  return out;
}

function frameHeight(frame, localZ, up) {
  return frame.y + frame.slope * localZ + up;
}

/* ---------- a person ---------- */

/**
 * createMember(index, rand) -> a person: where they are (x, z in the world, yaw their rotation.y, baseY the height of
 * what they stand on or swim in), on what (frame, with their place in it: localX, localZ, localYaw, up), their pose
 * (pose-model.js; its pelvisY is above baseY, times scale), what they are doing (DOING), and their journey.
 */
export function createMember(index, rand) {
  return {
    index,
    offset: rand() * Math.PI * 2,
    tempo: 0.9 + rand() * 0.25,
    scale: 1,
    x: 0, z: 0, yaw: 0, baseY: 0,
    frame: null, localX: 0, localZ: 0, localYaw: 0, up: 0,
    visible: true,
    doing: DOING.IDLE,
    pose: createPose(), aim: createPose(), from: createPose(), spare: createPose(), fade: 1,
    speed: 0, strides: 0, swim: 0, swimming: false, depthM: 0, goalM: Infinity,
    stages: [], stage: 0, stageS: 0, entered: false, arrived: false, seated: false, aboard: false,
  };
}

/** Puts a person somewhere in the world, standing on the ground (or in the water) there. */
export function placeMember(member, x, z, yaw) {
  member.frame = null;
  member.x = x;
  member.z = z;
  member.yaw = yaw;
}

/** Puts a person on a frame: at (localX, localZ) of its axes, `up` above what is stood on there, turned by localYaw. */
export function rideFrame(member, frame, localX, localZ, localYaw, up) {
  member.frame = frame;
  member.localX = localX;
  member.localZ = localZ;
  member.localYaw = localYaw;
  member.up = up || 0;
  followFrame(member);
}

const SPOT = { x: 0, z: 0 };

/** A rider goes where its frame goes. */
function followFrame(member) {
  const frame = member.frame;
  if (!frame) return;
  toWorld(frame, member.localX, member.localZ, SPOT);
  member.x = SPOT.x;
  member.z = SPOT.z;
  member.yaw = frame.yaw + member.localYaw;
  member.baseY = frameHeight(frame, member.localZ, member.up);
}

/** Gives a person a new journey: a list of stages (hold, pursue, path, act, run, gone). */
export function setJourney(member, stages) {
  member.stages = stages;
  member.stage = 0;
  member.entered = false;
  member.arrived = false;
}

/** Has the person come to the end of their journey? */
export function journeyDone(member) {
  return member.stage >= member.stages.length;
}

function startFade(member) {
  copyPose(member.pose, member.from);
  member.fade = 0;
}

function fadePose(member, dt) {
  if (member.fade >= 1) {
    copyPose(member.aim, member.pose);
    return;
  }
  member.fade = Math.min(1, member.fade + dt / PACE.fadeS);
  mixPose(member.from, member.aim, smooth(member.fade), member.pose);
}

const MAX_STAGES_PER_STEP = 4;

/**
 * One step of a person's time. env: { heightAt(x, z), waveAt(x, z), timeS }. A stage that ends hands over to the
 * next at once, which starts from exactly where and how the person is.
 */
export function stepMember(member, env, dt) {
  let left = dt;
  for (let turn = 0; turn < MAX_STAGES_PER_STEP && member.stage < member.stages.length; turn++) {
    const stage = member.stages[member.stage];
    if (!member.entered) {
      member.entered = true;
      member.stageS = 0;
      startFade(member);
      if (stage.enter) stage.enter(member, env);
    }
    const done = stage.step(member, env, left);
    member.stageS += left;
    if (!done) break;
    member.stage++;
    member.entered = false;
    left = 0;
  }
  fadePose(member, dt);
}

/* ---------- on the ground and in the water ---------- */

/** Wading or swimming? Deep water puts a person on their belly, shallow water back on their feet, not in a blink. */
function feelWater(member, env, dt) {
  const ground = env.heightAt(member.x, member.z);
  const water = env.waveAt(member.x, member.z);
  member.depthM = Math.max(0, water - ground);
  member.swimming = member.depthM > (member.swimming ? PACE.swimBackM : PACE.swimFromM);
  member.swim = approach(member.swim, member.swimming ? 1 : 0, dt / PACE.swimBlendS);
  // the feet leave the bottom where it drops away: the body is carried by the water from there
  const footing = Math.max(ground, water - PACE.swimFromM - 0.1);
  member.baseY = footing + (water - footing) * smooth(member.swim);
}

/** The top speed on foot in water this deep (m/s). */
function footSpeed(depthM) {
  const wade = clamp01((depthM - PACE.wadeFromM) / (PACE.swimFromM - PACE.wadeFromM));
  return PACE.walkMs + (PACE.wadeMs - PACE.walkMs) * wade;
}

function footDoing(member) {
  if (member.speed < 0.12) return DOING.IDLE;
  return member.depthM > PACE.wadeFromM ? DOING.WADE : DOING.WALK;
}

/** Standing poses by name (what a hold asks for). */
const STANDING = Object.freeze({
  [DOING.IDLE]: (pose, timeS, member) => writeIdle(pose, timeS, member),
  [DOING.WAVE]: (pose, timeS, member) => writeWave(pose, timeS, member, 0),
  [DOING.HAIL]: (pose, timeS, member) => writeWave(pose, timeS, member, 1),
  [DOING.SIT]: (pose, timeS, member) => writeSit(pose, timeS, member),
  [DOING.ROW]: (pose, timeS) => writeRow(pose, timeS),
});

/**
 * The pose of somebody on the ground or in the water who may be moving: standing as `standing` asks, walking or
 * wading by the way covered, treading water or swimming, each blended into the next by speed and depth.
 */
function writeAfoot(member, env, standing) {
  const aim = member.aim;
  STANDING[standing](aim, env.timeS, member);
  const moving = clamp01(member.speed / 0.4);
  if (moving > 0) mixPose(aim, writeWalk(member.spare, member.strides, member.depthM, false), smooth(moving), aim);
  member.doing = member.speed < 0.12 ? standing : footDoing(member);
  if (member.swim <= 0) return;
  const afloat = writeTread(member.spare, env.timeS, member);
  if (moving > 0) mixPose(afloat, writeSwim(STROKE, env.timeS, member), smooth(moving), afloat);
  mixPose(aim, afloat, smooth(member.swim), aim);
  if (member.swim > 0.5) member.doing = member.speed > 0.25 ? DOING.SWIM : DOING.TREAD;
}

const STROKE = createPose();

/**
 * hold({ doing, until, face }): stays where it is (on its frame, if it rides one). doing: a DOING name or
 * (member, env) -> name (in deep water it treads water whatever is asked); until(member, env) -> true ends the
 * stage (default: never); face(member, env, out) -> a point to turn toward (default: stays as it is).
 */
export function hold(options) {
  const look = { x: 0, z: 0 };
  let last = null;

  function wanted(member, env) {
    return typeof options.doing === 'function' ? options.doing(member, env) : options.doing || DOING.IDLE;
  }

  function turn(member, env, dt) {
    if (!options.face || !options.face(member, env, look)) return;
    const goal = Math.atan2(look.x - member.x, look.z - member.z);
    const yaw = turnToward(member.yaw, goal, PACE.turnRadS * 0.5 * dt);
    if (member.frame) member.localYaw += yaw - member.yaw;
    member.yaw = yaw;
  }

  function step(member, env, dt) {
    const doing = wanted(member, env);
    if (doing !== last) {
      if (last !== null) startFade(member);
      last = doing;
    }
    member.speed = approach(member.speed, 0, PACE.accelMs2 * dt);
    if (member.frame) {
      followFrame(member);
      STANDING[doing](member.aim, env.timeS, member);
      member.doing = doing;
    } else {
      feelWater(member, env, dt);
      writeAfoot(member, env, doing);
    }
    turn(member, env, dt);
    return options.until ? options.until(member, env) : false;
  }

  return {
    enter() {
      last = null;
    },
    step,
  };
}

/**
 * pursue({ target, arriveM, mayGo, ahead }): makes for a point in the world over the ground and through the water,
 * on foot while it can, swimming where it must. target(member, env, out) -> writes out.x, out.z (it may move;
 * returning false says this is only a point on the way, not the place to arrive at);
 * arriveM: this close is there; mayGo(member, env) -> false: wait here (default: always go); ahead(member, env) ->
 * how far the nearest person in front is (m; Infinity: nobody), so that people do not swim into each other.
 */
export function pursue(options) {
  const goal = { x: 0, z: 0 };

  function topSpeed(member, env) {
    const swim = PACE.swimMs * strokeSurge(env.timeS, member);
    const top = footSpeed(member.depthM) + (swim - footSpeed(member.depthM)) * smooth(member.swim);
    const gap = options.ahead ? options.ahead(member, env) : Infinity;
    return top * clamp01((gap - PACE.gapStopM) / (PACE.gapM - PACE.gapStopM));
  }

  function step(member, env, dt) {
    feelWater(member, env, dt);
    const there = options.target(member, env, goal) !== false;
    const dx = goal.x - member.x;
    const dz = goal.z - member.z;
    member.goalM = Math.hypot(dx, dz);
    const go = !options.mayGo || options.mayGo(member, env);
    const turnRate = PACE.turnRadS + (PACE.swimTurnRadS - PACE.turnRadS) * member.swim;
    if (go && member.goalM > 0.05) member.yaw = turnToward(member.yaw, Math.atan2(dx, dz), turnRate * dt);
    const facing = Math.max(0, Math.cos(angleBetween(member.yaw, Math.atan2(dx, dz))));
    const want = go ? Math.min(topSpeed(member, env), PACE.slowMs + member.goalM * PACE.easeRate) * facing : 0;
    member.speed = approach(member.speed, want, PACE.accelMs2 * dt);
    const moved = Math.min(member.speed * dt, member.goalM);
    member.x += Math.sin(member.yaw) * moved;
    member.z += Math.cos(member.yaw) * moved;
    member.strides += moved / (strideLength(member.depthM, false) * member.scale);
    writeAfoot(member, env, DOING.IDLE);
    return there && member.goalM <= options.arriveM;
  }

  return {
    enter(member) {
      member.frame = null;
      member.goalM = Infinity;
    },
    step,
  };
}

/* ---------- walking a line ---------- */

/**
 * path({ frame, points, speedMs, narrow, ahead, up }): walks a line on a frame (a deck, a float; null: the world).
 * points(member, env, out) fills out (an array) with the corners x0, z0, x1, z1, ... in the frame's own axes, after
 * where the person stands; speedMs: the top speed; narrow: a float or a gunwale; ahead(member) -> how far the
 * person in front on the same line is (m; Infinity: nobody); up: the height above the frame's deck (default 0).
 */
export function path(options) {
  const corners = [];
  const lengths = [];
  const at = { x: 0, z: 0 };
  const before = { x: 0, z: 0 };
  const after = { x: 0, z: 0 };
  let total = 0;
  let along = 0;

  function measure() {
    total = 0;
    lengths.length = 0;
    for (let i = 0; i + 3 < corners.length; i += 2) {
      const length = Math.hypot(corners[i + 2] - corners[i], corners[i + 3] - corners[i + 1]);
      lengths.push(length);
      total += length;
    }
  }

  /** The point `distance` along the line: writes out.x, out.z. */
  function pointAt(distance, out) {
    let left = Math.max(0, Math.min(total, distance));
    for (let leg = 0; leg < lengths.length; leg++) {
      const length = lengths[leg];
      if (left <= length || leg === lengths.length - 1) {
        const share = length > 0 ? Math.min(1, left / length) : 1;
        out.x = corners[leg * 2] + (corners[leg * 2 + 2] - corners[leg * 2]) * share;
        out.z = corners[leg * 2 + 1] + (corners[leg * 2 + 3] - corners[leg * 2 + 1]) * share;
        return out;
      }
      left -= length;
    }
    out.x = corners[0];
    out.z = corners[1];
    return out;
  }

  /** Where the walker is: the line with its corners cut (the middle of a short chord), so a turn is a curve. */
  function walkerAt(distance, out) {
    const reach = Math.min(PACE.cornerM, distance, total - distance);
    pointAt(distance - reach, before);
    pointAt(distance + reach, after);
    out.x = (before.x + after.x) / 2;
    out.z = (before.z + after.z) / 2;
    return out;
  }

  /** 1 when the walker faces the way the line goes on, less while it still has to turn (it turns before it goes). */
  function facing(member) {
    pointAt(along + PACE.cornerM + 0.1, after);
    const dx = after.x - member.localX;
    const dz = after.z - member.localZ;
    if (Math.hypot(dx, dz) < 0.02) return 1;
    return Math.max(0.15, Math.cos(angleBetween(member.localYaw, Math.atan2(dx, dz))));
  }

  function enter(member, env) {
    const frame = options.frame || null;
    toLocal(frame, member.x, member.z, at);
    const localYaw = member.yaw - (frame ? frame.yaw : 0);
    rideFrame(member, frame, at.x, at.z, localYaw, options.up || 0);
    corners.length = 0;
    corners.push(at.x, at.z);
    options.points(member, env, corners);
    measure();
    along = 0;
  }

  function step(member, env, dt) {
    const top = options.speedMs || PACE.walkMs;
    const left = total - along;
    const gap = options.ahead ? options.ahead(member) : Infinity;
    const room = clamp01((gap - PACE.gapStopM) / (PACE.gapM - PACE.gapStopM));
    const ease = Math.sqrt(2 * PACE.accelMs2 * Math.max(0, left)) + 0.04;
    member.speed = approach(member.speed, Math.min(top * room * facing(member), ease), PACE.accelMs2 * dt);
    const moved = Math.min(member.speed * dt, left);
    along += moved;
    walkerAt(along, at);
    const dx = at.x - member.localX;
    const dz = at.z - member.localZ;
    if (Math.hypot(dx, dz) > 1e-5) member.localYaw = turnToward(member.localYaw, Math.atan2(dx, dz), PACE.turnRadS * dt);
    member.localX = at.x;
    member.localZ = at.z;
    if (member.frame) followFrame(member);
    else walkWorld(member, env);
    member.strides += moved / (strideLength(0, Boolean(options.narrow)) * member.scale);
    writeIdle(member.aim, env.timeS, member);
    const moving = smooth(member.speed / 0.4);
    if (moving > 0) mixPose(member.aim, writeWalk(member.spare, member.strides, 0, Boolean(options.narrow)), moving, member.aim);
    member.doing = member.speed < 0.12 ? DOING.IDLE : DOING.WALK;
    return total - along <= 0.01;
  }

  function walkWorld(member, env) {
    member.x = member.localX;
    member.z = member.localZ;
    member.yaw = member.localYaw;
    member.baseY = env.heightAt(member.x, member.z);
  }

  return { enter, step };
}

/* ---------- moves ---------- */

/**
 * act({ move, backward, frame, to }): a move that takes a moment (pose-model.js MOVES), from where the person is to
 * a place on a frame (null: the world). to(member, env, out) -> writes out.x, out.z (the frame's own axes), out.up
 * (above its deck) and out.yaw (in its axes: the way the person faces through the move). Both ends may be moving:
 * the person is carried from the one to the other.
 */
export function act(options) {
  const way = { across: 0, up: 0 };
  const goal = { x: 0, z: 0, up: 0, yaw: 0 };
  const start = { frame: null, x: 0, z: 0, up: 0, baseY: 0, yaw: 0 };
  const a = { x: 0, z: 0 };
  const b = { x: 0, z: 0 };
  let at = 0;

  function enter(member, env) {
    start.frame = member.frame;
    start.x = member.frame ? member.localX : member.x;
    start.z = member.frame ? member.localZ : member.z;
    start.up = member.up;
    start.baseY = member.baseY;
    start.yaw = member.yaw;
    goal.up = 0;
    options.to(member, env, goal);
    at = 0;
  }

  function startHeight() {
    return start.frame ? frameHeight(start.frame, start.z, start.up) : start.baseY;
  }

  function goalHeight(env) {
    const frame = options.frame;
    if (frame) return frameHeight(frame, goal.z, goal.up);
    return env.heightAt(b.x, b.z) + goal.up;
  }

  function step(member, env, dt) {
    at = Math.min(1, at + dt / options.move.seconds);
    writeMove(member.aim, options.move, at, Boolean(options.backward), way);
    toWorld(start.frame, start.x, start.z, a);
    toWorld(options.frame || null, goal.x, goal.z, b);
    member.x = a.x + (b.x - a.x) * way.across;
    member.z = a.z + (b.z - a.z) * way.across;
    const from = startHeight();
    member.baseY = from + (goalHeight(env) - from) * way.up;
    const faces = (options.frame ? options.frame.yaw : 0) + goal.yaw;
    member.yaw = start.yaw + angleBetween(start.yaw, faces) * smooth(at / 0.3);
    member.speed = 0;
    member.doing = DOING.MOVE;
    if (at < 1) return false;
    rideFrame(member, options.frame || null, goal.x, goal.z, goal.yaw, goal.up);
    if (!options.frame) placeMember(member, b.x, b.z, faces);
    return true;
  }

  return { enter, step };
}

/** run(fn): does fn(member, env) once and is over. */
export function run(fn) {
  return {
    step(member, env) {
      fn(member, env);
      return true;
    },
  };
}

/**
 * again(test, back): where test(member, env) is true the journey goes `back` stages back and does them once more
 * (somebody whose way has changed under them sets off again); else it goes on.
 */
export function again(test, back) {
  return {
    step(member, env) {
      if (test(member, env)) member.stage -= back + 1;
      return true;
    },
  };
}

/**
 * skip(test, ahead): where test(member, env) is true the journey leaves out the next `ahead` stages (a way that is
 * only taken sometimes); else it goes on with them.
 */
export function skip(test, ahead) {
  return {
    step(member, env) {
      if (test(member, env)) member.stage += ahead;
      return true;
    },
  };
}

/** gone(): the person is in the cabin, out of sight; their journey ends here. */
export function gone() {
  return run(member => {
    member.visible = false;
    member.doing = DOING.GONE;
  });
}
