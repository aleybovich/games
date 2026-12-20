'use strict';
/* The recipe of an engine's sound by type, as numbers (pure; js/core/audio.js plays it). The Beaver's radial is the
   game's original sound and is written out in audio.js itself; here is the twin turboprop's: the propellers' hum
   (a note per engine, a little apart, so they beat as two engines never quite in step do), the turbines' whine
   high above it, and the hiss of the air through them. No bark: a turbine burns steadily. And, for every type, the
   engine speed the sound plays once the engine stops (heardRpm). */
(function () {
  const TWIN_TURBINE = Object.freeze({
    /** the propellers' note at rest and its rise to full power (Hz): three blades on a slow, constant-speed prop */
    PROP_HZ: 52, PROP_RISE_HZ: 58,
    /** the second engine's note, as a share of the first's */
    DETUNE: 1.013,
    /** the hum's lowpass (Hz) and loudness */
    LOWPASS_HZ: 240, LOWPASS_RISE_HZ: 900, HUM_GAIN: 0.04, HUM_RISE_GAIN: 0.12,
    /** the whine (Hz; the second turbine's a little apart too) and its loudness */
    WHINE_HZ: 1500, WHINE_RISE_HZ: 2700, WHINE_DETUNE: 1.006, WHINE_GAIN: 0.004, WHINE_RISE_GAIN: 0.012,
    /** the hiss: a band of noise (Hz) and its loudness */
    HISS_HZ: 2400, HISS_RISE_HZ: 2600, HISS_GAIN: 0.008, HISS_RISE_GAIN: 0.03,
    /** below this engine speed the engines are stopped or winding down: the sound fades out */
    TURNING_RPM: 0.12,
    /** the loudness away from the cockpit (the menu, a replay) */
    AWAY_SHARE: 0.35,
  });

  /**
   * What the twin turboprop sounds like at engine speed rpm 0..1: { humHz, hum2Hz, lowpassHz, humGain, whineHz,
   * whine2Hz, whineGain, hissHz, hissGain }. options: { note (a factor on the hum, a rough engine's hunting),
   * silent (crashed), away (not in the cockpit) }.
   */
  function twinTurbineSound(rpm, options) {
    const o = options || {};
    const T = TWIN_TURBINE;
    const r = Math.max(0, Math.min(1, rpm || 0));
    const level = o.silent ? 0 : Math.min(1, r / T.TURNING_RPM) * (o.away ? T.AWAY_SHARE : 1);
    const humHz = (T.PROP_HZ + r * T.PROP_RISE_HZ) * (o.note == null ? 1 : o.note);
    const whineHz = T.WHINE_HZ + r * T.WHINE_RISE_HZ;
    return {
      humHz, hum2Hz: humHz * T.DETUNE, lowpassHz: T.LOWPASS_HZ + r * T.LOWPASS_RISE_HZ,
      humGain: (T.HUM_GAIN + r * T.HUM_RISE_GAIN) * level,
      whineHz, whine2Hz: whineHz * T.WHINE_DETUNE, whineGain: (T.WHINE_GAIN + r * T.WHINE_RISE_GAIN) * level,
      hissHz: T.HISS_HZ + r * T.HISS_RISE_HZ, hissGain: (T.HISS_GAIN + r * T.HISS_RISE_GAIN) * level,
    };
  }

  const ENGINE_WIND_DOWN = Object.freeze({
    /** how fast a stopped engine's propeller winds down (s, the time constant): the physics' own (js/core/physics.js) */
    TIME_S: 0.6,
    /** below this engine speed the propeller has stopped: the sound plays 0 */
    STOPPED_RPM: 0.001,
  });

  /**
   * The engine's wind-down as the sound keeps it: null while the engine gives power; once it stops, where the wind-down
   * started, { atS (the sound's clock, s), rpm (the propeller's speed then) }, kept until the engine runs again.
   */
  function engineWindDown(windDown, powered, rpm, nowS) {
    if (powered) return null;
    return windDown || { atS: nowS, rpm: rpm };
  }

  /**
   * The engine speed the sound plays: the propeller's, but never above its wind-down from the moment the engine
   * stopped, worked out on the sound's own clock. The physics winds the propeller down only while the flight runs:
   * behind the menu or a board the flight is paused and the propeller's speed stands still, which would hold a stopped
   * engine's note there for as long as the menu is up.
   */
  function heardRpm(rpm, windDown, nowS) {
    if (!windDown) return rpm;
    const W = ENGINE_WIND_DOWN;
    const left = windDown.rpm * Math.exp(-Math.max(0, nowS - windDown.atS) / W.TIME_S);
    const heard = Math.min(rpm, left);
    return heard < W.STOPPED_RPM ? 0 : heard;
  }

  const api = window.SeaplaneApi = window.SeaplaneApi || {};
  api.TWIN_TURBINE = TWIN_TURBINE;
  api.twinTurbineSound = twinTurbineSound;
  api.ENGINE_WIND_DOWN = ENGINE_WIND_DOWN;
  api.engineWindDown = engineWindDown;
  api.heardRpm = heardRpm;
})();
