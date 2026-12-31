// Every aircraft, vehicle and missile of the game, built in code. buildModels() makes one prototype of each kind;
// makeModel() hands out cheap copies that share geometry and materials; animateModel() turns what moves.
// The shapes live in models-mi24.js, models-air.js, models-ground.js and models-shots.js; the toolkit and the
// paint in models-kit.js and models-paint.js. The enemy's vehicles the designer has made are models-units.js's.
import { THREE } from './three.js';
import { initPaint, charred } from './models-paint.js';
import { buildMi24, KILL_MARKS } from './models-mi24.js';
import { AIR_BUILDERS } from './models-air.js';
import { GROUND_BUILDERS } from './models-ground.js';
import { buildShot, SHOT_KINDS } from './models-shots.js';
import { UNIT_KINDS, buildUnits, makeUnit, unitInfo } from './models-units.js';

const BUILDERS = { mi24: buildMi24, ...AIR_BUILDERS, ...GROUND_BUILDERS };
for (const kind of SHOT_KINDS) BUILDERS[kind] = () => buildShot(kind);
/** Every kind there is a model of: 'mi24', the keys of AIR and GROUND in config.js, and the missiles. */
export const MODEL_KINDS = [...Object.keys(BUILDERS), ...UNIT_KINDS];

const BLADES_GONE_AT = 0.72;          // rotor speed share at which single blades can no longer be told apart
const DISC_FROM = 0.25, DISC_FULL = 0.85, DISC_OPACITY = 0.9;
const DROOP_LEFT_AT_SPEED = 0.08;     // standing blades hang; turning, they fly out nearly flat
const BEACON_PERIOD_S = 1.3, BEACON_ON_S = 0.14;
const DEFAULT_KILL_MARKS = 12;

const prototypes = {};
const infos = {};

/** Builds one prototype per kind. Call once at boot, after the renderer exists. */
export function buildModels() {
  initPaint();
  const box = new THREE.Box3(), size = new THREE.Vector3();
  for (const kind of Object.keys(BUILDERS)) {
    if (prototypes[kind]) continue;
    const proto = BUILDERS[kind]();
    proto.userData.kind = kind;
    proto.updateMatrixWorld(true);
    box.setFromObject(proto).getSize(size);
    const info = proto.userData.info || {};
    infos[kind] = {
      lengthM: size.z, spanM: size.x, heightM: size.y,
      muzzle: info.muzzle || [0, 0, -size.z / 2], pylons: info.pylons || [], exhausts: info.exhausts || [], lights: info.lights || [],
    };
    delete proto.userData.info;
    proto.traverse(takeShadows);
    prototypes[kind] = proto;
  }
  buildUnits(prototypes.geran2);
  for (const kind of UNIT_KINDS) infos[kind] = unitInfo(kind);
}

/** Solid parts throw shadows and take them; the blur of a rotor and the lamps do neither. */
function takeShadows(node) {
  if (!node.isMesh) return;
  const solid = !node.material.userData.blur && !node.material.isMeshBasicMaterial;
  node.castShadow = solid;
  node.receiveShadow = solid;
}

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** What turns in a copy: each spinning pivot with its blades and its blur disc (whose material is the copy's own). */
function findSpinners(group) {
  const spinners = [];
  group.traverse(node => {
    const spin = node.userData.spin;
    if (!spin) return;
    const spinner = { node, axis: spin.axis, radS: spin.radS, drive: spin.drive, droop: !!spin.droop, blades: null, disc: null, angle: 0 };
    for (const child of node.children) {
      if (child.name === 'blades') spinner.blades = child;
      if (child.name === 'disc') { spinner.disc = child; child.material = child.material.clone(); }
    }
    spinners.push(spinner);
  });
  return spinners;
}

/**
 * A copy of a kind's model: a THREE.Group, nose along -z, sharing geometry and materials with every other copy.
 * userData.parts names what moves (rotor, rotor2, tailRotor, turret, gun, prop, beacon, kills) where the kind has it.
 */
export function makeModel(kind) {
  if (UNIT_KINDS.includes(kind)) return makeUnit(kind);
  const proto = prototypes[kind];
  if (!proto) throw new Error('No model of kind ' + kind + ' (was buildModels() called?)');
  const group = proto.clone(true);
  const parts = {};
  group.traverse(node => { if (node.name && node !== group && !(node.name in parts)) parts[node.name] = node; });
  group.userData.kind = kind;
  group.userData.parts = parts;
  group.userData.spinners = findSpinners(group);
  if (parts.kills) {
    parts.kills.geometry = parts.kills.geometry.clone();      // each copy shows its own number of marks
    setKillMarks(group, DEFAULT_KILL_MARKS);
  }
  animateModel(group, 0, REST);
  return group;
}
const REST = { rotor: 0, prop: 0, turretYaw: 0, turretPitch: 0, time: 0 };

/**
 * Turns the moving parts of a copy. pose: { rotor: 0..1 share of full rotor speed, prop: 0..1 the same for a
 * propeller or a radar aerial, turretYaw (rad, clockwise from the nose), turretPitch (rad, up from the nose),
 * time (s, for the blinking beacon) }. A share left out counts as full speed.
 */
export function animateModel(group, dt, pose) {
  const data = group.userData, parts = data.parts;
  if (!parts) return;
  const spinners = data.spinners;
  for (let i = 0; i < spinners.length; i++) {
    const spinner = spinners[i];
    const given = pose[spinner.drive];
    const share = given == null ? 1 : given;
    spinner.angle = (spinner.angle + dt * spinner.radS * share) % (Math.PI * 2);
    spinner.node.rotation[spinner.axis] = spinner.angle;
    if (spinner.blades) {
      spinner.blades.visible = share < BLADES_GONE_AT;
      if (spinner.droop) spinner.blades.scale.y = 1 - (1 - DROOP_LEFT_AT_SPEED) * Math.min(1, share);
    }
    if (spinner.disc) {
      const opacity = DISC_OPACITY * smooth(DISC_FROM, DISC_FULL, share);
      spinner.disc.visible = opacity > 0.01;
      spinner.disc.material.opacity = opacity;
    }
  }
  if (parts.turret) parts.turret.rotation.y = -(pose.turretYaw || 0);
  if (parts.gun) parts.gun.rotation.x = pose.turretPitch || 0;
  if (parts.beacon) parts.beacon.visible = ((pose.time || 0) % BEACON_PERIOD_S) < BEACON_ON_S;
}

/**
 * Where things are on a kind's model, in model space (metres, nose -z): { lengthM, spanM, heightM,
 * muzzle: [x, y, z], pylons: [[x, y, z], ...], exhausts: [[x, y, z], ...], lights: [{ at, colour, name, blink }] }.
 */
export function modelInfo(kind) {
  return infos[kind];
}

/** Shows `count` kill marks on the nose of a Mi-24 copy (0 .. KILL_MARKS). */
export function setKillMarks(group, count) {
  const kills = group.userData.parts && group.userData.parts.kills;
  if (!kills) return;
  const shown = Math.max(0, Math.min(KILL_MARKS, Math.floor(count)));
  kills.geometry.setDrawRange(0, shown * 6);
  kills.visible = shown > 0;
}

const burntMaterials = new Map();
function burnt(material) {
  if (!burntMaterials.has(material.uuid)) burntMaterials.set(material.uuid, charred(material));
  return burntMaterials.get(material.uuid);
}

/**
 * A burnt-out copy of a model for a dead vehicle or a wreck on the ground: the same shapes, charred black,
 * lamps out, rotors still. Nothing in it moves, so animateModel leaves it alone.
 */
export function wreckOf(group) {
  if (group.userData.unit) return makeUnit(group.userData.kind, true);
  const wreck = group.clone(true);
  const gone = [];
  wreck.traverse(node => {
    if (!node.isMesh) return;
    if (node.material.userData.blur || node.material.isMeshBasicMaterial) gone.push(node);
    else node.material = burnt(node.material);
    if (node.name === 'blades') { node.visible = true; node.scale.y = 1; }
  });
  for (const node of gone) node.parent.remove(node);
  wreck.userData = { kind: group.userData.kind, wreck: true };
  return wreck;
}

export { KILL_MARKS };
export { dimLamps } from './models-paint.js';
export { dimUnits, footOf, isShown, leaveAsItWas, poseUnit, restUnit } from './models-units.js';
