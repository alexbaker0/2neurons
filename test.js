// Checks the bicycle model against the published benchmark.  Run: node test.js
"use strict";
const { Bicycle, BENCHMARK, derivative } = require("./bike.js");

// Linearise lean/steer dynamics about upright straight running at speed v.
function linearise(v) {
  const h = 1e-5, A = [[0, 0, 1, 0], [0, 0, 0, 1], [], []];
  const idx = [3, 4, 5, 6];
  for (let j = 0; j < 4; j++) {
    const at = e => { const s = [0, 0, 0, 0, 0, 0, 0, v]; s[idx[j]] = e; return derivative(BENCHMARK, s, 0, 0, 0, 0).d; };
    const p = at(h), m = at(-h);
    A[2][j] = (p[5] - m[5]) / (2 * h);
    A[3][j] = (p[6] - m[6]) / (2 * h);
  }
  return A;
}
// eigenvalues via characteristic polynomial + Durand-Kerner
function eig(A) {
  const n = 4, mm = (X, Y) => X.map(r => Y[0].map((_, j) => r.reduce((a, x, k) => a + x * Y[k][j], 0)));
  let M = A.map((r, i) => r.map((_, j) => +(i === j))), c = [1];
  for (let k = 1; k <= n; k++) {
    const AM = mm(A, M), ck = -AM.reduce((a, r, i) => a + r[i], 0) / k;
    c.push(ck); M = AM.map((r, i) => r.map((x, j) => x + (i === j ? ck : 0)));
  }
  let z = [0, 1, 2, 3].map(k => { const a = 0.4 + k * 1.7; return [3 * Math.cos(a), 3 * Math.sin(a)]; });
  const cm = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  for (let it = 0; it < 500; it++) z = z.map((zi, i) => {
    let p = [1, 0]; for (let k = 1; k <= n; k++) { p = cm(p, zi); p[0] += c[k]; }
    let q = [1, 0]; z.forEach((zj, j) => { if (j !== i) q = cm(q, [zi[0] - zj[0], zi[1] - zj[1]]); });
    const d = q[0] * q[0] + q[1] * q[1];
    return [zi[0] - (p[0] * q[0] + p[1] * q[1]) / d, zi[1] - (p[1] * q[0] - p[0] * q[1]) / d];
  });
  return z;
}
const maxRe = v => Math.max(...eig(linearise(v)).map(z => z[0]));
function crossing(lo, hi) {
  const s = Math.sign(maxRe(lo));
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (Math.sign(maxRe(m)) === s) lo = m; else hi = m; }
  return lo;
}
let ok = true;
const check = (name, got, want, tol) => {
  const pass = Math.abs(got - want) <= tol; ok = ok && pass;
  console.log(`${pass ? "ok  " : "FAIL"} ${name}: ${got.toFixed(5)} (expected ${want})`);
};
check("weave speed, m/s", crossing(3.5, 5), 4.29238, 2e-3);
check("capsize speed, m/s", crossing(5.5, 7), 6.02426, 2e-3);
const re = eig(linearise(5)).map(z => z[0]).sort((a, b) => a - b);
check("eigenvalue at 5 m/s (castering)", re[0], -14.07839, 2e-2);
check("eigenvalue at 5 m/s (weave, real part)", re[1], -0.77534, 2e-3);
check("eigenvalue at 5 m/s (capsize)", re[3], -0.32287, 2e-3);

const b = new Bicycle(BENCHMARK, 4.6).reset(4.6, 0, 0.1);
const E0 = b.energy();
for (let i = 0; i < 1000; i++) b.step(0.005);
check("relative energy drift over 5 s", (b.energy() - E0) / E0, 0, 1e-4);
process.exit(ok ? 0 : 1);
