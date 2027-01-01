'use strict';
// Metres, fixed under origin shifts and mirror rendering. The two oblique projections do not
// share a grazing angle. The existing mipmapped noise is also bound for cloud shadows.
const GLACIER_SHADER={
  name:'Glacier',defines:{GLACIER:true},textures:{tTill:()=>TT.rock},
  fragment:{
    DEFINITIONS:'uniform sampler2D tTill;\n',
    BEFORE_LIGHTS:`{
      vec3 P=vPositionW+ENV_EYE;
      vec3 face=normalize(cross(dFdx(vPositionW),dFdy(vPositionW)));
      if(dot(face,normalW)<0.0)face=-face;
      normalW=normalize(mix(normalW,face,0.76));
      vec2 a=P.xz+P.y*vec2(0.37,0.85);
      vec2 b=P.zx+P.y*vec2(-0.93,0.53);
      vec4 warp=texture2D(tNoise,a*0.007);
      vec4 grit=texture2D(tNoise,b*0.064+warp.xy*0.042);
      vec4 frost=texture2D(tNoise,a*0.48+grit.xy*0.1);
      vec4 chips=texture2D(tNoise,b*0.24+warp.zw*0.09);
      vec4 joint=texture2D(tNoise,P.xz*0.026+P.y*vec2(0.002,0.004)+warp.xy*0.029);
      float split=abs(joint.r-0.5+0.068*(grit.g-0.5));
      float crack=(1.0-smoothstep(0.003,0.022,split))*smoothstep(0.3,0.63,joint.b);
      float layer=abs(fract(P.y*0.22+warp.r*3.9+grit.r*0.5+frost.g*0.21)-0.5);
      float dust=(1.0-smoothstep(0.0,0.089,layer))*(1.0-abs(normalW.y));
      vec3 bump=(grit.rgb-0.5)*0.54+(frost.gba+chips.rga-1.0)*0.49;
      normalW=normalize(normalW+bump);
      float weather=0.77+0.26*smoothstep(0.33,0.55,grit.g+0.55*(chips.a-0.5));
      float moraine=smoothstep(0.18,0.295,1.0-surfaceAlbedo.b/max(surfaceAlbedo.r,0.001));
      vec3 stone=texture2D(tTill,P.xz*0.23).rgb;
      surfaceAlbedo*=mix(vec3(1.0),stone*2.4,moraine);
      crack*=1.0-moraine;
      surfaceAlbedo*=weather+(warp.b-0.5)*0.38+(chips.g-0.5)*0.49+(frost.b-0.5)*0.47-dust*0.32*warp.g;
      surfaceAlbedo*=mix(vec3(1.0),vec3(0.09,0.25,0.36),crack);
    }`,
    // Short blue scatter on exposed broken edges, in proportion to the light available.
    BEFORE_FINALCOLORCOMPOSITION:`{
      float edge=1.0-abs(normalW.y);
      float wrap=clamp(0.42+0.58*dot(normalW,ENV_SUN_DIR),0.0,1.0);
      vec3 fill=ENV_AMBIENT_SKY+ENV_SUN_COLOR*(wrap*worldSun*ENV_SUN_ABOVE*0.16);
      finalDiffuse+=vec3(0.025,0.16,0.21)*fill*edge*surfaceAlbedo.b;
    }`,
  },
};
