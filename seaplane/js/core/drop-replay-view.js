'use strict';
/* js/core/drop-replay-view.js: the water bomber's drop replay on screen (ARCHITECTURE 4.6, 4.23). When a drop lands
   the task (tasks/water-bomber.js) asks startDropReplay(): the flight pauses (sim.cinematic, cinematic.js) and this
   draws the drop again from its release, as planned by drop-replay-model.js: a dip to black and a cut to the aircraft
   flying the pass (a copy of it with its own materials; the aircraft itself is hidden meanwhile), the water leaving
   its belly and coming down (water-cloud-view.js), the fire answering the verdict (flames collapsing or burning on, a
   few embers, the dark smoke cut off, a puff of steam and a few smouldering wisps off the burnt ground), the burn scar
   (burn-scar-view.js), the wet ground, a line across the gap of a miss, the verdict in the letterbox, and a dip to
   black and a cut back to the pilot's view. It uses the game's own particle systems (spray, smoke,
   embers) and materials compiled while loading (warmup.js), so nothing new is compiled in flight. The setting
   Drop replay: On / Off is here. */

const DROP_REPLAY_CFG=defaultDropReplayConfig();
const dropReplaySetting=SIM.ui.addSetting({id:'dropReplay',label:'Drop replay',default:'on',
  options:[{value:'on',label:'On'},{value:'off',label:'Off'}]});
function dropReplayOn(){return dropReplaySetting.get()!=='off';}

const DROP_REPLAY_LOOK={
  flamePerS:360,     // tries per drop second at a flame from a point of the fire (it burns as strongly as that point)
  sparkPerS:45,      // sparks per drop second from a fire at full strength
  emberPerS:40,      // embers glowing on the ground per drop second where the flames have just died
  smokePerS:30,      // dark smoke per drop second from a fire at full strength ...
  prewarmS:14,       // ... its column built up over this long when the replay starts
  steamPerS:30,      // steam per drop second at its peak, from the wet part where it burned: a thin puff, not a wall
  smoulderPerS:9,    // thin wisps per drop second from the burnt ground once it is out
  fadePerS:1.6,      // after a hit the smoke already in the air greys and thins at this rate (1/s) ...
  thinPerS:2.2,      // ... and this one
  quenchPerS:9,      // the flames and sparks already up where the water lands die at this rate (1/s): out at once
  quenchReachM:4,    // (a partial hit: those within this of a wetted point)
  greySmoke:[0.24,0.24,0.25],
  gapAfterS:0.35,    // a miss: the line across the gap shows this long after the impact
  baseGlow:[60,40],  // the fire's glow sprite, as task-helpers.js makes it (m)
};

/* ---- the wet ground, made and compiled at load ---- */

// The wet ground: darker, in uneven damp patches, soft at its edge (the patch's alpha; its colour is the material's).
// A stain like the burnt ground (burn-scar-view.js).
function wetGroundTexture(){
  const S=128,c=document.createElement('canvas');c.width=c.height=S;const k=c.getContext('2d'),r=mulberry32(41);
  for(let i=0;i<220;i++){const a=r()*Math.PI*2,d=S*0.42*Math.sqrt(r()),x=S/2+Math.cos(a)*d,y=S/2+Math.sin(a)*d,rad=5+r()*10;
    const g=k.createRadialGradient(x,y,0,x,y,rad);g.addColorStop(0,'rgba(255,255,255,'+(0.3+r()*0.35).toFixed(2)+')');g.addColorStop(1,'rgba(255,255,255,0)');
    k.fillStyle=g;k.fillRect(x-rad,y-rad,rad*2,rad*2);}
  return new THREE.CanvasTexture(c);
}
const replayWetMat=stainMaterial(wetGroundTexture(),new THREE.Color(0.5,0.53,0.56));
addWarmUpMaterials([replayWetMat]);

/* ---- the replay playing ---- */
const dr={
  opts:null,handle:null,plan:null,s:0,clockS:0,
  acc:{flame:0,spark:0,ember:0,smoke:0,steam:0,smoulder:0},
  fs:{wetFlame:0,dryFlame:0,darkSmoke:0,steam:0,embers:0,smoulder:0,wetGround:0},
  cloud:null,pass:null,passProp:null,wet:null,gap:null,black:null,captioned:false,swapped:false,scarShown:false,
  wetCells:[],
  passAt:{x:0,y:0,z:0,turn:0},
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
    aircraft:{relPos:o.plane.pos,relVel:o.plane.vel,pos:st.pos.toArray(),vel:st.vel.toArray()},from,drift:replayDrift(),
  },replayGround,DROP_REPLAY_CFG,WATER_DROP_CFG);
  dr.s=replaySceneTime(dr.plan.timeline,0);dr.clockS=0;
  for(const k in dr.acc)dr.acc[k]=0;
  dr.captioned=false;dr.swapped=false;dr.scarShown=false;
  dr.wetCells=dr.plan.cells.filter(c=>c.wet);
  dr.cloud=createWaterCloud(o.release,o.impact);
  spray.airX=o.release.ax;spray.airZ=o.release.az; // the mist drifts with the air the water fell through (put back at the end)
  dr.q0.fromArray(o.plane.q);dr.q1.copy(st.q);
  dr.pass=buildReplayPlane();
  replayWetMat.opacity=0;
  dr.wet=addGroundMark(o.impact.x,o.impact.z,o.impact.trackX,o.impact.trackZ,WATER_DROP_CFG.footHalfLengthM,WATER_DROP_CFG.footHalfWidthM,replayWetMat,1);
  dr.gap=dr.plan.kind==='miss'?buildReplayGap(dr.handle.layer,Math.round(o.verdict.miss.distM)+' m'):null;
  dr.black=buildReplayBlack(dr.handle.layer); // last: over the line across a miss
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
  dr.s=s;dr.clockS=clockS;
  const T=plan.impact.t;
  drawWaterCloud(dr.cloud,before,s,replayGround);
  // the verdict once the flames it is about are out
  if(!dr.captioned&&s>=T+DROP_REPLAY_CFG.captionAfterS){dr.captioned=true;dr.handle.caption(plan.caption.mark,plan.caption.text);}
  replayFireAt(plan.kind,s-T,plan.before,plan.after,DROP_REPLAY_CFG,dr.fs);
  showReplayFire(moved);
  // the trees where the fire was put out stand burnt from a moment after the water lands (in the steam)
  if(!dr.scarShown&&s>=T+DROP_REPLAY_CFG.scarAfterS){dr.scarShown=true;showHeldBurnScar();}
  swapReplayWorld(clockS>=plan.planeShown.fromS&&clockS<plan.planeShown.toS);
  placeReplayPlane(s,moved);
  if(dr.black)dr.black.style.opacity=replayBlackAt(plan.timeline,clockS,DROP_REPLAY_CFG).toFixed(3);
  return moved;
}

function dropReplayCamera(clockS,out){
  if(!dr.plan)return false;
  replayCameraAt(dr.plan.camera,clockS,out);
  return true;
}

function endDropReplay(reason){
  const o=dr.opts,f=o&&o.fire;
  swapReplayWorld(false);
  showHeldBurnScar(); // skipped before the water landed: the scar the drop left all the same
  if(dr.pass){scene.remove(dr.pass);dr.pass=null;dr.passProp=null;} // its geometry and materials are the aircraft's own
  removeGroundMark(dr.wet);dr.wet=null;
  dr.gap=null;dr.black=null;dr.cloud=null;
  if(f){delete f.shown;f.glow.scale.set(DROP_REPLAY_LOOK.baseGlow[0],DROP_REPLAY_LOOK.baseGlow[1],1);}
  dr.plan=null;dr.opts=null;dr.handle=null;
  if(o&&o.onEnd)o.onEnd(reason);
}

/* The replay's world in or out (in: while the copy of the aircraft flies the pass; both changes happen at the cuts,
   in the black): the aircraft hidden and the copy shown, the ground under the fire scorched (it has been burning). */
function swapReplayWorld(on){
  if(on===dr.swapped)return;
  dr.swapped=on;
  plane.root.visible=!on;
  if(dr.pass)dr.pass.visible=on;
  if(dr.opts)showReplayBurntGround(dr.opts.fire,on);
}

// The screen's dip to black at the cuts: a black sheet over the scene, its opacity set every frame.
function buildReplayBlack(layer){
  const el=document.createElement('div');el.className='cine-black';el.style.opacity='0';
  layer.append(el);
  return el;
}

/* ---- the aircraft's pass ---- */

// A copy of the aircraft with its own materials (nothing new to compile), flown along the pass.
function buildReplayPlane(){
  const g=plane.root.clone();
  dr.passProp=plane.props.map(prop=>cloneCounterpart(plane.root,g,prop)).filter(Boolean);
  g.visible=false;
  scene.add(g);
  return g;
}
// The object in a copy (made by clone()) that is `obj` in the original.
function cloneCounterpart(root,copy,obj){
  const path=[];
  for(let o=obj;o&&o!==root;o=o.parent)path.unshift(o.parent.children.indexOf(o));
  let c=copy;
  for(const i of path)c=c&&c.children[i];
  return c||null;
}

function placeReplayPlane(s,moved){
  const g=dr.pass;if(!g||!g.visible)return;
  const p=replayGhostAt(dr.plan.ghost,s,dr.passAt);
  g.position.set(p.x,p.y,p.z);
  g.quaternion.copy(dr.q0).slerp(dr.q1,p.turn);
  if(dr.passProp)for(const prop of dr.passProp)prop.rotation.z+=st.rpm*95*moved;
}

/* ---- the fire ---- */

// How many of `perS` things happen over `moved` drop seconds (the rest carried to the next frame).
function replayCount(key,perS,moved){
  dr.acc[key]+=perS*moved;
  const n=Math.floor(dr.acc[key]);
  dr.acc[key]-=n;
  return n;
}
function replayCell(list){return list[(Math.random()*list.length)|0];}

function showReplayFire(moved){
  const plan=dr.plan,fs=dr.fs,f=dr.opts.fire,L=DROP_REPLAY_LOOK,cells=plan.cells;
  const cover=plan.kind==='miss'?0:plan.coverage;
  const flame=fs.wetFlame*cover+fs.dryFlame*(1-cover);
  f.shown=flame;
  const k=0.3+0.7*Math.min(1,flame);
  f.glow.scale.set(L.baseGlow[0]*k,L.baseGlow[1]*k,1);
  // flames: a point of the fire flares as strongly as its part burns
  for(let n=replayCount('flame',L.flamePerS,moved);n>0;n--){
    const c=replayCell(cells),strength=c.wet?fs.wetFlame:fs.dryFlame;
    if(Math.random()<strength)emitReplayFlame(c,strength);
  }
  for(let n=replayCount('spark',L.sparkPerS*flame,moved);n>0;n--)emitReplaySpark(replayCell(cells));
  // embers glowing on the ground where the flames have just died
  const outCells=plan.kind==='out'?cells:dr.wetCells;
  if(outCells.length)for(let n=replayCount('ember',L.emberPerS*fs.embers*Math.max(0.3,cover),moved);n>0;n--)emitReplayEmber(replayCell(outCells));
  // dark smoke from what burns: from the dry part only once the wet part is out
  for(let n=replayCount('smoke',L.smokePerS*fs.darkSmoke,moved);n>0;n--)emitReplaySmoke(plan.kind==='out'?replayCell(cells):replayDryCell(),0);
  if(dr.wetCells.length){
    for(let n=replayCount('steam',L.steamPerS*fs.steam*Math.max(0.3,cover),moved);n>0;n--)emitReplaySteam(replayCell(dr.wetCells));
    for(let n=replayCount('smoulder',L.smoulderPerS*fs.smoulder*Math.max(0.3,cover),moved);n>0;n--)emitReplaySmoulder(replayCell(dr.wetCells));
  }
  if(plan.kind!=='miss'&&dr.s>plan.impact.t){thinReplaySmoke(plan.kind,cover,moved);quenchReplayFlames(plan.kind,moved);}
  if(dr.wet)replayWetMat.opacity=fs.wetGround;
}
function replayDryCell(){
  const cells=dr.plan.cells;
  for(let k=0;k<8;k++){const c=replayCell(cells);if(!c.wet)return c;}
  return replayCell(cells);
}

// The water lands: the flames and sparks already up where it lands collapse at once rather than live out their time
// (the embers glowing after them are smaller, and left alone).
function quenchReplayFlames(kind,moved){
  const L=DROP_REPLAY_LOOK,k=Math.exp(-moved*L.quenchPerS),wet=dr.wetCells,r2=L.quenchReachM*L.quenchReachM;
  const pos=embers.pos,s0=embers.s0,a0=embers.a0;
  for(let i=0;i<embers.n;i++){
    if(s0[i]<1)continue;
    if(kind!=='out'){
      const x=pos[i*3],z=pos[i*3+2];let near=false;
      for(let c=0;c<wet.length&&!near;c++){const dx=x-wet[c].x,dz=z-wet[c].z;near=dx*dx+dz*dz<r2;}
      if(!near)continue;
    }
    a0[i]*=k;
  }
}

// After a hit the smoke already in the air is cut off from the fire: it greys and thins, all of it once the fire is
// out, partly otherwise. (The replay's own particles: the flight's are put back when it ends.)
function thinReplaySmoke(kind,cover,moved){
  const L=DROP_REPLAY_LOOK,share=kind==='out'?1:Math.min(1,cover*1.5),k=(1-Math.exp(-moved*L.fadePerS))*share;
  const thin=Math.exp(-moved*L.thinPerS*share),grey=L.greySmoke,col=smoke.col,a0=smoke.a0;
  for(let i=0;i<smoke.n;i++){
    const j=i*3;
    if(col[j]>0.6)continue; // steam and wisps are the replay's own: left as they are
    col[j]+=(grey[0]-col[j])*k;col[j+1]+=(grey[1]-col[j+1])*k;col[j+2]+=(grey[2]-col[j+2])*k;
    a0[i]*=thin;
  }
}

function replayJitter(m){return (Math.random()-0.5)*2*m;}
function emitReplayFlame(c,strength){
  const x=c.x+replayJitter(1.5),z=c.z+replayJitter(1.5);
  embers.emit(x,replayGround(x,z)+0.6,z,replayJitter(0.8),2.5+Math.random()*4,replayJitter(0.8),
    1.6+3.4*strength,0.7,0.45+Math.random()*0.4,1.0,0.48+Math.random()*0.2,0.12,0.85,-2,0.8);
}
// An ember glowing on the burnt ground: a small dim orange point that hardly rises and soon goes dark.
function emitReplayEmber(c){
  const x=c.x+replayJitter(2.5),z=c.z+replayJitter(2.5);
  embers.emit(x,replayGround(x,z)+0.3,z,replayJitter(0.3),0.3+Math.random()*0.6,replayJitter(0.3),
    0.35+Math.random()*0.3,0.2,0.6+Math.random()*0.8,1.0,0.35+Math.random()*0.15,0.06,0.8,-0.2,0.5);
}
function emitReplaySpark(c){
  embers.emit(c.x,replayGround(c.x,c.z)+2,c.z,replayJitter(1.5),6+Math.random()*8,replayJitter(1.5),1.2,0.4,1.5+Math.random(),1.0,0.45,0.1,0.9,-1,0.2);
}
function replayDrift(){
  const windy=windOnSmoke(),d=SMOKE_DRIFT.stillAirMs;
  return windy?[st.wind.x,st.wind.z]:d;
}
// Smoke rising from a point of the fire and drifting as the live fire's does (main.js, emitFireSmoke), but thinner
// (narrower and fainter, so the fire and the water show through) and from higher up.
function emitReplaySmoke(c,white){
  const drift=replayDrift(),x=c.x+replayJitter(4),z=c.z+replayJitter(4),v=lerp(0.15+0.1*Math.random(),0.5,white);
  smoke.emit(x,replayGround(x,z)+8,z,drift[0]+replayJitter(SMOKE_DRIFT.spreadMs),5+Math.random()*4,drift[1]+replayJitter(SMOKE_DRIFT.spreadMs),
    6,38+Math.random()*12,12+Math.random()*5,v,v*0.94,v*0.88,0.26,0,0.05);
}
// Steam off the wet part where it burned: thin, white, quick to rise, spread and vanish.
function emitReplaySteam(c){
  const drift=replayDrift(),x=c.x+replayJitter(3),z=c.z+replayJitter(3);
  smoke.emit(x,replayGround(x,z)+1,z,drift[0]*0.5+replayJitter(1.5),3+Math.random()*4,drift[1]*0.5+replayJitter(1.5),
    3,12+Math.random()*5,1.4+Math.random()*1.2,0.8,0.81,0.83,0.07,-0.8,0.6);
}
// A thin wisp of grey smoke from the burnt ground, still smouldering after the flames are out.
function emitReplaySmoulder(c){
  const drift=replayDrift(),x=c.x+replayJitter(5),z=c.z+replayJitter(5);
  smoke.emit(x,replayGround(x,z)+0.5,z,drift[0]*0.4+replayJitter(0.4),1.5+Math.random()*1.5,drift[1]*0.4+replayJitter(0.4),
    1.2,6+Math.random()*4,2.8+Math.random()*1.5,0.62,0.62,0.63,0.28,-0.2,0.3);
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
  const show=replayStep(0,0.4,dr.s-plan.impact.t-DROP_REPLAY_LOOK.gapAfterS)*(dr.clockS<plan.timeline.outAtS?1:0);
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
