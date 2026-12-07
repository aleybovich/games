'use strict';
/* js/core/drop-replay-model.js: the water bomber's drop replay, pure logic (no DOM, no THREE, no sim; unit-tested in
   Node). When a drop lands the flight pauses and a short replay shows it (ARCHITECTURE 4.6, 4.23): the aircraft flying
   the pass and the water leaving its belly, falling and coming down, and what it did to the fire. Everything here is
   planned once, when the replay starts:
   - the timeline: real seconds of the replay (tau) to seconds of the drop (s, 0 at the release): a little before the
     release while the camera moves in, the fall sped up where it is high and slowed to half speed into the impact,
     then the fire's response at normal speed;
   - the camera: it tilts up from the pilot's view into the sky, moves there, and comes down on a camera standing
     beside the track just past the release, which the aircraft flies past close by; it follows the water down to the
     fire, then circles the fire and the splash, and goes back to the pilot's view the same way (through the sky). It
     is never below the ground plus a margin and is raised where the ground would hide the scene;
   - the aircraft: the one the pilot flies stays frozen where it is; a copy flies the pass from before the release to
     past where the aircraft is now, and the two change places while the camera looks at the sky (nothing to see of
     either), so the aircraft is never seen twice nor seen to jump;
   - the fire: how strongly each part of it burns, smokes and steams at each moment, from the drop's verdict.
   The water is the drop model's own (water-drop-model.js: dropAt, the wet patch, the fire's sample points), so the
   replay shows the drop that was scored. Drawn by js/core/drop-replay-view.js. Needs water-drop-model.js. */

function defaultDropReplayConfig(){
  return {
    durationS:6.3,        // the whole replay, real seconds ...
    minS:5,maxS:7,        // ... kept within these
    inS:1.0,              // the camera goes from the pilot's view to the replay's over this long ...
    outS:1.1,             // ... and back over this long at the end
    leadS:0.9,            // drop seconds shown before the release, while the camera moves in
    fallShare:0.55,       // share of the time between the two that the fall gets (the fire's response the rest)
    slowRate:0.5,         // the fall's last moments play at this speed ...
    slowSceneS:0.45,      // ... for this many drop seconds before the impact
    afterRate:0.8,        // mean speed after the impact (it ramps from slowRate up to 1)
    // the way in and out: the camera tilts up to the sky, moves while it sees nothing but sky, and tilts down again
    skyDeg:82,            // how far up it looks (all but straight up: nothing on the ground in the shot)
    skyUpShare:0.3,       // it is looking up by this share of the way ...
    skyDownShare:0.42,    // ... and starts down from this share
    skyTurnFrom:0.2,skyTurnTo:0.52, // it turns to its new heading between these shares (while it looks up)
    moveFrom:0.14,moveTo:0.7,      // it moves between these shares
    // the pass: a camera standing beside the track just past the release, a little below the aircraft
    passAheadM:24,        // along the track from the release point ...
    passSideM:34,         // ... to the side of it ...
    passUpM:-4,           // ... and this far above the aircraft's height
    planeBelowM:2.5,      // it aims this far below the aircraft (the water leaving its belly in the shot)
    // then round the fire and the splash
    sweepDeg:150,         // how far the camera circles after the impact
    elevationDeg:15,      // how high above the scene it looks on from
    afterDistPerM:1.9,    // camera distance per metre of the radius of what it frames (the fire and the splash)
    minDistM:95,maxDistM:320,
    clearM:30,            // the camera stays this far above the ground (the tallest trees are about 25 m)
    chaseClearM:1.4,      // what the chase camera keeps (camera.js): the ends of the eases need no more
    sightClearM:6,        // the line from the camera to its aim clears the ground by this much ...
    sightFromShare:0.25,  // ... from this share of the way out from the aim
    maxLiftM:420,         // the camera is never raised more than this
    lookUpM:6,            // the camera aims this far above the middle of the scene
    sampleS:1/30,         // the camera path is planned at this step
    liftHoldSamples:24,   // a raise is held this many samples to each side ...
    liftBlurSamples:12,   // ... and then smoothed over this many (twice), so it never comes too late
    // the fire's response (drop seconds after the impact)
    steamPeakS:0.25,      // the steam bursts up to its peak this soon ...
    steamDecayS:1.0,      // ... then dies away with this time constant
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
   steam: the steam rising off the wet part where it burned (a puff, then dying away); smoulder: the thin smoke still
   rising here and there from the burnt ground once its flames are out; wetGround: the wet patch showing.
   (The ground under the fire is burnt black all along: it has been burning a while.) */
function replayFireAt(kind,u,before,after,cfg,out){
  out.wetFlame=before;out.dryFlame=before;out.darkSmoke=before;out.steam=0;out.smoulder=0;out.wetGround=0;
  if(u<0)return out;
  out.wetGround=replayStep(0,0.8,u);
  if(kind==='miss')return out;
  out.steam=u<cfg.steamPeakS?u/cfg.steamPeakS:Math.exp(-(u-cfg.steamPeakS)/cfg.steamDecayS);
  out.wetFlame=before*(1-replayStep(0.05,1.0,u));
  out.smoulder=replayStep(0.4,1.4,u);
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

/* How far the replay camera has moved from the pilot's view at tau (0 .. 1 .. 0): it moves while it looks at the sky. */
function replayCameraWeight(tl,tau,cfg){
  const span=cfg.moveTo-cfg.moveFrom;
  return replaySmoother((tau/cfg.inS-cfg.moveFrom)/span)*replaySmoother(((tl.durationS-tau)/cfg.outS-cfg.moveFrom)/span);
}

/* ---- the aircraft's pass, and the water ---- */

/* The aircraft's path from the release (relPos, relVel: [x, y, z] arrays) to where it is now (endPos, endVel), which it
   reached fallS after the release: a cubic with the right position and velocity at both ends, straight on beyond. */
function planReplayGhost(relPos,relVel,endPos,endVel,fallS){
  return {relPos:relPos.slice(),relVel:relVel.slice(),endPos:endPos.slice(),endVel:endVel.slice(),fallS:Math.max(0.05,fallS)};
}

/* Where the copy of the aircraft is at drop second s ({ x, y, z } into out) and how far it has turned from the attitude
   at the release to the one now (out.turn, 0..1). */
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

/* When the copy of the aircraft flies the pass and the aircraft itself is hidden: { fromS, toS } (real seconds of the
   replay), the middle of the two looks at the sky. Outside it the aircraft is seen frozen where it is. */
function replayPlaneShown(tl,cfg){
  const mid=(cfg.skyUpShare+cfg.skyDownShare)/2;
  return {fromS:cfg.inS*mid,toS:tl.durationS-cfg.outS*mid};
}

/* The middle of the falling water at drop second s ({ x, y, z, vx, vy, vz }): the drop model's own path, held at the
   release point before it and at the impact after it. */
function replayWaterAt(release,impact,s,dropCfg,out){
  if(s>=impact.t){dropAt(release,impact.t,dropCfg,out);out.x=impact.x;out.y=impact.y;out.z=impact.z;return out;}
  return dropAt(release,Math.max(0,s),dropCfg,out);
}

/* ---- the camera ---- */

/* What the camera circles after the impact: the fire and the splash. scene: { fire, impact, fireRadiusM,
   footHalfLengthM }. Returns { x, z, y, distM }: their middle (y the ground there) and how far out the camera stands. */
function replayFraming(scene,groundAt,cfg){
  const f=scene.fire,i=scene.impact;
  const x=(f.x+i.x)/2,z=(f.z+i.z)/2,half=Math.hypot(f.x-i.x,f.z-i.z)/2;
  const r=Math.max(half+scene.fireRadiusM+10,half+scene.footHalfLengthM);
  return {x,z,y:groundAt(x,z),distM:Math.min(cfg.maxDistM,Math.max(cfg.minDistM,r*cfg.afterDistPerM))};
}

/* Bearing (rad, clockwise from north) of the point (x, z) seen from (cx, cz). */
function replayBearing(cx,cz,x,z){return Math.atan2(x-cx,-(z-cz));}
function replayWrapAngle(a){while(a>Math.PI)a-=2*Math.PI;while(a<-Math.PI)a+=2*Math.PI;return a;}

/* Where the camera of the pass stands, on side `side` (+1 right of the track, -1 left): just past the release point,
   beside the track, a little below the aircraft: { x, y, z }. */
function replayPassPoint(plan,side,cfg){
  const r=plan.ghost.relPos,tx=plan.impact.trackX,tz=plan.impact.trackZ;
  return {x:r[0]+tx*cfg.passAheadM-tz*side*cfg.passSideM,y:r[1]+cfg.passUpM,z:r[2]+tz*cfg.passAheadM+tx*side*cfg.passSideM};
}

/* Where the replay's own camera stands at tau and what it aims at, into out { px, py, pz, ax, ay, az }: at the pass
   point until the water lands, then circling the fire and the splash (from the pass point's bearing, distance and
   height round to the orbit's) in the direction plan.dir. */
const REPLAY_AT={x:0,y:0,z:0,turn:0};
function replayScenePose(plan,tau,cfg,out){
  const tl=plan.timeline,fr=plan.framing,pass=plan.pass,s=replaySceneTime(tl,tau);
  // where it stands: polar around the middle of the fire and the splash
  const k=replayStep(tl.impactAtS-0.15,tl.impactAtS+1.5,tau);
  const sweep=replaySmoother((tau-tl.impactAtS+0.15)/(tl.durationS-tl.impactAtS+0.15))*cfg.sweepDeg*Math.PI/180;
  const theta=pass.bearing+plan.dir*sweep;
  const e=cfg.elevationDeg*Math.PI/180;
  const radius=replayLerp(pass.radius,fr.distM*Math.cos(e),k),height=replayLerp(pass.height,fr.distM*Math.sin(e),k);
  out.px=fr.x+Math.sin(theta)*radius;out.pz=fr.z-Math.cos(theta)*radius;out.py=fr.y+height;
  // what it aims at: the aircraft as it releases, then the falling water, then the fire and the splash
  const plane=replayGhostAt(plan.ghost,s,REPLAY_AT);
  const px=plane.x,py=plane.y-cfg.planeBelowM,pz=plane.z;
  const water=replayWaterAt(plan.release,plan.impact,s,plan.dropCfg,plan.scratch);
  const a1=replayStep(0.1,0.9,s);
  const a2=replayStep(tl.impactAtS-0.8,tl.impactAtS+0.6,tau);
  const mx=replayLerp(px,water.x,a1),my=replayLerp(py,water.y,a1),mz=replayLerp(pz,water.z,a1);
  out.ax=replayLerp(mx,fr.x,a2);out.ay=replayLerp(my,fr.y+cfg.lookUpM,a2);out.az=replayLerp(mz,fr.z,a2);
  return out;
}

/* The direction the camera looks (unit, into out { x, y, z }) at the share u of the way from the pilot's view (u 0:
   d0) to the replay's (u 1: d1): up into the sky, round to the new heading while it looks up, and down again. */
function replaySkyLook(d0,d1,u,cfg,out){
  const up=replaySmoother(u/cfg.skyUpShare),down=replaySmoother((u-cfg.skyDownShare)/(1-cfg.skyDownShare));
  const y0=Math.atan2(d0.x,-d0.z),y1=Math.atan2(d1.x,-d1.z);
  const yaw=y0+replayWrapAngle(y1-y0)*replaySmoother((u-cfg.skyTurnFrom)/(cfg.skyTurnTo-cfg.skyTurnFrom));
  const e=cfg.skyDeg*Math.PI/180;
  const sx=Math.sin(yaw)*Math.cos(e),sy=Math.sin(e),sz=-Math.cos(yaw)*Math.cos(e);
  let x,y,z;
  if(u<=cfg.skyDownShare){x=replayLerp(d0.x,sx,up);y=replayLerp(d0.y,sy,up);z=replayLerp(d0.z,sz,up);}
  else{x=replayLerp(sx,d1.x,down);y=replayLerp(sy,d1.y,down);z=replayLerp(sz,d1.z,down);}
  const l=Math.hypot(x,y,z)||1;
  out.x=x/l;out.y=y/l;out.z=z/l;
  return out;
}

function replayUnit(x,y,z,out){const l=Math.hypot(x,y,z)||1;out.x=x/l;out.y=y/l;out.z=z/l;return out;}

/* The camera before any raise for the ground, at tau, into out: { px, py, pz, lx, ly, lz, ux, uy, uz, w } and the
   replay's aim { ax, ay, az } (what the raise keeps in sight). */
const REPLAY_SCENE={px:0,py:0,pz:0,ax:0,ay:0,az:0},REPLAY_D0={x:0,y:0,z:0},REPLAY_D1={x:0,y:0,z:0},REPLAY_DIR={x:0,y:0,z:0};
function replayRawCamera(plan,tau,cfg,out){
  const tl=plan.timeline,from=plan.from,sc=replayScenePose(plan,tau,cfg,REPLAY_SCENE);
  const w=replayCameraWeight(tl,tau,cfg);
  out.px=replayLerp(from.pos[0],sc.px,w);out.py=replayLerp(from.pos[1],sc.py,w);out.pz=replayLerp(from.pos[2],sc.pz,w);
  out.ax=sc.ax;out.ay=sc.ay;out.az=sc.az;
  // where it looks: the pilot's way, the sky, the replay's aim (and back the same way at the end)
  const fromReach=Math.hypot(from.look[0]-from.pos[0],from.look[1]-from.pos[1],from.look[2]-from.pos[2]);
  const sceneReach=Math.hypot(sc.ax-out.px,sc.ay-out.py,sc.az-out.pz);
  replayUnit(from.look[0]-from.pos[0],from.look[1]-from.pos[1],from.look[2]-from.pos[2],REPLAY_D0);
  replayUnit(sc.ax-out.px,sc.ay-out.py,sc.az-out.pz,REPLAY_D1);
  let u=1;
  if(tau<cfg.inS)u=tau/cfg.inS;
  else if(tau>tl.durationS-cfg.outS)u=(tl.durationS-tau)/cfg.outS;
  const d=u>=1?REPLAY_D1:replaySkyLook(REPLAY_D0,REPLAY_D1,u,cfg,REPLAY_DIR);
  const reach=replayLerp(fromReach,sceneReach,w);
  out.lx=out.px+d.x*reach;out.ly=out.py+d.y*reach;out.lz=out.pz+d.z*reach;
  const ux=replayLerp(from.up[0],0,w),uy=replayLerp(from.up[1],1,w),uz=replayLerp(from.up[2],0,w),ul=Math.hypot(ux,uy,uz)||1;
  out.ux=ux/ul;out.uy=uy/ul;out.uz=uz/ul;out.w=w;
  return out;
}

/* How much the raw camera must be raised at this sample: above the ground by the margin, and its line to the replay's
   aim clear of the ground (both only as far as the replay has taken over from the pilot's view). */
function replayLiftNeeded(c,groundAt,cfg){
  const margin=replayLerp(cfg.chaseClearM,cfg.clearM,c.w);
  let need=groundAt(c.px,c.pz)+margin-c.py;
  if(c.w>0.5){
    for(let f=cfg.sightFromShare;f<0.96;f+=0.1){
      const qx=c.ax+(c.px-c.ax)*f,qz=c.az+(c.pz-c.az)*f;
      const wantY=c.ay+(groundAt(qx,qz)+cfg.sightClearM-c.ay)/f;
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

/* Plans the camera for the pass seen from one side of the track (side +1 its right, -1 its left) and the fire circled
   one way (dir +1 clockwise, -1 the other way): samples every cfg.sampleS of the replay, raised where needed.
   Returns { side, dir, cost, samples: Float64Array of 10 per sample, n, stepS, pass }. */
function planReplayCameraPath(plan,side,dir,groundAt,cfg){
  plan.dir=dir;
  const p=replayPassPoint(plan,side,cfg),fr=plan.framing;
  plan.pass={x:p.x,y:p.y,z:p.z,bearing:replayBearing(fr.x,fr.z,p.x,p.z),radius:Math.hypot(p.x-fr.x,p.z-fr.z),height:p.y-fr.y};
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
  return {side,dir,cost,samples,n,stepS,pass:plan.pass};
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
  const scene={fire:input.fire,impact:input.impact,fireRadiusM:dropCfg.fireRadiusM,footHalfLengthM:dropCfg.footHalfLengthM};
  const plan={
    kind:caption.kind,caption,timeline,framing:replayFraming(scene,groundAt,cfg),dropCfg,
    release:input.release,impact:input.impact,fire:input.fire,verdict:input.verdict,
    before:input.strengthBefore,after:input.verdict.strength,coverage:input.verdict.coverage,
    from:input.from,
    ghost:planReplayGhost(input.aircraft.relPos,input.aircraft.relVel,input.aircraft.pos,input.aircraft.vel,input.impact.t),
    planeShown:replayPlaneShown(timeline,cfg),
    cells:dropReplayCells(input.fire,input.impact,input.verdict.miss,dropCfg),
    scratch:{x:0,y:0,z:0,vx:0,vy:0,vz:0},
    dir:1,side:1,pass:null,camera:null,
  };
  // the side of the track and the way round that need the camera raised least (on a hillside: over the valley)
  let best=null;
  for(const side of [1,-1])for(const dir of [1,-1]){
    const path=planReplayCameraPath(plan,side,dir,groundAt,cfg);
    if(!best||path.cost<best.cost-1e-6)best=path;
  }
  plan.dir=best.dir;plan.side=best.side;plan.camera=best;plan.pass=best.pass;
  return plan;
}
