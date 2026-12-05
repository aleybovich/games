'use strict';
/* js/core/tasks.js: Task registry and small formatting helpers shared by the built-in tasks. */
/* ------------------------------- tasks -------------------------------- */
const TASKS=[];
// Adds a task, or replaces the one with the same id. A new task is listed last, or right after the task named in
// def.after when there is one. The menu redraws its mission list on "tasks:changed".
function registerTask(def){
  if(!def||!def.id)return;
  const i=TASKS.findIndex(t=>t.id===def.id);
  const after=def.after?TASKS.findIndex(t=>t.id===def.after):-1;
  if(i>=0)TASKS[i]=def;else if(after>=0)TASKS.splice(after+1,0,def);else TASKS.push(def);
  SIM.emit('tasks:changed',{id:def.id});
}
const fmtTime=s=>{s=Math.max(0,Math.round(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
const fpm=v=>Math.round(v*196.85);
const distH=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const START={x:0,z:0,heading:0};
