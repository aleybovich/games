// A windsock: a striped sock on a post, on a small pontoon or on the ground. THREE only
// (the global THREE the game loads); how it stands in the wind comes from windsock-model.js.
/* global THREE */
import { WINDSOCK } from './config.js';
import { bandDroopRad } from './windsock-model.js';

const ORANGE = 0xf26a1b;
const WHITE = 0xf2f0ea;
const STEEL = 0x8a9299;
const WOOD = 0x7a5a3c;
const RADIAL_SEGMENTS = 14;
const HOOP_TUBE_RADIUS_M = 0.04;
const POST_RADIUS_M = 0.09;
const POST_FOOT_WIDENING = 1.3; // the post is this much thicker at its foot
const DECK_THICKNESS_M = 0.3;
const DECK_HEIGHT_M = 0.45; // top of the deck above the water line
const FLOAT_RADIUS_M = 0.42; // the two floats under the deck
const FLOAT_LENGTH_SHARE = 1.1; // their length, as a share of the deck's edge
const FLOAT_OFFSET_SHARE = 0.36; // how far from the middle they lie
const FLOAT_AXIS_HEIGHT_M = 0.05; // they ride half sunk

/** Name of the part that turns with the wind (the hoop and the bands), for object.getObjectByName. */
export const SOCK_NAME = 'windsock-sock';

function linearColor(hex) {
  return new THREE.Color(hex).convertSRGBToLinear();
}

function standardMaterial(hex, options) {
  return new THREE.MeshStandardMaterial(Object.assign({ color: linearColor(hex), roughness: 0.8 }, options));
}

function castShadows(object) {
  object.traverse(child => {
    if (child.isMesh) child.castShadow = true;
  });
}

function bandRadius(index) {
  const share = index / WINDSOCK.segments;
  return WINDSOCK.mouthRadiusM + (WINDSOCK.tailRadiusM - WINDSOCK.mouthRadiusM) * share;
}

/** One band of the sock: an open tube along local +x, pivoting at its upwind end. */
function buildBand(index, material) {
  const lengthM = WINDSOCK.lengthM / WINDSOCK.segments;
  const geometry = new THREE.CylinderGeometry(bandRadius(index + 1), bandRadius(index), lengthM, RADIAL_SEGMENTS, 1, true);
  geometry.rotateZ(-Math.PI / 2);
  geometry.translate(lengthM / 2, 0, 0);
  return new THREE.Mesh(geometry, material);
}

function buildSock() {
  const cloth = { side: THREE.DoubleSide, roughness: 0.9 };
  const materials = [standardMaterial(ORANGE, cloth), standardMaterial(WHITE, cloth)];
  const head = new THREE.Group();
  head.name = SOCK_NAME;
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(WINDSOCK.mouthRadiusM, HOOP_TUBE_RADIUS_M, 6, 20), standardMaterial(STEEL, { metalness: 0.6 }));
  hoop.rotation.y = Math.PI / 2;
  head.add(hoop);
  const bands = [];
  for (let i = 0; i < WINDSOCK.segments; i++) {
    const band = buildBand(i, materials[i % materials.length]);
    bands.push(band);
    head.add(band);
  }
  return { head, bands };
}

function buildPost() {
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(POST_RADIUS_M, POST_RADIUS_M * POST_FOOT_WIDENING, WINDSOCK.postHeightM, 8),
    standardMaterial(STEEL, { metalness: 0.6, roughness: 0.5 }),
  );
  post.position.y = WINDSOCK.postHeightM / 2;
  return post;
}

function buildPontoon() {
  const size = WINDSOCK.floatSizeM;
  const pontoon = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(size, DECK_THICKNESS_M, size), standardMaterial(WOOD));
  deck.position.y = DECK_HEIGHT_M - DECK_THICKNESS_M / 2;
  pontoon.add(deck);
  const floatMaterial = standardMaterial(ORANGE, { roughness: 0.6 });
  for (const side of [-1, 1]) {
    const float = new THREE.Mesh(new THREE.CylinderGeometry(FLOAT_RADIUS_M, FLOAT_RADIUS_M, size * FLOAT_LENGTH_SHARE, 12), floatMaterial);
    float.rotation.x = Math.PI / 2;
    float.position.set(side * size * FLOAT_OFFSET_SHARE, FLOAT_AXIS_HEIGHT_M, 0);
    pontoon.add(float);
  }
  return pontoon;
}

/** Lays the bands out as a chain hanging from the hoop, each band as far down as the wind lets it. */
function poseBands(bands, speedKt) {
  const lengthM = WINDSOCK.lengthM / WINDSOCK.segments;
  let x = 0;
  let y = 0;
  for (let i = 0; i < bands.length; i++) {
    const droop = bandDroopRad(i, speedKt);
    bands[i].position.set(x, y, 0);
    bands[i].rotation.z = -droop;
    x += Math.cos(droop) * lengthM;
    y -= Math.sin(droop) * lengthM;
  }
}

/**
 * createWindsockView({ floating }) -> { object, mouthHeightM, pose(yawRad, speedKt) }
 *   object        a THREE.Group with its origin at the water line (floating) or at the foot of the post
 *   mouthHeightM  height of the sock's mouth above that origin
 *   pose          points the sock (rotation about the vertical, local +x downwind) and fills it for the speed
 */
export function createWindsockView(options = {}) {
  const object = new THREE.Group();
  const sock = buildSock();
  const baseHeightM = options.floating ? DECK_HEIGHT_M : 0;
  if (options.floating) object.add(buildPontoon());
  const post = buildPost();
  post.position.y += baseHeightM;
  object.add(post);
  const mouthHeightM = baseHeightM + WINDSOCK.postHeightM + WINDSOCK.mouthRadiusM; // the hoop sits on top of the post
  sock.head.position.set(0, mouthHeightM, 0);
  object.add(sock.head);
  castShadows(object);

  function pose(yawRad, speedKt) {
    sock.head.rotation.y = yawRad;
    poseBands(sock.bands, speedKt);
  }

  pose(0, 0);
  return { object, mouthHeightM, pose };
}
