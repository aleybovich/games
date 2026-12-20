# Fjord Floatplane: from simulator to game

Work plan for turning the flight sim into a game with stakes, a world that pushes back,
and progress that carries over. This file is the brief every contributor works from.
`docs/ARCHITECTURE.md` (written in phase 0) is the definitive API reference.

## 1. What we are building

### 1.1 Wind and water reading
- Menu setting **Wind: Off / Easy / Real** (persisted).
  - **Off**: exactly today's behaviour. Still air.
  - **Easy**: light and steady. Roughly 0–8 kt, gentle gusts, slow shifts, mild terrain effects.
  - **Real**: the *wider, realistic range*, not "always strong". Any flight can be dead calm
    (glassy water), a moderate breeze, or a gusty 20–25 kt day with real shear behind ridges.
    Conditions are rolled per flight and drift over time.
- Menu setting **Waves: Easy / Real** (persisted), separate from the wind, so a beginner
  can train on a sea that never changes and switch each on in turn.
  - **Easy** (the default): exactly today's swell, constant, whatever the wind.
  - **Real**: the sea follows the wind (calm: low and glassy; strong: clearly rougher but
    landable; smooth changes). With the wind off it rolls a sea of the day per flight,
    from flat calm to a moderate swell.
- The general rule: nothing that makes flying harder is hardcoded. Every such thing is
  driven by a menu option, and its Off is truly off.
- Wind field: base wind + gusts + terrain effects (shelter in the lee of high ground,
  downdraft on the lee side of ridges, lift on the windward side).
- Flight physics use air-relative velocity: crosswind drift, groundspeed vs airspeed,
  longer or shorter take-off runs, weathervaning and drift while taxiing and docking.
- Sea state follows the wind: swell height, whitecaps, wind streaks, calm patches in the lee.
  The pilot can read wind direction and strength from the water.
- **Glassy water**: in a dead calm the surface is a mirror and height is hard to judge.
- Aids: a windsock beside the start and one on every cabin dock near the aircraft (built; the
  docks' are put up by the work mode through `wind.addWindsock`), smoke drift, a HUD wind readout (always on in Easy, coarse or
  delayed in Real so reading the water matters).

### 1.2 Work mode: pick a job, fly it, get paid
The menu tab is **Work**; the code name stays `career` (feature, service, store key). The first design
(`docs/career-design.md`: clock, expiring jobs, fuel prices, upkeep, plan screen, reputation, settlements)
was superseded by this page: it was more than the game needs. That file is kept as history only.

**Decided** (by the owner):
1. **Simple.** Choose a job, go do the job, get paid. Money buys upgrades or a different plane.
2. **One continuous journey** from dock to dock until the player leaves. Save anywhere; Continue
   work puts you back where you were.
3. **Paid per job, never by time**, and never penalized for being slow. There is no clock: jobs wait.
4. **A crash costs money for repairs and never ends the game.** The job is lost; money never goes below zero.
5. **Rewind after a crash is available**; the job flown with a rewind just earns no landing tip.
6. **Difficulty and optional rules are menu options, and few.** One exists: **Work: Easy / Normal**
   (Easy, the default: pay ×1.3, repairs half price). Fuel follows the existing **Fuel & weight** setting.

**The loop.** Every dock (the home dock and every cabin) has a board with 3 jobs: a destination, what
to carry, the pay. Take one (one job at a time), fly it, taxi up to the destination's berth, press
UNLOAD. A pay slip shows for a few seconds; the board of the new dock is there already. Jobs are
supply runs (60 kg up to what the aircraft carries) or passengers (1 up to its seats); the load weighs
what it says, so a heavy job wants more water. Hand a job back at any time, at no cost but the streak.

**Pay.** Supplies: $50 + $15 per km per 100 kg. Passengers: $50 + $14 per km per seat. A typical
first job (200 kg, 4 km) pays about $170, a full Beaver over 6 km about $410 (numbers from the balance pass
below; the first journey starts with $300). On top:
- **Landing tip**: +20 % for an A landing at the destination, +10 % for a B.
- **Streak**: +5 % per job delivered in a row without a crash or a hand-back, up to +25 %.
- **Special jobs** (about one card in seven, marked): a doctor, a wedding cake, medicine. Half as much again (× 1.5).
- **New place**: +$50 the first time a job takes you to a dock you had not visited.
- **Long hauls**: cabins you have discovered up to 25 km away turn up as destinations beside the near ones.
- **Weather and wind** (row WG): a card drawn in rough conditions says why in one short reason and pays more:
  gusty at the destination +15 %, strong wind there or a crosswind at its dock +10 %, fog +20 %, haze +10 %,
  back after dark or a night flight +20 %, twilight +10 %, weather turning +10 %; together at most +30 %. Decided
  when the board is drawn and kept with the card, so a reload changes nothing. Clear weather by day in a light wind
  pays nothing extra: with the default settings the game pays as before.

**Costs.** Fuel is automatic: the tank is filled whenever the aircraft comes to rest at a berth, and
the fuel put in ($2 per kg, some $10 to $30 a job) is one line on the next pay slip. At Fuel & weight Off
there is no fuel line. A crash: the job is lost and the repair costs $300 (Easy $150, never more than
the money in hand); the aircraft is back at the last dock, fuelled. Stuck away from a dock: a tow to
the last dock for $50. Nothing else costs money: no upkeep, no fees, no time. **Money never goes below zero**: a
repair, a tow or the fuel line on a slip charges what there is, down to $0, and the slip, the tow button and the
toast show what was charged; the plane is fixed, towed and fuelled all the same (no debt, no game over, no lockout).
Only purchases need the money in hand.

**The hangar** (Work tab, Board | Hangar). Bought at any dock, fitted at once, kept for good:

| Item | Price | What it does (measured in the flight model, `tools/measure-fit.mjs`) |
|---|---|---|
| Dispatch radio | $1,200 | 5 jobs on every board instead of 3 |
| Cargo pod | $1,500 | carries 150 kg more: bigger loads, bigger pay |
| Speed fairings | $2,000 | cruises about 5 kt faster |
| Three-blade propeller | $2,500 | take-off run 15 % shorter, 5 kt faster |
| STOL kit | $3,500 | lifts off 5 kt slower: take-off run 17 % shorter, gentler landings |
| **Sea Eagle** (second aircraft; the Otter until piece 52) | $10,000 (owner: "change price of new plane from 15k to 10k"; was $15,000) | 800 kg or 8 seats, about 13 kt faster; heavy: fully loaded it needs a third more water (640 m against 480 m) |

**Paint**: Ocean blue, Forest green, Bush yellow, Midnight, $300 each beside the original red and white; for
looks only, worn by whichever aircraft is flown, changed for nothing among those owned.

Upgrades stay fitted on both aircraft. Changing between owned aircraft is free, at a dock, with no job
aboard. The lessons always fly the standard Beaver and never touch the money.

**On screen.** In flight: the money and one line for the job (where, how far, which way), the
destination on the nav map. The board: a card per job with the place, distance and direction, the
load and the pay. The pay slip: pay, tip, streak, fuel, total. No other numbers.

**Balance** (piece 10). Targets on Normal: the dispatch radio ($1,200) after about 4 to 6 jobs, the Sea Eagle
($10,000) after 17 to 28; Easy clearly faster; skill jobs, specials and weather bonuses worth taking but never most
of the money; a repair stings (about half a job's pay or more) and never ruins (money never goes below zero).
Measured by playing journeys with the game's own boards, pay, slips and hangar on the real coast
(`node tools/measure-economy.mjs`; `tests/unit/career-balance.test.js` checks the targets on a made-up coast with
the same cabin density). The pilot lands A / B / C at 30 / 40 / 30 %, crashes on 8 % of the jobs (half rewound, half
repaired), is towed on 2 %, flies with Fuel & weight Real; "typical" takes the best-paying card every other time
and any card otherwise. Jobs delivered (medians of 60 journeys), radio / Sea Eagle straight after the radio / Sea Eagle after
every upgrade:

| Card taken | Normal before | Normal after | Easy before | Easy after |
|---|---|---|---|---|
| any | 2 / 28 / 39 | 4 / 42 / 56 | 2 / 23 / 32 | 3 / 33 / 45 |
| typical | 2 / 21 / 29 | **3 / 31 / 41** | 2 / 18 / 24 | 3 / 25 / 34 |
| always the best pay | 2 / 18 / 24 | 3 / 26 / 34 | 1 / 14 / 19 | 2 / 21 / 27 |

Before, the radio came after two jobs and the specials (double pay, taken whenever offered) brought in 30 to 40 %
of the money. Changed in `js/features/career/config.js` only: base pay $80 to $50, $20 to $15 per km per 100 kg,
$18 to $14 per km per seat, specials × 2 to × 1.5, a new place $100 to $50, starting money $500 to $300 (a cushion for a
first repair; with $100 the radio came after 4 jobs, with $300 after 3, and the Sea Eagle is no sooner). After
(typical, Normal): about $550 a job, the Sea Eagle after some 3 hours of flying; skill jobs 13 %, specials 22 %, tips 8 %,
the streak 14 % of the money; fuel 2 % and repairs and tows 2 % of it; a repair ($300) is about half a job's pay.
With Wind Real, Weather Changing and a day cycle about two cards in three carry a weather or wind bonus, +18 % on
average, 8 % of the money: the Sea Eagle after 29 jobs instead of 31. Prices, tips, the streak, repairs and tows are
unchanged. If it feels grindy, raise the base pay to $60 first.

**Persistence.** Store key `career`: the cabins found, and one journey (money, the job, the fuel,
where the aircraft is, the hangar, jobs done, the streak, the last slip). Saved at every berth,
purchase and delivery and every 10 s of flight. Boards are seeded from (journey seed, dock, jobs
done), so a reload or a rewind never rerolls them and every delivery brings new ones. The conditions each
card was drawn in are kept with the journey for the round, so its weather bonus stays too.

**Technical shape.** `js/features/career/` (ARCHITECTURE 4.18): pure models (`job`, `board`, `pay`,
`work`, `hangar`, `menu`), views (board, hangar, HUD line, map layer), thin wiring, one long-running
`career` task. The aircraft is changed only through the `aircraft` service: `fit(spec)` sets the
airframe (masses, limits, `powerScale`, `liftScale`, `dragScale`); every reset restores the standard
airframe, for which all hooks multiply by exactly 1, so the other modes fly as before.

**Coast Air, the company** (PLAN row 55, ARCHITECTURE 4.18.4). Once the Sea Eagle is in the hangar the money
needs somewhere to go: the player hires pilots. A hire buys a pilot and a Beaver for $12,000, then $18,000, then
$25,000 (three pilots at most), at any dock, from the Company view of the Work tab (Jobs | Hangar | Company). Each
pilot flies back and forth between two docks the player has found (home included), chosen when hired and changed
for free later (the run under way is dropped unpaid). A run pays $320 + $18 a km (times the level's pay factor) and
takes 90 s at the dock, 110 s out, the distance at 95 kt and 180 s in, so a pilot earns about the same on any route:
some $3,100 an hour of play on Normal, about 27 % of what the player earns in the Sea Eagle with every upgrade; three
pilots make about 80 % of the player. No wages, no upkeep, no crashes, no job taken from the boards. **Time**: the
company works only on played time, the simulation's own clock in work mode while flying: nothing while the game is
closed, paused, in a menu, on a crash screen or in the dock cinematic; Turbo speeds it up like everything else, with
no cap. A rewind takes nothing back: the company is not part of rewind state and its clock only moves forward. Each
delivery is a note ("Coast Air: Erik delivered to Fossli Landing +$420") and money with the reason `company`; the
company is saved with the journey. **In the world**: near the player (within 4.5 km) a company aircraft is shown
through the traffic feature as a kept aircraft in the player's paint and registration family (C-GFLA, C-GFLB, ...),
moored at the dock, taking off, flying the route and landing; with Air traffic Off nothing is shown and the company
earns the same. The nav map marks the pilots by name. The goal line offers the next pilot once it is the cheapest
thing left to buy (after the Sea Eagle), and the logbook has a Coast Air total.

**Build list** (replaces the former W1 to W18):

| # | Step | Status |
|---|---|---|
| WA | Cabins with names and discovery (the former W1) | on main |
| WB | The loop: boards, jobs, UNLOAD, pay slip, tip, streak, specials, new places, long hauls, automatic fuel, repair, tow, Work Easy / Normal | on main |
| WC | Hangar: five upgrades through `aircraft.fit` | on main |
| WD | Second aircraft: the Otter (replaced by the Sea Eagle in piece 52) | on main |
| WE | Own look for the Otter (the model drawn 16 % wider and 30 % longer) and a paint choice (four schemes, $300 each), through `sim.aircraft.setLook` | on main |
| WF | Skill jobs that reuse the missions' scoring through a service, never an import. About one card in four (never the first card or a special) carries an icon and a tag. **Scenic tour**: sightseers are flown past 2 or 3 sights on the way; the tip is the scenic flight's comfort score. **Rescue**: land near somebody adrift on the way, taxi up and stop; then fly them to the dock; the tip is the landing beside them. **Short lake**: a delivery to a small lake with no dock; stop at its yellow buoy and UNLOAD; the tip is the landing on the lake. These jobs pay 1.25 times as much, by the whole route. Their tip (up to 30 % of the pay) replaces the landing tip. No new menus: the same board, goal line, map target, pay slip, streak and Work Easy / Normal. The `missions` service (ARCHITECTURE 4.15) does the planning and scoring, and ARCHITECTURE 4.18 describes the jobs | built |
| WG | Weather and wind bonuses on the card ("gusty at the destination: +15 %"). When a board is drawn each card's conditions are looked at once through the `wind` and `atmosphere` services: the wind at the destination's berth (gusts, a strong wind, the crosswind across its dock; a berth in the lee gets none), fog or haze, the light at the estimated arrival, a change of weather. One short reason on the card's second line, the pay shown with it, and a line of its own on the slip ("Fog, gusty +30 %"). Capped at +30 %; nothing in clear weather by day in a light wind. Kept with the journey, so a reload or a rewind shows the same bonus; works with skill jobs, specials, the streak and Work Easy / Normal (a share of the card's own pay). No new menus (ARCHITECTURE 4.18.2) | built |
| WH | A goal line in the Work tab ("Next: the Sea Eagle · $6,200 to go": the cheapest thing not owned yet) and work totals in the logbook (jobs, money earned, cabins found) | on main |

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
- Both are selectable in the menu and usable as **job modifiers** ("medevac in fog").
- Built (ARCHITECTURE 4.19): settings **Time of day** Morning / Midday / Golden / Dusk / Night / Cycle,
  **Day length** 30 min / 1 h / 3 h (with Cycle) and **Weather** Clear / Haze / Overcast / Fog / Changing.
  The defaults, Midday and Clear, are the original picture. Night is moonlit: dark but flyable. Missions
  fix a look with `atmosphere.override`; the work mode's cards pay more in fog, at dusk and at night (1.2, row WG).

### 1.5 One game: special jobs, events and character
There is one continuous game, the work game of 1.2. The separate missions the game once had (free flight, scenic
flight, search and rescue, dead stick, short lake, spot landing, first solo) are gone; what was good in them is
part of the work game. Landing school and the ridge run stay as lessons.
- **Special jobs** on a dock's board: a **scenic tour** (sightseers scored on smoothness: g, bank, sink rate, not
  speed), a **supply run** (an urgent load to an outpost pier with no cabin) and a **water bomber** job (a fire on
  land: scoop, drop, paid when it is out).
- **Distress calls**, now and then. Heard in flight, a call is a voluntary, unpaid detour beside the job aboard
  (a radio card: TAKE or PASS; a red second marker). Waiting at a dock, it is a paid rescue job. The survivors are
  modelled people in life jackets, adrift in a skiff or waiting on a dock; they come aboard by themselves and get
  out at a dock. The pilot always has a marker.
- **Engine events**: a rough engine (less power; it clears at idle on the water) and a fuel leak. A leak is mended
  by a mechanic, at any dock or, for more, on open water, where he comes out in a motor launch.
- How often calls and events come is one menu setting, **Events: Off / Rare / Normal** (rule 11); Rare is the
  default: not too often, not on every ride.
- **Landing grade** for every landing, shown on touchdown and stored in the logbook.
- **Living world**: whales, fishing boats and ferries with wakes, birds. Collisions matter.

### 1.6 Training aids
- **Rewind after a crash**: the crash screen offers "Rewind 30 s". The flight goes back to
  where it was 30 seconds before the crash (or as far back as the flight goes), mission and
  all, so a failed landing can be flown again straight away and as often as wanted.
- **Crash debrief**: the crash screen says why it crashed, in one heading and a few lines with the
  measured values, what is safe and a correction ("Why: too fast and steep on final", "Sink 1,150 ft/min at
  84 kt, nose 1° up — keep it under 300"): sink, attitude, bank, speed, flaps, power, a stall, a dive, rising
  ground, shallows, boats. Beside it the full picture: the aircraft's figures at impact (airspeed, sink, nose,
  bank, flaps, power, drift, wind, height before) each against its target for the situation and the mass,
  marked ok / marginal / bad; what happened in the last seconds in three or four moments; and how to do it next
  time, a short recipe for the situation filled with this flight's numbers ("Rewind 30 s and try: ..."). On a
  phone the buttons stay in view and the debrief scrolls beside them. Crash, understand why, rewind, try again.
  Always on.
- **Landing school**: two lessons on one circuit from the water. *Watch*: the instructor takes off, climbs to
  800 ft, flies crosswind, downwind, base and final and lands, with the player's own controls, saying each step
  in one short line ("Abeam the landing spot: power back, flaps 15"); touching any control takes over.
  *Fly it*: the player flies the same circuit, the instructor says what comes next and corrects gently, the most
  important first ("A bit fast: ease the throttle back"). The circuit is on the map, buoys and gates in the
  water; the landing is graded at the end; it lands into the wind. School tips Many / Few.

### 1.7 Flight model realism
The aircraft flies like a Beaver-class floatplane, not a clean landplane. Floats, struts and a
radial engine make it draggy (parasite drag coefficient 0.055), and at idle the propeller
windmills and brakes instead of pushing (the small idle push stays only at taxi speeds, so taxiing
and docking feel the same); with the engine dead it windmills just the same. Targets at 1,900 kg in
still air, measured by `tools/measure-idle-energy.mjs`: best glide about 8.7:1 at 64 to 68 kt clean,
idle or engine dead; at idle in level flight 100 to 60 kt in about 17 s clean (12 s with full flaps),
so cutting the power really slows it down; about 117 kt level at full power; about 1,100 ft/min climb
at 70 kt. No ground effect (a high wing on floats). The aircraft is speed-stable: with the stick
centred it settles at its trimmed speed, about 90 kt clean at take-off trim. An elevator trim moves that
speed from about 61 kt (stall + 5 kt) to about 110 kt; the Trim setting is Auto (a pitch input held steady
for a couple of seconds is trimmed off, so the pilot can let go and keep the speed) or Manual (trim
buttons and keys). It goes back to take-off trim at every task start; a rewind restores it with the flight.

### 1.8 Time and saving
(Owner's requests, December.)
- **Turbo**: holding the TURBO button (or the T key) down lets time pass faster while coasting somewhere, 2× at once,
  4× after a second held, 8× after two and a half; letting go is 1× at once ("turbo only runs while i keep turbo
  button pushed. Turbo stops once i release the button"). The aircraft flies at its real speed, physics step for step
  as at 1×, and the world (wind, clock, wildlife, missions, water, clouds, particles, the chase camera) keeps pace:
  "speeding up time itself", the aircraft keeps its place and size on screen while the world goes by faster (owner's
  report: it used to surge ahead, shrink and come back, because the camera eased on real time). It drops back to 1× by itself whenever
  attention is needed (low, terrain ahead, near the target, stall, low fuel, engine failure, a crash, the water, the
  menu, a message or an action) with a short note why, even while held: let go and press again. Setting Turbo On / Off.
- **Pick up where you left off**: reopening the game opens the Work tab, whose Start button continues the journey
  where it stands, and keeps the camera and the map; a lesson starts again from its beginning.
  Settings has Reset settings… and Reset saved data…, each with a question first.
- **Ring feedback** in the ridge run: a quick translucent green ✓ and a chime through a ring, a red ✗ and a low buzz
  for a ring missed or skipped (`sim.ui.flash`, for any mission to use).
- **Water bomber, only water on the fire counts**: the drop falls with the aircraft's speed over the ground, slows
  in the air and drifts with the wind; it is scored where it lands, by how much of the fire its wet patch (110 m by
  60 m) covers. A drop that lands short, long or to the side leaves the fire as it was and says so ("Missed: short
  by 120 m"); a glancing one weakens it. "Release now!" shows only when a release would put the fire out.

Status: done, awaiting merge (pieces 22 to 24). Turbo is hold to run (owner's follow-up). Merged with the current
feature branch (landing school, sharp on phones, work goals, dock windsocks and paint; then piece 21, the wooden docks,
the target's line of sight and the yellow target colour); the full suite passes on the merge (642 unit, 328 browser),
golden run unchanged, a phone screenshot with TURBO held (amber, on dark glass) and the yellow target marker looked at.
Search and rescue counts the take-off the core announces (`plane.flying`), which also covers a float leaving a wave.
Turbo follow-up (owner's report "the plane speeds up, gets smaller and comes back"): the chase camera, particles,
clouds, ripples, propeller and shader clock now move per simulation frame, so Turbo speeds up the whole picture and the
aircraft keeps its place and size on screen at every rate (frame-by-frame test and a looked-at frame sequence, 4.21).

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

11. **Difficulty is always an option.** Nothing that makes flying harder is hardcoded.
    Wind, waves, weather, fuel and weight, engine failures, traffic: each is a menu setting
    with levels (Off / Easy / Real where a range makes sense), Off is truly off, and the
    defaults are gentle. A beginner can train with everything off and switch each one on
    separately. "Real" means the full realistic range, calm days included, not "always hard".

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
  (physics and shader agree) and water shading. `sim.env.shelterRule`: the constants of the wind
  shelter rule (lee of land), the same in the water shader and in `sim.world.shelterAt()`.
- `sim.env.sky`: `sunDir`, `sunColor`, `sunLightColor`, `sunLightIntensity`, `zenithColor`,
  `midColor`, `horizonColor`, `sunHazeColor`, `horizonGlow`, `cloudCover`, `cloudLitColor`,
  `cloudShadeColor`, `ambient`, `ambientSkyColor`, `ambientGroundColor`, `daylight` 0..1.
  Colours are linear `{ r, g, b }`.
- `sim.env.fog`: `{ density, heightFalloff, color }`.
- `sim.aircraft`: `{ emptyMassKg, payloadKg, fuelKg, fuelCapacityKg, engine: { running, powerScale }, liftScale, dragScale }`
  plus `totalMassKg()` and `thrustScale()`.
  Physics uses total mass, scales thrust by `engine.running ? powerScale : 0`, the wing's lift by
  `liftScale` and the airframe's drag by `dragScale` (both 1 for the standard aircraft).

All of these are wired into the core: `wind`, `sea`, `sky`, `fog` and `sim.aircraft`. The
renderer copies `sea`, `sky` and `fog` into its uniforms and lights once per frame; the wind
shelter rule the water shader draws is `sim.env.shelterRule` / `sim.world.shelterAt()`.

### 4.2 Events
`sim.on(name, fn)` returns an unsubscribe function; `sim.off`, `sim.emit`. Payloads are in
`docs/ARCHITECTURE.md` section 5.
Core emits: `frame(dt)`, `physics(dt)`, `render(dt)`, `task:start`, `task:end`,
`task:complete`, `task:fail`, `result:show`, `takeoff(info)`, `touchdown(info)`, `crash(info)`, `reset(info)`, `rewind(info)`,
`chunk:add(rec)`, `chunk:remove(rec)`, `menu:open`, `menu:close`, `tasks:changed`, `pilot:input({ control })`,
`service:added`, `features:ready`.
Features may emit their own, namespaced: `landing:graded`, `cabin:discovered`,
`job:accepted`, `job:done`, `job:lost`, `career:money`, `career:bought`, `wind:changed`, `time:changed`, `weather:changed`,
`debrief:ready`, `school:planned`, `school:cue`, `school:advice`.

### 4.3 Services
`sim.provide(name, api)` registers; `sim.service(name)` returns the api or `null`.
Callers must handle `null`.

| Service | Owner | Interface |
|---|---|---|
| `wind` | wind | `level()` → `'off'|'easy'|'real'` (Wind setting); `waves()` → `'easy'|'real'` (Waves setting); `roll(rand)` new conditions for a flight; `override({ speedKt, fromDeg, gustKt })` and `clearOverride()` for missions (ignored when level is off); `report()` → `{ speedKt, fromDeg, gustKt, calm }`; `forecast()` → what the pilot was told; `sampleAt(pos, out)`; `addWindsock({ x, z, y })` → `{ object, position, remove() }` a windsock on a pontoon (no `y`) or on a post on the ground; `windsocks()`. Details: ARCHITECTURE 4.12 |
| `atmosphere` | atmosphere | `time()` hours 0–24; `setTime(h)`; `rate()`, `setRate(gameHoursPerRealHour)`; `weather()`; `setWeather('clear'|'haze'|'overcast'|'fog', { seconds })` blends, never pops; `weatherChanging()`; `daylight()` 0..1; `phase()` → `'night'|'dawn'|'morning'|'day'|'golden'|'dusk'`; `minutesToDark()` real minutes of flying; `visibility()` metres at the aircraft's height; `override({ time, weather, rate })` for missions, `clearOverride()` (also at the end of the task), `overridden()`; emits `time:changed`, `weather:changed`. Settings Time of day, Day length, Weather. Details: ARCHITECTURE 4.19 |
| `aircraft` | aircraft | `level()` → `'off'|'real'` (Fuel & weight setting); `load({ kg, label, fixed })`, `unload(part)` → what came off; `payload()`; `fuel()` → `{ kg, capacityKg, enduranceMin, ... }`; `refuel(kg)` → kg added; `setFuel(kg)`; `failEngine({ reason })`, `restoreEngine()`, `startEngine()` / `stopEngine()` (the pilot's switch), `engine()`; `startTrouble(kind, roll)`, `repair()`, `setTrouble(record)`, `trouble()` (a rough engine, a fuel leak); `setCrew(kg)`; `fit(spec)` another airframe (masses, limits, power, lift and drag scales) until the next reset, `defaultFit()`. Details: ARCHITECTURE 4.13 |
| `flightlog` | flightlog | `entries(limit)`; `totals()`; `lastLanding()` → grade info; `record({ type, title, detail, time, data })` for other features' entries. Listens to core events, grades every landing, emits `landing:graded`. Details: ARCHITECTURE 4.14 |
| `wildlife` | wildlife | `enabled()`; `vessels()`, `whales()`, `birds()` → positions and kinds; `nearest(kind, pos)`; `counts()`; `spawn(kind, options)` to place one by hand (tests, screenshots, missions), `remove(id)`, `clearSpawned()`. Details: ARCHITECTURE 4.16 |
| `debrief` | debrief | `last()` → the last crash's debrief `{ known, cause, situation, heading, lines, atImpact, timeline, recipe }` or null; `summary()`. Details: ARCHITECTURE 4.17 |
| `career` | career | Cabins: `cabins()` the discovered cabins (records with `name`, `discoveredAt`); `nearestCabin(pos)`; `isDiscovered(id)`; `cabinName(cabinOrId)`; `berthed()`; `whenLoaded()`. Work: `started()`, `working()`; `level()` → `'easy'|'normal'` (Work setting); `money()`; `earn(usd, reason)`; `spend(usd, reason)` → boolean; `job()` the job in the one slot; `dock()` the dock the aircraft sits at; `board(dockId)` → Promise of `{ dock, jobs }`; `accept(jobId)`; `unload()` → the pay slip `{ lines, totalUsd }`; `dropJob()`; `lastSlip()`, `jobsDone()`, `streak()`; `hangar()` → `{ plane, planes, upgrades, capacity }`; `buy(id)`, `fly(id)` → null or why not; emits `job:accepted`, `job:done`, `job:lost`, `career:money`, `career:bought`. Details: ARCHITECTURE 4.18 |
| `missions` | missions | For other features' jobs (the work mode's skill jobs): `smoothness(startScore)` → `{ feel(plane, dt), land(landingScore) → points, score(), report() → { score, mood, hint } }` (the scenic comfort model); `planSights(from, to, rand)` → 2 or 3 sights along a route; `sightSeen(sight, pos)`; `planPickup(near, rand)` → somebody adrift `{ x, z, landing }` or null; `atPickup(plane, spot)`; `showSurvivors({ count, seed, at })` → the survivors of a rescue (boarding, getting out at a dock); `showMechanic({ dock })` → the mechanic who mends a fuel leak, on foot or in his launch. Details: ARCHITECTURE 4.15 |
| `school` | school | `status()` → the lesson in progress `{ lesson, phase, leg, along, cross, heightM, targetHeightM, speedKt }` or null; emits `school:planned`, `school:cue`, `school:advice`. Details: ARCHITECTURE 4.20 |

### 4.4 UI extension points
Signatures and layout budgets: `docs/ARCHITECTURE.md` sections 4.8, 4.9 and 6.
- `sim.ui.addSetting({ id, label, options, default, onChange, storeKey })` → a segmented control
  in the menu's Settings tab, persisted. Returns `{ get(), set(value), element }`.
- `sim.ui.addHudWidget({ id, slot, element })` with the slots `left`, `top-center` and
  `bottom-left`, which are safe on phones. Returns `{ element, remove() }`.
- `sim.ui.addMenuSection({ id, title, render, start })` for larger panels (job board, logbook): each
  gets its own menu tab; `start` optionally takes over the Start button while the tab shows. Returns
  `{ element, refresh(), select(), setTitle(), remove() }`. `sim.ui.openMenu(tabId)` and `sim.ui.closeMenu()`
  pause on a tab and go back, as the Menu and Resume buttons do.
- `sim.ui.toast(text, seconds, kind)` (the short-lived message, a compact line at the side; nothing goes in the
  middle of the view, row 39), `sim.ui.tapToClose(element, close)` (a message that closes on a tap anywhere on it), `sim.ui.action(label, fn, owner)` (the shared action button; one action per owner),
  `sim.ui.resultNote(owner, content)` (a note on the result screen, added on `result:show`).
- `sim.map.addLayer(draw(g, view))` to draw on the nav map; `view.project(x, z)` is the
  world-to-map projector. Returns a remove function. `sim.map.setTarget({ x, z, label }, owner)` / `clearTarget(owner)`
  show where the pilot is flying to (marker, course line, bearing, distance, edge arrow; ARCHITECTURE 4.9).
- `sim.registerTask(def)` as today; `sim.startTask(id)`, `sim.tasks`, `sim.plane`, `sim.mode()`.
- `sim.rewind(seconds)`, `sim.canRewind()`, `sim.addRewindState({ create, capture, restore })` for a
  feature's state that must go back with a rewind (ARCHITECTURE 4.6).

### 4.5 World and debug
- `sim.world`: the task helpers (`heightAt`, `waveAt`, `findWater`, `addBuoy`, `addDock`,
  `track`, ...) plus `scene`, `add(object)`, `prepObj`, `chunkSize`, `home`, `cabins()` and
  the async `cabinInChunk(cx, cz)` and `cabinsWithin(x, z, radiusM)` (deterministic,
  independent of level of detail). A cabin record has the dock, the berth where a floatplane
  stops and the approach over open water (ARCHITECTURE 4.7).
- `sim.debug`: `advance(seconds)` (fixed-step, no rendering), `reset`, `snapshot`, `setPilot`,
  `setControls`, `setTaskSeed`, `renderFrames`, used by the test harness.

## 5. How the work is delivered

At most two agents at a time, on pieces that do not touch the same files. The work is cut
into **pieces**; each piece is finished, tested, merged into the working branch
(`feature/jolly-edison-jr4hgw`) and pushed. Every piece that is done and keeps the game usable
is then squash-merged to `main`, one commit per piece. Both branches are playable after every
piece, so stopping at any point leaves a working game with everything finished so far.

Rules for a piece:
- It works on its own. A missing later piece must not break it.
- Inside a piece, work in small steps. Every commit keeps the game playable and the tests
  green, so an interrupted piece can still be merged up to its last commit.
- Done means: unit and browser tests pass, the full suite passes on the piece merged onto the
  current branch, screenshots were looked at on desktop and phone sizes, the precache lists
  are regenerated, the docs match.

| # | Piece | Gives the player | Status |
|---|---|---|---|
| 0 | Foundation: split into files, public API, test harness, offline lists | nothing visible; same game, tabbed menu | on main |
| 1 | Wind core: Wind Off / Easy / Real, Waves Easy / Real, gusts, terrain effects, on-water handling, HUD read-out | wind to fly in | on main: the windsock floats beside the start and stands on the cabin docks; fire smoke drifts with the wind since piece 5 |
| 2 | Cabins: placement that finds usable shores, cabin on a slope, dock and berth, glow at dusk, map marks | cabins in the world | on main |
| 3 | Aircraft systems and logbook: Fuel & weight Off / Real, cargo, engine failure, take-off read-out (removed in piece 34), landing grades, logbook | weight and fuel matter; every landing graded | on main |
| 4 | Rendering groundwork: sun, sky, fog and sea surface adjustable at run time | nothing visible yet (the water already follows Waves Real: ripples, whitecaps, calm lee) | on main |
| 5 | Wind on the water: streaks, whitecaps, calm lee, glassy water | read the wind from the water | on main: the sea of each wind band, broken foam lanes, fire smoke drifts with the wind |
| 6 | Weather and time of day: moving sun, dusk, moonlit night, haze, overcast, fog banks; settings Time of day, Day length, Weather | atmosphere and a clock | on main |
| 7 | Missions: scenic flight, search and rescue, dead stick, short lake | four new missions | on main |
| 8 | Living world: boats, ferries, whales, birds; Traffic & wildlife On / Off | a world that is not empty | on main |
| W | Work mode (1.2): cabins with names and discovery; boards, jobs, pay slip, automatic fuel, repair and tow; the hangar with five upgrades and the Otter. Build list and what is planned next: 1.2 | pick a job, fly it, get paid, buy upgrades and a bigger aircraft | done on the work branch (WA to WD of 1.2) |
| 10 | Integration: jobs with load, fuel, weather and wind modifiers (row WG); the balance pass (1.2, "Balance") | features that feed each other | built |
| 12 | Rewind 30 s after a crash (1.6) | train a failed landing again at once | on main |
| 13 | Crash debrief (1.6) | know why it crashed | on main |
| 14 | Realistic drag and propeller | glides and slows like a floatplane | on main |
| 15 | Elevator trim, Auto / Manual | fly any speed hands-off | on main |
| 16 | Smooth frames: no hitches when turning, adaptive resolution | steady frame rate on phones | on main |
| 17 | Crash debrief, full: facts vs targets, timeline, how to do it next time | learn from every crash | on main |
| 18 | Nav map fix: drag the panel from anywhere, pinch and two-finger pan, zoom to 150 m across with finer terrain, re-centre, the navigation target with line, bearing, distance and edge arrow (`sim.map.setTarget`) | a map that works on the phone and shows where to go | on main |
| 19 | Sharp on phones: a frame budget that sheds details (sky map rate, reflection, wake foam, bloom) before it lowers the resolution, with a crisp floor; Resolution Sharp / Adaptive; the canvas fills the screen in portrait; no foam streaks | a sharp picture on High on a phone, a steady frame rate | on main |
| 20 | Landing school rebuilt (1.6): Watch flies a whole circuit and narrates it, Fly it coaches; one phase machine | learn the circuit by watching, then flying it | on main |
| 21 | Real docks and target line of sight: a wooden dock on piles at every cabin (planks, bollards, cleats, ladder, crates, fuel drum, lamp; a far level of detail), the home dock (on the shore since piece 28), the supply-run dock in the same look; the target marker solid in view, hollow with a mountain and "clear above" behind terrain (HUD, heading box, nav map); the navigation colour is lemon yellow instead of magenta | docks you can see and moor at; no more "200 m" over a mountain; a target you can read | done, awaiting merge |
| 22 | Turbo (1.8): hold to run (button or T held: 2×, 4× after 1 s, 8× after 2.5 s; let go: 1×), time fast-forward by more fixed physics steps per drawn frame, never a bigger step, with everything that moves (water, clouds, particles, the chase camera) on simulation time so the aircraft stays put on screen; CPU budget with the real rate shown; drops to 1× near the ground, terrain, the target, on stall, low fuel, engine failure, a crash, the water, the menu, a banner or an action; setting Turbo On / Off, key T (ARCHITECTURE 4.21) | coast to a place faster without flying faster | done, awaiting merge |
| 23 | Pick up where you left off (1.8): free flight resumes in place (position, heading, speed, height, power, flaps, trim, fuel), work mode opens on its tab, missions restart from their beginning, camera and map panel kept; Settings: Reset settings… and Reset saved data… with a question first (ARCHITECTURE 4.22) | closing the game loses nothing | done, awaiting merge |
| 24 | Ridge run ring feedback (1.8): a translucent green ✓ and a chime through a ring, a red ✗ and a low buzz for a ring missed or skipped; `sim.ui.flash` for any mission (ARCHITECTURE 4.8) | know at once whether the ring counted | done, awaiting merge |
| 25 | Readability: a Text size setting (Small / Medium: +2 px on all UI text, map labels too; saved with the other settings, put back by Reset settings) and target text with a dark halo, on a plate where it floats over the scene (ARCHITECTURE 4.8) | text that reads on a phone, over sky and water | done, awaiting merge |
| 26 | Water bomber scoring (1.8): the drop is flown by one pure model (`water-drop-model.js`: fall with drag and wind, landing on the terrain, coverage of the fire by the wet patch) that both draws and scores it; only water on the fire counts, partial hits weaken it; per-drop feedback (flash, "short by 120 m" / "long" / "left" / "right"); an honest release cue (ARCHITECTURE 4.6) | a drop short of the fire no longer completes the mission, and every drop teaches | done, awaiting merge |
| 27 | Search and rescue, the owner's three requests: a marker from the start (setting Rescue search: Marker / Area), modelled people in life jackets, and a pier to bring them to; the work mode's rescue job gets the same people. Reworked after the owner's play test ("the figures are bad; they fly like birds into the plane; at the dock they appear at its beginning and walk in place"): smooth figures with faces, hands and fitted jackets; they wave (nobody jumps), wade and swim out or row the skiff over, climb onto the float and in at the door, the engine stopped meanwhile; at the pier they get out of the door where the aircraft lies, step onto the deck, walk it to the shed and stand (ARCHITECTURE 4.15) | a rescue with somewhere to fly, somebody to see who moves like a person, and somewhere to bring them | built |
| 28 | Solid world, the owner's play test ("after the rescue pickup the engine came back at 100 %; it drove up a beach and a hill, through trees, and would not steer"): a mission that stops the engine holds the power lever at idle and says why, and the engine starts again at idle; floats on land held by Coulomb friction (0.7 static, 0.55 sliding) on the ground's slope, so full power noses onto a beach and stops, never up a hill, and floats dry and pushed 3 m (or on a bank steeper than 0.35) are "Ran aground"; the wing, propeller, fuselage and tail hit trees ("Wingtip hit a tree"), from the scenery's own trees (`sim.world.treesNear`); every dock solid from its own layout (`sim.world.docksNear`): a soft bump with friction along the face at taxi speed, pushed round it in a turn, "Struck the dock" above 3.2 m/s, the wing over the deck and into sheds and lamps only; the home dock's lamp moved astern of the wing; water steering checked (a full turn at idle in about 24 s) (ARCHITECTURE 4.5, 4.6, 4.7, 4.15) | an aircraft that stays on the water, stops at the shore and respects trees and docks | built |
| 29 | Home on the shore, the owner's complaint ("the home dock is in the middle of the lake"): every flight started at (0, 0), 554 m from the nearest shore, beside a pontoon anchored to nothing. Home moved to a berth off the west shore of the start bay (x -526, z 82, heading 025, 3 km of open water ahead); its dock is a floating pontoon beside the aircraft, a gangway, a pier on piles straight to the beach 32 m away and a platform there with the shed, drums, crates and lamp; read from the terrain, kept clear of trees and boulders, drawn on the nav map; solid like every dock, and a full-power take-off from the berth clears all of it; the golden flights keep their own start at (0, 0) (ARCHITECTURE 4.7). With the pier of the rescue in new places round the new home, its step ashore made robust: by whichever float lies against the deck (alongside, end-on, at the platform), back into the cabin should the aircraft drift off (nobody stranded on a float, the engine given back), the berth heading advertised and flown in the e2e test at five seeds (ARCHITECTURE 4.15) | a home you can see is a place on the shore | built |
| 30 | Drop replay, the owner's request: when a drop lands the flight pauses exactly (no physics, mission clock, wind or rewind recording: the main loop does not run it) for a TV-style replay of under 6 s, then resumes on the same state and frame; the water re-simulated from the stored release by the drop model itself and drawn as a real drop looks (a slug from the doors torn into ligaments, rain and a lingering mist, a cloud long along the track; also in flight: `water-cloud-model.js`, pure), slow motion (0.5×) into the impact; the fire answering the verdict (out: a thin puff of steam, flames die, smoke greying and thinning, then smouldering wisps; partial: the wet part dies, the rest burns smaller; miss: the splash beside a fire burning on, the gap drawn and measured); burnt ground that looks burnt (a charcoal stain multiplied into the ground and laid on the drawn slope, `ground-decal-model.js`; charred snags for the trees on it, scorched trees around; the wet patch darker); a dip to black and a cut to a camera beside the track, the solid aircraft (a copy with its livery, attitude and spinning propeller) flying past close with the water leaving its belly, then an orbit of the fire and the splash, and a dip to black back to the chase view (the aircraft and its copy change places in the black; 5.6 s in all), the flames collapsing within half a second of the water and the verdict once they are out, the burn scar kept for the rest of the mission (`burn-scar-model.js`, pure), the tail of the load still falling after the drop is scored, kept 30 m above the terrain and lifted over ridges; letterbox bars, REPLAY, ✓ / ✗ and the verdict; any key, tap or click skips; Turbo lets go; nothing recorded for rewinding; no shader compiled in flight; setting Drop replay: On / Off. A reusable cinematic pause (`sim.cinematic`, `cinematic-model.js` pure) with the replay as pure model plus view (ARCHITECTURE 4.6, 4.23) | every drop shows what the water did, like a TV replay, without costing the flight a frame | built |
| 31 | Places worth flying to, the owner's complaint ("it got boring: the same things every time"). **Landmarks**: rare, one of a kind, placed by the terrain (one chunk in about eighteen holds one, no two of a kind within 6 km, every kind within 5 km of home): a lighthouse on a headland whose light turns at dusk and at night, a cluster of faceted sea stacks of every size off a rocky coast, wet and dark at the waterline, green on top, about half with an arch, a waterfall down a cliff with mist, a glacier filling a valley down to the water (crevassed, banded, a medial moraine, grey rubble along its sides, a jagged blue-white calving front, bergs and brash ice), a shipwreck of rusting black plates on a real beach (not a shoal), an abandoned cannery on stilts, a hot spring of five terraced turquoise pools with white and orange rims under a column of steam; solid where they are built or rock (a crash reads "Struck the lighthouse", "Struck rocks", "Struck ice", not "the dock"; the debrief calls it an obstacle); found the first time the aircraft comes within range (banner, logbook, saved, named on the nav map; settings Landmark range: Near / Normal / Far and Map landmarks: Found / All / Off). **New destinations**: a cabin site can be a fishing village with a church, red boathouses on the shore and skiffs, a lighthouse station, a logging camp, a research station or a red trawler at anchor to taxi up to, its buildings near real size under roofs that stand out from the air; found from the air like a landmark (banner, logbook, on the map) and opened for work by docking there; all real docks (berth, collision, windsock, work jobs), their buildings solid; the work mode names them ("Heron Harbour", "MV Osprey") and sends what they need; the scenic flight shows up to two landmarks per tour. Pure models (`landmark-sites.js`, `landmark-model.js`, `structure-model.js`, `settlement-model.js`), no new draw calls for a settlement, every shader compiled at load (ARCHITECTURE 4.7, 4.24) | a world with places to find and fly back to, different in every direction | built |
| 32 | Engine switch, the owner's request ("a way to kill the motor, not just down to idle; start a new game with the motor killed; the button shows START when the motor is off and starts it at idle"): a STOP / START box under the power lever, as wide as it (moved there at the owner's request), and the I key; STOP kills the engine (no thrust, the propeller winds down), START starts one the pilot stopped, at idle, in the air too; an engine out for another reason (fuel, failure, people boarding) is not started by it. Setting Engine at start: Off (default) / Running: Off starts every flight on the water with the engine off. Landing school's instructor starts it before flying. While it is off the power lever sits at idle and cannot be pushed up until START. Rewind keeps the switch; Continue flight brings the engine back as the pilot left it (running and STOP in the air, also at Engine at start Off). Pure `engine-switch-model.js` (ARCHITECTURE 4.13) | start-up and shut-down are the pilot's | built |
| 33 | Off the dock again, the owner's bug ("I docked, chose a job, but now I can't undock: stuck on the dock, no motor rev can move it or turn it"). The cause was the dock's collision shape, not the job, the engine or the sea bed: the deck was a thin slab 1 m up, and under it only piles and fender posts were solid, so a float's bow slipped in under the deck between them and was held from both sides. Every deck now has a skirt, one solid block from its top down and out to its fender faces (`addDeckSkirt`, `dockSolids`); the aircraft slides along a dock, turns away with the rudder at idle and taxies off, at cabins, villages, stations, the supply-run dock and the home pontoon. The lamp on a berth head is now a low dock light (1.1 m above the deck instead of 2.6 m): lying against the berth face, as in the owner's picture, the wing over the head struck it | leave any dock you can reach | built |
| 34 | Look around, no cabin view, and a map that pans on the iPhone, the owner's requests ("I want to be able to rotate the whole picture to see what's around the plane, so move the camera around the plane. When in stick control mode, I want to use a two-finger slide gesture to rotate the cam"; "why don't two-finger gestures on the map move the map contents? It only works if I zoom with two fingers first"). **Orbit camera**: with the touch stick, two fingers on the view (the stick zone too) swing the chase and wide cameras all the way round the aircraft and up to 80° or down to about level, never under the water; a finger already flying the stick keeps it, one the stick took a moment ago is handed back when a second finger lands; with tilt one finger drags, on a desktop the mouse; the map, throttle and buttons start nothing; let go, the view stays 3 s and glides back behind in 0.6 s, a new drag stops the glide. Drawn frames only: no physics, controls or golden change. Pure `orbit-cam-model.js` (ARCHITECTURE 4.25). **No cabin view** (the owner: "we should have removed all cabin view code a while ago. Clean it out"): the cockpit view (camera 1), its camera branch, its horizon mark and the pilot hidden for it are gone; a saved camera 1 comes back as chase, chase and wide keep their numbers. **Map**: two fingers always pan and zoom together, the Google Maps way (pan by the midpoint, zoom by the distance, about the midpoint, small dead zones measured from the start), so a phone's one-finger-per-event moves pan from the first gesture on a following map; a second finger soon after a panel drag undoes it, a later one keeps it; a pointercancel ends the gesture where it is and a screen with no finger left forgets every pointer (ARCHITECTURE 4.9) | see all round the aircraft; a map that pans under two fingers | built |
| 35 | A clean HUD for the phone, the owner's request ("First, remove this box and its code, I don't need that info. Second, we need to do something with obtrusive messages that show above the screen on phone. First I don't need the big wind message in screen center, I have wind information in the wind box. Also, the arrow in the wind box is static, let's rotate it to show the real wind direction depending on the plane's facing. We also don't need the box that shows degrees of turn."). **Take-off read-out removed**: the TAKE-OFF box (run against water ahead) and its code (`createTakeoffOutlook`, `takeoffRun`, `takeoffOutlook`, the water scan, `tools/calibrate-takeoff.mjs`, `measureTakeoff`); the estimate itself stays for planning (`estimateRun`: the short lake sizes its load with it, `tools/measure-fit.mjs` prints it); the ENGINE OFF box stays. **No wind banner** at the start of a flight: the WIND chip tells it. **The wind arrow turns with the nose** (up: tailwind, down: headwind, sideways: crosswind from the other side), every frame, its style written only when it moves 2 degrees or more. **Heading box removed** (heading in degrees and the target's bearing and distance): the target keeps its marker with the distance, its edge arrow and the nav map's line and target box. **Toasts compact and out of the way**: 14 px (13 on a phone held sideways, 12 upright) on a slim plate, in the left column under the instruments on a landscape screen (on a phone held sideways over the fuel and load panel for the seconds it shows), at the top right under MAP | CAM | MENU on an upright phone; checked clear of the aircraft, the controls and the HUD at 1280x720, 844x390 and 390x844 (ARCHITECTURE 4.8, 4.9, 4.12, 4.13, 4.15, 6) | a HUD that shows the flight, not boxes over it | built |
| 36 | Coming aboard from the skiff in wind, and a skiff that is solid; two of the owner's bugs. First ("when there's wind and the plane is moved while stationary, the survivors on the boat come to the plane but they can never climb into the plane, because it keeps rotating. They keep swimming the boat. I think they should fix a line between the plane and their boat, and then climb into the plane"). The cause, measured: an aircraft at rest with its engine stopped weathervanes and sails downwind (0.45 m/s at 8 kt, 0.7 at 10, 1.5 at 15, up to 3 m/s at 22 kt gusting 29), and the skiff chased its place alongside the float at a capped 0.45 m/s to within 5 cm, so from about 8 kt it hung a metre or two off for ever; above 0.8 m/s of drift the oars rested and the aircraft sailed away until the pickup was given up at 85 m, again and again. Now the crew rows for where the aircraft will be (harder after one that is sailing off, the wind carrying the skiff a little too), gets a line onto the float's cleat from up to 8 m, is hauled in at a speed against the float whatever the float does over the ground, lies alongside as part of the aircraft (it turns and drifts with it) while they stand up, step across and climb in one by one, and is cast off with a shove by the last one out; the line is drawn, sagging with its slack. An aircraft still taxiing (4 m/s or more) gets no line and the pilot is told to let her lose her way. Second ("the boat in rescue has no agency: the plane can easily drive through it with no effect on the plane or the boat. Fix it"): the skiff is solid. A float, a spreader bar or the nose that touches it at a taxi or a drift shoves it out of the way, turns it and sets it rocking, and the aircraft, eight times its weight, is only checked; a float that runs into it faster than 3.2 m/s (the docks' limit: a take-off run, a landing roll) is a crash, "Struck the survivors' boat". Made fast, the line has the skiff and the two do not push each other | the skiff's crew comes aboard in any wind the game has; nothing passes through the skiff | built |
| 37 | One continuous work game (1.5): the work game is the only game, on the first menu tab with the menu's Start button. Free flight, scenic flight, search and rescue, dead stick, short lake, spot landing and first solo are gone; Landing school and the ridge run stay in a Lessons list. The scenic tour, the supply run (to an outpost pier) and the water bomber are jobs on the board. Distress calls: in flight a voluntary unpaid detour beside the job aboard (radio card TAKE / PASS, a red second marker, a logbook entry), at a dock a paid rescue job. Events, one seeded roll per flight leg (setting Events: Off / Rare / Normal): a rough engine and a fuel leak. A leak is mended by a mechanic at any dock ($60) or from his motor launch on open water ($140), plus the fuel. The session record keeps only the camera and the map: the game goes on where the journey stands (ARCHITECTURE 4.15, 4.18.1, 4.18.3, 4.22). Fixed later, the owner's bug on an iPhone held upright ("while I'm on a job I get a mayday, I accept it, but I don't get a red marker for the direction of the survivors"): the red mark was there but nowhere to be seen. On the HUD it faded under the boxes like the yellow target, and upright the nav map stands on the horizon ahead (survivors ahead or a little right: no pin) and the WORK chip at the foot (survivors behind: no arrow); the map drew the survivors only while they were on it, 1.2 to 6 km away mostly not. Now the red mark moves up or down just clear of a box (and of the yellow marker) instead of fading, an edge arrow keeps its label on the screen, and the map has a red arrow on its rim toward a second mark off it (`tests/e2e/career-events-mark.test.js`, desktop and upright; ARCHITECTURE 4.9) | one game that goes on, with things that happen in it | built |
| 38 | Review of pieces 32 to 37. Fixed: the radio card kept an empty button row after a call was taken while the survivors boarded; the mechanic's open cowling panel was olive primer and did not follow the Otter's proportions (now the cowling's own paint, fitted to the aircraft flown); the launch's outboard was a black block (now a cowled powerhead, leg, anti-cavitation plate, skeg and propeller, about 400 triangles); the help text did not name the engine switch, the Y / N keys or the tow; the figure bench (`tests/harness/figure-lab.mjs`) imported poses that no longer exist. Stale tests brought up to the game: `offline` (the task list, flown in the work game), `rewind` ("Lesson complete"), `career-events` (waits in real time for the dock lookup). Dead code of the removed missions taken out. ARCHITECTURE and PLAN 1.5 rewritten for the one game | the docs and the tests describe the game that is there | built |
| 39 | No messages in the middle of the view, the owner's request ("Remove the popup which says engine running (and other messages) right in the screen center"; he plays on a phone, and they hid the aircraft and the water). **Gone**: the banner (`sim.ui.banner`, `#banner`, its CSS and the `ui:banner` event, and with it Turbo's "new message" rule); the messages "Engine running", "Engine off" and "Engine stopped" (the ENGINE START / STOP switch and the HUD's engine box show the state); the "Resuming in N…" countdown and the 3 s wait after a rewind (`REWIND.holdS`, `rewindHold`, the debug field `rewindHoldS`): the flight goes on at once. **Moved to the compact toast**, each one short line with a coloured edge (`sim.ui.toast(text, seconds, kind)`; `toast(null)` hides it): an engine out ("Engine out: no fuel. Glide to open water and land", red, with the engine box OUT as before), low fuel ("Low fuel: about 25 min left at cruise", amber), the landing grade ("Good landing · B 82 · Firm: 380 ft/min.": what happened; the advice stays in the logbook), a cabin, landmark or settlement found ("Waterfall found: Silver Falls"; how many is in the logbook). **Every message small, solid and at an edge**: the task card, a new HUD slot `card` (the pay slip, the lesson caption) and the toast stack in the top-centre column under the chips (at the left and top-right edges on an upright phone), never over the fuel, load and engine boxes, the nav map, the throttle or the buttons. **A tap anywhere on a message closes it** (`sim.ui.tapToClose`; no × button) and reaches nothing under it; the radio card keeps TAKE and PASS, a tap beside them hides it for that call (Y and N still answer; an offer nobody answers passes after 40 s as before). Left where they are: the STALL warning (a cockpit warning) and the flash (✓ / ✗, 0.8 s) (ARCHITECTURE 4.4, 4.6, 4.8, 4.10, 4.13, 4.14, 4.18, 4.21, 4.24, 6) | the view stays clear: every message is a small line at the side, gone on a tap | built |
| 40 | Fewer draw calls, the same picture (owner: "merge static objects, show me screens before and after"). Measured first: the world's scenery is already one mesh per material per chunk (terrain, instanced trees and rocks, a cabin with its dock and settlement, a landmark), so the many small meshes were the aircraft's: about 160, most under 100 triangles and all casting shadows. `js/core/static-merge.js` merges the parts fixed to the airframe into one mesh per material once at build (`THREE.BufferGeometryUtils`, the r128 add-on, now loaded and precached); the propeller, control surfaces, fuselage glass and interior, and the blinking lights stay apart. 1280 x 720, aircraft in view: Fast 413 to 194 draw calls, High 1420 to 875; a phone upright 392 to 173; triangles unchanged; screenshots before and after equal within run-to-run noise (ARCHITECTURE 4.4.4) | about half the draw calls on Fast, a third fewer on High | built, awaiting the owner's look |
| 41 | Softer tree edges and a second colour look (owner: "alpha hash and Neutral tone mapping, with screenshots before and after"; quality first, nothing made worse on weak PCs). **Alpha hash** (`js/core/alpha-hash.js`, three.js r154's hashed alpha test written again for r128): the tree cards drop a fragment under a random threshold fixed to the surface instead of at one hard cut, so their fringes are soft and distant trees keep their body instead of thinning to the trunk; the alpha is doubled first so near trees keep the density they had; shadows keep the cut. On **High only**: measured on a slow pan over trees 110 m away, the tree pixels changing from frame to frame went from 7.6 % to 11.3 % on Fast (no TAA, MSAA does not smooth it) against 1.1 % to 2.0 % on High (FXAA does), so Fast keeps its picture. **Colour: Filmic (ACES) / Neutral** (setting, Filmic the default, saved, put back by Reset settings; `js/core/tone.js`): Neutral is Khronos PBR Neutral (three.js r162) with its mid-grey matched to Filmic's, in the High grade pass (switched at once) and through r128's CustomToneMapping on Fast (a reload). Draw calls unchanged; screenshots before and after for the owner to choose (ARCHITECTURE 4.4.5) | trees with soft edges that hold up in the distance on High; a truer-colour look to choose | built, awaiting the owner's look |
| 42 | The way to the next work, the owner's request ("I picked up a job to put out a fire. I completed it and I got a message that jobs are posted at a dock, but I had to find that dock on the map, which is not easy. I would instead want to get a normal yellow pointer to that dock"): with no job aboard and away from a dock's berth, the work task's navigation target (the yellow HUD marker and the map's) is the dock the objective names, the nearest dock known, labelled with its name (`dockTargetFor`, objective-model.js). It covers every way a job ends away from a board (a fire put out in the air, a delivery to an outpost pier, a job handed back or lost) and a resume away from a dock; it goes at the dock's berth (BOARD) and when a job is taken (ARCHITECTURE 4.18) | a yellow pointer to the dock with work, whatever job just ended | built, awaiting the owner's look |
| 43 | Passengers walk on and off (owner: "when I pick up people for delivery from a dock, I want to see them walk to the plane and crawl in, and when I deliver people I want to see them walk out, like I do when I save survivors"). A passenger job or a scenic tour taken at a dock waits for its people: they come down from the shore one after the other (up the cabin dock's walk, or along the home pier and down the gangway, fading in), stand about on the dock, and once a float lies against it the engine is stopped and they step down onto the float one at a time, walk it to the cabin door and climb in; the load goes on, and the job's next stop is the destination, only when the last is in. At the destination UNLOAD pays at once as before, then they climb out onto the float that lies against the dock, step up and walk off up it, fading out. As many figures as seats, looks varied as in the rescue crowd, no life jackets, about half with a backpack. The survivors' rules throughout (the missions feature's people, through `showPassengers`): one on a float at a time, the engine stopped while people step between deck and float, an aircraft that drifts off is waited for. Put somewhere else (a reload, a tow) away from the dock they came along. New: `missions/passengers/`, `career/passengers-model.js`, `career/passengers-wiring.js` (ARCHITECTURE 4.15, 4.18). **Flowing line** (owner: "Passengers load and unload very slowly. Only one moves at a time... They can walk one after another"): they board and get out in single file (`missions/passengers/file-model.js`), a step apart, several on the float at once where it is long, each climbing in as soon as the one before is through the door and out as soon as the one before is out of its way; nobody passes anybody, and after an interruption the same one goes on first. Four aboard about 13 s after the float is against the deck (21.8 s before), four on the deck about 12 s after UNLOAD (19.9 s before). While they go over the float the aircraft is held to the dock like a line made fast (`shared/mooring.js`, `sim.aircraft.moor`; owner: one came out, the aircraft drifted off and he climbed back in, then the other came out first), let go when the pilot opens the throttle. The objective drops "0.0 km" at the dock and the yellow target is hidden while they board or get out there with a float against the dock | passenger jobs that look like the rescues: people on and off at the docks | built, awaiting the owner's look |
| 44 | Air traffic, the owner's request ("why do I never see any other aircraft in the air? Not often but sometimes, also physical objects that don't want to crash into me and try to change trajectory if I am near. But following the same realistic physics as I do"). **Same physics**: the core's flight step now runs on any aircraft *body* (`stepAircraft(B, dt)`; the player's step is `stepAircraft(PLAYER_BODY, dt)`, the same arithmetic in the same order: golden flights bit for bit); `sim.world.createAircraftBody` gives a feature a body of its own, `sim.world.aircraftCopy` a copy of the player's model with its own paint and proportions. **Traffic** (`js/features/traffic/`, setting Air traffic: Off / Rare / Normal, Rare by default; the work game and the test flight only, never in a lesson or a test unless it asks): now and then a Beaver or an Otter in one of six liveries cruises by along a fjord (a route that bends along the low ground), comes down the glide path to a cabin's dock, lands on the water and taxis to the berth, or casts off, taxis out, takes off into the wind and climbs away. A pilot flies the plan through an autopilot that moves stick, throttle, flaps and trim (Landing school's laws). It sees the player: head-on both turn right, the player on its right it gives way, otherwise the turn that opens the miss more, and climbs or descends away; on final a go-around, taxiing it stops. It keeps clear of the ground (a floor over the ground ahead, a turn away from a slope it cannot out-climb). Touching in the air crashes both ("Collided with another aircraft"); on the water it is solid like a dock. Full model within 380 m (pooled copies, at most two), a light model with nav lights, strobes and beacon beyond; on the nav map within 5 km; its engine heard within 1.8 km (Doppler). Full-rate physics within 2.5 km, every fourth step beyond. **Cost** (headless Chromium, software GL): about 0.1 to 0.15 ms a frame for two aircraft (one near at full rate), against about 0.2 to 0.3 ms for the player's own frame; planning a flight 1 to 15 ms once every few minutes; draw calls +162 on High and +51 on Fast while one is within 380 m, +8 / +4 for a far one (ARCHITECTURE 4.26). **Its own registration** (owner: "Traffic aircraft carry your registration, C-GFLT. Why?"; the copies shared the player's textures, letters and all): each wears LN-XXX (three in four) or C-FXXX / C-GXXX from its own seed, never the player's nor one flying now, drawn by the code that draws C-GFLT (same font, size and places) into a small letters texture of its own (0.7 MB) that its shader reads over the player's textures inside C-GFLT's rectangles, with one shared atlas of what lies under C-GFLT (5.3 MB once), its letters in the livery's colour that stands out from the body (cream on the dark green one); the player's textures are unchanged to the bit | other aircraft now and then that fly, land and take off on the player's physics and keep clear of the player | built, awaiting the owner's look |
| 45 | Freight carried on and off by dock hands, the owner's request ("it would be cool if I could see boxes or whatever haul moved into my plane and out of it"). A freight job (a supply job with a load: plain, special and the supply run; not the water bomber, not people) is a stack of pieces on a pallet: 3 to 10, one for about 50 kg, of the kind its goods come in (crates, cartons, sacks, kegs, gas bottles, instrument cases, coolers, timber bundles; `career/cargo-model.js`). **Taken at a dock**, the load stands on that dock; two dock hands carry it aboard as soon as a float lies against the deck: the deck hand squats and lifts a piece off the stack, carries it to the edge and hands it down; the float hand, down on the float by the cabin door, takes it and puts it in through the door. The stack shrinks piece by piece; the objective counts ("Hold still: loading, 2 of 6 aboard"); flown off before it is all in, the target and the objective lead back to the dock ("Go back to Home dock: the load is still on the dock"). **At the destination** UNLOAD has them do the same the other way, and the job is paid when the last piece is stacked on the dock, where the load stays until the aircraft has gone 400 m. As with the survivors and the mechanic, the engine is held stopped while a hand works at the float, and given back if the aircraft drifts off with him out there. Nothing of it is saved: a reset or rewind finishes a load under way and calls off an unloading; without a deck (a moored boat) it is loaded and paid at once as before. New pieces: the carry pose (`missions/cargo/carry-pose-model.js`: the carry at the waist, the reach to the door, the squat to the pallet), the stack and its pallet places on each deck (`stack-model.js`), the two hands' journeys (`crew-model.js`), the pieces' geometry (`piece-view.js`), the service's `showCargo` (4.15) and the career's wiring (`cargo-wiring.js`, 4.18). Tests: `tests/unit/missions-cargo.test.js`, `career-cargo.test.js`, `tests/e2e/career-cargo.test.js`; the e2e tests that unloaded at a berth lay a float against the dock and wait for the slip (`tests/harness/alongside.mjs`); pictures: `node tests/harness/cargo-shots.mjs` (ARCHITECTURE 4.15, 4.18). **Four hands in a chain** (owner: "let's make movements more efficient"): stack hand, middle hand, edge hand, float hand pass each piece along (`missions/cargo/chain-model.js`: where each stands; on a long way the stack and middle hands each carry part of it); every hand takes the next piece as soon as his hands are free, pieces keep their order, the hands walk round each other. 8 pieces in about 23 s at a cabin dock (3.3 s a piece; 56 s before) and 27 s at the home pontoon (4 s; 69 s before); the outpost pier about 8 s a piece (15 s before). The chain meets the float at the spot nearest the door a piece can be handed across to (an aircraft lying 4.5° off the pontoon on a breezy day made the float hand carry every piece 1.6 m along the float: 6.4 s a piece in the game; now about the same as lying straight). The aircraft is held to the dock while they work (`shared/mooring.js`), and the yellow target is hidden while the load goes on or comes off at the dock a float lies against | a job's load is seen going on and coming off, piece by piece | built, awaiting the owner's look |
| 46 | Outposts that differ, and lighthouses on capes (owner: "all docks and houses are identical, it's boring"; "on some capes you could have a lighthouse instead of a house, they would also need food and construction materials"). Each outpost's look is drawn from its seed, once, in the site search (`cabin-sites.js`: `house`, `houseSide`, `dock`, `dockWalk`, `deckFloats`), so it is the same on every load and in the worker. **Houses** (`js/core/outpost-model.js`): small cabin, two-storey house, cabin with a boathouse (naust) at the waterline, fishing hut with a drying rack, red store-house (stabbur) with a woodshed, a cluster of two or three small buildings; wall colours falu red, ochre, white, tar-brown, grey-blue with white or dark trim; gable or hipped roofs of slate, tarred felt, red tile or sod; chimneys, flagpoles, porch lean-tos by roll. **Docks** (`layoutCabinDock` in `dock-model.js`): the straight jetty, an L-shaped pier, a short stone quay, a floating pontoon with a hinged ramp that rides the waves; plank tones, bollards and props (barrels, crates, lobster pots, rope, a net) by roll; every layout ends in the same head, berth and fender line, and gives `dockWalk`, the walk from the door to the head (ARCHITECTURE 4.7) for the passenger and cargo animations. **Lighthouses**: a cabin site on a cape (at least two thirds of the rays from it reach open water within 120 m) becomes a lighthouse station: a white keeper's house with a lantern tower built on, or a striped tower on a lot; 21 of the 138 outposts within 41 by 41 chunks. In the work game it is a destination (`Skarvøy Lighthouse`) that wants food and building materials (`LIGHTHOUSE_NEEDS`: groceries, provisions, cement, timber, roofing felt, window glass, lamp parts) and masons. The home dock, the terrain and the golden flights are unchanged (home screenshots before and after identical). Draw calls (1280 by 720, from the water, before → after): High: home 869 → 871, 1,-1 726 → 726, -3,-1 671 → 673, 3,2 643 → 642, 2,0 680 → 675, 2,4 (a floating pontoon, not measured before) 704; Fast: home 193 → 193, 1,-1 133 → 133, -3,-1 133 → 133, 3,2 128 → 129, 2,0 140 → 139, 2,4 153. Not done: a windsock on a floating head stays at the pontoon's still-water height; the ramp's collision box is flat (collision ignores the ramp's tilt). **The work game's people on every layout** (rows 43 and 45 were made on the old jetty): the passengers come down, wait, board, get out and walk off, and the dock hands stack and carry, on every dock and at the lighthouses, along a lane read from the record's walk (`deck-model.js` `lane`: beside the pier's props, round the L's corners onto the head at its end, along the pontoon's landing and down its ramp, the feet on the ramp as it tilts with the head; the floating head rides the waves as drawn), the pallet on the head's other half where an L comes in at its end, every walk between the head and the pier along the lane and round the head's crates, drum, lamp, windsock and the pallet; checked step by step on real sites against the dock as the core lays it out (`tests/unit/missions-dock-layouts.test.js`), pictures `tests/harness/layout-walk-shots.mjs`. Air traffic's berths are the same on every layout (the head and the berth do not change; checked there too). **The windsock rides a pontoon** (owner: "On the pontoon, the windsock doesn't bob. Why?"; it was put up at the deck's still-water height and never moved): its post now follows the head's heave every drawn frame through `sim.world.dockHeave(cabin)` (the core's own heave of the head, which does not tilt); the head's crates, drum, bollards, cleats, fenders and ladder were already part of the head, the lamp stands on the fixed pier, and the people, dock hands and pallet ride it through `deckHeight` | outposts that look different from each other, lighthouses on capes that need supplying | built, awaiting the owner's look |
| 47 | A windsock of cloth (owner's phone photo: "Loll what's that"; in a light wind or a calm the sock had a sharp "question mark" elbow, the first band sticking out sideways and the next hanging straight down from it, its open top showing): the sock is now one continuous tube of 51 rings (`windsock-cloth-model.js`, pure, unit-tested: continuity, the hang from the hoop's top rim in a calm, straight out from 15 kt, the droop shrinking with every knot, clear of the post), filled from the mouth outward, bending down smoothly where it is not, hanging flat and narrower in soft folds in still air, a sway running down it; one mesh updated in place (one draw call for the cloth instead of five). The start's sock and the dock socks, afloat too, share it. Pictures: `tests/harness/windsock-shots.mjs` (ARCHITECTURE 4.12) | a windsock that looks like cloth in every wind | built, awaiting the owner's look |
| 48 | A Help tab that reads, the owner's request ("Fix Help tab now it's a wall of text. Needs to be structured"). The one paragraph in `menu.js` became data (`js/core/help-model.js`, pure, unit-tested) drawn by `js/core/help-view.js`: nine sections that open and close (Getting started and Your controls open), a term and a short line per item, key caps as chips and the keyboard as a table of keys (keyboard only), on-screen labels marked; the words follow the Controls setting as before. Checked against the game and corrected: START (not ENGINE START), the key list (Q E, P, `[` `]`, Y N, R), the map's mouse and fingers, Turbo only in the air; new lines for passengers and freight boarding while you hold still, the mooring line let go by the throttle, other aircraft (Air traffic), CALL MECHANIC only at rest, no landing tip after a rewind (ARCHITECTURE 6) | help you can scan on a phone | built, awaiting the owner's look |
| 49 | No dead end at a dock (owner: "I got fuel leak, mechanic shows but doesn't approach the plane. My engine is blocked so i can't come closer. But i should be ok as my parents were able to disembark. Why tech can't"). Cause: the mechanic waited on the deck for a float within a step (1.2 m) and the aircraft was never held for him; the leak keeps the engine from starting on the water, so an aircraft that had drifted a little over a metre off after the passengers got out (they were moored, he was not) could never be brought in: "1 m to go" for ever. **One rule for close enough**: the mechanic is a party of `people-model.js` like the passengers (alongside, `canGetOut`), and now the aircraft is moored for him from the moment a float lies against the deck until he is back on it (`mechanicWantsMooring`). **A line from the dock** (`missions/shared/draw-in-model.js`, pure, unit-tested): whoever waits on a deck for a float (the mechanic, passengers boarding, dock hands, survivors; getting out, one already up on the deck) throws a line from their hand when the aircraft has come to rest a few metres off (within 6 m) and the pilot cannot taxi (a leak on the water, or the engine held stopped for the work, `shared/engine.js` `pilotCannotTaxi`), and draws it in straight, keeping its heading, until a float lies against the fenders, at about 0.4 m/s (`sim.aircraft.moor` with its own `pullMs`, ARCHITECTURE 4.5; null by default, golden flights unchanged). The mechanic walks to the edge first, the passengers coming down from the cabin wait for the first of them to be on the deck; an orange rope is drawn from the hand (or the deck's edge) to the float's cleat (`shared/dock-line-view.js`). **The words** (`career/float-words-model.js`, pure, unit-tested; one rule for the mechanic, passengers, dock hands, survivors): "The mechanic is coming down to throw you a line: hold still", "The mechanic is pulling you in with a line: hold still", never "1 m to go" while the pilot can do nothing. Too far off for a line, the action button offers CALL MECHANIC (he comes out in his launch) and the words say so. **Other dead ends fixed**: at a job's end with a leak and nothing to unload the button now offers REPAIR (it offered nothing); the mechanic's scene ends on a reset or rewind. Tests: `tests/unit/missions-draw-in.test.js`, `career-float-words.test.js`, `missions-mooring.test.js`; pictures: `node tests/harness/dock-line-shots.mjs` (ARCHITECTURE 4.15, 4.18.3) | a fuel leak at a dock is always mended; nobody waits for a float the pilot cannot bring | built, awaiting the owner's look |
| 50 | A two-finger look that never flies the stick, the owner's bug on an iPhone ("When i use two fingers to rotate camera, it usually also triggers stick and the plane turns as well"). A first fix held every stick finger until it moved 22 px or 300 ms passed, then a time-only 300 ms; the owner: "300 ms delay is really bad. Undo everything related to the stick/panorama fix ... when we start rotating the screen, simply disable stick until rotation stopped". Now: the stick takes its finger at once as before; any second finger makes both a camera orbit, the stick lets go and is off (`stick.off`) until the orbit's fingers have lifted (ARCHITECTURE 4.25); `tests/e2e/orbit-camera.test.js` checks it on a phone held upright | the camera turns with two fingers, the plane does not | built, awaiting the owner's look |
| 51 | A Complete button for the waits at a dock, the owner's request ("when we load unload people, cargo, show a small note at the bottom about it with a button complete. If i click the button, we skip rest of animation for the action ... Sometimes i want to see animation but sometimes i don't want to waste time"). While passengers board or get out, freight is loaded or unloaded, survivors board from or get out at a dock, or the mechanic works, a small note in a new HUD slot `bottom` says what is under way and how far ("Passengers boarding · 2 of 4") with a **Complete** button (X on a keyboard); back to back, the second note follows the first with its own button. Complete fakes nothing: each scene's pure model is played to its end at once (`missions/shared/finish-model.js` `playToEnd`; `finishPassengers`, `finishTransfer`, `finishCrew`, `finishMechanic`), and the wiring then does what it always does at the end, so load, pay, slip, toasts, engine hold and mooring are those of the full animation. Not offered where there is nothing to skip: waiting for a float, the line pull-in, a skiff rowing over, the launch on its way. The note's text and order are pure (`career/transfer-note-model.js`). The note sits bottom centre on a wide screen, left of the action button on a phone held sideways, over the buttons and the power read-out on an upright phone. Help: a key row and "Skip the wait" under Work and jobs. Tests: `missions-finish` and `career-transfer-note` (unit), `career-complete` (e2e: two games side by side, one waits, one presses Complete, same end), `ui` (the new slot). Pictures: `tests/harness/complete-shots.mjs`. | built, awaiting the owner's look |
| 52 | The Sea Eagle replaces the Otter, the owner's request ("I would expect otter the new plane to be more impressive ... Replace otter with sea eagle. And if i currently own otter, replace it with sea eagle when i reload the game. Keep price at 10k"). The Hangar's second aircraft is a twin-turboprop floatplane with a model of its own (`js/core/aircraft-model-seaeagle.js`: 19.8 m wing, two three-blade propellers with blur discs, a tall fin with the tailplane part-way up it, big floats, pilot and cockpit, nav lights, strobes, beacon, moving flaps, ailerons, elevator and rudder, C-GFLT on its own textures, every paint scheme), still $10,000 with the Otter's numbers (800 kg or 8 seats, the same fit). **Aircraft types became data** (`js/api/airframes.js`, ARCHITECTURE 4.5): the physics reads float points, dock probes, strike and tree points from the airframe flown (`sim.aircraft.airframe`, set by `aircraft.fit`), the Beaver's numbers moved without a bit changing (golden flights identical); a look names its `model`; the cameras, the missions (`shared/craft-config.js`: floats, door, cleats, engine, filler; every dock layout unit-tested with both types), the copies and the traffic (far model, lights, collision shape, solid boxes, body) take theirs by type. **Sound** by type: two engine notes a little apart, a turbine whine and a hiss (`js/api/engine-sound.js`); the Beaver's radial untouched. **Saves**: `restoreHangar` turns an owned or flown `otter` into `seaeagle` (`RENAMED_PLANES`), also for a save written while flying it. The traffic's Otter is a Sea Eagle too. Then two gaps closed: the boats, ferries and whales strike the airframe flown, not the Beaver's shape (`wildlife/probe-set-model.js`: the Sea Eagle's points from its airframe, the wing out to its 9.8 m tips, its floats, fuselage, propellers and tail; the Beaver's 22 points to the bit), and the menu with no flight behind it shows the hangar's aircraft in its paint, not always the Beaver (`showsHangarOnMenu`, ARCHITECTURE 4.18). Not done: the mechanic opens no panel on the Sea Eagle's nacelle (he works at the engine with his spanner); a traffic Sea Eagle flies with the Beaver's flight numbers and is heard as the same drone. Tests: `aircraft-airframes`, `missions-craft-config`, `career-hangar` (migration, the menu's aircraft), `missions-dock-layouts` (both types), `traffic/collision-model`, `wildlife/probe-set` (unit); `career-hangar` (the menu's aircraft after a change and a reload), `career-look`, `career-goal`, `wildlife` (a mast beside the Sea Eagle's outer wing) (e2e) | built, awaiting the owner's look |
| 53 | The Sea Eagle's own factory colours, the owner's request ("Sea eagle should have the colors of old otter - i liked that steel blue ... It was steel blue top white bottom"). Until now the Sea Eagle's original paint was the Beaver's red and white. It is built in a two-tone scheme of its own (`SEA_EAGLE.paint`, `model.userData.basePaint`, ARCHITECTURE 4.5): steel blue `0x2b4866` above a split along the fuselage just under the windows (swept down to the radome, up toward the tail cone above C-GFLT), white below and on the belly, a light line in the blue just above the split, the fin and rudder blue, the wing and tailplane white with blue tips, the nacelles blue over white, a dark radome. Two shades were looked at, `0x3f6585` and `0x4a6f92`; the deeper one reads as steel blue in the game's light and was kept. The paint parts are found on each model by the colours it is built with, so every scheme still fits; the Beaver's model and paint are untouched (golden, and the Beaver back bit for bit in `career-look`). **Paints by type**: `PLANES[id].factory` (name and colours) and `byPlane` on a paint (`paintColorsOf`, `wornColorsOf`, `paintNameOf` in `hangar-model.js`): Bush yellow is yellow all over the Sea Eagle with a black line, Midnight dark all over with an orange line (their black and orange would have been the whole top); Ocean blue and Forest green go on as they are. **The hangar tells the truth**: the free chip is named after the colours of the aircraft flown ("Red & white" on the Beaver, "Steel blue & white" on the Sea Eagle) and every swatch shows what that aircraft would wear. The traffic's Sea Eagles keep their own liveries (all four colours given), now as two-tone schemes. Tests: `career-hangar` (unit: factory colours, layouts by type, chip names and swatches), `career-look` (e2e: the Sea Eagle built in the hangar's colours, an accent replaces only the blue, the schemes on it, the chip's name). Pictures: the contact sheet of PLAN 53 in the session's scratchpad | the Sea Eagle in steel blue over white | built, awaiting the owner's look |
| 54 | The aircraft's shadow and reflection on the water, the owner's report ("Currently it's a white shadow on water, from a random side and showing up randomly ... It should look like a real shadow of the plane on water if sun makes it, shadow shapes should be correct. But also shouldn't there be reflection on water?"). **Why it looked wrong**: the old shadow was a flat cross-shaped quad (`updateBlobShadow`) drawn with a basic material, and three.js r128 never gives basic and lambert materials `cameraPosition`, so the haze was worked out from the middle of the home bay: away from home the dark blob turned the haze colour, light grey to white (fixed for every such material in `sky.js`); the quad lay at one wave height, so swell buried parts of it and it came and went; it turned with the heading only, never stretched along the sun, banked or pitched, and stopped above 140 m. On High the aircraft's mirror image in the water (white) also came and went as the frame budget shed and restored the reflection (rung 5), on the camera's side. **Now**: the water receives the sun's shadow maps (docks, cliffs, trees and boats shadow it), and the aircraft is drawn from the sun every frame into a texture of its own (`water-shadow.js`, numbers in `water-shadow-model.js`, pure, unit-tested): the exact shape of whatever model is drawn (a second type too) at any heading, bank, pitch and sun, crisp on the water, softened by the sun's disc and aureole with height (a third of a metre at 30 m), gone when too faint. In shadow the water loses the sun's glitter and the sun's share of its own light (0.8 of it on a clear day), the mirrored sky stays: darker, never black, never white. The aircraft's own mirror image is drawn on its own wherever the mirrored scene is not (`aircraft-reflection.js`): always on Fast, and on High once the frame budget has shed the reflection, so it no longer comes and goes. Then, after a review: **the land takes the same sharp shadow** (`landTakesAircraftShadow`: the terrain lets the aircraft off in the cascades and reads the aircraft's square, so the shadow keeps its shape and sharpness across the waterline instead of turning to the cascades' soft blob on the beach; the shadow lands where the light's path first meets land or water), and **Fast's mirror image is cut at the water** (an oblique near plane, no new programs: no streak of a float's keel under it). The shadow stays as physics makes it: clear at the dock and seen from above, faint over deep water seen at a low angle (the owner: physically correct). Both types checked, the Beaver and the Sea Eagle (19.8 m wing, two engines): the shadow is the model drawn. Pictures: `node tests/harness/water-shadow-shots.mjs` (ARCHITECTURE 4.4.6) | a shadow that looks like the aircraft's, where the sun puts it; a reflection that stays | built, awaiting the owner's look |
| 55 | Coast Air, the owner's money idea ("On pilots ok. But regarding turbo - it speeds up time itself for everyone. No limits on jobs"): hired pilots who fly for the company and earn on played time (1.2, Coast Air). **The company** (`career/company-config.js`, `company-model.js`, pure, unit-tested): hire at a dock for $12k, $18k, $25k a pilot and a Beaver; a route between two found docks; runs and pay on a clock that counts only the work game's `physics` time while flying (so nothing while closed, paused, in a menu or crashed, and Turbo is uncapped); kept in `work.company`, saved with the journey, never rewound. **The view** (`company-menu-model.js`, `company-view.js`): the Work tab's third view, Company: the pilots, their routes, the run under way, what each earned, the next hire with a dock picker that offers only routes a company aircraft can fly in full both ways (each pair asked of the traffic's `ferryRoute` while the menu is open, "Checking routes" until done); the goal line and the logbook total. **In the world** (`company-visual-model.js`, `company-wiring.js`, `company-map-view.js`): near the player a run is shown through the traffic service as a kept aircraft in the player's paint and registration family; pay waits (at most 380 s) for the shown aircraft to moor, so what is seen and what is paid agree, and the money chip shows it at once; a reset or rewind that clears it shows it again where its run is; the nav map marks the pilots. **Ferries** in traffic (`traffic/ferry-model.js`, `ferry-docks-model.js`, `ferry-path-model.js`, `ferry-fly-model.js`, pure, unit-tested; ARCHITECTURE 4.26): a dock-to-dock flight, moor, taxi, take off, cruise, land, moor: the way planned over the water and the low ground round the ridges (a grid of the ground, legs at their own heights), a straight-in, a line-up, a base leg or a whole circuit to the final, an orbit over the water to come down where the ridges are high, and every way flown first in the planner's head as the traffic's pilot would fly it; only such a way is planned. Coverage (every ordered pair 1 to 25 km apart of the 46 docks within 12 km of home, 2,068, each flown for real by the traffic pilot on the core's flight model): before, 108 planned in full (5 %; 17 of 1,034 pairs both ways); now 1,576 (76 %; 688 pairs both ways, 67 %), 1,570 of them flown to the far mooring (21 after a go-around), none crashed, 6 gone round with no way back found; 492 not planned, and 5 of the 46 docks have no route at all (the picker does not offer them). With no pilot hired nothing changes (golden flights identical; kept aircraft take nothing from the traffic's random series). Not done: a route check plans on the page's own thread, half a second a direction as a rule and a few seconds at most, so the open menu can stall a moment while routes are checked (they are kept for the session, not saved); some ways take long detours round the ridges (a tenth more than 2.7 times the straight line); a pilot waits for a player parked in its lane. Tests: `career-company`, `career-balance` (one pilot 20 to 35 % of the player, three under the player, payback), `career-goal`, `traffic/ferry-model`, `traffic/fleet-model` (unit); `career-company` (e2e: hire, pay on played time with the money chip at once, no pay when paused, Turbo, rewind keeps the money, crash, reload, the kept aircraft, shown again after a reset and a rewind, a whole run flown in sight from mooring to mooring) | the money buys something that earns while you fly | built, awaiting the owner's look |
| 11 | Final review: correctness, code quality, play-through on phone and desktop sizes (pieces 18 to 25, the work mode and the chunk fix) | the fixes below; a HUD that fits a phone held upright | done (below) |

**Piece 11, what the review found.** Read for bugs: work mode and pay, landing school and its autopilot, the
atmosphere, wind on the water, the nav map and its gestures, the frame budget, docks, the line-of-sight marker,
Turbo, the saved session and the resets, ridge run flashes, Text size, the missions service and the chunk fix.
Played through with Playwright at 844x390 and 932x430 (touch), 390x844 (touch, upright) and 1440x900, Text size
Small and Medium: boot, menu tabs, free flight take-off and landing, Ridge Run, rescue, a minute of Landing school
Watch, a work job to its pay slip, the hangar, Reset settings. Fixed, each with a test:
- The Work tab's last job could read "paid -$15" when the fuel cost more than the job paid: it now reads "fuel $15
  over the pay" (or "the fuel took all the pay"), on the Work tab and in the logbook.
- "Take-off" ran 1 px out of its box at Text size Small.
- The yellow target marker sat on the heading box, the objective panel, the nav map and other HUD boxes: it now
  fades out where it would cover one (ARCHITECTURE 4.9).
- Nav map: a mouse let go off the panel before it was captured (a flick off one of its buttons) left a stuck press:
  the panel then followed the hovering mouse and later presses were ignored (ARCHITECTURE 4.9, Gestures).
- A phone held upright: MAP | CAM | MENU sat on ALT, the objective panel on the nav map, the school's caption on
  the instruments, the coach pad on the trim read-out, the work chip on the flaps and "Turn your phone sideways"
  on the power read-out. It has a layout of its own now (ARCHITECTURE 6), and the prompt is gone: the touch stick
  and tilt both work upright, so nothing asks to turn the phone.

No feature imports another, no dead config constants were found, and the ARCHITECTURE section references in the
code point at the right sections. Left open: upright on a phone is usable but tight (the objective panel is
178 px wide beside the map, and a long objective can reach the pay slip's place); a stored map position with a
damaged vertical share falls back to the panel's default corner rather than being repaired.

Row W replaces the former piece 9 (Career) and the earlier W1 to W18 phases, which were dropped for the
simpler work mode of 1.2. Piece 10 stays as the pass that balances the features against each other.

Small fixes made between pieces (closable banner, tilt centring, control switch on resume,
offline-tool conflict check) went to `main` with the next squash.

## 6. Definition of done
- Wind Off reproduces the old flight behaviour.
- All tests pass; every mission, old and new, starts and can be completed in the harness.
- No console errors in a ten-minute scripted session.
- Works offline after first visit (precache complete).
- Code follows section 2.
