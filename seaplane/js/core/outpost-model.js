'use strict';
/* js/core/outpost-model.js: how an outpost (a cabin site, js/core/cabin-sites.js) looks, as plain numbers; pure logic
   (no DOM, no BABYLON, no sim; unit-tested in Node). The record says what stands there (`house`, `houseSide`, `dock`);
   this file says how it looks, by a hash of the site, so the same outpost always looks the same:
     cabin       the small cabin: a hip, gable or sod roof
     twostorey   a larger house of two floors under a gable
     boathouse   the cabin, and a boathouse (naust) at the waterline beside the dock
     fishing     a small fishing hut and a drying rack (hjell) hung with fish
     store       a large red store with a loft door and a hoist beam, gable to the water
     cluster     a small cabin, a storehouse on posts (stabbur) and a woodshed
     keeper      the lighthouse keeper's house, white under a red roof; its lantern tower stands on a lot, or is built
                 onto the house where the site has none
   in Norwegian colours (falu red, ochre, white, tar brown, grey blue) with trim, windows, a door, a chimney, a
   pennant on a flagpole on some. Model space is the cabin's (js/core/cabin-view.js): origin at the cabin centre at
   sea level, +z toward the water along the dock, x along the shore. The front wall of every main building is the
   cabin's (z = cabinDepthM / 2), so the porch and the steps down to the dock stay where they are.

   outpostHouseLook(site, rule, seed) -> the look (pure numbers and names); layoutOutpostHouse(look, spec) -> a
   structure layout (js/core/structure-model.js: timber, roof, glass, shell, solids, beacons). */

const OUTPOST_TONES={
  falu:0x8e2b20, ochre:0xb8893a, white:0xe6e2d6, tar:0x4a3527, greyBlue:0x6c8293, cream:0xe0d3b0, pale:0xb9c2bd,
  trimWhite:0xece6d8, trimDark:0x2f3a33, trimRed:0x8e2b20,
  doorGreen:0x2f5240, doorBlue:0x2f4d6b, doorRed:0x7a2a22, doorBrown:0x4c3a2c,
  tile:0x9a3f2a, sheetRed:0x8d2f25, tarRoof:0x2b2927, sod:0x5f7a3b, sodDark:0x46592c, soffit:0x4a3a2c,
  stone:0x8b8d8a, brick:0x93513a, post:0x5c4330, pole:0xe9e6dc,
  fish:0xb9a789, fishDark:0x8e7c62, rackWood:0x7d6a55,
};

const OUTPOST_LOOK={
  wallM:3.2,              // one floor, floor to eaves
  tallWallM:5.7,          // two floors
  floorM:2.7,             // from one floor's windows to the next
  overhangM:0.4,          // roof past the walls
  roofThicknessM:0.14,
  sodThicknessM:0.28,     // a sod roof is thick, with a dark edge board
  windowWidthM:0.95, windowHeightM:1.05, windowSillM:1.05, frameM:0.08, proudM:0.05,
  doorWidthM:0.95, doorHeightM:2,
  cornerM:0.07,           // corner boards
  chimneyM:0.55,
  pitchesDeg:[25,30,35,40],
  sodPitchesDeg:[22,26],
  flagPoleM:8,
  // walls and roofs by style: [wall tones], [roofs]; a roof is 'hip' | 'gable' | 'gableZ' (ridge toward the water) and
  // a finish: 'slate' (dark sheet), 'tile', 'sheet' (red sheet), 'tar' (tarred felt), 'sod'
  styles:{
    cabin:{walls:['tar','falu','ochre','greyBlue','falu','tar'],roofs:[['hip','slate'],['gable','slate'],['gable','sod'],['gable','tile'],['gableZ','tar'],['gable','sod']],chimney:1,flag:0.3,porch:0.8},
    twostorey:{walls:['white','ochre','greyBlue','falu','white','cream'],roofs:[['gable','tile'],['gable','slate'],['gable','sheet'],['hip','slate']],chimney:1,flag:0.4,porch:0.6},
    boathouse:{walls:['falu','tar','ochre','greyBlue'],roofs:[['gable','sod'],['gable','slate'],['hip','slate'],['gable','tile']],chimney:1,flag:0.2,porch:0.6},
    fishing:{walls:['tar','falu','tar','pale'],roofs:[['gable','sod'],['gable','tar'],['gableZ','slate']],chimney:0.6,flag:0,porch:0.3},
    store:{walls:['falu','falu','ochre','falu','white'],roofs:[['gableZ','sheet'],['gableZ','slate'],['gableZ','tile']],chimney:0,flag:0.5,porch:0},
    cluster:{walls:['falu','ochre','tar','greyBlue'],roofs:[['gable','sod'],['gable','slate'],['gable','tile'],['hip','slate']],chimney:1,flag:0.25,porch:0.7},
    keeper:{walls:['white'],roofs:[['gable','tile'],['gable','sheet']],chimney:1,flag:0.7,porch:0.5},
  },
  // a settlement's main building keeps the colour of its kind (js/core/settlement-model.js cabinWalls)
  kindWalls:{village:'falu',lighthouse:'white',research:'orange',logging:'tar'},
  doors:['doorGreen','doorBlue','doorRed','doorBrown','trimWhite'],
  // the boathouse: gable to the water, half on the beach, half over the water
  naust:{widthM:4.6,depthM:8.5,wallM:2.6,riseM:2.1},
  // the drying rack: A-frames along z beside the hut, poles hung with fish
  rack:{lengthM:5.4,heightM:2.5,widthM:1.8,sideM:3.8},
  // the storehouse on posts and the woodshed of a cluster
  stabbur:{widthM:3,depthM:3,legM:0.9,wallM:2.3,sideM:3.4,zM:-1.4},
  woodshed:{widthM:2.4,depthM:1.7,wallM:2.1,sideM:2.6,zM:-2.4},
  // the lean-to over the porch: it meets the wall at most this high above the floor (lower under a low eave), drops
  // this much to its front edge, reaches past the porch front and its sides
  porchRoof:{wallM:3.05,dropM:0.5,frontM:0.3,sideM:0.35,thickM:0.1,minFrontM:2.15},
  // the lantern tower built onto a keeper's house where the site has no lot for a tall one
  lantern:{sizeM:2.6,heightM:9.5,sideM:1.75,zM:0.2},
};

/* ---- choices ---- */
// A small repeatable choice: integer 0..n-1 from a seed and an index (as settlementPick, its own stream).
function outpostPick(seed,i,n){
  let h=Math.imul(i+101,0x9e3779b1)^Math.imul(seed+23,0x85ebca77);
  h=Math.imul(h^(h>>>15),0x2c1b3c6d);
  h=(h^(h>>>13))>>>0;
  return h%n;
}
// 0..1 from a seed and an index.
function outpostRoll(seed,i){
  return outpostPick(seed,i,10007)/10007;
}

/**
 * How the main building of a site looks: { style, widthM, depthM, wallM, wallTone, trimTone, doorTone, roof: { shape,
 * finish, riseM }, chimney (bool), flag (bool), porch (bool: a roof over the porch), side (+1 / -1: where the other buildings stand), tower ('lot' |
 * 'attached' | null) }. site: the cabin record; rule: cabinSites.rule; seed: the site's integer seed.
 */
function outpostHouseLook(site,rule,seed){
  const L=OUTPOST_LOOK,T=OUTPOST_TONES;
  const style=site.house&&L.styles[site.house]?site.house:(site.kind==='lighthouse'?'keeper':'cabin');
  const S=L.styles[style],size=rule.houseSizes[style]||rule.houseSizes.cabin;
  const [shape,finish]=S.roofs[outpostPick(seed,1,S.roofs.length)];
  const pitches=finish==='sod'?L.sodPitchesDeg:L.pitchesDeg;
  const pitch=pitches[outpostPick(seed,2,pitches.length)]*Math.PI/180;
  const span=shape==='gableZ'?size[1]:shape==='gable'?size[1]:Math.min(size[0],size[1]);
  const kindWall=L.kindWalls[site.kind];
  const wallName=kindWall||S.walls[outpostPick(seed,3,S.walls.length)];
  const wallTone=kindWall==='orange'?STRUCTURE_TONES.orange:T[wallName];
  const light=wallName==='white'||wallName==='cream'||wallName==='pale';
  const tall=style==='twostorey'||style==='keeper'||style==='store';
  return {
    style,
    widthM:size[0],depthM:size[1],
    wallM:tall?L.tallWallM:L.wallM,
    wallTone,
    trimTone:light?(style==='keeper'?T.trimWhite:T.trimDark):T.trimWhite,
    doorTone:style==='keeper'?T.doorRed:T[L.doors[outpostPick(seed,4,L.doors.length)]],
    roof:{shape,finish,riseM:span/2*Math.tan(pitch)},
    chimney:outpostRoll(seed,5)<S.chimney,
    flag:outpostRoll(seed,6)<S.flag,
    porch:outpostRoll(seed,7)<S.porch,
    side:site.houseSide===-1?-1:1,
    tower:site.kind==='lighthouse'?((site.lots||[]).length?'lot':'attached'):null,
  };
}

/* ---- roofs ---- */
// A roof plane of some thickness: its top a, b, c, d (counter-clockwise seen from above) and the same lowered by
// thick, seen from below; the edges closed. Top and edges in `tone` (null: the dark roofing list), the underside in
// `under`.
function addRoofSlab(layout,tone,under,thick,a,b,c,d){
  const top=tone==null?layout.roof:layout.shell;
  const low=p=>[p[0],p[1]-thick,p[2]];
  const la=low(a),lb=low(b),lc=low(c),ld=low(d);
  structureQuad(top,tone,a,b,c,d);
  structureQuad(layout.shell,under,ld,lc,lb,la);
  for(const [p,q,lp,lq] of [[a,b,la,lb],[b,c,lb,lc],[c,d,lc,ld],[d,a,ld,la]])structureQuad(top,tone,lp,lq,q,p);
}
// The finish of a roof: { tone (null: the dark roofing), under, thick }.
function roofFinish(finish){
  const T=OUTPOST_TONES,L=OUTPOST_LOOK;
  if(finish==='sod')return {tone:T.sod,under:T.soffit,thick:L.sodThicknessM,edge:T.sodDark};
  if(finish==='tile')return {tone:T.tile,under:T.soffit,thick:L.roofThicknessM};
  if(finish==='sheet')return {tone:T.sheetRed,under:T.soffit,thick:L.roofThicknessM};
  if(finish==='tar')return {tone:T.tarRoof,under:T.soffit,thick:L.roofThicknessM};
  return {tone:null,under:T.soffit,thick:L.roofThicknessM};
}
/**
 * A roof over the walls x0..x1, z0..z1 with its eaves at y0: 'gable' (ridge along x), 'gableZ' (ridge along z: a
 * gable to the water) or 'hip'. The gable triangles in the wall tone. Returns the ridge height.
 */
function addOutpostRoof(layout,box,y0,roof,wallTone,overhang){
  const f=roofFinish(roof.finish),y1=y0+roof.riseM;
  const ex0=box.x0-overhang,ex1=box.x1+overhang,ez0=box.z0-overhang,ez1=box.z1+overhang;
  const xm=(box.x0+box.x1)/2,zm=(box.z0+box.z1)/2;
  if(roof.shape==='gableZ'){
    const ye=y0-overhang*roof.riseM/((box.x1-box.x0)/2);
    addRoofSlab(layout,f.tone,f.under,f.thick,[ex1,ye,ez1],[ex1,ye,ez0],[xm,y1,ez0],[xm,y1,ez1]);
    addRoofSlab(layout,f.tone,f.under,f.thick,[ex0,ye,ez0],[ex0,ye,ez1],[xm,y1,ez1],[xm,y1,ez0]);
    structureTri(layout.shell,wallTone,[box.x0,y0,box.z1],[box.x1,y0,box.z1],[xm,y1-f.thick,box.z1]);
    structureTri(layout.shell,wallTone,[box.x1,y0,box.z0],[box.x0,y0,box.z0],[xm,y1-f.thick,box.z0]);
    if(f.edge)addVergeBoards(layout,f.edge,[[ex0,ye,ez1],[xm,y1,ez1],[ex1,ye,ez1]],[[ex1,ye,ez0],[xm,y1,ez0],[ex0,ye,ez0]]);
    return y1;
  }
  const ye=y0-overhang*roof.riseM/((box.z1-box.z0)/2);
  if(roof.shape==='hip'){
    // the ridge along the longer side, its ends in from the gable walls as far as the roof is deep
    const halfRidge=Math.max(0,(box.x1-box.x0)/2-(box.z1-box.z0)/2);
    const r0=[xm-halfRidge,y1,zm],r1=[xm+halfRidge,y1,zm];
    structureQuad(f.tone==null?layout.roof:layout.shell,f.tone,[ex0,ye,ez1],[ex1,ye,ez1],r1,r0);
    structureQuad(f.tone==null?layout.roof:layout.shell,f.tone,[ex1,ye,ez0],[ex0,ye,ez0],r0,r1);
    structureTri(f.tone==null?layout.roof:layout.shell,f.tone,[ex1,ye,ez1],[ex1,ye,ez0],r1);
    structureTri(f.tone==null?layout.roof:layout.shell,f.tone,[ex0,ye,ez0],[ex0,ye,ez1],r0);
    structureQuad(layout.shell,f.under,[ex0,ye,ez0],[ex1,ye,ez0],[ex1,ye,ez1],[ex0,ye,ez1]);
    return y1;
  }
  addRoofSlab(layout,f.tone,f.under,f.thick,[ex0,ye,ez1],[ex1,ye,ez1],[ex1,y1,zm],[ex0,y1,zm]);
  addRoofSlab(layout,f.tone,f.under,f.thick,[ex1,ye,ez0],[ex0,ye,ez0],[ex0,y1,zm],[ex1,y1,zm]);
  structureTri(layout.shell,wallTone,[box.x1,y0,box.z1],[box.x1,y0,box.z0],[box.x1,y1-f.thick,zm]);
  structureTri(layout.shell,wallTone,[box.x0,y0,box.z0],[box.x0,y0,box.z1],[box.x0,y1-f.thick,zm]);
  if(f.edge)addVergeBoards(layout,f.edge,[[ex1,ye,ez1],[ex1,y1,zm],[ex1,ye,ez0]],[[ex0,ye,ez0],[ex0,y1,zm],[ex0,ye,ez1]]);
  return y1;
}
// Dark boards along the two gable edges of a sod roof (the "vindski" that holds the turf): thin quads standing
// proud of the roof's top along each [eave, ridge, eave] line.
function addVergeBoards(layout,tone,...edges){
  const H=0.32;
  for(const [a,b,c] of edges){
    for(const [p,q] of [[a,b],[b,c]]){
      structureQuad(layout.shell,tone,[p[0],p[1]-0.3,p[2]],[q[0],q[1]-0.3,q[2]],[q[0],q[1]+H-0.3,q[2]],[p[0],p[1]+H-0.3,p[2]]);
      structureQuad(layout.shell,tone,[q[0],q[1]-0.3,q[2]],[p[0],p[1]-0.3,p[2]],[p[0],p[1]+H-0.3,p[2]],[q[0],q[1]+H-0.3,q[2]]);
    }
  }
}
// How high the roof's top is above (x, z) of the walls box: for a chimney to stand through it.
function roofHeightAt(box,y0,roof,x,z){
  if(roof.shape==='gableZ')return y0+roof.riseM*(1-Math.abs(x-(box.x0+box.x1)/2)/((box.x1-box.x0)/2));
  const t=1-Math.abs(z-(box.z0+box.z1)/2)/((box.z1-box.z0)/2);
  if(roof.shape!=='hip')return y0+roof.riseM*t;
  const halfRidge=Math.max(0,(box.x1-box.x0)/2-(box.z1-box.z0)/2),dx=Math.max(0,Math.abs(x-(box.x0+box.x1)/2)-halfRidge);
  return y0+roof.riseM*Math.max(0,Math.min(t,1-dx/((box.z1-box.z0)/2)));
}

/* ---- walls, windows, doors ---- */
// A window on the wall facing `face` ('z+', 'z-', 'x+', 'x-') of the walls box, centred at `at` along the wall, its
// sill at y0: the pane (glass: it glows at dusk), the frame and a cross bar in the trim tone.
function addOutpostWindow(layout,box,face,at,y0,trim,height){
  const L=OUTPOST_LOOK,h=height||L.windowHeightM,half=L.windowWidthM/2,rim=L.frameM,p=L.proudM;
  const alongZ=face[0]==='x',dir=face[1]==='+'?1:-1,wall=alongZ?(dir>0?box.x1:box.x0):(dir>0?box.z1:box.z0);
  const put=(list,tone,a0,a1,b0,b1,depth)=>{
    if(alongZ)dockBox(list,tone,wall,wall+dir*depth,b0,b1,a0,a1);
    else dockBox(list,tone,a0,a1,b0,b1,wall,wall+dir*depth);
  };
  put(layout.glass,null,at-half,at+half,y0,y0+h,p);
  put(layout.shell,trim,at-half-rim,at+half+rim,y0-rim,y0,p*1.6);       // sill
  put(layout.shell,trim,at-half-rim,at+half+rim,y0+h,y0+h+rim,p*1.4);   // head
  put(layout.shell,trim,at-half-rim,at-half,y0,y0+h,p*1.4);
  put(layout.shell,trim,at+half,at+half+rim,y0,y0+h,p*1.4);
  put(layout.shell,trim,at-0.025,at+0.025,y0,y0+h,p*1.2);               // the glazing bars
  put(layout.shell,trim,at-half,at+half,y0+h*0.55-0.025,y0+h*0.55+0.025,p*1.2);
}
// A door on the wall facing `face`, centred at `at`, with its frame.
function addOutpostDoor(layout,box,face,at,floorY,trim,tone,width,height){
  const L=OUTPOST_LOOK,w=(width||L.doorWidthM)/2,h=height||L.doorHeightM,p=L.proudM,rim=0.09;
  const alongZ=face[0]==='x',dir=face[1]==='+'?1:-1,wall=alongZ?(dir>0?box.x1:box.x0):(dir>0?box.z1:box.z0);
  const put=(tone2,a0,a1,b0,b1,depth)=>{
    if(alongZ)dockBox(layout.shell,tone2,wall,wall+dir*depth,b0,b1,a0,a1);
    else dockBox(layout.shell,tone2,a0,a1,b0,b1,wall,wall+dir*depth);
  };
  put(tone,at-w,at+w,floorY,floorY+h,p);
  put(trim,at-w-rim,at-w,floorY,floorY+h+rim,p*1.5);
  put(trim,at+w,at+w+rim,floorY,floorY+h+rim,p*1.5);
  put(trim,at-w-rim,at+w+rim,floorY+h,floorY+h+rim,p*1.5);
}
// Walls (one box from below the floor, so no gap shows over the posts) with corner boards.
function addOutpostWalls(layout,box,bottomY,eavesY,tone,trim,detail){
  dockBox(layout.shell,tone,box.x0,box.x1,bottomY,eavesY,box.z0,box.z1);
  if(!detail)return;
  const c=OUTPOST_LOOK.cornerM;
  for(const x of [box.x0,box.x1])for(const z of [box.z0,box.z1])dockBox(layout.shell,trim,x-c,x+c,bottomY,eavesY,z-c,z+c);
}
// Windows along a wall facing `face`, evenly spread over `span` (from a to b along the wall), `count` of them, each
// floor; skipping any that would sit within `skip` of `skipAt` (a door) on the ground floor.
function addWindowRow(layout,box,face,a,b,count,floors,floorY,trim,skipAt,skip){
  const L=OUTPOST_LOOK;
  for(let floor=0;floor<floors;floor++){
    for(let i=0;i<count;i++){
      const at=a+(b-a)*(i+0.5)/count;
      if(floor===0&&skipAt!=null&&Math.abs(at-skipAt)<skip)continue;
      addOutpostWindow(layout,box,face,at,floorY+L.windowSillM+floor*L.floorM,trim);
    }
  }
}
// A chimney of brick through the roof at (x, z), its top above the ridge.
function addOutpostChimney(layout,box,eavesY,roof,x,z){
  const L=OUTPOST_LOOK,h=L.chimneyM/2,top=Math.max(roofHeightAt(box,eavesY,roof,x,z)+0.9,eavesY+roof.riseM+0.45);
  dockBox(layout.shell,OUTPOST_TONES.brick,x-h,x+h,eavesY-0.2,top,z-h,z+h);
  dockBox(layout.shell,OUTPOST_TONES.trimDark,x-h-0.06,x+h+0.06,top-0.12,top,z-h-0.06,z+h+0.06);
}

/* ---- the main building ---- */
/**
 * The main building of an outpost: walls from below the floor, a roof, windows on every side, the front door to the
 * porch, a chimney. look: outpostHouseLook(); spec: { floorY, frontZ (the front wall: the cabin's), detail }. The
 * floor, its posts, the porch and the steps are the cabin view's (js/core/cabin-view.js). Returns the walls box
 * { x0, x1, z0, z1, eavesY, ridgeY }.
 */
function addMainBuilding(layout,look,spec){
  const L=OUTPOST_LOOK,box={x0:-look.widthM/2,x1:look.widthM/2,z0:spec.frontZ-look.depthM,z1:spec.frontZ};
  const floorY=spec.floorY,eavesY=floorY+look.wallM;
  addOutpostWalls(layout,box,floorY-0.3,eavesY,look.wallTone,look.trimTone,spec.detail);
  const ridgeY=addOutpostRoof(layout,box,eavesY,look.roof,look.wallTone,L.overhangM);
  box.eavesY=eavesY;box.ridgeY=ridgeY;
  if(look.chimney){
    const cx=box.x0+look.widthM*(look.side>0?0.28:0.72),cz=look.roof.shape==='gableZ'?(box.z0+box.z1)/2-0.6:(box.z0+box.z1)/2-0.3;
    addOutpostChimney(layout,box,eavesY,look.roof,cx,cz);
  }
  if(!spec.detail)return box;
  const floors=look.wallM>=L.tallWallM-0.01?2:1;
  if(look.style==='store'){
    addStoreFront(layout,box,look,floorY);
  } else {
    addOutpostDoor(layout,box,'z+',0,floorY,look.trimTone,look.doorTone);
    const across=Math.max(2,Math.round(look.widthM/2.4));
    addWindowRow(layout,box,'z+',box.x0+0.3,box.x1-0.3,across,floors,floorY,look.trimTone,0,1.15);
  }
  const sides=Math.max(1,Math.round(look.depthM/3.4));
  addWindowRow(layout,box,'x+',box.z0+0.3,box.z1-0.3,sides,floors,floorY,look.trimTone);
  addWindowRow(layout,box,'x-',box.z0+0.3,box.z1-0.3,sides,floors,floorY,look.trimTone);
  addWindowRow(layout,box,'z-',box.x0+0.5,box.x1-0.5,Math.max(1,Math.round(look.widthM/3.2)),floors,floorY,look.trimTone);
  // a small window high in a gable that faces the water or the side
  if(look.roof.shape==='gableZ')addOutpostWindow(layout,box,'z+',0,eavesY+0.35,look.trimTone,Math.min(0.9,look.roof.riseM*0.4));
  return box;
}
// The store's face to the water: wide double doors to the porch, a loft door in the gable and a hoist beam over it.
function addStoreFront(layout,box,look,floorY){
  const T=OUTPOST_TONES;
  addOutpostDoor(layout,box,'z+',0,floorY,look.trimTone,T.doorBrown,2.2,2.3);
  dockBox(layout.shell,look.trimTone,-0.05,0.05,floorY,floorY+2.3,box.z1,box.z1+0.09); // between the two leaves
  for(const x of [-2.6,2.6])addOutpostWindow(layout,box,'z+',x,floorY+1.1,look.trimTone,0.8);
  const loftY=floorY+3.3;
  addOutpostDoor(layout,box,'z+',0,loftY,look.trimTone,T.doorBrown,1.2,1.6);
  const beamY=box.eavesY+Math.min(1.2,look.roof.riseM*0.45);
  dockBox(layout.shell,T.tar,-0.1,0.1,beamY-0.2,beamY,box.z1-0.4,box.z1+1.1);
  dockBox(layout.shell,T.tar,-0.03,0.03,beamY-0.55,beamY-0.2,box.z1+0.9,box.z1+0.96);
}

/* ---- the small buildings beside it ---- */
// A plain small building on a stone footing fitted to the ground: walls, a roof, a door toward +z. spec: { x, z,
// widthM, depthM, wallM, roof, wallTone, trimTone, ground, detail, door ('z+' | 'x+' | 'x-' | null) }. Adds its solid
// box; returns its walls box.
function addSmallBuilding(layout,spec){
  const box={x0:spec.x-spec.widthM/2,x1:spec.x+spec.widthM/2,z0:spec.z-spec.depthM/2,z1:spec.z+spec.depthM/2};
  const under=footprintGround(spec.ground,box.x0,box.x1,box.z0,box.z1);
  const floorY=under.high+0.2,eavesY=floorY+spec.wallM;
  dockBox(layout.shell,OUTPOST_TONES.stone,box.x0+0.08,box.x1-0.08,under.low-0.5,floorY,box.z0+0.08,box.z1-0.08);
  addOutpostWalls(layout,box,floorY,eavesY,spec.wallTone,spec.trimTone,spec.detail);
  const ridgeY=addOutpostRoof(layout,box,eavesY,spec.roof,spec.wallTone,0.3);
  if(spec.detail&&spec.door){
    const along=spec.door[0]==='z'?spec.x:spec.z;
    addOutpostDoor(layout,box,spec.door,along,floorY,spec.trimTone,OUTPOST_TONES.doorBrown,0.85,1.8);
  }
  layout.solids.push({kind:'box',x0:box.x0,x1:box.x1,y0:under.low-0.5,y1:ridgeY,z0:box.z0,z1:box.z1,yaw:0,roll:0});
  box.floorY=floorY;box.eavesY=eavesY;
  return box;
}
// The storehouse on posts (stabbur): legs, an upper floor that overhangs the lower, a sod or dark roof.
function addStabbur(layout,look,spec){
  const S=OUTPOST_LOOK.stabbur,T=OUTPOST_TONES;
  const x=look.side*(look.widthM/2+S.sideM),z=spec.frontZ-look.depthM/2+S.zM;
  const x0=x-S.widthM/2,x1=x+S.widthM/2,z0=z-S.depthM/2,z1=z+S.depthM/2;
  const under=footprintGround(spec.ground,x0,x1,z0,z1);
  const legTop=under.high+S.legM;
  for(const lx of [x0+0.25,x1-0.25])for(const lz of [z0+0.25,z1-0.25]){
    dockBox(layout.shell,T.stone,lx-0.22,lx+0.22,spec.ground(lx,lz)-0.4,spec.ground(lx,lz)+0.25,lz-0.22,lz+0.22);
    dockBox(layout.shell,T.tar,lx-0.12,lx+0.12,spec.ground(lx,lz)+0.25,legTop,lz-0.12,lz+0.12);
  }
  const low={x0:x0+0.25,x1:x1-0.25,z0:z0+0.25,z1:z1-0.25},high={x0:x0-0.2,x1:x1+0.2,z0:z0-0.2,z1:z1+0.2};
  addOutpostWalls(layout,low,legTop,legTop+1.2,T.tar,T.tar,false);
  addOutpostWalls(layout,high,legTop+1.2,legTop+S.wallM,T.tar,T.trimDark,spec.detail);
  addOutpostRoof(layout,high,legTop+S.wallM,{shape:'gable',finish:look.roof.finish==='sod'?'sod':'slate',riseM:1.3},T.tar,0.3);
  if(spec.detail)addOutpostDoor(layout,low,'z+',x,legTop,T.trimDark,T.doorBrown,0.7,1.1);
  layout.solids.push({kind:'box',x0:high.x0,x1:high.x1,y0:under.low-0.4,y1:legTop+S.wallM+1.3,z0:high.z0,z1:high.z1,yaw:0,roll:0});
}
// The drying rack (hjell) beside a fishing hut: A-frames along z, a ridge pole, poles either side hung with fish.
function addDryingRack(layout,look,spec){
  const R=OUTPOST_LOOK.rack,T=OUTPOST_TONES;
  const x=look.side*(look.widthM/2+R.sideM),zc=spec.frontZ-look.depthM/2,z0=zc-R.lengthM/2,z1=zc+R.lengthM/2,half=R.widthM/2;
  const frames=3;
  let topY=-Infinity;
  for(let i=0;i<frames;i++){
    const z=z0+(z1-z0)*i/(frames-1),g=Math.max(spec.ground(x-half,z),spec.ground(x+half,z),spec.ground(x,z)),top=g+R.heightM;
    topY=Math.max(topY,top);
    for(const s of [-1,1]){
      const foot=[x+s*half,spec.ground(x+s*half,z)-0.3,z],head=[x,top,z];
      addLeaningPole(layout.shell,T.rackWood,foot,head,0.07);
    }
  }
  dockBox(layout.shell,T.rackWood,x-0.06,x+0.06,topY-0.12,topY,z0-0.2,z1+0.2);
  if(!spec.detail)return;
  // two rails either side, fish hung in pairs over them
  for(const s of [-1,1]){
    for(const f of [0.45,0.8]){
      const rx=x+s*half*(1-f),ry=topY-R.heightM*f*0.85;
      dockBox(layout.shell,T.rackWood,rx-0.04,rx+0.04,ry-0.08,ry,z0,z1);
      for(let z=z0+0.3;z<z1-0.2;z+=0.42){
        const tone=outpostPick(Math.round(z*100),Math.round(rx*10)+(f>0.5?7:0),3)===0?T.fishDark:T.fish;
        dockBox(layout.shell,tone,rx-0.05,rx+0.05,ry-0.75,ry-0.05,z-0.06,z+0.06);
      }
    }
  }
  layout.solids.push({kind:'box',x0:x-half,x1:x+half,y0:topY-R.heightM-0.5,y1:topY,z0,z1,yaw:0,roll:0});
}
// A square pole from foot to head ([x, y, z]), as a box turned in the plane of x and y (its run along z is zero).
function addLeaningPole(list,tone,foot,head,t){
  const dx=head[0]-foot[0],dy=head[1]-foot[1],len=Math.hypot(dx,dy),cx=(foot[0]+head[0])/2,cy=(foot[1]+head[1])/2;
  dockBox(list,tone,cx-len/2,cx+len/2,cy-t/2,cy+t/2,foot[2]-t/2,foot[2]+t/2,0,Math.atan2(dy,dx));
}
// The boathouse (naust): gable to the water, half on the beach on a stone footing, half over the water on posts, big
// doors in its seaward gable. spec.waterlineZ: where the shore meets the water at its line.
function addNaust(layout,look,spec,waterlineZ){
  const N=OUTPOST_LOOK.naust,T=OUTPOST_TONES;
  const x=look.side*spec.boathouseSideM,box={x0:x-N.widthM/2,x1:x+N.widthM/2,z0:waterlineZ-N.depthM*0.6,z1:waterlineZ+N.depthM*0.4};
  const under=footprintGround(spec.ground,box.x0,box.x1,box.z0,box.z1);
  const eavesY=Math.max(spec.ground(x,box.z0)+N.wallM,N.wallM+0.4);
  const bottom=Math.max(-3,Math.min(under.low-0.4,-0.6)); // no deeper than the piles are drawn
  dockBox(layout.shell,T.stone,box.x0-0.15,box.x1+0.15,bottom,Math.max(0.35,spec.ground(x,box.z0)+0.3),box.z0-0.15,(box.z0+box.z1)/2);
  const tone=look.wallTone===T.white?T.falu:look.wallTone;
  addOutpostWalls(layout,box,0.3,eavesY,tone,T.trimWhite,spec.detail);
  for(const px of [box.x0+0.2,box.x1-0.2])for(const pz of [box.z1-0.25,(box.z0+box.z1)/2+0.5])dockBox(layout.shell,T.post,px-0.13,px+0.13,bottom,0.35,pz-0.13,pz+0.13);
  const ridgeY=addOutpostRoof(layout,box,eavesY,{shape:'gableZ',finish:look.roof.finish==='tile'?'slate':look.roof.finish,riseM:N.riseM},tone,0.35);
  if(spec.detail){
    addOutpostDoor(layout,box,'z+',x-0.8,0.3,T.trimWhite,T.tar,1.5,2);
    addOutpostDoor(layout,box,'z+',x+0.8,0.3,T.trimWhite,T.tar,1.5,2);
    addOutpostWindow(layout,box,'x'+(look.side>0?'-':'+'),box.z0+2,eavesY-1.3,T.trimWhite,0.7);
  }
  layout.solids.push({kind:'box',x0:box.x0,x1:box.x1,y0:bottom,y1:ridgeY,z0:box.z0,z1:box.z1,yaw:0,roll:0});
}
/**
 * Where the lean-to over the porch runs: { wallY (where it meets the front wall), frontY (its top at the front edge),
 * x0, x1, z0, z1 } or null when the house has none, or the eave above leaves no head room under it. It tucks under
 * the main roof's eave: its top at the eave's edge stays under the eave's underside. spec: { floorY, frontZ,
 * porchFrontZ, halfWidth (the porch floor's) }.
 */
function porchRoofOf(look,spec){
  const P=OUTPOST_LOOK.porchRoof,L=OUTPOST_LOOK;
  if(!look.porch)return null;
  const depth=spec.porchFrontZ-spec.frontZ+P.frontM,slope=P.dropM/depth;
  const span=(look.roof.shape==='gableZ'?look.widthM:look.depthM)/2;
  const eaveSlope=look.roof.riseM/span,thick=roofFinish(look.roof.finish).thick;
  const run=look.roof.shape==='gableZ'?0:slope; // a gable front: the porch roof passes under the side eaves at its wall end
  const underEave=look.wallM-L.overhangM*Math.max(0,eaveSlope-run)-thick-0.04;
  const wallM=Math.min(P.wallM,underEave);
  if(wallM-P.dropM<P.minFrontM)return null;
  return {wallY:spec.floorY+wallM,frontY:spec.floorY+wallM-P.dropM,
    x0:-spec.halfWidth-P.sideM,x1:spec.halfWidth+P.sideM,z0:spec.frontZ,z1:spec.porchFrontZ+P.frontM};
}
// The lean-to over the porch (porchRoofOf), in the finish of the main roof (a sod roof's porch gets tarred felt).
function addPorchRoof(layout,look,spec){
  const r=porchRoofOf(look,spec);
  if(!r)return null;
  const finish=look.roof.finish==='sod'?'tar':look.roof.finish,f=roofFinish(finish);
  addRoofSlab(layout,f.tone,f.under,OUTPOST_LOOK.porchRoof.thickM,[r.x0,r.frontY,r.z1],[r.x1,r.frontY,r.z1],[r.x1,r.wallY,r.z0],[r.x0,r.wallY,r.z0]);
  return r;
}
// The lantern tower built onto a keeper's house: a square white tower on a plinth, a dark gallery, the lantern (glass:
// it glows at dusk and carries the beacon) under a red cap. Adds the beacon.
function addAttachedLantern(layout,look,spec,box){
  const A=OUTPOST_LOOK.lantern,T=OUTPOST_TONES,S=STRUCTURE_TONES;
  const x=look.side*(look.widthM/2+A.sideM),z=(box.z0+box.z1)/2+A.zM,h=A.sizeM/2;
  const under=footprintGround(spec.ground,x-h,x+h,z-h,z+h);
  const top=Math.max(under.high,spec.floorY)+A.heightM;
  dockBox(layout.shell,T.stone,x-h-0.25,x+h+0.25,under.low-0.6,under.high+0.6,z-h-0.25,z+h+0.25);
  addOutpostWalls(layout,{x0:x-h,x1:x+h,z0:z-h,z1:z+h},under.high+0.6,top,T.white,T.trimRed,spec.detail);
  // a red band under the gallery, the gallery, the lantern, the cap
  dockBox(layout.shell,S.red,x-h-0.02,x+h+0.02,top-1.1,top,z-h-0.02,z+h+0.02);
  dockBox(layout.shell,S.tar,x-h-0.45,x+h+0.45,top,top+0.18,z-h-0.45,z+h+0.45);
  const lanternR=h*0.72,lanternH=1.5;
  addFrustum(layout.glass,null,x,z,top+0.18,top+0.18+lanternH,lanternR,lanternR,8,true);
  addFrustum(layout.shell,S.red,x,z,top+0.18+lanternH,top+0.18+lanternH+1.1,lanternR*1.3,0,8,false);
  if(spec.detail){
    for(let i=0;i<8;i++){
      const a=i/8*Math.PI*2,r=h+0.38;
      dockPost(layout.shell,S.tar,x+Math.cos(a)*r,z+Math.sin(a)*r,top+0.18,top+1.15,0.035,4);
    }
    dockBox(layout.shell,S.tar,x-h-0.42,x+h+0.42,top+1.1,top+1.16,z-h-0.42,z+h+0.42);
    for(let k=1;k<=2;k++)addOutpostWindow(layout,{x0:x-h,x1:x+h,z0:z-h,z1:z+h},'z+',x,under.high+0.6+k*2.6,T.trimRed,0.7);
  }
  layout.solids.push({kind:'post',x,z,y0:under.low-0.6,y1:top+lanternH+1.3,r:h*1.3});
  layout.beacons.push({kind:'lighthouse',x,y:top+0.18+lanternH/2,z,r:lanternR});
}
// A flagpole with a long pennant (vimpel) hanging from its top, in front of the house beside the steps.
function addFlagpole(layout,look,spec){
  const T=OUTPOST_TONES,x=-look.side*(look.widthM/2+1.4),z=spec.frontZ+2.8,g=spec.ground(x,z),top=g+OUTPOST_LOOK.flagPoleM;
  dockBox(layout.shell,T.pole,x-0.05,x+0.05,g-0.4,top,z-0.05,z+0.05);
  dockBox(layout.shell,T.pole,x-0.09,x+0.09,top,top+0.12,z-0.09,z+0.09);
  dockBox(layout.shell,STRUCTURE_TONES.red,x+0.06,x+0.1,top-2.6,top-0.1,z-0.07,z+0.07);
  dockBox(layout.shell,T.white,x+0.06,x+0.1,top-1.6,top-1.2,z-0.075,z+0.075);
  layout.solids.push({kind:'post',x,z,y0:g-0.4,y1:top,r:0.08});
}

/**
 * The main building of an outpost and what stands beside it, as a structure layout in the cabin's model space.
 * look: outpostHouseLook(); spec: { floorY (the porch floor), frontZ (the front wall), ground(x, z) (drawn, model
 * space), detail (false: the far level of detail), boathouseSideM, waterlineAt(x) (model z where the shore at x meets
 * the water, or null), porchFrontZ and halfWidth (the porch floor's; without them no porch roof) }. Returns { layout,
 * box, porchRoof } (box: the main building's walls, eaves and ridge; porchRoof: porchRoofOf(), or null).
 */
function layoutOutpostHouse(look,spec){
  const layout=createStructureLayout();
  const box=addMainBuilding(layout,look,spec);
  layout.solids.push({kind:'box',x0:box.x0,x1:box.x1,y0:spec.floorY-1,y1:box.ridgeY,z0:box.z0,z1:box.z1,yaw:0,roll:0});
  const T=OUTPOST_TONES,s=look.side;
  if(look.style==='cluster'){
    addStabbur(layout,look,spec);
    const W=OUTPOST_LOOK.woodshed;
    addSmallBuilding(layout,{x:-s*(look.widthM/2+W.sideM),z:spec.frontZ-look.depthM/2+W.zM,widthM:W.widthM,depthM:W.depthM,wallM:W.wallM,
      roof:{shape:'gable',finish:'tar',riseM:0.6},wallTone:T.falu,trimTone:T.trimWhite,ground:spec.ground,detail:spec.detail,door:'z+'});
  }
  if(look.style==='fishing')addDryingRack(layout,look,spec);
  if(look.style==='boathouse'&&spec.waterlineAt){
    const z=spec.waterlineAt(s*spec.boathouseSideM);
    if(z!=null)addNaust(layout,look,spec,z);
  }
  if(look.tower==='attached')addAttachedLantern(layout,look,spec,box);
  if(look.flag)addFlagpole(layout,look,spec);
  const porchRoof=spec.porchFrontZ!=null&&spec.detail!==false?addPorchRoof(layout,look,spec):null;
  return {layout,box,porchRoof};
}
