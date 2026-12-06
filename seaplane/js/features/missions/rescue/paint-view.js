// Many small coloured shapes as one mesh: THREE's own boxes, tubes and balls, flat quads and smooth lofted shapes
// (a limb, a torso, a head: rings of any oval size stacked along an axis) are written, with a colour each, into a
// single vertex-coloured geometry, so a whole body part or a whole skiff is one draw call. Every such mesh shares one
// material. THREE only (global THREE).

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

  /** Three corners with their own normals and colours ([r, g, b], linear). */
  function corner(p, n, c) {
    positions.push(p[0], p[1], p[2]);
    normals.push(n[0], n[1], n[2]);
    colors.push(c[0], c[1], c[2]);
  }

  /**
   * A smooth lofted shape: rings [{ y, rx, rz, x, z, hex, shade }] from one end to the other (an oval of half
   * widths rx, rz round (x, y, z); x, z default 0; shade darkens or lightens the ring's colour, default 1), `sides`
   * corners each, closed at both ends. The normals are smooth and faces that look down are a little darker (soft
   * shading). matrix (a THREE.Matrix4, optional) puts the shape in place.
   */
  function loft(rings, sides, matrix) {
    const shape = loftShape(rings, sides, matrix);
    for (const index of shape.triangles) corner(shape.points[index], shape.normals[index], shape.colors[index]);
  }

  function build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeBoundingSphere();
    return geometry;
  }

  return { add, quad, loft, build };
}

/** How much darker a face that looks straight down is painted (0..1): the soft shading of a lofted shape. */
const UNDER_SHADE = 0.24;
const scratch = { a: null, b: null, n: null };

function scratchVectors() {
  if (!scratch.a) {
    scratch.a = new THREE.Vector3();
    scratch.b = new THREE.Vector3();
    scratch.n = new THREE.Vector3();
  }
  return scratch;
}

/** The corners of a loft: ring after ring, then the middle of each end. */
function loftPoints(rings, sides) {
  const points = [];
  for (const ring of rings) {
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      points.push([(ring.x || 0) + ring.rx * Math.cos(angle), ring.y, (ring.z || 0) + ring.rz * Math.sin(angle)]);
    }
  }
  const first = rings[0];
  const last = rings[rings.length - 1];
  points.push([first.x || 0, first.y, first.z || 0], [last.x || 0, last.y, last.z || 0]);
  return points;
}

/** The triangles of a loft as indices into its corners, facing outward for rings that run upward. */
function loftTriangles(ringCount, sides) {
  const triangles = [];
  const bottom = ringCount * sides;
  const top = bottom + 1;
  for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides;
    triangles.push(bottom, side, next);
    triangles.push(top, (ringCount - 1) * sides + next, (ringCount - 1) * sides + side);
    for (let ring = 0; ring < ringCount - 1; ring++) {
      const a = ring * sides + side;
      const b = ring * sides + next;
      const c = a + sides;
      const d = b + sides;
      triangles.push(a, c, b, b, c, d);
    }
  }
  return triangles;
}

/** Smooth normals: every corner gets the sum of the normals of the faces that meet in it. */
function smoothNormals(points, triangles) {
  const { a, b, n } = scratchVectors();
  const sums = points.map(() => [0, 0, 0]);
  for (let i = 0; i < triangles.length; i += 3) {
    const p = points[triangles[i]];
    const q = points[triangles[i + 1]];
    const r = points[triangles[i + 2]];
    a.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    b.set(r[0] - p[0], r[1] - p[1], r[2] - p[2]);
    n.crossVectors(a, b);
    for (let k = 0; k < 3; k++) {
      const sum = sums[triangles[i + k]];
      sum[0] += n.x;
      sum[1] += n.y;
      sum[2] += n.z;
    }
  }
  return sums.map(sum => {
    const length = Math.hypot(sum[0], sum[1], sum[2]) || 1;
    return [sum[0] / length, sum[1] / length, sum[2] / length];
  });
}

function loftColors(rings, sides) {
  const colors = [];
  const tint = ring => {
    const c = linear(ring.hex);
    const shade = ring.shade === undefined ? 1 : ring.shade;
    return [c.r * shade, c.g * shade, c.b * shade];
  };
  for (const ring of rings) for (let side = 0; side < sides; side++) colors.push(tint(ring));
  colors.push(tint(rings[0]), tint(rings[rings.length - 1]));
  return colors;
}

function placeLoft(shape, matrix) {
  const { a } = scratchVectors();
  for (const point of shape.points) {
    a.set(point[0], point[1], point[2]).applyMatrix4(matrix);
    point[0] = a.x;
    point[1] = a.y;
    point[2] = a.z;
  }
  for (const normal of shape.normals) {
    a.set(normal[0], normal[1], normal[2]).transformDirection(matrix);
    normal[0] = a.x;
    normal[1] = a.y;
    normal[2] = a.z;
  }
}

function shadeUnderside(shape) {
  shape.colors = shape.colors.map((color, index) => {
    const dim = 1 - UNDER_SHADE * Math.max(0, -shape.normals[index][1]);
    return [color[0] * dim, color[1] * dim, color[2] * dim];
  });
}

function loftShape(rings, sides, matrix) {
  const points = loftPoints(rings, sides);
  const triangles = loftTriangles(rings.length, sides);
  const shape = { points, triangles, normals: smoothNormals(points, triangles), colors: loftColors(rings, sides) };
  if (matrix) placeLoft(shape, matrix);
  shadeUnderside(shape);
  return shape;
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
