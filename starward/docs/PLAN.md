# Starward: where it stands and where it goes

Starward is a space trading and combat game: one small ship, an endless spiral of
galaxies, buy low, sell high, shoot back. It began as a single-file prototype and is now
a game in this repository, laid out as `docs/ARCHITECTURE.md` describes.

The yardstick is the 1984 game that invented the genre (Elite, on the BBC Micro and then
everything else). The brief: play at least as well as that, look far better, then become
a great deal more interesting. Starward stays its own game throughout: its own names,
ships, places and look. Nothing is borrowed.

Contents: 1 the scorecard, 2 what this pass changed, 3 what is still rough, 4 the
roadmap, 5 the order to build it in, 6 rules.

## 1. The scorecard against the 1984 classic

| | The 1984 classic | Starward today | Verdict |
|---|---|---|---|
| Universe | 8 galaxies × 256 systems, generated | endless galaxies × 300 systems, generated, with a spiral map | ahead |
| Systems | one star, one planet, one station | star, planet (7 kinds, some ringed), moons, asteroid belt, 3 station kinds | ahead |
| Trade | 17 goods, price by economy, some illegal | 16 goods, price by economy and tech, contraband by government, **events** that move prices (famine, blockade, boom, ...), markets that remember what you sold and bought, route hints on the map | ahead |
| The galaxy itself | static: nothing ever changes | five powers per galaxy that go to war, blockade and take systems; pirates that follow money and flee your guns; standing with each power; a news wire | far ahead |
| Ship upgrades | lasers ×4 kinds on 4 mounts, missiles, ECM, scoop, pod, energy bomb, energy unit, docking computer, galactic drive, big hold | 5 lasers, aft mount, missiles, ECM, shock charge, scoop, pod, shield, hull, engine, fusion cell, big hold, autodock, galactic drive | level |
| Views and mounts | front, rear, left, right, a laser on each | cockpit, chase, rear (with aft laser) | **behind**: no side views or side mounts |
| Shields | fore and aft, fed from energy banks | one shield, recharges; trickle while under fire | simpler |
| Flight | pitch and roll only, speed, torus jump drive with mass lock | pitch, yaw, roll, afterburner, cruise drive with mass lock | ahead |
| Docking | fly through a slot in a spinning station, matching its roll | fly into a round port along its axis; guidance beam on final; autodock | **easier**: no roll to match |
| Combat | pirates, bounty hunters, police, traders; missiles, ECM | pirates in packs, police, traders, wanted bosses, three difficulty levels; missiles, ECM, shock charge | level |
| The alien threat | ambush in hyperspace, mother ships with drones | the Kryl: interdiction mid-jump, seekers that launch spores | level |
| Law | clean, offender, fugitive; police attack | legal status, customs scans, outlaws refused docking, fades with jumps | level |
| Missions | two hand-made ones (on disk versions) | generated contracts at every station: courier, supply, bounty hunt with a named boss | ahead in number, **behind** in story |
| Mining and scooping | mining laser, fuel scoop at the sun, cargo scoop | the same three, with cabin heat | level |
| Rank | 9 ranks by kills | 9 ranks by kills | level |
| Scanner | 3D ellipse with stalks | 3D ellipse with stalks, colour by role | level |
| Graphics | wireframe, hidden lines removed | lit, textured, HDR with bloom; shaded planets with atmosphere, a boiling sun, modelled ships and stations, real rocks | far ahead |
| Sound | beeps (a waltz on some versions) | generated effects and music | ahead |
| Controls | keyboard, joystick | keyboard and mouse; on phones a stick under either thumb, upright or sideways | ahead |
| Platform | home computers | any browser, installable, works offline, saves itself | ahead |

So: as a game it does everything the classic did, with three honest exceptions. Docking
is gentler (deliberately: the original's slot killed more commanders than its pirates),
there are no side views, and there is no hand-written story. All three are in the
roadmap (4.1).

On "did the original kill you this fast?": yes, and faster. A new commander with one
pulse laser regularly died in the first fight, or on the first docking. Starward at
Standard is tuned so a beginner who does nothing at all survives one raider for about a
minute, and a beginner who shoots back wins. Relaxed is there for learning; Veteran is
the 1984 experience.

## 2. What this pass changed

- The prototype's one file became models, engine, game and UI, with unit tests for the
  rules and browser tests that play it: trade, combat, every docking mistake, every piece
  of equipment, touch.
- Graphics: HDR chain with bloom and a filmic grade; planets with seas, cloud, night
  side and atmosphere by type; a sun with a moving surface and corona; asteroids rebuilt
  as real rock (they were faceted lumps with a blotchy skin); every ship remodelled with
  lofted hulls, wings, engines, glass and paint (they were cylinders).
- Combat: pirates close in and fight instead of plinking from a kilometre; tougher
  hulls so fights last; three difficulty levels; shields that trickle under fire.
- Docking: the "clear" cue now only shows when the way really is clear; a guidance beam
  centres the ship and holds its speed on final; docking happens inside the bay.
- Steering: the mouse moves a crosshair that stays on what you point at; the guns fire
  at it and the ship turns to follow. Lower turn rates, quick settle, and a Gentle /
  Normal / Quick setting.
- Installable, offline, on the games page; runs inside an embedded preview as well.
- **The living galaxy** (4.2, with the first layer of 4.3). Five powers hold most of each
  galaxy and the map shows whose space is whose. They declare wars, blockade each other's
  systems (warships really are there, fighting the wardens) and systems change hands.
  Markets remember: sell a hold of grain and the price stays down for days; buy a station
  out and it stays empty. Bring a starving world its food and the famine ends, with a
  bonus and a line in the news. Kill enough pirates somewhere and the lanes go quiet (and
  the neighbours get a little worse); sell a fortune in one place and raiders gather.
  Each power keeps a standing for you that moves prices a few per cent and, at the
  bottom, sets its wardens on you. Arm a besieged garrison or shoot its blockaders and
  it is likelier to hold; shoot its wardens and it is likelier to fall. A News tab at
  every station reports all of it, with a Set course button on every story.
- **Phones.** The flight screen is laid out by one model (`hud-layout.js`) for a desktop, a
  phone on its side and a phone upright, and tested so nothing overlaps on any of them.
  The stick appears under a thumb anywhere on the view; fire, burn, missile and target
  buttons sit on an arc by the throttle and can be swapped to the other hand. The scanner
  moved to the top on an upright phone, always marks the station, and reads more
  clearly. Station screens, the galaxy map and the menu each fit a phone both ways up.
- **A fair fight for thumbs.** Aim help for the stick (the nose is drawn onto a pirate near
  the middle of the view, the guns reach a little further off the nose), an arrow to the
  target whenever it is out of the view, and flight buttons that cannot lose a tap. Mouse
  and keyboard play is unchanged.

## 3. What is still rough

- Phones: laid out and tested at iPhone 16 sizes in an emulated browser (upright, on its
  side, inside the Claude app). Notch and home-bar insets and the feel under real thumbs
  have not been checked on a device.
- The living galaxy's pace (how often wars start, how fast a market forgets, how far a
  kill quiets a lane) is tuned by simulated years, not yet by people playing them.
- Mouse feel is tuned by numbers and by automated flying, not yet by many hands.
- One player ship. One save.
- Stations are places to click. Nobody talks to you.

## 4. The roadmap: from "as good as" to "a thousand times more interesting"

The classic was interesting for one reason: it was a whole place, and it left you alone
in it. What it could not do in 22 kilobytes was make the place answer back. Nothing you
did changed anything, nobody remembered you, and system 2,000 was system 1 with new
numbers. Every item below attacks that. Sizes: S a few days, M a couple of weeks, L a
month or more.

### 4.1 Close the three gaps (S each)

- **The slot.** High-tech stations get a spinning letterbox port; match the roll or pay
  for paint. The beam helps on Relaxed, not on Veteran. Rewards a skill the game already
  half-teaches.
- **All-round views and mounts.** Left and right views, a mount on each, turrets later.
- **A story.** See 4.6.

### 4.2 A galaxy that lives (L) — the multiplier

**Built** (see section 2), as described below. Still open under this heading: powers
trading and raiding each other outside of wars; patrols that answer piracy on their own;
booms in lanes the player has cleared; contracts written by the simulation ("run medicine
into the blockade of X"); battles bigger than three warships and a few wardens (needs
4.5's capital ships); the war reaching the player on its own initiative (a recruiter, a
press gang, a price on your head).

- **Factions own space.** Five or six powers with borders on the map. Each week of game
  time they trade, raid, blockade and take systems from each other. The map you open on
  day 200 is not the one you started with.
- **Your trade moves markets.** Stock and price persist per system and recover over
  days. Flood a market and it stays flooded. Relieve a famine and the system remembers;
  profiteer from it and it remembers that too.
- **Piracy follows money.** Rich lanes draw raiders, raiders draw patrols, cleared lanes
  boom. Hunt in one region long enough and it becomes safe, and poorer for a hunter.
- **News.** A feed at every station, generated from what the simulation did, including
  what you did.

Why first: everything else in this list becomes more interesting on top of it. A
contract is a job; a contract to run medicine through a blockade your own gun-running
helped cause is a story.

### 4.3 Standing, and what you are known for (M)

**First layer built**: standing with each power, six tiers from Hostile to Honoured,
moved by kills, contracts, relief, smuggling and blockade running; it moves prices and
makes enemies shoot. The guilds, perks, exclusive stations and gear below are still to do.

- Reputation with each faction and with four guilds: haulers, hunters, smugglers,
  surveyors. Each has ranks, perks, exclusive stations, gear and work.
- Consequences: a hunter's licence makes pirates target you first; a smuggler's name
  gets you black markets and customs attention; enemies of a faction are shot on arrival.
- The kill-count rank stays as the one number everyone understands.

### 4.4 Ships, and a ship that is yours (L)

- **A hangar.** Eight to ten hulls to buy, from a courier that outruns everything to a
  hauler that needs an escort to a gunship that cannot carry lunch. Each flies
  differently (the stat blocks and the modelling toolkit are already there: every NPC
  ship is one function away from being flyable).
- **Fitting.** Hardpoints, utility slots and internals with mass and power budgets.
  Trade range for guns, hold for shields.
- **Power to weapons, shields or engines**, shifted in a fight with three keys. Heat as
  a resource: run cold and vanish from scanners, run hot and hit harder.
- **Crew.** A gunner for the side turrets, an engineer who repairs under way, a broker
  who shaves prices. Each has a name, a wage, a past and an opinion of how you fly.
- **Wingmen** hired by the jump, or earned.
- Paint and a name on the hull.

### 4.5 Fights worth telling (M to L)

- **Subsystems.** Shoot the engines to stop a ship, the guns to disarm it, the hold to
  spill it. Piracy becomes a career, not a massacre.
- **Capital ships.** Faction cruisers and Kryl hives with turrets, shield generators to
  knock out and a hangar that launches fighters. Fleet battles at contested systems
  (4.2) that you can join, profit from, or run cargo through.
- **Terrain.** Dogfights in belts and in planetary rings, nebulae that blind scanners,
  flares from the sun that strip shields, station guns that defend the innocent.
- **Tools.** Mines, a tractor beam, decoys, a boarding pod.
- **A nemesis.** A pirate who escapes you comes back with a name, a better ship and a
  grudge, and their friends hear about it. So do yours.

### 4.6 Stories (M each, they stack)

- **The Kryl.** They are a mystery in galaxy one, a raid in two, an invasion by four. A
  chain of a dozen hand-written missions with choices that decide which factions stand
  when it ends, and what you find in the galaxy they came from.
- **Contracts with a twist.** The generator learns to lie: the parcel is tracked, the
  client is the bounty, the passenger is wanted, the convoy you escort is carrying what
  the blockade is for.
- **More kinds of work.** Escort, rescue from a dying ship, salvage a wreck before the
  scavengers, passengers with deadlines and tempers, blockade running, survey flights,
  races.
- **People.** A bar at each station with a few faces who have rumours, jobs and long
  memories.

### 4.7 Somewhere to go (L)

- **Off the map.** Unsurveyed systems beyond the lanes; sell the charts, or keep the
  good ones to yourself.
- **Things to find.** Derelicts to dock with and strip, wrecks of old battles, signal
  sources, relic sites, a comet to chase, a black hole that bends the sky, a pulsar
  whose beam you must time.
- **Ring and gas work.** Mine a ring system for real, skim a gas giant for fuel worth
  selling, crack a rock for its core.
- **Down to the surface.** Low passes and canyon runs over airless moons; outposts with
  pads; cargo that pays triple because nobody wants to land there.

### 4.8 Something to own (M)

- Buy into a station, then own an outpost: set what it buys, hire haulers, defend it.
- Automated trade routes with hired ships that can be robbed.
- A home system that grows with what you bring it.

### 4.9 Reasons to come back (S to M)

- **The daily run.** Everyone gets the same galaxy, ship and 30 days. Share the result
  as a code, no server needed.
- **Ironman and legacy.** One life; your heir inherits the name, a share of the money
  and all of the enemies.
- **Photo mode, kill replay, a ship's log** that writes your career back to you.
- **A codex** that fills in as you see things.

### 4.10 Feel (S each, any time)

- Comms chatter: traders hail, pirates threaten and beg, police warn.
- Music that follows the state of the fight.
- A cockpit that shows damage: cracked glass, dead panels, sparks.
- Station traffic: queues at the port, tugs, lights.

## 5. The order to build it in

1. **4.1 the three gaps** and **4.10 chatter**: small, and they finish the "at least as
   good" promise.
2. **4.2 the living galaxy**, with **4.3 standing** on top: the multiplier. *Done: the
   core of both. Next from here: simulation-written contracts, then the guilds.*
3. **4.4 the hangar, fitting and power**: the most asked-for thing in any game of this
   kind, and the base for crew and wingmen.
4. **4.5 subsystems, a nemesis, then capital ships.**
5. **4.6 the Kryl story**, once there are factions and big ships for it to use.
6. **4.7 exploration**, then **4.8 ownership**, with **4.9** sprinkled in whenever a
   release needs a headline.

## 6. Rules

- Rules go in `js/model/` with unit tests. Anything a player does gets a browser test.
- Nothing that makes the game harder is forced: it hangs off the difficulty setting or
  its own option.
- Phones are first-class. Every feature has a touch control or does not ship.
- No build step, no dependencies, no files to download beyond the page: looks and sound
  are generated.
- A save from any published build keeps working.
- Our own universe. No names, ships or art from anyone else's.
