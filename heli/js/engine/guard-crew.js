// The people of the post of our air defence nearest the eye (model/guard-posts.js): the gunner behind a truck's guns and
// one beside it who watches the sky; at a launch frame the pilot at the screen and the one who readies the drones. One
// actor, so one draw call, made while the game loads. The movements are the designer's (actors/gunner-moves.js).
import { makeActor } from './actor.js';
import * as PERSON from '../model/actors/crew-person.js';
import * as TRUCK from '../model/actors/gun-truck.js';
import * as STAND from '../model/actors/interceptor-stand.js';
import { MOVES, pose } from '../model/actors/gunner-moves.js';
import { GUARD } from '../model/config.js';
import { pointOf } from '../model/unit-rig.js';

const PEOPLE = 2, SEEN_M = 500, NEAR_M = 60, REACH_M = 12, MELT_PER_S = 9, FIRES_S = 0.4;
const BESIDE = { left: 2.5, ahead: -0.9 }, READIER = { left: 0.914, ahead: 1.85 };
let actor = null, near = null, far = null, post = '';
const shown = [], want = {}, spot = { x: 0, y: 0, z: 0 };

function together() {
  const JOINTS = { seat: { parent: null, at: [0, 0, 0] } };
  for (let who = 0; who < PEOPLE; who++) {
    JOINTS['body' + who] = { parent: null, at: [0, 0, 0] };
    for (const [name, { parent, at }] of Object.entries(PERSON.JOINTS)) JOINTS[name + who] = { parent: (parent || 'body') + who, at };
  }
  const build = (add, options) => {
    for (let who = 0; who < PEOPLE; who++) {
      add.joint('body' + who);
      PERSON.build({ ...add, joint(name) { add.joint((name || 'body') + who); } }, options);
    }
    add.joint('seat');
    add.box(0, 0.2, -0.04, 0.46, 0.4, 0.4, 0x59633f, 'body');
    add.box(0, 0.41, -0.04, 0.48, 0.03, 0.42, 0x3f4730, 'body');
  };
  return { JOINTS, POINTS: {}, build };
}
export function makeGuardCrew() {
  const module = together();
  actor = makeActor(module, { detail: true }, { reachM: REACH_M });
  near = actor.mesh.geometry;
  far = makeActor(module, { detail: false }, { reachM: REACH_M }).mesh.geometry;
  return actor.mesh;
}

/** Where somebody stands, which way he faces, and what he does: into the actor, melting from what he did before. */
function put(who, at, x, y, z, turn, move, phase, dt) {
  const { joints } = actor, body = joints['body' + who], fresh = !shown[who];
  pose(move, phase, want);
  const now = shown[who] || (shown[who] = { root: [0, 0, 0], turn, joints: {} }), k = fresh ? 1 : Math.min(1, dt * MELT_PER_S);
  for (let i = 0; i < 3; i++) now.root[i] += (want.root[i] - now.root[i]) * k;
  now.turn += Math.atan2(Math.sin(turn - now.turn), Math.cos(turn - now.turn)) * k;
  for (const name in want.joints) {
    const angles = now.joints[name] || (now.joints[name] = [0, 0, 0]);
    for (let i = 0; i < 3; i++) angles[i] += (want.joints[name][i] - angles[i]) * k;
    joints[name + who].rotation.set(angles[0], angles[1], angles[2]);
  }
  const s = Math.sin(now.turn), c = Math.cos(now.turn), [rx, ry, rz] = now.root;
  body.position.set(x - at.x + rx * c + rz * s, y - at.y + ry, z - at.z + rz * c - rx * s);
  body.rotation.set(0, now.turn, 0);
}
const loop = (move, t) => (t / MOVES[move].seconds) % 1;
/**
 * Every frame. at: the truck or the frame (guard-posts.js: guardsOf) nearest the eye, `away` metres off, or null; unit: its
 * record in state.front.guard; swung: how far the truck's turret is turned as it is drawn; t: the simulation's clock.
 */
export function drawGuardCrew(at, away, unit, swung, t, dt, map) {
  if (!actor) return;
  const { mesh, joints } = actor;
  mesh.visible = Boolean(at) && away < SEEN_M;
  if (!mesh.visible) { post = ''; return; }
  if (post !== at.id) { post = at.id; shown.length = 0; }
  mesh.position.set(at.x, at.y, at.z);
  mesh.geometry = away < NEAR_M ? near : far;
  const sin = Math.sin(at.turn), cos = Math.cos(at.turn), won = t - unit.wonAt;
  const beside = ({ left, ahead }) => { spot.x = at.x + left * cos + ahead * sin; spot.z = at.z - left * sin + ahead * cos; spot.y = map.heightAt(spot.x, spot.z); };
  const cheers = won >= 0 && won < MOVES.cheer.seconds;
  if (at.kind === 'guntruck') {
    joints.seat.scale.setScalar(0);
    pointOf(TRUCK, 'gunner', { turret: swung }, at, spot);
    const fires = t - unit.shotAt < FIRES_S, move = fires ? 'fireGun' : 'aimGun';
    put(0, at, spot.x, spot.y, spot.z, at.turn + swung, move, loop(move, t), dt);
    beside(BESIDE);
    put(1, at, spot.x, spot.y, spot.z, at.turn + swung, cheers ? 'cheer' : 'watchSky', cheers ? won / MOVES.cheer.seconds : loop('watchSky', t), dt);
  } else {
    pointOf(STAND, 'pilot', {}, at, spot);
    joints.seat.scale.setScalar(1);
    joints.seat.position.set(spot.x - at.x, spot.y - at.y, spot.z - at.z);
    joints.seat.rotation.y = at.turn;
    put(0, at, spot.x, spot.y, spot.z, at.turn, 'pilotDrone', loop('pilotDrone', t), dt);
    beside(READIER);
    const since = t - (unit.armAt || unit.shotAt - GUARD.team.ARM_S), arms = since >= 0 && since < MOVES.handLaunch.seconds;
    put(1, at, spot.x, spot.y, spot.z, at.turn + (arms || cheers ? Math.PI : 0), arms ? 'handLaunch' : cheers ? 'cheer' : 'watchSky', arms ? since / MOVES.handLaunch.seconds : cheers ? won / MOVES.cheer.seconds : loop('watchSky', t), dt);
  }
  actor.settle();
}
