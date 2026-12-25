# Fjord Floatplane: architecture and API reference

This is the reference for everyone who adds to the game. `docs/PLAN.md` says what we are
building and the rules; this file says how the code is laid out and what the public API is.
If the code and this file disagree, that is a bug: fix one of them in the same change.

Contents: 1 file map, 2 load order, 3 conventions and units, 4 the public API (4.7: the world, with the docks,
4.9: the nav map, with the target's line of sight, 4.12: the wind service, 4.13: the aircraft service,
4.14: the flight log, 4.15: the people and places of the jobs, 4.16: the wildlife service, 4.17: the crash debrief,
4.18: the work game (special jobs 4.18.1, weather bonuses 4.18.2, events 4.18.3),
4.19: time of day and weather, 4.20: the landing school, 4.21: Turbo, 4.22: saved session and reset,
4.23: the cinematic pause and the drop replay, 4.24: landmarks, 4.25: looking around the aircraft, 4.26: air traffic,
4.27: moving the progress to another device),
5 events, 6 HUD and menu, 7 adding a feature, 8 tests, 9 offline, 10 gotchas.

## 1. File map

```
seaplane/
  index.html               markup only: HUD, menu, <link> and <script> tags (the load order)
  css/base.css             all core styles (glass-cockpit look, HUD slots, menu tabs)
  css/<feature>.css        one file per feature (empty stubs today), already linked
  js/api/                  the public API, window.SeaplaneSim
    events.js services.js store.js env.js aircraft.js map-layers.js map-target.js map-aircraft.js   pure parts
                           (unit-tested in Node; map-aircraft.js: the other aircraft on the map and the chase, 4.9)
    airframes.js engine-sound.js   the aircraft types as numbers (float points, dock and strike points, where people
                           get on, camera distances, the engine sound's kind), the twin turboprop's sound and a stopped engine's
                           wind-down as heard, pure (4.5)
    create-sim.js          builds window.SeaplaneSim from the pure parts
    menu.js settings.js text-size.js hud.js dialog.js ui.js           sim.ui (DOM only; text-size.js is pure apart from <html>;
                                                                      dialog.js: sim.ui.openDialog, css/dialog.css, 4.8)
    tasks.js world.js other-aircraft.js debug.js                      bridges into the core, loaded after it
                                                                      (other-aircraft.js: sim.world.createAircraftBody
                                                                      and aircraftCopy, 4.26)
    sim.js                 ES module: `export const sim = window.SeaplaneSim`
  js/core/                 the simulator, classic scripts sharing one global scope
    util.js terrain.js waves.js renderer.js env-uniforms.js sky.js textures.js env-map.js lights.js water.js
    terrain-material.js scenery.js cabin-sites.js dock-model.js home-site.js cabin-view.js chunks.js chunk-arrivals.js
    landmark-sites.js      where the rare landmarks stand, pure and worker-safe like cabin-sites.js (unit-tested, 4.7)
    structure-model.js settlement-model.js   buildings as numbers (houses, a church, a lighthouse tower, hulls, log
                           piles, masts) and what stands on a settlement's lots, pure (unit-tested); cabin-view.js
                           merges them into the cabin's meshes (4.7)
    outpost-model.js       how an outpost's main building looks (a cabin, a two-storey house, a boathouse, a fishing
                           hut and rack, a store, a cluster, a keeper's house) and what stands beside it, pure
                           (unit-tested); cabin-view.js merges it in too (4.7)
    landmark-model.js landmark-view.js   the landmarks' shapes as numbers, pure (unit-tested), and their meshes, the
                           lighthouse's light, the waterfall's streaks, mist and steam (4.7)
    postfx.js particles.js
    warmup.js aircraft-model.js aircraft-look.js
    aircraft-model-seaeagle.js   the Sea Eagle's model (the work game's second aircraft), built with the Beaver's
                           helpers and materials when first wanted (4.5)
    aircraft-registration.js   the registration painted on an aircraft: the player's (C-GFLT) and every copy's, by the
                           same code (font, size, places on the fuselage and the wings), and the patches kept under
                           the player's so a copy can draw its own instead (4.26)
    aircraft-copies.js     copies of an aircraft model (either type) with their own paint and proportions, animated like
                           it: the other aircraft of the air traffic (4.26)
    static-merge.js        parts fixed to a model drawn as one mesh per material (the aircraft: 4.4.4; unit-tested)
    tone.js                the tone curve: Filmic (ACES) or Neutral, the Colour setting (4.4.5)
    alpha-hash.js          hashed alpha test for the tree cards, on High (4.4.5)
    trim-model.js          elevator trim, pure logic (unit-tested in Node); trim.js wires it (setting, keys, HUD)
    turbo-model.js         Turbo, the time fast-forward, pure (unit-tested); turbo.js wires it (setting, button, key, auto-off, 4.21)
    session-model.js       where the player left off and what a reset clears, pure (unit-tested); session.js wires it (4.22)
    ring-model.js          passing a marker ring, pure (unit-tested); the ridge run's tick and cross
    water-drop-model.js    the water bomber's drop, pure (unit-tested): its fall, where it lands, how much of the fire it wets
    water-cloud-model.js   how the load looks in the air, pure (unit-tested): the slug, its breakup, the cloud; drawn by
                           water-cloud-view.js (spray particles) in flight and in the drop replay (4.6, 4.23)
    cinematic-model.js     the cinematic pause, pure (unit-tested): its clock, the gate between flight and cinematic, the bars;
                           cinematic.js runs it (sim.cinematic: the camera, the overlay, skipping, the particles put back, 4.23)
    drop-replay-model.js   the water bomber's drop replay, pure (unit-tested): timeline, camera path, fire states, the pass;
                           drop-replay-view.js draws it over a cinematic (the Drop replay setting, 4.6, 4.23)
    ground-decal-model.js  a mark laid on the ground exactly as it is drawn, pure (unit-tested; the burnt and the wet ground)
    burn-scar-model.js     what a fire put out leaves (trees burnt to trunks, scorched around), pure (unit-tested);
                           burn-scar-view.js draws it and keeps it for the rest of the mission (4.23)
    physics.js input.js audio.js task-helpers.js tasks.js tasks/*.js task-runtime.js
    dock-view.js (draws the home dock beside START, 4.7)
    help-model.js help-view.js   the menu's Help tab: its words as data, pure (unit-tested), and drawn (section 6)
    menu.js trim.js render-pose.js orbit-cam-model.js orbit-cam.js camera.js cinematic-model.js cinematic.js
    drop-replay-model.js drop-replay-view.js
    orbit-cam-model.js     looking around the aircraft, pure (unit-tested): the drag's angles and clamps, the view that
                           stays, the Reset view button's ease back, the chase camera's swing, the gesture; orbit-cam.js
                           wires it and the button (4.25)
    sightline-model.js target-sight.js hud.js nav-map.js nav-map-input.js
    marker-place-model.js  where the HUD's markers of places go on the screen: a pin on the target, or an arrow at the
                           edge pointing the way to it (behind the camera too), clear of the HUD's boxes, pure
                           (unit-tested; 4.9)
    rewind-history.js rewind.js
    dock-model.js          the wooden docks as numbers, pure (unit-tested in Node); dock-view.js draws them (4.7)
    home-site.js           where home is: START, the berth every flight starts at, and the home dock's plan (4.7)
    dock-collision-model.js dock-collision.js   the docks as solid volumes (pure, unit-tested) and the built docks near
                           a point (docksNear); every dock registers itself where it is built (4.7, physics in 4.6)
    tree-collision-model.js the trees as solid things, pure (unit-tested): shape, grid index, a straight part in a tree;
                           scenery.js indexes each chunk's trees and answers treesNear (4.7)
    ground-contact-model.js floats on land, pure (unit-tested): Coulomb friction and the running-aground rule (4.6)
    berth-place-model.js   an aircraft put at a dock, pure (unit-tested): where each airframe lies at a berth, how
                           one that lies in a dock is moved clear, the watch on an aircraft just put somewhere;
                           berth-place.js wires it (sim.world.berthPose, `placement:clear`; 4.6)
    sightline-model.js     line of sight to the navigation target, pure (unit-tested); target-sight.js runs it (4.9)
    map-view-model.js map-gesture-model.js map-panel-model.js   the nav map's camera, gestures and its panel's size,
                           pure logic (unit-tested in Node); nav-map.js draws the map and places the panel,
                           nav-map-input.js wires its buttons, gestures and grips (4.9)
    map-chase-model.js     the chase of another aircraft, pure (unit-tested): where a mark is on the map or its rim,
                           which mark a tap picks, the words of its lines and of its end; map-chase.js draws the rim
                           ticks and the ring, takes the tap, and shows the lines and the blue marker (4.9)
    map-shortcut-model.js  the buttons of the pilot's other aircraft in the map's title bar, pure (unit-tested):
                           where they stand, what a tap does, the icon, the words; map-shortcuts.js builds them and
                           makes the map's camera track the aircraft (4.9)
    frame-budget-model.js adaptive-resolution.js perf-overlay.js main.js pwa.js
    water-shadow-model.js water-shadow.js aircraft-reflection.js   the aircraft's shadow on the water and the land:
                           its numbers (pure, unit-tested) and the pass that draws the aircraft from the sun; its own
                           mirror image wherever the mirrored scene is not drawn (4.4.6)
    height-map-sync-model.js   when the water's height map and its origin go to the GPU, pure (unit-tested; 4.4.7)
    context-restore.js     after a lost WebGL context: what lives only on the GPU is drawn again (4.4.7)
    flash-probe-model.js flash-probe.js   the flash log, off by default: finds a part of the picture that turns
                           white or blank for a moment (pure, unit-tested) and shows what the game did then (4.4.7)
    (smooth frames, PLAN piece 16: chunk-arrivals.js joins built terrain a few chunks a frame and uploads it;
     warmup.js compiles every shader while loading; render-pose.js gives the drawn frame a pose between two
     physics steps; frame-budget-model.js (pure, unit-tested) and adaptive-resolution.js shed details and then
     lower the pixel ratio under load, 4.4.3; perf-overlay.js is the ?perf read-out)
  js/features/index.js     loads every feature (ES module)
  js/features/loader.js    installs features, isolating failures (pure)
  js/features/<name>/index.js   wind, aircraft, flightlog, wildlife, debrief (done); landmarks (landmarks
                           found, named, saved and on the map, 4.24); career (the game: cabin names and
                           discovery, the work loop, the hangar, special jobs, events, 4.18); missions (no task:
                           the people and places of the jobs, 4.15); atmosphere (time of day
                           and weather, 4.19); school (Landing school's two
                           lessons, 4.20); traffic (other aircraft flying the player's flight
                           model, 4.26); devicemove (export and import of the progress between two devices by
                           an animated QR code, 4.27)
  sw.js                    service worker; VERSION and CORE are generated
  tools/gen-precache.mjs   regenerates the offline lists in seaplane/sw.js and ../sw.js
  tools/measure-idle-energy.mjs measures the flight model: glide polar, idle deceleration, level speeds, climbs
  tools/record-golden.mjs       re-records tests/fixtures/golden.json (only for an intended change to the flight model)
  tools/measure-economy.mjs     plays work-game journeys on the real coast: jobs to the first upgrade and the Sea Eagle (PLAN 1.2)
  tests/unit/              node --test, no browser
  tests/e2e/               node --test + headless Chromium through tests/harness
  tests/harness/           game.mjs (launch, step, snapshot, screenshot), routes.mjs, three-cache.mjs,
                           fake-camera.mjs (a film as the test browser's camera, 4.27),
                           golden.mjs, flights.mjs, lookbook.mjs + look-presets.mjs (pictures of sim.env presets),
                           atmosphere-shots.mjs (pictures of every time of day and weather),
                           flash-watch.mjs (the flash log switched on, every drawn frame read, pictures of a hit, 4.4.7),
                           dock-shots.mjs (pictures of the docks and of the target marker in view and behind terrain),
                           landmark-shots.mjs (pictures of every landmark and settlement, from the air and the water),
                           traffic-shots.mjs (pictures of air traffic and a top-down trace of an avoidance, 4.26),
                           complete-shots.mjs (pictures of the Complete note of the work game, 4.18),
                           water-shadow-shots.mjs (pictures of the aircraft's shadow and reflection on the water, 4.4.6),
                           render-env-suite.mjs (the rendering tests, run once per graphics setting)
  tests/fixtures/golden.json   reference trajectories of two scripted flights (recorded with the piece 14 flight model)
  docs/                    PLAN.md, ARCHITECTURE.md
  package.json             test scripts only; there are no dependencies and no build step
```

The site is static (GitHub Pages, `.nojekyll`). three.js r188 comes from the CDN (as ES modules, section 2); so do
the two small QR code libraries of 4.27, fetched only when an export or an import is opened.

## 2. Load order

`index.html` loads, in this order:

1. three.js and its add-ons, as the global `THREE`. three.js ships as ES modules only, so an import map in
   `index.html` names the version and the CDN (`three`, `three/addons/`), and the module `js/core/three-global.js`
   imports the library and the add-ons the game uses (EffectComposer, RenderPass, ShaderPass, UnrealBloomPass,
   FXAAShader, CSM, BufferGeometryUtils) and puts them into one plain object, `window.THREE`. A module runs after
   the document is parsed, so **every classic script of the page has `defer`**: deferred scripts and modules run in
   document order, after parsing, and so everything below still runs after three.js and in the order written.
   The version is written in three places that a unit test keeps together (`tests/unit/precache.test.js`): the
   import map, `LIBS` of both service workers (every file of three.js the page loads: the test walks the imports)
   and `THREE_VERSION` in `tests/harness/three-cache.mjs`.
2. `js/api/` pure parts, then `create-sim.js`: `window.SeaplaneSim` exists with `on/off/emit`,
   `provide/service`, `store`, `env`, `aircraft`, `map`, `features`.
3. `js/api/menu.js settings.js text-size.js hud.js ui.js`: `sim.ui` exists (it needs only the DOM). `ui.js` puts
   the saved Text size on `<html>` here, before anything is drawn.
4. `js/core/*.js` in dependency order. The core reads `sim.env` / `sim.aircraft`, emits events
   and registers its own settings and tasks through the same API features use.
5. `js/api/tasks.js world.js other-aircraft.js debug.js`: `sim.registerTask`, `sim.tasks`, `sim.startTask`,
   `sim.plane`, `sim.mode`, `sim.world` (other-aircraft.js adds the bodies and copies of 4.26), `sim.debug`.
6. `js/core/pwa.js` (service worker registration).
7. `<script type="module" src="js/features/index.js">`: the last script of the page, so it runs after all the
   others and a feature's `install(sim)` always sees the complete API. When every feature is installed
   `sim.features.ready` becomes true and `features:ready` is emitted.

`js/api/map-aircraft.js` loads with the pure parts, after `map-target.js`. `js/core/map-chase-model.js` and
`map-chase.js` load after `nav-map.js` (they use `mapView`, `drawMapEdgeArrow` and the marker code of `hud.js`) and
before `nav-map-input.js`, whose tap asks `tapMapAircraft`. `map-shortcut-model.js` and `map-shortcuts.js` load
after `map-chase.js`: `nav-map.js` calls their `syncMapShortcuts`, `fitNavShortcuts` and `navShortcutRowHeight` on
every redraw and placing, which first happen when the map is on the screen, after every script has loaded.

Within the core, `landmark-sites.js`, `structure-model.js` and `settlement-model.js` load right after
`cabin-sites.js`, and `outpost-model.js` right after `dock-model.js` (all before `cabin-view.js` and `chunks.js`, which
use them when called); `landmark-model.js` and
`landmark-view.js` load after `warmup.js`, because the view registers its materials for warm-up as it loads and
`chunks.js` only calls it once a chunk has arrived.

`height-map-sync-model.js` loads before `chunks.js`, which makes its state as it loads. `context-restore.js`,
`flash-probe-model.js` and `flash-probe.js` load after `aircraft-reflection.js`: they name the render targets and
uniforms of everything drawn before them.

Rules that follow from this:
- Core files are classic scripts with `'use strict'`. Top-level `const` / `let` / `function`
  are shared between them, but **function hoisting does not cross files**: a file may call
  another file's function at load time only if that file is earlier in the list. When load-time
  order is a problem, use an event (the menu redraws on `tasks:changed`) instead of reordering.
- API files are IIFEs that export factories on `window.SeaplaneApi`, so their local names never
  collide with core globals. Only `window.SeaplaneSim` is public.
- Features are ES modules and must use only `sim` (import it from `js/api/sim.js` or use the
  argument of `install`). They must not touch core globals. If something is missing, extend
  the API in `js/api/` and document it here.

## 3. Conventions and units

- **World axes**: right-handed, **+x east, +y up, -z north** (so +z is south). Sea level is y = 0.
- **Heading**: degrees, clockwise from north, 0 to 360. `heading = atan2(forward.x, -forward.z)`.
  Heading 0 looks along -z, heading 90 along +x. The aircraft model's nose is its local -Z.
  `resetPlane`, `ctx.placeAirborne` and `sim.world.home.heading` take **radians**; the API
  (`sim.debug.reset({ headingDeg })`, events, `sim.plane.heading`) uses **degrees**.
- **Angles** other than heading are radians: `pitch` (nose up positive), `bank` (right wing
  down positive), `alpha`, `beta`.
- **Speeds are m/s** everywhere inside. Knots = m/s x 1.944 (`plane.kt` is the indicated
  airspeed in knots). Feet = m x 3.281. Vertical speed in ft/min = m/s x 196.85.
- **Airspeed and ground speed**: `plane.ias` is the speed through the air (true airspeed, the
  game does not model instrument error); `plane.groundSpeed` is the horizontal speed over the
  ground. They differ only when `sim.env.wind` is not zero.
- **Wind** is the velocity of the air, i.e. where it blows **to**, in world axes. A wind
  "from 270 degrees at 10 m/s" is `{ x: +10, y: 0, z: 0 }`.
- **Time**: `plane.time` is simulation time in seconds (advances only in flight). Physics runs
  at a fixed 120 Hz (`sim.debug.stepSeconds`).
- **Terrain chunks**: square, `sim.world.chunkSize` metres (1000). Chunk (cx, cz) covers
  x in [cx*size, (cx+1)*size) and the same in z.
- **Storage**: everything goes through `sim.store`, keys get the `ff.` prefix, values are JSON.
- **Control commands** (task autopilot, debug pilot): `{ pitch, roll, yaw, throttle, flaps }`
  with pitch/roll/yaw in -1..1 (pitch +1 = stick back = nose up, roll +1 = right, yaw +1 = right),
  throttle 0..1, flaps notch 0, 1 or 2 (0, 15, 30 degrees).

## 4. The public API

`window.SeaplaneSim`, called `sim` below. In a module: `import { sim } from '../../api/sim.js'`.

### 4.1 Events

```
sim.on(name, fn)   -> unsubscribe()      fn(payload)
sim.off(name, fn)
sim.emit(name, payload)                  for features' own, namespaced events
```
A listener that throws is caught and logged (`[sim] listener for "<name>" failed`); the other
listeners and the simulation carry on. `emit` allocates nothing. Payloads are in section 5.

### 4.2 Services

```
sim.provide(name, api)    registers (or replaces) a service; emits service:added { name }
sim.service(name)         -> the api, or null. Callers must handle null.
```
The planned services and their interfaces are listed in PLAN.md section 4.3.

### 4.3 Store

```
sim.store.get(key, fallback)   -> the saved value, or fallback (missing, unreadable, storage blocked)
sim.store.set(key, value)      -> true when saved
sim.store.remove(key)
sim.store.keys()               -> the keys saved under the prefix, without it ([] when storage is blocked)
sim.store.lock()               set() saves nothing from now on, until the page loads again (a reset about to reload, 4.22)
```
Never throws. Save one versioned object per feature (PLAN rule 6), e.g. key `career`. The core's old `lsSet` writes
its `ff.` keys through the store too, so `lock()` covers them.

### 4.4 Environment: `sim.env` (features write, the core reads)

Plain objects; change fields in place (or replace `sim.env.wind`). Defaults reproduce the
original game exactly. Everything is read by the core: the wind by the flight physics, the
rest by the renderer, which copies it into its uniforms and lights **once per frame**
(`applyEnv()` in `js/core/main.js`). There is nothing to invalidate and no version counter:
write a value and the next frame shows it. Writing is free; do it every frame if you like.

| Field | Meaning | Default |
|---|---|---|
| `wind` | sampler `(x, y, z, timeS, out) -> out`, air velocity in m/s written to `out.x/y/z`. Flight physics, once per step at the aircraft | still air |
| `sea.swellScale` | multiplies swell height (physics and water shader agree) | 1 |
| `sea.chop` | strength of the small ripples. 0 = mirror-flat glassy water, 1 = original, up to about 2 = rough (rough water also turns darker) | 1 |
| `sea.whitecaps` | 0..1 breaking crests: the share of the sea under foam grows from about 1% at 0.1 to about 18% at 1. Close by single flecks with ragged edges, from 0.45 also thin streaks of foam blown along the wind; from far away a broken speckle of foam drawn out along the wind | 0 |
| `sea.windDirX`, `sea.windDirZ` | direction the wind blows **toward** on the water plane, any length. (0, 0) = no wind: ripples do not travel, no lanes, no shelter | 0, 0 |
| `shelterRule` | read-only constants of the wind shelter rule (4.4.2) | see 4.4.2 |
| `sky.sunDir` | `{x,y,z}` toward the sun (need not be unit length; may point below the horizon) | (-0.55, 0.40, -0.73) |
| `sky.sunColor` | sun disc, the glow around it, glitter on the water, the silver lining of clouds | (1, .86, .70) |
| `sky.sunLightColor`, `sky.sunLightIntensity` | direct light on terrain, aircraft and objects | (1, .91, .80), 2.8 |
| `sky.zenithColor`, `sky.midColor`, `sky.horizonColor` | sky gradient: overhead, a third of the way up, at the horizon | see `js/api/env.js` |
| `sky.sunHazeColor` | colour of the sky and of the haze looking toward the sun | (1, .80, .58) |
| `sky.horizonGlow` | 0..1 wide band of `sunHazeColor` along the horizon on the sun's side, also in the haze (dusk, twilight) | 0 |
| `sky.cloudCover` | 0 clear .. 1 overcast; also sets how much ground lies in cloud shadow | 0.5 |
| `sky.cloudLitColor`, `sky.cloudShadeColor` | sunlit and shaded side of the clouds | (1.30, 1.24, 1.15), (.38, .43, .53) |
| `sky.ambient`, `sky.ambientSkyColor`, `sky.ambientGroundColor` | fill light from the sky and from the ground | 0.52, ... |
| `sky.daylight` | 0 night .. 1 day. **Does not change the light or the sky**: a shared signal for things that react to darkness. Cabin windows and dock lamps (4.7) and the boats' lights (4.16) follow it; whoever sets a dusk sky sets this too | 1 |
| `fog.density` | extinction per metre at sea level | 0.00017 (0.00022 on Fast graphics) |
| `fog.heightFalloff` | 1/m: the fog thins with height as `exp(-y * heightFalloff)` (kept above 1e-5) | 1/1100 |
| `fog.color` | haze colour away from the sun | horizon colour |

Who writes today: the wind feature owns `sim.env.wind` and, through its Waves setting,
`sim.env.sea` (4.12). The atmosphere feature owns `sim.env.sky` and `sim.env.fog` (4.19): it writes them
only when the time or the weather changes, so with its default settings (Midday, Clear) they stay as the
core made them and a test or the look book can set them by hand.

Colours are `{ r, g, b }`, linear, 0..1 (cloud and sun colours may exceed 1). Values are
display-referred: there is no exposure control, so pick dusk colours as they should look.

The wind sampler runs 120 times a second: keep it cheap and allocation-free, and write into
`out`. If it throws or returns a non-finite value the core uses still air and logs once.

What the core adds on its own, so features need not:
- **Sun below the horizon.** The direct light, cloud shadows, the glitter on the water and the
  shadows on the water (4.4.6) fade out as `sunDir.y` (unit vector) goes from +0.02 to -0.05. The
  light and its shadows never come from lower than 5.7 degrees (y = 0.10). Sky colours, sun
  disc and glow follow `sunDir` as given, so an afterglow above a sun that has set just works.
- **Unlit surfaces** (water body, foam, spray, smoke, the trees' fill light) are scaled by
  `(0.35 * sunLightIntensity * sunLightColor * fade + ambient * ambientSkyColor)` relative to
  the same expression for the default day. Dim the lights and they dim too.
- **Fog on the sky.** The sky colours already contain a clear day's haze. Only the part of
  `fog.density` above 0.00025 veils the sky dome (and the sun) with `fog.color`, by the same
  height integral as everything else: low sky first, the whole sky in thick fog. A fog bank is
  just `density` 0.004 to 0.008 with `heightFalloff` 1/50 to 1/80.
- **Overcast in reflections.** Above `cloudCover` 0.55 the cloudless sky that the environment
  map and (on Fast) the water mirror turns into a flat deck of the two cloud colours.
- **Bloom** (High) only catches the sun disc and glitter; dim `sunColor` toward dusk.

`tests/harness/look-presets.mjs` holds worked examples that were looked at on both graphics
settings: golden hour, dusk, twilight (sun 4 degrees down), overcast, fog bank, glassy water,
a windy day, and the five wind bands `wind-calm` .. `wind-strong` (the sea Waves: Real settles to,
computed from the wind feature's tables, 4.12). `node tests/harness/lookbook.mjs` renders them (section 8).

**The wind on the water** (`WATER_WIND_GLSL` in `js/core/water.js`) runs only while
`windDirX/Z` is not (0, 0), so the default picture and calm days do not pay for it or change with it.
The lanes along the wind (about 6 m across, 50 m along) wander across the wind by tens of metres
and fade in and out over a few hundred metres, so they read as broken streaks from altitude; they
make the ripples rougher in the lanes and gather the foam. Whitecaps: `whitecapCover()` (five
texture reads, one more for the lanes on High, nothing allocated).

#### 4.4.1 How the renderer reads it (core internals)

- `js/core/env-uniforms.js`: `applyEnvUniforms(env)` writes sun, sky, cloud, fog and light
  values into **one `Float32Array`, `ENV_BLOCK`**, the uniform `uEnv` (an array of vec4).
  `ENV_FIELDS` is the layout; the GLSL prelude `ENV_GLSL` gives every value a name
  (`ENV_SUN_DIR`, `ENV_FOG_DENSITY`, ...). Values derived per frame for JavaScript users are
  in `ENV_STATE` (`sunDir`, `lightDir`, `sunAbove`, `directShare`, `light`).
- **One mechanism shares it with every material.** The uniform object is entered into
  `THREE.UniformsLib.fog` and into every `THREE.ShaderLib` entry. three.js copies those
  lists for each new material but hands typed arrays on by reference, so every built-in
  material (Standard, Physical, Lambert, Basic, Sprite, Points ...) reads the same array, no
  matter who creates it, when, whether it went through `prepObj`, or what its
  `onBeforeCompile` does. The patched fog shader chunks (`js/core/sky.js`) declare `uEnv` and
  apply the haze. Core ShaderMaterials (sky, water, particles) put `uEnv: ENV_UNIFORM` into
  their uniforms.
- A feature's own `THREE.ShaderMaterial` gets the haze the usual three.js way: `fog: true`,
  `uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { ... }])`, and the four fog
  chunks (`fog_pars_vertex`, `fog_vertex` after `mvPosition` is set, `fog_pars_fragment`,
  `fog_fragment`). `uEnv` and the `ENV_*` names come with them.
- `js/core/sky.js`: haze (`FOG_GLSL`), clouds (`CLOUD_GLSL`), sky colours (`SKY_GLSL`) and
  the sky dome. Where the clouds are is not part of `sim.env`: they drift with the wind
  (`driftClouds`, 4.12). `js/core/lights.js`: `applyEnvLights()` (cascades on High, one light on
  Fast, hemisphere light). `js/core/water.js`: `applySea()` and the water shader.
- **Colours and light strengths are the game's own, not three.js's defaults** (`renderer.js`, `lights.js`; the look
  was tuned this way and the upgrade from r128 kept it). `THREE.ColorManagement.enabled` is false: a colour given as
  a hex number is used as it is, and `lin(hex)` converts where a colour was picked by eye as sRGB. Textures of
  pictures are marked `SRGBColorSpace` (the GPU decodes them). The renderer writes sRGB to the screen on Fast and
  linear light to the post-processing on High (the grade pass encodes). A light's strength in `sim.env.sky` means
  "a surface facing it comes out as bright as the light's colour"; three.js's lights are physical (1/pi of that), so
  the strength is handed over times pi (`LIGHT_UNITS`). And the hemisphere light is the fill of matt surfaces only:
  three.js would also mirror it in shiny ones as a sky of its own, on top of the environment map, so `lights.js`
  takes that reflection out of `ShaderChunk.lights_fragment_begin` (it throws if the chunk has changed).
  `tests/harness/look-presets.mjs` and the lookbook are how a change of look is judged.
- `js/core/env-map.js`: the environment map (the cloudless sky, prefiltered) that paint,
  glass and terrain reflect. Baking it costs several passes, so `updateEnvMap()` bakes only
  when the block has changed by more than `ENV_MAP.minChange` (0.02: about one degree of sun
  or 2% of a colour) since the last bake **and** `ENV_MAP.minIntervalS` (4 s on High, 8 s on
  Fast) have passed. A slow sunset costs one bake every few seconds; a jump (menu choice)
  shows at once if the sky was quiet before. `ENV_MAP.rebuilds` counts bakes.
- The shared uniform block is uploaded with each material as three.js binds it; the apply
  step itself is a few dozen float writes and allocates nothing.

#### 4.4.3 Frame budget, resolution and the canvas size (core internals)

Browsers expose no GPU temperature or clock, so a slow frame is the only sign of a throttling (or too slow)
device. `js/core/frame-budget-model.js` (pure, `tests/unit/frame-budget-model.test.js`) is a ladder;
`js/core/adaptive-resolution.js` wires it in. The time between real-time frames (`requestAnimationFrame`;
never the harness's frames, never pauses over 250 ms) is smoothed (0.5 s). Above 20.5 ms for 2 s the ladder
goes one rung down; below 17.6 ms for 3 s one rung up; after any change it waits 1.5 s; a step up undone
within 6 s doubles the wait before the next one (up to 40 s). Level 0 is the full picture, the levels below
first shed **details**, in this order, and only then (on Adaptive) lower the **pixel ratio**:

| Rung | Detail shed | Saves (measured, see below) | How it switches |
|---|---|---|---|
| 1 | `envMapRate`: the environment map is baked a quarter as often | a bake (about a quarter of a frame) at most every 16 s instead of 4 s while the sky changes; nothing in a steady sky | interval x4; nothing to see |
| 2 | `farShadows` (High only): the far shadow cascades are redrawn every third frame | draw calls 1236 to 931, triangles 7.1 M to 5.4 M (shadow passes) | `CSM_LAZY.farEvery` 3 (`js/core/lights.js`); a skipped cascade keeps its map and its light position together, so nothing swims |
| 3 | `wakeFoam`: the wake's foam sprites | about a fifth of the frame in the take-off run (large overlapping sprites: fill rate) | `uFade` of the foam particles fades out over 0.6 s, then they are hidden |
| 4 | `bloom` (High only): the glow around bright light | a further fifth of what is left (13 passes over the screen and its mips) | the bloom strength fades out over 0.6 s, then the pass is off |
| 5 | `reflection` (High only): the water mirrors the sky instead of the scene | draw calls 917 to 691, triangles 5.4 M to 4.3 M (the mirrored scene pass) | `uReflOn` fades 1 to 0 over 0.6 s, then the mirror pass is skipped; the aircraft's own mirror image fades in as it goes (4.4.6) |
| 6.. | the pixel ratio, x0.9 a step (Adaptive only) | pixels: 1.5 to 1.125 is 44 % fewer (fill rate on a real GPU) | one resize per step |

Measured with `renderer.info` and software GL on a 3x phone in portrait, High, in the take-off run with spray and
foam (the times are software times, only their proportions mean anything): all five details together take the
frame from 1236 draw calls and 7.1 M triangles to 691 and 4.3 M, and the frame time to about a third. The
picture keeps the aircraft, the terrain, the water surface, spray and shadows near the camera, at full resolution.
The rendering groundwork (4.4.1) did not make frames heavier: 1213 calls and 7.10 M triangles before it, 1236 and
7.11 M now (the difference is features added since, such as the windsock), and in a steady sky the environment map
is never baked again.

Climbing back up restores them in the reverse order; at level 0 every value is the graphics setting's own and
the picture is the same to the bit (`tests/e2e/frame-budget.test.js`). The plane, the terrain, the water surface,
spray, the near shadows and FXAA are never shed. The `?perf` overlay shows `rung n/top mode -detail -detail`.

**Floors.** Resolution steps never go below `max(minRatio, minShare x the setting's ratio)` (and never above
that ratio): High 1.1 and 0.75, so a 3x phone (High ratio 1.5) goes down to 1.125 at most and a 1x screen never
lowers; Fast 0.85 and 0.65. The ladder used to lower the ratio alone, by 0.85 a step after 1 s, to 0.75: on a 3x
phone a quarter of the screen's pixels in each direction, which was the soft, blurred picture.

**The Resolution setting** (`ff.res`): **Sharp** never lowers the resolution (it still sheds the details);
**Adaptive** sheds the details and then lowers the resolution to the floor. Default: Sharp on High (chosen for
the picture; on a phone a lower ratio is what looks soft), Adaptive on Fast (chosen for a steady frame rate).
Switching to Sharp restores the full ratio at once; no reload.

**Canvas size** (`resize()` and `VIEW` in `js/core/main.js`). The canvas's CSS size is set from the visible
viewport (`innerWidth`/`innerHeight`, or the visual viewport when larger, at zoom 1), not left to
`height:100%`: on iPhones a fixed element's `100%` is the height with the browser bars shown, which left a dark
band at the bottom in portrait once the bars were hidden. It is resized on `resize`, `visualViewport` resize and
`orientationchange` (again 150 ms and 600 ms later), and the frame loop compares the window size every
`VIEW.checkEveryFrames` frames for changes no event reported. The drawing buffer is whole pixels
(`floor(css x ratio)`); the composer (pixel ratio 1), FXAA's texel size, bloom and the reflection (half size) are
derived from that buffer, so they always match it (they used to get fractional sizes such as 589.5).

**Foam streaks.** The wake's foam sprites are drawn face-on at one depth, so the water nearer the camera cut
each one along a straight horizontal line, and a wake of overlapping sprites became horizontal streaks (very
visible in portrait). Foam is an `onWater` particle system (`js/core/particles.js`): a fragment below the sea as
seen from the camera takes the depth where its view ray meets the sea (lifted 0.2 m), so the water no longer
cuts it while the floats still hide it.

#### 4.4.2 Wind shelter (water shader and physics agree)

The lee of land is calmer: there the water shader leaves 15% of the ripples
(`shelterRule.chopInLee`) and no whitecaps (scaled by `(1 - shelter)^2`). The factor is
defined by one rule, with constants in `sim.env.shelterRule` (frozen):

```
distancesM = [60, 150, 350, 700, 1200]     heightCapM = 8
ratioOpen  = 0.002                         ratioCalm  = 0.025

u = -(windDirX, windDirZ) / |(windDirX, windDirZ)|          unit vector pointing upwind
ratio_i = clamp(heightAt(x + u.x * d_i, z + u.z * d_i), 0, heightCapM) / d_i     for each d_i
shelter = smoothstep(ratioOpen, ratioCalm, max_i ratio_i)                       0 open .. 1 full lee
          where smoothstep(a, b, v) = t*t*(3 - 2t), t = clamp((v - a) / (b - a), 0, 1)
shelter = 0 when the wind vector is (0, 0)
```
`heightAt` is the terrain height in metres (negative under water), i.e. `sim.world.heightAt`.
Land of 8 m or more shelters fully out to 150 m behind it, about 0.98 at 350 m, 0.37 at
700 m and 0.11 at 1200 m; lower land counts with its own height. Only the five probe points
are looked at, so a skerry narrower than the gap between two probes can be missed. Heights are
capped because the shader reads them from an 8-bit height map that stores -24 to +8 m.

The wind feature's Real tables keep `chop` at 0.1 or more: at 0 the water on High mirrors the
sun as a hard white disc. A full lee therefore still shows a faint ripple.

In JavaScript use **`sim.world.shelterAt(x, z, windDirX, windDirZ)`** (allocation-free, five
terrain lookups); `window.SeaplaneApi.shelterFactor(heightAt, x, z, dirX, dirZ)` is the pure
function behind it. The shader differs from it in two small ways: it samples the height map
(16 m texels, loaded chunks only: 4.5 km around the aircraft on Fast, 6.5 km on High, open
water beyond), and it stretches the probe distances by 0.7 to 1.3 from place to place so the
five distances do not show as bands. Physics should use the plain rule.

#### 4.4.4 Draw calls (core internals)

Every mesh is one draw call in the view and one more in each shadow map it casts into (one light on Fast, three
cascades on High), so many small meshes cost more than a few large ones of the same triangles.
- **Scenery** is already built that way: a chunk is one terrain mesh, one instanced mesh per tree kind and one for its
  rocks; a cabin, its dock and its settlement are written straight into one vertex-coloured geometry per material
  (`dock-view.js`, `cabin-view.js`: timber, roof, glass and the lamp halo); a landmark likewise. Each is disposed with
  its chunk. There is nothing small and separate left to merge there.
- **The aircraft** was the exception: about 160 meshes, most under 100 triangles (nine cylinders of six parts each,
  struts, cleats, gauges, the pilot and the passenger), each casting a shadow. `mergeStaticMeshes(model, keep)`
  (`js/core/static-merge.js`) runs once at the end of `buildPlane()`: every mesh fixed to the airframe is copied into
  the model's own space and merged with the others of its material and draw settings
  (`THREE.BufferGeometryUtils.mergeGeometries`, the add-on from the CDN, in the precache). The model still
  moves, turns and scales as one (`aircraft-look.js`), and the paint finds its colours in the merged geometries as it
  did in the parts. Kept apart (`keep`): the propeller, the four wing surfaces, the elevator, the rudder, the fuselage
  and its glass and interior (one geometry, three materials), the landing light and the six lights and their glows
  (strobes and beacon blink). Never merged: transparent meshes (sorted one by one), instanced meshes, meshes with
  children or a material array, mirrored meshes. The gauges' six needles share one material so that they merge.
  Result (1280 x 720, home berth): 46 meshes; a frame with the aircraft in view draws about 220 fewer calls on Fast
  (413 to 194) and 545 fewer on High (1420 to 875); with it out of view (its shadows are still drawn) 107 and 321
  fewer. The same triangles, and the same pixels within the run-to-run noise. If the add-on did not load the aircraft
  is drawn as built.

#### 4.4.5 Colour and the tree cards' edges (core internals)

- **Colour** (setting `tone`, saved as `set.tone`: **Filmic (ACES)**, the default, or **Neutral**; `js/core/tone.js`).
  Filmic is three.js's ACES Filmic curve, the look the game was tuned in. Neutral is Khronos PBR Neutral, three.js's
  `NeutralToneMapping`: it keeps hues and saturation and only compresses the top of the range, where ACES darkens
  the shadows and washes bright colours out (a blue sky goes grey). `TONE.neutralExposure` (1.33) puts Neutral's
  mid-grey where Filmic's is (0.18 in: Filmic 0.21, Neutral 0.20 out), so the choice changes colour and contrast,
  not brightness; it is the renderer's `toneMappingExposure` while Neutral is chosen. With the post-processing on
  (High) the grade pass in `postfx.js` tone-maps, with three.js's own curves (`tonemapping_pars_fragment`) and the
  renderer's exposure (uniform `uNeutral` picks the curve), and its saturation, warm highlights, cool shadows and
  vignette follow either curve. Without it (Fast) the renderer tone-maps (`renderer.toneMapping`), and the sky,
  water and particle shaders (they include `tonemapping_fragment`) follow. Either way a new choice shows at once
  (`applyTone()`): three.js keeps a program of a material for each curve it has been drawn with, so on Fast the
  first frame after a change builds the programs of the other curve (in the menu, where the setting is).
- **Hashed alpha test** of the tree cards (`js/core/alpha-hash.js`: three.js's `material.alphaHash`;
  Wyman and McGuire 2017). The plain test (`alphaTest` 0.42) cuts each texel hard; where the atlas is minified its
  mip levels average needles and gaps below the cut and a distant tree thins to its trunk. The hash drops a fragment
  whose alpha is under a random threshold fixed to the object-space position (before the sway, so it stays on the
  needles), scaled to the pixel footprint: soft fringes close up, a tree that keeps its body far away, no sorting.
  `ALPHA_HASH.gain` (2) doubles the alpha first, so texels of 0.5 and more always stay and near trees keep the
  density they had. **High only** (`ALPHA_HASH.on = HQ`): with no temporal anti-aliasing a hashed fringe is redrawn
  as the view moves. Measured on a slow sideways pan (4 cm a frame) over trees 110 m away, the tree pixels that
  change from one frame to the next went from 7.6 % to 11.3 % on Fast (MSAA does not smooth a discard) and from
  1.1 % to 2.0 % on High (FXAA does); close up the same as the cut on both. Fast keeps the cut and its picture.
  The shadow depth material keeps the cut on both (three.js copies the drawn material's `alphaTest`, 0 while the
  hash is on, onto a custom depth material, so the cut is written into `treeDepth`'s shader). A material opts in with
  `useAlphaHash(material, cut)`, which sets its `alphaHash` and `alphaTest`, and calls `alphaHashHook(shader)` in its
  `onBeforeCompile` (the gain, in front of three.js's test); `setAlphaHash(on)` switches every such material (tests
  and comparisons; the next frame rebuilds them).

#### 4.4.6 Shadows and reflections on the water (core internals)

**What it replaced, and why that looked wrong.** The aircraft's shadow used to be a flat cross-shaped quad
(`updateBlobShadow` in `main.js`). It was drawn with a basic material, and three.js r128 set `cameraPosition` only
for standard, phong, toon and shader materials (and any with an envMap), so the haze of a basic or lambert material
was worked out from (0, 0, 0), the middle of the home bay: kilometres away the dark quad turned the haze colour, light
grey to white. (three.js now sets `cameraPosition` for every material, and the fog chunks of `sky.js` read it.) The quad lay at the wave height under its centre: swell buried parts of it
and it flickered; it turned with the heading only (no stretch along the sun, no bank or pitch), sat too close to the
aircraft in a low sun and stopped above 140 m. On High the aircraft's mirror image (white) also came and went as the
frame budget shed and restored the reflection (rung 5, 4.4.3).

**The sun's shadow maps on the water.** The water's ShaderMaterial has `lights: true`, so three.js hands it the
directional shadow maps (the three cascades on High, the one sun map on Fast) and their matrices.
`WATER_SHADOW_GLSL` (`water.js`) reads the cascade that serves the point's view depth, split as the cascades split
the view for the land (`uShadowSplit`, from `csm.breaks`, so a shadow crosses the shore without a seam), with a bias
of 0.25 m plus 1.5 texels of that cascade (`sceneShadowBiasM`: no speckle along shores). The shadow maps are depth
textures that the GPU compares and filters itself (`sampler2DShadow`): one read gives the lit share of the four
texels round the point, and a depth cannot be read as a number. Docks,
cliffs, trees and boats now shadow the water; nothing new is drawn for it. Looking toward a low sun the side edges of a
hill's shadow on the water run toward the sun, so they stand almost upright on the screen.

**The aircraft's own shadow** (`water-shadow.js`, numbers in `water-shadow-model.js`, pure,
`tests/unit/water-shadow-model.test.js`). The cascades hold the aircraft too, but at half a metre to a metre a texel
it is a blob. So every frame the aircraft's shadow-casting meshes (the parts the shadow maps take; stand-ins share
their geometry and matrices, drawn white with no lighting) are drawn, seen from the sun, into a square texture of
their own (1024 px on High, 512 on Fast, with mips) just big enough for the aircraft and its soft edge, cut at the
water so a float's hull in the water casts nothing. The water projects each point along the light into the square:
the shape is whatever model is drawn, at any heading, bank, pitch and sun, the Sea Eagle as much as the Beaver. Its
edge is softened over the penumbra of the sun's disc (0.53 degrees) and its aureole, wider in haze
(`sunSpreadRad`): crisp on the water, a third of a metre at 30 m, the struts gone at 100 m. Four taps at the mip
level whose texels are half the penumbra (`shadowSampling`). It is not drawn when the sun gives no direct light, when
the blurred shadow would be fainter than 3 % (`shadowWorthDrawing`: some hundreds of metres up) or when it lies
outside the view. Within a cylinder along the light round the aircraft, and only for depths in the shadow maps that
are the aircraft's own (its depth along the light, give or take its radius: found with two more compares, the lit
share at the near end of that slab less the lit share at its far end or at the point, whichever is nearer the
light), the water ignores the cascades where the silhouette, widened by two of that cascade's texels (`dilateLod`),
is empty: the blob is gone and a dock's or a
tree's shadow next to the aircraft stays. The shadow lands where the light's path from the aircraft first meets land
or water (`shadowReachM`: twelve steps of `terrainHeight` along it), so over a hill or a shore under a low sun the
penumbra is that of the land it falls on, and the pass is skipped only when that whole path is out of view.

**The same shadow on the land.** The terrain takes the aircraft's shadow from the same square
(`landTakesAircraftShadow` in `water.js`, called from `terrain-material.js`), so it stays the same shape and
sharpness where it crosses the waterline (before, it turned at the shore from the crisp shape on the water to the
cascades' soft blob, half a metre a texel). The built-in soft filter takes five compared taps of the shadow map
(`LAND_SHADOW_TAP`, counted when the shader is patched: a three.js with another filter fails loudly);
in the terrain's copy of that chunk a tap lets off a depth within the aircraft's slab along the light, near its
widened silhouette (`aircraftOnLand`, one mip level: that of the cascade at the shadow, `uAirLand`), and after the
lights the sun's direct light is taken by the sharp shadow on the far side of the aircraft from the sun. Every other
shadow on the land is as it was. The aircraft still shadows itself, the docks, rocks and trees through the cascades
(those receivers keep its soft copy). Cost: inside the cylinder round the aircraft, one mip read and the four taps of
the square; elsewhere two dot products a pixel and a multiply per shadow tap. No draw call is added (High at the berth, taxiing,
at 30 m and at 100 m: 935 / 875 / 818 / 819 before and after; the frame times moved within the noise).

**How a shadow darkens the water.** In shadow the sun's direct light is taken away, nothing else: the glitter goes
(looking toward the sun the shadow is a hole in the glitter path), foam and the light the sun sends through a swell
fall to their shade, and the water's own colour (the light scattered up from inside it) loses the sun's share,
`uShadeDepth = 0.8 x directShare` (`waterShadeDepth`): on a clear day with the sun 25 to 55 degrees up the direct
beam is about four fifths of the light reaching the water. The sky the surface mirrors (the Fresnel term) stays. So a
shadow is darker, never black and never white: clear over the shallow teal at the dock and seen from above, faint at
a grazing look over deep water (that water is mostly mirrored sky), weaker as the direct light weakens (haze, dusk)
and gone under an overcast. Far away it fades into the haze like the water around it. Checked against photographs of
floatplanes over water (among them the U.S. Fish and Wildlife Service's public-domain "Floatplane casts its shadow
over lake near Kodiak Refuge"): a sharp dark shape alongside a moored aircraft, a soft cross that loses its struts a
few dozen metres up, faint over deep water seen at a low angle.

**The aircraft's mirror image** (`aircraft-reflection.js`). On High the mirrored scene (4.4.3, `renderReflection`)
holds the aircraft. Once the frame budget sheds it (rung 5, `uReflOn` fading to 0) the aircraft alone is drawn from
the mirror camera (`placeMirrorCamera`, `postfx.js`) into a half-size texture (layer 6, which the aircraft and the
lights carry; the same programs), and the water lays it over the sky it mirrors, `uAirRefl = 1 - amount`, broken by
the ripples like the rest of the reflection. At level 0 the pass is skipped and the picture is the same to the bit.
Fast has no mirrored scene, so it always draws the aircraft's image. On both settings the texture holds linear
light (half floats where the GPU can draw into them): three.js tone-maps and encodes only what it draws to the
screen, and keeps a second program of each of the aircraft's materials for this pass on Fast. The water swaps
the mirrored sky for the image before its own curve. Fast cuts its pass at the water under the aircraft with the mirror camera's near plane
(`clipMirrorAtWater`: an oblique projection, as three's `Reflector` does; only the projection's depth row changes),
so the floats' hulls under the surface no longer show in the mirror image; a clip plane would have given every
material of the aircraft one more program on Fast, which draws the view with none. (The thin bright line that runs
down from the tail in the mirror image, on both settings, is the fin's own reflection seen edge on from behind.)

**Cost** (`node tests/harness/water-shadow-shots.mjs --perf 1`, software GL, so the times only compare). The
aircraft's pass is one draw per shadow-casting part into the small square (33 to 36 on the Beaver), always on, and
its texture's mips: High at 1280 x 720, 913 / 843 / 789 / 791 draw calls at the berth, taxiing, at 30 m and at 100 m
became 949 / 879 / 822 / 824; a phone held upright on High 771 / 726 / 684 / 686 became 807 / 762 / 717 / 720. Fast
also draws the aircraft's mirror image while it can be in view (on and just over the water; the pass is skipped once
the image is off the screen): 206 / 190 / 183 / 183 became 285 / 269 / 216 / 216. Triangles grow by under 1 %. The
frame times moved within the run-to-run noise (two runs of the same High build differed by up to 15 %). On the water
every pixel takes four taps of one shadow cascade and four of the aircraft's square, the widened silhouette only
inside the cylinder round the aircraft.

#### 4.4.7 A picture that does not flash: the height map, a lost context, the flash log (core internals)

The owner's report, from the first version on, on an iPhone and on a Mac: "Time to time either full screen or parts
of visuals go white for a half of second and then back", "at random moments when i take off or speed up on water or
fly ... Just some parts of graphics like lake or the whole screen flash blank and back".

**The cause: the water read its height map one chunk off** (proved, fixed). The water shader knows the ground under
it from one small texture (`HM.tex`, one byte a sample, `water.js`): the heights of the chunks round the aircraft,
placed in the world by the uniform `uHM` (its origin). Where the ground is at the surface the water is drawn as shore
foam, pale grey to white. When the aircraft entered another chunk (every 1000 m, on the water or in the air),
`hmRecenter` moved the origin at once, but the texture went to the GPU only with the next batch, up to 0.25 s later
(the upload was held back so that chunks which join one after another go up together). In between every height was
read 1000 m from where it belongs. Where that put land "under" open water, the water there was drawn as foam: the
lake, or most of the picture, pale for up to a quarter of a second, then right again. Which border did it and how
much of the view went pale depended on where land lies a chunk away, so it looked random. Both graphics settings,
every device.
- *Now* the two go together (`sendHeightMap`, `chunks.js`): the uniform is set only where the texture is flagged for
  upload, so the shader never has one without the other. `js/core/height-map-sync-model.js` (pure, unit-tested) says
  when: a move of the window (`heightMapMoved`) is sent with the very next frame; joined chunks
  (`heightMapJoined`) still wait `everyS` 0.25 s and go together. `syncHeightMap(dt)` runs in `renderFrame` right
  after `updateChunks`, so a move is on the GPU before the frame that would show it. The cost is one more upload of
  the 448 x 448 byte texture per border crossed (it was already uploaded 0.25 s later; now the joined chunks that
  follow make a second one).
- *Proof* (`tests/e2e/flash.test.js`, the flash watch below): a level flight at 30 m across x = 0 from the home bay,
  drawn frame by frame as the loop draws. Before: one hit, the lower half of an upright phone flat pale for 0.2 s
  (`flat 0.2s 50% [0000/0000/1111/1111] chunks +2`). After: none, and the water's tiles keep their detail in every
  frame. On High and on Fast.

**A lost WebGL context** (`js/core/context-restore.js`). A browser may take the context away and give it back (iOS
under memory pressure or after a long time in the background; any browser when its GPU process restarts). While it is
lost the canvas is blank: dark here, the page behind it is `#0b1418` and the canvas has no alpha. three.js then
sets itself up again by itself. What was only ever drawn on the GPU did not come back: the procedural textures
(`textures.js`: the noise of the clouds and the foam, the water's ripples, the ground) and the environment map
(`env-map.js`), so the game went on with a sky without clouds, mirror-flat water and dark metal until the page was
loaded again. Now `restoreGpuContent()` draws them again on `webglcontextrestored` (`redrawGeneratedTextures`,
`bakeEnvMap`), sends the height map and asks for new shadow maps; the first frame after it is the picture from before
(the test compares them). `CONTEXT_LOSS.lost` / `.restored` count the events.

**The flash log** (`js/core/flash-probe-model.js`, pure, unit-tested; `js/core/flash-probe.js`). For a fault that only
a real device shows. Off by default, and then it is nothing but one `null` check per frame (no listener, no element,
no buffer). On: the Settings row **Flash log** (the last one) or `?flashlog=1` in the address (`?flashlog=0` off);
it stays on over a reload (store key `flashlog`).
- *What it reads.* After every drawn frame the canvas is drawn into a 24 x 24 canvas and read back; the grid is cut
  into 4 x 4 tiles, each watched by itself: its share of near-white pixels, its mean luminance, its luminance
  spread. A tile *jumps* when, against what it was 0.3 s ago, the white share rose by 0.4 (`white`), a picture with
  detail turned into one flat colour of another brightness (`flat`: a blank, whatever its colour), or the mean
  luminance changed by 60 of 255 (`bright`, `dark`; these count only when three tiles or more did so together: one
  or two are a plume of spray or a patch of the sun's glitter). A jump that is back within 1.5 s is a flash; one that stays is
  scenery (snow, a new view), and white that comes in slowly is not a jump at all. The constants are
  `defaultFlashConfig()`.
- *What it shows.* One small line at the foot of the screen (`.flash-log`, `base.css`; it takes no touches). Until
  the first hit: `flash log on · <GPU> · point <largest point sprite> px · <graphics> <pixel ratio>`. Then the last
  hit, two short lines the player can read out:
  `#3 12:04:31 flat 0.2s 38% peak 0% [0000/0000/1001/1111] chunks +1` (number, clock time, kind, length, share of
  the screen, highest white share, the tiles row by row, and what the game did in the 2 s around it) and
  `30 m 83 kt cam0 sun 24° rung 0 16 ms spray 21 foam 0` (height, speed, `water` when on it, camera, sun height,
  frame-budget rung, frame time, live spray and foam particles). The last 8 are kept on the device
  (`ff.flashlog.hits`). A touch-down splash, or the plumes of a take-off run seen from behind, can give a `bright`
  or `dark` line for the bottom row alone (`[0000/0000/0000/1111]`, `water`, spray in the hundreds): that is the
  spray itself, drawn as it should be.
- *The events it names* (`flashSnapshot`, compared frame to frame): the canvas size and pixel ratio, the frame-budget
  rung, an environment-map bake, chunks joined, shader programs made, the mirrored scene, the aircraft's shadow and
  mirror passes run or skipped, the game mode, the camera, the number of objects in the scene, the page hidden or
  shown, `context lost` / `restored`.
- *Checks made every frame while it is on.* `state:*`: the renderer as the main pass begins (`scene.onBeforeRender`:
  the target, the clear colour and alpha, `autoClear`, the clipping planes, the tone mapping, the output colour space,
  the viewport and scissor); `end:*`: the same after the frame, what a helper pass changed and did not put back;
  `nan:*`: a shader input that is not a finite number (the water's matrices and the aircraft's shadow uniforms, the
  height map's origin, the sea, the camera, the newest spray and foam particles). A flash with `(no event)` and none
  of these words is not in the game's own picture changes: then the line's GPU name and the tile pattern are what
  to go by. A flash the player sees while the log shows nothing is not in the WebGL picture at all (the browser's
  compositing of the HUD over the canvas).
- *For tests* (`tests/harness/flash-watch.mjs`): `watchFlashes(game)` switches the probe on with the watch's own
  clock, `fly(seconds, { framesPerDraw })` and `draw(dt)` draw with the game's own `renderFrame(dt)` (not
  `sim.debug.renderFrames`, which uploads the height map and lets the terrain settle first: that hid the fault
  above), and `report(dir, label)` gives the hits (their before / during / after pictures saved as PNG) and the
  per-frame trace.

**What else was looked at, and how** (so that the next hunt does not start over). With the fix in, the flash watch
flew about 2,570 drawn frames on Fast (8.5 minutes of flight) and 1,830 on High (6 minutes), on a phone held upright
at 3x (two High flights at 1100 x 620 too), drawn every 0.2 s of flight by the loop's own `renderFrame`: take-off runs into the sun and away from it, a step taxi at full power, touch-downs, a pass at 6 m
over a chunk border, both cameras (chase and wide), orbit angles down to the water behind the aircraft, six skies (morning to
night, haze, overcast, fog), most of a day in 24 s, weather blends of 3 s, wind 0 / 12 / 25 kt on a Real sea, two
other aircraft alongside, a climb through the cloud layer at 1700 m, a snow peak, Turbo x4 over three borders, and,
between frames of a flight, a turned screen, the frame-budget ladder up to its top rung and back, a new environment
map, a rewind, a camera change, new shadow maps. (On Fast only: the day, the weather blends, the snow peak.)
- *No white and no flat hit, no `state:` / `end:` / `nan:` word in any frame.* The helper passes (the mirrored scene,
  the aircraft's shadow and mirror image, the environment-map bake) leave the renderer as the main pass expects it.
- *The only hits were `bright` / `dark` lines of the bottom row*: the plumes of spray behind the floats and the
  touchdown splash, seen from behind, and the sun's glitter. They are drawn as designed (the spray's particle count is
  steady through a take-off run, 240 to 320; on a Real sea the floats skip and the plumes come in bursts); the
  detector now wants three tiles together for these two kinds.
- *Bloom cannot spread one hot pixel*: what the bloom pass blurs is capped at 1.0 (`postfx.js` writes the cap into
  the pass's high-pass shader; its targets are half floats and would carry more), so a glint of the sun on the
  water is no brighter to it than white paint, and at the game's threshold of 3.0 nothing that is not far brighter
  than white blooms at all. The pass's composite shader adds three times its `strength` of the blurred mips (r128's
  added once), so the game's 0.38 is handed over as a third; `postfx.js` throws if that shader has changed.
- *The spray and foam sprites* stay small in the chase and wide cameras (at 390 x 844: spray to 170 px, foam to 340 px
  of the canvas' 507); only an orbit camera put down behind the aircraft, over its wake, sees foam sprites of 800 px.
- *The clouds* are one shader layer on the sky dome, not sprites; nothing pops when the aircraft climbs through it.
- *Not testable off the device*: how the browser composites the HUD's blurred panels (`backdrop-filter`, seven rules)
  over the canvas, and a GPU driver's own faults. The page behind the canvas is dark and the canvas has no alpha, so
  a frame that is not drawn shows dark, not white.

### 4.5 Aircraft: `sim.aircraft` (features write, the core reads)

```
emptyMassKg: 1560, payloadKg: 160, fuelKg: 180, fuelCapacityKg: 260,
engine: { running: true, powerScale: 1, idleHold: null, switchedOff: false, idleStart: false },
liftScale: 1   multiplies the wing's lift coefficient (a STOL kit, a bigger wing: above 1)
dragScale: 1   multiplies the airframe's parasite drag (fairings: below 1)
moor: null     or { x, z, headingDeg, pullMs? }: a line made fast to a dock (people or freight going over a float)
totalMassKg()  -> empty + payload + fuel (never below 800)
thrustScale()  -> engine.running ? max(0, powerScale) : 0
setLook(look)  -> the look now. How the aircraft is drawn: { span, length, paint } (below). null: the default
look()         -> the look now (a copy): { span: 1, length: 1, paint: null } by default
registration() -> 'C-GFLT': the player's registration (js/core/aircraft-registration.js); other aircraft never wear it
```
Physics reads the total mass, the thrust scale and the two scales on every step (default 1900 kg, full
thrust and both scales 1, which multiply by exactly 1: the flight is bit-identical to before). A value
that is not a positive number reads as 1. The moments of inertia are fixed; load does not change them. With the engine off the
propeller slows, the RPM read-out goes to 0 and the engine sound fades out (on the sound's own clock: also while the
flight is paused behind the menu or a board, where the propeller's speed stands still; `heardRpm` below); in the air the propeller still
windmills and drags like an idling one (`propellerDragAreaM2` in `js/core/physics.js`, PLAN 1.7).
`plane.massKg` is the mass physics used on the last step.
`engine.idleStart`: set for one frame by the aircraft feature when the pilot starts the engine with the engine
switch (4.13): the core puts the power lever to idle then, in the air too, so the engine always comes back at idle.
`engine.switchedOff`: true while the pilot has the engine switched off (set by the aircraft feature's `failEngine` with
reason `'pilot'`, cleared when it runs again): the core holds the power lever at idle as for `idleHold` below, with its
own words ("press START"), until START.
`engine.idleHold`: null, or the words to show while a mission holds the power lever at idle (people climbing on or
off the floats, 4.15 `createEngineHold`). While it is set the lever stays at 0, whoever moves it (touch, keys, a
task, `sim.debug`), and the pilot pushing it up is shown the words as a toast (at most every 4 s). An engine that
starts again while the aircraft sits on the water (a hold released, fuel again) starts at idle, whatever the lever
was left at; in the air the lever stays where it is. A reset, a placement or a rewind sets the lever itself
(`js/core/input.js`, `settleThrottleForEngine`). Every reset on the water puts it back to null.
`moor`: null, or the line a mission made fast to a dock while people or freight go between a float and the deck
(4.15 `shared/mooring.js`): `{ x, z, headingDeg }` where the aircraft lay. While it is set and the aircraft is on
the water the core holds it there, like a line to a cleat: its speed over the water goes toward a small pull back to
that place (`aircraftMooringSpeed` in `js/api/aircraft.js`: taken up at 4/s, a pull of 1.5 m/s per metre off, at
most 0.5 m/s) and its rate of turn toward its heading (`aircraftMooringTurn`), so wind, waves and current do not
move it off the fenders. The core lets the line go (sets it back to null) as soon as the throttle is above idle
(0.05: the pilot is leaving, and the missions' drift-off rule applies as before) or once the aircraft is more than
6 m from it (a reset, a placement, a rewind). `pullMs` (left out on a plain line): a line thrown from a dock to an
aircraft lying a few metres off that the pilot cannot bring in (4.15, *A line from the dock*) is made fast where the
float will lie against the fenders and draws the aircraft in there no faster than this (m/s; up to
`MOOR.maxLinePullMs`, 1; anything else, NaN and 0 among them, reads as the plain 0.5). Null by default: physics reads
nothing then, the golden flights are bit-identical.

**The look** (`js/core/aircraft-look.js`; what a look may be: `aircraftLook` in `js/api/aircraft.js`). Looks
only: the physics never reads it, so the golden trajectories cannot change with it.
- `span` scales the model sideways and in height alike (so the propeller disc stays round), `length` along the
  fuselage; both 0.5 to 2, anything else reads as 1. The model is lifted so that the keel of its floats stays
  where it was: a bigger type still sits on the water. The cockpit camera follows the scale; the shadow and the
  mirror image on the water are those of the model as drawn (4.4.6).
- `model` names the model drawn: `'beaver'` (the default; anything unknown reads as it) or `'seaeagle'`. The
  player's aircraft is one root (`plane.root`) with one model under it; `showAircraftModel(id)` takes the model
  shown off the root, puts the other on, and points `plane`'s parts at it (`AIRCRAFT_VIEW_PARTS`: `model`, `props`,
  `discs`, `blades`, `sFL sFR sAL sAR`, `elevP`, `rudP`, `interior`, `strobes`, `beacon`, `registration`), so the
  frame loop, the cameras, the drop replay and the copies drive either by the same names (`props` and `discs` are
  arrays: one propeller or two). A model is built the first time it is wanted (`aircraftModel(id)`), never while
  the game loads; the event `aircraft:model` (`{ model }`) follows a change. The Beaver that comes back is the
  model that was taken off, in the paint and at the size it was built with: nothing is written to it while the
  other is shown.
- `paint` is null (the paint the model is built with: each type's factory colours) or `{ body, accent, trim, nose }`
  as `0xRRGGBB`, any of them left out (that part keeps its factory colour). On the Beaver body is the white, accent
  the red (stripe, fin, wing tips, rudder), trim the gold line, nose the cowl. On the Sea Eagle (below) body is the
  white of the lower fuselage, the wing and the tailplane, accent the steel blue above the two-tone split, the fin
  and rudder, the wing and tailplane tips and the nacelles' top halves, trim the light line in the blue just above
  the split, nose the radome, the panel ahead of the windscreen and the intakes. The parts are found once on each
  model by the colours it is built with (vertex colours and plain painted materials): the Beaver's are
  `AIRCRAFT_LOOK.basePaint`, a model built in others names them in `model.userData.basePaint` (the Sea Eagle:
  `SEA_EAGLE.paint`; copies keep it). A scheme rewrites those and leaves windows, belly, floats and metal alone.
- The default look writes nothing: the scale stays exactly 1 and no colour is touched, so the standard aircraft is
  drawn as before (`tests/e2e/career-look.test.js` sets a look, takes it off and compares every vertex colour,
  material colour and the model's matrix bit for bit; the colour buffers of an aircraft never given a look have
  never been written). Setting the look that is on already does nothing.
- Features set the look through the aircraft service's `fit` (4.13), which also puts the default back at every
  reset on the water: every task starts with the standard aircraft in its original paint.

**The airframe** (`js/api/airframes.js`, pure; `sim.aircraft.airframe`, `'beaver'` by default; `sim.aircraft.shape()`
gives its frozen record). Where the look says what is drawn, the airframe says what the physics touches the world
with, and both are data per type, in the Beaver's model axes with the floats' keel at y -2.33 for every type:
- for the physics (`js/core/physics.js` `buildAirframeShape`, read at every step through `B.shape()`): the float
  track and the three points each float rides on, the bow and stern points that touch only the ground, the float's
  loft sliced for the docks, the fuselage's probes, the hard points (wing tips, propellers, nose, tail, fin), the
  parts a tree can stand in with what the crash is called along them, the wing's points over a dock and the strike
  points (tail, propellers). The Beaver's numbers are the original constants, moved: the same arithmetic gives the
  same bits, so the golden flights did not move. A body of the traffic takes its own, and its type's fit
  (`createAircraftBody({ airframe, powerScale, liftScale, dragScale })`, 4.26);
- `people`: where the missions put people and lines (float track and deck height, the float's ends, the door, the
  cabin floor, the cleats, the spreader bars, the engine and the fuel filler). The missions read them through
  `shared/craft-config.js` (4.15);
- `view`: how far back and up the chase and the wide camera and the menu's orbit sit (`camera.js`);
- `sound`: `'radial'` or `'twinTurbine'` (`js/core/audio.js`). The radial is the game's original sound, untouched.
  The twin turboprop is a graph of its own, made the first time it is heard: a sawtooth per engine through one
  lowpass, 1.3 % apart so that they beat as two engines do, two sines far above them for the turbines' whine, a
  band of noise for the hiss; no bark. Its numbers are `twinTurbineSound(rpm, { note, silent, away })` in
  `js/api/engine-sound.js` (pure, unit-tested). Both types play the engine speed `heardRpm(rpm, windDown, nowS)`
  (same file): the propeller's, but once the engine gives no power (`thrustScale()` 0: switched off, failed, out of
  fuel) never above its wind-down from that moment (`engineWindDown`; time constant `ENGINE_WIND_DOWN.TIME_S`, 0.6 s,
  the physics' own; 0 below 0.001), worked out on the sound's clock. The physics winds the propeller down only while
  the flight runs, so without it a stopped engine was heard on, at the speed it had when the menu or a board paused
  the flight. A reset or a rewind starts the wind-down again. `sfx.engineLevels()` reads the voices' loudness now
  (`{ radial, hum, whine, hiss }`) for the tests. The twin's graph is made once and kept: a change of type quiets the
  other type's voices, it makes and leaves no node.
- `modelOrigin`: where the model's origin sits in the physics' body axes, `[0, -0.15, 0.95]` for every type
  (`AIRFRAME_MODEL_ORIGIN`; the core's `MO`): a model point plus it is a body point. The wildlife's collision probes
  are worked out from the airframe with it (4.16);
- `floatOuterM`: how far out the floats' outer sides are. A flight starts at the home berth laid out for the
  Beaver's floats; the aircraft service moves an aircraft that is still exactly there to its right by the
  difference when the fit gives it wider floats (and back), so the Sea Eagle starts beside the pontoon, not in it.
- `SeaplaneApi.dockFootprint(frame)`: what a type meets a dock with, in body axes, for the placement at a berth
  (4.6 "Put at a dock"): `probes` (the float slices and the fuselage, upright cylinders `{ x, y, z, r, hh }`),
  `tips` (the two ends of each float as drawn), `points` (the wing's and the strike points) and `floatOuterM`.

**The Sea Eagle** (`js/core/aircraft-model-seaeagle.js`, `airframes.js` `seaeagle`): a twin-turboprop high-wing
floatplane, 19.8 m span and 16.4 m long, a boxy cabin with seven windows a side and a door over each float, the
engines under the wing, a tall fin with the tailplane part-way up it, floats 1.36 times as wide and 1.46 times as
long as the Beaver's on a 1.98 m track. Built in its own coordinates in a group lifted 0.59 m so that the keel is
the Beaver's, with the Beaver's helpers and its kit (`plane.kit`: the materials that carry no paint, the float's
loft, the pilot, the lights), so the two share shader programs. It is built in factory colours of its own
(`SEA_EAGLE.paint`, PLAN 53): steel blue (`0x2b4866`, which the game's light shows as a mid steel blue) over white, split along the fuselage at 0.30 m (just under
the windows) along the cabin, the line swept down to the radome and up to 0.60 m toward the tail cone (above the
registration; `SEA_EAGLE.split`, `seaEagleSplitY`), a light line (`trim`) two rows of the mesh into the blue; the fin,
fillet and rudder blue; the wing and tailplane white with blue tips; the nacelles blue over white behind a dark
intake lip; a dark radome and anti-glare panel; the belly white. The split follows a row of the fuselage's mesh
on every ring, so the edge runs along it. Built in four colours as the Beaver is, so every paint scheme fits it
(the hangar lays some out differently on it, 4.18 *Paint*); its registration is drawn by `aircraft-registration.js` on its own
fuselage and wing textures (C-GFLT on the rear fuselage both sides, on top of the right wing and under the left)
with the clean patches kept for the copies. Measured at the home dock, summed over its meshes: about 85,000 triangles in 48 objects (the Beaver: about 76,000
in 50); over all passes of a High frame 191 draw calls and 357,000 triangles (the Beaver: 205 and 320,000), of a
Fast frame 82 and 147,000 (the Beaver: 88 and 132,000). The static parts are merged per material (4.4.4).

### 4.6 Tasks and flight state

```
sim.registerTask(def)        def: { id, title, tag, brief, after?, hidden?, start(ctx), update(ctx, dt), end(ctx) }; same
                             id replaces; a new task is listed last, or right after the task whose id is `after`.
                             hidden: true keeps it out of the Lessons list (the work game `career`, which has the
                             menu's main tab, 4.18, and the test flight `free`)
sim.tasks                    the live array of task definitions
sim.startTask(id)            -> Promise. Does what the Start button does: sound on, steering set up,
                             menu closed, aircraft reset at home, def.start(ctx). Throws RangeError for an
                             unknown id. The task has started when the call returns, unless tilt steering
                             still has to ask for the motion sensors (then await the promise).
sim.mode()                   'loading' | 'menu' | 'fly' | 'result'
sim.activeTaskId()           id of the running task, or null
sim.plane                    live, read-only view of the flight state (below)
sim.rewind(seconds = 30)     -> { fromTime, toTime, seconds, crashed } or null. Rewind (below)
sim.canRewind()              -> true while a rewind is possible
sim.addRewindState({ create, capture, restore }) -> remove()   a feature's state that goes back with a rewind
```

`sim.plane` (also `ctx.plane` in tasks). Vectors are live THREE objects: read them, do not
keep or change them.

| Field | Unit | Meaning |
|---|---|---|
| `pos`, `vel` | m, m/s | position and velocity over the ground (THREE.Vector3, world axes) |
| `q`, `angVel` | -, rad/s | attitude quaternion; angular velocity in body axes |
| `ias`, `kt` | m/s, kt | airspeed |
| `groundSpeed` | m/s | horizontal speed over the ground |
| `vs` | m/s | vertical speed (up positive) |
| `altFt` | ft | height of the floats above sea level |
| `heading` | degrees | 0..360 clockwise from north |
| `pitch`, `bank`, `alpha`, `beta` | rad | attitude and flow angles |
| `g` | g | load factor along the aircraft's up axis |
| `stall` | boolean | wing is stalled |
| `throttle`, `rpm` | 0..1 | lever position; engine speed as a fraction (0.12 idle, 0 stopped) |
| `flaps`, `flapPos` | notch, 0..2 | selected notch 0/1/2; actual flap travel, moving gradually toward the notch |
| `onWater`, `flying` | boolean | floats touching water now; a take-off was announced and no touchdown since |
| `airTime`, `waterTime` | s | time since leaving / touching the water |
| `lastTouch` | object or null | last touchdown: `{ x, z, vs, ias, gs, time, pitch, bank }` |
| `crashed`, `crashReason` | boolean, string | |
| `wind` | m/s | air velocity sampled at the aircraft on the last step (THREE.Vector3) |
| `massKg` | kg | mass used by physics |
| `trim` | -1..1 | elevator trim: -1 full nose-down, 0 take-off trim, +1 full nose-up (Elevator trim, below) |
| `time` | s | simulation time |

Task context `ctx` (unchanged from the original game, plus `ctx.world` additions):
`ctx.plane`, `ctx.time` (seconds in this task), `ctx.rand()` (seeded per task start),
`ctx.world` (same object as `sim.world`), `ctx.objective(title, text, progress)`,
`ctx.target(pos | null, label)` (where to fly: the task's navigation target with an optional name, 4.9), `ctx.action(label, fn)`, `ctx.toast(text)`, `ctx.autopilot(fn | null)`,
`ctx.coach(cmd | null)` (the instructor's stick display), `ctx.placeAirborne(pos, headingRad, airspeed)`,
`ctx.placeOnWater(pos, headingRad)` (its water twin: at rest on the water at `pos` { x, z }, e.g. to start or
resume at a dock; emits `reset` with `airborne: false` and so restores the default aircraft, 4.13),
`ctx.setThrottle(0..1)` (moves the power lever, e.g. to cruise power after `placeAirborne`; the
pilot can move it again at once), `ctx.setFlaps(0 | 1 | 2)` and `ctx.setTrim(-1..1)` (the flap notch and the
elevator trim of a flight put back where it was left), `ctx.complete(text, stats)`, `ctx.fail(text, stats, headline)`
(`stats` as for `complete`; `headline` replaces the result title "Crashed" for a failure that is
not a crash; both optional).

**The tasks there are.** The game is one task, the work game `career` (hidden; `js/features/career/`, 4.18). The
Lessons list has `school` and `school-fly` (Landing school, 4.20) and `rings` (the Ridge run,
`js/core/tasks/ridge-run.js`). `free` (`js/core/tasks/test-flight.js`, hidden, title "Test flight") is a plain
flight from home with no job and no events: only `sim.startTask('free')` starts it (the tests, the tools, the
browser console). It keeps the id of the free flight the game once had, so the golden flights and the tests that
need "an aircraft at home" stay as they were. The result screen ("Lesson complete", or the crash) offers Rewind
30 s, Fly again and Menu; a task that completes is a lesson.

**Contact with land, trees and docks** (`physicsStep` in `js/core/physics.js`; the numbers are in three pure,
unit-tested models). All three only add to what was there: in open water and in the air nothing changes, so the
golden flights are the same bit for bit.
- *Floats on the ground* (`js/core/ground-contact-model.js`). Every float point at or below the ground (a beach, the
  bottom of shallow water, a meadow) is pushed out along the ground's normal (the slope measured over 2.5 m) and held
  by Coulomb friction: up to 0.7 of its load without moving (a stiff spring to where it came to rest), 0.55 of it
  while it slides. Four ground-only points at the bows and sterns of the floats keep the aircraft from pivoting about
  a float's middle. Full power is about 45 % of the weight, so a float nosed onto a beach stops there, is pushed at
  most a little further while the sterns are still afloat, and never climbs a hill. There is no reverse thrust: a tow
  (career), a rewind or the wind gets it off. Touching the ground at more than 4.5 m/s is still "Ran aground at speed"
  / "Floats struck the bottom". *Running aground* (`agroundReason`): with every float point out of the water and at
  least one on the ground, moving more than 3 m over the ground is "Ran aground", and resting for 1 s on ground
  steeper than 0.35 (rise per metre) is "Ran aground on a steep bank". Both are ordinary crashes (crash screen,
  debrief, rewind, the career's tow).
- *Trees* (`js/core/tree-collision-model.js`). The scenery's own trees (the per-chunk list `chunks.js` builds;
  `scenery.js` indexes each chunk's trees in a 25 m grid on `chunk:add` and drops them on `chunk:remove`) are bodies
  of revolution: a conifer a cone on a short trunk, a broadleaf a trunk under a round crown, a little inside the drawn
  branch tips. Each step, when the aircraft is below the tallest tree near it, three straight parts are tested
  against the trees within 16 m: the wing from tip to tip, the fuselage from the propeller to the tail, the fin.
  Crash reasons say where: "Wingtip hit a tree" (the outer 1.8 m), "Wing hit a tree", "Propeller hit a tree",
  "Fuselage hit a tree", "Tail hit a tree".
- *Docks* (`js/core/dock-collision-model.js`, `js/core/dock-collision.js`). Every dock is solid: the volumes come
  from its own layout (`dock-model.js`: a pile is one post, planks side by side one slab; the timber and the glass,
  not the thin roof plates). Every deck has a **skirt** (`layout.skirt`, `addDeckSkirt`, not drawn): one block from
  the deck's top down to -3 m (a floating deck's: to the bottom of its floats), out to the faces of the fender posts
  on a berth face, the fascia on an end and the cap ends along a pier. The skirt is the deck's solid, and
  `dockSolids` leaves out everything wholly inside one (planks, stringers, caps, piles, fascia, fender posts): to the
  aircraft a dock is a block with smooth faces, with nothing under its deck. Without it the deck was a thin slab
  1.04 m up and the float tops are 0.2 to 0.9 m up, so the bow of a float went in under the deck between the fender
  posts (1.8 m apart) and the piles, which pushed it sideways, each its own way, and held it against full power and
  full rudder (the owner's "stuck on the dock"; `tests/e2e/dock-depart.test.js`). A cabin's dock is 28 solids
  instead of 62. What stands on a deck or out from a face (bollards, cleats, crates, drums, the lamp, a shed, a
  ladder) stays solid by itself. The solids are registered where it is built (`registerDockSolids` in `dock-view.js` for the
  home dock and `sim.world.addDock`, in `cabin-view.js` for a cabin's dock) and placed from the THREE object at the
  time of the question, so a dock is solid wherever it is drawn. The floats (slices every 0.5 m), the cowling, the
  belly, the rear fuselage and the tail are upright probes: a probe in a dock is pushed out level, firm but soft
  (60 kN/m and 9 kN·s/m a probe: a bump comes back at about a fifth of its speed), with friction 0.3 along the face,
  so the aircraft slides along a dock, rests against it and is pushed round it as it turns; held nose on against a
  face at idle, the rudder swings it away and it taxies off. Nothing holds the aircraft at a berth: the work game
  only reads where it is (`berth-model.js`), the engine idles on and the power lever stays free. Closing on a dock faster
  than 3.2 m/s (about 6 kt) is "Struck the dock" (the wreck stops at the dock instead of coasting through it). The wing (its chord line, with the dihedral) and the fin top are
  points: they pass over decks, bollards, crates and a berth head's low lamp and crash only into what stands taller
  (a shed, the tall lamp beside one, a flag pole): "Wing struck the dock", "Wingtip struck the dock", "Tail struck the dock". The windsock on a dock is a
  feature's object, not part of the layout, and is not solid.
  A feature's own solid (`sim.world.addSolid`, 4.7: the rescue's skiff) is kept and asked for the same way. It may be
  under way (`setVelocity`: the contact and the 3.2 m/s crash limit then go by the speed the two close at, not the
  aircraft's own) and light (`soft`: the aircraft feels that share of the push). Both are read only for such a
  solid: a dock is pushed against exactly as before, and the golden flights are unchanged.
- *Put at a dock* (PLAN 63; `js/core/berth-place-model.js`, pure, and `js/core/berth-place.js`). A dock's push is
  for an aircraft that taxies against it. An aircraft that is *put* into a dock (a tow, a repair, a journey that
  goes on, a reset) is deep in it at once, and the push then throws it: the Sea Eagle's float sterns reach 6.44 m
  behind its middle, the Beaver's 4.85 m, and the place the work game used to tow every type to was worked out for
  the Beaver (0.8 m ahead of the berth point). There the Sea Eagle's sterns were 1.2 m inside the head's skirt. At
  a straight jetty the push pitched its nose up, its tail dropped into the head and two tail probes held it there
  against the engine (the owner's "towed to a dock and now it's stuck"); at an L-pier and a quay it was thrown 5
  to 10 m off; at Lindvik it was "Struck the dock". Two things keep an aircraft out of a dock now.
  - **Where a type lies at a berth** is one pure function for every airframe: `berthPose(berth, footprint, cfg)`,
    in the game `sim.world.berthPose(berth, airframe)` (4.7). The footprint is the airframe's own
    (`SeaplaneApi.dockFootprint` in `js/api/airframes.js`: the dock probes, the ends of the floats, the wing's and
    the strike points). Off a dock's head the aircraft lies nose out along the berth's lane, so far ahead of the
    berth point that every part of it that is not higher than all that stands at a berth is 0.4 m seaward of the
    fender line, whatever the angle between lane and dock, up to 60 degrees (`berthAheadM`). What stands at a berth
    reaches 2.2 m above the water on a head (4.7) and 2.04 m at a fishing boat's side; the rule is 2.3 m
    (`lowBelowM`), and it is asked of the aircraft as it floats, not as it is put: `resetPlane` puts the middle
    2.3 m up, and the aircraft then settles onto its floats, to 1.9 m light and 1.65 m at four tonnes (`settleM`
    0.7). So the floats, the fuselage and a Beaver's whole tail (its last probe floats 1.5 m up) are beside the
    dock, and only the last 2.4 m of a Sea Eagle's tail (2.35 m up and more) lies over it: the Beaver is put
    2.94 m ahead of the berth point, the Sea Eagle 4.49 m, their float sterns 2.4 m off the fenders. (A Beaver put
    0.8 m ahead was itself not clear: with the lane 40 degrees off the dock its tail lay 0.24 m in what stands on
    the head, and at a fishing boat its tail, over the hull's side when it was put, was 1.2 m in it two seconds
    later and the boat threw the aircraft off at 3.8 m/s.) Nose out along the surveyed lane, the way off is open
    water: ENGINE START and power is all it takes to leave, for both types, at every dock; the float sterns are
    within the 6 m a line from the dock reaches (4.15), and to load at the deck the pilot lays a float against it
    as after any arrival. At the home berth (within 1 m of START) the aircraft lies
    beside the pontoon, to its right by what its floats are wider than the Beaver's (`berthBesidePontoonM`: the Sea
    Eagle 0.78 m). `tests/unit/berth-place-model.test.js` puts both types at real sites (cabins with a jetty, an
    L-pier, a quay and a floating pontoon; villages, lighthouses, logging camps and research stations with all
    that stands there; the home dock), the lane swept from -60 to 60 degrees, and asks for no part in a solid, put
    or settled, no wing point in one, the berth within boarding distance and a clear way straight off; every
    fishing boat within 16 chunks with its own lane (a boat's wheelhouse and mast are taller than a wing: a lane
    that swings a Sea Eagle's tail into one is the watch's to mend, below). `tests/e2e/dock-berth.test.js` tows
    both types to docks in the game, starts the engine and taxies away.
  - **The placement watch** is the safety net. `resetPlane` and a rewind's restore arm it (`watchPlacement`);
    it ends when the pilot opens the power lever, when the aircraft is 6 m from where it was put, in the air or
    crashed, or after 30 s of flight. While it is armed, `settlePlacement` runs before each step of the player's
    aircraft (`physicsStep`): at rest (under 1 m/s), with the docks that have streamed in so far within 16 m
    (`collectDockSolids`, the light solids of features left out), an aircraft that lies **in** a dock (a probe
    deeper than 0.3 m, three times what a fender gives, where it is or where it will be once it has settled, or a
    wing or strike point inside a solid) is moved to
    the nearest clear place (`clearPose`): straight ahead in steps of 0.25 m, up to 25 m, unless another of twelve
    ways round the compass is shorter by more than 4 m; only where the water is 1.2 m deep under the middle and
    under the ends of both floats. It is put there level and at rest, as `resetPlane` does, with nothing else of
    the flight touched (the engine, the fuel, the load, the job aboard), and `placement:clear` is emitted (5). An
    aircraft that lies *against* a dock, as a pilot who taxied in leaves it (a tenth of a metre into the fender),
    is not touched, so a normal docking feels as it did and a journey saved alongside comes back alongside. This
    is how a journey saved while stuck is mended: it is loaded where it was saved, the dock streams in, the watch
    finds the aircraft in it and moves it out, once. The docks stream in after the aircraft is put, which is why
    the watch looks at every step and not only at the first. Away from every dock the watch costs one comparison
    a step and changes nothing: the golden flights are bit-identical.

**Rewind** (PLAN 1.6, `js/core/rewind.js`; the ring buffer is `js/core/rewind-history.js`, pure).
- *Recording.* At the start of every flying frame, at most every 0.5 s of simulation time
  (`REWIND.recordEveryS`), the flight is copied into the next of 81 preallocated snapshots (40 s,
  `REWIND.depthS`; the oldest is reused, nothing is allocated): every field of the flight state (position,
  velocity, attitude, angular velocity, throttle, rpm, flaps and flap travel, air and water timers, the
  touchdown and lift-off records, `flying`, the read-outs, the wind at the aircraft, the clock), the elevator
  trim (`trimState`: position and what Auto has taken over, `REWIND_TRIM_FIELDS`), the smoothed
  controls, the task clock (`ctx.time`), the camera, and every state registered with `sim.addRewindState`.
  Nothing is recorded in the menu, on a result screen or once crashed. A `reset` (task start, `placeAirborne`,
  `sim.debug.reset`) and every `task:start` begin a new history.
- *When.* `canRewind()` is true during a task that has recorded something, while flying, on the crash
  screen or in the pause menu; not after a mission ended. The crash screen offers **Rewind 30 s** (the main
  button) next to Fly again and Menu; the pause menu has **Rewind 30 s** next to Resume; **R** does the same
  on both screens. It is a training aid, always there, not a setting.
- *Where to.* `seconds` before the crash (its `crash` event time; the wreck's sinking afterwards does not
  count), or before now when there was none: the newest snapshot at or before that time, the oldest when the
  flight is shorter. Snapshots after it are dropped, so rewinding again after the next crash counts from the
  new crash and can reach further back.
- *The task goes on.* A crash no longer ends the task: the crash screen comes up 1.8 s of flying time later
  with the task still active behind it (its `update` is not run while crashed). A rewind puts the pilot back
  into it: objective panel, target marker, action button, autopilot and coach are as the task left them, and
  the task's own progress (rings passed, comfort, cargo) stays as it was at the
  crash. Only ending the task from the crash screen (Fly again, the menu, or any new task start) fails it:
  `task:fail` then `task:end`. A task that wants its own state to go back registers it with
  `sim.addRewindState`.
- *Right after.* The aircraft is restored exactly; the throttle lever, flaps button and HUD show the restored
  values, spray and foam are cleared and the camera is where it was. The flight goes on at once, from a clean
  step, with no countdown and no wait (PLAN 39: the owner asked for no "Resuming in N…"); tilt is re-centred.
  The pause menu's Resume and Continue flight go on at once too.
- *Features.* `sim.addRewindState({ create() -> slot, capture(slot), restore(slot) })`: `create` is called
  once per snapshot when registering (so capturing allocates nothing), `capture` fills a slot 2 times a second,
  `restore` gets the slot rewound to, after the core state is back and before `rewind` is emitted. Registering
  clears the history (register at install). Errors are caught and logged. Then `rewind` `{ fromTime, toTime,
  seconds, crashed }` is emitted for everything else that wants to react (sim times in s). The aircraft
  feature registers the fuel and the trouble (an engine that ran dry or quit rough since runs again, a leak that
  began since is gone; at Fuel & weight Off the fuel stays the default; a mission's engine failure and the cargo
  stay as they are); the flight log treats a rewind like a
  reset where the aircraft is now (a landing being judged is dropped; the crash stays logged). The wind needs
  nothing: gusts and drift are functions of the sim time, and its terrain look-up starts afresh when the
  time goes back. The Real sea state is not rolled back (it eases slowly anyway).
- *The whole world* (PLAN row 69; the owner: "All game state should be tracked so everything should rewind to that
  state"). After a rewind to a moment the game is in the state it had at that moment, as one world. Each part is a
  `sim.addRewindState` state of its owner: the work game's whole journey with Coast Air (4.18, *A rewind takes the
  whole world back*), the docks found (4.18), the air traffic and the captains' aircraft in the world (4.26, *A
  rewind*), the aircraft's fuel and trouble (4.14), the day's clock (4.19), the landmarks and settlements found (4.24: one found since is not found, is off the map
  and out of the save, and is found again when flown past), the chase (4.9: which aircraft was
  chased; a chase that a wreck ended since is on again, one of an aircraft that is not in that world ends with no
  note, the pilot's own pick or drop stays). **What does not go back**, on purpose: the records of what was flown
  (the logbook's entries, the crash and its debrief), the mark "flown with a rewind" on a job and a streak that a
  crash ended (4.18: the price of a rewind), the settings, and the wildlife (boats and whales carry no game state;
  they are cleared round the aircraft, 4.16).
- *Exact.* With the same controls, a rewound flight flies the same trajectory again bit for bit (checked in
  `tests/e2e/rewind.test.js`, still air).

**Elevator trim** (PLAN 1.7, `js/core/trim-model.js` pure and unit-tested, wired by `js/core/trim.js`).
- *What it does.* In the air the stick commands a pitch rate that is balanced by the wing's angle of
  attack away from a stick-neutral angle (`physics.js`, the `PITCH` constants); the trim shifts that
  stick-neutral angle (`trimAlphaRad(position)` is added to it), so it sets the speed the aircraft settles at
  hands-off. Position -1 .. 0 .. +1: 0 is take-off trim (the original aircraft, about 78 kt hands-off with
  flaps 15, about 90 clean), +1 adds 0.15 rad (about 61 kt hands-off clean, stall + 5 kt), -1 takes away
  0.04 rad (about 110 kt). The wheel runs at 0.2 positions/s (`ratePerS`; neutral to a stop in 5 s), by hand
  or by Auto. Every `reset` (task start, `placeAirborne`, `sim.debug.reset`) puts it back to take-off trim.
- *Setting* **Trim: Auto / Manual** (store key `set.trim`, default Auto). *Auto* plays the pilot trimming off
  the stick pressure: while the pitch input stays within 0.04 of where it was for 1.6 s (`autoHoldS`), the
  wheel runs that way at its own rate and the controls get the input less what the trim has taken over
  (`trimAbsorbed`), so the aircraft keeps the same angle of attack and the stick can go back to centre.
  Inputs under 0.02 count as centred; centring or easing the stick never trims back, and reversing it drops
  what was taken over. It trims only once the aircraft has settled on the stick (its angle of attack within
  0.015 rad of what the input holds, `autoSettledAlphaRad`: not in a zoom, a pull-up, a flare or at the
  stall), only in the air, 3 s after lift-off and above 26 m/s (`TRIM_AUTO`), never on the water or the
  take-off run, and not while a task's autopilot flies (Landing school's Watch). Back on the water
  below 8 m/s it runs the wheel back to take-off trim, ready for the next take-off.
  It works on what any control scheme (tilt, touch stick, keys) or a `sim.debug` pilot sends. *Manual*: the
  ▲ ▼ buttons under the power read-out (hold to run) and the keys **]** nose-up, **[** nose-down.
- *HUD.* Under PWR / RPM: TRIM (plus AUTO in Auto), a small bar with the position (top nose-up) and the
  read-out `T/O`, `▲ n` or `▼ n` in tenths of the travel; the buttons show in Manual only.
- *State.* `trimState` `{ position, absorbed, holdS, heldInput }` goes back with a rewind; `sim.plane.trim`
  and `sim.debug.snapshot().trim` / `.trimAbsorbed` read it; `sim.debug.setTrim(position)` sets it.
  The golden flights are flown with the trim on Manual at take-off trim (their scripted pilots hold steady
  inputs), so the trim leaves them unchanged.

**The water bomber's drop** (`js/core/fire-drop.js`: `ctx.world.addFireDrop(fire, hooks)`, used by the work game's
water bomber job, 4.18.1, and by the tests' own `fire` task, `tests/harness/fire-task.mjs`; all the numbers and the
maths are in `js/core/water-drop-model.js`, pure and unit-tested). One model says where the load is, where it lands and what it
does to the fire, so what is drawn and what is scored are the same point.
- *The fall.* DROP releases the load 1.5 m under the aircraft with the aircraft's velocity over the ground plus 3 m/s
  of sink. It falls under gravity (9.8 m/s²) with a drag of 0.35 /s toward the air it falls through (`sim.plane.wind`
  at the release, taken as steady for the fall; still air with Wind Off): it loses its forward speed and ends falling
  almost straight down at up to 28 m/s, carried by the wind. The path has a closed form (`dropAt(release, t)`), so no
  time step enters it. From 80 m at 50 m/s the water lands about 120 m ahead of the release point after 5 s (from 30 m at 40 m/s: 70 m after 2.6 s).
- *The landing.* `dropImpact` finds where that path first meets the ground: the terrain, or the water at 0 (marched
  in 0.05 s steps, then narrowed). A slope in the way catches the water early.
- *The hit.* On the ground the water wets an ellipse 110 m long along the aircraft's track at release and 60 m wide
  (`footHalfLengthM`, `footHalfWidthM`); the fire is a disc of 15 m radius. `fireCoverage` is the share of that disc
  inside the ellipse (96 fixed sample points). The fire's `strength` (1 burning, 0 out) goes down by
  `coverage / 0.6`: wetting 60 % of it, in one drop or over several, puts it out and completes the task. Water that
  misses changes nothing. So the middle of the water has to land within about 50 m of the fire along the track and
  25 m to the side for a one-drop kill; a glancing drop weakens the fire (less smoke) and the next one finishes it.
- *Feedback.* When the water lands: `sim.ui.flash('ok')` if any of it reached the fire, `'miss'` if not, and a toast
  from `judgeDrop`: "Missed: short by 120 m. Scoop again", "Missed: long by 40 m, left by 30 m. …", "Partly on the
  fire (right by 34 m). …", "Hit: the fire is out". Short / long is along the track at release, left / right across
  it, measured from the fire to the middle of the water; parts under 10 m are left out. The scoop objective keeps
  "Last drop: short by 120 m." until the next drop.
- *The cue.* With a full tank and within 600 m the objective reads "Release now!" only while a release at this
  instant would put the fire out (the same `dropImpact` and `judgeDrop`, worked out every 0.2 s); otherwise it says
  how far ahead the water would land ("Fly low over the fire and release about 120 m before it: the water carries
  that far").
- *Drawing.* While it falls the load is drawn as a slug of water breaking up into a cloud of rain and mist
  (`water-cloud-model.js` / `water-cloud-view.js`, 4.23 "The water"): its parcels follow the drop model's own fall
  and come down on the scored wet ellipse; whatever is still in the air when the drop is scored (the tail) goes on
  falling with the flight's time until it is down (`letWaterCloudFall`, on the `frame` event: still while a replay
  pauses the flight). What the water put out stays burnt for the rest of the mission (4.23, "The burn scar").
- *The replay* (setting **Drop replay: On / Off**, store key `set.dropReplay`, default On; 4.23). When the water lands
  the flight pauses for a replay of about 5.6 s (`js/core/drop-replay-model.js`, pure; `js/core/drop-replay-view.js`):
  the drop again from its release, the fire answering the verdict, and the verdict in the letterbox ("✓ Fire out!",
  "✓ Partly out: 60 % wet", "✗ Missed: short by 94 m"). The flash comes at the landing as before; the toast (or the
  result screen of a fire put out) comes when the replay ends or is skipped. With the setting Off the feedback is at
  once, as before.
- *State on the task* (for tests): `drop` `{ release, impact, t0, plane }` while a load is in the air (`t0` is
  `ctx.time`, `plane` `{ pos, vel, q }` the aircraft at the release, for the replay),
  `lastDrop` `{ release, impact, verdict, splash }` after it landed. A rewind to before the release puts the water
  back in the tank.
- *Before* (the bug this replaced): the task judged at the press of the button, with the water thrown
  `0.75 · v · √(2h/g)` ahead as in a vacuum and anything within 110 m of the fire a direct hit, while the spray it
  drew slowed down and fell far shorter; "Release now!" showed anywhere within 220 m. A release 220 m short of the
  fire from 80 m completed the mission.

### 4.7 World: `sim.world`

```
heightAt(x, z)                 terrain height in m (negative = sea bed)
waveAt(x, z)                   water surface height now, in m (includes sea.swellScale)
findWater(cx, cz, minR, maxR, clearM, rand)        -> { x, z } open water near a point, or null
findShoreWater(cx, cz, minR, maxR, rand)           -> water close to a shore
findLand(cx, cz, minR, maxR, hMin, hMax, rand)     -> land in a height band
addBuoy(x, z, color, scale)  addDock(x, z, facing)  addRing(pos, dir, radius)  addFire(x, z)
addGate(pos, dir, width, height)   (these five add task objects: they are tracked, see below)
track(object)                  adds to the scene; removed automatically when the current task ends
add(object)                    adds to the scene for good (a feature's own objects)
prepObj(object)                makes materials receive the cascaded sun shadows (add/track call it)
scene                          the THREE.Scene
chunkSize                      1000 (m)
home                           { x, z, heading } where every task starts (heading in radians): the home berth, off
                               the west shore of the start bay beside the home dock (START, js/core/home-site.js)
shelterAt(x, z, windDirX, windDirZ)   -> 0..1 wind shelter of the water at (x, z), see 4.4.2
terrainSource()                -> the terrain function as source text (js/core/terrain.js TERRAIN_SRC: its noise,
                               seeds and terrainHeight). Run in a Web Worker as new Function(source +
                               'return terrainHeight;')() it gives the same heights as heightAt to the bit; the
                               chunk builder's worker and the traffic's ferry planner worker (4.26) use it
cabins(minSegs)                -> cabin records of the chunks loaded right now (near the aircraft); with minSegs
                               only those of chunks at least that detailed (segments per side: the near ones;
                               from 32 a chunk carries the cabin model, so 64 is "close enough to make out")
cabinInChunk(cx, cz)           -> Promise of the cabin record of that chunk, or null
cabinsWithin(x, z, radiusM)    -> Promise of the cabin records within radiusM of x, z, nearest first
landmarks()  landmarkInChunk(cx, cz)  landmarksWithin(x, z, radiusM)   the rare landmarks, see "Landmarks" below
treesNear(x, z, radiusM)       -> the trees of the loaded chunks within radiusM (at most 512): { x, y, z, heightM,
                               kind: 'conifer' | 'broadleaf', crownRadiusM }, y the foot of the trunk. The trees
                               the aircraft collides with (4.6); none where no chunk is loaded
docksNear(x, z, radiusM)       -> the solid volumes of the built docks near x, z, in world space: boxes { kind:
                               'box', cx, cy, cz, hx, hy, hz, yaw } and posts { kind: 'post', x, z, y0, y1, r }
                               (4.6: every dock is solid, from its own layout)
berthPose(berth, airframe)     -> { x, z, headingDeg }: where an airframe lies at the berth { x, z, headingDeg
                               (nose out, a career dock's own) }, clear of the dock (4.6 "Put at a dock"): the
                               longer its floats, the further out. airframe: a name ('beaver', 'seaeagle'); the one
                               flown when left out. The home berth gives the place beside the pontoon. Whoever
                               puts the aircraft at a dock (ctx.placeOnWater, sim.debug.reset) asks this first
addSolid(object, boxes, { what, soft })  makes something a feature draws on the water solid for the aircraft, on the
                               docks' own path (4.6). object: the THREE object that draws it, in the scene; its
                               place and turn about y are read at every physics step, so it may move. boxes:
                               [{ x0, x1, y0, y1, z0, z1 }] (m) in the object's space. what: what a pilot who runs
                               into it at speed has struck ("Struck <what>"). soft: the share of a dock's push the
                               aircraft feels (0..1, default 1): for a light thing that gives way and that the
                               feature itself moves out of the float's way. -> { enable(on), setVelocity(vx, vz),
                               remove() }: enable(false) lets the aircraft through for a while; setVelocity says
                               how the thing is going over the water (m/s), so the push and the crash limit go by
                               the speed the two close at. The rescue's skiff (4.15)
dockHeave(cabin)               -> how far the head of a cabin's dock rides above where it lies on still water now (m):
                               a floating head (a record with deckFloats: a pontoon) heaves with the waves at its
                               middle as the core draws it (cabin-view.js cabinFloatHeave; it does not tilt), any
                               other is fixed (0). What stands on the head at deckY stands at deckY + this. Read it
                               on 'render', when the core moves the head, to keep to it to the frame (the work
                               game's dock windsock, 4.18)
warmUp(object)                 registers a model a feature will show later (a boat, a whale, a stand-in with the
                               same materials): it is drawn once off screen, behind the loading screen or at the
                               next frame, so its shaders compile then and never in the middle of a flight
crash(reason)                  ends the flight as if the aircraft hit something: `reason` (no full
                               stop) goes on the result screen and in the `crash` event. Only in mode
                               'fly' and not crashed already; returns whether it crashed
```

**Cabin record.** One per chunk at most, a plain object (JSON-safe). World metres, headings in
degrees (0 = north = -z, 90 = east = +x, section 3):

| Field | Meaning |
|---|---|
| `id` | `"cx,cz"`: stable between sessions and versions of the same rule; use it to save discoveries |
| `cx`, `cz` | the chunk that owns the cabin, its dock and its berth (all lie 45 m or more inside it) |
| `x`, `y`, `z` | centre of the cabin; `y` is the ground height there |
| `floorY` | height of the cabin floor above the sea (posts make up the difference; at most 9 m) |
| `padReliefM` | highest minus lowest ground under the cabin (at most 3 m: not a cliff) |
| `waterAngle` | direction from the cabin to the water along the dock, radians, `atan2(dz, dx)` |
| `dockHeadingDeg` | the same direction as a heading |
| `shoreX`, `shoreZ` | where the dock line crosses the waterline |
| `dockX`, `dockZ` | outer end of the dock (centre of its head), over water at least 2 m deep |
| `dockLengthM` | from the porch to `dockX, dockZ` (at most 46 m) |
| `deckY` | the dock head's deck height above the sea (1.1 m; a floating head's 0.5 m above the water it floats on) |
| `berthX`, `berthZ` | where a floatplane stops: on the dock line, 6 m beyond the dock end, usable water 9 m all round |
| `berthHeadingDeg` | which way a moored floatplane points: across the dock, along its head, turned toward the side the approach comes from |
| `approachX`, `approachZ` | a point 150 m out on the water from which to taxi straight to the berth |
| `approachHeadingDeg` | the heading from the approach point to the berth (within 60 degrees of straight in) |
| `openWaterM` | length of that clear lane (50 m wide, measured up to 900 m) |
| `runwayM`, `runwayHeadingDeg` | the longest straight run of usable water through the approach point (at least 700 m, measured up to 4,000 m) and one of its two directions |
| `shelter` | 0..1, the share of 16 directions from the berth that meet land within 800 m (1: a closed cove) |
| `kind` | what the place is: `'cabin'`, `'village'`, `'lighthouse'`, `'logging'`, `'research'` or `'boat'` (below) |
| `lots` | where a settlement's other buildings stand: `[{ x, z, y, row, column }]`; empty for a cabin and a boat |
| `house` | its main building: `'cabin'`, `'twostorey'`, `'boathouse'`, `'fishing'`, `'store'`, `'cluster'` or `'keeper'` (below; none for a boat) |
| `houseSide` | `1` or `-1`: the side of the dock line (model x, below) where its other buildings stand |
| `dock` | `'jetty'` (a straight pier and a T-head), `'lpier'` (an L-shaped pier), `'quay'` (stone) or `'pontoon'` (a floating head) |
| `deckFloats` | true for a floating head: it rides the waves, its `deckY` is above the water there |
| `dockWalk` | the walk from the door of the main building to the middle of the dock head: `[{ x, y, z }]` (world x, z; `y` the top of what is walked on), below |

"Usable water" means sea bed at least 1.5 m down (`heightAt < -1.5`). Cabin, shore, dock end
and berth lie on one straight line, in that order.

**Placement rule** (`createCabinSiteSearch` in `js/core/cabin-sites.js`, constants in its `RULE`):
1. A chunk may hold a cabin when a hash of its coordinates beats those of its four edge
   neighbours: one chunk in five, never two side by side.
2. Such a chunk's waterline is found on a 50 m grid (a crossing on every grid edge with land at
   one end and sea at the other, refined to 0.1 m). At every crossing the site is laid out at
   right angles to the shore, downhill: the cabin as close behind the waterline as dry, level
   enough ground allows (8 to 34 m), the dock to just past the first water 2 m deep, the berth
   beyond it.
3. A layout is kept only when the cabin ground is at least 1.5 m above the sea with at most 3 m
   of relief, the floor at most 9 m up, the walk down to the water has no bluff, the dock is at
   most 46 m, the berth is clear, a lane of at least 150 m by 50 m leads to it (tried straight out
   and up to 60 degrees to either side) and at least 700 m of straight water runs through the
   approach point.
4. Of the layouts kept, the best scored wins: shelter first, then low relief, a low floor, a short
   dock, a long lane.

Measured around the start bay (41 x 41 chunks round its middle, 0, 0): 89 cabins per 1,000 chunks, one per 8.6
chunks that contain shoreline; the nearest five at 1.4, 2.3, 2.9, 3.8 and 4.0 km from the middle of the bay, eleven
within 6 km. From the home berth the nearest two are 1.9 km away ('-3,-1' north-west over the hills, '1,-1'
north-east across the bay). A searched chunk takes about 6 ms on average (55 ms at worst) in Node.

`cabinInChunk` is deterministic, cached, does not load the chunk and is independent of the
level of detail and graphics quality: the rule reads only the exact `terrainHeight`, and the
terrain worker gets the very same factory as source text (`createCabinSiteSearch.toString()`),
so both threads run identical code. Change the rule only in `cabin-sites.js`; it must stay
self-contained (no outside names but its `heightAt` argument).

The model (`js/core/cabin-view.js`) is built for every loaded chunk of 32 segments or finer and
fitted to the ground as drawn: floor levelled on braced posts, porch, steps down to the dock (landings
a metre or longer are planked like it), then the dock. Coarser chunks (the far rings) get a far level of
detail instead (`buildFarCabin`: the main building without windows on a block from below the ground, the dock as
slabs along its walk; two or three draw calls, no shadow), so a distant outpost and its dock still show. In cabin
chunks the trees and boulders that would stand in the main building, a boathouse, on the dock or in the berth are
left out (`keepsClearOfSite`); no other chunk changes.

**How an outpost looks: `house`, `dock`, `dockWalk`** (PLAN row 46). No two outposts need look alike: the record
says what stands there, chosen by a hash of the chunk (`lookSalt`) where the ground allows, and
`js/core/outpost-model.js` how it looks, by a hash of the site (`cabinSeed`: wall colour, roof shape, pitch and
finish, a porch roof, a chimney, a flagpole with a pennant), in Norwegian colours (falu red, ochre, white, tar brown,
grey blue; white or cream trim, green, blue or red doors; slate, red tile, red sheet, tarred felt or sod roofs).
Every main building's front wall is the cabin's (model z 2.5 m) and its door opens onto the porch, so the porch,
the steps and the walk are where they always were.

| `house` | What stands there | Share |
|---|---|---|
| `cabin` | the small cabin (6 x 5 m): a hip, gable, gable-to-the-water or sod roof | the rest (about 25 %) |
| `twostorey` | a house of two floors (7.6 x 6.2 m) under a gable | 16 % |
| `boathouse` | the cabin, and a boathouse (naust) at the waterline 8 m beside the dock line, gable and doors to the water, half on a stone footing, half on posts over the water; only where the shore there is a beach clear of the head | 20 % |
| `fishing` | a fishing hut (5 x 4.2 m) and a drying rack (hjell) hung with fish beside it | 16 % |
| `store` | a large red store (8 x 6.6 m), its gable to the water: double doors, a loft door and a hoist beam | 12 % |
| `cluster` | a small cabin, a storehouse on posts (stabbur) beside it and a woodshed on the other side | 14 % |
| `keeper` | a lighthouse station's keeper's house, white under a red roof; where the station has no lot, its lantern tower (9.5 m, a red cap, the light that turns at night) is built onto the house | lighthouses |

A larger building than the cabin is kept only where its footprint is dry and level enough and its floor at most
1.2 m higher than the cabin's would be (`floorY` is then its floor); else the site has the cabin. A settlement's main
building is a cabin, a two-storey house or a store in the colour of its kind (the beach and the lots are the
settlement's). The other buildings stand on `houseSide`.

| `dock` | What it is | Share |
|---|---|---|
| `jetty` | the pier straight out along the dock line to the T-head | the rest; always at a village and a camp (their boats and rafts lie along it) unless a quay |
| `lpier` | straight out to a corner 1 m past the waterline, a landing across to `+x` 3.9 m, then a pier along it that meets the head at its end (over water all the way) | 26 % |
| `quay` | a causeway of dressed stone courses capped with slabs, a stone head; only where the dock reaches 15 m or less | 20 % |
| `pontoon` | the pier to a landing, a railed ramp 4.2 m down to a floating head (two floats under it) that rides the waves; `deckY` 0.5, `deckFloats` true | 24 % |

Every style ends in the same head (9.6 x 3 m, centred on `dockX, dockZ`, its berth face, fenders, bollards, cleats,
ladder, the lamp at the shoreward -x corner and the free +x corner for a windsock), so the berth, the collision
skirts and the docking logic are the same at every dock. Planks come in four weathered palettes (brown, silvered
grey, fresh pine, dark tarred) and the pier carries a few things along its -x edge (barrels, lobster pots, a coil of
rope, a heap of net, a crate), leaving its middle clear.

`dockWalk` is the way people walk between the door and the aircraft (the passengers and the dock hands of the work
game, the rescue's people): the door (porch floor), the porch front, the foot of the steps (a straight stair line;
the treads as drawn may stand higher where the ground asks), along the pier and round the L's corners, down the
ramp onto a floating head, to the middle of the head (the walking people keep to a lane beside it, `deck-model.js`
`lane`, 4.15). Every leg runs along the dock line or across it (model axes),
never climbs on the way out and never turns back; the points are world x, z, with `y` above the sea (on a floating
head above the water there: add the wave height, as `deckFloats` says). The rescue's deck (`deck-model.js`
`cabinDeck`) takes its rectangles, the point where it comes onto the head (`entry`) and where somebody from the shore
sets off from it. In model space (the cabin's: origin at its centre, `x` along the shore, `z` out along the dock):
world `x = site.x + x * sin(waterAngle) + z * cos(waterAngle)`, `z = site.z - x * cos(waterAngle) + z * sin(waterAngle)`.

**What a site is: `kind` and `lots`** (PLAN piece 31). Most sites are a cabin (`kind: 'cabin'`, `lots: []`). A chunk's
hash may wish its site to be more (`kindWish`: a fishing village 24 %, a logging camp 12 %, a research station 8 %, an
anchored fishing boat 10 %), and the site is that where the ground or the water allows; else it stays a cabin. A site
on a cape is a **lighthouse station** whatever the chunk wished (but a village or a boat): its cabin has water at
least 1 m deep within 120 m along 66 % or more of 24 rays round it (`seawardShare`, `capeShare`; a straight shore
gives about a half, a cove less). That is about one site in seven, never in a cove. Everything else in the record keeps its meaning, so whatever docks at a cabin docks at these
(the work game, the windsock on the dock, the rescue pier, the nav map):

| `kind` | What stands there | `lots` |
|---|---|---|
| `cabin` | the cabin and its dock | none |
| `village` | houses (9 to 11 m wide, every other one of two floors) in white, red, ochre and blue behind the cabin under bright tile, green and blue roofs, a church among them, up to four red boathouses at the water's edge either side of the pier, skiffs moored at the dock | 4 to 9 |
| `lighthouse` | a red and white tower (16 to 27 m) with a light that turns at night on its first lot and a red store on the next; the keeper's house is the main building, and carries the lantern where there is no lot | 0 to 2 |
| `logging` | log piles, an open shed, a skidder, a raft of logs by the dock | 1 to 4 |
| `research` | huts, a radome, a 30 m mast, solar panels, a weather station | 1 or 2 |
| `boat` | no cabin and no dock: a 22 m trawler (red hull, white wheelhouse) at anchor 22 m off where the dock would end | none |

A lot is `{ x, z, y, row, column }`: a spot behind and beside the cabin on a 13 m grid (4 columns to either side, 3
rows inland), dry, its ground within 5 m of level and at most 24 m up; `y` is its highest ground. Trees and boulders
keep 8 m off every lot, and off a village's beach either side of its pier (`keepsClearOfSite`: 40 m along the
shore, ground between 1 m below and 5 m above the water), where the boathouses stand. A wish that finds fewer lots than its kind needs stays a cabin. For a
**boat** the record is re-derived for the hull: `x, z` its middle (`y` 0), `dockX, dockZ` on its seaward half, the
berth 6 m beyond that (the aircraft lies along the hull, its wing over the bulwark, 1.2 m clear), `deckY` and
`floorY` the deck (1.3 m), `dockLengthM` 0, and the lane, the runway and the shelter measured again from the new
berth; `shoreX, shoreZ` stay the shore behind it. Measured over 41 x 41 chunks round home: 21 lighthouse stations
among 138 outposts; from home the nearest are the cabins '-3,-1' and '1,-1' (1.9 km), the village '2,0' (3.4 km),
the boat '0,-4' (3.9 km) and the lighthouse station '3,2' (4.4 km, its lantern on the keeper's house).

The buildings are numbers first (`js/core/structure-model.js`: a kit of houses, a church, a lighthouse tower, hulls,
log piles, masts, as lists of dock parts, flat triangles and quads; `js/core/settlement-model.js`: what stands on
which lot, by a hash of the site), all pure and unit-tested. `cabin-view.js` merges them into the cabin's own
meshes, so a settlement costs no draw call more than a cabin (the lighthouse two, for its light), and its far level
of detail drops windows and small parts. Every building, boat and tower is solid: each registers its own box or
post with `registerDockSolids`, so the physics only looks at the ones near the aircraft.

**Landmarks** (PLAN piece 31; `createLandmarkSearch` in `js/core/landmark-sites.js`, constants in its `RULE`). Rare,
one of a kind, worth flying to. A landmark record is a plain object `{ id: "cx,cz", kind, cx, cz, x, y, z, ... }`:

| `kind` | Where the rule puts it | More fields |
|---|---|---|
| `lighthouse` | on a headland: dry, level ground 22 m behind a waterline with open sea round at least 38 % of 16 rays of 320 m | `groundLow`, `groundHigh`, `heightM` (21), `headingDeg` |
| `stacks` | up to six rock pillars (one giant up to 68 m, the rest stumps to half its height, slender or squat) spread up to 96 m round a spot 80 to 150 m off a coast that rises steeply; about half the groups also have an arch | `pillars: [{ x, z, r, h, bed }]`, `arch: { x, z, x1, z1, h, r, bed }` or null |
| `waterfall` | down a cliff into the fjord: a lip 55 m or more above the water within 190 m of it, steeper than 0.72 | `dirX`, `dirZ` (from the lip to the water), `runM`, `dropM`, `widthM` |
| `glacier` | a tongue of ice down a valley into the water: followed uphill from the shore along the low ground between two walls (at least 60 % of its length walled on both sides by 8 m or more), its upper end 160 m up or higher | `path: [{ x, z, w }]` from 30 m offshore up, `topM`, `bergs: [{ x, z, r }]`, `headingDeg` |
| `wreck` | a ship on a beach (dry land 120 m back behind it, not a shoal), heeled over, bow ashore | `waterAngle`, `skewDeg`, `heelDeg`, `lengthM` (46), `beamM` |
| `cannery` | an abandoned cannery on stilts over a sheltered shore, with a broken pier | `shoreX`, `shoreZ`, `waterAngle`, `widthM`, `depthM`, `floorM` |
| `hotspring` | terraced pools on a hillside, steaming | `poolY`, `radiusM`, `downhill` |

1. A chunk may hold a landmark when a hash of its coordinates beats those of the four chunks beside it and it is
   not a chunk that may hold a cabin: about one chunk in six, never two side by side, never in a cabin's chunk.
2. Every kind looks along the chunk's shoreline (the hot spring: over its land) for the spot that suits it best. The
   chunk puts the seven kinds in an order drawn by its hash (`KIND_WEIGHTS`: the kinds the terrain seldom suits, a
   headland, a beach, an open rocky coast, with more weight) and looks for them in that order, lazily, so most chunks
   only ever look for the first kind their terrain suits.
3. One of a kind: a chunk takes the first kind it suits that no chunk with a higher hash within `kindApartM` (6 km)
   would rather have, and holds nothing when a chunk with a higher hash within 6 km has taken that kind all the
   same. No two landmarks of one kind are closer than 6 km.
3. Nothing that stands in the water is put in the lane the pilot takes off along from home (`LANDMARK_KEEP_OUT` in
   `chunks.js`: 3.2 km from the home berth on heading 025, 220 m to either side).

Like the cabin rule it reads only the exact `terrainHeight`, is one self-contained factory (the worker gets it as
source text) and gives every thread and level of detail the same answer; a landmark lies 80 m or more inside its
chunk, so one chunk owns all of it. Measured over 41 x 41 chunks round home: 95 landmarks, one chunk in 18 (19
waterfalls, 17 canneries, 16 wrecks, 15 hot springs, 13 sea stacks, 9 lighthouses, 6 glaciers), no two of a kind
closer than 6.0 km. That is as dense as the one-of-a-kind rule allows: with seven kinds 6 km apart, and some of them
rare on this terrain, even letting every chunk through step 1 gives about one in nineteen. Finding every landmark
within 6 km of home from cold takes about 0.2 s in Node (every chunk's answer is cached after that). Every kind
stands within 5 km of home: the glacier '-2,1' at 1.5 km, the lighthouse '-1,-2' at 2.0 km, sea stacks '0,2' at
2.6 km (and '-1,-4' at 3.8 km), the waterfall '2,-3' at 3.8 km, the cannery '-2,4' at 4.3 km, the hot spring '-5,2'
at 4.5 km, the wreck '-5,-3' at 4.8 km (unit-tested).

```
landmarks()                    -> landmark records of the chunks loaded right now
landmarkInChunk(cx, cz)        -> the landmark record of that chunk, or null (found on the main thread, cached; not a
                               Promise: only one chunk in six is searched at all, most for one kind or two)
landmarksWithin(x, z, radiusM) -> the landmark records within radiusM of x, z, nearest first; chunks need not be loaded
```

The shapes are numbers first (`js/core/landmark-model.js`, pure, unit-tested: surfaces as positions, colours and
indices fitted to a ground function; built things as structure layouts), drawn by `js/core/landmark-view.js` as a
job of its own after the chunk has joined the scene (`chunk-arrivals.js`, like a cabin), fitted to the chunk's
ground as drawn, with a simpler model on chunks coarser than 32 segments. One to four draw calls each. What is
built uses the cabins' timber and glass materials; ice, the spring's water and the stacks' grass the same program
with other numbers; the stacks' rock is the boulders' material. The two programs that are new (the waterfall's
streaks, which scroll down one shared texture, and the lighthouse's beam and flash) are compiled while the game
loads (`addWarmUpMaterials`), so a landmark coming into view compiles nothing (`tests/e2e/landmarks.test.js`).
What moves: the lighthouse's two beams turn once in seven seconds and its lamp flashes as a beam sweeps past the
eye, dark by day and on with the cabin windows (`cabinGlowShown`); mist at a waterfall's foot and down its face
and steam over a hot spring's pools are particles of the core's `spray` and `smoke` systems, made only within
3.6 km of the camera (`LANDMARK_FX`). Trees and boulders keep off a landmark (`keepsClearOfLandmark`).
How they read from the air (`LANDMARK_LOOK`): the **glacier** fills its valley to a level that follows the floor
smoothed (deep at the snout, thin up high), reaching out until the walls rise through it, so the terrain draws its
edge; its width changes gradually and never folds over on a bend. Its surface is crowned and bowed down-valley,
banded (ogives) below and snowy above, with a dark medial-moraine stripe, broken crevasse fields where it steepens
and along its sides, grit where it lies thin, a band of grey rubble draped along each side (lateral moraine), a
stepped, pillared blue-white calving front into the water, and bergs, slabs and brash ice floating off it. The
**sea stacks** are faceted, leaning, uneven columns, dark and wet up to 1 m above the water, paler above, grass on
top. The **hot spring** is five terraced turquoise pools with white and orange mineral rims, steaming.
A lighthouse, the sea stacks, icebergs, a wreck's hull and a cannery's walls and piles are **solid**
(`registerDockSolids`, with what each is, so a crash reads "Struck the lighthouse", "Struck rocks", "Struck ice",
"Struck the wreck", "Struck the cannery"; a settlement's buildings: "Struck a building"). The physics used to ask about docks only below 14 m; it now asks below 14 m or below the
top of the tallest solid registered plus 4 m (`dockTallestM`), which changes nothing where only docks stand.
`node tests/harness/landmark-shots.mjs [--only names] [--views air,water,dusk,motion] [--quality high]` renders
every landmark and settlement from the air and from the water (dusk: the lighthouses lit; motion: three frames 2.5 s
apart, for the steam, mist and spray) into `tests/artifacts/landmarks/`.

**Docks** (`js/core/dock-model.js`, pure, constants in `defaultDockConfig()`; drawn by `js/core/dock-view.js`).
One look for every dock: a deck of weathered brown planks (1.8 m wide, 20 cm planks 2.5 cm apart, six tones picked by a
hash so a dock always looks the same) on two stringers, on caps across pairs of piles every 2.6 m. Piles stand
0.6 m into the ground or the sea bed (drawn no deeper than -3 m) and are dark and wet up to 0.35 m. The deck top is
the record's `deckY` (1.1 m): the pier from the foot of the steps, then the head, 9.6 m along the shore (a Beaver,
9.2 m, moors beside it) by 3 m, centred on `dockX, dockZ`, with its berth face 1.5 m past it (the berth, 6 m out,
stays open water). On the head: planks across the pier's, piles in a 4 x 2 grid; on the berth face a fascia board,
white fender posts, two bollards (0.5 m proud), two cleats and a ladder into the water; a low lamp at the
shoreward -x corner (a dock light, its cap 1.1 m above the deck; its lantern glows at dusk with the windows), two
crates and a fuel drum beside it. The
shoreward +x quarter of the head is kept clear for a windsock (`dockWindsockSpot`: 0.45 m in from both edges;
the work game's dock windsock stands in that quarter, 2.6 m along the head from its centre and 0.8 m back).
Nothing on the head stands more than 1.1 m above the deck (2.2 m above the water), the lamp included: the wing of an
aircraft lying against the berth face, 2.8 m up or more, passes over all of it. The lamp used to stand 2.6 m above
the deck, where a wing over the head struck it ("Wing struck the dock") or, the wing being tested at points 1.2 m
apart, passed through its pole. The lamps at the sheds (the home platform, the supply-run dock) are tall: a shed is
in a wing's way there anyway. At the berth itself, 6 m off the dock end, nothing at all is within a wing's reach
(7.3 m), whichever way the aircraft points (`tests/e2e/dock-depart.test.js`). The berth is 4.3 m off the fender
posts: room for an aircraft lying along the head (`berthHeadingDeg`), but tail to the dock its float sterns (4.85 m
behind a Beaver's middle, 6.44 m behind a Sea Eagle's) reach the fender line, so an aircraft that is put at a
berth lies further out by what its own floats need (`sim.world.berthPose`, 4.6 "Put at a dock").
- **Cost.** A layout is a list of boxes and posts written straight into one vertex-coloured geometry per material:
  a cabin's dock is merged into the cabin's own meshes, so a cabin and its dock are at most four draw calls (timber,
  roof, glass, the lamp's halo; the roof mesh only when something on the site has a slate roof, the glass only when
  it has windows), about 20,000 vertices whatever the house and dock (PLAN row 46). A floating pontoon head adds two
  (the pontoon and its ramp, which move with the waves: `updateCabinFloats`), a lighthouse's lantern one more
  (its beacon light). Every dock uses `cabinMats`, which are compiled while the game
  loads (`js/core/warmup.js`): a dock coming into view compiles nothing.
- **Home** (`js/core/home-site.js`, `planHomeDock` / `layoutHomeDock` in `dock-model.js`). Every flight starts at
  `START` (`sim.world.home`): x -526, z 82, heading 025, on 7.8 m of water off the west shore of the start bay, with
  more than 3 km of open water ahead (a lane 40 m wide, no high ground in the climb-out). The middle of the bay
  (0, 0), where the start used to be, is unchanged open water 67 m deep, 554 m from the nearest shore (west); the
  golden flights keep starting there, from a start of their own. Beside the aircraft's left float lies a floating
  pontoon (deck 0.45 m above the water, riding the waves; 14.5 m long, fenders, bollards, cleats and a ladder on
  its berth face). Behind the wing a gangway with handrails, hinged at the pier's end, rests on it (the view turns
  it about its hinge as the pontoon rises and falls). The pier runs from there straight to the left, at right
  angles to the aircraft, on pairs of piles in the shallows at the cabin docks' deck height (1.1 m), to a planked
  platform on piles on the beach (7.2 m along the shore by 6 m) with the red shed, two fuel drums, crates and the
  lamp. The plan is read from the exact terrain along the pier line when the game loads: the waterline is 31.9 m
  from the berth (`HOME_PLAN.shoreX`), the pier 23.5 m, the platform's inland edge where the ground across its
  width reaches 0.9 m. Its piles reach the beach as drawn at 64 and 128 segments a chunk (`homePileGroundAt`).
  Trees and boulders are kept off the pier, the platform and the shed (`HOME_CLEARING`, two capsules the terrain
  worker gets a copy of; `instancesClearOfHome` in `chunks.js`). Pier, pontoon and gangway are each solid like every
  dock (`registerDockSolids` in `dockGroup`; the pontoon's solids ride with it); a full-power take-off from the berth
  clears all of it, the wing more than half a metre over the pontoon (`docks.test.js`). Six draw calls: the pier's four (timber, roof,
  glass, the lamp's halo), the pontoon and the gangway. The nav map draws pontoon, gangway, pier and platform at
  their real size when zoomed in, and the home mark at the berth. The menu's camera orbits the aircraft at its
  berth and starts on the water ahead of it, looking back at the dock and the shore. Tasks that place things
  relative to the start do so along its heading (the ridge run's first ring, the windsock, the wildlife's take-off
  lane). `node tests/harness/home-dock-shots.mjs` renders it.
- **Supply run.** `addDock(x, z, facing)` builds the same kind of dock (`buildMissionDock`): a pier on piles, berth
  end at local -z, a platform with a red shed and a flag at the shore end.
- **Physics.** The aircraft does not collide with docks (it never has); the berth logic uses only the record's
  `berthX, berthZ`. The deck height and the head's footprint above are what the nav map draws at close zoom.
Windows and the dock lamp light up as `sim.env.sky.daylight` falls below 0.5 and are fully lit
at 0.2 (`CABIN_GLOW`; one shared material, updated once per drawn frame). The nav map draws each
cabin of a loaded chunk as a square with a tick along its dock; the career layer adds the names of the cabins
found and a "?" beside the others (4.18).

### 4.8 UI: `sim.ui`

```
addSetting({ id, label, options, default, onChange, storeKey }) -> { get(), set(value), element }
getSetting(id) -> current value or undefined
addMenuSection({ id, title, render(container), start, main }) -> { element, refresh(), select(), setTitle(t), remove() }
selectMenuTab(id)
activeMenuTab() -> the id of the tab showing
menuStart() -> the `start` of the tab showing, or null
mainMenuStart() -> the `start` of the main section (below), or null
motorSound(level, pitch) another engine near by (the mechanic's outboard): 0..1 each; level 0 is silence
openMenu(tabId) -> true when it paused the flight and opened the menu (on that tab), as the Menu button does; only while flying
closeMenu() -> true when it went back to the paused flight, as Resume does
addHudWidget({ id, slot, element }) -> { element, remove() }
hudSlots  -> ['left', 'top-center', 'bottom-left', 'throttle', 'card', 'bottom']
toast(text, seconds = 2.6, kind = 'info')   kind: 'info' | 'good' | 'warn' | 'bad' (the colour of its edge); toast(null) hides it.
                                            A small line at the top, never in the middle of the view (6); a tap closes it
tapToClose(element, close) -> undo()        a message: a tap anywhere on it calls close() (not a tap on a button in
                                            it, which does its own work) and the tap reaches nothing under it
flash('ok' | 'miss', { sound = true, seconds = 0.8 })   a quick translucent green tick or red cross above the centre
action(label, fn, owner = 'feature')    action(null, null, owner) removes that owner's action
pressAction() -> true when an action ran
resultNote(owner, text | element | null) -> the note element, or null   a note on the result screen
textSize() -> 'small' | 'medium'          the Text size setting (store key `set.textSize`, default Small)
textPx(px) -> px + 0 at Small, px + 2 at Medium   size of text that is `px` CSS pixels at Small (canvas text)
setTextSize(size)                         what the setting calls; emits nothing (the setting emits `ui:text-size`)
textSizeStoreKey -> 'set.textSize'        where the setting is saved (read by sim.ui before the core loads)
openDialog({ id, title, content, actions, onClose, wide }) -> { element, body, setTitle(text), setContent(node),
                                          setActions(actions), close(), isOpen() }   a dialog over everything (below)
addSavedDataButton({ id, label, onClick }) -> { element, setLabel(text), setHidden(hidden), remove() }
                                          a button in the Saved data row of the Settings tab (below)
```
- **Settings**: a labelled segmented control in the Settings tab. `options` are values or
  `{ value, label }`. The value is saved under store key `set.<id>` (or `storeKey`) and restored
  on the next visit. `onChange(value)` fires on a change, not at registration: read the start
  value with `handle.get()`. Works at any time, also after the menu was first drawn. The
  three original settings are registered this way (`controls`, `graphics`, `sound`), and so are
  `resolution` (Sharp / Adaptive, `js/core/adaptive-resolution.js`, 4.4.3), `tone` (Colour: Filmic (ACES) / Neutral,
  4.4.5), `textSize` (Text size, below) and `flashlog` (Flash log: **Off** / On, the last row, store key `flashlog`,
  4.4.7).
- **Menu sections**: each gets a tab next to the built-in ones (ids `lessons`, `settings`, `help`). One section
  may be the main one (`main: true`: the work game, id `career`): its tab comes first, the menu opens on it, and
  its `start` is the menu's Start button on every tab that has none of its own (the Lessons tab starts the lesson
  picked). `render(container)`
  is called with the emptied pane every time the tab is shown, when the menu opens on it and
  on `handle.refresh()`. The pane scrolls; the tab bar and the Start button stay visible.
  `start: { label() -> text | null, run() }` (optional) takes over the Start button while the tab shows:
  its text from `label()` (`null` hides the button) and `run()` on a press (the Work tab's Start work /
  Continue work). Showing a tab emits `menu:tab { id }`.
- **Action button**: one big button (Space on a keyboard) shared by the running task
  (`ctx.action`, owner `'task'`) and features. Each owner has at most one action. The running
  task's action is always on the button; without one, the action set last is, and removing it
  reveals the one below.
- **Result notes**: a box under the stats of the result screen (crash, mission complete or failed),
  above its buttons; one note per owner, `null` removes it. Every time the result screen comes up the
  notes of the last one are cleared and then `result:show` is emitted (section 5), so a feature adds its
  note from a `result:show` listener (the crash debrief, 4.17, does). The screen never grows past the view:
  a note too long for it scrolls (the notes box, scrolled back to the top each time) while the title and the
  buttons stay put; at 844x390 the title, reason, stats, about four lines of notes and the buttons share the
  height, so keep an ordinary note short. The crash debrief has a two-column crash screen of its own (4.17).
- **Dialog** (`js/api/dialog.js`, `css/dialog.css`): a panel in the middle of the window, over the menu and the HUD,
  for a thing that must be read and answered (the export and the import of 4.27). `content` is a DOM node the caller
  owns; `actions` is the row of buttons under it, `[{ id, label, onClick, kind, focus }]` (`kind: 'warn'` for a
  button that destroys, red; `focus: true` for the one that has the focus when the dialog opens: give it to the safe
  answer; `id` becomes `data-action`, for tests). `wide: true` lets the panel grow to 940 px (default 560 px). While it
  is open nothing under it takes a touch, a click, the wheel or a key (the flight's keys too); Tab stays inside it and
  **Escape** closes it. `close()` and Escape call `onClose()` once: stop there what the dialog started (a timer, a
  camera). One dialog at a time: opening another closes the one before. The body scrolls when the content is taller
  than the window; nothing scrolls sideways. A button does not close the dialog by itself: its `onClick` does.
  Markup: `.dlg-ov[data-dialog=<id>]` > `.dlg` > `.dlg-title`, `.dlg-body`, `.dlg-actions`.
- **Saved data buttons**: `addSavedDataButton` puts a button into the **Saved data** row at the foot of the Settings
  tab (4.22), on lines of their own above the core's two resets, in the order added (`data-saved-data=<id>`). For
  things done to the saved progress as a whole. A feature loaded after the row was drawn still gets its button.
- **Text size** (`js/api/text-size.js`): the setting **Text size: Small / Medium** in Settings, after Sound
  (registered by `js/core/menu.js` like the other core settings). Small is the original look. Medium adds
  2 px to every UI font size: the HUD, toasts, the objective panel, chips, the menu and every tab, the pay slip,
  the result and crash screens, the nav map's labels. How it works: `<html>` carries the custom property `--tx`
  (`0px` or `2px`) and `data-text-size="small" | "medium"`, and every font size in `css/*.css` is written
  `calc(Npx + var(--tx))` (in the `font` shorthand too: `font:600 calc(11px + var(--tx))/1 var(--f-num)`).
  **A new view does the same**: write its font sizes as `calc(Npx + var(--tx))`, never a bare px (icon glyphs
  in a fixed-size button, like the map's zoom buttons, stay bare). Text drawn on a canvas
  uses `sim.ui.textPx(n)`, or `view.fontPx(n)` in a map layer (4.9). A rule that only matters at Medium keys
  on `html[data-text-size="medium"]`. Changing the setting emits `ui:text-size { size }` (for a view that
  caches text measurements). At 844x390 Medium keeps the HUD clear of the controls (`tests/e2e/text-size.test.js`).
  The size is saved like every setting (`set.textSize`), comes back with the saved session and goes back to Small
  with **Reset settings…** (4.22).
  On a phone in portrait (`max-width:480px`) a segmented row of many choices (Time of day, Weather) wraps inside
  its box, and the Work tab puts the dock's name and each card's destination on a line of their own; in the
  landscape hangar's two columns (`max-height:430px`) a long name wraps at Medium instead of being cut.
- **Target text**: the navigation colour is lemon yellow (`--nav`, `#fde74c`, 4.9). Target *text* (the distance
  under the in-world diamond, the objective's title, the action label, the instructor line,
  the Work card's label) uses `--nav-text` (the same yellow) with the dark halo `--nav-halo`, and where it floats
  over the scene a dark plate `--nav-plate` (the marker's distance) or a stronger glass (the action button), so
  it reads over bright sky and dark water alike. Shapes (diamond, arrow, borders, the nav map) use `--nav`.
- **Flash**: `sim.ui.flash(kind)` shows a round translucent mark (`#flash`, `css/flash.css`) a little above the middle of
  the view, clear of the aircraft in the chase view: a green ✓ for `'ok'`, a red ✗ for `'miss'`. It scales in, holds and
  fades out in 0.8 s and never takes a touch; a new flash restarts it. With `sound` (the default) the core plays a
  bright two-note chime or a short low buzz through its own audio (`sfx.cue`, `js/core/audio.js`), which follows the
  Sound setting: nothing at all while Sound is Off. The ridge run uses it for every ring (passed, missed, skipped) and
  the water bomber for every drop (water on the fire, or a miss); any mission may. `seconds` stretches it (screenshots). `ui:flash { kind, sound }` is emitted.
- **Toast**: one short line (keep it under about 75 characters: on a phone held upright it wraps in a 154 px column),
  replaced by the next one. Every short message of the game is a toast, those that once stood in the middle of the
  view too (PLAN 39): a landing grade, a cabin, landmark or settlement found, low fuel, an engine out. A start or a
  stop with the engine switch has none: the switch and the HUD's engine box show it. A tap anywhere on the toast
  closes it (`tapToClose`, below). Its `kind` sets `data-kind` on `#toast` (not a class: `.warn` is the stall
  warning's).
- **Tap to close**: every message closes on a tap anywhere on it, with no × button: the toast, the task card
  (`#obj`: hidden until its words change, `js/core/task-runtime.js`), the pay slip, the lesson caption (hidden
  until the next line), the radio card and Coast Air's card for an aircraft lost. `sim.ui.tapToClose(element, close)` gives the element the class
  `msg-tap` (it takes touches), stops the tap there (`pointerdown`, `touchstart` and `click` do not reach the
  stick, the orbit camera or the map) and calls `close()` on a click that is not on a `button` in it. A card that
  asks for a decision keeps its buttons: a tap on the radio card beside TAKE and PASS hides it for that call in
  that state (it comes back when the call is taken), `Y` and `N` still answer, and an offer nobody answers passes
  after `CALL_OFFER_S` as before.
- **Attention events**: a new label on the action button emits `ui:action { label }` (not when the same action is
  set again). Turbo drops back to 1x on it (4.21). A toast emits nothing.
- HUD slots are described in section 6.

### 4.9 Nav map: `sim.map`

```
sim.map.addLayer(draw(g, view)) -> remove()
sim.map.aircraftOutline(model) -> { points: [[x, y]], size }  the shape an aircraft of that model is shown with: a
                                                              closed outline, nose up, in units of the icon's size
                                                              (half a span 0.5 across), and the icon's size over
                                                              the Beaver's. 'beaver' (also for a model not known),
                                                              'seaeagle' (1.3 times the size, its two engines ahead
                                                              of the wing). The traffic's and the company's layers
                                                              draw these (js/api/map-layers.js, plain data)
sim.map.setTarget({ x, z, y?, label? }, owner = 'feature')   where the pilot is flying to now (world m; y 0: on the water)
sim.map.clearTarget(owner = 'feature')
sim.map.target() -> { x, y, z, label, owner } | null          the target shown (a copy)
sim.map.setMark({ x, z, y?, label?, kind? } | null)           the second mark: one more place beside the target, in
                                                              its own colour (kind 'alert': red, people who need
                                                              help; 'help': pale blue, help on its way). It never
                                                              replaces the target; event `map:mark`; cleared at task end
sim.map.mark() -> the second mark (a copy) or null
sim.map.addAircraft(list()) -> remove()                       the other aircraft a feature puts on the map: list()
                                                              returns its entries now (below), read on every look
sim.map.readAircraft() -> [record]                            the aircraft that have a place now (records are
                                                              reused: read them, do not keep them)
sim.map.aircraftShortcuts() -> [record]                       the aircraft that have a button in the map's title
                                                              bar (entries with `shortcut`), with a place now or
                                                              not: { id, name, tag, model, type, registration, color,
                                                              placed, x, z } (reused too)
sim.map.chase(id | null) -> true when `id` is chased now      the pilot chases that aircraft (one at a time; null:
                                                              none). false: no such aircraft, or a wreck
sim.map.chasedId() -> id | null; sim.map.chased() -> a copy of its record as last seen, or null
sim.map.followAircraft() -> record | null                     the one chased as it is now; ends the chase when it is
                                                              gone or a wreck (the HUD calls it, 15 times a second)
sim.map.aircraftLost(id, reason) -> true when a chase ended   the feature tells that its aircraft `id` is gone for
                                                              good ('wrecked' | 'moored' | 'left' | 'gone')
sim.map.chaseRewindState                                      the chase as rewind state (the core registers it:
                                                              js/api/tasks.js); nothing a feature calls
```

**Layers.** `draw` runs on every map redraw (about 15 times a second while the map is visible, and on the next
animation frame during a gesture), after terrain and task marks and before the navigation target. `g` is the 2D
context (state is saved and restored around each layer). `view`:

```
width, height   the canvas in canvas pixels: the map is as wide and as high as the pilot made its panel
size        the shorter of the two (the map was a square once: a layer that reads `size` for an edge is wrong now)
unit        canvas pixels per CSS pixel: multiply line widths and marker sizes by it (2 at most; less on a very
            large map)
scale       canvas pixels per metre
radiusM     world distance from the centre to the nearer map edge (75 .. 6400)
centerX, centerZ   world position at the centre: the aircraft, unless the pilot has panned the map
headingRad  the heading that points up: the aircraft's heading while the map follows it, frozen while panned
following   true while the map is centred on the aircraft and turns with it (false also while the map follows
            another aircraft, picked by its button in the title bar)
planeX, planeY   the aircraft on the canvas (canvas px; off the canvas when the map is panned far away)
project(wx, wz, out) -> [px, py]    world position to canvas pixels (pass an array to reuse)
inside(point, margin) -> boolean    is a projected point on the map (its real width and height), margin pixels
                                    from the edge
fontPx(px) -> canvas pixels         font size for map text that is px CSS pixels at Small: follows the Text size setting (4.8)
```
A layer that throws is logged once and skipped; other layers still draw. Draw anything that belongs to the aircraft
at `planeX, planeY`, not at the canvas' middle.

**The navigation target** (`js/api/map-target.js`, pure). One target is shown at a time: a yellow diamond with a
dashed course line from the aircraft, or, when it is off the map, the line runs to an arrow on the map's edge (and
when even the line misses the map, an arrow on the edge still points to it). Its label, bearing (degrees from the
aircraft, true) and distance sit in the map's lower-left corner, drawn over the compass letters. The HUD shows the
same target as a marker in the 3D view with its distance (the heading box with the bearing and distance went at the
owner's request, PLAN 35).
- Each owner holds at most one target. The one shown is the one whose owner set it most recently *from nothing*,
  so a target that only moves (set again every frame) does not take over from another owner's.
- The running task's target is the owner `'task'`, set by `ctx.target(pos, label)` (4.6).
- Every target is cleared when the task ends (`task:end`): a feature sets its target during the flight it belongs
  to (on `task:start`, say) and clears it when it is done.
- Setting the same target again changes nothing and allocates nothing. When the target shown changes, `map:target`
  is emitted with it (a live object: read it, do not keep or change it) or with null.

**Line of sight** (`js/core/sightline-model.js`, pure, constants in `defaultSightConfig()`; run by
`js/core/target-sight.js`). Is the target in direct view, or is there terrain in between? A ray is marched from the
pilot's eye (the aircraft + 0.6 m) to a point 2 m above the target (its `y`, or the water) over the exact terrain
(`terrainHeight`): samples at least 30 m apart, never more than 64, ignoring the last 12 m at either end (the shore
by a berth, the beach under the floats). The target is hidden when terrain anywhere stands 0.5 m above the line, and
shows again once the line clears everything by 1.5 m, so a line grazing a ridge does not flicker. It is measured
four times a second while a target shows, and at once for a new target (moved more than 25 m) or an aircraft put
somewhere else (more than 150 m away); nothing is allocated. The same pass works out how high the aircraft would
have to be, where it is now, to see the target with 20 m to spare.
- **In view:** the 3D marker is a solid yellow diamond on a pin whose stem ends on the target.
- **Behind terrain:** the diamond is hollow (dark inside) and dashed, the pin dotted; a small mountain stands before
  the distance in the marker, and under it "clear above 2,400 ft" (the HUD altitude from
  which it shows; not on the edge arrow, which is only dimmed). The marker's text keeps full strength on a dark
  backing. The nav map draws its diamond hollow and puts the mountain after the bearing and distance in its target
  box.
- **Always shows, clear of the HUD** (`js/core/marker-place-model.js`, pure, constants in
  `defaultMarkerPlaceConfig()`; `placeMarker`, `showMarkerAt` and `MARKER_BOXES` in `js/core/hud.js`; the same for the
  second mark). The marker never fades. In view (ahead of the camera and 60 px or more inside every edge) it is a pin
  whose stem ends on the target; where the pin would cover a HUD box it moves up or down to the nearest height just
  clear of it (4 px) that covers nothing and stays on the screen, keeping its place across the screen.
  Out of view it is an arrow, with the distance, on the line from the screen's middle toward the target, as far out as
  keeps it whole on the screen and 60 px in, then moved in along that line past every HUD box it would cover, so it
  still points the way to turn; only where nothing on the line is clear before 0.3 of the way out does it stay at the
  edge over the box. A target behind the camera is placed from the camera's own matrices (its clip coordinates, not
  divided by a negative w): behind and to the left is an arrow on the left, straight behind straight down. The HUD's
  boxes: the instruments, the objective panel, the chips, the nav map, a button, the toast, a card in the `card`
  slot, the coach pad, the throttle's column and its read-outs (not the throttle's own box, mostly open view), the
  WORK chip and the bottom slots; their places and the markers' sizes are read four times a second. The owner, on an
  iPhone held upright: "at times I still lose the yellow marker", high over the dock (1,560 ft, 0.4 km): the dock lay
  50 degrees down, under the view's 30, and its arrow at the foot of the screen faded under the throttle and the WORK
  chip (on a desktop a target behind and to the left did the same). `tests/e2e/career-events-mark.test.js` holds the
  camera level over a job's target far below, with the target behind, and in view, on a desktop and an upright phone;
  `tests/e2e/ui.test.js` puts a marker on the objective panel and one in the clear.

**The second mark** (`sim.map.setMark`; `updateMark2` in `js/core/hud.js`, `#mk2`; `drawMapMark2` in
`js/core/nav-map.js`). On the HUD it is a pin in its own colour (`.marker.alt`, red; `.help` pale blue) with its label
and distance, or an arrow at the screen's edge, placed as the target marker (`placeMarker`, above), and it keeps clear
of the target marker too. It is often the only sign of people who need help, and on a phone held upright the nav map
stands on the horizon ahead and the WORK chip at the foot of the screen, where it used to vanish (the owner: "I accept
the mayday but I don't get a red marker for the direction of the survivors"). Its size is read with the boxes, four
times a second. On the nav map the feature that set it draws it where it is (the call's red ring, the mechanic's
launch); off the map the map draws an arrow on the rim toward it in its colour, 9 px inside the target's (so both show
when they lie the same way) and over the target's box in the lower-left corner (a mark behind the aircraft is at the
map's foot). `tests/e2e/career-events-mark.test.js` takes a call with a job aboard on a desktop and an upright phone.
**The other aircraft and the chase** (`js/api/map-aircraft.js`, pure; `js/core/map-chase-model.js`, pure;
`js/core/map-chase.js`; the owner: "i want to be able to see other planes on the map and maybe chase them if i want
to"; PLAN row 67). Features never import each other, so the map's list of aircraft is the core's: each feature that
draws aircraft on the map (the traffic, 4.26; the work game's company, 4.18.4) also gives their entries with
`sim.map.addAircraft`, and the core does the rest.
- **An entry** is a live object the feature keeps and changes: `{ id, x, z, y, headingDeg, speedKt, onWater, crashed,
  type ('Beaver'), registration, name (a captain's; optional), color (of its mark), shown (false: it has no place
  now), live (false: known only by its track, no aircraft in the world: a captain far away), shortcut (true: the
  map's title bar has a button for it, *The pilot's other aircraft* below; never the traffic), tag (with `shortcut`:
  a letter or two that tell it from the others, on its button and on its rim mark; the first letter of `name` when
  left out), model (with `shortcut`: the outline its button shows, `sim.map.aircraftOutline`) }`. A list that throws
  counts as empty.
- **On the map** the feature draws its aircraft (its layer). The core draws, over the layers (`drawMapChase`): a small
  arrow head on the rim, in the entry's colour, toward every aircraft off the map (also a captain known only by its
  track: the widest map is 12.8 km across, so this is how a far one is picked), and a blue ring with a white edge
  round the one chased (off the map: a larger blue arrow on the rim). It keeps each mark's place for the taps.
  **An aircraft with a tag** (a captain's) off the map is not a small tick but a disc (`drawMapAircraftBadge`,
  `mapRimBadgePlace`): dark inside, 17 px across, ringed in the entry's colour with its tag in it and a pointer toward
  the aircraft, its middle 20 px inside the map's edge; two that lie the same way (two captains at one far dock) stand
  19 px apart along the line to their aircraft, each with its own place for a finger. While the re-centre button
  shows in the map's top left corner, a disc that would lie under it moves along the rim to stand beside it
  (`mapRimClearCorner`, `MAP.cornerPx`). The one chased is ringed in the chase's blue with a white edge. The owner could not find the captains: their ticks were 4 px arrow heads.
- **A tap** (`mapAircraftHit`, `tapNav` in `nav-map-input.js`): the gesture model's `tap` (a press let go within
  8 px, 4 px for a mouse; a drag or two fingers is never a tap) on the map within 22 px of a mark (`hitRadiusPx`: a
  44 px target) chases the nearest such aircraft; a tap on the one chased drops it; a tap on another moves the chase
  there. A tap on the map that hits no mark does nothing. One finger that goes down on a mark and moves is a drag of
  the panel and picks nothing; a pinch from a mark zooms. A wreck is not picked. The marks are placed on the map as wide and as high as it
  is (`mapAircraftSpot(px, py, planeX, planeY, width, height, rim)`): the rim ticks stand on the real rim of a wide
  or a tall map.
- **Its lines** (`#nav-ch`, a row of the panel under the map, in the panel's width; `chaseNameText`, `chaseWhereText`,
  `chaseFlightText`): "Beaver LN-ZSH" (a captain: "Ragnhild · Beaver C-GFLT"), "2.4 km · 075°" (the distance in a
  straight line and the bearing from the aircraft), "1,200 ft · 95 kt" (its height to 10 ft and ground speed; "on
  water · 0 kt"), and an x button that drops the chase. The row is as wide as the panel is at any size (its texts
  wrap in a narrow one) and belongs to the panel's frame, so the panel's limits count it (`navChrome`): the panel is
  taller by it, cut to the screen like any size, and the large map gives it room. On a phone held sideways (a screen
  430 px high or less) the panel must not grow down over the flaps, so the map gives the lines their height while
  they show, at its default size and at the pilot's own (`navRowCut()`, `setOwnNavSize` in `nav-map.js`: by the
  lines' real height, 47 px for three lines of text, more for a captain's long name; never under 96 px); the size
  remembered is the map's with no lines, also when the panel is resized while they show. The panel is fitted again
  (`fitChaseRow` in `map-chase.js`: `placeNav`) when a chase begins or ends and whenever the lines' height changes
  (they wrap by the panel's width and change with the aircraft's name and flight: a `ResizeObserver`). The x is above the
  lower-right grip where the two meet. A drag on the lines moves the panel, like any one-finger drag on it; a tap on
  them does nothing.
- **Its marker** (`#mk3`, `.marker.chase`; `updateChase` in `map-chase.js`, called by `updateHUD` after the second
  mark): a pin on the aircraft with the distance, or an arrow at the screen's edge, placed by `placeMarker` as the
  other two and clear of them and of the HUD's boxes (so two arrows toward the same edge stand apart). It is blue
  (`--chase` `#3d8bff`, a white rim, the distance on a dark plate): not the yellow of the job's target, the red of a
  call, the pale blue of help or the cyan of the HUD's numbers. It is independent of the target: a chase never sets,
  moves or hides the target, and both show.
- **A chase ends** when the pilot drops it, when the flight ends (`task:end`: `'cleared'`, no note), and by itself
  with one short toast when `followAircraft` finds the aircraft a wreck ("LN-ZSH is wrecked. Chase ended."), no
  longer among the entries (seen last in the air: "... flew out of range."; on the water: "... moored and went
  away."; one known only by its track: "... is no longer on the map."), or when its feature says so
  (`aircraftLost`). **After a rewind** (PLAN row 69; `js/api/map-aircraft.js` `rewindState`, `rewound`, run on the
  `rewind` event when every feature's aircraft are those of that moment) the chase agrees with the world gone back
  to: when the last chase ended by itself after that moment (a wreck, moored and gone, out of range; a snapshot
  keeps the count of chases ended), it is on again if that aircraft is among the entries again, and its note is hidden; a chase of an aircraft that is not in that world ends as
  `'cleared'`, with no note; what the pilot picked or dropped since stays as the pilot left it (a choice, not a
  state of the world). An entry that is still listed but has no place for a moment (`shown` false: a captain whose next
  flight's track is not at hand yet) keeps its chase waiting: the marker hides, the lines say "no position now".
  A captain keeps one id (`captain:<id>`) whether its aircraft is in the world or not, so its chase goes on through
  both changes. Event `map:chase`: `{ id, aircraft, reason }` (`'picked'`; with `id` null `'dropped'`, `'cleared'`,
  `'wrecked'`, `'moored'`, `'left'`, `'gone'`). Nothing is saved; no reward and no mission hangs on it.
- Core globals for tests: `CHASE` (`ids`, `spots`: the marks of the last redraw, CSS px on the map's canvas),
  `tapMapAircraft(clientX, clientY)`. Tests: `tests/unit/api-map-aircraft.test.js`, `map-chase-model.test.js`,
  `career-company-chase.test.js`; `tests/e2e/chase.test.js` (a click and a real touch on a mark, the marker on the
  aircraft, both markers and two arrows at one edge, a drag and a pinch from a mark, out of range, a wreck, the end
  of the flight, a captain far and near). Looked at and measured, no tests: `tests/harness/chase-shots.mjs`
  (pictures), `chase-formation.mjs` (the traffic beside the player), `chase-captain.mjs` (a flight to a far captain).
- **Colour:** the navigation colour (`--nav` in `css/base.css`, `MAP_TARGET_COLOR` in `js/core/nav-map.js`) is lemon
  yellow `#fde74c`; it was magenta, which read badly over sky and water. The coach pad, the throttle ghost and the
  work mode's job card share it.
- Core globals for tests: `targetHidden()`, `TARGET_SIGHT` (`state.hidden`, `state.excessM`, `clearFt`).

Who sets one: the ridge run ("Ring n"), the landing school (its glide-path point, without a label) and the work
game (the job's next stop: a sight by name, "Survivors", "Fire", an outpost, else the destination dock by name). A feature that is not a task calls, e.g., `sim.map.setTarget({ x, z, label: 'Touchdown' },
'school')` and `sim.map.clearTarget('school')`.

**Zoom and detail.** The radius (centre to the nearer edge: half the map's shorter side) runs continuously from 75 m
(150 m across: docks, cabins and the shoreline of a small cove) to 6400 m (12.8 km across) and is saved (`ff.mapr`).
Terrain tiles come from the terrain worker (`buildMapTile`) at five levels: 1600 m tiles of 96 px (16.7 m a pixel),
then 800, 400, 200 and 100 m tiles of 128 px (6.3 down to 0.8 m a pixel). The coarsest level no more than 2.3 times
coarser than the screen is drawn (`mapTileLevel`, judged as if the canvas' shorter side were at most 600 px), over
the 1600 m level until all its tiles are in. Only the tiles the map shows are drawn and asked for, whatever its shape
and rotation, with a margin of 20 % for a turn or a pan (`mapTileShows`, `MAP_TILE_MARGIN`). Tiles are cached: 280
of the coarsest level and 220 of all finer levels together; when a tile arrives over that, a quarter goes, first the
tiles of a level the map does not draw now, then the farthest. A map so large that a level would show more tiles
than four fifths of its cache takes the next coarser level (`mapTileLevelFor`, `tileBudgetShare`), so a full-screen
map never asks for more tiles than are kept (before, a large map on a desktop asked for up to 240 tiles of a level
that kept 64, and the worker made the far ones again and again). The nearest missing tiles are asked for, four at a
time, the base first, then the coarse level. **Terrain everywhere** (PLAN row 71; the tall large map of a phone at
the widest zoom showed terrain only in a turned square in its middle for seconds): since the map takes any shape
(row 68) its longer side shows more ground, 27.7 km on a phone held upright, 241 tiles of the 1600 m level and up
to 280 on a phone held sideways. Three things were wrong, and each is closed. (1) Tiles were asked for four at
every redraw of the HUD, 60 a second at most: the 241 tiles took 4 s and more, and the map filled from the middle
outward meanwhile. Now the next four are asked for as soon as the last four are in (`onMapTile` asks for a
redraw), and under the map's own tiles lies **the base**: 6400 m tiles of 96 px (66.7 m a pixel;
`MAP_VIEW_CFG.baseTile`, kept as one level more, `MAP_BASE_LEVEL`, 96 of them), asked for first and drawn under the
coarsest level while that has tiles missing. The large map of a phone needs 23 of them held upright and 27 sideways, so no part of it is blank
0.3 to 0.5 s after it opens or zooms out (measured in the test browser), and it sharpens from the middle outward.
The base is never the map's own level. (2) The coarsest level "is used whatever it takes", but its cache was 280
tiles whatever the map showed: a map that shows more would drop the tiles at its ends and make them again, for ever.
Its cache is now what the map shows and a reserve (`mapCoarseCache`, `mapTileCacheFor`: 280, or the tiles shown
over `tileKeepShare` 0.7, so the quarter dropped is never a tile shown). (3) A panel far from square (a strip the
pilot dragged) has a widest zoom of its own (`mapMaxRadiusFor`, `limitMapRadius`): its longer side shows 32 km at
most (`maxLongSideM`), which keeps the coarse cache under 480 tiles; every panel from 2.5:1 to 1:2.5, the large map
of every phone and desktop among them, keeps the 6400 m. Zoomed in far enough, the cabins of loaded chunks are drawn at their real size (cabin
6 x 5 m, the walk 1.6 m wide, the dock head 7 x 2.6 m). A range ring at a round distance (1, 2, 2.5 or 5 times a
power of ten, near half the radius) is drawn around the aircraft. The compass letters stand on the oval that touches
the middle of each side.

**Gestures** (`js/core/map-gesture-model.js`, pure, constants in `defaultMapGestureConfig()`; wired by
`js/core/nav-map-input.js`). The whole panel takes its pointers (`touch-action: none`, pointer capture), so a touch on
it never reaches the stick zone, the throttle, the camera or the page. On iOS the panel's `touchmove`, a multi-touch
`touchstart` and Safari's `gesture*` events are cancelled as well; a lone touch on a button is left alone while it is
still a tap, so it clicks. The model is told where the first pointer went down (`area`): the map itself, the title
bar (with the panel's frame and the chase's lines), or a resize grip.
- **One finger, or the left mouse button, anywhere on the panel moves the panel** (the map and the title bar alike;
  a grip resizes it, below) once it has moved more than 8 px (4 px for a mouse: `tapSlopTouchPx`, `tapSlopMousePx`);
  a drag that began on one of its buttons moves the panel too and does not press the button. One finger never pans
  the map: the owner's decision ("The title bar may become inaccessible. I want to use two fingers to move or zoom
  like before"; a one-finger pan was built for PLAN 68 and taken out again). The place is saved as a share of the
  free space (`ff.mappos`) and the panel is always kept on the screen (*The panel's size*, below), so it can be
  dragged back from anywhere by the map itself.
- Less than the slop is a **tap**: the model's output `tap` with `ax, ay` (client px), `area` (`'map'`, `'bar'`,
  `'grip'`) and `onButton`; `tapNav(o)` in `nav-map-input.js` is the one place taps arrive (a tap on a button is its
  click; a tap on the map picks an aircraft, *The other aircraft and the chase*; a double tap on the title bar, below).
- **Two fingers pan and zoom together**, the Google Maps way, with no choosing between a pinch and a pan and in any
  order: every move pans the map by the move of the fingers' midpoint and zooms it by the change of their distance,
  about the midpoint, so the place under the fingers stays under them (the caller pans first, then zooms about the
  new midpoint). When both fingers land before either has moved, two small dead zones, both measured from where the
  fingers went down, keep a still or wobbling hand from moving the map: the pan starts once the midpoint is 8 px
  away (`twoPanDeadPx`) plus a quarter of how far the fingers spread or closed (`twoPanDeadPerSpread`: a pinch's
  wobble is no pan), and then carries the whole move at once; spreading or closing by less than 3 %
  (`twoZoomDeadRatio`) does not zoom, and beyond it the zoom is continuous. Because both are measured from the start,
  a phone's events, which move one finger at a time (the distance swinging at every step of a parallel slide), add up
  to the same as both fingers moving together. A second finger that joins a finger already dragging has no dead zone:
  the two pan at once, from where they are (nothing jumps).
- Real fingers land one after the other: a second finger within 300 ms of the first (`secondFingerGraceMs`) undoes a
  panel move or a resize the first one began on its own (the panel goes back to where it was); a later one keeps it
  where it is. A finger resting on the bar or a grip and a second one on the map are a two-finger gesture. When one
  of two fingers lifts, nothing jumps and the finger left does nothing (mode `done`: it neither pans the map nor
  moves the panel); a new second finger starts a new gesture from where the two are. A third finger is ignored. A
  `pointercancel` (iOS) ends the gesture where it is (the pan and zoom so far stay), and a `touchend` or
  `touchcancel` with no finger left on the screen forgets every pointer still tracked (`mapGestureReset`), so a lost
  up never leaves a stale finger in the next gesture.
- **A finger that lands beside the panel** (the owner, on an iPhone held upright: "i can't move around with two
  fingers on the map unless i zoom in out first"; the same words as before the change of row 34, which made two
  fingers pan and zoom with no choosing and did not end the fault). The cause is the size of the map, not the
  two-finger rule: with both fingertips on the panel the map panned at once, in every test. The default map on a
  phone held upright is 152 CSS px wide in a panel of 168 (about 25 and 28 mm on an iPhone; 120 px before PLAN 68),
  and two fingertips side by side are 15 to 30 mm apart (95 to 190 px): one of them lands beside the panel. That
  finger was the stick's (or, with tilt steering, turned the camera), and the one finger left on the map moved the
  panel. A pinch begins with the fingers together, so both land on the map, are captured, and may then go anywhere:
  "it works after I zoom". Now such a pair is one gesture on the map, in both orders; the model's two pure rules
  say when, and `nav-map-input.js` does it (the end of that file):
  - *The finger on the map first* (`mapGestureTakesOutside`): a finger that lands on the stick zone or the bare
    view (never on a control: the throttle, the buttons and the other panels keep every touch) within 200 px of
    the finger on the map (`outsideReachPx`: the widest two fingertips of one hand are put, 30 mm, and a little) is
    the gesture's second finger when the first is still a press no older than 1 s (`outsidePressMs`), or began to
    move the panel no more than 300 ms ago (that move is undone, as for a second finger on the panel). A capturing
    `pointerdown` listener on the document takes it before the stick and the camera see it and captures it for the
    panel; the stick does not show, the camera counts no finger. Where the capture does not take (its events still
    go to the element it landed on), the same document listeners pass its moves and its lift to the map gesture and
    stop them there (`isStrayGesturePointer`).
  - *The finger beside the map first* (`mapGestureAdoptsOutside`): it is the stick's by then (or waits as the
    camera's first finger). When a finger lands on the map itself within 300 ms (`outsideFirstMs`) and the first
    has moved no more than 6 px (`outsideStillPx`, the camera's own slop: nothing has turned; the stick was
    deflected by a tenth at most, for that moment), the stick lets go of it (`releaseStick`: centred, hidden) and
    the camera forgets it (`orbitGestureUp`), and it becomes the map gesture's first finger, from when and where it
    landed.
  - *Everything else is the flight controls', at once*: a finger farther away, one that lands later, one that is
    already steering or has held the stick for longer than 300 ms, and any finger while no finger is on the map
    itself (the title bar, a grip and a button do not count). No touch on the stick waits for anything: there is no
    delay on the stick (a 300 ms wait on the stick was rejected before), only a finger that is given back.
  - What it can cost: a pilot who touches the map and within a second, with that finger still down and still,
    starts to steer within 200 px of it has the stick's finger taken for the map and must put it down again; and one
    who has just put a finger on the stick (under 300 ms, not yet moved) and then touches the map near it. Neither
    is how the stick is flown. `tests/e2e/nav-map-panel.test.js` puts the pair down at 390x844 with the default map,
    95, 140 and 190 px apart beside each other and 120 px one under the other, in both orders, with the touch stick
    and with tilt steering: the map pans, the panel stays, the stick is never deflected, the camera never turns; and
    the fingers that are no pair (far, late, steering) stay the stick's.
- Mouse: the wheel zooms about the cursor (`wheelZoomPerPx`: one notch is about 1.28 times; Ctrl + wheel, a trackpad
  pinch, zooms the map and not the page); a drag with the right or middle button, or with Shift, Alt, Ctrl or Cmd
  held, pans; a plain left drag moves the panel. The keys `-` and `=` and the panel's - and + buttons halve or
  double the radius about the centre.
- A press whose up never came (a mouse let go off the panel before the pointer was captured, as after a flick off a
  button) does not stick: a mouse or pen moving over the panel with no button held ends it like a cancelled
  pointer, and a pointer that is already tracked going down again starts a fresh gesture.

**The panel's size** (`js/core/map-panel-model.js`, pure, constants in `defaultMapPanelConfig()`; `placeNav` and its
helpers in `js/core/nav-map.js`, the grips in `nav-map-input.js`; the owner: "map should have sides resizable -
sometimes it's too small even when larger view Square").
- **Default.** The style sheet's `--ms` is the map's default side (120 px on an upright phone, 110 to 150 sideways,
  140 to 210 on a desktop), and the map is as wide as the panel, which is never narrower than its title bar: 152 x 120
  on an upright phone (it was a 120 px square with 34 px of empty panel beside it), 194 wide on a desktop.
- **Grips** (`.nav-rs`, `data-grip`): the two lower corners, each with a quiet mark of two strokes, 44 x 44 px for a
  finger (8 px of it outside the panel, no more: the stick zone is around the panel) and 22 px for a mouse; and for a
  mouse the left, right and lower sides (9 px strips, hidden where the pointer is coarse: a 44 px strip along a
  side would take the map from the finger). The cursors are the usual ones (`nesw-resize`, `nwse-resize`,
  `ew-resize`, `ns-resize`). The panel hangs in the upper right, so the lower-left corner grows it towards the free
  screen; the lower-right one serves a panel that was moved to the left. The title bar stays where it is in every
  resize (no grip moves the top edge). The model's `resize-move` gives the drag since the press;
  `resizeMapPanel(box0, grip, dx, dy, bounds, min)` gives the panel's box: the grip's edges follow the pointer as far
  as the bounds and the smallest size allow. A panel in its default corner stays hung there by the style sheet
  (`right`, `top`) unless its right edge is the one that moves; then it is placed like a panel that was dragged.
- **Limits.** Never smaller than a map of 96 x 96 px, and never narrower than the title bar with its four buttons
  (`navBarWidth()` measures it; 168 px with a coarse pointer; the buttons of the pilot's other aircraft, below, do
  not count: with no room in the bar they take a row of their own, which is part of the frame like the chase's
  lines). Never outside the bounds: the screen less the safe
  area (`env(safe-area-inset-*)`, read from the padding of a hidden element, `.safe-probe`) and a margin of 6 px.
- **Remembered** on the device as `ff.mapsize`: `{ p: { w, h } | null, l: { w, h } | null }`, the map's size in CSS
  px for the screen held upright (`p`) and sideways or a desktop (`l`), each its own (`mapPanelOrientation`); null is
  the default. Like `ff.mappos` it is not part of the progress: an export does not carry it, and Reset saved data
  removes it.
- **Always reachable.** `placeNav()` runs when the map is shown, after a move or a resize, and whenever the window's
  size changes (`resize`, `orientationchange`, and the HUD's look at `navViewKey()` on its redraws): it takes the size
  for the way the screen is held now and cuts it down to what fits (the stored size is not changed, so it is back
  when the screen is turned back). A panel in its corner is made smaller until its left and lower edges are inside
  the bounds (`fitDockedMapPanel`); a panel that was moved is put at its share of the free space, made smaller only
  when it is larger than the bounds (`fitMapPanel`). The frame is measured again after the width is set (the chase's
  lines wrap by it: `fitNav`, `fillNav`). So the panel can never be lost: dragged toward any edge by one finger it
  stops 6 px inside the safe area, and the title bar's buttons (zoom, large, close) are on the screen after any
  move, resize or turn.
- **The large map** (`#nav-big`, `MAP.big`, class `.lg`, saved with the session as before): the panel fills the
  bounds, the largest size there is, on a phone held either way and on a desktop (on a sideways phone 390 px high it
  had become as small as the normal map, PLAN 62). Pressed again: the pilot's own size and place are back; the
  large map never replaces the size that is remembered. A large map resized by a grip is the pilot's own size from
  then on. It cannot be moved (there is nowhere to go).
- **A double tap on the title bar** (two taps within 350 ms) puts the panel back at its default place and size, for
  both ways of holding the screen.
- **What it covers.** The panel is above the top-centre column, the messages and the target markers (`z-index: 5`):
  a map the pilot made large covers what it lies on, by choice, and the map shows the target itself. The stall
  warning shows over it (`z-index: 6`). The style sheet keeps the HUD clear of the default panel only.
- **Sharp at any size.** The canvas is as large as the map on screen times the screen's pixel ratio (2 at most),
  set on the redraw that follows a change of size, so the map is never stretched; a canvas of more than 2.4 million
  pixels (`MAP_CANVAS_MAX_PX`: no phone, a large desktop window at ratio 2) is drawn at fewer pixels per CSS pixel,
  never under 1. A canvas of more than 350,000 pixels smooths its terrain tiles the plain way
  (`imageSmoothingQuality` low in place of high: half the drawing time of a large map; the tiles are enlarged there,
  which looks the same). Measured in the test browser (software drawing, each redraw finished before the clock is
  read; a phone's graphics chip is faster): the default map 1.8 to 4.4 ms a redraw (73,000 to 91,000 canvas pixels,
  6 to 41 tiles), the largest 9 to 26 ms (1.07 to 1.13 million pixels on a phone, 0.83 million at 1280x720; 15 to
  84 tiles; the slowest is a radius of 1600 m, where the most tiles show): 12 to 15 times the pixels for 4 to 8 times
  the time, at about 15 redraws a second. With other work on the same machine the times were double (5 to 10 ms and
  22 to 42 ms): they are a measure of proportion, not of a phone.

**Following** (`js/core/map-view-model.js`, pure, constants in `defaultMapViewConfig()`). The map follows the
aircraft, heading-up. A pan, or a zoom about a point more than a tenth of the map's shorter side from the centre
(`keepFollowingShare`; a zoom about a nearer point zooms about the centre), lets go:
the map stays where it was put with its rotation frozen, the aircraft is drawn where it is (an arrow on the edge
when it is off the map) and a re-centre button shows in the map's upper-left corner (the grips have the lower
ones). **Only the button brings it back** (it glides to the aircraft in 0.35 s, `recentreS`): there is no timer any
more. It followed again by itself after 12 s, so that a pilot who panned away and forgot had the aircraft on the map
again; that also took the map away from a pilot who was reading it, and the edge arrow toward the aircraft and the
button are there for the first. The owner wants a view that stays where it was put, as with the camera (PLAN 62). A pinch about the middle of a following map only zooms and keeps following, as long as its
midpoint stays in the pan's dead zone. A `reset` (task start, debug reset) follows again at once.

**The pilot's other aircraft: buttons in the title bar** (`js/core/map-shortcut-model.js`, pure;
`js/core/map-shortcuts.js`; the camera's part in `map-view-model.js`; PLAN row 71; the owner, on an iPhone held
upright: "i see the big map now but i can't locate any of the two planes i have with captains. I moved around the
map a lot. Maybe on the top frame of the map that is thick we should have small icons buttons of planes that will
center on those planes?").
- **Which.** Every entry of `sim.map.addAircraft` with `shortcut` (4.18.4: each Coast Air captain; three at most
  today) has one button, read with `sim.map.aircraftShortcuts()` on every redraw and built again only when the list
  changes (`mapShortcutKey`). The traffic has none. With no such aircraft there is no button and the panel is as it
  always was.
- **A button** (`.nav-sb` in `#nav-sc`): the outline of the aircraft's model (`sim.map.aircraftOutline`, as an SVG
  path: `mapShortcutIconPath`) in the entry's colour and its tag (a captain's first letter; `captainTag` gives more
  letters to two names that begin alike), or the whole name where there is room. Pressed (`aria-pressed`, filled in
  the colour): the map follows it. A blue line under it (`.ch`): it is the one chased. Dim (`.away`): it has no
  place now. Its words for a screen reader and its tooltip: "Show Jonas (Beaver C-GFLA) on the map" (`mapShortcutLabel`).
  For a finger it is 28 px high in the bar like the bar's own buttons (30 px in its row) and takes a touch 40 px
  high (the panel's edge above the bar and the gap under it; the gaps above and under its row).
- **Where they stand** (`mapShortcutFit`, `fitNavShortcuts`, called by `placeNav` whenever the panel's width is
  set). In the title bar's free space between the grip mark and the zoom buttons, when they fit there with their
  tags; there they never widen the panel (`width: 0`, grown into the free space). Else in a row of their own between
  the bar and the map (`.nav.scr`; the same element, moved in the page), as wide as the panel is: the default panel
  of a phone (168 px, nothing free in the bar) is 35 px higher while captains exist and no wider, because a wider
  default panel would cover the top-centre column the style sheet keeps clear of it. In either place they show the
  whole names when those fit (two captains in the large map's bar, one in the row of the default panel). The row is
  part of the panel's frame (`navChrome`), so the panel's limits count it; the smallest width is the bar's own parts
  as before (`navBarWidth` leaves the buttons out). On a phone held sideways the map gives the row its height, as
  for the chase's lines (`navRowCut`, `navShortcutRowHeight`). Other answers were weighed: a panel wide enough for
  the buttons in its bar would be 285 px of a 390 px screen, and buttons only on a wide panel would leave the
  default panel, where the captains are hardest to find, with nothing.
- **A tap** (`tapMapShortcut`, `mapShortcutTap`; the button's click, so a finger that moves is a drag of the panel
  and presses nothing, as on every button of the panel) makes the camera track that aircraft
  (`trackMapCamera`): the map glides to it (`trackGlideS` 0.12 s, what is left of the way falls to 1/e in that
  time) and stays centred on it, wherever it is: its track's place far away, the aircraft itself when it is in the
  world. The rotation stays as it was (the map is heading-up for the pilot's own aircraft only: a map that turned
  with the pilot's heading round another aircraft would spin under the eye), and the re-centre button shows. The
  radius goes to 3200 m from a wider map and to 400 m from a closer one (`trackMaxRadiusM`, `trackMinRadiusM`: at
  the widest zoom the docks' names crowd the mark, and an aircraft in the cruise crosses a closer map in seconds);
  between them it stays the pilot's; it is kept like any zoom (`ff.mapr`). **No jump at the handover**: when the
  place moves by more than 40 m and 150 m a second since the last look (`trackJumpM`, `trackJumpMs`: the aircraft
  came into the world or left it, 1 m in the cruise in a calm, 57 m at a mooring, up to 2 km in a wind, 4.18.4), the
  camera keeps its centre and glides over the difference; in steady flight it is on the aircraft with no lag. An
  aircraft with no place for a moment keeps the camera where it is.
- **It ends** with a pan or a zoom about a point off the middle (the map stays where it was put, as always; the - and
  + buttons and a pinch about the middle keep it), with the re-centre button (back to the pilot's own aircraft: the
  one way back, as before), with a second tap on the same button (the button is a switch: also back to the own
  aircraft), with a tap on another button (the map goes there), when the aircraft has no button any more (the
  captain was taken off, the work is over: back to the own aircraft) and on `reset`.
- **Not a chase.** A tap on a button only moves the map: looking is not chasing. The chase stays a tap on the mark
  (now in the map's middle) or on the rim disc, and the two are independent: a chased captain can be followed or
  not. A second tap that began or ended a chase was weighed and left out: a pressed button reads as a switch for
  what it shows pressed (the map follows), and the chase has its own blue signs.
- Core globals for tests: `NAV_SC` (`row`, `full`, `buttons`), `tapMapShortcut(id)`, `MAP.cam.track`. Tests:
  `tests/unit/map-shortcut-model.test.js`, `map-view-model.test.js` (tracking, the base, the cache, a strip),
  `map-chase-model.test.js` (the rim disc), `api-map-aircraft.test.js`; `tests/e2e/nav-map-captains.test.js` (real
  touches on a phone held upright, the row, the bar, the large map, sideways, the rim discs, and the work game's
  own captains).

Performance: a redraw allocates nothing (tile keys are small integers; scratch points, the request list and the
fonts are made once; the target's texts are rebuilt only when they change). During a gesture or a resize the map is
redrawn on the next animation frame, otherwise with the HUD. The draw times at the default and the largest size are
above (*The panel's size*).

### 4.10 Debug and tests: `sim.debug`

```
advance(seconds) -> { frames, mode }   fast-forward the flight; no rendering. Only in mode 'fly';
                                       stops early when the task ends (or the crash screen comes up).
reset({ x, z, headingDeg, y, speed })  aircraft at rest on the water, or airborne when y (m) and
                                       speed (airspeed, m/s) are given; sim clock back to 0
snapshot()                             plain-data copy of the state (JSON-safe), fields as sim.plane plus
                                       mode, task, taskTime, pos/vel/q/angVel/wind as arrays, gs, liftoff,
                                       trimAbsorbed (pitch input Auto trim has taken over)
setPilot(fn(dt, plane) | null)         scripted pilot returning a control command each frame
setControls(command | null)            hold one command
setThrottle(0..1)  setFlaps(notch)  setTrim(-1..1)   setTrim also clears what Auto has taken over
setTaskSeed(seed | null)               fix ctx.rand for the tasks started from now on
setRealtime(bool)  setRendering(bool)  freeze / unfreeze the real-time loop and drawing
loadTerrain() -> Promise               let the terrain (and its trees and cabins) around the aircraft stream in and
                                       join the scene, without drawing; e.g. after a reset far from home, before
                                       flying at a tree or onto a beach
renderFrames(count) -> Promise         let the terrain around the aircraft stream in and join the scene without
                                       drawing (as the boot does), then draw `count` frames, the HUD's read-outs
                                       redrawn with the first, e.g. before a screenshot
frame(dtS = 1/60, { budgetMs }) -> { frames, mode }   one real frame of the main loop without drawing, Turbo's extra
                                       simulation frames included (4.21); budgetMs: Turbo's CPU budget for it
                                       (default none: the full rate, repeatable)
stepsPerFrame = 2, stepSeconds = 1/120
```
A debug frame is exactly two physics steps (1/60 s): input, physics, task update, events.
It is deterministic: the same script gives the same trajectory bit for bit.

### 4.11 Feature status: `sim.features`

`{ ready, loaded: [names], failed: [names] }`, filled in when the loader is done.

### 4.12 Wind: `sim.service('wind')`

Provided by `js/features/wind/` (may be `null` if that feature failed to load).

```
level()                      -> 'off' | 'easy' | 'real' (the Wind setting, store key `set.wind`)
waves()                      -> 'easy' | 'real' (the Waves setting, store key `set.waves`)
roll(rand)                   new conditions for this flight; rand() in 0..1, default Math.random. -> report()
override({ speedKt, fromDeg, gustKt })   fix the wind (fromDeg: where it comes from; gustKt defaults to speedKt,
                             a steady wind). No drift. Lasts until clearOverride() or the end of the task.
                             -> false and no effect when the level is off
clearOverride()              back to the rolled conditions
report()                     -> { speedKt, fromDeg, gustKt, calm }: the mean wind now, without gusts and terrain
forecast()                   -> { calm, fromDeg, minKt, maxKt, gustKt | null, text }: what the pilot was told
sampleAt(pos, out)           -> air velocity in m/s at { x, y, z } now, written to out (or a new object)
addWindsock({ x, z, y })     a windsock at (x, z): without y on a small pontoon that rides the swell, with y on
                             a post standing on the ground at that height (a dock, a cabin's yard).
                             -> { object, position, remove() }
windsocks()                  -> [{ x, y, z, floating, shown, towardDeg, speedKt }]: the windsocks there are
                             (towardDeg: the compass direction the sock points to; speedKt: the wind it shows)
```
- Conditions are rolled on every `task:start` (not on `continued`) from the task seed, so a
  fixed seed gives the same weather. They drift slowly during a flight. Until the first flight
  starts the air is still, so the aircraft idles in peace behind the menu.
- A mission that wants a particular wind calls `override` in its `start(ctx)`; the override is
  dropped on `task:end`.
- Because the wind is rolled on `task:start`, after the task's `start(ctx)`, an aircraft that `start`
  put in the air is then carried along with the new air (`carryWithAirMass`, physics.js): it keeps its
  airspeed and heading instead of meeting a sudden crosswind. On the water nothing changes.
- The cloud layer and its shadows travel with the air at the aircraft (1.4 times faster for the wind
  aloft, smoothed over 20 s; `driftClouds`, sky.js). In still air they keep a slow drift to the
  west-north-west.
- Fire smoke (the `fire` task's fires, `emitFireSmoke` in main.js) goes with the air at the aircraft
  too, unsmoothed, whenever `sim.env.wind` is not the core's still air: puffs leave at that velocity and
  their drag pulls them toward it (`Particles.airX/airZ`). `sim.env.wind` itself stays the aircraft's
  (its terrain look is budgeted for one moving point), so the smoke slows while the aircraft sits in a
  lee. With Wind Off the smoke keeps its old slow drift to the east-south-east. The rescue party's
  smoke (4.15) samples the wind at the party.
- Wind Off: the feature hands `sim.env.wind` back to the core's still-air sampler.
- **Waves** (`sea-model.js`, `sea-wiring.js`) is a separate setting that owns `sim.env.sea`:
  Easy, the default, is the original sea (`swellScale` 1, `chop` 1, `whitecaps` 0) whatever
  the wind; Real follows the
  mean wind through the tables in `SEA` (eased over about 25 s; set at once when a flight starts),
  or, with the wind off, a sea of the day rolled per flight from the task seed (flat 25%, slight 45%,
  moderate 30%). `sea.windDirX/Z` show the mean wind direction whenever the wind blows (2 kt and
  more), at every waves level. The tables are tuned so that a pilot reads the wind band off the water
  (look-book presets `wind-calm` .. `wind-strong`, e2e `wind-water.test.js`):

  | Band | Wind | Water | `chop` | `whitecaps` | `swellScale` |
  |---|---|---|---|---|---|
  | calm | 0-3 kt | glassy, a little ripple, no direction under 2 kt | 0.1-0.3 | 0 | 0.2-0.4 |
  | light | 4-10 kt | ripples, lanes along the wind, no whitecaps | 0.45-1.1 | 0 | 0.5-1 |
  | moderate | 11-16 kt | small waves, scattered whitecaps | 1.16-1.45 | 0.1-0.35 | 1.07-1.4 |
  | fresh | 17-21 kt | many whitecaps, foam blown in streaks along the wind | 1.5-1.7 | 0.42-0.7 | 1.46-1.69 |
  | strong | 22+ kt | foam everywhere | 1.75-2 | 0.76-1 | 1.75-2 |

  Tables (knots, value; straight lines between, flat beyond the ends): `swellScaleByKt`
  [[0, 0.2], [5, 0.55], [10, 1], [16, 1.4], [22, 1.75], [30, 2]], `chopByKt` [[0, 0.1], [3, 0.3],
  [6, 0.75], [10, 1.1], [16, 1.45], [22, 1.75], [30, 2]], `whitecapsByKt` [[10, 0], [11, 0.1],
  [16, 0.35], [21, 0.7], [26, 1]]. In the lee the water shader keeps 15% of the chop and
  `(1 - shelter)^2` of the whitecaps (4.4.2), and the surface wind drops by up to 70%, so the
  aircraft drifts less where the water is calm.
- With Wind Off and Waves Easy (the defaults) the feature writes nothing to `sim.env`, so the
  game behaves exactly as without it; leaving that state it drives `sim.env.sea` every frame,
  coming back to it it restores the original values once.
- **The read-out** (`hud-view.js`, `readout-model.js`): a WIND chip in the top-center slot, "E 5 kt", with an arrow that shows where the wind blows relative to the aircraft's nose: up is a
  tailwind, down a headwind, sideways a crosswind from the other side (`arrowRotationDeg(fromDeg, headingDeg)`,
  `fromDeg + 180 - heading`). The arrow turns every frame with the heading and the wind, but its `transform` is
  written only when the angle has moved more than `READOUT.arrowMinTurnDeg` (2 degrees, `arrowNeedsTurn`); the text
  changes at most twice a second. There is no start-of-flight wind message any more (it went at the owner's request,
  PLAN 35: the chip tells the wind).
- `wind:changed` `{ level, reason: 'roll' | 'override', report, forecast }` is emitted when the
  level changes, conditions are rolled and an override is set or cleared (not for the slow drift).
- Terrain bends the wind (`terrain-model.js`): near the surface the wind drops in the lee of
  land, by the shelter rule in `SHELTER_RULE` (look upwind at 60, 150, 350, 700 and 1200 m; terrain
  height capped to 0..8 m over the distance; the largest ratio through smoothstep(0.002, 0.025)).
  When the core offers `sim.world.shelterAt(x, z, windDirX, windDirZ)` the feature uses that
  instead of its own copy of the rule. Windward slopes lift, lee slopes sink and are turbulent;
  this is scaled by the wind speed and by the level (0.4 in Easy) and vanishes at the surface.
- Cost: the aircraft's sampler looks at the terrain ten times a second (about ten height
  samples) and blends in between; measured 0.8 microseconds per call in headless Chromium, i.e.
  under 0.1 ms per simulated second. `sampleAt` looks at the terrain on every call (about
  3 microseconds): fine for a windsock, not for hundreds of particles a frame.
- **Windsocks** (`windsock-model.js`, `windsock-cloth-model.js`, `windsock-view.js`, `windsock-wiring.js`): one floats beside the
  start, 50 m ahead of the aircraft and 24 m to its right; other features put theirs up with
  `addWindsock` (the work game puts one on every cabin dock near the aircraft, 4.18). A sock looks the wind up at its mouth four times a second (`sampleAt`, so gusts and
  the shelter of the land show) and swings to it over about a second. Socks
  are hidden while the wind is off, and they move on `frame`, so `sim.debug.advance` moves them too.
  They are scenery: the aircraft cannot hit them.
- **The sock's cloth** is one continuous tube (`windsock-cloth-model.js`, pure, unit-tested in
  `wind-windsock-cloth.test.js`): 51 rings, ten to each of the five orange and white bands, each ring an ellipse
  with its centre, frame (tangent and normal in the bend's plane) and half height and width. `poseCloth(speedKt,
  timeS, rings)` lays it out; the wind fills it from the mouth outward (`fillAt`: hanging in a calm, half out at
  7 to 8 kt, straight out and round from 15 kt). Filled cloth points nearly level, limp cloth falls toward hanging
  straight down and flattens, and two rules of cloth keep the bend smooth: the upper seam does not stretch and the
  lower seam never runs backward, so the tube never bends tighter than its own thickness. In still air the rings fan
  round the hoop's bottom rim: the cloth drapes from the hoop's top rim just behind the hoop and hangs as a flat,
  narrower sock in soft folds, clear of the post. A sway runs down the cloth (most at the tail, more in a wind), on
  top of the whole sock's wag (`flutterRad`). The hoop is a rigid ring on top of the post. The view
  (`windsock-view.js`, `pose(yawRad, speedKt, timeS)`) writes the rings into one mesh in place every frame (vertex
  colours for the bands, normals from the neighbouring points, nothing allocated): the cloth is one draw call (it
  was five, a rigid tube per band), beside the hoop, the post and, afloat, the pontoon's deck and two floats. The dock socks (4.18) are the same view at 0.6 of its size.
  Pictures: `node tests/harness/windsock-shots.mjs` (the start's and a dock's sock at 0, 4, 8 and 15 kt, from the
  side and three quarters ahead, desktop and upright phone).
- The level tables (speed bands and their odds), gust, terrain, read-out and windsock constants are in
  `js/features/wind/config.js`.

### 4.13 Aircraft systems: `sim.service('aircraft')`

Provided by `js/features/aircraft/` (may be `null`). It owns `sim.aircraft.payloadKg`,
`fuelKg` and `engine.running`, and through `fit()` the airframe: `emptyMassKg`, `fuelCapacityKg`,
`engine.powerScale`, `liftScale` and `dragScale`, and with them the look (`sim.aircraft.setLook`, 4.5).

**The engine switch** (`engine-switch-model.js` pure, `engine-switch-view.js` the button). A button
as wide as the power lever's box and drawn like it, in the `throttle` HUD slot right under the lever (on a phone held sideways the lever
is shortened by the switch's height, clear of the left slot), and the I key: it reads STOP (red) while the engine
runs and kills it (reason `'pilot'`: no thrust, the propeller winds down; not idle; the power lever goes to idle and
stays there until START, `engine.switchedOff`, 4.5), and START (green) while the pilot
has it off, which starts it at idle (`sim.aircraft.engine.idleStart`, 4.5), on the water or in the air. An engine
stopped for another reason (no fuel, a failure, a mission holding it while people board) shows START dimmed and a press
only says why. A start or a stop with the switch puts up no message: the switch and the HUD's engine box show it. An
engine that stops by itself (no fuel, a failure) gets a red toast ("Engine out: no fuel. Glide to open water and
land", `ENGINE_OUT_TOAST`) and the engine box reads OUT in red. The setting **Engine at start: Off / Running** (store key `set.engineStart`, default Off) decides how a
flight that starts on the water begins: Off kills the engine at every reset on the water (a task start), quietly, and
the task start says "Engine off: press START (or I) to start it". Running is the original game. A rewind brings the
switch back as it was. The test harness pins it to Running (`tests/harness/game.mjs`), so every older test flies as
before; `tests/e2e/engine-switch.test.js` sets Off itself.

```
level()                    -> 'off' | 'real' (the Fuel & weight setting, store key `set.fuel`)
load({ kg, label, fixed }) -> { loadedKg, refusedKg, cargoKg, overweight }. Cargo goes on top of the crew
                              (the default 160 kg); the hold takes at most 600 kg, the rest is refused.
                              Above the maximum take-off mass (2310 kg) the pilot is warned, nothing is blocked.
                              fixed: passengers and the like, never offered to the pilot to leave behind
unload(part)               -> what came off { kg, label, items }. unload() everything; unload(50) 50 kg, last
                              loaded first; unload({ kg, label, leavableOnly }) a part of one kind
payload()                  -> { kg, label, items, crewKg, totalKg, leavableKg, maxCargoKg, massKg,
                              maxTakeoffMassKg, overweight }   (kg and label: the cargo; totalKg: crew + cargo)
fuel()                     -> { kg, capacityKg, enduranceMin, cruiseEnduranceMin, flowKgPerH, state, burning }
                              enduranceMin at the present flow (at least cruise flow); Infinity at Off.
                              state: 'ok' | 'low' | 'critical' | 'empty'
refuel(kg)                 -> kg actually added (no kg: fill up). 0 at Off
setFuel(kg)                -> the fuel aboard afterwards (limited to the tank). Ignored at Off
setCrew(kg)                -> the crew weight afterwards (default 160 kg, pilot and one; work flies the pilot
                              alone, 80 kg). Cargo stays aboard; back to the default at the next reset on the water
fit(spec)                  -> the airframe afterwards. spec: { emptyMassKg, fuelCapacityKg, maxTakeoffMassKg,
                              maxCargoKg, powerScale, liftScale, dragScale, airframe, look }; what is left out (or not a positive
                              number) is the default. airframe: the type the physics flies ('seaeagle'; 4.5 *The
                              airframe*), the Beaver when left out. look: how it is drawn, { model, span, length, paint }, handed to
                              sim.aircraft.setLook (4.5; not part of what fit returns), the default when left out. An upgrade or another aircraft type; the load limits, the
                              overweight warning follow it. Back to the default at the
                              next reset on the water, so whoever fits it does so again after a reset (4.18)
defaultFit()               -> the standard airframe as a spec (a copy)
failEngine({ reason })     -> true when it was running. Never random: only another feature calls it. The reason
                              'shutdown' is an engine stopped on purpose (people on the floats, 4.15): the
                              panel says "Engine OFF, stopped" and no message comes up
restoreEngine()            -> true when running afterwards (a tank run dry stays dry)
startEngine()              -> the pilot's START: starts only an engine the pilot stopped (reason 'pilot'), at idle
                              (sim.aircraft.engine.idleStart); false otherwise. Landing school's Watch calls it
                              before the instructor flies
stopEngine()               -> the pilot's STOP: kills a running engine (reason 'pilot'; not idle: no thrust,
                              the propeller winds down)
engine()                   -> { running, failed, reason }   reason 'fuel' when it ran dry; 'pilot' when the pilot
                              switched it off
startTrouble(kind, roll)   -> true when it started. kind 'rough' | 'leak', roll 0..1 (how long a rough engine runs
                              on, how bad a leak is). False with trouble already, or for a leak at Fuel & weight Off
repair()                   -> true when there was trouble: it is over (a mechanic's work)
setTrouble(record | null)  -> puts back a saved trouble (a journey taken up again)
trouble()                  -> the trouble as plain data { kind, stopAtS, ranS, stopped, factor }, or null
defaults()                 -> { payloadKg, fuelKg } every task starts with
```

**The Fuel & weight setting** (PLAN rule 11), Off by default.
- **Off** is the original game: nothing burns, the fuel stays at 180 kg (`refuel` and `setFuel`
  change nothing), no low-fuel caution, no exhaustion, and no new instruments in the HUD. With
  nothing loaded the feature writes nothing to `sim.aircraft`, so the golden trajectories are
  unchanged.
- **Real**: fuel burns with engine power (24 kg/h at idle to 96 kg/h at full power; a full
  260 kg tank lasts about 3 h 10 in cruise) and its weight goes with it, a low-fuel toast
  ("Low fuel: about 25 min left at cruise", amber) comes at 40 kg, an empty tank stops the engine (reason `'fuel'`;
  refuelling restarts it).
  The left HUD slot shows fuel (kg and endurance), load (payload and all-up mass) and, while
  the engine is out or off, why. (The take-off read-out that stood there went at the owner's
  request, PLAN 35.)
- **Explicit loads count at both levels.** Cargo a mission or the career puts aboard with
  `load()` is aboard and weighs at Off too: carrying it is the job the pilot took on, like an
  engine failure a mission asks for. The fuel is the setting's business: at Off a mission
  cannot change it. A mission that wants to know can ask `level()`. While cargo is aboard
  the HUD shows the load box at either level.
- Switching to Off puts the default fuel back aboard (and restarts an engine that ran dry).

**When the aircraft is reset.** Every reset on the water (`reset` with `airborne: false`)
gives the default aircraft: crew only, 180 kg fuel, engine running, the standard airframe and look. That is every task start
(the core puts the aircraft at home before it calls the task's `start(ctx)`), `ctx.placeOnWater` and
`sim.debug.reset`. So a task sets its own load, fuel, airframe and trouble in its `start(ctx)` (the work game:
`journey.equip()`, `restoreFuel()`, 4.18) and again after every later reset on the water (`reset` with
`airborne: false`); nothing set this way is undone until the next reset.

**Leaving cargo on the water.** Stopped on the water (under 1.5 m/s, throttle below 10%, at
least 2 s on the water) with cargo that is not `fixed`, the action button (owner
`'aircraft'`) offers `UNLOAD 50 KG`; a second press within 4 s (`SURE? LEAVE 50 KG`) leaves
that much (or the rest). A task's own action keeps the button (4.8).

**Trouble** (`trouble-model.js`, pure; `config.js` `TROUBLE`). One trouble at a time; the work game's events start
it (4.18.2) and nothing else does.
- *A rough engine* gives 67 % of its power (`engine.powerScale`) and runs unevenly (`sim.aircraft.engine.roughness`
  1: the note and the tachometer hunt and the picture shakes a little; sound and picture only, 4.5). It clears after
  30 s on the water at idle or stopped. Flown on for 4 to 7 minutes (the roll) it stops, and can be started again
  after the same 30 s on the water.
- *A fuel leak* (Fuel & weight Real only) multiplies the fuel flow by 2 to 4 (the roll) while the engine runs. The
  fuel box turns amber and reads FUEL LEAK. An engine stopped on the water with a leak does not start again until
  `repair()`.
- A toast tells the pilot when a trouble starts. A reset on the water
  ends any trouble; a rewind puts it back as it was. `aircraft:trouble` `{ kind, state }` (state `'start'`,
  `'cleared'`, `'repaired'`) tells other features. There is no take-off estimate any more: `estimateRun` and
  `takeoff-model.js` went with the short lake mission, their only user.

Events: `aircraft:engine` `{ running, failed, reason }` when the engine stops or starts;
`aircraft:fuel-low` `{ kg, cruiseEnduranceMin }` once per low spell; `aircraft:loaded`
`{ kg, label, cargoKg, massKg }`; `aircraft:unloaded` `{ kg, label, items, remainingKg, x, z,
byPilot }`; `aircraft:refuelled` `{ kg, fuelKg }`; `aircraft:trouble` `{ kind, state }`.

### 4.14 Flight log: `sim.service('flightlog')`

Provided by `js/features/flightlog/` (may be `null`). It listens to the core's `takeoff`,
`touchdown`, `crash`, `reset`, `frame`, `task:complete` and `task:fail`; nobody has to feed it.

```
entries(limit)       -> logbook entries, newest first: { type, title, detail, time, data? }
totals()             -> { flights, flightSeconds, hours, distanceKm, landings, averageScore, averageGrade,
                          bestScore, bestGrade, crashes, missionsCompleted, missionsFailed, extra }
                        (averages and bests are null before the first landing; extra: the totals other
                        features added, [{ id, label, value }] with value as text)
addTotal(spec)       -> another feature's own total in the Logbook tab: { id, label, value() }, value() the
                        figure as text now, or null while there is nothing to show (the box is then left
                        out). Returns { remove() }, or null for a bad spec. Adding an id again replaces it
lastLanding()        -> the last landing:graded payload (a copy), or null
record(entry)        -> adds another feature's entry { type, title, detail, time?, data? } (type required;
                        time defaults to now, ms since 1970). Returns the stored entry, or null
saveSummary(saved)   -> a saved logbook (the value of store key `flightlog`, of this device or another) at a
                        glance: { flights, hours, entries, lastAt (the newest entry's time, 0 for none), newer
                        (written by a game with a later logbook format) }. Pure; nothing is loaded (4.27)
trimSave(saved, keep) -> a copy of a saved logbook with only its newest `keep` entries; the totals and the
                        landing grades stay exact (they are kept apart from the entries). Pure (4.27)
```

**Landing grades.** A landing is followed from the `touchdown` until the floats have stayed on
the water for 2 s (settled), the aircraft flew off again for 5 s (a touch-and-go), or it
crashed. Leaving the water for 0.3 s or more counts as a bounce, and a harder second contact
raises the sink rate. Points come off 100 for: sink rate (free to 150 ft/min, all 45 points at
800), a flat or nose-down attitude (free from 2 degrees nose-up, 30 points at -5) or a very high
one (12 points), bank (20), airspeed (15, from 68 kt), sideways drift (15) and bounces (10 each,
at most 30). A crosswind component (from `sim.plane.wind`, so zero with the wind off) widens what
bank and drift are allowed. A crash is an F with score 0. Letters: A from 90, B 75, C 60, D 40.
The feedback is one line about the costliest fault: what happened and what to do
("Firm: 520 ft/min. Hold the nose up and let it settle."). Every constant is in
`js/features/flightlog/config.js`.

The grade shows as a toast for 4.5 s ("Good landing · B 82 · Firm: 380 ft/min.": the title, the grade and score, and
`note`, what happened without the advice; the logbook keeps the whole `feedback`), except in Landing school's two lessons, which
put it in their own result (`QUIET_TASK_IDS`; it is logged there too), and after a crash, which the crash
screen's debrief explains (4.17). `landing:graded` carries the facts
(`sinkFpm`, `pitchDeg`, `bankDeg`, `speedKt`, `groundSpeedKt`, `driftKt`, `crosswindKt`,
`bounces`, `crashed`, `crashReason`, `touchAndGo`, `x`, `z`, `time`) plus `score`, `grade`,
`title`, `feedback`, `deductions: [{ factor, points }]`, `taskId` and `at` (ms since 1970).

**The logbook.** A flight runs from the `takeoff` (or an airborne reset) to its landing, crash
or the next reset (logged then only when it lasted 30 s). Its entry carries duration, distance
over the ground, highest altitude and the landing grade. Touch-and-goes, crashes on the water
and lesson results (`task:complete` / `task:fail`; failures of the test flight are left out, the
crash is already logged) get entries of their own. The newest 200 entries are kept; the totals
are kept separately and stay exact. Saved under store key `flightlog` as
`{ v: 1, totals, entries }` after every change; missing or damaged fields read as empty.
The Logbook tab (menu section `logbook`) shows the totals and the newest 60 entries; an entry of
any type shows its title, time and detail. Totals of other features (`addTotal`, `extra-totals-model.js`)
follow the flight totals in the same row. The feature that owns such a figure keeps and saves it; the
flight log only reads it when the tab is drawn, so nothing is counted twice (the work game adds Jobs,
Earned and Cabins, 4.18). `flightlog:entry` (the entry) is emitted for every
new entry.

### 4.15 People and places of the jobs: `sim.service('missions')`

Provided by `js/features/missions/` (may be `null`). The feature registers no task. It has the people and the
scenery of the work game's jobs and events (PLAN 1.5): survivors adrift in a skiff or waiting on a dock, the
mechanic who comes on foot or in a motor launch, the sights of a scenic tour and how smooth a flight feels to a
passenger. Its one client is the work game (4.18), through the service and never through an import. The missions
the game once had (Scenic flight, Search and rescue, Dead stick, Short lake) are gone; what they left is here.

- **Folders.** `rescue/` the people, the skiff, the line and the decks; `passengers/` the passengers of a work
  job, who walk on and off at the docks; `cargo/` the dock hands and the load they carry; `mechanic/` the mechanic,
  his kit and his launch; `scenic/` the sights and the comfort; `shared/` geometry, terrain probes, names, the engine hold, the
  mooring and the line from the dock (`dock-hold.js`, `draw-in-model.js`, `dock-line-view.js`), the "stopped there" rule, the air at a place; `skills/` the service (`skills-service.js`, wiring) and its pure rules
  (`skills-model.js`, `smoothness-model.js`). Every tunable is in `config.js`. Pure `*-model.js` files are
  unit-tested with made-up terrain (`tests/unit/helpers/fake-terrain.js`) and with the real terrain.
- **Difficulty** (PLAN rule 11): nothing here sets Wind, Waves or Fuel & weight. How often the events come is the
  work game's Events setting (4.18.3).
- `index.js` hands a painted stand-in to `sim.world.warmUp`, so the shader of the people and the boats compiles
  while the game loads.

```
smoothness(startScore) -> a passenger who feels the flying: { feel(plane, dt), land(landingScore) -> points lost,
                          score(), report() -> { score, mood, hint } }. The comfort model (scenic/comfort-model.js)
                          started from any score, so a flight resumed after a reload carries on
planSights(from, to, rand) -> 2 or 3 named sights near the route, in the order a flight passes them:
                          [{ kind, name, x, y, z }]. The sight finder (scenic/sights-model.js: a summit, a narrow
                          fjord, a small island, a sea cliff; landmarks of the landmarks service when it is there)
                          searches round the route's middle and drops sights within 700 m of either end; plain
                          viewpoints beside the route where the terrain offers too few. Never empty
sightSeen(sight, pos)  -> the sight is shown: within 520 m, no more than 280 m above it
planPickup(near, rand) -> somebody adrift near a point, with room to land beside them (rescue/search-model.js,
                          1.5 km round, then 3 km): { x, z, landing: { x, z, heading } }, or null
atPickup(plane, spot)  -> at rest on the water within 60 m (shared/stop-model.js)
showSurvivors({ count, seed: { x, z }, at }) -> the survivors of a rescue run in the world. at: { kind: 'boat',
                          x, z } (adrift in a skiff, one holding a hand flare), { kind: 'deck', deck } (waiting
                          on a dock) or null (already in the cabin). -> { update(timeS), where(), board(),
                          boarding(), stage(), aboard(), landing(), alongside(), line(), land(dock), ashore(),
                          dispose() }.
                          board(): the aircraft has stopped for them; boarding() while they come (false again
                          should the aircraft drift out of reach: board() once more); stage(): 'coming' |
                          'tooFast' | 'line' | 'climbing'; aboard(): they are in. land(dock): they get out at
                          that dock as soon as a float lies within a step of its deck; landing(): how a float
                          lies to the deck ({ ok, gapM }, or null); ashore(): they all stand on it
showPassengers({ count, seed: { x, z }, at }) -> the passengers of a work job in the world. at: the dock they are
                          picked up at (as land() takes one; they come down to it from the shore and wait on it),
                          or null (already in the cabin). -> { update(timeS), board(), boarding(), aboard(),
                          land(dock), landing(), alongside(), line(), ashore(), gone(), engineStopped(), moored(),
                          dispose() }. board(): the aircraft has stopped for them; boarding() while they come
                          (false again should it drift out of reach: board() once more); aboard(): the last is in. land(dock): they get out there as soon as a float
                          lies within a step of its deck; landing(): { ok, gapM } or null; alongside(): a float
                          lies against the deck now (held there; it may ride a little off it); ashore(): all stand on
                          the deck; gone(): all have walked off up it out of the picture
showMechanic({ dock }) -> the mechanic who mends a fuel leak. dock: the deck he walks down, or left out: he comes
                          over open water in his launch. -> { update(timeS), job(), cameFrom(), marker(),
                          landing(), alongside(), line(), repaired(), fuelled(), done(), gone(), dispose() }. job(): 'coming' |
                          'waiting' | 'boarding' | 'working' | 'refuel' | 'leaving' | 'stuck' | 'done'; marker():
                          the launch while it is far off ({ x, z }), else null
showCargo({ dock, count, kinds, mode }) -> a job's load on a dock and the four dock hands who carry it. count: 3 to
                          10 pieces; kinds: the kinds of piece in turn ('crate', 'carton', 'sack', 'keg', 'bottle',
                          'case', 'cooler', 'bundle'); mode: 'load' (stacked on the dock) or 'unload' (in the
                          cabin). -> { update(timeS), start(), moved(), toGo(), done(), clear(), stuck(),
                          alongside(), landing(), line(), dispose() }. start(): they may begin (whenever a float lies
                          against the deck); moved(): pieces in the cabin (load) or on the stack (unload); done():
                          the last one is there; clear(): done and nobody on the float; stuck(): the float hand
                          waits out on the float for the deck; landing(): as showSurvivors'
```
A dock is given as the work game records it: `{ shape: 'cabin', dockX, dockZ, waterAngle, deckY, dockLengthM,
dockWalk, deckFloats }` (4.7),
`{ shape: 'home', x, z, heading }` or `{ shape: 'pier', x, z, facing }` (an outpost pier of `sim.world.addDock`);
`rescue/deck-model.js` `deckOf` turns each into a deck people walk (rects, clutter, where they wait and stand; the
numbers are the core's, `js/core/dock-model.js`, checked in the unit tests). The aircraft's engine is stopped while
people are on or about its floats (`shared/engine.js` `createEngineHold`). While people or freight go between a float
and a dock the aircraft is held there (`shared/mooring.js` `createMooring`: `sim.aircraft.moor`, 4.5, made fast where
it lies with the float against the deck, taken up over 1.2 s; the core lets it go when the pilot opens the throttle,
and it is made fast again once the throttle is back at idle with the float still against the deck; each view's
`moored()` says when it is wanted: the survivors and passengers at a dock, the dock hands, the mechanic at a dock
(`mechanicWantsMooring`: from the moment a float lies against the deck for him until he is back on it); not a
skiff). The skills and cargo services set it every frame and let it go on dispose (`shared/dock-hold.js`
`createDockHold`: the engine hold, the mooring, the line from the dock and its rope, one per scene).

Skipping the wait: the scenes of people and freight can be played to their end at once (the work game's Complete
note, 4.18). `showPassengers` and `showSurvivors` also give `transfer()` ('in' while they board from a dock with a
float alongside, 'out' while they get out at one, else null), `moved()` (how many are in, or out) and `complete()`;
`showCargo` and `showMechanic` give `atWork()` (hands carrying with a float alongside; the mechanic past waiting,
or on a dock with a float alongside) and `complete()`. complete() steps the scene's pure model with the aircraft
frozen where it lies until the model says it is over (`finishPassengers`, `finishTransfer`, `finishCrew`,
`finishMechanic`, on `playToEnd` of `shared/finish-model.js`, `FINISH` in `config.js`), then draws once: the same
end as the animation, since it is the same model (`tests/unit/missions-finish.test.js`).

**A line from the dock** (`shared/draw-in-model.js`, pure; PLAN row 49). Whoever waits on a deck for a float (the
mechanic, passengers boarding or getting out, the dock hands, survivors; each view's `waitsForFloat()`) throws a line
when the aircraft has come to rest a few metres off and the pilot cannot bring it in (`shared/engine.js`
`pilotCannotTaxi`: the engine off and held stopped for the work, a fuel leak that keeps it from starting on the
water, a rough engine resting). `decideLine`: nothing within a step of the deck (`STEP_REACH_M`, 1.2 m: alongside by
the one rule every party shares, `people-model.js` `comeAlongside` / `canGetOut`), `drawing` up to `REACH_M` (6 m,
from the float's middle line to the deck's edge, `pier-model.js` `nearestGap`) with the aircraft slower than
`BERTH_PLANE_MAX_MS`, `tooFar` past it. `drawInTarget` moves the aircraft straight in, keeping its heading, until the
nearest float lies `TO_GAP_M` (0.65 m) off the edge: no spot of either float comes nearer the boards. That is made
fast as `sim.aircraft.moor` with `pullMs` 0.65 (4.5; about 0.4 m/s against the water's drag on the floats), in
place of the plain line the mooring made where the aircraft lay (`createMooring` `set(wanted, timeS, drawTo)`), never
over somebody else's. `lineForParty` writes `party.line` (`'none' | 'coming' | 'drawing' | 'tooFar'`), `lineTo` and
where the line is made fast on the deck (`lineAt`, once). Somebody on the deck throws it, from their hand: the
mechanic once he has walked to the edge (`coming` until then: `mechanicLineReady`); passengers coming down from the
cabin once the first of them stands on the deck (`people-model.js` `lineThrower`); getting out at a deck only one
already up on it (nobody there, no line: with a leak REPAIR brings the mechanic, who throws one). Pictures:
`node tests/harness/dock-line-shots.mjs` (the mechanic and passengers, phone and desktop; `--label before` on older
code). `shared/dock-line-view.js` draws the rope (orange,
from the hand or the deck's edge to the float's cleat, thrown over 0.9 s). The service's `line()` gives the state;
the work game says it (4.18.3; `career/float-words-model.js`). The pilot opening the throttle lets it go as before.

**Survivors** (`rescue/`). They signal with both arms while the aircraft is far off and wave once it has come for
them. From a skiff they sit down, row over, get a line onto the float, haul the skiff alongside, step across one
by one and climb in at the cabin door; the last one casts the skiff off. From a dock they wait until a float lies
against the deck, step down onto it one after the other and climb in. At the drop-off dock they climb down out of
the door onto the float, step up onto the deck where the aircraft lies, walk the deck and stand there, waving.
- **The people**, in four layers, the first three pure:
  - *The body* (`body-model.js`): a person 1.76 m tall, seven and a half heads, as lengths between joints; a
    two-bone leg that is told where its ankle should be (`legToAnkle`, and back: `ankleOfLeg`).
  - *The pose* (`pose-model.js`): 24 numbers (the hips' height, the body's pitch and roll, spine, neck, and for
    each arm and leg its joint angles). Every pose is a function of time or of the way covered: `writeIdle`
    (breathing, a shift of weight), `writeWave` (one arm, or both for hailing from afar: nobody jumps),
    `writeWalk(strides, narrow)` (the feet are put on the ground by the leg solver and stay where they were
    put while the body passes over them: the gait's phase is the distance walked divided by the stride
    (`strideLength`), shorter on a float; arms against legs, the chest turning, the hips bobbing), `writeSit`,
    `writeRow`, the mechanic's `writeWork` and `writePour`, and the *moves* that take a moment (`MOVES`: `climbIn`
    at the cabin door 2.8 s (played backward to come down), `stepAcross` a gap 2 s, `sitDown`, `standUp`), each a
    keyframe track with the share of the way and of the height covered. `mixPose` blends two poses. Nobody swims
    or wades: everybody comes by boat or over a deck.
  - *The journey* (`journey-model.js`): a person is a place (in the world, or on a *frame*: the aircraft's float
    decks, the skiff's or the launch's floor, a dock's deck, each of which may move), a heading, a speed and a list
    of *stages*: `hold` (stand, wave, sit, row, work), `pursue` (make for a point that may move, walking at 1.3 m/s,
    turning before going, keeping 1.5 m behind whoever is ahead), `path` (walk a line of corners on a frame, the
    corners cut), `act` (a move from where the person is to a place on a frame; both ends may be moving), `run`,
    `again` and `gone`. Speeds change at 1.6 m/s2, headings at a limited rate, and every change of pose
    cross-fades over 0.35 s: no stage moves anybody except over the ground between.
  - *The party* (`people-model.js`): the phases `wait`, `board`, `aboard`, `ashore`, `thanks` (and `work`, the
    mechanic's), and the journeys. `board()` of the service starts `board`. From the skiff (`skiff-model.js`,
    pure): they sit down, the first takes the oars and rows over (the bow turning as a rowed boat's does; the oars
    are two small meshes that follow the stroke), a line is made fast to the float, the skiff is hauled in and
    held alongside, and each stands up, steps across and climbs in; the last one out casts the skiff off. From a
    deck: each waits until a float lies within a step, steps down onto it and climbs in. One person is on a
    float at a time.
  - *The skiff and its line* (`skiff-model.js`, `line-model.js`, `craft-motion-model.js`, pure; drawn by
    `line-view.js`). An aircraft at rest with its engine stopped weathervanes and sails downwind, tail first: 0.45
    m/s in 8 kt, 0.7 in 10, 1.5 in 15, up to 3 m/s in 22 kt gusting 29 (measured). No rowed boat lies still
    against that float, so the skiff never tries to (it used to chase its place at a capped 0.45 m/s to within 5
    cm, and from 8 kt of wind never got there: the owner's "they keep swimming the boat"). The modes: `adrift`
    (drifting with the wind), `ready` (sitting down), `rowing`, `line`, `alongside`, `left`.
    - *Rowing.* The party sees how the aircraft moves from where its frame was a step ago (`trackMotion`: drift
      and turn, so `pointVelocity` gives the speed of any point of it). They row for where their goal on the
      aircraft will be by the time they get there (`leadGoal`, at most 6 s ahead): the place alongside the float,
      or first a point 5.4 m out abeam when they come up from ahead or astern. An easy 1.25 m/s to an aircraft
      that lies still, harder the faster it goes, up to 2.3 m/s (`rowPace`); the wind carries the skiff at 5 % of
      its speed (`SKIFF_LEEWAY`; the wind at the party). The oars
      rest while the aircraft goes 4 m/s or more (`SKIFF_CHASE_MAX_MS`: it is taxiing, not drifting).
    - *The line* (`canMakeFast`): thrown when the bow is within 8 m of the cleat (the fore or the aft one of the
      float, `js/core/aircraft-model.js`: whichever the bow will lie by), the skiff at least 1.3 m outboard of the
      float, and the float going by at no more than 3 m/s against the skiff (a drift they share does not count; an
      aircraft taxiing past does). It is 0.9 s in the air (drawn on an arc), then the skiff is hauled in
      (`haulIn`): at 0.9 m/s toward its place *against the float*, on top of the float's own speed over the
      ground, which a taut line gives the skiff at up to 3 m/s2. That is why it arrives in any wind: nothing is
      chased over the ground. The line is as long as the gap plus 0.35 m of slack when thrown, only ever taken in,
      and never lets the bow further from the cleat than it is long (`holdTether`).
    - *Alongside* (`holdAlongside`): in its place and parallel, the skiff is where the aircraft has it, every
      step: it turns and drifts with the aircraft, on a short painter, and the people step across onto a float
      that does not move under them (no speed limit on the aircraft then).
    - *Cast off* (`castOff`): the last one out of the skiff lets the line go; the skiff goes on as it went with the
      aircraft plus a shove of 0.7 m/s away from the float, loses that way over 2.5 s and is left to the wind.
    - The boat follows the aircraft, never the other way round: none of this touches the flight physics.
    - `boardingStage(party)` (`BOARDING`: `coming`, `tooFast`, `line`, `climbing`) is `stage()` of the service:
      what the work game's words to the pilot go by.
  - *The skiff is solid* (`skiff-contact-model.js`, pure; `sim.world.addSolid`, 4.7). Two halves of one contact:
    - *The skiff's side*, in the party's step (`bumpSkiff`): the skiff is a rounded bar (4.5 m by 1.5 m), the
      aircraft its two floats, the two spreader bars between them and its nose (the propeller's disc), all while
      the floats are in the water. A part that is in the hull shoves the skiff out along the way out of the
      contact (it is a few hundred kilograms against two tonnes: it is the skiff that goes), gives it at least the
      float's speed that way and a fifth more, turns it when the push is off its middle, and sets it rocking (a
      damped roll the view adds to the swell's). A shoved skiff coasts on and loses its way over 2.5 s; adrift,
      its drift goes on from where it was shoved to (`pushX`, `pushZ`). So a float never passes through
      it at a taxi or a drift, and a skiff taxied into head on is pushed ahead of the propeller.
    - *The aircraft's side* is the docks' path: the hull is two boxes of `addSolid`, registered on the skiff's
      object, `soft` 0.1 (the aircraft is checked a little and no more), with the skiff's own speed
      (`setVelocity`). A float that closes on the skiff faster than 3.2 m/s (the docks' limit; a take-off run or
      a landing roll through it) is a crash, "Struck the survivors' boat": what a pilot would face, a float torn
      open on a boat with people in it. `bumpSkiff` leaves such a touch alone (`TOUCH.STRIKE`), so the skiff is
      there for the core to hit.
    - Made fast (`skiff.line`), the line has the skiff: the solid is switched off (`enable(false)`) and nothing
      is shoved, so the tether and the contact never fight. Cast off, it is solid again.
  - *The engine.* The idling propeller pushes the aircraft along at about 1 m/s, so nothing could be boarded:
    while `people-model.js` `wantsEngineStopped` (boarding, getting out at a dock, the mechanic at work) the
    engine is stopped and given back after (`shared/engine.js` `createEngineHold`, reason `'shutdown'`, which the
    aircraft feature shows as "Engine OFF, stopped" with no message, not as a failure). A skiff's crew rows after one slower than 4 m/s and steps across once the skiff is
    held alongside; they step ashore from one slower than 0.6 m/s. The hold also keeps
    the power lever at idle (`sim.aircraft.engine.idleHold`, 4.5): pushing it says "Engine stopped while people
    board: power stays at idle", and the engine starts again at idle, not at the power the lever was left at.
  - *The figure* (`figure-view.js`): thirteen smooth lofted meshes (`paint-view.js` `loft`: rings of an ellipse
    with vertex colours and soft shading) on joint groups: pelvis, chest with the fitted orange life jacket
    (collar, straps, reflective tape), head (face with eyes and brows, hair or hat), two arms of upper arm and
    forearm with hand, two legs of thigh, shin and foot. All of them, and the skiff (`skiff-view.js`), share one
    vertex-coloured material and cast shadows on High. Looks (`look-model.js`, pure): skin, hair colour and style
    (short, long, bun, ponytail, curly, beanie, cap), shirt with long or short sleeves, trousers or shorts,
    boots, height and build, drawn so that no two of a party look alike. `crowd-view.js` only copies each
    person's place, heading and pose onto its figure (drawn within 1.6 km of the aircraft); `party-view.js` gives
    the model the waves and the aircraft and puts up the skiff and the hand flare with its smoke
    (which burns while they wait). An update allocates nothing.
- **Decks** (`deck-model.js`, `pier-model.js`, pure). `landingPlan` searches both floats from end to end for a
  place within a step (1.2 m from a float's middle line to the deck's edge) of the deck and says how far off the
  nearest is, which the work game tells the pilot ("Lay a float against the dock: 4 m to go"). People get out by
  whichever float lies against the deck: down out of the door onto the float (the door climb backward), along the
  float to where the deck is nearest, a long step up onto the deck (`stepOntoDeck`) and along it (`deckWalk`) each
  to a place of their own, where they turn to the aircraft and wave. Should the aircraft drift off with somebody on
  the float for 4 s, they go back up into the cabin and the engine is given back. Nobody is left out on a float.
  A cabin dock's deck (`cabinDeck`) is read from the record's walk (`dockWalk`, 4.7) whatever its layout: the head
  (every layout has the same one, so its clutter, the crates, the drum, the lamp and the windsock corner, is the
  same), a rectangle for each leg of the pier, `entry` where the walk comes onto the head, and the `lane` people
  walk up and down the pier: each leg of the walk at the pier's height `LANE_OFF_M` (0.35 m) off its line, away
  from the edge the props stand on (on an L's run out to the head toward the dock line, clear of the windsock
  corner), across a landing along its middle, round the L's corners; `laneY` its height. A floating head (`floats`)
  has the head alone as its deck, riding the waves as drawn (`bobScale` 0.85, as the home pontoon), and its `ramp`
  ({ x, footZ: where it rests on the head, the middle of its landing plate; topZ, topY: its hinge at the pier });
  its lane runs from the ramp's top along the middle of the pier's landing (clear of its lamp and bollard), then
  the lane. `deckWalk` between the head and a place up the walk follows the lane (`laneNearest`, `laneCorners`),
  round what stands on the head (`clearWalk`), so no corner is cut over the water.

**Passengers** (`passengers/`, PLAN row 43). The people of a passenger flight or a scenic tour, not people in
trouble: calm (they stand about, nobody waves or hails), no life jackets, about half with a backpack
(`looks-model.js` over the rescue crowd's looks; `figure-view.js` draws the jacket only when `look.jacket !== false`
and a pack when `look.bag === 'backpack'`). The party, the float one at a time, getting out, the engine hold and the
drift-off rule are the survivors' (`people-model.js`, which takes the passengers' journeys through
`startBoarding(party, journeyOf)` / `startAshore(..., journeyOf)` and gives `stepOffFloat` and `comeAlongside`);
`passengers-model.js` (pure) has their own journeys, `route-model.js` (pure) the ways on the docks, and
`passengers-view.js` draws them through `rescue/crowd-view.js`.
- *Coming down.* One after the other 1.4 s apart, from where the dock leaves the picture: on a cabin dock from up to
  7 m up its walk (2 m short of the foot of the steps on a short one), along the deck's `lane` whatever the layout:
  down a straight jetty or stone quay, round the corners of an L-shaped pier and onto the head at its end, or along
  the pier to a floating head's ramp and down the ramp onto the head (the frames `pier` at the pier's height and
  `ramp` from the riding head up to the hinge: the feet follow the ramp as it tilts with the waves, down its middle
  between the rails; a way that would begin or end less than `FADE_M` up the pier begins or ends at the ramp's top,
  so nobody fades across the hinge); at home 9 m along the pier and down the gangway (`HOME_SHORE`: its line, length
  and the pier's height are the core's `defaultDockConfig().home`, checked in the unit tests; the feet follow the
  ramp's slope, down its middle between the rails). Each fades in over the first 1.8 m (`FADE_M`) and walks to a place of its own
  (`waitSpot`: on the cabin dock's head along its middle, clear of the crates, the drum, the lamp and the windsock;
  on the pontoon in two lines, each filled from its far end so nobody walks past somebody standing). The corners of
  every walk go round people standing and the clutter (`clearWalk`).
- *Boarding.* `board()` once the aircraft has stopped within reach. As soon as a float lies against the deck the
  engine is stopped (while they still come down, so the aircraft stays where they can reach it) and stays stopped
  until the last is in (passengers-model.js `wantsEngineStopped`), and the aircraft is held to the dock meanwhile
  (`wantsMooring`, `shared/mooring.js`). They go in single file (`file-model.js`, pure): the order is set once, those
  standing ready nearest the edge first, then the rest as they come down (`member.order`); each walks to the edge
  where the float lies a step behind the one before (`fileAhead`: the nearest person in front of a walker, in the
  cone of the way they face or close by on the side they head to, of those who go before them), steps down onto the
  float as soon as the one before has gone on along it (or is climbing in right there), walks the float behind them
  and climbs in (2.3 s, `PASSENGERS.CLIMB_S`) as soon as the one before is far enough through the door
  (`doorFree`). Nobody passes anybody: four are in about 13 s after the float is against the deck. A float that
  drifts out of reach leaves the one at the edge standing there (they let the float go and wait for it, `again`);
  should the aircraft drift off altogether (85 m, nobody on it) they go back to their places and wait to be asked
  again, in the same order.
- *Getting out.* `land(dock)`: in the same single file: out of the door as soon as the one before is out of its way
  (`mayComeOut`: climbed out and a metre along the float, or stepping up, or ashore), along the float behind whoever
  is in front, a step up onto the deck (`stepFrom`, 1.5 s) once nobody stands where they would land (`deckSpotClear`),
  then off up the dock toward the shore the way they came (`wayAshore`: round the head's clutter to where the lane
  meets it, up the lane; from a float laid against the pier itself, onto the lane beside them and up it), fading out
  over the last 1.8 m. Four are on the deck about 12 s after UNLOAD. Should the aircraft drift off with somebody out
  on the float (the pilot motored off: the line holds it otherwise), everybody out there goes back in, and back
  alongside they come out again in the same order: whoever came out first comes out first again.
- *Every layout* is checked in `tests/unit/missions-dock-layouts.test.js` on real sites of the world (jetties, L-piers,
  quays, pontoons, lighthouse stations), every step of everybody against the dock as the core lays it out
  (`layoutCabinDock`): feet on its boards or its ramp at their height (also with the pontoon lifted by a swell), never
  over the water, clear of its posts, rails, props, crates, lamp and windsock, the dock hands clear of the pallet;
  passengers boarding and getting out a step apart (0.7 m on a float, 0.6 m on the dock as one walks past another
  waiting) and in their order, the dock hands 0.55 m apart at the closest;
  and the traffic's taxi in to the berth and its mooring there clear of the dock. Pictures:
  `node tests/harness/layout-walk-shots.mjs`.
- *Fading.* `crowd-view.js` honours `member.opacity`: a figure that is neither fully there nor gone gets its own
  transparent copy of the paint (made once, on the first fade) and casts no shadow while it fades; a solid figure
  shares the one material as before.

**The dock hands** (`cargo/`, PLAN row 45). A party of four (the people's layers above, in work clothes and life
jackets) on journeys of their own (`crew-model.js`, pure), a chain as it is done at a floatplane dock: the *stack
hand* lifts the top piece off the pallet and turns with it to the *middle hand*, who hands it on to the *edge hand*
at the edge of the deck where the float lies, who hands it down to the *float hand*, who has stepped down onto the
float (a long step, 1.5 s) and puts it in at the cabin door. The chain meets the float at the spot nearest the door
across which a piece can be handed (within `CREW.HAND_ACROSS_M`, 1.1 m from the deck's edge to the float's middle;
`landingPlan`'s `easyGapM`), not only where the float lies nearest the deck: an aircraft lying a few degrees off the
pontoon would otherwise have the float hand carry every piece metres along the float (and he does walk along it when
the deck lies against the float only away from the door). Every hand holds one piece at most and takes the next as soon as his hands are free, so up to four
pieces are on their way at once; pieces keep their order (top of the stack first; unloading, the bottom layer is set
down first). Unloading is the same backwards. Where the hands stand (`chain-model.js`, pure): along the way across
the deck from the pallet's front to the edge spot, the middle hand a pass (1.4 m) from the pallet; where the way is
longer than two passes the stack hand and the middle hand each carry a piece half the rest of the way and walk back
(at the home pontoon a few steps; along the outpost pier's aisle further). They come to their places in turn, the
farthest along the way first (float, edge, middle, stack), walk round a hand standing in their way (`walkRound`, a
corner on the boards 0.78 m off him) and give way to one who goes before them (`handAhead`); when the last piece is
where it goes they walk to their idle places, a hand whose place is where the float hand steps up first stepping
aside along the way. About 3.3 s a piece at a cabin dock, 4 s at the home pontoon (8 pieces in 23 to 28 s, the work
done in 35 to 45 s from the float against the deck); the outpost pier, with its long aisle, about 8 s. They work only
while a float lies against the deck; the engine is held stopped while they do and while the float hand is on the
float, and the aircraft is held to the dock (`crewWantsMooring`, `shared/mooring.js`); with the aircraft drifted off
for 4 s (the pilot motored off) he waits there and the engine is given back, and once the float is back against the
deck the work goes on.
- *The carry pose* (`carry-pose-model.js`, pure): three arm shapes over any pose, the carry (hands at the waist, a
  piece's width apart), the reach (up and out, to the door sill or to the other's hands) and the low reach of the
  lift, which with the hips dropped, knees apart and the back bent brings the hands to a piece on the pallet
  (`liftDepthFor`: how deep for a height, by bisection over the forward kinematics `handsOf`, the figure view's
  joint chain).
- *The stack* (`stack-model.js`, pure): the kinds of piece (sizes in m; each fits a cabin door), one row on a 13 cm
  pallet with layers on top, the pallet's place on each kind of deck (clear of the clutter, the walk, the places
  survivors wait and the edge a float comes to; on a cabin dock whose walk comes onto the head at its end, an
  L-shaped pier, on the head's other half, `cabinEnd`) and where the four hands idle (each toward his part of the
  chain). The crew's deck has the pallet as
  clutter (`palletClutter`), so a hand's walk between the head and the pier goes round it.
- *Drawn* by `cargo-view.js`: the figures (`crowd-view.js`), one plain mesh per piece sharing one geometry per kind
  (`piece-view.js`: the crate with its battens, the carton with its tape, the sack, the keg and the gas bottle, the
  case, the cooler, the timber bundle; about 40 to 200 triangles each, the people's vertex-coloured material), the
  pallet; the pieces are placed where the model has them (in the hands, sliding off the stack, through the door).

**The mechanic** (`mechanic/`). A party of one on journeys of his own (`mechanic-model.js`, pure).
- *At a dock* he walks down the deck with a fuel can, steps onto the float that lies against it, goes forward to
  the engine, opens the cowling (1.4 s), works (9 s, the pose `writeWork`), closes it, goes aft to the filler, pours
  his can into the tank (6 s, `writePour`) and steps back onto the deck. A float is close enough for him by the
  passengers' rule (alongside, `canGetOut`); the aircraft is moored while a float lies against the deck for him and
  while he is on it (`mechanicWantsMooring`). Lying a few metres off with the engine dead he goes down to the edge
  (`atEdge`), throws a line and waits there while it draws the aircraft in (*A line from the dock*, above); drawn
  off again before he steps across, he waits where he stands.
- *On open water* he comes in a motor launch (`launch-model.js`, pure). It appears 450 m off on the side with the
  most clear water, runs in on the plane at 14 m/s for where the aircraft will be, comes off the plane 45 m short
  and idles up abeam of a float until a line gets across; from there the survivors' line model holds it
  (`rescue/line-model.js`). He steps across, does the same work, steps back, sits down at the wheel, casts off and
  planes away; the launch is gone 520 m off.
- *Drawn* by `mechanic-view.js`: the man (`crowd-view.js`), the can and the spanner and the cowling panel
  (`kit-view.js`), the launch (`launch-view.js`: the hull of `launch-hull-view.js` with the outboard of
  `outboard-view.js`, the bow up on the plane, a V wake of two foam ribbons, the propeller's white water, a bow
  wave, and foam and spray through `sim.world.boatFoam` / `boatSpray`, 4.7) and its line. The launch's motor is
  heard through `sim.ui.motorSound` (4.8).
- *The cowling panel* is drawn only while it is open: the dark engine bay with three cylinder heads laid just
  outside the aircraft's own cowling, and the panel swung up about its hinge. The panel has the cowling's paint on
  both faces (the `nose` colour of `sim.aircraft.look()`, 4.5, with the gloss of the aircraft's paint) and the
  model's proportions (`fitToLook`), so it is right in every paint scheme. It is cut for the Beaver's nose: on
  another model (the Sea Eagle, whose engines are under the wing above the float) nothing is opened, and the
  mechanic works at `ENGINE_Z_M` with his spanner.
- *The aircraft flown* (`shared/craft-config.js`, pure). `RESCUE` (config.js) has the numbers of the Beaver: where
  the floats are, the door, the cleats, the engine and the filler. `craftConfig(sim.aircraft.shape())` gives the
  same object for the Beaver and, for another airframe, a frozen copy with that airframe's `people` numbers in
  their place (and the skiff's and the launch's places alongside moved out by the wider float). Every scene's view
  takes it once when it is made (`cfg: craftConfigOf(sim)`) and the models read `party.cfg`, never `RESCUE`, for
  anything about the aircraft. `tests/unit/missions-dock-layouts.test.js` walks the passengers and the dock hands
  on every kind of dock with each type lying at it.

Tests: `tests/unit/missions-skills.test.js` (the service's rules), `missions-scenic.test.js`, `missions-shared.test.js`,
`missions-rescue.test.js` (somebody adrift), `missions-rescue-party.test.js` (looks, where they wait, the decks, the
landing plan and the walk), `missions-rescue-pose.test.js` (proportions, the leg solver, every pose and move),
`missions-rescue-people.test.js` (the journeys: nobody faster than a person walks or steps, no jump between two
steps, the planted foot does not slide, boarding from the skiff and from a dock, getting out where the aircraft
lies), `missions-rescue-line.test.js` (the line, the skiff shoved by a float and never passed through) and
`missions-mechanic.test.js` (the mechanic's journeys and his launch), `missions-draw-in.test.js` (the line from
the dock: when it is thrown, where it draws the aircraft, the mechanic drawing it in from 1 to 6 m off and mending,
too far for it, and one rule for close enough for the mechanic and the passengers), `missions-passengers.test.js` (the ways on
the docks against the core's numbers, the looks, coming down and the gangway's slope, boarding at a cabin dock and
at home, eight in a queue, waiting for a float, the engine stopped from the moment the aircraft lies against the
deck, drifting off, getting out and fading) and `missions-cargo.test.js` (the carry pose, the stack on each deck,
loading and unloading at a cabin dock, the pontoon and a pier, feet on the boards, a piece at the hands, the engine
hold). In the browser the work game's tests fly
them: `tests/e2e/career-events.test.js` (4.18.3). For looking at: `node tests/harness/figure-lab.mjs` renders the
figures and every pose and move on a bench page (`tests/harness/lab/`) into `tests/artifacts/figure-lab/`.

### 4.16 Living world: `sim.service('wildlife')`

Provided by `js/features/wildlife/` (may be `null` if that feature failed to load). Fishing boats
and ferries with wakes, whales, and birds around the aircraft.

```
enabled()                    -> true while the setting Traffic & wildlife is On (store key `set.wildlife`)
vessels()                    -> [{ id, kind: 'boat' | 'ferry', x, z, headingDeg, speedMps, lengthM, givingWay }]
whales()                     -> [{ id, kind: 'whale', species: 'humpback' | 'orca', x, z, count, surfaced }]
birds()                      -> [{ id, kind: 'birds', species: 'gull' | 'eagle', x, y, z, count }]
nearest(kind, pos, maxM)     -> the nearest 'boat' | 'ferry' | 'vessel' | 'whale' | 'birds' to { x, z }
                                (its description plus distanceM), or null
counts()                     -> { boats, ferries, whales (groups), flocks, birds }
kinds                        -> what spawn() takes: 'boat', 'ferry', 'humpback', 'orcas', 'gulls', 'eagle'
spawn(kind, options)         -> id or null: places one thing by hand (tests, screenshots, missions)
                                boat { x, z, headingDeg, to: { x, z }, speedMps, variant, gulls }   drifts unless `to`
                                ferry { x, z, to }   humpback / orcas { x, z, radiusM, count, surfaced }
                                gulls { x, z, count, floorM }   eagle { x, z, floorM }
remove(id)  clearSpawned()   take hand-placed things away again
```
- **Setting** Traffic & wildlife: Off / On, default On (PLAN rule 11: it is scenery; the only
  difficulty is not to hit it). Off removes everything at once, hand-placed things too.
- **Where things are**: the world is cut into 2 km cells. What a cell holds (boats with a route
  along the shore or drifting over a fishing spot, a ferry crossing, a whale group, gull flocks,
  an eagle) depends only on the cell and a fixed seed, so a bay has the same traffic when the
  pilot comes back. Cells are planned one stage per 50 ms as the aircraft approaches
  (`spawn-model.js`, `placement-model.js`); a thing appears within `SPAWN_RADIUS_M` of the aircraft
  and goes beyond `DESPAWN_RADIUS_M`, under the caps in `CAPS` (fewer on Fast graphics). Boats
  need water 4 m deep with no shore within 45 m. Nothing that can be hit is placed within 1 km
  of `sim.world.home` or in the take-off lane ahead of it (3.2 km by 800 m), and a `reset`
  clears boats and whales within 320 m of the aircraft until it has left the area; so does a `rewind`
  (boats and whales are the one part of the world a rewind does not take back: they hold nothing of the game's
  state, and cannot be lost or paid; PLAN row 69), so the pilot is never put back inside one.
- **Hand-placed** things count toward the caps (the farthest automatic one of the kind makes room)
  and stay until removed or the setting goes Off.
- Views: one THREE mesh per vessel (one shared geometry per variant, one draw call), named
  `wildlife:<kind>` in the scene; wakes are ribbons through the points the stern left behind
  (`wake-model.js`), following `waveAt` near the aircraft. A ferry is a double-ended car ferry
  that shuttles between two shore points across open water (a straight line with water 10 m deep
  60 m to either side, at least 1.2 km long), waits 30 s at each end and carries navigation lights
  that brighten as `sim.env.sky.daylight` falls. The nav map shows boats as dots, ferries as
  short bars and their crossings as dashed lines.
- **Whales** (`whale-model.js`) live in water 30 m deep, 260 m from any shore: a humpback, or an
  orca pod of three or four. A group circles its spot; each whale dives for half a minute or so,
  then rolls through the surface three or four times (a blow at the start of each roll; a humpback
  often lifts its flukes on the last). The body travels along a vertical arc, so it comes up head
  first and goes down tail last; the pose gives the body's position and pitch, which the view
  draws and the collision test uses. A whale that is down stays down while the aircraft is on the
  water within 110 m of it. Whales are not on the nav map.
- **Birds** (`flock-model.js`): gull flocks over the water by the shore, a few gulls circling low
  round some fishing boats, and now and then an eagle soaring high over a mountainside. Each bird
  steers round its own circle about a slowly wandering centre, keeps apart from the others and
  turns and climbs no faster than its kind can, so a flock wheels loosely. Flocks are only moved
  and drawn within 900 m of the aircraft. All birds are instances of three meshes (wings up,
  gliding, down; `wildlife:birds`); a gull flaps in bursts, an eagle mostly soars. Birds are
  scenery: they cannot be hit.
- **Collisions** (`collision-model.js`): touching a boat, a ferry or the back of a surfaced whale
  ends the flight through `sim.world.crash` with "Collided with a fishing boat" / "a ferry" /
  "a whale". The aircraft is a set of probe points turned by `sim.plane.q`, each 0.65 m round, for the airframe
  flown (`probe-set-model.js` `probeSetFor(sim.aircraft.shape())`, read every frame, so a change of type at the
  hangar counts at once). The Beaver keeps its own 22 points to the bit (`config.js` `AIRCRAFT`: along the floats,
  nose, cabin, tail, fin, and the wing every 1.2 m to the tips at ±7.25 m). Another type's are worked out from its
  airframe record (4.5), moved into body axes by its `modelOrigin`: both floats from bow tip to stern tip at most
  every 2.6 m at the float's middle height, the fuselage probes' centres, the hard points (propellers, nose, tail,
  fin), the strike points (the tailplane's tips) and the wing's chord line every 1.2 m with its dihedral, out to the
  wingtips; with them its reach (the early-out) and its half span (for vessels giving way). The Sea Eagle has 44,
  the wing out to ±9.8 m at about 2.1 m above the reference point. A boat is three solid
  boxes (hull to the gunwale, wheelhouse, mast) placed as its model draws them, a ferry one box
  up to its bridge, a whale the middle of its body up to its back. So a wing can pass over a
  boat's stern but not its wheelhouse. Birds cannot be hit. Checked once per frame in mode 'fly'.
- **Sounds** (`sound-view.js`, its own small WebAudio graph): a ferry sounds its horn when it
  stops for the aircraft (at most every 14 s), and gulls within 160 m now and then call. Nothing
  is made or heard while the Sound setting is Off.
- Every model in the scene carries `userData.entityId` (the id the service reports).
- Constants (radii, caps, densities, sizes, speeds) are in `js/features/wildlife/config.js`.

### 4.17 Crash debrief: `sim.service('debrief')`

Provided by `js/features/debrief/` (may be `null`). A training aid next to Rewind 30 s (PLAN 1.6), always on:
after a crash the crash screen says why, what the aircraft was doing against what it should have been doing,
what happened in the last seconds and how to fly it next time, so the pilot can rewind and fly it again knowing
what to change.

```
last()      -> the debrief of the last crash (a copy), or null (none since the last reset, task start or rewind)
summary()   -> "too fast and steep on final (sink 1,150 ft/min)", or '' (none, or the cause is not known)
```
A debrief is
```
{ known, cause, situation, heading,
  lines:    [{ id, text, also, safe, tip }],          the main cause first, then up to two contributing factors
  atImpact: [{ id, label, value, target, status }],   status 'ok' | 'marginal' | 'bad' | 'info' (not judged)
  timeline: [{ id, atS, when, text }],                 'start' | 'change' | 'flare' | 'impact', oldest first
  recipe:   { situation, title, intro, steps: [{ id, text, focus }] },
  facts }                                              the figures it was all worked out from
```
For a fast, steep landing (the e2e test's) the crash screen reads:
```
WHY: TOO FAST AND STEEP ON FINAL
Sink 1,020 ft/min at 102 kt, nose 4° down — keep it under 300
  → Come down at about 500 ft/min, then flare from 20 ft.
Airspeed 102 kt with flaps up, nose 4° down — land at 55–65 kt
  → Power back to about 25% and slow to 63 kt before final.
Descending 1,020 ft/min on final at 93 kt — about 500
  → Start down earlier: about 500 ft/min at 63 kt.
AT IMPACT · TARGET
✗ Airspeed  102 kt        55–65 kt, flaps 30
✗ Sink      1,020 ft/min  under 300
✗ Nose      4° down       5° up (2–11°)
✓ Bank      level         level, under 3°
✓ Drift     none          under 3 kt
✗ Flaps     up            30
! Power     45%           idle in the flare
✓ Mass      1,900 kg      at most 2,310
WHAT HAPPENED
−11 s   87 kt, 200 ft up, level, flaps up, power 45%
−7 s    sink built up: 93 kt, 140 ft up, sink 1,210 ft/min
IMPACT  102 kt, sink 1,020 ft/min, nose 4° down
NEXT TIME: HOW TO LAND
Rewind 30 s and try:
1. By 850 ft: flaps 15 below 82 kt, flaps 30 below 74, slow to 63 kt (hold the nose there a moment:
   Auto trim takes it over).                                                         (stressed: too fast)
2. Power about 25%, sink about 500 ft/min, wings level, into the wind (from 240° at 12 kt).   (Wind on)
3. At 20 ft: power to idle, ease the nose up to about 5°.
4. Hold it off; let it settle under 300 ft/min at 55–65 kt.
5. Faster than 73 kt or sinking over 1,000 ft/min at 300 ft? Go around: full power, climb, try again.
```
`heading` is "Why: …", or "Cause not known" (no lines then: a crash whose reason is not known gets no made-up
cause, only the facts at impact, the timeline and a general recipe). `debrief:ready` (the debrief) is emitted at
every crash; the crash screen shows it as a result note (4.8) beside or under the reason and stats.

- *Recording* (`record-model.js`): on `frame`, while flying and not crashed, every 0.25 s of simulation time
  into a ring of 62 preallocated samples (15 s): airspeed, ground speed, vertical speed, pitch, bank, height
  above the ground or water (`world.heightAt`), the ground height, flaps, throttle, rpm, stall warning, on the
  water, engine running, mass, the head- or tailwind (from `sim.plane.wind`) and the sideways drift over the
  ground (from `sim.plane.vel`). Nothing is allocated. Cleared on `reset` and `task:start`; a `rewind` drops the
  samples after the moment rewound to and the debrief.
- *Cause* (`facts-model.js`, `findings-model.js`, `debrief-model.js`, pure): at the `crash` event, from the
  record plus the moment of impact (the attitude and controls then, the speeds of the crash event, whether the
  crash came with a touchdown, the engine and the maximum take-off mass from the aircraft service, the wind
  report when the Wind setting is on, the Trim setting, whether a rewind is possible). The reason is
  read for its kind (hard landing, nose-down touchdown, propeller or nose into the water, wingtip in the water,
  aground, bottom, terrain, wingtip into terrain, boat, ferry, whale). A stall (0.5 s of stall warning in the
  last 8 s), a spiral (bank over 45° and sink over 1,500 ft/min) or a dive (sink over 2,000 ft/min, or 8°
  nose-down at 95 kt) explains a water or terrain crash first. Otherwise a landing is judged by the flight log's
  own limits (sink 300 ft/min, nose 2° up, bank 3°, airspeed 68 kt or the top of the touchdown band when
  heavier; the floats break at 827 ft/min and dig in below 5° nose-down) plus a steep final (over
  1,000 ft/min, twice Landing school's 500), flaps not at 30, power over 50% at the water and a tailwind of 5 kt;
  flying into terrain by the ground rising under the aircraft, the descent and the height above the ground 5 s
  before (250 ft: Ridge run's rings sit 75 m above the ground), or a turn over 30° close to it; the floats running
  aground while flying count as terrain; on the water by the speed (the floats break on the ground above 8 kt).
  Engine off and a mass over the maximum are named as context. Each line carries the figures that go with it
  (`also`: "at 102 kt, nose 4° down") and a correction with numbers.
- *Situation* (`situation-model.js`): landing (also a stall that began in the flare), stall, dive (or spiral),
  terrain (also a steep turn low over the water), water (taxiing, shallows, boats), deadstick (engine off, unless
  the accident was on the water), or flight (cause not known, in the air). It picks the targets and the recipe.
- *At impact* (`targets-model.js`, `speeds-model.js`): the figures at the impact against targets for the
  situation, each ok, marginal (missed by less than half the way to the worst) or bad. On a touchdown: airspeed
  in the band 60 ± 5 kt with flaps 30 (the help text), sink under 300 (marginal to the flight log's hard 550),
  nose 5° up (2 to 11°, the flight log's free band), bank under 3°, drift under 3 kt, flaps 30, power idle
  (25% marginal, over 50% bad). In the air: airspeed from the slowest safe speed (60 kt scaled, at least the
  stall + 5 kt, the trim's slowest hands-off speed) to 117 kt (top speed level), sink under 500 (under 300,
  "level or climbing", near terrain), nose −4 to +12°, bank under 30° low down or 45°, the height 5 s before
  (250 ft, 300 ft for a stall), power (full to recover from a stall, idle in a dive), the lowest speed before a
  stall. On the water: speed under 8 kt near shore or boats. Then the wind along the heading (Wind on), the
  engine when off, the mass against the maximum. The stall and every target speed grow with the square root of
  the mass: stall 56, 52 and 50 kt at 1,900 kg with flaps up, 15 and 30 (the physics' lift curve; unchanged by
  the drag and propeller of PLAN 1.7), touchdown band 55 to 65 kt, approach 63 kt (Landing school), climb 70 kt.
- *What happened* (`timeline-model.js`): from the last 12 s of the record, three or four moments: the start of
  the window, the biggest change (a stall warning always; otherwise the largest of a sink building up or a dive,
  a speed lost or gained, a bank, the power or flaps moved, the ground rising), the flare or level-off in the last
  4 s (the sink eased by 300 ft/min), the impact; moments less than 1 s apart give way to the more important one
  and a second change fills in when fewer than three are left.
- *Next time* (`recipe-model.js`): 3 to 5 steps per situation (How to land, Staying clear of the stall, Out of a
  dive, Clear of the ground, On the water, Engine out: glide and land, Flying it safely), filled with this
  flight's numbers (the speeds for its mass and flaps, the wind, Auto or Manual trim, Landing school's 800 ft,
  25% power and 20 ft flare; the 68 kt glide with the engine off and its planning ratio of about 6), the step
  that fixes the main cause stressed; "Rewind 30 s and try:" when a rewind is possible.
- *View* (`debrief-view.js`, `css/debrief.css`): four sections (Why, At impact, What happened, Next time) in two
  columns from 760 px wide. A status has a symbol (✓ ! ✗ ·) as well as a colour. On a landscape screen from
  640 px wide the crash screen with a debrief becomes two columns: title, reason, stats and the buttons on the
  left, always in view; the debrief on the right, scrolling on its own when it does not fit (at 844x390 the
  cause, the timeline and the recipe show at once, the rest of the figures a scroll away). Narrower, the result
  screen stays one column, the notes scroll and the buttons stay below them (base.css).

Every limit and where it comes from is in `js/features/debrief/config.js`; `tests/unit/debrief-analysis.test.js`
checks that those shared with the flight log, the physics, the aircraft, Landing school, the help text (`js/core/help-model.js`) and the
trim agree; `tests/unit/debrief-guidance.test.js` covers the targets, the timeline and the
recipe for every cause.

### 4.18 The work game (career): `sim.service('career')`

Provided by `js/features/career/` (may be `null`): the game itself (PLAN 1.2 and 1.5). There is one continuous
work game; its menu tab is the first one and its start button is the menu's (`sim.ui.addMenuSection` with
`main: true`, 4.8). First the cabins with names and discovery, then the work loop, the hangar, the special jobs
(4.18.1), the weather bonuses (4.18.2), the events (4.18.3) and the company, Coast Air (4.18.4).

```
cabins()             -> the discovered cabins, in the order found: copies of their cabin records (4.7) plus
                        { name, discovered: true, discoveredAt (ms since 1970) }
nearestCabin(pos)    -> the discovered cabin nearest to pos ({ x, z }; default the aircraft), as above plus
                        distanceM, or null
isDiscovered(id)     -> boolean
cabinName(cabinOrId) -> the name of any cabin, found or not: a record or an id "cx,cz" ('' for anything else)
berthed()            -> the cabin whose berth the aircraft has taxied up to and still sits at, as cabins(),
                        or null (only where discovery runs: the work game and the test flight)
whenLoaded()         -> Promise, resolved (to the number of cabins) once the cabins found in earlier sessions
                        are listed by cabins() and drawn on the map (their records are looked up again at load)
```
- **A save at a glance** (`save-summary-model.js`, pure, unit-tested in `tests/unit/devicemove-summary.test.js`):
  `saveSummary(raw)` -> `{ started, money, aircraft, types: [{ name, count }], upgrades, upgradesOf, captains, docks,
  jobsDone, lastAt, newer, lost }` for any saved career record; missing or damaged data reads as a career not begun.
  The record is read with the restore functions the game itself starts with (`restoreSites`, `restoreWork`), so the
  figures are what the game would show after loading it, also for a save of an older format that the restore
  converts. `captains` is the number of people who fly for Coast Air: `captainCount(company)` counts the company's
  `captains` and, for the company before them, its `pilots`; it is the one place that knows both shapes. `newer`: a
  record of the save has a later version than this game writes (the save, the work, the hangar or the company);
  `lost`: what this game would drop as it reads a record of its own version (an aircraft type, an upgrade, a paint or
  a captain it does not know), in words (`['1 aircraft']`). The export and import of 4.27 show these figures and
  refuse or warn on the last two.
- **Places that are more than a cabin** (the record's `kind`, 4.7) are named after what they are, from the same
  root: "Heron Harbour" (village), "Heron Lighthouse" (lighthouse station), "Heron Timber Camp", "Heron Station",
  "MV Heron" (boat) (`KIND_NAMES`). An id alone does not say what the place is, so `cabinName(id)` looks the record up
  among the cabins found and loaded and falls back to the cabin's name. Finding one says what it is ("Fishing
  village found · the 3rd place on your map"); jobs to one carry what such a place needs (`KIND_GOODS`,
  `KIND_PASSENGERS`: food and building materials to a lighthouse station on its cape, `LIGHTHOUSE_NEEDS`: groceries,
  provisions, fresh water, cement, timber, roofing felt, window glass, lamp parts; keepers, inspectors and masons
  fly there; loggers to a camp, instruments to a station), drawn with the same random
  numbers as a cabin's, so loads and pay are unchanged; a dock (`dockOfCabin`) carries `kind` only when it is one.
- **Names** (`names-model.js`) come from the cabin id alone, so they are never saved and are the same in every
  save: a root and a suffix, "Heron Arm", "Lindvik Cabin". 48 words of the coast take a water suffix (Arm, Cove,
  Bay, Bight, Inlet, Narrows, Point, Reach, Sound, Haven), 32 old farm names a homestead suffix (Cabin, Landing,
  Dock, Camp). Both come from one lattice number `n = (cx + 89 cz) mod 320`: the root is `n mod 80` and the suffix
  is the root's own pick (a hash of the root) moved on by `floor(n / 80)`. Unlike a hash, the lattice guarantees
  that two chunks at most 9 chunks apart never share a root (no two cabins within 8 km) and the very same name
  recurs only more than 18 chunks away. Changing the word lists or the numbers renames every cabin.
- **Discovery** (`berth-model.js`): in the work task and the hidden test flight (`DISCOVERY_TASK_IDS`; never in
  a lesson), a cabin is discovered when the aircraft is afloat, not crashed,
  within 25 m of its berth and slower than 2.6 m/s (5 kt) over the ground for 1.5 s (`BERTH_*` in `config.js`),
  so taxiing past does not count and stopping at the dock does. A visit is counted once; leaving the berth ends
  it, as do a reset, a rewind and a task start. Only the cabin of the chunk the aircraft floats in is checked (a
  berth lies 45 m or more inside its chunk): it is looked up with `sim.world.cabinInChunk` when the aircraft is on
  the water in a new chunk, and at once after a `reset`, so it does not depend on loaded terrain.
- **When a cabin is found**: a toast ("Cabin found: Heron Arm", "Fishing village found: Heron Harbour", 4.5 s),
  a logbook entry through the flight log's `record` (type `cabin`, "Cabin found · Heron Arm", detail "1.4 km NE of
  home · the 3rd cabin found", `data: { id, name, x, z }`), the event `cabin:discovered` (the record as
  `cabins()` gives it) and a save.
- **Saved** under store key `career` as `{ v: 1, sites: { "<cabin id>": { discovered: true, discoveredAt } } }`
  (`sites-model.js`). Damaged sites are dropped one by one, a missing time reads as 0, and fields this version does
  not know are kept. A saved id the placement rule no longer puts there stays
  saved but is not listed.
- **Nav map** (`map-view.js`, a `sim.map.addLayer` layer): every discovered cabin on the map gets an amber ring
  (and the core's square when its chunk is not loaded) and its name; the cabins of loaded chunks not yet found get
  a small "?". Names never overlap each other or the aircraft symbol: the nearest are placed first, right of the
  ring, else left, else a line up or down, and a name with no room is left out until the map is zoomed in.
- Every constant (thresholds, word lists, lattice numbers, map sizes and colours) is in `js/features/career/config.js`.
- Tests: `tests/unit/career-names.test.js` (format, determinism, both radii over a wide area, the real coast),
  `career-berth.test.js`, `career-sites.test.js`, `career-query.test.js`; `tests/e2e/career-cabins.test.js`
  (discovery at a berth with toast, store, logbook and event; a mission left alone; the service; the map labels;
  a reload; screenshots `career-found-desktop.png`, `career-map-desktop.png`, `career-map-phone.png`,
  `career-map-phone-large.png`).

**The work loop** (PLAN 1.2): one continuous task `career` (hidden from the Lessons list, 4.6; started from the
menu tab **Work**, id `career`): pick a job from a dock's board,
fly it, UNLOAD at the destination's berth, get paid; money buys upgrades and more aircraft in the hangar.
A job taken never expires and nothing is charged for time; the boards post new cards as played time goes on
(*Boards*). The service also has:

```
started()            -> a journey exists (the Work tab then says "Continue work")
working()            -> the career task is the active task
level()              -> 'easy' | 'normal' (the Work setting, store key `set.workLevel`)
money()              -> dollars, never below 0
earn(usd, reason)    -> the money afterwards;  spend(usd, reason) -> false (and nothing spent) when short
job()                -> the job in the one slot, or null: { id, kind: 'supply' | 'passengers', origin, dest
                        ({ id, name, x, z }), distanceKm, kg, seats, label, pay, special, newPlace, skill (4.18.1),
                        bonus (4.18.2: { share, usd, reasons, text, label }, only on a card that has one) }
dock()               -> the dock whose berth the aircraft sits at ({ id: 'home' | cabin id, name, x, z }), or null
board(dockId)        -> Promise of { dock, jobs } (default: the dock the aircraft is at), or null
accept(jobId)        -> the job, loaded aboard (passengers: once they have walked on, below), or null (not at
                        that dock, slot taken)
unload()             -> the pay slip { jobId, title, lines: [{ id, label, usd }], totalUsd }, or null when not
                        at the job's destination. Line ids: pay, weather (4.18.2), landing (a skill job: skill,
                        4.18.1), streak, fuel
dropJob()            -> the job handed back (no cost; the streak ends), or null
hangar()             -> { v, fleet: [{ id, type, registration }], flown (the id of the aircraft flown), upgrades, paint,
                        paints, plane (the type flown), registration (of the aircraft flown), capacity: { cargoKg,
                        seats, boardJobs } }
freeAircraft()       -> the aircraft owned, not flown and with no captain, [{ id, type, registration }] (what can be
                        given to a Coast Air captain, 4.18.4)
buy(id)              -> buys an upgrade, a paint or an aircraft type ('beaver', 'seaeagle': one more for the fleet,
                        flown at once): null when done, else why not: 'unknown' | 'owned' | 'full' (5 aircraft) |
                        'away' (not at a dock) | 'loaded' (an aircraft is not changed with a job aboard) | 'money'
fly(id)              -> changes to an aircraft owned: its id ('a2'), or a type (the first owned of it): null, or
                        'unknown' | 'flying' | 'away' | 'loaded'. A captain flying it gives it back first (takeBack)
paint(id)            -> puts on a paint already bought: null, or 'unknown' (not owned) | 'on' | 'away'
lastSlip(), jobsDone(), streak(), taskId
saveSummary(raw)     -> a saved career (the value of store key `career`, of this device or another) at a glance,
                        without loading it (*A save at a glance*, above)
call()               -> the distress call heard in flight (4.18.3): { state: 'offer' | 'taken', leftS, run }, or null
event()              -> the event of the flight leg under way (4.18.3): { kind, inS, fired }, or null
goal()               -> what to save for next: { id, name, priceUsd, where: 'Hangar', toGoUsd }, or null when
                        everything is bought and the fleet holds an aircraft for each captain
company()            -> Coast Air (4.18.4): a copy of { v, clockS, earnedUsd (the player's share, all told), jobs,
                        captains, claims, notice, losses (the aircraft lost and not dismissed, each with `text`,
                        what the HUD's card says, and `line`, the Company view's) } plus name; each captain { id, name, aircraftId, dock, leg, legs,
                        jobs, grossUsd, shareUsd, waitUntilS } with type, registration, now ({ phase, kind, from, to,
                        leftS, fraction, x, z }) and aircraft (the traffic id of its aircraft in the world, or null)
assign(aircraftId)   -> gives an aircraft (owned, not flown, no captain) to a new captain at the home dock: null, or
                        why not: 'full' (3 captains) | 'unknown' | 'flown' | 'busy' (a captain has it)
takeBack(captainId)  -> the captain stops at once and gives the aircraft back: null, or 'unknown'
dismissLoss(n)       -> takes the line of loss number `n` (an aircraft a captain wrecked, 4.18.4) out of the Company
                        view and the save: true, or false when there is none
companyDocks()       -> the docks a captain may fly to: home and the cabins found, [{ id, name, x, z }]
```
- **Files.** Numbers: `config.js`, `hangar-config.js`. Pure models: `job-model.js` (one job), `board-model.js`
  (a dock's board), `posting-model.js` (when a board posts its cards), `pay-model.js` (quotes and the slip), `outlook-model.js` (weather and wind bonuses, 4.18.2),
  `work-model.js` (the saved journey and every change to it), `hangar-model.js`, `goal-model.js`, `dock-sock-model.js`, `menu-model.js` and `objective-model.js` (what the views show), `float-words-model.js` (what is said about a
  float and a dock where somebody waits for it, 4.18.3), `pose-model.js`. Views:
  `board-view.js`, `hangar-view.js`, `hud-view.js`, `map-view.js`. Wiring: `dock-wiring.js` (docks and
  destinations), `journey-wiring.js` (the journey against the sim: money, fuel, jobs, crash, saving),
  `work-ui-wiring.js` (Work tab, HUD line, slip), `totals-wiring.js` (logbook totals), `dock-sock-wiring.js` (windsocks), `outlook-wiring.js` (the conditions a card is drawn in), `work-task.js` (the task and its action button). Special
  jobs (4.18.1): `skill-model.js`, `skill-wiring.js`, `skill-view.js`. Events (4.18.3): `events-model.js`,
  `events-wiring.js`, `rescue-model.js`, `rescue-wiring.js`, `survivors-wiring.js`, `mechanic-wiring.js`,
  `radio-view.js`. Passengers on and off at the docks: `passengers-model.js`, `passengers-wiring.js`. Freight
  carried by dock hands: `cargo-model.js`, `cargo-wiring.js`. The Complete note: `transfer-note-model.js` (pure),
  `transfer-note-view.js`, `transfer-note-wiring.js`. Coast Air (4.18.4): `company-config.js`, `company-model.js`,
  `captain-model.js`, `board-claims-model.js`, `company-visual-model.js`, `company-menu-model.js` (pure),
  `company-view.js`, `company-map-view.js`, `company-map-model.js` (pure: where the captains' name plates go),
  `company-chase-model.js` (pure: a captain's aircraft as the map's list reads it, and its tag, 4.9),
  `company-wiring.js`; an aircraft lost: `company-loss-model.js` (pure),
  `company-loss-view.js`, `company-loss-wiring.js`.
- **Boards.** Every dock (home and each cabin) offers `BOARD_JOBS` (3; 5 with the dispatch radio) jobs, to the cabins
  within 7 km, plus discovered cabins up to 25 km (long hauls). About 40 % are passengers; a supply load is 60 kg up
  to the aircraft's `cargoKg`, passengers 1 up to its `seats` at 85 kg. About one card in seven is **special**
  (`SPECIAL_PAY_FACTOR`, 1.5 times the pay); a destination dock not visited before pays `NEW_PLACE_BONUS_USD` ($50)
  more.
  - **Jobs are posted on played time, not on deliveries** (`posting-model.js`, pure; PLAN row 60). Each place on a
    board is a **slot**. A slot posts a new card every `BOARD_SLOT_S` (300 s) of the company's clock
    (`work.company.clockS`, 4.18.4: the time flown in the work game, with captains or none; it stands still in a
    menu, on pause and on a wreck; a rewind takes it back with the flight). The slots of a dock are out of step by a
    fraction of that (`slotPhase`, from the journey's seed, the dock and the place), so a board changes one card at
    a time. The slot's **round** is `floor(clockS / BOARD_SLOT_S + phase)` (`slotRound`, `slotRounds`); at clock 0
    every slot is in round 0. `nextPostS` and `nextBoardPostS` say when a slot and a board post next.
  - **A card** is drawn alone from `mixSeed(journey seed, dock id, the slot's round, place)` (`board-model.js`
    `boardAt` with `rounds`, one per place), so a slot's new card never changes another's. Its id is
    `dock/round/place` ("3,-1/12/0"; `readJobId`, `isPosted`, `isOver`). The same journey and the same played time give
    the same boards; a reload shows the same cards, and a rewind the cards of the moment gone back to. The board does not change while the menu is open:
    the clock stands still there, so a card the player sees can be taken, unless the player's own purchase changes
    the boards (below).
  - **Destinations** (`slotDest`). The dock's destinations, in a seeded order, are dealt out to the slots like cards
    (with three slots, slot 0 gets the 1st, the 4th, the 7th ...). A slot goes through its own in turn, round by
    round. So two cards posted together never go to the same place, whatever their rounds, while the dock has a
    destination for each slot, and every destination gets work. A new journey's first boards (round 0) are those of
    the game before. The deal depends on the number of slots and on the destinations: buying the dispatch radio, or
    finding a cabin a long haul reaches, sends the cards posted then to other places (as an upgrade to the hold
    changes their loads).
  - **The board is shared** with Coast Air's captains (4.18.4, `board-claims-model.js`). A card taken, by the player
    (`accept`) or a captain, is **claimed**: gone from the board for all until its slot posts the next card. A job
    handed back or lost in a crash that is given up is released: it is on its board again while its slot still
    posts it. A rewind takes the job and the claim back together (below), so a card cannot be had twice. A board whose cards
    are all taken says when the next one is posted: "Every job here is taken. The next one is posted in about 3 min
    of play (the clock stands still in this menu)." (`menu-model.js`, `journey.nextPostInS`).
- **Pay** (`pay-model.js`): supplies `50 + 15 x km x kg / 100`, passengers `50 + 14 x km x seats`, times the
  level's pay factor (Easy 1.3). A card with a weather and wind bonus (4.18.2) shows the pay with it. The slip adds
  that bonus, a landing tip (A 20 %, B 10 % of the pay; the last landing graded by the flight log before UNLOAD;
  none when the job was flown with a rewind), the streak (5 % per delivery in a row, up to 25 %; a crash or a
  hand-back ends it) and takes off the fuel.
- **Balance.** A new journey starts with `START_MONEY_USD` ($300). These numbers come from the balance pass of
  PLAN 1.2 ("Balance"): `node tools/measure-economy.mjs` plays journeys on the real coast with these models and
  prints the jobs to the radio and the Sea Eagle; `tests/unit/career-balance.test.js` holds the targets. Run it after
  changing a number here or in `hangar-config.js`.
- **Fuel** is automatic. At Fuel & weight Real the tank is filled whenever the aircraft comes to rest at a berth;
  the kg put in are remembered (`fuelDueKg`; it goes back with the journey, as the fuel in the tank does with the
  flight) and charged at `FUEL_USD_PER_KG` on the next slip. At Off nothing burns and the slip has no fuel line.
- **A rewind takes the whole world back** (PLAN row 69; 4.6 *Rewind*). The journey (`work`: the money, the job
  aboard, the last slip, the streak, the fuel to pay, the hangar with its fleet, upgrades and paint, the weather
  outlook, the event and the distress call, and the whole of Coast Air: its clock, captains, legs, claims, earnings
  and losses) is one `sim.addRewindState` state (`world-rewind-model.js`, pure, on `state-versions-model.js`, pure).
  - *Mechanism: versions.* The journey is plain data that changes rarely (a delivery, a captain's choice, a
    purchase), while a snapshot is taken twice a second. So a snapshot holds a **reference** to a frozen deep copy
    of the journey (a version) and the few numbers that move in every frame (`MOVING_PATHS`: the company's clock,
    the time flown toward an event, a call's time left, the sightseers' comfort). `createVersions(skip).take(work)`
    compares the journey with the last version field by field (`sameState`: no object is made; skipping the moving
    numbers and what the journey only copies from the flight at each save: `where`, `fuelKg`, `trouble`) and makes
    a new copy **only when something changed**. Everything in the journey is covered because the whole object is
    compared and copied: a field added later needs no code here. **An object the game has frozen is a value**
    (`isValue`: frozen, with only values in it): it cannot change, so the version holds the very object, a restore
    gives it back, and the comparison ends at it with one look. The records that are written once are frozen by
    their models for this (the berth `lastDock`; a captain's dock, its leg's docks, job and flight marks; the
    weather kept for a card, and the list of those, which is made anew when a card is added), so the walk reads
    only what can change. A change made in a menu (a purchase, a job taken)
    is in the next snapshot, which is taken at the start of the next frame of flight; a rewind across a menu visit
    or from the pause menu takes it back.
  - *Cost* (`tools/measure-rewind.mjs`: in the browser, three captains at work, four other aircraft in the world, 40
    weather cards kept, every part of the snapshot together): a snapshot takes 0.03 ms (before this row 0.002 ms),
    twice a second, so 0.001 ms a frame on average. No object and no array is made. The engine boxes the numbers
    that are not small integers as generic code reads them (12 bytes each, gone at the next collection): 2.8 kB a
    snapshot (0.2 kB the player's aircraft, as before this row; 0.5 kB the journey; 0.5 kB each other aircraft). A
    snapshot after a change makes the version: 9 kB and 0.07 ms, a few times a minute. 81 snapshots hold at most
    81 versions (40 s).
  - *Restore.* `restoreInto(work, version)` makes the same `work` object the version again (every part reads its
    sub-objects from `work` each time; a detached old sub-object, such as an event a scene still holds, is never the
    journey's again, so scenes and late answers drop themselves by their identity checks). Then on `rewind`
    (`journey-wiring.js` `onRewind`): the aircraft is fitted and loaded as that journey says (`loadAsJourney`: a
    load taken on since comes off, a job delivered since is aboard again; passengers who waited at that moment wait
    on their dock again; an unloading under way is called off), the journey is **saved at once** (so the save on
    disk, and with it an export to another device, 4.27, is the moment gone back to), a message on the screen is
    hidden when the journey changed, and `career:money` `{ reason: 'rewind' }` tells the money moved.
  - *What it means in play.* A job taken after that moment is on its board again and its claim is gone (the player
    or a captain can take it, once). A job delivered after it is aboard again and not paid; delivered again it is
    paid once. Money earned or spent since is not earned or spent: **a purchase since is undone** (the aircraft,
    upgrade or paint is not owned and its price is back; a purchase is made at rest at a dock, so the flight state
    of that moment fits the aircraft of that moment). A dock found since is not found (`discovery-wiring.js`: the
    cabins found in this session are a list, a snapshot keeps its length; `sites-model.js` `undiscover`).
  - **What a rewind does not take back** (the price of a rewind, kept on purpose): the job aboard after it is
    marked `rewound` (no landing tip, no skill tip); a job that was aboard before the rewind and is on its board
    again keeps that mark when taken again (`work.rewoundIds`, the newest 12; `noteRewind`, `acceptJob`); a crash
    that was rewound still ended the streak (`onRewind` sets it to 0 when `crashed`; a rewind with no crash gives
    the streak of that moment). The logbook's entries (a job delivered, a dock found) and the events already told
    (`job:done`, `company:delivered`, `cabin:discovered`) are records of what happened: they are not withdrawn, and
    a thing done again is told and logged again.
- **The task.** `start` puts the aircraft where the journey stands (`ctx.placeOnWater` / `placeAirborne` from
  the saved pose; a new journey starts at home with `START_MONEY_USD`), sets the crew to the pilot alone and
  fits the hangar's aircraft. The action button (owner: the task) offers one thing at a time, the first that
  applies: REPAIR or CALL MECHANIC (a fuel leak, 4.18.3), DROP (a water bomber job with water in the tank,
  4.18.1), UNLOAD at the job's destination, BOARD at a berth. In flight the HUD shows the money and one line for the job (place, distance, direction); the map
  layer marks the destination. After UNLOAD the slip shows for `SLIP_SHOW_S`.
- **The navigation target** (`ctx.target`, the yellow marker of the HUD and the map, 4.9) is the job's next stop
  (`nextStop`: a sight, the survivors, the fire, else the destination). With no job aboard it is the dock the
  objective sends the pilot to for work ("Work is posted at docks: Heron Arm, 6.1 km NW."): the nearest dock known
  (home and the cabins found), labelled with its name (`dockTargetFor` in `objective-model.js`, worked out with the
  objective every 0.25 s and at once when a job is taken or ends). So a fire put out in the air, a delivery to an
  outpost pier (no board), a job handed back or lost away from a dock, and a resume away from a dock all leave the
  pilot with a marker to fly to. None at a dock's berth (BOARD is there: the start at home, a delivery, a tow, a
  repair) or within `BERTH_RADIUS_M` of the dock (a resume at a berth before it counts as arrived); a job taken
  replaces it. `work-task.js` sets the target only when its key (the job and its stage, or the dock) changes.
  While people or freight go between the aircraft and a dock a float lies against (`passengers.busy()`,
  `cargo.busy()`: boarding, getting out, loading, unloading) there is none: the pilot is where they should be; it
  comes back when they are done, or as soon as the aircraft drifts off the dock. Within `OBJECTIVE_HERE_M` (50 m)
  of the place it names the objective leaves out the distance and bearing ("Hold still: your passengers are coming
  aboard", not "0.0 km SE · ..."), as the money chip does.
- **The Complete note** (PLAN row 51; `transfer-note-model.js` pure, `transfer-note-view.js`,
  `transfer-note-wiring.js`). While people or freight go on or off at a dock, a small note in the HUD's `bottom`
  slot (6) says what is under way and how far it is ("Passengers boarding · 2 of 4", "Unloading freight · 3 of 8",
  "Mechanic at work"; `transferText`) and carries a **Complete** button (the X key, `COMPLETE_KEY`, read by the
  note's own listener: no repeat, no modifiers, only while flying the work game). Each wiring that shows a scene
  (`passengers-wiring`, `rescue-wiring`/`survivors-wiring`, `cargo-wiring`, `mechanic-wiring`) offers
  `transfer()` -> `{ kind, done, total }` or null and `complete()`; the note shows the first by `TRANSFER_ORDER`
  (getting out, survivors out, unloading, mechanic, survivors in, boarding, loading: what ends a job before what
  starts the next), so back to back the second note follows when the first is over, with its own button.
  - *Complete fakes nothing.* It calls the scene's `complete()` (4.15), which plays the scene's own pure model to
    its end at once with the aircraft where it lies (`playToEnd`, `missions/shared/finish-model.js`: steps of
    `FINISH.STEP_S` 0.1 s, at most `FINISH.MAX_S`). The next frame the wiring finds what it always finds at the end
    and does what it always does: `journey.passengersIn()` and its toast, `journey.deliver()` and the slip, the
    leak mended, the scene disposed, the engine hold and the mooring let go, the next action started. So the job
    state, load, pay, slip and toasts are those of the full animation (`tests/e2e/career-complete.test.js` plays
    both side by side; `tests/unit/missions-finish.test.js` compares the models).
  - *What gets the button*: passengers boarding and getting out (getting out plays on until they have walked off
    the deck, so the next job's people can come at once), freight loading and unloading, survivors boarding from a
    dock and getting out at one, and the mechanic once he is at work (on the float, or on a dock with a float
    alongside). *What does not*: anything that waits for the pilot or moves the aircraft, since there is no
    animation to skip: people waiting for a float to come alongside, the line pulling the aircraft in (physics),
    survivors rowing over from a skiff or boarding from a boat, the mechanic's launch on its way.
  - Pictures: `node tests/harness/complete-shots.mjs [--out dir] [--size phone,desktop] [--case loading,unloading,boarding,backToBack] [--quality high]`.
- **Passengers walk on and off** (PLAN row 43; `passengers-model.js` pure, `passengers-wiring.js`; the people
  are the missions service's `showPassengers`, 4.15). A passenger job or a scenic tour (not a rescue: its survivors
  are 4.18.3) taken where people can be shown (the missions feature is there and the dock has a deck; a moored boat
  has none) is saved with `aboard: false` (`markTaken`); a job without the field (an older save, or taken where
  nobody can be shown) has them in.
  - *While they wait* (`waitingAtOrigin`): their weight is not aboard (`loadAboardKg`, used by `journey.equip`),
    the job's next stop is the dock it was taken at (`pickupStop`, step `pickup`: the target and the objective's
    "lay a float against the dock for 3 anglers" / "3 anglers wait there: pick them up"), `stageOf` is -1,
    `isReady` is false (so UNLOAD is never offered) and a scenic tour neither follows its sights nor grades a
    landing. Within `PASSENGERS_SHOW_M` (1.5 km) of that dock they come down to it (seeded by the dock and the
    job's id, so two jobs from one dock bring different people) and are asked aboard once the aircraft is stopped
    within `RESCUE_DECK_STOP_M` of the berth. While they come the objective says "Lay a float against the dock: N
    m to go" or "Hold still: your passengers are coming aboard" (`dockWords`; once a float lies against the deck
    the gap words stay away while they keep going, though the float rides a little off it). When the last is in:
    `journey.passengersIn()` (aboard, equip, save) and a toast, "Your 3 anglers are aboard. Now to Heron Arm".
  - *Put somewhere* (a `reset`: a reload, a tow, a debug reset) while they wait: within
    `PASSENGERS_NEAR_DOCK_M` (120 m) of the dock they come down to it again; anywhere else they came along and are
    in (`boardedByMove`). So a test that teleports to the destination finds them aboard. A `rewind` moves nobody:
    the people shown go, and the job of that moment says whether they are aboard or wait on their dock, where they
    come down again.
  - *Delivered* (`job:done`, pay unchanged and at once): they get out where the aircraft lies against the
    destination's dock ("Lay a float against the dock: …" / "Hold still: your passengers are getting out" as the
    objective's notice until they are on the deck), walk off up it and are disposed once gone, or once the
    aircraft is `PASSENGERS_LEAVE_M` (300 m) away.
  - Numbers: `PASSENGERS_*` in `config.js` (the career's) and `PASSENGERS` in the missions' `config.js` (how fast
    they come, the fade, how far up the dock). Tests: `tests/unit/career-passengers.test.js`; in the browser the
    scenic tour of `tests/e2e/career-skills.test.js` waits for its sightseers at a cabin dock, lays a float against
    it, sees them climb in (the load, the save) and get out again at the destination.
- **Freight on and off** (`cargo-model.js`, pure; `cargo-wiring.js`; the dock hands and the pieces are the missions
  service's `showCargo`, 4.15). A freight job (`isFreight`: a supply job with a load, so not the water bomber and
  not people) is `cargoLoad(job)`: 3 to 10 pieces, one for about `CARGO_KG_PER_PIECE` (50 kg), of the kinds its
  goods come in (`GOODS_KINDS`: Propane in gas bottles, Feed and seed in sacks, Timber in bundles...). Taken at a
  dock (`job:accepted`), the load is stacked on that dock and the dock hands carry it aboard while a float lies
  against the deck; the objective's words (through its `notice`, `cargoWords`) count the pieces or say how far the
  float is from the deck, and once the aircraft is more than 80 m from that dock the target and the words lead back
  to it ("Go back to ...: the load is still on the dock"). The weight is aboard from the start (`equip`, as
  before). At the destination the dock hands wait on the dock from 400 m out; UNLOAD (offered only when nothing is
  being loaded or unloaded) has them carry it out, and `journey.deliver()` pays when the last piece is stacked
  (`career.unload()` of the service still pays at once). The stack stays on that dock until the aircraft is 400 m
  away. Nothing of it is saved: a `reset` or `rewind` finishes a load under way and calls off an unloading (it is
  aboard either way, when the job of the moment gone back to is that job); a job lost or done takes the scene away. Without the missions service, or at a place with no
  deck (a moored boat), a load goes on at once and UNLOAD pays at once.
- **Crash, rewind, tow.** The crash screen gets a note with the repair price (`sim.ui.resultNote`: "Work: Rewind
  puts everything back as it was, or be towed to …"). Rewinding takes the whole journey back to that moment (above)
  and costs nothing but the landing tip and the streak. Giving up (Fly again, or leaving) loses the job and charges the repair
  (`REPAIR_USD` times the level's factor, never more than the money in hand); the aircraft is back at the last
  dock with a full tank on the house (a fuel leak stays until it is mended). Away from every berth the Work tab offers a tow to the last dock (`TOW_USD`,
  `towPrice` in `menu-model.js`; `journey.tow()` returns the dollars charged, which the toast shows). Brought to a
  dock either way, the aircraft is put at the dock's berth for the type flown (PLAN 63): `parkedPose` in
  `pose-model.js` is the berth point with `berth: true`, and `work-task.js` `waterSpot` turns such a pose into the
  place itself with `sim.world.berthPose(pose, flownAirframe(hangar))` (4.6 "Put at a dock") just before
  `ctx.placeOnWater`. The type comes from the hangar, not from `sim.aircraft`: the aircraft is placed before the
  journey fits the airframe (a reset puts the standard one back first). A pose saved where the pilot came to rest
  has no flag and is used as it is; the core's placement watch moves an aircraft that lies in a dock there.
- **Money never goes below zero.** Every charge goes as far as the money in hand and no further: the repair
  (`repairUsd()`), the tow (`work-model.js` `pay`, used by `crashOutcome` and `towOutcome`) and the slip's fuel
  line (`pay-model.js` `fuelChargeUsd`, from the `moneyUsd` fact, so the slip shows what was charged); the plane is
  repaired, towed and fuelled all the same. Purchases (`spend`) are the only charge that needs the money in hand.
- **The fleet** (PLAN 59; `FLEET` in `hangar-config.js`, `hangar-model.js`). Each aircraft owned is an item of its
  own, `{ id: 'a1', type: 'beaver' | 'seaeagle', registration }`, and the hangar keeps the id of the one flown
  (`flown`); `flownAircraft`, `flownType` read it. A journey starts with one Beaver, C-GFLT (`FLEET.FIRST_REGISTRATION`,
  what the player's model wears). More are bought at a dock with no job aboard, any number of either type, at the
  type's `priceUsd` (one more Beaver $4,000, each Sea Eagle $10,000), up to `FLEET.MAX_AIRCRAFT` (5; `buyBlock` says
  `'full'`); none is sold. A new aircraft gets the next id (`a` and one more than the highest) and the next
  registration of the family (`companyRegistration` from C-GFLT: C-GFLA, C-GFLB, C-GFLC, C-GFLD), never one the
  fleet carries; it is flown at once (a later step may put it in the hangar first). Aircraft
  have no place: any owned one can be flown from any dock (`flyBlock`: at a dock, no job aboard), and the upgrades and
  the paint go with whichever is flown. `freeAircraft(hangar, busy)` (the service's `freeAircraft()`) is the aircraft owned,
  not flown and not in `busy` (the captains' aircraft): what can be given to a Coast Air captain (4.18.4).
  `addAircraft(hangar, type, registration)` adds one with a given registration (an old save's pilots' Beavers), or
  null when the fleet is full. The model the player flies still wears C-GFLT
  whatever aircraft of the fleet it is (4.5); the hangar names each by its own registration.
- **The hangar** (`hangar-config.js`, `hangar-model.js`). Upgrades and aircraft types are data: a price, one
  line of effect, and what they change. `capacityOf(hangar)` gives what boards may offer (`cargoKg`, `seats`,
  `boardJobs`); `fitOf(hangar, aircraft.defaultFit())` gives the airframe handed to `aircraft.fit` (4.13) at
  task start, after every water reset while working (a reset restores the standard airframe) and after a
  purchase. With the Beaver and no upgrades it is exactly the standard airframe. `lookOf(hangar)` is the `look`
  that goes with the fit: the Sea Eagle is a model and an airframe of its own (`fit: { airframe: 'seaeagle' }`,
  `look: { model: 'seaeagle' }` in `PLANES`; 4.5), and the paint chosen goes on whichever aircraft is flown; null
  (the standard look) for the Beaver in its factory paint. Until PLAN 52 the second aircraft was the Otter, the
  Beaver's model stretched, with the same price and numbers: `RENAMED_PLANES` (`{ otter: 'seaeagle' }`) is applied
  by `restoreHangar` to the aircraft owned and to the one flown, so a save that owns or was flying the Otter owns
  and flies the Sea Eagle from the next load, and is saved under the new name from then on. Nothing else in a save
  names the aircraft (the session and the logbook do not).
- **Older hangars become the fleet** (`restoreHangar(saved, taken)`, versioned: the hangar is saved with `v: 2`,
  `FLEET.VERSION`). A save without `v` lists types (`plane`, `planes`); it is read once into the fleet: one aircraft
  of each type owned (the Beaver always, an Otter as the Sea Eagle), ids `a1`, `a2` in the save's order; the one
  flown keeps C-GFLT and the others take the next registrations past those of an old company's pilots' aircraft
  (`taken`: `restoreWork` reads the company first, so the pilots' Beavers keep theirs, 4.18.4). From then on it is saved as a fleet. A fleet save drops an aircraft with a
  bad id, an unknown type, or an id or registration seen before, keeps at most five, and flies the first when the one
  flown was dropped; with none left it is a new hangar. `fitSpecOf(hangar, defaultFit)` is the two together,
  what `aircraft.fit` takes.
- **The menu shows the aircraft flown.** The menu's background is the live scene, the camera circling the player's
  aircraft (`camera.js`, the airframe's `view.menuOrbitM`). With no flight behind the menu (the game just loaded,
  or a task ended from its result screen: `showsHangarOnMenu({ mode, taskId, crashed })` in `hangar-model.js`, the
  aircraft not a wreck) the journey fits the hangar's aircraft there (`journey-wiring.js` `showOnMenu`, on
  `menu:open` and at install when the menu is up already): its type and airframe on the water (the Sea Eagle is
  moved off the home pontoon as at a task start, 4.13), its upgrades and its paint. A fresh game's is the Beaver
  in its original paint, which writes nothing. A flight paused behind the menu shows itself: in work that is the
  hangar's aircraft (changed at a dock, it is refitted at once), in a lesson the standard one. Every task start
  puts the standard aircraft back before the task fits its own (4.13), so a lesson still flies the Beaver.
- **Paint** (`PAINTS` in `hangar-config.js`): the factory colours (`classic`, free), Ocean blue, Forest green, Bush
  yellow, Midnight, `PAINT_PRICE_USD` (300) each. Bought at a dock with one press on its chip (a job aboard is no
  obstacle), put on at once; the ones owned change for nothing. Saved in the hangar as `paint` and `paints`. For
  looks only: never the goal line's next thing. Each type has its own factory colours (`PLANES[id].factory`: a
  name and the four colours its model is built with): the Beaver "Red & white", the Sea Eagle "Steel blue &
  white" (4.5). `classic` is paint null, the model as built, so it is each type's own. A paint is laid out on the
  type flown (`paintColorsOf(paintId, planeId)` in `hangar-model.js`): its `colors`, or the type's own in
  `byPlane` where the scheme reads differently there. On the Sea Eagle the accent is the whole upper fuselage, so
  Bush yellow is yellow all over with a black line and Midnight dark all over with an orange line instead of a
  black or an orange top; Ocean blue and Forest green go on as they are (blue or green over the white or cream).
  The chips tell the truth about the aircraft flown: the factory chip is named by that type's colours
  (`paintNameOf`) and every swatch shows the two colours that type would wear, the upper one on top as on the
  aircraft (`wornColorsOf` and `PLANES[id].swatch`: the Beaver's white over its red, the Sea Eagle's blue over its
  white; a scheme of one colour all over shows its line as the second colour).
- **The hangar's layout**: the aircraft flown in a line ("Sea Eagle C-GFLA · 950 kg or 8 seats · 5 jobs a board"),
  then **Your aircraft · 3 of 5** (a row per aircraft owned, in the order bought: the type, its registration, and
  Flying or a Fly button), **Buy an aircraft** (a row per type with its price and Buy; at five, "The hangar is full:
  5 aircraft." in their place), Upgrades and Paint (a row of chips with the scheme's two colours). Held upright
  (390x844) every row is the pane's width and nothing runs past it. On a phone held sideways (844x390) the rows stand
  two abreast and an aircraft owned is one line (its type's line is on the Buy row), so the aircraft owned, those to
  buy and the Upgrades heading show without scrolling (the line about the aircraft flown is left out there). The effect lines quote numbers once measured in the real physics (take-off run,
  cruise); the tool that measured them went with the take-off estimate (4.13), so measure again by hand after
  changing the numbers.
- **Windsocks at the docks** (`dock-sock-model.js`, `dock-sock-wiring.js`). Every cabin dock near the aircraft
  carries a windsock, in every mode: the wind feature's own (`wind.addWindsock` through the service, so it is
  hidden while the wind is off and missing without that feature), at 0.6 of its size, on the dock head at the
  corner away from the lamp. "Near" is `sim.world.cabins(64)`: the chunk the aircraft is in and its neighbours
  (two rings at High), at most `DOCK_SOCK.max` (6), the nearest first. The set is looked at again one frame after
  a `chunk:add` or `chunk:remove`: a dock whose terrain went loses its windsock, one that stays keeps it. The
  home dock has the wind feature's floating one beside the start. On a floating head (a pontoon, `deckFloats`)
  the sock's post rides the head: on every `render` it is put `sim.world.dockHeave(cabin)` above the deck's
  still-water height (`sockHeight`), as the core moves the head and its crates, drum, bollards, cleats, fenders
  and ladder (one group); the wind service's `windsocks()` lists that height. The lamp stands on the fixed pier.
  The people, the dock hands and the cargo pallet on a floating deck ride it through `deckHeight` (4.15).
- **The goal line** (`goal-model.js`). Under the Work tab's heading, on the board and in the hangar, one line
  says what to save for next: the cheapest upgrade or aircraft type not owned yet (a second of a type never) and
  what is still missing ("Next:
  Cargo pod · $420 to go", "Next: the Sea Eagle · ready to buy in the Hangar"). Once the hangar is bought out (or
  when it is cheaper) it is a Beaver for a Coast Air captain ($4,000, "ready to buy in the Hangar", 4.18.4), while
  the fleet holds fewer than one aircraft to fly and one for each of the 3 captains (5 at most). Nothing after that.
- **Logbook totals** (`totals-wiring.js`). Through the flight log's `addTotal` (4.14) the Logbook tab shows
  Jobs (deliveries), Earned (what the pay slips came to, `earnedUsd` in the journey; spending never lowers it)
  and Cabins (found), and Coast Air (the player's share of the captains' pay, once a captain flies or has earned). Jobs and Earned show once
  the journey has begun, Cabins once one is found. The flight log may be missing or installed later
  (`service:added`).
- **Saved** in the `career` object beside `sites` as `work` (`WORK_VERSION` 3; an older or damaged one starts a
  new journey, the cabins found are kept): seed, money, fuel, fuel due, the job with its landing grade and
  rewind mark, the last dock, the pose, a pending crash, the last slip, jobs done, the money earned in all, the
  streak, the hangar (the fleet and the aircraft flown, upgrades, paints), the conditions the cards of this round were drawn in
  (`outlook`, 4.18.2), and for the events (4.18.3) the legs flown (`legs`, `legOpen`, `quietLegs`), the event of
  the leg (`event`), the distress call (`call`) and the engine trouble (`trouble`, the aircraft service's record,
  4.13), and Coast Air (`company`, 4.18.4). Saved
  at every berth, purchase and delivery, on pause, and every `SAVE_EVERY_S` of flight.
- **Events.** `job:accepted` `{ job }`; `job:done` `{ job, slip, money }`; `job:lost` `{ job, reason: 'crash' |
  'dropped' }`; `career:money` `{ money, change, reason: 'start' | 'job' | 'repair' | 'tow' | 'hangar' | 'earn' |
  'spend' | 'rewind' (the money of the moment gone back to) | the caller's }`; `career:bought` `{ id, hangar }`; `career:call` `{ state: 'offer' | 'taken' |
  'passed', count?, kind? }`; `rescue:done` `{ count, paid, at }`; `company:assigned` `{ captain }`,
  `company:delivered` `{ kind, captainId, name, aircraftId, job, from, to, payUsd, shareUsd, atS }` and
  `company:released` `{ captain, job, shareUsd }` (4.18.4; the money comes with `career:money` reason `'company'`),
  `company:lost` `{ captain, aircraft, job (not paid, or null), loss, text }` (a captain's aircraft wrecked, 4.18.4). Each delivery is a logbook entry (type `job`),
  each distress call answered in flight one of type `rescue`.
- **Tests.** Unit: `career-board`, `career-pay`, `career-work`, `career-menu`, `career-hangar`, `career-goal`, `career-dock-sock`, `career-skill`,
  `career-outlook`, `career-events`, `career-rescue`, `career-passengers`, `career-cargo`, `career-company`, `career-captain`, `career-posting`, `career-balance` (`tests/unit/`; the economy simulation is `tests/unit/helpers/work-economy.js`).
  Browser: `tests/e2e/career-work.test.js` (the loop end to end, resume, crash and repair, tow, the target to a dock
  with no job, Fuel & weight), `career-cargo.test.js` (a load carried aboard at home and out at a cabin dock, paid
  on the last piece, a reset under way; the work tests lay a float against the dock with
  `tests/harness/alongside.mjs` and wait for the slip; pictures: `node tests/harness/cargo-shots.mjs`)
  and `career-hangar.test.js` (buying, the fit in the physics, the Sea Eagle flying a job, saving, an Otter save of
  types loading as a fleet with the Sea Eagle flown as C-GFLT, a second Beaver and Sea Eagles to the full hangar of
  five with their registrations, Fly on a row, the fleet after a reload; other modes
  untouched; the menu showing the aircraft flown in its paint, paused and after a reload), `career-goal.test.js` (the goal line, the logbook totals, a reload), `career-look.test.js` (the default look bit for bit, the Sea Eagle's model and the Beaver back from it bit for bit, paints bought, worn and
  saved and shown behind the menu after a reload, the hangar on a phone), `career-windsock.test.js` (a windsock on
  the dock, turning with the wind, gone with its terrain, hidden with the wind off). Screenshots `career-board-*`, `career-objective-*`, `career-slip-*`, `career-crash-*`,
  `career-hangar-*` at 1280x720 and 844x390.

#### 4.18.1 Special jobs (PLAN 1.2 row WF, PLAN 1.5)

About one card in four is a special job (in the code a job with a `skill` part). The card has its own icon and tag
(`board-view.js`, class `wk-skill`: "Scenic tour", "Supply run", "Water bomber", "Rescue") and a note on its second
line. Everything else is the usual loop: accept, fly, the slip. There are no new menus. These jobs are what the
old missions became; their people and places come from the missions service (4.15).

- **Which cards.** `board-model.js` `withSkill` uses its own seeded draw
  (`mixSeed(seed, dock, round, place) ^ SKILL_SALT`), so every other card stays as it was.
  - Each card except the first and the specials becomes a special job with chance `SKILL_CHANCE` (0.25).
  - The kind is picked from those the dock can offer (`skill-wiring.js` `boardSkills`, of `BOARD_SKILL_KINDS`:
    `scenic`, `supplyrun`, `bomber`). A rescue is never drawn this way: it is a card only when a distress call
    reaches a dock (4.18.3).
  - A plan that fails (no shore for a pier, no ground for a fire) leaves the card a plain job.
  - Plans are cached by job id and seeded from it (`SKILL_PLAN_SALT`), so a reload gives the same job.
- **Scenic tour** (`kind: 'passengers'`). Sightseers are flown past the sights `planSights` finds on the way
  (`skill.points`, each with `seen`).
  - The sightseers' comfort (`missions.smoothness`) is followed every frame in the air, and every graded
    landing costs comfort.
  - A toast reports each sight shown and each bumpy landing ("Bump! The sightseers wince (-6)").
  - The score is the comfort left.
- **Supply run** (`kind: 'supply'`). An urgent load (`OUTPOST_GOODS`) for an outpost pier with no cabin.
  - The pier is looked for off a shore 2.2 to 6 km from the board's dock and built with `sim.world.addDock`
    (4.7) while the job is held; it has a name of `OUTPOST_NAMES`.
  - The job's target is the pier's berth, `OUTPOST_BERTH_M` (24 m) out from the pier's middle: the deck ends 13 m
    out, so an aircraft stopped on the marker lies a wing's length clear. UNLOAD shows at rest within
    `OUTPOST_STOP_M` (32 m) of it.
  - The score is the landing before the stop.
- **Water bomber** (no load). A fire on land 2 to 6 km from the dock, on ground 25 to 240 m high
  (`ctx.world.addFireDrop`, `js/core/fire-drop.js`, 4.23).
  - Scoop on the step, then DROP (the action button) over the fire. The fire's strength is
    saved with the job, so a reload carries on.
  - The job ends by itself when the fire is out (`isDoneByItself`): the pay comes by radio, the slip shows, no
    UNLOAD and no dock.
  - Pay: `BOMBER_BASE_USD` ($150) plus `BOMBER_PER_KM_USD` ($25) for each km from the dock to the fire, times the
    level's factor. The score is 100 with one drop, 75 with two, 50 from three on.
- **Rescue** (`kind: 'passengers'`; only from a distress call at a dock, 4.18.3). One to three survivors adrift
  in a skiff or waiting on another dock, shown by `showSurvivors` (`survivors-wiring.js`).
  - The survivors are the job's target from the moment it is taken. Land, taxi up and stop (within 60 m of the
    skiff, `atPickup`; within `RESCUE_DECK_STOP_M`, 40 m, of a dock's berth): they come aboard by themselves, the
    engine stopped meanwhile, and only when they are in is the load aboard (`SURVIVOR_KG` each).
  - The drop-off is the nearest dock, or a village within 1.6 times that distance (`rescue-model.js` `dropFor`).
    There a float must lie against the deck: they get out by themselves, and UNLOAD shows once they stand on it.
  - Paid like passengers over the whole route (dock, survivors, drop-off) times `RESCUE_PAY_FACTOR` (1.5), plus
    `RESCUE_CALL_OUT_USD` ($60). No tip.
- **Steps** (`skill-model.js`).
  - `nextStop(job)` is the next sight, the pier's berth, the fire, the survivors, or the destination.
    `stageOf(job)` is how many steps are done.
  - The work task's map target, line-of-sight marker, HUD chip and objective panel follow `nextStop`.
  - `isAtJobEnd` offers UNLOAD only once every step is done.
  - `skill-view.js` draws a map ring for each stop still to come (sights numbered).
- **Pay** (`pay-model.js`).
  - A scenic tour or a supply run pays `SKILL_PAY_FACTOR` (1.25) times as much, on the length of the whole
    route (origin, the steps, the destination), then times the level's factor.
  - The special job's tip replaces the landing tip: `SKILL_TIP_MAX` (30 %) of the pay times `(score - 50) / 50`,
    clamped to 0..1. A score of `SKILL_TIP_FROM_SCORE` (50) or less gets no tip. None after a rewind.
  - The slip's lines: "Scenic tour", "Supply run", "Fire out" or "Rescue flight"; then "Smooth flying (93)",
    "Smooth landing (88)" or "Few drops (75)" (line id `skill`); then the streak and the fuel as before.
- **Saved** with the job: `work.job.skill`, `job.landingScore`.
  - The sights seen, the people aboard, the fire's strength and the comfort survive a reload.
  - A rewind takes them back to what they were at that moment, with the job (the fire burns as strong as it did
    then, the water in the tank is a `sim.addRewindState` state of `skill-wiring.js`); it costs the tip.
  - A saved special job whose skill part is damaged is dropped (`validSkill`).
  - Without the missions service, boards have no scenic tours and nobody is drawn; a saved job still flies
    (sights count at once, a pickup is made on the "stopped near" rule, `stoppedNear`).
- **Tests.**
  - Unit: `tests/unit/career-skill.test.js` (the draw, the plans, the steps, the score, pay and tip, the
    objective, the card, saving) and `missions-skills.test.js` (the service's models).
  - Browser: `tests/e2e/career-skills.test.js` completes each kind and checks the target, the objective, the
    slip's lines and the streak. It takes phone screenshots to `tests/artifacts/skilljobs/`.

#### 4.18.2 Weather and wind bonuses (PLAN 1.2 row WG, piece 10)

A card drawn in rough conditions pays more and says why in one short reason, first on its second line in a pale
sky blue (`.wk-bonus`): "gusty at the destination: +15 %", "fog: +20 %", "fog, after dark: +30 %". The pay on the
card includes it. There are no new menus.

- **The conditions** (`outlook-wiring.js`, through the services, never an import). For each card, the first time it
  is drawn while working: the wind service's `report()` (mean and gusts over open water) and `sampleAt` at the
  destination's berth 3 m over the water (the shelter of the land included), and from it the part across the
  destination's dock (`headingDeg`; none where the destination has no dock); the atmosphere's `weather()` (the one in force or coming
  in), `weatherChanging()`, `minutesToDark()` and `phase()`. With Wind Off or a feature missing those parts read as
  still air, clear and a standing clock.
- **Kept** with the journey, by card and destination (`outlook-model.js` `keptKey`: `jobId>destId`; a posted card dealt another destination is looked at anew): `work.outlook = { round, cards: { key: conditions } }` (`cardConditions`), the
  last `WEATHER_KEPT_CARDS` (40) cards seen, saved once per board drawn. Cards are posted on played time (4.18,
  *Boards*) and a card's id is its own, so `round` is always 0 (`outlook-wiring.js` `KEPT_ROUND`; a save made when
  boards were drawn anew at each delivery starts afresh once). A reload, a rewind, the weather clearing or the wind
  dropping change nothing on a card already drawn. A board asked for through
  the service while not working uses the kept conditions and keeps nothing new.
- **The bonus** (`outlook-model.js`, pure; numbers in `config.js`, `WEATHER_*`). One wind reason, the biggest that
  applies, judged at the destination (the open-water wind times how much of it reaches the berth): gusty (gusts of
  18 kt or more, 4 kt over the mean) +15 %, strong (14 kt or more) +10 %, a crosswind of 10 kt or more across the
  dock +10 %. The sight: fog +20 %, haze +10 %. The light at the estimated arrival (3 min plus the route at 2.9 km
  a minute): a night flight or back after dark +20 %, twilight now (dusk or dawn) +10 %. A change of weather
  blending in +10 %. They add up to `WEATHER_BONUS_MAX` (+30 %). The card names one reason, or the two biggest in
  short ("fog, gusty"). Wind Easy (at most 8 kt) never earns a wind bonus; Clear and Midday (the clock standing)
  earn nothing, so the default game pays exactly as before.
- **Pay.** `job.bonus = { share, usd, reasons, text, label }`, `usd` a share of the card's own pay (so specials, skill
  jobs and Work Easy scale it). `pay` stays the pay without it; `offeredPay(job)` is what the card shows. The slip's
  second line is `{ id: 'weather', label: 'Fog, gusty +30 %', usd }`; the tip and the streak stay shares of `pay`.
  A rewind costs the tip, never the bonus. Saved with the job; a damaged bonus is dropped and the job kept.
- **Balance** (PLAN 1.2, "Balance"): with Wind Real, Weather Changing and a day cycle about two cards in three carry
  a bonus, +18 % on average, some 8 % of the money.
- **Tests.** Unit: `tests/unit/career-outlook.test.js` (every reason, the lee, the cap, the words, the board, specials
  and skill jobs, the card, the slip, keeping and saving). Browser: `tests/e2e/career-weather.test.js` sets the wind
  and the weather through their services: no bonus in a calm, clear midday; fog and a gusty wind put one on every
  card of the next board (and none on a board drawn before); clear skies and a reload keep it; the slip's line.
  Phone screenshots (844x390, Small and Medium text) to `tests/artifacts/bonus/`.

#### 4.18.3 Events on a work flight (PLAN 1.5)

Things happen on a work flight, not often. There is one setting, **Events** (Off / Rare / Normal, default Rare;
`set.events`), which is the difficulty option for all of them (PLAN rule 11).

- **Legs and the roll** (`events-model.js`, pure). A leg begins when the aircraft has been in the air for
  `LEG_AIRBORNE_S` (3 s) after a berth and ends at the next berth. Each leg has one seeded roll (the journey's seed,
  the leg's number, `EVENT_SALT`): the chance of an event is `EVENT_RATES` (Off 0, Rare 0.18, Normal 0.36), and its
  kind comes from `EVENT_SHARES` (`call` 0.3, `dockCall` 0.2, `rough` 0.3, `leak` 0.2; a leak is no event at Fuel
  & weight Off, where nothing is burnt). The first two legs of a journey and the two legs after every event are
  quiet. An in-flight event comes after 40 to 110 s in the air. A reload or a rewind gives the same event.
- **A distress call in flight** (`call`; `events-wiring.js`, `rescue-wiring.js`, `survivors-wiring.js`). Survivors
  are planned 1.2 to 6 km away (`rescue-model.js` `planRun`: a skiff adrift through `missions.planPickup`, or
  people on a dock) with a drop-off dock; a plan that finds no place is no event. The radio card
  (`radio-view.js`, HUD slot `left`) says who and where, with TAKE and PASS (keys `Y` and `N`) for `CALL_OFFER_S`
  (40 s of flight); not answered, another aircraft takes it. A tap on the card beside its buttons hides it for that
  call in that state (6); the keys still answer and the offer still passes at its time.
  - Taken, the call is a second errand beside the job in the slot: the job stays aboard and stays paid. The
    survivors have the second mark (`sim.map.setMark`, 4.9, kind `alert`, red) on the HUD and the map; the card
    stays with one line and a DROP CALL button (hand it on to another crew) until they are aboard.
  - Boarding and getting out are those of a rescue job (4.18.1). When they stand on the drop-off dock the call is
    done: thanks in a toast, a logbook entry of type `rescue`, the event `rescue:done` with `paid: false`. It is
    not paid.
- **A distress call at a dock** (`dockCall`). At the next berth the board has one more card, a paid Rescue job
  (4.18.1; `skill-model.js` `rescueJob`), and a toast says so. It stays until it is taken or a delivery starts a
  new round.
- **A rough engine** (`rough`) and **a fuel leak** (`leak`) are started through the aircraft service
  (`startTrouble(kind, roll)`, 4.13), which has all of their flight physics, sound and warnings. The work game
  keeps the service's record in the save (`work.trouble`, given back with `setTrouble` at a task start) so a
  reload does not mend anything.
- **The mechanic** (`mechanic-wiring.js`; the man and his launch are the missions service's `showMechanic`, 4.15).
  With a leak the action button offers REPAIR $60 (`REPAIR_LEAK_USD`) at rest at any dock, home, cabin or outpost
  pier, and CALL MECHANIC $140 (`CALL_MECHANIC_USD`) on open water with the engine off and slower than 2 m/s. The
  launch has the second mark (kind `help`, pale blue) while it is far off. When he has closed the cowling the
  service's `repair()` mends the leak; then he fills the tank, charged at `FUEL_USD_PER_KG` on top. As a tow, it
  charges what money there is, down to $0. A toast says what was paid and to press START. At a dock with the
  aircraft lying off it and the engine dead (the leak keeps it from starting on the water), the words follow the
  missions' line (`float-words-model.js` `floatWords`, one rule for every party at a dock): "The mechanic is coming
  down to throw you a line", "The mechanic is pulling you in with a line: hold still", never "1 m to go" while the
  pilot can do nothing. Too far off for his line (6 m), the action button offers CALL MECHANIC instead
  (`callOutAction`: he leaves the deck and comes out in his launch) and the words say so. A reset or a rewind ends
  his scene. The work tab's action (`work-task.js` `actionFor`) puts his call-out first, and at a job's end with a
  leak offers REPAIR whenever nothing is left to unload.
- **Tests.** Unit: `tests/unit/career-events.test.js` (the roll, the rates and shares, quiet legs, what is saved),
  `career-rescue.test.js` (the plan, the drop-off, the texts), `aircraft-trouble.test.js` (4.13) and
  `missions-mechanic.test.js` (4.15). Browser: `tests/e2e/career-events.test.js` (the Events setting; a call in
  flight with its radio card, taken, the red second mark, no pay; survivors on a dock and adrift in a skiff coming
  aboard and getting out, the logbook entry; the leak mended from the launch and at a dock, with what is charged);
  `tests/e2e/career-events-mark.test.js` (a call taken in flight with a job aboard: the red mark on the HUD, clear of
  its boxes, ahead and behind, and on the nav map with the survivors off it; desktop and a phone held upright, 4.9).

#### 4.18.4 Coast Air, the company (PLAN rows 55, 59, 60, 64, 66)

The work game's own company, **Coast Air**: the player gives aircraft of the fleet (4.18, *The fleet*) to captains,
who take jobs off the same boards the player reads and pay the player a share while the player plays.

- **Captains** (`company-model.js`, `captain-model.js`, pure; numbers in `company-config.js` `CAPTAIN`). The Work
  tab's third view (Board | Hangar | **Company**) lists the free aircraft (owned, not flown, no captain:
  `freeAircraft(hangar, busy)`); Assign gives one to a new captain, free, `CAPTAIN.MAX` (3) at most
  (`assignBlock`: `'full'`, `'unknown'`, `'flown'`, `'busy'`). Names come from `PILOT_NAMES` by the journey's seed,
  never one in use; ids are `c1`, `c2`, `c3` (the lowest free). A captain starts at the home dock and is never paid
  a wage. No failures and no fuel; a flight that is not in the world never crashes (it was flown ahead of time and
  checked, *Every leg is a whole flight*); an aircraft wrecked in the world is lost (*A wreck is a loss*). The
  aircraft keeps its own registration. Buying an aircraft still flies
  it at once, so the one flown before becomes free.
- **The choice** (`captain-model.js` `decide`, the same for every captain and for step 3's flown captains). At a dock
  with nothing under way, at the time the last leg ended (`waitUntilS`), a captain looks at the dock's board as it
  is posted then (`board(dock, atS)`) and takes the job that pays best of those it can do: a transport
  (`isTransport`: passengers or freight with a load, a scenic tour; no fire, drop, rescue or berthless work), to a
  dock the player has found (`world.found`), whose ferry **for the type of its aircraft** is known both ways
  (`legKm(facts, a, b, type)` asks `facts.routeKm(from, to, type)`: that type's route table, or the traffic's worker
  for other pairs, 4.26, *Routes per type*; a pair no ferry of that type flies is skipped, so a Sea Eagle captain
  never takes a job to a dock a Sea Eagle cannot fly to and back from, and its leg's km is its own way's), that
  fits the type's seats and kg (`fitsType`, `PLANES`). Ties: the pay, then the shorter ferry, then the job id. **Its flight must fly** (PLAN row
  64; `flightFor`, `world.flightOf`): the options are gone through in that order, and the first whose whole flight
  (below) ends moored at the job's dock is taken; a job whose flight goes round, crashes or runs out of time is
  passed over for every captain of that type, always, and stays on the board for the player (the flight is the
  type's own: a Sea Eagle's leg is planned with the Sea Eagle's planner and flown with its body and its pilot's
  numbers, 4.26 *Per type*). With no job for it
  there it ferries empty to the nearest found dock (ferry km, then id; of the `FERRY_SCAN` 12 nearest) whose board
  has a job it can take now and that its whole flight reaches (the flights from that dock on are not asked for
  then: `chooseJob(..., ahead)`). The ferry leg keeps that job's id (`forJob`): another captain looking for a dock
  to ferry to leaves it out (`reservedBy` in `company-model.js`), so two never fly empty for the same job. With
  none anywhere it waits `WAIT_S` (120 s) and looks again.
- **Deterministic** (`company-model.js` `advanceCompany`, `captain-model.js` `changeDueS`, `settleCaptain`). The
  same journey, docks and played time give the same legs. Each change of a captain (a leg ends, the unloading is
  over, the next leg is chosen) has its own played time; the company settles the changes of all captains one at a
  time in the order of these times (of equal times the lowest id first), so a frame, a Turbo frame and one long
  step give the same result. A board, a route or a whole flight not known yet (worked out in the background) is
  asked for again after `RETRY_S` (3 s, `retryS`), but the choice is still made for the time it was due and the leg
  begins then; until it is known no later change of any captain is settled either. So how fast the background is
  changes neither what a captain takes nor when: with a slow worker, or none, the captains fall behind for a moment
  and then catch up, each change at its own played time. A whole flight is a pure function of its two docks and the
  aircraft type (4.26, *Whole flights*), so it is the same on every device. The one thing outside this is the
  aircraft in view (*In the world*): what the player sees ends a leg. Checked: `career-flights-determinism.test.js`
  (three captains, three hours: steps of 1/60 s, 2.7 s and 900 s, the worker at once or late by up to three leaps:
  the same legs, deliveries and company to the dollar), `career-balance.test.js`, and in the browser
  `tests/e2e/career-flights.test.js` (the real worker, one made 400 ms late, and no worker at all).
- **The shared board** (`board-claims-model.js`, `journey-wiring.js` `postedJobs`, `boardOf`, `accept`; 4.18,
  *Boards*). A captain reads the player's cards at that dock (`boardAt` with the same seed, rounds and capacity),
  less the player's own job, the cards taken, the distress call and the weather bonus (`outlook` null: nothing is
  kept). A card taken is **claimed**: `company.claims = { ids }`, by a captain (the job it takes) or the player
  (`accept`). A claimed card is gone from every board, cannot be accepted, and no other captain sees it. A claim is
  forgotten once its slot has posted the next card and no choice still to come can meet it (`pruneClaims` with
  `isOver` at the choice horizon: the clock, or the earlier time an idle captain still chooses for). Taken back part
  way, handed back or lost, a job is released and is on its board again while its slot still posts it.
- **Every leg is a whole flight** (PLAN row 64; `captain-model.js` `legTimes`, `captainNow`, `stepCaptain`). A
  captain is an agent like the player: its leg is not a timer but the real flight from the mooring off the first
  dock to moored off the far one, flown ahead of time by the traffic's pilot on the core's flight model in the
  traffic's worker (4.26, *Whole flights*; `world.flightOf(fromId, toId, type)` is the traffic's `ferryFlight`).
  The leg keeps the flight's length and marks, `flight: { s, rollS, airS, finalS, waterS }` (s from the mooring:
  moored again, the take-off run begun, the lift-off, the final begun, the touchdown), so its times are the
  flight's own: `LOAD_S` (30 s, a job) + `flight.s` (+ `tourS`, a scenic tour's round of its sights at `CRUISE_KT`,
  spent in the cruise), delivered then and paid, then `UNLOAD_S` (30 s). An empty ferry has no loading or
  unloading. `captainNow(captain, type, clockS, trackAt)` gives the phase (`dock`, `depart`, `cruise`, `arrive`,
  `due`, `unload`, `idle`), the **step** within it (`load`, `taxi-out`, `takeoff`, `cruise`, `final`, `taxi-in`,
  `due`, `unload`, `idle`: `flightPhase`), the time of the whole flight it is at (`trackS`, `trackTimeS`: 1:1 but
  for a scenic tour's slower cruise) and where the flight's track puts the aircraft then (`at`, `x`, `z`,
  `headingDeg`: `trackAt` is the traffic's `ferryFlightAt`). With no track at hand (the session's flights are kept
  for 120 pairs; a leg restored from a save asks for its flight again) the place is the leg's docks, and in the
  cruise a straight line's guess marked `placed: false`: never shown. Each leg starts when the last one ended
  (`waitUntilS`), however long the step. A measured flight takes 400 s + 20.8 s a km of ferry (the median 13 min:
  82 s to the lift-off, 499 s in the air, 179 s from the touchdown to moored), where the timer of row 60 gave 240 s
  beside the cruise. Where no traffic feature runs, and for a leg saved before row 64, the timer still stands in
  (`timerFlight`: `DEPART_S`, the cruise, `ARRIVE_S`).
- **Asked ahead** (`company-wiring.js` `warmNext`). From `WARM_AHEAD_S` (240 s) before a leg ends, the wiring works
  out what the captain would choose at the far dock at that time, which asks the worker for those flights. The
  choice itself is made at its own time from the same facts; this only makes them known sooner.
- **The pay.** The job's pay as the card shows it to a captain: the Work level's pay factor and the special
  factor, no weather bonus, tip or streak, no upgrade. The player keeps `CAPTAIN.SHARE` (25 %, `shareOf`), paid
  on delivery through `journey.earn(share, 'company')`; the captain's 75 % is only counted (`grossUsd`). The
  company keeps its own clock, `clockS`, which only goes forward: `company-wiring.js` adds the `physics` events'
  time (the player's own steps) while the work game flies and the aircraft is not a wreck, with captains or none
  (the boards post on it). So nothing is earned
  while the game is closed, on the pause menu or any menu, on the crash or result screen, or in a cinematic, and
  Turbo, which runs more simulation frames per drawn frame, runs the company as fast as the world, with no cap.
  Played time is handed over once a frame (`advanceCompany(company, dt, world)`; `world`: over, docks, board,
  found, routeKm, typeOf, sightOf, holdMaxS).
- **Measured** (`career-balance.test.js`, `tests/unit/helpers/work-economy.js` `playCaptains`: a synthetic coast
  whose ferry km is the route table's fit, 1.054 x berth-to-berth km + 1.87, and whose flights take the measured
  times, `LEG_FLIGHT_FIT`: 400.2 s + 20.83 s a km, from `node tools/measure-leg-flights.mjs --every 20`, 764 real
  flights; 20 journeys, 6 h, Beaver captains beside a player in a Sea Eagle with every upgrade). On Normal the
  player makes $11,206 an hour ($11,443 with boards drawn anew at each delivery; Easy $14,782 against $14,458: the
  test holds the two within 3 %). One captain pays the player $582 an hour (5.2 %; the captain's pay $2,327; by the
  timer of row 60 it was $808), three $1,621 (14.5 %; the test holds under 50 %); on Easy $709 and $2,116. A Beaver
  ($4,000) pays back in about 6.9 h. With 2, 3, 5, 8, 12 docks found one captain pays $85, $120, $183, $291, $399 an
  hour and is idle 57 %, 25 %, 3 %, 0 %, 0 % of the time: with two docks found few cards go to a found dock. With
  every dock found a captain's time is 45 % at the docks, taxiing, taking off and landing, 44 % in the cruise with
  a load and 13 % flown empty; it delivers 4 jobs an hour. Of the 764 real flights 2 went round (0.26 %, both of 4
  to 6 km) and none crashed or ran out of time: those routes are not flown by a captain.
- **Take back** (the card's button, or Fly on that aircraft in the Hangar, `fly` in the service). The captain stops
  at once (`takeBack`, `stopCaptain`): a job under way goes back on its board (while its slot still posts it), the player gets 25 % of the part
  already flown (the job's pay x 25 % x the fraction of the cruise flown; nothing while loading), the aircraft is
  free again and its aircraft in the world goes. The note says "Erik hands back Beaver C-GFLA · your share of the
  part flown +$31".
- **A rewind takes all of it back** (PLAN row 69). The company is part of the journey, and the journey is rewind
  state (4.18, *A rewind takes the whole world back*): after a rewind the clock, every captain's leg, the claims,
  the earnings, the money they paid in, an aircraft given or taken back since, and a loss since are those of the
  moment gone back to, and the boards post from that clock. Because the captains are a pure function of the journey
  and the played clock, they do the same again: a captain paid since is paid once when its delivery comes again, at
  the same played time for the same money, and it chooses the same next leg (`career-flights-determinism.test.js`:
  rewinds at odd times, in frames of 1/60 s and 2.7 s, give the same company to the dollar). In the wiring
  (`company-wiring.js`) one more `sim.addRewindState` state keeps which traffic aircraft is which captain's and on
  which leg (`visuals`), and on `rewind` the company and the traffic are made to agree (`agreeWithTraffic`): the
  time not yet handed to the model is dropped, what the wiring worked out for the undone future is forgotten, and an
  aircraft of a captain who is not there at that moment is taken out of the world. The session's whole flights
  (the worker's answers) are kept: they are facts about the coast, not state.
- **The notes.** A delivery is a toast, "Coast Air: Erik delivered 4 passengers to Fossli Landing · your share +$54"
  (`NOTE_S` 4 s, kind good), the event `company:delivered`, and `career:money` with reason `'company'`; the HUD's
  money chip is redrawn on `career:money`, so it shows the pay the moment it comes. Assigning says "Erik flies
  Beaver C-GFLA for Coast Air from Home dock".
- **The Company view** (`company-menu-model.js` `companyModel`, `company-view.js`, `css/career.css` `.co-*`). A line
  "Coast Air · 2 captains · your share $540", the old save's note (below) for the session, a line with a Dismiss
  button per aircraft lost (*A wreck is a loss*), the intro while no captain flies (its last sentence: "Rarely, in a
  strong crosswind, a captain wrecks an aircraft near you: that aircraft is lost."), a card per captain (name; type and registration; what they do now, by the step of the leg's
  flight, `statusText`: "Loading 4 passengers at Fossli Landing for Seal Harbour", "Taxiing out at Fossli Landing
  for Seal Harbour", "Taking off from Fossli Landing for Seal Harbour", "Flying to Seal Harbour · 3 min", "Landing
  at Seal Harbour", "Taxiing to the mooring at Seal Harbour", "Unloading at Seal Harbour"; flown empty: "Taxiing out
  empty at Home dock for Seal Harbour, where there is work", "Taking off empty for Seal Harbour, where there is
  work", "Flying empty to Seal Harbour for work · 4 min"; "Waiting for work at Home dock"; "Job $216 · your 25 %
  $54"; "Your share so far $540 · 10 jobs"; Take back), then "Assign a
  captain · n of 3" with a row per free aircraft and its Assign button, or "No free aircraft. Buy one in the
  Hangar." or "Three captains fly for Coast Air. Take an aircraft back to assign another.". Upright on a phone
  (390x844) each card is the pane's width, its Take back button a full-width row under it. The view is drawn when
  opened and after each action: the menu stops the clock, so nothing in it changes meanwhile. The Hangar's row of
  a captain's aircraft says "Captain Erik flies it for Coast Air. Fly takes it back."
- **In the world** (`company-visual-model.js`, pure, and the traffic service, 4.26; never an import). With Air
  traffic not Off, a captain's leg near the player (within `VISUAL.SHOW_M`, 4.5 km, of where the leg puts it) is
  shown as a traffic aircraft kept for the company (`spawn(plan, { look, registration, keep: true, tag:
  'company:<captain>', seed, massKg })`): the model of its type (`companyLook`: `modelOf(type)`; a captain's Sea
  Eagle is a Sea Eagle) in the paint the hangar's scheme gives that type (`wornColorsOf(paint, type)`), with the
  aircraft's registration. The traffic flies it as that type (4.26, *Per type*: its body, its pilot's numbers, its
  engine's sound, its shape on the water and in a collision), on the whole flight flown for that type
  (`ferryFlight(from, to, type)`; `type` also in every `planFerrySoon` spec and `ferryRouteKm`), and the map layer
  draws that model's silhouette (`mapList` gives `model`). It starts **where the leg's flight is** (`wantedStart`): moored off the first dock while loading
  (`{ kind: 'moored', waitS }`: the flight's own plan, `ferryFlightMoored`), else at the place, height and heading
  the flight's track has at this moment (`{ kind: 'track', tS }`: the plan cut there, `ferryFlightFrom`, 4.26:
  taxiing out, lined up, climbing, in the cruise, on the final, taxiing in; never in the take-off run, the first
  80 m of the climb, the last 50 m of the final, the flare or the rollout: it is then put a moment later; in the
  air never nearer than `POP_MIN_M`, 1.4 km, to the player: no pop-in). Never from a guess: with no track at hand
  nothing is shown. **Why a live pilot and not a replay.** In view the aircraft is flown live by the traffic's
  pilot on the same plan the worker flew, from the track's own state, at the worker's mass (`massKg`), so in a calm
  it flies the worker's flight again (measured from a cut in the taxi: within 20 m of the track all the way, moored
  3.5 s before the track's time) and still gives way to the player, goes round and holds, as the traffic does; a
  replay of the track would fly through the player. The price: what is seen can end a few seconds off the track
  (an aircraft sent on from the mooring where it landed turns round first and runs about 5 s behind: 200 to 300 m
  in the air; a wind bends a live flight, the worker flies in a calm), so in view the leg follows what is seen
  (`sightOf`, below) and the map draws the aircraft seen. **In a wind** (more than `VISUAL.CALM_MS`, 0.5 m/s, at
  either dock of the leg now: `inWind`) the worker's calm flight is not flown again in view: flown live in a real
  8 m/s wind its take-off and landing lay across or down the wind and it was wrecked in the landing run (2 legs
  of 4 measured). The aircraft then flies a ferry planned into the wind as it is now, asked of the traffic's
  worker in the background (`wholeFerry`), from where the leg is (`windStart`, pure: moored before the take-off
  run, that far along the cruise, at the start of the final while `ARRIVE_SHOW_LEFT` of the arrival is left;
  nothing in the take-off run or late in the arrival), and the leg ends when that aircraft has moored. Measured
  with Wind "Real" (5 to 9 m/s, 8 legs in view): a leg whose landing into the wind lies near its dock ended 1 to
  28 s after the flight's time; one that must land from the far side and taxi 900 m back ended 160 to 240 s after
  it (inside the hold); no aircraft went and came again; one of the 8 was wrecked in its landing run in a 7 to
  9 m/s wind 60 degrees across the only lane (the traffic pilot's limit, 4.26: that aircraft is lost, *A wreck is a
  loss*). A captain at a dock with no flight under
  way (waiting for work, or unloading) is shown **moored** there with the engine off (`wantedStart` gives `{ kind:
  'parked', dockId }`, `parkedAt`): the wiring plans a ferry from that dock, keeps only its moored start
  (`VISUAL.PARK_WAIT_S`) and puts the aircraft at the ferry's mooring spot, off the berth, so the player's berth
  stays free; when the next leg begins the same aircraft is given that leg's flight from there. Every company
  aircraft at a dock moors at that one spot, so an aircraft is never put on the water within `MOORED_APART_M`
  (40 m) of another company aircraft (`placeFree`; before this rule two captains waiting at one dock were put
  into each other and the first was wrecked): the second shows when the spot is free. Not covered: an aircraft
  that arrives while another lies at the mooring taxis to the same spot (see PLAN row 65, known gaps). Its
  flight is a **ferry** (4.26). **No flight is planned or flown on the page's thread**: the leg's whole flight and
  its plan came from the traffic's worker when the captain chose (`legFlightOf`: used only while its length is the
  leg's own, `TRACK_FITS_S`), and the cut from it is cheap. Moored off the dock it flew to, it is given the next
  leg's flight from there (`nextFlightFor`: the loading left to wait out, or, found there once the flight has left
  the mooring, that long ago: it starts at once). One that went round is given a way back to the final, asked in the background (again every 15 s from
  farther on, six tries in all, then it flies on and goes). Beyond `HIDE_M` (6.5 km) it goes and the leg is only
  the leg again (`shouldHide`; not while the leg's own place is still within `SHOW_M` of the player, so an
  aircraft that flies a wide way round into a wind never goes and comes again elsewhere). **The leg and the aircraft agree** (`sightOf`, the hook step 3 drives): an aircraft in view that
  moors at the leg's dock ends the leg then, even early; one still flying there holds the end up to `HOLD_MAX_S`
  (380 s) past the leg's time (a flight in the world can take longer than the worker's: it gives way and goes
  round). In the browser test an aircraft that came into view in the cruise landed, moored and ended its leg within
  40 s of the flight's time. What
  is seen tells of the leg under way only: an aircraft moored while it unloads, or parked, says nothing, so it never
  ends the next leg (`sightOf` is null for a delivered leg and a parked aircraft; `settleCaptain` uses the sight for a
  leg still flown, once). A reset clears traffic within 600 m: the aircraft is then shown again where
  its leg is now. A rewind puts it back where it was (4.26, *A rewind*). A wreck is not: its captain went with it (*A wreck is a loss*). Air traffic Off shows none; the legs and the pay are the
  same either way. Kept aircraft do not count toward the traffic's density, and take no numbers from its random
  series, so the traffic the player meets is unchanged.
- **A wreck is a loss** (PLAN row 66, the owner: "If a plane is wrecked on such improbable occasion, then I'm losing
  a plane..it should come as a notification to me"; `company-loss-model.js`, pure; `company-loss-wiring.js`,
  `company-loss-view.js`; numbers and words in `company-config.js` `LOSS`). The traffic tells of every wreck with
  the event `traffic:crash` (4.26). When the wreck is a captain's aircraft in the world (`company-wiring.js`
  `onWreck`: the traffic id of a visual), at that moment and whatever the player's own aircraft does:
  `loseAircraft(company, hangar, captainId, facts)` takes the aircraft out of the fleet for good (`hangar-model.js`
  `removeAircraft`: never the one flown; the other aircraft keep their ids and registrations; upgrades and paint are
  the hangar's and stay), takes the captain out of the company (its place is free: `c1` is given again), does
  **not pay the leg under way**, not even a share of the part flown (a take-back pays that; a wreck does not), and
  keeps the leg's job **claimed** (it is not released as a take-back's is: a card with people who were in a wreck
  does not go back on a board; the claim is forgotten when its slot posts the next card, as any). What was paid
  before stays (`earnedUsd`, the money). It is saved at once. **Only an aircraft in the world can be lost**: a leg
  far from the player has no aircraft, only the whole flight that was flown and checked ahead of time, and
  `traffic:crash` for any other aircraft changes nothing. **A rewind to before the wreck brings it back** (PLAN row 69:
  the fleet, the captain and its leg are the journey's, the aircraft in the world the traffic's; the card and the
  "Lost:" line go, and a chase of it is on again); a rewind to a moment after the wreck keeps the loss. **A
  collision with the player** in the air wrecks both by the traffic's rule (4.26): the captain's aircraft is lost
  too (`byPlayer`: cause `'collision'`), and Rewind on that crash screen brings both back; given up, the loss stands. On the water the
  captain's aircraft is a solid the player strikes ("Struck a floatplane"): the player is a wreck, the captain's
  aircraft is not, and nothing is lost. **What is told** (`wreckFacts(event, from, to)`): what the traffic's pilot
  was doing (`doingOf`: its plan's kind and phase as `moored`, `taxi-out`, `takeoff`, `flying`, `landing`,
  `taxi-in`, `arrived`) and the dock of its flight it was leaving or coming to (a collision: the nearer of the
  two). **The loss** is kept with the company, `losses: [{ n, type, registration, captain, cause: 'wreck' |
  'collision', doing, place, unpaid, atS, told }]` (the last `LOSS.KEPT`, 5). **The card** (`createLossNotes`): the
  first loss not told yet shows as a small card in the HUD's `card` slot (where the pay slip goes: under the task
  card, at the edge on an upright phone, never the centre), red edge, "Coast Air · aircraft lost", then `lostText`:
  "Ragnhild wrecked Sea Eagle C-GFLA landing at Gannet Cove. The aircraft is lost and its job is not paid." or
  "Ragnhild's Sea Eagle C-GFLA was wrecked in a collision with your aircraft near Gannet Cove. The aircraft is
  lost.", then "Tap to close". Only while the work game flies (`counting()`: never over a menu, the pause or the
  crash screen), and it stays until it is tapped (`sim.ui.tapToClose`): no other message replaces it, so it cannot
  be missed; `told` is saved, so a loss that came just before a menu, a crash screen or the game closing is told
  when play goes on. **The line**: each loss is a line in the Company view, "Lost: Sea Eagle C-GFLA, wrecked landing
  at Gannet Cove" (`lostLine`; a collision: "..., wrecked in a collision with your aircraft near Gannet Cove") with
  a Dismiss button (`dismissLoss(n)`), kept through reloads until dismissed; opening the Company view counts as
  told (`tellAll`). An aircraft bought while a loss is listed never takes its registration
  (`lostRegistrations`, `buy(hangar, id, taken)`). **In the world** the wreck is left to the traffic (`letGo`, not
  `remove`): it lies where it is for 90 s (25 s out of the detail range) like every traffic wreck and then goes;
  a wreck is not solid, and no company aircraft is put within 40 m of it meanwhile (`placeFree`), so nothing
  appears in its place at once and the mooring is free again after that time. With the last spare aircraft lost
  the Company view is the one with no captain (the intro, "No free aircraft. Buy one in the Hangar.") and the
  line; with the only aircraft of a type lost the goal line names that type again (`nextGoal`).
- **Nav map** (`company-map-view.js`, `company-map-model.js`, `mapList` in the wiring; numbers in `COMPANY_MAP`):
  each captain's aircraft as the silhouette of its model along its heading with the captain's name, at any
  distance: where its aircraft in the world is, else where its flight's track puts it now (taxiing off the dock, in
  the climb, on the way, on the final: never a straight-line guess; with no track at hand in the air it is not
  drawn), and the whole way of the flight as a dashed line in the company's sea green (`ferryFlightPath`; a
  straight line to the leg's dock with no track). Only while working. **Seen at a glance** (PLAN row 71; the owner
  could not find two captains on the large map: the mark was 13 px with a dark line that ate its colour, the name
  small and printed over the next one's). The mark is 18 px across (the traffic's 15, the player's own 18) in sea
  green `#3fe3bd` with a dark edge 2 px wide all round, so it stands on water, forest and snow: solid in the air,
  dark inside on the water, as the traffic's. The colour is the company's alone: not the player's white, the
  traffic's pink, the chase's blue, the target's yellow or the HUD's cyan. The name stands on a dark plate with the
  colour as a bar at its left and a thin edge, right of the mark (left where the right would leave the map). The
  plate of a captain at a dock (no flight under way) stands a row lower, under the dock's own name, so the two read
  together as "at this dock"; plates that would cover each other (two captains at one dock, two aircraft close
  together) are stacked one under the other, never printed over each other (`placePlates`, pure). An aircraft
  within 10 px of the map's edge or off the map is the map's to show: a disc on the rim with the captain's tag
  (4.9). Every captain's entry has `shortcut` and `tag` (`captainTag`: the fewest first letters of the name that no
  other captain's begins with, "J", or "Si" beside a "Solveig"), so each has a button in the map's title bar that
  centres the map on it and makes the map follow it (4.9, *The pilot's other aircraft*).
  The same entries are the company's in the map's list of aircraft (`sim.map.addAircraft`, 4.9;
  `company-chase-model.js` `fillMapAircraft`, pure): id `captain:<id>`, the captain's name, the type and
  registration, and the place of its aircraft in the world (`traffic.place`, `live`) or, with none, of its track
  (its height and speed too; `live` false), so the pilot can pick a captain at any distance (off the map by its
  tick on the rim) and fly to it: the chase goes on when the aircraft comes into the world (4.5 km) and when it
  leaves it (6.5 km). When the aircraft is lost (a wreck) the wiring ends its chase as one of a wreck
  (`sim.map.aircraftLost`). Measured by a flight to a far captain (`tests/harness/chase-captain.mjs`): in a calm
  the aircraft comes into the world 4.4 to 4.5 km from the player, 1 m from the track's place when it is in the
  cruise and 57 m from the dock's place when it is moored (the map shows a captain with no flight at its dock, the
  aircraft lies at the mooring off it). **In a wind** the aircraft in the world flies another flight than the track
  (above): in a 6 m/s wind it came into the world 2.1 km from where the map showed the captain and 2.3 km from the
  player, and the map's mark and the chase's marker go there in one step (not closed: PLAN row 67).
- **Saved** inside the journey as `work.company` (`restoreCompany`, `COMPANY_VERSION` 3: `{ v: 3, clockS, earnedUsd,
  jobs, captains: [{ id, name, aircraftId, dock, leg, legs, jobs, grossUsd, shareUsd, waitUntilS, retryS }], claims:
  { ids }, notice, losses }` (`losses`: *A wreck is a loss*; a save without them has none, the version is the same), a leg `{ kind: 'job' | 'ferry', n, from, to, km, startS, deliveredS, job, forJob, flight: { s,
  rollS, airS, finalS, waterS }, tourS }`: the money follows the saved marks, so a load never changes when a leg
  under way ends; the track is not saved, it is flown again in the worker when asked. A save of row 60 (`v: 2`,
  `isCaptainSave`) is read as it is: a leg under way has no flight, goes on by the timer it began with
  (`timerFlight(leg.km, type)`) and ends when it would have; every leg begun after the load is a whole flight.
  `retryS` is 0 after a load; claims saved with a `round`, by a build that drew boards anew at each delivery, are dropped). A captain with a bad
  id, an aircraft the fleet does not have, the aircraft flown, or an aircraft held twice is dropped; three at most.
  Every assign, take back and delivery is saved at once.
- **Old saves** (a company with `pilots`, before captains: `isOldCompany`, `convertOldCompany`). Read once, as the
  journey loads: each pilot's Beaver becomes an aircraft of the fleet with its registration (`addAircraft`), and the
  pilot becomes a captain flying it from the home dock (`placeAtHome` at the wiring's start); the hire price comes
  back less the Beaver's $4,000 (`OLD_HIRE_USD` 12,000, 18,000, 25,000: $8,000, $14,000, $21,000). A pilot the fleet
  of 5 has no room for leaves and the whole price comes back. The run under way is not paid; the company's clock and
  its earnings so far stay. One note after the load (`company.notice`, a toast of `CONVERTED_NOTE_S` 9 s when the
  work game first flies, kept in the Company view for the session): "Coast Air has changed: your pilots' Beavers
  C-GFLA and C-GFLB are now yours, flown by captains Erik and Ingrid. You keep 25 % of the pay of each job.
  Refunded: $22,000."
- **Tests.** Unit: `tests/unit/career-captain.test.js` (the choice and its ties, transport only, found docks only,
  the type's fit, routes not known yet and the choice still made for its own time, the empty ferry and its
  reservation, the wait, leg times, the clock in small and Turbo-sized steps, sight and a sight that says nothing of
  the next leg, take back part way, the save, the claims; a leg with its flight's own times and steps, the marks
  and the timer, a flight that does not fly passed over, a flight in the background waited for and the choice made
  for its own time, a scenic tour's round in the cruise, where the track puts it, a leg of row 60 restored),
  `career-flights-determinism.test.js` (above), `career-posting.test.js` (slots and rounds, card ids,
  each card drawn alone, destinations dealt out: never two cards to one place, every place served),
  `career-company.test.js` (assign and its blocks, names, claims, changes settled in the order of their played time,
  a choice waiting for the background, delivery and the share, take back, old saves converted, the Company view and
  notes; sight, where an aircraft starts, parked, the next flight), `career-work.test.js` (an old journey with pilots
  converted), `career-menu.test.js` (the note of a board whose cards are all taken), `career-goal.test.js`,
  `career-company-loss.test.js` (an aircraft out of the fleet and what stays, what a wreck is told by, the loss with
  two captains, nothing to pay, the last spare aircraft and the goal, the words, telling and dismissing, the
  registration not taken again, the save, a save of before with a leg under way, damaged losses),
  `career-balance.test.js` (the rates above; the same legs however the played time is cut and however slow the
  background; boards on played time against boards per delivery), `traffic/ferry-*.test.js`. Browser:
  `tests/e2e/career-company.test.js` (no free aircraft, one free, assign and the job gone from the player's board, a
  job paid with its note and the money chip, the pause menu stopping the clock, Turbo 4x, a rewind taking the pay
  and the clock back and the job paid once when played again, no time on a wreck, a reload, take back part way and the job back on its board while posted, Fly
  taking an aircraft back, the boards posting on played time and held still in a menu, the player's claim with a
  hand-back, an old save converted once; with Air traffic on, the captain's aircraft kept with its registration and
  the player's paint, shown again after a reset and a rewind, a job's whole leg flown in sight from mooring to
  mooring, a waiting captain moored off the home dock clear of the player's berth and the same aircraft then
  taxiing out), `career-flights.test.js` (three captains for 46 minutes with the worker, a worker 400 ms late in
  steps of 30 s, and no worker in steps of 10 s: the same legs, deliveries and money; far from the player nothing
  in the world while the leg is in the air for the map, then the aircraft coming into the world in the cruise where
  the track is, landing, moored and the leg ended then), `career-work.test.js` (the cards posted at the played time after a delivery; after a crash and a
  rewind the job taken before that moment is aboard and not on its board, the clock back; given up it is back on it).
  Unit, PLAN row 69: `career-state-versions.test.js` (the comparison, a version only when the state changed, a
  frozen record taken as a value, a restore), `career-world-rewind.test.js` (with the real models: deliver, rewind,
  deliver pays once; a captain paid once and the same journey again; an aircraft lost and back once; a card taken
  by the captain or the player, not both; the marks that stay), `career-flights-determinism.test.js` (rewinds at odd
  times). `career-rewind.test.js` (PLAN row 69, the journey: money, a purchase, a captain and a job after the moment all
  taken back, the save and the export equal to that moment; the card had once and marked; two rewinds in a row;
  deliver, rewind into the unloading, deliver: paid once; a dock found and not found; a crash rewound; a rewind over
  a slot's posting; across a menu visit and from the pause menu; right after a reload) and
  `career-rewind-world.test.js` (with Air traffic on: an assignment and a take back undone, an aircraft that came
  into the world since taken out, a captain paid once and choosing the same leg again, Turbo, an aircraft wrecked on
  the water and one wrecked by the player back in the fleet and in the world exactly where it was, the card and the
  chase). `career-wreck.test.js` (with Air traffic
  on: a captain's Sea Eagle with a job aboard wrecked in its take-off run by a solid put ahead of it: out of the
  fleet, the captain gone, the money unchanged, the card off the board, the loss saved, the HUD card, nothing left
  to take back or fly; a wreck that is no captain's changes nothing; the wreck there for its time and then gone;
  the card not over a menu and back after it; a rewind to after the wreck; a reload with the card again and a tap;
  the Hangar and the Company view with its line; then a Beaver with the next registration wrecked in the air by the
  player's own aircraft: lost at once, back after the rewind, lost again and given up: the card, both lines, Dismiss). Screenshots `career-company-free-*`,
  `career-company-captain-*`, `career-company-old-save-*`, `career-wreck-card-*`, `career-wreck-hangar-*`,
  `career-wreck-company-*`.

### 4.19 Time of day and weather: `sim.service('atmosphere')`

Provided by `js/features/atmosphere/` (may be `null`): PLAN 1.4. A game clock moves the sun (and at night
the moon) along a path; four kinds of weather change the sky of the hour. The feature owns `sim.env.sky`
and `sim.env.fog` and nothing else; the wind and the sea stay with the wind feature.

```
time()                       -> hours on the game clock, 0 (inclusive) .. 24
setTime(hours)               puts the clock there (wrapped into 0..24) -> false for a non-number
rate()                       -> game hours per real hour of flying (24 = a day per hour); 0: the clock stands
setRate(gameHoursPerRealHour)   negative counts as 0 -> false for a non-number
weather()                    -> 'clear' | 'haze' | 'overcast' | 'fog': the weather in force, or the one coming in
setWeather(kind, { seconds })   blends to it over `seconds` (default 20; 0 at once) -> false for an unknown kind
weatherChanging()            -> true while one weather is still blending into the next
daylight()                   -> 0 night .. 1 full day: what the feature wrote to sim.env.sky.daylight
phase()                      -> 'night' | 'dawn' | 'morning' | 'day' | 'golden' | 'dusk'
minutesToDark()              -> real minutes of flying until dark (the sun 4 degrees down); 0 in the dark;
                                Infinity while the clock stands by day
visibility()                 -> metres one can see level at the aircraft's height (5% contrast left; at most 50,000)
override({ time, weather, rate })   each optional. Fixes them until clearOverride() or the end of the task
clearOverride()
overridden()                 -> true while an override is in force
```

- **Settings** (Settings tab, persisted as `set.time`, `set.daylength`, `set.weather`):
  **Time of day** Morning / **Midday** / Golden / Dusk / Night / Cycle; **Day length** 30 min / **1 h** / 3 h
  (real time for 24 game hours; the row shows only with Cycle); **Weather** **Clear** / Haze / Overcast / Fog /
  Changing. The defaults (bold) are the picture the game always had, and with them the feature writes nothing
  to `sim.env` at all: the Midday sun is the core's default sun, Clear changes nothing to the last bit
  (unit-tested), and at start-up nothing is written. Nothing here makes flying harder unless chosen (PLAN rule 11).
- **The sun's path** (`sun-model.js`). A tilted circle, as the real sun's: built from the core's default sun
  direction, which is where the sun stands at 12:00, and the length of the day (`SUN.halfDayH`: sunrise 05:30,
  sunset 18:30). It rises in the east-north-east, passes through the north-north-west at 24 degrees and sets
  in the south-west (a southern fjord). The fixed choices are clock times: Morning 08:30 (sun 15 degrees up),
  Midday 12:00, Golden 17:00 (8 degrees), Dusk 18:30 (on the horizon), Night 22:00.
- **The clear sky** (`sky-model.js`, numbers in `config.js`). Six keys by the sun's height (the y of its unit
  vector): the day (the core's default sky, read at start-up, so its haze follows the graphics quality), golden,
  dusk, twilight (4 degrees down), the hand-over (9 degrees down) and night. Between two keys the sky is a
  straight blend of every colour and light value; `sunColor` is dimmed toward dusk for the bloom, and
  `daylight` falls 1 / 0.8 / 0.45 / 0.15 / 0, so cabin windows, dock lamps and boat lights come on at dusk.
- **Night** is moonlit, dark but flyable. A full moon stands opposite the sun: it rises as the sun sets and is
  18 degrees up at midnight. Once the sun is 9 degrees down, `sky.sunDir` points at the moon instead: at that
  sun height (the hand-over key) the disc colour, the direct light and the dusk glow are all zero, so the change
  of direction shows nowhere. From there the "sun" of `sim.env` fades in as a pale blue-white disc with cool
  direct light (intensity 0.75 against the day's 2.8), shadows and glitter on the water; the fill light stays at
  0.22 and the sky at a dark blue, never black. The aircraft's, the boats' and the cabins' lights do the rest.
- **The clock** (`clock-model.js`) runs only while flying (`frame` in mode `fly`): the day stands still behind
  the menu, as the flight does. While the sun is lower than the hand-over it runs `CLOCK.nightRateFactor` (3)
  times faster, so a cycle is mostly day. A running clock shows as a chip `Time 14:35` in the `top-center` HUD
  slot (steps of 5 game minutes); a clock that stands shows nothing. With Cycle the time is saved (store key
  `atmosphere`, `{ v: 1, hours }`: every 30 s of flying, when the menu opens and at the end of a task) and the
  next visit goes on from there; a first cycle starts at 12:00. A rewind takes the clock back with the flight
  (`sim.addRewindState`).
- **Weather** (`weather-model.js`). Each kind is a row of numbers in `WEATHER` (`config.js`) applied to the clear
  sky of the hour: cloud cover, a scale and an addition to the day's haze density (so Fast and High keep their
  difference), the thickness of the layer, how far sky, clouds and sun are pulled to an overcast grey, factors
  for the direct light, the disc, the fill light and `daylight`, and how far the haze colour goes to fog white.
  The greys are given for noon and dimmed with the hour by the brightness of the clear horizon, so overcast
  and fog also work at dusk and at night.

  | Kind | Sight on the water | What it looks like |
  |---|---|---|
  | `clear` | about 14 km (18 km on High) | the sky of the hour, untouched |
  | `haze` | about 4 km (5 km on High) | pale distance, softer sun, fewer clouds |
  | `overcast` | about 8 km (10 km on High) | a closed grey deck, a third of the direct light, more fill light, lamps on earlier |
  | `fog` | about 600 m | a bank 55 m thick (1/e) in the fjords: thin by 150 m, clear air and sun above 300 m |

  Fog is the core's height fog (`fog.density` 0.005, `heightFalloff` 1/55), so it lies in the fjords and
  the ridges stand out of it; `visibility()` gives the sight at the aircraft's height by the same formula. The
  nav map is not affected.
- **Blends, never pops.** A change of weather blends the numbers of one kind into those of the next with an
  ease in and out, from wherever the blend is at that moment: 2.5 s for a choice in the menu (it also runs
  behind the menu), 20 s for `setWeather` unless told otherwise, 80 s for the Changing weather. Only an
  `override` and the start of a flight cut. The time of day is a jump when it is set (a choice, `setTime`, an
  override) and otherwise only moves with the clock.
- **Weather: Changing** rolls a kind per flight (`CHANGING.weight`: clear 42%, haze 26%, overcast 20%, fog 12%;
  repeatable from the task seed) and lets another drift in every 3 to 7 minutes of flying, with a toast
  ("Fog is rolling into the fjords"). `setWeather` works under it; the next drift goes on from there.
- **Overrides** are for missions that need a look ("medevac in fog"): `override({ time: 18.5, weather: 'fog' })`
  in the task's `start`. A given `time` stops the clock there unless `rate` is given too; without `time` the
  day runs on and the clock is handed back where it got to. The settings are not touched; `setTime`,
  `setRate` and `setWeather` act behind the override and show when it ends. It ends with `clearOverride()` or at
  `task:end` (the weather then blends back over 20 s). The work game simply flies in whatever
  the settings give.
- **Events.** `time:changed` `{ hours, phase, daylight, reason }` when the clock is put somewhere (`reason`
  `'setting'`, `'set'`, `'override'`) and when the running clock enters another phase (`'phase'`), never every
  frame. `weather:changed` `{ weather, previous, reason, seconds }` when a change starts (`reason` `'setting'`,
  `'set'`, `'override'`, `'changing'`; `seconds` is how long the blend takes).
- **Cost.** A look (about 50 numbers) is computed and written only when the clock moved or a blend is running:
  nothing per frame with a fixed time and settled weather, and no allocation per frame in any case. The
  environment map follows through the core's own throttle (4.4.1): a cycle of 1 h moves the sun a degree in 10 s.
- **Wind.** Nothing here reads or changes the wind. A feature that wants gusty overcast days can listen to
  `weather:changed` or ask `weather()`.
- **Files.** `config.js` (settings, sun, sky keys, weathers, blend times), `sun-model.js`, `clock-model.js`,
  `sky-model.js`, `weather-model.js` (pure, unit-tested), `hud-view.js` (the clock chip), `index.js` (wiring).
  `css/atmosphere.css` also gives the unboxed throttle read-outs a text shadow, so they stay readable over fog.
- **Tests.** Unit: `atmosphere-sun-clock`, `atmosphere-sky-weather`. Browser: `tests/e2e/atmosphere.test.js`.
  Pictures: `node tests/harness/atmosphere-shots.mjs` (section 8).

### 4.20 Landing school: `js/features/school/`

Two tasks, the first two cards of the Lessons list (4.6): **Landing school: watch**
(`school`) and **Landing school: fly it** (`school-fly`). Both fly the same left-hand (or, where the terrain
wants it, right-hand) circuit from the water: take-off, climb, crosswind, downwind, base, final, landing, stop.
In Watch the instructor flies it with the pilot's own controls and says what it does; in Guided the pilot flies
and the instructor says what comes next and corrects gently. The choice of lesson and the School tips setting
(Many / Few) are the difficulty (rule 11).

- **Files.** `config.js` (every number), pure models unit-tested in Node: `circuit-model.js` (the legs, the
  frame `along` the landing direction from the touchdown point and `cross` toward the circuit side, the track
  to join a leg, the path height), `site-model.js` (where), `phase-model.js` (the phase machine both lessons
  share), `autopilot-model.js`, `coach-model.js`, `caption-model.js` (the message queue), `lesson-model.js`
  (chip words, the result); views `lesson-view.js` (the caption line, the phase chip), `circuit-view.js`
  (buoys, gates, the map layer); `school-task.js` wires them to the task runner; `index.js` registers. Styles
  in `css/school.css`.
- **The circuit.** 800 ft (244 m) high, the downwind leg 1,100 m out, a 1,500 m final on a 4.5° glide path
  (about 500 ft/min at 63 kt), the crosswind turn 1,000 m past the touchdown point, the take-off run from 450 m
  before it. From abeam the touchdown point the height comes down evenly to the top of the glide path;
  `remainingM` measures the way still to fly, so the path runs on smoothly through turns started early.
- **Where, and the wind.** `chooseCircuit` tries up to 90 points of deep water 0.5 to 5 km from home and, at
  each, landing directions straight into the wind first, then up to 30° either side (any direction below 3 kt
  or with the Wind setting Off): a 650 m lane of water 90 m wide and at least 2.5 m deep, and the whole flight
  path clear of the ground by 60 m (half its height when low) across a swath. Left-hand first, right-hand if
  only that fits. Nothing found: a circuit 900 m north of home (`school:planned` `found: false`). The plan is
  made on the first update, after the wind feature has rolled this flight's wind on `task:start`; then
  `ctx.placeOnWater` puts the aircraft at the start of the run facing the landing direction. The lesson lands
  into whatever wind the Wind setting gives and changes no setting; the wind chip shows the wind, the map the
  circuit.
- **Phases** (`PHASE_IDS`). `prepare` (flaps 15, at least 3 s) → `takeoff` (full power) → `rotate` (55 kt,
  nose to 8°) → `climb` (above 8 m; 70 kt with flaps 15, flaps up at 200 ft, then 80 kt clean) → `crosswind`
  (the turn starts a turn radius plus 4 s early, 25° bank) → `downwind` (level off at 800 ft, power to cruise,
  80 kt) → `abeam` (along ≤ 0: power back, flaps 15, 70 kt, down the path) → `base` (flaps 30 once on the base
  track and wings level, 63 kt) → `final` (bank at most 15° once lined up) → `flare` (below 6 m) → `rollout`
  (on the water: idle, stick back) → `stopped` (under 2 m/s). `goaround` from final when still 15 m up 200 m
  past the touchdown point, or 160 m off the line inside 400 m; it climbs straight ahead and joins `climb`.
  Landing on the water from any circuit phase goes to `rollout`; a bounce from `rollout` to `flare`. Each exit
  is measured on the flight, so the machine follows a pilot who flies the circuit a little differently.
- **Cues** (`CUES`): a line on entering a phase and a few on events (on the step at 30 kt, flaps up, level-off,
  flaps 30, lined up, slow down), with words for each lesson: Watch "Abeam the landing spot: power back, flaps
  15", Guided "Turn left to 180° for downwind". Each is said once per pass through its phase.
- **Autopilot** (Watch, `ctx.autopilot`, the same command a pilot gives). The track to fly turns toward the
  leg in proportion to the distance off it (0.15°/m, at most 30°; on final 0.3°/m, 25°), the heading allows
  for the wind (crab), the bank is 2° per degree of heading error, at most 25° (15° once lined up on final),
  and rolls in at 12°/s. The climb holds the attitude that holds the speed; a path holds a vertical speed that
  slews at 0.4 m/s²; the power holds the speed from a feed-forward share (47% level, 30% descending, 23% on
  final) and the lever moves at most 20%/s. The flare aims for a sink that shrinks with the height and only
  ever brings the stick back; 15% power until 0.3 m. It touches down at 40 to 160 ft/min, grade A.
- **Taking over.** In Watch the action button reads TAKE OVER. The pilot touching the controls (`pilot:input`,
  5: the throttle lever or W/S, the flaps, the stick or keys held past 0.3 for 0.25 s) also takes over:
  autopilot off, Guided from there, "You have control"; the input of that frame goes through, so a flaps press
  moves the flaps. In Guided the button reads SHOW ME: the instructor takes it back ("I have control: watch").
- **Coaching** (Guided, `RULES` in priority order): stall, too slow (stall + 5 kt), steep bank (over 40°), full
  power, idle power, flaps, fast (7 kt over), slow (5 kt under), low (15 m), high (20 m), line-up (22 m off the
  centreline on final), track (20° off after 8 s in a phase). A fault counts once it has lasted 1.5 s; the most
  important one is offered when the screen has been quiet for 2.5 s (Few: 7 s) and the same one was not said in
  the last 10 s (Few: 22 s). Words: "A bit fast: ease the throttle back", "Too low: add a little power",
  "Line up: you're right of the centreline", "Turn left to 270°".
- **On screen.** One caption line under the wind chip's row (`.school-cap`, a widget of the HUD's `card` slot, where
  the objective panel would be; the lesson shows none; a tap hides it until the next line), fading in and out, each line 2.6 to 6 s by its length, cut short after 2.2 s when
  another waits; corrections with an amber edge. The phase chip in the top-center slot ("Downwind 800 ft ·
  80 kt"; left out below 900 px wide, where the wind chip fills the slot). The target marker on the next turn. The nav map draws the circuit dashed, the current leg in cyan,
  the lane in yellow and the touchdown point. In the world: six pairs of buoys along the touchdown zone and four
  gates down the glide path. In Watch the instructor's stick display (`ctx.coach`).
- **The end.** Stopped on the water, the lesson waits up to 4 s for `landing:graded` and completes with the
  grade (A · 95), sink, speed, distance off the centreline and who flew ("the instructor", "you, from
  downwind", "you, all of it"). The flight log's grade toast stays quiet in both lessons (4.14).
- **Rewind.** `sim.addRewindState` keeps the phase, its time, the cues said and the level-off; after a rewind
  the captions and the coach start afresh and Watch primes the autopilot from the flight again. A crash shows
  the crash screen with its debrief and Rewind 30 s, as in any task.
- **Service** `sim.service('school')`: `status()` → `{ lesson, phase, leg, along, cross, heightM,
  targetHeightM, speedKt }` or null. **Events** `school:planned` `{ x, z, headingDeg, side, found }`,
  `school:cue` `{ id, phase, lesson }`, `school:advice` `{ id, text, phase }`.
- **Tests.** Unit: `school-circuit`, `school-phases`, `school-coaching` (the geometry and the site, the phase
  machine with its cues and targets, the coaching rules, the messages, the autopilot's limits, the result).
  Browser: `tests/e2e/school.test.js` (Watch to a stop with grade A or B inside 270 s, in calm air and in a
  12 kt wind landing into it; the narration in order; taking over by key, flaps and stick, and back; Guided's
  advice for too fast, too low and off the centreline on final; a crash with rewind and debrief).
  Screenshots `school-{desktop,phone}-{takeoff,downwind,map,final,guided-advice}.png` at 1280x720 and 844x390.
### 4.21 Turbo: `sim.turbo`

The time fast-forward (owner's requests: "coast to a place faster without flying faster"; "turbo only runs while i
keep turbo button pushed. Turbo stops once i release the button"). Core: `js/core/turbo-model.js` (pure,
unit-tested), `js/core/turbo.js` (setting, button, key, hold, auto-off, `sim.turbo`), the loop in `js/core/main.js`
(`updateSim`, `stepWorldMotion`), the chase camera in `js/core/camera.js` (`stepChaseCamera`), `css/turbo.css`.
What Turbo is, in the owner's words: it fast-forwards the whole game, "like speeding up time itself"; the aircraft at
50 knots still flies 50 knots, the picture just goes faster. Something that takes a minute takes 7.5 s at 8×.

```
sim.turbo.rate()        -> 1 | 2 | 4 | 8: simulation frames per drawn frame, as chosen
sim.turbo.actual()      -> the measured rate (frames run per drawn frame, smoothed over about 0.6 s of real time; it starts at the rate chosen)
sim.turbo.press()       hold TURBO down, as the button and the T key do: 2x at once, then up the hold steps (below),
                           or a note why it cannot run
sim.turbo.release()     let go of press(): back to 1x at once (unless the button or the key still holds it)
sim.turbo.held()        -> something holds TURBO down (the button, the key or press())
sim.turbo.set(rate)     -> null when done, else why not: 'off' (the setting) or an auto-off reason (below). For tests
                           and scripts: the rate stays until an auto-off rule, off() or a release of a hold.
                           Any number becomes the largest rate at or below it; 1 (or less) is always allowed
sim.turbo.off(reason)   back to 1x; a reason (a key below, or a text of your own) is shown as a toast
sim.turbo.blocked()     -> the reason Turbo could not engage now, or null
sim.turbo.enabled()     -> the Turbo setting is On
sim.turbo.rates         [1, 2, 4, 8]
sim.turbo.holdSteps     [{ heldS: 0, rate: 2 }, { heldS: 1, rate: 4 }, { heldS: 2.5, rate: 8 }]
```
- **Hold to run.** Time runs fast only while the TURBO button (a finger or the mouse, held down) or the **T** key is
  held. Pressing gives 2x at once; held on, the rate steps up with real time: 4x after 1 s, 8x after 2.5 s
  (`holdSteps` in `defaultTurboConfig`, `heldTurboRate`; `turboHoldTick(dt)` is called once per drawn frame by
  `updateSim`, so the steps follow real time whatever the rate). Letting go returns to 1x at once, and so does
  anything that may swallow the release: `pointercancel` or `lostpointercapture` on the button (the pointer is
  captured, so a finger sliding off still ends there), the window losing focus (`blur`), the page hidden
  (`visibilitychange`), the menu opening, the setting turned Off. The button and the key count as one hold: it ends
  when the last of them lets go. There is no tap: a click does nothing.
- **How.** A drawn frame normally runs one simulation frame of its real dt (input, the fixed 120 Hz physics steps that
  fit, the task update, physics events, `frame(dt)`, then `stepWorldMotion(dt)`). With Turbo at N it runs up to N such
  frames in a row, each exactly an ordinary one: **more steps per drawn frame, never a bigger step**
  (`runTurboFrames(dt, io, cfg)` in turbo-model.js, the step scheduler; the rate is read again after every frame, so a
  release or an auto-off stops the drawn frame at once). The aircraft flies at its real speed (IAS, GS, rpm and the
  engine note are what they are at 1x) and everything that moves in the world goes N times as fast with it:
  `plane.time` and the wind's gusts and drift, the swell (its clock is `plane.time`), `ctx.time` and the missions,
  every `frame(dt)` listener (the atmosphere clock and the HUD clock chip, wildlife, the windsocks, the work game, the
  flight log), and everything `stepWorldMotion(dt)` moves once per simulation frame: the propeller, the clouds, the
  ripples, the shader clock `uTime` (swaying trees, strobes, beacon), the particles (spray, wake foam, fire smoke and
  embers) and the **chase camera**. Only the pacing of work stays on real time: drawing, terrain uploads, the HUD's
  refresh, the frame budget, the menu orbit, toasts and the hold steps. `renderFrame` moves nothing by itself:
  with the loop frozen (`sim.debug.setRealtime(false)`) drawn frames show a paused world; `advance()` and
  `sim.debug.frame()` move it. The golden trajectories are untouched (Turbo is 1x there), and a flight flown at 4x is
  bit-identical to the same frames flown at 1x (`tests/e2e/turbo.test.js`).
- **The chase camera stays with the aircraft.** It eases toward its place behind the aircraft by 1-exp(-5 dt) (its aim
  point by 1-exp(-10 dt)) once per simulation frame, with that frame's dt (`stepChaseCamera`), and the drawn frame only
  shows where it is. It used to ease once per drawn frame on real time while Turbo moved the aircraft N frames: a
  camera that eases at rate r trails a target moving at v by about v/r, and with N simulation frames per drawn frame the
  aircraft moved N times as far per real second, so the camera fell N times as far behind: at 91 kt, 24.8 m behind at
  1x, 33 m at 2x, 51 m at 4x and 87 m at 8x (the aircraft shrank to a quarter of its size on screen), and caught up again
  over a second when Turbo let go. That was the "it goes forward, becomes smaller, and comes back". Now the camera
  after a drawn frame at N is exactly the camera after the same N frames flown at 1x, so the aircraft keeps its place
  and size on screen at every rate, on engaging, on every step up and on letting go (`tests/e2e/turbo-camera.test.js`).
  A reset (a task start, `sim.debug.reset`) puts the camera behind the aircraft at once (`camInit = false`): at its
  place and aiming at its aim point (6 m ahead, 1.2 m up) as it would settle, since drawn frames do not ease it.
- **CPU budget.** After each simulation frame the loop asks `turboWantsAnother(framesRun, rate, elapsedMs, dt)`: never
  more than the rate, and another frame only if it is expected to finish within 40 % of the real frame time
  (`budgetShare`, at least 4 ms). Each frame's cost grows with dt, so a slow phone gets fewer frames per drawn frame
  and the game runs slower than chosen instead of freezing (no spiral: the budget grows with the frame time too). The
  button then shows the rate chosen in its label and the rate measured below ("TURBO 8×" over "2.6×").
- **Auto-off** (`turboBlockReason`, checked after every simulation frame while Turbo runs, and before each hold step;
  most urgent first). The pilot gets a toast "Turbo off: …". A rule cuts the hold too: holding on keeps 1x, and the
  pilot lets go and presses again to carry on (and is told why if it still cannot run):

  | Reason | When | Note |
  |---|---|---|
  | `crash` | crashed (also the `crash` event) | crashed |
  | `water` | on the water, or not yet flying (`plane.flying`); also `touchdown` | on the water |
  | `engine` | `sim.aircraft.engine.running` false (also `aircraft:engine`) | engine failure |
  | `stall` | `plane.stall` | stall warning |
  | `fuel` | `aircraft:fuel-low` since the last reset; on engaging also `fuel().state` not `'ok'` | low fuel |
  | `low` | below 300 ft above the ground or the sea under the aircraft | below 300 ft |
  | `terrain` / `descent` | the straight path 4, 8, 12, 16 and 20 s ahead (with the vertical speed) comes within 300 ft of land / of the sea | terrain ahead / descending low |
  | `target` | the navigation target shown (4.9) within 1 km, or reached within 60 s at the present ground speed | approaching target |
  | `action` | a new action comes up on the action button (`ui:action`) | action ready |

  Dropped silently (also cutting a hold): the menu opening, a reset, a task start or end, a rewind, a cinematic
  starting (`cinematic:start`, the drop replay: its clock is its own, 4.23). A press that cannot
  engage Turbo shows why instead ("Turbo works in the air only", "Turbo: climb above 300 ft first", ...) and stays cut
  while held. Turbo always starts at 1x.
- **On screen.** TURBO is a button at the top of the power read-outs beside the throttle (`#b-turbo`, first in
  `.thr .rd`), at least 68 x 44 px so a thumb can hold it, which is also the indicator: dimmed, "TURBO" over "HOLD"
  at normal time; while held, "TURBO" over the rate ("2×", "4×", "8×") in the caution colour (amber `--caution`, apart
  from the lemon-yellow navigation target) over dark glass, with a glow (class `on`;
  `held` while something holds it), "TURBO 8×" over the measured "2.6×" when the device cannot keep up. There it is
  under the left thumb on a phone, left of the stick zone and clear of the throttle track, the flaps, the action
  button and the crowded top bar (`tests/e2e/turbo.test.js` checks both sizes). Holding it selects no text, opens no
  iOS callout or context menu and scrolls nothing: `touch-action: none`, `user-select: none`,
  `-webkit-touch-callout: none`, `preventDefault` on `pointerdown` and `contextmenu`. Key **T** (held; key repeat is
  ignored). Setting **Turbo: On / Off** (store key `set.turbo`, default On); Off hides the button and the key does
  nothing.
- **Events.** `turbo:changed` `{ rate, reason }` on every change, each hold step included (`reason` null when chosen,
  let go or dropped silently).
- **Tests.** Unit `tests/unit/turbo-model.test.js` (the hold steps, every rule and its limit, the look-ahead, the
  budget, the label) and `tests/unit/turbo-scheduler.test.js` (N frames of the same dt, twice N fixed physics steps,
  the cap by the budget lowering the rate instead of enlarging a step, a release or leaving flight mid-frame).
  Browser `tests/e2e/turbo-camera.test.js`: straight and level through 1x, press, 2x, 4x, 8x and release, every drawn
  frame: camera distance and the aircraft's size and position on screen within 0.25 %, 0.5 % and 1 px of 1x (measured:
  0.07 %, 0.1 %, 0.08 px), the camera offset identical to the 1x flight at the same moment, IAS within 1.5 kt, rpm the
  same, simulated time and the clock N times the real frame time; and a sequence of drawn frames at 844x390 around
  each change saved in `tests/artifacts/turbo-seq/` with `frames.json`, to be looked at in order. Browser `tests/e2e/turbo.test.js` (4 frames per drawn frame bit-identical to 1x and to
  `sim.debug.advance`, the clock 4x, every auto-off rule in flight, the budget and the measured rate; holding the
  button with the mouse and holding T: the ramp on real frames, 1x on release, no tap; a rule cutting a hold until it
  is pressed again; pointerup, pointercancel, lostpointercapture, blur, a hidden page and the menu letting go; the
  setting; screenshots `turbo-hud-phone.png`, `turbo-hud-hd.png` with TURBO held at 4x, the button's size and its
  touch styles).

### 4.22 Picking up where the player left off, and resetting

Core: `js/core/session-model.js` (pure, unit-tested), `js/core/session.js` (wiring, the Settings row), `css/session.css`.

**What is saved** (all through `sim.store`, prefix `ff.`):

| Key | Owner | What |
|---|---|---|
| `set.<id>`, `ctl`, `q`, `snd`, `res` | settings (4.8) | every menu setting (Text size is `set.textSize`, Resolution `res`) |
| `session` | session.js | `{ v: 1, camera, mapBig }`: the camera view (0 chase, 2 wide; a 1, the cabin view that was removed, reads as 0) and the large map. Not the pilot's turn of the view (4.25): a new load starts behind the aircraft. An older record may also hold `task` and `flight` (a free flight); both are ignored |
| `task` | core | the lesson picked in the Lessons list |
| `map`, `mapr`, `mappos`, `mapsize` | nav map (4.9) | map shown, its zoom (radius), where the panel was dragged, the size it was dragged to (upright and sideways) |
| `career` | work game (4.18) | cabins found and the journey (money, job, pose, fuel, hangar, events, ...) |
| `flightlog` | flight log (4.14) | the logbook and landing grades |
| `atmosphere` | atmosphere (4.19) | the clock with Cycle |
| `landmarks` | landmarks (4.24) | landmarks found |
| `best.rings` | ridge run | best time |
| `backup` | devicemove (4.27) | `{ v: 1, at, keys }`: the progress this device had before the last import, for Undo |
| `set.moveCode`, `set.moveSpeed` | devicemove (4.27) | the export's Code size and Speed as last chosen on this device (settings of the device, though not in the Settings list) |
| `perf` | perf overlay | the `?perf` switch |

**The flight itself** is the work game's journey, saved by the career feature (4.18: at every berth, purchase and
delivery, on pause and every few seconds of flight). The session record is saved every 10 s of flying (real time),
when the menu opens, at every task start, and when the page is hidden (`visibilitychange`) or closed (`pagehide`).

**Coming back.** At the next visit the menu opens as always (a tap is needed anyway for sound, full screen and
tilt), with the aircraft the journey flies behind it in its paint (4.18), on the Work tab, whose Start button says **Continue work** once a journey exists: the game goes on where the
journey stands. A lesson is never continued: it starts again from its beginning when it is picked in the Lessons
list. The camera view and the large map come back at once; the map's zoom and place were already saved.
Missing, damaged or other-version data is read field by field and falls back to "nothing saved". Keys of things the
game once had (`missions`, a free flight in `session`) may still be in an old save; nothing reads them and Reset
saved data removes them.

**Reset** (Settings tab, at the foot, the row **Saved data**): **Reset settings…** and **Reset saved data…**; above
them the buttons features add with `sim.ui.addSavedDataButton` (4.8: Export, Import and Undo the last import, 4.27).
Each reset asks first, in place of the
two buttons ("Erase everything this game saved on this device ... ?" with **Erase all** / Cancel). Reset saved data
removes every `ff.` key (progress, logbook, work and money, cabins found, records, the session, the map, settings);
Reset settings removes the settings keys only (`set.*`, `ctl`, `q`, `snd`, `res`, `perf`): Text size goes back to Small. Then `sim.store.lock()` stops
every later write (so nothing saved on the way out brings anything back), `session:reset { scope, keys }` is emitted
and the page reloads to a fresh start. Other games on the same site keep their storage.

- **Tests.** Unit `tests/unit/session-model.test.js` (the record, damaged data, the resume plan, which keys are
  settings), `tests/unit/api-store.test.js` (`keys()`, `lock()`). Browser `tests/e2e/session.test.js` (the work journey, the camera
  and the map back after a reload, a lesson not continued, damaged data, both resets with their question;
  screenshots `session-reset-confirm-phone.png`, `session-reset-confirm-hd.png`).

### 4.23 The cinematic pause and the drop replay: `sim.cinematic`

The owner's request: when a drop lands, the flight pauses exactly, a TV-style replay of about 5.6 s shows the water
hitting (or missing) the fire, and the flight resumes exactly. Core: `js/core/cinematic-model.js` (pure, unit-tested)
and `js/core/cinematic.js` (the reusable service), `js/core/drop-replay-model.js` (pure, unit-tested) and
`js/core/drop-replay-view.js` (the drop replay on it), `js/core/water-cloud-model.js` / `water-cloud-view.js` (the
water in the air, also in flight), `js/core/ground-decal-model.js` (marks on the ground), `js/core/burn-scar-model.js`
/ `burn-scar-view.js` (what the water put out stays burnt), `css/cinematic.css`, the `#cine` overlay in `index.html`; the
wiring is `updateSim` (main.js), `updateCamera` (camera.js) and `js/core/fire-drop.js` (`ctx.world.addFireDrop`, 4.6: the work game's water bomber job, 4.18.1).

```
sim.cinematic.play(spec)   -> handle { caption(mark, text), layer, skip() }, or null (not flying, or one plays already)
   spec: { durationS (1..12 real s), label ('REPLAY'), begin(from), update(clockS, dtS) -> scene seconds moved,
           camera(clockS, out) -> fills { px,py,pz, lx,ly,lz, ux,uy,uz } (false: leave the camera), end(reason) }
sim.cinematic.active()     -> one plays
sim.cinematic.skip()       end it now ('skip')
sim.cinematic.clock()      -> its clock in real seconds (0 when none)
sim.cinematic.durationS()  -> its length (0 when none)
```

**The pause is exact because the flight is not run at all.** `updateSim` asks `stepFlightOrCinematic(CINE, dt, io)`
once per drawn frame: with no cinematic it flies the frame as always (`flyDrawnFrame`: the Turbo hold tick and
`runTurboFrames`); while one plays it gives the frame to the cinematic instead and emits `frame(0)` (as the rewind
hold does). So no physics step, no change to `acc`, no input read, no task update, no `ctx.time`, no wind, swell or
mission clock, no `recordRewindPoint`: nothing of the flight moves and nothing is recorded for rewinding. A cinematic
asked for during a flying frame (the water lands inside a task update) takes the next drawn frame, and when it ends
the next frame flies on from the same state: the flight flies exactly the frames it would have flown without it (unit
test on a stand-in flight with an accumulator and a recorder; e2e: `sim.debug.snapshot()`, `acc`, the controls, the
task, the rewind history, the camera and the wind deep-equal before and after). The cinematic's clock is real time
and its own: Turbo lets go when it starts and cannot run while it plays (`keepGoing` is false).
- **The scene.** At its first frame `cinematic.js` records the view the player had (`from`: the camera's position, a
  point 120 m ahead, its up), saves the particle systems (`spray`, `smoke`, `embers`: `saveTo` / `restoreFrom`,
  typed-array copies made once), clears the spray, keeps the young smoke, fades smoke within 70 m of the camera
  (uniform `uNear`, so a camera passing through a column does not turn the screen grey) and calls `begin(from)`.
  Every frame: `update(clockS, dt)` draws the scene and returns the seconds it moved (slow motion: the particles are
  stepped by that), then the bars. `updateCamera` asks `cinematicCamera(camera)` first. At the end the particles and
  `uNear` are put back and the chase camera has its camera again, so the next drawn frame is the one the player left:
  the same camera, spray, smoke and foam (foam is not stepped meanwhile).
- **The overlay.** Letterbox bars slide in over 0.45 s and out over the last 0.45 s (`cinematicBars`); a small label
  (REPLAY, with a blinking red dot) and "Tap to skip" in the top bar; the caption in the bottom bar (a green ✓ or a red
  ✗ and a big line, `caption(mark, text)`); the HUD faded and inert (`body.cine-on`).
- **Skipping.** Any key (not a modifier, not a repeat) skips it and does nothing else: a capture-phase listener on the
  window stops it (F does not move the flaps); key releases pass, so held controls stay as held. A tap or a click on
  the overlay skips it; the overlay captures that pointer and stays (invisible) until its release, at most 0.7 s, so
  the release lands on nothing below.
- **Cancelled** (`'cancel'`; the spec's `end` still runs, so no feedback is lost) by a reset, a rewind, a task start
  and the menu opening. `sim.debug.advance` skips one first (tests fly through drops at full speed).

**The drop replay** (`drop-replay-view.js`; setting **Drop replay: On / Off**, default On, `set.dropReplay`). When
`land()` has the verdict it asks `startDropReplay({ release, impact, verdict, fire, strengthBefore, plane, onEnd })`;
on false (Off, or no pause possible) the feedback is given at once. The fire's strength is changed at the landing as
before; the replay draws the fire from `strengthBefore` (`fire.shown`, which the glow reads) and lets go of it at the
end. Everything is planned once at the start by `planDropReplay(input, groundAt)` (pure, `DROP_REPLAY_CFG`):
- *Timeline* (5.6 s, kept within 5..7). Real seconds τ map to drop seconds s (0 at the release) by a monotone Hermite
  (Fritsch–Carlson) curve: the aircraft coming up to the release at about real time (the release 0.8 s in, 0.58 s
  after the cut), the high part of the fall sped up, the last 0.45 s before the impact slowed to 0.5×, then up toward
  real time for the fire's response, and the cut back 0.22 s before the end. Slow motion slows the particles too.
- *Cuts* (`replayCameraWeight`, `replayBlackAt`). The replay opens and closes with a quick dip to black: the screen
  fades to black over 0.16 s, is all black for 0.08 s, and fades in over 0.16 s, with a hard cut in the middle (a
  black sheet in the overlay's layer, `.cine-black`, its opacity set every frame). In: from the pilot's view (τ = 0)
  to the camera beside the track at τ = 0.22 s. Out: from the orbit back to the pilot's view 0.22 s before the end, so
  the clip ends on the chase view fading in, the same frame the flight goes on from. The aircraft and its copy change
  places at the cuts, in the black.
- *The water* is drawn by `water-cloud-view.js` from `water-cloud-model.js`, both shared with the flight (below, "The
  water"). Its parcels follow the drop model's own fall (`dropAt`) and come down on the same ellipse that was scored.
- *The fire.* The fire's 96 sample points (`fireSamplePoint`, the scoring's own) split into wet and dry cells
  (`dropReplayCells`); `replayFireAt(kind, u)` gives each moment's flames on wet and dry cells, dark smoke, steam,
  embers, smoulder and wet ground. **Out:** the flames the water reaches collapse within 0.3 drop seconds (about half a
  second of the slowed replay; the flame and spark particles already up there are quenched too,
  `quenchReplayFlames`, rather than living out their time), leaving a few embers glowing on the ground for a couple
  of seconds; a thin puff of steam from the wet cells (peak 0.25 s after the impact, dying away over about 1 s,
  grey-white at alpha 0.07: never a white wall); the smoke already in the air turns grey and thins; then a few grey
  wisps smoulder from the burnt ground. The verdict ("Fire out!") comes up 0.4 drop seconds after the impact, once the
  flames are visibly out. **Partial:** the same on the wet part (quenched within 4 m of its points), the dry part
  burns on smaller with its dark smoke. **Miss:** the splash beside the fire, which burns on unchanged, and a dashed
  line across the gap from the splash to the fire with its length ("94 m"), drawn in the overlay's layer. Flames,
  sparks and embers are the embers system, smoke the smoke system (a column built up over 14 s when the replay starts,
  narrower and fainter than the live one so the fire and the water show through), steam and wisps light smoke
  particles (left alone by the thinning). Where the water came down the ground darkens over 0.8 s (a cool blue-grey
  damp stain in uneven patches) over the scored ellipse.
- *The camera* (`replayRawCamera`, `replayScenePose`). After the cut it stands beside the track 24 m past the release
  point, 34 m to the side and 4 m below the aircraft, aimed 2.5 m under it, so the aircraft flies past close and large
  (perspective does the rest: it shrinks as it flies away) and the water is seen leaving its belly. The aim then
  follows the falling water down to the fire; from just before the impact the camera **circles the fire and the
  splash** (150°, at 15° elevation, 95..320 m out: `replayFraming`) until the cut back. Of the 4 combinations of track
  side and way round, the one needing the least lifting over the terrain is used, the side the smoke drifts toward
  costing extra (so the column leans away from the camera rather than over the shot, where the ground allows;
  `planDropReplay`). **Terrain:** sampled every 1/30 s, the replay's camera is lifted to stay 30 m above the ground
  under it and to see its aim over any ridge (6 m clearance of the sightline); the lift is held and blurred, so it
  is smooth. The path is Catmull-Rom between samples and never reaches across a cut (`replayCameraAt`), and the
  pilot's view on either side of the cuts is left exactly as it was.
- *The aircraft.* A full copy of the aircraft (`plane.root.clone()`: the same geometries and materials, the real
  livery, opaque, nothing to compile) flies the pass: straight on before the release, a Hermite from the release
  position and velocity to where the aircraft is now (reached at the impact), straight on beyond; its attitude
  slerps from the release's to the present one and its propeller turns at the engine's rpm (in drop seconds, so
  slowed in slow motion). The real aircraft is hidden while the copy flies; they change places at the cuts
  (`replayPlaneShown`), so the aircraft is never seen twice or seen to jump.
- *The burn scar* (`burn-scar-model.js`, pure; `burn-scar-view.js`). What the water put out stays burnt, in the replay
  and after it, with or without the replay: `land()` records the drop's part (`burnScarFromDrop`: all of the fire when
  it is out, the wetted points of a partial hit; nothing for a miss; several drops add up). Under the fire (19 m)
  the ground is a charcoal-black stain with dark brown, a few ash flecks and a ragged edge of scorched brown grass.
  The trees where the fire was put out (all within 19 m, or within 6 m of a wetted point) are hidden (their instance
  matrix zeroed) and charred snags stand in their place (one `InstancedMesh` of at most 64: a broken trunk with bare
  branch stubs, charcoal and dark brown vertex colours, scaled by the tree's height and turned as it was); the trees
  around them are tinted scorched brown (instance colour, less farther out: to 27 m, or 14 m from a wetted point).
  - *Timing.* The fire has been burning a while, so the replay shows the scorched ground under it from the cut in,
    hit or miss (and takes it away again at the cut out after a miss). The new trunks are held back until 0.2 drop
    seconds after the impact (in the steam), then stay. A replay skipped earlier shows them at its end.
  - *How long.* For the rest of the mission (also through Keep flying after it): it goes when another task starts
    (`task:start` not `continued`) or the aircraft is put somewhere (`reset`); a rewind to before a drop takes that
    drop's part back (each part keeps the flight time it was made at). A terrain chunk drawn again near it (another
    level of detail) gets the scar again on its own trees and ground (`chunk:add`).
  - *Stains, not paint.* The burnt and the wet ground multiply the ground under them (custom blending
    `dst × (colour·α + 1 − α)`, no haze of their own): the ground keeps its light, shade and haze, and only gets
    darker. Drawn as ordinary transparent dark meshes, the generic haze (`sky.js`) whitened them: that was the
    "white paste".
  - *On the slope as drawn.* `ground-decal-model.js` builds each mark (`addGroundMark`) on the terrain grid that is
    actually drawn there (`drawnGroundStepAt`: the chunk's size over its LOD's segments), with vertices at the grid's
    own vertices and edge middles and the triangles cut along the same diagonal, so every triangle of the mark lies in
    a triangle of the terrain and is lifted only 6 cm (the logarithmic depth buffer makes polygon offset useless; a
    mark draped on `terrainHeight` floated or sank by up to a metre on rough ground). Cells reaching into the lake
    are left out.
- **Light on phones.** No new shader in flight: the burnt and wet stain materials and the snag material (with an
  instanced, shadow-casting stand-in) are compiled at load (`addWarmUpMaterials`, `addWarmUpObject`); the copy of the
  aircraft uses the aircraft's own materials; the particles are the existing systems (spray 2600, smoke 900, embers
  500); the burnt trees are one instanced mesh. The e2e test checks that `renderer.info.programs` is the same before
  and during a replay.
- **Rewind.** The replay is not in the rewind history (no frame of the flight runs). A rewind to before the release
  puts the water back in the tank and replays nothing; a rewind during a replay cancels it.
- **Tests.** Unit `tests/unit/cinematic-model.test.js` (a stand-in flight bit-identical with its history, the same
  frames after, the next frame, skip once, the clock, the bars), `tests/unit/drop-replay-model.test.js` (the timeline
  monotone with 0.5× at the impact, the cuts (black at each, short dips, nothing else dark, 5..6 s in all), the camera
  above the terrain plus margin over flat and hilly made-up terrain and the real coast, the sightline, smoothness
  (speed and acceleration limits, jumps only at the cuts), start and end at the pilot's view, the copy and the
  aircraft changing places only at the cuts in the black, the aircraft within 70 m and 20° of the aim at the release,
  the water within 30° and the fire within 40° at the impact, the orbit turning at least 100°, the side away from
  the smoke's drift, the fire per verdict (the flames out by the flame-out time, before the verdict, embers after),
  the captions, the cells against `fireCoverage`), `tests/unit/water-cloud-model.test.js` (every parcel lands on its
  planned point of the scored ellipse and they cover it, the slug's length and width, monotone paths with matching
  velocities, the tail lands later, breakup bounds, mist mostly early), `tests/unit/ground-decal-model.test.js` (the
  drawn height on the chunk's diagonal, the mark's vertices on the drawn ground, the ellipse covered, the lake left
  out) and `tests/unit/burn-scar-model.test.js` (nothing burnt by a miss, all of it by a hit, only the wetted part of a
  partial hit, drops adding up, scorched less farther out). Browser `tests/e2e/drop-replay.test.js` (a hit, a partial
  and a miss: about 6 s, caption, bars, the state after deep-equal to before, the burn scar after (none for a miss);
  skip by key and by click; Turbo; rewind; the setting Off (the scar, and the tail of the load still coming down after
  the drop is scored); no shader compiled).
  `node tests/harness/drop-replay-seq.mjs [--quality high] [--only hit,partial,miss] [--every 0.25] [--out dir]` saves
  the frames of each replay at 844x390 to `tests/artifacts/drop-replay/<take>/` and
  contact sheets `<take>-<n>.png`, to be looked at in order.

**The water** (`water-cloud-model.js`, pure; `water-cloud-view.js`; in flight and in the replay). What an aerial
drop really looks like, and the numbers used:
- *Research.* The load leaves the doors as a coherent slug of water. At drop speed the air tears it apart in two
  stages (Amorim, on aerial drops of water and retardant): the slug flattens and its leading edge is stripped into
  sheets and ligaments, which break into drops; the drops that survive shed fine mist. The Weber number
  We = ρ_air U² D / σ is about 2·10⁴ for a 0.6 m slug at 50 m/s (catastrophic breakup; drops survive below about
  12), so the slug breaks within t_b ≈ (D/U)·√(ρ_water/ρ_air) ≈ (0.6/50)·29 ≈ 0.35 s and is all drops by about 1 s.
  The largest drop that survives is d_max ≈ 12σ/(ρ_air U²): about 0.3 mm at 50 m/s and 7 mm at 10 m/s (the speed
  relative to the air once the load has slowed), so the cloud ends as rain of 1..5 mm (terminal speed 4..9 m/s)
  in a haze of fine spray (0.1..0.3 mm: 0.3..1.2 m/s, which takes up the wind's speed within about half a second).
  So: a translucent white-grey stream, a cloud elongated along the track and narrower across it, rain falling out
  at the ground from its leading edge first while the mist trails behind and above, drifts with the wind and lingers.
  Dropping higher widens the pattern and thins its coverage (USFS drop guides); plain water drifts more than
  thickened retardant. Real loads for scale: the Fire Boss (Air Tractor AT-802F on floats) carries 3,028 L and drops
  at about 100 kt; the CL-415 about 6,100 L. The game's tank is 600 L.
- *The drop model's numbers* (`water-drop-model.js`, unchanged: drag k = 0.35 /s, terminal 28 m/s): from 80 m above
  the ground at 50 m/s the fall takes 4.9 s, the water carries 117 m and comes down at 9 m/s forward and 23.5 m/s
  down; from 30 m, 2.5 s and 83 m; from 120 m, 6.5 s and 128 m.
- *The model.* The load is 110 parcels (`defaultWaterCloudConfig`). The doors are open 0.8 s (about 750 L/s), so
  the slug leaves along about 40 m of track (at most 60 % of the wet patch's length): each parcel leaves at its own
  moment and follows the drop model's fall from there (`waterParcelAt`). Each parcel is planned to land on its own
  point of the scored ellipse (a sunflower layout), and spreads out to it as the load breaks up (the spread grows
  with the breakup, 0..1.1 s): it stays a slug about 1.6 m wide at first, then widens into the cloud long along the
  track and narrower across it, and lands exactly where the scoring put the water. The parcels high in the cloud
  (the tail, the mist-laden top) lag up to 30 % of the fall time behind, so the leading edge comes down first and the
  tail rains out after it. `waterCloudBreakup` (0 slug .. 1 drops, from 0.14 s to 1.1 s) and `waterMistShare` (8 %
  of the particles, more while the slug tears) drive the look.
- *The look* (`WATER_CLOUD_LOOK`; the spray system only, about 5000 particles per drop second). The body: small grey-
  white particles left on the parcels' paths, each drifting on at a third of its parcel's speed for 0.24 s while it
  fades, so they draw short streaks (ligaments, runs of drops), not balls: a dense rope at the doors, lighter and
  wider as it tears, a see-through curtain of rain lower down. The mist: large, very faint particles (alpha 0.025..
  0.045) that lose their speed at once (drag 1.6 /s), fall at 2 m/s, drift with the air and live 2..3.2 s. Where a
  parcel comes down: a few drops thrown back up and a low mist rolling out. The splash covers the scored ellipse
  because the parcels do.


### 4.24 Landmarks found and named: `sim.service('landmarks')`

Provided by `js/features/landmarks/` (may be `null`; PLAN piece 31). The core puts the landmarks into the world
(4.7); this feature is what the pilot gets for flying to one.

```
nameOf(landmark)        -> "Skarvnes Head Light", "Wreck of the Sigrid": the name of a landmark record
kindWord(kind)          -> "Waterfall", "Sea stacks", ...
found()                 -> the landmarks found, in the order found: copies of their records plus
                           { name, what, found: true, foundAt }
isFound(id)             -> whether the landmark with that id has been found
sights(x, z, radiusM)   -> the landmarks within radiusM (at most 6 km) as sights for a tour, nearest first:
                           { kind: 'landmark', what, id, name, x, z, y } (the scenic tour's sights, 4.15, ask for these)
```

- **Finding.** In any task, while flying, the loaded landmarks are checked every 0.4 s: the first time the aircraft
  comes within the range of one (straight-line distance, so not from high above) it is found. One find per look, so two in range are
  announced one after the other.
- **A find** shows a toast ("Waterfall found: Silver Falls", 4.5 s; the logbook says how many), writes a logbook entry
  through the flight log's `record` (type `landmark`, `data: { id, kind, name, x, z }`), emits `landmark:found` (the
  record as `found()` gives it) and is saved.
- **A rewind** (4.6, the whole world; PLAN row 69) to before a find takes it back: the landmark or settlement is not
  found (`discovery-model.js` `unfind`), is off the map and out of the save at once, and the note of the find is
  hidden; flown past again it is found again (the toast, the event and a logbook entry each time: the logbook is a
  record of the flying). A `sim.addRewindState` state keeps how many finds this session had at each snapshot.
- **Saved** under store key `landmarks` as `{ v: 1, found: { "<id>": { at, site? } } }` (`site: true`: a settlement); names, kinds and places come back
  from the deterministic world. Reset all data clears it with everything else (4.22).
- **Names** (`names-model.js`, pure) come from the kind and the chunk: a root by a lattice of the chunk coordinates
  (60 roots, steps 7 and 31) with a place ending ("-nes", "-vik", ...), a ship's name for a wreck (the same roots
  on steps 4 and 7 of their own, since a ship's name has no ending to tell two apart), and the kind's
  words round it. No two landmarks within 12 km share a name (unit-tested on the real world).
- **Nav map** (`map-view.js`, a `sim.map.addLayer` layer): a diamond with the kind's sign and the name beside it for
  every landmark found, also far away where no chunk is loaded.
- **Settings** (both saved, both in the menu): **Landmark range** Near / Normal / Far (350 / 800 / 1,600 m: how
  close counts as found) and **Map landmarks** Found / All / Off (All also marks the loaded ones not found yet,
  dimmer and without a name).
- **Settlements found from the air.** A settlement (4.7: a fishing village, lighthouse station, logging camp,
  research station or fishing boat, a cabin record whose kind `siteWord` knows) is found the same way, in the same
  range, when no landmark is waiting to be found: the same toast ("Fishing village found: Heron Harbour"), a logbook entry ("Fishing village found · Heron Harbour", "Seen from the air. Dock there to open it for
  work"), `settlement:found` (`{ id, kind, name, what, x, z }`), saved in the same list with `site: true` (not
  counted among the landmarks found) and drawn on the nav map. One the pilot has docked at already is only noted
  (no toast). Docking there is still what opens it for work (4.18).
- `sighted()` -> the settlements found from the air (their cabin records), in the order found.
- `saveSummary(saved)` -> a saved record (the value of store key `landmarks`, of this device or another) at a glance:
  `{ found, sighted, lastAt (the newest find's time, 0 for none), newer (a later format) }`. Pure (4.27).
- Tests: `tests/unit/landmarks-feature.test.js`, `tests/e2e/landmarks.test.js`.

### 4.25 Looking around the aircraft: the orbit camera

The pilot swings the camera around the aircraft to see what is there (PLAN piece 34). Pure logic in
`js/core/orbit-cam-model.js` (constants in `defaultOrbitCamConfig()`), the input in `js/core/orbit-cam.js`, applied by
`updateCamera` in `js/core/camera.js` once per drawn frame. It changes no physics, no control input and nothing the
stick does: only where the drawn frame's camera stands (the golden trajectories are untouched).

- **The gesture.** Only the bare 3D view (`#gl`, where the HUD lets touches through) and the stick zone start one: the
  nav map, the throttle, the buttons and the other HUD controls keep their touches. With the touch stick on screen
  it takes **two fingers** (one finger there is the stick, shown and steering at once): anywhere on the view, the
  stick zone included. **Any two fingers orbit**, the stick's finger too however long it has flown: when the second
  lands the stick lets go of its finger (`releaseStick`, input.js) and is **off** (`stick.off`) until the orbit's
  fingers have all lifted: it shows nothing, steers nothing and takes no new finger (the owner: "when we start
  rotating the screen, simply disable stick until rotation stopped"; an attempt that day to hold every stick finger
  300 ms, in case a second came, was undone as too slow). The stick may steer for the moment between the two fingers
  landing; that is the price of a stick with no delay. Steering and looking round at once is not possible. With no stick on screen (**tilt**: tilt uses no touches
  on the view, only the Level button) **one finger** drags; and a **mouse** drags with the left button. The drag is the
  move of the fingers' midpoint. When one of two fingers lifts the drag ends; the finger left behind waits for a new
  partner (with one-finger dragging it drags again once it moves past the slop). A third finger is ignored. A
  `touchend` with no finger left on the screen forgets every pointer (lost ups), for the stick too. The view and the
  stick zone take `touch-action: none` and cancel `touchstart`, `touchmove` and Safari's `gesture*` events, so iOS
  neither scrolls nor zooms the page.
- **The views.** It turns the chase and the wide camera (`camMode` 0 and 2). The scene moves with the fingers: sideways turns the camera around the aircraft, all the
  way round (`yawPerPx` 0.01 rad a CSS px: a drag across a phone held upright is about 220°), up and down raises or
  lowers it (`pitchPerPx` 0.006: a change of its elevation above the aircraft, kept between about level and 80°,
  `minElevationRad`, `maxElevationRad`; never over the top). The camera stands where `stepChaseCamera` eased it,
  swung about the aircraft at the same distance (`orbitOffset`) and kept 1.4 m above the water and the ground; its aim
  turns with it and moves from the chase aim point (6 m ahead) onto the aircraft as the view turns away from behind,
  and its lean with the bank fades out the same way (`orbitCamAmount`, over 0.6 rad). The eased chase camera itself
  is left alone, so the ease back of Reset view lands exactly on it.
- **No cabin view.** The old cabin (cockpit) view, `camMode` 1, is gone with its camera branch, the pilot hidden for
  it and its horizon mark (`#hz`). The saved camera keeps its numbers (0 chase, 2 wide); a session saved with 1 reads
  back as chase (`retiredCameraModes`, `session-model.js`, 4.22) and is stored again as 0.
- **Letting go: the view stays.** The view stays where it was put for as long as the pilot flies, so a side view
  can be flown with (PLAN piece 62; the owner: "it only resets to default if I press it. Not by timer like now. If I
  want to fly with side cameras, I should be able to"). There is no timer: the hold of 3 s and the glide back of
  piece 34 (`holdS`, `returnS`) are gone. `orbitCamRelease` only ends the drag (and wraps the yaw to -π..π, the same
  view).
- **Reset view, the only way back.** While the view is off the default (`orbitCamResetOffered`: yaw or pitch not 0
  and no ease back under way) a square button with the ↺ icon alone, **Reset view** by its `aria-label` and `title`
  (`#b-view-reset`, `.btn.view-reset`, `index.html`, `css/base.css`), shows in the HUD, from the first move of the
  drag, the fingers still down. Pressed, it hides at
  once and the view eases back behind the aircraft in 0.5 s, smoothstep (`resetS`, `orbitCamEaseBack`,
  `orbitCamStep`), the short way round (the yaw is wrapped first). A new drag stops the ease where it is: the view
  stays there and the button is back. A second press on its way back changes nothing. The times are real seconds of
  drawn frames (the dt `renderFrame` gets): the orbit is the pilot's eye, not the simulation, and Turbo does not
  hurry it.
  - *Where it is.* Right under MAP | CAM | MENU, at the row's left end: under MAP, the left edges in line, where
    the right thumb finds it (the owner: "Should be a square button in the left corner under map cam menu buttons.
    Easy to see, easy to press"; its first place, a wide text button under IAS / ALT that pushed the left column
    down 34 px, was "very inconvenient"). It is a child of the row's box (`.tr`), placed under it: 44 x 44 px
    (`--rv`) in every layout, 6 px under the row (49 to 93 px from the top; 51 to 95 at Text size Medium, where the
    row is 2 px higher). With the game's own font its left edge is MAP's: 241 px on an upright phone 390x844, 665
    px sideways 844x390, 921 px on a desktop 1100x620.
  - *Its place is kept free, so nothing moves.* The place is empty while the button is hidden, and no HUD box moves
    when it comes or goes (the 34 px `--pt-more` shift of its first place is gone; `fitUnderLeftSlot` in
    `js/core/hud.js` watches the `left` slot alone again). What stood under the row stands under the button's place
    now (`--under-rv`, 98 px from the top, 100 at Text size Medium): **the nav map** sideways and on a desktop (it
    was at 54 px), and on an upright phone **the toast** (it was at 50 px), with the objective panel and the nav map
    under the toast's room (`--pt-y`: 162 px, 188 at Text size Medium; they were at 142 and 150). That room
    (`--pt-toast`, 64 px, 88 at Medium, 13 px more on a screen under 381 px wide) holds the longest toast in a
    fallback font as wide as the test browser's: four lines, five at Medium. Sideways, the top-centre column keeps
    its map-shown width (`--tc-half`) with the map hidden too, so a wide card never reaches the place.
  - *Where the row is wider than the free place under it* (a fallback font wider than Barlow Condensed, the Level
    button of tilt steering, a narrow screen) the button does not follow MAP's left edge into another box: it stands
    6 px clear of the top-centre column at its widest (sideways and on a desktop) or of the `left` slot's edge (an
    upright phone: 214 px from the left, 234 at Medium). In the test browser's font that is 214 px upright at
    390x844 (MAP's edge is at 207) and 650 px sideways at 844x390 (MAP's at 632); on a 430 px wide phone and on a
    desktop the edges are in line there too.
  - *A phone held sideways, 430 px high or less.* The nav map under the button's place must end over the flaps, so
    its default side is `clamp(110px, 100vh - 240px, 150px)`: 150 px at 390 px high as before, 135 at 375, 120 at
    360. The large map had the same limit there and was no larger than the normal one at 390 px high; since PLAN 68
    the large map fills the screen and the pilot gives the map any size by its grips (4.9, *The panel's size*): a map
    made larger than the default covers the button's place and the flaps, by the pilot's choice.
  - *Over the stick zone.* Sideways the stick zone starts at 22% of the height (86 px at 390), 7 px higher than the
    button ends. The button is above the zone (`z-index: 3`; the nav map is above both), so a touch anywhere on it is the
    button's and never the stick's. Upright the zone starts far below it.
  - The target marker keeps clear of it like any HUD box (`MARKER_BOXES`: it is one of the `.tr .btn`).
  - *Its touch.* The button is an element of its own over the view: its touch reaches neither `#gl` nor the stick
    zone, so it starts no orbit and moves no stick. It acts on `click` (a finger alone, the mouse, the keyboard).
    A finger that taps it while another finger is on the screen (the thumb flying the stick) gets no click from
    the browser, so its `touchend` on the button with a finger still down stands in for the click
    (`onOrbitResetTouchEnd`); the stick flies on.
  - *Hidden with the HUD.* It is a child of `#hud`: the menu hides it, and a cinematic fades it and takes its
    touches away (`css/cinematic.css`), like every HUD control.
- **What does not reset the view** (decisions of piece 62). **The CAM button** (and the C key): it changes the
  distance only (the owner: "No, it only changes distance to camera"); the turn and the button stay (the old
  `syncOrbitView` is gone). **A `reset` of the flight** (a task start, a retry, a placement, `sim.debug.reset`):
  the view is the pilot's choice, not a part of the flight, so it stays too (the old `SIM.on('reset')` listener is
  gone). **The menu and a cinematic**: the flight comes back with the view it had. **A new load of the page does
  reset it**: the turn is not saved (the session record of 4.22 keeps the view, chase or wide, not the turn), so a
  fresh load always starts behind the aircraft, the view every control and lesson is described for.
- Tests: `tests/unit/orbit-cam-model.test.js` (angles, clamps, the view that stays an hour, the ease back and its
  short way round, a drag that stops it, the button's rule, the geometry, the gesture and the stick's fingers),
  `tests/e2e/orbit-camera.test.js` (CDP touches on a phone held upright: to the side, to the front, up and down,
  the stick kept or handed back, the map, throttle and buttons left alone, tilt, the mouse; the view still turned
  well past the old 3.6 s with the button shown: a square of 44 px right under MAP, the icon alone, named Reset
  view; CAM, the C key, a reset of the flight and the menu keep the turn; a tap on Reset view eases back and hides
  the button, moves no stick and starts no orbit; a drag stops the ease; a second finger's tap with the thumb on the
  stick; the button's place upright at 390x844 (Small and Medium) and 430x932, sideways at 844x390 and on a
  desktop, the map shown and hidden: no HUD box moves when it comes or goes, it lies on no HUD box, the longest
  toasts and the nav map keep clear of it and of each other, every touch on it is its own, and sideways a tap on
  its lower edge, over the stick zone, moves no stick; a desktop with the mouse; a new load starts behind;
  pictures `tests/artifacts/orbit-*.png`), `tests/unit/session-model.test.js` and
  `tests/e2e/session.test.js` (an old camera 1).

### 4.26 Air traffic: `sim.service('traffic')`, `sim.world.createAircraftBody`, `sim.world.aircraftCopy`

Now and then another floatplane: cruising by along a fjord, coming down a glide path to a cabin's dock, landing on
the water and taxiing to the berth, or casting off from one, taxiing out, taking off and climbing away (PLAN piece
42). Provided by `js/features/traffic/` (may be `null` if that feature failed to load).

**The same physics as the player.** A traffic aircraft is a *body* of the core's own flight model: its own flight
state, controls, float grips and ground run, stepped by the same `stepAircraft(B, dt)` the player is
(`js/core/physics.js`). The player's step is `physicsStep(dt) = stepAircraft(PLAYER_BODY, dt)`, where `PLAYER_BODY`
holds the global `st` / `ctrl`, the aircraft service's mass and fit and the trim wheel; `newFlightState()` makes the
state, `refreshFlightState(s)`, `sampleWindAt(s, out)`, `waterWindage(s, wet)`, `floatOnGround(B, i, ground)` and
`dockContact(s, q)` take the body or state they work on. Only the player's body emits the take-off and touchdown
events, plays the splash and ends the flight; any body throws spray when `effects` is on. The arithmetic and its
order are unchanged, so the golden flights are the same bit for bit (`tests/e2e/golden.test.js`).

`sim.world` (js/api/other-aircraft.js):

```
createAircraftBody({ massKg, airframe, powerScale, liftScale, dragScale })  -> a body of its own, not the player's
                                 (airframe: 4.5, the Beaver's when left out; the three scales: the type's fit, as the
                                 hangar gives the player's aircraft, each 1 when left out; body.thrustScale(),
                                 liftScale(), dragScale() and massKg() are what the flight model reads):
  state                          its flight state (the fields of sim.plane's state: pos, vel, q, w, heading, ias, onWater,
                                 throttle, flaps, rpm, crashed, ...), live
  controls                       its smoothed stick { pitch, roll, yaw }
  placeAirborne(pos, headingDeg, airspeedMs, timeS)   placeOnWater(pos, headingDeg, timeS)
  command({ pitch, roll, yaw, throttle, flaps }, dt)  the pilot's hands: the stick eases in as the player's does
                                 (1 - e^-9dt), the throttle 0..1, the flaps a notch 0..2
  setTrim(position)  setEngine(on)  engineOn()  setMassKg(kg)  setEffects(on)  setClock(timeS)
  step(dt)                       one step of the core's flight model (FIXED is 1/120 s)
  onCrash(fn)  crash(reason)     ground, trees, docks and the water end it like the player's: state.crashed, crashReason
  capture(snapshot)  restore(snapshot)   its whole flight kept in, and put back from, a place made once with
                                 sim.world.createBodySnapshot() (for a rewind, below): every field of the flight
                                 state, the smoothed controls, the engine, the mass, the trim, the ground's hold on
                                 the floats. capture makes no object; restore makes a wreck fly again
createBodySnapshot()             -> a place for one body's flight at one moment (any airframe)
aircraftCopy({ model, span, length, paint }, { text, ink }?)  -> { root, setLook(look), setRegistration({ text, ink }),
                                 registration(), animate(state, controls, timeS, dt), dispose() }:
                                 a copy of the model named (js/core/aircraft-copies.js; setLook changes it too) with its own paint
                                 and proportions (the paint of sim.aircraft.look), animated as the player's is (the
                                 propeller and its blur disc, flaps, ailerons, elevator, rudder, strobes, beacon), and
                                 its own registration: text (capitals, digits, dashes, at most 8; none: no letters)
                                 in ink (0xRRGGBB), where the player's aircraft wears C-GFLT
```

**When one turns up.** The setting **Air traffic: Off / Rare / Normal** (store key `set.traffic`, Rare by default).
Only in the work game and the test flight (`career`, `free`), never in Landing school or the ridge run, and never in
a test unless it asks (the harness stores Off, `tests/harness/game.mjs`). Rare: the first after 1 to 3 minutes of a
flight, then an exponential wait of mean 4 min (at least 1.5), one at a time; Normal: 30 to 90 s, mean 90 s, two at
a time. The series is seeded from the task's seed (`rand-model.js`), so a test that fixes the seed gets the same
traffic. Scenarios pass 45 %, arrive 30 %, depart 25 % (`spawn-model.js`, pure):
- *pass*: a route through a point beside where the player will be in 30 s, tried in up to 10 directions; each route
  bends along the low ground (`lowRoute`: every 300 m the turn of 0, ±15, ±30° with the least ground over the next
  1.2 km), so it follows a fjord or a sound; cruise height the highest ground under it plus 140 m (at least 180 m),
  the lowest routes the likeliest. It starts at least 2.5 km away, out of sight.
- *arrive*: a cabin 0.7 to 4.5 km away (not home, not the player's berth, not the map target), landing along its run
  of water into the wind first, the touchdown inside the water, the 4.5° glide path clear of the ground; placed 3.4
  to 5.2 km out on the extended centreline, 75 kt, flaps 15, then flaps 30 and 63 kt from 2.2 km.
- *depart*: a cabin 0.5 to 3.5 km away whose run has 750 m of water ahead and a climb-out clear at 8 %: moored 6 to
  20 s, the engine started, taxi to the approach point, line up, take off with flaps 15, flaps up at 60 m, then away
  along a low route.
- No place for an arrival or a departure: a pass. No pass either (mountains everywhere): try again in 20 s.

**A ferry** (`ferry-model.js` with `ferry-docks-model.js`, `ferry-path-model.js` and `ferry-geo-model.js`, all pure;
the work game's company, 4.18.4, asks for one with `planFerry` and `ferryRoute`): one flight from a dock to another the
whole way. Moored off the first dock (`mooringSpot`: 35 to 85 m out from the berth toward the approach point and 45 to
65 m to one side, on water 2.5 m deep all round that it can taxi to; never the player's berth), taxi, take off along
a run (each direction with 750 m of water and a clear climb-out, into the wind first; home is a record of its own,
`homeDockRecord`), climb out 800 m, then the way to the final at the other dock, land, taxi and moor. The landings
(`arrivalOptions`): each heading every 15° whose final of 3, 2.2 or 1.5 km has a clear glide path, every final that
fits. **The way is built from geometry**, as an aircraft's flight management system builds one (`ferry-geo-model.js`),
with no search by trial: the same inputs give the same way.
- *The aircraft's limits as numbers* (`config.js` FERRY, PILOT): turns of 424 m radius (49 m/s at 30° of bank; a
  ferry's pilot banks up to 33° in its cruise and climb, so the aircraft turns inside the arcs; other traffic keeps
  25°), whole turns to climb in at 357 m (45 m/s, the clean climb's 82 kt and a little more) climbed at 12 % (the
  traffic's Beaver climbs 5.9 m/s at 42 m/s in such a turn at full power, 14 %), a straight climb counted at 10 %;
  the descent at 2.2 m/s at 48 m/s (the ground is cleared also at the autopilot's 2.5 m/s); whole turns to come down
  in at 4 m/s at 85 kt (the pilot flies them power back at 85 kt, down at up to 4.5 m/s: the Beaver holds 4.4 to
  4.7 m/s in such a turn; the ground is cleared also at 5 m/s); the pilot's terrain floor (130 m over the ground
  ahead, looked at as the pilot does, at 50 m/s); the take-off run and the landing's glide path and run on the water
  are the dock's options (`ferry-docks-model.js`).
- *The path*: a Dubins path (the shortest of straight legs and arcs at the turn radius from a position and heading to
  another: the six words LSL, RSR, LSR, RSL, RLR, LRL, the three shortest tried) from the end of the climb-out to a
  line-up point 300 m out on the final's extended centreline, heading along it; and one through the points of the way
  round the high ground (`ferry-path-model.js` `lowWay`: over a 150 m grid of the ground, the cheapest way over the
  water and the low ground, a metre over ground costing more by its height, none over 700 m), a turn then straight to
  each (`turnToward`), and one of the three shortest Dubins paths from the last to the line-up, built wherever the low
  way's points alone are shorter than the Dubins way that flies (or none flies). The shorter that flies is kept
  (`shortestWay`).
- *The heights*: each leg (route points every 30° of a turn and every 800 m of a straight) 140 m over the highest
  ground round it (the grid's swath), at least 150 m, raised ahead of higher ground for a 5 % climb, and over the end
  of the leg before (the pilot turns early); the last leg down to the start of the glide path.
- *The check*: the path is sampled every 100 m and flown as the pilot flies it (`flyProfile`): climbing at full power
  after the take-off, to a leg 60 m higher or to a terrain floor 60 m higher, else toward the leg's height, never under
  the floor. In the descending turns the floor is the one planned for them, the highest ground within their radius and
  250 m of the circle's centre plus 130 m, and the plan carries it (`legTurnFloorsM`): the pilot holds that floor in
  them, not the ground straight ahead of a turning aircraft. On the line-up (the last leg, along the centreline to the
  start of the final) the pilot looks for the ground only as far as the start of the final and holds 60 m over it (the
  final's glide path beyond was found clear); before, it held 130 m over the ground 950 m ahead, which kept finals with
  a shore or an island beyond their start from being flown at all. It fails *low* where it comes within 60 m of the
  ground across its track (0.6 of its height low down) or where the pilot would find the way to its next point too
  steep to climb over (`legEscapeDeg`'s rule: it would turn away, which is not to be foreseen), *high* where it
  reaches the final more than 1 % of the final's length over the glide path, *floor* where the pilot's floor alone
  holds it that high on the line-up.
- *The shape it needs* (`wayInShape`, `mendShapes`), worked out from where and by how much it fails, the shortest that
  flies kept: each failure gives the shapes that could mend it, and the one that could be shortest is tried next, until
  none could be shorter than a way that flies (14 tries at most for one path). Too low while climbing: as many whole
  climbing turns first as climb what it lacked (four at most), or a longer climb-out straight on by what it lacked at
  10 % (500 m at a time, 4 km more at most; not where the climb-out itself meets the ground or got it no farther).
  Too high: as many whole descending turns at the line-up as come down by it (four at most), or a longer line-up by
  what it has too much at 2.2 m/s (6 km at most; neither again where the last brought it no lower), or the turns 1 km
  farther out along the centreline. Meeting the ground in its turns: the other way round, or farther out.
Of the take-offs and landings, the 40 pairs nearest each other are tried in order while one could still be shorter,
and the shortest way kept (one that takes off or lands downwind counting 20 km longer). No way fits: null (no
Coast Air captain flies such a route). On the last leg the pilot joins the extended centreline (at most 25° across
it); a ferry on its last leg climbs only to the start of the glide path (`plan-model.js`). A ferry's route point is
passed within the lead of the turn planned there, from the leg into it to the leg out of it (`passWithinM`; before,
from the track flown, which let an aircraft still turning onto a tight loop count all its points as passed at once).
After the landing it taxis to the mooring and stays there, the engine off, until it is given its next flight
(`replan`). An aircraft spawned with `keep` is never gone by the traffic's own rules but beyond 9 km or as a wreck, and
does not count toward the density. A planner (`createFerryPlanner`) keeps the grid, the docks' options, the way for
each take-off and landing, and the pieces many ways share (whole turns, climb-outs, line-ups, each with the ground
along it looked up once); what it keeps never changes what it plans, so **a plan depends only on its inputs**: the
table below, the worker and the page give the same answers (checked on 259 of the pairs within 12 km: the same ways
with a fresh planner for each pair and with one planner for all).

**Measured** over the 46 docks within 12 km of home and every ordered pair 1 to 25 km apart (2,068; node, one core),
the way's length from the mooring to the start of the final over the straight line berth to berth, and the highest
ground on that straight line (the peak):

| | planned | both ways | detour median / p90 / worst | peak 0-300 m | peak 500-800 m |
|---|---|---|---|---|---|
| sampled ways flown in the planner's head (before row 56) | 1,576 (76 %) | 688 of 1,034 | 1.42 / 2.67 / 11.29 | | |
| geometry, row 56 as first shipped | 1,578 (76 %) | 695 | 1.56 / 2.82 / 12.81 | 1.71 / 3.67 / 9.01 | 1.56 / 2.52 / 12.81 |
| geometry, now | 1,762 (85 %) | 860 | 1.42 / 2.34 / 8.45 | 1.46 / 3.21 / 7.75 | 1.42 / 2.05 / 8.45 |

Planning a pair now: 123 ms median, 394 ms p90, 909 ms at worst with a planner that has planned other pairs (300,
841, 1,371 ms with a fresh planner for each, on 259 pairs); as first shipped 73, 194, 409 ms; before row 56 468 ms,
1,667 ms, 5.9 s. What made the longest short hops so long (4,9 to 5,10: 1.88 km apart, the peak 142 m, 24.97 km
flown; 4,9 to 4,11: 2.06 km, 156 m, 20.75 km; -17,-11 to -15,-10: 1.51 km, 54 m, 15.0 km): the docks' water lets
them take off and land only away from each other (4,9 at 240° or 315°; 5,10 at 300° or 345°, 4,11 at 300° or 0°;
-17,-11 at 255°, 300° or 15°), so the way turns round at each end; the turns of 563 m radius did not fit the narrow
water and carried the way over the hills beside it (to 660 to 820 m); coming down from there at 2.2 m/s took a 3 km
longer climb-out or a line-up of up to 5.3 km; descending turns at these docks were held over the ground within
1.5 km of the circle (over the final there), and a fault counted the turns' last point as part of the line-up, so a
way with them failed; climbing first in turns over the water was tried only after a straight climb-out had failed;
and the 130 m floor on the line-up kept some finals out (at 5,10 from the south-south-east, at -15,-10 from the north
and the south; these still find no way, for the hills round their line-up). The detour rule was not the cause for
these three (their way straight there did not fly, or the way round was the one kept). Now: 9.69, 9.63 and 9.29 km
(turns of 424 m: the way stays over the water, at 280 to 380 m); most of what is left is the turn round at each end.
Over the whole route table (179 docks, 19,116 pairs; the table's km from the end of the climb-out to the line-up, so
a short hop can be under 1): planned 14,445 before this change, 16,183 now; the detour median / p90 / worst 1.25 /
1.94 / 13.98 before, 1.16 / 1.65 / 11.02 now; with the peak 0 to 300 m 1.05 / 2.42 / 13.25 before, 0.97 / 2.08 /
8.01 now; 500 to 800 m 1.27 / 1.88 / 13.98 before, 1.17 / 1.60 / 11.02 now; 142 pairs over 4 before, 73 now. The
worst now, -24,-10 to -23,-9 (1.40 km apart, 15.4 km), has a 509 m ridge between the docks and only one landing that
fits (from the south, a 3 km final).
**Checked by real flights** (`tests/harness/ferry-flights.mjs --pairs`, the core's flight model without rendering, the
traffic's pilot): the fixed sample of 100 of the hardest pairs (18 short hops under 2.5 km, 18 over the highest
ridges, 18 of the longest detours, 14 taking off more than 135° away from the other dock, 8 each with climb turns, a
longer climb-out, descent turns and a longer line-up) and the three pairs above both ways: all 106 moored at the far
dock, none went round, none crashed; and 100 more picked the same way from the ways planned now: the same. The first
flights with these limits found 4 crashes and 5 go-arounds out of 106, all one fault: an aircraft still turning onto
a tight loop counted the loop's points as passed at once (now the lead of the turn planned at each point). Tried and
left out (row 56 as first shipped): a floor looked at toward each route point as well, or a climb to the floor carried
on 150 m, lost a sixth of the routes; a floor looked at only to the leg's end changed the detours by 0.02 at most.
**The Sea Eagle, checked the same way** (`--type seaeagle`: its body, its pilot's numbers, plans of its own planner;
`--mass kg` fixes the mass, `--over '{...}'` tries pilot numbers without changing the plan; `wentAroundAt` says where
a go-around began). Its sample is picked from its own plans (`ferry-sample.mjs --pick`, the same groups, the pairs
only the Sea Eagle flies first); 141 pairs: that sample and the one picked before the terrain look was changed. With
the Beaver's 19 s look: 100 flights, 94 moored at once, 6 after one go-around (all six still 32 to 76 m up at 77
to 91 kt 200 m past the touchdown point: the full-power climb for ground beside a planned arc, *Per type*), no
crash, none without a way back. With the Sea Eagle's own look (17 s, the plan 1,090 m): 141 of 141 moored at the
far dock at 2,340 kg, none went round, none crashed; 141 of 141 at 2,465 kg (its heaviest); at 2,215 kg (its
lightest, climbing fastest) 139 at once and 2 after one go-around, none crashed; and all 42 pairs near home that
only the Sea Eagle plans: moored, none went round. The Beaver's sample of 100 flown again after the change: 100
moored, none went round, none crashed. **With the final numbers** (a floor held on the path, *Per type*; the plans
made again): 141 of 141 moored at 2,340 kg, 141 of 141 at 2,465 kg and 141 of 141 at 2,215 kg, none went round,
none crashed; the 42 pairs only the Sea Eagle planned: 42 moored; the 15 pairs it plans only with the final
numbers (all to dock `7,-5`): 15 of 15 moored at each of the three masses. Over the whole route table the whole flights
(*Whole flights*, `tools/measure-leg-flights.mjs --type seaeagle --every 30`) are the wider check: 497 of 498
moored, none went round, one ran aground taxiing out; with the table built again 498 of 500, none went round, two
ran aground (*Per type*). Tried and left out for the go-arounds: a quicker bank (`BANK_PER_HEADING_DEG`,
`BANK_RATE_DEG_S`), a longer lead into a turn, and a faster change of the vertical speed (`VS_SLEW_MS2` 1: one
crash in six flights).

**Off the page's thread** (PLAN row 56). Planning a ferry takes about a tenth of a second to a second (1.4 s at worst
with a fresh planner, more on a phone), so the game never does it on the page's thread:
- **The route table** (`ferry-routes.json`, built by `node tools/gen-ferry-routes.mjs`, all cores: 20 min on 4; 150 KB, 57 KB gzipped).
  The world is the same for every player (fixed noise seeds, cabins by a fixed rule), so the routes among home and
  every cabin within 25 km of home (179 docks, 19,116 ordered pairs 1 to 25 km apart; 16,183 have a ferry, 7,637
  pairs both ways; 9 docks have none) are worked out once, in node
  with the game's own files (`vm` runs the core's terrain, cabin and home scripts as the browser does). Format: `{ v,
  version, radiusM, minM, maxM, docks: [ids], routes: { from id: 'to index:km ...' } }` (km rounded to 0.01, a pair
  not listed has no ferry). `version` is a hash of the planner's files (those `ferry-model.js` imports, followed),
  `config.js`, `ferry-routes-model.js`, the core's `util.js`, `terrain.js`, `cabin-sites.js`, `dock-model.js` and
  `home-site.js` and the table's own settings: `--check` (and `tests/unit/ferry-routes.test.js`) fails when any of
  them changed and the table was not built again. The game fetches it once when the traffic starts
  (`ferry-wiring.js`; `readRouteTable`, `tableRoute` in `ferry-routes-model.js`, pure).
- **The worker** (`ferry-worker.js`, a module Web Worker, started by `ferry-client.js` when first needed). It gets the
  terrain as source text (`sim.world.terrainSource()`, 4.7: the same heights to the bit) and its own planner, and
  does one job at a time (`ferry-jobs-model.js`, pure: a plan before a whole flight before a route, a job asked
  twice done once): `'plan'` (`planFerrySoon`), `'flight'` (`ferryFlight`: *Whole flights* below) and `'route'`
  (`ferryRouteKm` / `ferryPath` for a pair the table does not hold, and the way of a table route). Routes worked out so are saved
  (`sim.store` key `'traffic'`, `{ v: 1, version, routes: { 'a>b': km | null } }`), kept only for the same table
  version. Each answer that makes a route known emits `traffic:route`. Where no module worker can run, or the worker
  fails, the same jobs run on the page, one per task (`setTimeout`), with the page's own planner: the same answers,
  later, and a frame held up while each runs.
- **The company asks only these** (4.18.4): a captain's choice reads `ferryRouteKm` (a leg's km, and whether a
  ferry flies a pair both ways) and `ferryFlight` (the leg's whole flight), the leg's place is `ferryFlightAt`, an
  aircraft's flight is cut from the whole flight (`ferryFlightMoored`, `ferryFlightFrom`), the map's line is
  `ferryFlightPath`, a parked aircraft's mooring comes from `planFerrySoon` and `ferryFrom`, and a gone-round
  aircraft's way back is asked with `planFerrySoon` while it flies on.

**Whole flights** (PLAN row 64: every leg of a Coast Air captain is a real flight, near the player or far). The
worker does not only plan a ferry: it **flies it**, from the mooring to moored off the far dock, with the traffic's
own pilot on the core's own flight model, ahead of time, and answers with the flight's length, its marks and its
track. The captain then follows that flight on the company's played-time clock (4.18.4).
- **The flight model outside the page** (`flight-core.js`, `flight-math.js`). The core's flight model is classic
  scripts that share globals, so the worker cannot import it. It fetches the text of the same files the page runs
  (`FLIGHT_CORE_FILES`: `js/api/airframes.js`, `js/core/ground-contact-model.js`, `trim-model.js`, `waves.js`,
  `physics.js`, `js/api/other-aircraft.js`; all in the precache) and evaluates them in one function scope with the
  terrain's source and stand-ins for what a flight far from the player does not meet or need: no trees, docks'
  solids, spray, foam or sound, still air, the sea's default swell. `createFlightCore(terrainSource, files, math?)`
  gives `{ createAircraftBody, heightAt }`, the handle `sim.world.createAircraftBody` gives on the page. For `THREE`
  it gets `flight-math.js`: `Vector3` and `Quaternion` with the operations the flight model uses, written with
  three.js's own arithmetic (the unit test flies a whole flight on both: the same answer to the last digit; it
  fails when a new three.js rounds an operation differently, as r188's `applyQuaternion` did).
  So a rule changed in `physics.js` changes the captains' flights with no second copy to keep.
- **The flight** (`leg-flight-model.js` `createLegFlight(plan, world, cfg, type)`, `flyLeg`; numbers in
  `leg-flight-config.js` `LEG_FLIGHT`). The ferry is planned in a calm from the mooring (`startFlightJob`,
  `{ kind: 'moored', waitS: 0 }`) and flown by `createTrafficPilot` and `stepTrafficPilot` with no other aircraft
  in its sight, at a fixed clock (`CLOCK_S`), a fixed mass (the type's standard: 1,900 kg the Beaver, 2,340 kg the
  Sea Eagle) and fixed steps
  (1/120 s on the water, 1/30 s in the air, as the traffic steps a body far from the player). So a flight is a
  **pure function of (from, to, type)**: the same on every device, at any frame rate, with any Turbo. `type` picks
  everything the flight is flown with (PLAN row 65, *Per type* below): the planner (`createTypePlanner`), the body
  (`typeBody(type)`: the airframe, the mass and the fit) and the pilot's numbers (`cfg` is `typeConfig(type)`), in
  the worker and on the page alike, so the flight the money follows and the flight seen are both the real Sea
  Eagle's for a Sea Eagle. The answer: `{ ok: true, s, rollS, airS, finalS, waterS, track, plan }` (s from the mooring:
  moored again, the take-off run begun, the lift-off, the final begun, the touchdown), or `{ ok: false, reason:
  'goaround' | 'crash' | 'timeout', detail, s }`. **A flight that goes round at all is not flown** (with no player
  in the way a go-around means the plan does not fly), nor one that hits something or takes longer than
  `flightLimitS` (900 s + 1 s per 30 m of the route): `ferryFlight` is then null and no captain takes that leg.
- **The track** (`leg-track-model.js`). A flat array of numbers, `TRACK_STRIDE` 7 a point: `[tS, x, z, y,
  headingDeg, code, index]` (`TRACK_CODE`: moored, taxi out, line-up, take-off, climb, cruise, final, flare,
  rollout, taxi in, arrived; `index`: the pilot's waypoint, or taxi point). The flight is looked at every 0.5 s and
  a point kept when the phase or the waypoint changes, the heading turned 4°, the speed changed 2 m/s, the climb
  1 m/s, or 10 s passed; times to 0.01 s, places to 0.1 m, angles to 0.1°: a median of 263 points (470 at most)
  for a flight of 13 minutes. `trackAt(track, tS, out)` gives the place, height, heading, speed, climb, code and
  index at any time (straight between two points); `trackPath(track)` the way for the map.
- **The plan cut from a moment** (`flightFrom(plan, at, cfg)`; the pilot's `createPilot` reads the plan's `begin`,
  `beginWp` and `beginTaxi`): moored (the whole plan, its `waitS` below zero by the time gone), taxiing out (on the
  water at the track's place, `begin: 'taxi'` at its taxi point), lined up, in the climb or the cruise (in the air
  at the track's place, height, heading and speed, toward its waypoint), on the final (the plan's `arrival` from
  there), taxiing in, moored at the far dock. Null where an aircraft cannot be put fairly: the take-off run, the
  climb below 80 m, the final below 50 m, the flare, the rollout. Flown on from such a cut on the same flight
  model (the unit test), the flight moors at the same spot within 8 s of the whole flight's time.
- **On the page** (`ferry-wiring.js`). `ferryFlight(from, to, type)` answers from the session's flights (kept for
  `FLIGHTS_KEPT` 120 pairs, by `from>to|type`; asked once, `traffic:flight` when known), else asks the worker and
  answers undefined. Nothing of a flight is saved by the traffic: a leg keeps its marks (4.18.4), and a track is
  flown again when it is asked for after a reload. `ferryStats().flights` counts them: `{ known, flown, failed, ms
  (the worker's time for all), maxMs, fails }`.
- **Where no worker runs** (`ferry-client.js` `flyHere`): the same flight on the page, on a flight model built the
  same way (`buildCoreHere`), a run of steps at a time in tasks of about 4 ms (`FLIGHT_SLICE_MS`), so no frame
  waits for a flight: the same answer, later. Its ferry is still planned in one task, as every plan is with no
  worker (0.03 to 0.7 s measured; 1.7 s the first time, which also builds the planner and the flight model).
- **Measured.** `node tools/measure-leg-flights.mjs --every 20` flies every 20th pair of the route table with a
  ferry both ways (node, one core): of 764 flights 762 moored, 2 went round (0.26 %, pairs 4.4 and 6.0 km apart),
  none crashed or ran out of time. A flight takes 400.2 s + 20.83 s a km of the table's km (median 795 s, 90 % under
  1,005 s, the longest 1,289 s): 82 s to the lift-off, 499 s in the air, 179 s from the touchdown to moored. To
  work one out: 339 ms to plan and 482 ms to fly (medians; at worst 2.5 s and 1.7 s). In headless Chromium with
  three captains and Turbo 4x for 50 minutes of played time (18 flights): the worker took 553 ms a flight (1.4 s at
  worst); on the page the company's frame handler took 0.003 ms on average and 10.2 ms at worst (4 of 180,151 calls
  over 4 ms: the choices and the save), the handling of a worker's answer 2.9 ms at worst.

**Routes per type** (PLAN row 65; `ferry-types-model.js`, pure; `ferry-wiring.js`). Every call above takes the
aircraft type (`type` in a spec, the last argument of `ferryRoute`, `ferryRouteKm` and `ferryPath`; the Beaver when
left out or not known); a plan carries the type it was planned for (`plan.type`), and `ferryFrom` cuts it with that
type's numbers. A type plans with its own planner (`createTypePlanner(heightAt, type)`: `createFerryPlanner` with
`typeConfig(type)`, and for a type other than the Beaver no flight to or from a dock with no mooring spot, *Moorings
per type*), on the page and in the worker (one planner a type, made when first asked; a job's key carries the type).
Measured before the design was chosen, over the 46 docks within 12 km of home (2,068 ordered pairs, `node
tests/harness/ferry-sample.mjs --type T --out plans.json`, then `--compare`): the Beaver plans 1,762, the Sea Eagle
1,712; 1,670 both, 92 only the Beaver, 42 only the Sea Eagle (it climbs steeper), 264 neither; where both fly, the
Sea Eagle's way is 0.95 (10th percentile), 1.06 (median), 1.32 (90th) and at most 4.61 times the Beaver's (with the
first numbers, before a floor was held on the path, *Per type*: 1,697, 15 fewer, all to one dock). One pair in
fifteen differs in whether it can be flown at all and nearly every km differs, so a flag on the Beaver's table
would not do: **each type has its own table**, the Beaver's `ferry-routes.json` unchanged (the same file, bytes and
version) and `ferry-routes-seaeagle.json` (`tableFileOf`; `node tools/gen-ferry-routes.mjs --type seaeagle`; the
same format with `"type"`; 148 KB, 56 KB gzipped). Over the whole table (179 docks, 19,116 ordered pairs): the Beaver has a
ferry on 16,183, the Sea Eagle on 15,960; 15,514 both, 669 only the Beaver,
446 only the Sea Eagle; 7,489 pairs both ways for the Sea Eagle (the Beaver 7,637);
10 docks have no Sea Eagle ferry at all (the Beaver's 9 and the fishing boat `22,-6`, *Moorings per type*); where
both fly, the Sea Eagle's km over the Beaver's is 0.96 / 1.05 / 1.27 (10th percentile / median / 90th), and the km
differs on 15,314 of the 15,514. A captain's choice asks for a ferry both ways: of the ordered pairs 14,150 are
so for both types, 1,124 only for the Beaver, 828 only for the Sea Eagle. A type's table version is the Beaver's hash inputs and, for
another type, `type-config.js`, `ferry-types-model.js` and the type's name: a change to the Sea Eagle's numbers
makes only its table stale; a change to the planner or the world both (`--check` and
`tests/unit/ferry-routes.test.js` check every type's table). The game fetches the Beaver's table when the traffic
starts and another type's when a route of that type is first asked (a captain is given a Sea Eagle); until it is
read `ferryRouteKm` says `undefined`, as for any route not known yet. Routes worked out in the worker are saved by
type, each for its own table's version: the store key `'traffic'` keeps the Beaver's `{ v, version, routes }` as
before and adds `types: { seaeagle: { v, version, routes } }` (`restoreTypeRoutes`, `saveTypeRoutes`).
`ferryStats().tables` gives each type's table version (null: not read, or none), and `traffic:route` events carry
`type`.

**The pilot** (`pilot-model.js`, pure) flies the plan (`plan-model.js`: cruise, climb, final, flare, rollout,
taxi, moored, lineup, takeoff) through the autopilot (`autopilot-model.js`: Landing school's control laws, with a
heading for a circuit leg, taxiing and an auto-trim; not imported, features do not import each other) into the
controls a pilot has. It sees the player (`avoid-model.js`): the closest approach if both fly on; within 2 km and
18 s, closer than 320 m across and 120 m in height is a threat; it turns 45° by the right-of-way rules (head-on:
right; the player on its right: right, behind them; on its left or behind: the turn that opens the miss more) at
35° of bank, and climbs or descends 110 m away from the player's height (down only with 150 m of ground below),
holds that at least 8 s and until the player is past (no longer closing) or 2 km off, turning a further 45° once if
the threat is still there.
On final a threat (within 90 m) is a go-around; taxiing it stops for the player close by on the water. The ground
(`terrain-model.js`): it holds at least 130 m over the highest ground ahead along its track (0 to 19 s ahead, ±8°),
climbing at full power when far below that, and turns to the nearest open heading when the ground ahead rises
faster than a 10 % climb could clear (within 2.6 km along the heading it wants, or 1.2 km straight on).

**Stepping.** Bodies step at the player's rate (120 Hz) within 2.5 km and on the water, every fourth step at four
times the step beyond (cheaper, the same model), at most 24 steps a frame, counted from the player's own steps (the
`physics` event), so Turbo and `sim.debug.advance` run them as far. An aircraft is gone beyond 9 km, at the end of
its route once 2.5 km away, moored 45 s after an arrival with the player 1.4 km away, or a wreck after 90 s (25 s
when not in view). A reset clears the traffic within 600 m of the player.

**A rewind** (PLAN row 69) takes the traffic back with the flight: it is a `sim.addRewindState` state
(`rewind-model.js`, pure; `index.js` `restoreTraffic`). A snapshot has places, made once, for
`REWIND_AIRCRAFT_MAX` (6) aircraft: each one's whole body (the core's `body.capture(snapshot)` /
`body.restore(snapshot)` with `sim.world.createBodySnapshot()`, `js/api/other-aircraft.js`: every field of the flight
state, the smoothed controls, the engine, the mass, the trim and the hold of the ground on each float point), its
pilot's whole state (`copyPilot`: the plan by reference, the phase and route point, the autopilot's integrators, an
avoidance under way, the targets and controls), whether it is a wreck and since when, and a reference to the
aircraft itself; with them when the next aircraft is due and how many numbers the traffic's random series has given
(the series is run again from its seed to that count). Going back: an aircraft that came since is removed; each one
of that moment is in the world again where it was, flying as it flew (one wrecked since flies again, one that had
gone is put back with its view and its solid); the next arrival is due as it was then. So ordinary traffic and the
captains' aircraft are exactly where they were, and a wreck that came after that moment does not exist. Aircraft
ids are never given twice, so nothing is mistaken for an aircraft of the undone future. The map's list is
refreshed in the restore, for the chase (4.9).

**Collision.** In the air both aircraft are a few round-ended segments (wing, fuselage, floats, fin, tailplane;
`collision-model.js`, pure), swept through the frame in 0.5 m steps so a head-on pass cannot jump through; touching
crashes both, "Collided with another aircraft". **A wreck is told**: when a traffic aircraft crashes (its body's
`onCrash`: terrain, the water, a dock or another solid, the player) the feature emits `traffic:crash` `{ id, tag,
keep, reason, byPlayer (it touched the player's aircraft in the air), kind, phase (its pilot's plan and phase), x, z,
onWater, registration, model }`, once; the work game's company loses a captain's aircraft by it (4.18.4, *A wreck is
a loss*). Each model has its own shape (`MODEL_SHAPES` in `config.js`,
`modelShape(look.model)`: the Sea Eagle's longer wing, its engines, its tall fin and its tailplane part-way up it),
the player's by the model it is drawn as. On the water the traffic aircraft is solid the docks' way
(`sim.world.addSolid`: a soft push at taxi speed, a crash closing fast, "Struck a floatplane").

**Drawn and heard.** Within 380 m (40 m of hysteresis) the full model, a pooled copy of the player's aircraft (at
most two copies are ever made, repainted for the next), with a livery (`livery-model.js`: the Beaver, or one in four the Sea Eagle, as its own model and airframe; six paint schemes) and a registration of its own (`registration-model.js`: LN- and three letters three times
in four, otherwise C-F or C-G and three letters; from the aircraft's own seed, `registrationSeed(series seed, its
number)`, so it takes nothing from the traffic's series; never the player's `sim.aircraft.registration()` nor one
flying now; its letters in the livery's nose, accent or trim colour that stands out most from the body, or near
black or near white when none stands out by a contrast ratio of 3); beyond, a light model of boxes (about 400 triangles, one draw call) with its nav lights,
strobes and beacon as additive sprites kept a few pixels across far away. The nav map shows every aircraft of the
traffic as far as it lives (9 km, the range it is taken away at; it was 5 km, in the player's white at 9 px), as the
silhouette of its model along its heading (`sim.map.aircraftOutline`, 4.9), 15 px across in a pink of its own
(`map-config.js` `MAP_MARK`: `#ff7bdc` with a dark edge; not the player's white, the company's sea green, the target's
yellow or a call's red; it reads on water, forest and snow): filled in the air, dark inside with a pink edge on the
water, the same fainter for a wreck. The same aircraft are the traffic's entries in the map's list
(`sim.map.addAircraft`, 4.9: the type by name, the registration, the height, the ground speed), so the pilot can
chase one; the company's (`keep`) are left to the company's layer and list. `map-config.js` holds these numbers
because `config.js` is hashed whole into the ferry route tables (its `MAP_ICON` and `RANGE.mapM` are read no more).
`service.place(id, out)` gives one aircraft's place cheaply (`{ x, y, z, headingDeg, speedKt, onWater, crashed }`, or
null when it is not in the world): the company reads its captains' aircraft with it. The nearest one's engine
is heard within 1.8 km (its own small WebAudio graph: the player's engine recipe, louder near, Doppler-shifted), only
with Sound On: a Beaver's radial, or a Sea Eagle's twin turboprop (`sound-view.js` `twinVoices`: the player's
recipe `SeaplaneApi.twinTurbineSound` heard from outside, two hums through a lowpass, two whines and a hiss, built
when the first Sea Eagle is heard; `soundLevels()` says what plays).

**Per model.** A type of the traffic names its model (`TYPES` in `livery-model.js`), and what depends on the shape
is data by model: the copy (`aircraftCopyKit(model)` in `aircraft-copies.js`: the parts by their path in that
model, its clean atlas and registration layout; the pool repaints a copy to another model by `setLook`), the light
model's boxes (`far-view.js`), where its lights are (`lights-view.js`), its collision shape and its solid boxes on
the water (`config.js`), its silhouette on the map (4.9) and its body's airframe (float points, dock and tree
contacts: 4.5).

**Per type** (PLAN row 65; `type-config.js`, pure). The model drawn names the type flown (`typeId(look.model)`:
'beaver', 'seaeagle'; a model not known flies as the Beaver). A type is a body (`TYPE_BODIES`: its airframe, its
mass as flown with the spread between one aircraft and the next, its fit `{ powerScale, liftScale, dragScale }`, its
engine's sound) and the numbers its pilot and its ferry planner go by where they differ from the Beaver's
(`TYPE_OVERRIDES`, laid over `config.js` section by section: `typeConfig(type)` is a config of the same shape, the
Beaver's `config.js` itself, to the object). `pilot-model.js`, `plan-model.js`, `autopilot-model.js`,
`terrain-model.js` and the ferry planner all take the config as an argument, so nothing in them knows of types: the
traffic steps each aircraft's pilot with its type's config (`a.cfg`), and a ferry is planned with its type's
(`createTypePlanner`). `flightNumbers(type)` (the service's `typeNumbers`) gives a type's numbers to whoever plans
with it.

The Sea Eagle is the aircraft the work game sells (`PLANES.seaeagle.fit`: 1.36 times the power, 1.1 the lift,
0.85 the drag, the Sea Eagle airframe; `tests/unit/traffic/type-config.test.js` holds the two together), flown at
2,340 kg +-125 (empty 2,000 kg, a pilot and a small load, the tanks two thirds full: the rule that gives the
Beaver its 1,900 +-125). **Its numbers were measured, not guessed**: `node tests/harness/type-numbers.mjs --type
seaeagle [--mass kg]` flies the real pilot and autopilot on a body of the core's flight model with the type's fit
over open water in still air and prints the stall, the take-off, the climb, level, climbing and descending turns,
the descent, landings from four finals, and the taxi. At 2,465 kg, the heaviest flown (the Beaver at 2,025 kg beside
it; the method gives the Beaver's documented numbers):

| | Sea Eagle (measured) | Sea Eagle (pilot / planner) | Beaver (measured) | Beaver (config.js) |
|---|---|---|---|---|
| stall clean / flaps 15 / flaps 30 | 65.4 / 59.6 / 56.4 kt | | 62.3 / 56.7 / 53.8 kt | |
| rotate, climb with flaps, clean climb | off the water at 67 kt | 60, 76, 89 kt | | 55, 70, 82 kt |
| take-off: lift-off, 8 m up, 60 m up | 295, 457, 778 m | lift-off within 550 m, 750 m of water | 284, 507, 848 m | the same |
| climb straight (clean) | 7.0 m/s, 0.154 | planned 0.10 | 5.6 m/s, 0.133 | planned 0.10 |
| climbing turn | 6.2-6.4 m/s, 0.137-0.141, radius 309-350 m | planned 0.12, radius 407 m | 5.4-5.6 m/s, 0.13 | planned 0.12, radius 358 m |
| cruise | 108 kt at 0.61 of the power | 108 kt | 95 kt | 95 kt |
| level turn at 30 deg / 33 deg of bank | radius 541 / 480 m | planned 554 m | 436 m at 30 deg | planned 424 m |
| descent in the cruise | 2.5 m/s is 0.045; 4 m/s (0.072) holds 108 kt at 0.29 of the power | the pilot up to 4 m/s; planned 0.040 | 0.051 at 2.5 m/s | 2.5 m/s; planned 0.046 |
| climb on the path at the cruise's speed | 4 m/s (0.073) at 0.92 of the power, 0.96 in a turn at 34 deg; 5 m/s wants all of it in a turn | the pilot up to 4 m/s; planned 0.04 | | 2.5 m/s; planned 0.045 |
| descending turn (power back) | 4.5 m/s at 92 kt, radius 373-421 m | planned 4 m/s | 4.5 m/s at 85 kt | planned 4 m/s |
| inbound, approach, flaps 30 below | touch at 54-57 kt, sink 0.2-1.1 m/s | 81, 68, 86 kt | | 75, 63, 74 kt |
| landing: touch / stopped, past the point | 190-270 m / at most 423 m | water ahead of the point 1,000 m (a traffic arrival 660 m) | 99-133 m / at most 285 m | 850 m (520 m) |
| taxi, a half turn's width | 4.1 m/s, 16 m | 4 m/s | 4.1 m/s, 12 m | 4 m/s |

At 2,340 kg it lifts off after 147 m and climbs 7.5 m/s (0.167); at 2,215 kg 8.1 m/s (0.181). At its limit of
3,150 kg with the Beaver's speeds it lifts off after 354 m, climbs 0.115 and breaks on landing, which is why the
speeds are its own and the mass flown is fixed (it does not follow the job's load, as the Beaver's does not). Each
speed keeps the Beaver's margin over the stall. Two numbers come from flights over real ground, not from the open
water: the pilot looks at the ground ahead `TERRAIN.LOOK_S` up to 17 s, not 19 s (the same 950 m at its cruise as
the Beaver's; it climbs steeper, so the same room is enough), and the plan's look along the path is 1,090 m
(`FERRY.FLOOR_SPEED_MS` 64). With the Beaver's 19 s the faster aircraft, a little outside a planned arc while it
rolls into it, saw ground beside six of 100 planned ways, climbed for it at full power, came to the final 100 to
200 m high and went round.

**A floor is held on the path, not climbed to at full power** (`PILOT.CLIMB_FOR_FLOOR_M` 250, the Beaver's 60;
`AUTOPILOT.PATH_VS_MAX_MS` 4, the Beaver's 2.5). The first whole flights over the route table (`node
tools/measure-leg-flights.mjs --type seaeagle --every 30`: 498 pairs with a ferry both ways) found what the sample
near home had not: 478 moored, 15 went round, 5 crashed. Seventeen were one fault. Rolling into a planned turn the
pilot sees for two to four seconds the ground straight ahead, beyond the turn (the plan looks from its own points on
the arc, 30 degrees apart, and does not see it). The Beaver's rule is a full-power climb at the climb's speed for a
floor 60 m over it (the Beaver flies 19 of these 20 pairs to the mooring with its own plans). The Sea Eagle, with
1.36 times the power and 21 kt to give up between its cruise and its climb, went up 230 m in half a minute for a
floor seen for four seconds (`19,0` to `20,-7`: from 328 m to 562 m), could not come down again at 2.5 m/s before
its final, and went round (15) or landed long and ran out of water (2). So the Sea Eagle holds a floor, or a leg, less
than 250 m over it on the path, at up to 4 m/s (a rate it was measured to hold at its cruise speed at its heaviest),
comes down at up to 4 m/s too, and takes full power only for more. The plan counts with the same two numbers
(`ferry-geo-model.js` `stepHeight`: where the slower climb does not clear the ground no way is planned), and still
plans its own way down and up at 0.04. The same 498 pairs planned and flown again: **497 moored, none went round, 1
crashed**. That one (`13,-7` to `-2,-22`) taxies 900 m out from the dock along a lane whose centre line is 3 m
deep or more, as the plan checks it, with an islet 12 m beside it; the aircraft taxies 10 to 13 m off the line and
runs aground. The plan checks a lane's centre line only, for either type (not changed here: the leg's whole flight
fails, so no captain takes it). One more of the first five crashes is the Beaver's too (`-8,7` to `-18,13`: after a
descending turn down to the turn's floor the aircraft meets the final 80 m under its glide path and flies level
into ground the glide path clears): a gap of the planner for either type, found by the whole flights and refused
by them; with the Sea Eagle's new numbers its own plan for that pair flies.

The table built again from these numbers gives the tool another sample (500 pairs): **498 moored, none went round,
2 crashed**. `13,-7` to `-5,-10` is the taxi lane above again (other legs from that dock fly). `-7,12` to `0,10`
is the first fault with a higher floor: in a planned turn of more than 180 degrees close before the final the look
ahead saw ground 300 m over the aircraft, more than the 250 m held on the path; it took full power, went up 225 m,
came to the final 150 m high and fast, landed long and ran out of water. The Beaver flies both pairs with its own
plans. So about one Sea Eagle leg in 250 that the table lists does not fly (the Beaver: 2 of 764 went round,
*Whole flights*); the leg's whole flight fails, the same every time, and no captain takes it. Not mended here: the
pilot's look ahead goes straight on in a planned turn, and a taxi lane is checked on its centre line; both are the
pilot's and the planner's for either type.

Other traffic keeps what it was: the random series is untouched (a place is planned with the Beaver's numbers
before the look is picked, as before types), and a Sea Eagle picked for a place flies it only where the place fits a
Sea Eagle (`type-fit-model.js` `lookThatFits`: an arrival's water past the touchdown point 660 m, a departure's
water and climb-out), else the Beaver flies it in the same livery. A Sea Eagle of the traffic then flies with its
own body, numbers and sound.

**Moorings per type** (`tests/unit/traffic/type-moorings.test.js`, on the docks as the core lays them out:
`tests/unit/helpers/dock-sites.js`). A ferry of either type moors at the same spot off a dock (`mooringSpot`: 35 to
85 m out from the berth, 45 or 65 m beside the lane). With the Sea Eagle's footprint (`SeaplaneApi.dockFootprint`:
19.8 m of wing, it reaches 11.0 m from its centre, the Beaver 7.2 m) at every dock within 26 km of the origin (241
docks of every kind: jetty, L-shaped pier, quay, pontoon, village, lighthouse, logging camp, research station,
fishing boat, and home): every part of it is at least 20 m from every solid of the dock, over water at least
2.5 m deep, and 32 m or more from the player's aircraft of either type at the berth (`berthPose`); on the taxi lane
from the mooring to the approach point the water under the whole wing is at least 3.4 m deep and no solid comes
within 5 m. One dock in the table's area has no mooring spot (the fishing boat 22,-6, in a pool too small): there
a Beaver ferry lies at the berth point itself, as before; **a Sea Eagle does not fly to or from such a dock**
(`ferry-types-model.js` `dockTakesType`, in `createTypePlanner`: no plan and no route, the same every time), so a
Sea Eagle captain never takes a job there.

**A copy's registration** (`js/core/aircraft-registration.js`, `aircraft-copies.js`). The player's C-GFLT is drawn
into the model's colour and bump textures (the fuselage's two sides, on top of the right wing and under the left)
by `drawRegistration` at fixed spots; before it is drawn, the pixels under each spot are kept (`keepRegistrationPatch`;
reading them changes nothing, so the player's textures are what they were, bit for bit). A copy draws on the
player's own textures (no full-size texture is made again). Its fuselage and wing materials read, inside the
rectangles the player's letters cover, the **clean atlas** instead (one 2048x512 texture for every copy, made at the
first: the kept patches, colour and bump, at full resolution) and the copy's **letters** (its own 1024x128 texture:
its registration as an alpha mask at half resolution), and put the ink where the mask is, after the paint, so light
letters show on a dark livery; on the fuselage the letters stand proud on the bump as the player's do. The two
programs (fuselage, wing) are shared by the copies and compiled while the game loads (`warmup.js`). A text wider
than C-GFLT is drawn narrower, so it covers no more than that did. GPU memory: about 5.3 MB once for the atlas and
0.7 MB a copy (`aircraftCopyLetteringBytes()`, with mipmaps). `dispose()` frees the copy's letters texture.

```
sim.service('traffic'):
level()           -> 'off' | 'rare' | 'normal'
active()          -> true while traffic may turn up (setting not Off, the work game or the test flight)
typeNumbers(type) -> what an aircraft type flies by (type-config.js flightNumbers): { type, body: { airframe, massKg,
                     massSpreadKg, fit, sound }, rotateKt, climbKt, cruiseKt, inboundKt, approachKt, taxiMs,
                     turnRadiusM, climbTurnRadiusM, climbGradient, climbTurnGradient, descentGradient, turnDownMs,
                     glideDeg, liftoffM, takeoffWaterM, landingWaterM, config }; the Beaver's for a type not known
list()            -> [{ id, kind, phase, type, livery, model, massKg, sound, registration, x, y, z, headingDeg, bankDeg, speedKt, heightM, onWater, crashed,
                       distanceM, avoiding, encounter, holding, wentAround, throttle, flaps, engine, near, keep, tag, done,
                       paint, aim: { vertical, heightM, speedKt, headingDeg, floorM, pitch, trim } }]
place(id, out?)   -> where aircraft `id` is now, cheaply: { x, y, z, headingDeg, speedKt (over the ground), onWater,
                     crashed } (into `out` when given: nothing is made), or null when it is not in the world
plan(kind)        -> a plan of that kind ('pass' | 'arrive' | 'depart') where the player is now, or null
spawn(plan, choice?)  -> id: puts an aircraft on a plan in the world now, whatever the setting; choice { type, livery }
                     by name, or { look } of the caller's own, and { registration, keep, tag, seed } (keep: gone only
                     far off or as a wreck, not counted toward the density, not on the traffic's map layer; seed: its
                     mass and lights from a series of its own). The look's model names the type flown (its body,
                     numbers and sound): give a ferry planned for that type
planFerry({ from, to, start, seed, type })  -> a ferry (above) from dock to dock ('home' or a cabin record) where the world
                     is now: start { kind: 'moored', waitS } | { kind: 'air', fraction } (that far along the cruise) |
                     { kind: 'air', x, z, headingDeg, heightM } (a way from there) | { kind: 'final' }; or null
ferryRoute(from, to, type)  -> the ferry's way in a calm: { km (the cruise, from the climb-out to the final), path ([{ x, z }]) },
                     or null when no ferry can be flown between them
                     planFerry and ferryRoute plan on the page's own thread (a quarter of a second to seconds): for
                     tests and tools only; the game asks the four below, which never do
planFerrySoon(spec)   -> a promise of planFerry(spec)'s plan (or null), worked out in the planner's Web Worker; the
                     wind is the one at the from-berth when asked
ferryFrom(plan, start)  -> the flight from where `start` puts it ({ kind: 'moored', waitS } | { kind: 'air', fraction } |
                     { kind: 'final' }), cut from a whole ferry planned from the mooring: cheap, on the page
ferryRouteKm(from, to, type)  -> the route as known now for that type: its km (rounded to 0.01), null (no ferry of
                     that type), or undefined (not known yet: its table being read, or the route being worked out in
                     the worker; 'traffic:route' tells when). From the type's shipped table when both docks are in
                     it, else from what was worked out and saved before
ferryPath(from, to, type)   -> that route's way ([{ x, z }]), null, or undefined (being worked out in the worker)
                     every ferry call takes the aircraft type ('beaver' when left out or not known): Routes per type
ferryFlight(from, to, type)  -> the whole flight of a ferry from dock to dock for an aircraft type ('beaver',
                     'seaeagle'), planned with that type's planner and flown in the worker with its body and its
                     pilot's numbers: { s, rollS, airS, finalS, waterS, track, plan, massKg }, null (no ferry, or its
                     flight does not end moored there), or undefined (being flown: 'traffic:flight'
                     { from, to, type, s (null: it does not fly) } tells when)
ferryFlightAt(flight, tS, out?)  -> where that flight is tS seconds after it left the mooring: { x, z, y, headingDeg,
                     speedMs, climbMs, code, index }
ferryFlightFrom(flight, tS)  -> the plan of the rest of the flight from that moment, for spawn or replan; null at a
                     moment an aircraft cannot be put at (the take-off run, low in the climb or on the final, the flare)
ferryFlightMoored(flight, waitS)  -> the flight's whole plan from its mooring, the engine started after waitS
ferryFlightPath(flight)  -> the way the flight takes ([{ x, z }]), for the map
ferryStats()      -> { worker (the planner's worker runs), pending (jobs waiting or under way), table (the Beaver's
                     table's version), tables: { type: version | null }, flights: { known, flown, failed, ms, maxMs,
                     fails } }
soundLevels()     -> the loudness of the engine heard now: { radial, hum, whine, hiss } (the twin's three null until a
                     Sea Eagle was heard), or null before any sound
replan(id, plan)  -> gives aircraft `id` a new plan from where it is; false when it is not there or a wreck
remove(id)  clear()
dueInS()          -> seconds until the next one is due (Infinity when none is)
stats()           -> { steps, ms, aircraft } of the last frame
```

Cost, measured in headless Chromium (software GL): see PLAN piece 42. Tests: `tests/unit/traffic/*.test.js`
(geometry, autopilot on a toy aircraft, avoidance, terrain, spawn planning on made-up terrain, ferries, collision, fleet,
plan phases, liveries, registrations and their ink, the seeded series, the sound's level and Doppler, the twin's
voices; `type-config`, `type-fit-model`, `ferry-types-model` and `type-moorings` for the types), `tests/e2e/traffic.test.js` (the setting,
none in Landing school, the first aircraft of a flight, a pass, an arrival to the berth, a departure, head-on
avoidance, a collision, the map, each copy's own registration with the player's textures untouched). Pictures and an avoidance trace: `node tests/harness/traffic-shots.mjs`.
The ferries: `traffic/ferry-model.test.js` (with a plan the same whatever was planned before, and the flight cut from
the whole ferry the same as planned from there), `traffic/ferry-routes.test.js` (the table, the saved routes, the
jobs, the worker's client with a stand-in worker and with none), `tests/unit/ferry-routes.test.js` (the shipped table
current, well formed and the planner's own for sampled pairs), `traffic/leg-flight.test.js` (the flight model
outside the page against three.js itself, a leg flown whole and the same every time and a few steps at a time, the
track, the plan cut from each kind of moment and flown on to the same mooring, a flight out of time, the jobs' order,
the client with a worker, with one that breaks and with none). Every ferry flown for real by the traffic's pilot on
the core's flight model: `node tests/harness/ferry-flights.mjs [--radius 12] [--shard i/n] [--out file]` (ok,
ok after a go-around, gone round, crash, no plan, for each ordered pair).

### 4.27 Moving the progress to another device: export and import by an animated QR code

Provided by `js/features/devicemove/` (PLAN row 61); `css/devicemove.css`. No service and no events: two buttons in
the Saved data row of the Settings tab (`sim.ui.addSavedDataButton`, 4.8) and their dialogs (`sim.ui.openDialog`).
The game has no server: the progress goes from one screen to the other device's camera, as a QR code that changes.
Both ways are the same: a phone can send to a laptop and a laptop to a phone. There is no link, no address, no share
sheet and no paste box, and nothing leaves the two devices.

**What moves** (`config.js`, `payload-model.js`, pure): the store keys of the progress, `career`, `flightlog`,
`landmarks`, `atmosphere`, `best.rings` (`PROGRESS_KEYS`), and the rules of play, `set.workLevel`, `set.events`,
`set.fuel`, `set.engineStart`, `set.wind`, `set.waves`, `set.time`, `set.daylength`, `set.weather`, `set.traffic`,
`set.wildlife`, `set.trim`, `set.turbo`, `set.dropReplay`, `set.school-coaching`, `set.landmarkRange`,
`set.landmarkMap` (`RULE_SETTING_KEYS`). **What never moves**: the settings of the device (`DEVICE_SETTING_KEYS`:
`ctl`, `q`, `snd`, `res`, `set.textSize`, `set.tone`, and this feature's own `set.moveCode`, `set.moveSpeed`), the
view (`session`, `map`, `mapr`, `mappos`, `task`), caches and the backup. A new setting must be put on one of the
two lists: `tests/e2e/device-move.test.js` presses every setting of the Settings tab and fails for a key on neither.
An import **replaces, it never merges**: a moved key the export does not hold is removed on the receiver.

**The payload.** One packing byte (0 plain, 1 deflate-raw: `CompressionStream`, plain where a browser has none) and
the JSON of `{ f: 1, app, at, keys }`: `f` the format, `app` the save level of the game (`APP_LEVEL`, raise it when
the game starts to save something an older game would lose without noticing), `at` the time, `keys` the values by
store key. The logbook goes whole while the packed payload stays within 6,144 bytes (`LOGBOOK.BUDGET_BYTES`); else
with its newest 50 entries, cut by the flight log's own `trimSave` (4.14), which keeps the totals and grades exact,
and the export says so. A receiver takes at most 65,536 packed bytes, 400 blocks and 1 MB unpacked (`LIMITS`); an
export with no progress in it is not sent and not taken.
Measured on a realistic heavy save (`tests/unit/helpers/heavy-save.js`: 150 docks, 120 landmarks, a full logbook of
200 entries, four aircraft, every upgrade, two captains, a job aboard): 80,959 bytes of JSON, 12,081 packed whole,
**6,302 bytes sent** (newest 50 entries; 3,679 with none). A journey just begun: 693 bytes.

**The fountain code** (`fountain-model.js`, pure). The payload is cut into K blocks of one length, at most the block
size of the chosen code size (`blockPlan`: K = ceil(bytes / block), then the blocks evened out). Frame `seed` carries
one coded block: for `seed` < K the plain block `seed`, for every later seed the XOR of a pseudo-random half of the
blocks, drawn from the seed and the transfer id by a generator that is not linear over GF(2) (mulberry32; an
xorshift is linear, and more than 32 blocks would then never decode from mixed frames alone). The sender shows
seeds 0, 1, 2, ... without end. The receiver keeps every frame that brings something new and solves for the blocks
by Gaussian elimination over GF(2) as the frames come: any K independent frames decode, in any order, whichever were
missed. A frame is 15 header bytes and the block:

| Bytes | What |
|---|---|
| 0..3 | the transfer id: the CRC-32 of the payload |
| 4..6 | the payload's length |
| 7..8 | K, the number of blocks |
| 9..12 | the seed: which frame this is |
| 13..14 | the frame's check: 16 bits of the CRC-32 of the rest of the frame |

So a frame says by itself how the payload is cut, and **the receiver needs no setting**. A damaged frame fails its
check and is dropped. Frames whose id or length differ belong to another export: they are ignored until 3 of them
came in a row (`LIMITS.SWITCH_AFTER`), then the reading starts again with that export (the sender closed and opened
the popup with other progress). Frames with the same id and length but another K are the same payload cut for
another code size: the reading starts again with the new cut **at once**, and frames of two cuts never mix. When K
blocks are solved the payload's own CRC-32 must equal the transfer id, or the reading starts again ("The code was
not read correctly").
Measured (`tests/unit/devicemove-fountain.test.js`, 300 runs each, Medium): frames needed beyond K, from mixed
frames only, 1.6 on average for every K from 33 up (less for a small K), worst seen 9. With 30 % of the frames lost
and the rest in order: 2,400 bytes (K 7) 8.3 frames read, 11.7 shown; 5,000 bytes (K 14) 15.5 read, 21.9 shown;
13,000 bytes (K 35) 36.7 read, 52.2 shown.

**The code** (`frame-text-model.js`, pure; `qr-view.js`). The QR text is `FF1:` and the frame in base45 (RFC 9285),
whose 45 characters are those of the QR alphanumeric mode: 3 % more than raw bytes, and the same text out of every
reader (the browser's own reader gives text only). The digit is the frame format: a text `FF2:` and up is a newer
game's. Error correction level **M** (15 %; L is too little for a screen filmed by a webcam). The code is made by
qrcode-generator 2.0.4 and drawn on a canvas, black on white with the 4 modules of quiet zone, every module a whole
number of device pixels (`layout-model.js` `codeRaster`), as large as the window lets it be (`codeSidePx`: up to
560 CSS px; 352 px on a phone held upright, where a module of the Medium code is 4 CSS px).

| Code size (`FRAME.SIZES`) | Block | Full frame | QR version, modules |
|---|---|---|---|
| Small | 189 bytes | 204 bytes, 310 characters | 10, 57 x 57 |
| **Medium** (default) | 382 bytes | 397 bytes, 600 characters | 15, 77 x 77 |
| Large | 629 bytes | 644 bytes, 970 characters | 20, 97 x 97 |

Each block size is the largest whose frame still fits its version at level M (checked with the library in
`tests/e2e/device-move.test.js`, and against the standard's capacities in `tests/unit/devicemove-layout.test.js`).
Because the blocks are evened out, a code can be one version under its size's largest.
**Speed**: 1, 2 or 4 frames a second, default **2** (the owner: 6 a second was too fast for a laptop camera). The
two choices are small controls on the export (`.dm-tune`), for tuning on real devices without a new build: a new
code size cuts the payload again and starts at its first frame at once; a new speed goes on with the next frame at
once. Both are remembered on the device (`set.moveCode`, `set.moveSpeed`) and never exported.
Time to send at the default (2 a second, Medium), about (K + 1.6) / 2 seconds when every frame is read, and with 30 %
of the frames missed: 2.4 KB 4 s (6 s), 5 KB 8 s (11 s), 13 KB 18 s (26 s); the heavy save above (6.3 KB, K 17) 9 s
(13 s).

**Export** (`export-wiring.js`, `export-view.js`): the dialog shows the code, "This sends: $48,350 · 4 aircraft ·
2 captains · 150 docks found · 86.5 hours flown", the steps for the other device, "Keep this open until the other
device says it has everything. Nothing changes on this device", the two controls and Close. The frames run until
the dialog is closed; the screen is kept awake while it is open where the browser has a Wake Lock
(`wake-lock.js`, taken again when the page comes back to the front). Nothing on the sending device changes.

**Import** (`import-wiring.js`, `import-view.js`, `camera-view.js`, `receiver-model.js`): first the steps for the
other device and **Start camera** (the camera is asked for only on that press). Then the camera's picture
(`getUserMedia`, `facingMode: environment` as a wish: the rear camera of a phone, the one camera of a laptop;
**Switch camera** when the device has more than one; a camera that is not the rear one is shown as a mirror), a frame
to aim with, a progress bar and "Reading: 9 of 17". The picture is read by the browser's `BarcodeDetector` where it
knows QR codes, else by jsQR 1.4.0 on the middle square of the video (at most 720 px), again as soon as the last
read is done (at least 50 ms apart). Errors are said in words with what to do: the camera blocked, missing, in use,
or not there in this browser; a QR code that is not this game's ("This is not a Fjord Floatplane code", the reading
goes on); a newer game's code or save ("Update the game on this device first", with **Reload**); the library not
loaded. Cancel at any time; the camera stops whenever the dialog closes.

**The question.** When everything is read the camera stops and the dialog becomes "Replace the progress on this
device?": a table with **This device** and **Other device** side by side (money, aircraft by type, upgrades,
captains, docks found, jobs done, hours flown, last played), the warning that this device is overwritten and that a
backup is kept, and the buttons **Cancel** (it has the focus, and Escape is Cancel) and **Replace** (red). When this
device has more of anything, or was played later, a stronger warning names it ("Careful: this device has more money
and docks found and was played more recently than the other device. If you replace it, that is lost."). The figures
come from the features that own the records, through `saveSummary(raw)` of the `career`, `flightlog` and
`landmarks` services (4.18, 4.14, 4.24; `summary-model.js` puts them together and makes the words): this feature
never reads inside another feature's record. A save with a record of a later version (`newer`) is refused; what the
restore would drop of a record of this version (`lost`) is named as a warning.

**Replace and Undo** (`backup-model.js`, pure). Replace first writes the present values of the moved keys to store
key `backup` (`{ v: 1, at, keys }`); if that write fails nothing is changed and the dialog says so. Then the moved
keys are replaced (those the export does not hold removed first, which makes room); if a write fails everything is
put back, the earlier backup too. Then `sim.store.lock()` and a reload, as a reset does (4.22): the game starts with
the other device's progress. While a backup is kept the row has **Undo the last import (backup of 21 Dec 2026,
14:05)**: it asks, puts the backup's values back the same way, removes the backup and reloads. One backup: a later
import replaces it. Reset saved data removes it with everything else.

**Libraries** (`libs.js`): qrcode-generator 2.0.4 (21 KB, makes the code) and jsQR 1.4.0 (130 KB, reads it) from
cdnjs, each fetched only when an export or an import first needs it (a plain script tag, as `index.html` loads
three.js: with `crossorigin` set, the saved copy did not answer it in the offline test), and in `LIBS` of both service
workers (section 9), so both work offline (`tests/e2e/offline.test.js`: both libraries are saved, and the export shows
its code with no network).

**Files.** Pure, unit-tested: `config.js` (every number and word), `fountain-model.js`, `frame-text-model.js`,
`payload-model.js`, `receiver-model.js`, `summary-model.js`, `backup-model.js`, `layout-model.js`. DOM and wiring:
`index.js`, `export-wiring.js`, `export-view.js`, `import-wiring.js`, `import-view.js`, `camera-view.js`,
`qr-view.js`, `libs.js`, `compress.js`, `wake-lock.js`, `dom.js`.

**Tests.** Unit: `tests/unit/devicemove-fountain.test.js` (every order, losses, mixed frames only, more than 32
blocks, two exports never mix, another cut starts again, damaged frames, the measured overhead),
`devicemove-payload.test.js` (there and back, the logbook budget, sizes of the heavy save, a newer game refused),
`devicemove-summary.test.js` (the figures by owner, both shapes of the company, the warnings),
`devicemove-backup.test.js` (replace, a failed write put back, undo), `devicemove-layout.test.js` (sizes, whole
device pixels, block sizes against the QR capacities, the libraries in both `LIBS`). Browser:
`tests/e2e/device-move.test.js`. Its round trip goes through the real camera path: the sender's code is filmed off
its canvas as a camera would see it (scaled down, in the middle of a grey picture), 30 % of the frames are dropped
and the rest shuffled, and the receiver's browser plays that film as its camera
(`tests/harness/fake-camera.mjs`), read by jsQR; then the question with both saves, Cancel (nothing changes),
Replace (the sender's progress and rules after the reload, the device's settings its own) and Undo. Codes no sender
shows (a foreign one, a newer format, a newer save, no progress) go through a stand-in for `BarcodeDetector` that
hands over texts, which also tests that path's wiring. It also checks both popups on a 390x844 touch phone and a
desktop (nothing outside the window, no sideways scroll), the code's size and colours, the speeds and code sizes.
**Not tested here, for real devices**: a real camera reading a real screen (focus, glare, moire, hand shake, screen
brightness, the distance), the real `BarcodeDetector` (headless Chromium on Linux has none), the rear camera and
Switch camera on a phone, the Wake Lock, the camera permission prompts of iOS Safari and Android Chrome.

## 5. Events

| Event | Payload | When |
|---|---|---|
| `frame` | `dt` (s) | once per simulated frame (with Turbo several per drawn frame, each with the real frame's dt: 4.21), after physics, the task update and the events below; the world's own motion (camera, particles, clouds) is stepped right after it. Emitted in every mode (in the menu too); not while the loop is frozen by `sim.debug`. |
| `physics` | `dt` = 1/120 | after every physics step in flight |
| `render` | `dt` | after a frame was drawn |
| `reset` | `{ x, z, headingDeg, airborne }` | the aircraft was put somewhere (task start, `placeAirborne`, debug reset). A reset on the water is followed by another with `airborne: true` when a task starts in the air |
| `placement:clear` | `{ x, z, headingDeg, fromX, fromZ, movedM }` | the aircraft, just put somewhere, lay in a dock and was moved clear of it (4.6 "Put at a dock"): where it is now and where it was. No `reset` goes with it: the flight goes on as it was |
| `task:start` | `{ id, task, seed, continued? }` | after `def.start(ctx)`. `seed` is the integer `ctx.rand` was seeded with (fixed by `sim.debug.setTaskSeed`): derive your own repeatable series from it rather than drawing from `ctx.rand`. `continued: true` (no `seed`) when free flight goes on after a finished mission |
| `task:end` | `{ id, task }` | a task was ended or replaced |
| `task:complete`, `task:fail` | `{ id, task, text, stats }` | the result screen is about to show; followed by `task:end`. After a crash `task:fail` comes only when the pilot ends the task from the crash screen (Fly again, Missions, another task start), immediately before `task:end`; a rewind instead means no failure (4.6) |
| `takeoff` | `{ x, z, time, ias, gs }` | the floats have been clear of the water for 1.5 s; position, time and speeds are those of the lift-off moment |
| `touchdown` | `{ x, z, vs, ias, gs, time, pitch, bank }` | first water contact after at least 1.5 s in the air (same object as `plane.lastTouch`) |
| `crash` | `{ reason, x, y, z, ias, gs, vs, time }` | once per crash. The crash screen follows 1.8 s of flying time later, the task still active behind it |
| `result:show` | `{ id, ok, crashed, title, text }` | the result screen came up (`crashed`: the crash screen, the task waiting behind it). The result notes were cleared just before (4.8) |
| `rewind` | `{ fromTime, toTime, seconds, crashed }` | the flight went back from `fromTime` (the crash, or now) to `toTime` (sim seconds), after the core and every `sim.addRewindState` state were restored (4.6) |
| `chunk:add`, `chunk:remove` | chunk record `{ cx, cz, lod, group, cabin?, landmark? }` | a terrain chunk entered / left the scene. `group` is its THREE.Group (local origin at the chunk corner) |
| `menu:open` | `{ paused }` | the menu came up (`paused`: a flight is waiting behind it) |
| `menu:close` | - | the menu was left for the cockpit |
| `menu:tab` | `{ id }` | a menu tab was shown (opened on, selected, or refreshed) |
| `ui:text-size` | `{ size }` | the pilot changed the Text size setting (`'small'` or `'medium'`), after `<html>` was updated (4.8) |
| `tasks:changed` | `{ id }` | a task was registered or replaced |
| `service:added` | `{ name }` | `sim.provide` was called |
| `features:ready` | `{ loaded, failed }` | every feature is installed |
| `map:target` | the target shown `{ x, y, z, label, owner }`, or null | the navigation target shown changed (4.9): another owner, a move, a new label, or none |
| `map:chase` | `{ id, aircraft, reason }` | the pilot's chase of another aircraft began (`id`, `'picked'`) or ended (`id` null; `'dropped'`, `'cleared'`, `'wrecked'`, `'moored'`, `'left'`, `'gone'`); `aircraft` its record as last seen (4.9) |
| `turbo:changed` | `{ rate, reason }` | Turbo's rate changed (4.21); `reason` the auto-off rule, or null |
| `ui:action`, `ui:flash` | `{ label }`, `{ kind, sound }` | a new action on the button, a flash (4.8) |
| `session:reset` | `{ scope, keys }` | saved data is being reset, just before the page reloads (4.22) |
| `cinematic:start`, `cinematic:end` | `{ label, durationS }`, `{ reason }` | a cinematic was asked for (the flight pauses from the next drawn frame), and it ended: `reason` `'done'`, `'skip'` or `'cancel'` (4.23) |
| `pilot:input` | `{ control }` | the pilot touched the controls while a task's autopilot flies: `'throttle'` (lever, W/S), `'flaps'` (button, F) at once, `'stick'` (stick, arrow keys, rudder keys, tilt) once held past 0.3 for 0.25 s. A listener that clears the autopilot gets that frame's input at once; the flaps then move as asked (4.19) |

`takeoff`, `touchdown` and `crash` are collected during the physics steps and emitted once
per frame, after the task's `update`. A water crash usually produces a `touchdown`
immediately before the `crash`.

Events of the features so far: `wind:changed` (4.12), `aircraft:engine`, `aircraft:fuel-low`,
`aircraft:loaded`, `aircraft:unloaded`, `aircraft:refuelled` (4.13), `landing:graded`,
`flightlog:entry` (4.14), `debrief:ready` (4.17), `cabin:discovered`, `career:call`, `rescue:done` (4.18),
`map:mark`, `map:chase` (4.9), `aircraft:trouble` (4.13),
`job:accepted`, `job:done`, `job:lost`, `career:money`, `career:bought` (4.18), `company:assigned`,
`company:delivered`, `company:released`, `company:lost` (4.18.4), `traffic:crash` (4.26: a traffic aircraft is a wreck),
`traffic:route` (4.26: `{ table }` when the route table is loaded, or `{ from, to,
km }` when a route was worked out in the background), `time:changed`,
`weather:changed` (4.19), `school:planned`, `school:cue`, `school:advice` (4.20), `landmark:found`, `settlement:found` (4.24).

Features emit their own namespaced events (`landing:graded`, `cabin:discovered`,
`wind:changed`, ...; PLAN 4.2).

## 6. HUD and menu layout

Six slots take feature widgets. They are sized so that nothing covers the throttle, the
stick zone, the flaps and action buttons, the objective panel or the nav map at 844x390
and on desktop; `tests/e2e/ui.test.js` checks this with two widgets in every slot.

| Slot | Where | Room | Use |
|---|---|---|---|
| `left` | a column under the IAS / ALT instruments | 196 px wide (216 at Text size Medium, where the top bar narrows to keep clear); about 130 px high on a phone (two `.inst.sm`) | small instruments: the aircraft panel (fuel, load, engine out) takes one row |
| `top-center` | a row at the top, centred | the top bar is at most 60% of the width; keep to two short chips | wind, clock |
| `bottom-left` | a row to the right of the power read-out, wrapping upward | `max(120px, 45vw - 170px)` wide | money, timers |
| `throttle` | under the power lever, as wide as its box | one button | the engine switch |
| `bottom` | at the bottom: in the middle where the screen is wide (900 px and more), else left of the action button and the flaps; over them and the power read-out, right of the power lever, on an upright phone | one small note of one or two lines (`min(420px, 100vw - 760px)` wide in the middle) on a solid ground; it takes its own touches (the stick zone lies under it on a phone) | a note with a button about what is under way: the work game's Complete note (4.18) |
| `card` | in the top-centre column under the objective panel (at the left edge on an upright phone) | as wide as the column; a small card on a solid ground | a message card that closes on a tap: the pay slip, the lesson caption, Coast Air's card for an aircraft lost (4.18.4) |

The throttle column holds the core's read-outs: the TURBO button on top (4.21: held down to run; hidden with the Turbo setting Off), PWR, RPM and the trim indicator (with its ▲ ▼ buttons
on Manual, 34x30 px, 4.6).

Ready-made classes: `.inst` / `.inst.sm` (instrument box with `.lbl`, `.val`, `.sub`) and
`.chip` (one-line pill with an optional `.lbl`). Slots ignore pointer events; a widget that
must be tappable sets `pointer-events: auto` itself. An empty slot takes no room.
Update a widget's text only when the value changes (PLAN rule 8).

Nothing puts a message in the middle of the view (PLAN 39). The middle keeps only the stall warning (`#warn`, a
cockpit warning) and the flash (a tick or a cross for 0.8 s). The messages are small (the toast 13 px, 12 px on a
phone held sideways, 11 px upright; the task card's line 13 / 12 px), on a solid ground (`--msg-bg`: nothing shows
through them), and stack in the top-centre column under the chips: the task card (`#obj`), the `card` slot (the pay
slip for 6 s after UNLOAD, the lesson caption), then the toast. So they stay clear of the aircraft, the
instruments, the `left` slot (fuel, load, engine), the nav map, the throttle and the buttons. On a phone held
sideways (430 px high or less) the task card steps aside while a card shows, so the column stays above the
aircraft. On an upright phone the toast is at the top right under MAP | CAM | MENU and the place of the Reset view
button (4.25), above the nav map, and the task card and the `card` slot are at the left edge. The top-centre row keeps the height of MAP | CAM | MENU (less its
gap) even without chips, so the objective panel never rises beside those buttons. A tap anywhere on a message closes
it and reaches nothing under it (`sim.ui.tapToClose`, 4.8). `tests/e2e/ui.test.js` checks a long toast at 1280x720,
844x390 and 390x844 against the aircraft, the controls and the HUD boxes, and the tap on each kind of message.
On touch devices the stick zone is the right 55% of the screen below the top 22% (the nav map panel above it
takes its own touches, 4.9); the top-center slot lets touches through. Keep messages short.
The radio card of a distress call (4.18.3) is a widget of the `left` slot with its own TAKE / PASS buttons (solid,
like the messages); the second mark (`sim.map.setMark`, 4.9) is the HUD's `#mk2` pin beside the target marker, and
the chase's blue marker (`sim.map.chase`, 4.9) the `#mk3` pin; the chase's lines are a row of the nav panel (`#nav-ch`).

**A phone held upright** (`@media (orientation:portrait) and (pointer:coarse)` in `css/base.css`, with a line each in
`school.css` and `career.css`). Every control scheme works this way up (the touch stick does not care, and tilt reads
the phone in the screen's own frame via `screen.orientation.angle`, `js/core/input.js`), so nothing asks the pilot to
turn the phone; the HUD is laid out for the narrow screen, top to bottom: IAS and ALT with a compact MAP | CAM | MENU
row that clears them, under that row the place of the Reset view button (kept free, 4.25) and under it the toast, the
`left` slot under IAS and ALT; from `--pt-y` (162 px, 188 at Text size Medium: the toast's room ends there) the
wind chip, the objective panel and the `card` slot (the pay slip, the school's caption) at the left (178 px wide
while the map shows) and the nav map at the right beside them; the flash
at mid-height; then the throttle, readouts and buttons. The action button stands
over the flaps, the coach pad over both, and a `bottom-left` chip stacks its label over its value, clear of the flaps.
`tests/e2e/ui.test.js` checks at 390x844, Small and Medium, that none of these boxes overlap and that no prompt asks
to turn the phone sideways.

The menu is a column: title, tab bar, one scrolling pane, Start row. At 844x390 the tag line
is hidden and the pane gets about 240 px of height. Put long content in your own tab.

**The Help tab** (`#pane-help > #help`). The words are data in `js/core/help-model.js` (pure, a classic script,
unit-tested in `tests/unit/help-model.test.js`): `helpSections(control)` gives, for the Controls setting (`keys`,
`tilt`, `stick`), the same nine sections in the same order (Getting started, Your controls, On the screen, Flaps trim
and turbo, Work and jobs, Distress calls and traffic, Trouble and repair, Rewind, Flying tips and lessons), each
`{ id, title, open, items: [{ term, text }] }`; only the keyboard's `controls` section adds `keys` (a table of key caps,
`helpKeyRows()`), and a key hint in a line shows only on the keyboard. In a line, `` `I` `` is a key cap and `{BOARD}`
a button or label on the screen (`helpRuns(line)` splits them). `js/core/help-view.js` draws it (`renderHelp()`,
textContent only): one `<details class="hs">` per section (the first two open), the items as a `<dl>` (term beside its
line from 481 px wide, over it on an upright phone), the keys in two columns (one on a phone). `menu.js` calls
`renderHelp()` when the menu opens and when Controls changes; a section the player opened or closed stays so. Sizes
are `calc(Npx + var(--tx))` (Text size). When the game changes what a player does, change the line here: the help
text must match the game (the debrief's landing speed is checked against it, 4.17). `tests/e2e/ui.test.js` checks the
sections, the Controls switch and that nothing runs off the side at 390x844, Small and Medium.

## 7. Adding a feature

1. Code goes in `js/features/<name>/`: `config.js` (named constants with units),
   `*-model.js` (pure logic: no DOM, no THREE, no `sim`), `*-view.js` (THREE, DOM, audio),
   `index.js` exporting `install(sim)` that wires them together. Styles go in
   `css/<name>.css` (already linked from `index.html`).
2. A new feature name is added to `FEATURE_NAMES` in `js/features/index.js` and gets a
   `<link>` for its stylesheet. The seven planned ones are already there.
3. Talk to the core only through `sim`. Talk to other features only through
   `sim.service(name)` (handle `null`) and events. Never import another feature.
4. `install` may be async. If it throws, the loader logs it, lists the feature in
   `sim.features.failed` and carries on with the others.
5. Per-frame work: subscribe to `frame` (once per frame) or `physics` (120 Hz, keep it tiny).
   Allocate nothing there.
6. Persist through `sim.store` with one versioned object.
7. Tests: unit tests for every model file in `tests/unit/`, at least one browser test in
   `tests/e2e/` (section 8).
8. After adding, removing or changing any file the game loads, run
   `node tools/gen-precache.mjs` (section 9). The unit suite fails if you forget.

Sketch:

```js
// js/features/wind/index.js
import { createWindField } from './wind-model.js';
export function install(sim) {
  const field = createWindField();
  const level = sim.ui.addSetting({
    id: 'wind', label: 'Wind', default: 'off',
    options: [{ value: 'off', label: 'Off' }, { value: 'easy', label: 'Easy' }, { value: 'real', label: 'Real' }],
    onChange: value => field.setLevel(value),
  });
  field.setLevel(level.get());
  sim.env.wind = (x, y, z, timeS, out) => field.sample(x, y, z, timeS, out);
  sim.on('task:start', () => field.roll(Math.random));
  sim.provide('wind', { level: () => level.get(), report: () => field.report() });
}
```

## 8. Tests

Run from `seaplane/`:

```
npm run test:unit                      node --test "tests/unit/**/*.test.js"   (seconds, no browser)
npm run test:e2e                       every e2e file: node tools/e2e.mjs, 4 files at a time, the slowest first
                                       (16 to 20 minutes on 4 cores with another suite running alongside; 4 at a time beat 2 and 3)
npm run test:e2e:quick                 only the e2e files related to what changed since main (tools/e2e-related.mjs)
npm run test:e2e:quick -- trim ui      only the e2e files whose name contains one of the words
npm test                               unit, then the full e2e suite
node --test tests/e2e/seams.test.js    one file, plain node --test
```
While iterating, run the quick variant (`--list` shows the files it picked and why, without running them;
`-j N` sets how many files run at a time; anything after a second `--` goes to `node --test`, e.g.
`npm run test:e2e:quick -- trim -- --test-name-pattern=Auto`). Run the full suite once before a merge.
The related files are a heuristic: a changed e2e file or harness module (the files that import it; `game.mjs`:
all), a classic script in `js/core`/`js/api` (the files named after it and every file that names one of its
top-level functions or variables), a feature folder (the files named after the feature and those that use its
services), css and `index.html` (ui, text-size and the feature's files), the service workers (offline), plus
`boot` and `golden` whenever game code changed. `tools/e2e.mjs` keeps the seconds each file took in
`tests/.cache/e2e-durations.json` and starts the slowest first next time.

**Keeping the e2e suite fast.** Rendering is the cost: software GL (SwiftShader) is CPU-bound, a drawn frame
takes 0.5 to 3 s depending on the viewport and the load, and the first drawn frame of a page costs 10 to 20 s
more (its shaders are compiled for the screen). Hence:
- The harness freezes the real-time loop from the first script on (an init script, before any frame): a boot
  takes about 5 s instead of 30 to 50 s. A test that needs the menu drawn draws it (`renderFrames`).
- `renderFrames(n)` lets the terrain stream in without drawing and then draws exactly `n` frames: ask for the
  frames the test needs (the HUD is redrawn with the first; drawn frames move nothing: the chase camera, the particles
  and the clouds move with simulated frames, `advance()` or `sim.debug.frame()`, and a reset or `camInit = false` puts
  the camera behind the aircraft at once; Turbo's read-out waits for 0.25 s of frames, a drawn
  frame counting 0.1 s at most), not frames to wait for terrain.
- Simulate with `advance()`; draw only to look at the picture, the HUD or the map. Use a small viewport
  (`size: { width: 400, height: 225 }`) where the size does not matter; frames cost about their pixel count.
- Never wait for wall-clock time where a debug call can step the game; the suite runs several browsers at once
  on few cores, so real-time waits stretch.
Nothing is installed by these commands. The e2e suite needs the globally installed
Playwright with Chromium; the harness loads it with `createRequire`. three.js is fetched
once with `npm pack three@<THREE_VERSION>` into `tests/.cache/` (git-ignored; the harness serves the CDN's URLs
from that copy). Screenshots go to
`tests/artifacts/` (git-ignored).

**Unit tests** import ES modules directly (feature model files) or load the classic API
files with `tests/unit/helpers/load-classic.js`.

**E2E tests** use `tests/harness/game.mjs`. There is no web server: every request is
intercepted and answered from disk (`https://game.test/` is the repository, the CDN is the
npm copy of three.js, fonts are stubbed, anything else is refused). Headless Chromium
renders at about one frame per second, so the harness freezes the real-time loop and tests
fast-forward with `advance()`. Use `game.evaluate(() => element.click())`, not `page.click()`.

```js
import { launchGame } from '../harness/game.mjs';
const game = await launchGame();                 // { size: 'desktop' | 'phone' | {width,height}, touch, storage, boot, serviceWorkers,
                                                 //   scale, launchArgs, permissions }
await game.startTask('free', { seed: 1 });       // -> snapshot
await game.advance(20);                          // 20 simulated seconds -> { frames, mode }
const state = await game.snapshot();
const value = await game.evaluate(fn, arg);      // run in the page; window.SeaplaneSim is the API
await game.setSize('phone');                     // 844x390; 'desktop' is 1100x620
await game.screenshot('tests/artifacts/x.png');  // renders a few frames first
await game.reload();
game.assertNoErrors();                           // console errors and page errors collected since launch
game.clearErrors();                              // after provoking one on purpose; returns them
await game.close();
```
Defaults: Fast graphics and sound off (`ff.q`, `ff.snd`), service workers blocked, touch
contexts use the touch stick. `storage` entries are put in before every load of the page when the key is not there,
so a key the game removed comes back with a reload: set such a key in the page instead. `launchArgs` are extra
switches for the browser and `permissions` extra permissions of the page: `tests/harness/fake-camera.mjs` gives the
browser a camera that plays a film the test wrote (`writeFilm(pictures, side, fps)` -> a `.y4m` file,
`cameraArgs(file)` -> the switches, `removeFilm(file)`; 4.27). The two QR libraries of 4.27 are answered from their
npm copies (`three-cache.mjs`: `ensureQrLibraries()`), like three.js. `tests/harness/flights.mjs` has page-side helpers
(`flyTakeoff`, `restoreDefaults`).

Pictures: `node tests/harness/lookbook.mjs [--quality low|high] [--size desktop|phone|hd] [--presets a,b] [--views a,b] [--out dir]`
renders the presets and camera views of `tests/harness/look-presets.mjs` to
`tests/artifacts/look/<quality>-<preset>-<view>.png` (`<quality>-<size>-<preset>-<view>.png` at another size than
desktop; `hd` is 1280×720). Views include `open` (afloat on open water) and `air-1500` (1,500 ft). Use it to look at a change of the
renderer or of a sky preset, and to compare the default picture before and after.
`look-presets.mjs` also exports the page-side helpers the rendering tests use (`applyPreset`,
`placeView`, `samplePicture`: a coarse read-back of the canvas).
`node tests/harness/atmosphere-shots.mjs [--size desktop|phone] [--looks dusk,midday-fog] [--views water,air,high] [--out dir]`
renders the times of day and the weathers through the `atmosphere` service (1280x720 on High, or a
844x390 touch phone on Fast) to `tests/artifacts/atmosphere/<size>-<look>-<view>.png`.
`node tests/harness/dock-shots.mjs [--quality low,high] [--out dir]` renders, on a 844x390 touch phone, the home
dock, a cabin dock from three distances, the supply-run dock and the target marker in view and behind a ridge to
`tests/artifacts/docks/<quality>-<shot>.png`.
`node tests/harness/home-dock-shots.mjs [--quality low,high] [--out dir]` renders the home dock on the shore: the
menu backdrop at four angles of its orbit, the start of a flight, the pier from above and close views, to
`tests/artifacts/home-dock/<quality>-<shot>.png`.
`node tests/harness/water-shadow-shots.mjs [--sizes desktop,phone] [--shots a,b] [--quality high|low] [--perf 1] [--out dir]`
renders the aircraft's shadow and reflection on the water (4.4.6): at the home dock, taxiing (also toward the sun),
low passes at 30 m and 100 m, a bank turn and along a shore, in the morning, at noon, under a high summer sun and an
overcast, on calm and choppy water, from the chase and the wide camera, on a 1280x720 desktop and a 390x844 phone at
scale 2, to `tests/artifacts/water-shadow/<size>-<shot>.png`; `--perf 1` adds frame time and draw calls
(`<size>-perf.json`). It exports its page-side helpers (`SHOTS`, `applyLight`, `applySea`, `placeScene`).

What exists: API unit tests; boot without errors; every built-in task starts and survives
20 simulated seconds; scripted take-off; events; **golden trajectories** (two scripted
flights compared sample by sample with a recording, tolerance 0); the wind, mass,
engine and swell seams; settings, menu, HUD slots, toast, action button, map layers; the nav map (`tests/unit/map-view-model.test.js`,
`tests/unit/map-gesture-model.test.js`, `tests/unit/map-panel-model.test.js`, `tests/unit/api-map-target.test.js`:
camera, gestures, the panel's size, the target store;
`tests/e2e/nav-map.test.js`: real multi-touch through CDP `Input.dispatchTouchEvent`, also one finger moved per event
as a phone sends them and a cancelled touch, the mouse, nothing reaching the flight controls, the target and its edge
arrow, pictures at 1280x720 and 844x390; `tests/e2e/nav-map-panel.test.js`: a phone held upright at 390x844, two
fingers with no pinch, one finger that moves the panel and cannot lose it at any edge, two fingers of which one
lands beside the small map (in both orders, with the stick and with tilt steering) and the fingers beside it that
stay the stick's, the tap, the grips and their limits, the size after a reload and a turn of the screen, the large
map, the double tap, the draw time, the widest zoom on the tall and the wide large map (terrain everywhere from the
base tiles, no tile made twice), the chase's lines in a panel of any size, and the mouse on a desktop;
`tests/unit/map-shortcut-model.test.js`, `tests/e2e/nav-map-captains.test.js`: the buttons of the Coast Air captains
in the map's title bar, 4.9); the other aircraft on the map and the chase (`tests/unit/api-map-aircraft.test.js`,
`tests/unit/map-chase-model.test.js`, `tests/e2e/chase.test.js`, 4.9); looking around the aircraft (`tests/unit/orbit-cam-model.test.js`,
`tests/e2e/orbit-camera.test.js`, 4.25); world
and cabins (`tests/unit/cabin-sites.test.js`: the rule on made-up coasts and the real one;
`tests/e2e/cabins.test.js`: model, clearing, glow, map); landmarks and settlements
(`tests/unit/landmark-sites.test.js`: which chunks, every kind, each where it belongs, worker-safe;
`tests/unit/landmark-model.test.js`: surfaces that face the right way, buildings on their ground, solids, the
boat's berth side clear under the wing; `tests/unit/landmarks-feature.test.js`: names, finds, the career's and the
scenic tour's use of them; `tests/e2e/landmarks.test.js`: a model on every kind's chunk, no shader compiled when
one comes into view, the tower solid to its top, the light at night, a find, the village's and the boat's berths); default values of `sim.env` and their arrival in the renderer (`world.test.js`); the picture
follows sun, sky colours, fog, cloud cover and sea state, the uniform block reaches materials created
later, the environment map is rebuilt sparingly (`render-env-fast.test.js`, `render-env-high.test.js`:
one suite, `tests/harness/render-env-suite.mjs`, in two files so both graphics settings run side by side;
High graphics is slow in software GL), `sim.world.shelterAt` against the written rule; offline start
through both service workers; precache lists up to date; the wind and waves (`wind*.test.js`,
`waves.test.js`), aircraft systems (`aircraft.test.js`: Fuel & weight Off and Real, loads, fuel, engine,
engine trouble, unload action) and flight log (`flightlog.test.js`: gentle,
firm and crash landings, logbook, reload) features; rewind (`tests/unit/rewind-history.test.js`, the ring
buffer; `tests/e2e/rewind.test.js`: crash screen, exact restore and replay, rewinding again, short flights,
pause menu, the countdown, fuel); the people and places of the jobs (`tests/unit/missions-*.test.js`:
every model on made-up terrain and the real one; flown in the browser by `tests/e2e/career-skills.test.js` and
`career-events.test.js`, 4.18.1 and 4.18.3; `tests/harness/fire-task.mjs` registers a test-only fire task for
`fire-drop.test.js` and `drop-replay.test.js`); the living world (`tests/unit/wildlife/`:
every model, planning on the real coast; `tests/e2e/wildlife.test.js`: spawning, caps on a long
flight, the setting, the map, a mast beside the Sea Eagle's outer wing); the crash
debrief (`tests/unit/debrief-analysis.test.js`: a synthetic flight for every cause, the record, the limits;
`tests/unit/debrief-guidance.test.js`: the figures at impact and the recipe for every cause, targets per mass and
flaps, the timeline's key moments; `tests/e2e/debrief.test.js`: a fast and steep landing, a dive, a nose-down
touchdown, a stall and a hillside flown into, rewind and a second crash, result notes, the phone layout with its
buttons in view and the debrief scrolling); the elevator trim (`tests/unit/trim-model.test.js`: limits, rate, the
Auto state machine; `tests/e2e/trim.test.js`: hands-off speeds at every trim, keys and buttons, Auto on a held
tilt, the flare, the take-off run, task start, rewind, the setting, screenshots); smooth frames
(`tests/e2e/smooth.test.js`: no shader compiled when wildlife first comes into view on Fast and High, new terrain
joining a few chunks a frame nearest first and uploaded before a turn shows it, adaptive resolution down and up,
the `?perf` overlay); the frame budget (`tests/unit/frame-budget-model.test.js`: order, floors, Sharp, hysteresis,
fades; `tests/e2e/frame-budget.test.js`: details before resolution, rungs restored, level 0 unchanged to the bit,
render targets and FXAA following the ratio, the canvas filling the viewport at phone sizes); the work game (`tests/unit/career-*.test.js`: names, the berth watch, the saved sites, the
queries, boards, pay, the journey, the Work tab, the hangar; `tests/e2e/career-cabins.test.js`:
discovery, missions left alone, the service, the map, a reload; `tests/e2e/career-work.test.js`: the work loop end to
end; `tests/e2e/career-hangar.test.js`: upgrades and the fleet of aircraft, 4.18); time of day and weather
(`tests/unit/atmosphere-sun-clock.test.js`, `atmosphere-sky-weather.test.js`: the sun's path, the clock, the sky
keys, every weather, blends, the Changing roll; `tests/e2e/atmosphere.test.js`: the three settings, a whole cycle
without a jump, blends without a pop, fog in the picture, overrides, rewind, a reload, the phone layout, 4.19); the
cinematic pause and the drop replay (`tests/unit/cinematic-model.test.js`, `tests/unit/drop-replay-model.test.js`,
`tests/e2e/drop-replay.test.js`, frame sequences by `tests/harness/drop-replay-seq.mjs`, 4.23); draw calls and
colour (`tests/unit/static-merge.test.js`: what is merged and what is kept, positions in the model's space;
`tests/e2e/colour.test.js`: the Colour setting's buttons, Filmic and Neutral on Fast and High, Neutral switched at
once on High, the tree cards' cut on Fast and hash on High, 4.4.4, 4.4.5); a picture that does not flash
(`tests/unit/height-map-sync-model.test.js`: a move is sent with the next frame, joined chunks together;
`tests/unit/flash-probe-model.test.js`: white, flat, bright and dark flashes of a part or the whole, one frame long
or built up over a few, slow or lasting white is scenery, the line; `tests/e2e/flash.test.js`, with
`tests/harness/flash-watch.mjs`: the water across a chunk border, the log's line for a flash made by hand, the
picture after a lost WebGL context, the renderer's state after every helper pass on High, the log off by default,
4.4.7).

The golden fixture (`tests/fixtures/golden.json`) was first recorded from the original
single-file game; since piece 14 (PLAN 1.7) it holds the trajectories of the realistic drag and
propeller model, re-recorded with `node tools/record-golden.mjs "<what>"`. With still air and the
default aircraft the trajectory must stay identical (the debug-API replay sets Trim to Manual: its
scripted pilots hold steady inputs that Auto would take over). Re-record only when a change to the flight
model is intended, and say so in the commit.

## 9. Offline

`sw.js` (this game) and `../sw.js` (the games hub) save the game for offline play. Because
the game is many files, both follow the same rule: a version is saved whole and straight
from the server, and the page is answered from that saved version just like its files, so
page and files always match. Each `VERSION` is a content hash of the files in its list; the
browser installs the new worker when it changes. `js/core/pwa.js` reloads the page when a
new version takes over while the menu is showing (never during a flight). The bottom of the
Settings tab shows the running version: `pwa.js` posts the message `'version'` to the worker
that controls the page and shows the `VERSION` it answers (`Version 1fc0198b2400`, or
`Version hub …` when the hub's worker serves the page; `Version: not saved` with no worker).

`node tools/gen-precache.mjs` rewrites `CORE` and `VERSION` in `seaplane/sw.js` and the
seaplane part of `GAMES_FILES` and `VERSION` in `../sw.js` from the files present (everything
under `seaplane/` except `tests/`, `tools/`, `docs/`, hidden files, `package.json`, the
README and `sw.js` itself; the cover pictures go to the hub only). It is idempotent;
`--check` only reports. Do not edit the lists by hand. CDN libraries are listed in `LIBS` in
both workers, by hand: three.js with its add-ons, and the two QR code libraries of 4.27 (qrcode-generator 2.0.4 and
jsQR 1.4.0 from cdnjs), so an export and an import work with no network once the game was saved
(`tests/unit/devicemove-layout.test.js` checks that both lists hold them).

## 10. Gotchas

1. **Cabins are searched along the shoreline, not at random points.** The original rule (ground
   1.8 to 5 m, slope at most 0.12, open water within 30 m, at random points) found no cabin in
   14,641 chunks of this steep coast. The rule in `js/core/cabin-sites.js` (section 4.7) walks
   the waterline instead and lays the whole site out from it. It runs in the terrain worker as
   source text: it must not use any name from outside `createCabinSiteSearch`, and a change to it
   changes every cabin record (and so the `id`s players have saved), so treat it like a save
   format. The worker agrees with the main thread only because both call `terrainHeight`; never
   feed it a chunk's mesh or a level-of-detail grid.
2. Function hoisting does not cross script files (section 2).
3. `sim.debug.advance()` does not render and does not stream terrain. Physics does not need
   loaded chunks (it samples terrain height directly), but anything that looks at chunk
   records (cabins of loaded chunks, map tiles) needs `renderFrames()` first.
4. `frame` is not emitted while the loop is frozen by `sim.debug.setRealtime(false)`, except
   from `advance()`.
5. Timers: the simulation clock is `plane.time` / `ctx.time`. Do not use `setTimeout` for
   gameplay; it does not advance in `advance()`. (The water bomber used one for its verdict; its drop now
   falls on `ctx.time`.)
6. `ctx.rand` is reseeded at every task start (`sim.debug.setTaskSeed` fixes it); use it, not
   `Math.random`, for anything a test should reproduce.
7. After `resetPlane` / `placeAirborne` the read-outs (`ias`, `pitch`, `heading`, ...) are
   valid immediately. (In the original they were stale until the first physics step; the
   golden fixture was recorded with them refreshed.)
8. `placeAirborne(pos, heading, speed)`: `speed` is airspeed; the wind at that point is added
   to get the ground velocity.
9. Ground-relative things stay ground-relative with wind: water drag on the floats, the
   crash checks, touchdown `vs`. Aerodynamics (lift, drag, stall, `alpha`, `beta`, control
   authority) use the air-relative velocity. On the water two more effects of the wind are
   added (`WATER_WIND` / `waterWindage()` in `js/core/physics.js`): its push on the airframe,
   so the aircraft sails downwind at idle once the wind passes about 12 kt, and a
   weathervane moment, so the nose swings into the wind and holding a heading across a
   strong wind takes rudder and power. Both are products of the wind vector and exactly
   zero in still air (the golden flights are unchanged).
10. The result screen after a crash comes 1.8 s of flying time later (it was a wall-clock
    timer before), so `advance()` covers it. The task is still active then (`sim.activeTaskId()`); it
    fails and ends only when the pilot leaves the crash screen without rewinding.
11. Cabins, rocks and trees exist only on chunks near the aircraft; `chunk:add` fires again
    when a chunk is rebuilt at another level of detail.
12. `sim.env.fog.density` is set by the core at load to match the graphics quality (read it
    before you scale it). The sky is veiled only by the part above 0.00025 (4.4).
13. The unit test "both service workers are up to date" fails after any change to a game
    file until `node tools/gen-precache.mjs` is run. That is on purpose.
14. `sim.startTask` goes fullscreen on touch devices, like the Start button. In tests call
    `game.setSize()` (it leaves fullscreen first) rather than resizing the page directly.
15. **Draw from `RENDER_POSE`, not `st`.** Physics steps at 1/120 s and the screen at whatever the device
    gives; drawing the last physics state made turns judder. `js/core/render-pose.js` keeps the pose before
    the last step and `renderFrame` draws the aircraft, the camera, the water's position and its clock at
    the point between the two steps that the frame's time reaches (`acc / FIXED`). Debug frames
    (`advance`, `renderFrames`) end on a whole step, so they draw `st` exactly. Physics and the golden
    flights do not change. The water mesh follows the drawn pose continuously (it used to jump on a 40 m
    grid, which re-sampled the swell).
16. Terrain chunks do not join the scene when the worker answers: they wait in a queue
    (`js/core/chunk-arrivals.js`) that each frame works through for 3 ms, nearest and in-front first, cabin
    models as separate jobs. Look at `chunks` only after `renderFrames()` (which waits for the queue, and for
    every chunk around the aircraft to have the detail of its ring: the frame loop asks for the chunks of a new
    place only every 8 frames, so an empty queue right after a task start or a reset is not yet the terrain),
    not after a bare timeout. A request still on its way for a chunk that already has the wanted detail is
    dropped (`updateChunks`): its answer used to replace the right chunk with one at a stale detail, rebuilt a
    third time 8 frames later, which made a picture drawn after `renderFrames()` change by itself.
17. A new kind of model shown mid-flight compiles its shaders on the frame it first appears (a visible
    hitch on a phone). Register it, or a stand-in with the same materials, with `sim.world.warmUp`.
    `renderer.info.programs.length` must not grow in flight; the `?perf` overlay shows it.
18. The frame budget (4.4.3) counts only real-time frames, so tests and screenshots always draw level 0: the
    setting's own pixel ratio and every detail. `renderPixelRatio` is what is drawn now; `PIXEL_RATIO` is the
    setting's. Tests move the ladder with `setFrameBudgetLevel(level)` and `applyFrameBudget(1)` (finishes the
    fades), and feed made-up frame times to `adaptResolution(ms)`.
19. The shared uniform block (4.4.1) relies on three.js handing typed-array uniform values on by
    reference when it copies a uniform list (`UniformsUtils.clone`; so r128, so r188). The CDN version is pinned;
    when three.js is upgraded, the test "a material created later, with its own shader hook, reads the
    same uniform block" tells whether that still holds.
20. Reflections on paint and glass (the environment map) lag a changing sky by up to
    `ENV_MAP.minIntervalS`; the sky, the light, the haze and the water follow at once.
21. Cloud shadows are cast along `sunDir`, but never flatter than from a sun 14 degrees up, so that
    a low sun does not send them racing over the land.
22. A uniform that places a texture and the texture itself must reach the GPU in the same frame (4.4.7): the water's
    height map and `uHM` are only ever set together, by `sendHeightMap()`. And `sim.debug.renderFrames` is not how
    the loop draws: it lets the terrain settle and sends the height map first. To see what a player sees over
    several frames, draw with `renderFrame(dt)` (the flash watch does).
