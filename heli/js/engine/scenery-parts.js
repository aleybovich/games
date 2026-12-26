// The owner's building models as things to draw: each shape of model/buildings.js turned once into one geometry
// (model/parts.js meshOf does the work: corners, faces, the colour each part was made in, which room a pane of
// glass lights) and the few numbers its material needs: the washes its walls, roof and trim can take, the paints
// of its balcony fronts, how many of its windows are lit by night. One geometry a shape, so a tile of town draws
// each shape that stands in it with one call; the strips a building is put together from bay by bay are shapes
// like the others, made when the first such building comes near, and share their kind's look. Everything a part
// looks like beyond its colour is the game's: scenery-shader.js lights it like the ground it stands on.
import { THREE } from './three.js';
import { meshOf, boundsOf, GROUP } from '../model/parts.js';
import { SHAPES, WASHES, PAINTS, partsOfShape, ruleOfShape, boundsOfShape } from '../model/buildings.js';

export const WASH_GROUPS = GROUP.paint - GROUP.wash;      // walls, roof, trim
const SHORT_MOST = 65535;             // a geometry with no more corners than this numbers them in two bytes

const made = new Map();

/** A colour of the models (0xrrggbb, as the eye sees it) as the light the shaders reckon in. */
function light(colour, out, at) {
  const r = ((colour >> 16) & 255) / 255, g = ((colour >> 8) & 255) / 255, b = (colour & 255) / 255;
  out[at] = r * r; out[at + 1] = g * g; out[at + 2] = b * b;
}

/**
 * The geometry of shape `at` (model/buildings.js SHAPES), in the building's frame: the front toward -z, standing
 * on y = 0, its walls going on under the ground. Made the first time it is asked for, and kept.
 * userData.triangles says how many triangles it is.
 */
export function shapeGeometry(at) {
  let geometry = made.get(at);
  if (geometry) return geometry;
  const mesh = meshOf(partsOfShape(at), ruleOfShape(at));
  geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normal, 4, true));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(mesh.colour, 4, true));
  geometry.setAttribute('aBack', new THREE.BufferAttribute(mesh.back, 4, true));
  geometry.setAttribute('aBackColor', new THREE.BufferAttribute(mesh.backColour, 4, true));
  geometry.setAttribute('aRoom', new THREE.BufferAttribute(mesh.room, 2));
  geometry.setIndex(new THREE.BufferAttribute(mesh.vertices <= SHORT_MOST ? new Uint16Array(mesh.index) : mesh.index, 1));
  const b = boundsOfShape(at);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2), Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2);
  geometry.userData.triangles = mesh.triangles;
  made.set(at, geometry);
  return geometry;
}

const TINY_M = 0.3;                   // less than a texel of any shadow picture (model/quality-levels.js): what is thinner, or stands out by less, shades nothing
const cast = new Map();
/** Shape `at` as it is drawn into the shadow picture: the same model, corners only, less the fine parts too small to change a texel: the thin ones (bars, rails) and those that lie on a wall or a roof (sills, mouldings, frames). */
export function shadeGeometry(at) {
  let geometry = cast.get(at);
  if (geometry) return geometry;
  const thickness = part => (part.shape === 'box' ? [...part.size].sort((a, b) => a - b)[1] : part.shape === 'cyl' ? 2 * part.radius : Infinity);
  const list = partsOfShape(at), solid = list.filter(part => part.tag !== 'fine').map(part => boundsOf([part]));
  const liesOn = part => {
    const b = boundsOf([part]);
    return solid.some(s => b[0] >= s[0] - TINY_M && b[1] >= s[1] - TINY_M && b[2] >= s[2] - TINY_M && b[3] <= s[3] + TINY_M && b[4] <= s[4] + TINY_M && b[5] <= s[5] + TINY_M);
  };
  const mesh = meshOf(list.filter(part => part.tag !== 'fine' || (thickness(part) >= TINY_M && !liesOn(part))), ruleOfShape(at));
  geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.position, 3));
  geometry.setIndex(new THREE.BufferAttribute(mesh.vertices <= SHORT_MOST ? new Uint16Array(mesh.index) : mesh.index, 1));
  geometry.boundingSphere = shapeGeometry(at).boundingSphere;
  geometry.userData.triangles = mesh.triangles;
  cast.set(at, geometry);
  return geometry;
}

/**
 * What the material of shape `at` is told: { wash: for each wash group and each of its WASHES picks what the
 * part's colour is multiplied by (three numbers each; all ones where the shape has no such wash), paint: the
 * PAINTS colours of a painted balcony front, lights: lit windows by night against the usual share }.
 */
export function shapeLook(at) {
  const entry = SHAPES[at];
  const wash = new Float32Array(WASH_GROUPS * WASHES * 3).fill(1), paint = new Float32Array(PAINTS * 3);
  const own = [0, 0, 0], other = [0, 0, 0];
  for (let group = 0; group < WASH_GROUPS; group++) {
    const to = entry.washTo[group];
    if (!to || !to.length) continue;
    light(to[0], own, 0);
    for (let pick = 0; pick < WASHES; pick++) {
      light(to[pick % to.length], other, 0);
      for (let k = 0; k < 3; k++) wash[(group * WASHES + pick) * 3 + k] = other[k] / Math.max(own[k], 1e-4);
    }
  }
  for (let pick = 0; pick < PAINTS && entry.paintTo.length; pick++) light(entry.paintTo[pick % entry.paintTo.length], paint, pick * 3);
  return { wash, paint, lights: entry.lights };
}

/** How many geometries have been made by now: in flight, none is as a rule (scenery.js readyTowns). */
export const geometriesMade = () => made.size;
/** How many shapes there are by now (more are made as buildings need them). */
export const shapeCount = () => SHAPES.length;
/** Which look a shape has: the shapes with one look share one material. */
export const lookOf = at => SHAPES[at].look;
