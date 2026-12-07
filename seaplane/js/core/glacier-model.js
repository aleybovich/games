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
  /* the calving front */
  frontRows:30,           // down the cliff
  frontColumns:2,         // columns of the cliff per column of the top
  frontUnderM:3.5,        // the cliff goes this far under the water
  frontBayM:[9,20],       // how deep a bay is where a block has calved
  frontJagM:8,            // how far a buttress stands out of the line of the front
  frontCleftM:9,          // a cleft between two buttresses reaches this far back and down
  frontTowerM:10,         // the blocks about to calve stand up to this much higher or lower than each other
  frontFluteM:11,         // the cliff's flutes (they run down the face) are about this far apart...
  frontFluteOutM:3.2,     // ...and stand this far out
  frontFacetM:[[5.5,8,3.4],[2.1,3.2,1.2]], // it is broken into flat facets: about this wide, this high, standing this far out
  frontShatterM:0.22,     // every vertex this far out or back
  frontSpireM:[4.2,9,6],  // the pinnacles along the cliff's top: about this far apart, this much higher, the gaps this deep
  frontSlabM:2.2,         // where a slab has broken off, the face steps this far back
  frontLeanM:5,           // a buttress leans out or back this far from top to foot
  frontNotchM:2.4,        // the sea's notch at the waterline
  /* debris */
  moraineM:[1.2,4],       // the lateral moraine: a ridge of rubble on the ground along the ice, this high
  moraineWideM:10,
  moraineStepM:12,
  moraineShare:0.62,      // along this share of the tongue from the snout up
  /* the ground about the ice (the terrain's shader) */
  trimHighM:85,           // bare rock up to this far above the ice's surface...
  trimOutM:125,           // ...and this far out from its edge
  /* loose ice */
  brash:420,              // small pieces off the front
  brashReachM:170,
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
 * How far back up the tongue the front stands at each column, and where it is cleft: { back: [metres], cleft:
 * [0..1], buttress: [which buttress] } for columns 0..N. Bays where blocks have calved, buttresses that stand out
 * between them, narrow clefts.
 */
function glacierFrontLine(seed,N){
  const L=GLACIER_LOOK,back=new Array(N+1).fill(0),cleft=new Array(N+1).fill(0),buttress=new Array(N+1).fill(0);
  for(let b=0;b<4;b++){
    const at=(0.1+0.8*landmarkRandom(seed,2300+b))*N,wide=(0.06+0.1*landmarkRandom(seed,2310+b))*N;
    const deep=L.frontBayM[0]+(L.frontBayM[1]-L.frontBayM[0])*landmarkRandom(seed,2320+b);
    for(let k=0;k<=N;k++){
      const d=(k-at)/wide;
      if(Math.abs(d)<1)back[k]=Math.max(back[k],deep*Math.pow(1-d*d,0.4));
    }
  }
  for(let k=0;k<=N;){
    const wide=2+Math.floor(landmarkRandom(seed,2400+k)*7),out=landmarkRandom(seed,2410+k)*L.frontJagM;
    for(let j=k;j<k+wide&&j<=N;j++){
      back[j]-=out*(0.7+0.3*Math.sin((j-k+0.5)/wide*Math.PI));
      buttress[j]=k;
    }
    k+=wide;
    if(k<N-1&&landmarkRandom(seed,2420+k)<0.5){cleft[k]=0.55+0.45*landmarkRandom(seed,2430+k);buttress[k]=k;k++;}
  }
  return {back,cleft,buttress};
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
  return {landmark,field,bedAt,seed,length,N,joinFrom,joinFull,chunkStepM,sections:glacierSnoutSections(field),crevasses,
    rows:glacierRows(crevasses,length,L.rowGapM),front:glacierFrontLine(seed,N),at:{}};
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
  const frontal=clamp01(1-row.s/36)*(landmarkRandom(seed,3300+build.front.buttress[k])-0.35)*L.frontTowerM;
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
  surfaceVertex(surface,p.x-O.x,y,p.z-O.z,[1,1,1],0,0,
    [1,thick>0?at.firn:0,drawn,thick>0?at.debris*(1-shut):1,s,a,shut,Math.max(open*0.8,cleft*0.9,gap*0.2)]);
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
// How far a point of the cliff stands out of the line of its top (m): big flutes and small ones that run down the
// face, each buttress leaning its own way and stepping back where a slab has broken off, every vertex a little out
// or back (small facets), and the notch the sea wears at the waterline. along: metres along the front; down: 0 at
// the top .. 1 at the foot; y: the height.
function glacierFrontOut(seed,buttress,along,down,y,m,r){
  const L=GLACIER_LOOK,rnd=k=>landmarkRandom(seed,4000+k),[big,small]=L.frontFacetM;
  const flutes=(Math.pow(ridgedNoise(seed,along/L.frontFluteM+7,down*1.3+buttress*0.37),1.5)-0.45)*L.frontFluteOutM;
  const facets=(facetNoise(seed,along/big[0]+buttress*0.13,y/big[1]+9)-0.5)*big[2]+(facetNoise(seed,along/small[0]+40,y/small[1]+70)-0.5)*small[2];
  const lean=(rnd(buttress*7)-0.45)*L.frontLeanM*down+Math.sin(down*Math.PI)*(rnd(buttress*7+1)*3-0.8);
  let slabs=0;
  for(let i=0;i<3;i++){
    const from=0.08+0.8*rnd(buttress*7+3+i),wide=landmarkNoise(seed,along/9+i*40,i*13+buttress);
    if(down>from&&wide>0.45)slabs-=L.frontSlabM*(0.5+rnd(buttress*7+10+i));
  }
  const shatter=(rnd(20000+m*131+r*17)-0.5)*2*L.frontShatterM;
  const notch=y>-0.6&&y<2.4?-L.frontNotchM*(0.6+0.8*rnd(30000+m)):0;
  return flutes+facets+lean+slabs+shatter+notch;
}
/**
 * The ice cliff at the snout: from the ragged edge of the snout's first row down under the water. Buttresses with
 * fluted, fractured faces that lean and overhang, clefts between them reaching back into the ice, a notch at the
 * waterline; freshly broken faces blue, the cliff's top and old faces weathered white.
 */
function addGlacierFront(surface,build){
  const L=GLACIER_LOOK,N=build.N,M=N*L.frontColumns,seed=build.seed,O=build.landmark,c=build.sections[0],p=surface.positions,rows=[];
  // the cliff's top edge (the snout's first row) and its foot, at each of its columns
  const tops=[];
  for(let m=0;m<=M;m++){
    const k=Math.min(N-1,Math.floor(m/L.frontColumns)),t=m/L.frontColumns-k,a=k*3,b=a+3;
    const top={x:p[a]+(p[b]-p[a])*t,y:p[a+1]+(p[b+1]-p[a+1])*t,z:p[a+2]+(p[b+2]-p[a+2])*t,k:Math.round(m/L.frontColumns)};
    top.foot=Math.min(top.y,Math.max(-L.frontUnderM,build.bedAt(top.x+O.x,top.z+O.z)-1));
    tops.push(top);
  }
  const width=c.left+c.right;
  for(let r=0;r<=L.frontRows;r++){
    // rows closer together toward the top (the silhouette) and at the waterline
    const down=Math.pow(r/L.frontRows,1.15);
    rows.push(p.length/3);
    for(let m=0;m<=M;m++){
      const t=tops[m],cleft=build.front.cleft[t.k]*(m%L.frontColumns?0.6:1),buttress=build.front.buttress[t.k];
      const y=t.y+(t.foot-t.y)*down;
      const along=m/M*width;
      const out=r?glacierFrontOut(seed,buttress,along,down,y,m,r)-cleft*3*Math.sin(down*Math.PI):0;
      // a face that broke off lately shows dense blue ice; one long in the weather, and the cliff's top, is white
      const age=landmarkNoise(seed,along/17+5,down*2.2+buttress*0.61),weathered=smoothStep01(0.52,0.8,age)*0.75;
      const fresh=clamp01((0.08+0.34*smoothStep01(0.03,0.3,down)+0.5*landmarkNoise(seed,along/8+70,down*4))*(1-weathered));
      // deep in a hollow of the face little light gets in
      const hollow=r?clamp01(-(out+1.5)/5):0;
      const shut=clamp01(cleft*0.9+hollow*0.7+(y>-0.6&&y<2.4?0.3:0)+smoothStep01(0.75,1,down)*0.15);
      surfaceVertex(surface,t.x-c.tx*out,y,t.z-c.tz*out,[1,1,1],0,0,[1,0,0,0,0,(m/M*2-1)*width/2,shut,Math.max(fresh,cleft)]);
    }
  }
  for(let r=0;r+1<rows.length;r++)surfaceStrip(surface,rows[r],rows[r+1],M+1);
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
// The glacier's loose ice: the icebergs adrift off the snout and the brash, small pieces fallen from the front,
// packed thick at its foot and thinning out, drawn into lines by the water. [{ x, z, r, height, solid }], landmark's space.
function icebergPieces(landmark){
  const L=GLACIER_LOOK,seed=landmarkSeed(landmark),pieces=[];
  (landmark.bergs||[]).forEach((berg,i)=>{
    pieces.push({x:berg.x-landmark.x,z:berg.z-landmark.z,r:berg.r,height:berg.r*(0.34+0.5*landmarkRandom(seed,i+70)),solid:true});
  });
  const path=landmark.path,fx=path[0].x-landmark.x,fz=path[0].z-landmark.z;
  const out=Math.atan2(path[0].z-path[1].z,path[0].x-path[1].x),spread=Math.max(60,path[0].w*2.4);
  for(let i=0;i<L.brash;i++){
    const off=9+L.brashReachM*Math.pow(landmarkRandom(seed,i+160),2.4);
    const lane=Math.sin(off/23+landmarkRandom(seed,150)*6)*14;
    const along=(landmarkRandom(seed,i+1150)-0.5)*2*(spread+off*0.5)+lane;
    const r=0.6+3.2*Math.pow(landmarkRandom(seed,i+2170),2.6);
    pieces.push({x:fx+Math.cos(out)*off-Math.sin(out)*along,z:fz+Math.sin(out)*off+Math.cos(out)*along,r,
      height:r*(0.3+0.5*landmarkRandom(seed,i+3180)),solid:false});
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
// One piece of floating ice added to a surface: most of it under the water, all flat faces; weathered white on
// top (some carry grit), denser, bluer ice on its sides and toward the waterline. `bob` (4 per vertex): its middle
// x, z, how far it rises and falls (m) and a phase, for the view to rock it on the water.
function addIcePiece(surface,piece,seed,tag){
  const solid=piece.r>2.4?ICE_SOLIDS.fine:ICE_SOLIDS.coarse,shape=icePieceShape(solid,seed,tag);
  const rnd=k=>landmarkRandom(seed,tag*61+50+k),turn=rnd(0)*Math.PI*2,cos=Math.cos(turn),sin=Math.sin(turn);
  const wide=[piece.r*(0.8+0.5*rnd(1)),piece.r*(0.8+0.5*rnd(2))],base=surface.positions.length/3;
  const bob=[piece.x,piece.z,piece.solid?0.07:0.1+0.12*rnd(4),rnd(3)*6.28];
  shape.points.forEach((q,i)=>{
    const x=q[0]*wide[0],z=q[2]*wide[1],y=(q[1]+0.28)*piece.height*0.8,grit=shape.dirty[i]*(0.5+0.5*rnd(5+(i%40)));
    const high=clamp01(y/(piece.height*0.55));
    surfaceVertex(surface,piece.x+x*cos-z*sin,y,piece.z+x*sin+z*cos,[1,1,1],0,0,
      [1,0.25*high,0,grit,0,0,y<0.2?0.25:0,clamp01(0.9-0.8*high)]);
    surface.bob.push(bob[0],bob[1],bob[2],bob[3]);
  });
  for(const [a,b,c] of solid.faces)surface.indices.push(base+a,base+b,base+c);
}
/** The loose ice as a surface for the ice's material (aux: see the top of this file; bob: see addIcePiece). all: the brash too. */
function icebergSurface(landmark,all=true){
  const surface=createSurface(false,8),seed=landmarkSeed(landmark);
  surface.bob=[];
  icebergPieces(landmark).forEach((piece,i)=>{
    if(all||piece.solid)addIcePiece(surface,piece,seed,i+1);
  });
  return surface;
}

/* ---- the fine ice as one mesh, worked out in the chunk worker ---- */
/**
 * A glacier's fine ice as the arrays of one indexed mesh: the snout with its cliff (fine: for a chunk drawn finely
 * enough to carry it; otherwise the chunk's own ice runs to the water) and the loose ice (all of it with the snout,
 * else only the bergs). { position (3 per vertex, the landmark's space), ice, flow (4 each: js/core/ice-shader.js),
 * bob (4: see addIcePiece; the snout's is nought), index }, or null when there is none. Its triangles are flat:
 * the ice's shader takes each one's own normal.
 */
function glacierIceData(landmark,field,bedAt,chunkStepM,fine){
  const parts=fine?[glacierSnoutSurface(landmark,field,bedAt,chunkStepM),icebergSurface(landmark,true)]:[icebergSurface(landmark,false)];
  const count=parts.reduce((sum,s)=>sum+s.positions.length/3,0),indices=parts.reduce((sum,s)=>sum+s.indices.length,0);
  if(!indices)return null;
  const data={position:new Float32Array(count*3),ice:new Float32Array(count*4),flow:new Float32Array(count*4),bob:new Float32Array(count*4),
    index:count>65535?new Uint32Array(indices):new Uint16Array(indices)};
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
    glacierRelief,addSnoutVertex,glacierSnoutSurface,glacierFrontOut,addGlacierFront,icebergPieces,icePieceShape,addIcePiece,
    icebergSurface,glacierIceData].join('\n');
}
