// The plain bodies of the towns: what a real building is drawn as when no model fits its outline, and what a house
// is drawn as beyond its model's range. One geometry for all of them, sixteen triangles: a box on the outline with a
// ridge along its longer side, which lies flat when the roof is flat. An instance's matrix is its size and its
// turn; its colour is its walls', and in the green it carries the building's own number as every town building
// does, in the blue a code (bodyCode): what its walls show, how high the ridge stands, which roof it has, and
// whether it waits for something else to be drawn in its place near the eye. The pieces of shader text below go into
// scenery-shader.js's town material when it is made with `bodies`; the walls themselves are scenery-facade.js's.
import { THREE } from './three.js';
import { STYLE, FAR_FOOT_M, GRID_STEP } from './scenery-facade.js';
import { KIND, SPEC } from '../model/town.js';
import { BODY, LOOK, LOOK_STOREY_M, LOOK_BAY_M } from '../model/osm-town.js';
import { SHAPES, KITS, washOf, farColourOf } from '../model/buildings.js';
import { standOfBuilding } from '../model/town-hull.js';
import { buildingColor } from './scenery-town.js';
import { cellHash } from '../model/pattern.js';

const RISE_STEP_M = 0.4, RISES = 16, ROOFS = 32, LOOKS = 16;
const WAITS = LOOKS * RISES * ROOFS, MARK = WAITS * 2;       // the code's top bits: it waits; it is a body's code at all (a block of flats' window grid is less than 2048)
const STYLES = [];
STYLES[LOOK.shed] = STYLE.plain; STYLES[LOOK.house] = STYLE.house; STYLES[LOOK.flats] = STYLE.flats; STYLES[LOOK.old] = STYLE.old;
STYLES[LOOK.hall] = STYLE.hall; STYLES[LOOK.works] = STYLE.works; STYLES[LOOK.garage] = STYLE.garage; STYLES[LOOK.shop] = STYLE.shop;

// ---- colours

const hex = c => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255].map(v => v * v);
// what roofs are made of: first the pitched ones of houses, then a hall's, then flat tar
const ROOF = [0x8f928f, 0x9a9c98, 0x7f8383, 0x8b4a38, 0xa0573d, 0x74382f, 0x5d4a40, 0x4c5a55, 0x3f6b57, 0x44617f, 0x6b6f76, 0xb0552f, 0x8d6a4a, 0x55585c, 0xa7a299, 0x6f3b34,
  0x9aa0a2, 0x7c8a92, 0x8a7a6a, 0x6f7c72, 0x47484b, 0x3c3d40, 0x55534f, 0x66635d].map(hex);
const HOUSE_ROOFS = 16, HALL_ROOFS_AT = 16, HALL_ROOFS = 4, FLAT_AT = 20, FLATS = 4;
// and after them the models' own: the kits' (whole streets of an old town have only those) as they are, then as many
// of the houses' as there is room for, each time the one least like any that is there
const apart = (a, b) => Math.hypot(Math.sqrt(a[0]) - Math.sqrt(b[0]), Math.sqrt(a[1]) - Math.sqrt(b[1]), Math.sqrt(a[2]) - Math.sqrt(b[2]));
const unlike = c => Math.min(...ROOF.map(had => apart(had, c)));
const roofsOf = entries => entries.flatMap(entry => (entry.washTo && entry.washTo[1]) || []).map(hex);
for (const c of roofsOf(Object.values(KITS))) if (unlike(c) > 0) ROOF.push(c);
for (const rest = roofsOf(SHAPES); ROOF.length < ROOFS;) {
  const c = rest.reduce((a, b) => (unlike(b) > unlike(a) ? b : a));
  if (unlike(c) < 0.01) break;
  ROOF.push(c);
}
if (ROOF.length > ROOFS) throw new Error('more roofs than a body can name');
const WALLS = [0xf1ead8, 0xe9dfc4, 0xf4f1e8, 0xd9c49a, 0xc98f66, 0xb5714f, 0xd8d6cf, 0xbfd0d8, 0xe3c9a4, 0xa8a49a, 0xecd9b0, 0xc9b79a].map(hex);
const SHED_WALLS = [0xb9b2a4, 0xa98465, 0x8f8a82, 0xc9c2b2, 0x9c6a4c, 0x7f8c86].map(hex);
const pick = (list, h, out) => {
  const at = h * list.length, c = list[Math.min(list.length - 1, Math.floor(at))], shade = 0.9 + 0.2 * (at - Math.floor(at));
  for (let k = 0; k < 3; k++) out[k] = Math.min(0.97, c[k] * shade);
};
/** The roof of ROOF nearest to a colour (0xrrggbb): kept, since the models have few. */
const nearest = new Map();
function roofLike(colour) {
  if (!nearest.has(colour)) {
    const c = hex(colour);
    let best = 0, least = Infinity;
    for (let k = 0; k < ROOF.length; k++) {
      const d = apart(ROOF[k], c);
      if (d < least) { least = d; best = k; }
    }
    nearest.set(colour, best);
  }
  return nearest.get(colour);
}
/** What colour roof `at` (as bodyColour gives it) is, in light. */
export const roofColour = at => ROOF[at];
/** The colour of a body's walls into `out`, and its roof (a place in ROOF). asModel: a house whose model is drawn near by, in that model's colours. */
export function bodyColour(rec, i, own, asModel, out) {
  const h = rec.roll[i], look = rec.look[i], h2 = cellHash(own, look, 91);
  if (asModel && rec.kind[i] !== BODY) {
    const entry = SHAPES[standOfBuilding(rec, i).shape[0]], wall = entry.washTo[0], roof = entry.washTo[1];
    if (wall && wall.length) {
      const c = hex(wall[washOf(own, 0) % wall.length]);
      out[0] = c[0]; out[1] = c[1]; out[2] = c[2];
    } else {
      farColourOf(SPEC[rec.kind[i]].name, 0, own, eye);
      for (let k = 0; k < 3; k++) out[k] = eye[k] * eye[k] / 65025;
    }
    if (roof && roof.length) return roofLike(roof[washOf(own, 1) % roof.length]);
    if (look === LOOK.house) return Math.floor(h2 * HOUSE_ROOFS);
  } else if (look === LOOK.house) {
    pick(WALLS, h, out);
    return Math.floor(h2 * HOUSE_ROOFS);
  }
  if (asModel && rec.kind[i] !== BODY) ;       // (its walls are its model's: above)
  else if (look === LOOK.shed) pick(SHED_WALLS, h, out);
  else buildingColor(look === LOOK.flats ? (rec.floors[i] > 5 ? KIND.slab : KIND.khrush) : look === LOOK.old ? KIND.oldRow : look === LOOK.works ? (rec.w[i] * rec.d[i] > 900 ? KIND.works : KIND.warehouse) : look === LOOK.garage ? KIND.garages : KIND.school, h, out);
  if (rec.rise[i] < RISE_STEP_M / 2) return FLAT_AT + Math.floor(h2 * FLATS);
  return look === LOOK.works || look === LOOK.hall ? HALL_ROOFS_AT + Math.floor(h2 * HALL_ROOFS) : Math.floor(h2 * HOUSE_ROOFS);
}
const eye = [0, 0, 0];
/** How high the walls of building i stand and its ridge over them, as its model (out: { eave, rise }): the tallest of its solids that is most of its ground, and what is over that and wider than a chimney. */
export function profileOf(rec, i, out) {
  const hull = standOfBuilding(rec, i).hull;
  let most = 0;
  for (const p of hull) if (p[0] === 0 && p[2] < 1) most = Math.max(most, (p[4] - p[1]) * (p[6] - p[3]));
  let eave = 0, top = 0;
  for (const p of hull) {
    if (p[0] !== 0) continue;
    const area = (p[4] - p[1]) * (p[6] - p[3]);
    if (p[2] < 1 && area > most * 0.5) eave = Math.max(eave, p[5]);
    if (area > most * 0.12) top = Math.max(top, p[5]);
  }
  out.eave = eave || rec.eave[i];
  out.rise = Math.max(0, Math.min((RISES - 1) * RISE_STEP_M, (top - out.eave) * (top > out.eave ? 1.15 : 0)));
  return out;
}
/** The code an instance carries in its blue (blue + GRID_STEP times this). waits: it grows in where its layer does; else it stands from the eye out. */
export function bodyCode(look, riseM, roof, waits) {
  return MARK + (waits ? WAITS : 0) + look + LOOKS * Math.min(RISES - 1, Math.round(riseM / RISE_STEP_M)) + LOOKS * RISES * roof;
}

/** What a batch's blue says of a plain body: { look, riseM, waits }, or null when it is none. */
export function bodyOf(blue) {
  const code = Math.floor(blue / GRID_STEP) - MARK;
  if (code < 0) return null;
  return { look: code % LOOKS, riseM: Math.floor(code / LOOKS) % RISES * RISE_STEP_M, waits: code >= WAITS };
}

// ---- the geometry

/** Two wide, one high, two deep, on y = 0; the ridge's corners are at y = 2 and the shader puts them where they belong. */
export function bodyGeometry() {
  const position = [], normal = [], index = [];
  const face = (points, n) => {
    const first = position.length / 3;
    for (const p of points) { position.push(...p); normal.push(...n); }
    for (let k = 1; k + 1 < points.length; k++) index.push(first, first + k, first + k + 1);
  };
  face([[-1, 0, 1], [1, 0, 1], [1, 1, 1], [-1, 1, 1]], [0, 0, 1]);
  face([[1, 0, -1], [-1, 0, -1], [-1, 1, -1], [1, 1, -1]], [0, 0, -1]);
  face([[1, 0, 1], [1, 0, -1], [1, 1, -1], [1, 2, 0], [1, 1, 1]], [1, 0, 0]);
  face([[-1, 0, -1], [-1, 0, 1], [-1, 1, 1], [-1, 2, 0], [-1, 1, -1]], [-1, 0, 0]);
  face([[-1, 1, 1], [1, 1, 1], [1, 2, 0], [-1, 2, 0]], [0, 1, 1]);
  face([[1, 1, -1], [-1, 1, -1], [-1, 2, 0], [1, 2, 0]], [0, 1, -1]);
  const n = position.length / 3, geometry = new THREE.BufferGeometry();
  const fill = (size, values) => new THREE.BufferAttribute(new Float32Array(n * size).map((_, k) => values[k % size]), size);
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('aColor', fill(3, [1, 1, 1]));
  geometry.setAttribute('aInfo', fill(3, [1, 0, 0]));
  geometry.setAttribute('aUv', fill(2, [-1, -1]));
  geometry.setAttribute('aStyle', fill(1, [0]));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  geometry.userData.triangles = index.length / 3;
  return geometry;
}

// ---- shader text

const f = v => (Number.isInteger(v) ? v + '.0' : String(v));
/**
 * At the start of the vertex shader (the shadow picture's too): `p` is the corner, `grown` how far the instance has
 * grown in at this distance. Puts the ridge where it belongs; leaves code (0: no body's) and ridge (its height
 * over the eaves, as a share of the walls') for BODY_VERTEX.
 */
export const BODY_PLACE = /* glsl */`
  float code=floor(instanceColor.b/${f(GRID_STEP)})-${f(MARK)};
  float ridge=0.0;
  if(code>-0.5){
    grown=max(grown,1.0-step(${f(WAITS - 0.5)},code));
    ridge=mod(floor(code/${f(LOOKS)}),${f(RISES)})*${f(RISE_STEP_M)}/length(instanceMatrix[1].xyz);
  }
  if(p.y>1.5)p.y=1.0+ridge;
`;
/** After the far boxes' windows: a body's own windows by its real size, its roof's colour, and the way a slope faces. */
export const BODY_VERTEX = /* glsl */`
  if(code>-0.5){
    int look=int(mod(code,${f(LOOKS)})+0.5);
    const float STYLES[8]=float[8](${STYLES.map(f).join(',')});
    const vec2 ROOM[8]=vec2[8](${LOOK_BAY_M.map((bay, k) => `vec2(${f(bay)},${f(LOOK_STOREY_M[k])})`).join(',')});
    const vec3 ROOFS[${ROOF.length}]=vec3[${ROOF.length}](${ROOF.map(c => `vec3(${c.map(v => v.toFixed(3)).join(',')})`).join(',')});
    float bays=max(1.0,floor(2.0*mix(wide.z,wide.x,lengthways)/ROOM[look].x+0.5));
    vUv=vec2((mix(-position.z*normal.x,position.x*normal.z,lengthways)*0.5+0.5)*bays,((position.y>1.5?1.0+ridge:position.y)*k*wide.y-${f(FAR_FOOT_M)})/ROOM[look].y);
    vStyle=STYLES[look];
    // (an old house's ends are blank party walls)
    if(normal.y>0.5||look==${LOOK.shed}||(look==${LOOK.old}&&code>${f(WAITS - 0.5)}&&lengthways<0.5))vUv=vec2(-1.0);
    if(normal.y>0.5)c=ROOFS[int(mod(floor(code/${f(LOOKS * RISES)}),${f(ROOFS)})+0.5)]*(0.88+0.24*s2);
  }
`;
/** Where the normal of a stretched shape is worked out: a slope's, by how steep it is (n is in the shape's own units). */
export const BODY_NORMAL = /* glsl */`
  if(normal.y>0.5)n=vec3(0.0,1.0,normal.z*ridge);
`;
