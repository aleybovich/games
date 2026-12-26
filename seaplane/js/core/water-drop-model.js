'use strict';
/* js/core/water-drop-model.js: the water bomber's drop, pure logic (no DOM, no BABYLON, no sim; unit-tested in Node).
   One model answers both "where is the water now" (what is drawn) and "where does it land, and on how much of the
   fire" (what is scored), so the two cannot disagree.

   The load leaves the aircraft with the aircraft's own velocity over the ground (m/s) plus a little sink, then
   falls under gravity while its drag pulls it toward the air it falls through (the wind, m/s): it loses its forward
   speed and ends up falling almost straight down, carried by the wind. With the air steady over the fall this has
   a closed form (dropAt), so the path does not depend on any time step. It lands where that path first meets the
   ground (dropImpact). On the ground the water covers an ellipse, long along the aircraft's track and narrower
   across it; the fire is a disc. The drop counts by the share of that disc the ellipse covers (fireCoverage).

   Axes: x east, z south, y up (m). "Along" is the aircraft's track over the ground at release, "cross" is to the
   right of it. Used by js/core/tasks/water-bomber.js. */

function defaultWaterDropConfig(){
  return {
    gravityMs2:9.8,
    dragPerS:0.35,       // how fast the water takes up the speed of the air: forward speed halves about every 2 s
    sinkMs:3,            // downward speed the load leaves the tank with, on top of the aircraft's own
    hatchBelowM:1.5,     // the hatch is this far below the aircraft's position
    stepS:0.05,          // march of the search for the ground along the path
    maxFallS:40,         // a drop still in the air after this is given up as landed where it is
    footHalfLengthM:55,  // the wet patch on the ground: half its length along the track ...
    footHalfWidthM:30,   // ... and half its width across it
    fireRadiusM:15,      // the fire (its smoke and embers rise from a patch this wide)
    outCoverage:0.6,     // wetting this share of the fire, in one drop or several, puts it out
    nearM:10,            // a miss component under this is not worth a word in the feedback
  };
}

/* Where the load is t seconds after release, and how fast it moves. release: { x, y, z, vx, vy, vz, ax, az }
   (position, velocity, and the air's horizontal velocity). Writes x, y, z, vx, vy, vz into out. */
function dropAt(release,t,cfg,out){
  const k=cfg.dragPerS,decay=Math.exp(-k*t),glide=(1-decay)/k;
  const fall=cfg.gravityMs2/k; // terminal sink rate
  out.x=release.x+release.ax*t+(release.vx-release.ax)*glide;
  out.z=release.z+release.az*t+(release.vz-release.az)*glide;
  out.y=release.y-fall*t+(release.vy+fall)*glide;
  out.vx=release.ax+(release.vx-release.ax)*decay;
  out.vz=release.az+(release.vz-release.az)*decay;
  out.vy=-fall+(release.vy+fall)*decay;
  return out;
}

/* The release of a load from an aircraft at pos flying vel (both { x, y, z }) in air moving (airX, airZ). */
function dropRelease(pos,vel,airX,airZ,cfg){
  return {x:pos.x,y:pos.y-cfg.hatchBelowM,z:pos.z,vx:vel.x,vy:vel.y-cfg.sinkMs,vz:vel.z,ax:airX||0,az:airZ||0};
}

/* Unit direction of the aircraft's track over the ground at release; north when it has no speed to speak of. */
function dropTrack(release){
  const speed=Math.hypot(release.vx,release.vz);
  return speed<1?{x:0,z:-1}:{x:release.vx/speed,z:release.vz/speed};
}

const DROP_SCRATCH={x:0,y:0,z:0,vx:0,vy:0,vz:0};
/* Height of the load above the ground t seconds after release. groundAt(x, z): the surface height (m). */
function dropClearance(release,t,groundAt,cfg){
  const p=dropAt(release,t,cfg,DROP_SCRATCH);
  return p.y-groundAt(p.x,p.z);
}

/* The time (s after release) the load meets the ground: marched in steps, then narrowed between the last two. */
function dropFallTime(release,groundAt,cfg){
  if(dropClearance(release,0,groundAt,cfg)<=0)return 0;
  let above=0,below=cfg.stepS;
  while(below<cfg.maxFallS&&dropClearance(release,below,groundAt,cfg)>0){above=below;below+=cfg.stepS;}
  if(below>=cfg.maxFallS)return cfg.maxFallS;
  for(let i=0;i<14;i++){const mid=(above+below)/2;if(dropClearance(release,mid,groundAt,cfg)>0)above=mid;else below=mid;}
  return below;
}

/* Where and when the load lands: { x, y, z, t, throwM, trackX, trackZ }. throwM is the distance over the ground
   from the release point; (trackX, trackZ) the long axis of the wet patch. */
function dropImpact(release,groundAt,cfg){
  const t=dropFallTime(release,groundAt,cfg);
  const p=dropAt(release,t,cfg,DROP_SCRATCH);
  const track=dropTrack(release);
  return {x:p.x,y:p.y,z:p.z,t,throwM:Math.hypot(p.x-release.x,p.z-release.z),trackX:track.x,trackZ:track.z};
}

/* The middle of the wet patch against the fire ({ x, z }): alongM negative short of it and positive past it,
   crossM negative left of it and positive right of it, distM the plain distance. */
function dropMiss(impact,fire){
  const dx=impact.x-fire.x,dz=impact.z-fire.z;
  return {
    alongM:dx*impact.trackX+dz*impact.trackZ,
    crossM:-dx*impact.trackZ+dz*impact.trackX,
    distM:Math.hypot(dx,dz),
  };
}

/* The fire's disc is sampled at 96 points spread evenly over its area (a sunflower pattern), always the same points,
   so the coverage is repeatable. Point i, in metres from the fire's middle: along the track and to the right of it.
   The drop replay (drop-replay-model.js) draws the fire at these same points, so what it shows wet is what counts. */
const COVERAGE_SAMPLES=96,GOLDEN_ANGLE=Math.PI*(3-Math.sqrt(5));
function fireSamplePoint(i,cfg,out){
  const r=cfg.fireRadiusM*Math.sqrt((i+0.5)/COVERAGE_SAMPLES),a=i*GOLDEN_ANGLE;
  out.along=r*Math.cos(a);out.cross=r*Math.sin(a);
  return out;
}
/* Is a point of the fire (along, cross from its middle, m) inside the wet patch? */
function fireSampleWet(along,cross,miss,cfg){
  // this point of the fire, seen from the middle of the wet patch, in patch half-axes
  const u=(along-miss.alongM)/cfg.footHalfLengthM,v=(cross-miss.crossM)/cfg.footHalfWidthM;
  return u*u+v*v<=1;
}
const FIRE_SAMPLE={along:0,cross:0};
/* The share (0..1) of the fire's disc that the wet patch covers: the share of its sample points inside the patch. */
function fireCoverage(miss,cfg){
  let wet=0;
  for(let i=0;i<COVERAGE_SAMPLES;i++){
    const p=fireSamplePoint(i,cfg,FIRE_SAMPLE);
    if(fireSampleWet(p.along,p.cross,miss,cfg))wet++;
  }
  return wet/COVERAGE_SAMPLES;
}

/* The fire's strength (1 burning .. 0 out) after a drop that wetted `coverage` of it. Water that missed changes
   nothing; a drop that wets cfg.outCoverage of a fresh fire puts it out. */
function fireAfterDrop(strength,coverage,cfg){
  const left=strength-coverage/cfg.outCoverage;
  return left<0.02?0:left;
}

/* One miss component in words ("short by 120 m"), or '' when it is under cfg.nearM. */
function missWord(m,negative,positive,cfg){
  if(Math.abs(m)<cfg.nearM)return '';
  return (m<0?negative:positive)+' by '+Math.round(Math.abs(m))+' m';
}

/* Where the water went, in the pilot's words: "short by 120 m", "long by 40 m, left by 30 m", "on target". */
function dropMissText(miss,cfg){
  const parts=[missWord(miss.alongM,'short','long',cfg),missWord(miss.crossM,'left','right',cfg)].filter(Boolean);
  return parts.length?parts.join(', '):'on target';
}

/* The whole verdict of a drop on a fire of the given strength: { miss, coverage, strength (after it), out, hit,
   text }. hit: some water reached the fire. text is the line shown to the pilot. */
function judgeDrop(impact,fire,strength,cfg){
  const miss=dropMiss(impact,fire);
  const coverage=fireCoverage(miss,cfg);
  const left=fireAfterDrop(strength,coverage,cfg);
  const where=dropMissText(miss,cfg);
  let text='Missed: '+where+'. Scoop again';
  if(left<=0)text='Hit: the fire is out';
  else if(coverage>0)text='Partly on the fire ('+where+'). Scoop again';
  return {miss,coverage,strength:left,out:left<=0,hit:coverage>0,text};
}
