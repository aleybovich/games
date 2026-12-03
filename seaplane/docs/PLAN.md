# Fjord Floatplane: from simulator to game

Work plan for turning the flight sim into a game with stakes, a world that pushes back,
and progress that carries over. This file is the brief every contributor works from.
`docs/ARCHITECTURE.md` (written in phase 0) is the definitive API reference.

## 1. What we are building

### 1.1 Wind and water reading
- Menu setting **Wind: Off / Easy / Challenging** (persisted).
  - **Off**: exactly today's behaviour. Still air, today's swell.
  - **Easy**: light and steady. Roughly 0–8 kt, gentle gusts, slow shifts, mild terrain effects.
  - **Challenging**: a *wider range*, not "always strong". Any flight can be dead calm
    (glassy water), a moderate breeze, or a gusty 20–25 kt day with real shear behind ridges.
    Conditions are rolled per flight and drift over time.
- Wind field: base wind + gusts + terrain effects (shelter in the lee of high ground,
  downdraft on the lee side of ridges, lift on the windward side).
- Flight physics use air-relative velocity: crosswind drift, groundspeed vs airspeed,
  longer or shorter take-off runs, weathervaning and drift while taxiing and docking.
- Sea state follows the wind: swell height, whitecaps, wind streaks, calm patches in the lee.
  The pilot can read wind direction and strength from the water.
- **Glassy water**: in a dead calm the surface is a mirror and height is hard to judge.
- Aids: windsock at docks, smoke drift, a HUD wind readout (always on in Easy, coarse or
  delayed in Challenging so reading the water matters).

### 1.2 Cabin network and career
- Shoreline cabins become persistent places with names. Land and taxi up to one to
  **discover** it; discovered cabins stay on the map between sessions.
- A **Bush pilot** career mode: cabins post jobs (mail and cargo, passenger pickup,
  medevac on a clock). Jobs pay money; money buys fuel, repairs and a few upgrades.
- A **logbook**: flights, hours, landings with grades, cabins found, earnings.
- Reputation tiers unlock harder job types.

### 1.3 Payload and fuel
- Cargo and passengers have weight; weight changes take-off run, climb and stall speed.
- Fuel burns with power, limits range, and weighs something. Refuel at home and at cabins
  with a fuel cache.
- The classic puzzle: you got into a small lake, can you get out with this load?
  Show an estimated take-off run; let the pilot leave cargo behind and make two trips.

### 1.4 Weather and time of day
- Time of day with a moving sun: morning, midday, golden hour, dusk. Cabin windows and
  aircraft lights matter at dusk.
- Weather: clear, haze, overcast, fog banks that sit low in the fjords.
- Both are selectable in the menu and usable as **job modifiers** ("deliver before dark",
  "medevac in fog").

### 1.5 Missions and character
- **Sightseeing**: a passenger scored on smoothness (g, bank, sink rate), not speed.
- **Search and rescue**: a vague tip ("smoke somewhere north of Raven Sound"); find and land.
- **Engine failure**: dead-stick glide to the nearest usable water.
- **Short lake**: get in and out of a small tree-ringed lake with a load.
- **Landing grade** for every landing, shown on touchdown and stored in the logbook.
- **Living world**: whales, fishing boats and ferries with wakes, birds. Collisions matter.

## 2. Engineering rules

These apply to all new code and to any existing code we touch.

1. **Small, named functions.** One job each. If a function needs a comment to explain
   its second half, split it. No 200-character one-liners; one statement per line.
2. **Modules with one responsibility.** New features live in `js/features/<feature>/`
   as ES modules. A feature is split into:
   - `model` files: pure logic, no DOM, no THREE, no globals. Unit-testable in Node.
   - `view` files: THREE objects, DOM, audio.
   - `index.js`: wires model and view into the sim through the public API. Nothing else.
3. **No reaching into core internals.** Features talk to the core only through the API in
   `docs/ARCHITECTURE.md`. If the API lacks something, extend the API (small, documented,
   general) rather than poking at a global.
4. **Features do not import each other.** They cooperate through services and events
   (section 4). A feature must work when another feature is missing or switched off.
5. **Named constants, no magic numbers** in gameplay code. Tunables sit in a `config.js`
   per feature, with units in the name or a comment (`GUST_MAX_KT`).
6. **State is explicit.** One state object per feature, saved through `sim.store`.
   Saved data carries a version number and survives missing or older fields.
7. **Tests.** Every model file has unit tests. Every feature has at least one browser
   smoke test using the harness. Tests must pass before a feature is called done.
8. **Performance.** The game runs on phones. No per-frame allocation in hot paths, no
   per-frame DOM writes that do not change, respect the Fast graphics setting.
9. **UI.** Reuse the existing glass-cockpit look (CSS variables, `.inst`, `.btn`, `.seg`).
   Check every new panel at phone landscape size (844×390) and on desktop.
   Touch controls must stay usable: nothing may cover the throttle, stick zone or flaps.
10. **Offline.** Everything the game loads must be in the service worker precache list
    (generated by `tools/gen-precache.mjs`; do not hand-edit the lists).

## 3. Code layout (target)

```
seaplane/
  index.html              markup only: HUD, menu, script and style tags
  css/                    base.css (existing styles) + one file per feature
  js/core/                the existing sim, split by subsystem (classic scripts, load order matters)
  js/api/                 the public API: events, env, aircraft, services, store, ui, map, debug
  js/features/<name>/     ES modules: config.js, *-model.js, *-view.js, index.js
  js/features/index.js    loads every feature
  tests/unit/             node --test, pure model tests
  tests/e2e/              node --test + headless Chromium through tests/harness
  tests/harness/          serves the game from disk, steps the sim without rendering
  tools/gen-precache.mjs  regenerates the precache lists in both service workers
  docs/                   PLAN.md, ARCHITECTURE.md
```

## 4. Contracts between parts

The core owns the frame loop, physics, rendering and the task runner. It reads a small
set of **environment and aircraft values** that features are allowed to write, emits
**events**, and hosts a **service registry** so features can cooperate without imports.

### 4.1 Values the core reads (features write)
Exact fields, defaults and units: `docs/ARCHITECTURE.md` section 4.4 and 4.5.
- `sim.env.wind`: a sampler `(x, y, z, timeS, out) -> out` giving the velocity of the air in m/s
  (world axes: +x east, +y up, -z north; the direction the wind blows *to*). Default: zero wind.
- `sim.env.sea`: `{ swellScale, chop, whitecaps, windDirX, windDirZ }` driving wave height
  (physics and shader agree) and water shading.
- `sim.env.sky`: `sunDir`, `sunColor`, `sunLightColor`, `sunLightIntensity`, `zenithColor`,
  `midColor`, `horizonColor`, `sunHazeColor`, `cloudCover`, `ambient`, `ambientSkyColor`,
  `ambientGroundColor`, `daylight` 0..1. Colours are linear `{ r, g, b }`.
- `sim.env.fog`: `{ density, heightFalloff, color }`.
- `sim.aircraft`: `{ emptyMassKg, payloadKg, fuelKg, fuelCapacityKg, engine: { running, powerScale } }`
  plus `totalMassKg()` and `thrustScale()`.
  Physics uses total mass and scales thrust by `engine.running ? powerScale : 0`.

Wired into the core so far: `wind`, `sea.swellScale`, all of `sim.aircraft`. The rest of
`sea`, `sky` and `fog` are defined with today's values but not yet read by the renderer
(phase 0 item 3, rendering half).

### 4.2 Events
`sim.on(name, fn)` returns an unsubscribe function; `sim.off`, `sim.emit`. Payloads are in
`docs/ARCHITECTURE.md` section 5.
Core emits: `frame(dt)`, `physics(dt)`, `render(dt)`, `task:start`, `task:end`,
`task:complete`, `task:fail`, `takeoff(info)`, `touchdown(info)`, `crash(info)`, `reset(info)`,
`chunk:add(rec)`, `chunk:remove(rec)`, `menu:open`, `menu:close`, `tasks:changed`,
`service:added`, `features:ready`.
Features may emit their own, namespaced: `landing:graded`, `cabin:discovered`,
`job:accepted`, `job:done`, `wind:changed`, `time:changed`, `weather:changed`.

### 4.3 Services
`sim.provide(name, api)` registers; `sim.service(name)` returns the api or `null`.
Callers must handle `null`.

| Service | Owner | Interface |
|---|---|---|
| `wind` | wind | `level()` → `'off'|'easy'|'challenging'`; `roll(rand)` new conditions for a flight; `override({ speedKt, fromDeg, gustKt })` and `clearOverride()` for missions (ignored when level is off); `report()` → `{ speedKt, fromDeg, gustKt, calm }`; `sampleAt(pos)` |
| `atmosphere` | atmosphere | `time()` hours 0–24; `setTime(h)`; `setRate(gameHoursPerRealHour)`; `weather()`; `setWeather('clear'|'haze'|'overcast'|'fog')`; `daylight()` 0..1; `minutesToDark()`; `override({ time, weather, rate })`, `clearOverride()` |
| `aircraft` | aircraft-systems | `load({ kg, label })`, `unload()` → what was aboard; `payload()`; `fuel()` → `{ kg, capacityKg, enduranceMin }`; `refuel(kg)`; `failEngine()`, `restoreEngine()`; `takeoffRun()` → metres estimate for current weight and wind |
| `flightlog` | flightlog | `entries()`; `totals()`; `lastLanding()` → grade info. Listens to core events, grades every landing, emits `landing:graded` |
| `career` | career | `cabins()` discovered list; `nearestCabin(pos)`; `money()`; `earn(amount, reason)`; `spend(amount, reason)` → boolean |

### 4.4 UI extension points
Signatures and layout budgets: `docs/ARCHITECTURE.md` sections 4.8, 4.9 and 6.
- `sim.ui.addSetting({ id, label, options, default, onChange, storeKey })` → a segmented control
  in the menu's Settings tab, persisted. Returns `{ get(), set(value), element }`.
- `sim.ui.addHudWidget({ id, slot, element })` with the slots `left`, `top-center` and
  `bottom-left`, which are safe on phones. Returns `{ element, remove() }`.
- `sim.ui.addMenuSection({ id, title, render })` for larger panels (job board, logbook): each
  gets its own menu tab. Returns `{ element, refresh(), select(), setTitle(), remove() }`.
- `sim.ui.toast(text)`, `sim.ui.banner(title, { text, kind, seconds })` (short-lived centre
  message), `sim.ui.action(label, fn, owner)` (the shared action button; one action per owner).
- `sim.map.addLayer(draw(g, view))` to draw on the nav map; `view.project(x, z)` is the
  world-to-map projector. Returns a remove function.
- `sim.registerTask(def)` as today; `sim.startTask(id)`, `sim.tasks`, `sim.plane`, `sim.mode()`.

### 4.5 World and debug
- `sim.world`: the task helpers (`heightAt`, `waveAt`, `findWater`, `addBuoy`, `addDock`,
  `track`, ...) plus `scene`, `add(object)`, `prepObj`, `chunkSize`, `home`, `cabins()` and
  the async `cabinInChunk(cx, cz)` (deterministic, independent of level of detail).
  **Known gap:** the current cabin placement rule finds no sites on this coastline, so the
  world has no cabins yet; section 1.2 needs a new rule in `findCabin()` (`js/core/chunks.js`).
- `sim.debug`: `advance(seconds)` (fixed-step, no rendering), `reset`, `snapshot`, `setPilot`,
  `setControls`, `setTaskSeed`, `renderFrames`, used by the test harness.

## 5. Phases

### Phase 0: foundation (one agent, then verified)
1. Split the inline script and styles out of `index.html` into `css/base.css` and
   `js/core/*.js` with no behaviour change. Verify by screenshot and by a scripted flight.
2. Build `js/api/`: events, service registry, store, env, aircraft values, UI extension
   points, map layers, debug stepping. Document it in `docs/ARCHITECTURE.md`.
3. Add the seams in the core, defaulting to today's behaviour:
   physics uses air-relative velocity, total mass and engine state; waves use `env.sea`;
   sun, haze, fog and cloud values become uniforms driven by `env.sky` and `env.fog`.
4. Test harness: serve from disk, three.js from an npm copy, fast-forward the sim without
   rendering, screenshots on demand. Unit and e2e runners. Smoke test for every existing mission.
5. `tools/gen-precache.mjs` and updated service workers.
6. Feature loader with one empty, loading stub per planned feature.

### Phase 1: features (parallel agents, one git worktree each)
| Agent | Owns | Delivers |
|---|---|---|
| wind | `js/features/wind/`, wind parts of core physics and water shader | 1.1 |
| atmosphere | `js/features/atmosphere/`, sky/fog/light driving | 1.4 |
| aircraft-systems | `js/features/aircraft/`, `js/features/flightlog/` | 1.3, engine failure system, landing grades |
| career | `js/features/career/` | 1.2 |
| missions | `js/features/missions/` | sightseeing, SAR, dead-stick, short lake |
| living-world | `js/features/wildlife/` | whales, boats, ferries, birds |

### Phase 2: integration (one agent)
Merge, then connect the features: jobs carry payload, fuel and weather/time/wind
modifiers; fuel caches at cabins; logbook shows grades and earnings; menu and HUD are
coherent on a phone; precache lists regenerated; README updated; balance pass.

### Phase 3: review and fix
Independent reviews (correctness, code quality against section 2, play-through on desktop
and phone sizes), fixes, full test run, final verification.

## 6. Definition of done
- Wind Off reproduces the old flight behaviour.
- All tests pass; every mission, old and new, starts and can be completed in the harness.
- No console errors in a ten-minute scripted session.
- Works offline after first visit (precache complete).
- Code follows section 2.
