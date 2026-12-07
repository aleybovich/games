'use strict';
/* js/core/glacier-model.js: the glacier as plain numbers, pure logic (no DOM, no THREE, no sim; unit-tested in
   Node). js/core/landmark-sites.js says where the tongue runs (the landmark record's path); this file gives it a
   body. Needs js/core/landmark-model.js (surfaces, landmarkRandom) and js/core/structure-model.js (the bergs' solids).

   What a real tongue looks like, and so what is built here (docs/ARCHITECTURE.md 4.7, "reference facts"): the ice
   fills its valley from wall to wall and bulges out of it (a convex cross-section, thick in the middle, falling
   steeply to the rock at its margins); every colour change on it is light on an uneven surface, so the unevenness
   is real geometry: transverse crevasses (narrow, deep slots that run some way across and stop), the slabs
   between them broken into blocks that stand higher or lower (seracs), long swells, a calving front of pillars,
   clefts, bays and broken blocks. Dirt only where it gathers: patchy rubble along the margins, a ridge of it on
   the ground beside the ice (the lateral moraine). The view lights it with the scene's sun and sky; vertex colours carry only albedo (snow, ice, debris),
   `aux` what the light needs: x how shut in (0 open .. 1 the bottom of a crack), y how much blue the ice shows in
   shade (deep, fresh ice), z how much debris covers it, w how rough it is in the small (0 smooth firn .. 1 seracs;
   negative on faces that are not the tongue's top: the front, the loose ice). */

const GLACIER_LOOK={
  rowM:6,                 // between the cross-sections the shape is worked out at
  across:56,              // columns across the tongue (the far model: half)
  rowGapM:5,              // rows of vertices are at most this far apart (the far model: twice)
  thickM:34,              // ice over the valley floor in the middle of the lower tongue
  thickTopM:6,            // toward its upper end
  frontM:25,              // the calving cliff over the water
  snoutRunM:70,           // over this length up from the front the ice thickens from the cliff to its body
  headRunM:80,            // over this length the upper end thins and narrows to nothing
  levelSmoothM:60,        // the ice's surface follows the valley floor smoothed over this length
  sagPerM2:0.002,         // convex across: the surface falls away from the middle by this times the distance squared
  marginSlope:1.15,       // and over its last metres this steeply down to the rock
  reachMaxM:150,          // the ice spreads at most this far to either side
  treeKeepM:10,           // and stays this far inside the ground the site rule keeps free of trees
  intoWallM:5,            // past where the wall rises through it, so the line where they meet is the terrain's
  widenRate:1.2,          // metres its half width may change per metre along it
  bowM:12,                // the middle of a band runs this far ahead of its margins (the ice flows fastest there)
  /* crevasses and seracs */
  crevasseGapM:[6,15],    // from one crevasse to the next: where the ice is most broken .. least
  crevasseWideM:[1.6,4.4],
  crevasseDeepM:[5,13],
  crevasseSnoutM:140,     // the ice is most broken over this length up from the front...
  crevasseSlope:[0.25,0.6], // ...and where it steepens from this to this (rise per metre)
  firnFrom:0.7,           // from this share of its length up the ice lies under old snow: smoother, whiter
  seracM:6.5,             // a block stands up to this much higher or lower than its neighbours
  seracRunM:110,          // over this length up from the front the blocks are sharp-edged (the view shades them flat)
  swellM:1.6,             // long swells of the surface
  /* the calving front */
  frontRows:[0,0.05,0.12,0.2,0.29,0.38,0.47,0.56,0.65,0.74,0.83,0.91,0.97,1], // down the cliff, of its height
  frontJagM:9,            // how far a pillar stands out of the line of the front
  frontBayM:[8,18],       // how deep a bay is where a block has calved
  frontCleftM:10,         // a cleft between two pillars reaches this far back and down
  frontUnderM:3,          // the cliff goes this far under the water
  frontTowerM:11,         // the blocks about to calve stand up to this much higher or lower than each other
  frontStepM:2.6,         // where a slab has broken off a pillar its face steps this far out or back
  frontBlock:[5,2.3],     // the cliff is broken into blocks about this many columns wide and rows high...
  frontBlockM:2.4,        // ...each standing this far out of the face or back in it
  frontBlue:[0.35,1],     // how blue the cliff is in shade: its weathered top .. the dense old ice at its foot
  /* debris */
  marginDebrisM:14,       // patchy rubble on the ice this far in from its margins
  moraineM:[1.4,4.5],     // the lateral moraine: a ridge of rubble on the ground along the ice, this high
  moraineWideM:11,
  trimM:50,               // the ground is bare rock and till this far out from the ice (the view tells the terrain)
  /* loose ice */
  brash:170,              // small pieces off the front
  brashReachM:150,
  // albedo, linear. Snow and clean ice are near white; ice is never painted blue: the blue is the shade's (aux.y)
  snow:[0.74,0.75,0.76],
  ice:[0.6,0.615,0.625],
  iceGrey:[0.45,0.465,0.475],
  debris:[0.15,0.14,0.125],
  debrisPale:[0.27,0.255,0.23],
  // the lateral moraine, on the boulders' rock texture (so about 1 is plain rock)
  rubbleDark:[0.6,0.57,0.53],
  rubblePale:[1.05,1,0.93],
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

/* ---- the shape of the ice ---- */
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
// How thick the ice is in the middle at s along a tongue of the given length: a cliff's height at the snout, its
// full body behind it, thinning toward the top and to nothing over the last stretch.
function glacierThickness(s,length){
  const L=GLACIER_LOOK,t=clamp01(s/Math.max(1,length));
  const body=L.thickTopM+(L.thickM-L.thickTopM)*Math.pow(1-t,0.7);
  const snout=L.frontM+(body-L.frontM)*smoothStep01(0,L.snoutRunM,s);
  return snout*Math.min(1,0.08+(length-s)/L.headRunM);
}
// How far out from the middle of a cross-section the ice reaches on one side: to where its convex surface meets
// the valley wall (and a little into it), or `reach` where no wall rises to it.
function glacierHalfWidth(c,side,reach,ground){
  const L=GLACIER_LOOK;
  for(let d=6;d<=reach;d+=6){
    const top=c.level-L.sagPerM2*d*d;
    if(ground(c.x+c.ax*side*d,c.z+c.az*side*d)>top-2)return Math.min(reach,d+L.intoWallM);
  }
  return reach;
}
// Half widths that change gradually along the tongue and never fold over on the inside of a bend.
function tameHalfWidths(sections,key,side){
  const L=GLACIER_LOOK;
  for(let pass=0;pass<2;pass++)for(let i=0;i<sections.length;i++){
    const c=sections[i];
    for(const j of [i-1,i+1]){
      const o=sections[j];
      if(!o)continue;
      c[key]=Math.min(c[key],o[key]+L.rowM*L.widenRate);
      const behind=()=>(j-i)*((c.x+c.ax*side*c[key]-o.x)*o.tx+(c.z+c.az*side*c[key]-o.z)*o.tz);
      while(c[key]>8&&behind()>-L.rowM*0.5)c[key]-=2;
    }
  }
}
/**
 * The shape of the ice: its cross-sections from the snout up, [{ x, z (middle), ax, az (across, unit), tx, tz (up
 * the tongue, unit), s, level (of the ice's surface in the middle), slope, left, right (how far it reaches each
 * way), w (the record's half width there) }]. The ice lies thick over the valley floor (smoothed, never dipping on
 * the way up) and reaches out to where its convex surface meets the valley's walls.
 */
function glacierShape(landmark,ground){
  const L=GLACIER_LOOK,line=glacierCentreLine(landmark,L.rowM),n=line.length,length=line[n-1].s;
  const half=Math.max(1,Math.round(L.levelSmoothM/L.rowM/2));
  const floor=smoothValues(line.map(p=>Math.max(ground(p.x,p.z),0)),half);
  const levels=floor.map((y,i)=>y+glacierThickness(line[i].s,length));
  for(let i=1;i<n;i++)levels[i]=Math.max(levels[i],levels[i-1]);
  const sections=line.map((p,i)=>{
    const q=line[Math.min(n-1,i+1)],o=line[Math.max(0,i-1)],tl=Math.hypot(q.x-o.x,q.z-o.z)||1;
    const tx=(q.x-o.x)/tl,tz=(q.z-o.z)/tl;
    return {x:p.x,z:p.z,s:p.s,w:p.w,ax:-tz,az:tx,tx,tz,level:levels[i],
      slope:(levels[Math.min(n-1,i+1)]-levels[Math.max(0,i-1)])/Math.max(1,q.s-o.s)};
  });
  for(const [key,side] of [['left',-1],['right',1]]){
    const reach=sections.map(c=>glacierHalfWidth(c,side,Math.min(L.reachMaxM,c.w*2+6-L.treeKeepM),ground));
    smoothValues(reach,2).forEach((d,i)=>{sections[i][key]=d;});
    tameHalfWidths(sections,key,side);
  }
  // the upper end narrows to nothing over its last stretch
  for(const c of sections){
    const taper=Math.sqrt(clamp01((length-c.s)/L.headRunM));
    c.left*=taper;c.right*=taper;
  }
  return sections;
}
// The cross-section at any distance s up the tongue (between two of glacierShape's).
function glacierSectionAt(sections,s){
  const L=GLACIER_LOOK,f=Math.min(sections.length-1.001,Math.max(0,s/L.rowM)),i=Math.floor(f),t=f-i;
  const a=sections[i],b=sections[i+1],mix=k=>a[k]+(b[k]-a[k])*t;
  return {x:mix('x'),z:mix('z'),ax:mix('ax'),az:mix('az'),tx:mix('tx'),tz:mix('tz'),s,level:mix('level'),
    slope:mix('slope'),left:mix('left'),right:mix('right')};
}
// How broken the ice is at s (0..1): most toward the snout and where it steepens, least under the old snow up high.
function glacierBreakup(sections,s){
  const L=GLACIER_LOOK,length=sections[sections.length-1].s,c=glacierSectionAt(sections,s);
  const steep=clamp01((c.slope-L.crevasseSlope[0])/(L.crevasseSlope[1]-L.crevasseSlope[0]));
  const snout=clamp01(1-s/L.crevasseSnoutM);
  return Math.max(0.25,steep,snout)*(1-0.75*glacierFirn(s,length));
}
// How much old snow covers the ice at s (0..1).
function glacierFirn(s,length){
  return smoothStep01(GLACIER_LOOK.firnFrom,GLACIER_LOOK.firnFrom+0.2,s/Math.max(1,length));
}
/**
 * The crevasses: slots across the flow, each running some way across the tongue and stopping.
 * [{ s, wide, deep, spans: [[from, to]] (where it is open, across, -1..1) }] from the snout up.
 */
function glacierCrevasses(sections,seed){
  const L=GLACIER_LOOK,length=sections[sections.length-1].s,list=[];
  let s=11+5*landmarkRandom(seed,2000);
  for(let i=0;s<length-L.headRunM*0.4;i++){
    const broken=glacierBreakup(sections,s),rnd=k=>landmarkRandom(seed,2100+i*7+k);
    // one or two stretches of it are open, each a fifth to a half of the way across: slits, en echelon, not stripes
    const spans=[];
    for(let k=0;k<1+Math.floor(rnd(5)*2);k++){
      const middle=(k?rnd(6)*0.9+0.05:-rnd(6)*0.9-0.05)*(rnd(0)<0.5?1:-1),span=0.1+0.22*rnd(1+k*3)*(0.6+0.4*broken);
      spans.push([Math.max(-0.93,middle-span),Math.min(0.93,middle+span)]);
    }
    list.push({s,wide:L.crevasseWideM[0]+(L.crevasseWideM[1]-L.crevasseWideM[0])*rnd(2)*broken,
      deep:L.crevasseDeepM[0]+(L.crevasseDeepM[1]-L.crevasseDeepM[0])*rnd(3),spans});
    s+=(L.crevasseGapM[1]+(L.crevasseGapM[0]-L.crevasseGapM[1])*broken)*(0.7+0.6*rnd(4));
  }
  return list;
}
/**
 * The rows of vertices up the tongue: [{ s, slab (which stretch of ice between two crevasses it lies on),
 * crevasse (the crevasse whose bottom it is, or null) }]. Every crevasse gets a row for each lip and one for its
 * bottom, so it is a real slot; between them rows at most gapM apart.
 */
function glacierRows(crevasses,length,gapM,lips){
  const rows=[{s:0,slab:0,crevasse:null}];
  const number=()=>rows.forEach((row,i)=>{row.n=i;});
  const fill=(to,slab)=>{
    const from=rows[rows.length-1].s,count=Math.max(1,Math.ceil((to-from)/gapM));
    for(let k=1;k<count;k++)rows.push({s:from+(to-from)*k/count,slab,crevasse:null});
  };
  crevasses.forEach((c,i)=>{
    const lip=lips?c.wide/2:gapM*0.5;
    fill(c.s-lip,i);
    rows.push({s:c.s-lip,slab:i,crevasse:null},{s:c.s,slab:i,crevasse:c},{s:c.s+lip,slab:i+1,crevasse:null});
  });
  fill(length,crevasses.length);
  rows.push({s:length,slab:crevasses.length,crevasse:null});
  number();
  return rows;
}
// How open a crevasse is at u across the tongue (-1..1): 1 along its middle, pinching out toward its ends.
function crevasseOpen(c,u){
  let open=0;
  for(const [from,to] of c.spans)open=Math.max(open,smoothStep01(from,from+0.07,u)*(1-smoothStep01(to-0.07,to,u)));
  return open;
}

/* ---- the calving front in plan ---- */
/**
 * How far back up the tongue the front stands at each column, and where it is cleft: { back: [metres], cleft:
 * [0..1], pillar: [which pillar] } for columns 0..N. Bays where blocks have calved, pillars that stand out between them, narrow clefts.
 */
function glacierFrontLine(seed,N){
  const L=GLACIER_LOOK,back=new Array(N+1).fill(0),cleft=new Array(N+1).fill(0),pillar=new Array(N+1).fill(0);
  for(let b=0;b<3;b++){
    const at=(0.14+0.72*landmarkRandom(seed,2300+b))*N,wide=(0.09+0.1*landmarkRandom(seed,2310+b))*N;
    const deep=L.frontBayM[0]+(L.frontBayM[1]-L.frontBayM[0])*landmarkRandom(seed,2320+b);
    for(let k=0;k<=N;k++){
      const d=(k-at)/wide;
      if(Math.abs(d)<1)back[k]=Math.max(back[k],deep*Math.sqrt(1-d*d));
    }
  }
  for(let k=0;k<=N;){
    const wide=1+Math.floor(landmarkRandom(seed,2400+k)*4),out=landmarkRandom(seed,2410+k)*L.frontJagM;
    for(let j=k;j<k+wide&&j<=N;j++){back[j]-=out;pillar[j]=k;}
    k+=wide;
    if(k<N-1&&landmarkRandom(seed,2420+k)<0.55){cleft[k]=0.6+0.4*landmarkRandom(seed,2430+k);k++;}
  }
  return {back,cleft,pillar};
}

/* ---- the surface ---- */
// Everything the surface's vertices are worked out from.
function glacierBuild(landmark,ground,detail){
  const L=GLACIER_LOOK,sections=glacierShape(landmark,ground),seed=landmarkSeed(landmark);
  const length=sections[sections.length-1].s,N=detail?L.across:L.across/2;
  const crevasses=glacierCrevasses(sections,seed).filter((c,i)=>detail||i%2===0);
  return {sections,seed,length,N,crevasses,rows:glacierRows(crevasses,length,detail?L.rowGapM:L.rowGapM*2,detail),
    front:glacierFrontLine(seed,N)};
}
// Where a vertex of row `row`, column k lies: { x, z, s (where on the tongue), u (-1..1), a (metres across), half }.
// A band of ice is bowed down the valley in its middle and wanders a little; the first rows follow the ragged front.
function glacierVertexPlace(build,row,k){
  const L=GLACIER_LOOK,u=k/build.N*2-1,near=clamp01(1-row.s/30);
  const wander=(landmarkNoise(build.seed,row.s/38,u*2.2+9)-0.5)*5*clamp01(row.s/20);
  const s=Math.max(0,row.s+L.bowM*u*u*clamp01(row.s/25+0.35)+wander+(build.front.back[k]+build.front.cleft[k]*L.frontCleftM)*near);
  const c=glacierSectionAt(build.sections,Math.min(build.length,s)),half=u<0?c.left:c.right,a=u*half;
  return {c,x:c.x+c.ax*a,z:c.z+c.az*a,s,u,a,half};
}
// How much higher or lower the block of ice at a vertex stands than the smooth surface (seracs), and the long swells.
function glacierRelief(build,row,k,p,broken){
  const L=GLACIER_LOOK,seed=build.seed;
  const swell=(landmarkNoise(seed,p.s/44,p.a/38)-0.5)*2*L.swellM+(landmarkNoise(seed,p.s/15+40,p.a/70)-0.5)*L.swellM;
  // blocks: the slab between two crevasses, split along the flow every few columns
  const part=row.slab*7+Math.floor(row.n/2)%7;
  const wide=1+Math.floor(landmarkRandom(seed,3000+part)*3),shift=Math.floor(landmarkRandom(seed,3100+part)*wide);
  const block=Math.floor((k+shift)/wide);
  const stand=(landmarkRandom(seed,3200+part*131+block)-0.42)*L.seracM*broken;
  // the blocks about to calve stand tallest and most uneven: towers and gaps along the top of the cliff
  const frontal=clamp01(1-row.s/34)*(landmarkRandom(seed,3300+build.front.pillar[k])-0.3)*L.frontTowerM;
  return swell+stand+frontal;
}
// How much debris lies on the ice at a vertex (0..1): rubble off the valley walls in patches toward the margins,
// and where the ice is thin. (A single tongue has no medial moraine: those start where two glaciers join.)
function glacierDebris(build,p,depth){
  const L=GLACIER_LOOK,seed=build.seed;
  const patch=landmarkNoise(seed,p.s/17+70,p.a/13),patch2=landmarkNoise(seed,p.s/6+90,p.a/5);
  const margin=smoothStep01(L.marginDebrisM,2,p.half-Math.abs(p.a))*smoothStep01(0.38,0.62,patch*0.7+patch2*0.3);
  const thin=1-smoothStep01(1,4,depth);
  return clamp01(Math.max(margin*0.9,thin*0.8));
}
// The colour (albedo) of the ice at a vertex: old snow up high, clean ice below, greyer where it is most broken
// and wet; under debris the debris's.
function glacierAlbedo(build,p,debris,broken){
  const L=GLACIER_LOOK,seed=build.seed,firn=glacierFirn(p.s,build.length);
  const tone=landmarkNoise(seed,p.s/60+20,p.a/45+5);
  let color=mixColor(mixColor(L.ice,L.iceGrey,clamp01(tone*1.2-0.35)*0.7),L.snow,Math.max(firn,(1-broken)*0.25));
  return mixColor(color,mixColor(L.debris,L.debrisPale,landmarkNoise(seed,p.s/4+11,p.a/4)),debris);
}
// The crevasses whose lip a row is (within a crevasse's width of it).
function glacierNearCrevasses(build,row){
  if(!row.near)row.near=build.crevasses.filter(c=>Math.abs(c.s-row.s)<=c.wide*0.51+0.01);
  return row.near.length?row.near:[{spans:[]}];
}
// One vertex of the tongue's top.
function addGlacierVertex(surface,build,row,k,ground){
  const L=GLACIER_LOOK,N=build.N,p=glacierVertexPlace(build,row,k),g=ground(p.x,p.z),edge=k===0||k===N;
  const broken=glacierBreakup(build.sections,Math.min(build.length,p.s));
  const open=row.crevasse&&!edge?crevasseOpen(row.crevasse,p.u):0,deep=row.crevasse?row.crevasse.deep:0;
  const cleft=build.front.cleft[k]*clamp01(1-row.s/14);
  let y=p.c.level-L.sagPerM2*p.a*p.a+(edge?0:glacierRelief(build,row,k,p,broken));
  const debris=glacierDebris(build,p,y-g);
  y-=open*deep*(0.75+0.25*landmarkRandom(build.seed,3500+k))-cleft*L.frontCleftM;
  // the margins fall steeply to the rock; nothing dips under the ground; the edge itself lies inside it
  y=Math.max(g+0.4,Math.min(y,g+0.6+(p.half-Math.abs(p.a))*L.marginSlope));
  if(edge)y=g-2;
  // a crack's walls are in shade a good way up: its lips carry a little of it
  const lip=!row.crevasse&&!edge?0.22*Math.max(...glacierNearCrevasses(build,row).map(c=>crevasseOpen(c,p.u))):0;
  const shut=Math.max(open,lip,cleft*0.8),firn=glacierFirn(p.s,build.length);
  surfaceVertex(surface,p.x,y,p.z,glacierAlbedo(build,p,debris,broken),0,0,
    [shut,Math.max(shut,0.08),debris*(1-shut),1-0.8*firn]);
}
/**
 * The glacier's surface: the valley filled with ice along the record's path. ground(x, z): the drawn ground in the
 * landmark's space; detail: false for the far model. Returns a surface (colours: albedo; aux (4): shut in, blue in
 * shade, debris, small roughness) whose triangles up to index `seracTo` are the broken lower tongue and from index
 * `frontFrom` on the calving front (the view shades those flat, the rest of the top smooth), with `trim`: [{ x, z, half }] three points down the tongue for the bare ground about it.
 */
function glacierSurface(landmark,ground,detail=true){
  const surface=createSurface(false,4),build=glacierBuild(landmark,ground,detail),N=build.N;
  let previousRow=-1;
  for(const row of build.rows){
    const at=surface.positions.length/3;
    for(let k=0;k<=N;k++)addGlacierVertex(surface,build,row,k,ground);
    if(previousRow>=0)surfaceStrip(surface,at,previousRow,N+1);
    previousRow=at;
    if(row.s<=GLACIER_LOOK.seracRunM)surface.seracTo=surface.indices.length;
  }
  surface.frontFrom=surface.indices.length;
  addGlacierFront(surface,build,ground);
  surface.trim=glacierTrim(build.sections);
  return surface;
}
// Three points down the tongue with the half width of the ground the ice has scraped bare about them.
function glacierTrim(sections){
  const L=GLACIER_LOOK,n=sections.length;
  return [0.04,0.5,0.97].map(t=>{
    const c=sections[Math.round((n-1)*t)];
    return {x:c.x,z:c.z,half:Math.max(c.left,c.right)+L.trimM};
  });
}
const pillarOf=(build,m)=>build.front.pillar[Math.round(m/2)];
// Which block of the cliff the vertex of column m, row r belongs to (a number): the face is broken into uneven
// blocks a few metres across, each about its own point of a jittered grid.
function glacierFrontBlock(seed,m,r){
  const [wide,high]=GLACIER_LOOK.frontBlock,gx=Math.floor(m/wide),gy=Math.floor(r/high);
  let nearest=Infinity,block=0;
  for(let j=gy-1;j<=gy+1;j++){
    for(let i=gx-1;i<=gx+1;i++){
      const key=(i+2)*57+(j+2)*1319;
      const d=Math.hypot(m/wide-i-landmarkRandom(seed,4500+key),r/high-j-landmarkRandom(seed,4600+key));
      if(d<nearest){nearest=d;block=key;}
    }
  }
  return block;
}
// How far a point of the cliff stands out of the line of its top (m): each pillar's face leans and bulges its own
// way and steps where slabs have broken off it, single facets a little more, and the sea undercuts the waterline.
function glacierFrontOut(seed,pillar,m,r,down,y,block){
  const L=GLACIER_LOOK,rnd=k=>landmarkRandom(seed,4000+k);
  const bulge=Math.sin(down*Math.PI)*(rnd(pillar*7)*4-1.2)+down*(rnd(pillar*7+1)-0.5)*5;
  let steps=0;
  for(let i=0;i<2;i++){
    if(down>0.12+0.7*rnd(pillar*7+3+i))steps+=(rnd(pillar*7+5+i)-0.4)*L.frontStepM;
  }
  const facet=(rnd(Math.floor(m/2)*13+r*71)-0.5)*2.2+(rnd(m*17+r*31)-0.5)*0.9;
  return bulge+steps+facet+(rnd(9000+block)-0.5)*2*L.frontBlockM+(y>-0.5&&y<2.2?-2.2:0);
}
/**
 * The ice cliff at the snout: from the ragged edge of the tongue's first row down under the water, twice as many
 * columns as the top. Pillars, each standing out by its own amount with faces that bulge and overhang, clefts
 * between them reaching back into the ice, a notch the sea wears at the waterline.
 */
function addGlacierFront(surface,build,ground){
  const L=GLACIER_LOOK,N=build.N,M=N*2,seed=build.seed,c=build.sections[0],p=surface.positions,rows=[];
  const top=m=>{
    const k=Math.min(N-1,Math.floor(m/2)),t=m/2-k,a=k*3,b=a+3;
    return {x:p[a]+(p[b]-p[a])*t,y:p[a+1]+(p[b+1]-p[a+1])*t,z:p[a+2]+(p[b+2]-p[a+2])*t,cleft:build.front.cleft[Math.round(m/2)]*(m%2?0.5:1)};
  };
  L.frontRows.forEach((down,r)=>{
    rows.push(p.length/3);
    for(let m=0;m<=M;m++){
      const t=top(m),foot=Math.max(-L.frontUnderM,ground(t.x,t.z)-1),y=t.y+(Math.min(foot,t.y)-t.y)*down;
      const block=glacierFrontBlock(seed,m,r),fresh=landmarkRandom(seed,4700+block);
      const out=r?glacierFrontOut(seed,pillarOf(build,m),m,r,down,y,block)-t.cleft*2.5*Math.sin(down*Math.PI):0;
      const shut=clamp01(t.cleft*0.85+(y>-0.5&&y<2.2?0.35:0));
      // a block that broke off lately shows dense blue ice; one long in the weather is white and rough
      const tone=mixColor(L.ice,L.snow,(0.25+0.6*(1-fresh))*(1-0.5*down));
      const blue=L.frontBlue[0]+(L.frontBlue[1]-L.frontBlue[0])*Math.max(down*0.6+fresh*0.5,shut);
      surfaceVertex(surface,t.x-c.tx*out,y,t.z-c.tz*out,tone,0,0,[shut,blue,0,-0.3]);
    }
  });
  for(let r=0;r+1<rows.length;r++)surfaceStrip(surface,rows[r],rows[r+1],M+1);
}
/**
 * The lateral moraines: a ridge of rubble on the ground along each margin of the ice, uneven, broken off in
 * places, none where the margin stands in the water or up under the old snow. A surface for the boulders' rock.
 */
function glacierMoraineSurface(landmark,ground){
  const L=GLACIER_LOOK,surface=createSurface(false),sections=glacierShape(landmark,ground),seed=landmarkSeed(landmark);
  const length=sections[sections.length-1].s;
  // across the ridge: from under the ice over its crest to under the ground; how far out (of its width), how high
  const profile=[[-0.35,-1.2],[0.08,0.55],[0.36,1],[0.62,0.6],[1,-1]];
  for(const side of [-1,1]){
    let previousRow=-1;
    sections.forEach((c,i)=>{
      const half=side<0?c.left:c.right,rnd=k=>landmarkRandom(seed,5000+i*11+side*3+k);
      const there=smoothStep01(0.35,0.6,landmarkNoise(seed,c.s/45+side*7,3))*(1-glacierFirn(c.s+length*0.12,length));
      const high=(L.moraineM[0]+(L.moraineM[1]-L.moraineM[0])*landmarkNoise(seed,c.s/13+side*5,8))*there;
      const row=surface.positions.length/3;
      let wet=high<0.3||half<8;
      profile.forEach(([out,up],k)=>{
        const d=half-L.intoWallM+out*L.moraineWideM*(0.8+0.4*rnd(k)),x=c.x+c.ax*side*d,z=c.z+c.az*side*d,g=ground(x,z);
        if(g<0.8)wet=true;
        const tone=mixColor(L.rubbleDark,L.rubblePale,rnd(k+5));
        surfaceVertex(surface,x,g+(up>0?up*high*(0.75+0.5*rnd(k+9)):up),z,tone);
      });
      if(previousRow>=0&&!wet)surfaceStrip(surface,row,previousRow,profile.length);
      previousRow=wet?-1:row;
    });
  }
  faceSurfaceUp(surface,0);
  return surface;
}

/* ---- loose ice: bergs and brash ---- */
// A unit icosahedron, and ones with every face split in four once and twice (pushed out onto the sphere): { points, faces }.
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
  const coarse={points,faces},fine=split(coarse);
  return {coarse,fine,finest:split(fine)};
})();
// The glacier's loose ice: the icebergs adrift off the snout and the brash, small pieces fallen from the front,
// thick at its foot and thinning out, drawn into lines by the water. [{ x, z, r, height, solid }], landmark's space.
function icebergPieces(landmark){
  const L=GLACIER_LOOK,seed=landmarkSeed(landmark),pieces=[];
  (landmark.bergs||[]).forEach((berg,i)=>{
    pieces.push({x:berg.x-landmark.x,z:berg.z-landmark.z,r:berg.r,height:berg.r*(0.34+0.5*landmarkRandom(seed,i+70)),solid:true});
  });
  const path=landmark.path,fx=path[0].x-landmark.x,fz=path[0].z-landmark.z;
  const out=Math.atan2(path[0].z-path[1].z,path[0].x-path[1].x),spread=Math.max(55,path[0].w*2.2);
  for(let i=0;i<L.brash;i++){
    const off=6+L.brashReachM*Math.pow(landmarkRandom(seed,i+160),2.2);
    const lane=Math.sin(off/23+landmarkRandom(seed,150)*6)*14;
    const along=(landmarkRandom(seed,i+150)-0.5)*2*(spread+off*0.5)+lane;
    const r=0.5+2.4*Math.pow(landmarkRandom(seed,i+170),2.5);
    pieces.push({x:fx+Math.cos(out)*off-Math.sin(out)*along,z:fz+Math.sin(out)*off+Math.cos(out)*along,r,
      height:r*(0.25+0.4*landmarkRandom(seed,i+180)),solid:false});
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
// The corners of one piece of ice about its own middle: a lumpy ball (ice melts and breaks unevenly) cut flat by a
// handful of planes where it broke off, so it has flat faces that meet in edges among rounded, pitted ones.
// Returns { points, dirty (per point: on the face that carries grit) }.
function icePieceShape(solid,seed,tag){
  const rnd=k=>landmarkRandom(seed,tag*61+k),cuts=[],lumps=solid.points.length>12?1:0.4;
  for(let i=0;i<4+tag%4;i++){
    const a=rnd(i*3)*Math.PI*2,up=i===0?0.9:(rnd(i*3+1)-0.35)*1.3,l=Math.hypot(1,up);
    cuts.push({n:[Math.cos(a)/l,up/l,Math.sin(a)/l],d:0.5+0.4*rnd(i*3+2)});
  }
  const dirtyCut=rnd(40)<0.35?1+Math.floor(rnd(41)*(cuts.length-1)):-1,dirty=[];
  const points=solid.points.map(v=>{
    const big=landmarkNoise(seed+tag,v[0]*1.1+v[1]*0.8+tag,v[2]*1.1-v[1]*0.8)-0.5;
    const small=landmarkNoise(seed+tag,v[0]*3.3-v[1]*2.1+7,v[2]*3.3+v[1]*2.1+tag)-0.5;
    const q=v.map(value=>value*(1+lumps*(big*0.75+small*0.3)));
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
// One piece of floating ice added to a surface: most of it under the water, its faces flat, white with old snow on
// top and denser, bluer ice toward the waterline. `bob` (4 per vertex): its middle x, z, how far it rises and
// falls (m) and a phase, for the view to rock it on the water.
function addIcePiece(surface,piece,seed,tag,detail){
  const L=GLACIER_LOOK,solid=piece.r>3?(detail?ICE_SOLIDS.finest:ICE_SOLIDS.fine):ICE_SOLIDS.coarse,shape=icePieceShape(solid,seed,tag);
  const rnd=k=>landmarkRandom(seed,tag*61+50+k),turn=rnd(0)*Math.PI*2,cos=Math.cos(turn),sin=Math.sin(turn);
  const wide=[piece.r*(0.85+0.3*rnd(1)),piece.r*(0.85+0.3*rnd(2))],base=surface.positions.length/3;
  const bob=[piece.x,piece.z,piece.solid?0.07:0.1+0.12*rnd(4),rnd(3)*6.28];
  shape.points.forEach((q,i)=>{
    const x=q[0]*wide[0],z=q[2]*wide[1],y=(q[1]+0.3)*piece.height*0.78,grit=shape.dirty[i]*(0.5+0.4*rnd(5+(i%40)));
    const high=clamp01(y/(piece.height*0.6));
    const tone=mixColor(mixColor(L.ice,L.snow,0.2+0.8*high),L.debrisPale,grit);
    surfaceVertex(surface,piece.x+x*cos-z*sin,y,piece.z+x*sin+z*cos,tone,0,0,[0,0.95-0.55*high,grit,-0.2]);
    surface.bob.push(bob[0],bob[1],bob[2],bob[3]);
  });
  for(const [a,b,c] of solid.faces)surface.indices.push(base+a,base+b,base+c);
}
/** The loose ice as a surface for the ice's material (aux as glacierSurface's; bob: see addIcePiece). */
function icebergSurface(landmark,detail=true){
  const surface=createSurface(false,4),seed=landmarkSeed(landmark);
  surface.bob=[];
  icebergPieces(landmark).forEach((piece,i)=>{
    if(detail||piece.solid||i%3===0)addIcePiece(surface,piece,seed,i+1,detail);
  });
  return surface;
}
