'use strict';
/* js/core/settlement-model.js: what stands at a site besides its cabin and dock, as plain numbers; pure logic (no
   DOM, no THREE, no sim; unit-tested in Node). A site's kind (js/core/cabin-sites.js) decides:
     village     houses in red, ochre, white, blue and green on the lots, a white church when there is room, and small
                 fishing boats moored along the pier
     lighthouse  the tower on the nearest lot (its lantern glows at dusk, its beam turns at night), a store beside it
     logging     log piles, an open sawmill shed, a skidder, a second bunkhouse, a raft of logs afloat by the pier
     research    a radio mast and a radome, solar panels and a weather screen
     boat        no cabin and no dock: a trawler at anchor, the berth alongside its working deck
   Everything is laid out in the cabin's model space (origin at the cabin centre at sea level, x along the shore, +z
   toward the water along the dock, y above the sea) with the kit of js/core/structure-model.js, so it is merged
   into the cabin's own meshes: a village costs no draw call more than a cabin. */

const SETTLEMENT_LOOK={
  houseTones:['red','ochre','white','red','blue','white','green','ochre'], // by lot, turned by the site's seed
  houseWidthsM:[6.4,7.2,6,6.8],
  houseDepthM:5.2,
  houseWallM:3.1,
  tallHouseWallM:5.3,      // every fourth house has an upper floor
  houseRiseM:2.1,
  churchFromLots:6,        // a village with this many lots has a church on the one farthest inland
  boatDepthM:0.9,          // water this deep or deeper for a moored boat
  boatBesidePierM:2.75,    // from the pier's centre line to a moored boat's
  boatSpacingM:8.6,        // between boats along the pier
  boatsMax:3,
  towerHeightM:17,         // the station's lighthouse, plinth to gallery
  mastHeightM:16,
  cabinWalls:{village:'red',lighthouse:'white',research:'orange',logging:'tar'}, // the site's own cabin, by kind
};

// A small repeatable choice: integer 0..n-1 from a seed and an index.
function settlementPick(seed,i,n){
  let h=Math.imul(i+1,0x9e3779b1)^Math.imul(seed+11,0x85ebca77);
  h=Math.imul(h^(h>>>15),0x2c1b3c6d);
  h=(h^(h>>>13))>>>0;
  return h%n;
}

// A site's lots in the cabin's model space: [{ x, z, row, column }], in the record's order (nearest first).
function settlementLots(site){
  const dirX=Math.cos(site.waterAngle),dirZ=Math.sin(site.waterAngle);
  return (site.lots||[]).map(lot=>{
    const dx=lot.x-site.x,dz=lot.z-site.z;
    return {x:dx*dirZ-dz*dirX,z:dx*dirX+dz*dirZ,row:lot.row,column:lot.column};
  });
}

// The wall colour of the site's own cabin (sRGB hex), or null for the plain cabin's.
function settlementCabinTone(kind){
  const name=SETTLEMENT_LOOK.cabinWalls[kind];
  return name?STRUCTURE_TONES[name]:null;
}

/* ---- village ---- */
// Which lot gets the church: the one farthest inland (the middle one of those), or -1 in a small village.
function villageChurchLot(lots){
  if(lots.length<SETTLEMENT_LOOK.churchFromLots)return -1;
  let best=-1;
  for(let i=0;i<lots.length;i++){
    const better=best<0||lots[i].row>lots[best].row||(lots[i].row===lots[best].row&&Math.abs(lots[i].column)<Math.abs(lots[best].column));
    if(lots[i].row>0&&better)best=i;
  }
  return best;
}
function addVillageHouse(layout,lot,index,spec){
  const S=SETTLEMENT_LOOK,T=STRUCTURE_TONES;
  const tone=S.houseTones[(index+spec.seed)%S.houseTones.length];
  const tall=settlementPick(spec.seed,index,4)===0;
  addHouse(layout,{
    x:lot.x,z:lot.z,
    widthM:S.houseWidthsM[settlementPick(spec.seed,index+40,S.houseWidthsM.length)],
    depthM:S.houseDepthM,
    wallM:tall?S.tallHouseWallM:S.houseWallM,
    riseM:S.houseRiseM,
    wallTone:T[tone],
    roofTone:settlementPick(spec.seed,index+80,3)===0?T.tile:null,
    ridgeAlongX:settlementPick(spec.seed,index+120,3)!==0,
    ground:spec.ground,detail:spec.detail,
  });
}
// Small boats moored along the pier, shoreward of the head, on alternate sides, where the water is deep enough.
function addHarbourBoats(layout,spec){
  const S=SETTLEMENT_LOOK,T=STRUCTURE_TONES,tones=[T.hullGreen,T.white,T.hullBlue,T.hullRed];
  let placed=0;
  for(let k=0;placed<S.boatsMax&&k<4;k++){
    const side=k%2?1:-1;
    const z=spec.headZ0-4.6-Math.floor(k/2)*S.boatSpacingM,x=side*S.boatBesidePierM;
    if(spec.ground(x,z-3.7)>-S.boatDepthM||spec.ground(x*1.4,z)>-S.boatDepthM)continue;
    addSmallBoat(layout,{x,z,yaw:side*Math.PI/2,tone:tones[(k+spec.seed)%tones.length],detail:spec.detail});
    placed++;
  }
  return placed;
}
function layoutVillage(layout,lots,spec){
  const church=villageChurchLot(lots);
  lots.forEach((lot,i)=>{
    if(i===church)addChurch(layout,{x:lot.x,z:lot.z,ground:spec.ground,detail:spec.detail});
    else addVillageHouse(layout,lot,i,spec);
  });
  addHarbourBoats(layout,spec);
}

/* ---- lighthouse station ---- */
function layoutLighthouseStation(layout,lots,spec){
  const T=STRUCTURE_TONES,lot=lots[0],REACH=3.4;
  const under=footprintGround(spec.ground,lot.x-REACH,lot.x+REACH,lot.z-REACH,lot.z+REACH);
  addLighthouseTower(layout,{x:lot.x,z:lot.z,groundLow:under.low,groundHigh:under.high,heightM:SETTLEMENT_LOOK.towerHeightM,detail:spec.detail});
  if(lots[1])addHouse(layout,{x:lots[1].x,z:lots[1].z,widthM:4.4,depthM:3.6,wallM:2.4,riseM:1.2,wallTone:T.red,roofTone:null,
    ridgeAlongX:true,ground:spec.ground,detail:spec.detail,chimney:false});
}

/* ---- logging camp ---- */
// A raft of logs afloat beside the pier, where there is water for it.
function addLogRaft(layout,spec){
  const T=STRUCTURE_TONES,LOGS=7,R=0.32,LENGTH=7,x=3.6,z=spec.headZ0-5.2;
  if(spec.ground(x,z-LENGTH/2)>-0.8)return;
  const marks=structureMarks(layout);
  for(let i=0;i<LOGS;i++)addLyingLog(layout.shell,T.log,T.logEnd,-LENGTH/2+(i%2)*0.5,LENGTH/2+(i%2)*0.5,0.06,(i-(LOGS-1)/2)*R*2.05,R,spec.detail?6:4);
  layout.solids.push({kind:'box',x0:-LENGTH/2,x1:LENGTH/2+0.5,y0:-0.4,y1:0.4,z0:-LOGS*R,z1:LOGS*R,yaw:0,roll:0});
  moveStructure(layout,marks,x,0,z,Math.PI/2);
}
function layoutLoggingCamp(layout,lots,spec){
  const T=STRUCTURE_TONES,groundAt=lot=>spec.ground(lot.x,lot.z);
  const first=lots[0];
  addLogPile(layout,first.x,first.z-1.9,Math.min(groundAt(first),spec.ground(first.x,first.z-1.9)),7,4,spec.detail);
  addLogPile(layout,first.x+0.6,first.z+1.9,Math.min(groundAt(first),spec.ground(first.x,first.z+1.9)),6.4,3,spec.detail);
  if(lots[1])addOpenShed(layout,lots[1].x,lots[1].z,spec.ground,7.5,5,spec.detail);
  if(lots[2]){
    addSkidder(layout,lots[2].x-1.5,lots[2].z+2,spec.ground(lots[2].x-1.5,lots[2].z+2));
    addLogPile(layout,lots[2].x,lots[2].z-2,spec.ground(lots[2].x,lots[2].z-2),6,3,spec.detail);
  }
  if(lots[3])addHouse(layout,{x:lots[3].x,z:lots[3].z,widthM:7,depthM:5,wallM:2.9,riseM:1.8,wallTone:T.tar,roofTone:T.rust,
    ridgeAlongX:true,ground:spec.ground,detail:spec.detail});
  addLogRaft(layout,spec);
}

/* ---- research hut ---- */
function layoutResearchStation(layout,lots,spec){
  const first=lots[0],REACH=2.4;
  const under=footprintGround(spec.ground,first.x-3-REACH,first.x-3+REACH,first.z-REACH,first.z+REACH);
  addRadome(layout,first.x-3,first.z,under.low,under.high,2.2);
  addMast(layout,first.x+2.5,first.z-1,spec.ground(first.x+2.5,first.z-1),SETTLEMENT_LOOK.mastHeightM,spec.detail);
  const second=lots[1]||{x:first.x+3,z:first.z+3};
  addSolarArray(layout,second.x,second.z+1,spec.ground(second.x,second.z+1),lots[1]?4:2);
  if(lots[1]&&spec.detail)addWeatherStation(layout,second.x-2,second.z-2.5,spec.ground(second.x-2,second.z-2.5));
}

/* ---- the anchored boat ---- */
// The trawler across the dock line, its middle at the origin, and its mooring buoy off the bow.
function layoutAnchoredBoat(layout,site,rule,spec){
  const T=STRUCTURE_TONES,bowToMinusX=spec.seed%2===0;
  addTrawler(layout,{x:0,z:0,yaw:bowToMinusX?0:Math.PI,lengthM:rule.boatLengthM,beamM:rule.boatBeamM,deckM:rule.boatDeckM,detail:spec.detail});
  const buoyX=(bowToMinusX?-1:1)*(rule.boatLengthM/2+7);
  dockPost(layout.shell,T.orange,buoyX,-1.5,-0.3,0.7,0.55,8);
  layout.solids.push({kind:'post',x:buoyX,z:-1.5,y0:-0.5,y1:0.7,r:0.55});
}

/**
 * Everything of a site but its cabin and dock: a structure layout (js/core/structure-model.js) in the cabin's model
 * space. site: the cabin record; rule: the placement rule's constants (cabinSites.rule); spec: { ground(x, z) the
 * drawn ground in model space, headZ0 (where the dock head begins), seed (integer), detail (false: the far level of
 * detail) }. Empty for a plain cabin.
 */
function layoutSettlement(site,rule,spec){
  const layout=createStructureLayout(),lots=settlementLots(site);
  if(site.kind==='boat')layoutAnchoredBoat(layout,site,rule,spec);
  else if(!lots.length)return layout;
  else if(site.kind==='village')layoutVillage(layout,lots,spec);
  else if(site.kind==='lighthouse')layoutLighthouseStation(layout,lots,spec);
  else if(site.kind==='logging')layoutLoggingCamp(layout,lots,spec);
  else if(site.kind==='research')layoutResearchStation(layout,lots,spec);
  return layout;
}
