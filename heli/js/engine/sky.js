// The sky dome: the gradient, the sun with its glare, the moon, the stars, the towns' glow on the night horizon, and
// the cloud that is far above anything that flies here (thin high streaks, a closed grey deck), all sinking into the
// haze toward the horizon. The heaped clouds one can fly among are engine/clouds.js; this file starts and moves both.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { env, ENV_GLSL, envUniform } from './env.js';
import { textures } from './textures.js';
import { initClouds, updateClouds } from './clouds.js';
import { TOWNS } from '../model/places.js';
import { clamp, lerp, smoothstep } from '../model/rng.js';

const DOME_RADIUS_M = 200000;
const HIGH_CLOUD_M = 9000;            // the streaks' height over the sea
const DECK_OVER_BASE_M = 900;         // the closed deck lies this far over the heaped clouds' bases
const DECK_NEVER_NEARER_M = 600;      // and stays this far overhead however high the helicopter climbs
const MOON_RADIUS = 0.016;            // radians: three times the real one, as the eye remembers it
const MOON_LIGHT = [0.15, 0.165, 0.19];   // under the night's wide-open eye this is nearly white, and its seas still show
const GLOWS = 4;                      // the towns whose glow shows at once
const GLOW_REACH_M = 110000;          // a city's glow is gone at this distance; a town's sooner
const GLOW_BY_SIZE = [0, 0, 0.4, 1];  // by a town's size on the map: villages are dark
const DOME_ORDER = 100;               // among the solid things, which three.js draws in this order: last
let dome = null;
const glows = [];

const DOME_FRAGMENT = /* glsl */`
uniform sampler2D tNoise,tHash;
uniform vec4 uSky;          // high cloud, closed deck, starlight (all 0..1), the closed deck's height over the eye
uniform vec4 uMoon;         // toward the moon, and how much of it shows
uniform vec3 uSunDisc;      // the sun's disc, as bright as it is seen
uniform vec3 uHighLight;    // the sun's light on the high cloud
uniform vec3 uDeckLight;    // and what of it comes through a closed deck
uniform vec4 uGlow[${GLOWS}];   // toward a town (x, z), how strong its glow is, how narrow
${ENV_GLSL}
varying vec3 vDir;

// one star at most in each cell of a grid on the sky, at a place and a brightness of its own. A star is drawn round
// and a pixel and a half wide on the screen, whatever the grid does there: a star smaller than a pixel flickers on
// and off as the view turns, and one that is measured on the grid is squashed toward the horizon.
vec3 stars(vec3 d){
  vec2 sp=d.xz/(abs(d.y)+0.35);
  vec2 g=sp*62.0;
  vec4 h=texture2D(tHash,(floor(g)+0.5)/256.0);
  vec2 from=fract(g)-0.2-0.6*h.xy;
  vec2 gx=dFdx(g);
  vec2 gy=dFdy(g);
  float det=gx.x*gy.y-gy.x*gx.y;
  vec2 px=vec2(gy.y*from.x-gy.x*from.y,gx.x*from.y-gx.y*from.x)/(abs(det)<1e-9?1e-9:det);
  // most cells are empty: a few bright stars, a scatter of middling ones, faint dust between
  // (none so bright that it would shine through the thin edge of a cloud drawn over it)
  float bright=pow(h.z,60.0)*0.9+pow(h.z,14.0)*0.07+step(0.85,h.w)*0.006;
  float star=exp(-dot(px,px)*(2.2-1.0*min(bright,1.0)));
  vec3 col=mix(vec3(0.75,0.85,1.0),vec3(1.0,0.86,0.70),h.x)*star*bright*0.60;
  // the Milky Way: a pale band of noise across the south (squared by hand: pow() of a negative number is anything)
  float off=dot(d,normalize(vec3(0.62,0.28,-0.73)))*4.2;
  float band=exp(-off*off);
  col+=vec3(0.55,0.62,0.85)*band*texture2D(tNoise,sp*0.9).r*0.014;
  return col*smoothstep(0.02,0.30,d.y);
}

// the moon: a lit ball with its seas, a little short of full, in a soft halo
vec3 moon(vec3 d,vec3 behind){
  float mm=dot(d,uMoon.xyz);
  vec3 col=behind+vec3(0.62,0.72,1.0)*(pow(max(mm,0.0),1800.0)*0.045+pow(max(mm,0.0),90.0)*0.006)*uMoon.w;
  if(mm<0.9995)return col;
  vec3 mx=normalize(cross(uMoon.xyz,vec3(0.0,1.0,0.0)));
  vec3 my=cross(mx,uMoon.xyz);
  vec2 q=vec2(dot(d,mx),dot(d,my))/${MOON_RADIUS.toFixed(4)};
  float r2=dot(q,q);
  float edge=fwidth(r2)+0.02;
  float disc=1.0-smoothstep(1.0-edge,1.0,r2);
  vec3 n=vec3(q,sqrt(max(1.0-r2,0.0)));
  float seas=smoothstep(0.40,0.62,texture2D(tNoise,q*0.085+vec2(0.31,0.62)).r);
  float lit=smoothstep(-0.30,0.25,dot(n,normalize(vec3(0.62,0.30,0.72))));
  vec3 face=vec3(${MOON_LIGHT.join(',')})*(0.62+0.38*n.z)*(1.0-0.42*seas)*lit;
  // its dark part is no darker than the sky in front of it
  return mix(col,behind+face*uMoon.w,disc);
}

void main(){
  vec3 d=normalize(vDir);
  float up=max(d.y,0.0);
  vec3 col=skyBase(d);
  if(NIGHT*uSky.z>0.003)col+=stars(d)*NIGHT*uSky.z;
  if(uMoon.w>0.003)col=moon(d,col);

  // the glare round the sun that a lens or an eye makes of it (the disc itself comes last, through the haze)
  float mu=max(dot(d,REAL_SUN),0.0);
  float mu8=pow(mu,8.0);
  float mu64=mu8*mu8*mu8*mu8*mu8*mu8*mu8*mu8;
  float sunUp=smoothstep(-0.012,0.004,d.y);
  col+=uSunDisc*(pow(mu64,24.0)*0.075+pow(mu64,3.0)*0.028+mu8*mu8*mu8*0.007)*sunUp;

  // thin high cloud: streaks drawn out along the wind up there, lit long after the ground has lost the sun
  if(uSky.x>0.003){
    vec2 hp=EYE.xz+d.xz*((${HIGH_CLOUD_M.toFixed(1)}-EYE.y)/(up+0.05))+TIME*vec2(16.0,-7.0);
    hp=vec2(hp.x*0.83+hp.y*0.56,hp.y*0.83-hp.x*0.56);
    float broad=texture2D(tNoise,hp*vec2(1.0/67000.0,1.0/31000.0)).r;
    float fibre=texture2D(tNoise,hp*vec2(1.0/52000.0,1.0/21000.0)+broad*0.18).a;
    // soft patches of it, combed into fibres inside them
    float lo=0.86-uSky.x*0.62;
    float dens=smoothstep(lo,lo+0.50,broad)*(0.22+0.78*smoothstep(0.12,0.88,fibre));
    vec3 streak=uHighLight*(0.34+0.30*fibre+0.9*mu8)+AMB_SKY*0.9;
    col=mix(col,streak,dens*0.62*smoothstep(0.0,0.10,d.y));
  }

  // a closed deck: its underside, lighter where it is thin and darker where it is heavy, a pale patch for the sun
  if(uSky.y>0.003){
    vec2 op=EYE.xz+CLOUD_SHIFT*1.6+d.xz*(uSky.w/(up+0.07));
    float body=texture2D(tNoise,op/26000.0).r*0.60+texture2D(tNoise,op/6100.0+0.21).g*0.40;
    vec3 deck=skyBase(d)*(0.52+1.02*smoothstep(0.24,0.80,body))+uDeckLight*(mu8*0.5+pow(mu64,2.0)*1.4);
    col=mix(col,deck,uSky.y*smoothstep(-0.01,0.03,d.y));
  }

  // toward the horizon the eye looks through more and more of the haze and of any mist it stands in (and through
  // the cloud it is in, if it is in one), and under the horizon there is nothing else: the same haze the ground fades into, so the two meet without a seam
  float eyeY=max(EYE.y,0.0);
  float thick=FOG_DENSITY*exp(-FOG_FALLOFF*eyeY)/FOG_FALLOFF+MIST_DENSITY*exp(-MIST_FALLOFF*eyeY)/MIST_FALLOFF;
  float depth=thick/max(d.y,0.004)+CLOUD_FOG*CLOUD_FOG_REACH;
  col=mix(col,hazeColor(d),max(1.0-exp(-depth),1.0-smoothstep(-0.06,0.0,d.y)));
  // the sun's disc: too bright to hold when it is high; low, the haze takes its blue first and its green next,
  // and leaves a red ball one can look at. A closed deck hides it (uSunDisc is black then).
  col+=uSunDisc*smoothstep(0.99986,0.99996,mu)*sunUp*exp(-min(depth,8.0)*vec3(0.22,0.50,1.0))*(1.0-uSky.y);

  // the towns: their lights on the haze, low over the horizon
  if(NIGHT>0.003){
    vec2 az=normalize(d.xz+vec2(1e-5,0.0));
    float towns=0.0;
    for(int i=0;i<${GLOWS};i++)towns+=uGlow[i].z*pow(max(dot(az,uGlow[i].xy),0.0),uGlow[i].w);
    col+=vec3(1.0,0.60,0.20)*towns*exp(-up*9.0-CLOUD_FOG*CLOUD_FOG_REACH)*0.040*NIGHT;
  }
  gl_FragColor=vec4(col,1.0);
}`;

export function initSky() {
  for (let i = 0; i < GLOWS; i++) glows.push(new THREE.Vector4(1, 0, 0, 1));
  const uniforms = {
    uEnv: envUniform(), tNoise: { value: textures.noise }, tHash: { value: textures.hash },
    uSky: { value: new THREE.Vector4() }, uMoon: { value: new THREE.Vector4(0, 1, 0, 0) },
    uSunDisc: { value: env.sunDisc }, uHighLight: { value: env.highLight }, uDeckLight: { value: new THREE.Color() },
    uGlow: { value: glows },
  };
  dome = new THREE.Mesh(
    new THREE.SphereGeometry(DOME_RADIUS_M, 32, 20),
    new THREE.ShaderMaterial({
      uniforms,
      // at the very back of the view, whatever the dome's own size
      vertexShader: 'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);gl_Position.z=gl_Position.w;}',
      fragmentShader: DOME_FRAGMENT, side: THREE.BackSide, depthWrite: false, depthTest: true,
    }));
  dome.frustumCulled = false;
  // after everything solid (the ground's rings are 0 and up, the lamps 5) and before the clouds and whatever else
  // is seen through: the sky is worked out only where it shows, which on a phone held upright is half the picture
  dome.renderOrder = DOME_ORDER;
  gfx.scene.add(dome);
  initClouds();
}

/** The strongest glows from where the eye is: a city far off is a narrow dome on the horizon, one below is all round. */
function townGlows(eye) {
  const found = [];
  for (const town of TOWNS) {
    const size = GLOW_BY_SIZE[town.size] || 0;
    if (size <= 0) continue;
    const dx = town.x - eye.x, dz = town.z - eye.z;
    const distance = Math.hypot(dx, dz);
    const fade = clamp(1 - distance / (GLOW_REACH_M * (0.4 + 0.6 * size)), 0, 1);
    if (fade <= 0) continue;
    found.push({ x: dx / (distance + 1), z: dz / (distance + 1), strength: size * fade * fade, narrow: lerp(1.2, 30, smoothstep(3000, 60000, distance)) });
  }
  found.sort((a, b) => b.strength - a.strength);
  for (let i = 0; i < GLOWS; i++) {
    const glow = found[i];
    if (glow) glows[i].set(glow.x, glow.z, glow.strength, glow.narrow);
    else glows[i].set(1, 0, 0, 1);
  }
}

/** The dome travels with the camera; the cloud patterns stay put in the world. Call once a frame, after the camera has moved. */
export function updateSky() {
  const eye = gfx.camera.position;
  const uniforms = dome.material.uniforms;
  dome.position.copy(eye);
  const deckOverEye = Math.max(env.cloudBaseM + DECK_OVER_BASE_M - eye.y, DECK_NEVER_NEARER_M);
  uniforms.uSky.value.set(env.highCloud, env.overcast, env.starlight, deckOverEye);
  uniforms.uMoon.value.set(env.moonDir.x, env.moonDir.y, env.moonDir.z, env.moonShow);
  uniforms.uDeckLight.value.copy(env.highLight).multiplyScalar(0.07 * env.overcast);
  if (env.night > 0) townGlows(eye);
  updateClouds(eye);
}
