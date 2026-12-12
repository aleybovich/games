'use strict';
/* js/core/util.js: Shared helpers, saved settings and the top-level run state. */
/* =====================================================================
   FJORD FLOATPLANE — browser seaplane simulator
   ---------------------------------------------------------------------
   Extending with your own tasks:
     window.SeaplaneSim.registerTask({
       id: 'my-task', title: 'Mail Run', tag: 'Easy',
       brief: 'One line shown on the mission card.',
       start(ctx) { ... set up markers, return nothing },
       update(ctx, dt) { ... call ctx.objective(), ctx.complete(), ctx.fail() },
       end(ctx) { ... remove anything you added (ctx.track() objects are removed for you) }
     });
   ctx gives you: ctx.plane (live flight state, read-only), ctx.world helpers
   (heightAt, waveAt, findWater, findShoreWater, findLand, addBuoy, addDock,
   addRing, addFire), ctx.objective(title, text, progress0to1), ctx.target(vec3|null, label),
   ctx.action(label|null, onPress), ctx.toast(msg), ctx.complete(text, stats),
   ctx.fail(text, stats, headline), ctx.setThrottle(0..1), ctx.rand() (seeded per attempt),
   ctx.time (seconds since start). Full reference: docs/ARCHITECTURE.md 4.6.
   ===================================================================== */

// the public API object, created by js/api/create-sim.js before the core loads
const SIM=window.SeaplaneSim;

const D2R = Math.PI/180;
const $=id=>document.getElementById(id);
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=(e0,e1,x)=>{const t=clamp((x-e0)/(e1-e0),0,1);return t*t*(3-2*t);};
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const isTouch = (matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
function lsGet(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v);}catch(e){return d;}}
// keys of the game ("ff.") go through sim.store, so a reset that locks it (session.js) stops these writes too
function lsSet(k,v){if(k.indexOf('ff.')===0){SIM.store.set(k.slice(3),v);return;}try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}

const settings = {
  quality: lsGet('ff.q', isTouch?'low':'high'),
  control: lsGet('ff.ctl', isTouch?'tilt':'keys'),
  sound: lsGet('ff.snd', true),
};

let autopilot=null,coachCmd=null;
let mode='loading',running=false,activeTask=null,taskTime=0,selectedTask=lsGet('ff.task','school'),targetPos=null;
