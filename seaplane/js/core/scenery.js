'use strict';
/* js/core/scenery.js: Trees and boulders placed on terrain chunks (the cabin model is js/core/cabin-view.js), and the
   trees near a point for the physics (treesNear: the aircraft cannot fly through them). */
/* ---- trees: layered branch cards (near), low-poly (far) ---- */
function treeAtlas(){
  const S=512,c=makeCanvas(S),x=c.getContext('2d');const r=mulberry32(77);
  // branch spray (top-left 256x256): stem from bottom to top with needle tufts
  const spray=(ox,oy,w,h)=>{x.save();x.translate(ox,oy);
    for(let pass=0;pass<2;pass++){
      const twigs=14;
      for(let t=0;t<twigs;t++){const ty=h*(0.95-t/twigs*0.88);const side=t%2?1:-1;const len=w*(0.18+0.28*(1-t/twigs))*(0.8+r()*0.4);
        const ex=w/2+side*len,ey=ty-len*0.45;
        x.strokeStyle=pass?'#2c2416':'#2c2416';x.lineWidth=2;x.beginPath();x.moveTo(w/2,ty);x.lineTo(ex,ey);x.stroke();
        for(let k=0;k<26;k++){const f=k/26;const px=lerp(w/2,ex,f),py=lerp(ty,ey,f);
          for(const s of [-1,1]){const a=Math.atan2(ey-ty,ex-w/2)+s*(0.9+r()*0.4);const nl=6+r()*7*(1-f*0.4);
            const g=Math.floor(40+r()*45+f*25+pass*20);x.strokeStyle=`rgb(${Math.floor(g*0.45)},${g},${Math.floor(g*0.4)})`;x.lineWidth=1.6;
            x.beginPath();x.moveTo(px,py);x.lineTo(px+Math.cos(a)*nl,py+Math.sin(a)*nl);x.stroke();}}}
      x.strokeStyle='#3a2e1c';x.lineWidth=3;x.beginPath();x.moveTo(w/2,h);x.lineTo(w/2,h*0.05);x.stroke();
    }
    x.restore();};
  spray(0,0,256,256);
  // leaf clump (bottom-left)
  x.save();x.translate(0,256);
  for(let i=0;i<520;i++){const a=r()*6.283,d=Math.sqrt(r())*100;const px=128+Math.cos(a)*d,py=128+Math.sin(a)*d*0.9;
    const g=Math.floor(38+r()*58);x.fillStyle=`rgb(${Math.floor(g*0.62)},${g},${Math.floor(g*0.34)})`;x.beginPath();x.ellipse(px,py,7+r()*5,4+r()*3,r()*6.28,0,7);x.fill();}
  x.restore();
  // bark patch (bottom-left corner)
  for(let i=0;i<60;i++){x.fillStyle=`rgb(${60+r()*30|0},${48+r()*20|0},${36+r()*14|0})`;x.fillRect(r()*28,484+r()*28,3+r()*4,2+r()*3);}
  x.fillStyle='rgba(70,56,40,1)';x.globalCompositeOperation='destination-over';x.fillRect(0,484,32,28);x.globalCompositeOperation='source-over';
  // conifer silhouette (right half, 256x512)
  x.save();x.translate(256,0);
  for(let L=0;L<34;L++){const t=L/33;const y=20+t*470;const half=10+t*112*(0.85+r()*0.3);
    for(let k=0;k<70;k++){const s=r()<0.5?-1:1;const d=r()*half;const px=128+s*d,py=y+(d/half)*22*(0.6+r()*0.6)+r()*10;
      const g=Math.floor(30+r()*40+(1-d/half)*-10+t*8);x.strokeStyle=`rgb(${Math.floor(g*0.45)},${g},${Math.floor(g*0.42)})`;x.lineWidth=2.2;
      x.beginPath();x.moveTo(px,py);x.lineTo(px+s*(4+r()*6),py+3+r()*6);x.stroke();}}
  x.fillStyle='#2d2418';x.fillRect(124,470,8,42);
  x.restore();
  return canvasTexture(c,{anisotropy:4,name:'trees'});
}
const ATLAS=treeAtlas();
const uvR=(x0,y0,w,h)=>({u0:x0/512,u1:(x0+w)/512,v0:1-(y0+h)/512,v1:1-y0/512});
const UV_BRANCH=uvR(0,0,256,256),UV_LEAF=uvR(0,256,256,228),UV_SIL=uvR(256,0,256,512),UV_BARK=uvR(0,486,30,24);
function cardGeo(builder){const pos=[],nor=[],uv=[],idx=[];
  const quad=(a,b,c,d,r,center)=>{const i0=pos.length/3;[a,b,c,d].forEach(v=>{pos.push(v.x,v.y,v.z);const n=v.clone().sub(center);n.y=n.y*0.6+0.35;n.normalize();nor.push(n.x,n.y,n.z);});
    uv.push(r.u0,r.v0,r.u1,r.v0,r.u1,r.v1,r.u0,r.v1);idx.push(i0,i0+1,i0+2,i0,i0+2,i0+3);};
  builder(quad);return Shape.of(pos,idx,{normals:nor,uvs:uv});}
const V3=(x,y,z)=>new Vec3(x,y,z);
const coniferCards=cardGeo(quad=>{const r=mulberry32(5);
  // trunk (4 sides)
  for(let s=0;s<4;s++){const a=s/4*Math.PI*2,b=(s+1)/4*Math.PI*2;const w0=0.016,w1=0.005;
    quad(V3(Math.cos(a)*w0,0,Math.sin(a)*w0),V3(Math.cos(b)*w0,0,Math.sin(b)*w0),V3(Math.cos(b)*w1,0.9,Math.sin(b)*w1),V3(Math.cos(a)*w1,0.9,Math.sin(a)*w1),UV_BARK,V3(0,0.45,0));}
  // silhouette cross cards for body
  for(let s=0;s<2;s++){const a=s*Math.PI/2+0.3;const dx=Math.cos(a)*0.30,dz=Math.sin(a)*0.30;
    quad(V3(-dx,0.06,-dz),V3(dx,0.06,dz),V3(dx,1.0,dz),V3(-dx,1.0,-dz),UV_SIL,V3(0,0.45,0));}
  // whorls of drooping branch cards
  const nW=HQ?9:6;for(let k=0;k<nW;k++){const t=k/(nW-1);const y=0.12+t*0.80;const rad=0.30*Math.pow(1-t,1.05)+0.04;const nb=k<nW-2?(HQ?5:4):4;const a0=k*2.4;
    for(let b=0;b<nb;b++){const a=a0+b*Math.PI*2/nb+(r()-0.5)*0.4;const d=V3(Math.cos(a),0,Math.sin(a)),sd=V3(-Math.sin(a),0.12,Math.cos(a));
      const base=V3(0,y,0),tip=V3(d.x*rad,y-rad*0.40,d.z*rad);const w0=rad*0.16,w1=rad*0.42;
      quad(base.clone().addScaledVector(sd,-w0),base.clone().addScaledVector(sd,w0),tip.clone().addScaledVector(sd,w1),tip.clone().addScaledVector(sd,-w1),UV_BRANCH,V3(0,y+0.02,0));}}
  // leader
  quad(V3(-0.04,0.86,0),V3(0.04,0.86,0),V3(0.03,1.02,0),V3(-0.03,1.02,0),UV_BRANCH,V3(0,0.9,0));
});
const decidCards=cardGeo(quad=>{const r=mulberry32(9);
  for(let s=0;s<4;s++){const a=s/4*Math.PI*2,b=(s+1)/4*Math.PI*2;const w0=0.03,w1=0.012;
    quad(V3(Math.cos(a)*w0,0,Math.sin(a)*w0),V3(Math.cos(b)*w0,0,Math.sin(b)*w0),V3(Math.cos(b)*w1,0.6,Math.sin(b)*w1),V3(Math.cos(a)*w1,0.6,Math.sin(a)*w1),UV_BARK,V3(0,0.3,0));}
  // crown built from several overlapping leaf clumps so it reads as a broad, uneven canopy rather than a ball
  const CC=V3(0,0.60,0);
  [[0,0.64,0,0.20,8],[0.14,0.52,0.05,0.15,5],[-0.12,0.54,-0.10,0.15,5],[0.03,0.84,-0.02,0.13,5],[-0.05,0.58,0.15,0.14,5]].forEach(([cx,cy,cz,cr,nq])=>{const C=V3(cx,cy,cz);
    for(let i=0;i<nq;i++){const u=r()*2-1,a=r()*Math.PI*2;const n=V3(Math.sqrt(1-u*u)*Math.cos(a),u*0.7,Math.sqrt(1-u*u)*Math.sin(a)).normalize();
      const p=C.clone().addScaledVector(n,cr*(0.70+r()*0.30));const t1=V3(-n.z,0,n.x).normalize();const t2=new Vec3().crossVectors(n,t1).normalize();const s=cr*(0.80+r()*0.30);
      quad(p.clone().addScaledVector(t1,-s).addScaledVector(t2,-s),p.clone().addScaledVector(t1,s).addScaledVector(t2,-s),p.clone().addScaledVector(t1,s).addScaledVector(t2,s),p.clone().addScaledVector(t1,-s).addScaledVector(t2,s),UV_LEAF,CC);}});
});
// far trees: two open cones, 12 triangles, so whole hillsides of forest stay cheap
const coneShape=Shape.merge([Shape.cone(0.25,0.62,6,{open:true}).translate(0,0.37,0).flat().paint(lin(0x1b3018)),
  Shape.cone(0.16,0.52,6,{open:true}).translate(0,0.74,0).flat().paint(lin(0x223d1e))]);
/* What the shader does to every tree: it sways a little, the higher the more; its lower half is darker; light shines
   through it; it hardly mirrors the sun. world3: the tree's own place on its chunk (Babylon.js's name for the last
   column of an instance's matrix). */
const TREE_SHADER={
  name:'Tree',defines:{TREE:true},uniforms:{uTreeTime:[1,()=>SHADER_CLOCK.timeS]},
  vertex:{DEFINITIONS:'varying float vTreeH;\n',UPDATE_POSITION:`
#if defined(INSTANCES) || defined(THIN_INSTANCES)
vec3 ip=world3.xyz;
#else
vec3 ip=vec3(0.0);
#endif
float sw=sin(uTreeTime*1.1+ip.x*0.05+ip.z*0.07)*0.012+sin(uTreeTime*2.3+ip.z*0.11+ip.x*0.03)*0.005;
positionUpdated.x+=sw*positionUpdated.y*positionUpdated.y;positionUpdated.z+=sw*0.7*positionUpdated.y*positionUpdated.y;vTreeH=positionUpdated.y;
`},
  fragment:{DEFINITIONS:'varying float vTreeH;\n',
    BEFORE_LIGHTS:'surfaceAlbedo*=mix(0.45,1.0,smoothstep(0.0,0.75,vTreeH));\n',
    BEFORE_FINALCOLORCOMPOSITION:'finalDiffuse+=surfaceAlbedo*0.06*worldSun*ENV_LIGHT;\n'},
};
/* The cards' edges are cut where the picture's alpha falls through TREE_CUT. How much of a pixel lies inside the cut is
   handed to the GPU's multisampling (alpha to coverage), so the edges are as smooth as a solid thing's and nothing has
   to be sorted; and the alpha is raised as the picture is drawn smaller, where needles and gaps average out, so that a
   distant tree keeps its body instead of thinning out to its trunk. */
const TREE_CUT=0.42;
const treeMat=surface({name:'treeCards',map:ATLAS,alphaCut:TREE_CUT*0.8,twoSided:true,roughness:0.86,env:0.45});
treeMat.twoSidedLighting=false; // lit as a round crown, whichever side of a card is seen
treeMat.metallicF0Factor=0.12;
addSurfaceShader(treeMat,Object.assign({},TREE_SHADER,{fragment:Object.assign({},TREE_SHADER.fragment,{
  DEFINITIONS:TREE_SHADER.fragment.DEFINITIONS+'float treeAlpha=1.0;\n',
  UPDATE_ALBEDO:`{
  vec2 texel=vAlbedoUV*512.0,dx=dFdx(texel),dy=dFdy(texel);
  float level=max(0.5*log2(max(dot(dx,dx),dot(dy,dy))),0.0);
  alpha=min(alpha*(1.0+level*0.25),1.0);
  treeAlpha=clamp((alpha-${TREE_CUT.toFixed(3)})/max(fwidth(alpha),0.0001)+0.5,0.0,1.0);
}
`,
  BEFORE_FRAGCOLOR:'finalColor.a=treeAlpha;\n'})}));
{ // alpha to coverage while these are drawn, and only then
  const done=treeMat.unbind;
  treeMat.onBindObservable.add(()=>engine.setAlphaToCoverage(true));
  treeMat.unbind=function(){engine.setAlphaToCoverage(false);done.call(this);};
}
const coneMat=surface({name:'treeCones',roughness:0.9,env:0.4});
coneMat.metallicF0Factor=0.12;
addSurfaceShader(coneMat,TREE_SHADER);
// boulders
const rockShape=(()=>{const g=Shape.icoBall(1,HQ?3:2),p=g.positions;const n=makeNoise(31);
  for(let i=0;i<p.length;i+=3){const v=new Vec3(p[i],p[i+1],p[i+2]);const k=1+0.28*n(v.x*1.3+v.z*0.7,v.y*1.3)+0.12*n(v.x*3.1,v.z*3.1+v.y);v.multiplyScalar(k);v.y*=0.62;p[i]=v.x;p[i+1]=v.y;p[i+2]=v.z;}
  return HQ?g.smooth().weld():g.flat();})();
const rockMat=surface({name:'rock',roughness:0.9,env:0.5});
rockMat.metallicF0Factor=0.3;
// The boulders' shader: rock texture by world position on three sides. Shared with the sea stacks' material
// (js/core/landmark-view.js).
const ROCK_SHADER={
  name:'Rock',defines:{ROCK:true},textures:{tRock:()=>TT.rock},
  fragment:{DEFINITIONS:`uniform sampler2D tRock;
vec4 triRockR(vec3 P,vec3 N,float s){vec3 w=pow(abs(N),vec3(4.0));w/=dot(w,vec3(1.0));return texture2D(tRock,P.zy*s)*w.x+texture2D(tRock,P.xz*s)*w.y+texture2D(tRock,P.xy*s)*w.z;}
`,BEFORE_LIGHTS:`{vec3 at=vPositionW+ENV_EYE;surfaceAlbedo*=triRockR(at,normalW,0.22).rgb*1.25*mix(0.5,1.0,smoothstep(-0.5,1.5,at.y));}
`},
};
addSurfaceShader(rockMat,ROCK_SHADER);

/* The shapes every chunk's trees and boulders are drawn with: hidden meshes whose points the chunks borrow. */
const SCENERY=Object.fromEntries(Object.entries({conifer:[coniferCards,treeMat],broadleaf:[decidCards,treeMat],cone:[coneShape,coneMat],rock:[rockShape,rockMat]})
  .map(([name,[shape,material]])=>{const m=addMesh(shape,material,null,{name});m.setEnabled(false);return [name,m];}));

/* ---- the trees near a point: the ones drawn are the ones the aircraft can hit (js/core/tree-collision-model.js) ----
   Every loaded chunk with trees gets a grid of them when it arrives (chunk:add) and loses it when it goes. */
const TREE_CFG=defaultTreeCollisionConfig();
const treeChunks=new Map(); // numeric chunk key -> { rec, trees, index, ox, oz }
function treeChunkKey(cx,cz){return (cx+32768)*65536+(cz+32768);}
function addChunkTrees(rec){
  const key=treeChunkKey(rec.cx,rec.cz);
  if(!rec.trees){treeChunks.delete(key);return;}
  treeChunks.set(key,{rec,trees:rec.trees,index:buildTreeIndex(rec.trees,CH.size,TREE_CFG),ox:rec.cx*CH.size,oz:rec.cz*CH.size});
}
function removeChunkTrees(rec){
  const key=treeChunkKey(rec.cx,rec.cz),entry=treeChunks.get(key);
  if(entry&&entry.rec===rec)treeChunks.delete(key);
}
SIM.on('chunk:add',addChunkTrees);
SIM.on('chunk:remove',removeChunkTrees);
/* Writes the trees within r of world x, z whose top is above minY into out, five numbers each (world x, foot y,
   world z, height m, kind: 0 conifer, 1 broadleaf, 2 broadleaf in autumn), at most maxCount. Returns how many.
   Allocates nothing. Only the loaded chunks have trees, and the trees of each are those it is drawn with. */
function treesNear(x,z,r,minY,out,maxCount){
  const S=CH.size;let count=0;
  for(let cz=Math.floor((z-r)/S);cz<=Math.floor((z+r)/S);cz++){
    for(let cx=Math.floor((x-r)/S);cx<=Math.floor((x+r)/S);cx++){
      const entry=treeChunks.get(treeChunkKey(cx,cz));
      if(entry)count=treesInIndex(entry.index,entry.trees,entry.ox,entry.oz,x,z,r,minY,out,count,maxCount);
    }
  }
  return count;
}
