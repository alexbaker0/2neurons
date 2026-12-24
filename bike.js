// Nonlinear four-body bicycle (rear wheel, rear frame, front fork, front wheel)
// with knife-edge wheels that roll without slipping. Kane's method.
//
// Axes: x forward, y left, z up. Signs are chosen so the paper's equations hold
// as written: heading psi is anticlockwise +, lean gamma is LEFT +, steer alpha
// and steering torque are CLOCKWISE (rightwards) +.
(function (root) {
"use strict";
const G = 9.81;

// Meijaard, Papadopoulos, Ruina & Schwab (2007) benchmark, rider rigid on the frame.
// Inertias are [Ixx, Iyy, Izz, Ixz] in the upright design position.
const BENCHMARK = {
  w: 1.02, trail: 0.08, caster: Math.PI / 10,
  rR: 0.30, rF: 0.35,
  rearWheel:  { m: 2,  I: [0.0603, 0.12, 0.0603, 0] },
  frame:      { m: 85, x: 0.3, z: 0.9, I: [9.2, 11, 2.8, -2.4] },
  fork:       { m: 4,  x: 0.9, z: 0.7, I: [0.05892, 0.06, 0.00708, 0.00756] },
  frontWheel: { m: 3,  I: [0.1405, 0.28, 0.1405, 0] },
};

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function solve3(A, b) { // A as three column vectors
  const c12 = cross(A[1], A[2]), c20 = cross(A[2], A[0]), c01 = cross(A[0], A[1]);
  const d = dot(A[0], c12);
  return [dot(b, c12) / d, dot(b, c20) / d, dot(b, c01) / d];
}

// Orientation of every body for a given pose.
function pose(P, psi, gam, mu, alpha) {
  const cy = Math.cos(psi), sy = Math.sin(psi), cg = Math.cos(gam), sg = Math.sin(gam);
  const ex = [cy, sy, 0];                       // heading
  const ep = [-sy * cg, cy * cg, -sg];          // rear wheel axle (to the left)
  const up = [-sy * sg, cy * sg, cg];           // "up" inside the rear wheel plane
  const cm = Math.cos(mu), sm = Math.sin(mu);   // frame pitch (front wheel stays on the ground)
  const bx = add(mul(ex, cm), mul(up, -sm)), bz = add(mul(ex, sm), mul(up, cm));
  const B = [bx, ep, bz];                       // rear frame basis
  const sl = Math.sin(P.caster), cl = Math.cos(P.caster);
  const es = add(mul(bx, -sl), mul(bz, cl));    // steering axis, pointing up
  const ca = Math.cos(alpha), sa = Math.sin(alpha);
  const rot = v => add(add(mul(v, ca), mul(cross(es, v), -sa)), mul(es, dot(es, v) * (1 - ca)));
  const H = [rot(bx), rot(ep), rot(bz)];        // fork basis
  return { ex, ep, up, B, H, es };
}

const inBasis = (R, x, y, z) => add(add(mul(R[0], x), mul(R[1], y)), mul(R[2], z));

// Positions (relative to the rear contact point) of hubs, centres of mass, front contact.
function geometry(P, o) {
  const hubR = mul(o.up, P.rR);
  const axis = add(hubR, inBasis(o.B, P.w + P.trail, 0, -P.rR)); // where the steering axis meets the ground
  const fromAxis = (x, z) => add(axis, inBasis(o.H, x - P.w - P.trail, 0, z));
  const hubF = fromAxis(P.w, P.rF);
  const n = o.H[1];                               // front axle
  let d = sub(mul(n, n[2]), [0, 0, 1]);           // downhill direction in the front wheel plane
  d = mul(d, 1 / Math.sqrt(dot(d, d)));
  return {
    hubR, axis, hubF, n,
    comB: add(hubR, inBasis(o.B, P.frame.x, 0, P.frame.z - P.rR)),
    comH: fromAxis(P.fork.x, P.fork.z),
    contactF: add(hubF, mul(d, P.rF)),
  };
}

// Frame pitch that puts the front wheel exactly on the ground (Newton's method).
function solvePitch(P, gam, alpha, mu) {
  for (let i = 0; i < 20; i++) {
    const f = geometry(P, pose(P, 0, gam, mu, alpha)).contactF[2];
    if (Math.abs(f) < 1e-10) break;
    const f2 = geometry(P, pose(P, 0, gam, mu + 1e-6, alpha)).contactF[2];
    mu -= f * 1e-6 / (f2 - f);
  }
  return mu;
}

// Velocity of every body for unit speeds u = (lean rate, steer rate, forward speed).
// Returns [bodies for u1, u2, u3] plus the dependent rates (yaw, pitch, front spin).
function velocities(P, psi, gam, mu, alpha) {
  const o = pose(P, psi, gam, mu, alpha), g = geometry(P, o);
  const arm = sub(g.contactF, g.hubF);
  // velocity of everything given all six rates
  const kin = (gd, ad, v, yd, md, sf) => {
    const wl = [-gd * o.ex[0], -gd * o.ex[1], yd];              // rear wheel plane
    const wB = add(wl, mul(o.ep, md));
    const wH = sub(wB, mul(o.es, ad));
    const vR = add(mul(o.ex, v), cross(wl, g.hubR));
    const vB = add(vR, cross(wB, sub(g.comB, g.hubR)));
    const vA = add(vR, cross(wB, sub(g.axis, g.hubR)));
    const vH = add(vA, cross(wH, sub(g.comH, g.axis)));
    const vF = add(vA, cross(wH, sub(g.hubF, g.axis)));
    const wR = add(wl, mul(o.ep, v / P.rR));
    const wF = add(wH, mul(g.n, sf));
    return { v: [vR, vB, vH, vF], w: [wR, wB, wH, wF], contact: add(vF, cross(wF, arm)) };
  };
  // no slip at the front contact fixes yaw rate, pitch rate and front wheel spin
  const A = [kin(0, 0, 0, 1, 0, 0).contact, kin(0, 0, 0, 0, 1, 0).contact, kin(0, 0, 0, 0, 0, 1).contact];
  const J = [], dep = [];
  for (const u of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    const x = solve3(A, mul(kin(u[0], u[1], u[2], 0, 0, 0).contact, -1));
    dep.push(x);
    J.push(kin(u[0], u[1], u[2], x[0], x[1], x[2]));
  }
  return { J, dep, o, g };
}

function bodies(P, o) {
  return [
    { m: P.rearWheel.m,  I: P.rearWheel.I,  R: o.B },  // wheels are axisymmetric
    { m: P.frame.m,      I: P.frame.I,      R: o.B },
    { m: P.fork.m,       I: P.fork.I,       R: o.H },
    { m: P.frontWheel.m, I: P.frontWheel.I, R: o.H },
  ];
}

function inertiaTimes(b, w) {
  const R = b.R, x = dot(R[0], w), y = dot(R[1], w), z = dot(R[2], w), I = b.I;
  return inBasis(R, I[0] * x + I[3] * z, I[1] * y, I[3] * x + I[2] * z);
}

// state: [x, y, psi, gamma, alpha, gamma', alpha', speed]
function derivative(P, s, torque, drive, push, muGuess) {
  const psi = s[2], gam = s[3], alpha = s[4], u = [s[5], s[6], s[7]];
  const mu = solvePitch(P, gam, alpha, muGuess);
  const k = velocities(P, psi, gam, mu, alpha);
  const comb = (J, i, key) => [0, 1, 2].map(c => J[0][key][i][c] * u[0] + J[1][key][i][c] * u[1] + J[2][key][i][c] * u[2]);
  const yawRate = k.dep[0][0] * u[0] + k.dep[1][0] * u[1] + k.dep[2][0] * u[2];
  const pitchRate = k.dep[0][1] * u[0] + k.dep[1][1] * u[1] + k.dep[2][1] * u[2];
  // velocity-dependent accelerations: advance the pose a little with u held fixed
  const h = 1e-6;
  const k2 = velocities(P, psi + h * yawRate, gam + h * u[0], mu + h * pitchRate, alpha + h * u[1]);
  const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const f = [0, torque, drive / P.rR];
  const bs = bodies(P, k.o);
  for (let i = 0; i < 4; i++) {
    const b = bs[i];
    const v = comb(k.J, i, "v"), w = comb(k.J, i, "w");
    const a = mul(sub(comb(k2.J, i, "v"), v), 1 / h);
    const wd = mul(sub(comb(k2.J, i, "w"), w), 1 / h);
    const force = [0, 0, -b.m * G];
    if (i === 1 && push) { force[0] += -Math.sin(psi) * push; force[1] += Math.cos(psi) * push; } // sideways shove, + = leftwards
    const Fr = sub(force, mul(a, b.m));
    const Tr = mul(add(inertiaTimes(b, wd), cross(w, inertiaTimes(b, w))), -1);
    for (let r = 0; r < 3; r++) {
      const Jv = k.J[r].v[i], Jw = k.J[r].w[i];
      f[r] += dot(Jv, Fr) + dot(Jw, Tr);
      const Iw = inertiaTimes(b, Jw);
      for (let c = 0; c < 3; c++) M[r][c] += b.m * dot(Jv, k.J[c].v[i]) + dot(Iw, k.J[c].w[i]);
    }
  }
  const acc = solve3(M, f); // M is symmetric, so rows are columns
  return { d: [u[2] * Math.cos(psi), u[2] * Math.sin(psi), yawRate, u[0], u[1], acc[0], acc[1], acc[2]], mu };
}

class Bicycle {
  constructor(params = BENCHMARK, speed = 4.5) { this.P = params; this.reset(speed); }
  reset(speed = 4.5, psi = 0, gam = 0) {
    this.s = [0, 0, psi, gam, 0, 0, 0, speed];
    this.mu = solvePitch(this.P, gam, 0, 0);
    this.t = 0;
    return this;
  }
  get x() { return this.s[0]; } get y() { return this.s[1]; }
  get heading() { return this.s[2]; } get lean() { return this.s[3]; }
  get steer() { return this.s[4]; } get leanRate() { return this.s[5]; }
  get speed() { return this.s[7]; }
  get fallen() { return !(Math.abs(this.s[3]) < 1.0 && Math.abs(this.s[4]) < 1.5 && Math.abs(this.s[5]) < 50 && this.s[7] > 0.3); }
  // one midpoint (RK2) step
  step(dt, torque = 0, drive = 0, push = 0) {
    const a = derivative(this.P, this.s, torque, drive, push, this.mu);
    const mid = this.s.map((v, i) => v + a.d[i] * dt / 2);
    const b = derivative(this.P, mid, torque, drive, push, a.mu);
    this.s = this.s.map((v, i) => v + b.d[i] * dt);
    this.mu = b.mu;
    this.t += dt;
  }
  energy() {
    const s = this.s, k = velocities(this.P, s[2], s[3], solvePitch(this.P, s[3], s[4], this.mu), s[4]);
    const bs = bodies(this.P, k.o), z = [k.g.hubR[2], k.g.comB[2], k.g.comH[2], k.g.hubF[2]];
    let E = 0;
    for (let i = 0; i < 4; i++) {
      const v = [0, 1, 2].map(c => k.J[0].v[i][c] * s[5] + k.J[1].v[i][c] * s[6] + k.J[2].v[i][c] * s[7]);
      const w = [0, 1, 2].map(c => k.J[0].w[i][c] * s[5] + k.J[1].w[i][c] * s[6] + k.J[2].w[i][c] * s[7]);
      E += 0.5 * bs[i].m * dot(v, v) + 0.5 * dot(w, inertiaTimes(bs[i], w)) + bs[i].m * G * z[i];
    }
    return E;
  }
}

const api = { Bicycle, BENCHMARK, derivative, solvePitch, pose, geometry, G };
if (typeof module !== "undefined") module.exports = api; else root.Bike = api;
})(typeof self !== "undefined" ? self : this);
