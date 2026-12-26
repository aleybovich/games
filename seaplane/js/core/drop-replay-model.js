'use strict';
/* js/core/drop-replay-model.js: the water bomber's drop replay, pure logic (no DOM, no BABYLON, no sim; unit-tested in
   Node). When a drop lands the flight pauses and a short replay shows it (ARCHITECTURE 4.6, 4.23): the aircraft flying
   the pass and the water leaving its belly, falling and coming down, and what it did to the fire. Everything here is
   planned once, when the replay starts:
   - the timeline: real seconds of the replay (tau) to seconds of the drop (s, 0 at the release): the aircraft
     coming up to the release, the fall sped up where it is high and slowed to half speed into the impact, then the
     fire's response at normal speed;
   - the camera: a quick dip to black and a cut from the pilot's view to a camera standing beside the track just past
     the release, which the aircraft flies past close by; it follows the water down to the fire, then circles the fire
     and the splash, and dips to black again to cut back to the pilot's view. It is never below the ground plus a
     margin and is raised where the ground would hide the scene;
   - the aircraft: the one the pilot flies stays frozen where it is; a copy flies the pass from before the release to
     past where the aircraft is now, and the two change places at the cuts (in the black), so the aircraft is never
     seen twice nor seen to jump;
   - the fire: how strongly each part of it burns, smokes and steams at each moment, from the drop's verdict.
   The water is the drop model's own (water-drop-model.js: dropAt, the wet patch, the fire's sample points), so the
   replay shows the drop that was scored. Drawn by js/core/drop-replay-view.js. Needs water-drop-model.js. */

function defaultDropReplayConfig(){
  return {
    durationS:5.6,        // the whole replay, real seconds ...
    minS:5,maxS:7,        // ... kept within these
    // the cuts: a quick dip to black, the cut in the middle of it (the aircraft and its copy change places there)
    cutInS:0.22,          // the cut from the pilot's view to the pass, this long into the replay ...
    cutOutS:0.22,         // ... and the cut back to the pilot's view, this long before its end
    blackHoldS:0.08,      // the screen is all black this long around each cut ...
    fadeS:0.16,           // ... and fades to and from black over this long on each side
    inS:0.8,              // the release this long into the replay (the aircraft coming up to it after the cut) ...
    outS:0.4,             // ... and the fire's response ends this long before the end (the dip and the pilot's view)
    leadS:0.8,            // drop seconds before the release at the start (it plays at about real time up to it)
    fallShare:0.55,       // share of the time between the two that the fall gets (the fire's response the rest)
    slowRate:0.5,         // the fall's last moments play at this speed ...
    slowSceneS:0.45,      // ... for this many drop seconds before the impact
    afterRate:0.8,        // mean speed after the impact (it ramps from slowRate up to 1)
    // the pass: a camera standing beside the track just past the release, a little below the aircraft
    passAheadM:24,        // along the track from the release point ...
    passSideM:34,         // ... to the side of it ...
    passUpM:-4,           // ... and this far above the aircraft's height
    downwindCost:1500,    // the side the fire's smoke drifts toward costs this much more (lift units): the column leans
                          // away from the camera instead of over it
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
    flameOutS:0.3,        // the flames the water reaches collapse within this long ...
    captionAfterS:0.4,    // ... and the verdict comes up this long after the impact (once they are visibly out)
    scarAfterS:0.2,       // the burnt trees show as charred trunks from this long after the impact (in the steam)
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
   steam: the steam rising off the wet part where it burned (a puff, then dying away); embers: a few embers still
   glowing on the ground where the flames have just died; smoulder: the thin smoke still rising here and there from
   the burnt ground once its flames are out; wetGround: the wet patch showing.
   (The ground under the fire is scorched all along: it has been burning a while.) */
function replayFireAt(kind,u,before,after,cfg,out){
  out.wetFlame=before;out.dryFlame=before;out.darkSmoke=before;out.steam=0;out.embers=0;out.smoulder=0;out.wetGround=0;
  if(u<0)return out;
  out.wetGround=replayStep(0,0.8,u);
  if(kind==='miss')return out;
  const k=cfg.flameOutS;
  out.steam=u<cfg.steamPeakS?u/cfg.steamPeakS:Math.exp(-(u-cfg.steamPeakS)/cfg.steamDecayS);
  out.wetFlame=before*(1-replayStep(0,k*0.85,u));
  out.embers=replayStep(0,k*0.6,u)*(1-replayStep(k,k+2.5,u));
  out.smoulder=replayStep(k*0.75,k+0.8,u);
  if(kind==='out'){
    out.dryFlame=before*(1-replayStep(0.1*k,k,u)); // the rest is smothered a moment later
    out.darkSmoke=before*(1-replayStep(0,2*k,u));
  }else{
    out.dryFlame=replayLerp(before,after,replayStep(0.2*k,1.5*k,u));
    out.darkSmoke=replayLerp(before,after,replayStep(0,3*k,u));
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
  return {durationS,releaseAtS:releaseAt,impactAtS:impactAt,outAtS:durationS-cfg.cutOutS,fallS:T,knots};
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

/* Whether the replay's camera has the shot at tau (1) or the pilot's view (0): it cuts from one to the other. */
function replayCameraWeight(tl,tau,cfg){
  return tau>=cfg.cutInS&&tau<tl.durationS-cfg.cutOutS?1:0;
}

/* How black the screen is at tau (0 .. 1): a quick dip around each cut, all black at the cut itself. */
function replayBlackAt(tl,tau,cfg){
  let b=0;
  for(const c of [cfg.cutInS,tl.durationS-cfg.cutOutS]){
    const d=Math.abs(tau-c)-cfg.blackHoldS/2;
    b=Math.max(b,d<=1e-9?1:replayClamp01(1-d/cfg.fadeS));
  }
  return b;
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
   replay), from cut to cut. Outside it the aircraft is seen frozen where it is. */
function replayPlaneShown(tl,cfg){
  return {fromS:cfg.cutInS,toS:tl.durationS-cfg.cutOutS};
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
  const sweep=replaySmoother((tau-tl.impactAtS+0.15)/(tl.outAtS-tl.impactAtS+0.15))*cfg.sweepDeg*Math.PI/180;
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

/* The camera before any raise for the ground, at tau, into out: { px, py, pz, lx, ly, lz, ux, uy, uz, w } and the
   replay's aim { ax, ay, az } (what the raise keeps in sight): the pilot's view before the first cut and after the
   second, the replay's own between them. */
const REPLAY_SCENE={px:0,py:0,pz:0,ax:0,ay:0,az:0};
function replayRawCamera(plan,tau,cfg,out){
  const from=plan.from,w=replayCameraWeight(plan.timeline,tau,cfg);
  out.w=w;
  if(w===0){
    out.px=from.pos[0];out.py=from.pos[1];out.pz=from.pos[2];
    out.lx=out.ax=from.look[0];out.ly=out.ay=from.look[1];out.lz=out.az=from.look[2];
    out.ux=from.up[0];out.uy=from.up[1];out.uz=from.up[2];
    return out;
  }
  const sc=replayScenePose(plan,tau,cfg,REPLAY_SCENE);
  out.px=sc.px;out.py=sc.py;out.pz=sc.pz;
  out.lx=out.ax=sc.ax;out.ly=out.ay=sc.ay;out.lz=out.az=sc.az;
  out.ux=0;out.uy=1;out.uz=0;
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
  // only the replay's own camera is raised: the pilot's view, before and after the cuts, is left exactly as it was
  for(let i=0;i<n;i++){
    const c=replayRawCamera(plan,i*stepS,cfg,{});raw.push(c);
    lift[i]=c.w>0?replayLiftNeeded(c,groundAt,cfg):0;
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
  // the smoke drifting toward the camera would hang over the whole shot
  const d=plan.drift,dl=d?Math.hypot(d[0],d[1]):0;
  if(dl>0.1){
    const ox=p.x-plan.fire.x,oz=p.z-plan.fire.z,ol=Math.hypot(ox,oz)||1;
    cost+=cfg.downwindCost*Math.max(0,(ox*d[0]+oz*d[1])/(ol*dl));
  }
  return {side,dir,cost,samples,n,stepS,pass:plan.pass,cutInS:cfg.cutInS,cutOutS:plan.timeline.durationS-cfg.cutOutS};
}

/* The camera at tau into out: { px, py, pz (where it is), lx, ly, lz (what it aims at), ux, uy, uz (its up), w (1:
   the replay's camera, 0: the pilot's view) }, a smooth curve through the planned samples (Catmull-Rom) that never
   reaches across a cut: on each side of one it holds to its own side's samples. */
const REPLAY_KEYS=['px','py','pz','lx','ly','lz','ux','uy','uz','w'];
function replayCameraAt(path,tau,out){
  const n=path.n,x=Math.min(n-1,Math.max(0,tau/path.stepS));
  const i=Math.min(n-2,Math.floor(x)),u=x-i,a=path.samples;
  const i0=Math.max(0,i-1)*10,i1=i*10,i2=(i+1)*10,i3=Math.min(n-1,i+2)*10;
  const w1=a[i1+9],w2=a[i2+9];
  if(w1!==w2){ // a cut between these two samples: the side tau is on, as it is there
    const side=tau>=path.cutInS&&tau<path.cutOutS?1:0,o=w1===side?i1:i2;
    for(let k=0;k<10;k++)out[REPLAY_KEYS[k]]=a[o+k];
    return out;
  }
  const same0=a[i0+9]===w1,same3=a[i3+9]===w2;
  for(let k=0;k<10;k++){
    const p1=a[i1+k],p2=a[i2+k],p0=same0?a[i0+k]:p1,p3=same3?a[i3+k]:p2;
    out[REPLAY_KEYS[k]]=replayHermite(p1,p2,(p2-p0)/2,(p3-p1)/2,1,u);
  }
  return out;
}

/* ---- the whole plan ---- */

/* input: { release, impact (water-drop-model.js), verdict (judgeDrop), fire: { x, y, z }, strengthBefore,
   aircraft: { relPos, relVel, pos, vel } ([x, y, z] arrays: at the release and now),
   from: { pos, look, up } (the view the pilot had, [x, y, z] arrays), drift: [x, z] the smoke's drift (m/s; optional) }. groundAt(x, z): the surface height.
   Returns everything the view needs; pure data. */
function planDropReplay(input,groundAt,cfg,dropCfg){
  const caption=dropReplayCaption(input.verdict,dropCfg);
  const timeline=planReplayTimeline(input.impact.t,cfg);
  const scene={fire:input.fire,impact:input.impact,fireRadiusM:dropCfg.fireRadiusM,footHalfLengthM:dropCfg.footHalfLengthM};
  const plan={
    kind:caption.kind,caption,timeline,framing:replayFraming(scene,groundAt,cfg),dropCfg,
    release:input.release,impact:input.impact,fire:input.fire,verdict:input.verdict,
    before:input.strengthBefore,after:input.verdict.strength,coverage:input.verdict.coverage,
    from:input.from,drift:input.drift||null,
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
