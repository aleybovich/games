'use strict';
/* Environment values the core reads and features write (sim.env).
   Defaults reproduce the game exactly as it was before features existed:
   still air, the original swell, the original sun, sky and haze.
   Pure data: no DOM, no THREE. Colours are linear RGB in 0..1 (may exceed 1 for glow).

   Wired into the core today:  wind (flight physics), sea.swellScale (wave height in
   physics and in the water shader).
   Defined here but not yet read by the renderer: the rest of `sea`, all of `sky` and
   `fog`. Their defaults mirror the constants in js/core/sky.js, lights.js and water.js
   (tests/e2e/env-defaults.test.js keeps the two in step). */
(function () {
  /** Default wind sampler: still air everywhere. */
  function calmWind(x, y, z, timeS, out) {
    out.x = 0;
    out.y = 0;
    out.z = 0;
    return out;
  }

  function createEnv() {
    return {
      /* Wind sampler: (x, y, z, timeS, out) -> out.
         x, y, z: world position in metres (y up). timeS: simulation time in seconds.
         Writes the velocity of the air in m/s into out.x / out.y / out.z (world axes:
         +x east, +y up, -z north) and returns out. Called once per physics step
         (120 Hz) at the aircraft position: keep it cheap and allocation-free.
         Replace the property to change the wind: sim.env.wind = mySampler. */
      wind: calmWind,

      sea: {
        swellScale: 1, // multiplies the height of the four swell trains (physics and shader); 1 = original, 0 = flat
        chop: 1, // strength of the small ripple normals; 1 = original look
        whitecaps: 0, // 0..1 amount of breaking crests; 0 = original (none)
        windDirX: 0, // direction the wind blows toward, unit vector on the water plane (world x)
        windDirZ: 0, // (world z); (0, 0) = no wind streaks
      },

      sky: {
        sunDir: { x: -0.55, y: 0.40, z: -0.73 }, // toward the sun; need not be unit length
        sunColor: { r: 1.0, g: 0.86, b: 0.70 }, // sun disc, glow and glitter on the water
        sunLightColor: { r: 1.0, g: 0.91, b: 0.80 }, // direct light on terrain and aircraft
        sunLightIntensity: 2.8,
        zenithColor: { r: 0.05, g: 0.14, b: 0.42 },
        midColor: { r: 0.15, g: 0.32, b: 0.66 }, // sky a third of the way up
        horizonColor: { r: 0.52, g: 0.65, b: 0.81 }, // sky at the horizon; also the haze colour
        sunHazeColor: { r: 1.0, g: 0.80, b: 0.58 }, // haze looking toward the sun
        cloudCover: 0.5, // 0 clear .. 1 overcast; 0.5 = the original scattered cumulus
        ambient: 0.52, // intensity of the sky / ground fill light
        ambientSkyColor: { r: 0.52, g: 0.64, b: 0.85 },
        ambientGroundColor: { r: 0.27, g: 0.25, b: 0.20 },
        daylight: 1, // 0 night .. 1 full day; for features that react to darkness (lights, windows)
      },

      fog: {
        density: 0.00017, // extinction per metre at sea level (the core raises it to 0.00022 on Fast graphics)
        heightFalloff: 1 / 1100, // 1/m: haze thins with altitude as exp(-y * heightFalloff)
        color: { r: 0.52, g: 0.65, b: 0.81 }, // haze colour away from the sun
      },
    };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createEnv = createEnv;
  window.SeaplaneApi.calmWind = calmWind;
})();
