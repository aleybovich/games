'use strict';
/* js/core/ice-shader.js: how glacier ice looks, as GLSL shared by the two materials that draw it: the terrain's own
   (js/core/terrain-material.js: the ice is a layer on a chunk's ground, js/core/ice-field-model.js) and the fine
   model's of the snout and the loose ice (js/core/landmark-shaders.js). The same function with the same inputs, so
   the two meet without a line.

   The detail is library materials (docs/ASSETS.md: scanned snow and gravel, an authored ice), read from the four
   channels of TT.glacier: r fractured ice (bright fracture lines between dark facets), g snow and old ice from
   the air (clean and dirty patches, a granular crust), b moraine gravel, a the height of the ice's shards.
   Brightness only: the colour is given here.

   Per vertex: ice (x how much ice lies here, 0 none .. 1; y old snow on it, 0..1; z how broken it is, 0..1: the
   crevasses drawn here, across the flow, open as it grows; w rubble on it, 0..1) and flow (x metres up the flow
   line, y metres off it; z how shut in the point is, 0 open .. 1 the bottom of a real crevasse of the fine model;
   w how fresh the face is: 0 the weathered white top .. 1 newly broken blue ice). */
const ICE_GLSL=`
uniform sampler2D tGlacier;
#ifdef ICE_TRIPLANAR
vec4 iceTex(vec3 P,vec3 W,float s){return texture2D(tGlacier,P.zy*s)*W.x+texture2D(tGlacier,P.xz*s)*W.y+texture2D(tGlacier,P.xy*s)*W.z;}
#else
vec4 iceTex(vec3 P,vec3 W,float s){return texture2D(tGlacier,P.xz*s);}
#endif
// A crevasse across the flow every period metres of it (cs: metres up the flow line, bowed and wandering; a: off
// it): how deep in one the point is, 0..1. Each is open only along parts of its length, wider in its middle.
float iceCrevasse(float cs,float a,float period){
  float k=cs/period,f=abs(fract(k)-0.5)*period;
  float gate=texture2D(tNoise,vec2(a*0.009,floor(k)*0.173+0.31)).b;
  float wide=mix(0.4,1.7,smoothstep(0.44,0.8,gate));
  return (1.0-smoothstep(wide*0.35,wide,f))*smoothstep(0.42,0.5,gate);
}
// what iceLook works out: albedo, height (m, for the bump), how shut in (0..1), how much blue shows in shade (0..1),
// roughness
vec3 iceAlb;float iceHgt,iceCav,iceBlue,iceRough;
void iceLook(vec3 P,vec3 N,vec4 ice,vec4 flow){
  vec3 W=pow(abs(N),vec3(4.0));W/=dot(W,vec3(1.0));
  float firn=ice.y,broken=ice.z,fresh=flow.w;
  vec4 big=texture2D(tGlacier,P.xz*0.0093+0.13);  // 108 m: clean and dirty patches
  vec4 mid=iceTex(P,W,0.039);                     // 26 m
  vec4 fine=iceTex(P,W,0.171);                    // 6 m
  vec4 nz=texture2D(tNoise,P.xz*0.0041+0.27);
  // the weathered top: a white granular crust, greyer in patches where melt has gathered dirt
  float crust=mid.g*0.5+fine.g*0.5;
  vec3 top=mix(vec3(0.38,0.41,0.44),vec3(0.80,0.82,0.84),crust);
  float dirty=(1.0-smoothstep(0.3,0.62,big.g*0.7+nz.r*0.3))*(1.0-firn);
  top*=mix(1.0,0.7,dirty);
  // dirt drawn out into bands along the flow, more toward the margins
  float band=smoothstep(0.56,0.74,texture2D(tNoise,vec2(flow.y*0.021,flow.x*0.0013)).r)*(1.0-firn);
  top=mix(top,vec3(0.25,0.25,0.245)*(0.6+0.8*fine.b),band*(0.2+0.6*ice.w));
  top=mix(top,vec3(0.85,0.87,0.89)*(0.9+0.1*fine.g),firn*0.85);
  // crevasses across the flow: two sets, the closer one only where the ice is most broken; their lines wander and
  // their edges are ragged
  float cs=flow.x+flow.y*flow.y*0.0035+(nz.g-0.5)*46.0+(nz.a-0.5)*14.0+(mid.g-0.5)*2.5;
  float slot=max(iceCrevasse(cs,flow.y,17.0)*smoothstep(0.1,0.4,broken),iceCrevasse(cs+5.3,flow.y*1.3+40.0,7.5)*smoothstep(0.45,0.85,broken));
  // fresh faces: dense ice, pale turquoise where it broke lately, whiter where it has weathered (in streaks down
  // a face), its shards catching the light
  float veins=fine.r,shards=mid.a*0.5+fine.a*0.5;
  float streak=texture2D(tNoise,vec2(flow.y*0.047+P.x*0.013,P.y*0.011)).g;
  vec3 blueIce=mix(vec3(0.46,0.66,0.73),vec3(0.84,0.90,0.92),0.2+0.6*(veins*0.5+shards*0.5));
  float fr=clamp(fresh*(0.35+1.3*streak),0.0,1.0);
#ifdef ICE_TRIPLANAR
  // what faces the sky is frosted white; the sides of a block show its ice
  float steep=smoothstep(0.25,0.7,1.0-N.y);
  fr=clamp(fr*mix(0.2,1.0,steep)+steep*0.3*(1.0-firn)*(0.4+0.6*streak),0.0,1.0);
  // (a broken face is smooth: none of the top's granular crust on it)
  top=mix(top,vec3(0.66,0.71,0.74)*(0.92+0.16*crust),steep*0.8);
#else
  float steep=0.0;
#endif
  float deep=max(flow.z,slot);
  vec3 alb=mix(top,blueIce,fr);
  // in a crack: what little light comes back has gone through ice
  alb=mix(alb,vec3(0.13,0.31,0.42),deep*(0.4+0.4*deep));
  // rubble on the thin ice of the margins
  float gravel=mid.b*0.45+fine.b*0.55;
  float deb=smoothstep(0.38,0.62,ice.w*1.15+(big.b-0.5)*0.5+(nz.a-0.5)*0.3-0.2)*(1.0-deep);
  alb=mix(alb,mix(vec3(0.09,0.085,0.08),vec3(0.42,0.40,0.37),gravel),deb);
  iceAlb=alb;
  iceHgt=mix(crust*0.5*(1.0-0.6*firn)*(1.0-0.75*steep)+shards*fr*0.5,gravel*0.5,deb)-slot*3.0;
  iceCav=clamp(max(flow.z,slot*0.8),0.0,1.0);
  iceBlue=clamp(max(max(fr*0.7,steep*0.6),deep),0.0,1.0)*(1.0-deb);
  iceRough=mix(mix(0.62,0.9,max(firn,deb)),0.45,fr*(1.0-deb));
}
`;
// After the lights: little sun and sky reach into a crack; what light does come out of deep ice has lost its red.
// cs: the cloud shadow, m: how much of the fragment is ice (0..1).
const ICE_LIGHT_GLSL=`
{float lit=1.0-0.9*iceCav*iceM;
 reflectedLight.directDiffuse*=lit;reflectedLight.directSpecular*=lit;
 reflectedLight.indirectDiffuse*=1.0-0.55*iceCav*iceM;reflectedLight.indirectSpecular*=1.0-0.8*iceCav*iceM;
 vec3 toSun=normalize((viewMatrix*vec4(ENV_SUN_DIR,0.0)).xyz);
 float shade=1.0-smoothstep(-0.15,0.35,dot(normal,toSun))*cs*ENV_SUN_ABOVE;
 float blue=clamp(iceBlue*(0.45+0.55*shade)+iceCav*0.5,0.0,1.0)*iceM;
 reflectedLight.indirectDiffuse*=mix(vec3(1.0),vec3(0.50,0.84,1.0),blue);
 reflectedLight.indirectDiffuse+=vec3(0.006,0.05,0.085)*blue*ENV_LIGHT;}
`;
