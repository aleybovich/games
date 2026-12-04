'use strict';
/* js/core/cabin-sites.js: Where shoreline cabins stand, and what a floatplane needs to know about each.

   Pure search over a terrain height function: no THREE, no DOM, no globals. The same code runs on
   the main thread, in the terrain worker and in Node tests. The worker receives it as source text
   (createCabinSiteSearch.toString()), which is why everything lives inside one factory function
   and uses nothing from outside it.

   The rule in short (docs/ARCHITECTURE.md 4.7):
   1. A chunk may hold a cabin when its hash beats those of its four edge neighbours (one chunk in
      five, never two side by side). Only those chunks are searched.
   2. The search walks the chunk's shoreline. At every waterline point it tries to lay out, on one
      straight line at right angles to the shore: cabin, porch, steps, dock, berth.
   3. A layout is kept only when a floatplane can use it (deep water at the dock and the berth, a
      clear lane of open water to taxi in, a stretch long enough to land and take off) and the
      cabin stands dry on ground that is not a cliff.
   4. Of the layouts kept, the most sheltered and least awkward one becomes the chunk's cabin.

   Everything is computed from the exact terrain function, never from a chunk's mesh, so the answer
   depends only on the chunk coordinates: every level of detail and both threads agree. */

/**
 * heightAt(x, z) -> terrain height in metres at a world position (negative = sea bed).
 * Returns { rule, findSite, bestSiteInChunk, chunkMayHaveCabin, keepsClearOfSite }.
 */
function createCabinSiteSearch(heightAt) {
  const RULE = Object.freeze({
    /* which chunks are searched */
    gateSalt: 0x5ea9, // changes which chunks win the neighbour comparison

    /* finding the shoreline */
    scanStepM: 50, // spacing of the grid that looks for land next to water
    edgeMarginM: 45, // cabin and dock end stay this far inside the chunk (so one chunk owns the whole site)
    shoreProbeM: 6, // half the baseline used to measure which way the shore faces

    /* the building: cabin body with a porch on the water side, floor levelled on posts */
    cabinWidthM: 6, // along the shore
    cabinDepthM: 5, // toward the water
    porchDepthM: 2.4,
    floorClearanceM: 0.35, // floor above the highest ground under the building
    highWaterM: 1.5, // ground under the cabin body is never lower than this above sea level
    maxFloorM: 9, // floor above sea level: the cabin is not far above the water
    maxPadReliefM: 3, // highest minus lowest ground under the cabin body: not on a cliff
    maxPostM: 4.5, // tallest post under the porch, which may reach out over the beach
    minSetbackM: 8, // cabin centre to the waterline
    maxSetbackM: 34,
    setbackStepM: 2,
    maxWalkRiseM: 0.7, // ground may climb at most this much per metre along the steps (steeper is a bluff)

    /* the dock: runs straight out from the porch and ends in a cross-wise head */
    dockDeckM: 1.1, // deck above sea level (the swell reaches about 0.6 m)
    dockEndDepthM: 2, // sea bed at the dock end is at least this far below sea level
    minDockOverWaterM: 8,
    maxDockOverWaterM: 26,
    maxDockLengthM: 46, // porch to dock end

    /* the berth: where a floatplane stops, just off the dock head */
    floatDepthM: 1.5, // water a floatplane can use: sea bed deeper than this
    berthOffsetM: 6, // dock end to berth, straight out
    berthClearRadiusM: 9, // usable water all around the berth

    /* the approach lane: straight, clear water leading to the berth */
    laneFanDeg: 60, // lanes are tried this far to either side of the dock direction
    laneFanStepDeg: 10,
    laneHalfWidthM: 25, // "tens of metres to each side"
    laneStartM: 20, // the lane is checked from this far off the berth (nearer is the berth circle)
    laneStepM: 12,
    minLaneM: 150,
    maxLaneM: 900, // openWaterM is not measured beyond this
    approachDistanceM: 150, // berth to the suggested approach point

    /* the runway: a straight stretch through the approach point, long enough to land and take off */
    runwayDirections: 12, // straight lines tried through the approach point, spread over half a turn
    runwayStepM: 25,
    minRunwayM: 700,
    maxRunwayM: 2000, // runwayM is not measured beyond this (per side)

    /* shelter: how much land surrounds the berth */
    shelterRays: 16,
    shelterReachM: 800,
    shelterStepM: 40,

    /* trees and boulders are removed along the site */
    clearingBackM: 5, // the cleared strip starts this far behind the cabin centre
    clearingHalfWidthM: 5, // half width of the strip from cabin to berth
    cabinClearRadiusM: 7,
  });

  const RAD_TO_DEG = 180 / Math.PI;
  const DEG_TO_RAD = Math.PI / 180;
  const BISECTION_STEPS = 9; // 50 m halved nine times: the waterline to 0.1 m
  const SITE_CACHE_MAX = 600;
  const siteCache = new Map(); // "cx,cz,size" -> site or null

  /* ---------- which chunks are searched ---------- */

  function chunkHash(cx, cz) {
    let h = Math.imul(cx, 0x9e3779b1) ^ Math.imul(cz, 0x85ebca77) ^ RULE.gateSalt;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return (h ^ (h >>> 15)) >>> 0;
  }

  /** True for one chunk in five: those whose hash beats all four edge neighbours'. */
  function chunkMayHaveCabin(cx, cz) {
    const own = chunkHash(cx, cz);
    return own > chunkHash(cx - 1, cz)
      && own > chunkHash(cx + 1, cz)
      && own > chunkHash(cx, cz - 1)
      && own > chunkHash(cx, cz + 1);
  }

  /* ---------- small geometry helpers ---------- */

  /** Compass heading in degrees (0 = north = -z, 90 = east = +x) of a horizontal direction. */
  function headingDeg(dx, dz) {
    return (Math.atan2(dx, -dz) * RAD_TO_DEG + 360) % 360;
  }

  function rotated(dir, angleDeg) {
    const a = angleDeg * DEG_TO_RAD;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return { dx: dir.dx * cos - dir.dz * sin, dz: dir.dx * sin + dir.dz * cos };
  }

  function isFloatWater(x, z) {
    return heightAt(x, z) < -RULE.floatDepthM;
  }

  /** How far (m) water stays usable from x,z along dir, looking at most maxM ahead in steps of stepM. */
  function clearRun(x, z, dir, startM, maxM, stepM) {
    let reached = 0;
    for (let d = startM; d <= maxM; d += stepM) {
      if (!isFloatWater(x + dir.dx * d, z + dir.dz * d)) break;
      reached = d;
    }
    return reached;
  }

  /* ---------- finding the shoreline ---------- */

  /** The point between a (land) and b (water) where the terrain crosses sea level. */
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

  /** Terrain heights on the scan grid of a chunk: (count x count) values, row by row. */
  function scanGrid(originX, originZ, count) {
    const heights = new Float64Array(count * count);
    for (let j = 0; j < count; j++) {
      for (let i = 0; i < count; i++) {
        heights[j * count + i] = heightAt(originX + i * RULE.scanStepM, originZ + j * RULE.scanStepM);
      }
    }
    return heights;
  }

  /** Waterline points of a chunk, one for every scan-grid edge that has land at one end and sea at the other. */
  function shorePoints(cx, cz, sizeM) {
    const originX = cx * sizeM;
    const originZ = cz * sizeM;
    const count = Math.round(sizeM / RULE.scanStepM) + 1;
    const heights = scanGrid(originX, originZ, count);
    const points = [];
    const addCrossing = (i, j, i2, j2) => {
      const a = heights[j * count + i];
      const b = heights[j2 * count + i2];
      if ((a >= 0) === (b >= 0)) return;
      const ax = originX + i * RULE.scanStepM;
      const az = originZ + j * RULE.scanStepM;
      const bx = originX + i2 * RULE.scanStepM;
      const bz = originZ + j2 * RULE.scanStepM;
      points.push(a >= 0 ? waterlineBetween(ax, az, bx, bz) : waterlineBetween(bx, bz, ax, az));
    };
    for (let j = 0; j < count; j++) {
      for (let i = 0; i < count; i++) {
        if (i + 1 < count) addCrossing(i, j, i + 1, j);
        if (j + 1 < count) addCrossing(i, j, i, j + 1);
      }
    }
    return points;
  }

  /** Unit vector pointing from the shore at x,z straight out to sea (downhill), or null on level ground. */
  function seawardDirection(x, z) {
    const e = RULE.shoreProbeM;
    const gradX = heightAt(x + e, z) - heightAt(x - e, z);
    const gradZ = heightAt(x, z + e) - heightAt(x, z - e);
    const length = Math.hypot(gradX, gradZ);
    if (length < 1e-6) return null;
    return { dx: -gradX / length, dz: -gradZ / length };
  }

  /* ---------- laying out one site ---------- */

  /** Distance from the waterline to the dock end: just past the first water deep enough for floats. Null when too far. */
  function dockReach(shore, dir) {
    for (let d = 1; d <= RULE.maxDockOverWaterM; d++) {
      if (heightAt(shore.x + dir.dx * d, shore.z + dir.dz * d) > -RULE.dockEndDepthM) continue;
      const reach = Math.max(RULE.minDockOverWaterM, d + 1);
      const endDeepEnough = heightAt(shore.x + dir.dx * reach, shore.z + dir.dz * reach) <= -RULE.dockEndDepthM;
      return reach <= RULE.maxDockOverWaterM && endDeepEnough ? reach : null;
    }
    return null;
  }

  /** Lowest and highest ground under the cabin body when its centre is at x,z and it faces dir. */
  function padGround(x, z, dir) {
    const halfWidth = RULE.cabinWidthM / 2;
    const halfDepth = RULE.cabinDepthM / 2;
    let low = Infinity;
    let high = -Infinity;
    for (let row = -1; row <= 1; row++) {
      const along = row * halfDepth;
      for (let side = -1; side <= 1; side++) {
        const across = side * halfWidth;
        const h = heightAt(x + dir.dx * along - dir.dz * across, z + dir.dz * along + dir.dx * across);
        if (h < low) low = h;
        if (h > high) high = h;
      }
    }
    return { low, high };
  }

  /** Lowest ground under the front edge of the porch, which may stand out over the beach on its posts. */
  function porchFrontGround(x, z, dir) {
    const halfWidth = RULE.cabinWidthM / 2;
    const along = RULE.cabinDepthM / 2 + RULE.porchDepthM;
    let low = Infinity;
    for (let side = -1; side <= 1; side++) {
      const across = side * halfWidth;
      const h = heightAt(x + dir.dx * along - dir.dz * across, z + dir.dz * along + dir.dx * across);
      if (h < low) low = h;
    }
    return low;
  }

  /** True when the ground between the porch and the waterline never rises above the floor or drops like a bluff. */
  function walkIsEasy(shore, dir, setbackM, floorY) {
    const porchFront = setbackM - RULE.cabinDepthM / 2 - RULE.porchDepthM;
    let previous = heightAt(shore.x - dir.dx * porchFront, shore.z - dir.dz * porchFront);
    for (let d = porchFront - 1; d >= 0; d--) {
      const h = heightAt(shore.x - dir.dx * d, shore.z - dir.dz * d);
      if (h > floorY - RULE.floorClearanceM) return false;
      if (previous - h > RULE.maxWalkRiseM) return false;
      previous = h;
    }
    return true;
  }

  /** The nearest dry, level enough spot for the cabin behind a waterline point, or null. */
  function cabinPad(shore, dir) {
    for (let setback = RULE.minSetbackM; setback <= RULE.maxSetbackM; setback += RULE.setbackStepM) {
      const x = shore.x - dir.dx * setback;
      const z = shore.z - dir.dz * setback;
      const ground = padGround(x, z, dir);
      if (ground.low < RULE.highWaterM) continue;
      const floorY = ground.high + RULE.floorClearanceM;
      if (floorY > RULE.maxFloorM) return null; // further back only gets higher
      if (ground.high - ground.low > RULE.maxPadReliefM) continue;
      if (floorY - porchFrontGround(x, z, dir) > RULE.maxPostM) continue;
      if (!walkIsEasy(shore, dir, setback, floorY)) continue;
      return { x, z, setbackM: setback, floorY, reliefM: ground.high - ground.low };
    }
    return null;
  }

  function berthIsClear(berth) {
    if (!isFloatWater(berth.x, berth.z)) return false;
    const directions = 8;
    for (let k = 0; k < directions; k++) {
      const a = k / directions * Math.PI * 2;
      const x = berth.x + Math.cos(a) * RULE.berthClearRadiusM;
      const z = berth.z + Math.sin(a) * RULE.berthClearRadiusM;
      if (!isFloatWater(x, z)) return false;
    }
    return true;
  }

  /** Length of clear water along dir from the berth, as wide as the lane all the way. */
  function laneLength(berth, dir, maxM) {
    const sideX = -dir.dz * RULE.laneHalfWidthM;
    const sideZ = dir.dx * RULE.laneHalfWidthM;
    const centre = clearRun(berth.x, berth.z, dir, RULE.laneStepM, maxM, RULE.laneStepM);
    if (centre < RULE.minLaneM) return centre;
    const left = clearRun(berth.x - sideX, berth.z - sideZ, dir, RULE.laneStartM, centre, RULE.laneStepM);
    const right = clearRun(berth.x + sideX, berth.z + sideZ, dir, RULE.laneStartM, centre, RULE.laneStepM);
    return Math.min(centre, left, right);
  }

  /** The best straight lane from the berth out to open water: { dir, lengthM }, or null when none is long enough. */
  function approachLane(berth, dockDir) {
    let best = null;
    // straight out first, then alternately to either side: of equally long lanes the straightest wins
    for (let offset = 0; offset <= RULE.laneFanDeg; offset += RULE.laneFanStepDeg) {
      const signs = offset === 0 ? [1] : [1, -1];
      for (const sign of signs) {
        const dir = rotated(dockDir, sign * offset);
        const length = laneLength(berth, dir, RULE.maxLaneM);
        if (length >= RULE.minLaneM && (!best || length > best.lengthM)) best = { dir, lengthM: length };
      }
    }
    return best;
  }

  /** The longest straight stretch of usable water through a point: { lengthM, dir }. */
  function longestRunway(x, z) {
    let best = { lengthM: 0, dir: { dx: 1, dz: 0 } };
    for (let k = 0; k < RULE.runwayDirections; k++) {
      const a = k / RULE.runwayDirections * Math.PI;
      const dir = { dx: Math.cos(a), dz: Math.sin(a) };
      const back = { dx: -dir.dx, dz: -dir.dz };
      const ahead = clearRun(x, z, dir, RULE.runwayStepM, RULE.maxRunwayM, RULE.runwayStepM);
      const behind = clearRun(x, z, back, RULE.runwayStepM, RULE.maxRunwayM, RULE.runwayStepM);
      if (ahead + behind > best.lengthM) best = { lengthM: ahead + behind, dir: ahead >= behind ? dir : back };
    }
    return best;
  }

  /** Share (0..1) of the directions around the berth that meet land within reach: 1 in a small cove, low off a headland. */
  function shelterAt(berth) {
    let blocked = 0;
    for (let k = 0; k < RULE.shelterRays; k++) {
      const a = k / RULE.shelterRays * Math.PI * 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      for (let d = RULE.shelterStepM; d <= RULE.shelterReachM; d += RULE.shelterStepM) {
        if (heightAt(berth.x + dx * d, berth.z + dz * d) > 0) {
          blocked++;
          break;
        }
      }
    }
    return blocked / RULE.shelterRays;
  }

  /** Which way a moored aircraft points: along the dock head (across the dock), turned the way it comes in. */
  function berthDirection(dockDir, inbound) {
    const QUARTER_TURN_DEG = 90;
    const right = rotated(dockDir, QUARTER_TURN_DEG);
    const left = rotated(dockDir, -QUARTER_TURN_DEG);
    const rightward = right.dx * inbound.dx + right.dz * inbound.dz;
    const leftward = left.dx * inbound.dx + left.dz * inbound.dz;
    return leftward > rightward ? left : right;
  }

  function insideChunk(x, z, cx, cz, sizeM) {
    const localX = x - cx * sizeM;
    const localZ = z - cz * sizeM;
    const margin = RULE.edgeMarginM;
    return localX >= margin && localX <= sizeM - margin && localZ >= margin && localZ <= sizeM - margin;
  }

  /** Higher is better: sheltered, level, low, with a short dock and room on the water. */
  function siteScore(site) {
    const SHELTER_WEIGHT = 3;
    const RELIEF_PENALTY_PER_M = 0.25;
    const FLOOR_PENALTY_PER_M = 0.12;
    const DOCK_PENALTY_PER_M = 0.03;
    const LANE_BONUS_FULL_M = 400; // lanes longer than this earn no more
    const laneBonus = Math.min(site.openWaterM, LANE_BONUS_FULL_M) / LANE_BONUS_FULL_M;
    return SHELTER_WEIGHT * site.shelter
      - RELIEF_PENALTY_PER_M * site.padReliefM
      - FLOOR_PENALTY_PER_M * site.floorY
      - DOCK_PENALTY_PER_M * site.dockLengthM
      + laneBonus;
  }

  /** The cabin record for a waterline point of chunk (cx, cz), or null when the spot does not work. */
  function siteAtShore(shore, cx, cz, sizeM) {
    const dir = seawardDirection(shore.x, shore.z);
    if (!dir) return null;
    const reach = dockReach(shore, dir);
    if (reach === null) return null;
    const dockEnd = { x: shore.x + dir.dx * reach, z: shore.z + dir.dz * reach };
    if (!insideChunk(dockEnd.x, dockEnd.z, cx, cz, sizeM)) return null;

    const pad = cabinPad(shore, dir);
    if (!pad || !insideChunk(pad.x, pad.z, cx, cz, sizeM)) return null;
    const porchFront = RULE.cabinDepthM / 2 + RULE.porchDepthM;
    const dockLength = pad.setbackM - porchFront + reach;
    if (dockLength > RULE.maxDockLengthM) return null;

    const berth = { x: dockEnd.x + dir.dx * RULE.berthOffsetM, z: dockEnd.z + dir.dz * RULE.berthOffsetM };
    if (!berthIsClear(berth)) return null;
    const lane = approachLane(berth, dir);
    if (!lane) return null;
    const approach = {
      x: berth.x + lane.dir.dx * RULE.approachDistanceM,
      z: berth.z + lane.dir.dz * RULE.approachDistanceM,
    };
    const runway = longestRunway(approach.x, approach.z);
    if (runway.lengthM < RULE.minRunwayM) return null;
    const inbound = { dx: -lane.dir.dx, dz: -lane.dir.dz };
    const moored = berthDirection(dir, inbound);

    return {
      id: cx + ',' + cz,
      cx,
      cz,
      x: pad.x,
      y: heightAt(pad.x, pad.z),
      z: pad.z,
      floorY: pad.floorY,
      padReliefM: pad.reliefM,
      waterAngle: Math.atan2(dir.dz, dir.dx),
      dockHeadingDeg: headingDeg(dir.dx, dir.dz),
      shoreX: shore.x,
      shoreZ: shore.z,
      dockX: dockEnd.x,
      dockZ: dockEnd.z,
      dockLengthM: dockLength,
      deckY: RULE.dockDeckM,
      berthX: berth.x,
      berthZ: berth.z,
      berthHeadingDeg: headingDeg(moored.dx, moored.dz),
      approachX: approach.x,
      approachZ: approach.z,
      approachHeadingDeg: headingDeg(inbound.dx, inbound.dz),
      openWaterM: lane.lengthM,
      runwayM: runway.lengthM,
      runwayHeadingDeg: headingDeg(runway.dir.dx, runway.dir.dz),
      shelter: shelterAt(berth),
    };
  }

  /** The best cabin site along the shoreline of a chunk, whether or not the chunk is one that gets a cabin. */
  function bestSiteInChunk(cx, cz, sizeM) {
    let best = null;
    let bestScore = -Infinity;
    for (const shore of shorePoints(cx, cz, sizeM)) {
      const site = siteAtShore(shore, cx, cz, sizeM);
      if (!site) continue;
      const score = siteScore(site);
      if (score > bestScore) {
        best = site;
        bestScore = score;
      }
    }
    return best;
  }

  /** The cabin of chunk (cx, cz) as a cabin record (docs/ARCHITECTURE.md 4.7), or null. Cached. */
  function findSite(cx, cz, sizeM) {
    const key = cx + ',' + cz + ',' + sizeM;
    if (siteCache.has(key)) return siteCache.get(key);
    const site = chunkMayHaveCabin(cx, cz) ? bestSiteInChunk(cx, cz, sizeM) : null;
    if (siteCache.size >= SITE_CACHE_MAX) siteCache.clear();
    siteCache.set(key, site);
    return site;
  }

  /* ---------- keeping trees and boulders off the site ---------- */

  function distanceToSegment(px, pz, ax, az, bx, bz) {
    const abX = bx - ax;
    const abZ = bz - az;
    const lengthSq = abX * abX + abZ * abZ;
    const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * abX + (pz - az) * abZ) / lengthSq)) : 0;
    return Math.hypot(px - ax - abX * t, pz - az - abZ * t);
  }

  /** False when something of the given radius at world x,z would stand in the cabin, on the dock or in the berth. */
  function keepsClearOfSite(site, x, z, radiusM) {
    const dirX = Math.cos(site.waterAngle);
    const dirZ = Math.sin(site.waterAngle);
    const backX = site.x - dirX * RULE.clearingBackM;
    const backZ = site.z - dirZ * RULE.clearingBackM;
    if (distanceToSegment(x, z, backX, backZ, site.berthX, site.berthZ) < RULE.clearingHalfWidthM + radiusM) return false;
    if (Math.hypot(x - site.x, z - site.z) < RULE.cabinClearRadiusM + radiusM) return false;
    if (Math.hypot(x - site.berthX, z - site.berthZ) < RULE.berthClearRadiusM + radiusM) return false;
    return true;
  }

  return { rule: RULE, findSite, bestSiteInChunk, chunkMayHaveCabin, keepsClearOfSite };
}
