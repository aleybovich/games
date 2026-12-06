// The stranded party in the world: a tent and a signal fire on the shore with the people down on the beach, or a
// skiff adrift with the people standing in it, one holding a hand flare. The people are crowd-view.js (waving,
// jumping, coming aboard, coming ashore at the pier); this file puts the camp or the skiff, the smoke and the
// people together. THREE only (global THREE).
import { RESCUE } from '../config.js';
import { createCrowdView } from './crowd-view.js';
import { shoreStands, skiffStand } from './party-model.js';
import { PHASE } from './people-model.js';
import { SKIFF, createSkiff } from './skiff-view.js';
import { createGlow, createSmokeColumn, flicker } from './smoke-view.js';

const TENT_RADIUS_M = 2.2;
const TENT_HEIGHT_M = 2.4;
const TENT_SIDES = 4;
const TENT_OFFSET_M = 6;
const TENT_COLOR = 0xe8622c;
const FLARE_SCALE = 0.55;
/** The hand flare's glow (m across) and where it sits below the elbow of the arm that holds it (m). */
const FLARE_GLOW_M = 1.5;
const FLARE_HAND_M = -0.36;
/** The skiff rolls and pitches a little on the swell, more when its crew jumps about (radians, per second). */
const ROCK = Object.freeze({ roll: 0.05, pitch: 0.025, rollRate: 1.3, pitchRate: 0.9, cheering: 2.2 });

function buildCamp(groundY) {
  const group = new THREE.Group();
  const color = new THREE.Color(TENT_COLOR).convertSRGBToLinear();
  const tent = new THREE.Mesh(new THREE.ConeGeometry(TENT_RADIUS_M, TENT_HEIGHT_M, TENT_SIDES), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
  tent.position.set(TENT_OFFSET_M, groundY + TENT_HEIGHT_M / 2, 0);
  tent.castShadow = true;
  group.add(tent);
  return group;
}

/** The camp on the shore: the tent and the fire where the camp is, the people down by the water. */
function createShoreParty(sim, target, crowd, root) {
  const smoke = createSmokeColumn({ scale: 1, glow: true });
  smoke.object.position.y = target.y;
  root.add(smoke.object, buildCamp(target.y));
  const stands = shoreStands(sim.world.heightAt, target, crowd.count);
  stands.forEach((at, index) => crowd.stand(index, at.x, at.y, at.z));
  crowd.object.position.set(stands[0].x, 0, stands[0].z);
  return { smoke, move() {}, flare: null };
}

/** The skiff adrift: the people stand in it, the first holds the flare. */
function createBoatParty(sim, crowd, root, yaw) {
  const smoke = createSmokeColumn({ scale: FLARE_SCALE, glow: false });
  const skiff = createSkiff(sim.ui.getSetting('graphics') === 'high');
  skiff.object.rotation.y = yaw;
  const flare = createGlow(FLARE_GLOW_M);
  flare.position.y = FLARE_HAND_M;
  crowd.hand(0).add(flare);
  root.add(smoke.object, skiff.object);
  const floorY = SKIFF.floorM - SKIFF.draftM;

  /** The skiff rides the waves where the party is now, and its crew with it. */
  function move(timeS, position, waterY) {
    const lively = crowd.phase() === PHASE.CHEER ? ROCK.cheering : 1;
    skiff.object.rotation.z = Math.sin(timeS * ROCK.rollRate * lively) * ROCK.roll * lively;
    skiff.object.rotation.x = Math.sin(timeS * ROCK.pitchRate) * ROCK.pitch;
    crowd.object.position.set(position.x, 0, position.z);
    for (let i = 0; i < crowd.count; i++) {
      const along = skiffStand(i, crowd.count);
      crowd.stand(i, position.x + Math.sin(yaw) * along, waterY + floorY, position.z + Math.cos(yaw) * along);
    }
  }

  return { smoke, move, flare, dispose: () => skiff.geometry.dispose() };
}

/**
 * createPartyView(sim, target, { count, rand }) -> { update(timeS, position, windX, windZ, planePos), board(planePos),
 * aboard(), land(pier), ashore(), dispose() }
 * target: { kind: 'shore' | 'boat', x, y, z, seaward }; position: where it is now (a boat drifts); planePos: the
 * aircraft ({ x, y, z }, or null: nobody about). board(): they come out to the aircraft, and aboard() once the
 * last is in. land(pier): they climb out at a pier (pier-model.js), and ashore() once they stand on it.
 */
export function createPartyView(sim, target, options) {
  const world = sim.world;
  const shore = target.kind === 'shore';
  const count = options.count || (shore ? RESCUE.PEOPLE_SHORE : RESCUE.PEOPLE_BOAT);
  const root = new THREE.Group();
  const crowd = createCrowdView(sim, { count, rand: options.rand, facing: target.seaward || 0 });
  const party = shore ? createShoreParty(sim, target, crowd, root) : createBoatParty(sim, crowd, root, options.rand() * Math.PI * 2);
  root.position.set(target.x, 0, target.z);
  world.track(root);
  world.track(crowd.object);

  function waiting() {
    return crowd.phase() === PHASE.WAVE || crowd.phase() === PHASE.CHEER;
  }

  function update(timeS, position, windX, windZ, planePos) {
    root.position.x = position.x;
    root.position.z = position.z;
    if (!shore) root.position.y = world.waveAt(position.x, position.z);
    if (waiting()) party.move(timeS, position, root.position.y);
    party.smoke.update(timeS, windX, windZ);
    // the flare goes out when its bearer has swum off with it
    if (party.flare) {
      party.flare.material.opacity = flicker(timeS);
      party.smoke.object.visible = waiting();
    }
    crowd.update(timeS, planePos || null);
  }

  /** Takes the party out of the scene (the task's end would too: it is tracked). */
  function dispose() {
    if (root.parent) root.parent.remove(root);
    if (party.dispose) party.dispose();
    crowd.dispose();
  }

  return {
    update,
    board: planePos => crowd.board(planePos),
    aboard: () => crowd.phase() === PHASE.ABOARD,
    land: pier => crowd.land(pier),
    ashore: () => crowd.phase() === PHASE.THANKS,
    dispose,
  };
}
