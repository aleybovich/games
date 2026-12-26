'use strict';
/* js/core/chunk-arrivals.js: Terrain chunks built by the worker join the scene a few at a time, nearest first.
   The worker builds a chunk's numbers off the main thread, but turning them into meshes (geometry, thousands of
   tree and boulder instances, a cabin model) and sending them to the GPU happens here. Crossing a chunk border on
   High rebuilds about 50 chunks; taking each one as its message arrived put several into one frame. Now:
   - arrived chunks wait in a queue; each frame takes the most urgent (nearest, in front first) within a time budget;
   - a cabin model is a job of its own, so a chunk and its cabin never cost one frame together;
   Babylon.js sends a mesh's points to the GPU as the mesh is made, so a turn that brings a chunk into view has
   nothing left to upload. */
const CHUNK_ARRIVALS={
  frameBudgetMs:3,     // main-thread time per frame for joining chunks (at least one job runs every frame)
  bootBudgetMs:100,    // while the loading screen is up
  behindFactor:1.6,    // a chunk behind the camera counts as this much farther away
  joined:0,            // chunks joined so far (the performance overlay shows the rate)
};
const arrivedChunks=[]; // worker results (chunk data) waiting to join the scene
const cabinJobs=[];     // { rec, d, landmark }: cabin (or landmark) models still to build on chunks that have joined
const _arrivalView=new Vec3();

function queueArrivedChunk(d){
  arrivedChunks.push(d);
}
function chunkArrivalsWaiting(){
  return arrivedChunks.length+cabinJobs.length;
}

// Distance (m) from the aircraft to the middle of chunk (cx,cz), stretched for chunks behind the camera.
function chunkUrgency(cx,cz){
  const S=CH.size,dx=(cx+0.5)*S-st.pos.x,dz=(cz+0.5)*S-st.pos.z;
  const d=Math.hypot(dx,dz);
  const ahead=dx*_arrivalView.x+dz*_arrivalView.z>=0;
  return ahead?d:d*CHUNK_ARRIVALS.behindFactor;
}
// Index of the most urgent entry of `list` (-1 when empty); cxOf / czOf give an entry's chunk coordinates.
function mostUrgent(list,cxOf,czOf){
  let best=-1,bestU=Infinity;
  for(let i=0;i<list.length;i++){const u=chunkUrgency(cxOf(list[i]),czOf(list[i]));if(u<bestU){bestU=u;best=i;}}
  return best;
}
const chunkCx=d=>d.cx,chunkCz=d=>d.cz,jobCx=j=>j.rec.cx,jobCz=j=>j.rec.cz;

// Runs the single most urgent job: a chunk joining the scene or a cabin model being built. Returns false when idle.
function runMostUrgentArrival(){
  const c=mostUrgent(arrivedChunks,chunkCx,chunkCz),j=mostUrgent(cabinJobs,jobCx,jobCz);
  if(c<0&&j<0)return false;
  const chunkFirst=j<0||(c>=0&&chunkUrgency(arrivedChunks[c].cx,arrivedChunks[c].cz)<=chunkUrgency(cabinJobs[j].rec.cx,cabinJobs[j].rec.cz));
  if(chunkFirst){
    if(onChunkData(arrivedChunks.splice(c,1)[0]))CHUNK_ARRIVALS.joined++;
  } else {
    const job=cabinJobs.splice(j,1)[0];
    if(job.landmark)buildLandmarkModel(job.rec,job.d);else buildCabinModel(job.rec,job.d);
  }
  return true;
}

// Joins arrived chunks to the scene for at most budgetMs (but always one job).
function integrateArrivedChunks(budgetMs){
  if(!chunkArrivalsWaiting())return;
  camera.forward(_arrivalView);
  const t0=performance.now();
  while(runMostUrgentArrival()&&performance.now()-t0<budgetMs){}
}
