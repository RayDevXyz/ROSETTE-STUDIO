#!/usr/bin/env python3
"""Renders preview PNGs of the parts (matplotlib, flat-shaded)."""
import os
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rosette as R

LIGHT = np.array([-0.4, -0.8, 0.6])
LIGHT /= np.linalg.norm(LIGHT)


def shade(tris, color):
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    k = np.clip(n @ LIGHT, 0, 1) * 0.65 + 0.35
    return np.clip(np.array(color)[None, :] * k[:, None], 0, 1)


def view_matrix(elev, azim):
    e, a = np.radians(elev), np.radians(azim)
    # camera direction (from target to eye), matplotlib-like convention
    d = np.array([np.cos(e) * np.cos(a), np.cos(e) * np.sin(a), np.sin(e)])
    up = np.array([0, 0, 1.0])
    r = np.cross(up, d); r /= np.linalg.norm(r)
    u = np.cross(d, r)
    return np.stack([r, u, d])


def draw(ax, parts, elev, azim, lim, px=700):
    """orthographic z-buffer render into an image shown on a 2D axis"""
    M = view_matrix(elev, azim)
    light_cam = np.array([-0.35, 0.55, 0.75]); light_cam /= np.linalg.norm(light_cam)
    allt, cols = [], []
    for tris, col in parts:
        n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        nc = n @ M.T
        k = np.clip(np.abs(nc) @ light_cam * 0 + np.clip(nc @ light_cam, 0, 1), 0, 1) * 0.7 + 0.3
        cols.append(np.array(col)[None] * k[:, None])
        allt.append(tris @ M.T)
    T = np.concatenate(allt); C = np.concatenate(cols)
    lo = T.reshape(-1, 3).min(0); hi = T.reshape(-1, 3).max(0)
    span = max(hi[0] - lo[0], hi[1] - lo[1]) * 1.08
    cx, cy = (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2
    s = px / span
    P = np.empty_like(T)
    P[..., 0] = (T[..., 0] - cx) * s + px / 2
    P[..., 1] = (cy - T[..., 1]) * s + px / 2
    P[..., 2] = T[..., 2]
    img = np.ones((px, px, 3)); zb = np.full((px, px), -np.inf)
    x0 = np.floor(P[:, :, 0].min(1)).astype(int).clip(0, px - 1)
    x1 = np.ceil(P[:, :, 0].max(1)).astype(int).clip(0, px - 1)
    y0 = np.floor(P[:, :, 1].min(1)).astype(int).clip(0, px - 1)
    y1 = np.ceil(P[:, :, 1].max(1)).astype(int).clip(0, px - 1)
    for i in range(len(P)):
        if x1[i] < x0[i] or y1[i] < y0[i]:
            continue
        (ax_, ay, az), (bx, by, bz), (qx, qy, qz) = P[i]
        den = (by - qy) * (ax_ - qx) + (qx - bx) * (ay - qy)
        if abs(den) < 1e-12:
            continue
        xs = np.arange(x0[i], x1[i] + 1) + 0.5
        ys = np.arange(y0[i], y1[i] + 1) + 0.5
        X, Y = np.meshgrid(xs, ys)
        w0 = ((by - qy) * (X - qx) + (qx - bx) * (Y - qy)) / den
        w1 = ((qy - ay) * (X - qx) + (ax_ - qx) * (Y - qy)) / den
        w2 = 1 - w0 - w1
        m = (w0 >= -1e-6) & (w1 >= -1e-6) & (w2 >= -1e-6)
        if not m.any():
            continue
        z = w0 * az + w1 * bz + w2 * qz
        sub = zb[y0[i]:y1[i] + 1, x0[i]:x1[i] + 1]
        upd = m & (z > sub)
        sub[upd] = z[upd]
        img[y0[i]:y1[i] + 1, x0[i]:x1[i] + 1][upd] = C[i]
    ax.imshow(np.clip(img, 0, 1))
    ax.set_axis_off()


def box(x0, x1, y0, y1, z0, z1):
    c = R.BoxCSG(); c.add(x0, x1, y0, y1, z0, z1); return c.mesh()


def place_plate(p, ptris, xshift=0.0):
    """plate coords (u,v,w) -> clip coords"""
    floor = -p.face_thick + p.socket_depth
    out = np.empty_like(ptris)
    out[..., 0] = ptris[..., 0] + xshift
    out[..., 1] = floor - ptris[..., 2]
    out[..., 2] = ptris[..., 1] + p.face / 2
    return out


WOOD = (0.72, 0.55, 0.38)
PLA = (0.93, 0.91, 0.86)
PLATE = (0.85, 0.78, 0.62)


def main(out):
    p = R.Params()
    res = 0.25
    plates = {n: R.plate_mesh(p, R.plate_heights(p, n, res), res) for n in R.DESIGNS}

    fig = plt.figure(figsize=(16, 11), dpi=110)

    # 1 assembly on a post
    ax = fig.add_subplot(2, 3, 1)
    g = p.fit_clearance
    post = box(-10, 10, g, g + 20, -25, 60)
    draw(ax, [(post, WOOD), (R.clip(p, "post"), PLA), (place_plate(p, plates["flower"]), PLATE)],
         18, -62, [(-25, 25), (-25, 25), (-25, 60)])
    ax.set_title("clip_post on a 20x20 post + flower plate")

    # 2 clip alone, front, socket visible
    ax = fig.add_subplot(2, 3, 2)
    draw(ax, [(R.clip(p, "post"), PLA)], 28, -122, [(-18, 18), (-8, 28), (-2, 34)])
    ax.set_title("clip_post: socket, crush ribs, pry notch")

    # 3 clip from behind (lips + ribs)
    ax = fig.add_subplot(2, 3, 3)
    draw(ax, [(R.clip(p, "post"), PLA)], 60, 115, [(-18, 18), (-8, 28), (-2, 34)])
    ax.set_title("clip_post from behind: snap lips + crush ribs")

    # 4 edge clip on a shelf (shelf is horizontal: rotate clip so X = vertical)
    ax = fig.add_subplot(2, 3, 4)
    def rot(t):  # clip (x,y,z) -> world (z, y, x): shelf runs along world X, thickness along world Z
        o = t.copy(); o[..., 0] = t[..., 2]; o[..., 2] = -t[..., 0]; return o
    shelf = box(-10, 10, g, 70, 0, 110)        # in clip coords: x=thickness, y=depth, z=length
    clipe = R.clip(p, "edge")
    pl = place_plate(p, plates["classic"])
    draw(ax, [(rot(shelf), WOOD), (rot(clipe), PLA), (rot(pl), PLATE)],
         24, -130, None)
    ax.set_title("clip_edge on a 20 mm shelf front + classic plate")

    # 5 plates, 2x2 layout
    ax = fig.add_subplot(2, 3, (5, 6))
    parts = []
    for i, (n, t) in enumerate(plates.items()):
        t = t.copy(); t[..., 0] += (i % 2 - 0.5) * 27; t[..., 1] -= (i // 2 - 0.5) * 27
        parts.append((t, PLATE))
    draw(ax, parts, 62, -100, None)
    ax.set_title("plates: classic · flower · sunburst · blank")

    plt.tight_layout()
    fig.savefig(out, facecolor="white")
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "preview.png")


def main_corner(out):
    p = R.Params()
    g = p.fit_clearance
    res = 0.25
    pl = R.plate_mesh(p, R.plate_heights(p, "classic", res), res)
    xo = -p.panel - g - p.wall
    xc, zc = xo + p.face / 2, -p.shelf / 2
    floor = -p.face_thick + p.socket_depth
    plc = np.empty_like(pl)
    plc[..., 0] = pl[..., 0] + xc
    plc[..., 1] = floor - pl[..., 2]
    plc[..., 2] = pl[..., 1] + zc
    L = R.corner_l(p, "left", as_printed=False)
    panel = box(-20, 0, g, 60, -70, 70)
    shelf = box(0, 90, g, 60, -20, 0)

    fig = plt.figure(figsize=(16, 6), dpi=110)
    ax = fig.add_subplot(1, 3, 1)
    draw(ax, [(panel, WOOD), (shelf, WOOD), (L, PLA), (plc, PLATE)], 22, -110, None)
    ax.set_title("corner_L_left where shelf meets side panel")
    ax = fig.add_subplot(1, 3, 2)
    draw(ax, [(L, PLA), (plc, PLATE)], 8, -95, None)
    ax.set_title("front view")
    ax = fig.add_subplot(1, 3, 3)
    draw(ax, [(L, PLA)], 35, 60, None)
    ax.set_title("from behind: shelf clamp, panel legs, crush ribs")
    plt.tight_layout()
    fig.savefig(out, facecolor="white")
    print("wrote", out)
