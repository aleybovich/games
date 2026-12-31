'use strict';
/* js/core/forest-fire-view.js: the same burning ground, wind-bent flames, sparks and plume in flight and during
   a drop. One instanced draw for the tongues, after the smoke. Each is a volume approximated by its projection:
   a capsule from a foot on the hillside to a moving tip. Looking down the axis still gives a hot footprint. */
const SMOKE_DRIFT={stillAirMs:[3,2]};
function windOnSmoke(){return SIM.env.wind!==SeaplaneApi.calmWind;}
function fireWindX(){return windOnSmoke()?st.wind.x:SMOKE_DRIFT.stillAirMs[0];}
function fireWindZ(){return windOnSmoke()?st.wind.z:SMOKE_DRIFT.stillAirMs[1];}
function driftSmokeWithWind(){
  smoke.airX=windOnSmoke()?st.wind.x:0;
  smoke.airZ=windOnSmoke()?st.wind.z:0;
}

function forestFireTime(){
  return SHADER_CLOCK.timeS+(dr.plan?dr.s-dr.plan.impact.t:0);
}
const flameMat=envShader('forestFlame',{
  blend:BABYLON.Constants.ALPHA_COMBINE,depthWrite:false,
  attributes:['position','aRoot','aHeat'],uniforms:['uFire'],
  bind:effect=>effect.setFloat3('uFire',forestFireTime(),fireWindX(),fireWindZ()),
  vertex:`precision highp float;
${FOG_GLSL}
attribute vec3 position;attribute vec4 aRoot;attribute float aHeat;
uniform mat4 view;uniform mat4 projection;uniform vec3 uFire;
varying vec3 vQ;varying vec3 vLook;
void main(){
  if(aHeat<=0.0){gl_Position=vec4(2.0,2.0,2.0,1.0);return;}
  float seed=aRoot.w,t=uFire.x,phase=seed*71.2;
  float size=0.32+0.68*sqrt(aHeat);
  float flick=sin(phase+t*5.4)+0.6*sin(phase*3.0+t*9.2);
  float h=(6.0+18.0*seed*seed)*size*(1.0+0.14*flick);
  float r=(2.2+2.3*seed)*size;
  vec2 lean=uFire.yz*0.048+vec2(sin(phase+2.7*t),cos(phase+3.7*t))*0.13;
  vec3 rel=aRoot.xyz-ENV_EYE;
  vec4 base=view*vec4(rel,1.0);
  vec3 rise=mat3(view)*vec3(lean.x,1.0,lean.y)*h;
  float span=length(rise.xy);
  vec2 axis=span>0.01?rise.xy/span:vec2(0.0,1.0);
  float y=position.y*(span+2.0*r)+0.5*span;
  float x=position.x*2.0*r;
  vec4 mv=base;
  mv.xy+=axis*y+vec2(axis.y,-axis.x)*x;
  mv.z+=rise.z*clamp(y/max(span,0.01),0.0,1.0);
  vQ=vec3(x,y,span)/r;
  vLook=vec3(seed,t*(0.76+0.38*seed),(1.0-hazeAmount(rel))*smoothstep(0.0,0.25,aHeat)
    *smoothstep(3.0,11.0,-base.z)*(0.70+0.14*ENV_SUN_ABOVE));
  gl_Position=projection*mv;
  if(vLook.z<0.002)gl_Position=vec4(2.0,2.0,2.0,1.0);
}`,
  fragment:`precision highp float;
uniform sampler2D tNoise;
varying vec3 vQ;varying vec3 vLook;
void main(){
  float seed=vLook.x,t=vLook.y;
  float z=clamp(vQ.y/max(0.7,vQ.z),0.0,1.0);
  vec2 uv=vec2(vQ.x*0.19,vQ.y*0.09-t*0.37)+vec2(seed*7.0,seed*3.7);
  vec4 n=texture2D(tNoise,uv);
  vec4 f=texture2D(tNoise,uv*1.9+vec2(0.1,t*0.17));
  float twist=(n.g-0.5)*1.9+(f.r-0.5)*0.66;
  float x=vQ.x+twist*(0.23+0.92*z);
  float d=length(vec2(x,max(0.0,max(-vQ.y,vQ.y-vQ.z))));
  float heat=1.0-d*1.37-z*0.99+(n.b+f.g-1.0)*0.64+(n.a-0.5)*0.36;
  // Ragged, cooler fuel at the foot. A soft fade where a tongue meets the slope.
  heat-=0.46*(1.0-smoothstep(-0.2,0.48,vQ.y+0.48*(f.b-0.5)));
  float edge=smoothstep(0.0,0.31,heat)*smoothstep(0.0,0.26,1.0-abs(vQ.x));
  vec3 c=mix(vec3(0.68,0.009,0.001),vec3(2.8,0.38,0.009),smoothstep(0.04,0.56,heat));
  c=mix(c,vec3(4.9,2.45,0.39),smoothstep(0.45,0.97,heat));
  float bed=smoothstep(-0.47,0.51,vQ.y+0.36*(n.a-0.5));
  c=mix(vec3(0.58,0.035,0.002),c,bed);
  gl_FragColor=vec4(c,edge*vLook.z*(0.36+0.64*bed));
}`,
});

function makeFlameMesh(parent,sites){
  const mesh=addMesh(PARTICLE_SHAPE,flameMat,parent,{name:'forestFlames',order:4});
  mesh.inMirror=false;mesh.alwaysSelectAsActiveMesh=true;
  mesh.forcedInstanceCount=sites.length;
  const roots=new Float32Array(4*sites.length),heat=new Float32Array(sites.length);
  for(let i=0;i<sites.length;i++){
    const s=sites[i];
    roots[4*i]=s.x;roots[4*i+1]=s.y+0.95;roots[4*i+2]=s.z;roots[4*i+3]=s.seed;
  }
  const buffer=new BABYLON.VertexBuffer(engine,heat,'aHeat',{updatable:true,stride:1,instanced:true,divisor:1});
  mesh.setVerticesBuffer(new BABYLON.VertexBuffer(engine,roots,'aRoot',{stride:4,instanced:true,divisor:1}));
  mesh.setVerticesBuffer(buffer);
  return {mesh,heat,buffer};
}
addWarmUpObject(makeFlameMesh(null,[{x:0,y:0,z:0,seed:0}]).mesh);

// A bed of hot ash on the same triangles as the drawn hillside. Cache the ground vertices' proximity to
// the live sites in one scalar attribute. It changes only with the fuel or a change of terrain detail.
const fireBedMat=envShader('fireBed',{
  blend:BABYLON.Constants.ALPHA_COMBINE,depthWrite:false,
  attributes:['position','uv','aFuel'],uniforms:['uBurnTime'],
  bind:effect=>effect.setFloat('uBurnTime',forestFireTime()),
  vertex:`precision highp float;
attribute vec3 position;attribute vec2 uv;attribute float aFuel;
uniform mat4 world;uniform mat4 viewProjection;
varying vec3 vRel;varying vec3 vBed;
void main(){
  vec4 rel=world*vec4(position,1.0);
  vRel=rel.xyz;vBed=vec3(uv,aFuel);
  gl_Position=viewProjection*rel;
}`,
  fragment:`precision highp float;
${FOG_GLSL}
uniform sampler2D tNoise;uniform float uBurnTime;
varying vec3 vRel;varying vec3 vBed;
void main(){
  vec4 n=texture2D(tNoise,vBed.xy*1.8);
  float d=length(vBed.xy-0.5)*2.0;
  float edge=1.0-smoothstep(0.58,0.98,d+0.28*(n.g-0.5));
  float coals=smoothstep(0.62,0.86,n.a+0.52*(n.g-0.5)+0.038*sin(4.0*uBurnTime+13.0*n.b));
  float hot=vBed.z*(0.04+0.34*n.b*n.b+1.5*coals);
  vec3 ash=vec3(0.018,0.012,0.009)*n.r*ENV_LIGHT;
  vec3 light=hot*vec3(1.0,0.052+0.10*coals,0.001);
  gl_FragColor=vec4(applyHaze(ash+light,vRel),edge);
}`,
});
function makeFireBed(mesh){
  const points=mesh.getVerticesData('position');
  const fuel=new Float32Array(points.length/3);
  const buffer=new BABYLON.VertexBuffer(engine,fuel,'aFuel',{updatable:true,stride:1});
  mesh.setVerticesBuffer(buffer);mesh.inMirror=false;
  return {mesh,points,fuel,buffer};
}
addWarmUpObject(makeFireBed(addMesh(Shape.plane(1,1),fireBedMat)).mesh);

function lightFireBed(f,visible,changed){
  if(f.groundDirty||visible!==f.bedVisible){
    f.groundDirty=false;f.bedVisible=visible;
    const step=visible?drawnGroundStepAt(f.x,f.z):0;
    if(step!==f.groundStep){
      if(f.bed)removeGroundMark(f.bed.mesh);
      const mesh=step>0?addGroundMark(f.x,f.z,1,0,23,23,fireBedMat,2.5):null;
      f.groundStep=step;f.bed=mesh?makeFireBed(mesh):null;
      changed=true;
    }
  }
  if(!changed||!f.bed)return;
  const {points,fuel,buffer}=f.bed;
  for(let i=0;i<fuel.length;i++){
    let heat=0;
    for(let j=0;j<f.sites.length;j++){
      const site=f.sites[j],dx=points[3*i]-site.x,dz=points[3*i+2]-site.z;
      heat=Math.max(heat,f.flames.heat[j]*(1-(dx*dx+dz*dz)/85));
    }
    fuel[i]=heat;
  }
  engine.updateDynamicVertexBuffer(buffer.getBuffer(),fuel,0);
}
function refreshFireBeds(rec){
  for(let i=0;i<fires.length;i++){
    const f=fires[i];
    if(Math.floor(f.x/CH.size)===rec.cx&&Math.floor(f.z/CH.size)===rec.cz)f.groundDirty=true;
  }
}
SIM.on('chunk:add',refreshFireBeds);
SIM.on('chunk:remove',refreshFireBeds);

function newFireEmitter(){
  return {smoke:0,coal:0,spark:0,rand:mulberry32(771)};
}
function createForestFire(f){
  f.sites=forestFireSites(f,WATER_DROP_CFG,terrainHeight,mulberry32(73));
  f.flames=makeFlameMesh(f.group,f.sites);
  f.emitter=newFireEmitter();
  f.bed=null;f.groundDirty=true;f.groundStep=0;
  f.group.onDisposeObservable.addOnce(()=>{if(f.bed)removeGroundMark(f.bed.mesh);});
}

// Jobs may end long before the task does. The scar is separate and survives the burning patch.
function disposeForestFire(f){
  if(!taskObjects.delete(f.group))return;
  const index=fires.indexOf(f);
  if(index>=0)fires.splice(index,1);
  const mark=MAP.marks.findIndex(m=>m.f===f);
  if(mark>=0)MAP.marks.splice(mark,1);
  removeNode(f.group);
}

function updateFireSites(f,current){
  const entries=burnScar.entries;
  const last=entries.length?entries[entries.length-1]:null;
  if(f.lastScar===last&&f.currentDrop===current)return;
  f.lastScar=last;f.currentDrop=current;
  forestFireFootprints(f.sites,burnScar.x===f.x&&burnScar.z===f.z?entries:[],current,WATER_DROP_CFG);
}

function showForestFire(f){
  const replay=dr.plan&&dr.opts.fire===f;
  const wet=replay?dr.fs.wetFlame:f.strength,dry=replay?dr.fs.dryFlame:f.strength;
  updateFireSites(f,replay?dr.plan.impact:null);
  const flames=f.flames;
  let changed=false,visible=false;
  for(let i=0;i<f.sites.length;i++){
    const k=Math.fround(forestFireHeat(f.sites[i],wet,dry));
    if(k!==flames.heat[i]){flames.heat[i]=k;changed=true;}
    if(k>0)visible=true;
  }
  if(changed)engine.updateDynamicVertexBuffer(flames.buffer.getBuffer(),flames.heat,0);
  flames.mesh.isVisible=visible;
  const k=f.shown!=null?f.shown:f.strength;
  f.glow.isVisible=visible;
  setOpacity(f.glow.material,k*(0.075+0.015*Math.sin(forestFireTime()*7)));
  lightFireBed(f,visible,changed);
}

// Sample only live fuel. An emitter belongs to the flight or to its replay, never both.
function emitForestFire(f,acc,dt,wet,dry,power,replay){
  if(power<=0)return;
  const rand=acc.rand,scale=0.45+0.55*power;
  const windX=fireWindX(),windZ=fireWindZ();
  // A weak fire smokes nearly as often, in smaller and fainter puffs: a thin thread, not a string of clouds.
  const count=forestFireCount(acc,'smoke',11*Math.sqrt(power),dt);
  const faint=0.55+0.45*power,sway=forestFireTime();
  const swayX=1.3*Math.sin(sway*0.31),swayZ=1.3*Math.cos(sway*0.23);
  const sparks=forestFireCount(acc,'spark',52*power,dt);
  const coals=forestFireCount(acc,'coal',66*power,dt);
  for(let i=0;i<count+sparks+coals;i++){
    let site=null;
    for(let j=0;j<16;j++){
      const s=f.sites[Math.floor(rand()*f.sites.length)];
      if(forestFireHeat(s,wet,dry)>0){site=s;break;}
    }
    if(!site)continue;
    const x=site.x,y=site.y,z=site.z;
    if(i>=count+sparks){
      embers.emit(x,y+0.8,z,0,0.18,0,7+rand()*5,2,1.3,0.64,0.042,0.001,0.6,0,0);
      continue;
    }
    if(i>=count){
      embers.emit(x,y+2,z,windX*0.42+rand()*3-1.5,9+rand()*11,windZ*0.42+rand()*3-1.5,
        1.05+rand()*0.65,0.18,1.3+rand()*1.5,3.9,1.1,0.08,0.95,-1,0.22);
      continue;
    }
    const loft=rand()<0.42+0.4*(1-power); // the weaker the fire, the more of its few puffs go up the column
    const life=loft?17+rand()*4:3+rand()*3;
    const shade=(0.054+rand()*0.09)*(loft?1:0.56);
    const width=(12+rand()*10)*scale;
    const end=width+(loft?66+rand()*48:13+rand()*16)*scale;
    smoke.emit(x,y+6*scale,z,windX+swayX+rand()*2.6-1.3,((loft?14:10)+rand()*6)*scale,windZ+swayZ+rand()*2.6-1.3,
      width,end,life,shade,shade*0.94,shade*0.89,(replay?0.62:0.92)*scale*faint,0,0.035,0.01+rand());
  }
}
function emitFireParticles(dt){
  for(let i=0;i<fires.length;i++){
    const f=fires[i];
    updateFireSites(f,null);
    emitForestFire(f,f.emitter,dt,f.strength,f.strength,f.strength,false);
  }
}
