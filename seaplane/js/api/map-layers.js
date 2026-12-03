'use strict';
/* Nav-map layers (sim.map.addLayer): features draw their own markers on the moving map.
   Pure: the core passes in the 2D context and a view describing the current projection. */
(function () {
  function logLayerError(err) {
    console.error('[sim] map layer failed:', err);
  }

  function createMapLayers(reportError) {
    const report = reportError || logLayerError;
    let layers = [];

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

    /** Called by the core's map renderer. Each layer is isolated: canvas state is restored and errors are caught. */
    function drawLayers(g, view) {
      for (let i = 0; i < layers.length; i++) {
        g.save();
        try {
          layers[i](g, view);
        } catch (err) {
          report(err);
        }
        g.restore();
      }
    }

    return { addLayer: addLayer, drawLayers: drawLayers };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createMapLayers = createMapLayers;
})();
