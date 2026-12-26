'use strict';
/* js/core/sky.js: the drift of the clouds, the sky's GLSL shared with the water, and the sky itself.
   Every colour and direction comes from the environment block (js/core/env-uniforms.js), i.e. from sim.env; the haze
   and the cloud layer's GLSL are in js/core/world-effects.js. */
SIM.env.fog.density=HQ?0.00017:0.00022; // the documented default follows the graphics quality
applyEnvUniforms(SIM.env);

/* ---- clouds ---- */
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
// Moves the clouds (SHADER_CLOCK.cloudX, cloudZ) for dt seconds of frame time. Allocates nothing.
function driftClouds(dt){
  const wind=st.wind,speed=Math.hypot(wind.x,wind.z);
  const share=clamp(speed/CLOUD_DRIFT.fullWindMs,0,1);
  const targetX=lerp(CLOUD_DRIFT.stillAirMs[0],wind.x*CLOUD_DRIFT.aloftFactor,share);
  const targetZ=lerp(CLOUD_DRIFT.stillAirMs[1],wind.z*CLOUD_DRIFT.aloftFactor,share);
  const follow=1-Math.exp(-dt/CLOUD_DRIFT.smoothS);
  cloudVelocity.x+=(targetX-cloudVelocity.x)*follow;
  cloudVelocity.z+=(targetZ-cloudVelocity.z)*follow;
  SHADER_CLOCK.cloudX+=cloudVelocity.x*dt;
  SHADER_CLOCK.cloudZ+=cloudVelocity.z*dt;
}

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
vec3 skyThroughFog(vec3 c,float fromY,vec3 d){
  if(ENV_SKY_FOG<=0.0)return c;
  float veil=1.0-exp(-hazeOpticalDepth(fromY,d*${SKY_RADIUS_M.toFixed(1)},ENV_SKY_FOG));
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
  return ENV_SUN_COLOR*smoothstep(0.99950,0.99972,dot(d,ENV_SUN_DIR))*60.0;
}
`;

/* The sky: a sheet over the whole view, at the far end of the depth range, drawn after everything solid so that only
   the sky that shows is worked out (its clouds are the dearest pixels of the picture). The direction of each pixel
   comes from the matrices of the pass, so it is right in the water's mirror too. */
const skyMat=envShader('sky',{
  blend:BABYLON.Constants.ALPHA_DISABLE,depthWrite:false, // ALPHA_DISABLE: solid, but in the queue after the solid things
  vertex:`precision highp float;
attribute vec3 position;
uniform mat4 view; uniform mat4 projection;
varying vec3 vDir;
void main(){
  vec3 dir=vec3(position.x/projection[0][0],position.y/projection[1][1],-1.0);
  vDir=dir*mat3(view); // the view matrix only turns (and mirrors): its transpose turns back
  gl_Position=vec4(position.xy,${DEPTH.reversed?'0.0':'1.0'},1.0);
}`,
  fragment:`precision highp float;
${FOG_GLSL}${CLOUD_GLSL}${SKY_GLSL}${SKY_CLOUDS_GLSL}
varying vec3 vDir;
void main(){
  vec3 d=normalize(vDir);
  vec3 c=skyWithSun(d);
  vec4 cl=cloudLayer(ENV_EYE,d);
  c+=sunDisc(d)*(1.0-cl.a);
  c=mix(c,cl.rgb,cl.a);
  c=skyThroughFog(c,ENV_EYE.y,d);
  gl_FragColor=vec4(c,1.0);
}`,
});
const SKY_ORDER=-1000; // before every other see-through thing
const sky=addMesh(Shape.plane(2,2),skyMat,null,{name:'sky',order:SKY_ORDER});
sky.alwaysSelectAsActiveMesh=true;
