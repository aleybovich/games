'use strict';
/* js/core/dock-view.js: The wooden docks as drawn. The layout (every plank, pile and fitting) is js/core/dock-model.js;
   this file writes a layout's parts straight into one vertex-coloured geometry per material and builds the docks
   that are not part of a cabin: the home dock on the shore by the start (js/core/home-site.js) and the supply-run
   docks (sim.world.addDock).

   Every dock uses the cabins' materials (cabinMats: timber, roof, glass and the lamp halo), so no dock ever needs a
   shader of its own: they are compiled while the game loads (js/core/warmup.js). A dock is at most four draw calls:
   timber, roof, glass and the halo sprite (the home dock adds its floating pontoon and its gangway); a cabin's dock is
   merged into the cabin's own meshes. */
const DOCK_CFG=defaultDockConfig();

/* ---- parts to geometry ---- */
const DOCK_BOX_VERTS=36;
const DOCK_TONES=new Map(); // sRGB hex -> linear THREE.Color
const DOCK_WHITE=new THREE.Color(1,1,1);
function dockTone(hex){
  if(hex==null)return DOCK_WHITE;
  let c=DOCK_TONES.get(hex);
  if(!c){c=lin(hex);DOCK_TONES.set(hex,c);}
  return c;
}
// Vertices a part takes: a box 36, a post 9 a side, a flat triangle 3, a flat quad 6 (js/core/structure-model.js).
function dockPartVerts(p){
  if(p.kind==='post')return p.sides*9;
  if(p.kind==='tri')return 3;
  if(p.kind==='quad')return 6;
  return DOCK_BOX_VERTS;
}
// The faces of a unit box: normal, then the four corners (signs of x, y, z) counter-clockwise seen from outside.
const DOCK_BOX_FACES=[
  [1,0,0,[[1,-1,1],[1,-1,-1],[1,1,-1],[1,1,1]]],
  [-1,0,0,[[-1,-1,-1],[-1,-1,1],[-1,1,1],[-1,1,-1]]],
  [0,1,0,[[-1,1,1],[1,1,1],[1,1,-1],[-1,1,-1]]],
  [0,-1,0,[[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]]],
  [0,0,1,[[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]],
  [0,0,-1,[[1,-1,-1],[-1,-1,-1],[-1,1,-1],[1,1,-1]]],
];
const DOCK_QUAD=[0,1,2,0,2,3];
// Writes vertex i: position, normal and colour.
function dockVertex(w,x,y,z,nx,ny,nz,c){
  const i=w.n*3;
  w.pos[i]=x;w.pos[i+1]=y;w.pos[i+2]=z;
  w.nor[i]=nx;w.nor[i+1]=ny;w.nor[i+2]=nz;
  w.col[i]=c.r;w.col[i+1]=c.g;w.col[i+2]=c.b;
  w.n++;
}
// A box turned by yaw (about y) after roll (about z), both about its centre.
function writeDockBox(w,p){
  const c=dockTone(p.tone);
  const cx=(p.x0+p.x1)/2,cy=(p.y0+p.y1)/2,cz=(p.z0+p.z1)/2,hx=(p.x1-p.x0)/2,hy=(p.y1-p.y0)/2,hz=(p.z1-p.z0)/2;
  const cr=Math.cos(p.roll),sr=Math.sin(p.roll),cyw=Math.cos(p.yaw),syw=Math.sin(p.yaw);
  // roll: (x, y) -> (x cr - y sr, x sr + y cr); yaw: (x, z) -> (x cy + z sy, -x sy + z cy)
  const turn=(x,y,z,out)=>{
    const rx=x*cr-y*sr,ry=x*sr+y*cr;
    out[0]=rx*cyw+z*syw;out[1]=ry;out[2]=-rx*syw+z*cyw;
  };
  const n=[0,0,0],v=[0,0,0];
  for(const [fx,fy,fz,corners] of DOCK_BOX_FACES){
    turn(fx,fy,fz,n);
    for(const k of DOCK_QUAD){
      const s=corners[k];
      turn(s[0]*hx,s[1]*hy,s[2]*hz,v);
      dockVertex(w,cx+v[0],cy+v[1],cz+v[2],n[0],n[1],n[2],c);
    }
  }
}
// An upright post: smooth sides and a flat top (the foot is in the ground or the water).
function writeDockPost(w,p){
  const c=dockTone(p.tone),n=p.sides,offset=Math.PI/n;
  for(let i=0;i<n;i++){
    const a=offset+i/n*Math.PI*2,b=offset+(i+1)/n*Math.PI*2;
    const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
    const ax=p.x+ca*p.r,az=p.z+sa*p.r,bx=p.x+cb*p.r,bz=p.z+sb*p.r;
    // side, as two triangles seen from outside
    dockVertex(w,ax,p.y0,az,ca,0,sa,c);dockVertex(w,bx,p.y1,bz,cb,0,sb,c);dockVertex(w,bx,p.y0,bz,cb,0,sb,c);
    dockVertex(w,ax,p.y0,az,ca,0,sa,c);dockVertex(w,ax,p.y1,az,ca,0,sa,c);dockVertex(w,bx,p.y1,bz,cb,0,sb,c);
    // top
    dockVertex(w,p.x,p.y1,p.z,0,1,0,c);dockVertex(w,bx,p.y1,bz,0,1,0,c);dockVertex(w,ax,p.y1,az,0,1,0,c);
  }
}
// A flat triangle a, b, c (each [x, y, z], counter-clockwise seen from outside) and a flat quad a, b, c, d: the
// shapes boxes and posts cannot make (a tapered tower, a gable, a hull), laid out by js/core/structure-model.js.
function writeDockTri(w,c,a,b,d){
  const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=d[0]-a[0],vy=d[1]-a[1],vz=d[2]-a[2];
  let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
  const len=Math.hypot(nx,ny,nz)||1;
  nx/=len;ny/=len;nz/=len;
  dockVertex(w,a[0],a[1],a[2],nx,ny,nz,c);
  dockVertex(w,b[0],b[1],b[2],nx,ny,nz,c);
  dockVertex(w,d[0],d[1],d[2],nx,ny,nz,c);
}
function writeDockFlat(w,p){
  const c=dockTone(p.tone);
  writeDockTri(w,c,p.a,p.b,p.c);
  if(p.kind==='quad')writeDockTri(w,c,p.a,p.c,p.d);
}
function writeDockPart(w,p){
  if(p.kind==='post')writeDockPost(w,p);
  else if(p.kind==='tri'||p.kind==='quad')writeDockFlat(w,p);
  else writeDockBox(w,p);
}
// One non-indexed geometry (position, normal, color) holding every part of the list.
function dockGeometry(parts){
  let count=0;
  for(const p of parts)count+=dockPartVerts(p);
  const w={pos:new Float32Array(count*3),nor:new Float32Array(count*3),col:new Float32Array(count*3),n:0};
  for(const p of parts)writeDockPart(w,p);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(w.pos,3));
  g.setAttribute('normal',new THREE.BufferAttribute(w.nor,3));
  g.setAttribute('color',new THREE.BufferAttribute(w.col,3));
  g.computeBoundingSphere();
  return g;
}
// Geometries with the same three attributes (non-indexed) as one. The inputs are disposed.
function concatDockGeometries(list){
  const parts=list.filter(g=>g&&g.attributes.position.count>0);
  let count=0;
  for(const g of parts)count+=g.attributes.position.count;
  const out=new THREE.BufferGeometry();
  for(const name of ['position','normal','color']){
    const data=new Float32Array(count*3);
    let offset=0;
    for(const g of parts){data.set(g.attributes[name].array,offset);offset+=g.attributes[name].array.length;}
    out.setAttribute(name,new THREE.BufferAttribute(data,3));
  }
  list.forEach(g=>g&&g.dispose());
  out.computeBoundingSphere();
  return out;
}

/* ---- meshes ---- */
function dockMesh(group,geometry,material){
  const mesh=new THREE.Mesh(geometry,material);
  mesh.castShadow=true;
  mesh.receiveShadow=true;
  group.add(mesh);
  return mesh;
}
// The lamp's halo, lit at dusk with the cabin windows (cabinMats.halo).
function dockHalo(group,lamp){
  const halo=new THREE.Sprite(cabinMats.halo);
  halo.position.set(lamp.x,lamp.y,lamp.z);
  halo.scale.setScalar(DOCK_CFG.lamp.haloSizeM);
  group.add(halo);
  return halo;
}
// A group holding a whole layout: timber, roof and glass meshes and the lamp's halo. Returns { group, geometries }.
// A layout may carry `shell` (parts drawn with the timber that are not solid: js/core/structure-model.js) and
// `solids` (the few volumes it is solid with, in place of its timber and glass).
function dockGroup(layout){
  const group=new THREE.Group(),geometries=[];
  const timber=layout.shell&&layout.shell.length?layout.timber.concat(layout.shell):layout.timber;
  const lists=[[timber,cabinMats.timber],[layout.roof,cabinMats.roof],[layout.glass,cabinMats.glass]];
  for(const [parts,material] of lists){
    if(!parts.length)continue;
    const g=dockGeometry(parts);
    dockMesh(group,g,material);
    geometries.push(g);
  }
  if(layout.lamp)dockHalo(group,layout.lamp);
  registerDockSolids(group,layout.solids?{timber:layout.solids}:layout); // solid where it is drawn (js/core/dock-collision.js)
  return {group,geometries};
}

/* ---- the home dock ---- */
// On the shore beside the home berth (js/core/home-site.js): the pier and its platform stand on piles; the pontoon
// beside the aircraft's left float rides the waves; the gangway is hinged at the pier's end and rests on the pontoon.
// Six draw calls: the pier's four (timber, roof, glass, halo), the pontoon and the gangway one each.
const HOME_DOCK=(()=>{
  const ground=homePileGroundAt(START,CH.size); // the plan reads the exact terrain; the piles reach the beach as drawn
  const layout=HOME_PLAN?layoutHomeDock(DOCK_CFG,HOME_PLAN,ground):{pier:null,pontoon:layoutHomePontoon(DOCK_CFG),gangway:null};
  const group=new THREE.Group();
  group.position.set(START.x,0,START.z);
  group.rotation.y=-START.heading;
  const pier=layout.pier?dockGroup(layout.pier):null;
  const pontoon=dockGroup(layout.pontoon);
  const gangway=layout.gangway?dockGroup(layout.gangway):null;
  for(const part of [pier,pontoon,gangway])if(part)group.add(part.group);
  if(gangway)gangway.group.position.set(HOME_PLAN.pierX1,DOCK_CFG.home.pier.deckM,HOME_PLAN.lineZ);
  scene.add(group);
  return {group,pier,pontoon,gangway,geometries:[pier,pontoon,gangway].filter(Boolean).flatMap(p=>p.geometries)};
})();
// The pontoon rides the waves at its middle; the gangway turns about its hinge to keep resting on it.
function updateHomeDock(){
  const H=DOCK_CFG.home,bob=waveHeight(START.x,START.z,st.time)*H.bobScale;
  HOME_DOCK.pontoon.group.position.y=bob;
  if(!HOME_DOCK.gangway)return;
  const reach=HOME_PLAN.pontoonX0-HOME_PLAN.pierX1+H.gangway.landingM; // hinge to where it rests on the pontoon
  HOME_DOCK.gangway.group.rotation.z=-Math.atan2(H.pier.deckM-(H.deckM+bob),reach);
}
SIM.on('render',updateHomeDock);
updateHomeDock();

/* ---- the supply-run dock ---- */
// The dock of sim.world.addDock as a group, before it is placed: origin at the dock, +z toward the shore.
function buildMissionDock(){
  return dockGroup(layoutMissionDock(DOCK_CFG,cabinSites.rule.dockDeckM)).group;
}
