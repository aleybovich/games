'use strict';
/* The places on the nav map the pilot can tap (sim.map.addPlaces): the work game's docks. Pure: no DOM, no BABYLON.
   A feature gives a source of places; the core does the rest (js/core/map-places.js): a tap near one picks it, a ring
   marks it on the map, and its lines under the map tell its name, how far and which way, with one button whose
   words and act are the feature's ("Navigate here"). One place is picked at a time; the pick is a look at the place
   and nothing more: it belongs to the flight (cleared at task end) and is not saved.

   A source:
     list() -> [place]      the places that can be tapped now: { id, name, x, z } (world m, where the map draws the
                            place); more fields are the feature's own. Read on a tap only
     offer(place) -> offer  what can be done with the place picked, read on every look at its lines:
                            { label, run(place), closesMap? }  a button; run is called when it is pressed. closesMap:
                                                 the large map goes back to its own size then (the pilot flies on)
                            { note }             no button, but a few words that say why
                            null                 the place is gone: it is picked no more */
(function () {
  function logSourceError(err) {
    console.error('[sim] map places failed:', err);
  }

  /** createMapPlaces(onChange, reportError) -> the store. onChange({ id, place }) runs when another place, or none, is picked. */
  function createMapPlaces(onChange, reportError) {
    const report = reportError || logSourceError;
    let sources = [];
    let picked = null; // { source, place }

    /** Adds a source of places. Returns a function that removes it. */
    function add(source) {
      if (!source || typeof source.list !== 'function' || typeof source.offer !== 'function') {
        throw new TypeError('sim.map.addPlaces needs { list(), offer(place) }');
      }
      sources = sources.concat(source);
      return function removePlaces() {
        sources = sources.filter(function (other) {
          return other !== source;
        });
        if (picked && picked.source === source) change(null);
      };
    }

    function isPlace(place) {
      return !!place && place.id != null && Number.isFinite(place.x) && Number.isFinite(place.z);
    }

    /** Every place that can be tapped now: [{ source, place }]. A source that throws counts as empty. */
    function entries() {
      const list = [];
      for (const source of sources) {
        try {
          for (const place of source.list()) if (isPlace(place)) list.push({ source: source, place: place });
        } catch (err) {
          report(err);
        }
      }
      return list;
    }

    function change(entry) {
      picked = entry;
      if (onChange) onChange({ id: entry ? entry.place.id : null, place: entry ? entry.place : null });
    }

    /** Picks the place with this id; null: none. Returns whether it is picked now. */
    function pick(id) {
      if (id == null) {
        if (picked) change(null);
        return false;
      }
      const entry = entries().find(function (other) {
        return other.place.id === id;
      });
      if (!entry) return false;
      if (!picked || picked.place.id !== id) change(entry);
      return true;
    }

    /** What can be done with the place picked now (see above); a place that is gone is let go. null with none picked. */
    function offer() {
      if (!picked) return null;
      let now = null;
      try {
        now = picked.source.offer(picked.place);
      } catch (err) {
        report(err);
      }
      if (!now) change(null);
      return now || null;
    }

    return {
      add: add,
      read: function () {
        return entries().map(function (entry) {
          return entry.place;
        });
      },
      pick: pick,
      picked: function () {
        return picked ? picked.place : null;
      },
      offer: offer,
      clear: function () {
        pick(null);
      },
    };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createMapPlaces = createMapPlaces;
})();
