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
- Aids: a windsock beside the start (built; docks and cabins can get theirs through
  `wind.addWindsock`), smoke drift, a HUD wind readout (always on in Easy, coarse or
  delayed in Real so reading the water matters).

### 1.2 Work mode: cabins, jobs and a growing coast
Design notes with the reasoning and the worked numbers: `docs/career-design.md`. Where they differ,
this section wins. The menu tab is **Work**; the code name stays `career` (feature, service, store key).

**Decided** (by the owner):
1. **One continuous journey.** Work mode is one long flight from dock to dock: land, taxi, unload,
   pick the next job, fly on, until the player leaves. Save anywhere; resuming puts you back where you were.
2. **Rewind** is allowed, but the job flown with a rewind loses its quality bonus. Setting
   **Rewinds in work: Free / Paid / Off** (Free, the default: only the bonus is lost; Paid: a fee as well).
3. **Fuel follows the Fuel & weight setting.** At Off fuel is free, loads still weigh; the first start
   suggests Real.
4. **A clock, but pay per job, never by time.** Work mode has a game clock (hour of day, on the
   atmosphere clock once piece 6 lands). A job is paid by load, distance, quality and conditions, never
   per hour, and an accepted job is never penalized for being slow: no deadlines, on-time bonuses,
   late fees, hourly upkeep or spoilage. Only jobs still on a board run out (rule 10).
   The world has no calendar: settlements grow by deliveries served, not by days.
5. **The coast is endless**, with soft limits: discovery, reputation, fuel logistics.
6. **A crash** costs reputation and a paid repair; the job and its cargo are lost. No write-off, no
   game over. A player who cannot pay goes into a gentle overdraft.
7. **Aircraft:** modifications now, one bigger aircraft much later.
8. **Growth is visible:** settlements get buildings in the world, in stages.
9. **No passive income** for now (no hired pilots, nothing earns while you are away).
10. **Competition is implicit:** a job left on a board is "taken by another operator" when its time
    on the board runs out on the game clock. Urgent jobs (medevac, rescue) go fast, about 20 to 30 game
    minutes; ordinary jobs stay a few game hours. The card shows the time left ("open 2 h"). Once
    accepted, a job is the player's and never expires.
11. **Missions are check rides:** a mission flown to a stated standard grants a rating in the active career.

**The loop.** At a dock the board offers 3 to 6 jobs. Pick one (or stack two going the same way),
plan fuel and load, press Go, fly, land, taxi to the berth, UNLOAD, read the pay slip; the board of
*this* dock is next. Every job is a short flight (3 to 8 min) with a decision before it (fuel against
payload against water length; fly into the gusts or take the sheltered job first) and a craft to it
(smooth ride, soft landing, neat docking), and pays by how well it went. Money buys fuel, repairs and
modifications that open new work; the places served grow and ask for more, which pulls the player
further along the coast.

**Job types** (each: client, origin, destination(s), load with kg, seats and `fixed` or leavable,
requirements, base pay, the bonuses that apply; no deadlines). Roughly in unlock order:
- **Supply run** (start): groceries, propane, timber to a cabin. Load to the limit within the reserve,
  land at exposed docks, dock gently. Pays by kg and distance, more for remote, exposed or long-unserved cabins.
- **Passengers** (start): weekenders, anglers, a carpenter with tools. Fare per seat plus a tip from
  the comfort score (scenic `comfort-model`) and the landing; luggage is leavable, people are `fixed`.
- **Mail round**: 3 to 5 docks, a small sack each, outgoing mail to pick up. Paid per stop plus a round
  bonus for all stops and for a route flown close to the shortest one (distance, not time).
- **Medevac** (Stretcher kit): fly to a cabin, load patient and companion, fly to the clinic. Paid
  for a smooth, direct flight and a gentle landing: comfort at low tolerance, landing grade, and
  *directness* (direct distance over distance flown). Declining costs a little reputation, nothing else.
- **Fresh catch**: fish from a camp or from a fishing boat at sea (land ahead of it into the wind, come
  alongside) to a market. No spoilage: paid per kg at the market's price, which falls as that market
  fills and differs between markets; a hard landing or rough flying bruises a share of the catch.
- **Tours** (lodges): two to four named sights (`sights-model`), comfort tip, an optional whale pass
  outside the whale distance rule.
- **Lake camp** (Short field rating or STOL kit): fly a team and gear into a small lake; the second
  part (the cores out) is posted after a few other jobs. The short-lake puzzle (`lake-model`,
  `departure-model`): leaving crates for a second trip is legitimate, paid per kg out.
- **Survey lines** (Camera hatch): straight lines at a set height and heading; paid per good line.
- **Air drop** (Drop hatch): a parcel to a cabin or ridge camp with no usable water; paid by miss
  distance and the parcel surviving (the water bomber's impact prediction as a pure model).
- **Fuel haul**: drums to a cache, for a client or the player's own depot.
- **Events**: ferry relief (a fixed number of people waiting at a laid-up ferry's ramps, paid per
  passenger), search and rescue (the rescue mission's search and tips, a fixed coastguard fee),
  fire contracts (Scoop kit and Fire rating; paid per effective drop and for putting it out).
- **Charter** (mid game): a booking of several legs mixing the above; paid per leg plus a booking
  fee, and the client's mood carries across legs.

**Economy.** A job pays a few hundred early and about a thousand late; the first modification costs
about ten jobs (worked numbers: design notes, appendix A).
```
pay = (typeBase + ratePerKm[type] * directKm * loadFactor)     loadFactor: kg / 100, or seats
      * repMultiplier(region, client)                         0.85 .. 1.30
      * needMultiplier(destination)                           0.9 .. 1.4, falls as a place is served
    + landing grade      A +10%, B +5%, C 0, D -5%              (no quality bonus after a rewind)
    + comfort tip        passengers, tours, medevac, up to +25%
    + directness         medevac and some charters, up to +15% (flown close to the direct distance)
    + conditions         measured at the landing, not the menu: wind > 12 kt +10%, > 20 kt +20%,
                         moderate sea +10%, fog +25%
    + extras by type     per stop, round bonus, per good line, per kg delivered
```
- Distance is always the direct distance between the sites, so a detour never pays. Partial
  deliveries are paid pro rata (not passengers). A crash pays nothing.
- **Costs**: fuel bought at docks, priced by place (town $3.0/kg, a hamlet's pump $3.6, remote caches
  $5 to $6, own depot at cost plus the haul, emergency fuel by boat $12/kg + $150); upkeep per km flown
  and per take-off (calibrated in W3 to $8/km + $50 per take-off at Standard, since fuel is only about 5% of a
  job's pay; ARCHITECTURE 4.20); an inspection every 60 take-offs or 1,500 km, whichever comes
  first ($400, at the town or a base); repairs (hard landings and crashes); optional insurance as a
  premium on each pay slip (about 4% of the pay), paying repairs less an excess. No dock fees.
- **Reputation**: stars 0 to 5 per region and per client kind (cabin owners, fish co-op, lodges,
  health service, research institute, forest service, coastguard). Earned by undamaged, comfortable
  deliveries; lost by abandoned jobs, damage, crashes (more with people aboard), frightened passengers.
  Declining a job never costs reputation (except a little for medevac and search and rescue). It sets
  the pay multiplier, which clients ask for you, contracts, and where you may build a depot.
- **Competition**: each job card shows how many more jobs the player may fly before it is "taken by
  another operator" (3 to 5; medevac and rescue: 1). A region the player ignores keeps a slightly lower need.
- **No grind, no runaway wealth**: boards always mix kinds and distances (one or two visibly locked
  jobs point at the next purchase); prices rise with capability, not with play time; demand is finite
  (served places pay less, others more); upkeep and insurance scale with the aircraft; big sinks at
  the top; no passive income, no interest, no trading loops.
- **Regulars and contracts**: named regulars who book again; at reputation 3+ a standing contract (for
  example 6 mail rounds, the next posted after every few other jobs, a bonus for the full set; a round
  taken by another operator loses the set bonus, nothing more).

**Progression.** Money, ratings and reputation are separate: money buys, ratings are flown, reputation opens.
- **Modifications** (hangar, fitted at the town or a base; before/after figures on the plan screen).
  No physics hook: drop hatch $600, stretcher kit $1,500, dispatch radio (jobs offered in flight,
  boards of docks within 15 km) $2,000, GPS moving map (names, range ring, route) $2,500, camera hatch
  $2,500, aux tanks (260 to 380 kg) $3,000, comfort interior $3,500, engine overhaul $8,000, paint and
  name $300. With a hook on `sim.aircraft` (default 1.0, golden flights unchanged, the take-off estimate
  reads it): three-blade propeller $4,500, STOL kit $6,000, autopilot (wing leveller, altitude hold)
  $5,000, bigger floats $12,000, gross weight increase to 2,450 kg $9,000, scoop kit $15,000, turbine $45,000.
- **Ratings** (check rides; decision 11): Commercial passengers (5 cargo jobs, no landing below C),
  Short field (short lake mission, 80% of the load out), Search and rescue (rescue mission, landing B
  or better), Fire (water bomber, direct hit in two drops), Emergency procedures (dead stick, score
  70+), Survey (scenic flight, comfort 90+), Heavy (a type check in the bigger aircraft after 150 jobs).
- **Late goals**: own fuel depots, a second base at a grown village, community projects (dock light,
  windsock, longer dock, cold store, clinic) that change the world, and one bigger aircraft
  (Otter-class, about 10 seats; per-aircraft physics and a calibration run). Optional company goals
  suggest targets ("Heron Arm needs 3 more supply runs to become a hamlet"), never quests.

**The living coast.**
- **Discovery**: cabins are named from their id (the career's own word lists in the missions' tone, on a
  lattice so no two cabins within 8 km share a name; ARCHITECTURE 4.18). Land and taxi up to one to
  discover it; discovered cabins stay on the map between sessions and are where work happens.
- Every cabin becomes a **settlement** with a kind chosen from the terrain and its id (cabin
  household, fish camp, lodge, research station, rarely a village), a **tier** 1 to 5 (cabin,
  homestead, lodge or camp, hamlet, village) and **needs**. Deliveries of what it needs add
  prosperity; thresholds raise the tier, which adds buildings in the world in stages (shed, second
  house, pump and sign, longer dock, lit windows, a boat), more and better-paid jobs and services
  (a pump at tier 4, a clinic at 5). Needs refill a little with every job flown anywhere, so the coast
  never runs dry and nothing depends on a calendar. A settlement never loses tiers.
- New site kinds instead of tighter cabins (every cabin has 700 m of water; changing that is a save
  break): lake camps, sea pickups, ferry ramps, drop zones.
- **Regions** of about 8 x 8 km named after their largest water. A region opens when a cabin in it is
  discovered; it starts at reputation 0 with high need. No hard walls: range is the limit (aux tanks,
  depots, bases).
- **Events** (storm backlog, laid-up ferry, fire, missing kayaker, festival, fish run) are posted by
  the number of jobs flown, not by date, and follow the settings (rule 11). No seasons.
- **Weather jobs** come with the weather half of piece 6: fog and low cloud pay their conditions bonus,
  and fog that keeps boats in harbour posts extra supply and passenger work. Dusk and night work (lights,
  a dusk rating) waits for a time-of-day piece that makes it worthwhile.

**Failure and risk** (no game over at any setting).
- **Hard landing** (grade D, sink over 600 ft/min): a float check on the slip ($150 to $600), fragile
  cargo damaged pro rata, no tip.
- **Crash**: the job and its cargo are lost, reputation drops (more with people aboard), and the repair
  bill follows the debrief's severity and facts ("Floats: sink 1,150 ft/min. Repair $3,400, insurance
  pays $2,400"), salvage included. The aircraft is towed to the nearest dock, repaired, and the journey
  goes on from there.
- **Out of fuel**: the engine stops (exists); a dead-stick landing (the glide model can show the nearest
  water), then fuel by boat at the emergency price.
- **Overweight** take-off is allowed with the warning that exists; Regulations Real fines it at a ramp check.
- **Money below zero**: an overdraft up to a limit, a small fee on each pay slip while overdrawn;
  past the limit only paying jobs and fuel, repairs go on credit. The player can always keep flying.

**Difficulty options** (rule 11; chosen at the first start, changeable any time, the company screen
shows them, no penalty). The global Wind, Waves, Fuel & weight, Traffic & wildlife and Trim settings
apply as they are.

| Setting | Levels (default first) | What changes |
|---|---|---|
| Work economy | Relaxed / Standard / Owner-operator | Relaxed: pay +30%, costs -30%, no overdraft fee. Owner-operator: tighter margins, dearer repairs, larger reputation losses (still no game over) |
| Rewinds in work | Free / Paid / Off | Free: the job loses its quality bonus. Paid: a fee too ($150). Off: no rewind in work |
| Engine failures | Off / Rare | Rare: a small chance per take-off, raised by wear and an overdue inspection; never where no water is in gliding reach |
| Regulations | Relaxed / Real | Real: fuel reserve, ramp checks for overweight, the whale distance rule, inspections enforced. Relaxed: warnings only |

**Phone UI** (844x390 first; nothing covers the throttle, stick zone, flaps or action button).
- A menu section **Work** with a switch **Board | Plan | Hangar | Chart | Company**; at a berth the action
  button offers **BOARD**, which opens it (the flight pauses as in the menu today).
- **Job board**: the dock's name, tier, fuel price and wind; two-line cards (icon, destination,
  distance, load, pay, time left on the board: "open 2 h", "open 25 min"), risk marks (exposed dock, short water, fog), locked
  jobs with their requirement.
- **Plan screen**: a mini chart (route, stops, range ring with the reserve inside, wind) beside the load
  sheet: fuel slider in 5 kg steps showing trip fuel, reserve (30 min cruise, about 40 kg) and cost;
  the load; the mass bar against MTOW; the **take-off check** here and at the destination
  (`aircraft.estimateRun` at the planned mass, flaps and the forecast headwind against the site's
  water, the lake's sure load for a lake); **Go** loads and fuels.
- **In flight**: objective panel ("Supplies · Heron Arm · 6.1 km NW"), a bottom-left chip with money
  and distance to go, the comfort line for passengers, a map layer with destinations, route and range ring.
- **Pay slip**: a card for 5 s after UNLOAD (base, landing, tip, conditions, fuel and upkeep, net,
  the settlement's prosperity gain), kept in the board's history.
- **Hangar**: mods with price, effect in numbers, requirement, Fit. **Company**: money, income and
  costs, reputation, ratings, inspection due (in take-offs and km), settings, goals. **Chart**: the network
  (settlements by kind and tier, routes by trips, depots, bases, regions with stars).

**Persistence.** Store key `career`, one versioned object per slot (three slots and an active
pointer): settings, company (money, overdraft, insurance, stats), aircraft (mods, take-offs and km
since inspection, engine wear, damage, fuel, cargo with job ids, where: a berth or a pose), sites
(only discovered or served: kind, tier, prosperity, needs, depot, regulars), regions, clients,
ratings, accepted jobs, the last 50 slips, contracts, routes, the game clock and the jobs-flown counter. Saved at
every board visit, delivery and purchase and every 10 s of flight. Resume puts the aircraft back at
rest on the water or level in the air at the saved height, heading and airspeed (the rewind history
is not saved). Boards are seeded from (career seed, site id, posting slot on the game clock), and a
rewind or reload restores the clock with the pose, so neither rerolls them. Free flight and the missions stay as they are and never touch the career's money
or aircraft; starting a mission saves the work pose and "Continue work" restores it. The flight log
adds one entry per job.

**Technical shape.** `js/features/career/`: pure models (`economy`, `job`, `board`, `plan`,
`settlement`, `region`, `rep`, `route`, `save`) and views (board, plan, hangar, chart, HUD chip, map
layer, site buildings). One long-running `career` task like free flight; jobs are objectives inside
it, so they chain with no result screen; a crash still shows the crash screen. Mission models are
reached through a small `planners` service from the missions feature (or a shared `js/lib/`), never
by importing a feature. API additions, each small, general and documented in ARCHITECTURE:
- **MVP**: `ctx.placeOnWater(pos, headingRad)`, the water twin of `ctx.placeAirborne`, to start or
  resume at any dock; `aircraft.setCrew(kg)`, so work flies the pilot alone (80 kg, not the default
  160) and boards passengers as `fixed` loads.
- **Later**: performance hooks on `sim.aircraft` (`maxTakeoffMassKg`, `liftScale`, `thrustScale` above
  1, `dragScale`, water crash limits; the take-off estimate reads them) for W11; site buildings by tier
  on `chunk:add` through `sim.world.add` with a ground check (W9); the career rolls `wind.roll(rand)`
  from its own seeded series so a resume continues the journey's weather; boards built incrementally
  (a few chunk searches per frame) with known sites cached in the save, since `cabinsWithin` over 10 to
  15 km is a few hundred searches.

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
- Both are selectable in the menu and usable as **job modifiers** ("medevac in fog"). Work mode's
  game clock (1.2, rule 4) drives this sun once both exist; dusk and night work stays later (W18).

### 1.5 Missions and character
- **Sightseeing**: a passenger scored on smoothness (g, bank, sink rate), not speed.
- **Search and rescue**: a vague tip ("smoke somewhere north of Raven Sound"); find and land.
- **Engine failure**: dead-stick glide to the nearest usable water.
- **Short lake**: get in and out of a small tree-ringed lake with a load.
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
`task:complete`, `task:fail`, `result:show`, `takeoff(info)`, `touchdown(info)`, `crash(info)`, `reset(info)`, `rewind(info)`,
`chunk:add(rec)`, `chunk:remove(rec)`, `menu:open`, `menu:close`, `tasks:changed`,
`service:added`, `features:ready`.
Features may emit their own, namespaced: `landing:graded`, `cabin:discovered`,
`job:accepted`, `job:done`, `job:lost`, `career:money`, `wind:changed`, `time:changed`, `weather:changed`,
`debrief:ready`.

### 4.3 Services
`sim.provide(name, api)` registers; `sim.service(name)` returns the api or `null`.
Callers must handle `null`.

| Service | Owner | Interface |
|---|---|---|
| `wind` | wind | `level()` → `'off'|'easy'|'real'` (Wind setting); `waves()` → `'easy'|'real'` (Waves setting); `roll(rand)` new conditions for a flight; `override({ speedKt, fromDeg, gustKt })` and `clearOverride()` for missions (ignored when level is off); `report()` → `{ speedKt, fromDeg, gustKt, calm }`; `forecast()` → what the pilot was told; `sampleAt(pos, out)`; `addWindsock({ x, z, y })` → `{ object, position, remove() }` a windsock on a pontoon (no `y`) or on a post on the ground; `windsocks()`. Details: ARCHITECTURE 4.12 |
| `atmosphere` | atmosphere | `time()` hours 0–24; `setTime(h)`; `setRate(gameHoursPerRealHour)`; `weather()`; `setWeather('clear'|'haze'|'overcast'|'fog')`; `daylight()` 0..1; `minutesToDark()`; `override({ time, weather, rate })`, `clearOverride()` |
| `aircraft` | aircraft | `level()` → `'off'|'real'` (Fuel & weight setting); `load({ kg, label, fixed })`, `unload(part)` → what came off; `payload()`; `fuel()` → `{ kg, capacityKg, enduranceMin, ... }`; `refuel(kg)` → kg added; `setFuel(kg)`; `failEngine({ reason })`, `restoreEngine()`, `engine()`; `takeoffRun()` → metres estimate for current weight, flaps and wind; `takeoffOutlook()` adds the water ahead. Details: ARCHITECTURE 4.13 |
| `flightlog` | flightlog | `entries(limit)`; `totals()`; `lastLanding()` → grade info; `record({ type, title, detail, time, data })` for other features' entries. Listens to core events, grades every landing, emits `landing:graded`. Details: ARCHITECTURE 4.14 |
| `wildlife` | wildlife | `enabled()`; `vessels()`, `whales()`, `birds()` → positions and kinds; `nearest(kind, pos)`; `counts()`; `spawn(kind, options)` to place one by hand (tests, screenshots, missions), `remove(id)`, `clearSpawned()`. Details: ARCHITECTURE 4.16 |
| `debrief` | debrief | `last()` → the last crash's debrief `{ known, cause, situation, heading, lines, atImpact, timeline, recipe }` or null; `summary()`. Details: ARCHITECTURE 4.17 |
| `career` | career | W1: `cabins()` the discovered cabins (records with `name`, `discoveredAt`); `nearestCabin(pos)` → the nearest discovered one with `distanceM`; `isDiscovered(id)`; `cabinName(cabinOrId)` for any cabin; `berthed()` → the cabin whose berth the aircraft sits at; `whenLoaded()`. W2: `started()`, `working()`; `money()`; `earn(amount, reason)`; `spend(amount, reason)` → boolean; `clock()` → `{ hours, hourOfDay, day, text }`; `job()` the job in the one slot; `dock()` the dock the aircraft sits at; `board(dockId)` → Promise of `{ dock, open, gone }`; `accept(jobId)`; `unload()` → the pay slip; `dropJob()`; `slips()`; emits `job:accepted`, `job:done`, `job:lost`, `career:money`. W3: `economy()` → `'relaxed'` / `'standard'`; `pump()` → `{ sells, usdPerKg }` at this dock; `buyFuel(kg)` → `{ kg, usd }`; `range()` → km to the reserve; `boatOffered()`; `callBoat()` → `{ kg, usd }`; `costs()` the ledger (km and take-offs, totals and since the last inspection); `plan(jobId?)` the plan screen's model; pay slips gain `fuel` and `netUsd`, `career:money` reasons `fuel` and `boat`. Details: ARCHITECTURE 4.18, 4.19 and 4.20 |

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
- `sim.ui.toast(text)`, `sim.ui.banner(title, { text, kind, seconds })` (short-lived centre
  message), `sim.ui.action(label, fn, owner)` (the shared action button; one action per owner),
  `sim.ui.resultNote(owner, content)` (a note on the result screen, added on `result:show`).
- `sim.map.addLayer(draw(g, view))` to draw on the nav map; `view.project(x, z)` is the
  world-to-map projector. Returns a remove function.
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
| 1 | Wind core: Wind Off / Easy / Real, Waves Easy / Real, gusts, terrain effects, on-water handling, HUD read-out | wind to fly in | done: the windsock floats beside the start; windsocks at docks and cabins and drifting fire smoke are still to do |
| 2 | Cabins: placement that finds usable shores, cabin on a slope, dock and berth, glow at dusk, map marks | cabins in the world | on main |
| 3 | Aircraft systems and logbook: Fuel & weight Off / Real, cargo, engine failure, take-off read-out, landing grades, logbook | weight and fuel matter; every landing graded | on main |
| 4 | Rendering groundwork: sun, sky, fog and sea surface adjustable at run time | nothing visible yet | first step on main; the rest in progress |
| 5 | Wind on the water: streaks, whitecaps, calm lee, glassy water | read the wind from the water | |
| 6 | Weather and time of day: moving sun, dusk, fog banks, overcast | atmosphere and a clock | |
| 7 | Missions: scenic flight, search and rescue, dead stick, short lake | four new missions | on main |
| 8 | Living world: boats, ferries, whales, birds; Traffic & wildlife On / Off | a world that is not empty | on main |
| W1 | Work mode (1.2), MVP, S. Cabins with names and discovery: names from ids, land and taxi up to discover, kept between sessions, names on the nav map, `career.cabins()` / `nearestCabin()`, cabins found in the logbook. Needs: none | exploring has a point; the coast gets places | on main |
| W2 | Work mode, MVP, M. Shell and first jobs: the continuous `career` task, save anywhere and resume where you were (`ctx.placeOnWater`, `aircraft.setCrew`), money, a board at every dock with supply runs and passengers (fare only), accept, load, fly, UNLOAD, pay slip, the work game clock (runs with flight, shown on the board; `atmosphere` drives it later), jobs leaving the board when their time runs out, one slot. Needs: W1 | the core loop: earn by flying dock to dock | on main |
| W3 | Work mode, MVP, M. Fuel, costs and the plan screen: fuel priced by place, fuel and cargo kept between jobs, upkeep per km and take-off, take-off checks here and at the destination, trip fuel and reserve, range ring, emergency fuel by boat; Work economy Relaxed / Standard. Needs: W2 (at Fuel & weight Off: weight only) | every flight is a decision; money has somewhere to go | on main |
| W4 | Work mode, M. Hangar I: mods with no physics hook (radio, GPS map, aux tanks, stretcher, hatches, comfort interior, paint, overhaul); inspections by take-offs and km. Needs: W3 | first things to buy | |
| W5 | Work mode, M. Job variety I: mail rounds, medevac (smooth, direct, gentle landing), passengers with comfort tips, stacking jobs. Needs: W2 (W4 for the stretcher) | variety and skill in every job | |
| W6 | Work mode, M. Risk: damage from hard landings and crashes (from the debrief), repairs and tow to the nearest dock, reputation loss, insurance, overdraft, Rewinds in work Free / Paid / Off, Regulations. Needs: W3 | stakes; landings matter in money | |
| W7 | Work mode, M. Reputation, clients, regulars, contracts; ratings through the missions as check rides. Needs: W5 | relationships; skill-gated work | |
| W8 | Work mode, S. Company screen and network chart, suggested goals. Needs: W2 (better after W9) | see what you built | |
| W9 | Work mode, L. Living settlements: kinds, tiers, growth by deliveries, need-based pay, regions with names and stars; first on the map and board, then buildings in the world. Needs: W7, site buildings API | the world responds | |
| W10 | Work mode, L (two M). Job variety II: fresh catch (boat rendezvous, market prices), tours, lake camps, air drops, fuel hauls and own depots. Needs: W9, `planners` service | every existing system becomes work | |
| W11 | Work mode, M. Hangar II, performance mods: propeller, STOL kit, bigger floats, gross weight, autopilot, scoop kit, turbine. Needs: core hooks on `sim.aircraft`, take-off re-calibration | mods you feel in the air | |
| W12 | Work mode, M. Events by jobs flown, no calendar: storm backlogs, ferry relief, search and rescue call-outs, fire contracts, festivals, fish runs. Needs: W9, W10 (fire: water bomber as a model) | reasons to fly somewhere new | |
| W13 | Work mode, S. Weather jobs: fog and low-cloud conditions on the board and the slip, fog-bound boats making work. Needs: piece 6 (weather half) | weather matters | |
| W14 | Work mode, S. Wind and sea at docks: conditions bonus from measured wind and sea, exposed docks rough on windy days, too-rough advisories. Needs: piece 5, rest of piece 1 | reading the water pays | |
| W15 | Work mode, S. Engine failures Off / Rare and wear by take-offs and km. Needs: W4, W6 | maintenance means something | |
| W16 | Work mode, M. Bases and community projects (dock light, cold store, clinic). Needs: W9 | big goals at the top | |
| W17 | Work mode, L. A second, bigger aircraft, switched at a base. Needs: W16, per-aircraft physics | the long-term purchase | |
| W18 | Work mode, later and only if wanted: dusk and night work (lights, dusk rating) once a time-of-day piece is worth it; own-account freight; external loads. Needs: piece 6 (time of day) for dusk | | |
| 10 | Integration: jobs with load, fuel, weather and wind modifiers; balance | features that feed each other | |
| 12 | Rewind 30 s after a crash (1.6) | train a failed landing again at once | on main |
| 13 | Crash debrief (1.6) | know why it crashed | on main |
| 14 | Realistic drag and propeller | glides and slows like a floatplane | on main |
| 15 | Elevator trim, Auto / Manual | fly any speed hands-off | on main |
| 16 | Smooth frames: no hitches when turning, adaptive resolution | steady frame rate on phones | on main |
| 17 | Crash debrief, full: facts vs targets, timeline, how to do it next time | learn from every crash | on main |
| 11 | Final review: correctness, code quality, play-through on phone and desktop sizes | | |

Rows W1 to W18 replace the former piece 9 (Career); they are the work mode of 1.2 in phases. W1 to
W3 are the minimum viable work mode. Sizes: S a few days, M about a week, L more. W4 and W5, and W6
and W8, can be built in parallel. Piece 10 stays as the pass that balances the features against each other.

Small fixes made between pieces (closable banner, tilt centring, control switch on resume,
offline-tool conflict check) went to `main` with the next squash.

## 6. Definition of done
- Wind Off reproduces the old flight behaviour.
- All tests pass; every mission, old and new, starts and can be completed in the harness.
- No console errors in a ten-minute scripted session.
- Works offline after first visit (precache complete).
- Code follows section 2.
