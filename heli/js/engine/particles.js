// Two pools of particles: fire (additive light: flame, sparks, flashes) and smoke (lit by the sky, hazed: smoke,
// dust, spray). Each particle is one camera-facing quad of an instanced mesh, not a GL point, because a point's
// size is capped by the GPU and a point vanishes whole when its middle leaves the screen: a blast 50 m ahead must
// fill the view. A particle is written once, when it is emitted; the vertex shader moves, grows and fades it from
// its age, so a frame costs nothing in JavaScript but the upload of what was emitted since the last one.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { ENV_GLSL, envUniform } from './env.js';
import { textures } from './textures.js';

export const FIRE_COUNT = 3072;
export const SMOKE_COUNT = 4096;
const STRIDE = 20;                      // floats per particle: five vec4 (a0..a4)
const FIRE_ORDER = 12, SMOKE_ORDER = 11;   // smoke first, so flame shows on top of its own smoke
const WIND_X_MS = 2.4, WIND_Z_MS = 1.1;    // a light breeze from the west-north-west leans every column
const BLAST_LIGHT_RADIUS_M = 45;           // how far a blast's light reaches into smoke before it falls off

/**
 * Both pools share this vertex layout:
 *   a0 = start position xyz, time of birth
 *   a1 = start velocity xyz, life in seconds
 *   a2 = fire: colour rgb, size   | smoke: shade, alpha, heat, size
 *   a3 = fire: drag, grow, gravity, 0 | smoke: drag, grow, rise, cool
 *   a4 = fire: unused             | smoke: half-axis of a stretched puff xyz, warm
 * MOTION is the same in both: where the particle is now, and how fast it is going.
 */
const HEAD = /* glsl */`
attribute vec4 a0;attribute vec4 a1;attribute vec4 a2;attribute vec4 a3;attribute vec4 a4;
uniform float uNow;
${ENV_GLSL}
float hash1(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
// Projects a corner, but tests its depth as if the quad stood a radius nearer: the ground in front of a low puff
// would otherwise cut its lower half off in a straight line.
vec4 projectNear(vec4 mv,float r){
  vec4 at=projectionMatrix*mv;
  vec4 nearer=projectionMatrix*vec4(mv.xy,min(mv.z+r,max(mv.z,-1.5)),1.0);
  at.z=nearer.z/max(nearer.w,0.0001)*at.w;
  return at;
}
`;

const FIRE_VERTEX = HEAD + /* glsl */`
varying vec3 vColor;varying vec3 vQ;varying vec3 vLook;
const float BLUR_S=0.022;            // a spark is drawn as the streak it flies in this long
void main(){
  float age=uNow-a0.w;
  float k=age/max(a1.w,0.001);
  float dead=(age<0.0||k>=1.0)?1.0:0.0;
  float drag=a3.x;
  float slow=exp(-min(drag*age,30.0));
  float run=drag>0.001?(1.0-slow)/drag:age;
  vec3 wp=a0.xyz+a1.xyz*run;
  wp.y-=0.5*a3.z*age*age;
  vec3 vel=a1.xyz*slow;
  vel.y-=a3.z*age;
  float r=max(a2.w+a3.y*age,0.0)*0.5;
  vec4 mv=viewMatrix*vec4(wp,1.0);
  vec2 vv=(viewMatrix*vec4(vel,0.0)).xy;
  float sp=length(vv);
  vec2 ax=sp>0.01?vv/sp:vec2(1.0,0.0);
  float h=min(sp*BLUR_S*0.5,r*14.0);
  // a far spark never shrinks below a pixel and a half: it stays a point of light
  float rr=max(r,-mv.z*0.0012);
  mv.xy+=ax*position.x*(rr+h)+vec2(-ax.y,ax.x)*position.y*rr;
  vQ=vec3(position.x*(rr+h)/max(rr,0.0001),position.y,h/max(rr,0.0001));
  vColor=a2.xyz*(r/max(rr,0.0001))*(r/max(rr,0.0001));
  vLook=vec3(1.0-k,(1.0-hazeAmount(wp))*mix(1.0,NIGHT_FIRE,NIGHT),hash1(a0.xz+a0.w));
  gl_Position=dead>0.5?vec4(2.0,2.0,2.0,1.0):projectNear(mv,r);
}`;

// A fire particle cools as it fades: white-hot, then its own colour, then a dull red ember.
const FIRE_FRAGMENT = /* glsl */`
uniform sampler2D tNoise;
varying vec3 vColor;varying vec3 vQ;varying vec3 vLook;
void main(){
  vec2 c=vec2(max(abs(vQ.x)-vQ.z,0.0),vQ.y);
  float d2=dot(c,c);
  if(d2>=1.0)discard;
  float n=texture2D(tNoise,vQ.xy*0.09+vLook.z*vec2(7.3,3.1)).g;
  float a=exp(-d2*3.4)*(1.0-d2)*(0.5+1.0*n);
  float t=vLook.x;
  float peak=max(vColor.r,max(vColor.g,vColor.b));
  vec3 hot=mix(vColor,vec3(peak),0.55*smoothstep(0.7,1.0,t));
  vec3 col=mix(vColor*vec3(1.0,0.36,0.14),hot,smoothstep(0.0,0.55,t));
  gl_FragColor=vec4(col*a*t*(0.35+0.65*t)*vLook.y,1.0);
}`;

const SMOKE_VERTEX = HEAD + /* glsl */`
uniform vec3 uWind;uniform vec4 uFlash;uniform vec3 uFlashCol;
varying vec3 vQ;varying vec4 vLook;varying vec3 vSun;varying vec4 vHaze;varying vec3 vLight;varying vec3 vSeed;
void main(){
  float age=uNow-a0.w;
  float k=age/max(a1.w,0.001);
  float dead=(age<0.0||k>=1.0)?1.0:0.0;
  float drag=a3.x;
  float slow=exp(-min(drag*age,30.0));
  float run=drag>0.001?(1.0-slow)/drag:age;
  vec3 wp=a0.xyz+a1.xyz*run;
  wp.y+=a3.z*age;
  // smoke takes up the wind as it loses its own push
  wp+=uWind*(age*age/(age+1.2));
  float r=max(a2.w+a3.y*age,0.0)*0.5;
  vec4 mv=viewMatrix*vec4(wp,1.0);
  float seed=hash1(a0.xz+a0.w);
  vec2 av=(viewMatrix*vec4(a4.xyz,0.0)).xy;
  float h=length(av);
  float turn=seed*6.2831853;
  vec2 ax=h>0.001?av/h:vec2(cos(turn),sin(turn));
  vec2 side=vec2(-ax.y,ax.x);
  mv.xy+=ax*position.x*(r+h)+side*position.y*r;
  float inv=1.0/max(r,0.0001);
  vQ=vec3(position.x*(r+h)*inv,position.y,h*inv);
  vec3 sv=(viewMatrix*vec4(SUN_DIR,0.0)).xyz;
  vSun=vec3(dot(sv.xy,ax),dot(sv.xy,side),sv.z);
  vLook=vec4(a2.x,a2.y,a2.z*exp(-min(a3.w*age,30.0)),k);
  vHaze=vec4(hazeColor(normalize(wp-EYE)),hazeAmount(wp));
  vec3 toFlash=wp-uFlash.xyz;
  vLight=uFlashCol*(uFlash.w/(1.0+dot(toFlash,toFlash)/${(BLAST_LIGHT_RADIUS_M * BLAST_LIGHT_RADIUS_M).toFixed(1)}));
  vLight*=mix(1.0,NIGHT_FIRE,NIGHT);
  vSeed=vec3(seed*5.7,fract(seed*13.3)*3.1,a4.w);
  gl_Position=dead>0.5?vec4(2.0,2.0,2.0,1.0):projectNear(mv,r);
}`;

// A puff is a soft ball (or a capsule, when stretched along a trail) whose edge is eaten by noise, more as it
// ages, so it breaks up instead of fading as a disc. It is lit by the sky and the sun as a ball would be.
const SMOKE_FRAGMENT = /* glsl */`
uniform sampler2D tNoise;
${ENV_GLSL}
varying vec3 vQ;varying vec4 vLook;varying vec3 vSun;varying vec4 vHaze;varying vec3 vLight;varying vec3 vSeed;
void main(){
  float cx=sign(vQ.x)*max(abs(vQ.x)-vQ.z,0.0);
  float d2=cx*cx+vQ.y*vQ.y;
  if(d2>=1.0)discard;
  float k=vLook.w;
  vec2 uv=vQ.xy*0.085+vSeed.xy+vec2(0.0,-k*0.05);
  float n=texture2D(tNoise,uv).g*0.64+texture2D(tNoise,uv*0.9+0.31).a*0.36;
  float dens=(1.0-d2)*(0.22+1.55*n);
  float eat=0.12+0.50*k;
  // a ball of smoke is thin at its rim: without this a puff seen close is a flat disc
  float a=smoothstep(eat,eat+0.42,dens)*(0.22+0.78*(1.0-d2))*vLook.y*smoothstep(0.0,0.05,k)*(1.0-smoothstep(0.35,1.0,k));
  if(a<0.004)discard;
  vec3 nrm=normalize(vec3(cx+(n-0.5)*0.9,vQ.y+(n-0.5)*0.9,sqrt(1.0-d2)+0.25));
  float wrap=clamp(dot(nrm,vSun)*0.62+0.38,0.0,1.0);
  vec3 light=AMB_SKY*1.25+AMB_GROUND*0.7+SUN_COL*(0.10+0.46*wrap)+vLight;
  vec3 tint=vLook.x*mix(vec3(1.0),vec3(1.0,0.80,0.58),vSeed.z)*(0.72+0.5*n);
  vec3 col=mix(tint*light,vHaze.rgb,vHaze.a);
  // the fire still inside a fresh puff shows through its thin places
  vec3 glow=vec3(7.0,2.3,0.45)*vLook.z*(0.25+1.9*n*n)*(1.0-d2)*(1.0-vHaze.a)*mix(1.0,NIGHT_FIRE,NIGHT);
  gl_FragColor=vec4((col+glow)*a,a);
}`;

// By night the picture is exposed about seven times brighter, so light sources are turned down to keep their colour.
const NIGHT_FIRE = 0.13;

let fire = null;
let smoke = null;
let now = 0;
let drivenByFx = false;

function makePool(count, material, order) {
  const data = new Float32Array(count * STRIDE);
  const buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  for (let i = 0; i < 5; i++) geometry.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4));
  geometry.instanceCount = count;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  gfx.scene.add(mesh);
  return { count, data, buffer, mesh, head: 0, low: count, high: -1 };
}

/** The next slot of a pool (the oldest particle is the one overwritten), as an offset into its data. */
function claim(pool) {
  const i = pool.head;
  pool.head = i + 1 === pool.count ? 0 : i + 1;
  if (i < pool.low) pool.low = i;
  if (i > pool.high) pool.high = i;
  return i * STRIDE;
}

/** Sends the slots written since the last frame to the GPU, and nothing else. */
function upload(pool) {
  if (pool.high < pool.low) return;
  const buffer = pool.buffer;
  let low = pool.low, high = pool.high;
  // three.js forgets a stretch when it has sent it. If the last one is still waiting (no frame was drawn since: a
  // hidden tab, a test that steps without drawing), send both together as one, so the list never grows.
  const waiting = buffer.updateRanges[0];
  if (waiting) {
    low = Math.min(low, waiting.start / STRIDE);
    high = Math.max(high, (waiting.start + waiting.count) / STRIDE - 1);
    buffer.clearUpdateRanges();
  }
  buffer.addUpdateRange(low * STRIDE, (high - low + 1) * STRIDE);
  buffer.needsUpdate = true;
  pool.low = pool.count;
  pool.high = -1;
}

export function initParticles() {
  if (fire) return;
  const shared = { uNow: { value: 0 }, uEnv: envUniform(), tNoise: { value: textures.noise } };
  const fireMaterial = new THREE.ShaderMaterial({
    uniforms: shared,
    defines: { NIGHT_FIRE: NIGHT_FIRE.toFixed(3) },
    vertexShader: FIRE_VERTEX, fragmentShader: FIRE_FRAGMENT,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });
  const smokeMaterial = new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uWind: { value: new THREE.Vector3(WIND_X_MS, 0, WIND_Z_MS) },
      uFlash: { value: new THREE.Vector4(0, 0, 0, 0) },
      uFlashCol: { value: new THREE.Vector3(1, 0.6, 0.3) },
    },
    defines: { NIGHT_FIRE: NIGHT_FIRE.toFixed(3) },
    vertexShader: SMOKE_VERTEX, fragmentShader: SMOKE_FRAGMENT,
    blending: THREE.NormalBlending, premultipliedAlpha: true, transparent: true, depthWrite: false,
  });
  smoke = makePool(SMOKE_COUNT, smokeMaterial, SMOKE_ORDER);
  fire = makePool(FIRE_COUNT, fireMaterial, FIRE_ORDER);
  now = 0;
}

/**
 * A glowing particle. Colour is linear HDR (4..30 glows). `drag` slows it (per second), `grow` swells it
 * (metres per second), `gravity` pulls it down (m/s^2; 0 for flame, 9.8 for sparks).
 */
export function emitFire(x, y, z, vx, vy, vz, size, life, r, g, b, drag = 0, grow = 0, gravity = 0) {
  const d = fire.data;
  const j = claim(fire);
  d[j] = x; d[j + 1] = y; d[j + 2] = z; d[j + 3] = now;
  d[j + 4] = vx; d[j + 5] = vy; d[j + 6] = vz; d[j + 7] = life;
  d[j + 8] = r; d[j + 9] = g; d[j + 10] = b; d[j + 11] = size;
  d[j + 12] = drag; d[j + 13] = grow; d[j + 14] = gravity; d[j + 15] = 0;
}

/**
 * A puff of smoke, dust or spray. `shade` is how light it is (0.05 soot, 0.5 dust, 0.9 steam and spray), `rise` a
 * steady climb in m/s (negative: it falls back), `heat` the fire still inside it (it glows orange and dies down at
 * `cool` per second), `warm` 0..1 tints it earth-brown.
 */
export function emitSmoke(x, y, z, vx, vy, vz, size, life, shade, alpha, drag = 0, grow = 0, rise = 0, heat = 0, warm = 0, cool = 3) {
  const d = smoke.data;
  const j = claim(smoke);
  d[j] = x; d[j + 1] = y; d[j + 2] = z; d[j + 3] = now;
  d[j + 4] = vx; d[j + 5] = vy; d[j + 6] = vz; d[j + 7] = life;
  d[j + 8] = shade; d[j + 9] = alpha; d[j + 10] = heat; d[j + 11] = size;
  d[j + 12] = drag; d[j + 13] = grow; d[j + 14] = rise; d[j + 15] = cool;
  d[j + 16] = 0; d[j + 17] = 0; d[j + 18] = 0; d[j + 19] = warm;
}

/**
 * A puff drawn out between two points (a length of trail): one of these per frame keeps the smoke behind a
 * missile unbroken at any speed. It is as thick as `size` and as long as the two points are apart.
 */
export function emitSmokeStreak(x0, y0, z0, x1, y1, z1, vx, vy, vz, size, life, shade, alpha, drag = 0, grow = 0, rise = 0, heat = 0, cool = 3) {
  const d = smoke.data;
  const j = claim(smoke);
  d[j] = (x0 + x1) * 0.5; d[j + 1] = (y0 + y1) * 0.5; d[j + 2] = (z0 + z1) * 0.5; d[j + 3] = now;
  d[j + 4] = vx; d[j + 5] = vy; d[j + 6] = vz; d[j + 7] = life;
  d[j + 8] = shade; d[j + 9] = alpha; d[j + 10] = heat; d[j + 11] = size;
  d[j + 12] = drag; d[j + 13] = grow; d[j + 14] = rise; d[j + 15] = cool;
  d[j + 16] = (x1 - x0) * 0.5; d[j + 17] = (y1 - y0) * 0.5; d[j + 18] = (z1 - z0) * 0.5; d[j + 19] = 0;
}

/** The light of the latest blast, which smoke near it catches. Intensity 0 puts it out. */
export function setSmokeLight(x, y, z, intensity, r, g, b) {
  if (!smoke) return;
  const uniforms = smoke.mesh.material.uniforms;
  uniforms.uFlash.value.set(x, y, z, intensity);
  uniforms.uFlashCol.value.set(r, g, b);
}

function step(dt) {
  if (!fire) return;
  now += dt;
  fire.mesh.material.uniforms.uNow.value = now;   // the two materials share this uniform object
  upload(fire);
  upload(smoke);
}

/** fx.js steps the pools itself from updateFx; once it has, a separate call from the loop does nothing. */
export function stepParticlesFromFx(dt) {
  drivenByFx = true;
  step(dt);
}

/** Advances both pools. Harmless to call as well as updateFx (fx.js already steps them: then this is ignored). */
export function updateParticles(dt) {
  if (!drivenByFx) step(dt);
}

export function clearParticles() {
  if (!fire) return;
  // a life of zero is a dead particle; the clock starts again so ages stay small and exact
  for (const pool of [fire, smoke]) {
    pool.data.fill(0);
    pool.head = 0;
    pool.low = 0;
    pool.high = pool.count - 1;
  }
  now = 0;
  step(0);
}
