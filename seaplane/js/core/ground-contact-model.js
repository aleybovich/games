'use strict';
/* js/core/ground-contact-model.js: a float touching the ground, pure logic (no DOM, no BABYLON, no sim; unit-tested in
   Node). Used by physicsStep (js/core/physics.js) for every float point at or below the ground: a beach, the bottom
   of shallow water, a meadow.

   The ground pushes the point back along the ground's normal (a spring on how far the point is pressed in, damped on
   how fast) and holds it with Coulomb friction: a float keel on gravel, sand or grass is held by up to
   staticFriction times its load without moving and, once sliding, braked by kineticFriction times its load. A
   point at rest is held by a stiff spring to where it came to rest (its grip); when the force needed to hold it
   passes the static limit it slides, and the grip moves along with it. So a floatplane noses onto a beach and stops,
   full power pushes it at most a little further up a gentle beach (thrust is about 45 % of its weight, the friction
   of a float fully on the ground 55 %), and nothing pushes it up a hill.

   Running aground (aground(), the simplest consistent rule): the floats are all out of the water and at least one
   touches the ground, and the aircraft has then moved more than dryRunM over the ground, or the ground under a
   touching float is steeper than steepSlope. A float nosed onto a beach with its stern still in the water is not
   aground: it rests there (there is no reverse thrust: a tow or a rewind gets it off, or the wind). */

function defaultGroundContactConfig(){
  return {
    springNPerM:60000,    // the ground pushes back this much per metre a float point is pressed in (as before)
    dampNPerMs:6000,      // ... and against how fast it is pressed in, N per m/s
    skinM:0.02,           // a point this close above the ground already touches it
    staticFriction:0.7,   // float keel on gravel, sand or grass: share of the load held without slipping
    kineticFriction:0.55, // ... and the share that brakes it while it slides
    gripNPerM:30000,      // stiffness of a resting point's grip (sideways, toward where it came to rest), N/m
    gripDampNPerMs:5000,  // its damping, N per m/s
    slopeProbeM:2.5,      // the ground's slope is measured over this distance, m (a bank, not the ripples of a beach)
    dryRunM:3,            // floats all out of the water: moving this far over the ground is running aground
    steepSlope:0.35,      // floats all out of the water on ground this steep (rise per metre, about 19 degrees) ...
    steepAfterS:1,        // ... for this long (a swell lifting the sterns clear for a moment is no grounding): aground
  };
}

function createGroundGrip(){
  return {on:false,x:0,y:0,z:0};
}

/* The force (N, world axes, written into out { x, y, z, slipping, loadN }) the ground puts on one float point.
   p: the point { x, y, z }; v: its velocity { x, y, z }; ground: the ground height under it; slopeX, slopeZ: the rise
   of the ground per metre along x and z; grip: the point's grip (createGroundGrip), updated here. */
function groundContactForce(p,v,ground,slopeX,slopeZ,grip,cfg,out){
  const inv=1/Math.sqrt(slopeX*slopeX+1+slopeZ*slopeZ);
  const nx=-slopeX*inv,ny=inv,nz=-slopeZ*inv;
  const pressedM=(ground-p.y+cfg.skinM)*ny;
  const vn=v.x*nx+v.y*ny+v.z*nz;
  const load=Math.max(0,pressedM*cfg.springNPerM-vn*cfg.dampNPerMs);
  if(!grip.on){grip.on=true;grip.x=p.x;grip.y=p.y;grip.z=p.z;}
  // along the ground: how far the point has moved from its grip, and how fast it moves
  let dx=p.x-grip.x,dy=p.y-grip.y,dz=p.z-grip.z;
  const dn=dx*nx+dy*ny+dz*nz;
  dx-=dn*nx;dy-=dn*ny;dz-=dn*nz;
  const tx=v.x-vn*nx,ty=v.y-vn*ny,tz=v.z-vn*nz;
  let fx=-dx*cfg.gripNPerM-tx*cfg.gripDampNPerMs,fy=-dy*cfg.gripNPerM-ty*cfg.gripDampNPerMs,fz=-dz*cfg.gripNPerM-tz*cfg.gripDampNPerMs;
  const held=Math.sqrt(fx*fx+fy*fy+fz*fz),limit=cfg.staticFriction*load;
  out.slipping=held>limit;
  if(out.slipping){
    // sliding: kinetic friction against the motion, and the grip moves with the point
    const speed=Math.sqrt(tx*tx+ty*ty+tz*tz);
    const brake=cfg.kineticFriction*load;
    const k=speed>1e-4?-brake/speed:(held>0?brake/held:0);
    if(speed>1e-4){fx=tx*k;fy=ty*k;fz=tz*k;}else{fx*=k;fy*=k;fz*=k;}
    grip.x=p.x;grip.y=p.y;grip.z=p.z;
  }
  out.x=load*nx+fx;out.y=load*ny+fy;out.z=load*nz+fz;
  out.loadN=load;
  return out;
}

function releaseGroundGrip(grip){
  grip.on=false;
}

/* Running aground, once per step. state { dryRunM, dryS }: metres moved and seconds spent with every float out of the
   water and touching the ground. dry: no float point wet and at least one on the ground; groundSpeedMs: horizontal speed; slope: the
   steepest ground under a touching float (rise per metre). Returns the crash reason, or null. */
function agroundReason(state,dry,groundSpeedMs,slope,dt,cfg){
  if(!dry){state.dryRunM=0;state.dryS=0;return null;}
  state.dryRunM+=groundSpeedMs*dt;
  state.dryS+=dt;
  if(slope>cfg.steepSlope&&state.dryS>=cfg.steepAfterS)return 'Ran aground on a steep bank';
  if(state.dryRunM>cfg.dryRunM)return 'Ran aground';
  return null;
}
