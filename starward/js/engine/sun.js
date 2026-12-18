// The system's star: a boiling photosphere, a corona that always faces you, and lens flare when it is in view.
import { THREE, v1, v2 } from './three.js';
import { gfx } from './gfx.js';
import { NOISE } from './glsl.js';
import { glowTexture, streakTexture } from './textures.js';

export const SUN_RADIUS = 18000;
export const SUN_DISTANCE = 400000;

const SURFACE_VS = 'varying vec3 vObj;varying vec3 vN;varying vec3 vW;void main(){vObj=position;vN=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(position,1.0);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}';
const SURFACE_FS = /* glsl */`
uniform vec3 col;uniform float time;varying vec3 vObj;varying vec3 vN;varying vec3 vW;
${NOISE}
void main(){vec3 p=normalize(vObj);vec3 V=normalize(cameraPosition-vW);
  float t=time*0.03;
  float big=fbm(p*3.0+vec3(0.0,t,0.0));
  float cells=fbm(p*14.0+vec3(t*2.0,0.0,big*2.5));
  float spots=smoothstep(0.62,0.72,fbm3(p*2.2+vec3(31.0,t*0.3,7.0)));
  float mu=max(dot(normalize(vN),V),0.0);
  float limb=0.3+0.7*pow(mu,0.6);
  // the star's colour deepened, so it survives the exposure: granules run from deep to near white
  vec3 deep=col*col*vec3(1.0,0.55,0.26);vec3 hot=mix(col,vec3(1.0),0.35);
  // kept under the bloom threshold except for the brightest granules, so the surface reads as a surface
  vec3 c=mix(deep*0.42,hot*1.02,smoothstep(0.3,0.7,cells))*(0.8+0.5*big)*limb*(1.0-0.8*spots);
  c+=deep*pow(1.0-mu,3.0)*0.7;
  gl_FragColor=vec4(c,1.0);}`;
const CORONA_FS = /* glsl */`
uniform vec3 col;uniform float time;varying vec2 vUv;
${NOISE}
void main(){vec2 q=vUv-0.5;float r=length(q)*2.0;if(r>1.0)discard;
  float a=atan(q.y,q.x);
  float rays=fbm3(vec3(cos(a)*3.0,sin(a)*3.0,time*0.02+r*1.5))*0.7+fbm3(vec3(cos(a)*9.0,sin(a)*9.0,time*0.05))*0.3;
  float core=0.16;                    // the star's disc in this quad
  float fall=pow(max(core/max(r,core),0.0),1.9);
  // nothing inside the disc itself: at this distance the depth buffer cannot be trusted to hide it
  float glow=fall*(0.5+1.0*rays)*smoothstep(1.0,0.3,r)*smoothstep(core*0.9,core*1.03,r);
  gl_FragColor=vec4(col*col*glow*1.05,1.0);}`;
// the quad is turned to the eye here, in view space, so it can never lag the camera by a frame
const QUAD_VS = 'varying vec2 vUv;void main(){vUv=uv;vec4 mv=modelViewMatrix*vec4(0.0,0.0,0.0,1.0);mv.xy+=position.xy;gl_Position=projectionMatrix*mv;}';

export function buildSun(sunDir, color) {
  const group = new THREE.Group();
  const uniforms = { col: { value: new THREE.Vector3(color.r, color.g, color.b) }, time: { value: 0 } };
  const surface = new THREE.Mesh(new THREE.SphereGeometry(SUN_RADIUS, 64, 32), new THREE.ShaderMaterial({ uniforms, vertexShader: SURFACE_VS, fragmentShader: SURFACE_FS }));
  group.add(surface);
  const coronaSize = SUN_RADIUS * 12.5;
  const corona = new THREE.Mesh(new THREE.PlaneGeometry(coronaSize, coronaSize), new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VS, fragmentShader: CORONA_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  group.add(corona);
  const pos = sunDir.clone().multiplyScalar(SUN_DISTANCE);
  group.position.copy(pos);
  return {
    group, pos, R: SUN_RADIUS, color,
    update(dt) { uniforms.time.value += dt; },
  };
}

/* ---------- lens flare: ghosts strung along the line from the sun through the middle of the view ---------- */
const FLARE_DEPTH = 10;   // camera space, in front of the near plane
const GHOSTS = [
  { at: 1, size: 0.34, tint: [1, 1, 1], streak: true, power: 0.9 },
  { at: 0.55, size: 0.035, tint: [0.5, 0.8, 1], power: 0.35 },
  { at: 0.2, size: 0.07, tint: [1, 0.7, 0.4], power: 0.22 },
  { at: -0.25, size: 0.05, tint: [0.6, 1, 0.8], power: 0.25 },
  { at: -0.6, size: 0.12, tint: [0.7, 0.6, 1], power: 0.16 },
  { at: -1.05, size: 0.22, tint: [1, 0.6, 0.5], power: 0.1 },
];
let flare = null;

function ensureFlare() {
  if (flare) return flare;
  const group = new THREE.Group();
  group.renderOrder = 60;
  const parts = GHOSTS.map(ghost => {
    const material = new THREE.SpriteMaterial({ map: ghost.streak ? streakTexture() : glowTexture(), blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true });
    const sprite = new THREE.Sprite(material);
    sprite.renderOrder = 60;
    group.add(sprite);
    return { sprite, ghost };
  });
  gfx.camera.add(group);
  flare = { group, parts };
  return flare;
}

/** True when the straight line from `from` toward `to` is blocked by a sphere. */
function blockedBy(from, to, centre, radius) {
  v1.subVectors(to, from);
  const length = v1.length();
  v1.multiplyScalar(1 / length);
  const along = v2.subVectors(centre, from).dot(v1);
  if (along < 0 || along > length) return false;
  return v2.subVectors(centre, from).addScaledVector(v1, -along).lengthSq() < radius * radius;
}

const flarePoint = new THREE.Vector3();
/** Places the flare for this frame. `occluders`: [{ pos, R }]. */
export function updateFlare(sun, occluders, visible) {
  const { camera } = gfx;
  const f = ensureFlare();
  if (!sun || !visible) { f.group.visible = false; return; }
  flarePoint.copy(sun.pos).project(camera);
  const inFront = flarePoint.z < 1;
  const offAxis = Math.max(Math.abs(flarePoint.x), Math.abs(flarePoint.y));
  let strength = inFront ? Math.max(0, 1 - Math.max(0, offAxis - 0.9) * 4) : 0;
  if (strength > 0) for (const body of occluders) if (body && blockedBy(camera.position, sun.pos, body.pos, body.R)) { strength = 0; break; }
  f.group.visible = strength > 0.01;
  if (!f.group.visible) return;
  const halfHeight = Math.tan(camera.fov * Math.PI / 360) * FLARE_DEPTH;
  const halfWidth = halfHeight * camera.aspect;
  for (const { sprite, ghost } of f.parts) {
    sprite.position.set(flarePoint.x * ghost.at * halfWidth, flarePoint.y * ghost.at * halfHeight, -FLARE_DEPTH);
    const size = ghost.size * halfHeight * 2;
    if (ghost.streak) sprite.scale.set(size * 5.5, size * 0.34, 1); else sprite.scale.set(size, size, 1);
    const p = ghost.power * strength;
    sprite.material.color.setRGB(sun.color.r * ghost.tint[0] * p, sun.color.g * ghost.tint[1] * p, sun.color.b * ghost.tint[2] * p);
  }
}
