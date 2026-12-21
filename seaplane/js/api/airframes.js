'use strict';
/* The airframes: the shape of each aircraft type, as numbers. Pure data: what the flight physics touches the world
   with (float points, the floats' slices against a dock, the points of the airframe that strike things), where
   people get on and off, how far back the cameras sit, and which engine sound it makes. The drawn models are
   js/core/aircraft-model.js (the Beaver) and js/core/aircraft-model-seaeagle.js; they are built to these numbers.

   Model axes, the same for every type: nose toward -z, up +y, right wing +x, metres from the model's origin (which
   sits MODEL_ORIGIN from the physics' centre, plane.pos: a point in the physics' body axes is the model point plus
   MODEL_ORIGIN, every type's `modelOrigin`). The keel of the floats is at y -2.33 for every type, so
   every type sits on the water alike.

   sim.aircraft.airframe names the type the physics flies ('beaver' unless a feature says otherwise);
   a look's `model` (aircraftLook) names the model drawn. The Beaver's numbers are the game's original ones, to the
   bit: the golden flights depend on them. */
(function () {
  const DEFAULT_AIRFRAME = 'beaver';
  const KEEL_Y = -2.33;
  /** Where the model's origin sits in the physics' body axes (from plane.pos), the same for every type. */
  const MODEL_ORIGIN = [0, -0.15, 0.95];

  /* A float as lofted by the models: stations [z, half width, deck, chine, keel] (the Beaver's; a bigger type
     scales it). The physics slices it for the docks: [z, half width, deck, keel]. */
  const BEAVER_FLOAT_SHAPE = [[-3.7, 0.04, -1.65, -1.71], [-3.35, 0.22, -1.62, -1.9], [-2.8, 0.34, -1.63, -2.13],
    [-1.9, 0.4, -1.65, -2.28], [0.2, 0.41, -1.66, -2.33], [1.6, 0.34, -1.68, -2.09], [3, 0.22, -1.72, -1.93],
    [3.9, 0.05, -1.77, -1.82]];

  /** The Beaver's float scaled: wide by sx, deep by sy (about the keel), long by sz, moved zOff along. */
  function scaledFloatShape(sx, sy, sz, zOff) {
    const up = y => (y - KEEL_Y) * sy + KEEL_Y;
    return BEAVER_FLOAT_SHAPE.map(s => [s[0] * sz + zOff, s[1] * sx, up(s[2]), up(s[3])]);
  }

  const BEAVER = {
    id: 'beaver',
    modelOrigin: MODEL_ORIGIN,
    /* ---- physics ---- */
    floatTrackM: 1.35, // the floats' middle lines, either side
    floatPts: [[-2.15, -2.75], [-2.30, -0.75], [-2.12, 1.45]], // [y, z] of the three points a float rides on
    floatTipPts: [[-1.92, -3.35], [-1.9, 3.6]], // bow and stern: they touch only the ground
    floatShape: BEAVER_FLOAT_SHAPE,
    floatSlices: { fromZ: -3.5, toZ: 3.75, stepM: 0.5 },
    // upright cylinders of the fuselage against a dock: [x, y, z, radius, half height]
    bodyProbes: [[0, -0.75, -3.3, 0.6, 0.65], [0, -0.55, -1.3, 0.6, 0.3], [0, -0.35, 1, 0.5, 0.3],
      [0, -0.05, 3.2, 0.35, 0.25], [0, 0.35, 5.6, 0.3, 0.3]],
    // points that must not meet the ground or (at speed) the water: [x, y, z, name]
    hardPts: [[-7.25, 1.15, -0.6, 'wingtip'], [7.25, 1.15, -0.6, 'wingtip'], [0, -0.66, -0.5, 'fuselage'],
      [0, 0.45, 5.85, 'tail'], [0, -1.36, -3.42, 'propeller'], [0, -0.2, -3.35, 'nose'], [0, 2.15, 5.4, 'fin']],
    // straight parts a tree can stand in: a, b and what the crash is called along it ([up to this share, words])
    treeParts: [
      { a: [-7.25, 1.15, -0.6], b: [7.25, 1.15, -0.6], bands: [[0.2, 'Wingtip hit a tree'], [0.8, 'Wing hit a tree'], [1, 'Wingtip hit a tree']] },
      { a: [0, -1.36, -3.42], b: [0, 0.45, 5.85], bands: [[0.15, 'Propeller hit a tree'], [0.8, 'Fuselage hit a tree'], [1, 'Tail hit a tree']] },
      { a: [0, 0.45, 5.85], b: [0, 2.15, 5.4], bands: [[1, 'Tail hit a tree']] },
    ],
    treeReachM: 8, // no part is farther than this from the centre
    treeSearchM: 16, // trees within this of the centre can touch it (reach plus the widest crown)
    // the wing's chord line over a dock (points every stepM), and other points that strike what stands on one
    wing: { fromX: -7.2, toX: 7.21, stepM: 1.2, rootY: 1.08, dihedralDeg: 1.6, midChordZ: -0.64, tipFromX: 5.5 },
    strikePts: [[0, 2.15, 5.4, 'Tail struck the dock']],
    /* ---- people (missions): metres in the aircraft's own axes as the missions lay them out ---- */
    people: {
      floatXM: 1.35, floatDeckYM: -1.61, floatForeZM: -3.0, floatAftZM: 3.2, doorZM: 0.9, cabinXM: 0.55, cabinFloorUpM: 1.15,
      cleatXM: 1.53, cleatForeZM: -2.6, cleatAftZM: 2.7, floatHalfWidthM: 0.4, spreaderForeZM: -1.8, spreaderAftZM: 0.6,
      engineZM: -2.0, fuelZM: -0.35,
    },
    /* ---- cameras (the model drawn) and sound ---- */
    view: { chaseM: 15.5, chaseUpM: 4.2, wideM: 34, wideUpM: 9, menuOrbitM: 17 },
    sound: 'radial',
  };

  const SEA_EAGLE_FLOAT = { sx: 1.36, sy: 1.34, sz: 1.46, zOff: -0.2 };
  const SEA_EAGLE = {
    id: 'seaeagle',
    modelOrigin: MODEL_ORIGIN,
    floatTrackM: 1.98,
    // the three points of a float as the Beaver's (the same heights and places along it: it rides and rotates on
    // the water as the Beaver does), on its wider track
    floatPts: BEAVER.floatPts,
    floatTipPts: [[-1.75, -5.1], [-1.75, 5.05]],
    floatShape: scaledFloatShape(SEA_EAGLE_FLOAT.sx, SEA_EAGLE_FLOAT.sy, SEA_EAGLE_FLOAT.sz, SEA_EAGLE_FLOAT.zOff),
    floatSlices: { fromZ: -5.3, toZ: 5.31, stepM: 0.66 },
    bodyProbes: [[0, 0.3, -5.0, 0.45, 0.45], [0, 0.35, -3.0, 0.85, 0.6], [0, 0.35, -0.5, 0.86, 0.6], [0, 0.35, 2.0, 0.86, 0.6],
      [0, 0.6, 4.5, 0.7, 0.5], [0, 0.9, 7.0, 0.45, 0.4], [0, 1.2, 9.6, 0.25, 0.3]],
    hardPts: [[-9.8, 2.26, -0.4, 'wingtip'], [9.8, 2.26, -0.4, 'wingtip'], [0, -0.25, -0.5, 'fuselage'],
      [0, 1.2, 10.2, 'tail'], [-2.95, 0.62, -3.67, 'propeller'], [2.95, 0.62, -3.67, 'propeller'], [0, 0.2, -5.6, 'nose'],
      [0, 4.88, 9.9, 'fin']],
    treeParts: [
      { a: [-9.8, 2.26, -0.4], b: [9.8, 2.26, -0.4], bands: [[0.2, 'Wingtip hit a tree'], [0.8, 'Wing hit a tree'], [1, 'Wingtip hit a tree']] },
      { a: [0, 0.3, -5.6], b: [0, 1.2, 10.2], bands: [[0.75, 'Fuselage hit a tree'], [1, 'Tail hit a tree']] },
      { a: [0, 1.2, 10.0], b: [0, 4.88, 9.9], bands: [[1, 'Tail hit a tree']] },
      { a: [-2.95, 1.89, -3.67], b: [2.95, 1.89, -3.67], bands: [[1, 'Propeller hit a tree']] },
    ],
    treeReachM: 12,
    treeSearchM: 20,
    wing: { fromX: -9.6, toX: 9.61, stepM: 1.2, rootY: 1.92, dihedralDeg: 2, midChordZ: -0.42, tipFromX: 7.9 },
    strikePts: [[0, 4.88, 9.9, 'Tail struck the dock'], [-3.4, 2.64, 9.5, 'Tail struck the dock'], [3.4, 2.64, 9.5, 'Tail struck the dock'],
      [-2.95, 0.65, -3.67, 'Propeller struck the dock'], [2.95, 0.65, -3.67, 'Propeller struck the dock']],
    people: {
      floatXM: 1.98, floatDeckYM: -1.37, floatForeZM: -4.4, floatAftZM: 4.4, doorZM: 2.65, cabinXM: 0.72, cabinFloorUpM: 1.1,
      cleatXM: 2.22, cleatForeZM: -4.0, cleatAftZM: 3.75, floatHalfWidthM: 0.55, spreaderForeZM: -2.75, spreaderAftZM: 0.6,
      engineZM: -1.7, fuelZM: 0.6,
    },
    view: { chaseM: 22.5, chaseUpM: 5.8, wideM: 44, wideUpM: 11.5, menuOrbitM: 24 },
    sound: 'twinTurbine',
  };

  function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const key of Object.keys(value)) deepFreeze(value[key]);
    }
    return value;
  }
  // floatOuterM: how far out from the middle line the floats' outer sides are (m): what lies against a dock
  for (const frame of [BEAVER, SEA_EAGLE]) frame.floatOuterM = floatOuterM(frame);
  const AIRFRAMES = deepFreeze({ beaver: BEAVER, seaeagle: SEA_EAGLE });

  /** The id of a known airframe: `id` itself, or the default's for anything else. */
  function airframeId(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(AIRFRAMES, id) ? id : DEFAULT_AIRFRAME;
  }

  /** The airframe named `id` (the Beaver for an unknown name). */
  function airframe(id) {
    return AIRFRAMES[airframeId(id)];
  }

  function floatOuterM(frame) {
    let widest = 0;
    for (const station of frame.floatShape) widest = Math.max(widest, station[1]);
    return frame.floatTrackM + widest;
  }

  /** What the crash along a tree part is called at share t (0 at a, 1 at b). */
  function treePartReason(part, t) {
    const bands = part.bands;
    if (t < bands[0][0]) return bands[0][1];
    for (let i = 1; i < bands.length; i++) if (t <= bands[i][0]) return bands[i][1];
    return bands[bands.length - 1][1];
  }

  /** The floats sliced along their length for the docks: [{ x, y, z, r, hh }] (model axes), both floats. */
  function floatSlices(frame) {
    const shape = frame.floatShape;
    const slices = frame.floatSlices;
    const out = [];
    for (let z = slices.fromZ; z <= slices.toZ; z += slices.stepM) {
      let k = 0;
      while (k < shape.length - 2 && shape[k + 1][0] < z) k++;
      const a = shape[k];
      const b = shape[k + 1];
      const f = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0])));
      const hw = a[1] + (b[1] - a[1]) * f;
      const deck = a[2] + (b[2] - a[2]) * f;
      const keel = a[3] + (b[3] - a[3]) * f;
      for (const x of [-frame.floatTrackM, frame.floatTrackM]) out.push({ x, y: (deck + keel) / 2, z, r: hw, hh: (deck - keel) / 2 });
    }
    return out;
  }

  /** The wing's points over a dock: [{ x, y, z, tip }] (model axes). */
  function wingStrikePoints(frame) {
    const w = frame.wing;
    const dihedral = Math.tan(w.dihedralDeg * (Math.PI / 180)); // as the physics always had it: degrees times D2R
    const out = [];
    for (let x = w.fromX; x <= w.toX; x += w.stepM) out.push({ x, y: w.rootY + Math.abs(x) * dihedral, z: w.midChordZ, tip: Math.abs(x) > w.tipFromX });
    return out;
  }

  /**
   * What the airframe meets a dock with, in the physics' body axes (model axes plus `modelOrigin`; the nose toward -z):
   * probes [{ x, y, z, r, hh }] (upright cylinders: the float slices, then the fuselage), tips [{ x, y, z }] (the bows
   * and sterns of the floats) and points [{ x, y, z }] (the wing's chord line, the fin, the propellers: what must not
   * be inside anything that stands on a dock). The numbers the physics touches a dock with (js/core/physics.js), as
   * plain data: js/core/berth-place-model.js works out from them where the type lies at a berth.
   */
  function dockFootprint(frame) {
    const [ox, oy, oz] = frame.modelOrigin;
    const probes = floatSlices(frame).map(s => ({ x: s.x + ox, y: s.y + oy, z: s.z + oz, r: s.r, hh: s.hh }));
    for (const [x, y, z, r, hh] of frame.bodyProbes) probes.push({ x: x + ox, y: y + oy, z: z + oz, r, hh });
    // the floats as drawn end at the first and the last station of their shape, beyond the last slice
    const tips = [];
    const ends = [frame.floatShape[0], frame.floatShape[frame.floatShape.length - 1]];
    for (const side of [-frame.floatTrackM, frame.floatTrackM]) {
      for (const [z, , deck, keel] of ends) tips.push({ x: side + ox, y: (deck + keel) / 2 + oy, z: z + oz });
    }
    const points = wingStrikePoints(frame).map(w => ({ x: w.x + ox, y: w.y + oy, z: w.z + oz }));
    for (const [x, y, z] of frame.strikePts) points.push({ x: x + ox, y: y + oy, z: z + oz });
    return { id: frame.id, floatOuterM: frame.floatOuterM, probes, tips, points };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  Object.assign(window.SeaplaneApi, {
    AIRFRAMES, DEFAULT_AIRFRAME, AIRFRAME_KEEL_Y: KEEL_Y, AIRFRAME_MODEL_ORIGIN: MODEL_ORIGIN, SEA_EAGLE_FLOAT,
    airframe, airframeId, treePartReason, floatSlices, wingStrikePoints, dockFootprint,
  });
})();
