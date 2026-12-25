# Shahed Hunter: the plan

What the game is, the research behind its numbers, what is built and what could come next.
`docs/ARCHITECTURE.md` says how the code is laid out.

## 1. The game

You fly a Ukrainian Mi-24V over the real coast of Odesa, Mykolaiv and Kherson and shoot down the
drones before they reach the ports, bridges and power plants. The owner's order of importance:
graphics, a great landscape, and control so easy that one thumb anywhere on the screen flies it.

- **Weapons** in true numbers: 1,470 rounds of 12.7 mm, 4 R-60M, 4 Shturm, 40 S-8 rockets, 192
  flares. Empty means landing at a base; half a minute on the pad puts everything back.
- **Aiming is assisted**: the turret leads the target, the right missile is chosen, LOCK says when.
- **Dangers**: radar missiles (Tor, Pantsir: get low or behind ground, flares do nothing), heat
  seekers (Strela-10, Igla: flares and turn), guns, Ka-52s, Gerans carrying an R-60 facing
  backwards, the drone's own warhead when it is shot from too close, and a scout that brings a
  missile strike down on your base.
- **Rewind**: the last 30 seconds as a replay that names what was after you, and fly on from any
  moment of it.
- **Eight missions**: First watch, the spotter, a night over Odesa, jet drones at dawn, boats in the
  delta, Kinburn Spit, a convoy, and an endless night.
- **Every danger is a setting**: air defence Off / Easy / Real, fuel Off / Game / Real, aim help.

## 2. The research (read in December 2026)

**Drones.** Geran-2 (Shahed-136): 3.5 m long, 2.5 m span, about 200 kg, 50 or 90 kg warhead,
140 to 185 km/h, often matte black, high (2 to 4 km) then diving or very low along water. Jet
Geran-3, 4 and 5: 300 to 600 km/h at up to 7 km, 62% of launches in early December 2026. Gerbera and
Parodiya decoys: about 160 km/h, roughly a sixth of a wave. Some Gerans carry an R-60, since February
2026 also facing backwards against helicopters. A December night was 100 to 190 drones, 311 on the
20th. (ISIS, 14 Dec 2026; CSIS, 4 Sep 2026; Militarnyi, 8 Feb 2026.)

**Helicopter.** Mi-24V: 17.5 m, 17.3 m five-blade rotor, 320 to 335 km/h, 12.5 m/s climb, 1,840 L
of fuel. Ukrainian Mi-24Vs hunt drones with the Yak-B gun; one carried 78 marks in June 2026
(United24). **A liberty**: the Mi-24 can carry R-60s, but no report was found of Ukraine firing them
from helicopters at drones.

**Area.** 252 by 139 km, 30.3 to 33.6 E, 46.0 to 47.25 N. The front here is the Dnipro and Kinburn
Spit and has stood since 2022, so the map does not go stale; the line is DeepStateMap's of
24 December 2026. Odesa region was a main target that month, and a Navy Mi-8 downed 12 drones in three
hours over this sea in March 2026 (Militarnyi).

**Invented**: where air defence and forward bases stand. Real ones are not public.

**Game liberties**: rearming takes half a minute (in life perhaps a quarter of an hour); fuel burns
three times as fast by default; a radar missile can always be beaten by flying low enough.

## 3. State

Built: everything in section 1, desktop and touch, offline install, hub entry. Checked without a
browser: unit tests, scripted sorties of every mission, pictures of real frames on WebGL 2.

**Not checked yet** (needs a real device): frame rate, the feel of the stick, the menus' layout,
the sound's balance.

## 4. Next, if wanted

- Tune the feel after the first real flights: turn rate, camera, how long a gun kill takes.
- A cockpit around the front-seat view; a gunner's thermal sight for the night missions.
- Shadows cast by buildings, trees and the aircraft; blasts that light the ground.
- A wingman (a Mi-8 with door guns), and interceptor drones launched from it as in 2026.
- A second map: Dnipro, Zaporizhzhia and Nikopol.
