// The moments the help's pictures show, as data, and how one becomes something the HUD's painter can paint: a
// made-up `game` (the same plain state a real flight has), the camera the flight would see it through, and the
// window it is painted for. A scene says where things are on the picture (pixels across from straight ahead and
// above the horizon) and how far away they are, so a picture is composed the same on a phone and on a desktop and
// stays composed when the framing of the flight screen changes; the distances that make a point (inside the gun's
// reach, where a rocket salvo is led) are taken from the rules, so a picture cannot go on showing what a changed
// constant no longer allows (tests/unit/help.test.js steps the weapons through every scene). Pure: no DOM.
import { WORDS } from '../model/words.js';
import { AAM, AIR, GROUND, GUN, HELI, LOAD, AUTOLAND, MISSILE } from '../model/config.js';
import { newState, newEntity, newShot } from '../model/state.js';
import { CHASE, restFovDeg, chaseLookDown, isUpright } from '../model/framing.js';
import { STICK } from '../model/stick.js';
import { rocketWindow } from '../model/weapon-facts.js';

const DEG = Math.PI / 180;
const KMH = 3.6;
const BLINK_ON_S = 10;               // a time at which everything that blinks is lit
const FAR_M = 1e6;

/** Open, level country at sea level: what every scene is flown over. */
export const STAGE_MAP = { heightAt: () => 0, lineOfSight: () => true, isWater: () => false };

const DRONE = 'geran2';
const lockReachM = AAM.LOCK_RANGE_M[AIR[DRONE].heat];
const rockets = rocketWindow(DRONE) || { minM: 300, maxM: 600 };
const droneKmh = AIR[DRONE].speedMs * KMH;

/**
 * The scenes. A thing in one is { id, kind, rangeM, marked } and where it is: `across` and `above` (pixels on the
 * picture from the point straight ahead on the horizon; a thing on the ground has only `across`), or `bearingDeg`
 * (right of the nose) and `upM` for what is out of view. `courseDeg` is which way it flies, right of our heading.
 * A thing that is `clear` moves to the nearest place where it and its marks stand on no instrument: the picture of
 * the whole screen has them all, wherever a screen's shape puts them.
 */
export const SCENES = {
  // the whole flight screen: a drone ahead with the lock closing, a base near enough to land at, a radar looking
  screen: {
    heli: { kmh: 180, aglM: 150, fuel: 0.72, hull: 0.86, lock: 0.8 },
    things: [{ id: 'drone', kind: DRONE, rangeM: lockReachM * 0.8, across: -70, above: -24, marked: true, clear: true }],
    bases: [{ id: 'base', name: WORDS.sceneBases[1], rangeM: AUTOLAND.RANGE_M * 0.8, across: 84 }],
    nav: 'base',
    warn: { radar: 1, bearingDeg: -70 },
    objective: 'Shoot down every Geran before it reaches the port',
    context: 'land',
    stick: { x: 0.3, y: 0.6, touchOnly: true },
  },
  // from the front seat (the only view with a path marker): nose down a little and climbing, so the nose mark and
  // the path marker stand apart
  own: {
    view: 'cockpit',
    heli: { kmh: 200, aglM: 260, climbMs: 4.5, pitchDeg: -4 },
  },
  places: {
    heli: { kmh: 170, aglM: 120 },
    bases: [
      { id: 'pad', name: WORDS.sceneBases[0], rangeM: 3400, across: 84 },
      { id: 'field', name: WORDS.sceneBases[1], rangeM: 7600, across: -150 },
    ],
    nav: 'pad',
  },
  // (the truck is further off than rockets are thrown: nearer, the rockets' ring would come up, one more mark to
  // wonder at in a picture that is not about it)
  contacts: {
    heli: { kmh: 170, aglM: 140 },
    things: [
      { id: 'flyer', kind: DRONE, rangeM: 3800, across: -100, above: 26 },
      { id: 'truck', kind: 'truck', rangeM: MISSILE.ROCKET_ASSIST_MAX_M * 1.2, across: -44 },
    ],
  },
  // the target has gone past and the nav point is off to the side: arrows on the circle round the helicopter
  arrows: {
    heli: { kmh: 150, aglM: 140 },
    things: [{ id: 'drone', kind: DRONE, rangeM: 900, bearingDeg: -128, upM: 30, marked: true }],
    bases: [{ id: 'base', name: WORDS.sceneBases[1], rangeM: 6200, bearingDeg: 62 }],
    nav: 'base',
  },
  // dead astern of a drone, inside the missile's reach and beyond the gun's: the lock closes, and has closed
  // (high enough over the nose mark that the gun's circle has room for its name under the closing lock)
  locking: {
    heli: { kmh: droneKmh, aglM: 220, lock: 0.6 },
    things: [{ id: 'drone', kind: DRONE, rangeM: lockReachM * 0.85, across: -8, above: 70, marked: true }],
  },
  locked: {
    heli: { kmh: droneKmh, aglM: 220, lock: 1 },
    things: [{ id: 'drone', kind: DRONE, rangeM: (GUN.RANGE_M + lockReachM) / 2, across: -8, above: 70, marked: true }],
  },
  // a drone crossing close in front, nearer than the missile can lock: the bracket and the gun's circle stand apart
  gun: {
    heli: { kmh: 120, aglM: 200, gunHeat: 0.45, firing: true },
    things: [{ id: 'drone', kind: DRONE, rangeM: AAM.MIN_RANGE_M * 0.85, across: -22, above: 40, courseDeg: 90, marked: true }],
  },
  // a marked truck nearly ahead: the ring is on it, bright
  rocketsGround: {
    heli: { kmh: 170, aglM: 60, pitchDeg: -3.5 },
    things: [{ id: 'truck', kind: 'truck', rangeM: 1500, across: -44, marked: true }],
  },
  // dead astern of a drone and keeping pace, in the middle of the rockets' window: everything is on at once
  rocketsDrone: {
    heli: { kmh: droneKmh, aglM: 220, lock: 1 },
    things: [{ id: 'drone', kind: DRONE, rangeM: rockets.minM + (rockets.maxM - rockets.minM) * 0.45, across: -6, above: 46, marked: true }],
  },
  // a heat seeker on its way in
  missile: {
    heli: { kmh: 190, aglM: 110 },
    shots: [{ id: 'missile', kind: 'samIr', rangeM: 1700, across: -66, above: -6 }],
  },
  // a radar on the ground looks from ahead and to the right
  radar: {
    heli: { kmh: 190, aglM: 110 },
    warn: { radar: 1, bearingDeg: 50 },
  },
  // a thumb (or the mouse) on the stick, pushed forward and a little right
  stick: {
    heli: { kmh: 140, aglM: 90 },
    bases: [{ id: 'base', name: WORDS.sceneBases[1], rangeM: AUTOLAND.RANGE_M * 0.7, bearingDeg: 100 }],
    context: 'land',
    stick: { x: 0.45, y: 0.7 },
  },
};

/**
 * The window the picture of the whole screen is painted for: as wide as the picture, so the HUD in it is as large
 * as in flight, and of the shape the player's own screen has, so the instruments stand where theirs do. Only a
 * tall phone's picture is cut shorter, to what the help can show at once, and never below the shape at which the
 * layout still has sky between its instruments. figW: the picture's width; viewH: the height the help can show;
 * realW, realH: the player's window.
 */
const UPRIGHT_MIN_ASPECT = 1.7;
export function helpScreen(figW, viewH, realW, realH) {
  const W = Math.round(figW), full = W * realH / Math.max(1, realW);
  if (!isUpright(realW, realH)) return { W, H: Math.round(full) };
  return { W, H: Math.round(Math.min(full, Math.max(W * UPRIGHT_MIN_ASPECT, viewH))) };
}
/**
 * How much smaller than life that picture is shown: on an upright phone it is made a little smaller rather than
 * taller than the help shows at once, so the whole screen is seen whole (never so small that its words are hard to
 * read); 1 on a wide screen. screen: from helpScreen; viewH: the height the help can show.
 */
const WHOLE_MIN_SCALE = 0.85;
export function wholeScale(screen, viewH) {
  if (!isUpright(screen.W, screen.H)) return 1;
  return Math.min(1, Math.max(WHOLE_MIN_SCALE, viewH / screen.H));
}

/* ---------- the camera ---------- */

/**
 * The view a scene is seen through: the chase camera at rest as game/camera.js aims it (model/framing.js), holding
 * the helicopter where the layout puts it (`layout.heliShare`, as the flight's camera does), or the front seat.
 * Returns { project(x, y, z, out), horizonY, focal, eye, spot(across, above) -> unit direction }.
 */
function sceneCamera(heli, view, layout) {
  const { W, H } = layout;
  const fov = restFovDeg(W, H);
  const focal = H / 2 / Math.tan(fov * DEG / 2);
  const seat = view === 'cockpit';
  const yaw = heli.yaw;
  const pitch = seat ? heli.pitch : -chaseLookDown(Math.atan2(CHASE.UP_M, CHASE.BACK_M), fov, layout.heliShare);
  const back = seat ? 0 : CHASE.BACK_M, up = seat ? 0 : CHASE.UP_M;
  const eye = { x: heli.x - Math.sin(yaw) * back, y: heli.y + up, z: heli.z + Math.cos(yaw) * back };
  const f = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
  const r = { x: Math.cos(yaw), y: 0, z: Math.sin(yaw) };
  const u = { x: -Math.sin(yaw) * Math.sin(pitch), y: Math.cos(pitch), z: Math.cos(yaw) * Math.sin(pitch) };
  const horizonY = H / 2 + Math.tan(pitch) * focal;
  function project(x, y, z, out) {
    const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z;
    const depth = dx * f.x + dy * f.y + dz * f.z;
    const w = Math.abs(depth) < 1e-6 ? 1e-6 : depth;        // dividing by a negative depth mirrors the point, as three.js does
    out.x = W / 2 + (dx * r.x + dy * r.y + dz * r.z) / w * focal;
    out.y = H / 2 - (dx * u.x + dy * u.y + dz * u.z) / w * focal;
    out.behind = depth < 1;
    return out;
  }
  /** The direction through the point `across` pixels right of straight ahead and `above` pixels over the horizon. */
  function spot(across, above) {
    const sx = across / focal, sy = (H / 2 - (horizonY - above)) / focal;
    const x = f.x + r.x * sx + u.x * sy, y = f.y + r.y * sx + u.y * sy, z = f.z + r.z * sx + u.z * sy;
    const length = Math.hypot(x, y, z);
    return { x: x / length, y: y / length, z: z / length };
  }
  return { project, horizonY, focal, eye, spot };
}

/* ---------- from a scene to a game ---------- */

/** Where a thing of a scene is in the world: `rangeM` from the helicopter, on the picture where the scene says. */
function placeOf(item, heli, camera, onGround) {
  if (item.bearingDeg !== undefined) {
    const bearing = heli.yaw + item.bearingDeg * DEG;
    return { x: heli.x + Math.sin(bearing) * item.rangeM, y: onGround ? 0 : heli.y + (item.upM || 0), z: heli.z - Math.cos(bearing) * item.rangeM };
  }
  const dir = camera.spot(item.across || 0, onGround ? 0 : item.above || 0);
  if (onGround) {
    const flat = Math.hypot(dir.x, dir.z) || 1;
    return { x: heli.x + dir.x / flat * item.rangeM, y: 0, z: heli.z + dir.z / flat * item.rangeM };
  }
  // along that line of sight, as far from the helicopter (not from the camera behind it) as the scene says
  const ox = camera.eye.x - heli.x, oy = camera.eye.y - heli.y, oz = camera.eye.z - heli.z;
  const b = ox * dir.x + oy * dir.y + oz * dir.z, c = ox * ox + oy * oy + oz * oz - item.rangeM * item.rangeM;
  const along = -b + Math.sqrt(Math.max(0, b * b - c));
  return { x: camera.eye.x + dir.x * along, y: camera.eye.y + dir.y * along, z: camera.eye.z + dir.z * along };
}

/** Every box of the layout that something in the view should keep off, by name. */
export const INSTRUMENTS = ['status', 'heading', 'log', 'warn', 'scope', 'range', 'mapTag', 'wing', 'speed', 'alt', 'bView', 'bMenu', 'ctx', 'liftUp', 'liftDown',
  'gun', 'msl', 'rkt', 'flr', 'tgt', 'ammo'];
const CLEAR = { SIDE_PX: 34, UP_PX: 30, DOWN_PX: 32, NOSE_PX: 26, STEP_PX: 4 };      // the room a marked target's bracket, lock and its words under it take
const touching = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** The place nearest the one a `clear` thing asks for where it and its marks touch no instrument, the helicopter or the nose mark. */
function clearPlace(item, layout, camera) {
  const taken = [...INSTRUMENTS, 'heli', 'rest'].map(name => layout[name]).filter(Boolean);
  taken.push({ x: layout.W / 2 - CLEAR.NOSE_PX, y: camera.horizonY - CLEAR.NOSE_PX, w: CLEAR.NOSE_PX * 2, h: CLEAR.NOSE_PX * 2 });
  const wantX = layout.W / 2 + item.across, wantY = camera.horizonY - item.above;
  let best = null, nearest = Infinity;
  for (let y = CLEAR.UP_PX; y < layout.H - CLEAR.DOWN_PX; y += CLEAR.STEP_PX) {
    for (let x = CLEAR.SIDE_PX; x < layout.W - CLEAR.SIDE_PX; x += CLEAR.STEP_PX) {
      const away = Math.hypot(x - wantX, y - wantY);
      if (away >= nearest) continue;
      const room = { x: x - CLEAR.SIDE_PX, y: y - CLEAR.UP_PX, w: CLEAR.SIDE_PX * 2, h: CLEAR.UP_PX + CLEAR.DOWN_PX };
      if (taken.some(box => touching(room, box))) continue;
      nearest = away;
      best = { x, y };
    }
  }
  return best ? { ...item, across: best.x - layout.W / 2, above: camera.horizonY - best.y } : item;
}

function stageHeli(sim, spec) {
  const heli = sim.heli;
  heli.landed = false;
  heli.rotor = 1;
  heli.yaw = (spec.headingDeg === undefined ? 300 : spec.headingDeg) * DEG;
  heli.speed = (spec.kmh || 0) / KMH;
  heli.agl = spec.aglM || 100;
  heli.y = heli.agl + HELI.GEAR_HEIGHT_M;
  heli.vs = spec.climbMs || 0;
  heli.pitch = (spec.pitchDeg === undefined ? -2 : spec.pitchDeg) * DEG;
  heli.fuelL = HELI.FUEL_L * (spec.fuel === undefined ? 0.8 : spec.fuel);
  heli.hp = HELI.HP * (spec.hull === undefined ? 1 : spec.hull);
  heli.gunHeat = spec.gunHeat || 0;
  heli.firing = !!spec.firing;
  heli.gun = Math.round(LOAD.GUN_ROUNDS * (spec.firing ? 0.8 : 1));
  if (spec.rockets !== undefined) heli.rockets = spec.rockets;
  return heli;
}
function stageThing(sim, item, camera) {
  const heli = sim.heli;
  const air = !!AIR[item.kind], spec = AIR[item.kind] || GROUND[item.kind];
  const ent = newEntity(sim.nextId++, item.kind, air ? 'air' : spec.sea ? 'sea' : 'ground', 'ru');
  Object.assign(ent, placeOf(item, heli, camera, !air));
  ent.yaw = heli.yaw + (item.courseDeg || 0) * DEG;
  ent.speed = air ? spec.speedMs : 0;
  ent.vx = Math.sin(ent.yaw) * ent.speed;
  ent.vz = -Math.cos(ent.yaw) * ent.speed;
  ent.hp = ent.maxHp = spec.hp;
  ent.seen = true;
  sim.ents.push(ent);
  if (item.marked) {
    heli.targetId = ent.id;
    heli.lockKind = air ? 'aam' : 'atgm';
  }
  return ent;
}
function stageShot(sim, item, camera) {
  const shot = newShot(sim.nextId++, item.kind, 0);
  Object.assign(shot, placeOf(item, sim.heli, camera, false));
  shot.target = -1;
  sim.shots.push(shot);
  return shot;
}
function stageBase(sim, item, camera) {
  const base = { id: item.id, name: item.name, kind: 'farp', ...placeOf(item, sim.heli, camera, true), headingDeg: 0, closedUntil: 0 };
  sim.bases.push(base);
  return base;
}
/** A thumb on the stick: on the resting patch beside the lift pair where the layout has one, else low on the side the lift is not. */
function stageStick(input, stick, layout) {
  const rest = layout.rest;
  const x = rest ? rest.x + rest.w / 2 : layout.W * 0.3, y = rest ? rest.y + rest.h / 2 : layout.H * 0.7;
  Object.assign(input, { stick: true, stickX: x, stickY: y, knobX: x + stick.x * STICK.REACH_PX, knobY: y - stick.y * STICK.REACH_PX });
}

/**
 * Stages a scene for a layout (model/hud-layout.js: flightLayout): the `game` the HUD's painter reads, the camera's
 * `project`, its `horizonY`, and `points`: where each named thing of the scene is in the world.
 */
export function stage(scene, layout) {
  const sim = newState(7);
  const heli = stageHeli(sim, scene.heli || {});
  const view = scene.view || 'chase';
  const camera = sceneCamera(heli, view, layout);
  const points = {};
  for (const item of scene.things || []) points[item.id] = stageThing(sim, item.clear ? clearPlace(item, layout, camera) : item, camera);
  for (const item of scene.shots || []) points[item.id] = stageShot(sim, item, camera);
  for (const item of scene.bases || []) points[item.id] = stageBase(sim, item, camera);
  heli.lock = heli.targetId ? (scene.heli && scene.heli.lock) || 0 : 0;
  const warn = scene.warn || {};
  heli.warn = { radar: warn.radar || 0, missiles: sim.shots.length, bearing: heli.yaw + (warn.bearingDeg || 0) * DEG };
  if (sim.shots.length) heli.warn.bearing = Math.atan2(sim.shots[0].x - heli.x, -(sim.shots[0].z - heli.z));
  sim.t = 95;
  sim.score = 0;
  sim.mission = { id: 'help', phase: 1, t: sim.t, objectives: scene.objective ? [{ text: scene.objective, done: false, failed: false }] : [], result: '' };
  const nav = scene.nav ? points[scene.nav] : null;
  const game = {
    staged: true, mode: 'flight', paused: false, time: BLINK_ON_S, view, sim, map: STAGE_MAP,
    settings: { fuel: 'game', leftHand: !!layout.leftHand },
    nav: nav ? { x: nav.x, z: nav.z, name: nav.name } : null,
    input: { stick: false, stickX: 0, stickY: 0, knobX: 0, knobY: 0 },
    replay: { t: 0, from: 0, to: 0, playing: false, pose: null },
    context: scene.context || '',
  };
  if (scene.stick && (layout.touch || !scene.stick.touchOnly)) stageStick(game.input, scene.stick, layout);
  return { game, project: camera.project, horizonY: camera.horizonY, points };
}

/** The point far ahead that a direction (heading, and elevation over the horizon, in radians) shows on the picture. */
export function farPoint(heli, yaw, elevation) {
  const flat = Math.cos(elevation) * FAR_M;
  return { x: heli.x + Math.sin(yaw) * flat, y: heli.y + Math.sin(elevation) * FAR_M, z: heli.z - Math.cos(yaw) * flat };
}
