#!/usr/bin/env python3
"""
The river at the foot of the dam at Zaporizhzhia, after bake-map-donbas.py: python3 tools/bake-dam-donbas.py

A cell of the map is wider than the dam is thick, so the ground needs one or two of them to come down from the high water to
the low. As baked it came down in front of the wall and buried it. Here the cells under the wall and just behind it are made low
water too: the ground comes down behind the wall, where `heldWater` of js/regions/donbas/index.js lays the reservoir's level
over it. Only the cells round the dam change, and a second run changes nothing.
"""
import os
import numpy as np
from PIL import Image

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'donbas')
LON0, LON1, LAT0, LAT1 = 34.9, 38.2, 47.55, 49.05
WORLD_W_M, WORLD_H_M, GRID_W, GRID_H = 244372, 166747, 2048, 1024
STEPS_PER_M, OFFSET_M, DEPTH_M_PER_STEP = 128, 32, 40
LAT, LON, EAST_M, SOUTH_M, HEADING_DEG, LOW_M = 47.8690, 35.0868, 72, 63, 213, 2.4     # as places.js has the dam
R_M, CENTRE_M = 575, 515                    # the arc of js/model/buildings/dnipro-dam.js: its radius, and its centre in front of the dam's middle
BEHIND_M = 205                              # a point's four cells are no further from it than this: so far behind the wall the cells are low
ALONG_M = 350                               # either way from the middle; the banks begin here
OLD_X, OLD_Z, OLD_TURN, OLD_HALF_M = -446.6, 178.5, 0.6065, 150      # the old power house, with the river before it

cx, cz = WORLD_W_M / GRID_W, WORLD_H_M / GRID_H
x = (np.arange(GRID_W) + 0.5) * cx - WORLD_W_M / 2
z = (np.arange(GRID_H) + 0.5) * cz - WORLD_H_M / 2
dx = x[None, :] - (((LON - LON0) / (LON1 - LON0) - 0.5) * WORLD_W_M + EAST_M)
dz = z[:, None] - ((0.5 - (LAT - LAT0) / (LAT1 - LAT0)) * WORLD_H_M + SOUTH_M)
yaw = np.radians(HEADING_DEG)
fx, fz = np.sin(yaw), -np.cos(yaw)
ahead, side = dx * fx + dz * fz, dx * fz - dz * fx      # in the model's frame: +z downstream, +x the left bank
out = np.hypot(side, ahead - CENTRE_M) - R_M
s = np.arctan2(side, CENTRE_M - ahead) * R_M
low = (np.abs(s) <= ALONG_M) & (out <= BEHIND_M) & (ahead < 330)
u = (side - OLD_X) * np.cos(OLD_TURN) - (ahead - OLD_Z) * np.sin(OLD_TURN)
v = (side - OLD_X) * np.sin(OLD_TURN) + (ahead - OLD_Z) * np.cos(OLD_TURN)
low |= (np.abs(u) <= OLD_HALF_M) & (v > -20) & (v < 260) & (out < -60)

def load(name): return np.asarray(Image.open(os.path.join(HERE, name))).copy()
height, cover1, cover2 = load('height.png'), load('cover1.png'), load('cover2.png')
q = int(round((LOW_M + OFFSET_M) * STEPS_PER_M))
height[low, 0], height[low, 1] = q >> 8, q & 255
cover1[low], cover2[low] = (255, 0, 0), 0
# the banks were bare all over, like a beach: grass with some rock
bank = ~low & (cover1[..., 0] < 128) & (np.abs(out) < 330) & (np.abs(s) < 900)
cover2[bank, 2] = np.minimum(cover2[bank, 2], 70)
rows, cols = np.nonzero(low)
r0, r1, c0, c1 = rows.min() - 40, rows.max() + 40, cols.min() - 40, cols.max() + 40
dry = np.argwhere(cover1[r0:r1, c0:c1, 0] <= 127) + (r0, c0)
for r, c in zip(rows, cols):
    shore = np.sqrt((((dry - (r, c)) * (cz, cx)) ** 2).sum(axis=1).min())        # metres from the nearest dry cell
    height[r, c, 2] = min(255, max(1, int(shore / DEPTH_M_PER_STEP)))
for name, picture in (('height.png', height), ('cover1.png', cover1), ('cover2.png', cover2)):
    Image.fromarray(picture, 'RGB').save(os.path.join(HERE, name), optimize=True)
print('%d cells of low water at the dam' % low.sum())
