// Ship models, built from code: lofted hulls, extruded wings and fins, plated with the shared hull texture,
// with glowing canopies, engine plumes and running lights. buildModels() makes one prototype of each;
// cloneModel() hands out copies that share geometry and materials.
import { THREE, TAU } from './three.js';
import { plating, boxUV, glowSprite, glowTexture } from './textures.js';

const PLATE_SCALE = 0.045;

/* ---------- shaping tools ---------- */

/**
 * Normals that are smooth where the surface bends gently and sharp where it folds by more than `degrees`:
 * curved hulls shade as curves, while chines, wing edges and panel steps stay crisp.
 */
function creased(geometry, degrees = 38) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.attributes.position;
  const count = position.count;
  const faceNormals = new Float32Array(count);          // one normal per triangle, area-weighted
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const corners = new Map();                            // position -> the triangles that meet there
  const keyOf = i => `${Math.round(position.getX(i) * 100)},${Math.round(position.getY(i) * 100)},${Math.round(position.getZ(i) * 100)}`;
  const keys = new Array(count);
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(position, i); b.fromBufferAttribute(position, i + 1); c.fromBufferAttribute(position, i + 2);
    n.subVectors(b, a).cross(c.sub(a));
    faceNormals[i] = n.x; faceNormals[i + 1] = n.y; faceNormals[i + 2] = n.z;
    for (let k = 0; k < 3; k++) {
      const key = keys[i + k] = keyOf(i + k);
      if (!corners.has(key)) corners.set(key, []);
      corners.get(key).push(i);
    }
  }
  const limit = Math.cos(degrees * Math.PI / 180);
  const normals = new Float32Array(count * 3);
  const mine = new THREE.Vector3(), other = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const face = i - (i % 3);
    mine.set(faceNormals[face], faceNormals[face + 1], faceNormals[face + 2]);
    const area = mine.length();
    n.copy(mine);
    if (area > 1e-9) {
      mine.multiplyScalar(1 / area);
      for (const f of corners.get(keys[i])) {
        if (f === face) continue;
        other.set(faceNormals[f], faceNormals[f + 1], faceNormals[f + 2]);
        const size = other.length();
        if (size > 1e-9 && other.dot(mine) / size > limit) n.add(other);
      }
    } else n.set(0, 1, 0);
    n.normalize();
    normals[i * 3] = n.x; normals[i * 3 + 1] = n.y; normals[i * 3 + 2] = n.z;
  }
  flat.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return flat;
}
/** Shaded and laid out for the plating texture. */
const finish = (geometry, degrees) => boxUV(creased(geometry, degrees), PLATE_SCALE, true);

/** Stations [z, halfWidth, top, bottom = top, y = 0] smoothed into `steps` rings between each pair. */
function ringsOf(stations, steps) {
  const full = stations.map(s => [s[0], s[1], s[2], s[3] == null ? s[2] : s[3], s[4] || 0]);
  const at = i => full[Math.max(0, Math.min(full.length - 1, i))];
  const rings = [];
  for (let i = 0; i < full.length - 1; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const ring = [p1[0] + (p2[0] - p1[0]) * t];
      for (let k = 1; k < 5; k++) {
        // Catmull-Rom, kept between its two stations so a taper never swells or turns inside out
        const value = 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3);
        const low = Math.min(p1[k], p2[k]), high = Math.max(p1[k], p2[k]), slack = (high - low) * 0.12;
        ring.push(k < 4 ? Math.max(0.01, Math.min(high + slack, Math.max(low - slack, value))) : value);
      }
      rings.push(ring);
    }
  }
  rings.push(full[full.length - 1]);
  return rings;
}

/**
 * A fuselage lofted through stations. -z is the nose. The cross-section is a superellipse with its own
 * roundness above and below the waterline: 2 is an ellipse, more is boxier, 1 is a sharp V.
 * So `top: 2, bottom: 1.3` gives a rounded back over a chined, flat-V belly.
 */
function hull(stations, { around = 20, steps = 4, top = 2.2, bottom = top, caps = true, from = -Infinity, to = Infinity, grow = 0 } = {}) {
  const rings = ringsOf(stations, steps).filter(r => r[0] >= from - 1e-6 && r[0] <= to + 1e-6);
  const pos = [], idx = [];
  for (const [z, w, t, b, y] of rings) for (let k = 0; k < around; k++) {
    const angle = k / around * TAU, c = Math.cos(angle), s = Math.sin(angle);
    const power = 2 / (s >= 0 ? top : bottom);
    pos.push((w + grow) * Math.sign(c) * Math.pow(Math.abs(c), power), y + ((s >= 0 ? t : b) + grow) * Math.sign(s) * Math.pow(Math.abs(s), power), z);
  }
  for (let r = 0; r < rings.length - 1; r++) for (let k = 0; k < around; k++) {
    const a = r * around + k, b = r * around + (k + 1) % around, c = (r + 1) * around + k, d = (r + 1) * around + (k + 1) % around;
    idx.push(a, b, c, b, d, c);
  }
  if (caps) {
    const first = rings[0], last = rings[rings.length - 1], centre = pos.length / 3;
    pos.push(0, first[4] + (first[2] - first[3]) * 0.2, first[0], 0, last[4] + (last[2] - last[3]) * 0.2, last[0]);
    for (let k = 0; k < around; k++) {
      idx.push(centre, (k + 1) % around, k);
      idx.push(centre + 1, (rings.length - 1) * around + k, (rings.length - 1) * around + (k + 1) % around);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(idx);
  return finish(geometry);
}
/** A band of paint or armour wrapped around part of a hull: the same shape, a touch proud of it. */
const band = (stations, options, from, to, grow = 0.07) => hull(stations, { ...options, steps: 8, from, to, grow, caps: false });

// an aerofoil: [how far back along the chord, how thick there]
const AEROFOIL = [[0, 0], [0.08, 0.62], [0.3, 1], [0.66, 0.74], [1, 0.1]];
/**
 * A wing, fin or blade lofted through sections { at: [x, y, z] of the leading edge, chord, thick }.
 * It has a real section: a sharp leading edge, a full middle and a thin trailing edge.
 */
function wing(sections, { under = 0.6 } = {}) {
  const first = sections[0].at, last = sections[sections.length - 1].at;
  // thickness is measured square to the span, in the plane that faces forward
  const span = new THREE.Vector2(last[0] - first[0], last[1] - first[1]).normalize();
  const nx = -span.y, ny = span.x;
  const pos = [], idx = [];
  const per = AEROFOIL.length * 2 - 1;
  for (const section of sections) {
    const [x, y, z] = section.at;
    const half = section.thick / 2;
    const ring = [];
    for (let k = 0; k < AEROFOIL.length; k++) ring.push([AEROFOIL[k][0], AEROFOIL[k][1]]);
    for (let k = AEROFOIL.length - 1; k >= 1; k--) ring.push([AEROFOIL[k][0], -AEROFOIL[k][1] * under]);
    for (const [along, height] of ring) pos.push(x + nx * height * half, y + ny * height * half, z + along * section.chord);
  }
  for (let s = 0; s < sections.length - 1; s++) for (let k = 0; k < per; k++) {
    const a = s * per + k, b = s * per + (k + 1) % per, c = (s + 1) * per + k, d = (s + 1) * per + (k + 1) % per;
    idx.push(a, c, b, b, c, d);
  }
  for (const end of [0, sections.length - 1]) {
    const centre = pos.length / 3, section = sections[end];
    pos.push(section.at[0], section.at[1], section.at[2] + section.chord * 0.45);
    for (let k = 0; k < per; k++) {
      const a = end * per + k, b = end * per + (k + 1) % per;
      if (end === 0) idx.push(centre, a, b); else idx.push(centre, b, a);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(idx);
  return finish(geometry, 30);
}

const boxGeo = (w, h, d) => finish(new THREE.BoxGeometry(w, h, d));
function tubeGeo(r0, r1, length, sides = 14) {
  const geometry = new THREE.CylinderGeometry(r0, r1, length, sides);
  geometry.rotateX(Math.PI / 2);
  return finish(geometry);
}
function ringGeo(radius, tube, sides = 20) {
  return finish(new THREE.TorusGeometry(radius, tube, 8, sides), 60);
}
function domeGeo(radius, squash = 1) {
  const geometry = new THREE.SphereGeometry(radius, 16, 8, 0, TAU, 0, Math.PI / 2);
  geometry.scale(1, squash, 1);
  return finish(geometry, 60);
}

/** Plated hull metal in a paint colour. */
export function hullMat(color, options = {}) {
  const plates = plating('ship');
  return new THREE.MeshStandardMaterial({
    color, metalness: 0.72, roughness: 0.58, side: THREE.DoubleSide,
    map: plates.map, bumpMap: plates.bumpMap, bumpScale: 0.35, roughnessMap: plates.roughnessMap, envMapIntensity: 1.25, ...options,
  });
}

function add(group, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

const PLUME_VS = 'varying float vT;varying vec3 vN;varying vec3 vV;void main(){vT=uv.y;vec4 mv=modelViewMatrix*vec4(position,1.0);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}';
const PLUME_FS = 'uniform vec3 col;varying float vT;varying vec3 vN;varying vec3 vV;void main(){float body=pow(abs(dot(normalize(vN),normalize(vV))),1.6);float a=pow(vT,1.7)*body;vec3 c=mix(col,vec3(1.0),pow(vT,5.0)*0.8);gl_FragColor=vec4(c*a*2.0,1.0);}';
const plumeMaterials = new Map();
function plumeMaterial(color) {
  if (!plumeMaterials.has(color)) {
    const c = new THREE.Color(color);
    plumeMaterials.set(color, new THREE.ShaderMaterial({ uniforms: { col: { value: new THREE.Vector3(c.r, c.g, c.b) } }, vertexShader: PLUME_VS, fragmentShader: PLUME_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  }
  return plumeMaterials.get(color);
}

/**
 * An engine at (x, y, z) pointing aft: a nozzle, a hot core, a glow and a plume that stretches with thrust.
 * The glow and plume carry userData.engine / userData.plume (their rest sizes) for updateEngines().
 */
function addEngine(group, x, y, z, radius, color, dark) {
  add(group, tubeGeo(radius * 0.85, radius * 1.08, 5, 12), dark, x, y, z);
  // the throat of the nozzle: brightest in the middle, fading to the rim
  const hot = new THREE.Color(color).multiplyScalar(1.5);
  add(group, new THREE.CircleGeometry(radius * 0.82, 16), new THREE.MeshBasicMaterial({ color: hot, map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), x, y, z + 2.6);
  add(group, new THREE.CircleGeometry(radius * 0.82, 16), new THREE.MeshBasicMaterial({ color: 0x05070a }), x, y, z + 2.5);
  const glow = glowSprite(color, radius * 5, 0.5);
  glow.position.set(x, y, z + 4);
  glow.userData.engine = radius * 5;
  group.add(glow);
  const length = radius * 9;
  const cone = new THREE.CylinderGeometry(radius * 0.72, radius * 0.1, length, 14, 1, true);
  cone.rotateX(Math.PI / 2);          // +y (the wide end, uv.y = 1) now faces -z... flip so the wide end sits on the nozzle
  cone.rotateY(Math.PI);
  cone.translate(0, 0, length / 2);
  const plume = new THREE.Mesh(cone, plumeMaterial(color));
  plume.position.set(x, y, z + 2.4);
  plume.userData.plume = 1;
  group.add(plume);
}
function addLight(group, color, x, y, z, size = 6) {
  const light = glowSprite(color, size, 0.9);
  light.position.set(x, y, z);
  group.add(light);
  return light;
}
/** The same part on both sides: `geometry` is built for the right-hand side (+x). */
function mirror(group, geometry, material, x = 0, y = 0, z = 0) {
  const right = add(group, geometry, material, x, y, z);
  const left = add(group, geometry, material, -x, y, z);
  left.scale.x = -1;
  return [right, left];
}
/** A gun: breech, barrel and muzzle, with the muzzle at (x, y, z). */
function addGun(group, material, x, y, z, length = 9, bore = 0.38) {
  add(group, tubeGeo(bore, bore, length, 8), material, x, y, z + length / 2);
  add(group, tubeGeo(bore * 1.9, bore * 1.9, length * 0.34, 8), material, x, y, z + length * 0.83);
  add(group, tubeGeo(bore * 1.5, bore * 1.5, bore * 2.4, 8), material, x, y, z + bore * 1.2);
}
function addGuns(group, material, xs, y, z, length = 9) {
  for (const x of xs) addGun(group, material, x, y, z, length);
}
/** A strip of light let into the hull: a small bright bar that the bloom picks up. */
function addStrip(group, color, x, y, z, w, h, d, gain = 2.2) {
  return add(group, new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(gain) }), x, y, z);
}
/** The dark mouth of an air intake or exhaust, with a lip around it. */
function addIntake(group, lip, x, y, z, radius) {
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.86, 18), new THREE.MeshBasicMaterial({ color: 0x020305, side: THREE.DoubleSide }));
  mouth.position.set(x, y, z - 0.06); group.add(mouth);
  add(group, ringGeo(radius * 0.93, radius * 0.13), lip, x, y, z);
}

export const MODELS = {};

export function buildModels() {
  const glass = new THREE.MeshStandardMaterial({ color: 0x06121b, metalness: 1, roughness: 0.06, emissive: 0x0a3a48, emissiveIntensity: 0.32, envMapIntensity: 3 });
  const dark = hullMat(0x23272e, { metalness: 0.85, roughness: 0.55 });
  const mark = mesh => { mesh.userData.trim = true; return mesh; };   // paintwork the "wanted" boss wears in gold
  let g;

  /* Kestrel: the player's ship, a fast armed trader. A chined hull, a cranked delta wing, an engine on each wing root. */
  g = new THREE.Group();
  {
    const paint = hullMat(0xdfe5ec), grey = hullMat(0x8f99a6), blue = hullMat(0x1f5fff, { metalness: 0.55, roughness: 0.45 });
    const shape = { around: 24, top: 2.0, bottom: 1.35 };
    const body = [[-25, 0.1, 0.1, 0.1, -0.3], [-21, 1.3, 0.9, 0.7, -0.2], [-14, 3, 1.9, 1.4, 0], [-5, 4.8, 2.7, 2.1, 0.1], [5, 5.6, 3, 2.4, 0.2], [13, 5, 2.6, 2.2, 0.2], [18, 3.4, 1.8, 1.5, 0.2]];
    add(g, hull(body, shape), paint);
    add(g, band(body, shape, -25, -21.2), blue);
    add(g, band(body, shape, 6.5, 9.5), blue);
    add(g, band(body, shape, 10.2, 10.8), blue);
    add(g, hull([[-15, 0.15, 0.1, 0.05, 1.6], [-11.5, 1.7, 1.5, 0.3, 1.8], [-5, 2.2, 2, 0.3, 2.2], [1, 1.5, 1.3, 0.3, 2.6], [5, 0.2, 0.2, 0.05, 2.6]], { around: 16, top: 2, steps: 5 }), glass);
    add(g, hull([[1, 0.8, 0.6, 0.4, 2.7], [8, 1.4, 1, 0.5, 2.6], [15, 1.1, 0.8, 0.5, 2.2], [19, 0.3, 0.2, 0.2, 2]], { around: 10, top: 1.6 }), grey);
    // wing: a broad inner panel that blends into the hull, a thin swept outer panel
    mirror(g, wing([{ at: [4, -0.5, -11.5], chord: 27.5, thick: 2 }, { at: [12.5, -0.3, 1.5], chord: 13.5, thick: 1.05 }, { at: [25, 0.5, 10.5], chord: 5.5, thick: 0.42 }]), paint);
    mirror(g, wing([{ at: [15, -0.12, 4.1], chord: 4, thick: 1.1 }, { at: [24.6, 0.5, 10.3], chord: 2, thick: 0.56 }]), blue);
    mirror(g, hull([[5, 0.1, 0.1], [7.5, 0.6, 0.6], [15, 0.65, 0.65], [17.2, 0.2, 0.2]], { around: 8 }), grey, 25.2, 0.5, 0);
    // engine nacelles and their fins
    const nacelle = [[-4, 2, 2, 1.9], [-1, 2.6, 2.6, 2.4], [9, 2.9, 2.8, 2.6], [15, 2.6, 2.5, 2.4], [17.5, 2.2, 2.2, 2.2]];
    for (const side of [-1, 1]) {
      const x = side * 8.4;
      add(g, hull(nacelle, { around: 18 }), grey, x, -0.3, 0);
      add(g, band(nacelle, { around: 18 }, 4, 6), blue, x, -0.3, 0);
      addIntake(g, paint, x, -0.3, -4, 2);
      addEngine(g, x, -0.3, 17.5, 2.2, 0x6fd8ff, dark);
      addStrip(g, 0x58d8ff, x, 2.55, 11.5, 0.5, 0.12, 4);
    }
    mirror(g, wing([{ at: [8.6, 2, 5], chord: 11, thick: 0.85 }, { at: [12.4, 9.6, 13], chord: 4.2, thick: 0.3 }]), paint);
    mirror(g, wing([{ at: [11.4, 7.6, 10.9], chord: 6, thick: 0.52 }, { at: [12.45, 9.7, 13.1], chord: 4.2, thick: 0.36 }]), blue);
    // under the chin: the scoop and the guns
    add(g, hull([[-9, 0.4, 0.2, 0.3, -1.6], [-6, 1.8, 0.4, 1.1, -1.9], [3, 2.2, 0.4, 1.3, -2.2], [8, 1, 0.3, 0.6, -2.2]], { around: 12, top: 2, bottom: 3 }), dark);
    addGuns(g, dark, [-5.5, 5.5], -1.6, -14, 11);
    addStrip(g, 0x58d8ff, 0, 3.05, 6, 0.35, 0.12, 5);
    addLight(g, 0xff3040, -25.2, 0.5, 13, 5); addLight(g, 0x40ff70, 25.2, 0.5, 13, 5);
  }
  MODELS.kestrel = g;

  /* Jackal: the common pirate raider. Two prongs reach forward past the cockpit like a pair of jaws. */
  g = new THREE.Group();
  {
    const steel = hullMat(0x4d535d, { roughness: 0.66 }), red = hullMat(0xc4262f, { metalness: 0.5, roughness: 0.5 });
    const shape = { around: 20, top: 1.7, bottom: 1.3 };
    const body = [[-9, 2.6, 1.2, 1, 0], [-4, 5.2, 2.2, 1.6, 0], [4, 6.4, 2.6, 2, 0.1], [11, 5.2, 2.2, 1.8, 0.1], [14.5, 3.4, 1.6, 1.4, 0.1]];
    add(g, hull(body, shape), steel);
    mark(add(g, band(body, shape, 5.5, 8), red));
    mark(add(g, band(body, shape, 9, 9.7), red));
    const prong = [[-19, 0.1, 0.1, 0.1, -0.2], [-14, 1.1, 0.8, 0.7, -0.1], [-7, 1.8, 1.25, 1.1, 0], [1, 2, 1.3, 1.2, 0], [5, 1, 0.8, 0.8, 0]];
    for (const side of [-1, 1]) {
      add(g, hull(prong, { around: 12, top: 1.5, bottom: 1.4 }), steel, side * 4.7, -0.3, 0);
      mark(add(g, band(prong, { around: 12, top: 1.5, bottom: 1.4 }, -19, -13.5), red, side * 4.7, -0.3, 0));
      addEngine(g, side * 3.1, 0.1, 14.5, 2, 0xff6a3a, dark);
    }
    add(g, hull([[-10, 0.3, 0.2, 0.1, 1.1], [-6, 1.7, 1.3, 0.3, 1.4], [0, 2, 1.5, 0.3, 1.9], [4.5, 0.4, 0.3, 0.1, 2.2]], { around: 14, top: 1.8, steps: 5 }), glass);
    // blade wings, swept forward, and a tall fin
    mirror(g, wing([{ at: [5.6, -0.2, 1.5], chord: 10, thick: 1.2 }, { at: [18, -1, -6], chord: 3.4, thick: 0.36 }]), red).forEach(mark);
    mirror(g, wing([{ at: [5.6, -0.26, 6.2], chord: 5.4, thick: 1.26 }, { at: [12, -0.65, 2.8], chord: 4.2, thick: 0.9 }]), steel);
    add(g, wing([{ at: [0, 2.1, 3.5], chord: 9.5, thick: 0.8 }, { at: [0, 8, 11], chord: 3.4, thick: 0.3 }]), steel);
    mark(add(g, wing([{ at: [0, 6.2, 8.7], chord: 5.3, thick: 0.6 }, { at: [0, 8.1, 11.1], chord: 3.4, thick: 0.36 }]), red));
    addGuns(g, dark, [-16.5, 16.5], -1.1, -11, 8);
    addStrip(g, 0xff5a2a, 0, 0.2, -9.1, 3.6, 0.5, 0.2, 1.6);
  }
  MODELS.jackal = g;

  /* Wasp: a tiny interceptor that hunts in swarms. A dart with drooping forward-swept wings and a V tail. */
  g = new THREE.Group();
  {
    const steel = hullMat(0x6b7078), yellow = hullMat(0xe3bd12, { metalness: 0.5, roughness: 0.5 }), black = hullMat(0x15171b, { metalness: 0.6 });
    const shape = { around: 16, top: 2, bottom: 1.4 };
    const body = [[-12.5, 0.1, 0.1, 0.1, 0], [-8, 1, 0.8, 0.6, 0], [-2, 2.1, 1.5, 1.1, 0], [4, 2.4, 1.7, 1.3, 0], [8, 1.7, 1.3, 1.1, 0]];
    add(g, hull(body, shape), steel);
    add(g, band(body, shape, -12.5, -9), yellow);
    for (const [from, to, paint] of [[1, 2.2, yellow], [2.2, 3.4, black], [3.4, 4.6, yellow], [4.6, 5.8, black]]) add(g, band(body, shape, from, to), paint);
    add(g, hull([[-7, 0.2, 0.15, 0.05, 0.75], [-4.5, 1, 0.9, 0.2, 0.95], [0, 1.2, 1, 0.2, 1.3], [2.5, 0.25, 0.2, 0.05, 1.5]], { around: 12, top: 1.9 }), glass);
    mirror(g, wing([{ at: [1.8, -0.2, 0.5], chord: 6.5, thick: 0.8 }, { at: [9.8, -2.4, -4.5], chord: 2.4, thick: 0.26 }]), yellow);
    mirror(g, wing([{ at: [9.7, -2.5, -4.4], chord: 2.4, thick: 0.3 }, { at: [10.4, 0.4, -3.2], chord: 1.1, thick: 0.16 }]), black);
    mirror(g, wing([{ at: [0.8, 1.1, 3.2], chord: 4.6, thick: 0.5 }, { at: [4, 4.8, 7.4], chord: 1.6, thick: 0.2 }]), steel);
    addGun(g, dark, 0, -1.2, -9.5, 7, 0.3);
    addEngine(g, 0, 0, 8, 1.6, 0xffe06a, dark);
  }
  MODELS.wasp = g;

  /* Talon: a heavy pirate gunship. An armoured wedge on gull wings, a gun pod and engine under each, a turret on its back. */
  g = new THREE.Group();
  {
    const steel = hullMat(0x596069, { roughness: 0.66 }), orange = hullMat(0xd4691a, { metalness: 0.5, roughness: 0.5 });
    const shape = { around: 22, top: 2.9, bottom: 1.6 };
    const body = [[-22.5, 0.7, 0.5, 0.5, -0.5], [-17, 3.2, 2, 1.8, -0.2], [-8, 5.6, 3.2, 2.6, 0], [4, 7, 3.8, 3.2, 0], [14, 6.2, 3.4, 3, 0], [20, 4, 2.4, 2.2, 0]];
    add(g, hull(body, shape), steel);
    mark(add(g, band(body, shape, -18.5, -13.5, 0.14), orange));
    mark(add(g, band(body, shape, 8, 12.5, 0.14), orange));
    add(g, hull([[-15.5, 0.3, 0.2, 0.1, 1.5], [-11.5, 2.1, 1.2, 0.3, 2.1], [-5.5, 2.4, 1.3, 0.3, 2.9], [-2, 0.5, 0.3, 0.1, 3.3]], { around: 14, top: 2.4, steps: 5 }), glass);
    const pod = [[-17, 0.2, 0.2, 0.2], [-12, 1.9, 1.9, 1.9], [8, 2.6, 2.6, 2.6], [14, 2.4, 2.4, 2.4], [16, 2, 2, 2]];
    for (const side of [-1, 1]) {
      const x = side * 13.5;
      add(g, hull(pod, { around: 16 }), steel, x, -2.8, 0);
      mark(add(g, band(pod, { around: 16 }, -12, -7), orange, x, -2.8, 0));
      addGun(g, dark, x, -2.8, -22, 7, 0.5);
      addEngine(g, x, -2.8, 16, 2.2, 0xffa23a, dark);
    }
    mirror(g, wing([{ at: [6, 0.9, -5], chord: 17, thick: 2 }, { at: [13.5, -2.4, -2], chord: 13, thick: 1.5 }]), steel);
    mirror(g, wing([{ at: [15.2, -2.9, 2], chord: 8.5, thick: 1 }, { at: [22, -5.2, 8], chord: 3, thick: 0.34 }]), orange).forEach(mark);
    mirror(g, wing([{ at: [3.6, 3.1, 9.5], chord: 8.5, thick: 0.9 }, { at: [6, 8.4, 16], chord: 3.4, thick: 0.3 }]), steel);
    // the turret
    add(g, tubeGeo(2.9, 3.1, 1.2, 18), dark, 0, 3.75, 5.5).rotation.x = Math.PI / 2;
    add(g, domeGeo(2.5, 0.8), steel, 0, 4.2, 5.5);
    addGuns(g, dark, [-0.9, 0.9], 5.1, -3.5, 8);
    addEngine(g, 0, 0, 20, 3, 0xffa23a, dark);
    addStrip(g, 0xff7a2a, 0, -0.4, -21.9, 0.9, 0.5, 0.3, 1.8);
  }
  MODELS.talon = g;

  /* Mule: a boxy tramp freighter with cargo pods clamped along its sides. */
  g = new THREE.Group();
  {
    const yellow = hullMat(0xc79a2c, { metalness: 0.45, roughness: 0.75 }), grey = hullMat(0x767d87), rust = hullMat(0x8f4a2a, { roughness: 0.8 });
    const shape = { around: 24, top: 4.5, bottom: 4.5 };
    const body = [[-30, 3, 2.5, 2.5, 0], [-25, 8, 6.5, 6, 0], [-14, 9.5, 8, 7.5, 0], [18, 9.5, 8, 7.5, 0], [25, 8, 7, 6.5, 0], [28, 6, 5, 5, 0]];
    add(g, hull(body, shape), yellow);
    add(g, band(body, shape, 19, 21.5, 0.12), dark);
    add(g, band(body, shape, -16, -14.5, 0.12), dark);
    add(g, hull([[-26, 0.6, 0.3, 0.2, 6.3], [-21.5, 4.4, 2, 0.6, 6.9], [-13, 4.4, 2.3, 0.6, 7.9], [-9, 1, 0.5, 0.3, 8.2]], { around: 16, top: 3 }), glass);
    const crate = hull([[-5.4, 3.1, 3.3, 3.3], [-4.9, 3.6, 3.8, 3.8], [4.9, 3.6, 3.8, 3.8], [5.4, 3.1, 3.3, 3.3]], { around: 16, top: 6, bottom: 6, steps: 1 });
    [-12, 1, 14].forEach((z, row) => { for (const side of [-1, 1]) add(g, crate, (row + (side > 0 ? 1 : 0)) % 2 ? grey : rust, side * 12.7, -2, z); });
    for (const side of [-1, 1]) add(g, boxGeo(1.2, 1.2, 40), dark, side * 9.6, 2.6, 1);
    add(g, tubeGeo(0.25, 0.4, 9, 6), dark, 0, 11.5, 6).rotation.x = Math.PI / 2;
    add(g, hull([[24, 7, 5.6, 5.2], [28.5, 6.6, 5.2, 4.8], [30, 5.6, 4.4, 4.2]], { around: 20, top: 4, bottom: 4 }), dark);
    addLight(g, 0xffd070, 0, 16.2, 6, 5);
    addLight(g, 0xff3040, -9.8, 0, -22, 4); addLight(g, 0x40ff70, 9.8, 0, -22, 4);
    addEngine(g, 0, 0.5, 30, 3, 0xffc66a, dark); addEngine(g, -6, -2.5, 30, 2.2, 0xffc66a, dark); addEngine(g, 6, -2.5, 30, 2.2, 0xffc66a, dark);
  }
  MODELS.mule = g;

  /* Drover: a long bulk hauler. A command module, a spine hung with containers, an engine block at the far end. */
  g = new THREE.Group();
  {
    const paint = hullMat(0x8fa3b8, { roughness: 0.75 });
    const boxes = [hullMat(0xb5532c, { roughness: 0.8 }), hullMat(0x3f7f8f, { roughness: 0.8 }), hullMat(0xb9a04a, { roughness: 0.8 })];
    const fore = [[-54, 1.5, 1.2, 1.2, 0], [-49, 7, 5, 4.5, 0], [-40, 9, 7, 6, 0], [-30, 9, 7, 6, 0], [-26, 5, 4, 4, 0]];
    add(g, hull(fore, { around: 22, top: 3, bottom: 3 }), paint);
    add(g, band(fore, { around: 22, top: 3, bottom: 3 }, -33, -31, 0.12), dark);
    add(g, hull([[-49.5, 0.4, 0.3, 0.2, 4.6], [-45.5, 4.2, 1.6, 0.5, 5.6], [-37, 4.2, 1.8, 0.5, 6.8], [-33.5, 0.6, 0.4, 0.2, 6.9]], { around: 16, top: 3 }), glass);
    for (const [x, y] of [[0, 3.4], [-3, -2], [3, -2]]) add(g, boxGeo(1.3, 1.3, 72), dark, x, y, 9);
    const crate = hull([[-6.1, 4.1, 4.7, 4.7], [-5.6, 4.6, 5.2, 5.2], [5.6, 4.6, 5.2, 5.2], [6.1, 4.1, 4.7, 4.7]], { around: 16, top: 6, bottom: 6, steps: 1 });
    for (let k = 0; k < 5; k++) {
      for (const side of [-1, 1]) add(g, crate, boxes[(k + (side > 0 ? 1 : 0)) % 3], side * 7.7, 0, -18 + k * 14.5);
      add(g, boxGeo(9.5, 8.5, 0.9), dark, 0, 0.4, -25.2 + k * 14.5);
    }
    add(g, hull([[41, 6.5, 5.5, 5.5], [46, 9, 8, 7.5], [54, 9, 8, 7.5], [58.5, 7, 6, 5.5]], { around: 22, top: 3.5, bottom: 3.5 }), paint);
    mirror(g, wing([{ at: [8.6, 2, 44], chord: 10, thick: 0.5 }, { at: [23, 5, 46.5], chord: 7.5, thick: 0.3 }]), dark);
    for (const side of [-1, 1]) addStrip(g, 0xff8a3a, side * 15.8, 3.72, 50, 12, 0.12, 0.5, 1.5).rotation.z = side * 0.205;
    addLight(g, 0xff3040, -9.2, 0, -44, 5); addLight(g, 0x40ff70, 9.2, 0, -44, 5);
    for (const x of [-5, 0, 5]) addEngine(g, x, x === 0 ? 2.5 : -2, 58.5, 2.8, 0xffc66a, dark);
  }
  MODELS.drover = g;

  /* Warden: the system police interceptor. Clean white wedge, blue flashes, a light bar. */
  g = new THREE.Group();
  {
    const white = hullMat(0xeef2f7, { metalness: 0.55 }), blue = hullMat(0x2459d0, { metalness: 0.55, roughness: 0.45 });
    const shape = { around: 22, top: 2.1, bottom: 1.4 };
    const body = [[-23.5, 0.1, 0.1, 0.1, -0.2], [-17, 1.8, 1.2, 0.9, -0.1], [-8, 3.6, 2.2, 1.6, 0], [2, 4.8, 2.7, 2, 0], [12, 4.8, 2.5, 2, 0], [18, 3.2, 1.8, 1.5, 0]];
    add(g, hull(body, shape), white);
    add(g, band(body, shape, -23.5, -19.5), blue);
    add(g, band(body, shape, -2.5, 0.5), blue);
    add(g, band(body, shape, 1.2, 1.9), blue);
    add(g, hull([[-13.5, 0.2, 0.15, 0.05, 1.5], [-9.5, 1.8, 1.3, 0.3, 1.9], [-2, 2.1, 1.5, 0.3, 2.5], [3, 0.3, 0.2, 0.05, 2.7]], { around: 14, top: 2, steps: 5 }), glass);
    mirror(g, wing([{ at: [3.8, -0.3, -5], chord: 21, thick: 1.5 }, { at: [13, -0.3, 3.6], chord: 10.6, thick: 0.8 }]), white);
    mirror(g, wing([{ at: [13, -0.3, 3.6], chord: 10.6, thick: 0.84 }, { at: [20, -0.3, 10], chord: 4.4, thick: 0.34 }]), blue);
    mirror(g, wing([{ at: [3.2, 2.1, 7], chord: 9.5, thick: 0.8 }, { at: [4.4, 8.4, 13.2], chord: 4, thick: 0.3 }]), blue);
    add(g, boxGeo(5.4, 0.7, 1.5), dark, 0, 3.05, 4.5);
    const red = addLight(g, 0xff3040, -2, 3.7, 4.5, 14), flash = addLight(g, 0x3070ff, 2, 3.7, 4.5, 14);
    red.userData.beacon = 0; flash.userData.beacon = 1;
    addGuns(g, dark, [-9.5, 9.5], -0.7, -8, 10);
    for (const side of [-1, 1]) { addEngine(g, side * 4, 0, 18, 2.4, 0x7ab8ff, dark); addIntake(g, blue, side * 5.2, -1.5, -3, 1.3); }
  }
  MODELS.warden = g;

  /* Lancer: a bounty hunter's needle, built around one long gun. Dark, faceted, lit in violet. */
  g = new THREE.Group();
  {
    const black = hullMat(0x343943, { metalness: 0.88, roughness: 0.42 }), violet = hullMat(0x8a44f0, { metalness: 0.6, roughness: 0.4 });
    const shape = { around: 16, top: 1.45, bottom: 1.45 };
    const body = [[-32, 0.1, 0.1, 0.1, 0], [-22, 1.3, 1, 0.9, 0], [-10, 2.6, 1.8, 1.6, 0], [2, 3.8, 2.6, 2.4, 0], [14, 4.2, 2.8, 2.6, 0], [20, 2.8, 2, 1.9, 0]];
    add(g, hull(body, shape), black);
    add(g, band(body, shape, 11, 13.5), violet);
    add(g, hull([[-12, 0.2, 0.15, 0.05, 1.4], [-8, 1.3, 1.1, 0.3, 1.7], [-1, 1.6, 1.2, 0.3, 2.3], [3.5, 0.3, 0.2, 0.05, 2.6]], { around: 12, top: 1.6, steps: 5 }), glass);
    mirror(g, wing([{ at: [3.2, -0.5, 1], chord: 14, thick: 1.1 }, { at: [17, -5, 14], chord: 4, thick: 0.3 }]), black);
    mirror(g, wing([{ at: [2, 1.9, 9], chord: 9, thick: 0.7 }, { at: [6.4, 7.4, 17], chord: 3.4, thick: 0.26 }]), black);
    mirror(g, wing([{ at: [5.6, 6.4, 15.6], chord: 4.2, thick: 0.4 }, { at: [6.45, 7.5, 17.1], chord: 3.4, thick: 0.3 }]), violet);
    add(g, boxGeo(1.4, 1.6, 9), dark, 0, -2.6, -6);
    addGun(g, dark, 0, -3, -27, 24, 0.7);
    for (const side of [-1, 1]) {
      addStrip(g, 0xb070ff, side * 3.55, 0.1, 6, 0.14, 0.2, 13, 2.4);
      addStrip(g, 0xb070ff, side * 10.2, -2.75, 14.6, 12.6, 0.1, 0.22, 2).rotation.set(0, side * -0.6, side * -0.315);
      addEngine(g, side * 3.2, 0, 20, 2.2, 0xc08aff, dark);
    }
  }
  MODELS.lancer = g;

  /* Kryl Seeker: alien, grown rather than built. A ribbed shell, a crown of horns, a ring of cold light. */
  g = new THREE.Group();
  const kryl = new THREE.MeshStandardMaterial({ color: 0x1a3a2e, metalness: 0.6, roughness: 0.3, emissive: 0x03200f, emissiveIntensity: 0.25, envMapIntensity: 2.6, side: THREE.DoubleSide });
  {
    const shell = new THREE.IcosahedronGeometry(13, 4);
    const p = shell.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const ribs = Math.sin(v.z * 9 + Math.abs(v.x) * 3) * 0.045 * (1 - v.y * v.y);
      const swell = 1 + ribs + 0.12 * Math.max(0, -v.z) * Math.max(0, -v.z);
      p.setXYZ(i, v.x * 13 * swell * 1.2, v.y * 13 * swell * 0.52, v.z * 13 * swell * 1.5);
    }
    add(g, creased(shell, 70), kryl);
    const horn = hull([[-24, 0.05, 0.05, 0.05, 3.2], [-15, 0.8, 0.8, 0.8, 1.2], [-6, 1.7, 1.5, 1.5, 0.2], [3, 2.4, 2, 2, 0]], { around: 9, steps: 5 });
    for (let k = 0; k < 6; k++) {
      const a = (k + 0.5) / 6 * TAU;
      const m = add(g, horn, kryl, Math.cos(a) * 12.5, Math.sin(a) * 4.6, -6);
      m.rotation.z = a - Math.PI / 2;            // each horn bows outward from the middle
      m.rotation.y = -Math.cos(a) * 0.5;
    }
    const lit = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x8dff5a).multiplyScalar(1.5) });
    const halo = new THREE.Mesh(new THREE.TorusGeometry(10, 0.5, 8, 40), lit);
    halo.rotation.x = Math.PI / 2; halo.userData.ring = true; halo.scale.set(1.25, 1.5, 1); g.add(halo);
    for (const z of [-9, -3, 4, 10]) { const rib = new THREE.Mesh(new THREE.TorusGeometry(1, 0.022, 6, 40, Math.PI), lit); const w = Math.sqrt(Math.max(0, 1 - (z / 20) * (z / 20))); rib.scale.set(15.9 * w, 7.1 * w, 1); rib.position.z = z; g.add(rib); }
    const eye = glowSprite(new THREE.Color(0x8dff5a).multiplyScalar(1.6), 8, 0.9); eye.position.set(0, 0.6, -19.6); g.add(eye);
    addEngine(g, 0, 0, 18, 3.2, 0x8dff5a, dark);
  }
  MODELS.kryl = g;

  /* Kryl Spore: a seeker's expendable drone. */
  g = new THREE.Group();
  {
    add(g, hull([[-10, 0.1, 0.1, 0.1], [-4, 2.4, 1.5, 1.5], [3, 3, 1.8, 1.8], [7.5, 1.2, 0.9, 0.9]], { around: 10, top: 1.4, bottom: 1.4 }), kryl);
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * TAU + Math.PI / 2;
      add(g, wing([{ at: [Math.cos(a) * 1.6, Math.sin(a) * 1, 0], chord: 6, thick: 0.5 }, { at: [Math.cos(a) * 6, Math.sin(a) * 5, 6], chord: 1.4, thick: 0.15 }]), kryl);
    }
    const eye = glowSprite(new THREE.Color(0x8dff5a).multiplyScalar(1.6), 4.5, 0.9); eye.position.set(0, 0, -8.6); g.add(eye);
    addEngine(g, 0, 0, 7.5, 1.4, 0x8dff5a, dark);
  }
  MODELS.spore = g;

  /* The wanted boss: a Talon with its paintwork done in gold. */
  g = MODELS.talon.clone();
  const gold = hullMat(0xe0aa22, { metalness: 0.95, roughness: 0.34 });
  g.traverse(node => { if (node.isMesh && node.userData.trim) node.material = gold; });
  g.scale.setScalar(1.3);
  MODELS.boss = g;

  // Cargo canister, ore chunk, escape pod, missile
  g = new THREE.Group();
  add(g, boxUV(creased(new THREE.CylinderGeometry(3, 3, 6.5, 16)), 0.12, true), hullMat(0xa9b0b9, { metalness: 0.85 }));
  add(g, boxUV(creased(new THREE.CylinderGeometry(3.2, 3.2, 0.9, 16)), 0.12, true), hullMat(0xe08a1e));
  for (const y of [-2.4, 2.4]) add(g, boxUV(creased(new THREE.CylinderGeometry(3.15, 3.15, 0.5, 16)), 0.12, true), hullMat(0x3a3f47), 0, y, 0);
  const beacon = glowSprite(0xffffff, 10, 1); beacon.userData.beacon = 2; g.add(beacon);
  MODELS.can = g;

  g = new THREE.Group();
  const rock = new THREE.DodecahedronGeometry(3.2, 0); rock.scale(1, 0.75, 1.2);
  add(g, rock, new THREE.MeshStandardMaterial({ color: 0x6d5a48, metalness: 0.5, roughness: 0.6, flatShading: true, emissive: 0x2a1606 }));
  const glint = glowSprite(0xffc070, 8, 0.9); glint.userData.beacon = 2; g.add(glint);
  MODELS.ore = g;

  g = new THREE.Group();
  const podBody = new THREE.SphereGeometry(2.4, 18, 12); podBody.scale(1, 1, 1.7);
  add(g, podBody, hullMat(0xf2f2f2, { metalness: 0.4 }));
  const podLight = glowSprite(0xff5040, 12, 1); podLight.userData.beacon = 2; g.add(podLight);
  MODELS.pod = g;

  g = new THREE.Group();
  add(g, hull([[-5, 0.05, 0.05], [-3, 0.7, 0.7], [3.4, 0.8, 0.8], [4, 0.6, 0.6]], { around: 10 }), hullMat(0xd0d4da));
  for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + Math.PI / 4; add(g, wing([{ at: [Math.cos(a) * 0.6, Math.sin(a) * 0.6, 1.6], chord: 2.4, thick: 0.16 }, { at: [Math.cos(a) * 2, Math.sin(a) * 2, 2.8], chord: 1.2, thick: 0.08 }]), hullMat(0xc23a2a)); }
  const flame = glowSprite(new THREE.Color(0xffb050).multiplyScalar(2), 12, 1); flame.position.z = 4; g.add(flame);
  MODELS.missile = g;
}

/** A copy of a model: shares geometry and materials, except glow sprites, whose brightness is per ship. */
export function cloneModel(type) {
  const copy = MODELS[type].clone();
  copy.traverse(node => { if (node.isSprite) node.material = node.material.clone(); });
  return copy;
}

/** The glows and plumes of a model, for updateEngines. */
export function enginesOf(model) {
  const glows = [], plumes = [];
  model.traverse(node => { if (node.userData.engine) glows.push(node); if (node.userData.plume) plumes.push(node); });
  return { glows, plumes };
}

/** Sizes a ship's engine glow and plume to its thrust (0 idle .. 1 full .. about 2 with afterburner). */
export function updateEngines(engines, thrust, time) {
  const flicker = 0.94 + 0.06 * Math.sin(time * 47 + engines.glows.length);
  for (const glow of engines.glows) {
    const size = glow.userData.engine * (0.35 + thrust * 0.8) * flicker;
    glow.scale.set(size, size, 1);
  }
  for (const plume of engines.plumes) plume.scale.set(0.8 + thrust * 0.25, 0.8 + thrust * 0.25, Math.max(0.05, thrust * flicker));
}
