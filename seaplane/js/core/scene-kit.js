'use strict';
/* js/core/scene-kit.js: the few helpers every model of the game is built with, on top of Babylon.js (ARCHITECTURE 4.4.1):
   shapes (Shape: Babylon's VertexData with the moves a model builder needs), nodes and meshes (group, addMesh), surfaces
   (surface, unlit, glow), textures drawn on a canvas, sprites that face the camera, and thin instances.

   Conventions: metres, right-handed axes (+x east, +y up, -z north); a turn is counter-clockwise seen from the tip of
   its axis. A colour given as a number is taken as it stands, as linear light; lin(hex) is for a colour picked as it
   looks on screen (sRGB). Sizes of round shapes are radii. */

/* ---- colours ---- */
function rgb(hex){return new BABYLON.Color3((hex>>16&255)/255,(hex>>8&255)/255,(hex&255)/255);}
function lin(hex){return rgb(hex).toLinearSpace(true);}
// A colour as a new Color3: a number, or anything with r, g and b.
function asColor(c){return typeof c==='number'?rgb(c):new BABYLON.Color3(c.r,c.g,c.b);}

/* ---- shapes ----
   A Shape is Babylon's VertexData, so everything of Babylon's that takes one works on it. Its triangles are wound the
   way Babylon's own builders wind theirs. The methods change the shape and return it; Shape.merge makes one of many. */
class Shape extends BABYLON.VertexData{
  /* From plain lists, triangles counter-clockwise seen from outside. indices null: every three points are a triangle
     of their own. lists: { normals, uvs, colors (three or four numbers a point) }; without normals they are worked out. */
  static of(positions,indices,lists={}){
    const s=new Shape(),n=positions.length/3;
    s.positions=positions instanceof Float32Array?positions:new Float32Array(positions);
    const src=indices||Array.from({length:n},(_,i)=>i);
    const idx=new (n>65535?Uint32Array:Uint16Array)(src.length);
    for(let i=0;i<src.length;i+=3){idx[i]=src[i];idx[i+1]=src[i+2];idx[i+2]=src[i+1];}
    s.indices=idx;
    if(lists.uvs)s.uvs=new Float32Array(lists.uvs);
    if(lists.colors)s.colors=fourColors(lists.colors,n);
    if(lists.normals)s.normals=new Float32Array(lists.normals);else s.smooth();
    return s;
  }
  static from(data){
    const s=new Shape();
    for(const k of ['positions','normals','uvs','colors','indices'])if(data[k])s[k]=k==='indices'?data[k]:new Float32Array(data[k]);
    return s;
  }
  /* A sheet of cols x rows cells: point(u, v, out) gives [x, y, z] (and, when it fills six numbers, the normal) at
     u, v in 0..1. Seen from outside, u grows to the right and v downward. Every round shape below is one. */
  static sheet(cols,rows,point){
    const pos=[],nor=[],uv=[],idx=[],p=[0,0,0,NaN,NaN,NaN];
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const u=i/cols,v=j/rows;p[3]=NaN;point(u,v,p);
      pos.push(p[0],p[1],p[2]);nor.push(p[3],p[4],p[5]);uv.push(u,1-v);
    }
    const w=cols+1,same=(a,b)=>Math.abs(pos[a*3]-pos[b*3])+Math.abs(pos[a*3+1]-pos[b*3+1])+Math.abs(pos[a*3+2]-pos[b*3+2])<1e-9;
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const a=j*w+i,b=a+1,c=a+w,d=c+1;
      if(!same(a,b))idx.push(a,c,b);
      if(!same(c,d))idx.push(b,c,d);
    }
    return Shape.of(pos,idx,{uvs:uv,normals:Number.isNaN(nor[0])?null:nor});
  }
  static box(w,h,d){return Shape.from(BABYLON.CreateBoxVertexData({width:w,height:h,depth:d}));}
  // Faces +z.
  static plane(w,h){const x=w/2,y=h/2;return Shape.of([-x,-y,0,x,-y,0,x,y,0,-x,y,0],[0,1,2,0,2,3],{normals:[0,0,1,0,0,1,0,0,1,0,0,1],uvs:[0,0,1,0,1,1,0,1]});}
  static disc(r,sides=32,start=0,turn=Math.PI*2){return Shape.ring(0,r,sides,start,turn);}
  // A flat ring facing +z.
  static ring(inner,outer,sides=32,start=0,turn=Math.PI*2){
    const s=Shape.sheet(sides,1,(u,v,p)=>{const a=start+u*turn,r=inner+(outer-inner)*v;p[0]=r*Math.cos(a);p[1]=r*Math.sin(a);p[2]=0;p[3]=0;p[4]=0;p[5]=1;});
    for(let i=0;i<s.uvs.length/2;i++){s.uvs[i*2]=s.positions[i*3]/outer*0.5+0.5;s.uvs[i*2+1]=s.positions[i*3+1]/outer*0.5+0.5;}
    return s;
  }
  // An upright cylinder or cone round the y axis; top and bottom are radii. open: no lids. start, turn: a part of the way round.
  static tube(top,bottom,h,sides=32,{open=false,start=0,turn=Math.PI*2,rows=1}={}){
    const slope=(bottom-top)/h,l=Math.hypot(1,slope);
    const side=Shape.sheet(sides,rows,(u,v,p)=>{
      const a=start+u*turn,r=v*(bottom-top)+top,s=Math.sin(a),c=Math.cos(a);
      p[0]=r*s;p[1]=h/2-v*h;p[2]=r*c;p[3]=s/l;p[4]=slope/l;p[5]=c/l;
    });
    if(open)return side;
    const lids=[side];
    // the lids start at the same angle as the side
    const lid=(r,y,up)=>Shape.disc(r,sides,start,turn).rotateX(-Math.PI/2).rotateY(-Math.PI/2).scale(1,up?1:-1,1).translate(0,y,0);
    if(top>0)lids.push(lid(top,h/2,true));
    if(bottom>0)lids.push(lid(bottom,-h/2,false));
    return Shape.merge(lids);
  }
  static cone(r,h,sides=32,options){return Shape.tube(0,r,h,sides,options);}
  // around and down: how many cells; phi.. a part of the way round, theta.. a part of the way from the top down.
  static ball(r,around=32,down=16,phi0=0,phiTurn=Math.PI*2,theta0=0,thetaTurn=Math.PI){
    return Shape.sheet(around,down,(u,v,p)=>{
      const a=phi0+u*phiTurn,t=theta0+v*thetaTurn;
      p[3]=-Math.cos(a)*Math.sin(t);p[4]=Math.cos(t);p[5]=Math.sin(a)*Math.sin(t);
      p[0]=r*p[3];p[1]=r*p[4];p[2]=r*p[5];
    });
  }
  // A ring of radius R lying in the xy plane, its tube of radius r. turn: a part of the way round.
  static torus(R,r,tubeSides=12,sides=48,turn=Math.PI*2){
    return Shape.sheet(sides,tubeSides,(u,v,p)=>{
      const a=u*turn,b=-v*Math.PI*2;
      p[3]=Math.cos(b)*Math.cos(a);p[4]=Math.cos(b)*Math.sin(a);p[5]=Math.sin(b);
      p[0]=(R+r*Math.cos(b))*Math.cos(a);p[1]=(R+r*Math.cos(b))*Math.sin(a);p[2]=r*p[5];
    });
  }
  // A profile [[radius, y], ...] turned round the y axis, seen from outside when it runs from the bottom up.
  static turned(profile,sides=32){
    const last=profile.length-1;
    return Shape.sheet(sides,last,(u,v,p)=>{
      const a=u*Math.PI*2,k=last-Math.round(v*last),q=profile[k];
      p[0]=q[0]*Math.sin(a);p[1]=q[1];p[2]=q[0]*Math.cos(a);
    }).weld();
  }
  // A tube of radius r along the points of path (Vec3-like), smooth between them.
  static hose(path,r,steps=32,sides=8,closed=false){
    const pts=BABYLON.Curve3.CreateCatmullRomSpline(path.map(q=>new BABYLON.Vector3(q.x,q.y,q.z)),Math.max(1,Math.ceil(steps/Math.max(1,path.length-1))),closed).getPoints();
    const n=pts.length-1,frames=hoseFrames(pts);
    return Shape.sheet(sides,n,(u,v,p)=>{
      const k=Math.round(v*n),f=frames[k],a=-u*Math.PI*2,c=Math.cos(a),s=Math.sin(a);
      for(let i=0;i<3;i++){p[3+i]=c*f.n[i]+s*f.b[i];}
      p[0]=pts[k].x+r*p[3];p[1]=pts[k].y+r*p[4];p[2]=pts[k].z+r*p[5];
    });
  }
  static icoBall(r,subdivisions){return Shape.from(BABYLON.CreateIcoSphereVertexData({radius:r,subdivisions,flat:false}));}

  // One shape of many; the lists a part lacks are filled in (white, no texture place). The parts are left alone.
  static merge(parts){
    if(parts.length===1)return parts[0].copy();
    const colors=parts.some(p=>p.colors),uvs=parts.some(p=>p.uvs);
    let n=0,m=0;for(const p of parts){n+=p.positions.length/3;m+=p.indices.length;}
    const s=new Shape();
    s.positions=new Float32Array(n*3);s.normals=new Float32Array(n*3);
    if(colors)s.colors=new Float32Array(n*4).fill(1);
    if(uvs)s.uvs=new Float32Array(n*2);
    s.indices=new (n>65535?Uint32Array:Uint16Array)(m);
    let v=0,k=0;
    for(const p of parts){
      s.positions.set(p.positions,v*3);s.normals.set(p.normals,v*3);
      if(p.colors)s.colors.set(p.colors,v*4);
      if(p.uvs)s.uvs.set(p.uvs,v*2);
      for(let i=0;i<p.indices.length;i++)s.indices[k++]=p.indices[i]+v;
      v+=p.positions.length/3;
    }
    return s;
  }
  copy(){
    const s=new Shape();
    for(const k of ['positions','normals','uvs','colors','indices'])if(this[k])s[k]=this[k].slice();
    return s;
  }
  set(kind,values){this[kind]=values instanceof Float32Array?values:new Float32Array(values);return this;}
  // Turns the surface inside out: the triangles and the normals.
  flip(){
    const i=this.indices;for(let k=0;k<i.length;k+=3){const t=i[k+1];i[k+1]=i[k+2];i[k+2]=t;}
    if(this.normals)for(let k=0;k<this.normals.length;k++)this.normals[k]=-this.normals[k];
    return this;
  }
  // Moved by a Babylon matrix; one that mirrors keeps the outside out.
  apply(matrix){
    const m=matrix.m,p=this.positions,n=this.normals;
    for(let i=0;i<p.length;i+=3){
      const x=p[i],y=p[i+1],z=p[i+2];
      p[i]=x*m[0]+y*m[4]+z*m[8]+m[12];p[i+1]=x*m[1]+y*m[5]+z*m[9]+m[13];p[i+2]=x*m[2]+y*m[6]+z*m[10]+m[14];
    }
    // normals: by the cofactors, which keep them square to a surface that is stretched
    const c=[m[5]*m[10]-m[6]*m[9],m[6]*m[8]-m[4]*m[10],m[4]*m[9]-m[5]*m[8],m[2]*m[9]-m[1]*m[10],m[0]*m[10]-m[2]*m[8],m[1]*m[8]-m[0]*m[9],
      m[1]*m[6]-m[2]*m[5],m[2]*m[4]-m[0]*m[6],m[0]*m[5]-m[1]*m[4]];
    const mirrored=m[0]*c[0]+m[1]*c[1]+m[2]*c[2]<0,sign=mirrored?-1:1;
    if(n)for(let i=0;i<n.length;i+=3){
      const x=n[i],y=n[i+1],z=n[i+2];
      const a=x*c[0]+y*c[3]+z*c[6],b=x*c[1]+y*c[4]+z*c[7],d=x*c[2]+y*c[5]+z*c[8],l=sign/(Math.hypot(a,b,d)||1);
      n[i]=a*l;n[i+1]=b*l;n[i+2]=d*l;
    }
    if(mirrored){const i=this.indices;for(let k=0;k<i.length;k+=3){const t=i[k+1];i[k+1]=i[k+2];i[k+2]=t;}}
    return this;
  }
  translate(x,y,z){const p=this.positions;for(let i=0;i<p.length;i+=3){p[i]+=x;p[i+1]+=y;p[i+2]+=z;}return this;}
  scale(x,y=x,z=x){return this.apply(BABYLON.Matrix.Scaling(x,y,z));}
  rotateX(a){return this.apply(BABYLON.Matrix.RotationX(a));}
  rotateY(a){return this.apply(BABYLON.Matrix.RotationY(a));}
  rotateZ(a){return this.apply(BABYLON.Matrix.RotationZ(a));}
  // Turned by a quaternion (Quat).
  turn(q){return this.apply(new BABYLON.Quaternion(q.x,q.y,q.z,q.w).toRotationMatrix(new BABYLON.Matrix()));}
  // One colour over the whole shape (vertex colours).
  paint(color){
    const c=asColor(color),n=this.positions.length/3;
    this.colors=new Float32Array(n*4);
    for(let i=0;i<n;i++){this.colors[i*4]=c.r;this.colors[i*4+1]=c.g;this.colors[i*4+2]=c.b;this.colors[i*4+3]=1;}
    return this;
  }
  // Normals worked out from the triangles, smooth where they share points.
  smooth(){this.normals=new Float32Array(this.positions.length);BABYLON.VertexData.ComputeNormals(this.positions,this.indices,this.normals);return this;}
  // Every triangle with points of its own, and so with a flat face.
  flat(){
    const s=this.apart(),p=s.positions;
    s.normals=new Float32Array(p.length);BABYLON.VertexData.ComputeNormals(p,s.indices,s.normals);
    return s;
  }
  // Every triangle with points of its own (a new shape), its normals kept.
  apart(){
    const s=new Shape(),src=this.indices,n=src.length;
    for(const [k,size] of [['positions',3],['normals',3],['uvs',2],['colors',4]]){
      if(!this[k])continue;
      s[k]=new Float32Array(n*size);
      for(let i=0;i<n;i++)for(let j=0;j<size;j++)s[k][i*size+j]=this[k][src[i]*size+j];
    }
    s.indices=new (n>65535?Uint32Array:Uint16Array)(n);for(let i=0;i<n;i++)s.indices[i]=i;
    return s;
  }
  // The normals of points in the same place made one (the seam where a turned shape closes).
  weld(){
    const at=new Map(),p=this.positions,nor=this.normals;
    for(let i=0;i<p.length;i+=3){
      const key=Math.round(p[i]*1e4)+','+Math.round(p[i+1]*1e4)+','+Math.round(p[i+2]*1e4);
      const list=at.get(key);if(list)list.push(i);else at.set(key,[i]);
    }
    for(const list of at.values()){
      if(list.length<2)continue;
      let x=0,y=0,z=0;for(const i of list){x+=nor[i];y+=nor[i+1];z+=nor[i+2];}
      const l=Math.hypot(x,y,z)||1;for(const i of list){nor[i]=x/l;nor[i+1]=y/l;nor[i+2]=z/l;}
    }
    return this;
  }
  get pointCount(){return this.positions.length/3;}
}
function fourColors(list,n){
  if(list.length===n*4)return new Float32Array(list);
  const out=new Float32Array(n*4);
  for(let i=0;i<n;i++){out[i*4]=list[i*3];out[i*4+1]=list[i*3+1];out[i*4+2]=list[i*3+2];out[i*4+3]=1;}
  return out;
}
// A frame (normal n, binormal b) at every point of a line, turned as little as possible from one to the next.
function hoseFrames(pts){
  const out=[],t=new Vec3(),prev=new Vec3(),n=new Vec3(),b=new Vec3(),axis=new Vec3(),q=new Quat();
  for(let i=0;i<pts.length;i++){
    const a=pts[Math.max(0,i-1)],c=pts[Math.min(pts.length-1,i+1)];
    t.set(c.x-a.x,c.y-a.y,c.z-a.z).normalize();
    if(i===0){
      axis.set(Math.abs(t.x)<=Math.abs(t.y)&&Math.abs(t.x)<=Math.abs(t.z)?1:0,0,0);
      if(!axis.x)axis.set(0,Math.abs(t.y)<=Math.abs(t.z)?1:0,Math.abs(t.y)<=Math.abs(t.z)?0:1);
      n.crossVectors(t,axis).normalize();
    } else n.applyQuaternion(q.setFromUnitVectors(prev,t));
    b.crossVectors(t,n);prev.copy(t);
    out.push({n:n.toArray(),b:b.toArray()});
  }
  return out;
}

/* ---- nodes and meshes ---- */
// A sprite keeps to its place on the node that carries it, whichever way that node is turned.
BABYLON.TransformNode.BillboardUseParentOrientation=true;
let nodeCount=0;
// An empty node: a group its children move with. parent: another node, or none (the world).
function group(parent=null,name='group'){
  const g=new BABYLON.TransformNode(name+(++nodeCount),scene);
  if(parent)g.parent=parent;
  return g;
}
/* A mesh of a shape. options: { name, cast, receive (both false when left out), updatable (its points will change),
   order (among see-through meshes: lower is drawn first) }. */
function addMesh(shape,material,parent=null,options={}){
  const m=new BABYLON.Mesh((options.name||'mesh')+(++nodeCount),scene);
  shape.applyToMesh(m,!!options.updatable);
  m.material=material;
  if(parent)m.parent=parent;
  m.isPickable=false;
  if(options.cast)castShadow(m);
  if(options.receive)m.receiveShadows=true;
  if(options.order!=null)m.alphaIndex=options.order;
  return m;
}
// A mesh that shows the geometry of another (the points are on the GPU once).
function sameGeometry(from,material=from.material,parent=null,options={}){
  const m=new BABYLON.Mesh((options.name||'mesh')+(++nodeCount),scene);
  from.geometry.applyToMesh(m);
  m.material=material;m.isPickable=false;
  if(parent)m.parent=parent;
  if(options.cast)castShadow(m);
  if(options.receive)m.receiveShadows=true;
  if(options.order!=null)m.alphaIndex=options.order;
  return m;
}
// A mesh kept out of sight, for others to share its geometry (sameGeometry): models that come and go.
function patternMesh(shape,material){
  const m=addMesh(shape,material,null,{name:'pattern'});
  m.setEnabled(false);
  return m;
}
/* What casts a shadow: the sun's shadow maps draw exactly these (js/core/lights.js). A mesh that is disposed of leaves
   the set by itself. */
const SHADOW_CASTERS=new Set();
function castShadow(mesh,on=true){
  if(!on){SHADOW_CASTERS.delete(mesh);return mesh;}
  if(!SHADOW_CASTERS.has(mesh)){SHADOW_CASTERS.add(mesh);mesh.onDisposeObservable.addOnce(()=>SHADOW_CASTERS.delete(mesh));}
  return mesh;
}
function castsShadow(mesh){return SHADOW_CASTERS.has(mesh);}

// Puts a node at a point (a Vec3, or anything with x, y, z).
function placeNode(node,v){node.position.set(v.x,v.y,v.z);return node;}
// Gives a node an attitude (a Quat, or anything with x, y, z, w).
function turnNode(node,q){
  if(node.rotationQuaternion)node.rotationQuaternion.set(q.x,q.y,q.z,q.w);
  else node.rotationQuaternion=new BABYLON.Quaternion(q.x,q.y,q.z,q.w);
  return node;
}
/* Turns a node by angles about its x, then y, then z axis, each axis turned by the ones before it. A node's own
   `rotation` is for one axis at a time: with several, Babylon turns them in another order (y, x, z). */
const _turnQ=new Quat();
function turnNodeXYZ(node,x,y,z){return turnNode(node,_turnQ.setFromEulerXYZ(x,y,z));}
// How far a node is turned about the y axis on its parent, whichever way its attitude was given.
function yawOf(node){
  const q=node.rotationQuaternion;
  return q?Math.atan2(2*(q.x*q.z+q.w*q.y),1-2*(q.x*q.x+q.y*q.y)):node.rotation.y;
}
function scaleNode(node,s){node.scaling.set(s,s,s);return node;}
// Every mesh of a node and of the nodes under it.
function meshesUnder(node){
  const list=node.getChildMeshes(false);
  if(node instanceof BABYLON.AbstractMesh)list.unshift(node);
  return list;
}
// A point of a node's own space in world metres, now.
const _worldP=new BABYLON.Vector3();
function worldPointOf(node,x,y,z,out=new Vec3()){
  BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(x,y,z,node.computeWorldMatrix(true),_worldP);
  out.x=_worldP.x;out.y=_worldP.y;out.z=_worldP.z;
  return out;
}
/* A twin of a node and everything under it, on the same geometry and materials. twins: a Map the pairs are put in
   (original to twin), so that a part of the twin is found by the part it stands for. */
function twinOf(node,parent=null,twins=new Map()){
  const isMesh=node instanceof BABYLON.Mesh;
  const t=isMesh&&node.geometry?sameGeometry(node,node.material,parent,{name:node.name,order:node.alphaIndex}):group(parent,node.name);
  t.position.copyFrom(node.position);t.scaling.copyFrom(node.scaling);t.rotation.copyFrom(node.rotation);
  if(node.rotationQuaternion)t.rotationQuaternion=node.rotationQuaternion.clone();
  if(isMesh){
    t.billboardMode=node.billboardMode;t.receiveShadows=node.receiveShadows;t.layerMask=node.layerMask;t.isVisible=node.isVisible;
    if(node.inMirror===false)t.inMirror=false;
    castShadow(t,castsShadow(node));
  }
  t.setEnabled(node.isEnabled(false));
  twins.set(node,t);
  for(const child of node.getChildren())twinOf(child,t,twins);
  return t;
}
// Whether a node is part of the world now: not taken away, and shown.
function inWorld(node){return !node.isDisposed()&&node.isEnabled();}
// Takes a node, everything under it and their geometry away; materials and textures stay (they are shared).
function removeNode(node){node.dispose(false,false);}

/* ---- thin instances: one mesh drawn many times in one call ---- */
const _instM=new BABYLON.Matrix(),_instQ=new BABYLON.Quaternion(),_instS=new BABYLON.Vector3(),_instP=new BABYLON.Vector3();
// Writes instance n's place into a list of matrices (sixteen numbers each). q: x, y, z, w; s: x, y, z.
function writeInstance(matrices,n,px,py,pz,qx,qy,qz,qw,sx,sy,sz){
  _instP.set(px,py,pz);_instQ.set(qx,qy,qz,qw);_instS.set(sx,sy,sz);
  BABYLON.Matrix.ComposeToRef(_instS,_instQ,_instP,_instM);
  _instM.copyToArray(matrices,n*16);
}
/* Gives a mesh its instances. matrices: sixteen numbers each; colors: four each, or null. fixed: they will not change.
   bounds: { min, max } (its own space) round them all, or none: worked out from the matrices. Changed lists are sent
   with mesh.thinInstanceBufferUpdated('matrix' or 'color'); mesh.instances keeps them: { matrices, colors }. */
function setInstances(mesh,matrices,colors,{fixed=true,bounds=null}={}){
  mesh.instances={matrices,colors};
  mesh.thinInstanceAllowAutomaticStaticBufferRecreation=true; // a fixed list may still be changed once in a while
  if(bounds){
    mesh.doNotSyncBoundingInfo=true;
    mesh.setBoundingInfo(new BABYLON.BoundingInfo(new BABYLON.Vector3(bounds.min.x,bounds.min.y,bounds.min.z),new BABYLON.Vector3(bounds.max.x,bounds.max.y,bounds.max.z)));
  }
  mesh.thinInstanceSetBuffer('matrix',matrices,16,fixed);
  if(colors)mesh.thinInstanceSetBuffer('color',colors,4,fixed);
  if(bounds){mesh.doNotSyncBoundingInfo=false;mesh.computeWorldMatrix(true);}
  return mesh;
}
/* A mesh on the same points as another, with room for instances of its own. (Meshes that share a geometry share its
   instances too; here only the points' buffers on the GPU are shared.) */
function borrowPoints(from,material,parent=null,options={}){
  const src=from.geometry,g=new BABYLON.Geometry('borrowed'+(++nodeCount),scene,null,false,null);
  for(const kind of src.getVerticesDataKinds()){
    const b=src.getVertexBuffer(kind);
    if(b.getIsInstanced())continue;
    g.setVerticesBuffer(new BABYLON.VertexBuffer(engine,b._buffer,kind,{useBytes:true,stride:b.byteStride,offset:b.byteOffset,size:b.getSize(),type:b.type,normalized:b.normalized}),src.getTotalVertices());
  }
  shareIndices(g,src.getIndexBuffer(),src.getIndices(),src.getTotalVertices());
  const m=new BABYLON.Mesh((options.name||'mesh')+(++nodeCount),scene);
  g.applyToMesh(m);
  m.material=material;m.isPickable=false;
  if(parent)m.parent=parent;
  if(options.cast)castShadow(m);
  if(options.receive)m.receiveShadows=true;
  if(options.order!=null)m.alphaIndex=options.order;
  return m;
}
// Gives a geometry triangles that are on the GPU already (the buffer goes when the last geometry that uses it does).
function shareIndices(geometry,buffer,indices,pointCount){
  buffer.references++;
  geometry.setIndexBuffer(buffer,pointCount,indices.length,indices.BYTES_PER_ELEMENT===4);
  geometry._indices=indices; // what Babylon.js makes the buffer from again after a lost graphics context
}
// A node that stays where it is, and everything under it: its place is worked out once and never again.
function freezeNode(node){
  for(const m of meshesUnder(node)){m.computeWorldMatrix(true);m.freezeWorldMatrix();m.cullingStrategy=BABYLON.AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;}
  return node;
}

/* ---- textures drawn on a canvas ---- */
/* options: { linear: the canvas holds numbers, not colours as they look; anisotropy; mips (true); repeat }. Call
   texture.update() after drawing on the canvas again. */
function canvasTexture(canvasEl,{linear=false,anisotropy=1,mips=true,repeat=false,name='canvas'}={}){
  const t=new BABYLON.DynamicTexture(name+(++nodeCount),canvasEl,{scene,generateMipMaps:mips,samplingMode:mips?BABYLON.Texture.TRILINEAR_SAMPLINGMODE:BABYLON.Texture.BILINEAR_SAMPLINGMODE});
  t.gammaSpace=!linear;t.hasAlpha=true;t.anisotropicFilteringLevel=anisotropy;
  t.wrapU=t.wrapV=repeat?BABYLON.Texture.WRAP_ADDRESSMODE:BABYLON.Texture.CLAMP_ADDRESSMODE;
  t.update(true);
  return t;
}
/* The normal map of a canvas read as heights (grey 0..1): drawn once on the GPU. du, dv: metres the texture spans on the
   surface; depth: metres between black and white. */
function normalsFromHeights(canvasEl,du,dv,depth,anisotropy=1){
  const heights=canvasTexture(canvasEl,{linear:true,mips:false,name:'heights'}),w=canvasEl.width,h=canvasEl.height;
  const t=genTex({width:w,height:h},`uniform sampler2D heights;
void main(){
  vec2 e=vec2(1.0/${w}.0,1.0/${h}.0);
  float x=texture2D(heights,vUV-vec2(e.x,0.0)).r-texture2D(heights,vUV+vec2(e.x,0.0)).r;
  float y=texture2D(heights,vUV-vec2(0.0,e.y)).r-texture2D(heights,vUV+vec2(0.0,e.y)).r;
  gl_FragColor=vec4(normalize(vec3(x*${(depth*w/2/du).toFixed(5)},y*${(depth*h/2/dv).toFixed(5)},1.0))*0.5+0.5,1.0);
}`);
  t.setTexture('heights',heights);t.anisotropicFilteringLevel=anisotropy;
  t.wrapU=t.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  return t;
}
/* A soft round dot, for glows and puffs: from its middle outward the colours of stops, [[share of the way out, css
   colour], ...]. px: the canvas; up: how far down the middle lies (0.5 the middle). One texture for each kind. */
const SOFT_DOTS=new Map();
function softDot(stops,{px=64,up=0.5}={}){
  const key=JSON.stringify([stops,px,up]);
  if(!SOFT_DOTS.has(key)){
    const c=makeCanvas(px),g=c.getContext('2d'),fade=g.createRadialGradient(px/2,px*up,0,px/2,px*up,px/2);
    for(const [share,colour] of stops)fade.addColorStop(share,colour);
    g.fillStyle=fade;g.fillRect(0,0,px,px);
    SOFT_DOTS.set(key,canvasTexture(c,{linear:true,name:'softDot'}));
  }
  return SOFT_DOTS.get(key);
}
function makeCanvas(w,h=w){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}

/* ---- surfaces ----
   surface(): a lit, physically based material (Babylon's PBRMaterial). Every option may be left out:
     color, roughness (1), metalness (0), map, normalMap, env (how much of the sky it mirrors, 1),
     emissive, opacity (1), seeThrough (its texture's alpha blends), alphaCut (its texture's alpha cuts),
     twoSided, coat (clear coat 0..1), coatRoughness, cloud (false: no cloud shadows), haze (false: no haze).
   unlit(): shows its colour and texture as they are. glow(): the same, added to what is behind it, writing no depth. */
function surface(o={}){
  const m=new BABYLON.PBRMaterial((o.name||'surface')+(++nodeCount),scene);
  m.albedoColor=o.color==null?new BABYLON.Color3(1,1,1):asColor(o.color);
  m.metallic=o.metalness||0;m.roughness=o.roughness==null?1:o.roughness;
  if(o.map){m.albedoTexture=o.map;}
  if(o.normalMap)m.bumpTexture=o.normalMap;
  if(o.env!=null)m.environmentIntensity=o.env;
  m.emissiveColor=o.emissive==null?new BABYLON.Color3(0,0,0):asColor(o.emissive);
  if(o.coat){m.clearCoat.isEnabled=true;m.clearCoat.intensity=o.coat;m.clearCoat.roughness=o.coatRoughness||0;m.clearCoat.indexOfRefraction=1.5;m.clearCoat.remapF0OnInterfaceChange=false;}
  finishMaterial(m,o);
  return m;
}
function unlit(o={}){
  const m=new BABYLON.PBRMaterial((o.name||'unlit')+(++nodeCount),scene);
  m.unlit=true;m.metallic=0;m.roughness=1;
  m.albedoColor=o.color==null?new BABYLON.Color3(1,1,1):asColor(o.color);
  if(o.map)m.albedoTexture=o.map;
  finishMaterial(m,o);
  return m;
}
function glow(o={}){
  const m=unlit(Object.assign({seeThrough:true,twoSided:true},o));
  m.alphaMode=BABYLON.Constants.ALPHA_ADD;m.disableDepthWrite=true;
  return m;
}
function finishMaterial(m,o){
  m.backFaceCulling=!o.twoSided;m.twoSidedLighting=!!o.twoSided;
  if(o.opacity!=null)m.alpha=o.opacity;
  if(o.seeThrough){
    m.transparencyMode=BABYLON.Material.MATERIAL_ALPHABLEND;
    if(o.map)m.useAlphaFromAlbedoTexture=true;
  } else if(o.alphaCut!=null){
    m.transparencyMode=BABYLON.Material.MATERIAL_ALPHATEST;m.alphaCutOff=o.alphaCut;m.useAlphaFromAlbedoTexture=true;
  } else if(o.opacity==null||o.opacity>=1){
    m.transparencyMode=BABYLON.Material.MATERIAL_OPAQUE;
  } else m.transparencyMode=BABYLON.Material.MATERIAL_ALPHABLEND;
  if(o.depthWrite===false)m.disableDepthWrite=true;
  setWorldEffects(m,{haze:o.haze!==false,cloud:o.cloud!==false});
}
// A material's opacity, 0..1 (one made with opacity below 1 or seeThrough).
function setOpacity(material,opacity){material.alpha=opacity;}

/* ---- sprites: flat pictures that always face the camera ---- */
let SPRITE_SHAPE=null;
// A picture of w x h metres round its middle (scaling sizes it). material: from glow() or unlit({ seeThrough, twoSided }).
function sprite(material,parent=null,{w=1,h=1,order=0,name='sprite'}={}){
  if(!SPRITE_SHAPE)SPRITE_SHAPE=Shape.plane(1,1);
  const m=addMesh(SPRITE_SHAPE,material,parent,{name,order});
  m.billboardMode=BABYLON.AbstractMesh.BILLBOARDMODE_ALL;
  m.scaling.set(w,h,1);
  return m;
}
