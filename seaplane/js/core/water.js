'use strict';
/* js/core/water.js: Terrain height map for water shading, the water surface and the sea floor. */
/* ---- terrain heightmap for water shading (depth, shore foam, wind shelter) ---- */
const CH={size:1000,radius:HQ?6:4};
const HM={n:(2*CH.radius+1)*64,cx:null,cz:null,ox:0,oz:0}; // sync: when it goes to the GPU (js/core/chunks.js)
HM.data=new Uint8Array(HM.n*HM.n);
HM.tex=new BABYLON.RawTexture(HM.data,HM.n,HM.n,BABYLON.Constants.TEXTUREFORMAT_R,scene,false,false,BABYLON.Texture.BILINEAR_SAMPLINGMODE,BABYLON.Constants.TEXTURETYPE_UNSIGNED_BYTE);
HM.tex.wrapU=HM.tex.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;

/* ---- water ---- */
function makeWaterShape(R,n){
  const pos=new Float32Array((n+1)*(n+1)*3),nor=new Float32Array((n+1)*(n+1)*3);let p=0;
  const map=u=>Math.sign(u)*R*(0.010*Math.abs(u)+0.990*Math.pow(Math.abs(u),3.2));
  for(let j=0;j<=n;j++){const v=j/n*2-1;for(let i=0;i<=n;i++){const u=i/n*2-1;nor[p+1]=1;pos[p++]=map(u);pos[p++]=0;pos[p++]=map(v);}}
  const idx=[];for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1;idx.push(a,c,b,b,c,d);}
  return Shape.of(pos,idx,{normals:nor});
}
// What the water's shader reads besides the environment block.
const WATER={
  seaTime:0,swellScale:1,
  sea:{x:1,y:0,z:0,w:0},     // x chop, y whitecaps, z 1 when there is wind
  seaWind:{x:1,y:0,z:0,w:0}, // xy unit vector the wind blows toward, zw how far it has carried the ripples (m)
  heightMap:{x:0,y:0,z:1,w:1}, // the height map's place: xy its corner (m), z its width (m), w 1 texel
  // x how much of the mirrored scene shows (0: the plain sky instead), y how much of the aircraft's own mirror image
  // does where the scene's does not, z how much of the water body's own light a sun shadow takes away
  mirror:{x:HQ?1:0,y:0,z:0,w:0},
};

/* ---- sim.env.sea -> water uniforms ---- */
const RIPPLE_DRIFT_MPS=1.2;    // speed at which the wind carries the ripples along at chop 1
const RIPPLE_DRIFT_CHOP_MAX=2; // the drift does not get faster beyond this chop
// Copies sim.env.sea into WATER. Allocates nothing. Once per drawn frame.
function applySea(sea,timeS){
  const chop=Math.max(finiteOr(sea.chop,1),0);
  const windLength=Math.hypot(sea.windDirX,sea.windDirZ);
  const windOn=windLength>1e-6&&windLength<Infinity;
  const wind=WATER.seaWind;
  if(windOn){
    wind.x=sea.windDirX/windLength;
    wind.y=sea.windDirZ/windLength;
  }
  WATER.sea.x=chop;WATER.sea.y=clamp(finiteOr(sea.whitecaps,0),0,1);WATER.sea.z=windOn?1:0;
  WATER.seaTime=timeS;WATER.swellScale=sea.swellScale;
}
// Moves the ripples downwind by dt seconds of simulation time (once per simulation frame: Turbo speeds it up).
function driftSeaRipples(sea,dt){
  const windLength=Math.hypot(sea.windDirX,sea.windDirZ);
  if(!(windLength>1e-6&&windLength<Infinity))return;
  const chop=Math.max(finiteOr(sea.chop,1),0);
  const carried=RIPPLE_DRIFT_MPS*Math.min(chop,RIPPLE_DRIFT_CHOP_MAX)*dt;
  const wind=WATER.seaWind;
  wind.z+=sea.windDirX/windLength*carried;
  wind.w+=sea.windDirZ/windLength*carried;
}

/* ---- water shader ---- */
// the four swell trains of waveHeight() in js/core/waves.js; SWELL_PHASE(s,i,p) is the phase of train i at p
const glNum=v=>{const t=String(v);return /[.e]/.test(t)?t:t+'.0';};
const SWELL_GLSL=`
const vec4 SWELL[4]=vec4[4](${SWELLS.map(w=>'vec4('+w.map(glNum).join(',')+')').join(',')});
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
  float field=crests*0.60+patches*0.22+lanes*0.14+clamp(swell,-0.4,0.4)*0.10+(fine.x-0.5)*0.22;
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
   mirrors (the sky, the shore, the aircraft) stays: a shadow is a darker, duller patch, never black. The shadows are
   the scene's own (js/core/lights.js), the same maps the land reads, so they do not change where they cross the shore. */
/* The water is one of Babylon.js's own materials, for its lights and shadows, whose colour the code below works out in
   place of the library's. */
const waterMat=new BABYLON.StandardMaterial('water',scene);
waterMat.specularColor=new BABYLON.Color3(0,0,0);
waterMat.transparencyMode=BABYLON.Material.MATERIAL_ALPHABLEND;waterMat.alpha=0.999;waterMat.forceDepthWrite=true;
waterMat.backFaceCulling=false;
setWorldEffects(waterMat,{haze:false,cloud:false}); // it does its own, below
addSurfaceShader(waterMat,{
  name:'Water',defines:{SEA_WATER:true},
  uniforms:{uSea:[4,()=>WATER.sea],uSeaWind:[4,()=>WATER.seaWind],uHM:[4,()=>WATER.heightMap],uMirror:[4,()=>WATER.mirror],
    uSeaTime:[1,()=>WATER.seaTime],uSwellScale:[1,()=>WATER.swellScale]},
  textures:{tNormal:()=>TT.waterN,tHeight:()=>HM.tex,tMirror:()=>WATER_MIRROR.texture},
  vertex:{
    DEFINITIONS:`${ENV_GLSL}${SWELL_GLSL}
varying float swell; varying vec4 vMirrorAt;
float swellHeight(vec2 p){
  float h=0.0;
  for(int i=0;i<4;i++){
    vec4 s=SWELL[i];
    h+=s.w*sin(SWELL_PHASE(s,i,p));
  }
  return h*uSwellScale; // sim.env.sea.swellScale, the same factor waveHeight() uses
}`,
    UPDATE_WORLDPOS:`
  float fade=1.0-smoothstep(1500.0,4000.0,length(worldPos.xz));
  swell=swellHeight(worldPos.xz+ENV_EYE.xz);
  // a point of the flat sea lies at the same place in the mirrored view as in this one
  vMirrorAt=viewProjection*vec4(worldPos.x,-ENV_EYE.y,worldPos.z,1.0);
  worldPos.y+=swell*fade; vPositionW=worldPos.xyz;`,
  },
  fragment:{
    DEFINITIONS:`${SKY_GLSL}${SWELL_GLSL}
uniform sampler2D tNormal; uniform sampler2D tHeight; uniform sampler2D tMirror;
varying float swell; varying vec4 vMirrorAt;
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
    vec4 s=SWELL[i];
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
  return skyThroughFog(skyUnderCloudDeck(skyClear(d),d),0.0,d);
}
// colour of the water itself: shallow to deep, darker under cloud, glowing where the sun shines through a swell
// (shade: 0..1 in a cast shadow, which takes the sun's direct share of the light inside the water away)
vec3 bodyColor(float absorb,float cs,float shade,vec3 V){
  vec3 deep=vec3(0.003,0.020,0.030),shal=vec3(0.020,0.120,0.105);
  vec3 body=mix(shal,deep,absorb)*(0.45+0.55*cs)*(1.0-uMirror.z*cs*shade);
  cs*=1.0-shade;
  vec2 sunAzimuth=normalize(ENV_SUN_DIR.xz+vec2(0.00001,0.0));
  float through=pow(max(dot(V.xz,-sunAzimuth),0.0),3.0)*clamp(swell*2.0+0.5,0.0,1.0);
  body+=vec3(0.010,0.070,0.060)*through*cs*ENV_SUN_ABOVE;
  return body*ENV_LIGHT;
}
// the sun mirrored in the water: a broad glitter path on ripples (chop 1 and more), tightening to the sun's own
// image as the water falls calm; a closed cloud deck and fog thick enough to hide the sun put it out
vec3 sunGlitter(vec3 R,float cs,float chop,float fres,float imageShare){
  float rs=max(dot(R,ENV_SUN_DIR),0.0);
  float path=pow(rs,1100.0)*90.0+pow(rs,110.0)*0.9;
  // the sun's own image; where the mirrored scene shows it is already in it (imageShare 0)
  float image=(smoothstep(0.99950,0.99972,rs)*14.0+pow(rs,250.0)*0.7)*(0.15+0.85*fres)*imageShare;
  vec3 glitter=ENV_SUN_COLOR*cs*ENV_SUN_ABOVE*(1.0-ENV_OVERCAST)*mix(image,path,clamp(chop,0.0,1.0));
  if(ENV_SKY_FOG>0.0)glitter*=exp(-hazeOpticalDepth(0.0,ENV_SUN_DIR*${SKY_RADIUS_M.toFixed(1)},ENV_SKY_FOG));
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
`,
    BEFORE_FRAGCOLOR:`{
  vec3 vWorld=vPositionW+ENV_EYE;
  float worldShadow=numLights>0.0?aggShadow/numLights:1.0; // the share of the sun the shadow maps let through here
  vec2 p=vWorld.xz;
  vec3 toCamera=-vPositionW;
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
  // where the mirror image of a point of the water lies in the mirror's texture, the ripples breaking it up
  vec2 ruv=clamp(vMirrorAt.xy/vMirrorAt.w*0.5+0.5+N.xz*0.045,0.001,0.999);
  refl=vec3(0.0);
  if(uMirror.x<1.0)refl=reflectedSky(normalize(vec3(R.x,abs(R.y)+0.02,R.z)));
  if(uMirror.x>0.0||uMirror.y>0.0){
    vec4 seen=texture2D(tMirror,ruv);
    refl=uMirror.x>0.0?mix(refl,seen.rgb,uMirror.x):refl*(1.0-seen.a)+seen.rgb; // the aircraft alone: premultiplied
  }

  // the water itself, by depth; "lit": the share of the sun's direct light that reaches it (clouds, shadows)
  float depth=max(vWorld.y-terrainHeightAt(p),0.0);
  float absorb=1.0-exp(-depth*0.20);
  float cs=cloudShadow(vec3(vWorld.x,0.0,vWorld.z));
  float shade=1.0-worldShadow;
  float lit=cs*(1.0-shade);
  vec3 col=mix(bodyColor(absorb,cs,shade,V),refl,fres);
  col+=sunGlitter(R,lit,chop,fres,1.0-uMirror.x);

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
  float hz=hazeAmount(vPositionW);
  col=mix(col,hazeColor(-V),hz);
  alpha=mix(alpha,1.0,hz);
  color=vec4(col,alpha);
}`,
  },
});
const WATER_ORDER=-10; // before the see-through things over it
const water=addMesh(makeWaterShape(25000,isTouch?170:240),waterMat,null,{name:'water',receive:true,order:WATER_ORDER});
water.alwaysSelectAsActiveMesh=true;water.inMirror=false;
const seaFloor=addMesh(Shape.plane(60000,60000).rotateX(-Math.PI/2),unlit({name:'seaFloor',color:{r:0.006,g:0.025,b:0.03}}),null,{name:'seaFloor'});
seaFloor.position.y=-69;seaFloor.inMirror=false;seaFloor.alwaysSelectAsActiveMesh=true;
