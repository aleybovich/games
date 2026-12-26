'use strict';
/* js/core/dock-view.js: The wooden docks as drawn. The layout (every plank, pile and fitting) is js/core/dock-model.js;
   this file writes a layout's parts straight into one vertex-coloured shape per material and builds the docks
   that are not part of a cabin: the home dock on the shore by the start (js/core/home-site.js) and the supply-run
   docks (sim.world.addDock).

   Every dock uses the cabins' materials (cabinMats: timber, roof, glass and the lamp halo), so no dock ever needs a
   shader of its own: they are compiled while the game loads (js/core/warmup.js). A dock is at most four draw calls:
   timber, roof, glass and the halo sprite (the home dock adds its floating pontoon and its gangway); a cabin's dock is
   merged into the cabin's own meshes. */
const DOCK_CFG=defaultDockConfig();

/* ---- parts to shape ---- */
const DOCK_TONES=new Map(); // sRGB hex -> linear Color3
const DOCK_WHITE=new BABYLON.Color3(1,1,1);
function dockTone(hex){
  if(hex==null)return DOCK_WHITE;
  let c=DOCK_TONES.get(hex);
  if(!c){c=lin(hex);DOCK_TONES.set(hex,c);}
  return c;
}
// Points and triangle corners a part takes (js/core/structure-model.js): a box, a post, a flat triangle, a flat quad.
function dockPartSize(p){
  if(p.kind==='post')return [p.sides*7,p.sides*9];
  if(p.kind==='tri')return [3,3];
  if(p.kind==='quad')return [6,6];
  return [24,36];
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
// Writes the next point: place, normal and colour.
function dockVertex(w,x,y,z,nx,ny,nz,c){
  const i=w.n*3,j=w.n*4;
  w.pos[i]=x;w.pos[i+1]=y;w.pos[i+2]=z;
  w.nor[i]=nx;w.nor[i+1]=ny;w.nor[i+2]=nz;
  w.col[j]=c.r;w.col[j+1]=c.g;w.col[j+2]=c.b;w.col[j+3]=1;
  w.n++;
}
// The triangles of the points written since `first`, as [corner numbers], counter-clockwise seen from outside.
function dockCorners(w,first,corners){for(const k of corners)w.idx[w.m++]=first+k;}
const DOCK_TRI=[0,1,2];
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
    const first=w.n;
    for(const s of corners){
      turn(s[0]*hx,s[1]*hy,s[2]*hz,v);
      dockVertex(w,cx+v[0],cy+v[1],cz+v[2],n[0],n[1],n[2],c);
    }
    dockCorners(w,first,DOCK_QUAD);
  }
}
// An upright post: smooth sides and a flat top (the foot is in the ground or the water).
function writeDockPost(w,p){
  const c=dockTone(p.tone),n=p.sides,offset=Math.PI/n;
  for(let i=0;i<n;i++){
    const a=offset+i/n*Math.PI*2,b=offset+(i+1)/n*Math.PI*2;
    const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
    const ax=p.x+ca*p.r,az=p.z+sa*p.r,bx=p.x+cb*p.r,bz=p.z+sb*p.r;
    const first=w.n;
    dockVertex(w,ax,p.y0,az,ca,0,sa,c);dockVertex(w,ax,p.y1,az,ca,0,sa,c);dockVertex(w,bx,p.y1,bz,cb,0,sb,c);dockVertex(w,bx,p.y0,bz,cb,0,sb,c);
    dockCorners(w,first,DOCK_QUAD);
    // top
    dockCorners(w,w.n,DOCK_TRI);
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
  dockCorners(w,w.n,DOCK_TRI);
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
// One shape holding every part of the list.
function dockShape(parts){
  let points=0,corners=0;
  for(const p of parts){const [n,m]=dockPartSize(p);points+=n;corners+=m;}
  const w={pos:new Float32Array(points*3),nor:new Float32Array(points*3),col:new Float32Array(points*4),idx:new (points>65535?Uint32Array:Uint16Array)(corners),n:0,m:0};
  for(const p of parts)writeDockPart(w,p);
  return Shape.of(w.pos,w.idx,{normals:w.nor,colors:w.col});
}

/* ---- meshes ---- */
function dockMesh(parent,shape,material){return addMesh(shape,material,parent,{name:'dock',cast:true,receive:true});}
// The lamp's halo, lit at dusk with the cabin windows (cabinMats.halo).
function dockHalo(parent,lamp){return placeNode(sprite(cabinMats.halo,parent,{w:DOCK_CFG.lamp.haloSizeM,h:DOCK_CFG.lamp.haloSizeM,name:'halo'}),lamp);}
// A node holding a whole layout: timber, roof and glass meshes and the lamp's halo. A layout may carry `shell` (parts
// drawn with the timber that are not solid: js/core/structure-model.js) and `solids` (the few volumes it is solid with,
// in place of its timber and glass).
function dockGroup(layout,parent=null){
  const node=group(parent,'dock');
  const timber=layout.shell&&layout.shell.length?layout.timber.concat(layout.shell):layout.timber;
  for(const [parts,material] of [[timber,cabinMats.timber],[layout.roof,cabinMats.roof],[layout.glass,cabinMats.glass]])
    if(parts.length)dockMesh(node,dockShape(parts),material);
  if(layout.lamp)dockHalo(node,layout.lamp);
  registerDockSolids(node,layout.solids?{timber:layout.solids}:layout); // solid where it is drawn (js/core/dock-collision.js)
  return node;
}

/* ---- the home dock ---- */
// On the shore beside the home berth (js/core/home-site.js): the pier and its platform stand on piles; the pontoon
// beside the aircraft's left float rides the waves; the gangway is hinged at the pier's end and rests on the pontoon.
// Six draw calls: the pier's four (timber, roof, glass, halo), the pontoon and the gangway one each.
const HOME_DOCK=(()=>{
  const ground=homePileGroundAt(START,CH.size); // the plan reads the exact terrain; the piles reach the beach as drawn
  const layout=HOME_PLAN?layoutHomeDock(DOCK_CFG,HOME_PLAN,ground):{pier:null,pontoon:layoutHomePontoon(DOCK_CFG),gangway:null};
  const node=group(null,'homeDock');
  node.position.set(START.x,0,START.z);
  node.rotation.y=-START.heading;
  const pier=layout.pier?dockGroup(layout.pier,node):null;
  const pontoon=dockGroup(layout.pontoon,node);
  const gangway=layout.gangway?dockGroup(layout.gangway,node):null;
  if(gangway)gangway.position.set(HOME_PLAN.pierX1,DOCK_CFG.home.pier.deckM,HOME_PLAN.lineZ);
  return {group:node,pier,pontoon,gangway};
})();
// The pontoon rides the waves at its middle; the gangway turns about its hinge to keep resting on it.
function updateHomeDock(){
  const H=DOCK_CFG.home,bob=waveHeight(START.x,START.z,st.time)*H.bobScale;
  HOME_DOCK.pontoon.position.y=bob;
  if(!HOME_DOCK.gangway)return;
  const reach=HOME_PLAN.pontoonX0-HOME_PLAN.pierX1+H.gangway.landingM; // hinge to where it rests on the pontoon
  HOME_DOCK.gangway.rotation.z=-Math.atan2(H.pier.deckM-(H.deckM+bob),reach);
}
SIM.on('render',updateHomeDock);
updateHomeDock();

/* ---- the supply-run dock ---- */
// The dock of sim.world.addDock as a node, before it is placed: origin at the dock, +z toward the shore.
function buildMissionDock(){
  return dockGroup(layoutMissionDock(DOCK_CFG,cabinSites.rule.dockDeckM));
}
