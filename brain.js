// The paper's two-neuron controller, plus two ways for the neurons to learn their weights.
// (The paper sets the weights by hand. The learning here is an addition.)
(function (root) {
"use strict";
const Bike = typeof module !== "undefined" ? require("./bike.js") : root.Bike;

const DT = 0.02;          // control and physics step, s
const LEAN_MAX = 0.25;    // neuron 1 saturates here, rad
const TORQUE_MAX = 40;    // neuron 2 saturates here, N·m
const HAND = [0.8, 30, -30, -20]; // weights set by hand: [c1, c2, -c2, -c3]
const weights = c => [c[0], c[1], -c[1], -c[2]]; // the paper's 3 constants as 4 synapses
const clamp = (v, m) => Math.max(-m, Math.min(m, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// w = [w1 (heading error), w2 (wanted lean), w3 (lean), w4 (lean rate)]
function think(w, err, lean, rate) {
  const wantLean = LEAN_MAX * Math.tanh(w[0] * err / LEAN_MAX);          // neuron 1
  const torque = clamp(w[1] * wantLean + w[2] * lean + w[3] * rate, TORQUE_MAX); // neuron 2
  return { err, wantLean, torque };
}

// Waypoint following. The tightest turn has radius about v^2 / (g * LEAN_MAX), so a
// waypoint counts as reached within a distance that grows with speed, and one that
// has been overshot (closest approach passed) is given up on.
const turnRadius = v => v * v / (9.81 * LEAN_MAX);
function follow(route, bike) {
  const p = route.points[route.i];
  if (!p) return null;
  const d = Math.hypot(p[0] - bike.x, p[1] - bike.y), R = turnRadius(bike.speed);
  route.best = Math.min(route.best ?? d, d);
  const reach = Math.max(2.5, 0.45 * R), overshot = route.best < 2 * R && d > route.best + 0.5 * R;
  if (d < reach || overshot) { route.i++; route.best = undefined; }
  return Math.atan2(p[1] - bike.y, p[0] - bike.x);
}

// Pedalling is a plain cruise control, not part of the network.
function drive(bike, w, wantHeading, speed, shove = 0, jiggle = 0) {
  const out = think(w, wrap(wantHeading - bike.heading), bike.lean, bike.leanRate);
  bike.step(DT, out.torque + jiggle, 200 * (speed - bike.speed), shove);
  return out;
}

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = r => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

// ---------- 1. Learning by trial and error (cross-entropy method) ----------
// Learns the paper's three constants [c1, c2, c3]. Each generation, many bikes with slightly different weights ride the same
// course. The best few decide where the next generation's weights are drawn from.
const RIDE = 18; // seconds per practice ride
class Evolution {
  constructor(params, speed, seed = 1, size = 32) {
    this.P = params; this.speed = speed; this.size = size; this.r = rng(seed);
    this.mean = [0, 0, 0];
    this.std = [0.5, 30, 20];
    this.gen = 0; this.rides = 0; this.crashes = 0; this.history = [];
    this.start();
  }
  start() {
    const r = this.r;
    this.kick = (r() < 0.5 ? -1 : 1) * 0.08;               // initial lean
    const side = r() < 0.5 ? -1 : 1;
    this.turns = [side * (0.7 + 0.7 * r()), -side * (1.2 + 1.4 * r()), side * (0.3 + 0.5 * r())]; // headings asked for
    this.riders = [];
    for (let i = 0; i < this.size; i++) {
      // rider 0 rides the current best guess
      const c = this.mean.map((m, j) => m + (i ? this.std[j] * gauss(r) : 0));
      const w = weights(c);
      this.riders.push({ c, w, bike: new Bike.Bicycle(this.P, this.speed).reset(this.speed, 0, this.kick), score: 0, alive: true, path: [[0, 0]] });
    }
    this.step_ = 0;
  }
  wanted(t) { return t < 2 ? 0 : t < 6 ? this.turns[0] : t < 12 ? this.turns[1] : this.turns[2]; }
  // advance every rider by one time step; returns true when a generation ends
  tick() {
    const n = Math.round(RIDE / DT), want = this.wanted(this.step_ * DT);
    for (const p of this.riders) {
      if (!p.alive) continue;
      drive(p.bike, p.w, want, this.speed);
      if (p.bike.fallen) { p.alive = false; continue; }
      const err = Math.min(Math.abs(wrap(want - p.bike.heading)), 1.5) / 1.5;
      p.score += (1 - 0.8 * err - 0.1 * Math.min(Math.abs(p.bike.leanRate), 1)) / n;
      if (this.step_ % 5 === 0) p.path.push([p.bike.x, p.bike.y]);
    }
    this.step_++;
    if (this.step_ < n && this.riders.some(p => p.alive)) return false;
    this.learn();
    return true;
  }
  learn() {
    const rank = [...this.riders].sort((a, b) => b.score - a.score), elite = rank.slice(0, Math.ceil(this.size / 5));
    for (let j = 0; j < 3; j++) {
      const m = elite.reduce((a, p) => a + p.c[j], 0) / elite.length;
      const v = elite.reduce((a, p) => a + (p.c[j] - m) ** 2, 0) / elite.length;
      this.mean[j] = m;
      this.std[j] = Math.sqrt(v) + [0.08, 3, 1.5][j]; // keep a little curiosity
    }
    const fell = this.riders.filter(p => !p.alive).length;
    this.gen++; this.rides += this.size; this.crashes += fell;
    this.history.push({ gen: this.gen, best: rank[0].score, median: rank[this.size >> 1].score, fell, c: this.mean.slice() });
    this.last = this.riders;
    this.start();
  }
}

// ---------- 2. Learning by watching (delta rule) ----------
// A teacher rides. Each neuron guesses what the teacher will do, and nudges each
// weight in proportion to (its error) x (the input on that synapse).
const SCALE = [0.1, 0.1, 0.2], OUT = 10; // typical sizes of neuron 2's inputs and output
class Apprentice {
  constructor(params, speed, seed = 2, rate = 0.05) {
    this.speed = speed; this.r = rng(seed); this.rate = rate;
    this.teacher = HAND.slice();
    this.w = [0, 0, 0, 0];
    this.bike = new Bike.Bicycle(params, speed).reset(speed);
    this.P = params; this.t = 0; this.want = 0; this.next = 0; this.jiggle = 0; this.n = 0;
  }
  tick() {
    const r = this.r;
    if (this.t >= this.next) { this.want = wrap(this.bike.heading + (r() - 0.5) * 3); this.next = this.t + 2 + 3 * r(); }
    this.jiggle = 0.9 * this.jiggle + 2 * gauss(r); // random bumps, so the neuron sees varied situations
    const lean = this.bike.lean, rate = this.bike.leanRate;
    const t = drive(this.bike, this.teacher, this.want, this.speed, 0, this.jiggle);
    const s = think(this.w, t.err, lean, rate);
    // neuron 1: learn the teacher's wanted lean from the heading error
    const e1 = t.wantLean - s.wantLean, slope = 1 - (s.wantLean / LEAN_MAX) ** 2;
    this.w[0] += this.rate * e1 * slope * t.err / (0.1 + t.err * t.err);
    // neuron 2: learn the teacher's torque from the teacher's wanted lean, lean and lean rate
    const x = [t.wantLean / SCALE[0], lean / SCALE[1], rate / SCALE[2]];
    const y = x.reduce((a, v, i) => a + v * this.w[i + 1] * SCALE[i] / OUT, 0);
    const e2 = t.torque / OUT - y, norm = 0.5 + x.reduce((a, v) => a + v * v, 0);
    for (let i = 0; i < 3; i++) this.w[i + 1] += this.rate * e2 * x[i] / norm * OUT / SCALE[i];
    this.t += DT; this.n++;
    this.last = { inputs: [t.err, t.wantLean, lean, rate], e1, e2: e2 * OUT, teach: t, guess: { wantLean: s.wantLean, torque: y * OUT } };
    if (this.bike.fallen) { this.bike.reset(this.speed); this.next = this.t; }
  }
}

const api = { DT, LEAN_MAX, TORQUE_MAX, HAND, RIDE, weights, turnRadius, follow, think, drive, wrap, rng, Evolution, Apprentice };
if (typeof module !== "undefined") module.exports = api; else root.Brain = api;
})(typeof self !== "undefined" ? self : this);
