// The page: drawing, controls and the three modes.
(function () {
"use strict";
const { Bicycle, BENCHMARK, pose, geometry } = Bike;
const { DT, LEAN_MAX, HAND, Evolution, Apprentice, weights, turnRadius, follow, think, wrap } = Brain;
const $ = id => document.getElementById(id);
const C = { ink: "#e8eef7", dim: "#8695a8", faint: "#5b6a7e", grid: "#141d2a", accent: "#f4b350", cyan: "#3fd6c6", violet: "#9b8cff", good: "#5ee08a", bad: "#ff5d6c" };
const MONO = "ui-monospace, Menlo, Consolas, monospace";

// ---------- state ----------
let mode = "ride", speed = 4.5;
const bike = new Bicycle(BENCHMARK, speed);
let brain = "hand", heading = 0, route = { points: [], i: 0 }, trail = [], spin = 0, shove = 0, shoveLeft = 0;
let fellAt = null, out = think(HAND, 0, 0, 0), mapView = false, camYaw = -0.7, followYaw = 0;
const keys = {};
let evo = null, evoRun = false, evoFast = false, evoSeed = 1, learnedEvo = null;
let app = null, appRun = false, appFast = false, appSeed = 2, appHist = [], learnedApp = null;
const history = []; // [lean, wanted lean, torque]

function newEvolution() { evo = new Evolution(BENCHMARK, 4.5, evoSeed++); }
function newApprentice() { app = new Apprentice(BENCHMARK, 4.5, appSeed++); appHist = [[0, 0, 0, 0, 0]]; history.length = 0; }
newEvolution(); newApprentice();

const brainWeights = () => brain === "hand" ? HAND : brain === "evolve" ? learnedEvo : brain === "watch" ? learnedApp : null;

function standUp() {
  bike.reset(speed); heading = 0; trail = []; fellAt = null; history.length = 0; followYaw = 0; route.i = 0; route.best = undefined;
}

function rideTick() {
  if (fellAt !== null) return;
  const aim = follow(route, bike);
  if (aim !== null) heading = aim;
  const push = shoveLeft > 0 ? (shoveLeft--, shove) : 0;
  const w = brainWeights(), err = wrap(heading - bike.heading);
  if (w) out = think(w, err, bike.lean, bike.leanRate);
  else out = { err, wantLean: 0, torque: brain === "you" ? (keys.ArrowRight ? 6 : 0) - (keys.ArrowLeft ? 6 : 0) : 0 };
  bike.step(DT, out.torque, 200 * (speed - bike.speed), push);
  record(bike, out);
  if (bike.fallen) fellAt = bike.t;
}
function record(b, o) {
  spin += b.speed * DT;
  history.push([b.lean, o.wantLean, o.torque]);
  if (history.length > 500) history.shift();
  if (mode !== "ride" || Math.round(b.t / DT) % 4 === 0) trail.push([b.x, b.y]);
  if (trail.length > 1500) trail.shift();
}

// ---------- courses ----------
const setRoute = points => { route = { points, i: 0 }; };
function course(name) {
  standUp();
  let pts = [];
  if (name === "eight") for (let k = 0; k < 6; k++) for (let i = 1; i <= 16; i++) {
    const a = i / 16 * 2 * Math.PI; pts.push([50 * Math.sin(a), 25 * Math.sin(2 * a)]);
  }
  if (name === "slalom") for (let i = 1; i <= 24; i++) pts.push([14 * i, i % 2 ? 5 : -5]);
  if (name === "write") {
    // strokes on a small grid, x to the right and y up, then scaled to metres
    const path = [[0,4],[1,5],[2.5,5],[3.3,4],[3,3],[1.5,1.5],[0,0],[1.7,0],[3.5,0],[5,0],[5,1.7],[5,3.4],[5,5],[6,3.8],[7,2.5],[8,1.2],[9,0],[9,1.7],[9,3.4],[9,5]];
    const k = 11;
    pts = path.map(([x, y]) => [(y) * k + 12, -x * k]); // heading east = "up" on the letters
  }
  // a faster bike turns wider, so it gets a bigger course
  const size = Math.max(0.7, turnRadius(speed) / turnRadius(4.5));
  setRoute(pts.map(([x, y]) => [x * size, y * size]));
}

// ---------- drawing helpers ----------
function fit(canvas) {
  const r = canvas.getBoundingClientRect(), d = window.devicePixelRatio || 1;
  const W = Math.round(r.width * d), H = Math.round(r.height * d);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const g = canvas.getContext("2d");
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, r.width, r.height);
  return [g, r.width, r.height];
}
function line(g, pts, color, width = 1, dash = []) {
  g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.lineCap = "round";
  g.beginPath(); let pen = false;
  for (const p of pts) { if (!p) { pen = false; continue; } pen ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); pen = true; }
  g.stroke(); g.setLineDash([]);
}
function dotAt(g, p, r, color) { g.fillStyle = color; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); }
function text(g, s, x, y, color = C.dim, size = 11, align = "left") {
  g.fillStyle = color; g.font = `${size}px ${MONO}`; g.textAlign = align; g.textBaseline = "middle"; g.fillText(s, x, y);
}
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

// ---------- 3-D camera ----------
let cam = null;
function makeCamera(W, H, bike) {
  followYaw += wrap(bike.heading - followYaw) * 0.04;
  const yaw = followYaw + camYaw, pitch = 0.28, dist = W < 500 ? 6 : 5;
  const f = [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch)];
  const right = [Math.sin(yaw), -Math.cos(yaw), 0];
  const up = [Math.cos(yaw) * Math.sin(pitch), Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch)];
  const eye = add([bike.x + 0.5 * Math.cos(bike.heading), bike.y + 0.5 * Math.sin(bike.heading), 0.6], f, -dist);
  return { f, right, up, eye, focal: H * 1.25, W, H };
}
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function toCam(p) { const d = add(p, cam.eye, -1); return [dot3(d, cam.right), dot3(d, cam.up), dot3(d, cam.f)]; }
const screen = c => [cam.W / 2 + cam.focal * c[0] / c[2], cam.H / 2 - cam.focal * c[1] / c[2]];
function seg3(g, a, b, color, width, dash) { // clipped at the near plane
  let p = toCam(a), q = toCam(b); const near = 0.3;
  if (p[2] < near && q[2] < near) return;
  if (p[2] < near) p = p.map((v, i) => v + (q[i] - v) * (near - p[2]) / (q[2] - p[2]));
  if (q[2] < near) q = q.map((v, i) => v + (p[i] - v) * (near - q[2]) / (p[2] - q[2]));
  line(g, [screen(p), screen(q)], color, width, dash);
}
const poly3 = (g, pts, color, width, dash) => { for (let i = 1; i < pts.length; i++) seg3(g, pts[i - 1], pts[i], color, width, dash); };

function drawBike(g, b) {
  const P = b.P, o = pose(P, b.heading, b.lean, b.mu, b.steer), G = geometry(P, o);
  const O = [b.x, b.y, 0], W = v => add(O, v);
  const onFrame = (x, z) => W(add(add(G.hubR, o.B[0], x), o.B[2], z - P.rR));
  const onFork = (x, z, y = 0) => W(add(add(add(G.axis, o.H[0], x - P.w - P.trail), o.H[2], z), o.H[1], y));
  const scale = p => cam.focal / Math.max(0.5, toCam(p)[2]);
  const wheel = (hub, ex, ez, r) => {
    const c = W(hub), at = a => add(add(c, ex, r * Math.cos(a)), ez, r * Math.sin(a));
    const rim = []; for (let i = 0; i <= 40; i++) rim.push(at(i / 40 * 2 * Math.PI));
    for (let i = 0; i < 8; i++) seg3(g, c, at(-spin / r + i * Math.PI / 4), "#4b5a70", 1);
    poly3(g, rim, C.ink, Math.max(2, 0.035 * scale(c)));
  };
  // shadow on the ground
  poly3(g, [[b.x, b.y, 0], [b.x + P.w * Math.cos(b.heading), b.y + P.w * Math.sin(b.heading), 0]], "#000a", 7);
  wheel(G.hubR, o.B[0], o.B[2], P.rR);
  wheel(G.hubF, o.H[0], o.H[2], P.rF);
  const tube = (a, c, col = C.cyan, w = 0.04) => seg3(g, a, c, col, Math.max(2, w * scale(a)));
  const axisX = z => P.w + P.trail - z * Math.tan(P.caster); // x of the steering axis at height z
  const hub = W(G.hubR), bb = onFrame(0.43, 0.3), seat = onFrame(0.27, 0.86);
  const headLo = onFrame(axisX(0.66), 0.66), headHi = onFrame(axisX(0.88), 0.88);
  for (const [a, c] of [[hub, bb], [hub, seat], [bb, seat], [bb, headLo], [seat, headHi], [headLo, headHi]]) tube(a, c);
  tube(headLo, W(G.hubF), C.accent); tube(headHi, onFork(axisX(0.98), 0.98), C.accent);
  tube(onFork(axisX(0.98), 0.98, -0.28), onFork(axisX(0.98), 0.98, 0.28), C.accent, 0.05);
  // the rider: a passive dummy fixed to the frame
  const hip = seat, chest = onFrame(0.52, 1.28), head = onFrame(0.62, 1.52);
  tube(hip, chest, "#6b7b93", 0.14); tube(chest, onFork(axisX(0.98), 0.98), "#6b7b93", 0.06); tube(hip, bb, "#6b7b93", 0.08);
  dotAt(g, screen(toCam(head)), 0.11 * scale(head), "#8fa0b8");
}

function drawChase(g, W, H, b) {
  cam = makeCamera(W, H, b);
  const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, "#0b1220"); sky.addColorStop(1, "#070a11");
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  const step = 2, R = 30, cx = Math.round(b.x / step) * step, cy = Math.round(b.y / step) * step;
  for (let i = -R; i <= R; i += step) {
    seg3(g, [cx + i, cy - R, 0], [cx + i, cy + R, 0], C.grid, 1);
    seg3(g, [cx - R, cy + i, 0], [cx + R, cy + i, 0], C.grid, 1);
  }
  poly3(g, trail.slice(-250).map(p => [p[0], p[1], 0]).concat([[b.x, b.y, 0]]), C.violet, 2);
  if (mode === "ride") {
    for (let i = route.i; i < Math.min(route.points.length, route.i + 12); i++) {
      const [x, y] = route.points[i], wp = route.i, c = i === wp ? C.accent : "#7a5f32";
      seg3(g, [x, y, 0], [x, y, i === wp ? 1.6 : 0.5], c, 3);
    }
    // wanted direction
    const a = [b.x, b.y, 0.02], tip = [b.x + 4 * Math.cos(heading), b.y + 4 * Math.sin(heading), 0.02];
    seg3(g, a, tip, C.accent, 2, [6, 6]);
  }
  drawBike(g, b);
}

// ---------- top-down map ----------
let mapT = null; // screen <-> world for the big map
function mapTransform(W, H, pts) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const s = Math.min((W - 40) / Math.max(x1 - x0, 40), (H - 50) / Math.max(y1 - y0, 25));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return { s, to: ([x, y]) => [W / 2 + (x - cx) * s, H / 2 - (y - cy) * s], from: (u, v) => [cx + (u - W / 2) / s, cy - (v - H / 2) / s] };
}
function drawMap(g, W, H) {
  if (!drawing) mapT = mapTransform(W, H, [[-10, -20], [50, 20], [bike.x, bike.y], ...route.points, ...trail]);
  const T = mapT;
  line(g, route.points.map(T.to), "#7a5f3288", 1, [3, 4]);
  route.points.forEach((p, i) => dotAt(g, T.to(p), i === route.i ? 4 : 2, i >= route.i ? C.accent : C.faint));
  line(g, trail.map(T.to), C.violet, 2);
  const p = T.to([bike.x, bike.y]), h = bike.heading;
  line(g, [p, [p[0] + 14 * Math.cos(h), p[1] - 14 * Math.sin(h)]], C.cyan, 4);
}

function drawEvolution(g, W, H) {
  const all = evo.riders.flatMap(r => r.path);
  const last = evo.last || [];
  const T = mapTransform(W, H, [[0, -20], [40, 20], ...all, ...last.flatMap(r => r.path)]);
  for (const r of last) line(g, r.path.map(T.to), "#8695a81c", 1);
  evo.riders.forEach((r, i) => {
    if (i === 0) return;
    line(g, r.path.map(T.to), r.alive ? "#3fd6c655" : "#ff5d6c55", 1);
    dotAt(g, T.to(r.path[r.path.length - 1]), 2, r.alive ? C.cyan : C.bad);
  });
  const best = evo.riders[0];
  line(g, best.path.map(T.to), C.accent, 2.5);
  dotAt(g, T.to([best.bike.x, best.bike.y]), 4, C.accent);
  // the direction being asked for right now
  const want = evo.wanted(evo.step_ * DT), u = [W - 56, 68];
  dotAt(g, u, 34, "#0c111bdd");
  line(g, [u, [u[0] + 30 * Math.cos(want), u[1] - 30 * Math.sin(want)]], C.accent, 2, [5, 4]);
  text(g, "asked", u[0], u[1] + 46, C.faint, 10, "center");
}

// ---------- the network diagram ----------
function drawNet() {
  const cv = $("net"), [g, W, H] = fit(cv);
  let w, sig, title;
  if (mode === "evolve") {
    const r = evo.riders[0]; w = r.w; title = "current best guess";
    sig = think(w, wrap(evo.wanted(evo.step_ * DT) - r.bike.heading), r.bike.lean, r.bike.leanRate);
    sig.lean = r.bike.lean; sig.rate = r.bike.leanRate;
  } else if (mode === "watch") {
    w = app.w; title = "student";
    const l = app.last;
    sig = l ? { err: l.inputs[0], wantLean: l.guess.wantLean, torque: l.guess.torque, lean: l.inputs[2], rate: l.inputs[3] } : { err: 0, wantLean: 0, torque: 0, lean: 0, rate: 0 };
  } else {
    w = brainWeights(); title = w ? "steering now" : "network switched off";
    sig = { ...out, lean: bike.lean, rate: bike.leanRate };
  }
  const deg = v => (v * 180 / Math.PI).toFixed(1) + "°";
  const small = W < 560, xi = small ? 84 : 120, x1 = W * 0.38, x2 = W * 0.68, R = small ? 22 : 30;
  const N1 = [x1, H * 0.3], N2 = [x2, H * 0.52];
  const inputs = [
    { name: "heading error", val: deg(sig.err), at: [xi, H * 0.3], to: N1, w: w && w[0], lab: "w1", mag: sig.err / 1 },
    { name: "lean", val: deg(sig.lean), at: [xi, H * 0.62], to: N2, w: w && w[2], lab: "w3", mag: sig.lean / 0.15 },
    { name: "lean rate", val: deg(sig.rate) + "/s", at: [xi, H * 0.86], to: N2, w: w && w[3], lab: "w4", mag: sig.rate / 0.3 },
  ];
  const synapse = (a, b, weight, activity, label, scale, t) => {
    const col = weight >= 0 ? C.cyan : C.bad;
    line(g, [a, b], weight ? col : C.faint, 1 + Math.min(Math.abs(weight || 0) / scale, 1) * 6);
    // a pulse travels along the wire when the input is active
    const a2 = Math.min(Math.abs(activity), 1);
    if (a2 > 0.03 && weight) {
      const k = (performance.now() / 900) % 1;
      dotAt(g, [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], 2 + 3 * a2, C.ink);
    }
    const m = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const s = `${label} ${(weight || 0).toFixed(weight && Math.abs(weight) < 5 ? 2 : 1)}`;
    g.font = `11px ${MONO}`;
    g.fillStyle = "#0c111b"; g.fillRect(m[0] - g.measureText(s).width / 2 - 3, m[1] - 8, g.measureText(s).width + 6, 16);
    text(g, s, m[0], m[1], col, 11, "center");
  };
  for (const n of inputs) synapse(n.at, n.to, n.w, n.mag, n.lab, n.lab === "w1" ? 1 : 30, 0.45);
  synapse(N1, N2, w && w[1], sig.wantLean / LEAN_MAX, "w2", 30, 0.5);
  line(g, [N2, [W - (small ? 50 : 90), N2[1]]], C.violet, 2 + Math.min(Math.abs(sig.torque) / 10, 1) * 5);
  for (const n of inputs) {
    dotAt(g, n.at, 4, C.dim);
    text(g, n.name, n.at[0] - 8, n.at[1] - 8, C.dim, small ? 9.5 : 11, "right");
    text(g, n.val, n.at[0] - 8, n.at[1] + 8, C.ink, small ? 10 : 12, "right");
  }
  for (const [p, name, level, col] of [[N1, "1", sig.wantLean / LEAN_MAX, C.accent], [N2, "2", sig.torque / 15, C.violet]]) {
    const a = Math.min(Math.abs(level), 1);
    dotAt(g, p, R, "#111826"); dotAt(g, p, R * a, col + "88");
    g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.arc(p[0], p[1], R, 0, 7); g.stroke();
    text(g, name, p[0], p[1], C.ink, 16, "center");
  }
  text(g, "wants lean " + deg(sig.wantLean), N1[0], N1[1] - R - 12, C.accent, 11, "center");
  const side = sig.torque > 0.05 ? "right" : sig.torque < -0.05 ? "left" : "";
  text(g, "push bars", W - 8, N2[1] - 26, C.dim, small ? 9.5 : 11, "right");
  text(g, `${Math.abs(sig.torque).toFixed(1)} N·m`, W - 8, N2[1] + 18, C.violet, small ? 10 : 12, "right");
  text(g, side, W - 8, N2[1] + 34, C.violet, small ? 10 : 12, "right");
  text(g, title.toUpperCase(), W - 10, 14, C.faint, 10, "right");
  if (mode === "watch" && app.last) {
    text(g, `error ${deg(app.last.e1)}`, N1[0], N1[1] + R + 12, C.faint, 10, "center");
    text(g, `error ${app.last.e2.toFixed(1)} N·m`, N2[0], N2[1] + R + 12, C.faint, 10, "center");
  }
}

// ---------- charts ----------
function series(g, data, x, y, color, width, dash) { line(g, data.map((v, i) => [x(i), y(v)]), color, width, dash); }
function legend(g, items) {
  let x = 12;
  for (const [name, col] of items) { g.fillStyle = col; g.fillRect(x, 12, 12, 3); text(g, name, x + 17, 14, C.dim, 10.5); x += 30 + name.length * 6.5; }
}
function drawChart() {
  const [g, W, H] = fit($("chart"));
  if (mode === "ride") {
    const m = Math.max(0.15, ...history.map(h => Math.max(Math.abs(h[0]), Math.abs(h[1]))));
    const x = i => 8 + i / 500 * (W - 16), y = v => H / 2 + 8 - v / m * (H / 2 - 24);
    line(g, [[8, y(0)], [W - 8, y(0)]], C.grid);
    series(g, history.map(h => h[1]), x, y, C.accent, 1.5, [5, 4]);
    series(g, history.map(h => h[0]), x, y, C.cyan, 2);
    legend(g, [["lean", C.cyan], ["lean neuron 1 wants", C.accent]]);
    text(g, `±${(m * 57.3).toFixed(0)}°  ·  last 10 s  ·  left is up`, W - 10, H - 10, C.faint, 10, "right");
  } else if (mode === "evolve") {
    const h = evo.history, n = Math.max(20, h.length);
    const x = i => 30 + i / (n - 1) * (W - 40), y = v => H - 16 - Math.max(0, v) * (H - 46);
    for (const v of [0, 0.5, 1]) { line(g, [[30, y(v)], [W - 10, y(v)]], C.grid); text(g, v.toString(), 24, y(v), C.faint, 10, "right"); }
    series(g, h.map(e => e.median), x, y, C.faint, 1.5);
    series(g, h.map(e => e.best), x, y, C.accent, 2);
    series(g, h.map(e => 1 - e.fell / evo.size), x, y, C.good, 1.5, [3, 3]);
    legend(g, [["best score", C.accent], ["median", C.faint], ["share still upright", C.good]]);
  } else {
    // the four weights closing in on the teacher's
    const n = appHist.length, x = i => 36 + i / Math.max(1, n - 1) * (W - 46);
    const y = v => H / 2 + 8 - v / 1.3 * (H / 2 - 22);
    line(g, [[36, y(0)], [W - 10, y(0)]], C.grid);
    const cols = [C.accent, C.cyan, C.bad, C.violet];
    for (const v of [1, -1]) line(g, [[36, y(v)], [W - 10, y(v)]], C.faint, 1, [2, 5]);
    text(g, "+", 32, y(1), C.faint, 9, "right"); text(g, "−", 32, y(-1), C.faint, 11, "right");
    cols.forEach((c, k) => series(g, appHist.map(a => a[k + 1] / Math.abs(HAND[k])), x, y, c, 2, k % 2 ? [] : [7, 5]));
    legend(g, [["w1", cols[0]], ["w2", cols[1]], ["w3", cols[2]], ["w4", cols[3]]]);
    text(g, "weights as a fraction of the teacher's size", W - 10, H - 10, C.faint, 10, "right");
  }
}

// ---------- main loop ----------
let last = performance.now(), acc = 0;
function frame(now) {
  acc = Math.min(acc + (now - last) / 1000, 0.1); last = now;
  const steps = Math.floor(acc / DT); acc -= steps * DT;
  if (mode === "ride") for (let i = 0; i < steps; i++) rideTick();
  if (mode === "evolve" && evoRun) {
    const t0 = performance.now();
    // normal speed is three times real time; fast forward fills the frame
    for (let i = 0; evoFast ? performance.now() - t0 < 40 : i < steps * 3; i++) if (evo.tick()) evolved();
  }
  if (mode === "watch" && appRun) {
    const t0 = performance.now();
    for (let i = 0; appFast ? performance.now() - t0 < 25 : i < steps; i++) {
      app.tick(); record(app.bike, app.last.teach);
      if (app.n % 10 === 0) { appHist.push([app.t, ...app.w]); if (appHist.length > 600) appHist = appHist.filter((_, j) => j % 2 === 0); }
    }
    if (app.t > 3) { learnedApp = app.w.slice(); enable("watch"); $("apUse").disabled = false; }
    $("apT").textContent = app.t.toFixed(0) + " s";
    $("apE").textContent = Math.abs(app.last.e2).toFixed(2) + " N·m";
  }
  render();
  requestAnimationFrame(frame);
}
function evolved() {
  const h = evo.history[evo.history.length - 1];
  $("evGen").textContent = evo.gen; $("evRides").textContent = evo.rides; $("evCrash").textContent = evo.crashes;
  $("evBest").textContent = h.best.toFixed(2);
  learnedEvo = weights(evo.mean); enable("evolve"); $("evUse").disabled = false;
}
const enable = v => { $("brain").querySelector(`[value=${v}]`).disabled = false; };

function render() {
  const [g, W, H] = fit($("stage"));
  let status = "", hint = "";
  if (mode === "ride") {
    if (mapView) drawMap(g, W, H); else drawChase(g, W, H, bike);
    status = fellAt !== null ? `fell after ${fellAt.toFixed(1)} s` : `riding · ${bike.t.toFixed(0)} s · lean ${(bike.lean * 57.3).toFixed(1)}°`;
    hint = mapView ? "click for a goal · drag to draw a route" : "click ground: goal · drag: turn camera · ← → change direction";
    if (brain === "you" && !mapView) hint = "you steer: ← → push the handlebars";
  } else if (mode === "evolve") {
    drawEvolution(g, W, H);
    status = `generation ${evo.gen + 1} · ${evo.riders.filter(r => r.alive).length}/${evo.size} still up · ${(evo.step_ * DT).toFixed(0)} s`;
    hint = "orange: current best guess · blue: variations · red: crashed";
  } else {
    drawChase(g, W, H, app.bike);
    status = appRun ? "teacher riding, student watching" : "press start";
  }
  $("status").textContent = status; $("hint").textContent = hint;
  drawNet(); drawChart();
}

// ---------- controls ----------
function setMode(m) {
  mode = m; history.length = 0; trail = [];
  for (const b of $("tabs").children) b.classList.toggle("on", b.dataset.m === m);
  for (const el of document.querySelectorAll(".mode")) el.classList.toggle("on", el.id === "m-" + m);
  if (m === "ride") standUp();
}
$("tabs").onclick = e => { if (e.target.dataset.m) setMode(e.target.dataset.m); };
$("brain").onchange = e => { brain = e.target.value; if (brain === "you") setRoute([]); standUp(); e.target.blur(); };
$("speed").oninput = e => { speed = +e.target.value; $("speedV").textContent = speed.toFixed(1) + " m/s"; };
$("speed").oninput({ target: $("speed") });
for (const b of document.querySelectorAll("[data-course]")) b.onclick = () => course(b.dataset.course);
$("reset").onclick = standUp;
const push = f => { shove = f; shoveLeft = 10; };
$("shoveL").onclick = () => push(250);
$("shoveR").onclick = () => push(-250);
$("view").onclick = () => { mapView = !mapView; $("view").textContent = mapView ? "Chase view" : "Map view"; };

const toggle = (btn, on) => { btn.textContent = "Fast forward: " + (on ? "on" : "off"); };
$("evGo").onclick = () => { evoRun = !evoRun; $("evGo").textContent = evoRun ? "Pause" : "Resume learning"; };
$("evFast").onclick = () => toggle($("evFast"), evoFast = !evoFast);
$("evNew").onclick = () => {
  newEvolution(); for (const id of ["evGen", "evRides", "evCrash"]) $(id).textContent = "0"; $("evBest").textContent = "–";
  evoRun = false; $("evGo").textContent = "Start learning";
};
$("evUse").onclick = () => { brain = $("brain").value = "evolve"; setMode("ride"); course("eight"); };
$("apGo").onclick = () => { appRun = !appRun; $("apGo").textContent = appRun ? "Pause" : "Resume learning"; };
$("apFast").onclick = () => toggle($("apFast"), appFast = !appFast);
$("apNew").onclick = () => { newApprentice(); appRun = false; $("apGo").textContent = "Start learning"; $("apT").textContent = "0 s"; $("apE").textContent = "–"; };
$("apUse").onclick = () => { brain = $("brain").value = "watch"; setMode("ride"); course("eight"); };

addEventListener("keydown", e => {
  if (mode !== "ride" || !/^Arrow(Left|Right)$/.test(e.key) || e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  e.preventDefault(); keys[e.key] = true;
  if (brain !== "you") { setRoute([]); heading = wrap(heading + (e.key === "ArrowLeft" ? 0.25 : -0.25)); }
});
addEventListener("keyup", e => { keys[e.key] = false; });

const stage = $("stage");
let down = null, drawing = false;
const at = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
stage.onpointerdown = e => { if (mode === "ride") { down = { p: at(e), yaw: camYaw, moved: false }; stage.setPointerCapture(e.pointerId); } };
stage.onpointermove = e => {
  if (!down) return;
  const p = at(e), dist = Math.hypot(p[0] - down.p[0], p[1] - down.p[1]);
  if (dist < 6 && !down.moved) return;
  if (!mapView) { down.moved = true; camYaw = down.yaw + (p[0] - down.p[0]) * 0.008; return; }
  const w = mapT.from(p[0], p[1]);
  if (!down.moved) { down.moved = drawing = true; setRoute([mapT.from(down.p[0], down.p[1])]); }
  const q = route.points[route.points.length - 1];
  if (Math.hypot(w[0] - q[0], w[1] - q[1]) > 5) route.points.push(w);
};
stage.onpointercancel = () => { down = null; drawing = false; };
stage.onpointerup = e => {
  if (!down) return;
  if (!down.moved) {
    const [u, v] = at(e);
    if (mapView) setRoute([mapT.from(u, v)]);
    else {
      // cast a ray from the camera to the ground
      const a = (u - cam.W / 2) / cam.focal, b = (cam.H / 2 - v) / cam.focal;
      const ray = add(add(cam.f, cam.right, a), cam.up, b);
      if (ray[2] < -0.02) { const t = -cam.eye[2] / ray[2]; setRoute([[cam.eye[0] + ray[0] * t, cam.eye[1] + ray[1] * t]]); }
    }
  }
  down = null; drawing = false;
};

course("eight");
requestAnimationFrame(frame);
})();
