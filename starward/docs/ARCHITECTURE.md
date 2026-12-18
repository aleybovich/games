# Starward: architecture

This is the reference for everyone who adds to the game. `docs/PLAN.md` says what the game
is, how it measures up against the 1984 trading-and-combat classic that started the genre,
and what comes next; this file says how the code is laid out. If the code and this file
disagree, that is a bug: fix one of them in the same change.

Contents: 1 file map, 2 how it loads, 3 conventions and units, 4 the models, 5 the engine,
6 the game, 7 the UI, 8 tests, 9 offline, 10 running inside a frame, 11 adding a feature,
12 gotchas.

## 1. File map

```
starward/
  index.html               markup only: canvas, HUD, station screens, map, menu, the <script> tags
  css/base.css             tokens, type, buttons, panels
  css/flight.css           HUD, scanner, reticle, touch controls
  css/station.css          docked screens (market, outfitter, contracts, status)
  css/map.css              galaxy map
  css/menu.css             title, pause menu, settings, end screens
  js/main.js               entry module: builds everything, wires the UI, starts the loop
  js/pwa.js                install prompt and service worker registration (skipped when framed)
  js/model/                pure rules: no DOM, no three.js, unit-tested in Node
    rng.js                 seeded generators
    galaxy.js              galaxies, systems, names, governments, economies, events
    economy.js             the 16 goods, markets, contraband, best cargoes
    living.js              the living galaxy: powers, wars, blockades, piracy, market memory, standing, news
    equipment.js           lasers, upgrades, ship stats, ranks
    career.js              the save: new, load, revive, cargo, settings
    contracts.js           offers, deadlines, settling on dock
    flight-model.js        cruise, mass lock, heat, boost tank, shields, scanner
    balance.js             difficulty levels, enemy aim, pack sizes, shield recharge
    ships.js               every ship type as numbers (hull, shield, speed, guns, bounty)
    station-model.js       the port: contact, clear-to-enter, guidance beam, autodock path
    hud-layout.js          where everything on the flight screen goes, for a desktop and a phone either way up
    install.js             an iPhone's steps for adding the game to the Home Screen
  js/engine/               drawing: three.js only, no rules
    three.js               `export const THREE = globalThis.THREE`
    glsl.js                shared shader chunks (noise, fbm)
    gfx.js                 renderer, HDR chain (bloom, grade, FXAA), quality levels, resize
    textures.js            generated textures (glow sprites, hull panels)
    backdrop.js            star field, nebulae, dust
    planet.js              planets baked to cube maps, atmosphere, rings, moons
    sun.js                 photosphere and corona
    asteroids.js           rocks: displaced geometry, triplanar skin
    station.js             the three station kinds and their port
    ships.js               the ship toolkit (hull, wing, band, ...) and every ship design
    particles.js           one pooled point cloud for sparks, trails, debris
    fx.js                  lasers, explosions, the jump tunnel, shield flashes
  js/game/                 the running game: owns state, calls models and engine
    bus.js                 tiny event bus
    state.js               the one `game` object
    storage.js             localStorage, or memory when it is not usable
    world.js               builds a system (or deep space) from the galaxy data
    living.js              keeps the career's world on today's date; reports what the player did to it
    player.js              controls to motion, docking, guidance, heat, scooping
    npc.js                 traders, pirates, police, the Kryl: spawn and behaviour
    weapons.js             lasers, missiles, ECM, damage, kills, loot
    travel.js              jumps, cruise, launch, dock, the galactic drive
    audio.js               generated sound and music (Web Audio, no files)
    loop.js                fixed-rate step and the frame
  js/ui/                   DOM only
    dom.js messages.js     helpers, the message line
    hud.js                 flight HUD, scanner, tips
    station-ui.js          docked screens: market, shipyard, contracts, news, commander
    map-ui.js              galaxy map, with each power's space tinted and blockades ringed
    menu-ui.js             title, pause, settings
    input.js               keyboard, mouse, touch
  icons/ cover.jpg cover-640.jpg manifest.webmanifest sw.js
  tools/gen-precache.mjs   regenerates the offline file lists (section 9)
  tests/unit/              Node tests of the models and of the precache lists
  tests/e2e/               browser tests (Playwright) that play the game
  tests/harness/           the test page: serves the folder, stops the clock, steps the game
  docs/                    this file and PLAN.md
```

## 2. How it loads

`index.html` loads three.js r128 and its post-processing passes as classic scripts from
the two CDNs the games hub already caches, then `js/main.js` as a module. Modules reach
three.js through `js/engine/three.js`, never through the global directly, so a test or a
future bundler has one place to swap it.

Dependencies point one way: `model` imports nothing but other models; `engine` imports
three.js and models; `game` imports all three; `ui` imports `game` and `model`; `main.js`
ties them together. A model that needs the DOM, or an engine file that decides a rule,
is in the wrong folder.

There is no build step and no package to install. What is in the folder is what ships.

## 3. Conventions and units

- Distances in metres, speeds in m/s, time in seconds, angles in radians. One game day
  passes per jump light-year; contracts and events count in days.
- The ship flies along its own −z; the station port opens along the station's +z.
- Money is credits, whole numbers. Cargo is tonnes, whole numbers.
- Everything random that the player can revisit (galaxies, markets, events, contract
  offers, rock shapes) comes from a seeded generator in `rng.js`. `Math.random()` is for
  things nobody can come back to: sparks, a pirate's jink.
- Colours passed to three.js are linear working values; the grade pass does the tone map.
- Saved under `starward.save.v1` and `starward.settings.v1`. Change the shape of a save
  only with a migration in `reviveCareer`; a published build has saves in the wild.
- Names are our own. No ship, place, rank or term is borrowed from another game.

## 4. The models

Pure functions and tables. They take numbers and plain objects and return the same, so
every rule in the game can be tested without a browser.

- **galaxy.js**: `genGalaxy(index)` gives 300 systems (position, government, economy,
  tech level, star, planet type, station kind, belt). `eventAt(galaxy, system, day)` rolls the
  news that moves prices (famine, boom, blockade, ...). `dangerOf(system)` is how lawless.
- **economy.js**: `marketFor(galaxy, system, day, opts)` prices and stock for the 16
  goods. `opts` is what the living galaxy knows about the place (`event`, `moved`,
  `terms`; see living.js) and defaults to a galaxy where nothing has happened. A price
  moves with every tonne, so a deal is priced with `quote(…, tonnes, 'buy' | 'sell')` and
  `affordable(…, credits, limit)`, never `price × tonnes`. `routeMargin` and `bestCargoes`
  drive the map's trade hints; `isContraband`.
- **living.js**: the galaxy that answers back. `factionsOf(galaxy)` are its five powers
  (fixed by the galaxy: name, colour, capital, how warlike, how well policed). The rest
  is one plain object, the `world`, which lives in the save as `career.world`:
  who holds each system, wars and truces, blockades, pirate "heat" per system, what the
  player has sold and bought where, their standing with each power, and the last forty
  news items. `newWorld(galaxy, day)` starts one with 45 days of history already lived;
  `advanceWorld(world, galaxy, day)` lives the days up to `day`, one deterministic tick
  per day (seeded by galaxy and day, so the same days always tell the same story).
  Readers: `ownerOf`, `siegeAt`, `conditionAt` (a blockade, or the system's own event
  unless the player ended it), `piracyAt`, `piracyTrend`, `standing`, `marketTerms` (the
  `opts` for `marketFor`), `newsFor`. Writers, each called once when the player does the
  thing, each returning outcomes to announce and pay: `recordTrade`, `recordKill`,
  `recordSmuggling`, `recordContract`. All tuning (how often wars start, how far a kill
  quiets a lane, how fast a market forgets) is constants at the top of each section.
- **equipment.js**: `LASERS`, `UPGRADES`, `shipStats(upgrades)`, `RANKS`.
- **career.js**: `newCareer()`, `reviveCareer(text)` (validates and migrates; a save
  without a `world`, or with one from another galaxy, is given a new one),
  `loadCareer/saveCareer(storage)`, cargo helpers, `ejectCareer` (the escape pod),
  `DEFAULT_SETTINGS`.
- **contracts.js**: `genOffers(system, day, career)`, `settleOnDock`, `expiredContracts`.
- **flight-model.js**: `cruiseSpeed`, `massLockReason`, `cabinHeat`, `boostTank`,
  `absorb(shield, hull, amount)`, `scannerBlip`.
- **balance.js**: `DIFFICULTIES` (relaxed, standard, veteran: how hard hits land, how
  well enemies aim, how big packs are), `aimError`, `shieldRegen`, `threatLevel(career)`,
  `pirateCount`, `heavyChance`. Tune combat here, nowhere else.
- **ships.js**: the stat block of every type. Looks live in `engine/ships.js`, keyed by
  the same ids.
- **station-model.js**: all of docking as geometry in the station's local frame.
  `stationContact` says dock, bump or nothing; `clearToEnter` is the HUD's promise and
  must never be true where `stationContact` would bump; `portGuidance` is the beam that
  centres a ship on final approach and holds its speed; `autoDockGoal` is the autopilot.

## 5. The engine

`gfx.js` owns the renderer and the chain: scene → bloom (high quality only) → grade
(exposure, filmic tone map) → FXAA (high only). Quality `high` or `low` also sets pixel
ratio, rock detail and star counts; every engine file reads it from `gfx`.

Planets are painted by a shader once into a cube map when a system is built, then drawn
as a lit sphere with an atmosphere shell, so a planet costs one texture lookup per pixel
in flight. Rocks are icospheres pushed around by lumps, craters and cuts, skinned with a
tiling texture projected from three sides. The sun's corona is turned to the camera in
its vertex shader.

Ships are built from a small toolkit in `engine/ships.js`: `hull(stations)` lofts a
fuselage through cross-sections, `wing(sections)` an aerofoil, `band` paints a stripe or
armour belt over a hull, `mirror` copies a part across the centre line, and `addGun`,
`addEngine`, `addIntake`, `addStrip`, `addLight` dress it. A new ship is a function that
returns a group; register it under its id and give it a stat block in `model/ships.js`.

## 6. The game

`state.js` exports the single `game` object: everything that is true right now and is
not saved. The mode (`title`, `flight`, `docked`, `dead`), the current system, the
player's motion, the NPC list, flags like `cruise`, `guided`, `paused`. The saved career
hangs off it as `game.S`. Modules read and write `game` directly; news that others care
about goes over `bus.js` (`docked`, `launched`, `dead`, `tunnel`, `msg`, `banner`,
`flash`, `hud`, `view`, `quality`, `openMap`), so the HUD, the audio and the screens can
listen without the sender knowing them.

`loop.js` runs one simulation step per frame with the frame's own `dt`, clamped to 50 ms
so a hitch cannot tunnel a ship through a station. A step is: `updatePlayer` → every
NPC → bolts and missiles → effects and particles → the world (orbits, beacons, dust,
the sun's flare), then one draw. The career is saved on dock, on launch and on arrival
from a jump (`travel.js: save()`), and when the menu returns to the title.

`game/living.js` is the only door between the running game and the living galaxy.
`worldNow()` returns `S.world` brought up to `S.day` (and replaced after a galactic
jump). `refreshSystem()` copies what the flight code asks every frame onto `game.world`:
`event`, `holder`, `siege`, `wardensHostile`, `navyHostile`. `traded`, `killed`,
`smuggled` and `contractDone` tell the model what the player did, pay any bonus and post
the message. Nothing else calls the `record…` functions. In a blockaded system
`travel.js` spawns the besieger's warships (role `navy`, carrying `ship.faction`); they
and the wardens fight each other, and they turn on a player their power distrusts.

`main.js` also publishes `globalThis.Starward` with the game object and `step(dt)`,
`stopLoop()`, `renderOnce()` and a few builders. That is the test hook; the game itself
does not use it.

## 7. The UI

Plain DOM over the canvas. `hud.js` redraws from `game` every frame and touches the DOM
only when a value changed. `station-ui.js` and `map-ui.js` rebuild their panels on open
and on the events that change them. `input.js` turns keyboard, mouse and touch into
`game.input`, which `player.js` reads, and calls the commands (jump, cruise, dock, fire a
missile); nothing else looks at raw input.

Where things are on the flight screen is decided in one place, `model/hud-layout.js:
flightLayout({ W, H, safe, touch, mirror, topbarW })`: status bars, scanner, messages,
tips, the context buttons and, on a phone, every thumb control. `hud.js: refreshLayout()`
runs it on every resize and applies it: the canvas HUD draws from it and the DOM controls
are placed from it, so the two cannot drift apart. Three shapes: a desktop (scanner at the
bottom centre with compass, missile rack and gauges); a phone on its side (scanner between
the thumbs, context buttons in a block under the top-right buttons); a phone upright
(scanner at the top beside the status bars, context buttons in rows above the thumbs).
`layoutBoxes` and `boxesOverlap` let the unit test check a dozen screen sizes for
overlaps. To move anything on the flight screen, change the model and its test, never a
CSS position.

On a phone the stick is the whole view (`#stickZone`): a thumb put down anywhere that is
not a button gets the stick under it, either hand; nothing is drawn while no thumb is down
(the layout keeps the corner where that thumb rests clear of the HUD). Fire, Burn (its fill is the afterburner tank), Msl (with the
count) and Tgt sit on an arc beside the throttle bar; the "Fire buttons" setting
(`settings.fireSide`, left by default: steer with the right thumb) mirrors the lot. `gfx.js: baseFov()` widens the view on a tall
screen so the sideways field of view stays playable. The station is always marked on the
scanner (a green diamond, held at the rim with its distance when out of range).

A thumb shoves the stick all the way and overshoots, so thumbs get aim help
(`flight-model.js: steerAssist`, applied in `player.js: helpTarget`): while the stick or the
Fire button is held and the hostile target is within `HELP_CONE` of the nose, a push toward it
is held to what stops the nose on it (`HELP_SETTLE` per radian still to go), a stick at rest
gets a gentle pull, and sideways stick is damped near it. A push away is never changed. On a
phone the guns also bend onto the lead point from further off the nose (`weapons.js:
AIM_ASSIST`, 0.42 rad against 0.1 for a mouse). A broken ring round the crosshair shows the
help has hold; `settings.aimHelp` turns it off. Tune it with a simulated thumb that only
knows what the screen shows, jams the stick (full at 12 degrees off), reacts a third of a
second late and meets the packs the game sends: with guns alone it won 3 of 10 fights against
one Jackal and none against two or more before this, and all of them after, with the guns on
target about 30 to 55 per cent of the time.
The target that is out of the view, behind or off to a side, gets an arrow at the edge.

Flight buttons (`input.js: press`) act when a finger lifts off them, not on the click
that follows: Chromium swallows the click of a tap made just after a flick of the stick.

The mouse moves a crosshair; the guns fire at the crosshair and the ship turns to put
its nose on it (`weapons.js: playerAim`, `player.js: aimOffset`, and the arithmetic in
`flight-model.js: mouseSteer, moveCrosshair`). In flight the game captures the mouse
(pointer lock): the crosshair is then a direction held in space, kept in the ship's frame
as `player.aim`, so it stays on what it was put on while the ship swings round. A click
on the view, or any click or key that starts or resumes a flight, captures; the map, the
menu, docking and death release; Esc releases (the browser's rule) and so opens the menu.
Where capture is refused, the free pointer is the crosshair instead, fixed on the screen.
No `alert`, `confirm` or `prompt` anywhere: a destructive button
asks by changing its own label and needing a second press.

## 8. Tests

```
npm run test:unit     models and the offline lists, Node only
npm run test:e2e      plays the game in Chromium (needs a global Playwright)
```

The e2e harness serves the folder at a fake origin, stops the real-time loop and drives
`Starward.step(dt)`, so a test runs the same simulation at any machine speed. The files:
`boot` (title, new career, save and restore), `mouse` (the crosshair, captured and free), `trade` (buy, fly, sell), `combat` (kills,
bounty, death, difficulty), `docking` (straight, off-centre, fast, crooked, the ring),
`systems` (missiles, ECM, mining, fuel scooping, escape pod, outfitting, contracts, the
galactic drive), `living` (markets that remember, the news screen, the map's territories,
a blockade, hostile powers, relief, old saves) and `touch` (real touches on an iPhone 16 upright, on its side and inside
the Claude app's viewer, and an older short phone: nothing overlaps, any thumb steers, every screen fits). The whole e2e run
takes a couple of minutes; run one file while working on its area.

A rule change comes with a unit test. A change to something the player does comes with
an e2e test that does it.

## 9. Offline

`sw.js` precaches a generated list (`CORE`) under a generated `VERSION`. The hub's
`../sw.js` holds the same list in a marked region so the games page can cache the game
before it is first opened. After adding, removing or changing any file the game loads:

```
node tools/gen-precache.mjs          regenerate both
node tools/gen-precache.mjs --check  fail if they are stale (the unit tests run this)
```

The unit test also walks the import graph from `main.js` and fails if a module is
missing from the list.

An iPhone has no install prompt a page can raise, so on one the title screen's button reads
"Add to Home Screen" and shows where that browser keeps it (`model/install.js:
iosInstallSteps`, wired in `pwa.js`). It stays hidden once installed and inside a frame.

## 10. Running inside a frame

The game is also published as a preview page that runs inside a sandboxed frame. There,
storage can throw, service workers are refused, and dialogs do nothing. So: all storage
goes through `game/storage.js`; `pwa.js` does nothing when `window.top !== window.self`;
the link back to the games page is hidden. Publish `index.html`, `css/`, `js/`, `icons/`
and `manifest.webmanifest`; not `sw.js`, the covers, tests, tools or docs.

## 11. Adding a feature

1. Put the rule in a model, with a unit test.
2. Draw it in the engine, if it has a look.
3. Wire it in `game/`, announce it on the bus if others care.
4. Show it in `ui/`, with its own CSS in the matching file.
5. Add an e2e test that does it the way a player would.
6. Run `node tools/gen-precache.mjs`, then both test suites.
7. Update this file and the plan.

## 12. Gotchas

- three.js r128: cube render targets need `format: THREE.RGBAFormat`; lights are not
  physically scaled; `onBeforeCompile` chunks are r128's names.
- Bloom's threshold is 0.92 in linear light. Keep big surfaces (a sun's disc, a planet's
  day side) under it or they bloom into a white blob.
- Anything shown after a `setTimeout` (the end screen appears two seconds after death)
  needs `waitForFunction` in tests, not a fixed number of steps.
- The game's pads use pointer events; tests must send real touches (CDP), not synthetic
  `TouchEvent`s. To lift one finger of several, send `touchEnd` naming that finger: the others
  stay down (see `fingers()` in `tests/e2e/touch.test.js`).
- While the mouse is captured, clicks go to the view, not to HUD buttons: every HUD button has a key.
- A test browser's captured-mouse movements are garbage: tests push `game.input.dx/dy` instead.
- A save is written at launch, so Continue resumes in flight outside the station, not
  docked.
- The living galaxy must stay deterministic: its tick draws only from its own seeded
  generator, never `Math.random()`. Stored news can be dated day 0 or earlier (the
  warm-up history), so show ages ("3 days ago"), not day numbers.
- `game.market` is a snapshot. After anything that changes a market (a trade, relief, a
  change of standing) rebuild it with `marketFor(…, termsOf(sys))`; do not edit it.
