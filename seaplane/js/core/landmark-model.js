'use strict';
/* js/core/landmark-model.js: the landmarks as plain numbers, pure logic (no DOM, no THREE, no sim; unit-tested in
   Node). js/core/landmark-sites.js says where a landmark stands (the landmark record); this file lays it out for
   that record and the ground as drawn; js/core/landmark-view.js turns the numbers into meshes.

   Two kinds of output:
   - structure layouts (js/core/structure-model.js) for what is built: the lighthouse, the wreck, the cannery, and
     the solids of the sea stacks and the icebergs;
   - surfaces { positions, colors, uvs?, indices } (flat arrays, metres) for what is draped on the terrain or
     shaped like rock: the glacier, the waterfall, the hot spring's pool and terraces, the stacks' rock.
   Everything is in the landmark's own space: origin at the record's x, z at sea level, the world's axes (no turn),
   except the wreck and the cannery, which are laid out like a cabin site (x along the shore, +z out to the water)
   and turned by the view. ground(x, z) is always the drawn ground at a point given in that same space. */

const LANDMARK_LOOK={
  /* glacier */
  iceRowM:8,              // between cross-sections along the tongue
  iceAcross:10,           // segments across it
  iceThicknessM:9,        // in the middle of the tongue
  iceSnoutM:15,           // at its front, over the water
  iceWiden:1.3,           // the ice spills this much wider than the valley floor the record measured
  iceTopM:4,              // where it begins, high up
  iceEdgeSinkM:3,         // its edges lie this far under the ground, so no gap shows
  iceTaperM:70,           // the upper end narrows over this length
  iceCrevasseEveryM:44,   // one band of crevasses, and one of clean ice, in this length
  iceCrevasseDepthM:3,
  // colours are linear, as the renderer lights them
  iceColor:[0.6,0.72,0.82],
  iceBlue:[0.16,0.4,0.66],
  iceDeep:[0.08,0.27,0.52],
  iceDirt:[0.1,0.095,0.085],
  iceMoraineAt:0.45,      // a stripe of rubble down the tongue, this far from its middle (of its half width)
  /* waterfall */
  fallRowM:4,
  fallAboveLipM:38,       // the stream above the lip
  fallLiftM:1.3,          // above the rock
  fallBaseSpread:2.2,     // how much wider it is at the foot than at the lip
  fallUvM:22,             // one turn of the streak texture in metres
  /* sea stacks */
  stackRings:8,
  stackSides:11,
  stackGrass:[0.2,0.33,0.12],
  /* hot spring */
  springSides:20,
  springWater:[0.16,0.62,0.66],
  springDeep:[0.05,0.36,0.5],
  springRim:[0.66,0.63,0.54],
  springStain:[0.78,0.52,0.24],
  springSkirtM:8,         // from the rim out to where the terrace meets the ground
  /* wreck */
  wreckDeckM:3.1,wreckBulwarkM:0.9,wreckDraughtM:2.2,
  /* cannery */
  canneryWallM:4.4,canneryRiseM:2.8,
};

// A repeatable number in [0, 1) from a seed and an index.
function landmarkRandom(seed,i){
  let h=Math.imul((seed|0)+i*0x9e3779b1,0x85ebca6b);
  h=Math.imul(h^(h>>>13),0xc2b2ae35);
  return ((h^(h>>>16))>>>0)/4294967296;
}
// The seed of a landmark's random details: the same landmark always looks the same.
function landmarkSeed(landmark){
  return ((landmark.cx*73856093)^(landmark.cz*19349663))&0xfffff;
}

/* ---- surfaces ---- */
function createSurface(withUv){
  return {positions:[],colors:[],uvs:withUv?[]:null,indices:[]};
}
// Adds a vertex; returns its index.
function surfaceVertex(surface,x,y,z,color,u,v){
  surface.positions.push(x,y,z);
  surface.colors.push(color[0],color[1],color[2]);
  if(surface.uvs)surface.uvs.push(u||0,v||0);
  return surface.positions.length/3-1;
}
// Triangles between two rows of `count` vertices each, starting at indices a and b. Seen from the side they face,
// row b lies to the left of row a when the vertices run away from the viewer (so: a ahead and b behind for a ribbon
// seen from above whose vertices run from its left edge to its right).
function surfaceStrip(surface,a,b,count){
  for(let i=0;i+1<count;i++){
    surface.indices.push(a+i,b+i,a+i+1,a+i+1,b+i,b+i+1);
  }
}
function mixColor(a,b,t){
  return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
}

/* ---- glacier ---- */
// The tongue's centre line as points every rowM, from the snout (in the water) up: [{ x, z, w, s }] in the
// landmark's space, s the distance from the snout. The record's path is rounded off first (corner cutting).
function glacierCentreLine(landmark,rowM){
  let points=landmark.path.map(p=>({x:p.x-landmark.x,z:p.z-landmark.z,w:p.w}));
  for(let pass=0;pass<2;pass++){
    const cut=[points[0]];
    for(let i=0;i+1<points.length;i++){
      const a=points[i],b=points[i+1];
      cut.push({x:a.x*0.75+b.x*0.25,z:a.z*0.75+b.z*0.25,w:a.w*0.75+b.w*0.25});
      cut.push({x:a.x*0.25+b.x*0.75,z:a.z*0.25+b.z*0.75,w:a.w*0.25+b.w*0.75});
    }
    cut.push(points[points.length-1]);
    points=cut;
  }
  return resampleLine(points,rowM);
}
// Points every stepM along a line of { x, z, w } points, each with s, its distance from the first.
function resampleLine(points,stepM){
  const line=[];
  let before=0,next=0; // the length of the line before segment i, and the distance of the next point wanted
  for(let i=0;i+1<points.length;i++){
    const a=points[i],b=points[i+1],length=Math.hypot(b.x-a.x,b.z-a.z);
    for(;next<=before+length&&length>0;next+=stepM){
      const t=(next-before)/length;
      line.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,w:a.w+(b.w-a.w)*t,s:next});
    }
    before+=length;
  }
  return line;
}
// How thick the ice is at s along a tongue of the given length: thickest at the snout, thin where it begins.
function glacierThickness(s,length){
  const L=LANDMARK_LOOK,t=Math.min(1,s/Math.max(1,length));
  const body=L.iceSnoutM+(L.iceThicknessM-L.iceSnoutM)*Math.min(1,s/120);
  return body+(L.iceTopM-body)*Math.pow(t,2.2);
}
/**
 * The glacier's surface: ice bulging over the valley floor along the record's path, its edges sunk into the ground,
 * crevasses across it, dirt along its sides, a blue cliff where it meets the water. ground(x, z): the drawn ground
 * in the landmark's space.
 */
function glacierSurface(landmark,ground){
  const L=LANDMARK_LOOK,surface=createSurface(false),line=glacierCentreLine(landmark,L.iceRowM);
  const length=line[line.length-1].s,seed=landmarkSeed(landmark),N=L.iceAcross;
  let previousRow=-1;
  for(let i=0;i<line.length;i++){
    const p=line[i],q=line[Math.min(line.length-1,i+1)],o=line[Math.max(0,i-1)];
    const tx=q.x-o.x,tz=q.z-o.z,tl=Math.hypot(tx,tz)||1,ax=-tz/tl,az=tx/tl;
    const taper=Math.min(1,(length-p.s)/L.iceTaperM);
    // wider where it spreads at the snout, pinched and swelling a little on the way down, narrow where it begins
    const swell=1+0.16*Math.sin(p.s/61+seed%7)+0.35*Math.max(0,1-p.s/70);
    const half=p.w*L.iceWiden*swell*(0.3+0.7*Math.sqrt(Math.max(0,taper)));
    const thick=glacierThickness(p.s,length);
    const crevasse=Math.pow(0.5+0.5*Math.sin(p.s/L.iceCrevasseEveryM*Math.PI*2+seed%5),2);
    const row=surface.positions.length/3;
    for(let k=0;k<=N;k++){
      const u=k/N*2-1,x=p.x+ax*u*half,z=p.z+az*u*half;
      // a flat back with steep sides, not a tube
      const bulge=1-Math.pow(Math.abs(u),3.2);
      const noise=landmarkRandom(seed,i*31+k);
      const cracked=crevasse*(k%2?1:0.35);
      const y=Math.max(ground(x,z),-1.5)+thick*bulge-L.iceEdgeSinkM*(1-bulge)-cracked*L.iceCrevasseDepthM*bulge+(noise-0.5)*1.8*bulge;
      let color=mixColor(L.iceColor,L.iceBlue,Math.min(1,cracked*0.85+noise*0.12));
      const moraine=Math.max(0,1-Math.abs(Math.abs(u)-L.iceMoraineAt)/0.14)*(u>0?0.75:0.45);
      color=mixColor(color,L.iceDirt,Math.max(moraine,Math.min(1,Math.max(0,Math.abs(u)-0.72)/0.2)*0.9));
      if(p.s<36)color=mixColor(L.iceBlue,color,p.s/36);
      surfaceVertex(surface,x,y,z,color);
    }
    if(previousRow>=0)surfaceStrip(surface,row,previousRow,N+1);
    previousRow=row;
  }
  addGlacierFront(surface,line[0],line[1],ground);
  return surface;
}
// The ice cliff at the snout: from the first cross-section's top edge straight down into the water.
function addGlacierFront(surface,first,second,ground){
  const L=LANDMARK_LOOK,N=L.iceAcross;
  const tx=second.x-first.x,tz=second.z-first.z,tl=Math.hypot(tx,tz)||1,ax=-tz/tl,az=tx/tl;
  const top=surface.positions.length/3;
  for(let k=0;k<=N;k++){
    const i=k*3;
    surfaceVertex(surface,surface.positions[i],surface.positions[i+1],surface.positions[i+2],k%2?L.iceBlue:L.iceDeep);
  }
  const foot=surface.positions.length/3;
  for(let k=0;k<=N;k++){
    const u=k/N*2-1,x=surface.positions[k*3]-tx/tl*3,z=surface.positions[k*3+2]-tz/tl*3;
    surfaceVertex(surface,x,Math.min(-2,ground(x,z)),z,L.iceDeep);
  }
  surfaceStrip(surface,top,foot,N+1);
}

/* ---- icebergs ---- */
// The glacier's icebergs as a structure layout: flat-sided blocks of ice, each solid as a post.
function layoutIcebergs(landmark){
  const layout=createStructureLayout(),seed=landmarkSeed(landmark);
  (landmark.bergs||[]).forEach((berg,i)=>{
    const x=berg.x-landmark.x,z=berg.z-landmark.z,height=berg.r*(0.5+0.5*landmarkRandom(seed,i+70));
    const lean=(landmarkRandom(seed,i+80)-0.5)*berg.r*0.5;
    addFrustum(layout.shell,0x8fbbd6,x,z,-1.2,height*0.55,berg.r,berg.r*0.85,7,false);
    addFrustum(layout.shell,0xd3e6f0,x+lean,z-lean,height*0.55,height,berg.r*0.85,berg.r*0.35,7,true);
    layout.solids.push({kind:'post',x,z,y0:-1.5,y1:height*0.6,r:berg.r*0.9});
  });
  return layout;
}

/* ---- waterfall ---- */
/**
 * The waterfall as a ribbon down the cliff: from the stream above the lip to the water, lying just over the rock,
 * widening toward the foot. uvs: u across (0..1), v the distance run in turns of the streak texture.
 * Returns { surface, foot: { x, y, z }, lip: { x, y, z } } in the landmark's space (origin: where it meets the water).
 */
function waterfallSurface(landmark,ground){
  const L=LANDMARK_LOOK,surface=createSurface(true),dx=landmark.dirX,dz=landmark.dirZ,ax=-dz,az=dx;
  const top=landmark.runM+L.fallAboveLipM;
  let previousRow=-1,run=0,previous=null,lip=null;
  for(let d=top;d>=-6;d-=L.fallRowM){
    const x=-dx*d,z=-dz*d,y=Math.max(ground(x,z),0)+L.fallLiftM;
    if(previous)run+=Math.hypot(L.fallRowM,previous.y-y);
    const below=Math.max(0,Math.min(1,(landmark.runM-d)/Math.max(1,landmark.runM)));
    const half=landmark.widthM/2*(d>landmark.runM?0.55:1+(L.fallBaseSpread-1)*below);
    const row=surface.positions.length/3,white=[1,1,1];
    surfaceVertex(surface,x-ax*half,y,z-az*half,white,0,run/L.fallUvM);
    surfaceVertex(surface,x,y+0.4,z,white,0.5,run/L.fallUvM);
    surfaceVertex(surface,x+ax*half,y,z+az*half,white,1,run/L.fallUvM);
    if(previousRow>=0)surfaceStrip(surface,row,previousRow,3);
    previousRow=row;
    previous={y};
    if(!lip&&d<=landmark.runM)lip={x,y,z};
  }
  return {surface,foot:{x:dx*4,y:0.5,z:dz*4},lip:lip||{x:0,y:landmark.dropM,z:0}};
}

/* ---- sea stacks ---- */
/**
 * The rock of the stacks: one lumpy column per pillar, wider at the foot, undercut at the waterline, leaning a
 * little. Returns { rock: surface, grass: surface } (the grass: a green cap on each top).
 */
function stacksSurfaces(landmark){
  const L=LANDMARK_LOOK,rock=createSurface(false),grass=createSurface(false),seed=landmarkSeed(landmark);
  const GREY=[1,1,1];
  landmark.pillars.forEach((pillar,index)=>{
    const cx=pillar.x-landmark.x,cz=pillar.z-landmark.z,base=pillar.bed-1,height=pillar.h-base;
    const leanX=(landmarkRandom(seed,index*7+1)-0.5)*pillar.r*0.5,leanZ=(landmarkRandom(seed,index*7+2)-0.5)*pillar.r*0.5;
    let previousRow=-1;
    for(let k=0;k<=L.stackRings;k++){
      const t=k/L.stackRings,y=base+height*t;
      // the outline: a broad foot, a notch where the waves cut, a waist, a shoulder near the top
      const notch=Math.exp(-Math.pow((y-0.8)/1.6,2))*0.16;
      const outline=1.18-0.34*t-notch+0.1*Math.sin(t*5.3+index)-(t>0.9?(t-0.9)*3.5:0);
      const row=rock.positions.length/3;
      for(let i=0;i<=L.stackSides;i++){
        const side=i%L.stackSides,a=side/L.stackSides*Math.PI*2;
        const lump=1+(landmarkRandom(seed,index*977+k*31+side)-0.5)*0.34;
        const r=pillar.r*Math.max(0.12,outline)*lump;
        surfaceVertex(rock,cx+leanX*t+Math.cos(a)*r,y,cz+leanZ*t+Math.sin(a)*r,GREY);
      }
      if(previousRow>=0)surfaceStrip(rock,previousRow,row,L.stackSides+1);
      previousRow=row;
    }
    addStackTop(rock,grass,previousRow,cx+leanX,cz+leanZ,pillar);
  });
  return {rock,grass};
}
// Closes a pillar's top with rock and lays a low green cap on it.
function addStackTop(rock,grass,ring,x,z,pillar){
  const L=LANDMARK_LOOK,centre=surfaceVertex(rock,x,pillar.h+0.6,z,[1,1,1]);
  for(let i=0;i<L.stackSides;i++)rock.indices.push(centre,ring+i+1,ring+i);
  const top=surfaceVertex(grass,x,pillar.h+1.5,z,L.stackGrass),first=grass.positions.length/3;
  for(let i=0;i<L.stackSides;i++){
    const o=(ring+i)*3;
    surfaceVertex(grass,rock.positions[o]*0.88+x*0.12,rock.positions[o+1]+0.25,rock.positions[o+2]*0.88+z*0.12,L.stackGrass);
  }
  for(let i=0;i<L.stackSides;i++)grass.indices.push(top,first+(i+1)%L.stackSides,first+i);
}
// The stacks as solid posts.
function stacksSolids(landmark){
  return landmark.pillars.map(pillar=>({kind:'post',x:pillar.x-landmark.x,z:pillar.z-landmark.z,y0:pillar.bed-1,y1:pillar.h,r:pillar.r*0.78}));
}

/* ---- hot spring ---- */
/**
 * The hot spring: a round pool of turquoise water held by a pale mineral rim, the rim running down as a terrace to
 * the ground around it, and two smaller pools stepping down the hill. ground(x, z): the drawn ground.
 * Returns { surface, steam: [{ x, y, z }] } in the landmark's space.
 */
function hotSpringSurface(landmark,ground){
  const L=LANDMARK_LOOK,surface=createSurface(false),steam=[];
  const dirX=Math.cos(landmark.downhill),dirZ=Math.sin(landmark.downhill);
  const pools=[
    {x:0,z:0,r:landmark.radiusM,y:landmark.poolY+1.6},
    {x:dirX*landmark.radiusM*1.55,z:dirZ*landmark.radiusM*1.55,r:landmark.radiusM*0.55,y:0},
    {x:dirX*landmark.radiusM*2.35-dirZ*5,z:dirZ*landmark.radiusM*2.35+dirX*5,r:landmark.radiusM*0.38,y:0},
  ];
  pools.forEach((pool,index)=>{
    if(index>0)pool.y=Math.min(pools[index-1].y-1.1,ground(pool.x,pool.z)+1.3);
    addSpringPool(surface,pool,ground,index);
    steam.push({x:pool.x,y:pool.y+0.5,z:pool.z});
  });
  return {surface,steam};
}
function addSpringPool(surface,pool,ground,index){
  const L=LANDMARK_LOOK,N=L.springSides;
  const centre=surfaceVertex(surface,pool.x,pool.y,pool.z,L.springDeep);
  const rings=[
    {r:pool.r*0.72,y:pool.y,color:L.springWater},
    {r:pool.r,y:pool.y,color:mixColor(L.springWater,L.springRim,0.35)},
    {r:pool.r+0.9,y:pool.y+0.22,color:L.springRim},
    {r:pool.r+2,y:pool.y-0.3,color:L.springRim},
    {r:pool.r+L.springSkirtM,y:null,color:L.springStain},
  ];
  let previous=-1;
  for(const ring of rings){
    const row=surface.positions.length/3;
    for(let i=0;i<=N;i++){
      const a=(i%N)/N*Math.PI*2,wobble=1+0.07*Math.sin(a*3+index*2),r=ring.r*wobble;
      const x=pool.x+Math.cos(a)*r,z=pool.z+Math.sin(a)*r;
      const y=ring.y==null?Math.min(pool.y-0.6,ground(x,z)-0.7):ring.y;
      surfaceVertex(surface,x,y,z,ring.color);
    }
    if(previous<0){
      for(let i=0;i<N;i++)surface.indices.push(centre,row+i+1,row+i);
    } else surfaceStrip(surface,row,previous,N+1);
    previous=row;
  }
}

/* ---- lighthouse ---- */
// The lighthouse on its headland, and the keeper's store beside it where the ground allows. The landmark's space.
function layoutLandmarkLighthouse(landmark,ground,detail){
  const layout=createStructureLayout(),T=STRUCTURE_TONES,REACH=3.6;
  const under=footprintGround(ground,-REACH,REACH,-REACH,REACH);
  addLighthouseTower(layout,{x:0,z:0,groundLow:under.low,groundHigh:under.high,heightM:landmark.heightM,detail});
  // the store: inland of the tower, across the way the headland faces
  const out=landmark.headingDeg*Math.PI/180,sx=-Math.sin(out)*9-Math.cos(out)*3,sz=Math.cos(out)*9-Math.sin(out)*3;
  const lot=footprintGround(ground,sx-2.6,sx+2.6,sz-2.2,sz+2.2);
  if(lot.low>1.5&&lot.high-lot.low<4){
    addHouse(layout,{x:sx,z:sz,widthM:5,depthM:4,wallM:2.5,riseM:1.4,wallTone:T.white,roofTone:T.tile,ridgeAlongX:true,ground,detail,chimney:false});
  }
  return layout;
}

/* ---- shipwreck ---- */
// A plate tone by position along the hull: rust in patches, the same wreck always the same.
function wreckTone(seed,i){
  const T=STRUCTURE_TONES,tones=[T.rust,T.rustDark,T.rust,T.rustLight,T.rustDark,T.hullBlack];
  return tones[Math.floor(landmarkRandom(seed,i)*tones.length)];
}
/**
 * The wreck of a coaster aground on the beach: laid out like a cabin site (x along the shore, +z out to the water),
 * the hull along x turned by the record's skew, heeled toward the sea, broken behind the hold; the bridge aft has
 * lost its roof, the funnel leans, the mast is down across the deck. ground(x, z): the drawn ground in that space.
 */
function layoutWreck(landmark,ground,detail){
  const L=LANDMARK_LOOK,T=STRUCTURE_TONES,layout=createStructureLayout(),seed=landmarkSeed(landmark);
  const length=landmark.lengthM,beam=landmark.beamM,half=length/2,deck=L.wreckDeckM,top=deck+L.wreckBulwarkM;
  const stations=detail?16:8,BREAK=0.62; // the hull is broken at this share of its length
  // the hull, plate by plate; the two parts are made apart and the stern sags
  const partOf=i=>(i/stations<BREAK?0:1);
  for(let i=0;i<stations;i++){
    const part=partOf(i),sag=part?-0.9:0,shift=part?1.4:0;
    const s0=wreckStation(i/stations,length,beam,top,deck),s1=wreckStation((i+1)/stations,length,beam,top,deck);
    for(const side of [-1,1]){
      const tone=wreckTone(seed,i*2+(side>0?1:0));
      const a=[s0.x+shift,s0.top+sag,side*s0.b],b=[s1.x+shift,s1.top+sag,side*s1.b];
      const ak=[s0.x+shift,-L.wreckDraughtM+sag,side*s0.b*0.6],bk=[s1.x+shift,-L.wreckDraughtM+sag,side*s1.b*0.6];
      if(side>0)structureQuad(layout.shell,tone,ak,bk,b,a);
      else structureQuad(layout.shell,tone,bk,ak,a,b);
      // the inside of the plating shows through the break and over the bulwark
      if(side>0)structureQuad(layout.shell,T.rustDark,a,b,bk,ak);
      else structureQuad(layout.shell,T.rustDark,b,a,ak,bk);
    }
    structureQuad(layout.shell,wreckTone(seed,i+200),[s0.x+shift,s0.deck+sag,s0.b*0.94],[s1.x+shift,s1.deck+sag,s1.b*0.94],
      [s1.x+shift,s1.deck+sag,-s1.b*0.94],[s0.x+shift,s0.deck+sag,-s0.b*0.94]);
  }
  const stern=wreckStation(1,length,beam,top,deck);
  structureQuad(layout.shell,T.rustDark,[stern.x+1.4,-L.wreckDraughtM-0.9,stern.b*0.6],[stern.x+1.4,-L.wreckDraughtM-0.9,-stern.b*0.6],
    [stern.x+1.4,stern.top-0.9,-stern.b],[stern.x+1.4,stern.top-0.9,stern.b]);
  // hatches: two open holds forward of the break
  for(const x of [-half*0.55,-half*0.1]){
    addFlatBox(layout.shell,T.rustDark,x-3.2,x+3.2,deck,deck+0.7,-beam*0.26,beam*0.26);
    structureQuad(layout.shell,T.dark,[x-2.8,deck+0.72,beam*0.2],[x+2.8,deck+0.72,beam*0.2],[x+2.8,deck+0.72,-beam*0.2],[x-2.8,deck+0.72,-beam*0.2]);
  }
  // the bridge aft: two decks, the upper one open to the sky
  const bx0=half*0.42+1.4,bx1=half*0.78+1.4,bz=beam*0.36,bridgeY=deck-0.9;
  addFlatBox(layout.shell,T.white,bx0,bx1,bridgeY,bridgeY+2.7,-bz,bz);
  addFlatBox(layout.shell,T.rustLight,bx0+0.6,bx1-1.6,bridgeY+2.7,bridgeY+5,-bz*0.8,bz*0.8);
  structureQuad(layout.shell,T.dark,[bx0+0.55,bridgeY+3.4,bz*0.7],[bx0+0.55,bridgeY+3.4,-bz*0.7],[bx0+0.55,bridgeY+4.5,-bz*0.7],[bx0+0.55,bridgeY+4.5,bz*0.7]);
  // the funnel, leaning; the foremast, fallen across the forward hold
  const funnel=layout.shell.length;
  addFrustum(layout.shell,T.rustDark,0,0,0,4.2,1,0.85,8,true);
  heelStructureParts(layout.shell,funnel,0.3,0);
  moveStructureParts(layout.shell,funnel,bx1-1.2,bridgeY+2.7,0,0);
  const mast=layout.shell.length;
  addFlatBox(layout.shell,T.rustDark,-0.18,0.18,0,11,-0.18,0.18);
  heelStructureParts(layout.shell,mast,1.25,0);
  moveStructureParts(layout.shell,mast,-half*0.72,deck+0.4,-1,0.5);
  if(detail){
    // a ragged hole in the seaward side, and the anchor chain down the bow
    const hx=-half*0.3;
    structureQuad(layout.shell,T.dark,[hx-2.4,-0.6,beam*0.47],[hx+1.9,-0.9,beam*0.47],[hx+2.6,1.5,beam*0.497],[hx-1.6,1.9,beam*0.497]);
    addFlatBox(layout.shell,T.rustDark,-half+1.6,-half+1.9,-2,top,beam*0.12,beam*0.16);
  }
  finishWreckPose(layout,landmark,ground,half,beam,deck);
  return layout;
}
// One cross-section of the wreck's hull at t (0: the bow at -x): { x, b (half beam), top, deck }.
function wreckStation(t,length,beam,top,deck){
  const sheer=(1-t)*(1-t)*length*0.03+t*t*length*0.012;
  return {x:-length/2+t*length,b:hullHalfBeam(t,beam/2),top:top+sheer,deck:deck+sheer*0.7};
}
// Heels the wreck toward the sea, turns it by its skew, sets it on the beach and adds its solids.
function finishWreckPose(layout,landmark,ground,half,beam,deck){
  const L=LANDMARK_LOOK,heel=landmark.heelDeg*Math.PI/180,skew=landmark.skewDeg*Math.PI/180;
  heelStructureParts(layout.shell,0,heel,-L.wreckDraughtM);
  // the keel sits a little into the beach under the middle of the ship
  const y=Math.max(ground(0,0),-1.2)+L.wreckDraughtM-0.7;
  moveStructureParts(layout.shell,0,0,y,0,skew);
  const solid=layout.solids.length;
  layout.solids.push({kind:'box',x0:-half,x1:half+1.4,y0:-L.wreckDraughtM-1.5,y1:deck+L.wreckBulwarkM,z0:-beam*0.42,z1:beam*0.62,yaw:0,roll:0});
  layout.solids.push({kind:'box',x0:half*0.42+1.4,x1:half*0.78+1.4,y0:deck-1,y1:deck+4.4,z0:-beam*0.2,z1:beam*0.75,yaw:0,roll:0});
  moveStructureParts(layout.solids,solid,0,y,0,skew);
}

/* ---- cannery ---- */
/**
 * The abandoned cannery: laid out like a cabin site (origin where its middle meets the waterline, x along the
 * shore, +z out to the water). A long shed on piles over the water under a rusted roof with a hole in it, a lower
 * annex, empty windows, a brick chimney and a tank on the bank, and a pier that has lost most of its deck.
 * ground(x, z): the drawn ground in that space.
 */
function layoutCannery(landmark,ground,detail){
  const L=LANDMARK_LOOK,T=STRUCTURE_TONES,layout=createStructureLayout(),seed=landmarkSeed(landmark);
  const halfW=landmark.widthM/2,z0=1.5,z1=z0+landmark.depthM,floor=landmark.floorM,eaves=floor+L.canneryWallM;
  const WALL=0x7a5a4c,WALL_DARK=0x5f4a41;
  // the shed and its annex
  dockBox(layout.shell,WALL,-halfW,halfW,floor,eaves,z0,z1);
  dockBox(layout.shell,T.tar,-halfW-0.2,halfW+0.2,floor-0.35,floor,z0-0.2,z1+3.2);
  addCanneryRoof(layout,seed,-halfW,halfW,z0,z1,eaves,detail);
  const ax0=halfW,ax1=halfW+8.5,az0=z0+2,az1=z1-1.5,annexEaves=floor+3;
  dockBox(layout.shell,WALL_DARK,ax0,ax1,floor,annexEaves,az0,az1);
  dockBox(layout.shell,T.tar,ax0,ax1+0.2,floor-0.35,floor,az0-0.2,az1+0.2);
  addGableRoof(layout.shell,T.rustDark,layout.shell,WALL_DARK,ax0,ax1,az0,az1,annexEaves,1.5,0.3,true);
  addCanneryPiles(layout,ground,-halfW,ax1,z0,z1+3,floor-0.35,detail);
  if(detail)addCanneryOpenings(layout,halfW,z0,z1,floor);
  // on the bank: the chimney and the tank
  const chimneyGround=ground(-halfW*0.55,-5);
  addFrustum(layout.shell,T.brick,-halfW*0.55,-5,chimneyGround-1,chimneyGround+15,1.25,0.85,8,true);
  addFrustum(layout.shell,T.dark,-halfW*0.55,-5,chimneyGround+15,chimneyGround+15.5,0.95,0.95,8,true);
  const tankGround=Math.max(ground(halfW*0.5,-5.5),ground(halfW*0.5+3,-5.5));
  addLyingLog(layout.shell,T.rust,T.rustDark,halfW*0.5-3.2,halfW*0.5+3.2,tankGround+1.9,-5.5,1.5,detail?10:6);
  for(const x of [-2,2])dockBox(layout.shell,T.tar,halfW*0.5+x-0.2,halfW*0.5+x+0.2,tankGround-0.5,tankGround+0.9,-6.6,-4.4);
  addCanneryPier(layout,ground,seed,z1+3,detail);
  // solid: the shed from the sea bed to its eaves, the annex, the chimney, the tank
  layout.solids.push({kind:'box',x0:-halfW,x1:halfW,y0:-6,y1:eaves+L.canneryRiseM*0.5,z0,z1:z1+3,yaw:0,roll:0});
  layout.solids.push({kind:'box',x0:ax0,x1:ax1,y0:-6,y1:annexEaves+0.7,z0:az0,z1:az1,yaw:0,roll:0});
  layout.solids.push({kind:'post',x:-halfW*0.55,z:-5,y0:chimneyGround-1,y1:chimneyGround+15.5,r:1.25});
  layout.solids.push({kind:'box',x0:halfW*0.5-3.2,x1:halfW*0.5+3.2,y0:tankGround-0.5,y1:tankGround+3.4,z0:-7,z1:-4,yaw:0,roll:0});
  return layout;
}
// The shed's roof: rusted sheets in strips of different tones, the ridge along x, and a hole fallen in.
function addCanneryRoof(layout,seed,x0,x1,z0,z1,eaves,detail){
  const L=LANDMARK_LOOK,T=STRUCTURE_TONES,STRIPS=detail?10:4,zm=(z0+z1)/2,ridge=eaves+L.canneryRiseM,OVER=0.5;
  const tones=[T.rust,T.rustDark,T.rustLight,T.rust,T.steel];
  for(let i=0;i<STRIPS;i++){
    const sx0=x0-OVER+(x1-x0+2*OVER)*i/STRIPS,sx1=x0-OVER+(x1-x0+2*OVER)*(i+1)/STRIPS;
    const a=tones[Math.floor(landmarkRandom(seed,i+300)*tones.length)],b=tones[Math.floor(landmarkRandom(seed,i+400)*tones.length)];
    const holed=detail&&i===Math.floor(STRIPS*0.62);
    structureQuad(layout.shell,holed?T.dark:a,[sx0,eaves-0.25,z1+OVER],[sx1,eaves-0.25,z1+OVER],[sx1,ridge,zm],[sx0,ridge,zm]);
    structureQuad(layout.shell,b,[sx1,eaves-0.25,z0-OVER],[sx0,eaves-0.25,z0-OVER],[sx0,ridge,zm],[sx1,ridge,zm]);
  }
  const WALL=0x7a5a4c;
  structureTri(layout.shell,WALL,[x1,eaves,z1],[x1,eaves,z0],[x1,ridge,zm]);
  structureTri(layout.shell,WALL,[x0,eaves,z0],[x0,eaves,z1],[x0,ridge,zm]);
}
// Piles under the shed and its apron: a grid, each dark and wet at the foot.
function addCanneryPiles(layout,ground,x0,x1,z0,z1,top,detail){
  const T=STRUCTURE_TONES,STEP_X=detail?3.6:7.2,ROWS=detail?4:2;
  for(let x=x0+0.4;x<=x1-0.3;x+=STEP_X){
    for(let r=0;r<ROWS;r++){
      const z=z0+0.4+(z1-z0-0.8)*r/(ROWS-1),foot=Math.max(ground(x,z)-0.6,-3);
      if(top-foot<0.2)continue;
      dockPost(layout.shell,0x2e3329,x,z,foot,Math.min(top,0.4),0.2,6);
      if(top>0.4)dockPost(layout.shell,T.tar,x,z,Math.max(foot,0.4),top,0.2,6);
    }
  }
}
// Empty windows along both long walls, and the wide loading door toward the water.
function addCanneryOpenings(layout,halfW,z0,z1,floor){
  const T=STRUCTURE_TONES,COUNT=8;
  for(let i=0;i<COUNT;i++){
    const x=-halfW+halfW*2*(i+0.5)/COUNT;
    if(i!==3&&i!==4)dockBox(layout.shell,T.dark,x-0.75,x+0.75,floor+1.5,floor+3,z1,z1+0.05);
    dockBox(layout.shell,T.dark,x-0.75,x+0.75,floor+1.5,floor+3,z0-0.05,z0);
  }
  dockBox(layout.shell,T.dark,-3,3,floor,floor+3.3,z1,z1+0.06);
}
// The pier out from the apron: decked at first, then bare piles, then a last island of planks.
function addCanneryPier(layout,ground,seed,startZ,detail){
  const T=STRUCTURE_TONES,HALF=1.6,deckY=2.25,BAYS=detail?9:5,BAY_M=detail?2.6:4.7;
  for(let i=0;i<BAYS;i++){
    const z=startZ+i*BAY_M,share=i/(BAYS-1);
    const standing=landmarkRandom(seed,i+500)>share*0.45;
    for(const side of [-1,1]){
      if(!standing&&side>0)continue;
      const top=deckY-0.3-(standing?0:landmarkRandom(seed,i+600)*1.4);
      dockPost(layout.shell,T.tar,side*(HALF-0.25),z,Math.max(ground(side*(HALF-0.25),z)-0.6,-3),top,0.17,6);
      if(detail)layout.solids.push({kind:'post',x:side*(HALF-0.25),z,y0:-3,y1:top,r:0.17});
    }
    const decked=share<0.4||(share>0.62&&share<0.8);
    if(!decked)continue;
    dockBox(layout.shell,landmarkRandom(seed,i+700)>0.5?0x8c7a66:0x75685a,-HALF,HALF,deckY-0.2,deckY,z-BAY_M/2,z+BAY_M/2-0.12);
    layout.solids.push({kind:'box',x0:-HALF,x1:HALF,y0:deckY-0.45,y1:deckY,z0:z-BAY_M/2,z1:z+BAY_M/2,yaw:0,roll:0});
  }
}
