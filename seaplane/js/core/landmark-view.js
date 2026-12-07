'use strict';
/* js/core/landmark-view.js: The landmarks as drawn. Where one stands is js/core/landmark-sites.js (the landmark
   record), its shape js/core/landmark-model.js, glacier-model.js, waterfall-model.js and structure-model.js; this
   file turns those numbers into meshes for a chunk, fitted to the chunk's ground as drawn, and keeps what moves:
   the lighthouse's beam and flash at dusk and at night, the waterfall's water and its mist, the hot spring's steam,
   the loose ice rocking on the water, and the fjord's water by a glacier (milky with rock flour) and under a
   waterfall (churned white), the ground a glacier has scraped bare and the snowfield that feeds it.

   Cost: a landmark is one to four draw calls (the lighthouse two more for its light). What is built (tower, wreck,
   cannery) uses the cabins' timber and glass; the spring's water and the stacks' grass use the same program with
   other numbers; the stacks' rock and a glacier's moraine are the boulders' material; the rock about a waterfall is
   drawn with the terrain's own material, so it is the cliff's. The programs that are new
   (the ice and the falling water of js/core/landmark-shaders.js, the lighthouse's beam and halo) are compiled while
   the game loads (js/core/warmup.js): nothing here compiles a shader in the middle of a flight. Built things are
   solid through js/core/dock-collision.js. */

const LANDMARK_FX={
  nearM:3600,            // mist and steam are made only for landmarks this close to the camera
  waterNearM:4200,       // a glacier's milky water and a waterfall's churned foot are drawn within this of the camera
  mistPerS:8,            // the cloud of spray at a waterfall's foot: puffs a second...
  mistSize:[0.4,1.5],    // ...each this big when made and when gone, of the cloud's size (the model's, by the fall's last leap)...
  mistLifeS:[7,11],      // ...lasting this long
  splashPerS:3,          // where the water lands off a ledge
  veilPerS:6,            // spray drifting off its face
  steamPerS:6,           // at a hot spring's top pool (the others: by their size)
  footFoamM:2.6,         // the churned water at a waterfall's foot reaches this many of its widths out
  siltReachM:520,        // the milky water off a glacier's front reaches about this far out
  beamTurnRadS:0.9,      // the lighthouse's light: one turn in seven seconds
  beamLengthM:190,
  beamEndRadiusM:9,
  beamOpacity:0.2,
  flashSharpness:60,     // how briefly the lamp flashes as a beam sweeps past the eye
  haloBaseM:5,           // the lamp's glow between flashes
  haloFlashM:34,         // and in a flash
};

/* ---- materials ---- */
// The beam: bright at the lamp, gone at its far end (v runs along it).
function beamTexture(){
  const c=document.createElement('canvas');
  c.width=4;c.height=64;
  const g=c.getContext('2d'),fade=g.createLinearGradient(0,0,0,64);
  fade.addColorStop(0,'rgba(255,244,214,0)');
  fade.addColorStop(1,'rgba(255,244,214,1)');
  g.fillStyle=fade;
  g.fillRect(0,0,4,64);
  return new THREE.CanvasTexture(c);
}
// A material with one of the shader hooks of js/core/landmark-shaders.js (or the boulders' rock).
function hookedMaterial(params,hook,key){
  const m=new THREE.MeshStandardMaterial(params);
  m.onBeforeCompile=hook;
  m.customProgramCacheKey=()=>key;
  return m;
}
const landmarkMats={
  // glacier ice: matte, a little smoother on fresh faces (js/core/landmark-shaders.js)
  ice:hookedMaterial({vertexColors:true,roughness:0.55,metalness:0,envMapIntensity:0.3},iceShaderHook,'landmark-ice'),
  // a hot spring's water and its mineral crust: one program (grain, patches and a bump from noise) with two sets of
  // numbers, so neither is a flat plastic colour up close
  spring:hookedMaterial({vertexColors:true,roughness:0.1,metalness:0,envMapIntensity:0.9},springShaderHook,'landmark-spring'),
  sinter:hookedMaterial({vertexColors:true,roughness:0.82,metalness:0,envMapIntensity:0.5},springShaderHook,'landmark-spring'),
  // what lies on the ground: a spring's mineral terraces, the shingle under a wreck, a fall's snow patch
  ground:new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.95,metalness:0}),
  // the sea stacks: the boulders' rock, darkened and tinted by vertex colour (wet at the waterline, bedded above)
  rock:hookedMaterial({color:0xffffff,vertexColors:true,roughness:0.92,metalness:0,envMapIntensity:0.5},rockShaderHook,'landmark-rock'),
  // the falling water (js/core/landmark-shaders.js): lit like everything else, its alpha its own
  fall:hookedMaterial({color:0xffffff,transparent:true,depthWrite:false,side:THREE.DoubleSide,roughness:0.45,metalness:0},fallShaderHook,'landmark-fall'),
  beam:new THREE.MeshBasicMaterial({map:beamTexture(),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,fog:false,opacity:0}),
  // one of these per lighthouse (cloned: each flashes by itself); the same program for all
  flash:new THREE.SpriteMaterial({map:cabinMats.halo.map,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,fog:true,opacity:0}),
};
[landmarkMats.ice,landmarkMats.spring,landmarkMats.sinter,landmarkMats.ground,landmarkMats.rock,landmarkMats.fall].forEach(prepMat);
// every program a landmark draws with is compiled while the game loads
addWarmUpMaterials([landmarkMats.ice,landmarkMats.spring,landmarkMats.sinter,landmarkMats.ground,landmarkMats.rock,landmarkMats.fall,landmarkMats.beam,landmarkMats.flash]);
// What a pilot has struck who flies into a landmark (the crash reason: "Struck rocks", "Wingtip struck the wreck").
const LANDMARK_STRUCK={lighthouse:'the lighthouse',stacks:'rocks',glacier:'ice',wreck:'the wreck',cannery:'the cannery'};

/* ---- numbers to geometry ---- */
// A geometry from a surface of js/core/landmark-model.js: indexed with smooth normals, or, faceted, every triangle
// flat (rock and ice are angular). from, to: only the triangles from index `from` to `to` of its indices.
function surfaceGeometry(surface,faceted,from,to){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(surface.positions),3));
  g.setAttribute('color',new THREE.BufferAttribute(new Float32Array(surface.colors),3));
  if(surface.uvs)g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(surface.uvs),2));
  if(surface.aux)g.setAttribute('aux',new THREE.BufferAttribute(new Float32Array(surface.aux),surface.auxSize));
  if(surface.bob)g.setAttribute('bob',new THREE.BufferAttribute(new Float32Array(surface.bob),4));
  const indices=from==null?surface.indices:surface.indices.slice(from,to);
  g.setIndex(surface.positions.length/3>65535?new THREE.BufferAttribute(new Uint32Array(indices),1):new THREE.BufferAttribute(new Uint16Array(indices),1));
  if(!faceted){
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
  const flat=g.toNonIndexed();
  g.dispose();
  flat.computeVertexNormals();
  flat.computeBoundingSphere();
  return flat;
}
// Non-indexed geometries with the same attributes as one (the inputs are disposed).
function joinGeometries(list){
  const out=new THREE.BufferGeometry();
  for(const name of Object.keys(list[0].attributes)){
    const size=list[0].attributes[name].itemSize,parts=list.map(g=>(g.index?g.toNonIndexed():g).attributes[name].array);
    const data=new Float32Array(parts.reduce((n,a)=>n+a.length,0));
    let offset=0;
    for(const a of parts){data.set(a,offset);offset+=a.length;}
    out.setAttribute(name,new THREE.BufferAttribute(data,size));
  }
  list.forEach(g=>g.dispose());
  out.computeBoundingSphere();
  return out;
}
// The glacier's ice that is shaded flat, as one geometry: the seracs of its lower tongue, its calving front and
// the bergs and brash (which rock on the water: `bob`; the tongue's is nought).
function glacierFacetedGeometry(ice,bergs){
  ice.bob=new Array(ice.positions.length/3*4).fill(0);
  const list=[surfaceGeometry(ice,true,0,ice.seracTo),surfaceGeometry(ice,true,ice.frontFrom,ice.indices.length)];
  if(bergs.indices.length)list.push(surfaceGeometry(bergs,true));
  return joinGeometries(list);
}
// The rock about a waterfall is the cliff's own: drawn with the terrain's material (so there is no seam where the two
// meet, and the fall wets it as it does the cliff), which reads `splat` (no forest, a middling tint) for colours.
function cliffGeometry(surface){
  const g=surfaceGeometry(surface,true),count=g.attributes.position.count,splat=new Float32Array(count*3);
  for(let i=0;i<count;i++)splat[i*3+1]=0.5;
  g.deleteAttribute('color');
  g.setAttribute('splat',new THREE.BufferAttribute(splat,3));
  return g;
}
function landmarkMesh(built,geometry,material,castShadow){
  const mesh=new THREE.Mesh(geometry,material);
  mesh.castShadow=!!castShadow;
  mesh.receiveShadow=true;
  built.group.add(mesh);
  built.geometries.push(geometry);
  return mesh;
}
// The meshes of a structure layout: what is built (timber and shell, roof, glass), solid, with its beacons lit.
function addLandmarkStructure(built,layout,detail,what){
  const timber=layout.timber.concat(layout.shell);
  if(timber.length)landmarkMesh(built,dockGeometry(timber),cabinMats.timber,detail);
  if(layout.roof.length)landmarkMesh(built,dockGeometry(layout.roof),cabinMats.roof,detail);
  if(layout.glass.length)landmarkMesh(built,dockGeometry(layout.glass),cabinMats.glass,false);
  for(const solid of layout.solids)registerDockSolids(built.group,{timber:[solid]},what);
  for(const beacon of layout.beacons)addBeaconLight(built.group,beacon);
}

/* ---- the lighthouse's light ---- */
const BEACONS=[]; // { group, turn, flash, x, y, z (in its group) }: every lighthouse lamp built and not yet gone
const BEAM_GEOMETRY=(()=>{
  const F=LANDMARK_FX,one=new THREE.CylinderGeometry(F.beamEndRadiusM,0.5,F.beamLengthM,10,1,true);
  one.rotateZ(Math.PI/2);            // along x: the lamp end at +x before the move
  one.translate(-F.beamLengthM/2,0,0);
  const other=one.clone();
  other.rotateY(Math.PI);
  const merged=new THREE.BufferGeometry(),count=one.attributes.position.count;
  for(const name of ['position','normal','uv']){
    const size=one.attributes[name].itemSize,data=new Float32Array(count*2*size);
    data.set(one.attributes[name].array,0);
    data.set(other.attributes[name].array,count*size);
    merged.setAttribute(name,new THREE.BufferAttribute(data,size));
  }
  const index=[];
  for(const offset of [0,count])for(let i=0;i<one.index.count;i++)index.push(one.index.array[i]+offset);
  merged.setIndex(index);
  one.dispose();other.dispose();
  return merged;
})();
// Puts a lighthouse's light on the beacon of a structure layout (js/core/structure-model.js): two beams that turn
// and a glow that flashes as a beam sweeps past the eye. Dark by day; it comes on with the cabin windows.
function addBeaconLight(group,beacon){
  const turn=new THREE.Mesh(BEAM_GEOMETRY,landmarkMats.beam);
  turn.position.set(beacon.x,beacon.y,beacon.z);
  turn.renderOrder=4;
  const flash=new THREE.Sprite(landmarkMats.flash.clone());
  flash.position.copy(turn.position);
  flash.renderOrder=4;
  group.add(turn);
  group.add(flash);
  BEACONS.push({group,turn,flash,phase:(beacon.x*0.37+beacon.z*0.11)%6.28});
}
const _beaconAt=new THREE.Vector3();
// How bright the lamp looks from the camera with its beams along `angle` (world, about y): 1 as one points at the eye.
function beaconFlash(entry,angle){
  entry.flash.getWorldPosition(_beaconAt);
  const dx=camera.position.x-_beaconAt.x,dz=camera.position.z-_beaconAt.z,d=Math.hypot(dx,dz)||1;
  // the beams lie along the turned x axis: (cos, 0, -sin)
  const along=Math.abs(dx/d*Math.cos(angle)-dz/d*Math.sin(angle));
  return Math.pow(along,LANDMARK_FX.flashSharpness);
}
// Once per drawn frame: turns every lighthouse's beams and sets its glow. Lamps whose chunk has gone are forgotten.
function updateBeacons(){
  const F=LANDMARK_FX,level=cabinGlowShown;
  landmarkMats.beam.opacity=level*F.beamOpacity;
  landmarkMats.beam.visible=level>0;
  for(let i=BEACONS.length-1;i>=0;i--){
    const entry=BEACONS[i];
    if(!landmarkInScene(entry.group)){
      entry.flash.material.dispose();
      BEACONS.splice(i,1);
      continue;
    }
    if(level<=0){entry.flash.visible=false;continue;}
    const angle=U.uTime.value*F.beamTurnRadS+entry.phase;
    // the group may be turned (a cabin site): the beams keep turning at the same rate whatever it is
    entry.turn.rotation.y=angle;
    const flash=beaconFlash(entry,angle+landmarkWorldYaw(entry.group));
    entry.flash.visible=true;
    entry.flash.material.opacity=level*(0.55+0.45*flash);
    entry.flash.scale.setScalar(F.haloBaseM+(F.haloFlashM-F.haloBaseM)*flash);
  }
}
function landmarkInScene(object){
  for(let o=object;o;o=o.parent)if(o===scene)return true;
  return false;
}
function landmarkWorldYaw(object){
  let yaw=0;
  for(let o=object;o&&o!==scene;o=o.parent)yaw+=o.rotation.y;
  return yaw;
}

/* ---- mist and steam ---- */
// { rec, kind: 'mist' | 'splash' | 'veil' | 'steam', x, y, z, x1, y1, z1, dx, dz (out from the cliff), perS, owed }
const LANDMARK_EMITTERS=[];
function addLandmarkEmitter(rec,kind,perS,x,y,z,x1,y1,z1,dx,dz,path,sizeM,speed){
  LANDMARK_EMITTERS.push({rec,kind,perS,owed:0,x,y,z,x1:x1==null?x:x1,y1:y1==null?y:y1,z1:z1==null?z:z1,dx:dx||0,dz:dz||0,path:path||null,sizeM:sizeM||20,speed:speed||10});
}
function removeChunkEmitters(rec){
  for(let i=LANDMARK_EMITTERS.length-1;i>=0;i--)if(LANDMARK_EMITTERS[i].rec===rec)LANDMARK_EMITTERS.splice(i,1);
  for(let i=LANDMARK_WATERS.length-1;i>=0;i--)if(LANDMARK_WATERS[i].rec===rec)LANDMARK_WATERS.splice(i,1);
}
SIM.on('chunk:remove',removeChunkEmitters);
const jitter=range=>(Math.random()-0.5)*2*range;
const between=range=>range[0]+Math.random()*(range[1]-range[0]);
// The cloud at a waterfall's foot (e.sizeM across, by the height of the fall's last leap; e.speed: how fast the
// water arrives): big soft puffs thrown out and up from where it lands, slowing, spreading and thinning as they
// drift off on the wind; sunlit white, thin enough to see the fall through.
function emitMist(e){
  const F=LANDMARK_FX,out=e.speed*(0.15+0.3*Math.random()),size=e.sizeM*(0.7+0.6*Math.random());
  smoke.emit(e.x+jitter(e.x1),e.y+Math.random()*e.sizeM*0.2,e.z+jitter(e.x1),e.dx*out+jitter(3),e.speed*(0.06+0.16*Math.random()),e.dz*out+jitter(3),
    size*F.mistSize[0],size*F.mistSize[1],between(F.mistLifeS),0.9,0.93,0.95,0.12,-0.1,0.32);
}
// Where the water lands on rock after a drop: a burst of spray out from the rock that falls back and fades.
function emitSplash(e){
  const out=e.speed*(0.12+0.25*Math.random());
  spray.emit(e.x+jitter(e.x1),e.y+jitter(2),e.z+jitter(e.x1),e.dx*out+jitter(2),e.speed*(0.05+0.15*Math.random()),e.dz*out+jitter(2),
    e.sizeM*0.35,e.sizeM*1.2,3+Math.random()*2.5,0.93,0.96,0.98,0.2,1.2,0.5);
}
// Somewhere down the face of the fall: thin spray that drifts off it.
function emitVeil(e){
  const p=e.path[Math.floor(Math.random()*e.path.length)];
  spray.emit(e.x+p.x+jitter(4),p.y+jitter(2),e.z+p.z+jitter(4),e.dx*1.5+jitter(1),-3-Math.random()*4,e.dz*1.5+jitter(1),
    5,20,2.5+Math.random()*1.5,0.94,0.97,1,0.12,0,0.6);
}
// A column of steam off a pool (e.x1: the pool's radius): it rises fast, spreads and thins, a wisp, not a cloud.
function emitSteam(e){
  const reach=e.x1*0.55;
  smoke.emit(e.x+jitter(reach),e.y,e.z+jitter(reach),jitter(0.5),4+Math.random()*3,jitter(0.5),4,26,8+Math.random()*4,0.96,0.97,0.98,0.26,0,0.15);
}
const LANDMARK_EMIT={mist:emitMist,splash:emitSplash,veil:emitVeil,steam:emitSteam};
// Once per simulation frame: mist at the waterfalls and steam at the hot springs near the camera.
function emitLandmarkParticles(dt){
  if(!(dt>0))return;
  const near2=LANDMARK_FX.nearM*LANDMARK_FX.nearM;
  for(let i=0;i<LANDMARK_EMITTERS.length;i++){
    const e=LANDMARK_EMITTERS[i],dx=e.x-camera.position.x,dz=e.z-camera.position.z;
    if(dx*dx+dz*dz>near2){e.owed=0;continue;}
    e.owed=Math.min(4,e.owed+e.perS*dt);
    for(;e.owed>=1;e.owed--)LANDMARK_EMIT[e.kind](e);
  }
}
SIM.on('frame',emitLandmarkParticles);

/* ---- the water and the rock at a landmark ----
   The water shader (js/core/water.js) takes one milky patch (a glacier's rock flour) and one churned patch (a
   waterfall's foot), the terrain's (js/core/terrain-material.js) the rock one waterfall wets and the ground about
   one glacier (bare rock and till beside it, a snowfield above it): the nearest of each to the camera, faded out
   with distance, so nothing pops. */
const LANDMARK_WATERS=[]; // { rec, kind: 'silt' | 'foam' | 'wet' | 'trim', x, z, r, more }
function addLandmarkWater(rec,kind,x,z,r,more){
  LANDMARK_WATERS.push({rec,kind,x,z,r,more});
}
// The nearest patch of a kind to the camera and how strongly it is drawn: { w, strength }, or null.
function nearestLandmarkWater(kind){
  let best=null,bestD=Infinity;
  for(const w of LANDMARK_WATERS){
    if(w.kind!==kind)continue;
    const d=Math.hypot(w.x-camera.position.x,w.z-camera.position.z);
    if(d<bestD){best=w;bestD=d;}
  }
  return best&&{w:best,strength:1-smooth(LANDMARK_FX.waterNearM*0.75,LANDMARK_FX.waterNearM,bestD)};
}
// Into a vec4 uniform: x, z, radius, strength (0: none near).
function placeLandmarkWater(kind,target){
  const near=nearestLandmarkWater(kind);
  if(near)target.set(near.w.x,near.w.z,near.w.r,near.strength);
  else target.w=0;
}
// The ground a glacier has scraped bare about it and the snowfield above it (the terrain's shader): three points
// down the tongue, the last its upper end.
function placeIceTrim(){
  const near=nearestLandmarkWater('trim'),T=TERRAIN_ICE_TRIM;
  if(!near){T.b.value.z=0;return;}
  const p=near.w.more;
  T.a.value.set(p[0].x,p[0].z,p[1].x,p[1].z);
  T.b.value.set(p[2].x,p[2].z,near.strength,0);
  T.c.value.set(p[0].half,p[1].half,p[2].half,0);
}
function placeFallWet(){
  const near=nearestLandmarkWater('wet'),m=near&&near.w.more;
  if(!near){TERRAIN_FALL_WET.b.value.z=0;return;}
  TERRAIN_FALL_WET.a.value.set(near.w.x,near.w.z,m.topX,m.topZ);
  TERRAIN_FALL_WET.b.value.set(near.w.r,m.topHalf,near.strength,0);
}

// Once per drawn frame: the water runs down the waterfalls, the fjord's water and the rock by them, the lights turn.
function updateLandmarks(){
  FALL_FLOW.value=U.uTime.value%FALL_FLOW_WRAP_S;
  placeLandmarkWater('silt',waterUniforms.uSilt.value);
  placeLandmarkWater('foam',waterUniforms.uFallFoam.value);
  placeFallWet();
  placeIceTrim();
  updateBeacons();
}
SIM.on('render',updateLandmarks);

/* ---- one landmark ---- */
// A cabin-site-like turn for the kinds laid out along a shore (x along it, +z out to the water).
function turnLikeSite(group,landmark){
  group.rotation.y=Math.PI/2-landmark.waterAngle;
}
// The drawn ground in the space of a landmark laid out along a shore.
function siteGround(landmark,groundAt,ox,oz){
  const dirX=Math.cos(landmark.waterAngle),dirZ=Math.sin(landmark.waterAngle);
  return (x,z)=>groundAt(ox+x*dirZ+z*dirX,oz-x*dirX+z*dirZ);
}
// A waterfall's spray (world positions): the cloud where it meets the fjord, as big as its last leap is high, a
// burst where it lands on rock after each long drop, a veil off the water where it falls free.
function addFallSpray(rec,landmark,fall){
  const F=LANDMARK_FX,x=landmark.x,z=landmark.z,dx=landmark.dirX,dz=landmark.dirZ;
  addLandmarkEmitter(rec,'mist',F.mistPerS,x+fall.foot.x,fall.foot.y,z+fall.foot.z,fall.footHalf*0.7,null,null,dx,dz,null,fall.cloudM,Math.max(8,fall.plunge.speed));
  for(const s of fall.splashes){
    addLandmarkEmitter(rec,'splash',F.splashPerS,x+s.x,s.y,z+s.z,fall.footHalf*0.4,null,null,dx,dz,null,clamp(s.drop*0.3,8,36),s.speed);
  }
  if(fall.path.length)addLandmarkEmitter(rec,'veil',F.veilPerS,x,0,z,null,null,null,dx,dz,fall.path);
}
// The water a waterfall churns at its foot, and the rock it wets from its top to its foot (the terrain's shader).
function addFallWaters(rec,landmark,fall){
  const x=landmark.x,z=landmark.z,dx=landmark.dirX,dz=landmark.dirZ,W=FALL_LOOK;
  addLandmarkWater(rec,'foam',x+fall.foot.x+dx*fall.footHalf*0.4,z+fall.foot.z+dz*fall.footHalf*0.4,fall.footHalf*LANDMARK_FX.footFoamM);
  addLandmarkWater(rec,'wet',x+fall.foot.x,z+fall.foot.z,fall.footHalf*W.rockHalf+W.rockExtraM,
    {topX:x+fall.lip.x-dx*10,topZ:z+fall.lip.z-dz*10,topHalf:fall.topHalf*W.rockHalf+W.rockExtraM});
}
const LANDMARK_BUILDERS={
  lighthouse(built,landmark,ground,detail){
    addLandmarkStructure(built,layoutLandmarkLighthouse(landmark,ground,detail),detail,LANDMARK_STRUCK.lighthouse);
  },
  stacks(built,landmark){
    const surfaces=stacksSurfaces(landmark);
    landmarkMesh(built,surfaceGeometry(surfaces.rock,true),landmarkMats.rock,true);
    landmarkMesh(built,surfaceGeometry(surfaces.grass),landmarkMats.ground,false);
    for(const solid of stacksSolids(landmark))registerDockSolids(built.group,{timber:[solid]},LANDMARK_STRUCK.stacks);
  },
  waterfall(built,landmark,ground,detail,rec){
    const fall=waterfallSurface(landmark,ground);
    landmarkMesh(built,cliffGeometry(fall.rock),terrainMat,detail);
    if(detail&&fall.source)landmarkMesh(built,surfaceGeometry(fall.source),landmarkMats.ground,false);
    landmarkMesh(built,surfaceGeometry(fall.surface),landmarkMats.fall,false).renderOrder=2;
    addFallSpray(rec,landmark,fall);
    addFallWaters(rec,landmark,fall);
  },
  glacier(built,landmark,ground,detail,rec){
    const ice=glacierSurface(landmark,ground,detail),moraine=glacierMoraineSurface(landmark,ground);
    // the upper tongue smooth (firn and long swells), the broken lower tongue, the front and the loose ice faceted
    landmarkMesh(built,surfaceGeometry(ice,false,ice.seracTo,ice.frontFrom),landmarkMats.ice,false);
    landmarkMesh(built,glacierFacetedGeometry(ice,icebergSurface(landmark,detail)),landmarkMats.ice,false);
    if(moraine.indices.length)landmarkMesh(built,surfaceGeometry(moraine,true),landmarkMats.rock,false);
    for(const solid of layoutIcebergs(landmark).solids)registerDockSolids(built.group,{timber:[solid]},LANDMARK_STRUCK.glacier);
    // the milky water: centred a little out from the front, reaching out over the fjord
    const p=landmark.path,ox=p[0].x-p[1].x,oz=p[0].z-p[1].z,out=Math.hypot(ox,oz)||1,reach=LANDMARK_FX.siltReachM;
    addLandmarkWater(rec,'silt',p[0].x+ox/out*reach*0.3,p[0].z+oz/out*reach*0.3,reach+p[0].w);
    // the ground beside the ice: bare rock and till (the terrain's own shader)
    addLandmarkWater(rec,'trim',landmark.x,landmark.z,0,ice.trim.map(t=>({x:landmark.x+t.x,z:landmark.z+t.z,half:t.half})));
  },
  hotspring(built,landmark,ground,detail,rec){
    const spring=hotSpringSurface(landmark,ground);
    landmarkMesh(built,surfaceGeometry(spring.mineral),landmarkMats.sinter,false);
    landmarkMesh(built,surfaceGeometry(spring.water),landmarkMats.spring,false);
    spring.steam.forEach(p=>addLandmarkEmitter(rec,'steam',LANDMARK_FX.steamPerS*p.r/landmark.radiusM,landmark.x+p.x,p.y,landmark.z+p.z,p.r));
  },
  wreck(built,landmark,ground,detail){
    turnLikeSite(built.group,landmark);
    const beach=siteGround(landmark,(x,z)=>ground(x-landmark.x,z-landmark.z),landmark.x,landmark.z);
    landmarkMesh(built,surfaceGeometry(beachSurface(beach,landmark.lengthM*1.5,landmark.lengthM*0.62)),landmarkMats.ground,false);
    addLandmarkStructure(built,layoutWreck(landmark,beach,detail),detail,LANDMARK_STRUCK.wreck);
  },
  cannery(built,landmark,ground,detail){
    turnLikeSite(built.group,landmark);
    const origin=siteGround(landmark,(x,z)=>ground(x-landmark.x,z-landmark.z),landmark.shoreX,landmark.shoreZ);
    built.origin={x:landmark.shoreX,z:landmark.shoreZ};
    addLandmarkStructure(built,layoutCannery(landmark,origin,detail),detail,LANDMARK_STRUCK.cannery);
  },
};

/**
 * The model of one landmark. landmark: its record; groundAt(x, z): the ground as drawn at a world position;
 * detail: false for the far level of detail; rec: the chunk it belongs to (its mist and steam go when the chunk
 * does). Returns { group, geometries, origin: { x, z } }: place the group at origin (y = 0) in the world.
 */
function buildLandmark(landmark,groundAt,detail,rec){
  const built={group:new THREE.Group(),geometries:[],origin:{x:landmark.x,z:landmark.z}};
  built.group.userData.far=!detail;
  const ground=(x,z)=>groundAt(landmark.x+x,landmark.z+z);
  LANDMARK_BUILDERS[landmark.kind](built,landmark,ground,detail,rec);
  return built;
}
