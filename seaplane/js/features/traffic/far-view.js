// The light model of a traffic aircraft, drawn beyond RANGE.detailM: a few boxes in its paint, one mesh (one draw
// call, no shadow), one geometry per type and paint, shared. Near, the aircraft is the full model (a copy of the
// player's, sim.world.aircraftCopy); see aircraft-view.js.

import { MODEL } from './config.js';

const THREE = globalThis.THREE;

const FLOAT_GREY = 0xd3d8dc;
const STRUT_GREY = 0x8a9096;
const GLASS = 0x2a3a40;

/** The boxes in model space (nose toward -Z): [x0, x1, y0, y1, z0, z1, part], part one of the paint's keys or a colour. */
const BOXES = [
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

/** The six faces of a box: the corner indices (x, y, z bits) of each and its normal. */
const FACES = [
  [[1, 3, 7, 5], [1, 0, 0]], [[0, 4, 6, 2], [-1, 0, 0]],
  [[2, 6, 7, 3], [0, 1, 0]], [[0, 1, 5, 4], [0, -1, 0]],
  [[4, 5, 7, 6], [0, 0, 1]], [[0, 2, 3, 1], [0, 0, -1]],
];

function linear(hex) {
  return new THREE.Color(hex).convertSRGBToLinear();
}

function colourOf(part, paint) {
  if (typeof part === 'number') return linear(part);
  return linear(paint[part]);
}

function addBox(box, colour, span, length, arrays) {
  const [x0, x1, y0, y1, z0, z1] = box;
  const corner = i => [(i & 1 ? x1 : x0) * span, (i & 2 ? y1 : y0) * span, (i & 4 ? z1 : z0) * length];
  for (const [corners, n] of FACES) {
    const base = arrays.position.length / 3;
    for (const c of corners) {
      arrays.position.push(...corner(c));
      arrays.normal.push(...n);
      arrays.color.push(colour.r, colour.g, colour.b);
    }
    arrays.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

/** The light model's geometry for a look { span, length, paint }. */
export function buildFarGeometry(look) {
  const arrays = { position: [], normal: [], color: [], index: [] };
  for (const box of BOXES) addBox(box, colourOf(box[6], look.paint), look.span, look.length, arrays);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arrays.position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(arrays.normal, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(arrays.color, 3));
  g.setIndex(arrays.index);
  g.computeBoundingSphere();
  return g;
}

/** Light models: one material, geometries made once per look and kept. */
export function createFarModels() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 });
  const geometries = new Map();

  function geometryFor(look) {
    const key = JSON.stringify(look);
    if (!geometries.has(key)) geometries.set(key, buildFarGeometry(look));
    return geometries.get(key);
  }

  /** A new light model for a look: a mesh placed as the full model's (its offset and keel). */
  function make(look) {
    const mesh = new THREE.Mesh(geometryFor(look), material);
    mesh.position.set(MODEL.OFFSET[0], MODEL.OFFSET[1] + MODEL.KEEL_Y * (1 - look.span), MODEL.OFFSET[2]);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.name = 'traffic:far';
    return mesh;
  }

  return { make, material };
}
