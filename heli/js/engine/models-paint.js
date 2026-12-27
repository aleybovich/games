// The paint: three generated atlases (Ukrainian two-green camouflage, Russian three-tone camouflage, and plain
// worn metal for everything else), the small pictures for markings, the rotor blur, and the handful of materials
// every model shares. All of it is typed arrays: no canvas, no image files.
import { THREE } from './three.js';
import { ATLAS, lin, camo, box, move, turn, around, part, pivot } from './models-kit.js';

/** Which metres of a model each atlas covers: `across` centred on the model, `length` starting at z0. */
export const SCHEME = {
  ua: { across: 8, z0: -6.9, length: 18.8, width: 1024, height: 512 },
  ru: { across: 8, z0: -8, length: 16, width: 512, height: 512 },
  worn: { across: 8, z0: -8, length: 16, width: 512, height: 512 },
};
/** Marking pictures, by atlas. */
export const CELL = {
  ua: { roundel: 0, flag: 1, kill: 2, pod: 3, number: 4, grille: 5, stripes: 6 },
  ru: { star: 0, pod: 1, number: 2, grille: 3 },
  worn: { bore: 0, star: 1, grille: 2, pod: 3, tread: 4 },
};

/* ---------- noise ---------- */

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let tx = x - ix, ty = y - iy;
  tx = tx * tx * (3 - 2 * tx);
  ty = ty * ty * (3 - 2 * ty);
  const top = hash2(ix, iy, seed) * (1 - tx) + hash2(ix + 1, iy, seed) * tx;
  const bottom = hash2(ix, iy + 1, seed) * (1 - tx) + hash2(ix + 1, iy + 1, seed) * tx;
  return top * (1 - ty) + bottom * ty;
}
function fbm(x, y, octaves, seed) {
  let sum = 0, weight = 0.5, total = 0;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x, y, seed + o * 17) * weight;
    total += weight;
    weight *= 0.5;
    x *= 2.03;
    y *= 2.03;
  }
  return sum / total;
}
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const toByte = v => { const c = Math.max(0, Math.min(1, v)); return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); };

/** How much darker a point is for sitting on a panel line: frames across the skin, stringers along it. */
function panelLines(across, along, frame, stringer, width, seed) {
  const fi = Math.floor(along / frame), si = Math.floor(across / stringer);
  const df = Math.abs(along - (fi + 0.5) * frame), ds = Math.abs(across - (si + 0.5) * stringer);
  let line = 0;
  if (df < width && hash2(fi, si, seed) > 0.25) line = 1 - df / width;
  if (ds < width && hash2(si, fi, seed + 5) > 0.45) line = Math.max(line, 1 - ds / width);
  return line;
}

/* ---------- the three paint jobs: (across m, along m) -> linear colour ---------- */

/** The cabin's clamshell doors, drawn where the fuselage skin has them: an outline and the split between the halves. */
function doorLines(across, along) {
  const inZ = along > -1.98 && along < -0.42, inA = across > 0.98 && across < 2.5;
  const width = 0.022;
  let line = 0;
  if (inA) line = Math.max(line, 1 - Math.min(Math.abs(along + 1.98), Math.abs(along + 0.42)) / width);
  if (inZ) line = Math.max(line, 1 - Math.min(Math.abs(across - 0.98), Math.abs(across - 1.72), Math.abs(across - 2.5)) / width);
  return Math.max(0, line);
}
const UA_MID = lin(0x67704b), UA_DARK = lin(0x384232), UA_DUST = lin(0x7d7a5f);
function paintUa(across, along) {
  // broad bands that run across the airframe on a slant, with wandering edges
  const wander = fbm(across * 0.42 + 9.1, along * 0.42 + 3.7, 3, 11);
  const bands = Math.sin(along * 0.92 + across * 0.55 + wander * 7.0) * 0.5 + 0.5;
  const dark = smooth(0.50, 0.56, bands * 0.8 + fbm(across * 0.9, along * 0.9, 2, 23) * 0.3);
  let c = mix3(UA_MID, UA_DARK, dark);
  const fade = fbm(across * 2.6, along * 2.6, 3, 31);
  const streak = fbm(across * 9.0, along * 0.9, 2, 41);
  c = mix3(c, UA_DUST, smooth(0.62, 0.9, fade) * 0.22);
  const tone = 0.86 + 0.20 * fade + 0.10 * (streak - 0.5);
  const line = Math.max(panelLines(across, along, 0.61, 0.47, 0.016, 7), doorLines(Math.abs(across), along));
  const k = tone * (1 - 0.5 * line);
  return [c[0] * k, c[1] * k, c[2] * k];
}

const RU_SAND = lin(0xa0936a), RU_GREEN = lin(0x525c40), RU_DARK = lin(0x232a22);
function paintRu(across, along) {
  const a = fbm(across * 0.38 + 2.2, along * 0.38 + 8.4, 3, 61);
  const b = fbm(across * 0.42 + 31.0, along * 0.42 + 17.0, 3, 73);
  let c = mix3(RU_GREEN, RU_SAND, smooth(0.52, 0.56, a));
  c = mix3(c, RU_DARK, smooth(0.56, 0.60, b));
  const fade = fbm(across * 2.6, along * 2.6, 3, 81);
  const line = panelLines(across, along, 0.66, 0.52, 0.02, 9);
  const k = (0.86 + 0.22 * fade) * (1 - 0.4 * line);
  return [c[0] * k, c[1] * k, c[2] * k];
}

const DUST = [1.0, 0.95, 0.84];
function paintWorn(across, along) {
  const fade = fbm(across * 1.7, along * 1.7, 4, 91);
  const streak = fbm(across * 11.0, along * 1.1, 2, 97);
  const line = panelLines(across, along, 0.9, 0.7, 0.022, 13);
  const k = (0.74 + 0.30 * fade + 0.10 * (streak - 0.5)) * (1 - 0.3 * line);
  const dusty = smooth(0.55, 0.85, fbm(across * 0.8 + 5, along * 0.8, 3, 101)) * 0.5;
  return [k * (1 + (DUST[0] - 1) * dusty), k * (1 + (DUST[1] - 1) * dusty), k * (1 + (DUST[2] - 1) * dusty)];
}

/* ---------- marking pictures: (p right 0..1, q up 0..1) -> [r, g, b, a], linear ---------- */

const BLUE = lin(0x0f5fc8), YELLOW = lin(0xf7cf1b), WHITE = [0.9, 0.9, 0.88], RED = lin(0xc4161c), BLACK = [0.012, 0.012, 0.012];
const disc = (p, q, r) => Math.hypot(p - 0.5, q - 0.5) < r;

function roundelUa(p, q) {
  const d = Math.hypot(p - 0.5, q - 0.5);
  if (d > 0.47) return [...BLUE, 0];
  return [...(d < 0.26 ? YELLOW : BLUE), 1];
}
function flagUa(p, q) {
  return [...(q > 0.5 ? BLUE : YELLOW), 1];
}
/** A kill mark: a small white delta-winged drone seen from above, nose up. */
function killMark(p, q) {
  const x = Math.abs(p - 0.5), y = q - 0.12;
  const wingSpan = 0.42 * Math.max(0, Math.min(1, (0.72 - y) / 0.6));
  const delta = y > 0 && y < 0.72 && x < wingSpan;
  const body = x < 0.06 && y > 0 && y < 0.82;
  return [...WHITE, delta || body ? 1 : 0];
}
/** The face of a rocket pod: a metal disc with twenty tube mouths in two rings and a middle. */
function podFace(p, q) {
  if (!disc(p, q, 0.49)) return [0.2, 0.21, 0.2, 0];
  for (let ring = 0; ring < 3; ring++) {
    const count = [1, 6, 13][ring], radius = [0, 0.2, 0.38][ring];
    for (let k = 0; k < count; k++) {
      const angle = k / count * Math.PI * 2 + ring;
      if (Math.hypot(p - 0.5 - Math.cos(angle) * radius, q - 0.5 - Math.sin(angle) * radius) < 0.062) return [...BLACK, 1];
    }
  }
  return [0.24, 0.25, 0.24, 1];
}
function grille(p, q) {
  const slat = (q * 7) % 1;
  const edge = p < 0.05 || p > 0.95 || q < 0.05 || q > 0.95;
  const v = edge ? 0.10 : slat < 0.55 ? 0.006 : 0.07;
  return [v, v, v, 1];
}
function stripes(p, q) {
  return [...(((p + q) * 4) % 1 < 0.5 ? YELLOW : BLACK), 1];
}
function inPolygon(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const STAR = [];
for (let k = 0; k < 10; k++) STAR.push([Math.sin(k / 10 * Math.PI * 2) * (k % 2 ? 0.191 : 0.5), Math.cos(k / 10 * Math.PI * 2) * (k % 2 ? 0.191 : 0.5)]);
/** A red star with a pale edge. */
function starRu(p, q) {
  const x = p - 0.5, y = q - 0.47;
  if (!inPolygon(STAR, x / 0.96, y / 0.96)) return [...WHITE, 0];
  return [...(inPolygon(STAR, x / 0.74, y / 0.74) ? RED : WHITE), 1];
}
function bore(p, q) {
  const d = Math.hypot(p - 0.5, q - 0.5);
  if (d > 0.48) return [0.1, 0.1, 0.1, 0];
  return d < 0.36 ? [...BLACK, 1] : [0.16, 0.17, 0.15, 1];
}
function tread(p, q) {
  const bar = (q * 6) % 1;
  const v = bar < 0.3 ? 0.012 : 0.05 + 0.02 * Math.sin(p * 20);
  return [v, v, v * 0.95, 1];
}

// a 5 x 7 dot font for the two-figure tactical number
const DIGITS = {
  0: '01110100011001110101110011000101110', 1: '00100011000010000100001000010001110', 2: '01110100010000100010001000100011111',
  3: '11110000010000101110000010000111110', 4: '00010001100101010010111110001000010', 5: '11111100001111000001000011000101110',
  7: '11111000010001000100010000100001000', 8: '01110100011000101110100011000101110',
};
function numberPicture(text, colour) {
  return (p, q) => {
    const column = Math.floor(p * 12) - 0.5, row = Math.floor((1 - q) * 9) - 1;
    const which = column < 5.5 ? 0 : 1, x = Math.round(column - (which ? 6 : 0)), y = row;
    const on = x >= 0 && x < 5 && y >= 0 && y < 7 && DIGITS[text[which]][y * 5 + x] === '1';
    return [...colour, on ? 1 : 0];
  };
}

/* ---------- building an atlas ---------- */

const SAMPLES = 3;
function makeAtlas(scheme, paint, pictures) {
  const { width, height } = scheme;
  const bytes = new Uint8Array(width * height * 4).fill(255);
  const camoWidth = Math.round(width * ATLAS.CAMO_SHARE);
  for (let y = 0; y < height; y++) {
    const along = scheme.z0 + (y + 0.5) / height * scheme.length;
    for (let x = 0; x < camoWidth; x++) {
      const c = paint(((x + 0.5) / camoWidth - 0.5) * scheme.across, along);
      const i = (y * width + x) * 4;
      bytes[i] = toByte(c[0]);
      bytes[i + 1] = toByte(c[1]);
      bytes[i + 2] = toByte(c[2]);
    }
  }
  const cellW = (width - camoWidth) / ATLAS.COLS, cellH = Math.round(height * ATLAS.CAMO_SHARE) / ATLAS.ROWS;
  pictures.forEach((picture, index) => {
    const left = camoWidth + (index % ATLAS.COLS) * cellW, bottom = Math.floor(index / ATLAS.COLS) * cellH;
    for (let y = 0; y < cellH; y++) for (let x = 0; x < cellW; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SAMPLES; sy++) for (let sx = 0; sx < SAMPLES; sx++) {
        const c = picture((x + (sx + 0.5) / SAMPLES) / cellW, (y + (sy + 0.5) / SAMPLES) / cellH);
        r += c[0]; g += c[1]; b += c[2]; a += c[3];
      }
      const i = ((bottom + y) * width + left + x) * 4, n = SAMPLES * SAMPLES;
      bytes[i] = toByte(r / n);
      bytes[i + 1] = toByte(g / n);
      bytes[i + 2] = toByte(b / n);
      bytes[i + 3] = Math.round(255 * a / n);
    }
  });
  const texture = new THREE.DataTexture(bytes, width, height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;   // the bytes are stored the way the eye sees them: dark greens keep their steps
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

const DISC_SIZE = 128;
/** A spinning rotor as the eye sees it: a faint disc, denser toward the rim, with the ghosts of the blades in it. */
function makeDiscTexture(blades) {
  const bytes = new Uint8Array(DISC_SIZE * DISC_SIZE * 4);
  for (let y = 0; y < DISC_SIZE; y++) for (let x = 0; x < DISC_SIZE; x++) {
    const px = (x + 0.5) / DISC_SIZE * 2 - 1, py = (y + 0.5) / DISC_SIZE * 2 - 1;
    const r = Math.hypot(px, py), angle = Math.atan2(py, px);
    const ghost = Math.pow(Math.cos(angle * blades) * 0.5 + 0.5, 3);
    const body = smooth(0.06, 0.2, r) * (1 - smooth(0.955, 0.995, r));
    const rim = smooth(0.945, 0.97, r) * (1 - smooth(0.98, 0.998, r));
    const alpha = body * (0.11 + 0.12 * r + 0.55 * ghost * (0.35 + 0.65 * r)) + 0.22 * rim;
    const i = (y * DISC_SIZE + x) * 4;
    // dark blades, and the pale ring their painted tips draw: one or the other shows against any background
    bytes[i] = 60 + 195 * rim;
    bytes[i + 1] = 62 + 180 * rim;
    bytes[i + 2] = 60 + 90 * rim;
    bytes[i + 3] = Math.round(255 * Math.min(1, alpha));
  }
  const texture = new THREE.DataTexture(bytes, DISC_SIZE, DISC_SIZE, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/* ---------- materials ---------- */

// Sunlight thrown back up by the ground. The scene's hemisphere light carries only the sky, which leaves the shaded
// side of a dark green machine nearly black; this adds the missing bounce, scaled by the sun so it is gone at night.
const BOUNCE_GLSL = /* glsl */`
#ifdef USE_FOG
{
  vec3 upInView=normalize((viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz);
  float facesGround=0.62-0.38*dot(normal,upInView);
  irradiance+=PI*0.17*SUN_COL*vec3(1.0,0.95,0.74)*clamp(SUN_DIR.y*1.5,0.3,1.0)*facesGround;
}
#endif
#include <lights_fragment_end>`;
// Burnt out: whatever the paint was, only its light and dark survive, as soot and ash.
const CHAR_GLSL = /* glsl */`
#include <color_fragment>
float ash=clamp(dot(diffuseColor.rgb,vec3(0.33))*4.0,0.0,1.0);
diffuseColor.rgb=mix(vec3(0.007,0.0065,0.006),vec3(0.040,0.034,0.030),ash);`;

/** more: what else a material changes in its shader; give that material a customProgramCacheKey of its own (three.js tells them apart by this function's text). */
export function withBounce(material, more = null) {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', BOUNCE_GLSL);
    if (more) more(shader);
  };
  return material;
}
/** A charred copy of one of the materials below, for wrecks. */
export function charred(material) {
  const copy = material.clone();
  copy.roughness = 1;
  copy.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', BOUNCE_GLSL).replace('#include <color_fragment>', CHAR_GLSL);
  };
  return copy;
}

/** Filled by initPaint(): ua, ru, worn (painted skins), glass, lamp, disc5, disc3, discTail, disc2. */
export const mats = {};

function skin(scheme, paint, pictures) {
  return withBounce(new THREE.MeshStandardMaterial({ map: makeAtlas(scheme, paint, pictures), vertexColors: true, roughness: 0.7, metalness: 0.04, alphaTest: 0.5 }));
}
function blur(blades, brightness = 0.65) {
  const material = new THREE.MeshStandardMaterial({
    map: makeDiscTexture(blades), color: new THREE.Color(brightness, brightness, brightness), roughness: 1, metalness: 0,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0,
    forceSinglePass: true,   // a flat disc shows one side at a time: three.js need not draw the back, then the front
  });
  material.userData.blur = true;
  return material;
}

export function initPaint() {
  if (mats.ua) return;
  mats.ua = skin(SCHEME.ua, paintUa, [roundelUa, flagUa, killMark, podFace, numberPicture('47', YELLOW), grille, stripes]);
  mats.ru = skin(SCHEME.ru, paintRu, [starRu, podFace, numberPicture('71', lin(0xd8d8d0)), grille]);
  mats.worn = skin(SCHEME.worn, paintWorn, [bore, starRu, grille, podFace, tread]);
  // no sky to mirror, so the glass is dark paint with a hard shine: the sun still flashes off it
  mats.glass = withBounce(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, metalness: 0.0 }));
  // lamps and hot nozzles: plain light, brighter than white so the bloom picks them up
  mats.lamp = new THREE.MeshBasicMaterial({ vertexColors: true });
  mats.lamp.name = 'lamp';
  mats.disc5 = blur(5);
  mats.disc3 = blur(3);
  // stood on edge it takes a low sun full in the face, so it is painted much darker
  mats.discTail = blur(3, 0.2);
  mats.disc2 = blur(2, 0.3);
}

/**
 * The blur a fast rotor or propeller leaves: a disc of radius `radius` square to `axis`, named 'disc' so that
 * animateModel can fade it in as the blades fade out.
 */
export function blurDisc(radius, sides, axis, material, offset = 0) {
  const geometry = new THREE.CircleGeometry(radius, sides);
  if (axis === 'y') geometry.rotateX(-Math.PI / 2).translate(0, offset, 0);
  else if (axis === 'x') geometry.rotateY(Math.PI / 2).translate(offset, 0, 0);
  else geometry.translate(0, 0, offset);
  const disc = new THREE.Mesh(geometry, material);
  disc.name = 'disc';
  disc.renderOrder = 4;      // after the airframe and the ground, so it tints what is behind it
  return disc;
}

const constant = colour => () => colour;
/** Paint for everything that is not camouflaged: a colour (or position -> colour) laid over the worn-metal atlas. */
export function worn(geometry, colour, options = {}) {
  return camo(geometry, SCHEME.worn, { tint: typeof colour === 'function' ? colour : constant(colour), ...options });
}

const PROP_BLACK = lin(0x18181a);
/**
 * A propeller on a pivot named `name` at (x, y, z), turning about the z axis: flat twisted blades and the blur they
 * become. `material` is the skin its blades are painted for.
 */
export function propeller(name, at, radius, blades, radS, material, colour = PROP_BLACK) {
  const prop = pivot(name, at[0], at[1], at[2]);
  const blade = move(turn(box(radius * 0.17, radius, radius * 0.04), 0, 0.45, 0), 0, radius / 2, 0);
  prop.add(part(around(camo(blade, SCHEME.worn, { tint: constant(colour) }), blades), material, 'blades'));
  prop.add(blurDisc(radius, 16, 'z', blades === 2 ? mats.disc2 : mats.disc3));
  prop.userData.spin = { axis: 'z', radS, drive: 'prop' };
  return prop;
}

const LAMP_AT_NIGHT = 0.22;           // the night exposure is seven times the day's: lamps come down so they keep their colour
/** Every frame, with how much night it is (0..1). */
export function dimLamps(night) {
  if (mats.lamp) mats.lamp.color.setScalar(1 + (LAMP_AT_NIGHT - 1) * night);
}
