'use strict';
/* js/core/water.js: Terrain height map for water shading, the water surface and the sea floor. */
/* ---- terrain heightmap for water shading (depth, shore foam, wind shelter) ---- */
const CH={size:1000,radius:HQ?6:4};
const HM={n:(2*CH.radius+1)*64,cx:null,cz:null,ox:0,oz:0,dirty:false,t:0};
HM.data=new Uint8Array(HM.n*HM.n);
HM.tex=new THREE.DataTexture(HM.data,HM.n,HM.n,GL2?THREE.RedFormat:THREE.LuminanceFormat,THREE.UnsignedByteType);
HM.tex.magFilter=THREE.LinearFilter;HM.tex.minFilter=THREE.LinearFilter;HM.tex.wrapS=HM.tex.wrapT=THREE.ClampToEdgeWrapping;HM.tex.unpackAlignment=1;HM.tex.needsUpdate=true;

/* ---- water ---- */
function makeWaterGeometry(R,n){
  const pos=new Float32Array((n+1)*(n+1)*3);let p=0;
  const map=u=>Math.sign(u)*R*(0.010*Math.abs(u)+0.990*Math.pow(Math.abs(u),3.2));
  for(let j=0;j<=n;j++){const v=j/n*2-1;for(let i=0;i<=n;i++){const u=i/n*2-1;pos[p++]=map(u);pos[p++]=0;pos[p++]=map(v);}}
  const idx=[];for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1;idx.push(a,c,b,b,c,d);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setIndex(idx);return g;
}
const reflRT=POST?new THREE.WebGLRenderTarget(512,512,{type:THREE.HalfFloatType,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,generateMipmaps:false}):null;
const waterUniforms={
  uEnv:ENV_UNIFORM,tNoise:U.tNoise,uTime:U.uTime,uCloudShift:U.uCloudShift,
  uSeaTime:{value:0},uSwell:{value:SWELLS.map(s=>new THREE.Vector4(s[0],s[1],s[2],s[3]))},uSwellScale:{value:1},
  uSea:{value:new THREE.Vector4(1,0,0,0)},     // x chop, y whitecaps, z 1 when there is wind
  uSeaWind:{value:new THREE.Vector4(1,0,0,0)}, // xy unit vector the wind blows toward, zw how far it has carried the ripples (m)
  tNormal:{value:TT.waterN},tHeight:{value:HM.tex},uHM:{value:new THREE.Vector4(0,0,1,1)},
  tRefl:{value:reflRT?reflRT.texture:null},uReflOn:{value:POST?1:0},uTexMat:{value:new THREE.Matrix4()},
  // a landmark's water (js/core/landmark-view.js sets them): x, z, radius (m), strength 0..1 (0: none)
  uSilt:{value:new THREE.Vector4(0,0,1,0)},     // milky with rock flour, off a glacier's front
  uFallFoam:{value:new THREE.Vector4(0,0,1,0)}, // churned white, rings spreading, at a waterfall's foot
  uBrash:{value:new THREE.Vector4(0,0,1,0)}     // the smallest ice afloat, off a glacier's front
};

/* ---- sim.env.sea -> water uniforms ---- */
const RIPPLE_DRIFT_MPS=1.2;    // speed at which the wind carries the ripples along at chop 1
const RIPPLE_DRIFT_CHOP_MAX=2; // the drift does not get faster beyond this chop
// Copies sim.env.sea into the water uniforms. Allocates nothing. Once per drawn frame.
function applySea(sea,timeS){
  const chop=Math.max(finiteOr(sea.chop,1),0);
  const windLength=Math.hypot(sea.windDirX,sea.windDirZ);
  const windOn=windLength>1e-6&&windLength<Infinity;
  const wind=waterUniforms.uSeaWind.value;
  if(windOn){
    wind.x=sea.windDirX/windLength;
    wind.y=sea.windDirZ/windLength;
  }
  waterUniforms.uSea.value.set(chop,clamp(finiteOr(sea.whitecaps,0),0,1),windOn?1:0,0);
  waterUniforms.uSeaTime.value=timeS;
  waterUniforms.uSwellScale.value=sea.swellScale;
}
// Moves the ripples downwind by dt seconds of simulation time (once per simulation frame: Turbo speeds it up).
function driftSeaRipples(sea,dt){
  const windLength=Math.hypot(sea.windDirX,sea.windDirZ);
  if(!(windLength>1e-6&&windLength<Infinity))return;
  const chop=Math.max(finiteOr(sea.chop,1),0);
  const carried=RIPPLE_DRIFT_MPS*Math.min(chop,RIPPLE_DRIFT_CHOP_MAX)*dt;
  const wind=waterUniforms.uSeaWind.value;
  wind.z+=sea.windDirX/windLength*carried;
  wind.w+=sea.windDirZ/windLength*carried;
}

/* ---- water shader ---- */
// the four swell trains of waveHeight() in js/core/waves.js; SWELL_PHASE(s,i,p) is the phase of train i at p
const SWELL_GLSL=`
uniform float uSeaTime; uniform vec4 uSwell[4]; uniform float uSwellScale;
#define SWELL_PHASE(s,i,p) (s.z*dot(s.xy,p)-sqrt(9.81*s.z)*uSeaTime+float(i)*1.7)
`;
// the wind shelter rule of sim.env.shelterRule (js/api/env.js) in GLSL: one height-map probe per distance
const SHELTER_RULE=SIM.env.shelterRule;
const SHELTER_PROBES_GLSL=SHELTER_RULE.distancesM.map(d=>
  `  steepest=max(steepest,clamp(terrainHeightAt(p-SEA_WIND_DIR*${d.toFixed(1)}*stretch),0.0,${SHELTER_RULE.heightCapM.toFixed(1)})/${d.toFixed(1)});`
).join('\n');
const WATER_WIND_GLSL=`
// position in the wind's frame: x metres downwind, y metres across the wind
vec2 windFrame(vec2 p){
  vec2 w=SEA_WIND_DIR;
  return vec2(dot(p,w),dot(p,vec2(-w.y,w.x)));
}
// 0..1, about 0.5 on average: lanes that run with the wind, rougher and foamier than the water between them.
// They wander across the wind and come and go along it ("slow": a few hundred metres), so that from altitude
// they read as broken streaks rather than ruled lines.
float windLanes(vec2 q){
  vec2 slow=texture2D(tNoise,q*0.00045).rg;
  float across=q.y+(slow.r-0.5)*160.0;
  float contrast=mix(0.55,1.45,smoothstep(0.38,0.62,slow.g));
  float narrow=texture2D(tNoise,vec2(q.x*0.0005,across*0.0050)).a;
  ${HQ
    ?'float broad=texture2D(tNoise,vec2(q.x*0.00016,across*0.0013)).a;\n  return clamp(0.5+((narrow-0.5)*1.5+(broad-0.5)*1.1)*contrast,0.0,1.0);'
    :'return clamp(0.5+(narrow-0.5)*2.2*contrast,0.0,1.0);'}
}
// wind shelter 0..1 after sim.env.shelterRule: the steepest capped terrain height / distance ratio seen looking
// upwind. "stretch" (about 1) moves the probes a little from pixel to pixel so their distances do not show as bands.
float windShelter(vec2 p,float stretch){
  float steepest=0.0;
${SHELTER_PROBES_GLSL}
  return smoothstep(${SHELTER_RULE.ratioOpen.toFixed(5)},${SHELTER_RULE.ratioCalm.toFixed(5)},steepest);
}
// share of the surface under foam from breaking crests. Close by: single flecks with ragged edges and, from a fresh
// breeze on, thin streaks of foam blown along the lanes. Far away, where a cap is smaller than a pixel: a broken
// speckle of foam, drawn out along the wind and thicker in the lanes.
float whitecapCover(vec2 q,float amount,float lanes,float dist){
  vec2 carried=q-vec2(dot(SEA_RIPPLE_DRIFT,SEA_WIND_DIR)*1.6,0.0);
  float crests=texture2D(tNoise,vec2(carried.x*0.023,carried.y*0.0085)).b;
  float patches=texture2D(tNoise,carried*0.0031).r;
  vec2 fine=texture2D(tNoise,vec2(carried.x*0.030,carried.y*0.12)).ga;
  float field=crests*0.60+patches*0.22+lanes*0.14+clamp(vSw,-0.4,0.4)*0.10+(fine.x-0.5)*0.22;
  float edge=mix(0.72,0.60,amount);
  float flecks=smoothstep(edge,edge+0.04,field);
  float blown=smoothstep(0.45,1.0,amount)*smoothstep(0.55,0.70,lanes)*smoothstep(0.60,0.72,fine.y)*0.7;
  float speckle=texture2D(tNoise,vec2(carried.x*0.0010,carried.y*0.0040)).b;
  float distantFoam=amount*0.55*smoothstep(0.54,0.72,speckle*0.45+lanes*0.35+patches*0.25);
  float distant=smoothstep(250.0,900.0,dist);
  return smoothstep(0.0,0.12,amount)*mix(max(flecks,blown),distantFoam,distant);
}
`;
const waterMat=new THREE.ShaderMaterial({
  uniforms:waterUniforms,transparent:true,depthWrite:true,
  vertexShader:`#include <common>
#include <logdepthbuf_pars_vertex>
${SWELL_GLSL}
varying vec3 vWorld; varying float vSw;
float swellHeight(vec2 p){
  float h=0.0;
  for(int i=0;i<4;i++){
    vec4 s=uSwell[i];
    h+=s.w*sin(SWELL_PHASE(s,i,p));
  }
  return h*uSwellScale; // sim.env.sea.swellScale, the same factor waveHeight() uses
}
void main(){
  vec4 wp=modelMatrix*vec4(position,1.0);
  float fade=1.0-smoothstep(1500.0,4000.0,length(wp.xz-cameraPosition.xz));
  float h=swellHeight(wp.xz);
  wp.y+=h*fade; vWorld=wp.xyz; vSw=h;
  gl_Position=projectionMatrix*viewMatrix*wp;
#include <logdepthbuf_vertex>
}`,
  fragmentShader:`${FOG_GLSL}${CLOUD_GLSL}${SKY_GLSL}
#include <logdepthbuf_pars_fragment>
${SWELL_GLSL}
uniform vec4 uSea; uniform vec4 uSeaWind;
uniform sampler2D tNormal; uniform sampler2D tHeight; uniform vec4 uHM;
uniform sampler2D tRefl; uniform float uReflOn; uniform mat4 uTexMat;
uniform vec4 uSilt; uniform vec4 uFallFoam; uniform vec4 uBrash;
varying vec3 vWorld; varying float vSw;
#define SEA_CHOP uSea.x
#define SEA_WHITECAPS uSea.y
#define SEA_WIND_ON uSea.z
#define SEA_WIND_DIR uSeaWind.xy
#define SEA_RIPPLE_DRIFT uSeaWind.zw
#define ROUGH_WATER_DARKENING 0.3

// slope of the swell surface; "fade" flattens it far from the camera, as the vertex shader does
vec2 swellSlope(vec2 p,float fade){
  vec2 g=vec2(0.0);
  for(int i=0;i<4;i++){
    vec4 s=uSwell[i];
    g+=s.w*s.z*cos(SWELL_PHASE(s,i,p))*s.xy*fade;
  }
  return g*uSwellScale;
}
// slope of the small ripples: three scrolling layers of the normal texture, carried along by the wind
vec2 rippleSlope(vec2 p){
  vec2 q=p-SEA_RIPPLE_DRIFT;
  vec2 n1=texture2D(tNormal,q/19.0+vec2(uSeaTime*0.021,uSeaTime*0.009)).xy*2.0-1.0;
  vec2 n2=texture2D(tNormal,q/7.3+vec2(-uSeaTime*0.030,uSeaTime*0.026)).xy*2.0-1.0;
  vec2 n3=texture2D(tNormal,q/57.0+vec2(uSeaTime*0.006,-uSeaTime*0.011)).xy*2.0-1.0;
  return n1*0.45+n2*0.30+n3*0.55;
}
// terrain height (m) from the height map: -24 (deep water, also outside the map) .. 8 (anything higher)
float terrainHeightAt(vec2 p){
  vec2 uv=(p-uHM.xy)/uHM.z+0.5*uHM.w;
  float inside=step(0.0,uv.x)*step(uv.x,1.0)*step(0.0,uv.y)*step(uv.y,1.0);
  return mix(-24.0,texture2D(tHeight,uv).r*32.0-24.0,inside);
}
${WATER_WIND_GLSL}
// the sky as the water mirrors it where there is no rendered reflection
vec3 reflectedSky(vec3 d){
  return skyThroughFog(skyUnderCloudDeck(skyClear(d),d),vWorld,d);
}
// colour of the water itself: shallow to deep, darker under cloud, glowing where the sun shines through a swell
vec3 bodyColor(float absorb,float cs,vec3 V){
  vec3 deep=vec3(0.003,0.020,0.030),shal=vec3(0.020,0.120,0.105);
  vec3 body=mix(shal,deep,absorb)*(0.45+0.55*cs);
  vec2 sunAzimuth=normalize(ENV_SUN_DIR.xz+vec2(0.00001,0.0));
  float through=pow(max(dot(V.xz,-sunAzimuth),0.0),3.0)*clamp(vSw*2.0+0.5,0.0,1.0);
  body+=vec3(0.010,0.070,0.060)*through*cs*ENV_SUN_ABOVE;
  return body*ENV_LIGHT;
}
// the sun mirrored in the water: a broad glitter path on ripples (chop 1 and more), tightening to the sun's own
// image as the water falls calm; a closed cloud deck and fog thick enough to hide the sun put it out
vec3 sunGlitter(vec3 R,float cs,float chop,float fres){
  float rs=max(dot(R,ENV_SUN_DIR),0.0);
  float path=pow(rs,1100.0)*${POST?'90.0':'30.0'}+pow(rs,110.0)*0.9;
  // with a rendered reflection (High) the sun's image is already in it
  float image=${POST?'0.0':'(smoothstep(0.99950,0.99972,rs)*14.0+pow(rs,250.0)*0.7)*(0.15+0.85*fres)'};
  vec3 glitter=ENV_SUN_COLOR*cs*ENV_SUN_ABOVE*(1.0-ENV_OVERCAST)*mix(image,path,clamp(chop,0.0,1.0));
  if(ENV_SKY_FOG>0.0)glitter*=exp(-hazeOpticalDepth(vWorld,vWorld+ENV_SUN_DIR*${SKY_RADIUS_M.toFixed(1)},ENV_SKY_FOG));
  return glitter;
}
// 0..1: how milky the water is with a glacier's rock flour: a broad patch off its front, its edge drawn out in
// slow swirls, fading smoothly into the fjord's own water
float glacierSilt(vec2 p){
  if(uSilt.w<=0.0)return 0.0;
  float sw=texture2D(tNoise,p*0.0011+vec2(uSeaTime*0.0015,0.0)).r,sw2=texture2D(tNoise,p*0.0047-vec2(0.0,uSeaTime*0.003)).g;
  return uSilt.w*(1.0-smoothstep(0.3,1.0,length(p-uSilt.xy)/uSilt.z+(sw-0.5)*0.8+(sw2-0.5)*0.3));
}
// One scrap of ice in each cell of a grid cell metres wide (q: metres from the glacier's front), where there is
// one: an angular piece of its own size and turn, somewhere in its cell. x: 0..1 on it, y: its own shade.
vec2 brashScrap(vec2 q,float cell,float share){
  vec2 g=q/cell,id=floor(g);
  vec4 h=fract(sin(vec4(dot(id,vec2(12.9898,78.233)),dot(id,vec2(39.346,11.135)),dot(id,vec2(73.156,52.235)),dot(id,vec2(27.17,91.43))))*43758.5453);
  if(h.x>share)return vec2(0.0);
  float size=0.08+0.34*h.y*h.y,far=0.0;
  vec2 d=g-id-0.5-(h.zw-0.5)*(0.96-2.0*size);
  // four edges, each its own way round and its own distance out: no two pieces the same shape
  for(int i=0;i<4;i++){
    float k=float(i),turn=h.z*6.2832+k*1.5708+(fract(h.w*(k*7.0+3.0))-0.5)*1.2;
    far=max(far,dot(d,vec2(cos(turn),sin(turn)))/(0.5+0.6*fract(h.y*(k*5.0+2.0)+h.x*3.0)));
  }
  return vec2(1.0-smoothstep(size-0.04/cell,size,far),0.7+0.3*h.w);
}
// 0..1: ice afloat too small to be worth a mesh (the brash between the pieces that are one): angular scraps of
// three sizes, packed at the glacier's front, thinning outward in drifting lanes; y: its shade
vec2 brashIce(vec2 p){
  if(uBrash.w<=0.0)return vec2(0.0);
  vec2 q=p-uBrash.xy;float r=length(q)/uBrash.z;
  if(r>=1.25)return vec2(0.0);
  float lanes=texture2D(tNoise,p*0.0057+vec2(uSeaTime*0.0007,0.0)).r;
  float thick=1.0-smoothstep(0.05,1.0,r+(lanes-0.5)*0.75);
  vec2 a=brashScrap(q,3.1,thick*0.9),b=brashScrap(q*mat2(0.8,0.6,-0.6,0.8)+7.3,1.25,thick),c=brashScrap(q*mat2(0.6,-0.8,0.8,0.6)+3.1,0.52,thick*0.8);
  a=a.x>b.x?a:b;
  return (a.x>c.x?a:c)*vec2(uBrash.w,1.0);
}
// the water a waterfall lands in: x 0..1 white foam, yz the slope of the rings spreading from it
vec3 fallFoot(vec2 p){
  if(uFallFoam.w<=0.0)return vec3(0.0);
  vec2 o=p-uFallFoam.xy;float d=length(o),r=d/uFallFoam.z;
  if(r>=1.0)return vec3(0.0);
  float n=texture2D(tNoise,p*0.05+vec2(uSeaTime*0.03,-uSeaTime*0.02)).a;
  float n2=texture2D(tNoise,p*0.013-vec2(uSeaTime*0.01,0.0)).b;
  float near=1.0-smoothstep(0.0,1.0,r+(n2-0.5)*0.55);
  vec2 ripple=o/max(d,0.5)*sin(d*0.8-uSeaTime*3.0+n*3.0)*near*0.5;
  float foam=clamp(smoothstep(0.3,0.75,near*0.9+n*0.55-0.25)+near*near*0.5,0.0,1.0);
  return vec3(foam,ripple)*uFallFoam.w;
}
// foam where the water meets the shore: 0..1
float shoreFoam(vec2 p,float depth){
  float fn=texture2D(tNoise,p*0.045+vec2(uSeaTime*0.012,0.0)).b;
  float fn2=texture2D(tNoise,p*0.11-vec2(0.0,uSeaTime*0.02)).a;
  float band=sin(depth*5.0-uSeaTime*1.3+fn*6.0)*0.5+0.5;
  float foam=(1.0-smoothstep(0.0,1.8,depth))*smoothstep(0.40,0.62,fn*0.55+fn2*0.55+band*0.25);
  foam+=(1.0-smoothstep(0.0,0.35,depth))*0.6;
  return clamp(foam,0.0,1.0);
}
void main(){
#include <logdepthbuf_fragment>
  vec2 p=vWorld.xz;
  vec3 toCamera=cameraPosition-vWorld;
  float dist=length(toCamera);
  vec3 V=toCamera/dist;

  // wind: lanes along it, calm water in the lee of land
  vec2 windPos=windFrame(p);
  float lanes=0.5;
  float exposed=1.0;
  if(SEA_WIND_ON>0.5){
    lanes=windLanes(windPos);
    exposed=1.0-windShelter(p,0.7+0.6*lanes);
  }

  // surface normal: swell plus ripples
  float chop=SEA_CHOP*mix(${SHELTER_RULE.chopInLee.toFixed(3)},1.0,exposed)*(0.75+0.5*lanes);
  vec2 g=swellSlope(p,1.0-smoothstep(1500.0,4000.0,dist));
  vec2 nd=rippleSlope(p)*chop;
  vec3 foot=fallFoot(p);
  nd+=foot.yz;
  vec3 N=normalize(vec3(-g.x+nd.x*0.55,1.0,-g.y+nd.y*0.55));

  // what the surface mirrors
  float ndv=max(dot(N,V),0.0);
  float fres=0.02+0.98*pow(1.0-ndv,5.0);
  fres*=1.0-ROUGH_WATER_DARKENING*clamp(chop-1.0,0.0,1.0);
  vec3 R=reflect(-V,N);
  vec3 refl;
  if(uReflOn>0.0){ // uReflOn 0..1: the frame budget fades the mirrored scene out (adaptive-resolution.js)
    vec4 rc=uTexMat*vec4(vWorld.x,0.0,vWorld.z,1.0);
    vec2 ruv=clamp(rc.xy/rc.w+N.xz*0.045,0.001,0.999);
    refl=texture2D(tRefl,ruv).rgb;
    if(uReflOn<1.0)refl=mix(reflectedSky(normalize(vec3(R.x,abs(R.y)+0.02,R.z))),refl,uReflOn);
  } else {
    refl=reflectedSky(normalize(vec3(R.x,abs(R.y)+0.02,R.z)));
  }

  // the water itself, by depth
  float depth=max(vWorld.y-terrainHeightAt(p),0.0);
  float absorb=1.0-exp(-depth*0.20);
  float cs=cloudShadow(vec3(vWorld.x,0.0,vWorld.z));
  float silt=glacierSilt(p);
  // (rock flour: grey-green where it thins out, a paler grey-turquoise where it is thick, by the ice)
  vec3 body=mix(bodyColor(absorb,cs,V),mix(vec3(0.068,0.094,0.092),vec3(0.115,0.165,0.17),smoothstep(0.55,1.0,silt))*(0.45+0.55*cs)*ENV_LIGHT,silt*0.9);
  vec3 col=mix(body,refl,fres);
  col+=sunGlitter(R,cs,chop,fres);

  // foam: at the shore and, in wind, on breaking crests
  vec3 foamColor=vec3(0.80,0.85,0.88)*(0.40+0.60*cs)*ENV_LIGHT;
  float shoreF=shoreFoam(p,depth);
  col=mix(col,foamColor,shoreF*0.85);
  col=mix(col,foamColor,foot.x*0.9);
  vec2 scrap=brashIce(p);float brash=scrap.x;
  col=mix(col,vec3(0.71,0.77,0.81)*scrap.y*(0.42+0.58*cs)*ENV_LIGHT,brash);
  float caps=0.0;
  if(SEA_WHITECAPS>0.0){
    caps=whitecapCover(windPos,SEA_WHITECAPS*exposed*exposed,lanes,dist);
    col=mix(col,foamColor,caps);
  }

  float alpha=clamp(absorb*1.3+fres*0.8+shoreF+caps+silt+foot.x+brash,0.0,1.0);
  alpha=max(alpha,smoothstep(10.0,18.0,depth));
  float hz=hazeAmount(cameraPosition,vWorld);
  col=mix(col,hazeColor(-V),hz);
  alpha=mix(alpha,1.0,hz);
  gl_FragColor=vec4(col,alpha);
#include <tonemapping_fragment>
#include <encodings_fragment>
}`
});
const water=new THREE.Mesh(makeWaterGeometry(25000,isTouch?170:240),waterMat);
water.frustumCulled=false;water.renderOrder=1;water.layers.set(1);scene.add(water);
const seaFloor=new THREE.Mesh(new THREE.PlaneGeometry(60000,60000).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:new THREE.Color(0.006,0.025,0.03)}));
seaFloor.position.y=-69;seaFloor.layers.set(1);scene.add(seaFloor);
