'use strict';
/* js/core/landmark-shaders.js: The shaders of the landmarks that are not the scene's own: glacier ice, a hot
   spring's water and crust, and falling water (js/core/landmark-view.js makes the materials). All are the standard
   lit material with a hook, so they take the sun, the sky light, cast shadows, cloud shadows and the haze exactly
   as the terrain does (js/core/terrain-material.js), and read per-vertex numbers that the models write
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
// ice breaks into flat faces: most of the normal is the triangle's own
vec3 iceFlat=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
vec3 iceNv=normalize(mix(normalize(vNormal),iceFlat,0.8));
vec3 iw=vFogWorld;vec3 iN=inverseTransformDirection(iceNv,viewMatrix);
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

/* ---- glacier ice: the fine model of the snout and the loose ice ----
   The look is js/core/ice-shader.js's, the same the terrain gives the ice that lies on a chunk, here on all three
   planes of the world (the cliff and the bergs have steep faces). ice, flow: see js/core/glacier-model.js.
   bob (vec4, only the loose ice's is not nought): x, z the middle of a floating piece, z how far it rises and
   falls, w a phase. */
const ICE_FRAGMENT=`
// ice breaks into flat faces: most of the normal is the triangle's own
vec3 iceFlat=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
vec3 iceNv=normalize(mix(normalize(vNormal),iceFlat,0.8));
vec3 iw=vFogWorld;vec3 iN=inverseTransformDirection(iceNv,viewMatrix);
iceNear=1.0-smoothstep(60.0,260.0,length(vViewPosition));
iceLook(iw,iN,vIce,vFlow);
float iceM=1.0;
diffuseColor.rgb*=iceAlb*mix(0.72,1.0,smoothstep(0.05,0.8,iw.y));
`;
const iceShaderHook=sh=>{
  Object.assign(sh.uniforms,{tNoise:U.tNoise,tGlacier:{value:TT.glacier},tRockPhoto:{value:TT.rockPhoto},uTime:U.uTime,uCloudShift:U.uCloudShift});
  // (the brash is instances of one piece: there bob is per piece, x the grit on it, and the piece's middle is its origin)
  sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute vec4 ice;attribute vec4 flow;attribute vec4 bob;varying vec4 vIce;varying vec4 vFlow;uniform float uTime;')
    .replace('#include <begin_vertex>',`#include <begin_vertex>
vIce=ice;vFlow=flow;
#ifdef USE_INSTANCING
vIce.w=max(vIce.w,bob.x*step(0.25,position.y));
vec2 bobMiddle=vec2(0.0);
#else
vec2 bobMiddle=bob.xy;
#endif
transformed.y+=bob.z*(sin(uTime*0.8+bob.w)+dot(transformed.xz-bobMiddle,vec2(cos(bob.w),sin(bob.w)))*0.3*sin(uTime*0.55+bob.w*2.0));`);
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+FOG_GLSL+CLOUD_GLSL+LANDMARK_GLSL_COMMON+'#define ICE_TRIPLANAR\n'+ICE_GLSL+'varying vec4 vIce;varying vec4 vFlow;')
    .replace('#include <map_fragment>',ICE_FRAGMENT)
    .replace('#include <roughnessmap_fragment>','float roughnessFactor=iceRough;')
    .replace('#include <normal_fragment_maps>','normal=lmPerturb(-vViewPosition,iceNv,iceHgt,1.0-smoothstep(500.0,2600.0,length(vViewPosition)));')
    .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
{float cs=cloudShadow(vFogWorld);reflectedLight.directDiffuse*=cs;reflectedLight.directSpecular*=cs;
${ICE_LIGHT_GLSL}}`);
};

/* ---- falling water ----
   One ribbon from the stream over the top to the fjord (js/core/waterfall-model.js), with no step in it anywhere.
   uv: x metres across, y seconds the water has run from the source; aux: x across (-1..1), y how much of the sheet
   is left (1 dense .. 0 a veil: the model works it out from how wide the water has spread and how fast it goes),
   z how far it hangs off the rock (0..1), w how churned it is (0 the smooth stream .. 1 white).
   Nothing is drawn down the cliff: the white is foam (TT.foam, the lace of bubbles on white water: docs/ASSETS.md) and
   noise read at (across, run time - now), so it moves down with the water at its speed and is drawn out longer
   where the water is faster. How much of it shows is thresholded by how much sheet is left: a dense white where
   the water runs thick, torn into strands with the rock showing between them on a long drop, churned full again
   at the foot. Its sides are ragged and fade out. */
const FALL_FRAGMENT=`
float fx=vFallUv.x,T=vFallUv.y-uFlowT;
// (thin: how much of the sheet is left; the body's in 0.5..1, the sheets that lie over it below that)
float thin=vFlow.y,hang=vFlow.z,churn=vFlow.w,isBody=step(0.5,thin);
float lace=texture2D(tFoam,vec2(fx*0.06,T*0.55)).r,lace2=texture2D(tFoam,vec2(fx*0.17+0.37,T*1.3+0.5)).r;
float clumps=texture2D(tNoise,vec2(fx*0.021+0.1,T*0.33)).g,fine=texture2D(tNoise,vec2(fx*0.21+0.2,T*1.7)).a;
float body=clumps*0.35+lace*0.3+lace2*0.2+fine*0.15;
// its sides waver: gusts of it reach out and fall behind, each side by itself
float gust=texture2D(tNoise,vec2(step(0.0,vFlow.x)*0.37+0.2,T*0.19)).b+texture2D(tNoise,vec2(step(0.0,vFlow.x)*0.61+0.4,T*0.53)).r*0.5-0.75;
float ax=abs(vFlow.x)*(1.0+gust*0.45*churn);
// how much water there is: all of it down the middle, less toward the sides, where it is torn into strands that
// reach out and end; more torn where it has spread into a veil; churned full where it lands in the fjord
float foot=1.0-smoothstep(2.0,18.0,vFogWorld.y);
float amount=(1.0-ax*ax)*1.3*max(mix(0.34,1.0,thin),foot*isBody);
float fa=clamp((amount-(1.0-body)*1.2)*1.6,0.0,1.0)*mix(0.5,1.0,smoothstep(0.0,0.5,thin));
// white water: bright where the foam is thick, blue-grey between
vec3 white=mix(vec3(0.50,0.60,0.67),vec3(0.96,0.97,0.97),smoothstep(0.28,0.72,body+0.2*(1.0-ax)));
// the stream and the glassy sheet that curls over the top: dark water, white where it riffles; as it speeds up
// down the lip the sheet thins (light comes through it) and breaks into white in streaks drawn out down the fall
float riffle=smoothstep(0.42,0.62,lace*0.6+clumps*0.5);
float broken=smoothstep(0.0,1.0,churn*1.6-(1.0-lace2)*(1.0-churn)*0.9);
vec3 glass=mix(vec3(0.035,0.05,0.05),vec3(0.075,0.105,0.10),smoothstep(0.0,0.5,churn));
diffuseColor.rgb*=mix(mix(glass,white,riffle*0.8),white,broken);
diffuseColor.a*=mix(0.92*(1.0-smoothstep(0.7,1.0,ax))*isBody,fa*0.98,broken);
float fallGloss=(1.0-broken)*isBody;
`;
const FALL_FLOW={value:0}; // seconds, kept small (it wraps where every streak scale repeats)
const fallShaderHook=sh=>{
  Object.assign(sh.uniforms,{tNoise:U.tNoise,tFoam:{value:TT.foam},uTime:U.uTime,uCloudShift:U.uCloudShift,uFlowT:FALL_FLOW});
  sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute vec4 aux;varying vec4 vFlow;varying vec2 vFallUv;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvFlow=aux;vFallUv=uv;');
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+FOG_GLSL+CLOUD_GLSL+'uniform float uFlowT;uniform sampler2D tFoam;varying vec4 vFlow;varying vec2 vFallUv;')
    .replace('#include <map_fragment>',FALL_FRAGMENT)
    .replace('#include <roughnessmap_fragment>','float roughnessFactor=mix(0.5,0.06,fallGloss);')
    .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
{float cs=cloudShadow(vFogWorld);reflectedLight.directDiffuse*=cs;reflectedLight.directSpecular*=cs;
 reflectedLight.indirectDiffuse+=diffuseColor.rgb*0.16*ENV_LIGHT;}`);
};
// Every scale of the foam above repeats after this many seconds of uFlowT (each is a whole number of thousandths
// of a turn a second).
const FALL_FLOW_WRAP_S=1000;
