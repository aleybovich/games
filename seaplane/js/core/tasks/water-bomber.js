'use strict';
/* js/core/tasks/water-bomber.js: Built-in task: water bomber (scoop and drop on a fire). */
registerTask({id:'fire',title:'Water bomber',tag:'Hard',brief:'Scoop water from the lake on the step, then drop it on a spot fire.',
  start(ctx){const r=ctx.rand;let L=null;for(let k=0;k<5&&!L;k++)L=ctx.world.findLand(START.x,START.z,1800+k*500,3800+k*700,25,240,r);
    if(!L)L=new THREE.Vector3(1800,terrainHeight(1800,-2000),-2000);
    this.fire=ctx.world.addFire(L.x,L.z);this.tank=0;this.drops=0;this.phase='scoop';this.dropT=0;this.t0=null;},
  update(ctx,dt){const p=ctx.plane;if(this.t0==null&&p.airTime>0.5)this.t0=ctx.time;
    const f=this.fire;const d=distH(p.pos,f);const agl=p.pos.y-Math.max(0,f.y);
    if(this.phase==='scoop'){
      if(p.onWater&&p.groundSpeed>21){this.tank=Math.min(1,this.tank+dt/7);
        if(Math.random()<0.7)spray.emit(p.pos.x,0.2,p.pos.z,(Math.random()-0.5)*3,2+Math.random()*2,(Math.random()-0.5)*3,0.6,2.5,0.8,0.95,0.97,1,0.5,9.8,1);}
      if(this.tank>=1){this.phase='fly';ctx.toast('Tank full — 600 L aboard');}
      ctx.objective('Water bomber · scoop','Skim the water on the step above 41 kt to fill the tank. Don’t stop.',this.tank);
      ctx.target(f.group.position,'Fire');ctx.action(null);
    } else {
      const inRange=d<220&&agl<220&&!p.onWater;
      ctx.objective('Water bomber · drop',d>600?'Fly to the smoke.':inRange?'Release now!':'Get low and slow over the fire: under 700 ft above it, within 200 m.',null);
      ctx.target(f.group.position,'Fire');
      ctx.action('DROP',()=>{this.phase='scoop';this.tank=0;this.drops++;
        const v=p.vel;for(let i=0;i<260;i++)spray.emit(p.pos.x+(Math.random()-0.5)*3,p.pos.y-1.5,p.pos.z+(Math.random()-0.5)*3,v.x*0.85+(Math.random()-0.5)*5,v.y-2-Math.random()*4,v.z*0.85+(Math.random()-0.5)*5,1.5,8,3.5,0.93,0.96,1,0.55,9.8,0.35);
        // predict impact point
        const tFall=Math.sqrt(2*Math.max(5,agl)/9.8);const ix=p.pos.x+v.x*tFall*0.75,iz=p.pos.z+v.z*tFall*0.75;const miss=Math.hypot(ix-f.x,iz-f.z);
        setTimeout(()=>{if(!activeTask)return;
          if(miss<110){f.strength=0;ctx.complete('Direct hit. The spot fire is out.',[['Miss distance',Math.round(miss)+' m'],['Drops',String(this.drops)],['Time',fmtTime(ctx.time-(this.t0||0))]]);}
          else {f.strength=Math.max(0.35,f.strength-0.2);ctx.toast('Missed by '+Math.round(miss)+' m — scoop again');}},Math.min(4000,tFall*1000));
        ctx.action(null);});
    }
    f.strength=Math.max(f.strength,0);
  },end(ctx){ctx.action(null);}});
