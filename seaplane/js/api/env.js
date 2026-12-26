'use strict';
/* Environment values the core reads and features write (sim.env).
   Defaults reproduce the game exactly as it was before features existed:
   still air, the original swell, the original sun, sky and haze.
   Pure data: no DOM, no BABYLON. Colours are linear RGB in 0..1 (may exceed 1 for glow).

   Everything here is read by the core: wind by the flight physics, sea.swellScale by
   physics and the water shader, the rest of `sea`, `sky` and `fog` by the renderer, which
   copies them into its uniforms and lights once per frame (js/core/env-uniforms.js).
   Change fields in place; there is nothing to invalidate.

   The wind shelter rule (SHELTER_RULE, shelterFactor) also lives here: the water shader
   and sim.world.shelterAt() both follow it. */
(function () {
  /* Wind shelter: how calm the water at a point is because land lies upwind of it.
     Look upwind from the point at each of `distancesM`; at every probe take the terrain
     height, counted from sea level and capped at `heightCapM` (the water shader reads
     heights from an 8-bit map that tops out there), and divide it by the probe distance.
     The largest of these height / distance ratios, passed through
     smoothstep(ratioOpen, ratioCalm), is the shelter factor: 0 open water, 1 full lee. */
  const SHELTER_RULE = Object.freeze({
    distancesM: Object.freeze([60, 150, 350, 700, 1200]),
    heightCapM: 8,
    ratioOpen: 0.002, // height / distance at or below this gives no shelter
    ratioCalm: 0.025, // at or above this the water is fully sheltered
    chopInLee: 0.15, // share of the ripple strength that is left in a full lee (shader)
  });

  function smoothstep(edge0, edge1, x) {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  /**
   * Shelter factor 0..1 at world (x, z) for a wind blowing toward (windDirX, windDirZ)
   * (any length; a zero vector means no wind and gives 0). `heightAt(x, z)` is the
   * terrain height in metres, negative under water. Allocation-free.
   */
  function shelterFactor(heightAt, x, z, windDirX, windDirZ, rule) {
    const r = rule || SHELTER_RULE;
    const length = Math.hypot(windDirX, windDirZ);
    if (!(length > 1e-6)) return 0;
    const upwindX = -windDirX / length;
    const upwindZ = -windDirZ / length;
    let steepest = 0;
    for (let i = 0; i < r.distancesM.length; i++) {
      const distance = r.distancesM[i];
      const height = heightAt(x + upwindX * distance, z + upwindZ * distance);
      const ratio = Math.min(Math.max(height, 0), r.heightCapM) / distance;
      if (ratio > steepest) steepest = ratio;
    }
    return smoothstep(r.ratioOpen, r.ratioCalm, steepest);
  }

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
        chop: 1, // strength of the small ripples; 1 = original look, 0 = mirror-flat glassy water, up to about 2
        whitecaps: 0, // 0..1 amount of breaking crests and foam streaks; 0 = original (none)
        windDirX: 0, // direction the wind blows toward on the water plane (world x); any length
        windDirZ: 0, // (world z); (0, 0) = no wind: no streaks, no shelter, ripples do not travel
      },

      // constants of the wind shelter rule (read-only; see shelterFactor above and sim.world.shelterAt)
      shelterRule: SHELTER_RULE,

      sky: {
        sunDir: { x: -0.55, y: 0.40, z: -0.73 }, // toward the sun; need not be unit length
        sunColor: { r: 1.0, g: 0.86, b: 0.70 }, // sun disc, glow and glitter on the water
        sunLightColor: { r: 1.0, g: 0.91, b: 0.80 }, // direct light on terrain and aircraft
        sunLightIntensity: 2.8,
        zenithColor: { r: 0.05, g: 0.14, b: 0.42 },
        midColor: { r: 0.15, g: 0.32, b: 0.66 }, // sky a third of the way up
        horizonColor: { r: 0.52, g: 0.65, b: 0.81 }, // sky at the horizon; also the haze colour
        sunHazeColor: { r: 1.0, g: 0.80, b: 0.58 }, // haze looking toward the sun
        horizonGlow: 0, // 0..1 wide band of sunHazeColor along the horizon on the sun's side (dusk, twilight); 0 = original
        cloudCover: 0.5, // 0 clear .. 1 overcast; 0.5 = the original scattered cumulus
        cloudLitColor: { r: 1.30, g: 1.24, b: 1.15 }, // sunlit side of the clouds
        cloudShadeColor: { r: 0.38, g: 0.43, b: 0.53 }, // shaded side and base of the clouds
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
  window.SeaplaneApi.SHELTER_RULE = SHELTER_RULE;
  window.SeaplaneApi.shelterFactor = shelterFactor;
})();
