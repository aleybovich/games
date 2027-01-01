'use strict';
/* js/core/landmark-model.js: the landmarks as plain numbers, pure logic (no DOM, no BABYLON, no sim; unit-tested in
   Node). js/core/landmark-sites.js says where a landmark stands (the landmark record); this file lays it out for
   that record and the ground as drawn; js/core/landmark-view.js turns the numbers into meshes.

   Two kinds of output:
   - structure layouts (js/core/structure-model.js) for what is built: the lighthouse, the wreck, the cannery, and
     the solids of the sea stacks;
   - surfaces { positions, colors, uvs?, indices } (flat arrays, metres) for what is draped on the terrain or
     shaped like rock: the waterfall, the hot spring's pool and terraces, the stacks' rock.
   The glacier has its own model in js/core/glacier-model.js, sharing the surface helpers here.
   Everything is in the landmark's own space: origin at the record's x, z at sea level, the world's axes (no turn),
   except the wreck and the cannery, which are laid out like a cabin site (x along the shore, +z out to the water)
   and turned by the view. ground(x, z) is always the drawn ground at a point given in that same space. */

const LANDMARK_LOOK={
  /* waterfall */
  fallRowM:4,
  fallAboveLipM:38,       // the stream above the lip
  fallLiftM:1.3,          // above the rock
  fallBaseSpread:2.2,     // how much wider it is at the foot than at the lip
  fallUvM:22,             // one turn of the streak texture in metres
  /* sea stacks */
  stackSides:9,           // flat faces round a column
  stackRingM:5.5,         // between rings up a pillar
  stackArchRings:8,       // over an arch's span
  stackBedM:4,          // the thickness of one bed of rock
  stackWetM:1.1,          // the rock is dark and wet up to here
  stackWeedM:2.8,         // and weed-grown up to here
  stackGrassFromM:14,     // pillars this tall keep turf on top
  stackWet:[0.26,0.26,0.26],
  stackWeed:[0.4,0.48,0.24],
  stackRockDark:[0.6,0.55,0.48],
  stackRockPale:[1.12,1.05,0.94],
  stackGrass:[0.22,0.42,0.08],
  stackGrassPale:[0.36,0.56,0.12],
  stackGrassDark:[0.12,0.24,0.06],
  /* hot spring */
  springSides:18,
  // the pools: how far down the hill, how far across it (both in radii of the top pool) and how big (of its radius)
  springPlan:[[0,0,1],[1.6,-0.8,0.74],[1.5,1,0.64],[2.95,0.2,0.62],[3.9,-0.85,0.48]],
  springTopAboveM:1.5,    // the top pool's water above the highest ground under it
  springRimAboveM:0.5,    // the others'
  springSkirtM:6,         // from a rim out to where its terrace meets the ground
  springApronAt:1.7,      // the middle of the fan of minerals, in radii down the hill
  springApronLongM:3.5,   // its half length down the hill, and its half width, in radii
  springApronWideM:2.9,
  springApronSides:22,
  springApronLiftM:0.45,  // above the ground
  springWater:[0.05,0.6,0.7],
  springShallow:[0.3,0.82,0.8],
  springDeep:[0.02,0.3,0.55],
  springRim:[0.86,0.85,0.8],
  springCream:[0.8,0.68,0.46],
  springStain:[0.72,0.36,0.1],
  springEdge:[0.34,0.26,0.14],
  /* the beach under a wreck */
  beachPale:[0.62,0.58,0.48],
  beachSand:[0.46,0.41,0.31],
  /* wreck */
  wreckModelLengthM:46,   // the hull is drawn at this length and scaled to the record's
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
    const below=Math.max(0,Math.min(1,(landmark.runM-d)/Math.max(1,landmark.runM)));
    const half=landmark.widthM/2*(d>landmark.runM?0.55:1+(L.fallBaseSpread-1)*below);
    // each edge lies on its own rock: the cliff is seldom level across the fall
    const edgeY=side=>Math.max(ground(x+side*ax*half,z+side*az*half),0)+L.fallLiftM;
    if(previous)run+=Math.hypot(L.fallRowM,previous.y-y);
    const row=surface.positions.length/3,white=[1,1,1];
    surfaceVertex(surface,x-ax*half,edgeY(-1),z-az*half,white,0,run/L.fallUvM);
    surfaceVertex(surface,x,y+0.4,z,white,0.5,run/L.fallUvM);
    surfaceVertex(surface,x+ax*half,edgeY(1),z+az*half,white,1,run/L.fallUvM);
    if(previousRow>=0)surfaceStrip(surface,row,previousRow,3);
    previousRow=row;
    previous={y};
    if(!lip&&d<=landmark.runM)lip={x,y,z};
  }
  return {surface,foot:{x:dx*4,y:0.5,z:dz*4},lip:lip||{x:0,y:landmark.dropM,z:0}};
}

/* ---- sea stacks ---- */
// The tone of the rock at height y above the sea: dark and wet where the waves reach, a band of weed above that,
// then bedded rock, each bed a little lighter or darker than the next.
function stackTone(y,bed,noise){
  const L=LANDMARK_LOOK;
  if(y<L.stackWetM)return L.stackWet;
  if(y<L.stackWeedM)return mixColor(L.stackWet,L.stackWeed,(y-L.stackWetM)/(L.stackWeedM-L.stackWetM));
  const tone=mixColor(L.stackRockDark,L.stackRockPale,landmarkRandom(bed,Math.floor(y/L.stackBedM))*0.8+noise*0.2);
  return y<L.stackWeedM+1.5?mixColor(L.stackWeed,tone,(y-L.stackWeedM)/1.5):tone;
}
// The outline of one column's cross-section: a few flat faces of uneven width, the same from foot to top, so the
// column is fluted and angular (not a round post), longer one way than the other.
function stackOutline(seed,tag){
  const L=LANDMARK_LOOK,sides=L.stackSides,reach=[];
  const stretch=1+0.5*landmarkRandom(seed,tag+1),turn=landmarkRandom(seed,tag+2)*Math.PI;
  for(let i=0;i<sides;i++){
    const a=i/sides*Math.PI*2,flute=0.74+0.42*landmarkRandom(seed,tag+10+i);
    const long=Math.sqrt(Math.pow(Math.cos(a-turn)*stretch,2)+Math.pow(Math.sin(a-turn)/Math.sqrt(stretch),2));
    reach.push(flute*long);
  }
  return reach;
}
/**
 * A column of rock along a path: rings of the outline about each path point, wider or narrower by radii[k], each
 * ring's corners knocked about a little. path: [{ x, y, z }]; frame: { nx, nz } the horizontal direction the
 * rings' first corner points in (the rings lie across the path). Returns the index of the last ring's first vertex.
 */
function addRockColumn(rock,path,radii,outline,frame,seed,tag){
  const sides=outline.length;
  let previousRow=-1;
  for(let k=0;k<path.length;k++){
    const p=path[k],q=path[Math.min(path.length-1,k+1)],o=path[Math.max(0,k-1)];
    let tx=q.x-o.x,ty=q.y-o.y,tz=q.z-o.z;
    const tl=Math.hypot(tx,ty,tz)||1;
    tx/=tl;ty/=tl;tz/=tl;
    // b = n x t: with n horizontal and the path going up, the ring runs the way a compass does
    const bx=-frame.nz*ty,by=frame.nz*tx-frame.nx*tz,bz=frame.nx*ty;
    const row=rock.positions.length/3;
    for(let i=0;i<=sides;i++){
      const side=i%sides,a=side/sides*Math.PI*2;
      const noise=landmarkRandom(seed,tag+k*31+side),r=radii[k]*outline[side]*(0.9+0.2*noise);
      const c=Math.cos(a)*r,s=Math.sin(a)*r;
      const y=p.y+by*s;
      surfaceVertex(rock,p.x+frame.nx*c+bx*s,y,p.z+frame.nz*c+bz*s,stackTone(y,seed+tag,noise));
    }
    if(previousRow>=0)surfaceStrip(rock,previousRow,row,sides+1);
    previousRow=row;
  }
  return previousRow;
}
// The heights of a pillar's rings: close together where the sea cuts its notch, then one every few metres.
function stackRingHeights(base,top){
  const L=LANDMARK_LOOK,heights=[base,-0.6,0.9,2.6];
  const count=Math.max(2,Math.round((top-2.6)/L.stackRingM));
  for(let k=1;k<=count;k++)heights.push(2.6+(top-2.6)*k/count);
  return heights;
}
// One pillar: a broad foot under water, the notch at the waterline, ledges where beds have broken away, a shoulder
// below the top; leaning a little.
function addStackPillar(rock,grass,pillar,x,z,seed,tag){
  const L=LANDMARK_LOOK,base=pillar.bed-1,heights=stackRingHeights(base,pillar.h);
  const leanX=(landmarkRandom(seed,tag+3)-0.5)*pillar.r*0.7,leanZ=(landmarkRandom(seed,tag+4)-0.5)*pillar.r*0.7;
  const path=[],radii=[];
  let ledge=0;
  heights.forEach((y,k)=>{
    const t=Math.max(0,y)/pillar.h;
    if(k>3&&landmarkRandom(seed,tag+40+k)<0.4)ledge+=0.05+0.1*landmarkRandom(seed,tag+60+k);
    const notch=Math.exp(-Math.pow((y-0.9)/1.3,2))*0.2;
    const crown=t>0.9?(t-0.9)*1.4:0; // a flat top under its turf, not a dome
    path.push({x:x+leanX*t,y,z:z+leanZ*t});
    radii.push(pillar.r*Math.max(0.3,(y<0?1.3:1.12)-0.2*t-notch-Math.min(0.42,ledge)-crown));
  });
  const yaw=landmarkRandom(seed,tag+5)*Math.PI*2;
  const ring=addRockColumn(rock,path,radii,stackOutline(seed,tag),{nx:Math.cos(yaw),nz:Math.sin(yaw)},seed,tag);
  addStackTop(rock,grass,ring,x+leanX,z+leanZ,pillar.h,pillar.h>=L.stackGrassFromM);
}
// Closes a column's top with rock and, on the ones tall enough to keep the sea off, lays turf over it that hangs
// over the edge.
function addStackTop(rock,grass,ring,x,z,top,turf){
  const L=LANDMARK_LOOK,sides=L.stackSides,centre=surfaceVertex(rock,x,top+0.8,z,L.stackRockPale);
  for(let i=0;i<sides;i++)rock.indices.push(centre,ring+i+1,ring+i);
  if(!turf)return;
  const crown=surfaceVertex(grass,x,top+3,z,L.stackGrassPale),inner=grass.positions.length/3;
  for(const step of [{out:0.6,up:2,color:L.stackGrassPale},{out:1.05,up:0.6,color:L.stackGrass},{out:1.13,up:-3.2,color:L.stackGrassDark}]){
    for(let i=0;i<=sides;i++){
      const o=(ring+i%sides)*3;
      surfaceVertex(grass,x+(rock.positions[o]-x)*step.out,rock.positions[o+1]+step.up,z+(rock.positions[o+2]-z)*step.out,step.color);
    }
  }
  for(let i=0;i<sides;i++)grass.indices.push(crown,inner+i+1,inner+i);
  surfaceStrip(grass,inner+sides+1,inner,sides+1);
  surfaceStrip(grass,inner+2*(sides+1),inner+sides+1,sides+1);
}
// The path of an arch: up one leg, over, down the other. legs: { x, z, x1, z1, h, bed } in the landmark's space.
function stackArchPath(arch){
  const L=LANDMARK_LOOK,path=[],spring=arch.h*0.52,mx=(arch.x+arch.x1)/2,mz=(arch.z+arch.z1)/2;
  const hx=(arch.x1-arch.x)/2,hz=(arch.z1-arch.z)/2;
  for(const y of [arch.bed-1,-0.6,0.9,2.6,spring*0.6])path.push({x:arch.x,y,z:arch.z});
  for(let k=0;k<=L.stackArchRings;k++){
    const a=Math.PI*(1-k/L.stackArchRings);
    path.push({x:mx+hx*Math.cos(a),y:spring+(arch.h-arch.r-spring)*Math.sin(a),z:mz+hz*Math.cos(a)});
  }
  for(const y of [spring*0.6,2.6,0.9,-0.6,arch.bed-1])path.push({x:arch.x1,y,z:arch.z1});
  return path;
}
// A rock arch: one column bent over from one leg to the other, thick at the feet and thinner over the span.
function addStackArch(rock,arch,seed){
  const path=stackArchPath(arch),span=Math.hypot(arch.x1-arch.x,arch.z1-arch.z)||1;
  const radii=path.map(p=>{
    const up=Math.max(0,p.y)/arch.h,notch=Math.exp(-Math.pow((p.y-0.9)/1.3,2))*0.18;
    return arch.r*((p.y<0?1.35:1.15)-0.3*up-notch);
  });
  // the rings' first corner points across the arch, so the frame never flips on the way over
  const frame={nx:-(arch.z1-arch.z)/span,nz:(arch.x1-arch.x)/span};
  const ring=addRockColumn(rock,path,radii,stackOutline(seed,7000),frame,seed,7000);
  const end=path[path.length-1],centre=surfaceVertex(rock,end.x,end.y-0.5,end.z,LANDMARK_LOOK.stackWet);
  for(let i=0;i<LANDMARK_LOOK.stackSides;i++)rock.indices.push(centre,ring+i+1,ring+i);
}
/**
 * The rock of the stacks: one angular, bedded column per pillar, each its own height and girth, wet and dark at the
 * waterline, and an arch beside them when the record has one. Returns { rock: surface, grass: surface } (the grass:
 * turf on the tops of the tall ones).
 */
function stacksSurfaces(landmark){
  const rock=createSurface(false),grass=createSurface(false),seed=landmarkSeed(landmark);
  landmark.pillars.forEach((pillar,index)=>addStackPillar(rock,grass,pillar,pillar.x-landmark.x,pillar.z-landmark.z,seed,index*977));
  if(landmark.arch){
    const a=landmark.arch;
    addStackArch(rock,{x:a.x-landmark.x,z:a.z-landmark.z,x1:a.x1-landmark.x,z1:a.z1-landmark.z,h:a.h,r:a.r,bed:a.bed},seed);
  }
  return {rock,grass};
}
// The stacks as solid posts: one per pillar; an arch: its two legs and three posts under its span.
function stacksSolids(landmark){
  const solids=landmark.pillars.map(pillar=>({kind:'post',x:pillar.x-landmark.x,z:pillar.z-landmark.z,y0:pillar.bed-1,y1:pillar.h,r:pillar.r*0.85}));
  const a=landmark.arch;
  if(!a)return solids;
  for(const t of [0,0.25,0.5,0.75,1]){
    const leg=t===0||t===1,mid=t===0.5;
    solids.push({kind:'post',x:a.x+(a.x1-a.x)*t-landmark.x,z:a.z+(a.z1-a.z)*t-landmark.z,
      y0:leg?a.bed-1:a.h*(mid?0.7:0.5),y1:leg?a.h*0.6:a.h*(mid?1:0.9),r:leg?a.r*0.95:a.r*0.8});
  }
  return solids;
}

/* ---- hot spring ---- */
// The pools of a hot spring, the top one first, stepping down the hill: [{ x, z, r, y }] in the landmark's space.
// Each is level with the highest ground under it, so its downhill side stands up as a terrace wall.
function hotSpringPools(landmark,ground){
  const L=LANDMARK_LOOK,R=landmark.radiusM,dirX=Math.cos(landmark.downhill),dirZ=Math.sin(landmark.downhill);
  return L.springPlan.map((plan,index)=>{
    const x=(dirX*plan[0]-dirZ*plan[1])*R,z=(dirZ*plan[0]+dirX*plan[1])*R,r=R*plan[2];
    let high=ground(x,z);
    for(let i=0;i<8;i++)high=Math.max(high,ground(x+Math.cos(i*Math.PI/4)*r,z+Math.sin(i*Math.PI/4)*r));
    return {x,z,r,y:high+(index?L.springRimAboveM:L.springTopAboveM)};
  });
}
// The ground the minerals have covered: a fan of white, cream and rust draped down the hill under the pools.
function addSpringApron(surface,landmark,ground){
  const L=LANDMARK_LOOK,R=landmark.radiusM,N=L.springApronSides,dirX=Math.cos(landmark.downhill),dirZ=Math.sin(landmark.downhill);
  const cx=dirX*R*L.springApronAt,cz=dirZ*R*L.springApronAt;
  const tones=[L.springRim,L.springRim,L.springCream,L.springStain,L.springEdge];
  const centre=surfaceVertex(surface,cx,ground(cx,cz)+L.springApronLiftM,cz,L.springRim);
  let previous=-1;
  for(let ring=1;ring<tones.length;ring++){
    const share=ring/(tones.length-1),row=surface.positions.length/3;
    for(let i=0;i<=N;i++){
      const a=(i%N)/N*Math.PI*2,wobble=1+0.16*Math.sin(a*3+1)+0.1*Math.sin(a*7);
      const along=Math.cos(a)*R*L.springApronLongM*share*wobble,across=Math.sin(a)*R*L.springApronWideM*share*wobble;
      const x=cx+dirX*along-dirZ*across,z=cz+dirZ*along+dirX*across;
      // the rim of the fan dips under the ground, so its edge is where the two cross
      surfaceVertex(surface,x,ground(x,z)+(share<1?L.springApronLiftM:-1),z,tones[ring]);
    }
    if(previous<0){
      for(let i=0;i<N;i++)surface.indices.push(centre,row+i+1,row+i);
    } else surfaceStrip(surface,row,previous,N+1);
    previous=row;
  }
}
// One pool: its water (onto `water`), and its rim and the terrace wall down to the ground (onto `mineral`).
function addSpringPool(water,mineral,pool,ground,index){
  const L=LANDMARK_LOOK,N=L.springSides;
  const outline=(a,r)=>r*(1+0.09*Math.sin(a*3+index*2)+0.05*Math.sin(a*5+index));
  const ring=(surface,r,y,color)=>{
    const row=surface.positions.length/3;
    for(let i=0;i<=N;i++){
      const a=(i%N)/N*Math.PI*2,reach=outline(a,r),x=pool.x+Math.cos(a)*reach,z=pool.z+Math.sin(a)*reach;
      surfaceVertex(surface,x,y==null?Math.min(pool.y-0.8,ground(x,z)-0.6):y,z,color);
    }
    return row;
  };
  const centre=surfaceVertex(water,pool.x,pool.y,pool.z,L.springDeep);
  const mid=ring(water,pool.r*0.62,pool.y,L.springWater),edge=ring(water,pool.r,pool.y,L.springShallow);
  for(let i=0;i<N;i++)water.indices.push(centre,mid+i+1,mid+i);
  surfaceStrip(water,edge,mid,N+1);
  const rows=[ring(mineral,pool.r-0.3,pool.y-0.15,L.springRim),ring(mineral,pool.r+0.7,pool.y+0.3,L.springRim),
    ring(mineral,pool.r+2,pool.y-0.25,L.springCream),ring(mineral,pool.r+L.springSkirtM,null,L.springStain)];
  for(let i=0;i+1<rows.length;i++)surfaceStrip(mineral,rows[i+1],rows[i],N+1);
}
/**
 * The hot spring: turquoise pools stepping down a hillside, each held by a white mineral rim that runs down as a
 * terrace wall stained orange at its foot, on a pale fan of minerals. ground(x, z): the drawn ground.
 * Returns { water: surface, mineral: surface, steam: [{ x, y, z, r }] } in the landmark's space.
 */
function hotSpringSurface(landmark,ground){
  const water=createSurface(false),mineral=createSurface(false);
  addSpringApron(mineral,landmark,ground);
  const pools=hotSpringPools(landmark,ground);
  pools.forEach((pool,index)=>addSpringPool(water,mineral,pool,ground,index));
  return {water,mineral,steam:pools.map(pool=>({x:pool.x,y:pool.y+0.5,z:pool.z,r:pool.r}))};
}

/* ---- the beach under a wreck ---- */
// A patch of pale shingle draped on the ground about the origin: lengthM along x by depthM along z, its edge sunk.
function beachSurface(ground,lengthM,depthM){
  const L=LANDMARK_LOOK,surface=createSurface(false),N=18;
  const centre=surfaceVertex(surface,0,Math.max(ground(0,0),-0.6)+0.3,0,L.beachPale);
  let previous=-1;
  for(const ring of [{share:0.5,lift:0.3,color:L.beachPale},{share:0.85,lift:0.25,color:L.beachSand},{share:1,lift:-0.9,color:L.beachSand}]){
    const row=surface.positions.length/3;
    for(let i=0;i<=N;i++){
      const a=(i%N)/N*Math.PI*2,wobble=1+0.12*Math.sin(a*4+2);
      const x=Math.cos(a)*lengthM/2*ring.share*wobble,z=Math.sin(a)*depthM/2*ring.share*wobble;
      surfaceVertex(surface,x,Math.max(ground(x,z),-0.6)+ring.lift,z,ring.color);
    }
    if(previous<0){
      for(let i=0;i<N;i++)surface.indices.push(centre,row+i+1,row+i);
    } else surfaceStrip(surface,row,previous,N+1);
    previous=row;
  }
  return surface;
}

/* ---- lighthouse ---- */
// The lighthouse on its headland, and the keeper's store beside it where the ground allows. The landmark's space.
function layoutLandmarkLighthouse(landmark,ground,detail){
  const layout=createStructureLayout(),T=STRUCTURE_TONES,REACH=5.5;
  const under=footprintGround(ground,-REACH,REACH,-REACH,REACH);
  addLighthouseTower(layout,{x:0,z:0,groundLow:under.low,groundHigh:under.high,heightM:landmark.heightM,detail});
  // the store: inland of the tower, across the way the headland faces
  const out=landmark.headingDeg*Math.PI/180,sx=-Math.sin(out)*15-Math.cos(out)*5,sz=Math.cos(out)*15-Math.sin(out)*5;
  const lot=footprintGround(ground,sx-4.6,sx+4.6,sz-3.6,sz+3.6);
  if(lot.low>1.5&&lot.high-lot.low<5){
    addHouse(layout,{x:sx,z:sz,widthM:9,depthM:7,wallM:3.6,riseM:2.6,wallTone:T.white,roofTone:T.tile,ridgeAlongX:true,ground,detail});
  }
  return layout;
}

/* ---- shipwreck ---- */
// A plate tone by position along the hull: black paint gone to rust in patches, the same wreck always the same.
function wreckTone(seed,i){
  const T=STRUCTURE_TONES,tones=[T.hullBlack,T.rustDark,T.hullBlack,T.rust,T.rustDark,T.hullBlack,T.rustLight,T.rustDark];
  return tones[Math.floor(landmarkRandom(seed,i)*tones.length)];
}
/**
 * The wreck of a coaster aground on the beach: laid out like a cabin site (x along the shore, +z out to the water),
 * the hull along x turned by the record's skew, heeled toward the sea, broken behind the hold; the bridge aft has
 * lost its roof, the funnel leans, the mast is down across the deck. ground(x, z): the drawn ground in that space.
 */
function layoutWreck(landmark,ground,detail){
  const L=LANDMARK_LOOK,T=STRUCTURE_TONES,layout=createStructureLayout(),seed=landmarkSeed(landmark);
  const scale=landmark.lengthM/L.wreckModelLengthM;
  const length=L.wreckModelLengthM,beam=landmark.beamM/scale,half=length/2,deck=L.wreckDeckM,top=deck+L.wreckBulwarkM;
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
  scaleStructureParts(layout.shell,0,scale);
  finishWreckPose(layout,landmark,ground,scale);
  return layout;
}
// One cross-section of the wreck's hull at t (0: the bow at -x): { x, b (half beam), top, deck }.
function wreckStation(t,length,beam,top,deck){
  const sheer=(1-t)*(1-t)*length*0.03+t*t*length*0.012;
  return {x:-length/2+t*length,b:hullHalfBeam(t,beam/2),top:top+sheer,deck:deck+sheer*0.7};
}
// Heels the wreck toward the sea, turns it by its skew, sets it on the beach and adds its solids. scale: how much
// bigger than drawn it is.
function finishWreckPose(layout,landmark,ground,scale){
  const L=LANDMARK_LOOK,heel=landmark.heelDeg*Math.PI/180,skew=landmark.skewDeg*Math.PI/180;
  const half=landmark.lengthM/2,beam=landmark.beamM,draught=L.wreckDraughtM*scale,deck=L.wreckDeckM*scale;
  heelStructureParts(layout.shell,0,heel,-draught);
  // the keel sits a little into the beach under the middle of the ship
  const y=Math.max(ground(0,0),-1.2)+draught-0.9*scale;
  moveStructureParts(layout.shell,0,0,y,0,skew);
  const solid=layout.solids.length,aft=1.4*scale;
  layout.solids.push({kind:'box',x0:-half,x1:half+aft,y0:-draught-1.5,y1:deck+L.wreckBulwarkM*scale,z0:-beam*0.42,z1:beam*0.62,yaw:0,roll:0});
  layout.solids.push({kind:'box',x0:half*0.42+aft,x1:half*0.78+aft,y0:deck-1,y1:deck+4.4*scale,z0:-beam*0.2,z1:beam*0.75,yaw:0,roll:0});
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
