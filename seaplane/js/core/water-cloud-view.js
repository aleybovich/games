'use strict';
/* js/core/water-cloud-view.js: the water bomber's load drawn in the air, in flight (tasks/water-bomber.js) and in the
   drop replay (drop-replay-view.js), from js/core/water-cloud-model.js (ARCHITECTURE 4.23, "The water"). It uses the
   spray particle system only:
   - the body of the water: small, fairly opaque grey-white particles left on the parcels' paths, each drifting on for
     a moment at a third of its parcel's velocity while it fades, so they draw short streaks along the paths: a dense
     rope as the slug leaves the doors, torn into ligaments and drops, thinning to see-through rain as it spreads;
   - the mist: large, faint particles shed while the slug is torn up, which lose their speed at once (drag 1.6/s, falling
     at 2 m/s), so they trail behind and above the load, drift with the air and linger after the rain has come down;
   - where each parcel comes down: a low burst of drops bouncing off the ground and a little mist rolling out.
   The drop is scored when the middle of the load lands; what is still in the air then (the tail) goes on falling with
   the flight's time (letWaterCloudFall) until it is all down. */

const WATER_CLOUD_CFG=defaultWaterCloudConfig();
const WATER_CLOUD_LOOK={
  bodyPerS:5000,        // particles of the falling water per drop second (some 45 a second on each parcel: streaks)
  bodyLifeS:0.24,       // each stays on for this long (drop seconds) ...
  streakKeep:0.35,      // ... moving on at this share of its parcel's speed: the streaks
  bodyColor:[0.70,0.76,0.81], // water against the light: grey-blue and see-through, not cotton white
  mistColor:[0.80,0.84,0.87],
  mistDragPerS:1.6,     // fine spray (< 0.3 mm) takes up the speed of the air within about half a second ...
  mistFallMs:2,         // ... and falls at about 2 m/s
  splashPerParcel:1,    // drops bouncing up where a parcel comes down ...
  groundMistShare:0.6,  // ... and the share of parcels that leave a little mist rolling out
};

/* A drop's cloud as drawn: the plan, which parcels have come down, and the particles owed to the next frame. */
function createWaterCloud(release,impact){
  const plan=planWaterCloud(release,impact,WATER_DROP_CFG,WATER_CLOUD_CFG);
  return {plan,landed:new Uint8Array(plan.n),down:0,acc:0,p:{x:0,y:0,z:0,vx:0,vy:0,vz:0,state:0,breakup:0,h:0,j:0,ageS:0}};
}

/* Draws the cloud between drop seconds s0 and s1 (0: the release): particles on parcels at moments in between, and
   the parcels that came down meanwhile. groundAt(x, z): the surface height. */
function drawWaterCloud(wc,s0,s1,groundAt){
  if(!(s1>s0))return;
  const plan=wc.plan,p=wc.p,L=WATER_CLOUD_LOOK;
  wc.acc+=(s1-s0)*L.bodyPerS;
  while(wc.acc>=1){
    wc.acc--;
    const s=s0+(s1-s0)*Math.random(),i=(Math.random()*plan.n)|0;
    if(wc.landed[i])continue;
    waterParcelAt(plan,i,s,WATER_DROP_CFG,WATER_CLOUD_CFG,p);
    if(p.state!==1||p.y<groundAt(p.x,p.z))continue;
    if(Math.random()<waterMistShare(p.ageS,WATER_CLOUD_CFG))emitWaterMist(p);
    else emitWaterBody(p,Math.min(1,s/plan.T));
  }
  for(let i=0;i<plan.n;i++){
    if(wc.landed[i])continue;
    waterParcelAt(plan,i,s1,WATER_DROP_CFG,WATER_CLOUD_CFG,p);
    if(p.state===0)continue;
    const g=groundAt(p.x,p.z);
    if(p.state===2||p.y<=g+0.3){wc.landed[i]=1;wc.down++;emitWaterLanding(p,g,i);}
  }
}

/* The rest of the load, from drop second s on, goes on falling with the flight's time (the `frame` event: still while
   the flight is paused) until every parcel is down. A rewind, a reset or a task start lets go of it. */
const fallingClouds=[];
function letWaterCloudFall(wc,s,groundAt){
  if(wc.down<wc.plan.n)fallingClouds.push({wc,s,groundAt});
}
function stepFallingClouds(dt){
  if(!(dt>0))return;
  for(let i=fallingClouds.length-1;i>=0;i--){
    const f=fallingClouds[i],s1=f.s+dt,plan=f.wc.plan;
    drawWaterCloud(f.wc,f.s,s1,f.groundAt);f.s=s1;
    if(f.wc.down>=plan.n||s1>plan.T+plan.lagMaxS+2)fallingClouds.splice(i,1);
  }
}
function dropFallingClouds(){fallingClouds.length=0;}
SIM.on('frame',stepFallingClouds);
SIM.on('rewind',dropFallingClouds);
SIM.on('reset',dropFallingClouds);
SIM.on('task:start',dropFallingClouds);

function cloudJitter(m){return (Math.random()-0.5)*2*m;}

// One particle of the body of the water: u is the share of the fall done. It is left behind on the parcel's path,
// drifting on at a third of its speed while it fades, so each parcel draws a short streak (a ligament, a run of drops)
// rather than a ball; spread around the parcel as the cloud spreads, so that the streaks fill it as a see-through
// curtain. A dense rope while the slug holds, lighter as it tears into drops, the top of the cloud lighter than its
// leading edge.
function emitWaterBody(p,u){
  const b=p.breakup,L=WATER_CLOUD_LOOK,c=L.bodyColor;
  const size=(0.26+0.8*b)*(1+0.3*p.h); // later each one stands for a sheet of rain: bigger and fainter
  const alpha=(0.6-0.32*b)*(1-0.45*p.h)*(1-0.3*u);
  const shade=0.97+0.06*(1-p.h)-0.05*p.j;
  const fill=0.3+3.2*u*b; // the parcels are some 7 m apart once the cloud has spread
  const k=L.streakKeep;
  spray.emit(p.x+cloudJitter(fill),p.y+cloudJitter(0.4+fill*0.3),p.z+cloudJitter(fill),p.vx*k,p.vy*k,p.vz*k,
    size,size*1.3,L.bodyLifeS*(0.8+0.4*Math.random()),c[0]*shade,c[1]*shade,c[2]*shade,Math.min(1,alpha),0,0);
}

// Mist torn off the load: it keeps a little of the load's speed, slows at once, spreads and lingers.
function emitWaterMist(p){
  const L=WATER_CLOUD_LOOK,c=L.mistColor;
  spray.emit(p.x+cloudJitter(1.5),p.y+cloudJitter(1.5),p.z+cloudJitter(1.5),p.vx*0.7+cloudJitter(2),p.vy*0.5+cloudJitter(1),p.vz*0.7+cloudJitter(2),
    1.2+0.8*Math.random(),4+3*Math.random(),2+1.2*Math.random(),c[0],c[1],c[2],0.025+0.02*Math.random(),
    L.mistFallMs*L.mistDragPerS,L.mistDragPerS);
}

// A parcel comes down on the ground at height g: drops thrown back up off the ground and a little mist rolling out.
function emitWaterLanding(p,g,i){
  const L=WATER_CLOUD_LOOK,c=L.bodyColor,vx=p.vx*0.25,vz=p.vz*0.25;
  for(let k=0;k<L.splashPerParcel;k++){
    spray.emit(p.x+cloudJitter(2),g+0.4,p.z+cloudJitter(2),vx+cloudJitter(2.5),2+Math.random()*5,vz+cloudJitter(2.5),
      0.6+0.4*Math.random(),1.5+Math.random(),0.35+Math.random()*0.35,c[0],c[1],c[2],0.2,9.8,1.0);
  }
  if((i*0.618)%1<L.groundMistShare){
    const m=L.mistColor;
    spray.emit(p.x,g+1.2,p.z,vx+cloudJitter(2),0.5+Math.random(),vz+cloudJitter(2),
      3+2*Math.random(),9+5*Math.random(),2.2+1.4*Math.random(),m[0],m[1],m[2],0.03,0,0.6);
  }
}
