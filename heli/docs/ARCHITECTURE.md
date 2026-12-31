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
  data/                    the baked map: height.png cover1.png cover2.png aux.png lines.json towns.bin
  js/boot.js               page entry, chooses the region before importing main
  js/regions/list.js       the fronts to choose from on the title screen; js/game/fronts.js opens and keeps them
  js/regions/south/        the southern front's map, places, first base, guards, supply roads and local details
  js/main.js               loads the map, builds everything, wires the screens, starts the loop
  js/pwa.js                install prompt and service worker registration (skipped when framed)
  js/model/                pure rules: no DOM, no three.js. Unit-tested in Node
    region.js              one choice per page, south by default
    geo.js                 the map box, the grid, latitude/longitude to world metres
    mapdata.js             the map as numbers: heightAt, coverAt, isWater, isOccupied, lineOfSight
    pattern.js             the ground pattern (districts, their fields, shelterbelts) shared by shader and scenery
    osm-data.js            the real towns' file, data/towns.bin, read in place, tile by tile
    osm-streets.js         the real streets: the nearest lane to a point, whether ground is clear of them, how urban it is
    osm-lots.js            houses along village streets where nobody has drawn any
    osm-town.js            what stands on each real outline: which model, how long, how many storeys, or a plain body
    town.js                the kinds of building: the ground each takes, its storeys, its boxes on the skyline
    town-hull.js           the solid hull of every kind of building: the boxes the simulation flies against
    buildings.js           which model each kind of building is, its strips, washes and rooms; its solids and far boxes
    buildings/             the building models themselves, one parts list a file (section 7, "Parts lists")
    parts.js               the parts-list format: the recorder, cutting into strips, parts to corners and faces
    parts-hull.js          a parts list's solids and far boxes, worked out from its parts
    ground.js              the painted ground as numbers (districts, wood, belts): what the shader paints, for the planter
    plants.js              where every tree stands and how big it is, a wood's trees too; roads and railways as lanes
    flora/                 the designer's plants as parts lists, as they came (six trees, six flowers, four crops)
    flora-kit.js           turns such a list into arrays to draw, measures it, fits a hull round it
    trees.js               the six kinds of tree: their sizes, and each one's stem and crown measured from its shape
    canopy.js              the tall crops as closed surfaces with sides, as the air sees them, and the straw bales
    crops.js               what grows in each field, where its plants and the wild flowers stand; the shader's field colours
    sites.js               bases, landmarks, wrecks and bridges laid out as parts: each part a shape to draw and a solid
    farps.js               the seven forward bases and five rearm points: what stands where on each, craters, the places of their crew
    solids.js              a solid thing (a box or a round, from a height to a height) and the questions asked of one
    world.js               what stands where: every solid near a point, on a line, the tallest in a circle (section 5)
    obstacles.js           what the solids do to the game: contact, the call ahead, walls in the way, what burns, a landmark hurt
    places.js              projects the region's places and wave entries into world metres
    roads.js               roads and railways on the ground: the table of which pass near a point, water crossings
    config.js              every number of the simulation, with units
    state.js               the shape of the simulation state (plain data)
    rng.js                 seeded random numbers, clamp, lerp, angles
    sim.js                 createSim, stepSim: one step of everything
    flight.js              the helicopter: stick to motion, landing, fuel, crash
    weapons.js             target choice, the gun, missiles, rockets, flares, damage
    weapon-facts.js        what the rules come to for a player: how long the gun needs, where rockets are led (the help's figures)
    air-ai.js              drones, cruise missiles, enemy helicopters
    wingman.js             the second helicopter, Two: state.wing (not one of state.ents, so nothing aims at it);
                           which drone it takes, how it flies, shoots, rearms. Own random numbers
    tanker.js              the fuel truck for dry tanks in a field: state.tanker, when it comes, what it gives, the words
    tanker-way.js          where it stops and how it drives in and out, clear of everything
    tanker-act.js          its visit as a list of stages; where truck, driver, nozzle and hose are at a moment of it
    crew.js                the ground crew of a forward base: state.crew, what they are at and what makes them change
    crew-act.js            that as steps for each of the three; where they and their trolley are at a moment of it
    crew-way.js            ways on foot round a standing helicopter, the trolley's way to a stub wing
    crew-rig.js            the crew's moves and the common ones as one, a stride made to fit
    person-rig.js          a shorter stride, a turn with a load, a hand led to a handle: on top of the designer's moves
    actors/                the designer's truck, people (and moves), nozzle, enemy vehicles, dumps and sheds, as they came: parts on joints
    unit-rig.js            the enemy's vehicles as joints: where turrets point, where missiles, shells and drones leave
    field.js               the sheds, command posts and bunkers at launch sites and dumps: where they stand, their solids
    guard-posts.js         our own air defence: where it stands, its solids
    guard.js               what it does: whom it shoots at, how often it hits, its ammunition
    jam.js                 jamming: which drones lose their way, how likely, and what they do then
    fpv.js                 the small drones that hunt what stands near the front
    fighter.js             the F-16 that comes for jets: when, where it flies, when it fires
    guard-hunt.js          how the enemy gets at it: a spotter, then Lancets or a missile; what is hit and when it is back
    target-near.js         a target the player knows of has come within three miles: fast time ends
    chatter.js             the small talk on the radio: written lines, picked by what happens (state.talk)
    ground-ai.js           air defence, vehicles, boats
    radar.js               what friendly radar sees, ground control's calls
    missions.js            the missions: who comes from where, objectives, win and loss, the hour and the weather
    spawn.js               putting enemies on the map: a wave on its way, a unit where it stands (missions.js and front.js)
    front.js               the endless world, "The front": its ledger (state.front), launch sites, raids, repairs, helicopters
    front-units.js         what every place with units there has in common: awake near the helicopter, numbers elsewhere; which radar is whose
    front-supply.js        its radars, ammunition dumps and convoys: what is sent, what arrives, the lorries on the road
    supply-roads.js        the region's lorry routes by launch site
    ground/                the war on the ground of all fronts, a sealed piece with its own report (docs/ground/REPORT.md): lanes, supplies, attacks, what stands where
    front-war.js           that war in the endless world: its clock, the line written into the map, what it is told and what it says, its save
    front-war-words.js     its news as sentences for the radio, and how the fronts stand for the screens
    front-field.js         its troops near the helicopter: what is a target, what is only seen, what the war hears of a hit
    front-strikes.js       how they hit back at a forward base: anger, howitzer batteries, shells, a base closed and mended
    front-patrol.js        the pair of Ka-52s that looks for a player who has done damage
    front-advice.js        the one thing Control suggests, and why
    front-day.js           the count of each day and the word on it at midnight; what comes back when
    wing-ground.js         Two in the endless world told to come along: targets on the ground, the reaches it keeps out of, its hull
    tips.js                the tip about rockets, for a drone or for something on the ground
    front-words.js         what the screens say about it: the line of what goes on, a site's facts, where things stand
    front-save.js          keeping it between visits, and taking it up again
    rewind.js              the last 30 seconds: snapshots, replay poses, going back
    career.js              the save and the settings
    campaign.js            the ten nights (no button leads there now; the screens and what is saved are kept): what each is made of (planNight), what the simulation gets (nightOf ->
                           options.night -> state.mission.night), what a flown night leaves behind (applyNight)
    quality-levels.js      the ten levels of the picture, what each sets, and how a device starts: which level, which scenery
    governor.js            when the picture gets lighter or heavier: frame times in, a level out
    install.js             an iPhone's steps for adding the game to the Home Screen
    stick.js               the stick under the thumb: a drag becomes the push the simulation reads
    shadow-fit.js          the box the sun's shadow picture is drawn in: fitted to the ground ahead, moved in whole texels
    look.js                looking around: how far the view is turned, its limits, the way back
    glass.js               the fingers on the open view: which one steers, when two look around instead
    framing.js             the field of view for a window, and where the chase camera puts the helicopter on the screen
    hud-layout.js          where everything on the flight screen goes, desktop and phone: round the helicopter, never on it
    map-model.js           the tactical map's projection, zoom, what is drawn and tapped
  js/engine/               drawing: three.js only, no rules
    three.js               the one import of the library and its add-ons: `export const THREE`
    gfx.js                 renderer, HDR chain (bloom, grade, FXAA), the picture's levers, resize, lights
    env.js                 the sky's state and the shared uniform block; haze and mist for every material
    moods.js               the weathers: one row of numbers each for the sky, the haze, the light and the grade
    textures.js            generated noise, hash and ground-detail textures, map layers as textures
    shadow.js              the sun's shadows: three.js's shadow pass, and SHADOW_GLSL for the game's own shaders
    terrain.js             the ground, and where the water is (nested grids, one fragment shader)
    water.js               what water looks like: waves, mirror, depth, foam, the rotor's wash (a piece of that shader)
    wake.js                what is left on the water: a splash's rings, foam, the wakes of boats
    sky.js                 the dome: gradient, sun and glare, moon, stars, towns' glow, high cloud, a closed deck
    clouds.js              the heaped clouds: puffs that face the eye, standing where the cloud field is thick
    scenery.js             trees, buildings, bases, landmarks near the camera: tiles, pools, the frame budget
    scenery-geo.js         the shape kit and the trees; -plant where things stand; -shader their material
    scenery-parts.js       a building model as a geometry, made once a shape; its washes and paints
    scenery-town.js        the plain buildings (Settings > Buildings: Plain), and their colours
    scenery-flora.js       the designer's plants as geometry, their material, the rings that follow the eye
    crop-atlas.js          every crop from above as a picture: the designer's plants drawn once while the game loads
    scenery-canopy.js      the tiles of canopy.js, and the bales, out to 1.5 km
    scenery-crops.js       the plants of the fields and the wild flowers, close to the eye
    scenery-near.js        the owner's building models: a ring round the eye, one draw call a shape, and their shadows
    scenery-bodies.js      the plain body a building is beyond that ring, and one that no model fits
    street-map.js          the streets near the eye as small pictures the ground's shader reads
    scenery-facade.js      what the wall shader draws on them: windows, balconies, doors, lit rooms (GLSL)
    scenery-sites.js       bases and landmarks
    models.js              every aircraft, vehicle and missile, built in code: the entry (makeModel, animateModel)
    models-kit.js          the shape toolkit; models-paint.js the painted skins; -mi24 -air -ground -shots the shapes
    models-units.js        the enemy's vehicles, stacks and field buildings, and our air defence, in the designer's models: near, far, burnt, turning
    actor.js               anything with joints from a module of parts, as one skinned mesh; a hose
    tanker.js              the fuel truck's visit drawn: truck, driver, nozzle, hose, lamps, dust
    base-life.js           what moves on a forward base: the windsock, craters and smoke, light under the lamps
    base-crew.js           its three people, the trolley and the rocket in hand: one draw call
    guard-crew.js          the two people of the nearest post of our air defence: one draw call
    particles.js           pooled point sprites: fire, smoke, sparks, spray
    fx.js                  tracers, missile trails, explosions, flares, wrecks burning
  js/game/                 the running game: owns `game`, calls models and engine
    bus.js state.js storage.js
    loop.js                fixed-rate simulation steps and the frame
    quality.js             the level of the picture and the scenery: the start, the governor at work, what is remembered, every lever set in one place
    views.js               keeps a 3D object in step with every entity of the simulation
    guard-view.js          our air defence, drawn: vehicles, drones on their pads and in the air, missiles
    troop-view.js          the troops along the front, drawn, and the shooting between the lines
    camera.js              chase and front-seat cameras, the replay and title cameras, shake
    title.js               what flies behind the title
    tips.js                the tips of the first flights, on the message line; which one about rockets, and when
    flow.js                title, briefing, flight, replay, debrief: what each command does
    audio.js               generated sound (Web Audio, no files)
    voice.js               the radio read aloud by the device's own voices (speech synthesis; Settings > Radio voices)
  js/ui/                   DOM and 2D canvas only
    dom.js
    messages.js            the flight screen's one line of words (a message at a time), the banner, the flash
    hud.js                 the flight HUD, painted on a canvas
    input.js               keyboard, mouse, touch: fills game.input
    menu-ui.js             title, mission list, briefing, pause, settings, debrief
    perf-ui.js             the frame rate read-out (off unless switched on in Settings)
    help-ui.js             how to fly: five pages of pictures and words, in the title's and the pause menu's sheet
    help-pages.js          what the help says: its sentences, its figures (from config.js), what each callout points at
    help-scenes.js         the staged moments its pictures show, as data, and the made-up `game` each becomes
    help-picture.js        paints one picture with the HUD's own painter and puts the callouts on what it drew
    map-ui.js              the tactical map and the HUD's radar scope
    map-orders.js          on that map: what Control suggests (rings, the bar), Two's panel and the orders it can get
    map-front.js           on that map: the endless world's radars, dumps, batteries and convoys, and what the panel says about each
  tools/bake-map.py        bakes data/ from open geodata (development)
  tools/bake-supply.mjs    bakes js/regions/south/supply-roads.js, the ways from the dumps to the launch sites (development)
  tools/bake-towns.py      bakes data/towns.bin, the real buildings and streets, from OpenStreetMap (development)
  tools/gen-precache.mjs   regenerates the offline file lists and js/build.js (the version Settings shows)
  tests/unit/              Node tests of the models (and hud-paint: the real HUD painter against a pen that takes notes)
                           solid-*.test.js hold the picture and the simulation to the same solids, on the real map
                           (real-map.mjs reads it; solid-check.mjs compares shapes; solid-find.mjs finds a block to fly at)
                           region-checks.mjs: what a region's data must have, with an error that names what is wrong
  tests/harness/           pictures and play: in a real browser, and the whole game without one (section 9)
  docs/                    this file and PLAN.md
```

## 2. How it loads

three.js is r188 (0.188.0): ES modules only, WebGL 2 only. `index.html` holds an import map that
says where `three` and `three/addons/` come from (jsDelivr, that version), then loads `js/boot.js`
as a module. Boot looks up the fragment's `region` in a fixed list; south is the
fallback, and the made-up region for the checks opens only with `#test=1&region=test`. Boot awaits the data, checks the id and calls `chooseOnce` before importing
`main.js`. A failed import calls `cannotRun`. `js/engine/three.js` is the only file that imports the library: it gathers the core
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

Each `regions/<id>/index.js` gathers plain data from its own directory. Outside it, only
`model/region.js` and boot import region data. Models and screens call `current()` before
deriving constants. Its first call seals the choice even in Node where imports default to
south. A second choice needs a fresh page or Node process.

The region may give a ruined bridge (`ruin`), a pine boundary (`pines`), old town centres
(`oldTowns`, with radii in metres) and a title flight (`title`, with endpoints, hour, speed
and height). The pine line uses longitude then latitude. The points use latitude then
longitude. Each model projects its points once. Without a ruin no crossing is reserved
for it. Without a track the title circles `firstBase`.

High ground: `heightStepsPerM` (256 if not given) is how many steps of the height picture make a metre; 256 reach 224 m.
`heightBaseM` (0) is what the region's heights were reduced by when they were baked: the game flies over the reduced ones,
and adds it only where a height above the sea is shown (the map's panel). `homeSide` ('north' if not given, 'south',
'east', 'west') is the edge the F-16 comes in over and goes home to.

What is said of a region by name or by number (help, briefing, title, map heading, radio, credits) is its `words`;
`model/words.js` lists them with the plain wording for a region that has none. Whatever a region lacks (posts, batteries,
a city, a power plant, a port, a bridge, `towns` data) its rules do without: repairs go on as with a bridge standing, and
missiles come as through one port. An asset of the kind `works` (a rail yard, a factory) counts like a port and has its
layout in `works-sites.js`. A new region is a folder in `js/regions/`, its pictures and
lines in `data/`, and a line in `boot.js` and in `js/regions/list.js`. `js/regions/test/` is the smallest one that has something of every kind; its
pictures are painted by `tools/make-test-region.mjs` and it is not in the offline list. `tests/unit/region-checks.mjs`
says what is wrong with a region's data (`region.test.js` runs it over every region: add the new one there).

Dependencies point one way. Apart from region data, `model` imports only other models; `engine` imports three.js and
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
- Saved under `shahedhunter.save.v1`, `shahedhunter.settings.v1` and `shahedhunter.picture.v2` (the level of
  the picture the device settled on with each scenery, and what is known of the full scenery there).
- **Difficulty is always an option** (the repo's rule): enemy air defence, fuel and aim help each
  have a setting, off is truly off, and the defaults are gentle.

## 4. The map data

The region's `places.js` gives positions as `at: [lat, lon]` and wave entries as [lat, lon].
`model/places.js` puts x and z in the slot of `at`, keeping key and list order.
`guards.js` and the baked `supply-roads.js` already use world metres.
`config.js` takes `WORLD.FIRST_BASE` from the region's `firstBase`.

The region gives `geo.js` the box, grid and world dimensions. Paths start at the game root.
`main.js` checks the decoded width and height against the grid before drawing each picture.
Both the loader and the chart use the region's lines path. A null towns path skips the fetch.
Missing lines or towns leave the map playable.

For the south, `tools/bake-map.py` writes four pictures of `GRID_W` × `GRID_H` (2048 × 1024) cells covering
30.3–33.6 E, 46.0–47.25 N (252.3 × 139.0 km), row 0 at the north edge:

| file | red | green | blue |
|---|---|---|---|
| height.png | height, high byte | height, low byte: `(r·256+g)/256 − 32` m (the second 256 is `heightStepsPerM`) | distance from the shore for water cells, 40 m a step |
| cover1.png | water share | tree share | built-up share |
| cover2.png | cropland share | wetland share | bare sand share |
| aux.png | near a main road | near a railway | Russian-held (DeepStateMap, 24 Dec 2026) |

Water is not a separate surface: a water cell's height is its water level (0 for the sea and
everything joined to it, its own level for a pond), and the terrain shader paints water where the
water share passes one half. So one mesh draws land, sea and every river, and
`mapdata.heightAt(x, z)` is the surface a wheel or a hull meets. `lines.json` holds the main
roads and railways as longitude/latitude polylines: the tactical map strokes them, and the world
is built along them (`map.roads`, section 7; the towns' streets, `model/osm-streets.js`). `main.js`
loads it with the pictures; a map made without it (the offscreen harness) simply has no roads.

`tools/bake-towns.py` writes `towns.bin`: the real towns, from OpenStreetMap regional extracts (Odesa,
Mykolaiv and Kherson oblasts) and, where OpenStreetMap has no outline within 6 m, from Microsoft's
GlobalMLBuildingFootprints (outlines a machine drew off aerial pictures; none under 45 m² is
taken: sheds, and most of what is no building). The tool's header says where both come from and how to run it, and the layout of the file is
written beside the code that makes it (`write_towns`); `js/model/osm-data.js` reads it in place.
One binary file, little-endian, read once; everything in it lies in tiles of 880 m (two of the
scenery's tiles a side), so whoever asks about a piece of ground reads only that tile's numbers.

| part | what |
|---|---|
| header, 40 bytes | `SHT2`; the tile size, columns, rows, the steps a tile's side is cut into (4096); how many tiles, buildings, small buildings, street corners, marks; the most a tile holds |
| tile table, 12 bytes a tile that holds anything | the tile's number (row by row from the north-west), how many buildings, small buildings, street corners; a tile's own follow those of the tiles before it |
| buildings, 8 bytes each | one oriented rectangle: its middle in the tile (0.21 m steps), its turn (512 steps of a full turn: the game's yaw, the front toward the nearest street), its side along the front and its depth (half metres), a class from the map's tags (other, house, apartments, industrial, garage, shed, school, church, retail, public, hospital, station, ruins), its levels where the map says, and three flags: it is another piece of the footprint before it, its footprint has a courtyard, its footprint could not be cut and this is the box round it |
| street corners, 4 bytes each | the street network as lines cut at the tiles' borders: x and z in the tile, and on a line's first corner its class (1 trunk and primary, 2 secondary, 3 tertiary, 4 unclassified, 5 residential, 6 service and pedestrian ways inside settlements) and whether the map calls it a bridge |
| marks, 12 bytes each | what the map says stands out: cathedrals and churches, theatres, railway stations, tall masts, water towers, grain elevators, chimneys; a place, a kind, a height where given |
| small buildings, 5 bytes each | a whole footprint of one rectangle with no side over 34 m and nothing known but its outline (most of the file's buildings, and all that come from the pictures): middle (0.43 m steps), turn (256 steps), two sides in whole metres |

A footprint that fills its smallest enclosing rectangle is that rectangle; an L, a U or a block
round a courtyard is cut into rectangles that each stand on one of its edges, so an old perimeter
block is rows round its yard. Nothing under 12 m² is kept. The streets are thinned to 1.5 m with
every junction kept where it is. The shipped file: 5.98 MB, 740,025 rectangles (543,651 of them
small) of 256,938 mapped footprints and 419,054 from the pictures, in 13,236 tiles; 24,500 km of
streets. OpenStreetMap alone leaves 45% of the land cover's built-up cells without a building;
with the pictures 17% (the pictures have nothing between 32.3 and 33.05 E, Kherson among it).
What reads it: `osm-data.js` (the tiles), `osm-streets.js` (the lanes, and how close a point is to one),
`osm-lots.js` (houses along village streets nobody has drawn), `osm-town.js` (which model stands on which outline;
what no model fits is a plain body). `engine/street-map.js` paints the lanes on the ground. The picture:
`engine/scenery-near.js` draws the owner's models in a ring round the eye, as far as Settings > Detail distance says,
and `engine/scenery-bodies.js` the plain body each building is beyond it. `lines.json` is from the same extracts.

Sources and credits: Mapzen/Tilezen terrain tiles (SRTM, GMTED2010, ETOPO1); ESA WorldCover 2021
(CC BY 4.0); DeepStateMap; buildings, streets, roads and railways © OpenStreetMap contributors
(ODbL, extracts of 25 Dec 2026); more building outlines from Microsoft GlobalMLBuildingFootprints
(ODbL, release of 3 Feb 2026).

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
or head-on; the target not able to weave clear in the rockets' flight time, which holds a Geran-4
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
| `crash` | `cause` | the helicopter is lost (`'solid'`: `heli.causeWhat` names what it flew into) |
| `rotorstrike` / `bump` | `x y z` | the blades are in a tree / the wheels came down on a roof |
| `ruin` | `x y z`, `what` | a building burnt out |
| `felled` | `x y z` | a tree went down |
| `airdown` | `id`, `kind`, `what`, `x y z` | an enemy aircraft flew into a wall |
| `assetLost` | `asset`, `x z` | a landmark took its last hit (its wreck stands from now on) |
| `objective` | `index`, `done`, `failed` | an objective changed |
| `end` | `result` ('won' 'lost'), `reason` | the mission is over |
| `site` | `id`, `name` | the front: the last launcher of a launch site is gone |
| `down` | `reason` ('heli' 'front') | the front: the helicopter is lost, and the world goes on |

Only the south sets `campaign: true`. It builds the fixed routes, sortie scripts and ten
nights in map order. With the flag absent or false, `MISSIONS` contains only `world`,
the campaign stays unwired and its save is never read or written.

A mission's row in `missions.js: MISSIONS` is data for the screens and the engine: `hour` (the time
of day the sortie starts at; the clock runs on from there) and `sky`, the name of its weather in
`engine/moods.js`. The simulation knows nothing of the weather: it changes what is seen, not what
happens. (The front keeps the names of two rows and when it began to turn from one to the other:
`front.sky`; `moods.js: blendOf` makes the row between them, in small steps.)

**Rewind** (`model/rewind.js`): `createHistory()`, `record(history, state)` every step (it keeps a
JSON snapshot every `REWIND.SNAPSHOT_EVERY_S` for `REWIND.SECONDS`), `span(history)` →
`{ from, to }` in sim seconds, `poseAt(history, t)` → an interpolated light copy
`{ heli, ents, shots, flares, wing, tanker, crew, ruins, felled, assets, bases }` for drawing a replay, `restore(history, t)` → a full state to fly
on from (and the history forgets what came after).

**Dry tanks** (`model/tanker.js`): a helicopter that stands with dry tanks on land, away from an open base, gets a
fuel truck after `TANKER.CALL_AFTER_S`. Behind the enemy's front (`map.isOccupied`) nobody comes and the sortie
is lost ("front"); in water it is lost as before. `state.tanker` (null without a truck) is a clock and a plan, plain
data: `{ t, plan, stages, doneAt, brief, goalL, rateL, gotL, enough, ready, hx, hz }`. `planVisit` (`tanker-way.js`)
chooses side, stopping place and both ways once, against the same solids the helicopter hits (`world.near`), and
always answers with the best there is; `readyGround` works that ground out beforehand, during the glide.
`stagesOf(plan)` lists the stages up to the fuel (`before`) and from its end (`after`); `tankerAct(tanker, map, out)`
says where everything is, so a replay only needs another `t`. `heli.held` keeps it down: 'hose' while the hose is in
(the rotor stays still), 'crew' until the driver is `CLEAR_M` away. A climb pressed anew while the fuel runs means
"enough". `awaitsFuel(state)` is true until it may lift: the time button is offered then (`sim.js: quiet`), and `flow.js`
puts the clock back to normal at the event `ready`. Events: `{ type: 'tanker', what }`: called, here, flow, ready, gone (the
helicopter is up again). Angles called `turn` in these files are the models' own, which face +z: forward is
(sin turn, cos turn), and a heading is pi - turn.

**Rearm points** (`places.js: isPoint`, ids that begin with `point-`) are forward bases five to eight kilometres behind the front that
rearm and refuel and mend nothing. No strike and no campaign night goes for one, Two does not land there, they are no radar post, and
a campaign night cannot start from one.

**The crew of a forward base** (`model/crew.js`) follows the rules of service and makes none: a base rearms, refuels
and repairs as `flight.js` has it whether anybody is there or not, and lifting off is never held up. `state.crew` (null:
nobody is near, they are at home behind the sandbags) is small plain data: the `stage` ('meet' it is coming in, 'work',
'done', 'clear' everybody home at a run, 'tidy' the trolley is fetched, 'cover' shells or drones are due), the seconds
`t` since it began, how the helicopter stands, and `from`, where each of the three stood when it began. From that record
and the base's layout `crewAct(site, crew, heli, clock, map, out)` (`crew-act.js`) works out a list of steps for each and looks a
moment up in it, so pause, rewind and replay need nothing of their own, and nobody ever jumps: a stage goes on from where the last
one left them. `from` is replaced, never changed: the worked-out steps are remembered by it. Whoever would walk into
another holds back a little first (`HOLDS`). The trolley goes to the stub wing on its own side of the pad when a clean way leads there
(`crew-way.js: cartWay`); when the helicopter stands so that none does, or farther than `PAD_OFF_M` from the pad's middle, the rockets
come without a show. In the designer's `crew-moves.js` `travel` is metres a second, in `person-moves.js` metres a cycle: `crew-rig.js: MOVE` has both as metres a cycle.

**The front** (`model/front.js`) is the endless world: mission id `world`, a script in `missions.js` with a step of its own
(`own: stepFront`) in place of waves, winning and losing. Nothing ends it. Its rules:

- *Two clocks.* `state.t` is seconds of play; `front.hours` are the world's hours, `WORLD.CLOCK` times as fast, and the
  hour of the day goes with them. Whatever is replaced or repaired waits for an hour, never for a second. The clocks
  move every step, everything else once in `WORLD.TICK_S`.
- *The ledger* (`state.front`, plain data, written out at `newLedger`) is what lasts. `sites[i]` belongs to
  `places.js: LAUNCH_SITES[i]`, `sites[i].units[k]` to its `units[k]`. A site's units are in `state.ents` only while the
  helicopter is within `WAKE_M` (until beyond `SLEEP_M`, and as long as a shot at or from them is in the air). They are
  put there one a second, and `note()` writes hull, missiles and losses back each second. Change the ledger, not the
  units: a new kind of thing at a site is a row in the region's `places.js` (at the end of its `units`, so that old saves still fit)
  and a price in hours in `WORLD`. `front.radars` and `front.dumps` are kept the same way, by the same code
  (`front-units.js`: `POSTS` is all the places in one list, `holderAt` the ledger's row of each).
- *The line moves* (`front-war.js`). `front.ground` is the war of all fronts as `model/ground/index.js` keeps it, stepped with the
  ledger, quietly while the clock runs on without the player. Whoever asks who holds a place asks the map (`isOccupied`), and
  `showWar` writes the war's line into that layer of the map: always for the state that is being flown, so a rewind, another
  world or a mission gets its own line back. The first morning is the map as it was baked, to the last cell. `map.heldMark`
  goes up when the layer has changed: the chart paints the touched pieces anew (`map-model.js: movedPieces`). What is destroyed goes
  to the war once: the ledger's losses as `help` (`front.losses`, filled by `rile`), the war's own troops by `hit`, never both.
  It is saved in the world and once more by itself for all fronts (`GROUND_KEY`), which is the one that counts.
- *The war can be lost and won* (`ground/end.js`). Each front has a `balance` from -100 to 100 that wears a little every quarter of an
  hour: by the ground lost since the first day, by the share of either side's places that are out of work, and by attacks that won
  ground or were broken up by the player. Where the player is not it moves at `WAR.END.AWAY` of that. At either end the front is
  over for good (`front.over`): its line stands still and its men go to the other fronts (`state.js: lanesFor`). Two of three end
  the war (`war.over`). The screens ask `front-war.js` (`endHere`, `isOver`, `keptStatus`), never the state; a world whose front is
  over goes to the debrief (`flow.js: updateFlow`) and is not flown on. Starting over begins all fronts anew (`forgetWar`): one war.
- *The troops near the line* (`front-field.js`). Once a second `nearby()` says what stands there. Tanks, carriers, guns, mortars and
  machine-gun posts of theirs are in `state.ents` with the war's name for them in `ai.war`; trenches, men and all of ours are a list
  for the picture (`troopsOf(map)`), never saved. The shooting between the lines (`game/troop-view.js`) is a show.
- *What stands on the racks.* A site's drones stand on its launchers: `ent.load` of a launcher that is awake, shared out by
  `front.js: fillRacks`. With the helicopter nearer than `RACK_FAR_M` only a launch changes it, so nothing appears or
  vanishes before its eyes. A drone leaves from its own rail (`unit-rig.js: railOf`), straight up the rack's slope
  (`air-ai.js: offTheRack`) until it is clear of the ground, and only then turns to its way. A launcher nobody counts for
  (`load` -1: the missions) has a full rack. `ent.look` picks among the looks of a kind (lorries, stacks).
- *What is built there* (`places.js: built`, `model/field.js`): a drone shed and a command post at each launch site, two
  bunkers at each dump. No units: solids of the world, like the houses, and like a house a shed or a command post burns
  out when it is hit (`state.ruins`, by its `lot`) and is put up again with the houses. They hold nothing the rules know of.
- *Radars* (`places.js: RADARS`). Each place is in the `covers` of one. `cueOf` says for a Tor or a Pantsir whether that
  radar stands; `note()` writes it on the unit (`ent.ai.cue`) each second, and `ground-ai.js` makes its reach and its time
  to fire from it (`BLIND_SHARE`, `BLIND_TRACK`, `READY_TRACK`). `threatRings` does the same, so the ring on the map
  shrinks. It means nothing to the raids: a Geran flies the way
  it was given. In the missions
  there is no cue and nothing is changed.
- *Dumps and convoys* (`front-supply.js`). Nothing at a launch site comes back by the clock. `send()` loads what a site
  wants once it is due (`unit.back` is the hour it may be there again, `unit.sent` how far it has got) and when drones
  are short, if the site's dump stands. A convoy is a row in `front.convoys` with `at`, metres along its way, and moves
  every step at `CONVOY_MS`, awake or not; near the helicopter its lorries are entities with `ai.mode` 'convoy', which
  `driveConvoys` sets down on the road (they have no route, and `ai.deck` is the height of a bridge). A lorry that is
  destroyed loses its load, and what was on it is due again after `AGAIN_H` and the way. Dumps and radars come back by
  the clock, after `DUMP_H` and `RADAR_H`.
- *What Control knows of:* a convoy near a forward base of ours, or one the crew has seen (`convoy.known`). Only those are
  on the map (`ui/map-front.js`).
- *Moving a dump or a site:* run `node tools/bake-supply.mjs` afterwards. `front-supply.test.js` checks the ways, and that no
  radar and no site near the front lies in the reach of radar missiles.
- *Raids* leave the launchers one drone after another (`front.raids` holds those still taking off; `group.more` keeps the
  radar from calling them finished). How often, how big and how many at once follow from the number of sites that work.
  A share comes from beyond the map, more of it the fewer sites work.
- *Our side:* the rules of the campaign, by the hour. What drones come for on a base, the guns there stop a share of
  (`tickGuns`; `killEntity(..., 'guns')` counts for nobody).
- *Our air defence* (`guards.js`: where, `guard-posts.js`: layout; `guard.js`: what it does; `GUARD` in config.js: how well). Gun trucks and
  teams with interceptor drones under the ways the drones come in, a Gepard at each place they come for, two missile
  batteries for what is fast. No entities: rows in `front.guard`, plain data, with what they have in the air. A gun's burst
  is one throw of the dice when it is over, worse with range and speed; its tracers are events, sent only with the
  helicopter within `SEEN_M`. They leave nothing on purpose: what gets past them
  does so because they missed, were busy, were loading or had run dry. A post has a magazine (`left`), a store beside it and
  a lorry some hours off (`tend`), all about as the real ones have; a battery fires at slow drones only from `INNER_M` on,
  the guns and interceptors get those first. A team's one pilot flies one drone at a time. Their
  walls are filed with those of `field.js`, and `world.near` leaves them out for a state without a front. `game/guard-view.js` draws them, `engine/guard-crew.js` the
  people of the nearest post. Moving a post: the test says whether the ground is good.
- *Jets and the F-16* (`fighter.js`, `GUARD.f16`). How many raids come from beyond the map, and how many of those are jets,
  is in `WORLD.PACE` with the setting. When something fast is seen the dice are thrown once for its group whether an F-16
  comes; it flies in from its region's `homeSide`, its missiles are in `guard.air` with `post: -1`, and it flies home. A team tries a jet
  only while it comes straight at them, once.
- *Small drones at the front* (`fpv.js`, `FPV`). Who stands longer than loading takes within reach of the ground they hold is
  warned, and then one comes, once for each landing. It has no goal and counts in no raid; our air defence leaves it alone.
- *Jamming* (`jam.js`, `JAM`). The posts of kind 'jammer' shoot at nothing: once a second `guard.js: jam` throws the dice for
  each drone in their reach and sight. Only kinds in `JAM.KINDS` can lose their way, those that fly by satellites or by a radio
  link: no jets, no cruise missile. `loseWay` moves the mark of a drone aside and takes its goal from it (`ai.lost`), and it
  comes down where that leads; an Orlan flies home.
- *The hunt for our posts* (`guard-hunt.js`, `HUNT`). One at a time: an Orlan circles a post until it has found it, then
  Lancets, or one ballistic missile where a Lancet does not reach. What gets there throws the dice in `hitPost`: a miss,
  damage, or a wreck (`unit.outH`, `unit.wreck`). They go for `'guard:<id>'` (`spawn.js: goalPoint`), and count for nothing in
  the raids or in the day's numbers.
- *A lost helicopter* sets `front.down` and says `down`; the simulation then stands still until a rewind, or
  `newHelicopter`. With none in reserve `passHours` runs the ledger on to the next delivery.
- *Nothing grows:* waves that are over, old ruins and felled trees, and Two's and the radio's lists are cleared
  (`tidy`). `front.test.js` flies twelve hours and holds entities, size and time per step to a limit.
- *The autopilot* hands over before the front ('front') and before the reach of air defence that is known ('defence');
  `threatRings` also lists what stands at sites whose units are not in the field.
- *They hit back* (`front-strikes.js`). Every loss of theirs goes through `rile()`: it adds `WORLD.ANGER[kind]` to
  `front.anger`, which fades with the hours (`ANGER_H`), and counts for the day. Anger moves the clock to the next strike
  (`strikeIn`; without any it runs at `STRIKE_SLOW`): howitzers of a battery that stands, or drones, at one of the
  forward bases. One base at a time (`front.shut`), never an airfield, and always with a warning; when the player stands
  there, with time to lift off. `mendBase` turns the hours of work left into `base.closedUntil`, which is what everybody
  else asks. A battery is a post like the others (`places.js: BATTERIES`), on the map once `isPlotted`.
- *Gunships* (`front-patrol.js`): no pair without `PATROL_LEAST` anger and the player over their side; told of
  (`ent.ai.told`: seen without radar) before they can shoot, home after `PATROL_STAY_S`, a few kilometres past the front
  at most.
- *What Control suggests* (`front-advice.js`): `front.advice.pick` is only type, id and the key of the reason. The words
  are made afresh from the ledger (`adviceNow`), and when that reason is no longer so there is nothing to show: a new
  reason is a new key, with a test that it is true.
- *Two* has the orders of the missions, and here they mean: 'hunt', it defends the coast from its own base and does not
  cross the front; 'stay', it comes along and attacks what stands near the player (`wing-ground.js`), who shoots first,
  then launchers. `wing.keep` are the reaches of radar missiles it flies round; under `HURT_HP` it goes home, and the pad
  mends it. It is never lost. 'guard' takes a forward base too.
- *The day* (`front-day.js`): `front.day` is counted up, at midnight it becomes `front.word`; both are a handful of numbers.

**Keeping it** (`model/front-save.js`). South uses `shahedhunter.world.v1`. Other fronts append
`.<id>`. Read and resume check the outer `region` before using either part of a save.
Only an absent field means south. Career totals, settings and picture are shared.
`bookFront` counts from `career.front` for south and `career["front.<id>"]` elsewhere.
Restart clears only that front's count.

The save holds the whole state, and beside it what lasts (`kept`:
ledger, places, store, hour, base). Continue flies on from the state when this version of the game can: same
`STATE_VERSION`, every field of `newState` and `newHeli` there, bases, landmarks and sites the same. (`crew` came later than the
rest and is null in a save without it.) Otherwise a new state is
made from `kept`, on a base. **Raise `STATE_VERSION` when a field changes its meaning**; a field that is new or a place that
moved is noticed by itself. A save of version 1 (before there were radars, dumps and convoys) gets those as new
(`upgrade`) and flies on, and so does one of version 2 (before they hit back: `tests/unit/world-save-v2.json` is one). `flow.js: keepWorld` saves every `SAVE_EVERY_S`, at a pause, on landing, on leaving.

### Solid things

**One rule says what stands where, and the picture and the simulation both ask it.** `model/world.js:
createWorld(map)` is made of pure rules over the map: the towns (`town.js` places a building,
`town-hull.js` gives its hull), the trees (`plants.js`), and the bases, landmarks and bridges
(`sites.js`). The scenery builds one world and draws from it; the simulation has its own
(`worldOf(map)`), so neither can disturb the other, and nothing a world answers depends on the
quality setting or on what the renderer has loaded. A world is asked three things: `near(state, x, z,
r, out, trees)` every solid that reaches into a circle, `firstHit(state, a, b)` the first wall on a
line, `topIn(state, x, z, r, agl)` the tallest thing in a circle. `state` brings what has changed
(below); `null` asks for the world as it was built.

A solid (`solids.js`) is a box or a round from one height to another, with a name for the debrief
(`what`: "a nine-storey block") and, for a tree, which part it is. What is solid:

- every town building, as solids worked out from the parts of its own model (`parts-hull.js`), so
  model and solids cannot drift apart. The model as made lies within `HULL_TOLERANCE_M` (1.5 m) of
  them and their tops within that of the drawn roof; a building stretched to its ground stretches
  its solids with it, and so that margin too. What stands lower than 1.5 m is not solid. With
  Buildings on Plain the simulation still flies against the detailed models' solids;
- hangars, masts, fuel tanks, cranes, silos, cooling towers, pylons (no wires), bridges (deck and
  piers; under a span is open), television towers, and the wreck of a landmark that has been lost;
- tents, hut, dugout, ammunition, lamp masts and windsock of the forward bases (`farps.js: KIT_HULL`, the designer's `base-kit.js`).
  Nothing over 1.2 m stands within 16 m of a pad's middle, and 30 degrees to either side of the nose and the tail are free;
- every tree, a wood's as much as a belt's: a stem and a crown, the drawn tree to half a metre.
  There is no canopy over a wood apart from its trees' crowns (`world.leavesTopAt` is the top of
  the crowns over a point). The stem and the crown are measured from the designer's shape
  (`trees.js`), and every quality setting draws every tree where the helicopter can meet it. With
  Plants on Plain the light scenery draws a wood's spare trees (`batch.spare`, three in five of
  those among trees) only within 250 m; on Detailed they are lumps of ten triangles further out;
- the enemy's sheds, command posts and bunkers (`field.js`), as a few boxes each;
- a road or a railway is a lane: no leaf comes within `plants.js: LANE_HALF_M` (10 m) of its middle
  line, so a helicopter may follow one at any height.

Far-off scenery is a simpler picture of the same things (towns as boxes, a wood as its painted
ground); the solids are always the near, full-size ones. Nothing but the sea, the ground and these
is solid: fences, parked cars, street lamps, crops and flowers are not.

**The helicopter** (`obstacles.js: heliContact`, from `flight.js`) is a fuselage, a tail and the
rotor disc (`HELI.ROTOR_M`), tested each step against the solids within reach; above 95 m over the
ground only a mast or a chimney is looked for. All numbers are `config.js: SOLID`.

- A wall, a mast, a bridge, a stem: a crash where it touches, `cause: 'solid'`, and the debrief
  says what ("You flew into a nine-storey block.").
- A crown slower than `CROWN_CRASH_MS`: a rotor strike. One blow (`STRIKE_DAMAGE`), again and
  called again every `STRIKE_REPEAT_S` the blades stay in the leaves, more only for sitting in them
  (`STRIKE_SIT_MS`); speed is dragged off and the leaves push the helicopter up unless the lift is
  held down. Faster, or `WOOD_DEEP_M` down inside a crown, it is a crash and the tree is felled.
- A flat roof is not a pad: 'down' held over one sinks no faster than a landing does, and settling
  on it gently (`ROOF_SINK_MS`, `ROOF_SPEED_MS`) is one bump that costs hull, after which the
  helicopter is held `ROOF_HOVER_M` over that roof (`heli.roofHold`); harder, a crash.
- Of several things touched in one step the one that counts is chosen by what it is, then how near,
  then `solids.js: before` (by position): never by the order the world happened to find them in.
- Bases and mission starts are clear: `solid-flight.test.js` holds every one to nothing solid in
  the parked helicopter and a free climb. The auto-land comes in over what stands round a pad.
- **The call ahead** (`lookAhead`, ten times a second). The whole helicopter is swept along the
  way it is flying, an arc when it is turning (chords from `heli.yawRate`, a quarter turn at most).
  A wall, a mast or a span is called when it is nearer in time than the pilot needs to hear the
  call and climb over it (`WARN_S` at the least, `WARN_MOST_S` at the most): `heli.obstacle` (the
  HUD's PULL UP), the `pullup` warning, and the crew names the thing. Below `WARN_SLOW_MS` the
  look is short and has nothing to spare, so a pass that touches nothing is quiet; slow and
  sinking, the crew says when there is no room to go down (`lookBelow`: a wall, a mast or a
  tree's crown under the blades or beside them on the way it is drifting; a street is narrower
  than the rotor, and below landing speed with 'down' held the assist no longer lifts over trees).
- **Trees are the ground assist's business.** The same look hands the tops of the trees ahead to
  the height hold as `heli.treeFloor`; `flight.js: floorHeight` takes them for ground, so a
  helicopter left alone low over the fields climbs over belts and woods and comes back down. A
  tree is called only when the assist cannot be over it in time. Nothing lifts the helicopter over
  a building. The height read-out stays height over the ground.

**What is hit reacts, and that is state.** `state.ruins.list` (lots burnt out: `{ lot, x, y, z, h,
t }`) and `state.felled.list` (trees down) are short lists, newest kept, with a `mark` that changes
when the list does. A ruined lot's hull stands half as high, and the scenery draws it so, black,
with fire and smoke for a while (`scenery.js: sceneryFollows`, `views.js: smokeRuins`); a felled
tree is neither drawn nor solid. Because the lists are in the state a tile that is thrown away and
built again shows them, and a rewind takes them back. A building is ruined by the helicopter
crashing into it, by any rocket or missile that hits it, by a warhead going off within
`ruinReachM(kg)` of it, and by a wreck falling on it. Over `RUINS_KEPT` the ruin farthest from the
helicopter stands again, never the newest; the far skyline's boxes show a ruin as the near shapes do.

**A landmark is hurt by whoever hits it** (`obstacles.js: hitAsset(state, id, hp, by, x, y, z)`, the
one path for all of it). The helicopter flying into one (`heliInto`) costs it `CRASH_HP_SHARE` of
all it can take, rounded up, in a large explosion; the debrief says both ("You flew into the power
plant. It is burning."), Control says so on the radio, and the sortie ends by the mission's own
rules for its assets. The helicopter's own rockets, missiles and gun (`ownFireOn`) count by weight
of warhead against `HEAVY_HIT_KG` (`asset.wear`), with "Check fire! You are hitting the power
plant!" at the first hit; a landmark lost that way is `by: 'own'`. Every such hit, the enemy's
too, leaves a fire in `state.fires` (place, width, time; `views.js: smokeFires` burns and smokes
there), which is state and so rewinds.

**Everyone else obeys them too.**

- Shots: a rocket, a missile or a gun round ends at the first wall on its way (`wallOnWay`).
  Leaves stop nothing.
- Sight: `clearSight` is the ground's line of sight and no wall between. The crew's eyes, every
  lock, the enemy's guns and seekers all ask it, so a block hides both ways. Walls are looked for
  along the first `SIGHT_M` from the helicopter and the last `SIGHT_M` before the other end (the
  two places a wall can hide much; the middle of a long line is over the roofs); trees hide
  nothing from eyes or heat seekers.
- The target bracket lets go of what is behind a wall: `weapons.js: bestTarget` puts everything in
  clear sight before anything hidden, a marked target out of sight for `HIDDEN_KEEP_S` reads NO LINE
  OF SIGHT where LOCKING would stand (`heli.targetHidden`), and no lock builds on it.
- A radar's floor is counted from the tops of the trees that actually stand between it and the
  helicopter within `TREE_SCREEN_M` (`obstacles.js: treeScreen`): hopping a belt does not show the
  helicopter to it. A heat seeker's floor is plain height over the ground.
- No ground unit of a mission stands walled in: `solid-fight.test.js` holds every mission's air
  defence to a clear view of most of the sky round it.
- Enemy aircraft (`air-ai.js: climbTo`) hold their height over the ground or `DRONE_OVER_M` over
  the tallest wall on their way, whichever is higher: roofs `DRONE_LOOK_S` ahead, masts and tall
  chimneys (`world.tall()`) `DRONE_FAR_S` ahead. A strike drone noses over only when its line down
  to its mark is clear. One that touches a wall is destroyed there (`airdown`); it has got through
  only if the wall is its own mark's, and it is nobody's kill: no score, no count.
- Ground units are not stood within `SPAWN_CLEAR_M` of a wall.

**Cost.** Solids are filed under 64 m squares, a town tile or a tile of trees worked out the first
time something low comes near and kept; with no more room the eighth asked about longest ago goes
(never the whole cache: the town under the helicopter stays). With the ground known, the
helicopter's contact test takes a few µs a step low over a city and the look ahead some tens of
µs, ten times a second (measured in Node; the test prints it). Working out a new piece is 0.3 to
1 ms as a rule and up to 8 ms, so `world.warm` does one piece a step, 7 s ahead of a low
helicopter, instead of all of them on arrival. The ground a sortie starts over (round the pad and
along the first of the way out: `world.prepare`) is ready before its first step. `createSim` sees
to that by itself (tens of milliseconds); the game does not let it: the simulation's world and
its list of tall things are made on the loading screen (`sim.js: readyWorld`, a tenth of a
second), a mission's ground a few milliseconds a frame while its briefing is read (`flow.js:
readyGround` calling `readySortie`), and Fly then starts in about a millisecond (`createSim` with
`ready: false`). Tapped before the ground is done, the rest is worked out over the first frames
of the flight.

## 6. The bus

News (`emit(name, ...)`, anyone may listen):
`unmsg(text)` takes one back that no longer fits; `msg(text, kind, urgent)` a message on the flight screen's line of words (kind '' 'good' 'warn' 'bad' 'radio';
urgent: it does not wait behind the others);
`banner(title, sub)`; `flash(css, opacity)`; `mode(mode)` the screen changed
(`title briefing flight replay debrief`); `paused(bool)`; `sim(event)` every simulation event;
`settings()` a setting changed; `resize()`; `layout(layout)` the flight screen was laid out again
(the chase camera takes the helicopter's place on the screen from it).

The bus drops `cmd:brief` and `cmd:start` for unknown mission ids before any listener runs.
This keeps the menu, map and sortie preparation in step.

Commands (a screen asks, `game/flow.js` does):
`cmd:missions` (show the list) · `cmd:brief(missionId)` · `cmd:start(missionId)` ·
`cmd:world` (go on with the front as it was kept) · `cmd:new-heli` (there, after a loss) ·
`cmd:pause` · `cmd:resume` · `cmd:restart` · `cmd:title` · `cmd:map` (open or close the map) ·
`cmd:view` (next camera) · `cmd:rewind` (start the replay of the last 30 s) ·
`cmd:replay-seek(t)` · `cmd:takeover` (fly on from the replay's moment) · `cmd:nav(point or null)` ·
`cmd:setting(key, value)` · `cmd:fast` (time x4, x8 and back: the player's choice at any moment; `loop.js: needsPilot` ends it) · `cmd:replay-back` (leave the
replay for the screen it was opened from).

How the pieces meet: `loop.js: frameOnce(dt)` steps the simulation (or moves the replay), hands each
event to the effects, the sound and the bus, then draws from a *pose*: the live state, a moment of the
replay (`poseAt`) or the title's. It also keeps a tape of the last events, so a replay flashes and
bangs as it did. `flow.js` is the only place that changes `game.mode`, `game.paused` or `game.sim`.
The map pauses the game while it is open. Taking over from a replay runs slow for two seconds, takes
the booked sortie out of the career again and forgets what came after.

## 7. The engine

`gfx.js` owns the renderer and the chain: scene → bloom → grade (exposure, filmic
tone map, the weather's cast, vignette, grain) → FXAA; the bloom and the FXAA are on or off with the level of
the picture (below). `env.js` holds the sky's state
for a time of day and a weather, and writes it into `envBlock`, one array every shader reads as
`uniform vec4 uEnv[12]` (`ENV_GLSL` names the slots and gives `skyBase`, `applyHaze`; slot 11
holds the mist, the cloud the eye is in, and `SUN_SHOWS`: how much of the sun's disc a closed deck
leaves, for anything that mirrors the sun). `installHaze()` swaps three.js's
fog chunks for the same haze and hands every built-in material the block, so a
`MeshStandardMaterial` fades into the distance exactly like the ground. Any custom
`ShaderMaterial` includes `ENV_GLSL`, takes `uEnv: envUniform()` and ends with
`col = applyHaze(col, worldPosition)`.

**The sky.** A mission names its weather (`missions.js: sky`) and `moods.js` has the row for it:
how much heaped cloud and at what height, high cloud, a closed deck, haze, mist, how much sun
gets through, the cast and colourfulness of the finished picture. `loop.js` hands the name to
`env.js: setMood` (the title flies in `golden`); `setHour` then works out everything from the hour
and the row, so the sky, the haze, the lights and the grade cannot disagree: the sky's two colours
(greys under a closed deck), the key light for the ground, the light the clouds still have when
the ground has lost the sun (`lightAloft`), the exposure. A new weather is a new row; a new
number in the rows is read in `setHour`, and a unit test keeps the rows whole and every mission's
name in the table, and that what `setHour` makes of every weather through a day stays in bounds
(`env.sunUp`, which switches the shadow pass on, is false by night and under a closed deck).

- The haze is two layers of the same law (`hazeAmount`): the haze of distance, thinning over
  1,500 m, and mist thinning over 32 m, which therefore lies on the water and the low ground and
  leaves the steppe standing out of it (over water it gathers into banks besides: `terrain.js`, from the
  water's own patches). Both take the sky's colour toward the horizon. A third
  term is the cloud the eye is in (`env.cloudFog`, set by `clouds.js`): it greys out everything
  more than a few hundred metres off, at no cost.
- `sky.js` draws the dome in one pass: the gradient, the sun's disc (bright enough to bloom) with
  a glare that does not need the bloom, the moon, stars, the towns' glow by night
  (`model/places.js`: the four strongest from where the eye is), thin high cloud at 9 km and, in
  an overcast, a closed deck. The last two are flat patterns on planes over the eye: right for
  cloud that is flat and out of reach, and two reads of the noise texture each. Everything on the
  dome sinks into the same haze toward the horizon that the ground fades into, so the two meet
  without a seam. A star is drawn round and a pixel and a half wide whatever the screen: one
  smaller than a pixel flickers as the view turns. The dome is drawn at the very back of the
  view after everything solid (`DOME_ORDER`), so its shader runs only where sky shows, and before
  the clouds and everything else that is seen through.
- `clouds.js` draws the heaped clouds one can fly among: each a handful of puffs, eight-sided
  shapes cut to fit their pictures that turn to face the eye, drawn far to near with one texture
  read each (a generated picture of a lumpy ball: which way its surface faces, how thick it is,
  how much is there). A puff is shaded
  mostly as part of its whole cloud (lit on the sun's side and on top, grey underneath, dark
  against the light) and a little as itself, and is cut flat at its cloud's base. Clouds stand
  where the cloud field is thick: `env.js: cloudField` in GLSL, which the ground and the scenery
  read for cloud shadows, and the same numbers on the CPU (`CLOUD_FIELD_M`, `cloudThickness`),
  so a shadow lies under a cloud and both drift together. The field's three patterns repeat at
  41, 9.7 and 2.3 km: no common multiple, no tiling. The puffs are sorted again when the eye has
  moved 150 m and the field is read again when it has moved 2.5 km. On low quality they are drawn
  out to 24 km instead of 34.
- What a view of the clouds may cost is bounded wherever the eye is, because a phone pays for
  every puff over a pixel and an eye in the layer looks along all of them: about four screens of
  puffs at most on an upright phone (measured: `clouds.js`, "what a view may cost"). The nearer
  the eye is to the layer, the shorter the clouds are drawn and the more of the far puffs are left
  out; a puff the eye comes up to is drawn no larger, thins away and is gone before it fills the
  screen, and the cloud fog above takes its place; with every sort the puffs are counted in
  twelve directions of the compass, and where a level view would hold more than the budget, puffs
  are left out that way. A puff that does not show is not drawn (its corners collapse in the vertex
  shader). All of it is a few uniforms, eased, so nothing pops and nothing is compiled.
  `setCloudDetail(0..1)` is a lever of the picture's level (below): 0 halves the reach, the puffs and
  the budget, and a change is made over a second.
- What a pixel of sky costs in texture reads: two for the high cloud (none in a weather without
  it), two more under a closed deck, two more by night for the stars, and one for each puff over
  it (two to six inside a cloud, none in clear air). There is no marching through the cloud.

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
is brighter than white there. The chain is built once with every pass in it; a pass the level does not want is
switched off (`setPicture`), and the bloom's pictures are freed while it is off.

**The level of the picture, and the scenery.** Nobody can measure a player's phone from here, so the game does
it. Two things make a frame heavy, and they are kept apart:

- The **level** is everything that can change between two frames. There are ten
  (`model/quality-levels.js: LEVELS`), a governor moves between them while the game is flying
  (`model/governor.js`), and `game/quality.js: applyLevel` is the one place that hands a level's levers to the
  engine, whoever asked: the governor, the Graphics setting, a test.
- The **scenery** (`gfx.quality`: `'low'` the light one, `'high'` the full one) is built once at the start and
  cannot be left in flight: the ground's grid (`terrain.js: LEVELS`), how thick the woods stand and how far trees
  and houses are drawn (`scenery.js: QUALITY`; three times the trees and houses), how far the clouds reach. No
  level makes up for a scenery that is too much, so it is never built on a guess where a wrong guess costs a
  whole session (`planStart`, below).

Level 10 is the full picture; read downward, the table is the order things are given up in, most frame time for
least loss first. "Cost" is the frame time in a software rasteriser on a 402 × 750 phone, light scenery, as a
share of level 10, over a town and over fields: real chips differ, the order of size does not.

| level | pixels a CSS pixel | ground, water | clouds | shadows (texels, reach, edge) | glow | edges | cost | Graphics |
|---|---|---|---|---|---|---|---|---|
| 10 | 2.0 | full | all | 2048, 450 m, soft | yes | FXAA | 100% | High |
| 9 | 1.75 | full | all | 2048, 450 m, soft | yes | FXAA | 77%, 79% | High |
| 8 | 1.5 | full | all | 2048, 450 m, soft | yes | FXAA | 60%, 63% | High (a phone starts High here) |
| 7 | 1.5 | full | all | 1024, 310 m, soft | yes | FXAA | 56%, 64% | |
| 6 | 1.5 | full | all | 1024, 310 m, hard | no | FXAA | 55%, 56% | |
| 5 | 1.3 | full | all | 1024, 310 m, hard | no | FXAA | 44%, 46% | |
| 4 | 1.1 | full | all | 1024, 310 m, hard | no | none | 31%, 33% | Low; where a touch device starts Auto |
| 3 | 1.1 | lite | half | 1024, 310 m, hard | no | none | 26%, 23% | |
| 2 | 1.0 | lite | half | 512, 180 m, hard | no | none | 20%, 20% | |
| 1 | 1.0 | lite | half | none | no | none | 20%, 20% | |

Level 4 (`BASE_ID`) is exactly the picture the game had on every phone before there were levels (raw edges
too): phones are known to run it, so a phone starts on nothing heavier, nothing of it is given up before the
picture is down to it, and the detail of the ground and of the water and the far clouds go only under it. The smoothed edges come
with the next pixels, at level 5. One lever at a time, from level 8: a pixel ratio of 2.0 costs 55% more and
1.0 saves 45% (the frame's cost goes with the number of pixels, which is why the ratio has six steps and comes
first); the lite ground (`terrain.js: setGroundDetail`) saves 17 to 21%; no shadows 12% (soft to hard 1 to 2%,
the smaller and nearer picture 5%); no glow 4%; no FXAA 2.5%. Levels 6 to 8 are within a few per cent of each
other (the measure itself is good to about three), which the governor's rule about steps that bring nothing
allows for. What the clouds' lever (`clouds.js: setCloudDetail`) saves goes with how much cloud is in view, and
what the water's (`water.js: setWaterDetail`, in the ground's column: the two go together) with how much water:
about a fifth of the frame over open sea or along a wide river. A full screen of open sea with everything on
costs about as much as a full screen of fields looking straight down, and well under it at a flying angle: the land is the dearer of the two.

A device gets the levels as it can show them (`buildLadder`): the ratio is never over the screen's own or over
2, there is no glow without a float picture, a lever its module does not have (`OPTIONAL_LEVERS`) is at its top
setting everywhere, and a level that comes out the same as the one under it is left out (a desktop screen with
one device pixel a pixel has seven). So "level 6 of 10" on one device is not level 6 on another unless both have
all ten; the read-out names every lever.

*The start* (`planStart`; `game/quality.js: initQuality` runs it before anything is built).
- A touch device under Auto always gets the light scenery and starts at level 4, whatever it says about itself:
  that is known to run, a phone that can do more shows it within a minute (a level every nine seconds, five on a
  fast screen with room to spare), and it can reach level 10 with the light scenery. The full scenery there
  comes only from High. Anything without a graphics chip or a float picture starts the same way.
- A desktop under Auto starts at level 10 (8 with fewer than eight cores, and never with more than 6 million
  pixels to fill) with the full scenery, and that is a trial: `'trying'` is written down before the scenery is
  built, and becomes `'held'` after half a minute of judged flying at level 6 (`HEAVY_FLOOR_ID`) or over. If the
  picture cannot hold level 6 with it, or the page is never heard of again (it was killed building or drawing
  it: the mark is still `'trying'` at the next start), it is `'failed'`, and Auto never builds it again there. A
  page that is hidden or closed in good order takes its mark back first (`pageHidden`), so only a kill counts.
- Low is the light scenery at level 4, held. High is the full scenery at levels 8 to 10: on a touch device from
  level 8 (1.5 pixels, as High always was there), climbing if that holds; on a desktop from level 10. A High
  that kills the page gives the setting itself back to Auto, or every start would end the same way.
- The level settled on is kept for the scenery it was settled with (`shahedhunter.picture.v2`:
  `{ heavy, key, low: { step, ceiling }, high: { step, ceiling } }`) and is where the next start with that
  scenery begins, the level over it waiting a minute if it failed. What one scenery showed neither bars nor
  lowers the start with the other. Nothing is kept while Low holds its one level, or while the scenery is not
  the one the setting means.

*The rule* (`governor.js`; `tests/unit/governor.test.js` flies made-up devices and clocks). Frames are judged a
second of flying at a time against a budget of 1/60 s, by how many came in the time that passed: their average
length, which no unevenness in the clock can change (a frame stamped 3 ms late makes the next one 3 ms short).
A second **holds** when the average is within 5% of the budget (three frames dropped of sixty); it **fails**
when it is 15% over; between the two it is neither. Because an average can hide stutter on a screen faster
than 60 Hz, the frames of 1.9 budgets or more are counted too: over 5% of them and the second does not hold,
over 15% and it fails.
- Down: two failing seconds running (one, when the average is 60% over), one level. The level left is barred
  for 30 s, then 60, 120... up to 10 minutes each time it fails again, and after two failures in a flight it is
  left alone for the rest of that flight.
- Never quite smooth: ten seconds running that do not fail and still average over 1.05 budgets (under 57
  frames a second) take the level down one as well, barred the same way. Not under level 4, which only failing
  frames go below, and not on a capped screen. It is judged by the average alone: a share of long frames can be
  an uneven clock's doing.
- Steps for nothing: stutter the picture does not cause (the game's own sums, another program) is not cured by
  a lighter picture. When two steps down running have brought under 3% more frames a second, and the frames are
  not simply all late (30 a second on a 60 Hz screen is what a picture a little too heavy looks like, and one
  far too heavy: nothing can be told there, and the governor keeps going down), the two levels are given back
  unmarked and the level is held for the rest of the flight, unless the frames then get 15% worse than they
  were two levels down, which shows the picture mattered after all.
- Remembered (`governor.settled`) is a level proven by a trial, or one stepped down to that has shown itself
  the better for it: a second there that did not fail, or a further step that was not for nothing. So the two
  steps given back never reach storage, and do not count against the full scenery.
- Up: eight holding seconds running (four on a screen faster than 60 Hz whose frames show room to spare), if
  the next level is not barred. Its first three seconds are a trial: one of them not holding and it is back
  down, barred. A level on trial is never what is remembered.
- Not counted: the second after any change, the first second and a half of a flight, half a second after a
  pause, a second after the page was away (a frame of half a second or more; two seconds or more, and what the
  seconds before it showed is forgotten too), and ONE hitch in a second (the first frame over three budgets: a
  tile, the garbage collector). Every further one counts in full, so 17 and 51 ms in turn is 29 frames a second
  and comes down. Slowness that stays is counted, however slow.
- 60 is plenty: on a 120 Hz screen a frame every other refresh holds. The governor learns a faster screen
  from two seconds of short frames (their average too); on a 90 Hz one, whose frames are 11 or 22 ms, 45 a
  second does not fail (22 ms is the first refresh after 16.7) and comes down by the ten-second rule. A reading
  of the screen is a few per cent out (a clock in whole milliseconds reads 60 Hz as 16 ms), so a refresh counts
  as reaching the budget from a fifth of itself short of it: 16 ms is one refresh, never half of two.
- A screen that gives only 30 frames a second (an iPhone saving power, a throttled frame) looks exactly like
  too heavy a picture, and no lighter level would help. So when nearly every frame is slow, before the first
  step down, the governor has five frames left undrawn (`governor.blank`, `loop.js` skips `renderFrame`; the
  game moves on) and times them. If they come no faster, that frame time is the budget, the level stays, and
  it does not go up either: a capped screen says nothing about room to spare. The reading is the middle of the
  four timed frames, and 60 Hz when within an eighth of it. The cap is timed again every three minutes, after
  the page was away and in the first second of every flight (any other reading of the screen is dropped at the
  start of a flight and learnt again), and two seconds of frames shorter than it end it. A cap that comes on a
  screen that had been holding 60 (a phone gone hot) takes two levels off at once, but never goes under level
  4, marks nothing as failed, and they are climbed again when the cap has gone. At the bottom of its range (and where Low holds one
  level) the screen is never stopped to be timed: there is nothing lighter to go to.
- A change waits while the pilot is shooting, locking on, being shot at or landing (`quality.js: busy`): a
  step up for as long as that lasts, a step down three seconds at most, served once for a run of steps.
The governor hears only the real-time loop (`loop.js: frame`), and only while flying: `frameOnce`, which the
tests call, never moves the level. It makes nothing per frame: counters, and a few small arrays made at the start.
What is left of the band between holding and failing: at level 4 and under, a picture may go on dropping up
to nine frames a second for as long as two seconds running never fail (the ground and the clouds are not
given up for that); over level 4 it lasts ten seconds.

*The Graphics setting* is the range the governor keeps to, and the scenery: Auto, the whole ladder; Low, level 4
held; High, levels 8 to 10. Saves from before Auto held `'low'` on a touch screen and `'high'` elsewhere whether
chosen or not: that default becomes Auto, the other of the two was a choice and is kept
(`career.js: loadSettings`). A change in flight moves the level at once and the scenery at the next start
(`game.picture.next` against `.build`; Settings says so); on the title the page starts again where the scenery
differs, except where nothing outlives the page (`storage.js: lasting` false: a private window, a frame refused
storage), where a new start would come back having forgotten the setting: there the level changes in place and
the scenery stays. Settings shows the level and the scenery in use, and has a switch for the read-out
(`ui/perf-ui.js`): frames a second of all the time that passed, the game's own share of a frame, percentiles
over five seconds, the share of long frames, the verdict, the level and every lever, the budget and what the
screen was timed at, the scenery and what is known of the full one.

*Nothing compiles at a change of level, and nothing flashes.* The passes are switched, the ground's and the
clouds' levers are uniforms (the clouds eased over a second), and `warmLevels` draws one frame behind the loading
screen with every pass and the shadows on. A change of pixel ratio makes the chain's pictures again, between two
frames. A change of the shadows' size has three.js make the new picture inside the next frame; the game's own
shaders read the old one for that frame (`shadow.js: setShadows`, `state.old`). No change comes sooner than a
second after the last.

*To add a lever.* It must be able to change between two frames without building anything and without things
appearing or vanishing in view; prefer a uniform or a switch to anything that compiles, and ease it inside its
own module if a sudden change would show.
1. Give the engine module a setter that takes the lever's value.
2. In `model/quality-levels.js`: a column in every row of `LEVELS`, placed so that each level up has at least as
   much of everything and where it buys the most for its loss (not above `BASE_ID` unless phones can spare it);
   its name in `LEVERS`, and in `OPTIONAL_LEVERS` if a build may be without the setter; its words in
   `levelWords`.
3. In `main.js`: the setter in the `levers` list handed to `initQuality`, under the same name. `applyLevel`
   calls every optional lever by name; nothing in `game/quality.js` changes.
4. If it could compile something the first time, switch it on in `warmLevels`.
5. `tests/unit/quality-levels.test.js` then holds it to the order (every level up adds and gives nothing up) and
   `tests/unit/quality.test.js` checks that it follows the level after every frame. Measure it level by level as
   the table above was.
`game/quality.js` imports nothing of the engine: `main.js` hands it the device's facts, the levers and
`withEveryPass`, so the starts, the marks and the saves all run in Node.

**Shadows** (`shadow.js`). The sun is one `DirectionalLight` that casts: three.js's shadow pass draws the
helicopter and the other models, the near trees, the town buildings, the bases and the landmarks into one depth
picture each frame, and three.js's own materials read it the library's way (a model is `castShadow` and
`receiveShadow`, set once on its prototype). The game's own shaders include `SHADOW_GLSL`, spread
`shadowUniforms` into their uniforms and multiply the sun by `sunShadow(point, normal, liftTexels, biasM, cover)`:
the same picture (a `sampler2DShadow`: one look is four compared texels, the soft setting takes four looks) and
the same matrix. The ground takes shadows and throws none. The picture covers a circle of ground whose middle
lies ahead of the camera; `model/shadow-fit.js` fits the box from the sun round it (flat when the sun is low, so
the long evening shadows keep their sharpness) and moves it only in whole texels, so a shadow's edge does not
crawl as the helicopter flies. The texels are counted from an anchor near the circle (a point of a 512 m grid,
kept until the circle is 384 m from it), not from the world's origin: the texel grid turns with the sun, and
turned about a point 100 km away it would swing by metres each time `loop.js` moves the sun on (once a second);
about the anchor the same step shifts it by a small fraction of a texel. Two things still move an edge by up to
a texel, at once and all together: a new anchor (about every half kilometre flown) and, over minutes, the sun
itself. Shadows fade out over the circle's last fifth; beyond it, and for a helicopter flying above the box's
top (`SHADOW_CASTER_M`, 400 m over the ground), the helicopter's old soft disc is painted instead (`cover` says
where the real shadows are). A thing with a vertex shader of its own needs `customDepthMaterial`: a scenery
material carries one in `userData.depth` (the same shrinking and swaying, nothing else). What is drawn into the
picture is picked by `scenery.js: flagCasters` (tiles and sites that can shade the circle, given how long
shadows are now), again whenever the circle has moved 25 m. With no sun (night, deep dusk, a sky too overcast
for the sun to throw a shadow: `env.sunUp`) or with shadows switched off the pass is not run at all and the
game's own shaders skip their looks (`uShadowAt.w` is 0). three.js's own materials (the models) still take
theirs, of a picture that is no longer drawn, at a strength of nothing (`light.shadow.intensity` 0): a few
looks on the few pixels a model covers, left so that no material is compiled again at dusk.

The ground is `terrain.js`: nested grids round the camera, each twice as coarse, heights read from
the height picture in the vertex shader. A ring's odd vertices slide onto the even ones near its
edge, where it meets the next ring, so there are no cracks. The fragment shader is the landscape.

**The pattern of the country** is `model/pattern.js`, and the shader and the planter both follow it. The land is
cut into districts about 3.6 km across (the cells round scattered points: `districtAt`). Each district has its
own direction, its own size of field block (380 to 620 m, up to twice as long as wide) and its own numbering of
blocks, so fields lie at every angle and no stretch is ruled like the next. A district's axes turn about its
own middle (`midX`, `midZ`), and its direction is made without a cosine or a sine (one hashed number `a` gives
the direction `(1 − a, a)`, made one long): what the planter works out in JavaScript and what a phone's
graphics chip works out per pixel must agree to well under a metre for a tree to stand on its painted belt, and
a chip's cosine may be a little off, which about the world's origin, 100 km away, would be tens of metres;
about the middle, never more than 3.6 km away, it is nothing. About one district in nine is
irrigated: square blocks with a circle in each. A block is cut into one to three strips, each a crop of its own
(the hash table, read as a texture by the shader and by `hashAt` in the planter). A belt of trees stands on some
block edges (`beltOnLowU`, `beltOnLowV`), a track runs along every edge, and a strip of grass with a track
divides two districts. The shader does the district's sums per pixel in whole-number GLSL (`PATTERN_GLSL`:
`ihash` is `pattern.js: ihash` bit for bit), which is why a tree stands on its painted belt. Whether a field is
cropland at all is asked of the land cover at the field's middle, so a field ends at its own edge.

**Plants** (Settings: Detailed or Plain; `scenery.js: setPlants`, `terrain.js: setGroundPlants`, no recompiling).
Detailed draws the designer's plants. A tree is, by distance (`scenery.js: QUALITY`, light / full scenery): its
body and fine parts to 80 / 110 m, its body to 250 / 400, then a hull of about 36 triangles to 500 / 900 m, which also throws
every tree's shadow; beyond, the far form, a wood as clumps in an oak's colour that close up. A wood is oak with
groups of birch and a rare spruce (`plants.js: woodKind`), big enough for crowns to touch on the wood's 14 m
grid; the ground under it is painted as shade out to the last clump, and beyond that as the crowns.

A field's crop goes by its own hash byte (`crops.js: cropOf`): wheat, sunflowers, corn, sugar beet, stubble,
plough, fallow. One table (`CROPS`) holds each one's share, colour and rows; the shader's text is written out of it
(`CROPS_GLSL`) and the plants stand on the same rows, so close plants give way to paint of their colour. In
`scenery-crops.js` small tiles (36.7 m) hold the plants as lumps of 10 to 22 triangles, out to 90 / 120 m. Each
plant has a number 0..1 (in the fourth place of its matrix's first column) and a tile's list is in the order of
those numbers, so thinning with distance is drawing fewer of the list. The designer's own sunflowers, corn and beet
stand to 29 / 36 m while the eye is under 17 m; wheat is tufts throughout. The ranges shrink from an eye height of 24 m to nothing at
95 m. Wild flowers are clumps in the same tiles, in drifts by a noise: poppies and cornflowers on field edges,
grass strips and verges, daisies in meadows (`flowersIn`). Plants bend with the weather's wind; none are solid.
Plain draws the game's own four tree shapes, the old field colours, and no crops or flowers.

**Standing crops from the air.** The plants above are gone at 95 m, and the player flies at 60 to 300. What a field is from
there is two things, both on the pattern's own rows, so they agree with the plants to the row.

- *The canopy* (`model/canopy.js`, `engine/scenery-canopy.js`): over each field of wheat, sunflowers, corn or beet lies a
  surface at the crop's height (`CROPS: canopyM`), in squares of about 13 m along the field's own sides, with a side down to the ground wherever
  the crop ends. `crops.js: openM` says how far inside open cropland a point is; a square it cuts is cut there, so a crop
  follows a road or a seam slantwise. Tiles of 440 m are filled one a frame (0.4 ms, 3,000 triangles at the most) out to 1500 m (900 on the light
  scenery) and sink into the ground over the last fifth. Near a low eye the surface sinks too, between 0.50 and 0.25 of the range of the
  plants, which stand there instead. It is painted by the ground's own fragment shader with `CANOPY` defined (no water, roads, towns or woods in it), so its
  colour cannot differ from the paint it gives way to, and it is drawn before the ground, which it hides: a pixel is worked out once, not twice.
  Vehicles and crews press it flat for 7 m round (`setTrodden`), so nothing hides in a crop that did not before.
- *The pictures* (`engine/crop-atlas.js`): seven layers of 512 x 512, one a crop. The four standing ones are the designer's own
  plants stood on their rows and drawn from above once at the start; stubble, plough and fallow are made of noise. Colour is held as a share
  of the picture's mean, so far off a field is exactly its colour in `CROPS`; the fourth place is the height. With it the shader looks down along the line of sight
  through the crop to the first plant in the way (eight steps at the most, while a row is wider than a pixel; not on the lite ground),
  shades each row's far side from the sun, and makes a side ragged. Every picture's width along the rows is shifted by its own number (`ihash`), so
  nothing repeats.

On top go the sprayer's wheel tracks (`tramM`, where no plant stands either: `onTram`), the wind in the wheat, the shade a tall crop throws on what lies
beside it (`standAt`), and round bales on six stubble fields of ten. None of it is solid. The ground's program reads 15 pictures; a phone promises 16.

What they add, counted the same way over the same fields by day (triangles / draw calls, before and after):

| Place | Before | After |
|---|---|---|
| fields, 150 m up, full scenery | 404k / 89 | 481k / 105 |
| fields, 60 m up, full scenery | 470k / 105 | 539k / 121 |
| fields, 15 m, light scenery | 166k / 76 | 237k / 86 |
| fields, 60 and 150 m, light scenery | 127k / 64 | 197k / 74 |
| fields, 300 m, light scenery | 127k / 62 | 197k / 72 |

The two crop looks (the plant, and the one toward the sun) are taken only on cropland, the second only while rows can be told apart; the
line of sight adds up to eight on a standing crop. Drawn by a processor, a frame at 150 m takes about 15% longer than
without any of this; what it costs a phone's chip has not been measured.

What a frame draws, counted by `renderer.info` on the light scenery at 402 x 750 (triangles / draw calls):

| Place | Detailed | Plain |
|---|---|---|
| a wood by a town, 40 m up | 824k / 169 | 809k / 149 |
| a wood on the left bank, 200 m | 349k / 87 | 401k / 90 |
| fields and belts, 40 m | 207k / 80 | 196k / 71 |
| a sunflower field, 15 m | 322k / 96 | 187k / 79 |
| the same, hovering at 3.5 m | 560k / 93 | 179k / 74 |
| a town, 40 m | 774k / 234 | 804k / 202 |

What the shader paints on that, nearest first: rows and furrows along each strip (and round a circle), whose
sides catch a low sun; the swaths of the last machine; thin stands with soil showing; the small things of the
ground from one generated detail picture laid twice (along the rows, and across the country at another size);
tracks with two ruts. Everything thin is drawn by how much of the pixel it covers (`cover1`), measured along the
district's own axes, so a belt or a track that runs away from the eye stays a line to the horizon and one that
lies across the view melts into its field without flickering. A belt beyond the reach of the real shadows gets
its long shadow painted across the field from the sun's direction.

What the ground costs is held down three ways, all by real branches on values that change slowly across the
screen. Under solid water none of the land is worked out (`if(water<0.999)` round everything from `districtAt`
to the road paint). Beyond 2.5 km the fine looks (the 5 to 9 m noise, both detail looks) are replaced by their
means, fading over the 700 m before. And `terrain.js: setGroundDetail(level)` sets a uniform, with no
recompiling: 1 is everything, 0 is the lite ground, without the finest noise, the second detail look, the
combine's bands, the clouds' finest pattern (`cloudFieldCoarse`) and the furrows' own shading. The towns' streets
and lamps (see Towns below) are worked out only where there is a town (`if(built>0.0)`). A look taken inside such a branch cannot
leave the choice of the picture's copy to the chip (it chooses by comparing with the next pixel, which may not
have come the same way), so the footprint is measured before the branch and handed to `lookIn`, which reads one
named copy (`textureLod`); for the detail picture it reads up to 1.5 times sharper along a long thin footprint,
which stands in for anisotropic filtering (no texture of the ground asks for that). Texture looks per pixel of
near land with everything on: 23 (4 map layers, the field's middle, 8 noise, 4 hash, 2 detail, 3 cloud, 1 shadow
or 4 on the soft setting), one more in a town and one beside a road; 19 beyond 2.5 km; 18 on the lite ground;
on open water the map's 4, 5 noise, cloud and shadow and up to 7 of the water's own (below); and one
whole-number look at the roads' table on land (more only beside a road).

**Water** is `water.js`: `WATER_GLSL` is a piece of the ground's fragment shader (`waterAt`, called where the
water share says water), with its own uniforms (`waterUniforms`, written once a frame by `updateWater`). The
surface stays the flat one the simulation has; the waves are only the way it faces, so nothing in `js/model/`
knows of them.

- *Waves.* `waveBytes()` makes one repeating picture of a wind-blown surface at the start (64 plain waves of
  every length, most running with the wind): its height, the two slopes of that height, and where a crest is
  high and steep enough to break. The shader lays it three times (53 m, 89 m at another angle, 6.7 m for the
  ripples near the eye), each running downwind at its own speed, and adds three long sines of swell on the open
  sea. What a pixel is too big to show of all this is kept as a number (the hidden roughness), and the light
  uses both. The weather sets the wind (`moods.js`: `wind` in m/s, `windFrom`), and `seaState(wind)` makes of
  it the waves' steepness, the swell, how much of the water lies glassy between gusts, how dull the mirror is
  and from what height crests break: a still misty morning is glass with a low swell, 9 m/s under the overcast
  is steep and white-capped. Water in the lee of a shore and up a river lies quieter.
- *No large numbers.* The patterns are not looked up at world metres times seconds. The vertex shader hands on
  the point counted from an anchor (`uWaveFrom`: the eye, snapped to 1,024 m, so the difference is exact), and
  `updateWater` works out in full precision where the anchor lies in each pattern, less how far the pattern has
  run, and sends only the fraction. The swell's phases come wrapped to one turn the same way.
- *Light.* The sky's own colour is mirrored along the reflected ray (`waterSky`: `skyBase` with its powers
  written out), by Fresnel, rougher water mirroring a higher and so bluer sky; the heaped clouds are mirrored
  from the cloud field where the flat water's mirror line meets their layer, as soft as the frame's waves make
  them (one level for the whole frame, from `updateWater`: a level that jumped from pixel to pixel was a third
  of the water's cost in the software rasteriser). The sun's path, and the moon's, is the share of the hidden
  slopes that face just right (a bell over them, centred on the slope the pixel shows), so it glitters near the
  eye and shines far off, widens with the wind, and is nothing under a closed sky (`SUN_SHOWS`). Far out the
  water goes back to a plain mirror, so the sea meets the sky's horizon colour without a line. Nothing
  that stands by the water is mirrored in it; where a bridge, a quay, a wood or a hull casts its shadow the
  mirror is darkened instead, the shadow standing in for the image.
- *Depth and silt.* There is no sea bed in the map. Depth is taken from the distance to the shore that the
  height picture already carries for water cells (40 m steps, in the normal picture's blue), with the water
  share's own ragged edge for the last sixty metres and the 260 to 410 m ground noise breaking it into bars and
  shoals; sand or reed on the land beside it (a coarse copy of `cover2`) tints the shallows. How far a cell
  lies from the open sea *by water* is worked out once at the start (`inlandBytes`, a flood from the deep sea
  through the water cells; the normal picture's alpha): 0 is the sea, blue-green; the limans are greener; the
  Dnipro, the Bug and every closed water are olive-brown with silt. At the very edge the bottom shows, and the
  land's last metres are painted wet.
- *Foam.* A lapping line at every bank; lines of surf running in on an open beach; whitecaps where the wave
  picture says a crest breaks, from about 4 m/s of wind; all broken into lace by a grain. From far off, where
  a whitecap or a surf line is smaller than a pixel, their mean.
- *The helicopter.* Under a low hover the water is pressed flat in a disc, with a white ring where the wash
  turns outward, ripples running out and streaks blown from it, weaker with height and gone at 30 m
  (`setWaterWash`, from `views.js`: the rotor's speed, and nothing at flying speed). The spray is `fx.js`'s.
- *Night.* A town's lights lie on the water as streaks drawn out toward the eye: the built-up share of the map a
  little way beyond the pixel (nearer the lamps the higher the eye), broken by the waves, fading away from the
  shore.
- *The lever.* `setWaterDetail(0)` is the plain water of the picture's lowest levels: one lay of the wave
  picture, no swell, no gusts, the sky mirrored without its clouds, the foam's grain from the ground's noise,
  only a lighter band for the shallows, no town lights. A uniform with real branches, like the ground's.
- *Looks.* With everything on: 3 of the wave picture (the ripples only near), 2 of the cloud field, the foam's
  grain where there is foam, the cover beside a shoal; 3 more by night near a town. Plain: 1. Every one names
  its copy (`textureLod`), since all of it runs inside the ground's branch for water.

`wake.js` lays what things leave on the water over it: a pool of flat patches, each written once and grown and
faded in the vertex shader. `splashMark` (from `fx.js`: a burst of gunfire that ends in the water, anything that
blows up in it) leaves rings running out, and for a blast a second set and a patch of foam that outlasts them;
`boatWake` (from `views.js`, every frame for a boat under way) draws a wake as long as the boat is fast: two
feathered arms at the angle every wake has, churned water between. They lie a hand above the water and are
drawn a little nearer (polygon offset), so the two never fight for a pixel.

**Roads and railways** (`model/roads.js`, `map.roads`). The lines of `lines.json` are laid on the ground with
their corners rounded into short pieces (about 3,700 of them), and a table of cells some 250 m a side lists the
pieces that pass within 36 m of each cell. `roads.near(x, z)` reads it in a few steps; the terrain shader reads
the same table from two pictures with whole-number addresses (`ROADS_GLSL`: `tRoadCells`, an integer picture,
and `tRoadList`, floats; the busiest cell holds 21 pieces) and gets, for the nearest road and the nearest
railway, how far the pixel is from the middle line, how far along the line, and which line. From that it paints
a road (asphalt with two polished wheel paths a lane, edge lines and worn dashes, gravel shoulders, a verge; in
a town the verge is pavement out to where houses may stand) and a railway (bank, ballast, sleepers, two rails
that also lie across a road at a level crossing), each by how much of the pixel it covers across its own
direction, so both stay thin clean lines to the horizon. Nothing is drawn as geometry and nothing can fight the
ground for depth. A road ends where the water begins; `findCrossings` walks every line for its water
crossings, and `scenery-sites.js: planCrossings` plans a plain low bridge on each of up to 3 km (a girder bridge
with track for a railway); `scenery.js` builds one, a frame, when the eye first comes within sight of it, so the
eighty-odd of them cost nothing at the start. Two lines do end at a bank, because the baked map has water where
the real line has land: the road along the spit at Zatoka (9 km) and the railway across the bay beside Odesa
port (7 km). In the south the two named bridges stand on the road's own crossing: the
Varvarivskyi bridge (its place in `places.js` is that crossing) and the ruin at Antonivka. The planter keeps
every tree off the lines (`keptOut` asks `roads.clear`), the town model every building (`roadClear`, the same table), and stands a line of trees beside most
stretches of road and railway (`roadsideStands`: stretches of 260 m, each side its own, each stretch one kind of
tree); the shader paints the same stretches' undergrowth and, far off, their shadow.

### Actors
`actor.js: makeActor(module, options, { reachM, turning })` makes one draw call of any module with `JOINTS`, `POINTS`
and `build(add, options)` (the form the designer's truck, person and nozzle came in): a skinned mesh in which each
corner follows one joint. Set `joints[name].rotation`, call `settle()`, then ask `point(name, out)` for places in the
actor's own frame, and stand `mesh` in the world. The bones never leave that frame, so nothing shakes 100 km from the
map's middle. One material for all of them, lit like the vehicles: parts tagged 'glass' shine, 'light' glow
(`glowActors`), those on a `turning` joint by turns. `makeHose` is a tube along a path given every frame.
`engine/tanker.js` draws the fuel truck's visit with four of these; they are made while the game loads and stand
before the eye in the frames that warm the shaders (`warmTanker`). The chase view turns to the truck while it is
awaited (`camera.js: visited`). Crops lie flat under the helicopter, on the truck's track and where the driver walks
(`tanker-act.js: laidFlat` -> `scenery-flora.js: layCropsFlat`, at most twelve strips).

A forward base is drawn in two ways. What stands still is in the site's one mesh (`scenery-sites.js: drawKit`, near and far with the
kit's own `detail`), the pad in a mesh of its own laid on the ground without depth, so it can neither hover nor flicker. What moves is
`engine/base-life.js`, for the one base nearest the eye: the sleeve of the windsock (`env.mood.wind`), craters while the base is
closed, pools of light under the lamp masts by night, and the crew. `base-crew.js` puts three people, trolley and rocket into one module of parts
(each person's joints with a number after their names), so all of them are one skinned mesh and one draw call; within
`NEAR_M` it has the full shapes, beyond it the designer's plain ones. A closed base smokes for as far as smoke is seen (`smoulderAt`).

### The enemy's vehicles
`models-units.js` draws them with the designer's modules (`KINDS`: which module, its looks, its burnt variant). A copy is
one rig of joints (`actor.js: makeRig`) that wears one of its kind's geometries, all made at loading and shared: whole
near the eye, the body alone (`detail: false`) farther off, burnt out. Which one goes by the pixels a metre of it is on the
screen (`NEAR_PX`, or the kind's own `px`), so a zoom and the level of the picture count too. One draw call a unit however
much of it turns, and a second for the drones on a launcher's rack (five in one geometry, the first `load` of them drawn).
`views.js: drawUnit` gives each its pose: the wheels turn by the way it has gone, the turret follows the helicopter while
the unit tracks it (`ent.track`, also in a replay's pose) or has it in reach of its gun, and what is left of it keeps the
turn it had. `unit-rig.js` has the same joints as pure arithmetic, so a missile leaves (`weapons.js: launchAtHeli`) from
where the launcher is drawn. A vehicle within 1.2 km leans with the ground under it. Lamps glow in the field as `dimUnits`
says; only lorries that drive have a halo. A new vehicle is a module in `model/actors`, a row in `KINDS`, and a row in
`unit-rig.js: AIMS` if it aims. The colours of a module can be changed on the way in (`repaint`), never in its file.

### Towns

The towns are real: every building stands on an outline of `data/towns.bin` and every lane is one of its
streets (section 4). `createMapData` opens the file (`map.towns`, `map.streets`); nothing of a town is worked out
until something asks for the ground it is on, and a tile once worked out is kept in typed arrays.

`model/osm-town.js` decides what stands on an outline (its columns are listed over `createOsmTown`). The map's
class, the levels where it gives them, the size and how urban the ground is (`urbanAt`) pick a kind; the kind's
model is stretched a little to the outline, a long one is built of as many bays and storeys as it needs
(`model/buildings.js` KITS), rows of old houses are split and joined, and an outline that would stretch a model out
of shape is a plain body (`BODY`) with walls and a roof of its own size. Villages the map leaves bare get houses along
their lanes (`osm-lots.js`). Whatever would stand in water, on a slope, on a base or on a main road is left out, and a
landmark (`places.js` LANDMARKS) takes its ground from the outlines under it. The simulation flies against the same
records (`town-hull.js`).

The ground paints the lanes from `engine/street-map.js`: the segments near the eye in a small texture,
updated a row at a time as the eye moves. Lamps stand along the same segments.

**What is drawn.** `scenery-near.js` draws the owner's models as far as `QUALITY.modelsM` (700 m with the light scenery,
1,200 m with the full), or 250 m with Settings > Detail distance: Near. (From 130 m over the ground on that reach goes
down with the eye's height, to three tenths of it at 600 m: `LIFT_*` in `scenery.js`.) The ground is cut into cells of
110 m whose instances are worked out once; when the eye has moved 24 m or the view has turned, the cells the view shows
are copied into one InstancedMesh a shape. A second set, for the shadow picture alone, holds the cells that can
shade the circle of shadows, with each model less the fine parts too small to change a texel
(`scenery-parts.js: shadeGeometry`). All shapes the real towns need are made while loading (`usualShapes`; a test
walks the map for it). From `modelsM` to `bodiesM` every building is its plain body (`scenery-bodies.js`): fourteen
triangles, in its model's own wash and roof colour; a tall kind is its far boxes. Beyond, `skyline` has the tall and the big
ones. To measure a frame's triangles, step it by 1/60 s: a frame of no length has no camera, and culls nothing.

`plants.js` puts trees in the yards and along the pavements, none on a wall or in a roadway.
With Settings > Buildings on Plain, `scenery-town.js` holds the shapes instead, in `KIND` order, each on y = 0 with its front toward −z. A
shape models only what changes a silhouette. Every face carries a style number (`aStyle`,
`STYLE` in `scenery-facade.js`) and window coordinates (bays across, storeys up); the wall shader
draws windows, balconies, doors, shop fronts, garage doors, workshop glazing and tall church
windows from them, melts them into an average tone where they would be smaller than a pixel, and
lights some rooms at night. What differs from window to window (a light, a curtain, a balcony's
paint) is `cellRand` of whole numbers only: the window's bay and storey, the building's own number
(`vSeed`, a `flat` varying snapped to one of `SEEDS` steps) and a salt. No sine hashes and nothing
blended goes into it, so every pixel of a window, on every chip, gets the same number. A building with fewer storeys is the same shape stood lower: the
count of sunk storeys rides in the instance colour's red (`SINK_STEP` per storey) so the shader
still counts window rows from the ground. Beyond the buildings' range the far boxes stand
for the tall ones as plain boxes with the same wall pattern,
one instanced box kind in tiles of 880 m. The hand-over is made so that nothing changes in it.
A far box is 0.3 m smaller all round than its building and is full height (inside the building,
out of sight) before the building starts to go down (`SKYLINE_FROM`/`SKYLINE_TO`, then
`TOWN_FADE_FROM`, shares of the buildings' range), so no tower dips on the way. A building going
down is pressed flat, not shrunk: its windows stay where they are in the world (`vUv.y` follows
the pressing) and its walls draw in 0.6 m, inside the box. Both forms carry the building's own
number in the instance colour's green (`SEED_STEP`), worked out from where it stands, and the box
of a block of flats carries the block's window grid in its blue (`farGrid`: bays on a long wall,
bays on an end, blank ends, tarred roof), so a block's box shows the block's own windows, bay
for bay, and the same rooms are lit. The flats' shapes are built from the sizes of their far
boxes (`SPEC.far`) and from the bay widths `farGridOf` reads, so the two cannot drift apart.
The other kinds' boxes share only the number: their windows are laid on by size. The buildings throw and take the sun's shadows; what stands
beyond the circle of shadows throws none.

### Parts lists

A building model is a module in `js/model/buildings/` with one function, and this is all a model
builder needs to know:

```js
export function build(add, { floors, bays } = {}) {
  add.box(cx, cy, cz, w, h, d, colour, tag, yaw);      // middle, then full sizes along x, y, z
  add.face(colour, tag, [x, y, z], [x, y, z], ...);    // a flat sheet, three or more corners
  add.cyl(ax, ay, az, bx, by, bz, radius, colour, tag); // an eight-sided bar between two points
}
```

- Metres, y up, standing on y = 0, the middle of its ground at the origin, the entrance toward +z.
  (The game's buildings face −z; `meshOf` turns the model.) Do not model the ground, and do not go
  below y = 0: walls are carried 3 m down by the game, for slopes.
- `colour` is `0xrrggbb` as it should look on a screen in daylight. No textures, no materials.
- `tag`: `'body'` the big masses (walls, roofs, towers), `'open'` doors, window surrounds and bays,
  `'glass'` panes, which mirror the sky and may be lit at night, `'fine'` everything small. Tag with
  care: far boxes are made from `body` alone. Left out, it is `'body'` for a box or a bar.
- `yaw` turns a box about its upright axis, radians, 0 if left out. Prefer square-on boxes: only
  they lose the faces that are hidden inside others.
- A sheet's corners go round its edge, all in one plane, with no corner turned inward (the sheet is
  convex). It is drawn from both sides, so the order may run either way.
- `floors`, `bays`: only for a model that can be built in other sizes; without them it is built in
  its usual size. The same options must always give the same parts: no `Math.random`, no clock.
- Lay one surface at least 0.012 m before another. Where a box's side lies in the very plane of a
  bigger one of another colour, the game draws it 12 mm out (`liftOf`); it does so for nothing else.
- Repeat colours exactly. A wash (below) finds the parts it repaints by their colour.

*Taking a model in.* Import it in `buildings.js`, name it for its kind (`ONE_OF_EACH`, or `shape()`
with its washes and rooms), and give the kind its ground in `town.js` `SPEC`.
`tests/unit/buildings.test.js` then holds it to its solids and to its ground.

*Kits.* A block of flats and an old street's house have any number of bays (`KITS`). The model is
built once and cut into strips one bay wide (`cutParts`), and `standOf` lays as many as come nearest
the length asked for, then stretches them the little that is left. The point tower is cut by storeys
instead. The picture costs a draw call a strip, not a building. Other kinds are
one shape each; houses pick one of several by the building's own number.

*Washes and paints.* `washes` lists the model's colours that are its wall, roof and trim, `washTo`
what the game may turn each into; `paints` and `paintTo` do the same room by room for balcony
fronts. `rooms` says where the windows are, so that a pane and the far box light the same room.

*Narrow parts.* A glazing bar thinner than a pixel flickers. `meshOf` finds, for each face narrower
than 0.6 m, the surface it lies on, and gives its corners that surface's normal, colour and the
face's width (`aBack`, `aBackColor`). The shader blends the face into that surface as it narrows
from 1.1 to 0.4 pixels. No part is dropped, and a part with nothing behind it does not fade.

*Made ahead.* The loading screen makes the geometry of every shape the towns use (`usualShapes`,
75 of them), one a breath: `readyTowns`. A shape outside a kit's `usual` storeys, or any shape after
a switch from Plain, is made when first needed. three.js sends a geometry to the graphics chip when
it is first drawn, so that part still happens in flight.

*Places on the screen.* The near scenery's vertex shaders multiply by `modelViewMatrix`, never
by the view matrix after a world position: 90 km out a world coordinate is about a centimetre coarse in
32 bits, and panes a centimetre before a wall were cut to pieces.

*What it costs.* Triangles and draw calls of one whole frame, shadows and all passes included, from
`renderer.info` in the test rig at the picture a phone starts with (402 x 750, `low`):

| Place | Detailed | Plain |
|---|---|---|
| a village | 12.1 M, 224 calls | 0.29 M, 179 calls |
| a five-storey estate | 17.5 M, 492 calls | 0.31 M, 244 calls |
| an old-town street | 16.2 M, 560 calls | 0.29 M, 236 calls |
| Odesa, over the roofs | 18.7 M, 653 calls | 0.33 M, 261 calls |

There are no simpler models for the distance yet: every building in range is drawn whole.

Models (`models.js`) are built in code from a small toolkit, nose along −z. `makeModel(kind)`
returns a `THREE.Group` whose `userData.parts` names what moves (`rotor`, `tailRotor`, `turret`,
`gun`, `prop`); `animateModel(group, dt, pose)` turns them. The kinds of `models-units.js` have joints instead and are
posed with `poseUnit`.

## 8. The screens

The front has its own title button. Only other sorties appear under Missions. With
none, the button is hidden and the list stays closed. Help skips missing mission titles.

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
- **The pitch ladder and the flight-path marker are for the front seat.** In the chase view the
  helicopter itself shows how it leans and where it goes, and one mark stands over it: the nose
  mark. (There were three, two green and one amber, with no target anywhere, and the player had to
  ask what each was.) The rockets' pipper (an amber ring, `RKT`), on the ground where a salvo would
  fall, is drawn in both views but only while it is of use (`paintPipper`): something on the ground
  or the water is marked, or has been seen ahead within the rockets' reach
  (`MISSILE.ROCKET_ASSIST_MAX_M`), or a salvo went in the last few seconds. With an aircraft marked
  it is on the aircraft instead, and only while a salvo would be led onto it.
  `tests/unit/hud-paint.test.js` counts the marks.
- **The gun's circle is named.** The small green circle by a marked target (where the turret
  aims: `leadPoint`) carries the word `GUN`, placed last among the target's words through the same
  claiming (`nameLead`: dropped where there is no room, never on the side where the lock's words
  stand), bright in the gun's reach and dim beyond it. With nothing marked nothing of the gun is in
  the view: the gun then fires along the nose, and the first-flight hint and the help say to mark a
  target first.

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

**Two fingers on the view look around**, as in Seaplane (its orbit camera). `model/glass.js` has the
rules, `model/look.js` the angles (`game.look`), `ui/input.js` feeds them and `game/camera.js` turns
the picture: nothing of it reaches the simulation, so the autopilot and the landing aid fly on. The
first finger is the stick at once, with no delay; when a second lands the stick lets go that instant
and is off until both have lifted, so a finger left behind steers nothing. What the first finger
pushed before the second landed did count: that is the price of a stick with no delay. Only the open
view counts: a thumb on a button never makes a look, nor does one that misses a thumb button by up to
8 px while the other steers (`besideButton`). The mouse looks with its right button (the left is the
stick). Outside, the helicopter turns with the
fingers: the eye swings round it the other way (dragged right, to the left) at its distance, all the way round and from level
to 80 degrees up, never under the ground, and the helicopter keeps its place on the screen; in the
front seat the head turns, 120 degrees to each side. The view stays where it was put. While it is
turned the View button shows a round arrow and `cmd:view` eases it back in half a second instead of
changing the view; `resetCamera()`, a pause (the map and the menu too), a change of screen, the replay and
the loss of the helicopter clear it at once. The HUD's marks are projected with the camera and stay
true; the nose mark is left out while the nose is out of the picture, the front seat's pitch ladder
while the view is turned at all, and the top of the threat ring is the way
the player looks.

**How to fly** (`ui/help-ui.js`, opened from the title and from the pause menu; a paused flight
stays paused under it) teaches by picture: the flight screen with every part numbered, the marks in
the view by colour, each weapon at the moment to fire, the stick. **Its pictures are painted by the
flight screen's own painter**, so they change when the HUD does and never need redrawing by hand:

- A picture is a *scene* (`ui/help-scenes.js: SCENES`), data that says where things are on the
  picture (pixels from straight ahead on the horizon) and how far away, with the distances taken
  from the rules (the middle of the rockets' window, inside the gun's reach but too near for a
  missile). `stage(scene, layout)` makes the plain state a flight has (`newState`, entities, shots,
  bases) and the chase camera at rest as `game/camera.js` aims it (`model/framing.js`, holding the
  helicopter at the `layout.heliShare` of the layout the picture is painted with), or the front
  seat. A thing marked `clear` is moved to the nearest place where it stands on no instrument.
- `ui/help-picture.js: paintHelpPicture` calls `hud.js: paintHud` with that state, the layout from
  `flightLayout` and the scene's `project`. Round it, it paints what the HUD does not: a plain sky
  and fields, a silhouette in `layout.heli`, stand-ins for the DOM buttons in the states
  `ui/input.js: showThumbs` gives them, and a stand-in for the inside of the radar scope (the
  flight's own keeps tracks of the live flight as it paints, so `main.js` hands the HUD a scope
  painter and a message probe that ask `paintingHelp()`).
- **No callout is placed in pixels.** The HUD is painted twice, first through a context that
  notes every stroke, fill and word it draws (`recorder`). A callout names its thing
  (`ui/help-pages.js`: a box of the layout, the mark on a thing of the scene, the nose mark, words
  the HUD wrote, an arrow, the button to press) and its number goes on what the first pass found
  there (an arrow to something out of view is found by `hud-layout.js: arrowPlace`, the rule the
  HUD places it by); a close-up is cropped round what its picture names (`focus`), sliding off
  instruments that are not its subject, and one that the edge still cuts through is left out
  (`cutOff`). A callout whose thing was not drawn is left out and returned in `missing`:
  `tests/unit/help-paint.test.js` paints every picture of every page in Node, against a canvas that
  only keeps its transform, for five windows, both hands and two notched phones, and fails on one.
- The picture of the whole screen is painted for a window of the player's own shape with the
  HUD at its real size (`helpScreen`), shown a little smaller on an upright phone so that all of it
  is seen at once (`wholeScale`); close-ups magnify the player's real window. Both are laid out
  with the flight's own safe-area insets (`hudLayout().safe`). Touch and keyboard get their own
  sentences and their own picture (thumb buttons, or the key to press).
- **No figure is typed into a sentence**: each is `{named}` and filled by `helpFacts()` from
  `config.js` and `model/weapon-facts.js`, which works out what the rules come to (seconds of gun
  fire for a kill at a distance, the distances at which a rocket salvo is led). `help.test.js`
  fails on a typed digit, on a callout that names a box a shape of the layout does not have, and on
  a scene the rules do not allow (it steps `stepWeapons` through each: the lock must close where
  the picture shows it closing).
- Pictures are painted when their page is shown and again on a resize or a turn of the phone;
  closed, the help listens to nothing, paints nothing and keeps nothing: every canvas is set to
  0 x 0 when the page turns or the sheet goes (`dropPictures`), so no picture's pixels stay in
  memory through a flight.

## 9. Tests and pictures

`region.test.js` checks the south's routes and seeded flights. Its child `world-only.mjs`
loads the models, help and map orders with different places and starts the front on flat ground.

`region.test.js` checks the south's ordered data and four 3000-step sorties on real ground.
Each trace includes the seed at every step and the whole state every 300 steps.

```
npm run test:unit                                    models and the offline lists, Node only
node tests/harness/sim-run.mjs [mission] [--threats off|easy|real]    a scripted pilot flies the missions

in a real browser (needs the npm package `playwright` and its Chromium):
node tests/harness/browser-walk.mjs out/ [--desktop] [--quality auto|high|low]     every screen, pressed as a player would
node tests/harness/regions-walk.mjs out/ [--dpr 1] [--quality low]     from the south to the made-up region and back
node tests/harness/browser-shot.mjs out/ tests/harness/places.steps.json [--desktop] [--quality auto|high|low] [--game <other checkout>]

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
`canvas` and enough of a DOM to parse `index.html` and load `js/boot.js`; all three come from the
folder named by `HELI_SHOT_MODULES`. Load the pilot after opening the page so its model imports
leave the choice to boot. `play.mjs` lets the scripted pilot (`pilot.mjs`) fly a mission
through the real loop and saves pictures with the HUD on. The other scripts draw one part each
(`models-shot`, `scenery-shot`, `fx-shot`, `hud-shot`, `map-shot`, `cover`); `hud-shot --boxes` outlines
every box of the flight layout and the helicopter's place. This is fast (many
frames a second) but lays nothing out: CSS is not checked.

What none of this can show: real frame rates, sound, and how a thumb feels. For frame rates a player can switch
on the read-out in Settings and read it out; in the browser tests the picture starts at level 4 with the light
scenery (Auto without a graphics chip, and on any touch device) and stays there, because the governor only hears
the real-time loop.

A rule change comes with a unit test. Look at a picture after any change to a shader or a model.

## 10. Offline

`sw.js` precaches a generated list (`CORE`) under a generated `VERSION`; the hub's `../sw.js`
holds the same list in a marked region. Both include boot and the modules it imports dynamically. After adding, removing or changing any file the game
loads: `node tools/gen-precache.mjs` (and `--check`).

A region's own data, `data/<id>/`, is in neither list, for it is megabytes that only those who play there need: the
workers keep it when it is first loaded (from the page's first load under a worker on). A new worker fetches anew what
an older cache of its own holds of it, so a front once played works offline after an update too. The data is part of the
hash in `js/build.js`, so new data makes a new version.

The library's files are in `LIBS`, written by hand in both workers: every module `engine/three.js`
imports and the modules those import (a unit test walks the imports and compares). The hub's list
shares these files with Fjord Floatplane, which loads the same version, and also keeps r128 for
Starward.

## 11. Running inside a frame

Storage can throw, service workers are refused and dialogs do nothing inside a sandboxed frame.
All storage goes through `game/storage.js`; `pwa.js` does nothing when `window.top !== window.self`.

## 12. Gotchas

- Inside the terrain shader's `if` blocks for roads there is no `texture2D`: a picture looked at with automatic
  mip levels inside a branch that only some pixels take has no defined derivatives. The road's one look at the
  detail picture is `textureGrad` with the footprint worked out by hand, which also keeps the seam between two
  pieces of a line from showing (the distance along jumps there).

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
- three.js makes the shadow picture on the first frame that draws it: `shadowUniforms.tShadow` is null until
  then (three.js binds an empty one), and `setShadows` throws the picture away to change its size.
