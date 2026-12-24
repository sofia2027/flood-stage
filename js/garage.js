// The vehicles. Cars are stretched over a side profile, the way a clay model starts from a
// drawing: a lower body with real wheel arches, then a glasshouse on top. All face +z.

import { Model, DARK, STEEL, WHITE } from './shapes.js';
import { clamp, lerp, TAU } from './util.js';

const PAINT = [255, 255, 255], BLACK = [22, 23, 26], TRIM = [40, 42, 46], CHROME = [214, 218, 222];

// A line through points, eased a little at each one.
function curve(pts) {
  return (z) => {
    if (z >= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (z >= pts[i][0]) { const t = (pts[i - 1][0] - z) / (pts[i - 1][0] - pts[i][0]); return lerp(pts[i - 1][1], pts[i][1], t); }
    return pts[pts.length - 1][1];
  };
}

// far: the same car with a fifth of the detail, for when it is a street away.
function car(s, far = false) {
  const m = new Model(), H = s.L / 2, r = s.wheel, arch = r * 1.17, zF = s.axleF, zR = s.axleR;
  const top = curve(s.deck), low = s.sill, W = s.W / 2;
  // stations along the car, close together around the wheels
  const Z = new Set(far ? [H, H - 0.2, -H, -H + 0.2] : [H, H - 0.05, H - 0.14, H - 0.3, -H, -H + 0.05, -H + 0.14, -H + 0.3]), steps = far ? 4 : 12;
  for (const a of [zF, zR]) for (let i = 0; i <= steps; i++) Z.add(a + Math.cos(i / steps * Math.PI) * arch * 0.9999);
  for (const [z] of s.deck) Z.add(z);
  if (!far) for (let z = -H + 0.5; z < H; z += 0.42) Z.add(z);
  const zs = [...Z].filter((z) => z <= H && z >= -H).sort((a, b) => b - a).filter((z, i, a) => i === 0 || a[i - 1] - z > (far ? 0.06 : 0.018) || i === a.length - 1);
  const plan = (z) => { const e = (H - Math.abs(z)) / s.round; return e >= 1 ? 1 : 1 - (z > 0 ? s.nose : s.tail) * (1 - Math.max(e, 0)) ** 2.2; };
  const under = (z) => { let y = low; const e = (H - Math.abs(z)) / 0.55; if (e < 1) y = lerp(low + (z > 0 ? s.chinF : s.chinR), low, clamp(e, 0, 1)); for (const a of [zF, zR]) { const d = Math.abs(z - a); if (d < arch) y = Math.max(y, r + Math.sqrt(Math.max(arch * arch - d * d, 0))); } return y; };
  const flare = (z) => { let f = 0; for (const a of [zF, zR]) f = Math.max(f, Math.exp(-(((z - a) / (arch * 1.25)) ** 2)) * s.flare); return f; };
  const rows = zs.map((z) => {
    const p = plan(z), yt = top(z), yb = Math.min(under(z), yt - 0.09), w = W * p, f = flare(z), h = yt - yb, c = s.crown * p, sh = s.shoulder;
    const half = [[w * 0.965 + f * 0.6, yb], [w + f, yb + h * 0.12], [w + f * 0.8, yb + h * 0.48], [w * (1 - sh * 0.35) + f * 0.25, yb + h * 0.80], [w * (1 - sh * 0.7), yt - 0.035], [w * (1 - sh) - 0.035, yt], [w * 0.55, yt + c * 0.75], [0, yt + c]].filter((_, i) => !far || i === 0 || i === 2 || i === 5 || i === 7);
    return [...half.map(([x, y]) => [-x, y, z]), ...half.slice(0, -1).reverse().map(([x, y]) => [x, y, z])];
  });
  const cols = rows[0].length, mid = (cols - 1) / 2, two = s.two;
  m.skin(rows, (i, j) => { const a = Math.min(j, cols - 2 - j), z = (zs[i] + zs[i + 1]) / 2; if (a === 0 && s.cladding) return [TRIM, 0]; if (two && a >= 1 && z < two[0] && z > two[1]) return [WHITE, 0]; return [PAINT, 1]; }, (i) => [0, 0.5, (zs[i] + zs[i + 1]) / 2 * 0.93]);
  for (const e of [0, zs.length - 1]) {                          // close both ends
    const R = rows[e], z = zs[e], c = [0, (R[0][1] + R[mid][1]) / 2, z];
    for (let j = 0; j < cols - 1; j++) if (e === 0) m.tri(c, R[j + 1], R[j], PAINT, 1); else m.tri(c, R[j], R[j + 1], PAINT, 1);
    if (e === 0) m.tri(c, R[0], R[cols - 1], PAINT, 1); else m.tri(c, R[cols - 1], R[0], PAINT, 1);
  }
  // dark floor and wheel wells
  m.save().move(0, low + 0.12, 0).box(s.W - 0.42, 0.2, s.L - 0.5, BLACK).back();
  for (const a of [zF, zR]) { const y0 = low + 0.06, y1 = r + arch * 0.98; m.save().move(0, (y0 + y1) / 2, a).box(s.W - 0.5, y1 - y0, arch * 1.96, BLACK).back(); }

  // the glasshouse
  if (s.cab) {
    const c = s.cab, belt = (z) => top(clamp(z, c.back[0] + 0.02, c.front[0])) - 0.02;
    const roofY = curve([[c.front[0], belt(c.front[0])], [c.front[1], c.y - 0.03], [lerp(c.front[1], c.back[1], 0.35), c.y], [c.back[1], c.y - (c.drop || 0.03)], [c.back[0], belt(c.back[0])]]);
    const zz = far ? [c.front[0], c.front[1], c.back[1], c.back[0]] : [c.front[0], lerp(c.front[0], c.front[1], 0.33), lerp(c.front[0], c.front[1], 0.67), c.front[1], ...c.pillars.flatMap((q) => [q + 0.05, q - 0.05]), lerp(c.front[1], c.back[1], 0.35), c.back[1], lerp(c.back[1], c.back[0], 0.5), c.back[0]].sort((a, b) => b - a).filter((z, i, a) => i === 0 || a[i - 1] - z > 0.012);
    const G = zz.map((z) => {
      const y = roofY(z), b = belt(z), t = clamp((y - b) / (c.y - b), 0, 1), wb = W * plan(z) * (1 - s.shoulder) - 0.02, wt = lerp(wb, c.w / 2, t), cr = 0.05 * t + 0.02;
      const half = [[wb, b], [lerp(wb, wt, 0.55), lerp(b, y, 0.55)], [wt, y - 0.045 * t], [wt - 0.075, y], [wt * 0.5, y + cr * 0.8], [0, y + cr]].filter((_, i) => !far || i === 0 || i === 3 || i === 5);
      return [...half.map(([x, q]) => [-x, q, z]), ...half.slice(0, -1).reverse().map(([x, q]) => [x, q, z])];
    });
    const gc = G[0].length;
    m.skin(G, (i, j) => {
      const near = Math.min(j, gc - 2 - j), a = far && near ? 3 : near, z = (zz[i] + zz[i + 1]) / 2;
      if (a === 2) return [s.blackRoof ? BLACK : PAINT, s.blackRoof ? 0 : 1];
      const pillar = c.pillars.some((q) => Math.abs(q - z) < 0.045), panel = c.panel && z < c.panel;
      if (a < 2) return panel ? [PAINT, 1] : pillar ? [BLACK, 0] : [WHITE, 2];
      if (z > c.front[1]) return [WHITE, 2];
      if (z < c.back[1]) return c.panel ? [PAINT, 1] : [WHITE, 2];
      return s.blackRoof ? [BLACK, 2] : [PAINT, 1];
    }, (i) => [0, c.y - 0.45, (zz[i] + zz[i + 1]) / 2]);
  }

  // faces: lamps, grille, plates
  const yF = top(H - 0.02), wF = W * plan(H - 0.03), wB = W * plan(-H + 0.03), yB = top(-H + 0.02);
  const f = s.face;
  for (const q of [-1, 1]) {
    m.save().move(q * (wF - f.lamp[0] / 2 - 0.03), yF - f.lampY, H - 0.035).turn('Y', q * 0.24).move(0, 0, 0.025).box(f.lamp[0], f.lamp[1], 0.08, WHITE, 4).back();
    m.save().move(q * (wB - f.tail[0] / 2 - 0.02), yB - f.tailY, -H + 0.03).turn('Y', -q * 0.2).box(f.tail[0], f.tail[1], 0.09, [190, 20, 24], 5).back();
    if (far) continue;
    m.save().move(q * (wF - f.lamp[0] / 2 - 0.03), yF - f.lampY, H - 0.035).turn('Y', q * 0.24).box(f.lamp[0] + 0.03, f.lamp[1] + 0.03, 0.09, BLACK).back();
    // mirrors
    if (s.cab) m.save().move(q * (W * (1 - s.shoulder) + 0.10), top(s.cab.front[0] - 0.3) + 0.1, s.cab.front[0] - 0.42).box(0.2, 0.13, 0.1, PAINT, 1).back();
    m.save().move(q * 0.45 * W, s.sill + 0.05, -H + 0.06).turn('X', Math.PI / 2).tube(0.04, 0.04, 0.12, 7, STEEL, 3).back();
  }
  if (f.bar) m.save().move(0, yB - f.tailY, -H + 0.022).box(wB * 1.5, 0.035, 0.05, [190, 20, 24], 5).back();
  m.save().move(0, yF - f.grilleY, H - 0.004).box(f.grille[0], f.grille[1], 0.04, BLACK).back();
  if (far) { if (s.extra) s.extra(m, { top, W, H }); return m; }
  if (f.chrome) m.save().move(0, yF - f.grilleY + f.grille[1] / 2, H + 0.006).box(f.grille[0] + 0.05, 0.035, 0.04, CHROME, 3).back();
  m.save().move(0, s.sill + s.chinF + 0.06, H - 0.02).box(wF * 1.7, 0.1, 0.1, TRIM).back().save().move(0, s.sill + s.chinR + 0.06, -H + 0.02).box(wB * 1.7, 0.12, 0.1, TRIM).back();
  m.save().move(0, yB - f.tailY - 0.17, -H - 0.005).box(0.32, 0.16, 0.02, [236, 238, 226]).back();
  // door lines and handles, drawn just off the surface
  if (s.doors) for (const q of [-1, 1]) {
    const y0 = s.sill + 0.09, x = W + 0.006;
    for (const z of s.doors) m.save().move(q * (x - 0.012), lerp(y0, top(z), 0.5) - 0.02, z).box(0.02, (top(z) - y0) * 0.74, 0.014, BLACK).back();
    for (let i = 0; i < s.doors.length - 1; i++) m.save().move(q * (W - 0.012 - s.shoulder * W * 0.3), lerp(s.sill, top(0), 0.80), s.doors[i + 1] + 0.17).box(0.035, 0.028, 0.15, s.face.chrome ? CHROME : PAINT, s.face.chrome ? 3 : 1).back();
  }
  if (s.extra) s.extra(m, { top, W, H });
  return m;
}

export function wheel() {                                         // rolls about x; radius 1, width 1
  const m = new Model(); m.save().move(-0.5, 0, 0).turn('Z', -Math.PI / 2);
  const ring = (r0, y0, r1, y1, n, col, k) => { const rows = [[], []]; for (let i = 0; i <= n; i++) { const a = i / n * TAU; rows[0].push([Math.cos(a) * r0, y0, Math.sin(a) * r0]); rows[1].push([Math.cos(a) * r1, y1, Math.sin(a) * r1]); } return [rows, col, k]; };
  for (const [rows, col, k] of [ring(0.93, 0, 1, 0.1, 22, [26, 26, 28], 0), ring(1, 0.1, 1, 0.9, 22, [30, 30, 32], 0), ring(1, 0.9, 0.93, 1, 22, [26, 26, 28], 0)]) m.skin(rows, () => [col, k], [0, 0.5, 0]);
  for (const y of [0.0, 1.0]) { const s = y ? 1 : -1; m.skin(ring(0.93, y, 0.70, y - s * 0.02, 22, 0, 0)[0], () => [[26, 26, 28], 0], [0, 0.5, 0]); m.skin(ring(0.70, y - s * 0.02, 0.66, y - s * 0.2, 22, 0, 0)[0], () => [CHROME, 3], [0, y + s, 0]); m.save().move(0, y - s * 0.24, 0).tube(0.66, 0.66, 0.02, 14, [46, 46, 50], 3).back(); for (let i = 0; i < 5; i++) m.save().move(0, y - s * 0.09, 0).turn('Y', i / 5 * TAU).move(0.35, 0, 0).box(0.66, 0.1, 0.17, CHROME, 3).back(); m.save().move(0, y - s * 0.12, 0).tube(0.15, 0.15, 0.1, 8, CHROME, 3).back(); }
  m.back(); return m;
}

// A wheel seen from a distance: a dark drum with a bright disc on each side.
export function hub() {
  const m = new Model(); m.save().move(-0.5, 0, 0).turn('Z', -Math.PI / 2).tube(1, 1, 1, 10, [28, 28, 30], 0).move(0, -0.015, 0).tube(0.64, 0.64, 1.03, 8, CHROME, 3).back(); return m;
}

const lightbar = (y, z) => (m) => {
  m.save().move(0, y, z).box(1.1, 0.05, 0.3, BLACK).move(0, 0.07, 0); m.save().move(-0.29, 0, 0).box(0.5, 0.1, 0.27, WHITE, 8).back().save().move(0.29, 0, 0).box(0.5, 0.1, 0.27, WHITE, 9).back().back();
};
const spoiler = (y, z, w) => (m) => { for (const x of [-w * 0.33, w * 0.33]) m.save().move(x, y - 0.09, z).box(0.04, 0.2, 0.16, BLACK).back(); m.save().move(0, y + 0.02, z - 0.04).turn('X', 0.12).box(w, 0.035, 0.3, PAINT, 1).back(); };

const base = { round: 0.62, nose: 0.17, tail: 0.13, crown: 0.045, shoulder: 0.10, flare: 0.028, sill: 0.2, chinF: 0.06, chinR: 0.1, wheel: 0.33, tread: 0.23 };
const SEDAN = {
  ...base, L: 4.75, W: 1.86, axleF: 1.42, axleR: -1.38, deck: [[2.375, 0.66], [2.2, 0.74], [1.2, 0.89], [0.95, 0.92], [-0.6, 0.95], [-1.55, 0.99], [-2.2, 0.98], [-2.375, 0.90]],
  cab: { front: [1.08, 0.32], back: [-1.72, -1.0], y: 1.43, w: 1.2, pillars: [-0.18, -0.92] }, doors: [0.86, -0.16, -1.05], face: { lamp: [0.42, 0.13], lampY: 0.06, tail: [0.42, 0.14], tailY: 0.1, grille: [0.95, 0.16], grilleY: 0.17, chrome: true },
};
const SPECS = {
  sedan: { name: 'Cayo', ...SEDAN, mass: 1450, power: 9.2, top: 52, grip: 1.0 },
  taxi: { name: 'Taxi', ...SEDAN, mass: 1500, power: 8.4, top: 46, grip: 0.95, extra: (m) => { m.save().move(0, 1.54, -0.25).box(0.62, 0.17, 0.2, [255, 226, 120], 12).back(); for (const q of [-1, 1]) m.save().move(q * 0.932, 0.66, -0.2).box(0.012, 0.11, 2.2, BLACK).back(); } },
  police: { name: 'Patrol car', ...SEDAN, L: 4.95, axleF: 1.5, axleR: -1.42, mass: 1700, power: 11.2, top: 60, grip: 1.12, floor: 0.17, two: [0.9, -1.05], deck: [[2.475, 0.7], [2.28, 0.79], [1.2, 0.93], [0.95, 0.95], [-0.6, 0.98], [-1.55, 1.02], [-2.3, 1.01], [-2.475, 0.93]],
    extra: (m) => { lightbar(1.55, -0.3)(m); m.save().move(0, 0.55, 2.5).box(1.3, 0.34, 0.06, BLACK).back(); for (const q of [-1, 1]) m.save().move(q * 0.936, 0.72, -0.12).box(0.012, 0.13, 1.5, [38, 78, 158]).back(); } },
  coupe: { name: 'Viento', ...base, L: 4.55, W: 1.92, sill: 0.16, wheel: 0.345, tread: 0.27, axleF: 1.38, axleR: -1.33, flare: 0.055, shoulder: 0.13, round: 0.8, nose: 0.24, deck: [[2.275, 0.55], [2.0, 0.66], [1.1, 0.81], [0.8, 0.85], [-0.7, 0.88], [-1.5, 0.95], [-2.0, 0.96], [-2.275, 0.86]],
    cab: { front: [0.94, 0.05], back: [-1.75, -0.78], y: 1.27, w: 1.08, pillars: [-0.72], drop: 0.05 }, doors: [0.7, -0.62], face: { lamp: [0.46, 0.09], lampY: 0.08, tail: [0.5, 0.09], tailY: 0.1, grille: [1.15, 0.14], grilleY: 0.2, bar: true }, mass: 1380, power: 13.2, top: 68, grip: 1.22, floor: 0.14, extra: spoiler(1.02, -2.02, 1.35) },
  super: { name: 'Relámpago', ...base, L: 4.6, W: 2.02, sill: 0.13, wheel: 0.35, tread: 0.31, axleF: 1.40, axleR: -1.32, flare: 0.075, shoulder: 0.16, round: 1.0, nose: 0.30, tail: 0.08, crown: 0.03, deck: [[2.3, 0.42], [2.0, 0.55], [1.2, 0.73], [0.95, 0.78], [-0.4, 0.84], [-1.2, 0.93], [-2.0, 0.93], [-2.3, 0.84]],
    cab: { front: [1.22, 0.02], back: [-1.72, -0.52], y: 1.13, w: 1.0, pillars: [-0.55], drop: 0.02 }, doors: [0.78, -0.5], blackRoof: true, face: { lamp: [0.5, 0.06], lampY: 0.05, tail: [0.55, 0.05], tailY: 0.09, grille: [1.3, 0.12], grilleY: 0.2, bar: true }, mass: 1320, power: 17.5, top: 84, grip: 1.42, floor: 0.11, behind: true,
    extra: (m) => { spoiler(1.07, -2.08, 1.62)(m); for (const q of [-1, 1]) m.save().move(q * 0.99, 0.56, -0.62).box(0.05, 0.24, 0.5, BLACK).back(); } },
  suv: { name: 'Palmetto', ...base, L: 4.85, W: 1.99, sill: 0.3, wheel: 0.395, tread: 0.26, axleF: 1.47, axleR: -1.42, round: 0.5, nose: 0.13, tail: 0.09, flare: 0.045, cladding: true, deck: [[2.425, 0.86], [2.25, 0.98], [1.25, 1.10], [1.0, 1.12], [-2.2, 1.15], [-2.425, 1.08]],
    cab: { front: [1.2, 0.52], back: [-2.34, -1.98], y: 1.76, w: 1.36, pillars: [-0.02, -1.0, -1.92], drop: 0.05 }, doors: [0.98, -0.02, -1.0], face: { lamp: [0.36, 0.16], lampY: 0.08, tail: [0.22, 0.34], tailY: 0.14, grille: [1.0, 0.26], grilleY: 0.2, chrome: true }, mass: 2050, power: 9.6, top: 52, grip: 0.98, floor: 0.28,
    extra: (m) => { for (const q of [-1, 1]) m.save().move(q * 0.62, 1.86, -0.75).box(0.04, 0.04, 2.0, STEEL, 3).back(); } },
  pickup: { name: 'Gladesman', ...base, L: 5.55, W: 2.03, sill: 0.36, wheel: 0.42, tread: 0.28, axleF: 1.82, axleR: -1.66, round: 0.42, nose: 0.12, tail: 0.04, flare: 0.055, cladding: true, deck: [[2.775, 0.95], [2.62, 1.06], [1.65, 1.15], [1.35, 1.17], [-2.7, 1.2], [-2.775, 1.18]],
    cab: { front: [1.5, 0.86], back: [-0.98, -0.72], y: 1.88, w: 1.42, pillars: [0.32, -0.52], drop: 0.03 }, doors: [1.3, 0.3, -0.75], face: { lamp: [0.34, 0.2], lampY: 0.13, tail: [0.2, 0.36], tailY: 0.24, grille: [1.15, 0.34], grilleY: 0.24, chrome: true }, mass: 2300, power: 9.4, top: 50, grip: 0.94, floor: 0.45,
    extra: (m) => { m.save().move(0, 1.235, -1.88).box(1.52, 0.03, 1.66, BLACK).back(); for (const q of [-1, 1]) m.save().move(q * 0.86, 1.25, -1.88).box(0.12, 0.07, 1.72, TRIM).back(); } },
  hatch: { name: 'Colibrí', ...base, L: 3.85, W: 1.74, axleF: 1.22, axleR: -1.18, wheel: 0.31, round: 0.5, deck: [[1.925, 0.72], [1.75, 0.82], [1.15, 0.94], [0.95, 0.96], [-1.7, 1.0], [-1.925, 0.94]],
    cab: { front: [1.18, 0.42], back: [-1.8, -1.36], y: 1.5, w: 1.18, pillars: [-0.1, -1.0], drop: 0.06 }, doors: [0.84, -0.1, -0.92], face: { lamp: [0.36, 0.17], lampY: 0.09, tail: [0.18, 0.28], tailY: 0.12, grille: [0.8, 0.12], grilleY: 0.2 }, mass: 1100, power: 8.2, top: 45, grip: 1.0 },
  van: { name: 'Costa van', ...base, L: 5.7, W: 2.02, sill: 0.26, axleF: 1.95, axleR: -1.75, wheel: 0.36, round: 0.36, nose: 0.12, tail: 0.03, shoulder: 0.05, flare: 0.02, deck: [[2.85, 0.86], [2.7, 1.0], [2.1, 1.14], [1.9, 1.17], [-2.8, 1.17], [-2.85, 1.17]],
    cab: { front: [2.12, 1.4], back: [-2.84, -2.78], y: 2.42, w: 1.72, pillars: [0.62], drop: 0.0, panel: 0.62 }, doors: [1.72, 0.62], face: { lamp: [0.3, 0.24], lampY: 0.1, tail: [0.13, 0.5], tailY: 0.3, grille: [1.0, 0.18], grilleY: 0.18 }, mass: 2400, power: 7.4, top: 42, grip: 0.86, floor: 0.3 },
  classic: { name: 'Biscaya ’59', ...base, L: 5.35, W: 1.98, sill: 0.24, axleF: 1.62, axleR: -1.5, wheel: 0.345, round: 0.4, nose: 0.1, tail: 0.1, crown: 0.02, shoulder: 0.05, flare: 0.0, two: null, deck: [[2.675, 0.72], [2.5, 0.83], [1.3, 0.88], [1.05, 0.9], [-1.2, 0.92], [-1.9, 0.98], [-2.55, 1.04], [-2.675, 0.98]],
    cab: { front: [1.0, 0.52], back: [0.48, 0.5], y: 1.32, w: 1.36, pillars: [], drop: 0.0 }, doors: [0.78, -0.6], face: { lamp: [0.42, 0.17], lampY: 0.12, tail: [0.12, 0.3], tailY: 0.0, grille: [1.4, 0.2], grilleY: 0.26, chrome: true }, open: true, mass: 1750, power: 9.0, top: 48, grip: 0.84, floor: 0.2,
    extra: (m) => { m.save().move(0, 0.945, -0.42).box(1.5, 0.05, 1.85, [52, 40, 38]).back(); for (const z of [-0.02, -1.1]) { m.save().move(0, 0.93, z).box(1.42, 0.2, 0.5, [236, 222, 200]).back().save().move(0, 1.12, z - 0.27).turn('X', -0.2).box(1.42, 0.42, 0.12, [236, 222, 200]).back(); } for (const q of [-1, 1]) { m.save().move(q * 0.94, 1.1, -2.15).turn('X', 0.08).box(0.06, 0.24, 1.0, PAINT, 1, [0.4, 0.7]).back(); m.save().move(q * 1.0, 0.72, -0.1).box(0.02, 0.05, 4.4, CHROME, 3).back(); } m.save().move(0, 0.42, 2.7).box(1.9, 0.13, 0.12, CHROME, 3).back().save().move(0, 0.46, -2.7).box(1.9, 0.13, 0.12, CHROME, 3).back(); } },
};

function bus() {
  const m = new Model(), W = 2.55, L = 11.6;
  m.save().move(0, 1.72, 0).box(W, 2.62, L, PAINT, 1, [0.97, 0.995]).back().save().move(0, 0.62, 0).box(W + 0.02, 0.5, L + 0.02, [38, 96, 158]).back().save().move(0, 3.1, -1).box(1.9, 0.26, 7, [228, 230, 230]).back();
  for (const q of [-1, 1]) { m.save().move(q * (W / 2 - 0.012), 2.12, -0.3).turn('Z', q * 0.012).box(0.05, 1.05, L - 1.6, WHITE, 2).back(); for (let i = 0; i < 7; i++) m.save().move(q * (W / 2 + 0.006), 2.12, -4.6 + i * 1.5).box(0.04, 1.1, 0.07, BLACK).back(); m.save().move(q * 0.98, 0.82, L / 2 + 0.01).box(0.34, 0.2, 0.05, WHITE, 4).back().save().move(q * 1.08, 1.0, -L / 2 - 0.01).box(0.18, 0.4, 0.05, [190, 20, 24], 5).back(); for (const z of [3.6, -3.4]) m.save().move(q * (W / 2 + 0.004), 0.55, z).turn('Z', Math.PI / 2).tube(0.6, 0.6, 0.03, 16, BLACK).back(); }
  m.save().move(0, 2.0, L / 2 + 0.005).box(2.25, 1.35, 0.05, WHITE, 2).back().save().move(0, 2.86, L / 2 + 0.03).box(1.7, 0.24, 0.05, [255, 170, 60], 12).back().save().move(0, 2.1, -L / 2 - 0.005).box(1.9, 0.9, 0.05, WHITE, 2).back();
  return m;
}

function speedboat(police = false) {
  const m = new Model(), L = 7.6, rows = [], n = 16;
  for (let i = 0; i <= n; i++) { const t = i / n, z = -L / 2 + L * t, w = 1.22 * Math.pow(1 - Math.pow(t, 3.2), 0.6) + 0.02, k = 0.75 * Math.pow(t, 2.6), g = 0.72 + 0.42 * t * t; rows.push([[-w, g, z], [-w * 0.93, 0.18 + k * 0.5, z], [-w * 0.45, -0.22 + k * 0.85, z], [0, -0.42 + k, z], [w * 0.45, -0.22 + k * 0.85, z], [w * 0.93, 0.18 + k * 0.5, z], [w, g, z]]); }
  m.skin(rows, (i, j) => (j === 0 || j === 5 ? [PAINT, 1] : [WHITE, 0]), (i) => [0, 0.6, -L / 2 + L * (i + 0.5) / n]);
  const at = (t) => { const i = Math.min(n, Math.round(t * n)); return rows[i]; };
  for (let i = 0; i < n; i++) { const a = rows[i], b = rows[i + 1], open = i > 3 && i < 9; if (!open) m.quad(a[0], b[0], b[6], a[6], [246, 246, 244], 0); else { for (const s of [0, 6]) { const u = [a[s][0] * 0.76, a[s][1], a[s][2]], w = [b[s][0] * 0.76, b[s][1], b[s][2]]; if (s === 0) m.quad(a[0], b[0], w, u, [246, 246, 244]); else m.quad(u, w, b[6], a[6], [246, 246, 244]); m.quad(u, w, [w[0], 0.16, w[2]], [u[0], 0.16, u[2]], [226, 220, 208]); m.quad([u[0], 0.16, u[2]], [w[0], 0.16, w[2]], w, u, [226, 220, 208]); } m.quad([a[0][0] * 0.76, 0.16, a[0][2]], [b[0][0] * 0.76, 0.16, b[0][2]], [b[6][0] * 0.76, 0.16, b[6][2]], [a[6][0] * 0.76, 0.16, a[6][2]], [196, 168, 128]); } }
  void at;
  m.quad([-1.24, 0.72, -L / 2], [1.24, 0.72, -L / 2], [1.1, 0.0, -L / 2], [-1.1, 0.0, -L / 2], PAINT, 1); m.quad([-1.1, 0, -L / 2], [1.1, 0, -L / 2], [1.24, 0.72, -L / 2], [-1.24, 0.72, -L / 2], PAINT, 1);
  m.save().move(0, 1.1, 0.7).turn('X', -0.95).box(1.66, 0.4, 0.025, WHITE, 2).back(); for (const x of [-0.42, 0.42]) m.save().move(x, 0.42, -0.5).box(0.52, 0.42, 0.5, [240, 236, 226]).move(0, 0.4, -0.24).box(0.52, 0.5, 0.1, [240, 236, 226]).back();
  for (const x of [-0.42, 0.42]) m.save().move(x, 0.62, -L / 2 - 0.26).box(0.34, 0.46, 0.52, [30, 32, 36], 0, [0.72, 0.8]).move(0, -0.24, 0).box(0.35, 0.05, 0.53, [225, 228, 230]).move(0, -0.42, -0.02).box(0.13, 0.86, 0.26, [52, 54, 58]).back();
  for (const [x, c] of [[-0.3, [255, 40, 40]], [0.3, [40, 255, 90]]]) m.save().move(x, 1.12, L / 2 - 0.7).box(0.07, 0.05, 0.1, c, 12).back();
  if (police) { m.save().move(0, 1.0, -1.5).box(0.08, 2.2, 0.08, STEEL, 3).move(0, 1.12, 0).box(1.0, 0.05, 0.26, BLACK).move(0, 0.07, 0); m.save().move(-0.26, 0, 0).box(0.45, 0.1, 0.24, WHITE, 8).back().save().move(0.26, 0, 0).box(0.45, 0.1, 0.24, WHITE, 9).back().back(); }
  return m;
}

function jetski() {
  const m = new Model(), L = 3.1, rows = [], n = 10; for (let i = 0; i <= n; i++) { const t = i / n, z = -L / 2 + L * t, w = 0.55 * Math.pow(1 - Math.pow(t, 3), 0.55) + 0.02, k = 0.35 * t * t; rows.push([[0, 0.55 + 0.22 * Math.sin(t * 3), z], [-w * 0.45, 0.52 + 0.16 * Math.sin(t * 3), z], [-w, 0.3 + k * 0.6, z], [-w * 0.8, 0.05 + k, z], [0, -0.12 + k, z], [w * 0.8, 0.05 + k, z], [w, 0.3 + k * 0.6, z], [w * 0.45, 0.52 + 0.16 * Math.sin(t * 3), z], [0, 0.55 + 0.22 * Math.sin(t * 3), z]]); }
  m.skin(rows, (i, j) => (j > 1 && j < 6 ? [WHITE, 0] : [PAINT, 1]), (i) => [0, 0.25, -L / 2 + L * (i + 0.5) / n]);
  m.save().move(0, 0.78, -0.45).box(0.34, 0.2, 1.2, [32, 34, 38], 0, [0.8, 0.95]).back().save().move(0, 0.92, 0.5).turn('X', -0.5).box(0.4, 0.42, 0.24, PAINT, 1, [0.7, 0.7]).back().save().move(0, 1.12, 0.36).box(0.8, 0.045, 0.045, BLACK).back(); return m;
}

function airboat() {
  const m = new Model(), al = [186, 192, 194]; m.save().move(0, 0.28, 0).box(2.2, 0.46, 5.0, al, 3, [1.06, 1.0]).back().save().move(0, 0.42, 2.7).turn('X', -0.45).box(2.2, 0.1, 1.0, al, 3).back();
  m.save().move(0, 1.35, 0.2).box(0.9, 0.12, 0.55, [30, 32, 36]).move(0, 0.4, -0.27).box(0.9, 0.7, 0.08, [30, 32, 36]).back().save().move(0, 0.85, 0.2).box(0.06, 0.9, 0.06, STEEL, 3).back().save().move(0, 0.7, 1.4).box(1.5, 0.1, 0.45, [30, 32, 36]).back();
  m.save().move(0, 1.25, -1.35).box(0.55, 0.6, 0.8, [70, 72, 76], 3).back(); const cage = 24; for (const z of [-2.05, -2.5]) for (let i = 0; i < cage; i++) { const a = i / cage * TAU; m.save().move(0, 1.75, z).turn('Z', a).move(1.15, 0, 0).box(0.035, 0.32, 0.035, STEEL, 3).back(); } for (let i = 0; i < 6; i++) m.save().move(0, 1.75, -2.05).turn('Z', i / 6 * Math.PI).box(2.3, 0.025, 0.025, STEEL, 3).back(); for (const x of [-0.42, 0.42]) m.save().move(x, 1.75, -2.85).box(0.03, 1.8, 0.6, PAINT, 1).back(); m.save().move(0, 0.85, -2.1).box(0.8, 0.9, 0.1, STEEL, 3).back(); return m;
}
export function airscrew() { const m = new Model(); m.box(2.05, 0.14, 0.05, [60, 60, 64]).save().turn('Z', Math.PI / 2).box(2.05, 0.14, 0.05, [60, 60, 64]).back(); return m; }

function helicopter(police = false) {
  const m = new Model(), rows = [], P = [[2.35, 0.05, 0.05, 1.15], [2.2, 0.42, 0.38, 1.15], [1.75, 0.74, 0.68, 1.22], [1.0, 0.92, 0.88, 1.38], [0.1, 0.94, 0.95, 1.5], [-0.8, 0.84, 0.88, 1.55], [-1.5, 0.5, 0.6, 1.72], [-2.2, 0.24, 0.3, 1.92], [-5.4, 0.12, 0.14, 2.2]];
  for (const [z, rx, ry, cy] of P) { const row = []; for (let i = 0; i <= 16; i++) { const a = i / 16 * TAU + Math.PI / 2; row.push([Math.cos(a) * rx, cy + Math.sin(a) * ry, z]); } rows.push(row); }
  m.skin(rows, (i, j) => { const side = Math.min(j, 15 - j); if (i < 3 && side < 6) return [WHITE, 2]; if (i === 3 && side > 1 && side < 5) return [WHITE, 2]; return [PAINT, 1]; }, (i) => [0, (P[i][3] + P[i + 1][3]) / 2, (P[i][0] + P[i + 1][0]) / 2]);
  m.save().move(0, 2.62, -0.2).box(0.6, 0.45, 1.6, PAINT, 1, [0.7, 0.8]).back().save().move(0, 2.7, 0).tube(0.09, 0.07, 0.55, 8, STEEL, 3).back().save().move(0, 2.85, -5.3).turn('X', 0.35).box(0.07, 1.4, 0.6, PAINT, 1).back().save().move(0, 2.1, -4.4).box(1.7, 0.05, 0.42, PAINT, 1).back();
  for (const q of [-1, 1]) { m.save().move(q * 1.0, 0.1, 0.1).turn('X', Math.PI / 2).move(0, -1.7, 0).tube(0.05, 0.05, 3.5, 6, STEEL, 3).back(); for (const z of [-0.8, 0.9]) m.save().move(q * 0.78, 0.42, z).turn('Z', q * 0.6).box(0.06, 0.85, 0.06, STEEL, 3).back(); }
  m.save().move(0, 0.55, 1.6).ball(0.16, 0.16, 0.16, 8, 6, WHITE, 4).back(); if (police) { m.save().move(-0.4, 0.5, -0.4).box(0.3, 0.1, 0.3, WHITE, 8).back().save().move(0.4, 0.5, -0.4).box(0.3, 0.1, 0.3, WHITE, 9).back(); } else m.save().move(0, 0.5, -0.4).box(0.2, 0.1, 0.2, [255, 60, 50], 12).back();
  return m;
}
export function rotor() { const m = new Model(); for (let i = 0; i < 3; i++) m.save().turn('Y', i / 3 * TAU).move(2.6, 0, 0).turn('X', 0.08).box(5.0, 0.035, 0.26, [44, 46, 50]).back(); m.tube(0.16, 0.16, 0.14, 8, STEEL, 3); return m; }

export const COLOURS = ['f4f5f6', 'd9dcdf', '15171a', '2a2d32', '8d949b', 'c3202c', '1c4f96', '0f8f8a', 'f08a24', 'f2c230', '6b1f3a', '2f6b46', 'ff5a6e', '57c7f0', 'e9e1cf', '4b2f7f'].map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));

// Everything that can be driven, with its shape and how it behaves. `floor` is how high the cabin's floor is above the road,
// which decides how much water a car can stand in (danger.js), and `behind` means the engine is in the back.
export const VEHICLES = {};
for (const [id, s] of Object.entries(SPECS)) VEHICLES[id] = { id, type: 'car', name: s.name, model: () => car(s).build(), far: () => car(s, true).build(), L: s.L, W: s.W, H: s.cab ? s.cab.y : 1.4, axles: [s.axleF, s.axleR], r: s.wheel, tread: s.tread, mass: s.mass, power: s.power, top: s.top, grip: s.grip, floor: s.floor || 0.155, behind: !!s.behind, open: !!s.open };
Object.assign(VEHICLES, {
  bus: { id: 'bus', type: 'car', name: 'City bus', model: () => bus().build(), L: 11.6, W: 2.55, H: 3.1, axles: [3.6, -3.4], r: 0.5, tread: 0.32, mass: 11000, power: 4.6, top: 27, grip: 0.78, floor: 0.35, behind: true },
  speedboat: { id: 'speedboat', type: 'boat', name: 'Speedboat', model: () => speedboat().build(), L: 7.6, W: 2.5, H: 1.4, mass: 1500, power: 9.5, top: 30, draft: 0.42, seat: [0.42, 0.42, -0.5] },
  policeboat: { id: 'policeboat', type: 'boat', name: 'Patrol boat', model: () => speedboat(true).build(), L: 7.6, W: 2.5, H: 2.4, mass: 1700, power: 10, top: 31, draft: 0.42, seat: [0.42, 0.42, -0.5] },
  jetski: { id: 'jetski', type: 'boat', name: 'Jet ski', model: () => jetski().build(), L: 3.1, W: 1.1, H: 1.1, mass: 350, power: 13, top: 29, draft: 0.26, seat: [0, 0.62, -0.35] },
  airboat: { id: 'airboat', type: 'boat', name: 'Airboat', model: () => airboat().build(), L: 5.6, W: 2.3, H: 2.8, mass: 900, power: 9, top: 24, draft: 0.12, seat: [0, 1.18, 0.2] },
  heli: { id: 'heli', type: 'heli', name: 'Helicopter', model: () => helicopter().build(), L: 9, W: 2.2, H: 3.2, mass: 1400, top: 62, seat: [0.4, 0.95, 0.9] },
  policeheli: { id: 'policeheli', type: 'heli', name: 'Police helicopter', model: () => helicopter(true).build(), L: 9, W: 2.2, H: 3.2, mass: 1400, top: 55, seat: [0.4, 0.95, 0.9] },
});
