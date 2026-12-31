# The moving war: report

A simulated ground war that moves the front line, made beside the game: nothing that was there has been changed. It runs in the south and
in the Kharkiv region, with one war for both. The Donbas was not on `main` when this was finished, so it is **not in**; it was tried in a
copy of the repository and works there (numbers below, steps at the end).

**It is a game, not a map of the war.** The land, the towns and the first morning's line are the region's own map. Everything military is
made up: who stands where, how many, how strong. Nothing was looked up, and no unit or person is named.

| Part | What | Where |
|---|---|---|
| A | The war itself, pure | `js/model/ground/`, `js/regions/<region>/lanes.js`, made by `tools/bake-lanes.mjs` |
| B | Watching a war without the game | `tools/watch-war.mjs`, `tools/draw-line.mjs` |
| C | Tests | `tests/unit/ground-*.test.js` |
| D | Nine models, all of the list | `js/model/actors/`, looked at with `tools/draw-actors.mjs` |

## What does not work, or was not tried

- **The south does not lose one or two villages a week.** It loses none to speak of (0.0 net a week). Nearly all of its line is the wide
  river, and the rule that a wide river is hardly ever crossed wins over the rule about villages. What happens there is raids, a few
  bridgeheads and their end. If it should lose more, that is `CROSS` and `HEAD_STEPS` in `numbers.js`.
- **Never seen in the game.** No browser, no phone, no three.js scene. The models were built by the game's own reader and drawn by a small
  program that has no shadows, fog or textures. How many of them a phone can draw is not known.
- **Two existing tests fail on this branch**, both in `precache.test.js`: the lists of files to save for offline play (`sw.js`, the hub's
  `sw.js`, `js/build.js`) do not know the new files, and I was not to change them. In a scratch copy, `node tools/gen-precache.mjs` put it
  right and all 17 tests of that file passed.
- The vehicles of an attack are gone when the attack is over, wrecks included; they do not drive home.
- A player who plays well gains slowly. With an hour of good play every evening our side gains some six villages net in
  60 days in Kharkiv, and 150 to 300 km² or so.
- One lane of Kharkiv (number 45, at the map's edge) can hardly be advanced through by our side: there is too little map behind it.
- A length of trench is 80 m long and is stood where its middle and both ends fit. The pieces between are not asked about, so one can touch
  a tree. The ground under it is taken to be level.
- `heldByThem` and the painted layer know the main line only. Spits and islands that the map has as held (in the south, by the sea) are
  dropped by a full repaint; see "What to know" for the way round it.

## What was decided, and why

- **Lanes and steps.** The line on the map is rounded off a little. On either side a field says how long a walk it is from the line over that
  ground: roads and open fields quick, woods, marsh and houses slow. A path straight up that field is a way one could really advance, and two
  such paths never cross. So the line of any day, which joins one point on each path, cannot cross itself, whatever the war does. Seven paths
  side by side are a lane, some six kilometres; a lane has 50 steps of 500 m of walking either way. South 30 lanes, Kharkiv 48.
- **A quarter of an hour is the smallest piece of war.** Asked for a minute or for 200 hours, the war works out the same quarters, so any way of
  cutting up the time gives the same war to the last digit.
- **Supplies decide.** They come along the roads, less the farther from the first line, and less for every lorry, dump or yard the player
  burns. A lane that is short plans no attack, then loses men, then ground.
- **Attacks are events:** some hours of gathering that can be seen from the air, some hours of attack, then it stops, wins ground or, seldom,
  breaks through. The player can break one up while it gathers.
- **What keeps it from running away.** Shared reserves, supplies that thin out with distance, neighbours that hold back a lane that is too far
  ahead, and a side that has lost ground fights harder for it. In 240 days without a player the losses level off.
- **`ground/fronts.js` imports the regions' `lanes.js` itself**, though elsewhere only `model/region.js` brings in a region's files. The war goes
  on in regions whose map is not loaded, so it cannot ask there.
- **Strong points.** At first trenches and men were spread evenly along the line, and drawn from above it looked empty. Now most of a lane's men
  stand in three strong points, each with trenches, a dugout, a machine gun, wire and concrete teeth.

## The front door

`js/model/ground/index.js`, and for drawing `js/model/ground/rows.js`:

```js
import { newWar, stepWar, mendWar, lineOf, heldByThem, paintHeld, nearby, hit, newsOf } from './model/ground/index.js';
import { piecesOf } from './model/ground/rows.js';

const war = mendWar(saved.ground) || newWar(seed);            // plain JSON: goes into the save as it is

// about once a second; hours are the world's (8 for each hour of play)
stepWar(war, hours, 'kharkiv', {
  lorries: [{ x, z, n: 3 }], attacks: [{ x, z, n: 1 }],        // done since the last call; also dumps, launchers, howitzers, radars, vehicles
  basesClosed: [{ x, z, hours: 5 }],                           // out of work now; also powerDown, yardsDown
});
for (const news of newsOf(war)) tell(news);                   // { type: 'villageLost', side: 'them', place: { name, x, z, km, size }, at, ... }

// the border on the ground and on the map: the same grid and bytes as the map's own held layer
const done = paintHeld(war, 'kharkiv', layer, painted);        // null when nothing moved
if (done) { painted = done.version; upload(done.boxes); drawBorder(lineOf(war, 'kharkiv')); }
if (heldByThem(war, 'kharkiv', x, z)) { /* over their ground */ }

// what to draw and to shoot at
const clear = (x, z) => !map.isWater(x, z) && noWoodsOrHouses(x, z);
for (const thing of nearby(war, 'kharkiv', heli.x, heli.z, 6000, clear)) {
  const yaw = Math.PI - thing.headingDeg * Math.PI / 180;      // the models look toward +z
  for (const { piece, x, z, yaw: turn } of piecesOf(thing)) {
    // model: js/model/actors/<thing.kind>.js, options { piece, theirs: thing.side === 'them', burnt: thing.state === 'burnt', detail }
    // place: thing.x + x * cos(yaw) + z * sin(yaw), thing.z + z * cos(yaw) - x * sin(yaw), turned by yaw + turn
  }
}
hit(war, 'kharkiv', thing.id, damage, thing);                 // { kind, side, destroyed }; with the place, a vehicle destroyed on its way burns there
```

The types of news are listed at the top of `news.js`, the kinds of help at the top of `help.js`, and every number of the war, with its unit, is in
`numbers.js`. Besides the names asked for there are `hasFront`, `frontLineOf` (the line without the coast), `hotLanes` and `versionOf`.

## Sixty days, ten seeds, three ways of playing

`node tools/watch-war.mjs all 60 1-10 all`. *Nobody*: no player. *Some*: an hour of play every other evening. *Good*: an hour every evening,
with more lorries burnt and more attacks broken up. These are simple made-up players, not people. Villages are net, a week, the mean and
from the lowest to the highest seed; below zero our side gains.

| Region | Plan | Villages lost a week | Lost / won back or taken in 60 days | Ground lost, km² (most) | Their attacks, that won ground | Ours | Hot lanes |
|---|---|---|---|---|---|---|---|
| South | nobody | 0.0 (0.0 to 0.1) | 0.7 / 0.5 | 43 (59) | 165, 10 | 69, 1 | 2.2 |
| South | some | 0.0 (-0.1 to 0.0) | 0.4 / 0.5 | 29 (44) | 163, 6 | 74, 2 | 2.2 |
| South | good | -0.3 (-0.5 to -0.1) | 0.3 / 2.6 | -28 (-11) | 152, 2 | 75, 5 | 2.1 |
| Kharkiv | nobody | 1.1 (0.7 to 2.0) | 20.5 / 10.8 | 293 (362) | 164, 43 | 81, 22 | 3.1 |
| Kharkiv | some | 0.5 (0.1 to 0.8) | 11.5 / 7.5 | 124 (160) | 166, 36 | 86, 25 | 3.1 |
| Kharkiv | good | -0.7 (-1.2 to -0.4) | 1.4 / 7.4 | -281 (-150) | 166, 15 | 97, 36 | 3.1 |

No base was lost in any of these. The deepest they got anywhere was 6.3 km (Kharkiv, nobody). On every day of every run an attack was begun
or settled.

With the Donbas as a third front, in a scratch copy only (its map as it stood on its own branch), Kharkiv is at 1.3 / 0.5 / -0.5, the south
at 0.0 / 0.0 / -0.2, and:

| Region | Plan | Villages lost a week | Lost / won | Ground lost, km² (most) | Their attacks, that won ground | Ours | Hot lanes |
|---|---|---|---|---|---|---|---|
| Donbas | nobody | 1.6 (1.1 to 2.1) | 26.0 / 12.2 | 400 (474) | 163, 66 | 81, 38 | 3.1 |
| Donbas | some | 1.1 (0.6 to 2.0) | 24.3 / 14.7 | 253 (328) | 165, 58 | 84, 38 | 3.1 |
| Donbas | good | -0.9 (-1.2 to -0.5) | 5.7 / 13.3 | -225 (-152) | 158, 37 | 89, 46 | 2.9 |

There a base is lost in about every second run without a good player (0.6 a run), and it comes back when the line has gone away again.

The line every ten days, the first day's in dark grey, the last in red (seed 1):

![Kharkiv, nobody plays](pictures/line-kharkiv-nobody-60-days.jpg)
![Kharkiv, good play](pictures/line-kharkiv-good-60-days.jpg)
![The south, nobody plays](pictures/line-south-nobody-60-days.jpg)
![The Donbas, nobody plays, from the scratch copy](pictures/line-donbas-nobody-60-days.jpg)

## Measured

On the machine this was made on (Node 22, a cloud computer; a phone will be several times slower).

| What | Wanted | Two fronts | With the Donbas |
|---|---|---|---|
| An hour of war | < 2 ms | 0.6 ms, worst 1.4 | 1.1 ms, worst 2.9 |
| 200 hours in one go | < 500 ms | 100 ms | 238 ms |
| Biggest save in 60 days, three seeds | ≤ 30 KB | 16.5 KB | 24.3 KB |
| Lanes, a region | ≤ 60 KB | south 34.5, Kharkiv 59.3 KB (bytes / 1000) | Donbas 56.0 |
| `nearby` in 6 km | ≤ 60 things | at most 60; 1.3 ms Kharkiv, 1.9 ms south, with the map asked | |

- The worst single hour with three fronts is 2.9 ms, over the 2 ms wanted; the mean is well under.
- The first day's line agrees with the map's held layer in 99.8 % of the cells on land in each region. The drawn line is off the map's by 14 m on
  average in the south (132 m at most) and 53 m in Kharkiv (344 m at most), which is the rounding off.
- In 240 days, with several seeds, no line crossed itself.
- A full repaint of the held layer takes 10 to 20 ms, a box after a move far less. `heldByThem` takes under 0.1 microseconds.

## Tests

32 tests in four files: the same war for the same seed and however time is cut, saving and mending, supplies, the player's effect, bases, the line and
the painted layer, the real maps, what stands near by, and the models. Six mistakes were planted one at a time, and each was found by at
least one test: supplies that never run out, a line that overshoots its lanes, a quarter of an hour skipped, a painted box that is too short,
`fits` not asked, and mending that forgets how long a lane has been without supplies.

The game's whole unit suite was run on this branch: 578 tests, 576 passed, 2 failed (`precache.test.js`, explained at the top). The browser checks of
the game were not run.

## The models

All nine of the list, within their limits. Each takes `detail: false` for the plain shape from afar; the vehicles and both pits take `burnt: true`
(or `variant: 1`, as the older vehicles have it); trench, pits, field works and squad take `theirs: true`. The `piece` names are in `PIECES`.

| File | Near | Far | Limits | Joints |
|---|---|---|---|---|
| `tank-t72.js` | 1246, with `cage: true` 1506 | 144, 240 | 1800 / 250 | turret, gun |
| `tank-leopard.js` | 1522 | 144 | 1800 / 250 | turret, gun |
| `ifv-bmp.js` | 1248 | 164 | 1400 / 200 | turret, gun |
| `apc-m113.js` | 950 | 148 | 1000 / 150 | gun |
| `trench-kit.js` | 266 to 426 a piece | 26 to 62 | 500 / 80 | |
| `mortar-pit.js` | 876 | 80 | 900 / 120 | tube |
| `gun-pit.js` | 834 | 192 | 1500 / 200 | carriage, gun |
| `field-works.js` | 304 to 396 a piece | 24 to 60 | 400 / 60 | |
| `squad.js` | 1168 to 1312 | 144 to 192 | 1600 / 200 | |

`ground-parts.js` beside them holds what they share. Ours are sand and light olive with a square, high outline; theirs are dark green, low and round.

![Vehicles](pictures/models-vehicles.jpg)
![Burnt, and the plain shapes](pictures/models-vehicles-burnt-and-far.jpg)
![Trench pieces](pictures/models-trench.jpg)
![Pits and field works](pictures/models-pits-and-field-works.jpg)
![Soldiers](pictures/models-soldiers.jpg)
![Vehicles and squads as from 500 m](pictures/models-from-500-m.jpg)

A strong point of ours, and an attack of theirs 800 m across, both as `nearby` gives them, on bare ground:

![A strong point](pictures/scene-strong-point.jpg)
![An attack](pictures/scene-attack-800-m.jpg)

## What to know before connecting it

1. Run `node tools/gen-precache.mjs` first.
2. **Do not count anything twice.** What `nearby` gave goes to `hit` and nowhere else. Everything of the game's own (lorries, dumps, launchers) goes into
   `help`. The things now in the game along the line (its trenches, guns, attacks) and those of `nearby` should not both be there.
3. The held layer: begin with the map's own, and call `paintHeld` with `since = 1` on a new war, so that spits and islands stay. After loading a save
   or a rewind call it with `since = 0`, which paints everything.
4. After a rewind, throw away the state and take the saved one: it is one plain object. Things keep their ids, so what was drawn can stay.
5. `nearby` once a second is enough; between two calls move what is `moving` straight ahead. Draw everything beyond some 300 m with `detail: false`: a
   trench near by is 14 pieces, about 4500 triangles, and there are only four ways it is laid (`LAYS`), so four geometries a side do for all.
6. A squad has two walking poses, `step: 0` and `1`. Change them about twice a second at 1.35 m a second.
7. `newsOf` gives data, not sentences, and empties the list. It holds the last 50.
8. The two regions the player is not in go on by themselves; their news comes too, with `regionId`.
9. Village names come from OpenStreetMap (`tools/villages/`): the credit the game already gives for the map covers them.

**Adding the Donbas**, when its map is on `main`: `node tools/bake-lanes.mjs donbas` (its village names are already in `tools/villages/`), then
import its lanes in `js/model/ground/fronts.js` and put them in `FILES`. A save without it gets the new front when it is mended. The tests of the
real maps then take it in by themselves.
