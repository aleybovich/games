# Da Nang 3D

The real city of Da Nang in 3D, built from open map data, with An Thuong (the expat quarter by My Khe beach)
at street level. Open `index.html` through any static server; it loads three.js r128 from the CDN, like the seaplane.

- Whole city, about 21 x 20 km: 20,618 building footprints, 11,461 roads and the bridges (the Dragon Bridge in gold),
  the Han River, the coastline, SRTM elevation (Son Tra, Marble Mountains), the Lady Buddha at Linh Ung.
- An Thuong, a 2.4 km square: every street and alley at its real width with pavements and markings, ~1,000 named
  cafés, bars, restaurants, hotels and shops as coloured pins and labels, street trees, palms on Vo Nguyen Giap,
  umbrellas on the beach, shopfront ground floors, rooftop water tanks, sun shadows.
- `?view=` picks the start view: `anthuong`, `street`, `beach`, `hanriver`, `dragonbridge`, `sontra`, `wholecity`.

What is guessed: most buildings have no height in OpenStreetMap, so tube houses get 2-5 storeys and hotels and
large blocks a height from their footprint. Facades are generic. Hills are green by elevation (OSM has no land cover there).

## Rebuilding the data

```
danang/tools/fetch.sh /tmp/danang-raw          # ~25 MB from Overpass and the AWS Terrain Tiles (not committed)
python3 -I danang/tools/bake.py /tmp/danang-raw danang/data
```

`bake.py` writes `data/danang.json` (heights, buildings, roads, landmarks), `data/classes.png` (land classes at 10 m:
0 land, 1 water, 2 park, 3 forest, 4 sand, 5 airport, 6 cemetery; the sea is flood-filled from the OSM coastline,
since the elevation data has no bathymetry) and `data/anthuong.json` (the street-level zone).
Coordinates are metres from the centre of the city box, x east and z south, as three.js uses them.

Map data © OpenStreetMap contributors (ODbL). Elevation: AWS Terrain Tiles (SRTM and others).
