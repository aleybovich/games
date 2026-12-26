'use strict';
/* js/core/dock-collision-model.js: the docks as solid things, pure logic (no DOM, no BABYLON, no sim; unit-tested in
   Node). The volumes come from a dock's own layout (js/core/dock-model.js), whatever dock it is: a cabin's, the home
   dock, a supply-run dock. js/core/dock-collision.js keeps the built docks and finds the ones near the aircraft;
   physicsStep (js/core/physics.js) pushes the floats and the fuselage out of them and crashes a wing that hits one.

   - dockSolids(layout) turns a layout into few volumes: a deck is its skirt (one block from the deck's top down,
     out to its fender faces; what is wholly inside it is left out), planks side by side merge into one slab, a
     pile's wet and dry lengths into one post. A solid is { kind: 'box', cx, cy, cz, hx, hy, hz, yaw, roll } (a box turned about z by
     roll, then about y by yaw, both about its centre, in the layout's space: a roof plane is rolled) or
     { kind: 'post', x, z, y0, y1, r }.
   - dockSolidToWorld() places a solid with the dock's place and turn (the same turn as a node's rotation.y).
   - dockProbeDepth() measures how deep a probe (an upright cylinder: a slice of a float, the cowling, the tail) is
     in a solid, and the way out (level: the dock pushes sideways, never up).
   - dockContactForce() is the contact itself: firm but soft, like a fender (a spring with damping that makes a bump
     come back at about a fifth of its speed), and friction along the face, so a float slides along a dock. */

function defaultDockContactConfig(){
  return {
    mergeGapM:0.06,        // planks this far apart (or closer) are one deck slab (the gaps between planks are 2.5 cm)
    sameM:0.002,           // two edges this close are the same edge
    stiffnessNPerM:60000,  // per probe touching: a 10 cm squeeze pushes back with 6 kN
    dampingNPerMs:9000,    // per probe, N per m/s pressing in: a bump comes back at about a fifth of its speed
    friction:0.3,          // along the face, share of the push: aluminium float on wet timber and rubber
    slipMs:0.2,            // below this speed along the face the friction fades with the speed (no stick-slip jitter)
    crashClosingMs:3.2,    // closing on a dock faster than this (m/s, about 6 kt) is a crash, not a bump
  };
}

/* ---- solids from a layout ---- */
function dockBoxSolid(p){
  return {kind:'box',cx:(p.x0+p.x1)/2,cy:(p.y0+p.y1)/2,cz:(p.z0+p.z1)/2,hx:(p.x1-p.x0)/2,hy:(p.y1-p.y0)/2,hz:(p.z1-p.z0)/2,yaw:p.yaw||0,roll:p.roll||0};
}

// Two unturned boxes at the same heights side by side along one axis, with the same extent along the other: one box.
function mergeBoxPair(a,b,cfg){
  if(a.yaw||b.yaw||a.roll||b.roll)return null;
  const same=(u,v)=>Math.abs(u-v)<=cfg.sameM;
  if(!same(a.cy-a.hy,b.cy-b.hy)||!same(a.cy+a.hy,b.cy+b.hy))return null;
  const ax0=a.cx-a.hx,ax1=a.cx+a.hx,az0=a.cz-a.hz,az1=a.cz+a.hz;
  const bx0=b.cx-b.hx,bx1=b.cx+b.hx,bz0=b.cz-b.hz,bz1=b.cz+b.hz;
  const touchX=bx0<=ax1+cfg.mergeGapM&&ax0<=bx1+cfg.mergeGapM;
  const touchZ=bz0<=az1+cfg.mergeGapM&&az0<=bz1+cfg.mergeGapM;
  let x0,x1,z0,z1;
  if(same(az0,bz0)&&same(az1,bz1)&&touchX){x0=Math.min(ax0,bx0);x1=Math.max(ax1,bx1);z0=Math.min(az0,bz0);z1=Math.max(az1,bz1);}
  else if(same(ax0,bx0)&&same(ax1,bx1)&&touchZ){x0=Math.min(ax0,bx0);x1=Math.max(ax1,bx1);z0=Math.min(az0,bz0);z1=Math.max(az1,bz1);}
  else return null;
  return {kind:'box',cx:(x0+x1)/2,cy:a.cy,cz:(z0+z1)/2,hx:(x1-x0)/2,hy:a.hy,hz:(z1-z0)/2,yaw:0,roll:0};
}

// Posts at the same place, one on another (a pile's wet and dry lengths, a bollard's cap): one post.
function mergePostPair(a,b,cfg){
  if(Math.abs(a.x-b.x)>cfg.sameM||Math.abs(a.z-b.z)>cfg.sameM)return null;
  if(a.y0>b.y1+cfg.sameM||b.y0>a.y1+cfg.sameM)return null;
  return {kind:'post',x:a.x,z:a.z,y0:Math.min(a.y0,b.y0),y1:Math.max(a.y1,b.y1),r:Math.max(a.r,b.r)};
}

// Merges pairs until none merges any more.
function mergeSolids(list,merge,cfg){
  let merged=true;
  while(merged){
    merged=false;
    for(let i=0;i<list.length;i++){
      for(let j=i+1;j<list.length;j++){
        const m=merge(list[i],list[j],cfg);
        if(!m)continue;
        list[i]=m;list.splice(j,1);j=i;merged=true; // look again at the rest with the grown one
      }
    }
  }
  return list;
}

// Is solid s wholly inside the unturned box `skirt` (to within cfg.sameM)? A turned or rolled box never counts.
function solidInsideSkirt(s,skirt,cfg){
  const e=cfg.sameM,post=s.kind==='post';
  if(!post&&(s.yaw||s.roll))return false;
  const x=post?s.x:s.cx,z=post?s.z:s.cz,hx=post?s.r:s.hx,hz=post?s.r:s.hz;
  const y0=post?s.y0:s.cy-s.hy,y1=post?s.y1:s.cy+s.hy;
  return x-hx>=skirt.cx-skirt.hx-e&&x+hx<=skirt.cx+skirt.hx+e&&z-hz>=skirt.cz-skirt.hz-e&&z+hz<=skirt.cz+skirt.hz+e
    &&y0>=skirt.cy-skirt.hy-e&&y1<=skirt.cy+skirt.hy+e;
}
// The solids that are not wholly inside one of the skirts.
function solidsOutsideSkirts(solids,skirts,cfg){
  return solids.filter(s=>!skirts.some(skirt=>solidInsideSkirt(s,skirt,cfg)));
}

/* The volumes of a dock layout ({ timber, roof, glass, skirt }, js/core/dock-model.js), in the layout's space. The
   timber and the glass only: a shed is its walls and the stepped gable under its roof, and the thin roof plates and
   their overhang are left out. A deck's skirt (layout.skirt) is one solid block from the deck's top down, out to the
   faces of its fender posts, and everything wholly inside it (the planks, the stringers, the caps, the piles, the
   fascia, the fender posts) is left out: to the aircraft a dock has smooth faces a float slides along, and nothing
   under its deck to slip in between and be caught by. */
function dockSolids(layout,cfg){
  const boxes=[],posts=[],skirts=(layout.skirt||[]).map(dockBoxSolid);
  for(const list of [layout.timber,layout.glass]){
    if(!list)continue;
    for(const p of list){
      if(p.kind==='post')posts.push({kind:'post',x:p.x,z:p.z,y0:p.y0,y1:p.y1,r:p.r});
      else boxes.push(dockBoxSolid(p));
    }
  }
  const parts=mergeSolids(boxes,mergeBoxPair,cfg).concat(mergeSolids(posts,mergePostPair,cfg));
  return skirts.concat(solidsOutsideSkirts(parts,skirts,cfg));
}

/* The centre and radius (seen from above) of a set of solids: { x, z, r }. */
function dockSolidsBounds(solids){
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for(const s of solids){
    const reach=s.kind==='post'?s.r:Math.hypot(s.hx,s.hz);
    const x=s.kind==='post'?s.x:s.cx,z=s.kind==='post'?s.z:s.cz;
    x0=Math.min(x0,x-reach);x1=Math.max(x1,x+reach);z0=Math.min(z0,z-reach);z1=Math.max(z1,z+reach);
  }
  if(!(x1>=x0))return {x:0,z:0,r:0};
  return {x:(x0+x1)/2,z:(z0+z1)/2,r:Math.hypot(x1-x0,z1-z0)/2};
}

/* Writes solid s of a dock placed at (px, py, pz) and turned by yaw (a node's rotation.y) into out, in world space:
   out { kind, cx, cy, cz, hx, hy, hz, cos, sin, rolled, cosRoll, sinRoll, r } (a post: cx, cz its axis, cy and hy its
   height, r its radius). */
function dockSolidToWorld(s,px,py,pz,yaw,out){
  const c=Math.cos(yaw),sn=Math.sin(yaw);
  const lx=s.kind==='post'?s.x:s.cx,lz=s.kind==='post'?s.z:s.cz;
  out.kind=s.kind;
  out.cx=px+lx*c+lz*sn;
  out.cz=pz-lx*sn+lz*c;
  if(s.kind==='post'){
    out.cy=py+(s.y0+s.y1)/2;out.hy=(s.y1-s.y0)/2;out.r=s.r;out.hx=s.r;out.hz=s.r;out.cos=1;out.sin=0;
    out.rolled=false;out.cosRoll=1;out.sinRoll=0;
  } else {
    out.cy=py+s.cy;out.hy=s.hy;out.hx=s.hx;out.hz=s.hz;out.r=0;
    out.cos=Math.cos(yaw+s.yaw);out.sin=Math.sin(yaw+s.yaw);
    out.rolled=s.roll!==0;out.cosRoll=Math.cos(s.roll);out.sinRoll=Math.sin(s.roll);
  }
  return out;
}

/* How deep the probe (an upright cylinder at x, y, z with radius r, reaching halfHeight up and down) is in the world
   solid w (dockSolidToWorld). Writes the level way out { nx, nz } into out and returns the depth (m), or 0. */
function dockProbeDepth(w,x,y,z,r,halfHeight,out){
  if(w.rolled)return rolledBoxDepth(w,x,y,z,r,out);
  if(y-halfHeight>=w.cy+w.hy||y+halfHeight<=w.cy-w.hy)return 0;
  const dx=x-w.cx,dz=z-w.cz;
  if(w.kind==='post'){
    const d=Math.sqrt(dx*dx+dz*dz),depth=r+w.r-d;
    if(depth<=0)return 0;
    if(d>1e-6){out.nx=dx/d;out.nz=dz/d;}else{out.nx=1;out.nz=0;}
    return depth;
  }
  // into the box's own axes (the inverse of the turn in dockSolidToWorld)
  const lx=dx*w.cos-dz*w.sin,lz=dx*w.sin+dz*w.cos;
  const qx=lx<-w.hx?-w.hx:lx>w.hx?w.hx:lx,qz=lz<-w.hz?-w.hz:lz>w.hz?w.hz:lz;
  let nlx,nlz,depth;
  if(qx!==lx||qz!==lz){
    // outside: from the nearest point of the box
    const ex=lx-qx,ez=lz-qz,d=Math.sqrt(ex*ex+ez*ez);
    depth=r-d;
    if(depth<=0)return 0;
    nlx=ex/d;nlz=ez/d;
  } else {
    // the probe's axis is inside the box: out through the nearest side
    const outX=w.hx-Math.abs(lx),outZ=w.hz-Math.abs(lz);
    if(outX<outZ){nlx=lx<0?-1:1;nlz=0;depth=r+outX;}
    else{nlx=0;nlz=lz<0?-1:1;depth=r+outZ;}
  }
  out.nx=nlx*w.cos+nlz*w.sin;
  out.nz=-nlx*w.sin+nlz*w.cos;
  return depth;
}

/* How far the point x, y, z is inside the world solid w: the shortest way out, up and down included (m), or 0. */
function dockPointDepth(w,x,y,z,out){
  const level=dockProbeDepth(w,x,y,z,0,0,out);
  if(level<=0||w.rolled)return level;
  return Math.min(level,w.cy+w.hy-y,y-(w.cy-w.hy));
}

/* A probe against a rolled box (a roof plane): the probe as a ball of radius r about its centre, the box exact. */
function rolledBoxDepth(w,x,y,z,r,out){
  const dx=x-w.cx,dy=y-w.cy,dz=z-w.cz;
  const yx=dx*w.cos-dz*w.sin,yz=dx*w.sin+dz*w.cos;                  // without the yaw
  const lx=yx*w.cosRoll+dy*w.sinRoll,ly=-yx*w.sinRoll+dy*w.cosRoll; // without the roll
  const qx=Math.max(-w.hx,Math.min(w.hx,lx)),qy=Math.max(-w.hy,Math.min(w.hy,ly)),qz=Math.max(-w.hz,Math.min(w.hz,yz));
  const ex=lx-qx,ey=ly-qy,ez=yz-qz,d=Math.sqrt(ex*ex+ey*ey+ez*ez);
  const depth=d>0?r-d:r+Math.min(w.hx-Math.abs(lx),w.hy-Math.abs(ly),w.hz-Math.abs(yz));
  if(depth<=0)return 0;
  // the way out, level: the box's side across the roll (x), else along z
  let nlx=d>0?ex:(lx<0?-1:1),nlz=d>0?ez:0;
  const back=nlx*w.cosRoll; // the level part of the rolled x axis
  let nx=back*w.cos+nlz*w.sin,nz=-back*w.sin+nlz*w.cos;
  const len=Math.sqrt(nx*nx+nz*nz);
  if(len>1e-6){nx/=len;nz/=len;}else{nx=w.cos;nz=-w.sin;}
  out.nx=nx;out.nz=nz;
  return depth;
}

/* The dock's push on a probe `depth` deep, the way out (nx, nz) and the probe's velocity (vx, vz): writes
   { x, z, closingMs } into out. A spring with damping that only pushes, and friction along the face. */
function dockContactForce(depth,nx,nz,vx,vz,cfg,out){
  const vn=vx*nx+vz*nz; // positive: moving out
  const push=Math.max(0,depth*cfg.stiffnessNPerM-vn*cfg.dampingNPerMs);
  const tx=-nz,tz=nx,vt=vx*tx+vz*tz;
  const along=-cfg.friction*push*vt/Math.max(Math.abs(vt),cfg.slipMs);
  out.x=push*nx+along*tx;
  out.z=push*nz+along*tz;
  out.closingMs=-vn;
  return out;
}
