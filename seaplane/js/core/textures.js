'use strict';
/* js/core/textures.js: Tileable textures: procedural ones generated on the GPU, and the photo-scanned sheets
   of textures/ (docs/ASSETS.md) for the glacier's ice and the rock about a glacier and a waterfall. */
/* ---- procedural textures on the GPU (tileable) ---- */
const GEN_LIB=`precision highp float; varying vec2 vUv;
float h12(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
vec2 h22(vec2 p){vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.xx+p3.yz)*p3.zy);}
float vn(vec2 p,float per){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(h12(mod(i,per)),h12(mod(i+vec2(1.0,0.0),per)),u.x),mix(h12(mod(i+vec2(0.0,1.0),per)),h12(mod(i+vec2(1.0,1.0),per)),u.x),u.y);}
float fbm(vec2 uv,float per,int oct,float g){float s=0.0,a=0.5,n=0.0;for(int i=0;i<8;i++){if(i>=oct)break;s+=a*vn(uv*per+float(i)*17.0,per);n+=a;per*=2.0;a*=g;}return s/n;}
vec3 voro(vec2 uv,float per){vec2 p=uv*per;vec2 i=floor(p),f=fract(p);float d1=8.0,d2=8.0;vec2 id=vec2(0.0);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(float(x),float(y));vec2 c=mod(i+g,per);vec2 o=h22(c);vec2 r=g+o-f;float d=dot(r,r);
    if(d<d1){d2=d1;d1=d;id=c;}else if(d<d2)d2=d;}
  return vec3(sqrt(d1),sqrt(d2),h12(id+3.7));}
`;
const genScene=new THREE.Scene(),genCam=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
const genQuad=new THREE.Mesh(new THREE.PlaneGeometry(2,2));genQuad.frustumCulled=false;genScene.add(genQuad);
function genTex(size,body){
  const rt=new THREE.WebGLRenderTarget(size,size,{minFilter:THREE.LinearMipmapLinearFilter,magFilter:THREE.LinearFilter,wrapS:THREE.RepeatWrapping,wrapT:THREE.RepeatWrapping,generateMipmaps:true,depthBuffer:false,stencilBuffer:false});
  rt.texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  genQuad.material=new THREE.ShaderMaterial({vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',fragmentShader:GEN_LIB+body,depthTest:false,depthWrite:false});
  renderer.setRenderTarget(rt);renderer.render(genScene,genCam);renderer.setRenderTarget(null);
  genQuad.material.dispose();return rt.texture;
}
const TS=HQ?512:256;
const TT={
  noise:genTex(256,`void main(){vec2 uv=vUv;gl_FragColor=vec4(fbm(uv,4.0,6,0.5),fbm(uv+0.37,8.0,5,0.5),fbm(uv+0.71,16.0,4,0.5),fbm(uv+0.13,32.0,3,0.5));}`),
  grass:genTex(TS,`void main(){vec2 uv=vUv;float n1=fbm(uv,6.0,6,0.55),n2=fbm(uv+0.3,24.0,4,0.5),bl=fbm(uv+0.7,96.0,3,0.65),so=fbm(uv+0.9,20.0,4,0.5);
    vec3 g1=vec3(0.040,0.068,0.018),g2=vec3(0.085,0.110,0.028),dry=vec3(0.15,0.13,0.055),soil=vec3(0.045,0.035,0.022);
    vec3 c=mix(g1,g2,smoothstep(0.35,0.65,n1));c=mix(c,dry,smoothstep(0.58,0.78,n2)*0.55);c*=0.70+0.6*bl;c=mix(c,soil,smoothstep(0.66,0.76,so)*0.7);
    gl_FragColor=vec4(c,bl*0.6+n2*0.4);}`),
  forest:genTex(TS,`void main(){vec2 uv=vUv;float n=fbm(uv,10.0,5,0.5),g=fbm(uv+0.2,80.0,3,0.6),m=fbm(uv+0.5,6.0,4,0.5);vec3 nd=voro(uv,40.0);
    vec3 c=mix(vec3(0.030,0.024,0.015),vec3(0.065,0.050,0.028),n);c=mix(c,vec3(0.035,0.065,0.018),smoothstep(0.5,0.68,m));c*=0.65+0.7*g;c*=0.8+0.3*smoothstep(0.0,0.15,nd.y-nd.x);
    gl_FragColor=vec4(c,g*0.5+n*0.5);}`),
  rock:genTex(TS,`void main(){vec2 uv=vUv;vec2 w=uv+0.05*vec2(fbm(uv,4.0,4,0.5),fbm(uv+0.5,4.0,4,0.5));
    float strata=fbm(vec2(w.x*0.5+w.y*1.0,w.y)*1.0,5.0,6,0.55);vec3 vr=voro(uv+0.03*vec2(fbm(uv,16.0,3,0.5)),6.0);float crack=smoothstep(0.0,0.05,vr.y-vr.x);
    float grain=fbm(uv+0.2,64.0,4,0.6);
    vec3 c=mix(vec3(0.090,0.086,0.078),vec3(0.24,0.23,0.21),strata);c*=0.75+0.5*grain;c*=mix(0.30,1.0,crack);c*=0.85+0.3*vr.z;
    float li=smoothstep(0.66,0.78,fbm(uv+0.4,12.0,5,0.55));c=mix(c,vec3(0.16,0.17,0.06),li*0.55);
    gl_FragColor=vec4(c,strata*0.45+grain*0.25+crack*0.3);}`),
  sand:genTex(TS,`void main(){vec2 uv=vUv;float g=fbm(uv,128.0,3,0.6);float rip=sin((uv.y*20.0+fbm(uv,4.0,3,0.5)*4.0)*6.2831)*0.5+0.5;
    vec3 c=mix(vec3(0.30,0.25,0.16),vec3(0.44,0.37,0.25),fbm(uv,8.0,5,0.5));c*=0.85+0.3*g;c*=0.93+0.07*rip;
    vec3 v=voro(uv,32.0);float peb=smoothstep(0.34,0.26,v.x)*step(0.72,v.z);c=mix(c,vec3(0.08,0.075,0.07)*(0.6+v.z),peb);
    gl_FragColor=vec4(c,g*0.4+rip*0.3+peb*0.3);}`),
  pebble:genTex(TS,`void main(){vec2 uv=vUv;vec3 v=voro(uv+0.01*vec2(fbm(uv,32.0,2,0.5)),14.0);float stone=smoothstep(0.0,0.10,v.y-v.x);
    vec3 v2=voro(uv+0.3,36.0);float small=smoothstep(0.0,0.12,v2.y-v2.x);
    vec3 base=mix(vec3(0.07,0.065,0.058),vec3(0.24,0.22,0.19),v.z)*(0.85+0.3*fbm(uv,64.0,3,0.6));
    vec3 c=mix(vec3(0.03,0.028,0.024),base,stone);c=mix(c,mix(vec3(0.05),vec3(0.18,0.16,0.13),v2.z),(1.0-stone)*small);
    gl_FragColor=vec4(c,stone*(1.0-v.x*0.8));}`),
  canopy:genTex(TS,`void main(){vec2 uv=vUv;vec3 v=voro(uv+0.012*vec2(fbm(uv,24.0,2,0.5),fbm(uv+0.4,24.0,2,0.5)),22.0);
    float crown=1.0-smoothstep(0.05,0.62,v.x);float gap=smoothstep(0.0,0.10,v.y-v.x);float n=fbm(uv+0.3,96.0,3,0.6),big=fbm(uv+0.6,5.0,4,0.5);
    vec3 c=mix(vec3(0.014,0.030,0.018),vec3(0.052,0.105,0.040),crown*(0.55+0.45*v.z));c*=0.75+0.5*n;c=mix(c,c*vec3(1.25,1.10,0.70),smoothstep(0.55,0.75,big)*0.5);c*=mix(0.45,1.0,gap);
    gl_FragColor=vec4(c,crown*0.8+n*0.2);}`),
  snow:genTex(TS,`void main(){vec2 uv=vUv;float n=fbm(uv,6.0,5,0.5),g=fbm(uv,64.0,3,0.6);
    vec3 c=mix(vec3(0.55,0.60,0.70),vec3(0.90,0.92,0.95),smoothstep(0.3,0.7,n));c*=0.96+0.08*g;gl_FragColor=vec4(c,n);}`),
  waterN:genTex(256,`float hg(vec2 uv){return fbm(uv,6.0,6,0.52)*0.7+(1.0-abs(fbm(uv+0.31,4.0,5,0.5)*2.0-1.0))*0.3;}
    void main(){float e=1.0/256.0;float hl=hg(vUv-vec2(e,0.0)),hr=hg(vUv+vec2(e,0.0)),hd=hg(vUv-vec2(0.0,e)),hu=hg(vUv+vec2(0.0,e));
    vec3 n=normalize(vec3((hl-hr)*16.0,1.0,(hd-hu)*16.0));gl_FragColor=vec4(n.x*0.5+0.5,n.z*0.5+0.5,n.y,1.0);}`)
};
U.tNoise.value=TT.noise;

/* ---- photo-scanned materials (docs/ASSETS.md) ----
   A sheet is a greyscale picture of four square tiles (tools/pack-textures.py): the brightness of four seamless
   photo-scanned materials. Its tiles become the red, green, blue and alpha of one texture, so a material costs a
   channel and a shader that needs four of them one sampler (phones have 16 for everything). Colour is given by
   the shaders. Until a sheet has loaded (and if it never does) its texture is one mid-grey texel. */
const PHOTO_SHEETS={pending:0};
function photoSheetTexture(){
  const texture=new THREE.DataTexture(new Uint8Array([128,128,128,128]),1,1,THREE.RGBAFormat);
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.magFilter=THREE.LinearFilter;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;
  texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  texture.needsUpdate=true;
  return texture;
}
// The four tiles of a loaded sheet as the channels of one RGBA picture: { data, width, height }.
function sheetChannels(image){
  const size=image.width>>1,canvas=document.createElement('canvas');
  canvas.width=image.width;canvas.height=image.height;
  const context=canvas.getContext('2d');
  context.drawImage(image,0,0);
  const grey=context.getImageData(0,0,image.width,image.height).data,data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++){
    for(let x=0;x<size;x++){
      const to=(y*size+x)*4,from=(y*image.width+x)*4;
      data[to]=grey[from];
      data[to+1]=grey[from+size*4];
      data[to+2]=grey[from+size*image.width*4];
      data[to+3]=grey[from+size*image.width*4+size*4];
    }
  }
  return {data,width:size,height:size};
}
function loadPhotoSheet(url){
  const texture=photoSheetTexture(),image=new Image();
  PHOTO_SHEETS.pending++;
  image.onload=()=>{
    texture.image=sheetChannels(image);
    texture.needsUpdate=true;
    renderer.initTexture(texture); // sent to the GPU now, behind the loading screen, not when it is first seen
    PHOTO_SHEETS.pending--;
  };
  image.onerror=()=>{PHOTO_SHEETS.pending--;};
  image.src=url;
  return texture;
}
// A picture of one tileable material as it is (the same in every channel).
function loadPhotoPicture(url){
  const texture=new THREE.Texture();
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const image=new Image();
  PHOTO_SHEETS.pending++;
  image.onload=()=>{
    texture.image=image;
    texture.needsUpdate=true;
    renderer.initTexture(texture);
    PHOTO_SHEETS.pending--;
  };
  image.onerror=()=>{PHOTO_SHEETS.pending--;};
  image.src=url;
  return texture;
}
// True while a sheet is still on its way (the boot waits for them, js/core/main.js).
function photoSheetsPending(){
  return PHOTO_SHEETS.pending>0;
}
// r fractured ice, g snow and old ice from the air, b moraine gravel, a the height of the ice's shards
TT.glacier=loadPhotoSheet('textures/glacier.jpg');
// r ice-polished gneiss, g dark cliff rock, b the cliff rock's height, a moraine gravel
TT.rockPhoto=loadPhotoSheet('textures/rock.jpg');
// sea foam, its brightness how thick it lies (the falling water of js/core/landmark-shaders.js)
TT.foam=loadPhotoPicture('textures/foam.jpg');
