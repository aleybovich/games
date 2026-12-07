'use strict';
/* js/core/drop-replay-model.js: the water bomber's drop replay, pure logic (no DOM, no THREE, no sim; unit-tested in
   Node). When a drop lands the flight pauses and a short replay shows it (ARCHITECTURE 4.6, 4.23): the water falling
   from the release to the ground, the splash and what it did to the fire, seen from a camera that eases out of the
   pilot's view, circles the scene and eases back. Everything here is planned once, when the replay starts:
   - the timeline: real seconds of the replay (tau) to seconds of the drop (s, 0 at the release): a little before the
     release while the camera eases out, the fall sped up where it is high and slowed to half speed into the impact,
     then the fire's response at normal speed;
   - the camera: an orbit around the fire and the splash, framed to hold both, never below the ground plus a margin
     and raised where the ground would hide the scene;
   - the fire: how strongly each part of it burns, smokes and steams at each moment, from the drop's verdict;
   - the ghost of the aircraft's pass (the aircraft itself stays frozen where it is): from the release to where the
     aircraft is now, which it reaches at the impact.
   The water is the drop model's own (water-drop-model.js: dropAt, the wet patch, the fire's sample points), so the
   replay shows the drop that was scored. Drawn by js/core/drop-replay-view.js. Needs water-drop-model.js. */

function defaultDropReplayConfig(){
  return {
    durationS:6,          // the whole replay, real seconds ...
    minS:5,maxS:7,        // ... kept within these
    inS:1.0,              // the camera eases from the pilot's view to the replay over this long ...
    outS:1.0,             // ... and back over this long at the end
    leadS:0.7,            // drop seconds shown before the release, while the camera eases out
    fallShare:0.55,       // share of the time between the eases that the fall gets (the fire's response the rest)
    slowRate:0.5,         // the fall's last moments play at this speed ...
    slowSceneS:0.45,      // ... for this many drop seconds before the impact
    afterRate:0.8,        // mean speed after the impact (it ramps from slowRate up to 1)
    // the camera: it circles the scene the same way round all through (dir), its bearing from the middle of the scene
    // measured from the pilot's view (which looks on from beyond the fire, along the aircraft's track): side-on to the
    // fall when the water leaves, still nearly side-on when it lands (the gap of a miss reads across the screen), then
    // round to the other side, from where it eases back to the pilot's view
    releaseDeg:90,        // the orbit's bearing at the release ...
    impactDeg:130,        // ... at the impact ...
    endDeg:262,           // ... and when it starts to ease back
    elevationDeg:15,      // how high above the scene the orbit looks on from
    fallDistPerM:1.6,     // camera distance per metre of the radius of what it frames: the fall ...
    afterDistPerM:1.9,    // ... and after the impact the fire and the splash
    minDistM:95,maxDistM:320,
    clearM:30,            // the camera stays this far above the ground (the tallest trees are about 25 m)
    chaseClearM:1.4,      // what the chase camera keeps (camera.js): the ends of the eases need no more
    sightClearM:6,        // the line from the camera to its aim clears the ground by this much ...
    sightFromShare:0.25,  // ... from this share of the way out from the aim
    maxLiftM:420,         // the camera is never raised more than this
    lookUpM:6,            // the camera aims this far above the middle of the scene
    cloudLookShare:0.5,   // during the fall the aim is pulled this far toward the falling water
    sampleS:1/30,         // the camera path is planned at this step
    liftHoldSamples:24,   // a raise is held this many samples to each side ...
    liftBlurSamples:12,   // ... and then smoothed over this many (twice), so it never comes too late
    // the ghost of the pass
    ghostOpacity:0.42,
    ghostFadeInS:0.35,    // drop seconds to fade in at the start, and out as it reaches the aircraft
    ghostFadeOutS:0.6,
    // the fire's response (drop seconds after the impact)
    steamPeakS:0.2,       // the steam bursts up to its peak this soon ...
    steamDecayS:1.2,      // ... then dies away with this time constant
  };
}

/* ---- small helpers ---- */

function replayClamp01(x){return x<0?0:x>1?1:x;}
// smoothstep from e0 to e1
function replayStep(e0,e1,x){const t=replayClamp01((x-e0)/(e1-e0));return t*t*(3-2*t);}
// 0 .. 1 with zero slope at both ends (smootherstep), x clamped to 0..1
function replaySmoother(x){const t=replayClamp01(x);return t*t*t*(t*(t*6-15)+10);}
function replayLerp(a,b,t){return a+(b-a)*t;}
// cubic Hermite on [0, h]: values p0, p1 and slopes m0, m1 (per unit of the parameter) at u in 0..1
function replayHermite(p0,p1,m0,m1,h,u){
  const u2=u*u,u3=u2*u;
  return (2*u3-3*u2+1)*p0+(u3-2*u2+u)*h*m0+(-2*u3+3*u2)*p1+(u3-u2)*h*m1;
}

/* ---- what the drop did ---- */

/* 'out' (the fire is out), 'partial' (some water on it, still burning) or 'miss' (none on it). */
function dropReplayKind(verdict){
  if(verdict.out)return 'out';
  return verdict.hit?'partial':'miss';
}

/* The replay's big line: { kind, mark: 'ok' | 'miss', text }: "Fire out!", "Partly out: 60 % wet",
   "Missed: short by 94 m". */
function dropReplayCaption(verdict,dropCfg){
  const kind=dropReplayKind(verdict);
  if(kind==='out')return {kind,mark:'ok',text:'Fire out!'};
  if(kind==='partial')return {kind,mark:'ok',text:'Partly out: '+Math.round(verdict.coverage*100)+' % wet'};
  return {kind,mark:'miss',text:'Missed: '+dropMissText(verdict.miss,dropCfg)};
}

/* The fire's sample points (water-drop-model.js, the points its coverage counts) in world x, z, and whether the drop
   wetted each: [{ x, z, wet }]. */
function dropReplayCells(fire,impact,miss,dropCfg){
  const cells=[],p={along:0,cross:0};
  for(let i=0;i<COVERAGE_SAMPLES;i++){
    fireSamplePoint(i,dropCfg,p);
    cells.push({
      x:fire.x+p.along*impact.trackX-p.cross*impact.trackZ,
      z:fire.z+p.along*impact.trackZ+p.cross*impact.trackX,
      wet:fireSampleWet(p.along,p.cross,miss,dropCfg),
    });
  }
  return cells;
}

/* The fire at u drop seconds after the impact (negative before it), for a drop of `kind` on a fire that burned with
   strength `before` and burns with `after` now. Writes into out (0..1 each):
   wetFlame / dryFlame: the flames on the wetted / the dry part of the fire; darkSmoke: its dark smoke;
   steam: the steam bursting from the wet part; char: the burnt ground showing; wetGround: the wet patch showing. */
function replayFireAt(kind,u,before,after,cfg,out){
  out.wetFlame=before;out.dryFlame=before;out.darkSmoke=before;out.steam=0;out.char=0;out.wetGround=0;
  if(u<0)return out;
  out.wetGround=replayStep(0,0.8,u);
  if(kind==='miss')return out;
  const burst=u<cfg.steamPeakS?u/cfg.steamPeakS:Math.exp(-(u-cfg.steamPeakS)/cfg.steamDecayS);
  out.steam=burst;
  out.wetFlame=before*(1-replayStep(0.05,1.0,u));
  out.char=replayStep(0.2,2.0,u);
  if(kind==='out'){
    out.dryFlame=before*(1-replayStep(0.3,1.8,u)); // the rest is smothered a moment later
    out.darkSmoke=before*(1-replayStep(0,1.5,u));
  }else{
    out.dryFlame=replayLerp(before,after,replayStep(0.3,2.0,u));
    out.darkSmoke=replayLerp(before,after,replayStep(0,2.0,u));
  }
  return out;
}

/* ---- the timeline: real seconds of the replay (tau) to drop seconds (s) ---- */

/* fallS: the drop's fall time (the impact is at s = fallS). Returns { durationS, releaseAtS, impactAtS, outAtS,
   fallS, knots: [{ t, s, m }] } (a monotone piecewise cubic: times, drop seconds, rates). */
function planReplayTimeline(fallS,cfg){
  const durationS=Math.min(cfg.maxS,Math.max(cfg.minS,cfg.durationS));
  const middle=durationS-cfg.inS-cfg.outS;
  const fallReal=middle*cfg.fallShare;
  const releaseAt=cfg.inS,impactAt=cfg.inS+fallReal;
  const T=Math.max(0.05,fallS);
  const slowScene=Math.min(cfg.slowSceneS,T*0.5);
  const slowReal=Math.min(slowScene/cfg.slowRate,fallReal*0.6);
  const slowRate=slowScene/slowReal;
  const leadRate=cfg.leadS/cfg.inS;
  const knots=[
    {t:0,s:-cfg.leadS,m:leadRate},
    {t:releaseAt,s:0,m:leadRate},
    {t:impactAt-slowReal,s:T-slowScene,m:slowRate},
    {t:impactAt,s:T,m:slowRate},
    {t:durationS,s:T+(durationS-impactAt)*cfg.afterRate,m:1},
  ];
  monotoneKnots(knots);
  return {durationS,releaseAtS:releaseAt,impactAtS:impactAt,outAtS:durationS-cfg.outS,fallS:T,knots};
}

/* Fritsch-Carlson: slopes scaled down where a segment would overshoot, so drop time never runs backward. */
function monotoneKnots(knots){
  for(let pass=0;pass<3;pass++){
    for(let i=0;i<knots.length-1;i++){
      const a=knots[i],b=knots[i+1],chord=(b.s-a.s)/(b.t-a.t);
      if(chord<=0){a.m=0;b.m=0;continue;}
      const alpha=a.m/chord,beta=b.m/chord,r=alpha*alpha+beta*beta;
      if(r>9){const k=3/Math.sqrt(r);a.m=k*alpha*chord;b.m=k*beta*chord;}
    }
  }
}

/* Drop seconds at tau real seconds into the replay. */
function replaySceneTime(tl,tau){
  return replayKnotsAt(tl.knots,tau);
}

/* A piecewise cubic through knots [{ t, s, m }] (value s and slope m at time t) at t = tau, straight beyond its ends. */
function replayKnotsAt(k,tau){
  if(tau<=k[0].t)return k[0].s+(tau-k[0].t)*k[0].m;
  for(let i=0;i<k.length-1;i++){
    const a=k[i],b=k[i+1];
    if(tau<=b.t){const h=b.t-a.t;return replayHermite(a.s,b.s,a.m,b.m,h,(tau-a.t)/h);}
  }
  const z=k[k.length-1];
  return z.s+(tau-z.t)*z.m;
}

/* How far the replay camera has taken over from the pilot's view at tau (0 .. 1 .. 0). */
function replayCameraWeight(tl,tau,cfg){
  return replaySmoother(tau/cfg.inS)*replaySmoother((tl.durationS-tau)/cfg.outS);
}

/* ---- the ghost of the pass, and the water ---- */

/* The aircraft's path from the release (relPos, relVel: [x, y, z] arrays) to where it is now (endPos, endVel), which it
   reached fallS after the release: a cubic with the right position and velocity at both ends. */
function planReplayGhost(relPos,relVel,endPos,endVel,fallS){
  return {relPos:relPos.slice(),relVel:relVel.slice(),endPos:endPos.slice(),endVel:endVel.slice(),fallS:Math.max(0.05,fallS)};
}

/* Where the ghost is at drop second s ({ x, y, z } into out) and how far it has turned from the attitude at the release
   to the one now (out.turn, 0..1). */
function replayGhostAt(g,s,out){
  const T=g.fallS;
  if(s<=0){
    out.x=g.relPos[0]+g.relVel[0]*s;out.y=g.relPos[1]+g.relVel[1]*s;out.z=g.relPos[2]+g.relVel[2]*s;out.turn=0;
  }else if(s>=T){
    const d=s-T;
    out.x=g.endPos[0]+g.endVel[0]*d;out.y=g.endPos[1]+g.endVel[1]*d;out.z=g.endPos[2]+g.endVel[2]*d;out.turn=1;
  }else{
    const u=s/T;
    out.x=replayHermite(g.relPos[0],g.endPos[0],g.relVel[0],g.endVel[0],T,u);
    out.y=replayHermite(g.relPos[1],g.endPos[1],g.relVel[1],g.endVel[1],T,u);
    out.z=replayHermite(g.relPos[2],g.endPos[2],g.relVel[2],g.endVel[2],T,u);
    out.turn=u*u*(3-2*u);
  }
  return out;
}

/* How visible the ghost is at drop second s: fades in at the start and out as it reaches the aircraft at the impact. */
function replayGhostOpacity(g,s,leadS,cfg){
  const fadeIn=replayStep(-leadS,-leadS+cfg.ghostFadeInS,s);
  const fadeOut=1-replayStep(g.fallS-cfg.ghostFadeOutS,g.fallS,s);
  return cfg.ghostOpacity*Math.min(fadeIn,fadeOut);
}

/* The middle of the falling water at drop second s ({ x, y, z, vx, vy, vz }): the drop model's own path, held at the
   release point before it and at the impact after it. */
function replayWaterAt(release,impact,s,dropCfg,out){
  if(s>=impact.t){dropAt(release,impact.t,dropCfg,out);out.x=impact.x;out.y=impact.y;out.z=impact.z;return out;}
  return dropAt(release,Math.max(0,s),dropCfg,out);
}

/* ---- the camera ---- */

/* What the camera frames: the fall (from the release to the wet patch) and, after the impact, the fire and the splash.
   scene: { fire, impact, release, fireRadiusM, footHalfLengthM }. Returns { fall: { x, z, y, distM }, after: { x, z,
   y, distM } }: the middle of each (y the ground there) and how far out the camera stands for it. */
function replayFraming(scene,groundAt,cfg){
  const f=scene.fire,i=scene.impact,r=scene.release;
  const dist=m=>Math.min(cfg.maxDistM,Math.max(cfg.minDistM,m));
  const ax=(f.x+i.x)/2,az=(f.z+i.z)/2,half=Math.hypot(f.x-i.x,f.z-i.z)/2;
  const afterR=Math.max(half+scene.fireRadiusM+10,half+scene.footHalfLengthM);
  // the fall: around the impact, a quarter of the way toward the release (the aim follows the water up there), and
  // the fire too when the water misses it: the middle of the box holding the fire and that stretch of the fall
  const qx=i.x+(r.x-i.x)*0.5,qz=i.z+(r.z-i.z)*0.5;
  const fx=(Math.min(i.x,qx,f.x)+Math.max(i.x,qx,f.x))/2,fz=(Math.min(i.z,qz,f.z)+Math.max(i.z,qz,f.z))/2,fallY=groundAt(fx,fz);
  const toFire=Math.hypot(f.x-fx,f.z-fz)+scene.fireRadiusM+10;
  const fallR=Math.max(Math.hypot(r.x-i.x,r.z-i.z)*0.6+scene.footHalfLengthM*0.3,(r.y-Math.min(fallY,i.y))*0.8,afterR*0.8,toFire*1.2);
  return {
    fall:{x:fx,z:fz,y:fallY,distM:dist(fallR*cfg.fallDistPerM)},
    after:{x:ax,z:az,y:groundAt(ax,az),distM:dist(afterR*cfg.afterDistPerM)},
  };
}

/* Bearing (rad, clockwise from north) of the point (x, z) seen from (cx, cz). */
function replayBearing(cx,cz,x,z){return Math.atan2(x-cx,-(z-cz));}

/* The orbit's bearing offset from the pilot's view (rad, in the orbit's direction): through releaseDeg at the release,
   impactDeg at the impact and endDeg where it eases back (a monotone cubic through them), carried on straight before
   and after. Returns its knots for replayOrbitOffset. */
function planReplayOrbit(tl,cfg){
  const D=Math.PI/180;
  const knots=[{t:cfg.inS,s:cfg.releaseDeg*D,m:0},{t:tl.impactAtS,s:cfg.impactDeg*D,m:0},{t:tl.outAtS,s:cfg.endDeg*D,m:0}];
  const c0=(knots[1].s-knots[0].s)/(knots[1].t-knots[0].t),c1=(knots[2].s-knots[1].s)/(knots[2].t-knots[1].t);
  knots[0].m=c0;knots[1].m=(c0+c1)/2;knots[2].m=c1;
  monotoneKnots(knots);
  return knots;
}
function replayOrbitOffset(plan,tau){
  return replayKnotsAt(plan.orbitKnots,tau);
}

/* The camera before any raise for the ground, at tau, into out: { px, py, pz, lx, ly, lz, ux, uy, uz, w }. */
function replayRawCamera(plan,tau,cfg,out){
  const tl=plan.timeline,fr=plan.framing,from=plan.from;
  const w=replayCameraWeight(tl,tau,cfg);
  // from framing the fall to framing the fire and the splash, around the impact
  const k=replayStep(tl.impactAtS-0.7,tl.impactAtS+1.1,tau);
  const cx=replayLerp(fr.fall.x,fr.after.x,k),cz=replayLerp(fr.fall.z,fr.after.z,k),cy=replayLerp(fr.fall.y,fr.after.y,k);
  const d=replayLerp(fr.fall.distM,fr.after.distM,k);
  const theta=plan.fromBearing+plan.dir*replayOrbitOffset(plan,tau);
  const e=cfg.elevationDeg*Math.PI/180;
  const ox=cx+Math.sin(theta)*d*Math.cos(e),oz=cz-Math.cos(theta)*d*Math.cos(e),oy=cy+d*Math.sin(e);
  // the aim: the middle of what is framed, pulled toward the water while it falls
  const s=replaySceneTime(tl,tau),water=replayWaterAt(plan.release,plan.impact,s,plan.dropCfg,plan.scratch);
  const pull=cfg.cloudLookShare*(1-replayStep(tl.impactAtS-0.2,tl.impactAtS+1.0,tau));
  const fx=cx,fy=cy+cfg.lookUpM,fz=cz;
  const lx=replayLerp(fx,water.x,pull),ly=replayLerp(fy,water.y,pull),lz=replayLerp(fz,water.z,pull);
  out.px=replayLerp(from.pos[0],ox,w);out.py=replayLerp(from.pos[1],oy,w);out.pz=replayLerp(from.pos[2],oz,w);
  out.lx=replayLerp(from.look[0],lx,w);out.ly=replayLerp(from.look[1],ly,w);out.lz=replayLerp(from.look[2],lz,w);
  const ux=replayLerp(from.up[0],0,w),uy=replayLerp(from.up[1],1,w),uz=replayLerp(from.up[2],0,w),ul=Math.hypot(ux,uy,uz)||1;
  out.ux=ux/ul;out.uy=uy/ul;out.uz=uz/ul;out.w=w;
  return out;
}

/* How much the raw camera must be raised at this sample: above the ground by the margin, and its line to the aim
   clear of the ground (both only as far as the replay has taken over from the pilot's view). */
function replayLiftNeeded(c,groundAt,cfg){
  const margin=replayLerp(cfg.chaseClearM,cfg.clearM,c.w);
  let need=groundAt(c.px,c.pz)+margin-c.py;
  if(c.w>0.5){
    for(let f=cfg.sightFromShare;f<0.96;f+=0.1){
      const qx=c.lx+(c.px-c.lx)*f,qz=c.lz+(c.pz-c.lz)*f;
      const wantY=c.ly+(groundAt(qx,qz)+cfg.sightClearM-c.ly)/f;
      need=Math.max(need,wantY-c.py);
    }
  }
  return Math.min(cfg.maxLiftM,Math.max(0,need));
}

/* Held over liftHoldSamples to each side, then averaged twice over liftBlurSamples: smooth, and never under what
   any sample needed (2 x blur <= hold). */
function smoothLift(lift,cfg){
  const n=lift.length,held=new Float64Array(n),hold=cfg.liftHoldSamples;
  for(let i=0;i<n;i++){let m=0;for(let j=Math.max(0,i-hold);j<=Math.min(n-1,i+hold);j++)m=Math.max(m,lift[j]);held[i]=m;}
  return boxBlur(boxBlur(held,cfg.liftBlurSamples),cfg.liftBlurSamples);
}
function boxBlur(a,r){
  const n=a.length,out=new Float64Array(n);
  for(let i=0;i<n;i++){let sum=0,count=0;for(let j=i-r;j<=i+r;j++){sum+=a[Math.min(n-1,Math.max(0,j))];count++;}out[i]=sum/count;}
  return out;
}

/* Plans the camera for one orbit direction (dir +1 clockwise, -1 the other way): samples every cfg.sampleS of the
   replay, raised where needed. Returns { dir, cost, samples: Float64Array of 10 per sample, n, stepS }. */
function planReplayCameraPath(plan,dir,groundAt,cfg){
  plan.dir=dir;
  const n=Math.ceil(plan.timeline.durationS/cfg.sampleS)+1,stepS=plan.timeline.durationS/(n-1);
  const raw=[],lift=new Float64Array(n);
  // the raise is applied in proportion to how far the replay has the camera (w), so the eases start and end exactly
  // in the pilot's view and move as smoothly as the rest; what is smoothed is the raise per unit of w
  for(let i=0;i<n;i++){
    const c=replayRawCamera(plan,i*stepS,cfg,{});raw.push(c);
    lift[i]=Math.min(cfg.maxLiftM,replayLiftNeeded(c,groundAt,cfg)/Math.max(c.w,0.05));
  }
  const smooth=smoothLift(lift,cfg),samples=new Float64Array(n*10);
  let cost=0;
  for(let i=0;i<n;i++){
    const c=raw[i],up=smooth[i]*c.w,o=i*10;
    cost+=up;
    samples[o]=c.px;samples[o+1]=c.py+up;samples[o+2]=c.pz;
    samples[o+3]=c.lx;samples[o+4]=c.ly;samples[o+5]=c.lz;
    samples[o+6]=c.ux;samples[o+7]=c.uy;samples[o+8]=c.uz;samples[o+9]=c.w;
  }
  return {dir,cost,samples,n,stepS};
}

/* The camera at tau into out: { px, py, pz (where it is), lx, ly, lz (what it aims at), ux, uy, uz (its up), w (how
   far the replay has taken over) }, a smooth curve through the planned samples (Catmull-Rom). */
function replayCameraAt(path,tau,out){
  const n=path.n,x=Math.min(n-1,Math.max(0,tau/path.stepS));
  const i=Math.min(n-2,Math.floor(x)),u=x-i,a=path.samples;
  const i0=Math.max(0,i-1)*10,i1=i*10,i2=(i+1)*10,i3=Math.min(n-1,i+2)*10;
  const keys=['px','py','pz','lx','ly','lz','ux','uy','uz','w'];
  for(let k=0;k<10;k++){
    const p0=a[i0+k],p1=a[i1+k],p2=a[i2+k],p3=a[i3+k];
    out[keys[k]]=replayHermite(p1,p2,(p2-p0)/2,(p3-p1)/2,1,u);
  }
  return out;
}

/* ---- the whole plan ---- */

/* input: { release, impact (water-drop-model.js), verdict (judgeDrop), fire: { x, y, z }, strengthBefore,
   aircraft: { relPos, relVel, pos, vel } ([x, y, z] arrays: at the release and now),
   from: { pos, look, up } (the view the pilot had, [x, y, z] arrays) }. groundAt(x, z): the surface height.
   Returns everything the view needs; pure data. */
function planDropReplay(input,groundAt,cfg,dropCfg){
  const caption=dropReplayCaption(input.verdict,dropCfg);
  const timeline=planReplayTimeline(input.impact.t,cfg);
  const scene={fire:input.fire,impact:input.impact,release:input.release,fireRadiusM:dropCfg.fireRadiusM,footHalfLengthM:dropCfg.footHalfLengthM};
  const framing=replayFraming(scene,groundAt,cfg);
  const plan={
    kind:caption.kind,caption,timeline,framing,dropCfg,
    release:input.release,impact:input.impact,fire:input.fire,verdict:input.verdict,
    before:input.strengthBefore,after:input.verdict.strength,coverage:input.verdict.coverage,
    from:input.from,fromBearing:replayBearing(framing.after.x,framing.after.z,input.from.pos[0],input.from.pos[2]),
    orbitKnots:planReplayOrbit(timeline,cfg),
    ghost:planReplayGhost(input.aircraft.relPos,input.aircraft.relVel,input.aircraft.pos,input.aircraft.vel,input.impact.t),
    cells:dropReplayCells(input.fire,input.impact,input.verdict.miss,dropCfg),
    scratch:{x:0,y:0,z:0,vx:0,vy:0,vz:0},
    dir:1,camera:null,
  };
  // round the side that needs the camera raised less
  const a=planReplayCameraPath(plan,1,groundAt,cfg),b=planReplayCameraPath(plan,-1,groundAt,cfg);
  const best=b.cost<a.cost?b:a;
  plan.dir=best.dir;plan.camera=best;
  return plan;
}
