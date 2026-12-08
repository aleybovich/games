'use strict';
/* js/core/chunks.js: Streamed terrain chunks and nav-map tiles, built in a worker. */
/* ---- shoreline cabins: the placement rule is js/core/cabin-sites.js; this is the plumbing around it ---- */
// One search object per thread (the worker makes its own from the same source). Both read the exact
// terrain function, so a chunk has the same cabin, or none, on either thread, at every level of
// detail and whatever the graphics quality.
const cabinSites=createCabinSiteSearch(terrainHeight);

// The cabin record of chunk (cx,cz) (docs/ARCHITECTURE.md 4.7), or null. Depends only on the chunk coordinates.
function findCabin(cx,cz,S){
  return cabinSites.findSite(cx,cz,S);
}

/* ---- landmarks: the placement rule is js/core/landmark-sites.js; one search object per thread, like the cabins' ---- */
// Nothing in the water where the pilot takes off from home: a lane from the home berth along its heading.
const LANDMARK_KEEP_OUT=[{ax:START.x,az:START.z,bx:START.x+Math.sin(START.heading)*3200,bz:START.z-Math.cos(START.heading)*3200,r:220}];
const landmarkSites=createLandmarkSearch(terrainHeight,cabinSites.chunkMayHaveCabin,LANDMARK_KEEP_OUT);
// The landmark record of chunk (cx,cz) (docs/ARCHITECTURE.md 4.7), or null. Depends only on the chunk coordinates.
function findLandmark(cx,cz,S){
  return landmarkSites.findLandmark(cx,cz,S);
}
// The list of trees or boulders without the instances that would stand in the landmark.
function instancesClearOfLandmark(list,stride,ox,oz,landmark,radiusPerSize){
  const kept=[];
  for(let i=0;i<list.length;i+=stride){
    if(!landmarkSites.keepsClearOfLandmark(landmark,ox+list[i],oz+list[i+2],list[i+3]*radiusPerSize))continue;
    for(let k=0;k<stride;k++)kept.push(list[i+k]);
  }
  return kept;
}

// Trees and boulders are stored as flat lists of `stride` numbers per instance: x, y, z (chunk-local) and size first.
// Returns the list without the instances that would stand in the cabin, on its dock or in the berth.
function instancesClearOfCabin(list,stride,ox,oz,site,radiusPerSize){
  const kept=[];
  for(let i=0;i<list.length;i+=stride){
    const radius=list[i+3]*radiusPerSize;
    if(!cabinSites.keepsClearOfSite(site,ox+list[i],oz+list[i+2],radius))continue;
    for(let k=0;k<stride;k++)kept.push(list[i+k]);
  }
  return kept;
}
function treesClearOfCabin(trees,ox,oz,site){
  const CROWN_RADIUS_PER_SIZE=0.3; // a tree of size s (its height in m) is about 0.3 s wide to each side
  return instancesClearOfCabin(trees,7,ox,oz,site,CROWN_RADIUS_PER_SIZE);
}
function rocksClearOfCabin(rocks,ox,oz,site){
  const ROCK_RADIUS_PER_SIZE=1.3;
  return instancesClearOfCabin(rocks,8,ox,oz,site,ROCK_RADIUS_PER_SIZE);
}
// The same for the home dock (js/core/home-site.js): HOME_CLEARING is a list of capsules { ax, az, bx, bz, r } in world
// metres; the worker gets a copy. Instances of a chunk that does not come near them are all kept.
function instancesClearOfHome(list,stride,ox,oz,size,radiusPerSize){
  const REACH_M=30; // wider than any crown or boulder
  const near=HOME_CLEARING.filter(c=>{
    const r=c.r+REACH_M;
    return Math.max(c.ax,c.bx)+r>ox&&Math.min(c.ax,c.bx)-r<ox+size&&Math.max(c.az,c.bz)+r>oz&&Math.min(c.az,c.bz)-r<oz+size;
  });
  if(!near.length)return list;
  const kept=[];
  for(let i=0;i<list.length;i+=stride){
    const x=ox+list[i],z=oz+list[i+2],radius=list[i+3]*radiusPerSize;
    if(near.some(c=>{
      const abX=c.bx-c.ax,abZ=c.bz-c.az,len2=abX*abX+abZ*abZ;
      const t=len2>0?Math.max(0,Math.min(1,((x-c.ax)*abX+(z-c.az)*abZ)/len2)):0;
      return Math.hypot(x-c.ax-abX*t,z-c.az-abZ*t)<c.r+radius;
    }))continue;
    for(let k=0;k<stride;k++)kept.push(list[i+k]);
  }
  return kept;
}

/* ---- a glacier's ice on its chunk (js/core/ice-field-model.js) ---- */
// A chunk drawn with at least this many grid cells a side has the fine model of the glacier's snout over it
// (js/core/glacier-model.js), so its own ice starts where that model ends; a coarser chunk carries all of the ice.
const ICE_FINE_MIN_SEGS=64;
/* Adds the glacier's ice to a chunk's grid of heights H (W x W nodes, `step` apart, the first one a step outside
   the chunk at ox, oz), so the ice is the chunk's own ground. Returns what its shader needs per node, 8 numbers:
   ice (how much ice, old snow on it, how broken, rubble) and flow (metres up the flow line, metres off it, 0, how
   much of a calving face). */
function addIceToChunk(field,H,W,ox,oz,step,n){
  const fine=n>=ICE_FINE_MIN_SEGS,at={},data=new Float32Array(W*W*8);
  for(let j=0;j<W;j++)for(let i=0;i<W;i++){
    const k=j*W+i;
    if(!(field.sampleForChunk(ox+(i-1)*step,oz+(j-1)*step,H[k],step,fine,at)>0))continue;
    H[k]=at.top;
    data[k*8]=Math.min(1,at.thick/3);data[k*8+1]=at.firn;data[k*8+2]=at.broken;data[k*8+3]=at.debris;
    data[k*8+4]=at.s;data[k*8+5]=at.a;data[k*8+7]=at.front;
  }
  return data;
}

/* ---- streamed terrain chunks (built in a worker) ---- */
function buildChunkData(cx,cz,n,S,treeMode,rocks,dens){
  const step=S/n,ox=cx*S,oz=cz*S,W=n+3;const H=new Float32Array(W*W);let hmax=-1e9;
  for(let j=0;j<W;j++)for(let i=0;i<W;i++)H[j*W+i]=terrainHeight(ox+(i-1)*step,oz+(j-1)*step);
  // the record never depends on the level of detail; a glacier's ice is part of the chunk's ground
  const cabin=findCabin(cx,cz,S),landmark=findLandmark(cx,cz,S);
  const iceField=landmark&&landmark.kind==='glacier'?createIceField(landmark,terrainHeight,S):null;
  const iceGrid=iceField?addIceToChunk(iceField,H,W,ox,oz,step,n):null;
  for(let k=0;k<W*W;k++)if(H[k]>hmax)hmax=H[k];
  const hm=new Uint8Array(64*64);
  for(let j=0;j<64;j++)for(let i=0;i<64;i++){const fx=i*n/64+1,fz=j*n/64+1;const i0=Math.floor(fx),j0=Math.floor(fz),tx=fx-i0,tz=fz-j0;
    const h=lerp(lerp(H[j0*W+i0],H[j0*W+i0+1],tx),lerp(H[(j0+1)*W+i0],H[(j0+1)*W+i0+1],tx),tz);hm[j*64+i]=clamp(Math.round((h+24)/32*255),0,255);}
  const out={cx,cz,n,hmax,hm,empty:hmax<-50};const transfer=[hm.buffer];
  // before the empty test, which depends on the level of detail
  if(cabin)out.cabin=cabin;
  if(landmark)out.landmark=landmark;
  if(out.empty)return {out,transfer};
  const vc=(n+1)*(n+1),sk=4*(n+1),V=vc+sk;
  const pos=new Float32Array(V*3),nor=new Float32Array(V*3),spl=new Uint8Array(V*3);
  const ice=iceGrid?new Float32Array(V*4):null,flow=iceGrid?new Float32Array(V*4):null;
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){const k=j*(n+1)+i,hi=(j+1)*W+(i+1),h=H[hi];
    pos[k*3]=i*step;pos[k*3+1]=h;pos[k*3+2]=j*step;
    let nx=H[hi-1]-H[hi+1],ny=2*step,nz=H[hi-W]-H[hi+W];const l=Math.hypot(nx,ny,nz);nor[k*3]=nx/l;nor[k*3+1]=ny/l;nor[k*3+2]=nz/l;
    const wx=ox+i*step,wz=oz+j*step;
    spl[k*3]=Math.round(smooth(-0.15,0.35,N3(wx*0.0026+5,wz*0.0026-3))*255);spl[k*3+1]=Math.round(clamp(N4(wx*0.0021,wz*0.0021)*0.9+0.5,0,1)*255);spl[k*3+2]=0;
    if(iceGrid)for(let c=0;c<4;c++){ice[k*4+c]=iceGrid[hi*8+c];flow[k*4+c]=iceGrid[hi*8+4+c];}}
  // skirts hide cracks between levels of detail
  const edges=[[],[],[],[]];for(let i=0;i<=n;i++){edges[0].push(i);edges[1].push(n*(n+1)+i);edges[2].push(i*(n+1));edges[3].push(i*(n+1)+n);}
  let sv=vc;const skirtIdx=[];
  edges.forEach(e=>{const base=sv;e.forEach(k=>{pos[sv*3]=pos[k*3];pos[sv*3+1]=pos[k*3+1]-30;pos[sv*3+2]=pos[k*3+2];nor[sv*3]=nor[k*3];nor[sv*3+1]=nor[k*3+1];nor[sv*3+2]=nor[k*3+2];spl[sv*3]=spl[k*3];spl[sv*3+1]=spl[k*3+1];
      if(iceGrid)for(let c=0;c<4;c++){ice[sv*4+c]=ice[k*4+c];flow[sv*4+c]=flow[k*4+c];}sv++;});
    for(let i=0;i<n;i++){const a=e[i],b=e[i+1],c=base+i,d=base+i+1;skirtIdx.push(a,b,c,b,d,c,a,c,b,b,c,d);}});
  const idx=new Uint32Array(n*n*6+skirtIdx.length);let p=0;
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1;idx[p++]=a;idx[p++]=c;idx[p++]=b;idx[p++]=b;idx[p++]=c;idx[p++]=d;}
  for(let i=0;i<skirtIdx.length;i++)idx[p++]=skirtIdx[i];
  out.pos=pos;out.nor=nor;out.spl=spl;out.idx=idx;transfer.push(pos.buffer,nor.buffer,spl.buffer,idx.buffer);
  if(iceGrid){out.ice=ice;out.flow=flow;transfer.push(ice.buffer,flow.buffer);}
  // the fine ice (the snout, the loose ice) is thousands of vertices: worked out here, off the main thread
  const fineIce=iceField?glacierIceData(landmark,iceField,terrainHeight,step,n>=ICE_FINE_MIN_SEGS,dens):null;
  if(fineIce){out.fineIce=fineIce;transfer.push(fineIce.position.buffer,fineIce.ice.buffer,fineIce.flow.buffer,fineIce.bob.buffer,fineIce.index.buffer);
    if(fineIce.brash)transfer.push(fineIce.brash.buffer);}
  const hAt=(x,z)=>{const fx=x/step+1,fz=z/step+1;const i0=Math.floor(fx),j0=Math.floor(fz);const tx=fx-i0,tz=fz-j0;
    return lerp(lerp(H[j0*W+i0],H[j0*W+i0+1],tx),lerp(H[(j0+1)*W+i0],H[(j0+1)*W+i0+1],tx),tz);};
  const slopeAt=(x,z)=>{const e=Math.max(step,6);return (Math.abs(hAt(Math.min(S-0.1,x+e),z)-hAt(Math.max(0,x-e),z))+Math.abs(hAt(x,Math.min(S-0.1,z+e))-hAt(x,Math.max(0,z-e))))/(2*e);};
  if(treeMode&&hmax>6){
    const rnd=mulberry32((cx*73856093)^(cz*19349663));const target=Math.floor(2400*dens);const T=[];
    for(let t=0;t<target*3&&T.length/7<target;t++){
      // every attempt draws the same numbers whatever the outcome, so trees keep their place when the chunk changes detail level
      const x=rnd()*S,z=rnd()*S,r1=rnd(),r2=rnd(),r3=rnd(),r4=rnd(),r5=rnd(),r6=rnd();
      const h0=hAt(x,z);if(h0<4)continue;
      const sl=slopeAt(x,z);if(sl>1.25)continue;
      const wx=ox+x,wz=oz+z;const forest=N3(wx*0.0026+5,wz*0.0026-3);const line=470+N4(wx*0.002,wz*0.002)*70;
      if(h0>line)continue;const dsty=smooth(-0.30,0.25,forest-h0/line*0.35)*1.1+0.03;if(r1>dsty)continue;
      const h=terrainHeight(wx,wz);if(h<4)continue;
      const isDec=h<140&&N4(wx*0.004,wz*0.004)>0.22&&r2<0.75;
      const s=isDec?(8+r3*6):(12+r3*12)*(1-h/line*0.45);
      T.push(x,h-0.3,z,s,r4*6.283,0.72+r5*0.5,isDec?(r6<0.1?2:1):0);}
    const clearT=landmark?instancesClearOfLandmark(T,7,ox,oz,landmark,0.3):T;
    out.trees=new Float32Array(instancesClearOfHome(cabin?treesClearOfCabin(clearT,ox,oz,cabin):clearT,7,ox,oz,S,0.3));transfer.push(out.trees.buffer);
  }
  if(rocks){
    const rnd=mulberry32(((cx*83492791)^(cz*2654435761))>>>0);const R=[];
    for(let t=0;t<700&&R.length/8<110;t++){const x=rnd()*S,z=rnd()*S,h0=hAt(x,z);const sl=slopeAt(x,z);
      const shore=h0>-1.8&&h0<3.5,cliff=sl>0.55&&h0>3&&h0<520;if(!(shore||cliff))continue;if(shore&&rnd()<0.35)continue;
      const wx=ox+x,wz=oz+z;const h=terrainHeight(wx,wz);const s=(shore?0.5+rnd()*rnd()*3.2:1+rnd()*3.5);
      R.push(x,h-s*0.22,z,s,rnd()*6.28,rnd()*6.28,rnd()*0.5,0.75+rnd()*0.5);}
    const clearR=landmark?instancesClearOfLandmark(R,8,ox,oz,landmark,1.3):R;
    out.rocks=new Float32Array(instancesClearOfHome(cabin?rocksClearOfCabin(clearR,ox,oz,cabin):clearR,8,ox,oz,S,1.3));transfer.push(out.rocks.buffer);
  }
  return {out,transfer};
}
// one tile of the nav map: tinted relief, coloured by depth, forest, rock and snow; lit from the north-west
function buildMapTile(tx,tz,T,R){
  const W=R+2,sp=T/R,H=new Float32Array(W*W),ox=tx*T,oz=tz*T;
  for(let j=0;j<W;j++)for(let i=0;i<W;i++)H[j*W+i]=terrainHeight(ox+(i-0.5)*sp,oz+(j-0.5)*sp);
  const px=new Uint8ClampedArray(R*R*4);
  for(let j=0;j<R;j++)for(let i=0;i<R;i++){
    const k=(j+1)*W+i+1,h=H[k];let r,g,b,a=250;
    if(h<=0){const d=Math.sqrt(clamp(-h/34,0,1));r=lerp(96,20,d);g=lerp(170,58,d);b=lerp(182,96,d);a=lerp(215,150,d);}
    else{
      const dx=(H[k+1]-H[k-1])/(2*sp),dz=(H[k+W]-H[k-W])/(2*sp),sl=Math.hypot(dx,dz);
      const wx=ox+(i+0.5)*sp,wz=oz+(j+0.5)*sp;
      const f=smooth(-0.15,0.35,N3(wx*0.0026+5,wz*0.0026-3))*(1-smooth(420,520,h));
      r=lerp(140,62,f);g=lerp(158,104,f);b=lerp(96,70,f);
      if(h<3){const t=h/3;r=lerp(206,r,t);g=lerp(194,g,t);b=lerp(158,b,t);}
      const rk=clamp(smooth(0.55,1.05,sl)+smooth(520,660,h)*0.8,0,1);r=lerp(r,134,rk);g=lerp(g,130,rk);b=lerp(b,124,rk);
      const sn=smooth(480,560,h)*(1-smooth(0.9,1.6,sl));r=lerp(r,240,sn);g=lerp(g,244,sn);b=lerp(b,248,sn);
      const sh=clamp(1+(dx+dz)*0.42,0.52,1.42);r*=sh;g*=sh;b*=sh;
      if(H[k-1]<=0||H[k+1]<=0||H[k-W]<=0||H[k+W]<=0){r*=0.55;g*=0.6;b*=0.62;} // coastline
    }
    // opaque: the colour as it showed over the map's dark glass, so the overlapping edges of tiles never show as seams
    const o=(j*R+i)*4,t=a/255;px[o]=r*t+16*(1-t);px[o+1]=g*t+34*(1-t);px[o+2]=b*t+46*(1-t);px[o+3]=255;}
  return px;
}
const WORKER_SRC=['const clamp='+clamp.toString()+';','const lerp='+lerp.toString()+';','const smooth='+smooth.toString()+';',
  mulberry32.toString(),makeNoise.toString(),fbm.toString(),ridged.toString(),
  'const N1=makeNoise(1337),N2=makeNoise(4242),N3=makeNoise(777),N4=makeNoise(9001);',terrainHeight.toString(),
  createCabinSiteSearch.toString(),'const cabinSites=createCabinSiteSearch(terrainHeight);',
  createLandmarkSearch.toString(),'const landmarkSites=createLandmarkSearch(terrainHeight,cabinSites.chunkMayHaveCabin,'+JSON.stringify(LANDMARK_KEEP_OUT)+');',
  findLandmark.toString(),instancesClearOfLandmark.toString(),
  createIceField.toString(),'const ICE_FINE_MIN_SEGS='+ICE_FINE_MIN_SEGS+';',addIceToChunk.toString(),glacierIceSource(),
  findCabin.toString(),instancesClearOfCabin.toString(),'const HOME_CLEARING='+JSON.stringify(HOME_CLEARING)+';',instancesClearOfHome.toString(),treesClearOfCabin.toString(),rocksClearOfCabin.toString(),
  buildChunkData.toString(),buildMapTile.toString(),
  'onmessage=e=>{const d=e.data;if(d.cabinQuery){postMessage({cabinQuery:1,cx:d.cx,cz:d.cz,cabin:findCabin(d.cx,d.cz,d.size)});return;}if(d.map){const px=buildMapTile(d.tx,d.tz,d.T,d.R);postMessage({map:1,tx:d.tx,tz:d.tz,T:d.T,px},[px.buffer]);return;}const r=buildChunkData(d.cx,d.cz,d.segs,d.size,d.trees,d.rocks,d.dens);r.out.id=d.id;postMessage(r.out,r.transfer);};'].join('\n');
let worker=null;const syncQueue=[];
try{worker=new Worker(URL.createObjectURL(new Blob([WORKER_SRC],{type:'text/javascript'})));worker.onmessage=e=>{if(e.data.cabinQuery)onCabinAnswer(e.data);else if(e.data.map)onMapTile(e.data);else queueArrivedChunk(e.data);};
  worker.onerror=()=>{worker=null;for(const [k,p] of pending)syncQueue.push(p.msg);answerCabinQueriesHere();};}catch(e){worker=null;}
const chunks=new Map(),pending=new Map();let reqId=0;
const TREE_DENS=HQ?1:0.55;
function chunkKey(cx,cz){return cx+','+cz;}
/* The grid step (m) the terrain is drawn with at world (x, z), or 0 when no chunk is drawn there
   (ground-decal-model.js lays marks on it). */
function drawnGroundStepAt(x,z){
  const rec=chunks.get(chunkKey(Math.floor(x/CH.size),Math.floor(z/CH.size)));
  return rec&&rec.lod?CH.size/rec.lod.segs:0;
}
function lodFor(ring){
  if(HQ){if(ring<=1)return{segs:128,trees:2,rocks:1};if(ring===2)return{segs:64,trees:1,rocks:1};if(ring===3)return{segs:32,trees:1,rocks:0};if(ring===4)return{segs:32,trees:1,rocks:0};return{segs:16,trees:0,rocks:0};}
  if(ring<=1)return{segs:64,trees:2,rocks:1};if(ring===2)return{segs:32,trees:1,rocks:0};return{segs:16,trees:0,rocks:0};}
const lodKey=l=>l.segs+'/'+l.trees+'/'+l.rocks;
function requestChunk(cx,cz,lod){const id=++reqId;const msg={id,cx,cz,segs:lod.segs,size:CH.size,trees:lod.trees,rocks:lod.rocks,dens:TREE_DENS};
  pending.set(chunkKey(cx,cz),{id,lod,msg});if(worker)worker.postMessage(msg);else syncQueue.push(msg);}
function boundGeo(base,sphere){const g=new THREE.BufferGeometry();g.index=base.index;for(const k in base.attributes)g.setAttribute(k,base.attributes[k]);g.boundingSphere=sphere;return g;}
// Turns a chunk's data from the worker into meshes and puts them in the scene (js/core/chunk-arrivals.js decides
// when). Returns the chunk record, or null when the data is no longer wanted.
function onChunkData(d){
  const key=chunkKey(d.cx,d.cz);const p=pending.get(key);if(!p||p.id!==d.id)return null;pending.delete(key);
  // (the worker has looked for the chunk's landmark: the main thread need not, when the aircraft's ground is asked for)
  if(!landmarkAnswers.has(key))landmarkAnswers.set(key,d.landmark||null);
  const S=CH.size,ox=d.cx*S,oz=d.cz*S;const group=new THREE.Group();group.position.set(ox,0,oz);
  // trees: the scenery's tree list (chunk-local, see buildChunkData), also what the aircraft can hit (treesNear)
  const rec={cx:d.cx,cz:d.cz,lod:p.lod,group,hm:d.hm,dispose:[],trees:d.trees&&d.trees.length?d.trees:null};
  if(!d.empty){
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(d.pos,3));geo.setAttribute('normal',new THREE.BufferAttribute(d.nor,3));
    geo.setAttribute('splat',new THREE.BufferAttribute(d.spl,3,true));geo.setIndex(new THREE.BufferAttribute(d.idx,1));geo.computeBoundingSphere();
    if(d.ice){geo.setAttribute('ice',new THREE.BufferAttribute(d.ice,4));geo.setAttribute('flow',new THREE.BufferAttribute(d.flow,4));}
    const mesh=new THREE.Mesh(geo,d.ice?terrainIceMat:terrainMat);mesh.receiveShadow=true;mesh.castShadow=!!csm;group.add(mesh);rec.dispose.push(geo);
    const sphere=new THREE.Sphere(new THREE.Vector3(S/2,Math.max(0,d.hmax/2),S/2),S*0.75+Math.max(0,d.hmax)*0.5);
    if(d.trees&&d.trees.length){
      const lists=[[],[],[]];for(let i=0;i<d.trees.length;i+=7)lists[d.trees[i+6]===0?0:1].push(i);
      const m4=new THREE.Matrix4(),q=new THREE.Quaternion(),sc=new THREE.Vector3(),ps=new THREE.Vector3(),up=new THREE.Vector3(0,1,0),col=new THREE.Color();
      const cards=p.lod.trees===2;
      rec.treeMeshes=[null,null]; // by kind (conifer, broadleaf): instance n is the kind's n-th tree in rec.trees (the drop replay's burnt trees)
      [0,1].forEach(type=>{const L=lists[type];if(!L.length)return;
        const base=cards?(type===0?coniferCards:decidCards):coneGeo;
        const im=new THREE.InstancedMesh(boundGeo(base,sphere),cards?treeMat:coneMat,L.length);
        L.forEach((i,n)=>{const t=d.trees;const s=t[i+3];q.setFromAxisAngle(up,t[i+4]);sc.set(s*(0.92+((n*7)%5)*0.04),s,s*(0.92+((n*3)%5)*0.04));ps.set(t[i],t[i+1],t[i+2]);
          m4.compose(ps,q,sc);im.setMatrixAt(n,m4);const sh=t[i+5];
          if(t[i+6]===2)col.setRGB(1.0*sh,0.72*sh,0.32*sh);else if(type===1)col.setRGB(sh*0.9,sh*0.95,sh*0.75);else col.setRGB(sh*0.92,sh,sh*0.95);im.setColorAt(n,col);});
        im.instanceMatrix.needsUpdate=true;if(im.instanceColor)im.instanceColor.needsUpdate=true;rec.treeMeshes[type]=im;
        const farLod=HQ&&p.lod.segs<64;im.castShadow=(!!csm&&!farLod)||cards;if(farLod)im.layers.set(1);im.receiveShadow=true;if(cards)im.customDepthMaterial=treeDepth;group.add(im);rec.dispose.push(im);});
    }
    if(d.rocks&&d.rocks.length){const n=d.rocks.length/8;const im=new THREE.InstancedMesh(boundGeo(rockGeo,sphere),rockMat,n);const e=new THREE.Euler(),m4=new THREE.Matrix4(),q=new THREE.Quaternion(),sc=new THREE.Vector3(),ps=new THREE.Vector3(),col=new THREE.Color();
      for(let k=0;k<n;k++){const r=d.rocks,i=k*8;e.set(r[i+6],r[i+4],r[i+5]*0.3);q.setFromEuler(e);sc.set(r[i+3]*1.2,r[i+3],r[i+3]);ps.set(r[i],r[i+1],r[i+2]);m4.compose(ps,q,sc);im.setMatrixAt(k,m4);col.setScalar(r[i+7]);im.setColorAt(k,col);}
      im.instanceMatrix.needsUpdate=true;if(im.instanceColor)im.instanceColor.needsUpdate=true;im.castShadow=true;im.receiveShadow=true;group.add(im);rec.dispose.push(im);}
  }
  if(d.cabin)addCabinToChunk(rec,d);
  if(d.landmark)addLandmarkToChunk(rec,d);
  const old=chunks.get(key);if(old)disposeChunk(old);
  chunks.set(key,rec);scene.add(rec.group);hmBlit(rec);
  SIM.emit('chunk:add',rec);
  return rec;
}
function disposeChunk(rec){scene.remove(rec.group);rec.dispose.forEach(d=>d.dispose());SIM.emit('chunk:remove',rec);}

/* ---- cabins on loaded chunks ---- */
const CABIN_MODEL_MIN_SEGS=32; // coarser chunks (the far rings) get the far model (buildFarCabin): their ground is too rough to stand on

// Height of a chunk's terrain as it is drawn (exact on its triangles) at chunk-local x,z. `d` is the worker's chunk data.
function chunkMeshGround(d){
  const n=d.n,step=CH.size/n,pos=d.pos;
  const node=(i,j)=>pos[(j*(n+1)+i)*3+1];
  return (x,z)=>{
    const fx=clamp(x/step,0,n-1e-6),fz=clamp(z/step,0,n-1e-6);
    const i=Math.floor(fx),j=Math.floor(fz),tx=fx-i,tz=fz-j;
    const a=node(i,j),b=node(i+1,j),c=node(i,j+1),e=node(i+1,j+1);
    // each cell is two triangles split along the b-c diagonal
    return tx+tz<=1?a+(b-a)*tx+(c-a)*tz:e+(c-e)*(1-tx)+(b-e)*(1-tz);
  };
}

// Gives a newly built chunk its cabin: the record at once, the model (the full one when the chunk is detailed
// enough, the far one when not) as a job of its own a little later (js/core/chunk-arrivals.js).
function addCabinToChunk(rec,d){
  rec.cabin=d.cabin;
  if(d.empty)return;
  cabinJobs.push({rec,d});
}
// Builds the cabin model of a chunk that is still in the scene; returns its group, or null.
function buildCabinModel(rec,d){
  if(chunks.get(chunkKey(rec.cx,rec.cz))!==rec)return null;
  const ox=rec.cx*CH.size,oz=rec.cz*CH.size;
  const meshGround=chunkMeshGround(d);
  const build=d.n<CABIN_MODEL_MIN_SEGS?buildFarCabin:buildCabin;
  const cabin=build(d.cabin,(x,z)=>meshGround(x-ox,z-oz));
  cabin.group.position.set(d.cabin.x-ox,0,d.cabin.z-oz);
  rec.group.add(cabin.group);
  cabin.geometries.forEach(g=>rec.dispose.push(g));
  return cabin.group;
}

/* ---- landmarks on loaded chunks ---- */
// Gives a newly built chunk its landmark: the record at once, the model as a job of its own a little later.
function addLandmarkToChunk(rec,d){
  rec.landmark=d.landmark;
  if(d.empty)return;
  cabinJobs.push({rec,d,landmark:true});
}
// Builds the landmark model of a chunk that is still in the scene; returns its group, or null.
function buildLandmarkModel(rec,d){
  if(chunks.get(chunkKey(rec.cx,rec.cz))!==rec)return null;
  const ox=rec.cx*CH.size,oz=rec.cz*CH.size;
  const meshGround=chunkMeshGround(d),S=CH.size;
  // the ground as drawn; what a landmark has beyond its chunk's edge (the rock about a waterfall reaches wide)
  // lies on the ground as worked out, which the neighbour's mesh follows
  const ground=(x,z)=>x>=ox&&x<=ox+S&&z>=oz&&z<=oz+S?meshGround(x-ox,z-oz):groundHeight(x,z);
  const built=buildLandmark(d.landmark,ground,d.n>=CABIN_MODEL_MIN_SEGS,rec,d.n,d.fineIce);
  built.group.position.set(built.origin.x-ox,0,built.origin.z-oz);
  rec.group.add(built.group);
  built.geometries.forEach(g=>rec.dispose.push(g));
  return built.group;
}
/* ---- the ground the aircraft meets: the terrain, and on a glacier the ice that lies on it ----
   The physics, the camera and the crash reasons ask here, not terrainHeight: a glacier is solid. Away from a
   glacier's chunk the answer is terrainHeight's own number (tests/e2e/golden.test.js). */
const ICE_GROUND={fields:new Map(),cx:NaN,cz:NaN,field:null,at:{}};
// The ice field (js/core/ice-field-model.js) of the glacier in the chunk that holds world x, z, or null.
function iceFieldAt(x,z){
  const G=ICE_GROUND,cx=Math.floor(x/CH.size),cz=Math.floor(z/CH.size);
  if(cx===G.cx&&cz===G.cz)return G.field;
  const key=chunkKey(cx,cz);
  if(!G.fields.has(key)){
    const landmark=landmarkInChunk(cx,cz);
    G.fields.set(key,landmark&&landmark.kind==='glacier'?createIceField(landmark,terrainHeight,CH.size):null);
  }
  G.cx=cx;G.cz=cz;G.field=G.fields.get(key);
  return G.field;
}
// The height of the ground at world x, z (m; negative: the sea bed): the top of the ice where a glacier lies.
function groundHeight(x,z){
  const bed=terrainHeight(x,z),field=iceFieldAt(x,z);
  return field&&field.sample(x,z,bed,ICE_GROUND.at)>0?ICE_GROUND.at.top:bed;
}
// True where that ground is a glacier's ice.
function groundIsIce(x,z){
  const field=iceFieldAt(x,z);
  return !!field&&field.sample(x,z,terrainHeight(x,z),ICE_GROUND.at)>0;
}

/* ---- landmark lookups for the public API (sim.world.landmarks / landmarkInChunk / landmarksWithin) ---- */
const landmarkAnswers=new Map(); // chunk key -> record or null
// The landmark of chunk (cx,cz), or null, without building the chunk (found here, on the main thread; kept).
function landmarkInChunk(cx,cz){
  if(!landmarkSites.chunkMayHaveLandmark(cx,cz))return null;
  const key=chunkKey(cx,cz);
  if(!landmarkAnswers.has(key))landmarkAnswers.set(key,findLandmark(cx,cz,CH.size));
  return landmarkAnswers.get(key);
}
// The landmark records within radiusM of world x,z, nearest first; chunks need not be loaded.
function landmarksWithin(x,z,radiusM){
  const S=CH.size,found=[];
  const distance=l=>Math.hypot(l.x-x,l.z-z);
  for(let cz=Math.floor((z-radiusM)/S);cz<=Math.floor((z+radiusM)/S);cz++){
    for(let cx=Math.floor((x-radiusM)/S);cx<=Math.floor((x+radiusM)/S);cx++){
      const landmark=landmarkInChunk(cx,cz);
      if(landmark&&distance(landmark)<=radiusM)found.push(landmark);
    }
  }
  return found.sort((a,b)=>distance(a)-distance(b));
}

/* ---- cabin lookups for the public API (sim.world.cabins / cabinInChunk / cabinsWithin) ---- */
const CABIN_QUERY_CACHE_MAX=4000;
const cabinQueries=new Map(); // chunk key -> {promise, resolve, cx, cz, done}
// Resolves to the cabin of chunk (cx,cz), or null, without building the chunk. Answers are cached.
function queryCabin(cx,cz){
  const key=chunkKey(cx,cz);
  let q=cabinQueries.get(key);
  if(q)return q.promise;
  if(cabinQueries.size>=CABIN_QUERY_CACHE_MAX)dropAnsweredCabinQueries();
  q={cx,cz,done:false,resolve:null,promise:null};
  q.promise=new Promise(resolve=>{q.resolve=resolve;});
  cabinQueries.set(key,q);
  if(worker)worker.postMessage({cabinQuery:1,cx,cz,size:CH.size});
  else answerCabinQuery(q,findCabin(cx,cz,CH.size));
  return q.promise;
}
function answerCabinQuery(q,cabin){
  if(q.done)return;
  q.done=true;
  q.resolve(cabin||null);
}
function onCabinAnswer(d){
  const q=cabinQueries.get(chunkKey(d.cx,d.cz));
  if(q)answerCabinQuery(q,d.cabin);
}
// the worker died: answer whatever is still waiting on the main thread
function answerCabinQueriesHere(){
  for(const q of cabinQueries.values())if(!q.done)answerCabinQuery(q,findCabin(q.cx,q.cz,CH.size));
}
function dropAnsweredCabinQueries(){
  for(const [key,q] of cabinQueries)if(q.done)cabinQueries.delete(key);
}
// Resolves to the cabin records of every chunk that touches the circle around x,z, nearest first.
function queryCabinsWithin(x,z,radiusM){
  const S=CH.size,asked=[];
  for(let cz=Math.floor((z-radiusM)/S);cz<=Math.floor((z+radiusM)/S);cz++){
    for(let cx=Math.floor((x-radiusM)/S);cx<=Math.floor((x+radiusM)/S);cx++)asked.push(queryCabin(cx,cz));
  }
  const distance=cabin=>Math.hypot(cabin.x-x,cabin.z-z);
  return Promise.all(asked).then(found=>found.filter(cabin=>cabin&&distance(cabin)<=radiusM).sort((a,b)=>distance(a)-distance(b)));
}
function hmRecenter(ccx,ccz){const R=CH.radius;HM.cx=ccx;HM.cz=ccz;HM.ox=(ccx-R)*CH.size;HM.oz=(ccz-R)*CH.size;HM.data.fill(0);for(const [,rec] of chunks)hmBlit(rec);
  waterUniforms.uHM.value.set(HM.ox,HM.oz,HM.n*CH.size/64,1/HM.n);HM.dirty=true;}
function hmBlit(rec){if(HM.cx==null||!rec.hm)return;const R=CH.radius;const ix=rec.cx-(HM.cx-R),iz=rec.cz-(HM.cz-R);if(ix<0||iz<0||ix>2*R||iz>2*R)return;
  const n=HM.n;for(let j=0;j<64;j++){HM.data.set(rec.hm.subarray(j*64,j*64+64),(iz*64+j)*n+ix*64);}HM.dirty=true;}
let chunkTick=0;
/* Asks the worker for every chunk around `center` that is missing or at another level of detail than its ring wants.
   A request still on its way for a chunk that already has the wanted detail is dropped (its answer is then ignored):
   the aircraft has come back (or been put back) before the answer arrived, and taking it would replace a right
   chunk with a wrong one, to be built a third time at the next call. */
function updateChunks(center){
  const S=CH.size,R=CH.radius,ccx=Math.floor(center.x/S),ccz=Math.floor(center.z/S);
  if(HM.cx!==ccx||HM.cz!==ccz)hmRecenter(ccx,ccz);
  const keep=new Set();let missing=0;const req=[];
  for(let dz=-R;dz<=R;dz++)for(let dx=-R;dx<=R;dx++){
    const cx=ccx+dx,cz=ccz+dz,key=chunkKey(cx,cz),ring=Math.max(Math.abs(dx),Math.abs(dz));keep.add(key);
    const lod=lodFor(ring),lk=lodKey(lod),rec=chunks.get(key),p=pending.get(key);
    if(!rec)missing++;
    if(rec&&lodKey(rec.lod)===lk){if(p)pending.delete(key);}
    else if(!p||lodKey(p.lod)!==lk)req.push({cx,cz,lod,d:dx*dx+dz*dz});}
  req.sort((a,b)=>a.d-b.d).forEach(r=>requestChunk(r.cx,r.cz,r.lod));
  for(const [k,rec] of chunks){if(!keep.has(k)){disposeChunk(rec);chunks.delete(k);}}
  for(const k of [...pending.keys()])if(!keep.has(k))pending.delete(k);
  if(!worker&&syncQueue.length){const t0=performance.now();while(syncQueue.length&&performance.now()-t0<12){const m=syncQueue.shift();const r=buildChunkData(m.cx,m.cz,m.segs,m.size,m.trees,m.rocks,m.dens);r.out.id=m.id;queueArrivedChunk(r.out);}}
  return {missing,total:(2*R+1)*(2*R+1)};
}
// Chunks around `center` that are missing or at another level of detail than updateChunks wants (0: the terrain is
// as it will stay while the aircraft stays in this chunk).
function chunksOutOfDate(center){
  const S=CH.size,R=CH.radius,ccx=Math.floor(center.x/S),ccz=Math.floor(center.z/S);
  let n=0;
  for(let dz=-R;dz<=R;dz++)for(let dx=-R;dx<=R;dx++){
    const rec=chunks.get(chunkKey(ccx+dx,ccz+dz));
    if(!rec||lodKey(rec.lod)!==lodKey(lodFor(Math.max(Math.abs(dx),Math.abs(dz)))))n++;
  }
  return n;
}
