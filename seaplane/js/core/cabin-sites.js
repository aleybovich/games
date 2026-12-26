'use strict';
/* js/core/cabin-sites.js: Where shoreline cabins stand, and what a floatplane needs to know about each.

   Pure search over a terrain height function: no BABYLON, no DOM, no globals. The same code runs on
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

    /* what stands at the site (its kind): a chunk's wish by its hash; a wish the ground cannot take is a cabin */
    kindSalt: 0x3c6f, // changes which sites wish to be what
    villageShare: 0.24, // of the sites: a fishing village with a harbour
    boatShare: 0.1, // a fishing boat at anchor off the shore, no building on land
    lighthouseShare: 0.1, // (no longer a wish: these sites are cabins now; a lighthouse stands on a cape, below)
    loggingShare: 0.12, // a logging camp
    researchShare: 0.08, // a research hut with its mast and instruments

    /* a cape: a site whose cabin has water close by on most sides gets a lighthouse instead of a cabin */
    capeRays: 24, // directions looked along from the cabin
    capeReachM: 120, // water (sea bed this far down or deeper: capeWaterM) within this distance along a direction
    capeStepM: 10,
    capeWaterM: 1,
    capeShare: 0.66, // of the directions: a straight shore gives about half, a headland two thirds and more

    /* how the outpost looks (docs/ARCHITECTURE.md 4.7, "Variety"): the building and the dock, by the chunk's hash */
    lookSalt: 0x71d3,
    // the main building: share of the sites (the rest: 'cabin'); its footprint (along the shore, toward the water)
    houseShares: [['twostorey', 0.16], ['boathouse', 0.2], ['fishing', 0.16], ['store', 0.12], ['cluster', 0.14]],
    houseSizes: {
      cabin: [6, 5], twostorey: [7.6, 6.2], boathouse: [6, 5], fishing: [5, 4.2], store: [8, 6.6], cluster: [5.6, 4.6], keeper: [7.6, 6],
    },
    // trees and boulders keep this far off the main building's middle (the other buildings stand within it)
    houseClearM: { cabin: 7, twostorey: 8, boathouse: 7, fishing: 10.5, store: 8.5, cluster: 10.5, keeper: 9 },
    houseMaxRiseM: 1.2, // a larger building's floor may stand at most this much above the cabin's, else it is a cabin
    boathouseSideM: 8, // a boathouse (naust) stands at the waterline this far beside the dock line
    boathouseClearM: 8,
    // the dock: share of the sites (the rest: 'jetty', a pier and a T-head)
    dockShares: [['lpier', 0.26], ['quay', 0.2], ['pontoon', 0.24]],
    quayMaxReachM: 15, // a stone quay only where the dock reaches no further than this over the water
    // an L-shaped pier: straight out, across to the end of the head, then out along it
    lJogPastShoreM: 1, // the corner, this far past the waterline (over water)
    lOffsetM: 3.9, // from the dock line to the pier's centre after the corner: it meets the head at its end
    lMinRunM: 3.5, // pier at least this long from the corner to the head
    // a pontoon: the head floats; a ramp leads down to it from the end of the pier
    pontoonDeckM: 0.5, // its deck above the water it floats on
    rampM: 4.2, // the ramp's length along the dock line
    pontoonLandingM: 2.4, // the pier's landing where the ramp leaves it (js/core/dock-model.js DOCK_LOOKS.pontoon)
    /* sizes of the dock that the walk along it needs (js/core/dock-model.js DOCK_CFG; checked in the unit tests) */
    headDepthM: 3,
    stairSlope: 0.65, // rise over run of the steps down from the porch (js/core/cabin-view.js CABIN_LOOK)

    /* lots: level, dry ground beside and behind the cabin for a settlement's other buildings */
    lotSpacingM: 13, // between lots, along the shore and inland
    lotColumns: 4, // to either side of the cabin
    lotRows: 3, // the cabin's own row and two behind it
    lotHalfM: 5, // half the side of the square of ground a lot needs
    maxLotReliefM: 5, // a building stands on a footing that takes up the slope
    maxLotGroundM: 24, // highest ground under a lot, above the sea
    lotClearRadiusM: 10, // trees and boulders keep this far from a lot's centre
    villageShoreReachM: 40, // a village's beach is clear this far along the shore each way (its boathouses stand there)
    villageShoreTopM: 5, // up to this height above the sea
    villageLotsMin: 4, // fewer lots than this: no village
    villageLotsMax: 12,
    loggingLotsMin: 1,
    loggingLotsMax: 4,
    lighthouseLotsMin: 0, // a lighthouse without a lot has its lantern tower built onto the keeper's house
    lighthouseLotsMax: 2,
    researchLotsMin: 1,
    researchLotsMax: 2,

    /* the anchored fishing boat: it lies across the dock line, where the dock head would be but farther out */
    boatLengthM: 22,
    boatBeamM: 6,
    boatOffshoreM: 22, // from the dock end a cabin would have to the middle of the hull
    boatDepthM: 3, // the sea bed under the hull is at least this far down
    boatDeckM: 1.3, // its working deck above the sea
  });

  const RAD_TO_DEG = 180 / Math.PI;
  const DEG_TO_RAD = Math.PI / 180;
  const BISECTION_STEPS = 9; // 50 m halved nine times: the waterline to 0.1 m
  const SITE_CACHE_MAX = 600;
  const siteCache = new Map(); // "cx,cz,size" -> site or null

  /* ---------- which chunks are searched ---------- */

  function chunkHash(cx, cz, salt) {
    let h = Math.imul(cx, 0x9e3779b1) ^ Math.imul(cz, 0x85ebca77) ^ (salt === undefined ? RULE.gateSalt : salt);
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
      kind: 'cabin',
      lots: [],
    };
  }

  /* ---------- what stands at the site: a cabin, a village, a lighthouse station, a camp, a hut, a boat ---------- */

  /**
   * What the chunk would like its site to be, by its hash: 'cabin', 'village', 'boat', 'logging' or 'research'. (A
   * lighthouse is not wished for: it stands where the site is a cape. Its old share of the rolls is a cabin's, so
   * every other wish is what it was.)
   */
  function kindWish(cx, cz) {
    const roll = chunkHash(cx, cz, RULE.kindSalt) / 4294967296;
    const shares = [
      ['village', RULE.villageShare],
      ['boat', RULE.boatShare],
      ['cabin', RULE.lighthouseShare],
      ['logging', RULE.loggingShare],
      ['research', RULE.researchShare],
    ];
    let upTo = 0;
    for (const [kind, share] of shares) {
      upTo += share;
      if (roll < upTo) return kind;
    }
    return 'cabin';
  }

  /** The lot centred on x,z when its ground is dry and level enough: { x, z, y (its highest ground), row, column }, or null. */
  function lotAt(x, z, row, column) {
    const half = RULE.lotHalfM;
    let low = Infinity;
    let high = -Infinity;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const h = heightAt(x + i * half, z + j * half);
        if (h < low) low = h;
        if (h > high) high = h;
      }
    }
    if (low < RULE.highWaterM || high > RULE.maxLotGroundM || high - low > RULE.maxLotReliefM) return null;
    return { x, z, y: high, row, column };
  }

  /** The lots beside and behind a site's cabin, nearest the cabin first. Column 0 of row 0 is the cabin itself. */
  function lotsAround(site, cx, cz, sizeM) {
    const dirX = Math.cos(site.waterAngle);
    const dirZ = Math.sin(site.waterAngle);
    const lots = [];
    for (let row = 0; row < RULE.lotRows; row++) {
      for (let column = -RULE.lotColumns; column <= RULE.lotColumns; column++) {
        if (row === 0 && column === 0) continue;
        const across = column * RULE.lotSpacingM;
        const back = row * RULE.lotSpacingM;
        const x = site.x - dirZ * across - dirX * back;
        const z = site.z + dirX * across - dirZ * back;
        if (!insideChunk(x, z, cx, cz, sizeM)) continue;
        const lot = lotAt(x, z, row, column);
        if (lot) lots.push(lot);
      }
    }
    const nearness = lot => Math.abs(lot.column) + lot.row * 1.2;
    return lots.sort((a, b) => nearness(a) - nearness(b));
  }

  /** The site as a settlement of `kind` on up to `most` of its lots, when it has `least` of them; else null. */
  function settledSite(site, kind, lots, least, most) {
    if (lots.length < least) return null;
    return Object.assign({}, site, { kind, lots: lots.slice(0, most) });
  }

  /** True when the sea bed is deep enough under the whole hull of a boat lying across dir with its middle at x,z. */
  function hullFloats(x, z, dir) {
    const halfLength = RULE.boatLengthM / 2;
    const halfBeam = RULE.boatBeamM / 2;
    for (let along = -1; along <= 1; along += 0.5) {
      for (let across = -1; across <= 1; across++) {
        const px = x - dir.dz * along * halfLength + dir.dx * across * halfBeam;
        const pz = z + dir.dx * along * halfLength + dir.dz * across * halfBeam;
        if (heightAt(px, pz) > -RULE.boatDepthM) return false;
      }
    }
    return true;
  }

  /**
   * The site as a fishing boat at anchor off the shore instead of a cabin and its dock, or null when the water does
   * not allow it. The record keeps its meaning: x,z the middle of the hull, the "dock end" on the hull's seaward
   * half (the berth 6 m beyond it lies alongside), the lane, the runway and the shelter measured from the new berth.
   */
  function boatSite(site, cx, cz, sizeM) {
    const dir = { dx: Math.cos(site.waterAngle), dz: Math.sin(site.waterAngle) };
    const hull = { x: site.dockX + dir.dx * RULE.boatOffshoreM, z: site.dockZ + dir.dz * RULE.boatOffshoreM };
    if (!insideChunk(hull.x, hull.z, cx, cz, sizeM) || !hullFloats(hull.x, hull.z, dir)) return null;
    // the hull's seaward side is where a dock head's berth face would be: 1.5 m past the "dock end"
    const sideOffset = RULE.boatBeamM / 2 - 1.5;
    const dockEnd = { x: hull.x + dir.dx * sideOffset, z: hull.z + dir.dz * sideOffset };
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
    return Object.assign({}, site, {
      kind: 'boat',
      x: hull.x,
      y: 0,
      z: hull.z,
      floorY: RULE.boatDeckM,
      padReliefM: 0,
      dockX: dockEnd.x,
      dockZ: dockEnd.z,
      dockLengthM: 0,
      deckY: RULE.boatDeckM,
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
    });
  }

  /**
   * Share (0..1) of the directions round x,z (the cabin) in which water at least capeWaterM deep lies within
   * capeReachM: about a half on a straight shore, more on a headland, less in a cove.
   */
  function seawardShare(x, z) {
    let wet = 0;
    for (let k = 0; k < RULE.capeRays; k++) {
      const a = k / RULE.capeRays * Math.PI * 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      for (let d = RULE.capeStepM; d <= RULE.capeReachM; d += RULE.capeStepM) {
        if (heightAt(x + dx * d, z + dz * d) < -RULE.capeWaterM) {
          wet++;
          break;
        }
      }
    }
    return wet / RULE.capeRays;
  }

  /** True when the site's cabin stands on a cape or headland: water close by on most sides. */
  function isCape(site) {
    return seawardShare(site.x, site.z) >= RULE.capeShare;
  }

  /**
   * The chunk's site as what it is: a lighthouse where it is a cape (a village and a boat stay what they wish to be),
   * else what the chunk wishes it to be, where the ground and the water allow; else as it is, a cabin.
   */
  function siteOfKind(site, cx, cz, sizeM) {
    const wish = kindWish(cx, cz);
    if (wish === 'boat') return boatSite(site, cx, cz, sizeM) || site;
    if (wish !== 'village' && isCape(site)) {
      return settledSite(site, 'lighthouse', lotsAround(site, cx, cz, sizeM), RULE.lighthouseLotsMin, RULE.lighthouseLotsMax);
    }
    if (wish === 'cabin') return site;
    const lots = lotsAround(site, cx, cz, sizeM);
    let settled = null;
    if (wish === 'village') settled = settledSite(site, wish, lots, RULE.villageLotsMin, RULE.villageLotsMax);
    if (wish === 'logging') settled = settledSite(site, wish, lots, RULE.loggingLotsMin, RULE.loggingLotsMax);
    if (wish === 'research') settled = settledSite(site, wish, lots, RULE.researchLotsMin, RULE.researchLotsMax);
    return settled || site;
  }

  /* ---------- how the outpost looks: its main building, its dock and the walk from the door to the dock head ---------- */

  /** One of `shares` ([[name, share], ...]) by the chunk's hash with `salt`, or `fallback` for the rest of the rolls. */
  function lookPick(cx, cz, salt, shares, fallback) {
    const roll = chunkHash(cx, cz, salt) / 4294967296;
    let upTo = 0;
    for (const [name, share] of shares) {
      upTo += share;
      if (roll < upTo) return name;
    }
    return fallback;
  }

  /** A point of the site's model space (the cabin's: x along the shore, z out along the dock line) in the world. */
  function siteToWorld(site, x, z) {
    const dirX = Math.cos(site.waterAngle);
    const dirZ = Math.sin(site.waterAngle);
    return { x: site.x + x * dirZ + z * dirX, z: site.z - x * dirX + z * dirZ };
  }

  /** The terrain at a point of the site's model space. */
  function siteGround(site, x, z) {
    const p = siteToWorld(site, x, z);
    return heightAt(p.x, p.z);
  }

  /** Lowest and highest ground under a building of size [along the shore, toward the water] whose front wall is the cabin's. */
  function houseGround(site, size) {
    const STEPS = 4;
    const front = RULE.cabinDepthM / 2;
    let low = Infinity;
    let high = -Infinity;
    for (let j = 0; j <= STEPS; j++) {
      for (let i = 0; i <= STEPS; i++) {
        const h = siteGround(site, (i / STEPS - 0.5) * size[0], front - size[1] * j / STEPS);
        if (h < low) low = h;
        if (h > high) high = h;
      }
    }
    return { low, high };
  }

  /** Where a boathouse beside the dock meets the water (its model z), or null where the shore there is a bank or too near the head. */
  function boathouseWaterline(site, side, headZ) {
    const x = side * RULE.boathouseSideM;
    const shoreZ = Math.hypot(site.shoreX - site.x, site.shoreZ - site.z);
    const HALF_DEPTH_M = 4;
    const BANK_M = 3.5;
    const CLEAR_OF_HEAD_M = 2.5;
    for (let z = shoreZ - 16; z <= shoreZ + 8; z += 0.5) {
      if (siteGround(site, x, z) < 0.2 || siteGround(site, x, z + 0.5) >= 0.2) continue;
      const waterline = z + 0.25;
      if (siteGround(site, x, waterline - HALF_DEPTH_M) > BANK_M || waterline + HALF_DEPTH_M > headZ - RULE.headDepthM / 2 - CLEAR_OF_HEAD_M) return null;
      return waterline;
    }
    return null;
  }

  // the buildings a settlement may have as its main one (the others stand on its lots, the boathouses on its beach)
  const SETTLED_HOUSES = ['cabin', 'twostorey', 'store'];

  /**
   * The main building of the site: { house, floorY, side (where its other buildings stand: a boathouse where there is
   * shore for it) }. A lighthouse's is the keeper's house; a larger building than
   * the cabin only where its footprint is dry and level enough (its floor then where its ground asks), else the cabin
   * (a lighthouse's painted white, its lantern built on where it has no lot for a tower: js/core/outpost-model.js).
   */
  function houseOf(site, cx, cz, side, headZ) {
    let house = site.kind === 'lighthouse' ? 'keeper' : lookPick(cx, cz, RULE.lookSalt, RULE.houseShares, 'cabin');
    if (site.kind !== 'cabin' && site.kind !== 'lighthouse' && SETTLED_HOUSES.indexOf(house) < 0) house = 'cabin';
    if (house === 'boathouse' && boathouseWaterline(site, side, headZ) === null) {
      // the other side of the dock, else none
      if (boathouseWaterline(site, -side, headZ) === null) house = 'cabin';
      else side = -side;
    }
    if (house === 'cabin') return { house, floorY: site.floorY, side };
    const ground = houseGround(site, RULE.houseSizes[house]);
    const floorY = Math.max(site.floorY, ground.high + RULE.floorClearanceM);
    const fits = ground.low >= RULE.highWaterM - 0.5 && ground.high - ground.low <= RULE.maxPadReliefM + 1
      && floorY - site.floorY <= RULE.houseMaxRiseM && floorY <= RULE.maxFloorM;
    if (fits) return { house, floorY, side };
    return { house: 'cabin', floorY: site.floorY, side };
  }

  /** Where the steps from the porch reach the pier, along the dock line (model z): the stair line from the floor. */
  function stairEndZ(floorY) {
    const porchFront = RULE.cabinDepthM / 2 + RULE.porchDepthM;
    return porchFront + Math.max(0, floorY - RULE.dockDeckM) / RULE.stairSlope;
  }

  /** True when an L-shaped pier fits: its corner over water past the foot of the steps, its parts clear of the ground. */
  function lPierFits(site, floorY, shoreZ, headZ) {
    const jogZ = shoreZ + RULE.lJogPastShoreM;
    const headZ0 = headZ - RULE.headDepthM / 2;
    if (jogZ < stairEndZ(floorY) + 1.5 || headZ0 - jogZ < RULE.lMinRunM) return false;
    const UNDER_DECK_M = RULE.dockDeckM - 0.5;
    for (let x = 0; x <= RULE.lOffsetM + 1; x += 0.5) {
      if (siteGround(site, x, jogZ - 1) > UNDER_DECK_M || siteGround(site, x, jogZ + 1) > UNDER_DECK_M) return false;
    }
    for (let z = jogZ; z <= headZ0; z += 0.5) {
      for (const x of [RULE.lOffsetM - 1, RULE.lOffsetM + 1]) if (siteGround(site, x, z) > UNDER_DECK_M) return false;
    }
    return true;
  }

  /** The dock of the site: 'jetty' (a pier and a T-head), 'lpier', 'quay' (stone) or 'pontoon' (a floating head). */
  function dockOf(site, cx, cz, floorY, shoreZ, headZ) {
    let dock = lookPick(cx, cz, RULE.lookSalt + 1, RULE.dockShares, 'jetty');
    // a village's boats lie along its pier and a camp's log raft beside it: a straight pier there
    if ((site.kind === 'village' || site.kind === 'logging') && dock !== 'quay') dock = 'jetty';
    const reach = headZ - shoreZ;
    if (dock === 'quay' && reach > RULE.quayMaxReachM) dock = 'jetty';
    if (dock === 'lpier' && !lPierFits(site, floorY, shoreZ, headZ)) dock = 'jetty';
    const rampTop = headZ - RULE.headDepthM / 2 - RULE.rampM;
    if (dock === 'pontoon' && (rampTop < shoreZ + 1 || rampTop - RULE.pontoonLandingM < stairEndZ(floorY) + 0.2)) dock = 'jetty';
    return dock;
  }

  /**
   * The walk from the door of the main building to the middle of the dock head, in model space: [{ x, y, z }] (y the
   * top of what is walked on: the porch floor, a straight line down the steps, the pier and the head; a floating
   * head's above the water it floats on).
   */
  function walkPoints(floorY, dock, headZ, deckY, shoreZ) {
    const door = RULE.cabinDepthM / 2;
    const porchFront = door + RULE.porchDepthM;
    const headZ0 = headZ - RULE.headDepthM / 2;
    const pier = RULE.dockDeckM;
    const points = [{ x: 0, y: floorY, z: door }, { x: 0, y: floorY, z: porchFront }];
    const stairEnd = Math.min(stairEndZ(floorY), headZ0);
    if (stairEnd > porchFront + 1e-6) points.push({ x: 0, y: pier, z: stairEnd });
    if (dock === 'lpier') {
      // out to the corner, across to the end of the head, out along it and onto the head, to its middle
      const jogZ = shoreZ + RULE.lJogPastShoreM;
      const x = RULE.lOffsetM;
      points.push({ x: 0, y: pier, z: jogZ }, { x, y: pier, z: jogZ }, { x, y: pier, z: headZ0 }, { x, y: deckY, z: headZ });
    } else if (dock === 'pontoon') {
      // the pier to the top of the ramp, down the ramp onto the pontoon
      const rampTop = headZ0 - RULE.rampM;
      if (rampTop > stairEnd + 1e-6) points.push({ x: 0, y: pier, z: rampTop });
      points.push({ x: 0, y: deckY, z: headZ0 });
    } else if (headZ0 > stairEnd + 1e-6) {
      points.push({ x: 0, y: pier, z: headZ0 });
    }
    points.push({ x: 0, y: deckY, z: headZ });
    return points;
  }

  /** The site with its look: house, houseSide, floorY (where its main building asks), dock, deckY, deckFloats, dockWalk. */
  function withLook(site, cx, cz) {
    if (site.kind === 'boat') return site;
    const side = chunkHash(cx, cz, RULE.lookSalt + 2) % 2 === 0 ? 1 : -1;
    const shoreZ = Math.hypot(site.shoreX - site.x, site.shoreZ - site.z);
    const headZ = Math.hypot(site.dockX - site.x, site.dockZ - site.z);
    const building = houseOf(site, cx, cz, side, headZ);
    const dock = dockOf(site, cx, cz, building.floorY, shoreZ, headZ);
    const floats = dock === 'pontoon';
    const deckY = floats ? RULE.pontoonDeckM : RULE.dockDeckM;
    const walk = walkPoints(building.floorY, dock, headZ, deckY, shoreZ).map(p => {
      const w = siteToWorld(site, p.x, p.z);
      return { x: w.x, y: p.y, z: w.z };
    });
    return Object.assign({}, site, {
      house: building.house, houseSide: building.side, floorY: building.floorY, dock, deckY, deckFloats: floats, dockWalk: walk,
    });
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
    const best = chunkMayHaveCabin(cx, cz) ? bestSiteInChunk(cx, cz, sizeM) : null;
    const site = best ? withLook(siteOfKind(best, cx, cz, sizeM), cx, cz) : null;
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
    for (const lot of site.lots || []) {
      if (Math.hypot(x - lot.x, z - lot.z) < RULE.lotClearRadiusM + radiusM) return false;
    }
    if (site.kind === 'boat') return true; // nothing stands on land
    const dirX = Math.cos(site.waterAngle);
    const dirZ = Math.sin(site.waterAngle);
    const backX = site.x - dirX * RULE.clearingBackM;
    const backZ = site.z - dirZ * RULE.clearingBackM;
    if (distanceToSegment(x, z, backX, backZ, site.berthX, site.berthZ) < RULE.clearingHalfWidthM + radiusM) return false;
    const houseClearM = (site.house && RULE.houseClearM[site.house]) || RULE.cabinClearRadiusM;
    if (Math.hypot(x - site.x, z - site.z) < houseClearM + radiusM) return false;
    if (site.house === 'boathouse') {
      // the boathouse at the waterline beside the dock
      const shoreZ = Math.hypot(site.shoreX - site.x, site.shoreZ - site.z);
      const naust = siteToWorld(site, site.houseSide * RULE.boathouseSideM, shoreZ);
      if (Math.hypot(x - naust.x, z - naust.z) < RULE.boathouseClearM + radiusM) return false;
    }
    if (Math.hypot(x - site.berthX, z - site.berthZ) < RULE.berthClearRadiusM + radiusM) return false;
    if (site.kind === 'village' && Math.abs((x - site.x) * dirZ - (z - site.z) * dirX) < RULE.villageShoreReachM + radiusM) {
      const ground = heightAt(x, z);
      if (ground > -1 && ground < RULE.villageShoreTopM) return false;
    }
    return true;
  }

  return { rule: RULE, findSite, bestSiteInChunk, chunkMayHaveCabin, keepsClearOfSite, kindWish, seawardShare, boathouseWaterline };
}
