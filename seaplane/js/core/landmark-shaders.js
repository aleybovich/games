'use strict';
/* js/core/landmark-shaders.js: The two shaders of the landmarks that are not the scene's own: glacier ice and
   falling water (js/core/landmark-view.js makes the materials). Both are the standard lit material with a hook, so
   they take the sun, the sky light, cast shadows, cloud shadows and the haze exactly as the terrain does
   (js/core/terrain-material.js), and read a per-vertex `aux` (vec4) that js/core/landmark-model.js writes.
   Detail comes from the shared noise texture (U.tNoise, four channels of tileable fbm at 4, 8, 16 and 32 periods). */

// Shared by both: a bump from a height in the fragment shader (the terrain's perturbH), and the triplanar noise.
const LANDMARK_GLSL_COMMON=`
vec3 lmPerturb(vec3 sp,vec3 sn,float h,float sc){vec3 sx=dFdx(sp),sy=dFdy(sp);vec3 r1=cross(sy,sn),r2=cross(sn,sx);float det=dot(sx,r1);
  float dbs=dFdx(h)*sc,dbt=dFdy(h)*sc;vec3 gr=sign(det)*(dbs*r1+dbt*r2);return normalize(abs(det)*sn-gr);}
vec4 lmTri(vec3 P,vec3 W,float s){return texture2D(tNoise,P.zy*s)*W.x+texture2D(tNoise,P.xz*s)*W.y+texture2D(tNoise,P.xy*s)*W.z;}
`;

/* ---- glacier ice ----
   aux: x metres across the tongue from its middle, y metres up it from the snout, z how crevassed (0..1), w 1 on the
   calving face. Vertex colours carry the broad look (firn, grey ice, ogives, moraine); here: grain and patches by
   world position, crevasses across the flow where aux.z says (dark grey-blue in their depths, with a faint blue
   glow of light scattered through the ice), vertical streaks and grey layers on the calving face, and a bump from
   all of it so the sun picks out the relief. */
const ICE_FRAGMENT=`
vec3 iw=vFogWorld;vec3 iN=inverseTransformDirection(normalize(vNormal),viewMatrix);
vec3 iW=pow(abs(iN),vec3(4.0));iW/=dot(iW,vec3(1.0));
vec4 nA=lmTri(iw,iW,0.0045),nB=lmTri(iw,iW,0.024),nC=lmTri(iw,iW,0.09);
float grain=nB.b*0.5+nC.a*0.5;
diffuseColor.rgb*=(0.8+0.4*nA.g)*(0.9+0.2*grain);
diffuseColor.rgb*=mix(vec3(1.04,1.0,0.96),vec3(0.96,1.0,1.03),nA.r);
float iceH=nB.b*0.5+nC.a*0.5;float cav=0.0;
if(vIce.z>0.02){
  // transverse cracks: lines across the flow every ~11 m, bent and broken by noise, wider where the field is strong
  // (bent into chevrons toward the sides, where the ice drags on the rock)
  float wob=texture2D(tNoise,vec2(vIce.x*0.0071,vIce.y*0.0043)).r,wob2=texture2D(tNoise,vec2(vIce.x*0.021,vIce.y*0.013)).b;
  float ph=vIce.y/(8.0+5.0*wob2)+(wob-0.5)*3.2+abs(vIce.x)*0.012;
  float line=abs(fract(ph)-0.5)*10.0;
  // a crack runs some tens of metres across and stops; the field's strength says how many and how open
  float runs=smoothstep(0.46,0.56,texture2D(tNoise,vec2(vIce.x*0.0045+floor(ph)*0.137,floor(ph)*0.31)).g+vIce.z*0.25-0.12);
  float open=0.3+1.6*vIce.z*runs;
  cav=(1.0-smoothstep(open*0.35,open,line))*smoothstep(0.15,0.45,vIce.z)*runs;
  iceH-=cav*2.0;
}
if(vIce.w>0.5){
  // the calving face: vertical streaks, and layers of grit across it
  float streak=texture2D(tNoise,vec2((iw.x+iw.z)*0.05,iw.y*0.006)).a;
  float layer=texture2D(tNoise,vec2((iw.x-iw.z)*0.0035,iw.y*0.03+(iw.x+iw.z)*0.004)).r;
  float split=texture2D(tNoise,vec2((iw.x+iw.z)*0.017,iw.y*0.0007)).g;
  diffuseColor.rgb*=0.74+0.5*streak;
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.12,0.115,0.105),smoothstep(0.6,0.66,layer)*0.4);
  // fractures down the face: dark where a column is about to come away
  float fracture=(1.0-smoothstep(0.0,0.014,abs(split-0.5)))*smoothstep(0.3,0.7,streak);
  diffuseColor.rgb*=1.0-0.32*fracture;cav=max(cav,fracture*0.08);
  iceH=streak*0.8+nC.a*0.4-fracture;
}
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.03,0.05,0.065),cav*0.9);
`;
const iceShaderHook=sh=>{
  Object.assign(sh.uniforms,{tNoise:U.tNoise,uTime:U.uTime,uCloudShift:U.uCloudShift});
  sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute vec4 aux;varying vec4 vIce;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvIce=aux;');
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+FOG_GLSL+CLOUD_GLSL+LANDMARK_GLSL_COMMON+'varying vec4 vIce;')
    .replace('#include <map_fragment>',ICE_FRAGMENT)
    .replace('#include <normal_fragment_maps>','normal=lmPerturb(-vViewPosition,normal,iceH,0.55*(1.0-smoothstep(150.0,900.0,length(vViewPosition))));')
    .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
{float cs=cloudShadow(vFogWorld);reflectedLight.directDiffuse*=cs;reflectedLight.directSpecular*=cs;
 reflectedLight.indirectDiffuse+=vec3(0.006,0.026,0.04)*(cav*1.2+vIce.w*0.3)*ENV_LIGHT;}`);
};

/* ---- falling water ----
   uv: x metres across, y seconds the water has run from the source; aux: x across (-1..1), y metres below the top of
   the fall (negative up the stream), z how far it hangs off the rock (0..1), w how churned it is at the foot.
   The streaks are noise read at (across, run time - now): they move down with the water, at its speed, so they
   run faster and longer lower down. At the top the water is a coherent, darker, glassy sheet; it breaks into white
   plumes with rock showing between them, the more so where it falls free; ragged soft edges; the stream above is
   dark water with white riffles. */
const FALL_FRAGMENT=`
float fx=vFallUv.x,T=vFallUv.y-uFlowT;
float drop=vFlow.y,hang=vFlow.z,foot=vFlow.w;
float isStream=1.0-smoothstep(-2.5,-0.3,drop);
float sheet=exp(-max(drop,0.0)/16.0)*(1.0-isStream);
float wander=texture2D(tNoise,vec2(fx*0.003+0.37,vFallUv.y*0.004)).r-0.5;
float xx=fx+wander*9.0;
float s1=texture2D(tNoise,vec2(xx*0.026,T*0.04)).a;
float s2=texture2D(tNoise,vec2(xx*0.013+0.4,T*0.016)).b;
float packets=texture2D(tNoise,vec2(xx*0.0065+0.1,T*0.008)).g;
float fine=texture2D(tNoise,vec2(xx*0.07+0.2,T*0.25)).a;
float body=s1*0.32+s2*0.28+packets*0.58+(fine-0.5)*0.2;
float edge=1.0-smoothstep(0.45+0.35*s2,1.0,abs(vFlow.x+(s1-0.5)*0.5));
float th=mix(0.62,0.72,hang)-0.08*foot;
float fa=smoothstep(th-0.08,th+0.22,body)*0.92;
fa=mix(fa,0.8,sheet);
fa=max(fa,foot*0.75*smoothstep(0.5,0.85,body+fine*0.2));
// the fall splits into strands and joins again on its way down (fixed to the rock: where the cliff divides it)
float strands=texture2D(tNoise,vec2(xx*0.016+0.71,max(drop,0.0)*0.0016)).r;
fa*=mix(1.0,smoothstep(0.42,0.55,strands),(1.0-sheet)*(1.0-foot)*(1.0-isStream));
// white where the plume is dense, grey and see-through where it is thin, never a flat paint
float dense=smoothstep(th,th+0.35,body);
vec3 white=vec3(0.74,0.77,0.78)*(0.5+0.32*dense+0.18*fine);
vec3 glass=mix(vec3(0.2,0.25,0.25),white,smoothstep(0.45,0.75,s1)*0.7);
vec3 fcol=mix(white,glass,sheet*0.8);
float riffle=smoothstep(0.55,0.72,s1*0.6+packets*0.5);
vec3 scol=mix(vec3(0.04,0.055,0.055),white,riffle*0.75);
fcol=mix(fcol,scol,isStream);
fa=mix(fa,0.92,isStream);
diffuseColor.rgb*=fcol;
diffuseColor.a*=fa*edge;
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
