// Ship models, built from code: lofted hulls, extruded wings and fins, plated with the shared hull texture,
// with glowing canopies, engine plumes and running lights. buildModels() makes one prototype of each;
// cloneModel() hands out copies that share geometry and materials.
import { THREE, TAU } from './three.js';
import { plating, boxUV, glowSprite, glowTexture } from './textures.js';

const PLATE_SCALE = 0.045;

/** A hull lofted through cross-sections [z, halfWidth, halfHeight, yOffset?] with `sides` corners. -z is the nose. */
function hullGeo(sections, sides, rot = 0) {
  const pos = [], idx = [];
  for (const s of sections) for (let k = 0; k < sides; k++) {
    const a = rot + k / sides * TAU;
    pos.push(Math.cos(a) * s[1], Math.sin(a) * s[2] + (s[3] || 0), s[0]);
  }
  const count = sections.length;
  for (let s = 0; s < count - 1; s++) for (let k = 0; k < sides; k++) {
    const a = s * sides + k, b = s * sides + (k + 1) % sides, c = (s + 1) * sides + k, d = (s + 1) * sides + (k + 1) % sides;
    idx.push(a, c, b, b, c, d);
  }
  const cap = pos.length / 3;
  pos.push(0, sections[0][3] || 0, sections[0][0]);
  pos.push(0, sections[count - 1][3] || 0, sections[count - 1][0]);
  for (let k = 0; k < sides; k++) {
    idx.push(cap, k, (k + 1) % sides);
    idx.push(cap + 1, (count - 1) * sides + (k + 1) % sides, (count - 1) * sides + k);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(idx);
  return boxUV(geometry, PLATE_SCALE);
}
/** A flat plate cut to the outline `pts` ([x, z] pairs, seen from above), `thickness` thick. */
function wingGeo(pts, thickness) {
  const shape = new THREE.Shape();
  pts.forEach((p, i) => (i ? shape.lineTo(p[0], p[1]) : shape.moveTo(p[0], p[1])));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geometry.rotateX(Math.PI / 2);
  return boxUV(geometry, PLATE_SCALE);
}
/** An upright fin with the outline `pts` ([z, y] pairs, seen from the side). */
function finGeo(pts, thickness) {
  const shape = new THREE.Shape();
  pts.forEach((p, i) => (i ? shape.lineTo(p[0], p[1]) : shape.moveTo(p[0], p[1])));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geometry.rotateY(-Math.PI / 2);
  geometry.translate(thickness / 2, 0, 0);
  return boxUV(geometry, PLATE_SCALE);
}
const boxGeo = (w, h, d) => boxUV(new THREE.BoxGeometry(w, h, d), PLATE_SCALE);
function tubeGeo(r0, r1, length, sides = 10) {
  const geometry = new THREE.CylinderGeometry(r0, r1, length, sides);
  geometry.rotateX(Math.PI / 2);
  return boxUV(geometry, PLATE_SCALE);
}

/** Plated hull metal in a paint colour. */
export function hullMat(color, options = {}) {
  const plates = plating('ship');
  return new THREE.MeshStandardMaterial({
    color, metalness: 0.72, roughness: 0.62, flatShading: true, side: THREE.DoubleSide,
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
function addGuns(group, material, xs, y, z, length = 9) {
  for (const x of xs) add(group, tubeGeo(0.35, 0.45, length, 6), material, x, y, z);
}

export const MODELS = {};

export function buildModels() {
  const glass = new THREE.MeshStandardMaterial({ color: 0x0b1822, metalness: 0.95, roughness: 0.05, emissive: 0x0d5560, emissiveIntensity: 0.9, flatShading: true, envMapIntensity: 2 });
  const dark = hullMat(0x2a2e36, { metalness: 0.8, roughness: 0.7 });
  let g;

  // Kestrel: the player's ship, a fast armed trader
  g = new THREE.Group();
  const kHull = hullMat(0xe2e7ee), kTrim = hullMat(0x2f6bff, { metalness: 0.55 });
  add(g, hullGeo([[-22, 0.4, 0.3], [-14, 3.4, 2.1, 0.3], [-3, 5.6, 3.2, 0.4], [9, 6.3, 3.1, 0.3], [16, 5, 2.6, 0.2], [18, 3.6, 2, 0.2]], 8), kHull);
  add(g, hullGeo([[-12, 0.2, 0.2, 2.2], [-8, 1.9, 1.3, 2.7], [-1, 2.2, 1.5, 2.9], [4, 0.4, 0.3, 2.6]], 6), glass);
  // the wing is plated hull with a blue flash along each side, not a slab of paint
  add(g, wingGeo([[-25, 12], [-6, -6], [6, -6], [25, 12], [21, 16], [-21, 16]], 0.9), hullMat(0xaeb7c2), 0, -0.4, 0);
  for (const side of [-1, 1]) {
    add(g, wingGeo([[side * 8.5, 0.5], [side * 23, 11.6], [side * 22, 13.4], [side * 8.5, 3.6]], 0.22), kTrim, 0, 0.18, 0);
    add(g, wingGeo([[side * 8.5, 0.5], [side * 23, 11.6], [side * 22, 13.4], [side * 8.5, 3.6]], 0.22), kTrim, 0, -0.98, 0);
  }
  add(g, wingGeo([[-9, -3], [-4, -10], [4, -10], [9, -3]], 0.7), kHull, 0, 0.9, 0);
  for (const side of [-1, 1]) {
    add(g, finGeo([[6, 0], [15, 0], [17, 7.5], [13, 7.5]], 0.8), kHull, side * 6.6, 1, 0);
    add(g, hullGeo([[2, 0.3, 0.3], [5, 2.3, 1.9], [15, 2.6, 2.2], [17, 2.2, 1.9]], 8), dark, side * 8.2, 0, 0);
    add(g, boxGeo(3.2, 0.5, 5), kTrim, side * 15, 0.3, 11);
    addEngine(g, side * 8.2, 0, 17.5, 2.2, 0x6fd8ff, dark);
  }
  addGuns(g, dark, [-5.5, 5.5], -1.6, -12, 10);
  addLight(g, 0xff3040, -24, 0.2, 13, 5); addLight(g, 0x40ff70, 24, 0.2, 13, 5);
  MODELS.kestrel = g;

  // Jackal: light pirate fighter, forward-swept wings
  g = new THREE.Group();
  const jHull = hullMat(0x595f69), jTrim = hullMat(0xc22a33, { metalness: 0.5 });
  add(g, hullGeo([[-17, 0.3, 0.3], [-10, 3, 2], [2, 4.5, 2.6, 0.2], [11, 4, 2.2], [14, 2.8, 1.8]], 5, Math.PI / 2), jHull);
  add(g, hullGeo([[-8, 0.2, 0.2, 1.6], [-4, 1.4, 1, 2.2], [2, 1.6, 1, 2.3], [5, 0.3, 0.3, 2]], 5, Math.PI / 2), glass);
  add(g, wingGeo([[-17, -2], [-3, 6], [3, 6], [17, -2], [15, 3], [-15, 3]], 1), jTrim, 0, -0.3, 0);
  add(g, wingGeo([[-7, -12], [-1, -9], [1, -9], [7, -12], [6, -10], [-6, -10]], 0.6), jTrim, 0, 0.2, 0);
  add(g, finGeo([[4, 0], [12, 0], [13, 5], [10, 5]], 0.6), jHull, 0, 1.6, 0);
  addGuns(g, dark, [-15, 15], -0.3, -5, 8);
  addEngine(g, 0, 0.2, 14, 2.8, 0xff6a3a, dark);
  MODELS.jackal = g;

  // Wasp: tiny interceptor that hunts in swarms
  g = new THREE.Group();
  const wspHull = hullMat(0x70757c), wspTrim = hullMat(0xe0c020, { metalness: 0.5 });
  add(g, hullGeo([[-11, 0.2, 0.2], [-5, 2, 1.5], [4, 2.6, 1.8], [8, 1.8, 1.3]], 6), wspHull);
  add(g, hullGeo([[-6, 0.2, 0.2, 1.2], [-3, 1, 0.8, 1.6], [1, 1, 0.7, 1.6], [3, 0.2, 0.2, 1.4]], 5), glass);
  for (const side of [-1, 1]) { const wing = add(g, wingGeo([[0, -3], [9, 2], [9, 5], [0, 4]], 0.5), wspTrim, 0, 0, 0); wing.scale.x = side; wing.rotation.z = side * 0.5; }
  addGuns(g, dark, [0], -1.4, -8, 6);
  addEngine(g, 0, 0, 8, 1.6, 0xffe06a, dark);
  MODELS.wasp = g;

  // Talon: heavy pirate gunship, twin booms
  g = new THREE.Group();
  const tHull = hullMat(0x646a74), tTrim = hullMat(0xd26a1e, { metalness: 0.5 });
  add(g, hullGeo([[-22, 0.4, 0.4], [-12, 4.5, 3], [6, 6, 3.6], [16, 5, 3], [20, 3.2, 2]], 4), tHull);
  for (const side of [-1, 1]) add(g, hullGeo([[-14, 0.3, 0.3], [-8, 2.2, 2.2], [10, 2.6, 2.6], [16, 2, 2]], 6), tTrim, side * 11, -1, 0);
  add(g, wingGeo([[-14, 6], [-4, -4], [4, -4], [14, 6], [14, 10], [-14, 10]], 1.2), tHull, 0, -0.6, 0);
  add(g, hullGeo([[-12, 0.2, 0.2, 2.6], [-6, 2, 1.4, 3.2], [2, 2, 1.2, 3.2], [6, 0.3, 0.3, 3]], 6), glass);
  add(g, boxGeo(5, 2, 7), dark, 0, 3.4, 9);
  addGuns(g, dark, [-11, 11], -1, -17, 9);
  addEngine(g, 0, 0, 20, 3, 0xffa23a, dark); addEngine(g, -11, -1, 16, 2.2, 0xffa23a, dark); addEngine(g, 11, -1, 16, 2.2, 0xffa23a, dark);
  MODELS.talon = g;

  // Mule: boxy freighter with clamped cargo pods
  g = new THREE.Group();
  const mHull = hullMat(0xc9a23a, { metalness: 0.45, roughness: 0.75 }), mPod = hullMat(0x7c838d);
  add(g, hullGeo([[-30, 2, 2], [-24, 9, 8], [20, 10, 9], [28, 7, 6]], 4, Math.PI / 4), mHull);
  for (const sx of [-1, 1]) for (const z of [-12, 1, 14]) add(g, boxGeo(7, 7, 11), mPod, sx * 12.5, -2, z);
  add(g, hullGeo([[-22, 0.3, 0.3, 8], [-18, 4, 2, 9], [-10, 4, 2, 9.5], [-6, 0.4, 0.4, 9]], 6), glass);
  add(g, boxGeo(1, 6, 1), dark, 0, 11, 6);
  addLight(g, 0xffd070, 0, 14, 6, 5);
  addEngine(g, 0, 0, 28, 3, 0xffc66a, dark); addEngine(g, -6, -3, 28, 2.2, 0xffc66a, dark); addEngine(g, 6, -3, 28, 2.2, 0xffc66a, dark);
  MODELS.mule = g;

  // Drover: long bulk hauler, a spine of containers behind a command module
  g = new THREE.Group();
  const dHull = hullMat(0x8fa3b8, { roughness: 0.75 }), dBox = [hullMat(0xb5532c), hullMat(0x3f7f8f), hullMat(0xb9a04a)];
  add(g, hullGeo([[-52, 3, 3], [-44, 9, 7], [-30, 9, 7], [-26, 4, 4]], 6), dHull);
  add(g, boxGeo(5, 5, 78), dark, 0, 0, 12);
  for (let k = 0; k < 5; k++) for (const sx of [-1, 1]) add(g, boxGeo(9, 10, 12), dBox[(k + (sx > 0 ? 1 : 0)) % 3], sx * 7.5, 0, -18 + k * 14.5);
  add(g, hullGeo([[-46, 0.3, 0.3, 6], [-42, 4, 1.6, 7.4], [-34, 4, 1.6, 7.6], [-31, 0.4, 0.4, 7]], 6), glass);
  add(g, hullGeo([[44, 8, 7], [52, 9, 8], [58, 7, 6]], 6), dHull);
  addLight(g, 0xff3040, -9, 0, -44, 5); addLight(g, 0x40ff70, 9, 0, -44, 5);
  for (const x of [-5, 0, 5]) addEngine(g, x, x === 0 ? 2.5 : -2, 58, 2.8, 0xffc66a, dark);
  MODELS.drover = g;

  // Warden: system police interceptor
  g = new THREE.Group();
  const wHull = hullMat(0xeef2f7, { metalness: 0.55 }), wTrim = hullMat(0x2a62d6, { metalness: 0.55 });
  add(g, hullGeo([[-22, 0.3, 0.3], [-12, 3.4, 2], [0, 5, 2.8], [12, 5.2, 2.6], [18, 3.6, 2]], 6), wHull);
  add(g, hullGeo([[-12, 0.2, 0.2, 2], [-7, 1.8, 1.2, 2.6], [1, 2, 1.2, 2.8], [5, 0.3, 0.3, 2.5]], 6), glass);
  add(g, wingGeo([[-18, 8], [-4, -2], [4, -2], [18, 8], [18, 12], [-18, 12]], 1), wTrim, 0, -0.4, 0);
  add(g, finGeo([[8, 0], [17, 0], [18, 8], [14, 8]], 0.8), wTrim, 0, 1.5, 0);
  const red = addLight(g, 0xff3040, -2, 3.6, 2, 14), blue = addLight(g, 0x3070ff, 2, 3.6, 2, 14);
  red.userData.beacon = 0; blue.userData.beacon = 1;
  addGuns(g, dark, [-9, 9], -0.6, -6, 9);
  addEngine(g, -4, 0, 18, 2.4, 0x7ab8ff, dark); addEngine(g, 4, 0, 18, 2.4, 0x7ab8ff, dark);
  MODELS.warden = g;

  // Lancer: bounty hunter's needle, built around one big gun
  g = new THREE.Group();
  const lHull = hullMat(0x2c3038, { metalness: 0.85, roughness: 0.5 }), lTrim = hullMat(0x9a4dff, { metalness: 0.6 });
  add(g, hullGeo([[-30, 0.3, 0.3], [-16, 2.4, 2], [0, 4, 3], [14, 4.4, 3], [20, 3, 2.2]], 6), lHull);
  add(g, hullGeo([[-9, 0.2, 0.2, 2.2], [-5, 1.5, 1, 2.9], [2, 1.6, 1, 3], [5, 0.3, 0.3, 2.7]], 6), glass);
  for (const side of [-1, 1]) { const wing = add(g, wingGeo([[0, 2], [15, 10], [15, 15], [0, 12]], 0.8), lTrim, 0, 0, 0); wing.scale.x = side; wing.rotation.z = side * -0.35; }
  add(g, finGeo([[8, 0], [18, 0], [20, 6], [15, 6]], 0.7), lTrim, 0, -1.5, 0).rotation.z = Math.PI;
  addGuns(g, dark, [0], -2.6, -22, 20);
  addEngine(g, -3.2, 0, 20, 2.2, 0xc08aff, dark); addEngine(g, 3.2, 0, 20, 2.2, 0xc08aff, dark);
  MODELS.lancer = g;

  // Kryl Seeker: alien, grown rather than built
  g = new THREE.Group();
  const kryl = new THREE.MeshStandardMaterial({ color: 0x0c1814, metalness: 0.95, roughness: 0.16, emissive: 0x06381c, emissiveIntensity: 0.55, flatShading: true, envMapIntensity: 2.6 });
  const core = new THREE.IcosahedronGeometry(13, 1); core.scale(1.2, 0.55, 1.5); add(g, core, kryl);
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * TAU;
    const spike = new THREE.ConeGeometry(2.2, 20, 4); spike.rotateX(-Math.PI / 2);
    const m = add(g, spike, kryl, Math.cos(a) * 12, Math.sin(a) * 5, -5);
    m.rotation.y = -Math.cos(a) * 0.6; m.rotation.x = Math.sin(a) * 0.4;
  }
  const halo = new THREE.Mesh(new THREE.TorusGeometry(10, 0.9, 6, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x8dff5a).multiplyScalar(2.5) }));
  halo.rotation.x = Math.PI / 2; halo.userData.ring = true; halo.scale.set(1.25, 1.5, 1); g.add(halo);
  addEngine(g, 0, 0, 18, 3.2, 0x8dff5a, dark);
  MODELS.kryl = g;

  // Kryl Spore: a seeker's expendable drone
  g = new THREE.Group();
  const spore = new THREE.OctahedronGeometry(6, 0); spore.scale(0.8, 0.5, 1.5); add(g, spore, kryl);
  const eye = glowSprite(new THREE.Color(0x8dff5a).multiplyScalar(2), 9, 1); eye.position.set(0, 0, -7); g.add(eye);
  addEngine(g, 0, 0, 8, 1.4, 0x8dff5a, dark);
  MODELS.spore = g;

  // Wanted boss: a gilded Talon
  g = MODELS.talon.clone();
  const gold = hullMat(0xe0aa22, { metalness: 0.95, roughness: 0.4 });
  g.children.forEach((child, i) => { if (child.isMesh && (i === 1 || i === 2)) child.material = gold; });
  g.scale.setScalar(1.3);
  MODELS.boss = g;

  // Cargo canister, ore chunk, escape pod, missile
  g = new THREE.Group();
  add(g, boxUV(new THREE.CylinderGeometry(3, 3, 6.5, 8), 0.12), hullMat(0xa9b0b9, { metalness: 0.85 }));
  add(g, boxUV(new THREE.CylinderGeometry(3.2, 3.2, 0.9, 8), 0.12), hullMat(0xe08a1e));
  const beacon = glowSprite(0xffffff, 10, 1); beacon.userData.beacon = 2; g.add(beacon);
  MODELS.can = g;

  g = new THREE.Group();
  const rock = new THREE.DodecahedronGeometry(3.2, 0); rock.scale(1, 0.75, 1.2);
  add(g, rock, new THREE.MeshStandardMaterial({ color: 0x6d5a48, metalness: 0.5, roughness: 0.6, flatShading: true, emissive: 0x2a1606 }));
  const glint = glowSprite(0xffc070, 8, 0.9); glint.userData.beacon = 2; g.add(glint);
  MODELS.ore = g;

  g = new THREE.Group();
  const podBody = new THREE.SphereGeometry(2.4, 10, 8); podBody.scale(1, 1, 1.7);
  add(g, podBody, hullMat(0xf2f2f2, { metalness: 0.4 }));
  const podLight = glowSprite(0xff5040, 12, 1); podLight.userData.beacon = 2; g.add(podLight);
  MODELS.pod = g;

  g = new THREE.Group();
  const nose = new THREE.ConeGeometry(1.1, 7, 6); nose.rotateX(-Math.PI / 2); add(g, nose, hullMat(0xd0d4da));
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
