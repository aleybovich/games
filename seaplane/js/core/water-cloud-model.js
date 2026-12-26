'use strict';
/* js/core/water-cloud-model.js: how the water bomber's load looks in the air, pure logic (no DOM, no BABYLON; unit-tested
   in Node). The drop model (water-drop-model.js) answers where the load as a whole is and where it lands; this answers
   where each part of it is, so that it can be drawn like the real thing (ARCHITECTURE 4.23, "The water"):

   - The 600 L leave the belly doors in about 0.8 s, as a coherent slug laid out along the track behind the aircraft
     (the gate is open while the aircraft flies some 40 m).
   - The air hitting the slug at 40..50 m/s shreds it: it stays whole for about (D/U)·sqrt(rho_water/rho_air) =
     (0.6 m / 50 m/s)·29 = 0.35 s, its leading edge flattens and tears into sheets, ligaments and drops, and within
     about a second it is all drops (Weber number rho_air·U²·D/sigma ~ 2·10^4: catastrophic break-up).
   - What comes out is rain (1..5 mm drops, falling at 4..9 m/s) and a fine mist (drops under 0.3 mm, the largest that
     survive We ~ 12 at 50 m/s, falling at 1 m/s or less). The rain carries on along the drop model's path and falls out
     on the wet patch; the mist loses its speed at once, trails behind and above the load and drifts with the wind.
   - So the cloud is long along the track (the slug's 40 m, growing to the wet patch's 110 m) and narrower across it
     (1.6 m to 60 m), densest at its leading, lower edge and thinning to spray at its top and tail.

   A parcel is one part of the load: (a, c) where it lands in the wet patch (a along the track, c across it, both in the
   unit disc) and h how far up the cloud it rides (0 the leading edge, 1 the top of the tail). Every parcel follows the
   drop model's own path, released a little earlier or later (the gate is open a while) and a little behind (the tail
   lags), spreading out as the slug breaks up, so that it lands exactly on its point of the wet patch the scoring uses.
   Drawn by js/core/water-cloud-view.js (in flight and in the drop replay). Needs water-drop-model.js. */

function defaultWaterCloudConfig(){
  return {
    parcels:110,         // parts of the load followed one by one
    flowS:0.8,           // the gate is open this long (600 L at about 750 L/s through the belly doors)
    flowShareMax:0.6,    // the stream laid along the track is at most this share of the wet patch's length
    breakupS:0.35,       // the slug holds together this long (D/U·sqrt(rho_w/rho_a): 0.6 m, 50 m/s) ...
    shredS:1.1,          // ... and is all ligaments and drops at this age
    slugWidthM:1.6,      // the stream's width as it leaves the doors
    lagShare:0.3,        // the top of the cloud trails its leading edge by up to this share of the fall time
    mistShare:0.08,      // share of the parcels' particles that are shed as mist
    seed:20260,          // the parcels are always the same ones (the replay and the flight draw the same cloud)
  };
}

/* ---- small helpers ---- */
function cloudClamp01(x){return x<0?0:x>1?1:x;}
function cloudStep(e0,e1,x){const t=cloudClamp01((x-e0)/(e1-e0));return t*t*(3-2*t);}
// a small deterministic random sequence (0..1)
function cloudRandom(seed){
  let a=seed|0;
  return ()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
}

/* ---- the plan of one drop's cloud ---- */

/* release, impact: the drop model's (dropRelease, dropImpact). Returns the cloud: the numbers every parcel needs and
   the parcels themselves (Float32Array, 4 per parcel: a, c, h, j: where it lands along and across, how far up the
   cloud it rides, and a jitter 0..1). */
function planWaterCloud(release,impact,dropCfg,cfg){
  const speed=Math.max(1,Math.hypot(release.vx,release.vz));
  const L=dropCfg.footHalfLengthM,W=dropCfg.footHalfWidthM;
  const flowHalfM=Math.min(speed*cfg.flowS/2,cfg.flowShareMax*L);
  const T=Math.max(0.05,impact.t);
  const n=cfg.parcels,parcels=new Float32Array(n*4),rnd=cloudRandom(cfg.seed);
  for(let i=0;i<n;i++){
    // spread evenly over the wet patch (a sunflower, so even few parcels cover it), the rest at random
    const r=Math.sqrt((i+0.5)/n),ang=i*2.399963229728653;
    parcels[i*4]=r*Math.cos(ang);
    parcels[i*4+1]=r*Math.sin(ang);
    parcels[i*4+2]=Math.pow(rnd(),1.6); // most of the water rides low in the cloud, at its leading edge
    parcels[i*4+3]=rnd();
  }
  return {
    release,impact,T,speed,
    trackX:impact.trackX,trackZ:impact.trackZ,
    flowHalfM,flowHalfS:flowHalfM/speed,
    spreadAlongM:L-flowHalfM,spreadCrossM:W,
    lagMaxS:cfg.lagShare*T,
    n,parcels,
  };
}

/* How far a parcel riding h up the cloud has spread toward its point of the wet patch (0..1) at u = its share of the
   fall (T: the fall's length, ageS: seconds since it left the doors): nothing while the slug holds together, then
   steadily as it breaks up and falls, the leading edge (h 0) a little ahead of the tail. */
function waterCloudSpread(u,h,ageS,T,cfg){
  const spread=Math.pow(cloudClamp01(u),1+0.4*h);
  return spread*cloudStep(0,Math.min(cfg.shredS,T),ageS);
}

/* How far the slug has broken up at ageS seconds after leaving the doors (0 whole .. 1 all drops). */
function waterCloudBreakup(ageS,cfg){
  return cloudStep(cfg.breakupS*0.4,cfg.shredS,ageS);
}

/* Parcel i at drop second s (0 at the release the drop model uses). Writes into out: x, y, z (m), vx, vy, vz (m/s),
   state (0 still in the tank, 1 falling, 2 landed), breakup (0..1), h (how far up the cloud), j (its jitter) and
   ageS (seconds since it left the doors). */
const CLOUD_PATH={x:0,y:0,z:0,vx:0,vy:0,vz:0};
function waterParcelAt(cloud,i,s,dropCfg,cfg,out){
  const P=cloud.parcels,a=P[i*4],c=P[i*4+1],h=P[i*4+2],j=P[i*4+3];
  out.h=h;out.j=j;
  const delta=a*cloud.flowHalfS; // the gate was open around the release: the front of the patch left last
  const age=s-delta;
  out.ageS=age;
  if(age<0){out.state=0;out.breakup=0;return waterParcelPlace(cloud,0,delta,0,0,1,dropCfg,out);}
  const T=cloud.T,u=Math.min(1,age/T);
  // the tail lags the leading edge: it is where the leading edge was a moment ago (the lag grows smoothly and never
  // faster than time, so the parcel never moves backward along its path)
  const lag=h*cloud.lagMaxS*cloudStep(0,1,u);
  const rate=1-(age<T?h*cloud.lagMaxS*6*u*(1-u)/T:0);
  const pathS=Math.max(0,age-lag);
  out.breakup=waterCloudBreakup(age,cfg);
  out.state=pathS>=T?2:1;
  const spread=waterCloudSpread(pathS/T,h,age,T,cfg);
  const slug=(j-0.5)*cfg.slugWidthM*(1-spread);
  return waterParcelPlace(cloud,Math.min(pathS,T),delta,a*cloud.spreadAlongM*spread,c*cloud.spreadCrossM*spread+slug,rate,dropCfg,out);
}

// The drop model's path at pathS, shifted along the track by the gate's delay and out by (along, cross) metres; its
// velocity scaled by rate (how fast the parcel moves along the path).
function waterParcelPlace(cloud,pathS,delta,along,cross,rate,dropCfg,out){
  const r=cloud.release,p=dropAt(r,pathS,dropCfg,CLOUD_PATH);
  const tx=cloud.trackX,tz=cloud.trackZ;
  out.x=p.x+r.vx*delta+along*tx-cross*tz;
  out.z=p.z+r.vz*delta+along*tz+cross*tx;
  out.y=p.y; // level flight: the doors are at the same height all the while they are open
  out.vx=p.vx*rate;out.vy=p.vy*rate;out.vz=p.vz*rate;
  return out;
}

/* Where parcel i comes down: { along, cross } from the middle of the wet patch (m), the point of the patch it was
   planned for. (With level ground; on a slope it lands a little earlier or later on the same line.) */
function waterParcelTarget(cloud,i,out){
  const P=cloud.parcels;
  out.along=P[i*4]*(cloud.flowHalfM+cloud.spreadAlongM);
  out.cross=P[i*4+1]*cloud.spreadCrossM;
  return out;
}

/* The share of the parcels' particles shed as mist at ageS: most while the slug is being torn up (the air hits it
   hardest then), a little all the way down. */
function waterMistShare(ageS,cfg){
  const tearing=cloudStep(cfg.breakupS*0.3,cfg.breakupS,ageS)*(1-cloudStep(cfg.shredS,cfg.shredS*2.5,ageS));
  return cfg.mistShare*(0.4+0.8*tearing);
}
