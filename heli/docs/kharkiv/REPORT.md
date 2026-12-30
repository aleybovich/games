# Kharkiv region: report

30 December 2026, branch `kharkiv-land`. Parts A, B, C and D are done. Only files were added; nothing that was there before has changed.

The tag `done` could not be pushed from where this was made: the server refused it (403), though it takes the branch. To set it: `git fetch origin`, then
`git tag done origin/kharkiv-land && git push origin done`. Until then the last commit's message, which begins with "done", is the sign.

## The numbers to plug in

| | |
|---|---|
| Box | 35.00 to 38.40 E, 49.55 to 50.80 N |
| Grid | 2048 x 1024, row 0 at the north edge |
| World | 242,405 x 138,956 m |
| `heightBaseM` | **66**: every height in the files is metres above the sea less 66 |
| Heights in the files | 0.71 to 190.38 m, that is 66.7 to 256.4 m above the sea |

| `data/kharkiv/` | Bytes | Holds |
|---|---|---|
| `height.png` | 2,311,192 | the ground and the water levels |
| `cover1.png`, `cover2.png` | 1,270,308 and 994,236 | water, trees, built-up; crops, wetland, bare ground |
| `aux.png` | 233,074 | near a road, near a railway, held by Russia |
| `lines.json` | 300,683 | 664 main roads, 314 railways |
| `border.json` | 27,260 | the state border, one line, 1,379 corners |
| `towns.bin` | 5,895,180 | 633,351 building rectangles, streets, 20,100 tiles |

The four pictures are 4.81 MB together, under the 5 MB asked for; the whole folder is 11.0 MB.

## What was checked, and what came of it

**Land.** Checked with the game's own modules, in a copy of the game outside the repository whose box was set to this one.

| Check | Result |
|---|---|
| Rivers without a break, never uphill | 16 of 16. Siverskyi Donets 116.5 to 78.2 m, Oskil 106.7 to 66.7, Vorskla 163.7 to 105.9, Udy 194.6 to 88.7, Lopan 184.3 to 98.6, Kharkiv 173.3 to 102.7 |
| Banks above the water beside them | 63,170 pairs, the lowest bank 0.70 m over its water |
| Known heights | 8 of 8 within 10 m. Worst: Belgorod airport, 8.2 m low. Kharkiv airport 4.0 m low, the six survey points 1.4 to 2.9 m low |
| Towns stand where they should | rectangles within 7 km: Kharkiv 75,585, Belgorod 29,948; within 2.5 km: Chuhuiv 3,183, Vovchansk 2,702, Kupiansk 3,043, Bohodukhiv 3,217, Shebekino 3,879. Open field: 0 |
| Main-road bridges over the drawn rivers | 37 of 37 have a crossing within 250 m; the longest crossing is 1,088 m |
| Same inputs, same bytes | baked twice from the raw files in two folders: all 7 files identical |
| Pictures | relief, who holds what, all buildings, Kharkiv, Vovchansk, Kupiansk: all looked at |

**Places.** `node tools/check-places-kharkiv.mjs` (add `-v` for every distance): 162 things on level, dry, open ground, every distance in its range, every lorry
route possible. I planted three mistakes and it found them all. In the copy of the game:

- `bases.test.js`: 4 of 5 pass, automatic landing and take-off at every base among them. The fifth fails, see "To plug it in".
- Three hours of play, three times with other dice: 61 to 65 drones seen, 43 to 48 stopped by the guards, no target lost. All 10 targets were raided in two of
  the runs; in the third none went for Bohodukhiv.
- The game's own `bake-supply.mjs` found a road from each dump to each of its sites, 14 to 50 km. It takes about 5 minutes.

**Models.** Each loads through `js/model/parts.js` and gives the same parts each time. Every sheet faces outward. I drew each from two sides and looked at it.

| `js/model/buildings/` | Triangles | Size, top | Its front looks (compass) | Middle, from its spot in `places.js` |
|---|---|---|---|---|
| `derzhprom.js` | 5,324 | 294 x 119 m, 108 m | 121 degrees | 2 m east, 3 m north |
| `kharkiv-cathedral.js` | 2,266 | 38 x 75 m, 80 m | 266 | 8 m west, 5 m south |
| `kharkiv-station.js` | 2,530 | 180 x 49 m, 48 m | 80 | 3 m west, 17 m south |
| `kharkiv-opera.js` | 3,568 | 86 x 129 m, 40 m | 282 | 1 m east, 2 m north |
| `kharkiv-tower.js` | 3,736 | 19 x 22 m, 241 m | any | on it |
| the same, `{ broken: true }` | 1,692 | 121 m | any | on it |

**The game's own tests on this branch.** 523 of 525 pass. The two that fail are both in `precache.test.js`, which was expected.

## What I decided

- **Reservoirs.** Pechenihy is full. Oskil is empty, so a river. The **Belgorod reservoir is drawn as a river too**, beyond what was asked: its dam broke in
  July 2026. One report calls it "shallowed, not emptied", so some water may be left. Sources and dates are in `SOURCES.md`.
- **The Oskil's fall** inside the empty reservoir (2.5 m) is an estimate, since the height data still shows the old water surface.
- **Rivers are 40 to 95 m wide**, often wider than the real ones, so that they show on cells of 118 x 136 m. So 1,996 of 633,351 rectangles stand on water.
- **Picture size.** Land heights go in steps of 1/8 m and shares in 32 levels, to stay under 5 MB. 750 broken heights in the source were mended.
- **Buildings left out.** Outside a circle of 20 km round Kharkiv, plain small houses and sheds under 95 m2 are left out, to keep `towns.bin` near 6 MB.
  Of 1,047,237 outlines in the sources, 568,596 are in.
- **`aux.png` takes roads from OpenStreetMap**, where the south took Natural Earth.
- **Military places are invented**, on both sides, on open ground at distances that suit the game. No report of real positions was looked for or used.
- **Tomarovka instead of Borisovka, and Valuyki east of the Oskil**, so that lorries need no long detour round a river.
- **The models are plain where I lacked facts.** Derzhprom, the cathedral and the station follow OpenStreetMap's building parts. Loosest is the **opera**: only
  its outline and height are measured, and which side is the front is my reading of the map. On the **tower**, the decks, colours, number of sections and the
  height of the stump are guesses.

## To plug it in

1. `js/model/farps.js` has its plans by the south's base ids. The new bases all get the plain plan, so the first test of `bases.test.js` stops at "no two are the same" until they have their own; what it would check after that line was not reached.
2. `js/model/town.js` has no kind `'derzhprom'`, which `LANDMARKS` uses. The other four kinds would show the south's models until these are wired in.
3. The asset kind `'works'` (rail yards, the tractor works) is new.
4. South-only names and places sit in `osm-town.js` (`OLD_TOWNS`), `sites.js` (`RUIN_AT`), `config.js` (`FIRST_BASE`), `missions.js`, `campaign.js` and `campaign-ui.js`.
5. `SUPPLY_ROADS` must be baked for this region with `bake-supply.mjs`. `places.js` gives neither `ENEMY_SITES` nor `isPoint`.
6. Bake again in this order: `bake-map-kharkiv.py`, then `bake-towns-kharkiv.py`. The commands are in their headers.
7. The new files need to go into the offline list with `gen-precache.mjs`.

## What I could not check

- The region was never seen in the browser: not the light, the rivers up close, the towns or the models in the game's own renderer. The model pictures are from a small drawing program of my own.
- Speed on a phone, with a `towns.bin` of 5.9 MB.
- Most of the game's tests against this region: only `bases.test.js` and the runs above.
- Whether Pechenihy's water changed after 21 November 2026, when the road on its dam was hit.
- The models against photographs. I had maps and written descriptions only.
- DeepStateMap's own terms of use for the front line; see `SOURCES.md`.
