'use strict';
/* js/core/waves.js: Swell model: wave height at a point, shared by physics and the water shader. */
/* ------------------------------- waves -------------------------------- */
const SWELLS=[[0.8,0.6,78,0.20],[-0.3,0.95,47,0.12],[0.95,-0.31,113,0.24],[0.5,0.86,31,0.06]].map(w=>{const l=Math.hypot(w[0],w[1]);const k=2*Math.PI/w[2];return [w[0]/l,w[1]/l,k,w[3]];});
// Height of the water surface (m) at world x,z and sim time t. The four swell trains are scaled together by
// sim.env.sea.swellScale; the water shader applies the same factor through its uSwellScale uniform.
function waveHeight(x,z,t){
  let h=0;
  for(let i=0;i<4;i++){const s=SWELLS[i];h+=s[3]*Math.sin(s[2]*(s[0]*x+s[1]*z)-Math.sqrt(9.81*s[2])*t+i*1.7);}
  return h*SIM.env.sea.swellScale;
}
