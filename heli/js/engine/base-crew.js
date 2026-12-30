// The ground crew of a forward base, drawn: its three people, the trolley and the rocket in the loader's hands are one
// actor (actor.js) and so one draw call, put where model/crew-act.js says they are. Everything is made while the game
// loads. Close to the eye they are at the designer's full detail; far off the designer's own plain version stands in.
import { THREE } from './three.js';
import { makeActor, facesOf } from './actor.js';
import { shadeUnderFoot } from './tanker.js';
import * as PERSON from '../model/actors/crew-person.js';
import * as BASE_KIT from '../model/actors/base-kit.js';
import { KIT } from '../model/farps.js';
import { newCrewAct, crewAct, LOADS } from '../model/crew-act.js';
import { poseCrew, rocketTurned } from '../model/crew-rig.js';
import { inPose } from '../model/crew-way.js';

const PEOPLE = 3, SEEN_M = 800, NEAR_M = 70, REACH_M = 48;
const TALL = [1, 0.965, 1.03];        // no three people are of one height
const ROCKET = { x: -0.0715, y: 0.445, halfM: 0.072, lowM: 0.38, highM: 0.56 };       // one of the trolley's six, as the kit has it
const IN_HAND = [0.27, 0.94], GOES_IN = [0.78, 0.94], GOES_IN_M = 0.7;                // of 'loadRocket': the rocket is off the trolley and in the pod; the last push
const HAND = PERSON.POINTS.handL.at, ANKLE = PERSON.JOINTS.ankleL.at;

let crew = null, near = null, far = null, boots = null;
const act = newCrewAct(), posed = {}, left = new THREE.Vector3(), right = new THREE.Vector3(), p = new THREE.Vector3(), boot = new THREE.Matrix4();

/** Three people, a trolley and one rocket as one module of parts: every person's joints with a number after their names. */
function together() {
  const JOINTS = { cart: { parent: null, at: [0, 0, 0] }, rocket: { parent: null, at: [0, 0, 0] } };
  for (let who = 0; who < PEOPLE; who++) {
    JOINTS['body' + who] = { parent: null, at: [0, 0, 0] };
    for (const [name, { parent, at }] of Object.entries(PERSON.JOINTS)) JOINTS[name + who] = { parent: (parent || 'body') + who, at };
  }
  const lift = (add, faces, from = [0, 0, 0]) => { for (const { colour, tag, points } of faces) add.face(colour, tag, ...points.map(q => [q[0] - from[0], q[1] - from[1], q[2] - from[2]])); };
  const build = (add, options) => {
    for (let who = 0; who < PEOPLE; who++) {
      add.joint('body' + who);
      PERSON.build({ ...add, joint(name) { add.joint((name || 'body') + who); } }, options);
    }
    const all = facesOf(BASE_KIT, { variant: KIT.trolley, detail: options.detail });
    add.joint('cart');
    lift(add, all);
    add.joint('rocket');
    const { x, y, halfM, lowM, highM } = ROCKET;
    lift(add, all.filter(face => face.points.every(q => Math.abs(q[0] - x) < halfM && q[1] > lowM && q[1] < highM)), [x, y, 0]);
  };
  return { JOINTS, POINTS: {}, build };
}
export function makeCrew() {
  const module = together();
  crew = makeActor(module, { detail: true }, { reachM: REACH_M });
  near = crew.mesh.geometry;
  far = makeActor(module, { detail: false }, { reachM: REACH_M }).mesh.geometry;
  boots = shadeUnderFoot(PEOPLE * 2, REACH_M);
  return [crew.mesh, boots];
}
export const crewTriangles = () => [near, far].map(one => one.attributes.position.count / 3);

const share = (v, [from, to]) => { const u = Math.max(0, Math.min(1, (v - from) / (to - from))); return u * u * (3 - 2 * u); };
/** The rocket between the loader's hands: off the trolley, turned end on, and into the pod. */
function drawRocket(heli) {
  const { joints } = crew, man = act.people[LOADS], held = man.move === 'loadRocket' && man.phase > IN_HAND[0] && man.phase < IN_HAND[1];
  joints.rocket.scale.setScalar(held ? 1 : 0);
  if (!held) return;
  crew.at('wristL' + LOADS, left.set(HAND[0], HAND[1], HAND[2]));
  crew.at('wristR' + LOADS, right.set(-HAND[0], HAND[1], HAND[2]));
  const side = inPose(heli, man.x, man.z).right >= 0 ? 1 : -1, on = GOES_IN_M * share(man.phase, GOES_IN);
  joints.rocket.position.addVectors(left, right).multiplyScalar(0.5);
  joints.rocket.position.x += Math.sin(man.turn) * on;
  joints.rocket.position.z += Math.cos(man.turn) * on;
  joints.rocket.rotation.set(0, man.turn - side * Math.PI / 2 * (1 + rocketTurned(man.phase)), 0);
}
function drawBoots(who, person) {
  for (let i = 0; i < 2; i++) {
    crew.at((i ? 'ankleR' : 'ankleL') + who, p.set(ANKLE[0] * (i ? -1 : 1), ANKLE[1], ANKLE[2]));
    const ground = person.y - crew.mesh.position.y, size = 1 - 0.8 * Math.min(1, Math.max(0, p.y - ground - ANKLE[1]) / 0.12);
    boot.makeRotationY(person.turn).scale(left.set(0.2 * size, 1, 0.34 * size)).setPosition(p.x + Math.sin(person.turn) * 0.05, ground + 0.02, p.z + Math.cos(person.turn) * 0.05);
    boots.setMatrixAt(who * 2 + i, boot);
  }
}
/** Every frame. site: the layout of the base nearest the eye; record: state.crew (or a replay's); heli: as it is now; clock: the simulation's; away: metres from the eye. Returns whether they are in the picture. */
export function drawCrew(site, record, heli, clock, map, away) {
  const { mesh, joints } = crew;
  mesh.visible = boots.visible = Boolean(site) && away < SEEN_M;
  if (!mesh.visible) return false;
  crewAct(site, record && record.base === site.crew.base ? record : null, heli, clock, map, act);
  mesh.position.set(site.x, site.y, site.z);
  mesh.geometry = away < NEAR_M ? near : far;
  boots.visible = away < NEAR_M;
  const { cart } = act;
  joints.cart.position.set(cart.x - site.x, cart.y - site.y, cart.z - site.z);
  joints.cart.rotation.set(0, cart.turn, 0);
  act.people.forEach((person, who) => {
    poseCrew(person, posed);
    for (const name in posed.joints) { const r = posed.joints[name]; joints[name + who].rotation.set(r[0], r[1], r[2]); }
    const [rx, ry, rz] = posed.root, sin = Math.sin(person.turn), cos = Math.cos(person.turn), body = joints['body' + who], tall = TALL[who];
    body.position.set(person.x - site.x + (rx * cos + rz * sin) * tall, person.y - site.y + ry * tall, person.z - site.z + (rz * cos - rx * sin) * tall);
    body.rotation.set(0, person.turn, 0);
    body.scale.setScalar(tall);
  });
  crew.settle();
  drawRocket(heli);
  crew.settle();
  if (boots.visible) {
    boots.position.copy(mesh.position);
    act.people.forEach((person, who) => drawBoots(who, person));
    boots.instanceMatrix.needsUpdate = true;
  }
  return true;
}
