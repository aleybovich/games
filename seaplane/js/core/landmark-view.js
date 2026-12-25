'use strict';
/* js/core/landmark-view.js: The landmarks as drawn. Where one stands is js/core/landmark-sites.js (the landmark
   record), its shape js/core/landmark-model.js and js/core/structure-model.js; this file turns those numbers into
   meshes for a chunk, fitted to the chunk's ground as drawn, and keeps what moves: the lighthouse's beam and flash
   at dusk and at night, the waterfall's falling streaks and its mist, the hot spring's steam.

   Cost: a landmark is one to three draw calls (the lighthouse two more for its light). What is built (tower, wreck,
   cannery) uses the cabins' timber and glass; ice, the spring's water and the stacks' grass use the same program
   with other numbers; the stacks' rock is the boulders' material. The two programs that are new (the waterfall's
   streaks, the lighthouse's beam and halo) are compiled while the game loads (js/core/warmup.js): nothing here
   compiles a shader in the middle of a flight. Built things are solid through js/core/dock-collision.js. */

const LANDMARK_FX={
  nearM:3600,            // mist and steam are made only for landmarks this close to the camera
  mistPerS:22,           // particles a second at a waterfall's foot
  veilPerS:5,            // and down its face
  steamPerS:6,           // at a hot spring's top pool (the others: by their size)
  fallSpeedMs:16,        // how fast the streaks run down
  beamTurnRadS:0.9,      // the lighthouse's light: one turn in seven seconds
  beamLengthM:190,
  beamEndRadiusM:9,
  beamOpacity:0.2,
  flashSharpness:60,     // how briefly the lamp flashes as a beam sweeps past the eye
  haloBaseM:5,           // the lamp's glow between flashes
  haloFlashM:34,         // and in a flash
};

/* ---- materials ---- */
// Falling water: white streaks of uneven strength with gaps between them, soft toward both edges; repeats along v.
function waterfallTexture(){
  const W=64,H=256,c=document.createElement('canvas');
  c.width=W;c.height=H;
  const g=c.getContext('2d'),rnd=mulberry32(4711);
  g.clearRect(0,0,W,H);
  for(let i=0;i<110;i++){
    const x=rnd()*W,y=rnd()*H,len=30+rnd()*120,wide=1+rnd()*4.5;
    const streak=g.createLinearGradient(0,y,0,y+len);
    streak.addColorStop(0,'rgba(255,255,255,0)');
    streak.addColorStop(0.3,`rgba(255,255,255,${0.25+rnd()*0.75})`);
    streak.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle=streak;
    for(const wrap of [0,-H])g.fillRect(x,y+wrap,wide,len);
  }
  // a body of white under the streaks, so the fall reads as one sheet from afar
  g.globalCompositeOperation='destination-over';
  g.fillStyle='rgba(206,224,238,0.3)';
  g.fillRect(0,0,W,H);
  g.globalCompositeOperation='destination-in';
  const edges=g.createLinearGradient(0,0,W,0);
  edges.addColorStop(0,'rgba(0,0,0,0)');
  edges.addColorStop(0.22,'rgba(0,0,0,1)');
  edges.addColorStop(0.78,'rgba(0,0,0,1)');
  edges.addColorStop(1,'rgba(0,0,0,0)');
  g.fillStyle=edges;
  g.fillRect(0,0,W,H);
  const t=new THREE.CanvasTexture(c);
  t.colorSpace=THREE.SRGBColorSpace;
  t.wrapT=THREE.RepeatWrapping;
  return t;
}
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
const landmarkMats={
  ice:new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.62,metalness:0}),
  spring:new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.16,metalness:0}),
  // what lies on the ground: a spring's mineral terraces, the shingle under a wreck
  ground:new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.95,metalness:0}),
  // the sea stacks: the boulders' rock, darkened and tinted by vertex colour (wet at the waterline, bedded above)
  rock:new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:0.92,metalness:0,envMapIntensity:0.5}),
  fall:new THREE.MeshStandardMaterial({map:waterfallTexture(),color:0xc9d6df,transparent:true,depthWrite:false,roughness:0.55,metalness:0}),
  beam:new THREE.MeshBasicMaterial({map:beamTexture(),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,fog:false,opacity:0}),
  // one of these per lighthouse (cloned: each flashes by itself); the same program for all
  flash:new THREE.SpriteMaterial({map:cabinMats.halo.map,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,fog:true,opacity:0}),
};
landmarkMats.rock.onBeforeCompile=rockShaderHook;
landmarkMats.rock.customProgramCacheKey=()=>'landmark-rock';
[landmarkMats.ice,landmarkMats.spring,landmarkMats.ground,landmarkMats.rock,landmarkMats.fall].forEach(prepMat);
// every program a landmark draws with is compiled while the game loads
addWarmUpMaterials([landmarkMats.ice,landmarkMats.spring,landmarkMats.ground,landmarkMats.rock,landmarkMats.fall,landmarkMats.beam,landmarkMats.flash]);
// What a pilot has struck who flies into a landmark (the crash reason: "Struck rocks", "Wingtip struck the wreck").
const LANDMARK_STRUCK={lighthouse:'the lighthouse',stacks:'rocks',glacier:'ice',wreck:'the wreck',cannery:'the cannery'};

/* ---- numbers to geometry ---- */
// A geometry from a surface of js/core/landmark-model.js: indexed with smooth normals, or, faceted, every triangle
// flat (rock and ice are angular).
function surfaceGeometry(surface,faceted){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(surface.positions),3));
  g.setAttribute('color',new THREE.BufferAttribute(new Float32Array(surface.colors),3));
  if(surface.uvs)g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(surface.uvs),2));
  g.setIndex(surface.positions.length/3>65535?new THREE.BufferAttribute(new Uint32Array(surface.indices),1):new THREE.BufferAttribute(new Uint16Array(surface.indices),1));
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
const LANDMARK_EMITTERS=[]; // { rec, kind: 'mist' | 'veil' | 'steam', x, y, z, x1, y1, z1, perS, owed }
function addLandmarkEmitter(rec,kind,perS,x,y,z,x1,y1,z1){
  LANDMARK_EMITTERS.push({rec,kind,perS,owed:0,x,y,z,x1:x1==null?x:x1,y1:y1==null?y:y1,z1:z1==null?z:z1});
}
function removeChunkEmitters(rec){
  for(let i=LANDMARK_EMITTERS.length-1;i>=0;i--)if(LANDMARK_EMITTERS[i].rec===rec)LANDMARK_EMITTERS.splice(i,1);
}
SIM.on('chunk:remove',removeChunkEmitters);
const jitter=range=>(Math.random()-0.5)*2*range;
function emitMist(e){
  spray.emit(e.x+jitter(7),e.y+Math.random()*3,e.z+jitter(7),jitter(2.4),1.6+Math.random()*3.2,jitter(2.4),10,40,3.6+Math.random()*2,0.94,0.97,1,0.4,0,0.5);
}
// Somewhere down the face of the fall: thin spray that drifts off it.
function emitVeil(e){
  const t=Math.random();
  spray.emit(e.x+(e.x1-e.x)*t+jitter(3),e.y+(e.y1-e.y)*t,e.z+(e.z1-e.z)*t+jitter(3),jitter(1),-2-Math.random()*3,jitter(1),5,18,2.4+Math.random()*1.5,0.94,0.97,1,0.22,0,0.6);
}
// A column of steam off a pool (e.x1: the pool's radius): it rises fast, spreads and thins, a wisp, not a cloud.
function emitSteam(e){
  const reach=e.x1*0.55;
  smoke.emit(e.x+jitter(reach),e.y,e.z+jitter(reach),jitter(0.5),4+Math.random()*3,jitter(0.5),4,26,8+Math.random()*4,0.96,0.97,0.98,0.26,0,0.15);
}
const LANDMARK_EMIT={mist:emitMist,veil:emitVeil,steam:emitSteam};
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
// Once per drawn frame: the streaks run down the waterfalls (one texture for all of them), the lights turn.
function updateLandmarks(){
  landmarkMats.fall.map.offset.y=(U.uTime.value*LANDMARK_FX.fallSpeedMs/LANDMARK_LOOK.fallUvM)%1;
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
    landmarkMesh(built,surfaceGeometry(fall.surface),landmarkMats.fall,false).renderOrder=2;
    const F=LANDMARK_FX,x=landmark.x,z=landmark.z;
    addLandmarkEmitter(rec,'mist',F.mistPerS,x+fall.foot.x,fall.foot.y,z+fall.foot.z);
    addLandmarkEmitter(rec,'veil',F.veilPerS,x+fall.lip.x,fall.lip.y,z+fall.lip.z,x+fall.foot.x,fall.foot.y+6,z+fall.foot.z);
  },
  glacier(built,landmark,ground,detail){
    landmarkMesh(built,surfaceGeometry(glacierSurface(landmark,ground),true),landmarkMats.ice,false);
    landmarkMesh(built,surfaceGeometry(glacierRubbleSurface(landmark,ground),true),landmarkMats.ground,false);
    const bergs=layoutIcebergs(landmark);
    if(!bergs.shell.length)return;
    landmarkMesh(built,dockGeometry(bergs.shell),landmarkMats.ice,detail);
    for(const solid of bergs.solids)registerDockSolids(built.group,{timber:[solid]},LANDMARK_STRUCK.glacier);
  },
  hotspring(built,landmark,ground,detail,rec){
    const spring=hotSpringSurface(landmark,ground);
    landmarkMesh(built,surfaceGeometry(spring.mineral),landmarkMats.ground,false);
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
