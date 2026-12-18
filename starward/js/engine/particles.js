// One pool of additive point particles for fire, sparks, exhaust and dust.
import { THREE } from './three.js';
import { gfx, pixelScale } from './gfx.js';

const COUNT = 5000;
const positions = new Float32Array(COUNT * 3), colors = new Float32Array(COUNT * 3), velocities = new Float32Array(COUNT * 3);
const sizes = new Float32Array(COUNT), alphas = new Float32Array(COUNT), lives = new Float32Array(COUNT), spans = new Float32Array(COUNT), drags = new Float32Array(COUNT), grows = new Float32Array(COUNT);
let head = 0;
let points = null;
let material = null;
let geometry = null;
const scratchColor = new THREE.Color();

export function initParticles() {
  geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('pcolor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('alpha', new THREE.BufferAttribute(alphas, 1));
  material = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 500 } },
    vertexShader: 'attribute float size;attribute float alpha;attribute vec3 pcolor;varying vec3 vC;varying float vA;uniform float uScale;void main(){vC=pcolor;vA=alpha;vec4 mv=modelViewMatrix*vec4(position,1.0);gl_PointSize=min(size*uScale/max(1.0,-mv.z),220.0);gl_Position=projectionMatrix*mv;}',
    // a particle cools as it fades: white-hot, then its own colour, then a dull ember
    fragmentShader: 'varying vec3 vC;varying float vA;void main(){vec2 c=gl_PointCoord-0.5;float d=dot(c,c)*4.0;float a=exp(-d*3.2)*vA;if(a<0.01)discard;vec3 col=mix(vC*vec3(1.0,0.45,0.25),mix(vC,vec3(1.0),smoothstep(0.7,1.0,vA)*0.6),smoothstep(0.0,0.5,vA));gl_FragColor=vec4(col*a*1.5,1.0);}',
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 10;
  gfx.scene.add(points);
}

/** Adds a particle. `drag` slows it (per second), `grow` swells it (units per second). */
export function emit(pos, vel, color, size, life, drag = 0, grow = 0) {
  const i = head;
  head = (head + 1) % COUNT;
  positions[i * 3] = pos.x; positions[i * 3 + 1] = pos.y; positions[i * 3 + 2] = pos.z;
  velocities[i * 3] = vel.x; velocities[i * 3 + 1] = vel.y; velocities[i * 3 + 2] = vel.z;
  scratchColor.set(color);
  colors[i * 3] = scratchColor.r; colors[i * 3 + 1] = scratchColor.g; colors[i * 3 + 2] = scratchColor.b;
  sizes[i] = size; alphas[i] = 1; lives[i] = life; spans[i] = life; drags[i] = drag; grows[i] = grow;
}

export function updateParticles(dt) {
  for (let i = 0; i < COUNT; i++) {
    if (lives[i] <= 0) { alphas[i] = 0; continue; }
    lives[i] -= dt;
    const keep = Math.max(0, 1 - drags[i] * dt);
    const j = i * 3;
    velocities[j] *= keep; velocities[j + 1] *= keep; velocities[j + 2] *= keep;
    positions[j] += velocities[j] * dt; positions[j + 1] += velocities[j + 1] * dt; positions[j + 2] += velocities[j + 2] * dt;
    sizes[i] += grows[i] * dt;
    const t = lives[i] / spans[i];
    alphas[i] = t > 0 ? t * t : 0;
  }
  geometry.attributes.position.needsUpdate = true;
  geometry.attributes.alpha.needsUpdate = true;
  geometry.attributes.size.needsUpdate = true;
  geometry.attributes.pcolor.needsUpdate = true;
  material.uniforms.uScale.value = pixelScale();
}

export function clearParticles() {
  lives.fill(0);
  alphas.fill(0);
}
