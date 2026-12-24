// The police. Trouble raises the heat; the heat decides who comes. They chase, box in and
// arrest. Nobody is shot. Stay out of sight for long enough and they lose interest.

import { Figure, look } from './people.js';
import { driveTo } from './cars.js';
import { WATER } from './world.js';
import { clamp, damp, sat, hypot, turn, pick, TAU } from './util.js';

const Z1 = {}, Z2 = {};

export class Police {
  constructor(world, cars, folk, traffic, fx) { Object.assign(this, { world, cars, folk, traffic, fx }); this.heat = 0; this.stars = 0; this.units = []; this.feet = []; this.seen = 0; this.last = null; this.hold = 0; this.tick = 0; this.locked = 0; this.onNab = null; this.onStars = null; this.view = null; this.cap = 5; this.rest = 0; this.ease = 0; }

  // what: how serious; the police only react if someone could have noticed
  crime(k, x, z, sure = false, minor = false) {
    if (this.off) return; if (this.stars && minor) k *= 0.25;
    if (!sure) { let w = false; for (const c of this.cars.list) if (c.id === 'police' && c.driver && hypot(c.x - x, c.z - z) < 70) w = true; if (!w && (minor || (this.folk.near(x, z, 32, (a) => a.mode !== 'down') === null && Math.random() < 0.7))) return; }
    this.heat = clamp(this.heat + k, 0, this.cap); this.last = { x, z }; this.seen = 0; this.cool = 0; this.rate();
  }
  set(n, x, z) { this.heat = Math.min(this.cap, Math.max(this.heat, n - 0.45)); this.last = { x, z }; this.seen = 0; this.cool = 0; this.rate(); }
  clear() { this.heat = 0; this.locked = 0; this.rate(); for (const u of this.units) { u.c.siren = 0; if (u.c.s.type === 'heli') u.leave = true; else { u.c.driver = 'ai'; u.c.shocked = 1; u.c.rail = u.c.rail || { e: null, calm: 1, off: 0 }; if (u.c.s.type === 'boat') u.leave = true; } } this.units = this.units.filter((u) => u.leave); for (const f of this.feet) { f.mode = 'lost'; f.keep = false; } this.feet = []; this.hold = 0; }
  rate() { const n = this.heat < (this.stars ? 0.05 : 0.3) ? 0 : Math.min(5, Math.ceil(this.heat)); if (n !== this.stars) { const up = n > this.stars; this.stars = n; if (this.onStars) this.onStars(n, up); } }

  update(dt, time, me) {
    const w = this.world, on = this.stars > 0, body = me.car || me; if (!on && this.heat > 0) this.heat = Math.max(0, this.heat - dt * 0.012); this.nabbing = 0; this.time = time;
    // can anyone see the player?
    this.tick -= dt; if (on && this.tick <= 0) {
      this.tick = 0.25; let see = false; const hid = (me.car ? 98 : 58) * (1 - 0.12 * this.ease); const eyes = [...this.units.filter((u) => u.c.s.type !== 'heli').map((u) => u.c), ...this.feet]; for (const c of this.cars.list) if (c.id === 'police' && c.driver === 'ai') eyes.push(c);
      for (const c of eyes) { const d = hypot(hypot(c.x - me.x, c.z - me.z), c.y - me.y); if (d < 14 || (d < hid && w.sight(c.x, c.y + 1.5, c.z, me.x, me.y + 1.2, me.z) > 0.97)) { see = true; break; } }
      // the helicopter sees what is in its light, and nothing under a bridge
      if (!see) for (const u of this.units) if (u.spot && !u.leave && hypot(u.spot.x - me.x, u.spot.z - me.z) < 11.5 && w.floorAt(me.x, me.z, me.y + 40) < me.y + 3 && w.sight(u.c.x, u.c.y, u.c.z, me.x, me.y + 1.2, me.z) > 0.97) { see = true; break; }
      if (see) { this.seen = 0; this.last = { x: me.x, z: me.z, y: me.y }; this.inView = true; this.heat = Math.min(this.cap, this.heat + 0.0011 * (this.heat > 1 ? 1 : 0)); this.rate(); } else { this.seen += 0.25; this.inView = false; }
      // patrol cars nearby join in
      if (this.units.filter((u) => u.c.s.type === 'car').length < [0, 1, 2, 4, 5, 6][this.stars]) for (const c of this.cars.list) if (c.id === 'police' && c.driver === 'ai' && c.mode === 'rail' && hypot(c.x - me.x, c.z - me.z) < 130) { this.join(c); break; }
    }
    if (on && !this.locked) { const need = (8 + this.stars * 4) * (1 - 0.18 * this.ease); if (this.seen > need) { this.heat = 0; this.rate(); this.clear(); return; } this.fade = this.seen / need; } else this.fade = 0;
    if (this.locked && on) this.fade = 0;
    if (on) this.send(dt, me);
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i], c = u.c, d = hypot(c.x - me.x, c.z - me.z) + (c.s.type === 'heli' ? 0 : Math.max(0, Math.abs(c.y - me.y) - 5) * 0.7); u.t += dt;
      if (c.gone) { this.units.splice(i, 1); continue; } if (c.s.type === 'heli') { if (!u.leave && u.t > 80) { u.leave = true; this.rest = 45; } this.fly(u, me, dt, time); if (u.leave && d > 520) { this.cars.remove(c); this.units.splice(i, 1); } continue; }
      if (u.leave) { c.driver = null; c.siren = 0; c.in.throttle = 0; if (d > 120) this.cars.remove(c); this.units.splice(i, 1); continue; }
      if (d > 380 || c.health <= 0 || c.drowned) { c.siren = 0; c.driver = null; c.in.throttle = 0; this.units.splice(i, 1); if (d > 200) this.cars.remove(c); continue; }
      const T = this.inView || d < 40 ? { x: me.x + body.vx * clamp(d / 30, 0, 0.9), z: me.z + body.vz * clamp(d / 30, 0, 0.9), y: me.y } : this.last || me;
      // a harbour patrol can be outrun at two stars; from four it cannot
      if (c.s.type === 'boat') { const near = d < 9 && me.speed < 5; driveTo(c, T.x, T.z, near ? 2 : Math.min(18 + this.stars * 1.6 - this.ease, 13 + d * 0.3), dt, this.cars); if (d < 6.5 && me.speed < 3.5) this.nabbing = Math.max(this.nabbing, 1); continue; }
      const slow = me.speed < 3.2, stop = !me.car && d < 17 || (slow && d < 10);
      if (stop) { c.in.throttle = c.u > 1 ? -1 : 0; c.in.steer = 0; c.in.hand = c.u > 6; if (Math.abs(c.u) < 2.2 && !u.out && this.feet.length < 5 && c.depth < 0.5) { u.out = true; this.step(c, u); } }
      else if (u.out) { c.in.throttle = 0; c.in.hand = false; if (d > 32) { u.out = false; for (const f of this.feet) if (f.unit === u) f.mode = 'back'; } }
      else {
        const open = d < 75 && w.sight(c.x, c.y + 1, c.z, me.x, me.y + 1, me.z) > 0.97, off = open && (d < 34 || Math.abs(this.offRoad(me)) > 9); u.direct = off;
        if (off) { u.path = null; driveTo(c, T.x, T.z, clamp(me.speed + 4.5 - this.ease * 1.5 + d * 0.28, 7, 23 + this.stars * 4 - this.ease * 2), dt, this.cars); }
        else {
          u.plan = (u.plan || 0) - dt; if (!u.path || u.plan <= 0 || hypot(u.goal.x - T.x, u.goal.z - T.z) > 60) { u.plan = 2.6 + Math.random() * 1.6; u.goal = { x: T.x, z: T.z }; u.path = this.plan(c, T); u.i = 1; }
          if (u.path) this.along(u, dt, 17 + this.stars * 4.4 - this.ease * 2); else driveTo(c, T.x, T.z, 13, dt, this.cars);
        }
      }
    }
    // officers on foot
    for (let i = this.feet.length - 1; i >= 0; i--) {
      const f = this.feet[i]; if (f.gone || !on) { this.feet.splice(i, 1); continue; } const d = hypot(f.x - me.x, f.z - me.z) + Math.max(0, Math.abs(f.y - me.y) - 5) * 0.7; if (f.mode === 'down' || f.mode === 'rise') continue;
      if (d > 90) { this.folk.remove(f); this.feet.splice(i, 1); continue; } if (f.mode === 'back') { const c = f.unit.c, q = hypot(c.x - f.x, c.z - f.z); if (q < 2.6 || c.gone || c.speed > 3) { this.folk.remove(f); this.feet.splice(i, 1); } else { f.to = { x: c.x, z: c.z }; f.run = 5.4; f.mode = 'goto'; f.returning = true; } continue; } if (f.returning) { const c = f.unit.c; if (hypot(c.x - f.x, c.z - f.z) < 2.7 || c.speed > 3) { this.folk.remove(f); this.feet.splice(i, 1); } continue; }
      f.mode = 'goto'; f.to = { x: me.x, z: me.z }; f.run = d > 2 ? 5.9 : 0.01; f.pose = null; const by = me.car ? me.car.s.W / 2 + 1.5 : 1.75; if (d < by + (me.car ? me.car.s.L * 0.25 : 0) && me.speed < 2.4 && Math.abs(f.y - me.y) < 1.6) { this.nabbing = 1; f.pose = 'punch'; f.f.since = 0.12; f.run = 0.01; }
    }
    this.hold = this.nabbing && !me.safe ? this.hold + dt : Math.max(0, this.hold - dt * 1.4); if (this.hold > 1.9) { this.hold = 0; if (this.onNab) this.onNab(); }
  }

  offRoad(me) { if (this.time !== this.offT) { this.offT = this.time; const g = this.world.nearestRoad(me.x, me.z, 60); this.offD = g ? g.d : 60; } return this.offD; }
  // The way to a point along the streets. A car that has left the street goes back to it first.
  plan(c, T, any = true) { const r = this.world.route(c.x, c.z, T.x, T.z, any, c.y, T.y ?? null); return r && r.length ? [{ x: c.x, z: c.z }, ...(hypot(r[0].x - c.x, r[0].z - c.z) > r[0].w / 2 ? r : r.slice(1)), { x: T.x, z: T.z }] : null; }
  // Follow the planned route: aim at a point some way ahead on it, a little to the right of the
  // middle of the street, and slow down for what lies beyond.
  along(u, dt, top) {
    const c = u.c, P = u.path; while (u.i < P.length - 1) { const a = P[u.i - 1], b = P[u.i], dx = b.x - a.x, dz = b.z - a.z, L = hypot(dx, dz) || 1; if (((c.x - a.x) * dx + (c.z - a.z) * dz) / L > L - 2.5 || hypot(b.x - c.x, b.z - c.z) < 4.5) u.i++; else break; }
    const at = (far, o) => { let i = u.i, a = P[i - 1], b = P[i], dx = b.x - a.x, dz = b.z - a.z, L = hypot(dx, dz) || 1, s = clamp(((c.x - a.x) * dx + (c.z - a.z) * dz) / L, 0, L) + far; while (s > L && i < P.length - 1) { s -= L; i++; a = P[i - 1]; b = P[i]; dx = b.x - a.x; dz = b.z - a.z; L = hypot(dx, dz) || 1; } s = Math.min(s, L); const k = i < P.length - 1 ? 1.9 : 0; o.x = a.x + dx / L * s - dz / L * k; o.z = a.z + dz / L * s + dx / L * k; };
    const v = Math.abs(c.u); at(6.5 + v * 0.42, Z1); at(13 + v * 1.25, Z2); const bend = Math.abs(turn(c.yaw, Math.atan2(Z2.x - c.x, Z2.z - c.z))); driveTo(c, Z1.x, Z1.z, Math.max(8, top * (1 - 0.72 * sat(bend / 1.15))), dt, this.cars);
  }

  join(c) { c.mode = 'free'; c.driver = 'cop'; c.siren = 1; c.tough = true; c.keep = false; c.still = 0; this.units.push({ c, t: 0 }); }
  step(c, u) { const s = c.s.W / 2 + 0.7, a = this.folk.add(c.x + c.fz * s, c.y, c.z - c.fx * s, { kind: 'cop', look: look(c.n * 7, 'cop'), keep: true, mode: 'goto', to: { x: c.x, z: c.z }, unit: u, after: 'goto' }); this.feet.push(a); }

  send(dt, me) {
    this.next = (this.next || 0) - dt; if (this.next > 0) return; this.next = 1.6; this.rest = Math.max(0, this.rest - 1.6); const w = this.world, wet = me.car && me.car.s.type === 'boat' || (w.classAt(me.x, me.z) === WATER && me.y < 1.6), n = this.stars, car = this.units.filter((u) => u.c.s.type === 'car').length, boat = this.units.filter((u) => u.c.s.type === 'boat').length, heli = this.units.filter((u) => u.c.s.type === 'heli' && !u.leave).length;
    if (n >= 3 && !heli && !this.rest && !w.pulse.now.grounded) { const a = Math.random() * TAU; const c = this.cars.add('policeheli', me.x + Math.sin(a) * 420, 95, me.z + Math.cos(a) * 420, a + Math.PI, { mode: 'free', driver: 'cop', siren: 1, tough: true, rpm: 1 }); this.units.push({ c, t: 0 }); }
    if (wet) { if (boat < Math.min(3, n)) for (let i = 0; i < 14; i++) { const a = Math.random() * TAU, d = 130 + Math.random() * 90, x = me.x + Math.sin(a) * d, z = me.z + Math.cos(a) * d, l = w.pulse.levelAt(x, z); if (l - w.floorAt(x, z, l + 0.2) > 1.4 && w.sight(me.x, 1.5, me.z, x, 1.5, z) > 0.98) { const c = this.cars.add('policeboat', x, l, z, Math.atan2(me.x - x, me.z - z), { mode: 'free', driver: 'cop', siren: 1, tough: true }); this.units.push({ c, t: 0 }); break; } } return; }
    if (car < [0, 1, 2, 4, 5, 6][n]) for (let i = 0; i < 10; i++) {
      const L = this.inView ? me : this.last || me, b = me.car || me, fast = hypot(b.vx || 0, b.vz || 0) > 6, a = fast && Math.random() < 0.75 ? Math.atan2(-b.vx, -b.vz) + (Math.random() - 0.5) * 3 : Math.random() * TAU, d = 115 + Math.random() * 110, g = w.nearestRoad(L.x + Math.sin(a) * d, L.z + Math.cos(a) * d, 50, (e) => e.cls < 7 && !e.raised); if (!g || (!this.inView && hypot(g.x - me.x, g.z - me.z) < 130)) continue; const y = w.floorAt(g.x, g.z, g.y + 0.4); if (w.pulse.levelAt(g.x, g.z) - y > 0.35) continue; const v = this.view; if (v) { const dx = g.x - v.x, dz = g.z - v.z, l = hypot(dx, dz); if ((dx * v.dx + dz * v.dz) / l > 0.5 && l < 260 && w.sight(v.x, v.y, v.z, g.x, y + 1, g.z) > 0.98) continue; }
      if (this.cars.near(g.x, g.z, 7)) continue; const to = Math.atan2(me.x - g.x, me.z - g.z), yaw = Math.atan2(g.hx, g.hz), c = this.cars.add('police', g.x, y, g.z, Math.abs(turn(yaw, to)) < 1.57 ? yaw : yaw + Math.PI, { mode: 'free', driver: 'cop', siren: 1, tough: true }); this.units.push({ c, t: 0 }); break;
    }
  }

  fly(u, me, dt, time) {
    const c = u.c, I = c.in, a = time * 0.22, R = 34, T = u.leave ? { x: c.x + 900, z: c.z } : { x: (this.inView ? me.x : this.last ? this.last.x : me.x) + Math.sin(a) * R, z: (this.inView ? me.z : this.last ? this.last.z : me.z) + Math.cos(a) * R };
    const dx = T.x - c.x, dz = T.z - c.z, d = hypot(dx, dz), off = turn(c.yaw, Math.atan2(dx, dz)); I.steer = clamp(-off * 1.4, -1, 1); I.throttle = clamp(d / 70, 0, 1) * clamp(1.3 - Math.abs(off), 0.15, 1); let top = 0; for (const [i, j] of [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30], [c.vx * 1.6, c.vz * 1.6]]) top = Math.max(top, this.world.floorAt(c.x + i, c.z + j, 400)); const want = Math.max(top + 14, me.y + 42); I.lift = clamp((want - c.y) * 0.16, -1, 1); c.rpm = 1;
    if (!u.leave) { u.spot = u.spot || { x: me.x, z: me.z }; const b = me.car || me, L = this.inView ? { x: me.x + b.vx * 0.22, z: me.z + b.vz * 0.22 } : { x: (this.last || me).x + Math.sin(time * 0.6) * 22, z: (this.last || me).z + Math.cos(time * 0.47) * 22 }; u.spot.x = damp(u.spot.x, L.x, 2, dt); u.spot.z = damp(u.spot.z, L.z, 2, dt); }
  }
  // the helicopter whose light is on the player, for drawing
  get beam() { for (const u of this.units) if (u.c.s.type === 'heli' && u.spot && !u.leave) return u; return null; }
}
export { Figure, pick, sat };
