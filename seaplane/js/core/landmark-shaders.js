'use strict';
/* js/core/landmark-shaders.js: The shaders of the landmarks that are not the scene's own: glacier ice, a hot
   spring's water and crust, and falling water (js/core/landmark-view.js makes the materials). All are the standard
   lit material with a hook, so they take the sun, the sky light, cast shadows, cloud shadows and the haze exactly
   as the terrain does (js/core/terrain-material.js), and read a per-vertex `aux` (vec4) that the models write
   (js/core/glacier-model.js, js/core/waterfall-model.js).
   Detail comes from the shared noise texture (U.tNoise, four channels of tileable fbm at 4, 8, 16 and 32 periods). */

// Shared by both: a bump from a height in the fragment shader (the terrain's perturbH), and the triplanar noise.
const LANDMARK_GLSL_COMMON=`
vec3 lmPerturb(vec3 sp,vec3 sn,float h,float sc){vec3 sx=dFdx(sp),sy=dFdy(sp);vec3 r1=cross(sy,sn),r2=cross(sn,sx);float det=dot(sx,r1);
  float dbs=dFdx(h)*sc,dbt=dFdy(h)*sc;vec3 gr=sign(det)*(dbs*r1+dbt*r2);return normalize(abs(det)*sn-gr);}
vec4 lmTri(vec3 P,vec3 W,float s){return texture2D(tNoise,P.zy*s)*W.x+texture2D(tNoise,P.xz*s)*W.y+texture2D(tNoise,P.xy*s)*W.z;}
`;

/* ---- a hot spring's water and crust ---- grain and patches by world position and a bump from them, so neither is a
   flat plastic colour up close. */
const SPRING_FRAGMENT=`
vec3 iw=vFogWorld;vec3 iN=inverseTransformDirection(normalize(vNormal),viewMatrix);
vec3 iW=pow(abs(iN),vec3(4.0));iW/=dot(iW,vec3(1.0));
vec4 nA=lmTri(iw,iW,0.0045),nB=lmTri(iw,iW,0.024),nC=lmTri(iw,iW,0.09);
float grain=nB.b*0.5+nC.a*0.5;
diffuseColor.rgb*=(0.8+0.4*nA.g)*(0.9+0.2*grain);
diffuseColor.rgb*=mix(vec3(1.04,1.0,0.96),vec3(0.96,1.0,1.03),nA.r);
`;
const springShaderHook=sh=>{
  Object.assign(sh.uniforms,{tNoise:U.tNoise,uTime:U.uTime,uCloudShift:U.uCloudShift});
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+FOG_GLSL+CLOUD_GLSL+LANDMARK_GLSL_COMMON)
    .replace('#include <map_fragment>',SPRING_FRAGMENT)
    .replace('#include <normal_fragment_maps>','normal=lmPerturb(-vViewPosition,normal,grain,0.55*(1.0-smoothstep(150.0,900.0,length(vViewPosition))));')
    .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
{float cs=cloudShadow(vFogWorld);reflectedLight.directDiffuse*=cs;reflectedLight.directSpecular*=cs;}`);
};

/* ---- glacier ice ----
   Ice has no painted lines: every tone on it is the scene's light on an uneven surface. The big unevenness is the
   mesh's (js/core/glacier-model.js: crevasses, seracs, the pillars and blocks of the front); here the small: the
   tongue's top broken into blocks with cracks between them (TT.ice, a height and how shut in a point is), as a
   bump and as shade; on the front and the loose ice only the fine fracture.
   Vertex colours: albedo (snow, ice, debris). aux: x how shut in (0 open .. 1 the bottom of a crack: little sun and
   little sky reach it), y how much blue the ice shows in shade, z debris, w how rough in the small (0 firn .. 1;
   negative: not the tongue's top).
   The blue: light that has gone through ice loses its red, so ice is blue where that light is not drowned by the
   sun on its surface: in cracks, on fresh faces turned from the sun, under an overhang.
   bob (vec4, only the loose ice has it): x, z the middle of a floating piece, z how far it rises and falls, w a phase. */
const ICE_FRAGMENT=`
vec3 iw=vFogWorld;vec3 iN=inverseTransformDirection(normalize(vNormal),viewMatrix);
vec3 iW=pow(abs(iN),vec3(4.0));iW/=dot(iW,vec3(1.0));
float iRel=abs(vIce.w),iDeb=vIce.z;
// the tongue's top is a chaos of blocks a few metres across (b1); the cliff's and the loose ice's blocks are real
// geometry, so there only the fine fracture and grain are drawn
float iTop=step(0.0,vIce.w);
vec4 b1=lmTriIce(iw,iW,0.031)*iTop,b2=lmTriIce(iw,iW,0.113);
vec4 nG=texture2D(tNoise,iw.xz*0.19+iw.y*0.11);
float crack=clamp(b1.g*0.8+b2.g*0.35,0.0,1.0)*iRel;
float cav=clamp(vIce.x+crack*0.5*(1.0-iDeb),0.0,1.0);
float iceH=(b1.r*2.6+b2.r*(0.7+1.6*(1.0-iTop)))*iRel+nG.a*0.1;
vec3 stones=vec3(0.7+0.6*nG.b)*mix(vec3(1.05,0.98,0.9),vec3(0.9,0.96,1.04),b2.a);
diffuseColor.rgb*=mix(vec3(0.94+0.12*nG.g),stones,iDeb);
diffuseColor.rgb*=mix(0.72,1.0,smoothstep(0.05,0.8,iw.y));
`;
const iceShaderHook=sh=>{
  Object.assign(sh.uniforms,{tNoise:U.tNoise,tIce:{value:TT.ice},uTime:U.uTime,uCloudShift:U.uCloudShift});
  sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute vec4 aux;attribute vec4 bob;varying vec4 vIce;uniform float uTime;')
    .replace('#include <begin_vertex>',`#include <begin_vertex>
vIce=aux;
transformed.y+=bob.z*(sin(uTime*0.8+bob.w)+dot(transformed.xz-bob.xy,vec2(cos(bob.w),sin(bob.w)))*0.3*sin(uTime*0.55+bob.w*2.0));`);
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+FOG_GLSL+CLOUD_GLSL+LANDMARK_GLSL_COMMON+`varying vec4 vIce;uniform sampler2D tIce;
vec4 lmTriIce(vec3 P,vec3 W,float s){return texture2D(tIce,P.zy*s)*W.x+texture2D(tIce,P.xz*s)*W.y+texture2D(tIce,P.xy*s)*W.z;}`)
    .replace('#include <map_fragment>',ICE_FRAGMENT)
    .replace('#include <roughnessmap_fragment>','float roughnessFactor=mix(roughness,0.95,max(iDeb,1.0-iRel));')
    .replace('#include <normal_fragment_maps>','normal=lmPerturb(-vViewPosition,normal,iceH,1.0-smoothstep(250.0,1400.0,length(vViewPosition)));')
    .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
{float cs=cloudShadow(vFogWorld),lit=cs*(1.0-0.92*cav);
 reflectedLight.directDiffuse*=lit;reflectedLight.directSpecular*=lit*(1.0-iDeb);
 reflectedLight.indirectDiffuse*=1.0-0.62*cav;reflectedLight.indirectSpecular*=(1.0-0.85*cav)*(1.0-iDeb);
 vec3 toSun=normalize((viewMatrix*vec4(ENV_SUN_DIR,0.0)).xyz);
 float shade=1.0-smoothstep(-0.15,0.35,dot(normal,toSun))*cs*ENV_SUN_ABOVE;
 float blue=clamp(vIce.y*shade*0.6+vIce.x*0.8+crack*0.3,0.0,1.0)*(1.0-iDeb);
 reflectedLight.indirectDiffuse*=mix(vec3(1.0),vec3(0.38,0.78,1.0),blue);
 reflectedLight.indirectDiffuse+=vec3(0.0,0.02,0.04)*blue*ENV_LIGHT;}`);
};

/* ---- falling water ----
   uv: x metres across, y seconds the water has run from the source; aux: x across (-1..1), y how much of the sheet
   is left (1 dense .. 0 a veil: js/core/waterfall-model.js works it out from how wide the water has spread and how
   fast it goes), z how far it hangs off the rock (0..1), w how churned it is (0 the smooth stream .. 1 white), plus 2
   on the curtain of spray beside falling water.
   Nothing is drawn down the cliff: the streaks are noise read at (across, run time - now), so they move down with
   the water at its speed and are longer where it is faster. Clumps of water a second or two apart, ligaments a
   metre or two wide and fine lace are thresholded by how much sheet is left: a dense white where it runs thick,
   torn into strands with the rock showing between them on a long drop, churned full again at the foot. */
const FALL_FRAGMENT=`
float fx=vFallUv.x,T=vFallUv.y-uFlowT;
float thin=vFlow.y,hang=vFlow.z,kind=step(1.5,vFlow.w),churn=vFlow.w-2.0*kind;
float wander=texture2D(tNoise,vec2(fx*0.004+0.37,vFallUv.y*0.011)).r-0.5;
float xx=fx+wander*7.0;
float clumps=texture2D(tNoise,vec2(xx*0.011+0.1,T*0.045)).g;
float strands=texture2D(tNoise,vec2(xx*0.045,T*0.11)).b;
float lace=texture2D(tNoise,vec2(xx*0.16+0.2,T*0.45)).a;
float body=clumps*0.5+strands*0.34+lace*0.16;
float foot=1.0-smoothstep(2.0,16.0,vFogWorld.y);
float cover=mix(clamp(0.28+1.4*thin,0.0,0.97),clamp(0.7+0.5*thin,0.0,0.97),1.0-hang);
cover=max(cover,foot*0.92);
float th=mix(0.74,0.28,cover);
float fa=smoothstep(th-0.09,th+0.13,body);
float edge=1.0-smoothstep(0.5+0.3*strands,1.0,abs(vFlow.x)+(clumps-0.5)*0.4);
float dense=smoothstep(th,th+0.3,body);
vec3 white=vec3(0.8,0.83,0.85)*(0.72+0.28*dense);
// the stream and the glassy sheet over the top: dark water, white where it riffles
float riffle=smoothstep(0.5,0.68,strands*0.6+clumps*0.5);
vec3 smoothWater=mix(vec3(0.035,0.05,0.05),white,riffle*0.8);
vec3 fcol=mix(smoothWater,white,churn);
fa=mix(0.9,fa*0.96,churn)*edge;
// the curtain of spray: soft, thin, feathered to nothing at its sides
float mistA=texture2D(tNoise,vec2(fx*0.012+0.3,T*0.03)).r,mistB=texture2D(tNoise,vec2(fx*0.031,T*0.07)).g;
float ma=smoothstep(0.38,0.8,mistA*0.6+mistB*0.5)*(1.0-vFlow.x*vFlow.x)*hang*0.42;
diffuseColor.rgb*=mix(fcol,vec3(0.86,0.89,0.92),kind);
diffuseColor.a*=mix(fa,ma,kind);
`;
const FALL_FLOW={value:0}; // seconds, kept small (it wraps where every streak scale repeats)
const fallShaderHook=sh=>{
  Object.assign(sh.uniforms,{tNoise:U.tNoise,uTime:U.uTime,uCloudShift:U.uCloudShift,uFlowT:FALL_FLOW});
  sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute vec4 aux;varying vec4 vFlow;varying vec2 vFallUv;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvFlow=aux;vFallUv=uv;');
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+FOG_GLSL+CLOUD_GLSL+'uniform float uFlowT;varying vec4 vFlow;varying vec2 vFallUv;')
    .replace('#include <map_fragment>',FALL_FRAGMENT)
    .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
{float cs=cloudShadow(vFogWorld);reflectedLight.directDiffuse*=cs;reflectedLight.directSpecular*=cs;
 reflectedLight.indirectDiffuse+=diffuseColor.rgb*0.1*ENV_LIGHT;}`);
};
// Every streak scale above repeats after this many seconds of uFlowT (0.25, 0.04, 0.016 and 0.008 turns a second).
const FALL_FLOW_WRAP_S=1000;
