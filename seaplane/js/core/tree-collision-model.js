'use strict';
/* js/core/tree-collision-model.js: the trees as solid things, pure logic (no DOM, no BABYLON, no sim; unit-tested in
   Node). The trees are the scenery's own (js/core/chunks.js places them per terrain chunk, js/core/scenery.js draws
   them): a flat list of TREE_STRIDE numbers per tree, chunk-local x, z and the world height of its foot, its height
   (the size it is drawn at), its turn, its shade and its kind (0 a conifer, 1 a broadleaf, 2 a broadleaf in autumn).

   - A tree is a body of revolution about its trunk: treeRadiusAt() is its radius at a height, a little inside the
     drawn branch tips. A conifer is a cone from near its foot to its top on a short trunk; a broadleaf is a trunk with
     a round crown on top.
   - buildTreeIndex() sorts a chunk's trees into a grid once, so that treesInIndex() finds the few near a point.
   - segmentTreeHit() tells whether a straight part of the aircraft (a wing from tip to tip, the fuselage from the
     propeller to the tail) is inside a tree, and where along it. */

const TREE_STRIDE=7;
const TREE_KIND_CONIFER=0;

function defaultTreeCollisionConfig(){
  return {
    cellM:25,                    // grid cell of the index, m
    trunkRadiusPerSize:0.02,     // the trunk, per metre of tree height ...
    trunkMinRadiusM:0.2,         // ... and never thinner than this
    coniferCrownFrom:0.08,       // a conifer's branches start this share of its height up ...
    coniferBaseRadiusPerSize:0.27, // ... this wide there (drawn about 0.30 to 0.34) ...
    coniferTopRadiusPerSize:0.02,  // ... and narrow to this at the top
    broadCrownMid:0.66,          // a broadleaf's crown: its middle (share of the height) ...
    broadCrownHalfHeight:0.31,   // ... half its height (share) ...
    broadCrownRadiusPerSize:0.26, // ... and its radius at the middle (drawn about 0.3)
  };
}

/* Radius (m) of a tree of `kind` and height sizeM at `share` of its height above its foot (0 the foot, 1 the top);
   0 above the top and below the foot. */
function treeRadiusAt(kind,sizeM,share,cfg){
  if(!(share>=0&&share<=1))return 0;
  const trunk=Math.max(cfg.trunkMinRadiusM,cfg.trunkRadiusPerSize*sizeM);
  if(kind===TREE_KIND_CONIFER){
    if(share<cfg.coniferCrownFrom)return trunk;
    const up=(share-cfg.coniferCrownFrom)/(1-cfg.coniferCrownFrom);
    return Math.max(trunk*(1-up),(cfg.coniferBaseRadiusPerSize*(1-up)+cfg.coniferTopRadiusPerSize*up)*sizeM);
  }
  const off=(share-cfg.broadCrownMid)/cfg.broadCrownHalfHeight;
  if(off>=1)return 0;
  if(off<=-1)return trunk;
  return Math.max(trunk,cfg.broadCrownRadiusPerSize*sizeM*Math.sqrt(1-off*off));
}

/* The widest a tree of height sizeM gets, m. */
function treeMaxRadius(sizeM,cfg){
  return Math.max(cfg.coniferBaseRadiusPerSize,cfg.broadCrownRadiusPerSize)*sizeM+cfg.trunkMinRadiusM;
}

/* A grid over one chunk's trees (chunk-local, chunkSizeM a side): { cells, cellM, start, order, maxTopY, maxSizeM }.
   The trees of cell c are order[start[c]] .. order[start[c + 1] - 1] (tree numbers, not offsets in the list). */
function buildTreeIndex(trees,chunkSizeM,cfg){
  const cells=Math.max(1,Math.ceil(chunkSizeM/cfg.cellM)),count=Math.floor(trees.length/TREE_STRIDE);
  const start=new Uint32Array(cells*cells+1),order=new Uint32Array(count),cellOf=new Uint32Array(count);
  let maxTopY=-Infinity,maxSizeM=0;
  for(let n=0;n<count;n++){
    const o=n*TREE_STRIDE;
    const cx=Math.min(cells-1,Math.max(0,Math.floor(trees[o]/cfg.cellM))),cz=Math.min(cells-1,Math.max(0,Math.floor(trees[o+2]/cfg.cellM)));
    cellOf[n]=cz*cells+cx;
    start[cellOf[n]+1]++;
    maxTopY=Math.max(maxTopY,trees[o+1]+trees[o+3]);
    maxSizeM=Math.max(maxSizeM,trees[o+3]);
  }
  for(let c=0;c<cells*cells;c++)start[c+1]+=start[c];
  const fill=start.slice(0,cells*cells);
  for(let n=0;n<count;n++)order[fill[cellOf[n]]++]=n;
  return {cells,cellM:cfg.cellM,start,order,maxTopY,maxSizeM};
}

/* Appends the trees of one chunk (origin ox, oz) within r of world x, z whose top is above minY to out, five numbers
   each: world x, foot y, world z, height, kind. Returns the new count of trees in out; at most maxCount. */
function treesInIndex(index,trees,ox,oz,x,z,r,minY,out,count,maxCount){
  if(index.maxTopY<minY)return count;
  const lx=x-ox,lz=z-oz,c=index.cellM,cells=index.cells;
  const i0=Math.max(0,Math.floor((lx-r)/c)),i1=Math.min(cells-1,Math.floor((lx+r)/c));
  const j0=Math.max(0,Math.floor((lz-r)/c)),j1=Math.min(cells-1,Math.floor((lz+r)/c));
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const cell=j*cells+i;
    for(let k=index.start[cell];k<index.start[cell+1];k++){
      const o=index.order[k]*TREE_STRIDE;
      const tx=trees[o],tz=trees[o+2];
      if((tx-lx)*(tx-lx)+(tz-lz)*(tz-lz)>r*r)continue;
      if(trees[o+1]+trees[o+3]<minY)continue;
      if(count>=maxCount)return count;
      const w=count*5;
      out[w]=ox+tx;out[w+1]=trees[o+1];out[w+2]=oz+tz;out[w+3]=trees[o+3];out[w+4]=trees[o+6];
      count++;
    }
  }
  return count;
}

/* Is the straight part a..b of the aircraft (world points {x, y, z}) inside the tree at (tx, footY, tz)? The point of
   the part nearest the trunk (seen from above) is tested against the tree's radius at its height. Returns where
   along the part it touches (0 at a, 1 at b), or -1. */
function segmentTreeHit(a,b,tx,footY,tz,sizeM,kind,cfg){
  const ex=b.x-a.x,ez=b.z-a.z,len2=ex*ex+ez*ez;
  let t=len2>1e-9?((tx-a.x)*ex+(tz-a.z)*ez)/len2:0;
  t=t<0?0:t>1?1:t;
  const px=a.x+ex*t,pz=a.z+ez*t,py=a.y+(b.y-a.y)*t;
  const radius=treeRadiusAt(kind,sizeM,(py-footY)/sizeM,cfg);
  if(radius<=0)return -1;
  const dx=px-tx,dz=pz-tz;
  return dx*dx+dz*dz<radius*radius?t:-1;
}
