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
  const S=256,c=document.createElement('canvas');c.width=c.height=S;const k=c.getContext('2d'),r=mulberry32(23);
  const blob=(x,y,rad,col)=>{k.fillStyle=col;k.beginPath();k.arc(x,y,rad,0,Math.PI*2);k.fill();};
  const ring=(n,d0,d1,r0,r1,rgb,a0,a1)=>{for(let i=0;i<n;i++){const a=r()*Math.PI*2,d=S*(d0+(d1-d0)*Math.sqrt(r()));
    blob(S/2+Math.cos(a)*d,S/2+Math.sin(a)*d,r0+r()*(r1-r0),'rgba('+rgb+','+(a0+r()*(a1-a0)).toFixed(2)+')');}};
  ring(260,0.3,0.47,6,14,'150,122,92',0.3,0.6);   // scorched grass round the edge
  ring(420,0,0.36,8,18,'28,26,24',0.75,1);         // charcoal
  ring(160,0,0.38,2,8,'62,50,40',0.5,0.9);         // dark brown
  ring(70,0,0.34,1,3,'150,146,140',0.3,0.55);      // ash
  const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;return t;
}
// dst * (colour * alpha + 1 - alpha): the ground darkened toward the colour by the mark's alpha. No haze of their own
// (the generic haze, sky.js, whitened marks this dark into a white paste): the ground under them has its haze already.
function stainMaterial(map,color){
  return new THREE.MeshBasicMaterial({map,color,transparent:true,opacity:0,depthWrite:false,fog:false,premultipliedAlpha:true,
    blending:THREE.CustomBlending,blendEquation:THREE.AddEquation,blendSrc:THREE.DstColorFactor,blendDst:THREE.OneMinusSrcAlphaFactor});
}
const burntGroundMat=stainMaterial(burntGroundTexture(),0xffffff);
burntGroundMat.opacity=BURN_SCAR_LOOK.groundOpacity;
// A burnt tree: a charred trunk, its top broken off, with a few bare stubs of branches (1 m high: scaled by the tree's
// height). Its colours vary between charcoal and dark brown.
const snagGeo=(()=>{
  const coal=new THREE.Color(0.045,0.04,0.036),brown=new THREE.Color(0.085,0.065,0.05),list=[];
  const trunk=new THREE.CylinderGeometry(0.006,0.02,0.86,6,1,true);trunk.translate(0,0.43,0);list.push([trunk,coal]);
  const r=mulberry32(5);
  for(let i=0;i<7;i++){
    const len=0.06+r()*0.1,b=new THREE.ConeGeometry(0.005,len,4,1,true);
    b.translate(0,len/2,0);b.rotateZ(Math.PI/2+0.35+r()*0.4);b.rotateY(r()*Math.PI*2);b.translate(0,0.3+r()*0.5,0);
    list.push([b,i%2?brown:coal]);
  }
  return mergeGeos(list);
})();
const snagMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.95,metalness:0,envMapIntensity:0.2});
const snagMesh=new THREE.InstancedMesh(snagGeo,snagMat,BURN_SCAR_LOOK.snagMax);
snagMesh.count=0;snagMesh.castShadow=true;snagMesh.receiveShadow=true;snagMesh.frustumCulled=false;snagMesh.visible=false;
scene.add(snagMesh);
addWarmUpMaterials([burntGroundMat]);
(()=>{const m=new THREE.InstancedMesh(snagGeo,snagMat,1);m.castShadow=true;m.receiveShadow=true;addWarmUpObject(m);})();

/* ---- a mark on the ground ---- */

// A mark over the ellipse at (cx, cz), radius ra along (ax, az) and rc across it, on the ground as drawn there
// (ground-decal-model.js): a mesh added to the scene, or null (all of it on the lake).
function addGroundMark(cx,cz,ax,az,ra,rc,mat,order){
  const step=drawnGroundStepAt(cx,cz);
  const d=step>0?planGroundDecal(terrainHeight,cx,cz,ax,az,ra,rc,step,BURN_SCAR_LOOK.decalLiftM,0.3)
    :planGroundDecal(terrainHeight,cx,cz,ax,az,ra,rc,2,1.0,0.3); // no chunk drawn there (cannot happen near the aircraft)
  if(!d)return null;
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(d.positions,3));g.setAttribute('uv',new THREE.BufferAttribute(d.uvs,2));
  g.setIndex(new THREE.BufferAttribute(d.indices,1));
  const m=new THREE.Mesh(g,mat);
  m.renderOrder=order;m.frustumCulled=false;m.userData.step=step;
  scene.add(m);
  return m;
}
function removeGroundMark(m){if(m){scene.remove(m);m.geometry.dispose();}}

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
function addBurnScar(fire,all,points,time,held){
  if(burnScar.entries.length&&(burnScar.x!==fire.x||burnScar.z!==fire.z))clearBurnScar();
  burnScar.x=fire.x;burnScar.z=fire.z;
  burnScar.entries.push({time,all,points:points.map(p=>({x:p.x,z:p.z})),shown:!held});
  refreshBurnScar();
}
/* The scar a drop leaves (nothing for a miss): the points the drop wetted, or all of the fire when it is out. */
function burnScarFromDrop(fire,impact,verdict,time,held){
  if(!verdict.hit)return;
  const wet=dropReplayCells(fire,impact,verdict.miss,WATER_DROP_CFG).filter(c=>c.wet);
  addBurnScar(fire,verdict.out,wet,time,held);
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
  const m4=new THREE.Matrix4(),zero=new THREE.Matrix4().makeScale(0,0,0),col=new THREE.Color();
  const q=new THREE.Quaternion(),sc=new THREE.Vector3(),ps=new THREE.Vector3(),up=new THREE.Vector3(0,1,0);
  let snags=0;
  forEachTreeNear(scar.x,scar.z,cfg.scorchedRadiusM,(im,n,x,y,z,size,turn)=>{
    const t=burnScarTree(scar,x,z,cfg,SCAR_TREE);
    if(t.burnt){
      im.getMatrixAt(n,m4);changed.hidden.push([im,n,m4.clone()]);im.setMatrixAt(n,zero);
      if(snags<L.snagMax){
        q.setFromAxisAngle(up,turn);sc.set(size*1.1,size*(0.8+0.2*((n*7)%5)/4),size*1.1);ps.set(x,y-0.3,z);
        snagMesh.setMatrixAt(snags++,m4.compose(ps,q,sc));
      }
    }else if(t.scorch>0&&im.instanceColor){
      im.getColorAt(n,col);changed.tinted.push([im,n,col.clone()]);
      const k=t.scorch; // the share of brown
      im.setColorAt(n,col.setRGB(lerp(col.r,L.brown[0],k),lerp(col.g,L.brown[1],k),lerp(col.b,L.brown[2],k)));
    }else return;
    changed.meshes.add(im);
  });
  for(const im of changed.meshes){im.instanceMatrix.needsUpdate=true;if(im.instanceColor)im.instanceColor.needsUpdate=true;}
  snagMesh.count=snags;snagMesh.instanceMatrix.needsUpdate=true;snagMesh.visible=snags>0;
  burnScar.trees=changed;
}
function restoreScarTrees(changed){
  snagMesh.visible=false;snagMesh.count=0;
  if(!changed)return;
  for(const [im,n,m] of changed.hidden)im.setMatrixAt(n,m);
  for(const [im,n,c] of changed.tinted)im.setColorAt(n,c);
  for(const im of changed.meshes){im.instanceMatrix.needsUpdate=true;if(im.instanceColor)im.instanceColor.needsUpdate=true;}
}
// Every drawn tree within r of (x, z): fn(instanced mesh, its instance, world x, foot y, z, height, turn, distance).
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

SIM.on('task:start',e=>{if(!e||!e.continued)clearBurnScar();});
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
