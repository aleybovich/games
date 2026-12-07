'use strict';
/* js/core/terrain-material.js: Terrain material: per-pixel splatting of the procedural textures. */
/* ---- terrain material: per-pixel splatting of procedural textures ---- */
const TERR_PARS=`${FOG_GLSL}${CLOUD_GLSL}
uniform sampler2D tGrass,tForest,tRock,tSand,tPebble,tSnow,tCanopy;
varying vec3 vSplat;varying vec3 vWPos;varying vec3 vWNrm;
vec4 tex2(sampler2D t,vec2 p,float s){vec4 a=texture2D(t,p*s);vec4 b=texture2D(t,p*s*0.231+0.37);return mix(a,b,0.4);}
vec4 triRock(vec3 P,vec3 N,float s){vec3 w=pow(abs(N),vec3(4.0));w/=dot(w,vec3(1.0));
  return texture2D(tRock,P.zy*s)*w.x+texture2D(tRock,P.xz*s)*w.y+texture2D(tRock,P.xy*s)*w.z;}
// the rock a waterfall wets (js/core/landmark-view.js sets the nearest one): darker and glossier along the fall, its
// edges ragged and streaked down the cliff, moss where the spray keeps it damp. A: foot x, z, top x, z;
// B: half width at the foot, at the top, strength (0: none near). Returns x wet, y moss (0..1).
uniform vec4 uFallWetA,uFallWetB;
vec2 fallWet(vec3 P){
  if(uFallWetB.z<=0.0)return vec2(0.0);
  vec2 a=uFallWetA.xy,ab=uFallWetA.zw-a;float t=dot(P.xz-a,ab)/max(dot(ab,ab),1.0);
  if(t<-0.15||t>1.08)return vec2(0.0);
  vec2 along=normalize(ab);vec2 q=P.xz-a;
  float d=abs(dot(q,vec2(-along.y,along.x)));
  float wide=mix(uFallWetB.x,uFallWetB.y,clamp(t,0.0,1.0));
  float n=texture2D(tNoise,vec2(dot(q,vec2(-along.y,along.x))*0.06,dot(q,along)*0.008)).g;
  float n2=texture2D(tNoise,P.xz*0.045+0.3).a;
  float e=d/wide+(n-0.5)*0.9+(n2-0.5)*0.3+max(t-1.0,-t)*6.0;
  float wet=(1.0-smoothstep(0.45,1.0,e))*uFallWetB.z;
  float moss=smoothstep(0.55,0.9,e)*(1.0-smoothstep(0.95,1.35,e))*smoothstep(0.42,0.62,n2)*uFallWetB.z;
  return vec2(wet,moss);
}
vec3 perturbH(vec3 sp,vec3 sn,float h,float sc){vec3 sx=dFdx(sp),sy=dFdy(sp);vec3 r1=cross(sy,sn),r2=cross(sn,sx);float det=dot(sx,r1);
  float dbs=dFdx(h)*sc,dbt=dFdy(h)*sc;vec3 gr=sign(det)*(dbs*r1+dbt*r2);return normalize(abs(det)*sn-gr);}
`;
// distance at which painted canopy takes over from real trees (trees are streamed out to TREE_RINGS km)
const TREE_RINGS=HQ?4:2;
const TERR_MAP=`
vec3 P=vWPos;vec3 Nw=normalize(vWNrm);float hh=P.y;float slope=1.0-Nw.y;float vd=length(vViewPosition);float far=smoothstep(120.0,800.0,vd);
vec4 mA=texture2D(tNoise,P.xz*0.00045),mB=texture2D(tNoise,P.xz*0.0029+0.5),mC=texture2D(tNoise,P.xz*0.0131+0.21);
float mac=mA.r,mac2=mB.g;
vec4 cGr=tex2(tGrass,P.xz,0.11),cFo=tex2(tForest,P.xz,0.09),cSa=tex2(tSand,P.xz,0.16),cPe=tex2(tPebble,P.xz,0.12),cSn=tex2(tSnow,P.xz,0.05),cCa=tex2(tCanopy,P.xz,0.012);
cGr.rgb*=vec3(1.40,1.48,1.25);
cFo.rgb=mix(cFo.rgb*1.5,cGr.rgb*vec3(0.50,0.70,0.52),0.5); // mossy understorey rather than bare soil
vec4 cRo=triRock(P,Nw,0.05)*0.6+triRock(P,Nw,0.17)*0.4;
float strata=sin(hh*0.10+P.x*0.021+P.z*0.013+mB.r*6.5+mA.g*9.0+mC.r*2.0)*0.5+0.5; // tilted, wandering rock bands
cRo.rgb*=mix(vec3(0.40,0.38,0.36),vec3(0.90,0.85,0.78),strata*0.25+mac2*0.45+mB.b*0.30)*mix(vec3(1.08,0.98,0.88),vec3(0.90,0.98,1.08),mA.b);
float sn=(mac2-0.5)*2.0;
float wFor=clamp(vSplat.r*1.3,0.0,1.0)*smoothstep(3.0,14.0,hh)*(1.0-smoothstep(420.0,520.0,hh));
vec4 c=mix(cGr,cFo,wFor);
c.rgb*=mix(0.80,1.20,vSplat.g);
c.rgb=mix(c.rgb,c.rgb*vec3(1.18,1.06,0.78),smoothstep(0.55,0.75,mac)*(1.0-wFor)*0.6);
c.rgb=mix(c.rgb,c.rgb*vec3(1.22,1.10,0.80),smoothstep(250.0,470.0,hh)*(1.0-wFor)*0.7); // paler alpine meadow
float canF=wFor*smoothstep(${(TREE_RINGS*1000-1300).toFixed(1)},${(TREE_RINGS*1000-200).toFixed(1)},vd)*(1.0-smoothstep(0.50,0.72,slope));
c=mix(c,cCa,canF);
float bTop=2.4+sn*1.5;float wBe=1.0-smoothstep(bTop-0.5,bTop+1.2,hh);
vec4 cBe=mix(cSa,cPe,smoothstep(0.40,0.60,mac+(cPe.a-0.5)*0.25));cBe.rgb*=1.12;
c=mix(c,cBe,wBe);
float wRo=clamp(smoothstep(0.34,0.62,slope+(mac2-0.5)*0.18+(mC.r-0.5)*0.10+(mB.r-0.5)*0.14)+smoothstep(560.0,680.0,hh+mac*120.0)*0.7,0.0,1.0);
float rbw=mix(0.15,0.38,far);float rb=smoothstep(0.5-rbw,0.5+rbw,wRo+(cRo.a-c.a)*0.35*(1.0-far*0.7));c=mix(c,cRo,rb);
float wSn=smoothstep(455.0,540.0,hh+(mac-0.5)*130.0+(mB.b-0.5)*80.0+(mC.g-0.5)*30.0)*(1.0-smoothstep(0.40,0.66,slope+(mC.b-0.5)*0.12));
float sb=smoothstep(0.3,0.7,wSn+(cSn.a-0.5)*0.4);c=mix(c,cSn,sb);
float wet=1.0-smoothstep(-0.2,0.9+sn*0.3,hh);c.rgb*=mix(1.0,0.48,wet);
float uw=clamp(-hh/10.0,0.0,1.0);c.rgb=mix(c.rgb,c.rgb*vec3(0.30,0.52,0.52),uw);
c.rgb*=mix(1.0,0.80,wFor*(1.0-rb)*(1.0-canF));
// broad light and dark breakup so distant slopes are not one flat colour
float relief=mB.r*0.62+mB.b*0.23+mC.r*0.15;
c.rgb*=mix(1.0,mix(0.74+0.52*relief,0.42+1.16*relief,rb),far*(1.0-sb*0.7));
vec2 fw=fallWet(P);
c.rgb=mix(c.rgb,c.rgb*vec3(0.62,0.95,0.42)*0.85,fw.y);
c.rgb*=mix(1.0,0.42,fw.x);
diffuseColor.rgb*=c.rgb;
float tHgt=c.a;float tRough=mix(mix(0.94,0.84,rb),0.6,sb);tRough=mix(tRough,0.30,wet*(1.0-uw));tRough=mix(tRough,0.4,fw.x);
float tBump=0.30*(1.0-smoothstep(120.0,1100.0,vd));
float tHgt2=relief*(10.0+30.0*rb);float tBump2=far*(1.0-sb*0.5)*(1.0-uw);
`;
// the nearest waterfall's wet rock (see fallWet above; js/core/landmark-view.js keeps it up to date)
const TERRAIN_FALL_WET={a:{value:new THREE.Vector4(0,0,0,1)},b:{value:new THREE.Vector4(1,1,0,0)}};
const terrainMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.9,metalness:0,envMapIntensity:0.5});
terrainMat.onBeforeCompile=sh=>{
  Object.assign(sh.uniforms,{tGrass:{value:TT.grass},tForest:{value:TT.forest},tRock:{value:TT.rock},tSand:{value:TT.sand},tPebble:{value:TT.pebble},tSnow:{value:TT.snow},tCanopy:{value:TT.canopy},tNoise:U.tNoise,uFallWetA:TERRAIN_FALL_WET.a,uFallWetB:TERRAIN_FALL_WET.b,uTime:U.uTime,uCloudShift:U.uCloudShift});
  sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 splat;varying vec3 vSplat;varying vec3 vWPos;varying vec3 vWNrm;')
    .replace('#include <fog_vertex>','#include <fog_vertex>\nvSplat=splat;vWPos=(modelMatrix*vec4(transformed,1.0)).xyz;vWNrm=normalize(mat3(modelMatrix)*objectNormal);');
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+TERR_PARS)
    .replace('#include <map_fragment>',TERR_MAP)
    .replace('#include <roughnessmap_fragment>','float roughnessFactor=tRough;')
    .replace('#include <normal_fragment_maps>','normal=perturbH(-vViewPosition,normal,tHgt,tBump);normal=perturbH(-vViewPosition,normal,tHgt2,tBump2);')
    .replace('#include <lights_fragment_end>','#include <lights_fragment_end>\n{float cs=cloudShadow(vWPos);reflectedLight.directDiffuse*=cs;reflectedLight.directSpecular*=cs;}');
};
terrainMat.customProgramCacheKey=()=>'terrain5';
prepMat(terrainMat);
