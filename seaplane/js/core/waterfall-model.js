'use strict';
/* js/core/waterfall-model.js: the waterfall as plain numbers, pure logic (no DOM, no THREE, no sim; unit-tested in
   Node). js/core/landmark-sites.js says where a fall meets the fjord and which way its cliff faces (the landmark
   record); this file works out the cliff's rock about it, where the water goes and how fast, and the surfaces the
   view draws. Needs js/core/landmark-model.js (surfaces, landmarkRandom) and js/core/glacier-model.js (landmarkNoise).

   The water is not painted down the cliff: one parcel of it is followed from the stream over the top to the fjord
   (fallFlow). On rock it runs along the rock, speeding up toward what the slope allows; where the rock falls away
   under it faster than gravity can turn it (the top, the lip of a ledge) it leaves on a ballistic arc with the speed
   it had, falls free (air drag toward a terminal speed), and lands: on rock, where it loses most of the speed across
   the rock and gathers again, or in the fjord. Everything drawn comes from that path: the ribbon's cross-sections, how
   long the water has taken to each (so the streaks the view scrolls move at the water's speed and stretch as it
   speeds up), how wide the sheet has spread and how thin it has become (so it breaks up on a long drop), where the
   spray bursts and how big the cloud at the foot is.
   The fall is no ruler's line: the water runs in a gully that winds across the cliff's face (fallGullyOffset), over
   ledges whose lips slant, and widens all the way down like a fan; its width and its other numbers are smoothed
   along the way, so the ribbon the view draws has no step in it anywhere.
   Space: the landmark's own (origin where the fall meets the fjord, at sea level). `run` is metres inland from there
   along the fall's axis (the water goes toward smaller run); `a` is metres across it. */

const FALL_LOOK={
  gravity:9.81,
  /* where it starts */
  crestSlope:0.55,        // the fall's top: where the ground stops rising at least this steeply (rise per metre)
  crestMaxM:300,          // looked for this far inland past the record's lip
  streamMaxM:150,         // the stream that feeds it, at most this long
  streamTurn:0.35,        // it turns at most this much (radians) from one point to the next...
  streamStray:1.1,        // ...and strays at most this far from straight up the cliff
  streamRowM:5,           // between its cross-sections
  streamWideM:4.5,        // its width where it goes over the top (it narrows toward its source)
  snowFromM:330,          // a stream whose source is this high comes from a patch of old snow
  snowM:24,               // the patch's radius (a bog's: half that)
  /* how the water moves */
  streamMs:3,             // water on level rock...
  slideMs:14,             // ...and running down sheer rock: a thin sheet the rock tears at settles at about this
  slideRelaxM:7,          // over about this distance
  terminalMs:30,          // falling water in air
  landKeep:0.6,           // of its speed along the rock, what it keeps when it lands
  stepS:0.03,             // the path is worked out in steps of this
  sampleM:2.5,            // a cross-section of the water every so many metres of its way
  hangM:2.5,              // water this far off the rock counts as falling free
  /* where it goes: down a gully that winds across the cliff's face */
  wanderM:[95,37],        // the gully swings from side to side about every this much of the cliff's height: the long swings, the short
  wanderWideM:[9,3.5],    // ...this far to either side of the fall's axis
  wanderTopM:45,          // none at the top (the stream arrives on the axis): it grows over this much of the drop
  followRockM:5,          // on rock the water is in the gully within about this much of its way...
  followAirM:45,          // ...in the air it keeps its line much longer
  /* how wide it is: a fan, narrow at the top, widening all the way down */
  lipHalf:0.3,            // half its width as it goes over the top, of the record's width
  footHalf:1.05,          // ...and where it meets the fjord
  fanPower:0.8,           // (how early down the cliff it widens: below 1, early)
  airWider:0.4,           // in the air it is this much wider than on rock at the same height
  smoothSamples:5,        // its width, and how free and how thin it is, are averaged over this many samples each way: no steps
  filmM:0.9,              // the water over the rock...
  standOffM:1.7,          // ...and this far out from the cliff's face (its crags do not cut into it)
  // the water is three sheets, one over another: the body on the rock, strands that have come away from it, and
  // outermost a thin veil of what the air has torn off. Each: how far out from the body (m; more where it falls
  // free), how wide (of the body's width), how much sheet is left in it (of the body's), where its pattern is read
  // (m across: no two alike), how much later its water is (s)
  sheets:[[0,1,1,0,0],[1.2,0.74,0.42,53,0.4],[2.8,1.22,0.1,131,0.9]],
  /* ledges: benches in the cliff the water lands on and leaps from */
  ledgeGapM:[26,120],     // one about every this much of the drop (a share of the fall's height, within these)
  ledgeGapShare:0.22,
  ledgeOutM:[2.5,9],      // how far a bench stands out of the cliff (a share of the gap between ledges, within these)
  ledgeOutShare:0.085,
  ledgeTopSlope:0.75,     // its top slopes out and down this much: the water on it is seen from below, not hidden behind a lip
  ledgeSlant:0.34,        // its lip rises to one side by up to this much per metre across: no level shelves
  ledgeSideM:7,           // beside the water it runs out into the cliff over this
  lastLedgeShare:0.16,    // the lowest bench: this share of the fall's height above the fjord (within lastLedgeM)
  lastLedgeM:[10,85],
  lastLedgeOut:1.6,       // and this much further out than the others, so the last leap clears the shore
  /* the rock about it: a gully between two ribs, blocky, built on the terrain's own cliff */
  rockRowM:2.7,           // between its rows, along the cliff's face
  rockAcross:64,
  rockHalf:2.3,rockExtraM:58, // its half width: this many of the water's half widths plus this
  wetHalf:1.6,wetExtraM:6, // the rock the fall wets: this many of the water's half widths plus this
  /* the cliff beside the water: benches (a wall and a sloping top that things grow on), nowhere level or regular */
  tierM:[9,38],           // a bench is this high...
  tierWall:[0.26,0.5],    // ...this share of it wall...
  tierTopSlope:0.38,      // ...and its top slopes out and down this much
  tierWanderM:[20,3],     // its line wanders up and down across the face by this much (the long swings, the short)
  tierLongM:44,           // it runs about this far along the face before it dies out into the slope
  tierOverM:0.42,         // its lip hangs over its wall by this share of how far it stands out
  tierInWater:0.3,        // of all that, what is left where the water runs (its bed is bumpy, not stepped)
  tierBackM:8,            // a bench stands no higher than the terrain this far inland of it (plus tierOverTopM): none stands up over the cliff's top
  tierOverTopM:0.8,
  jointM:13,              // clefts down the face about this far apart, where it stands back
  tierSnowM:[415,465],tierSnowLess:0.75, // up where snow lies the benches stand out this much less (snow on small tops is white shards)
  /* scrub on the benches and on the slopes beside the fall */
  shrubMax:190,
  shrubTopM:430,          // none above this (the tree line)
  shrubPatchM:34,         // they grow in patches about this far across
  shrubM:[2.2,5.5],       // a bush (a small broadleaf) is this high...
  shrubTreeM:[5,10],      // ...a tree this...
  shrubTreeShare:0.2,     // ...and this share of them are trees
  ribAtM:6,ribHighM:2.2,ribWideM:5, // the ribs stand beside the water this far out, this high, about this wide
  blockM:1.8,             // a block of the cliff stands out up to this far
  buttressM:[14,34],      // buttresses and gullies down the face are this far apart...
  buttressHighM:3,        // ...and the buttresses this high
  rockSteepMax:3.5,       // (see fallRockLift: how much the relief is stretched upward on a steep face, at most)
  ledgeWaveM:3,           // a ledge's edge rises and dips this much along it
  cragM:[8,9,1.3],        // crags of the cliff: about this far apart across the face and down it, standing this far out...
  cragSmallM:[3.2,3.6,0.45], // ...and the small ones
  rockBaseM:0.5,          // the gully's bed over the terrain
  rockTuckM:3,            // its edge under the terrain
  rockFade:0.3,           // over this share of its half width the relief dies away toward that edge
  rockAboveM:10,rockTopFadeM:14, // it starts this far inland of the fall's top, and its relief grows over this much from there
  rockTopLiftM:0.05,      // its upper end over the terrain
  snow:[0.56,0.58,0.6],
  snowDirt:[0.24,0.23,0.21],
  bog:[0.07,0.09,0.04],
  /* spray */
  splashMinDropM:8,       // a landing after a drop of at least this throws spray
  splashes:4,
  cloudShare:0.3,cloudM:[14,70], // the cloud at the foot: this share of the last leap's height across (within these)
  sprayEveryM:6,          // a place for the spray that falls with the water about every this much of a free drop
};

/* ---- where it starts ---- */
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
  const L=FALL_LOOK,at=run=>Math.max(ground(-landmark.dirX*run,-landmark.dirZ*run),0);
  let run=landmark.runM,y=at(run);
  for(let next=run+4;next<=landmark.runM+L.crestMaxM;next+=4){
    if(at(next+8)-y<L.crestSlope*12)break; // looks a little ahead: a small bench is not the top
    run=next;y=Math.max(y,at(next));
  }
  return {run,y};
}
/**
 * The stream that feeds the fall: from the top up the way the ground rises most, turning a little at a time and
 * never far from straight up the cliff, until the ground stops rising or it has run streamMaxM.
 * [{ x, z, y }] from the top (first) up to its source (last).
 */
function waterfallStream(landmark,ground,crest){
  const L=FALL_LOOK,step=L.streamRowM,straight=Math.atan2(-landmark.dirZ,-landmark.dirX);
  let x=-landmark.dirX*crest.run,z=-landmark.dirZ*crest.run,heading=straight,y=ground(x,z);
  const points=[{x,z,y}];
  for(let run=step;run<=L.streamMaxM;run+=step){
    let best=null;
    for(const turn of [-1,-0.5,0,0.5,1]){
      const a=heading+turn*L.streamTurn;
      if(Math.abs(Math.atan2(Math.sin(a-straight),Math.cos(a-straight)))>L.streamStray)continue;
      const h=ground(x+Math.cos(a)*step,z+Math.sin(a)*step);
      if(!best||h>best.h)best={a,h};
    }
    if(!best||best.h<y+0.4)break;
    heading=best.a;x+=Math.cos(heading)*step;z+=Math.sin(heading)*step;y=best.h;
    points.push({x,z,y});
  }
  return points;
}
// Where the stream starts: a patch of old snow draped on the ground (high up), or a dark bog.
function fallSourceSurface(point,heading,ground,seed){
  const L=FALL_LOOK,snow=point.y>=L.snowFromM,R=snow?L.snowM:L.snowM*0.5,N=16;
  const surface=createSurface(false),fx=Math.cos(heading),fz=Math.sin(heading);
  // the patch lies mostly up the hill of the source, longer along the stream than across
  const cx=point.x+fx*R*0.5,cz=point.z+fz*R*0.5;
  const tones=snow?[L.snow,L.snow,L.snowDirt]:[L.bog,L.bog,L.bog];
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

/* ---- the cliff's rock about the fall ---- */
// What the fall is laid out from: its axis, its top, its ledges. { landmark, ground, seed, crest, ledges, half0 }.
function fallPlan(landmark,ground){
  const crest=waterfallCrest(landmark,ground),seed=landmarkSeed(landmark);
  const plan={landmark,ground,seed,crest,half0:landmark.widthM*FALL_LOOK.lipHalf,slopes:new Map()};
  plan.ledges=fallLedges(plan);
  plan.tiers=fallTiers(plan);
  return plan;
}
// The benches of the cliff, from below the fjord's surface to above the fall's top: [{ y0, y1 (the height of its
// foot and of the next one's), wall (the share of it that is wall), out (how far it stands out, of what its height
// allows), tag }]. No two the same height.
function fallTiers(plan){
  const L=FALL_LOOK,seed=plan.seed,tiers=[];
  for(let y=-4,i=0;y<plan.crest.y+40;i++){
    const high=L.tierM[0]+(L.tierM[1]-L.tierM[0])*Math.pow(landmarkRandom(seed,2100+i),1.5);
    tiers.push({y0:y,y1:y+high,wall:L.tierWall[0]+(L.tierWall[1]-L.tierWall[0])*landmarkRandom(seed,2200+i),out:0.65+0.35*landmarkRandom(seed,2300+i),tag:i});
    y+=high;
  }
  return tiers;
}
/**
 * The bench of the cliff at run, a, where the terrain is g high and rises `slope` per metre inland: into.lift (how far it stands over the terrain,
 * m), into.out (how far its lip hangs out toward the fjord, m), into.top (0 on its wall .. 1 at the back of its
 * top). A bench is a wall with a sloping top; its line wanders up and down across the face, it is there only along
 * parts of it (between them the cliff keeps its slope: a ramp, a gully), and clefts run down through it. Only
 * where the cliff is steep: gentle ground has none.
 */
function fallTierAt(plan,run,a,g,slope,into){
  const L=FALL_LOOK,seed=plan.seed;
  const level=g+(landmarkNoise(seed,a/61+5,g/97)-0.5)*L.tierWanderM[0]+(landmarkNoise(seed,a/17+50,g/31)-0.5)*L.tierWanderM[1];
  let tier=plan.tiers[plan.tiers.length-1];
  for(const t of plan.tiers)if(level<t.y1){tier=t;break;}
  const high=tier.y1-tier.y0,f=clamp01((level-tier.y0)/high),w=tier.wall;
  const there=smoothStep01(0.24,0.5,landmarkNoise(seed,a/L.tierLongM+tier.tag*13.7,tier.tag*3.1+7));
  const joint=0.4+0.6*smoothStep01(0.08,0.3,Math.abs(landmarkNoise(seed,a/L.jointM+90,level/75)-0.5)*2);
  const full=(1-w)*high*Math.max(0,1-L.tierTopSlope/Math.max(slope,0.05))*smoothStep01(0.5,1.2,slope)*tier.out*there*joint
    *(1-L.tierSnowLess*smoothStep01(L.tierSnowM[0],L.tierSnowM[1],g));
  into.lift=full*(f<w?Math.pow(f/w,0.8):Math.pow(1-(f-w)/(1-w),1.25));
  into.out=full*L.tierOverM*(f<w?f/w:clamp01(1-(f-w)/(0.3*(1-w))));
  into.top=f>w?(f-w)/(1-w):0;
  return into;
}
const FALL_TIER={lift:0,out:0,top:0};
// How steeply the cliff rises at `run` inland (rise per metre, on the fall's axis; to the nearest metre, remembered).
function fallSlopeAt(plan,run){
  const key=Math.round(run);
  if(!plan.slopes.has(key))plan.slopes.set(key,(fallTerrain(plan,key+2,0)-fallTerrain(plan,key-2,0))/4);
  return plan.slopes.get(key);
}
// How far to the side of the fall's axis the gully the water runs in lies where the cliff is y high: it winds.
function fallGullyOffset(plan,y){
  const L=FALL_LOOK,seed=plan.seed,grown=smoothStep01(0,L.wanderTopM,plan.crest.y-y);
  const swing=(landmarkNoise(seed,y/L.wanderM[0]+3,7)-0.5)*2*L.wanderWideM[0]+(landmarkNoise(seed,y/L.wanderM[1]+40,11)-0.5)*2*L.wanderWideM[1];
  return swing*grown;
}
// The same at `run` inland (by the height of the cliff on the axis there).
function fallGullyAt(plan,run){
  return fallGullyOffset(plan,fallTerrain(plan,Math.min(run,plan.crest.run),0));
}
// The point of the fall's axis at `run` inland, `a` across: { x, z }.
function fallPoint(plan,run,a){
  const d=plan.landmark;
  return {x:-d.dirX*run-d.dirZ*a,z:-d.dirZ*run+d.dirX*a};
}
// The terrain under the fall at run, a.
function fallTerrain(plan,run,a){
  const p=fallPoint(plan,run,a);
  return fallGround(plan.ground,p.x,p.z);
}
// How far inland the cliff (along the axis) first stands as high as y.
function fallRunAtHeight(plan,y){
  for(let run=0;run<plan.crest.run;run+=1)if(fallTerrain(plan,run,0)>=y)return run;
  return plan.crest.run;
}
/**
 * The ledges: benches standing out of the cliff, from the top down. [{ y (the height of its lip), lip, wall (run
 * of its lip and of where its top meets the cliff), half (how far it reaches to either side of the axis) }].
 * One about every fifth of the fall's height, the lowest low over the fjord and further out, so the last leap
 * lands in the water.
 */
function fallLedges(plan){
  const L=FALL_LOOK,top=plan.crest.y,seed=plan.seed,ledges=[];
  const gap=Math.min(L.ledgeGapM[1],Math.max(L.ledgeGapM[0],top*L.ledgeGapShare));
  const last=Math.min(L.lastLedgeM[1],Math.max(L.lastLedgeM[0],top*L.lastLedgeShare));
  const out=Math.min(L.ledgeOutM[1],Math.max(L.ledgeOutM[0],gap*L.ledgeOutShare));
  const add=(y,reach,i)=>{
    const wall=fallRunAtHeight(plan,y),lip=Math.max(1.5,wall-reach);
    if(wall-lip>1)ledges.push({y,lip,wall,half:plan.landmark.widthM*(0.75+0.5*landmarkRandom(seed,1240+i)),
      slant:(landmarkRandom(seed,1260+i)-0.5)*2*L.ledgeSlant,middle:fallGullyOffset(plan,y)});
  };
  let i=0;
  for(let y=top-gap*(0.7+0.3*landmarkRandom(seed,1200));y>last+gap*0.55;y-=gap*(0.8+0.4*landmarkRandom(seed,1210+i))){
    add(y,out*(0.75+0.5*landmarkRandom(seed,1220+i)),i++);
  }
  if(top>last*1.6)add(last,out*L.lastLedgeOut,i);
  return ledges;
}
// How far a ledge's bench stands over the terrain at run, a (g: the terrain there).
function fallLedgeLift(plan,run,a,g){
  const L=FALL_LOOK;
  let lift=0;
  for(const ledge of plan.ledges){
    if(run<ledge.lip||run>ledge.wall+4)continue;
    const off=a-ledge.middle,side=1-smoothStep01(ledge.half,ledge.half+L.ledgeSideM,Math.abs(off));
    const wave=(landmarkNoise(plan.seed,a/6+ledge.y,ledge.y/7)-0.5)*L.ledgeWaveM*(0.3+0.7*smoothStep01(1,4,Math.abs(off)));
    lift=Math.max(lift,(ledge.y+wave+off*ledge.slant+(run-ledge.lip)*L.ledgeTopSlope-g)*side);
  }
  return lift;
}
// The top of the rock the water runs on at run, a: the terrain, the gully's bed over it, the ledges.
function fallRockTop(plan,run,a){
  const L=FALL_LOOK,g=fallTerrain(plan,run,a),bench=fallTierAt(plan,run,a,g,fallSlopeAt(plan,run),FALL_TIER).lift;
  return g+L.rockBaseM+fallLedgeLift(plan,run,a,g)+Math.min(bench,fallBenchCap(fallTerrain(plan,run+L.tierBackM,a),g))*L.tierInWater;
}
// The most a bench may stand over terrain that is g high, where the terrain tierBackM further inland is `inland` high.
function fallBenchCap(inland,g){
  return Math.max(0,inland-g)+FALL_LOOK.tierOverTopM;
}

/* ---- the water's way down ---- */
// One step of a parcel of water: gravity and the air's drag, then the rock: if the step would end in it, the parcel
// runs along it (keeping the speed it has along the rock, less on landing) toward the speed the slope allows.
function fallStep(state,rockY,dt){
  const L=FALL_LOOK,speed=Math.hypot(state.vr,state.vy),drag=L.gravity/(L.terminalMs*L.terminalMs)*speed;
  let vr=state.vr-state.vr*drag*dt,vy=state.vy-L.gravity*dt-state.vy*drag*dt;
  const run=state.run+vr*dt,rock=rockY(run);
  let y=state.y+vy*dt;
  const wasFree=state.gap>0.05;
  if(y<=rock+0.02){
    // along the rock it has just come over (so at an edge it leaves the way it was going, not down the face)
    const ty=rock-rockY(run+0.5),tl=Math.hypot(0.5,ty);
    let along=(-vr*0.5+vy*ty)/tl;
    if(wasFree){state.landed={run,y:rock,speed:Math.hypot(vr,vy),drop:state.leapFrom-rock};along*=L.landKeep;}
    const allowed=L.streamMs+(L.slideMs-L.streamMs)*Math.max(0,-ty)/tl;
    along=Math.max(0.8,along+(allowed-along)*(1-Math.exp(-Math.max(along,1)*dt/L.slideRelaxM)));
    vr=-along*0.5/tl;vy=along*ty/tl;y=rock;
    state.leapFrom=rock;
  }
  state.travelled+=Math.hypot(run-state.run,y-state.y);
  Object.assign(state,{run,y,vr,vy,gap:y-rock,tau:state.tau+dt});
}
/**
 * The water's way from the top of the fall to the fjord, in the plane of its axis: { samples: [{ run, y, rock (the
 * rock under it), speed (m/s), tau (seconds from the start), free (0..1: how far it hangs off the rock), leap (how
 * far it has dropped since it last left rock) }] every sampleM of its way, landings: [{ run, y, speed, drop }] (on
 * rock), plunge: { run, speed, drop } (where and how it meets the fjord) }. rockY(run): the rock under the axis.
 */
function fallFlow(rockY,fromRun,startSpeed,startTau){
  const L=FALL_LOOK,samples=[],landings=[];
  const state={run:fromRun,y:rockY(fromRun),vr:-startSpeed,vy:0,gap:0,tau:startTau||0,travelled:L.sampleM,leapFrom:rockY(fromRun),landed:null};
  for(let step=0;step<40000;step++){
    if(state.travelled>=L.sampleM){
      samples.push({run:state.run,y:state.y,rock:state.y-state.gap,speed:Math.hypot(state.vr,state.vy),tau:state.tau,
        free:clamp01(state.gap/L.hangM),leap:state.leapFrom-state.y});
      state.travelled=0;
    }
    if(state.y<=0&&state.run<1||state.run<-60)break;
    fallStep(state,rockY,L.stepS);
    if(state.landed){landings.push(state.landed);state.landed=null;}
  }
  const end={run:state.run,y:Math.min(state.y,-0.6),rock:state.y-state.gap,speed:Math.hypot(state.vr,state.vy),tau:state.tau,
    free:clamp01(state.gap/L.hangM),leap:state.leapFrom-state.y};
  samples.push(end);
  return {samples,landings,plunge:{run:end.run,speed:end.speed,drop:Math.max(0,state.leapFrom)}};
}
/**
 * The cross-sections of the stream above the fall, from its source to just before the top: [{ x, z, ax, az, y,
 * half, tau, speed, free: 0, air: 0 (how churned: none), thin: 1, stream: true }], and the time the water takes to the top.
 */
function fallStreamSections(plan,stream){
  const L=FALL_LOOK,sections=[];
  let tau=0;
  for(let i=stream.length-1;i>0;i--){
    const p=stream[i],q=stream[i-1],length=Math.hypot(q.x-p.x,q.z-p.z)||1,fx=(q.x-p.x)/length,fz=(q.z-p.z)/length;
    const fromSource=(stream.length-1-i)*L.streamRowM,slope=Math.max(0,p.y-q.y)/length;
    const speed=L.streamMs+(L.slideMs-L.streamMs)*slope/Math.hypot(1,slope)*0.5;
    sections.push({x:p.x,z:p.z,ax:-fz,az:fx,y:p.y+0.4,rockAt:null,half:L.streamWideM/2*Math.min(1,0.2+fromSource/50),
      tau,speed,free:0,air:0,thin:1,stream:true});
    tau+=length/speed;
  }
  return {sections,tau};
}
// A moving average of one field of the samples over `half` samples each way.
function smoothField(samples,key,half){
  const values=samples.map(c=>c[key]);
  samples.forEach((c,i)=>{
    let sum=0,count=0;
    for(let j=Math.max(0,i-half);j<=Math.min(samples.length-1,i+half);j++){sum+=values[j];count++;}
    c[key]=sum/count;
  });
}
// How wide the water is at each sample of its way, and how thin: a fan, narrow where it leaves the top and widening
// all the way down, a little wider where it falls free than where it runs on rock; nothing changes in a step.
// Adds half, air (how churned, 0..1), thin (how much of the sheet is left: 1 dense .. near 0 a veil) to every sample.
function fallWidths(plan,samples){
  const L=FALL_LOOK,wide=plan.landmark.widthM,top=plan.crest.y;
  for(const c of samples)c.hang=c.free;
  smoothField(samples,'hang',L.smoothSamples);
  for(const c of samples){
    const down=clamp01((top-c.y)/Math.max(1,top));
    c.half=(plan.half0+(wide*L.footHalf-plan.half0)*Math.pow(down,L.fanPower))*(1+L.airWider*(c.hang-0.5));
    c.air=clamp01((top-c.y)/10);
    c.thin=clamp01(plan.half0*L.streamMs*1.6/(c.half*c.speed));
  }
  smoothField(samples,'half',L.smoothSamples);
  smoothField(samples,'thin',L.smoothSamples);
}
// Where each sample of the water lies to the side of the fall's axis (off): on rock it runs in the gully; in the
// air it keeps its line and only slowly comes back over it.
function fallOffsets(plan,samples){
  const L=FALL_LOOK;
  let off=0,previous=null;
  for(const c of samples){
    if(previous){
      const way=Math.hypot(c.run-previous.run,c.y-previous.y),follow=L.followRockM+(L.followAirM-L.followRockM)*c.free;
      off+=(fallGullyOffset(plan,Math.max(c.y,0))-off)*(1-Math.exp(-way/follow));
    }
    c.off=off;
    previous=c;
  }
  smoothField(samples,'off',2);
}
/**
 * Everything about the water's way: { sections (the stream's, then the fall's, each with x, z, ax, az, y, half, tau,
 * speed, free, air, thin, run (the fall's only)), landings, plunge, streamM }.
 */
function fallWay(plan){
  const stream=waterfallStream(plan.landmark,plan.ground,plan.crest),above=fallStreamSections(plan,stream);
  const d=plan.landmark,rockY=run=>fallRockTop(plan,run,fallGullyAt(plan,run));
  const startSpeed=above.sections.length?above.sections[above.sections.length-1].speed:FALL_LOOK.streamMs;
  const flow=fallFlow(rockY,plan.crest.run,startSpeed,above.tau);
  fallWidths(plan,flow.samples);
  fallOffsets(plan,flow.samples);
  for(const c of flow.samples){
    const p=fallPoint(plan,c.run,c.off);
    Object.assign(c,{x:p.x,z:p.z,ax:-d.dirZ,az:d.dirX,stream:false});
  }
  return {sections:above.sections.concat(flow.samples),landings:flow.landings,plunge:flow.plunge,stream,
    streamM:(stream.length-1)*FALL_LOOK.streamRowM};
}

/* ---- surfaces ---- */
// The rock under a cross-section of the water, `a` metres across it.
function fallRockUnder(plan,c,a){
  if(c.stream)return fallGround(plan.ground,c.x+c.ax*a,c.z+c.az*a);
  return fallRockTop(plan,c.run,c.off+a);
}
/**
 * The water: a ribbon of cross-sections, on the rock or out in the air. uv: metres across, seconds the water has
 * run (the view scrolls its streaks in that, so they move at the water's speed). aux (4): across (-1..1), how thin
 * the sheet has become (1 dense .. 0), how far it hangs off the rock (0..1), how churned it is (0 the smooth stream
 * .. 1 white).
 */
function addFallWater(surface,plan,sections){
  const L=FALL_LOOK;
  // the body first, then what lies over it: the view draws them in this order, the nearest to the eye last
  L.sheets.forEach((sheet,index)=>addFallSheet(surface,plan,index?sections.filter(c=>!c.stream&&c.air>0.25):sections,sheet,index));
}
// One sheet of the water (see FALL_LOOK.sheets). Its aux.y: how much of the sheet is left, the body's in the upper
// half of 0..1 (0.5 a veil .. 1 dense), the outer sheets' below it.
function addFallSheet(surface,plan,sections,[outM,wide,left,patternM,laterS],index){
  const L=FALL_LOOK,across=index?8:12,d=plan.landmark;
  let previousRow=-1;
  sections.forEach((c,i)=>{
    const row=surface.positions.length/3,half=c.half*wide;
    // an outer sheet starts and ends on the body, and hangs further out where the water falls free
    const ends=index?smoothStep01(0,5,Math.min(i,sections.length-1-i)):1;
    const out=c.stream?0:(L.standOffM+outM*(0.45+0.55*c.hang)*ends)*c.air;
    // (the body lies on the rock; the others at the body's height)
    if(!index)c.high=[];
    for(let k=0;k<=across;k++){
      const u=k/across*2-1,a=u*half,crown=1-u*u;
      if(!index)c.high.push(Math.max(c.y+0.4*crown,fallRockUnder(plan,c,a)+L.filmM*(0.5+0.5*crown)));
      const y=index?c.high[Math.round(clamp01((u*wide+1)/2)*(c.high.length-1))]+0.3*index:c.high[k];
      surfaceVertex(surface,c.x+c.ax*a+d.dirX*out,y,c.z+c.az*a+d.dirZ*out,[1,1,1],a+patternM,c.tau+laterS,
        [u,index?(0.5+0.5*c.thin)*left*ends:0.5+0.5*c.thin,c.stream?0:c.hang,c.air]);
    }
    if(previousRow>=0)surfaceStrip(surface,row,previousRow,across+1);
    previousRow=row;
  });
}
// One row of the cliff's rock at `run` inland: { run, under (tucked in under a ledge's lip), steep (how much the
// relief is stretched upward there), gully (where the water's gully lies across it) }.
function fallRockRow(plan,run){
  const slope=Math.abs(fallTerrain(plan,run,0)-fallTerrain(plan,run-1,0));
  return {run,under:false,steep:Math.min(FALL_LOOK.rockSteepMax,Math.hypot(1,slope)),gully:fallGullyAt(plan,run)};
}
// The rows of the cliff's rock: runs from above the top down into the fjord, about rockRowM apart along the face,
// with a row at every ledge's lip and one tucked in under it (so the lip overhangs). [{ run, under, steep }].
function fallRockRows(plan){
  const L=FALL_LOOK,rows=[];
  for(let run=plan.crest.run+L.rockAboveM;run>-5;){
    const slope=Math.abs(fallTerrain(plan,run,0)-fallTerrain(plan,run-1,0));
    rows.push(fallRockRow(plan,run));
    let next=run-Math.min(L.rockRowM,Math.max(1,L.rockRowM/Math.hypot(1,slope)));
    for(const ledge of plan.ledges){
      if(ledge.lip<run&&ledge.lip>=next){rows.push({run:ledge.lip,under:false,steep:1,gully:ledge.middle},{run:ledge.lip+1.6,under:true,steep:1,gully:ledge.middle});next=ledge.lip-0.8;}
    }
    run=next;
  }
  return rows;
}
// How far the rock stands over the terrain at a point of the cliff about the fall (into.lift, m) and how far out
// toward the fjord it hangs (into.out, m): the bed, a ledge, the ribs beside the water, the cliff's benches with
// their walls, buttresses and gullies that run down the face, blocks standing out or back; little of it in the
// water's way; all of it dying away toward the outer edge, which lies under the terrain. jitter: 0..1, the
// point's own; slope: how steeply the terrain rises there (per metre inland); cap: the most a bench may stand out
// (fallBenchCap).
function fallRockLift(plan,row,jitter,a,half,reach,g,slope,cap,into){
  const L=FALL_LOOK,seed=plan.seed,off=Math.abs(a-row.gully),side=a<row.gully?0:1;
  // (the relief dies away toward the sides, where the rock dives under the terrain, and toward the upper end,
  // above the fall's top, where it lies on the terrain: `brow`)
  const beside=smoothStep01(half*1.05,half*1.6+2,off),fade=1-smoothStep01(1-L.rockFade,1,Math.abs(a)/reach);
  const brow=smoothStep01(0,L.rockTopFadeM,plan.crest.run+L.rockAboveM-row.run);
  const clear=smoothStep01(half*1.3+2,half*2.2+12,off),tier=fallTierAt(plan,row.run,a,g,slope,FALL_TIER);
  const bench=Math.min(tier.lift,cap)*(L.tierInWater+(1-L.tierInWater)*clear)*fade*brow;
  into.out=tier.out*clear*fade*brow*Math.min(1,cap/Math.max(tier.lift,0.01));
  into.lift=L.rockBaseM+bench;
  if(row.under)return into;
  const rib=L.ribHighM*Math.exp(-Math.pow((off-half-L.ribAtM)/L.ribWideM,2))*(0.35+1.1*landmarkNoise(seed,row.run/19+side*31,side*5));
  const wide=L.buttressM[0]+(L.buttressM[1]-L.buttressM[0])*landmarkNoise(seed,row.run/70,side*9+3);
  // all of it stands out of the terrain's cliff (a dip would only be a hole in it): buttresses with gullies between
  const buttress=smoothStep01(0.3,0.75,landmarkNoise(seed,a/wide+side*17,row.run/55))*L.buttressHighM*beside;
  const crags=Math.pow(ridgedNoise(seed,a/L.cragM[0]+5,g/L.cragM[1]),1.5)*L.cragM[2]+ridgedNoise(seed,a/L.cragSmallM[0]+60,g/L.cragSmallM[1])*L.cragSmallM[2];
  const block=(crags+jitter*L.blockM*0.35)*beside;
  // the relief is measured out of the cliff's face: on a steep face that is that many times as much upward (but,
  // like a bench, nothing stands up over the cliff's top)
  const relief=Math.min((rib+buttress+block)*row.steep,cap+L.tierOverTopM)*brow;
  into.lift=(L.rockBaseM+relief)*fade-L.rockTuckM*(1-fade)+fallLedgeLift(plan,row.run,a,g)+bench;
  return into;
}
// Half the water's width where it is `run` inland.
function fallHalfAtRun(way,run){
  let best=way.sections[way.sections.length-1];
  for(const c of way.sections)if(!c.stream&&Math.abs(c.run-run)<Math.abs(best.run-run))best=c;
  return best.half;
}
/**
 * The rock about the fall, built on the terrain's cliff: the gully the water runs in, between two ribs, with the
 * ledges it leaps from, the benches and walls beside it, blocky and uneven; its outer edge under the terrain, so
 * the cliff goes on from it. A surface; its `tops`: the points that lie on a bench's top (see fallShrubs).
 */
function fallRockSurface(plan,way){
  const L=FALL_LOOK,surface=createSurface(false),N=L.rockAcross,rows=fallRockRows(plan),d=plan.landmark,rock={lift:0,out:0},tops=[];
  let previousRow=-1,above=null; // above: the row before (further inland), its run and the terrain at its points
  const inland=[]; // every row so far that is not tucked under a ledge
  // the terrain tierBackM inland of point k of a row: from the nearest row that far up (the top rows: their own)
  const inlandOf=(row,k,g)=>{
    for(let i=inland.length-1;i>=0;i--)if(inland[i].run>=row.run+L.tierBackM)return inland[i].g[k];
    return g;
  };
  rows.forEach((row,j)=>{
    const at=surface.positions.length/3,half=fallHalfAtRun(way,row.run),reach=half*L.rockHalf+L.rockExtraM,here={run:row.run,g:[]};
    for(let k=0;k<=N;k++){
      const u=k/N*2-1,a=u*reach,p=fallPoint(plan,row.run,a);
      const g=fallGround(plan.ground,p.x,p.z),edge=k===0||k===N||j===0||j===rows.length-1;
      here.g.push(g);
      // (its edges lie under the terrain; its upper end on it, so no line of teeth shows where the two cross)
      rock.lift=j===0&&k>0&&k<N?L.rockTopLiftM:-L.rockTuckM;rock.out=0;
      if(!edge){
        // (how steep the terrain is here: from the row above, where there is one further inland)
        const slope=above&&above.run-row.run>0.3?Math.max(0,(above.g[k]-g)/(above.run-row.run)):fallSlopeAt(plan,row.run);
        fallRockLift(plan,row,landmarkRandom(plan.seed,1700+j*37+k),a,half,reach,g,slope,fallBenchCap(inlandOf(row,k,g),g),rock);
        // (a bench's top: something may grow there)
        if(FALL_TIER.top>0.2&&FALL_TIER.top<0.92&&rock.lift>1.2&&g+rock.lift>3)tops.push({x:p.x,y:g+rock.lift,z:p.z,a,run:row.run,off:Math.abs(a-row.gully)-half});
      }
      surfaceVertex(surface,p.x+d.dirX*rock.out,g+rock.lift,p.z+d.dirZ*rock.out,[1,1,1]);
    }
    if(previousRow>=0)surfaceStrip(surface,at,previousRow,N+1);
    previousRow=at;
    if(!row.under){above=here;inland.push(here);}
  });
  surface.tops=tops;
  return surface;
}
/**
 * Scrub and small trees on the benches of the cliff beside the fall, in patches: [{ x, y, z, high (m), turn, tree
 * (a conifer; else a bush), shade (0..1) }]. tops: the points of the cliff's rock that lie on a bench's top
 * (fallRockSurface: [{ x, y, z, a, run, off (metres beside the water) }]).
 */
function fallShrubs(plan,tops){
  const L=FALL_LOOK,seed=plan.seed;
  const fit=tops.filter(t=>t.off>2&&t.y<L.shrubTopM&&landmarkNoise(seed,t.a/L.shrubPatchM+11,t.run/L.shrubPatchM)>0.4);
  const share=Math.min(1,L.shrubMax/Math.max(1,fit.length)),shrubs=[];
  fit.forEach((t,i)=>{
    const rnd=k=>landmarkRandom(seed,7000+i*7+k);
    if(rnd(0)>share)return;
    const tree=rnd(1)<L.shrubTreeShare,range=tree?L.shrubTreeM:L.shrubM;
    shrubs.push({x:t.x,y:t.y-0.25,z:t.z,high:range[0]+(range[1]-range[0])*rnd(2),turn:rnd(3)*Math.PI*2,tree,shade:0.75+0.4*rnd(4)});
  });
  return shrubs;
}
// Where spray falls with the water: [{ x, y, z, speed (the water's, m/s), half (its half width) }] about every
// sprayEveryM of every stretch where it falls free.
function fallSprayPlaces(fall){
  const every=Math.max(1,Math.round(FALL_LOOK.sprayEveryM/FALL_LOOK.sampleM));
  return fall.filter((c,i)=>c.free>0.5&&i%every===0).map(c=>({x:c.x,y:c.y,z:c.z,speed:c.speed,half:c.half}));
}
// Where the water lands on rock after its longest drops: [{ x, y, z, speed, drop }], at most FALL_LOOK.splashes.
function fallSplashes(plan,landings){
  const L=FALL_LOOK;
  return landings.filter(l=>l.drop>=L.splashMinDropM&&l.y>4).sort((a,b)=>b.drop-a.drop).slice(0,L.splashes).map(l=>{
    const p=fallPoint(plan,l.run,fallGullyAt(plan,l.run));
    return {x:p.x,y:l.y,z:p.z,speed:l.speed,drop:l.drop};
  });
}
/**
 * The waterfall: the stream from its source over the top of the cliff and the fall down it to the fjord; the
 * rock about it; the patch of snow (or bog) the stream starts from. In the landmark's space.
 * Returns { surface (the water: see addFallWater), rock, source (surfaces), lip, foot
 * ({ x, y, z }: the top of the fall, where it meets the fjord), plunge ({ speed, drop }: how it meets it), cloudM
 * (how big the cloud of spray at the foot is), splashes ([{ x, y, z, speed, drop }]: where it lands on rock), path
 * ([{ x, y, z, speed, half }]: where it falls free), topHalf, footHalf (its half widths), streamM, way (everything
 * fallWay gives), shrubs (fallShrubs) }.
 */
function waterfallSurface(landmark,ground){
  const L=FALL_LOOK,plan=fallPlan(landmark,ground),way=fallWay(plan);
  const surface=createSurface(true,4);
  addFallWater(surface,plan,way.sections);
  const source=way.stream[way.stream.length-1],up=way.stream.length>1?way.stream[way.stream.length-2]:null;
  const heading=up?Math.atan2(source.z-up.z,source.x-up.x):Math.atan2(-landmark.dirZ,-landmark.dirX);
  const fall=way.sections.filter(c=>!c.stream),top=fall[0],last=fall[fall.length-1];
  const rock=fallRockSurface(plan,way);
  return {surface,rock,source:fallSourceSurface(source,heading,ground,plan.seed),
    lip:{x:top.x,y:top.y,z:top.z},foot:{x:last.x,y:0.5,z:last.z},plunge:way.plunge,
    cloudM:Math.min(L.cloudM[1],Math.max(L.cloudM[0],way.plunge.drop*L.cloudShare)),
    splashes:fallSplashes(plan,way.landings),path:fallSprayPlaces(fall),
    topHalf:top.half,footHalf:last.half,streamM:way.streamM,way,shrubs:fallShrubs(plan,rock.tops)};
}
