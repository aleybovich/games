// The fuel truck at work, drawn: the truck, its driver, the nozzle and the hose, each one draw call (actor.js), and the shade under the driver's boots, put
// where model/tanker-act.js says they are at the visit's moment. Everything is made while the game loads; with no
// visit nothing of it is in the picture.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { env } from './env.js';
import { makeActor, makeHose, glowActors } from './actor.js';
import { wheelDust, lampHalo } from './fx.js';
import * as TRUCK from '../model/actors/fuel-truck.js';
import * as PERSON from '../model/actors/person.js';
import * as NOZZLE from '../model/actors/nozzle.js';
import { layCropsFlat } from './scenery-flora.js';
import { newAct, tankerAct, laidFlat, newFlat, SEAT } from '../model/tanker-act.js';
import { posePerson, leadHand } from '../model/person-rig.js';

const SEEN_M = 3000;
const REEL_R_M = 0.215;               // hose paid out over this is how far the reel has turned
const DOWN_RAD = 1.045;               // how far the nozzle hangs down when it is carried
const STEER_TURNS = 7;                // the steering wheel turns so much more than the wheels
const BEACON_RAD_S = 6;
const ANKLE = PERSON.JOINTS.ankleL.at;
const DOOR_PULL = [0.933, 1.612, 1.347];         // where the driver's hand finds the door from inside
const SLING = [-0.347, 1.539, -0.009];           // where the hose lies over the shoulder, by the chest
const DRAGGED = 30, SLUNG = 10;       // points of the hose: truck to shoulder, shoulder to nozzle
const LAMP_DAY = 0.5, LAMP_NIGHT = 0.4, BEACON_DAY = 1.6, BEACON_NIGHT = 1.3;
const WORK_LIGHT = 0.1;               // at night they work by lamplight: this much of their own colour shows without any other light

let truck = null, person = null, nozzle = null, hose = null, feet = null;
let warming = false;
const act = newAct(), posed = {}, flat = newFlat();
const p = new THREE.Vector3(), q = new THREE.Vector3(), from = new THREE.Vector3(), end = new THREE.Vector3(), shoulder = new THREE.Vector3();
const footAt = new THREE.Matrix4(), turned = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
/** For the ear: whether the truck is there, how far from the eye, and how fast (0..1). */
export const truckNoise = { on: false, distanceM: 0, pace: 0 };

export function initTanker() {
  truck = makeActor(TRUCK, { variant: 0 }, { reachM: 5.6, turning: ['beacon'] });
  person = makeActor(PERSON, { variant: 0 }, { reachM: 1.6 });
  nozzle = makeActor(NOZZLE, { variant: 1 }, { reachM: 1.4 });
  hose = makeHose(DRAGGED + SLUNG + 1, NOZZLE.HOSE_RADIUS_M, NOZZLE.HOSE_COLOUR, 20);
  feet = { mesh: shadeUnderFoot() };
  for (const one of [truck, person, nozzle, hose, feet]) gfx.scene.add(one.mesh);
}
/** The sun's shadow picture is too coarse for the last hand's breadth over the ground: a soft dark spot under each boot stands in for it. */
export function shadeUnderFoot(boots = 2, reachM = 1.5) {
  const geometry = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2), count = geometry.attributes.position.count;
  const colour = new Float32Array(count * 4);
  colour[3] = 1;                                 // (dark in the middle, nothing at the rim)
  geometry.setAttribute('color', new THREE.BufferAttribute(colour, 4));
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), boots);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), reachM);
  mesh.visible = false;
  return mesh;
}
/** Puts them on the ground where the boots are, leaning as the ground does, smaller under a boot that is lifted. */
function drawShade(map) {
  const at = act.person, { mesh } = feet;
  mesh.visible = !at.aboard;
  if (!mesh.visible) return;
  mesh.position.set(at.x, at.y, at.z);
  q.set(map.heightAt(at.x - 0.4, at.z) - map.heightAt(at.x + 0.4, at.z), 0.8, map.heightAt(at.x, at.z - 0.4) - map.heightAt(at.x, at.z + 0.4)).normalize();
  mesh.quaternion.setFromUnitVectors(UP, q).multiply(turned.setFromAxisAngle(UP, at.turn));
  for (let i = 0; i < 2; i++) {
    p.set(ANKLE[0] * (i ? -1 : 1), ANKLE[1], ANKLE[2]);
    person.at(i ? 'ankleR' : 'ankleL', p);
    const size = 1 - 0.8 * Math.min(1, Math.max(0, p.y + posed.root[1] - ANKLE[1]) / 0.12);
    mesh.setMatrixAt(i, footAt.makeScale(0.2 * size, 1, 0.34 * size).setPosition(p.x, 0.015, p.z + 0.05));
  }
  mesh.instanceMatrix.needsUpdate = true;
}
const show = on => { for (const one of [truck, person, nozzle, hose, feet]) one.mesh.visible = on; };
/** While the game loads: the frames drawn now have everything of it before the eye, so that its shaders are ready when it comes. */
export function warmTanker(on) { 
  warming = on;
  if (on) return;
  show(false);
  for (const one of [truck, person, nozzle, hose, feet]) one.mesh.frustumCulled = true;
}
function standBeforeEye() {
  show(true);
  p.set(0, 0, -14).applyQuaternion(gfx.camera.quaternion).add(gfx.camera.position);
  for (const one of [truck, person, nozzle, hose, feet]) { one.mesh.position.copy(p); one.mesh.frustumCulled = false; }
}

const lerp = (a, b, t) => a + (b - a) * t;
const ease = v => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };

function drawTruck(time) {
  const { mesh, joints } = truck, at = act.truck;
  mesh.position.set(at.x, at.y, at.z);
  mesh.rotation.set(at.pitch, at.turn, at.roll);
  mesh.updateMatrixWorld();
  joints.body.rotation.set(at.rockX, 0, at.rockZ);
  joints.doorL.rotation.y = -TRUCK.DOOR_OPEN * at.door;
  joints.cabinetDoor.rotation.y = TRUCK.CABINET_OPEN * at.cabinet;
  joints.reel.rotation.x = at.paid / REEL_R_M;
  joints.beacon.rotation.y = time * BEACON_RAD_S % (2 * Math.PI);
  joints.steeringWheel.rotation.z = -at.steer * STEER_TURNS;
  joints.steerL.rotation.y = joints.steerR.rotation.y = at.steer;
  const roll = at.wheel % (2 * Math.PI);
  joints.wheelFL.rotation.x = joints.wheelML.rotation.x = joints.wheelRL.rotation.x = roll;
  joints.wheelFR.rotation.x = joints.wheelMR.rotation.x = joints.wheelRR.rotation.x = roll;
  truck.settle();
}
function drawPerson(map) {
  const { mesh, joints } = person, at = act.person;
  posePerson(at, posed);
  if (at.pull > 0) {
    truck.at('doorL', p.set(DOOR_PULL[0], DOOR_PULL[1], DOOR_PULL[2]));
    leadHand(posed.joints, p.x - SEAT[0], p.y - SEAT[1], p.z - SEAT[2], at.pull);
  }
  for (const name in joints) { const r = posed.joints[name]; joints[name].rotation.set(r[0], r[1], r[2]); }
  person.settle();
  const [rx, ry, rz] = posed.root, sin = Math.sin(at.turn), cos = Math.cos(at.turn);
  mesh.position.set(at.x + rx * cos + rz * sin, at.y + ry, at.z - rx * sin + rz * cos);
  mesh.quaternion.setFromAxisAngle(UP, at.turn + posed.yaw);
  if (at.aboard) {
    // in the truck's frame, and off its lean as the feet come to the ground
    q.set(mesh.position.x, 0, mesh.position.z).applyMatrix4(truck.mesh.matrixWorld);
    const drop = map.heightAt(q.x, q.z) - q.y;
    mesh.position.applyMatrix4(truck.mesh.matrixWorld);
    mesh.position.y += drop * (1 - at.seated);
    turned.setFromAxisAngle(UP, act.truck.turn).multiply(mesh.quaternion);
    mesh.quaternion.premultiply(truck.mesh.quaternion).slerp(turned, 1 - at.seated);
  }
  mesh.updateMatrixWorld();
}
function drawNozzle() {
  const { mesh } = nozzle, at = act.nozzle;
  mesh.visible = at.out;
  if (!at.out) return;
  if (at.held) {
    person.point('handR', mesh.position).applyMatrix4(person.mesh.matrixWorld);
    mesh.rotation.set(DOWN_RAD * at.sling + at.tilt, act.person.turn, 0);
  } else {
    truck.point('nozzleRest', mesh.position).applyMatrix4(truck.mesh.matrixWorld);
    mesh.quaternion.copy(truck.mesh.quaternion);
  }
  mesh.updateMatrixWorld();
}
/**
 * The hose: out of the truck, down to the ground, along it in an easy bend toward the truck's tail, and up again to
 * the driver's shoulder and over it to the nozzle; at the filler it falls straight from the nozzle.
 */
function drawHose(map) {
  const { mesh, path } = hose;
  mesh.visible = act.nozzle.out;
  if (!mesh.visible) return;
  mesh.position.copy(truck.mesh.position);
  truck.point('hoseOut', from).applyMatrix4(truck.mesh.matrixWorld);
  nozzle.point('hoseEnd', end).applyMatrix4(nozzle.mesh.matrixWorld);
  const sling = act.nozzle.held ? act.nozzle.sling : 0;
  person.at('chest', shoulder.set(SLING[0], SLING[1], SLING[2])).applyMatrix4(person.mesh.matrixWorld);
  shoulder.lerpVectors(end, shoulder, sling);
  const flat = Math.hypot(shoulder.x - from.x, shoulder.z - from.z), slack = 0.28 + Math.min(0.8, flat * 0.36), r = NOZZLE.HOSE_RADIUS_M;
  const backX = -Math.sin(act.truck.turn), backZ = -Math.cos(act.truck.turn), ox = mesh.position.x, oy = mesh.position.y, oz = mesh.position.z;
  const upA = from.y - map.heightAt(from.x, from.z) - r, upB = shoulder.y - map.heightAt(shoulder.x, shoulder.z) - r;
  let k = 0;
  for (let i = 0; i <= DRAGGED; i++) {
    const f = i / DRAGGED, out = slack * Math.sin(f * Math.PI);
    const x = lerp(from.x, shoulder.x, f) + backX * out, z = lerp(from.z, shoulder.z, f) + backZ * out;
    path[k++] = x - ox;
    path[k++] = map.heightAt(x, z) + r + upA * Math.pow(1 - f, 2 + flat * 2) + upB * Math.pow(f, 2 + flat * 1.54) - oy;
    path[k++] = z - oz;
  }
  for (let i = 1; i <= SLUNG; i++) {
    const f = i / SLUNG;
    path[k++] = lerp(shoulder.x, end.x, f) - ox;
    path[k++] = lerp(shoulder.y, end.y, f) + 0.069 * Math.sin(Math.PI * f) * sling - oy;
    path[k++] = lerp(shoulder.z, end.z, f) - oz;
  }
  hose.update();
}
function drawLamps(time) {
  const beam = Math.max(0, Math.cos(time * BEACON_RAD_S)) ** 6, night = env.night;
  glowActors(lerp(LAMP_DAY, LAMP_NIGHT, night), lerp(BEACON_DAY, BEACON_NIGHT, night) * (0.12 + beam), WORK_LIGHT * night);
  if (night < 0.2) return;
  for (let side = 0; side < 2; side++) {
    truck.point(side ? 'headlightR' : 'headlightL', p).applyMatrix4(truck.mesh.matrixWorld);
    lampHalo(p.x, p.y, p.z, 0.8, 0.6 * night, 0.5 * night, 0.34 * night);
  }
  p.set(0, 2.78, 1.25).applyMatrix4(truck.mesh.matrixWorld);
  lampHalo(p.x, p.y, p.z, 1.1, 0.9 * night * beam, 0.36 * night * beam, 0.05 * night * beam);
}

/**
 * Every frame. heli: as it is now; tanker: the visit (state.tanker, or a replay's), or null; map: for the ground; eye: the camera's
 * place; dt: simulated time that passed (0: nothing raises dust); time: the clock the beacon turns by.
 */
export function drawTanker(heli, tanker, map, eye, dt, time) {
  truckNoise.on = false;
  if (warming) { standBeforeEye(); return; }
  if (tanker) tankerAct(tanker, map, act);
  layCropsFlat(flat, laidFlat(heli, tanker, act, flat));
  if (!tanker || !truck) { if (truck && truck.mesh.visible) show(false); return; }
  const at = act.truck, distance = Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z);
  truck.mesh.visible = person.mesh.visible = distance < SEEN_M;
  if (distance >= SEEN_M) { nozzle.mesh.visible = hose.mesh.visible = feet.mesh.visible = false; return; }
  drawTruck(time);
  drawPerson(map);
  drawShade(map);
  drawNozzle();
  drawHose(map);
  drawLamps(time);
  truckNoise.on = true; truckNoise.distanceM = distance; truckNoise.pace = at.speed / 12;
  if (dt > 0 && at.speed > 2) {
    const sin = Math.sin(at.turn), cos = Math.cos(at.turn), x = at.x - sin * 3.2, z = at.z - cos * 3.2;
    wheelDust(x, map.heightAt(x, z), z, sin * at.speed, cos * at.speed, Math.min(1, at.speed / 10), dt);
  }
}
