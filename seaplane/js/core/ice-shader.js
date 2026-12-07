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
   crevasses drawn here, across the flow, open as it grows; w rubble or dirt on it, 0..1) and flow (x metres up the
   flow line, y metres off it; z how shut in the point is, 0 open .. 1 the bottom of a real crevasse or a deep
   hollow of the fine model; w where ice broke off lately, 0..1). The fine model's steep faces also read
   TT.rockPhoto (the cliff's joints and the rugged rock's height) for their breaks.

   Colour is not painted on: ice is white to grey-white. The turquoise of dense ice shows only where a point is
   shut in, under an overhang or newly broken, and (ICE_LIGHT_GLSL) on what faces away from the sun. */
const ICE_GLSL=`
uniform sampler2D tGlacier;
#ifdef ICE_TRIPLANAR
uniform sampler2D tRockPhoto;
vec4 iceTex(vec3 P,vec3 W,float s){return texture2D(tGlacier,P.zy*s)*W.x+texture2D(tGlacier,P.xz*s)*W.y+texture2D(tGlacier,P.xy*s)*W.z;}
vec4 iceRock(vec3 P,vec3 W,float s){return texture2D(tRockPhoto,P.zy*s)*W.x+texture2D(tRockPhoto,P.xz*s)*W.y+texture2D(tRockPhoto,P.xy*s)*W.z;}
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
// (iceNear: set before the call, 1 close to the eye .. 0 far off: the finest breaks only show close by)
vec3 iceAlb;float iceHgt,iceCav,iceBlue,iceRough,iceNear=1.0;
void iceLook(vec3 P,vec3 N,vec4 ice,vec4 flow){
  vec3 W=pow(abs(N),vec3(4.0));W/=dot(W,vec3(1.0));
  float firn=ice.y,broken=ice.z,fresh=flow.w;
  vec4 big=texture2D(tGlacier,P.xz*0.0093+0.13);  // 108 m: clean and dirty patches
  vec4 mid=iceTex(P,W,0.039);                     // 26 m
  vec4 fine=iceTex(P,W,0.171);                    // 6 m
  vec4 nz=texture2D(tNoise,P.xz*0.0041+0.27);
  // the weathered top: a white granular crust, greyer in patches where melt has gathered dirt (patches, no lines)
  float crust=mid.g*0.5+fine.g*0.5;
  vec3 top=mix(vec3(0.42,0.45,0.47),vec3(0.82,0.84,0.85),crust);
  float dirty=(1.0-smoothstep(0.3,0.62,big.g*0.7+nz.r*0.3))*(1.0-firn);
  top*=mix(1.0,0.72,dirty);
  top=mix(top,vec3(0.85,0.87,0.89)*(0.9+0.1*fine.g),firn*0.85);
  // crevasses across the flow, where the fine model does not cut them: two sets, the closer one only where the
  // ice is most broken; their lines wander. Not painted: a hollow that the light does not reach (iceCav) and a dip
  // for the bump
  float cs=flow.x+flow.y*flow.y*0.0035+(nz.g-0.5)*46.0+(nz.a-0.5)*14.0+(mid.g-0.5)*2.5;
  float slot=max(iceCrevasse(cs,flow.y,17.0)*smoothstep(0.1,0.4,broken),iceCrevasse(cs+5.3,flow.y*1.3+40.0,7.5)*smoothstep(0.45,0.85,broken));
  float cav=max(flow.z,slot*0.85);
  vec3 alb=top;
  float steep=0.0,blue=cav,fracture=0.5,relief=0.0;
#ifdef ICE_TRIPLANAR
  // the fine model's steep sides: broken faces. White where the weather has frosted them, grey in their joints:
  // the cliff's and the rugged rock's own breaks (docs/ASSETS.md) stand in for the ice's
  steep=smoothstep(0.3,0.75,1.0-N.y);
  float under=smoothstep(0.0,-0.45,N.y);
  // (three sizes of break: blocks of 10 m and more, of a few metres, and close by the splinters of a face)
  float blocks=iceRock(P+(nz.rgb-0.5)*9.0,W,0.031).r,shards=iceRock(P,W,0.097).b,splinters=iceRock(P,W,0.29).b;
  fracture=blocks*0.5+shards*0.32+mix(0.5,splinters,iceNear)*0.18;
  // (the bump is gentle: the faces' shape is the model's facets; a strong one is only grain at any distance)
  relief=blocks*0.5+(shards*0.16+splinters*0.05)*iceNear;
  vec3 face=mix(vec3(0.68,0.705,0.72),vec3(0.86,0.875,0.88),smoothstep(0.1,0.8,blocks*0.7+shards*0.3*iceNear+0.15*(1.0-iceNear)))*(0.97+0.06*fine.g);
  alb=mix(top,face,steep);
  // the blue of dense ice shows only where the light on the surface does not drown it: shut in (a cleft, a
  // hollow), under an overhang, low on a face that broke off lately
  float streak=texture2D(tNoise,vec2(flow.y*0.047+P.x*0.013,P.y*0.021)).g;
  blue=clamp(max(smoothstep(0.3,0.95,cav),max(under*0.6,fresh*smoothstep(0.35,0.75,streak)*steep*0.7)),0.0,1.0);
#endif
  // turquoise where light comes back through the ice, darker the deeper in
  vec3 deepIce=mix(vec3(0.40,0.66,0.72),vec3(0.09,0.30,0.40),cav*cav)*(0.85+0.3*fine.r);
  alb=mix(alb,deepIce,blue*0.85);
  // rubble on the thin ice of the margins and in patches on the top
  float gravel=mid.b*0.45+fine.b*0.55;
  float deb=smoothstep(0.38,0.62,ice.w*1.15+(big.b-0.5)*0.5+(nz.a-0.5)*0.3-0.2)*(1.0-cav)*(1.0-steep);
  alb=mix(alb,mix(vec3(0.09,0.085,0.08),vec3(0.42,0.40,0.37),gravel),deb);
  // dirt on a face: grey-brown, in its joints first
  alb=mix(alb,vec3(0.43,0.41,0.385)*(0.7+0.6*gravel),clamp(ice.w*steep*(1.35-fracture*1.2),0.0,1.0)*0.5*(1.0-blue));
  iceAlb=alb;
  iceHgt=mix(mix(crust*0.5*(1.0-0.6*firn),relief,steep),gravel*0.5,deb)-slot*3.0;
  iceCav=clamp(cav,0.0,1.0);
  iceBlue=clamp(max(blue,steep*0.22),0.0,1.0)*(1.0-deb);
  // weathered ice is matte; a newly broken or wet face is glassy
  iceRough=mix(mix(0.62,0.9,max(firn,deb)),mix(0.8,0.16,max(blue,fresh*steep)),steep);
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
 reflectedLight.indirectDiffuse*=mix(vec3(1.0),vec3(0.62,0.87,1.0),blue);
 reflectedLight.indirectDiffuse+=vec3(0.004,0.036,0.062)*blue*ENV_LIGHT;
#ifdef ICE_TRIPLANAR
 // out of the sun a face is lit by the sky above it: what leans out over the water gets less of it than what
 // leans back, so the breaks of a face show in shade too
 float dome=smoothstep(-0.75,0.55,dot(normal,normalize((viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz)));
 reflectedLight.indirectDiffuse*=0.5+0.62*dome;
#endif
}
`;
