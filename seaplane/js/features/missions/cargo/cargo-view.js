// Freight at a dock in the world: the four dock hands (crowd-view.js figures in work clothes), the pallet and the
// pieces (piece-view.js), drawn where crew-model.js has them. This file gives the model the world it needs (the
// waves, the aircraft) and copies places onto meshes; it decides nothing. update() allocates nothing. THREE only.
import { RESCUE } from '../config.js';
import { craftConfigOf } from '../shared/craft-config.js';
import { createCrowdView } from '../rescue/crowd-view.js';
import { paintMesh } from '../rescue/paint-view.js';
import { lineThrower } from '../rescue/people-model.js';
import { throwerHand } from '../shared/dock-line-view.js';
import {
  createCrew, crewAtWork, crewClear, crewWaitsForFloat, crewWantsEngineStopped, crewWantsMooring, finishCrew, pieceAt, piecesToGo,
  startCrew, stepCrew,
} from './crew-model.js';
import { palletGeometry, pieceGeometry } from './piece-view.js';
import { kindOf, palletSize, palletSpot } from './stack-model.js';

const MAX_STEP_S = 0.25;
const DEG_TO_RAD = Math.PI / 180;

/**
 * The four dock hands (crew-model.js HAND): work clothes, a beanie, a cap, bare heads; life size (as the crew model
 * reaches), the build of the body model.
 */
export const DOCKHAND_LOOKS = Object.freeze([
  Object.freeze({
    skin: 0xdba77a, hair: 0x5c3b1e, hairStyle: 'beanie', hat: 0x2f6fb0, shirt: 0x4d4338, trousers: 0x2f3b52, boots: 0x7a4e27,
    sleeves: 'long', legs: 'trousers', height: 1, build: 1,
  }),
  Object.freeze({
    skin: 0xf1c7a2, hair: 0x9a9a94, hairStyle: 'cap', hat: 0xf0b323, shirt: 0x2f8f6b, trousers: 0x4d4338, boots: 0x2a221c,
    sleeves: 'short', legs: 'trousers', height: 1, build: 1,
  }),
  Object.freeze({
    skin: 0x8d5a3b, hair: 0x1f1a16, hairStyle: 'short', hat: 0x1f1a16, shirt: 0xc4572e, trousers: 0x3a3f45, boots: 0x4a3524,
    sleeves: 'long', legs: 'trousers', height: 1.04, build: 1.05,
  }),
  Object.freeze({
    skin: 0xe8b993, hair: 0xb5651d, hairStyle: 'ponytail', hat: 0xb5651d, shirt: 0x5b6f8a, trousers: 0x2f3b52, boots: 0x2a221c,
    sleeves: 'short', legs: 'trousers', height: 0.97, build: 0.95,
  }),
]);

/** The meshes of the load: one per piece, the geometry of each kind shared. */
function createPieces(count, kinds, shadows) {
  const geometries = new Map();
  const meshes = [];
  for (let i = 0; i < count; i++) {
    const kind = kindOf(kinds, i);
    if (!geometries.has(kind)) geometries.set(kind, pieceGeometry(kind));
    const mesh = paintMesh(geometries.get(kind), shadows);
    mesh.visible = false;
    meshes.push(mesh);
  }
  return { meshes, dispose: () => geometries.forEach(geometry => geometry.dispose()) };
}

/**
 * createCargoView(sim, { deck, count, kinds, mode, rand }) -> { update(timeS), start(), moved(), toGo(), done(),
 * atWork() (the load goes on or comes off now, a float against the deck), complete() (the rest of it at once ->
 * true when the last piece is there), clear(), stuck(), alongside(), landing(), engineStopped(), moored(), dockParty(), waitsForFloat(), lineHand(out), dispose() }. deck: a deck of deck-model.js; mode: 'load'
 * (the pieces stand on the pallet) or 'unload' (they are in the cabin). start(): the work may begin (crew-model.js
 * startCrew). moored(): the aircraft is to be held to the dock while the hands work (shared/mooring.js).
 */
export function createCargoView(sim, spec) {
  const world = sim.world;
  const shadows = sim.ui.getSetting('graphics') === 'high';
  const waveAt = (x, z) => world.waveAt(x, z);
  const crew = createCrew({ count: spec.count, kinds: spec.kinds, mode: spec.mode, deck: spec.deck, rand: spec.rand, waveAt, cfg: craftConfigOf(sim) });
  const party = crew.party;
  const crowd = createCrowdView(sim, party, spec.rand, DOCKHAND_LOOKS);
  const pieces = createPieces(spec.count, spec.kinds, shadows);
  const palletShape = palletGeometry(palletSize(spec.count, spec.kinds));
  const pallet = paintMesh(palletShape, shadows);
  const root = new THREE.Group();
  root.name = 'cargo';
  pallet.name = 'cargo-pallet';
  root.add(pallet, ...pieces.meshes);
  const craft = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, onWater: false };
  const env = { waveAt, timeS: 0, plane: craft, wind: null };
  const place = { x: 0, y: 0, z: 0, yaw: 0 };
  const spot = palletSpot(spec.deck);
  let lastTimeS = null;
  world.track(root);
  world.track(crowd.object);

  function watchPlane() {
    const plane = sim.plane;
    craft.x = plane.pos.x;
    craft.y = plane.pos.y;
    craft.z = plane.pos.z;
    craft.yaw = -plane.heading * DEG_TO_RAD;
    craft.pitch = plane.pitch;
    craft.speed = plane.groundSpeed;
    craft.onWater = plane.onWater;
  }

  function showPallet() {
    const dock = party.dock;
    const cos = Math.cos(dock.yaw);
    const sin = Math.sin(dock.yaw);
    pallet.position.set(dock.x + spot.x * cos + spot.z * sin, dock.y, dock.z - spot.x * sin + spot.z * cos);
    pallet.rotation.y = dock.yaw + spot.yaw;
  }

  function showPieces() {
    for (let i = 0; i < pieces.meshes.length; i++) {
      const mesh = pieces.meshes[i];
      mesh.visible = pieceAt(crew, i, place);
      if (!mesh.visible) continue;
      mesh.position.set(place.x, place.y, place.z);
      mesh.rotation.set(0, place.yaw, 0);
    }
  }

  function update(timeS) {
    const dt = lastTimeS === null ? 0 : Math.min(MAX_STEP_S, Math.max(0, timeS - lastTimeS));
    lastTimeS = timeS;
    env.timeS = timeS;
    watchPlane();
    stepCrew(crew, env, dt);
    draw();
  }

  /** The hands, the pallet and the pieces where the model has them (nothing while the aircraft is far off). */
  function draw() {
    const near = party.planeAwayM < RESCUE.PEOPLE_VISIBLE_M;
    crowd.object.visible = near;
    root.visible = near;
    if (!near) return;
    crowd.update();
    showPallet();
    showPieces();
  }

  /** The rest of the work at once (crew-model.js finishCrew), with the aircraft where it lies; drawn at once too. */
  function complete() {
    watchPlane();
    const over = finishCrew(crew, env);
    draw();
    return over;
  }

  function dispose() {
    if (root.parent) root.parent.remove(root);
    crowd.dispose();
    pieces.dispose();
    palletShape.dispose();
  }

  return {
    update,
    start: () => startCrew(crew),
    moved: () => crew.moved,
    toGo: () => piecesToGo(crew),
    done: () => crew.done,
    atWork: () => crewAtWork(crew),
    complete,
    clear: () => crewClear(crew),
    stuck: () => crew.stuck,
    alongside: () => party.alongside,
    landing: () => landingOf(crew),
    engineStopped: () => crewWantsEngineStopped(crew),
    moored: () => crewWantsMooring(crew),
    dockParty: () => party,
    waitsForFloat: () => crewWaitsForFloat(crew),
    lineHand: out => throwerHand(crowd, lineThrower(party), out),
    dispose,
  };
}

/** How a float lies to the deck now ({ ok, gapM }; pier-model.js landingPlan), for the words to the pilot. */
function landingOf(crew) {
  const party = crew.party;
  return party.craftThere ? party.landing : null;
}
