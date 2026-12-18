// Things that flash and fly apart: explosions with fireball, sparks, shock ring and tumbling wreckage;
// sparks; shield bubbles that flare where a ship is hit; and the speed dust and hyperspace tunnel.
import { THREE, TAU, randUnit, v1, v2 } from './three.js';
import { gfx } from './gfx.js';
import { NOISE } from './glsl.js';
import { emit } from './particles.js';
import { glowSprite, ringTexture } from './textures.js';

const FIRE_COLORS = [0xfff1b0, 0xffd070, 0xffa040, 0xff7020, 0xe84810];
const flashes = [];   // { sprite, t, max, size, ring }
const debris = [];    // { mesh, vel, spin, life }
const bubbles = [];   // { mesh, t, target, radius }
const pops = [];      // delayed secondary blasts { t, pos, scale, tint }
let debrisGeometry = null;
let debrisMaterial = null;
let bubbleGeometry = null;
const scratch = new THREE.Vector3();

export function initFx() {
  debrisGeometry = new THREE.TetrahedronGeometry(2.4, 0);
  debrisGeometry.userData.shared = true;
  debrisMaterial = new THREE.MeshStandardMaterial({ color: 0x5a5f66, metalness: 0.7, roughness: 0.5, flatShading: true, emissive: new THREE.Color(0xff5a10).multiplyScalar(0.35) });
  debrisMaterial.userData.shared = true;
  bubbleGeometry = new THREE.SphereGeometry(1, 40, 28);
}

function addFlash(pos, color, size, seconds, ring = false) {
  const sprite = ring
    ? new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
    : glowSprite(color, 10, 1);
  sprite.position.copy(pos);
  gfx.scene.add(sprite);
  flashes.push({ sprite, t: 0, max: seconds, size, ring });
}

/**
 * An explosion at `pos`. `scale` 1 is a fighter; `tint` colours the sparks and flash.
 * Returns nothing; the caller plays the sound and shakes the camera.
 */
export function explode(pos, scale = 1, tint = null) {
  const hot = new THREE.Color(tint || 0xffd090).multiplyScalar(2);
  // the fireball: a tight knot of flame that swells and cools (additive, so a little goes a long way)
  const fire = Math.round(44 * scale);
  for (let i = 0; i < fire; i++) {
    randUnit(scratch).multiplyScalar((20 + Math.random() * 150) * scale);
    emit(pos, scratch, FIRE_COLORS[1 + Math.floor(Math.random() * (FIRE_COLORS.length - 1))], (8 + Math.random() * 15) * scale, 0.5 + Math.random() * 1.1, 2, 13 * scale);
  }
  // fast sparks thrown clear
  for (let i = 0; i < fire * 1.3; i++) {
    randUnit(scratch).multiplyScalar((260 + Math.random() * 760) * scale);
    emit(pos, scratch, tint || 0xfff0d0, 2.2 + Math.random() * 2.6, 0.3 + Math.random() * 0.9, 0.6, 0);
  }
  // slow embers that hang in the wreck's place
  for (let i = 0; i < 12 * scale; i++) {
    randUnit(scratch).multiplyScalar((8 + Math.random() * 40) * scale);
    emit(pos, scratch, 0xff6a28, (12 + Math.random() * 16) * scale, 1.4 + Math.random() * 1.6, 0.8, 6 * scale);
  }
  addFlash(pos, hot, 120 * scale, 0.32);
  addFlash(pos, new THREE.Color(tint || 0xffe0b0).multiplyScalar(0.55), 420 * scale, 0.7, true);
  for (let i = 0; i < Math.round(9 * scale); i++) {
    const mesh = new THREE.Mesh(debrisGeometry, debrisMaterial);
    mesh.position.copy(pos);
    mesh.scale.set((0.6 + Math.random() * 2) * scale, (0.3 + Math.random() * 1.2) * scale, (0.6 + Math.random() * 2.4) * scale);
    gfx.scene.add(mesh);
    debris.push({ mesh, vel: randUnit(new THREE.Vector3()).multiplyScalar(60 + Math.random() * 190), spin: randUnit(new THREE.Vector3()).multiplyScalar(2 + Math.random() * 5), life: 2.5 + Math.random() * 2.5 });
  }
  if (scale >= 0.9) for (let i = 0; i < 2; i++) pops.push({ t: 0.12 + Math.random() * 0.3, pos: pos.clone().add(randUnit(new THREE.Vector3()).multiplyScalar(14 * scale)), scale: scale * 0.4, tint });
  gfx.flashLight.position.copy(pos);
  gfx.flashLight.intensity = Math.min(6, 3 * scale);
  gfx.flashLight.distance = 1800 * scale;
}

/** A puff of rock dust and chips. */
export function shatter(pos, radius, tint = 0x9a8a78) {
  const n = Math.round(Math.min(90, 20 + radius * 0.5));
  for (let i = 0; i < n; i++) {
    randUnit(scratch).multiplyScalar(20 + Math.random() * radius * 1.6);
    emit(pos, scratch, tint, radius * (0.25 + Math.random() * 0.5), 0.9 + Math.random() * 1.4, 1.2, radius * 0.4);
  }
  addFlash(pos, new THREE.Color(0xffd8a0).multiplyScalar(1.4), radius * 4, 0.3);
}

export function sparks(pos, color, count = 10) {
  for (let i = 0; i < count; i++) {
    randUnit(scratch).multiplyScalar(80 + Math.random() * 240);
    emit(pos, scratch, color, 3 + Math.random() * 4, 0.2 + Math.random() * 0.35, 2, 0);
  }
}

/** A small bright flash, for muzzles and impacts. */
export function flashAt(pos, color, size, seconds = 0.12) {
  addFlash(pos, new THREE.Color(color).multiplyScalar(2.2), size, seconds);
}

const BUBBLE_VS = 'varying vec3 vN;varying vec3 vV;varying vec3 vO;void main(){vO=position;vec4 mv=modelViewMatrix*vec4(position,1.0);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}';
const BUBBLE_FS = /* glsl */`
uniform vec3 col;uniform vec3 hit;uniform float fade;uniform float time;varying vec3 vN;varying vec3 vV;varying vec3 vO;
${NOISE}
void main(){float fr=pow(1.0-abs(dot(normalize(vN),normalize(vV))),2.5);
  float near=exp(-pow(distance(normalize(vO),hit)*1.9,2.0));
  float cells=0.6+0.8*vnoise(vO*7.0+time*3.0);
  float ripple=0.5+0.5*sin(distance(normalize(vO),hit)*26.0-time*30.0);
  float a=(fr*0.14+near*(0.5+0.5*ripple))*cells*fade;
  gl_FragColor=vec4(col*a*1.7,1.0);}`;

/** A shield flaring around `target` (an Object3D) where it was hit from `fromPos`. */
export function shieldHit(target, radius, fromPos, color = 0x7fd8ff) {
  if (bubbles.length > 10) return;
  const c = new THREE.Color(color);
  const material = new THREE.ShaderMaterial({
    uniforms: { col: { value: new THREE.Vector3(c.r, c.g, c.b) }, hit: { value: new THREE.Vector3() }, fade: { value: 1 }, time: { value: 0 } },
    vertexShader: BUBBLE_VS, fragmentShader: BUBBLE_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });
  // the hit point in the bubble's own (unrotated) frame
  material.uniforms.hit.value.copy(fromPos).sub(target.position).normalize();
  const mesh = new THREE.Mesh(bubbleGeometry, material);
  mesh.scale.setScalar(radius);
  mesh.position.copy(target.position);
  gfx.scene.add(mesh);
  bubbles.push({ mesh, t: 0, target, radius });
}

export function updateFx(dt) {
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i];
    f.t += dt;
    const k = f.t / f.max;
    const grow = f.ring ? 0.1 + 0.9 * Math.sqrt(k) : 0.3 + k;
    f.sprite.scale.setScalar(f.size * grow);
    f.sprite.material.opacity = Math.max(0, f.ring ? (1 - k) * (1 - k) : 1 - k);
    if (k >= 1) { gfx.scene.remove(f.sprite); f.sprite.material.dispose(); flashes.splice(i, 1); }
  }
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.life -= dt;
    d.mesh.position.addScaledVector(d.vel, dt);
    d.mesh.rotation.x += d.spin.x * dt; d.mesh.rotation.y += d.spin.y * dt;
    if (Math.random() < dt * 9) emit(d.mesh.position, v1.copy(d.vel).multiplyScalar(0.2), 0xff8a30, 5, 0.5, 1, 6);
    if (d.life < 1) d.mesh.scale.multiplyScalar(1 - dt * 1.5);
    if (d.life <= 0) { gfx.scene.remove(d.mesh); debris.splice(i, 1); }
  }
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    b.t += dt;
    b.mesh.position.copy(b.target.position);
    b.mesh.material.uniforms.fade.value = Math.max(0, 1 - b.t / 0.45);
    b.mesh.material.uniforms.time.value = b.t;
    if (b.t >= 0.45) { gfx.scene.remove(b.mesh); b.mesh.material.dispose(); bubbles.splice(i, 1); }
  }
  for (let i = pops.length - 1; i >= 0; i--) {
    pops[i].t -= dt;
    if (pops[i].t <= 0) { const p = pops[i]; pops.splice(i, 1); explode(p.pos, p.scale, p.tint); }
  }
  gfx.flashLight.intensity = Math.max(0, gfx.flashLight.intensity - dt * 14);
}

export function clearFx() {
  for (const f of flashes) { gfx.scene.remove(f.sprite); f.sprite.material.dispose(); }
  for (const d of debris) gfx.scene.remove(d.mesh);
  for (const b of bubbles) { gfx.scene.remove(b.mesh); b.mesh.material.dispose(); }
  flashes.length = 0; debris.length = 0; bubbles.length = 0; pops.length = 0;
}

/* ---------- speed dust: streaks that show motion through empty space ---------- */
const DUST_COUNT = 260;
const DUST_BOX = 800;
const dustPoints = new Float32Array(DUST_COUNT * 3);
const dustLines = new Float32Array(DUST_COUNT * 6);
let dust = null;

export function initDust() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(dustLines, 3));
  const material = new THREE.LineBasicMaterial({ color: 0xa8e8ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
  dust = new THREE.LineSegments(geometry, material);
  dust.frustumCulled = false;
  gfx.scene.add(dust);
  for (let i = 0; i < DUST_COUNT * 3; i++) dustPoints[i] = (Math.random() - 0.5) * DUST_BOX;
}

/** `velocity` is the ship's; `maxStreak` caps the streak length (longer in cruise and hyperspace). */
export function updateDust(velocity, show, maxStreak, bright) {
  dust.visible = show;
  if (!show) return;
  const eye = gfx.camera.position;
  const half = DUST_BOX / 2;
  const length = velocity.length() * 0.03;
  const k = length > maxStreak ? maxStreak / length : 1;
  for (let i = 0; i < DUST_COUNT; i++) {
    const j = i * 3;
    for (let axis = 0; axis < 3; axis++) {
      const rel = dustPoints[j + axis] - eye.getComponent(axis);
      if (rel > half) dustPoints[j + axis] -= DUST_BOX; else if (rel < -half) dustPoints[j + axis] += DUST_BOX;
    }
    const x = dustPoints[j], y = dustPoints[j + 1], z = dustPoints[j + 2];
    const o = i * 6;
    dustLines[o] = x; dustLines[o + 1] = y; dustLines[o + 2] = z;
    dustLines[o + 3] = x - velocity.x * 0.03 * k; dustLines[o + 4] = y - velocity.y * 0.03 * k; dustLines[o + 5] = z - velocity.z * 0.03 * k;
  }
  dust.material.opacity = Math.min(bright ? 0.7 : 0.45, 0.12 + velocity.length() / 1500);
  dust.geometry.attributes.position.needsUpdate = true;
}

/* ---------- the hyperspace tunnel ---------- */
// A long tube fixed to the camera. Its walls are opaque, so nothing of the system left behind shows through:
// drifting plasma, three layers of light streaks rushing at the viewer, shock rings, and a hot core at the far end.
const TUNNEL_RADIUS = 70, TUNNEL_LENGTH = 5000, TUNNEL_BEHIND = 200;
let tunnel = null, tunnelCore = null;
export function initTunnel() {
  const uniforms = { t: { value: 0 }, fade: { value: 0 }, warm: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: /* glsl */`uniform float t;uniform float fade;uniform float warm;varying vec2 vUv;${NOISE}
float h1(float n){return fract(sin(n*127.1+3.7)*43758.5453);}
// one layer of streaks: lanes around the tube, each with a dash of light running towards the viewer
vec3 streaks(float turn,float d,float lanes,float len,float speed,float seed,vec3 cool,vec3 hot){
  float x=turn*lanes;float id=floor(x);float fx=fract(x)-0.5;
  float r=h1(id+seed),r2=h1(id*1.7+seed+3.1),r3=h1(id*2.3+seed+7.7);
  float line=smoothstep(mix(0.12,0.38,r2),0.0,abs(fx));
  float seg=fract(d/(len*mix(0.6,1.7,r3))+t*speed*mix(0.7,1.6,r)+r2*17.0);
  float dash=pow(1.0-seg,2.5)*smoothstep(0.0,0.03,seg);
  vec3 tint=mix(mix(cool,hot,r3),vec3(1.0),pow(1.0-seg,10.0)*0.8);
  return tint*line*dash*step(0.42,r);
}
void main(){
  float turn=vUv.x;float a=turn*6.2831853;
  float d=(1.0-vUv.y)*${TUNNEL_LENGTH.toFixed(1)}-${TUNNEL_BEHIND.toFixed(1)};          // metres ahead of the eye
  vec3 cool=mix(vec3(0.18,0.42,1.0),vec3(1.0,0.62,0.22),warm);
  vec3 hot=mix(vec3(0.78,0.36,1.0),vec3(1.0,0.9,0.55),warm);
  vec3 deep=mix(vec3(0.012,0.02,0.07),vec3(0.07,0.03,0.012),warm);
  // plasma on the walls, stretched along the tube and sliding past
  float l=log(max(d,1.0));
  vec3 q=vec3(cos(a)*2.2,sin(a)*2.2,l*3.2+t*2.6);
  float clouds=fbm3(q)*0.65+fbm3(q*2.7+vec3(4.0,1.0,t*1.5))*0.35;
  float veins=pow(1.0-abs(fbm3(q*1.6+vec3(9.0,2.0,t*0.8))*2.0-1.0),6.0);
  vec3 col=deep+mix(cool,hot,smoothstep(0.35,0.75,clouds))*(pow(clouds,3.0)*0.55+veins*0.22);
  col+=streaks(turn,d,120.0,420.0,2.6,0.0,cool,hot)*2.4;
  col+=streaks(turn+0.003,d,70.0,900.0,1.7,31.0,cool,hot)*1.6;
  col+=streaks(turn+0.007,d,210.0,260.0,3.4,77.0,vec3(0.8,0.9,1.0),vec3(1.0))*1.2*smoothstep(900.0,60.0,d);
  // shock rings running up the tube
  float ring=pow(0.5+0.5*sin(d*0.011+t*9.0),40.0);
  col+=mix(cool,vec3(1.0),0.5)*ring*0.35*smoothstep(1800.0,150.0,d);
  // the far end glows: everything melts into the core's light
  float haze=1.0-exp(-d/1500.0);
  col=mix(col,mix(cool,vec3(1.0),0.55)*1.6,haze*haze);
  col*=smoothstep(8.0,70.0,d);                                // the wall right beside the eye stays dark
  gl_FragColor=vec4(col*fade,1.0);}`,
    side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false,   // 'transparent' only so it draws after everything else
  });
  const geometry = new THREE.CylinderGeometry(TUNNEL_RADIUS, TUNNEL_RADIUS, TUNNEL_LENGTH, 64, 1, true);
  geometry.rotateX(Math.PI / 2);
  tunnel = new THREE.Mesh(geometry, material);
  tunnel.position.z = TUNNEL_BEHIND - TUNNEL_LENGTH / 2;
  tunnel.visible = false;
  tunnel.renderOrder = 50;
  tunnel.frustumCulled = false;
  gfx.camera.add(tunnel);

  // the light at the end, a disc closing the tube with a flare that spills over its rim
  const coreMaterial = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv*2.0-1.0;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: /* glsl */`uniform float t;uniform float fade;uniform float warm;varying vec2 vUv;
void main(){float r=length(vUv);float a=atan(vUv.y,vUv.x);
  vec3 tint=mix(vec3(0.45,0.7,1.0),vec3(1.0,0.78,0.4),warm);
  float rays=0.75+0.25*sin(a*9.0+t*3.0)*sin(a*5.0-t*2.2);
  float glow=exp(-r*r*90.0)*5.0+exp(-r*14.0)*1.3*rays+exp(-r*4.5)*0.28;
  gl_FragColor=vec4(mix(tint,vec3(1.0),exp(-r*30.0))*glow*fade*smoothstep(1.0,0.6,r),1.0);}`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
  });
  tunnelCore = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600), coreMaterial);
  tunnelCore.position.z = TUNNEL_BEHIND - TUNNEL_LENGTH + 40;
  tunnelCore.visible = false;
  tunnelCore.renderOrder = 51;
  tunnelCore.frustumCulled = false;
  gfx.camera.add(tunnelCore);
}
/** `warm` is the gold tunnel of a jump between galaxies. */
export function showTunnel(on, warm = false) {
  tunnel.visible = tunnelCore.visible = on;
  tunnel.material.uniforms.warm.value = warm ? 1 : 0;
  if (!on) tunnel.material.uniforms.fade.value = 0;
}
export function updateTunnel(dt) {
  const u = tunnel.material.uniforms;
  u.t.value += dt;
  u.fade.value = Math.min(1, u.fade.value + dt * 1.5);
}
void TAU; void v2;
