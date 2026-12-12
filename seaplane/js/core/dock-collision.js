'use strict';
/* js/core/dock-collision.js: every built dock as solid volumes, and the ones near a point for the physics
   (docksNear / collectDockSolids). A dock registers itself where it is built, from its own layout
   (registerDockSolids: js/core/dock-view.js for the home dock and the supply-run docks, js/core/cabin-view.js for a
   cabin's dock), so any dock, wherever it is put, is solid. The volumes are js/core/dock-collision-model.js.

   A dock's place is read from its THREE object at the time of the question (its position and turn about y, and
   those of the groups it is in), so a dock built first and placed afterwards, or one that rides the waves, is where
   it is drawn. A dock that has been in the scene and is no longer (its chunk went, the task ended) is forgotten. */
const DOCK_CONTACT_CFG=defaultDockContactConfig();
const dockColliders=[]; // { object, solids, bounds: { x, z, r } (layout space), attached, what, soft, off, vx, vz }
// The top (m above the water, in its own space) of the tallest solid registered so far: the physics asks about docks
// only below it (js/core/physics.js). It never comes down: a lighthouse that has gone only costs a cheap question.
let dockTallestM=0;

// Makes the dock drawn by `object` (a THREE group with the layout's space as its own) solid. Returns the entry.
// what: what a pilot who flies into it has struck ('the lighthouse', 'rocks'); nothing for a dock.
function registerDockSolids(object,layout,what){
  const solids=dockSolids(layout,DOCK_CONTACT_CFG);
  const entry={object,solids,bounds:dockSolidsBounds(solids),attached:false,what:what||'',soft:1,off:false,vx:0,vz:0};
  for(const s of solids)dockTallestM=Math.max(dockTallestM,s.kind==='post'?s.y1:s.cy+s.hy);
  dockColliders.push(entry);
  return entry;
}

// Where an object is in the world, when it is in the scene: writes { x, y, z, yaw } into out and returns true.
// Docks are placed and turned about y only (no tilt, no scale).
function dockPlacement(object,out){
  let x=0,y=0,z=0,yaw=0,o=object;
  for(;o;o=o.parent){
    if(o===scene){out.x=x;out.y=y;out.z=z;out.yaw=yaw;return true;}
    const a=o.rotation.y,c=Math.cos(a),s=Math.sin(a);
    const nx=x*c+z*s+o.position.x,nz=-x*s+z*c+o.position.z;
    x=nx;z=nz;y+=o.position.y;yaw+=a;
  }
  return false;
}

const _dockPlace={x:0,y:0,z:0,yaw:0};
// Writes into out (an array whose objects are reused) the solids, in world space (dockSolidToWorld), of every dock in
// the scene that comes within r of world x, z. Returns how many. Allocates only when out has to grow.
function collectDockSolids(x,z,r,out){
  let count=0;
  for(let i=dockColliders.length-1;i>=0;i--){
    const entry=dockColliders[i];
    if(!dockPlacement(entry.object,_dockPlace)){
      if(entry.attached)dockColliders.splice(i,1); // it was in the scene and has gone: forget it
      continue;
    }
    entry.attached=true;
    if(entry.off)continue;
    const p=_dockPlace,b=entry.bounds,c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    const bx=p.x+b.x*c+b.z*s,bz=p.z-b.x*s+b.z*c;
    if(Math.hypot(bx-x,bz-z)>r+b.r)continue;
    for(const solid of entry.solids){
      if(count>=out.length)out.push({kind:'box',cx:0,cy:0,cz:0,hx:0,hy:0,hz:0,cos:1,sin:0,r:0,what:'',soft:1,vx:0,vz:0});
      out[count].what=entry.what;out[count].soft=entry.soft;out[count].vx=entry.vx;out[count].vz=entry.vz;
      dockSolidToWorld(solid,p.x,p.y,p.z,p.yaw,out[count++]);
    }
  }
  return count;
}

// sim.world.addSolid(object, boxes, options): something a feature puts on the water that the aircraft cannot pass
// through (the rescue's skiff). object: the THREE object that draws it (its place and turn about y are read at every
// question, so it may move); boxes: [{ x0, x1, y0, y1, z0, z1 }] (m) in the object's own space; options.what: what
// a pilot who runs into it at speed has struck ('the skiff'); options.soft: the share of a dock's push the aircraft
// feels from it (0..1, default 1: a light thing that gives way checks the aircraft only a little; the feature moves
// it out of the way itself). Returns { enable(on), setVelocity(vx, vz), remove() }: enable(false) lets the aircraft
// through for a while; setVelocity: how it is going over the water now (m/s), so the aircraft is pushed, and crashes,
// by how fast the two close on each other, not by its own speed alone.
function addSolid(object,boxes,options){
  const o=options||{};
  const entry=registerDockSolids(object,{timber:boxes},o.what);
  entry.soft=o.soft==null?1:Math.max(0,Math.min(1,o.soft));
  return {
    enable(on){entry.off=!on;},
    setVelocity(vx,vz){entry.vx=vx;entry.vz=vz;},
    remove(){const i=dockColliders.indexOf(entry);if(i>=0)dockColliders.splice(i,1);},
  };
}

// sim.world.docksNear(x, z, r): copies of the solids near world x, z (tests, tools): boxes { kind: 'box', cx, cy,
// cz, hx, hy, hz, yaw } and posts { kind: 'post', x, z, y0, y1, r }, in world space.
function docksNear(x,z,r){
  const found=[];
  const count=collectDockSolids(x,z,r,found);
  return found.slice(0,count).map(w=>w.kind==='post'
    ?{kind:'post',x:w.cx,z:w.cz,y0:w.cy-w.hy,y1:w.cy+w.hy,r:w.r}
    :{kind:'box',cx:w.cx,cy:w.cy,cz:w.cz,hx:w.hx,hy:w.hy,hz:w.hz,yaw:Math.atan2(w.sin,w.cos)});
}
