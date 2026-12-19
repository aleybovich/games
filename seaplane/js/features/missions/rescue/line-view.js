// The line from the skiff's bow to the float's cleat: a rope drawn as one thin four-sided tube through the points
// line-model.js gives (it hangs with its slack, and flies across on an arc when it is thrown), in the world's own
// space, with the shared painted material (paint-view.js). set() allocates nothing. THREE only (global THREE).
import { paintMaterial } from './paint-view.js';

/** The rope is drawn this thick (m across): thicker than a real painter, so it reads from the cockpit camera. */
const ROPE_M = 0.06;
const ROPE_COLOR = 0xfff3c4;
const SIDES = 4;

function ropeIndex(points) {
  const index = [];
  for (let i = 0; i < points - 1; i++) {
    for (let k = 0; k < SIDES; k++) {
      const a = i * SIDES + k, b = i * SIDES + (k + 1) % SIDES;
      index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
  }
  return index;
}

/** One ring of the tube round point i of `line` (x, y, z triples), across the way the rope runs there. */
function ring(line, i, points, position, normal) {
  const a = Math.max(0, i - 1) * 3, b = Math.min(points - 1, i + 1) * 3;
  let tx = line[b] - line[a], ty = line[b + 1] - line[a + 1], tz = line[b + 2] - line[a + 2];
  const length = Math.hypot(tx, ty, tz) || 1;
  tx /= length;
  ty /= length;
  tz /= length;
  // level and across the rope, then square to both (a rope that runs straight up has no "across": take x)
  let sx = tz, sz = -tx;
  const level = Math.hypot(sx, sz);
  if (level > 1e-4) {
    sx /= level;
    sz /= level;
  } else {
    sx = 1;
    sz = 0;
  }
  const ux = -sz * ty, uy = sz * tx - sx * tz, uz = sx * ty;
  for (let k = 0; k < SIDES; k++) {
    const angle = k / SIDES * Math.PI * 2;
    const c = Math.cos(angle), s = Math.sin(angle);
    const nx = sx * c + ux * s, ny = uy * s, nz = sz * c + uz * s;
    const o = (i * SIDES + k) * 3;
    normal[o] = nx;
    normal[o + 1] = ny;
    normal[o + 2] = nz;
    position[o] = line[i * 3] + nx * ROPE_M / 2;
    position[o + 1] = line[i * 3 + 1] + ny * ROPE_M / 2;
    position[o + 2] = line[i * 3 + 2] + nz * ROPE_M / 2;
  }
}

/**
 * createLine(points, ropeColor) -> { object, set(line), hide(), dispose() }. set(line): draws the rope through `points`
 * places of the world, line[0 .. points*3) as x, y, z; hide(): there is no line. ropeColor: 0xRRGGBB (default the
 * skiff's pale painter).
 */
export function createLine(points, ropeColor = ROPE_COLOR) {
  const position = new Float32Array(points * SIDES * 3);
  const normal = new Float32Array(points * SIDES * 3);
  const color = new Float32Array(points * SIDES * 3);
  const linear = new THREE.Color(ropeColor).convertSRGBToLinear();
  for (let i = 0; i < color.length; i += 3) linear.toArray(color, i);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setIndex(ropeIndex(points));
  const object = new THREE.Mesh(geometry, paintMaterial());
  object.name = 'rescue-line';
  object.frustumCulled = false; // it is rewritten every frame, a few metres long, beside the aircraft
  object.visible = false;

  function set(line) {
    for (let i = 0; i < points; i++) ring(line, i, points, position, normal);
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.normal.needsUpdate = true;
    object.visible = true;
  }

  function hide() {
    object.visible = false;
  }

  return { object, set, hide, dispose: () => geometry.dispose() };
}
