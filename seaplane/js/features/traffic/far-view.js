// The light model of a traffic aircraft, drawn beyond RANGE.detailM: a few boxes in its paint, one mesh (one draw
// call, no shadow), one geometry per type and paint, shared. Near, the aircraft is the full model (a copy of the
// player's, sim.world.aircraftCopy); see aircraft-view.js.

import { MODEL } from './config.js';

const FLOAT_GREY = 0xd3d8dc;
const STRUT_GREY = 0x8a9096;
const GLASS = 0x2a3a40;

/** The boxes in model space (nose toward -Z): [x0, x1, y0, y1, z0, z1, part], part one of the paint's keys or a colour. */
const BEAVER_BOXES = [
  [-0.6, 0.6, -0.7, 1.05, -2.2, 1.5, 'body'],
  [-0.62, 0.62, 0.5, 0.92, -1.9, 0.4, GLASS],
  [-0.61, 0.61, 0.12, 0.34, -2.1, 1.5, 'accent'],
  [-0.5, 0.5, -0.5, 0.62, -3.35, -2.2, 'nose'],
  [-0.38, 0.38, -0.25, 0.78, 1.5, 3.9, 'body'],
  [-0.22, 0.22, 0.05, 0.62, 3.9, 6.0, 'body'],
  [-0.39, 0.39, 0.34, 0.52, 1.5, 6.0, 'accent'],
  [-6.4, 6.4, 1.05, 1.2, -1.45, 0.17, 'body'],
  [-7.32, -6.4, 1.07, 1.2, -1.4, 0.12, 'accent'],
  [6.4, 7.32, 1.07, 1.2, -1.4, 0.12, 'accent'],
  [-2.6, 2.6, 0.6, 0.68, 4.9, 6.05, 'body'],
  [-0.06, 0.06, 0.55, 2.2, 4.3, 6.1, 'accent'],
  [-1.75, -0.95, -2.3, -1.65, -3.7, 3.9, FLOAT_GREY],
  [0.95, 1.75, -2.3, -1.65, -3.7, 3.9, FLOAT_GREY],
  [-1.4, -0.4, -1.65, -0.55, -1.85, -1.75, STRUT_GREY],
  [0.4, 1.4, -1.65, -0.55, -1.85, -1.75, STRUT_GREY],
  [-1.4, -0.4, -1.65, -0.55, 0.4, 0.5, STRUT_GREY],
  [0.4, 1.4, -1.65, -0.55, 0.4, 0.5, STRUT_GREY],
  [-2.95, -2.85, -0.4, 1.08, -1.1, -1.0, STRUT_GREY],
  [2.85, 2.95, -0.4, 1.08, -1.1, -1.0, STRUT_GREY],
];

/** The Sea Eagle's boxes (in the Beaver's model space, as the lights and shapes are): the cabin and its window
 *  band, the nose, the tail cone, the wing with its red tips, the engines, the tall fin, the tailplane part-way up
 *  it, the floats and their struts. */
const SEA_EAGLE_BOXES = [
  [-0.86, 0.86, -0.25, 1.9, -2.9, 2.9, 'body'],
  [-0.88, 0.88, 1.2, 1.66, -2.1, 2.7, GLASS],
  [-0.87, 0.87, 0.72, 0.9, -2.9, 2.9, 'accent'],
  [-0.7, 0.7, -0.1, 1.5, -4.3, -2.9, 'body'],
  [-0.72, 0.72, 1.0, 1.5, -4.0, -2.9, GLASS],
  [-0.4, 0.4, 0.1, 0.9, -5.5, -4.3, 'nose'],
  [-0.7, 0.7, 0.25, 1.85, 2.9, 6.0, 'body'],
  [-0.42, 0.42, 0.75, 1.75, 6.0, 10.2, 'body'],
  [-0.71, 0.71, 0.72, 0.9, 2.9, 6.0, 'accent'],
  [-8.7, 8.7, 1.9, 2.2, -1.45, 0.6, 'body'],
  [-9.9, -8.7, 2.2, 2.42, -1.4, 0.5, 'accent'],
  [8.7, 9.9, 2.2, 2.42, -1.4, 0.5, 'accent'],
  [-3.37, -2.53, 0.85, 1.75, -3.5, 0.2, 'body'],
  [2.53, 3.37, 0.85, 1.75, -3.5, 0.2, 'body'],
  [-3.3, 3.3, 2.6, 2.72, 8.2, 9.8, 'body'],
  [-0.08, 0.08, 1.5, 4.9, 8.1, 10.5, 'accent'],
  [-2.54, -1.42, -2.3, -1.45, -5.4, 5.3, FLOAT_GREY],
  [1.42, 2.54, -2.3, -1.45, -5.4, 5.3, FLOAT_GREY],
  [-2.0, -0.6, -1.45, -0.2, -2.8, -2.68, STRUT_GREY],
  [0.6, 2.0, -1.45, -0.2, -2.8, -2.68, STRUT_GREY],
  [-2.0, -0.6, -1.45, -0.2, 0.55, 0.67, STRUT_GREY],
  [0.6, 2.0, -1.45, -0.2, 0.55, 0.67, STRUT_GREY],
];

const BOXES = { beaver: BEAVER_BOXES, seaeagle: SEA_EAGLE_BOXES };

/** The light model's shape for a look { model, span, length, paint }. */
export function buildFarShape(look) {
  const boxes = BOXES[look.model] || BEAVER_BOXES;
  return Shape.merge(boxes.map(([x0, x1, y0, y1, z0, z1, part]) => Shape.box(x1 - x0, y1 - y0, z1 - z0)
    .translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    .paint(lin(typeof part === 'number' ? part : look.paint[part])))).scale(look.span, look.span, look.length);
}

/** Light models: one material, geometries made once per look and kept. */
export function createFarModels() {
  const material = surface({ name: 'trafficFar', roughness: 0.55, metalness: 0.05 });
  const patterns = new Map();

  function patternFor(look) {
    const key = JSON.stringify(look);
    if (!patterns.has(key)) patterns.set(key, patternMesh(buildFarShape(look), material));
    return patterns.get(key);
  }

  /** A new light model for a look on `parent`: a mesh placed as the full model's (its offset and keel). */
  function make(look, parent = null) {
    const mesh = sameGeometry(patternFor(look), material, parent, { name: 'traffic:far' });
    mesh.position.set(MODEL.OFFSET[0], MODEL.OFFSET[1] + MODEL.KEEL_Y * (1 - look.span), MODEL.OFFSET[2]);
    return mesh;
  }

  return { make, material };
}
