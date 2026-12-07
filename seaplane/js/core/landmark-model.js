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
  iceRowM:6,              // between cross-sections along the tongue
  iceAcross:44,           // segments across it
  iceFillM:15,            // the ice over the valley floor on the lower tongue
  iceFillTopM:4,          // and at its upper end, where it thins out
  iceFrontM:24,           // the calving front stands this high over the water
  iceSnoutRunM:70,        // over this length up from the front the ice comes down to its fill
  iceLevelSmoothM:48,     // the ice's surface is the valley floor smoothed over this length
  iceCrownM:2.2,          // the middle of the tongue stands this much higher than its sides
  iceBowM:16,             // how far down the valley the middle of a band runs ahead of its sides
  iceReachMaxM:240,       // the ice spreads at most this far to either side, looking for the valley walls
  iceOpenReachM:70,       // and this far where no wall rises above it (it stops in a wall of dirty ice)
  iceIntoWallM:14,iceOverhangM:6,iceWidenRate:1.2,        // past where a wall rises through it, so the line where the two meet is the terrain's
  iceEdgeTuckM:3,         // an open edge goes this far under the ground
  iceCrevasseDepthM:1.4,
  iceCrevasseSlope:0.2,  // crevasse fields open where the ice steepens beyond this (rise per metre)...
  iceCrevasseMarginM:30,  // ...and along its sides, this far in from where it meets the rock
  iceSeracRunM:90,        // over this length up from the front the ice is broken into seracs
  iceSeracM:3.2,          // how much higher or lower a block of it stands
  iceOgiveM:34,           // from one band of the lower tongue to the next
  iceMedialAt:0.28,       // a stripe of rubble down the tongue, this far from its middle (of its half width)
  iceMedialM:6,           // half its width
  iceDirtyM:5,            // ice thinner than this over the ground carries rubble (its edges, where it meets rock)
  iceFrontJagM:13,        // how ragged the calving front is, in plan
  iceLipM:4.5,            // how high blocks stand up along its top
  iceRubbleM:30,          // the band of rubble on the ground along each side of the ice (the lateral moraine)
  iceBrash:26,            // small pieces of ice off the front
  // colours are linear, as the renderer lights them. A glacier is mostly dirty white and grey: firn up high, grey
  // bare ice below, grit and moraine in brown-grey; blue only where it is fresh or deep (crevasses, the calving face),
  // and even there a grey-blue, not a paint. The view's shader adds the grain, the cracks and the blue in them.
  iceSnow:[0.42,0.43,0.44],
  iceColor:[0.27,0.285,0.295],
  iceBand:[0.16,0.155,0.148],
  iceBlue:[0.16,0.24,0.29],
  iceDeep:[0.05,0.09,0.12],
  iceDirt:[0.05,0.046,0.04],
  iceDirtPale:[0.11,0.102,0.09],
  iceCrack:[0.08,0.11,0.13],
  iceFace:[0.33,0.36,0.38],
  // loose ice: washed grey-blue under the water, dirty white above, now and then a streak of grit
  bergUnder:[0.1,0.16,0.19],
  bergLine:[0.2,0.25,0.27],
  bergWhite:[0.37,0.39,0.4],
  bergTop:[0.44,0.45,0.46],
  bergGrit:[0.15,0.14,0.125],
  // the lateral moraine, on the boulders' rock texture (so about 1 is plain rock)
  rubbleDark:[0.62,0.59,0.55],
  rubble:[0.86,0.82,0.76],
  rubblePale:[1.02,0.97,0.9],
  rubbleGrass:[0.62,0.85,0.38],
  /* waterfall: water leaves the top as a coherent sheet, breaks into streaky white plumes with rock between them,
     falls free off every edge and ledge and runs down the rock between them; the rock about it is dark and wet,
     mossy at the sides; a stream (or a patch of old snow) feeds it from above */
  fallRowM:3,             // between cross-sections down the fall
  fallStreamRowM:5,       // and along the stream above it
  fallCrestSlope:0.55,    // the fall's top: where the ground stops rising at least this steeply (rise per metre)
  fallCrestMaxM:300,      // looked for this far inland past the record's lip
  fallStreamMaxM:150,     // the stream that feeds it, at most this long
  fallStreamTurn:0.35,    // it turns at most this much (radians) from one point to the next...
  fallStreamStray:1.1,    // ...and strays at most this far from straight up the cliff
  fallStreamWideM:4.5,    // the stream's width where it goes over the top (it narrows toward its source)
  fallTopWide:0.6,        // the fall's width at the top, of the record's width
  fallFootWide:1.8,       // and at its foot
  fallWanderM:3.5,        // how far its middle wanders to either side of a straight line
  fallLiftM:1.1,          // the water over the rock
  fallLeaveMs:5,          // how fast the water leaves an edge at most (m/s): it falls free in an arc until it meets rock
  fallSlideShare:0.45,    // of the speed falling would give it, what it keeps running down the rock...
  fallMaxSpeedMs:24,      // ...and the air slows a falling spray to about this
  fallStreamMs:1.6,       // the stream's speed
  fallFootM:14,           // the churned water at the bottom: this high above the water
  fallLedges:3,           // ledges in the cliff the water cascades over
  fallLedgeHighM:[7,14],  // how high a ledge's step stands out of the cliff
  fallLedgeRunM:[7,12],   // how far up the cliff behind its edge it reaches
  fallRockWide:2.2,       // a ledge's rock either side of the water, of its half width...
  fallRockExtraM:7,       // ...plus this
  fallWetWide:1.5,        // the wet cliff (the terrain's own, darkened) either side, of its half width plus its wander
  fallSnowFromM:330,      // a stream whose source is this high comes from a patch of old snow
  fallSnowM:24,           // the patch's radius (a bog's: half that)
  // on the rock's texture (js/core/scenery.js's rock), so about 1 is the cliff as it is
  fallWet:[0.2,0.19,0.18],
  fallMoss:[0.11,0.15,0.055],
  fallSnow:[0.56,0.58,0.6],
  fallSnowDirt:[0.24,0.23,0.21],
  fallBog:[0.07,0.09,0.04],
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
// auxSize: numbers more per vertex for a shader of the view's own (aux, e.g. the ice's crevasse fields).
function createSurface(withUv,auxSize){
  return {positions:[],colors:[],uvs:withUv?[]:null,indices:[],aux:auxSize?[]:null,auxSize:auxSize||0};
}
// Adds a vertex; returns its index. aux: auxSize numbers (only for a surface made with them).
function surfaceVertex(surface,x,y,z,color,u,v,aux){
  surface.positions.push(x,y,z);
  surface.colors.push(color[0],color[1],color[2]);
  if(surface.uvs)surface.uvs.push(u||0,v||0);
  if(surface.aux)for(let i=0;i<surface.auxSize;i++)surface.aux.push(aux?aux[i]:0);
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
// A moving average of values over `half` neighbours each way.
function smoothValues(values,half){
  return values.map((_,i)=>{
    let sum=0,count=0;
    for(let j=Math.max(0,i-half);j<=Math.min(values.length-1,i+half);j++){sum+=values[j];count++;}
    return sum/count;
  });
}
// How much ice lies over the valley floor at s along a tongue of the given length: a cliff's height at the snout,
// a thick body below, thinning out toward the top.
function glacierFill(s,length){
  const L=LANDMARK_LOOK,t=Math.min(1,s/Math.max(1,length));
  return L.iceFillTopM+(L.iceFillM-L.iceFillTopM)*Math.pow(1-t,0.8)+(L.iceFrontM-L.iceFillM)*Math.max(0,1-s/L.iceSnoutRunM);
}
// How far out from the middle of a cross-section (across, metres) the ice reaches on one side: past where the
// ground first stands above its level by up to iceIntoWallM, as long as the ground stays above it (a thin ridge is
// not crossed); null when no wall rises within reach.
function glacierWall(c,level,side,ground){
  const L=LANDMARK_LOOK,above=d=>ground(c.x+c.ax*side*d,c.z+c.az*side*d)>level+0.5;
  for(let d=8;d<=L.iceReachMaxM;d+=8){
    if(!above(d))continue;
    let reach=d;
    for(let e=d+4;e<=d+L.iceIntoWallM&&above(e);e+=4)reach=e;
    return reach;
  }
  return null;
}
/**
 * The shape of the ice: its cross-sections from the snout up, [{ x, z (middle), ax, az (across, unit), tx, tz (up
 * the tongue, unit), s, level (of the ice's surface), slope, left, right (how far it reaches each way), walled:
 * [left, right] }]. The ice fills the valley to a level that follows its floor smoothed, never dipping on the way
 * up, so a hump of rock may stand through it; it reaches out to where the valley walls rise through it.
 */
function glacierShape(landmark,ground){
  const L=LANDMARK_LOOK,line=glacierCentreLine(landmark,L.iceRowM),n=line.length,length=line[n-1].s;
  const half=Math.max(1,Math.round(L.iceLevelSmoothM/L.iceRowM/2));
  const floor=smoothValues(line.map(p=>Math.max(ground(p.x,p.z),0)),half);
  const levels=floor.map((y,i)=>y+glacierFill(line[i].s,length));
  for(let i=1;i<n;i++)levels[i]=Math.max(levels[i],levels[i-1]);
  const sections=line.map((p,i)=>{
    const q=line[Math.min(n-1,i+1)],o=line[Math.max(0,i-1)],tl=Math.hypot(q.x-o.x,q.z-o.z)||1;
    const tx=(q.x-o.x)/tl,tz=(q.z-o.z)/tl;
    return {x:p.x,z:p.z,s:p.s,ax:-tz,az:tx,tx,tz,level:levels[i],slope:(levels[Math.min(n-1,i+1)]-levels[Math.max(0,i-1)])/Math.max(1,q.s-o.s)};
  });
  // how far it reaches each way, smoothed along the tongue so its outline under the ground does not jitter
  for(const [key,side] of [['left',-1],['right',1]]){
    const walls=sections.map(c=>glacierWall(c,c.level,side,ground));
    const reach=smoothValues(walls.map(d=>d==null?L.iceOpenReachM:d),1);
    sections.forEach((c,i)=>{c[key]=reach[i];(c.walled||(c.walled=[false,false]))[side>0?1:0]=walls[i]!=null;});
    // never out over ground that falls away far below the ice (a spur's far side): it would hang there
    for(const c of sections){
      const deepest=c.level-glacierFill(c.s,length)-L.iceOverhangM;
      while(c[key]>8&&ground(c.x+c.ax*side*c[key],c.z+c.az*side*c[key])<deepest)c[key]-=4;
    }
    // it widens and narrows gradually (a side valley does not draw it out in a fan), and on the inside of a bend
    // never so far that one cross-section's end would cross the next one's
    for(let pass=0;pass<2;pass++)for(let i=0;i<sections.length;i++){
      const c=sections[i];
      for(const j of [i-1,i+1]){
        const o=sections[j];
        if(!o)continue;
        c[key]=Math.min(c[key],o[key]+L.iceRowM*L.iceWidenRate);
        const behind=()=>(j-i)*((c.x+c.ax*side*c[key]-o.x)*o.tx+(c.z+c.az*side*c[key]-o.z)*o.tz);
        while(c[key]>8&&behind()>-L.iceRowM*0.5)c[key]-=2;
      }
    }
  }
  // the upper end narrows to nothing over its last stretch
  for(const c of sections){
    const taper=Math.min(1,Math.sqrt(Math.max(0,(length-c.s)/60)));
    c.left*=taper;c.right*=taper;
  }
  return sections;
}
// How crevassed the ice is about a vertex, 0..1: fields where the ice steepens, along its sides and over the
// lower tongue toward the snout (the view's shader draws the cracks in them); toRock: metres to where it meets rock.
function glacierCrevasseField(c,toRock){
  const L=LANDMARK_LOOK;
  const steep=Math.min(1,Math.max(0,(c.slope-L.iceCrevasseSlope)/0.15));
  const margin=Math.max(0,1-toRock/L.iceCrevasseMarginM);
  const snout=Math.max(0,1-c.s/L.iceSeracRunM);
  return Math.min(1,Math.max(steep,margin*0.8,snout));
}
// Whether row i of the ice is cracked open at segment k (0..1 of how deep), in a field of the given strength: broken
// lines of open cracks that the geometry dips into (the finer ones are the shader's).
function glacierCrevasse(seed,field,i,k){
  if(field<=0.05||landmarkRandom(seed,i*7+3)>=0.08+0.3*field)return 0;
  // a crack runs some way across and stops; one in a few is wide open
  const run=Math.floor(landmarkRandom(seed,i*13+5)*30);
  const open=Math.abs(k-run)<3+landmarkRandom(seed,i*17+9)*9;
  return open?0.5+0.5*landmarkRandom(seed,i*43+k):0;
}
// The colour of the ice at one vertex. t: up the tongue (0..1); depth: how deep the ice lies over the ground there;
// across: metres from the middle, of the side's reach `half`; cracked: 0..1; field: how crevassed (0..1).
function glacierTone(seed,i,k,c,t,depth,across,half,cracked,field){
  const L=LANDMARK_LOOK,noise=landmarkRandom(seed,i*31+k),patch=landmarkRandom(seed,Math.floor(i/3)*53+Math.floor(k/4));
  // firn up high, grey bare ice below, in dusty bands (ogives) down the lower tongue
  let color=mixColor(L.iceColor,L.iceSnow,Math.min(1,Math.max(0,(t-0.45)/0.35)));
  const band=Math.max(0,Math.sin((c.s+L.iceBowM*(1-Math.pow(across/Math.max(1,half),2)))/L.iceOgiveM*Math.PI*2));
  color=mixColor(color,L.iceBand,band*0.6*Math.max(0,1-t*1.6));
  // patches a little greyer or whiter, and thin lines of grit along the flow (the ice's foliation)
  color=mixColor(color,patch<0.5?L.iceBand:L.iceSnow,Math.abs(patch-0.5)*0.5);
  const grit=Math.pow(Math.max(0,Math.sin(across*0.21+seed%7+Math.sin(c.s*0.013)*2)),12);
  color=mixColor(color,L.iceDirtPale,grit*0.45*(1-t)+noise*0.06);
  // a stripe of rubble down each side of the middle, where two streams of ice have joined
  const medial=Math.abs(across-half*L.iceMedialAt*((seed&1)?1:-1))<L.iceMedialM*(0.7+0.6*noise);
  if(medial&&t<0.8)color=mixColor(color,mixColor(L.iceDirt,L.iceDirtPale,noise),0.85*Math.min(1,(0.8-t)*4));
  // thin ice at its edges is under rubble
  const dirty=Math.min(1,Math.max(0,1-(depth-1)/L.iceDirtyM));
  color=mixColor(color,mixColor(L.iceDirt,L.iceDirtPale,noise),dirty*0.9);
  // broken ice is a little whiter (fresh faces) and its open cracks grey-blue
  color=mixColor(color,L.iceSnow,field*0.18*(1-dirty));
  if(cracked)color=mixColor(color,L.iceCrack,0.3+0.35*cracked);
  return color;
}
/**
 * The glacier's surface: the valley filled with ice along the record's path, its surface a little crowned, banded
 * and cracked, broken into seracs toward the snout; dirty where it lies thin along the rock and in a stripe down its
 * middle; ending in a ragged cliff over the water. Where the valley's walls rise through it, its vertices lie inside
 * the ground, so the edge of the ice is where the terrain meets it. ground(x, z): the drawn ground in the landmark's
 * space. aux per vertex (4): metres across from the middle, metres up the tongue from the snout, how crevassed
 * (0..1), 1 on the calving face. The face's triangles come last, from index `frontFrom` of the indices on.
 */
function glacierSurface(landmark,ground){
  const L=LANDMARK_LOOK,surface=createSurface(false,4),sections=glacierShape(landmark,ground);
  const seed=landmarkSeed(landmark),N=L.iceAcross,length=sections[sections.length-1].s;
  let previousRow=-1;
  sections.forEach((c,i)=>{
    const row=surface.positions.length/3,t=c.s/Math.max(1,length);
    for(let k=0;k<=N;k++){
      const u=k/N*2-1,half=u<0?c.left:c.right,across=u*half;
      // the middle of every row runs ahead down the valley: the ice flows fastest there
      const bow=L.iceBowM*(1-u*u)*Math.min(1,c.s/40+0.3,(c.left+c.right)/150);
      let x=c.x+c.ax*across-c.tx*bow,z=c.z+c.az*across-c.tz*bow;
      if(i===0){const jag=landmarkRandom(seed,k*7+970)*L.iceFrontJagM*0.25;x-=c.tx*jag;z-=c.tz*jag;}
      const g=ground(x,z),edge=k===0||k===N;
      const walled=c.walled[u<0?0:1],toRock=Math.max(0,(walled?half-L.iceIntoWallM:half)-Math.abs(across));
      const field=edge?0:glacierCrevasseField(c,toRock),cracked=edge?0:glacierCrevasse(seed,field,i,k);
      let y=c.level+L.iceCrownM*(1-u*u)+(landmarkRandom(seed,i*31+k+500)-0.5)*1.2-cracked*L.iceCrevasseDepthM;
      // seracs: toward the snout the ice is broken into blocks that stand higher or lower than their neighbours
      const serac=Math.max(0,1-c.s/L.iceSeracRunM);
      if(serac>0&&!edge)y+=(landmarkRandom(seed,Math.floor(i/2)*97+Math.floor(k/2)+3000)-0.4)*L.iceSeracM*serac;
      if(i<2&&!edge)y+=landmarkRandom(seed,k*7+i+960)*L.iceLipM; // blocks about to calve stand up along the front
      // an open side ends in a wall of ice down into the ground; a walled one inside the rock
      if(edge)y=Math.min(y,g-(walled?0.5:L.iceEdgeTuckM));
      surfaceVertex(surface,x,y,z,glacierTone(seed,i,k,c,t,y-g,across,half,cracked,field),0,0,[across,c.s,field,0]);
    }
    if(previousRow>=0)surfaceStrip(surface,row,previousRow,N+1);
    previousRow=row;
  });
  surface.frontFrom=surface.indices.length;
  addGlacierFront(surface,sections[0],seed);
  return surface;
}
// The ice cliff at the snout: from the first cross-section's ragged edge down into the water in steps, overhanging
// where it is about to calve. Mostly a grey-white wall, streaked and layered with grit; grey-blue where a block has
// fallen lately, darker where the sea washes it. It has vertices of its own (the view shades it flat, the top smooth).
function addGlacierFront(surface,c,seed){
  const L=LANDMARK_LOOK,N=L.iceAcross,rows=[];
  // how far each step juts out (of iceFrontJagM), and how far down it is (of the front's height)
  const steps=[{down:0,out:0},{down:0.1,out:0.15},{down:0.32,out:0.45},{down:0.55,out:0.3},{down:0.8,out:0.55},{down:0.93,out:0.4},{down:1,out:0.2}];
  steps.forEach((step,r)=>{
    rows.push(surface.positions.length/3);
    for(let k=0;k<=N;k++){
      // each column juts out by its own amount all the way down (pillars of ice), a little more or less at each step
      const pillar=landmarkRandom(seed,Math.floor(k/2)*7+970),out=r?L.iceFrontJagM*(0.3*pillar+step.out*0.25*landmarkRandom(seed,k*7+r*131+975)):0;
      const i=k*3,top=surface.positions[i+1];
      const column=landmarkRandom(seed,Math.floor(k/3)+980),layer=landmarkRandom(seed,r*53+Math.floor(k/7)*11+990),noise=landmarkRandom(seed,k*11+r*7+995);
      let color=mixColor(L.iceFace,L.iceSnow,noise*0.4);
      if(column<0.22)color=mixColor(color,L.iceBlue,0.55+0.3*noise); // a fresh scar
      else if(column<0.3)color=mixColor(color,L.iceDeep,0.3);
      if(layer>0.7&&step.down>0.05&&step.down<0.85)color=mixColor(color,L.iceDirtPale,0.4); // a band of grit
      if(step.down>0.9)color=mixColor(color,L.iceDeep,0.55); // wet where the sea washes it
      surfaceVertex(surface,surface.positions[i]-c.tx*out,top+(-2.5-top)*step.down,surface.positions[i+2]-c.tz*out,color,0,0,[0,0,0,1]);
    }
  });
  for(let r=0;r+1<rows.length;r++)surfaceStrip(surface,rows[r],rows[r+1],N+1);
}
// Turns every triangle of a surface from index `from` on to face up (for ground draped either way round).
function faceSurfaceUp(surface,from){
  const p=surface.positions,ix=surface.indices;
  for(let i=from;i<ix.length;i+=3){
    const a=ix[i]*3,b=ix[i+1]*3,c=ix[i+2]*3;
    const ny=(p[b+2]-p[a+2])*(p[c]-p[a])-(p[b]-p[a])*(p[c+2]-p[a+2]);
    if(ny<0){const keep=ix[i+1];ix[i+1]=ix[i+2];ix[i+2]=keep;}
  }
}
/**
 * The rubble along the glacier's sides, draped on the ground: a band of grey stones and grit (the lateral moraine)
 * from under the ice out over the valley wall, dark at the ice, paler and ragged at its outer edge.
 */
function glacierRubbleSurface(landmark,ground){
  const L=LANDMARK_LOOK,surface=createSurface(false),sections=glacierShape(landmark,ground),seed=landmarkSeed(landmark);
  // the last step greened and sunk into the ground: the grass taking the scree back, so it has no cut edge
  const steps=[{d:-8,tone:L.rubbleDark,lift:0.3},{d:3,tone:L.rubbleDark,lift:1.4},{d:0.45,tone:L.rubble,lift:0.9},
    {d:0.8,tone:L.rubblePale,lift:0.3},{d:1,tone:L.rubbleGrass,lift:-0.5}];
  for(const side of [-1,1]){
    let previousRow=-1;
    sections.forEach((c,i)=>{
      const reach=(side<0?c.left:c.right)-(c.walled[side<0?0:1]?L.iceIntoWallM:0),row=surface.positions.length/3;
      const wide=L.iceRubbleM*(0.8+0.3*Math.sin(c.s/37+side*2+seed%5)+0.35*landmarkRandom(seed,i*3+side+700))*Math.min(1,c.s/30+0.2);
      steps.forEach((step,k)=>{
        // the outer edge ragged: lobes of scree spilling out, gaps where the slope is clean
        const ragged=k>=3?0.8+0.3*Math.sin(c.s/23+side*4+seed%7)+0.2*Math.sin(c.s/9.5+side)+0.15*landmarkRandom(seed,i*7+side*3+900):1;
        const d=reach+(k<2?step.d:3+wide*step.d*ragged),x=c.x+c.ax*side*d,z=c.z+c.az*side*d;
        surfaceVertex(surface,x,Math.max(ground(x,z),0.2)+step.lift,z,mixColor(step.tone,L.rubblePale,landmarkRandom(seed,i*17+k+side*5)*0.4));
      });
      if(previousRow>=0)surfaceStrip(surface,row,previousRow,steps.length);
      previousRow=row;
    });
  }
  faceSurfaceUp(surface,0);
  return surface;
}

/* ---- icebergs ---- */
// The glacier's loose ice: the icebergs adrift off the snout and the brash, small pieces fallen from the front,
// crowded at its foot. [{ x, z, r, height, slab (a flat-topped tabular piece), solid }] in the landmark's space.
function icebergPieces(landmark){
  const L=LANDMARK_LOOK,seed=landmarkSeed(landmark),pieces=[];
  (landmark.bergs||[]).forEach((berg,i)=>{
    const slab=landmarkRandom(seed,i+60)<0.35;
    pieces.push({x:berg.x-landmark.x,z:berg.z-landmark.z,r:berg.r,height:berg.r*(slab?0.35:0.7+0.9*landmarkRandom(seed,i+70)),slab,solid:true});
  });
  const path=landmark.path,fx=path[0].x-landmark.x,fz=path[0].z-landmark.z;
  const out=Math.atan2(path[0].z-path[1].z,path[0].x-path[1].x),spread=Math.max(40,path[0].w*2.5);
  for(let i=0;i<L.iceBrash;i++){
    const along=(landmarkRandom(seed,i+150)-0.5)*spread*2,off=4+50*Math.pow(landmarkRandom(seed,i+160),1.6);
    const r=0.7+2*Math.pow(landmarkRandom(seed,i+170),2);
    pieces.push({x:fx+Math.cos(out)*off-Math.sin(out)*along,z:fz+Math.sin(out)*off+Math.cos(out)*along,r,
      height:0.25+r*0.35*landmarkRandom(seed,i+180),slab:true,solid:false});
  }
  return pieces;
}
// The icebergs as a structure layout: a solid post for each (the brash is not solid).
function layoutIcebergs(landmark){
  const layout=createStructureLayout();
  for(const p of icebergPieces(landmark)){
    if(p.solid)layout.solids.push({kind:'post',x:p.x,z:p.z,y0:-1.5,y1:p.height*0.7,r:p.r*0.9});
  }
  return layout;
}
// One piece of floating ice as rings of ragged faces: a broad grey-blue foot under the water, a notch the waves
// wear at the waterline, dirty white above, its top broken (a leaning peak on a block, a tilted top on a slab).
function addIcePiece(surface,piece,seed,tag){
  const L=LANDMARK_LOOK,sides=piece.slab?9:8+tag%3,h=piece.height,rnd=k=>landmarkRandom(seed,tag*61+k);
  // the notch at the waterline is no higher than a low piece's top allows
  const rings=piece.slab?[[-1.6,1.04],[Math.min(0.12,h*0.15),0.95],[Math.min(0.45,h*0.5),1],[h*0.85,0.97],[h,0.86]]
    :[[-1.8,1.06],[Math.min(0.15,h*0.1),0.94],[Math.min(0.55,h*0.3),1],[h*0.45,0.86],[h*0.78,0.52]];
  const tones=[L.bergUnder,L.bergLine,L.bergWhite,L.bergWhite,L.bergTop];
  const reach=[];
  for(let i=0;i<sides;i++)reach.push(0.6+0.6*rnd(i));
  const leanX=(rnd(40)-0.5)*piece.r*0.5,leanZ=(rnd(41)-0.5)*piece.r*0.5;
  let previousRow=-1;
  rings.forEach(([y,r],k)=>{
    const row=surface.positions.length/3,up=Math.max(0,y)/Math.max(0.5,h);
    for(let i=0;i<=sides;i++){
      const a=(i%sides+0.3*rnd(i%sides+10))/sides*Math.PI*2,rr=piece.r*r*reach[i%sides]*(0.92+0.16*rnd(k*13+i%sides+20));
      const yy=y+(k>=3?(rnd(k*17+i%sides+50)-0.5)*h*(piece.slab?0.18:0.35):0);
      const tone=k===2&&rnd(k*5+i%sides+70)<0.25?mixColor(tones[k],L.bergGrit,0.5):tones[k];
      surfaceVertex(surface,piece.x+Math.cos(a)*rr+leanX*up,yy,piece.z+Math.sin(a)*rr+leanZ*up,tone,0,0,[0,0,0,0]);
    }
    if(previousRow>=0)surfaceStrip(surface,previousRow,row,sides+1);
    previousRow=row;
  });
  const top=rings[rings.length-1][0]+(piece.slab?0.1:h*0.22);
  const centre=surfaceVertex(surface,piece.x+leanX*1.2+(rnd(90)-0.5)*piece.r*0.3,top,piece.z+leanZ*1.2+(rnd(91)-0.5)*piece.r*0.3,L.bergTop,0,0,[0,0,0,0]);
  for(let i=0;i<sides;i++)surface.indices.push(centre,previousRow+i+1,previousRow+i);
}
/** The loose ice as a surface for the ice's material (aux as glacierSurface's, all nought: grain and bump only). */
function icebergSurface(landmark){
  const surface=createSurface(false,4),seed=landmarkSeed(landmark);
  icebergPieces(landmark).forEach((piece,i)=>addIcePiece(surface,piece,seed,i+1));
  return surface;
}

/* ---- waterfall ---- */
// The ground in a landmark's space, never below the water's deepest the fall needs (it ends just under the surface).
function fallGround(ground,x,z){
  return Math.max(ground(x,z),-3);
}
/**
 * The top of the fall: walking inland from the record's lip, where the ground stops climbing steeply (the record's
 * lip is where the cliff first reaches the drop it was looked for, not always its top). { run, y }: how far inland
 * of the record's x, z and how high.
 */
function waterfallCrest(landmark,ground){
  const L=LANDMARK_LOOK,at=run=>Math.max(ground(-landmark.dirX*run,-landmark.dirZ*run),0);
  let run=landmark.runM,y=at(run);
  for(let next=run+4;next<=landmark.runM+L.fallCrestMaxM;next+=4){
    if(at(next+8)-y<L.fallCrestSlope*12)break; // looks a little ahead: a small bench is not the top
    run=next;y=Math.max(y,at(next));
  }
  return {run,y};
}
/**
 * The stream that feeds the fall: from the top up the way the ground rises most, turning a little at a time and
 * never far from straight up the cliff, until the ground stops rising or it has run fallStreamMaxM.
 * [{ x, z, y }] from the top (first) up to its source (last).
 */
function waterfallStream(landmark,ground,crest){
  const L=LANDMARK_LOOK,step=L.fallStreamRowM,straight=Math.atan2(-landmark.dirZ,-landmark.dirX);
  let x=-landmark.dirX*crest.run,z=-landmark.dirZ*crest.run,heading=straight,y=ground(x,z);
  const points=[{x,z,y}];
  for(let run=step;run<=L.fallStreamMaxM;run+=step){
    let best=null;
    for(const turn of [-1,-0.5,0,0.5,1]){
      const a=heading+turn*L.fallStreamTurn;
      if(Math.abs(Math.atan2(Math.sin(a-straight),Math.cos(a-straight)))>L.fallStreamStray)continue;
      const h=ground(x+Math.cos(a)*step,z+Math.sin(a)*step);
      if(!best||h>best.h)best={a,h};
    }
    if(!best||best.h<y+0.4)break;
    heading=best.a;x+=Math.cos(heading)*step;z+=Math.sin(heading)*step;y=best.h;
    points.push({x,z,y});
  }
  return points;
}
/** The ledges the water cascades over: steps in the cliff spread up its height. [{ run, high, length }]. */
function waterfallLedges(crest,seed){
  const L=LANDMARK_LOOK,ledges=[];
  for(let i=0;i<L.fallLedges;i++){
    const share=(i+0.3+0.4*landmarkRandom(seed,i+1200))/L.fallLedges;
    const pick=(range,k)=>range[0]+(range[1]-range[0])*landmarkRandom(seed,i*5+k);
    ledges.push({run:crest.run*(0.1+0.75*share),high:pick(L.fallLedgeHighM,1210),length:pick(L.fallLedgeRunM,1220)});
  }
  return ledges;
}
/** How far the rock stands out of the ground at `run` inland: up to a ledge's height at its edge, tapering up the
 *  cliff behind it, and a short wall straight down below it. */
function waterfallLedgeLift(ledges,run){
  let lift=0;
  for(const ledge of ledges){
    const behind=run-ledge.run;
    lift=Math.max(lift,ledge.high*Math.max(0,behind>=0?1-behind/ledge.length:1+behind/2.5));
  }
  return lift;
}
/**
 * The water's way down, as cross-sections from the stream's source to just under the fjord's surface:
 * [{ x, z (its middle), ax, az (across it, unit), half (the water's half width), lift (the ledges' rock over the
 * ground), stream (true above the fall's top) }]. Also { crest, stream (points), ledges }.
 */
function waterfallSections(landmark,ground){
  const L=LANDMARK_LOOK,dx=landmark.dirX,dz=landmark.dirZ,seed=landmarkSeed(landmark);
  const crest=waterfallCrest(landmark,ground),stream=waterfallStream(landmark,ground,crest),ledges=waterfallLedges(crest,seed);
  const sections=[];
  for(let i=stream.length-1;i>0;i--){
    const p=stream[i],q=stream[i-1],length=Math.hypot(q.x-p.x,q.z-p.z)||1,fx=(q.x-p.x)/length,fz=(q.z-p.z)/length;
    const fromSource=(stream.length-1-i)*L.fallStreamRowM;
    sections.push({x:p.x,z:p.z,ax:-fz,az:fx,half:L.fallStreamWideM/2*Math.min(1,0.2+fromSource/50),lift:0,stream:true});
  }
  const wobble=landmarkRandom(seed,1300)*6.28;
  for(let run=crest.run;run>-L.fallRowM;run-=L.fallRowM){
    const share=Math.max(0,Math.min(1,1-run/crest.run)),wander=L.fallWanderM*Math.sin(run*0.045+wobble)*share;
    // wider where it spreads over the rock, narrower where the cliff gathers it
    const swell=1+0.28*Math.sin(run*0.037+wobble)+0.16*Math.sin(run*0.093+wobble*3);
    const half=landmark.widthM/2*(L.fallTopWide+(L.fallFootWide-L.fallTopWide)*Math.pow(share,0.8))*(share>0.9?1:swell);
    sections.push({x:-dx*run-dz*wander,z:-dz*run+dx*wander,ax:-dz,az:dx,half,lift:waterfallLedgeLift(ledges,run),stream:false});
  }
  return {sections,crest,stream,ledges};
}
// How much of the ledges' lift reaches a point `share` of the wet rock's half width out from the middle.
function fallLiftAcross(share){
  return 1-Math.min(1,Math.max(0,(share-0.45)/0.4));
}
/**
 * Where the water runs at each cross-section, the middle first: on the rock (its lift over it) or in the air, in
 * an arc off the last edge it left (going the way it ran onto the edge, at most fallLeaveMs fast), until it meets the
 * rock again. Adds to every section: rock (the rock's top under the middle), y (the water's), free (0..1: how far it
 * hangs off the rock), drop (metres below the top; negative up the stream), tau (seconds the water takes from the
 * source to here).
 */
function waterfallFlow(sections,ground,crest){
  const L=LANDMARK_LOOK,g=9.81;
  let edge=null,tau=0,previous=null;
  for(const c of sections){
    c.rock=fallGround(ground,c.x,c.z)+c.lift;
    const onRock=c.rock+L.fallLiftM;
    let y=onRock;
    if(!c.stream&&edge){
      const t=Math.hypot(c.x-edge.x,c.z-edge.z)/edge.vh;
      y=Math.max(onRock,edge.y+edge.vy*t-g/2*t*t);
    }
    c.free=c.stream?0:Math.min(1,Math.max(0,(y-onRock)/3));
    c.y=y;
    c.drop=crest.y+L.fallLiftM-y;
    const speed=c.stream?L.fallStreamMs:Math.min(L.fallMaxSpeedMs,Math.sqrt(L.fallLeaveMs*L.fallLeaveMs+2*g*Math.max(0,c.drop)*(c.free>0.5?1:L.fallSlideShare)));
    if(previous){
      const run=Math.hypot(c.x-previous.x,c.z-previous.z)||1,fall=previous.y-y,length=Math.hypot(run,fall);
      tau+=length/((speed+previous.speed)/2);
      // on the rock: this is the edge the water leaves next, going the way it came, braked to fallLeaveMs at most
      if(y<=onRock+0.01){
        const leave=Math.max(L.fallStreamMs,Math.min(speed,L.fallLeaveMs));
        edge={x:c.x,z:c.z,y,vh:leave*run/length,vy:-leave*fall/length};
      }
    }
    c.speed=speed;c.tau=tau;previous=c;
  }
  // the last cross-section is just under the fjord's surface
  const last=sections[sections.length-1];
  last.y=Math.min(last.y,-0.6);
  return sections;
}
// The water: a ribbon of `across` + 1 vertices a cross-section, a little crowned, over the rock or in the air.
function addFallWater(surface,sections,ground){
  const L=LANDMARK_LOOK,across=6;
  let previousRow=-1;
  for(const c of sections){
    const row=surface.positions.length/3,foot=Math.min(1,Math.max(0,1-c.y/L.fallFootM));
    const band=c.half*L.fallRockWide+L.fallRockExtraM*0.5;
    for(let k=0;k<=across;k++){
      const u=k/across*2-1,a=u*c.half,x=c.x+c.ax*a,z=c.z+c.az*a;
      const rock=fallGround(ground,x,z)+c.lift*fallLiftAcross(Math.abs(a)/band);
      const y=Math.max(c.y+0.3*(1-u*u),rock+L.fallLiftM*(0.6+0.4*(1-u*u)));
      surfaceVertex(surface,x,y,z,[1,1,1],a,c.tau,[u,c.drop,c.free,foot]);
    }
    if(previousRow>=0)surfaceStrip(surface,row,previousRow,across+1);
    previousRow=row;
  }
}
// The colour of a ledge's rock (on the boulders' texture) at `share` of its half width out from its middle: dark and
// wet by the water, a little mossy toward its sides, as wet as the terrain the view darkens about the fall.
function fallRockTone(seed,i,k,share){
  const L=LANDMARK_LOOK,noise=landmarkRandom(seed,i*29+k+1400);
  return mixColor(L.fallWet,L.fallMoss,Math.max(0,Math.min(1,(share-0.6)/0.4))*0.35*noise);
}
// The ledges' rock: where the cliff steps out under the water, a band draped on the ground and standing out of it
// by the ledge's lift, its edges sunk into the ground; a patch for each ledge, from a few rows above it to its foot.
// (The rock about the rest of the fall is the terrain's own, darkened by the view: js/core/terrain-material.js.)
function addFallRock(rock,sections,ground,seed){
  const L=LANDMARK_LOOK,across=10,pad=2;
  const near=sections.map((c,i)=>!c.stream&&sections.slice(Math.max(0,i-pad),i+pad+1).some(o=>o.lift>0));
  let previousRow=-1;
  sections.forEach((c,i)=>{
    if(!near[i]){previousRow=-1;return;}
    // a lens, not a slab: narrow where the patch starts and ends, its first and last rows under the ground
    const ends=!near[i-1]||!near[i+1],taper=near[i-2]&&near[i+2]?1:0.6;
    const row=rock.positions.length/3,band=(c.half*L.fallRockWide+L.fallRockExtraM*0.5)*taper*(0.8+0.4*landmarkRandom(seed,i+1450));
    for(let k=0;k<=across;k++){
      const u=k/across*2-1,a=u*band,x=c.x+c.ax*a,z=c.z+c.az*a,edge=ends||k===0||k===across;
      const y=fallGround(ground,x,z)+(edge?-1-landmarkRandom(seed,i*3+k+1500):c.lift*fallLiftAcross(Math.abs(u))+0.15);
      surfaceVertex(rock,x,y,z,fallRockTone(seed,i,k,Math.abs(u)));
    }
    if(previousRow>=0)surfaceStrip(rock,row,previousRow,across+1);
    previousRow=row;
  });
}
// Where the stream starts: a patch of old snow draped on the ground (high up), or a dark bog. Null if the top of the
// fall has no stream above it and is too low for snow.
function fallSourceSurface(point,heading,ground,seed){
  const L=LANDMARK_LOOK,snow=point.y>=L.fallSnowFromM,R=snow?L.fallSnowM:L.fallSnowM*0.5,N=16;
  const surface=createSurface(false),fx=Math.cos(heading),fz=Math.sin(heading);
  // the patch lies mostly up the hill of the source, longer along the stream than across
  const cx=point.x+fx*R*0.5,cz=point.z+fz*R*0.5;
  const tones=snow?[L.fallSnow,L.fallSnow,L.fallSnowDirt]:[L.fallBog,L.fallBog,L.fallBog];
  const centre=surfaceVertex(surface,cx,ground(cx,cz)+0.5,cz,tones[0]);
  let previous=-1;
  [{share:0.55,lift:0.45},{share:0.9,lift:0.3},{share:1.1,lift:-0.8}].forEach((ring,r)=>{
    const row=surface.positions.length/3;
    for(let i=0;i<=N;i++){
      const a=(i%N)/N*Math.PI*2,wobble=1+0.25*(landmarkRandom(seed,(i%N)*3+r+1600)-0.5)+0.15*Math.sin(a*3+seed);
      const along=Math.cos(a)*R*1.3*ring.share*wobble,side=Math.sin(a)*R*0.8*ring.share*wobble;
      const x=cx+fx*along-fz*side,z=cz+fz*along+fx*side;
      surfaceVertex(surface,x,ground(x,z)+ring.lift,z,tones[r]);
    }
    if(previous<0){for(let i=0;i<N;i++)surface.indices.push(centre,row+i+1,row+i);}
    else surfaceStrip(surface,row,previous,N+1);
    previous=row;
  });
  faceSurfaceUp(surface,0);
  return surface;
}
/**
 * The waterfall: the stream from its source over the top of the cliff and the fall down it to the fjord, a ribbon
 * a little over the rock or out in the air where the water leaves an edge or a ledge; the wet rock about it; the
 * patch of snow (or bog) the stream starts from. In the landmark's space (origin: where it meets the water).
 * Returns { surface (the water: uvs = metres across, seconds the water has run; aux (4) = across -1..1, metres
 * below the top, falling free 0..1, churned at the foot 0..1), rock (surface), source (surface), foot, lip
 * ({ x, y, z }: where it meets the water, the top of the fall), splashes ([{ x, y, z }]: where it lands off a
 * ledge), streamM (how long the stream is), path ([{ x, y, z }]: down the middle of the fall, every few rows) }.
 */
function waterfallSurface(landmark,ground){
  const seed=landmarkSeed(landmark),made=waterfallSections(landmark,ground);
  const sections=waterfallFlow(made.sections,ground,made.crest);
  const surface=createSurface(true,4),rock=createSurface(false);
  addFallWater(surface,sections,ground);
  addFallRock(rock,sections,ground,seed);
  const source=made.stream[made.stream.length-1],up=made.stream.length>1?made.stream[made.stream.length-2]:null;
  const heading=up?Math.atan2(source.z-up.z,source.x-up.x):Math.atan2(-landmark.dirZ,-landmark.dirX);
  const top=sections.find(c=>!c.stream),last=sections[sections.length-1];
  return {surface,rock,source:fallSourceSurface(source,heading,ground,seed),
    foot:{x:last.x+landmark.dirX*2,y:0.5,z:last.z+landmark.dirZ*2},lip:{x:top.x,y:top.y,z:top.z},
    splashes:fallSplashes(sections),streamM:(made.stream.length-1)*LANDMARK_LOOK.fallStreamRowM,
    path:sections.filter((c,i)=>!c.stream&&i%3===0).map(c=>({x:c.x,y:c.y,z:c.z}))};
}
// Where the water lands after falling free a good way (off the top or a ledge): [{ x, y, z }], at most four.
function fallSplashes(sections){
  const splashes=[];
  let hung=0;
  for(const c of sections){
    if(c.stream)continue;
    if(c.free>0.5)hung+=1;
    else{
      if(hung>=2&&c.y>8&&splashes.length<4)splashes.push({x:c.x,y:c.y,z:c.z});
      hung=0;
    }
  }
  return splashes;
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
