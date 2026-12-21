'use strict';
/* Nav-map layers (sim.map.addLayer): features draw their own markers on the moving map.
   Pure: the core passes in the 2D context and a view describing the current projection.
   sim.map.aircraftOutline(model): the shape an aircraft of that model is shown with. */
(function () {
  function logLayerError(err) {
    console.error('[sim] map layer failed:', err);
  }

  /* An aircraft as the nav map shows it, by the model drawn: `points` [[x, y]] (a closed outline, nose up, in units
     of the icon's size: half a span is 0.5 across, half a length 0.5 along) and `size` (the icon's size over the
     Beaver's). The Beaver: fuselage, wing and tailplane. The Sea Eagle: a third larger, with its two engines ahead
     of the wing. Plain data: every layer that shows aircraft draws the same shapes (sim.map.aircraftOutline). */
  function mirrored(right) {
    const left = right.slice(1, -1).reverse().map(function (p) { return Object.freeze([-p[0], p[1]]); });
    return Object.freeze(right.map(function (p) { return Object.freeze(p); }).concat(left));
  }
  const AIRCRAFT_OUTLINES = Object.freeze({
    beaver: Object.freeze({
      size: 1,
      points: mirrored([[0, -0.5], [0.07, -0.35], [0.07, -0.12], [0.5, -0.06], [0.5, 0.04], [0.07, 0.06], [0.05, 0.34],
        [0.2, 0.4], [0.2, 0.47], [0, 0.45]]),
    }),
    seaeagle: Object.freeze({
      size: 1.3,
      points: mirrored([[0, -0.5], [0.06, -0.4], [0.06, -0.15], [0.13, -0.14], [0.13, -0.28], [0.24, -0.28], [0.24, -0.12],
        [0.5, -0.09], [0.5, 0], [0.06, 0.04], [0.04, 0.36], [0.2, 0.4], [0.2, 0.47], [0, 0.45]]),
    }),
  });

  /** The outline of the model of that name; the Beaver's for a name not known. */
  function aircraftOutline(model) {
    return Object.prototype.hasOwnProperty.call(AIRCRAFT_OUTLINES, model) ? AIRCRAFT_OUTLINES[model] : AIRCRAFT_OUTLINES.beaver;
  }

  function createMapLayers(reportError) {
    const report = reportError || logLayerError;
    let layers = [];
    const reported = new WeakSet(); // layers whose failure has been logged; the map redraws many times a second

    /**
     * Adds draw(g, view), called every time the map is redrawn (about 15 times a second
     * while it is visible). Returns a function that removes the layer.
     */
    function addLayer(draw) {
      if (typeof draw !== 'function') throw new TypeError('sim.map.addLayer needs a function');
      layers = layers.concat(draw);
      return function removeLayer() {
        layers = layers.filter(function (other) {
          return other !== draw;
        });
      };
    }

    function reportOnce(layer, err) {
      if (reported.has(layer)) return;
      reported.add(layer);
      report(err);
    }

    /** Called by the core's map renderer. Each layer is isolated: canvas state is restored and errors are caught (and logged once per layer). */
    function drawLayers(g, view) {
      for (let i = 0; i < layers.length; i++) {
        g.save();
        try {
          layers[i](g, view);
        } catch (err) {
          reportOnce(layers[i], err);
        }
        g.restore();
      }
    }

    return { addLayer: addLayer, drawLayers: drawLayers, aircraftOutline: aircraftOutline };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createMapLayers = createMapLayers;
  window.SeaplaneApi.mapAircraftOutline = aircraftOutline;
})();
