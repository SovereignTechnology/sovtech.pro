#!/usr/bin/env python3
"""Turns public/cam.jpg into public/cam-engraving.png: fine wavy lines that swell where the photo is light.

  python3 film/engrave.py public/cam.jpg public/cam-engraving.png

Needs only ffmpeg. The picture is drawn at twice its size and scaled down, so the lines are smooth.
"""
import math, subprocess, sys

src, dst = sys.argv[1:]
N, GAP = 1440, 11.4  # drawing size, distance between lines
INK, PAPER = (241, 236, 224), (9, 24, 37)
flt = f"crop=iw*.94:ih*.94:iw*.03:ih*.03,unsharp=13:13:1.2:5:5:0,scale={N}:{N}:flags=lanczos,unsharp=9:9:.8:5:5:0"
g = subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-vf", flt, "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True, check=True).stdout
assert len(g) == N * N
hist = sorted(g[::97])
lo, hi = hist[int(len(hist) * .06)], hist[int(len(hist) * .995)]
out = bytearray(N * N * 3)
c = N / 2
for y in range(N):
    for x in range(N):
        light = min(1, max(0, (g[y * N + x] - lo) / (hi - lo)))
        dx, dy = (x - c) / c, (y - c) / c
        # the lines bend around the middle of the picture, like a banknote's
        v = y + 60 * math.cos(dx * 1.7) * (1 - .35 * dy) + 5 * math.sin(x / 61 + dy * 3)
        d = abs((v / GAP) % 1 - .5) * 2          # 0 on a line, 1 between two
        width = .05 + .86 * light ** .95
        a = min(1, max(0, (width - d) * GAP / 2 + .5))
        if light < .22:                          # a second set of lines keeps the darks from going flat
            e = abs(((x * .72 + y * .72) / GAP) % 1 - .5) * 2
            a = max(a, .33 * min(1, max(0, (.12 - e) * GAP / 2 + .5)))
        edge = min(1, max(0, (1.0 - math.hypot(dx * 1.09, dy)) * 9))  # an oval, as on a banknote
        a *= edge
        i = (y * N + x) * 3
        for k in range(3):
            out[i + k] = int(PAPER[k] + (INK[k] - PAPER[k]) * a)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{N}x{N}", "-i", "-", "-vf", "scale=720:720:flags=area,split[a][b];[a]palettegen=max_colors=24:reserve_transparent=0[p];[b][p]paletteuse=dither=none", "-frames:v", "1", "-compression_level", "9", dst], input=bytes(out), check=True)
