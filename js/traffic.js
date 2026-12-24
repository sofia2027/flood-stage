// Ordinary traffic: cars that keep to their lane, stop at red lights, leave a gap, turn at
// junctions and refuse to drive into deep water. Also the cars, boats and helicopters that
// stand around waiting for someone to borrow them.

import { VEHICLES, COLOURS } from './garage.js';
import { driveTo } from './cars.js';
import { U } from './glsl.js';
import { WATER, LOT } from './world.js';
import { beaten, grip, intake, limits, safe } from './danger.js';
import { clamp, lerp, damp, sat, hypot, hash, turn, TAU } from './util.js';

const CUR = { x: 0, z: 0 };
const PACE = [25, 14, 18, 14.5, 12.5, 11.5, 8.5, 4.5];           // m/s, by class of street
const MIX = [['sedan', 26], ['suv', 21], ['hatch', 14], ['pickup', 12], ['van', 8], ['taxi', 7], ['coupe', 5], ['classic', 2.5], ['super', 1.5], ['police', 3]];
const PAINT = [0, 0, 0, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const choose = (r) => { let t = r * MIX.reduce((a, b) => a + b[1], 0); for (const [id, w] of MIX) if ((t -= w) <= 0) return id; return 'sedan'; };

// ---------------------------------------------------------------- lanes

function normals(e) {
  if (e.nrm) return e.nrm; const n = e.n, p = e.p, o = e.nrm = new Float32Array(n * 2), d = [];
  for (let i = 0; i < n - 1; i++) { const x = p[i * 3 + 3] - p[i * 3], z = p[i * 3 + 5] - p[i * 3 + 2], l = hypot(x, z) || 1; d.push([-z / l, x / l]); }
  for (let i = 0; i < n; i++) { const a = d[Math.max(0, i - 1)], b = d[Math.min(n - 2, i)], x = a[0] + b[0], z = a[1] + b[1], l = hypot(x, z) || 1, m = 1 / Math.max(0.7, (x * b[0] + z * b[1]) / l); o[i * 2] = x / l * m; o[i * 2 + 1] = z / l * m; }
  return o;
}
export const perSide = (e) => (e.per ??= e.one ? Math.max(1, Math.min(e.lanes, Math.round(e.w / 2.9))) : Math.max(1, Math.min(Math.floor(e.lanes / 2), Math.round(e.w / 5.8))));
export function laneOff(e, lane) { const per = perSide(e), lw = (e.one ? e.w : e.w / 2) / per; return e.w / 2 - lw * (Math.min(lane, per - 1) + 0.5); }

// Where something is after s metres of travel along a street, o metres right of its middle.
export function laneAt(world, e, dir, s, o, out) {
  s = clamp(dir > 0 ? s : e.len - s, 0, e.len); if (dir < 0) o = -o;
  let i = 0; while (i < e.n - 2 && e.at[i + 1] < s) i++;
  const N = normals(e), L = e.at[i + 1] - e.at[i] || 1, t = clamp((s - e.at[i]) / L, 0, 1), k = i * 3, p = e.p;
  out.x = lerp(p[k], p[k + 3], t) + lerp(N[i * 2], N[i * 2 + 2], t) * o; out.z = lerp(p[k + 2], p[k + 5], t) + lerp(N[i * 2 + 1], N[i * 2 + 3], t) * o;
  out.hx = (p[k + 3] - p[k]) / L * dir; out.hz = (p[k + 5] - p[k + 2]) / L * dir; out.up = !!e.up[i]; out.y = out.up ? lerp(p[k + 1], p[k + 4], t) : world.heightAt(out.x, out.z);
  return out;
}

export class Traffic {
  constructor(world, cars, props, q) {
    this.world = world; this.cars = cars; this.most = Math.round(58 * q); this.mostParked = Math.round(64 * q); this.folk = null; this.tick = 0; this.tick2 = 0; this.taken = new Set(); this.quiet = 1; this.onHorn = null; this.onLeave = null;
    this.helipads = world.places.filter((p) => p.kind === 'helipad'); this.moored = props.moored; this.lots = new Map(); this.A = {}; this.B = {};
  }

  setback(node) {
    if (node.back !== undefined) return node.back; let m = 0; const T = this.world.touch[node.id]; if (T.length > 2) for (const e of T) if (e.cls < 7) m = Math.max(m, e.w / 2); return (node.back = T.length > 2 ? m + 1.8 : 0.5);
  }

  // ---------------------------------------------------------------- choosing where to go
  next(c) {
    const r = c.rail, w = this.world, node = w.nodes[r.dir > 0 ? r.e.b : r.e.a], h = laneAt(w, r.e, r.dir, r.e.len, 0, this.A), hx = h.hx, hz = h.hz; let sum = 0; const list = [];
    for (const o of node.out) {
      if (o.e === r.e && node.out.length > 1) continue; const b = laneAt(w, o.e, o.dir, Math.min(4, o.e.len), 0, this.B), dot = b.hx * hx + b.hz * hz; if (dot < -0.75 && node.out.length > 1) continue;
      const m = laneAt(w, o.e, o.dir, Math.min(o.e.len, 45), 0, {}), wet = w.pulse.levelAt(m.x, m.z) - m.y; let k = [6, 3, 5, 5, 4, 3, 1.6, 0.1][o.e.cls] * (0.5 + Math.max(0, dot) * 2.4) * (o.e.len < 3 ? 0.4 : 1); if (wet > 0.1 && (wet > limits(c.s).still || !safe(c.s, wet, hypot(w.pulse.currentAt(m.x, m.z, CUR, wet).x, CUR.z)))) k *= 0.0005; if (c.id === 'bus' && o.e.cls > 5) k *= 0.05; if (r.go && r.go(o)) k *= 1000; sum += k; list.push([o, k, dot, b.hx * hz - b.hz * hx]);
    }
    if (!list.length) return null; let t = Math.random() * sum, got = list[0]; for (const l of list) if ((t -= l[1]) <= 0) { got = l; break; }
    const [o, , dot, side] = got, per = perSide(o.e); return { e: o.e, dir: o.dir, dot, node, lane: dot > 0.7 ? Math.min(r.lane, per - 1) : side < 0 ? 0 : per - 1 };
  }

  put(id, e, dir, s, lane, o = {}) { const p = laneAt(this.world, e, dir, s, laneOff(e, lane), {}); const c = this.cars.add(id, p.x, p.y, p.z, Math.atan2(p.hx, p.hz), { mode: 'rail', driver: 'ai', ...o }); c.rail = { e, dir, s, lane, off: laneOff(e, lane), v: PACE[e.cls] * 0.7, next: null, curve: null, wait: 0, push: 0, calm: 0.82 + Math.random() * 0.34 }; return c; }

  // ---------------------------------------------------------------- one car, one step
  drive(c, dt, time) {
    const r = c.rail, w = this.world, e = r.e; if (!r.next) r.next = this.next(c);
    const node = w.nodes[r.dir > 0 ? e.b : e.a], back = Math.min(this.setback(node), e.len * 0.42), left = e.len - back - r.s; let top = PACE[e.cls] * r.calm * (1 - 0.2 * U.uRain.value);
    let stop = 1e9; const here = laneAt(w, e, r.dir, r.s, r.off, this.A);
    if (!r.curve && r.next) {
      const tight = r.next.dot < 0.3 ? 5.2 : r.next.dot < 0.8 ? 8 : 40; top = Math.min(top, Math.sqrt(tight * tight + 2 * 2.6 * Math.max(0, left)));
      const inner = node.group && node.group.ids.has(r.dir > 0 ? e.a : e.b);
      if (node.signal && !inner) { const q = w.signalFor(node, here.hx, here.hz, time), room = left - c.s.L / 2; if (q === 2 || (q === 1 && room > r.v * r.v / 9)) { if (room > -1.5) stop = Math.min(stop, room); } }
      else if (w.touch[node.id].length > 2 && !inner && !node.group) {
        let minor = false; for (const o of w.touch[node.id]) if (o !== e && o.cls < e.cls && o.cls < 7) minor = true;
        if (minor || e.cls === 7) { const room = left - c.s.L / 2; top = Math.min(top, Math.sqrt(9 + 5 * Math.max(0, room))); if (room < 5 && r.wait < 3.4) { for (const o of this.cars.list) if (o !== c && o.rail && o.rail.e !== e && o.speed > 2 && hypot(o.x - node.x, o.z - node.z) < 20 && !o.rail.curve && (o.x - node.x) * o.fx + (o.z - node.z) * o.fz < 0) { stop = Math.min(stop, Math.max(0, room)); break; } } }
      }
    }
    // whatever is in the way
    const look = 7 + r.v * 2.1, sx = c.fx, sz = c.fz, aside = r.push > 0 ? clamp(laneOff(e, r.lane) + r.dodge - r.off, -4, 4) : 0; let blocker = null;
    if (r.push <= 0) {
      for (const o of this.cars.list) { if (o === c || o.y - c.y > 2.5 || c.y - o.y > 2.5) continue; const dx = o.x - c.x, dz = o.z - c.z, al = dx * sx + dz * sz; if (al < 0.5 || al > look + 8) continue; const face = o.fx * sx + o.fz * sz, reach = Math.abs(-dx * sz + dz * sx) - (c.s.W / 2 + lerp(o.s.L, o.s.W, face * face) / 2); if (reach > 0.18 + al * 0.012 || (face < -0.6 && o.speed > 1.5)) continue; const gap = al - c.s.L / 2 - lerp(o.s.W, o.s.L, face * face) / 2 - 1.6, vo = Math.max(0, o.vx * sx + o.vz * sz), k = gap + vo * vo / 12; if (k < stop) { stop = k; blocker = o; } }
    } else top = Math.min(top, Math.abs(aside) > 0.5 ? 2.4 : 5.5);   // creep out first, then pass
    const who = c.dist < 130 ? this.someone(c, look, aside) : null; if (who) { const gap = this.ahead - c.s.L / 2 - 1.4; if (gap < stop) { stop = gap; blocker = who; } }
    if (r.push > 0 && !(who && r.v < 0.5)) r.push -= dt;
    const want = Math.min(top, stop < 1e8 ? Math.sqrt(Math.max(0, 2 * 4.6 * Math.max(0, stop))) : top); const was = r.v; r.v = r.v < want ? Math.min(want, r.v + 2.9 * dt) : Math.max(want, r.v - 8.5 * dt); c.brake = r.v < was - 1.2 * dt || r.v < 0.25 ? 1 : 0;
    if (r.v < 0.3) { r.wait += dt; if (blocker && r.wait > 2.6) { if (this.onHorn && Math.random() < dt * 0.35 && c.dist < 60) this.onHorn(c); if (r.wait > 3.2 && (!blocker.rail || (blocker.rail.v < 0.3 && c.n < blocker.n)) && blocker !== who) { const d = blocker.rail ? 0 : this.around(c, blocker); if (d === null) { r.wait = 2.2; r.tries = (r.tries || 0) + 1; } else { r.push = 3.4; r.dodge = d; r.wait = 0; r.tries = 0; } } } } else r.wait = Math.max(0, r.wait - dt * 2);
    const o0 = r.off; r.off = damp(r.off, laneOff(r.e, r.lane) + (r.push > 0 ? r.dodge : 0), (r.push > 0 ? 2.4 : 1.8) * sat(r.v / 1.6), dt);
    // move along
    const px = c.x, pz = c.z; let yaw, p;
    if (r.curve) {
      const q = r.curve; q.t += r.v * dt / q.len; if (q.t >= 1) { r.e = r.next.e; r.dir = r.next.dir; r.lane = r.next.lane; r.off = laneOff(r.e, r.lane); r.s = q.b; r.curve = null; r.next = null; p = laneAt(w, r.e, r.dir, r.s, r.off, this.B); yaw = Math.atan2(p.hx, p.hz); }
      else { const t = q.t, a = (1 - t) ** 3, b = 3 * t * (1 - t) ** 2, g = 3 * t * t * (1 - t), h = t ** 3, P = q.p, x = a * P[0] + b * P[2] + g * P[4] + h * P[6], z = a * P[1] + b * P[3] + g * P[5] + h * P[7]; p = { x, z, y: q.up ? lerp(q.y0, q.y1, t) : w.heightAt(x, z) }; const u = 1 - t, dx = 3 * u * u * (P[2] - P[0]) + 6 * u * t * (P[4] - P[2]) + 3 * t * t * (P[6] - P[4]), dz = 3 * u * u * (P[3] - P[1]) + 6 * u * t * (P[5] - P[3]) + 3 * t * t * (P[7] - P[5]); yaw = Math.atan2(dx, dz); }
    } else {
      r.s += r.v * dt; p = laneAt(w, e, r.dir, r.s, r.off, this.B); yaw = Math.atan2(p.hx, p.hz) - clamp(Math.atan2((r.off - o0) / dt, Math.max(2, r.v)), -0.55, 0.55);
      if (r.s >= e.len - back) {
        if (!r.next) { c.lost = true; r.v = 0; r.s = e.len - back; }
        else { const n = r.next, b = Math.min(this.setback(node), n.e.len * 0.42), a = { x: p.x, y: p.y, z: p.z, hx: p.hx, hz: p.hz, up: p.up }, q = laneAt(w, n.e, n.dir, b, laneOff(n.e, n.lane), {}), d = hypot(q.x - a.x, q.z - a.z), k = d * (n.dot < -0.5 ? 0.9 : 0.42); r.curve = { t: 0, b, len: Math.max(0.6, d * (n.dot < 0.3 ? 1.12 : 1.01)), p: [a.x, a.z, a.x + a.hx * k, a.z + a.hz * k, q.x - q.hx * k, q.z - q.hz * k, q.x, q.z], y0: a.y, y1: q.y, up: a.up || q.up }; }
      }
    }
    c.x = p.x; c.z = p.z; c.y = Math.abs(p.y - c.y) > 1.5 ? p.y : damp(c.y, p.y, 16, dt); const d = turn(c.yaw, yaw), sw = d * (1 - Math.exp(-11 * dt)); c.yaw += sw; c.wy = 0; c.steer = damp(c.steer, clamp(-d * 2.2, -0.5, 0.5), 8, dt);
    c.vx = (c.x - px) / dt; c.vz = (c.z - pz) / dt; if (c.speed > 40) { c.vx = c.fx * r.v; c.vz = c.fz * r.v; } c.u = r.v; c.spin += r.v / c.s.r * dt; c.rpm = damp(c.rpm, 0.2 + r.v / c.s.top * 0.7, 4, dt); c.pitch = damp(c.pitch, -Math.atan2(c.y - (c.py ?? c.y), Math.max(0.05, r.v * dt)) * (r.v > 1 ? 1 : 0) + (r.v - was) * -0.05, 7, dt); c.roll = damp(c.roll, 0, 5, dt); c.py = c.y;
    // water
    c.depth = Math.max(0, w.pulse.levelAt(c.x, c.z) - c.y); if (c.depth > 0.06) { r.v = Math.min(r.v, lerp(9, 3, sat(c.depth * 2.2))); if (r.v > 2.5 && Math.random() < dt * 20 && c.dist < 120) this.cars.fx.spray(c.x + c.fx * 1.6, c.y + c.depth, c.z + c.fz * 1.6, c.fz * 2, -c.fx * 2, 0.5); if (c.dist < 200) this.cars.water.wake(c.x, c.z, sat(r.v / 14) * 0.6); if (c.depth > 0.12) { w.pulse.currentAt(c.x, c.z, CUR, c.depth); if (c.depth > intake(c.s) || beaten(c.s, grip(c.s, c.depth), c.depth, CUR.x * c.fx + CUR.z * c.fz, CUR.z * c.fx - CUR.x * c.fz)) { c.mode = 'free'; c.adrift = 0.5; c.shocked = 2; } } }
  }

  // Whoever is on foot in the strip of road ahead, or beside the car on the side it is steering to.
  someone(c, far, side = 0) {
    const sx = c.fx, sz = c.fz, w = c.s.W / 2 + 0.55, lo = Math.min(0, side) - w, hi = Math.max(0, side) + w, from = side ? -c.s.L / 2 - 0.4 : 0; let best = null; this.ahead = far;
    const look = (f) => { if (Math.abs(f.y - c.y) > 2) return; const dx = f.x - c.x, dz = f.z - c.z, al = dx * sx + dz * sz; if (al < from || al > this.ahead) return; const la = dz * sx - dx * sz; if (la > lo && la < hi) { best = f; this.ahead = al; } };
    if (this.folk) for (const f of this.folk) look(f); if (this.me && !this.me.car) look(this.me); return best;
  }
  // How far aside to go to get past something that stands in the lane: the shorter way if it is
  // free, else the other one, or null when people or walls are in both.
  around(c, o) {
    const r = c.rail, f = o.fx * c.fx + o.fz * c.fz, base = laneOff(r.e, r.lane), k = c.s.W / 2 + lerp(o.s.L, o.s.W, f * f) / 2 + 0.35, g = this.world.nearestRoad(o.x, o.z, 30, (e) => e === r.e), la = g ? ((o.z - g.z) * g.hx - (o.x - g.x) * g.hz) * r.dir - base : (o.z - c.z) * c.fx - (o.x - c.x) * c.fz, posts = this.cars.posts, H = {};
    for (const d of [la - k, la + k].sort((a, b) => Math.abs(a) - Math.abs(b))) {
      if (Math.abs(d) > 4.5 || this.someone(c, 16, d)) continue; let ok = true;
      if (!(r.tries > 4)) for (let s = 3; s <= 12 && ok; s += 3) { const p = laneAt(this.world, r.e, r.dir, r.s + s, base + d, {}); if (this.world.collide(p.x, p.z, c.s.W / 2, p.y, H)) ok = false; else if (posts) posts.near(p.x, p.z, 2, (t) => { if (!t.gone && hypot(t.x - p.x, t.z - p.z) < c.s.W / 2 + 0.2) ok = false; }); }
      if (ok) return d;
    }
    return null;
  }
  // A driver who has been hit: stop, collect themselves, then find the lane again.
  recover(c, dt) {
    const I = c.in, r = c.rail; I.hand = false; if (c.drowned || c.health < 12) { I.throttle = 0; I.steer = 0; if (c.still > 3 || c.fill > 0.25) { c.driver = null; this.onLeave && this.onLeave(c); } return; }
    if ((c.shocked -= dt) > 0) { I.throttle = c.u > 0.5 ? -1 : 0; I.steer = 0; return; }
    if (this.someone(c, 9) && this.ahead - c.s.L / 2 < 2.4) { I.throttle = c.u > 0.4 ? -1 : 0; I.steer = 0; return; }
    const g = this.world.nearestRoad(c.x, c.z, 40, (e) => e.cls < 7); if (!g) { I.throttle = 0; c.lost = true; return; }
    const dir = g.e.one ? 1 : c.fx * g.hx + c.fz * g.hz >= 0 ? 1 : -1, s = dir > 0 ? g.s : g.e.len - g.s, off = laneOff(g.e, 0), p = laneAt(this.world, g.e, dir, s, off, {}), q = laneAt(this.world, g.e, dir, Math.min(g.e.len, s + 9), off, {}); driveTo(c, q.x, q.z, 6, dt); c.age2 = (c.age2 || 0) + dt;
    if ((hypot(p.x - c.x, p.z - c.z) < 1.3 && Math.abs(turn(c.yaw, Math.atan2(p.hx, p.hz))) < 0.4 && Math.abs(c.y - p.y) < 1) || (c.age2 > 14 && c.dist > 90)) { c.mode = 'rail'; Object.assign(r, { e: g.e, dir, s, lane: 0, off, v: Math.max(0, c.u), next: null, curve: null, wait: 0 }); c.age2 = 0; c.wy = 0; I.throttle = 0; }
  }

  // ---------------------------------------------------------------- filling the streets around the player
  update(dt, time, hour, me, cam, look) {
    for (const c of this.cars.list) { if (c.driver !== 'ai') continue; if (c.mode === 'rail') this.drive(c, dt, time); else if (c.mode === 'free') this.recover(c, dt); }
    this.tick -= dt; this.tick2 -= dt; const L = this.cars.list, w = this.world, view = (x, z) => { const dx = x - cam.x, dz = z - cam.z, d = hypot(dx, dz) || 1; return (dx * look.x + dz * look.z) / d > 0.55 ? d : d * 3; };
    if (this.tick <= 0) {
      this.tick = 0.09; let n = 0; for (let i = L.length - 1; i >= 0; i--) { const c = L[i]; if (c.driver === 'ai' && !c.keep) { const d = hypot(c.x - me.x, c.z - me.z); if (d > 360 || (d > 90 && (c.lost || (c.rail && c.rail.wait > 24)) && view(c.x, c.z) > 220) || (c.age > 3 && c.lost && d > 170)) this.cars.remove(c); else n++; } else if (!c.driver && !c.keep && c.mode !== 'parked' && c.age > 20 && hypot(c.x - me.x, c.z - me.z) > 260) this.cars.remove(c); }
      const busy = this.quiet * lerp(0.32, 1, sat(Math.sin((hour - 6) / 24 * TAU) * 0.75 + 0.62)); for (let q = 0; q < 2 && n < this.most * busy; q++) {
        const fast = me.speed > 14 && Math.random() < 0.6, a = fast ? Math.atan2(me.vx, me.vz) + (Math.random() - 0.5) * 1.3 : Math.random() * TAU, d = 95 + Math.random() * (fast ? 230 : 190), g = w.nearestRoad(me.x + Math.sin(a) * d, me.z + Math.cos(a) * d, 45, (e) => e.cls < 7 && e.len > 14); if (!g || Math.random() > [1, 0.35, 1, 1, 0.8, 0.7, 0.32][g.e.cls]) continue;
        const dir = g.e.one || Math.random() < 0.5 ? 1 : -1, s = dir > 0 ? g.s : g.e.len - g.s, lane = Math.floor(Math.random() * perSide(g.e)), p = laneAt(w, g.e, dir, s, laneOff(g.e, lane), {}); if (view(p.x, p.z) < (d > 150 ? 190 : 230) && w.sight(cam.x, cam.y, cam.z, p.x, p.y + 1, p.z) > 0.98) continue; if (!w.inside(p.x, p.z, 45) || w.pulse.levelAt(p.x, p.z) - p.y > 0.25 || s > g.e.len - 9) continue;
        let clear = true; for (const o of L) if (hypot(o.x - p.x, o.z - p.z) < 13) { clear = false; break; } if (!clear) continue; const id = g.e.cls >= 3 && g.e.cls <= 5 && Math.random() < 0.035 ? 'bus' : choose(Math.random()); this.put(id, g.e, dir, s, lane, { paint: ['police', 'taxi', 'bus'].includes(id) ? undefined : COLOURS[PAINT[Math.floor(Math.random() * PAINT.length)]] }); n++;
      }
    }
    if (this.tick2 <= 0) { this.tick2 = 0.4; this.stand(me); }
  }

  // Parked cars, moored boats and helicopters near the player.
  stand(me) {
    const w = this.world, L = this.cars.list, R = 125; let n = 0;
    for (let i = L.length - 1; i >= 0; i--) { const c = L[i]; if (c.spot === undefined || c.driver) continue; const d = hypot(c.x - me.x, c.z - me.z), far = c.s.type === 'car' ? 165 : c.s.type === 'heli' ? 760 : 420; if (d > far && !c.keep) this.cars.remove(c); else if (c.s.type === 'car') n++; }
    const here = new Set(); for (const c of L) if (c.spot !== undefined) here.add(c.spot);
    const place = (s) => { if (here.has(s.key) || this.taken.has(s.key)) return; for (const o of L) if (hypot(o.x - s.x, o.z - s.z) < (o.s.L + VEHICLES[s.id].L) / 2 - 0.3) return; here.add(s.key); this.cars.add(s.id, s.x, s.y ?? w.floorAt(s.x, s.z, w.heightAt(s.x, s.z) + 1), s.z, s.yaw, { paint: s.paint, spot: s.key }); };
    const want = []; const seen = new Set(); w.segs.near(me.x, me.z, R, (g) => { if (seen.has(g.e)) return; seen.add(g.e); for (const s of this.kerbside(g.e)) want.push(s); });
    const B = 26, i0 = Math.floor((me.x - R) / B), j0 = Math.floor((me.z - R) / B), k = Math.ceil(2 * R / B); for (let i = i0; i <= i0 + k; i++) for (let j = j0; j <= j0 + k; j++) for (const s of this.lot(i, j, B)) want.push(s);
    for (const s of want) s.d = hypot(s.x - me.x, s.z - me.z); want.sort((a, b) => a.d - b.d); for (const s of want) { if (n >= this.mostParked || s.d > R) break; if (!here.has(s.key) && (s.d > 55 || me.fresh)) { place(s); n++; } }
    this.moored.forEach((m, i) => { if (hypot(m.x - me.x, m.z - me.z) < 330) place({ ...m, y: 0, key: 'b' + i }); });
    this.helipads.forEach((p, i) => { if (hypot(p.x - me.x, p.z - me.z) < 700) place({ x: p.x, z: p.z, y: w.floorAt(p.x, p.z, 400), yaw: i, id: 'heli', paint: COLOURS[(i * 5 + 2) % 14], key: 'h' + i }); });
  }
  kerbside(e) {
    if (e.spots) return e.spots; const out = e.spots = []; if (e.cls < 4 || e.cls > 6 || e.raised || e.len < 34) return out; const w = this.world, H = {};
    for (const side of [-1, 1]) for (let s = 14, i = 0; s < e.len - 14; s += 6.6, i++) {
      const h = hash(e.id * 2 + (side > 0 ? 1 : 0), i); if (h > (e.cls === 6 ? 0.34 : 0.22)) continue; const p = laneAt(w, e, 1, s, side * (e.w / 2 + 1.02), {}); if (w.classAt(p.x, p.z) === WATER || w.collide(p.x, p.z, 1.3, p.y, H) || w.kerb(p.x + p.hx * 2.6, p.z + p.hz * 2.6) < 0 || w.kerb(p.x - p.hx * 2.6, p.z - p.hz * 2.6) < 0) continue;
      let post = false; if (this.cars.posts) this.cars.posts.near(p.x, p.z, 3, (t) => { if (Math.abs((t.x - p.x) * p.hx + (t.z - p.z) * p.hz) < 2.9 && Math.abs(-(t.x - p.x) * p.hz + (t.z - p.z) * p.hx) < 1.2) post = true; }); if (post) continue;
      out.push({ x: p.x, z: p.z, yaw: Math.atan2(p.hx, p.hz) + (side < 0 && !e.one ? Math.PI : 0), id: choose(hash(e.id, i * 7 + side)), paint: undefined, key: e.id * 1000 + i * 2 + (side > 0 ? 1 : 0) }); const o = out[out.length - 1]; if (o.id === 'police' || o.id === 'taxi') o.id = 'sedan'; o.paint = COLOURS[PAINT[Math.floor(hash(e.id * 3, i + side) * PAINT.length)]];
    }
    return out;
  }
  lot(i, j, B) {
    const key = i * 5000 + j; let out = this.lots.get(key); if (out) return out; out = []; this.lots.set(key, out); const w = this.world, x = (i + 0.5) * B, z = (j + 0.5) * B; for (const [a, b] of [[0, 0], [9, 9], [-9, 9], [9, -9], [-9, -9]]) if (w.classAt(x + a, z + b) !== LOT) return out;
    const g = w.nearestRoad(x, z, 70, (e) => e.cls < 7), yaw = g ? Math.atan2(g.hx, g.hz) : 0, sy = Math.sin(yaw), cy = Math.cos(yaw), H = {};
    for (const row of [-6.5, 6.5]) for (let k = -3; k <= 3; k++) { const h = hash(key + k, row > 0 ? 1 : 2); if (h > 0.42) continue; const px = x + cy * row + sy * k * 2.9, pz = z - sy * row + cy * k * 2.9; if (w.classAt(px, pz) !== LOT || w.kerb(px, pz) < 2.6 || w.collide(px, pz, 2, w.heightAt(px, pz), H)) continue; out.push({ x: px, z: pz, yaw: yaw + Math.PI / 2 + (h < 0.2 ? Math.PI : 0), id: ['police', 'taxi'].includes(choose(h * 2.3)) ? 'suv' : choose(h * 2.3), paint: COLOURS[PAINT[Math.floor(h * 2.3 * PAINT.length) % PAINT.length]], key: 'l' + key + ':' + row + k }); }
    return out;
  }
}
