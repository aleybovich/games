// Every crop as it looks from straight above: one picture a crop, laid along the field's own rows by the ground's
// shader (terrain.js) for as far as single rows can be told apart. The standing crops are the designer's own plants,
// at their full detail, stood on their rows and drawn from above once, while the game loads; stubble, plough and fallow, which have no
// plants of the designer's, are made here from noise. A picture holds colour as a share of the picture's own mean (so that
// from far off, where only its smallest copies are read, a field is exactly the colour model/crops.js gives it) and, in the
// fourth place, how high the plant is there, which the shader's relief, its rows' shade and the crops' sides go by.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { makeRandom } from '../model/rng.js';
import { floraMesh } from '../model/flora-kit.js';
import { CROPS, ROW_PHASE } from '../model/crops.js';
import { build as wheat } from '../model/flora/wheat.js';
import { build as sunflower } from '../model/flora/sunflower.js';
import { build as corn } from '../model/flora/corn.js';
import { build as beet } from '../model/flora/sugar-beet.js';

const SIZE = 512;                     // a picture's side in texels
const DRAWN = 1024;                   // the plants are drawn this fine and brought down to SIZE
export const MEAN = 0.25;             // a texel of the mean colour holds this: up to four times as bright fits
// how a crop is stood for its picture: along: a plant this often along its row, metres; lines: rows of plants for each row of the field
// (wheat is drilled far closer than its painted rows); size: how much larger than life, and soil: the ground between, as light
const STANDS = [
  { build: wheat, which: 'body', along: 0.10, lines: 6, size: 1.35, soil: [0.20, 0.135, 0.05] },
  { build: sunflower, which: 'all', along: 0.50, lines: 1, size: 1.06, soil: [0.030, 0.030, 0.014] },
  { build: corn, which: 'all', along: 0.36, lines: 1, size: 1.0, soil: [0.028, 0.026, 0.014] },
  { build: beet, which: 'all', along: 0.45, lines: 1, size: 1.15, soil: [0.075, 0.055, 0.035] },
];

const PLANT_VERTEX = /* glsl */`
attribute vec3 aColour;
uniform float uHigh;
varying vec3 vColour;
varying vec3 vN;
varying float vHigh;
void main(){
  vec4 p=instanceMatrix*vec4(position,1.0);
  vColour=aColour*instanceColor;
  vN=mat3(instanceMatrix)*normal;
  vHigh=p.y/uHigh;
  gl_Position=projectionMatrix*modelViewMatrix*p;
}`;
const PLANT_FRAGMENT = /* glsl */`
varying vec3 vColour;
varying vec3 vN;
varying float vHigh;
void main(){
  // (lit from the whole sky: what lies deep between the plants gets little of it)
  float up=abs(normalize(vN).y);
  gl_FragColor=vec4(sqrt(clamp(vColour*(0.62+0.38*up)*mix(0.30,1.0,smoothstep(0.0,0.85,vHigh)),0.0,1.0)),clamp(vHigh,0.0,1.0));
}`;

/** One standing crop drawn from above: linear colour and height, SIZE x SIZE x 4 numbers. */
function drawCrop(kind, target, bytes) {
  const { build, which, along, lines, size, soil } = STANDS[kind], { tileM, rowM, canopyM, tall } = CROPS[kind];
  const mesh = floraMesh(build, { which }), random = makeRandom(9001 + kind);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normal, 3));
  geometry.setAttribute('aColour', new THREE.BufferAttribute(mesh.colour, 3));
  geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  const rows = Math.round(tileM / rowM) * lines, each = Math.round(tileM / along);
  // (a plant whose leaves cross the picture's edge stands a second time beyond the opposite one)
  const material = new THREE.ShaderMaterial({ vertexShader: PLANT_VERTEX, fragmentShader: PLANT_FRAGMENT, uniforms: { uHigh: { value: canopyM } }, side: THREE.DoubleSide });
  const plants = new THREE.InstancedMesh(geometry, material, rows * each * 2 + 400);
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), scale = new THREE.Vector3(), upward = new THREE.Vector3(0, 1, 0), shade = new THREE.Color();
  let n = 0;
  for (let k = 0; k < rows; k++) {
    for (let m = 0; m < each; m++) {
      const x = ((k + (lines > 1 ? 0.5 : ROW_PHASE)) / lines * rowM + (random() - 0.5) * 0.10 * rowM / lines + tileM) % tileM, z = (m + 0.7 * random()) / each * tileM;
      const h = (tall[0] + (tall[1] - tall[0]) * random()) * size;
      turn.setFromAxisAngle(upward, kind === 1 ? (random() - 0.5) * 0.9 : random() * Math.PI * 2);
      scale.set(h, h / size, h);
      const light = 0.80 + 0.40 * random();
      shade.setRGB(light * (0.94 + 0.12 * random()), light, light * 0.95);
      const edge = kind === 0 ? 0.25 : 0.8;
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const px = x + i * tileM, pz = z + j * tileM;
          if (px < -edge || px > tileM + edge || pz < -edge || pz > tileM + edge || n >= plants.count) continue;
          plants.setMatrixAt(n, matrix.compose(at.set(px, 0, pz), turn, scale));
          plants.setColorAt(n++, shade);
        }
      }
    }
  }
  plants.count = n;
  plants.frustumCulled = false;
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(0, tileM, 0, -tileM, 0, 20);
  scene.add(plants);
  // from above, x to the right and z down the picture: the first row of texels is z = tileM, turned over below
  camera.position.y = 10;
  camera.rotation.x = -Math.PI / 2;
  const { renderer } = gfx, before = renderer.getRenderTarget(), clear = new THREE.Color(), alpha = renderer.getClearAlpha(), auto = renderer.autoClear;
  renderer.getClearColor(clear);
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = true;
  renderer.clear();
  renderer.render(scene, camera);
  renderer.readRenderTargetPixels(target, 0, 0, DRAWN, DRAWN, bytes);
  renderer.setRenderTarget(before);
  renderer.setClearColor(clear, alpha);
  renderer.autoClear = auto;
  geometry.dispose(); material.dispose(); plants.dispose();

  const out = new Float32Array(SIZE * SIZE * 4), step = DRAWN / SIZE, share = 1 / (step * step);
  for (let y = 0; y < DRAWN; y++) {
    for (let x = 0; x < DRAWN; x++) {
      const from = (y * DRAWN + x) * 4, to = ((SIZE - 1 - Math.floor(y / step)) * SIZE + Math.floor(x / step)) * 4, bare = bytes[from + 3] === 0;
      for (let c = 0; c < 3; c++) out[to + c] += (bare ? soil[c] : (bytes[from + c] / 255) ** 2) * share;
      out[to + 3] += bytes[from + 3] / 255 * share;
    }
  }
  return out;
}

/** Smooth noise that repeats: `nx` by `ny` values across the picture. */
function noise(random, nx, ny) {
  const at = new Float32Array(nx * ny).map(() => random()), ease = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = x / SIZE * nx, fy = y / SIZE * ny, i = Math.floor(fx), j = Math.floor(fy), tx = ease(fx - i), ty = ease(fy - j);
    const v = (a, b) => at[((j + b) % ny) * nx + (i + a) % nx];
    return (v(0, 0) * (1 - tx) + v(1, 0) * tx) * (1 - ty) + (v(0, 1) * (1 - tx) + v(1, 1) * tx) * ty;
  };
}
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The fields without plants: x is across the rows, y along them. */
function paintBare(kind) {
  const random = makeRandom(9001 + kind), out = new Float32Array(SIZE * SIZE * 4);
  const wide = noise(random, 9, 7), clods = noise(random, 64, 52), fine = noise(random, 210, 190), long = noise(random, 150, 9), run = noise(random, 3, 12);
  const put = (i, r, g, b, h) => { out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = h; };
  for (let y = 0, i = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++, i += 4) {
      const u = x / SIZE, speck = fine(x, y), clod = clods(x, y);
      if (kind === 4) {
        // stubble: drill rows of cut straw a span apart, earth and chaff between; and the combine's windrow, a thick line of loose straw
        const drill = 0.5 + 0.5 * Math.cos(u * 56 * 2 * Math.PI), off = Math.abs(u - 0.5 - 0.02 * (run(x, y) - 0.5)) * 14;
        const row = (1 - smooth(0.45, 1.0, off + (speck - 0.5) * 0.9 + (clod - 0.5) * 1.1)) * (0.55 + 0.45 * smooth(0.25, 0.5, run(x, y))), light = 0.26 + 0.20 * drill * (0.5 + long(x, y)) + 0.16 * speck - 0.10 * smooth(0.5, 0.8, wide(x, y));
        const l = light + row * (0.10 + 0.26 * speck);
        put(i, l, l * (0.80 + 0.03 * row), l * (0.40 + 0.06 * row), 0.10 + 0.12 * drill * speck + row * (0.45 + 0.35 * speck));
      } else if (kind === 5) {
        // plough: ridges turned over, clods along them, the wet side dark
        const ridge = 0.5 + 0.5 * Math.cos((u * 12 + 0.06 * (long(x, y) - 0.5)) * 2 * Math.PI), h = 0.25 + 0.42 * ridge + 0.42 * (clod - 0.5) + 0.22 * (speck - 0.5);
        const l = 0.030 + 0.045 * Math.max(0, h) + 0.012 * wide(x, y);
        put(i, l * 1.12, l * 0.86, l * 0.62, Math.max(0, h));
      } else {
        // fallow: weeds in clumps, dry and green, and the earth between them
        const weed = smooth(0.42, 0.66, clod * 0.55 + wide(x, y) * 0.30 + speck * 0.25), green = smooth(0.35, 0.7, wide((x * 3) % SIZE, (y * 2) % SIZE));
        const l = 0.20 + 0.12 * speck;
        put(i, (1 - weed) * l * 1.25 + weed * l * (1.05 - 0.45 * green), (1 - weed) * l + weed * l * (1.05 - 0.10 * green), (1 - weed) * l * 0.62 + weed * l * (0.42 - 0.10 * green), weed * (0.35 + 0.6 * speck));
      }
    }
  }
  return out;
}

/**
 * makeCropAtlas() -> { texture, meanHigh }: the pictures as one texture of CROPS.length layers, and the mean height of each. Needs
 * the renderer (gfx.js). The bytes stay with the texture: a picture lost with the graphics context is sent again as any other.
 */
export function makeCropAtlas() {
  const count = CROPS.length, bytes = new Uint8Array(SIZE * SIZE * 4 * count), meanHigh = new Float32Array(count);
  const target = new THREE.WebGLRenderTarget(DRAWN, DRAWN, { depthBuffer: true, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const read = new Uint8Array(DRAWN * DRAWN * 4);
  for (let k = 0; k < count; k++) {
    const values = k < STANDS.length ? drawCrop(k, target, read) : paintBare(k), mean = [0, 0, 0, 0];
    for (let i = 0; i < values.length; i++) mean[i & 3] += values[i] / (SIZE * SIZE);
    meanHigh[k] = mean[3];
    for (let i = 0, to = k * SIZE * SIZE * 4; i < values.length; i++, to++) bytes[to] = Math.min(255, Math.round(((i & 3) === 3 ? values[i] : values[i] / Math.max(mean[i & 3], 1e-4) * MEAN) * 255));
  }
  target.dispose();
  const texture = new THREE.DataArrayTexture(bytes, SIZE, SIZE, count);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.min(4, gfx.renderer.capabilities.getMaxAnisotropy());
  texture.needsUpdate = true;
  return { texture, meanHigh };
}
