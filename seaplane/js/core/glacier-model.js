'use strict';
/* js/core/glacier-model.js: the fine ice of a glacier as plain numbers, pure logic (no DOM, no THREE, no sim;
   unit-tested in Node). The glacier itself is a layer of ice on the terrain (js/core/ice-field-model.js: the chunk's
   own mesh carries it, lit and textured by the terrain's shader); this file builds what a chunk's grid is too
   coarse for, from the same ice field, for the chunks near the camera:
   - the snout: the lowest stretch of the tongue (the field's capM), its top broken into seracs with real crevasses
     between them, joined to the chunk's ice at its upper end (it rises out of it; there is no edge);
   - the calving front: a cliff of ice over the water, fluted, fractured into small facets, with bays where blocks
     have calved, clefts, overhangs and a notch the sea wears at the waterline;
   - the lateral moraines: ridges of rubble on the ground along the ice;
   - the loose ice: angular bergs and brash off the front.
   Needs js/core/landmark-model.js (surfaces, landmarkRandom) and js/core/structure-model.js (the bergs' solids).
   The snout and the loose ice are thousands of vertices, so they are worked out in the chunk worker
   (glacierIceData; js/core/chunks.js gives the worker glacierIceSource()): a function added here that they call
   has to be added to that list.

   Space: the landmark's own (origin at the record's x, z, sea level, the world's axes).
   Per vertex, `aux` (8 numbers) is what js/core/ice-shader.js reads: ice (how much ice: 1; old snow, 0..1; how
   broken, for the crevasses the shader draws; rubble, 0..1) and flow (metres up the flow line; metres off it; how
   shut in, 0 open .. 1 the bottom of a crevasse; how fresh the face, 0 the weathered top .. 1 newly broken blue
   ice). */

const GLACIER_LOOK={
  sectionM:6,             // between the cross-sections the snout's width is measured at
  across:104,             // columns across the snout
  rowGapM:2.4,            // rows of vertices are at most this far apart
  marginLeastM:0.6,       // the snout's edge: where the ice is this thin
  widenRate:1.2,          // metres its half width may change per metre along it
  bowM:10,                // the middle of a band runs this far ahead of its margins (the ice flows fastest there)
  tuckM:3,                // its outer edge lies this far under the ground
  /* crevasses and seracs */
  crevasseGapM:[7,16],    // from one crevasse to the next: where the ice is most broken .. least
  crevasseWideM:[1.8,4.6],
  crevasseDeepM:[6,15],
  crevasseEndM:26,        // none within this of where the chunk's own ice takes over
  seracM:5.5,             // the chaos of blocks between them stands up to this much higher or lower
  seracGrainM:[11,4.5,3], // its ridges and blocks are about this far apart: across the flow, along it; the small ones
  shatterM:0.9,           // every vertex a little higher or lower: small facets
  swellM:1.4,             // long swells of the surface
  joinLiftM:0.5,          // over the chunk's own ice the snout's upper end lies this far above it...
  joinDiveM:3,            // ...and its last row this far under it
  /* the calving front: a ragged mass of towers of many sizes, no two alike */
  frontRows:30,           // down the cliff
  frontColumns:2,         // columns of the cliff per column of the top
  frontUnderM:3.5,        // the cliff goes this far under the water
  frontBayM:[9,20],       // how deep a bay is where a block has calved
  frontTowerWideM:[2.2,34], // a tower is this wide: most of them narrow, a few massive
  frontJagM:11,           // how far a tower stands out of the line of the front, or back from it
  frontSkewM:5,           // one side of a tower stands this much further out than the other
  frontCornerM:[[11,5],[4,2.2]], // the line of the front has corners about this far apart, this far out or back
  frontCleftM:15,         // a cleft between two towers reaches up to this far back and down (most of them much less)
  frontTowerM:13,         // the towers stand up to this much higher or lower than each other
  frontFacets:[[13,7,0.5],[5.2,3.2,-0.75],[2.1,1.1,1.25]], // the face is broken into flat facets, in layers:
                          // about this far apart, standing this far out, the layer turned this much (radians) from
                          // upright, each its own way: no edge of them runs level along the cliff
  frontShatterM:0.2,      // every vertex this far out or back
  frontSpireM:[4.2,9,6],  // the pinnacles along the cliff's top: about this far apart, this much higher, the gaps this deep
  frontLeanM:6,           // a tower's foot stands this far out or back from its top...
  frontSideM:5,           // ...and this far to one side: it leans
  frontOverM:3.5,         // under an overhanging top the face steps this far back
  frontNotchM:2.6,        // the sea's notch at the waterline
  frontHollowM:[4,3,3.2], // how shut in a point of the face is: how far it lies back from the face about it (within
                          // this many columns and rows), 1 at this many metres
  frontFreshM:[5,13],     // newly broken ice shows up to this high over the water (it varies along the front)
  topDirt:0.62,           // rubble on the snout's top, in patches, most of it near the front: this much at most
  /* debris */
  moraineM:[1.2,4],       // the lateral moraine: a ridge of rubble on the ground along the ice, this high
  moraineWideM:10,
  moraineStepM:12,
  moraineShare:0.62,      // along this share of the tongue from the snout up
  /* the ground about the ice (the terrain's shader) */
  trimHighM:85,           // bare rock up to this far above the ice's surface...
  trimOutM:125,           // ...and this far out from its edge
  /* loose ice */
  brash:3200,             // small pieces off the front (drawn as instances of one piece: icebergBrash)...
  brashReachM:190,        // ...packed thick at its foot, thinning out to this far
  brashM:[0.45,3.4],      // their size
  growlers:16,            // middling bergs among them, solid...
  growlerM:[4,10],        // ...this big
  fallen:70,              // blocks fallen from the cliff, aground at its foot...
  fallenM:[1.8,6.5],      // ...this big
};

const clamp01=v=>Math.min(1,Math.max(0,v));
const smoothStep01=(a,b,v)=>{const t=clamp01((v-a)/(b-a));return t*t*(3-2*t);};
// Smooth noise in 0..1 over a plane (value noise on a lattice of landmarkRandom).
function landmarkNoise(seed,x,z){
  const xi=Math.floor(x),zi=Math.floor(z),fx=x-xi,fz=z-zi,u=fx*fx*(3-2*fx),v=fz*fz*(3-2*fz);
  const at=(i,j)=>landmarkRandom(seed,(Math.imul(i,374761393)^Math.imul(j,668265263))&0xfffff);
  const a=at(xi,zi),b=at(xi+1,zi),c=at(xi,zi+1),d=at(xi+1,zi+1);
  return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v;
}
// The same folded into sharp ridges: 0 in the valleys .. 1 on a crest.
function ridgedNoise(seed,x,z){
  return 1-Math.abs(landmarkNoise(seed,x,z)*2-1);
}
// A face broken into flat facets that meet in sharp edges, as ice and rock break: the highest of a scatter of
// planes, each tilted its own way (one to a cell of a unit grid). About 0..1.
function facetNoise(seed,u,v){
  const iu=Math.floor(u),iv=Math.floor(v);
  let best=-9;
  for(let dv=-1;dv<=1;dv++)for(let du=-1;du<=1;du++){
    const cu=iu+du,cv=iv+dv,k=((Math.imul(cu,73856093)^Math.imul(cv,19349663))&0xffff)*8;
    const x=u-(cu+0.2+0.6*landmarkRandom(seed,k)),y=v-(cv+0.2+0.6*landmarkRandom(seed,k+1));
    const far=Math.max(0,Math.hypot(x,y)-0.45);
    best=Math.max(best,landmarkRandom(seed,k+2)+(landmarkRandom(seed,k+3)-0.5)*1.5*x+(landmarkRandom(seed,k+4)-0.5)*1.5*y-2.2*far*far);
  }
  return best;
}
// A moving average of values over `half` neighbours each way.
function smoothValues(values,half){
  return values.map((_,i)=>{
    let sum=0,count=0;
    for(let j=Math.max(0,i-half);j<=Math.min(values.length-1,i+half);j++){sum+=values[j];count++;}
    return sum/count;
  });
}

/* ---- the snout's shape ---- */
// Half widths that change gradually along the tongue and never fold over on the inside of a bend.
function tameHalfWidths(sections,key,side){
  const L=GLACIER_LOOK;
  for(let pass=0;pass<2;pass++)for(let i=0;i<sections.length;i++){
    const c=sections[i];
    for(const j of [i-1,i+1]){
      const o=sections[j];
      if(!o)continue;
      c[key]=Math.min(c[key],o[key]+L.sectionM*L.widenRate);
      const behind=()=>(j-i)*((c.x+c.ax*side*c[key]-o.x)*o.tx+(c.z+c.az*side*c[key]-o.z)*o.tz);
      while(c[key]>8&&behind()>-L.sectionM*0.5)c[key]-=2;
    }
  }
}
/**
 * The snout's cross-sections from the front up to the field's capM, every sectionM: [{ x, z (on the flow line,
 * world), ax, az, tx, tz, s, left, right (how far the ice reaches each way) }].
 */
function glacierSnoutSections(field){
  const L=GLACIER_LOOK,sections=[];
  for(let s=0;s<=field.rule.capM+L.sectionM*0.5;s+=L.sectionM)sections.push(field.sectionAt(s));
  for(const [key,side] of [['left',-1],['right',1]]){
    const reach=sections.map(c=>Math.max(6,field.halfWidthAt(c,side,L.marginLeastM)+1.5));
    smoothValues(reach,1).forEach((d,i)=>{sections[i][key]=d;});
    tameHalfWidths(sections,key,side);
  }
  return sections;
}
// The cross-section at any distance s up the snout (between two of glacierSnoutSections').
function glacierSectionAt(sections,s){
  const L=GLACIER_LOOK,f=Math.min(sections.length-1.001,Math.max(0,s/L.sectionM)),i=Math.floor(f),t=f-i;
  const a=sections[i],b=sections[i+1],mix=k=>a[k]+(b[k]-a[k])*t;
  return {x:mix('x'),z:mix('z'),ax:mix('ax'),az:mix('az'),tx:mix('tx'),tz:mix('tz'),s,left:mix('left'),right:mix('right')};
}
/**
 * The crevasses: slots across the flow, each running some way across the tongue and stopping.
 * [{ s, wide, deep, spans: [[from, to]] (where it is open, across, -1..1) }] from the front up to `toS`.
 */
function glacierCrevasses(seed,toS){
  const L=GLACIER_LOOK,list=[];
  let s=12+5*landmarkRandom(seed,2000);
  for(let i=0;s<toS;i++){
    const broken=clamp01(1.15-s/toS*0.6),rnd=k=>landmarkRandom(seed,2100+i*7+k);
    // one to three stretches of it are open, each a sixth to a half of the way across: slits, en echelon, not stripes
    const spans=[];
    for(let k=0;k<1+Math.floor(rnd(5)*2.6);k++){
      const middle=(rnd(6+k*5)*1.9-0.95),span=0.1+0.24*rnd(1+k*3)*(0.6+0.4*broken);
      spans.push([Math.max(-0.95,middle-span),Math.min(0.95,middle+span)]);
    }
    const fade=1-smoothStep01(toS-30,toS,s);
    list.push({s,wide:L.crevasseWideM[0]+(L.crevasseWideM[1]-L.crevasseWideM[0])*rnd(2)*broken,
      deep:(L.crevasseDeepM[0]+(L.crevasseDeepM[1]-L.crevasseDeepM[0])*rnd(3))*fade,spans});
    s+=(L.crevasseGapM[1]+(L.crevasseGapM[0]-L.crevasseGapM[1])*broken)*(0.7+0.6*rnd(4));
  }
  return list;
}
/**
 * The rows of vertices up the snout: [{ s, crevasse (the crevasse whose bottom it is, or null), n }]. Every
 * crevasse gets a row for each lip and one for its bottom, so it is a real slot; between them rows at most gapM apart.
 */
function glacierRows(crevasses,length,gapM){
  const rows=[{s:0,crevasse:null}];
  const fill=to=>{
    const from=rows[rows.length-1].s,count=Math.max(1,Math.ceil((to-from)/gapM));
    for(let k=1;k<count;k++)rows.push({s:from+(to-from)*k/count,crevasse:null});
  };
  for(const c of crevasses){
    fill(c.s-c.wide/2);
    rows.push({s:c.s-c.wide/2,crevasse:null},{s:c.s,crevasse:c},{s:c.s+c.wide/2,crevasse:null});
  }
  fill(length);
  rows.push({s:length,crevasse:null});
  rows.forEach((row,i)=>{row.n=i;});
  return rows;
}
// How open a crevasse is at u across the tongue (-1..1): 1 along its middle, pinching out toward its ends.
function crevasseOpen(c,u){
  let open=0;
  for(const [from,to] of c.spans)open=Math.max(open,smoothStep01(from,from+0.06,u)*(1-smoothStep01(to-0.06,to,u)));
  return open;
}

/* ---- the calving front in plan ---- */
/**
 * How far back up the tongue the front stands at each column, and how it is broken up: { back: [metres], cleft:
 * [0..1: a cleft here, and how deep], tower: [which tower a column belongs to] } for columns 0..N (colM apart).
 * Bays where blocks have calved; towers of every width between clefts at uneven spacing, each standing out or
 * back and skewed; corners at two smaller scales.
 */
function glacierFrontLine(seed,N,colM){
  const L=GLACIER_LOOK,back=new Array(N+1).fill(0),cleft=new Array(N+1).fill(0),tower=new Array(N+1).fill(0);
  const rnd=k=>landmarkRandom(seed,2300+k),[narrow,wide]=L.frontTowerWideM;
  for(let b=0;b<4;b++){
    const at=(0.1+0.8*rnd(b))*N,half=(0.06+0.1*rnd(10+b))*N,deep=L.frontBayM[0]+(L.frontBayM[1]-L.frontBayM[0])*rnd(20+b);
    for(let k=0;k<=N;k++){
      const d=(k-at)/half;
      if(Math.abs(d)<1)back[k]=Math.max(back[k],deep*Math.pow(1-d*d,0.4));
    }
  }
  for(let k=0,t=1;k<=N;t++){
    const wideM=narrow*Math.pow(wide/narrow,Math.pow(rnd(400+t),1.7)),columns=Math.max(1,Math.round(wideM/colM));
    const out=(rnd(500+t)-0.3)*L.frontJagM,skew=(rnd(600+t)-0.5)*2*Math.min(L.frontSkewM,wideM*0.5);
    for(let j=k;j<k+columns&&j<=N;j++){
      const u=(j-k+0.5)/columns;
      back[j]-=out*(0.75+0.25*Math.sin(u*Math.PI))+skew*(u-0.5);
      tower[j]=t;
    }
    k+=columns;
    // between two towers a cleft: most of them shallow cracks, a few cut far back and down
    if(k<N){cleft[k]=0.12+0.88*Math.pow(rnd(700+t),2.2);tower[k]=t;k++;}
  }
  for(let k=0;k<=N;k++){
    for(const [apart,high] of L.frontCornerM)back[k]+=(facetNoise(seed,k*colM/apart+apart*3,2.5)-0.5)*high;
  }
  return {back,cleft,tower};
}

/* ---- the snout's top ---- */
/**
 * Everything the snout's vertices are worked out from. field: the glacier's ice field; bedAt(x, z): the bedrock
 * (world); chunkStepM: the grid step of the chunk's mesh it lies on.
 */
function glacierBuild(landmark,field,bedAt,chunkStepM){
  const L=GLACIER_LOOK,seed=landmarkSeed(landmark),length=field.rule.capM,N=L.across;
  const joinFrom=field.chunkIceFrom(chunkStepM),joinFull=joinFrom+chunkStepM*1.5;
  const crevasses=glacierCrevasses(seed,joinFrom-L.crevasseEndM);
  const sections=glacierSnoutSections(field);
  return {landmark,field,bedAt,seed,length,N,joinFrom,joinFull,chunkStepM,sections,crevasses,
    rows:glacierRows(crevasses,length,L.rowGapM),front:glacierFrontLine(seed,N,(sections[0].left+sections[0].right)/N),at:{}};
}
// Where a vertex of row `row`, column k lies: { x, z (world), s, u (-1..1), a (metres across), half }.
// A band of ice is bowed down the valley in its middle and wanders a little; the first rows follow the ragged front.
function glacierVertexPlace(build,row,k){
  const L=GLACIER_LOOK,u=k/build.N*2-1,near=clamp01(1-row.s/34),far=1-smoothStep01(build.length-12,build.length,row.s);
  const wander=(landmarkNoise(build.seed,row.s/38,u*2.2+9)-0.5)*5*clamp01(row.s/20)*far;
  // (never at the very front of the field: there is no ice seaward of it)
  const s=Math.max(0.75,row.s+L.bowM*u*u*clamp01(row.s/25+0.35)*far+wander+(build.front.back[k]+build.front.cleft[k]*L.frontCleftM)*near);
  const c=glacierSectionAt(build.sections,Math.min(build.length,s)),half=u<0?c.left:c.right,a=u*half;
  return {x:c.x+c.ax*a,z:c.z+c.az*a,s,u,a,half};
}
// How much higher or lower the ice at a vertex stands than the field's smooth surface: a chaos of ridges and blocks
// (seracs), long swells, every vertex a little off; the blocks about to calve tallest and most uneven.
function glacierRelief(build,row,k,p,broken){
  const L=GLACIER_LOOK,seed=build.seed,[across,along,small]=L.seracGrainM;
  const swell=(landmarkNoise(seed,p.s/44,p.a/38)-0.5)*2*L.swellM;
  const ridges=ridgedNoise(seed,p.s/along+3,p.a/across)*0.62+ridgedNoise(seed,p.s/small+50,p.a/small-20)*0.38;
  const blocks=landmarkRandom(seed,3200+Math.floor(row.n/2)*131+Math.floor(k/(2+row.n%3)));
  const stand=(Math.pow(ridges,1.6)*0.75+blocks*0.45-0.5)*L.seracM*broken;
  const shatter=(landmarkRandom(seed,3600+row.n*211+k)-0.5)*2*L.shatterM*(0.35+0.65*broken);
  const frontal=clamp01(1-row.s/36)*(landmarkRandom(seed,3300+build.front.tower[k])-0.4)*L.frontTowerM;
  // along the cliff's top: pinnacles, and gaps between them
  const [apart,high,deep]=L.frontSpireM,spire=facetNoise(seed,p.a/apart+17,row.s/(apart*1.5)+3);
  const spires=clamp01(1-row.s/22)*(Math.pow(clamp01(spire),1.6)*high-Math.pow(clamp01(1-spire*1.5),2)*deep);
  return swell+stand+shatter+frontal+spires;
}
// One vertex of the snout's top.
function addSnoutVertex(surface,build,row,k){
  const L=GLACIER_LOOK,N=build.N,O=build.landmark,p=glacierVertexPlace(build,row,k),at=build.at;
  const bed=build.bedAt(p.x,p.z),thick=build.field.sample(p.x,p.z,bed,at),edge=k===0||k===N;
  const top=thick>0?at.top:bed,s=thick>0?at.s:p.s,a=thick>0?at.a:p.a;
  // real relief only below where the chunk's own ice takes over; above that the snout lies just over it and dives
  const crevassed=1-smoothStep01(build.joinFrom-L.crevasseEndM,build.joinFrom-4,p.s);
  const raised=1-smoothStep01(build.joinFrom,build.joinFull,p.s);
  const broken=(0.35+0.65*clamp01(1.1-p.s/build.joinFrom))*Math.min(1,thick/6);
  const open=row.crevasse&&!edge?crevasseOpen(row.crevasse,p.u)*crevassed:0;
  const cleft=build.front.cleft[k]*clamp01(1-row.s/14);
  const relief=edge?0:glacierRelief(build,row,k,p,broken)*raised;
  const join=L.joinLiftM-(L.joinLiftM+L.joinDiveM)*smoothStep01(build.length-build.chunkStepM*0.7,build.length,p.s);
  let y=top+relief-open*(row.crevasse?row.crevasse.deep:0)*(0.75+0.25*landmarkRandom(build.seed,3500+k))-cleft*L.frontCleftM;
  y+=join*(1-raised);
  // nothing dips under the ground but the outer edge, which lies inside it
  y=Math.max(bed+0.3,y);
  if(edge)y=bed-L.tuckM;
  // a crack's walls are in shade a good way up: its lips carry a little of it; so do the gaps between seracs
  const lip=!row.crevasse&&!edge?0.2*Math.max(0,...build.crevasses.filter(c=>Math.abs(c.s-row.s)<=c.wide*0.51+0.01).map(c=>crevasseOpen(c,p.u)))*crevassed:0;
  const gap=clamp01(-relief/L.seracM)*0.55;
  const shut=clamp01(Math.max(open,lip,cleft*0.8,gap));
  const drawn=thick>0?at.broken*(0.4+0.6*(1-crevassed)):0;
  // rubble the ice has carried down lies on its top in patches, most of it near the front
  const dirt=smoothStep01(0.6,0.8,landmarkNoise(build.seed,p.a/27+33,p.s/34+5))*clamp01(1.25-p.s/130)*L.topDirt;
  surfaceVertex(surface,p.x-O.x,y,p.z-O.z,[1,1,1],0,0,
    [1,thick>0?at.firn:0,drawn,thick>0?Math.max(at.debris,dirt)*(1-shut):1,s,a,shut,Math.max(open*0.8,cleft*0.9,gap*0.2)]);
}
/**
 * The snout: the top of the lowest stretch of the tongue and the cliff it ends in, one surface (aux: see the top of
 * this file) whose triangles from index `frontFrom` on are the calving front.
 */
function glacierSnoutSurface(landmark,field,bedAt,chunkStepM){
  const surface=createSurface(false,8),build=glacierBuild(landmark,field,bedAt,chunkStepM),N=build.N;
  let previousRow=-1;
  for(const row of build.rows){
    const at=surface.positions.length/3;
    for(let k=0;k<=N;k++)addSnoutVertex(surface,build,row,k);
    if(previousRow>=0)surfaceStrip(surface,at,previousRow,N+1);
    previousRow=at;
  }
  surface.frontFrom=surface.indices.length;
  addGlacierFront(surface,build);
  return surface;
}

/* ---- the calving front ---- */
// How far a point of the cliff stands out of the line of its top (m) and how far to one side (m): [out, side].
// Layers of flat facets, each layer turned its own way from upright (so their edges run every way but level), the
// tower leaning (its foot out, back and to one side of its top), the face stepping back under an overhanging top,
// the notch the sea wears at the waterline. along: metres along the front; down: 0 at the top .. 1 at the foot;
// y: the height.
function glacierFrontOut(seed,tower,along,down,y,into){
  const L=GLACIER_LOOK,rnd=k=>landmarkRandom(seed,4000+tower*17+k);
  let out=0;
  L.frontFacets.forEach(([apart,high,turn],i)=>{
    const c=Math.cos(turn),s=Math.sin(turn);
    out+=(facetNoise(seed,(along*c+y*s)/apart+i*31+tower*0.37,(y*c-along*s)/(apart*1.25)+i*17)-0.5)*high;
  });
  out+=(rnd(0)-0.5)*2*L.frontLeanM*down+Math.sin(down*Math.PI)*(rnd(1)*3-1);
  if(rnd(2)<0.45)out-=L.frontOverM*(0.4+0.6*rnd(3))*smoothStep01(0.04,0.3+0.3*rnd(4),down);
  if(y>-0.6&&y<2.2+2*rnd(5))out-=L.frontNotchM*(0.3+rnd(6));
  into[0]=out;into[1]=(rnd(7)-0.5)*2*L.frontSideM*down;
  return into;
}
// How shut in each point of a grid of the cliff's `out` values is (0..1): how far it lies back from the face about it.
function glacierFrontHollows(out,rows,columns){
  const [dm,dr,full]=GLACIER_LOOK.frontHollowM,hollow=new Float32Array(out.length);
  for(let r=0;r<rows;r++)for(let m=0;m<columns;m++){
    let sum=0,count=0;
    for(let j=Math.max(0,r-dr);j<=Math.min(rows-1,r+dr);j++)for(let i=Math.max(0,m-dm);i<=Math.min(columns-1,m+dm);i++){sum+=out[j*columns+i];count++;}
    hollow[r*columns+m]=clamp01((sum/count-out[r*columns+m])/full);
  }
  return hollow;
}
/**
 * The ice cliff at the snout: from the ragged edge of the snout's first row down under the water. Towers of every
 * size with faces of flat facets, leaning and overhanging, clefts between them reaching back into the ice, a notch
 * at the waterline. Nothing on it is painted: a point's numbers say how shut in it is (a cleft, a hollow of the
 * face: the shader gives those the blue of light that has gone through ice), where ice broke off lately (low over
 * the water, in patches) and where dirt lies on it (near the top and on some faces).
 */
function addGlacierFront(surface,build){
  const L=GLACIER_LOOK,N=build.N,M=N*L.frontColumns,R=L.frontRows,seed=build.seed,O=build.landmark,c=build.sections[0],p=surface.positions;
  // the cliff's top edge (the snout's first row) and its foot, at each of its columns
  const tops=[];
  for(let m=0;m<=M;m++){
    const k=Math.min(N-1,Math.floor(m/L.frontColumns)),t=m/L.frontColumns-k,a=k*3,b=a+3;
    const top={x:p[a]+(p[b]-p[a])*t,y:p[a+1]+(p[b+1]-p[a+1])*t,z:p[a+2]+(p[b+2]-p[a+2])*t,k:Math.round(m/L.frontColumns)};
    top.foot=Math.min(top.y,Math.max(-L.frontUnderM,build.bedAt(top.x+O.x,top.z+O.z)-1));
    top.cleft=build.front.cleft[top.k]*(m%L.frontColumns?0.6:1);
    tops.push(top);
  }
  const width=c.left+c.right,out=new Float32Array((R+1)*(M+1)),side=new Float32Array((R+1)*(M+1)),at=[0,0];
  for(let r=1;r<=R;r++)for(let m=0;m<=M;m++){
    // rows closer together toward the top (the silhouette)
    const t=tops[m],down=Math.pow(r/R,1.15),y=t.y+(t.foot-t.y)*down;
    glacierFrontOut(seed,build.front.tower[t.k],m/M*width,down,y,at);
    out[r*(M+1)+m]=at[0]-t.cleft*4*Math.sin(down*Math.PI)+(landmarkRandom(seed,20000+m*131+r*17)-0.5)*2*L.frontShatterM;
    side[r*(M+1)+m]=at[1];
  }
  const hollows=glacierFrontHollows(out,R+1,M+1),first=p.length/3;
  for(let r=0;r<=R;r++)for(let m=0;m<=M;m++){
    const t=tops[m],down=Math.pow(r/R,1.15),y=t.y+(t.foot-t.y)*down,along=m/M*width,i=r*(M+1)+m;
    const shut=clamp01(t.cleft*(0.5+0.5*Math.sin(down*Math.PI))+smoothStep01(0.3,1,hollows[i]));
    const freshHigh=L.frontFreshM[0]+(L.frontFreshM[1]-L.frontFreshM[0])*landmarkNoise(seed,along/19+70,3.3);
    const fresh=clamp01(1-(y-1)/freshHigh)*smoothStep01(0.3,0.6,landmarkNoise(seed,along/13+7,y/9+40));
    const dirt=clamp01(smoothStep01(0.68,0.88,landmarkNoise(seed,along/21+3,y/15+9))*0.8+(1-smoothStep01(0,0.14,down))*landmarkNoise(seed,along/6+90,1.7)*0.9);
    surfaceVertex(surface,t.x-c.tx*out[i]+c.ax*side[i],y,t.z-c.tz*out[i]+c.az*side[i],[1,1,1],0,0,
      [1,0,0,dirt,0,(m/M*2-1)*width/2,shut,fresh]);
  }
  for(let r=0;r<R;r++)surfaceStrip(surface,first+r*(M+1),first+(r+1)*(M+1),M+1);
}

/* ---- the ground about the ice ---- */
/**
 * Six points down the flow line from the snout up, for the terrain's shader (the bare ground about the ice, the
 * snowfield above it): [{ x, z (world), half (the ice's half width there), level (the height of its surface) }].
 */
function glacierTrimLine(field){
  const points=[];
  for(let i=0;i<6;i++){
    const s=field.length*i/5,c=field.sectionAt(Math.min(s,field.length-1));
    const half=Math.max(field.halfWidthAt(c,-1,0.5),field.halfWidthAt(c,1,0.5),10);
    const level=field.line[Math.min(field.line.length-1,Math.round(s/field.rule.stepM))].level;
    points.push({x:c.x,z:c.z,half,level});
  }
  return points;
}
/**
 * The lateral moraines: a ridge of rubble on the ground along each margin of the ice, uneven, broken off in
 * places, none where the margin stands in the water. A surface for the terrain's own material. ground(x, z): the
 * drawn ground in the landmark's space.
 */
function glacierMoraineSurface(landmark,field,ground){
  const L=GLACIER_LOOK,surface=createSurface(false),seed=landmarkSeed(landmark),O=landmark;
  // across the ridge: from under the ice over its crest to under the ground; how far out (of its width), how high
  const profile=[[-0.4,-1.5],[0.05,0.5],[0.34,1],[0.62,0.55],[1,-1.2]];
  for(const side of [-1,1]){
    let previousRow=-1;
    for(let s=18;s<field.length*L.moraineShare;s+=L.moraineStepM){
      const c=field.sectionAt(s),half=field.halfWidthAt(c,side,1.5),i=Math.round(s/L.moraineStepM),rnd=k=>landmarkRandom(seed,5000+i*11+side*3+k);
      const there=smoothStep01(0.3,0.55,landmarkNoise(seed,s/60+side*7,3));
      const high=(L.moraineM[0]+(L.moraineM[1]-L.moraineM[0])*landmarkNoise(seed,s/15+side*5,8))*there;
      const row=surface.positions.length/3;
      let wet=high<0.3||half<8;
      profile.forEach(([out,up],k)=>{
        const d=half+out*L.moraineWideM*(0.8+0.4*rnd(k)),x=c.x+c.ax*side*d-O.x,z=c.z+c.az*side*d-O.z,g=ground(x,z);
        if(g<0.8)wet=true;
        surfaceVertex(surface,x,g+(up>0?up*high*(0.75+0.5*rnd(k+9)):up),z,[1,1,1]);
      });
      if(previousRow>=0&&!wet)surfaceStrip(surface,row,previousRow,profile.length);
      previousRow=wet?-1:row;
    }
  }
  faceSurfaceUp(surface,0);
  return surface;
}

/* ---- loose ice: bergs and brash ---- */
// A unit icosahedron, and one with every face split in four (pushed out onto the sphere): { points, faces }.
const ICE_SOLIDS=(()=>{
  const t=(1+Math.sqrt(5))/2,unit=v=>{const l=Math.hypot(v[0],v[1],v[2]);return [v[0]/l,v[1]/l,v[2]/l];};
  const points=[[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(unit);
  const faces=[[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],
    [3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  const split=solid=>{
    const out={points:solid.points.slice(),faces:[]},middles=new Map();
    const middle=(a,b)=>{
      const key=a<b?a*1000+b:b*1000+a;
      if(!middles.has(key)){middles.set(key,out.points.length);out.points.push(unit([0,1,2].map(i=>solid.points[a][i]+solid.points[b][i])));}
      return middles.get(key);
    };
    for(const [a,b,c] of solid.faces){
      const ab=middle(a,b),bc=middle(b,c),ca=middle(c,a);
      out.faces.push([a,ab,ca],[b,bc,ab],[c,ca,bc],[ab,bc,ca]);
    }
    return out;
  };
  const coarse={points,faces};
  return {coarse,fine:split(coarse)};
})();
// Where the loose ice lies: the middle of the front, the way out over the water (radians) and how far the ice
// spreads to either side of that.
function looseIcePlace(landmark){
  const path=landmark.path;
  return {x:path[0].x-landmark.x,z:path[0].z-landmark.z,out:Math.atan2(path[0].z-path[1].z,path[0].x-path[1].x),spread:Math.max(60,path[0].w*2.4)};
}
// The glacier's bigger loose ice, each piece a mesh of its own shape: the record's icebergs adrift off the snout,
// middling bergs among the brash (both solid), and blocks fallen from the cliff that lie aground at its foot (all:
// those too). [{ x, z, r, height, solid, aground }], landmark's space.
function icebergPieces(landmark,all=true){
  const L=GLACIER_LOOK,seed=landmarkSeed(landmark),pieces=[],at=looseIcePlace(landmark),cos=Math.cos(at.out),sin=Math.sin(at.out);
  const place=(off,along)=>({x:at.x+cos*off-sin*along,z:at.z+sin*off+cos*along});
  (landmark.bergs||[]).forEach((berg,i)=>{
    pieces.push({x:berg.x-landmark.x,z:berg.z-landmark.z,r:berg.r,height:berg.r*(0.34+0.5*landmarkRandom(seed,i+70)),solid:true,aground:false});
  });
  for(let i=0;i<L.growlers;i++){
    const rnd=k=>landmarkRandom(seed,5200+i*7+k),r=L.growlerM[0]/2+(L.growlerM[1]-L.growlerM[0])/2*Math.pow(rnd(0),1.5);
    pieces.push(Object.assign(place(22+L.brashReachM*0.8*Math.pow(rnd(1),1.4),(rnd(2)-0.5)*2*at.spread),
      {r,height:r*(0.5+0.5*rnd(3)),solid:true,aground:false}));
  }
  for(let i=0;all&&i<L.fallen;i++){
    const rnd=k=>landmarkRandom(seed,6400+i*7+k),r=L.fallenM[0]/2+(L.fallenM[1]-L.fallenM[0])/2*Math.pow(rnd(0),2);
    pieces.push(Object.assign(place(-6+15*rnd(1),(rnd(2)-0.5)*2*at.spread*0.95),{r,height:r*(0.8+0.8*rnd(3)),solid:false,aground:true}));
  }
  return pieces;
}
/**
 * The brash: small pieces fallen from the front, packed thick at its foot and thinning out, drawn into lines by
 * the water. The view draws them as instances of one piece (iceBrashPiece). share: how many of them (0..1].
 * Returns 8 numbers a piece: x, z (the landmark's space), half width, height, half length, turn (radians), grit
 * on it (0..1), a phase for its rocking.
 */
function icebergBrash(landmark,share){
  const L=GLACIER_LOOK,seed=landmarkSeed(landmark),at=looseIcePlace(landmark),cos=Math.cos(at.out),sin=Math.sin(at.out);
  const count=Math.round(L.brash*Math.min(1,share)),data=new Float32Array(count*8);
  for(let i=0;i<count;i++){
    const rnd=k=>landmarkRandom(seed,90000+i*8+k),near=Math.pow(rnd(0),2.6),off=1+L.brashReachM*near;
    const lane=Math.sin(off/23+landmarkRandom(seed,150)*6)*14*clamp01(off/60);
    const along=(rnd(1)-0.5)*2*(at.spread+off*0.5)+lane;
    // the small ones everywhere, the bigger ones near the front
    const r=(L.brashM[0]+(L.brashM[1]-L.brashM[0])*Math.pow(rnd(2),2.4+3*near))/2;
    data.set([at.x+cos*off-sin*along,at.z+sin*off+cos*along,r*(0.75+0.6*rnd(3)),r*(0.35+0.6*rnd(4)),r*(0.75+0.6*rnd(5)),
      rnd(6)*Math.PI*2,rnd(7)<0.07?0.3+0.45*rnd(3):0,rnd(5)*6.28],i*8);
  }
  return data;
}
// The bergs as a structure layout: a solid post for each that is one (not the brash, not what lies aground).
function layoutIcebergs(landmark){
  const layout=createStructureLayout();
  for(const p of icebergPieces(landmark,false)){
    if(p.solid)layout.solids.push({kind:'post',x:p.x,z:p.z,y0:-1.5,y1:p.height*0.7,r:p.r*0.9});
  }
  return layout;
}
// The corners of one piece of ice about its own middle: a ball whose corners stand out or in by their own amounts
// (ice breaks unevenly), cut flat by planes where it broke off, so it is all flat faces that meet in edges.
// Returns { points, dirty (per point: on the face that carries grit) }.
function icePieceShape(solid,seed,tag){
  const rnd=k=>landmarkRandom(seed,tag*61+k),cuts=[];
  for(let i=0;i<5+tag%4;i++){
    const a=rnd(i*3)*Math.PI*2,up=i===0?1.4:(rnd(i*3+1)-0.4)*1.5,l=Math.hypot(1,up);
    cuts.push({n:[Math.cos(a)/l,up/l,Math.sin(a)/l],d:0.42+0.4*rnd(i*3+2)});
  }
  const dirtyCut=rnd(40)<0.3?0:-1,dirty=[];
  const points=solid.points.map((v,index)=>{
    const big=landmarkNoise(seed+tag,v[0]*1.3+v[1]*0.9+tag,v[2]*1.3-v[1]*0.9)-0.5;
    const q=v.map(value=>value*(1+big*0.9+(rnd(100+index)-0.5)*0.5));
    let onDirty=0;
    cuts.forEach((cut,i)=>{
      const over=q[0]*cut.n[0]+q[1]*cut.n[1]+q[2]*cut.n[2]-cut.d;
      if(over<=0)return;
      for(let k=0;k<3;k++)q[k]-=cut.n[k]*over;
      if(i===dirtyCut)onDirty=1;
    });
    dirty.push(onDirty);
    return q;
  });
  return {points,dirty};
}
// One piece of ice added to a surface: most of it under the water (less of one that lies aground), all flat
// faces; frosted white on top (some carry grit), newly broken, denser ice low on its sides, where the water
// washes it. `bob` (4 per vertex): its middle x, z, how far it rises and falls (m; none aground) and a phase,
// for the view to rock it on the water.
function addIcePiece(surface,piece,seed,tag){
  const solid=piece.r>2.4?ICE_SOLIDS.fine:ICE_SOLIDS.coarse,shape=icePieceShape(solid,seed,tag);
  const rnd=k=>landmarkRandom(seed,tag*61+50+k),turn=rnd(0)*Math.PI*2,cos=Math.cos(turn),sin=Math.sin(turn);
  const wide=[piece.r*(0.8+0.5*rnd(1)),piece.r*(0.8+0.5*rnd(2))],base=surface.positions.length/3;
  const bob=[piece.x,piece.z,piece.aground?0:piece.solid?0.07:0.1+0.12*rnd(4),rnd(3)*6.28],sunk=piece.aground?0.62:0.28;
  shape.points.forEach((q,i)=>{
    const x=q[0]*wide[0],z=q[2]*wide[1],y=(q[1]+sunk)*piece.height*0.8,grit=shape.dirty[i]*(0.5+0.5*rnd(5+(i%40)));
    const high=clamp01(y/(piece.height*0.55));
    surfaceVertex(surface,piece.x+x*cos-z*sin,y,piece.z+x*sin+z*cos,[1,1,1],0,0,
      [1,0.8*high,0,grit,0,0,y<0.2?0.25:0,clamp01(0.85-1.7*high)]);
    surface.bob.push(bob[0],bob[1],bob[2],bob[3]);
  });
  for(const [a,b,c] of solid.faces)surface.indices.push(base+a,base+b,base+c);
}
/** The bigger loose ice as a surface for the ice's material (aux: see the top of this file; bob: see addIcePiece). all: what lies aground at the cliff's foot too. */
function icebergSurface(landmark,all=true){
  const surface=createSurface(false,8),seed=landmarkSeed(landmark);
  surface.bob=[];
  icebergPieces(landmark,all).forEach((piece,i)=>addIcePiece(surface,piece,seed,i+1));
  return surface;
}
/** One piece of brash, a metre across and high about its own middle, for the view to draw many times (aux as above). */
function iceBrashPiece(){
  const surface=createSurface(false,8);
  surface.bob=[];
  addIcePiece(surface,{x:0,z:0,r:1,height:1.25,solid:false,aground:false},7,3);
  return surface;
}

/* ---- the fine ice as one mesh, worked out in the chunk worker ---- */
/**
 * A glacier's fine ice as the arrays of one indexed mesh: the snout with its cliff (fine: for a chunk drawn finely
 * enough to carry it; otherwise the chunk's own ice runs to the water) and the loose ice (all of it with the snout,
 * else only the bergs). { position (3 per vertex, the landmark's space), ice, flow (4 each: js/core/ice-shader.js),
 * bob (4: see addIcePiece; the snout's is nought), index, brash (with the snout: icebergBrash, brashShare of
 * them; else null) }, or null when there is none. Its triangles are flat: the ice's shader takes each one's own
 * normal.
 */
function glacierIceData(landmark,field,bedAt,chunkStepM,fine,brashShare){
  const parts=fine?[glacierSnoutSurface(landmark,field,bedAt,chunkStepM),icebergSurface(landmark,true)]:[icebergSurface(landmark,false)];
  const count=parts.reduce((sum,s)=>sum+s.positions.length/3,0),indices=parts.reduce((sum,s)=>sum+s.indices.length,0);
  if(!indices)return null;
  const data={position:new Float32Array(count*3),ice:new Float32Array(count*4),flow:new Float32Array(count*4),bob:new Float32Array(count*4),
    index:count>65535?new Uint32Array(indices):new Uint16Array(indices),brash:fine?icebergBrash(landmark,brashShare):null};
  let v=0,n=0;
  for(const s of parts){
    const c=s.positions.length/3;
    data.position.set(s.positions,v*3);
    for(let i=0;i<c;i++)for(let k=0;k<4;k++){data.ice[(v+i)*4+k]=s.aux[i*8+k];data.flow[(v+i)*4+k]=s.aux[i*8+4+k];}
    if(s.bob)data.bob.set(s.bob,v*4);
    for(let i=0;i<s.indices.length;i++)data.index[n+i]=s.indices[i]+v;
    v+=c;n+=s.indices.length;
  }
  return data;
}
// The source of glacierIceData and all it needs but the ice field (js/core/ice-field-model.js), for the chunk
// worker (js/core/chunks.js), which is put together from source text.
function glacierIceSource(){
  return ['const clamp01='+clamp01+';','const smoothStep01='+smoothStep01+';','const GLACIER_LOOK='+JSON.stringify(GLACIER_LOOK)+';',
    'const ICE_SOLIDS='+JSON.stringify(ICE_SOLIDS)+';',
    landmarkRandom,landmarkSeed,createSurface,surfaceVertex,surfaceStrip,landmarkNoise,ridgedNoise,facetNoise,smoothValues,tameHalfWidths,
    glacierSnoutSections,glacierSectionAt,glacierCrevasses,glacierRows,crevasseOpen,glacierFrontLine,glacierBuild,glacierVertexPlace,
    glacierRelief,addSnoutVertex,glacierSnoutSurface,glacierFrontOut,addGlacierFront,glacierFrontHollows,looseIcePlace,icebergPieces,icebergBrash,
    icePieceShape,addIcePiece,icebergSurface,glacierIceData].join('\n');
}
