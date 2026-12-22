'use strict';
/* js/core/water.js: Terrain height map for water shading, the water surface and the sea floor. */
/* ---- terrain heightmap for water shading (depth, shore foam, wind shelter) ---- */
const CH={size:1000,radius:HQ?6:4};
const HM={n:(2*CH.radius+1)*64,cx:null,cz:null,ox:0,oz:0}; // sync: when it goes to the GPU (js/core/chunks.js)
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
  // the aircraft's own reflection where the mirrored scene is not drawn (js/core/aircraft-reflection.js): 0..1
  tAirRefl:{value:null},uAirRefl:{value:0},
  // the aircraft's sharp shadow (js/core/water-shadow.js): its texture, world -> texture, and
  // x blur mip level, y strength (0: none), z tap offset (texture units), w 1 while the texture holds this frame's aircraft
  tAirShadow:{value:null},uAirShadowMat:{value:new THREE.Matrix4()},uAirShadow:{value:new THREE.Vector4()},
  // the aircraft in the scene's sun shadow, which the sharp shadow replaces on the water: xyz its centre, w its radius
  // and a spare (m); the light's direction and the radius of the cylinder along it in which the aircraft is let off
  uAirCentre:{value:new THREE.Vector4(0,-1e6,0,0)},uAirLight:{value:new THREE.Vector4(0,1,0,0)},
  // per shadow map: x depth units per metre, y the dilation's mip level, z depth bias, w 1 to let the aircraft off
  uAirCsm:{value:Array.from({length:csm?csm.lights.length:1},()=>new THREE.Vector4())},
  // per shadow map: the view depths (m) it serves, as the cascades split the view for everything else (Fast: all)
  uShadowSplit:{value:Array.from({length:csm?csm.lights.length:1},()=>new THREE.Vector2(0,1e9))},
  // how much of the water body's own light a sun shadow takes away (water-shadow-model.js waterShadeDepth)
  uShadeDepth:{value:0},
  // the land takes the aircraft's shadow from its sharp map too (landTakesAircraftShadow): x the sun shadow maps'
  // depth units per metre, y the dilation's mip level, z 1 to let the aircraft off in the maps
  uAirLand:{value:new THREE.Vector4()},
};
// The sun's shadow maps (the cascades on High, the one map on Fast) reach the water through the light uniforms.
Object.assign(waterUniforms,THREE.UniformsUtils.clone(THREE.UniformsLib.lights));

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
/* The sun's shadows on the water. On real water a shadow takes away what the sun itself lights: its glitter, and the
   light the water body scatters back up (more in turbid, green water, little in clear deep water). What the surface
   mirrors (the sky, the shore, the aircraft) stays: a shadow is a darker, duller patch, never black.
   Two sources. The scene's sun shadow maps (the cascades on High, the one map on Fast) bring the shadows of docks,
   cliffs, trees and boats. The aircraft is in them too, but a cascade's texels are half a metre and more: its shadow
   there is a blurred blob. The water takes the aircraft's shadow from its own small map instead (water-shadow.js),
   sharp close to the water and as soft as the sun makes it higher up, and lets the aircraft off in the scene's maps:
   a texel that holds something at the aircraft's depth along the light, close to the aircraft's silhouette, is the
   aircraft. */
// The aircraft's own sharp shadow map, read by the water and the land alike.
const AIR_SHADOW_GLSL=`
uniform sampler2D tAirShadow; uniform mat4 uAirShadowMat; uniform vec4 uAirShadow; uniform vec4 uAirCentre; uniform vec4 uAirLight;
float airShadowLod(vec2 uv,float lod){
#if __VERSION__>=300||defined(TEXTURE_LOD_EXT)
  return texture2DLodEXT(tAirShadow,uv,lod).r;
#else
  return texture2D(tAirShadow,uv).r;
#endif
}
// 0..1 share of the sun hidden by the aircraft: four taps around the point, at the mip level of its penumbra
float aircraftShadow(vec2 uv){
  if(uAirShadow.y<=0.0||any(lessThan(uv,vec2(0.0)))||any(greaterThan(uv,vec2(1.0))))return 0.0;
  float lod=uAirShadow.x,r=uAirShadow.z;
  float s=airShadowLod(uv+vec2(r,r*0.4),lod)+airShadowLod(uv+vec2(-r*0.4,r),lod)
         +airShadowLod(uv+vec2(-r,-r*0.4),lod)+airShadowLod(uv+vec2(r*0.4,-r),lod);
  return s*0.25*uAirShadow.y;
}
// whether the aircraft lies along the light from this point: within a cylinder round it, and where its own square is
// drawn, within the dilation of its silhouette (the mip level of uAirCsm[i].y)
float nearAircraft(vec3 wp,vec2 uv,float lod){
  vec3 d=wp-uAirCentre.xyz;
  vec3 across=d-uAirLight.xyz*dot(d,uAirLight.xyz);
  if(dot(across,across)>uAirLight.w*uAirLight.w)return 0.0;
  if(uAirShadow.w<=0.0)return 1.0;
  if(any(lessThan(uv,vec2(0.0)))||any(greaterThan(uv,vec2(1.0))))return 0.0;
  return step(0.002,airShadowLod(uv,lod));
}
`;
const WATER_SHADOW_GLSL=`
#include <packing>
uniform float uShadeDepth;
${AIR_SHADOW_GLSL}
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
struct DirectionalLightShadow { float shadowBias; float shadowNormalBias; float shadowRadius; vec2 shadowMapSize; };
uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
uniform vec4 uAirCsm[ NUM_DIR_LIGHT_SHADOWS ];
uniform vec2 uShadowSplit[ NUM_DIR_LIGHT_SHADOWS ];
// one texel of a sun shadow map: 1 when something nearer the sun than the water is there, unless it is the aircraft
float sceneTap(sampler2D map,vec2 uv,float z,vec2 airSlab,float nearAir){
  float d=unpackRGBAToDepth(texture2D(map,uv));
  float isAir=nearAir*step(airSlab.x,d)*step(d,airSlab.y);
  return step(d,z)*(1.0-isAir);
}
// bilinear filtering of four texels' answers: a soft edge one texel wide
float sceneShadowIn(sampler2D map,vec2 size,vec3 c,vec2 airSlab,float nearAir){
  vec2 t=c.xy*size-0.5,f=fract(t),b=(floor(t)+0.5)/size,dx=vec2(1.0/size.x,0.0),dy=vec2(0.0,1.0/size.y);
  float a=sceneTap(map,b,c.z,airSlab,nearAir),e=sceneTap(map,b+dx,c.z,airSlab,nearAir);
  float g=sceneTap(map,b+dy,c.z,airSlab,nearAir),h=sceneTap(map,b+dx+dy,c.z,airSlab,nearAir);
  return mix(mix(a,e,f.x),mix(g,h,f.x),f.y);
}
// 0..1 share of the sun hidden by the scene, from the map that serves the point's view depth (the cascade the land
// and everything else read there, so their shadows meet the water's at the shore)
float sceneShadow(vec3 wp,vec2 airUv){
  float shadow=0.0;
  bool found=false;
  float viewDepth=-(viewMatrix*vec4(wp,1.0)).z;
  vec4 sc;vec4 ac;vec2 slab;float zc;
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
    if(!found&&viewDepth>=uShadowSplit[ i ].x&&viewDepth<uShadowSplit[ i ].y){
      found=true;
      sc=directionalShadowMatrix[ i ]*vec4(wp,1.0);
      if(all(greaterThan(sc.xyz,vec3(0.0)))&&all(lessThan(sc.xyz,vec3(1.0)))){
        ac=uAirCsm[ i ];
        zc=(directionalShadowMatrix[ i ]*vec4(uAirCentre.xyz,1.0)).z;
        slab=vec2(zc-uAirCentre.w*ac.x,zc+uAirCentre.w*ac.x);
        float near=ac.w*nearAircraft(wp,airUv,ac.y);
        shadow=sceneShadowIn(directionalShadowMap[ i ],directionalLightShadows[ i ].shadowMapSize,vec3(sc.xy,sc.z-ac.z),slab,near);
      }
    }
  }
  #pragma unroll_loop_end
  return shadow;
}
#else
float sceneShadow(vec3 wp,vec2 airUv){return 0.0;}
#endif
// 0 in full sun .. 1 in full shadow
float sunShadow(vec3 wp){
  vec2 airUv=(uAirShadowMat*vec4(wp,1.0)).xy;
  return max(sceneShadow(wp,airUv),aircraftShadow(airUv));
}
`;
/* The land takes the aircraft's shadow from the same sharp map (terrain-material.js), so that the shadow stays the
   same where it crosses the shore. The sun's shadow maps hold the aircraft too, as their soft texels: every depth test
   of a land point (texture2DCompare, through which the built-in soft filter takes all its taps) lets off a depth that
   lies within the aircraft's slab along the light, close to its silhouette, as the water does (sceneTap). Then the
   sun's direct light on the land is taken by the sharp shadow, on the far side of the aircraft from the sun only. */
const LAND_AIR_SHADOW_GLSL=`${AIR_SHADOW_GLSL}
uniform vec4 uAirLand;
float airLandNear; float airLandLo; float airLandHi; // the let-off of this fragment (aircraftOnLand), read by every tap
void aircraftOnLand(vec3 wp){
  vec2 uv=(uAirShadowMat*vec4(wp,1.0)).xy;
  airLandNear=uAirLand.z*nearAircraft(wp,uv,uAirLand.y);
  float along=dot(uAirCentre.xyz-wp,uAirLight.xyz); // how much nearer the sun the aircraft is (m)
  airLandLo=(along+uAirCentre.w)*uAirLand.x; airLandHi=(along-uAirCentre.w)*uAirLand.x;
}
// 0..1 share of the sun the aircraft hides at a land point (none on the sun's side of it)
float aircraftShadowOnLand(vec3 wp){
  if(dot(uAirCentre.xyz-wp,uAirLight.xyz)<=0.0)return 0.0;
  return aircraftShadow((uAirShadowMat*vec4(wp,1.0)).xy);
}
`;
const LAND_SHADOW_COMPARE='return step( compare, unpackRGBAToDepth( texture2D( depths, uv ) ) );';
// Patches a built-in material's shader (its onBeforeCompile) so that it takes the aircraft's sharp shadow; `wp` is the
// GLSL expression of the fragment's world position. Returns the shader.
function landTakesAircraftShadow(sh,wp){
  const chunk=THREE.ShaderChunk.shadowmap_pars_fragment;
  if(!chunk.includes(LAND_SHADOW_COMPARE))throw new Error('landTakesAircraftShadow: the shadow chunk has changed');
  Object.assign(sh.uniforms,{tAirShadow:waterUniforms.tAirShadow,uAirShadowMat:waterUniforms.uAirShadowMat,
    uAirShadow:waterUniforms.uAirShadow,uAirCentre:waterUniforms.uAirCentre,uAirLight:waterUniforms.uAirLight,
    uAirLand:waterUniforms.uAirLand});
  sh.fragmentShader=sh.fragmentShader
    .replace('#include <shadowmap_pars_fragment>',LAND_AIR_SHADOW_GLSL+chunk.replace(LAND_SHADOW_COMPARE,
      'float d=unpackRGBAToDepth( texture2D( depths, uv ) );\n'+
      '\t\treturn max( step( compare, d ), airLandNear*step( compare-airLandLo, d )*step( d, compare-airLandHi ) );'))
    .replace('#include <lights_fragment_begin>','aircraftOnLand('+wp+');\n#include <lights_fragment_begin>')
    .replace('#include <lights_fragment_end>','#include <lights_fragment_end>\n{float airLit=1.0-aircraftShadowOnLand('+wp+');'+
      'reflectedLight.directDiffuse*=airLit;reflectedLight.directSpecular*=airLit;}');
  return sh;
}
const waterMat=new THREE.ShaderMaterial({
  uniforms:waterUniforms,transparent:true,depthWrite:true,lights:true,extensions:{shaderTextureLOD:true},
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
uniform sampler2D tAirRefl; uniform float uAirRefl;
${POST?'':`// the light the screen's tone curve turns into "shown" (a few Newton steps, channel by channel; Fast)
vec3 untoneMap(vec3 shown){
#if defined( TONE_MAPPING )
  vec3 x=shown;
  for(int i=0;i<4;i++){
    vec3 t=toneMapping(x),slope=(toneMapping(x*1.02+0.001)-t)/(x*0.02+0.001);
    x=max(x+(shown-t)/max(slope,vec3(0.05)),0.0);
  }
  return x;
#else
  return shown;
#endif
}
`}
varying vec3 vWorld; varying float vSw;
${WATER_SHADOW_GLSL}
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
// (shade: 0..1 in a cast shadow, which takes the sun's direct share of the light inside the water away)
vec3 bodyColor(float absorb,float cs,float shade,vec3 V){
  vec3 deep=vec3(0.003,0.020,0.030),shal=vec3(0.020,0.120,0.105);
  vec3 body=mix(shal,deep,absorb)*(0.45+0.55*cs)*(1.0-uShadeDepth*cs*shade);
  cs*=1.0-shade;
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
  vec3 N=normalize(vec3(-g.x+nd.x*0.55,1.0,-g.y+nd.y*0.55));

  // what the surface mirrors
  float ndv=max(dot(N,V),0.0);
  float fres=0.02+0.98*pow(1.0-ndv,5.0);
  fres*=1.0-ROUGH_WATER_DARKENING*clamp(chop-1.0,0.0,1.0);
  vec3 R=reflect(-V,N);
  vec3 refl;
  // where the mirror image of a point of the water lies in the reflection textures, the ripples breaking it up
  vec4 rc=uTexMat*vec4(vWorld.x,0.0,vWorld.z,1.0);
  vec2 ruv=clamp(rc.xy/rc.w+N.xz*0.045,0.001,0.999);
  if(uReflOn>0.0){ // uReflOn 0..1: the frame budget fades the mirrored scene out (adaptive-resolution.js)
    refl=texture2D(tRefl,ruv).rgb;
    if(uReflOn<1.0)refl=mix(reflectedSky(normalize(vec3(R.x,abs(R.y)+0.02,R.z))),refl,uReflOn);
  } else {
    refl=reflectedSky(normalize(vec3(R.x,abs(R.y)+0.02,R.z)));
  }
  vec4 airRefl=uAirRefl>0.0?texture2D(tAirRefl,ruv)*uAirRefl:vec4(0.0);
${POST?`  refl=refl*(1.0-airRefl.a)+airRefl.rgb; // the aircraft's own mirror image (premultiplied, linear)
`:''}
  // the water itself, by depth; "lit": the share of the sun's direct light that reaches it (clouds, shadows)
  float depth=max(vWorld.y-terrainHeightAt(p),0.0);
  float absorb=1.0-exp(-depth*0.20);
  float cs=cloudShadow(vec3(vWorld.x,0.0,vWorld.z));
  float shade=sunShadow(vWorld);
  float lit=cs*(1.0-shade);
  vec3 col=mix(bodyColor(absorb,cs,shade,V),refl,fres);
  col+=sunGlitter(R,lit,chop,fres);

  // foam: at the shore and, in wind, on breaking crests
  vec3 foamColor=vec3(0.80,0.85,0.88)*(0.40+0.60*lit)*ENV_LIGHT;
  float shoreF=shoreFoam(p,depth);
  col=mix(col,foamColor,shoreF*0.85);
  float caps=0.0;
  if(SEA_WHITECAPS>0.0){
    caps=whitecapCover(windPos,SEA_WHITECAPS*exposed*exposed,lanes,dist);
    col=mix(col,foamColor,caps);
  }

  float alpha=clamp(absorb*1.3+fres*0.8+shoreF+caps,0.0,1.0);
  alpha=max(alpha,smoothstep(10.0,18.0,depth));
  float hz=hazeAmount(cameraPosition,vWorld);
  col=mix(col,hazeColor(-V),hz);
  alpha=mix(alpha,1.0,hz);
${POST?'':`  // Fast: the aircraft's mirror image (drawn as the screen shows it: tone-mapped, sRGB) takes the place of the sky the
  // surface mirrors, as on High, once it is light again (untoneMap); the haze in front of it stays
  if(airRefl.a>0.0){
    vec3 air=untoneMap(min(sRGBToLinear(vec4(airRefl.rgb/airRefl.a,1.0)).rgb,vec3(0.97)));
    float airMirror=fres*(1.0-hz)*airRefl.a;
    col=max(col+(air-refl)*airMirror,0.0);
    alpha=max(alpha,airMirror);
  }
`}  gl_FragColor=vec4(col,alpha);
#include <tonemapping_fragment>
#include <encodings_fragment>
}`
});
const water=new THREE.Mesh(makeWaterGeometry(25000,isTouch?170:240),waterMat);
water.frustumCulled=false;water.renderOrder=1;water.layers.set(1);scene.add(water);
const seaFloor=new THREE.Mesh(new THREE.PlaneGeometry(60000,60000).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:new THREE.Color(0.006,0.025,0.03)}));
seaFloor.position.y=-69;seaFloor.layers.set(1);scene.add(seaFloor);
