'use strict';
/* js/core/home-site.js: Where home is. The berth every flight starts at (START, sim.world.home) lies off the west
   shore of the start bay, beside the home dock: a floating pontoon on the aircraft's left, a gangway up to a pier on
   piles that runs straight to the shore, and a platform at the shore end with the shed, drums, crates and the lamp.
   The dock's plan is read from the exact terrain (planHomeDock in js/core/dock-model.js); js/core/dock-view.js draws
   it, js/core/chunks.js keeps trees and boulders off it, js/core/nav-map.js draws it on the map.

   The open water at the middle of the bay (0, 0), where the start used to be, is unchanged: the golden flights
   (tests/harness/golden.mjs) still start there, from a start of their own. */

// The home berth: the aircraft's position as every flight starts, nose out to the open water. Heading in radians
// (0 = north, clockwise). The shore is 32 m to the left; ahead lies more than 3 km of open water.
function homeBerth(){
  const HEADING_DEG=25;
  return {x:-526,z:82,heading:HEADING_DEG*Math.PI/180};
}
const START=homeBerth();

// World x, z of a point given in home model space (origin at the berth, x to the aircraft's right, -z ahead).
function homeToWorld(berth,x,z){
  const c=Math.cos(berth.heading),s=Math.sin(berth.heading);
  return {x:berth.x+x*c-z*s,z:berth.z+x*s+z*c};
}
// The terrain height in home model space.
function homeGroundAt(berth){
  return (x,z)=>{const p=homeToWorld(berth,x,z);return terrainHeight(p.x,p.z);};
}

// The ground the home dock's piles stand in: the lowest of the exact terrain and the terrain as drawn by the two most
// detailed levels of the chunk under it (js/core/chunks.js, chunkMeshGround), so a pile never ends above the drawn
// beach. Home model space.
function homePileGroundAt(berth,chunkSizeM){
  const DRAWN_SEGMENTS=[64,128];
  const drawn=(wx,wz,n)=>{
    const cx=Math.floor(wx/chunkSizeM),cz=Math.floor(wz/chunkSizeM),step=chunkSizeM/n;
    const fx=(wx-cx*chunkSizeM)/step,fz=(wz-cz*chunkSizeM)/step,i=Math.floor(fx),j=Math.floor(fz),tx=fx-i,tz=fz-j;
    const node=(a,b)=>terrainHeight(cx*chunkSizeM+a*step,cz*chunkSizeM+b*step);
    const a=node(i,j),b=node(i+1,j),c=node(i,j+1),e=node(i+1,j+1);
    return tx+tz<=1?a+(b-a)*tx+(c-a)*tz:e+(c-e)*(1-tx)+(b-e)*(1-tz); // the cell's two triangles, split along b-c
  };
  return (x,z)=>{
    const p=homeToWorld(berth,x,z);
    let h=terrainHeight(p.x,p.z);
    for(const n of DRAWN_SEGMENTS)h=Math.min(h,drawn(p.x,p.z,n));
    return h;
  };
}

/**
 * Where trees and boulders may not stand: capsules in world metres { ax, az, bx, bz, r } along the pier (from the
 * pontoon to the platform's inland edge) and round the platform and its shed. Plain data, so the terrain worker
 * gets a copy (js/core/chunks.js).
 */
function homeClearing(berth,plan){
  if(!plan)return [];
  const PIER_CLEAR_M=4,PLATFORM_CLEAR_M=6;
  const pontoon=homeToWorld(berth,(plan.pontoonX0+plan.pontoonX1)/2,plan.lineZ);
  const inland=homeToWorld(berth,plan.platformX0,plan.lineZ);
  const platformA=homeToWorld(berth,(plan.platformX0+plan.platformX1)/2,plan.platformZ0);
  const platformB=homeToWorld(berth,(plan.platformX0+plan.platformX1)/2,plan.platformZ1);
  const halfDepth=(plan.platformX1-plan.platformX0)/2;
  return [
    {ax:pontoon.x,az:pontoon.z,bx:inland.x,bz:inland.z,r:PIER_CLEAR_M},
    {ax:platformA.x,az:platformA.z,bx:platformB.x,bz:platformB.z,r:halfDepth+PLATFORM_CLEAR_M},
  ];
}

const HOME_PLAN=planHomeDock(defaultDockConfig(),homeGroundAt(START));
const HOME_CLEARING=homeClearing(START,HOME_PLAN);
