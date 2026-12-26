// A windsock: a striped sock on a post, on a small pontoon or on the ground; how its cloth lies in the wind comes from
// windsock-cloth-model.js.
import { WINDSOCK } from './config.js';
import { createClothRings, poseCloth, ringPoint } from './windsock-cloth-model.js';

const ORANGE = 0xf26a1b;
const WHITE = 0xf2f0ea;
const STEEL = 0x8a9299;
const WOOD = 0x7a5a3c;
const CLOTH = WINDSOCK.cloth;
const FULL_TURN = 2 * Math.PI;
const HOOP_TUBE_RADIUS_M = 0.04;
const POST_RADIUS_M = 0.09;
const POST_FOOT_WIDENING = 1.3; // the post is this much thicker at its foot
const DECK_THICKNESS_M = 0.3;
const DECK_HEIGHT_M = 0.45; // top of the deck above the water line
const FLOAT_RADIUS_M = 0.42; // the two floats under the deck
const FLOAT_LENGTH_SHARE = 1.1; // their length, as a share of the deck's edge
const FLOAT_OFFSET_SHARE = 0.36; // how far from the middle they lie
const FLOAT_AXIS_HEIGHT_M = 0.05; // they ride half sunk

/** Name of the part that turns with the wind (the hoop and the cloth). */
export const SOCK_NAME = 'windsock-sock';

/** The cloth's bands along it, orange and white in turn: a texture of one dot a band. */
function bandTexture() {
  const canvas = makeCanvas(1, WINDSOCK.segments);
  const pen = canvas.getContext('2d');
  for (let band = 0; band < WINDSOCK.segments; band++) {
    pen.fillStyle = '#' + (band % 2 ? WHITE : ORANGE).toString(16).padStart(6, '0');
    pen.fillRect(0, band, 1, 1);
  }
  const texture = canvasTexture(canvas, { mips: false, name: 'windsock' });
  texture.updateSamplingMode(BABYLON.Texture.NEAREST_SAMPLINGMODE);
  return texture;
}

let materials = null;

/** Every windsock wears the same few materials. */
function windsockMaterials() {
  if (!materials) {
    materials = {
      cloth: surface({ name: 'windsockCloth', map: bandTexture(), twoSided: true, roughness: 0.9 }),
      hoop: surface({ name: 'windsockSteel', color: lin(STEEL), roughness: 0.8, metalness: 0.6 }),
      post: surface({ name: 'windsockSteel', color: lin(STEEL), roughness: 0.5, metalness: 0.6 }),
      deck: surface({ name: 'windsockWood', color: lin(WOOD), roughness: 0.8 }),
      float: surface({ name: 'windsockFloat', color: lin(ORANGE), roughness: 0.6 }),
    };
  }
  return materials;
}

/**
 * The cloth: one ribbon (Babylon's own, which also works out its normals) round the rings of windsock-cloth-model.js.
 * -> pose(speedKt, timeS): lays it out for the wind and the time.
 */
function buildCloth(head) {
  const rings = createClothRings();
  const pathArray = rings.map(() => Array.from({ length: CLOTH.sides }, () => new BABYLON.Vector3()));
  const uvs = [];
  for (let ring = 0; ring < rings.length; ring++) {
    for (let side = 0; side <= CLOTH.sides; side++) uvs.push(new BABYLON.Vector2(0.5, 1 - ring / (rings.length - 1)));
  }
  const ribbon = { pathArray, closePath: true, updatable: true, uvs };

  function pose(speedKt, timeS) {
    poseCloth(speedKt, timeS, rings);
    for (let ring = 0; ring < rings.length; ring++) {
      for (let side = 0; side < CLOTH.sides; side++) ringPoint(rings[ring], (side / CLOTH.sides) * FULL_TURN, pathArray[ring][side]);
    }
    if (ribbon.instance) BABYLON.CreateRibbon(null, ribbon);
  }

  pose(0, 0);
  const mesh = BABYLON.CreateRibbon('windsock-cloth', ribbon, scene);
  mesh.material = windsockMaterials().cloth;
  mesh.parent = head;
  mesh.isPickable = false;
  castShadow(mesh);
  ribbon.instance = mesh;
  return pose;
}

function buildSock(parent) {
  const head = group(parent, SOCK_NAME);
  const hoop = Shape.torus(WINDSOCK.mouthRadiusM, HOOP_TUBE_RADIUS_M, 6, 20).rotateY(Math.PI / 2);
  addMesh(hoop, windsockMaterials().hoop, head, { name: 'windsock-hoop', cast: true });
  return { head, poseCloth: buildCloth(head) };
}

function buildPost(parent, footM) {
  const post = Shape.tube(POST_RADIUS_M, POST_RADIUS_M * POST_FOOT_WIDENING, WINDSOCK.postHeightM, 8);
  addMesh(post.translate(0, footM + WINDSOCK.postHeightM / 2, 0), windsockMaterials().post, parent, { name: 'windsock-post', cast: true });
}

function buildPontoon(parent) {
  const size = WINDSOCK.floatSizeM;
  const deck = Shape.box(size, DECK_THICKNESS_M, size).translate(0, DECK_HEIGHT_M - DECK_THICKNESS_M / 2, 0);
  addMesh(deck, windsockMaterials().deck, parent, { name: 'windsock-deck', cast: true });
  const float = side => Shape.tube(FLOAT_RADIUS_M, FLOAT_RADIUS_M, size * FLOAT_LENGTH_SHARE, 12)
    .rotateX(Math.PI / 2).translate(side * size * FLOAT_OFFSET_SHARE, FLOAT_AXIS_HEIGHT_M, 0);
  addMesh(Shape.merge([float(-1), float(1)]), windsockMaterials().float, parent, { name: 'windsock-float', cast: true });
}

/**
 * createWindsockView({ floating }) -> { object, mouthHeightM, pose(yawRad, speedKt, timeS) }
 *   object        a node with its origin at the water line (floating) or at the foot of the post
 *   mouthHeightM  height of the sock's mouth above that origin
 *   pose          points the sock (rotation about the vertical, local +x downwind) and lays its cloth out for the
 *                 speed; timeS (seconds, default 0) moves the sway that runs down the cloth
 */
export function createWindsockView(options = {}) {
  const object = group(null, 'windsock');
  const baseHeightM = options.floating ? DECK_HEIGHT_M : 0;
  if (options.floating) buildPontoon(object);
  buildPost(object, baseHeightM);
  const sock = buildSock(object);
  const mouthHeightM = baseHeightM + WINDSOCK.postHeightM + WINDSOCK.mouthRadiusM; // the hoop sits on top of the post
  sock.head.position.y = mouthHeightM;

  function pose(yawRad, speedKt, timeS = 0) {
    sock.head.rotation.y = yawRad;
    sock.poseCloth(speedKt, timeS);
  }

  return { object, mouthHeightM, pose };
}
