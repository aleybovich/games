// The enemy's vehicles, stacks and field buildings, and our own air defence, in the designer's models (model/actors), as
// models.js hands models out. Each is one draw call however much of it turns: a rig of joints (actor.js) that wears one of its kind's
// geometries, which all of the kind share and which are made once, while the game loads: near and far, whole and burnt
// out, and each of its looks. A launcher has a second call for the drones on its rack.
import { THREE } from './three.js';
import { actorGeometry, makeRig, glowActors } from './actor.js';
import { AIMS, RACK_UP_RAD, RAILS } from '../model/unit-rig.js';
import * as TOR from '../model/actors/tor.js';
import * as PANTSIR from '../model/actors/pantsir.js';
import * as STRELA from '../model/actors/strela.js';
import * as RADAR from '../model/actors/radar-station.js';
import * as LAUNCHER from '../model/actors/drone-launcher.js';
import * as LORRY from '../model/actors/supply-lorry.js';
import * as DUMP from '../model/actors/ammo-dump.js';
import * as SHED from '../model/actors/drone-shed.js';
import * as COMMAND from '../model/actors/command-post.js';
import * as GUN_TRUCK from '../model/actors/gun-truck.js';
import * as GEPARD from '../model/actors/gepard.js';
import * as SAM_LAUNCHER from '../model/actors/sam-launcher.js';
import * as SAM_RADAR from '../model/actors/sam-radar.js';
import * as JAMMER from '../model/actors/jammer.js';
import * as FPV from '../model/actors/fpv.js';
import * as F16 from '../model/actors/f16.js';
import * as INTERCEPTOR from '../model/actors/interceptor.js';
import * as STAND from '../model/actors/interceptor-stand.js';
import * as T72 from '../model/actors/tank-t72.js';
import * as LEOPARD from '../model/actors/tank-leopard.js';
import * as BMP from '../model/actors/ifv-bmp.js';
import * as M113 from '../model/actors/apc-m113.js';
import * as GUN_PIT from '../model/actors/gun-pit.js';
import * as MORTAR_PIT from '../model/actors/mortar-pit.js';
import * as SQUAD from '../model/actors/squad.js';
import * as TRENCH from '../model/actors/trench-kit.js';
import * as WORKS from '../model/actors/field-works.js';
import { LAYS, laidOut } from '../model/ground/rows.js';
import { GUARD } from '../model/config.js';

// The module of the dumps paints its second look, the rocket boxes, in the colours it has for what is burnt out: these are the
// whole ones in their place (the crater that is left of a stack has none of them).
const UNBURNT = { 0x393635: 0x49563b, 0x524b43: 0x64704c, 0x242425: 0x333f2e, 0x71665a: 0x828471, 0x834932: 0x796c50 };

/**
 * looks: the variants of its module a kind comes in (an entity's `look` picks one); burnt: the one that is left of it;
 * spin: [joint, rad/s] of an aerial that goes round; reachM: nothing of it is farther than this from a metre over its origin;
 * px: pixels a metre of it is on the screen down to which it is drawn whole, under that its body alone (else NEAR_PX): what has
 * large parts that the body alone lacks keeps them longer; repaint: colours to change; also: more joints that go round as `spin` does;
 * rest: angles about x that joints have while nothing moves them; options: more for its module's build(); least: pixels a metre under
 * which it is not drawn at all; foot: how far from its middle it feels how the ground lies, [along, across].
 */
const KINDS = {
  tor: { module: TOR, looks: [0], burnt: 1, spin: ['searchRadar', 3], reachM: 6.5 },
  pantsir: { module: PANTSIR, looks: [0], burnt: 1, spin: ['searchRadar', 3], reachM: 8 },
  strela: { module: STRELA, looks: [0], burnt: 1, spin: null, reachM: 5.5 },
  radar: { module: RADAR, looks: [0], burnt: 1, spin: ['aerial', 0.63], reachM: 13, px: 0.7 },
  launcher: { module: LAUNCHER, looks: [0], burnt: 1, spin: null, reachM: 8 },
  truck: { module: LORRY, looks: [0, 2], burnt: 1, spin: null, reachM: 6 },
  depot: { module: DUMP, looks: [0, 1], burnt: 3, spin: null, reachM: 9, px: 1.2, repaint: UNBURNT },
  bunker: { module: DUMP, looks: [2], burnt: 2, spin: null, reachM: 9 },
  shed: { module: SHED, looks: [0], burnt: 1, spin: null, reachM: 13, px: 0.9 },
  command: { module: COMMAND, looks: [0], burnt: 1, spin: null, reachM: 9 },
  // ours
  guntruck: { module: GUN_TRUCK, looks: [0], burnt: 1, spin: null, reachM: 5, px: 1.6 },
  gepard: { module: GEPARD, looks: [0], burnt: 1, spin: ['searchRadar', 5], reachM: 6, px: 1.6 },
  samlauncher: { module: SAM_LAUNCHER, looks: [0], burnt: 1, spin: null, reachM: 10, rest: { canisters: GUARD.TUBES_RAD } },
  samradar: { module: SAM_RADAR, looks: [0], burnt: 1, spin: ['aerial', 1.6], reachM: 10 },
  interceptor: { module: INTERCEPTOR, looks: [0], spin: ['prop1', 60], also: ['prop2', 'prop3', 'prop4'], axis: 'z', reachM: 2, px: 30 },
  fpv: { module: FPV, looks: [0], spin: ['prop1', 60], also: ['prop2', 'prop3', 'prop4'], axis: 'y', reachM: 1, px: 30 },
  f16: { module: F16, looks: [0], spin: null, reachM: 9 },
  jammer: { module: JAMMER, looks: [0], burnt: 1, spin: null, reachM: 7 },
  stand: { module: STAND, looks: [0], burnt: 1, spin: null, reachM: 4 },
  // the ground war's, theirs and ours (model/front-field.js: modelOf)
  tank: { module: T72, looks: [0], burnt: 1, spin: null, reachM: 8, options: { cage: true } },
  leopard: { module: LEOPARD, looks: [0], burnt: 1, spin: null, reachM: 8 },
  ifv: { module: BMP, looks: [0], burnt: 1, spin: null, reachM: 6 },
  m113: { module: M113, looks: [0], burnt: 1, spin: null, reachM: 5 },
};
for (const [whose, theirs] of [['us', false], ['them', true]]) {
  const mine = theirs ? '' : 'us', add = (kind, module, options, rest) => { KINDS[kind] = { module, looks: [0], burnt: 1, spin: null, options: { theirs, ...options }, ...rest }; };
  add('gunpit' + mine, GUN_PIT, {}, { reachM: 8 });
  add('mortar' + mine, MORTAR_PIT, {}, { reachM: 5, px: 5 });
  add('nest' + mine, WORKS, { piece: 'nest' }, { reachM: 6, px: 5 });
  add('dugout' + whose, TRENCH, { piece: 'dugout' }, { reachM: 7, px: 3, least: 0.25 });
  add('crates' + whose, WORKS, { piece: 'crates' }, { reachM: 6, px: 5, least: 0.4 });
  for (const piece of ['kneeling', 'lying', 'walking']) add(piece + whose, SQUAD, { piece }, { reachM: 9, px: 6, least: 0.8 });
  add('walking' + whose + '2', SQUAD, { piece: 'walking', step: 1 }, { reachM: 9, px: 6, least: 0.8 });
  for (const piece of ['teeth', 'wire']) add(piece + whose, laidOut(WORKS, piece), {}, { reachM: 52, px: piece === 'wire' ? 6 : 2.5, least: piece === 'wire' ? 0.8 : 0.35, foot: [3, 40] });
  for (let lay = 0; lay < LAYS; lay++) add('trench' + whose + lay, laidOut(TRENCH, lay), {}, { reachM: 52, px: 2.5, least: 0.2, foot: [4, 36] });
}
export const UNIT_KINDS = Object.keys(KINDS);

const NEAR_PX = 2, KEEP = 0.88;        // see px above; and it changes back only when it is smaller by this
const RACK_SEEN_PX = 0.35;             // a drone on a rack is a pixel then
const TURRET_RAD_S = 1.3, TILT_RAD_S = 0.6, RACK_RAD_S = 0.12;
const LAMP_DAY = 0.5, LAMP_NIGHT = 0.4;
const TURN = 2 * Math.PI;

const cut = {};                        // kind -> { near: [geometry a look], far: [...], burntNear, burntFar }
let racks = null;                      // number of drones -> their geometry (the corners are shared)
let rackPaint = null;

/** Makes every geometry. geran: the game's own drone, standing (models.js). */
export function buildUnits(geran) {
  for (const kind of UNIT_KINDS) {
    if (cut[kind]) continue;
    const { module, looks, burnt, repaint, options } = KINDS[kind], make = (variant, detail) => actorGeometry(module, { ...options, variant, detail }, [], repaint);
    cut[kind] = { near: looks.map(look => make(look, true)), far: looks.map(look => make(look, false)), burntNear: burnt ? make(burnt, true) : null, burntFar: burnt ? make(burnt, false) : null };
  }
  if (!racks) buildRacks(geran);
}
/** The drones as one geometry, the lowest first, each showing one more of its corners than the one before. In the rack joint's own frame, noses along +z. */
function buildRacks(geran) {
  const parts = [], [, pivotY, pivotZ] = LAUNCHER.JOINTS.rack.at;
  geran.updateMatrixWorld(true);
  geran.traverse(node => {
    if (!node.isMesh || node.material.userData.blur || node.material.isMeshBasicMaterial) return;
    parts.push((node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone()).applyMatrix4(node.matrixWorld));
    rackPaint = node.material;
  });
  const each = parts.reduce((sum, part) => sum + part.attributes.position.count, 0), whole = new THREE.BufferGeometry();
  for (const name of Object.keys(parts[0].attributes)) {
    const { itemSize, normalized, array } = parts[0].attributes[name], out = new THREE.BufferAttribute(new array.constructor(each * RAILS.length * itemSize), itemSize, normalized);
    let from = 0;
    for (let rail = 0; rail < RAILS.length; rail++) for (const part of parts) { out.array.set(part.attributes[name].array, from); from += part.attributes[name].array.length; }
    whole.setAttribute(name, out);
  }
  const { position, normal } = whole.attributes;
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = LAUNCHER.POINTS[RAILS[Math.floor(i / each)]].at;
    position.setXYZ(i, x - position.getX(i), y - pivotY + position.getY(i), z - pivotZ - position.getZ(i));
    normal.setXYZ(i, -normal.getX(i), normal.getY(i), -normal.getZ(i));
  }
  whole.computeBoundingSphere();
  racks = [null];
  for (let n = 1; n <= RAILS.length; n++) {
    const geometry = new THREE.BufferGeometry();
    for (const name of Object.keys(whole.attributes)) geometry.setAttribute(name, whole.attributes[name]);
    geometry.boundingSphere = whole.boundingSphere;
    geometry.setDrawRange(0, each * n);
    racks.push(geometry);
  }
}

/** A copy of a kind: a group with its nose along -z, as every model of the game. */
export function makeUnit(kind, wreck = false) {
  const spec = KINDS[kind], group = new THREE.Group();
  const rig = makeRig(spec.module, wreck ? cut[kind].burntNear : cut[kind].near[0], spec.reachM, 'field');
  rig.mesh.visible = true;
  rig.mesh.rotation.y = Math.PI;
  group.add(rig.mesh);
  const unit = {
    spec, rig, wreck, near: true, wheels: Object.keys(rig.joints).filter(name => name.startsWith('wheel')).map(name => rig.joints[name]),
    aim: AIMS[kind] || null, spin: spec.spin ? [spec.spin[0], ...(spec.also || [])].map(name => rig.joints[name]) : null, rack: null, drones: null, moved: true,
  };
  if (kind === 'launcher' && !wreck) {
    // the rack's drones hang on a pivot of the scene's, turned with the rig's joint
    unit.rack = new THREE.Group();
    unit.rack.position.fromArray(LAUNCHER.JOINTS.rack.at);
    unit.drones = new THREE.Mesh(racks[RAILS.length], rackPaint);
    unit.drones.castShadow = unit.drones.receiveShadow = true;
    unit.rack.add(unit.drones);
    rig.mesh.add(unit.rack);
    tilt(unit, -RACK_UP_RAD);
  }
  rest(unit);
  rig.settle();
  group.userData.kind = kind;
  group.userData.unit = unit;
  return group;
}
function rest({ spec, rig }) { for (const name in spec.rest) rig.joints[name].rotation.x = spec.rest[name]; }
function tilt(unit, angle) {
  unit.rig.joints.rack.rotation.x = unit.rack.rotation.x = angle;
  unit.moved = true;
}
/** One step of an angle toward another, the short way round. */
function toward(angle, goal, most) {
  const off = (goal - angle) % TURN, short = off > Math.PI ? off - TURN : off < -Math.PI ? off + TURN : off;
  return angle + Math.max(-most, Math.min(most, short));
}

/** Back to rest, for the next vehicle that takes this copy. */
export function restUnit(group) {
  const { unit } = group.userData;
  for (const name in unit.rig.joints) unit.rig.joints[name].rotation.set(0, 0, 0);
  if (unit.rack) tilt(unit, -RACK_UP_RAD);
  rest(unit);
  unit.moved = true;
}
/** Whether a kind is drawn at all at so many pixels a metre; and how far from its middle it feels the ground, or null. */
export const isShown = (kind, px) => px >= (KINDS[kind].least || 0);
export const footOf = kind => KINDS[kind].foot || null;
/** What is left of a vehicle stands as it stood when it was hit: its turret, its wheels. */
export function leaveAsItWas(group, before) {
  const from = before.userData.unit.rig.joints, to = group.userData.unit;
  for (const name in to.rig.joints) if (name !== 'rack') to.rig.joints[name].rotation.copy(from[name].rotation);
  to.moved = true;
}

/**
 * Every frame. pose: { px (pixels a metre of it is on the screen), look, load (drones on the rack), rolled (metres it has gone
 * since the last frame), aims (whether it follows a target) and then turret, tilt: the joints' angles for it (unit-rig.js: aimAt) }.
 */
export function poseUnit(group, dt, pose) {
  const { unit } = group.userData, { spec, rig, wreck, aim } = unit, set = cut[group.userData.kind];
  unit.near = pose.px > (spec.px || NEAR_PX) * (unit.near ? KEEP : 1);
  const look = (pose.look || 0) % spec.looks.length;
  rig.mesh.geometry = wreck ? (unit.near ? set.burntNear : set.burntFar) : (unit.near ? set.near : set.far)[look];
  if (!wreck) {
    if (pose.rolled) {
      const turn = pose.rolled / spec.module.WHEEL_RADIUS_M;
      for (const wheel of unit.wheels) wheel.rotation.x = (wheel.rotation.x + turn) % TURN;
      unit.moved = true;
    }
    if (dt > 0) {
      if (unit.spin) { for (const joint of unit.spin) joint.rotation[spec.axis || 'y'] = (joint.rotation[spec.axis || 'y'] + dt * spec.spin[1]) % TURN; unit.moved = true; }
      if (aim) swing(unit, dt, pose);
      if (unit.rack) lift(unit, dt, pose.load);
    }
    if (unit.rack) {
      unit.drones.visible = pose.load > 0 && pose.px > RACK_SEEN_PX;
      if (unit.drones.visible) unit.drones.geometry = racks[pose.load];
    }
  }
  if (unit.moved) rig.settle();
  unit.moved = false;
}
/** The turret follows its target, and stays where it last pointed; what tips on it comes back to rest. */
function swing(unit, dt, pose) {
  const turret = unit.rig.joints[unit.aim.turret].rotation, arms = unit.rig.joints[unit.aim.tilt].rotation;
  if (pose.aims) turret.y = toward(turret.y, pose.turret, TURRET_RAD_S * dt);
  arms.x = toward(arms.x, pose.aims ? pose.tilt : 0, TILT_RAD_S * dt);
  unit.moved = true;
}
/** An empty rack is let down. */
function lift(unit, dt, load) {
  const goal = load > 0 ? -RACK_UP_RAD : 0, now = unit.rack.rotation.x;
  if (now !== goal) tilt(unit, toward(now, goal, RACK_RAD_S * dt));
}
/** How bright their lamps are: every frame, with how much night it is (0..1). */
export const dimUnits = night => glowActors(LAMP_DAY + (LAMP_NIGHT - LAMP_DAY) * night, 0, 0, 'field');

/** How large a kind is, in metres, and how many triangles it has near and far. */
export function unitInfo(kind) {
  const [near] = cut[kind].near, [far] = cut[kind].far, count = geometry => geometry.attributes.position.count / 3;
  const { min, max } = new THREE.Box3().setFromBufferAttribute(near.attributes.position);
  return { lengthM: max.z - min.z, spanM: max.x - min.x, heightM: max.y - min.y, muzzle: [0, max.y, min.z], pylons: [], exhausts: [], lights: [], triangles: count(near), farTriangles: count(far) };
}
