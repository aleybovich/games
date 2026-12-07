'use strict';
/* js/core/cabin-view.js: The shoreline cabin as drawn: a cabin levelled on posts, a porch, steps
   down to a wooden dock with a cross-wise head, and windows and a dock lamp that glow at dusk.

   Where a cabin stands is decided by js/core/cabin-sites.js (the cabin record). This file only
   builds the model for a record, fitted to the ground of the chunk as it is drawn. The dock itself
   (pier, head, piles and fittings) is laid out by js/core/dock-model.js and merged into the cabin's
   meshes by js/core/dock-view.js; chunks too coarse for the full model get buildFarCabin.

   Model space: origin at the cabin centre at sea level, +z toward the water along the dock,
   x along the shore, y = height above sea level. Sizes are metres. */

/* ---- sizes that are only about looks (the footprint and the dock height are part of the site rule) ---- */
const CABIN_LOOK={
  wallHeightM:3.2,
  doorWidthM:0.9,
  doorHeightM:2,
  chimneyM:{x0:1.3,x1:1.9,z0:-1.1,z1:-0.5,bottom:3.5,top:5.7}, // above the floor, in model space
  windowWidthM:1.1,
  windowHeightM:0.9,
  windowFrameM:0.1,
  windowSillM:1.45,        // above the floor
  frontWindowOffsetM:1.6,  // the two front windows sit this far either side of the door
  paneDepthM:0.06,         // panes and frames stand this far proud of the wall
  frameDepthM:0.03,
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
  porchRoofDropM:0.55,     // the porch roof slopes down this much from the wall to its outer edge
  porchRoofOverhangM:0.3,  // past the porch front
  porchRoofSideOverhangM:0.35, // past each side wall
  porchRoofThicknessM:0.1,
  porchRoofBelowEavesM:0.15, // the lean-to meets the wall this far below the eaves (under the hip roof)
  porchPostBelowEavesM:0.2,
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

/* ---- materials: the original palette; all timber shares one vertex-coloured material ---- */
const cabinColors={
  wall:lin(0x6e4a2e),
  trim:lin(0xe8e2d4),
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
// Everything the part builders need: the drawn ground in model space and the key heights and distances.
function cabinFrame(site,groundAt){
  const rule=cabinSites.rule;
  const dirX=Math.cos(site.waterAngle),dirZ=Math.sin(site.waterAngle);
  const ground=(x,z)=>groundAt(site.x+x*dirZ+z*dirX,site.z-x*dirX+z*dirZ);
  const halfWidth=rule.cabinWidthM/2,halfDepth=rule.cabinDepthM/2;
  const wallTone=settlementCabinTone(site.kind);
  const frame={
    ground,
    wallColor:wallTone==null?cabinColors.wall:dockTone(wallTone),
    halfWidth,
    halfDepth,
    porchFrontZ:halfDepth+rule.porchDepthM,
    dockEndZ:Math.hypot(site.dockX-site.x,site.dockZ-site.z),
    deckY:rule.dockDeckM,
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
      const z=-frame.halfDepth+2*frame.halfDepth*j/STEPS;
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
  cabinBox(parts,cabinColors.deck,-edge,edge,frame.floorY-L.floorThicknessM,frame.floorY,-frame.halfDepth-L.floorOverhangM,frame.porchFrontZ);
}
// Posts under the floor, three abreast. Where they are tall, the outer faces get cross braces.
function addCabinPosts(parts,frame){
  const L=CABIN_LOOK,inset=L.postThicknessM/2;
  const top=frame.floorY-L.floorThicknessM;
  const columns=[-frame.halfWidth+inset,0,frame.halfWidth-inset];
  const rows=[-frame.halfDepth+inset,0,frame.halfDepth-inset,frame.porchFrontZ-inset];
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
function addCabinWalls(parts,frame){
  const L=CABIN_LOOK,y=frame.floorY,chimney=L.chimneyM;
  cabinBox(parts,frame.wallColor,-frame.halfWidth,frame.halfWidth,y,y+L.wallHeightM,-frame.halfDepth,frame.halfDepth);
  // door, in the middle of the front wall
  const halfDoor=L.doorWidthM/2;
  cabinBox(parts,cabinColors.trim,-halfDoor,halfDoor,y,y+L.doorHeightM,frame.halfDepth,frame.halfDepth+L.paneDepthM);
  cabinBox(parts,cabinColors.trim,chimney.x0,chimney.x1,y+chimney.bottom,y+chimney.top,chimney.z0,chimney.z1);
}
// Window panes go to the glowing material, their frames to the timber. Two on the front, one on each side.
function addCabinWindows(timber,glass,frame){
  const L=CABIN_LOOK,half=L.windowWidthM/2,rim=L.windowFrameM;
  const y0=frame.floorY+L.windowSillM,y1=y0+L.windowHeightM;
  const front=frame.halfDepth,side=frame.halfWidth;
  for(const x of [-L.frontWindowOffsetM,L.frontWindowOffsetM]){
    cabinBox(glass,null,x-half,x+half,y0,y1,front,front+L.paneDepthM);
    cabinBox(timber,cabinColors.trim,x-half-rim,x+half+rim,y0-rim,y1+rim,front,front+L.frameDepthM);
  }
  for(const sign of [-1,1]){
    const pane=[sign*side,sign*(side+L.paneDepthM)].sort((a,b)=>a-b);
    const trim=[sign*side,sign*(side+L.frameDepthM)].sort((a,b)=>a-b);
    cabinBox(glass,null,pane[0],pane[1],y0,y1,-half,half);
    cabinBox(timber,cabinColors.trim,trim[0],trim[1],y0-rim,y1+rim,-half-rim,half+rim);
  }
}
// The hipped roof of the original cabin, plus a lean-to over the porch.
const CABIN_HIP_ROOF={baseRadiusM:4.6,heightM:2.2,stretchX:1.05,stretchZ:0.85}; // the original cabin's roof: a stretched four-sided cone
function addCabinRoof(roofing,frame){
  const L=CABIN_LOOK,R=CABIN_HIP_ROOF,eaves=frame.floorY+L.wallHeightM;
  const APEX_RADIUS_M=0.001;
  const hip=new THREE.CylinderGeometry(APEX_RADIUS_M,R.baseRadiusM,R.heightM,4,1);
  hip.rotateY(Math.PI/4);
  hip.scale(R.stretchX,1,R.stretchZ);
  hip.translate(0,eaves+R.heightM/2,0);
  roofing.push([hip,null]);
  const depth=frame.porchFrontZ-frame.halfDepth+L.porchRoofOverhangM;
  const width=2*(frame.halfWidth+L.porchRoofSideOverhangM);
  const leanTo=new THREE.BoxGeometry(width,L.porchRoofThicknessM,Math.hypot(depth,L.porchRoofDropM));
  leanTo.rotateX(Math.atan2(L.porchRoofDropM,depth));
  leanTo.translate(0,eaves-L.porchRoofBelowEavesM-L.porchRoofDropM/2,frame.halfDepth+depth/2);
  roofing.push([leanTo,null]);
}
// Corner posts carrying the porch roof, and a rail around the porch with an opening for the steps.
function addCabinPorch(parts,frame){
  const L=CABIN_LOOK,y=frame.floorY,t=L.railThicknessM;
  const x=frame.halfWidth+L.floorOverhangM-t,z=frame.porchFrontZ-t;
  const roofY=y+L.wallHeightM-L.porchPostBelowEavesM-L.porchRoofDropM;
  const railY=y+L.railHeightM;
  for(const sign of [-1,1]){
    cabinBox(parts,cabinColors.post,sign*x-t,sign*x+t,y,roofY,z-t,z+t);
    cabinBox(parts,cabinColors.deck,sign*x-t/2,sign*x+t/2,railY-t,railY,frame.halfDepth,z);
    const gap=sign*L.stepsGapHalfWidthM;
    cabinBox(parts,cabinColors.deck,Math.min(gap,sign*x),Math.max(gap,sign*x),railY-t,railY,z-t/2,z+t/2);
    cabinBox(parts,cabinColors.post,gap-t/2,gap+t/2,y,railY,z-t/2,z+t/2);
  }
}

/* ---- steps and dock ---- */
// The ground the walk has to clear at distance z from the cabin: the highest point across its width.
function walkGround(frame,z){
  const half=DOCK_CFG.deck.widthM/2;
  return Math.max(frame.ground(-half,z),frame.ground(0,z),frame.ground(half,z));
}
// Deck height of every tread from the porch to the dock end. The walk comes down from the porch as
// steps, never climbs again toward the water, clears the ground and levels out at dock height.
function walkLevels(frame){
  const L=CABIN_LOOK,riser=L.treadDepthM*L.stairSlope;
  const count=Math.max(1,Math.ceil((frame.dockEndZ-frame.porchFrontZ)/L.treadDepthM));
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

/* ---- putting it together ---- */
const CABIN_NO_COLOR=new THREE.Color(1,1,1);
// One geometry from a list of [geometry, colour] parts and, optionally, the parts of a dock layout list.
function cabinGeometry(parts,dockParts){
  const merged=mergeGeos(parts.map(([g,color])=>[g,color||CABIN_NO_COLOR]));
  parts.forEach(([g])=>g.dispose());
  return dockParts&&dockParts.length?concatDockGeometries([merged,dockGeometry(dockParts)]):merged;
}
function addCabinMesh(group,geometry,material,castShadow){
  const mesh=new THREE.Mesh(geometry,material);
  mesh.castShadow=castShadow!==false;
  mesh.receiveShadow=true;
  group.add(mesh);
  return geometry;
}
// The seed of a site's plank tones: the same cabin always has the same planks.
function cabinSeed(site){
  return ((site.cx*73856093)^(site.cz*19349663))&0xffff;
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

// The model of one cabin. `site` is its cabin record, `groundAt(x, z)` the height of the ground as drawn at a
// world position. Returns { group, geometries }: place the group at the cabin's x,z (y = 0) in the chunk.
function buildCabin(site,groundAt){
  if(site.kind==='boat')return buildAnchoredBoat(site,groundAt,true);
  const frame=cabinFrame(site,groundAt);
  const timber=[],roofing=[],glass=[];
  addCabinFloor(timber,frame);
  addCabinPosts(timber,frame);
  addCabinWalls(timber,frame);
  addCabinWindows(timber,glass,frame);
  addCabinPorch(timber,frame);
  addCabinRoof(roofing,frame);
  // the walk down from the porch, then the dock (js/core/dock-model.js) out to the head
  const levels=walkLevels(frame),pierStart=pierStartIndex(levels);
  const pierZ0=frame.porchFrontZ+pierStart*CABIN_LOOK.treadDepthM;
  const headZ0=frame.dockEndZ-DOCK_CFG.head.depthM/2;
  const dock=layoutCabinDock({pierZ0,pierY:levels[levels.length-1],headZ:frame.dockEndZ,deckY:frame.deckY,ground:frame.ground,seed:cabinSeed(site)},DOCK_CFG);
  addWalkDeck(timber,dock,frame,levels,pierStart,headZ0);
  addWalkPosts(timber,frame,levels,Math.min(pierZ0,headZ0));

  const settlement=siteSettlement(site,frame,true);

  const group=new THREE.Group();
  group.rotation.y=Math.PI/2-site.waterAngle;
  const geometries=[
    addCabinMesh(group,cabinGeometry(timber,dock.timber.concat(settlement.shell)),cabinMats.timber),
    addCabinMesh(group,cabinGeometry(roofing,dock.roof.concat(settlement.roof)),cabinMats.roof),
    addCabinMesh(group,cabinGeometry(glass,dock.glass.concat(settlement.glass)),cabinMats.glass),
  ];
  dockHalo(group,dock.lamp);
  registerDockSolids(group,dock); // the dock is solid (js/core/dock-collision.js); the cabin's group is the dock's space
  finishSettlement(group,settlement,site);
  return {group,geometries};
}

// The far level of detail, for chunks too coarse to fit the full model to (their ground is rough): the cabin as a
// block from below the drawn ground to the eaves under its roof, and the dock as two slabs from the waterline. Two
// draw calls, no shadow of its own. Returns { group, geometries } like buildCabin.
function buildFarCabin(site,groundAt){
  if(site.kind==='boat')return buildAnchoredBoat(site,groundAt,false);
  const frame=cabinFrame(site,groundAt),FAR_FOOTING_M=1;
  const roofing=[];
  addCabinRoof(roofing,frame);
  const layout=layoutFarSite({
    halfWidth:frame.halfWidth,
    halfDepth:frame.halfDepth,
    bottomY:lowestGroundUnderBody(frame)-FAR_FOOTING_M,
    eavesY:frame.floorY+CABIN_LOOK.wallHeightM,
    shoreZ:Math.hypot(site.shoreX-site.x,site.shoreZ-site.z),
    headZ:frame.dockEndZ,
    deckY:frame.deckY,
  },DOCK_CFG);
  // the far cabin's block in the site's own wall colour, and the settlement with little detail
  const wallTone=settlementCabinTone(site.kind);
  if(wallTone!=null)layout.timber[0].tone=wallTone;
  const settlement=siteSettlement(site,frame,false);
  const group=new THREE.Group();
  group.rotation.y=Math.PI/2-site.waterAngle;
  group.userData.far=true;
  const geometries=[
    addCabinMesh(group,dockGeometry(layout.timber.concat(settlement.shell)),cabinMats.timber,false),
    addCabinMesh(group,cabinGeometry(roofing,settlement.roof),cabinMats.roof,false),
  ];
  if(settlement.glass.length)geometries.push(addCabinMesh(group,dockGeometry(settlement.glass),cabinMats.glass,false));
  for(const beacon of settlement.beacons)addBeaconLight(group,beacon);
  return {group,geometries};
}
