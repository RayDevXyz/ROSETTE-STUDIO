#!/usr/bin/env python3
"""
Turn any grayscale image into a pop-in rosette plate.
White = high, black = low (use --invert to flip).

    python png2plate.py my_rosette.png                      -> my_rosette.stl
    python png2plate.py logo.png --relief 1.5 --frame --blur 0.2
    python png2plate.py depthmap.png --invert -o plates/x.stl

Good sources: depth maps from a relief/carving photo (e.g. a depth-estimation tool),
grayscale drawings, or a heightmap you paint yourself at 237 x 237 px (0.1 mm/px).
"""
import argparse
import os
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rosette as R


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("-o", "--out")
    ap.add_argument("--relief", type=float, default=2.0, help="max carving height in mm (<= 2.2 default)")
    ap.add_argument("--floor", type=float, default=0.0, help="height for pure black, mm")
    ap.add_argument("--invert", action="store_true")
    ap.add_argument("--frame", action="store_true", help="add the beaded border used by the stock plates")
    ap.add_argument("--blur", type=float, default=0.12, help="smoothing in mm")
    ap.add_argument("--gamma", type=float, default=1.0)
    ap.add_argument("--magnets", action="store_true")
    a = ap.parse_args()

    p = R.Params()
    p.relief = max(p.relief, a.relief + a.floor)
    if a.magnets:
        p.magnet = (6.3, 2.2, 1.2)
    U, V = R.plate_grid(p)
    n = U.shape[0]

    im = Image.open(a.image).convert("L")
    w, h = im.size
    s = min(w, h)
    im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s))
    im = im.resize((n, n), Image.LANCZOS)
    g = np.asarray(im, float) / 255.0
    if a.invert:
        g = 1 - g
    g = g ** a.gamma
    # image row 0 is the top -> plate +V; PIL x -> plate U
    g = np.flipud(g).T

    hgt = a.floor + a.relief * g
    if a.frame:
        hgt = np.maximum(hgt, R._frame(U, V, p))
    hgt = gaussian_filter(hgt, sigma=max(a.blur, 1e-3) / p.plate_res)

    tris = R.plate_mesh(p, hgt)
    out = a.out or os.path.splitext(a.image)[0] + ".stl"
    R.write_stl(out, tris, os.path.basename(out))
    ok, vol, _ = R.check_mesh(tris)
    print(f"wrote {out}  ({len(tris)} tris, {'watertight' if ok else 'NOT watertight'}, {vol/1000:.2f} cm3)")


if __name__ == "__main__":
    main()
