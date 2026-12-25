'use strict';
/* js/core/particles.js: Particle systems: spray, foam, smoke, embers. */
/* ---- particles (spray, foam, smoke) ---- */
/* Particles that lie on the water (the wake's foam) are large sprites drawn face-on, at one depth. The water
   nearer the camera than a sprite's centre cut it off along a straight horizontal line (the depth of a flat sea
   grows with the height on screen), and a wake of overlapping sprites became a stack of horizontal streaks.
   With `onWater`, each fragment of the sprite that lies below the water as seen from the camera takes the depth
   of the point where its view ray meets the sea, lifted ON_WATER_LIFT_M: so the water no longer cuts it, while
   the floats and anything else in front of the sea still hide it. It writes the logarithmic depth buffer's
   fragment depth, as three.js's own chunk does. */
const ON_WATER_LIFT_M=0.2;
class Particles{
  constructor(max,blending,{onWater=false}={}){
    this.max=max;this.n=0;
    // velocity of the air the particles drift in (m/s, horizontal): their drag pulls them toward it, not to a stop
    this.airX=0;this.airZ=0;
    this.pos=new Float32Array(max*3);this.col=new Float32Array(max*3);this.size=new Float32Array(max);this.alpha=new Float32Array(max);
    this.vel=new Float32Array(max*3);this.age=new Float32Array(max);this.life=new Float32Array(max);this.s0=new Float32Array(max);this.s1=new Float32Array(max);this.a0=new Float32Array(max);this.grav=new Float32Array(max);this.drag=new Float32Array(max);
    const g=new THREE.BufferGeometry();
    this.aPos=new THREE.BufferAttribute(this.pos,3).setUsage(THREE.DynamicDrawUsage);
    this.aCol=new THREE.BufferAttribute(this.col,3).setUsage(THREE.DynamicDrawUsage);
    this.aSize=new THREE.BufferAttribute(this.size,1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha=new THREE.BufferAttribute(this.alpha,1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position',this.aPos);g.setAttribute('aColor',this.aCol);g.setAttribute('aSize',this.aSize);g.setAttribute('aAlpha',this.aAlpha);
    this.attributes=[this.aPos,this.aCol,this.aSize,this.aAlpha];
    this.liveRanges=this.attributes.map(()=>({start:0,count:0})); // the part of each buffer that holds live particles
    g.setDrawRange(0,0);this.geo=g;
    // particles that glow (additive blending: embers) keep their colour; the others are lit by the day's light
    const glows=blending===THREE.AdditiveBlending;
    this.mat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending,
      uniforms:{uScale:{value:500},uFade:{value:1},uNear:{value:0},tNoise:U.tNoise,uEnv:ENV_UNIFORM}, // uFade: the frame budget fades a system out (adaptive-resolution.js); uNear: particles closer than this to the camera fade out (m, 0: off; a cinematic's camera flying through smoke, cinematic.js)
      vertexShader:`#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
uniform float uScale; uniform float uNear;
varying vec3 vC; varying float vA; varying vec3 vW; varying float vR;
${onWater?'varying vec3 vMV; varying float vSize;':''}
void main(){
  vec4 mv=modelViewMatrix*vec4(position,1.0);
  gl_PointSize=aSize*uScale/max(-mv.z,0.5);
  vW=position; vC=aColor; vA=aAlpha;${onWater?' vMV=mv.xyz; vSize=aSize;':''}
  if(uNear>0.0)vA*=smoothstep(uNear*0.3,uNear,-mv.z);
  vR=fract(position.x*0.37+position.z*0.73);
  gl_Position=projectionMatrix*mv;
#include <logdepthbuf_vertex>
}`,
      fragmentShader:`${FOG_GLSL}
#include <logdepthbuf_pars_fragment>
uniform sampler2D tNoise; uniform float uFade;
varying vec3 vC; varying float vA; varying vec3 vW; varying float vR;
${onWater?'varying vec3 vMV; varying float vSize;':''}
void main(){
#include <logdepthbuf_fragment>
${onWater?`#if defined(USE_LOGARITHMIC_DEPTH_BUFFER)
  {
    vec3 pb=vMV+vec3((gl_PointCoord.x-0.5)*vSize,(0.5-gl_PointCoord.y)*vSize,0.0); // this fragment on the sprite (view space)
    vec3 up=(viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz;
    float along=dot(up,pb),sea=dot(up,vMV)+${ON_WATER_LIFT_M.toFixed(2)};
    float s=along<0.0?sea/along:2.0; // the view ray meets the lifted sea at s*pb
    if(s>0.0&&s<1.0)gl_FragDepth=log2(1.0-pb.z*s)*logDepthBufFC*0.5;
  }
#endif`:''}
  float d=length(gl_PointCoord-0.5);
  float n=texture2D(tNoise,gl_PointCoord*0.5+vR).a;
  float a=smoothstep(0.5,0.08,d+(n-0.5)*0.35)*vA*uFade;
  if(a<0.004)discard;
  vec3 c=vC*(0.85+0.3*n)${glows?'':'*ENV_LIGHT'};
  gl_FragColor=vec4(applyHaze(c,cameraPosition,vW),a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`});
    this.points=new THREE.Points(g,this.mat);this.points.frustumCulled=false;this.points.renderOrder=3;this.points.layers.set(1);scene.add(this.points);
  }
  emit(x,y,z,vx,vy,vz,s0,s1,life,r,g,b,a,grav,drag){
    if(this.n>=this.max)return;const i=this.n++;
    this.pos[i*3]=x;this.pos[i*3+1]=y;this.pos[i*3+2]=z;this.vel[i*3]=vx;this.vel[i*3+1]=vy;this.vel[i*3+2]=vz;
    this.col[i*3]=r;this.col[i*3+1]=g;this.col[i*3+2]=b;this.s0[i]=s0;this.s1[i]=s1;this.size[i]=s0;this.life[i]=life;this.age[i]=0;this.a0[i]=a;this.alpha[i]=a;this.grav[i]=grav;this.drag[i]=drag;
  }
  kill(i){const j=--this.n;if(i===j)return;
    for(let k=0;k<3;k++){this.pos[i*3+k]=this.pos[j*3+k];this.vel[i*3+k]=this.vel[j*3+k];this.col[i*3+k]=this.col[j*3+k];}
    this.size[i]=this.size[j];this.alpha[i]=this.alpha[j];this.age[i]=this.age[j];this.life[i]=this.life[j];this.s0[i]=this.s0[j];this.s1[i]=this.s1[j];this.a0[i]=this.a0[j];this.grav[i]=this.grav[j];this.drag[i]=this.drag[j];}
  update(dt){
    for(let i=0;i<this.n;i++){
      this.age[i]+=dt;const t=this.age[i]/this.life[i];
      if(t>=1){this.kill(i);i--;continue;}
      const dr=Math.exp(-this.drag[i]*dt);
      this.vel[i*3]=this.airX+(this.vel[i*3]-this.airX)*dr;this.vel[i*3+1]=this.vel[i*3+1]*dr-this.grav[i]*dt;this.vel[i*3+2]=this.airZ+(this.vel[i*3+2]-this.airZ)*dr;
      this.pos[i*3]+=this.vel[i*3]*dt;this.pos[i*3+1]+=this.vel[i*3+1]*dt;this.pos[i*3+2]+=this.vel[i*3+2]*dt;
      if(this.grav[i]>0&&this.pos[i*3+1]<-0.5){this.kill(i);i--;continue;}
      this.size[i]=lerp(this.s0[i],this.s1[i],Math.sqrt(t));
      this.alpha[i]=this.a0[i]*(t<0.1?t/0.1:1)*(1-t)*(1-t*0.3);
    }
    this.geo.setDrawRange(0,this.n);
    this.uploadLiveParticles();
  }
  // Sends only the live particles to the GPU (nothing is drawn past them), and nothing at all when there are none:
  // re-sending the whole buffers every frame moved about 190 KB per frame for nothing.
  uploadLiveParticles(){
    if(this.n===0)return;
    const attributes=this.attributes;
    for(let i=0;i<attributes.length;i++){
      // one range per buffer, the same object every frame (three.js empties the list once it has sent it)
      const a=attributes[i],range=this.liveRanges[i];
      range.start=0;
      range.count=this.n*a.itemSize;
      if(a.updateRanges.length===0)a.updateRanges.push(range);
      a.needsUpdate=true;
    }
  }
  clear(){this.n=0;this.geo.setDrawRange(0,0);}
  // Kills the particles past `share` of their life (the faded tops of a smoke column): room for new ones.
  cullOlderThan(share){
    for(let i=0;i<this.n;i++){if(this.age[i]>=share*this.life[i]){this.kill(i);i--;}}
    this.geo.setDrawRange(0,this.n);
  }
  // A copy of every live particle into `saved` (made by savedParticles()), to be put back by restoreFrom (a cinematic
  // pause, js/core/cinematic.js, plays its own particles and leaves the flight's as they were).
  saveTo(saved){
    const n=this.n;saved.n=n;saved.airX=this.airX;saved.airZ=this.airZ;
    for(const k of PARTICLE_FIELDS)saved[k].set(this[k].subarray(0,n*PARTICLE_FIELD_SIZE[k]));
  }
  restoreFrom(saved){
    const n=saved.n;this.n=n;this.airX=saved.airX;this.airZ=saved.airZ;
    for(const k of PARTICLE_FIELDS)this[k].set(saved[k].subarray(0,n*PARTICLE_FIELD_SIZE[k]));
    this.geo.setDrawRange(0,n);this.uploadLiveParticles();
  }
  savedParticles(){
    const saved={n:0,airX:0,airZ:0};
    for(const k of PARTICLE_FIELDS)saved[k]=new Float32Array(this.max*PARTICLE_FIELD_SIZE[k]);
    return saved;
  }
}
// What a particle is made of, and how many numbers each field holds per particle.
const PARTICLE_FIELD_SIZE={pos:3,vel:3,col:3,size:1,alpha:1,age:1,life:1,s0:1,s1:1,a0:1,grav:1,drag:1};
const PARTICLE_FIELDS=Object.keys(PARTICLE_FIELD_SIZE);
const spray=new Particles(2600,THREE.NormalBlending);
const foam=new Particles(2000,THREE.NormalBlending,{onWater:true});
const smoke=new Particles(900,THREE.NormalBlending);
const embers=new Particles(500,THREE.AdditiveBlending); // the drop replay's flames share it with the fires' sparks
