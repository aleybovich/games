// Many small coloured shapes as one mesh: THREE's own boxes, tubes and balls (and flat quads) are written, with a
// colour each, into a single vertex-coloured geometry, so a whole body part or a whole skiff is one draw call. Every
// such mesh shares one material. THREE only (global THREE).

const COLORS = new Map(); // sRGB hex -> linear THREE.Color
let material = null;

function linear(hex) {
  let color = COLORS.get(hex);
  if (!color) {
    color = new THREE.Color(hex).convertSRGBToLinear();
    COLORS.set(hex, color);
  }
  return color;
}

/** The material of every painted mesh: lit, shadowed and fogged like the other props. */
export function paintMaterial() {
  if (!material) material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  return material;
}

/** A tube along y, centred: radius at the top and at the bottom, height, sides. */
export function tube(topM, bottomM, heightM, sides) {
  return new THREE.CylinderGeometry(topM, bottomM, heightM, sides, 1);
}

export function ball(radiusM, around, down) {
  return new THREE.SphereGeometry(radiusM, around, down);
}

/** The top of a ball, down to `angle` (radians) from its pole. */
export function cap(radiusM, around, down, angle) {
  return new THREE.SphereGeometry(radiusM, around, down, 0, Math.PI * 2, 0, angle);
}

export function block(widthM, heightM, depthM) {
  return new THREE.BoxGeometry(widthM, heightM, depthM);
}

/**
 * createPaint() -> { add(geometry, hex), quad(a, b, c, d, hex), build() -> THREE.BufferGeometry }
 * add() takes a THREE geometry already moved into place (it is disposed); quad() a flat four-cornered face, corners
 * [x, y, z] counter-clockwise seen from outside.
 */
export function createPaint() {
  const positions = [];
  const normals = [];
  const colors = [];

  function color(hex, count) {
    const c = linear(hex);
    for (let i = 0; i < count; i++) colors.push(c.r, c.g, c.b);
  }

  function add(geometry, hex) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const position = flat.attributes.position.array;
    const normal = flat.attributes.normal.array;
    for (let i = 0; i < position.length; i++) {
      positions.push(position[i]);
      normals.push(normal[i]);
    }
    color(hex, position.length / 3);
    flat.dispose();
    if (flat !== geometry) geometry.dispose();
  }

  function quad(a, b, c, d, hex) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    for (const corner of [a, b, c, a, c, d]) {
      positions.push(corner[0], corner[1], corner[2]);
      normals.push(nx / length, ny / length, nz / length);
    }
    color(hex, 6);
  }

  function build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeBoundingSphere();
    return geometry;
  }

  return { add, quad, build };
}

/** A mesh of a painted geometry. */
export function paintMesh(geometry, shadows) {
  const mesh = new THREE.Mesh(geometry, paintMaterial());
  mesh.castShadow = Boolean(shadows);
  mesh.receiveShadow = true;
  return mesh;
}

/** A painted box that is never shown, for sim.world.warmUp: the shared material's shaders compile while the game loads. */
export function createPaintStandIn() {
  const paint = createPaint();
  paint.add(block(1, 1, 1), 0xffffff);
  return paintMesh(paint.build(), true);
}
