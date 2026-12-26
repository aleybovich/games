'use strict';
/* js/core/ring-model.js: passing a marker ring, pure logic (no DOM, no BABYLON, no sim; unit-tested in Node).
   A ring is a circle in a plane: its centre c and the unit direction d it is flown through (its axis). The
   aircraft passes it when it crosses that plane, going the way d points, inside the circle; it misses it when
   it crosses the plane close by but outside. Crossing the plane far away (a wide turn behind the ring) is
   neither. Used by the ridge run (js/core/tasks/ridge-run.js). */

function defaultRingConfig(){
  return {
    radiusM:23,       // inside this distance from the axis at the crossing: through the ring (the ring is drawn 22 m)
    missWithinM:150,  // outside the ring but within this: a miss. Farther away the plane crossing does not count
  };
}

/* Where point p ({ x, y, z }) is against the ring (centre c, unit axis d): side is the signed distance along the
   axis (negative before the ring, positive past it), offAxisM the distance from the axis. Writes into out. */
function ringGeometry(p,c,d,out){
  const rx=p.x-c.x,ry=p.y-c.y,rz=p.z-c.z;
  const side=rx*d.x+ry*d.y+rz*d.z;
  const ox=rx-d.x*side,oy=ry-d.y*side,oz=rz-d.z*side;
  out.side=side;
  out.offAxisM=Math.sqrt(ox*ox+oy*oy+oz*oz);
  return out;
}

/* The verdict of one step: prevSide (null before the first step), the side now and the distance from the axis
   now. 'pass' | 'miss' | null. Only a crossing in the flying direction counts. */
function ringCrossing(prevSide,side,offAxisM,cfg){
  if(prevSide==null||!(prevSide<0&&side>=0))return null;
  if(offAxisM<cfg.radiusM)return 'pass';
  return offAxisM<cfg.missWithinM?'miss':null;
}

/* Follows one ring from step to step: ring.prevSide is kept on the ring object (null at first). p: the aircraft
   position now. Returns 'pass' | 'miss' | null. Allocates nothing. */
const RING_SCRATCH={side:0,offAxisM:0};
function watchRing(ring,p,cfg){
  const g=ringGeometry(p,ring.c,ring.dir,RING_SCRATCH);
  const verdict=ringCrossing(ring.prevSide,g.side,g.offAxisM,cfg);
  ring.prevSide=g.side;
  return verdict;
}

/* The ring course: the verdict on the ring to fly now (current) and on the one after it (next, or null at the
   end). Flying through the next ring while the current one is still to do skips the current one.
   -> 'pass' (the current ring, done), 'miss' (its plane crossed outside it), 'skip' or null. */
function ringCourseStep(current,next,p,cfg){
  const verdict=watchRing(current,p,cfg);
  const ahead=next?watchRing(next,p,cfg):null;
  if(verdict)return verdict;
  return ahead==='pass'?'skip':null;
}
