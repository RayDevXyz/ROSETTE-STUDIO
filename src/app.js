(function () {
"use strict";
// Set REPO_URL to your GitHub repository to show a "source" link on the About page.
var APP_VERSION = "1.2.0", REPO_URL = "https://github.com/RayDevXyz/ROSETTE-STUDIO";
// ======================================================================= utils
var $ = function (s, r) { return (r || document).querySelector(s); };
function el(tag, attrs, kids) {
  var e = document.createElement(tag);
  if (attrs) Object.keys(attrs).forEach(function (k) {
    if (k === "class") e.className = attrs[k];
    else if (k === "style") e.style.cssText = attrs[k];
    else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
    else if (k === "html") e.innerHTML = attrs[k];
    else e.setAttribute(k, attrs[k]);
  });
  (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
  return e;
}
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function deep(o) { return JSON.parse(JSON.stringify(o)); }
var msgTimer;
function say(t, err) {
  var m = $("#msg"); m.textContent = t; m.className = "msg" + (err ? " err" : "");
  clearTimeout(msgTimer); msgTimer = setTimeout(function () { m.textContent = ""; }, 6000);
}
function busy(on) { $("#dot").className = "dot" + (on ? " busy" : ""); }
var ICON = {
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeoff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7c1.6 0 3-.4 4.3-1"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="m18 15-6-6-6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  dup: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a1 1 0 0 1 1-1h11"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>'
};

// ======================================================================= state
var STORE = "rosette-studio-v1";
var HOLDER_KEYS = ["type", "post", "shelf", "panel", "length", "legDepth", "lips", "outerLeg", "arm", "base", "fitClearance", "crushRib", "ribWidth", "wall",
  "face", "faceFloor", "socket", "socketDepth", "socketClearance", "socketRib", "yaw", "tilt", "magnets",
  "fingers", "fingerGap", "railClearance", "railRib"];
function defaultHolder() { var h = {}; HOLDER_KEYS.forEach(function (k) { h[k] = RC.DEFAULTS[k]; }); return h; }
function defaultDesign() { var d = RC.presets().classic; d.relief = 2.2; return d; }
var S = { tab: "plate", design: defaultDesign(), holder: defaultHolder(), sel: null, wood: true, explode: 0 };
try {
  var saved = JSON.parse(localStorage.getItem(STORE) || "null");
  if (saved && saved.design && saved.holder) { S.design = saved.design; S.holder = Object.assign(defaultHolder(), saved.holder); }
} catch (e) { /* storage unavailable */ }
if (/^#(plate|holder)$/.test(location.hash)) S.tab = location.hash.slice(1);
var startAbout = location.hash === "#about";

function snapshot() { return JSON.stringify({ design: S.design, holder: S.holder }); }
var undoStack = [snapshot()], redoStack = [];
function commit() {
  var s = snapshot();
  if (s === undoStack[undoStack.length - 1]) return;
  undoStack.push(s); if (undoStack.length > 100) undoStack.shift(); redoStack = [];
  persist(); updUndo();
}
function restore(s) { var o = JSON.parse(s); S.design = o.design; S.holder = o.holder; renderDock(); schedule(true); persist(); updUndo(); }
function undo() { if (undoStack.length < 2) return; redoStack.push(undoStack.pop()); restore(undoStack[undoStack.length - 1]); }
function redo() { if (!redoStack.length) return; var s = redoStack.pop(); undoStack.push(s); restore(s); }
function updUndo() { $("#undo").disabled = undoStack.length < 2; $("#redo").disabled = !redoStack.length; }
var persistT;
function persist() { clearTimeout(persistT); persistT = setTimeout(function () { try { localStorage.setItem(STORE, snapshot()); } catch (e) { } }, 300); }

function P() { // effective holder params
  var p = Object.assign({}, RC.DEFAULTS, S.holder);
  p.relief = S.design.relief == null ? 2.2 : S.design.relief;
  p.face = Math.max(p.face, p.socket + 2 * (p.grooveOffset + p.grooveW + p.frameStepW) + 1);
  return p;
}

// ======================================================================= text / image masks
var maskCache = new Map(), imgCache = new Map(), scratch = document.createElement("canvas");
function maskKey(L, n, step) {
  var o = {};
  ["type", "text", "font", "weight", "size", "x", "y", "rotation", "src", "scale", "invert", "gamma"].forEach(function (k) { o[k] = L[k]; });
  return n + "|" + step.toFixed(5) + "|" + JSON.stringify(o);
}
function buildExt(design, p, res) {
  var G = RC.plateGrid(p, res), ext = {};
  (design.layers || []).forEach(function (L) {
    if (L.enabled === false || (L.type !== "text" && L.type !== "image")) return;
    var key = maskKey(L, G.n, G.step);
    if (maskCache.has(key)) { ext[L.id] = maskCache.get(key); return; }
    var m = L.type === "text" ? textMask(L, G) : imageMask(L, G);
    if (m) { maskCache.set(key, m); if (maskCache.size > 40) maskCache.delete(maskCache.keys().next().value); ext[L.id] = m; }
  });
  return ext;
}
function readMask(ctx, n, lum) {
  var d = ctx.getImageData(0, 0, n, n).data, m = new Float32Array(n * n);
  for (var row = 0; row < n; row++) for (var col = 0; col < n; col++) {
    var q = (row * n + col) * 4;
    m[col * n + (n - 1 - row)] = lum ? (0.299 * d[q] + 0.587 * d[q + 1] + 0.114 * d[q + 2]) / 255 : d[q + 3] / 255;
  }
  return m;
}
function textMask(L, G) {
  var n = G.n, px = 1 / G.step;
  scratch.width = n; scratch.height = n;
  var ctx = scratch.getContext("2d", { willReadFrequently: true });
  ctx.clearRect(0, 0, n, n);
  ctx.save();
  ctx.translate(n / 2 + (L.x || 0) * px, n / 2 - (L.y || 0) * px);
  ctx.rotate(-(L.rotation || 0) * Math.PI / 180);
  ctx.font = (L.weight || "bold") + " " + (L.size * px).toFixed(2) + "px " + JSON.stringify(L.font || "Georgia") + ", serif";
  ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#fff";
  var t = String(L.text || ""), mt = ctx.measureText(t);
  var asc = mt.actualBoundingBoxAscent || L.size * px * 0.7, des = mt.actualBoundingBoxDescent || 0;
  ctx.fillText(t, 0, (asc - des) / 2);
  ctx.restore();
  return readMask(ctx, n, false);
}
function imageMask(L, G) {
  if (!L.src) return null;
  var img = imgCache.get(L.src);
  if (!img) {
    img = new Image();
    img.onload = function () { schedule(true); };
    img.src = L.src; imgCache.set(L.src, img);
    return null;
  }
  if (!img.complete || !img.naturalWidth) return null;
  var n = G.n;
  scratch.width = n; scratch.height = n;
  var ctx = scratch.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, n, n);
  var s = Math.max(n / img.naturalWidth, n / img.naturalHeight) * (L.scale || 1);
  var w = img.naturalWidth * s, h = img.naturalHeight * s;
  ctx.drawImage(img, (n - w) / 2, (n - h) / 2, w, h);
  var m = readMask(ctx, n, true), g = L.gamma || 1;
  for (var i = 0; i < m.length; i++) { var v = L.invert ? 1 - m[i] : m[i]; m[i] = Math.pow(Math.max(0, v), g); }
  return m;
}

// ======================================================================= compute
var PREVIEW_RES = 0.15, EXPORT_RES = 0.1;
var cur = { hm: null, plate: null, holder: null };
var schedT, needFit = true;
function schedule(now) {
  clearTimeout(schedT);
  if (now) compute(); else schedT = setTimeout(compute, 40);
}
function compute() {
  busy(true);
  try {
    var p = P();
    var ext = buildExt(S.design, p, PREVIEW_RES);
    cur.hm = RC.plateHeights(S.design, p, PREVIEW_RES, ext);
    cur.plate = RC.plateMesh(cur.hm, p);
    drawMap(cur.hm);
    if (S.tab === "plate") {
      V.setFaceN(null);
      V.set("plate", cur.plate, COL.plate, true);
      V.clear(["holder", "seated", "wood0", "wood1", "jawA", "jawB"]);
      $("#stat1").innerHTML = "plate <b>" + RC.plateSize(p).toFixed(1) + " × " + RC.plateSize(p).toFixed(1) + "</b> mm";
      $("#stat2").innerHTML = "base <b>" + p.socketDepth.toFixed(1) + "</b> + relief ≤ <b>" + p.relief.toFixed(1) + "</b> mm";
    } else {
      var H, split = RC.isSplit(p.type);
      if (split) {
        var SP = RC.buildSplit(p, S.explode);
        H = { tris: SP.parts[2].tris, frame: SP.frame, wood: SP.wood };
        V.set("jawA", SP.parts[0].tris, COL.jawA); V.set("jawB", SP.parts[1].tris, COL.jawB);
      } else {
        H = RC.buildHolder(p);
        V.clear(["jawA", "jawB"]);
      }
      cur.holder = H; V.setFaceN(H.frame.n);
      V.clear(["plate"]);
      V.set("holder", H.tris, COL.holder);
      V.set("seated", RC.placePlate(cur.plate, H.frame, p), COL.plate, true);
      for (var w = 0; w < 2; w++) {
        if (H.wood[w] && S.wood) V.set("wood" + w, RC.boxTris(H.wood[w]), COL.wood);
        else V.clear(["wood" + w]);
      }
      var bb = bounds(split ? concatF([H.tris, SP.parts[0].tris, SP.parts[1].tris]) : H.tris);
      $("#stat1").innerHTML = "holder <b>" + (bb[1][0] - bb[0][0]).toFixed(1) + " × " + (bb[1][1] - bb[0][1]).toFixed(1) + " × " + (bb[1][2] - bb[0][2]).toFixed(1) + "</b> mm";
      $("#stat2").innerHTML = "grip wood <b>" + (p.crushRib - p.fitClearance).toFixed(2) + "</b> · plate <b>" + (p.socketRib - p.socketClearance).toFixed(2) + "</b> mm/side";
    }
    if (needFit) { V.fit(S.tab === "plate" ? "plateIso" : "iso"); needFit = false; }
    V.draw();
  } catch (e) {
    console.error(e); say("Error: " + e.message, true);
  }
  busy(false);
}
function concatF(list) { var n = 0; list.forEach(function (a) { n += a.length; }); var o = new Float32Array(n), k = 0; list.forEach(function (a) { o.set(a, k); k += a.length; }); return o; }
function bounds(t) {
  var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (var i = 0; i < t.length; i += 3) for (var a = 0; a < 3; a++) { var v = t[i + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
  return [lo, hi];
}

// ======================================================================= height map
function drawMap(hm) {
  var cv = $("#map"), ctx = cv.getContext("2d"), n = hm.n, H = hm.h, rel = P().relief;
  var off = document.createElement("canvas"); off.width = n; off.height = n;
  var octx = off.getContext("2d"), img = octx.createImageData(n, n), d = img.data;
  for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) {
    var h = H[i * n + j];
    var dx = (H[Math.min(n - 1, i + 1) * n + j] - H[Math.max(0, i - 1) * n + j]) / (2 * hm.step);
    var dy = (H[i * n + Math.min(n - 1, j + 1)] - H[i * n + Math.max(0, j - 1)]) / (2 * hm.step);
    var nx = -dx, ny = -dy, nz = 1, l = Math.hypot(nx, ny, nz);
    var sh = Math.max(0, (nx * -0.5 + ny * 0.6 + nz * 0.62) / l);
    var t = h / rel;
    var r = 62 + 180 * t, g = 38 + 184 * t, b = 20 + 152 * t;
    var k = 0.35 + 0.8 * sh;
    var q = ((n - 1 - j) * n + i) * 4;
    d[q] = clamp(r * k, 0, 255); d[q + 1] = clamp(g * k, 0, 255); d[q + 2] = clamp(b * k, 0, 255); d[q + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(off, 0, 0, cv.width, cv.height);
  var mx = 0; for (var z = 0; z < H.length; z++) if (H[z] > mx) mx = H[z];
  $("#miniInfo").textContent = "peak " + mx.toFixed(2) + " mm";
}

// ======================================================================= WebGL viewer
var COL = { plate: [0.88, 0.73, 0.50], holder: [0.83, 0.78, 0.68], wood: [0.31, 0.19, 0.10], jawA: [0.52, 0.60, 0.64], jawB: [0.68, 0.33, 0.27] };
var V = (function () {
  var cv = $("#view"), gl = cv.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: false });
  var meshes = {}, order = ["wood0", "wood1", "jawA", "jawB", "holder", "seated", "plate"];
  var cam = { t: [0, 0, 0], d: 80, az: -2.1, el: 0.45, fov: 32 * Math.PI / 180 };
  if (!gl) { say("WebGL is not available in this browser, so the 3D view is off. Export still works.", true); }
  var prog, aP, aN, uMVP, uNM, uC;
  function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  if (gl) {
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER,
      "attribute vec3 aP;attribute vec3 aN;uniform mat4 uMVP;uniform mat3 uNM;varying vec3 vN;" +
      "void main(){vN=uNM*aN;gl_Position=uMVP*vec4(aP,1.0);}"));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER,
      "precision mediump float;varying vec3 vN;uniform vec3 uC;" +
      "void main(){vec3 n=normalize(vN);if(!gl_FrontFacing)n=-n;" +
      "vec3 L1=normalize(vec3(-0.45,0.62,0.65));vec3 L2=normalize(vec3(0.75,-0.2,0.45));" +
      "float d1=max(dot(n,L1),0.0);float d2=max(dot(n,L2),0.0);" +
      "float rim=pow(1.0-max(n.z,0.0),3.0);" +
      "float sp=pow(max(dot(n,normalize(L1+vec3(0.0,0.0,1.0))),0.0),36.0);" +
      "vec3 c=uC*(vec3(0.19,0.17,0.16)+0.74*d1*vec3(1.0,0.90,0.74)+0.22*d2*vec3(0.70,0.78,0.95))+vec3(0.30,0.16,0.05)*rim*0.45+vec3(0.20,0.15,0.08)*sp;" +
      "gl_FragColor=vec4(c,1.0);}"));
    gl.linkProgram(prog);
    aP = gl.getAttribLocation(prog, "aP"); aN = gl.getAttribLocation(prog, "aN");
    uMVP = gl.getUniformLocation(prog, "uMVP"); uNM = gl.getUniformLocation(prog, "uNM"); uC = gl.getUniformLocation(prog, "uC");
  }
  function set(key, tris, color, smooth) {
    if (!gl) { meshes[key] = { tris: tris, on: true }; return; }
    var m = meshes[key] || { p: gl.createBuffer(), n: gl.createBuffer() };
    var nrm = new Float32Array(tris.length);
    for (var t = 0; t < tris.length; t += 9) {
      var ux = tris[t + 3] - tris[t], uy = tris[t + 4] - tris[t + 1], uz = tris[t + 5] - tris[t + 2];
      var vx = tris[t + 6] - tris[t], vy = tris[t + 7] - tris[t + 1], vz = tris[t + 8] - tris[t + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
      for (var q = 0; q < 9; q += 3) { nrm[t + q] = nx / l; nrm[t + q + 1] = ny / l; nrm[t + q + 2] = nz / l; }
    }
    if (smooth) { // average normals of coincident vertices, but keep creases sharper than ~50 degrees
      var acc = new Map(), keyOf = function (i) { return Math.round(tris[i] * 2000) + "," + Math.round(tris[i + 1] * 2000) + "," + Math.round(tris[i + 2] * 2000); };
      var keys = new Array(tris.length / 3);
      for (var i = 0; i < tris.length; i += 3) {
        var k = keys[i / 3] = keyOf(i), a = acc.get(k);
        if (!a) acc.set(k, a = [0, 0, 0]);
        a[0] += nrm[i]; a[1] += nrm[i + 1]; a[2] += nrm[i + 2];
      }
      for (i = 0; i < tris.length; i += 3) {
        var s = acc.get(keys[i / 3]), sl = Math.hypot(s[0], s[1], s[2]) || 1;
        var sx = s[0] / sl, sy = s[1] / sl, sz = s[2] / sl;
        if (sx * nrm[i] + sy * nrm[i + 1] + sz * nrm[i + 2] > 0.64) { nrm[i] = sx; nrm[i + 1] = sy; nrm[i + 2] = sz; }
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, m.p); gl.bufferData(gl.ARRAY_BUFFER, tris, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.n); gl.bufferData(gl.ARRAY_BUFFER, nrm, gl.DYNAMIC_DRAW);
    m.count = tris.length / 3; m.color = color; m.tris = tris; m.on = true;
    meshes[key] = m;
  }
  function clear(keys) { keys.forEach(function (k) { if (meshes[k]) meshes[k].on = false; }); }
  // --- matrices (column-major)
  function persp(f, a, n, fa) { var t = 1 / Math.tan(f / 2); return [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0]; }
  function look(e, c, u) {
    var z = norm3([e[0] - c[0], e[1] - c[1], e[2] - c[2]]), x = norm3(cr3(u, z)), y = cr3(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dt3(x, e), -dt3(y, e), -dt3(z, e), 1];
  }
  function mul4(a, b) { var o = new Array(16); for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) { var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
  function norm3(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function cr3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dt3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function eye() { var c = Math.cos(cam.el); return [cam.t[0] + cam.d * c * Math.cos(cam.az), cam.t[1] + cam.d * c * Math.sin(cam.az), cam.t[2] + cam.d * Math.sin(cam.el)]; }
  var raf = 0;
  function draw() { if (!raf) raf = requestAnimationFrame(render); }
  function render() {
    raf = 0; if (!gl) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    var e = eye(), up = Math.abs(Math.cos(cam.el)) < 1e-3 ? [0, 1, 0] : [0, 0, 1];
    var Vm = look(e, cam.t, up), Pm = persp(cam.fov, w / Math.max(1, h), cam.d * 0.02, cam.d * 30);
    var MVP = mul4(Pm, Vm), NM = [Vm[0], Vm[1], Vm[2], Vm[4], Vm[5], Vm[6], Vm[8], Vm[9], Vm[10]];
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uMVP, false, new Float32Array(MVP)); gl.uniformMatrix3fv(uNM, false, new Float32Array(NM));
    order.forEach(function (k) {
      var m = meshes[k]; if (!m || !m.on || !m.count) return;
      gl.uniform3fv(uC, m.color);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.p); gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.n); gl.enableVertexAttribArray(aN); gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, m.count);
    });
  }
  function fit(view) {
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], any = false;
    ["holder", "seated", "plate", "jawA", "jawB"].forEach(function (k) {
      var m = meshes[k]; if (!m || !m.on) return; any = true;
      var b = bounds(m.tris); for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], b[0][a]); hi[a] = Math.max(hi[a], b[1][a]); }
    });
    if (!any) return;
    cam.t = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    var r = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
    cam.d = r / Math.sin(cam.fov / 2) * 1.45;
    var n = faceN || [0, -1, 0], naz = Math.atan2(n[1], n[0]), nel = Math.asin(clamp(n[2], -1, 1));
    var V0 = { iso: [naz - 0.6, nel + 0.38], front: [naz, nel + 0.04], top: [-Math.PI / 2, 1.5707], plateIso: [-1.85, 0.95] }[view || "iso"];
    cam.az = V0[0]; cam.el = clamp(V0[1], -1.5, 1.5707);
    // shift the target so the model sits in the free area right of the dock
    var dockW = $("#dock").classList.contains("hide") ? 0 : 330, W = Math.max(1, cv.clientWidth);
    var shiftPx = Math.min(dockW / 2, W / 4);
    if (shiftPx > 0) pan(shiftPx, 0);
    draw();
  }
  // --- input
  var ptrs = new Map(), last = null, pinch = null;
  cv.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  cv.addEventListener("pointerdown", function (e) { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button, s: e.shiftKey }); });
  cv.addEventListener("pointerup", function (e) { ptrs.delete(e.pointerId); pinch = null; });
  cv.addEventListener("pointercancel", function (e) { ptrs.delete(e.pointerId); pinch = null; });
  cv.addEventListener("pointermove", function (e) {
    var p = ptrs.get(e.pointerId); if (!p) return;
    var dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 2) {
      var a = Array.from(ptrs.values()), dist = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      if (pinch) cam.d = clamp(cam.d * pinch / dist, 5, 2000);
      pinch = dist; pan(dx / 2, dy / 2); draw(); return;
    }
    if (p.b === 2 || p.b === 1 || e.shiftKey) pan(dx, dy);
    else { cam.az -= dx * 0.008; cam.el = clamp(cam.el + dy * 0.008, -1.55, 1.5707); }
    draw();
  });
  function pan(dx, dy) {
    var e = eye(), z = norm3([e[0] - cam.t[0], e[1] - cam.t[1], e[2] - cam.t[2]]), x = norm3(cr3([0, 0, 1], z));
    if (!isFinite(x[0])) x = [1, 0, 0];
    var y = cr3(z, x), k = cam.d * Math.tan(cam.fov / 2) * 2 / Math.max(200, cv.clientHeight);
    for (var a = 0; a < 3; a++) cam.t[a] += (-x[a] * dx + y[a] * dy) * k;
  }
  cv.addEventListener("wheel", function (e) { e.preventDefault(); cam.d = clamp(cam.d * Math.exp(e.deltaY * 0.0012), 5, 2000); draw(); }, { passive: false });
  cv.addEventListener("dblclick", function () { fit(S.tab === "plate" ? "plateIso" : "iso"); });
  window.addEventListener("resize", draw);
  var faceN = null;
  function setFaceN(n) { faceN = n; }
  return { set: set, clear: clear, draw: draw, fit: fit, cam: cam, setFaceN: setFaceN };
})();

// ======================================================================= controls
function setFill(r) { var t = (r.value - r.min) / (r.max - r.min) * 100; r.style.setProperty("--p", t + "%"); }
function slider(label, get, set, min, max, step, opts) {
  opts = opts || {};
  var r = el("input", { type: "range", min: min, max: max, step: step });
  var n = el("input", { class: "num", type: "number", min: min, max: max, step: step });
  var fmt = function (v) { var d = step >= 1 ? 0 : step >= 0.1 ? 1 : 2; return (+v).toFixed(d); };
  r.value = get(); n.value = fmt(get()); setFill(r);
  r.addEventListener("input", function () { set(+r.value); n.value = fmt(r.value); setFill(r); schedule(); if (opts.after) opts.after(); });
  r.addEventListener("change", commit);
  n.addEventListener("change", function () { var v = +n.value; if (!isFinite(v)) v = get(); set(v); r.value = v; setFill(r); n.value = fmt(v); schedule(); commit(); if (opts.after) opts.after(); });
  return el("div", { class: "row" + (opts.cy ? " cy" : ""), title: opts.title || "" }, [el("label", {}, [label]), r, n]);
}
function choice(label, get, set, options, opts) {
  var s = el("select", {});
  options.forEach(function (o) { var v = Array.isArray(o) ? o[0] : o, t = Array.isArray(o) ? o[1] : o; s.appendChild(el("option", { value: v }, [t])); });
  s.value = get();
  s.addEventListener("change", function () { set(s.value); schedule(); commit(); if (opts && opts.after) opts.after(); });
  return el("div", { class: "row wide" }, [el("label", {}, [label]), s]);
}
function toggle(label, get, set, opts) {
  var i = el("input", { type: "checkbox" }); i.checked = !!get();
  i.addEventListener("change", function () { set(i.checked); schedule(); commit(); if (opts && opts.after) opts.after(); });
  return el("label", { class: "tog" }, [i, el("span", { class: "sw" }), label]);
}
function textIn(label, get, set) {
  var i = el("input", { class: "txt", type: "text", value: get() });
  i.addEventListener("input", function () { set(i.value); schedule(); });
  i.addEventListener("change", commit);
  return el("div", { class: "row wide" }, [el("label", {}, [label]), i]);
}
function section(title, kids) { return el("div", { class: "sec" }, [el("h4", {}, [title])].concat(kids)); }

// ======================================================================= plate dock
var PROF = [["round", "round"], ["flat", "flat"], ["v", "v / ridge"], ["cove", "cove (hollow)"]];
var SHAPE = [["flat", "flat"], ["dome", "dome"], ["cone", "cone"], ["bowl", "bowl"]];
var FONTS = ["Georgia", "Times New Roman", "Palatino Linotype", "Book Antiqua", "Garamond", "Arial", "Impact", "Trebuchet MS", "Courier New", "Brush Script MT", "Segoe Script"];
var LT = {
  frame: { name: "Frame bead", p: [["inset", "inset", 0, 6, 0.05], ["width", "width", 0.2, 3, 0.05], ["profile", "profile", PROF]] },
  ring: { name: "Ring", p: [["radius", "radius", 0, 16, 0.05], ["width", "width", 0.1, 4, 0.05], ["profile", "profile", PROF]] },
  disc: { name: "Disc / dome", p: [["radius", "radius", 0.2, 16.5, 0.05], ["profile", "shape", SHAPE]] },
  square: { name: "Square", p: [["size", "size", 1, 24, 0.1], ["profile", "shape", SHAPE], ["rotation", "rotate °", -180, 180, 0.5]] },
  petals: { name: "Petals", p: [["count", "count", 1, 24, 1], ["distance", "distance", 0, 14, 0.05], ["length", "length", 0.3, 10, 0.05], ["width", "width", 0.2, 6, 0.05], ["taper", "taper", -0.9, 0.9, 0.05], ["vein", "center vein", "bool"], ["rotation", "rotate °", -180, 180, 0.5]] },
  rays: { name: "Rays", p: [["count", "count", 2, 64, 1], ["inner", "inner r", 0, 14, 0.1], ["outer", "outer r", 0.5, 17, 0.1], ["sharpness", "sharpness", 0.5, 12, 0.1], ["fade", "fade", [["none", "none"], ["out", "fade outward"], ["in", "fade inward"]]], ["rotation", "rotate °", -180, 180, 0.5]] },
  dots: { name: "Dots", p: [["count", "count", 1, 64, 1], ["radius", "ring r", 0, 16, 0.05], ["size", "dot size", 0.1, 4, 0.05], ["center", "center dot", "bool"], ["rotation", "rotate °", -180, 180, 0.5]] },
  star: { name: "Star / polygon", p: [["points", "points", 3, 24, 1], ["outer", "outer r", 0.5, 16.5, 0.05], ["inner", "inner r", 0.2, 16.5, 0.05], ["profile", "shape", [["pyramid", "pyramid"], ["flat", "flat"]]], ["rotation", "rotate °", -180, 180, 0.5]] },
  text: { name: "Text", p: [["text", "text", "text"], ["font", "font", FONTS.map(function (f) { return [f, f]; })], ["weight", "weight", [["bold", "bold"], ["normal", "normal"]]], ["size", "size", 2, 24, 0.1], ["x", "x", -12, 12, 0.05], ["y", "y", -12, 12, 0.05], ["rotation", "rotate °", -180, 180, 0.5]] },
  image: { name: "Image", p: [["src", "image", "image"], ["scale", "scale", 0.2, 3, 0.01], ["invert", "invert", "bool"], ["gamma", "gamma", 0.2, 4, 0.05]] }
};
function layerSummary(L) {
  switch (L.type) {
    case "ring": return "Ring r" + (+L.radius).toFixed(1);
    case "disc": return (L.profile === "dome" ? "Dome" : "Disc") + " r" + (+L.radius).toFixed(1);
    case "petals": return L.count + " petals";
    case "rays": return L.count + " rays";
    case "dots": return L.count + " dots";
    case "star": return L.points + "-point star";
    case "text": return "Text “" + (L.text || "") + "”";
    default: return LT[L.type].name;
  }
}

function renderPlateDock(body) {
  var d = S.design;
  var pre = RC.presets();
  body.appendChild(section("Start from", [el("div", { class: "chips" }, Object.keys(pre).map(function (k) {
    return el("button", { class: "chip", onclick: function () {
      var nd = pre[k]; nd.relief = d.relief == null ? 2.2 : d.relief; S.design = nd; S.sel = null; renderDock(); schedule(true); commit(); say("Loaded preset: " + nd.name);
    } }, [pre[k].name]);
  }))]));
  body.appendChild(section("Surface", [
    slider("background", function () { return d.background || 0; }, function (v) { d.background = v; }, 0, 2.2, 0.05),
    slider("smoothing", function () { return d.smooth == null ? 0.12 : d.smooth; }, function (v) { d.smooth = v; }, 0, 0.6, 0.01, { title: "Softens sharp steps so they print cleanly (mm)" }),
    slider("max relief", function () { return d.relief == null ? 2.2 : d.relief; }, function (v) { d.relief = v; }, 0.4, 4, 0.05, { title: "Everything is clipped to this height above the plate base" })
  ]));
  var list = el("div", {});
  (d.layers || []).forEach(function (L, idx) { list.appendChild(layerRow(L, idx)); });
  if (!d.layers.length) list.appendChild(el("div", { class: "hint" }, ["No layers yet. Add one below."]));
  body.appendChild(section("Layers · applied top to bottom", [list]));
  body.appendChild(section("Add layer", [el("div", { class: "addgrid" }, Object.keys(LT).map(function (t) {
    return el("button", { onclick: function () {
      var L = RC.newLayer(t); d.layers.push(L); S.sel = L.id; renderDock(); schedule(true); commit();
      if (t === "image") $("#imgFile").click();
    } }, ["+ " + LT[t].name.split(" ")[0]]);
  }))]));
  body.appendChild(el("div", { class: "hint", html: "Plate fits a <b>" + P().socket.toFixed(1) + " mm</b> socket. Heights are in mm above the plate base. <b>Raise</b> keeps the higher surface, <b>add</b> stacks, <b>carve</b> cuts in, <b>set</b> overrides." }));
}

function layerRow(L, idx) {
  var d = S.design, sel = S.sel === L.id;
  var wrap = el("div", { class: "layer" + (sel ? " sel" : "") + (L.enabled === false ? " off" : "") });
  var ib = function (svg, title, fn) { var b = el("button", { class: "ib", title: title, html: svg }); b.addEventListener("click", function (e) { e.stopPropagation(); fn(); }); return b; };
  var head = el("div", { class: "lh", onclick: function () { S.sel = sel ? null : L.id; renderDock(); } }, [
    ib(L.enabled === false ? ICON.eyeoff : ICON.eye, "Show / hide", function () { L.enabled = L.enabled === false; renderDock(); schedule(); commit(); }),
    el("span", { class: "nm" }, [layerSummary(L)]),
    el("span", { class: "md " + (L.mode || "raise") }, [L.mode || "raise"]),
    ib(ICON.up, "Move up", function () { if (idx > 0) { d.layers.splice(idx - 1, 0, d.layers.splice(idx, 1)[0]); renderDock(); schedule(); commit(); } }),
    ib(ICON.down, "Move down", function () { if (idx < d.layers.length - 1) { d.layers.splice(idx + 1, 0, d.layers.splice(idx, 1)[0]); renderDock(); schedule(); commit(); } }),
    ib(ICON.dup, "Duplicate", function () { var c = deep(L); c.id = RC.newLayer(L.type).id; d.layers.splice(idx + 1, 0, c); S.sel = c.id; renderDock(); schedule(); commit(); }),
    ib(ICON.del, "Delete", function () { d.layers.splice(idx, 1); if (S.sel === L.id) S.sel = null; renderDock(); schedule(); commit(); })
  ]);
  wrap.appendChild(head);
  if (sel) {
    var b = el("div", { class: "lb" });
    var refreshHead = function () { head.querySelector(".nm").textContent = layerSummary(L); var md = head.querySelector(".md"); md.textContent = L.mode; md.className = "md " + L.mode; };
    b.appendChild(choice("blend", function () { return L.mode || "raise"; }, function (v) { L.mode = v; }, [["raise", "raise (keep higher)"], ["add", "add (stack)"], ["carve", "carve (cut in)"], ["set", "set (override)"]], { after: refreshHead }));
    b.appendChild(slider(L.mode === "carve" ? "depth" : "height", function () { return L.height || 0; }, function (v) { L.height = v; }, 0, 3, 0.05));
    b.appendChild(slider("lift", function () { return L.base || 0; }, function (v) { L.base = v; }, 0, 3, 0.05, { title: "Raises the whole shape off the background" }));
    LT[L.type].p.forEach(function (sp) {
      var k = sp[0], lab = sp[1];
      if (sp[2] === "bool") b.appendChild(toggle(lab, function () { return L[k]; }, function (v) { L[k] = v; }));
      else if (sp[2] === "text") b.appendChild(textIn(lab, function () { return L[k] || ""; }, function (v) { L[k] = v; refreshHead(); }));
      else if (sp[2] === "image") b.appendChild(el("div", { class: "row wide" }, [el("label", {}, ["image"]), el("button", { class: "btn sm", onclick: function () { imgTarget = L.id; $("#imgFile").click(); } }, [L.src ? "REPLACE IMAGE…" : "CHOOSE IMAGE…"])]));
      else if (Array.isArray(sp[2])) b.appendChild(choice(lab, function () { return L[k]; }, function (v) { L[k] = v; }, sp[2], { after: refreshHead }));
      else b.appendChild(slider(lab, function () { return L[k] == null ? 0 : L[k]; }, function (v) { L[k] = v; refreshHead(); }, sp[2], sp[3], sp[4]));
    });
    if (L.type === "image") b.appendChild(el("div", { class: "hint" }, ["White = high, black = low. Depth maps and grayscale drawings work best."]));
    wrap.appendChild(b);
  }
  return wrap;
}

var imgTarget = null;
$("#imgFile").addEventListener("change", function (e) {
  var f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  var L = S.design.layers.filter(function (x) { return x.id === (imgTarget || S.sel); })[0];
  if (!L || L.type !== "image") { L = RC.newLayer("image"); S.design.layers.push(L); S.sel = L.id; }
  imgTarget = null;
  var url = URL.createObjectURL(f), img = new Image();
  img.onload = function () {
    var m = 480, s = Math.min(1, m / Math.max(img.naturalWidth, img.naturalHeight));
    var c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    var x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    var id = x.getImageData(0, 0, c.width, c.height), dd = id.data;
    for (var i = 0; i < dd.length; i += 4) { var g = 0.299 * dd[i] + 0.587 * dd[i + 1] + 0.114 * dd[i + 2]; dd[i] = dd[i + 1] = dd[i + 2] = g; }
    x.putImageData(id, 0, 0);
    L.src = c.toDataURL("image/png");
    URL.revokeObjectURL(url);
    renderDock(); schedule(true); commit(); say("Image loaded: " + f.name);
  };
  img.onerror = function () { say("Could not read that image.", true); };
  img.src = url;
});

// ======================================================================= holder dock
var TYPES = [["post", "POST", "Wraps a square post / upright"], ["edge", "SHELF EDGE", "Clamps the front edge of a shelf"], ["lLeft", "L · LEFT", "Shelf meets a side panel on its left"], ["lRight", "L · RIGHT", "Shelf meets a side panel on its right"],
  ["postSplit", "SPLIT POST", "Two jaws slide together around a post; the rosette face slides down over them and locks them"],
  ["edgeSplit", "SPLIT EDGE", "Two jaws slide together over a shelf edge; the rosette face slides in from the side and locks them"]];
function renderHolderDock(body) {
  var h = S.holder;
  var seg = el("div", { class: "seg c", style: "flex-wrap:wrap" }, TYPES.map(function (t) {
    return el("button", { class: h.type === t[0] ? "on" : "", title: t[2], onclick: function () { h.type = t[0]; needFit = true; renderDock(); schedule(true); commit(); } }, [t[1]]);
  }));
  var cur = TYPES.filter(function (t) { return t[0] === h.type; })[0];
  body.appendChild(section("Holder type", [seg, el("div", { class: "hint" }, [cur[2] + "."])]));

  var split = RC.isSplit(h.type);
  if (split) {
    body.appendChild(section("Assembly", [
      slider("explode", function () { return S.explode; }, function (v) { S.explode = v; }, 0, 1, 0.01, { cy: true, title: "View only: pull the parts apart to see how they fit" }),
      el("div", { class: "hint", html: "<b>1.</b> Put the jaws on from both sides; their fingers slide into each other in front of the wood. <b>2.</b> Slide the rosette face over the rail" + (h.type === "postSplit" ? " from the top, down to its stop" : " from the side, to its stop") + ". This locks the jaws together. <b>3.</b> Press the plate in." })
    ]));
  }
  var angleHint = el("div", { class: "hint" });
  var updAngle = function () {
    angleHint.innerHTML = (h.yaw || h.tilt)
      ? "Angled holders export as three overlapping solids (clip, wedge, face). Your slicer merges them into one part."
      : "0° = the rosette faces straight forward.";
  };
  updAngle();
  var chips = el("div", { class: "chips", style: "margin:4px 0 2px" }, [[0, 0, "straight"], [45, 0, "45° corner"], [-45, 0, "−45° corner"], [0, 20, "tip up 20°"], [0, -20, "tip down 20°"]].map(function (c) {
    return el("button", { class: "chip", onclick: function () { h.yaw = c[0]; h.tilt = c[1]; needFit = true; renderDock(); schedule(true); commit(); } }, [c[2]]);
  }));
  if (!split) body.appendChild(section("Rosette angle", [
    slider("turn ↔ °", function () { return h.yaw; }, function (v) { h.yaw = clamp(v, -60, 60); }, -60, 60, 1, { cy: true, after: updAngle, title: "Rotate the rosette around the vertical axis (+ = to the right)" }),
    slider("tip ↕ °", function () { return h.tilt; }, function (v) { h.tilt = clamp(v, -45, 45); }, -45, 45, 1, { cy: true, after: updAngle, title: "Tip the rosette up (+) or down (−)" }),
    chips, angleHint
  ]));

  var wood = [];
  if (h.type === "post" || h.type === "postSplit") {
    wood.push(slider("post size", function () { return h.post; }, function (v) { h.post = v; }, 8, 60, 0.1));
    wood.push(slider("clip length", function () { return h.length; }, function (v) { h.length = v; }, 10, 80, 0.5));
    wood.push(toggle("snap lips behind the post", function () { return h.lips; }, function (v) { h.lips = v; }));
  } else if (h.type === "edge" || h.type === "edgeSplit") {
    wood.push(slider("shelf thick", function () { return h.shelf; }, function (v) { h.shelf = v; }, 8, 50, 0.1));
    wood.push(slider("clip length", function () { return h.length; }, function (v) { h.length = v; }, 10, 80, 0.5));
    wood.push(slider("leg depth", function () { return h.legDepth; }, function (v) { h.legDepth = v; }, 6, 40, 0.5));
  } else {
    wood.push(slider("panel thick", function () { return h.panel; }, function (v) { h.panel = v; }, 8, 50, 0.1));
    wood.push(slider("shelf thick", function () { return h.shelf; }, function (v) { h.shelf = v; }, 8, 50, 0.1));
    wood.push(slider("arm length", function () { return h.arm; }, function (v) { h.arm = v; }, 20, 90, 0.5));
    wood.push(slider("leg depth", function () { return h.legDepth; }, function (v) { h.legDepth = v; }, 6, 40, 0.5));
    wood.push(toggle("leg on the outside of the panel", function () { return h.outerLeg; }, function (v) { h.outerLeg = v; }));
  }
  body.appendChild(section("Wood", wood));
  if (split) body.appendChild(section("Split clamp", [
    slider("fingers", function () { return h.fingers; }, function (v) { h.fingers = Math.round(v); }, 2, 12, 1, { title: "Number of interleaving fingers (both jaws together)" }),
    slider("finger gap", function () { return h.fingerGap; }, function (v) { h.fingerGap = v; }, 0.1, 0.6, 0.01, { title: "Gap between neighbouring fingers" }),
    slider("rail gap", function () { return h.railClearance; }, function (v) { h.railClearance = v; }, 0.05, 0.5, 0.01, { title: "Clearance between the rail and the slot in the face" }),
    slider("slot rib", function () { return h.railRib; }, function (v) { h.railRib = v; }, 0, 0.6, 0.01, { title: "Friction rib in the slot; grip = slot rib − rail gap" }),
    el("div", { class: "hint", html: "The face grips the rail by <b>" + Math.max(0, (h.railRib - h.railClearance)).toFixed(2) + " mm</b>. Too stiff to slide? Lower the slot rib by 0.05." })
  ]));

  body.appendChild(section("Rosette face", [
    slider("face size", function () { return h.face; }, function (v) { h.face = v; }, 20, 60, 0.5),
    slider("socket", function () { return h.socket; }, function (v) { h.socket = v; }, 12, 50, 0.5, { title: "Plate size = socket − 2 × plate clearance" }),
    slider("socket depth", function () { return h.socketDepth; }, function (v) { h.socketDepth = v; }, 1.2, 5, 0.1, { title: "= plate base thickness, so plates sit flush" }),
    slider("floor", function () { return h.faceFloor; }, function (v) { h.faceFloor = v; }, 0.8, 4, 0.1),
    toggle("magnet pockets (6×2 holder, 6×1 plate)", function () { return h.magnets; }, function (v) { h.magnets = v; })
  ]));

  var fitInfo = el("div", { class: "hint" });
  var updFit = function () {
    var p = P();
    fitInfo.innerHTML = "Grip on the wood: <b>" + (p.crushRib - p.fitClearance).toFixed(2) + " mm</b> per side · grip on the plate: <b>" + (p.socketRib - p.socketClearance).toFixed(2) + " mm</b> per side. Print the fit-test slice first, then adjust the ribs in 0.05 mm steps.";
  };
  updFit();
  body.appendChild(section("Fit & tolerances", [
    slider("wood gap", function () { return h.fitClearance; }, function (v) { h.fitClearance = v; }, 0, 0.6, 0.01, { after: updFit }),
    slider("crush rib", function () { return h.crushRib; }, function (v) { h.crushRib = v; }, 0, 1, 0.01, { after: updFit }),
    slider("plate gap", function () { return h.socketClearance; }, function (v) { h.socketClearance = v; }, 0, 0.6, 0.01, { after: updFit }),
    slider("socket rib", function () { return h.socketRib; }, function (v) { h.socketRib = v; }, 0, 0.8, 0.01, { after: updFit }),
    slider("rib width", function () { return h.ribWidth; }, function (v) { h.ribWidth = v; }, 0.4, 2, 0.05),
    slider("wall", function () { return h.wall; }, function (v) { h.wall = v; }, 1.2, 4, 0.1),
    slider("base plate", function () { return h.base; }, function (v) { h.base = v; }, 0.8, 4, 0.1),
    fitInfo
  ]));
  var orient = { post: "Print standing on its end (as exported). No supports.", edge: "Print standing on its end (as exported). No supports.", lLeft: "Exported face-down when straight, legs-down when angled.", lRight: "Exported face-down when straight, legs-down when angled.",
    postSplit: "Jaws lie on their leg with the fingers up; the face stands on its bottom end. All as exported, no supports.", edgeSplit: "Jaws lie on their leg with the fingers up; the face stands on its end. All as exported, no supports." }[h.type];
  body.appendChild(el("div", { class: "hint", html: "<b>Printing:</b> " + orient + " PETG grips best." }));
}

function renderDock() {
  var body = $("#dockBody"), st = body.scrollTop; body.innerHTML = "";
  $("#dockTitle").textContent = S.tab === "plate" ? "PLATE DESIGN" : "HOLDER";
  if (S.tab === "plate") renderPlateDock(body); else renderHolderDock(body);
  body.scrollTop = st;
  $("#mini").style.display = S.tab === "plate" ? "" : "none";
  $("#woodBtn").style.display = S.tab === "plate" ? "none" : "";
}

// ======================================================================= tabs / view / keys
function setTab(t) {
  var about = t === "about";
  $("#about").classList.toggle("open", about);
  Array.prototype.forEach.call(document.querySelectorAll("#tabs button"), function (b) { b.classList.toggle("on", b.dataset.tab === t); });
  try { history.replaceState(null, "", "#" + t); } catch (e) { location.hash = t; }
  if (about) { closeMenus(); return; }
  S.tab = t; needFit = true;
  renderDock(); schedule(true);
}
Array.prototype.forEach.call(document.querySelectorAll("#tabs button"), function (b) { b.addEventListener("click", function () { setTab(b.dataset.tab); }); });
window.addEventListener("hashchange", function () {
  var t = location.hash.slice(1), aboutOpen = $("#about").classList.contains("open");
  if (t === "about" && !aboutOpen) setTab("about");
  else if ((t === "plate" || t === "holder") && (t !== S.tab || aboutOpen)) setTab(t);
});
Array.prototype.forEach.call(document.querySelectorAll("#vt [data-view]"), function (b) {
  b.addEventListener("click", function () { var v = b.dataset.view; V.fit(S.tab === "plate" && v === "iso" ? "plateIso" : v); });
});
$("#woodBtn").addEventListener("click", function () { S.wood = !S.wood; schedule(true); });
$("#undo").addEventListener("click", undo); $("#redo").addEventListener("click", redo);
function dock(show) { $("#dock").classList.toggle("hide", !show); $("#dockShow").style.display = show ? "none" : ""; }
$("#dockHide").addEventListener("click", function () { dock(false); });
$("#dockShow").addEventListener("click", function () { dock(true); });
dock(true);
document.addEventListener("keydown", function (e) {
  var typing = /INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || "");
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { if (typing && e.target.type === "text") return; e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
  if (typing) return;
  if (e.key === "Escape") { closeMenus(); closeModal(); if ($("#about").classList.contains("open")) setTab(S.tab); }
  else if ($("#about").classList.contains("open")) return;
  else if (e.key === "Tab") { e.preventDefault(); dock($("#dock").classList.contains("hide")); }
  else if (e.key === "1") V.fit(S.tab === "plate" ? "plateIso" : "iso");
  else if (e.key === "2") V.fit("front");
  else if (e.key === "3") V.fit("top");
  else if (e.key.toLowerCase() === "w" && S.tab === "holder") { S.wood = !S.wood; schedule(true); }
});

// ======================================================================= menus / modal
function closeMenus() { Array.prototype.forEach.call(document.querySelectorAll(".menu"), function (m) { m.classList.remove("open"); }); }
function openMenu(btn, menu) {
  var was = menu.classList.contains("open"); closeMenus(); if (was) return;
  var r = btn.getBoundingClientRect(); menu.classList.add("open");
  menu.style.top = (r.bottom + 6) + "px"; menu.style.left = Math.max(8, Math.min(window.innerWidth - menu.offsetWidth - 8, r.right - menu.offsetWidth)) + "px";
}
$("#exportBtn").addEventListener("click", function (e) { e.stopPropagation(); openMenu(this, $("#exportMenu")); });
$("#fileBtn").addEventListener("click", function (e) { e.stopPropagation(); openMenu(this, $("#fileMenu")); });
document.addEventListener("click", function (e) { if (!e.target.closest(".menu")) closeMenus(); });
function closeModal() { $("#modal").classList.remove("open"); }
$("#modal").addEventListener("click", function (e) { if (e.target.id === "modal") closeModal(); });
function modal(title, nodes) { var b = $("#modalBox"); b.innerHTML = ""; b.appendChild(el("h3", {}, [title])); nodes.forEach(function (n) { b.appendChild(n); }); $("#modal").classList.add("open"); }

// ======================================================================= downloads
var dlNS;
function getDL() {
  if (dlNS !== undefined) return Promise.resolve(dlNS);
  if (window.claude && typeof window.claude.use === "function") {
    return window.claude.use("downloads").then(function (ns) { dlNS = ns || null; return dlNS; }, function () { dlNS = null; return null; });
  }
  dlNS = null; return Promise.resolve(null);
}
getDL();
function saveFile(name, bytes) {
  return getDL().then(function (ns) {
    if (ns) {
      return ns.save({ filename: name, data: new Blob([bytes]) }).then(function () { say("Saved " + name); }, function (err) {
        var c = err && err.code;
        if (c === "declined") say("Download cancelled.");
        else if (c === "rate_limited") say("A download prompt is already open — try again in a moment.", true);
        else say("Downloads aren't available here (" + (c || "error") + "). Use File → Copy JSON, or open this page from a saved copy.", true);
      });
    }
    var url = URL.createObjectURL(new Blob([bytes]));
    var a = el("a", { href: url, download: name }); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    say("Downloading " + name);
  });
}

function slug(s) { return String(s || "design").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "design"; }
function holderName(p) { if (RC.isSplit(p.type)) return "split_" + (p.type === "postSplit" ? "post" : "edge") + (p.magnets ? "_magnet" : ""); return "holder_" + p.type + (p.yaw ? "_turn" + p.yaw : "") + (p.tilt ? "_tip" + p.tilt : "") + (p.magnets ? "_magnet" : ""); }
function exportPlateTris() {
  var p = P(), ext = buildExt(S.design, p, EXPORT_RES);
  return RC.plateMesh(RC.plateHeights(S.design, p, EXPORT_RES, ext), p);
}
function readme(p, what) {
  if (RC.isSplit(p.type)) return [
    "ROSETTE STUDIO — split clamp print notes", "",
    "Contents: " + what.join(", "), "",
    "PRINT (all as exported, no supports, PETG or PLA, 0.2 mm layers, 3 walls)",
    "  Jaws lie on the outside of their leg with the fingers pointing up.",
    "  The face stands on its bottom end, so the locking slot prints vertically.",
    "  The fit_test_* parts are a 10 mm version of all three; print them first.", "",
    "ASSEMBLE",
    "  1. Put the two jaws on the wood from both sides. Their fingers slide into each other in front of it.",
    "  2. Slide the rosette face over the rail" + (p.type === "postSplit" ? " from the top, down to its stop." : " from the open side, to its stop."),
    "     The face locks the jaws together. To remove it, slide the face back off the rail.",
    "  3. Press the plate into the socket. Pry it out with a fingernail in the notch.", "",
    "FIT",
    "  Grip on the wood: " + (p.crushRib - p.fitClearance).toFixed(2) + " mm per side (crush ribs).",
    "  Face on the rail: " + Math.max(0, p.railRib - p.railClearance).toFixed(2) + " mm (friction rib in the slot).",
    "  Grip on the plate: " + (p.socketRib - p.socketClearance).toFixed(2) + " mm per side.",
    "  Plate: " + RC.plateSize(p).toFixed(2) + " mm square, base " + p.socketDepth + " mm, relief up to " + p.relief + " mm. Print flat, carving up.",
    p.magnets ? "  Magnets: 6x2 mm in the face, 6x1 mm in the plate (glue in)." : ""
  ].filter(function (l) { return l !== ""; }).join("\n") + "\n";
  var t = p.type, orient = t === "post" || t === "edge" ? "standing on its end, as exported" : ((p.yaw || p.tilt) ? "legs down, rosette face up, as exported" : "face down on the bed, as exported");
  return [
    "ROSETTE STUDIO — print notes", "",
    "Contents: " + what.join(", "), "",
    "HOLDER (" + t + ", turn " + p.yaw + "°, tip " + p.tilt + "°)",
    "  Print " + orient + ". " + ((p.yaw || p.tilt) ? "Check the slicer preview for overhangs under the rosette face; supports are rarely needed up to 45 degrees." : "No supports needed.") + " PETG grips best; PLA works.",
    "  0.2 mm layers, 3 walls.",
    (p.yaw || p.tilt) ? "  Angled holders are three overlapping solids (clip, wedge, rosette face). Slicers merge them into one part." : "",
    "  Grip on the wood: " + (p.crushRib - p.fitClearance).toFixed(2) + " mm per side (crush ribs).",
    "  Print fit_test.stl first (6 mm slice). Too loose or too tight? Change 'crush rib' by 0.05 mm.", "",
    "PLATE",
    "  " + RC.plateSize(p).toFixed(2) + " x " + RC.plateSize(p).toFixed(2) + " mm, base " + p.socketDepth + " mm, relief up to " + p.relief + " mm.",
    "  Print flat, carving up, no supports. Fine layers (0.08-0.12 mm) bring out the carving.",
    "  Grip in the socket: " + (p.socketRib - p.socketClearance).toFixed(2) + " mm per side. Pry out with a fingernail in the notch.",
    p.magnets ? "  Magnets: 6x2 mm in the holder, 6x1 mm in the plate (glue in)." : "", ""
  ].filter(function (l) { return l !== ""; }).join("\n") + "\n";
}
function enc(s) { return new TextEncoder().encode(s); }
function doExport(kind) {
  closeMenus(); busy(true); say("Building STL…");
  setTimeout(function () {
    try {
      var p = P(), files = [], name = slug(S.design.name || "design");
      if (kind === "plate" || kind === "all") files.push({ name: "plate_" + name + ".stl", data: RC.toSTL(exportPlateTris(), "plate " + name) });
      if ((kind === "holder" || kind === "all") && RC.isSplit(p.type)) {
        RC.splitPrintParts(p, false).forEach(function (pt) { files.push({ name: holderName(p) + "_" + pt.name + ".stl", data: RC.toSTL(pt.tris, pt.name) }); });
        RC.splitPrintParts(p, true).forEach(function (pt) { files.push({ name: "fit_test_" + pt.name + ".stl", data: RC.toSTL(pt.tris, "fit " + pt.name) }); });
      } else if (kind === "holder" || kind === "all") {
        var H = RC.buildHolder(p);
        files.push({ name: holderName(p) + ".stl", data: RC.toSTL(RC.printOrient(H.tris, p, H.angled), holderName(p)) });
        files.push({ name: "fit_test_" + (p.type === "post" ? "post" : "edge") + ".stl", data: RC.toSTL(RC.buildFitTest(p), "fit test") });
      }
      if (kind === "all") files.push({ name: "design.json", data: enc(designJSON()) });
      files.push({ name: "PRINT-NOTES.txt", data: enc(readme(p, files.map(function (f) { return f.name; }))) });
      RC.makeZip(files).then(function (zip) {
        busy(false);
        var zname = kind === "plate" ? "rosette_plate_" + name + ".zip" : kind === "holder" ? "rosette_" + holderName(p) + ".zip" : "rosette_" + name + "_set.zip";
        return saveFile(zname, zip);
      }).catch(function (e) { busy(false); say("Export failed: " + e.message, true); });
    } catch (e) { busy(false); console.error(e); say("Export failed: " + e.message, true); }
  }, 30);
}
Array.prototype.forEach.call(document.querySelectorAll("#exportMenu button"), function (b) { b.addEventListener("click", function () { doExport(b.dataset.act); }); });

function designJSON() { return JSON.stringify({ app: "rosette-studio", version: 1, design: S.design, holder: S.holder }, null, 1); }
function loadJSON(txt) {
  var o = JSON.parse(txt);
  if (!o || !o.design || !Array.isArray(o.design.layers)) throw new Error("not a Rosette Studio design");
  S.design = o.design; S.holder = Object.assign(defaultHolder(), o.holder || {}); S.sel = null; needFit = true;
  renderDock(); schedule(true); commit(); say("Design loaded.");
}
$("#openFile").addEventListener("change", function (e) {
  var f = e.target.files[0]; e.target.value = ""; if (!f) return;
  f.text().then(function (t) { try { loadJSON(t); } catch (err) { say("Could not open: " + err.message, true); } });
});
Array.prototype.forEach.call(document.querySelectorAll("#fileMenu button"), function (b) {
  b.addEventListener("click", function () {
    closeMenus();
    var a = b.dataset.act;
    if (a === "save") saveFile("rosette_" + slug(S.design.name) + ".json", enc(designJSON()));
    else if (a === "load") $("#openFile").click();
    else if (a === "copy") {
      var ta = el("textarea", {}); ta.value = designJSON();
      modal("DESIGN JSON", [
        el("div", { class: "hint" }, ["Copy this to keep your design, or paste a design here and press Apply."]), ta,
        el("div", { style: "display:flex;gap:8px;margin-top:10px;justify-content:flex-end" }, [
          el("button", { class: "btn", onclick: function () { ta.select(); (navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).then(function () { say("Copied."); }, function () { say("Select the text and press Ctrl+C."); }); } }, ["COPY"]),
          el("button", { class: "btn cy", onclick: function () { try { loadJSON(ta.value); closeModal(); } catch (e) { say("Invalid JSON: " + e.message, true); } } }, ["APPLY"]),
          el("button", { class: "btn", onclick: closeModal }, ["CLOSE"])
        ])
      ]);
    } else if (a === "help") {
      modal("HOW IT WORKS", [el("div", { class: "hint", html:
        "<p><b>Plate</b>: stack layers (rings, petals, rays, stars, dots, text, an image) to carve a rosette. Everything is in mm. The plate is a " + RC.plateSize(P()).toFixed(1) + " mm square with a " + P().socketDepth + " mm base, so it sits flush in the holder's socket and pops in and out on small crush ribs.</p>" +
        "<p><b>Holder</b>: choose how it grips your bookcase: a 20×20 <b>post</b>, a <b>shelf edge</b>, or an <b>L</b> where a shelf meets the side panel. <b>Turn</b> and <b>tip</b> angle the rosette, e.g. 45° to face across a corner.</p>" +
        "<p><b>Export</b> gives a .zip with print-ready STLs, a 6 mm fit-test slice and print notes. Under a shelf, use the other-hand L turned upside down.</p>" +
        "<p><span class='kbd'>drag</span> orbit · <span class='kbd'>right-drag</span>/<span class='kbd'>shift</span> pan · <span class='kbd'>wheel</span> zoom · <span class='kbd'>dbl-click</span> fit · <span class='kbd'>1</span><span class='kbd'>2</span><span class='kbd'>3</span> views · <span class='kbd'>W</span> wood · <span class='kbd'>Tab</span> panel · <span class='kbd'>Ctrl+Z</span> undo</p>" +
        "<p>Your work is kept in this browser automatically. Use File → Save to keep a copy.</p>" }),
        el("div", { style: "text-align:right" }, [el("button", { class: "btn", onclick: closeModal }, ["CLOSE"])])]);
    }
  });
});

// ======================================================================= go
$("#aboutVersion").textContent = "Version " + APP_VERSION;
if (REPO_URL) $("#aboutRepo").appendChild(el("a", { href: REPO_URL, target: "_blank", rel: "noopener" }, ["Source on GitHub"]));
updUndo();
setTab(S.tab);
if (startAbout) setTab("about");
window.__studio = { S: S, P: P, compute: compute, doExport: doExport, V: V };
})();
