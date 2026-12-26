'use strict';
/* js/core/structure-model.js: buildings, towers and boats as plain numbers, pure logic (no DOM, no BABYLON, no sim;
   unit-tested in Node). The kit that js/core/settlement-model.js (villages, lighthouse stations, camps, huts, the
   anchored fishing boat) and js/core/landmark-model.js (the lighthouse, the wreck, the cannery) are laid out with.

   A structure layout is a dock layout (js/core/dock-model.js) with two more lists:
     shell:  parts drawn with the vertex-coloured timber material that are not solid by themselves: boxes and posts
             as in a dock, and flat faces { kind: 'tri', a, b, c, tone } and { kind: 'quad', a, b, c, d, tone }
             (corners [x, y, z], counter-clockwise seen from outside) for what boxes cannot make: a tapered tower, a
             gable, a hull.
     solids: the few boxes and posts the structure is solid with (js/core/dock-collision-model.js): a house is one
             box, a tower one post. Never drawn.
   roof (dark roofing) and glass (panes that glow at dusk) are the dock's lists; `beacons` are lights the view adds
   ({ x, y, z, kind: 'lighthouse' }). Model space is the caller's: metres, y = height above the sea. */

const STRUCTURE_TONES={
  stone:0x8b8d8a,        // footings, plinths
  concrete:0xa6a7a2,
  white:0xe9e6dc,
  trim:0xe8e2d4,
  red:0x9c2f24,          // Falu red
  ochre:0xd3a13b,
  blue:0x4f7389,
  green:0x4c6b4f,
  brown:0x6e4a2e,
  tar:0x3a3530,          // tarred timber
  slate:0x3b4146,
  tile:0xb8452d,         // red roof tiles, bright enough to pick a house out from the air
  roofGreen:0x4f7d5a,    // painted sheet roofs
  roofBlue:0x4d7fa6,
  rust:0x8b4a2b,
  rustDark:0x5b3423,
  rustLight:0xa9683a,
  steel:0x6f7578,
  hullBlue:0x1f3a57,
  hullGreen:0x27503f,
  hullRed:0xa8321f,
  hullBlack:0x23262a,
  orange:0xe2742a,
  yellow:0xe0b02c,
  log:0x8a6a45,
  logEnd:0xc9a878,
  panel:0x23364f,        // solar panels
  dark:0x1c2023,         // empty windows
  brick:0x93513a,
};

function createStructureLayout(){
  return {timber:[],roof:[],glass:[],shell:[],solids:[],lamp:null,beacons:[]};
}

/* ---- flat faces ---- */
function structureQuad(list,tone,a,b,c,d){
  list.push({kind:'quad',a,b,c,d,tone});
}
function structureTri(list,tone,a,b,c){
  list.push({kind:'tri',a,b,c,tone});
}

// An upright tapered post from y0 (radius r0) to y1 (radius r1), flat sided, with a flat top when capped.
function addFrustum(list,tone,x,z,y0,y1,r0,r1,sides,capped){
  const offset=Math.PI/sides;
  for(let i=0;i<sides;i++){
    const a=offset+i/sides*Math.PI*2,b=offset+(i+1)/sides*Math.PI*2;
    const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
    const a0=[x+ca*r0,y0,z+sa*r0],b0=[x+cb*r0,y0,z+sb*r0],a1=[x+ca*r1,y1,z+sa*r1],b1=[x+cb*r1,y1,z+sb*r1];
    if(r1>1e-6)structureQuad(list,tone,a0,a1,b1,b0);
    else structureTri(list,tone,a0,[x,y1,z],b0);
    if(capped&&r1>1e-6)structureTri(list,tone,[x,y1,z],b1,a1);
  }
}

// A dome: rings of flat faces from radius r at y0 up to the top at y0 + height.
function addDome(list,tone,x,z,y0,r,height,sides,rings){
  for(let k=0;k<rings;k++){
    const t0=k/rings*Math.PI/2,t1=(k+1)/rings*Math.PI/2;
    addFrustum(list,tone,x,z,y0+Math.sin(t0)*height,y0+Math.sin(t1)*height,Math.cos(t0)*r,Math.cos(t1)*r,sides,false);
  }
}

// A gable roof over x0..x1, z0..z1 from the eaves at y0 to the ridge `rise` higher; the ridge runs along z unless
// alongX. The two slopes go to `roofList` (overhanging by `overhang`), the two gable triangles to `wallList`.
function addGableRoof(roofList,roofTone,wallList,wallTone,x0,x1,z0,z1,y0,rise,overhang,alongX){
  const y1=y0+rise,drop=overhang*rise/Math.max(0.01,(alongX?(z1-z0):(x1-x0))/2);
  if(alongX){
    const zm=(z0+z1)/2,ex0=x0-overhang,ex1=x1+overhang,ez0=z0-overhang,ez1=z1+overhang,ye=y0-drop;
    structureQuad(roofList,roofTone,[ex0,ye,ez1],[ex1,ye,ez1],[ex1,y1,zm],[ex0,y1,zm]);
    structureQuad(roofList,roofTone,[ex1,ye,ez0],[ex0,ye,ez0],[ex0,y1,zm],[ex1,y1,zm]);
    structureTri(wallList,wallTone,[x1,y0,z1],[x1,y0,z0],[x1,y1,zm]);
    structureTri(wallList,wallTone,[x0,y0,z0],[x0,y0,z1],[x0,y1,zm]);
    return;
  }
  const xm=(x0+x1)/2,ex0=x0-overhang,ex1=x1+overhang,ez0=z0-overhang,ez1=z1+overhang,ye=y0-drop;
  structureQuad(roofList,roofTone,[ex1,ye,ez1],[ex1,ye,ez0],[xm,y1,ez0],[xm,y1,ez1]);
  structureQuad(roofList,roofTone,[ex0,ye,ez0],[ex0,ye,ez1],[xm,y1,ez1],[xm,y1,ez0]);
  structureTri(wallList,wallTone,[x0,y0,z1],[x1,y0,z1],[xm,y1,z1]);
  structureTri(wallList,wallTone,[x1,y0,z0],[x0,y0,z0],[xm,y1,z0]);
}

// A pyramid roof (a spire when tall) over x0..x1, z0..z1 from y0 to its point `rise` higher.
function addPyramidRoof(list,tone,x0,x1,z0,z1,y0,rise){
  const top=[(x0+x1)/2,y0+rise,(z0+z1)/2];
  structureTri(list,tone,[x0,y0,z1],[x1,y0,z1],top);
  structureTri(list,tone,[x1,y0,z1],[x1,y0,z0],top);
  structureTri(list,tone,[x1,y0,z0],[x0,y0,z0],top);
  structureTri(list,tone,[x0,y0,z0],[x0,y0,z1],top);
}

// A box as six flat faces: unlike a dock box it can be turned any way afterwards (turnStructureParts).
function addFlatBox(list,tone,x0,x1,y0,y1,z0,z1){
  const p=(x,y,z)=>[x,y,z];
  structureQuad(list,tone,p(x1,y0,z1),p(x1,y0,z0),p(x1,y1,z0),p(x1,y1,z1));
  structureQuad(list,tone,p(x0,y0,z0),p(x0,y0,z1),p(x0,y1,z1),p(x0,y1,z0));
  structureQuad(list,tone,p(x0,y1,z1),p(x1,y1,z1),p(x1,y1,z0),p(x0,y1,z0));
  structureQuad(list,tone,p(x0,y0,z0),p(x1,y0,z0),p(x1,y0,z1),p(x0,y0,z1));
  structureQuad(list,tone,p(x0,y0,z1),p(x1,y0,z1),p(x1,y1,z1),p(x0,y1,z1));
  structureQuad(list,tone,p(x1,y0,z0),p(x0,y0,z0),p(x0,y1,z0),p(x1,y1,z0));
}

// A log (or a pipe, a tank on its side) lying along x from x0 to x1, its axis at y, z: flat sided, with end faces.
function addLyingLog(list,tone,endTone,x0,x1,y,z,r,sides){
  const ring=x=>{
    const points=[];
    for(let i=0;i<sides;i++){
      const a=(i+0.5)/sides*Math.PI*2;
      points.push([x,y+Math.sin(a)*r,z+Math.cos(a)*r]);
    }
    return points;
  };
  const near=ring(x0),far=ring(x1);
  for(let i=0;i<sides;i++){
    const j=(i+1)%sides;
    structureQuad(list,tone,near[j],near[i],far[i],far[j]);
    structureTri(list,endTone,[x0,y,z],near[i],near[j]);
    structureTri(list,endTone,[x1,y,z],far[j],far[i]);
  }
}

/* ---- moving parts about ---- */
function turnPoint(p,cos,sin,x,y,z){
  const px=p[0],pz=p[2];
  p[0]=x+px*cos+pz*sin;
  p[1]+=y;
  p[2]=z-px*sin+pz*cos;
}
// Turns the parts list[from..] by yaw about the origin's y axis (as a node's rotation.y), then moves them by x, y, z.
function moveStructureParts(list,from,x,y,z,yaw){
  const cos=Math.cos(yaw||0),sin=Math.sin(yaw||0);
  for(let i=from;i<list.length;i++){
    const p=list[i];
    if(p.kind==='tri'||p.kind==='quad'){
      turnPoint(p.a,cos,sin,x,y,z);turnPoint(p.b,cos,sin,x,y,z);turnPoint(p.c,cos,sin,x,y,z);
      if(p.d)turnPoint(p.d,cos,sin,x,y,z);
    } else if(p.kind==='post'){
      const c=[p.x,0,p.z];
      turnPoint(c,cos,sin,x,0,z);
      p.x=c[0];p.z=c[2];p.y0+=y;p.y1+=y;
    } else {
      const c=[(p.x0+p.x1)/2,0,(p.z0+p.z1)/2],hx=(p.x1-p.x0)/2,hz=(p.z1-p.z0)/2;
      turnPoint(c,cos,sin,x,0,z);
      p.x0=c[0]-hx;p.x1=c[0]+hx;p.z0=c[2]-hz;p.z1=c[2]+hz;p.y0+=y;p.y1+=y;
      p.yaw=(p.yaw||0)+(yaw||0);
    }
  }
}
// Makes the flat faces list[from..] `scale` times bigger about the origin.
function scaleStructureParts(list,from,scale){
  const grow=p=>{p[0]*=scale;p[1]*=scale;p[2]*=scale;};
  for(let i=from;i<list.length;i++){
    const p=list[i];
    if(p.kind!=='tri'&&p.kind!=='quad')continue;
    grow(p.a);grow(p.b);grow(p.c);
    if(p.d)grow(p.d);
  }
}
// Rolls the flat faces list[from..] about the x axis through y = pivotY, z = 0 (a ship heeled over on a beach).
function heelStructureParts(list,from,angle,pivotY){
  const cos=Math.cos(angle),sin=Math.sin(angle);
  const heel=p=>{
    const y=p[1]-pivotY,z=p[2];
    p[1]=pivotY+y*cos-z*sin;
    p[2]=y*sin+z*cos;
  };
  for(let i=from;i<list.length;i++){
    const p=list[i];
    if(p.kind!=='tri'&&p.kind!=='quad')continue;
    heel(p.a);heel(p.b);heel(p.c);
    if(p.d)heel(p.d);
  }
}
// Moves every list of a layout made at the origin: its drawn parts, its solids, its lamp and its beacons.
function moveStructure(layout,marks,x,y,z,yaw){
  for(const name of ['timber','roof','glass','shell','solids'])moveStructureParts(layout[name],marks[name],x,y,z,yaw);
  const cos=Math.cos(yaw||0),sin=Math.sin(yaw||0);
  for(let i=marks.beacons;i<layout.beacons.length;i++){
    const b=layout.beacons[i],bx=b.x,bz=b.z;
    b.x=x+bx*cos+bz*sin;b.y+=y;b.z=z-bx*sin+bz*cos;
  }
}
// Where every list of a layout ends now: parts added after this can be moved together (moveStructure).
function structureMarks(layout){
  return {timber:layout.timber.length,roof:layout.roof.length,glass:layout.glass.length,shell:layout.shell.length,
    solids:layout.solids.length,beacons:layout.beacons.length};
}

/* ---- the ground under a footprint ---- */
// Lowest and highest ground under the rectangle x0..x1, z0..z1: { low, high }. ground(x, z) in the layout's space.
function footprintGround(ground,x0,x1,z0,z1){
  let low=Infinity,high=-Infinity;
  const STEPS=3;
  for(let j=0;j<=STEPS;j++){
    for(let i=0;i<=STEPS;i++){
      const h=ground(x0+(x1-x0)*i/STEPS,z0+(z1-z0)*j/STEPS);
      if(h<low)low=h;
      if(h>high)high=h;
    }
  }
  return {low,high};
}

/* ---- houses ---- */
const HOUSE_LOOK={
  floorAboveGroundM:0.25,  // floor above the highest ground under the house
  footingBelowM:0.7,       // the footing reaches this far below the lowest ground
  footingInsetM:0.12,
  doorWidthM:0.95,doorHeightM:2,
  windowWidthM:1,windowHeightM:1.2,windowSillM:1.05,
  floorM:2.7,              // from one floor's windows to the next
  proudM:0.05,             // door, panes and frames stand this far out of the wall
  frameM:0.09,
  chimneyM:0.6,
};

// One pane with its frame on the wall at z = faceZ (dir +1: the wall faces +z), centred on x.
function addWindowZ(layout,x,y0,faceZ,dir){
  const L=HOUSE_LOOK,half=L.windowWidthM/2;
  dockBox(layout.glass,null,x-half,x+half,y0,y0+L.windowHeightM,faceZ,faceZ+dir*L.proudM);
  dockBox(layout.shell,STRUCTURE_TONES.trim,x-half-L.frameM,x+half+L.frameM,y0-L.frameM,y0+L.windowHeightM+L.frameM,faceZ,faceZ+dir*L.proudM*0.5);
}
function addWindowX(layout,z,y0,faceX,dir){
  const L=HOUSE_LOOK,half=L.windowWidthM/2;
  dockBox(layout.glass,null,faceX,faceX+dir*L.proudM,y0,y0+L.windowHeightM,z-half,z+half);
  dockBox(layout.shell,STRUCTURE_TONES.trim,faceX,faceX+dir*L.proudM*0.5,y0-L.frameM,y0+L.windowHeightM+L.frameM,z-half-L.frameM,z+half+L.frameM);
}

/**
 * A house on a stone footing: walls, a gable roof, a door toward +z (the water), windows and a chimney.
 * spec: { x, z (centre), widthM (along x), depthM (along z), wallM, riseM, wallTone, roofTone (null: dark roofing),
 *   ridgeAlongX, ground(x, z), detail (false: the far level of detail: walls and roof only), chimney }.
 * Returns the floor height.
 */
function addHouse(layout,spec){
  const L=HOUSE_LOOK,T=STRUCTURE_TONES;
  const x0=spec.x-spec.widthM/2,x1=spec.x+spec.widthM/2,z0=spec.z-spec.depthM/2,z1=spec.z+spec.depthM/2;
  const under=footprintGround(spec.ground,x0,x1,z0,z1);
  const floorY=under.high+L.floorAboveGroundM,eaves=floorY+spec.wallM;
  dockBox(layout.shell,T.stone,x0+L.footingInsetM,x1-L.footingInsetM,under.low-L.footingBelowM,floorY,z0+L.footingInsetM,z1-L.footingInsetM);
  dockBox(layout.shell,spec.wallTone,x0,x1,floorY,eaves,z0,z1);
  const roofList=spec.roofTone==null?layout.roof:layout.shell;
  addGableRoof(roofList,spec.roofTone,layout.shell,spec.wallTone,x0,x1,z0,z1,eaves,spec.riseM,0.35,spec.ridgeAlongX);
  layout.solids.push({kind:'box',x0,x1,y0:under.low-L.footingBelowM,y1:eaves+spec.riseM*0.5,z0,z1,yaw:0,roll:0});
  const sill=floorY+L.windowSillM;
  if(!spec.detail)return floorY;
  // a window every three metres or so along the front, a row for each floor; one in each end wall per floor
  const across=Math.max(2,Math.round(spec.widthM/3.2)),floors=spec.wallM>=5.5?2:1;
  for(let floor=0;floor<floors;floor++){
    const y=sill+floor*L.floorM;
    for(let i=0;i<across;i++){
      const x=spec.x+((i+0.5)/across-0.5)*spec.widthM*0.84;
      if(floor===0&&Math.abs(x-spec.x)<L.doorWidthM/2+L.windowWidthM/2+0.2)continue;
      addWindowZ(layout,x,y,z1,1);
    }
    for(const side of [-1,1])addWindowX(layout,spec.z,y,side>0?x1:x0,side);
  }
  dockBox(layout.shell,T.trim,spec.x-L.doorWidthM/2,spec.x+L.doorWidthM/2,floorY,floorY+L.doorHeightM,z1,z1+L.proudM);
  for(const cx of [x0,x1])for(const cz of [z0,z1])dockBox(layout.shell,T.trim,cx-0.07,cx+0.07,floorY,eaves,cz-0.07,cz+0.07);
  if(spec.chimney!==false){
    const half=L.chimneyM/2,cx=spec.x+spec.widthM*0.22,cz=spec.z-spec.depthM*0.15;
    dockBox(layout.shell,T.brick,cx-half,cx+half,eaves,eaves+spec.riseM+0.7,cz-half,cz+half);
  }
  return floorY;
}

/**
 * A small white church: nave with a steep roof, a square tower at its landward end with a spire.
 * spec: { x, z, ground, detail }. The nave is 9 m along x by 14 m along z; the tower stands at the -z end.
 */
function addChurch(layout,spec){
  const T=STRUCTURE_TONES,NAVE_W=9,NAVE_D=14,WALL=6,RISE=4.6,TOWER=4.6,TOWER_H=14.5,SPIRE=10;
  const x0=spec.x-NAVE_W/2,x1=spec.x+NAVE_W/2,z0=spec.z-NAVE_D/2,z1=spec.z+NAVE_D/2;
  const under=footprintGround(spec.ground,x0,x1,z0,z1);
  const floorY=under.high+HOUSE_LOOK.floorAboveGroundM,eaves=floorY+WALL;
  dockBox(layout.shell,T.stone,x0+0.1,x1-0.1,under.low-HOUSE_LOOK.footingBelowM,floorY,z0+0.1,z1-0.1);
  dockBox(layout.shell,T.white,x0,x1,floorY,eaves,z0,z1);
  addGableRoof(layout.shell,T.tile,layout.shell,T.white,x0,x1,z0,z1,eaves,RISE,0.4,false);
  const tx0=spec.x-TOWER/2,tx1=spec.x+TOWER/2,tz0=z0-TOWER*0.6,tz1=z0+TOWER*0.4,towerTop=floorY+TOWER_H;
  dockBox(layout.shell,T.white,tx0,tx1,under.low-HOUSE_LOOK.footingBelowM,towerTop,tz0,tz1);
  addPyramidRoof(layout.shell,T.tile,tx0-0.3,tx1+0.3,tz0-0.3,tz1+0.3,towerTop,SPIRE);
  layout.solids.push({kind:'box',x0,x1,y0:under.low-1,y1:eaves+RISE*0.5,z0,z1,yaw:0,roll:0});
  layout.solids.push({kind:'box',x0:tx0,x1:tx1,y0:under.low-1,y1:towerTop+SPIRE*0.6,z0:tz0,z1:tz1,yaw:0,roll:0});
  if(!spec.detail)return;
  for(const z of [spec.z-4,spec.z-1,spec.z+2,spec.z+5]){
    for(const side of [-1,1])for(const y of [1.6,3])addWindowX(layout,z,floorY+y,side>0?x1:x0,side);
  }
  dockBox(layout.shell,T.brown,spec.x-1,spec.x+1,floorY,floorY+3,z1,z1+0.06);
  dockBox(layout.shell,T.dark,spec.x-0.8,spec.x+0.8,towerTop-3.2,towerTop-1.2,tz0-0.05,tz0);
}

/* ---- the lighthouse tower ---- */
/**
 * A lighthouse: a stone plinth, a tapered white tower with red bands, a gallery, the lantern room (glass: it glows
 * at dusk) under a red cap. spec: { x, z, groundLow, groundHigh, heightM (plinth top to the gallery), detail }.
 * Adds a beacon at the lantern and returns it.
 */
function addLighthouseTower(layout,spec){
  const T=STRUCTURE_TONES,SIDES=12,BANDS=5;
  const baseR=spec.heightM*0.16,topR=baseR*0.62,plinthTop=spec.groundHigh+1.2;
  addFrustum(layout.shell,T.stone,spec.x,spec.z,spec.groundLow-1,plinthTop,baseR*1.35,baseR*1.3,SIDES,true);
  for(let k=0;k<BANDS;k++){
    const t0=k/BANDS,t1=(k+1)/BANDS;
    const tone=k%2===1?T.red:T.white;
    addFrustum(layout.shell,tone,spec.x,spec.z,plinthTop+t0*spec.heightM,plinthTop+t1*spec.heightM,
      baseR+(topR-baseR)*t0,baseR+(topR-baseR)*t1,SIDES,false);
  }
  const galleryY=plinthTop+spec.heightM,galleryR=topR*1.45,lanternR=topR*0.72,lanternH=spec.heightM*0.13;
  addFrustum(layout.shell,T.tar,spec.x,spec.z,galleryY-0.35,galleryY,topR,galleryR,SIDES,true);
  addFrustum(layout.shell,T.tar,spec.x,spec.z,galleryY,galleryY+0.25,galleryR,galleryR,SIDES,true);
  addFrustum(layout.glass,null,spec.x,spec.z,galleryY+0.25,galleryY+0.25+lanternH,lanternR,lanternR,SIDES,true);
  const capY=galleryY+0.25+lanternH;
  addFrustum(layout.shell,T.red,spec.x,spec.z,capY,capY+lanternH*0.7,lanternR*1.25,0,SIDES,false);
  addFrustum(layout.shell,T.red,spec.x,spec.z,capY-0.12,capY,lanternR*1.25,lanternR*1.25,SIDES,false);
  if(spec.detail){
    const RAIL_POSTS=SIDES;
    for(let i=0;i<RAIL_POSTS;i++){
      const a=i/RAIL_POSTS*Math.PI*2;
      dockPost(layout.shell,T.tar,spec.x+Math.cos(a)*galleryR*0.96,spec.z+Math.sin(a)*galleryR*0.96,galleryY+0.25,galleryY+1.25,0.05,4);
    }
    addFrustum(layout.shell,T.tar,spec.x,spec.z,galleryY+1.2,galleryY+1.3,galleryR*0.99,galleryR*0.99,SIDES,false);
    dockBox(layout.shell,T.tar,spec.x-0.55,spec.x+0.55,plinthTop,plinthTop+2.1,spec.z+baseR*0.93,spec.z+baseR*1.02);
    dockPost(layout.shell,T.tar,spec.x,spec.z,capY+lanternH*0.7,capY+lanternH*0.7+1.2,0.06,4);
  }
  layout.solids.push({kind:'post',x:spec.x,z:spec.z,y0:spec.groundLow-1,y1:capY+lanternH*0.7,r:baseR*1.1});
  const beacon={kind:'lighthouse',x:spec.x,y:galleryY+0.25+lanternH/2,z:spec.z,r:lanternR};
  layout.beacons.push(beacon);
  return beacon;
}

/* ---- boats ---- */
// Half the beam of a hull at t (0 at the bow, 1 at the stern): a pointed bow, full amidships, a squarer stern.
function hullHalfBeam(t,halfBeam){
  const bow=Math.min(1,t/0.32),stern=Math.min(1,(1-t)/0.12);
  return halfBeam*Math.pow(Math.sin(bow*Math.PI/2),0.75)*(0.72+0.28*Math.min(1,stern));
}
/**
 * A hull lying along x (the bow at -length/2), floating at y = 0: sides from the gunwale down to a narrower
 * bottom, a deck inside the bulwark. spec: { lengthM, beamM, deckM (deck above the water), bulwarkM, draughtM,
 *   tone, bottomTone, deckTone, stations }.
 */
function addHull(list,spec){
  const N=spec.stations,half=spec.lengthM/2,top=spec.deckM+spec.bulwarkM;
  const station=i=>{
    const t=i/N,x=-half+t*spec.lengthM,b=hullHalfBeam(t,spec.beamM/2);
    const sheer=(1-t)*(1-t)*spec.lengthM*0.035; // the bow rides higher
    return {x,b,top:top+sheer,deck:spec.deckM+sheer*0.8};
  };
  for(let i=0;i<N;i++){
    const s0=station(i),s1=station(i+1);
    const WATERLINE=0.15,bottom=-spec.draughtM,tuck=0.62;
    for(const side of [-1,1]){
      const a=[s0.x,s0.top,side*s0.b],b=[s1.x,s1.top,side*s1.b];
      const aw=[s0.x,WATERLINE,side*s0.b*0.96],bw=[s1.x,WATERLINE,side*s1.b*0.96];
      const ak=[s0.x,bottom,side*s0.b*tuck],bk=[s1.x,bottom,side*s1.b*tuck];
      if(side>0){
        structureQuad(list,spec.tone,aw,bw,b,a);
        structureQuad(list,spec.bottomTone,ak,bk,bw,aw);
      } else {
        structureQuad(list,spec.tone,bw,aw,a,b);
        structureQuad(list,spec.bottomTone,bk,ak,aw,bw);
      }
      // the inside of the bulwark, so the deck sits in a well
      const ai=[s0.x,s0.top,side*s0.b*0.9],bi=[s1.x,s1.top,side*s1.b*0.9];
      const ad=[s0.x,s0.deck,side*s0.b*0.9],bd=[s1.x,s1.deck,side*s1.b*0.9];
      if(side>0){
        structureQuad(list,spec.tone,a,b,bi,ai);
        structureQuad(list,spec.tone,ai,bi,bd,ad);
      } else {
        structureQuad(list,spec.tone,b,a,ai,bi);
        structureQuad(list,spec.tone,bi,ai,ad,bd);
      }
    }
    structureQuad(list,spec.deckTone,[s0.x,s0.deck,s0.b*0.9],[s1.x,s1.deck,s1.b*0.9],[s1.x,s1.deck,-s1.b*0.9],[s0.x,s0.deck,-s0.b*0.9]);
  }
  const stern=station(N);
  structureQuad(list,spec.tone,[stern.x,-spec.draughtM,stern.b*0.62],[stern.x,-spec.draughtM,-stern.b*0.62],[stern.x,stern.top,-stern.b],[stern.x,stern.top,stern.b]);
}

/**
 * A small fishing boat (a sjark, 7.5 m): hull, a little wheelhouse aft, a mast. Made at the origin along x, then
 * moved to spec.x, spec.z and turned by spec.yaw. spec: { x, z, yaw, tone, detail }.
 */
function addSmallBoat(layout,spec){
  const T=STRUCTURE_TONES,marks=structureMarks(layout),LENGTH=7.5,BEAM=2.7,DECK=0.55;
  addHull(layout.shell,{lengthM:LENGTH,beamM:BEAM,deckM:DECK,bulwarkM:0.4,draughtM:0.5,tone:spec.tone,bottomTone:T.hullRed,deckTone:T.concrete,stations:spec.detail?8:5});
  addFlatBox(layout.shell,T.white,0.6,2.5,DECK,DECK+1.9,-0.85,0.85);
  addFlatBox(layout.shell,spec.tone,0.5,2.6,DECK+1.9,DECK+2,-0.95,0.95);
  if(spec.detail){
    dockBox(layout.glass,null,0.56,0.6,DECK+1,DECK+1.6,-0.7,0.7);
    dockPost(layout.shell,T.tar,-0.6,0,DECK,DECK+3.2,0.05,4);
    dockPost(layout.shell,T.orange,-2.2,0.5,DECK,DECK+0.5,0.28,6);
  }
  layout.solids.push({kind:'box',x0:-LENGTH/2,x1:LENGTH/2,y0:-0.6,y1:DECK+0.4,z0:-BEAM/2*0.85,z1:BEAM/2*0.85,yaw:0,roll:0});
  moveStructure(layout,marks,spec.x,0,spec.z,spec.yaw);
}

/**
 * The anchored fishing boat, a trawler 22 m long: made at the origin along x with the bow at -x, then moved and
 * turned. The working deck amidships is low and clear (an aircraft moors alongside it with a wing over it); the
 * wheelhouse stands aft, the mast and its derrick forward. spec: { x, z, yaw, lengthM, beamM, deckM, detail }.
 */
function addTrawler(layout,spec){
  const T=STRUCTURE_TONES,marks=structureMarks(layout);
  const L=spec.lengthM,B=spec.beamM,deck=spec.deckM,BULWARK=0.75;
  // a red hull and a white wheelhouse: what picks a boat out on dark water from the air
  addHull(layout.shell,{lengthM:L,beamM:B,deckM:deck,bulwarkM:BULWARK,draughtM:1.4,tone:T.hullRed,bottomTone:T.hullBlack,deckTone:T.concrete,stations:spec.detail?14:7});
  // the wheelhouse aft: white, with a row of panes and a dark roof
  const hx0=L*0.22,hx1=L*0.42,hz=B*0.3,houseTop=deck+2.6,bridgeTop=houseTop+2.3;
  addFlatBox(layout.shell,T.white,hx0,hx1,deck,houseTop,-hz,hz);
  addFlatBox(layout.shell,T.white,hx0+0.3,hx1-1.2,houseTop,bridgeTop,-hz*0.85,hz*0.85);
  addFlatBox(layout.shell,T.white,hx0+0.1,hx1-1,bridgeTop,bridgeTop+0.12,-hz*0.95,hz*0.95);
  if(spec.detail)dockBox(layout.glass,null,hx0+0.24,hx0+0.3,houseTop+0.9,houseTop+1.8,-hz*0.75,hz*0.75);
  // the funnel and the mast with its derrick
  addFrustum(layout.shell,T.orange,hx1-0.6,0,houseTop,houseTop+2.2,0.45,0.4,8,true);
  const mastX=-L*0.3,mastTop=deck+8.5;
  dockPost(layout.shell,T.ochre,mastX,0,deck,mastTop,0.14,6);
  dockBox(layout.shell,T.ochre,mastX,mastX+5.2,deck+4.2,deck+4.4,-0.08,0.08,0,0.5);
  if(spec.detail){
    // deck gear: the net drum aft of the hold, a winch, the hatch, a stack of fish boxes and floats
    addLyingLog(layout.shell,T.steel,T.rustDark,hx0-1.6,hx0-0.4,deck+0.75,0,0.7,8);
    addFlatBox(layout.shell,T.steel,-1.4,1.2,deck,deck+0.45,-1.1,1.1);
    addFlatBox(layout.shell,T.yellow,-4.8,-4,deck,deck+0.8,-1.6,-0.6);
    addFlatBox(layout.shell,T.yellow,-4.8,-4,deck,deck+0.5,-0.4,0.6);
    for(const z of [-1.9,1.9])dockPost(layout.shell,T.orange,-5.8,z,deck,deck+0.6,0.3,6);
    dockPost(layout.shell,T.tar,hx1-1.5,hz*0.5,bridgeTop,bridgeTop+2.6,0.05,4);
    dockBox(layout.shell,T.white,-L*0.47,-L*0.36,deck+BULWARK+0.3,deck+BULWARK+0.36,-0.04,0.04);
  }
  // solid: the hull up to the bulwark, the wheelhouse, the mast
  layout.solids.push({kind:'box',x0:-L/2+1.2,x1:L/2,y0:-1.6,y1:deck+BULWARK,z0:-B/2,z1:B/2,yaw:0,roll:0});
  layout.solids.push({kind:'box',x0:-L/2,x1:-L/2+1.6,y0:-1.6,y1:deck+BULWARK+0.6,z0:-B*0.22,z1:B*0.22,yaw:0,roll:0});
  layout.solids.push({kind:'box',x0:hx0,x1:hx1,y0:deck,y1:bridgeTop,z0:-hz,z1:hz,yaw:0,roll:0});
  layout.solids.push({kind:'post',x:mastX,z:0,y0:deck,y1:mastTop,r:0.2});
  moveStructure(layout,marks,spec.x,0,spec.z,spec.yaw);
}

/* ---- camp and station pieces ---- */
// A pile of logs lying along x, stacked as a pyramid `base` logs wide, on the ground at groundY.
function addLogPile(layout,x,z,groundY,lengthM,base,detail){
  const T=STRUCTURE_TONES,R=0.5,sides=detail?6:4;
  for(let row=0;row<base;row++){
    for(let i=0;i<base-row;i++){
      const lz=z+(i-(base-row-1)/2)*R*2,ly=groundY+R+row*R*1.75;
      addLyingLog(layout.shell,T.log,T.logEnd,x-lengthM/2,x+lengthM/2,ly,lz,R,sides);
    }
  }
  layout.solids.push({kind:'box',x0:x-lengthM/2,x1:x+lengthM/2,y0:groundY-0.5,y1:groundY+base*R*1.6,z0:z-base*R,z1:z+base*R,yaw:0,roll:0});
}
// An open shed: four posts and a roof (a sawmill, a wood store), the long side along x.
function addOpenShed(layout,x,z,ground,widthM,depthM,detail){
  const T=STRUCTURE_TONES,x0=x-widthM/2,x1=x+widthM/2,z0=z-depthM/2,z1=z+depthM/2;
  const under=footprintGround(ground,x0,x1,z0,z1),eaves=under.high+4.6;
  for(const px of [x0,x,x1])for(const pz of [z0,z1])dockBox(layout.shell,T.tar,px-0.18,px+0.18,under.low-0.5,eaves,pz-0.18,pz+0.18);
  addGableRoof(layout.shell,T.tile,layout.shell,T.tar,x0,x1,z0,z1,eaves,2.4,0.6,true);
  if(detail){
    dockBox(layout.shell,T.steel,x-1.6,x+1.6,under.high,under.high+0.9,z-0.5,z+0.5);
    addLyingLog(layout.shell,T.log,T.logEnd,x-2.6,x+2.6,under.high+1.2,z,0.3,6);
  }
  layout.solids.push({kind:'box',x0,x1,y0:under.low-0.5,y1:eaves+0.6,z0,z1,yaw:0,roll:0});
}
// A skidder: a yellow tractor with big wheels and a blade (the logging camp's machine).
function addSkidder(layout,x,z,groundY){
  const T=STRUCTURE_TONES;
  dockBox(layout.shell,T.yellow,x-2,x+2,groundY+0.7,groundY+1.7,z-0.9,z+0.9);
  dockBox(layout.shell,T.yellow,x-0.4,x+1.2,groundY+1.7,groundY+2.9,z-0.8,z+0.8);
  dockBox(layout.shell,T.dark,x-0.45,x+1.25,groundY+2.1,groundY+2.7,z-0.82,z+0.82);
  dockBox(layout.shell,T.steel,x-2.6,x-2.3,groundY+0.2,groundY+1.2,z-1.3,z+1.3);
  for(const wx of [-1.3,1.3])for(const wz of [-1.05,1.05])addLyingLogAcross(layout.shell,T.dark,x+wx,groundY+0.75,z+wz,0.75,0.5);
  layout.solids.push({kind:'box',x0:x-2.6,x1:x+2,y0:groundY-0.3,y1:groundY+2.9,z0:z-1.3,z1:z+1.3,yaw:0,roll:0});
}
// A wheel: a short cylinder with its axle along z, centred on x, y, z.
function addLyingLogAcross(list,tone,x,y,z,r,widthM){
  const SIDES=8,ring=zz=>{
    const points=[];
    for(let i=0;i<SIDES;i++){
      const a=(i+0.5)/SIDES*Math.PI*2;
      points.push([x+Math.cos(a)*r,y+Math.sin(a)*r,zz]);
    }
    return points;
  };
  const near=ring(z-widthM/2),far=ring(z+widthM/2);
  for(let i=0;i<SIDES;i++){
    const j=(i+1)%SIDES;
    structureQuad(list,tone,near[i],near[j],far[j],far[i]);
    structureTri(list,tone,[x,y,z-widthM/2],near[j],near[i]);
    structureTri(list,tone,[x,y,z+widthM/2],far[i],far[j]);
  }
}
// A radio mast: a slender tapered pole in red and white bands with three guy wires, heightM tall.
function addMast(layout,x,z,groundY,heightM,detail){
  const T=STRUCTURE_TONES,BANDS=6;
  for(let k=0;k<BANDS;k++){
    const y0=groundY+heightM*k/BANDS,y1=groundY+heightM*(k+1)/BANDS;
    addFrustum(layout.shell,k%2?T.white:T.red,x,z,y0,y1,0.6-0.36*k/BANDS,0.6-0.36*(k+1)/BANDS,6,k===BANDS-1);
  }
  dockBox(layout.shell,T.concrete,x-0.6,x+0.6,groundY-0.6,groundY+0.3,z-0.6,z+0.6);
  if(detail){
    for(let k=0;k<3;k++){
      const a=k/3*Math.PI*2+0.5,reach=heightM*0.45,gx=x+Math.cos(a)*reach,gz=z+Math.sin(a)*reach,T_M=0.03;
      const top=[x,groundY+heightM*0.8,z],foot=[gx,groundY,gz],side=[-Math.sin(a)*T_M,0,Math.cos(a)*T_M];
      structureQuad(layout.shell,T.steel,[foot[0]-side[0],foot[1],foot[2]-side[2]],[foot[0]+side[0],foot[1],foot[2]+side[2]],
        [top[0]+side[0],top[1],top[2]+side[2]],[top[0]-side[0],top[1],top[2]-side[2]]);
      structureQuad(layout.shell,T.steel,[foot[0]+side[0],foot[1],foot[2]+side[2]],[foot[0]-side[0],foot[1],foot[2]-side[2]],
        [top[0]-side[0],top[1],top[2]-side[2]],[top[0]+side[0],top[1],top[2]+side[2]]);
    }
  }
  layout.solids.push({kind:'post',x,z,y0:groundY-0.5,y1:groundY+heightM,r:0.6});
}
// A white radome on a low grey base.
function addRadome(layout,x,z,groundLow,groundHigh,radiusM){
  const T=STRUCTURE_TONES,baseTop=groundHigh+1.4;
  addFrustum(layout.shell,T.concrete,x,z,groundLow-0.5,baseTop,radiusM*0.8,radiusM*0.8,10,true);
  addDome(layout.shell,T.white,x,z,baseTop,radiusM,radiusM*1.15,10,4);
  layout.solids.push({kind:'post',x,z,y0:groundLow-0.5,y1:baseTop+radiusM*1.15,r:radiusM});
}
// A row of solar panels tilted toward +z, on short legs.
function addSolarArray(layout,x,z,groundY,count){
  const T=STRUCTURE_TONES,PANEL_W=1.7,GAP=0.15,DEPTH=2.2,width=count*(PANEL_W+GAP);
  for(let i=0;i<count;i++){
    const px=x-width/2+i*(PANEL_W+GAP)+PANEL_W/2,low=groundY+0.5,high=groundY+1.7;
    structureQuad(layout.shell,T.panel,[px-PANEL_W/2,low,z+DEPTH/2],[px+PANEL_W/2,low,z+DEPTH/2],[px+PANEL_W/2,high,z-DEPTH/2],[px-PANEL_W/2,high,z-DEPTH/2]);
    structureQuad(layout.shell,T.steel,[px+PANEL_W/2,low,z+DEPTH/2],[px-PANEL_W/2,low,z+DEPTH/2],[px-PANEL_W/2,high,z-DEPTH/2],[px+PANEL_W/2,high,z-DEPTH/2]);
    dockBox(layout.shell,T.steel,px-0.05,px+0.05,groundY-0.3,high,z-DEPTH/2,z-DEPTH/2+0.1);
  }
  layout.solids.push({kind:'box',x0:x-width/2,x1:x+width/2,y0:groundY-0.3,y1:groundY+1.7,z0:z-DEPTH/2,z1:z+DEPTH/2,yaw:0,roll:0});
}
// A weather screen (a white louvred box on legs) and an anemometer pole beside it.
function addWeatherStation(layout,x,z,groundY){
  const T=STRUCTURE_TONES;
  for(const lx of [-0.3,0.3])for(const lz of [-0.3,0.3])dockBox(layout.shell,T.white,x+lx-0.03,x+lx+0.03,groundY-0.2,groundY+1.2,z+lz-0.03,z+lz+0.03);
  dockBox(layout.shell,T.white,x-0.4,x+0.4,groundY+1.2,groundY+1.9,z-0.4,z+0.4);
  dockPost(layout.shell,T.steel,x+2,z,groundY-0.3,groundY+4,0.05,4);
  dockBox(layout.shell,T.steel,x+1.6,x+2.4,groundY+3.9,groundY+3.96,z-0.03,z+0.03);
}
