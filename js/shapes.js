// A small modelling kit, and every object in the game made with it. No model files are
// loaded: palms, cars, boats and lifeguard towers are all drawn by these functions.
//
// Colours are 0-255. The part number k tells the shader what a surface is made of:
// 0 plain, 1 car paint, 2 glass, 3 metal, 4 headlamp, 5 tail lamp, 6 neon, 7 street lamp,
// 8 red beacon, 9 blue beacon, 10 leaves, 11 dyed surface, 12 lit sign, 13-15 traffic light.

import * as THREE from 'three';
import { clamp, lerp, rng, TAU } from './util.js';

export class Model {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; this.m = new THREE.Matrix4(); this.keep = []; this.nm = new THREE.Matrix3(); }
  save() { this.keep.push(this.m.clone()); return this; }
  back() { this.m = this.keep.pop(); return this; }
  move(x, y, z) { this.m.multiply(new THREE.Matrix4().makeTranslation(x, y, z)); return this; }
  turn(axis, a) { this.m.multiply(new THREE.Matrix4()['makeRotation' + axis](a)); return this; }
  size(x, y = x, z = x) { this.m.multiply(new THREE.Matrix4().makeScale(x, y, z)); return this; }
  v(x, y, z, nx, ny, nz, col, k = 0) {
    const e = this.m.elements;
    this.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
    this.nm.getNormalMatrix(this.m); const q = this.nm.elements;
    let a = q[0] * nx + q[3] * ny + q[6] * nz, b = q[1] * nx + q[4] * ny + q[7] * nz, c = q[2] * nx + q[5] * ny + q[8] * nz; const l = Math.hypot(a, b, c) || 1;
    a /= l; b /= l; c /= l;
    this.n.push(a, b, c); this.c.push(col[0], col[1], col[2], k);
    return this.p.length / 3 - 1;
  }
  tri(a, b, c, col, k = 0) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    this.i.push(this.v(...a, ...n, col, k), this.v(...b, ...n, col, k), this.v(...c, ...n, col, k));
    return this;
  }
  quad(a, b, c, d, col, k = 0) { this.tri(a, b, c, col, k); return this.tri(a, c, d, col, k); }
  // A box centred on the current origin; `top` shrinks the upper face.
  box(w, h, l, col, k = 0, top = [1, 1]) {
    const x = w / 2, y = h / 2, z = l / 2, X = x * top[0], Z = z * top[1];
    const P = [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z], [-X, y, -Z], [X, y, -Z], [X, y, Z], [-X, y, Z]];
    for (const [a, b, c, d] of [[3, 2, 6, 7], [1, 0, 4, 5], [2, 1, 5, 6], [0, 3, 7, 4], [7, 6, 5, 4], [0, 1, 2, 3]]) this.quad(P[a], P[b], P[c], P[d], col, k);
    return this;
  }
  // A tube along y from 0 to h.
  tube(r0, r1, h, seg, col, k = 0, caps = true) {
    const s = (r0 - r1) / h, base = [];
    for (let i = 0; i <= seg; i++) { const a = i / seg * TAU, c = Math.cos(a), d = Math.sin(a); base.push([this.v(c * r0, 0, d * r0, c, s, d, col, k), this.v(c * r1, h, d * r1, c, s, d, col, k)]); }
    for (let i = 0; i < seg; i++) this.i.push(base[i][0], base[i][1], base[i + 1][1], base[i][0], base[i + 1][1], base[i + 1][0]);
    if (caps) for (const [r, y, n] of [[r0, 0, -1], [r1, h, 1]]) {
      if (r < 0.004) continue;
      const m = this.v(0, y, 0, 0, n, 0, col, k), ring = []; for (let i = 0; i <= seg; i++) { const a = i / seg * TAU; ring.push(this.v(Math.cos(a) * r, y, Math.sin(a) * r, 0, n, 0, col, k)); }
      for (let i = 0; i < seg; i++) if (n > 0) this.i.push(m, ring[i + 1], ring[i]); else this.i.push(m, ring[i], ring[i + 1]);
    }
    return this;
  }
  ball(rx, ry, rz, seg, rings, col, k = 0, rough = 0, seed = 1) {
    const R = rng(seed), g = [];
    for (let j = 0; j <= rings; j++) { const row = []; for (let i = 0; i <= seg; i++) { const a = (i % seg) / seg * TAU, b = j / rings * Math.PI, q = i === seg ? row[0][3] : 1 + (R() - 0.5) * rough; row.push([Math.sin(b) * Math.cos(a) * rx * q, Math.cos(b) * ry * q, Math.sin(b) * Math.sin(a) * rz * q, q]); } g.push(row); }
    return this.skin(g.map((r) => r.map((p) => p.slice(0, 3))), () => [col, k], [0, 0, 0]);
  }
  // Stretch a smooth surface over rows of points. `mat(i, j)` gives [colour, part] for the
  // patch between rows i, i+1 and points j, j+1. `heart` is a point on the inside.
  skin(rows, mat, heart) {
    const R = rows.length, C = rows[0].length, N = rows.map((r) => r.map(() => [0, 0, 0]));
    const face = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; };
    let vote = 0;
    const add = (n, f) => { n[0] += f[0]; n[1] += f[1]; n[2] += f[2]; };
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) {
      const a = rows[i][j], b = rows[i + 1][j], c = rows[i + 1][j + 1], d = rows[i][j + 1];
      const f = face(a, b, c), g = face(a, c, d), s = [f[0] + g[0], f[1] + g[1], f[2] + g[2]];
      for (const [y, x] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]]) add(N[y][x], s);
      const h = typeof heart === 'function' ? heart(i, j) : heart;
      vote += s[0] * ((a[0] + c[0]) / 2 - h[0]) + s[1] * ((a[1] + c[1]) / 2 - h[1]) + s[2] * ((a[2] + c[2]) / 2 - h[2]);
    }
    // closed rings share their seam
    for (let i = 0; i < R; i++) { const a = rows[i][0], b = rows[i][C - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6) { const s = N[i][0].map((v, k) => v + N[i][C - 1][k]); N[i][0] = s; N[i][C - 1] = s; } }
    const s = vote < 0 ? -1 : 1, seen = new Map();
    const at = (i, j, m, id) => { const key = id + ':' + i + ':' + j; let q = seen.get(key); if (q === undefined) { const p = rows[i][j], n = N[i][j]; q = this.v(p[0], p[1], p[2], n[0] * s, n[1] * s, n[2] * s, m[0], m[1]); seen.set(key, q); } return q; };
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) {
      const m = mat(i, j); if (!m) continue;
      const id = m[1] + '/' + m[0].join(), a = at(i, j, m, id), b = at(i + 1, j, m, id), c = at(i + 1, j + 1, m, id), d = at(i, j + 1, m, id);
      if (s > 0) this.i.push(a, b, c, a, c, d); else this.i.push(a, c, b, a, d, c);
    }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3));
    const c = new Uint8Array(this.c.length); for (let i = 0; i < c.length; i++) c[i] = clamp(Math.round(this.c[i]), 0, 255);
    g.setAttribute('aCol', new THREE.BufferAttribute(c, 4, true));
    g.setIndex(this.i.length && this.p.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.i), 1) : new THREE.BufferAttribute(new Uint16Array(this.i), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

const DARK = [34, 35, 38], STEEL = [150, 155, 160], WHITE = [240, 240, 238], CONC = [176, 174, 168];

// ---------------------------------------------------------------- plants

export function palm(kind = 0, far = false) {
  const m = new Model(), R = rng(41 + kind), H = [8.2, 10.5, 6.2][kind], lean = [0.9, 0.25, 1.4][kind];
  const bark = kind === 1 ? [176, 170, 158] : [138, 120, 98], seg = far ? 3 : 7, cut = far ? 2 : 8;
  const at = (t) => [lean * t * t, H * t, lean * 0.3 * t * t];
  const rows = [];
  for (let i = 0; i <= cut; i++) { const t = i / cut, c = at(t), r = (kind === 1 ? lerp(0.24, 0.17, t) * (1 + 0.35 * Math.exp(-((t - 0.3) ** 2) * 30)) : lerp(0.2, 0.11, t) + 0.16 * Math.exp(-t * 14)) * (i % 2 && !far ? 1.05 : 1); const row = []; for (let j = 0; j <= seg; j++) { const a = j / seg * TAU; row.push([c[0] + Math.cos(a) * r, c[1], c[2] + Math.sin(a) * r]); } rows.push(row); }
  m.skin(rows, (i) => [bark.map((v) => v * (0.93 + 0.07 * (i % 2))), 0], (i) => at((i + 0.5) / cut));
  const top = at(1);
  if (kind === 1) { m.save().move(top[0], top[1], top[2]).tube(0.17, 0.12, 1.1, far ? 3 : 7, [116, 150, 70], 10, false).back(); top[1] += 1.0; }
  else if (!far) for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; m.save().move(top[0] + Math.cos(a) * 0.2, top[1] - 0.16, top[2] + Math.sin(a) * 0.2).ball(0.11, 0.13, 0.11, 5, 4, i % 2 ? [120, 128, 48] : [128, 92, 44], 0).back(); }
  const fronds = far ? 9 : 22;
  for (let f = 0; f < fronds; f++) {
    const a = f * 2.399963 + R() * 0.3, ring = f / fronds, up = lerp(0.95, -0.35, ring) + (R() - 0.5) * 0.15, L = [2.9, 2.5, 2.7][kind] * (0.85 + R() * 0.3), n = far ? 2 : 14;
    const ca = Math.cos(a), sa = Math.sin(a), pt = (t) => { const o = L * t, y = up * L * 0.62 * t - (0.42 + 0.35 * ring) * L * t * t; return [top[0] + ca * o * (1 - 0.12 * t), top[1] + y, top[2] + sa * o * (1 - 0.12 * t)]; };
    const old = !far && ring > 0.9, base = old ? [150, 126, 74] : [lerp(92, 66, ring), lerp(140, 112, ring), lerp(52, 44, ring)];
    if (far) { for (const s of [-1, 1]) { const w = 0.5, p0 = pt(0), p1 = pt(0.55), p2 = pt(1), sx = -sa * w * s, sz = ca * w * s; m.tri(p0, [p1[0] + sx, p1[1] - 0.32, p1[2] + sz], p1, base, 10); m.tri(p1, [p1[0] + sx, p1[1] - 0.32, p1[2] + sz], p2, base, 10); } continue; }
    for (let i = 0; i < n; i++) {
      const p0 = pt(i / n), p1 = pt((i + 1) / n), t = (i + 0.5) / n, w = 1.0 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI * 0.82 + 0.18) * (L / 2.8), sweep = 0.3;
      const shade = base.map((v) => v * (0.86 + 0.28 * R()));
      for (const s of [-1, 1]) {
        const tip = [p1[0] - sa * w * s + ca * sweep * w, p1[1] - w * (0.42 + 0.3 * t), p1[2] + ca * w * s + sa * sweep * w];
        m.tri(p0, [lerp(p0[0], p1[0], 0.55), lerp(p0[1], p1[1], 0.55), lerp(p0[2], p1[2], 0.55)], tip, shade, 10);
      }
    }
  }
  return m.build();
}

export function tree(kind = 0, far = false) {                  // live oak, or flowering royal poinciana
  const m = new Model(), R = rng(9 + kind), H = kind ? 5.2 : 6.6, wide = kind ? 3.4 : 3.1;
  m.tube(far ? 0.22 : 0.28, 0.16, H * (far ? 0.74 : 0.5), far ? 3 : 7, [104, 88, 70], 0, false);
  if (!far) for (let i = 0; i < 4; i++) m.save().move(0, H * 0.36, 0).turn('Y', i * 1.6 + 0.3).turn('Z', 0.75).tube(0.11, 0.05, H * 0.42, 5, [104, 88, 70], 0, false).back();
  const leaf = [72, 104, 44], bloom = [214, 74, 40], blobs = far ? 3 : 7;
  for (let i = 0; i < blobs; i++) {
    const a = i / blobs * TAU + R(), o = i === 0 ? 0 : wide * 0.52, r = wide * (i === 0 ? 0.62 : 0.42 + R() * 0.14), c = leaf.map((v) => v * (0.62 + R() * 0.2));
    m.save().move(Math.cos(a) * o, H * 0.72 + (i === 0 ? 0.5 : R() * 0.8 - 0.2), Math.sin(a) * o).ball(r, r * (kind ? 0.42 : 0.66), r, far ? 5 : 8, far ? 4 : 6, far ? c.map((v) => v * 1.3) : c, 10, 0.3, i * 7 + 3).back();
  }
  if (!far) for (let i = 0; i < 330; i++) {
    const b = Math.floor(R() * 7), a0 = b / 7 * TAU, o = b === 0 ? 0 : wide * 0.52, r = wide * (b === 0 ? 0.66 : 0.52), u = R() * TAU, y = 1 - R() * 1.45, q = Math.sqrt(Math.max(0, 1 - y * y));
    const n = [q * Math.cos(u), y, q * Math.sin(u)], c = [Math.cos(a0) * o + n[0] * r, H * 0.75 + (b === 0 ? 0.5 : 0.2) + n[1] * r * (kind ? 0.46 : 0.7), Math.sin(a0) * o + n[2] * r];
    const s = 0.26 + R() * 0.26, t = R() * TAU, e = [Math.cos(t) * s, (R() - 0.5) * s, Math.sin(t) * s], f = [-Math.sin(t) * s, (R() - 0.3) * s, Math.cos(t) * s];
    const col = kind && y > -0.1 && R() < 0.62 ? bloom.map((v) => v * (0.8 + R() * 0.4)) : leaf.map((v) => v * (0.85 + R() * 0.55));
    const N = [n[0] + (R() - 0.5) * 0.5, n[1] + 0.35, n[2] + (R() - 0.5) * 0.5];
    m.i.push(m.v(c[0] - e[0], c[1] - e[1], c[2] - e[2], ...N, col, 10), m.v(c[0] + e[0], c[1] + e[1], c[2] + e[2], ...N, col, 10), m.v(c[0] + f[0], c[1] + f[1], c[2] + f[2], ...N, col, 10));
  }
  return m.build();
}

export function bush() {
  const m = new Model(), R = rng(5);
  for (let i = 0; i < 4; i++) m.save().move((R() - 0.5) * 1.1, 0.38, (R() - 0.5) * 0.8).ball(0.55, 0.48, 0.5, 6, 5, [64 + R() * 30, 100 + R() * 26, 46], 10, 0.35, i + 2).back();
  return m.build();
}

// ---------------------------------------------------------------- street furniture

export function lamp() {                                        // stands at the kerb, its arm reaches along +x
  const m = new Model();
  m.tube(0.16, 0.13, 0.5, 6, [120, 124, 128], 3).save().move(0, 0.5, 0).tube(0.085, 0.055, 7.4, 6, [120, 124, 128], 3).back();
  m.save().move(0, 7.8, 0).turn('Z', -1.32).tube(0.05, 0.04, 2.2, 5, [120, 124, 128], 3).back();
  m.save().move(2.35, 8.33, 0).box(0.78, 0.11, 0.3, [90, 94, 98], 3).move(0, -0.075, 0).box(0.6, 0.04, 0.22, WHITE, 7).back();
  return m.build();
}
export function signal() {                                      // mast at the origin, arm along -x, lights face +z
  const m = new Model(), P = [70, 74, 72];
  m.tube(0.17, 0.12, 6.2, 7, P, 3).save().move(0, 5.9, 0).turn('Z', Math.PI / 2 - 0.03).tube(0.09, 0.055, 7.4, 6, P, 3).back();
  const head = (x, y) => { m.save().move(x, y, 0.12).box(0.36, 1.06, 0.2, [44, 45, 42]).box(0.62, 1.32, 0.03, [30, 31, 30]); for (let i = 0; i < 3; i++) { m.save().move(0, 0.33 - i * 0.33, 0.13).turn('X', Math.PI / 2).tube(0.125, 0.125, 0.03, 9, WHITE, 13 + i).back(); m.save().move(0, 0.33 - i * 0.33 + 0.12, 0.2).box(0.28, 0.02, 0.2, [30, 31, 30]).back(); } m.back(); };
  head(-3.3, 5.95); head(-6.9, 6.05); head(-0.38, 3.4);
  return m.build();
}
export function stopSign() {
  const m = new Model(); m.tube(0.035, 0.035, 2.2, 5, STEEL, 3);
  m.save().move(0, 2.25, 0.04).turn('X', Math.PI / 2).turn('Y', Math.PI / 8).tube(0.4, 0.4, 0.02, 8, [196, 30, 38]).back().save().move(0, 2.25, 0.075).box(0.5, 0.13, 0.01, WHITE).back(); return m.build();
}
export function hydrant() { const m = new Model(), c = [226, 190, 60]; m.tube(0.13, 0.12, 0.55, 8, c).save().move(0, 0.55, 0).ball(0.14, 0.13, 0.14, 8, 5, c).back().save().move(0, 0.4, 0).turn('Z', Math.PI / 2).move(0, -0.2, 0).tube(0.055, 0.055, 0.4, 6, c).back(); return m.build(); }
export function bin() { const m = new Model(); m.tube(0.27, 0.31, 0.85, 9, [255, 255, 255], 11).save().move(0, 0.85, 0).tube(0.33, 0.28, 0.12, 9, DARK).back(); return m.build(); }
export function bench() {
  const m = new Model(), w = [156, 112, 74]; for (const z of [-0.16, 0, 0.16]) m.save().move(0, 0.45, z).box(1.7, 0.04, 0.12, w).back();
  for (const y of [0.62, 0.78]) m.save().move(0, y, -0.27).turn('X', -0.2).box(1.7, 0.11, 0.03, w).back(); for (const x of [-0.7, 0.7]) m.save().move(x, 0.22, 0).box(0.05, 0.44, 0.42, DARK, 3).back(); return m.build();
}
export function busStop() {
  const m = new Model(), g = [70, 78, 84]; for (const x of [-1.7, 1.7]) for (const z of [-0.6, 0.55]) m.save().move(x, 0, z).tube(0.045, 0.045, 2.5, 5, g, 3).back();
  m.save().move(0, 2.55, 0).box(3.9, 0.1, 1.6, [235, 238, 238]).back().save().move(0, 1.35, -0.6).box(3.3, 1.7, 0.03, WHITE, 2).back().save().move(0, 0.45, -0.3).box(2.4, 0.06, 0.36, STEEL, 3).back();
  m.save().move(1.72, 1.35, 0).box(0.1, 1.8, 1.05, [255, 255, 255], 12).back(); return m.build();
}
export function cone() { const m = new Model(); m.save().move(0, 0.02, 0).box(0.38, 0.04, 0.38, DARK).back().tube(0.14, 0.03, 0.7, 8, [255, 98, 30]).save().move(0, 0.34, 0).tube(0.095, 0.07, 0.13, 8, WHITE).back(); return m.build(); }
export function barrier() { const m = new Model(); for (const y of [0.55, 0.9]) m.save().move(0, y, 0).box(1.9, 0.2, 0.04, y > 0.6 ? [255, 120, 40] : WHITE).back(); for (const x of [-0.8, 0.8]) m.save().move(x, 0.5, 0).box(0.06, 1, 0.5, STEEL, 3, [1, 0.2]).back(); m.save().move(0.7, 1.14, 0).ball(0.09, 0.09, 0.06, 7, 5, [255, 190, 60], 12).back(); return m.build(); }
export function crate() { const m = new Model(); m.save().move(0, 0.45, 0).box(0.9, 0.9, 0.9, [176, 136, 88]); for (const s of [-1, 1]) for (const y of [-0.38, 0.38]) { m.save().move(0, y, 0.455 * s).box(0.94, 0.12, 0.03, [148, 108, 66]).back().save().move(0.455 * s, y, 0).box(0.03, 0.12, 0.94, [148, 108, 66]).back(); } m.back(); return m.build(); }

// ---------------------------------------------------------------- the beach

export function umbrella() { const m = new Model(); m.tube(0.025, 0.025, 2.1, 5, WHITE); const n = 8; for (let i = 0; i < n; i++) { const a = i / n * TAU, b = (i + 1) / n * TAU, r = 1.25, c = i % 2 ? WHITE : [255, 255, 255], k = i % 2 ? 0 : 11; m.tri([0, 2.3, 0], [Math.cos(b) * r, 1.86, Math.sin(b) * r], [Math.cos(a) * r, 1.86, Math.sin(a) * r], c, k); } return m.build(); }
export function lounger() { const m = new Model(); m.save().move(0, 0.3, 0.25).box(0.62, 0.07, 1.35, [255, 255, 255], 11).back().save().move(0, 0.5, -0.66).turn('X', -0.75).box(0.62, 0.07, 0.68, [255, 255, 255], 11).back(); for (const x of [-0.26, 0.26]) for (const z of [-0.35, 0.8]) m.save().move(x, 0.14, z).box(0.04, 0.28, 0.04, WHITE).back(); return m.build(); }
export function lifeguard(kind = 0) {                            // dyed part takes the tower's own colour
  const m = new Model(), D = [255, 255, 255], W = WHITE;
  for (const x of [-1.4, 1.4]) for (const z of [-1.3, 1.3]) m.save().move(x, 0, z).tube(0.12, 0.12, 2.0, 6, [206, 190, 160]).back();
  m.save().move(0, 2.06, 0).box(4.6, 0.16, 4.4, W).back().save().move(0, 3.25, -0.2).box(2.9, 2.3, 2.6, D, 11).back();
  m.save().move(0, 3.5, 1.12).box(2.2, 1.0, 0.04, W, 2).back(); for (const s of [-1, 1]) m.save().move(1.47 * s, 3.5, -0.2).box(0.04, 0.9, 1.5, W, 2).back();
  if (kind === 0) { m.save().move(0, 4.55, -0.2).tube(2.25, 2.25, 0.16, 18, W).move(0, 0.16, 0).tube(1.5, 0.2, 0.7, 14, D, 11).back(); }
  else m.save().move(0, 4.75, -0.2).box(3.9, 0.16, 3.5, W).move(0, 0.4, 0).box(3.0, 0.7, 0.2, D, 11).back();
  for (const [x, z, w, l] of [[-2.2, 0, 0.05, 4.3], [2.2, 0, 0.05, 4.3], [0, 2.1, 4.4, 0.05]]) { m.save().move(x, 2.95, z).box(w, 0.07, l, W).move(0, -0.4, 0).box(w, 0.05, l, W).back(); }
  m.save().move(-0.9, 1.02, -3.5).turn('X', -0.42).box(1.1, 0.09, 4.6, W).back().save().move(1.9, 4.2, 1.9).tube(0.03, 0.03, 2.2, 5, W).move(0.38, 1.95, 0).box(0.75, 0.45, 0.02, [255, 208, 60]).back();
  return m.build();
}

// ---------------------------------------------------------------- the port and landmarks

export function container(far = false) { const m = new Model(); m.save().move(0, 1.3, 0).box(2.44, 2.59, 12.19, [255, 255, 255], 11); if (!far) for (const s of [-1, 1]) for (let i = 0; i < 16; i++) m.save().move(1.235 * s, 0, -5.7 + i * 0.76).box(0.03, 2.3, 0.3, [214, 214, 214], 11).back(); m.back(); return m.build(); }
export function crane() {
  const m = new Model(), c = [232, 236, 238]; const leg = (x, z) => m.save().move(x, 21, z).box(1.3, 42, 1.3, c).back();
  for (const x of [-13, 13]) for (const z of [-9, 9]) leg(x, z); for (const y of [13, 41]) { for (const z of [-9, 9]) m.save().move(0, y, z).box(26, 1.4, 1.2, c).back(); for (const x of [-13, 13]) m.save().move(x, y, 0).box(1.2, 1.4, 18, c).back(); }
  m.save().move(0, 43, 14).box(4, 2.2, 104, c).back().save().move(0, 58, -8).box(1.4, 30, 1.4, c).back(); for (const s of [-1, 1]) { m.save().move(0, 57.5, -8 + s * 25).turn('X', s * 1.02).box(0.4, 0.4, 62, c).back(); } m.save().move(0, 40, 30).box(4, 3, 4, [255, 90, 60]).back();
  m.save().move(0, 74, -8).ball(0.7, 0.7, 0.7, 6, 5, [255, 40, 40], 12).back(); return m.build();
}
export function cruiseShip() {
  const m = new Model(), L = 290, W = 32, rows = [], hull = [244, 246, 248];
  const half = (z) => { const f = clamp((z + L / 2) / 14, 0, 1), b = clamp((L / 2 - z) / 62, 0, 1); return W / 2 * (0.72 + 0.28 * Math.sqrt(f)) * Math.pow(b, 0.55); };
  for (let i = 0; i <= 26; i++) { const z = -L / 2 + L * i / 26, h = half(z), rise = Math.max(0, (z - L * 0.3) / L) * 14; rows.push([[-h * 0.85, -4, z], [-h, 3, z], [-h, 15 + rise, z], [-h * 0.96, 15.2 + rise, z], [h * 0.96, 15.2 + rise, z], [h, 15 + rise, z], [h, 3, z], [h * 0.85, -4, z]]); }
  m.skin(rows, (i, j) => (j === 0 || j === 6 ? [[24, 48, 92], 0] : j === 3 ? [[206, 214, 214], 0] : [hull, 0]), (i) => [0, 5, -L / 2 + L * (i + 0.5) / 26]);
  for (let d = 0; d < 11; d++) {                                 // decks of cabins, each a bright line at night
    const y = 16.6 + d * 2.9, l = L * (0.80 - d * 0.018), z = -8 - d * 1.6, w = W - 3 - (d > 8 ? 5 : 0);
    m.save().move(0, y, z).box(w, 2.0, l, [40, 58, 74], 2).move(0, 1.42, 0).box(w + 1.6, 0.9, l + 1, hull).back();
    for (const s of [-1, 1]) m.save().move(s * (w / 2 + 0.03), y, z).box(0.05, 0.7, l * 0.98, [255, 214, 150], 12).back();
  }
  m.save().move(0, 52, -86).box(11, 13, 20, [30, 96, 172], 0, [0.8, 0.7]).back().save().move(0, 50.4, 20).box(20, 1.2, 60, [60, 170, 200]).back().save().move(0, 50, 92).box(30, 3.6, 12, hull).move(0, 0.4, 6.1).box(29, 1.6, 0.2, WHITE, 2).back();
  m.save().move(0, 54, 40).turn('Z', 0.1).tube(3.2, 3.2, 1.2, 12, [255, 208, 80]).back().save().move(0, 60, 88).tube(0.4, 0.2, 9, 5, hull).move(0, 9, 0).ball(0.8, 0.8, 0.8, 6, 5, [255, 80, 60], 12).back();
  for (let i = 0; i < 12; i++) for (const s of [-1, 1]) m.save().move(s * 15.6, 13.4, -98 + i * 15).box(2.6, 2.4, 9, [250, 130, 40]).back();
  return m.build();
}
export function wheel() {                                         // the turning part of the observation wheel
  const m = new Model(), R = 27, n = 28; for (const z of [-1.4, 1.4]) for (let i = 0; i < 56; i++) { const a = i / 56 * TAU, l = R * TAU / 56 + 0.1; m.save().turn('Z', a).move(R, 0, z).box(0.34, l, 0.34, WHITE).back(); }
  for (let i = 0; i < n; i++) { const a = i / n * TAU; for (const z of [-1.4, 1.4]) m.save().turn('Z', a).move(R / 2, 0, z * 0.7).turn('Y', z > 0 ? -0.03 : 0.03).box(R, 0.1, 0.1, WHITE).back(); m.save().turn('Z', a).move(R + 0.25, 0, 0).box(0.14, 5.4, 0.14, [255, 255, 255], 6).back(); }
  m.save().turn('X', Math.PI / 2).move(0, -2, 0).tube(1.2, 1.2, 4, 12, WHITE).back(); return m.build();
}
export function cabin() { const m = new Model(); m.ball(1.25, 1.4, 1.25, 10, 7, WHITE, 2).save().move(0, -0.95, 0).tube(1.0, 1.1, 0.5, 10, WHITE).back().save().move(0, 1.2, 0).tube(0.5, 0.2, 0.5, 8, WHITE).back(); return m.build(); }
export function wheelStand() { const m = new Model(); for (const z of [-3.4, 3.4]) for (const s of [-1, 1]) m.save().move(s * 8, 15, z).turn('Z', s * 0.488).box(0.9, 34, 0.9, WHITE).back(); m.save().move(0, 0.6, 0).box(30, 1.2, 12, [206, 200, 190]).back(); return m.build(); }
export function trainCar() {
  const m = new Model(), W = 2.7; m.save().move(0, 1.75, 0).box(W, 2.7, 12, [238, 240, 240], 0, [0.92, 0.985]).back(); for (const s of [-1, 1]) { m.save().move(s * (W / 2 - 0.035), 2.05, 0).turn('Z', s * 0.04).box(0.06, 1.05, 11.2, WHITE, 2).back().save().move(s * (W / 2 + 0.005), 1.05, 0).box(0.05, 0.28, 12, [255, 255, 255], 11).back().save().move(0, 2.05, s * 5.97).box(2.2, 1.2, 0.05, WHITE, 2).back(); }
  m.save().move(0, 2.98, 0).box(1.6, 0.05, 10.5, [255, 232, 200], 12).back().save().move(0, 0.25, 0).box(1.9, 0.4, 10, DARK).back(); return m.build();
}
export function sign(w = 9, h = 3.4) { const m = new Model(); for (const x of [-w * 0.3, w * 0.3]) m.save().move(x, 0, 0).tube(0.16, 0.16, 6, 6, STEEL, 3).back(); m.save().move(0, 6 + h / 2, 0).box(w + 0.3, h + 0.3, 0.4, DARK).back(); return m.build(); }

export { DARK, STEEL, WHITE, CONC };
