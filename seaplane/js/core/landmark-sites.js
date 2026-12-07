'use strict';
/* js/core/landmark-sites.js: Where the rare landmarks stand: a lighthouse on a headland, sea stacks off a rocky
   coast, a waterfall off a cliff into the fjord, a glacier tongue down a valley into the water, a shipwreck on a
   beach, an abandoned cannery on stilts, a hot spring on a hillside.

   Pure search over a terrain height function: no THREE, no DOM, no globals. Like js/core/cabin-sites.js it runs on
   the main thread, in the terrain worker (which gets it as source text, createLandmarkSearch.toString()) and in
   Node tests, so everything lives inside one factory and uses nothing from outside it.

   The rule in short (docs/ARCHITECTURE.md 4.7):
   1. A chunk may hold a landmark when its hash beats those of the twelve chunks within two steps of it, and it is
      not a chunk that may hold a cabin: one chunk in sixteen, never two near each other.
   2. Every kind looks along the chunk's shoreline (the hot spring: over its land) for the spot that suits it best.
      Of the kinds the chunk suits one is drawn by the chunk's hash, the ones the terrain seldom suits (a headland
      for a lighthouse, a beach for a wreck, an open rocky coast for stacks) with more weight, so the kinds are
      shared out fairly evenly.
   3. Nothing that stands in the water is put where the pilot takes off from home (the `keepOut` capsules).
   The answer depends only on the chunk coordinates: every level of detail and both threads agree. */

/**
 * heightAt(x, z) -> terrain height in metres (negative = sea bed). mayHaveCabin(cx, cz) -> the chunk may hold a cabin
 * (cabin-sites.js). keepOut: capsules { ax, az, bx, bz, r } in world metres that stay free of anything in the water.
 * Returns { rule, kinds, findLandmark, chunkMayHaveLandmark, keepsClearOfLandmark }.
 */
function createLandmarkSearch(heightAt, mayHaveCabin, keepOut) {
  const KINDS = ['lighthouse', 'wreck', 'stacks', 'glacier', 'waterfall', 'hotspring', 'cannery'];
  // the weight of each kind in the draw among the kinds a chunk suits: the kinds the terrain seldom suits weigh more
  const KIND_WEIGHTS = { lighthouse: 6, wreck: 1.6, stacks: 1.6, glacier: 1, waterfall: 0.8, hotspring: 0.8, cannery: 0.8 };
  const RULE = Object.freeze({
    gateSalt: 0x1a2d, // changes which chunks win the comparison with their neighbours
    kindSalt: 0x77c1, // changes the chunk's own random numbers (its kind, the stacks' places, the wreck's lean)
    gateReach: 2, // a chunk's hash must beat every chunk within this many steps (|dx| + |dz|)
    scanStepM: 50, // spacing of the grid that looks for the shoreline
    edgeMarginM: 80, // a landmark stays this far inside its chunk (so one chunk owns all of it)
    shoreProbeM: 8, // half the baseline used to measure which way the shore faces

    /* lighthouse: on a headland, open sea most of the way round */
    lightInlandM: 22, // from the waterline to the tower
    lightMinGroundM: 3,
    lightMaxGroundM: 45,
    lightMaxReliefM: 5, // under the tower
    lightRays: 16,
    lightReachM: 320,
    lightStepM: 40,
    lightMinOpen: 0.38, // share of the rays that meet no land
    lightHeightM: 21, // plinth to gallery

    /* sea stacks: rock pillars in open water off a steep coast */
    stacksMarginM: 165, // farther inside the chunk than the rest: a neighbour's taxi lane never reaches them
    stacksOffshoreMinM: 55,
    stacksOffshoreMaxM: 125,
    stacksMinDepthM: 2.5,
    stacksMaxDepthM: 30,
    stacksCoastRiseM: 14, // the coast behind rises this much within stacksCoastBackM
    stacksCoastBackM: 70,
    stacksMinOpen: 0.4,
    stacksCount: 4,
    stacksSpreadM: 42,
    stacksMinRadiusM: 5,
    stacksMaxRadiusM: 10,
    stacksMinHeightM: 17,
    stacksMaxHeightM: 40,

    /* waterfall: a cliff straight above the water */
    fallStepM: 8, // spacing of the profile inland from the waterline
    fallMaxRunM: 190, // the lip is looked for this far inland
    fallMinDropM: 55,
    fallMaxDropM: 170,
    fallMinSlope: 0.72, // drop over run from the lip to the water
    fallWidthM: 14,

    /* glacier: a tongue of ice down a valley into the water */
    iceStepM: 35,
    iceMinSteps: 9,
    iceMaxSteps: 26,
    iceTurnDeg: 50, // the valley is followed within this much of the way it was going
    iceMinTopM: 210, // the upper end is at least this high
    iceMinRiseM: 1, // per step: the valley keeps climbing
    iceMinHalfWidthM: 26,
    iceMaxHalfWidthM: 85,
    iceBankM: 22, // the valley side is where the ground is this much above its floor
    iceBergs: 5,

    /* shipwreck: aground on a gentle beach */
    wreckLengthM: 46,
    wreckBeamM: 8,
    wreckOffshoreM: 5, // waterline to the keel line
    wreckMaxBeachM: 4.5, // ground 18 m inland is lower than this
    wreckMinBedM: -4.5, // sea bed 22 m out is no deeper than this
    wreckMaxAlongM: 3.2, // the beach is this level along the ship

    /* cannery: a long shed on piles over the water */
    canneryWidthM: 30, // along the shore
    canneryDepthM: 12,
    canneryMinDepthM: 1.2, // water under its seaward edge
    canneryMaxDepthM: 9,
    canneryMinBankM: 1.5, // ground 9 m inland
    canneryMaxBankM: 14,
    canneryFloorM: 2.6,

    /* hot spring: a pool on a bench of a hillside, within sight of the water */
    springMinGroundM: 25,
    springMaxGroundM: 210,
    springRadiusM: 15,
    springMaxReliefM: 7, // across the pool
    springClearRadiusM: 34, // no trees this close
  });

  const BISECTION_STEPS = 9;
  const CACHE_MAX = 800;
  const cache = new Map(); // "cx,cz,size" -> landmark or null

  /* ---------- which chunks are searched ---------- */

  function chunkHash(cx, cz, salt) {
    let h = Math.imul(cx, 0x9e3779b1) ^ Math.imul(cz, 0x85ebca77) ^ salt;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return (h ^ (h >>> 15)) >>> 0;
  }

  /** True for about one chunk in sixteen: its hash beats every chunk within gateReach steps, and it holds no cabin. */
  function chunkMayHaveLandmark(cx, cz) {
    if (mayHaveCabin && mayHaveCabin(cx, cz)) return false;
    const own = chunkHash(cx, cz, RULE.gateSalt);
    const reach = RULE.gateReach;
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const steps = Math.abs(dx) + Math.abs(dz);
        if (steps === 0 || steps > reach) continue;
        if (chunkHash(cx + dx, cz + dz, RULE.gateSalt) >= own) return false;
      }
    }
    return true;
  }

  /* ---------- small helpers ---------- */

  /** A repeatable number in [0, 1) for the chunk and an index. */
  function chunkRandom(cx, cz, index) {
    return chunkHash(cx + index * 131, cz - index * 173, RULE.kindSalt ^ (index * 0x9e37)) / 4294967296;
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function insideChunk(x, z, cx, cz, sizeM, marginM) {
    const localX = x - cx * sizeM;
    const localZ = z - cz * sizeM;
    return localX >= marginM && localX <= sizeM - marginM && localZ >= marginM && localZ <= sizeM - marginM;
  }

  function distanceToSegment(px, pz, ax, az, bx, bz) {
    const abX = bx - ax;
    const abZ = bz - az;
    const lengthSq = abX * abX + abZ * abZ;
    const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * abX + (pz - az) * abZ) / lengthSq)) : 0;
    return Math.hypot(px - ax - abX * t, pz - az - abZ * t);
  }

  /** True when x,z (with `radiusM` around it) is clear of every keep-out capsule. */
  function allowedInWater(x, z, radiusM) {
    for (const c of keepOut || []) {
      if (distanceToSegment(x, z, c.ax, c.az, c.bx, c.bz) < c.r + radiusM) return false;
    }
    return true;
  }

  /** Share (0..1) of the directions around x,z that meet no land within reach. */
  function openness(x, z, rays, reachM, stepM) {
    let open = 0;
    for (let k = 0; k < rays; k++) {
      const a = k / rays * Math.PI * 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      let clear = true;
      for (let d = stepM; d <= reachM; d += stepM) {
        if (heightAt(x + dx * d, z + dz * d) > 0) {
          clear = false;
          break;
        }
      }
      if (clear) open++;
    }
    return open / rays;
  }

  /* ---------- the chunk's shoreline ---------- */

  function waterlineBetween(ax, az, bx, bz) {
    let landX = ax;
    let landZ = az;
    let seaX = bx;
    let seaZ = bz;
    for (let i = 0; i < BISECTION_STEPS; i++) {
      const midX = (landX + seaX) / 2;
      const midZ = (landZ + seaZ) / 2;
      if (heightAt(midX, midZ) >= 0) {
        landX = midX;
        landZ = midZ;
      } else {
        seaX = midX;
        seaZ = midZ;
      }
    }
    return { x: (landX + seaX) / 2, z: (landZ + seaZ) / 2 };
  }

  /** Unit vector from the shore at x,z straight out to sea (downhill), or null on level ground. */
  function seawardDirection(x, z) {
    const e = RULE.shoreProbeM;
    const gradX = heightAt(x + e, z) - heightAt(x - e, z);
    const gradZ = heightAt(x, z + e) - heightAt(x, z - e);
    const length = Math.hypot(gradX, gradZ);
    if (length < 1e-6) return null;
    return { dx: -gradX / length, dz: -gradZ / length };
  }

  /** The chunk scanned on a grid: { heights, count, shores: [{ x, z, dx, dz }] } (dx, dz: out to sea). */
  function scanChunk(cx, cz, sizeM) {
    const step = RULE.scanStepM;
    const originX = cx * sizeM;
    const originZ = cz * sizeM;
    const count = Math.round(sizeM / step) + 1;
    const heights = new Float64Array(count * count);
    for (let j = 0; j < count; j++) {
      for (let i = 0; i < count; i++) heights[j * count + i] = heightAt(originX + i * step, originZ + j * step);
    }
    const shores = [];
    const addCrossing = (i, j, i2, j2) => {
      const a = heights[j * count + i];
      const b = heights[j2 * count + i2];
      if ((a >= 0) === (b >= 0)) return;
      const ax = originX + i * step;
      const az = originZ + j * step;
      const bx = originX + i2 * step;
      const bz = originZ + j2 * step;
      const point = a >= 0 ? waterlineBetween(ax, az, bx, bz) : waterlineBetween(bx, bz, ax, az);
      const dir = seawardDirection(point.x, point.z);
      if (dir) shores.push({ x: point.x, z: point.z, dx: dir.dx, dz: dir.dz });
    };
    for (let j = 0; j < count; j++) {
      for (let i = 0; i < count; i++) {
        if (i + 1 < count) addCrossing(i, j, i + 1, j);
        if (j + 1 < count) addCrossing(i, j, i, j + 1);
      }
    }
    return { heights, count, shores, originX, originZ };
  }

  function headingDeg(dx, dz) {
    return (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
  }

  /** What every landmark record has. x,z: where it is (what a pilot flies to); y: the height to look at. */
  function record(kind, cx, cz, x, y, z, more) {
    return Object.assign({ id: cx + ',' + cz, kind, cx, cz, x: round1(x), y: round1(y), z: round1(z) }, more);
  }

  /** The candidate with the highest score among those `make` returns for the chunk's shore points (null: no use). */
  function bestAlongShore(scan, make) {
    let best = null;
    for (const shore of scan.shores) {
      const candidate = make(shore);
      if (candidate && (!best || candidate.score > best.score)) best = candidate;
    }
    return best;
  }

  /* ---------- lighthouse ---------- */

  function groundRange(x, z, reachM) {
    let low = Infinity;
    let high = -Infinity;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const h = heightAt(x + i * reachM, z + j * reachM);
        if (h < low) low = h;
        if (h > high) high = h;
      }
    }
    return { low, high };
  }

  function lighthouseAt(shore, cx, cz, sizeM) {
    const x = shore.x - shore.dx * RULE.lightInlandM;
    const z = shore.z - shore.dz * RULE.lightInlandM;
    if (!insideChunk(x, z, cx, cz, sizeM, RULE.edgeMarginM)) return null;
    const ground = groundRange(x, z, 4);
    if (ground.low < RULE.lightMinGroundM || ground.high > RULE.lightMaxGroundM) return null;
    if (ground.high - ground.low > RULE.lightMaxReliefM) return null;
    const open = openness(x, z, RULE.lightRays, RULE.lightReachM, RULE.lightStepM);
    if (open < RULE.lightMinOpen) return null;
    return { x, z, ground, open, shore, score: open + ground.high / 400 };
  }

  function findLighthouse(scan, cx, cz, sizeM) {
    const best = bestAlongShore(scan, shore => lighthouseAt(shore, cx, cz, sizeM));
    if (!best) return null;
    return record('lighthouse', cx, cz, best.x, best.ground.high + RULE.lightHeightM, best.z, {
      groundLow: round1(best.ground.low),
      groundHigh: round1(best.ground.high),
      heightM: RULE.lightHeightM,
      headingDeg: round1(headingDeg(best.shore.dx, best.shore.dz)),
    });
  }

  /* ---------- sea stacks ---------- */

  function stacksAt(shore, cx, cz, sizeM, offshoreM) {
    const x = shore.x + shore.dx * offshoreM;
    const z = shore.z + shore.dz * offshoreM;
    if (!insideChunk(x, z, cx, cz, sizeM, RULE.stacksMarginM)) return null;
    const bed = heightAt(x, z);
    if (bed > -RULE.stacksMinDepthM || bed < -RULE.stacksMaxDepthM) return null;
    const back = RULE.stacksCoastBackM;
    if (heightAt(shore.x - shore.dx * back, shore.z - shore.dz * back) < RULE.stacksCoastRiseM) return null;
    if (!allowedInWater(x, z, RULE.stacksSpreadM + RULE.stacksMaxRadiusM)) return null;
    const open = openness(x, z, RULE.lightRays, RULE.lightReachM, RULE.lightStepM);
    if (open < RULE.stacksMinOpen) return null;
    return { x, z, shore, score: open };
  }

  /** The pillars around the middle of a group: the tallest near the middle, each standing in water. */
  function stackPillars(centre, cx, cz) {
    const pillars = [];
    for (let i = 0; i < RULE.stacksCount; i++) {
      const angle = (i / RULE.stacksCount + chunkRandom(cx, cz, i + 1) * 0.6) * Math.PI * 2;
      const reach = i === 0 ? 0 : RULE.stacksSpreadM * (0.45 + 0.55 * chunkRandom(cx, cz, i + 11));
      const x = centre.x + Math.cos(angle) * reach;
      const z = centre.z + Math.sin(angle) * reach;
      if (heightAt(x, z) > -1) continue;
      const size = i === 0 ? 1 : 0.35 + 0.5 * chunkRandom(cx, cz, i + 21);
      pillars.push({
        x: round1(x),
        z: round1(z),
        r: round1(RULE.stacksMinRadiusM + (RULE.stacksMaxRadiusM - RULE.stacksMinRadiusM) * size),
        h: round1(RULE.stacksMinHeightM + (RULE.stacksMaxHeightM - RULE.stacksMinHeightM) * size),
        bed: round1(Math.max(-12, heightAt(x, z))),
      });
    }
    return pillars;
  }

  function findStacks(scan, cx, cz, sizeM) {
    const offshore = RULE.stacksOffshoreMinM + (RULE.stacksOffshoreMaxM - RULE.stacksOffshoreMinM) * chunkRandom(cx, cz, 0);
    const best = bestAlongShore(scan, shore => stacksAt(shore, cx, cz, sizeM, offshore));
    if (!best) return null;
    const pillars = stackPillars(best, cx, cz);
    if (pillars.length < 2) return null;
    return record('stacks', cx, cz, best.x, pillars[0].h, best.z, { pillars });
  }

  /* ---------- waterfall ---------- */

  /** The lip of a cliff behind a waterline point: where the steep climb from the water ends. { runM, y } or null. */
  function cliffLip(shore) {
    const step = RULE.fallStepM;
    let lip = null;
    let previous = 0;
    for (let run = step; run <= RULE.fallMaxRunM; run += step) {
      const h = heightAt(shore.x - shore.dx * run, shore.z - shore.dz * run);
      if (h < previous - 2) break; // the ground falls away again: the cliff has ended
      if (h / run < RULE.fallMinSlope) {
        if (lip) break;
      } else if (h >= RULE.fallMinDropM) {
        lip = { runM: run, y: h };
        if (h >= RULE.fallMaxDropM) break;
      }
      previous = h;
    }
    return lip;
  }

  /** How much lower the lip is than the ground to either side of it: water gathers where this is positive. */
  function gullyDepth(shore, lip) {
    const x = shore.x - shore.dx * lip.runM;
    const z = shore.z - shore.dz * lip.runM;
    const side = 30;
    const left = heightAt(x - shore.dz * side, z + shore.dx * side);
    const right = heightAt(x + shore.dz * side, z - shore.dx * side);
    return (left + right) / 2 - lip.y;
  }

  function waterfallAt(shore, cx, cz, sizeM) {
    if (!insideChunk(shore.x, shore.z, cx, cz, sizeM, RULE.edgeMarginM)) return null;
    const lip = cliffLip(shore);
    if (!lip) return null;
    const topX = shore.x - shore.dx * (lip.runM + 40);
    const topZ = shore.z - shore.dz * (lip.runM + 40);
    if (!insideChunk(topX, topZ, cx, cz, sizeM, RULE.edgeMarginM / 2)) return null;
    if (heightAt(shore.x + shore.dx * 30, shore.z + shore.dz * 30) > -2) return null; // it falls into deep water
    return { shore, lip, score: lip.y + 2 * Math.max(-10, Math.min(15, gullyDepth(shore, lip))) };
  }

  function findWaterfall(scan, cx, cz, sizeM) {
    const best = bestAlongShore(scan, shore => waterfallAt(shore, cx, cz, sizeM));
    if (!best) return null;
    const shore = best.shore;
    return record('waterfall', cx, cz, shore.x, best.lip.y / 2, shore.z, {
      dirX: round1(shore.dx * 1000) / 1000,
      dirZ: round1(shore.dz * 1000) / 1000,
      runM: best.lip.runM,
      dropM: round1(best.lip.y),
      widthM: RULE.fallWidthM,
      headingDeg: round1(headingDeg(shore.dx, shore.dz)),
    });
  }

  /* ---------- glacier ---------- */

  /** The next point up the valley from p going `heading` (radians): the lowest ground ahead that still climbs. */
  function upValley(p, heading) {
    const turn = RULE.iceTurnDeg * Math.PI / 180;
    let best = null;
    for (let k = -2; k <= 2; k++) {
      const a = heading + k / 2 * turn;
      const x = p.x + Math.cos(a) * RULE.iceStepM;
      const z = p.z + Math.sin(a) * RULE.iceStepM;
      const y = heightAt(x, z);
      if (y < p.y + RULE.iceMinRiseM) continue;
      // straight on is preferred a little, so the tongue does not zigzag
      const cost = y + Math.abs(k) * 1.5;
      if (!best || cost < best.cost) best = { x, z, y, heading: a, cost };
    }
    return best;
  }

  /** Half the width of the valley floor at p, across `heading`: out to where the ground stands iceBankM above it. */
  function valleyHalfWidth(p, heading) {
    const acrossX = -Math.sin(heading);
    const acrossZ = Math.cos(heading);
    let reach = RULE.iceMaxHalfWidthM;
    for (const side of [-1, 1]) {
      for (let d = 10; d <= RULE.iceMaxHalfWidthM; d += 10) {
        const h = heightAt(p.x + side * acrossX * d, p.z + side * acrossZ * d);
        if (h > p.y + RULE.iceBankM || h < p.y - RULE.iceBankM) {
          reach = Math.min(reach, d);
          break;
        }
      }
    }
    return Math.max(RULE.iceMinHalfWidthM, reach);
  }

  function glacierAt(shore, cx, cz, sizeM) {
    if (!insideChunk(shore.x, shore.z, cx, cz, sizeM, RULE.edgeMarginM)) return null;
    let heading = Math.atan2(-shore.dz, -shore.dx);
    let p = { x: shore.x, z: shore.z, y: 0 };
    const path = [{ x: p.x + shore.dx * 30, z: p.z + shore.dz * 30, w: RULE.iceMinHalfWidthM }, { x: p.x, z: p.z, w: RULE.iceMinHalfWidthM }];
    for (let i = 0; i < RULE.iceMaxSteps; i++) {
      const next = upValley(p, heading);
      if (!next || !insideChunk(next.x, next.z, cx, cz, sizeM, RULE.edgeMarginM)) break;
      p = next;
      heading = next.heading;
      path.push({ x: p.x, z: p.z, w: valleyHalfWidth(p, heading) });
    }
    if (path.length - 2 < RULE.iceMinSteps || p.y < RULE.iceMinTopM) return null;
    if (heightAt(path[0].x, path[0].z) > -1.5) return null; // the snout stands in water
    return { shore, path, topY: p.y, score: p.y + path.length * 4 };
  }

  /** Icebergs in the water off the snout: { x, z, r } each, where the water is deep enough to float one. */
  function icebergs(best, cx, cz) {
    const bergs = [];
    for (let i = 0; i < RULE.iceBergs; i++) {
      const out = 70 + 130 * chunkRandom(cx, cz, i + 31);
      const across = (chunkRandom(cx, cz, i + 41) - 0.5) * 150;
      const x = best.shore.x + best.shore.dx * out - best.shore.dz * across;
      const z = best.shore.z + best.shore.dz * out + best.shore.dx * across;
      const r = 3 + 5 * chunkRandom(cx, cz, i + 51);
      if (heightAt(x, z) > -3 || !allowedInWater(x, z, r)) continue;
      bergs.push({ x: round1(x), z: round1(z), r: round1(r) });
    }
    return bergs;
  }

  function findGlacier(scan, cx, cz, sizeM) {
    const best = bestAlongShore(scan, shore => glacierAt(shore, cx, cz, sizeM));
    if (!best) return null;
    const middle = best.path[Math.floor(best.path.length / 2)];
    return record('glacier', cx, cz, middle.x, heightAt(middle.x, middle.z), middle.z, {
      path: best.path.map(p => ({ x: round1(p.x), z: round1(p.z), w: round1(p.w) })),
      topM: round1(best.topY),
      bergs: icebergs(best, cx, cz).filter(b => insideChunk(b.x, b.z, cx, cz, sizeM, 20)),
      headingDeg: round1(headingDeg(best.shore.dx, best.shore.dz)),
    });
  }

  /* ---------- shipwreck ---------- */

  function wreckAt(shore, cx, cz, sizeM) {
    const x = shore.x + shore.dx * RULE.wreckOffshoreM;
    const z = shore.z + shore.dz * RULE.wreckOffshoreM;
    if (!insideChunk(x, z, cx, cz, sizeM, RULE.edgeMarginM)) return null;
    if (heightAt(shore.x - shore.dx * 18, shore.z - shore.dz * 18) > RULE.wreckMaxBeachM) return null;
    if (heightAt(shore.x + shore.dx * 22, shore.z + shore.dz * 22) < RULE.wreckMinBedM) return null;
    const half = RULE.wreckLengthM / 2;
    let uneven = 0;
    for (const along of [-1, -0.5, 0.5, 1]) {
      uneven = Math.max(uneven, Math.abs(heightAt(x - shore.dz * along * half, z + shore.dx * along * half) - heightAt(x, z)));
    }
    if (uneven > RULE.wreckMaxAlongM || !allowedInWater(x, z, half)) return null;
    return { x, z, shore, score: -uneven };
  }

  function findWreck(scan, cx, cz, sizeM) {
    const best = bestAlongShore(scan, shore => wreckAt(shore, cx, cz, sizeM));
    if (!best) return null;
    const lean = chunkRandom(cx, cz, 3) - 0.5;
    return record('wreck', cx, cz, best.x, 6, best.z, {
      waterAngle: Math.atan2(best.shore.dz, best.shore.dx),
      skewDeg: round1(lean * 36), // how far the hull lies off the line of the beach
      heelDeg: round1(13 + 8 * chunkRandom(cx, cz, 4)), // toward the sea
      lengthM: RULE.wreckLengthM,
      beamM: RULE.wreckBeamM,
      headingDeg: round1(headingDeg(best.shore.dx, best.shore.dz)),
    });
  }

  /* ---------- cannery ---------- */

  function canneryAt(shore, cx, cz, sizeM) {
    if (!insideChunk(shore.x, shore.z, cx, cz, sizeM, RULE.edgeMarginM)) return null;
    const half = RULE.canneryWidthM / 2;
    const out = RULE.canneryDepthM + 3;
    let shallowest = -Infinity;
    let deepest = Infinity;
    for (const along of [-1, 0, 1]) {
      const bed = heightAt(shore.x + shore.dx * out - shore.dz * along * half, shore.z + shore.dz * out + shore.dx * along * half);
      shallowest = Math.max(shallowest, bed);
      deepest = Math.min(deepest, bed);
      const bank = heightAt(shore.x - shore.dx * 9 - shore.dz * along * half, shore.z - shore.dz * 9 + shore.dx * along * half);
      if (bank < RULE.canneryMinBankM || bank > RULE.canneryMaxBankM) return null;
    }
    if (shallowest > -RULE.canneryMinDepthM || deepest < -RULE.canneryMaxDepthM) return null;
    if (!allowedInWater(shore.x + shore.dx * out, shore.z + shore.dz * out, RULE.canneryWidthM)) return null;
    const open = openness(shore.x + shore.dx * 40, shore.z + shore.dz * 40, RULE.lightRays, RULE.lightReachM, RULE.lightStepM);
    return { shore, score: -open - (shallowest - deepest) / 20 };
  }

  function findCannery(scan, cx, cz, sizeM) {
    const best = bestAlongShore(scan, shore => canneryAt(shore, cx, cz, sizeM));
    if (!best) return null;
    const shore = best.shore;
    return record('cannery', cx, cz, shore.x + shore.dx * 6, RULE.canneryFloorM + 6, shore.z + shore.dz * 6, {
      shoreX: round1(shore.x),
      shoreZ: round1(shore.z),
      waterAngle: Math.atan2(shore.dz, shore.dx),
      widthM: RULE.canneryWidthM,
      depthM: RULE.canneryDepthM,
      floorM: RULE.canneryFloorM,
      headingDeg: round1(headingDeg(shore.dx, shore.dz)),
    });
  }

  /* ---------- hot spring ---------- */

  function springAt(x, z, cx, cz, sizeM) {
    if (!insideChunk(x, z, cx, cz, sizeM, RULE.edgeMarginM)) return null;
    const ground = groundRange(x, z, RULE.springRadiusM);
    if (ground.low < RULE.springMinGroundM || ground.high > RULE.springMaxGroundM) return null;
    const relief = ground.high - ground.low;
    if (relief > RULE.springMaxReliefM) return null;
    return { x, z, ground, score: -relief - ground.low / 60 };
  }

  function findHotSpring(scan, cx, cz, sizeM) {
    let best = null;
    const step = RULE.scanStepM;
    for (let j = 2; j < scan.count - 2; j++) {
      for (let i = 2; i < scan.count - 2; i++) {
        const h = scan.heights[j * scan.count + i];
        if (h < RULE.springMinGroundM || h > RULE.springMaxGroundM) continue;
        const candidate = springAt(scan.originX + i * step, scan.originZ + j * step, cx, cz, sizeM);
        if (candidate && (!best || candidate.score > best.score)) best = candidate;
      }
    }
    if (!best) return null;
    const e = 12;
    const gradX = heightAt(best.x + e, best.z) - heightAt(best.x - e, best.z);
    const gradZ = heightAt(best.x, best.z + e) - heightAt(best.x, best.z - e);
    return record('hotspring', cx, cz, best.x, best.ground.low, best.z, {
      poolY: round1(best.ground.low + 0.4),
      radiusM: RULE.springRadiusM,
      downhill: Math.atan2(-gradZ, -gradX), // the way the overflow runs, radians (atan2(dz, dx))
    });
  }

  /* ---------- the landmark of a chunk ---------- */

  const FINDERS = {
    lighthouse: findLighthouse,
    stacks: findStacks,
    waterfall: findWaterfall,
    glacier: findGlacier,
    wreck: findWreck,
    cannery: findCannery,
    hotspring: findHotSpring,
  };

  /** One of the records, drawn by the chunk's hash with the kinds' weights; null when there is none. */
  function drawLandmark(found, cx, cz) {
    let total = 0;
    for (const landmark of found) total += KIND_WEIGHTS[landmark.kind];
    let roll = chunkRandom(cx, cz, 97) * total;
    for (const landmark of found) {
      roll -= KIND_WEIGHTS[landmark.kind];
      if (roll < 0) return landmark;
    }
    return found.length ? found[found.length - 1] : null;
  }

  /** The landmark of chunk (cx, cz) whether or not the chunk is one that gets one: drawn among the kinds it suits. */
  function bestLandmarkInChunk(cx, cz, sizeM) {
    const scan = scanChunk(cx, cz, sizeM);
    const found = [];
    for (const kind of KINDS) {
      const landmark = FINDERS[kind](scan, cx, cz, sizeM);
      if (landmark) found.push(landmark);
    }
    return drawLandmark(found, cx, cz);
  }

  /** The landmark of one kind in chunk (cx, cz), or null: for tests, tools and pictures. */
  function landmarkOfKind(kind, cx, cz, sizeM) {
    return FINDERS[kind](scanChunk(cx, cz, sizeM), cx, cz, sizeM);
  }

  /** The landmark record of chunk (cx, cz) (docs/ARCHITECTURE.md 4.7), or null. Cached. */
  function findLandmark(cx, cz, sizeM) {
    const key = cx + ',' + cz + ',' + sizeM;
    if (cache.has(key)) return cache.get(key);
    const found = chunkMayHaveLandmark(cx, cz) ? bestLandmarkInChunk(cx, cz, sizeM) : null;
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(key, found);
    return found;
  }

  /* ---------- keeping trees and boulders off a landmark ---------- */

  /** False when something of the given radius at world x,z would stand in the landmark. */
  function keepsClearOfLandmark(landmark, x, z, radiusM) {
    const near = (px, pz, r) => Math.hypot(x - px, z - pz) < r + radiusM;
    if (landmark.kind === 'lighthouse') return !near(landmark.x, landmark.z, 9);
    if (landmark.kind === 'hotspring') return !near(landmark.x, landmark.z, RULE.springClearRadiusM);
    if (landmark.kind === 'wreck') return !near(landmark.x, landmark.z, landmark.lengthM / 2 + 4);
    if (landmark.kind === 'cannery') return !near(landmark.x, landmark.z, landmark.widthM / 2 + 6);
    if (landmark.kind === 'waterfall') {
      const reach = landmark.runM + 45;
      const topX = landmark.x - landmark.dirX * reach;
      const topZ = landmark.z - landmark.dirZ * reach;
      return distanceToSegment(x, z, landmark.x, landmark.z, topX, topZ) >= landmark.widthM + 4 + radiusM;
    }
    if (landmark.kind === 'glacier') {
      const path = landmark.path;
      for (let i = 0; i + 1 < path.length; i++) {
        const width = Math.max(path[i].w, path[i + 1].w) * 2 + 6; // the ice spills wider than the valley floor
        if (distanceToSegment(x, z, path[i].x, path[i].z, path[i + 1].x, path[i + 1].z) < width + radiusM) return false;
      }
    }
    return true;
  }

  return { rule: RULE, kinds: KINDS, findLandmark, bestLandmarkInChunk, landmarkOfKind, chunkMayHaveLandmark, keepsClearOfLandmark };
}
