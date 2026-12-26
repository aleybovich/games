// Low-poly, vertex-coloured shapes for the living world's models: boxes, tapered hulls and
// prisms are appended to a kit, which becomes one flat-shaded Shape (js/core/scene-kit.js; one
// draw call per model).
// Model space: metres, +y up, the bow toward -z, starboard toward +x.

/** An empty kit: triangles collect in plain arrays until buildShape(). */
export function createKit() {
  return { positions: [], colors: [] };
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

/** The triangles of a Shape (it winds them the other way round). */
function addShape(kit, color, shape) {
  const at = i => shape.positions.subarray(i * 3, i * 3 + 3);
  for (let t = 0; t < shape.indices.length; t += 3) {
    addTriangle(kit, color, at(shape.indices[t]), at(shape.indices[t + 2]), at(shape.indices[t + 1]));
  }
}

/** An axis-aligned box between the given bounds. */
export function addBox(kit, color, x0, x1, y0, y1, z0, z1) {
  addShape(kit, color, Shape.box(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
}

/** A box centred on (x, z) at the given size, from y0 to y1. */
export function addBlock(kit, color, x, z, sizeX, sizeZ, y0, y1) {
  addBox(kit, color, x - sizeX / 2, x + sizeX / 2, y0, y1, z - sizeZ / 2, z + sizeZ / 2);
}

/** An upright prism with `sides` faces (a post, a drum, a funnel), centred on (x, z). */
export function addPrism(kit, color, x, z, radius, y0, y1, sides) {
  addShape(kit, color, Shape.tube(radius, radius, y1 - y0, sides).translate(x, (y0 + y1) / 2, z));
}

/** A thin bar from point a to point b with a square section (a mast stay, a boom). */
export function addBar(kit, color, a, b, thickness) {
  const along = new Vec3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const bar = Shape.box(thickness, along.length(), thickness);
  bar.turn(new Quat().setFromUnitVectors(new Vec3(0, 1, 0), along.normalize()));
  addShape(kit, color, bar.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2));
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

/** The kit as one flat-shaded shape with a colour per vertex. */
export function buildShape(kit) {
  return Shape.of(kit.positions, null, { colors: kit.colors });
}

/** The material every vertex-coloured model shares: lit, shadowed and hazed like other props. */
export function createPaintMaterial() {
  return surface({ name: 'wildlife', roughness: 0.78, metalness: 0.05 });
}
