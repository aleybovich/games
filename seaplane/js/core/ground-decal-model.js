'use strict';
/* js/core/ground-decal-model.js: a mark laid on the ground (the drop replay's burnt ground and wet patch,
   drop-replay-view.js), pure logic (no DOM, no BABYLON; unit-tested in Node).
   The terrain is drawn as a grid of `step` metres, aligned on the world's axes (a chunk's grid, chunks.js), whose
   vertices have the terrain's height; each cell is cut into two triangles along its (i+1, j)-(i, j+1) diagonal. The
   terrain's own height between the vertices differs from what is drawn by up to a metre on rough ground, so a mark
   draped on terrainHeight floats in places and sinks into the slope in others. Here a mark's vertices are the drawn
   grid's own vertices and the middles of its cells' edges, and its triangles are cut the same way: every triangle of the
   mark lies in a triangle of the terrain, so the mark lies exactly on the drawn slope and is lifted only a few
   centimetres (no z-fighting, no floating). */

/* The height of the ground as drawn at (x, z): heightAt(x, z) at the vertices of the grid of `step`, flat across each
   of its triangles. */
function drawnGroundHeight(heightAt,x,z,step){
  const fx=x/step,fz=z/step,i=Math.floor(fx),j=Math.floor(fz),u=fx-i,v=fz-j;
  const x0=i*step,z0=j*step,x1=x0+step,z1=z0+step;
  const b=heightAt(x1,z0),c=heightAt(x0,z1);
  if(u+v<=1){const a=heightAt(x0,z0);return a+(b-a)*u+(c-a)*v;}
  const d=heightAt(x1,z1);
  return d+(c-d)*(1-u)+(b-d)*(1-v);
}

/* A mark over the ellipse centred on (cx, cz), radius ra along the unit direction (ax, az) and rc across it, on the
   ground drawn with grid `step`, lifted liftM. Only cells with every corner at least minHeight high are covered (not
   the lake). Returns { positions, uvs, indices } (Float32Array x, y, z; Float32Array u, v: 0..1 over the ellipse's
   box, its middle at 0.5, 0.5, u along; Uint32Array), or null when no cell is covered. */
function planGroundDecal(heightAt,cx,cz,ax,az,ra,rc,step,liftM,minHeight){
  const sub=step/2;
  const ex=Math.abs(ax)*ra+Math.abs(az)*rc,ez=Math.abs(az)*ra+Math.abs(ax)*rc;
  const i0=Math.floor((cx-ex)/sub)-1,i1=Math.ceil((cx+ex)/sub)+1,j0=Math.floor((cz-ez)/sub)-1,j1=Math.ceil((cz+ez)/sub)+1;
  const nx=i1-i0+1,nz=j1-j0+1;
  const pos=new Float32Array(nx*nz*3),uv=new Float32Array(nx*nz*2),inside=new Uint8Array(nx*nz);
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
    const k=j*nx+i,x=(i0+i)*sub,z=(j0+j)*sub,h=drawnGroundHeight(heightAt,x,z,step);
    const dx=x-cx,dz=z-cz,along=dx*ax+dz*az,cross=-dx*az+dz*ax;
    pos[k*3]=x;pos[k*3+1]=h+liftM;pos[k*3+2]=z;
    uv[k*2]=0.5+0.5*along/ra;uv[k*2+1]=0.5+0.5*cross/rc;
    inside[k]=(along/ra)**2+(cross/rc)**2<=1?1:0;
    if(h<minHeight)inside[k]=2; // under the water: no cell touching it is drawn
  }
  const idx=[];
  for(let j=0;j<nz-1;j++)for(let i=0;i<nx-1;i++){
    const a=j*nx+i,b=a+1,c=a+nx,d=c+1;
    if(inside[a]===2||inside[b]===2||inside[c]===2||inside[d]===2)continue;
    if(!inside[a]&&!inside[b]&&!inside[c]&&!inside[d])continue;
    idx.push(a,c,b,b,c,d); // the terrain's own diagonal (chunks.js)
  }
  if(!idx.length)return null;
  return {positions:pos,uvs:uv,indices:new Uint32Array(idx)};
}
