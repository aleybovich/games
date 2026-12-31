'use strict';
/* js/core/particles.js: Particle systems: spray, foam, smoke, embers. */
/* ---- particles (spray, foam, smoke) ---- */
/* The game moves the particles itself (they drift with its wind, stop with its clock, are saved for a replay and put
   back) and draws each system in one call: a square that faces the camera, drawn once per live particle.

   Particles that lie on the water (`onWater`, the wake's foam) are large squares drawn face-on, at one depth. The water
   nearer the camera than a square's middle would cut it off along a straight horizontal line, and a wake of overlapping
   squares would become a stack of horizontal streaks. So the lower half of such a square takes the depth of the sea it
   covers, lifted ON_WATER_LIFT_M: the water no longer cuts it, while the floats and anything else in front of the sea
   still hide it. (Depth on screen runs straight along a flat sea, so the corners' depths are enough.) */
const ON_WATER_LIFT_M=0.2;
const PARTICLE_SHAPE=Shape.of([-0.5,-0.5,0, 0.5,-0.5,0, 0.5,0,0, -0.5,0,0, 0.5,0.5,0, -0.5,0.5,0],[0,1,2,0,2,3,3,2,4,3,4,5],{normals:new Float32Array(18)});
const PARTICLE_ORDER=3;
const PARTICLE_UPLOAD_BLOCK=32;
function particleMaterial(name,system,glows,onWater){
  const billows=system.puff!=null;
  return envShader(name,{
    blend:glows?BABYLON.Constants.ALPHA_ADD:BABYLON.Constants.ALPHA_COMBINE,depthWrite:false,
    attributes:['position',...system.fields.map(field=>field[0])],uniforms:billows?['uLook','uFireLight']:['uLook'],
    bind:effect=>{
      effect.setFloat2('uLook',system.fade,system.nearM);
      if(billows)effect.setFloat('uFireLight',system.fireLight);
    },
    vertex:`precision highp float;
${billows?FOG_GLSL:ENV_GLSL}
attribute vec3 position; attribute vec3 aPos; attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
uniform mat4 view; uniform mat4 projection; uniform vec2 uLook;
varying vec4 vColor; varying vec3 vRel; varying vec2 vAt; varying float vR;
${billows?FIRE_PUFF_VERTEX:''}
void main(){
  vRel=aPos-ENV_EYE;
  vec4 mv=view*vec4(vRel,1.0);
  mv.xy+=position.xy*aSize;
  vColor=vec4(aColor,aAlpha);
  if(uLook.y>0.0)vColor.a*=smoothstep(uLook.y*0.3,uLook.y,-mv.z);
  vAt=position.xy; vR=fract(aPos.x*0.37+aPos.z*0.73);
  gl_Position=projection*mv;
${billows?FIRE_PUFF_PROJECT:''}
${onWater?`  if(position.y<=0.0){
    vec3 up=vec3(view[0][1],view[1][1],view[2][1]);
    float along=dot(up,mv.xyz),sea=vRel.y+${ON_WATER_LIFT_M.toFixed(2)};
    float s=along<0.0?sea/along:2.0; // the view ray through this corner meets the lifted sea at s times its length
    if(s>0.0&&s<1.0){vec4 at=projection*vec4(mv.xyz*s,1.0);gl_Position.z=at.z/at.w*gl_Position.w;}
  }`:''}
}`,
    fragment:`precision highp float;
${FOG_GLSL}
uniform sampler2D tNoise; uniform vec2 uLook;
varying vec4 vColor; varying vec3 vRel; varying vec2 vAt; varying float vR;
${billows?FIRE_PUFF_FRAGMENT:''}
void main(){
${billows?'  if(vPuff.x>0.0){gl_FragColor=drawBillow();return;}':''}
  float n=texture2D(tNoise,vAt*0.5+0.25+vR).a;
  float a=smoothstep(0.5,0.08,length(vAt)+(n-0.5)*0.35)*vColor.a*uLook.x;
  if(a<0.004)discard;
  vec3 c=vColor.rgb*(0.85+0.3*n)${glows?'':'*ENV_LIGHT'};
  gl_FragColor=vec4(${glows?'c*(1.0-hazeAmount(vRel))':'applyHaze(c,vRel)'},a);
}`,
  });
}
// What the GPU reads of a particle: its name there, the list it is in, how many numbers.
const PARTICLE_BUFFERS=[['aPos','pos',3],['aColor','col',3],['aSize','size',1],['aAlpha','alpha',1]];
class Particles{
  constructor(max,{glows=false,onWater=false,billows=false,name='particles'}={}){
    this.max=max;this.n=0;
    // velocity of the air the particles drift in (m/s, horizontal): their drag pulls them toward it, not to a stop
    this.airX=0;this.airZ=0;
    this.fade=1;  // the frame budget fades a system out (adaptive-resolution.js)
    this.nearM=0; // particles closer than this to the camera fade out (m, 0: off; a cinematic's camera flying through smoke)
    this.pos=new Float32Array(max*3);this.col=new Float32Array(max*3);this.size=new Float32Array(max);this.alpha=new Float32Array(max);
    this.vel=new Float32Array(max*3);this.age=new Float32Array(max);this.life=new Float32Array(max);this.s0=new Float32Array(max);this.s1=new Float32Array(max);this.a0=new Float32Array(max);this.grav=new Float32Array(max);this.drag=new Float32Array(max);
    this.fields=PARTICLE_BUFFERS;
    if(billows){
      this.puff=new Float32Array(max*2);
      this.fireLight=1; // a replay can cut off the light under the column
      this.fields=PARTICLE_BUFFERS.concat([['aPuff','puff',2]]);
    }
    // particles that glow (added to what is behind them: embers) keep their colour; the others are lit by the day's light
    const mesh=this.mesh=addMesh(PARTICLE_SHAPE,particleMaterial(name,this,glows,onWater),null,{name,order:PARTICLE_ORDER});
    mesh.alwaysSelectAsActiveMesh=true;mesh.inMirror=false;
    this.buffers=this.fields.map(([kind,field,stride])=>{
      const list=this[field];
      const buffer=new BABYLON.VertexBuffer(engine,list,kind,{updatable:true,stride,instanced:true,divisor:1});
      mesh.setVerticesBuffer(buffer);
      // Pre-slice in small blocks so changing the number alive never allocates a view during flight.
      const blocks=Array.from({length:Math.ceil(max/PARTICLE_UPLOAD_BLOCK)},(_,i)=>
        list.subarray(0,(i+1)*PARTICLE_UPLOAD_BLOCK*stride));
      return {buffer,blocks};
    });
    this.showLive();
  }
  // As many squares as there are live particles, none at all when there are none.
  showLive(){this.mesh.forcedInstanceCount=this.n;this.mesh.isVisible=this.n>0&&this.fade>0;}
  // One particle of no size, for sim.world.warmUp: it goes through this system's own program.
  standIn(){
    const mesh=addMesh(PARTICLE_SHAPE,this.mesh.material,null,{name:'standIn'});mesh.inMirror=false;
    for(const [kind,,stride] of this.fields)mesh.setVerticesBuffer(new BABYLON.VertexBuffer(engine,new Float32Array(stride),kind,{updatable:false,stride,instanced:true,divisor:1}));
    mesh.forcedInstanceCount=1;
    return mesh;
  }
  emit(x,y,z,vx,vy,vz,s0,s1,life,r,g,b,a,grav,drag,puffSeed=0){
    if(this.n>=this.max)return;const i=this.n++;
    if(this.puff){this.puff[i*2]=puffSeed;this.puff[i*2+1]=0;}
    this.pos[i*3]=x;this.pos[i*3+1]=y;this.pos[i*3+2]=z;this.vel[i*3]=vx;this.vel[i*3+1]=vy;this.vel[i*3+2]=vz;
    this.col[i*3]=r;this.col[i*3+1]=g;this.col[i*3+2]=b;this.s0[i]=s0;this.s1[i]=s1;this.size[i]=s0;this.life[i]=life;this.age[i]=0;this.a0[i]=a;this.alpha[i]=a;this.grav[i]=grav;this.drag[i]=drag;
  }
  kill(i){const j=--this.n;if(i===j)return;
    if(this.puff){
      // Keep fresh billows in front of old ones. Swapping in the newest puff would flash a dark
      // patch through the glowing base every time an unrelated puff expired at the top.
      this.puff.copyWithin(i*2,(i+1)*2,(j+1)*2);
      for(let l=0;l<PARTICLE_FIELDS.length;l++){
        const k=PARTICLE_FIELDS[l],stride=PARTICLE_FIELD_SIZE[k];
        this[k].copyWithin(i*stride,(i+1)*stride,(j+1)*stride);
      }
      return;
    }
    for(let k=0;k<3;k++){this.pos[i*3+k]=this.pos[j*3+k];this.vel[i*3+k]=this.vel[j*3+k];this.col[i*3+k]=this.col[j*3+k];}
    this.size[i]=this.size[j];this.alpha[i]=this.alpha[j];this.age[i]=this.age[j];this.life[i]=this.life[j];this.s0[i]=this.s0[j];this.s1[i]=this.s1[j];this.a0[i]=this.a0[j];this.grav[i]=this.grav[j];this.drag[i]=this.drag[j];}
  update(dt,upload=true){
    for(let i=0;i<this.n;i++){
      this.age[i]+=dt;const t=this.age[i]/this.life[i];
      if(t>=1){this.kill(i);i--;continue;}
      const dr=Math.exp(-this.drag[i]*dt);
      this.vel[i*3]=this.airX+(this.vel[i*3]-this.airX)*dr;this.vel[i*3+1]=this.vel[i*3+1]*dr-this.grav[i]*dt;this.vel[i*3+2]=this.airZ+(this.vel[i*3+2]-this.airZ)*dr;
      this.pos[i*3]+=this.vel[i*3]*dt;this.pos[i*3+1]+=this.vel[i*3+1]*dt;this.pos[i*3+2]+=this.vel[i*3+2]*dt;
      if(this.grav[i]>0&&this.pos[i*3+1]<-0.5){this.kill(i);i--;continue;}
      if(this.puff&&this.puff[i*2]>0){
        this.puff[i*2+1]=this.age[i];
        this.size[i]=lerp(this.s0[i],this.s1[i],t);
        this.alpha[i]=this.a0[i]*Math.min(1,this.age[i]*4)*Math.min(1,(1-t)*1.75);
        continue;
      }
      this.size[i]=lerp(this.s0[i],this.s1[i],Math.sqrt(t));
      this.alpha[i]=this.a0[i]*(t<0.1?t/0.1:1)*(1-t)*(1-t*0.3);
    }
    if(upload)this.uploadLiveParticles();
  }
  // Upload through the last block with live particles. The draw still uses exactly n instances.
  uploadLiveParticles(){
    this.showLive();
    if(this.n===0)return;
    const last=Math.floor((this.n-1)/PARTICLE_UPLOAD_BLOCK);
    for(let i=0;i<this.buffers.length;i++){
      const b=this.buffers[i];
      engine.updateDynamicVertexBuffer(b.buffer.getBuffer(),b.blocks[last],0);
    }
  }
  clear(){this.n=0;this.showLive();}
  // Kills the particles past `share` of their life (the faded tops of a smoke column): room for new ones.
  cullOlderThan(share){
    for(let i=0;i<this.n;i++){if(this.age[i]>=share*this.life[i]){this.kill(i);i--;}}
    this.showLive();
  }
  // A copy of every live particle into `saved` (made by savedParticles()), to be put back by restoreFrom (a cinematic
  // pause, js/core/cinematic.js, plays its own particles and leaves the flight's as they were).
  saveTo(saved){
    if(this.puff)saved.puff.set(this.puff);
    const n=this.n;saved.n=n;saved.airX=this.airX;saved.airZ=this.airZ;
    for(const k of PARTICLE_FIELDS)saved[k].set(this[k].subarray(0,n*PARTICLE_FIELD_SIZE[k]));
  }
  restoreFrom(saved){
    if(this.puff)this.puff.set(saved.puff);
    const n=saved.n;this.n=n;this.airX=saved.airX;this.airZ=saved.airZ;
    for(const k of PARTICLE_FIELDS)this[k].set(saved[k].subarray(0,n*PARTICLE_FIELD_SIZE[k]));
    this.uploadLiveParticles();
  }
  savedParticles(){
    const saved={n:0,airX:0,airZ:0};
    for(const k of PARTICLE_FIELDS)saved[k]=new Float32Array(this.max*PARTICLE_FIELD_SIZE[k]);
    if(this.puff)saved.puff=new Float32Array(this.puff.length);
    return saved;
  }
}
// What a particle is made of, and how many numbers each field holds per particle.
const PARTICLE_FIELD_SIZE={pos:3,vel:3,col:3,size:1,alpha:1,age:1,life:1,s0:1,s1:1,a0:1,grav:1,drag:1};
const PARTICLE_FIELDS=Object.keys(PARTICLE_FIELD_SIZE);
const spray=new Particles(2600,{name:'spray'});
const foam=new Particles(2000,{name:'foam',onWater:true});
const smoke=new Particles(900,{name:'smoke',billows:true});
const embers=new Particles(500,{name:'embers',glows:true});
embers.mesh.alphaIndex=5; // bright sparks in front of the column and the flames
