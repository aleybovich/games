'use strict';
/* sim.world: the helpers tasks already had (ctx.world) plus scene access and cabin lookups
   for features. Loaded after the core files it reads. */
(function () {
  /** Cabin records (docs/ARCHITECTURE.md 4.7) of the terrain chunks that are loaded right now (those around the aircraft). */
  function loadedCabins() {
    const list = [];
    for (const rec of chunks.values()) {
      if (rec.cabin) list.push(rec.cabin);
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
  });
  Object.defineProperty(ctx.world, 'scene', {
    enumerable: true,
    get: function () {
      return scene;
    },
  });

  SIM.world = ctx.world;
})();
