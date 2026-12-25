// The sky dome (gradient, sun or moon, stars) and the cloud deck: one flat layer you can fly under and over.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { ENV_GLSL, CLOUD_GLSL, envUniform, CLOUD_ALT_M } from './env.js';
import { textures } from './textures.js';

const DOME_RADIUS_M = 200000;
const DECK_RADIUS_M = 90000;
let dome = null, deck = null;

const DOME_FRAGMENT = /* glsl */`
uniform sampler2D tNoise,tHash;
${ENV_GLSL}
varying vec3 vDir;
void main(){
  vec3 d=normalize(vDir);
  vec3 col=skyBase(d);
  // under the horizon: the haze the ground fades into
  col=mix(col,hazeColor(d),1.0-smoothstep(-0.06,0.0,d.y));
  float mu=dot(d,REAL_SUN);
  col+=vec3(1.0,0.86,0.66)*42.0*smoothstep(0.99985,0.99996,mu)*(1.0-NIGHT);
  // the moon stands where the night's key light comes from
  float mm=dot(d,SUN_DIR);
  col+=vec3(0.80,0.86,1.0)*2.2*smoothstep(0.99990,0.99996,mm)*NIGHT;
  col+=vec3(0.25,0.32,0.50)*0.02*pow(max(mm,0.0),300.0)*NIGHT;
  vec2 sp=d.xz/(abs(d.y)+0.35);
  // one star at most in each cell of a grid on the sky, at a place and a brightness of its own
  vec2 cell=floor(sp*95.0);
  vec4 h=texture2D(tHash,(cell+0.5)/256.0);
  vec2 off=fract(sp*95.0)-0.2-0.6*h.xy;
  float bright=pow(h.z,14.0)*2.2+step(0.55,h.w)*0.10;
  float star=exp(-dot(off,off)*170.0);
  col+=mix(vec3(0.75,0.85,1.0),vec3(1.0,0.86,0.70),h.x)*star*bright*0.55*NIGHT*smoothstep(0.02,0.30,d.y);
  // the Milky Way: a pale band of noise across the south
  float band=exp(-pow(dot(d,normalize(vec3(0.62,0.28,-0.73)))*4.2,2.0));
  col+=vec3(0.55,0.62,0.85)*band*texture2D(tNoise,sp*0.9).r*0.012*NIGHT*smoothstep(0.05,0.4,d.y);
  gl_FragColor=vec4(col,1.0);
}`;

const DECK_FRAGMENT = /* glsl */`
uniform sampler2D tNoise;
${ENV_GLSL}
${CLOUD_GLSL}
varying vec3 vWorld;
void main(){
  float dens=cloudField(vWorld.xz);
  if(dens<0.01)discard;
  // lit side: less cloud toward the sun means more light reaches this bit
  float toward=cloudField(vWorld.xz+SUN_DIR.xz*700.0);
  float lit=clamp(1.0-toward*0.85,0.0,1.0);
  vec3 base=AMB_SKY*1.5+SKY_HORIZON*0.35;
  vec3 col=base*(0.55+0.45*dens)+SUN_COL*(0.18+0.55*lit)*(1.0-0.45*dens);
  // seen from underneath the thick middles are grey
  float below=step(EYE.y,CLOUD_ALT);
  col*=mix(1.0,0.62+0.38*(1.0-dens),below);
  float dist=length(vWorld.xz-EYE.xz);
  float alpha=dens*0.94*(1.0-smoothstep(${(DECK_RADIUS_M * 0.72).toFixed(1)},${(DECK_RADIUS_M * 0.98).toFixed(1)},dist));
  // the deck is a sheet: seen edge-on from its own height it thins away
  alpha*=smoothstep(0.0,120.0,abs(EYE.y-CLOUD_ALT));
  col=applyHaze(col,vWorld);
  gl_FragColor=vec4(col,alpha);
}`;

export function initSky() {
  const uniforms = { uEnv: envUniform(), tNoise: { value: textures.noise }, tHash: { value: textures.hash } };
  dome = new THREE.Mesh(
    new THREE.SphereGeometry(DOME_RADIUS_M, 32, 20),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: 'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);gl_Position.z=gl_Position.w*0.99999;}',
      fragmentShader: DOME_FRAGMENT, side: THREE.BackSide, depthWrite: false, depthTest: true,
    }));
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  gfx.scene.add(dome);

  const disc = new THREE.CircleGeometry(DECK_RADIUS_M, 48);
  disc.rotateX(-Math.PI / 2);
  deck = new THREE.Mesh(disc, new THREE.ShaderMaterial({
    uniforms: { uEnv: envUniform(), tNoise: { value: textures.noise } },
    vertexShader: 'varying vec3 vWorld;void main(){vec4 w=modelMatrix*vec4(position,1.0);vWorld=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: DECK_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  deck.frustumCulled = false;
  deck.renderOrder = 5;
  gfx.scene.add(deck);
}

/** The dome and the deck travel with the camera; the cloud pattern stays put in the world. */
export function updateSky() {
  const eye = gfx.camera.position;
  dome.position.copy(eye);
  deck.position.set(eye.x, CLOUD_ALT_M, eye.z);
}
