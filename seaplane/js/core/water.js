'use strict';
/* js/core/water.js: Terrain height map for water shading, the water surface and the sea floor. */
/* ---- terrain heightmap for water shading (depth, shore foam) ---- */
const CH={size:1000,radius:HQ?6:4};
const HM={n:(2*CH.radius+1)*64,cx:null,cz:null,ox:0,oz:0,dirty:false,t:0};
HM.data=new Uint8Array(HM.n*HM.n);
HM.tex=new THREE.DataTexture(HM.data,HM.n,HM.n,GL2?THREE.RedFormat:THREE.LuminanceFormat,THREE.UnsignedByteType);
HM.tex.magFilter=THREE.LinearFilter;HM.tex.minFilter=THREE.LinearFilter;HM.tex.wrapS=HM.tex.wrapT=THREE.ClampToEdgeWrapping;HM.tex.unpackAlignment=1;HM.tex.needsUpdate=true;

/* ---- water ---- */
function makeWaterGeometry(R,n){
  const pos=new Float32Array((n+1)*(n+1)*3);let p=0;
  const map=u=>Math.sign(u)*R*(0.010*Math.abs(u)+0.990*Math.pow(Math.abs(u),3.2));
  for(let j=0;j<=n;j++){const v=j/n*2-1;for(let i=0;i<=n;i++){const u=i/n*2-1;pos[p++]=map(u);pos[p++]=0;pos[p++]=map(v);}}
  const idx=[];for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1;idx.push(a,c,b,b,c,d);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setIndex(idx);return g;
}
const reflRT=POST?new THREE.WebGLRenderTarget(512,512,{type:THREE.HalfFloatType,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,generateMipmaps:false}):null;
const waterUniforms={
  uTime:{value:0},uSwell:{value:SWELLS.map(s=>new THREE.Vector4(s[0],s[1],s[2],s[3]))},uSwellScale:{value:1},
  uSunDir:{value:SUN_DIR},uSunCol:{value:SUN_COL},tNoise:U.tNoise,uCloudT:U.uTime,
  tNormal:{value:TT.waterN},tHeight:{value:HM.tex},uHM:{value:new THREE.Vector4(0,0,1,1)},
  tRefl:{value:reflRT?reflRT.texture:null},uReflOn:{value:POST?1:0},uTexMat:{value:new THREE.Matrix4()}
};
const waterMat=new THREE.ShaderMaterial({
  uniforms:waterUniforms,transparent:true,depthWrite:true,
  vertexShader:`#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uTime; uniform vec4 uSwell[4]; uniform float uSwellScale; varying vec3 vWorld; varying float vSw;
void main(){
  vec4 wp=modelMatrix*vec4(position,1.0);
  float fade=1.0-smoothstep(1500.0,4000.0,length(wp.xz-cameraPosition.xz));
  float h=0.0;
  for(int i=0;i<4;i++){vec4 s=uSwell[i];h+=s.w*sin(s.z*dot(s.xy,wp.xz)-sqrt(9.81*s.z)*uTime+float(i)*1.7);}
  h*=uSwellScale; // sim.env.sea.swellScale, the same factor waveHeight() uses
  wp.y+=h*fade; vWorld=wp.xyz; vSw=h;
  gl_Position=projectionMatrix*viewMatrix*wp;
#include <logdepthbuf_vertex>
}`,
  fragmentShader:`${FOG_GLSL}
uniform sampler2D tNoise; uniform float uCloudT;
float cloudDensityW(vec2 p){p+=vec2(uCloudT*5.0,uCloudT*1.8);return texture2D(tNoise,p*0.00011).r*0.55+texture2D(tNoise,p*0.00034+0.3).g*0.30+texture2D(tNoise,p*0.0011+0.7).b*0.15;}
uniform vec3 uSunDir; uniform vec3 uSunCol;
vec3 skyBaseW(vec3 d){float y=max(d.y,0.0);vec3 mid=vec3(0.15,0.32,0.66),zen=vec3(0.05,0.14,0.42);
  vec3 c=mix(FOG_HOR,mid,pow(y,0.5));c=mix(c,zen,smoothstep(0.3,1.0,y));float s=max(dot(d,uSunDir),0.0);
  c=mix(c,FOG_SUNC,pow(1.0-y,6.0)*pow(s,5.0)*0.55);c+=uSunCol*(pow(s,10.0)*0.20);return c;}
#include <logdepthbuf_pars_fragment>
uniform float uTime; uniform vec4 uSwell[4]; uniform float uSwellScale; uniform sampler2D tNormal; uniform sampler2D tHeight; uniform vec4 uHM;
uniform sampler2D tRefl; uniform float uReflOn; uniform mat4 uTexMat;
varying vec3 vWorld; varying float vSw;
void main(){
#include <logdepthbuf_fragment>
  vec2 p=vWorld.xz; vec3 toC=cameraPosition-vWorld; float dist=length(toC); vec3 V=toC/dist;
  vec2 g=vec2(0.0);float sf=1.0-smoothstep(1500.0,4000.0,dist);
  for(int i=0;i<4;i++){vec4 s=uSwell[i];g+=s.w*s.z*cos(s.z*dot(s.xy,p)-sqrt(9.81*s.z)*uTime+float(i)*1.7)*s.xy*sf;}
  g*=uSwellScale;
  vec2 n1=texture2D(tNormal,p/19.0+vec2(uTime*0.021,uTime*0.009)).xy*2.0-1.0;
  vec2 n2=texture2D(tNormal,p/7.3+vec2(-uTime*0.030,uTime*0.026)).xy*2.0-1.0;
  vec2 n3=texture2D(tNormal,p/57.0+vec2(uTime*0.006,-uTime*0.011)).xy*2.0-1.0;
  vec2 nd=n1*0.45+n2*0.30+n3*0.55;
  vec3 N=normalize(vec3(-g.x+nd.x*0.55,1.0,-g.y+nd.y*0.55));
  // depth below the surface from the terrain heightmap
  vec2 huv=(p-uHM.xy)/uHM.z+0.5*uHM.w;
  float inside=step(0.0,huv.x)*step(huv.x,1.0)*step(0.0,huv.y)*step(huv.y,1.0);
  float bed=mix(-24.0,texture2D(tHeight,huv).r*32.0-24.0,inside);
  float depth=max(vWorld.y-bed,0.0);
  float ndv=max(dot(N,V),0.0);float fres=0.02+0.98*pow(1.0-ndv,5.0);
  vec3 R=reflect(-V,N);vec3 Rs=normalize(vec3(R.x,abs(R.y)+0.02,R.z));
  vec3 refl=skyBaseW(Rs);
  if(uReflOn>0.5){vec4 rc=uTexMat*vec4(vWorld.x,0.0,vWorld.z,1.0);vec2 ruv=rc.xy/rc.w+N.xz*0.045;ruv=clamp(ruv,0.001,0.999);refl=texture2D(tRefl,ruv).rgb;}
  vec2 cp=vWorld.xz+FOG_SUND.xz/FOG_SUND.y*1700.0;float cs=1.0-smoothstep(0.53,0.70,cloudDensityW(cp))*0.62;
  vec3 deep=vec3(0.003,0.020,0.030),shal=vec3(0.020,0.120,0.105);
  float absorb=1.0-exp(-depth*0.20);
  vec3 body=mix(shal,deep,absorb)*(0.45+0.55*cs);
  float sss=pow(max(dot(V,-normalize(vec3(uSunDir.x,0.0,uSunDir.z))),0.0),3.0)*clamp(vSw*2.0+0.5,0.0,1.0);
  body+=vec3(0.010,0.070,0.060)*sss*cs;
  vec3 col=mix(body,refl,fres);
  float rs=max(dot(R,uSunDir),0.0);
  col+=uSunCol*cs*(pow(rs,1100.0)*${POST?'90.0':'30.0'}+pow(rs,110.0)*0.9);
  float fn=texture2D(tNoise,p*0.045+vec2(uTime*0.012,0.0)).b,fn2=texture2D(tNoise,p*0.11-vec2(0.0,uTime*0.02)).a;
  float band=sin(depth*5.0-uTime*1.3+fn*6.0)*0.5+0.5;
  float shoreF=(1.0-smoothstep(0.0,1.8,depth))*smoothstep(0.40,0.62,fn*0.55+fn2*0.55+band*0.25)*inside;
  shoreF+=(1.0-smoothstep(0.0,0.35,depth))*0.6*inside;
  shoreF=clamp(shoreF,0.0,1.0);
  col=mix(col,vec3(0.80,0.85,0.88)*(0.40+0.60*cs),shoreF*0.85);
  float alpha=clamp(absorb*1.3+fres*0.8+shoreF,0.0,1.0);alpha=max(alpha,smoothstep(10.0,18.0,depth));
  float hz=hazeAmount(cameraPosition,vWorld);col=mix(col,hazeColor(-V),hz);alpha=mix(alpha,1.0,hz);
  gl_FragColor=vec4(col,alpha);
#include <tonemapping_fragment>
#include <encodings_fragment>
}`
});
const water=new THREE.Mesh(makeWaterGeometry(25000,isTouch?170:240),waterMat);
water.frustumCulled=false;water.renderOrder=1;water.layers.set(1);scene.add(water);
const seaFloor=new THREE.Mesh(new THREE.PlaneGeometry(60000,60000).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:new THREE.Color(0.006,0.025,0.03)}));
seaFloor.position.y=-69;seaFloor.layers.set(1);scene.add(seaFloor);
