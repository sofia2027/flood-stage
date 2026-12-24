// Small helpers shared by every part of the game.

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sat = (v) => clamp(v, 0, 1);
export const smooth = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const hypot = (x, y) => Math.sqrt(x * x + y * y);

// What went wrong, in words for somebody who only wanted to play.
export function trouble(e) {
  const s = String((e && e.message) || e);
  if (/webgl/i.test(s)) return 'The game needs WebGL 2, and this browser does not offer it. Try a current Chrome, Edge, Firefox or Safari with hardware acceleration switched on.';
  if (/fetch|network|load failed|answered \d/i.test(s)) return 'Part of the city did not arrive. Check your connection, then load the page again.';
  return `The city could not be loaded: ${s}`;
}

// Smallest signed turn from angle a to angle b.
export function turn(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

// A repeatable random number in 0..1 from one or two whole numbers.
export function hash(a, b = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// A small seeded generator, for things that must come out the same every time.
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = (list, r = Math.random()) => list[Math.min(list.length - 1, Math.floor(r * list.length))];

// Things filed by square, so "what is near here" never looks at the whole city.
export class Grid {
  constructor(size) { this.size = size; this.map = new Map(); }
  key(i, j) { return (i + 4096) * 8192 + (j + 4096); }
  add(x, z, item) { this._put(Math.floor(x / this.size), Math.floor(z / this.size), item); }
  _put(i, j, item) {
    const k = this.key(i, j);
    const a = this.map.get(k);
    if (a) a.push(item); else this.map.set(k, [item]);
  }
  addBox(x0, z0, x1, z1, item) {
    const s = this.size;
    const i0 = Math.floor(Math.min(x0, x1) / s), i1 = Math.floor(Math.max(x0, x1) / s);
    const j0 = Math.floor(Math.min(z0, z1) / s), j1 = Math.floor(Math.max(z0, z1) / s);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) this._put(i, j, item);
  }
  at(x, z) { return this.map.get(this.key(Math.floor(x / this.size), Math.floor(z / this.size))); }
  // Calls fn for every item in squares touching the circle. Items may repeat.
  near(x, z, r, fn) {
    const s = this.size;
    const i0 = Math.floor((x - r) / s), i1 = Math.floor((x + r) / s);
    const j0 = Math.floor((z - r) / s), j1 = Math.floor((z + r) / s);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const a = this.map.get(this.key(i, j));
        if (a) for (let n = 0; n < a.length; n++) fn(a[n]);
      }
    }
  }
}

// A priority queue for route finding.
export class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], key = k.pop(), val = v.pop();
    const n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= key) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = key; v[i] = val;
    }
    return top;
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Dates are counted in whole days from 1 January of the river year.
export function dayDate(year, day) { return new Date(Date.UTC(year, 0, 1 + Math.floor(day))); }
export function dateText(year, day) {
  const d = dayDate(year, day);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export function weekday(year, day) { return DAYS[dayDate(year, day).getUTCDay()]; }
// 2.4, 11 or 230: a ratio as people say it
export const times = (r) => (r < 10 ? r.toFixed(1) : String(r < 100 ? Math.round(r) : Math.round(r / 10) * 10));
export function dayOf(year, month, date) { return Math.round((Date.UTC(year, month - 1, date) - Date.UTC(year, 0, 1)) / 864e5); }
export function clockText(h) {
  const m = Math.floor(((h % 24) + 24) % 24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
