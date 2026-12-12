# Fjord Floatplane: Work mode (career) design

> **Superseded.** The owner asked for a much simpler work mode: choose a job, fly it, get paid, buy
> upgrades or a different plane. What is built is described in `docs/PLAN.md` section 1.2 and
> `docs/ARCHITECTURE.md` section 4.18. This file is kept as history only: nothing below is a plan, and
> the clock, expiring jobs, fuel prices, upkeep, plan screen, reputation and settlements it describes
> were removed or never built. The aircraft service's `estimateRun` and `takeoffOutlook`, and the missions'
> `lake-model` and `departure-model`, which the text below builds on, went with the short lake mission
> (ARCHITECTURE 4.13); the missions named here are now jobs and events of the one work game (PLAN 1.5).

> Design notes behind PLAN §1.2. Where they differ, PLAN §1.2 and its Decided list win (a game
> clock, but pay per job and no penalty for being slow; jobs left on a board expire on the clock,
> urgent ones fast; crash = reputation + repairs). Notes below marked "Dropped: no clock" were
> written before the owner allowed a clock: read them as "no deadlines or time pay", not "no clock". Parts the decisions overrule are marked
> "(Dropped: ...)" or "(Changed: ...)" below; section 14 records each decision.

Status: discussion draft. Nothing here is implemented. It extends PLAN.md §1.2 (cabin network and
career) and piece 9/10 of the status table, and it follows the engineering rules in PLAN §2,
especially rule 11 (every difficulty is a menu option, Off is truly off, defaults are gentle) and §5
(small, independently mergeable pieces).

Working title in the game: **Work** (menu tab "Work", the company is the player's own one-aircraft
air service). "Career" is used below as the technical name (`career` feature and service, as PLAN
already reserves).

Contents
1. What the game already gives us
2. The pitch and the three loops
3. A flight as a decision
4. Job types
5. Economy
6. Progression and spending
7. The living coast (world loop)
8. Failure and risk
9. Difficulty options (rule 11)
10. UI on a phone
11. Persistence and coexistence with the missions
12. Technical shape (feature, services, API extensions)
13. Phasing
14. Open questions for the owner
Appendix A: worked numbers. Appendix B: names and tone.

---

## 1. What the game already gives us

The career should be built mostly out of parts that exist; most of the new work is bookkeeping,
UI and a few world models.

| Exists | What the career gets out of it |
|---|---|
| Cabin records (`sim.world.cabinInChunk`, `cabinsWithin`): stable `id`, dock, berth, approach lane (`openWaterM`), straight water through the approach (`runwayM`, at least 700 m), `shelter` 0..1 | Every cabin is a client and a destination with known difficulty: exposed (low shelter: wind and waves) or tucked away, long or short lane. About one cabin per 11 km² of coast, five within 4 km of home. Deterministic, so a save can keep ids. |
| `aircraft` service: cargo with labels, `fixed` loads (passengers), unload by label, fuel burn with power, refuel, `estimateRun(facts)` and `takeoffOutlook()` (both removed since), MTOW 2310 kg, hold 600 kg, tank 260 kg, low fuel warnings | The load sheet: fuel against payload against water length, computed by the game's own calibrated estimate. Partial unloads at each stop of a round. |
| `flightlog`: landing grade A–F with facts, logbook, `record()` | Pay bonuses and penalties for landing quality, damage after hard landings, a logbook entry per job. |
| Scenic `comfort-model` (g, bank, vertical speed, roll/pitch rates, stall, landing) | Passenger comfort and tips, medevac patient care. |
| Scenic `sights-model` (peaks, narrow fjords, islands, sea cliffs) | Sightseeing routes from lodges. |
| Rescue `search-model` + `tip-model` (vague tips, smoke, skiff, line of sight) | Search and rescue call-outs as world events. |
| Short lake `lake-model` + `departure-model` (lakes, sure load, climb-out) | Scientist camps on lakes: the "can I get out with this load" puzzle as a paid job. |
| Dead stick `glide-model` | Engine-out and out-of-fuel outcomes; the "nearest landable water" hint. |
| Water bomber (core task `fire`: scoop on the step, drop with an impact prediction) | Fire-season contracts; air drops of parcels. |
| `wildlife`: fishing boats with routes, ferries on crossings, whales, birds; deterministic per 2 km cell | Rendezvous with a fishing boat at sea, ferry-relief shuttles, whale-watching (with a distance rule). |
| `wind`: Off / Easy / Real, `forecast()`, `report()`, terrain shelter; Waves Easy / Real | A forecast on the job board, conditions bonuses, exposed docks on windy days. |
| `debrief`: why it crashed, with measured facts | Damage and insurance assessment in words the player already knows. |
| Rewind 30 s | A difficulty question for the career (section 8). |
| `atmosphere` service (planned, stub today) | (Changed: no career clock; weather jobs only) The career clock, dusk deadlines, fog days. |
| UI: menu sections (tabs), HUD slots `left` / `top-center` / `bottom-left`, banner, toast, action button, result notes, nav map layers, settings | Every screen in section 10 fits these extension points. |

Two things the world does **not** give, which shape the design:
- **Cabins are never short.** Every cabin has at least 700 m of straight water, more than the take-off
  run at MTOW with flaps. So short-field drama must come from *other* places: lakes (lake-model),
  tight coves, rescue sites, sea pickups, heavy loads in a tailwind, rough water at exposed docks.
  Changing the cabin rule is a save-format change (ARCHITECTURE gotcha 1), so the career adds new
  site kinds (lake camps, sea pickups) instead of making cabins tighter.
- **Fuel range is huge relative to a phone session.** A full tank is about 3 h 10 in cruise (about
  600 km); a typical job burns 5 to 10 kg. So fuel is mostly a **weight and money** decision per job,
  and becomes a **range** decision only because the career keeps the aircraft's fuel between jobs and
  sessions, the player carries little fuel to carry more cargo, and a legal reserve is required
  (section 3). This is a feature, not a problem: it is exactly the real bush-flying trade-off.

---

## 2. The pitch and the three loops

**Pitch.** You own one tired floatplane and a dock in town on an endless fjord coast. Cabins,
fish camps, lodges and research stations along the shore need things carried: groceries and
propane, mail, people, fish on ice, a patient, a crate of drill cores from a lake that is almost too
short. Every job is a short flight with a real decision before it (how much fuel, how much load, which
way out of the cove, fly now in the gusts or wait) and a craft to it (a smooth ride, a soft landing, a
neat docking), and pays by how well it went. The money buys fuel, repairs and modifications that open
new kinds of work: a STOL kit for the lakes, lights for dusk, a stretcher for medevac, a scoop for the
fire season, more tanks to reach further. The places you serve grow: a lonely cabin becomes a
homestead, a lodge, a hamlet with its own fuel pump, and asks for more and better-paid work, which
pushes you further along the coast to the next unknown sound. In the long run you build a network:
depots, a second base, a bigger aircraft, a coast that knows your call sign.

### 2.1 Minute to minute (in a job, 3 to 8 minutes)
1. At a dock: look at the board (3 to 6 jobs), pick one or stack two that go the same way.
2. Load sheet: fuel to buy, cargo and passengers aboard, the take-off check here and at the
   destination, the forecast. Press **Go**.
3. Taxi out, take off (the take-off read-out is already in the HUD), fly the leg; the passengers
   feel every jolt. (Dropped: no clock: the fish lose quality with every minute, the deadline counts down.)
4. Read the destination: exposed or sheltered, the wind on the water, the approach lane; land.
5. Taxi to the berth and stop: **UNLOAD** on the action button, the pay slip comes up.
6. The board of *this* dock is now in front of you: the next job starts where the last ended.

### 2.2 Session (15 to 40 minutes, or one game day)
- A session is a handful of jobs that drift along the coast. Natural breakpoints at every dock
  (autosave). (Dropped: no clock) A *day* gives a shape: morning mail, midday tourists, the fish run in the afternoon,
  get home (or to a cabin to stay overnight) before dark.
- Each session ends with something banked: an upgrade bought, a settlement tier reached, a rating
  earned, a new region opened, a contract signed. Target: at least one visible step per 30 minutes.

### 2.3 Long term (hours to weeks)
- **Capabilities**: modifications, ratings, a second aircraft: new job types become possible.
- **The network**: settlements grow from service; depots and bases make far regions reachable;
  reputation per region and per client turns one-off jobs into contracts.
- **Goals the player sets**: "bring Heron Arm to a hamlet", "open the north", "buy the big one",
  "fire season without a miss". Suggested goals appear as optional company objectives (not quests).

```
          +--------------------- the coast responds -------------------+
          v                                                            |
  job board at this dock --> plan (fuel / load / weather) --> fly --> deliver --> pay slip
          ^                                                            |     |
          |                       money -> fuel, repairs, mods, depots |     +--> settlement grows
          +---- new job types <- ratings, mods, reputation, regions <--+          (more & better jobs)
```

---

## 3. A flight as a decision

Each job should put two or three of these against each other. The load sheet (section 10) shows the
numbers; the decision is the player's.

| Lever | What pulls against it | How the player sees it |
|---|---|---|
| **Payload** (paid kg) | MTOW 2,310 kg: empty 1,560 + pilot 80 leaves 670 kg for fuel *and* payload; the hold takes 600 | Load bar with MTOW mark; "you can take 430 kg with this fuel" |
| **Fuel aboard** | Each 10 kg of fuel is 10 kg of cargo not carried, and costs money; too little breaks the reserve | Fuel slider: trip fuel + reserve (30 min cruise, about 40 kg) shown as a band |
| **Water length** | Take-off run grows with mass, shrinks with flaps 30 and headwind; lakes and coves are short | Take-off check for origin *and* destination at the planned mass, using `estimateRun` (removed since) and the site's runway or the lake's sure load |
| **Fuel price by place** | Home is cheap, remote caches dear; carrying extra fuel costs payload | Price per kg on each dock card; "fill here for the return?" |
| **Wind and waves** | Exposed docks (low `shelter`) on a Real day: crosswind, chop, a tailwind take-off out of a cove | Forecast on the job card; the dock's shelter shown as a small icon |
| (Dropped: no clock) **Time** | Deadlines (medevac, fish spoilage, before dark), the career clock | Countdown chip in the HUD; "dusk in 1 h 10" |
| **Risk** | Pay for harder conditions, against damage and reputation if it goes wrong | Risk icons on the card; a conditions bonus on the pay slip |
| **Route** | Stacking jobs pays more per minute but adds stops, weight and the order of unloading matters (last loaded comes off first) | Route line on the map with stop order |

Examples of a real choice:
- *Fish vs fuel*: 420 kg of fish at a camp with no fuel; you have 70 kg aboard and the town is 18 km
  away (about 8 kg plus 40 reserve). Take all the fish and go straight, or leave a crate to keep a fat
  margin? (Dropped: no spoilage) The fish lose 2% a minute in the sun.
- *Two trips or one*: the lake camp offers 380 kg of cores; the sure load out of that lake is 260 kg
  (lake-model). Leave crates and come back (paid per kg delivered, two take-offs), or try with flaps
  30 on the long diagonal into the wind?
- *Wait or go*: gusts to 22 kt at an exposed dock (shelter 0.2), a tour of nervous first-timers. Fly
  the job now with a 20% conditions bonus and risk the comfort tip, or take the mail round in the
  sheltered sound first and come back when it eases (`wind` drifts during a day).

---

## 4. Job types

Every job has: client (and client kind), origin, destination(s), load (kg, seats, label, `fixed` or
leavable), (Dropped: no clock) deadline (none, soft, hard), conditions it was posted with, requirements (mods, ratings),
base pay and the bonuses that can apply. Fourteen types follow, ordered roughly by when they unlock.
"Reuses" names existing systems (missions' models would be reached through a service or a shared
module, never by importing another feature: section 12).

### 4.1 Cabin supply run (start)
- **Does**: carry groceries, propane bottles, building materials from a dock to a cabin; taxi to the
  berth, unload.
- **Skill**: load to the limit without breaking the reserve; land at exposed docks; a gentle docking.
- **Pays more**: weight times distance, remote and exposed cabins, a cabin that has not been served
  for a while (its need is high).
- **Reuses**: cabin records (berth, approach), `aircraft.load/unload`, the supply-run docking check,
  landing grade.

### 4.2 Water taxi: passengers (start)
- **Does**: fly people between cabins and town: weekenders, a carpenter with tools, anglers with
  rods and a cooler, a family with too much luggage.
- **Skill**: a smooth ride (comfort score), a soft landing. (Dropped: no clock) being on time.
- **Pays more**: a fare plus a **tip** from comfort and the landing; nervous passengers (lower
  tolerance) tip more for a smooth ride; a group fills the seats (weight).
- **Reuses**: scenic `comfort-model` with per-passenger tolerance, `fixed` loads (people are never
  offered to leave behind), luggage as leavable cargo ("leave the cooler?").

### 4.3 Mail round (early)
- **Does**: a chain of 3 to 5 docks, a small sack for each (5 to 30 kg), sometimes outgoing mail to
  pick up; finish where it began or at the post hamlet.
- **Skill**: routing the stops (the map suggests an order; a better one earns the round bonus), quick
  turnarounds, many landings in a row (consistency).
- **Pays more**: per stop, plus a round bonus for doing all of them (Changed: and for a route close to
  the shortest; no deadline), plus
  "regular" pay later as a standing contract (section 5.6).
- **Reuses**: `cabinsWithin`, partial `unload({ label })`, landing grades.

### 4.4 Fresh catch (early)
- **Does**: collect fish from a fish camp, or **from a fishing boat at sea** (land beside it in open
  water, come alongside, load), and fly it to the market in town or a hamlet with a cold store.
- **Skill**: heavy loads off rougher water; rendezvous with a moving boat (land ahead of it, into the
  wind, come alongside slowly). (Dropped: no spoilage) speed, since quality falls with time.
- (Changed: no spoilage. Paid per kg at the market's price, which falls as that market fills; a hard
  landing or rough flying bruises a share. See PLAN 1.2.) **Pays more**: kg times quality on arrival (spoilage: a few % per game-minute, faster in the warm
  middle of the day, slower overcast; an insulated-box mod halves it); prices differ by market.
- **Reuses**: `wildlife.vessels()` and `spawn('boat', { to })` for a booked boat; the boat's wake;
  `aircraft.load`; the take-off outlook on open water.

### 4.5 Medevac (needs Stretcher kit, a rating later)
- **Does**: a call comes in (board or, with the radio, in flight): an injured person at a cabin.
  Fly there, load the patient and a companion (fixed), fly to the clinic (town, or a village with
  one), dock.
- (Changed: no clock. Paid for a smooth, direct flight and a gentle landing: comfort, landing grade,
  directness = direct distance / distance flown. See PLAN 1.2.)
- **Skill**: speed *and* smoothness at once (the patient's comfort is scored like a passenger with a
  low tolerance), landing at whatever dock that cabin has in whatever conditions; dusk.
- **Pays more**: paid by the health service (good pay, big reputation), bonus by time, no penalty for
  a late arrival beyond losing the bonus; turning a call down costs nothing but a little reputation.
- **Reuses**: comfort model, deadline chip, cabin records, flight log.

### 4.6 Sightseeing tours (needs a lodge or a tour client)
- **Does**: take tourists from a lodge round two to four named sights (summit, narrow fjord, island,
  sea cliff) and back; some tours want a **whale pass**.
- **Skill**: show each sight low enough (as the scenic mission), keep comfort; the whale rule: stay
  outside a set distance and above a set height (a realistic wildlife code); the tourists still want
  to see them (the window between too far and too close is the skill).
- **Pays more**: comfort tip, (Dropped: no clock) golden hour (with the atmosphere service), whales seen without
  disturbing them; a quiet-propeller mod adds a little to lodge reputation.
- **Reuses**: `sights-model`, `comfort-model`, `wildlife.whales()` and `nearest('whale')`.

### 4.7 Lake camp: scientists and their cores (needs a Short-field rating or the STOL kit)
- **Does**: two-part job. Part 1: fly a team with gear (heavy, fixed people plus leavable gear) into
  a small lake and drop them at the buoy. Part 2 ((Changed: posted after a few other jobs, not a game day) a game day or more later, posted to you first): fly
  back in, load the cores, get out.
- **Skill**: the short lake puzzle: water length, flaps 30, the lowest way out, how much to take;
  leaving crates for a second trip is legitimate and paid by kg delivered.
- **Pays more**: per kg out, a premium for one-trip extraction, conditions.
- **Reuses**: `lake-model` and `departure-model` (sure load, climb-out), `estimateRun` (all removed since), the unload
  prompt, `takeoffOutlook`. The lake camp is a new site kind (section 7.2), not a cabin.

### 4.8 Survey and photo lines (needs a Camera hatch)
- **Does**: fly a set of straight lines at a set height over a stretch of coast or a valley: "chart
  the shoreline of Kestrel Reach", "photograph the avalanche slope", "forest inventory".
- **Skill**: precise, steady flying: heading within a few degrees, height within 50 ft, wings level,
  no slips, for 60 to 90 s per line (the trim, and later an autopilot mod, help); turning onto the
  next line neatly; terrain at the end of a line in a valley.
- **Pays more**: per good line (re-fly a bad one), steadier than required, calm air is easy, gusty is
  paid as conditions.
- **Reuses**: gates and rings (`addGate`, `addRing`) as the line's start and end, `sim.plane` attitude,
  terrain probes; a new `survey-model` scores the line.

### 4.9 Air drop (needs a Drop hatch, cheap)
- **Does**: drop a parcel (medicine, a part for a generator, a radio battery) to a cabin that cannot
  be reached by water today (ice in a lake in spring, a storm surge at its dock) or to a hiker camp
  on a ridge; no landing.
- **Skill**: a low, slow, steady pass into wind; the release point, as the water bomber's drop.
- **Pays more**: miss distance, the parcel surviving (speed and height at release).
- **Reuses**: the water bomber's impact prediction and drop effect (ported to a pure model), wind.

### 4.10 Fuel haul and cache (early; also how the player builds depots)
- **Does**: carry drums (about 90 kg each) to a remote cabin or lake camp to stock a cache, for a
  client or for the player's own depot (section 6.5).
- **Skill**: maximum weight; planning the return with little fuel aboard (you may not burn the
  client's drums; your own you may).
- **Pays more**: distance, remoteness; for an own depot it pays in cheaper fuel later.
- **Reuses**: `aircraft.load/refuel`, the fuel price map.

### 4.11 Ferry relief (event)
- **Does**: when a ferry is laid up (event), shuttle passengers across its crossing, as many runs as
  you like before the evening. (Changed: a fixed number of people waiting; no evening.)
- **Skill**: fast short hops: a take-off, a circuit, a landing, a docking, repeat; consistency.
- **Pays more**: per passenger delivered, landing grades; high demand, so it is a burst of income.
- **Reuses**: `wildlife` ferry crossings (both ends known, open water between), cabin-style berths
  added at the two ferry ramps.

### 4.12 Search and rescue (event, paid by the coastguard)
- **Does**: as the rescue mission: a vague tip, smoke or a flare, find, land, pick up, fly them out.
- **Skill**: searching (reading the coast, sector by sector), landing at an unprepared site.
- **Pays more**: a fixed fee, (Dropped: no clock) a time bonus, big reputation across the region; turning it down costs
  nothing.
- **Reuses**: `search-model`, `tip-model`, the smoke and party views.

### 4.13 Fire season contracts (needs the Scoop kit and a Fire rating)
- **Does**: a contract for a fire that day: scoop on the step from the nearest suitable water, drop on
  the head of the fire, repeat until it is out or the day ends.
- **Skill**: scooping (holding the step above 41 kt, the right length of water), the drop, terrain and
  smoke; the fire grows if you are slow (later: wind pushes it).
- **Pays more**: per effective drop, a bonus for putting it out. (Dropped: no clock) standby pay for being nearby.
- **Reuses**: the water bomber task (`addFire`, scoop and drop) as a pure model inside the career, or
  started as a sub-task (section 12).

### 4.14 Charter (mid game)
- (Changed: a booking of several legs, paid per leg plus a booking fee; no half day, no waiting, no
  golden hour.)
- **Does**: a client books the aircraft for half a day: an inspector visiting four cabins, a film
  crew wanting a low pass along a cliff at golden hour, a nurse doing rounds, a surveyor who waits at
  each stop. Several legs with waiting in between (the clock jumps while you wait at the dock).
- **Skill**: all of the above in one booking; the client's mood carries across the legs.
- **Pays more**: a day rate plus per-leg bonuses; repeat bookings from a happy client.
- **Reuses**: everything above; it is a sequence of the other job kinds.

### 4.15 Later candidates (not in the first set)
- **External load**: a canoe or lumber strapped to the float struts (needs a rack): more drag, a
  yaw to one side, a lower cruise speed (needs a small physics hook: extra drag and yaw moment).
- **Post-storm check**: fly past a list of cabins low and slow after a storm and report; drop
  supplies to the worst one.
- **Island relief**: crew change at a lighthouse island (an island from `sights-model`) where the
  only berth is a mooring buoy in the swell.
- **Own-account freight**: buy goods in town and sell them to settlements at their need price (a
  trading layer; only if the owner wants one, section 14).

---

## 5. Economy

All numbers are starting points for balance (Appendix A shows the arithmetic). The unit is a plain
dollar sign; the goal is that a job is worth a few hundred early and about a thousand late, and the
first modification costs about ten jobs.

### 5.1 Money in: the pay formula
```
base     = typeBase + ratePerKm[type] * distanceKm * loadFactor
           loadFactor = cargo: kg / 100;  passengers: seats (fare per seat)
pay      = base
           * repMultiplier(region, client)            0.85 .. 1.30
           * needMultiplier(destination)              0.9 .. 1.4 (long unserved, or small and growing)
         + (Dropped: no clock) onTimeBonus             up to +20% (hard deadlines), late: soft -2%/min, hard: 0
         + qualityBonus                                landing grade A +10%, B +5%, C 0, D -5%, F (crash) no pay
         + comfortTip   (passenger jobs)               up to +25% by comfort score
         + conditionsBonus                             measured, not the menu setting:
                                                       mean wind at destination > 12 kt +10%, > 20 kt +20%,
                                                       sea state moderate +10%, (Dropped) dusk +15%, fog +25%
         + extras by type                              per stop, per good survey line, per kg delivered
```
- **Conditions are paid for what was actually flown** (the wind report at the landing, the sea state,
  daylight), so turning Wind to Real does not by itself pay more, and calm days on Real pay like Easy.
  Players who want harder flying find the better-paid jobs naturally; nobody is pushed off the gentle
  defaults.
- **Partial delivery is paid pro rata** (cargo left behind, mail stops missed), except passengers.
- **No pay for a crash with the load aboard**; the load is lost or damaged (section 8).

### 5.2 Money out: costs
| Cost | How | Why it is there |
|---|---|---|
| **Fuel** | Bought at docks that sell it; price per kg by place: town $3.0, hamlet with a pump $3.6, remote cache $5 to $6, own depot cost price plus the haul; emergency delivery by boat $12/kg + $150 | The main per-job cost (5 to 15% of pay). Makes *where* you refuel a decision. At Fuel & weight Off: free and nothing to buy. |
| **Upkeep** | (Changed: per km flown and per take-off, about $0.5/km + $5) Per flight hour (engine reserve, oil, wear), deducted on the pay slip: about $90/h for the starting aircraft | Honest operating cost; scales with the aircraft, a natural brake on runaway wealth. |
| **Inspections** | (Changed: every 60 take-offs or 1,500 km) Every 25 flight hours an inspection ($400) at a base or the town; overdue: a warning, then (Realistic) jobs from careful clients stop | A rhythm that brings the player home now and then; never a surprise. |
| **Damage repairs** | From hard landings (grade D with sink over 600 ft/min: float check $150 to $600) and crashes (section 8) | Makes landings matter in money, not only in letters. |
| **Insurance** | (Changed: a premium of about 4% on each pay slip) Optional, per game day (about 2% of the aircraft's value per 10 days); pays crash repairs less an excess | A choice: steady small cost or rare large ones. |
| **Dock fees** | None at cabins; overnight mooring in a hamlet or village $20 | Kept tiny on purpose: fees with no decision are bookkeeping. |

Rewinds: whether they cost anything is a difficulty option (section 8.3).

### 5.3 Reputation
- **Per region** (section 7.4) and **per client kind** (cabin owners, the fish co-op, lodges, the
  health service, the research institute, the forest service, the coastguard).
- Earned by (Dropped: on-time) undamaged, comfortable deliveries; lost by no-shows (accepted and not done),
  damage, crashes with people aboard, frightened passengers. Declining a job never costs reputation
  (except a little for medevac and SAR declined while you were nearest).
- **Effects**: pay multiplier; which jobs the board shows (better clients ask for you); contracts;
  settlements' willingness to let you build a depot; discounts at the pump of a hamlet you built up.
- Shown as stars (0 to 5) per region and per client in the company screen; never a hidden number
  that blocks the player without telling why.

### 5.4 Avoiding grind
- **Every job is short and different**: the board always mixes kinds, distances and difficulties; no
  job type appears more than twice on one board.
- **The board points ahead**: one or two jobs on each board are visibly locked ("needs STOL kit",
  "needs Dusk rating") with their pay, so the next purchase has a concrete reason.
- **Upgrades are felt**: every modification changes how the aircraft flies or what it can carry,
  measurable on the load sheet (take-off run, payload, range).
- **Prices step up with capability**, not with time: harder places pay more (Changed: per km flown) per minute flown, so a
  better pilot with a better aircraft earns faster without a level grind.
- **Contracts and regulars** (5.6) give a steady base so a session is never a hunt for any job.

### 5.5 Avoiding runaway wealth
- **Upkeep and insurance scale** with the aircraft and the company (bases, depots each have a small
  daily cost; Changed: a small fee per pay slip, no days).
- **Demand is finite**: a settlement's needs fill up when served; repeating one lucrative route
  lowers its pay (need multiplier falls toward 0.9) and raises it elsewhere. Money keeps flowing only
  by serving the coast broadly, which also grows it.
- **Big, meaningful sinks** at the top: a second aircraft, bases, depots, community projects
  (fund a dock light, a cold store, a clinic: they change the world, section 7.3).
- **No passive income in the first version** (no hired pilots, no idle earnings): money comes from
  flying. (Decided: none for now.)
- **No compound interest and no trading arbitrage loops** in the first version.

### 5.6 Contracts and regulars
- **Regulars**: named people at a cabin who book you again (procedurally named, a line of text
  each: "Ingrid at Loon Cove, ceramics to town every few days"; Changed: every few jobs). They remember the last ride ("last
  time was smooth; she asked for you").
- **Standing contracts** (reputation 3+ with a client kind): "Raven Sound mail, every morning, 5
  stops, $X per round plus a weekly retainer". Missing a round costs the retainer, not more.
  (Changed: a set of rounds, the next posted after every few other jobs, a bonus for the full set.)
  A contract is a promise to a place; it makes the network feel like yours.
- **Exclusive deals** later: the fish co-op sells you fuel at cost at its camps while you carry its
  fish.

---

## 6. Progression and spending

Three kinds of progress, deliberately separate:
- **Money** buys equipment, fuel, repairs, infrastructure.
- **Ratings** are earned by flying (skill gates), never bought.
- **Reputation** opens clients, contracts and regions.

### 6.1 Modifications to the aircraft
Realistic-ish for a Beaver-class single on floats. Each changes a number the game already uses, or
needs one small physics hook (marked **hook**: a new field on `sim.aircraft` read by the physics, 1.0
by default so the golden flights are unchanged; the take-off estimate must take the same factor).

| Mod | Effect in game | Price (start) | Needs |
|---|---|---|---|
| **Drop hatch** | Air drops (4.9) | $600 | |
| **Stretcher kit** | Medevac jobs (4.5); -1 seat while fitted | $1,500 | |
| (Dropped: no spoilage) **Insulated boxes** | Fish spoil at half the rate | $1,200 | |
| **Dispatch radio** | Jobs offered in flight, and boards of docks within 15 km without landing there | $2,000 | |
| **GPS moving map** | Nav map shows names, a fuel range ring and the route; map zoom out to 12.8 km | $2,500 | |
| **Aux tanks** | Fuel capacity 260 -> 380 kg; +12 kg empty mass | $3,000 | `fuelCapacityKg` exists |
| **Three-blade propeller** | Take-off run -8%, quieter (lodge reputation), slightly better climb | $4,500 | **hook**: thrust curve factor |
| **STOL kit** (cuffs, vortex generators, gap seals) | Stall speed -4 kt, take-off run -12%, steeper approaches | $6,000 | **hook**: lift scale / CLmax |
| **Comfort interior** | Passengers tolerate 20% more before losing comfort; premium tours | $3,500 | comfort config |
| **Camera hatch** | Survey jobs (4.8) | $2,500 | |
| (Moved to later: no clock) **Landing and nav lights** | Dusk and night jobs (with the Dusk rating and the atmosphere piece) | $2,000 | atmosphere |
| **Wing leveller / altitude hold** | A simple autopilot for cruise and survey lines (an aid, not a difficulty) | $5,000 | uses the existing autopilot command path |
| **Engine overhaul** | Resets engine wear (6.6) | $8,000 | |
| **Bigger floats** | Rough-water tolerance (the float-break and dig-in limits rise), needed for the gross weight increase; +40 kg empty | $12,000 | **hook**: crash limits on water; MTOW field |
| **Gross weight increase** (paperwork plus structure) | MTOW 2,310 -> 2,450 kg | $9,000 | Bigger floats; MTOW from `sim.aircraft` instead of a constant |
| **Scoop kit** (float scoops, belly tank) | Fire contracts (4.13); +60 kg empty | $15,000 | |
| **Turbine conversion** | Power +25%, empty mass -70 kg, fuel flow +40%, fuel dearer (jet fuel at fewer places) | $45,000 | **hook**: `engine.powerScale` above 1 |
| **Paint and name** | The company name on the tail, colours | $300 | aircraft view hook |

All effects show in the hangar as before/after numbers on the load sheet ("Take-off at 2,300 kg,
flaps 30: 410 m -> 360 m").

### 6.2 Ratings (earned by flying)
Ratings are check rides. The nice fit: **the existing missions become the check rides.** Fly the
mission (in the Missions tab or launched from the Work tab) at a stated standard while a career is
active and the rating is entered in that career's licence.

| Rating | Check ride | Opens |
|---|---|---|
| Commercial passengers | 5 cargo jobs with no landing below C (start of the career) | Passenger jobs |
| Short field | Short lake mission with at least 80% of the load out | Lake camps (4.7) |
| Search and rescue | Search and rescue mission (Dropped: under 8 min), landing B or better | Coastguard call-outs |
| Fire | Water bomber mission, direct hit in two drops | Fire contracts |
| Emergency procedures | Dead stick mission, score 70+ | Required for the Engine failures option (8.4), lowers insurance |
| (Moved to later: no clock) Dusk / night VFR | 5 landings graded B or better after sunset (career, lights fitted) | Dusk jobs |
| Survey | Scenic flight with comfort 90+ (smooth precise flying) | Survey jobs |
| Heavy | (Changed: 150 jobs) 20 h in the career, then a type check in the bigger aircraft | The bigger aircraft (6.3) |

### 6.3 Aircraft
- **Start**: the existing Beaver-class aircraft, worn (a little lower power until the first
  overhaul? an option, see 6.6).
- **Later, optional**: one bigger single-engine floatplane (Otter-class: about 10 seats, 1,000+ kg
  payload, longer runs, higher upkeep) and perhaps a small light one (Cub-class: 1 passenger, very
  short take-off, cheap) for lake and survey work. This needs per-aircraft physics parameters,
  a model and a calibration run of `tools/calibrate-takeoff.mjs`: an L piece, late.
- One aircraft flown at a time; the others wait at a base. Switching is done at a base.

### 6.4 Bases and the town
- **The town** is home (`sim.world.home`): a fuel dock, the market, the clinic, the hangar. The career
  adds a few buildings and a fuel dock there (feature view).
- **A second base**: buy a dock and shed at a hamlet or village you built up (tier 4+). It gives
  inspections and repairs, cheap fuel, overnight stays, a bigger board. It is how the far coast
  becomes practical.

### 6.5 Depots and infrastructure
- **Fuel depot**: at a cabin of tier 2+ with reputation 3+: pay a set-up fee ($1,500), then stock it
  by hauling drums (4.10). Fuel there at cost price plus what the haul cost you. Shown on the map.
- **Community projects** (late, big sinks that change the world): fund a dock light (night landings
  there), a windsock, a longer dock (bigger aircraft), a cold store (a fish market outside town), a
  clinic (medevac destinations closer). Each raises the settlement's growth and pay.

### 6.6 Wear (optional, Realistic only)
- (Changed: wear by take-offs and km, not hours) Engine hours since overhaul raise the chance of a rough-running engine or a failure **only when the
  Engine failures option is on** (8.4). Otherwise wear is only a maintenance cost.

---

## 7. The living coast (world loop)

This is the SimCity/Elite part: the world remembers and responds.

### 7.1 Settlements
Every cabin record becomes a **settlement** with a kind, a tier and needs. The kind is chosen from
the terrain around it (deterministic from its id, so the same cabin is the same kind in every save):

| Kind | Chosen when | Jobs it makes |
|---|---|---|
| Cabin household | default | supplies, passengers, mail |
| Fish camp | fishing-boat cells nearby (wildlife spawn rule), deep water close | fish, fuel, supplies |
| Lodge | a sight within 4 km (sights-model), sheltered | tours, passengers, supplies, charter |
| Research station | a lake within 5 km (lake-model) | lake camps, survey, charter |
| Village (rare, or grown) | the best-sheltered site in a region | mail hub, clinic, ferry, everything |

**Tiers** 1 to 5 (cabin, homestead, lodge or camp, hamlet, village). Each tier adds buildings around
the cabin (a shed, a second house, a fuel pump and sign, a longer dock, lit windows, a boat), more and
better-paid jobs, and new services (a pump at tier 4, mail office, a cold store, a clinic at 5).

**Growth**: deliveries of what the place needs add *prosperity*; prosperity crosses thresholds to
the next tier. Needs refill over time with the population. Neglect slowly lowers prosperity but a
settlement never falls below the highest tier minus one (no punishment spiral). (Changed: no
calendar: needs refill a little with every job flown anywhere; a settlement never loses tiers.)

```
 serve (supplies, mail, people) --> prosperity up --> tier up --> more people, more needs, better pay
       ^                                                                              |
       +------------------------------- more jobs on the board <----------------------+
```

### 7.2 New site kinds the career adds (no change to the cabin rule)
- **Lake camps** (lake-model's lakes: tents and a buoy, no dock).
- **Sea pickups** (a booked fishing boat, a skiff).
- **Ferry ramps** (both ends of a wildlife ferry crossing: berths for ferry relief).
- **Drop zones** (ridges and hiker camps for air drops).

### 7.3 Seasons, days and events
(Dropped: no clock, no calendar. Days and seasons are gone; events are posted by the number of jobs
flown. Fog and weather jobs come with the weather half of piece 6; dusk work is later, if ever.)
- **Days**: the career clock (with the atmosphere service: the sun). A day runs from first light to
  dusk; jobs are posted in the morning and midday; staying overnight at a hamlet or a base starts the
  next day there.
- **Seasons** (every 10 game days, deterministic): spring (supplies after winter, survey, lakes still
  frozen early: air drops), summer (tourists, fire season), autumn (fish run, lakes freezing late:
  last lake extractions are urgent and well paid), winter (short days, fewer jobs, the sea stays open;
  lakes closed). Seasons change demand and the clock; visuals stay as they are unless a later
  rendering piece adds snow.
- **Events** (a few per season, shown on the board and as a banner): a storm front (with Wind on:
  stronger days and a backlog of supplies after it; with Wind Off: only the backlog), a laid-up ferry
  (ferry relief), a fire (fire contract), a missing kayaker (SAR), a festival at a village (passengers
  and tours surge), a fish run (fish camps full), a research expedition (a multi-day charter). Events
  that make flying harder follow the settings (rule 11).

### 7.4 Regions along the endless coast
- The world is cut into **regions** of about 8 x 8 km (64 chunks), each named after its biggest
  water ("Raven Sound", "Kestrel Reach").
- Home's region is known. A neighbouring region is **opened** by discovering a cabin in it (fly
  there, land, taxi up: PLAN 1.2's discovery). A new region starts at reputation 0: small jobs only,
  higher need multipliers (it has been unserved), so it pays to be the first.
- Further regions are reachable in practice through fuel (depots, aux tanks) and bases. There is no
  hard wall: the coast is endless and the limit is logistics.

### 7.5 Other operators
- Recommended: **implicit**. (Changed: a job is taken after the player has flown 3 to 5 other jobs,
  shown on its card; medevac and rescue after 1.) Jobs left on a board expire with a note "taken by another operator",
  and a region the player ignores keeps a slightly lower need multiplier (someone else serves it).
  No AI aircraft to write. (Visible rival aircraft are an open question.)

### 7.6 The network chart
- A full-pane chart in the Work tab: discovered settlements by kind and tier, routes flown (line
  width by trips), depots, bases, regions with their stars, the current position, today's accepted
  jobs. This is the long-term "look what I built" screen.

---

## 8. Failure and risk

(Changed: no game over at any setting; a crash costs reputation and a paid repair, the job and cargo
are lost, no write-off.) Principle: failure costs money, time and reputation, never the save (except on the hardest option),
and the game always leaves a way to keep flying.

### 8.1 What goes wrong and what it costs
| Event | Consequence (Standard) |
|---|---|
| (Dropped: no clock) Late delivery | Lose the on-time bonus; hard deadlines (medevac, fish) pay less as time goes |
| Job abandoned | No pay, small reputation loss with that client; cargo goes back on the next visit |
| Hard landing (grade D, sink over 600 ft/min) | Float check on the slip ($150 to $600); fragile cargo damaged pro rata; passengers' tip gone |
| Crash on the water (floats broken, wingtip) | Salvage by boat ($1,000 to $2,500), repair (20 to 60% of the aircraft value by the debrief's severity), cargo lost, reputation loss (more with people aboard), the aircraft out of service until repaired (a game day; a loaner Cub-class at a cost, or a passenger seat home). (Changed: towed to the nearest dock and repaired there; the journey goes on) |
| Crash into terrain | As above with a larger repair; (Dropped: no write-off) on Owner-operator it may write the aircraft off (insurance pays the value less the excess) |
| Out of fuel | The engine stops (exists); a dead-stick landing (the glide model can show the nearest water as a hint on the HUD); then **fuel by boat** at the emergency price (Dropped: and an hour on the clock). No crash, no game over |
| Overweight take-off | Allowed (the aircraft warns already); on Realistic a ramp check at hamlets can fine it ($250) and the comfort of passengers in a long take-off run suffers |
| Below fuel reserve at landing | Realistic: noted in the log, small fine at a ramp check. Relaxed: nothing |
| Money below zero | An overdraft up to a limit (one aircraft-week of costs), with a daily fee (Changed: a small fee per pay slip); past the limit you can only take paying jobs and buy fuel; repairs are put on credit. (Dropped: no game over) On Owner-operator, going past the limit for 3 days ends the career (the logbook keeps the record) |

### 8.2 Damage from the debrief
The crash debrief already knows the cause and the figures (sink rate, attitude, speed). The career
turns them into a repair estimate in the same words ("Floats: sink 1,150 ft/min. Repair $3,400,
insurance pays $2,400"). No new physics.

### 8.3 Rewind in the career
Rewind 30 s exists and is "always there, a training aid, not a setting". In the career it changes
what a crash means, so the career gets its own option (rule 11 allows it: it is a career setting,
the flight school keeps rewind as is):

- **Free** (default): rewind as in every mission; the job carries on, but the pay slip loses its
  quality bonus and shows "rewound" (no tip, no landing bonus). Training stays painless; mastery is
  still visible in money.
- **Paid**: each rewind costs a fee (like an insurance excess, $150) and the quality bonus.
- **Off**: a crash is a crash (section 8.1). For players who want the stakes.

### 8.4 Engine failures (a new option)
Today engine failures happen only in the dead-stick mission. For the career propose a setting
**Engine failures: Off / Rare** (default Off). Rare: a small chance (Changed: per take-off) per flight hour, raised by engine
wear and an overdue inspection, lowered by an overhaul. It is the player's choice and needs no
rating; the Emergency procedures rating lowers the insurance premium. A failure is never forced
where no water is within glide (the glide model checks), so it stays a skill test, not a lottery.

---

## 9. Difficulty options (rule 11)

The existing global settings stay global and apply to the career as they are: **Wind**, **Waves**,
**Fuel & weight**, **Traffic & wildlife**, **Trim**. The career adds its own, chosen when a career
starts and changeable at any time in Settings (the company screen shows which were used, no
penalty):

| Setting | Levels (default first) | What changes |
|---|---|---|
| **Work economy** | Relaxed / Standard / Owner-operator | Relaxed: pay +30%, costs -30%, no overdraft fee, crashes cost only the repair. Standard: as in section 5. Owner-operator: tighter margins, write-offs, bankruptcy can end the career (Changed: no write-offs, no game over) |
| **Rewinds in work** | Free / Paid / Off | Section 8.3 |
| (Dropped: no clock) **Deadlines** | Generous / Real / Off | Generous: 1.5x the time; Off: no deadline, no time bonus (medevac and fish still pay for speed in reputation, not money) |
| **Engine failures** | Off / Rare | Section 8.4 (also usable by free flight) |
| **Regulations** | Relaxed / Real | Real: fuel reserve, MTOW ramp checks, whale distance rule fined, inspections required. Relaxed: warnings only |

**Fuel & weight Off in the career**: loads still weigh (explicit loads count at both levels, as the
aircraft service already does), fuel is free and never runs out, the load sheet hides fuel. The
career works, with fewer decisions; the first-start dialog recommends Real.

---

## 10. UI on a phone

Targets: 844x390 landscape first, desktop second; the menu pane has about 240 px of height on a
phone; nothing covers the throttle, stick zone, flaps or action button (PLAN rule 9).

### 10.1 Where the screens live
- A new menu section **Work** (`sim.ui.addMenuSection`), with a small segmented switch at its top:
  **Board | Plan | Hangar | Chart | Company**. The Start row's button reads "Continue work" while the
  Work tab is selected.
- In flight: HUD chips (bottom-left: money and the job timer; top-center: clock with the atmosphere
  service; Changed: money and distance to go, no clock), the objective panel for the current leg, nav map layers (destinations, route, range ring),
  banners for events and the pay slip, the action button for UNLOAD / LOAD / BOARD at a berth.
- At a berth (stopped, within 32 m, as the supply run): the action button offers **BOARD**, which
  opens the menu on the Work tab (the flight pauses behind it as it does today).

### 10.2 Job board (at a dock)
```
+-----------------------------------------------------------------+
| Loon Cove · Homestead ★★★   Fuel $3.6/kg   Wind W 12 G18  14:20 |  (Dropped: times)
|-----------------------------------------------------------------|
| [box] Supplies -> Heron Arm      7.8 km  220 kg      $210   >   |
|       sheltered · runway 1.4 km · by 16:00                      |
| [pax] 2 anglers -> Town         11.2 km  2 seats+40kg $260+tip >|
| [fish] Catch from boat "Skerry" 4 km NW 380 kg  $5/kg x quality>|
| [lock] Lake camp: cores out (needs Short field)    $640         |
+-----------------------------------------------------------------+
```
- Two-line cards, 4 visible at 844x390; tap to open the brief. Icons (cargo, people, mail, fish,
  medical, camera, fire, search) and small risk marks (exposed dock, short water, deadline, dusk).
- Accepted jobs show at the top with their state; "Abandon" is in the job's brief, not on the card.

### 10.3 Brief and plan (one screen)
```
+------------------------------+----------------------------------+
|  mini chart: route, stops,   | Fuel   [====|------]  95 kg  $68 |
|  range ring (reserve inside) |   trip 9 kg + reserve 40 kg      |
|  wind arrow, destinations    | Load   supplies 220 · pax 2+40   |
|                              | Mass   2,195 / 2,310 kg  [=====|]|
|                              | Take-off here   flaps 15  420 m  |
|                              |   water 1.4 km        OK         |
|                              | At Heron Arm    flaps 15  430 m  |
|                              |   water 0.9 km  tailwind  CHECK  |
|                              | [ Go ]                            |
+------------------------------+----------------------------------+
```
- Fuel is a slider snapping to 5 kg; it shows trip fuel plus the reserve band and the cost.
- The take-off checks use `aircraft.estimateRun` (removed since) with the planned mass, flap 15/30 and the forecast
  wind component on the site's runway heading; a lake uses the lake's sure load instead.
- "Go" loads everything (`aircraft.load` per item, `refuel`) and closes the menu.

### 10.4 In flight
- (Dropped: no clock; no "by" times or time left) Objective panel: "Supplies · Heron Arm · 6.1 km NW · by 16:00".
- Bottom-left chip: "$4,210 · 12:40 left" (updated once a second at most, only when it changes).
- Left slot: the aircraft panel as today (fuel, load, take-off read-out); passenger jobs add the
  comfort mood line (as the scenic mission does) in the same slot.
- Map layer: destination squares with names, the route line, the range ring (with the GPS mod).

### 10.5 Delivery and pay slip
- Stopped at the berth: **UNLOAD** (action button). A banner "Delivered" and a pay slip as a card
  over the lower half of the view for 5 s, tap to close, or in the Board's history:
```
Supplies to Heron Arm                         $186
  (Dropped) On time                           +28
  Landing B (240 ft/min)                       +9
  Crosswind 11 kt                             +19
  Fuel 9 kg · upkeep 0.1 h                    -36
  Net                                         $206    Heron Arm prosperity +4
```

### 10.6 Hangar (shop)
- A list of modifications with price, effect in numbers, requirement, and "Fit" (only at the town or
  a base). The selected one shows before/after on the load sheet figures.

### 10.7 Chart and Company
- Chart: section 7.6, pan and pinch on a canvas in the pane.
- Company: money, today's and all-time income and costs, reputation per region and client, ratings,
  aircraft hours and inspection due (Changed: no days or hours; take-offs and km), settings used, suggested goals ("Heron Arm needs 3 more supply
  runs to become a hamlet").

### 10.8 Short sessions
- Autosave at every board visit, every delivery, every purchase, and every 10 s of flight (pose,
  speeds, fuel, cargo, job progress, (Dropped) clock).
- Resume: "Continue work" puts the aircraft back where it was: on the water at rest at the saved spot,
  or in the air at the saved height, heading and airspeed in level flight (the rewind history is not
  saved). Jobs of 3 to 8 minutes keep every session closable at a dock.

---

## 11. Persistence and coexistence with the missions

### 11.1 What is saved (store key `career`, one versioned object per slot, PLAN rule 6)
```
{
  v: 1,
  slot: 1,
  created, savedAt,
  settings: { economy, rewinds, deadlines, regulations },
  company: { name, money, overdraft, insured, stats: { income, costs, jobs, ... } },
  aircraft: { type, mods: [...], hoursSinceInspection, engineHours, damage,
              fuelKg, cargo: [{ kg, label, fixed, jobId }],
              where: { kind: 'berth', siteId } | { kind: 'pose', x, y, z, headingDeg, speedMs, onWater } },
  clock: { day, season, hour },            // Dropped: no clock; a jobs-flown counter instead
  sites: { "<cabin id>": { discovered, kind, tier, prosperity, needs, lastServed, depot, regulars } },
  regions: { "<rx,rz>": { opened, rep } },
  clients: { "<kind>": { rep } },
  ratings: ["passengers", "shortField", ...],
  jobs: { boardSeedDay, accepted: [...], history: [last 50 slips] },
  contracts: [...],
  routes: { "<idA>|<idB>": trips }
}
```
- Only discovered and served sites are stored (a few hundred bytes each); everything else is
  recomputed from the deterministic world. Cabin names come from the id (a seeded `placeName`), so
  they need no storage and are the same in every save.
- Boards are generated from (career seed, day, site id, half-day) (Changed: career seed, site id, jobs flown), so reloading or rewinding does
  not reroll the board (no save-scumming).
- **Slots**: three, plus a pointer to the active one (`career.active`). Delete and rename in the
  Company screen.

### 11.2 Coexistence
- Free flight and the missions stay exactly as they are: they start at home with the default
  aircraft and never touch the career's money or aircraft.
- Starting a mission while a career flight is running saves the career's pose first; "Continue work"
  restores it.
- The flight log logs career flights like any other and adds one entry per job (`record()`), so the
  existing Logbook tab doubles as the career's flight history.
- Check rides (6.2): a mission completed at the stated standard while a career slot is active adds the
  rating to that slot (the career listens to `task:complete` and its stats). No other effect.

---

## 12. Technical shape (for later implementation)

- `js/features/career/` grows into models (pure, unit-tested) and views:
  `economy-model` (pay, costs), `job-model` (generation from needs and seeds), `board-model`,
  `plan-model` (load sheet arithmetic using numbers from the aircraft service), `settlement-model`
  (kinds, tiers, growth), `region-model`, `rep-model`, `save-model` (versioned, tolerant of missing
  fields), `route-model` (stop order), views for the board, plan, hangar, chart, HUD chips, map layer,
  site buildings; `index.js` wires them.
- **One task, `career`**: a long-running task like free flight; jobs are sub-objectives inside it, so
  jobs chain without a result screen. Leaving goes through the menu. Crashes still bring the crash
  screen (with the rewind option per 8.3).
- **Reusing mission models without importing another feature** (rule 4): either the missions feature
  provides a small `planners` service (`planTour`, `planRescue`, `planLakes`, a comfort tracker
  factory, a glide check), or the pure models move to a shared library folder that both features
  import (`js/lib/`); the water bomber's scoop/drop logic moves out of the core task into a pure model
  the same way. Owner/engineering decision; the service is the more "by the rules" choice.

API extensions the career needs (each small, general and documented, PLAN rule 3):
1. **Start a task somewhere other than home**: `ctx.placeOnWater(pos, headingRad)` (the water twin of
   `placeAirborne`), or `sim.startTask(id, { at })`. Needed by the MVP.
2. **Crew mass**: `aircraft.setCrew(kg)` (today the default 160 kg is pilot plus one); the career flies
   the pilot alone (80 kg) and loads passengers as fixed loads.
3. **MTOW and performance hooks** on `sim.aircraft` for modifications: `maxTakeoffMassKg`,
   `liftScale`, `thrustScale` above 1, `dragScale`, water crash limits; the take-off estimate reads the
   same factors. Each defaults to today's value (golden flights unchanged). Needed from the hangar
   piece with performance mods; the first mods (radio, hatches, tanks, stretcher, interior) need none.
4. **Wind for a career day** (Changed: for the journey; no days): the career calls `wind.roll(rand)` with its own seeded series on resume
   so a day's weather continues instead of re-rolling at every task start (exists; just a usage rule).
5. **Site buildings**: a feature view that adds buildings near a cabin on `chunk:add` (allowed through
   `sim.world.add` and the chunk events) with a ground check; or a small core option in
   `cabin-view.js` for "extra buildings by tier". Needed from the living settlements piece.
6. **Cabin search cost**: `cabinsWithin` over 10 to 15 km is a few hundred chunk searches (about 6 ms
   each): generate boards incrementally (a few chunks per frame or in the terrain worker) and cache
   records of known sites in the save.

---

## 13. Phasing

Each piece is playable on its own and adds something fun; later pieces only add. Sizes: S (a few
days), M (about a week), L (more). "Needs" lists dependencies on planned pieces of PLAN's table
(piece 4 rendering groundwork, 5 wind on water, 6 weather and time of day).

### Minimum viable career (W1 to W3)

| # | Piece | Gives the player | Size | Needs |
|---|---|---|---|---|
| **W1** | **Cabins with names and discovery** (PLAN 1.2): names from ids, land and taxi up to discover, discoveries kept, names on the nav map, `career.cabins()` / `nearestCabin()`; a "Cabins found" count in the logbook | Exploring has a point; the coast gets places | S | none |
| **W2** | **Work mode shell and the first jobs**: the `career` task resuming where you left off (API 12.1, 12.2), money, a board at every dock with supply runs and simple passengers (fare only), accept, load, fly, UNLOAD, pay slip; save at docks and in flight; one slot | The core loop: earn by flying point to point | M | W1 |
| **W3** | **Fuel, costs and the plan screen**: fuel bought at docks with prices by place, fuel and cargo kept between jobs, upkeep, the load sheet with take-off checks here and at the destination, trip fuel and reserve, the range ring on the map, emergency fuel by boat; Work economy Relaxed / Standard | Every flight is a decision; money has somewhere to go | M | W2 (works at Fuel & weight Off with weight only) |

**MVP = W1 + W2 + W3**: a coast of named cabins, jobs that pay, fuel that costs and weighs.

### Then, in the recommended order

| # | Piece | Gives the player | Size | Needs |
|---|---|---|---|---|
| W4 | **Hangar I**: shop with the mods that need no physics hook (radio, GPS map, aux tanks, stretcher kit, drop hatch, comfort interior, insulated boxes, paint); inspections | First things to buy; capability grows | M | W3 |
| W5 | **Job variety I**: mail rounds (multi-stop), medevac, passengers with comfort tips, stacking several jobs, (Dropped) deadlines option | Variety and skill in every job | M | W2 (W4 for medevac kit) |
| W6 | **Risk and consequences**: damage from hard landings and crashes (from the debrief), repairs, insurance, overdraft, rewind option Free / Paid / Off, Regulations option | Stakes; landings matter in money | M | W3 |
| W7 | **Reputation, clients, regulars, contracts, ratings** (check rides through the missions) | Long-term relationships; skill-gated work | M | W5 |
| W8 | **Company screen and network chart**, suggested goals | See what you built | S | W2 (better after W9) |
| W9 | **Living settlements**: kinds from terrain, tiers, growth and needs, buildings that appear, need-based pay, regions with names and stars | The world responds: the SimCity loop | L | W7 (API 12.5) |
| W10 | **Job variety II**: fresh catch (with boat rendezvous), tours (sights and whales), lake camps (two-part), air drops, fuel hauls and own depots | Every existing system becomes work | L (split in two M) | W9 for kinds; planners service (12) |
| W11 | **Hangar II, performance mods**: propeller, STOL kit, bigger floats, gross weight increase, autopilot, scoop kit, turbine | Mods you feel in the air | M | core hooks (API 12.3), re-calibration |
| W12 | (Changed: events by jobs flown, no seasons) **Events and seasons**: storm backlogs, ferry relief, SAR call-outs, fire contracts, festivals, fish runs; seasons changing demand | A calendar; reasons to fly somewhere new | M | W9, W10 (fire: water bomber as a model) |
| W13 | (Changed: weather jobs only; dusk work later, W18) **Clock, dusk and weather jobs**: the career day on the atmosphere clock, overnight stays, lights and the dusk rating, "before dark", fog jobs (pay for fog) | Time of day matters | M | PLAN piece 6 (and 4) |
| W14 | **Wind and sea at docks**: conditions bonus from measured wind and sea state, exposed docks rough on windy days, "too rough to land" advisories | Reading the water pays | S | PLAN piece 5 and the rest of piece 1 |
| W15 | **Engine failures option and wear** | Maintenance means something | S | W6, W4 |
| W16 | **Bases, community projects** (dock lights, cold store, clinic) | Big goals at the top | M | W9 |
| W17 | **A second aircraft** (bigger single), switching at a base | The long-term dream purchase | L | W16, core per-aircraft physics |
| W18 | (Optional) own-account freight, visible rivals, a hired pilot on a contract (Changed: later dusk work, freight, external loads; no rivals, no hired pilot) | Only if wanted (questions 7 and 9) | M each | W9 |

Notes on order:
- W4 and W5 can be built in parallel by two agents (different files), as can W6 and W8.
- W13 and W14 wait for PLAN pieces 6 and 5; everything before them works with today's world (the
  career clock can run without a sun until piece 6 lands: deadlines in clock time only). (Changed: no
  career clock at all.)
- PLAN's existing piece 9 (Career) is W1 to W5; piece 10 (Integration) is roughly W10 to W14.

---

## 14. Open questions for the owner

Each with options and a recommendation. All are now decided; the decision follows each question
(PLAN §1.2, Decided).

1. **How a work session runs.**
   (a) One continuous "work" flight: jobs chain from dock to dock, no result screen between them.
   (b) Each job is its own task starting at its dock, with a result screen.
   **Recommend (a)**: it is the feeling of running a service, and short sessions end at any dock.
   **Decided: (a)**, save anywhere, resume where you were.

2. **Rewind in work mode.**
   (a) Always free, as elsewhere. (b) Free, but the job loses its quality bonus (shown "rewound");
   Paid and Off as options. (c) Off in work mode.
   **Recommend (b)** with the option Free / Paid / Off, default Free-with-lost-bonus.
   **Decided: (b)**, as recommended.

3. **Fuel when Fuel & weight is Off.**
   (a) Work mode follows the setting: at Off fuel is free, loads still weigh. (b) Work mode always
   uses Real fuel. (c) Work mode is unavailable at Off.
   **Recommend (a)**, with a gentle suggestion to switch to Real at the first start (rule 11).
   **Decided: (a)**, as recommended.

4. **The clock.**
   (a) No game clock until the atmosphere piece; deadlines in minutes. (b) A career clock now:
   flying runs about 4x real time, each stop adds ground time (loading, refuelling), a day is about
   10 to 14 jobs; dusk ends the day (once piece 6 exists). (c) Real time 1:1.
   **Recommend (b)**: deadlines, seasons and dusk need a clock; 1:1 would make a day 80 jobs long.
   **Decided: none of these. No clock and no time tracking; pay is never based on time; no deadlines,
   seasons or days.**

5. **How the coast opens up.**
   (a) Endless and soft: regions open by discovery, new regions start at reputation 0, logistics
   (fuel, depots, bases) are the limit. (b) Hard locks by reputation tiers. (c) A fixed map of a few
   regions.
   **Recommend (a)**: it uses what the world is (endless, deterministic) and rewards exploring.
   **Decided: (a)**.

6. **What a crash costs.**
   (a) Repair and lost cargo, never game over (except the Owner-operator economy). (b) Always a
   write-off with insurance. (c) Only reputation.
   **Recommend (a)**, with the cost scaled by the debrief's severity and the insurance choice.
   **Decided: reputation loss plus a paid repair, job and cargo lost; no write-off and no game over at
   any setting; the gentle overdraft when the player cannot pay.**

7. **More aircraft.**
   (a) Only modifications to the one aircraft. (b) Mods first, one bigger aircraft much later as the
   long-term goal. (c) A fleet.
   **Recommend (b)**: the bigger aircraft is a strong goal but costs physics work; mods carry the game
   until then.
   **Decided: (b)**.

8. **The living world's visibility.**
   (a) Settlements grow on the map and board only. (b) They also grow visibly in the world (buildings,
   pumps, lights, boats). (c) No growth: fixed cabins.
   **Recommend (b)**, staged: (a) in W9's first step, buildings in its second.
   **Decided: (b)**, buildings in stages.

9. **Passive income (hired pilots, routes that earn while you are away).**
   (a) None. (b) A capped version late (one hired pilot on one contract route, with upkeep). (c) Full
   company management.
   **Recommend (a)** for now, maybe (b) later: the game is about flying; passive income is the
   classic cause of runaway wealth.
   **Decided: (a)**, none for now.

10. **Competition.**
    (a) Implicit (unclaimed jobs are "taken by another operator"). (b) Visible rival aircraft and
    operators. (c) None.
    **Recommend (a)**: pressure and a living feel with no AI pilots to build.
    **Decided: (a)**; with no clock a job is taken after the player has flown a few other jobs.

11. **Missions and work.** (a) Separate, missions grant nothing. (b) Missions double as check rides
    that grant ratings in the active career. **Recommend (b)**: it gives the existing missions a second
    life at no cost.
    **Decided: (b)**.

---

## Appendix A: worked numbers

**Aircraft.** Empty 1,560 kg; pilot 80; MTOW 2,310 -> 670 kg for fuel plus payload; hold 600 kg.
Cruise about 105 kt (54 m/s, 3.2 km/min) at 80% power, 82 kg/h (1.4 kg/min, about 0.42 kg/km).
Reserve 30 min = 41 kg. A 10 km leg: 4 to 5 kg in cruise plus 2 to 3 kg for taxi, take-off and
climb: about 7 kg.

**A job.** 10 km leg: 3 min cruise plus 2 to 3 min take-off, approach, landing and taxi: 5 to 6 min.

**Payload against fuel.** With 60 kg fuel (trip 10 + reserve 41 + margin): 610 kg payload possible,
the hold limits it to 600. With full tanks (260): 410 kg. With aux tanks full (380): 290 kg.
So "fill up for the day" costs about a third of the paying load: the decision is real.

**Pay, early supply run.** Base $60 + $9 per km per 100 kg: 220 kg over 8 km = $60 + $158 = $218;
(Dropped) on time +$20, landing B +$11, net of fuel ($25) and upkeep ($9): about $215.

**Targets.** Average net per job: early $180 to $250, mid $400 to $600, late $800 to $1,200.
First mod ($600 to $2,500): 3 to 10 jobs. STOL kit ($6,000): 15 to 25 jobs (two or three sessions).
Scoop kit ($15,000): about 30 mid-game jobs. Second aircraft ($90,000 to $150,000): a long goal (dozens
of hours). Upkeep plus fuel: 15 to 20% of revenue; insurance about 5%.

**Cabin density.** About 89 cabins per 1,000 chunks: within 10 km of home about 25 to 30 settlements,
plenty for the first region set; every new 8 km region adds about 5 to 6.

## Appendix B: names and tone

- Places use the missions' name generator (`Kestrel`, `Loon`, `Raven` + Cove, Arm, Reach, Sound),
  seeded by the site id. Regions are named after their largest water.
- Clients are kinds plus a procedurally named person for regulars; no borrowed characters, brands or
  settings from other games.
- The tone is a working pilot's: short, factual lines ("Fish 380 kg, 94% fresh. Market pays
  $5.10/kg."), the same voice as the debrief and the landing feedback.
