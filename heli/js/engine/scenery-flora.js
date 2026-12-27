// The designer's plants (model/flora/) as things to draw: their geometry from the emitter's arrays
// (model/flora-kit.js), one material lit like everything else that stands on the ground, and the rings: sets of
// instances that follow the eye, for what is only ever drawn close to it (a tree's fine parts, flowers, a field's
// plants). scenery.js stands the trees' distant silhouettes in its tiles with the geometry and material from here.
//
// A plant is drawn in two pieces. Its "body" is the designer's own distant form (build with detail false) and is
// drawn as far as that kind of plant is drawn at all. What detail adds, the "fine" parts, is a second mesh of the
// same plants near the eye only; every fine part shrinks into its own middle as its plant nears the end of that
// range, so the two forms are the same silhouette throughout and nothing pops. A ring's plants thin out toward its
// edge the same way: each has a number, and stands only where the ring is still denser than that (scenery-crops.js).
import { THREE } from './three.js';
import { ENV_GLSL, CLOUD_GLSL, envUniform } from './env.js';
import { SHADOW_CASTER_M } from '../model/shadow-fit.js';
import { SHADOW_GLSL, shadowUniforms } from './shadow.js';
import { textures } from './textures.js';
import { floraMesh, floraHull } from '../model/flora-kit.js';
import { TREE_BUILD, TREE_KINDS, TREE_VARIANTS, TREE_DESIGN_H } from '../model/trees.js';

const LEAF_WRAP = 0.35;               // how far the light wraps round a lump of leaves
const LEAF_LIFT_TEXELS = 2.5;         // a crown is lumpy: its faces look for their shadow from farther out
const THIN_EDGE = 0.10;               // a ring's plant grows in over this much of the ring's density
const RING_SPHERE_M = 30;             // a ring's meshes are culled by a sphere this much wider than the ring

const VERTEX = /* glsl */`
attribute vec4 aColor;     // rgb: the designer's colour as a screen shows it; a: 1 for a fine part
attribute vec3 aCentre;    // the middle of the part this corner belongs to
uniform vec4 uFade;        // the whole plant grows in between x and y metres from the eye, shrinks away between z and w
uniform vec4 uFine;        // x, y: its fine parts shrink into their middles between these; z: a tree's sway; w: brightness
#ifdef RING
// (a plant's own number, 0..1, rides in the fourth place of its matrix's first column: it stands where the ring's density is over it)
uniform vec4 uThin;        // the ring's middle x, z; every plant stands within z metres of it, none beyond w
uniform vec4 uFlat[FLAT_MOST];     // where crops lie flat: strips from x, y to z, w
uniform float uFlatR[FLAT_MOST];   // how wide to each side
uniform int uFlats;
uniform vec4 uWind;        // the way the wind blows (x, z), how far its wave has run (radians), how far a metre-high stalk bends
#endif
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
${ENV_GLSL}
void main(){
  vec3 p=position;
  vec3 at=instanceMatrix[3].xyz;
  vec3 origin=(modelMatrix*vec4(at,1.0)).xyz;
  float d=distance(origin.xz,EYE.xz);
  float k=clamp((d-uFade.x)/(uFade.y-uFade.x),0.0,1.0)*(1.0-clamp((d-uFade.z)/(uFade.w-uFade.z),0.0,1.0));
#ifdef RING
  float dense=1.0-clamp((distance(origin.xz,uThin.xy)-uThin.z)/(uThin.w-uThin.z),0.0,1.0);
  k*=clamp((dense*dense-instanceMatrix[0].w)/${THIN_EDGE.toFixed(2)},0.0,1.0);
#endif
  k=k*k*(3.0-2.0*k);
  float fine=1.0-clamp((d-uFine.x)/(uFine.y-uFine.x),0.0,1.0);
  p=mix(p,aCentre+(p-aCentre)*fine,aColor.a)*k;
#ifndef RING
  // a tree leans with the gusts: more the higher up, each tree in its own time
  float gust=sin(TIME*1.7+origin.x*0.13+origin.z*0.17)+0.5*sin(TIME*3.1+origin.z*0.31);
  p.xz+=vec2(0.8,0.6)*gust*uFine.z*p.y*p.y;
#endif
  vec3 m0=instanceMatrix[0].xyz;
  vec3 m1=instanceMatrix[1].xyz;
  vec3 m2=instanceMatrix[2].xyz;
  // the normal of a stretched shape: divide each axis by its stretch twice (once to undo it, once to turn it over)
  vec3 n=m0*(normal.x/max(dot(m0,m0),1e-6))+m1*(normal.y/max(dot(m1,m1),1e-6))+m2*(normal.z/max(dot(m2,m2),1e-6));
  vec3 local=m0*p.x+m1*p.y+m2*p.z+at;
#ifdef RING
  // a stalk bends downwind, more the higher up: a steady lean, a wave that runs with the wind, a flutter of its own
  float high=local.y-at.y;
  float wave=sin(uWind.z-dot(origin.xz,uWind.xy)*0.45)+0.4*sin(TIME*2.9+instanceMatrix[0].w*6.3);
  local.xz+=uWind.xy*(uWind.w*high*high*(0.5+0.5*wave));
  // pressed down by wheels or by a helicopter: what stood lies on the ground, away from the middle of the strip
  float flat_=0.0;
  vec2 away=vec2(1.0,0.0);
  for(int i=0;i<uFlats;i++){
    vec2 q=origin.xz-uFlat[i].xy,s=uFlat[i].zw-uFlat[i].xy;
    q-=s*clamp(dot(q,s)/max(dot(s,s),0.01),0.0,1.0);
    float r=length(q),f=1.0-smoothstep(uFlatR[i]-0.5,uFlatR[i]+0.5,r);
    if(f>flat_){flat_=f;away=q/max(r,0.01);}
  }
  float bent=flat_*1.45;
  local.y=at.y+high*cos(bent)*(1.0-0.4*flat_);
  local.xz+=away*(high*sin(bent)*0.7);
#endif
  vec3 c=aColor.rgb*aColor.rgb*uFine.w;
#ifdef USE_INSTANCING_COLOR
  c*=instanceColor;
#endif
  vNormal=normalize((modelMatrix*vec4(n,0.0)).xyz);
  vWorld=(modelMatrix*vec4(local,1.0)).xyz;
  vColor=c;
  // (placed from the eye, not from the world's middle: 100 km out a world coordinate is good to a centimetre, a petal's width)
  gl_Position=projectionMatrix*(modelViewMatrix*vec4(local,1.0));
}`;

// The same shapes drawn from the sun for the shadow picture: a plant's body, shrinking and swaying as VERTEX has it.
const DEPTH_VERTEX = /* glsl */`
uniform vec4 uFade;
uniform vec4 uFine;
uniform vec2 uShade;       // x: the shape is drawn this share of its plant's width further from the sun; y: 1, the shape is whole however near the eye
${ENV_GLSL}
void main(){
  vec3 p=position;
  vec3 at=instanceMatrix[3].xyz;
  vec3 origin=(modelMatrix*vec4(at,1.0)).xyz;
  float d=distance(origin.xz,EYE.xz);
  float k=max(uShade.y,clamp((d-uFade.x)/(uFade.y-uFade.x),0.0,1.0))*(1.0-clamp((d-uFade.z)/(uFade.w-uFade.z),0.0,1.0));
  k=k*k*(3.0-2.0*k);
  p*=k;
  float gust=sin(TIME*1.7+origin.x*0.13+origin.z*0.17)+0.5*sin(TIME*3.1+origin.z*0.31);
  p.xz+=vec2(0.8,0.6)*gust*uFine.z*p.y*p.y;
  vec4 mv=modelViewMatrix*(instanceMatrix*vec4(p,1.0));
  // (the picture is drawn along the sun's rays: a point moved along them throws the same shadow on the ground)
  mv.z-=uShade.x*length(instanceMatrix[0].xyz);
  gl_Position=projectionMatrix*mv;
}`;
const DEPTH_FRAGMENT = 'void main(){gl_FragColor=vec4(1.0);}';

const FRAGMENT = /* glsl */`
uniform sampler2D tNoise;
uniform vec4 uLook;        // x: how far the light wraps round a shape, w: how far (texels of the shadow picture) a point is lifted off its face
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
${ENV_GLSL}
${CLOUD_GLSL}
${SHADOW_GLSL}
void main(){
  vec3 N=normalize(vNormal);
  float cloud=cloudField(vWorld.xz+SUN_DIR.xz/SUN_DIR.y*(CLOUD_ALT-vWorld.y));
  float sunlit=1.0-0.78*cloud;
  vec3 toHeli=HELI_POS-vWorld;
  float up=dot(toHeli,SUN_DIR);
  float off=length(toHeli-SUN_DIR*up);
  float soft=HELI_R+up*0.035;
  float cover;
  sunlit*=sunShadow(vWorld,N,uLook.w,0.12,cover);
  // (the real shadows reach up only so far: above that height the helicopter's is the disc again)
  float realHeli=cover*(1.0-smoothstep(${(SHADOW_CASTER_M * 0.8).toFixed(1)},${(SHADOW_CASTER_M * 0.97).toFixed(1)},toHeli.y));
  sunlit*=1.0-0.72*(1.0-realHeli)*step(0.0,up)*(1.0-smoothstep(soft*0.45,soft*1.15,off))*exp(-max(up,0.0)/900.0);
  float nl=max((dot(N,SUN_DIR)+uLook.x)/(1.0+uLook.x),0.0);
  vec3 light=SUN_COL*nl*sunlit+AMB_SKY*(0.55+0.45*N.y)+AMB_GROUND;
  gl_FragColor=vec4(applyHaze(vColor*light,vWorld),1.0);
}`;

export const FLAT_MOST = 12;
export const flatUniforms = { uFlat: { value: Array.from({ length: FLAT_MOST }, () => new THREE.Vector4()) }, uFlatR: { value: new Float32Array(FLAT_MOST) }, uFlats: { value: 0 } };
/** Where the crops lie flat this frame: strips { ax, az, bx, bz, r }, the first `count` of them (model/tanker-act.js: laidFlat). */
export function layCropsFlat(strips, count) {
  flatUniforms.uFlats.value = Math.min(count, FLAT_MOST);
  for (let i = 0; i < flatUniforms.uFlats.value; i++) {
    const strip = strips[i];
    flatUniforms.uFlat.value[i].set(strip.ax, strip.az, strip.bx, strip.bz);
    flatUniforms.uFlatR.value[i] = strip.r;
  }
}

/**
 * A material for the designer's plants. options: { fade: [in0, in1, out0, out1] metres from the eye, fine: [from, to]
 * (the fine parts shrink away between these), swayM (a tree's), tone (x on the colours), ring (the plants are a
 * ring's: they thin toward its edge and bend in the wind) }. Its `userData.depth` draws the same plants into the
 * shadow picture; with shadeNear, whole even where `fade` has not yet let them grow in, and with shadeBack that
 * share of the plant's width further from the sun: the same shadow on the ground, and a hull that throws the shadow
 * of the tree drawn round it does not shade the leaves of that tree's sunny side that lie just inside it.
 */
export function makeFloraMaterial(options = {}) {
  const fade = options.fade || [-2, -1, 1e8, 2e8], fine = options.fine || [1e8, 2e8];
  const uniforms = {
    uEnv: envUniform(),
    tNoise: { value: textures.noise },
    uFade: { value: new THREE.Vector4(fade[0], fade[1], fade[2], fade[3]) },
    uFine: { value: new THREE.Vector4(fine[0], fine[1], options.swayM || 0, options.tone || 1) },
    uLook: { value: new THREE.Vector4(LEAF_WRAP, 0, 0, LEAF_LIFT_TEXELS) },
    ...shadowUniforms,
  };
  const defines = {};
  if (options.ring) {
    defines.RING = 1;
    defines.FLAT_MOST = FLAT_MOST;
    Object.assign(uniforms, flatUniforms);
    uniforms.uThin = { value: new THREE.Vector4(0, 0, 1, 2) };
    uniforms.uWind = { value: new THREE.Vector4(1, 0, 0, 0) };
  }
  const material = new THREE.ShaderMaterial({ defines, uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT });
  material.userData.depth = new THREE.ShaderMaterial({
    uniforms: { uEnv: uniforms.uEnv, uFade: uniforms.uFade, uFine: uniforms.uFine, uShade: { value: new THREE.Vector2(options.shadeBack || 0, options.shadeNear ? 1 : 0) } }, vertexShader: DEPTH_VERTEX, fragmentShader: DEPTH_FRAGMENT,
  });
  return material;
}

/** The emitter's arrays as a geometry: colours and normals as bytes, the fine mark in the colour's fourth. */
export function floraGeometry(build, options) {
  return meshGeometry(floraMesh(build, options));
}
/** A plant's hull (flora-kit.js: floraHull) as a geometry: the same lists, so the same material draws it. */
export function hullGeometry(build, options) {
  return meshGeometry(floraHull(build, options));
}
/** Any lists of that kind as a geometry. */
export function meshGeometry(mesh) {
  const n = mesh.vertices;
  const colour = new Uint8Array(n * 4), normal = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) {
    // (the kit hands colours squared, as the shaders light them; a byte holds the display value far better)
    for (let c = 0; c < 3; c++) colour[i * 4 + c] = Math.round(Math.sqrt(mesh.colour[i * 3 + c]) * 255);
    colour[i * 4 + 3] = mesh.fine[i] ? 255 : 0;
    for (let c = 0; c < 3; c++) normal[i * 4 + c] = Math.round(mesh.normal[i * 3 + c] * 127);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colour, 4, true));
  geometry.setAttribute('aCentre', new THREE.BufferAttribute(mesh.centre, 3));
  geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  geometry.computeBoundingSphere();
  geometry.userData.triangles = mesh.triangles;
  return geometry;
}

/** Which of a kind's shapes a tile's trees of that kind are drawn with: one for the whole tile, so a tile is one mesh a kind. */
export function treeVariant(kind, cx, cz) {
  return (((cx * 3 + cz * 5 + kind) % TREE_VARIANTS) + TREE_VARIANTS) % TREE_VARIANTS;
}
/** Where a kind's shape of a variant is in the lists below. */
export const treeSlot = (kind, variant) => kind * TREE_VARIANTS + variant;

/** Every kind of tree as its hull, one unit tall: what a tree is drawn as between its body and the far form. */
export function treeHulls() {
  const list = [];
  for (let kind = 0; kind < TREE_KINDS; kind++) list.push(hullGeometry(TREE_BUILD[kind], { unit: TREE_DESIGN_H[kind] }));
  return list;
}

/**
 * A tree of closed wood from afar: a crown of ten triangles, one unit tall and one wide to either side (the caller
 * gives it its kind's width and colour), lighter at the top, dark underneath. No stem: its neighbours hide it.
 */
export function crownLump() {
  const sides = 5, n = sides + 2;
  const mesh = { vertices: n, triangles: 2 * sides, position: new Float32Array(n * 3), normal: new Float32Array(n * 3), colour: new Float32Array(n * 3), centre: new Float32Array(n * 3), fine: new Uint8Array(n), index: new Uint16Array(sides * 6) };
  const corner = (i, x, y, z, nx, ny, nz, light) => {
    mesh.position.set([x, y, z], i * 3); mesh.normal.set([nx, ny, nz], i * 3); mesh.colour.fill(light, i * 3, i * 3 + 3);
  };
  corner(0, 0, 1, 0, 0, 1, 0, 1);
  corner(1, 0, 0.16, 0, 0, -1, 0, 0.30);
  for (let s = 0; s < sides; s++) {
    const a = s / sides * Math.PI * 2, x = Math.cos(a), z = Math.sin(a), next = 2 + (s + 1) % sides;
    corner(2 + s, x * 1.12, 0.56, z * 1.12, x * 0.85, 0.5, z * 0.85, 0.66);
    mesh.index.set([0, next, 2 + s, 1, 2 + s, next], s * 6);
  }
  return meshGeometry(mesh);
}

/** Every kind of tree in every variant, one unit tall: `which` 'body' (the distant form) or 'fine' (what detail adds). */
export function treeGeometries(which) {
  const list = [];
  for (let kind = 0; kind < TREE_KINDS; kind++) {
    for (let variant = 0; variant < TREE_VARIANTS; variant++) list.push(floraGeometry(TREE_BUILD[kind], { variant, which, unit: TREE_DESIGN_H[kind] }));
  }
  return list;
}

// ---- rings ---------------------------------------------------------------------------------------------------------

/**
 * A ring: up to `capacity` instances of each of `geometries`, drawn with one material round a middle that follows
 * the eye. fill(ring, x, z) is asked for everything within ring.reachM of a new middle whenever the middle has
 * moved stepM, and answers by calling ring.put (or ring.copy) for each; it returns false, having put nothing, when it could not
 * say yet (the ring is then asked again next frame). casts: the plants throw shadows.
 */
export function makeRing(scene, { geometries, material, capacity, reachM, stepM, fill, casts = false }) {
  const meshes = geometries.map(geometry => {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.matrixAutoUpdate = false;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), reachM + RING_SPHERE_M);
    mesh.count = 0;
    // (drawn once with nothing in it, behind the loading screen: its shader is compiled before the first flight)
    mesh.visible = true;
    mesh.castShadow = casts;
    mesh.customDepthMaterial = material.userData.depth;
    scene.add(mesh);
    return mesh;
  });
  const ring = { meshes, material, capacity, reachM, stepM, fill, x: Infinity, z: Infinity, y: 0, stale: true, warm: true, on: true, counts: new Int32Array(geometries.length), instances: 0, triangles: 0, put: null, copy: null };
  /** One plant into mesh `slot`: where, its three stretches, its turn, its tint, its number. */
  ring.put = (slot, x, y, z, sx, sy, sz, turn, r, g, b, seed = 0) => {
    const at = ring.counts[slot];
    if (at >= capacity) return;
    const mesh = meshes[slot], m = mesh.instanceMatrix.array, c = mesh.instanceColor.array;
    const cos = Math.cos(turn), sin = Math.sin(turn), o = at * 16;
    m[o] = cos * sx; m[o + 1] = 0; m[o + 2] = -sin * sx; m[o + 3] = seed;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = sin * sz; m[o + 9] = 0; m[o + 10] = cos * sz; m[o + 11] = 0;
    m[o + 12] = x - ring.x; m[o + 13] = y - ring.y; m[o + 14] = z - ring.z; m[o + 15] = 1;
    c[at * 3] = r; c[at * 3 + 1] = g; c[at * 3 + 2] = b;
    ring.counts[slot] = at + 1;
  };
  /** One plant as another mesh has it: its matrix (from `o` of the list `from`) and colour, its foot (ex, ez) from the ring's middle and y high. */
  ring.copy = (slot, from, o, colours, co, ex, y, ez) => {
    const at = ring.counts[slot];
    if (at >= capacity) return;
    const m = meshes[slot].instanceMatrix.array, c = meshes[slot].instanceColor.array, q = at * 16;
    for (let i = 0; i < 12; i++) m[q + i] = from[o + i];
    m[q + 12] = ex; m[q + 13] = y - ring.y; m[q + 14] = ez; m[q + 15] = 1;
    c[at * 3] = colours[co]; c[at * 3 + 1] = colours[co + 1]; c[at * 3 + 2] = colours[co + 2];
    ring.counts[slot] = at + 1;
  };
  return ring;
}

function send(attribute, count) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count);
  attribute.needsUpdate = true;
}

/** Empties a ring and switches it off (or on again: it fills at its next update). */
export function switchRing(ring, on) {
  ring.on = on;
  ring.stale = true;
  if (on) return;
  for (const mesh of ring.meshes) { mesh.count = 0; mesh.visible = false; }
  ring.instances = 0;
  ring.triangles = 0;
}

/**
 * Every frame: the ring's middle is (x, z) on ground `y` high. Fills the ring again when the middle has moved a
 * step, or when what stands has changed (ring.stale).
 */
export function updateRing(ring, x, y, z) {
  if (!ring.on) return;
  if (ring.warm) {
    // the frame behind the loading screen has drawn the empty meshes: from now on an empty one is not drawn
    ring.warm = false;
    ring.stale = true;
    return;
  }
  if (!ring.stale && Math.abs(x - ring.x) < ring.stepM && Math.abs(z - ring.z) < ring.stepM) return;
  const wasX = ring.x, wasZ = ring.z, wasY = ring.y;
  ring.x = x; ring.z = z; ring.y = y;
  ring.counts.fill(0);
  if (ring.fill(ring, x, z) === false) {
    // not ready: what stands now stays where it is, and the ring is asked again
    ring.x = wasX; ring.z = wasZ; ring.y = wasY;
    for (let k = 0; k < ring.meshes.length; k++) ring.counts[k] = ring.meshes[k].count;
    ring.stale = true;
    return;
  }
  ring.stale = false;
  ring.instances = 0;
  ring.triangles = 0;
  for (let k = 0; k < ring.meshes.length; k++) {
    const mesh = ring.meshes[k], count = ring.counts[k];
    mesh.count = count;
    mesh.visible = count > 0;
    if (count === 0) continue;
    mesh.position.set(x, y, z);
    mesh.updateMatrix();
    mesh.updateMatrixWorld(true);
    send(mesh.instanceMatrix, count * 16);
    send(mesh.instanceColor, count * 3);
    ring.instances += count;
    ring.triangles += count * mesh.geometry.userData.triangles;
  }
}
