// The towns' buildings as the owner's models: a ring round the eye. A model is thousands of triangles (a street of
// old houses, a strip for every bay, tens of thousands) and a real town has hundreds of buildings in a kilometre, so
// only those the view can show and that stand within range are handed to the GPU, and all that share a shape go in
// one draw call wherever they stand. The ground is kept in small cells: the first time a cell comes near, the
// planter says what stands in it and its instances are worked out once, sorted by shape. When the eye has moved
// a step or the view has turned, the ring is filled again by copying whole runs of numbers out of the cells the
// view shows. Nothing here throws a shadow: the plain bodies that stand for the same buildings farther off do
// (scenery-bodies.js), whose fourteen triangles make the same shadow.
import { THREE } from './three.js';
import { MODEL_FROM } from './scenery-plant.js';

const CELL_M = 110;
const REACH_M = 60;                   // a building reaches no farther than this over the edge of the cell its middle is in, as a rule (a longer one is long: it is still seen by the rest of it)
const STEP_M = 24;                    // the ring is filled again when the eye has moved this far
const AHEAD_M = 90;                   // cells are worked out this far before they can show
const KEPT = 520;                     // and this many are kept
const ALL_ROUND_M = 70;               // what is this near is in the ring wherever the eye looks
const LEAST = 32;                     // instances a shape's mesh has room for at first

const grown = (Type, old, need) => {
  let size = Math.max(old ? old.length : 0, 256);
  while (size < need) size *= 2;
  return new Type(size);
};

/**
 * createModelRing({ scene, planter, batch, geometryOf(shape), materialOf(shape), rangeM }) -> { update, forget, show, stats }.
 *   update(x, z, view, budgetMs): every frame; view: { all, yaw, half } (scenery.js lookRound). Returns how many
 *     cells in range still wait to be worked out.
 *   forget(x, z): what stands at that place has changed (no place: everything has). show(on): the ring or nothing.
 *   stats: { instances, triangles, calls, cells }.
 */
export function createModelRing({ scene, planter, batch, geometryOf, materialOf, rangeM }) {
  const cells = new Map(), spare = [], shapes = [], used = [];
  const stats = { instances: 0, triangles: 0, calls: 0, cells: 0 };
  const seen = [];
  let count = new Int32Array(512), at = new Int32Array(512);
  let on = true, stale = true, lastX = Infinity, lastZ = Infinity, lastYaw = 0, lastHalf = 0, round = 0, since = 0;
  const keyOf = (cx, cz) => (cx + 32768) * 65536 + cz + 32768;

  // ---- a cell: its instances, sorted by shape

  function make(cx, cz) {
    planter.models(cx * CELL_M, cz * CELL_M, (cx + 1) * CELL_M, (cz + 1) * CELL_M, batch);
    const cell = spare.pop() || { runs: null, m: null, c: null };
    const n = batch.n, mx = (cx + 0.5) * CELL_M, mz = (cz + 0.5) * CELL_M;
    cell.cx = cx; cell.cz = cz; cell.x = mx; cell.z = mz; cell.n = n; cell.kinds = 0; cell.used = round;
    if (n > 0) {
      used.length = 0;
      for (let i = 0; i < n; i++) {
        const shape = batch.kind[i] - MODEL_FROM;
        if (shape >= count.length) { const more = grown(Int32Array, count, shape + 1); more.set(count); count = more; at = new Int32Array(count.length); }
        if (count[shape]++ === 0) used.push(shape);
      }
      if (!cell.runs || cell.runs.length < used.length * 2) cell.runs = grown(Int32Array, cell.runs, used.length * 2);
      if (!cell.m || cell.m.length < n * 16) { cell.m = grown(Float32Array, cell.m, n * 16); cell.c = grown(Float32Array, cell.c, n * 3); }
      let from = 0;
      for (const shape of used) { cell.runs[cell.kinds * 2] = shape; cell.runs[cell.kinds++ * 2 + 1] = count[shape]; at[shape] = from; from += count[shape]; count[shape] = 0; }
      const { m, c } = cell;
      for (let i = 0; i < n; i++) {
        const k = at[batch.kind[i] - MODEL_FROM]++, o = k * 16;
        const cos = Math.cos(batch.turn[i]), sin = Math.sin(batch.turn[i]), sx = batch.wide[i], sz = batch.deep[i];
        // (where a strip stands in its building rides in the matrix's spare row: scenery-shader.js PARTS_PLACE)
        m[o] = cos * sx; m[o + 1] = 0; m[o + 2] = -sin * sx; m[o + 3] = batch.ox[i];
        m[o + 4] = 0; m[o + 5] = batch.h[i]; m[o + 6] = 0; m[o + 7] = batch.oy[i];
        m[o + 8] = sin * sz; m[o + 9] = 0; m[o + 10] = cos * sz; m[o + 11] = 0;
        m[o + 12] = batch.x[i] - mx; m[o + 13] = batch.y[i]; m[o + 14] = batch.z[i] - mz; m[o + 15] = 1;
        c[k * 3] = batch.r[i]; c[k * 3 + 1] = batch.g[i]; c[k * 3 + 2] = batch.b[i];
      }
    }
    cells.set(keyOf(cx, cz), cell);
    return cell;
  }
  function drop(key, cell) { cells.delete(key); spare.push(cell); }
  /** Gives up the cells nobody has asked for lately, down to KEPT. */
  function thin() {
    if (cells.size <= KEPT) return;
    for (const [key, cell] of cells) if (cell.used < round - 1) { drop(key, cell); if (cells.size <= KEPT * 0.8) return; }
  }

  // ---- the ring

  function meshOf(shape, need) {
    let one = shapes[shape];
    if (one && one.room >= need) return one;
    let room = one ? one.room : LEAST;
    while (room < need) room *= 2;
    if (one) { scene.remove(one.mesh); one.mesh.dispose(); }
    const geometry = geometryOf(shape), mesh = new THREE.InstancedMesh(geometry, materialOf(shape), room);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(room * 3), 3);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    scene.add(mesh);
    one = shapes[shape] = { mesh, room, n: 0, triangles: geometry.userData.triangles };
    return one;
  }
  const distance = (cx, cz, x, z) => Math.hypot(Math.max(cx * CELL_M - x, 0, x - (cx + 1) * CELL_M), Math.max(cz * CELL_M - z, 0, z - (cz + 1) * CELL_M));
  function shows(cx, cz, x, z, view) {
    if (view.all || distance(cx, cz, x, z) < ALL_ROUND_M) return true;
    const dx = (cx + 0.5) * CELL_M - x, dz = (cz + 0.5) * CELL_M - z, d = Math.hypot(dx, dz), r = CELL_M * 0.7072 + REACH_M;
    if (d <= r) return true;
    let off = Math.abs(Math.atan2(dx, -dz) - view.yaw);
    if (off > Math.PI) off = 2 * Math.PI - off;
    return off < view.half + Math.asin(r / d);
  }
  function fill(x, z) {
    // the meshes stand at a whole kilometre near the eye, so that an instance's own numbers stay small
    const ox = Math.round(x / 1000) * 1000, oz = Math.round(z / 1000) * 1000;
    for (let s = 0; s < shapes.length; s++) if (shapes[s]) shapes[s].n = 0;
    used.length = 0;
    for (const cell of seen) for (let k = 0; k < cell.kinds; k++) {
      const shape = cell.runs[k * 2];
      if (shape >= count.length) continue;
      if (count[shape] === 0) used.push(shape);
      count[shape] += cell.runs[k * 2 + 1];
    }
    stats.instances = stats.triangles = 0; stats.calls = used.length;
    for (const shape of used) {
      const one = meshOf(shape, count[shape]);
      one.mesh.position.set(ox, 0, oz);
      one.mesh.updateMatrix();
      stats.instances += count[shape];
      stats.triangles += count[shape] * one.triangles;
      count[shape] = 0;
    }
    for (const cell of seen) {
      const mx = cell.x - ox, mz = cell.z - oz;
      for (let k = 0, from = 0; k < cell.kinds; k++) {
        const n = cell.runs[k * 2 + 1], one = shapes[cell.runs[k * 2]], m = one.mesh.instanceMatrix.array, c = one.mesh.instanceColor.array;
        for (let i = from * 16, o = one.n * 16, end = (from + n) * 16; i < end; i++) m[o++] = cell.m[i];
        for (let i = from * 3, o = one.n * 3, end = (from + n) * 3; i < end; i++) c[o++] = cell.c[i];
        for (let i = 0, o = one.n * 16 + 12; i < n; i++, o += 16) { m[o] += mx; m[o + 2] += mz; }
        one.n += n;
        from += n;
      }
    }
    for (let s = 0; s < shapes.length; s++) {
      const one = shapes[s];
      if (!one) continue;
      one.mesh.visible = one.n > 0;
      if (one.n === 0) continue;
      one.mesh.count = one.n;
      for (const [attribute, size] of [[one.mesh.instanceMatrix, 16], [one.mesh.instanceColor, 3]]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, one.n * size);
        attribute.needsUpdate = true;
      }
    }
  }

  function update(x, z, view, budgetMs) {
    if (!on || !(x === x && z === z)) return 0;
    const moved = !(Math.abs(x - lastX) < STEP_M && Math.abs(z - lastZ) < STEP_M);
    if (!moved && !stale && view.yaw === lastYaw && view.half === lastHalf) return 0;
    since++;
    round++;
    const reach = rangeM + STEP_M, start = performance.now();
    const cx0 = Math.floor(x / CELL_M), cz0 = Math.floor(z / CELL_M), most = Math.ceil((reach + AHEAD_M) / CELL_M);
    let missing = 0, unseen = 0;
    seen.length = 0;
    // from the middle outward, first what the view shows: what there is time for is worked out, the rest next frame
    for (let r = 0; r <= most; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i += Math.abs(j) === r ? 1 : 2 * r || 1) {
      const cx = cx0 + i, cz = cz0 + j, d = distance(cx, cz, x, z);
      if (d > reach + AHEAD_M) continue;
      const wanted = d <= reach && shows(cx, cz, x, z, view);
      let cell = cells.get(keyOf(cx, cz));
      if (!cell && (wanted || missing === 0) && performance.now() - start < budgetMs) cell = make(cx, cz);
      if (!cell) { if (wanted) missing++; else unseen++; continue; }
      cell.used = round;
      if (wanted && cell.n > 0) seen.push(cell);
    }
    // (while cells are still being worked out the ring is filled now and then, not every time one is ready)
    if (missing === 0 || since > 8) {
      fill(x, z);
      since = 0;
      lastX = x; lastZ = z; lastYaw = view.yaw; lastHalf = view.half;
    }
    stale = missing + unseen > 0;
    thin();
    stats.cells = cells.size;
    return missing + unseen;
  }
  function forget(x, z) {
    if (x === undefined) for (const [key, cell] of cells) drop(key, cell);
    else {
      const key = keyOf(Math.floor(x / CELL_M), Math.floor(z / CELL_M));
      if (cells.has(key)) drop(key, cells.get(key));
    }
    stale = true;
  }
  function show(visible) {
    on = visible;
    stale = true;
    lastX = Infinity;
    if (!on) for (const one of shapes) if (one) one.mesh.visible = false;
  }
  return { update, forget, show, stats };
}
