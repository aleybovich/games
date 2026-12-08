#!/usr/bin/env python3
"""Packs the photo-scanned materials of docs/ASSETS.md into the texture sheets the game loads.

  python3 tools/pack-textures.py <folder with the downloaded maps>

Each sheet is a 1024 x 1024 greyscale JPG of four 512 x 512 tiles; js/core/textures.js puts the four tiles into the
red, green, blue and alpha channels of one texture (so a material costs a channel, not a sampler). Every tile is the
brightness of a seamless 1K map, stretched to the full range. The names of the source files are those the two
libraries give their downloads (see docs/ASSETS.md for the links and the licence). The waterfall's foam is a
tile by itself (foam.jpg)."""
import sys
from pathlib import Path
from PIL import Image
import numpy as np

TILE = 512
SHEETS = {
    # red, green, blue, alpha
    'glacier': ['Ice002_1K-JPG_Color.jpg', 'snow_field_aerial_diff_1k.jpg', 'rocks_ground_01_diff_1k.jpg',
                'Ice002_1K-JPG_Displacement.jpg'],
    'rock': ['marble_cliff_05_diff_1k.jpg', 'dark_rock_02_diff_1k.jpg', 'dark_rock_02_disp_1k.jpg',
             'rocks_ground_01_diff_1k.jpg'],
}
# a picture of one tile: the foam of the falling water
SINGLES = {'foam': 'Foam003_1K-JPG_Opacity.jpg'}
# how much of the darkest and brightest pixels is clipped when a tile is stretched to the full range (per cent)
CLIP = {'default': (0.5, 99.5), 'Foam003_1K-JPG_Opacity.jpg': (0, 100)}


def tile(path):
    grey = np.asarray(Image.open(path).convert('L').resize((TILE, TILE), Image.LANCZOS), dtype=np.float32)
    low, high = np.percentile(grey, CLIP.get(path.name, CLIP['default']))
    return np.clip((grey - low) / max(1.0, high - low), 0, 1)


def main(folder, out):
    for name, files in SHEETS.items():
        sheet = np.zeros((TILE * 2, TILE * 2), dtype=np.float32)
        for i, file in enumerate(files):
            x, y = (i % 2) * TILE, (i // 2) * TILE
            sheet[y:y + TILE, x:x + TILE] = tile(Path(folder) / file)
        Image.fromarray((sheet * 255 + 0.5).astype(np.uint8), 'L').save(Path(out) / f'{name}.jpg', quality=84, optimize=True)
        print(name, (Path(out) / f'{name}.jpg').stat().st_size)
    for name, file in SINGLES.items():
        Image.fromarray((tile(Path(folder) / file) * 255 + 0.5).astype(np.uint8), 'L').save(Path(out) / f'{name}.jpg', quality=84, optimize=True)
        print(name, (Path(out) / f'{name}.jpg').stat().st_size)


if __name__ == '__main__':
    main(sys.argv[1], Path(__file__).resolve().parent.parent / 'textures')
