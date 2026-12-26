# Shahed Hunter: architecture

This is the reference for everyone who adds to the game. `docs/PLAN.md` says what the game is and
the research behind it; this file says how the code is laid out. If the code and this file
disagree, that is a bug: fix one of them in the same change.

Contents: 1 file map, 2 how it loads, 3 conventions and units, 4 the map data, 5 the simulation,
6 the bus, 7 the engine, 8 the screens, 9 tests and pictures, 10 offline, 11 running inside a
frame, 12 gotchas.

## 1. File map

```
heli/
  index.html               markup only: canvases, touch controls, screens, the import map, one <script>
  css/                     base.css (tokens, buttons, panels) flight.css (touch controls) menu.css map.css
  data/                    the baked map: height.png cover1.png cover2.png aux.png lines.json
  js/main.js               entry module: loads the map, builds everything, wires the screens, starts the loop
  js/pwa.js                install prompt and service worker registration (skipped when framed)
  js/model/                pure rules: no DOM, no three.js. Unit-tested in Node
    geo.js                 the map box, the grid, latitude/longitude to world metres
    mapdata.js             the map as numbers: heightAt, coverAt, isWater, isOccupied, lineOfSight
    pattern.js             the ground pattern (fields, shelterbelts, plots) shared by shader and scenery
    streets.js             the street grid of every town: one direction per quarter, taken from the main roads
    town.js                what stands in each block of that grid: the kinds of building, zones, far boxes
    places.js              real towns, things to defend, bases, enemy sites, where waves come in
    config.js              every number of the simulation, with units
    state.js               the shape of the simulation state (plain data)
    rng.js                 seeded random numbers, clamp, lerp, angles
    sim.js                 createSim, stepSim: one step of everything
    flight.js              the helicopter: stick to motion, landing, fuel, crash
    weapons.js             target choice, the gun, missiles, rockets, flares, damage
    air-ai.js              drones, cruise missiles, enemy helicopters
    ground-ai.js           air defence, vehicles, boats
    radar.js               what friendly radar sees, ground control's calls
    missions.js            the missions: who comes from where, objectives, win and loss
    rewind.js              the last 30 seconds: snapshots, replay poses, going back
    career.js              the save and the settings
    install.js             an iPhone's steps for adding the game to the Home Screen
    stick.js               the stick under the thumb: a drag becomes the push the simulation reads
    framing.js             the field of view for a window, and where the chase camera puts the helicopter on the screen
    hud-layout.js          where everything on the flight screen goes, desktop and phone: round the helicopter, never on it
    map-model.js           the tactical map's projection, zoom, what is drawn and tapped
  js/engine/               drawing: three.js only, no rules
    three.js               the one import of the library and its add-ons: `export const THREE`
    gfx.js                 renderer, HDR chain (bloom, grade, FXAA), quality, resize, lights
    env.js                 the sky's state and the shared uniform block; haze for every material
    textures.js            generated noise and hash textures, map layers as textures
    terrain.js             the ground and the water (nested grids, one fragment shader)
    sky.js                 dome, sun, moon, stars, cloud deck
    scenery.js             trees, buildings, bases, landmarks near the camera: tiles, pools, the frame budget
    scenery-geo.js         the shape kit and the trees; -plant where things stand; -shader their material
    scenery-town.js        every kind of building as a shape, landmarks too, and their colours
    scenery-facade.js      what the wall shader draws on them: windows, balconies, doors, lit rooms (GLSL)
    scenery-sites.js       bases and landmarks
    models.js              every aircraft, vehicle and missile, built in code: the entry (makeModel, animateModel)
    models-kit.js          the shape toolkit; models-paint.js the painted skins; -mi24 -air -ground -shots the shapes
    particles.js           pooled point sprites: fire, smoke, sparks, spray
    fx.js                  tracers, missile trails, explosions, flares, wrecks burning
  js/game/                 the running game: owns `game`, calls models and engine
    bus.js state.js storage.js
    loop.js                fixed-rate simulation steps and the frame
    views.js               keeps a 3D object in step with every entity of the simulation
    camera.js              chase and front-seat cameras, the replay and title cameras, shake
    title.js               what flies behind the title
    flow.js                title, briefing, flight, replay, debrief: what each command does
    audio.js               generated sound (Web Audio, no files)
  js/ui/                   DOM and 2D canvas only
    dom.js
    messages.js            the flight screen's one line of words (a message at a time), the banner, the flash
    hud.js                 the flight HUD, painted on a canvas
    input.js               keyboard, mouse, touch: fills game.input
    menu-ui.js             title, mission list, briefing, pause, settings, debrief
    map-ui.js              the tactical map and the HUD's radar scope
  tools/bake-map.py        bakes data/ from open geodata (development)
  tools/gen-precache.mjs   regenerates the offline file lists
  tests/unit/              Node tests of the models (and hud-paint: the real HUD painter against a pen that takes notes)
  tests/harness/           pictures and play: in a real browser, and the whole game without one (section 9)
  docs/                    this file and PLAN.md
```

## 2. How it loads

three.js is r188 (0.188.0): ES modules only, WebGL 2 only. `index.html` holds an import map that
says where `three` and `three/addons/` come from (jsDelivr, that version), then loads `js/main.js`
as a module. `js/engine/three.js` is the only file that imports the library: it gathers the core
and the post-processing add-ons the game uses into one `THREE` object, and every other module
imports that. There is no build step and no package to install: what is in the folder, plus those
library files, is what ships. If the game cannot start, nothing of it runs to say so, so a few
lines of plain script in `index.html` show the "cannot run here" panel: on the `<script>` tag's
own `onerror` (a module could not be fetched: no connection and no saved copy), and on a window
error or unhandled rejection before the game is up (a browser too old for import maps, or a
failure while loading).

To change the version: the import map in `index.html`, `LIBS` in `sw.js` and in the hub's
`../sw.js`, `THREE_VERSION` in `tests/harness/three-cache.mjs`. A unit test holds the four
together and checks that `LIBS` lists every file the library's modules import. Then read section
7's "kept as tuned" list: `keepLook()` in `gfx.js` makes each swap of the library's shader text
once at start-up, on any quality, and throws if the text is no longer there, so a new version
cannot quietly change the picture (a unit test does the same against the local copy). The bloom's
blur is checked by its uniforms, not its text, and the opaque drawing context has no check.

Dependencies point one way: `model` imports only other models; `engine` imports three.js and
models; `game` imports all three; `ui` imports `game/bus.js`, `game/state.js` and models;
`main.js` ties them together. A model that needs the DOM, or an engine file that decides a
rule, is in the wrong folder.

## 3. Conventions and units

- Metres, seconds, m/s, radians, litres, kilograms. A name carries its unit (`RANGE_M`, `speedMs`).
- World axes: **+x east, +y up, +z south**; north is −z. The origin is the centre of the map box.
  Sea level is y = 0.
- **Heading (`yaw`)**: radians, 0 = north (−z), growing clockwise, so east is +π/2. The unit vector
  of a heading is `(sin yaw, 0, −cos yaw)`. A three.js object faces its own −z, so
  `object.rotation.set(pitch, −yaw, −roll, 'YXZ')` (pitch > 0: nose up; roll > 0: right wing down).
- Every model is built nose along −z, up +y, in metres.
- Colours handed to three.js are linear; the grade pass does the tone map and the sRGB. three.js's
  own colour management is off (`engine/three.js`) and the renderer's output is linear, so
  `new THREE.Color(r, g, b)` and `setRGB` keep the numbers they are given. Only the painted model
  textures are marked sRGB. Light is HDR: the sun is about 3, the bloom threshold is 2.4, so
  anything that should glow (tracers, exhaust, flares, lamps) is given colour values of 4 to 30.
- A light strength is in the game's units: a surface facing a light of strength 1 comes out as
  bright as the light's colour. three.js's lights are physical, so every strength handed to one is
  multiplied by `gfx.js: LIGHT_UNITS` (π).
- Everything random that a rewind must reproduce draws from the state's own seed
  (`rng.js: nextRandom(state)`). `Math.random()` is only for sparks and other things nobody can
  come back to.
- Small named functions, one statement per line, named constants in `config.js` (no magic numbers
  in rules), a header comment on every file saying what it is. Comments say why, in plain words.
- No `alert`, `confirm` or `prompt`. No `setTimeout` for anything the simulation decides.
- Saved under `shahedhunter.save.v1` and `shahedhunter.settings.v1`.
- **Difficulty is always an option** (the repo's rule): enemy air defence, fuel and aim help each
  have a setting, off is truly off, and the defaults are gentle.

## 4. The map data

`tools/bake-map.py` writes four pictures of `GRID_W` × `GRID_H` (2048 × 1024) cells covering
30.3–33.6 E, 46.0–47.25 N (252.3 × 139.0 km), row 0 at the north edge:

| file | red | green | blue |
|---|---|---|---|
| height.png | height, high byte | height, low byte: `(r·256+g)/256 − 32` m | distance from the shore for water cells, 40 m a step |
| cover1.png | water share | tree share | built-up share |
| cover2.png | cropland share | wetland share | bare sand share |
| aux.png | near a main road | near a railway | Russian-held (DeepStateMap, 24 Dec 2026) |

Water is not a separate surface: a water cell's height is its water level (0 for the sea and
everything joined to it, its own level for a pond), and the terrain shader paints water where the
water share passes one half. So one mesh draws land, sea and every river, and
`mapdata.heightAt(x, z)` is the surface a wheel or a hull meets. `lines.json` holds the main
roads and railways as longitude/latitude polylines, for the tactical map and for the towns
(`main.js` loads it once more for them: their streets follow the roads, industry the railway).

Sources and credits: Mapzen/Tilezen terrain tiles (SRTM, GMTED2010, ETOPO1); ESA WorldCover 2021
(CC BY 4.0); DeepStateMap; Natural Earth.

## 5. The simulation

One plain object, `state` (`model/state.js`), advanced by `stepSim(state, map, input, dt)`. It
holds only numbers, strings, booleans, arrays and plain objects, so `JSON` can copy it: that is
how the rewind works. Nothing in `model/` keeps simulation data anywhere else.

```
createSim(map, missionId, options) -> state     options: { seed, threats, fuel, aim } from the settings
stepSim(state, map, input, dt)                  one step (the loop calls it with STEP_S = 1/60)
```

`input` is `game.input`: `{ sx, sy, lift, fireGun, cmd: [] }`. The simulation empties `cmd`.
Commands: `'missile'` (fires the right missile at the target: R-60 at an aircraft, Shturm at a
ground or sea target), `'rockets'`, `'flare'`, `'target'` (next target), `'land'` (auto-land on
the nearest pad, or cancel it).

**Easy control is a rule of the model.** The stick is a rate stick with holds: left/right turns
(the model banks the helicopter for the turn); forward speeds up and back slows down, and with
the stick let go the speed is held; `lift` climbs and sinks, and let go the height is held. The
helicopter will not sink below `HELI.SAFE_FLOOR_M` unless it is slow enough to land or `'land'`
was asked. Missiles choose themselves; the gun's turret follows the target and fires with lead;
the target is picked for the player (nearest threat near the nose) unless they cycle it.

**The turn is a game's, not a Mi-24's.** At full stick the helicopter turns as tight as 3 g across
allows (`HELI.TURN_G_MS2` × the tangent of `MAX_BANK_RAD`, over the speed), and no faster than the
hover's yaw rate, which is the limit below about 125 km/h. A half-turn takes 4 s when slow, 5 s at
160 km/h, 7.5 s at 250 and 9.5 s at top speed (the real machine: 10 s at 160, 20 s flat out), so
slowing down is how to come round fast. The turn follows the stick in a fifth of a second, and the
bank the eye sees is worked out with the same figure: full stick at speed is the full 55 degrees,
half the turn looks like half the turn.

**Rockets have two uses, and the amber ring says which is on.** They are unguided; with full aim help
a salvo is helped the last of the way, the pilot having pointed the nose (`weapons.js: rocketAim`).
On the ground and the water they fall where the ring is, and on a marked ground or sea target nearly
ahead they are given the elevation that drops them on it. On a marked aircraft the salvo is led (its
velocity, the rockets' flight time and drop) while the shot is on (`airShot`), and the shot is on only
where a pair will probably do its work (6 times in 10 or better, measured): the meeting point within
8 degrees of the nose and 15 of level, in plain sight, and no more than 1,250 m away; the target
crossing the line of sight at no more than 25 m/s, which is a Geran within 30 degrees of dead astern
or head-on; the target not able to weave clear in the rockets' flight time, which holds a Geran-3
(fast, and it takes both rockets) to about 500 m and a Ka-52 to 700; and the helicopter at least
200 m from the burst and outside the target's warhead, so an undamaged Kh-101 is never on. A rocket
that passes within `MISSILE.ROCKET_AIR_FUZE_M` of an aircraft's wingtip goes off beside it.
Otherwise the rockets leave along the nose and meet nothing. `rocketImpactPoint(state, map)` and
`rocketAirShot(state, map)` tell the HUD where the ring goes; with light aim help, on the ground or
shot down there is no air shot.

**Events.** Each step appends to `state.events`; the loop hands them to sound, effects and the
screens, then empties the list. Every event is `{ type, ... }`:

| type | fields | when |
|---|---|---|
| `gun` | `from` (-1 heli or entity id), `x y z`, `tx ty tz`, `hit` | a burst (several times a second while firing) |
| `launch` | `shot` (id), `kind`, `owner`, `x y z` | a missile or rocket leaves |
| `explode` | `x y z`, `size` (m), `kind` 'air' 'ground' 'water' 'big' | anything blows up |
| `flare` | `x y z`, `vx vy vz` | each flare thrown |
| `kill` | `id`, `kind`, `by` ('gun' 'aam' 'atgm' 'rocket' 'crash' 'other'), `score` | an enemy dies |
| `hit` | `dmg`, `by` | the helicopter is hit |
| `radio` | `text`, `from` ('control' 'tower' 'wing'), `urgent` (only when true) | someone speaks to the pilot; an urgent call (engines out, a missile at us, a strike seconds away, the mission lost) must be heard now |
| `warn` | `kind` ('missile' 'radar' 'fuel' 'pullup' 'gunhot' 'noammo' 'range') | a warning starts |
| `impact` | `asset` (id), `x y z` | a drone reached what it came for |
| `strike` | `base` (id) | a missile strike closed a base |
| `service` | `base`, `done` (bool) | rearming started / finished |
| `landed` / `takeoff` | `base` (id or null) | wheels down / up |
| `crash` | `cause` | the helicopter is lost |
| `objective` | `index`, `done`, `failed` | an objective changed |
| `end` | `result` ('won' 'lost'), `reason` | the mission is over |

**Rewind** (`model/rewind.js`): `createHistory()`, `record(history, state)` every step (it keeps a
JSON snapshot every `REWIND.SNAPSHOT_EVERY_S` for `REWIND.SECONDS`), `span(history)` →
`{ from, to }` in sim seconds, `poseAt(history, t)` → an interpolated light copy
`{ heli, ents, shots, flares }` for drawing a replay, `restore(history, t)` → a full state to fly
on from (and the history forgets what came after).

## 6. The bus

News (`emit(name, ...)`, anyone may listen):
`msg(text, kind, urgent)` a message on the flight screen's line of words (kind '' 'good' 'warn' 'bad' 'radio';
urgent: it does not wait behind the others);
`banner(title, sub)`; `flash(css, opacity)`; `mode(mode)` the screen changed
(`title briefing flight replay debrief`); `paused(bool)`; `sim(event)` every simulation event;
`settings()` a setting changed; `resize()`; `layout(layout)` the flight screen was laid out again
(the chase camera takes the helicopter's place on the screen from it).

Commands (a screen asks, `game/flow.js` does):
`cmd:missions` (show the list) · `cmd:brief(missionId)` · `cmd:start(missionId)` ·
`cmd:pause` · `cmd:resume` · `cmd:restart` · `cmd:title` · `cmd:map` (open or close the map) ·
`cmd:view` (next camera) · `cmd:rewind` (start the replay of the last 30 s) ·
`cmd:replay-seek(t)` · `cmd:takeover` (fly on from the replay's moment) · `cmd:nav(point or null)` ·
`cmd:setting(key, value)` · `cmd:fast` (time x4 on a quiet leg, and back) · `cmd:replay-back` (leave the
replay for the screen it was opened from).

How the pieces meet: `loop.js: frameOnce(dt)` steps the simulation (or moves the replay), hands each
event to the effects, the sound and the bus, then draws from a *pose*: the live state, a moment of the
replay (`poseAt`) or the title's. It also keeps a tape of the last events, so a replay flashes and
bangs as it did. `flow.js` is the only place that changes `game.mode`, `game.paused` or `game.sim`.
The map pauses the game while it is open. Taking over from a replay runs slow for two seconds, takes
the booked sortie out of the career again and forgets what came after.

## 7. The engine

`gfx.js` owns the renderer and the chain: scene → bloom (high only) → grade (exposure, filmic
tone map, vignette, grain) → FXAA (high only). `env.js` holds the sky's state for a time of day
and writes it into `envBlock`, one array every shader reads as `uniform vec4 uEnv[12]`
(`ENV_GLSL` names the slots and gives `skyBase`, `applyHaze`). `installHaze()` swaps three.js's
fog chunks for the same haze and hands every built-in material the block, so a
`MeshStandardMaterial` fades into the distance exactly like the ground. Any custom
`ShaderMaterial` includes `ENV_GLSL`, takes `uEnv: envUniform()` and ends with
`col = applyHaze(col, worldPosition)`.

The picture was tuned on three.js r128. Where r188 would draw it differently, `gfx.js` keeps it as
tuned, each in a small named function that says why:

- `opaqueContext`: the game makes its own WebGL 2 context without alpha and hands it to the
  renderer (three.js always asks for alpha, and the browser then blends the canvas with the page).
- `keepTunedLights`: the hemisphere light is not also mirrored in the models as a shiny sky, and a
  point light (a blast) fades evenly to nothing at its range instead of by the physical rule.
  `keepPaintBrightness`: the paint scatters all the light it gets; three.js would first take off
  the share the surface mirrors, which made the models a few percent darker.
- `BLOOM_STRENGTH` is 0.4 × 0.4 (r128's pass counted the strength twice); `tuneBlur` gives the
  bloom's five blurs r128's narrower bell; the bright-pass judges brightness with the weights the
  threshold was tuned with.
- `makeFxaa`: the anti-aliasing shader's thresholds are r128's, so it smooths edges and leaves
  grain, stars and fine ground alone. It is another implementation all the same: single pixels on
  edges differ from r128's.

What is left after these, measured against r128 on the same frames: the painted models within one
step in 255, single edge pixels from the anti-aliasing, nothing in the ground, water, sky or haze.

Without a float render target (`gfx.hdr` false) the chain is 8-bit and there is no bloom: nothing
is brighter than white there. A change of quality builds the chain again and frees the old one.

The ground is `terrain.js`: nested grids round the camera, each twice as coarse, heights read from
the height picture in the vertex shader. A ring's odd vertices slide onto the even ones near its
edge, where it meets the next ring, so there are no cracks. The fragment shader is the landscape.

### Towns

A town is a rule, not data, in two pure files that the scenery asks and the ground may ask too.

`model/streets.js` cuts the land into quarters of 880 m. Each has one direction of streets, a
whole number of 15° steps (`turnAt`): a named village or town takes it from its main road, other
quarters share one in squares of three by three, from the nearest main road or else by chance.
Inside a quarter the streets are a square grid of 104 m blocks, measured from the map's origin
(`gridU`, `gridV`), so neighbours with the same direction share one unbroken grid.
`turnBytes()` gives every quarter's direction as one byte, for a shader that wants to draw the
same streets.

`model/town.js` says what stands in a block. `zoneAt` picks the block's kind from the built-up
share round it, the named town it belongs to and how far from its middle, the railway, a port or
power plant, and a slow noise that gives a city districts: village, suburb, old town, centre,
five-storey flats, nine-storey flats, industry. Each zone has its layouts (lots with a house
behind a fence along the two streets; old houses wall to wall round a courtyard; slabs round a
yard with garages; sheds and silos). A church, school, shop, market, house of culture, water
tower or boiler house takes one block per square of its own size, and a named town has its own
at set places. `places.js` `LANDMARKS` puts a cathedral, a theatre, a main station and a television
tower in each city: a landmark has the block it falls in to itself, and old streets round a
cathedral or theatre. `put` refuses anything that overlaps, is not on painted town, stands in water, on
a main road or railway, on a base or landmark, or on ground too steep. `SPEC` holds each kind's
footprint, storeys and far boxes. Blocks are worked out when asked for and kept in a small table
of records (typed arrays made once), so filling a tile allocates nothing.

`scenery-plant.js` asks `buildingsIn` for a tile and `skylineIn` for a far tile;
`scenery-town.js` holds the shapes, in `KIND` order, each on y = 0 with its front toward −z. A
shape models only what changes a silhouette. Every face carries a style number (`aStyle`,
`STYLE` in `scenery-facade.js`) and window coordinates (bays across, storeys up); the wall shader
draws windows, balconies, doors, shop fronts, garage doors, workshop glazing and tall church
windows from them, melts them into an average tone where they would be smaller than a pixel, and
lights some rooms at night. A building with fewer storeys is the same shape stood lower: the
count of sunk storeys rides in the instance colour's red (`SINK_STEP` per storey) so the shader
still counts window rows from the ground. Beyond the buildings' range the `skyline` layer draws
the tall ones (and each street side of an old block) as plain boxes with the same wall pattern,
one instanced box kind in tiles of 880 m.

Models (`models.js`) are built in code from a small toolkit, nose along −z. `makeModel(kind)`
returns a `THREE.Group` whose `userData.parts` names what moves (`rotor`, `tailRotor`, `turret`,
`gun`, `prop`); `animateModel(group, dt, pose)` turns them.

## 8. The screens

The flight HUD is painted on the `#hud` canvas by `ui/hud.js` from `game.sim` every frame; where
things go comes from `model/hud-layout.js: flightLayout({ W, H, safe, touch, leftHand })`, which
also places the DOM touch buttons, so the two cannot drift apart and a unit test can check a
dozen screen sizes for overlaps. Menus and the map are DOM panels and a 2D canvas.

**The view of the world is the point of the flight screen.** The rules that keep it so:

- **The helicopter has a place of its own, low on the screen, and the sky has the rest.** The hunting
  is in the sky, so the chase camera is low and well back (`model/framing.js: CHASE`, 26 m behind and
  5.4 m up) and holds the helicopter's origin at 68% of the height from the top on a wide screen and
  at up to 66% on an upright one, which puts the horizon at the middle of the screen or a little
  under it. Upright, the thumbs' buttons stand along the bottom and do not shrink with the screen, so
  there the layout holds the helicopter just over them (`chaseHeliShareOver`: 63% on a 402x750 phone
  with the horizon at 51% and 42 degrees of sky over it, 61% at 360x640, 57% at 320x568). The layout
  carries the place as `layout.heli` (the box its body, wings and tail fill, nose down as it flies)
  and `layout.heliShare`, and says so on the bus (`layout`) each time it is worked out;
  `game/camera.js` aims by that share (`chaseLookDown`) whatever the field of view and the pull-back
  at speed, so the helicopter stays put and the horizon moves. The eye rides up as the nose goes
  down but hardly down as it comes up, and slow and low (or let down by the landing aid) it is 2 m
  higher: the nose comes up to brake for a landing, and the pad must not hide behind the
  helicopter just then. Nothing is put on the box: the unit
  test checks every screen, and the painter claims it (with the speed, the height, the scope and its
  buttons, the line of words, everything that is pressed and the nose mark) before any label in the
  view is written, so none is written over it. Words that find their place
  taken move rather than overlap (`ui/hud.js: trySpot`): a target's name goes to the other side of
  its bracket, over it or under it, and for a target that stands right on the helicopter to beside
  the helicopter; `LOCK` and `IN RANGE` follow; a missile's distance goes over or beside it. Where
  nothing is free the mark stands without words. The arrows to things out of view run on a circle
  round the helicopter (`model/hud-layout.js: arrowPlace`, `ringR`; on a narrow screen they come in
  to stand between it and the speed or the height), their words outside the circle or, where that
  is taken, a step along it or right under the arrow. Something behind the camera is projected
  mirrored about the middle of the screen, which with the helicopter low on the screen says nothing
  true about up and down, so its arrow only says "turn round", by the shorter way: straight down
  for dead astern, level for abeam, never up, however high the thing is. The bottom of the circle
  would run among the buttons, so an arrow that points down stands on a floor instead
  (`ringFloor`), beside the helicopter with its words beside it. Two arrows never share a spot: the
  later one stands over the earlier (the target's is painted first and has the first choice, the
  nav point's next, a missile's last and on top). The buttons' own boxes (`layout.pressed`) are
  kept free of words one by one and whatever they overlap: `reserve` keeps a patch, `claim` asks
  for one.
- **Bare where it can be.** Speed and height are outlined numbers over a small unit, left and right
  of the helicopter and level with it, on the ground and not in the sky (a small phone on its side
  has them on the horizon, over the resting thumb); fuel and hull are two thin bars; the heading tape is a slim strip. Only what is
  pressed has a frame, and the buttons are nearly clear until pressed (`css/flight.css`).
- **What belongs to a thing in the view is written on it.** The target's name, range and lock
  (`LOCKING 70%`, `LOCK`, `IN RANGE`) are on its bracket; out of view it is an arrow with its name
  and range; with no target nothing is drawn. What the helicopter is doing on the ground
  (`ROTOR STARTING`, `READY`, `LANDING`) is written under it on a wide screen and, upright, where the
  buttons are under it, over it in the sky just clear of the horizon (`layout.note`).
- **The weapon buttons are the weapons display.** MSL, RKT and FLR carry their counts, GUN its
  rounds and (filling it from the bottom) its heat; FLR is lit while flares cover; MSL is ringed
  red on a lock, and RKT is lit amber while a salvo would be led onto the marked aircraft
  (`ui/input.js: showThumbs`). MSL counts the kind of missile the target calls for,
  and with no target the kind it counted last or, once that is spent, the other. A keyboard has no
  such buttons, so there the same counts are one bare line in the corner (`layout.ammo`, null
  under a thumb).
- **One line of words.** `layout.log` is the only place for sentences: `ui/messages.js` shows one
  message there at a time (a waiting one hurries the one that is up), and while none is up the HUD
  paints the objective in the same place. An urgent message takes the line at once and drops what
  was waiting: the model marks its radio calls `urgent` where the pilot has seconds to act (engines
  out, a missile fired at us, a strike on a base, the warhead that went off too close, the mission
  lost); news, hints and chatter are not. The line's clock stands still while the game is paused or
  the map is open, and every change of screen (a new sortie, a take-over from the rewind) starts
  with nothing said.
- **The radar scope is the way to the map.** A tap or click on the scope, or on the small MAP button
  under it (`layout.mapTag`), opens the map; the other small button (`layout.range`) steps the
  scope's range. The HUD paints all three and clear DOM buttons (`#bScope`, `#bMapTag`, `#bRange`)
  lie over them, so they work under a second finger while the first holds the stick. The two small
  buttons are pressed on taller patches than are painted (`layout.rangeHit`, `layout.mapTagHit`:
  thumb-high, up through the gap into the scope's lower edge and down below the button), so a
  thumb that aims for the range and lands high does not open the map and pause the fight. The keys
  (N, Z) and the pause menu's Map button do the same.
- **The pitch ladder is for the front seat.** In the chase view the helicopter itself shows how it
  leans; the nose mark, the flight-path marker and the rockets' pipper stay in both views. The
  pipper (an amber ring, `RKT`) is on the ground where a salvo would fall; with an aircraft marked it
  is on the aircraft instead, and only while a salvo would be led onto it.

The three shapes: **upright** (a phone held upright) has one slim band along the top (status, tape,
View and Menu), the scope under the buttons up in the sky with the line of words beside it and the
warnings under that, everything the thumbs press along the bottom and the helicopter just over
that; **side** (a phone or tablet
on its side) has the scope top-left over the lift pair and the status under the buttons top-right;
**desktop** has the status top-left, the scope bottom-left and the weapon counts bottom-right.
Left-handed swaps what the thumbs press and leaves the top of the screen alone. The smallest
screens give way in small things rather than overlap: at 320 px wide the heading tape is short,
the line of words has two rows more, and there is no resting patch between the lift pair and the
weapons; beside a notch on a small phone on its side the context button is narrower, with smaller
letters (`body.tightctx`), and the helicopter's note is as wide as the thumbs leave it.

Touch: **the stick is the whole view.** A thumb put down anywhere that is not a button gets the
stick under it. `model/stick.js: stickPush` turns the drag into the push: full is 60 px from where
the thumb landed, measured to a square rim (the bigger of sideways and up-and-down reaches full
there and the thumb's direction is kept), so a drag that is not dead sideways is still the whole
turn and up-and-sideways is full speed and full turn. The HUD draws that square and the knob stops
on it, where the push stops growing. The smaller push counts only for what is over 0.3 of the
bigger: a hard turn dragged up to 20 degrees off sideways changes no speed, and a push forward does
not turn. The first 6 px do nothing and small pushes are gentle: half the travel is a third of the
turn. Lift (▲ ▼) is a pair of buttons under one thumb, the weapons a cluster under the
other. A mouse drag on the view is the same stick; keys do everything too.

## 9. Tests and pictures

```
npm run test:unit                                    models and the offline lists, Node only
node tests/harness/sim-run.mjs [mission] [--threats off|easy|real]    a scripted pilot flies the missions

in a real browser (needs the npm package `playwright` and its Chromium):
node tests/harness/browser-walk.mjs out/ [--desktop] [--quality high|low]     every screen, pressed as a player would
node tests/harness/browser-shot.mjs out/ tests/harness/places.steps.json [--desktop] [--quality high|low] [--game <other checkout>]

without a browser:
D=<dir with node_modules>; export HELI_SHOT_MODULES=$D
xvfb-run -a node tests/harness/play.mjs out/ first-watch --shots 2,45,150 [--phone] [--low 25]
xvfb-run -a node tests/harness/replay.mjs out/       shot down, debrief, replay, take over: checks each step
xvfb-run -a node tests/harness/shot.mjs out.png --lat 46.6 --lon 31.6 --alt 200 --heading 90 --pitch -8 --hour 19.4
```

None of the packages named here is a dependency of the game. All of these take three.js from one
local copy of the package (`three-cache.mjs` fetches it once with `npm pack` into `tests/.cache/`),
so they need no CDN and cannot run another version than `THREE_VERSION`.

**In a real browser** (`browser.mjs`): headless Chromium drawing with software WebGL 2, the page
served from the checkout, a phone (402 × 750, touch) unless `--desktop` (1280 × 720, mouse).
`browser-walk.mjs` presses its way through title, how to fly, settings, missions, briefing,
flight, cameras, the radar scope and its two buttons, every thumb button (on a phone), pause, a
change of quality, the map, rewind, replay, take-over and back; it checks each screen came up and
each control did its work, saves a picture of each and fails on any console error or warning (a
shader that does not compile is one). `browser-shot.mjs` draws the frames a list of steps asks for and
saves pictures: the loop is stopped before its first frame, the clocks start at zero at a mission's
start and `Math.random` is seeded, so two runs of the same steps give the same pictures and two
versions of the game can be compared pixel by pixel (`--game` draws another checkout).
`places.steps.json` is the standing list: the title, sixteen places by day with and without the
HUD, the same country at night, dusk, noon and dawn, and blasts, tracers and flares. This shows
CSS layout as it is. Software WebGL takes up to a second a frame at high quality.

**Without a browser**: `offscreen.mjs` gives the engine a headless WebGL 2 context (`gl` 10 or
later; `gl` 8 has only WebGL 1, which three.js no longer runs on) and `pngjs`, `page.mjs` adds
`canvas` and enough of a DOM to run `index.html` and `js/main.js` whole; all three come from the
folder named by `HELI_SHOT_MODULES`. `play.mjs` lets the scripted pilot (`pilot.mjs`) fly a mission
through the real loop and saves pictures with the HUD on. The other scripts draw one part each
(`models-shot`, `scenery-shot`, `fx-shot`, `hud-shot`, `map-shot`, `cover`); `hud-shot --boxes` outlines
every box of the flight layout and the helicopter's place. This is fast (many
frames a second) but lays nothing out: CSS is not checked.

What none of this can show: real frame rates, sound, and how a thumb feels.

A rule change comes with a unit test. Look at a picture after any change to a shader or a model.

## 10. Offline

`sw.js` precaches a generated list (`CORE`) under a generated `VERSION`; the hub's `../sw.js`
holds the same list in a marked region. After adding, removing or changing any file the game
loads: `node tools/gen-precache.mjs` (and `--check`).

The library's files are in `LIBS`, written by hand in both workers: every module `engine/three.js`
imports and the modules those import (a unit test walks the imports and compares). The hub's list
shares these files with Fjord Floatplane, which loads the same version, and also keeps r128 for
Starward.

## 11. Running inside a frame

Storage can throw, service workers are refused and dialogs do nothing inside a sandboxed frame.
All storage goes through `game/storage.js`; `pwa.js` does nothing when `window.top !== window.self`.

## 12. Gotchas

- three.js is a moving target: the haze (`env.js: installHaze`), the model paint
  (`models-paint.js`, `onBeforeCompile`) and `gfx.js` swap pieces of its shader text by name.
  `gfx.js` throws when a piece is gone; the other two would silently do nothing, so after a
  version change look at pictures (section 9: compare two checkouts with `browser-shot.mjs`).
- An instanced mesh that is filled again and again (`scenery.js`, the pools) needs its
  `boundingSphere` set by hand: three.js works one out from the instances once and keeps it, and
  culls by it. Its colours must be an `InstancedBufferAttribute`.
- Part of a buffer is sent with `clearUpdateRanges()` and `addUpdateRange(start, count)`; ranges
  add up until the next draw.
- A module that keeps `const random = Math.random` (`fx.js` does) keeps that function: a test
  that wants the same numbers twice must seed before the modules load (`browser.mjs` does).
- GLSL: `smoothstep(a, b, x)` with a > b is undefined (it works on some GPUs and not others):
  write `1.0 - smoothstep(b, a, x)`. `exp()` of a large number times zero is NaN: clamp first.
  A NaN pixel blooms into a black or white blot over the whole screen.
- The view reaches 240 km and needs a 24-bit depth buffer: the game's own context asks for
  depth, and three.js gives a render target 24 bits.
- `THREE.Sprite` does not compile with the haze chunks: use the particle pool or a quad.
