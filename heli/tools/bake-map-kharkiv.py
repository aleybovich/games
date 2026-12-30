#!/usr/bin/env python3
"""Bakes the land of the Kharkiv region (heli/data/kharkiv/*.png and border.json) from open geodata. A development
tool: the game never runs it. It is tools/bake-map.py for another box, without a sea and with real rivers.

Inputs, downloaded by hand into a work folder (argument 1):
  terr/11_<x>_<y>.png   Mapzen/Tilezen "terrarium" elevation tiles, zoom 11, x 1222..1242, y 687..698, from
                        https://s3.amazonaws.com/elevation-tiles-prod/terrarium/11/<x>/<y>.png
  wc_N48E033.tif wc_N48E036.tif   ESA WorldCover 2021 v200 (10 m land cover), from
                        https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_<tile>_Map.tif
  ds.geojson            DeepStateMap occupied-territory polygon, one day's snapshot, from
                        https://github.com/cyterat/deepstate-map-data (data/deepstatemap_data_20261230.geojson)
  *_oblast.osm.pbf      OpenStreetMap extracts of kharkiv, sumy, poltava, luhansk (Ukraine) and belgorod (Russia), from
                        https://download.openstreetmap.fr/extracts/ : the rivers, the state border, roads and railways
Output (argument 2, heli/data/kharkiv): height.png cover1.png cover2.png aux.png, each GRID_W x GRID_H, and
  border.json, { border: [[[lon, lat], ...], ...] }. lines.json is bake-towns-kharkiv.py's, which runs after this one.
  Beside the extracts, in <work>/cache, it leaves rivers.json: the cells of each drawn river, for the checks.
Heights in the files are metres above sea level less HEIGHT_BASE_M. The same inputs give the same bytes.
Run: python3 tools/bake-map-kharkiv.py <work folder> data/kharkiv     Needs numpy, Pillow, scipy, shapely, osmium.
"""
import collections, glob, heapq, json, math, os, pickle, sys
from multiprocessing import Pool
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
import shapely
from shapely.geometry import LineString, Point, Polygon, box, shape

Image.MAX_IMAGE_PIXELS = None
WORK, OUT = sys.argv[1], sys.argv[2]

# The box and the grid.
LON0, LON1, LAT0, LAT1 = 35.0, 38.4, 49.55, 50.8
GRID_W, GRID_H = 2048, 1024
WORLD_W_M, WORLD_H_M = 242405.0, 138956.0
CELL_X_M, CELL_Z_M = WORLD_W_M / GRID_W, WORLD_H_M / GRID_H
SUB = 2                                   # land cover is first gathered on a grid twice as fine
HEIGHT_OFFSET_M, HEIGHT_STEPS_PER_M = 32.0, 256.0
HEIGHT_BASE_M = 66.0                      # heightBaseM: what is taken off every height, so that the hills fit the format
LAND_MIN_M = 0.7                          # dry land never sits lower than this above the water beside it
BANK_FALL_M, BANK_CELLS = 4.0, 4          # from the second cell on the ground may fall away this much a cell (a pond's dam), from the fourth as it will
DEPTH_M_PER_STEP = 40.0                   # blue channel of height.png: distance from the shore
LAND_STEP_M = 0.125                       # dry land is kept to this step and the shares of cover to 32 levels: the four pictures
COVER_LEVELS = 32                         # have to stay under 5 MB together (at full depth these hills make them 7 MB)
LINE_REACH_CELLS = 3.0                    # roads and rails fade out this far from their centre line
SPIKE_M = 12.0                            # a terrain pixel this far off the median round it is a fault of the tiles
WC = {'tree': 10, 'shrub': 20, 'grass': 30, 'crop': 40, 'built': 50, 'bare': 60, 'water': 80, 'wetland': 90}

# The rivers that are drawn from end to end, in the order their levels are worked out (a river after the one it joins).
# names: OpenStreetMap's, in Ukraine and in Russia; share: the water share of its cells: water is drawn where the
# smoothed share passes one half, so 0.72 is a ribbon of about 75 m and 0.6 one of about 40 m, both unbroken;
# width: its cells near the middle line get more water, up to about this many metres.
RIVERS = [
    ('Siverskyi Donets', ('Сіверський Донець', 'Северский Донец'), 0.76, 95),
    ('Oskil', ('Оскіл', 'Оскол'), 0.74, 85),
    ('Vorskla', ('Ворскла',), 0.70, 70),
    ('Udy', ('Уди', 'Уды'), 0.70, 70),
    ('Lopan', ('Лопань',), 0.70, 70),
    ('Kharkiv', ('Харків', 'Харьков'), 0.70, 70),
    ('Vovcha', ('Вовча', 'Волчья'), 0.62, 0),
    ('Nezhegol', ('Нежеголь',), 0.62, 0),
    ('Korocha', ('Короча',), 0.60, 0),
    ('Mzha', ('Мжа',), 0.62, 0),
    ('Merla', ('Мерла',), 0.62, 0),
    ('Vorsklytsia', ('Ворсклиця', 'Ворсклица'), 0.62, 0),
    ('Kolomak', ('Коломак',), 0.60, 0),
    ('Velykyi Burluk', ('Великий Бурлук',), 0.60, 0),
    ('Valui', ('Валуй',), 0.62, 0),
    ('Tikhaya Sosna', ('Тихая Сосна',), 0.62, 0),
]
LEVEL_SMOOTH_CELLS = 12                   # a river's surface is evened out over about this many cells either way
RESERVOIR_MIN_KM2 = 0.6                   # a mapped reservoir this big keeps one level from its head to its dam

# Reservoirs the land cover of 2021 shows full and that are gone (see docs/kharkiv/SOURCES.md for the reports):
#  the Oskil reservoir, since its dam was blown up in 2022: only its shallow head reaches into the box; the river is
#  back in its old bed, with small lakes (OpenStreetMap has them), reed, willow and sand between;
#  the Belgorod reservoir, since its dam was broken in July 2026: the river in its old bed, mud and first weeds.
# The Pechenihy reservoir stands: its dam was hit several times and held. It is drawn as the land cover has it.
OSKIL_BED = (37.45, 37.90, 49.50, 49.72)  # lon, lon, lat, lat
OSKIL_FELL_M = 2.5                        # how far the river lies under the old surface at the box's south edge: an estimate
BELGOROD_NAME = 'Белгородское водохранилище'

def lon_of(col, n): return LON0 + (col + 0.5) / n * (LON1 - LON0)
def lat_of(row, n): return LAT1 - (row + 0.5) / n * (LAT1 - LAT0)
def cell_xy(lon, lat): return (lon - LON0) / (LON1 - LON0) * GRID_W, (LAT1 - lat) / (LAT1 - LAT0) * GRID_H
def in_grid(r, c): return 0 <= r < GRID_H and 0 <= c < GRID_W

# ---------------------------------------------------------------- OpenStreetMap

def read_extract(path):
    """What this bake wants of one extract: rivers, water areas, the two countries' borders, main roads, railways."""
    import osmium
    out = {'rivers': {}, 'water': {}, 'countries': {}, 'border': {}, 'roads': {}, 'rails': {}}
    keys = osmium.filter.KeyFilter('waterway', 'natural', 'landuse', 'boundary', 'highway', 'railway', 'admin_level')
    for o in osmium.FileProcessor(path).with_locations().with_areas().with_filter(keys):
        t = {k.k: k.v for k in o.tags}
        if o.is_area():
            if t.get('natural') == 'water' or t.get('waterway') == 'riverbank' or t.get('landuse') == 'reservoir':
                for outer in o.outer_rings():
                    out['water'][(o.from_way(), o.orig_id(), outer[0].ref)] = (t.get('water', ''), t.get('name', ''),
                        [(n.lon, n.lat) for n in outer], [[(n.lon, n.lat) for n in i] for i in o.inner_rings(outer)])
        elif o.is_relation():
            if t.get('boundary') == 'administrative' and t.get('admin_level') == '2':
                out['countries'][o.id] = (t.get('ISO3166-1') or t.get('ISO3166-1:alpha2', ''), [m.ref for m in o.members if m.type == 'w'])
        elif o.is_way():
            try: line = [(n.lon, n.lat) for n in o.nodes]
            except osmium.InvalidLocationError: continue
            if len(line) < 2: continue
            refs = [n.ref for n in o.nodes]
            if t.get('waterway') == 'river': out['rivers'][o.id] = ((t.get('name', ''), t.get('name:uk', '')), refs, line)
            if t.get('highway') in ('trunk', 'primary'): out['roads'][o.id] = line
            if t.get('railway') == 'rail' and t.get('service') not in ('yard', 'siding', 'spur', 'crossover') and t.get('usage') not in ('industrial', 'military', 'tourism'): out['rails'][o.id] = line
    # the ways that both countries' borders have are the border between them; most of them carry no tags of their own
    members = {code: set(ways) for code, ways in out['countries'].values()}
    both = members.get('UA', set()) & members.get('RU', set())
    if both:
        for o in osmium.FileProcessor(path, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.IdFilter(both)):
            if o.is_way(): out['border'][o.id] = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
    return out

def read_osm():
    os.makedirs(os.path.join(WORK, 'cache'), exist_ok=True)
    kept = os.path.join(WORK, 'cache', 'map-osm.pickle')
    files = sorted(glob.glob(os.path.join(WORK, '*_oblast.osm.pbf')))
    if os.path.exists(kept) and os.path.getmtime(kept) > max(map(os.path.getmtime, files)): return pickle.load(open(kept, 'rb'))
    merged = {'rivers': {}, 'water': {}, 'countries': {}, 'border': {}, 'roads': {}, 'rails': {}}
    with Pool() as pool:
        for part in pool.imap(read_extract, files):
            for group in merged:
                for key, value in part[group].items(): merged[group].setdefault(key, value)
    pickle.dump(merged, open(kept, 'wb'), protocol=4)
    return merged

# ---------------------------------------------------------------- the land cover and the elevation

def load_cover():
    """Fractions of each land-cover class on the fine grid, from the two WorldCover tiles (kept in the cache)."""
    kept = os.path.join(WORK, 'cache', 'map-cover.npz')
    if os.path.exists(kept) and os.path.getmtime(kept) > max(os.path.getmtime(f) for f in glob.glob(os.path.join(WORK, 'wc_*.tif'))):
        with np.load(kept) as z: return {k: z[k] for k in WC}
    W, H = GRID_W * SUB, GRID_H * SUB
    out = {k: np.zeros((H, W), np.float32) for k in WC}
    count = np.zeros((H, W), np.float32)
    for name, tile_lon in (('wc_N48E033.tif', 33.0), ('wc_N48E036.tif', 36.0)):
        im = Image.open(os.path.join(WORK, name))
        px, top = 12000.0, 51.0                              # pixels per degree; the tiles' top edge
        c0 = max(0, int((LON0 - tile_lon) * px)); c1 = min(36000, int(math.ceil((LON1 - tile_lon) * px)))
        r0 = int((top - LAT1) * px); r1 = int(math.ceil((top - LAT0) * px))
        if c1 <= c0: continue
        a = np.asarray(im.crop((c0, r0, c1, r1)))
        lon = tile_lon + (np.arange(c0, c1) + 0.5) / px
        lat = top - (np.arange(r0, r1) + 0.5) / px
        col = np.clip(((lon - LON0) / (LON1 - LON0) * W).astype(np.int64), 0, W - 1)
        row = np.clip(((LAT1 - lat) / (LAT1 - LAT0) * H).astype(np.int64), 0, H - 1)
        col_starts = np.flatnonzero(np.r_[True, np.diff(col) > 0]); cols = col[col_starts]
        row_starts = np.flatnonzero(np.r_[True, np.diff(row) > 0]); rows = row[row_starts]
        def gather(mask):
            s = np.add.reduceat(mask.astype(np.float32), row_starts, axis=0)
            return np.add.reduceat(s, col_starts, axis=1)
        count[np.ix_(rows, cols)] += gather(np.ones(a.shape, np.uint8))
        for k, code in WC.items(): out[k][np.ix_(rows, cols)] += gather(a == code)
        del a
    count = np.maximum(count, 1)
    out = {k: v / count for k, v in out.items()}
    np.savez(kept, **out)
    return out

def down(a): return a.reshape(GRID_H, SUB, GRID_W, SUB).mean(axis=(1, 3))
def down_max(a): return a.reshape(GRID_H, SUB, GRID_W, SUB).max(axis=(1, 3))

def load_elevation():
    """Metres above the sea at every cell's middle, and the lowest ground within about 75 m of it (a river's bed)."""
    z = 11
    names = [f for f in os.listdir(os.path.join(WORK, 'terr')) if f.startswith(f'{z}_')]
    xs = sorted({int(f.split('_')[1]) for f in names}); ys = sorted({int(f.split('_')[2].split('.')[0]) for f in names})
    mosaic = np.zeros((len(ys) * 256, len(xs) * 256), np.float32)
    for f in names:
        x = int(f.split('_')[1]); y = int(f.split('_')[2].split('.')[0])
        t = np.asarray(Image.open(os.path.join(WORK, 'terr', f)).convert('RGB')).astype(np.float32)
        mosaic[(y - ys[0]) * 256:(y - ys[0] + 1) * 256, (x - xs[0]) * 256:(x - xs[0] + 1) * 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
    # the tiles carry wild spikes, up to 905 m and down to -422 m here. The south's clip at 400 m would leave the
    # stumps of them standing on the plain: a pixel far off the median round it is given the median, small clumps too
    spikes = 0
    for size in (9, 5):
        median = ndi.median_filter(mosaic, size)
        bad = np.abs(mosaic - median) > (2.5 * SPIKE_M if size == 9 else SPIKE_M)
        spikes += int(bad.sum())
        mosaic = np.where(bad, median, mosaic)
    print('terrain pixels mended: %d; what is left runs from %.1f to %.1f m' % (spikes, mosaic.min(), mosaic.max()))
    mosaic = ndi.gaussian_filter(mosaic, 1.1)                  # the grid is coarser than the tiles: average first
    n = 2 ** z
    lon = lon_of(np.arange(GRID_W), GRID_W); lat = lat_of(np.arange(GRID_H), GRID_H)
    px = (lon + 180) / 360 * n * 256 - xs[0] * 256 - 0.5
    py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n * 256 - ys[0] * 256 - 0.5
    yy, xx = np.meshgrid(py, px, indexing='ij')
    return (ndi.map_coordinates(mosaic, [yy, xx], order=1, mode='nearest'),
            ndi.map_coordinates(ndi.minimum_filter(mosaic, 3), [yy, xx], order=1, mode='nearest'))

# ---------------------------------------------------------------- the rivers

def river_line(rivers, names):
    """
    A river's main line from its head to its end as [(lon, lat), ...], along OpenStreetMap's ways, which run
    downstream. Where its named ways leave a gap (a lake, a stretch without a name) any other river way may fill it.
    """
    graph, inward, outward, place = collections.defaultdict(list), collections.Counter(), collections.Counter(), {}
    own = set()
    for key in sorted(rivers):
        (name, name_uk), refs, line = rivers[key]
        mine = name in names or (name_uk in names)
        for a, b, p, q in zip(refs, refs[1:], line, line[1:]):
            d = math.hypot((p[0] - q[0]) * 71300, (p[1] - q[1]) * 111200)
            graph[a].append((b, d, mine)); place[a] = p; place[b] = q
            if mine: outward[a] += 1; inward[b] += 1; own.update((a, b))
    heads = sorted(n for n in own if inward[n] == 0)
    best = (0.0, [])
    for head in heads:
        far, came, own_m, queue = {head: 0.0}, {}, {head: 0.0}, [(0.0, head)]
        while queue:
            d, a = heapq.heappop(queue)
            if d > far[a]: continue
            for b, length, mine in graph[a]:
                e = d + length * (1 if mine else 15)
                if e < far.get(b, 1e18): far[b] = e; came[b] = a; own_m[b] = own_m[a] + (length if mine else 0); heapq.heappush(queue, (e, b))
        end = max((n for n in own_m if n in own), key=lambda n: (own_m[n], n))
        if own_m[end] > best[0]:
            path = [end]
            while path[-1] != head: path.append(came[path[-1]])
            best = (own_m[end], [place[n] for n in reversed(path)])
    return best[1]

def cells_of(line):
    """The cells a line passes through, in order, each touching the one before it along a side (never only a corner)."""
    out = []
    for a, b in zip(line, line[1:]):
        (x0, y0), (x1, y1) = cell_xy(*a), cell_xy(*b)
        if not out: out.append((math.floor(y0), math.floor(x0)))
        cuts = []
        for p, q, axis in ((x0, x1, 1), (y0, y1, 0)):
            if p == q: continue
            step = 1 if q > p else -1
            for g in range(math.floor(min(p, q)) + 1, math.floor(max(p, q)) + 1): cuts.append(((g - p) / (q - p), axis, step))
        for t, axis, step in sorted(cuts):
            r, c = out[-1]
            out.append((r + step, c) if axis == 0 else (r, c + step))
    return out

def without_loops(cells):
    """A walk over cells with every loop cut out, so that no cell comes twice; the loops' cells come back beside it."""
    at, path, loops = {}, [], []
    for cell in cells:
        if cell in at:
            for gone in path[at[cell] + 1:]: del at[gone]; loops.append(gone)
            path = path[:at[cell] + 1]
        else: at[cell] = len(path); path.append(cell)
    return path, loops

def falling(values):
    """The nearest row of numbers (least squares) that never rises."""
    blocks = []
    for v in values:
        blocks.append([float(v), 1])
        while len(blocks) > 1 and blocks[-2][0] < blocks[-1][0]:
            v2, n2 = blocks.pop(); v1, n1 = blocks.pop()
            blocks.append([(v1 * n1 + v2 * n2) / (n1 + n2), n1 + n2])
    return np.concatenate([np.full(n, v) for v, n in blocks])

def surface(bed, lake_of):
    """
    A river's surface along its cells: never uphill; one level in a reservoir (lake_of: its number, 0 on the river),
    evened out between them. A dam is a step of one cell.
    """
    level = falling(bed)
    starts = np.flatnonzero(np.r_[True, np.diff(lake_of) != 0]); ends = np.r_[starts[1:], len(bed)]
    out = np.empty(len(bed))
    for a, b in zip(starts, ends):
        if lake_of[a]: out[a:b] = np.median(level[a:b])
        else: out[a:b] = ndi.gaussian_filter1d(level[a:b], LEVEL_SMOOTH_CELLS, mode='nearest')
    return np.minimum.accumulate(out)

def raster(polygons, scale=1):
    """[(outer, holes)] in degrees as a mask of the grid's cells: 0..1 shares when scale > 1."""
    im = Image.new('L', (GRID_W * scale, GRID_H * scale), 0); d = ImageDraw.Draw(im)
    for outer, holes in polygons:
        ring = [tuple(v * scale for v in cell_xy(*p)) for p in outer]
        if len(ring) < 3: continue
        d.polygon(ring, fill=255)
        for hole in holes: d.polygon([tuple(v * scale for v in cell_xy(*p)) for p in hole], fill=0)
    if scale > 1: im = im.resize((GRID_W, GRID_H), Image.BOX)
    return np.asarray(im).astype(np.float32) / 255

def draw_rivers(osm, cover, low, gone):
    """
    Puts the rivers into the cover's water and works out their surface. Returns { name: [(row, col), ...] }, the
    surface at those cells (nan elsewhere) and the numbers of the reservoirs that keep one level.
    """
    lakes = np.zeros((GRID_H, GRID_W), np.int32)
    n = 0
    for key in sorted(osm['water']):
        kind, name, outer, holes = osm['water'][key]
        if kind not in ('reservoir', 'lake', 'pond', '') or name == BELGOROD_NAME: continue
        km2 = Polygon(outer).area * 71.3 * 111.2
        if km2 < RESERVOIR_MIN_KM2 or not Polygon(outer).intersects(box(LON0, LAT0, LON1, LAT1)): continue
        n += 1
        lakes[raster([(outer, holes)]) > 0.5] = n
    lakes[gone > 0] = 0
    level = np.full((GRID_H, GRID_W), np.nan)
    paths = {}
    water = cover['water']
    with Pool() as pool: lines = pool.starmap(river_line, [(osm['rivers'], river[1]) for river in RIVERS], chunksize=1)
    for (name, names, share, width), line in zip(RIVERS, lines):
        walk = [c for c in cells_of(line)]
        path, loops = without_loops(walk)
        # what lies in the box, up to the first cell of a river that has its level already (there it has joined it)
        kept, end = [], None
        for cell in path:
            if not in_grid(*cell): continue
            if not math.isnan(level[cell]): end = level[cell]; break
            kept.append(cell)
        rows = np.array([c[0] for c in kept]); cols = np.array([c[1] for c in kept])
        bed = low[rows, cols].astype(np.float64)
        # through a reservoir that is gone the river falls evenly from its head to the foot of the broken dam
        for number in (1, 2):
            inside = np.flatnonzero(gone[rows, cols] == number)
            if len(inside) < 10: continue
            a, b = inside[0], inside[-1]
            foot = bed[a:b + 1].min() - OSKIL_FELL_M if b + 12 >= len(bed) else bed[b + 6:b + 16].min()
            bed[a:] = np.minimum(bed[a:], np.interp(np.arange(a, len(bed)), [a, b + 1], [bed[max(0, a - 6):a + 1].min(), foot]))
        lake_of = lakes[rows, cols]
        if end is not None: bed = np.maximum(bed, end)
        s = surface(bed, lake_of)
        level[rows, cols] = s
        paths[name] = kept
        # its water: a ribbon as wide as `share` makes it on every cell of the walk, more where the line runs near the middle
        for r, c in walk:
            if in_grid(r, c): water[r, c] = max(water[r, c], share)
        if width:
            metres = LineString([((p[0] - LON0) / (LON1 - LON0) * WORLD_W_M, (LAT1 - p[1]) / (LAT1 - LAT0) * WORLD_H_M) for p in line])
            r = np.array(sorted({(a + i, b + j) for a, b in kept for i in (-1, 0, 1) for j in (-1, 0, 1) if in_grid(a + i, b + j)}))
            far = shapely.distance(metres, shapely.points((r[:, 1] + 0.5) * CELL_X_M, (r[:, 0] + 0.5) * CELL_Z_M))
            np.maximum.at(water, (r[:, 0], r[:, 1]), np.clip(0.5 + (width / 2 - far) / (2 * CELL_X_M) * 1.6, 0, 1).astype(np.float32))
        print('  %-17s %4d cells, %.1f to %.1f m%s' % (name, len(kept), s[0], s[-1], '' if end is None else ', joins at %.1f' % end))
    return paths, level, lakes

def empty_reservoirs(osm, cover):
    """The two reservoirs that are gone: 1 (Oskil) and 2 (Belgorod) on what was their water in 2021, given its cover of today."""
    water = cover['water']
    lon = lon_of(np.arange(GRID_W), GRID_W)[None, :]; lat = lat_of(np.arange(GRID_H), GRID_H)[:, None]
    in_oskil = (lon > OSKIL_BED[0]) & (lon < OSKIL_BED[1]) & (lat > OSKIL_BED[2]) & (lat < OSKIL_BED[3])
    labels, _ = ndi.label((water > 0.2) & in_oskil)
    south = np.unique(labels[-3:][labels[-3:] > 0])                  # the arm that comes in from the south, no farm pond
    sizes = {k: (labels == k).sum() for k in south}
    oskil = labels == max(sizes, key=sizes.get)
    ring = [(o, h) for kind, name, o, h in osm['water'].values() if name == BELGOROD_NAME]
    belgorod = (ndi.binary_dilation(raster(ring) > 0.5, iterations=1)) & (water > 0.05)
    gone = np.where(oskil, 1, np.where(belgorod, 2, 0)).astype(np.uint8)
    rng = np.random.default_rng(7)
    patch = ndi.gaussian_filter(rng.random(water.shape), 2.5); patch = (patch - patch.min()) / (patch.max() - patch.min())
    # what OpenStreetMap has as lakes on the Oskil's bed today
    today = raster([(o, h) for k in sorted(osm['water']) for kind, name, o, h in [osm['water'][k]] if Point(o[0]).within(box(OSKIL_BED[0], OSKIL_BED[2], OSKIL_BED[1], OSKIL_BED[3]))], 4)
    dry = gone > 0
    cover['water'] = np.where(gone == 1, today, np.where(gone == 2, 0.0, water)).astype(np.float32)
    for name, old, new in (('tree', 0.55 * (patch > 0.56), 0.04), ('wetland', 0.75 * (patch <= 0.56), 0.35 + 0.3 * (patch > 0.5)),
                           ('bare', 0.45 * (patch < 0.40), 0.55 * (patch <= 0.5) + 0.12), ('crop', 0.0, 0.0), ('built', 0.0, 0.0), ('shrub', 0.0, 0.0)):
        cover[name] = np.where(gone == 1, old, np.where(gone == 2, new, cover[name])).astype(np.float32)
    print('dry beds of reservoirs that are gone: Oskil %d cells, Belgorod %d' % (oskil.sum(), belgorod.sum()))
    return gone

def water_levels(raw, wet, river, lakes):
    """
    The level of every water cell. On and beside a river: the river's at its nearest cell. A reservoir the river runs
    through: its one level. Any other water: one flat surface a body, at the height the elevation has for it.
    """
    level = np.where(wet, river, np.nan)
    near = river[tuple(ndi.distance_transform_edt(np.isnan(river), return_distances=False, return_indices=True))]
    far = ndi.distance_transform_edt(np.isnan(river))
    labels, n = ndi.label(wet)
    with_river = np.isin(labels, np.unique(labels[wet & ~np.isnan(river)]))
    for number in np.unique(lakes[wet & ~np.isnan(river)]):
        if number: level[wet & (lakes == number) & np.isnan(river)] = np.nanmedian(river[(lakes == number)])
    beside = wet & with_river & np.isnan(level) & ((far <= 3) | (raw - near < 3.0) & (far < 25))
    level[beside] = near[beside]
    rest, n = ndi.label(wet & np.isnan(level))
    if n:
        low = ndi.labeled_comprehension(raw, rest, np.arange(1, n + 1), lambda v: np.percentile(v, 25), np.float64, 0)
        level = np.where(rest > 0, np.r_[0.0, low][rest], level)
    return level

# ---------------------------------------------------------------- who holds what, the border, roads

def border_of(osm):
    """The state border between Ukraine and Russia near the box: its ways joined."""
    merged = shapely.line_merge(shapely.multilinestrings([shapely.linestrings(osm['border'][k]) for k in sorted(osm['border']) if len(osm['border'][k]) > 1]))
    lines = list(merged.geoms) if merged.geom_type == 'MultiLineString' else [merged]
    near = box(LON0 - 0.3, LAT0 - 0.3, LON1 + 0.3, LAT1 + 0.3)
    return [l for l in lines if l.intersects(near)]

def russia(border):
    """The part of the box on Russia's side of the border, as polygons: the side Belgorod is on."""
    around = box(LON0 - 0.2, LAT0 - 0.2, LON1 + 0.2, LAT1 + 0.2)
    pieces = shapely.get_parts(shapely.polygonize([shapely.node(shapely.union_all([around.exterior, *border]))]))
    pieces = [p for p in pieces if around.buffer(1e-6).contains(p)]
    ru = [p for p in pieces if p.contains(Point(36.588, 50.597))]
    ua = [p for p in pieces if p.contains(Point(36.23, 49.99))]
    if len(ru) != 1 or len(ua) != 1 or ru[0].equals(ua[0]): raise SystemExit('the border does not part Belgorod from Kharkiv')
    print('border: %d lines; pieces of the box: %s' % (len(border), sorted((round(p.area, 3) for p in pieces), reverse=True)[:5]))
    return ru[0]

def held(ru):
    """Share of each cell held by Russia: its own ground and what DeepStateMap has as occupied, joined where they meet."""
    ds = json.load(open(os.path.join(WORK, 'ds.geojson')))
    polys = []
    for f in ds['features']:
        g = shape(f['geometry']).buffer(0)
        polys.append(g.intersection(box(LON0 - 0.2, LAT0 - 0.2, LON1 + 0.2, LAT1 + 0.2)))
    whole = shapely.union_all([ru, *polys])
    # the two sources draw the border a little differently: slivers up to about 200 m between them are closed
    whole = whole.union(whole.buffer(0.0014).buffer(-0.0014))
    parts = [p for p in shapely.get_parts(whole) if p.geom_type == 'Polygon' and p.area > 1e-6]
    return raster([(list(p.exterior.coords), [list(h.coords) for h in p.interiors]) for p in parts], 4)

def rasterise_lines(lines):
    S = 4
    im = Image.new('L', (GRID_W * S, GRID_H * S), 0); d = ImageDraw.Draw(im)
    for line in lines: d.line([tuple(v * S for v in cell_xy(*c)) for c in line], fill=255, width=1)
    dist = ndi.distance_transform_edt(np.asarray(im) == 0) / S
    near = np.clip(1 - dist / LINE_REACH_CELLS, 0, 1)
    return near.reshape(GRID_H, S, GRID_W, S).max(axis=(1, 3))

def save_rgb(name, r, g, b):
    a = np.stack([np.clip(np.rint(c * 255), 0, 255).astype(np.uint8) for c in (r, g, b)], axis=-1)
    Image.fromarray(a, 'RGB').save(os.path.join(OUT, name), optimize=True)

# ---------------------------------------------------------------- all of it

def main():
    os.makedirs(OUT, exist_ok=True)
    osm = read_osm()
    fine = load_cover()
    cover = {k: down(v) for k, v in fine.items()}
    # a river narrower than a cell must still read as a river: let its densest quarter speak for the cell
    cover['water'] = np.maximum(cover['water'], 0.85 * down_max(fine['water']))
    raw, low = load_elevation()
    gone = empty_reservoirs(osm, cover)
    paths, river, lakes = draw_rivers(osm, cover, low, gone)
    cover = {k: np.rint(v * (COVER_LEVELS - 1)) / (COVER_LEVELS - 1) for k, v in cover.items()}
    wet = cover['water'] > 0.5
    level = water_levels(raw, wet, river, lakes)
    shore = ndi.distance_transform_edt(wet)                    # cells from the nearest dry cell
    inland, at = ndi.distance_transform_edt(~wet, return_indices=True)     # cells from the nearest water cell, and which
    near_level = level[tuple(at)]
    land = ndi.gaussian_filter(raw, 0.6)
    # the dry bed of a reservoir rises gently from the river to the old shore
    land = np.where((gone > 0) & ~wet, np.minimum(land, near_level + LAND_MIN_M + 0.35 * inland), land)
    # dry land stands at least a little above all the water it touches. The demand is let go of within a few cells: the
    # south's holds at any distance, which on hills lifts whole slopes below a high pond and leaves straight cliffs
    # where the nearest water changes
    beside = ndi.maximum_filter(np.where(wet, level, -1e9), size=3)
    land = np.where(inland <= BANK_CELLS, np.maximum(land, near_level + LAND_MIN_M + 0.25 * np.minimum(inland, 2) - BANK_FALL_M * np.maximum(inland - 2, 0)), land)
    land = np.maximum(land, beside + LAND_MIN_M)
    height = np.where(wet, level, np.ceil(land / LAND_STEP_M) * LAND_STEP_M) - HEIGHT_BASE_M
    if height.min() < 0 or height.max() > 215: raise SystemExit('HEIGHT_BASE_M does not fit: %.1f to %.1f' % (height.min(), height.max()))
    q = np.clip(np.rint((height + HEIGHT_OFFSET_M) * HEIGHT_STEPS_PER_M), 0, 65535).astype(np.uint32)
    depth = np.clip(shore * CELL_Z_M / DEPTH_M_PER_STEP, 0, 255)
    Image.fromarray(np.stack([(q >> 8).astype(np.uint8), (q & 255).astype(np.uint8), depth.astype(np.uint8)], axis=-1), 'RGB').save(os.path.join(OUT, 'height.png'), optimize=True)
    trees = np.rint(np.clip(cover['tree'] + 0.5 * cover['shrub'], 0, 1) * (COVER_LEVELS - 1)) / (COVER_LEVELS - 1)
    save_rgb('cover1.png', cover['water'], trees, cover['built'])
    save_rgb('cover2.png', cover['crop'], cover['wetland'], cover['bare'])
    border = border_of(osm)
    occupied = ndi.gaussian_filter(held(russia(border)), 0.8)
    roads = [osm['roads'][k] for k in sorted(osm['roads'])]; rails = [osm['rails'][k] for k in sorted(osm['rails'])]
    save_rgb('aux.png', rasterise_lines(roads), rasterise_lines(rails), occupied)
    clip = box(LON0 - 0.05, LAT0 - 0.05, LON1 + 0.05, LAT1 + 0.05)
    out = []
    for line in border:
        for part in shapely.get_parts(shapely.intersection(line.simplify(0.00008), clip)):
            if part.geom_type == 'LineString': out.append([[round(x, 5), round(y, 5)] for x, y in part.coords])
    out.sort()
    json.dump({'border': out}, open(os.path.join(OUT, 'border.json'), 'w'), separators=(',', ':'))
    json.dump({'base': HEIGHT_BASE_M, 'rivers': {k: v for k, v in paths.items()}}, open(os.path.join(WORK, 'cache', 'rivers.json'), 'w'))
    print('height above the base, m: min %.2f max %.2f; the lowest water %.2f, mean land %.1f' % (height.min(), height.max(), height[wet].min(), height[~wet].mean()))
    for k in cover: print('%-8s %.3f' % (k, cover[k].mean()))
    print('water cells %d; held by Russia %.3f; border %d lines, %d corners; road ways %d, rail ways %d' % (wet.sum(), occupied.mean(), len(out), sum(map(len, out)), len(roads), len(rails)))
    print({f: os.path.getsize(os.path.join(OUT, f)) for f in sorted(os.listdir(OUT))})

if __name__ == '__main__':
    main()
