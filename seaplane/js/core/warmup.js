'use strict';
/* js/core/warmup.js: Shader programs are made before they are needed, not in the middle of a flight.
   Babylon.js makes a material's program the first time something is to be drawn with it, on the side where the browser
   can; until it is ready the thing is simply not drawn, so nothing stalls, but it would pop up late. So every model
   that can turn up later registers a stand-in here (sim.world.warmUp), and a few of them are asked every frame whether
   they are ready, which starts the work: their surface, and their shadow's. The boot waits for all of them behind the
   loading screen, so the first flight starts with every program. */
const WARM_UP={queue:[],perFrame:24}; // { mesh, spare }: meshes still waiting for their programs; spare: taken away after

// Registers a node that will not be drawn: a throwaway model that wears the real materials of one that will appear
// later. It is hidden at once, and taken away when its programs are there.
function addWarmUpObject(node){
  node.setEnabled(false);
  const meshes=meshesUnder(node),left={node,count:meshes.length};
  for(const mesh of meshes)WARM_UP.queue.push({mesh,left});
}
let WARM_UP_SHAPE=null;
// A stand-in for each material: a box with every kind of point a material may read.
function addWarmUpMaterials(materials){
  if(!WARM_UP_SHAPE)WARM_UP_SHAPE=Shape.box(1,1,1).paint(0xffffff);
  for(const material of materials)addWarmUpObject(addMesh(WARM_UP_SHAPE,material,null,{name:'standIn',cast:true,receive:true}));
}
function warmUpPending(){return WARM_UP.queue.length>0;}

// Once per drawn frame: asks some of the waiting meshes; those that are ready leave the queue. Returns how many wait.
function runWarmUp(){
  const q=WARM_UP.queue;
  for(let i=Math.min(q.length,WARM_UP.perFrame);i>0;i--){
    const entry=q.shift();
    if(!entry.mesh.isDisposed()&&!entry.mesh.isReady(true)){q.push(entry);continue;}
    if(--entry.left.count===0&&!entry.left.node.isDisposed())removeNode(entry.left.node);
  }
  return q.length;
}
