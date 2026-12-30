#!/usr/bin/env python3
"""Bakes the land of the Donbas region (heli/data/donbas/*.png and heaps.json) from open geodata. A development tool: the
game never runs it. What it shares with the Kharkiv region (reading the sources, finding a river's line and its fall, water
levels, the pictures) it takes from tools/bake-map-kharkiv.py, which it loads and gives this region's box; here stand only
this region's own facts: the Dnipro with its dam, the Kakhovka reservoir's dry floor, the spoil heaps, the front.

Inputs, downloaded by hand into a work folder (argument 1):
  terr/11_<x>_<y>.png   Mapzen/Tilezen "terrarium" elevation tiles, zoom 11, x 1221..1242, y 701..716, from
                        https://s3.amazonaws.com/elevation-tiles-prod/terrarium/11/<x>/<y>.png
  wc_N45E033.tif wc_N45E036.tif wc_N48E033.tif wc_N48E036.tif   ESA WorldCover 2021 v200 (10 m land cover), from
                        https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_<tile>_Map.tif
  ds.geojson            DeepStateMap occupied-territory polygon, one day's snapshot, from
                        https://github.com/cyterat/deepstate-map-data (data/deepstatemap_data_20261230.geojson)
  *_oblast.osm.pbf      OpenStreetMap extracts of dnipropetrovsk, zaporizhia, donetsk, kharkiv and luhansk, from
                        https://download.openstreetmap.fr/extracts/europe/ukraine/
Output (argument 2, heli/data/donbas): height.png cover1.png cover2.png aux.png, each GRID_W x GRID_H, and heaps.json,
  [{ at: [lat, lon], r, h }], the highest spoil heaps. lines.json and towns.bin are bake-towns-donbas.py's, which runs after.
  In <work>/cache it leaves rivers.json: the cells of each drawn river, for the checks.
Heights in the files are metres above sea level less HEIGHT_BASE_M, in 1/128 m (heightStepsPerM: the land spans more than
the 256 m that steps of 1/256 m could hold). The same inputs give the same bytes.
Run: python3 tools/bake-map-donbas.py <work folder> data/donbas     Needs numpy, Pillow, scipy, shapely, osmium.
"""
import glob, importlib.util, json, math, multiprocessing, os, pickle, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
import shapely
from shapely.geometry import LineString, Polygon, box, shape

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location('bake_map_kharkiv', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bake-map-kharkiv.py'))
base = importlib.util.module_from_spec(_spec); sys.modules['bake_map_kharkiv'] = base; _spec.loader.exec_module(base)
WORK, OUT = base.WORK, base.OUT

# The box and the grid.
LON0, LON1, LAT0, LAT1 = 34.9, 38.2, 47.55, 49.05
GRID_W, GRID_H = base.GRID_W, base.GRID_H
WORLD_W_M, WORLD_H_M = 244372.0, 166747.0
CELL_X_M, CELL_Z_M = WORLD_W_M / GRID_W, WORLD_H_M / GRID_H
for name in ('LON0', 'LON1', 'LAT0', 'LAT1', 'WORLD_W_M', 'WORLD_H_M', 'CELL_X_M', 'CELL_Z_M'): setattr(base, name, globals()[name])
HEIGHT_STEPS_PER_M = 128.0                # heightStepsPerM
HEIGHT_BASE_M = 10.0                      # heightBaseM: the Dnipro leaves the box at about 11 m above the sea
KM_LON, KM_LAT = 74.05, 111.2             # kilometres in a degree here

# The elevation tiles' faults. Outside a mapped heap or pit, a pixel this far off the median round it is a fault: first over
# 450 m, then over 250 m. In the west, where the tiles are at their worst and the land is smooth, less is let pass. On a
# mapped heap nothing under HEAP_MOST_M is a fault, or the filter would take the heaps for spikes (over 450 m the tallest stands out 68, over 250 m 39).
SPIKE_WEST_M, SPIKE_EAST_M, EAST_LON = (30.0, 12.0), (36.0, 22.0), 36.9
HEAP_MOST_M, PIT_MOST_M, LEAST_M = (80.0, 50.0), 45.0, 5.0        # (and no ground here lies under LEAST_M)
COVER_LEVELS = 28                         # the shares of cover in this many steps: the four pictures have to stay under 5 MB
HEAPS_LISTED, HEAP_LEAST_M, HEAP_APART_M = 90, 25.0, 260.0

# The Dnipro. Above the dam at Zaporizhzhia the reservoir at its normal level, up to Dnipro city and past it. Below the dam
# the river as it is since the Kakhovka reservoir ran out in June 2023: 12.46 m was measured under the dam in July 2023.
RESERVOIR_M = 51.4
DAM = [(35.0793, 47.8713), (35.0826, 47.8683), (35.0868, 47.8671), (35.0912, 47.8682), (35.0945, 47.8702), (35.0975, 47.8722)]   # replaced by OpenStreetMap's line of it
DAM_LAT, ABOVE_LAT = 47.8690, 47.8655      # below the first the river's water is looked for, above the second the reservoir's
BELOW_DAM_M, AT_EDGE_M = 12.4, 11.2       # the river's surface under the dam, and where it leaves the box
RIVER_WIDE_M = 750.0                      # where only its middle line is known, on the reservoir's floor
FLOOR_RISE_M, FLOOR_MOST_M = 0.12, 15.5   # the dry floor rises this much a cell from the river, and never over the old shore

# Reservoirs in the Donbas that the land cover of 2021 shows full and whose dams are broken (docs/donbas/SOURCES.md).
EMPTIED = ('Курахівське водосховище', 'Карлівське водосховище')
EMPTIED_FELL_M = 4.0                      # how far their river lies below the old surface at the broken dam: an estimate

# name, OpenStreetMap's names, water share of its cells, width it is given (see bake-map-kharkiv.py), a point it passes
# (two rivers may have one name). A river stands after the one it joins.
RIVERS = [
    ('Siverskyi Donets', ('Сіверський Донець',), 0.76, 95),
    ('Samara', ('Самара',), 0.74, 85),
    ('Vovcha', ('Вовча',), 0.72, 75),
    ('Kazennyi Torets', ('Казенний Торець',), 0.70, 70),
    ('Konka', ('Кінська', 'Конка'), 0.70, 70),
    ('Oril', ('Оріль',), 0.68, 60),
    ('Kalmius', ('Кальміус',), 0.66, 50),
    ('Byk', ('Бик',), 0.62, 0),
    ('Mokri Yaly', ('Мокрі Яли',), 0.62, 0),
    ('Haichul', ('Гайчул', 'Гайчур'), 0.62, 0),
    ('Solona', ('Солона',), 0.60, 0),
    ('Kryvyi Torets', ('Кривий Торець',), 0.62, 0),
    ('Sukhyi Torets', ('Сухий Торець',), 0.62, 0),
    ('Bakhmutka', ('Бахмутка', 'Бахмутка (Скоморошина)'), 0.62, 0),
    ('Zherebets', ('Жеребець',), 0.60, 0),
    ('Verkhnia Tersa', ('Верхня Терса',), 0.60, 0),
    ('Kilchen', ('Кільчень',), 0.60, 0),
    ('Mala Ternivka', ('Мала Тернівка',), 0.60, 0),
    ('Mokra Sura', ('Мокра Сура',), 0.60, 0),
    ('Krynka', ('Кринка',), 0.62, 0),
]
IN_BOX = box(LON0, LAT0, LON1, LAT1)

def lonlat_grid():
    return base.lon_of(np.arange(GRID_W), GRID_W)[None, :], base.lat_of(np.arange(GRID_H), GRID_H)[:, None]

# ---------------------------------------------------------------- OpenStreetMap: heaps and the dam

def read_heaps(path):
    """The spoil heaps, tips and quarries of one extract (outer rings), its named peaks, and the line of the Dnipro dam."""
    import osmium
    out = {'heaps': {}, 'pits': {}, 'peaks': {}, 'dam': {}}
    for o in osmium.FileProcessor(path).with_locations().with_areas().with_filter(osmium.filter.KeyFilter('man_made', 'landuse', 'natural', 'waterway')):
        t = {k.k: k.v for k in o.tags}
        if o.is_area():
            said = (t.get('name', '') + t.get('name:uk', '') + t.get('name:ru', '') + t.get('description', '')).lower()
            heap = t.get('man_made') == 'spoil_heap' or any(w in said for w in ('терикон', 'террикон', 'відвал', 'отвал'))
            if not heap and t.get('landuse') not in ('landfill', 'quarry'): continue
            for outer in o.outer_rings():
                ring = [(n.lon, n.lat) for n in outer]
                if len(ring) > 3: out['heaps' if heap else 'pits'][(o.from_way(), o.orig_id(), outer[0].ref)] = (t.get('name', ''), ring)
        elif o.is_way():
            if t.get('waterway') == 'dam':
                line = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
                if len(line) > 1 and any(abs(x - 35.087) < 0.02 and abs(y - 47.869) < 0.012 for x, y in line): out['dam'][o.id] = line
        elif o.is_node() and t.get('natural') == 'peak':
            out['peaks'][o.id] = (t.get('name', ''), (o.location.lon, o.location.lat))
    return out

def heaps_of():
    kept = os.path.join(WORK, 'cache', 'map-heaps.pickle')
    files = sorted(glob.glob(os.path.join(WORK, '*_oblast.osm.pbf')))
    if os.path.exists(kept) and os.path.getmtime(kept) > max(map(os.path.getmtime, files)): return pickle.load(open(kept, 'rb'))
    merged = {'heaps': {}, 'pits': {}, 'peaks': {}, 'dam': {}}
    with multiprocessing.Pool() as pool:
        for part in pool.imap(read_heaps, files):
            for group in merged:
                for key, value in part[group].items(): merged[group].setdefault(key, value)
    pickle.dump(merged, open(kept, 'wb'), protocol=4)
    return merged

# ---------------------------------------------------------------- the land cover: four tiles, two rows

def load_cover():
    """bake-map-kharkiv.py's, for tiles in two rows: the shares of each class on the fine grid (kept in the cache)."""
    kept = os.path.join(WORK, 'cache', 'map-cover.npz')
    if os.path.exists(kept) and os.path.getmtime(kept) > max(os.path.getmtime(f) for f in glob.glob(os.path.join(WORK, 'wc_*.tif'))):
        with np.load(kept) as z: return {k: z[k] for k in base.WC}
    W, H, px = GRID_W * base.SUB, GRID_H * base.SUB, 12000.0
    out = {k: np.zeros((H, W), np.float32) for k in base.WC}; count = np.zeros((H, W), np.float32)
    for top, row_name in ((51.0, 'N48'), (48.0, 'N45')):
        for left, col_name in ((33.0, 'E033'), (36.0, 'E036')):
            c0 = max(0, round((LON0 - left) * px)); c1 = min(36000, round((LON1 - left) * px))
            r0 = max(0, round((top - LAT1) * px)); r1 = min(36000, round((top - LAT0) * px))
            if c1 <= c0 or r1 <= r0: continue
            a = np.asarray(Image.open(os.path.join(WORK, 'wc_%s%s.tif' % (row_name, col_name))).crop((c0, r0, c1, r1)))
            col = np.clip(((left + (np.arange(c0, c1) + 0.5) / px - LON0) / (LON1 - LON0) * W).astype(np.int64), 0, W - 1)
            row = np.clip(((LAT1 - top + (np.arange(r0, r1) + 0.5) / px) / (LAT1 - LAT0) * H).astype(np.int64), 0, H - 1)
            cs = np.flatnonzero(np.r_[True, np.diff(col) > 0]); rs = np.flatnonzero(np.r_[True, np.diff(row) > 0])
            at = np.ix_(row[rs], col[cs])
            def gather(mask): return np.add.reduceat(np.add.reduceat(mask, rs, axis=0, dtype=np.float32), cs, axis=1)
            count[at] += gather(np.ones(a.shape, np.uint8))
            for k, code in base.WC.items(): out[k][at] += gather(a == code)
    out = {k: v / np.maximum(count, 1) for k, v in out.items()}
    np.savez(kept, **out)
    return out

# ---------------------------------------------------------------- the elevation, with the heaps left standing

class Tiles:
    """The elevation tiles as one picture, their faults mended, and where a longitude and latitude lie on it."""
    def __init__(self, heaps):
        z = 11; folder = os.path.join(WORK, 'terr')
        names = sorted(f for f in os.listdir(folder) if f.startswith('%d_' % z))
        cut = [tuple(int(v) for v in f[:-4].split('_')[1:]) for f in names]
        self.x0, self.y0 = min(x for x, y in cut), min(y for x, y in cut); self.n = 2 ** z
        m = np.zeros(((max(y for x, y in cut) - self.y0 + 1) * 256, (max(x for x, y in cut) - self.x0 + 1) * 256), np.float32)
        for f, (x, y) in zip(names, cut):
            t = np.asarray(Image.open(os.path.join(folder, f)).convert('RGB')).astype(np.float32)
            m[(y - self.y0) * 256:(y - self.y0 + 1) * 256, (x - self.x0) * 256:(x - self.x0 + 1) * 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
        im = Image.new('L', (m.shape[1], m.shape[0]), 0); d = ImageDraw.Draw(im)
        for group in ('heaps', 'pits'):
            for name, ring in heaps[group].values(): d.polygon([self.at(*p) for p in ring], fill=255, outline=255)
        for name, p in heaps['peaks'].values():
            x, y = self.at(*p); d.ellipse((x - 5, y - 5, x + 5, y + 5), fill=255)
        kept = ndi.binary_dilation(np.asarray(im) > 0, iterations=3)
        east = np.arange(m.shape[1])[None, :] > self.at(EAST_LON, 48)[0]
        mended = 0
        for size, west_m, east_m, heap_m in ((9, SPIKE_WEST_M[0], SPIKE_EAST_M[0], HEAP_MOST_M[0]), (5, SPIKE_WEST_M[1], SPIKE_EAST_M[1], HEAP_MOST_M[1])):
            median = ndi.median_filter(m, size); off = m - median
            bad = np.where(kept, (off > heap_m) | (off < -PIT_MOST_M), np.abs(off) > np.where(east, east_m, west_m))
            bad |= m < LEAST_M
            mended += int(bad.sum()); m = np.where(bad, median, m)
        # what lies too low still is a whole field of faults: the nearest sound ground
        low = ndi.binary_dilation(m < LEAST_M, iterations=2)
        if low.any(): m = m[tuple(ndi.distance_transform_edt(low, return_distances=False, return_indices=True))]; mended += int(low.sum())
        print('terrain pixels mended: %d; what is left runs from %.1f to %.1f m' % (mended, m.min(), m.max()))
        self.m = m
    def at(self, lon, lat):
        return ((lon + 180) / 360 * self.n - self.x0) * 256 - 0.5, ((1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * self.n - self.y0) * 256 - 0.5
    def on_grid(self, picture, order=1):
        lon, lat = lonlat_grid(); x, _ = self.at(lon[0], 48.0); _, y = self.at(36.0, lat[:, 0])
        yy, xx = np.meshgrid(y, x, indexing='ij')
        return ndi.map_coordinates(picture, [yy, xx], order=order, mode='nearest')

def list_heaps(tiles, heaps):
    """Each mapped heap in the box as (h, lon, lat, r m, name), the highest first, outlines of one heap taken once."""
    found = []
    floor = ndi.percentile_filter(tiles.m[::2, ::2], 25, size=17)            # the ground round about, over some 1.7 km
    for key in sorted(heaps['heaps']):
        name, ring = heaps['heaps'][key]
        p = Polygon(ring)
        if not p.is_valid: p = p.buffer(0)
        if p.is_empty or not IN_BOX.buffer(-0.005).contains(p.centroid): continue
        r = math.sqrt(p.area * KM_LON * KM_LAT * 1e6 / math.pi)
        xs, ys = zip(*[tiles.at(*q) for q in ring])
        x0, x1, y0, y1 = int(min(xs)), int(max(xs)) + 2, int(min(ys)), int(max(ys)) + 2
        part = tiles.m[y0:y1, x0:x1]
        j, i = np.unravel_index(int(np.argmax(part)), part.shape)
        reach = max(4, int(r / 50 * 1.8)); cy, cx = (y0 + y1) // 2, (x0 + x1) // 2
        around = tiles.m[max(0, cy - reach):cy + reach + 1, max(0, cx - reach):cx + reach + 1]
        rim = np.concatenate([around[0], around[-1], around[:, 0], around[:, -1]])
        h = float(part.max() - max(np.median(rim), floor[cy // 2, cx // 2]))
        lon = ((x0 + i + 0.5) / 256 + tiles.x0) / tiles.n * 360 - 180
        lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * ((y0 + j + 0.5) / 256 + tiles.y0) / tiles.n))))
        found.append((h, lon, lat, r, name))
    out = []
    for h, lon, lat, r, name in sorted(found, key=lambda f: (-round(f[0], 2), -f[3], f[1])):
        if h < HEAP_LEAST_M: break
        if any(math.hypot((lon - o[1]) * KM_LON, (lat - o[2]) * KM_LAT) * 1000 < max(HEAP_APART_M, 0.9 * o[3]) for o in out): continue
        out.append((h, lon, lat, r, name))
    print('spoil heaps mapped in the box: %d outlines, %d of them apart and over %d m; the highest %.0f m' % (len(found), len(out), HEAP_LEAST_M, out[0][0]))
    return out

def heap_share(heaps):
    return base.raster([(ring, []) for key in sorted(heaps['heaps']) for name, ring in [heaps['heaps'][key]]], 4)

# ---------------------------------------------------------------- the Dnipro

def dnipro(osm, cover, dam_line):
    """
    Draws the Dnipro: returns its water's level at every cell of it (nan elsewhere), 3 on the Kakhovka reservoir's dry floor,
    and the dam's cells. Above the dam the water stays as the land cover has it, at one level.
    """
    water = cover['water']; lon, lat = lonlat_grid()
    level = np.full((GRID_H, GRID_W), np.nan)
    wet = water > 0.5
    south = lat < DAM_LAT
    # the dam: every cell its line touches is dry ground, so that the water ends on either side of it
    dam = np.zeros(wet.shape, bool)
    for r, c in base.cells_of(dam_line): dam[r, c] = True
    # above: the body of water at the dam's back
    labels, _ = ndi.label(wet & ~dam & (lat > ABOVE_LAT))
    c, r = base.cell_xy(35.115, 47.915); above = labels == labels[int(r), int(c)]
    level[above] = RESERVOIR_M
    # below: what the land cover has as one water with the river under the dam
    c, r = base.cell_xy(35.1645, 47.795)
    labels, _ = ndi.label((water > 0.25) & south & ~dam & ~above, structure=np.ones((3, 3)))
    old = labels == labels[int(r), int(c)]
    if not labels[int(r), int(c)] or not above.any() or above.all() or above.sum() > 40000: raise SystemExit('the Dnipro was not found at the dam')
    # the river as OpenStreetMap draws it since: its outlines, and its middle line where they end
    today = [(o, h) for k in sorted(osm['water']) for kind, name, o, h in [osm['water'][k]]
             if kind in ('river', 'reservoir') and Polygon(o).area > 0.0006 and Polygon(o).intersects(box(35.02, 47.58, 35.23, DAM_LAT))
             and Polygon(o).centroid.y < DAM_LAT and Polygon(o).centroid.x < 35.2]
    share = base.raster(today, 4)
    line = base.river_line(osm['rivers'], ('Дніпро',))
    at_dam = min(range(len(line)), key=lambda k: abs(line[k][1] - DAM_LAT) + (9 if not 35.05 < line[k][0] < 35.13 else 0))
    line = line[at_dam:]
    wide = LineString([((p[0] - LON0) * KM_LON * 1000, (p[1] - LAT0) * KM_LAT * 1000) for p in line]).buffer(RIVER_WIDE_M / 2)
    ribbon = base.raster([([(x / KM_LON / 1000 + LON0, y / KM_LAT / 1000 + LAT0) for x, y in wide.exterior.coords], [])], 4)
    share = np.where(lat < 47.72, np.maximum(share, ribbon), share) * (south & ~dam & ~above)
    cells = [c for c in base.without_loops(base.cells_of(line))[0] if base.in_grid(*c) and not dam[c] and not above[c]]
    for c in cells: share[c] = max(share[c], 0.8)
    other = base.river_line(osm['rivers'], ('Старий Дніпро',))
    for c in base.cells_of(other):
        if base.in_grid(*c) and south[c[0], 0] and not dam[c] and not above[c]: share[c] = max(share[c], 0.8)
    floor = old & (share <= 0.5)
    water[:] = np.where(old | (share > 0), share, water)
    water[dam] = 0
    for name in cover: cover[name][dam] = 0
    cover['bare'][dam] = 1.0
    along = np.full(wet.shape, np.nan)
    fall = np.linspace(BELOW_DAM_M, AT_EDGE_M, len(cells))
    for c, h in zip(cells, fall): along[c] = h
    nearest = along[tuple(ndi.distance_transform_edt(np.isnan(along), return_distances=False, return_indices=True))]
    river = (share > 0.5) & (water > 0.5)
    level[river] = nearest[river]
    print('the Dnipro: %d cells of reservoir at %.1f m, a dam of %d cells, %d cells of river from %.1f to %.1f m, %d of dry floor' % (
        above.sum(), RESERVOIR_M, dam.sum(), river.sum(), BELOW_DAM_M, AT_EDGE_M, floor.sum()))
    return level, floor, dam, cells, nearest

def dry_floor(cover, floor, emptied):
    """What grows where the water was: young willow and meadow on the Kakhovka floor, as in the south; mud, reed and weeds on the two smaller beds."""
    rng = np.random.default_rng(11)
    patch = ndi.gaussian_filter(rng.random(floor.shape), 3); patch = (patch - patch.min()) / (patch.max() - patch.min())
    for name, big, small in (('tree', 0.20 + 0.65 * (patch > 0.52), 0.10 + 0.3 * (patch > 0.6)), ('wetland', 0.5 * (patch <= 0.5), 0.35 + 0.3 * (patch > 0.5)),
                             ('bare', 0.30 * (patch < 0.36), 0.45 * (patch <= 0.45)), ('crop', 0.0, 0.0), ('built', 0.0, 0.0), ('shrub', 0.0, 0.0)):
        cover[name][:] = np.where(floor, big, np.where(emptied > 0, small, cover[name]))
    cover['water'][:] = np.where(emptied > 0, 0.0, cover['water'])

# ---------------------------------------------------------------- the other rivers

def draw_rivers(osm, cover, low, level, emptied):
    """bake-map-kharkiv.py's, begun with the Dnipro's level: the rivers into the cover's water, and their surface."""
    lakes = np.zeros((GRID_H, GRID_W), np.int32); n = 0
    for key in sorted(osm['water']):
        kind, name, outer, holes = osm['water'][key]
        if kind not in ('reservoir', 'lake', 'pond', '') or name in EMPTIED: continue
        p = Polygon(outer)
        if p.area * KM_LON * KM_LAT < base.RESERVOIR_MIN_KM2 or not p.intersects(IN_BOX): continue
        n += 1; lakes[(base.raster([(outer, holes)]) > 0.5) & np.isnan(level)] = n
    lakes[emptied > 0] = 0
    water, paths, river = cover['water'], {}, level.copy()
    with multiprocessing.Pool() as pool: lines = pool.starmap(base.river_line, [(osm['rivers'], r[1]) for r in RIVERS], chunksize=1)
    for (name, names, share, width), line in zip(RIVERS, lines):
        walk = base.cells_of(line)
        kept, end = [], None
        for cell in base.without_loops(walk)[0]:
            if not base.in_grid(*cell): continue
            if not math.isnan(river[cell]):
                # (a river that left the box and meets another's cells later has not joined it here)
                if kept and abs(kept[-1][0] - cell[0]) + abs(kept[-1][1] - cell[1]) <= 1: end = river[cell]
                break
            kept.append(cell)
        if end is None and kept and kept[-1] == tuple(walk[-1]):
            # its line ends on a bend that was cut out of the other river's: it joins the nearest cell
            r, c = kept[-1]; near = [(abs(r - i) + abs(c - j), i, j) for i in range(max(0, r - 3), min(GRID_H, r + 4)) for j in range(max(0, c - 3), min(GRID_W, c + 4)) if not math.isnan(river[i, j])]
            if near: end = river[min(near)[1:]]
        if len(kept) < 5: print('  %-17s not in the box' % name); continue
        rows, cols = np.array(kept).T
        bed = low[rows, cols].astype(np.float64)
        for number in np.unique(emptied[rows, cols]):
            if not number: continue
            inside = np.flatnonzero(emptied[rows, cols] == number)
            if len(inside) < 6: continue
            a, b = inside[0], inside[-1]
            foot = min(bed[b + 3:b + 12].min() if b + 12 < len(bed) else 1e9, bed[a:b + 1].min() - EMPTIED_FELL_M)
            bed[a:b + 1] = np.minimum(bed[a:b + 1], np.interp(np.arange(a, b + 1), [a, b + 1], [bed[max(0, a - 6):a + 1].min(), foot]))
        if end is not None: bed = np.maximum(bed, end)
        s = base.surface(bed, lakes[rows, cols])
        river[rows, cols] = s; paths[name] = kept
        inside = set(kept) | {c for c in walk if base.in_grid(*c)}
        if end is not None: inside = {c for c in inside if math.isnan(level[c])}
        for c in inside: water[c] = max(water[c], share)
        if width:
            metres = LineString([((p[0] - LON0) / (LON1 - LON0) * WORLD_W_M, (LAT1 - p[1]) / (LAT1 - LAT0) * WORLD_H_M) for p in line])
            near = np.array(sorted({(a + i, b + j) for a, b in kept for i in (-1, 0, 1) for j in (-1, 0, 1) if base.in_grid(a + i, b + j)}))
            far = shapely.distance(metres, shapely.points((near[:, 1] + 0.5) * CELL_X_M, (near[:, 0] + 0.5) * CELL_Z_M))
            np.maximum.at(water, (near[:, 0], near[:, 1]), np.clip(0.5 + (width / 2 - far) / (2 * CELL_Z_M) * 1.6, 0, 1).astype(np.float32))
        print('  %-17s %4d cells, %.1f to %.1f m%s' % (name, len(kept), s[0], s[-1], '' if end is None else ', joins at %.1f' % end))
    return paths, river, lakes

# ---------------------------------------------------------------- who holds what

def held():
    """Share of each cell held by Russia. Contested ground is ours, as the snapshot has it; no island or hole under 3 km2."""
    LEAST_KM2 = 3.0
    ds = json.load(open(os.path.join(WORK, 'ds.geojson')))
    around = box(LON0 - 0.3, LAT0 - 0.3, LON1 + 0.3, LAT1 + 0.3)
    whole = shapely.union_all([shape(f['geometry']).buffer(0).intersection(around) for f in ds['features']])
    km2 = lambda p: p.area * KM_LON * KM_LAT
    parts, islands, holes = [], 0, 0
    for p in shapely.get_parts(whole):
        if p.geom_type != 'Polygon': continue
        if km2(p) < LEAST_KM2: islands += 1; continue
        keep = [h for h in p.interiors if km2(Polygon(h)) >= LEAST_KM2]
        holes += len(p.interiors) - len(keep)
        parts.append((list(p.exterior.coords), [list(h.coords) for h in keep]))
    print('the front: %d pieces kept; %d islands and %d holes under %.0f km2 left out' % (len(parts), islands, holes, LEAST_KM2))
    return base.raster(parts, 4)

# ---------------------------------------------------------------- all of it

def main():
    os.makedirs(OUT, exist_ok=True)
    osm = base.read_osm(); heaps = heaps_of()
    fine = load_cover()
    cover = {k: base.down(v) for k, v in fine.items()}
    cover['water'] = np.maximum(cover['water'], 0.85 * base.down_max(fine['water']))        # a narrow river speaks for its cell
    tiles = Tiles(heaps)
    smooth = ndi.gaussian_filter(tiles.m, 1.1)
    raw = tiles.on_grid(smooth); low = tiles.on_grid(ndi.minimum_filter(smooth, 3))
    dam_line = max(heaps['dam'].values(), key=lambda l: (LineString(l).length, l)) if heaps['dam'] else DAM
    level, floor, dam, thread, below = dnipro(osm, cover, dam_line)
    emptied = np.zeros(floor.shape, np.uint8)
    for number, name in enumerate(EMPTIED, 1):
        rings = [(o, h) for k in sorted(osm['water']) for kind, called, o, h in [osm['water'][k]] if called == name]
        if not rings: raise SystemExit('no outline of ' + name)
        emptied[ndi.binary_dilation(base.raster(rings) > 0.3) & (cover['water'] > 0.05)] = number
    dry_floor(cover, floor, emptied)
    # the Konka runs over the dry floor: its bed there is the floor's
    low = np.where(floor, np.minimum(low, below + 0.4), low)
    paths, river, lakes = draw_rivers(osm, cover, low, level, emptied)
    paths['Dnipro'] = thread
    cover = {k: np.rint(v * (COVER_LEVELS - 1)) / (COVER_LEVELS - 1) for k, v in cover.items()}
    wet = cover['water'] > 0.5
    surface = base.water_levels(raw, wet, river, lakes)
    shore = ndi.distance_transform_edt(wet, sampling=(CELL_Z_M, CELL_X_M))                    # metres from the nearest dry cell
    inland, at = ndi.distance_transform_edt(~wet, return_indices=True)
    near_level = surface[tuple(at)]
    land = ndi.gaussian_filter(raw, 0.6)
    # a heap is few cells wide: the grid's smoothing would halve it, so its cells take the highest ground within them
    top = tiles.on_grid(ndi.maximum_filter(tiles.m, size=(3, 3)), order=0)
    share = np.clip(1.4 * heap_share(heaps), 0, 1)
    land = np.where((share > 0.25) & ~wet, np.maximum(land, land + (top - land) * share), land)
    land = np.where((floor | (emptied > 0)) & ~wet, np.minimum(land, near_level + base.LAND_MIN_M + np.where(floor, FLOOR_RISE_M, 0.35) * inland), land)
    land = np.where(floor, np.minimum(land, FLOOR_MOST_M), land)
    beside = ndi.maximum_filter(np.where(wet, surface, -1e9), size=3)
    near = inland <= base.BANK_CELLS
    land = np.where(near & ~floor, np.maximum(land, near_level + base.LAND_MIN_M + 0.25 * np.minimum(inland, 2) - base.BANK_FALL_M * np.maximum(inland - 2, 0)), land)
    land = np.maximum(land, beside + base.LAND_MIN_M)
    height = np.where(wet, surface, np.ceil(land / base.LAND_STEP_M) * base.LAND_STEP_M) - HEIGHT_BASE_M
    if height.min() < 0 or height.max() > 470: raise SystemExit('HEIGHT_BASE_M does not fit: %.1f to %.1f' % (height.min(), height.max()))
    q = np.clip(np.rint((height + base.HEIGHT_OFFSET_M) * HEIGHT_STEPS_PER_M), 0, 65535).astype(np.uint32)
    depth = np.clip(shore / base.DEPTH_M_PER_STEP, 0, 255)
    Image.fromarray(np.stack([(q >> 8).astype(np.uint8), (q & 255).astype(np.uint8), depth.astype(np.uint8)], axis=-1), 'RGB').save(os.path.join(OUT, 'height.png'), optimize=True)
    trees = np.rint(np.clip(cover['tree'] + 0.5 * cover['shrub'], 0, 1) * (COVER_LEVELS - 1)) / (COVER_LEVELS - 1)
    base.save_rgb('cover1.png', cover['water'], trees, cover['built'])
    base.save_rgb('cover2.png', cover['crop'], cover['wetland'], cover['bare'])
    occupied = ndi.gaussian_filter(held(), 0.8)
    roads = [osm['roads'][k] for k in sorted(osm['roads'])]; rails = [osm['rails'][k] for k in sorted(osm['rails'])]
    base.save_rgb('aux.png', base.rasterise_lines(roads), base.rasterise_lines(rails), occupied)
    listed = list_heaps(tiles, heaps)[:HEAPS_LISTED]
    json.dump([{'at': [round(lat, 5), round(lon, 5)], 'r': round(r), 'h': round(h)} for h, lon, lat, r, name in listed], open(os.path.join(OUT, 'heaps.json'), 'w'), separators=(',', ':'))
    json.dump([[name, lon, lat, r, h] for h, lon, lat, r, name in listed], open(os.path.join(WORK, 'cache', 'heaps-named.json'), 'w'), ensure_ascii=False)
    json.dump({'base': HEIGHT_BASE_M, 'rivers': paths, 'dam': [list(map(int, c)) for c in np.argwhere(dam)]}, open(os.path.join(WORK, 'cache', 'rivers.json'), 'w'))
    print('height above the base, m: min %.2f max %.2f; the lowest water %.2f, mean land %.1f' % (height.min(), height.max(), height[wet].min(), height[~wet].mean()))
    for k in cover: print('%-8s %.3f' % (k, cover[k].mean()))
    print('water cells %d; held by Russia %.3f; road ways %d, rail ways %d; heaps listed %d, %.0f to %.0f m' % (wet.sum(), occupied.mean(), len(roads), len(rails), len(listed), listed[-1][0], listed[0][0]))
    print({f: os.path.getsize(os.path.join(OUT, f)) for f in sorted(os.listdir(OUT))})

if __name__ == '__main__':
    multiprocessing.set_start_method('fork')
    main()
