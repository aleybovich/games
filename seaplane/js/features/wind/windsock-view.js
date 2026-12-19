// A windsock: a striped sock on a post, on a small pontoon or on the ground. THREE only
// (the global THREE the game loads); how its cloth lies in the wind comes from windsock-cloth-model.js.
/* global THREE */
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

/** Name of the part that turns with the wind (the hoop and the cloth), for object.getObjectByName. */
export const SOCK_NAME = 'windsock-sock';

const point = { x: 0, y: 0, z: 0 }; // scratch for ringPoint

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

/** The cloth's mesh: the rings of each band drawn as one strip, the rings between bands shared in position (each band
 * has its own copy, so its colour stops at the seam). One mesh, one draw call. -> { mesh, grid, normals, rings } */
function buildCloth() {
  const sides = CLOTH.sides;
  const perBand = CLOTH.ringsPerBand + 1;
  const vertexCount = WINDSOCK.segments * perBand * sides;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(bandColours(perBand * sides), 3));
  geometry.setIndex(clothIndex(perBand, sides));
  // the cloth moves every frame: one sphere round everything it can reach, so it is never culled by mistake
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), WINDSOCK.lengthM + WINDSOCK.mouthRadiusM + 1);
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 });
  const rings = createClothRings();
  return {
    mesh: new THREE.Mesh(geometry, material),
    rings,
    grid: new Float32Array(rings.length * sides * 3),
    normals: new Float32Array(rings.length * sides * 3),
  };
}

/** Each band's colour on its vertices, the bands alternating orange and white. */
function bandColours(verticesPerBand) {
  const colours = [linearColor(ORANGE), linearColor(WHITE)];
  const array = new Float32Array(WINDSOCK.segments * verticesPerBand * 3);
  for (let band = 0; band < WINDSOCK.segments; band++) {
    const colour = colours[band % colours.length];
    for (let v = 0; v < verticesPerBand; v++) {
      const at = (band * verticesPerBand + v) * 3;
      array[at] = colour.r;
      array[at + 1] = colour.g;
      array[at + 2] = colour.b;
    }
  }
  return array;
}

/** Two triangles between every pair of neighbouring rings and sides, wound so their front faces outward. */
function clothIndex(perBand, sides) {
  const index = [];
  for (let band = 0; band < WINDSOCK.segments; band++) {
    for (let j = 0; j < perBand - 1; j++) {
      const ring = (band * perBand + j) * sides;
      const next = ring + sides;
      for (let q = 0; q < sides; q++) {
        const q1 = (q + 1) % sides;
        index.push(ring + q, ring + q1, next + q, ring + q1, next + q1, next + q);
      }
    }
  }
  return index;
}

/** The cloth's points ring by ring into grid (unique rings, the shared ones once). */
function fillGrid(cloth) {
  const sides = CLOTH.sides;
  for (let k = 0; k < cloth.rings.length; k++) {
    for (let q = 0; q < sides; q++) {
      ringPoint(cloth.rings[k], (q / sides) * FULL_TURN, point);
      const at = (k * sides + q) * 3;
      cloth.grid[at] = point.x;
      cloth.grid[at + 1] = point.y;
      cloth.grid[at + 2] = point.z;
    }
  }
}

/** Outward normals of the grid: round the ring crossed with along the sock, from the neighbouring points. */
function fillNormals(cloth) {
  const { grid, normals } = cloth;
  const sides = CLOTH.sides;
  const last = cloth.rings.length - 1;
  for (let k = 0; k <= last; k++) {
    const before = Math.max(0, k - 1) * sides;
    const after = Math.min(last, k + 1) * sides;
    for (let q = 0; q < sides; q++) {
      const left = (k * sides + ((q + sides - 1) % sides)) * 3;
      const right = (k * sides + ((q + 1) % sides)) * 3;
      const back = (before + q) * 3;
      const ahead = (after + q) * 3;
      const rx = grid[right] - grid[left], ry = grid[right + 1] - grid[left + 1], rz = grid[right + 2] - grid[left + 2];
      const ax = grid[ahead] - grid[back], ay = grid[ahead + 1] - grid[back + 1], az = grid[ahead + 2] - grid[back + 2];
      const nx = ry * az - rz * ay;
      const ny = rz * ax - rx * az;
      const nz = rx * ay - ry * ax;
      const length = Math.hypot(nx, ny, nz) || 1;
      const at = (k * sides + q) * 3;
      normals[at] = nx / length;
      normals[at + 1] = ny / length;
      normals[at + 2] = nz / length;
    }
  }
}

function copyFloats(source, from, target, to, count) {
  for (let i = 0; i < count; i++) target[to + i] = source[from + i];
}

/** Copies the grid into the mesh's vertices, band by band (a band's last ring is the next band's first). */
function writeVertices(cloth) {
  const geometry = cloth.mesh.geometry;
  const ringFloats = CLOTH.sides * 3;
  const bandFloats = (CLOTH.ringsPerBand + 1) * ringFloats;
  for (let band = 0; band < WINDSOCK.segments; band++) {
    const from = band * CLOTH.ringsPerBand * ringFloats;
    copyFloats(cloth.grid, from, geometry.attributes.position.array, band * bandFloats, bandFloats);
    copyFloats(cloth.normals, from, geometry.attributes.normal.array, band * bandFloats, bandFloats);
  }
  geometry.attributes.position.needsUpdate = true;
  geometry.attributes.normal.needsUpdate = true;
  geometry.computeBoundingBox(); // kept up to date for whoever measures the sock (Box3.setFromObject)
}

/** Lays the cloth out for the wind and the time and puts it into the mesh. Allocates nothing. */
function poseClothMesh(cloth, speedKt, timeS) {
  poseCloth(speedKt, timeS, cloth.rings);
  fillGrid(cloth);
  fillNormals(cloth);
  writeVertices(cloth);
}

function buildSock() {
  const head = new THREE.Group();
  head.name = SOCK_NAME;
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(WINDSOCK.mouthRadiusM, HOOP_TUBE_RADIUS_M, 6, 20), standardMaterial(STEEL, { metalness: 0.6 }));
  hoop.rotation.y = Math.PI / 2;
  head.add(hoop);
  const cloth = buildCloth();
  head.add(cloth.mesh);
  return { head, cloth };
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

/**
 * createWindsockView({ floating }) -> { object, mouthHeightM, pose(yawRad, speedKt, timeS) }
 *   object        a THREE.Group with its origin at the water line (floating) or at the foot of the post
 *   mouthHeightM  height of the sock's mouth above that origin
 *   pose          points the sock (rotation about the vertical, local +x downwind) and lays its cloth out for the
 *                 speed; timeS (seconds, default 0) moves the sway that runs down the cloth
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

  function pose(yawRad, speedKt, timeS = 0) {
    sock.head.rotation.y = yawRad;
    poseClothMesh(sock.cloth, speedKt, timeS);
  }

  pose(0, 0);
  return { object, mouthHeightM, pose };
}
