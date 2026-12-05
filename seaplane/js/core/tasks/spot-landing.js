'use strict';
/* js/core/tasks/spot-landing.js: Built-in task: spot landing (buoy lane). */
registerTask({id:'precision',title:'Spot landing',tag:'Hard',brief:'Land inside a 300 m buoy lane, gently, on the first try.',
  start(ctx){const r=ctx.rand;let c=null;for(let k=0;k<6&&!c;k++)c=ctx.world.findWater(START.x,START.z,900+k*300,2000+k*400,220,r);
    if(!c)c=new THREE.Vector3(0,0,-1400);
    let ang=r()*Math.PI*2;for(let k=0;k<24;k++){const a=ang+k*0.26;let ok=true;for(let d=-260;d<=260;d+=40){if(terrainHeight(c.x+Math.sin(a)*d,c.z-Math.cos(a)*d)>-1.5){ok=false;break;}}if(ok){ang=a;break;}}
    this.c=c;this.dir=new THREE.Vector3(Math.sin(ang),0,-Math.cos(ang));this.side=new THREE.Vector3(Math.cos(ang),0,Math.sin(ang));
    for(let i=0;i<7;i++){const t=-150+i*50;[-1,1].forEach(sd=>{const q=c.clone().addScaledVector(this.dir,t).addScaledVector(this.side,sd*25);ctx.world.addBuoy(q.x,q.z,i===0?'yellow':'red',1.3);});}
    this.tries=0;this.lastSeen=null;this.approach=c.clone().addScaledVector(this.dir,-150);},
  update(ctx){const p=ctx.plane;const lt=p.lastTouch;
    if(lt&&lt!==this.lastSeen&&lt.time>0){this.lastSeen=lt;this.tries++;
      const rel=new THREE.Vector3(lt.x-this.c.x,0,lt.z-this.c.z);const along=rel.dot(this.dir),off=rel.dot(this.side);
      if(Math.abs(along)<150&&Math.abs(off)<25){
        if(lt.vs>-2.0){const score=Math.round(100-Math.abs(off)*1.2-Math.max(0,-lt.vs-0.5)*25-Math.abs(along)*0.08);
          ctx.complete('Inside the lane and on the numbers.',[['Score',String(clamp(score,0,100))],['Sink rate',fpm(lt.vs)+' fpm'],['Off centre',Math.abs(off).toFixed(1)+' m'],['Attempts',String(this.tries)]]);return;}
        ctx.toast('In the lane but too firm: '+fpm(lt.vs)+' fpm. Go around.');
      } else ctx.toast('Outside the lane. Go around and try again.');}
    const msg=p.onWater&&p.airTime===0&&!lt?'Take off, fly a circuit, then land between the buoys from the yellow end.':!p.onWater?'Approach over the yellow buoys. Touch down softer than 400 fpm.':'Take off again and set up another approach.';
    ctx.objective('Spot landing',msg,null);ctx.target(p.onWater?this.c:this.approach,p.onWater?'Spot':'Approach');}});
