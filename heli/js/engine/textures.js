// Generated textures: the hash table the ground pattern and the scenery both read, tiling noise, and the small
// things of the ground (clumps, streaks, clods). No image files.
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

/** A random number per point of a `period` x `period` grid of cells, wrapped: the nearest point's distance, 0..1 of a cell. */
function cellNoise(random, period) {
  const px = new Float32Array(period * period), py = new Float32Array(period * period);
  for (let i = 0; i < px.length; i++) { px[i] = random(); py[i] = random(); }
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  const scale = period / NOISE_SIZE;
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      const fx = x * scale, fy = y * scale;
      const cx = Math.floor(fx), cy = Math.floor(fy);
      let best = 9;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const k = ((cy + j + period) % period) * period + (cx + i + period) % period;
          const dx = cx + i + px[k] - fx, dy = cy + j + py[k] - fy;
          best = Math.min(best, dx * dx + dy * dy);
        }
      }
      out[y * NOISE_SIZE + x] = Math.min(1, Math.sqrt(best));
    }
  }
  return out;
}

/** Noise drawn out along y: `periodX` waves across the picture, `periodY` down it. */
function streakNoise(random, periodX, periodY) {
  const lattice = new Float32Array(periodX * periodY);
  for (let i = 0; i < lattice.length; i++) lattice[i] = random();
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      const fx = x * periodX / NOISE_SIZE, fy = y * periodY / NOISE_SIZE;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = (x0 + 1) % periodX, y1 = (y0 + 1) % periodY;
      let tx = fx - x0, ty = fy - y0;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      out[y * NOISE_SIZE + x] = lerp(lerp(lattice[y0 * periodX + x0], lattice[y0 * periodX + x1], tx), lerp(lattice[y1 * periodX + x0], lattice[y1 * periodX + x1], tx), ty);
    }
  }
  return out;
}

/**
 * The small things of the ground, tiling. r: clumps (tufts of grass, plants in a stand), g: streaks along y (rows
 * that are thicker here and thinner there), b: blotches, a: scattered clods and stones. Each channel averages one
 * half, so from far away, where only the small copies of the picture are read, it changes nothing.
 */
function makeDetailTexture() {
  const random = makeRandom(4057);
  const clumps = cellNoise(random, 40), clods = cellNoise(random, 24), fine = fbm(random, 32, 3);
  const streaksA = streakNoise(random, 96, 6), streaksB = streakNoise(random, 37, 3), blotches = fbm(random, 6, 4);
  const size = NOISE_SIZE * NOISE_SIZE;
  const fields = [new Float32Array(size), new Float32Array(size), new Float32Array(size), new Float32Array(size)];
  for (let i = 0; i < size; i++) {
    fields[0][i] = (1 - clumps[i] * 1.3) * 0.7 + fine[i] * 0.6;
    fields[1][i] = streaksA[i] * 0.6 + streaksB[i] * 0.4 + (fine[i] - 0.5) * 0.3;
    fields[2][i] = (blotches[i] - 0.5) * 2.4 + 0.5;
    fields[3][i] = Math.max(0, 1 - clods[i] * 3.2) + fine[i] * 0.25;
  }
  const bytes = new Uint8Array(size * 4);
  for (let c = 0; c < 4; c++) {
    let mean = 0, spread = 0;
    for (let i = 0; i < size; i++) mean += fields[c][i];
    mean /= size;
    for (let i = 0; i < size; i++) spread += (fields[c][i] - mean) ** 2;
    spread = Math.sqrt(spread / size);
    // every channel the same strength (a quarter of the range either side of one half)
    for (let i = 0; i < size; i++) bytes[i * 4 + c] = Math.max(0, Math.min(255, Math.round(((fields[c][i] - mean) / spread * 0.21 + 0.5) * 255)));
  }
  const texture = new THREE.DataTexture(bytes, NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export const textures = { noise: null, hash: null, detail: null };

export function initTextures() {
  textures.noise = makeNoiseTexture();
  textures.hash = makeHashTexture();
  textures.detail = makeDetailTexture();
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
