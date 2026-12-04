// Renderer, camera, lights, post-processing and the cellular backdrop.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createRng } from '../model/rng.js';
import { glowTexture } from './textures.js';

/** Space kept around the play area (world units): room for labels and the HUD. */
const VIEW_MARGIN = { landscape: { x: 1.0, y: 0.9 }, portrait: { x: 0.7, y: 1.9 } };
const FOV = 36;

export function createStage(canvas, { quality = 'high' } = {}) {
  const view = { half: { x: 8.2, y: 4.8 } };
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'low' ? 1 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050b18);
  scene.fog = new THREE.FogExp2(0x0a2233, 0.026);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  scene.environmentIntensity = 0.3;

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  camera.position.set(0, 0.4, 16);
  const lookAt = new THREE.Vector3(0, 0, 0);

  // lights: cool sky / warm ground hemisphere, a soft key from upper left, and a rim from behind
  scene.add(new THREE.HemisphereLight(0x9fd8ff, 0x2a1030, 0.55));
  const key = new THREE.DirectionalLight(0xfff1dc, 1.7);
  key.position.set(-6, 8, 10);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x5fc8ff, 2.6);
  rim.position.set(4, 3, -10);
  scene.add(rim);
  const fill = new THREE.PointLight(0xff5fa0, 18, 30, 1.6);
  fill.position.set(6, -5, 4);
  scene.add(fill);

  const backdrop = createBackdrop(scene, quality);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.5, 0.86);
  if (quality !== 'low') composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const pointer = { x: 0, y: 0 };
  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.resolution.set(w / 2, h / 2);
    camera.aspect = w / h;
    // back the camera off until the whole play area fits, in landscape or portrait
    const tanV = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const dist = Math.max(view.half.y / tanV, view.half.x / (tanV * camera.aspect));
    camera.userData.dist = dist;
    camera.updateProjectionMatrix();
  }

  function update(dt, time) {
    // a gentle parallax that follows the pointer, so the scene reads as 3D
    const d = camera.userData.dist || 16;
    camera.position.x += (pointer.x * 0.6 - camera.position.x) * Math.min(1, dt * 2);
    camera.position.y += (0.4 + pointer.y * 0.35 - camera.position.y) * Math.min(1, dt * 2);
    camera.position.z = d;
    camera.lookAt(lookAt);
    backdrop.update(dt, time);
  }

  function render() { composer.render(); }

  /** Frames the camera on a play area of these half-sizes, in this layout. */
  function frame(bounds, layout) {
    const m = VIEW_MARGIN[layout] || VIEW_MARGIN.landscape;
    view.half = { x: bounds.x + m.x, y: bounds.y + m.y };
    resize();
  }

  return { renderer, scene, camera, composer, resize, update, render, frame, pointer };
}

/* ---------- backdrop: cytoplasm, floating particles, far-off proteins, a membrane arc ---------- */

function createBackdrop(scene, quality) {
  const rng = createRng(77);
  const group = new THREE.Group();
  scene.add(group);

  // a huge inside-out sphere with a soft gradient and slow-moving veins
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      varying vec3 vDir; uniform float uTime;
      float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float noise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
        return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
      float fbm(vec3 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=0.5; } return s; }
      void main(){
        vec3 d = normalize(vDir);
        float n = fbm(d*3.0 + vec3(0.0, uTime*0.01, uTime*0.02));
        float veins = smoothstep(0.48, 0.5, fbm(d*5.0 - vec3(uTime*0.015)) ) * 0.0 + pow(1.0 - abs(fbm(d*4.0 + n) * 2.0 - 1.0), 8.0);
        vec3 deep = vec3(0.012, 0.03, 0.07);
        vec3 teal = vec3(0.02, 0.16, 0.22);
        vec3 plum = vec3(0.13, 0.03, 0.16);
        vec3 c = mix(deep, teal, smoothstep(0.25, 0.75, n));
        c = mix(c, plum, smoothstep(0.2, -0.6, d.y) * 0.7);
        c += vec3(0.05, 0.22, 0.3) * veins * 0.35;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(90, 48, 24), skyMat);
  group.add(sky);

  // drifting specks of cytoplasm at many depths: near ones are big and soft (bokeh), far ones small
  const count = quality === 'low' ? 260 : 700;
  const pos = new Float32Array(count * 3), seeds = new Float32Array(count), sizes = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rng.range(-30, 30);
    pos[i * 3 + 1] = rng.range(-16, 16);
    pos[i * 3 + 2] = rng.range(-40, 9);
    seeds[i] = rng() * 100;
    sizes[i] = rng.range(0.4, 1.0);
  }
  const specks = new THREE.BufferGeometry();
  specks.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  specks.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  specks.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const speckMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uMap: { value: glowTexture() }, uScale: { value: 260 } },
    vertexShader: `
      attribute float aSeed; attribute float aSize; uniform float uTime; uniform float uScale; varying float vAlpha;
      void main(){
        vec3 p = position;
        p.x += sin(uTime*0.07 + aSeed) * 0.8; p.y += cos(uTime*0.05 + aSeed*1.7) * 0.6;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float depth = -mv.z;
        gl_PointSize = aSize * uScale / depth * (depth < 10.0 ? 2.2 : 1.0);
        vAlpha = (depth < 10.0 ? 0.12 : 0.5) * smoothstep(60.0, 20.0, depth);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform sampler2D uMap; varying float vAlpha;
      void main(){ vec4 t = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(vec3(0.55,0.85,1.0) * t.a * vAlpha, 1.0); }`,
  });
  group.add(new THREE.Points(specks, speckMat));

  // far-off blurred proteins: clusters of dim spheres deep in the fog
  const blobGeo = new THREE.IcosahedronGeometry(1, 2);
  const blobMat = new THREE.MeshStandardMaterial({ color: 0x3f86a8, emissive: 0x0d3550, roughness: 0.9, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false });
  const blobs = new THREE.InstancedMesh(blobGeo, blobMat, 14 * 18);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let n = 0;
  for (let c = 0; c < 14; c++) {
    const cx = rng.range(-30, 30), cy = rng.range(-14, 14), cz = rng.range(-44, -22);
    for (let k = 0; k < 18; k++) {
      p.set(cx + rng.range(-1.4, 1.4), cy + rng.range(-1.2, 1.2), cz + rng.range(-1.2, 1.2));
      s.setScalar(rng.range(0.5, 0.95));
      m4.compose(p, q, s);
      blobs.setMatrixAt(n++, m4);
    }
  }
  group.add(blobs);

  // a curved membrane sheet behind the play area, with a fresnel glow on its edges
  const membraneMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec2 vUv;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vV; varying vec2 vUv; uniform float uTime;
      void main(){
        float f = pow(1.0 - abs(dot(vN, vV)), 3.0);
        float bands = 0.5 + 0.5*sin(vUv.x*220.0 + uTime*0.3);
        float a = f * (0.09 + 0.06*bands);
        gl_FragColor = vec4(vec3(0.25, 0.7, 0.95) * a, 1.0);
      }`,
  });
  const membrane = new THREE.Mesh(new THREE.TorusGeometry(38, 2.2, 24, 160, Math.PI * 0.9), membraneMat);
  membrane.position.set(0, -46, -26);
  membrane.rotation.z = Math.PI * 0.05;
  group.add(membrane);

  return {
    update(dt, time) {
      skyMat.uniforms.uTime.value = time;
      speckMat.uniforms.uTime.value = time;
      membraneMat.uniforms.uTime.value = time;
    },
  };
}
