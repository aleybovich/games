'use strict';
/* js/core/main.js: Main loop and boot. */
/* ------------------------------ main loop ----------------------------- */
function resize(){const w=innerWidth,h=innerHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.fov=w<h?72:60;camera.updateProjectionMatrix();
  if(csm)csm.updateFrustums();
  if(composer){composer.setSize(w,h);fxaa.material.uniforms.resolution.value.set(1/(w*PIXEL_RATIO),1/(h*PIXEL_RATIO));}
  if(reflRT)reflRT.setSize(Math.round(w*PIXEL_RATIO*0.5),Math.round(h*PIXEL_RATIO*0.5));
  const sc=renderer.domElement.height/(2*Math.tan(camera.fov*D2R/2));[spray,foam,smoke,embers].forEach(p=>p.mat.uniforms.uScale.value=sc);}
addEventListener('resize',resize);addEventListener('resize',()=>placeNav());
let last=performance.now(),acc=0;const FIXED=1/120;
function frame(now){
  requestAnimationFrame(frame);
  let dt=Math.min(0.1,(now-last)/1000);last=now;
  if(mode==='fly'){
    readInput(dt);acc+=dt;let n=0;
    while(acc>=FIXED&&n<16){physicsStep(FIXED);acc-=FIXED;n++;}
    if(n>=16)acc=0;
    taskTime+=dt;
    if(activeTask&&activeTask.update&&!st.crashed){try{activeTask.update(ctx,dt);}catch(e){console.error(e);}}
    for(const ev of events){if(ev.type==='crash'){const sp=Math.round(st.ias*1.944);setTimeout(()=>{if(mode==='fly'&&st.crashed)finishTask(false,ev.reason+'.',[['Airspeed at impact',sp+' kt']]);},1800);}}
    events=[];
  } else if(mode==='menu'||mode==='result'||mode==='loading'){
    // idle bobbing while the menu is up
    if(!running&&!st.crashed&&mode!=='result'){const tmpT=st.throttle;st.throttle=0;physicsStep(Math.min(dt,1/60));st.throttle=tmpT;}
  }
  if(mode==='result'&&st.crashed)physicsStep(dt);
  // aircraft visuals
  plane.root.position.copy(st.pos);plane.root.quaternion.copy(st.q);
  const propSpd=st.crashed?0:(st.rpm*95);plane.prop.rotation.z+=propSpd*dt*(1);
  const blur=clamp((st.rpm-0.3)/0.4,0,1);plane.disc.material.opacity=blur*0.9;plane.blades.forEach(b=>b.visible=blur<0.85);
  const fd=st.flapPos/2*32*D2R;plane.sFL.rotation.x=fd+ctrl.roll*12*D2R*0;plane.sFR.rotation.x=fd;
  plane.sAL.rotation.x=ctrl.roll*14*D2R;plane.sAR.rotation.x=-ctrl.roll*14*D2R;
  plane.elevP.rotation.x=-ctrl.pitch*20*D2R;plane.rudP.rotation.y=clamp(ctrl.yaw+(st.onWater?ctrl.roll*0.9:ctrl.roll*0.22),-1,1)*22*D2R;
  // world following
  if((chunkTick++%8)===0)updateChunks(st.pos);
  if(HM.dirty){HM.t+=dt;if(HM.t>0.25){HM.tex.needsUpdate=true;HM.dirty=false;HM.t=0;}}
  water.position.set(Math.round(st.pos.x/40)*40,0,Math.round(st.pos.z/40)*40);seaFloor.position.x=st.pos.x;seaFloor.position.z=st.pos.z;
  waterUniforms.uTime.value=st.time;U.uTime.value+=dt;
  for(const b of bobbers){const h=waveHeight(b.position.x,b.position.z,st.time);b.position.y=h-0.1;b.rotation.x=Math.sin(st.time*1.3+b.position.x)*0.08;b.rotation.z=Math.cos(st.time*1.1+b.position.z)*0.08;}
  for(const f of fires){if(f.strength>0.01&&Math.random()<f.strength*1.4){const r=()=>(Math.random()-0.5)*30;
      smoke.emit(f.x+r(),f.y+6,f.z+r(),2+Math.random()*2,5+Math.random()*4,1+Math.random()*2,14,90,13+Math.random()*6,0.18,0.17,0.16,0.55,0,0.05);
      if(Math.random()<0.6)embers.emit(f.x+r()*0.6,f.y+2,f.z+r()*0.6,(Math.random()-0.5)*3,6+Math.random()*8,(Math.random()-0.5)*3,1.2,0.4,1.5+Math.random(),1.0,0.45,0.1,0.9,-1,0.2);}
    f.glow.material.opacity=f.strength*(0.75+Math.random()*0.25);}
  spray.update(dt);foam.update(dt);smoke.update(dt);embers.update(dt);
  // strobes and beacon
  {const tt=U.uTime.value;const fl=(tt%1.3)<0.06||((tt%1.3)>0.16&&(tt%1.3)<0.2);plane.strobes.forEach(s=>{s.m.visible=fl;s.sp.scale.setScalar(fl?1.0:0.01);});
   const bc=Math.max(0,Math.sin(tt*5.5))**8;plane.beacon.sp.scale.setScalar(0.12+bc*0.6);plane.beacon.m.material.color.copy(plane.beacon.base).multiplyScalar(0.15+bc);}
  // aircraft shadow on open water
  {const h=Math.max(0,st.pos.y);const k=h/Math.max(0.15,SUN_DIR.y);const bx=st.pos.x-SUN_DIR.x*k,bz=st.pos.z-SUN_DIR.z*k;
   const overWater=terrainHeight(bx,bz)<-0.6;const agl=st.pos.y-2.2;
   blob.visible=overWater&&agl<140;if(blob.visible){blob.position.set(bx,waveHeight(bx,bz,st.time)+0.22,bz);blob.rotation.y=-st.heading*D2R;
     blob.material.opacity=0.55*(1-smooth(4,140,agl));blob.scale.setScalar(1+agl*0.006);}}
  updateCamera(dt);
  sky.position.copy(camera.position);
  camera.updateMatrixWorld();
  if(csm)csm.update();else{sun.position.copy(st.pos).addScaledVector(SUN_DIR,400);sun.target.position.copy(st.pos);}
  if(mode==='fly')updateHUD(dt);
  sfx.update();
  if(POST)renderReflection();
  renderer.shadowMap.needsUpdate=true;
  if(composer)composer.render(dt);else renderer.render(scene,camera);
}

/* ------------------------------- boot --------------------------------- */
window.SeaplaneSim={registerTask,tasks:TASKS,world:ctx.world,plane:planeView,startTask:id=>{startTask(id);mode='fly';$('menu').hidden=true;$('hud').hidden=false;}};
resize();resetPlane(START.x,START.z,START.heading);updateFlapsUI();
(function boot(){
  const t0=performance.now();
  const stepB=()=>{const r=updateChunks(st.pos);const done=r.total-r.missing;$('loadbar').style.width=(done/r.total*100)+'%';
    if(r.missing>0&&performance.now()-t0<60000){setTimeout(stepB,120);return;}
    HM.tex.needsUpdate=true;
    try{renderer.compile(scene,camera);}catch(e){}
    $('loading').hidden=true;openMenu(false);requestAnimationFrame(t=>{last=t;frame(t);});};
  stepB();
})();
