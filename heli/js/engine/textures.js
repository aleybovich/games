// Generated textures: the hash table the ground pattern and the scenery both read, and tiling noise. No image files.
import { THREE } from './three.js';
import { makeRandom, lerp } from '../model/rng.js';
import { HASH_SIZE, makeHashBytes } from '../model/pattern.js';

const NOISE_SIZE = 256;

function latticeNoise(random, period) {
  const lattice = new Float32Array(period * period);
  for (let i = 0; i < lattice.length; i++) lattice[i] = random();
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  const scale = period / NOISE_SIZE;
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      const fx = x * scale, fy = y * scale;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
      let tx = fx - x0, ty = fy - y0;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const top = lerp(lattice[y0 * period + x0], lattice[y0 * period + x1], tx);
      const bottom = lerp(lattice[y1 * period + x0], lattice[y1 * period + x1], tx);
      out[y * NOISE_SIZE + x] = lerp(top, bottom, ty);
    }
  }
  return out;
}

function fbm(random, firstPeriod, octaves) {
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  let weight = 0.5, total = 0;
  for (let o = 0, period = firstPeriod; o < octaves; o++, period *= 2) {
    const layer = latticeNoise(random, period);
    for (let i = 0; i < out.length; i++) out[i] += layer[i] * weight;
    total += weight; weight *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Tiling noise. r: broad fbm, g and b: two unrelated medium fbm fields (also used as a wobbling normal), a: fine fbm. */
function makeNoiseTexture() {
  const random = makeRandom(20261225);
  const fields = [fbm(random, 4, 5), fbm(random, 8, 4), fbm(random, 8, 4), fbm(random, 32, 3)];
  const bytes = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
  for (let i = 0; i < NOISE_SIZE * NOISE_SIZE; i++) {
    for (let c = 0; c < 4; c++) {
      // stretch the contrast: summed octaves bunch up round one half
      const v = (fields[c][i] - 0.5) * 1.9 + 0.5;
      bytes[i * 4 + c] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
  }
  const texture = new THREE.DataTexture(bytes, NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function makeHashTexture() {
  const texture = new THREE.DataTexture(makeHashBytes(), HASH_SIZE, HASH_SIZE, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

export const textures = { noise: null, hash: null };

export function initTextures() {
  textures.noise = makeNoiseTexture();
  textures.hash = makeHashTexture();
}

/** A map layer (RGBA bytes, GRID_W x GRID_H) as a smooth texture. */
export function mapTexture(bytes, width, height, smooth) {
  const texture = new THREE.DataTexture(bytes, width, height, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = smooth ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter;
  texture.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
  texture.generateMipmaps = smooth;
  texture.needsUpdate = true;
  return texture;
}
