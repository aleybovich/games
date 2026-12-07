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
  /* how wide it is */
  lipHalf:0.36,           // half its width as it goes over the top, of the record's width
  slideHalf:0.5,          // what it gathers to running down rock, plus slideHalfPerM of the drop so far
  slideHalfPerM:0.006,
  gatherM:30,             // over about this distance
  spreadMs:0.55,          // in the air its half width grows this fast (m/s)
  maxHalf:1.15,           // never wider than this, of the record's width
  veilInM:18,veilOutM:10, // the spray about falling water gathers over this much of a drop and ends this far above the landing
  filmM:0.9,              // the water over the rock
  /* ledges: benches in the cliff the water lands on and leaps from */
  ledgeGapM:[26,120],     // one about every this much of the drop (a share of the fall's height, within these)
  ledgeGapShare:0.22,
  ledgeOutM:[2.5,9],      // how far a bench stands out of the cliff (a share of the gap between ledges, within these)
  ledgeOutShare:0.085,
  ledgeTopSlope:0.16,     // its top slopes out and down this much
  ledgeSideM:7,           // beside the water it runs out into the cliff over this
  lastLedgeShare:0.16,    // the lowest bench: this share of the fall's height above the fjord (within lastLedgeM)
  lastLedgeM:[10,85],
  lastLedgeOut:1.6,       // and this much further out than the others, so the last leap clears the shore
  /* the rock about it: a gully between two ribs, blocky, built on the terrain's own cliff */
  rockRowM:5,             // between its rows, along the cliff's face
  rockAcross:26,
  rockHalf:2.3,rockExtraM:22, // its half width: this many of the water's half widths plus this
  ribAtM:6,ribHighM:2.2,ribWideM:5, // the ribs stand beside the water this far out, this high, about this wide
  blockM:1.8,             // a block of the cliff stands out up to this far
  buttressM:[14,34],      // buttresses and gullies down the face are this far apart...
  buttressHighM:3,        // ...and the buttresses this high
  rockSteepMax:3.5,       // (see fallRockLift: how much the relief is stretched upward on a steep face, at most)
  ledgeWaveM:3,           // a ledge's edge rises and dips this much along it
  rockBaseM:0.5,          // the gully's bed over the terrain
  rockTuckM:3,            // its edge under the terrain
  rockFade:0.3,           // over this share of its half width the relief dies away toward that edge
  snow:[0.56,0.58,0.6],
  snowDirt:[0.24,0.23,0.21],
  bog:[0.07,0.09,0.04],
  /* spray */
  splashMinDropM:8,       // a landing after a drop of at least this throws spray
  splashes:4,
  cloudShare:0.3,cloudM:[14,70], // the cloud at the foot: this share of the last leap's height across (within these)
  curtainSlow:0.6,        // the spray that hangs beside falling water falls this much slower than the water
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
  const plan={landmark,ground,seed,crest,half0:landmark.widthM*FALL_LOOK.lipHalf};
  plan.ledges=fallLedges(plan);
  return plan;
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
    if(wall-lip>1)ledges.push({y,lip,wall,half:plan.landmark.widthM*(0.75+0.5*landmarkRandom(seed,1240+i))});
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
    const side=1-smoothStep01(ledge.half,ledge.half+L.ledgeSideM,Math.abs(a));
    const wave=(landmarkNoise(plan.seed,a/6+ledge.y,ledge.y/7)-0.5)*L.ledgeWaveM*smoothStep01(1,4,Math.abs(a));
    lift=Math.max(lift,(ledge.y+wave+(run-ledge.lip)*L.ledgeTopSlope-g)*side);
  }
  return lift;
}
// The top of the rock the water runs on at run, a: the terrain, the gully's bed over it, the ledges.
function fallRockTop(plan,run,a){
  const g=fallTerrain(plan,run,a);
  return g+FALL_LOOK.rockBaseM+fallLedgeLift(plan,run,a,g);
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
// How wide the water is at each sample of its way, and how thin: it leaves the top a narrow sheet, spreads in the
// air, gathers again running down rock. Adds half, air (how churned, 0..1), thin (how much
// of the sheet is left: 1 dense .. near 0 a veil) to every sample.
function fallWidths(plan,samples){
  const L=FALL_LOOK,wide=plan.landmark.widthM,top=plan.crest.y;
  let half=plan.half0,previous=null;
  for(const c of samples){
    if(previous){
      const dt=c.tau-previous.tau,way=Math.hypot(c.run-previous.run,c.y-previous.y);
      if(c.free>0.5)half+=L.spreadMs*dt;
      else{
        const gathered=wide*L.slideHalf+L.slideHalfPerM*(top-c.y);
        half+=(gathered-half)*(1-Math.exp(-way/L.gatherM));
      }
    }
    half=Math.min(half,wide*L.maxHalf);
    c.half=half;
    c.air=clamp01((top-c.y)/10);
    c.thin=clamp01(plan.half0*L.streamMs*1.6/(half*c.speed));
    previous=c;
  }
  fallVeils(samples);
}
// How much spray hangs about the water at each sample (veil, 0..1): none as it leaves the rock, more the further it
// has fallen, none again just above where it lands (there the splash takes over).
function fallVeils(samples){
  const L=FALL_LOOK;
  let landY=samples[samples.length-1].y;
  for(let i=samples.length-1;i>=0;i--){
    const c=samples[i];
    if(c.free<0.5)landY=c.y;
    c.veil=c.free*smoothStep01(0,L.veilInM,c.leap)*smoothStep01(0,L.veilOutM,c.y-Math.min(landY,c.y));
  }
}
/**
 * Everything about the water's way: { sections (the stream's, then the fall's, each with x, z, ax, az, y, half, tau,
 * speed, free, air, thin, run (the fall's only)), landings, plunge, streamM }.
 */
function fallWay(plan){
  const stream=waterfallStream(plan.landmark,plan.ground,plan.crest),above=fallStreamSections(plan,stream);
  const d=plan.landmark,rockY=run=>fallRockTop(plan,run,0);
  const startSpeed=above.sections.length?above.sections[above.sections.length-1].speed:FALL_LOOK.streamMs;
  const flow=fallFlow(rockY,plan.crest.run,startSpeed,above.tau);
  fallWidths(plan,flow.samples);
  for(const c of flow.samples){
    const p=fallPoint(plan,c.run,0);
    Object.assign(c,{x:p.x,z:p.z,ax:-d.dirZ,az:d.dirX,stream:false});
  }
  return {sections:above.sections.concat(flow.samples),landings:flow.landings,plunge:flow.plunge,stream,
    streamM:(stream.length-1)*FALL_LOOK.streamRowM};
}

/* ---- surfaces ---- */
// The rock under a cross-section of the water, `a` metres across it.
function fallRockUnder(plan,c,a){
  if(c.stream)return fallGround(plan.ground,c.x+c.ax*a,c.z+c.az*a);
  return fallRockTop(plan,c.run,a);
}
/**
 * The water: a ribbon of cross-sections, on the rock or out in the air. uv: metres across, seconds the water has
 * run (the view scrolls its streaks in that, so they move at the water's speed). aux (4): across (-1..1), how thin
 * the sheet has become (1 dense .. 0), how far it hangs off the rock (0..1), how churned it is (0 the smooth stream
 * .. 1 white), plus 2 for the curtain of spray.
 */
function addFallWater(surface,plan,sections){
  const L=FALL_LOOK,across=10;
  let previousRow=-1;
  for(const c of sections){
    const row=surface.positions.length/3;
    for(let k=0;k<=across;k++){
      const u=k/across*2-1,a=u*c.half,crown=1-u*u;
      const y=Math.max(c.y+0.4*crown,fallRockUnder(plan,c,a)+L.filmM*(0.5+0.5*crown));
      surfaceVertex(surface,c.x+c.ax*a,y,c.z+c.az*a,[1,1,1],a,c.tau,[u,c.thin,c.free,c.air]);
    }
    if(previousRow>=0)surfaceStrip(surface,row,previousRow,across+1);
    previousRow=row;
  }
}
/**
 * The curtain of spray that hangs about falling water: a wider, thinner ribbon a little out from the cliff along
 * every stretch where the water falls free. It falls slower than the water (drops that small are held up by the
 * air), so its seconds (uv y) run slower.
 */
function addFallCurtain(surface,plan,sections){
  const L=FALL_LOOK,d=plan.landmark,across=6;
  let previousRow=-1;
  for(const c of sections){
    if(c.stream||!(c.veil>0)){previousRow=-1;continue;}
    const row=surface.positions.length/3,half=c.half*(1+0.6*c.veil)+2+c.leap*0.04,out=1.2+c.leap*0.03;
    for(let k=0;k<=across;k++){
      const u=k/across*2-1,a=u*half,x=c.x+c.ax*a+d.dirX*out,z=c.z+c.az*a+d.dirZ*out;
      surfaceVertex(surface,x,Math.max(c.y+1,fallGround(plan.ground,x,z)+1),z,[1,1,1],a,c.tau/L.curtainSlow,[u,c.thin,c.veil,2+c.air]);
    }
    if(previousRow>=0)surfaceStrip(surface,row,previousRow,across+1);
    previousRow=row;
  }
}
// The rows of the cliff's rock: runs from above the top down into the fjord, about rockRowM apart along the face,
// with a row at every ledge's lip and one tucked in under it (so the lip overhangs). [{ run, under, steep }].
function fallRockRows(plan){
  const L=FALL_LOOK,rows=[];
  for(let run=plan.crest.run+10;run>-5;){
    const slope=Math.abs(fallTerrain(plan,run,0)-fallTerrain(plan,run-1,0));
    rows.push({run,under:false,steep:Math.min(L.rockSteepMax,Math.hypot(1,slope))});
    let next=run-Math.min(L.rockRowM,Math.max(1,L.rockRowM/Math.hypot(1,slope)));
    for(const ledge of plan.ledges){
      if(ledge.lip<run&&ledge.lip>=next){rows.push({run:ledge.lip,under:false,steep:1},{run:ledge.lip+1.6,under:true,steep:1});next=ledge.lip-0.8;}
    }
    run=next;
  }
  return rows;
}
// How far the rock stands over the terrain at a vertex of the gully: the bed, a ledge, the ribs beside the water,
// buttresses and gullies that run down the face, blocks standing out or back; nothing in the water's way; all of
// it dying away toward the outer edge, which lies under the terrain.
function fallRockLift(plan,row,j,k,a,half,reach,g){
  const L=FALL_LOOK,seed=plan.seed,off=Math.abs(a),side=a<0?0:1;
  if(row.under)return L.rockBaseM;
  const beside=smoothStep01(half*0.8,half*1.5,off),fade=1-smoothStep01(1-L.rockFade,1,off/reach);
  const rib=L.ribHighM*Math.exp(-Math.pow((off-half-L.ribAtM)/L.ribWideM,2))*(0.35+1.1*landmarkNoise(seed,row.run/19+side*31,side*5));
  const wide=L.buttressM[0]+(L.buttressM[1]-L.buttressM[0])*landmarkNoise(seed,row.run/70,side*9+3);
  // all of it stands out of the terrain's cliff (a dip would only be a hole in it): buttresses with gullies between
  const buttress=smoothStep01(0.3,0.75,landmarkNoise(seed,a/wide+side*17,row.run/55))*L.buttressHighM*beside;
  const block=landmarkRandom(seed,1700+Math.floor(j/2)*37+Math.floor(k/2))*L.blockM*beside;
  // the relief is measured out of the cliff's face: on a steep face that is that many times as much upward
  return (L.rockBaseM+(rib+buttress+block)*row.steep)*fade-L.rockTuckM*(1-fade)+fallLedgeLift(plan,row.run,a,g);
}
/**
 * The rock about the fall, built on the terrain's cliff: the gully the water runs in, between two ribs, with the
 * ledges it leaps from, blocky and uneven; its outer edge under the terrain, so the cliff goes on from it.
 */
function fallRockSurface(plan,way){
  const L=FALL_LOOK,surface=createSurface(false),N=L.rockAcross,rows=fallRockRows(plan);
  const halfAt=run=>{
    let best=way.sections[way.sections.length-1];
    for(const c of way.sections)if(!c.stream&&Math.abs(c.run-run)<Math.abs(best.run-run))best=c;
    return best.half;
  };
  let previousRow=-1;
  rows.forEach((row,j)=>{
    const at=surface.positions.length/3,half=halfAt(row.run),reach=half*L.rockHalf+L.rockExtraM;
    for(let k=0;k<=N;k++){
      const u=k/N*2-1,a=u*reach,p=fallPoint(plan,row.run,a);
      const g=fallGround(plan.ground,p.x,p.z),edge=k===0||k===N||j===0||j===rows.length-1;
      const y=g+(edge?-L.rockTuckM:fallRockLift(plan,row,j,k,a,half,reach,g));
      surfaceVertex(surface,p.x,y,p.z,[1,1,1]);
    }
    if(previousRow>=0)surfaceStrip(surface,at,previousRow,N+1);
    previousRow=at;
  });
  return surface;
}
// Where the water lands on rock after its longest drops: [{ x, y, z, speed, drop }], at most FALL_LOOK.splashes.
function fallSplashes(plan,landings){
  const L=FALL_LOOK;
  return landings.filter(l=>l.drop>=L.splashMinDropM&&l.y>4).sort((a,b)=>b.drop-a.drop).slice(0,L.splashes).map(l=>{
    const p=fallPoint(plan,l.run,0);
    return {x:p.x,y:l.y,z:p.z,speed:l.speed,drop:l.drop};
  });
}
/**
 * The waterfall: the stream from its source over the top of the cliff and the fall down it to the fjord; the
 * rock about it; the patch of snow (or bog) the stream starts from. In the landmark's space.
 * Returns { surface (the water and its curtain of spray: see addFallWater), rock, source (surfaces), lip, foot
 * ({ x, y, z }: the top of the fall, where it meets the fjord), plunge ({ speed, drop }: how it meets it), cloudM
 * (how big the cloud of spray at the foot is), splashes ([{ x, y, z, speed, drop }]: where it lands on rock), path
 * ([{ x, y, z }]: where it falls free), topHalf, footHalf (its half widths), streamM, way (everything fallWay gives) }.
 */
function waterfallSurface(landmark,ground){
  const L=FALL_LOOK,plan=fallPlan(landmark,ground),way=fallWay(plan);
  const surface=createSurface(true,4);
  addFallWater(surface,plan,way.sections);
  addFallCurtain(surface,plan,way.sections);
  const source=way.stream[way.stream.length-1],up=way.stream.length>1?way.stream[way.stream.length-2]:null;
  const heading=up?Math.atan2(source.z-up.z,source.x-up.x):Math.atan2(-landmark.dirZ,-landmark.dirX);
  const fall=way.sections.filter(c=>!c.stream),top=fall[0],last=fall[fall.length-1];
  return {surface,rock:fallRockSurface(plan,way),source:fallSourceSurface(source,heading,ground,plan.seed),
    lip:{x:top.x,y:top.y,z:top.z},foot:{x:last.x,y:0.5,z:last.z},plunge:way.plunge,
    cloudM:Math.min(L.cloudM[1],Math.max(L.cloudM[0],way.plunge.drop*L.cloudShare)),
    splashes:fallSplashes(plan,way.landings),path:fall.filter((c,i)=>c.free>0.5&&i%3===0).map(c=>({x:c.x,y:c.y,z:c.z})),
    topHalf:top.half,footHalf:last.half,streamM:way.streamM,way};
}
