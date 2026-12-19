'use strict';
/* js/core/cabin-view.js: The shoreline outpost as drawn: its main building levelled on posts, a porch, steps
   down to its dock, and windows and a dock lamp that glow at dusk.

   Where an outpost stands, what its main building is and what kind of dock it has are decided by
   js/core/cabin-sites.js (the cabin record: house, dock, dockWalk). This file builds the model for a record, fitted
   to the ground of the chunk as it is drawn: the floor, posts, porch rail and steps here; the building, its roof and
   what stands beside it by js/core/outpost-model.js; the dock (a straight jetty, an L-shaped pier, a stone quay or a
   floating pontoon, every one with the same head) by js/core/dock-model.js, all merged into one mesh per material
   by js/core/dock-view.js. A pontoon's head and ramp are groups of their own that ride the waves. Chunks too coarse
   for the full model get buildFarCabin.

   Model space: origin at the cabin centre at sea level, +z toward the water along the dock,
   x along the shore, y = height above sea level. Sizes are metres. */

/* ---- sizes that are only about looks (the footprint and the dock height are part of the site rule) ---- */
const CABIN_LOOK={
  floorThicknessM:0.25,
  floorOverhangM:0.3,      // the floor reaches this far past the walls
  groundClearanceM:0.15,   // floor above the highest drawn ground under the cabin
  postThicknessM:0.3,
  postFootingM:0.6,        // posts reach this far into the ground
  deepestPostM:-3,         // posts standing in water are not drawn below this height
  braceMinHeightM:1.4,     // posts standing this far clear of the ground get diagonal braces
  braceThicknessM:0.1,
  railHeightM:1,
  railThicknessM:0.09,
  stepsGapHalfWidthM:0.9,  // opening in the porch rail where the steps leave
  treadDepthM:0.3,         // the steps are as wide as the dock (DOCK_CFG.deck.widthM)
  stairSlope:0.65,         // rise over run of the steps
  walkThicknessM:0.2,
  walkClearanceM:0.25,     // deck above the ground it crosses
  walkPostSpacingM:2.4,
  landingPlanksFromM:0.9,  // a landing at least this long is planked like the dock; shorter ones are single treads
};

/* ---- window glow: follows sim.env.sky.daylight ---- */
const CABIN_GLOW={
  offAboveDaylight:0.5,    // windows are dark in daylight brighter than this
  fullBelowDaylight:0.2,   // and fully lit below this
  emissiveIntensity:1.7,   // of the window panes and the lantern when fully lit
  haloOpacity:0.85,        // of the soft glow around the dock lamp
};

/* ---- materials: the floor, posts and steps; all timber shares one vertex-coloured material ---- */
const cabinColors={
  deck:lin(0x7a6248),
  tread:lin(0x947658),     // weathered, as the dock's planks
  post:lin(0x5c4330),
};
function cabinHaloTexture(){
  const SIZE=64,c=document.createElement('canvas');
  c.width=c.height=SIZE;
  const g=c.getContext('2d');
  const fade=g.createRadialGradient(SIZE/2,SIZE/2,1,SIZE/2,SIZE/2,SIZE/2);
  fade.addColorStop(0,'rgba(255,214,150,1)');
  fade.addColorStop(0.25,'rgba(255,170,90,0.55)');
  fade.addColorStop(1,'rgba(255,140,60,0)');
  g.fillStyle=fade;
  g.fillRect(0,0,SIZE,SIZE);
  return new THREE.CanvasTexture(c);
}
const cabinMats={
  timber:new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.86}),
  roof:new THREE.MeshStandardMaterial({color:lin(0x3b4146),roughness:0.55,metalness:0.4}),
  // window panes and the lantern: dark glass by day, warm light at dusk (emissiveIntensity follows the daylight)
  glass:new THREE.MeshStandardMaterial({color:lin(0x20282c),roughness:0.1,metalness:0.6,emissive:lin(0xff9a48),emissiveIntensity:0}),
  halo:new THREE.SpriteMaterial({map:cabinHaloTexture(),blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,fog:true,opacity:0,visible:false}),
};
[cabinMats.timber,cabinMats.roof,cabinMats.glass].forEach(prepMat);

// 0 in daylight, 1 when it is dark enough for every window to be lit.
function cabinGlowLevel(daylight){
  return 1-smooth(CABIN_GLOW.fullBelowDaylight,CABIN_GLOW.offAboveDaylight,daylight);
}
let cabinGlowShown=0;
// Once per drawn frame: every cabin shares these two materials, so this lights all of them.
function updateCabinGlow(){
  const level=cabinGlowLevel(SIM.env.sky.daylight);
  if(level===cabinGlowShown)return;
  cabinGlowShown=level;
  cabinMats.glass.emissiveIntensity=level*CABIN_GLOW.emissiveIntensity;
  cabinMats.halo.opacity=level*CABIN_GLOW.haloOpacity;
  cabinMats.halo.visible=level>0;
}
SIM.on('render',updateCabinGlow);

/* ---- building blocks: every part is a box added to a list of [geometry, colour] ---- */
function cabinBox(parts,color,x0,x1,y0,y1,z0,z1){
  const g=new THREE.BoxGeometry(x1-x0,y1-y0,z1-z0);
  g.translate((x0+x1)/2,(y0+y1)/2,(z0+z1)/2);
  parts.push([g,color]);
}
// A square beam from one point to another (a diagonal brace).
const _beamAxis=new THREE.Vector3(1,0,0),_beamDir=new THREE.Vector3(),_beamTurn=new THREE.Quaternion(),_beamMatrix=new THREE.Matrix4();
function cabinBeam(parts,color,ax,ay,az,bx,by,bz,thickness){
  _beamDir.set(bx-ax,by-ay,bz-az);
  const g=new THREE.BoxGeometry(_beamDir.length(),thickness,thickness);
  _beamTurn.setFromUnitVectors(_beamAxis,_beamDir.normalize());
  g.applyMatrix4(_beamMatrix.makeRotationFromQuaternion(_beamTurn));
  g.translate((ax+bx)/2,(ay+by)/2,(az+bz)/2);
  parts.push([g,color]);
}
// A post from the ground (or the sea bed, as deep as it is worth drawing) up to `top`.
function cabinPost(parts,frame,x,z,top,thickness){
  const half=thickness/2;
  const foot=Math.max(frame.ground(x,z)-CABIN_LOOK.postFootingM,CABIN_LOOK.deepestPostM);
  if(top-foot<0.05)return;
  cabinBox(parts,cabinColors.post,x-half,x+half,foot,top,z-half,z+half);
}

/* ---- the frame: where things are for one cabin ---- */
// Everything the part builders need: the drawn ground in model space and the key heights and distances. look: the
// main building's (js/core/outpost-model.js outpostHouseLook): its footprint; its front wall is the cabin's.
function cabinFrame(site,groundAt,look){
  const rule=cabinSites.rule;
  const dirX=Math.cos(site.waterAngle),dirZ=Math.sin(site.waterAngle);
  const ground=(x,z)=>groundAt(site.x+x*dirZ+z*dirX,site.z-x*dirX+z*dirZ);
  const frontZ=rule.cabinDepthM/2,widthM=look?look.widthM:rule.cabinWidthM,depthM=look?look.depthM:rule.cabinDepthM;
  const frame={
    ground,
    halfWidth:widthM/2,
    frontZ,
    backZ:frontZ-depthM,
    porchFrontZ:frontZ+rule.porchDepthM,
    dockEndZ:Math.hypot(site.dockX-site.x,site.dockZ-site.z),
    deckY:rule.dockDeckM,        // the pier
    headDeckY:site.deckY,        // the head (a floating head's above the water it floats on)
    floorY:site.floorY,
  };
  frame.floorY=Math.max(site.floorY,highestGroundUnderBody(frame)+CABIN_LOOK.groundClearanceM);
  return frame;
}
// The highest (pick Math.max) or lowest (Math.min) drawn ground under the cabin body.
function groundUnderBody(frame,pick,start){
  const STEPS=4;
  let found=start;
  for(let j=0;j<=STEPS;j++){
    for(let i=0;i<=STEPS;i++){
      const x=-frame.halfWidth+2*frame.halfWidth*i/STEPS;
      const z=frame.backZ+(frame.frontZ-frame.backZ)*j/STEPS;
      found=pick(found,frame.ground(x,z));
    }
  }
  return found;
}
function highestGroundUnderBody(frame){return groundUnderBody(frame,Math.max,-Infinity);}
function lowestGroundUnderBody(frame){return groundUnderBody(frame,Math.min,Infinity);}

/* ---- parts ---- */
function addCabinFloor(parts,frame){
  const L=CABIN_LOOK,edge=frame.halfWidth+L.floorOverhangM;
  cabinBox(parts,cabinColors.deck,-edge,edge,frame.floorY-L.floorThicknessM,frame.floorY,frame.backZ-L.floorOverhangM,frame.porchFrontZ);
}
// Posts under the floor, three abreast (more under a wide building). Where they are tall, the outer faces get cross braces.
function addCabinPosts(parts,frame){
  const L=CABIN_LOOK,inset=L.postThicknessM/2;
  const top=frame.floorY-L.floorThicknessM;
  const across=frame.halfWidth>3.5?4:3,columns=[];
  for(let i=0;i<across;i++)columns.push(-frame.halfWidth+inset+(2*frame.halfWidth-2*inset)*i/(across-1));
  const rows=[frame.backZ+inset,(frame.backZ+frame.frontZ)/2,frame.frontZ-inset,frame.porchFrontZ-inset];
  for(const z of rows){
    for(const x of columns)cabinPost(parts,frame,x,z,top,L.postThicknessM);
  }
  const front=rows[rows.length-1];
  for(let i=0;i+1<columns.length;i++)addCabinCrossBrace(parts,frame,columns[i],front,columns[i+1],front,top);
  for(const x of [columns[0],columns[columns.length-1]]){
    for(let j=0;j+1<rows.length;j++)addCabinCrossBrace(parts,frame,x,rows[j],x,rows[j+1],top);
  }
}
// An X of two diagonals between neighbouring posts at (ax, az) and (bx, bz), when they stand tall enough to need it.
function addCabinCrossBrace(parts,frame,ax,az,bx,bz,top){
  const L=CABIN_LOOK,BRACE_INSET_M=0.15;
  const foot=Math.max(frame.ground(ax,az),frame.ground(bx,bz),0)+BRACE_INSET_M;
  const head=top-BRACE_INSET_M;
  if(head-foot<L.braceMinHeightM)return;
  cabinBeam(parts,cabinColors.post,ax,foot,az,bx,head,bz,L.braceThicknessM);
  cabinBeam(parts,cabinColors.post,ax,head,az,bx,foot,bz,L.braceThicknessM);
}
// Posts carrying the porch roof (roof: js/core/outpost-model.js porchRoofOf, or null), and a rail around the porch
// with an opening for the steps.
function addCabinPorch(parts,frame,roof){
  const L=CABIN_LOOK,y=frame.floorY,t=L.railThicknessM;
  const x=frame.halfWidth+L.floorOverhangM-t,z=frame.porchFrontZ-t;
  const railY=y+L.railHeightM;
  for(const sign of [-1,1]){
    if(roof)cabinBox(parts,cabinColors.post,sign*x-t,sign*x+t,y,roof.frontY-OUTPOST_LOOK.porchRoof.thickM,z-t,z+t);
    cabinBox(parts,cabinColors.deck,sign*x-t/2,sign*x+t/2,railY-t,railY,frame.frontZ,z);
    const gap=sign*L.stepsGapHalfWidthM;
    cabinBox(parts,cabinColors.deck,Math.min(gap,sign*x),Math.max(gap,sign*x),railY-t,railY,z-t/2,z+t/2);
    cabinBox(parts,cabinColors.post,gap-t/2,gap+t/2,y,railY,z-t/2,z+t/2);
    if(!roof)cabinBox(parts,cabinColors.post,sign*x-t/2,sign*x+t/2,y,railY,z-t/2,z+t/2);
  }
}

/* ---- steps and dock ---- */
// The ground the walk has to clear at distance z from the cabin: the highest point across its width.
function walkGround(frame,z){
  const half=DOCK_CFG.deck.widthM/2;
  return Math.max(frame.ground(-half,z),frame.ground(0,z),frame.ground(half,z));
}
// Deck height of every tread from the porch to the dock end (or endZ: where the straight walk along the dock line ends). The walk comes down from the porch as
// steps, never climbs again toward the water, clears the ground and levels out at dock height.
function walkLevels(frame,endZ){
  const L=CABIN_LOOK,riser=L.treadDepthM*L.stairSlope;
  const count=Math.max(1,Math.ceil(((endZ==null?frame.dockEndZ:endZ)-frame.porchFrontZ)/L.treadDepthM));
  const levels=new Array(count);
  let neededSeaward=frame.deckY;
  for(let i=count-1;i>=0;i--){
    const z=frame.porchFrontZ+(i+0.5)*L.treadDepthM;
    const overGround=walkGround(frame,z)+L.walkClearanceM;
    const risersUp=Math.max(0,Math.ceil((overGround-frame.deckY)/riser));
    neededSeaward=Math.max(neededSeaward,frame.deckY+risersUp*riser);
    const stairLine=frame.floorY-(i+1)*riser;
    levels[i]=Math.min(frame.floorY,Math.max(neededSeaward,stairLine));
  }
  return levels;
}
// Where the planked pier starts: the first tread of the last run (the walk at its final height, out to the head).
function pierStartIndex(levels){
  let i=levels.length-1;
  while(i>0&&levels[i-1]===levels[levels.length-1])i--;
  return i;
}
// The steps and landings from the porch down to the pier (treads 0 .. end-1), stopping short of the dock head:
// single treads as solid boards, landings planked like the dock (into dockParts, drawn with it).
function addWalkDeck(parts,dockParts,frame,levels,end,stopZ){
  const L=CABIN_LOOK,half=DOCK_CFG.deck.widthM/2;
  let runStart=0;
  for(let i=1;i<=end;i++){
    if(i<end&&levels[i]===levels[runStart])continue;
    const z0=frame.porchFrontZ+runStart*L.treadDepthM,z1=Math.min(stopZ,frame.porchFrontZ+i*L.treadDepthM);
    if(z1>z0){
      if(z1-z0>=L.landingPlanksFromM)addPlankDeck(dockParts,DOCK_CFG,-half,half,z0,z1,levels[runStart],false,runStart);
      else cabinBox(parts,cabinColors.tread,-half,half,levels[runStart]-L.walkThicknessM,levels[runStart],z0,z1);
    }
    runStart=i;
  }
}
// Posts under the steps, up to where the pier's own piles take over.
function addWalkPosts(parts,frame,levels,endZ){
  const L=CABIN_LOOK,x=DOCK_CFG.deck.widthM/2-L.postThicknessM/2;
  for(let z=frame.porchFrontZ+L.walkPostSpacingM/2;z<endZ;z+=L.walkPostSpacingM){
    const tread=Math.min(levels.length-1,Math.floor((z-frame.porchFrontZ)/L.treadDepthM));
    const top=levels[tread]-L.walkThicknessM;
    cabinPost(parts,frame,-x,z,top,L.postThicknessM*0.8);
    cabinPost(parts,frame,x,z,top,L.postThicknessM*0.8);
  }
}

/* ---- the dock's plan, from the record ---- */
// A world point of the record (dockWalk) in the cabin's model space.
function siteModelPoint(site,p){
  const dirX=Math.cos(site.waterAngle),dirZ=Math.sin(site.waterAngle),dx=p.x-site.x,dz=p.z-site.z;
  return {x:dx*dirZ-dz*dirX,y:p.y,z:dx*dirX+dz*dirZ};
}
// Where the parts of the record's dock go (model space): { style, headZ, headZ0, shoreZ, walkEndZ (where the straight
// walk along the dock line ends: the steps and the pier up to there), jogZ, offsetX (an L-shaped pier: its corner and
// the line of its outer run, read from the record's walk), rampTopZ (a pontoon: where the ramp leaves the pier) }.
function cabinDockPlan(site,frame){
  const rule=cabinSites.rule,half=DOCK_CFG.deck.widthM/2;
  const style=site.dock||'jetty',headZ=frame.dockEndZ,headZ0=headZ-DOCK_CFG.head.depthM/2;
  const plan={style,headZ,headZ0,shoreZ:Math.hypot(site.shoreX-site.x,site.shoreZ-site.z),walkEndZ:headZ0,jogZ:null,offsetX:null,rampTopZ:null};
  if(style==='lpier'){
    const walk=(site.dockWalk||[]).map(p=>siteModelPoint(site,p));
    const corner=walk.findIndex(p=>Math.abs(p.x)>0.5);
    plan.jogZ=corner>0?walk[corner-1].z:plan.shoreZ+rule.lJogPastShoreM;
    plan.offsetX=corner>0?walk[corner].x:rule.lOffsetM;
    plan.walkEndZ=plan.jogZ-half;
  } else if(style==='pontoon'){
    plan.rampTopZ=headZ0-rule.rampM;
    plan.walkEndZ=plan.rampTopZ-DOCK_LOOKS.pontoon.landingM;
  }
  return plan;
}

/* ---- putting it together ---- */
const CABIN_NO_COLOR=new THREE.Color(1,1,1);
// One geometry from a list of [geometry, colour] parts and, optionally, the parts of a dock layout list.
function cabinGeometry(parts,dockParts){
  const hasDock=dockParts&&dockParts.length;
  if(!parts.length)return dockGeometry(hasDock?dockParts:[]);
  const merged=mergeGeos(parts.map(([g,color])=>[g,color||CABIN_NO_COLOR]));
  parts.forEach(([g])=>g.dispose());
  return hasDock?concatDockGeometries([merged,dockGeometry(dockParts)]):merged;
}
function addCabinMesh(group,geometry,material,castShadow){
  const mesh=new THREE.Mesh(geometry,material);
  mesh.castShadow=castShadow!==false;
  mesh.receiveShadow=true;
  group.add(mesh);
  return geometry;
}
// The seed of a site's plank tones and its look: the same cabin always looks the same.
function cabinSeed(site){
  return ((site.cx*73856093)^(site.cz*19349663))&0xffff;
}
// The look of a site's main building (js/core/outpost-model.js).
function cabinHouseLook(site){
  return outpostHouseLook(site,cabinSites.rule,cabinSeed(site));
}
// Where the drawn shore at model x meets the water, searching out from behind the waterline of the record.
function drawnWaterline(frame,shoreZ){
  return x=>{
    const STEP_M=0.5;
    for(let z=shoreZ-16;z<=shoreZ+8;z+=STEP_M){
      if(frame.ground(x,z)>=0.2&&frame.ground(x,z+STEP_M)<0.2)return z+STEP_M/2;
    }
    return null;
  };
}
// The main building and what stands beside it, fitted to the drawn ground (js/core/outpost-model.js).
function cabinHouse(site,frame,look,detail){
  return layoutOutpostHouse(look,{
    floorY:frame.floorY,frontZ:frame.frontZ,ground:frame.ground,detail,
    boathouseSideM:cabinSites.rule.boathouseSideM,
    waterlineAt:drawnWaterline(frame,Math.hypot(site.shoreX-site.x,site.shoreZ-site.z)),
    porchFrontZ:frame.porchFrontZ,halfWidth:frame.halfWidth+CABIN_LOOK.floorOverhangM,
  });
}

/* ---- what stands at the site besides the cabin (js/core/settlement-model.js) ---- */
// The settlement of a site in the cabin's model space: houses, a tower, a camp's gear, moored boats, the trawler.
function siteSettlement(site,frame,detail){
  const headZ0=frame.dockEndZ-DOCK_CFG.head.depthM/2;
  return layoutSettlement(site,cabinSites.rule,{ground:frame.ground,headZ0,seed:cabinSeed(site),detail});
}
// Makes a settlement solid, each building, boat and tower by itself (so only those near the aircraft are looked at),
// and lights its beacons (js/core/landmark-view.js).
// What a pilot has struck who flies into something of a site (the crash reason), by the site's kind.
const SETTLEMENT_STRUCK={village:'a building',lighthouse:'the lighthouse',logging:'the logging camp',research:'the research station',boat:'the fishing boat'};
function finishSettlement(group,settlement,site){
  for(const solid of settlement.solids)registerDockSolids(group,{timber:[solid]},SETTLEMENT_STRUCK[site.kind]||'a building');
  for(const beacon of settlement.beacons)addBeaconLight(group,beacon);
}
// A site of kind 'boat': no cabin and no dock, the trawler at anchor (its middle at the record's x, z). The same
// model near and far, with less detail far away.
function buildAnchoredBoat(site,groundAt,detail){
  const frame=cabinFrame(site,groundAt);
  const settlement=siteSettlement(site,frame,detail);
  const group=new THREE.Group();
  group.rotation.y=Math.PI/2-site.waterAngle;
  group.userData.far=!detail;
  const geometries=[addCabinMesh(group,dockGeometry(settlement.shell),cabinMats.timber,detail)];
  if(settlement.glass.length)geometries.push(addCabinMesh(group,dockGeometry(settlement.glass),cabinMats.glass,detail));
  if(detail)finishSettlement(group,settlement,site);
  return {group,geometries};
}

/* ---- the floating head ---- */
// A pontoon's head rides the waves at its middle (it heaves; it does not tilt), and the ramp down to it turns about
// its hinge to keep resting on it.
const CABIN_FLOATS=[]; // { float, ramp, x, z (world, the head's middle), deckY, pierY, reach }
// How far a floating head whose middle is at world (x, z) rides above where it lies on still water, now (m).
function cabinFloatHeave(x,z){
  return waveHeight(x,z,st.time)*DOCK_CFG.home.bobScale;
}
function updateCabinFloats(){
  for(let i=CABIN_FLOATS.length-1;i>=0;i--){
    const f=CABIN_FLOATS[i];
    if(!dockPlacement(f.float,_cabinFloatPlace)){
      if(f.attached)CABIN_FLOATS.splice(i,1); // its chunk went
      continue;
    }
    f.attached=true;
    const bob=cabinFloatHeave(f.x,f.z);
    f.float.position.y=bob;
    f.ramp.rotation.x=Math.atan2(f.pierY-(f.deckY+bob),f.reach);
  }
}
const _cabinFloatPlace={x:0,y:0,z:0,yaw:0};
SIM.on('render',updateCabinFloats);
// The pontoon head and its ramp, added to the cabin's group: two groups of their own (one mesh each: the lamp stands
// on the pier), the head solid where it is. Returns their geometries.
function addCabinFloat(group,site,dock,plan,pierY){
  const float=dockGroup(dock.float),ramp=dockGroup(dock.ramp);
  ramp.group.position.set(0,pierY,plan.rampTopZ);
  group.add(float.group,ramp.group);
  const reach=plan.headZ0-plan.rampTopZ+DOCK_LOOKS.ramp.landingM/2;
  CABIN_FLOATS.push({float:float.group,ramp:ramp.group,x:site.dockX,z:site.dockZ,deckY:site.deckY,pierY,reach,attached:false});
  ramp.group.rotation.x=Math.atan2(pierY-site.deckY,reach);
  return float.geometries.concat(ramp.geometries);
}

// The model of one cabin. `site` is its cabin record, `groundAt(x, z)` the height of the ground as drawn at a
// world position. Returns { group, geometries }: place the group at the cabin's x,z (y = 0) in the chunk.
function buildCabin(site,groundAt){
  if(site.kind==='boat')return buildAnchoredBoat(site,groundAt,true);
  const look=cabinHouseLook(site),frame=cabinFrame(site,groundAt,look),plan=cabinDockPlan(site,frame);
  const timber=[];
  addCabinFloor(timber,frame);
  addCabinPosts(timber,frame);
  const house=cabinHouse(site,frame,look,true);
  addCabinPorch(timber,frame,house.porchRoof);
  // the walk down from the porch, then the dock (js/core/dock-model.js) out to the head
  const levels=walkLevels(frame,plan.walkEndZ),pierStart=pierStartIndex(levels);
  const pierZ0=frame.porchFrontZ+pierStart*CABIN_LOOK.treadDepthM,pierY=levels[levels.length-1];
  const dress=dockLookOf(cabinSeed(site));
  const dock=layoutCabinDock({
    style:plan.style,pierZ0,pierY,headZ:frame.dockEndZ,deckY:plan.style==='pontoon'?site.deckY:frame.deckY,ground:frame.ground,seed:cabinSeed(site),
    jogZ:plan.jogZ,offsetX:plan.offsetX,rampTopZ:plan.rampTopZ,tones:dress.tones,props:dress.props,stoneTones:dress.stoneTones,
  },DOCK_CFG);
  addWalkDeck(timber,dock,frame,levels,pierStart,plan.walkEndZ);
  addWalkPosts(timber,frame,levels,Math.min(pierZ0,plan.walkEndZ));

  const settlement=siteSettlement(site,frame,true);
  const group=new THREE.Group();
  group.rotation.y=Math.PI/2-site.waterAngle;
  const shells=dock.timber.concat(dock.shell,house.layout.shell,settlement.shell);
  const geometries=[addCabinMesh(group,cabinGeometry(timber,shells),cabinMats.timber)];
  for(const [parts,material] of [[dock.roof.concat(house.layout.roof,settlement.roof),cabinMats.roof],[dock.glass.concat(house.layout.glass,settlement.glass),cabinMats.glass]]){
    if(parts.length)geometries.push(addCabinMesh(group,dockGeometry(parts),material));
  }
  if(dock.lamp)dockHalo(group,dock.lamp);
  registerDockSolids(group,dock); // the dock is solid (js/core/dock-collision.js); the cabin's group is the dock's space
  if(dock.float)geometries.push(...addCabinFloat(group,site,dock,plan,pierY));
  registerDockSolids(group,{timber:house.layout.solids},site.kind==='lighthouse'?'the lighthouse':'a building');
  for(const beacon of house.layout.beacons)addBeaconLight(group,beacon);
  finishSettlement(group,settlement,site);
  return {group,geometries};
}

// The far level of detail, for chunks too coarse to fit the full model to (their ground is rough): the main building
// with little detail on a block from below the drawn ground, and the dock as slabs along its walk. Three draw calls
// (and its settlement's glass), no shadow of its own. Returns { group, geometries } like buildCabin.
function buildFarCabin(site,groundAt){
  if(site.kind==='boat')return buildAnchoredBoat(site,groundAt,false);
  const look=cabinHouseLook(site),frame=cabinFrame(site,groundAt,look),plan=cabinDockPlan(site,frame),FAR_FOOTING_M=1;
  const house=cabinHouse(site,frame,look,false);
  const dock=layoutFarDock({
    style:plan.style,shoreZ:plan.shoreZ,headZ:plan.headZ,deckY:plan.style==='pontoon'?site.deckY:frame.deckY,pierY:frame.deckY,
    jogZ:plan.jogZ,offsetX:plan.offsetX,rampTopZ:plan.rampTopZ,
  },DOCK_CFG);
  // the plinth: from below the ground to the floor, under the building and its porch
  dockBox(dock.timber,DOCK_CFG.far.wallTone,-frame.halfWidth,frame.halfWidth,lowestGroundUnderBody(frame)-FAR_FOOTING_M,frame.floorY,frame.backZ,frame.porchFrontZ);
  const settlement=siteSettlement(site,frame,false);
  const group=new THREE.Group();
  group.rotation.y=Math.PI/2-site.waterAngle;
  group.userData.far=true;
  const geometries=[addCabinMesh(group,dockGeometry(dock.timber.concat(house.layout.shell,settlement.shell)),cabinMats.timber,false)];
  for(const [parts,material] of [[house.layout.roof.concat(settlement.roof),cabinMats.roof],[house.layout.glass.concat(settlement.glass),cabinMats.glass]]){
    if(parts.length)geometries.push(addCabinMesh(group,dockGeometry(parts),material,false));
  }
  for(const beacon of house.layout.beacons.concat(settlement.beacons))addBeaconLight(group,beacon);
  return {group,geometries};
}
