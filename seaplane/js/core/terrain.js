'use strict';
/* js/core/terrain.js: Simplex noise and the procedural terrain height function (also copied into the chunk worker). */
/* ------------------------------- noise -------------------------------- */
function makeNoise(seed){
  const rnd=mulberry32(seed); const p=new Uint8Array(256);
  for(let i=0;i<256;i++)p[i]=i;
  for(let i=255;i>0;i--){const j=Math.floor(rnd()*(i+1));const t=p[i];p[i]=p[j];p[j]=t;}
  const perm=new Uint8Array(512),pm=new Uint8Array(512);
  for(let i=0;i<512;i++){perm[i]=p[i&255];pm[i]=perm[i]%12;}
  const g=new Float32Array([1,1,0,-1,1,0,1,-1,0,-1,-1,0,1,0,1,-1,0,1,1,0,-1,-1,0,-1,0,1,1,0,-1,1,0,1,-1,0,-1,-1]);
  const F2=0.5*(Math.sqrt(3)-1),G2=(3-Math.sqrt(3))/6;
  return function(xin,yin){
    let n0=0,n1=0,n2=0;
    const s=(xin+yin)*F2;const i=Math.floor(xin+s),j=Math.floor(yin+s);
    const t=(i+j)*G2;const x0=xin-(i-t),y0=yin-(j-t);
    let i1,j1;if(x0>y0){i1=1;j1=0;}else{i1=0;j1=1;}
    const x1=x0-i1+G2,y1=y0-j1+G2,x2=x0-1+2*G2,y2=y0-1+2*G2;
    const ii=i&255,jj=j&255;
    let t0=0.5-x0*x0-y0*y0;if(t0>0){const gi=pm[ii+perm[jj]]*3;t0*=t0;n0=t0*t0*(g[gi]*x0+g[gi+1]*y0);}
    let t1=0.5-x1*x1-y1*y1;if(t1>0){const gi=pm[ii+i1+perm[jj+j1]]*3;t1*=t1;n1=t1*t1*(g[gi]*x1+g[gi+1]*y1);}
    let t2=0.5-x2*x2-y2*y2;if(t2>0){const gi=pm[ii+1+perm[jj+1]]*3;t2*=t2;n2=t2*t2*(g[gi]*x2+g[gi+1]*y2);}
    return 70*(n0+n1+n2);
  };
}
const N1=makeNoise(1337),N2=makeNoise(4242),N3=makeNoise(777),N4=makeNoise(9001);
function fbm(n,x,y,oct){let a=1,f=1,s=0,nm=0;for(let o=0;o<oct;o++){s+=a*n(x*f,y*f);nm+=a;a*=0.5;f*=2.03;}return s/nm;}
function ridged(n,x,y,oct){let a=0.5,f=1,s=0,w=1;for(let o=0;o<oct;o++){let v=1-Math.abs(n(x*f,y*f));v*=v;v*=w;w=clamp(v*2,0,1);s+=v*a;f*=2.1;a*=0.5;}return s;}

/* Terrain: domain-warped archipelago with ridged mountains; forced open water at the start bay */
function terrainHeight(x,z){
  const wx=x+420*N3(x*0.00035,z*0.00035), wz=z+420*N3(x*0.00035+31.7,z*0.00035-12.3);
  let c=fbm(N1,wx*0.00021,wz*0.00021,4);
  const d=Math.sqrt(x*x+z*z);
  c-=0.42*(1-smooth(380,1500,d));
  const land=c-0.07;
  let h=land*760;
  const m=smooth(0.0,0.26,land);
  if(m>0){h+=ridged(N2,wx*0.00070,wz*0.00070,5)*470*m;
    // secondary crags and gullies on the high ground (leaves shores and bays untouched)
    h+=(ridged(N4,wx*0.0026+11.3,wz*0.0026-7.1,3)-0.40)*90*m*smooth(40,260,h);}
  h+=fbm(N4,x*0.0055,z*0.0055,3)*7*(0.35+m);
  if(h>0&&h<10){const t=h/10;h=10*t*t*(1.6-0.6*t);} // gentle beaches
  if(h<-55)h=-55-(1-Math.exp(-(-55-h)/20))*12;
  return h;
}
/* The terrain function as source code, for a worker to build its own (js/core/chunks.js, sim.world.terrainSource):
   the exact same functions and noise seeds, so a worker's heights are the page's to the bit. */
const TERRAIN_SRC=['const clamp='+clamp.toString()+';','const lerp='+lerp.toString()+';','const smooth='+smooth.toString()+';',
  mulberry32.toString(),makeNoise.toString(),fbm.toString(),ridged.toString(),
  'const N1=makeNoise(1337),N2=makeNoise(4242),N3=makeNoise(777),N4=makeNoise(9001);',terrainHeight.toString()].join('\n');
