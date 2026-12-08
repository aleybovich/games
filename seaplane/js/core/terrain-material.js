'use strict';
/* js/core/terrain-material.js: Terrain material: per-pixel splatting of the procedural textures. */
/* ---- terrain material: per-pixel splatting of procedural textures ---- */
// The cliff within the first of these (m) of a waterfall is the photo-scanned dark rock; beyond the second, the
// terrain's usual rock.
const FALL_ROCK_ZONE_M=[420,1100];
const TERR_PARS=`${FOG_GLSL}${CLOUD_GLSL}
uniform sampler2D tGrass,tForest,tRock,tSand,tPebble,tSnow,tCanopy;
varying vec3 vSplat;varying vec3 vWPos;varying vec3 vWNrm;
vec4 tex2(sampler2D t,vec2 p,float s){vec4 a=texture2D(t,p*s);vec4 b=texture2D(t,p*s*0.231+0.37);return mix(a,b,0.4);}
vec4 triRock(vec3 P,vec3 N,float s){vec3 w=pow(abs(N),vec3(4.0));w/=dot(w,vec3(1.0));
  return texture2D(tRock,P.zy*s)*w.x+texture2D(tRock,P.xz*s)*w.y+texture2D(tRock,P.xy*s)*w.z;}
// The photo-scanned rock (TT.rockPhoto, docs/ASSETS.md): r ice-polished gneiss, g dark cliff rock, b the cliff
// rock's height, a moraine gravel. Brightness only; the colour is given where it is used.
uniform sampler2D tRockPhoto;
vec4 triPhoto(vec3 P,vec3 N,float s){vec3 w=pow(abs(N),vec3(4.0));w/=dot(w,vec3(1.0));
  return texture2D(tRockPhoto,P.zy*s)*w.x+texture2D(tRockPhoto,P.xz*s)*w.y+texture2D(tRockPhoto,P.xy*s)*w.z;}
// the rock a waterfall wets (js/core/landmark-view.js sets the nearest one): darker and glossier along the fall, its
// edges ragged and streaked down the cliff, moss where the spray keeps it damp. A: foot x, z, top x, z;
// B: half width at the foot, at the top, strength (0: none near). Returns x wet, y moss (0..1), z how much the
// cliff about the fall is its dark, rugged rock (the photo's; 1 near the fall, fading out over the fjord wall).
uniform vec4 uFallWetA,uFallWetB;
vec3 fallWet(vec3 P){
  if(uFallWetB.z<=0.0)return vec3(0.0);
  vec2 a=uFallWetA.xy,ab=uFallWetA.zw-a;float t=dot(P.xz-a,ab)/max(dot(ab,ab),1.0);
  vec2 along=normalize(ab);vec2 q=P.xz-a;
  float d=abs(dot(q,vec2(-along.y,along.x)));
  float zone=(1.0-smoothstep(${FALL_ROCK_ZONE_M[0].toFixed(1)},${FALL_ROCK_ZONE_M[1].toFixed(1)},length(q-ab*clamp(t,0.0,1.0))))*uFallWetB.z;
  if(t<-0.15||t>1.08)return vec3(0.0,0.0,zone);
  float wide=mix(uFallWetB.x,uFallWetB.y,clamp(t,0.0,1.0));
  float n=texture2D(tNoise,vec2(dot(q,vec2(-along.y,along.x))*0.06,dot(q,along)*0.008)).g;
  float n2=texture2D(tNoise,P.xz*0.045+0.3).a;
  float e=d/wide+(n-0.5)*0.9+(n2-0.5)*0.3+max(t-1.0,-t)*6.0;
  // no band: the wet fades out over a long way, in streaks down the cliff; moss only in patches where it is damp
  float wet=(1.0-smoothstep(0.15,1.3,e))*uFallWetB.z;
  float moss=smoothstep(0.55,0.9,e)*(1.0-smoothstep(1.0,1.5,e))*smoothstep(0.5,0.7,n2)*smoothstep(0.45,0.62,texture2D(tNoise,P.xz*0.007+0.6).r)*uFallWetB.z*0.6;
  return vec3(wet,moss,zone);
}
// the ground a glacier has scraped bare (js/core/landmark-view.js sets the nearest one): ice-polished rock and till,
// nothing growing, from the ice out to a ragged trim line on the valley's walls. uIceLine: six points down the
// flow line from the snout up (x, z, the ice's half width there, the height of its surface); uIceTrim: strength
// (0: none near), how far above the ice's surface the trim line runs (m), how far out from the ice's edge (m).
// Returns x: 0..1 bare ground; y: 0..1 the snowfield that feeds the ice, a fan of old snow from the tongue's upper
// end up the valley to the mountain's own snow; z: 0..1 how near the ice's edge (till and rubble lie there).
uniform vec4 uIceLine[6];uniform vec4 uIceTrim;
vec3 iceTrim(vec3 P){
  if(uIceTrim.x<=0.0)return vec3(0.0);
  float e=1e9,edge=1e9;
  for(int i=0;i<5;i++){
    vec4 a=uIceLine[i],b=uIceLine[i+1];vec2 ab=b.xy-a.xy;
    float t=clamp(dot(P.xz-a.xy,ab)/max(dot(ab,ab),1.0),0.0,1.0);
    float out_=length(P.xz-a.xy-ab*t)-mix(a.z,b.z,t);
    e=min(e,max(out_/uIceTrim.z,(P.y-mix(a.w,b.w,t))/uIceTrim.y));
    edge=min(edge,out_);
  }
  vec2 up=normalize(uIceLine[5].xy-uIceLine[4].xy),q=P.xz-uIceLine[5].xy;float along=dot(q,up);
  if(e>1.6&&(along<-80.0||along>900.0))return vec3(0.0);
  float n=texture2D(tNoise,P.xz*0.011).g,n2=texture2D(tNoise,P.xz*0.05+0.4).a,rag=(n-0.5)*0.5+(n2-0.5)*0.16;
  float side=abs(dot(q,vec2(-up.y,up.x)))/(uIceLine[5].z*0.8+max(along,0.0)*0.55);
  float neve=smoothstep(-70.0,30.0,along+rag*60.0)*(1.0-smoothstep(650.0,900.0,along))*(1.0-smoothstep(0.7,1.15,side+rag));
  return vec3((1.0-smoothstep(0.72,1.08,e+rag))*(1.0-neve),neve,1.0-smoothstep(4.0,34.0,edge+rag*30.0))*uIceTrim.x;
}
#ifdef USE_ICE
${ICE_GLSL}
varying vec4 vIce;varying vec4 vFlow;
#endif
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
// about a waterfall and a glacier the rock is the photographs' (zones set by js/core/landmark-view.js)
vec3 fw=fallWet(P);vec3 ice=iceTrim(P);float trim=ice.x;
float pHgt=0.0,ledge=0.0,pRag=0.0,fallDamp=0.0;vec3 gravelP=vec3(0.2);
if(uFallWetB.z>0.0||uIceTrim.x>0.0){
  // (read a little out of place, differently from place to place: the photograph's repeat does not show as a grid)
  vec3 Pk=P+(mB.rgb-0.5)*16.0+(mA.gbr-0.5)*70.0;
  vec4 pkA=triPhoto(Pk*vec3(1.0,0.5,1.0),Nw,0.019),pkB=triPhoto(P+(mC.rgb-0.5)*3.0,Nw,0.083);
  // (from far off the small repeat would show as a lattice of its darkest spots: it goes to its mean, the cliff's
  // own noise takes over)
  pkB=mix(pkB,vec4(0.42+0.3*mC.a,0.30+0.3*mC.r,0.5,0.45),smoothstep(70.0,300.0,vd)*0.85);
  vec4 pk=pkA*0.55+pkB*0.45;
  vec3 tint=mix(vec3(1.06,0.99,0.92),vec3(0.92,0.99,1.07),mA.b)*(0.72+0.5*mac2);
  // a fjord wall: dark, damp, jointed rock; grass on its benches, moss where it is not sheer
  float seep=smoothstep(0.48,0.75,texture2D(tNoise,vec2(dot(P.xz,vec2(0.023,0.031)),hh*0.0038)).r);
  // (its shapes are a cliff's own blocks and joints, at two sizes, the larger drawn out down the face)
  // (the photograph is of a pale cliff: its tones are stretched and laid on a dark rock)
  float cliffTone=smoothstep(0.22,0.95,pkB.r*0.35+pkA.r*0.65);
  vec3 cliff=mix(vec3(0.010,0.010,0.012),vec3(0.082,0.077,0.068),cliffTone*cliffTone)*tint*(0.86+0.24*strata)*mix(1.0,0.5,seep*smoothstep(0.3,0.6,slope));
  // (the steep wall is dark; rock that crops out of a grassy slope keeps its weathered grey)
  float sheer=fw.z*smoothstep(0.26,0.56,slope);
  cRo.rgb=mix(cRo.rgb,cliff,sheer);
  // moss: on rock that is not sheer, and in patches drawn out down the walls where water seeps
  float mossy=smoothstep(0.42,0.66,texture2D(tNoise,P.xz*0.019+0.7).b*0.6+mC.g*0.4)*(1.0-smoothstep(0.3,0.72,slope));
  mossy=fw.z*max(mossy,smoothstep(0.56,0.8,texture2D(tNoise,vec2(dot(P.xz,vec2(0.031,-0.027)),hh*0.0085)).a*0.75+mC.g*0.25)*0.7);
  cRo.rgb=mix(cRo.rgb,vec3(0.050,0.082,0.022)*(0.55+0.9*pkB.r),mossy*0.85);
  fallDamp=sheer*(0.35+0.65*seep);
  pHgt=(pkB.r*0.3+pkA.r*0.7)*fw.z;pRag=(pkB.r-0.5)*fw.z;
  ledge=smoothstep(0.50,0.64,texture2D(tNoise,vec2(dot(P.xz,vec2(0.0031,0.0027)),hh*0.019)).g*0.7+mC.b*0.3)*fw.z*(1.0-fw.x);
  // a glacier's valley: grey rock the ice has ground smooth, jointed, stained in streaks down its walls
  vec4 pkBig=triPhoto(P,Nw,0.0052);
  float stain=texture2D(tNoise,vec2(P.x*0.037+P.z*0.023,hh*0.0045)).g;
  vec3 polished=mix(vec3(0.03,0.031,0.034),vec3(0.31,0.31,0.305),pk.r*sqrt(pk.r))*tint;
  polished*=(0.68+0.55*pkBig.r)*mix(1.0,0.72,smoothstep(0.45,0.8,stain*0.7+pkBig.g*0.3)*smoothstep(0.2,0.5,slope));
  gravelP=mix(vec3(0.085,0.08,0.075),vec3(0.40,0.385,0.36),pk.a)*tint;
  cRo.rgb=mix(cRo.rgb,polished,trim);
  cRo.a=mix(cRo.a,pk.r,trim);
}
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
// (about a waterfall the cliff has benches of its own, js/core/waterfall-model.js: grass on their tops, rock on their walls)
float wRo=clamp(smoothstep(0.34,0.62,slope+(mac2-0.5)*0.18+(mC.r-0.5)*0.10+(mB.r-0.5)*0.14+pRag*0.12)+smoothstep(560.0,680.0,hh+mac*120.0)*0.7,0.0,1.0);
wRo=clamp(wRo-ledge*(1.0-smoothstep(0.60,0.84,slope))*0.75,0.0,1.0);
wRo=max(wRo,smoothstep(0.4,0.75,fw.x)); // nothing grows where the fall's water runs
float rbw=mix(0.15,0.38,far);float rb=smoothstep(0.5-rbw,0.5+rbw,wRo+(cRo.a-c.a)*0.35*(1.0-far*0.7));c=mix(c,cRo,rb);
float wSn=smoothstep(455.0,540.0,hh+(mac-0.5)*130.0+(mB.b-0.5)*80.0+(mC.g-0.5)*30.0+ice.y*260.0)*(1.0-smoothstep(0.40+0.2*ice.y,0.66+0.2*ice.y,slope+(mC.b-0.5)*0.12));
float sb=smoothstep(0.3,0.7,wSn+(cSn.a-0.5)*0.4);c=mix(c,cSn,sb);
if(trim>0.0){float scree=smoothstep(0.50,0.68,mC.g*0.6+ice.z*0.55+(cPe.a-0.5)*0.3)*(1.0-smoothstep(0.35,0.62,slope));
  c=mix(c,vec4(mix(cRo.rgb,gravelP,scree),cRo.a),trim);wFor*=1.0-trim;rb=max(rb,trim);}
wFor*=1.0-ice.y;
float wet=1.0-smoothstep(-0.2,0.9+sn*0.3,hh);c.rgb*=mix(1.0,0.48,wet);
float uw=clamp(-hh/10.0,0.0,1.0);c.rgb=mix(c.rgb,c.rgb*vec3(0.30,0.52,0.52),uw);
c.rgb*=mix(1.0,0.80,wFor*(1.0-rb)*(1.0-canF));
// broad light and dark breakup so distant slopes are not one flat colour
float relief=mB.r*0.62+mB.b*0.23+mC.r*0.15;
c.rgb*=mix(1.0,mix(0.74+0.52*relief,0.42+1.16*relief,rb),far*(1.0-sb*0.7));
c.rgb=mix(c.rgb,c.rgb*vec3(0.62,0.95,0.42)*0.85,fw.y);
c.rgb*=mix(1.0,0.32,fw.x);
diffuseColor.rgb*=c.rgb;
float tHgt=c.a;float tRough=mix(mix(0.94,0.84,rb),0.6,sb);tRough=mix(tRough,0.30,wet*(1.0-uw));tRough=mix(tRough,0.7,fallDamp*rb);tRough=mix(tRough,0.5,fw.x);
float tBump=0.30*(1.0-smoothstep(120.0,1100.0,vd));
// the cliff about a waterfall: the photo rock's own relief, deep
tHgt=mix(tHgt,pHgt/max(fw.z,0.001),fw.z*rb);tBump=mix(tBump,mix(0.6,0.25,max(fw.x,fallDamp))*(1.0-smoothstep(300.0,2400.0,vd)),fw.z*rb);
float tHgt2=relief*(10.0+30.0*rb);float tBump2=far*(1.0-sb*0.5)*(1.0-uw);
#ifdef USE_ICE
// the glacier: ice lies on this ground (js/core/ice-shader.js); its edge ragged against the rock
float iceM=smoothstep(0.30,0.56,vIce.x+(mC.g-0.5)*0.25*step(0.001,vIce.x));
iceLook(P,Nw,vIce,vFlow);
diffuseColor.rgb=mix(diffuseColor.rgb,iceAlb,iceM);
tRough=mix(tRough,iceRough,iceM);tBump*=1.0-iceM;tBump2*=1.0-iceM;
float iceBump=iceM*(1.0-smoothstep(500.0,2600.0,vd));
#endif
`;
// the nearest waterfall's wet rock (see fallWet above; js/core/landmark-view.js keeps it up to date)
// the ground the nearest glacier has scraped bare (see iceTrim above; js/core/landmark-view.js keeps it up to date)
const TERRAIN_ICE_TRIM={line:{value:[0,1,2,3,4,5].map(()=>new THREE.Vector4(0,0,1,0))},trim:{value:new THREE.Vector4(0,80,130,0)}};
const TERRAIN_FALL_WET={a:{value:new THREE.Vector4(0,0,0,1)},b:{value:new THREE.Vector4(1,1,0,0)}};
// The terrain's material. withIce: the one for a chunk a glacier lies on (and nothing else): the same shader with
// the layer of ice of js/core/ice-shader.js, read from two more attributes of the chunk's mesh (ice, flow).
function makeTerrainMaterial(withIce){
  const material=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.9,metalness:0,envMapIntensity:0.5});
  if(withIce)material.defines.USE_ICE='';
  material.onBeforeCompile=sh=>{
    Object.assign(sh.uniforms,{tGrass:{value:TT.grass},tForest:{value:TT.forest},tRock:{value:TT.rock},tSand:{value:TT.sand},tPebble:{value:TT.pebble},tSnow:{value:TT.snow},tCanopy:{value:TT.canopy},tNoise:U.tNoise,
      tRockPhoto:{value:TT.rockPhoto},uFallWetA:TERRAIN_FALL_WET.a,uFallWetB:TERRAIN_FALL_WET.b,uIceLine:TERRAIN_ICE_TRIM.line,uIceTrim:TERRAIN_ICE_TRIM.trim,uTime:U.uTime,uCloudShift:U.uCloudShift});
    if(withIce)sh.uniforms.tGlacier={value:TT.glacier};
    sh.vertexShader=sh.vertexShader.replace('#include <common>',`#include <common>
attribute vec3 splat;varying vec3 vSplat;varying vec3 vWPos;varying vec3 vWNrm;
#ifdef USE_ICE
attribute vec4 ice;attribute vec4 flow;varying vec4 vIce;varying vec4 vFlow;
#endif`)
      .replace('#include <fog_vertex>',`#include <fog_vertex>
vSplat=splat;vWPos=(modelMatrix*vec4(transformed,1.0)).xyz;vWNrm=normalize(mat3(modelMatrix)*objectNormal);
#ifdef USE_ICE
vIce=ice;vFlow=flow;
#endif`);
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+TERR_PARS)
      .replace('#include <map_fragment>',TERR_MAP)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=tRough;')
      .replace('#include <normal_fragment_maps>',`normal=perturbH(-vViewPosition,normal,tHgt,tBump);normal=perturbH(-vViewPosition,normal,tHgt2,tBump2);
#ifdef USE_ICE
normal=perturbH(-vViewPosition,normal,iceHgt,iceBump);
#endif`)
      .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
{float cs=cloudShadow(vWPos);reflectedLight.directDiffuse*=cs;reflectedLight.directSpecular*=cs;
#ifdef USE_ICE
${ICE_LIGHT_GLSL}
#endif
}`);
  };
  material.customProgramCacheKey=()=>withIce?'terrain9-ice':'terrain9';
  prepMat(material);
  return material;
}
const terrainMat=makeTerrainMaterial(false),terrainIceMat=makeTerrainMaterial(true);
