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
    cabins: loadedCabins,
    /** Promise of the cabin in chunk (cx, cz), or null: same answer the terrain builder gives, without loading the chunk. */
    cabinInChunk: queryCabin,
    /** Promise of the cabin records within radiusM of world x, z, nearest first; chunks need not be loaded. */
    cabinsWithin: queryCabinsWithin,
    /** Edge length of a terrain chunk in metres; chunk (cx, cz) covers x in [cx*size, (cx+1)*size). */
    chunkSize: CH.size,
    /** Where every task starts: { x, z, heading } (heading in radians). */
    home: START,
    crash: crashAircraft,
  });
  Object.defineProperty(ctx.world, 'scene', {
    enumerable: true,
    get: function () {
      return scene;
    },
  });

  SIM.world = ctx.world;
})();
