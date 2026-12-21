'use strict';
/* sim.world: the helpers tasks already had (ctx.world) plus scene access and cabin lookups
   for features. Loaded after the core files it reads. */
(function () {
  /**
   * Cabin records (docs/ARCHITECTURE.md 4.7) of the terrain chunks that are loaded right now (those around the aircraft).
   * minSegs: only those of chunks at least that detailed (segments per side), i.e. the near ones; chunks of 32 and
   * up carry the cabin model, so something put on a dock belongs to those.
   */
  function loadedCabins(minSegs) {
    const list = [];
    for (const rec of chunks.values()) {
      if (rec.cabin && !(rec.lod.segs < minSegs)) list.push(rec.cabin);
    }
    return list;
  }

  /** Landmark records (docs/ARCHITECTURE.md 4.7) of the terrain chunks that are loaded right now. */
  function loadedLandmarks() {
    const list = [];
    for (const rec of chunks.values()) if (rec.landmark) list.push(rec.landmark);
    return list;
  }

  // The core's crash() (physics.js) under another name, so the API's own `crash` below can call it.
  const coreCrash = crash;

  /**
   * Ends the flight in a crash with the given reason (shown on the result screen), as if the
   * aircraft had hit something: for features whose objects can be hit. Only while flying a task
   * and not crashed already; returns whether it crashed.
   */
  function crashAircraft(reason) {
    if (mode !== 'fly' || st.crashed) return false;
    coreCrash(String(reason));
    return true;
  }

  const TREE_LIST_MAX = 512;
  const TREE_KINDS = ['conifer', 'broadleaf', 'broadleaf'];
  /**
   * The trees of the loaded chunks within radiusM of world x, z (those drawn, which the aircraft can hit), at most
   * 512: [{ x, y, z, heightM, kind: 'conifer' | 'broadleaf', crownRadiusM }], y the foot of the trunk, crownRadiusM
   * the widest the aircraft finds it (js/core/tree-collision-model.js).
   */
  function treesNearList(x, z, radiusM) {
    const raw = new Float64Array(TREE_LIST_MAX * 5);
    const count = treesNear(x, z, radiusM, -Infinity, raw, TREE_LIST_MAX);
    const list = [];
    for (let k = 0; k < count; k++) {
      const o = k * 5;
      const heightM = raw[o + 3];
      const kind = raw[o + 4];
      let crownRadiusM = 0;
      for (let share = 0; share <= 1; share += 0.02) crownRadiusM = Math.max(crownRadiusM, treeRadiusAt(kind, heightM, share, TREE_CFG));
      list.push({ x: raw[o], y: raw[o + 1], z: raw[o + 2], heightM, kind: TREE_KINDS[kind] || 'broadleaf', crownRadiusM });
    }
    return list;
  }

  Object.assign(ctx.world, {
    /** Adds an object to the scene for good (ctx.world.track() objects are removed when the task ends). */
    add: function (object) {
      scene.add(object);
      prepObj(object);
      return object;
    },
    /** Makes an object's materials receive the cascaded sun shadows; call it for anything added to the scene directly. */
    prepObj: prepObj,
    /**
     * Registers a stand-in of a model that will appear later (a throwaway object using its real materials): it is
     * drawn once off screen, behind the loading screen or at the next frame, so its shaders never compile mid-flight.
     */
    warmUp: addWarmUpObject,
    /** Wind shelter 0..1 at (x, z) for a wind blowing toward (windDirX, windDirZ): the rule the water shader draws. */
    shelterAt: function (x, z, windDirX, windDirZ) {
      return window.SeaplaneApi.shelterFactor(terrainHeight, x, z, windDirX, windDirZ);
    },
    /**
     * The terrain function as source code (js/core/terrain.js TERRAIN_SRC): run in a worker, it defines
     * terrainHeight(x, z), the same heights as heightAt to the bit (new Function(source + 'return terrainHeight;')()).
     */
    terrainSource: function () {
      return TERRAIN_SRC;
    },
    cabins: loadedCabins,
    /** Promise of the cabin in chunk (cx, cz), or null: same answer the terrain builder gives, without loading the chunk. */
    cabinInChunk: queryCabin,
    /** Promise of the cabin records within radiusM of world x, z, nearest first; chunks need not be loaded. */
    cabinsWithin: queryCabinsWithin,
    landmarks: loadedLandmarks,
    /** The landmark in chunk (cx, cz), or null: the answer the terrain builder gives, without loading the chunk. */
    landmarkInChunk: landmarkInChunk,
    /** The landmark records within radiusM of world x, z, nearest first; chunks need not be loaded. */
    landmarksWithin: landmarksWithin,
    treesNear: treesNearList,
    /** The solid volumes of the docks in the scene within radiusM of world x, z (js/core/dock-collision.js). */
    docksNear: docksNear,
    /**
     * Where an airframe lies at a berth (js/core/berth-place.js): berthPose({ x, z, headingDeg }, airframe) ->
     * { x, z, headingDeg }. berth: a dock's berth point and the way out to open water; airframe: a name of
     * js/api/airframes.js (left out: the one flown). Whoever brings the aircraft to a dock puts it there.
     */
    berthPose: berthPoseFor,
    /**
     * Makes something a feature draws on the water solid for the aircraft (js/core/dock-collision.js addSolid):
     * addSolid(object, boxes, { what, soft }) -> { enable(on), remove() }.
     */
    addSolid: addSolid,
    /**
     * How far the head of a cabin's dock rides above where it lies on still water now (m): a floating head (a record
     * with deckFloats, a pontoon) heaves with the waves at its middle as the core draws it (js/core/cabin-view.js; it
     * does not tilt), any other is fixed (0). Something standing on the head at deckY stands at deckY + this. Read it
     * on 'render', when the core moves the head, to stay with it to the frame.
     */
    dockHeave: function (cabin) {
      return cabin && cabin.deckFloats ? cabinFloatHeave(cabin.dockX, cabin.dockZ) : 0;
    },
    /** Edge length of a terrain chunk in metres; chunk (cx, cz) covers x in [cx*size, (cx+1)*size). */
    chunkSize: CH.size,
    /** Where every task starts: { x, z, heading } (heading in radians). */
    home: START,
    crash: crashAircraft,
    /**
     * What a boat under way leaves: boatFoam(x, z, vx, vz, sizeM, growM, lifeS, alpha) lays a patch of foam on the
     * water (it grows from sizeM to growM across and fades in lifeS seconds); boatSpray(x, y, z, vx, vy, vz, sizeM,
     * lifeS, alpha) throws a puff of spray that falls back. The core's own particles (js/core/particles.js).
     */
    boatFoam: function (x, z, vx, vz, sizeM, growM, lifeS, alpha) {
      foam.emit(x, waveHeight(x, z, st.time) + 0.08, z, vx, 0, vz, sizeM, growM, lifeS, 0.92, 0.95, 0.97, alpha, 0, 0.5);
    },
    boatSpray: function (x, y, z, vx, vy, vz, sizeM, lifeS, alpha) {
      spray.emit(x, y, z, vx, vy, vz, sizeM, sizeM * 3.5, lifeS, 0.95, 0.97, 1, alpha, 9.8, 1.1);
    },
  });
  Object.defineProperty(ctx.world, 'scene', {
    enumerable: true,
    get: function () {
      return scene;
    },
  });

  SIM.world = ctx.world;
})();
