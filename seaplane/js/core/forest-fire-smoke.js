'use strict';
/* js/core/forest-fire-smoke.js: the fire branch of the smoke pool. aPuff is (noise seed, age in seconds).
   A zero seed is ordinary steam, with the original particle shading. Keep the sun in view space so a puff's
   bright side stays toward the sun as the pilot banks. */
const FIRE_PUFF_VARYINGS=`
varying vec4 vHaze;
varying vec3 vPuff;
varying vec3 vSun;
varying vec3 vUp;
`;
const FIRE_PUFF_VERTEX=`
attribute vec2 aPuff;
uniform float uFireLight;
${FIRE_PUFF_VARYINGS}
`;
const FIRE_PUFF_PROJECT=`
  vPuff=vec3(aPuff,0.0);
  vSun=mat3(view)*ENV_SUN_DIR;
  vUp=view[1].xyz;
  if(aPuff.x>0.0){
    // Heat, dilution and aerial perspective are constant across the puff. Calculate them per vertex.
    float farView=smoothstep(650.0,2600.0,length(vRel));
    float haze=hazeAmount(vRel);
    // Keep the silhouette against bright slopes at navigation range, still fading to fog in poor visibility.
    vHaze=vec4(hazeColor(normalize(vRel)),mix(haze,haze*haze,0.85*farView));
    vPuff.z=uFireLight*exp(-aPuff.y*2.1);
    vColor.rgb*=ENV_LIGHT*(1.0+0.78*smoothstep(2.0,13.0,aPuff.y))*(1.0-0.64*farView);
    // As small wisps fall below pixel size, preserve their coverage around the larger rolls.
    mv.xy+=position.xy*aSize*(0.38*farView);
    gl_Position=projection*mv;
    // Cull close puffs before rasterization. Even looking straight into the column the biggest
    // square takes at most about half the height of the picture.
    vColor.a*=smoothstep(1.5,2.7,-mv.z/aSize);
    if(vColor.a<0.004)gl_Position=vec4(2.0,2.0,2.0,1.0);
  }
`;
const FIRE_PUFF_FRAGMENT=`
${FIRE_PUFF_VARYINGS}
vec4 drawBillow(){
  vec2 q=vAt*2.0;
  float rim=1.0-dot(q,q);
  if(rim<=0.0)discard;
  float age=vPuff.y;
  vec2 uv=q*0.19+vPuff.x*vec2(7.3,3.1)-vUp.xy*age*0.019;
  vec4 n=texture2D(tNoise,uv);
  vec4 finer=texture2D(tNoise,uv*1.81+0.31);
  float grain=dot(n.gba,vec3(0.53,0.28,0.19))+0.32*(finer.b-0.5);
  // Push the outline in and out by the noise, coarse and fine, so no puff keeps the round edge of its square.
  vec2 bent=q+1.05*(n.gb-0.5)+0.62*(finer.ga-0.5);
  float r2=min(1.0,dot(bent,bent));
  float body=1.0-r2+2.3*(grain-0.5);
  float eat=0.13+0.027*age;
  float alpha=smoothstep(eat,eat+0.38,body)*smoothstep(0.0,0.45,rim)*vColor.a*uLook.x;
  if(alpha<0.004)discard;
  vec3 normal=normalize(vec3(q+1.3*(n.gb-0.5)+0.65*(finer.ga-0.5),sqrt(1.0-r2)));
  float sun=max(0.0,dot(normal,vSun)*0.76+0.24);
  float sky=dot(normal,vUp)*0.5+0.5;
  float light=(0.23+0.48*sky+2.55*sun*ENV_SUN_ABOVE*(1.0-ENV_OVERCAST));
  vec3 soot=vColor.rgb*(0.5+0.96*grain)*light;
  // Fresh smoke is soot. Firelight shows only in its thin places and on its underside, and is gone a few metres up:
  // spread evenly over a grey puff it reads as pink.
  soot*=mix(vec3(1.0),vec3(0.42,0.36,0.32),vPuff.z);
  float gap=1.0-smoothstep(0.36,0.60,grain);
  float heat=vPuff.z*(1.1-sky)*(0.10+1.5*gap);
  vec3 glow=vec3(1.7,0.40,0.03)*heat;
  return vec4(mix(soot+glow,vHaze.rgb,vHaze.a),alpha);
}
`;
