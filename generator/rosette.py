#!/usr/bin/env python3
"""
Corner Rosette System -- parametric generator (no OpenSCAD needed).

Parts
  corner_L_*  : L-shaped block for the joint where a shelf meets a side panel (left/right)
  clip_post   : wraps a 20x20 mm square post on 3 sides and snaps behind it with lips
  clip_edge   : U-clamp that pushes onto the front edge of a 20 mm thick shelf
  fit_test_*  : 6 mm slices of the clips, to test the press fit before a full print
  plate_*     : interchangeable rosette plates that pop into the clip's socket

All sizes are in mm. Change the values in Params, then run:
    python rosette.py                 # writes STLs to ./stl
    python rosette.py --magnets       # adds a pocket for a 6x2 magnet (clip) / 6x1 magnet (plate)

Requires numpy and scipy only.
"""
import argparse
import os
import struct
from dataclasses import dataclass, field

import numpy as np
from scipy.ndimage import gaussian_filter


# --------------------------------------------------------------------------- parameters
@dataclass
class Params:
    profile: float = 20.0          # the square shelf/post section (20 x 20)
    fit_clearance: float = 0.15    # gap per side between the channel and the wood
    crush_rib: float = 0.35        # rib height into that gap -> 0.20 mm interference per side
    rib_width: float = 0.8
    wall: float = 2.0              # leg thickness

    face: float = 32.0             # square face size; also the clip length
    face_floor: float = 1.6        # material behind the socket
    socket: float = 24.0           # square socket opening
    socket_depth: float = 2.4      # = plate base thickness, so plates sit flush
    socket_clearance: float = 0.15 # gap per side between plate and socket
    socket_rib: float = 0.25       # -> 0.10 mm interference per side (pop in / pop out)

    edge_leg_depth: float = 14.0   # how far the edge-clip legs reach over/under the shelf

    panel: float = 20.0            # L-corner: side panel / upright thickness
    shelf: float = 20.0            # L-corner: shelf thickness
    arm: float = 40.0              # L-corner: arm length measured from the joint
    lip: float = 1.2               # post-clip snap lip
    lip_thick: float = 2.0
    lip_steps: int = 5             # stair-stepped lead-in on the lip

    frame_step: float = 0.8        # decorative stepped edge on the face
    frame_step_w: float = 1.0
    groove_offset: float = 1.0     # decorative groove around the socket
    groove_w: float = 0.6
    groove_d: float = 0.5
    notch_w: float = 6.0           # pry notch for popping plates out
    notch_d: float = 1.5

    relief: float = 2.2            # max carving height on top of the plate base
    plate_chamfer: float = 0.4
    plate_res: float = 0.1         # heightmap resolution

    magnet: tuple = None           # (size, clip_depth, plate_depth) e.g. (6.3, 2.2, 1.2)

    @property
    def plate_size(self):
        return self.socket - 2 * self.socket_clearance

    @property
    def face_thick(self):
        t = self.socket_depth + self.face_floor
        if self.magnet:
            t += self.magnet[1]
        return t


# --------------------------------------------------------------------------- box CSG
class BoxCSG:
    """Axis-aligned box union/difference, meshed exactly on a rectilinear grid.
    Gives a watertight mesh with very few triangles."""

    def __init__(self):
        self.ops = []

    def add(self, x0, x1, y0, y1, z0, z1):
        self.ops.append((1, min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1), min(z0, z1), max(z0, z1)))

    def cut(self, x0, x1, y0, y1, z0, z1):
        self.ops.append((-1, min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1), min(z0, z1), max(z0, z1)))

    def mesh(self):
        ax = [np.unique(np.round([o[1 + 2 * a + k] for o in self.ops for k in (0, 1)], 4)) for a in range(3)]
        cen = [(g[:-1] + g[1:]) / 2 for g in ax]
        X, Y, Z = np.meshgrid(*cen, indexing="ij")
        occ = np.zeros(X.shape, bool)
        for s, x0, x1, y0, y1, z0, z1 in self.ops:
            m = (X > x0) & (X < x1) & (Y > y0) & (Y < y1) & (Z > z0) & (Z < z1)
            occ = occ | m if s > 0 else occ & ~m
        occ = np.pad(occ, 1)
        tris = []
        for a in range(3):
            b, c = (a + 1) % 3, (a + 2) % 3
            sl0 = [slice(1, -1)] * 3
            sl1 = [slice(1, -1)] * 3
            sl0[a] = slice(0, -1)
            sl1[a] = slice(1, None)
            A, B = occ[tuple(sl0)], occ[tuple(sl1)]
            for sign, mask in ((1, A & ~B), (-1, ~A & B)):
                idx = np.argwhere(mask)
                for k in idx:
                    pa = ax[a][k[a]]
                    b0, b1 = ax[b][k[b]], ax[b][k[b] + 1]
                    c0, c1 = ax[c][k[c]], ax[c][k[c] + 1]
                    quad = []
                    for bb, cc in ((b0, c0), (b1, c0), (b1, c1), (b0, c1)):
                        v = [0.0, 0.0, 0.0]
                        v[a], v[b], v[c] = pa, bb, cc
                        quad.append(v)
                    if sign < 0:
                        quad = quad[::-1]
                    tris += [[quad[0], quad[1], quad[2]], [quad[0], quad[2], quad[3]]]
        return np.array(tris, float)


# --------------------------------------------------------------------------- clip
def clip(p: Params, mode="post", length=None, fit_test=False):
    """Coordinates: Z = clip length (print standing on z=0), X across the wood,
    Y = depth; wood front face at y = +clearance, face of the clip towards -Y."""
    c = BoxCSG()
    g, w, P = p.fit_clearance, p.wall, p.profile
    hi = P / 2 + g                       # inner half width of the channel
    F = p.face
    L = length or F
    Tf = 1.6 if fit_test else p.face_thick
    depth = P + 2 * g if mode == "post" else p.edge_leg_depth
    fx = hi + w if fit_test else F / 2

    assert F / 2 >= hi + w, "face must be at least as wide as the clip legs"

    # face block + legs
    c.add(-fx, fx, -Tf, 0, 0, L)
    c.add(-hi - w, -hi, -Tf, depth, 0, L)
    c.add(hi, hi + w, -Tf, depth, 0, L)

    # crush ribs on the legs (grip the wood sides)
    r, rw = p.crush_rib, p.rib_width / 2
    for yc in (depth * 0.3, depth * 0.75):
        c.add(-hi, -hi + r, yc - rw, yc + rw, 0, L)
        c.add(hi - r, hi, yc - rw, yc + rw, 0, L)
    # ribs on the back of the face (take up front/back slack)
    for xc in (-P / 4, P / 4):
        c.add(xc - rw, xc + rw, 0, r, 0, L)

    # snap lips behind the post, with stepped lead-in
    if mode == "post":
        y_in = depth
        for i in range(p.lip_steps):
            prot = p.lip * (p.lip_steps - i) / p.lip_steps
            y1 = y_in + p.lip_thick * (i + 1) / p.lip_steps
            c.add(-hi - w, -hi + prot, y_in, y1, 0, L)
            c.add(hi - prot, hi + w, y_in, y1, 0, L)

    if fit_test:
        return c.mesh()

    zc = F / 2
    S = p.socket
    front = -Tf
    floor = front + p.socket_depth

    # decorative stepped outer edge
    st, sw = p.frame_step, p.frame_step_w
    c.cut(-F, F, front - 1, front + st, -1, sw)
    c.cut(-F, F, front - 1, front + st, F - sw, F + 1)
    c.cut(-F / 2 - 1, -F / 2 + sw, front - 1, front + st, -1, F + 1)
    c.cut(F / 2 - sw, F / 2 + 1, front - 1, front + st, -1, F + 1)

    add_socket(c, p, 0.0, zc, front)

    return c.mesh()


def add_socket(c, p: Params, xc, zc, front):
    """Cuts the plate socket (with groove ring, pry notch, crush ribs, optional magnet)
    into a face whose front plane is y = front, centred on (xc, zc)."""
    S = p.socket
    floor = front + p.socket_depth
    rw = p.rib_width / 2
    go = S / 2 + p.groove_offset
    gw, gd = p.groove_w, p.groove_d
    for sgn in (-1, 1):
        c.cut(xc - go - gw, xc + go + gw, front - 1, front + gd, zc + sgn * go, zc + sgn * (go + gw))
        c.cut(xc + sgn * go, xc + sgn * (go + gw), front - 1, front + gd, zc - go - gw, zc + go + gw)
    c.cut(xc - S / 2, xc + S / 2, front - 1, floor, zc - S / 2, zc + S / 2)
    c.cut(xc - p.notch_w / 2, xc + p.notch_w / 2, front - 1, floor, zc - S / 2 - p.notch_d, zc - S / 2 + 0.01)
    sr = p.socket_rib
    for off in (-6, 6):
        c.add(xc - S / 2, xc - S / 2 + sr, front + 0.4, floor, zc + off - rw, zc + off + rw)
        c.add(xc + S / 2 - sr, xc + S / 2, front + 0.4, floor, zc + off - rw, zc + off + rw)
        c.add(xc + off - rw, xc + off + rw, front + 0.4, floor, zc - S / 2, zc - S / 2 + sr)
        c.add(xc + off - rw, xc + off + rw, front + 0.4, floor, zc + S / 2 - sr, zc + S / 2)
    if p.magnet:
        m, md, _ = p.magnet
        c.cut(xc - m / 2, xc + m / 2, floor - 0.01, floor + md, zc - m / 2, zc + m / 2)


def corner_l(p: Params, hand="left", outer_leg=True, as_printed=True):
    """L-shaped block for the joint where a shelf meets a side panel / upright.

    Front view (hand='left' = panel on the left, shelf running to the right):
        panel front  : x in [-panel, 0], all z
        shelf front  : z in [-shelf, 0], x > 0
    The rosette boss sits over the joint, one arm runs up the panel, one along the shelf.
    For the corner UNDER a shelf, rotate the other-handed part 180 degrees.
    """
    c = BoxCSG()
    g, w = p.fit_clearance, p.wall
    Pp, Ts = p.panel, p.shelf
    F, A = p.face, p.arm
    Tf = p.face_thick
    front = -Tf
    D = p.edge_leg_depth
    r, rw = p.crush_rib, p.rib_width / 2

    xo = -Pp - g - w                 # outer face of the outer panel leg
    bx0, bx1 = xo, xo + F            # rosette boss
    bz0, bz1 = -Ts / 2 - F / 2, -Ts / 2 + F / 2
    ax1 = g + w                      # right edge of the vertical arm
    sz0, sz1 = -Ts - g - w, g + w    # vertical extent of the horizontal arm
    top = max(A, bz1 + 4)
    right = max(A, bx1 + 4)

    # face
    c.add(bx0, bx1, front, 0, bz0, bz1)                 # boss
    c.add(xo, ax1, front, 0, bz1 - 1, top)              # arm up the panel
    c.add(bx1 - 1, right, front, 0, sz0, sz1)           # arm along the shelf

    # legs on the panel
    if outer_leg:
        c.add(xo, -Pp - g, front, D, bz0, top)
        for yc in (D * 0.3, D * 0.75):
            c.add(-Pp - g, -Pp - g + r, yc - rw, yc + rw, bz0, top)
    c.add(g, ax1, front, D, g, top)                     # inner leg above the shelf
    c.add(g, ax1, front, D, bz0, -Ts - g)               # inner leg below the shelf
    # clamp on the shelf
    c.add(g, right, front, D, g, g + w)                 # on top of the shelf
    c.add(g, right, front, D, -Ts - g - w, -Ts - g)     # under the shelf
    for yc in (D * 0.3, D * 0.75):
        c.add(g - r, g, yc - rw, yc + rw, g, top)               # panel, above shelf
        c.add(g - r, g, yc - rw, yc + rw, bz0, -Ts - g)         # panel, below shelf
        c.add(g, right, yc - rw, yc + rw, g - r, g)             # shelf top
        c.add(g, right, yc - rw, yc + rw, -Ts - g, -Ts - g + r) # shelf bottom
    # ribs on the back of the face (press against the wood fronts)
    for xc in (-Pp * 0.75, -Pp * 0.25):
        c.add(xc - rw, xc + rw, 0, r, bz0, top)
    for zc in (-Ts * 0.75, -Ts * 0.25):
        c.add(2 * w + 1, right, 0, r, zc - rw, zc + rw)

    # decorative fluting: groove separating boss and arms + a flute down each arm
    gw, gd = p.groove_w, p.groove_d
    c.cut(xo - 1, ax1 + 1, front - 1, front + gd, bz1 + 1.0, bz1 + 1.0 + gw)
    c.cut(bx1 + 1.0, bx1 + 1.0 + gw, front - 1, front + gd, sz0 - 1, sz1 + 1)
    mx = (xo + ax1) / 2
    c.cut(mx - gw / 2, mx + gw / 2, front - 1, front + gd, bz1 + 4.0, top - 3)
    mz = (sz0 + sz1) / 2
    c.cut(bx1 + 4.0, right - 3, front - 1, front + gd, mz - gw / 2, mz + gw / 2)

    add_socket(c, p, (bx0 + bx1) / 2, (bz0 + bz1) / 2, front)

    t = c.mesh()
    if hand == "right":
        t = t.copy(); t[..., 0] *= -1; t = t[:, ::-1]   # mirror + fix winding
    if as_printed:   # face down on the bed, legs up
        o = np.empty_like(t)
        o[..., 0] = t[..., 0]
        o[..., 1] = -t[..., 2]
        o[..., 2] = t[..., 1] + Tf
        t = o
    return t


# --------------------------------------------------------------------------- plates
def plate_grid(p: Params, res=None):
    res = res or p.plate_res
    s = p.plate_size
    n = int(round(s / res)) + 1
    u = np.linspace(-s / 2, s / 2, n)
    U, V = np.meshgrid(u, u, indexing="ij")
    return U, V


def plate_mesh(p: Params, h, res=None):
    """h: heights (0..relief) on the plate_grid. Returns triangles (plate lying flat, carving up)."""
    U, V = plate_grid(p, res)
    n = U.shape[0]
    s = p.plate_size
    base = p.socket_depth
    top = base + np.clip(h, 0, p.relief)
    d = s / 2 - np.maximum(np.abs(U), np.abs(V))
    top = np.minimum(top, base - p.plate_chamfer + d)

    T = np.stack([U, V, top], -1)
    tris = []
    a, b = T[:-1, :-1], T[1:, :-1]
    cc, dd = T[1:, 1:], T[:-1, 1:]
    tris.append(np.stack([a, b, cc], -2).reshape(-1, 3, 3))
    tris.append(np.stack([a, cc, dd], -2).reshape(-1, 3, 3))

    # boundary loop, counter-clockwise seen from above
    idx = [(i, 0) for i in range(n - 1)] + [(n - 1, j) for j in range(n - 1)] + \
          [(i, n - 1) for i in range(n - 1, 0, -1)] + [(0, j) for j in range(n - 1, 0, -1)]
    loop_top = np.array([T[i, j] for i, j in idx])

    if p.magnet:
        m, _, md = p.magnet
        bot = np.where(np.maximum(np.abs(U), np.abs(V)) < m / 2, md, 0.0)
        Bm = np.stack([U, V, bot], -1)
        a, b = Bm[:-1, :-1], Bm[1:, :-1]
        cc, dd = Bm[1:, 1:], Bm[:-1, 1:]
        tris.append(np.stack([a, cc, b], -2).reshape(-1, 3, 3))
        tris.append(np.stack([a, dd, cc], -2).reshape(-1, 3, 3))
        loop_bot = np.array([Bm[i, j] for i, j in idx])
    else:
        loop_bot = loop_top.copy()
        loop_bot[:, 2] = 0
        ctr = np.array([0, 0, 0.0])
        nb = len(loop_bot)
        fan = [[ctr, loop_bot[(k + 1) % nb], loop_bot[k]] for k in range(nb)]
        tris.append(np.array(fan))

    walls = []
    nb = len(loop_top)
    for k in range(nb):
        k2 = (k + 1) % nb
        ba, bb, ta, tb = loop_bot[k], loop_bot[k2], loop_top[k], loop_top[k2]
        walls += [[ba, bb, tb], [ba, tb, ta]]
    tris.append(np.array(walls))
    return np.concatenate(tris)


def _bead(r, r0, half_w, height):
    """half-round bead centred on radius r0"""
    t = np.clip(1 - ((r - r0) / half_w) ** 2, 0, None)
    return height * np.sqrt(t)


def _frame(U, V, p, height=0.9):
    s = p.plate_size
    e = s / 2 - np.maximum(np.abs(U), np.abs(V))   # distance to edge
    return _bead(e, 1.0, 0.75, height)


def design_classic(U, V, p):
    """Victorian bullseye corner block"""
    r = np.hypot(U, V)
    h = np.full(U.shape, 0.25)
    h = np.maximum(h, _frame(U, V, p))
    h = np.where(r < 10.6, 0.15, h)
    h = np.maximum(h, _bead(r, 9.6, 0.9, 1.3))
    cove = (r > 6.2) & (r < 8.7)
    h = np.where(cove, 0.3 + 0.6 * ((r - 6.2) / 2.5) ** 2, h)   # concave cove
    h = np.maximum(h, _bead(r, 5.4, 0.8, 1.6))
    h = np.maximum(h, _bead(r, 3.8, 0.45, 0.6))
    h = np.maximum(h, np.where(r < 3.0, 0.9 + 1.3 * np.sqrt(np.clip(1 - (r / 3.0) ** 2, 0, None)), 0))
    return h


def _petal(U, V, ang, dist, a, b, height, vein=True):
    cu, su = np.cos(ang), np.sin(ang)
    x = U * cu + V * su - dist     # radial
    y = -U * su + V * cu           # tangential
    taper = 1 - 0.35 * np.clip(x / a, -1, 1)          # wider towards the centre
    q = (x / a) ** 2 + (y / (b * taper)) ** 2
    hp = height * np.sqrt(np.clip(1 - q, 0, None))
    if vein:
        hp -= 0.35 * height * np.exp(-(y / 0.25) ** 2) * (q < 0.8)
    return np.where(q < 1, hp, 0)


def design_flower(U, V, p):
    """8-petal carved flower"""
    r = np.hypot(U, V)
    h = np.maximum(0.2, _frame(U, V, p))
    h = np.maximum(h, _bead(r, 10.3, 0.55, 0.9))
    for k in range(8):
        h = np.maximum(h, _petal(U, V, k * np.pi / 4 + np.pi / 8, 6.4, 2.6, 1.3, 1.0, vein=False))
    for k in range(8):
        h = np.maximum(h, _petal(U, V, k * np.pi / 4, 5.6, 3.9, 2.0, 1.75))
    for k in range(4):   # small leaves in the corners
        h = np.maximum(h, _petal(U, V, k * np.pi / 2 + np.pi / 4, 13.0, 1.5, 0.85, 0.9, vein=False))
    h = np.maximum(h, np.where(r < 2.3, 1.4 + 0.8 * np.sqrt(np.clip(1 - (r / 2.3) ** 2, 0, None)), 0))
    for k in range(6):   # seed dots on the button
        a = k * np.pi / 3
        dd = np.hypot(U - 1.25 * np.cos(a), V - 1.25 * np.sin(a))
        h = np.where(dd < 0.35, h - 0.35, h)
    return h


def design_sunburst(U, V, p):
    """radiating sunburst"""
    r = np.hypot(U, V)
    th = np.arctan2(V, U)
    h = np.maximum(0.2, _frame(U, V, p))
    rays = 0.5 + 0.5 * np.cos(16 * th)
    ray_h = (0.4 + 1.3 * rays ** 3) * np.clip((10.0 - r) / 7.0, 0, 1)
    h = np.where(r < 10.0, np.maximum(0.2, ray_h), h)
    h = np.maximum(h, _bead(r, 10.4, 0.55, 1.0))
    h = np.maximum(h, _bead(r, 3.3, 0.5, 1.6))
    h = np.maximum(h, np.where(r < 2.2, 1.0 + 1.1 * np.sqrt(np.clip(1 - (r / 2.2) ** 2, 0, None)), 0))
    return h


def design_blank(U, V, p):
    """framed blank -- template for your own carving"""
    return np.maximum(0.0, _frame(U, V, p))


DESIGNS = {
    "classic": design_classic,
    "flower": design_flower,
    "sunburst": design_sunburst,
    "blank": design_blank,
}


def plate_heights(p: Params, name, res=None):
    U, V = plate_grid(p, res)
    h = DESIGNS[name](U, V, p)
    h = gaussian_filter(h, sigma=0.12 / (res or p.plate_res))
    return h


# --------------------------------------------------------------------------- io + checks
def write_stl(path, tris, name="part"):
    tris = np.asarray(tris, np.float32)
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    ln = np.linalg.norm(n, axis=1, keepdims=True)
    n = np.where(ln > 0, n / np.maximum(ln, 1e-12), 0).astype(np.float32)
    with open(path, "wb") as f:
        f.write(name.encode()[:80].ljust(80, b" "))
        f.write(struct.pack("<I", len(tris)))
        rec = np.zeros(len(tris), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
        rec["n"], rec["v"] = n, tris
        f.write(rec.tobytes())


def check_mesh(tris):
    """returns (watertight, volume, bbox). Watertight = every directed edge has exactly one opposite."""
    v = np.round(tris.reshape(-1, 3), 4)
    uniq, inv = np.unique(v, axis=0, return_inverse=True)
    f = inv.reshape(-1, 3)
    # drop degenerate triangles (fan/wall zero-area cases)
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    fwd = {tuple(x) for x in e.tolist()}
    ok = len(fwd) == len(e) and all((b, a) in fwd for a, b in fwd)
    t = uniq[f]
    vol = np.einsum("ij,ij->i", t[:, 0], np.cross(t[:, 1], t[:, 2])).sum() / 6
    return ok, vol, (uniq.min(0), uniq.max(0))


# --------------------------------------------------------------------------- main
def build_all(p: Params, out):
    os.makedirs(out, exist_ok=True)
    parts = {
        "clip_post": clip(p, "post"),
        "clip_edge": clip(p, "edge"),
        "fit_test_post": clip(p, "post", length=6, fit_test=True),
        "fit_test_edge": clip(p, "edge", length=6, fit_test=True),
        "corner_L_left": corner_l(p, "left", getattr(p, "outer_leg", True)),
        "corner_L_right": corner_l(p, "right", getattr(p, "outer_leg", True)),
    }
    for name in DESIGNS:
        parts[f"plate_{name}"] = plate_mesh(p, plate_heights(p, name))
    report = []
    for name, tris in parts.items():
        path = os.path.join(out, name + ".stl")
        write_stl(path, tris, name)
        ok, vol, (lo, hi) = check_mesh(tris)
        size = hi - lo
        report.append(f"{name:16s} {len(tris):7d} tris  {'watertight' if ok else 'NOT WATERTIGHT'}  "
                      f"vol {vol/1000:5.2f} cm3  size {size[0]:.1f} x {size[1]:.1f} x {size[2]:.1f} mm")
    return parts, report


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "stl"))
    ap.add_argument("--magnets", action="store_true", help="add magnet pockets (6x2 in clip, 6x1 in plate)")
    ap.add_argument("--profile", type=float, help="override the 20 mm wood size")
    ap.add_argument("--panel", type=float, help="L-corner: side panel thickness (default 20)")
    ap.add_argument("--shelf", type=float, help="L-corner: shelf thickness (default 20)")
    ap.add_argument("--no-outer-leg", action="store_true",
                    help="L-corner: no leg on the outside of the side panel (cabinet against a wall/another cabinet)")
    a = ap.parse_args()
    p = Params()
    if a.magnets:
        p.magnet = (6.3, 2.2, 1.2)
    if a.profile:
        p.profile = a.profile
    if a.panel:
        p.panel = a.panel
    if a.shelf:
        p.shelf = a.shelf
    p.outer_leg = not a.no_outer_leg
    _, rep = build_all(p, a.out)
    print("\n".join(rep))
