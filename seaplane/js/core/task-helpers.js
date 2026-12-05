'use strict';
/* js/core/task-helpers.js: World helpers for tasks: buoys, docks, rings, gates, fires, and searching for water or land. */
/* -------------------------- world task helpers ------------------------ */
const taskObjects=new Set();
function track(o){scene.add(o);taskObjects.add(o);prepObj(o);return o;}
function clearTaskObjects(){for(const o of taskObjects){scene.remove(o);o.traverse(c=>{if(c.geometry)c.geometry.dispose();});}taskObjects.clear();bobbers.length=0;fires.length=0;MAP.marks.length=0;}
const bobbers=[];const fires=[];
const buoyMats={red:new THREE.MeshStandardMaterial({color:lin(0xd23a1e),roughness:0.5}),white:new THREE.MeshStandardMaterial({color:lin(0xeeeeea),roughness:0.5}),yellow:new THREE.MeshStandardMaterial({color:lin(0xf0b323),roughness:0.5}),dark:new THREE.MeshStandardMaterial({color:0x222222,roughness:0.6})};
function addBuoy(x,z,color='red',scale=1){const g=new THREE.Group();
  const b=new THREE.Mesh(new THREE.CylinderGeometry(0.55,0.7,1.1,16),buoyMats[color]);b.position.y=0.3;g.add(b);
  const band=new THREE.Mesh(new THREE.CylinderGeometry(0.57,0.6,0.25,16),buoyMats.white);band.position.y=0.55;g.add(band);
  const top=new THREE.Mesh(new THREE.ConeGeometry(0.45,0.9,14),buoyMats[color]);top.position.y=1.3;g.add(top);
  const pole=new THREE.Mesh(new THREE.CylinderGeometry(0.04,0.04,1.2,6),buoyMats.dark);pole.position.y=2.1;g.add(pole);
  g.scale.setScalar(scale);g.position.set(x,0,z);g.traverse(c=>{if(c.isMesh)c.castShadow=true;});
  bobbers.push(g);MAP.marks.push({k:'buoy',x,z,c:color,o:g});return track(g);}
function addDock(x,z,facing){const g=new THREE.Group();const wood=new THREE.MeshStandardMaterial({color:lin(0x7a5a3c),roughness:0.85});const wood2=new THREE.MeshStandardMaterial({color:lin(0x5c4330),roughness:0.9});
  const deck=new THREE.Mesh(new THREE.BoxGeometry(3.4,0.35,26),wood);deck.position.set(0,0.45,0);g.add(deck);
  for(let i=0;i<14;i++){const pl=new THREE.Mesh(new THREE.BoxGeometry(3.5,0.06,0.16),wood2);pl.position.set(0,0.64,-12.6+i*1.9);g.add(pl);}
  for(let i=0;i<5;i++)[-1.6,1.6].forEach(px=>{const p=new THREE.Mesh(new THREE.CylinderGeometry(0.16,0.18,4,8),wood2);p.position.set(px,-0.6,-12+i*6);g.add(p);});
  const shed=new THREE.Mesh(new THREE.BoxGeometry(4.2,2.8,3.6),new THREE.MeshStandardMaterial({color:lin(0x8c2f22),roughness:0.8}));shed.position.set(0,2.0,13.6);g.add(shed);
  const roof=new THREE.Mesh(new THREE.CylinderGeometry(0.01,2.9,1.4,4,1),new THREE.MeshStandardMaterial({color:0x3a3e42,roughness:0.6,metalness:0.4}));roof.rotation.y=Math.PI/4;roof.scale.set(1.05,1,0.9);roof.position.set(0,4.1,13.6);g.add(roof);
  const plat=new THREE.Mesh(new THREE.BoxGeometry(6,0.4,5),wood);plat.position.set(0,0.45,13.6);g.add(plat);
  const crateM=new THREE.MeshStandardMaterial({color:lin(0xa77d4a),roughness:0.85});
  [[1.0,1.05,-8,0.9],[0.9,1.0,-6.8,0.75],[-0.8,0.95,10.6,0.7]].forEach(([cx,cy,cz,s])=>{const c=new THREE.Mesh(new THREE.BoxGeometry(s,s,s),crateM);c.position.set(cx,cy,cz);c.rotation.y=cx;g.add(c);});
  const drum=new THREE.Mesh(new THREE.CylinderGeometry(0.3,0.3,0.9,12),new THREE.MeshStandardMaterial({color:lin(0x2f6b3a),roughness:0.5,metalness:0.4}));drum.position.set(-1,1.1,-9.5);g.add(drum);
  const flagP=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,6,6),wood2);flagP.position.set(2.6,3.4,11.6);g.add(flagP);
  const flag=new THREE.Mesh(new THREE.PlaneGeometry(1.4,0.9),new THREE.MeshStandardMaterial({color:lin(0xf0b323),side:THREE.DoubleSide}));flag.position.set(3.3,5.9,11.6);g.add(flag);
  g.position.set(x,0,z);g.rotation.y=facing;g.traverse(c=>{if(c.isMesh){c.castShadow=true;c.receiveShadow=true;}});MAP.marks.push({k:'dock',x,z,o:g});return track(g);}
function addRing(pos,dir,radius){const g=new THREE.Group();
  const m=new THREE.Mesh(new THREE.TorusGeometry(radius,0.9,12,48),new THREE.MeshStandardMaterial({color:lin(0xff7a1a),emissive:lin(0xff5a00),emissiveIntensity:0.6,roughness:0.4}));g.add(m);
  g.position.copy(pos);g.lookAt(_tmp.copy(pos).add(dir));m.castShadow=true;MAP.marks.push({k:'ring',x:pos.x,z:pos.z,o:g});return track(g);}
// A see-through frame of width w and height h (m) centred on pos, facing along dir: a gate to fly through.
function addGate(pos,dir,w,h){const g=new THREE.Group();
  const m=new THREE.MeshStandardMaterial({color:lin(0x6fe0ff),emissive:lin(0x2fb8e0),emissiveIntensity:0.9,transparent:true,opacity:0.75,roughness:0.4});
  const t=0.7;[[0,h/2,w,t],[0,-h/2,w,t],[w/2,0,t,h],[-w/2,0,t,h]].forEach(([x,y,ww,hh])=>{const b=new THREE.Mesh(new THREE.BoxGeometry(ww,hh,t),m);b.position.set(x,y,0);g.add(b);});
  g.position.copy(pos);g.lookAt(_tmp.copy(pos).add(dir));MAP.marks.push({k:'gate',x:pos.x,z:pos.z,o:g});return track(g);}
function addFire(x,z){const h=terrainHeight(x,z);const g=new THREE.Group();g.position.set(x,h,z);
  const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:(()=>{const c=document.createElement('canvas');c.width=c.height=64;const k=c.getContext('2d');const gr=k.createRadialGradient(32,32,2,32,32,32);gr.addColorStop(0,'rgba(255,220,150,1)');gr.addColorStop(0.3,'rgba(255,120,30,0.8)');gr.addColorStop(1,'rgba(255,60,0,0)');k.fillStyle=gr;k.fillRect(0,0,64,64);return new THREE.CanvasTexture(c);})(),blending:THREE.AdditiveBlending,depthWrite:false,transparent:true}));
  glow.scale.set(60,40,1);glow.position.y=10;g.add(glow);
  const light={intensity:0};
  const f={x,z,y:h,group:g,glow,light,strength:1};fires.push(f);MAP.marks.push({k:'fire',x,z,o:g,f});track(g);return f;}
function findWater(cx,cz,minR,maxR,clear,rnd){
  for(let t=0;t<400;t++){const a=rnd()*Math.PI*2,r=minR+rnd()*(maxR-minR);const x=cx+Math.cos(a)*r,z=cz+Math.sin(a)*r;
    if(terrainHeight(x,z)>-4)continue;let ok=true;for(let k=0;k<12&&ok;k++){const b=k/12*Math.PI*2;if(terrainHeight(x+Math.cos(b)*clear,z+Math.sin(b)*clear)>-1.5)ok=false;}
    if(ok)return new THREE.Vector3(x,0,z);}return null;}
function findShoreWater(cx,cz,minR,maxR,rnd){
  for(let t=0;t<600;t++){const a=rnd()*Math.PI*2,r=minR+rnd()*(maxR-minR);const x=cx+Math.cos(a)*r,z=cz+Math.sin(a)*r;
    if(terrainHeight(x,z)>-5)continue;let ok=true;for(let k=0;k<10&&ok;k++){const b=k/10*Math.PI*2;if(terrainHeight(x+Math.cos(b)*45,z+Math.sin(b)*45)>-2.5)ok=false;}if(!ok)continue;
    let best=null;for(let k=0;k<24;k++){const b=k/24*Math.PI*2;for(let d=70;d<=200;d+=26){const hx=x+Math.cos(b)*d,hz=z+Math.sin(b)*d;if(terrainHeight(hx,hz)>2){if(!best||d<best.d)best={d,b};break;}}}
    if(best){let open=0;const ob=best.b+Math.PI;for(let d=100;d<=700;d+=100)if(terrainHeight(x+Math.cos(ob)*d,z+Math.sin(ob)*d)<-2)open++;if(open>=6)return {pos:new THREE.Vector3(x,0,z),shoreAng:best.b,shoreDist:best.d};}}
  return null;}
function findLand(cx,cz,minR,maxR,hmin,hmax,rnd){
  for(let t=0;t<600;t++){const a=rnd()*Math.PI*2,r=minR+rnd()*(maxR-minR);const x=cx+Math.cos(a)*r,z=cz+Math.sin(a)*r;const h=terrainHeight(x,z);
    if(h>hmin&&h<hmax){const s=Math.abs(terrainHeight(x+20,z)-terrainHeight(x-20,z))+Math.abs(terrainHeight(x,z+20)-terrainHeight(x,z-20));if(s<25)return new THREE.Vector3(x,h,z);}}return null;}
const PLACE_A=['Kestrel','Otter','Cedar','Raven','Hollow','Tamarack','Loon','Granite','Driftwood','Heron','Salmon','Whistler','Larch','Osprey'];
const PLACE_B=['Cove','Inlet','Sound','Landing','Narrows','Bay','Arm','Point'];
const placeName=r=>PLACE_A[Math.floor(r()*PLACE_A.length)]+' '+PLACE_B[Math.floor(r()*PLACE_B.length)];
