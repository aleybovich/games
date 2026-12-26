'use strict';
/* js/core/dock-model.js: The wooden docks as plain numbers, pure logic (no DOM, no BABYLON, no sim; unit-tested in Node).
   One look for every dock in the game: the dock below each shoreline cabin (js/core/cabin-view.js), the home dock
   on the shore by the start (js/core/home-site.js) and the supply-run docks (sim.world.addDock). A layout is a list of parts:
     { kind: 'box', x0, x1, y0, y1, z0, z1, tone, yaw?, roll? }   a box, turned about its centre (yaw about y, roll about z)
     { kind: 'post', x, z, y0, y1, r, sides, tone }               an upright n-sided post (a pile, a fuel drum)
   in model space (metres, y = height above the sea), sorted into the material it is drawn with:
     { timber: [...], roof: [...], glass: [...] }   timber is vertex coloured: wood, paint and metal alike.
   js/core/dock-view.js turns a layout into merged meshes. A layout also carries `skirt`: boxes that are not drawn,
   one under each deck, from the deck's top down and out to the faces of its fenders and caps. To the aircraft a
   deck with its skirt is one smooth block (js/core/dock-collision-model.js): a float slides along the fender face
   and never goes in under the deck, between the piles and the fender posts.

   A dock is: a plank deck on stringers, on caps across pairs of piles, out from the shore to a wider head where the
   aircraft berths; the head has bollards and cleats on its berth side, fender posts and a ladder down its face, a
   low lamp at its shoreward corner (under the wing of an aircraft alongside), crates and a fuel drum, and leaves its other shoreward corner free for a
   windsock (dockWindsockSpot). */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultDockConfig(){
  return {
    deck:{
      widthM:1.8,          // walk and pier, between the plank ends (the cabin steps are as wide)
      plankWidthM:0.2,
      plankGapM:0.025,
      plankThicknessM:0.06,
      tones:[0xa4835f,0x8c6d4f,0xb08f6a,0x7d6046,0x987657,0xa98a66], // weathered timber, warm brown to grey-brown
    },
    stringer:{widthM:0.12,heightM:0.22,insetM:0.2,tone:0x5e5044}, // inset: from the deck edge to the stringer centre
    cap:{heightM:0.18,overhangM:0.12,widthM:0.22,tone:0x564a3f},  // the beam across the top of a pair of piles
    pile:{
      radiusM:0.15,
      sides:6,
      spacingM:2.6,        // between pairs along the pier
      footingM:0.6,        // piles reach this far into the ground
      deepestM:-3,         // piles standing in water are not drawn below this height
      wetTopM:0.35,        // the dark, wet band of a pile reaches this high above the sea
      tone:0x4f443a,
      wetTone:0x2e3329,
      minM:0.05,           // a pile shorter than this (deck lying on the ground) is left out
    },
    head:{
      widthM:9.6,          // along the shore: a Beaver (9.2 m) moored beside it fits
      depthM:3,            // toward the water; its centre is the dock end of the cabin record
      pileRows:2,          // piles under the head: rows (across the depth) by columns (along the width)
      pileColumns:4,
    },
    fascia:{heightM:0.3,thicknessM:0.05,tone:0x8f7458},    // the edge board along the berth face and the ends
    fender:{sizeM:0.14,spacingM:1.8,bottomM:-0.2,tone:0xdcd8cf}, // upright rubbing posts on the berth face, painted white: the face reads from afar
    bollard:{radiusM:0.17,sides:8,aboveDeckM:0.5,capM:0.06,insetM:0.25,tone:0x4f443a,capTone:0x2a2c2e},
    cleat:{lengthM:0.42,widthM:0.09,heightM:0.12,baseM:0.16,offsetM:2.1,insetM:0.22,tone:0x2a2c2e}, // offsetM: either side of the middle
    ladder:{widthM:0.5,railM:0.06,rungM:0.04,rungSpacingM:0.3,bottomM:-0.9,aboveDeckM:0.8,standOffM:0.08,endInsetM:1.1,tone:0x8d9296},
    crate:{sizesM:[0.7,0.55],tone:0xb28b5a,bandTone:0x7a5c3a,bandM:0.05},
    drum:{radiusM:0.29,heightM:0.88,sides:12,ringM:0.02,tone:0xa3352b,ringTone:0x6e231c},
    // insetM: from the corner. headPoleHeightM: the lamp on a berth head is a low dock light (its cap 1.1 m above
    // the deck), under the wing of an aircraft lying against the berth face; the others stand at a shed on a platform
    lamp:{poleHeightM:2.4,headPoleHeightM:0.9,poleHalfM:0.06,sizeM:0.28,capM:0.06,insetM:0.35,haloSizeM:2.6,tone:0x4f443a,capTone:0x2a2c2e},
    windsockInsetM:0.45,   // the free shoreward corner of a head, this far in from both edges
    skirt:{bottomM:-3},    // a deck's skirt (what the aircraft cannot go under) reaches this deep; a floating deck's ends with its floats
    // the home dock (js/core/home-site.js): a floating pontoon beside the aircraft's left float as every flight
    // starts, a gangway up to a pier on piles that runs straight to the shore, and a platform at the shore end with
    // the shed, the fuel drums, crates and the lamp. Home model space: origin at the berth, nose toward -z.
    home:{
      innerXM:-2.25,       // the pontoon's inner edge (aircraft's left float is at x -1.35, 0.41 wide)
      widthM:3,
      z0:-6.5,z1:8,        // along the aircraft (nose toward -z); the tail ends near z 5.7
      deckM:0.45,          // pontoon deck top above the water it floats on
      pontoonM:{depthM:0.55,widthM:1,tone:0x2b2f33},
      bobScale:0.85,       // the pontoon follows the waves at its middle this much
      // the gangway from the pontoon's outer edge up to the pier's end, hinged at the pier (it follows the pontoon)
      gangway:{lineZM:4.6,lengthM:3.6,widthM:1.1,landingM:0.45,railM:0.9,tone:0x6b5a48,railTone:0x8d9296},
      // the pier on piles at the cabin docks' deck height, at right angles to the aircraft, behind the wing
      pier:{deckM:1.1,maxLengthM:150,scanStepM:0.25},
      // the platform at the shore end: its inland edge where the ground under it reaches groundM at most
      platform:{alongM:7.2,depthM:6,groundM:0.9,probeM:0.5},
      // the shed on the platform's inland half, its door toward the pier
      shed:{widthM:3.4,depthM:2.6,wallM:2.3,roofRiseM:0.8,roofOverhangM:0.22,backM:0.5,tone:0x8c2f22,trimTone:0xe8e2d4},
    },
    // the supply-run dock (sim.world.addDock): a pier with a platform and a red shed at its shore end
    mission:{
      widthM:2.4,
      z0:-13,z1:11.1,      // the pier, local +z toward the shore; the aircraft berths off the -z end
      platform:{z0:11.1,z1:16.1,widthM:6},
      shed:{zM:13.6,widthM:4.2,depthM:3.6,wallM:2.8,roofRiseM:1,roofOverhangM:0.25,tone:0x8c2f22,trimTone:0xe8e2d4},
      flag:{xM:2.6,zM:11.6,poleM:6,widthM:1.4,heightM:0.9,tone:0xf0b323,poleTone:0x5c4330},
    },
    // far level of detail of a cabin site: chunks too coarse for the full model
    far:{wallTone:0x6e4a2e,deckTone:0x958670,deckThicknessM:0.45},
  };
}

/* ---- parts ---- */
function dockBox(list,tone,x0,x1,y0,y1,z0,z1,yaw,roll){
  list.push({kind:'box',x0:Math.min(x0,x1),x1:Math.max(x0,x1),y0:Math.min(y0,y1),y1:Math.max(y0,y1),z0:Math.min(z0,z1),z1:Math.max(z0,z1),tone,yaw:yaw||0,roll:roll||0});
}
function dockPost(list,tone,x,z,y0,y1,r,sides){
  list.push({kind:'post',x,z,y0,y1,r,sides,tone});
}
function createDockLayout(){
  return {timber:[],roof:[],glass:[],skirt:[],shell:[],lamp:null,windsock:null};
}
// The skirt of a deck with its top at topY: the block x0..x1, z0..z1 from bottomY (default: cfg.skirt.bottomM) up to
// the deck's top that the aircraft cannot enter. Give it the deck's outline as the aircraft meets it: out to the
// fender posts on a berth face, to the fascia on an end, to the cap ends along a pier.
function addDeckSkirt(layout,cfg,x0,x1,z0,z1,topY,bottomY){
  dockBox(layout.skirt,null,x0,x1,bottomY==null?cfg.skirt.bottomM:bottomY,topY,z0,z1);
}
// How far a berth face's fender posts stand out from the deck's edge, and an end's fascia board.
function dockFenderReach(cfg){
  return cfg.fascia.thicknessM+cfg.fender.sizeM;
}

// Which of the plank tones plank i of a deck gets: a small integer hash, so the same dock always looks the same.
function dockPlankTone(cfg,seed,i){
  let h=Math.imul(i+1,0x9e3779b1)^Math.imul(seed+7,0x85ebca77);
  h=Math.imul(h^(h>>>15),0x2c1b3c6d);
  h=(h^(h>>>13))>>>0;
  return cfg.deck.tones[h%cfg.deck.tones.length];
}

/* ---- decks ---- */
// A plank deck over the rectangle x0..x1, z0..z1 with its top at topY. Planks run along x when acrossZ is false
// (laid one after another along z), along z when it is true. Two stringers run under the planks, across them.
function addPlankDeck(layout,cfg,x0,x1,z0,z1,topY,planksAlongZ,seed){
  const D=cfg.deck,S=cfg.stringer;
  const pitch=D.plankWidthM+D.plankGapM,bottom=topY-D.plankThicknessM;
  const runFrom=planksAlongZ?x0:z0,runTo=planksAlongZ?x1:z1; // planks are laid one after another along this axis
  const count=Math.max(1,Math.round((runTo-runFrom+D.plankGapM)/pitch));
  const width=(runTo-runFrom+D.plankGapM)/count-D.plankGapM;
  for(let i=0;i<count;i++){
    const a=runFrom+i*(width+D.plankGapM),b=a+width,tone=dockPlankTone(cfg,seed,i);
    if(planksAlongZ)dockBox(layout.timber,tone,a,b,bottom,topY,z0,z1);
    else dockBox(layout.timber,tone,x0,x1,bottom,topY,a,b);
  }
  // stringers: across the planks, under their two ends
  const sBottom=bottom-S.heightM,inset=S.insetM,half=S.widthM/2;
  if(planksAlongZ){
    for(const z of [z0+inset,z1-inset])dockBox(layout.timber,S.tone,x0,x1,sBottom,bottom,z-half,z+half);
  } else {
    for(const x of [x0+inset,x1-inset])dockBox(layout.timber,S.tone,x-half,x+half,sBottom,bottom,z0,z1);
  }
  return sBottom; // underside of the deck frame
}
// Height of the underside of a deck frame whose top is at topY.
function dockFrameBottom(cfg,topY){
  return topY-cfg.deck.plankThicknessM-cfg.stringer.heightM;
}

/* ---- piles ---- */
// A pile at x,z from the ground (or as deep as is worth drawing) up to top; the part below wetTopM is dark and wet.
function addPile(layout,cfg,ground,x,z,top,radius){
  const P=cfg.pile,r=radius||P.radiusM;
  const foot=Math.max(ground?ground(x,z)-P.footingM:P.deepestM,P.deepestM);
  if(top-foot<P.minM)return false;
  const wet=Math.min(top,P.wetTopM);
  if(wet>foot)dockPost(layout.timber,P.wetTone,x,z,foot,wet,r,P.sides);
  if(top>wet)dockPost(layout.timber,P.tone,x,z,Math.max(foot,wet),top,r,P.sides);
  return true;
}
// Pairs of piles every spacingM from z0 to z1 under a deck centred on x = 0 with its top at topY, each pair with a
// cap beam across its top. Returns the z of every pair.
function addPileBents(layout,cfg,ground,halfWidth,z0,z1,topY){
  const P=cfg.pile,C=cfg.cap;
  const capTop=dockFrameBottom(cfg,topY),capBottom=capTop-C.heightM;
  const length=z1-z0,count=length>0?Math.max(1,Math.round(length/P.spacingM)):0;
  const step=count?length/count:0,x=halfWidth-cfg.stringer.insetM,placed=[];
  for(let i=0;i<=count;i++){
    const z=count?z0+i*step:(z0+z1)/2;
    const left=addPile(layout,cfg,ground,-x,z,capBottom),right=addPile(layout,cfg,ground,x,z,capBottom);
    if(!left&&!right)continue;
    dockBox(layout.timber,C.tone,-halfWidth-C.overhangM,halfWidth+C.overhangM,capBottom,capTop,z-C.widthM/2,z+C.widthM/2);
    placed.push(z);
  }
  return placed;
}

/* ---- fittings ---- */
// A bollard: a thick post standing aboveDeckM proud of the deck, with a dark cap.
function addBollard(layout,cfg,ground,x,z,deckY){
  const B=cfg.bollard,top=deckY+B.aboveDeckM;
  addPile(layout,cfg,ground,x,z,top-B.capM,B.radiusM);
  dockPost(layout.timber,B.capTone,x,z,top-B.capM,top,B.radiusM*1.12,B.sides);
}
// A cleat on the deck at x,z: a low base and a horn bar along x.
function addCleat(layout,cfg,x,z,deckY){
  const C=cfg.cleat,hw=C.widthM/2,hb=C.baseM/2;
  dockBox(layout.timber,C.tone,x-hb,x+hb,deckY,deckY+C.heightM*0.6,z-hw,z+hw);
  dockBox(layout.timber,C.tone,x-C.lengthM/2,x+C.lengthM/2,deckY+C.heightM*0.6,deckY+C.heightM,z-hw,z+hw);
}
// A ladder down the face at faceZ (the water lies toward +dir in z), centred on x: two rails and rungs.
function addLadder(layout,cfg,x,faceZ,dir,deckY){
  const L=cfg.ladder,half=L.widthM/2,r=L.railM/2;
  const z=faceZ+dir*(L.standOffM+r);
  for(const side of [-1,1])dockBox(layout.timber,L.tone,x+side*half-r,x+side*half+r,L.bottomM,deckY+L.aboveDeckM,z-r,z+r);
  // the rails bend back over the deck at the top: a short piece to the deck
  for(const side of [-1,1])dockBox(layout.timber,L.tone,x+side*half-r,x+side*half+r,deckY+L.aboveDeckM-L.railM,deckY+L.aboveDeckM,faceZ-dir*0.35,z);
  for(let y=L.bottomM+L.rungSpacingM;y<deckY-0.1;y+=L.rungSpacingM){
    dockBox(layout.timber,L.tone,x-half,x+half,y-L.rungM/2,y+L.rungM/2,z-L.rungM/2,z+L.rungM/2);
  }
}
// Upright fender posts down the face at faceZ, from x0 to x1, and the fascia board along it.
function addFenderFace(layout,cfg,x0,x1,faceZ,dir,deckY){
  const F=cfg.fender,A=cfg.fascia,s=F.sizeM;
  const fz0=faceZ,fz1=faceZ+dir*A.thicknessM;
  dockBox(layout.timber,A.tone,x0,x1,deckY-A.heightM,deckY-cfg.deck.plankThicknessM,fz0,fz1);
  const count=Math.max(1,Math.floor((x1-x0)/F.spacingM));
  const step=(x1-x0)/count;
  for(let i=0;i<=count;i++){
    const x=Math.min(x1-s/2,Math.max(x0+s/2,x0+i*step));
    dockBox(layout.timber,F.tone,x-s/2,x+s/2,F.bottomM,deckY-0.02,fz1,fz1+dir*s);
  }
}
// The fascia board along an end of a deck (the face at x = faceX, from z0 to z1).
function addFasciaEnd(layout,cfg,faceX,dir,z0,z1,deckY){
  const A=cfg.fascia;
  dockBox(layout.timber,A.tone,faceX,faceX+dir*A.thicknessM,deckY-A.heightM,deckY-cfg.deck.plankThicknessM,z0,z1);
}
// Two crates, the smaller turned a little, standing on the deck at x,z (the larger) and beside it toward +x.
function addCrates(layout,cfg,x,z,deckY){
  const C=cfg.crate,[a,b]=C.sizesM;
  addCrate(layout,cfg,x,z,deckY,a,0);
  addCrate(layout,cfg,x+a/2+b/2+0.08,z+0.05,deckY,b,0.35);
}
function addCrate(layout,cfg,x,z,deckY,size,yaw){
  const C=cfg.crate,h=size/2,band=C.bandM;
  dockBox(layout.timber,C.tone,x-h,x+h,deckY,deckY+size,z-h,z+h,yaw);
  // dark bands round the middle and the top edge read as slats from a distance
  dockBox(layout.timber,C.bandTone,x-h-0.01,x+h+0.01,deckY+size/2-band/2,deckY+size/2+band/2,z-h-0.01,z+h+0.01,yaw);
  dockBox(layout.timber,C.bandTone,x-h-0.01,x+h+0.01,deckY+size-band,deckY+size+0.005,z-h-0.01,z+h+0.01,yaw);
}
// A fuel drum standing on the deck, with two rolling rings.
function addDrum(layout,cfg,x,z,deckY){
  const D=cfg.drum;
  dockPost(layout.timber,D.tone,x,z,deckY,deckY+D.heightM,D.radiusM,D.sides);
  for(const f of [0.3,0.68]){
    const y=deckY+D.heightM*f;
    dockPost(layout.timber,D.ringTone,x,z,y-0.025,y+0.025,D.radiusM+D.ringM,D.sides);
  }
}
// The lamp: a pole at x,z with a lantern (glass, it glows at dusk) under a small cap, the lantern's centre
// poleHeightM (default: cfg.lamp.poleHeightM) above the deck. Returns the lantern's centre.
function addLampPost(layout,cfg,x,z,deckY,poleHeightM){
  const L=cfg.lamp,pole=L.poleHalfM,half=L.sizeM/2,y=deckY+(poleHeightM==null?L.poleHeightM:poleHeightM);
  dockBox(layout.timber,L.tone,x-pole,x+pole,deckY,y-half,z-pole,z+pole);
  dockBox(layout.glass,null,x-half,x+half,y-half,y+half,z-half,z+half);
  dockBox(layout.timber,L.capTone,x-half-0.04,x+half+0.04,y+half,y+half+L.capM,z-half-0.04,z+half+0.04);
  return {x,y,z};
}
// A small shed: walls x0..x1, z0..z1 from floorY, a gable roof with its ridge along z, and a door in the wall that
// faces door: 'x-', 'x+', 'z-' or 'z+'.
function addShed(layout,x0,x1,z0,z1,floorY,wallM,riseM,overhangM,tone,trimTone,door){
  dockBox(layout.timber,tone,x0,x1,floorY,floorY+wallM,z0,z1);
  // gable ends: a stack of shrinking boxes reads as the triangle at this size
  const STEPS=4,width=x1-x0,mid=(x0+x1)/2;
  for(let i=0;i<STEPS;i++){
    const half=width/2*(1-(i+1)/(STEPS+1));
    dockBox(layout.timber,tone,mid-half,mid+half,floorY+wallM+riseM*i/STEPS,floorY+wallM+riseM*(i+1)/STEPS,z0,z1);
  }
  // two roof planes, each turned about z
  const run=width/2+overhangM,slope=Math.atan2(riseM,width/2),len=run/Math.cos(slope),T=0.08;
  const top=floorY+wallM+riseM;
  for(const side of [-1,1]){
    const cx=mid+side*run/2,cy=top-run/2*Math.tan(slope)+T/2;
    dockBox(layout.roof,null,cx-len/2,cx+len/2,cy-T/2,cy+T/2,z0-overhangM,z1+overhangM,0,-side*slope);
  }
  // door and corner trim
  const DOOR_W=0.9,DOOR_H=1.9,PROUD=0.04,xc=(x0+x1)/2,zc=(z0+z1)/2;
  if(door[0]==='x'){
    const x=door[1]==='+'?x1:x0,dir=door[1]==='+'?1:-1;
    dockBox(layout.timber,trimTone,x,x+dir*PROUD,floorY,floorY+DOOR_H,zc-DOOR_W/2,zc+DOOR_W/2);
  } else {
    const z=door[1]==='+'?z1:z0,dir=door[1]==='+'?1:-1;
    dockBox(layout.timber,trimTone,xc-DOOR_W/2,xc+DOOR_W/2,floorY,floorY+DOOR_H,z,z+dir*PROUD);
  }
  for(const x of [x0,x1])for(const z of [z0,z1])dockBox(layout.timber,trimTone,x-0.06,x+0.06,floorY,floorY+wallM,z-0.06,z+0.06);
}

/* ---- the dock of a cabin ---- */
/**
 * spec: { pierZ0 (where the planked pier starts), pierY (its deck top; default deckY), headZ (centre of the head:
 *   the record's dock end), deckY (deck top of the head; a floating head's above the water it floats on), ground(x, z)
 *   (model space; null: all water), seed (integer), and for the variety (js/core/outpost-model.js, the record's
 *   `dock`): style ('jetty' (default) | 'lpier' | 'quay' | 'pontoon'), jogZ and offsetX (an L: the corner and the
 *   pier's line after it), rampTopZ (a pontoon: where the ramp leaves the pier), tones (the planks' palette), props
 *   (what stands on the pier: names of DOCK_PROPS), stoneTones (a quay's) }.
 * Model space as the cabin's: x along the shore, +z out to the water along the dock. Every style ends in the same
 * head (the berth face, its fittings, the lamp corner and the windsock corner): a pontoon's floats and comes as its
 * own layout, `float` (heights above the water), with the ramp down to it as `ramp` (its own space: hinged at the
 * origin, reaching out along +z).
 */
function layoutCabinDock(spec,cfg){
  const c=spec.tones?withPlankTones(cfg,spec.tones):cfg,style=spec.style||'jetty',layout=createDockLayout();
  if(style==='lpier')addLPier(layout,c,spec);
  else if(style==='quay')addStoneQuay(layout,c,spec);
  else if(style==='pontoon')addPontoonPier(layout,c,spec);
  else addStraightPier(layout,c,spec,spec.headZ-c.head.depthM/2);
  if(style==='pontoon'){
    layout.float=layoutPontoonHead(c,spec);
    layout.ramp=layoutRamp(c,spec.headZ-c.head.depthM/2-spec.rampTopZ);
    layout.windsock=layout.float.windsock;
  } else {
    addCabinHead(layout,c,spec,style==='quay');
  }
  addPierProps(layout,c,spec,style);
  return layout;
}
// The config with another palette of plank tones (a dock's own weathering).
function withPlankTones(cfg,tones){
  return Object.assign({},cfg,{deck:Object.assign({},cfg.deck,{tones})});
}
// The pier from the end of the steps straight out along the dock line to z1, on pairs of piles.
function addStraightPier(layout,cfg,spec,z1){
  if(z1-spec.pierZ0<=0.05)return;
  const halfPier=cfg.deck.widthM/2,pierY=spec.pierY==null?spec.deckY:spec.pierY; // the walk may arrive a step above the head on a short dock
  addPlankDeck(layout,cfg,-halfPier,halfPier,spec.pierZ0,z1,pierY,false,spec.seed);
  addPileBents(layout,cfg,spec.ground,halfPier,spec.pierZ0+cfg.pile.spacingM/2,z1-cfg.cap.widthM,pierY);
  addDeckSkirt(layout,cfg,-halfPier-cfg.cap.overhangM,halfPier+cfg.cap.overhangM,spec.pierZ0,z1,pierY);
}
// The head: planks along z (across the pier's), piles in a grid, the berth face with fenders, bollards, cleats and a
// ladder, the lamp at the shoreward -x corner with crates and a drum, the +x corner free for a windsock. On a stone
// quay the head is stone too (addStoneQuay), and only its fittings are added here.
function addCabinHead(layout,cfg,spec,stone){
  const H=cfg.head,deckY=spec.deckY,halfW=H.widthM/2,halfD=H.depthM/2;
  const headZ0=spec.headZ-halfD,headZ1=spec.headZ+halfD;
  if(!stone){
    addPlankDeck(layout,cfg,-halfW,halfW,headZ0,headZ1,deckY,true,spec.seed+1);
    addHeadPiles(layout,cfg,spec.ground,spec.headZ,deckY);
  }
  addFenderFace(layout,cfg,-halfW,halfW,headZ1,1,deckY);
  addFasciaEnd(layout,cfg,-halfW,-1,headZ0,headZ1,deckY);
  addFasciaEnd(layout,cfg,halfW,1,headZ0,headZ1,deckY);
  addDeckSkirt(layout,cfg,-halfW-cfg.fascia.thicknessM,halfW+cfg.fascia.thicknessM,headZ0,headZ1+dockFenderReach(cfg),deckY);
  // berth side: bollards at the corners, cleats between them, the ladder near the +x end
  const B=cfg.bollard,C=cfg.cleat;
  for(const side of [-1,1]){
    if(stone)addPostBollard(layout,cfg,side*(halfW-B.insetM),headZ1-B.insetM,deckY);
    else addBollard(layout,cfg,spec.ground,side*(halfW-B.insetM),headZ1-B.insetM,deckY);
  }
  for(const side of [-1,1])addCleat(layout,cfg,side*C.offsetM,headZ1-C.insetM,deckY);
  addLadder(layout,cfg,halfW-cfg.ladder.endInsetM,headZ1+cfg.fender.sizeM+cfg.fascia.thicknessM,1,deckY);
  addHeadCorner(layout,cfg,spec.headZ,deckY);
}
// The shoreward corners of a head: the lamp at -x (a floating head's stands on the pier: noLamp), crates and the
// drum beside it; +x is kept free for a windsock.
function addHeadCorner(layout,cfg,headZ,deckY,noLamp){
  const L=cfg.lamp,halfW=cfg.head.widthM/2,headZ0=headZ-cfg.head.depthM/2;
  if(!noLamp)layout.lamp=addLampPost(layout,cfg,-halfW+L.insetM,headZ0+L.insetM,deckY,L.headPoleHeightM);
  addCrates(layout,cfg,-halfW+1.2,headZ+0.25,deckY);
  addDrum(layout,cfg,-halfW+0.55,headZ+0.7,deckY);
  layout.windsock=dockWindsockSpot(cfg,headZ,deckY);
}
// Piles under the head in a grid; the berth-side corners are the bollards (added on their own).
function addHeadPiles(layout,cfg,ground,headZ,deckY){
  const H=cfg.head,P=cfg.pile,C=cfg.cap;
  const capTop=dockFrameBottom(cfg,deckY),capBottom=capTop-C.heightM;
  const halfW=H.widthM/2-cfg.stringer.insetM,halfD=H.depthM/2-cfg.stringer.insetM;
  for(let c=0;c<H.pileColumns;c++){
    const x=-halfW+2*halfW*c/(H.pileColumns-1);
    for(let r=0;r<H.pileRows;r++){
      const z=headZ-halfD+2*halfD*r/Math.max(1,H.pileRows-1);
      addPile(layout,cfg,ground,x,z,capBottom,P.radiusM);
    }
    // a cap along each column, across the head (under the stringers, which run along x)
    dockBox(layout.timber,C.tone,x-C.widthM/2,x+C.widthM/2,capBottom,capTop,headZ-H.depthM/2+0.05,headZ+H.depthM/2-0.05);
  }
}
// The free shoreward corner of a cabin dock's head (+x), where a windsock may stand: { x, y, z } in model space.
function dockWindsockSpot(cfg,headZ,deckY){
  const inset=cfg.windsockInsetM;
  return {x:cfg.head.widthM/2-inset,y:deckY,z:headZ-cfg.head.depthM/2+inset};
}

/* ---- the variety of the cabin docks (the record's `dock`; js/core/outpost-model.js picks the rest) ---- */
const DOCK_LOOKS={
  // plank palettes: weathered brown (the original), silvered grey, fresh pine, dark tarred
  plankTones:[
    [0xa4835f,0x8c6d4f,0xb08f6a,0x7d6046,0x987657,0xa98a66],
    [0x9d988e,0x8a857c,0xaaa59a,0x7b776f,0x949087,0xb2ada2],
    [0xc29a62,0xb38b56,0xcfa872,0xa98250,0xbe9661,0xc9a46e],
    [0x5d4c3d,0x4f4135,0x685646,0x473a30,0x614f40,0x6d5a49],
  ],
  stoneTones:[0x8b8d8a,0x7d807c,0x979893,0x6f726e,0x8a867e,0x9a948a],
  capStone:0xa3a39c,
  ironTone:0x2a2c2e,
  // things that stand along one edge of a pier, near its shore end, leaving the walk clear
  props:['barrels','pots','rope','barrels','net','crates'],
  quay:{halfWidthM:1.5,course:0.45,blockM:[1.1,1.45,0.9,1.3,1.6],proudM:0.03,capM:0.22},
  lpier:{},
  pontoon:{floatDepthM:0.55,floatWidthM:1.1,landingM:2.4,landingWidthM:3},
  ramp:{widthM:1.2,landingM:0.45,railM:0.9,tone:0x6b5a48,railTone:0x8d9296},
};

/** How a cabin's dock is dressed, by its seed: { tones (planks), props (names), stoneTones }. */
function dockLookOf(seed){
  const pick=(i,n)=>{
    let h=Math.imul(i+31,0x9e3779b1)^Math.imul(seed+3,0x85ebca77);
    h=Math.imul(h^(h>>>15),0x2c1b3c6d);
    return ((h^(h>>>13))>>>0)%n;
  };
  const P=DOCK_LOOKS.props,count=pick(2,3);
  const props=[];
  for(let k=0;k<count;k++){
    const name=P[pick(3+k,P.length)];
    if(props.indexOf(name)<0)props.push(name);
  }
  return {tones:DOCK_LOOKS.plankTones[pick(1,DOCK_LOOKS.plankTones.length)],props,stoneTones:DOCK_LOOKS.stoneTones};
}

// Moves parts list[from..] by dx along x (a pier laid out on the dock line, put beside it).
function shiftDockParts(list,from,dx){
  for(let i=from;i<list.length;i++){
    const p=list[i];
    if(p.kind==='post')p.x+=dx;
    else {p.x0+=dx;p.x1+=dx;}
  }
}
// A straight run of pier along z from z0 to z1 with its centre line at x: planks, pairs of piles, the skirt.
function addPierRun(layout,cfg,ground,x,z0,z1,topY,seed){
  if(z1-z0<=0.05)return;
  const marks={timber:layout.timber.length,skirt:layout.skirt.length},halfPier=cfg.deck.widthM/2;
  const local=ground?(px,pz)=>ground(px+x,pz):null;
  addPlankDeck(layout,cfg,-halfPier,halfPier,z0,z1,topY,false,seed);
  addPileBents(layout,cfg,local,halfPier,z0+cfg.pile.spacingM/2,z1-cfg.cap.widthM,topY);
  addDeckSkirt(layout,cfg,-halfPier-cfg.cap.overhangM,halfPier+cfg.cap.overhangM,z0,z1,topY);
  shiftDockParts(layout.timber,marks.timber,x);
  shiftDockParts(layout.skirt,marks.skirt,x);
}
// A landing across a pier: planks along z over x0..x1, z0..z1, two rows of piles, fascia on its open ends.
function addLanding(layout,cfg,ground,x0,x1,z0,z1,topY,seed){
  addPlankDeck(layout,cfg,x0,x1,z0,z1,topY,true,seed);
  const capTop=dockFrameBottom(cfg,topY),capBottom=capTop-cfg.cap.heightM,inset=cfg.stringer.insetM;
  const cols=Math.max(2,Math.ceil((x1-x0)/cfg.pile.spacingM)+1);
  for(let c=0;c<cols;c++){
    const x=x0+inset+(x1-x0-2*inset)*c/(cols-1);
    for(const z of [z0+inset,z1-inset])addPile(layout,cfg,ground,x,z,capBottom);
    dockBox(layout.timber,cfg.cap.tone,x-cfg.cap.widthM/2,x+cfg.cap.widthM/2,capBottom,capTop,z0+0.05,z1-0.05);
  }
  addFasciaEnd(layout,cfg,x0,-1,z0,z1,topY);
  addFasciaEnd(layout,cfg,x1,1,z0,z1,topY);
  addDeckSkirt(layout,cfg,x0-cfg.fascia.thicknessM,x1+cfg.fascia.thicknessM,z0,z1,topY);
}

/* An L-shaped pier: straight out along the dock line to the corner (jogZ), a landing across to offsetX, then a pier
   along x = offsetX that meets the head at its +x end. */
function addLPier(layout,cfg,spec){
  const half=cfg.deck.widthM/2,pierY=spec.pierY==null?spec.deckY:spec.pierY,headZ0=spec.headZ-cfg.head.depthM/2;
  const jogZ=spec.jogZ,x=spec.offsetX;
  addStraightPier(layout,cfg,spec,jogZ-half);
  addLanding(layout,cfg,spec.ground,-half,x+half,jogZ-half,jogZ+half,pierY,spec.seed+5);
  addPierRun(layout,cfg,spec.ground,x,jogZ+half,headZ0,spec.deckY,spec.seed+6);
  // a bollard at the outer corner of the landing, where a skiff ties up
  addBollard(layout,cfg,spec.ground,-half+cfg.bollard.insetM,jogZ+half-cfg.bollard.insetM,pierY);
}

/* A short stone quay: a causeway of dressed stone from the end of the steps to a stone head of the same size as a
   timber one, capped with slabs, the timber berth face, fenders and fittings of every dock on it. */
function addStoneQuay(layout,cfg,spec){
  const Q=DOCK_LOOKS.quay,H=cfg.head,deckY=spec.deckY,headZ0=spec.headZ-H.depthM/2,headZ1=spec.headZ+H.depthM/2;
  const tones=spec.stoneTones||DOCK_LOOKS.stoneTones,seed=spec.seed||0;
  const ground=spec.ground||(()=>-3),bottomAt=(x,z)=>Math.max(-3,Math.min(ground(x,z),0)-0.6);
  if(headZ0-spec.pierZ0>0.05){
    addStoneBlock(layout,-Q.halfWidthM,Q.halfWidthM,spec.pierZ0,headZ0,deckY,bottomAt,tones,seed,'quay');
    addDeckSkirt(layout,cfg,-Q.halfWidthM-Q.proudM,Q.halfWidthM+Q.proudM,spec.pierZ0,headZ0,deckY);
  }
  addStoneBlock(layout,-H.widthM/2,H.widthM/2,headZ0,headZ1,deckY,bottomAt,tones,seed+9,'head');
  // iron mushroom bollards along the causeway
  for(let z=spec.pierZ0+3;z<headZ0-1.5;z+=5)addPostBollard(layout,cfg,(seed%2?1:-1)*(Q.halfWidthM-0.3),z,deckY);
}
// A block of dressed stone over x0..x1, z0..z1 up to topY: its core, courses of blocks on its open faces (not the face
// a head shares with its causeway), and cap slabs. Every block's tone comes from the stone palette by a hash.
function addStoneBlock(layout,x0,x1,z0,z1,topY,bottomAt,tones,seed,what){
  const Q=DOCK_LOOKS.quay,capY=topY-Q.capM;
  let low=Infinity;
  for(const x of [x0,(x0+x1)/2,x1])for(const z of [z0,(z0+z1)/2,z1])low=Math.min(low,bottomAt(x,z));
  dockBox(layout.timber,tones[3],x0+Q.proudM,x1-Q.proudM,low,capY,z0+Q.proudM,z1-Q.proudM);
  let n=0;
  const tone=()=>tones[(Math.imul(seed+n++,0x9e3779b1)>>>7)%tones.length];
  const courses=[];
  for(let y=capY;y>Math.max(low,-0.9);y-=Q.course)courses.push([Math.max(low,y-Q.course),y]);
  // the long faces (x0 and x1) and the seaward end (z1); a head also its shoreward face beside the causeway
  const faces=[['x',x0,-1,z0,z1],['x',x1,1,z0,z1],['z',z1,1,x0,x1]];
  if(what==='head')faces.push(['z',z0,-1,x0,-Q.halfWidthM],['z',z0,-1,Q.halfWidthM,x1]);
  courses.forEach(([y0,y1],row)=>{
    for(const [axis,at,dir,a0,a1] of faces){
      let a=a0-(row%2)*0.45;
      for(let k=0;a<a1;k++){
        const len=Q.blockM[(k+row+seed)%Q.blockM.length],b=Math.min(a1,a+len),from=Math.max(a0,a);
        if(b-from>0.08){
          if(axis==='x')dockBox(layout.timber,tone(),at,at+dir*Q.proudM,y0+0.02,y1-0.02,from+0.02,b-0.02);
          else dockBox(layout.timber,tone(),from+0.02,b-0.02,y0+0.02,y1-0.02,at,at+dir*Q.proudM);
        }
        a=b;
      }
    }
  });
  // cap slabs across the top, a little proud, the walk's surface
  const across=what==='head';
  const a0=across?x0:z0,a1=across?x1:z1;
  for(let a=a0,k=0;a<a1-0.05;k++){
    const b=Math.min(a1,a+Q.blockM[(k+seed)%Q.blockM.length]*0.8);
    if(across)dockBox(layout.timber,k%3?DOCK_LOOKS.capStone:tone(),a+0.01,b-0.01,capY,topY,z0-0.04,z1+0.04);
    else dockBox(layout.timber,k%3?DOCK_LOOKS.capStone:tone(),x0-0.04,x1+0.04,capY,topY,a+0.01,b-0.01);
    a=b;
  }
}

/* A pier for a floating head: straight out along the dock line to a landing where the ramp leaves it (rampTopZ), with
   the dock's lamp on it. */
function addPontoonPier(layout,cfg,spec){
  const P=DOCK_LOOKS.pontoon,pierY=spec.pierY==null?cfg.home.pier.deckM:spec.pierY,half=P.landingWidthM/2;
  const landingZ0=spec.rampTopZ-P.landingM;
  addStraightPier(layout,cfg,Object.assign({},spec,{pierY,deckY:pierY}),landingZ0);
  addLanding(layout,cfg,spec.ground,-half,half,landingZ0,spec.rampTopZ,pierY,spec.seed+7);
  addBollard(layout,cfg,spec.ground,half-cfg.bollard.insetM,spec.rampTopZ-cfg.bollard.insetM,pierY);
  // the dock lamp at the landing's -x corner, where the ramp leaves (it lights the way down; the head floats)
  layout.lamp=addLampPost(layout,cfg,-half+cfg.lamp.insetM,spec.rampTopZ-cfg.lamp.insetM,pierY,cfg.lamp.headPoleHeightM);
}
/* The floating head (heights above the water it floats on): the planked deck of a head on two floats, the berth face
   with fenders, bollards bolted to the deck, cleats, a short ladder, the crates and the drum, the windsock corner. One
   draw call: its lamp stands on the pier. */
function layoutPontoonHead(cfg,spec){
  const layout=createDockLayout(),H=cfg.head,P=DOCK_LOOKS.pontoon,deckY=spec.deckY,halfW=H.widthM/2;
  const headZ0=spec.headZ-H.depthM/2,headZ1=spec.headZ+H.depthM/2;
  const frameBottom=addPlankDeck(layout,cfg,-halfW,halfW,headZ0,headZ1,deckY,true,spec.seed+1);
  for(const z of [headZ0+H.depthM*0.27,headZ1-H.depthM*0.27]){
    dockBox(layout.timber,cfg.home.pontoonM.tone,-halfW+0.3,halfW-0.3,frameBottom-P.floatDepthM,frameBottom,z-P.floatWidthM/2,z+P.floatWidthM/2);
  }
  addFenderFace(layout,cfg,-halfW,halfW,headZ1,1,deckY);
  for(const t of layout.timber)if(t.tone===cfg.fender.tone)t.y0=frameBottom-0.15;
  addFasciaEnd(layout,cfg,-halfW,-1,headZ0,headZ1,deckY);
  addFasciaEnd(layout,cfg,halfW,1,headZ0,headZ1,deckY);
  addDeckSkirt(layout,cfg,-halfW-cfg.fascia.thicknessM,halfW+cfg.fascia.thicknessM,headZ0,headZ1+dockFenderReach(cfg),deckY,frameBottom-P.floatDepthM);
  const B=cfg.bollard,C=cfg.cleat;
  for(const side of [-1,1])addPostBollard(layout,cfg,side*(halfW-B.insetM),headZ1-B.insetM,deckY);
  for(const side of [-1,1])addCleat(layout,cfg,side*C.offsetM,headZ1-C.insetM,deckY);
  const L=cfg.ladder,face=headZ1+cfg.fender.sizeM+cfg.fascia.thicknessM,x=halfW-L.endInsetM,half=L.widthM/2,r=L.railM/2,z=face+L.standOffM+r;
  for(const s of [-1,1])dockBox(layout.timber,L.tone,x+s*half-r,x+s*half+r,frameBottom-0.5,deckY+L.aboveDeckM,z-r,z+r);
  for(let y=frameBottom-0.3;y<deckY-0.1;y+=L.rungSpacingM)dockBox(layout.timber,L.tone,x-half,x+half,y-L.rungM/2,y+L.rungM/2,z-L.rungM/2,z+L.rungM/2);
  addHeadCorner(layout,cfg,spec.headZ,deckY,true);
  return layout;
}
/* The ramp from the pier down to a floating head, in its own space: hinged at the origin (the top of the pier's
   end), reaching out along +z, flat; the view turns it about x to rest on the head. Planks across it, a handrail on
   either side, a short landing plate at its far end. */
function layoutRamp(cfg,reachM){
  const R=DOCK_LOOKS.ramp,layout=createDockLayout(),len=reachM+R.landingM,half=R.widthM/2;
  addPlankDeck(layout,cfg,-half,half,0,len,0,false,17);
  for(const side of [-1,1]){
    const x=side*(half-0.04);
    dockBox(layout.timber,R.tone,x-0.04,x+0.04,-0.3,-0.06,0,len-R.landingM);
    dockBox(layout.timber,R.railTone,x-0.025,x+0.025,R.railM-0.03,R.railM,0,len-R.landingM);
    for(const z of [0.05,(len-R.landingM)/2,len-R.landingM-0.05])dockBox(layout.timber,R.railTone,x-0.025,x+0.025,0,R.railM,z-0.025,z+0.025);
  }
  return layout;
}

/* ---- what stands on a pier ---- */
// Small things along the -x edge of the pier near its shore end, never in the walk's middle (it keeps 1.1 m clear):
// a pair of barrels, a stack of lobster pots, a coil of rope, a heap of net, a crate. On a quay along its side.
function addPierProps(layout,cfg,spec,style){
  const props=spec.props||[];
  if(!props.length)return;
  const half=style==='quay'?DOCK_LOOKS.quay.halfWidthM:cfg.deck.widthM/2;
  const y=style==='pontoon'?(spec.pierY==null?cfg.home.pier.deckM:spec.pierY):(spec.pierY==null?spec.deckY:spec.pierY);
  const end=style==='lpier'?spec.jogZ-cfg.deck.widthM/2-0.4:style==='pontoon'?spec.rampTopZ-DOCK_LOOKS.pontoon.landingM-0.3:spec.headZ-cfg.head.depthM/2-1.2;
  let z=spec.pierZ0+1.2;
  for(const name of props){
    if(z>end-0.8)break;
    z+=addPierProp(layout,cfg,name,-half+0.38,z,y,spec.seed||0)+0.5;
  }
}
// One prop with its middle at x, z (its far side to the pier's -x edge); returns how much of the pier it takes along z.
function addPierProp(layout,cfg,name,x,z,y,seed){
  const T={wood:0x7a5a3a,hoop:0x2f2a26,blue:0x2d5d8e,pot:0x3e4a3c,potFrame:0x6b5a44,rope:0xc8b48a,net:0x3d5a4f,float:0xd8572a};
  if(name==='barrels'){
    const tone=seed%2?T.blue:T.wood;
    for(const dz of [0,0.66]){
      dockPost(layout.timber,tone,x,z+dz,y,y+0.85,0.29,10);
      if(tone===T.wood)for(const f of [0.2,0.75])dockPost(layout.timber,T.hoop,x,z+dz,y+0.85*f-0.02,y+0.85*f+0.02,0.3,10);
    }
    return 0.95;
  }
  if(name==='pots'){
    for(let k=0;k<3;k++){
      const py=y+(k===2?0.42:0),pz=z+(k===2?0.3:k*0.6);
      dockBox(layout.timber,T.potFrame,x-0.3,x+0.3,py,py+0.42,pz-0.27,pz+0.27);
      dockBox(layout.timber,T.pot,x-0.31,x+0.31,py+0.06,py+0.36,pz-0.28,pz+0.28);
    }
    return 1.2;
  }
  if(name==='rope'){
    dockPost(layout.timber,T.rope,x,z,y,y+0.12,0.32,10);
    dockPost(layout.timber,T.rope,x,z,y+0.12,y+0.22,0.27,10);
    return 0.7;
  }
  if(name==='net'){
    dockBox(layout.timber,T.net,x-0.3,x+0.3,y,y+0.28,z-0.5,z+0.5,0.2);
    dockBox(layout.timber,T.net,x-0.22,x+0.22,y+0.28,y+0.42,z-0.3,z+0.35,0.5);
    for(const dz of [-0.35,0.1,0.42])dockPost(layout.timber,T.float,x+0.05,z+dz,y+0.28,y+0.4,0.08,6);
    return 1.1;
  }
  addCrate(layout,cfg,x,z,y,0.6,0.15);
  return 0.7;
}

/* ---- the home dock ---- */
// Home model space: origin at the home berth (where the aircraft starts), x to its right, -z ahead. Heights are above
// the sea; the pontoon's are above the water it floats on (the view lets it ride the waves).

/**
 * Where the home dock's parts go, read from the ground along the pier: ground(x, z) is the terrain height in home
 * model space. The pier runs from the gangway at the pontoon straight out to the left (-x), at z = gangway.lineZM,
 * to the shore; the platform sits at the shore end, its inland edge where the ground across its width reaches
 * platform.groundM. Returns plain numbers (home model space), or null when no shore lies within pier.maxLengthM:
 *   { lineZ, shoreX, pierX0, pierX1, platformX0, platformX1, platformZ0, platformZ1, pontoonX0, pontoonX1, z0, z1 }
 */
function planHomeDock(cfg,ground){
  const M=cfg.home,G=M.gangway,P=M.platform,R=M.pier;
  const pontoonX0=M.innerXM-M.widthM,pierX1=pontoonX0-G.lengthM,lineZ=G.lineZM;
  let shoreX=null;
  for(let x=pierX1;x>=pierX1-R.maxLengthM;x-=R.scanStepM){
    if(ground(x,lineZ)>0){shoreX=x;break;}
  }
  if(shoreX==null)return null;
  // the highest ground across the platform's width at x
  const across=x=>{
    let h=-Infinity;
    for(let s=-P.alongM/2;s<=P.alongM/2+1e-9;s+=P.probeM)h=Math.max(h,ground(x,lineZ+s));
    return h;
  };
  let inland=null;
  for(let x=pierX1;x>=shoreX-P.depthM*3;x-=R.scanStepM){
    if(across(x)>P.groundM)break;
    inland=x;
  }
  if(inland==null||inland+P.depthM>pierX1)return null; // the shore is too close for a platform and a pier
  return {
    lineZ,shoreX,
    pierX0:inland+P.depthM,pierX1,
    platformX0:inland,platformX1:inland+P.depthM,platformZ0:lineZ-P.alongM/2,platformZ1:lineZ+P.alongM/2,
    pontoonX0,pontoonX1:M.innerXM,z0:M.z0,z1:M.z1,
  };
}

/**
 * The home dock as three layouts, from its plan (planHomeDock) and the ground (home model space):
 *   pier     fixed on piles: the platform with the shed, two fuel drums, crates and the lamp, the pier to the gangway
 *   pontoon  floating: heights above the water it floats on
 *   gangway  in its own space: hinged at the origin (the top of the pier's end), reaching out along +x, flat; the view
 *            turns it about z to rest on the pontoon
 */
function layoutHomeDock(cfg,plan,ground){
  return {pier:layoutHomePier(cfg,plan,ground),pontoon:layoutHomePontoon(cfg),gangway:layoutHomeGangway(cfg)};
}

// The floating pontoon beside the aircraft's left float: planks on two pontoons, the berth face with fenders,
// cleats, a bollard at either end and a ladder ahead of the floats.
function layoutHomePontoon(cfg){
  const layout=createDockLayout(),M=cfg.home,P=M.pontoonM;
  const x0=M.innerXM-M.widthM,x1=M.innerXM,deckY=M.deckM;
  const frameBottom=addPlankDeck(layout,cfg,x0,x1,M.z0,M.z1,deckY,false,11);
  for(const x of [x0+M.widthM*0.25,x0+M.widthM*0.75]){
    dockBox(layout.timber,P.tone,x-P.widthM/2,x+P.widthM/2,frameBottom-P.depthM,frameBottom,M.z0+0.3,M.z1-0.3);
  }
  addFenderFaceAlongZ(layout,cfg,x1,1,M.z0,M.z1,deckY,frameBottom-0.1);
  addFasciaAlongZ(layout,cfg,x0,-1,M.z0,M.z1,deckY);
  addDeckSkirt(layout,cfg,x0-cfg.fascia.thicknessM,x1+dockFenderReach(cfg),M.z0,M.z1,deckY,frameBottom-P.depthM);
  const B=cfg.bollard,C=cfg.cleat;
  for(const z of [M.z0+B.insetM,M.z1-B.insetM])addPostBollard(layout,cfg,x1-B.insetM,z,deckY);
  for(const z of [-3.4,3.2])addCleatAlongZ(layout,cfg,x1-C.insetM,z,deckY);
  addLadderAlongZ(layout,cfg,x1+cfg.fender.sizeM+cfg.fascia.thicknessM,-5.3,deckY,frameBottom-0.4);
  return layout;
}

// The gangway: a planked ramp with a handrail on either side, the hinge at the origin, the far end (with a short
// landing plate that rests on the pontoon) at x = lengthM + landingM.
function layoutHomeGangway(cfg){
  const layout=createDockLayout(),G=cfg.home.gangway,len=G.lengthM+G.landingM,half=G.widthM/2;
  addPlankDeck(layout,cfg,0,len,-half,half,0,true,13);
  for(const side of [-1,1]){
    const z=side*(half-0.04);
    dockBox(layout.timber,G.tone,0,len-G.landingM,-0.3,-0.06,z-0.04,z+0.04);       // the side beam
    dockBox(layout.timber,G.railTone,0,len-G.landingM,G.railM-0.03,G.railM,z-0.025,z+0.025); // the handrail
    for(const x of [0.05,(len-G.landingM)/2,len-G.landingM-0.05]){
      dockBox(layout.timber,G.railTone,x-0.025,x+0.025,0,G.railM,z-0.025,z+0.025);
    }
  }
  return layout;
}

// The pier and the platform, laid out like a cabin's dock (x along the shore, +z toward the water, origin at the
// platform's inland edge on the pier line), then turned a quarter into home model space.
function layoutHomePier(cfg,plan,ground){
  const layout=createDockLayout(),M=cfg.home,P=M.platform,S=M.shed,deckY=M.pier.deckM;
  const local=(x,z)=>ground(plan.platformX0+z,plan.lineZ-x);
  const halfA=P.alongM/2,halfPier=cfg.deck.widthM/2,pierZ1=plan.pierX1-plan.platformX0;
  // the platform: planks along the pier, a grid of piles under it
  addPlankDeck(layout,cfg,-halfA,halfA,0,P.depthM,deckY,true,31);
  addPlatformPiles(layout,cfg,local,halfA,P.depthM,deckY);
  addFasciaEnd(layout,cfg,-halfA,-1,0,P.depthM,deckY);
  addFasciaEnd(layout,cfg,halfA,1,0,P.depthM,deckY);
  addDeckSkirt(layout,cfg,-halfA-cfg.fascia.thicknessM,halfA+cfg.fascia.thicknessM,0,P.depthM,deckY);
  // the pier out to the gangway, its end with a fascia and a bollard either side of the gangway
  addPlankDeck(layout,cfg,-halfPier,halfPier,P.depthM,pierZ1,deckY,false,32);
  addPileBents(layout,cfg,local,halfPier,P.depthM+cfg.pile.spacingM/2,pierZ1-cfg.cap.widthM,deckY);
  addFenderFace(layout,cfg,-halfPier,halfPier,pierZ1,1,deckY);
  addDeckSkirt(layout,cfg,-halfPier-cfg.cap.overhangM,halfPier+cfg.cap.overhangM,P.depthM,pierZ1+dockFenderReach(cfg),deckY);
  for(const side of [-1,1])addBollard(layout,cfg,local,side*(halfPier-cfg.bollard.insetM+0.1),pierZ1-cfg.bollard.insetM,deckY);
  // the shed at the back of the platform, its door toward the pier; drums, crates and the lamp beside it
  const sx0=-halfA+0.35,sx1=sx0+S.widthM,sz0=S.backM,sz1=sz0+S.depthM;
  addShed(layout,sx0,sx1,sz0,sz1,deckY,S.wallM,S.roofRiseM,S.roofOverhangM,S.tone,S.trimTone,'z+');
  addDrum(layout,cfg,halfA-0.6,0.7,deckY);
  addDrum(layout,cfg,halfA-1.25,0.62,deckY);
  addCrates(layout,cfg,halfA-2.6,0.75,deckY);
  layout.lamp=addLampPost(layout,cfg,halfA-cfg.lamp.insetM,P.depthM-cfg.lamp.insetM,deckY);
  return turnDockLayout(layout,plan.platformX0,plan.lineZ);
}
// Piles under the platform in a grid (every pile spacing or closer), with a cap along each row across it.
function addPlatformPiles(layout,cfg,ground,halfA,depth,deckY){
  const P=cfg.pile,C=cfg.cap,S=cfg.stringer;
  const capTop=dockFrameBottom(cfg,deckY),capBottom=capTop-C.heightM;
  const cols=Math.max(2,Math.ceil(2*halfA/P.spacingM)+1),rows=Math.max(2,Math.ceil(depth/P.spacingM)+1);
  for(let r=0;r<rows;r++){
    const z=S.insetM+(depth-2*S.insetM)*r/(rows-1);
    let any=false;
    for(let c=0;c<cols;c++){
      const x=-halfA+S.insetM+(2*halfA-2*S.insetM)*c/(cols-1);
      if(addPile(layout,cfg,ground,x,z,capBottom))any=true;
    }
    if(any)dockBox(layout.timber,C.tone,-halfA+0.05,halfA-0.05,capBottom,capTop,z-C.widthM/2,z+C.widthM/2);
  }
}
// A layout turned a quarter about y (its +z becomes +x, its x becomes -z), then moved by ox, oz. Boxes without a roll
// keep their exact extents; the roof planes (rolled) turn by their yaw instead.
function turnDockLayout(layout,ox,oz){
  const turnPart=p=>{
    if(p.kind==='post')return Object.assign({},p,{x:ox+p.z,z:oz-p.x});
    const cx=(p.x0+p.x1)/2,cz=(p.z0+p.z1)/2,hx=(p.x1-p.x0)/2,hz=(p.z1-p.z0)/2,nx=ox+cz,nz=oz-cx;
    if(p.roll)return Object.assign({},p,{x0:nx-hx,x1:nx+hx,z0:nz-hz,z1:nz+hz,yaw:p.yaw+Math.PI/2});
    return Object.assign({},p,{x0:nx-hz,x1:nx+hz,z0:nz-hx,z1:nz+hx});
  };
  const out=createDockLayout();
  for(const key of ['timber','roof','glass','skirt'])out[key]=(layout[key]||[]).map(turnPart);
  if(layout.lamp)out.lamp={x:ox+layout.lamp.z,y:layout.lamp.y,z:oz-layout.lamp.x};
  return out;
}
// Fittings of a deck that runs along z (the home dock): the berth face is at x = faceX, the water toward +dir in x.
function addFenderFaceAlongZ(layout,cfg,faceX,dir,z0,z1,deckY,bottomY){
  const F=cfg.fender,A=cfg.fascia,s=F.sizeM;
  const fx0=faceX,fx1=faceX+dir*A.thicknessM;
  dockBox(layout.timber,A.tone,fx0,fx1,deckY-A.heightM,deckY-cfg.deck.plankThicknessM,z0,z1);
  const count=Math.max(1,Math.floor((z1-z0)/F.spacingM)),step=(z1-z0)/count;
  for(let i=0;i<=count;i++){
    const z=Math.min(z1-s/2,Math.max(z0+s/2,z0+i*step));
    dockBox(layout.timber,F.tone,fx1,fx1+dir*s,bottomY,deckY-0.02,z-s/2,z+s/2);
  }
}
function addFasciaAlongZ(layout,cfg,faceX,dir,z0,z1,deckY){
  const A=cfg.fascia;
  dockBox(layout.timber,A.tone,faceX,faceX+dir*A.thicknessM,deckY-A.heightM,deckY-cfg.deck.plankThicknessM,z0,z1);
}
// A bollard bolted to a floating deck: no pile below.
function addPostBollard(layout,cfg,x,z,deckY){
  const B=cfg.bollard,top=deckY+B.aboveDeckM;
  dockPost(layout.timber,B.tone,x,z,deckY,top-B.capM,B.radiusM,B.sides);
  dockPost(layout.timber,B.capTone,x,z,top-B.capM,top,B.radiusM*1.12,B.sides);
}
function addCleatAlongZ(layout,cfg,x,z,deckY){
  const C=cfg.cleat,hw=C.widthM/2,hb=C.baseM/2;
  dockBox(layout.timber,C.tone,x-hw,x+hw,deckY,deckY+C.heightM*0.6,z-hb,z+hb);
  dockBox(layout.timber,C.tone,x-hw,x+hw,deckY+C.heightM*0.6,deckY+C.heightM,z-C.lengthM/2,z+C.lengthM/2);
}
function addLadderAlongZ(layout,cfg,faceX,z,deckY,bottomY){
  const L=cfg.ladder,half=L.widthM/2,r=L.railM/2,x=faceX+L.standOffM+r;
  for(const side of [-1,1]){
    dockBox(layout.timber,L.tone,x-r,x+r,bottomY,deckY+L.aboveDeckM,z+side*half-r,z+side*half+r);
    dockBox(layout.timber,L.tone,faceX-0.35,x+r,deckY+L.aboveDeckM-L.railM,deckY+L.aboveDeckM,z+side*half-r,z+side*half+r);
  }
  for(let y=bottomY+L.rungSpacingM;y<deckY-0.05;y+=L.rungSpacingM){
    dockBox(layout.timber,L.tone,x-L.rungM/2,x+L.rungM/2,y-L.rungM/2,y+L.rungM/2,z-half,z+half);
  }
}

/* ---- the supply-run dock (sim.world.addDock) ---- */
// Model space: origin at the dock's position, +z toward the shore; the aircraft berths off the -z end. Fixed on
// piles at the cabin docks' deck height.
function layoutMissionDock(cfg,deckY){
  const layout=createDockLayout(),M=cfg.mission,half=M.widthM/2,P=M.platform,S=M.shed,F=M.flag;
  addPlankDeck(layout,cfg,-half,half,M.z0,M.z1,deckY,false,21);
  addPileBents(layout,cfg,null,half,M.z0+cfg.cap.widthM,M.z1,deckY);
  addPlankDeck(layout,cfg,-P.widthM/2,P.widthM/2,P.z0,P.z1,deckY,true,22);
  addHeadPilesAt(layout,cfg,P.widthM,P.z0,P.z1,deckY);
  // the berth end (-z): fenders, bollards, cleats, a ladder
  addFenderFace(layout,cfg,-half,half,M.z0,-1,deckY);
  addDeckSkirt(layout,cfg,-half-cfg.cap.overhangM,half+cfg.cap.overhangM,M.z0-dockFenderReach(cfg),M.z1,deckY);
  addDeckSkirt(layout,cfg,-P.widthM/2,P.widthM/2,P.z0,P.z1,deckY);
  for(const side of [-1,1])addBollard(layout,cfg,null,side*(half-cfg.bollard.insetM),M.z0+cfg.bollard.insetM,deckY);
  addCleatAlongZ(layout,cfg,-half+cfg.cleat.insetM,M.z0+2.2,deckY);
  addCleatAlongZ(layout,cfg,half-cfg.cleat.insetM,M.z0+2.2,deckY);
  addLadder(layout,cfg,half-0.55,M.z0-cfg.fender.sizeM-cfg.fascia.thicknessM,-1,deckY);
  // cargo waiting on the pier, the shed on the platform, the flag beside it
  addCrates(layout,cfg,-half+0.45,-8,deckY);
  addCrate(layout,cfg,-0.6,10.6,deckY,0.7,0.4);
  addDrum(layout,cfg,half-0.6,-9.4,deckY);
  addShed(layout,-S.widthM/2,S.widthM/2,S.zM-S.depthM/2,S.zM+S.depthM/2,deckY,S.wallM,S.roofRiseM,S.roofOverhangM,S.tone,S.trimTone,'z-');
  dockPost(layout.timber,F.poleTone,F.xM,F.zM,deckY,deckY+F.poleM,0.05,6);
  dockBox(layout.timber,F.tone,F.xM+0.05,F.xM+0.05+F.widthM,deckY+F.poleM-F.heightM-0.05,deckY+F.poleM-0.05,F.zM-0.02,F.zM+0.02);
  layout.lamp=addLampPost(layout,cfg,-P.widthM/2+cfg.lamp.insetM,P.z0+cfg.lamp.insetM,deckY);
  return layout;
}
function addHeadPilesAt(layout,cfg,width,z0,z1,deckY){
  const capBottom=dockFrameBottom(cfg,deckY)-cfg.cap.heightM,half=width/2-cfg.stringer.insetM;
  for(const x of [-half,half])for(const z of [z0+0.3,(z0+z1)/2,z1-0.3])addPile(layout,cfg,null,x,z,capBottom);
}

/* ---- far level of detail ---- */
/**
 * A cabin site as a few boxes, for chunks too coarse for the full model: the cabin as a block from below the ground
 * to its eaves and the dock as two slabs. spec: { halfWidth, halfDepth, bottomY, eavesY, shoreZ, headZ, deckY }.
 * The roof is left to the view (the cabin's own hip roof).
 */
function layoutFarSite(spec,cfg){
  const layout=createDockLayout(),F=cfg.far,H=cfg.head,halfPier=cfg.deck.widthM/2;
  dockBox(layout.timber,F.wallTone,-spec.halfWidth,spec.halfWidth,spec.bottomY,spec.eavesY,-spec.halfDepth,spec.halfDepth);
  const bottom=spec.deckY-F.deckThicknessM,headZ0=spec.headZ-H.depthM/2;
  if(headZ0>spec.shoreZ)dockBox(layout.timber,F.deckTone,-halfPier,halfPier,bottom,spec.deckY,spec.shoreZ,headZ0);
  dockBox(layout.timber,F.deckTone,-H.widthM/2,H.widthM/2,bottom,spec.deckY,headZ0,spec.headZ+H.depthM/2);
  return layout;
}

/**
 * A cabin's dock of any style (layoutCabinDock) as a few slabs, for chunks too coarse for the full model. spec: {
 * style, shoreZ, headZ, deckY (the head's), pierY (the pier's), jogZ, offsetX (an L-shaped pier), rampTopZ (a
 * pontoon) }. A floating head's
 * slab stands at its deck height above the calm sea.
 */
function layoutFarDock(spec,cfg){
  const layout=createDockLayout(),F=cfg.far,H=cfg.head,half=spec.style==='quay'?DOCK_LOOKS.quay.halfWidthM:cfg.deck.widthM/2;
  const pierY=spec.pierY==null?spec.deckY:spec.pierY,headZ0=spec.headZ-H.depthM/2;
  const slab=(x0,x1,z0,z1,y)=>{if(z1-z0>0.05)dockBox(layout.timber,F.deckTone,x0,x1,y-F.deckThicknessM,y,z0,z1);};
  if(spec.style==='lpier'){
    slab(-half,half,spec.shoreZ,spec.jogZ+half,pierY);
    slab(half,spec.offsetX+half,spec.jogZ-half,spec.jogZ+half,pierY);
    slab(spec.offsetX-half,spec.offsetX+half,spec.jogZ+half,headZ0,pierY);
  } else if(spec.style==='pontoon'){
    slab(-half,half,spec.shoreZ,spec.rampTopZ,pierY);
    slab(-DOCK_LOOKS.ramp.widthM/2,DOCK_LOOKS.ramp.widthM/2,spec.rampTopZ,headZ0,(pierY+spec.deckY)/2);
  } else {
    slab(-half,half,spec.shoreZ,headZ0,pierY);
  }
  slab(-H.widthM/2,H.widthM/2,headZ0,spec.headZ+H.depthM/2,spec.deckY);
  return layout;
}

/* ---- measuring a layout (tests, budgets) ---- */
// { min: [x, y, z], max: [x, y, z] } over the parts of one list.
function dockPartsBounds(parts){
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const p of parts){
    const lo=p.kind==='post'?[p.x-p.r,p.y0,p.z-p.r]:[p.x0,p.y0,p.z0];
    const hi=p.kind==='post'?[p.x+p.r,p.y1,p.z+p.r]:[p.x1,p.y1,p.z1];
    for(let k=0;k<3;k++){if(lo[k]<min[k])min[k]=lo[k];if(hi[k]>max[k])max[k]=hi[k];}
  }
  return {min,max};
}
