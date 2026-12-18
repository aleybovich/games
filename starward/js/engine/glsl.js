// GLSL shared by the procedural shaders: value noise, fractal noise, cell noise.
export const NOISE = /* glsl */`
float hash3(vec3 p){p=fract(p*0.3183099+vec3(0.71,0.113,0.419));p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float vnoise(vec3 x){vec3 i=floor(x);vec3 f=fract(x);f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash3(i),hash3(i+vec3(1.,0.,0.)),f.x),mix(hash3(i+vec3(0.,1.,0.)),hash3(i+vec3(1.,1.,0.)),f.x),f.y),
             mix(mix(hash3(i+vec3(0.,0.,1.)),hash3(i+vec3(1.,0.,1.)),f.x),mix(hash3(i+vec3(0.,1.,1.)),hash3(i+vec3(1.,1.,1.)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=0.5,s=0.0;for(int i=0;i<6;i++){s+=a*vnoise(p);p=p*2.02+vec3(1.7,9.2,3.1);a*=0.5;}return s;}
float fbm3(vec3 p){float a=0.5,s=0.0;for(int i=0;i<3;i++){s+=a*vnoise(p);p=p*2.02+vec3(1.7,9.2,3.1);a*=0.5;}return s;}
`;

export const WORLEY = /* glsl */`
vec3 hash33(vec3 p){p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6)));return fract(sin(p)*43758.5453);}
// distance to the nearest scattered point, and that point's random value in .y
vec2 worley(vec3 x){vec3 i=floor(x);vec3 f=fract(x);float d=8.0;float id=0.0;
  for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++)for(int c=-1;c<=1;c++){vec3 g=vec3(float(a),float(b),float(c));vec3 o=hash33(i+g);vec3 r=g+o-f;float dd=dot(r,r);if(dd<d){d=dd;id=o.x;}}
  return vec2(sqrt(d),id);}
`;

/** The density of a planet's rings at radius r (in planet radii); shared by the ring and by its shadow on the planet. */
export const RING_DENSITY = /* glsl */`
float ringDensity(float r,float inner,float outer,float seed){
  if(r<inner||r>outer)return 0.0;
  float t=(r-inner)/(outer-inner);
  float bands=0.55+0.45*sin(t*38.0+seed*7.0)*sin(t*91.0+seed*3.0);
  float gaps=smoothstep(0.02,0.06,abs(t-0.42-0.1*sin(seed)))*smoothstep(0.01,0.03,abs(t-0.78));
  float fine=0.75+0.25*fract(sin(floor(t*160.0)*12.9898+seed)*43758.5453);
  return clamp(bands*gaps*fine,0.0,1.0)*smoothstep(0.0,0.05,t)*smoothstep(1.0,0.9,t);
}
`;
