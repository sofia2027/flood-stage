// The city as facts: how high the ground is, where the streets and walls are, how high the
// water stands. No drawing happens here, so all of it can be tested on its own.
//
// x points east, z points south, y is up. Everything is in metres. Heights are above the
// same zero as the tide record (NAVD88), so ground and water can be compared directly.

import { clamp, lerp, sat, smooth, hypot, Grid, Heap, dayOf } from './util.js';

export const WATER = 0, ROAD = 1, LOT = 2, WALK = 3, SAND = 4, GREEN = 5, POOL = 6, YARD = 7, BUILDING = 8;
export const KIND = { HOUSE: 0, SHOP: 1, FLATS: 2, CONDO: 3, OFFICE: 4, DECO: 5, SHED: 6, GARAGE: 7, LIFEGUARD: 8, CANOPY: 9, CIVIC: 10 };
export const CURB = 0.13;
export const BED = -3.2;              // the sea floor, where nothing better is known
const LIFTED = 0.1;           // on such a street, any piece this far up belongs to the deck
// The flood model has one roughness for all land (Manning's n = 0.06). A street is smoother, about 0.025, so water runs 2.4 times
// as fast there. That makes up for the fifth of the wet ground that is under buildings and carries nothing (DATA.md).
const SMOOTH = 2.4;
const RAISED = 0.35;          // a street this far above the ground is drawn and driven as a deck

const HULL = {}, AROUND = [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]], AROUND8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export class World {
  constructor(d, pulse) {
    this.d = d;
    this.hx = d.hx; this.hz = d.hy;
    this.name = d.name;
    this._terrain(d);
    this._raster(d);
    this._streets(d);
    this._buildings(d);
    this._walks(d);
    this.places = d.places.filter((q) => q[1] !== 'information').map(([name, kind, x, y]) => ({ name: name === 'CruiseTerminal E' ? 'Cruise Terminal E' : /^[a-z]/.test(name) && !/[A-Z]/.test(name) ? name[0].toUpperCase() + name.slice(1) : name, kind, x, z: -y }));
    this.hoods = this.places.filter((p) => ['neighbourhood', 'suburb', 'quarter', 'island', 'islet', 'locality'].includes(p.kind));
    this.pulse = new Pulse(pulse, this);
  }

  // ---------------------------------------------------------------- ground

  _terrain(d) {
    const { nx, ny, h } = d.ground;
    this.gnx = nx; this.gnz = ny; this.cell = d.cell;
    this.H = new Float32Array(nx * ny);
    for (let i = 0, v = 0; i < h.length; i++) { v += h[i]; this.H[i] = v / 100; }
  }

  heightAt(x, z) {
    const c = this.cell, nx = this.gnx, nz = this.gnz;
    const fx = clamp((x + this.hx) / c, 0, nx - 1.001), fz = clamp((z + this.hz) / c, 0, nz - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * nx + i, H = this.H;
    return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + nx] * (1 - u) + H[k + nx + 1] * u) * v;
  }

  _raster(d) {
    const { nx, ny, cell, rle } = d.raster;
    this.rnx = nx; this.rnz = ny; this.rcell = cell;
    this.R = new Uint8Array(nx * ny);
    for (let i = 0, p = 0; i < rle.length; i += 2) { this.R.fill(rle[i], p, p + rle[i + 1]); p += rle[i + 1]; }
  }

  classAt(x, z) {
    const i = Math.floor((x + this.hx) / this.rcell), j = Math.floor((z + this.hz) / this.rcell);
    if (i < 0 || j < 0 || i >= this.rnx || j >= this.rnz) return Math.abs(z) < this.hz && x > 0 ? WATER : YARD;
    return this.R[j * this.rnx + i];
  }

  inside(x, z, margin = 0) { return Math.abs(x) < this.hx - margin && Math.abs(z) < this.hz - margin; }

  // ---------------------------------------------------------------- streets

  _streets(d) {
    const N = d.nodes.length / 3;
    this.nodes = new Array(N);
    for (let i = 0; i < N; i++) {
      const x = d.nodes[i * 3] / 10, z = -d.nodes[i * 3 + 1] / 10, el = d.nodes[i * 3 + 2] / 10;
      this.nodes[i] = { id: i, x, z, el, y: this.heightAt(x, z) + el, out: [], all: [], degree: 0, signal: false };
    }
    this.streetNames = d.streetNames;
    this.segs = new Grid(40);
    this.edges = d.edges.map((e, id) => {
      const n = (e.length - 8) / 3, p = new Float32Array(n * 3), h = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = e[8 + i * 3] / 10, z = -e[9 + i * 3] / 10;
        h[i] = e[10 + i * 3] / 10; p[i * 3] = x; p[i * 3 + 1] = this.heightAt(x, z) + h[i]; p[i * 3 + 2] = z;
      }
      // a ramp between walls needs some room, so a raised street is at least 6 m wide
      const raised = h.some((v) => v >= RAISED);
      return { id, a: e[0], b: e[1], w: raised && e[5] < 7 ? Math.max(e[2] / 10, 6) : e[2] / 10, lanes: e[3], one: !!e[4], cls: e[5], name: e[6],
        bridge: !!e[7], n, p, h, up: null, at: null, len: 0, raised, el(i) { return this.h[i]; } };
    });
    this._ramps();
    for (const edge of this.edges) {
      const { n, p } = edge, at = edge.at = new Float32Array(n);
      for (let i = 1; i < n; i++) at[i] = at[i - 1] + hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 2] - p[i * 3 - 1]);
      edge.len = at[n - 1];
      for (let i = 0; i < n - 1; i++) {
        const x0 = p[i * 3], z0 = p[i * 3 + 2], x1 = p[i * 3 + 3], z1 = p[i * 3 + 5], o = edge.w / 2 + 0.4;
        this.segs.addBox(Math.min(x0, x1) - o, Math.min(z0, z1) - o, Math.max(x0, x1) + o, Math.max(z0, z1) + o, { e: edge, i, up: !!edge.up[i] });
      }
      const A = this.nodes[edge.a], B = this.nodes[edge.b];
      A.out.push({ e: edge, dir: 1, to: edge.b }); A.degree++;
      if (!edge.one) B.out.push({ e: edge, dir: -1, to: edge.a });
      A.all.push({ e: edge, dir: 1, to: edge.b }); B.all.push({ e: edge, dir: -1, to: edge.a, wrong: edge.one });
      B.degree++;
    }
    // each mapped traffic light belongs to the closest junction
    const jn = new Grid(40);
    for (const n of this.nodes) if (n.degree >= 3) jn.add(n.x, n.z, n);
    for (let i = 0; i < d.signals.length; i += 2) {
      const x = d.signals[i] / 10, z = -d.signals[i + 1] / 10;
      let best = null, bd = 26;
      jn.near(x, z, 26, (n) => { const q = hypot(n.x - x, n.z - z); if (q < bd) { bd = q; best = n; } });
      if (best) best.signal = true;
    }
  }

  // Bridges and ramps come from the map as long straight pieces between a few heights. Cut them
  // short, round off the crests, and keep a slip road level with the road it leaves until the
  // two are apart, so that nothing on the way is a step.
  _ramps() {
    const N = this.nodes, tied = new Set(), list = [];
    for (const e of this.edges) if (e.raised) for (const [n, i] of [[e.a, 0], [e.b, e.n - 1]]) if (e.h[i] >= LIFTED) tied.add(n);
    for (const e of this.edges) {
      e.up = new Uint8Array(Math.max(1, e.n - 1));
      if (!e.raised && ((e.h[0] >= LIFTED && tied.has(e.a)) || (e.h[e.n - 1] >= LIFTED && tied.has(e.b)))) e.raised = true;
      if (!e.raised) continue;
      list.push(e);
      const P = [], H = [], U = [], q = e.p;
      for (let i = 0; i < e.n; i++) {
        const k = i * 3; P.push(q[k], q[k + 1], q[k + 2]); H.push(e.h[i]);
        if (i === e.n - 1) break;
        const up = Math.max(e.h[i], e.h[i + 1]) >= LIFTED ? 1 : 0, cuts = up ? Math.ceil(hypot(q[k + 3] - q[k], q[k + 5] - q[k + 2]) / 7) : 1; U.push(up);
        for (let c = 1; c < cuts; c++) { const t = c / cuts, x = lerp(q[k], q[k + 3], t), y = lerp(q[k + 1], q[k + 4], t), z = lerp(q[k + 2], q[k + 5], t); P.push(x, y, z); H.push(y - this.heightAt(x, z)); U.push(up); }
      }
      e.n = H.length; e.p = Float32Array.from(P); e.h = Float32Array.from(H); e.up = Uint8Array.from(U);
      const p = e.p, far = (i) => hypot(p[i * 3 + 3] - p[i * 3], p[i * 3 + 5] - p[i * 3 + 2]);
      for (let pass = 0; pass < 4; pass++) {
        const y = Array.from({ length: e.n }, (_, i) => p[i * 3 + 1]);
        for (let i = 1; i < e.n - 1; i++) if (U[i - 1] && U[i]) { const a = far(i - 1), b = far(i), d = (lerp(y[i - 1], y[i + 1], a / (a + b || 1)) - y[i]) * 0.5; p[i * 3 + 1] += d; e.h[i] += d; }
      }
    }
    // how far a street has to rise at this spot to be level with the raised street it touches
    const done = new Grid(40), level = (e, i, reach = 1.4, tall = 2.4) => {
      const x = e.p[i * 3], y = e.p[i * 3 + 1], z = e.p[i * 3 + 2], near = done.at(x, z); let best = reach, off = null;
      if (near) for (const g of near) {
        if (g.e === e) continue;
        const p = g.e.p, k = g.i * 3, dx = p[k + 3] - p[k], dz = p[k + 5] - p[k + 2], t = ((x - p[k]) * dx + (z - p[k + 2]) * dz) / (dx * dx + dz * dz || 1e-6);
        if (t < 0 || t > 1) continue;
        const q = hypot(x - p[k] - dx * t, z - p[k + 2] - dz * t) - g.e.w / 2, d = lerp(p[k + 1], p[k + 4], t) - y;
        if (q < best && Math.abs(d) < tall) { best = q; off = d; }
      }
      return off === null ? null : off * (1 - smooth(reach - 2.2, reach, best));
    };
    const CALM = 0.035, STEEP = 0.115;               // how fast a correction may fade, and how steep a ramp may get
    const settle = (e, off) => {
      const { n, p, h, up } = e, s = [0], free = off.map((o) => o === null); for (let i = 1; i < n; i++) s.push(s[i - 1] + hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 2] - p[i * 3 - 1]));
      for (let i = 0; i < n - 1;) {
        let j = i + 1; while (off[j] === null) j++;
        const a = off[i], b = off[j], D = s[j] - s[i] || 1, short = D < (Math.abs(a) + Math.abs(b)) / CALM;
        for (let k = i + 1; k < j; k++) { const l = s[k] - s[i], r = s[j] - s[k]; off[k] = short ? lerp(a, b, l / D) : Math.sign(a) * Math.max(0, Math.abs(a) - CALM * l) + Math.sign(b) * Math.max(0, Math.abs(b) - CALM * r); }
        i = j;
      }
      // the ends and the feet stay where they are; between them nothing gets steeper than a ramp should be
      const y = off.map((o, i) => p[i * 3 + 1] + o), set = (i) => i === 0 || i === n - 1 || up[i - 1] !== up[i], most = (i) => Math.max(STEEP * (s[i + 1] - s[i]), Math.abs(p[i * 3 + 4] - p[i * 3 + 1]));
      for (let i = n - 2; i > 0; i--) if (free[i] && !set(i)) y[i] = clamp(y[i], y[i + 1] - most(i), y[i + 1] + most(i));   // start climbing early enough
      for (let i = 1; i < n - 1; i++) if (free[i] && !set(i)) y[i] = clamp(y[i], y[i - 1] - most(i - 1), y[i - 1] + most(i - 1));
      for (let i = 1; i < n; i++) if (!set(i)) y[i] = clamp(y[i], y[i - 1] - most(i - 1), y[i - 1] + most(i - 1));
      for (let i = n - 2; i > 0; i--) if (!set(i)) y[i] = clamp(y[i], y[i + 1] - most(i), y[i + 1] + most(i));
      for (let i = 0; i < n; i++) { h[i] += y[i] - p[i * 3 + 1]; p[i * 3 + 1] = y[i]; }
    };
    // wide roads first; every other one follows the roads already settled wherever it touches them
    list.sort((a, b) => b.w - a.w || a.cls - b.cls || a.id - b.id);
    for (const e of list) {
      const { n, p, up } = e, off = new Array(n).fill(null);
      for (const [id, i, u] of [[e.a, 0, 0], [e.b, n - 1, n - 2]]) { const J = N[id]; if (J.dy === undefined) { J.dy = up[u] ? level(e, i) || 0 : 0; J.y += J.dy; J.el += J.dy; } off[i] = J.dy; }
      for (let i = 1; i < n - 1; i++) off[i] = up[i - 1] && up[i] ? level(e, i) : 0;
      // from the junction where two roads join, they stay level until there is a gap between them
      for (const [from, way] of [[1, 1], [n - 2, -1]]) for (let i = from; i > 0 && i < n - 1 && up[i - 1] && up[i]; i += way) { const o = level(e, i, e.w / 2 + 2.4, 3); if (o === null) break; off[i] = o; }
      settle(e, off);
      for (let i = 0; i < n - 1; i++) { if (!up[i]) continue; const k = i * 3, o = e.w + 0.6; done.addBox(Math.min(p[k], p[k + 3]) - o, Math.min(p[k + 2], p[k + 5]) - o, Math.max(p[k], p[k + 3]) + o, Math.max(p[k + 2], p[k + 5]) + o, { e, i }); }
    }
    // where two still cross at different heights, they meet half way
    for (let pass = 0; pass < 12; pass++) for (const e of list) {
      const { n, up } = e, off = new Array(n).fill(null); let any = false; off[0] = off[n - 1] = 0;
      for (let i = 1; i < n - 1; i++) if (!up[i - 1] || !up[i]) off[i] = 0; else { const o = level(e, i); if (o !== null) { off[i] = o * 0.5; if (Math.abs(o) > 0.06) any = true; } }
      if (any) settle(e, off);
    }
  }

  // The closest street to a point: { e, i, t, d, x, y, z, s, side } or null.
  // With a height, a street on another level counts as further away.
  nearestRoad(x, z, max = 30, ok = null, y = null) {
    let best = null, bd = max;
    this.segs.near(x, z, max, (g) => {
      if (g.skip || (ok && !ok(g.e))) return;
      const p = g.e.p, k = g.i * 3;
      const ax = p[k], az = p[k + 2], dx = p[k + 3] - ax, dz = p[k + 5] - az;
      const L = dx * dx + dz * dz || 1e-6;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / L, 0, 1);
      const px = ax + dx * t, pz = az + dz * t, q = hypot(x - px, z - pz);
      const off = y === null ? q : q + Math.max(0, Math.abs(lerp(p[k + 1], p[k + 4], t) - y) - 1) * 40;
      if (off < bd) {
        bd = off;
        best = { e: g.e, i: g.i, t, d: q, x: px, y: lerp(p[k + 1], p[k + 4], t), z: pz,
          s: lerp(g.e.at[g.i], g.e.at[g.i + 1], t), side: Math.sign(dx * (z - az) - dz * (x - ax)) || 1,
          hx: dx / Math.sqrt(L), hz: dz / Math.sqrt(L) };
      }
    });
    return best;
  }

  // Metres from the edge of the nearest street on the ground: negative on it, 9 when none is near.
  kerb(x, z, alleys = true) {
    const near = this.segs.at(x, z);
    let best = 9;
    if (near) for (const g of near) {
      if (g.skip || g.up || (!alleys && g.e.cls === 7)) continue;
      const p = g.e.p, k = g.i * 3, dx = p[k + 3] - p[k], dz = p[k + 5] - p[k + 2], t = clamp(((x - p[k]) * dx + (z - p[k + 2]) * dz) / (dx * dx + dz * dz || 1e-6), 0, 1);
      best = Math.min(best, hypot(x - p[k] - dx * t, z - p[k + 2] - dz * t) - g.e.w / 2);
    }
    return best;
  }

  // The directions of the streets on the ground here, as [x, z] of length 1. Their pavements count as well.
  linesAt(x, z) {
    const out = [];
    for (const g of this.segs.at(x, z) || []) {
      if (g.skip || g.up) continue;
      const p = g.e.p, k = g.i * 3, dx = p[k + 3] - p[k], dz = p[k + 5] - p[k + 2], L = hypot(dx, dz) || 1e-6, t = clamp(((x - p[k]) * dx + (z - p[k + 2]) * dz) / (L * L), 0, 1);
      if (hypot(x - p[k] - dx * t, z - p[k + 2] - dz * t) < g.e.w / 2 + 3) out.push([dx / L, dz / L]);
    }
    return out;
  }

  // What a foot or a wheel would rest on at this spot, given how high it is now.
  // Streets can pass over each other, so the height decides which one counts.
  floorAt(x, z, yRef = 1e9) {
    let ground, onStreet = 9;
    const cls = this.classAt(x, z);
    const roof = yRef < 1e8 ? this.roofAt(x, z, yRef) : -1e9;
    const near = this.segs.at(x, z);
    let deck = -1e9, end = -1e9, eq = 9;
    if (near) {
      for (let n = 0; n < near.length; n++) {
        const g = near[n];
        if (g.skip) continue;
        const p = g.e.p, k = g.i * 3;
        const ax = p[k], az = p[k + 2], dx = p[k + 3] - ax, dz = p[k + 5] - az;
        const L = dx * dx + dz * dz || 1e-6;
        const raw = ((x - ax) * dx + (z - az) * dz) / L;
        const t = clamp(raw, 0, 1);
        const q = hypot(x - (ax + dx * t), z - (az + dz * t)) - g.e.w / 2;
        if (g.up) {
          if (q < 0.35) {
            const y = lerp(p[k + 1], p[k + 4], t);
            if (y > yRef + 0.9) continue;
            if (raw < 0 || raw > 1 || q > 0) { if (y > end + 1.3 || (q < eq && y > end - 1.3)) { end = y; eq = q; } } else if (y > deck) deck = y;
          }
        } else if (q < onStreet) onStreet = q;
      }
    }
    // Past its own end a piece of road only fills the gap in a bend. On a slope it would be a step.
    if (end > deck + 1.3) deck = end;
    if (cls === WATER && onStreet > 0) ground = Math.max(this.bedAt(x, z), this.pierAt(x, z, yRef));
    else {
      ground = this.heightAt(x, z);
      if (onStreet > 0 && cls !== LOT && cls !== SAND && !(cls === ROAD && onStreet > 1.5)) ground += CURB * smooth(0, 0.3, onStreet);
    }
    this.deck = deck;                                // the last answer came from a bridge if this equals it
    return Math.max(deck, ground, roof);
  }

  // Beaches slope into the sea; elsewhere it drops straight off the sea wall.
  bedAt(x, z) {
    let bd = 58, y = BED;
    if (this.sandShore) {
      this.sandShore.near(x, z, 58, (s) => {
        const dx = s.bx - s.ax, dz = s.bz - s.az, L = dx * dx + dz * dz || 1e-6;
        const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / L, 0, 1);
        const q = hypot(x - s.ax - dx * t, z - s.az - dz * t);
        if (q < bd) { bd = q; y = lerp(lerp(s.ya, s.yb, t), BED + 0.6, Math.pow(q / 58, 0.8)); }
      });
    }
    return y;
  }

  pierAt(x, z, yRef = 1e9) {
    const list = this.pierGrid && this.pierGrid.at(x, z);
    if (list) for (const p of list) if (p.top <= yRef + 0.9 && x >= p.x0 && x <= p.x1 && -z >= p.y0 && -z <= p.y1 && within(p.p, p.n, x, -z)) return p.top;
    return -1e9;
  }

  // The highest roof you could be standing on, given how high you are.
  roofAt(x, z, yRef) {
    const list = this.roofs.at(x, z);
    let y = -1e9;
    if (list) for (const b of list) {
      const t = b.deck;
      if (t <= yRef + 0.9 && t > y && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && within(b.p, b.n, x, z)) y = t;
    }
    return y;
  }

  // Shortest drive between two points, as a list of { x, z }. Used by the map and the police.
  // Which streets can be driven to and back from everywhere else. Little pieces cut off at the
  // edge of the map, or by a gate, would otherwise leave a route with no answer.
  connect() {
    this.net = true; const N = this.nodes, back = N.map(() => []); for (const n of N) for (const o of n.out) if (o.e.cls <= 6) back[o.to].push(n.id);
    const reach = (s, next) => { const seen = new Uint8Array(N.length), q = [s]; seen[s] = 1; while (q.length) { const n = q.pop(); for (const m of next(n)) if (!seen[m]) { seen[m] = 1; q.push(m); } } return seen; };
    let best = null, most = 0; for (let k = 0, tries = 0; k < N.length && tries < 14; k += Math.floor(N.length / 40) + 1) { if (N[k].degree < 3 || (best && best[k])) continue; tries++; const a = reach(k, (n) => N[n].out.filter((o) => o.e.cls <= 6).map((o) => o.to)), b = reach(k, (n) => back[n]); let c = 0; for (let i = 0; i < a.length; i++) c += a[i] &= b[i]; if (c > most) { most = c; best = a; } }
    let hub = best.indexOf(1); const all = reach(hub, (n) => N[n].all.filter((o) => o.e.cls <= 6).map((o) => o.to)); for (const e of this.edges) { e.main = !!(best[e.a] && best[e.b]); e.joined = !!(all[e.a] && all[e.b]); } this.netSize = [most, N.length];
  }
  route(x0, z0, x1, z1, any = false, y0 = null, y1 = null) {
    if (!this.net) this.connect(); const drive = (e) => e.cls <= 6 && (any ? e.joined : e.main);
    const A = this.nearestRoad(x0, z0, 700, drive, y0), B = this.nearestRoad(x1, z1, 700, drive, y1);
    if (!A || !B) return null;
    const goal = B.e, gx = B.x, gz = B.z;
    const cost = new Map(), from = new Map(), heap = new Heap();
    const speed = (e) => [27, 15, 20, 15, 14, 12, 9, 4][e.cls];
    const hour = Math.floor(this.pulse.t), wet = (e) => { if (e.wetT !== hour) { e.wetT = hour; let d = 0; for (const i of [0, e.n >> 1, e.n - 1]) d = Math.max(d, this.pulse.levelAt(e.p[i * 3], e.p[i * 3 + 2]) - e.p[i * 3 + 1]); const k = (e.n >> 1) * 3, dv = d > 0.12 ? d * hypot(this.pulse.currentAt(e.p[k], e.p[k + 2], HULL, d).x, HULL.z) : 0; e.wet = d > 0.3 || dv > 0.3 ? 30 : d > 0.12 ? 2.5 : 1; } return e.wet; };      // 0.3 m, and 0.3 m2/s, is what small cars can stand
    const seed = (n, c) => { if (c < (cost.get(n) ?? 1e9)) { cost.set(n, c); from.set(n, null); heap.push(c, n); } };
    // the bends of one street between two distances along it
    const part = (e, s0, s1) => {
      const L = [], up = s1 >= s0;
      for (let k = 0; k < e.n; k++) { const i = up ? k : e.n - 1 - k, s = e.at[i]; if (up ? s > s0 + 0.3 && s < s1 - 0.3 : s < s0 - 0.3 && s > s1 + 0.3) L.push({ x: e.p[i * 3], z: e.p[i * 3 + 2] }); }
      return L;
    };
    if (A.e === B.e && (any || !A.e.one || B.s >= A.s)) return [{ x: A.x, z: A.z, w: A.e.w }, ...part(A.e, A.s, B.s), { x: B.x, z: B.z }];
    seed(A.e.b, (A.e.len - A.s) / speed(A.e));
    if (any || !A.e.one) seed(A.e.a, A.s / speed(A.e));
    let end = -1;
    while (heap.size) {
      const n = heap.pop();
      const c = cost.get(n);
      if (n === goal.a || ((any || !goal.one) && n === goal.b)) { end = n; break; }
      const N = this.nodes[n];
      if (N._seen === cost) continue;
      N._seen = cost;
      for (const o of any ? N.all : N.out) {
        if (o.e.cls === 7) continue;
        const q = c + o.e.len / speed(o.e) * (o.wrong ? 1.5 : 1) * wet(o.e) + 1.2;
        if (q < (cost.get(o.to) ?? 1e9)) {
          cost.set(o.to, q); from.set(o.to, { n, o });
          const T = this.nodes[o.to];
          heap.push(q + hypot(T.x - gx, T.z - gz) / 27, o.to);
        }
      }
    }
    if (end < 0) return null;
    const steps = [];
    for (let n = end; from.get(n); n = from.get(n).n) steps.push(from.get(n).o);
    steps.reverse();
    const first = steps.length ? (steps[0].dir > 0 ? steps[0].e.a : steps[0].e.b) : end;
    const path = [{ x: A.x, z: A.z, w: A.e.w }, ...part(A.e, A.s, first === A.e.b ? A.e.len : 0)];
    const along = (e, dir) => {
      for (let i = 0; i < e.n; i++) { const k = (dir > 0 ? i : e.n - 1 - i) * 3; path.push({ x: e.p[k], z: e.p[k + 2] }); }
    };
    path.push({ x: this.nodes[first].x, z: this.nodes[first].z });
    for (const s of steps) along(s.e, s.dir);
    path.push(...part(goal, end === goal.a ? 0 : goal.len, B.s), { x: B.x, z: B.z });
    return path.filter((q, i) => !i || hypot(q.x - path[i - 1].x, q.z - path[i - 1].z) > 0.4);
  }

  // The way across the water for a boat: round the islands, under the bridges, off the shore.
  // A place on land is reached at the nearest shore. `streets` is for the airboat, which can also
  // take flooded streets, as long as there is a hand's width of water under it.
  sail(x0, z0, x1, z1, streets = false) {
    const S = streets ? 6 : 10, nx = Math.ceil(this.hx * 2 / S), nz = Math.ceil(this.hz * 2 / S), N = nx * nz, name = streets ? 'marsh' : 'sea', P0 = this.pulse;
    const Q = this[name] || (this[name] = { ok: new Int8Array(N).fill(-1), g: new Float32Array(N), from: new Int32Array(N), seen: new Uint16Array(N), n: 0, t: P0.t });
    if (streets && (Math.abs(P0.t - Q.t) > 0.5 || Q.q !== P0.q)) { Q.t = P0.t; Q.q = P0.q; Q.ok.fill(-1); }       // the water has moved on
    const X = (i) => (i + 0.5) * S - this.hx, Z = (j) => (j + 0.5) * S - this.hz, I = (x) => clamp(Math.floor((x + this.hx) / S), 1, nx - 2), J = (z) => clamp(Math.floor((z + this.hz) / S), 1, nz - 2);
    const free = (i, j) => {
      if (i < 1 || j < 1 || i > nx - 2 || j > nz - 2) return 0;
      const k = j * nx + i;
      if (Q.ok[k] < 0 && streets) { const x = X(i), z = Z(j), l = P0.levelAt(x, z); Q.ok[k] = l - this.floorAt(x, z, l + 0.2) > 0.22 && !this.collide(x, z, 2.1, l + 0.25, HULL) ? 1 : 0; }
      if (Q.ok[k] < 0) { const x = X(i), z = Z(j); let ok = 1; for (const [a, b] of AROUND) if (this.classAt(x + a, z + b) !== WATER) { ok = 0; break; } if (ok && this.floorAt(x, z, 0.4) > -0.8) ok = 0; Q.ok[k] = ok; }
      return Q.ok[k];
    };
    const near = (x, z, far = 9) => { const i0 = I(x), j0 = J(z); let best = -1, bd = 1e9; for (let r = 0; r <= far && best < 0; r++) for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) === r && free(i, j)) { const d = hypot(X(i) - x, Z(j) - z); if (d < bd) { bd = d; best = j * nx + i; } } return best; };
    const a = near(x0, z0); let b = near(x1, z1, 130), next = a, gap = 1e9; if (a < 0 || b < 0) return null;
    const bi = b % nx, bj = (b / nx) | 0, left = (i, j) => { const u = Math.abs(i - bi), v = Math.abs(j - bj); return Math.max(u, v) + 0.414 * Math.min(u, v); };
    const heap = new Heap(), run = Q.n = Q.n % 60000 + 1; if (run === 1) Q.seen.fill(0);
    Q.g[a] = 0; Q.from[a] = -1; Q.seen[a] = run; heap.push(0, a); let steps = 0, found = false;
    while (heap.size && steps++ < (streets ? 60000 : 260000)) {
      const k = heap.pop(); if (k === b) { found = true; break; }
      const i = k % nx, j = (k / nx) | 0, g = Q.g[k], off = hypot(X(i) - x1, Z(j) - z1); if (off < gap) { gap = off; next = k; }
      for (let n = 0; n < 8; n++) {
        const u = AROUND8[n][0], v = AROUND8[n][1]; if (!free(i + u, j + v) || (u && v && (!free(i + u, j) || !free(i, j + v)))) continue;
        const m = k + u + v * nx, shore = free(i + u + 1, j + v) + free(i + u - 1, j + v) + free(i + u, j + v + 1) + free(i + u, j + v - 1), c = g + (u && v ? 1.414 : 1) + (4 - shore) * 0.5;
        if (Q.seen[m] !== run || c < Q.g[m] - 1e-4) { Q.seen[m] = run; Q.g[m] = c; Q.from[m] = k; heap.push(c + left(i + u, j + v) * 1.02, m); }
      }
    }
    if (!found) { if (next === a) return null; b = next; }                    // a pond, or a closed basin: as near as a boat can get
    const P = []; for (let k = b; k >= 0; k = Q.from[k]) P.push([k % nx, (k / nx) | 0]); P.reverse();
    // pull the line straight wherever the water allows it
    const clear = (p, q) => { const n = Math.ceil(hypot(q[0] - p[0], q[1] - p[1]) * 1.6); for (let i = 1; i < n; i++) { const x = p[0] + (q[0] - p[0]) * i / n, z = p[1] + (q[1] - p[1]) * i / n; if (!free(Math.round(x), Math.round(z)) || !free(Math.floor(x), Math.floor(z)) || !free(Math.ceil(x), Math.ceil(z))) return false; } return true; };
    const L = [{ x: x0, z: z0 }]; for (let i = 0; i < P.length - 1;) { let h = 256; while (h > 1 && (i + h >= P.length || !clear(P[i], P[i + h]))) h >>= 1; i += h; L.push({ x: X(P[i][0]), z: Z(P[i][1]) }); }
    if (hypot(L.at(-1).x - x1, L.at(-1).z - z1) < 60) L.push({ x: x1, z: z1 }); return L;
  }

  // Lights that belong to one junction change together.
  groupSignals() {
    const list = this.nodes.filter((n) => n.signal), g = new Grid(40);
    for (const n of list) { g.add(n.x, n.z, n); n.group = null; }
    this.signalGroups = [];
    for (const n of list) {
      if (n.group) continue;
      const q = { nodes: [], ids: new Set(), id: this.signalGroups.length }, stack = [n]; n.group = q;
      while (stack.length) { const a = stack.pop(); q.nodes.push(a); q.ids.add(a.id); g.near(a.x, a.z, 30, (b) => { if (!b.group && hypot(a.x - b.x, a.z - b.z) < 30 && q.nodes.length < 10) { b.group = q; stack.push(b); } }); }
      // the widest street through the junction sets its main direction
      let best = null; for (const a of q.nodes) for (const o of a.out) if (!best || o.e.w - o.e.cls > best.w) best = { w: o.e.w - o.e.cls, e: o.e, end: o.e.a === a.id ? 0 : o.e.n - 2 };
      const p = best ? best.e.p : [0, 0, 0, 1, 0, 0], k = best ? best.end * 3 : 0, l = hypot(p[k + 3] - p[k], p[k + 5] - p[k + 2]) || 1;
      q.ax = (p[k + 3] - p[k]) / l; q.az = (p[k + 5] - p[k + 2]) / l; q.shift = (q.nodes[0].x * 0.05 + q.nodes[0].z * 0.03) % 38;
      this.signalGroups.push(q);
    }
  }
  // 0 green, 1 amber, 2 red, for someone heading along (hx, hz).
  signalFor(node, hx, hz, time) {
    const g = node.group; if (!g) return 0;
    const main = Math.abs(hx * g.ax + hz * g.az) > 0.7, t = (((time + g.shift) % 38) + 38) % 38;
    if (main) return t < 17 ? 0 : t < 20 ? 1 : 2;
    return t < 21.5 ? 2 : t < 33.5 ? 0 : t < 36.5 ? 1 : 2;
  }

  streetName(x, z) {
    const r = this.nearestRoad(x, z, 45, (e) => e.name > 0);
    return r ? this.streetNames[r.e.name] : '';
  }

  hoodName(x, z) {
    let best = null, bd = 1e9;
    for (const h of this.hoods) {
      const isle = h.kind === 'island' || h.kind === 'islet';
      const q = hypot(h.x - x, h.z - z) * (isle ? 1.5 : 1);
      if (isle && q > 900) continue;
      if (q < bd) { bd = q; best = h; }
    }
    return best ? best.name : this.name;
  }

  // ---------------------------------------------------------------- buildings

  _buildings(d) {
    this.walls = new Grid(24);
    this.roofs = new Grid(48);
    const list = d.buildings.map((b, id) => {
      const n = (b.length - 4) / 2;
      const p = new Float32Array(n * 2);
      let x = 0, y = 0, lo = 1e9, cx = 0, cz = 0;
      for (let i = 0; i < n; i++) {
        x += b[4 + i * 2]; y += b[5 + i * 2];
        p[i * 2] = x / 10; p[i * 2 + 1] = -y / 10;
        lo = Math.min(lo, this.heightAt(x / 10, -y / 10));
        cx += p[i * 2] / n; cz += p[i * 2 + 1] / n;
      }
      const B = { id, h: b[0] / 10, min: b[1] / 10, kind: b[2], name: b[3] ? d.buildingNames[b[3] - 1] : '',
        p, n, base: lo, top: lo + b[0] / 10, bottom: b[1] ? lo + b[1] / 10 : lo - 0.6, x: cx, z: cz, x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
      for (let i = 0; i < n; i++) { B.x0 = Math.min(B.x0, p[i * 2]); B.x1 = Math.max(B.x1, p[i * 2]); B.z0 = Math.min(B.z0, p[i * 2 + 1]); B.z1 = Math.max(B.z1, p[i * 2 + 1]); }
      return B;
    });
    this._clear(list);
    this.buildings = list.map((B) => {
      const { p, n } = B;
      B.lip = B.kind === KIND.HOUSE || B.kind === KIND.SHED || B.kind === KIND.CANOPY ? 0 : Math.min(0.9, (B.h - B.min) * 0.1);
      B.deck = B.top - B.lip;
      this.roofs.addBox(B.x0, B.z0, B.x1, B.z1, B);
      if ((B.min < 2.5 || B.over) && B.kind !== KIND.CANOPY) {
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          this.walls.addBox(p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1],
            { b: B, ax: p[i * 2], az: p[i * 2 + 1], bx: p[j * 2], bz: p[j * 2 + 1] });
        }
      }
      return B;
    });
  }

  // The map has a few buildings with a street running through them. Most are stations of the
  // elevated railway, whose height above the street is not in the data: they go up on pillars.
  // Where a street only clips a corner, the corner gives way.
  _clear(list) {
    const near = new Grid(48), met = new Map();
    for (const b of list) if (b.kind !== KIND.CANOPY && b.min < 2.5) near.addBox(b.x0, b.z0, b.x1, b.z1, b);
    for (const e of this.edges) {
      if (e.cls > 6) continue;
      const q = e.p;
      for (let i = 0; i < e.n - 1; i++) {
        const k = i * 3, dx = q[k + 3] - q[k], dy = q[k + 4] - q[k + 1], dz = q[k + 5] - q[k + 2], L = hypot(dx, dz) || 1;
        for (let s = 0.5; s < L; s++) {
          const x = q[k] + dx * s / L, y = q[k + 1] + dy * s / L, z = q[k + 2] + dz * s / L, cell = near.at(x, z);
          if (cell) for (const b of cell) {
            if (y > b.top - 0.3 || !within(b.p, b.n, x, z)) continue;
            const m = met.get(b) || { len: 0, y: -99, on: [] }; m.len++; m.y = Math.max(m.y, y); if (m.on[m.on.length - 1] !== e) m.on.push(e); met.set(b, m);
          }
        }
      }
    }
    for (const [b, m] of met) {
      if ((m.len > 5 || b.kind === KIND.CIVIC) && b.h < 40) {
        b.over = true; if (b.kind === KIND.SHOP) b.kind = KIND.CIVIC; b.bottom = m.y + 5; b.top = Math.max(b.top, b.bottom + 3.8); b.min = b.bottom - b.base; b.h = b.top - b.base; continue;
      }
      for (const e of m.on) for (let i = 0; i < e.n - 1; i++) {
        const k = i * 3, ax = e.p[k], az = e.p[k + 2], dx = e.p[k + 3] - ax, dz = e.p[k + 5] - az, L = hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L, side = Math.sign((b.x - ax) * nx + (b.z - az) * nz) || 1, far = e.w / 2 + 0.7;
        for (let v = 0; v < b.n; v++) {
          const px = b.p[v * 2] - ax, pz = b.p[v * 2 + 1] - az, t = (px * dx + pz * dz) / L, o = (px * nx + pz * nz) * side;
          if (t > -3 && t < L + 3 && o < far && o > -9) { b.p[v * 2] += nx * side * (far - o); b.p[v * 2 + 1] += nz * side * (far - o); }
        }
      }
      for (let v = 0; v < b.n; v++) { b.x0 = Math.min(b.x0, b.p[v * 2]); b.x1 = Math.max(b.x1, b.p[v * 2]); b.z0 = Math.min(b.z0, b.p[v * 2 + 1]); b.z1 = Math.max(b.z1, b.p[v * 2 + 1]); }
    }
  }

  // Push a circle out of any wall it overlaps. Writes to out: x, z, hit, nx, nz.
  // `tall` makes bridge parapets higher than they look, so a car that hops is not lost.
  collide(x, z, r, y, out, tall = 0) {
    out.hit = false; out.nx = 0; out.nz = 0;
    for (let pass = 0; pass < 2; pass++) {
      let moved = false;
      this.walls.near(x, z, r + 0.2, (w) => {
        if (y > w.b.top - 0.3 + (w.b.rail ? tall : 0) || y + (w.b.rail ? 0.1 : 1.4) < w.b.bottom) return;
        const dx = w.bx - w.ax, dz = w.bz - w.az, L = dx * dx + dz * dz || 1e-6;
        const t = clamp(((x - w.ax) * dx + (z - w.az) * dz) / L, 0, 1);
        const ox = x - (w.ax + dx * t), oz = z - (w.az + dz * t), q = hypot(ox, oz);
        if (q < r && q > 1e-5) {
          const k = (r - q) / q;
          x += ox * k; z += oz * k;
          out.hit = true; out.nx = ox / q; out.nz = oz / q; moved = true;
        }
      });
      if (!moved) break;
    }
    out.x = x; out.z = z;
    return out.hit;
  }

  // How far along a line the first wall is: 1 when the way is clear.
  sight(x0, y0, z0, x1, y1, z1) {
    const dx = x1 - x0, dz = z1 - z0, L = hypot(dx, dz);
    if (L < 1e-3) return 1;
    let best = 1;
    const steps = Math.ceil(L / 12);
    const seen = new Set();
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      if (t > best) break;
      this.walls.near(x0 + dx * t, z0 + dz * t, 8, (w) => {
        if (seen.has(w)) return;
        seen.add(w);
        const ex = w.bx - w.ax, ez = w.bz - w.az, den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-9) return;
        const a = ((w.ax - x0) * ez - (w.az - z0) * ex) / den;
        const b = ((w.ax - x0) * dz - (w.az - z0) * dx) / den;
        if (a >= 0 && a < best && b >= 0 && b <= 1) {
          const y = lerp(y0, y1, a);
          if (y < w.b.top && y > w.b.bottom) best = a;
        }
      });
    }
    return best;
  }

  // ---------------------------------------------------------------- pavements

  _walks(d) {
    const w = d.walks;
    this.walkNodes = [];
    for (let i = 0; i < w.nodes.length; i += 2) this.walkNodes.push({ x: w.nodes[i] / 10, z: -w.nodes[i + 1] / 10, out: [] });
    this.walkGrid = new Grid(60);
    this.walkEdges = w.edges.map((e, id) => {
      const A = this.walkNodes[e[0]], B = this.walkNodes[e[1]];
      const pts = [A.x, A.z];
      for (let i = 3; i < e.length; i += 2) pts.push(e[i] / 10, -e[i + 1] / 10);
      pts.push(B.x, B.z);
      let len = 0;
      for (let i = 2; i < pts.length; i += 2) len += hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
      const edge = { id, a: e[0], b: e[1], cross: !!e[2], pts, len };
      A.out.push({ e: edge, dir: 1, to: e[1] }); B.out.push({ e: edge, dir: -1, to: e[0] });
      if (len > 4) this.walkGrid.add(pts[0], pts[1], edge);
      return edge;
    });
  }
}

// Is a point inside a ring of [x, z, x, z ...]?
export function within(p, n, x, z) {
  let c = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const zi = p[i * 2 + 1], zj = p[j * 2 + 1];
    if (zi > z !== zj > z && x < (p[j * 2] - p[i * 2]) * (z - zi) / (zj - zi) + p[i * 2]) c = !c;
  }
  return c;
}

// ---------------------------------------------------------------- the river's year

// GloFAS's daily flow for the river that runs through the city, read with riverpulse, with the
// tide and the weather of the same year beside it. `t` is hours since 1 January, 00:00.
//
// West of the city GloFAS has far more water: the Everglades, on its way south. Gates keep it out
// of the canal that leads to this river. In the story somebody opens them. That is the invented
// part. How high the water then stands, street by street, is worked out from the flow by a flood
// model (pipeline/02_flood.py): hour by hour for the days of the story, and as a table of settled
// heights, for a few flows and tides, for the rest of the year.

export class Pulse {
  constructor(d, world) {
    this.d = d; this.world = world;
    this.year = d.year; this.river = d.river;
    this.head = d.reaches[d.head];
    this.own = this.head.q; this.usual = this.head.usual;
    this.days = this.own.length;
    this.far = d.gates ? d.gates.q : this.own.map(() => 0);      // the Everglades, behind the gates
    this.gates = 'story';              // the player's setting: 'story', 'shut' or 'open'
    this.chapter = false;              // a chapter of the story always has the story's gates
    this._course();
    this._heights();
    this.set();
  }

  // the gates' setting, and the day by day flow that follows from it (daily means sit at noon)
  set(gates = this.gates, chapter = this.chapter) {
    this.gates = gates; this.chapter = chapter;
    this.q = this.own.map((v, i) => v + this.gate(i * 24 + 12) * this.far[i]);
    this.peakDay = this.q.indexOf(Math.max(...this.q));
  }
  // 0 shut, 1 open
  gate(t) {
    const m = this.chapter ? 'story' : this.gates;
    if (m !== 'story') return m === 'open' ? 1 : 0;
    const g = this.d.gates; return g ? Math.min(sat((t - g.opens) / g.swing), sat((g.shuts + g.swing - t) / g.swing)) : 0;
  }

  _at(a, t) {                          // hourly series, eased between hours
    const n = a.length, f = ((t % n) + n) % n, i = f | 0;
    return lerp(a[i], a[(i + 1) % n], f - i);
  }
  _daily(a, t) {
    const f = clamp(t / 24 - 0.5, 0, this.days - 1.001), i = f | 0, u = f - i;
    return lerp(a[i], a[i + 1], u * u * (3 - 2 * u));
  }
  flow(t) { return this._daily(this.own, t) + this.gate(t) * this._daily(this.far, t); }           // m3/s
  ratio(t) { return (this.flow(t) + this.d.eps) / (this.usual + this.d.eps); }
  tide(t) { return this.d.tide.length ? this._at(this.d.tide, t) / 100 : 0; }
  // Measured rain comes as the sum of the hour before each full hour, so the middle of that hour is where it is strongest.
  rain(t) { return this._at(this.d.rain, t + 0.5) / 10; }      // mm an hour
  rainOn(day) { let s = 0; for (let h = 1; h <= 24; h++) s += this.d.rain[(day * 24 + h) % this.d.rain.length]; return s / 10; }      // mm in the day
  cloud(t) { return this._at(this.d.cloud, t) / 100; }
  wind(t) { return this._at(this.d.wind, t) / 10; }
  windDir(t) { return this.d.windDir[Math.floor(t) % this.d.windDir.length] * Math.PI / 180; }
  temp(t) { return this._at(this.d.temp, t) / 10; }

  // riverpulse's own colour scale: today against the reach's own usual flow
  colour(ratio) {
    const v = Math.log10(Math.max(ratio, 1e-3)), s = this.d.stops, c = this.d.cols;
    if (v <= s[0]) return c[0].map((k) => k / 255);
    for (let i = 1; i < s.length; i++) {
      if (v <= s[i]) { const u = (v - s[i - 1]) / (s[i] - s[i - 1]); return c[i].map((k, j) => lerp(c[i - 1][j], k, u) / 255); }
    }
    return c[c.length - 1].map((k) => k / 255);
  }

  // The river's course through the city.
  _course() {
    const w = this.world;
    const lines = w.d.river.map((r) => { const p = []; for (let i = 0; i < r.length; i += 2) p.push(r[i] / 10, -r[i + 1] / 10); return p; });
    this.line = lines[0] || [];
    this.lineAt = [0];
    for (let i = 2; i < this.line.length; i += 2) this.lineAt.push(this.lineAt[this.lineAt.length - 1] + hypot(this.line[i] - this.line[i - 2], this.line[i + 1] - this.line[i - 1]));
    const L = this.lineAt[this.lineAt.length - 1] || 1;
    this.length = L;
  }

  // What the model worked out: how far the water stands above the sea, on a 50 m grid. Dry ground
  // has a value too, just under the ground, so the water can be one smooth sheet.
  _heights() {
    const w = this.world, f = this.d.flood;
    const read = (s) => { const raw = atob(s), a = new Float32Array(raw.length); for (let i = 0; i < a.length; i++) a[i] = raw.charCodeAt(i) / f.steps + f.low; return a; };
    this.wS = f.cell; this.wx = Math.ceil(2 * w.hx / f.cell) + 1; this.wz = f.nz; this.wn = f.nx;   // columns past wn are open bay
    this.maps = read(f.heights); this.hours = read(f.story.heights);
    // the speeds: one byte each, 80 steps to 1 m/s; over land 128 is still water
    const bytes = (s) => { const raw = atob(s), a = new Uint8Array(raw.length); for (let i = 0; i < a.length; i++) a[i] = raw.charCodeAt(i); return a; };
    this.pace = { land: bytes(f.speeds), days: bytes(f.story.speeds), river: bytes(f.river.speeds), hours: bytes(f.story.river) };
    this.R = new Float32Array(this.wx * this.wz);
    this.for = [-1, -9, -9]; this.count = 0;
  }
  // The water right now. On the days of the story it comes from the run made for them.
  _water(t, flow, sea) {
    const f = this.d.flood, s = f.story, h = t - s.start, story = (this.chapter || this.gates === 'story') && h >= 0 && h <= s.hours - 1, F = this.for;
    // where to read the speeds: [table, first entry, share of the next one]
    const pick = (T, at, last) => { const i = Math.min(at | 0, Math.max(0, last - 1)); return [T, i, last ? sat(at - i) : 0]; };
    if (story) this.mix = { land: pick(this.pace.days, h / s.every, Math.floor((s.hours - 1) / s.every)), river: [...pick(this.pace.hours, h, s.hours - 1), f.river.n] };
    else { let i = 0; while (i < f.flows.length - 2 && flow > f.flows[i + 1]) i++; const u = sat((flow - f.flows[i]) / (f.flows[i + 1] - f.flows[i])); this.mix = { land: [this.pace.land, i, u], river: [this.pace.river, i, u, f.river.n] }; }
    if (story) { if (Math.abs(h - F[2]) > 0.004) this._hour(h); } else if (F[2] !== -9 || Math.abs(flow - F[0]) > 0.3 + flow * 0.002 || Math.abs(sea - F[1]) > 0.004) this._raise(flow, sea);
  }
  _hour(h) {
    const nx = this.d.flood.nx, nz = this.wz, n = nx * nz, s = this.d.flood.story, i = Math.min(h | 0, s.hours - 2), u = h - i, M = this.hours, at = i * n;
    for (let j = 0; j < nz; j++) for (let c = 0, o = j * this.wx, m = at + j * nx; c < nx; c++, o++, m++) this.R[o] = M[m] + (M[m + n] - M[m]) * u;
    this.for = [-1, -9, h]; this.count++;
  }
  // the table for this flow and this tide, between the nearest values worked out
  _raise(flow, sea) {
    const f = this.d.flood, find = (a, v) => { let i = 0; while (i < a.length - 2 && v > a[i + 1]) i++; return [i, sat((v - a[i]) / (a[i + 1] - a[i]))]; };
    const [q, u] = find(f.flows, flow), [k, v] = find(f.tides, sea), nx = f.nx, n = nx * f.nz, at = (k * f.flows.length + q) * n, up = f.flows.length * n;
    const M = this.maps, a = (1 - u) * (1 - v), b = u * (1 - v), c = (1 - u) * v, d = u * v;
    for (let j = 0; j < f.nz; j++) for (let i = 0, o = j * this.wx, m = at + j * nx; i < nx; i++, o++, m++) this.R[o] = a * M[m] + b * M[m + n] + c * M[m + up] + d * M[m + n + up];
    this.for = [flow, sea, -9]; this.count++;
  }
  // how far the water stands above the sea here, in metres
  riseAt(x, z) {
    const w = this.world, S = this.wS;
    const fx = clamp((x + w.hx) / S, 0, this.wx - 1.001), fz = clamp((z + w.hz) / S, 0, this.wz - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * this.wx + i, R = this.R;
    return (R[k] * (1 - u) + R[k + 1] * u) * (1 - v) + (R[k + this.wx] * (1 - u) + R[k + this.wx + 1] * u) * v;
  }

  // The closest point on the river's course.
  along(x, z) {
    const p = this.line;
    if (p.length < 4) return null;
    let bd = 1e9, out = null;
    for (let i = 0; i < p.length - 2; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L = dx * dx + dz * dz || 1e-6;
      const t = clamp(((x - p[i]) * dx + (z - p[i + 1]) * dz) / L, 0, 1);
      const q = hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t);
      if (q < bd) { bd = q; out = { d: q, s: this.lineAt[i / 2] + Math.sqrt(L) * t, hx: dx / Math.sqrt(L), hz: dz / Math.sqrt(L), x: p[i] + dx * t, z: p[i + 1] + dz * t }; }
    }
    return out;
  }

  pointAt(s) {
    const p = this.line, a = this.lineAt;
    s = clamp(s, 0, this.length - 0.01);
    let i = 0;
    while (i < a.length - 2 && a[i + 1] < s) i++;
    const t = (s - a[i]) / Math.max(a[i + 1] - a[i], 1e-6);
    return { x: lerp(p[i * 2], p[i * 2 + 2], t), z: lerp(p[i * 2 + 1], p[i * 2 + 3], t),
      hx: (p[i * 2 + 2] - p[i * 2]) / (a[i + 1] - a[i]), hz: (p[i * 2 + 3] - p[i * 2 + 1]) / (a[i + 1] - a[i]) };
  }

  // Set once a frame; everything else reads these.
  update(t) {
    this.t = t;
    const flow = this.flow(t), sea = this.tide(t), top = this.pointAt(0);
    this._water(t, flow, sea);
    this.now = { flow, gate: this.gate(t), ratio: this.ratio(t), rise: this.riseAt(top.x, top.z), sea, rain: this.rain(t), cloud: this.cloud(t), wind: this.wind(t) };
    return this.now;
  }
  levelAt(x, z) { return this.now.sea + this.riseAt(x, z); }
  // The share of street corners within half a kilometre of the river that stand in water.
  soaked() {
    if (!this.corners) this.corners = this.world.nodes.filter((n) => { if (n.degree < 3 || n.el > 0.3) return false; const r = this.along(n.x, n.z); return r && r.d < 500; });
    if (this.soakAt === undefined || Math.abs(this.t - this.soakAt) > 0.1 || this.soakQ !== this.q) { this.soakAt = this.t; this.soakQ = this.q; let k = 0; for (const n of this.corners) if (this.levelAt(n.x, n.z) - n.y > 0.1) k++; this.soak = k / Math.max(1, this.corners.length); }
    return this.soak;
  }
  depthAt(x, z) { return this.levelAt(x, z) - this.world.floorAt(x, z, this.levelAt(x, z) + 0.3); }

  // How fast the water runs here, in m/s, where it is `depth` metres deep. The speeds come from the flood model.
  currentAt(x, z, out, depth) {
    out.x = out.z = 0;
    if (depth <= 0) return out;
    const w = this.world, cls = w.classAt(x, z);
    if (cls === WATER) return this._channel(x, z, out);
    if (depth === undefined) { depth = this.depthAt(x, z); if (depth <= 0) return out; }
    const W = this._slope(x, z), all = hypot(W.x, W.z), k = Math.pow(Math.min(depth, 2.5), 2 / 3);
    if (!all) return out;
    if (cls !== ROAD && cls !== LOT && cls !== WALK) { out.x = W.x * k; out.z = W.z * k; return out; }
    // Walls keep the water in the street, so it follows the street that points best downhill. A street across the slope has none.
    let best = null, on = 0;
    for (const l of w.linesAt(x, z)) { const v = W.x * l[0] + W.z * l[1]; if (!best || Math.abs(v) > Math.abs(on)) { best = l; on = v; } }
    if (best) { const v = Math.sign(on) * Math.sqrt(all * Math.abs(on)) * k * SMOOTH; out.x = best[0] * v; out.z = best[1] * v; } else { out.x = W.x * k * SMOOTH; out.z = W.z * k * SMOOTH; }
    return out;
  }
  // In the river: the mean speed of this stretch, spread over its width, and nothing in the docks beside it.
  // Past the last point the model has, the water spreads into the bay.
  _channel(x, z, out) {
    const f = this.d.flood, R = f.river, r = this.along(x, z); if (!r) return out;
    const a = clamp((r.s - R.start) / R.step, 0, R.n - 1.001), i = a | 0, u = a - i, side = 2 * r.d / lerp(R.widths[i], R.widths[i + 1], u); if (side >= 1) return out;
    const [T, at, share, n] = this.mix.river, v = (k) => lerp(T[k + i], T[k + i + 1], u), past = r.s - R.start - R.step * (R.n - 1);
    const mean = lerp(v(at * n), v((at + 1) * n), share) / 80, V = mean * 1.1 * (1 - Math.pow(side, 10)) * sat(1 - past / 350); out.x = r.hx * V; out.z = r.hz * V; return out;
  }
  // Over land: the speed the model gives one metre of water, as a mean over the gardens and streets around.
  _slope(x, z) {
    const w = this.world, f = this.d.flood, S = f.cell, a = clamp((x + w.hx) / S, 0, f.nx - 1.001), b = (z + w.hz) / S - f.row, W = this._W || (this._W = { x: 0, z: 0 }); W.x = W.z = 0;
    if (b < 0 || b > f.rows - 1 || (x + w.hx) / S > f.nx) return W;
    const i = a | 0, j = Math.min(b | 0, f.rows - 2), u = a - i, v = b - j, k = j * f.nx + i, half = f.rows * f.nx, [T, at, share] = this.mix.land;
    const get = (o) => (T[o] * (1 - u) + T[o + 1] * u) * (1 - v) + (T[o + f.nx] * (1 - u) + T[o + f.nx + 1] * u) * v - 128, both = (o) => (share < 0.999 ? get(at * 2 * half + o) * (1 - share) : 0) + (share > 0.001 ? get((at + 1) * 2 * half + o) * share : 0);
    W.x = both(k) / 80; W.z = both(half + k) / 80; return W;
  }
}

export { dayOf };
