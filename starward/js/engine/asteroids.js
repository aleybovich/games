// An asteroid field: a few hundred tumbling rocks drawn as instances of four shapes.
// The rocks themselves (position, size, strength) are plain data so the game can shoot, mine and hit them.
import { THREE, TAU } from './three.js';
import { mulberry32, hash2 } from '../model/rng.js';
import { gfx } from './gfx.js';

const SHAPES = 4;
const MAX_PER_SHAPE = 220;
const FIELD_RADIUS = 5200;
const FIELD_THICKNESS = 1500;

/** Smooth 3D value noise in 0..1, for the crags. */
function valueNoise(x, y, z, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const ease = t => t * t * (3 - 2 * t);
  const u = ease(fx), v = ease(fy), w = ease(fz);
  const at = (i, j, k) => hash2(hash2(xi + i, yi + j), hash2(zi + k, seed)) / 4294967296;
  const mix = (p, q, t) => p + (q - p) * t;
  return mix(mix(mix(at(0, 0, 0), at(1, 0, 0), u), mix(at(0, 1, 0), at(1, 1, 0), u), v), mix(mix(at(0, 0, 1), at(1, 0, 1), u), mix(at(0, 1, 1), at(1, 1, 1), u), v), w);
}

/* ---------- the rock's skin: a tiling height field, turned into a colour map and a normal map ---------- */
const SKIN_SIZE = 512;
let skin = null;

/** Tiling 2D value noise: `period` lattice cells across the tile. */
function tileNoise(x, y, period, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const at = (i, j) => hash2(((xi + i) % period + period) % period + seed * 131, ((yi + j) % period + period) % period) / 4294967296;
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * u, bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * u;
  return top + (bottom - top) * v;
}

function rockSkin() {
  if (skin) return skin;
  const N = SKIN_SIZE, rand = mulberry32(4401);
  const height = new Float32Array(N * N), tone = new Float32Array(N * N);
  // broken, ridged stone: several octaves, the middle ones folded into ridges
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let h = 0, amp = 0.5, period = 4;
    for (let octave = 0; octave < 7; octave++) {
      const n = tileNoise(x / N * period, y / N * period, period, octave + 1);
      h += amp * (octave > 0 && octave < 4 ? 1 - Math.abs(2 * n - 1) : n);
      amp *= 0.52; period *= 2;
    }
    height[y * N + x] = h;
    tone[y * N + x] = tileNoise(x / N * 3, y / N * 3, 3, 40) * 0.6 + tileNoise(x / N * 12, y / N * 12, 12, 41) * 0.4;
  }
  // pock marks: a bowl with a raised lip, wrapped around the tile's edges
  for (let k = 0; k < 46; k++) {
    const cx = rand() * N, cy = rand() * N, r = 4 + rand() * rand() * 30, depth = 0.05 + r * 0.004;
    const reach = Math.ceil(r * 1.5);
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      const d = Math.hypot(dx, dy) / r;
      if (d > 1.5) continue;
      const bowl = d < 1 ? (d * d - 1) * depth : 0;
      const lip = Math.exp(-((d - 1) * (d - 1)) / 0.03) * depth * 0.4;
      const px = ((Math.round(cx) + dx) % N + N) % N, py = ((Math.round(cy) + dy) % N + N) % N;
      height[py * N + px] += bowl + lip;
    }
  }
  const colour = new Uint8Array(N * N * 4), normal = new Uint8Array(N * N * 4);
  const at = (x, y) => height[((y + N) % N) * N + (x + N) % N];
  const STRENGTH = 26;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    const dx = (at(x + 1, y) - at(x - 1, y)) * STRENGTH, dy = (at(x, y + 1) - at(x, y - 1)) * STRENGTH;
    const inv = 1 / Math.hypot(dx, dy, 1);
    normal[i] = (-dx * inv * 0.5 + 0.5) * 255; normal[i + 1] = (-dy * inv * 0.5 + 0.5) * 255; normal[i + 2] = (inv * 0.5 + 0.5) * 255; normal[i + 3] = 255;
    // hollows sit in their own shadow; dust lies paler on the high ground; a slow drift of mineral tone over it all
    const h = height[y * N + x];
    const hollow = Math.min(1, Math.max(0, (h - 0.38) * 2.6));
    const shade = (0.34 + 0.5 * hollow) * (0.8 + 0.4 * tone[y * N + x]);
    const warm = tone[y * N + x];
    colour[i] = Math.min(255, shade * (0.96 + 0.1 * warm) * 255); colour[i + 1] = Math.min(255, shade * 0.95 * 255); colour[i + 2] = Math.min(255, shade * (0.95 - 0.1 * warm) * 255); colour[i + 3] = 255;
  }
  const make = data => {
    const texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true; texture.anisotropy = 8; texture.needsUpdate = true;
    return texture;
  };
  return (skin = { map: make(colour), normalMap: make(normal) });
}

/**
 * The rock material: the standard lit material, with the skin laid on from three sides and blended
 * (so nothing stretches on a lumpy shape) and the normal map bent around the rock the same way.
 */
function rockMaterial(tint) {
  const { map, normalMap } = rockSkin();
  const material = new THREE.MeshStandardMaterial({ color: new THREE.Color(tint), metalness: 0.12, roughness: 0.94, vertexColors: true, envMapIntensity: 0.35 });
  material.onBeforeCompile = shader => {
    shader.uniforms.rockMap = { value: map };
    shader.uniforms.rockNormal = { value: normalMap };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockP;varying vec3 vRockN;varying mat3 vRockM;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vRockP=position;vRockN=normal;
#ifdef USE_INSTANCING
vRockM=normalMatrix*mat3(instanceMatrix);
#else
vRockM=normalMatrix;
#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D rockMap;uniform sampler2D rockNormal;varying vec3 vRockP;varying vec3 vRockN;varying mat3 vRockM;
const float ROCK_TILE=${ROCK_TILE.toFixed(2)};`)
      .replace('#include <map_fragment>', `
vec3 rockN=normalize(vRockN);
vec3 rockW=pow(abs(rockN),vec3(4.0));rockW/=rockW.x+rockW.y+rockW.z;
vec2 uvX=vRockP.zy*ROCK_TILE,uvY=vRockP.xz*ROCK_TILE+0.37,uvZ=vRockP.xy*ROCK_TILE+0.71;
vec3 rockC=texture2D(rockMap,uvX).rgb*rockW.x+texture2D(rockMap,uvY).rgb*rockW.y+texture2D(rockMap,uvZ).rgb*rockW.z;
// a second, much larger lay of the same skin breaks up the repeat
vec3 rockFar=texture2D(rockMap,uvX*0.23).rgb*rockW.x+texture2D(rockMap,uvY*0.23).rgb*rockW.y+texture2D(rockMap,uvZ*0.23).rgb*rockW.z;
diffuseColor.rgb*=rockC*rockC*(0.45+rockFar*1.1);`)
      .replace('#include <normal_fragment_maps>', `
vec3 tX=texture2D(rockNormal,uvX).xyz*2.0-1.0,tY=texture2D(rockNormal,uvY).xyz*2.0-1.0,tZ=texture2D(rockNormal,uvZ).xyz*2.0-1.0;
vec3 nX=vec3(rockN.x,tX.y+rockN.y,tX.x+rockN.z);
vec3 nY=vec3(tY.x+rockN.x,rockN.y,tY.y+rockN.z);
vec3 nZ=vec3(tZ.x+rockN.x,tZ.y+rockN.y,rockN.z);
normal=normalize(vRockM*normalize(nX*rockW.x+nY*rockW.y+nZ*rockW.z));`);
  };
  return material;
}

/* ---------- the rock's shape ---------- */
const ROCK_TILE = 1.15;   // skin repeats per unit of a rock of radius 1

function rockGeometry(seed, detail) {
  const rand = mulberry32(seed);
  // lumps: a few random directions pull the surface in or out; noise roughens it; flat cuts make facets;
  // a few real craters are pressed into the shape, so they catch the light and break the outline
  const dirOf = () => new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
  const lumps = [], cuts = [], craters = [];
  for (let k = 0; k < 9; k++) lumps.push({ d: dirOf(), amp: (rand() - 0.45) * 0.5, sharp: 1.5 + rand() * 4 });
  for (let k = 0; k < 4; k++) cuts.push({ d: dirOf(), at: 0.74 + rand() * 0.2 });
  for (let k = 0; k < 7; k++) craters.push({ d: dirOf(), size: 0.16 + rand() * rand() * 0.42, depth: 0.25 + rand() * 0.2 });
  const stretch = new THREE.Vector3(0.75 + rand() * 0.5, 0.6 + rand() * 0.4, 0.8 + rand() * 0.6);
  const noise = (v, f, o) => valueNoise(v.x * f + o, v.y * f + o, v.z * f + o, seed) - 0.5;
  /** Where the surface is, along the unit direction `v`. */
  const surface = (v, out) => {
    let r = 1;
    for (const lump of lumps) r += lump.amp * Math.pow(Math.max(0, v.dot(lump.d)), lump.sharp);
    r += noise(v, 2.2, 9) * 0.34 + noise(v, 5.5, 31) * 0.15 + noise(v, 12, 57) * 0.06 + noise(v, 25, 83) * 0.025;
    for (const crater of craters) {
      const d = Math.acos(Math.min(1, v.dot(crater.d))) / crater.size;
      if (d < 1.6) r += ((d < 1 ? (d * d - 1) * crater.depth : 0) + Math.exp(-((d - 1) * (d - 1)) / 0.04) * crater.depth * 0.22) * crater.size;
    }
    for (const cut of cuts) { const along = v.dot(cut.d) * r; if (along > cut.at) r *= cut.at / along; }
    return out.copy(v).multiplyScalar(r).multiply(stretch);
  };
  const geometry = new THREE.IcosahedronGeometry(1, detail);
  const position = geometry.attributes.position, normal = geometry.attributes.normal;
  const colours = new Float32Array(position.count * 3);
  const v = new THREE.Vector3(), p = new THREE.Vector3(), pa = new THREE.Vector3(), pb = new THREE.Vector3();
  const ta = new THREE.Vector3(), tb = new THREE.Vector3(), n = new THREE.Vector3();
  const EPS = 0.012;
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).normalize();
    surface(v, p);
    // the normal comes from the surface itself, so shared corners agree and the shading is smooth
    ta.set(0, 1, 0); if (Math.abs(v.y) > 0.9) ta.set(1, 0, 0);
    ta.cross(v).normalize(); tb.crossVectors(v, ta);
    surface(n.copy(v).addScaledVector(ta, EPS).normalize(), pa);
    surface(n.copy(v).addScaledVector(tb, EPS).normalize(), pb);
    n.crossVectors(pa.sub(p), pb.sub(p)).normalize();
    if (n.dot(v) < 0) n.negate();
    position.setXYZ(i, p.x, p.y, p.z);
    normal.setXYZ(i, n.x, n.y, n.z);
    // broad patches of lighter and darker stone
    const patch = 0.82 + 0.36 * (noise(v, 1.6, 140) + 0.5);
    colours[i * 3] = patch; colours[i * 3 + 1] = patch; colours[i * 3 + 2] = patch;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geometry.deleteAttribute('uv');
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Builds the field around `centre`. Returns { group, rocks, centre, radius, update(dt), refresh() }.
 * A rock: { pos, r, hp, shape, slot, q, spin, alive }.
 */
export function buildField(centre, seed, tint, count = 150) {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  const material = rockMaterial(tint);
  const detail = gfx.quality === 'high' ? 14 : 7;
  const meshes = [];
  for (let s = 0; s < SHAPES; s++) {
    const mesh = new THREE.InstancedMesh(rockGeometry(seed + s * 77, detail), material, MAX_PER_SHAPE);
    mesh.count = 0;
    mesh.frustumCulled = false;
    group.add(mesh);
    meshes.push(mesh);
  }
  const rocks = [];
  const field = { group, rocks, centre: centre.clone(), radius: FIELD_RADIUS, meshes, dirty: true };

  field.add = (pos, radius) => {
    const shape = Math.floor(rand() * SHAPES);
    const rock = {
      pos: pos.clone(), r: radius, hp: radius * 2.2, shape, alive: true,
      q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * TAU, rand() * TAU, rand() * TAU)),
      axis: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), spin: (rand() - 0.5) * 0.25,
      drift: new THREE.Vector3(),
    };
    rocks.push(rock);
    field.dirty = true;
    return rock;
  };
  for (let i = 0; i < count; i++) {
    const a = rand() * TAU, d = Math.sqrt(rand()) * FIELD_RADIUS;
    const pos = new THREE.Vector3(Math.cos(a) * d, (rand() - 0.5) * FIELD_THICKNESS * (1 - d / FIELD_RADIUS * 0.6), Math.sin(a) * d).add(centre);
    const big = rand() < 0.12;
    field.add(pos, big ? 150 + rand() * 170 : 22 + Math.pow(rand(), 2) * 90);
  }

  const matrix = new THREE.Matrix4(), scale = new THREE.Vector3(), turn = new THREE.Quaternion();
  field.update = dt => {
    const counts = [0, 0, 0, 0];
    for (let i = rocks.length - 1; i >= 0; i--) {
      const rock = rocks[i];
      if (!rock.alive) { rocks.splice(i, 1); continue; }
      rock.q.premultiply(turn.setFromAxisAngle(rock.axis, rock.spin * dt));
      if (rock.drift.lengthSq() > 0.01) { rock.pos.addScaledVector(rock.drift, dt); rock.drift.multiplyScalar(1 - dt * 0.4); }
      const slot = counts[rock.shape]++;
      if (slot >= MAX_PER_SHAPE) continue;
      matrix.compose(rock.pos, rock.q, scale.setScalar(rock.r));
      meshes[rock.shape].setMatrixAt(slot, matrix);
    }
    meshes.forEach((mesh, s) => { mesh.count = Math.min(counts[s], MAX_PER_SHAPE); mesh.instanceMatrix.needsUpdate = true; });
  };
  field.update(0);
  return field;
}
