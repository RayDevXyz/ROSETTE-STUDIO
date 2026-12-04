/* Rosette Studio geometry core. Pure JS, no DOM. Shared by the page and its worker.
   Units: mm. World frame: X right, Y back (front of the wood faces -Y), Z up. */
var RC = (function () {
  "use strict";

  var DEFAULTS = {
    type: "post",          // post | edge | lLeft | lRight
    post: 20, shelf: 20, panel: 20,
    length: 32,            // clip length (post / edge)
    legDepth: 14,          // edge + L legs reach back this far
    lips: true, lip: 1.2, lipThick: 2.0, lipSteps: 5,
    outerLeg: true, arm: 40, armThick: 2.4,
    base: 1.6,             // plate between wood front and rosette face
    fitClearance: 0.15, crushRib: 0.35, ribWidth: 0.8, wall: 2.0,
    face: 32, faceFloor: 1.6, socket: 24, socketDepth: 2.4,
    socketClearance: 0.15, socketRib: 0.25,
    frameStep: 0.8, frameStepW: 1.0, grooveOffset: 1.0, grooveW: 0.6, grooveD: 0.5,
    notchW: 6, notchD: 1.6,
    yaw: 0, tilt: 0,
    magnets: false, magnet: 6.3, magnetDepth: 2.2, plateMagnetDepth: 1.2,
    res: 0.25, singleShell: false,
    // split clamp
    fingers: 6, fingerGap: 0.2, splitBar: 2.0, splitLip: 3.0, splitFloor: 1.2,
    railStem: 7, railHead: 11, railNeck: 0.8, railTop: 0.8, railClearance: 0.15, railRib: 0.25,
    relief: 2.2, plateChamfer: 0.4
  };

  function plateSize(p) { return p.socket - 2 * p.socketClearance; }
  function faceThick(p) { return p.socketDepth + p.faceFloor + (p.magnets ? p.magnetDepth : 0); }

  // ------------------------------------------------------------------ vectors
  function v3(x, y, z) { return [x, y, z]; }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; }

  // ------------------------------------------------------------------ primitives
  // world AABB box
  function box(x0, x1, y0, y1, z0, z1) {
    return { k: 0, x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0: Math.min(y0, y1), y1: Math.max(y0, y1), z0: Math.min(z0, z1), z1: Math.max(z0, z1) };
  }
  // box in a frame {o,u,v,n}: a along u, b along v, c along n
  function fbox(F, a0, a1, b0, b1, c0, c1) {
    return { k: 1, F: F, a0: Math.min(a0, a1), a1: Math.max(a0, a1), b0: Math.min(b0, b1), b1: Math.max(b0, b1), c0: Math.min(c0, c1), c1: Math.max(c0, c1) };
  }
  function frameAxisAligned(F) {
    var e = 1e-9;
    return Math.abs(F.u[0] - 1) < e && Math.abs(F.v[2] - 1) < e && Math.abs(F.n[1] + 1) < e;
  }
  function fboxToWorld(pr) { // only for the axis-aligned frame u=+X, v=+Z, n=-Y
    var o = pr.F.o;
    return box(o[0] + pr.a0, o[0] + pr.a1, o[1] - pr.c1, o[1] - pr.c0, o[2] + pr.b0, o[2] + pr.b1);
  }
  function fboxCorners(pr) {
    var F = pr.F, out = [];
    [pr.a0, pr.a1].forEach(function (a) {
      [pr.b0, pr.b1].forEach(function (b) {
        [pr.c0, pr.c1].forEach(function (c) {
          out.push(add(F.o, add(mul(F.u, a), add(mul(F.v, b), mul(F.n, c)))));
        });
      });
    });
    return out;
  }
  function boxCorners(b) {
    var out = [];
    [b.x0, b.x1].forEach(function (x) { [b.y0, b.y1].forEach(function (y) { [b.z0, b.z1].forEach(function (z) { out.push([x, y, z]); }); }); });
    return out;
  }
  // convex hull of points as a set of supporting planes (brute force, fine for <= 16 points)
  function hull(points) {
    var planes = [], n = points.length, eps = 1e-7;
    for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) for (var k = j + 1; k < n; k++) {
      var nn = cross(sub(points[j], points[i]), sub(points[k], points[i]));
      var l = Math.hypot(nn[0], nn[1], nn[2]);
      if (l < 1e-9) continue;
      nn = mul(nn, 1 / l);
      var d = dot(nn, points[i]), pos = 0, neg = 0;
      for (var m = 0; m < n; m++) { var s = dot(nn, points[m]) - d; if (s > eps) pos++; else if (s < -eps) neg++; }
      if (pos && neg) continue;
      if (pos) { nn = mul(nn, -1); d = -d; }
      var dup = planes.some(function (P) { return Math.abs(P[0] - nn[0]) < 1e-6 && Math.abs(P[1] - nn[1]) < 1e-6 && Math.abs(P[2] - nn[2]) < 1e-6 && Math.abs(P[3] - d) < 1e-6; });
      if (!dup) planes.push([nn[0], nn[1], nn[2], d]);
    }
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    points.forEach(function (q) { for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], q[a]); hi[a] = Math.max(hi[a], q[a]); } });
    return { k: 2, planes: planes, lo: lo, hi: hi };
  }
  function primAABB(pr) {
    if (pr.k === 0) return [[pr.x0, pr.y0, pr.z0], [pr.x1, pr.y1, pr.z1]];
    if (pr.k === 2) return [pr.lo, pr.hi];
    var c = fboxCorners(pr), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    c.forEach(function (q) { for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], q[a]); hi[a] = Math.max(hi[a], q[a]); } });
    return [lo, hi];
  }

  // ------------------------------------------------------------------ holder model
  function rotFrame(p, origin) {
    var t = p.tilt * Math.PI / 180, y = p.yaw * Math.PI / 180;
    var n = [0, -Math.cos(t), Math.sin(t)], v = [0, Math.sin(t), Math.cos(t)];
    var rz = function (q) { return [q[0] * Math.cos(y) - q[1] * Math.sin(y), q[0] * Math.sin(y) + q[1] * Math.cos(y), q[2]]; };
    n = rz(n); v = rz(v);
    var u = cross(v, n);
    return { o: origin, u: u, v: v, n: n };
  }

  function holderModel(p) {
    var g = p.fitClearance, w = p.wall, r = p.crushRib, rw = p.ribWidth / 2;
    var body = [], cuts = [], ribs = [], wood = [], attach;   // attach = 4 points on the body front
    var pivot, up = 1, BIG = 500;

    if (p.type === "post") {
      var P = p.post, L = p.length, hi = P / 2 + g, depth = P + 2 * g, b = p.base;
      body.push(box(-hi - w, hi + w, -b, 0, 0, L));
      body.push(box(-hi - w, -hi, -b, depth, 0, L));
      body.push(box(hi, hi + w, -b, depth, 0, L));
      if (p.lips) {
        for (var i = 0; i < p.lipSteps; i++) {
          var prot = p.lip * (p.lipSteps - i) / p.lipSteps, y1 = depth + p.lipThick * (i + 1) / p.lipSteps;
          body.push(box(-hi - w, -hi + prot, depth, y1, 0, L));
          body.push(box(hi - prot, hi + w, depth, y1, 0, L));
        }
      }
      cuts.push(box(-hi, hi, 0, depth, -BIG, BIG));
      [depth * 0.3, depth * 0.75].forEach(function (yc) {
        ribs.push(box(-hi, -hi + r, yc - rw, yc + rw, 0, L));
        ribs.push(box(hi - r, hi, yc - rw, yc + rw, 0, L));
      });
      [-P / 4, P / 4].forEach(function (xc) { ribs.push(box(xc - rw, xc + rw, 0, r, 0, L)); });
      wood.push(box(-P / 2, P / 2, g, g + P, -30, L + 30));
      pivot = [0, -b, L / 2];
      attach = [[-hi - w, -b, 0], [hi + w, -b, 0], [hi + w, -b, L], [-hi - w, -b, L]];
    } else if (p.type === "edge") {
      var T = p.shelf, L2 = p.length, he = T / 2 + g, D = p.legDepth, b2 = p.base;
      body.push(box(0, L2, -b2, 0, -he - w, he + w));
      body.push(box(0, L2, -b2, D, he, he + w));
      body.push(box(0, L2, -b2, D, -he - w, -he));
      cuts.push(box(-BIG, BIG, 0, BIG, -he, he));
      [D * 0.3, D * 0.75].forEach(function (yc) {
        ribs.push(box(0, L2, yc - rw, yc + rw, he - r, he));
        ribs.push(box(0, L2, yc - rw, yc + rw, -he, -he + r));
      });
      [-T / 4, T / 4].forEach(function (zc) { ribs.push(box(0, L2, 0, r, zc - rw, zc + rw)); });
      wood.push(box(-40, L2 + 40, g, 70, -T / 2, T / 2));
      pivot = [L2 / 2, -b2, 0];
      attach = [[0, -b2, -he - w], [L2, -b2, -he - w], [L2, -b2, he + w], [0, -b2, he + w]];
    } else { // L corner (built left-handed, mirrored later for lRight)
      var Pp = p.panel, Ts = p.shelf, F = p.face, A = p.arm, at = p.armThick, D3 = p.legDepth;
      var xo = p.outerLeg ? -Pp - g - w : -Pp;
      var bx0 = xo, bx1 = xo + F, bz0 = -Ts / 2 - F / 2, bz1 = -Ts / 2 + F / 2;
      var ax1 = g + w, sz0 = -Ts - g - w, sz1 = g + w;
      var top = Math.max(A, bz1 + 4), right = Math.max(A, bx1 + 4);
      body.push(box(bx0, bx1, -at, 0, bz0, bz1));
      body.push(box(xo, ax1, -at, 0, bz1 - 1, top));
      body.push(box(bx1 - 1, right, -at, 0, sz0, sz1));
      if (p.outerLeg) body.push(box(xo, -Pp - g, -at, D3, bz0, top));
      body.push(box(g, ax1, -at, D3, g, top));
      body.push(box(g, ax1, -at, D3, bz0, -Ts - g));
      body.push(box(g, right, -at, D3, g, g + w));
      body.push(box(g, right, -at, D3, -Ts - g - w, -Ts - g));
      cuts.push(box(-Pp - g, g, 0, BIG, -BIG, BIG));
      cuts.push(box(-g, BIG, 0, BIG, -Ts - g, g));
      [D3 * 0.3, D3 * 0.75].forEach(function (yc) {
        if (p.outerLeg) ribs.push(box(-Pp - g, -Pp - g + r, yc - rw, yc + rw, bz0, top));
        ribs.push(box(g - r, g, yc - rw, yc + rw, g, top));
        ribs.push(box(g - r, g, yc - rw, yc + rw, bz0, -Ts - g));
        ribs.push(box(g, right, yc - rw, yc + rw, g - r, g));
        ribs.push(box(g, right, yc - rw, yc + rw, -Ts - g, -Ts - g + r));
      });
      [-Pp * 0.75, -Pp * 0.25].forEach(function (xc) { ribs.push(box(xc - rw, xc + rw, 0, r, bz0, top)); });
      [-Ts * 0.75, -Ts * 0.25].forEach(function (zc) { ribs.push(box(2 * w + 1, right, 0, r, zc - rw, zc + rw)); });
      // flutes on the arms
      var gw = p.grooveW, gd = p.grooveD, mx = (xo + ax1) / 2, mz = (sz0 + sz1) / 2;
      cuts.push(box(mx - gw / 2, mx + gw / 2, -at - 1, -at + gd, bz1 + 3, top - 3));
      cuts.push(box(bx1 + 3, right - 3, -at - 1, -at + gd, mz - gw / 2, mz + gw / 2));
      wood.push(box(-Pp, 0, g, 70, -75, 75));
      wood.push(box(0, 95, g, 70, -Ts, 0));
      pivot = [(bx0 + bx1) / 2, -at, (bz0 + bz1) / 2];
      var ih = F / 2 - 2;
      attach = [[pivot[0] - ih, -at, pivot[2] - ih], [pivot[0] + ih, -at, pivot[2] - ih], [pivot[0] + ih, -at, pivot[2] + ih], [pivot[0] - ih, -at, pivot[2] + ih]];
    }

    // --- rosette face, positioned in front of everything along its normal
    var angled = Math.abs(p.yaw) > 1e-9 || Math.abs(p.tilt) > 1e-9;
    var Fr = rotFrame(p, pivot);
    var Tf = faceThick(p), Fs = p.face;
    // push the face out until no body material behind its footprint pokes through it
    var smax = 0, foot = Fs / 2 + 0.5;
    if (angled) {
      body.forEach(function (bx) {
        var sx = Math.max(1, Math.ceil((bx.x1 - bx.x0) / 1)), sy = Math.max(1, Math.ceil((bx.y1 - bx.y0) / 1)), sz = Math.max(1, Math.ceil((bx.z1 - bx.z0) / 1));
        for (var a = 0; a <= sx; a++) for (var b = 0; b <= sy; b++) for (var c = 0; c <= sz; c++) {
          if (a > 0 && a < sx && b > 0 && b < sy && c > 0 && c < sz) continue;   // surface points only
          var q = [bx.x0 + (bx.x1 - bx.x0) * a / sx, bx.y0 + (bx.y1 - bx.y0) * b / sy, bx.z0 + (bx.z1 - bx.z0) * c / sz];
          var d = sub(q, pivot);
          if (Math.abs(dot(d, Fr.u)) > foot || Math.abs(dot(d, Fr.v)) > foot) continue;
          smax = Math.max(smax, dot(Fr.n, d));
        }
      });
      smax += 0.5;
    }
    var front = add(pivot, mul(Fr.n, smax + Tf));
    if (angled && Fr.n[1] < -1e-6) {
      var maxY = -1e9;
      [-Fs / 2, Fs / 2].forEach(function (a) { [-Fs / 2, Fs / 2].forEach(function (b) { [-Tf, 0].forEach(function (c) {
        maxY = Math.max(maxY, front[1] + a * Fr.u[1] + b * Fr.v[1] + c * Fr.n[1]);
      }); }); });
      if (maxY > -0.2) front = add(front, mul(Fr.n, (maxY + 0.2) / -Fr.n[1]));
    }
    Fr.o = front;

    var ops = [], wedge = null, wedgePts = null;
    body.forEach(function (bx) { ops.push({ s: 1, p: bx }); });
    ops.push({ s: 1, p: fbox(Fr, -Fs / 2, Fs / 2, -Fs / 2, Fs / 2, -Tf, 0) });
    if (angled) {
      var pts = attach.map(function (q) { return add(q, mul(Fr.n, 0)); });
      // pull attach points 0.3 mm into the body so the wedge overlaps it
      pts = attach.map(function (q) { return [q[0], q[1] + 0.3, q[2]]; });
      var ins = Fs / 2 - 0.5;
      [[-ins, -ins], [ins, -ins], [ins, ins], [-ins, ins]].forEach(function (ab) {
        pts.push(add(Fr.o, add(mul(Fr.u, ab[0]), add(mul(Fr.v, ab[1]), mul(Fr.n, -Tf + 0.3)))));
      });
      wedge = hull(pts); wedgePts = pts;
      ops.push({ s: 1, p: wedge });
    }
    cuts.forEach(function (c) { ops.push({ s: -1, p: c }); });

    // face details (all in the face frame; c = 0 is the face front, -c into the face)
    var S = p.socket, Sd = p.socketDepth, st = p.frameStep, sw = p.frameStepW, go = S / 2 + p.grooveOffset;
    var gw2 = p.grooveW, gd2 = p.grooveD, h2 = Fs / 2;
    [[-h2 - 1, h2 + 1, -h2 - 1, -h2 + sw], [-h2 - 1, h2 + 1, h2 - sw, h2 + 1], [-h2 - 1, -h2 + sw, -h2 - 1, h2 + 1], [h2 - sw, h2 + 1, -h2 - 1, h2 + 1]]
      .forEach(function (q) { ops.push({ s: -1, p: fbox(Fr, q[0], q[1], q[2], q[3], -st, 1) }); });
    [-1, 1].forEach(function (sg) {
      ops.push({ s: -1, p: fbox(Fr, -go - gw2, go + gw2, sg * go, sg * (go + gw2), -gd2, 1) });
      ops.push({ s: -1, p: fbox(Fr, sg * go, sg * (go + gw2), -go - gw2, go + gw2, -gd2, 1) });
    });
    ops.push({ s: -1, p: fbox(Fr, -S / 2, S / 2, -S / 2, S / 2, -Sd, 1) });
    ops.push({ s: -1, p: fbox(Fr, -p.notchW / 2, p.notchW / 2, -S / 2 - p.notchD, -S / 2 + 0.01, -Sd, 1) });
    if (p.magnets) ops.push({ s: -1, p: fbox(Fr, -p.magnet / 2, p.magnet / 2, -p.magnet / 2, p.magnet / 2, -Sd - p.magnetDepth, -Sd + 0.01) });
    ribs.forEach(function (rb) { ops.push({ s: 1, p: rb }); });
    var sr = p.socketRib;
    [-6, 6].forEach(function (off) {
      ops.push({ s: 1, p: fbox(Fr, -S / 2, -S / 2 + sr, off - rw, off + rw, -Sd, -0.4) });
      ops.push({ s: 1, p: fbox(Fr, S / 2 - sr, S / 2, off - rw, off + rw, -Sd, -0.4) });
      ops.push({ s: 1, p: fbox(Fr, off - rw, off + rw, -S / 2, -S / 2 + sr, -Sd, -0.4) });
      ops.push({ s: 1, p: fbox(Fr, off - rw, off + rw, S / 2 - sr, S / 2, -Sd, -0.4) });
    });

    // plate seat: plate local (U,V,W) -> world = o + U u + V v + (W - Sd) n
    return { ops: ops, angled: angled, frame: Fr, wood: wood, up: up, wedge: wedge, wedgePts: wedgePts };
  }

  // ------------------------------------------------------------------ exact box mesher
  function meshBoxes(ops) {
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    ops.forEach(function (o) { if (o.s > 0) { var p = o.p; lo[0] = Math.min(lo[0], p.x0); lo[1] = Math.min(lo[1], p.y0); lo[2] = Math.min(lo[2], p.z0); hi[0] = Math.max(hi[0], p.x1); hi[1] = Math.max(hi[1], p.y1); hi[2] = Math.max(hi[2], p.z1); } });
    var ax = [0, 1, 2].map(function (a) {
      var key = ["x", "y", "z"][a], s = {};
      ops.forEach(function (o) {
        [o.p[key + "0"], o.p[key + "1"]].forEach(function (v) { v = Math.round(Math.min(Math.max(v, lo[a]), hi[a]) * 1e4) / 1e4; s[v] = v; });
      });
      return Object.keys(s).map(function (k) { return s[k]; }).sort(function (a, b) { return a - b; });
    });
    var nx = ax[0].length - 1, ny = ax[1].length - 1, nz = ax[2].length - 1;
    var cx = [], cy = [], cz = [], i, j, k;
    for (i = 0; i < nx; i++) cx.push((ax[0][i] + ax[0][i + 1]) / 2);
    for (j = 0; j < ny; j++) cy.push((ax[1][j] + ax[1][j + 1]) / 2);
    for (k = 0; k < nz; k++) cz.push((ax[2][k] + ax[2][k + 1]) / 2);
    var PX = nx + 2, PY = ny + 2, PZ = nz + 2;
    var occ = new Uint8Array(PX * PY * PZ);
    var id = function (i, j, k) { return (i * PY + j) * PZ + k; };
    ops.forEach(function (o) {
      var p = o.p;
      for (i = 0; i < nx; i++) { if (cx[i] <= p.x0 || cx[i] >= p.x1) continue;
        for (j = 0; j < ny; j++) { if (cy[j] <= p.y0 || cy[j] >= p.y1) continue;
          for (k = 0; k < nz; k++) { if (cz[k] <= p.z0 || cz[k] >= p.z1) continue;
            occ[id(i + 1, j + 1, k + 1)] = o.s > 0 ? 1 : 0; } } }
    });
    var out = [];
    var dims = [nx, ny, nz];
    for (var a = 0; a < 3; a++) {
      var b = (a + 1) % 3, c = (a + 2) % 3;
      var idx = [0, 0, 0];
      for (var ia = 0; ia <= dims[a]; ia++) for (var ib = 1; ib <= dims[b]; ib++) for (var ic = 1; ic <= dims[c]; ic++) {
        idx[a] = ia; idx[b] = ib; idx[c] = ic;
        var A = occ[id(idx[0], idx[1], idx[2])];
        idx[a] = ia + 1;
        var B = occ[id(idx[0], idx[1], idx[2])];
        if (A === B) continue;
        var pa = ax[a][ia], b0 = ax[b][ib - 1], b1 = ax[b][ib], c0 = ax[c][ic - 1], c1 = ax[c][ic];
        var q = [[b0, c0], [b1, c0], [b1, c1], [b0, c1]].map(function (bc) { var v = [0, 0, 0]; v[a] = pa; v[b] = bc[0]; v[c] = bc[1]; return v; });
        if (!A) q.reverse();
        out.push(q[0], q[1], q[2], q[0], q[2], q[3]);
      }
    }
    var arr = new Float32Array(out.length * 3);
    out.forEach(function (v, t) { arr[t * 3] = v[0]; arr[t * 3 + 1] = v[1]; arr[t * 3 + 2] = v[2]; });
    return arr;
  }

  // ------------------------------------------------------------------ SDF + surface nets
  function primSDF(pr, x, y, z) {
    var qx, qy, qz;
    if (pr.k === 0) {
      qx = Math.abs(x - pr.cx) - pr.hx; qy = Math.abs(y - pr.cy) - pr.hy; qz = Math.abs(z - pr.cz) - pr.hz;
    } else if (pr.k === 1) {
      var dx = x - pr.ox, dy = y - pr.oy, dz = z - pr.oz;
      var a = dx * pr.ux + dy * pr.uy + dz * pr.uz, b = dx * pr.vx + dy * pr.vy + dz * pr.vz, c = dx * pr.nx + dy * pr.ny + dz * pr.nz;
      qx = Math.abs(a - pr.cx) - pr.hx; qy = Math.abs(b - pr.cy) - pr.hy; qz = Math.abs(c - pr.cz) - pr.hz;
    } else {
      var m = -1e9, P = pr.planes;
      for (var i = 0; i < P.length; i += 4) { var s = P[i] * x + P[i + 1] * y + P[i + 2] * z - P[i + 3]; if (s > m) m = s; }
      return m;
    }
    var mx = qx > 0 ? qx : 0, my = qy > 0 ? qy : 0, mz = qz > 0 ? qz : 0;
    var inside = Math.max(qx, qy, qz);
    return Math.sqrt(mx * mx + my * my + mz * mz) + (inside < 0 ? inside : 0);
  }
  function compilePrim(pr) {
    var c, bb = primAABB(pr);
    if (pr.k === 0) c = { k: 0, cx: (pr.x0 + pr.x1) / 2, cy: (pr.y0 + pr.y1) / 2, cz: (pr.z0 + pr.z1) / 2, hx: (pr.x1 - pr.x0) / 2, hy: (pr.y1 - pr.y0) / 2, hz: (pr.z1 - pr.z0) / 2 };
    else if (pr.k === 1) c = { k: 1, ox: pr.F.o[0], oy: pr.F.o[1], oz: pr.F.o[2], ux: pr.F.u[0], uy: pr.F.u[1], uz: pr.F.u[2], vx: pr.F.v[0], vy: pr.F.v[1], vz: pr.F.v[2], nx: pr.F.n[0], ny: pr.F.n[1], nz: pr.F.n[2], cx: (pr.a0 + pr.a1) / 2, cy: (pr.b0 + pr.b1) / 2, cz: (pr.c0 + pr.c1) / 2, hx: (pr.a1 - pr.a0) / 2, hy: (pr.b1 - pr.b0) / 2, hz: (pr.c1 - pr.c0) / 2 };
    else c = { k: 2, planes: [].concat.apply([], pr.planes) };
    c.lo = bb[0]; c.hi = bb[1];
    return c;
  }

  function meshSDF(ops, h, onProgress) {
    var cops = ops.map(function (o) { var c = compilePrim(o.p); c.s = o.s; return c; });
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    cops.forEach(function (c) { if (c.s > 0) for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], c.lo[a]); hi[a] = Math.max(hi[a], c.hi[a]); } });
    // the 0.3137 h offset keeps sample points off the (mostly axis-aligned) feature planes
    for (var a = 0; a < 3; a++) { lo[a] -= 2 * h + 0.3137 * h; hi[a] += 2 * h; }
    var nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
    var N = nx * ny * nz, val = new Float32Array(N);
    var B = 8, margin = 2.5 * h;
    var bxN = Math.ceil(nx / B), byN = Math.ceil(ny / B), bzN = Math.ceil(nz / B), done = 0, total = bxN * byN * bzN;
    for (var bi = 0; bi < bxN; bi++) {
      for (var bj = 0; bj < byN; bj++) for (var bk = 0; bk < bzN; bk++) {
        var i0 = bi * B, i1 = Math.min(nx, i0 + B), j0 = bj * B, j1 = Math.min(ny, j0 + B), k0 = bk * B, k1 = Math.min(nz, k0 + B);
        var blo = [lo[0] + i0 * h - margin, lo[1] + j0 * h - margin, lo[2] + k0 * h - margin];
        var bhi = [lo[0] + (i1 - 1) * h + margin, lo[1] + (j1 - 1) * h + margin, lo[2] + (k1 - 1) * h + margin];
        var list = [];
        for (var t = 0; t < cops.length; t++) {
          var c = cops[t];
          if (c.lo[0] > bhi[0] || c.hi[0] < blo[0] || c.lo[1] > bhi[1] || c.hi[1] < blo[1] || c.lo[2] > bhi[2] || c.hi[2] < blo[2]) continue;
          list.push(c);
        }
        var L = list.length;
        for (var i = i0; i < i1; i++) { var x = lo[0] + i * h;
          for (var j = j0; j < j1; j++) { var y = lo[1] + j * h;
            for (var k = k0; k < k1; k++) { var z = lo[2] + k * h, S = 1e3;
              for (var q = 0; q < L; q++) { var cc = list[q], d = primSDF(cc, x, y, z); if (cc.s > 0) { if (d < S) S = d; } else { if (-d > S) S = -d; } }
              val[(i * ny + j) * nz + k] = S; } } }
        done++;
      }
      if (onProgress) onProgress(0.7 * done / total);
    }
    return surfaceNets(val, nx, ny, nz, lo, h, onProgress);
  }

  function surfaceNets(val, nx, ny, nz, lo, h, onProgress) {
    var cny = ny - 1, cnz = nz - 1;
    var cell = new Int32Array((nx - 1) * cny * cnz).fill(-1);
    var vx = new Float32Array(1 << 16), vn = 0;
    var corner = new Float64Array(8);
    var E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    // corner c: bit0 = +z, bit1 = +y, bit2 = +x
    for (var i = 0; i < nx - 1; i++) {
      for (var j = 0; j < ny - 1; j++) for (var k = 0; k < nz - 1; k++) {
        var mask = 0;
        for (var c = 0; c < 8; c++) {
          var ii = i + (c >> 2 & 1), jj = j + (c >> 1 & 1), kk = k + (c & 1);
          var vv = val[(ii * ny + jj) * nz + kk]; corner[c] = vv; if (vv < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        var sx = 0, sy = 0, sz = 0, cnt = 0;
        for (var e = 0; e < 12; e++) {
          var a = E[e][0], b = E[e][1], va = corner[a], vb = corner[b];
          if ((va < 0) === (vb < 0)) continue;
          var t = va / (va - vb);
          var ax = (a >> 2 & 1), ay = (a >> 1 & 1), az = (a & 1), bx = (b >> 2 & 1), by = (b >> 1 & 1), bz = (b & 1);
          sx += ax + t * (bx - ax); sy += ay + t * (by - ay); sz += az + t * (bz - az); cnt++;
        }
        if (vn * 3 + 3 > vx.length) { var nv = new Float32Array(vx.length * 2); nv.set(vx); vx = nv; }
        vx[vn * 3] = lo[0] + (i + sx / cnt) * h; vx[vn * 3 + 1] = lo[1] + (j + sy / cnt) * h; vx[vn * 3 + 2] = lo[2] + (k + sz / cnt) * h;
        cell[(i * cny + j) * cnz + k] = vn++;
      }
      if (onProgress && (i & 15) === 0) onProgress(0.7 + 0.15 * i / nx);
    }
    var tri = new Float32Array(1 << 18), tn = 0;
    function V(ci, cj, ck) { return cell[(ci * cny + cj) * cnz + ck]; }
    function pushTri(a, b, c) {
      if (tn + 9 > tri.length) { var nt = new Float32Array(tri.length * 2); nt.set(tri); tri = nt; }
      tri[tn++] = vx[a * 3]; tri[tn++] = vx[a * 3 + 1]; tri[tn++] = vx[a * 3 + 2];
      tri[tn++] = vx[b * 3]; tri[tn++] = vx[b * 3 + 1]; tri[tn++] = vx[b * 3 + 2];
      tri[tn++] = vx[c * 3]; tri[tn++] = vx[c * 3 + 1]; tri[tn++] = vx[c * 3 + 2];
    }
    function quad(q0, q1, q2, q3, flip) {
      if (flip) { var t = q1; q1 = q3; q3 = t; }
      // split along the shorter diagonal
      var d02 = Math.hypot(vx[q0 * 3] - vx[q2 * 3], vx[q0 * 3 + 1] - vx[q2 * 3 + 1], vx[q0 * 3 + 2] - vx[q2 * 3 + 2]);
      var d13 = Math.hypot(vx[q1 * 3] - vx[q3 * 3], vx[q1 * 3 + 1] - vx[q3 * 3 + 1], vx[q1 * 3 + 2] - vx[q3 * 3 + 2]);
      if (d02 <= d13) { pushTri(q0, q1, q2); pushTri(q0, q2, q3); } else { pushTri(q0, q1, q3); pushTri(q1, q2, q3); }
    }
    for (i = 0; i < nx - 1; i++) for (j = 1; j < ny - 1; j++) for (k = 1; k < nz - 1; k++) {
      var in0 = val[(i * ny + j) * nz + k] < 0, in1 = val[((i + 1) * ny + j) * nz + k] < 0;
      if (in0 === in1) continue;
      // axes (y, z): cells (j-1,k-1),(j,k-1),(j,k),(j-1,k)
      quad(V(i, j - 1, k - 1), V(i, j, k - 1), V(i, j, k), V(i, j - 1, k), !in0);
    }
    // y and z edges
    for (i = 0; i < nx; i++) for (j = 0; j < ny - 1; j++) for (k = 0; k < nz; k++) {
      if (i < 1 || k < 1 || i > nx - 2 || k > nz - 2) continue;
      var a0 = val[(i * ny + j) * nz + k] < 0, a1 = val[(i * ny + j + 1) * nz + k] < 0;
      if (a0 === a1) continue;
      // axes (z, x): cells (k-1,i-1),(k,i-1),(k,i),(k-1,i)
      quad(V(i - 1, j, k - 1), V(i - 1, j, k), V(i, j, k), V(i, j, k - 1), !a0);
    }
    for (i = 0; i < nx; i++) for (j = 0; j < ny; j++) for (k = 0; k < nz - 1; k++) {
      if (i < 1 || j < 1 || i > nx - 2 || j > ny - 2) continue;
      var c0 = val[(i * ny + j) * nz + k] < 0, c1 = val[(i * ny + j) * nz + k + 1] < 0;
      if (c0 === c1) continue;
      // axes (x, y): cells (i-1,j-1),(i,j-1),(i,j),(i-1,j)
      quad(V(i - 1, j - 1, k), V(i, j - 1, k), V(i, j, k), V(i - 1, j, k), !c0);
    }
    if (onProgress) onProgress(1);
    return tri.slice(0, tn);
  }


  // triangles of a convex hull given as planes (+ its source points)
  function hullMesh(H, pts) {
    var out = [];
    H.planes.forEach(function (P) {
      var n = [P[0], P[1], P[2]], on = pts.filter(function (q) { return Math.abs(dot(n, q) - P[3]) < 1e-5; });
      var uniq = [];
      on.forEach(function (q) { if (!uniq.some(function (r) { return Math.hypot(r[0] - q[0], r[1] - q[1], r[2] - q[2]) < 1e-6; })) uniq.push(q); });
      if (uniq.length < 3) return;
      var c = [0, 0, 0]; uniq.forEach(function (q) { c = add(c, q); }); c = mul(c, 1 / uniq.length);
      var e1 = norm(sub(uniq[0], c)), e2 = cross(n, e1);
      uniq.sort(function (a, b) { var da = sub(a, c), db = sub(b, c); return Math.atan2(dot(da, e2), dot(da, e1)) - Math.atan2(dot(db, e2), dot(db, e1)); });
      for (var i = 1; i < uniq.length - 1; i++) out.push(uniq[0], uniq[i], uniq[i + 1]);
    });
    var arr = new Float32Array(out.length * 3);
    out.forEach(function (v, t) { arr[t * 3] = v[0]; arr[t * 3 + 1] = v[1]; arr[t * 3 + 2] = v[2]; });
    return arr;
  }

  function concat(list) {
    var n = list.reduce(function (a, b) { return a + b.length; }, 0), o = new Float32Array(n), k = 0;
    list.forEach(function (a) { o.set(a, k); k += a.length; });
    return o;
  }

  // angled holder as three exact closed shells: body (world), face block (face frame), wedge (convex hull)
  function meshExactShells(M) {
    var bodyOps = [], faceOps = [], F = M.frame;
    M.ops.forEach(function (o) {
      if (o.p.k === 0) bodyOps.push(o);
      else if (o.p.k === 1) faceOps.push({ s: o.s, p: box(o.p.a0, o.p.a1, o.p.b0, o.p.b1, o.p.c0, o.p.c1) });
    });
    var body = meshBoxes(bodyOps);
    var faceLocal = meshBoxes(faceOps), face = new Float32Array(faceLocal.length);
    for (var t = 0; t < faceLocal.length; t += 3) {
      var a = faceLocal[t], b = faceLocal[t + 1], c = faceLocal[t + 2];
      for (var q = 0; q < 3; q++) face[t + q] = F.o[q] + a * F.u[q] + b * F.v[q] + c * F.n[q];
    }
    var parts = [body, face];
    if (M.wedge) parts.push(hullMesh(M.wedge, M.wedgePts));
    return concat(parts);
  }

  // ------------------------------------------------------------------ holder build
  function mirrorX(tris) {
    var o = new Float32Array(tris.length);
    for (var t = 0; t < tris.length; t += 9) {
      // swap vertices 1 and 2 to keep outward winding
      o[t] = -tris[t]; o[t + 1] = tris[t + 1]; o[t + 2] = tris[t + 2];
      o[t + 3] = -tris[t + 6]; o[t + 4] = tris[t + 7]; o[t + 5] = tris[t + 8];
      o[t + 6] = -tris[t + 3]; o[t + 7] = tris[t + 4]; o[t + 8] = tris[t + 5];
    }
    return o;
  }

  function buildHolder(params, onProgress) {
    var p = Object.assign({}, DEFAULTS, params || {});
    var M = holderModel(p), tris;
    if (!M.angled) {
      var ops = M.ops.map(function (o) { return { s: o.s, p: o.p.k === 1 ? fboxToWorld(o.p) : o.p }; });
      tris = meshBoxes(ops);
    } else if (p.singleShell) {
      tris = meshSDF(M.ops, p.res, onProgress);
    } else {
      tris = meshExactShells(M);
    }
    var F = M.frame, wood = M.wood;
    if (p.type === "lRight") {
      tris = mirrorX(tris);
      var mo = [-F.o[0], F.o[1], F.o[2]], mn = [-F.n[0], F.n[1], F.n[2]], mv = [-F.v[0], F.v[1], F.v[2]];
      F = { o: mo, n: mn, v: mv, u: cross(mv, mn) };
      wood = wood.map(function (b) { return box(-b.x1, -b.x0, b.y0, b.y1, b.z0, b.z1); });
    }
    return { tris: tris, frame: F, wood: wood, angled: M.angled, params: p };
  }

  // print orientation: returns a copy of tris rotated/translated for the printer bed (Z up, min z = 0)
  function printOrient(tris, p, angled) {
    var o = new Float32Array(tris.length), f;
    if (p.type === "post") f = function (x, y, z) { return [x, y, z]; };
    else if (p.type === "edge") f = function (x, y, z) { return [-z, y, x]; };
    else if (!angled) f = function (x, y, z) { return [x, -z, y]; };     // face down
    else f = function (x, y, z) { return [x, z, -y]; };                    // legs down, face up
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (var t = 0; t < tris.length; t += 3) {
      var q = f(tris[t], tris[t + 1], tris[t + 2]);
      o[t] = q[0]; o[t + 1] = q[1]; o[t + 2] = q[2];
      for (var a = 0; a < 3; a++) { if (q[a] < lo[a]) lo[a] = q[a]; if (q[a] > hi[a]) hi[a] = q[a]; }
    }
    var cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2;
    for (t = 0; t < o.length; t += 3) { o[t] -= cx; o[t + 1] -= cy; o[t + 2] -= lo[2]; }
    return o;
  }

  // ------------------------------------------------------------------ plates
  function plateGrid(p, res) {
    var s = plateSize(p), n = Math.round(s / res) + 1;
    return { n: n, s: s, step: s / (n - 1) };
  }

  function profile(kind, t) { // t in [0,1] at the centre line, 0 at the edge of the band
    if (kind === "flat") return 1;
    if (kind === "v") return 1 - Math.sqrt(1 - t);
    if (kind === "cove") return 1 - Math.sqrt(t);
    return Math.sqrt(t); // round
  }

  function layerField(L, u, v, p, ext) {
    // returns [mask (0..1), value (mm)] for one sample
    var r = Math.hypot(u, v), th = Math.atan2(v, u), t, q, s;
    var rot = (L.rotation || 0) * Math.PI / 180;
    switch (L.type) {
      case "frame": {
        var e = plateSize(p) / 2 - Math.max(Math.abs(u), Math.abs(v));
        t = 1 - Math.pow((e - L.inset) / L.width, 2);
        if (t <= 0) return null;
        return [1, profile(L.profile, t)];
      }
      case "ring": {
        t = 1 - Math.pow((r - L.radius) / L.width, 2);
        if (t <= 0) return null;
        return [1, profile(L.profile, t)];
      }
      case "disc": {
        if (r >= L.radius) return null;
        q = r / L.radius;
        if (L.profile === "dome") return [1, Math.sqrt(1 - q * q)];
        if (L.profile === "cone") return [1, 1 - q];
        if (L.profile === "bowl") return [1, q * q];
        return [1, 1];
      }
      case "square": {
        var m = Math.max(Math.abs(u * Math.cos(rot) + v * Math.sin(rot)), Math.abs(-u * Math.sin(rot) + v * Math.cos(rot)));
        if (m >= L.size / 2) return null;
        q = m / (L.size / 2);
        if (L.profile === "dome") return [1, Math.sqrt(1 - q * q)];
        if (L.profile === "cone") return [1, 1 - q];
        if (L.profile === "bowl") return [1, q * q];
        return [1, 1];
      }
      case "petals": {
        var best = null;
        for (var k = 0; k < L.count; k++) {
          var ang = rot + k * 2 * Math.PI / L.count, cu = Math.cos(ang), su = Math.sin(ang);
          var x = u * cu + v * su - L.distance, y = -u * su + v * cu;
          var taper = 1 - L.taper * Math.max(-1, Math.min(1, x / L.length));
          q = (x / L.length) * (x / L.length) + Math.pow(y / (L.width * taper), 2);
          if (q >= 1) continue;
          var hp = Math.sqrt(1 - q);
          if (L.vein && q < 0.8) hp -= 0.35 * Math.exp(-Math.pow(y / 0.25, 2));
          if (!best || hp > best[1]) best = [1, hp];
        }
        return best;
      }
      case "rays": {
        if (r < L.inner || r > L.outer) return null;
        var w = Math.pow(0.5 + 0.5 * Math.cos(L.count * (th - rot)), L.sharpness);
        var f = 1;
        if (L.fade === "out") f = (L.outer - r) / (L.outer - L.inner);
        else if (L.fade === "in") f = (r - L.inner) / (L.outer - L.inner);
        return [1, (0.2 + 0.8 * w) * Math.max(0, f)];
      }
      case "dots": {
        for (var d = 0; d < L.count; d++) {
          var a2 = rot + d * 2 * Math.PI / L.count;
          var dd = Math.hypot(u - L.radius * Math.cos(a2), v - L.radius * Math.sin(a2));
          if (dd < L.size) return [1, Math.sqrt(1 - Math.pow(dd / L.size, 2))];
        }
        if (L.center && r < L.size) return [1, Math.sqrt(1 - Math.pow(r / L.size, 2))];
        return null;
      }
      case "star": {
        var n = Math.max(3, Math.round(L.points)), half = Math.PI / n;
        var phi = ((th - rot) % (2 * half) + 2 * half) % (2 * half);
        if (phi > half) phi = 2 * half - phi;
        var P1 = [L.outer, 0], P2 = [L.inner * Math.cos(half), L.inner * Math.sin(half)];
        var dx = P2[0] - P1[0], dy = P2[1] - P1[1];
        var cr = function (ax, ay, bx, by) { return ax * by - ay * bx; };
        var rb = cr(P1[0], P1[1], dx, dy) / cr(Math.cos(phi), Math.sin(phi), dx, dy);
        if (r >= rb) return null;
        return [1, L.profile === "pyramid" ? 1 - r / rb : 1];
      }
      case "text":
      case "image": {
        var g = ext && ext[L.id];
        if (!g) return null;
        var gs = plateGrid(p, ext._res);
        var fi = Math.round((u + gs.s / 2) / gs.step), fj = Math.round((v + gs.s / 2) / gs.step);
        if (fi < 0 || fj < 0 || fi >= gs.n || fj >= gs.n) return null;
        var val = g[fi * gs.n + fj];
        if (L.type === "text") return val > 0.001 ? [val, 1] : null;
        return [1, val];
      }
    }
    return null;
  }

  function plateHeights(design, params, res, ext) {
    var p = Object.assign({}, DEFAULTS, params || {});
    var G = plateGrid(p, res), n = G.n, H = new Float32Array(n * n);
    H.fill(design.background || 0);
    if (ext) ext._res = res;
    var layers = (design.layers || []).filter(function (L) { return L.enabled !== false; });
    for (var li = 0; li < layers.length; li++) {
      var L = layers[li], base = L.base || 0, ht = L.height || 0, mode = L.mode || "raise";
      for (var i = 0; i < n; i++) {
        var u = -G.s / 2 + i * G.step;
        for (var j = 0; j < n; j++) {
          var v = -G.s / 2 + j * G.step, f = layerField(L, u, v, p, ext);
          if (!f) continue;
          var m = f[0], val = base + ht * f[1], idx = i * n + j, cur = H[idx];
          if (mode === "raise") H[idx] = cur + m * (Math.max(cur, val) - cur);
          else if (mode === "add") H[idx] = cur + m * val;
          else if (mode === "carve") H[idx] = cur - m * (ht * f[1] + base);
          else H[idx] = cur + m * (val - cur);   // set
        }
      }
    }
    var sigma = (design.smooth == null ? 0.12 : design.smooth) / G.step;
    if (sigma > 0.05) blur(H, n, sigma);
    var rel = p.relief;
    for (var t = 0; t < H.length; t++) H[t] = Math.max(0, Math.min(rel, H[t]));
    return { h: H, n: n, s: G.s, step: G.step };
  }

  function blur(H, n, sigma) {
    var rad = Math.ceil(sigma * 3), k = [], sum = 0, i, j, t;
    for (t = -rad; t <= rad; t++) { var w = Math.exp(-t * t / (2 * sigma * sigma)); k.push(w); sum += w; }
    k = k.map(function (w) { return w / sum; });
    var tmp = new Float32Array(n * n);
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) {
      var acc = 0;
      for (t = -rad; t <= rad; t++) { var jj = Math.min(n - 1, Math.max(0, j + t)); acc += H[i * n + jj] * k[t + rad]; }
      tmp[i * n + j] = acc;
    }
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) {
      var acc2 = 0;
      for (t = -rad; t <= rad; t++) { var ii = Math.min(n - 1, Math.max(0, i + t)); acc2 += tmp[ii * n + j] * k[t + rad]; }
      H[i * n + j] = acc2;
    }
  }

  function plateMesh(hm, params) {
    var p = Object.assign({}, DEFAULTS, params || {});
    var n = hm.n, s = hm.s, st = hm.step, base = p.socketDepth, ch = p.plateChamfer;
    var X = function (i) { return -s / 2 + i * st; };
    var top = new Float32Array(n * n), bot = new Float32Array(n * n);
    var mg = p.magnets ? p.magnet / 2 : -1;
    for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) {
      var u = X(i), v = X(j), d = s / 2 - Math.max(Math.abs(u), Math.abs(v));
      top[i * n + j] = Math.min(base + hm.h[i * n + j], base - ch + d);
      bot[i * n + j] = (Math.max(Math.abs(u), Math.abs(v)) < mg) ? p.plateMagnetDepth : 0;
    }
    var flatBottom = !p.magnets;
    var nt = 2 * (n - 1) * (n - 1) + 8 * (n - 1) + (flatBottom ? 4 * (n - 1) : 2 * (n - 1) * (n - 1));
    var out = new Float32Array(nt * 9), o = 0;
    function P(x, y, z) { out[o++] = x; out[o++] = y; out[o++] = z; }
    function T(a, b, c) { P(a[0], a[1], a[2]); P(b[0], b[1], b[2]); P(c[0], c[1], c[2]); }
    var tv = function (i, j) { return [X(i), X(j), top[i * n + j]]; };
    var bv = function (i, j) { return [X(i), X(j), bot[i * n + j]]; };
    for (i = 0; i < n - 1; i++) for (j = 0; j < n - 1; j++) {
      var a = tv(i, j), b = tv(i + 1, j), c = tv(i + 1, j + 1), d2 = tv(i, j + 1);
      T(a, b, c); T(a, c, d2);
      if (!flatBottom) { var A = bv(i, j), B = bv(i + 1, j), C = bv(i + 1, j + 1), D = bv(i, j + 1); T(A, C, B); T(A, D, C); }
    }
    var loop = [];
    for (i = 0; i < n - 1; i++) loop.push([i, 0]);
    for (j = 0; j < n - 1; j++) loop.push([n - 1, j]);
    for (i = n - 1; i > 0; i--) loop.push([i, n - 1]);
    for (j = n - 1; j > 0; j--) loop.push([0, j]);
    var nb = loop.length;
    for (var e = 0; e < nb; e++) {
      var q0 = loop[e], q1 = loop[(e + 1) % nb];
      var t0 = tv(q0[0], q0[1]), t1 = tv(q1[0], q1[1]), b0 = bv(q0[0], q0[1]), b1 = bv(q1[0], q1[1]);
      T(b0, b1, t1); T(b0, t1, t0);
      if (flatBottom) T([0, 0, 0], b1, b0);
    }
    return out.slice(0, o);
  }

  // ------------------------------------------------------------------ split clamp
  // Two jaws whose front fingers interleave and together form a T-rail with 45 degree flanks.
  // The rosette face slides over the rail (slot open at the top, stop at the bottom), which
  // locks the jaws together. Built in the "post" frame (X across the wood, Z along it), then
  // rotated for the shelf-edge version.
  function faceDetailOps(p, Fr, Fs) {
    var ops = [], S = p.socket, Sd = p.socketDepth, st = p.frameStep, sw = p.frameStepW, go = S / 2 + p.grooveOffset;
    var gw2 = p.grooveW, gd2 = p.grooveD, h2 = Fs / 2, rw = p.ribWidth / 2;
    [[-h2 - 1, h2 + 1, -h2 - 1, -h2 + sw], [-h2 - 1, h2 + 1, h2 - sw, h2 + 1], [-h2 - 1, -h2 + sw, -h2 - 1, h2 + 1], [h2 - sw, h2 + 1, -h2 - 1, h2 + 1]]
      .forEach(function (q) { ops.push({ s: -1, p: fbox(Fr, q[0], q[1], q[2], q[3], -st, 1) }); });
    [-1, 1].forEach(function (sg) {
      ops.push({ s: -1, p: fbox(Fr, -go - gw2, go + gw2, sg * go, sg * (go + gw2), -gd2, 1) });
      ops.push({ s: -1, p: fbox(Fr, sg * go, sg * (go + gw2), -go - gw2, go + gw2, -gd2, 1) });
    });
    ops.push({ s: -1, p: fbox(Fr, -S / 2, S / 2, -S / 2, S / 2, -Sd, 1) });
    ops.push({ s: -1, p: fbox(Fr, -p.notchW / 2, p.notchW / 2, -S / 2 - p.notchD, -S / 2 + 0.01, -Sd, 1) });
    if (p.magnets) ops.push({ s: -1, p: fbox(Fr, -p.magnet / 2, p.magnet / 2, -p.magnet / 2, p.magnet / 2, -Sd - p.magnetDepth, -Sd + 0.01) });
    var sr = p.socketRib;
    [-6, 6].forEach(function (off) {
      ops.push({ s: 1, p: fbox(Fr, -S / 2, -S / 2 + sr, off - rw, off + rw, -Sd, -0.4) });
      ops.push({ s: 1, p: fbox(Fr, S / 2 - sr, S / 2, off - rw, off + rw, -Sd, -0.4) });
      ops.push({ s: 1, p: fbox(Fr, off - rw, off + rw, -S / 2, -S / 2 + sr, -Sd, -0.4) });
      ops.push({ s: 1, p: fbox(Fr, off - rw, off + rw, S / 2 - sr, S / 2, -Sd, -0.4) });
    });
    return ops.map(function (o) { return { s: o.s, p: fboxToWorld(o.p) }; });
  }

  // rail cross-section as boxes {h: half width, y0, y1}; grow = clearance added on every side
  function railProfile(p, grow) {
    var b = p.splitBar, sw = p.railStem, hw = p.railHead, sh = p.railNeck, ht = p.railTop;
    var ramp = (hw - sw) / 2, n = Math.max(1, Math.round(ramp / 0.2)), out = [];
    out.push({ h: sw / 2 + grow, y0: -b - sh - grow, y1: -b + grow });
    for (var k = 0; k < n; k++) {
      var half = sw / 2 + (k + 1) * ramp / n;
      out.push({ h: half + grow, y0: -b - sh - (k + 1) * ramp / n - grow, y1: -b - sh - k * ramp / n + grow });
    }
    out.push({ h: hw / 2 + grow, y0: -b - sh - ramp - ht - grow, y1: -b - sh - ramp + grow });
    return out;
  }
  function railHeight(p) { return p.railNeck + (p.railHead - p.railStem) / 2 + p.railTop; }

  function splitModel(params) {
    var p = Object.assign({}, DEFAULTS, params || {});
    var edge = p.type === "edgeSplit";
    var P = edge ? p.shelf : p.post, L = p.length, g = p.fitClearance, w = p.wall, r = p.crushRib, rw = p.ribWidth / 2;
    var hi = P / 2 + g, depth = edge ? p.legDepth : P + 2 * g, b = p.splitBar;
    var nF = Math.max(2, Math.round(p.fingers)), gz = p.fingerGap, cX = 0.6;
    var zr0 = 1.25;                                  // rail starts above the face's bottom stop (1.2)
    var slot = function (i) { return [i === 0 ? 0 : i * L / nF + gz / 2, i === nF - 1 ? L : (i + 1) * L / nF - gz / 2]; };

    function jaw(parity) {      // left jaw; the right one is the mirror of jaw(1)
      var ops = [];
      ops.push({ s: 1, p: box(-hi - w, -hi, -b, depth, 0, L) });
      if (!edge && p.lips) ops.push({ s: 1, p: box(-hi - w, -hi + p.splitLip, depth, depth + p.lipThick, 0, L) });
      for (var i = parity; i < nF; i += 2) {
        var z = slot(i);
        ops.push({ s: 1, p: box(-hi - w, hi - cX, -b, 0, z[0], z[1]) });
        var zz0 = Math.max(z[0], zr0);
        if (z[1] - zz0 > 0.5) railProfile(p, 0).forEach(function (q) { ops.push({ s: 1, p: box(-q.h, q.h, q.y0, q.y1, zz0, z[1]) }); });
        [-P / 4, P / 4].forEach(function (xc) { ops.push({ s: 1, p: box(xc - rw, xc + rw, 0, r, z[0], z[1]) }); });
      }
      [depth * 0.3, depth * 0.75].forEach(function (yc) { ops.push({ s: 1, p: box(-hi, -hi + r, yc - rw, yc + rw, 0, L) }); });
      return ops;
    }

    // face: back at y = -b - cY, slot = rail grown by the slot clearance, open at the top
    var cY = 0.2, cs = p.railClearance, rh = railHeight(p);
    var Fs = Math.max(p.face, p.socket + 2 * (p.grooveOffset + p.grooveW + p.frameStepW) + 1);
    var Ff = Math.max(Fs, L);                         // face is at least as tall as the jaws
    var yBack = -b - cY, slotDepth = rh - cY + cs, Tf = slotDepth + p.splitFloor + p.socketDepth + (p.magnets ? p.magnetDepth : 0);
    var yFront = yBack - Tf;
    var Fr = { o: [0, yFront, Ff / 2], u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] };
    var face = [{ s: 1, p: box(-Fs / 2, Fs / 2, yFront, yBack, 0, Ff) }];
    railProfile(p, cs).forEach(function (q) { face.push({ s: -1, p: box(-q.h, q.h, q.y0, Math.max(q.y1, yBack + 1), 1.2, Ff + 1) }); });
    var yRibWall = -b - rh - cs;                      // slot front wall; a rib presses the rail back
    face.push({ s: 1, p: box(-1.2, 1.2, yRibWall, yRibWall + p.railRib, 1.2, Ff - 3) });
    face = face.concat(faceDetailOps(p, Fr, Fs));
    return { p: p, edge: edge, jawL: jaw(0), jawR: jaw(1), face: face, frame: Fr,
      slot: { yBack: yBack, depth: slotDepth, cs: cs, hw: p.railHead / 2, ribWall: yRibWall }, wood: [box(-P / 2, P / 2, g, edge ? 70 : g + P, edge ? -40 : -30, L + (edge ? 40 : 30))], L: L, Ff: Ff };
  }

  function xform(tris, f) {
    var o = new Float32Array(tris.length);
    for (var t = 0; t < tris.length; t += 3) { var q = f(tris[t], tris[t + 1], tris[t + 2]); o[t] = q[0]; o[t + 1] = q[1]; o[t + 2] = q[2]; }
    return o;
  }

  // explode: 0 = assembled, 1 = pulled apart (view only)
  function buildSplit(params, explode) {
    var M = splitModel(params), e = explode || 0, p = M.p;
    var jl = meshBoxes(M.jawL), jr = mirrorX(meshBoxes(M.jawR)), fc = meshBoxes(M.face);
    var dx = e * 16, dz = e * (M.Ff + 10), dy = -e * 4;
    jl = xform(jl, function (x, y, z) { return [x - dx, y, z]; });
    jr = xform(jr, function (x, y, z) { return [x + dx, y, z]; });
    fc = xform(fc, function (x, y, z) { return [x, y + dy, z + dz]; });
    var F = { o: [M.frame.o[0], M.frame.o[1] + dy, M.frame.o[2] + dz], u: M.frame.u, v: M.frame.v, n: M.frame.n };
    var wood = M.wood;
    if (M.edge) {   // post frame -> shelf frame: (x, y, z) -> (z, y, -x)
      var R = function (x, y, z) { return [z, y, -x]; }, Rv = function (v) { return R(v[0], v[1], v[2]); };
      jl = xform(jl, R); jr = xform(jr, R); fc = xform(fc, R);
      F = { o: Rv(F.o), u: Rv(F.u), v: Rv(F.v), n: Rv(F.n) };
      wood = wood.map(function (bx) { return box(bx.z0, bx.z1, bx.y0, bx.y1, -bx.x1, -bx.x0); });
    }
    return { parts: [{ name: M.edge ? "jaw_top" : "jaw_left", tris: jl }, { name: M.edge ? "jaw_bottom" : "jaw_right", tris: jr }, { name: "face", tris: fc }],
      frame: F, wood: wood, params: p, edge: M.edge };
  }

  function bedOrient(t) {
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], i, a;
    for (i = 0; i < t.length; i += 3) for (a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], t[i + a]); hi[a] = Math.max(hi[a], t[i + a]); }
    var cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2;
    for (i = 0; i < t.length; i += 3) { t[i] -= cx; t[i + 1] -= cy; t[i + 2] -= lo[2]; }
    return t;
  }

  // print-ready parts: jaws lie on the outside of their leg (fingers up), face stands on its bottom end
  function splitPrintParts(params, fitTest) {
    var q = Object.assign({}, params || {});
    if (fitTest) { q.length = 10; q.fingers = 2; }
    var M = splitModel(q), nm = M.edge ? ["jaw_top", "jaw_bottom"] : ["jaw_left", "jaw_right"];
    var jl = xform(meshBoxes(M.jawL), function (x, y, z) { return [y, z, x]; });
    var jr = xform(mirrorX(meshBoxes(M.jawR)), function (x, y, z) { return [y, -z, -x]; });
    var face;
    if (fitTest) {   // just the slot part of the face, 10 mm tall
      var K = M.slot, ops = [{ s: 1, p: box(-K.hw - 3, K.hw + 3, K.yBack - K.depth - 1.6, K.yBack, 0, 10) }];
      railProfile(M.p, K.cs).forEach(function (r2) { ops.push({ s: -1, p: box(-r2.h, r2.h, r2.y0, Math.max(r2.y1, K.yBack + 1), 1.2, 11) }); });
      ops.push({ s: 1, p: box(-1.2, 1.2, K.ribWall, K.ribWall + M.p.railRib, 1.2, 7) });
      face = meshBoxes(ops);
    } else face = meshBoxes(M.face);
    return [{ name: nm[0], tris: bedOrient(jl) }, { name: nm[1], tris: bedOrient(jr) }, { name: fitTest ? "slot_block" : "face", tris: bedOrient(face) }];
  }

  // ------------------------------------------------------------------ STL + zip
  function toSTL(tris, name) {
    var nt = tris.length / 9, buf = new ArrayBuffer(84 + nt * 50), dv = new DataView(buf);
    var hdr = (name || "rosette").slice(0, 79);
    for (var c = 0; c < hdr.length; c++) dv.setUint8(c, hdr.charCodeAt(c) & 127);
    dv.setUint32(80, nt, true);
    var off = 84;
    for (var t = 0; t < tris.length; t += 9) {
      var ax = tris[t], ay = tris[t + 1], az = tris[t + 2], bx = tris[t + 3], by = tris[t + 4], bz = tris[t + 5], cx = tris[t + 6], cy = tris[t + 7], cz = tris[t + 8];
      var ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
      dv.setFloat32(off, nx / l, true); dv.setFloat32(off + 4, ny / l, true); dv.setFloat32(off + 8, nz / l, true); off += 12;
      for (var q = 0; q < 9; q++) { dv.setFloat32(off, tris[t + q], true); off += 4; }
      off += 2;
    }
    return new Uint8Array(buf);
  }

  var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(d) { var c = 0xFFFFFFFF; for (var i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  // files: [{name, data: Uint8Array}] -> Promise<Uint8Array> (deflate when the browser can)
  function makeZip(files) {
    var canDeflate = typeof CompressionStream !== "undefined" && typeof Response !== "undefined";
    var jobs = files.map(function (f) {
      var crc = crc32(f.data);
      if (!canDeflate) return Promise.resolve({ f: f, crc: crc, data: f.data, method: 0 });
      var cs = new Response(new Blob([f.data]).stream().pipeThrough(new CompressionStream("deflate-raw")));
      return cs.arrayBuffer().then(function (ab) {
        var d = new Uint8Array(ab);
        return d.length < f.data.length ? { f: f, crc: crc, data: d, method: 8 } : { f: f, crc: crc, data: f.data, method: 0 };
      }).catch(function () { return { f: f, crc: crc, data: f.data, method: 0 }; });
    });
    return Promise.all(jobs).then(function (items) {
      var parts = [], central = [], offset = 0, enc = function (s) { var a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 127; return a; };
      items.forEach(function (it) {
        var name = enc(it.f.name), h = new DataView(new ArrayBuffer(30));
        h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0, true); h.setUint16(8, it.method, true);
        h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, it.crc, true);
        h.setUint32(18, it.data.length, true); h.setUint32(22, it.f.data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
        parts.push(new Uint8Array(h.buffer), name, it.data);
        var c = new DataView(new ArrayBuffer(46));
        c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0, true); c.setUint16(10, it.method, true);
        c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, it.crc, true); c.setUint32(20, it.data.length, true); c.setUint32(24, it.f.data.length, true);
        c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
        central.push(new Uint8Array(c.buffer), name);
        offset += 30 + name.length + it.data.length;
      });
      var csize = central.reduce(function (a, b) { return a + b.length; }, 0);
      var end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true); end.setUint16(8, items.length, true); end.setUint16(10, items.length, true);
      end.setUint32(12, csize, true); end.setUint32(16, offset, true);
      var all = parts.concat(central, [new Uint8Array(end.buffer)]);
      var total = all.reduce(function (a, b) { return a + b.length; }, 0), out = new Uint8Array(total), o = 0;
      all.forEach(function (b) { out.set(b, o); o += b.length; });
      return out;
    });
  }

  function RC_BoxHelper(b) { return meshBoxes([{ s: 1, p: b }]); }

  // place a plate mesh into the holder's socket
  function placePlate(tris, F, p) {
    var o = new Float32Array(tris.length), Sd = p.socketDepth;
    for (var t = 0; t < tris.length; t += 3) {
      var a = tris[t], b = tris[t + 1], c = tris[t + 2] - Sd;
      o[t] = F.o[0] + a * F.u[0] + b * F.v[0] + c * F.n[0];
      o[t + 1] = F.o[1] + a * F.u[1] + b * F.v[1] + c * F.n[1];
      o[t + 2] = F.o[2] + a * F.u[2] + b * F.v[2] + c * F.n[2];
    }
    return o;
  }

  // ------------------------------------------------------------------ presets
  var uid = 0;
  function L(type, o) { var base = { id: "L" + (++uid) + "_" + Math.random().toString(36).slice(2, 6), type: type, enabled: true, mode: "raise", base: 0, height: 1, rotation: 0 }; return Object.assign(base, o); }
  var LAYER_DEFAULTS = {
    frame: { inset: 1.0, width: 0.75, height: 0.9, profile: "round" },
    ring: { radius: 9.6, width: 0.8, height: 1.2, profile: "round" },
    disc: { radius: 3, height: 1.4, base: 0.6, profile: "dome" },
    square: { size: 14, height: 0.6, profile: "flat" },
    petals: { count: 8, distance: 5.6, length: 3.9, width: 2.0, taper: 0.35, vein: true, height: 1.75 },
    rays: { count: 16, inner: 3, outer: 10, sharpness: 3, fade: "out", height: 1.4, base: 0.2 },
    dots: { count: 8, radius: 7.5, size: 0.6, height: 0.8, center: false },
    star: { points: 5, outer: 9, inner: 4, height: 1.2, profile: "pyramid", rotation: 90 },
    text: { text: "R", font: "Georgia", weight: "bold", size: 12, x: 0, y: 0, height: 1.2 },
    image: { height: 2.0, invert: false, gamma: 1, scale: 1, base: 0 }
  };
  function newLayer(type, o) { return L(type, Object.assign({}, LAYER_DEFAULTS[type], o || {})); }

  function presets() {
    return {
      classic: { name: "Classic bullseye", background: 0.25, smooth: 0.12, layers: [
        newLayer("frame", {}),
        newLayer("disc", { radius: 10.6, profile: "flat", mode: "set", base: 0.15, height: 0 }),
        newLayer("ring", { radius: 9.6, width: 0.9, height: 1.3 }),
        newLayer("ring", { radius: 7.45, width: 1.25, profile: "cove", mode: "set", base: 0.3, height: 0.6 }),
        newLayer("ring", { radius: 5.4, width: 0.8, height: 1.6 }),
        newLayer("ring", { radius: 3.8, width: 0.45, height: 0.6 }),
        newLayer("disc", { radius: 3.0, profile: "dome", base: 0.9, height: 1.3 })
      ] },
      flower: { name: "Carved flower", background: 0.2, smooth: 0.12, layers: [
        newLayer("frame", {}),
        newLayer("ring", { radius: 10.3, width: 0.55, height: 0.9 }),
        newLayer("petals", { count: 8, distance: 6.4, length: 2.6, width: 1.3, height: 1.0, vein: false, rotation: 22.5 }),
        newLayer("petals", { count: 8, distance: 5.6, length: 3.9, width: 2.0, height: 1.75 }),
        newLayer("petals", { count: 4, distance: 13.0, length: 1.5, width: 0.85, height: 0.9, vein: false, rotation: 45 }),
        newLayer("disc", { radius: 2.3, profile: "dome", base: 1.4, height: 0.8 }),
        newLayer("dots", { count: 6, radius: 1.25, size: 0.35, height: 0.35, mode: "carve" })
      ] },
      sunburst: { name: "Sunburst", background: 0.2, smooth: 0.12, layers: [
        newLayer("frame", {}),
        newLayer("rays", { count: 16, inner: 0, outer: 10, sharpness: 3, fade: "out", base: 0.2, height: 1.5 }),
        newLayer("ring", { radius: 10.4, width: 0.55, height: 1.0 }),
        newLayer("ring", { radius: 3.3, width: 0.5, height: 1.6 }),
        newLayer("disc", { radius: 2.2, profile: "dome", base: 1.0, height: 1.1 })
      ] },
      star: { name: "Compass star", background: 0.2, smooth: 0.1, layers: [
        newLayer("frame", { profile: "flat", height: 0.7, width: 0.6 }),
        newLayer("ring", { radius: 10.2, width: 0.5, height: 0.8 }),
        newLayer("star", { points: 8, outer: 9.5, inner: 3.2, height: 1.9, rotation: 22.5 }),
        newLayer("star", { points: 4, outer: 9.8, inner: 2.6, height: 2.1, rotation: 0 }),
        newLayer("dots", { count: 8, radius: 10.2, size: 0.45, height: 0.5, mode: "raise", base: 0.8, rotation: 22.5 })
      ] },
      monogram: { name: "Monogram", background: 0.2, smooth: 0.08, layers: [
        newLayer("frame", {}),
        newLayer("ring", { radius: 9.8, width: 0.45, height: 0.9 }),
        newLayer("dots", { count: 24, radius: 8.9, size: 0.3, height: 0.5 }),
        newLayer("text", { text: "R", size: 11, height: 1.5 })
      ] },
      blank: { name: "Blank", background: 0, smooth: 0.12, layers: [newLayer("frame", {})] }
    };
  }

  return {
    DEFAULTS: DEFAULTS, LAYER_DEFAULTS: LAYER_DEFAULTS, presets: presets, newLayer: newLayer,
    plateSize: plateSize, faceThick: faceThick, plateGrid: plateGrid,
    buildHolder: buildHolder, printOrient: printOrient, holderModel: holderModel,
    buildSplit: buildSplit, splitPrintParts: splitPrintParts, _splitModel: splitModel, isSplit: function (t) { return t === "postSplit" || t === "edgeSplit"; },
    plateHeights: plateHeights, plateMesh: plateMesh, placePlate: placePlate,
    toSTL: toSTL, makeZip: makeZip, boxTris: RC_BoxHelper, meshBoxes: meshBoxes
  };
})();
if (typeof module !== "undefined") module.exports = RC;

// fit-test slice: just the wood-gripping body, 6 mm long, no face
RC.buildFitTest = function (params) {
  var p = Object.assign({}, RC.DEFAULTS, params || {}, { yaw: 0, tilt: 0, length: 6 });
  if (p.type === "lLeft" || p.type === "lRight") p.type = "edge";
  var M = RC.holderModel(p);
  var ops = M.ops.filter(function (o) { return o.p.k === 0; });
  var tris = RC.meshBoxes(ops);
  return RC.printOrient(tris, p, false);
};
