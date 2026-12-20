'use strict';
/* js/core/sky.js: Haze, cloud and sky GLSL shared by all materials, and the sky dome.
   Every colour and direction comes from the environment block (js/core/env-uniforms.js), i.e. from sim.env. */
SIM.env.fog.density=HQ?0.00017:0.00022; // the documented default follows the graphics quality
applyEnvUniforms(SIM.env);

/* ---- haze: height fog with sun in-scatter (aerial perspective) ---- */
const FOG_GLSL=`
#ifndef HAZE_DEFINED
#define HAZE_DEFINED
${ENV_GLSL}
// 0..1, a wide lobe around the sun: 1 looking at it, 0 looking away
float wideSunward(vec3 rd){
  float toSun=0.5+0.5*dot(rd,ENV_SUN_DIR);
  return toSun*toSun*toSun;
}
// colour the haze scatters toward the eye along a view direction
vec3 hazeColor(vec3 rd){
  float sunward=max(dot(rd,ENV_SUN_DIR),0.0);
  float glow=pow(sunward,6.0)*0.5;
  if(ENV_HORIZON_GLOW>0.0)glow=min(glow+ENV_HORIZON_GLOW*wideSunward(rd),1.0);
  return mix(ENV_FOG_COLOR,ENV_SUN_HAZE,glow);
}
// optical depth of fog of the given sea-level density between the eye and a point;
// the fog thins with height as exp(-y*ENV_FOG_FALLOFF)
float hazeOpticalDepth(vec3 ro,vec3 wp,float density){
  vec3 rd=wp-ro;
  float eyeHeight=max(ro.y,0.0);
  float rise=rd.y*ENV_FOG_FALLOFF; // height gained along the ray, in falloff lengths
  float atEye=exp(-eyeHeight*ENV_FOG_FALLOFF);
  float atPoint=exp(min(-eyeHeight*ENV_FOG_FALLOFF-rise,40.0));
  // mean of exp(-y*falloff) along the ray; the series covers level rays, where the quotient is 0/0
  float mean=abs(rise)<0.02?atEye*(1.0-0.5*rise+rise*rise/6.0):(atEye-atPoint)/rise;
  return max(density*length(rd)*mean,0.0);
}
float hazeAmount(vec3 ro,vec3 wp){
  return 1.0-exp(-hazeOpticalDepth(ro,wp,ENV_FOG_DENSITY));
}
vec3 applyHaze(vec3 col,vec3 ro,vec3 wp){
  return mix(col,hazeColor(normalize(wp-ro)),hazeAmount(ro,wp));
}
#endif
`;

/* ---- clouds: one layer at 1700 m, drawn on the sky dome and casting shadows on the world ---- */
// The cloud layer travels with the wind: the air at the aircraft (sim.env.wind, so gusts and the lee of
// hills included) times a little more for the stronger wind aloft, smoothed so gusts do not show. In still
// air (or with Wind Off) it keeps the slow drift it always had.
const CLOUD_DRIFT={
  stillAirMs:[-5,-1.8], // cloud velocity (x, z) in still air, m/s: towards the west-north-west
  aloftFactor:1.4,      // the wind at 1700 m is this much stronger than at the aircraft
  fullWindMs:4,         // from this wind speed (m/s) on the clouds go purely with the wind
  smoothS:20,           // time constant of following a change in the wind, s
};
const cloudVelocity={x:CLOUD_DRIFT.stillAirMs[0],z:CLOUD_DRIFT.stillAirMs[1]};
// Moves the clouds (U.uCloudShift) for dt seconds of frame time. Allocates nothing.
function driftClouds(dt){
  const wind=st.wind,speed=Math.hypot(wind.x,wind.z);
  const share=clamp(speed/CLOUD_DRIFT.fullWindMs,0,1);
  const targetX=lerp(CLOUD_DRIFT.stillAirMs[0],wind.x*CLOUD_DRIFT.aloftFactor,share);
  const targetZ=lerp(CLOUD_DRIFT.stillAirMs[1],wind.z*CLOUD_DRIFT.aloftFactor,share);
  const follow=1-Math.exp(-dt/CLOUD_DRIFT.smoothS);
  cloudVelocity.x+=(targetX-cloudVelocity.x)*follow;
  cloudVelocity.z+=(targetZ-cloudVelocity.z)*follow;
  U.uCloudShift.value.x+=cloudVelocity.x*dt;
  U.uCloudShift.value.y+=cloudVelocity.z*dt;
}
const CLOUD_GLSL=`
#ifndef CLOUD_DEFINED
#define CLOUD_DEFINED
uniform sampler2D tNoise; uniform float uTime; uniform vec2 uCloudShift;
float cloudDensity(vec2 p){
  p-=uCloudShift;
  return texture2D(tNoise,p*0.00011).r*0.55+texture2D(tNoise,p*0.00034+0.3).g*0.30+texture2D(tNoise,p*0.0011+0.7).b*0.15;
}
float cloudCover(float n){
  return smoothstep(ENV_CLOUD_EDGE,ENV_CLOUD_EDGE+0.17,n);
}
// share of the direct sunlight that reaches a world position through the cloud layer
float cloudShadow(vec3 wp){
  vec2 p=wp.xz+ENV_CLOUD_SLANT*(1700.0-wp.y);
  return 1.0-cloudCover(cloudDensity(p))*ENV_CLOUD_SHADOW;
}
#endif
`;

// all built-in materials get the haze through the fog chunks
THREE.ShaderChunk.fog_pars_vertex='#ifdef USE_FOG\nvarying vec3 vFogWorld;\n#endif';
THREE.ShaderChunk.fog_vertex='#ifdef USE_FOG\nvFogWorld=(vec4(mvPosition.xyz-viewMatrix[3].xyz,0.0)*viewMatrix).xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment='#ifdef USE_FOG\nvarying vec3 vFogWorld;\n'+FOG_GLSL+'\n#endif';
// The eye is taken from viewMatrix, not cameraPosition: three.js r128 sets cameraPosition only for standard, phong,
// toon and shader materials (and any with an envMap), so a basic or lambert material saw it as (0, 0, 0) and was hazed
// as if seen from the middle of the home bay: kilometres away it turned the haze colour (the old blob shadow on the
// water went white). viewMatrix is set for all of them.
THREE.ShaderChunk.fog_fragment='#ifdef USE_FOG\ngl_FragColor.rgb=applyHaze(gl_FragColor.rgb,(vec4(-viewMatrix[3].xyz,0.0)*viewMatrix).xyz,vFogWorld);\n#endif';
// switches the fog chunks on; its own colour and density are not used
scene.fog=new THREE.FogExp2(0xffffff,0.0003);

/* ---- sky colours (needs FOG_GLSL and, for cloudLayer, CLOUD_GLSL) ---- */
const SKY_RADIUS_M=30000;
const SKY_GLSL=`
// clear-sky colour by height above the horizon (0 horizon .. 1 zenith)
vec3 skyGradient(float height){
  vec3 c=mix(ENV_SKY_HORIZON,ENV_SKY_MID,pow(height,0.5));
  return mix(c,ENV_SKY_ZENITH,smoothstep(0.3,1.0,height));
}
// share of sun haze in the wide band that lies along the horizon on the sun's side at dusk
float duskBand(vec3 d,float low){
  float low2=low*low;
  return min(ENV_HORIZON_GLOW*low2*low2*wideSunward(d),1.0);
}
// the cloudless sky without the sun's bright core: what water and paint reflect
vec3 skyClear(vec3 d){
  float height=max(d.y,0.0);
  float low=1.0-height;
  float sunward=max(dot(d,ENV_SUN_DIR),0.0);
  vec3 c=skyGradient(height);
  c=mix(c,ENV_SUN_HAZE,pow(low,6.0)*pow(sunward,5.0)*0.55);
  if(ENV_HORIZON_GLOW>0.0)c=mix(c,ENV_SUN_HAZE,duskBand(d,low));
  return c+ENV_SUN_COLOR*pow(sunward,10.0)*0.20;
}
// what lies below the horizon where no water is drawn
vec3 skyBelowHorizon(vec3 d){
  vec3 c=ENV_SKY_HORIZON;
  if(ENV_HORIZON_GLOW>0.0)c=mix(c,ENV_SUN_HAZE,duskBand(d,1.0));
  return mix(c,c*0.72,clamp(-d.y*2.5,0.0,1.0));
}
// the cloudless sky with the glare around the sun
vec3 skyWithSun(vec3 d){
  if(d.y<0.0)return skyBelowHorizon(d);
  float sunward=max(dot(d,ENV_SUN_DIR),0.0);
  return skyClear(d)+ENV_SUN_COLOR*pow(sunward,250.0)*1.4;
}
// stands in for the clouds where they are not drawn (reflections): a closed deck as the sky turns overcast
vec3 skyUnderCloudDeck(vec3 c,vec3 d){
  if(ENV_OVERCAST<=0.0)return c;
  vec3 deck=mix(ENV_CLOUD_SHADE,ENV_CLOUD_LIT,0.3);
  return mix(c,deck,ENV_OVERCAST*smoothstep(0.0,0.2,d.y));
}
// fog denser than a clear day's haze veils the sky itself: low sky first, everything in thick fog
vec3 skyThroughFog(vec3 c,vec3 ro,vec3 d){
  if(ENV_SKY_FOG<=0.0)return c;
  float veil=1.0-exp(-hazeOpticalDepth(ro,ro+d*${SKY_RADIUS_M.toFixed(1)},ENV_SKY_FOG));
  return mix(c,hazeColor(d),veil);
}
`;
const SKY_CLOUDS_GLSL=`
// colour and opacity of the cloud layer along a view ray
vec4 cloudLayer(vec3 ro,vec3 d){
  if(d.y<0.012||ro.y>1650.0)return vec4(0.0);
  float t=(1700.0-ro.y)/d.y;
  vec2 p=ro.xz+d.xz*t;
  float n=cloudDensity(p);
  float cov=cloudCover(n);
  if(cov<=0.001)return vec4(0.0);
  float towardSun=cloudDensity(p+ENV_SUN_DIR.xz/max(ENV_SUN_DIR.y,0.2)*140.0);
  float lit=1.0-clamp((towardSun-ENV_CLOUD_EDGE+0.03)*3.4,0.0,0.72);
  float thick=smoothstep(ENV_CLOUD_EDGE+0.05,ENV_CLOUD_EDGE+0.33,n);
  float sunward=max(dot(d,ENV_SUN_DIR),0.0);
  vec3 c=mix(ENV_CLOUD_SHADE,ENV_CLOUD_LIT,lit)*(1.0-thick*0.30);
  c+=ENV_SUN_COLOR*pow(sunward,5.0)*(1.0-thick)*1.3;
  float far=1.0-exp(-t*0.000045);
  c=mix(c,hazeColor(d),far*0.9);
  return vec4(c,cov*smoothstep(0.012,0.10,d.y)*(1.0-far*0.45));
}
// the sun's disc, bright enough to bloom
vec3 sunDisc(vec3 d){
  return ENV_SUN_COLOR*smoothstep(0.99950,0.99972,dot(d,ENV_SUN_DIR))*${POST?'60.0':'14.0'};
}
`;

/* The sky dome material. `withClouds`: the dome that is looked at; without: the plain sky that is baked
   into the environment map, where a closed cloud deck stands in for the clouds. */
function makeSkyMaterial(withClouds){
  const paint=withClouds
    ?'vec4 cl=cloudLayer(cameraPosition,d);\n  c+=sunDisc(d)*(1.0-cl.a);\n  c=mix(c,cl.rgb,cl.a);'
    :'c=skyUnderCloudDeck(c,d);';
  return new THREE.ShaderMaterial({
    uniforms:{uEnv:ENV_UNIFORM,tNoise:U.tNoise,uTime:U.uTime,uCloudShift:U.uCloudShift},side:THREE.BackSide,depthWrite:false,fog:false,
    vertexShader:`#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vDir;
void main(){
  vDir=normalize(position);
  gl_Position=projectionMatrix*viewMatrix*(modelMatrix*vec4(position,1.0));
#include <logdepthbuf_vertex>
}`,
    fragmentShader:`${FOG_GLSL}${CLOUD_GLSL}${SKY_GLSL}${SKY_CLOUDS_GLSL}
#include <logdepthbuf_pars_fragment>
varying vec3 vDir;
void main(){
#include <logdepthbuf_fragment>
  vec3 d=normalize(vDir);
  vec3 c=skyWithSun(d);
  ${paint}
  c=skyThroughFog(c,cameraPosition,d);
  gl_FragColor=vec4(c,1.0);
#include <tonemapping_fragment>
#include <encodings_fragment>
}`});
}
const sky=new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS_M,48,24),makeSkyMaterial(true));
sky.renderOrder=-1;sky.frustumCulled=false;scene.add(sky);
