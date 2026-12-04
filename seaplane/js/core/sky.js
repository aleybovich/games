'use strict';
/* js/core/sky.js: Sun, haze and cloud GLSL shared by all materials, and the sky dome. */
/* ---- sun, haze, sky ---- */
const SUN_DIR=new THREE.Vector3(-0.55,0.40,-0.73).normalize();
const SUN_COL=new THREE.Vector3(1.0,0.86,0.70);
const SUN_LIGHT=new THREE.Color(1.0,0.91,0.80);
const HOR=[0.52,0.65,0.81],SUNHAZE=[1.0,0.80,0.58];
const FOG_A=HQ?0.00017:0.00022,FOG_B=1/1100;
SIM.env.fog.density=FOG_A; // the documented default follows the graphics quality
const v3=a=>`vec3(${a.map(x=>(+x).toFixed(5)).join(',')})`;
const FOG_GLSL=`
#ifndef HAZE_DEFINED
#define HAZE_DEFINED
const vec3 FOG_HOR=${v3(HOR)};
const vec3 FOG_SUNC=${v3(SUNHAZE)};
const vec3 FOG_SUND=${v3([SUN_DIR.x,SUN_DIR.y,SUN_DIR.z])};
vec3 hazeColor(vec3 rd){float s=max(dot(rd,FOG_SUND),0.0);return mix(FOG_HOR,FOG_SUNC,pow(s,6.0)*0.5);}
float hazeAmount(vec3 ro,vec3 wp){vec3 rd=wp-ro;float L=length(rd);rd/=max(L,0.001);
  float b=${FOG_B.toFixed(7)};float a=${FOG_A.toFixed(7)};float ry=rd.y;if(abs(ry)<0.0004)ry=ry<0.0?-0.0004:0.0004;
  float od=a*exp(-max(ro.y,0.0)*b)*(1.0-exp(-L*ry*b))/(ry*b);return 1.0-exp(-max(od,0.0));}
vec3 applyHaze(vec3 col,vec3 ro,vec3 wp){return mix(col,hazeColor(normalize(wp-ro)),hazeAmount(ro,wp));}
#endif
`;
const CLOUD_GLSL=`
#ifndef CLOUD_DEFINED
#define CLOUD_DEFINED
uniform sampler2D tNoise; uniform float uTime;
float cloudDensity(vec2 p){p+=vec2(uTime*5.0,uTime*1.8);
  return texture2D(tNoise,p*0.00011).r*0.55+texture2D(tNoise,p*0.00034+0.3).g*0.30+texture2D(tNoise,p*0.0011+0.7).b*0.15;}
float cloudCover(float n){return smoothstep(0.53,0.70,n);}
float cloudShadow(vec3 wp){vec2 p=wp.xz+FOG_SUND.xz/FOG_SUND.y*(1700.0-wp.y);return 1.0-cloudCover(cloudDensity(p))*0.62;}
#endif
`;
// all built-in materials get height fog with sun in-scatter (aerial perspective)
THREE.ShaderChunk.fog_pars_vertex='#ifdef USE_FOG\nvarying vec3 vFogWorld;\n#endif';
THREE.ShaderChunk.fog_vertex='#ifdef USE_FOG\nvFogWorld=(vec4(mvPosition.xyz-viewMatrix[3].xyz,0.0)*viewMatrix).xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment='#ifdef USE_FOG\nvarying vec3 vFogWorld;\n'+FOG_GLSL+'\n#endif';
THREE.ShaderChunk.fog_fragment='#ifdef USE_FOG\ngl_FragColor.rgb=applyHaze(gl_FragColor.rgb,cameraPosition,vFogWorld);\n#endif';
scene.fog=new THREE.FogExp2(new THREE.Color(HOR[0],HOR[1],HOR[2]),0.0003);

const SKY_GLSL=`
uniform vec3 uSunDir; uniform vec3 uSunCol;
vec3 skyBase(vec3 d){float y=max(d.y,0.0);
  vec3 mid=vec3(0.15,0.32,0.66),zen=vec3(0.05,0.14,0.42);
  vec3 c=mix(FOG_HOR,mid,pow(y,0.5));c=mix(c,zen,smoothstep(0.3,1.0,y));
  float s=max(dot(d,uSunDir),0.0);
  c=mix(c,FOG_SUNC,pow(1.0-y,6.0)*pow(s,5.0)*0.55);
  c+=uSunCol*(pow(s,10.0)*0.20+pow(s,250.0)*1.4);
  if(d.y<0.0)c=mix(FOG_HOR,FOG_HOR*0.72,clamp(-d.y*2.5,0.0,1.0));
  return c;}
vec4 cloudLayer(vec3 ro,vec3 d){
  if(d.y<0.012||ro.y>1650.0)return vec4(0.0);
  float t=(1700.0-ro.y)/d.y;vec2 p=ro.xz+d.xz*t;
  float n=cloudDensity(p);float cov=cloudCover(n);if(cov<=0.001)return vec4(0.0);
  float ns=cloudDensity(p+FOG_SUND.xz/max(FOG_SUND.y,0.2)*140.0);
  float lit=1.0-clamp((ns-0.50)*3.4,0.0,0.72);
  float thick=smoothstep(0.58,0.86,n);
  float s=max(dot(d,uSunDir),0.0);
  vec3 c=mix(vec3(0.38,0.43,0.53),vec3(1.30,1.24,1.15),lit)*(1.0-thick*0.30);
  c+=uSunCol*pow(s,5.0)*(1.0-thick)*1.3;
  float far=1.0-exp(-t*0.000045);c=mix(c,hazeColor(d),far*0.9);
  return vec4(c,cov*smoothstep(0.012,0.10,d.y)*(1.0-far*0.45));}
`;
function makeSkyMaterial(full){
  return new THREE.ShaderMaterial({
    uniforms:{uSunDir:{value:SUN_DIR},uSunCol:{value:SUN_COL},tNoise:U.tNoise,uTime:U.uTime},side:THREE.BackSide,depthWrite:false,fog:false,
    vertexShader:`#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*viewMatrix*(modelMatrix*vec4(position,1.0));
#include <logdepthbuf_vertex>
}`,
    fragmentShader:`${FOG_GLSL}${CLOUD_GLSL}${SKY_GLSL}
#include <logdepthbuf_pars_fragment>
varying vec3 vDir; void main(){
#include <logdepthbuf_fragment>
vec3 d=normalize(vDir);vec3 c=skyBase(d);
${full?`vec4 cl=cloudLayer(cameraPosition,d);float s=dot(d,uSunDir);c+=uSunCol*smoothstep(0.99950,0.99972,s)*${POST?'60.0':'14.0'}*(1.0-cl.a);c=mix(c,cl.rgb,cl.a);`:''}
gl_FragColor=vec4(c,1.0);
#include <tonemapping_fragment>
#include <encodings_fragment>
}`});
}
const sky=new THREE.Mesh(new THREE.SphereGeometry(30000,48,24),makeSkyMaterial(true));
sky.renderOrder=-1;sky.frustumCulled=false;scene.add(sky);
