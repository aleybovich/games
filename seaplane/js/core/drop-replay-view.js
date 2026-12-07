'use strict';
/* js/core/drop-replay-view.js: the water bomber's drop replay on screen (ARCHITECTURE 4.6, 4.23). When a drop lands
   the task (tasks/water-bomber.js) asks startDropReplay(): the flight pauses (sim.cinematic, cinematic.js) and this
   draws the drop again from its release, as planned by drop-replay-model.js: the falling water (the drop model's own
   path), the splash over the wet patch, the fire answering the verdict (steam, flames dying or burning on, smoke
   turning white, burnt ground), the ghost of the aircraft's pass, a line across the gap of a miss, and the verdict in
   the letterbox. It uses the game's own particle systems (spray, smoke, embers) and three materials compiled while
   loading (warmup.js), so nothing new is compiled in flight. The setting Drop replay: On / Off is here. */

const DROP_REPLAY_CFG=defaultDropReplayConfig();
const dropReplaySetting=SIM.ui.addSetting({id:'dropReplay',label:'Drop replay',default:'on',
  options:[{value:'on',label:'On'},{value:'off',label:'Off'}]});
function dropReplayOn(){return dropReplaySetting.get()!=='off';}

const DROP_REPLAY_LOOK={
  waterPerS:1300,    // particles of the falling water per drop second
  splashCount:420,   // particles of the splash, spread over the wet patch ...
  mistCount:70,      // ... and of the mist hanging over it
  flamePerS:360,     // tries per drop second at a flame from a point of the fire (it burns as strongly as that point)
  sparkPerS:45,      // sparks per drop second from a fire at full strength
  smokePerS:30,      // dark smoke per drop second from a fire at full strength ...
  prewarmS:14,       // ... its column built up over this long when the replay starts
  steamPerS:260,     // steam per drop second at the burst's peak, from the wet part
  charRadiusM:19,    // the burnt ground: a little wider than the fire
  decalLiftM:1.6,    // the burnt and wet ground are drawn this far above the terrain's own height (its mesh differs)
  whitenPerS:1.3,    // after a hit the smoke in the air turns white at this rate (1/s) ...
  thinPerS:0.3,      // ... and thins at this one
  whiteSmoke:[0.84,0.85,0.87],
  gapAfterS:0.35,    // a miss: the line across the gap shows this long after the impact
  baseGlow:[60,40],  // the fire's glow sprite, as task-helpers.js makes it (m)
};

/* ---- materials and textures, made and compiled at load ---- */
const replayGhostMat=new THREE.MeshBasicMaterial({color:lin(0xdff1ff),transparent:true,opacity:0.4,depthWrite:false});
function replayGroundTexture(blotches){
  const c=document.createElement('canvas');c.width=c.height=128;const k=c.getContext('2d');
  const g=k.createRadialGradient(64,64,0,64,64,64);
  g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(0.62,'rgba(255,255,255,0.88)');g.addColorStop(1,'rgba(255,255,255,0)');
  k.fillStyle=g;k.fillRect(0,0,128,128);
  if(blotches){ // burnt ground is patchy: lighter spots and a ragged edge
    const r=mulberry32(17);k.globalCompositeOperation='destination-out';
    for(let i=0;i<70;i++){const a=r()*Math.PI*2,d=Math.sqrt(r())*60,s=3+r()*9;k.fillStyle='rgba(0,0,0,'+(0.25+r()*0.5).toFixed(2)+')';
      k.beginPath();k.arc(64+Math.cos(a)*d,64+Math.sin(a)*d,s,0,Math.PI*2);k.fill();}
  }
  return new THREE.CanvasTexture(c);
}
const replayCharMat=new THREE.MeshBasicMaterial({map:replayGroundTexture(true),color:0x0d0a08,transparent:true,opacity:0,depthWrite:false});
const replayWetMat=new THREE.MeshBasicMaterial({map:replayGroundTexture(false),color:0x16232b,transparent:true,opacity:0,depthWrite:false});
addWarmUpMaterials([replayGhostMat,replayCharMat,replayWetMat]);

/* ---- the replay playing ---- */
const dr={
  opts:null,handle:null,plan:null,s:0,
  acc:{water:0,flame:0,spark:0,smoke:0,steam:0},
  fs:{wetFlame:0,dryFlame:0,darkSmoke:0,steam:0,char:0,wetGround:0},
  ghost:null,char:null,wet:null,gap:null,splashed:false,
  wetCells:[],
  water:{x:0,y:0,z:0,vx:0,vy:0,vz:0},ghostAt:{x:0,y:0,z:0,turn:0},offset:{x:0,z:0},
  q0:new THREE.Quaternion(),q1:new THREE.Quaternion(),
};
function replayGround(x,z){return Math.max(0,terrainHeight(x,z));}

/* o: { release, impact, verdict, fire (the task's fire), strengthBefore, plane: { pos, vel, q } at the release
   ([x, y, z] / [x, y, z, w] arrays), onEnd(reason) }. Returns false when no replay plays (the setting is Off, or the
   flight cannot pause now): the caller gives its feedback at once. */
function startDropReplay(o){
  if(!dropReplayOn()||!o||!o.plane)return false;
  const cfg=DROP_REPLAY_CFG;
  const handle=SIM.cinematic.play({
    durationS:Math.min(cfg.maxS,Math.max(cfg.minS,cfg.durationS)),label:'REPLAY',
    begin:beginDropReplay,update:updateDropReplay,camera:dropReplayCamera,end:endDropReplay,
  });
  if(!handle)return false;
  dr.opts=o;dr.handle=handle;
  return true;
}

function beginDropReplay(from){
  const o=dr.opts,f=o.fire;
  dr.plan=planDropReplay({
    release:o.release,impact:o.impact,verdict:o.verdict,fire:{x:f.x,y:f.y,z:f.z},strengthBefore:o.strengthBefore,
    aircraft:{relPos:o.plane.pos,relVel:o.plane.vel,pos:st.pos.toArray(),vel:st.vel.toArray()},from,
  },replayGround,DROP_REPLAY_CFG,WATER_DROP_CFG);
  dr.s=replaySceneTime(dr.plan.timeline,0);
  for(const k in dr.acc)dr.acc[k]=0;
  dr.splashed=false;
  dr.wetCells=dr.plan.cells.filter(c=>c.wet);
  dr.q0.fromArray(o.plane.q);dr.q1.copy(st.q);
  dr.ghost=buildReplayGhost();
  dr.char=addReplayDecal(f.x,f.z,1,0,DROP_REPLAY_LOOK.charRadiusM,DROP_REPLAY_LOOK.charRadiusM,replayCharMat);
  dr.wet=addReplayDecal(o.impact.x,o.impact.z,o.impact.trackX,o.impact.trackZ,WATER_DROP_CFG.footHalfLengthM,WATER_DROP_CFG.footHalfWidthM,replayWetMat);
  dr.gap=dr.plan.kind==='miss'?buildReplayGap(dr.handle.layer,Math.round(o.verdict.miss.distM)+' m'):null;
  prewarmReplaySmoke();
}

// The fire's smoke column as the replay draws it (lighter than the live one, so the fire shows under it), built up as
// if it had been rising for a while. The flight's own smoke is put back when the replay ends (cinematic.js).
function prewarmReplaySmoke(){
  const L=DROP_REPLAY_LOOK,cells=dr.plan.cells,step=0.25;
  smoke.clear();embers.clear();
  for(let t=0;t<L.prewarmS;t+=step){
    for(let n=replayCount('smoke',L.smokePerS*dr.plan.before,step);n>0;n--)emitReplaySmoke(cells[(Math.random()*cells.length)|0],0);
    smoke.update(step);
  }
}

// Every frame of the replay: the drop at its time, the fire as the verdict leaves it. Returns the drop seconds passed.
function updateDropReplay(clockS){
  const plan=dr.plan;if(!plan)return 0;
  const before=dr.s,s=replaySceneTime(plan.timeline,clockS),moved=Math.max(0,s-before);
  dr.s=s;
  const T=plan.impact.t;
  if(before<T&&s>0)emitReplayWater(Math.max(0,before),Math.min(s,T));
  if(!dr.splashed&&s>=T){dr.splashed=true;emitReplaySplash(plan.impact);dr.handle.caption(plan.caption.mark,plan.caption.text);}
  replayFireAt(plan.kind,s-T,plan.before,plan.after,DROP_REPLAY_CFG,dr.fs);
  showReplayFire(moved);
  placeReplayGhost(s);
  return moved;
}

function dropReplayCamera(clockS,out){
  if(!dr.plan)return false;
  replayCameraAt(dr.plan.camera,clockS,out);
  return true;
}

function endDropReplay(reason){
  const o=dr.opts,f=o&&o.fire;
  if(dr.ghost){scene.remove(dr.ghost);dr.ghost=null;} // its geometry is the aircraft's own: not disposed
  for(const k of ['char','wet']){const m=dr[k];if(m){scene.remove(m);m.geometry.dispose();dr[k]=null;}}
  dr.gap=null;
  if(f){delete f.shown;f.glow.scale.set(DROP_REPLAY_LOOK.baseGlow[0],DROP_REPLAY_LOOK.baseGlow[1],1);}
  dr.plan=null;dr.opts=null;dr.handle=null;
  if(o&&o.onEnd)o.onEnd(reason);
}

/* ---- the water ---- */

// A random point of the wet patch (scaled by `scale`), as an offset { x, z } from its middle (as the task draws it).
function replayPatchPoint(impact,scale){
  const r=Math.sqrt(Math.random())*scale,a=Math.random()*Math.PI*2;
  const along=Math.cos(a)*r*WATER_DROP_CFG.footHalfLengthM,cross=Math.sin(a)*r*WATER_DROP_CFG.footHalfWidthM;
  dr.offset.x=along*impact.trackX-cross*impact.trackZ;dr.offset.z=along*impact.trackZ+cross*impact.trackX;
  return dr.offset;
}

// The falling load between drop seconds t0 and t1: a cloud around the model's point, widening toward its wet patch.
function emitReplayWater(t0,t1){
  const plan=dr.plan,T=plan.impact.t;
  dr.acc.water+=(t1-t0)*DROP_REPLAY_LOOK.waterPerS;
  while(dr.acc.water>=1){
    dr.acc.water--;
    const t=t0+(t1-t0)*Math.random(),c=dropAt(plan.release,t,WATER_DROP_CFG,dr.water),grow=0.08+0.6*t/Math.max(T,0.1);
    const o=replayPatchPoint(plan.impact,grow);
    // a veil rather than a lump: smaller and lighter drops, trailing up behind the load as it falls
    spray.emit(c.x+o.x,c.y+(Math.random()-0.3)*22*grow,c.z+o.z,c.vx,c.vy,c.vz,2+grow*5,5+grow*10,0.75,
      0.9,0.95,1,0.6,WATER_DROP_CFG.gravityMs2,WATER_DROP_CFG.dragPerS);
  }
}

// The splash over the whole wet patch, at the point the drop was scored, and a mist hanging over it.
function emitReplaySplash(impact){
  const L=DROP_REPLAY_LOOK;
  for(let i=0;i<L.splashCount;i++){
    const o=replayPatchPoint(impact,1),x=impact.x+o.x,z=impact.z+o.z;
    spray.emit(x,replayGround(x,z)+0.5,z,(Math.random()-0.5)*6,3+Math.random()*11,(Math.random()-0.5)*6,4,15,1.8+Math.random()*1.6,0.93,0.96,1,0.75,9.8,0.5);
  }
  for(let i=0;i<L.mistCount;i++){
    const o=replayPatchPoint(impact,0.85),x=impact.x+o.x,z=impact.z+o.z;
    spray.emit(x,replayGround(x,z)+3,z,(Math.random()-0.5)*2,1+Math.random()*2.5,(Math.random()-0.5)*2,14,40,2.6+Math.random()*1.6,0.9,0.94,0.98,0.32,0,0.3);
  }
}

/* ---- the fire ---- */

// How many of `perS` things happen over `moved` drop seconds (the rest carried to the next frame).
function replayCount(key,perS,moved){
  dr.acc[key]+=perS*moved;
  const n=Math.floor(dr.acc[key]);
  dr.acc[key]-=n;
  return n;
}

function showReplayFire(moved){
  const plan=dr.plan,fs=dr.fs,f=dr.opts.fire,L=DROP_REPLAY_LOOK,cells=plan.cells;
  const cover=plan.kind==='miss'?0:plan.coverage;
  const flame=fs.wetFlame*cover+fs.dryFlame*(1-cover);
  f.shown=flame;
  const k=0.3+0.7*Math.min(1,flame);
  f.glow.scale.set(L.baseGlow[0]*k,L.baseGlow[1]*k,1);
  // flames: a point of the fire flares as strongly as its part burns
  for(let n=replayCount('flame',L.flamePerS,moved);n>0;n--){
    const c=cells[(Math.random()*cells.length)|0],strength=c.wet?fs.wetFlame:fs.dryFlame;
    if(Math.random()<strength)emitReplayFlame(c,strength);
  }
  for(let n=replayCount('spark',L.sparkPerS*flame,moved);n>0;n--)emitReplaySpark(cells[(Math.random()*cells.length)|0]);
  // smoke: dark from what burns; once the fire is out what is left of it turns white
  const white=plan.kind==='out'?replayStep(0,1.2,dr.s-plan.impact.t):0;
  for(let n=replayCount('smoke',L.smokePerS*fs.darkSmoke,moved);n>0;n--)emitReplaySmoke(cells[(Math.random()*cells.length)|0],white);
  if(dr.wetCells.length){
    for(let n=replayCount('steam',L.steamPerS*fs.steam*Math.max(0.35,cover),moved);n>0;n--)emitReplaySteam(dr.wetCells[(Math.random()*dr.wetCells.length)|0]);
  }
  if(plan.kind!=='miss'&&dr.s>plan.impact.t)clearReplaySmoke(plan.kind,cover,moved);
  if(dr.char)replayCharMat.opacity=0.85*fs.char*(plan.kind==='out'?1:Math.min(1,0.25+cover));
  if(dr.wet)replayWetMat.opacity=0.5*fs.wetGround;
}

// After a hit the smoke already in the air turns white and thins: all of it once the fire is out, partly otherwise.
// (The replay's own particles: the flight's are put back when it ends.)
function clearReplaySmoke(kind,cover,moved){
  const share=kind==='out'?1:Math.min(1,cover*1.5),k=(1-Math.exp(-moved*DROP_REPLAY_LOOK.whitenPerS))*share;
  const thin=Math.exp(-moved*DROP_REPLAY_LOOK.thinPerS*share),white=DROP_REPLAY_LOOK.whiteSmoke,col=smoke.col,a0=smoke.a0;
  for(let i=0;i<smoke.n;i++){
    const j=i*3;
    col[j]+=(white[0]-col[j])*k;col[j+1]+=(white[1]-col[j+1])*k;col[j+2]+=(white[2]-col[j+2])*k;
    a0[i]*=thin;
  }
}

function replayJitter(m){return (Math.random()-0.5)*2*m;}
function emitReplayFlame(c,strength){
  const x=c.x+replayJitter(1.5),z=c.z+replayJitter(1.5);
  embers.emit(x,replayGround(x,z)+0.6,z,replayJitter(0.8),2.5+Math.random()*4,replayJitter(0.8),
    1.6+3.4*strength,0.7,0.45+Math.random()*0.4,1.0,0.48+Math.random()*0.2,0.12,0.85,-2,0.8);
}
function emitReplaySpark(c){
  embers.emit(c.x,replayGround(c.x,c.z)+2,c.z,replayJitter(1.5),6+Math.random()*8,replayJitter(1.5),1.2,0.4,1.5+Math.random(),1.0,0.45,0.1,0.9,-1,0.2);
}
// Smoke rising from a point of the fire and drifting as the live fire's does (main.js, emitFireSmoke), but thinner
// and from higher up, whitened by `white`.
function emitReplaySmoke(c,white){
  const windy=windOnSmoke(),drift=SMOKE_DRIFT.stillAirMs;
  const x=c.x+replayJitter(4),z=c.z+replayJitter(4),v=lerp(0.2,0.84,white);
  smoke.emit(x,replayGround(x,z)+9,z,(windy?st.wind.x:drift[0])+replayJitter(SMOKE_DRIFT.spreadMs),5+Math.random()*4,(windy?st.wind.z:drift[1])+replayJitter(SMOKE_DRIFT.spreadMs),
    10,70,12+Math.random()*5,v,v*0.96,lerp(0.18,0.86,white),0.36,0,0.05);
}
// Steam: white, fast and wide, from the wet part of the fire.
function emitReplaySteam(c){
  const x=c.x+replayJitter(3),z=c.z+replayJitter(3);
  const windy=windOnSmoke();
  smoke.emit(x,replayGround(x,z)+1.5,z,(windy?st.wind.x:SMOKE_DRIFT.stillAirMs[0])+replayJitter(2),7+Math.random()*8,(windy?st.wind.z:SMOKE_DRIFT.stillAirMs[1])+replayJitter(2),
    7,30,2.4+Math.random()*1.8,0.93,0.94,0.96,0.7,-0.6,0.25);
}

/* ---- the burnt and the wet ground: a flat ellipse laid over the terrain ---- */

// An ellipse at (cx, cz), radius ra along (ax, az) and rc across it, following the ground; uv 0..1 across it.
function replayDecalGeometry(cx,cz,ax,az,ra,rc){
  const RINGS=8,SPOKES=32,pos=[],uv=[],index=[];
  pos.push(cx,replayGround(cx,cz)+DROP_REPLAY_LOOK.decalLiftM,cz);uv.push(0.5,0.5);
  for(let i=1;i<=RINGS;i++){
    const r=i/RINGS;
    for(let j=0;j<SPOKES;j++){
      const a=j/SPOKES*Math.PI*2,along=Math.cos(a)*r*ra,cross=Math.sin(a)*r*rc;
      const x=cx+along*ax-cross*az,z=cz+along*az+cross*ax;
      pos.push(x,replayGround(x,z)+DROP_REPLAY_LOOK.decalLiftM,z);uv.push(0.5+0.5*r*Math.cos(a),0.5+0.5*r*Math.sin(a));
    }
  }
  const at=(i,j)=>1+(i-1)*SPOKES+(j%SPOKES);
  for(let j=0;j<SPOKES;j++)index.push(0,at(1,j+1),at(1,j));
  for(let i=1;i<RINGS;i++)for(let j=0;j<SPOKES;j++){const a=at(i,j),b=at(i,j+1),c=at(i+1,j),d=at(i+1,j+1);index.push(a,b,d,a,d,c);}
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(index);
  return g;
}
function addReplayDecal(cx,cz,ax,az,ra,rc,mat){
  mat.opacity=0;
  const m=new THREE.Mesh(replayDecalGeometry(cx,cz,ax,az,ra,rc),mat);
  m.renderOrder=2;m.frustumCulled=false;
  scene.add(m);
  return m;
}

/* ---- the ghost of the aircraft's pass ---- */

// The aircraft's large parts drawn in one see-through material; the aircraft itself stays frozen where it is.
function buildReplayGhost(){
  const g=plane.root.clone();
  g.position.copy(plane.root.position);g.quaternion.copy(plane.root.quaternion);
  g.updateMatrixWorld(true);
  g.traverse(o=>{
    if(o.isMesh){
      if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere();
      const size=o.geometry.boundingSphere.radius*o.matrixWorld.getMaxScaleOnAxis();
      o.material=replayGhostMat;o.castShadow=false;o.receiveShadow=false;o.visible=size>0.45;
    }else if(o.isSprite||o.isLine||o.isPoints)o.visible=false;
  });
  g.visible=false;
  scene.add(g);
  return g;
}

function placeReplayGhost(s){
  const g=dr.ghost;if(!g)return;
  const plan=dr.plan,opacity=replayGhostOpacity(plan.ghost,s,DROP_REPLAY_CFG.leadS,DROP_REPLAY_CFG);
  g.visible=opacity>0.01;
  if(!g.visible)return;
  replayGhostMat.opacity=opacity;
  const p=replayGhostAt(plan.ghost,s,dr.ghostAt);
  g.position.set(p.x,p.y,p.z);
  g.quaternion.copy(dr.q0).slerp(dr.q1,p.turn);
}

/* ---- a miss: a line across the gap from the middle of the water to the fire, with its length ---- */

function buildReplayGap(layer,text){
  const NS='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(NS,'svg');svg.setAttribute('class','cine-gap');
  const line=document.createElementNS(NS,'line');svg.append(line);
  const ends=[document.createElementNS(NS,'circle'),document.createElementNS(NS,'circle')];
  ends.forEach(c=>{c.setAttribute('r','4');svg.append(c);});
  const label=document.createElement('div');label.className='cine-gap-l';label.textContent=text;
  layer.append(svg,label);
  svg.style.opacity='0';label.style.opacity='0';
  return {svg,line,ends,label,a:new THREE.Vector3(),b:new THREE.Vector3()};
}

// After every drawn frame: the line follows the scene on screen.
function placeReplayGap(){
  const gap=dr.gap,plan=dr.plan;if(!gap||!plan)return;
  const show=replayStep(0,0.4,dr.s-plan.impact.t-DROP_REPLAY_LOOK.gapAfterS);
  const imp=plan.impact,f=plan.fire;
  const a=gap.a.set(imp.x,replayGround(imp.x,imp.z)+3,imp.z).project(camera),b=gap.b.set(f.x,f.y+3,f.z).project(camera);
  const visible=show>0&&a.z<1&&b.z<1;
  gap.svg.style.opacity=gap.label.style.opacity=visible?show.toFixed(2):'0';
  if(!visible)return;
  const w=VIEW.w,h=VIEW.h,ax=(a.x+1)/2*w,ay=(1-a.y)/2*h,bx=(b.x+1)/2*w,by=(1-b.y)/2*h;
  gap.line.setAttribute('x1',ax.toFixed(1));gap.line.setAttribute('y1',ay.toFixed(1));
  gap.line.setAttribute('x2',bx.toFixed(1));gap.line.setAttribute('y2',by.toFixed(1));
  gap.ends[0].setAttribute('cx',ax.toFixed(1));gap.ends[0].setAttribute('cy',ay.toFixed(1));
  gap.ends[1].setAttribute('cx',bx.toFixed(1));gap.ends[1].setAttribute('cy',by.toFixed(1));
  gap.label.style.transform='translate('+((ax+bx)/2).toFixed(1)+'px,'+((ay+by)/2).toFixed(1)+'px) translate(-50%,-130%)';
}
SIM.on('render',placeReplayGap);
