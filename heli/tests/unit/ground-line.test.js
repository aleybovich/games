// The ground war's line: one line from edge to edge that never crosses itself, whoever it says holds a place, and the held layer
// painted from it. What needs a region's real map is asked in a process of its own (ground-map.mjs), since a process has one region.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { frontLineOf, heldByThem, lineOf, newWar, newsOf, paintHeld, stepWar, versionOf } from '../../js/model/ground/index.js';
import { landOf } from '../../js/model/ground/land.js';
import { LEVELS, STEPS, packGround, packMesh, readLanes } from '../../js/model/ground/lanes.js';
import { FRONT_IDS, crossingOf, fromEdge, frontOf, lanesOf, sideOf } from './ground-helpers.mjs';

const cellOf = (id, c, r) => { const { gridW, gridH, worldWM, worldHM } = lanesOf(id); return [(c + 0.5) / gridW * worldWM - worldWM / 2, (r + 0.5) / gridH * worldHM - worldHM / 2]; };
/** Checks a region's line: ends on the edge, no crossing, no spikes. */
function sound(war, id, when) {
  const line = lineOf(war, id), front = frontLineOf(war, id);
  for (const end of [line[0], line[line.length - 1]]) assert.ok(Math.abs(fromEdge(id, end)) < 1, `${id} ${when}: ends ${fromEdge(id, end).toFixed(0)} m from the edge`);
  assert.equal(crossingOf(line), null, `${id} ${when}: crosses itself`);
  // a spike: there and back again within one point
  let spikes = 0;
  for (let i = 1; i + 1 < front.length; i++) {
    const [a, b, c] = [front[i - 1], front[i], front[i + 1]], u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(...u), lv = Math.hypot(...v);
    if (lu > 300 && lv > 300 && (u[0] * v[0] + u[1] * v[1]) / lu / lv < -0.8) spikes += 1;
  }
  assert.equal(spikes, 0, `${id} ${when}: ${spikes} spikes`);
}

test('the line runs from edge to edge and never crosses itself, over 90 days and wherever the lanes stand', () => {
  for (let seed = 1; seed <= 3; seed++) {
    const war = newWar(seed);
    for (let d = 0; d <= 90; d += 3) { for (const id of FRONT_IDS) sound(war, id, `seed ${seed} day ${d}`); stepWar(war, 72); }
  }
  // lanes thrown about as no war would do it: still one line
  const war = newWar(1);
  for (let round = 0; round < 12; round++) for (const id of FRONT_IDS) {
    const front = frontOf(war, id), { list } = landOf(id);
    list.forEach((own, l) => { const wave = Math.sin(l * 0.7 + round * 1.9) * 0.5 + 0.5; Object.assign(front.lanes[l], { at: own.ends[0] * 0.6 + (own.ends[1] - own.ends[0]) * 0.6 * wave, shown: undefined, op: undefined }); });
    front.version += 1;
    const line = lineOf(war, id);
    assert.equal(crossingOf(line), null, `${id} round ${round}`);
    for (const end of [line[0], line[line.length - 1]]) assert.ok(Math.abs(fromEdge(id, end)) < 1);
  }
});

test('columns never cross: every field of the lanes between two columns and two steps is the right way round', () => {
  for (const id of FRONT_IDS) {
    const { columns, perLane, count, ends, onColumn } = lanesOf(id), at = (c, s) => onColumn(c, s, [0, 0]);
    let way = 0, wrong = 0;
    for (let c = 0; c + 1 < columns; c++) for (let k = 0; k + 1 < LEVELS.length; k++) {
      const [lo, hi] = ends[Math.min(count - 1, Math.floor(c / perLane))];
      if (LEVELS[k] < lo || LEVELS[k + 1] > hi) continue;
      const p = at(c, LEVELS[k]), q = at(c + 1, LEVELS[k]), r = at(c + 1, LEVELS[k + 1]), s = at(c, LEVELS[k + 1]);
      way ||= Math.sign(sideOf(p, q, s));
      for (const v of [sideOf(p, q, s), sideOf(q, r, p), sideOf(r, s, q), sideOf(s, p, r)]) if (v * way <= 0) wrong += 1;
    }
    assert.equal(wrong, 0, id);
  }
});

test('who holds a place agrees with the line and with the painted layer', () => {
  for (const id of FRONT_IDS) {
    const war = newWar(12), { gridW, gridH } = lanesOf(id), layer = new Uint8Array(gridW * gridH);
    stepWar(war, 24 * 25);
    paintHeld(war, id, layer);
    let wrong = 0;
    for (let i = 0; i < 30000; i++) { const c = (i * 7919) % gridW, r = (i * 104729 + Math.floor(i / 7)) % gridH; if (heldByThem(war, id, ...cellOf(id, c, r)) !== layer[r * gridW + c] > 127) wrong += 1; }
    assert.equal(wrong, 0, `${id}: ${wrong} of 30,000 cells`);
    // a step to either side of the line is on either side of the line
    const line = frontLineOf(war, id), ours = [];
    for (let i = 3; i + 4 < line.length; i += 2) {
      const [a, b] = [line[i], line[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 200) continue;
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n = [-(b[1] - a[1]) / l * 25, (b[0] - a[0]) / l * 25];
      const left = heldByThem(war, id, m[0] - n[0], m[1] - n[1]), right = heldByThem(war, id, m[0] + n[0], m[1] + n[1]);
      assert.notEqual(left, right, `${id} piece ${i}`);
      ours.push(right);
    }
    assert.ok(ours.length > 40 && new Set(ours).size === 1, `${id}: they are always to the same hand`);
  }
});

test('painting what has changed since a version leaves the same layer as painting all of it', () => {
  for (const id of FRONT_IDS) {
    const war = newWar(2), { gridW, gridH } = lanesOf(id), kept = new Uint8Array(gridW * gridH), whole = new Uint8Array(gridW * gridH);
    let since = paintHeld(war, id, kept, 0).version, parts = 0, cells = 0;
    assert.equal(paintHeld(war, id, kept, since), null, 'nothing has changed');
    for (let h = 0; h < 24 * 14; h++) {
      stepWar(war, 1);
      newsOf(war);
      const done = paintHeld(war, id, kept, since);
      if (!done) continue;
      for (const box of done.boxes) { cells += (box.x1 - box.x0 + 1) * (box.z1 - box.z0 + 1); assert.ok(box.x0 >= done.x0 && box.x1 <= done.x1 && box.z0 >= done.z0 && box.z1 <= done.z1); }
      since = done.version;
      parts += 1;
      if (h % 24 === 5) { paintHeld(war, id, whole, 0); assert.ok(Buffer.compare(Buffer.from(kept.buffer), Buffer.from(whole.buffer)) === 0, `${id} hour ${h}`); }
    }
    paintHeld(war, id, whole, 0);
    assert.ok(Buffer.compare(Buffer.from(kept.buffer), Buffer.from(whole.buffer)) === 0, `${id}: at the end`);
    assert.equal(since, versionOf(war, id));
    assert.ok(parts > 5 && cells / parts < gridW * gridH / 8, `${id}: ${parts} parts of ${Math.round(cells / parts)} cells`);
    // after a long time nobody painted, all of it
    stepWar(war, 24 * 40);
    const late = paintHeld(war, id, kept, since);
    paintHeld(war, id, whole, 0);
    assert.ok(late && Buffer.compare(Buffer.from(kept.buffer), Buffer.from(whole.buffer)) === 0, `${id}: after forty days`);
  }
});

test('the baked lanes: enough of them, small enough, and packing gives back what was packed', async () => {
  const { statSync } = await import('node:fs');
  for (const id of FRONT_IDS) {
    const { count, villages, ends } = lanesOf(id);
    assert.ok(count >= 24 && count <= 48, `${id}: ${count} lanes`);
    assert.ok(statSync(new URL(`../../js/regions/${id}/lanes.js`, import.meta.url)).size <= 60 * 1024, id);
    assert.ok(villages.length > 60 && villages.every(([name]) => /^[A-Z][A-Za-z -]+$/.test(name)), id);
    assert.ok(ends.every(([a, b]) => a <= 0 && b >= 15));
  }
  const mesh = [0, 1, 2].map(c => LEVELS.map(level => [c * 900 - 100000, level * 490 + c * 10])), ground = [0, 1, 2].map(k => ({ water: k / 2, crossing: 0, wood: 0.4, built: 0, road: 1, height: 5 }));
  const read = readLanes({ id: 'x', mesh: packMesh(mesh), laneColumns: 2, ends: [[-50, 50]], ground: [packGround(ground)], coast: [], villages: [], sites: [], theirs: 1, worldWM: 2e5, worldHM: 1e5, gridW: 10, gridH: 10 });
  mesh.forEach((points, c) => LEVELS.forEach((level, k) => assert.deepEqual([...read.onColumn(c, level, [0, 0])], points[k])));
  const { column, step } = read.locate(-100000 + 450, 490 * 7);
  assert.ok(Math.abs(column - 0.5) < 0.05 && Math.abs(step - 7) < 0.1);
  assert.ok(read.ground[0][2].water === 1 && read.ground[0][0].water === 0 && read.ground[0][1].road === 1 && read.stepM[0].length === STEPS * 2);
});

for (const id of FRONT_IDS) test(`on the real map of ${id}: the first day's line, and dry ground for whatever stands there`, () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./ground-map.mjs', import.meta.url)), id], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});
test('a layer that is far behind is painted right too, with more changes in between than are remembered', () => {
  for (const id of FRONT_IDS) {
    const war = newWar(1), { gridW, gridH } = lanesOf(id), kept = [];
    for (let h = 0; h < 58.25; h += 0.25) {
      stepWar(war, 0.25, id);
      if (kept.length && versionOf(war, id) === kept.at(-1)[0]) continue;
      const layer = new Uint8Array(gridW * gridH);
      paintHeld(war, id, layer, 0);
      kept.push([versionOf(war, id), layer]);
    }
    const whole = new Uint8Array(gridW * gridH);
    paintHeld(war, id, whole, 0);
    for (const [version, layer] of kept) { paintHeld(war, id, layer, version); assert.ok(Buffer.compare(layer, whole) === 0, `${id} from ${version} to ${versionOf(war, id)}`); }
  }
});
