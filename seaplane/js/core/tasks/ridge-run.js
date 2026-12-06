'use strict';
/* js/core/tasks/ridge-run.js: Built-in task: ridge run (ring course). */
registerTask({id:'rings',title:'Ridge run',tag:'Medium',brief:'Thread a course of marker rings along the coastline as fast as you can.',
  start(ctx){const r=ctx.rand;this.rings=[];let pos=new THREE.Vector3(START.x,0,START.z);let hdg=START.heading;let alt=110;
    const fwd=new THREE.Vector3(Math.sin(hdg),0,-Math.cos(hdg));pos.addScaledVector(fwd,1300);
    for(let i=0;i<9;i++){
      let best=null;
      for(let tries=0;tries<12;tries++){const h2=hdg+(r()-0.5)*1.1;const d=new THREE.Vector3(Math.sin(h2),0,-Math.cos(h2));const p2=i===0?pos.clone():pos.clone().addScaledVector(d,520+r()*260);
        let mx=0;for(let k=0;k<=10;k++){const q=pos.clone().lerp(p2,k/10);mx=Math.max(mx,terrainHeight(q.x,q.z));}
        const score=Math.abs(mx-60);if(!best||score<best.score)best={p2,h2,mx,score};}
      hdg=best.h2;pos=best.p2;alt=clamp(Math.max(alt+(r()-0.4)*60,Math.max(best.mx,0)+75),70,560);
      const c=new THREE.Vector3(pos.x,alt,pos.z);this.rings.push({c,dir:new THREE.Vector3(Math.sin(hdg),0,-Math.cos(hdg)),obj:null,prevSide:null});}
    // smooth directions to point toward the next ring
    this.rings.forEach((g,i)=>{const nx=this.rings[i+1];if(nx){g.dir.copy(nx.c).sub(g.c);g.dir.y*=0.3;g.dir.normalize();}else if(i>0){g.dir.copy(g.c).sub(this.rings[i-1].c).setY(0).normalize();}
      g.obj=ctx.world.addRing(g.c,g.dir,22);});
    this.i=0;this.t0=null;},
  update(ctx){const p=ctx.plane;if(this.t0==null&&p.airTime>0.5)this.t0=ctx.time;
    const g=this.rings[this.i];
    this.rings.forEach((r,k)=>{r.obj.children[0].material.emissiveIntensity=k===this.i?(1.2+Math.sin(ctx.time*6)*0.4):k<this.i?0:0.25;r.obj.visible=k>=this.i;});
    this.judgeRings(ctx,g,this.rings[this.i+1]||null);
    if(this.i>=this.rings.length){const tt=ctx.time-(this.t0||0);const best=lsGet('ff.best.rings',null);const nb=!best||tt<best;if(nb)lsSet('ff.best.rings',tt);
      ctx.complete(nb?'New best time over the ridge course.':'Course complete.',[['Time',fmtTime(tt)],['Best',fmtTime(nb?tt:best)]]);return;}
    ctx.objective('Ridge run · ring '+(this.i+1)+'/'+this.rings.length,this.i===0&&p.onWater?'Take off and fly through the glowing rings in order.':'Fly through the bright ring. '+(this.t0!=null?fmtTime(ctx.time-this.t0):''),this.i/this.rings.length);
    ctx.target(this.rings[this.i].c,'Ring '+(this.i+1));},
  // Through the ring: a green tick and a chime, on to the next. Its plane crossed outside it, or the next ring
  // flown through first: a red cross and a buzz, and the ring is still to do (ring-model.js, sim.ui.flash).
  judgeRings(ctx,ring,next){
    const verdict=ringCourseStep(ring,next,ctx.plane.pos,RING_CFG);
    if(!verdict)return;
    if(verdict==='pass'){this.i++;SIM.ui.flash('ok');ctx.toast('Ring '+this.i+' of '+this.rings.length);return;}
    SIM.ui.flash('miss');
    ctx.toast((verdict==='skip'?'Skipped ring ':'Missed ring ')+(this.i+1)+': turn back for it');}});
const RING_CFG=defaultRingConfig();
