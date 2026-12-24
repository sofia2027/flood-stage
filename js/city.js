// Turns the map into shapes: ground, kerbs, sea walls, beaches, bridges, road paint and
// buildings. Everything is built once at the start, in squares 400 m wide, so the graphics
// card only has to draw the squares in view.

import * as THREE from 'three';
import earcut from 'earcut';
import { groundMaterial, buildingMaterial, U } from './glsl.js';
import { WATER, ROAD, LOT, WALK, SAND, GREEN, POOL, YARD, BUILDING, KIND, CURB, BED, within } from './world.js';
import { clamp, lerp, sat, hypot, hash, rng, Grid } from './util.js';

const PAINT_W = 10, PAINT_Y = 11, CONCRETE = 12;
const ROOF = 32, TILES = 33, PLAIN = 40, NEON = 41;
const CHUNK = 400;

// ---------------------------------------------------------------- growing meshes

export class Builder {
  constructor(building = false, size = 2048) {
    this.building = building; this.n = 0; this.k = 0; this.cap = size;
    this.P = new Float32Array(size * 3); this.N = new Int8Array(size * 4); this.C = new Uint8Array(size * 4);
    if (building) { this.F = new Uint8Array(size * 4); this.T = new Float32Array(size * 2); }
    this.I = new Uint32Array(size * 2);
    this.J = null; this.only = 0;        // J: a simpler set of triangles for when the square is far away. only: 1 = close by, 2 = far away
  }
  _grow() {
    this.cap *= 2;
    const up = (a, k) => { const b = new a.constructor(this.cap * k); b.set(a); return b; };
    this.P = up(this.P, 3); this.N = up(this.N, 4); this.C = up(this.C, 4);
    if (this.building) { this.F = up(this.F, 4); this.T = up(this.T, 2); }
  }
  v(x, y, z, nx, ny, nz, a, b = 0, c = 0, d = 0) {
    if (this.n === this.cap) this._grow();
    const i = this.n, p = i * 3, q = i * 4;
    this.P[p] = x; this.P[p + 1] = y; this.P[p + 2] = z;
    this.N[q] = nx * 127; this.N[q + 1] = ny * 127; this.N[q + 2] = nz * 127;
    this.C[q] = a; this.C[q + 1] = b; this.C[q + 2] = c; this.C[q + 3] = d;
    return this.n++;
  }
  info(i, type, seed, floors, u, w) {
    const q = i * 4;
    this.F[q] = type; this.F[q + 1] = seed; this.F[q + 2] = floors;
    this.T[i * 2] = u; this.T[i * 2 + 1] = w;
    return i;
  }
  tri(a, b, c) {
    if (this.J && this.only !== 1) this.J.push(a, b, c);
    if (this.only === 2) return;
    if (this.k + 3 > this.I.length) { const b2 = new Uint32Array(this.I.length * 2); b2.set(this.I); this.I = b2; }
    this.I[this.k++] = a; this.I[this.k++] = b; this.I[this.k++] = c;
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
}

class Chunks {
  constructor(building, far = false) { this.b = building; this.far = far; this.map = new Map(); }
  at(x, z) {
    const k = Math.floor(x / CHUNK) * 1000 + Math.floor(z / CHUNK);
    let c = this.map.get(k);
    if (!c) { c = new Builder(this.b); if (this.far) c.J = []; c.cx = (Math.floor(x / CHUNK) + 0.5) * CHUNK; c.cz = (Math.floor(z / CHUNK) + 0.5) * CHUNK; this.map.set(k, c); }
    return c;
  }
}

// All the squares of one kind share one set of buffers, so the whole city takes a handful of
// instructions to draw. Before each pass, the squares outside the view are left out and the
// rest are put in order, nearest first, so that what they hide is never painted.
// reach: not drawn at all beyond this distance. detail: beyond this, the simpler triangles.
class Blocks {
  constructor(chunks, material, { layers = [], order = 0, reach = Infinity, detail = 820 } = {}) {
    const list = [...chunks.map.values()].filter((c) => c.k), b = chunks.b; let n = 0, k = 0;
    for (const c of list) { n += c.n; k += c.k + (c.J ? c.J.length : 0); }
    const P = new Float32Array(n * 3), N = new Int8Array(n * 4), C = new Uint8Array(n * 4), F = b && new Uint8Array(n * 4), T = b && new Float32Array(n * 2), I = new Uint32Array(k);
    let v = 0, i = 0;
    const put = (from, count) => { const start = i; for (let j = 0; j < count; j++) I[i++] = from[j] + v; return [start * 4, count]; };
    this.list = list.map((c) => {
      const box = new THREE.Box3(); box.setFromArray(c.P.subarray(0, c.n * 3));
      P.set(c.P.subarray(0, c.n * 3), v * 3); N.set(c.N.subarray(0, c.n * 4), v * 4); C.set(c.C.subarray(0, c.n * 4), v * 4);
      if (b) { F.set(c.F.subarray(0, c.n * 4), v * 4); T.set(c.T.subarray(0, c.n * 2), v * 2); }
      const near = put(c.I, c.k), far = c.J ? put(c.J, c.J.length) : near; v += c.n;
      c.P = c.N = c.C = c.F = c.T = c.I = c.J = null;               // hand the memory back
      return { cx: c.cx, cz: c.cz, box, near, far, d: 0, part: near };
    });
    chunks.map.clear();
    const g = new THREE.BufferGeometry(), attr = (name, a, size, norm) => { const q = new THREE.BufferAttribute(a, size, norm); q.onUpload(() => { q.array = null; }); if (name) g.setAttribute(name, q); else g.setIndex(q); };
    attr('position', P, 3); attr('normal', N, 4, true); attr(b ? 'aCol' : 'aMat', C, 4, b); if (b) { attr('aInf', F, 4); attr('aUv', T, 2); } attr('', I, 1);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const m = this.mesh = new THREE.Mesh(g, material), most = this.list.length;
    m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = order; for (const l of layers) m.layers.enable(l);
    // the fields three.js reads when it draws many parts of one mesh at once
    m.isBatchedMesh = true; m._colorsTexture = m.colorTexture = m._multiDrawInstances = null; m._multiDrawStarts = new Int32Array(most); m._multiDrawCounts = new Int32Array(most); m._multiDrawCount = 0;
    this.eye = [0, 0]; this.out = []; this.reach = reach; this.detail = detail;
    m.onBeforeRender = (r, scene, cam) => this._pick(cam);
  }
  _pick(cam) {
    VIEW.setFromProjectionMatrix(VM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const e = cam.matrixWorld.elements, m = this.mesh, out = this.out, reach = Math.min(this.reach, cam.userData.reach ?? Infinity), detail = Math.min(this.detail, cam.userData.detail ?? Infinity); let n = 0;
    for (const q of this.list) {
      const d = Math.max(Math.abs(q.cx - this.eye[0]), Math.abs(q.cz - this.eye[1]));
      if (d > reach || !VIEW.intersectsBox(q.box)) continue;
      q.part = d > detail ? q.far : q.near; q.d = (q.cx - e[12]) ** 2 + (q.cz - e[14]) ** 2; out[n++] = q;
    }
    out.length = n; if (cam.isPerspectiveCamera) out.sort((a, b) => a.d - b.d);
    for (let i = 0; i < n; i++) { m._multiDrawStarts[i] = out[i].part[0]; m._multiDrawCounts[i] = out[i].part[1]; }
    m._multiDrawCount = n;
  }
}
const VIEW = new THREE.Frustum(), VM = new THREE.Matrix4();

// ---------------------------------------------------------------- cutting shapes along the height grid

const SC = 25;
let pa = new Float64Array(64), pb = new Float64Array(64), pc = new Float64Array(64), pd = new Float64Array(64);

function half(src, n, dst, ax, v, less) {
  let m = 0;
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    const x0 = src[i * 2], y0 = src[i * 2 + 1], x1 = src[j * 2], y1 = src[j * 2 + 1];
    let d0 = (ax ? y0 : x0) - v, d1 = (ax ? y1 : x1) - v;
    if (less) { d0 = -d0; d1 = -d1; }
    if (d0 >= 0) { dst[m * 2] = x0; dst[m * 2 + 1] = y0; m++; }
    if ((d0 > 0 && d1 < 0) || (d0 < 0 && d1 > 0)) {
      const t = d0 / (d0 - d1);
      dst[m * 2] = ax ? x0 + (x1 - x0) * t : v;
      dst[m * 2 + 1] = ax ? v : y0 + (y1 - y0) * t;
      m++;
    }
  }
  return m;
}

// Calls emit(points, count) for each piece of a triangle that lies in one 25 m square.
function splitTriangle(x0, y0, x1, y1, x2, y2, emit) {
  const i0 = Math.floor(Math.min(x0, x1, x2) / SC + 1e-9), i1 = Math.ceil(Math.max(x0, x1, x2) / SC - 1e-9) - 1;
  const j0 = Math.floor(Math.min(y0, y1, y2) / SC + 1e-9), j1 = Math.ceil(Math.max(y0, y1, y2) / SC - 1e-9) - 1;
  pa[0] = x0; pa[1] = y0; pa[2] = x1; pa[3] = y1; pa[4] = x2; pa[5] = y2;
  if (i0 >= i1 && j0 >= j1) { emit(pa, 3); return; }
  for (let i = i0; i <= i1; i++) {
    let n = 3, s = pa;
    if (i1 > i0) { n = half(s, n, pb, 0, i * SC, false); s = pb; if (n < 3) continue; n = half(s, n, pc, 0, (i + 1) * SC, true); s = pc; if (n < 3) continue; }
    if (j1 <= j0) { emit(s, n); continue; }
    // the strip is cut again, upwards; `s` must survive, so the pieces go to other arrays
    const strip = s === pa ? pa : pc;
    for (let j = j0; j <= j1; j++) {
      let m = half(strip, n, pb, 1, j * SC, false);
      if (m < 3) continue;
      m = half(pb, m, pd, 1, (j + 1) * SC, true);
      if (m >= 3) emit(pd, m);
    }
  }
}

// Calls emit(xa, ya, xb, yb) for each part of a line between grid lines.
function splitLine(x0, y0, x1, y1, emit, max = 1e9) {
  const ts = [0, 1], dx = x1 - x0, dy = y1 - y0, L = hypot(dx, dy);
  if (Math.abs(dx) > 1e-6) for (let k = Math.ceil(Math.min(x0, x1) / SC); k * SC < Math.max(x0, x1); k++) ts.push((k * SC - x0) / dx);
  if (Math.abs(dy) > 1e-6) for (let k = Math.ceil(Math.min(y0, y1) / SC); k * SC < Math.max(y0, y1); k++) ts.push((k * SC - y0) / dy);
  if (L > max) { const n = Math.ceil(L / max); for (let i = 1; i < n; i++) ts.push(i / n); }
  ts.sort((a, b) => a - b);
  for (let i = 1; i < ts.length; i++) {
    const a = clamp(ts[i - 1], 0, 1), b = clamp(ts[i], 0, 1);
    if ((b - a) * L > 0.02) emit(x0 + dx * a, y0 + dy * a, x0 + dx * b, y0 + dy * b);
  }
}

const area2 = (r) => { let s = 0; for (let i = 0, n = r.length; i < n; i += 2) { const j = (i + 2) % n; s += r[i] * r[j + 1] - r[j] * r[i + 1]; } return s; };

// ---------------------------------------------------------------- how built-up a place is

export class Urban {
  constructor(world, S = 100) {
    this.S = S; this.w = world;
    const nx = this.nx = Math.ceil(2 * world.hx / S) + 1, nz = this.nz = Math.ceil(2 * world.hz / S) + 1;
    let a = new Float32Array(nx * nz);
    for (const b of world.buildings) {
      if (b.kind === KIND.HOUSE) continue;
      let ar = 0;
      for (let i = 0; i < b.n; i++) { const j = (i + 1) % b.n; ar += b.p[i * 2] * b.p[j * 2 + 1] - b.p[j * 2] * b.p[i * 2 + 1]; }
      const i = clamp(Math.round((b.x + world.hx) / S), 0, nx - 1), j = clamp(Math.round((b.z + world.hz) / S), 0, nz - 1);
      a[j * nx + i] += Math.abs(ar) / 2 * Math.min(b.h, 60) / 4 / (S * S);
    }
    for (let pass = 0; pass < 2; pass++) {
      const o = new Float32Array(nx * nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        let s = 0, n = 0;
        for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
          const p = i + u, q = j + v;
          if (p >= 0 && q >= 0 && p < nx && q < nz) { s += a[q * nx + p]; n++; }
        }
        o[j * nx + i] = s / n;
      }
      a = o;
    }
    this.a = a;
  }
  at(x, z) {
    const fx = clamp((x + this.w.hx) / this.S, 0, this.nx - 1.001), fz = clamp((z + this.w.hz) / this.S, 0, this.nz - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * this.nx + i, a = this.a;
    return sat(((a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + this.nx] * (1 - u) + a[k + this.nx + 1] * u) * v) / 0.8);
  }
}

// ---------------------------------------------------------------- ground

async function buildGround(w, urban, tick) {
  const chunks = new Chunks(false, true);
  const d = w.d, T = d.tile;
  const byTile = new Map();
  for (const t of d.tiles) {
    const k = t[0] * 100 + t[1];
    if (!byTile.has(k)) byTile.set(k, []);
    byTile.get(k).push(t);
  }
  const HIGH = new Set([WALK, GREEN, POOL, YARD, BUILDING]);
  let done = 0;
  for (const list of byTile.values()) {
    const ox = -w.hx + list[0][0] * T, oy = -w.hz + list[0][1] * T;
    const B = chunks.at(ox + 1, -(oy + 1)); B.only = 1;
    const u = Math.round(urban.at(ox + T / 2, -(oy + T / 2)) * 255);
    const high = new Set();
    for (const t of list) {
      if (!HIGH.has(t[2])) continue;
      for (let r = 3; r < t.length; r++) for (let i = 0; i < t[r].length; i += 2) high.add(t[r][i] * 5000 + t[r][i + 1]);
    }
    for (const t of list) {
      const mat = t[2], lift = mat === ROAD || mat === LOT || mat === SAND ? 0 : mat === POOL ? 0.04 : CURB;
      const flat = [], holes = [];
      for (let r = 3; r < t.length; r++) {
        if (r > 3) holes.push(flat.length / 2);
        for (const c of t[r]) flat.push(c / 10);
      }
      const idx = earcut(flat, holes.length ? holes : undefined);
      const seen = new Map();
      const vert = (x, y) => {
        const key = Math.round(x * 1000) * 1000003 + Math.round(y * 1000);
        let i = seen.get(key);
        if (i === undefined) {
          const X = ox + x, Z = -(oy + y), h = w.heightAt(X, Z);
          const gx = w.heightAt(X + 6, Z) - w.heightAt(X - 6, Z), gz = w.heightAt(X, Z + 6) - w.heightAt(X, Z - 6);
          const l = 12 / Math.sqrt(gx * gx + gz * gz + 144);
          i = B.v(X, h + lift, Z, -gx / 12 * l, l, -gz / 12 * l, mat, mat === YARD ? Math.round(urban.at(X, Z) * 255) : u);
          seen.set(key, i);
        }
        return i;
      };
      const emit = (p, n) => {
        const a = vert(p[0], p[1]);
        let b = vert(p[2], p[3]);
        for (let i = 2; i < n; i++) { const c = vert(p[i * 2], p[i * 2 + 1]); if (a !== b && b !== c && a !== c) B.tri(a, b, c); b = c; }
      };
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i] * 2, b = idx[i + 1] * 2, c = idx[i + 2] * 2;
        const cw = (flat[b] - flat[a]) * (flat[c + 1] - flat[a + 1]) - (flat[c] - flat[a]) * (flat[b + 1] - flat[a + 1]) < 0;
        B.only = 2; { const i0 = vert(flat[a], flat[a + 1]), i1 = vert(flat[b], flat[b + 1]), i2 = vert(flat[c], flat[c + 1]); if (cw) B.tri(i0, i2, i1); else B.tri(i0, i1, i2); } B.only = 1;
        if (cw) splitTriangle(flat[a], flat[a + 1], flat[c], flat[c + 1], flat[b], flat[b + 1], emit);
        else splitTriangle(flat[a], flat[a + 1], flat[b], flat[b + 1], flat[c], flat[c + 1], emit);
      }
      if (mat !== ROAD && mat !== LOT && mat !== SAND) continue;
      // kerbs, wherever the street meets something that stands higher
      for (let r = 3; r < t.length; r++) {
        const ring = t[r], left = (area2(ring) > 0) === (r === 3);
        for (let i = 0; i < ring.length; i += 2) {
          const j = (i + 2) % ring.length;
          const ax = ring[i], ay = ring[i + 1], bx = ring[j], by = ring[j + 1];
          if ((ax === bx && (ax === 0 || ax === T * 10)) || (ay === by && (ay === 0 || ay === T * 10))) continue;
          const L = hypot(bx - ax, by - ay);
          if (L < 0.5) continue;
          let nx = -(by - ay) / L, ny = (bx - ax) / L;          // towards the street
          if (!left) { nx = -nx; ny = -ny; }
          if (!(high.has(ax * 5000 + ay) && high.has(bx * 5000 + by))) {
            const c = w.classAt(ox + (ax + bx) / 20 - nx * 1.4, -(oy + (ay + by) / 20 - ny * 1.4));
            if (!HIGH.has(c)) continue;
          }
          splitLine(ax / 10, ay / 10, bx / 10, by / 10, (x0, y0, x1, y1) => {
            const h0 = w.heightAt(ox + x0, -(oy + y0)), h1 = w.heightAt(ox + x1, -(oy + y1));
            const bank = mat === SAND ? 0.55 : 0, fx = bank ? 0 : nx, fy = bank ? 0 : ny, up = bank ? 1 : 0, m = bank ? SAND : CONCRETE;
            const a = B.v(ox + x0 + nx * bank, h0 - 0.02, -(oy + y0 + ny * bank), fx, up, -fy, m), b = B.v(ox + x1 + nx * bank, h1 - 0.02, -(oy + y1 + ny * bank), fx, up, -fy, m);
            const c = B.v(ox + x1, h1 + CURB, -(oy + y1), fx, up, -fy, m), e = B.v(ox + x0, h0 + CURB, -(oy + y0), fx, up, -fy, m);
            B.quad(a, b, c, e);
          });
        }
      }
    }
    // a slightly lower copy of the land, so hairline gaps never show the sky
    const N = T / SC, solid = new Uint8Array(N * N), sheet = (i, j, k, drop) => {
      const x0 = ox + i * SC, y0 = oy + j * SC, s = k * SC;
      const q = [[0, 0], [s, 0], [s, s], [0, s]].map(([a, b]) => B.v(x0 + a, w.heightAt(x0 + a, -(y0 + b)) - drop, -(y0 + b), 0, 1, 0, YARD, u));
      B.quad(q[0], q[1], q[2], q[3]);
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x0 = ox + i * SC, y0 = oy + j * SC;
      if (x0 >= w.hx || y0 >= w.hz) continue;
      let dry = true;
      for (let a = 0; a <= SC && dry; a += 5) for (let b = 0; b <= SC; b += 5) if (w.classAt(clamp(x0 + a, -w.hx + 1, w.hx - 1), clamp(-(y0 + b), -w.hz + 1, w.hz - 1)) === WATER) { dry = false; break; }
      if (dry) { solid[j * N + i] = 1; sheet(i, j, 1, 0.3); }
    }
    B.only = 2;                                              // the same for the far version, deeper because its triangles are larger
    for (let j = 0; j < N; j += 4) for (let i = 0; i < N; i += 4) {
      let all = true; for (let q = 0; q < 16; q++) if (!solid[(j + (q >> 2)) * N + i + (q & 3)]) all = false;
      if (all) sheet(i, j, 4, 1.8); else for (let q = 0; q < 16; q++) if (solid[(j + (q >> 2)) * N + i + (q & 3)]) sheet(i + (q & 3), j + (q >> 2), 1, 1.8);
    }
    B.only = 0;
    done++;
    await tick('Laying the ground', done / byTile.size);
  }
  return chunks;
}

// Sea walls, and beaches that slope into the water.
function buildShore(w, chunks) {
  w.sandShore = new Grid(60);
  for (const s of w.d.shore) {
    const p = [];
    for (let i = 0; i < s.length; i += 2) p.push([s[i] / 10, s[i + 1] / 10]);
    const n = p.length;
    if (n < 2) continue;
    // which side is wet?
    let vote = 0;
    for (let i = 0; i < n - 1; i++) {
      const dx = p[i + 1][0] - p[i][0], dy = p[i + 1][1] - p[i][1], L = hypot(dx, dy) || 1;
      const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
      const a = w.classAt(mx - dy / L * 6, -(my + dx / L * 6)) === WATER, b = w.classAt(mx + dy / L * 6, -(my - dx / L * 6)) === WATER;
      if (a !== b) vote += (a ? 1 : -1) * L;
    }
    const side = vote >= 0 ? 1 : -1;
    const nrm = p.map((_, i) => {
      const a = p[Math.max(i - 1, 0)], b = p[Math.min(i + 1, n - 1)], L = hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / L * side, (b[0] - a[0]) / L * side];
    });
    for (let i = 0; i < n - 1; i++) {
      const L = hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
      const cuts = Math.max(1, Math.ceil(L / 10));
      for (let c = 0; c < cuts; c++) {
        const t0 = c / cuts, t1 = (c + 1) / cuts;
        const ax = lerp(p[i][0], p[i + 1][0], t0), ay = lerp(p[i][1], p[i + 1][1], t0);
        const bx = lerp(p[i][0], p[i + 1][0], t1), by = lerp(p[i][1], p[i + 1][1], t1);
        const l = hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / l * side, ny = (bx - ax) / l * side;
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        const sandy = w.classAt(mx - nx * 6, -(my - ny * 6)) === SAND || w.classAt(mx - nx * 14, -(my - ny * 14)) === SAND;
        const B = chunks.at(mx, -my);
        const ha = w.heightAt(ax, -ay), hb = w.heightAt(bx, -by);
        if (sandy) {
          const na = [lerp(nrm[i][0], nrm[i + 1][0], t0), lerp(nrm[i][1], nrm[i + 1][1], t0)];
          const nb = [lerp(nrm[i][0], nrm[i + 1][0], t1), lerp(nrm[i][1], nrm[i + 1][1], t1)];
          const ring = [0, 14, 30, 58].map((o) => {
            const y = (h) => lerp(h, BED + 0.6, Math.pow(o / 58, 0.8));
            return [B.v(ax + na[0] * o, y(ha), -(ay + na[1] * o), 0, 1, 0, SAND), B.v(bx + nb[0] * o, y(hb), -(by + nb[1] * o), 0, 1, 0, SAND)];
          });
          for (let k = 1; k < ring.length; k++) B.quad(ring[k - 1][0], ring[k - 1][1], ring[k][1], ring[k][0]);
          w.sandShore.addBox(ax, -ay, bx, -by, { ax, az: -ay, bx, bz: -by, ya: ha, yb: hb });
        } else {
          const ta = ha + CURB + 0.12, tb = hb + CURB + 0.12, o = 0.45;
          const V = (x, y, h, n0, n1, n2) => B.v(x, h, -y, n0, n1, n2, CONCRETE);
          B.quad(V(ax, ay, BED - 0.4, nx, 0, -ny), V(bx, by, BED - 0.4, nx, 0, -ny), V(bx, by, tb, nx, 0, -ny), V(ax, ay, ta, nx, 0, -ny));
          B.quad(V(ax, ay, ta, 0, 1, 0), V(bx, by, tb, 0, 1, 0), V(bx - nx * o, by - ny * o, tb, 0, 1, 0), V(ax - nx * o, ay - ny * o, ta, 0, 1, 0));
          B.quad(V(ax - nx * o, ay - ny * o, ha, -nx, 0, ny), V(bx - nx * o, by - ny * o, hb, -nx, 0, ny), V(bx - nx * o, by - ny * o, tb, -nx, 0, ny), V(ax - nx * o, ay - ny * o, ta, -nx, 0, ny));
        }
      }
    }
  }
}

// Piers and jetties: a deck on posts.
function buildPiers(w, chunks) {
  w.pierGrid = new Grid(40);
  for (const r of w.d.piers) {
    const flat = r.map((v) => v / 10), n = flat.length / 2;
    let hi = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < n; i++) {
      hi = Math.max(hi, w.heightAt(flat[i * 2], -flat[i * 2 + 1]));
      x0 = Math.min(x0, flat[i * 2]); x1 = Math.max(x1, flat[i * 2]); y0 = Math.min(y0, flat[i * 2 + 1]); y1 = Math.max(y1, flat[i * 2 + 1]);
    }
    const top = clamp(hi + 0.1, 1.05, 2.2);
    const B = chunks.at((x0 + x1) / 2, -(y0 + y1) / 2);
    const idx = earcut(flat);
    const vs = []; for (let i = 0; i < n; i++) vs.push(B.v(flat[i * 2], top, -flat[i * 2 + 1], 0, 1, 0, WALK, 0));
    const ccw = area2(flat) > 0;
    for (let i = 0; i < idx.length; i += 3) B.tri(vs[idx[i]], vs[idx[i + 1]], vs[idx[i + 2]]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, dx = flat[j * 2] - flat[i * 2], dy = flat[j * 2 + 1] - flat[i * 2 + 1], L = hypot(dx, dy) || 1;
      const nx = (ccw ? dy : -dy) / L, ny = (ccw ? -dx : dx) / L;
      const V = (k, h) => B.v(flat[k * 2], h, -flat[k * 2 + 1], nx, 0, -ny, CONCRETE);
      B.quad(V(i, top - 0.55), V(j, top - 0.55), V(j, top), V(i, top));
      const posts = Math.floor(L / 9);
      B.only = 1; for (let k = 0; k <= posts; k++) { const t = (k + 0.5) / (posts + 1); post(B, flat[i * 2] + dx * t - nx * 0.3, -(flat[i * 2 + 1] + dy * t - ny * 0.3), 0.18, BED - 0.4, top - 0.5); } B.only = 0;
    }
    w.pierGrid.addBox(x0, -y1, x1, -y0, { p: flat, n, top, x0, x1, y0, y1 });
  }
}

function post(B, x, z, r, y0, y1, sides = 5) {
  for (let i = 0; i < sides; i++) {
    const a = i / sides * 6.2832, b = (i + 1) / sides * 6.2832;
    const V = (t, y) => B.v(x + Math.cos(t) * r, y, z + Math.sin(t) * r, Math.cos(t), 0, Math.sin(t), CONCRETE);
    B.quad(V(b, y0), V(a, y0), V(a, y1), V(b, y1));
  }
}

function slab(B, x, z, hx, hz, hy, hw, hl, y0, y1, mat = CONCRETE) {   // a box pointing along (hx, hz)
  const rx = -hz, rz = hx;
  const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + rx * hw * a + hx * hl * b, z + rz * hw * a + hz * hl * b]);
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4], dx = b[0] - a[0], dz = b[1] - a[1], L = hypot(dx, dz);
    const nx = -dz / L, nz = dx / L;
    const V = (p, y) => B.v(p[0], y, p[1], nx, 0, nz, mat);
    B.quad(V(a, y0), V(b, y0), V(b, y1), V(a, y1));
  }
  const top = c.map((p) => B.v(p[0], y1, p[1], 0, 1, 0, mat)), bot = c.map((p) => B.v(p[0], y0, p[1], 0, -1, 0, mat));
  B.quad(top[0], top[1], top[2], top[3]); B.quad(bot[3], bot[2], bot[1], bot[0]);
}

// ---------------------------------------------------------------- bridges and raised streets

// The two edges of a street at each of its points, leaning into bends so pieces meet.
function streetSides(w, e) {
  const n = e.n, p = e.p, L = new Float32Array(n * 2), R = new Float32Array(n * 2);
  const dir = (i) => { const dx = p[i * 3 + 3] - p[i * 3], dz = p[i * 3 + 5] - p[i * 3 + 2], l = hypot(dx, dz) || 1; return [dx / l, dz / l]; };
  const far = (node, me) => {                       // the way a neighbouring street leaves this end
    const N = w.nodes[node];
    if (N.degree !== 2) return null;
    const list = w.touch[node], o = list[0] === me ? list[1] : list[0];
    if (!o || o === me) return null;
    const k = o.a === node ? 0 : o.n - 2, q = o.p;
    let dx = q[k * 3 + 3] - q[k * 3], dz = q[k * 3 + 5] - q[k * 3 + 2];
    if (o.a !== node) { dx = -dx; dz = -dz; }
    const l = hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  };
  for (let i = 0; i < n; i++) {
    let a = i > 0 ? dir(i - 1) : null, b = i < n - 1 ? dir(i) : null;
    if (!a) { const f = far(e.a, e); a = f ? [-f[0], -f[1]] : b; }
    if (!b) b = far(e.b, e) || a;
    let mx = a[0] + b[0], mz = a[1] + b[1];
    const l = hypot(mx, mz);
    if (l < 0.3) { mx = b[0]; mz = b[1]; } else { mx /= l; mz /= l; }
    const k = clamp(1 / Math.max(mx * b[0] + mz * b[1], 0.5), 1, 1.6) * e.w / 2;
    // to the right of travel is (-dz, dx)
    R[i * 2] = p[i * 3] - mz * k; R[i * 2 + 1] = p[i * 3 + 2] + mx * k;
    L[i * 2] = p[i * 3] + mz * k; L[i * 2 + 1] = p[i * 3 + 2] - mx * k;
  }
  return [L, R];
}

function buildDecks(w, chunks) {
  w.touch = w.nodes.map(() => []);
  for (const e of w.edges) { w.touch[e.a].push(e); w.touch[e.b].push(e); }
  const railAt = (x, z, y, me) => {                 // is this spot inside another raised street?
    const near = w.segs.at(x, z);
    if (!near) return false;
    for (const g of near) {
      if (g.e === me || g.skip) continue;
      const p = g.e.p, k = g.i * 3, dx = p[k + 3] - p[k], dz = p[k + 5] - p[k + 2], q = dx * dx + dz * dz || 1e-6;
      const t = clamp(((x - p[k]) * dx + (z - p[k + 2]) * dz) / q, 0, 1);
      if (Math.abs(lerp(p[k + 1], p[k + 4], t) - y) > 1.3) continue;
      if (hypot(x - p[k] - dx * t, z - p[k + 2] - dz * t) < g.e.w / 2 - 0.15) return true;
    }
    return false;
  };
  const joints = new Map();
  for (const e of w.edges) {
    if (!e.raised) continue;
    const [L, R] = streetSides(w, e), p = e.p, mat = e.cls === 7 ? LOT : ROAD;
    let sincePillar = 14;
    for (let i = 0; i < e.n - 1; i++) {
      const e0 = e.el(i), e1 = e.el(i + 1);
      if (!e.up[i]) continue;
      const len = e.at[i + 1] - e.at[i], cuts = Math.max(1, Math.ceil(len / 9));
      const hx = (p[i * 3 + 3] - p[i * 3]) / (len || 1), hz = (p[i * 3 + 5] - p[i * 3 + 2]) / (len || 1);
      for (let c = 0; c < cuts; c++) {
        const t0 = c / cuts, t1 = (c + 1) / cuts;
        const at = (S, t) => [lerp(S[i * 2], S[i * 2 + 2], t), lerp(S[i * 2 + 1], S[i * 2 + 3], t)];
        const l0 = at(L, t0), l1 = at(L, t1), r0 = at(R, t0), r1 = at(R, t1);
        const y0 = lerp(p[i * 3 + 1], p[i * 3 + 4], t0) + 0.01, y1 = lerp(p[i * 3 + 1], p[i * 3 + 4], t1) + 0.01;
        const el = lerp(e0, e1, (t0 + t1) / 2), low = el < 2.3;
        const mx = (l0[0] + r1[0]) / 2, mz = (l0[1] + r1[1]) / 2, B = chunks.at(mx, mz);
        const sl = (y1 - y0) / (len / cuts || 1), up = 1 / Math.sqrt(1 + sl * sl);
        const V = (q, y, m = mat) => B.v(q[0], y, q[1], -hx * sl * up, up, -hz * sl * up, m, 200);
        B.quad(V(r0, y0), V(r1, y1), V(l1, y1), V(l0, y0));
        const wet = w.classAt(mx, mz) === WATER;
        const gnd = wet ? BED - 0.4 : w.heightAt(mx, mz) - 0.6;
        const under0 = low && !wet ? gnd : y0 - 1.0, under1 = low && !wet ? gnd : y1 - 1.0;
        const D = (q, y) => B.v(q[0], y, q[1], 0, -1, 0, CONCRETE);
        B.only = 1; if (!low || wet) B.quad(D(l0, under0), D(l1, under1), D(r1, under1), D(r0, under0)); B.only = 0;
        for (const [a, b, s] of [[l0, l1, -1], [r0, r1, 1]]) {
          const nx = -hz * s, nz = hx * s, ty0 = y0 + 0.82, ty1 = y1 + 0.82, o = 0.26;
          const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], my = (y0 + y1) / 2;
          const open = railAt(mid[0] + nx * 0.5, mid[1] + nz * 0.5, my, e) || railAt(a[0] + nx * 0.4, a[1] + nz * 0.4, y0, e) || railAt(b[0] + nx * 0.4, b[1] + nz * 0.4, y1, e);
          const W = (q, k, y, n0, n1, n2) => B.v(q[0] + nx * k, y, q[1] + nz * k, n0, n1, n2, CONCRETE);
          const t = open || el < 1.05 ? 0 : 1;           // no walls at the foot of a ramp, so it is easy to enter
          B.quad(W(a, t * o, under0, nx, 0, nz), W(b, t * o, under1, nx, 0, nz), W(b, t * o, t ? ty0 + (ty1 - ty0) : y1, nx, 0, nz), W(a, t * o, t ? ty0 : y0, nx, 0, nz));
          if (t) {
            B.only = 1;
            B.quad(W(a, 0, y0, -nx, 0, -nz), W(b, 0, y1, -nx, 0, -nz), W(b, 0, ty1, -nx, 0, -nz), W(a, 0, ty0, -nx, 0, -nz));
            B.quad(W(a, 0, ty0, 0, 1, 0), W(b, 0, ty1, 0, 1, 0), W(b, o, ty1, 0, 1, 0), W(a, o, ty0, 0, 1, 0));
            B.only = 0;
            w.walls.addBox(a[0], a[1], b[0], b[1], { b: { top: Math.max(y0, y1) + 0.9, bottom: Math.min(y0, y1) - 0.9, rail: true }, ax: a[0], az: a[1], bx: b[0], bz: b[1] });
          }
        }
        sincePillar += len / cuts;
        if (!low && sincePillar > 26) {
          const cy = (y0 + y1) / 2 - 1.0;
          const clear = (x, z) => { const near = w.segs.at(x, z); if (near) for (const g of near) { if (g.skip || g.e === e) continue; const q = g.e.p, k = g.i * 3, dx = q[k + 3] - q[k], dz = q[k + 5] - q[k + 2], Q = dx * dx + dz * dz || 1e-6, t = clamp(((x - q[k]) * dx + (z - q[k + 2]) * dz) / Q, 0, 1); if (lerp(q[k + 1], q[k + 4], t) < cy && hypot(x - q[k] - dx * t, z - q[k + 2] - dz * t) < g.e.w / 2 + 1) return false; } return true; };
          const legs = e.w > 11 ? [-e.w * 0.28, e.w * 0.28] : [0];
          let built = false;
          for (const o of legs) {
            const X = mx - hz * o, Z = mz + hx * o;
            if (!clear(X, Z)) continue;
            slab(B, X, Z, hx, hz, 0, 0.75, 0.6, gnd, cy);
            for (const [ax, az, bx, bz] of [[-1, -1, 1, 1], [-1, 1, 1, -1]]) {
              const q = 0.75;
              w.walls.addBox(X + ax * q, Z + az * q, X + bx * q, Z + bz * q, { b: { top: cy, bottom: gnd }, ax: X + ax * q, az: Z + az * q, bx: X + bx * q, bz: Z + bz * q });
            }
            built = true;
          }
          if (built) { slab(B, mx, mz, hx, hz, 0, e.w / 2 - 0.3, 0.7, cy - 0.7, cy + 0.02); sincePillar = 0; }
        }
      }
    }
    for (const n of [e.a, e.b]) if (w.nodes[n].el >= 0.35) joints.set(n, Math.max(joints.get(n) || 0, e.w / 2));
  }
  // fill the little wedges where raised streets meet
  for (const [n, r] of joints) {
    const N = w.nodes[n];
    if (N.degree < 3) continue;
    const B = chunks.at(N.x, N.z), c = B.v(N.x, N.y + 0.005, N.z, 0, 1, 0, ROAD, 200);
    const ring = [], on = (x, z) => { w.floorAt(x, z, N.y + 0.4); return Math.abs(w.deck - N.y) < 1.5 ? w.deck : N.y; };   // it slopes with the streets
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28319, x = N.x + Math.cos(a) * r * 0.98, z = N.z + Math.sin(a) * r * 0.98; ring.push(B.v(x, on(x, z) + 0.005, z, 0, 1, 0, ROAD, 200)); }
    for (let i = 0; i < 12; i++) B.tri(c, ring[(i + 1) % 12], ring[i]);
  }
}

// The elevated trains that run through downtown.
function buildRails(w, chunks) {
  w.railLines = [];
  for (const r of w.d.rails) {
    const p = []; for (let i = 0; i < r.length; i += 2) p.push([r[i] / 10, -r[i + 1] / 10]);
    const pts = [[p[0][0], p[0][1]]];
    for (let i = 1; i < p.length; i++) {
      const L = hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]), n = Math.max(1, Math.ceil(L / 14));
      for (let k = 1; k <= n; k++) pts.push([lerp(p[i - 1][0], p[i][0], k / n), lerp(p[i - 1][1], p[i][1], k / n)]);
    }
    const y = pts.map(([x, z]) => Math.max(w.classAt(x, z) === WATER ? 1 : w.heightAt(x, z), 0.5) + 8.2);
    for (let s = 0; s < 6; s++) for (let i = 1; i < y.length - 1; i++) y[i] = (y[i - 1] + y[i] * 2 + y[i + 1]) / 4;
    let len = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = hypot(bx - ax, bz - az) || 1, hx = (bx - ax) / L, hz = (bz - az) / L;
      const B = chunks.at(ax, az), o = 1.55;
      const V = (x, yy, z, n0, n1, n2) => B.v(x, yy, z, n0, n1, n2, CONCRETE);
      for (const s of [-1, 1]) {
        const rx = -hz * o * s, rz = hx * o * s;
        B.quad(V(ax + rx, y[i] - 1.2, az + rz, rx / o, 0, rz / o), V(bx + rx, y[i + 1] - 1.2, bz + rz, rx / o, 0, rz / o), V(bx + rx, y[i + 1] + 0.35, bz + rz, rx / o, 0, rz / o), V(ax + rx, y[i] + 0.35, az + rz, rx / o, 0, rz / o));
      }
      const R = [-hz * o, hx * o];
      B.quad(V(ax + R[0], y[i], az + R[1], 0, 1, 0), V(bx + R[0], y[i + 1], bz + R[1], 0, 1, 0), V(bx - R[0], y[i + 1], bz - R[1], 0, 1, 0), V(ax - R[0], y[i], az - R[1], 0, 1, 0));
      B.quad(V(ax - R[0], y[i] - 1.2, az - R[1], 0, -1, 0), V(bx - R[0], y[i + 1] - 1.2, bz - R[1], 0, -1, 0), V(bx + R[0], y[i + 1] - 1.2, bz + R[1], 0, -1, 0), V(ax + R[0], y[i] - 1.2, az + R[1], 0, -1, 0));
      len += L;
      if (len > 27 && w.classAt(ax, az) !== ROAD) { slab(B, ax, az, hx, hz, 0, 0.6, 0.6, w.classAt(ax, az) === WATER ? BED : w.heightAt(ax, az) - 0.4, y[i] - 1.15); len = 0; }
    }
    const at = [0]; for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    w.railLines.push({ pts, y, at, len: at[at.length - 1] });
  }
}

// ---------------------------------------------------------------- paint on the street

function buildPaint(w) {
  const chunks = new Chunks(false), up = 0.022;
  const yOf = (e, i, t, x, z) => (e.up[i] ? lerp(e.p[i * 3 + 1], e.p[i * 3 + 4], t) + 0.012 : w.heightAt(x, z)) + up;
  const at = (e, s, o) => {                         // a point s metres along and o metres to the right
    let i = 0; while (i < e.n - 2 && e.at[i + 1] < s) i++;
    const L = e.at[i + 1] - e.at[i] || 1, t = clamp((s - e.at[i]) / L, 0, 1), k = i * 3, p = e.p;
    const hx = (p[k + 3] - p[k]) / L, hz = (p[k + 5] - p[k + 2]) / L;
    const x = lerp(p[k], p[k + 3], t) - hz * o, z = lerp(p[k + 2], p[k + 5], t) + hx * o;
    return { x, z, y: yOf(e, i, t, x, z), hx, hz, i };
  };
  const strip = (e, s0, s1, o, wid, mat) => {
    const a = at(e, s0, o - wid / 2), b = at(e, s0, o + wid / 2), c = at(e, s1, o + wid / 2), d = at(e, s1, o - wid / 2);
    const B = chunks.at(a.x, a.z), V = (q) => B.v(q.x, q.y, q.z, 0, 1, 0, mat);
    B.quad(V(b), V(c), V(d), V(a));
  };
  const line = (e, s0, s1, o, wid, mat) => {
    // follow every bend, and never leap more than 12 m at once
    const stops = [s0]; for (let i = 1; i < e.n - 1; i++) if (e.at[i] > s0 + 0.5 && e.at[i] < s1 - 0.5) stops.push(e.at[i]);
    stops.push(s1);
    for (let i = 1; i < stops.length; i++) { const n = Math.max(1, Math.ceil((stops[i] - stops[i - 1]) / 12)); for (let k = 0; k < n; k++) strip(e, lerp(stops[i - 1], stops[i], k / n), lerp(stops[i - 1], stops[i], (k + 1) / n), o, wid, mat); }
  };
  const gap = (n, e) => {
    const N = w.nodes[n];
    if (N.degree < 3) return 0;
    let m = 0; for (const o of w.touch[n]) if (o !== e && o.cls !== 7) m = Math.max(m, o.w / 2 + 1.2);
    return m;
  };
  for (const e of w.edges) {
    if (e.cls === 7 || e.len < 6) continue;
    const g0 = gap(e.a, e), g1 = gap(e.b, e), s0 = g0, s1 = e.len - g1;
    if (s1 - s0 < 4) continue;
    const lw = e.w / e.lanes, big = e.cls <= 4;
    if (!e.one && e.cls <= 5) { line(e, s0, s1, -0.14, 0.11, PAINT_Y); line(e, s0, s1, 0.14, 0.11, PAINT_Y); }
    if (e.one && e.cls <= 3) { line(e, s0, s1, -e.w / 2 + 0.4, 0.12, PAINT_Y); line(e, s0, s1, e.w / 2 - 0.4, 0.12, PAINT_W); }
    if (!e.one && big) { line(e, s0, s1, -e.w / 2 + 0.4, 0.12, PAINT_W); line(e, s0, s1, e.w / 2 - 0.4, 0.12, PAINT_W); }
    for (let l = 1; l < e.lanes; l++) {
      const o = -e.w / 2 + l * lw;
      if (!e.one && Math.abs(o) < lw * 0.4) continue;
      for (let s = Math.ceil(s0 / 12) * 12; s + 3 < s1; s += 12) strip(e, s, s + 3, o, 0.13, PAINT_W);
    }
    // stop lines before lights
    if (w.nodes[e.b].signal && g1 > 0) { const a = e.one ? -e.w / 2 + 0.3 : 0.25; strip(e, s1 - 3.4, s1 - 2.9, (a + e.w / 2 - 0.3) / 2, e.w / 2 - 0.3 - a, PAINT_W); }
    if (w.nodes[e.a].signal && g0 > 0 && !e.one) strip(e, s0 + 2.9, s0 + 3.4, (-e.w / 2 + 0.3 - 0.25) / 2, e.w / 2 - 0.55, PAINT_W);
  }
  // zebra crossings
  const c = w.d.crossings;
  for (let i = 0; i < c.length; i += 2) {
    const r = w.nearestRoad(c[i] / 10, -c[i + 1] / 10, 7, (e) => e.cls !== 7 && e.cls > 0);
    if (!r) continue;
    const s = clamp(r.s, 1.5, r.e.len - 1.5), n = Math.floor((r.e.w - 0.6) / 1.05);
    if (r.e.len < 3.2) continue;
    for (let k = 0; k < n; k++) strip(r.e, s - 1.4, s + 1.4, -r.e.w / 2 + 0.7 + k * 1.05, 0.5, PAINT_W);
  }
  return chunks;
}

// ---------------------------------------------------------------- buildings

const hex = (s) => s.split(' ').map((c) => [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)]);
const WALLS = {
  [KIND.HOUSE]: hex('f2e6cf f5efe2 ecd9b0 e9c9a4 dfe7df f0d9cc cfe0e2 f3e3b3 e6d2c4 ffffff d9dccb f0c8b4'),
  [KIND.SHOP]: hex('e8dfcf d8cdbb f0ece2 d2b48f cbb7a6 b9c4c4 e9cda5 c77c5e dfe6e6 a8a297 f4e2bd d9a78c'),
  [KIND.FLATS]: hex('f0e8d8 efe0c6 e7d3bb f4f1ea dfe5e4 ecd3c4 d7cdbd f3e6c4 cfdad8'),
  [KIND.CONDO]: hex('f3f1ec ffffff e7e3da dfe3e4 ece4d4 d9d4ca'),
  [KIND.OFFICE]: hex('b9bcbd 8f979c d4d0c8 a7aeb2 6d757b c9c1b4'),
  [KIND.DECO]: hex('fbf7ef fde3dc f9d7de d8efe9 fbf0c8 dfe9f7 f6e3f1 ffffff fce6c9 cfe9ee'),
  [KIND.SHED]: hex('b9bdbd cfc9bb a6b0b3 d8d4c8 8e9da3'),
  [KIND.GARAGE]: hex('cfcac0 bdb9b0 dedad2'),
  [KIND.LIFEGUARD]: hex('ff9fb0'), [KIND.CANOPY]: hex('dcdcd6 c8cccc'),
  [KIND.CIVIC]: hex('e9e2d2 dcd3c2 f0ebdf c9c2b5'),
};
const ROOFS = hex('b9b4aa d6d2c8 9d9a93 c4c0b6 e4e1d9');
const TILE_COLS = hex('b5573a c46a45 a84a34 9a5a44 d08a62 8d8a86 e6e0d6 b96f4f');
const NEONS = hex('ff2f8e 22d9ff ff7a2f 8b5bff 2fffc3 ffd23f ff3a3a');
const FLOOR_H = { 0: 3.0, 1: 3.9, 2: 3.1, 3: 3.15, 4: 3.9, 5: 3.5, 6: 6, 7: 3.1, 8: 3, 9: 4, 10: 4.2 };
const BAY = { 0: 3.0, 1: 3.4, 2: 3.2, 3: 3.9, 4: 1.7, 5: 2.6, 6: 7, 7: 5, 8: 3, 9: 4, 10: 3.3 };

function minRect(p, n) {                            // the tightest box around a footprint
  let best = null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, dx = p[j * 2] - p[i * 2], dz = p[j * 2 + 1] - p[i * 2 + 1], L = hypot(dx, dz);
    if (L < 1) continue;
    const ux = dx / L, uz = dz / L;
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (let k = 0; k < n; k++) { const a = p[k * 2] * ux + p[k * 2 + 1] * uz, b = -p[k * 2] * uz + p[k * 2 + 1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  if (best && best.b1 - best.b0 > best.a1 - best.a0) {   // the long way first
    const { ux, uz, a0, a1, b0, b1 } = best;
    Object.assign(best, { ux: -uz, uz: ux, a0: b0, a1: b1, b0: -a1, b1: -a0 });
  }
  return best;
}

async function buildBuildings(w, tick) {
  const chunks = new Chunks(true, true);             // small parts (B.only = 1) are left out when far away
  w.neon = [];                                       // glowing lines that light the pavement
  w.shopfronts = [];
  w.masts = [];
  const wyn = { x: -2600, z: -2350, r: 950 };        // the mural district
  let done = 0;
  for (const b of w.buildings) {
    if (++done % 500 === 0) await tick('Raising the buildings', done / w.buildings.length);
    if (b.kind === KIND.LIFEGUARD) continue;
    const B = chunks.at(b.x, b.z), n = b.n, p = b.p, k = b.kind;
    const r1 = hash(b.id, 1), r2 = hash(b.id, 2), r3 = hash(b.id, 3), seed = Math.floor(r1 * 250);
    const col = WALLS[k][Math.floor(r2 * WALLS[k].length)], h = b.h - b.min;
    let area = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; }
    area = Math.abs(area) / 2;
    const floors = clamp(Math.round(h / FLOOR_H[k]), 1, 110);
    const rect = k === KIND.HOUSE && area < 520 ? minRect(p, n) : null;
    const pitched = rect && area / rect.area > 0.74 && h < 9.5 && r3 < 0.86;
    const rise = pitched ? clamp((rect.b1 - rect.b0) * 0.23, 0.7, 2.3) : 0;
    const lip = b.lip;
    const top = pitched ? Math.max(b.top - rise * 0.6, b.base + 2.5) : b.top;
    const y0 = b.bottom, v0 = (y0 - (b.min ? b.bottom : b.base)) / h * floors, v1 = pitched ? floors * 0.999 : floors;
    const mural = (k === KIND.SHOP || k === KIND.SHED) && hypot(b.x - wyn.x, b.z - wyn.z) < wyn.r && r3 < 0.6 ? 1 : 0;
    const type = k === KIND.CANOPY ? PLAIN : k;
    let u = Math.floor(r1 * 40);
    b.front = null;
    let bestFront = 0;
    if (k === KIND.CANOPY) {                         // a roof on posts
      const t = b.top, idx = earcut(p);
      for (const [y, s] of [[t, 1], [t - 0.5, -1]]) { const vs = []; for (let i = 0; i < n; i++) vs.push(B.info(B.v(p[i * 2], y, p[i * 2 + 1], 0, s, 0, col[0], col[1], col[2]), PLAIN, seed, 1, 0, 0)); for (let i = 0; i < idx.length; i += 3) face(B, p, vs, idx[i], idx[i + 1], idx[i + 2], s); }
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; wall(B, p, i, j, t - 0.5, t, col, PLAIN, seed, 1, 0, 0, 0, 1); if (i % Math.ceil(n / 8) === 0) boxAt(B, p[i * 2] * 0.94 + b.x * 0.06, (b.base + t) / 2, p[i * 2 + 1] * 0.94 + b.z * 0.06, 0.16, (t - b.base) / 2, 0.16, 1, 0, [150, 150, 150], PLAIN, seed); }
      continue;
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, L = hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]);
      if (L < 0.05) continue;
      const bays = L < 1.3 ? 0 : Math.max(1, Math.round(L / BAY[k]));
      wall(B, p, i, j, y0, top, col, type, seed, floors, u, u + bays, v0, v1, mural);
      u += bays + (bays ? 0 : 1);
      // which walls face a street?
      if (L > 5 && (k === KIND.SHOP || k === KIND.DECO || k === KIND.FLATS || k === KIND.CONDO || k === KIND.OFFICE || k === KIND.CIVIC)) {
        const mx = (p[i * 2] + p[j * 2]) / 2, mz = (p[i * 2 + 1] + p[j * 2 + 1]) / 2;
        const nx = -(p[j * 2 + 1] - p[i * 2 + 1]) / L, nz = (p[j * 2] - p[i * 2]) / L;
        const road = w.nearestRoad(mx + nx * 6, mz + nz * 6, 15, (e) => e.cls > 1 && e.cls < 7);
        if (road && (road.x - mx) * nx + (road.z - mz) * nz > 2 && Math.abs(road.y - b.base) < 3) {
          const f = { ax: p[i * 2], az: p[i * 2 + 1], bx: p[j * 2], bz: p[j * 2 + 1], L, nx, nz, mx, mz };
          if (L > bestFront) { bestFront = L; b.front = f; }
          if (b.min < 1) { B.only = 1; dress(w, B, b, f, k, seed, floors, h, top, r2, r3); B.only = 0; }
        }
      }
    }
    // seen from below: the underside, and pillars where they are not in anybody's way
    B.only = 1;
    if (b.min > 2.4 && b.min < 16) {
      const idx = earcut(p), vs = []; for (let i = 0; i < n; i++) vs.push(B.info(B.v(p[i * 2], y0, p[i * 2 + 1], 0, -1, 0, 128, 131, 134), PLAIN, seed, 1, 0, 0));
      for (let i = 0; i < idx.length; i += 3) face(B, p, vs, idx[i], idx[i + 1], idx[i + 2], -1);
      if (b.over) for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, dx = p[j * 2] - p[i * 2], dz = p[j * 2 + 1] - p[i * 2 + 1], L = hypot(dx, dz); if (L < 2.5) continue;
        const flip = within(p, n, p[i * 2] + dx / 2 + dz / L * 0.6, p[i * 2 + 1] + dz / 2 - dx / L * 0.6) ? 1 : -1;
        for (let q = 1, last = -9; q < L - 0.6; q += 0.5) {
          if (q - last < 8) continue; const X = p[i * 2] + dx * q / L + dz / L * 0.6 * flip, Z = p[i * 2 + 1] + dz * q / L - dx / L * 0.6 * flip;
          const g = w.nearestRoad(X, Z, 16, (e) => e.cls <= 7); if (g && g.d < g.e.w / 2 + 0.55) continue; last = q;
          const gnd = w.heightAt(X, Z) - 0.4; boxAt(B, X, (gnd + y0) / 2, Z, 0.38, (y0 - gnd) / 2, 0.38, dx / L, dz / L, [172, 172, 168], PLAIN, seed);
          solid(w, [[X - 0.38, Z - 0.38], [X + 0.38, Z - 0.38], [X + 0.38, Z + 0.38], [X - 0.38, Z + 0.38]], gnd, y0);
        }
      }
    }
    B.only = 0;
    // the roof
    if (pitched) hipRoof(B, rect, top, rise, TILE_COLS[Math.floor(r3 * 97) % TILE_COLS.length], seed);
    else {
      const idx = earcut(p), ry = top - lip, rc = ROOFS[Math.floor(r3 * 31) % ROOFS.length];
      const vs = []; for (let i = 0; i < n; i++) vs.push(B.info(B.v(p[i * 2], ry, p[i * 2 + 1], 0, 1, 0, rc[0], rc[1], rc[2]), ROOF, seed, floors, p[i * 2], p[i * 2 + 1]));
      for (let i = 0; i < idx.length; i += 3) face(B, p, vs, idx[i], idx[i + 1], idx[i + 2], 1);
      // machinery: air conditioning is never far away here
      if (area > 90 && k !== KIND.HOUSE) {
        const R = rng(b.id + 11), count = clamp(Math.round(area / 260), 1, 7); B.only = 1;
        for (let i = 0; i < count; i++) {
          const a = Math.floor(R() * n), t = 0.25 + R() * 0.55, x = lerp(p[a * 2], b.x, t), z = lerp(p[a * 2 + 1], b.z, t);
          if (!within(p, n, x, z)) continue;
          const s = 0.8 + R() * 1.4, hh = 0.5 + R() * 0.7;
          boxAt(B, x, ry + hh, z, s, hh, s * (0.6 + R() * 0.6), Math.cos(r1 * 6.28), Math.sin(r1 * 6.28), [176, 176, 172], PLAIN, seed);
        }
        B.only = 0;
        if (h > 42 && !b.min || h > 60) {
          const rr = minRect(p, n), cx = b.x, cz = b.z; let q = Math.sqrt(area) * 0.24;
          // the plant room keeps clear of the edge, whatever the shape of the tower
          const plan = (g) => rr && [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [cx + rr.ux * q * g * i - rr.uz * q * 0.7 * g * j, cz + rr.uz * q * g * i + rr.ux * q * 0.7 * g * j]), fits = () => { const c = plan(1.22); return c && c.every(([x, z], i) => within(p, n, x, z) && within(p, n, (x + c[(i + 1) % 4][0]) / 2, (z + c[(i + 1) % 4][1]) / 2)); };
          while (q > 2.5 && !fits()) q *= 0.88;
          if (rr && within(p, n, cx, cz) && fits()) {
            const hh = 2.4 + r2 * 4;
            boxAt(B, cx, ry + hh, cz, q, hh, q * 0.7, rr.ux, rr.uz, col, PLAIN, seed); solid(w, plan(1), ry, ry + hh * 2);
            if (h > 85) {
              const m = 7 + r1 * 16; boxAt(B, cx, ry + hh * 2 + m / 2, cz, 0.16, m / 2, 0.16, 1, 0, [190, 190, 190], PLAIN, seed);
              w.masts.push({ x: cx, y: ry + hh * 2 + m, z: cz });
            }
          }
        }
      }
    }
  }
  return chunks;
}

// Something on a roof that can be walked into and landed on.
function solid(w, c, bottom, top) {
  const xs = c.map((q) => q[0]), zs = c.map((q) => q[1]), b = { p: new Float32Array(c.flat()), n: c.length, top, bottom, deck: top, lip: 0, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  w.roofs.addBox(b.x0, b.z0, b.x1, b.z1, b); for (let i = 0; i < c.length; i++) { const [ax, az] = c[i], [bx, bz] = c[(i + 1) % c.length]; w.walls.addBox(ax, az, bx, bz, { b, ax, az, bx, bz }); }
}

// Add a flat triangle the right way round: s is 1 to face up, -1 to face down.
function face(B, p, vs, a, c, e, s) {
  const up = (p[c * 2] - p[a * 2]) * -(p[e * 2 + 1] - p[a * 2 + 1]) - (p[e * 2] - p[a * 2]) * -(p[c * 2 + 1] - p[a * 2 + 1]) > 0;
  if (up === s > 0) B.tri(vs[a], vs[c], vs[e]); else B.tri(vs[a], vs[e], vs[c]);
}

function wall(B, p, i, j, y0, y1, col, type, seed, floors, u0, u1, v0, v1, flag = 0) {
  const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], L = hypot(bx - ax, bz - az) || 1;
  const nx = -(bz - az) / L, nz = (bx - ax) / L;
  const V = (x, y, z, u, v) => B.info(B.v(x, y, z, nx, 0, nz, col[0], col[1], col[2], flag), type, seed, floors, u, v);
  B.quad(V(ax, y0, az, u0, v0), V(bx, y0, bz, u1, v0), V(bx, y1, bz, u1, v1), V(ax, y1, az, u0, v1));
}

function boxAt(B, x, y, z, hw, hh, hl, ux, uz, col, type, seed, floors = 1) {
  const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + ux * hw * a - uz * hl * b, z + uz * hw * a + ux * hl * b]);
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4], dx = b[0] - a[0], dz = b[1] - a[1], L = hypot(dx, dz) || 1, nx = dz / L, nz = -dx / L;
    const V = (q, yy) => B.info(B.v(q[0], yy, q[1], nx, 0, nz, col[0], col[1], col[2]), type, seed, floors, 0, 0);
    B.quad(V(b, y - hh), V(a, y - hh), V(a, y + hh), V(b, y + hh));
  }
  const cap = (yy, s) => c.map((q) => B.info(B.v(q[0], yy, q[1], 0, s, 0, col[0], col[1], col[2]), type, seed, floors, 0, 0));
  const t = cap(y + hh, 1), u = cap(y - hh, -1);
  B.quad(t[3], t[2], t[1], t[0]); B.quad(u[0], u[1], u[2], u[3]);
}

function hipRoof(B, r, y, rise, col, seed) {
  const o = 0.55, a0 = r.a0 - o, a1 = r.a1 + o, b0 = r.b0 - o, b1 = r.b1 + o;
  const at = (a, b) => [a * r.ux - b * r.uz, a * r.uz + b * r.ux];
  const half = (b1 - b0) / 2, in_ = Math.min(half, (a1 - a0) / 2 - 0.05), bm = (b0 + b1) / 2;
  const P = [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)], R = [at(a0 + in_, bm), at(a1 - in_, bm)];
  const slope = Math.hypot(half, rise), ny = half / slope, ns = rise / slope;
  const ye = y - 0.12;
  const V = (q, yy, a, b, v) => { const nx = (a * r.ux - b * r.uz) * ns, nz = (a * r.uz + b * r.ux) * ns; return B.info(B.v(q[0], yy, q[1], nx, ny, nz, col[0], col[1], col[2]), TILES, seed, 1, 0, v); };
  B.quad(V(P[1], ye, 0, -1, 0), V(P[0], ye, 0, -1, 0), V(R[0], y + rise, 0, -1, slope), V(R[1], y + rise, 0, -1, slope));
  B.quad(V(P[3], ye, 0, 1, 0), V(P[2], ye, 0, 1, 0), V(R[1], y + rise, 0, 1, slope), V(R[0], y + rise, 0, 1, slope));
  B.tri(V(P[0], ye, -1, 0, 0), V(P[3], ye, -1, 0, 0), V(R[0], y + rise, -1, 0, slope));
  B.tri(V(P[2], ye, 1, 0, 0), V(P[1], ye, 1, 0, 0), V(R[1], y + rise, 1, 0, slope));
  const s = P.map((q) => B.info(B.v(q[0], ye - 0.02, q[1], 0, -1, 0, 235, 230, 220), PLAIN, seed, 1, 0, 0));
  B.only = 1; B.quad(s[0], s[1], s[2], s[3]); B.only = 0;
}

// Awnings, ledges and neon on walls that face a street.
function dress(w, B, b, f, k, seed, floors, h, top, r2, r3) {
  const ux = (f.bx - f.ax) / f.L, uz = (f.bz - f.az) / f.L, fh = h / floors;
  const at = (t, o) => [lerp(f.ax, f.bx, t) + f.nx * o, lerp(f.az, f.bz, t) + f.nz * o];
  if (k === KIND.SHOP && r3 < 0.62 && f.L > 7) {
    const n = Math.floor(f.L / 7);
    for (let i = 0; i < n; i++) {
      if (hash(b.id * 7 + i, 5) < 0.35) continue;
      const [x, z] = at((i + 0.5) / n, 0.75), c = NEONS[Math.floor(hash(b.id, i + 9) * NEONS.length)].map((v) => 60 + v * 0.55);
      boxAt(B, x, b.base + fh * 0.72, z, f.L / n * 0.42, 0.06, 0.75, ux, uz, c, PLAIN, seed);
    }
  }
  if (k === KIND.SHOP || k === KIND.DECO) w.shopfronts.push({ x: f.mx + f.nx * 2.2, z: f.mz + f.nz * 2.2, L: f.L, ux, uz, warm: r3, y: b.base });
  if (k === KIND.DECO && f.L > 7) {
    const [mx, mz] = at(0.5, 0.28), neon = NEONS[Math.floor(r2 * 53) % NEONS.length];
    for (let i = 1; i <= Math.min(floors, 9); i++) boxAt(B, mx, b.base + i * fh - 0.18, mz, f.L / 2 - 0.4, 0.09, 0.32, ux, uz, [250, 246, 238], PLAIN, seed);
    boxAt(B, mx + f.nx * 0.12, top - 0.42, mz + f.nz * 0.12, f.L / 2 - 0.5, 0.055, 0.055, ux, uz, neon, NEON, seed);
    if (floors >= 2 && r3 < 0.55) {
      const [fx, fz] = at(0.5, 0.5), fin = Math.min(3.4, h * 0.3);
      boxAt(B, fx, b.base + h * 0.55 + fin / 2, fz, 0.42, h * 0.45 + fin / 2, 0.55, ux, uz, [252, 250, 244], PLAIN, seed);
      for (const s of [-1, 1]) boxAt(B, fx + ux * 0.46 * s + f.nx * 0.5, b.base + h * 0.6 + fin / 2, fz + uz * 0.46 * s + f.nz * 0.5, 0.05, h * 0.38 + fin / 2, 0.05, ux, uz, neon, NEON, seed);
    }
    if (r3 > 0.3) boxAt(B, mx + f.nx * 0.12, b.base + fh - 0.42, mz + f.nz * 0.12, f.L / 2 - 0.5, 0.045, 0.045, ux, uz, NEONS[(Math.floor(r2 * 53) + 2) % NEONS.length], NEON, seed);
    w.neon.push({ x: f.mx + f.nx * 3, z: f.mz + f.nz * 3, L: f.L, ux, uz, c: neon, y: b.base });
  }
}

// ---------------------------------------------------------------- past the edge of the map

function buildBeyond(w, ground, buildings) {
  const G = ground.at(0, 1e5), far = 5200, S = 25;
  const land = (x0, z0, x1, z1) => { const V = (x, z) => G.v(x, 1.2, z, 0, 1, 0, YARD, 60); G.quad(V(x0, z1), V(x1, z1), V(x1, z0), V(x0, z0)); };
  land(-w.hx - far, -w.hz - far, -w.hx, w.hz + far);
  const R = rng(77), H = (x) => w.classAt(clamp(x, -w.hx + 2, w.hx - 2), 0);
  void H;
  for (const s of [-1, 1]) {
    let run = null;
    for (let x = -w.hx; x < w.hx; x += S) {
      const dry = w.classAt(x + S / 2, s * (w.hz - 6)) !== WATER;
      if (dry && run === null) run = x;
      if ((!dry || x + S >= w.hx) && run !== null) { const a = s < 0 ? -w.hz - far : w.hz, b = s < 0 ? -w.hz : w.hz + far; land(run, a, x + (dry ? S : 0), b); run = null; }
    }
  }
  const put = (x, z, big) => {
    const W = 7 + R() * 13, L = 7 + R() * 16, tall = big && R() < 0.16;
    const h = tall ? 30 + R() * 90 : 4 + R() * R() * 14, k = tall ? KIND.CONDO : R() < 0.6 ? KIND.HOUSE : KIND.FLATS;
    const col = WALLS[k][Math.floor(R() * WALLS[k].length)], B = buildings.at(x, z), a = (R() - 0.5) * 0.05, ux = Math.cos(a), uz = Math.sin(a), seed = Math.floor(R() * 250);
    const c = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([i, j]) => [x + ux * W * i - uz * L * j, z + uz * W * i + ux * L * j]).flat();
    const fl = Math.max(1, Math.round(h / 3.1));
    let u = 0;
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, len = hypot(c[j * 2] - c[i * 2], c[j * 2 + 1] - c[i * 2 + 1]), b = Math.round(len / 3.6); wall(B, c, i, j, 0.4, 1.2 + h, col, k, seed, fl, u, u + b, 0, fl); u += b; }
    const rc = ROOFS[Math.floor(R() * ROOFS.length)], vs = [0, 1, 2, 3].map((i) => B.info(B.v(c[i * 2], 1.2 + h, c[i * 2 + 1], 0, 1, 0, rc[0], rc[1], rc[2]), ROOF, seed, fl, 0, 0));
    B.quad(vs[0], vs[1], vs[2], vs[3]);
  };
  for (const s of [-1, 1]) for (let x = -w.hx + 30; x < w.hx; x += 62) {
    if (w.classAt(x, s * (w.hz - 6)) === WATER || w.classAt(x + 30, s * (w.hz - 6)) === WATER) continue;
    const coast = w.classAt(clamp(x + 260, -w.hx, w.hx - 5), s * (w.hz - 6)) === WATER || w.classAt(x - 260, s * (w.hz - 6)) === WATER;
    for (let d = 45; d < 2300; d += 48 + d * 0.02) if (R() < 0.8) put(x + (R() - 0.5) * 18, s * (w.hz + d), coast);
  }
  for (let z = -w.hz - 900; z < w.hz + 900; z += 58) for (let d = 45; d < 2000; d += 58 + d * 0.03) if (R() < 0.75) put(-w.hx - d, z + (R() - 0.5) * 16, false);
}

// ---------------------------------------------------------------- textures the shaders read

function bakeTextures(w) {
  const half = (v) => THREE.DataUtils.toHalfFloat(clamp(v, -100, 1000));
  const g = new Uint16Array(w.H.length); for (let i = 0; i < g.length; i++) g[i] = half(w.H[i]);
  const tex = (data, nx, nz) => {
    const t = new THREE.DataTexture(data, nx, nz, THREE.RedFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.unpackAlignment = 2; t.needsUpdate = true;
    return t;
  };
  U.uGround.value = tex(g, w.gnx, w.gnz);
  const P = w.pulse; U.uFlood.value = tex(new Uint16Array(P.R.length), P.wx, P.wz);      // the water's height; water.js keeps it current
  U.uSize.value.set(w.hx, w.hz);
  // floor height every 8 m, for how deep the water looks
  const S = 8, nx = Math.floor(2 * w.hx / S) + 1, nz = Math.floor(2 * w.hz / S) + 1;
  const wet = new Uint8Array(nx * nz), y = new Float32Array(nx * nz), b = new Uint16Array(nx * nz);
  for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) {
    const x = clamp(-w.hx + i * S, -w.hx + 1, w.hx - 1), z = clamp(-w.hz + j * S, -w.hz + 1, w.hz - 1);
    wet[k] = w.classAt(x, z) === WATER ? 1 : 0;
    y[k] = wet[k] ? w.bedAt(x, z) : w.heightAt(x, z);
  }
  // beside a sea wall the deep value reaches one square inland, so water always meets the wall
  for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) {
    let v = y[k];
    if (!wet[k]) for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
      const a = i + p, c = j + q;
      if (a >= 0 && c >= 0 && a < nx && c < nz && wet[c * nx + a] && y[c * nx + a] < -1.6) v = Math.min(v, y[c * nx + a]);
    }
    b[k] = half(v);
  }
  U.uBed.value = tex(b, nx, nz);
}

// ---------------------------------------------------------------- all together

export async function buildCity(world, scene, tick) {
  const w = world, urban = w.urban = new Urban(w);
  const gm = groundMaterial({ side: THREE.DoubleSide });
  const pm = groundMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -6 });
  const bm = buildingMaterial();
  const ground = await buildGround(w, urban, tick);
  buildShore(w, ground); buildPiers(w, ground);
  await tick('Building the bridges', 0.3);
  const decks = new Chunks(false, true);
  buildDecks(w, decks); buildRails(w, decks);
  await tick('Painting the streets', 0.6);
  const paint = buildPaint(w);
  const houses = await buildBuildings(w, tick);
  buildBeyond(w, ground, houses);
  bakeTextures(w);
  await tick('Handing over to the graphics card', 0.5);
  const city = { materials: { ground: gm, paint: pm, building: bm }, casters: [] };
  city.ground = new Blocks(ground, gm, { order: 1 });
  city.decks = new Blocks(decks, gm, { layers: [1, 2], order: 0.5 });
  city.paint = new Blocks(paint, pm, { order: 2, reach: 640 });         // paint is only worth drawing close by
  city.buildings = new Blocks(houses, bm, { layers: [1, 2] });
  const all = [city.ground, city.decks, city.paint, city.buildings];
  for (const b of all) scene.add(b.mesh);
  city.casters.push(city.decks.mesh, city.buildings.mesh);
  city.update = (x, z) => { for (const b of all) { b.eye[0] = x; b.eye[1] = z; } };
  return city;
}
