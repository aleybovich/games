#!/usr/bin/env python3
"""Bakes the game's real map (heli/data/*.png) from open geodata. A development tool: the game never runs it.

Inputs, downloaded by hand into a work folder (argument 1):
  terr/11_<x>_<y>.png   Mapzen/Tilezen "terrarium" elevation tiles, zoom 11, covering the box
  wc30.tif wc33.tif     ESA WorldCover 2021 v200 tiles N45E030 and N45E033 (10 m land cover)
  ds.geojson            DeepStateMap occupied-territory polygon (the front line), one day's snapshot
  ne_roads.geojson ne_rail.geojson   Natural Earth 10m roads and railroads
Output (argument 2, heli/data): height.png cover1.png cover2.png aux.png, each GRID_W x GRID_H, plus lines.json.
Needs Python 3 with numpy, Pillow and scipy.
"""
import json, math, sys, os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

Image.MAX_IMAGE_PIXELS = None
WORK, OUT = sys.argv[1], sys.argv[2]

# The box and the grid. Keep in step with js/model/geo.js.
LON0, LON1, LAT0, LAT1 = 30.3, 33.6, 46.0, 47.25
GRID_W, GRID_H = 2048, 1024
SUB = 2                                   # land cover is first gathered on a grid twice as fine
HEIGHT_OFFSET_M, HEIGHT_STEPS_PER_M = 32.0, 256.0
SEA_LINK_MAX_M = 2.5                      # water bodies whose surface is below this are drawn at sea level
LAND_MIN_M = 0.7                          # dry land never sits lower than this
DEPTH_M_PER_STEP = 40.0                   # blue channel of height.png: distance from the shore
LINE_REACH_CELLS = 3.0                    # roads and rails fade out this far from their centre line
WC = {'tree': 10, 'shrub': 20, 'grass': 30, 'crop': 40, 'built': 50, 'bare': 60, 'water': 80, 'wetland': 90}

def lon_of(col, n): return LON0 + (col + 0.5) / n * (LON1 - LON0)
def lat_of(row, n): return LAT1 - (row + 0.5) / n * (LAT1 - LAT0)

def load_cover():
    """Fractions of each land-cover class on the fine grid, from the two WorldCover tiles."""
    W, H = GRID_W * SUB, GRID_H * SUB
    out = {k: np.zeros((H, W), np.float32) for k in WC}
    count = np.zeros((H, W), np.float32)
    for name, tile_lon in (('wc30.tif', 30.0), ('wc33.tif', 33.0)):
        im = Image.open(os.path.join(WORK, name))
        px = 12000.0                                         # pixels per degree; the tile's top edge is 48N
        c0 = max(0, int((LON0 - tile_lon) * px)); c1 = min(36000, int(math.ceil((LON1 - tile_lon) * px)))
        r0 = int((48.0 - LAT1) * px); r1 = int(math.ceil((48.0 - LAT0) * px))
        if c1 <= c0: continue
        a = np.asarray(im.crop((c0, r0, c1, r1)))
        lon = tile_lon + (np.arange(c0, c1) + 0.5) / px
        lat = 48.0 - (np.arange(r0, r1) + 0.5) / px
        col = np.clip(((lon - LON0) / (LON1 - LON0) * W).astype(np.int64), 0, W - 1)
        row = np.clip(((LAT1 - lat) / (LAT1 - LAT0) * H).astype(np.int64), 0, H - 1)
        col_starts = np.flatnonzero(np.r_[True, np.diff(col) > 0]); cols = col[col_starts]
        row_starts = np.flatnonzero(np.r_[True, np.diff(row) > 0]); rows = row[row_starts]
        def gather(mask):
            s = np.add.reduceat(mask.astype(np.float32), row_starts, axis=0)
            return np.add.reduceat(s, col_starts, axis=1)
        n = gather(np.ones(a.shape, np.uint8))
        count[np.ix_(rows, cols)] += n
        for k, code in WC.items():
            # open sea far from any coast carries no data (0) in WorldCover: it is water
            mask = (a == code) | (a == 0) if k == 'water' else a == code
            out[k][np.ix_(rows, cols)] += gather(mask)
        del a
    count = np.maximum(count, 1)
    return {k: v / count for k, v in out.items()}

def down(a):
    return a.reshape(GRID_H, SUB, GRID_W, SUB).mean(axis=(1, 3))
def down_max(a):
    return a.reshape(GRID_H, SUB, GRID_W, SUB).max(axis=(1, 3))

def load_elevation():
    """Elevation in metres at every grid cell centre, from the terrarium tiles (Web Mercator)."""
    z = 11
    names = [f for f in os.listdir(os.path.join(WORK, 'terr')) if f.startswith(f'{z}_')]
    xs = sorted({int(f.split('_')[1]) for f in names}); ys = sorted({int(f.split('_')[2].split('.')[0]) for f in names})
    mosaic = np.zeros((len(ys) * 256, len(xs) * 256), np.float32)
    for f in names:
        x = int(f.split('_')[1]); y = int(f.split('_')[2].split('.')[0])
        t = np.asarray(Image.open(os.path.join(WORK, 'terr', f)).convert('RGB')).astype(np.float32)
        mosaic[(y - ys[0]) * 256:(y - ys[0] + 1) * 256, (x - xs[0]) * 256:(x - xs[0] + 1) * 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
    mosaic = np.clip(mosaic, -60, 400)                         # the tiles carry a few wild spikes
    mosaic = ndi.gaussian_filter(mosaic, 1.1)                  # the grid is coarser than the tiles: average first
    n = 2 ** z
    lon = lon_of(np.arange(GRID_W), GRID_W); lat = lat_of(np.arange(GRID_H), GRID_H)
    px = (lon + 180) / 360 * n * 256 - xs[0] * 256 - 0.5
    py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n * 256 - ys[0] * 256 - 0.5
    yy, xx = np.meshgrid(py, px, indexing='ij')
    return ndi.map_coordinates(mosaic, [yy, xx], order=1, mode='nearest')

def drain_kakhovka(cover):
    """The Kakhovka reservoir emptied in June 2023; the 2021 land cover still shows it full. Above the dam only a
    river thread is kept, the rest becomes young willow forest, reed and sand, as it is today."""
    water = cover['water']
    lon = lon_of(np.arange(GRID_W), GRID_W)[None, :]; lat = lat_of(np.arange(GRID_H), GRID_H)[:, None]
    region = (lon > 33.385) & (lat > 46.74) & (lat < 47.2) & (water > 0.5)
    dist = ndi.distance_transform_edt(water > 0.5)
    widest = ndi.maximum_filter(dist, size=41)
    keep = dist > 0.72 * widest
    dry = region & ~keep
    rng = np.random.default_rng(7)
    patch = ndi.gaussian_filter(rng.random(water.shape), 3); patch = (patch - patch.min()) / (patch.max() - patch.min())
    cover['water'] = np.where(dry, 0.0, water)
    cover['tree'] = np.where(dry, 0.25 + 0.6 * (patch > 0.5), cover['tree'])
    cover['wetland'] = np.where(dry, 0.5 * (patch <= 0.5), cover['wetland'])
    cover['bare'] = np.where(dry, 0.35 * (patch < 0.38), cover['bare'])
    return dry

def water_levels(raw, wet):
    """One flat surface per water body: the sea and everything near its level at 0, ponds at their own height."""
    labels, n = ndi.label(wet)
    level = np.zeros(raw.shape, np.float32)
    if n:
        idx = np.arange(1, n + 1)
        low = ndi.labeled_comprehension(raw, labels, idx, lambda v: np.percentile(v, 25), np.float32, 0)
        low = np.where(low < SEA_LINK_MAX_M, 0.0, low)
        level = np.r_[0.0, low][labels]
    return level

def rasterise_occupied():
    ds = json.load(open(os.path.join(WORK, 'ds.geojson')))
    S = 4
    im = Image.new('L', (GRID_W * S, GRID_H * S), 0); d = ImageDraw.Draw(im)
    def xy(c): return ((c[0] - LON0) / (LON1 - LON0) * GRID_W * S, (LAT1 - c[1]) / (LAT1 - LAT0) * GRID_H * S)
    for f in ds['features']:
        g = f['geometry']; polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
        for poly in polys:
            d.polygon([xy(c) for c in poly[0]], fill=255)
            for hole in poly[1:]: d.polygon([xy(c) for c in hole], fill=0)
    return np.asarray(im.resize((GRID_W, GRID_H), Image.BOX)).astype(np.float32) / 255

def clip_lines(path, pad=0.05):
    out = []
    data = json.load(open(os.path.join(WORK, path)))
    for f in data['features']:
        g = f['geometry']
        if not g or 'Ferry' in str(f['properties'].get('type', '')): continue
        for line in (g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]):
            run = []
            for c in line:
                inside = LON0 - pad <= c[0] <= LON1 + pad and LAT0 - pad <= c[1] <= LAT1 + pad
                if inside: run.append([round(c[0], 4), round(c[1], 4)])
                elif len(run) > 1: out.append(run); run = []
                else: run = []
            if len(run) > 1: out.append(run)
    return out

def rasterise_lines(lines):
    S = 4
    im = Image.new('L', (GRID_W * S, GRID_H * S), 0); d = ImageDraw.Draw(im)
    for line in lines:
        d.line([((c[0] - LON0) / (LON1 - LON0) * GRID_W * S, (LAT1 - c[1]) / (LAT1 - LAT0) * GRID_H * S) for c in line], fill=255, width=1)
    dist = ndi.distance_transform_edt(np.asarray(im) == 0) / S
    near = np.clip(1 - dist / LINE_REACH_CELLS, 0, 1)
    return near.reshape(GRID_H, S, GRID_W, S).max(axis=(1, 3))

def save_rgb(name, r, g, b):
    a = np.stack([np.clip(np.rint(c * 255), 0, 255).astype(np.uint8) for c in (r, g, b)], axis=-1)
    Image.fromarray(a, 'RGB').save(os.path.join(OUT, name), optimize=True)

def main():
    fine = load_cover()
    cover = {k: down(v) for k, v in fine.items()}
    # a river narrower than a cell must still read as a river: let its densest quarter speak for the cell
    cover['water'] = np.maximum(cover['water'], 0.85 * down_max(fine['water']))
    drained = drain_kakhovka(cover)
    wet = cover['water'] > 0.5
    raw = load_elevation()
    level = water_levels(raw, wet)
    shore = ndi.distance_transform_edt(wet)                    # cells from the nearest dry cell
    inland = ndi.distance_transform_edt(~wet)                  # cells from the nearest water cell
    near_level = level[tuple(ndi.distance_transform_edt(~wet, return_distances=False, return_indices=True))]
    land = ndi.gaussian_filter(np.maximum(raw, LAND_MIN_M), 0.6)
    land = np.where(drained, np.maximum(land, 3.0), land)
    # dry land stands at least a little above the water it borders, and rises away from it
    land = np.maximum(land, near_level + LAND_MIN_M + 0.25 * np.minimum(inland, 6))
    height = np.where(wet, level, land)
    q = np.clip(np.rint((height + HEIGHT_OFFSET_M) * HEIGHT_STEPS_PER_M), 0, 65535).astype(np.uint32)
    depth = np.clip(shore * (138956.0 / GRID_H) / DEPTH_M_PER_STEP, 0, 255)
    Image.fromarray(np.stack([(q >> 8).astype(np.uint8), (q & 255).astype(np.uint8), depth.astype(np.uint8)], axis=-1), 'RGB').save(os.path.join(OUT, 'height.png'), optimize=True)
    trees = np.clip(cover['tree'] + 0.5 * cover['shrub'], 0, 1)
    save_rgb('cover1.png', cover['water'], trees, cover['built'])
    save_rgb('cover2.png', cover['crop'], cover['wetland'], cover['bare'])
    roads = clip_lines('ne_roads.geojson'); rails = clip_lines('ne_rail.geojson')
    occupied = ndi.gaussian_filter(rasterise_occupied(), 0.8)
    save_rgb('aux.png', rasterise_lines(roads), rasterise_lines(rails), occupied)
    json.dump({'roads': roads, 'rails': rails}, open(os.path.join(OUT, 'lines.json'), 'w'), separators=(',', ':'))
    print('height m: min %.1f max %.1f mean land %.1f' % (height.min(), height.max(), height[~wet].mean()))
    for k in cover: print('%-8s %.3f' % (k, cover[k].mean()))
    print('occupied share %.3f, roads %d, rails %d' % (occupied.mean(), len(roads), len(rails)))

main()
