// Roads and railways as the world has them: the lines of data/lines.json laid on the ground with their corners
// rounded, and a table that says in a few steps which of them pass near a point. The terrain shader paints from
// the same table (ROADS_GLSL below repeats `near` line for line), the planter keeps trees and houses off the
// carriageway with it and stands the roadside trees along it, and the bridges are sited on its water crossings.
// Plain numbers only: no drawing here.
import { lonToX, latToZ, WORLD_W_M, WORLD_H_M, HALF_W_M, HALF_H_M } from './geo.js';
import { ihash } from './pattern.js';

export const ROAD_GRID_W = 1024;        // the table's cells: about 250 m a side
export const ROAD_GRID_H = 512;
const PIECES_MOST = 2 ** 21;            // more pieces of line than any map has (a cell's number times this is still exact)
export const ROAD_LIST_W = 1024;        // the list picture's width in texels (two texels a piece of line)
export const ROAD_REACH_M = 36;         // everything a road paints or plants lies within this of its middle line
export const ROAD_HALF_M = 4.4;         // asphalt
export const ROAD_SHOULDER_M = 6.0;     // gravel out to here
export const ROAD_VERGE_M = 11;         // mown grass and the ditch out to here
export const RAIL_BED_HALF_M = 2.7;     // ballast
export const RAIL_VERGE_M = 8;
export const RAIL_GAUGE_HALF_M = 0.76;
export const ROADSIDE_M = 15;           // the line of trees beside a road or a railway stands this far from its middle
export const ROADSIDE_HALF_M = 4;       // and is painted this wide either way
export const ROADSIDE_CHUNK_M = 260;    // the trees come and go in stretches this long
export const ROADSIDE_SHARE = 160;      // a stretch has trees when its hash byte is below this (of 256)
const ROAD_BEND_M = 40;                 // a corner is rounded to about this radius, a railway's wider: the lines are the real ones, good to a few metres
const RAIL_BEND_M = 120;
const BEND_STEP_RAD = 0.14;             // a bend is drawn as pieces that each turn this much
const CELL_W_M = WORLD_W_M / ROAD_GRID_W, CELL_H_M = WORLD_H_M / ROAD_GRID_H;

/** A line's corners rounded off: points [[x, z], ...] in, more points out. A corner too tight to round is kept. */
export function roundCorners(points, radiusM) {
  if (points.length < 3) return points.slice();
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const ux = (b[0] - a[0]) / ab, uz = (b[1] - a[1]) / ab, vx = (c[0] - b[0]) / bc, vz = (c[1] - b[1]) / bc;
    const theta = Math.acos(Math.max(-1, Math.min(1, ux * vx + uz * vz)));
    const tan = Math.tan(theta / 2);
    // the bend takes at most a little under half of each of the two straights it joins
    const reach = Math.min(radiusM * tan, 0.45 * ab, 0.45 * bc);
    const radius = reach / tan;
    if (theta < 0.03 || !(radius >= 15)) { out.push(b); continue; }
    const turn = ux * vz - uz * vx > 0 ? 1 : -1;
    const startX = b[0] - ux * reach, startZ = b[1] - uz * reach;
    const midX = startX - uz * turn * radius, midZ = startZ + ux * turn * radius;
    const pieces = Math.ceil(theta / BEND_STEP_RAD);
    for (let k = 0; k <= pieces; k++) {
      const phi = turn * theta * k / pieces, cos = Math.cos(phi), sin = Math.sin(phi);
      const rx = startX - midX, rz = startZ - midZ;
      out.push([midX + rx * cos - rz * sin, midZ + rx * sin + rz * cos]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** True when some part of a piece of line lies inside a box (the slab test, one axis at a time). */
function touchesBox(x0, z0, x1, z1, left, top, right, bottom) {
  let from = 0, to = 1;
  const dx = x1 - x0, dz = z1 - z0;
  if (dx === 0) { if (x0 < left || x0 > right) return false; } else {
    const a = (left - x0) / dx, b = (right - x0) / dx;
    from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
  }
  if (dz === 0) { if (z0 < top || z0 > bottom) return false; } else {
    const a = (top - z0) / dz, b = (bottom - z0) / dz;
    from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
  }
  return from <= to;
}

/** True when the stretch of trees on one side of a line (side 0 or 1) at `alongM` metres from its start stands. */
export function roadsideStands(line, side, alongM) {
  return (ihash(line * 2 + side, Math.floor(alongM / ROADSIDE_CHUNK_M)) & 255) < ROADSIDE_SHARE;
}

/**
 * createRoads(lines) -> the roads of the world. lines: data/lines.json as loaded, { roads: [[[lon, lat], ...]],
 * rails: [...] }, or null for a world without any.
 *   count, x0, z0, x1, z1, along, line, rail: every piece of line; `along` is how far its start is from the start
 *     of its line (m), `line` the number of the line, `rail` 1 for a railway
 *   cells (Uint16, four a cell: where its pieces start in the list, low and high half; how many are roads; how
 *     many railways), list (Float32, two texels a piece: x0 z0 x1 z1, then along and line), listRows: the table
 *     as the shader reads it
 *   near(x, z, out) -> out { road, rail: metres to the nearest middle line of each, Infinity when none is
 *     within ROAD_REACH_M; roadPiece, railPiece: which piece, or -1 }
 *   clear(x, z, roadM, railM) -> true when no road's middle is within roadM and no railway's within railM
 *     (neither more than ROAD_REACH_M)
 *   piecesIn(x0, z0, x1, z1, out) -> out, an array filled with every piece that may come within ROAD_REACH_M
 *     of the box
 */
export function createRoads(lines) {
  const px0 = [], pz0 = [], px1 = [], pz1 = [], pAlong = [], pLine = [], pRail = [];
  let lineCount = 0;
  function lay(lonLat, rail) {
    let points = [];
    for (const p of lonLat) {
      const x = lonToX(p[0]), z = latToZ(p[1]);
      const last = points[points.length - 1];
      if (!last || Math.hypot(x - last[0], z - last[1]) > 2) points.push([x, z]);
    }
    points = roundCorners(points, rail ? RAIL_BEND_M : ROAD_BEND_M);
    const line = lineCount++;
    let along = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i], b = points[i + 1];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (touchesBox(a[0], a[1], b[0], b[1], -HALF_W_M, -HALF_H_M, HALF_W_M, HALF_H_M)) {
        px0.push(a[0]); pz0.push(a[1]); px1.push(b[0]); pz1.push(b[1]); pAlong.push(along); pLine.push(line); pRail.push(rail ? 1 : 0);
      }
      along += length;
    }
  }
  if (lines) {
    for (const line of lines.roads || []) lay(line, false);
    for (const line of lines.rails || []) lay(line, true);
  }
  const count = px0.length;
  const x0 = Float64Array.from(px0), z0 = Float64Array.from(pz0), x1 = Float64Array.from(px1), z1 = Float64Array.from(pz1);
  const along = Float64Array.from(pAlong), line = Int32Array.from(pLine), rail = Uint8Array.from(pRail);

  // which pieces pass within reach of each cell: one number per meeting, sorted by cell, roads before railways
  const meetings = [];
  for (let i = 0; i < count; i++) {
    const ia = Math.max(0, Math.floor((Math.min(x0[i], x1[i]) - ROAD_REACH_M + HALF_W_M) / CELL_W_M));
    const ib = Math.min(ROAD_GRID_W - 1, Math.floor((Math.max(x0[i], x1[i]) + ROAD_REACH_M + HALF_W_M) / CELL_W_M));
    const ja = Math.max(0, Math.floor((Math.min(z0[i], z1[i]) - ROAD_REACH_M + HALF_H_M) / CELL_H_M));
    const jb = Math.min(ROAD_GRID_H - 1, Math.floor((Math.max(z0[i], z1[i]) + ROAD_REACH_M + HALF_H_M) / CELL_H_M));
    for (let j = ja; j <= jb; j++) {
      for (let k = ia; k <= ib; k++) {
        const left = k * CELL_W_M - HALF_W_M - ROAD_REACH_M, top = j * CELL_H_M - HALF_H_M - ROAD_REACH_M;
        if (!touchesBox(x0[i], z0[i], x1[i], z1[i], left, top, left + CELL_W_M + 2 * ROAD_REACH_M, top + CELL_H_M + 2 * ROAD_REACH_M)) continue;
        meetings.push(((j * ROAD_GRID_W + k) * 2 + rail[i]) * PIECES_MOST + i);
      }
    }
  }
  meetings.sort((a, b) => a - b);
  const cells = new Uint16Array(ROAD_GRID_W * ROAD_GRID_H * 4);
  const listRows = Math.max(1, Math.ceil(meetings.length * 2 / ROAD_LIST_W));
  const list = new Float32Array(ROAD_LIST_W * listRows * 4);
  const pieceAt = new Int32Array(meetings.length);
  let busiest = 0;
  for (let m = 0; m < meetings.length; m++) {
    const piece = meetings[m] % PIECES_MOST, key = Math.floor(meetings[m] / PIECES_MOST);
    const cell = key >> 1;
    pieceAt[m] = piece;
    if (cells[cell * 4 + 2] + cells[cell * 4 + 3] === 0) { cells[cell * 4] = m & 0xffff; cells[cell * 4 + 1] = m >>> 16; }
    cells[cell * 4 + 2 + (key & 1)]++;
    busiest = Math.max(busiest, cells[cell * 4 + 2] + cells[cell * 4 + 3]);
    list.set([x0[piece], z0[piece], x1[piece], z1[piece], along[piece], line[piece], 0, 0], m * 8);
  }

  function near(x, z, out) {
    out.road = Infinity; out.rail = Infinity; out.roadPiece = -1; out.railPiece = -1;
    const i = Math.floor((x + HALF_W_M) / CELL_W_M), j = Math.floor((z + HALF_H_M) / CELL_H_M);
    if (i < 0 || j < 0 || i >= ROAD_GRID_W || j >= ROAD_GRID_H) return out;
    const c = (j * ROAD_GRID_W + i) * 4;
    const roadsHere = cells[c + 2], n = roadsHere + cells[c + 3];
    if (n === 0) return out;
    const start = cells[c] + cells[c + 1] * 65536;
    let road = Infinity, railD = Infinity;
    for (let k = 0; k < n; k++) {
      const p = pieceAt[start + k];
      const abx = x1[p] - x0[p], abz = z1[p] - z0[p], apx = x - x0[p], apz = z - z0[p];
      let t = (apx * abx + apz * abz) / (abx * abx + abz * abz);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = apx - abx * t, ez = apz - abz * t, d = ex * ex + ez * ez;
      if (k < roadsHere) { if (d < road) { road = d; out.roadPiece = p; } } else if (d < railD) { railD = d; out.railPiece = p; }
    }
    out.road = Math.sqrt(road); out.rail = Math.sqrt(railD);
    if (out.road > ROAD_REACH_M) { out.road = Infinity; out.roadPiece = -1; }
    if (out.rail > ROAD_REACH_M) { out.rail = Infinity; out.railPiece = -1; }
    return out;
  }
  const probe = {};
  function clear(x, z, roadM, railM) {
    near(x, z, probe);
    return probe.road >= roadM && probe.rail >= railM;
  }
  const stamp = new Int32Array(count);
  let round = 0;
  function piecesIn(left, top, right, bottom, out) {
    out.length = 0;
    round++;
    const ia = Math.max(0, Math.floor((left + HALF_W_M) / CELL_W_M)), ib = Math.min(ROAD_GRID_W - 1, Math.floor((right + HALF_W_M) / CELL_W_M));
    const ja = Math.max(0, Math.floor((top + HALF_H_M) / CELL_H_M)), jb = Math.min(ROAD_GRID_H - 1, Math.floor((bottom + HALF_H_M) / CELL_H_M));
    for (let j = ja; j <= jb; j++) {
      for (let i = ia; i <= ib; i++) {
        const c = (j * ROAD_GRID_W + i) * 4;
        const n = cells[c + 2] + cells[c + 3], start = cells[c] + cells[c + 1] * 65536;
        for (let k = 0; k < n; k++) {
          const p = pieceAt[start + k];
          if (stamp[p] !== round) { stamp[p] = round; out.push(p); }
        }
      }
    }
    return out;
  }
  return { count, lineCount, x0, z0, x1, z1, along, line, rail, cells, list, listRows, busiest, near, clear, piecesIn };
}

/**
 * Where the lines cross water: [{ ax, az, bx, bz, lengthM, rail }], bank to bank along the line. isWater(x, z)
 * is the map's. Two stretches of water with less than `joinM` of land between them are one crossing; crossings
 * shorter than minM or longer than maxM are left out (a culvert needs no bridge, and no bridge is that long:
 * on this map that leaves two lines ending at the shore, the road along the spit at Zatoka, which the map's
 * water swallows for 9 km, and the railway that the coarse line carries 7 km across the bay by Odesa port).
 */
export function findCrossings(roads, isWater, minM = 30, maxM = 3000, joinM = 150) {
  const STEP_M = 10;
  const out = [];
  let open = null, lastLine = -1, dryM = 0;
  const close = () => {
    if (open && open.lengthM >= minM && open.lengthM <= maxM) out.push(open);
    open = null;
  };
  for (let p = 0; p < roads.count; p++) {
    if (roads.line[p] !== lastLine) { close(); lastLine = roads.line[p]; dryM = 0; }
    const dx = roads.x1[p] - roads.x0[p], dz = roads.z1[p] - roads.z0[p], length = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.round(length / STEP_M));
    for (let k = 0; k < steps; k++) {
      const x = roads.x0[p] + dx * (k + 0.5) / steps, z = roads.z0[p] + dz * (k + 0.5) / steps;
      if (isWater(x, z)) {
        // each look stands for half a step either way along the line, so one wet look is already a crossing
        const hx = dx / steps / 2, hz = dz / steps / 2;
        if (!open) open = { ax: x - hx, az: z - hz, bx: x, bz: z, lengthM: 0, rail: roads.rail[p] === 1 };
        open.bx = x + hx; open.bz = z + hz;
        open.lengthM = Math.hypot(open.bx - open.ax, open.bz - open.az);
        dryM = 0;
      } else if (open) {
        dryM += length / steps;
        if (dryM > joinM) close();
      }
    }
  }
  close();
  return out;
}

const glsl = n => (Number.isInteger(n) ? n + '.0' : String(n));

/**
 * `near` for the shader. It needs `uniform highp usampler2D tRoadCells; uniform highp sampler2D tRoadList;`, the
 * WORLD constant and pattern.js's `ihash` before it.
 *   roadsAt(p, road, roadDir, rail, railDir): for the nearest road and the nearest railway, x: metres from the
 *   middle line (left of its direction is positive; 1e4 when none is near), y: metres along the line, z: the
 *   line's number; and the direction it runs in.
 */
export const ROADS_GLSL = /* glsl */`
void roadsAt(vec2 p,out vec3 road,out vec2 roadDir,out vec3 rail,out vec2 railDir){
  road=vec3(1e4,0.0,0.0);rail=road;roadDir=vec2(1.0,0.0);railDir=roadDir;
  vec2 g=(p/WORLD+0.5)*vec2(${glsl(ROAD_GRID_W)},${glsl(ROAD_GRID_H)});
  if(g.x<0.0||g.y<0.0||g.x>=${glsl(ROAD_GRID_W)}||g.y>=${glsl(ROAD_GRID_H)})return;
  uvec4 c=texelFetch(tRoadCells,ivec2(g),0);
  uint n=c.b+c.a;
  if(n==0u)return;
  int start=int(c.r+(c.g<<16u))*2;
  float bestRoad=1e9,bestRail=1e9;
  vec4 roadPiece=vec4(0.0),railPiece=vec4(0.0);
  int roadAt=0,railAt=0;
  for(uint k=0u;k<n;k++){
    int i=start+int(k)*2;
    vec4 s=texelFetch(tRoadList,ivec2(i&${ROAD_LIST_W - 1},i/${ROAD_LIST_W}),0);
    vec2 ab=s.zw-s.xy,ap=p-s.xy;
    vec2 e=ap-ab*clamp(dot(ap,ab)/dot(ab,ab),0.0,1.0);
    float d=dot(e,e);
    if(k<c.b){if(d<bestRoad){bestRoad=d;roadPiece=s;roadAt=i;}}
    else if(d<bestRail){bestRail=d;railPiece=s;railAt=i;}
  }
  if(bestRoad<${glsl(ROAD_REACH_M * ROAD_REACH_M)}){
    vec2 ab=roadPiece.zw-roadPiece.xy,ap=p-roadPiece.xy;
    float len=length(ab);
    vec4 more=texelFetch(tRoadList,ivec2((roadAt+1)&${ROAD_LIST_W - 1},(roadAt+1)/${ROAD_LIST_W}),0);
    roadDir=ab/len;
    road=vec3(sqrt(bestRoad)*(roadDir.x*ap.y-roadDir.y*ap.x<0.0?-1.0:1.0),more.x+clamp(dot(ap,roadDir),0.0,len),more.y);
  }
  if(bestRail<${glsl(ROAD_REACH_M * ROAD_REACH_M)}){
    vec2 ab=railPiece.zw-railPiece.xy,ap=p-railPiece.xy;
    float len=length(ab);
    vec4 more=texelFetch(tRoadList,ivec2((railAt+1)&${ROAD_LIST_W - 1},(railAt+1)/${ROAD_LIST_W}),0);
    railDir=ab/len;
    rail=vec3(sqrt(bestRail)*(railDir.x*ap.y-railDir.y*ap.x<0.0?-1.0:1.0),more.x+clamp(dot(ap,railDir),0.0,len),more.y);
  }
}
`;
