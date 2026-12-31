'use strict';
/* js/core/burn-scar-view.js: the burn scar a fire put out leaves (ARCHITECTURE 4.23, "The burn scar"), from
   js/core/burn-scar-model.js. When a drop puts out all or part of the fire (tasks/water-bomber.js, with or without the
   drop replay) the ground under the fire is scorched black, the trees where it was put out stand as bare charred
   trunks and those around them are scorched brown. It stays for the rest of the mission (a burned patch does not
   vanish): it goes when another task starts or the aircraft is put somewhere else, and a rewind to before a drop
   takes that drop's part back. The drop replay (drop-replay-view.js) also shows the scorched ground under a fire
   still burning while it plays, and holds a new part back until the flames it shows have died.
   The marks on the ground are stains laid on the ground as drawn (ground-decal-model.js); the trunks are one
   instanced mesh; everything is compiled at load (warmup.js). Also the place the replay's wet ground is laid with. */

const BURN_SCAR_CFG=defaultBurnScarConfig();
const BURN_SCAR_LOOK={
  decalLiftM:0.06,   // the marks lie on the drawn ground (ground-decal-model.js), this much above it
  groundOpacity:0.97,
  snagMax:64,        // burnt trees drawn at most
  brown:[0.22,0.12,0.06], // the colour a scorched tree turns
};

/* ---- materials, textures and the burnt tree, made and compiled at load ---- */

// The marks on the ground darken it (multiplied in, as a stain would): the ground keeps its own light, shade and haze
// under them. The colour drawn is the share of the ground's colour left: 1 nothing, 0 black.
// The burnt ground: charcoal black with dark brown and a few ash flecks, ragged at its edge, where a ring of scorched
// brown grass fades into the green.
function burntGroundTexture(){
  const S=256,c=makeCanvas(S),k=c.getContext('2d'),r=mulberry32(23);
  const blob=(x,y,rad,col)=>{k.fillStyle=col;k.beginPath();k.arc(x,y,rad,0,Math.PI*2);k.fill();};
  const ring=(n,d0,d1,r0,r1,rgb,a0,a1)=>{for(let i=0;i<n;i++){const a=r()*Math.PI*2,d=S*(d0+(d1-d0)*Math.sqrt(r()));
    blob(S/2+Math.cos(a)*d,S/2+Math.sin(a)*d,r0+r()*(r1-r0),'rgba('+rgb+','+(a0+r()*(a1-a0)).toFixed(2)+')');}};
  ring(260,0.3,0.47,6,14,'150,122,92',0.3,0.6);   // scorched grass round the edge
  ring(420,0,0.36,8,18,'28,26,24',0.75,1);         // charcoal
  ring(160,0,0.38,2,8,'62,50,40',0.5,0.9);         // dark brown
  ring(70,0,0.34,1,3,'150,146,140',0.3,0.55);      // ash
  return canvasTexture(c,{name:'burntGround'});
}
/* The ground times a mix of white and the mark's colour, by the mark's alpha and its strength (material.stain, 0..1).
   No haze of its own: the ground under it has its haze already. */
function stainMaterial(name,map,color){
  const m=envShader(name,{
    blend:BABYLON.Constants.ALPHA_MULTIPLY,depthWrite:false,attributes:['position','uv'],uniforms:['uStain'],textures:{tMark:()=>map},
    bind:effect=>effect.setFloat4('uStain',color.r,color.g,color.b,m.stain),
    vertex:`precision highp float;attribute vec3 position;attribute vec2 uv;uniform mat4 world;uniform mat4 viewProjection;varying vec2 vAt;
void main(){vAt=uv;gl_Position=viewProjection*(world*vec4(position,1.0));}`,
    fragment:`precision highp float;uniform sampler2D tMark;uniform vec4 uStain;varying vec2 vAt;
void main(){vec4 c=texture2D(tMark,vAt);c.rgb=pow(c.rgb,vec3(2.2));gl_FragColor=vec4(mix(vec3(1.0),c.rgb*uStain.rgb,c.a*uStain.a),1.0);}`,
  });
  m.stain=0;
  return m;
}
const burntGroundMat=stainMaterial('burntGround',burntGroundTexture(),{r:1,g:1,b:1});
burntGroundMat.stain=BURN_SCAR_LOOK.groundOpacity;
// A burnt tree: a charred trunk, its top broken off, with a few bare stubs of branches (1 m high: scaled by the tree's
// height). Its colours vary between charcoal and dark brown.
const snagShape=(()=>{
  const coal={r:0.045,g:0.04,b:0.036},brown={r:0.085,g:0.065,b:0.05};
  const list=[Shape.tube(0.006,0.02,0.86,6,{open:true}).translate(0,0.43,0).flat().paint(coal)];
  const r=mulberry32(5);
  for(let i=0;i<7;i++){
    const len=0.06+r()*0.1,b=Shape.cone(0.005,len,4,{open:true});
    b.translate(0,len/2,0).rotateZ(Math.PI/2+0.35+r()*0.4).rotateY(r()*Math.PI*2).translate(0,0.3+r()*0.5,0);
    list.push(b.flat().paint(i%2?brown:coal));
  }
  return Shape.merge(list);
})();
const snagMat=surface({name:'snag',roughness:0.95,env:0.2});
const snagMesh=addMesh(snagShape,snagMat,null,{name:'snags',cast:true,receive:true});
setInstances(snagMesh,new Float32Array(BURN_SCAR_LOOK.snagMax*16),null,{fixed:false});
snagMesh.thinInstanceCount=0;snagMesh.setEnabled(false);
{const m=addMesh(snagShape,snagMat,null,{name:'standIn',cast:true,receive:true});writeInstance(setInstances(m,new Float32Array(16),null).instances.matrices,0,0,0,0,0,0,0,1,1,1,1);addWarmUpObject(m);}
{const m=addMesh(Shape.plane(1,1),burntGroundMat);addWarmUpObject(m);}

/* ---- a mark on the ground ---- */

// A mark over the ellipse at (cx, cz), radius ra along (ax, az) and rc across it, on the ground as drawn there
// (ground-decal-model.js): a mesh, or null (all of it on the lake).
function addGroundMark(cx,cz,ax,az,ra,rc,mat,order){
  const step=drawnGroundStepAt(cx,cz);
  const d=step>0?planGroundDecal(terrainHeight,cx,cz,ax,az,ra,rc,step,BURN_SCAR_LOOK.decalLiftM,0.3)
    :planGroundDecal(terrainHeight,cx,cz,ax,az,ra,rc,2,1.0,0.3); // no chunk drawn there (cannot happen near the aircraft)
  if(!d)return null;
  const m=addMesh(Shape.of(d.positions,d.indices,{uvs:d.uvs}),mat,null,{name:'groundMark',order});
  m.metadata={step};
  return m;
}
function removeGroundMark(m){if(m)removeNode(m);}

/* ---- the scar ---- */

const burnScar={
  x:0,z:0,         // the fire's middle
  entries:[],      // the drops that put some of it out: { time (flight seconds), all, points, shown }
  replayGround:false, // the drop replay shows the scorched ground meanwhile
  ground:null,     // the burnt ground's mark
  trees:null,      // the trees changed, to put back
};

/* A drop put out all of the fire at `fire` (all) or the points [{ x, z }] of it; time: the flight's time then.
   held: not shown yet (the drop replay shows it when its flames have died: showHeldBurnScar). */
function addBurnScar(fire,all,points,time,held,impact){
  if(burnScar.entries.length&&(burnScar.x!==fire.x||burnScar.z!==fire.z))clearBurnScar();
  burnScar.x=fire.x;burnScar.z=fire.z;
  burnScar.entries.push({time,all,impact,points:points.map(p=>({x:p.x,z:p.z})),shown:!held});
  refreshBurnScar();
}
/* The scar a drop leaves (nothing for a miss): the points the drop wetted, or all of the fire when it is out. */
function burnScarFromDrop(fire,impact,verdict,time,held){
  if(!verdict.hit)return;
  const wet=dropReplayCells(fire,impact,verdict.miss,WATER_DROP_CFG).filter(c=>c.wet);
  addBurnScar(fire,verdict.out,wet,time,held,impact);
}
function showHeldBurnScar(){
  let changed=false;
  for(const e of burnScar.entries)if(!e.shown){e.shown=true;changed=true;}
  if(changed)applyBurnScarTrees();
}
/* The drop replay shows the scorched ground under the fire while it plays (on), or no longer (off). */
function showReplayBurntGround(fire,on){
  if(on&&burnScar.entries.length&&(burnScar.x!==fire.x||burnScar.z!==fire.z))clearBurnScar();
  if(on){burnScar.x=fire.x;burnScar.z=fire.z;}
  burnScar.replayGround=on;
  placeBurntGround();
}
function clearBurnScar(){
  burnScar.entries.length=0;burnScar.replayGround=false;
  refreshBurnScar();
}

// The scar as it stands, from the drops shown (burn-scar-model.js).
function shownBurnScar(){
  const scar=newBurnScar(burnScar.x,burnScar.z);
  for(const e of burnScar.entries)if(e.shown)addToBurnScar(scar,e.all,e.points);
  return scar;
}
// Everything again: the ground's mark (laid on the ground as it is drawn now) and the trees.
function refreshBurnScar(){
  removeGroundMark(burnScar.ground);burnScar.ground=null;
  placeBurntGround();
  applyBurnScarTrees();
}
function placeBurntGround(){
  const want=burnScar.replayGround||burnScar.entries.length>0;
  if(!want){removeGroundMark(burnScar.ground);burnScar.ground=null;return;}
  if(burnScar.ground)return;
  const r=BURN_SCAR_CFG.burntRadiusM;
  burnScar.ground=addGroundMark(burnScar.x,burnScar.z,1,0,r,r,burntGroundMat,2);
}

/* ---- the trees ---- */

const SCAR_TREE={burnt:false,scorch:0};
function applyBurnScarTrees(){
  restoreScarTrees(burnScar.trees);burnScar.trees=null;
  const scar=shownBurnScar();
  if(burnScarEmpty(scar))return;
  const cfg=BURN_SCAR_CFG,L=BURN_SCAR_LOOK,changed={hidden:[],tinted:[],meshes:new Set()};
  const q=new Quat(),up=new Vec3(0,1,0),snagAt=snagMesh.instances.matrices;
  let snags=0;
  forEachTreeNear(scar.x,scar.z,cfg.scorchedRadiusM,(mesh,n,x,y,z,size,turn)=>{
    const t=burnScarTree(scar,x,z,cfg,SCAR_TREE),{matrices,colors}=mesh.instances;
    if(t.burnt){
      changed.hidden.push([mesh,n,matrices.slice(n*16,n*16+16)]);matrices.fill(0,n*16,n*16+15); // no size: not drawn
      if(snags<L.snagMax){
        q.setFromAxisAngle(up,turn);
        writeInstance(snagAt,snags++,x,y-0.3,z,q.x,q.y,q.z,q.w,size*1.1,size*(0.8+0.2*((n*7)%5)/4),size*1.1);
      }
    }else if(t.scorch>0){
      changed.tinted.push([mesh,n,colors.slice(n*4,n*4+4)]);
      for(let k=0;k<3;k++)colors[n*4+k]=lerp(colors[n*4+k],L.brown[k],t.scorch); // scorch: the share of brown
    }else return;
    changed.meshes.add(mesh);
  });
  sendScarTrees(changed);
  snagMesh.thinInstanceCount=snags;snagMesh.setEnabled(snags>0);
  if(snags){snagMesh.thinInstanceBufferUpdated('matrix');snagMesh.thinInstanceRefreshBoundingInfo(false);}
  burnScar.trees=changed;
}
function sendScarTrees(changed){
  for(const mesh of changed.meshes){if(mesh.isDisposed())continue;mesh.thinInstanceBufferUpdated('matrix');mesh.thinInstanceBufferUpdated('color');}
}
function restoreScarTrees(changed){
  snagMesh.thinInstanceCount=0;snagMesh.setEnabled(false);
  if(!changed)return;
  for(const [mesh,n,m] of changed.hidden)mesh.instances.matrices.set(m,n*16);
  for(const [mesh,n,c] of changed.tinted)mesh.instances.colors.set(c,n*4);
  sendScarTrees(changed);
}
// Every drawn tree within r of (x, z): fn(the kind's mesh, its instance, world x, foot y, z, height, turn, distance).
function forEachTreeNear(x,z,r,fn){
  const S=CH.size;
  for(let cz=Math.floor((z-r)/S);cz<=Math.floor((z+r)/S);cz++)for(let cx=Math.floor((x-r)/S);cx<=Math.floor((x+r)/S);cx++){
    const rec=chunks.get(chunkKey(cx,cz));
    if(!rec||!rec.trees||!rec.treeMeshes)continue;
    const T=rec.trees,count=[0,0],ox=cx*S,oz=cz*S;
    for(let i=0;i<T.length;i+=7){
      const kind=T[i+6]===0?0:1,n=count[kind]++,im=rec.treeMeshes[kind];
      if(!im)continue;
      const tx=ox+T[i],tz=oz+T[i+2],d=Math.hypot(tx-x,tz-z);
      if(d<r)fn(im,n,tx,T[i+1],tz,T[i+3],T[i+4],d);
    }
  }
}

/* ---- when it goes ---- */

SIM.on('task:start',()=>clearBurnScar());
SIM.on('reset',()=>clearBurnScar());
// a rewind to before a drop takes its part back
SIM.on('rewind',e=>{
  const n=burnScar.entries.length;
  burnScar.entries=burnScar.entries.filter(en=>en.time<=e.toTime);
  if(burnScar.entries.length!==n)refreshBurnScar();
});
// a chunk drawn again (another level of detail, or back in range) has its own trees and ground: the scar again on them
SIM.on('chunk:add',rec=>{
  if(!burnScar.ground&&!burnScar.trees)return;
  const S=CH.size,r=BURN_SCAR_CFG.scorchedRadiusM;
  if(burnScar.x+r<rec.cx*S||burnScar.x-r>(rec.cx+1)*S||burnScar.z+r<rec.cz*S||burnScar.z-r>(rec.cz+1)*S)return;
  refreshBurnScar();
});
