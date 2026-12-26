// Many small coloured shapes as one mesh: boxes, tubes and balls (js/core/scene-kit.js Shape), flat quads and smooth
// lofted shapes (a limb, a torso, a head: rings of any oval size stacked along an axis) are put, with a colour each,
// into a single vertex-coloured shape, so a whole body part or a whole skiff is one draw call. Every such mesh shares
// one material.

let material = null;

/** The material of every painted mesh: lit, shadowed and hazed like the other props. */
export function paintMaterial() {
  if (!material) material = createPaintMaterial();
  return material;
}

/** Another material of the same kind; options: scene-kit.js surface(). */
export function createPaintMaterial(options) {
  return surface(Object.assign({ name: 'paint', roughness: 0.82 }, options));
}

/** A tube along y, centred: radius at the top and at the bottom, height, sides. */
export function tube(topM, bottomM, heightM, sides) {
  return Shape.tube(topM, bottomM, heightM, sides);
}

export function ball(radiusM, around, down) {
  return Shape.ball(radiusM, around, down);
}

/** The top of a ball, down to `angle` (radians) from its pole. */
export function cap(radiusM, around, down, angle) {
  return Shape.ball(radiusM, around, down, 0, Math.PI * 2, 0, angle);
}

export function block(widthM, heightM, depthM) {
  return Shape.box(widthM, heightM, depthM);
}

/**
 * createPaint() -> { add(shape, hex), quad(a, b, c, d, hex), loft(rings, sides, matrix), build() -> Shape }
 * add() takes a shape already moved into place; quad() a flat four-cornered face, corners [x, y, z] counter-clockwise
 * seen from outside.
 */
export function createPaint() {
  const parts = [];

  function add(shape, hex) {
    parts.push(shape.paint(lin(hex)));
  }

  function quad(a, b, c, d, hex) {
    add(Shape.of([...a, ...b, ...c, ...d], [0, 1, 2, 0, 2, 3]), hex);
  }

  /**
   * A smooth lofted shape: rings [{ y, rx, rz, x, z, hex, shade }] from one end to the other (an oval of half
   * widths rx, rz round (x, y, z); x, z default 0; shade darkens or lightens the ring's colour, default 1), `sides`
   * corners each, closed at both ends. The normals are smooth and faces that look down are a little darker (soft
   * shading). matrix (Babylon's, optional) puts the shape in place.
   */
  function loft(rings, sides, matrix) {
    const shape = Shape.of(loftPoints(rings, sides), loftTriangles(rings.length, sides), { colors: loftColors(rings, sides) });
    if (matrix) shape.apply(matrix);
    parts.push(shadeUnderside(shape));
  }

  return { add, quad, loft, build: () => Shape.merge(parts) };
}

/** How much darker a face that looks straight down is painted (0..1): the soft shading of a lofted shape. */
const UNDER_SHADE = 0.24;

/** The corners of a loft: ring after ring, then the middle of each end. */
function loftPoints(rings, sides) {
  const points = [];
  for (const ring of rings) {
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      points.push((ring.x || 0) + ring.rx * Math.cos(angle), ring.y, (ring.z || 0) + ring.rz * Math.sin(angle));
    }
  }
  for (const end of [rings[0], rings[rings.length - 1]]) points.push(end.x || 0, end.y, end.z || 0);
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

function loftColors(rings, sides) {
  const colors = [];
  const tint = (ring, count) => {
    const c = lin(ring.hex).scale(ring.shade === undefined ? 1 : ring.shade);
    for (let i = 0; i < count; i++) colors.push(c.r, c.g, c.b);
  };
  for (const ring of rings) tint(ring, sides);
  tint(rings[0], 1);
  tint(rings[rings.length - 1], 1);
  return colors;
}

function shadeUnderside(shape) {
  for (let i = 0; i < shape.pointCount; i++) {
    const dim = 1 - UNDER_SHADE * Math.max(0, -shape.normals[i * 3 + 1]);
    for (let k = 0; k < 3; k++) shape.colors[i * 4 + k] *= dim;
  }
  return shape;
}

/** A mesh of a painted shape on `parent`; shadows: it casts one. */
export function paintMesh(shape, shadows, parent = null, name = 'painted') {
  return addMesh(shape, paintMaterial(), parent, { name, cast: Boolean(shadows), receive: true });
}

/** A painted box for sim.world.warmUp: the shared material's shaders are made while the game loads. */
export function createPaintStandIn() {
  return paintMesh(block(1, 1, 1).paint(0xffffff), true);
}
