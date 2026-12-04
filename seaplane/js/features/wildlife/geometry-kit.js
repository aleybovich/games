// Low-poly, vertex-coloured geometry for the living world's models: boxes, tapered hulls and
// prisms are appended to a kit, which becomes one flat-shaded BufferGeometry (one draw call per
// model). View helper: uses THREE (the global three.js), nothing else.
// Model space: metres, +y up, the bow toward -z, starboard toward +x.

const THREE = globalThis.THREE;

/** An empty kit: triangles collect in plain arrays until build(). */
export function createKit() {
  return { positions: [], colors: [] };
}

/** An sRGB hex colour as the linear THREE.Color the renderer expects. */
export function linearColor(hex) {
  return new THREE.Color(hex).convertSRGBToLinear();
}

function pushVertex(kit, p, color) {
  kit.positions.push(p[0], p[1], p[2]);
  kit.colors.push(color.r, color.g, color.b);
}

/** A triangle a, b, c (counter-clockwise seen from outside). */
export function addTriangle(kit, color, a, b, c) {
  pushVertex(kit, a, color);
  pushVertex(kit, b, color);
  pushVertex(kit, c, color);
}

/** A quad a, b, c, d (counter-clockwise seen from outside). */
export function addQuad(kit, color, a, b, c, d) {
  addTriangle(kit, color, a, b, c);
  addTriangle(kit, color, a, c, d);
}

/** An axis-aligned box between the given bounds. */
export function addBox(kit, color, x0, x1, y0, y1, z0, z1) {
  const corners = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ];
  const c = corners;
  addQuad(kit, color, c[1], c[0], c[3], c[2]); // -z face
  addQuad(kit, color, c[4], c[5], c[6], c[7]); // +z face
  addQuad(kit, color, c[0], c[4], c[7], c[3]); // -x face
  addQuad(kit, color, c[5], c[1], c[2], c[6]); // +x face
  addQuad(kit, color, c[3], c[7], c[6], c[2]); // top
  addQuad(kit, color, c[0], c[1], c[5], c[4]); // bottom
}

/** A box centred on (x, z) at the given size, from y0 to y1. */
export function addBlock(kit, color, x, z, sizeX, sizeZ, y0, y1) {
  addBox(kit, color, x - sizeX / 2, x + sizeX / 2, y0, y1, z - sizeZ / 2, z + sizeZ / 2);
}

/** An upright prism with `sides` faces (a post, a drum, a funnel), centred on (x, z). */
export function addPrism(kit, color, x, z, radius, y0, y1, sides) {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const p0 = [x + Math.cos(a0) * radius, z + Math.sin(a0) * radius];
    const p1 = [x + Math.cos(a1) * radius, z + Math.sin(a1) * radius];
    addQuad(kit, color, [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], [p1[0], y0, p1[1]]);
    addTriangle(kit, color, [x, y1, z], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]]);
  }
}

/** A thin bar from point a to point b with a square section (a mast stay, a boom). */
export function addBar(kit, color, a, b, thickness) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const length = Math.hypot(dx, dy, dz);
  const geometry = new THREE.BoxGeometry(thickness, length, thickness).toNonIndexed();
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz).normalize());
  geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(turn));
  geometry.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) pushVertex(kit, [position.getX(i), position.getY(i), position.getZ(i)], color);
  geometry.dispose();
}

function stationPoint(station, side, level) {
  return [side * station.halfBeams[level], station.heights[level], station.z];
}

/**
 * A hull lofted through stations from bow to stern. Each station is
 * { z, halfBeams: [deck edge, ...lower lines..., keel 0], heights: [...] } with the same number
 * of lines; colors[i] paints the band between line i and line i + 1 (the top band first).
 * The deck is closed with deckColor and both ends with a flat face in colors (a pointed bow
 * makes that face vanishingly small).
 */
export function addHull(kit, stations, colors, deckColor) {
  const lines = stations[0].heights.length;
  for (let s = 0; s + 1 < stations.length; s++) {
    const fore = stations[s];
    const aft = stations[s + 1];
    for (let band = 0; band + 1 < lines; band++) {
      for (const side of [-1, 1]) {
        const a = stationPoint(fore, side, band);
        const b = stationPoint(fore, side, band + 1);
        const c = stationPoint(aft, side, band + 1);
        const d = stationPoint(aft, side, band);
        if (side > 0) addQuad(kit, colors[band], a, d, c, b);
        else addQuad(kit, colors[band], a, b, c, d);
      }
    }
    const deckFore = [stationPoint(fore, -1, 0), stationPoint(fore, 1, 0)];
    const deckAft = [stationPoint(aft, -1, 0), stationPoint(aft, 1, 0)];
    addQuad(kit, deckColor, deckFore[0], deckAft[0], deckAft[1], deckFore[1]);
  }
  const bow = stations[0];
  const stern = stations[stations.length - 1];
  for (let band = 0; band + 1 < lines; band++) {
    addQuad(
      kit, colors[band],
      stationPoint(stern, -1, band), stationPoint(stern, -1, band + 1),
      stationPoint(stern, 1, band + 1), stationPoint(stern, 1, band),
    );
    addQuad(
      kit, colors[band],
      stationPoint(bow, 1, band), stationPoint(bow, 1, band + 1),
      stationPoint(bow, -1, band + 1), stationPoint(bow, -1, band),
    );
  }
}

function ringPoint(station, angle) {
  return [Math.cos(angle) * station.rx, station.y + Math.sin(angle) * station.ry, station.z];
}

/**
 * A rounded body lofted through elliptical rings from front (-z) to back: stations are
 * { z, y, rx, ry } (centre height and half axes of the ring), `sides` faces round. colorAt(angle)
 * paints each band of faces by the angle of its middle (0 = starboard, PI/2 = top, -PI/2 = belly).
 * The ends are closed with a point.
 */
export function addLoft(kit, stations, sides, colorAt) {
  for (let s = 0; s + 1 < stations.length; s++) {
    const fore = stations[s];
    const aft = stations[s + 1];
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const color = colorAt(Math.atan2(Math.sin((a0 + a1) / 2), Math.cos((a0 + a1) / 2)));
      addQuad(kit, color, ringPoint(fore, a0), ringPoint(fore, a1), ringPoint(aft, a1), ringPoint(aft, a0));
    }
  }
  const front = stations[0];
  const back = stations[stations.length - 1];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const color = colorAt(Math.atan2(Math.sin((a0 + a1) / 2), Math.cos((a0 + a1) / 2)));
    addTriangle(kit, color, [0, front.y, front.z], ringPoint(front, a1), ringPoint(front, a0));
    addTriangle(kit, color, [0, back.y, back.z], ringPoint(back, a0), ringPoint(back, a1));
  }
}

/** A thin upright fin (in a y-z plane): a triangle a, b, c with some thickness across x. */
export function addFin(kit, color, a, b, c, halfThickness) {
  const offset = (p, sign) => [p[0] + sign * halfThickness, p[1], p[2]];
  addTriangle(kit, color, offset(a, 1), offset(b, 1), offset(c, 1));
  addTriangle(kit, color, offset(a, -1), offset(c, -1), offset(b, -1));
  addQuad(kit, color, offset(a, -1), offset(b, -1), offset(b, 1), offset(a, 1));
  addQuad(kit, color, offset(b, -1), offset(c, -1), offset(c, 1), offset(b, 1));
  addQuad(kit, color, offset(c, -1), offset(a, -1), offset(a, 1), offset(c, 1));
}

/** The kit as one flat-shaded geometry with a colour per vertex. */
export function buildGeometry(kit) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(kit.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(kit.colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** The material every vertex-coloured model shares: lit, shadowed and fogged like other props. */
export function createPaintMaterial() {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05, flatShading: true });
}
