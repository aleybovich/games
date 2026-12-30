# Donbas region: where the data comes from

Everything here is free to download without a key or an account. All of it was downloaded on 30 December 2026. The raw files are not in the repository; the
bake scripts say in their headers how they must be named, and the checksums below say which copies were used.

## Data that is baked into the files

| What | Used for | From | Date of the data | Licence |
|---|---|---|---|---|
| Terrain tiles ("terrarium", zoom 11, 352 tiles) | `height.png`, `heaps.json` | `s3.amazonaws.com/elevation-tiles-prod/terrarium/` (Mapzen, now Tilezen Joerd; here mostly NASA SRTM) | surveys of about 2000 to 2016 | open, with attribution: the list at `github.com/tilezen/joerd/blob/master/docs/attribution.md` |
| ESA WorldCover 10 m, v200, tiles N45E033, N45E036, N48E033, N48E036 | `cover1.png`, `cover2.png` | `esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/` | 2021 | CC BY 4.0. © ESA WorldCover project / contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium |
| OpenStreetMap extracts: Dnipropetrovsk, Zaporizhzhia, Donetsk, Kharkiv, Luhansk oblasts | rivers and lakes, the dam, outlines of spoil heaps, roads, railways, streets, buildings, place names, the outline of the dam model | `download.openstreetmap.fr/extracts/europe/ukraine/` | Donetsk, Luhansk 17 December 2026; Dnipropetrovsk 19 December; Kharkiv 23 December; Zaporizhzhia 29 December | ODbL 1.0. © OpenStreetMap contributors |
| Microsoft Global ML Building Footprints, 25 files (the listed quadkeys that touch the box) | buildings that OpenStreetMap lacks | `minedbuildings.z5.web.core.windows.net/global-buildings/` | release of 3 February 2026 (the pictures behind it are older and mixed) | ODbL 1.0 |
| DeepStateMap, occupied territory, one day's polygon | the Russian-held share in `aux.png` | `github.com/cyterat/deepstate-map-data`, `data/deepstatemap_data_20261230.geojson` | 30 December 2026 | that repository is under GPL-3.0; the line itself is DeepStateMap's (deepstatemap.live), credit them. See the note below |

Oblasts: these five are all that touch the box 34.90 to 38.20 E, 47.55 to 49.05 N, tested against their outlines. Poltava, Kherson and Rostov oblasts do not touch it.

**Note on DeepStateMap.** It is the source the south and Kharkiv already use, taken the same way. The licence of the copy on GitHub covers that repository; I did not find
a separate licence for the line itself and did not ask its makers. If the game is ever sold or the data given away by itself, ask them first.

**Credits.** No source is new against the two regions before it. The date of the front line will differ from the south's.

## The water, as it is now

| Water | Drawn as | Source and date |
|---|---|---|
| Dnipro above the dam at Zaporizhzhia | full, 51.4 m above the sea, its normal level | the reservoir's normal level as commonly given; I did not find a reading for this December |
| Dnipro below the dam | a river, 12.4 m at the dam to 11.2 m at the edge | 12.46 m was measured at Zaporizhzhia in July 2023: ukrinform, item 3733840. The fall to the edge is an estimate |
| Kakhovka reservoir, empty since June 2023 | dry floor with young willow and meadow | uanimals.org; The Irish Times. How the two are shared out over the floor is mine |
| Kurakhove reservoir | the Vovcha as a river | dam destroyed on 11 November 2024: pravda.com.ua, 11 November 2024. Listed as shallowed: slovoidilo.ua, 26 August 2025 |
| Karlivka reservoir | a river | dam damaged in May 2023: radiosvoboda.org; texty.org.ua. Both speak of much less water, not of none |
| Raihorodok, on the Siverskyi Donets | the river without a pool | dam destroyed in March 2026: pravda.com.ua, 25 March 2026; unn.ua, on satellite pictures |
| Kleban-Byk reservoir | full | nearly full in March 2025: freeradio.com.ua, 23 May 2025. Nothing later found |
| Vuhlehirsk, Starobesheve, Khanzhenkove, Verkhnokalmiuske reservoirs | as in 2021 | some reports call one or another shallow; I found no level for any |

## The ruined towns

`ruined.json` gives a share of ruined buildings for 18 towns. Reports count different things (flats, all houses, "damaged"), so each share is my reading of them to the nearest twentieth.

| Town | Share | What was reported |
|---|---|---|
| Marinka | 1.0 | "completely destroyed": Kyiv Independent, 19 April 2024; 100%: thepage.ua |
| Bakhmut | 0.95 | 97% of the multi-storey houses and 99% of the homes: united24media.com |
| Avdiivka | 0.95 | no whole building left: espreso.tv, lb.ua; 80% of the housing earlier: telegraf.com.ua |
| Chasiv Yar | 0.9 | 80% of the flats in a critical state: glavcom.ua, 10 April 2024; fought over for long after |
| Vuhledar | 0.9 | every building damaged: Wikipedia |
| Myrnohrad | 0.9 | vchasnoua.com, 19 October 2026 |
| Toretsk | 0.85 | 70% on 31 July 2024: Ukrinform, by Wikipedia; later reports speak of dead ruins |
| Soledar | 0.85 | 80 to 90%: telegraf.com.ua |
| Kurakhove | 0.85 | almost all: freeradio.com.ua, 15 January 2025 |
| Siversk | 0.85 | vchasnoua.com |
| Kostiantynivka | 0.8 | 80 to 90% of the multi-storey houses: suspilne.media, 25 November 2026 |
| Pokrovsk | 0.8 | pokrovsk24.news, 13 February 2025; fought over since, so it may be more |
| Ocheretyne | 0.8 | four fifths, by the governor: Kyiv Independent, 19 April 2024 |
| Orikhiv | 0.8 | 95% of the buildings hit: nsn.net.ua, 21 February 2024; thepage.ua |
| Lyman, Niu-York | 0.8 | press reports, no firm figure |
| Huliaipole | 0.8 | "almost all damaged or destroyed": Wikipedia. The figure is my own estimate |
| Krasnohorivka | 0.75 | 70 to 80%: Kyiv Independent |

Most of these were read as search results' extracts, not as whole pages; several pages would not open from where this was made.

## Other facts that were looked up

| Fact | Source |
|---|---|
| Heights of the airports of Dnipro, Zaporizhzhia, Donetsk and Kramatorsk, for the check | Wikipedia |
| Heights of nine survey points and hills, for the check | OpenStreetMap, tag `ele` |
| The dam: 47 openings in an arc, an old power house at the right bank, a newer one in front of the left end | general knowledge of a public landmark; the arc and both power houses fitted to OpenStreetMap |

The brief (`BRIEF.md`) has its own list of reports, with dates.

## What was not used

No source was searched for or read for the present positions of air defence, launch sites, ammunition stores, units, command posts or helicopter pads. Every such
place in `js/regions/donbas/` is invented: open, level ground at a distance that suits the game.

## Checksums of the raw files (SHA-256, first 16 digits)

| File | Checksum |
|---|---|
| `dnipropetrovsk_oblast.osm.pbf` | 89d53e39d069c2b7 |
| `zaporizhia_oblast.osm.pbf` | 6fe84ed43f9c7e88 |
| `donetsk_oblast.osm.pbf` | a6a37d2aecb91f83 |
| `kharkiv_oblast.osm.pbf` | b00c8ca7fc7599a7 |
| `luhansk_oblast.osm.pbf` | 2f394f574c396f86 |
| `ds.geojson` | c2266ba328e9b4fd |
| `wc_N45E033.tif` | 2e7690906d0b1c68 |
| `wc_N45E036.tif` | 7cbbdb151304826b |
| `wc_N48E033.tif` | 926f26ca93744c89 |
| `wc_N48E036.tif` | a3a76cb6df9f2b6f |
| all of `ms/`, joined in order of name | 496bce532e8841e1 |
| all of `terr/`, joined in order of name | 7882eb7c477398e7 |

The extracts are replaced every day and the front-line file is one of a series, so a new download gives slightly different towns and a different front.
