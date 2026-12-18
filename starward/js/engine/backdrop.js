// The sky: a nebula painted once per system into a cube map (which also lights the ships' metal),
// and a few thousand bright stars drawn as points in front of it.
import { THREE, TAU, randUnit } from './three.js';
import { gfx } from './gfx.js';
import { NOISE } from './glsl.js';
import { mulberry32, hash2 } from '../model/rng.js';

const NEBULA_VS = 'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}';
const NEBULA_FS = /* glsl */`
uniform vec3 c1;uniform vec3 c2;uniform vec3 c3;uniform vec3 bandN;uniform float seed;uniform float inten;varying vec3 vDir;
${NOISE}
// faint background stars: one per cell of a fine grid, most cells empty
float starDust(vec3 d,float scale,float density){vec3 g=d*scale;vec3 i=floor(g);vec3 f=fract(g)-0.5;float h=hash3(i+seed);
  float on=step(1.0-density,h);vec3 o=vec3(hash3(i+1.7),hash3(i+5.3),hash3(i+9.1))-0.5;float r=length(f-o*0.6);
  return on*smoothstep(0.09,0.0,r)*(0.4+0.6*hash3(i+3.3));}
void main(){
  vec3 d=normalize(vDir);
  float bd=dot(d,bandN);float band=exp(-bd*bd*9.0);
  vec3 w=d+0.35*vec3(fbm3(d*2.0+seed),fbm3(d*2.0+seed+17.0),fbm3(d*2.0+seed+31.0));
  float n=fbm(w*1.8+seed);float n2=fbm(w*4.2+seed*1.31+vec3(n*1.5));
  float cloud=smoothstep(0.38,0.78,n*0.55+n2*0.6);
  float dens=cloud*cloud*(0.25+band*1.1);
  vec3 col=mix(c1,c2,smoothstep(0.35,0.7,n2));col=mix(col,c3,smoothstep(0.62,0.8,n));
  vec3 o=col*dens*inten;
  // bright filaments where two noise fields cross
  float fil=1.0-abs(2.0*fbm(w*3.1+seed*0.7)-1.0);o+=c3*pow(fil,9.0)*dens*inten*1.4;
  // dark dust lanes along the galactic band
  float dust=smoothstep(0.5,0.72,fbm(d*9.0+seed*2.7));o*=1.0-dust*0.7*band;
  // the band itself: unresolved starlight
  o+=vec3(0.55,0.62,0.85)*band*0.04*(0.6+0.8*fbm(d*30.0+seed));
  float dustStars=starDust(d,220.0,0.035+band*0.09)+starDust(d,420.0,0.02+band*0.12)*0.6;
  o+=vec3(0.9,0.93,1.0)*dustStars*(0.35+band*0.5)*(1.0-dust*0.6*band);
  gl_FragColor=vec4(o,1.0);
}`;

let backgroundTarget = null;
let environmentTarget = null;

/** Paints the sky of a system (or of deep space) and sets it as the scene's background and reflections. */
export function bakeBackdrop(galaxy, system, sunDir, starColor, deep) {
  const { renderer, scene } = gfx;
  const rand = mulberry32(hash2(galaxy.index * 17 + 5, (system ? system.i : 999) * 13 + 1));
  const hue = galaxy.hue + (rand() - 0.5) * 0.14;
  const wrap = h => ((h % 1) + 1) % 1;
  const c1 = new THREE.Color().setHSL(wrap(hue), 0.65, 0.42);
  const c2 = new THREE.Color().setHSL(wrap(hue + 0.12 + rand() * 0.22), 0.7, 0.48);
  const c3 = new THREE.Color().setHSL(wrap(hue - 0.1), 0.5, 0.72);
  const bandNormal = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
  const intensity = deep ? 0.9 : (rand() < 0.25 ? 0.1 : 0.2 + rand() * 0.3);
  const material = new THREE.ShaderMaterial({
    uniforms: { c1: { value: c1 }, c2: { value: c2 }, c3: { value: c3 }, bandN: { value: bandNormal }, seed: { value: rand() * 50 }, inten: { value: intensity } },
    vertexShader: NEBULA_VS, fragmentShader: NEBULA_FS, side: THREE.BackSide, depthWrite: false, depthTest: false,
  });
  const bakeScene = new THREE.Scene();
  bakeScene.add(new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), material));

  if (backgroundTarget) backgroundTarget.dispose();
  if (environmentTarget) environmentTarget.dispose();
  const size = gfx.quality === 'high' ? 1024 : 512;
  backgroundTarget = new THREE.WebGLCubeRenderTarget(size, { generateMipmaps: false });
  const cubeCamera = new THREE.CubeCamera(1, 20000, backgroundTarget);
  bakeScene.add(cubeCamera);
  cubeCamera.update(renderer, bakeScene);

  // reflections see the nebula plus a bright sun
  if (sunDir) {
    const sun = new THREE.Mesh(new THREE.SphereGeometry(500, 16, 8), new THREE.MeshBasicMaterial({ color: starColor.clone().multiplyScalar(6) }));
    sun.position.copy(sunDir).multiplyScalar(4000);
    bakeScene.add(sun);
  }
  const smallTarget = new THREE.WebGLCubeRenderTarget(128, { generateMipmaps: false });
  const smallCamera = new THREE.CubeCamera(1, 20000, smallTarget);
  bakeScene.add(smallCamera);
  smallCamera.update(renderer, bakeScene);
  const pmrem = new THREE.PMREMGenerator(renderer);
  environmentTarget = pmrem.fromCubemap(smallTarget.texture);
  pmrem.dispose();
  smallTarget.dispose();
  bakeScene.traverse(node => { if (node.geometry) node.geometry.dispose(); if (node.material) node.material.dispose(); });

  scene.background = backgroundTarget.texture;
  scene.environment = environmentTarget.texture;
}

/** The background texture, so the hyperspace tunnel can take it away and put it back. */
export const backgroundTexture = () => (backgroundTarget ? backgroundTarget.texture : null);

/* ---------- bright stars ---------- */
const STAR_COUNT = 5200;
const STAR_DISTANCE = 450000;
const STAR_VS = 'attribute float size;attribute vec3 scol;varying vec3 vC;uniform float uPix;void main(){vC=scol;vec4 mv=modelViewMatrix*vec4(position,1.0);gl_PointSize=size*uPix;gl_Position=projectionMatrix*mv;}';
const STAR_FS = 'varying vec3 vC;void main(){float d=length(gl_PointCoord-0.5);float a=smoothstep(0.5,0.0,d);gl_FragColor=vec4(vC*a*a,1.0);}';
const STAR_TEMPERATURES = ['#ffb38a', '#ffd9a8', '#fff4e0', '#ffffff', '#dfe8ff', '#a9c4ff'];

let stars = null;
let starsGalaxy = -1;
/** The stars of a galaxy (the same from every system in it). */
export function ensureStars(galaxyIndex) {
  if (stars && starsGalaxy === galaxyIndex) return stars;
  if (stars) { gfx.scene.remove(stars); stars.geometry.dispose(); stars.material.dispose(); }
  const rand = mulberry32(hash2(galaxyIndex, 555));
  const positions = new Float32Array(STAR_COUNT * 3), colors = new Float32Array(STAR_COUNT * 3), sizes = new Float32Array(STAR_COUNT);
  const bandNormal = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
  const v = new THREE.Vector3(), tint = new THREE.Color();
  for (let i = 0; i < STAR_COUNT; i++) {
    randUnit(v);
    if (rand() < 0.55) v.addScaledVector(bandNormal, -v.dot(bandNormal) * 0.85).normalize(); // crowd toward the band
    v.multiplyScalar(STAR_DISTANCE);
    positions.set([v.x, v.y, v.z], i * 3);
    tint.set(STAR_TEMPERATURES[Math.floor(rand() * STAR_TEMPERATURES.length)]);
    const giant = Math.pow(rand(), 14);         // a handful are bright enough to bloom
    const brightness = 0.35 + Math.pow(rand(), 3) * 0.9 + giant * 3.5;
    colors.set([tint.r * brightness, tint.g * brightness, tint.b * brightness], i * 3);
    sizes[i] = 1.2 + Math.pow(rand(), 6) * 3.4 + giant * 2.5;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('scol', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  const material = new THREE.ShaderMaterial({ uniforms: { uPix: { value: gfx.dpr } }, vertexShader: STAR_VS, fragmentShader: STAR_FS, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  stars = new THREE.Points(geometry, material);
  stars.frustumCulled = false;
  stars.renderOrder = -5;
  gfx.scene.add(stars);
  starsGalaxy = galaxyIndex;
  return stars;
}
export function updateStars() {
  if (!stars) return;
  stars.position.copy(gfx.camera.position);
  stars.material.uniforms.uPix.value = gfx.dpr;
}
export const starsObject = () => stars;
void TAU;
