// The map, small in the corner and large on its own page. Tiles are drawn from the same data
// the city is built from, so a street on the map is the street under your wheels.

import { clamp, hypot, sat } from './util.js';
import { WATER, SAND, GREEN, POOL, LOT } from './world.js';

const LAND = [15, 51, 82], INK = { sea: '#061a2b', land: '#0f3352', b: '#17496f', minor: '#2c6189', street: '#4f86ad', main: '#8fb9d3', fast: '#c9dce8' };
const TINT = { [WATER]: [6, 26, 43], [SAND]: [62, 84, 92], [GREEN]: [20, 70, 84], [POOL]: [63, 182, 232], [LOT]: [18, 58, 91] };
const T = 256, PX = 1.6;

export class CityMap {
  constructor(world) { this.world = world; this.tiles = new Map(); this.flood = document.createElement('canvas'); this.flood.width = this.flood.height = 48; this.route = null; this.pins = []; this.tick = 0; }

  over() {
    if (this.all) return this.all; const w = this.world, c = this.all = document.createElement('canvas'); c.width = w.rnx; c.height = w.rnz; const g = c.getContext('2d'), im = g.createImageData(w.rnx, w.rnz), d = im.data;
    for (let i = 0; i < w.R.length; i++) { const t = TINT[w.R[i]] || LAND; d[i * 4] = t[0]; d[i * 4 + 1] = t[1]; d[i * 4 + 2] = t[2]; d[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); return c;
  }
  // streets and buildings inside a box, in the current drawing units (metres)
  streets(g, x0, z0, x1, z1, thin = 1, small = true) {
    const E = this.world.edges; g.lineCap = g.lineJoin = 'round';
    for (const [lo, hi, col, k] of [[7, 7, INK.minor, 0.6], [6, 6, INK.minor, 1], [4, 5, INK.street, 1], [2, 3, INK.main, 1], [0, 1, INK.fast, 1]]) {
      if (!small && lo > 5) continue; g.strokeStyle = col;
      for (const e of E) { if (e.cls < lo || e.cls > hi) continue; if (!e.box) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < e.n; i++) { a = Math.min(a, e.p[i * 3]); c = Math.max(c, e.p[i * 3]); b = Math.min(b, e.p[i * 3 + 2]); d = Math.max(d, e.p[i * 3 + 2]); } e.box = [a - 8, b - 8, c + 8, d + 8]; } const B = e.box; if (B[2] < x0 || B[0] > x1 || B[3] < z0 || B[1] > z1) continue; g.lineWidth = Math.max(thin, e.w * k * 0.82); g.beginPath(); g.moveTo(e.p[0], e.p[2]); for (let i = 1; i < e.n; i++) g.lineTo(e.p[i * 3], e.p[i * 3 + 2]); g.stroke(); }
    }
  }
  houses(g, x0, z0, x1, z1) { const seen = new Set(); g.fillStyle = INK.b; this.world.roofs.near((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2, (b) => { if (seen.has(b)) return; seen.add(b); g.beginPath(); for (let i = 0; i < b.n; i++) g.lineTo(b.p[i * 2], b.p[i * 2 + 1]); g.fill(); }); }
  land(g, x0, z0, w, h) { const W = this.world, c = W.rcell; g.imageSmoothingEnabled = true; const a = this.over(), sx = (x0 + W.hx) / c, sz = (z0 + W.hz) / c; g.drawImage(a, 0, 0, a.width, a.height, -W.hx, -W.hz, a.width * c, a.height * c); void sx; void sz; void w; void h; }

  tile(i, j) {
    const k = i + ':' + j; let t = this.tiles.get(k); if (t) { this.tiles.delete(k); this.tiles.set(k, t); return t; } if (this.made) return null; this.made = true;
    t = document.createElement('canvas'); t.width = t.height = T * PX; const g = t.getContext('2d'), x = i * T, z = j * T; g.fillStyle = INK.sea; g.fillRect(0, 0, t.width, t.height); g.setTransform(PX, 0, 0, PX, -x * PX, -z * PX); this.land(g, x, z, T, T); this.houses(g, x - 4, z - 4, x + T + 4, z + T + 4); this.streets(g, x, z, x + T, z + T);
    this.tiles.set(k, t); if (this.tiles.size > 40) this.tiles.delete(this.tiles.keys().next().value); return t;
  }
  // where the streets are under water, around a point
  wet(x, z, R) { const n = 48, g = this.flood.getContext('2d'), im = g.createImageData(n, n), d = im.data, w = this.world, P = w.pulse; for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k += 4) { const a = x + (i / (n - 1) - 0.5) * 2 * R, b = z + (j / (n - 1) - 0.5) * 2 * R; if (w.classAt(a, b) === WATER) continue; const q = P.levelAt(a, b) - w.heightAt(a, b); if (q > 0.03) { d[k] = 87; d[k + 1] = 199; d[k + 2] = 240; d[k + 3] = 62 + 70 * sat(q * 0.8); } } g.putImageData(im, 0, 0); this.wetAt = [x, z, R]; }

  // The corner map: the way you look is up.
  mini(g, W, H, me, yaw, scale, dt) {
    this.made = false; this.tick -= dt; const R = hypot(W, H) / 2 / scale; if (this.tick < 0) { this.tick = 0.6; this.wet(me.x, me.z, R * 1.25); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = INK.sea; g.fillRect(0, 0, W, H); const cx = W / 2, cy = H * 0.62; g.translate(cx, cy); g.rotate(yaw - Math.PI); g.scale(scale, scale); g.translate(-me.x, -me.z);
    const Q = R * 1.15; for (let i = Math.floor((me.x - Q) / T); i <= Math.floor((me.x + Q) / T); i++) for (let j = Math.floor((me.z - Q) / T); j <= Math.floor((me.z + Q) / T); j++) { const t = this.tile(i, j); if (t) g.drawImage(t, i * T, j * T, T + 0.4, T + 0.4); }
    if (this.wetAt) { const [x, z, r] = this.wetAt; g.drawImage(this.flood, x - r, z - r, r * 2, r * 2); }
    if (this.route) this.line(g, 5.5 / scale * 1.1); return { cx, cy, scale, yaw };
  }
  line(g, w) { const P = this.route; g.strokeStyle = '#ffd24a'; g.lineWidth = w; g.lineJoin = g.lineCap = 'round'; g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z))); g.stroke(); }
  // a point of the city on the corner map, kept inside its edge
  spot(o, W, H, me, x, z, edge) { const dx = (x - me.x) * o.scale, dz = (z - me.z) * o.scale, a = o.yaw - Math.PI, c = Math.cos(a), s = Math.sin(a); let u = o.cx + dx * c - dz * s, v = o.cy + dx * s + dz * c; const out = u < edge || v < edge || u > W - edge || v > H - edge; if (out) { const ux = u - o.cx, uz = v - o.cy, k = Math.min(ux > 0 ? (W - edge - o.cx) / ux : ux < 0 ? (edge - o.cx) / ux : 9, uz > 0 ? (H - edge - o.cy) / uz : uz < 0 ? (edge - o.cy) / uz : 9); u = o.cx + ux * k; v = o.cy + uz * k; } return [u, v, out]; }

  // The page-sized map. V: { x, z, scale } with scale in pixels per metre.
  full(g, W, H, V, floodOn = true) {
    const w = this.world; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = INK.sea; g.fillRect(0, 0, W, H); g.translate(W / 2, H / 2); g.scale(V.scale, V.scale); g.translate(-V.x, -V.z); const x0 = V.x - W / 2 / V.scale, x1 = V.x + W / 2 / V.scale, z0 = V.z - H / 2 / V.scale, z1 = V.z + H / 2 / V.scale;
    this.land(g, x0, z0, x1 - x0, z1 - z0); if (V.scale > 0.55) this.houses(g, x0, z0, x1, z1); this.streets(g, x0, z0, x1, z1, 0.9 / V.scale, V.scale > 0.16);
    if (floodOn) { if (!this.big || this.bigT !== Math.round(w.pulse.t * 4)) this.bigFlood(); g.imageSmoothingEnabled = true; g.drawImage(this.big, -w.hx, -w.hz, w.hx * 2, w.hz * 2); }
    if (this.route) this.line(g, Math.max(6, 4 / V.scale));
  }
  bigFlood() { const w = this.world, P = w.pulse, nx = Math.round(w.hx / 6), nz = Math.round(w.hz / 6), c = this.big = this.big || document.createElement('canvas'); this.bigT = Math.round(P.t * 4); c.width = nx; c.height = nz; const g = c.getContext('2d'), im = g.createImageData(nx, nz), d = im.data; let wet = 0, dry = 0; for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k += 4) { const x = ((i + 0.5) / nx * 2 - 1) * w.hx, z = ((j + 0.5) / nz * 2 - 1) * w.hz; if (w.classAt(x, z) === WATER) continue; const q = P.levelAt(x, z) - w.heightAt(x, z); if (q > 0.03) { wet++; d[k] = 87; d[k + 1] = 199; d[k + 2] = 240; d[k + 3] = 70 + 130 * sat(q); } else dry++; } g.putImageData(im, 0, 0); this.underWater = wet / Math.max(1, wet + dry); }
}
export { clamp };
