// The player: on foot, in the water, behind a wheel, under a parachute. And the camera.

import { Figure, LEADS } from './people.js';
import { BARKS } from './folk.js';
import { WATER } from './world.js';
import { carried } from './danger.js';
import { clamp, lerp, damp, sat, smooth, hypot, turn, pick } from './util.js';

const H = {}, H2 = {}, CUR = { x: 0, z: 0 };

export class Player {
  constructor(world, cars, folk, police, fx, water) {
    Object.assign(this, { world, cars, folk, police, fx, water }); this.f = new Figure(LEADS[0]); this.x = 0; this.y = 0; this.z = 0; this.yaw = 0; this.vx = 0; this.vy = 0; this.vz = 0; this.car = null; this.health = 100; this.sore = 0; this.swim = false; this.air = 0; this.chute = false; this.busy = 0; this.down = 0; this.fresh = true; this.r = 0.32; this.near = null; this.on = {};
    this.cam = { yaw: 0, pitch: 0.16, x: 0, y: 5, z: 0, dist: 5, orbit: 0, idle: 9, fov: 62, eye: 0, lx: 0, lz: 0, tilt: 0 };
  }
  get speed() { return this.car ? this.car.speed : hypot(this.vx, this.vz); }
  emit(name, ...a) { if (this.on[name]) this.on[name](...a); }
  place(x, z, yaw = 0, y = null) { if (this.car) this.leave(true); this.x = x; this.z = z; this.y = y ?? this.world.floorAt(x, z, this.world.heightAt(x, z) + 1.6); this.yaw = yaw; this.vx = this.vy = this.vz = 0; this.air = this.fell = 0; this.cam.yaw = yaw; this.cam.pitch = 0.14; this.cam.eye = this.y + 1.5; this.cam.snap = true; this.fresh = true; this.down = 0; this.chute = this.swim = this.swept = false; this.climb = null; this.lose = 0; this.f.set('move'); }

  hurt(n, by) { if (this.safe) return; this.health -= n; this.sore = 7; this.flash = Math.min(1, (this.flash || 0) + n / 40); this.emit('hurt', n, by); if (this.health <= 0) { this.health = 0; this.emit('out'); } }
  drain(n) { if (this.safe || this.health <= 0) return; this.health = Math.max(0, this.health - n); this.sore = Math.max(this.sore, 1.5); if (!this.health) this.emit('out'); }      // slowly, without the red flash
  fall(vx, vz) { if (this.car || this.down > 0) return; this.down = 2.2; this.vx = vx; this.vz = vz; this.vy = 2.4; this.f.set('fall'); }

  // ---------------------------------------------------------------- getting in and out
  choices() { let best = null, bd = 9; for (const c of this.cars.list) { const s = c.s, dx = this.x - c.x, dz = this.z - c.z, al = Math.abs(dx * c.fx + dz * c.fz) - s.L / 2, si = Math.abs(-dx * c.fz + dz * c.fx) - s.W / 2, d = hypot(Math.max(0, al), Math.max(0, si)), R = s.type === 'boat' ? 4.2 : s.type === 'heli' ? 2.6 : 1.9; if (d > R || Math.abs(c.y - this.y) > (s.type === 'boat' ? 3.6 : 2) || (c.speed > 7 && !c.keep) || c.noEntry || (c.drowned && s.type === 'car')) continue; if (d < bd) { bd = d; best = c; } } return best; }
  enter(c) {
    if (!c || this.car) return; const was = c.driver; if (was === 'ai' || was === 'cop') { const s = c.s.W / 2 + 0.8, a = this.folk.add(c.x + c.fz * s, c.y, c.z - c.fx * s, { kind: 'street', mode: 'down', t: 1.4 }); a.vx = c.fz * 2; a.vz = -c.fx * 2; a.vy = 1.5; a.after = Math.random() < 0.3 ? 'fight' : 'flee'; a.from = this; this.folk.bark(a, 'steal', 1); this.police.crime(was === 'cop' ? 2 : 0.7, c.x, c.z, was === 'cop'); if (was === 'cop') this.police.units = this.police.units.filter((u) => u.c !== c); }
    else if (c.spot !== undefined && !c.mine && Math.random() < 0.3) this.police.crime(0.5, c.x, c.z);
    if (c.spot !== undefined) { this.emit('taken', c.spot); c.spot = undefined; } c.mode = 'free'; c.driver = 'me'; c.siren = 0; c.rail = null; c.still = 0; c.tough = c.toughFor || false; c.look = 0; this.car = c; this.chute = false; this.swim = this.swept = false; this.climb = null; this.lose = 0; this.down = 0; this.vy = 0; this.f.set(c.id === 'jetski' ? 'ride' : 'drive'); this.cam.idle = 9; this.emit('enter', c, was);
  }
  leave(quiet) {
    const c = this.car; if (!c) return; const w = this.world; c.driver = null; c.in = { throttle: 0, steer: 0, hand: c.s.type === 'car', lift: 0 }; this.car = null; this.last = c; c.mine = true; const sx = c.fz, sz = -c.fx, off = c.s.W / 2 + 0.55; let spot = null;
    for (const [a, b] of [[1, 0], [-1, 0], [1, 0.5], [-1, 0.5], [1, -0.5], [-1, -0.5], [2, 0], [-2, 0], [0, -1]]) { const x = c.x + sx * off * a + c.fx * c.s.L * 0.5 * b, z = c.z + sz * off * a + c.fz * c.s.L * 0.5 * b, g = w.floorAt(x, z, c.y + 1.2); if (!w.collide(x, z, 0.33, c.y + 0.4, H) && Math.abs(g - c.y) < 2.2) { spot = { x, z, y: Math.max(g, c.s.type === 'heli' ? c.y : g) }; if (w.pulse.levelAt(x, z) - g < 1) break; } }
    if (c.s.type === 'boat') for (let r = 1.8; r < 6 && !(spot && w.pulse.levelAt(spot.x, spot.z) - spot.y < 0.6); r += 0.8) for (let i = 0; i < 12; i++) { const x = c.x + Math.sin(i * 0.5236) * r, z = c.z + Math.cos(i * 0.5236) * r, g = w.floorAt(x, z, c.y + 2.4); if (w.pulse.levelAt(x, z) - g < 0.4 && !w.collide(x, z, 0.33, g + 0.2, H)) { spot = { x, z, y: g }; break; } }
    spot = spot || { x: c.x, z: c.z, y: c.y + c.s.H }; this.x = spot.x; this.z = spot.z; this.y = spot.y; this.yaw = c.yaw; this.vx = c.vx * 0.7; this.vz = c.vz * 0.7; this.vy = Math.min(0, c.vy); this.f.set('move'); if (!quiet) { if (c.speed > 9 && c.s.type === 'car') { this.fall(c.vx * 0.7, c.vz * 0.7); this.hurt(c.speed * 0.9); } this.emit('leave', c); }
  }

  // ---------------------------------------------------------------- one step
  update(dt, I, time) {
    this.time = time; if (this.sore > 0) this.sore -= dt; else this.health = Math.min(100, this.health + dt * 7); this.flash = Math.max(0, (this.flash || 0) - dt * 1.3); this.near = null;
    if (this.car) this.ride(dt, I); else this.walk(dt, I);
    this.f.x = this.x; this.f.y = this.y; this.f.z = this.z; this.f.yaw = this.yaw; this.f.animate(dt);
  }
  ride(dt, I) {
    const c = this.car, i = c.in, s = c.s; if (I.use && c.speed < 26) { this.leave(); return; }
    i.throttle = I.throttle; i.steer = I.steer; i.hand = I.hand; i.lift = I.lift; i.side = I.side; if (this.tied) { i.throttle = 0; i.steer = 0; i.hand = true; }
    this.x = c.x; this.y = c.y; this.z = c.z; this.vx = c.vx; this.vy = c.vy; this.vz = c.vz; this.f.speed = 0; this.f.look = c.steer * (s.type === 'car' ? 1.6 : 1); this.yaw = c.yaw; this.f.set(c.id === 'jetski' ? 'ride' : 'drive');
    // trying to drive for five seconds without getting anywhere means the car is wedged
    if (s.type === 'car' && !c.drowned && c.health > 0 && !this.tied && Math.abs(I.throttle) > 0.4) { const j = this.jam ||= { t: 0, x: c.x, z: c.z }; if (hypot(c.x - j.x, c.z - j.z) > 1.6) { j.t = 0; j.x = c.x; j.z = c.z; } else if ((j.t += dt) > 5) { this.jam = null; this.emit('jam', c); } } else if (this.jam && Math.abs(I.throttle) < 0.1 && (this.jam.t -= dt) < 0) this.jam = null;
    if (s.type === 'car' && c.drowned && c.depth > 0.9 && c.fill > 0.8) { this.emit('sunk', c); this.leave(); return; }
    const seat = s.seat || (s.open ? [0.4, 0.62, -0.02] : null); this.shown = !!seat; if (seat) { const [a, b, d] = seat, cr = Math.cos(c.roll), sr = Math.sin(c.roll), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), px = a * cr - b * sr, py = a * sr + b * cr, qy = py * cp - d * sp, qz = py * sp + d * cp; this.x = c.x + px * c.fz + qz * c.fx; this.z = c.z - px * c.fx + qz * c.fz; this.y = c.y + qy; }
    this.wasIn = c;
  }
  walk(dt, I) {
    const w = this.world, P = w.pulse, f = this.f, C = this.cam; this.shown = true; const level = P.levelAt(this.x, this.z), g0 = w.floorAt(this.x, this.z, this.y + 0.5); let depth = level - g0; this.depth = Math.max(0, level - this.y);
    // the current: what it does to somebody standing, and to somebody it already carries
    P.currentAt(this.x, this.z, CUR, this.swim ? depth : this.depth > 0.05 ? depth : 0); const fast = hypot(CUR.x, CUR.z), held = this.swept; this.fast = fast;
    if (this.swept || (!this.swim && !this.climb && !this.chute && this.air < 0.15 && !this.tied)) { if (carried(this, this.swept ? depth : this.depth, fast, dt)) { if (!held) { this.swim = true; this.down = 0; this.emit('swept'); this.fx.splash(this.x, level, this.z, 1.2); } } else if (held) { this.swim = false; this.down = 0.69; this.vx = this.vz = this.vy = 0; } }
    if (this.down > 0) { this.down -= dt; this.vy -= 13 * dt; this.y += this.vy * dt; if (this.y <= g0) { this.y = g0; this.vy = 0; const k = Math.exp(-4 * dt); this.vx *= k; this.vz *= k; } this.x += this.vx * dt; this.z += this.vz * dt; w.collide(this.x, this.z, this.r, this.y, H); this.x = H.x; this.z = H.z; if (this.down < 0.7) f.set('rise'); if (this.down <= 0) f.set('move'); return; }
    if (this.tied) I = { mx: 0, my: 0 };
    const mx = I.mx || 0, my = I.my || 0, m = Math.min(1, hypot(mx, my)), sy = Math.sin(C.yaw), cy = Math.cos(C.yaw), dx = m > 0.05 ? (sy * my - cy * mx) / hypot(mx, my) : 0, dz = m > 0.05 ? (cy * my + sy * mx) / hypot(mx, my) : 0;
    this.near = this.choices(); if (I.use && this.near) { this.enter(this.near); return; }
    // hanging under a parachute
    if (this.chute) {
      this.yaw += turn(this.yaw, C.yaw) * (1 - Math.exp(-1.6 * dt)); const v = 7 + my * 5; this.vx = damp(this.vx, Math.sin(this.yaw) * v - cy * mx * 3, 1.4, dt); this.vz = damp(this.vz, Math.cos(this.yaw) * v + sy * mx * 3, 1.4, dt); this.vy = damp(this.vy, -4.6 - my * 1.4, 2, dt); f.set('jump'); f.p[8] = f.p[11] = 2.6;
      this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt; if (w.collide(this.x, this.z, 0.6, this.y, H)) { this.x = H.x; this.z = H.z; } const g = Math.max(w.floorAt(this.x, this.z, this.y + 0.5), P.levelAt(this.x, this.z) - 0.1); if (this.y <= g + 0.05) { this.y = g; this.chute = false; this.vy = 0; f.set('move'); this.emit('land'); } return;
    }
    // swimming
    if (this.swept || (!this.climb && (this.swim ? depth > 1.05 : depth > 1.3 && this.y < level - 1.0))) {
      if (!this.swim) { this.swim = true; this.emit('splash', Math.min(3, 1 + Math.abs(this.vy) * 0.2)); this.fx.splash(this.x, level, this.z, 1 + Math.abs(this.vy) * 0.25); }
      const v = m * (this.swept ? 0.6 : I.run ? 1.8 : 1.2); this.vx = damp(this.vx, dx * v, 3, dt); this.vz = damp(this.vz, dz * v, 3, dt); const nx = this.x + (this.vx + CUR.x) * dt, nz = this.z + (this.vz + CUR.z) * dt, l = P.levelAt(nx, nz), g = w.floorAt(nx, nz, l + 0.2);
      if (m > 0.05) this.yaw += turn(this.yaw, Math.atan2(dx, dz)) * (1 - Math.exp(-5 * dt)); this.y = damp(this.y, level, 8, dt); f.speed = v; f.set(v > 0.4 ? 'swim' : 'tread'); this.air = 0; this.vy = 0;
      // climb out onto a bank, a pier or a sea wall
      if (m > 0.3) { const ax = this.x + dx * 0.9, az = this.z + dz * 0.9, top = w.floorAt(ax, az, level + 2.2); if (top > level - (this.swept ? 0.1 : 0.5) && top < level + 3 && !w.collide(ax, az, 0.3, top + 0.05, H)) { this.climb = { t: 0, x0: this.x, y0: level - 1.2, z0: this.z, x1: ax + dx * 0.3, y1: top, z1: az + dz * 0.3, for: 0.35 + Math.max(0, top - level) * 0.2 }; this.swim = this.swept = false; this.lose = 0; f.set('rise'); return; } }
      if (l - g > (this.swept ? 0.1 : 1.0)) { this.x = nx; this.z = nz; } else if (l - g > 0.2) { this.x = nx; this.z = nz; this.swim = false; this.y = g; } else { this.vx *= -0.2; this.vz *= -0.2; }
      this.bang = Math.max(0, (this.bang || 0) - dt); if (this.swept) this.drain(2.5 * fast * dt);      // over kerbs and stones
      if (w.collide(this.x, this.z, this.r, this.y - 0.4, H)) { this.x = H.x; this.z = H.z; if (this.swept && fast > 1 && !this.bang) { this.bang = 1.2; this.hurt(5 * fast); } } if (m > 0.2) this.water.wake(this.x, this.z, 0.16); if (Math.random() < dt * 3 * m) this.fx.splash(this.x + dx * 0.7, level, this.z + dz * 0.7, 0.4); return;
    }
    this.swim = false;
    if (this.climb) { const c = this.climb; c.t += dt / c.for; const u = Math.min(1, c.t), a = smooth(0, 0.7, u), b = smooth(0.4, 1, u); this.x = lerp(c.x0, c.x1, b); this.z = lerp(c.z0, c.z1, b); this.y = lerp(c.y0, c.y1, a); this.vx = this.vz = this.vy = 0; f.set(u < 0.75 ? 'rise' : 'move'); f.speed = 0; if (u >= 1) this.climb = null; return; }
    // on foot
    const wade = 1 / (1 + 4 * Math.pow(this.depth, 1.3)), top = (m < 0.5 ? 1.7 : I.run ? 6.9 : 3.9) * wade, ground = this.air < 0.12, k = ground ? 11 : 1.6; this.vx = damp(this.vx, dx * top * (m < 0.5 ? m * 2 : 1), k, dt); this.vz = damp(this.vz, dz * top * (m < 0.5 ? m * 2 : 1), k, dt);
    if (m > 0.05) this.yaw += turn(this.yaw, Math.atan2(dx, dz)) * (1 - Math.exp(-12 * dt)); if (this.busy > 0) { this.busy -= dt; this.vx *= 0.8; this.vz *= 0.8; }
    if (I.jump && ground && !this.busy) { const ax = this.x + Math.sin(this.yaw) * 0.85, az = this.z + Math.cos(this.yaw) * 0.85, t = w.floorAt(ax, az, this.y + 1.6); if (t - this.y > 0.55 && t - this.y < 2.5) { this.climb = { t: 0, x0: this.x, y0: this.y, z0: this.z, x1: ax, y1: t, z1: az, for: 0.35 + (t - this.y) * 0.18 }; return; } this.vy = 5.3; this.air = 0.2; }
    if (I.hit && this.busy <= 0) { this.busy = 0.36; f.pose = ''; f.set('punch'); this.emit('swing'); const a = this.folk.near(this.x + Math.sin(this.yaw) * 0.8, this.z + Math.cos(this.yaw) * 0.8, 1.15, (q) => q.mode !== 'down' && !q.friend); if (a) setTimeout(() => { if (a.gone) return; this.folk.knock(a, Math.sin(this.yaw) * 3.4, Math.cos(this.yaw) * 3.4, this); a.after = a.kind === 'cop' ? 'goto' : Math.random() < 0.35 ? 'fight' : 'flee'; a.from = this; this.emit('hit', a); this.police.crime(a.kind === 'cop' ? 1.2 : 0.35, a.x, a.z, a.kind === 'cop'); }, 130); }
    const tug = ground ? 0.35 * m * sat(this.depth * fast / 0.6) : 0; let nx = this.x + (this.vx + CUR.x * tug) * dt, nz = this.z + (this.vz + CUR.z * tug) * dt; const g = w.floorAt(nx, nz, this.y + 0.5); if (g - this.y > 0.6) { nx = this.x; nz = this.z; this.vx *= 0.2; this.vz *= 0.2; } if (w.collide(nx, nz, this.r, this.y + 0.05, H)) { if (I.run && m > 0.5 && ground && !this.busy && !w.collide(nx, nz, this.r, this.y + 1.0, H2)) { this.vy = 4.9; this.air = 0.2; } nx = H.x; nz = H.z; } this.x = nx; this.z = nz; this.around(dt);
    const gy = w.floorAt(this.x, this.z, this.y + 0.5); this.vy -= 14 * dt; const ny = this.y + this.vy * dt;
    if (ny <= gy || (this.vy <= 0 && this.y - gy < 0.35 && this.air < 0.1)) { if (this.vy < -11.5 && depth < 1) { const v = -this.vy; this.hurt((v - 10.5) * 9); this.fall(this.vx, this.vz); this.fx.shake = 0.4; } if (this.air > 0.25) this.emit('land', -this.vy); this.y = gy > this.y ? damp(this.y, gy, 24, dt) : gy; this.vy = 0; this.air = 0; this.fell = 0; } else { this.y = ny; this.air += dt; this.fell = (this.fell || 0) + Math.max(0, -this.vy * dt); if (this.vy < -9 && this.y - Math.max(gy, level) > 9 && (I.jump || this.fell > 14)) { this.chute = true; this.emit('chute'); } }
    f.speed = hypot(this.vx, this.vz); if (this.busy <= 0) f.set(this.pose || (this.air > 0.16 ? 'jump' : 'move')); if (this.depth > 0.15 && f.speed > 1) { this.water.wake(this.x, this.z, 0.2); if (Math.random() < dt * 9) this.fx.splash(this.x, level, this.z, 0.35); }
  }
  // Do not walk through cars; get knocked over by fast ones.
  around() {
    for (const c of this.cars.list) {
      if (Math.abs(c.y - this.y) > 1.7) continue; const dx = this.x - c.x, dz = this.z - c.z; if (dx * dx + dz * dz > 64) continue; const al = dx * c.fx + dz * c.fz, si = -dx * c.fz + dz * c.fx, hl = c.s.L / 2 + 0.28, hw = c.s.W / 2 + 0.26; if (Math.abs(al) >= hl || Math.abs(si) >= hw) continue;
      const vn = c.speed; if (vn > 4.5 && this.down <= 0 && c.driver) { this.hurt(vn * 1.7, c); this.fall(c.vx * 0.7, c.vz * 0.7); this.emit('struck', c); return; } const ox = hl - Math.abs(al), oz = hw - Math.abs(si); if (ox < oz) { const s = Math.sign(al) * ox; this.x += c.fx * s; this.z += c.fz * s; } else { const s = Math.sign(si) * oz; this.x -= c.fz * s; this.z += c.fx * s; }
    }
  }

  // ---------------------------------------------------------------- the camera
  look(dt, I, cam, shake) {
    const C = this.cam, c = this.car, w = this.world; C.idle += dt; if (I.lx || I.ly) { C.yaw -= I.lx; C.pitch = clamp(C.pitch + I.ly, -0.75, 1.25); C.idle = 0; }
    let dist, high, tx = this.x, tz = this.z, ty = this.y; if (this.climb || this.swim) ty = this.y;
    if (c) {
      const s = c.s, v = c.speed; tx = c.x; tz = c.z; ty = c.y; dist = s.L * 0.72 + (s.type === 'heli' ? 8.5 : s.type === 'boat' ? 4.4 : 3.0) + sat(v / 40) * 1.6; high = s.type === 'heli' ? 2.6 : s.id === 'airboat' ? 3.1 : s.H * 0.72 + 0.35; if (I.back) { C.yaw = c.yaw + Math.PI; C.idle = 9; }
      else if (C.idle > 1.3) { const rev = c.u < -2.5 && c.s.type === 'car', move = v > 3 && c.s.type !== 'heli' ? Math.atan2(c.vx, c.vz) : c.yaw, to = rev ? c.yaw : c.yaw + turn(c.yaw, move) * 0.45; C.yaw += turn(C.yaw, to) * (1 - Math.exp(-(2.2 + sat(v / 18) * 2.6) * dt)); C.pitch = damp(C.pitch, s.type === 'heli' ? 0.2 : 0.135, 1.6, dt); }
    } else { dist = this.chute ? 8 : 4.35 + (this.speed > 5 ? 0.5 : 0); high = 1.5; if (this.swim) high = 0.75; if (I.back) { C.yaw = this.yaw + Math.PI; } else if (C.idle > 2.4 && this.speed > 1.2 && (I.mx || 0) !== 0) C.yaw += turn(C.yaw, this.yaw) * (1 - Math.exp(-0.9 * dt)); }
    if (I.zoom) dist *= I.zoom; C.eye = C.snap ? ty + high : damp(C.eye, ty + high, c ? 14 : 11, dt); C.dist = C.snap ? dist : damp(C.dist, dist, 4, dt); const cp = Math.cos(C.pitch), dx = Math.sin(C.yaw) * cp, dy = -Math.sin(C.pitch), dz = Math.cos(C.yaw) * cp; const side = c ? 0 : 0.38, ox = tx - Math.cos(C.yaw) * side, oz = tz + Math.sin(C.yaw) * side;
    let D = C.dist; const far = w.sight(ox, C.eye, oz, ox - dx * (D + 0.4), C.eye - dy * (D + 0.4), oz - dz * (D + 0.4)); D = Math.max(0.7, Math.min(D, far * (D + 0.4) - 0.4)); C.near = C.snap ? D : D < (C.near ?? D) ? damp(C.near, D, 22, dt) : damp(C.near ?? D, D, 3.5, dt); D = C.near; C.snap = false;
    let px = ox - dx * D, py = C.eye - dy * D, pz = oz - dz * D; const low = Math.max(w.floorAt(px, pz, Math.max(py, C.eye) + 0.3) + 0.32, w.pulse.levelAt(px, pz) + 0.30); if (py < low) py = low;
    if (shake > 0.001) { const t = this.time * 38; px += Math.sin(t * 1.3) * shake * 0.12; py += Math.sin(t * 1.7 + 2) * shake * 0.12; pz += Math.sin(t * 1.1 + 4) * shake * 0.12; }
    const fov = 60 + (c ? smooth(8, 58, c.speed) * 22 : this.speed > 5 ? 3 : 0); C.fov = damp(C.fov, fov, 3, dt); if (Math.abs(cam.fov - C.fov) > 0.02) { cam.fov = C.fov; cam.updateProjectionMatrix(); }
    cam.position.set(px, py, pz); cam.up.set(0, 1, 0); cam.lookAt(ox + dx * 6, py < low + 0.001 ? C.eye - dy * 6 : C.eye - dy * 6, oz + dz * 6); C.x = px; C.y = py; C.z = pz; C.lx = Math.sin(C.yaw); C.lz = Math.cos(C.yaw);
  }
}
export { BARKS, WATER, pick };
