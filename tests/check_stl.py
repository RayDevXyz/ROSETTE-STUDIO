#!/usr/bin/env python3
"""Checks every STL in a folder: closed + consistently oriented (watertight) and positive volume.
   python tests/check_stl.py tests/out"""
import glob, os, struct, sys
import numpy as np

def load(path):
    d = open(path, "rb").read()
    n = struct.unpack("<I", d[80:84])[0]
    rec = np.frombuffer(d[84:84 + n * 50], dtype=np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]), count=n)
    return rec["v"].astype(float)

def check(tris):
    v = np.round(tris.reshape(-1, 3), 4)
    uniq, inv = np.unique(v, axis=0, return_inverse=True)
    f = inv.reshape(-1, 3)
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    fwd = {tuple(x) for x in e.tolist()}
    ok = len(fwd) == len(e) and all((b, a) in fwd for a, b in fwd)
    t = uniq[f]
    vol = np.einsum("ij,ij->i", t[:, 0], np.cross(t[:, 1], t[:, 2])).sum() / 6
    return ok, vol, uniq.min(0), uniq.max(0)

folder = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "out")
bad = 0
for p in sorted(glob.glob(os.path.join(folder, "*.stl"))):
    ok, vol, lo, hi = check(load(p))
    bad += (not ok) or vol <= 0
    s = hi - lo
    print(f"{'OK ' if ok and vol > 0 else 'BAD'} {os.path.basename(p):38s} {vol/1000:6.2f} cm3  {s[0]:.1f} x {s[1]:.1f} x {s[2]:.1f} mm")
sys.exit(1 if bad else 0)
