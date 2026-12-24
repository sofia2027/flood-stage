// Everything with an engine: how it moves, what it hits, how the water treats it, and how it
// is drawn. A vehicle is either parked, on rails (ordinary traffic, moved by traffic.js) or
// free, which means the physics here moves it.

import * as THREE from 'three';
import { VEHICLES, COLOURS, wheel, hub, rotor, airscrew } from './garage.js';
import { Fleet, Contact } from './instances.js';
import { U } from './glsl.js';
import { SAND, GREEN, YARD } from './world.js';
import { grip, push, beaten, drift, draft, intake } from './danger.js';
import { clamp, lerp, damp, sat, smooth, hypot, turn } from './util.js';

const M = new THREE.Matrix4(), N = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), HIT = {}, CUR = { x: 0, z: 0 };
const LEAK = 75;                                                     // seconds until a cabin with shut doors is full
let serial = 0;

export class Car {
  constructor(id, x, y, z, yaw, paint) {
    this.s = VEHICLES[id]; this.id = id; this.n = ++serial; this.x = x; this.y = y; this.z = z; this.yaw = yaw; this.pitch = 0; this.roll = 0;
    this.vx = 0; this.vy = 0; this.vz = 0; this.wy = 0; this.steer = 0; this.spin = 0; this.u = 0; this.v = 0; this.brake = 0; this.lights = 0; this.siren = 0; this.dirt = Math.random() * 0.5;
    this.health = 100; this.depth = 0; this.fill = null; this.adrift = 0; this.stall = 0; this.skid = 0; this.ground = true; this.mode = 'parked'; this.driver = null; this.in = { throttle: 0, steer: 0, hand: false, lift: 0 };
    this.paint = paint || COLOURS[Math.floor(Math.random() * COLOURS.length)]; this.rpm = 0; this.lean = 0; this.squat = 0; this.age = 0; this.hitBy = null; this.still = 0; this.power = 0;
    // three to five circles along the body stand in for its shape
    const r = this.s.W / 2 * 0.98, k = Math.max(3, Math.min(6, Math.ceil(this.s.L / this.s.W))); this.r = r; this.c = []; for (let i = 0; i < k; i++) this.c.push(lerp(-this.s.L / 2 + r, this.s.L / 2 - r, i / (k - 1)));
  }
  get speed() { return hypot(this.vx, this.vz); }
  get fx() { return Math.sin(this.yaw); }
  get fz() { return Math.cos(this.yaw); }
}

const FAR = 75;                                                      // beyond this a car is drawn with less detail

export class Cars {
  constructor(view, world, solid, fx, water) {
    this.view = view; this.world = world; this.fx = fx; this.water = water; this.list = []; this.fleets = {}; this.onCrash = null; this.posts = null;
    const cap = { sedan: 44, taxi: 20, police: 22, suv: 34, hatch: 34, pickup: 28, van: 20, coupe: 18, classic: 12, super: 10, bus: 8 };
    for (const [id, s] of Object.entries(VEHICLES)) this.fleets[id] = new Fleet(view, s.model(), solid, cap[id] || 26);
    this.far = {}; for (const [id, s] of Object.entries(VEHICLES)) if (s.far) { const f = this.far[id] = new Fleet(view, s.far(), solid, cap[id] || 26); f.mesh.userData.near = FAR; }
    this.hubs = new Fleet(view, hub().build(), solid, 420); this.wheels = new Fleet(view, wheel().build(), solid, 180); this.rotors = new Fleet(view, rotor().build(), solid, 14, { mirror: false }); this.props = new Fleet(view, airscrew().build(), solid, 10, { mirror: false }); this.contact = new Contact(view);
  }
  add(id, x, y, z, yaw, o = {}) { const c = new Car(id, x, y, z, yaw, o.paint || (id === 'police' || id === 'policeboat' || id === 'policeheli' ? [0.96, 0.97, 0.98] : id === 'taxi' ? [0.98, 0.76, 0.12] : id === 'bus' ? [0.94, 0.95, 0.96] : null)); const own = c.paint; Object.assign(c, o); c.paint = o.paint || own; this.list.push(c); return c; }
  remove(c) { const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1); c.gone = true; }
  near(x, z, r, ok) { let best = null, bd = r; for (const c of this.list) { const d = hypot(c.x - x, c.z - z) - c.s.L * 0.3; if (d < bd && (!ok || ok(c))) { bd = d; best = c; } } return best; }

  update(dt, time) {
    this.time = time;
    for (const c of this.list) {
      c.age += dt;
      if (c.mode === 'free') this.step(c, dt);
      else if (c.s.type === 'boat') { const l = this.world.pulse.levelAt(c.x, c.z); c.y = l + Math.sin(time * 1.1 + c.n) * 0.04; c.roll = Math.sin(time * 0.9 + c.n * 2) * 0.025; c.pitch = Math.sin(time * 0.7 + c.n) * 0.012; } else if (c.mode === 'parked' && c.s.type === 'car') this.rest(c, dt);
    }
    this.bump(dt);
  }

  // A parked car stays where it is until the current beats its tyres. A flood that rises over hours gets in through the
  // doors long before it could lift the car, so one that has stood in the water from the start is full.
  rest(c, dt) {
    if ((c.look = (c.look || Math.random()) - dt) > 0) return; c.look = 0.7;
    const s = c.s, pulse = this.world.pulse, f = c.floor ?? (c.floor = this.world.floorAt(c.x, c.z, c.y + 1)), d = c.depth = Math.max(0, pulse.levelAt(c.x, c.z) - f), wet = d > s.floor;
    c.fill = c.fill === null ? (wet ? 1 : 0) : clamp(c.fill + (wet ? 0.7 / LEAK : -0.7 / 20), 0, 1); if (d > intake(s)) c.drowned = true;
    if (!wet && d < 0.15) return; pulse.currentAt(c.x, c.z, CUR, d); const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
    if (d > draft(s, c.fill) || beaten(s, grip(s, d, c.fill), d, CUR.x * sy + CUR.z * cy, -CUR.x * cy + CUR.z * sy)) { c.mode = 'free'; c.adrift = 0.5; c.still = 0; }
  }

  step(c, dt) {
    const n = Math.min(3, Math.ceil(dt / 0.017)), h = dt / n;
    for (let i = 0; i < n; i++) { if (c.s.type === 'boat') this.boat(c, h); else if (c.s.type === 'heli') this.heli(c, h); else this.car(c, h); }
    const lim = this.world; if (Math.abs(c.x) > lim.hx - 30) { c.x = Math.sign(c.x) * (lim.hx - 30); c.vx *= -0.3; c.edge = true; } if (Math.abs(c.z) > lim.hz - 30) { c.z = Math.sign(c.z) * (lim.hz - 30); c.vz *= -0.3; c.edge = true; }
    if (c.health < 30 && c.s.type !== 'boat' && Math.random() < dt * (c.health < 5 ? 14 : 6)) this.fx.smoke(c.x + c.fx * c.s.L * 0.38, c.y + 0.95, c.z + c.fz * c.s.L * 0.38, c.health < 5 ? 1.7 : 1, c.health < 5 ? 0.22 : 0.6);
    c.still = c.speed < 0.4 ? c.still + dt : 0;
    if (!c.driver && c.still > 4 && c.ground && (c.s.type === 'car' ? !c.adrift : c.depth < 0.5)) { c.mode = 'parked'; c.floor = undefined; c.vx = c.vz = c.wy = 0; }
  }

  // ---------------------------------------------------------------- on wheels
  car(c, dt) {
    const s = c.s, w = this.world, pulse = w.pulse, I = c.in, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
    let u = c.vx * sy + c.vz * cy, v = -c.vx * cy + c.vz * sy;
    const af = s.axles[0], ar = s.axles[1], wb = af - ar, hw = s.W * 0.4, ref = c.y + 0.35;
    const yf = w.floorAt(c.x + sy * af, c.z + cy * af, ref), yr = w.floorAt(c.x + sy * ar, c.z + cy * ar, ref), yl = w.floorAt(c.x + cy * hw, c.z - sy * hw, ref), yR = w.floorAt(c.x - cy * hw, c.z + sy * hw, ref);
    const rest = Math.max((yf + yr) / 2, Math.min(yl, yR)), level = pulse.levelAt(c.x, c.z);
    // On a bridge: remember the last place with road under all four wheels. If the road is suddenly
    // gone, something has pushed the car through the parapet, so put it back and let it slide along.
    if (c.ground && c.held && rest < c.y - 1.8) {
      const g = w.nearestRoad(c.held[0], c.held[1], 30, (e) => e.raised), far = hypot(c.held[0] - c.x, c.held[1] - c.z);
      if (g && far < 9) {
        const side = Math.sign((c.x - g.x) * -g.hz + (c.z - g.z) * g.hx) || 1, nx = g.hz * side, nz = -g.hx * side, vn = c.vx * nx + c.vz * nz;
        c.x = c.held[0] + nx * 0.15; c.z = c.held[1] + nz * 0.15; if (vn < 0) { c.vx -= nx * vn * 1.3; c.vz -= nz * vn * 1.3; } c.wy *= 0.5; if (vn < -2) this.crash(c, -vn, c.x, c.z); return;
      }
      c.held = null;
    }
    if (c.ground && w.deck > -1e8 && Math.abs(w.deck - yR) < 0.05 && Math.min(yf, yr, yl, yR) > c.y - 0.7) { (c.held ||= [0, 0])[0] = c.x; c.held[1] = c.z; } else if (!c.ground || Math.min(yf, yr, yl, yR) > c.y - 0.7) c.held = null;
    // The water: how deep the car is in it, how much has come in, how fast it runs along and across the car, and what the tyres still hold.
    const water = level - rest, deep = c.depth = Math.max(0, level - Math.max(c.y, rest)), high = intake(s); c.fill = deep > s.floor ? Math.min(1, c.fill + dt / LEAK * sat((deep - s.floor) / 0.3) * (deep > s.H * 0.65 ? 5 : 1)) : Math.max(0, c.fill - dt / 20);
    pulse.currentAt(c.x, c.z, CUR, deep > 0.02 ? water : 0); const cu = CUR.x * sy + CUR.z * cy, cv = -CUR.x * cy + CUR.z * sy, floats = water > draft(s, c.fill), wet = floats ? [0, 0] : deep > 0.02 ? grip(s, deep, c.fill) : [1, 1];
    if (floats || (deep > 0.08 && beaten(s, wet, deep, cu, cv))) { if (!c.adrift && this.onAdrift) this.onAdrift(c, floats); c.adrift = 0.5; } else c.adrift = Math.max(0, c.adrift - dt); const loose = c.adrift > 0;
    // surface
    const cls = w.classAt(c.x, c.z), soft = c.y > w.heightAt(c.x, c.z) + 1 ? 0 : cls === SAND ? 0.42 : cls === GREEN || cls === YARD ? 0.2 : 0; let hold = s.grip * (1 - soft * 0.55) * (1 - U.uWet.value * 0.2) * (deep > 0.12 ? 0.8 : 1) * (wet[0] + wet[1]) / 2;
    // engine
    if (deep > high) c.stall = Math.min(4, c.stall + dt * (1 + 2 * (deep - high))); else c.stall = Math.max(0, c.stall - dt * 0.5);
    if (c.stall > 1.5) c.drowned = true; else if (c.drowned && c.stall <= 0 && c.driver && c.fill < 0.3) c.drowned = false;
    const alive = c.drowned || c.health <= 0 ? 0 : 1 - 0.6 * smooth(0.5, 1, deep / high), T = I.throttle * alive; let a = 0; c.brake = 0;
    if (T > 0) a = u < -0.6 ? 15 : s.power * T * (1 - Math.pow(sat(u / s.top), 2.1)) * (1 - soft * 0.45); else if (I.throttle < 0) { if (u > 0.7) { a = 16 * I.throttle * (0.5 + hold * 0.5); c.brake = 1; } else a = 0.55 * s.power * T * (1 - sat(-u / 10)); }
    const roll = 0.22 + Math.abs(u) * 0.012 + soft * 2.4 + (I.throttle === 0 ? 0.9 : 0); a -= clamp(u / 0.4, -1, 1) * roll; if (I.hand) { a -= clamp(u / 0.6, -1, 1) * 6.5; c.brake = 1; }
    if (c.ground && !loose) {
      a += 9.8 * Math.sin(c.slope || 0); u += a * dt;
      // the water in front of the car, or behind it. Above 7 m/s, faster than anybody has measured, the car throws it aside.
      if (deep > 0.02) { const end = push(s, deep, s.W, 1) / s.mass, rel = cu - u; if (I.throttle === 0 && Math.abs(u) < 0.2 && end * cu * cu < 1.1 && !c.slope) u = 0; else u += rel * (1 - Math.exp(-end * Math.min(Math.abs(rel), 7) * dt)); v *= Math.exp(-dt * deep * 1.2); }
    }
    // steering
    const lock = lerp(0.60, 0.085, Math.pow(sat(Math.abs(u) / 46), 0.62)); c.steer = damp(c.steer, I.steer * lock, Math.abs(I.steer) > 0.01 ? 7.5 : 11, dt);
    const slide = Math.abs(v), cap = hold * 11.5; let want = u * Math.tan(c.steer) / wb; const lim = cap * 1.12 / Math.max(Math.abs(u), 4); want = clamp(want, -lim, lim); if (I.hand && Math.abs(u) > 5) want = want * 1.55 + Math.sign(I.steer) * 0.35 * sat(Math.abs(u) / 14) * Math.abs(I.steer);
    if (!loose) { if (c.ground) c.wy = damp(c.wy, -want, I.hand ? 4.5 : 9, dt); else c.wy *= Math.exp(-0.8 * dt); }
    // Put the speed back in the world, turn, and let the tyres pull the sideways part down. In a current that is stronger than
    // the tyres the water decides.
    c.vx = sy * u - cy * v; c.vz = cy * u + sy * v; if (loose && drift(s, c, wet, deep, CUR.x, CUR.z, dt, u * Math.tan(c.steer), a)) c.adrift = 0.5; c.yaw += c.wy * dt;
    const s2 = Math.sin(c.yaw), c2 = Math.cos(c.yaw); u = c.vx * s2 + c.vz * c2; v = -c.vx * c2 + c.vz * s2;
    if (c.ground && !loose) { const g = cap * (I.hand ? 0.30 : slide > 3.2 ? (T > 0.6 ? 0.55 : 0.8) : 1.15) * dt, d = clamp(v * Math.min(1, 14 * dt), -g, g); v -= d; u += Math.sign(u) * Math.abs(d) * 0.32 * sat(Math.abs(u) / 6); }
    c.vx = s2 * u - c2 * v; c.vz = c2 * u + s2 * v; c.u = u; c.v = v;
    c.skid = c.ground && c.depth < 0.1 ? sat((Math.abs(v) - 1.6) / 4.5) + (I.hand && Math.abs(u) > 4 ? 0.4 : 0) + (c.brake && I.throttle < -0.8 && u > 9 ? 0.35 : 0) + (T > 0.9 && u < 5 && u > 0.3 && s.power > 9 ? 0.25 : 0) : 0;
    // a step too high to climb is a wall
    if ((yf - c.y > 0.62 && u > 0) || (yr - c.y > 0.62 && u < 0)) { const k = -0.25; if (Math.abs(u) > 4) this.crash(c, Math.abs(u), c.x + s2 * af * Math.sign(u), c.z + c2 * af * Math.sign(u)); c.vx *= k; c.vz *= k; u *= k; }
    c.x += c.vx * dt; c.z += c.vz * dt;
    // height: follow the ground, fly off crests, float when it is deep
    if (floats) {
      const to = Math.max(rest, level - draft(s, c.fill)), nose = (0.04 + 0.3 * c.fill) * (s.behind ? -1 : 1); if (c.y > to + 0.3) { c.vy -= 14 * dt; c.y = Math.max(to, c.y + c.vy * dt); if (c.y <= to + 0.31 && c.vy < -3) { this.fx.splash(c.x, level, c.z, 3); this.onSplash && this.onSplash(c); } } else { c.vy = 0; c.y = damp(c.y, to, 3, dt); }
      c.ground = false; c.pitch = damp(c.pitch, 0.04 * Math.sin(this.time * 0.9 + c.n) + nose, 2, dt); c.roll = damp(c.roll, 0.05 * Math.sin(this.time * 0.7 + c.n * 3), 2, dt);
    } else {
      c.vy -= 15 * dt; const ny = c.y + c.vy * dt;
      if (ny <= rest + 0.004) { const was = c.vy, up = clamp((rest - c.y) / dt, -7, Math.min(7.5, 0.5 + Math.abs(u) * 0.36)); if (!c.ground && was < -6.5) { this.crash(c, -was * 0.8, c.x, c.z); this.fx.shake = Math.max(this.fx.shake, 0.25); } if (!c.ground) c.squat = Math.min(0.12, -was * 0.014); c.y = rest - c.y > 0.25 ? damp(c.y, rest, 22, dt) : rest; c.vy = up * 0.92; c.ground = true; } else { c.y = ny; if (ny > rest + 0.12) c.ground = false; }
      if (c.ground) { const lo = rest - 0.5, up = rest + 0.6, H = (q) => clamp(q, lo, up); c.slope = -Math.atan2(H(yf) - H(yr), wb); c.pitch = damp(c.pitch, c.slope - clamp(a, -14, 10) * 0.0042, 13, dt); c.lean = damp(c.lean, clamp(-c.wy * u * 0.0052, -0.07, 0.07), 7, dt); c.roll = damp(c.roll, Math.atan2(H(yl) - H(yR), hw * 2) + c.lean, 13, dt); }
    }
    c.squat = damp(c.squat, 0, 9, dt); c.spin += u / s.r * dt * (c.skid > 0.2 && I.hand ? 0.3 : 1);
    const gear = Math.abs(u) / s.top * 5, g = Math.min(4, Math.floor(gear)); c.rpm = damp(c.rpm, alive && c.driver ? 0.18 + 0.75 * (g ? 0.45 + 0.55 * (gear - g) : gear) + 0.1 * Math.abs(T) : 0, 8, dt); c.gear = g + 1; c.power = Math.abs(T);
    this.walls(c, s2, c2, dt); this.hitPosts(c, s2, c2);
    // spray and marks
    if (c.depth > 0.05 && Math.abs(u) > 4 && Math.random() < dt * 60) for (const q of [-1, 1]) this.fx.spray(c.x + s2 * af * 0.9 - c2 * q * s.W * 0.45, Math.max(c.y, level), c.z + c2 * af * 0.9 + s2 * q * s.W * 0.45, -c2 * q * 3 + c.vx * 0.3, s2 * q * 3 + c.vz * 0.3, sat(Math.abs(u) / 16) * sat(c.depth * 3));
    if (c.depth > 0.05) this.water.wake(c.x - s2 * hw, c.z - c2 * hw, sat(Math.abs(u) / 14) * 0.75, s2 * Math.sign(u), c2 * Math.sign(u), Math.random() < dt * 26 ? Math.abs(u) : 0, 0.9); for (const q of [-1, 1]) this.fx.skid(c.n * 2 + (q > 0 ? 1 : 0), c.x + s2 * ar - c2 * q * hw, c.y, c.z + c2 * ar + s2 * q * hw, c.skid > 0.2 && soft < 0.1 ? Math.min(1, c.skid) : 0);
    if (c.skid > 0.45 && Math.random() < dt * 26) this.fx.puff(0, c.x + s2 * ar, c.y + 0.15, c.z + c2 * ar, c.vx * 0.15, 0.5, c.vz * 0.15, 0.4, 0.9, soft > 0.3 ? [0.85, 0.75, 0.6] : [0.8, 0.8, 0.82], 0.22, 4);
    if (soft > 0.3 && Math.abs(u) > 6 && Math.random() < dt * 22) this.fx.puff(0, c.x + s2 * ar, c.y + 0.2, c.z + c2 * ar, c.vx * 0.2, 0.8, c.vz * 0.2, 0.5, 1.3, [0.86, 0.77, 0.62], 0.25, 4);
    if (U.uWet.value > 0.4 && Math.abs(u) > 11 && c.ground && Math.random() < dt * 24) this.fx.puff(1, c.x + s2 * ar, c.y + 0.1, c.z + c2 * ar, c.vx * 0.5, 0.9, c.vz * 0.5, 0.25, 0.5, [0.85, 0.9, 0.95], 0.13, 4, 1);
  }

  walls(c, s2, c2, dt) {
    for (const d of c.c) {
      const px = c.x + s2 * d, pz = c.z + c2 * d; if (!this.world.collide(px, pz, c.r, c.y + 0.25, HIT, 1.7)) continue;
      const dx = HIT.x - px, dz = HIT.z - pz, l = hypot(dx, dz); c.x += dx; c.z += dz; if (l < 1e-5) continue;
      const nx = HIT.nx, nz = HIT.nz, vx = c.vx + c2 * d * c.wy, vz = c.vz - s2 * d * c.wy, vn = vx * nx + vz * nz;
      if (vn < 0) { c.vx -= nx * vn * 1.16; c.vz -= nz * vn * 1.16; const t = Math.exp(-1.6 * dt * Math.min(12, -vn)); c.vx *= t; c.vz *= t; c.wy = clamp(c.wy + (c2 * nx - s2 * nz) * d * -vn * 0.085, -4, 4); if (vn < -2.2) this.crash(c, -vn, px - nx * c.r, pz - nz * c.r); }
    }
  }
  // Trees stop a car. Lamps, bins, benches and umbrellas do not, for long.
  hitPosts(c, s2, c2) {
    if (!this.posts) return; const R = c.s.L / 2 + 0.6, hl = c.s.L / 2, hw = c.s.W / 2;
    this.posts.near(c.x, c.z, R, (p) => {
      if (p.gone || Math.abs(p.y - c.y) > 2.5) return; const dx = p.x - c.x, dz = p.z - c.z, along = dx * s2 + dz * c2, side = -dx * c2 + dz * s2, r = p.hard || 0.12; if (Math.abs(along) > hl + r || Math.abs(side) > hw + r) return;
      const sp = c.speed; if (p.soft !== undefined && sp > p.soft) { p.gone = true; p.owner.dirty = true; c.vx *= p.keep || 0.93; c.vz *= p.keep || 0.93; this.crash(c, Math.min(6, sp * (p.soft > 4 ? 0.4 : 0.15)), p.x, p.z); this.onKnock && this.onKnock(p, c); return; }
      const ox = hl + r - Math.abs(along), oz = hw + r - Math.abs(side); let nx, nz, k; if (ox < oz) { k = ox; const q = -Math.sign(along); nx = s2 * q; nz = c2 * q; } else { k = oz; const q = -Math.sign(side); nx = -c2 * q; nz = s2 * q; }
      c.x += nx * k; c.z += nz * k; if (c.s.type === 'boat') { const q = Math.sign(side || 1); c.wy += q * 0.03; c.x += c2 * q * 0.02; c.z -= s2 * q * 0.02; } const vn = c.vx * nx + c.vz * nz; if (vn < 0) { c.vx -= nx * vn * 1.2; c.vz -= nz * vn * 1.2; c.wy += clamp((c2 * nx - s2 * nz) * along * -vn * 0.07 + side * vn * 0.04, -2, 2); if (vn < -2) this.crash(c, -vn, p.x, p.z); }
    });
  }

  crash(c, v, x, z) {
    if (v < 2) return; const k = Math.max(0, v - 4); if (!c.tough) c.health = Math.max(0, c.health - (k * k * 0.05 + k * 0.3) * (c.driver === 'me' ? 0.45 : 1) * (c.sturdy || 1)); if (v > 4) this.fx.sparks(x, c.y + 0.6, z, Math.min(16, v), c.vx, c.vz); if (v > 9) this.fx.smoke(x, c.y + 0.6, z, 1.4, 0.75);
    if (this.onCrash) this.onCrash(c, v, x, z);
  }

  // ---------------------------------------------------------------- between vehicles
  bump() {
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const a = L[i]; if (a.mode !== 'free' || a.s.type === 'heli') continue;
      for (let j = 0; j < L.length; j++) {
        const b = L[j]; if (a === b || (b.mode === 'free' && j < i)) continue; const R = (a.s.L + b.s.L) / 2; if (Math.abs(a.x - b.x) > R || Math.abs(a.z - b.z) > R || Math.abs(a.y - b.y) > 1.7) continue;
        const as = a.fx, ac = a.fz, bs = b.fx, bc = b.fz; let deep = 0, hx = 0, hz = 0, da = 0, db = 0, mx = 0, mz = 0;
        for (const p of a.c) for (const q of b.c) { const dx = a.x + as * p - b.x - bs * q, dz = a.z + ac * p - b.z - bc * q, r = a.r + b.r, d2 = dx * dx + dz * dz; if (d2 < r * r && d2 > 1e-6) { const d = Math.sqrt(d2), o = r - d; if (o > deep) { deep = o; hx = dx / d; hz = dz / d; da = p; db = q; mx = a.x + as * p - hx * a.r; mz = a.z + ac * p - hz * a.r; } } }
        if (!deep) continue;
        const ma = a.s.mass, mb = b.s.mass, ka = mb / (ma + mb), kb = 1 - ka; a.x += hx * deep * ka; a.z += hz * deep * ka; if (b.mode === 'free') { b.x -= hx * deep * kb; b.z -= hz * deep * kb; } else { a.x += hx * deep * kb; a.z += hz * deep * kb; }
        const avx = a.vx + ac * da * a.wy, avz = a.vz - as * da * a.wy, bvx = b.vx + bc * db * b.wy, bvz = b.vz - bs * db * b.wy, vn = (avx - bvx) * hx + (avz - bvz) * hz; if (vn >= 0) continue;
        if (b.mode !== 'free' && vn < -1.2) { b.mode = 'free'; b.still = 0; b.hitBy = a; if (b.rail) { b.shocked = 3 + Math.random() * 3; } }
        const J = -vn * 1.22; a.vx += hx * J * ka; a.vz += hz * J * ka; a.wy = clamp(a.wy + (ac * hx - as * hz) * da * J * ka * 0.10, -4, 4); if (b.mode === 'free') { b.vx -= hx * J * kb; b.vz -= hz * J * kb; b.wy = clamp(b.wy - (bc * hx - bs * hz) * db * J * kb * 0.10, -4, 4); }
        if (vn < -2) { this.crash(a, -vn * ka * 1.4, mx, mz); b.health = Math.max(0, b.health - Math.max(0, -vn * kb * 1.4 - 3) * 1.6); this.onBump && this.onBump(a, b, -vn); }
      }
    }
  }

  // ---------------------------------------------------------------- on water
  boat(c, dt) {
    const s = c.s, w = this.world, pulse = w.pulse, I = c.in, level = pulse.levelAt(c.x, c.z), sy = Math.sin(c.yaw), cy = Math.cos(c.yaw); let u = c.vx * sy + c.vz * cy, v = -c.vx * cy + c.vz * sy;
    const under = level - w.floorAt(c.x, c.z, level + 0.2), afloat = under > s.draft * 0.7; c.depth = under; const T = c.health <= 0 ? 0 : I.throttle; let a = T > 0 ? s.power * T * (1 - Math.pow(sat(u / s.top), 1.8)) : T < 0 ? (u > 0 ? 7 : 3.4) * T * (u < -6 ? 0 : 1) : 0;
    if (!afloat) { a *= 0.3; u *= Math.exp(-2.6 * dt); v *= Math.exp(-3 * dt); } a -= u * 0.16; u += a * dt; v *= Math.exp(-(1.25 + (s.id === 'airboat' ? -0.75 : 0)) * dt); const lift = sat(u / 11);
    c.steer = damp(c.steer, I.steer, 6, dt); const want = -c.steer * (0.28 + 1.05 * sat(Math.abs(u) / 8) - 0.35 * sat(u / 30)) * (Math.abs(T) > 0.1 || Math.abs(u) > 2 ? 1 : 0.35) * (u < -0.5 ? -1 : 1) * (s.id === 'jetski' ? 1.5 : 1); c.wy = damp(c.wy, want, 3.4, dt); c.yaw += c.wy * dt;
    c.vx = sy * u - cy * v; c.vz = cy * u + sy * v; pulse.currentAt(c.x, c.z, CUR, under); c.x += (c.vx + CUR.x) * dt; c.z += (c.vz + CUR.z) * dt; c.u = u; c.v = v;
    // shallow water, sea walls and banks
    const s2 = Math.sin(c.yaw), c2 = Math.cos(c.yaw), hl = s.L * 0.44, hw = s.W * 0.42; let nx = 0, nz = 0, hit = 0;
    for (const [f, q] of [[hl, 0], [hl * 0.5, hw], [hl * 0.5, -hw], [-hl * 0.6, hw], [-hl * 0.6, -hw], [-hl, 0]]) { const px = c.x + s2 * f - c2 * q, pz = c.z + c2 * f + s2 * q; if (pulse.levelAt(px, pz) - w.floorAt(px, pz, level + 0.2) < s.draft * 0.55) { nx += c.x - px; nz += c.z - pz; hit++; } }
    if (hit) { const l = hypot(nx, nz) || 1; nx /= l; nz /= l; const vn = c.vx * nx + c.vz * nz; c.x += nx * dt * 2.6; c.z += nz * dt * 2.6; if (vn < 0) { if (vn < -3.5) { this.crash(c, -vn * 0.8, c.x - nx * hl, c.z - nz * hl); this.fx.splash(c.x - nx * hl, level, c.z - nz * hl, 1.2); } c.vx -= nx * vn * 1.25; c.vz -= nz * vn * 1.25; } }
    c.y = level; this.walls(c, s2, c2, dt); this.hitPosts(c, s2, c2);
    const chop = 0.03 + U.uRain.value * 0.05 + sat(u / 20) * 0.05, t = this.time; c.y = level + 0.12 * lift + chop * Math.sin(t * 2.1 + c.x * 0.25) + 0.03 * Math.sin(t * 1.1 + c.z * 0.1); c.pitch = damp(c.pitch, -0.13 * sat(u / 7) * (1 - 0.65 * sat((u - 8) / 12)) + chop * 0.5 * Math.sin(t * 3.1 + c.z * 0.3), 5, dt); c.roll = damp(c.roll, clamp(c.wy * u * 0.02, -0.42, 0.42) * -1 + chop * 0.4 * Math.sin(t * 1.7), 5, dt);
    c.rpm = damp(c.rpm, c.driver ? 0.2 + 0.55 * Math.abs(T) + 0.25 * sat(Math.abs(u) / s.top) : 0, 4, dt); c.power = Math.abs(T); c.skid = 0; c.spin += dt * (4 + 40 * Math.abs(T)); c.ground = afloat;
    if (afloat && Math.abs(u) > 2.5) { this.water.wake(c.x - s2 * hl, c.z - c2 * hl, sat(Math.abs(u) / 9), s2, c2, Math.random() < dt * 34 ? Math.abs(u) : 0, s.W * 0.42); if (Math.random() < dt * 60 * sat(Math.abs(u) / 14)) { for (const q of [-1, 1]) this.fx.spray(c.x + s2 * hl * 0.15 - c2 * q * s.W * 0.5, level, c.z + c2 * hl * 0.15 + s2 * q * s.W * 0.5, -c2 * q * 2.6 + c.vx * 0.25, s2 * q * 2.6 + c.vz * 0.25, sat(u / 24) * 0.8); if (u > 6) this.fx.puff(1, c.x - s2 * s.L * 0.55, level + 0.1, c.z - c2 * s.L * 0.55, -s2 * 2, 1.4 + u * 0.06, -c2 * 2, 0.3, 0.7, [0.94, 0.97, 1], 0.4, 3, 6); } }
  }

  // ---------------------------------------------------------------- in the air
  heli(c, dt) {
    const w = this.world, I = c.in, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), floor = Math.max(w.floorAt(c.x, c.z, c.y + 0.6), w.pulse.levelAt(c.x, c.z) - 0.2), up = c.y - floor > 0.25, run = c.driver ? 1 : 0; c.rpm = damp(c.rpm, run, 0.8, dt); const fly = smooth(0.6, 0.95, c.rpm);
    const f = I.throttle * c.s.top * (up ? 1 : 0) * fly, side = (I.side || 0) * 16 * (up ? 1 : 0) * fly; c.vx = damp(c.vx, sy * f - cy * side, 0.75, dt); c.vz = damp(c.vz, cy * f + sy * side, 0.75, dt); c.wy = damp(c.wy, up ? -I.steer * 1.35 : 0, 3.5, dt); c.yaw += c.wy * dt;
    const lift = run ? I.lift * (I.lift > 0 ? 13 : 10) * fly : up ? -9 : 0; c.vy = damp(c.vy, lift - (fly < 0.9 && up ? 5 : 0), 2.2, dt); c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.y = Math.min(c.y, 330); c.u = c.vx * sy + c.vz * cy; c.steer = damp(c.steer, I.steer, 5, dt);
    if (c.y <= floor) { if (c.vy < -6) this.crash(c, -c.vy * 1.3, c.x, c.z); c.y = floor; c.vy = Math.max(0, c.vy); c.vx *= Math.exp(-4 * dt); c.vz *= Math.exp(-4 * dt); }
    if (up && w.collide(c.x, c.z, 2.9, c.y + 0.6, HIT)) { c.x = HIT.x; c.z = HIT.z; const vn = c.vx * HIT.nx + c.vz * HIT.nz; if (vn < 0) { c.vx -= HIT.nx * vn * 1.6; c.vz -= HIT.nz * vn * 1.6; if (vn < -3) this.crash(c, -vn * 0.8, c.x - HIT.nx * 3, c.z - HIT.nz * 3); } }
    c.pitch = damp(c.pitch, up ? clamp(I.throttle * 0.26 + c.u * 0.002, -0.3, 0.36) : 0, 2.4, dt); c.roll = damp(c.roll, up ? clamp(I.steer * 0.2 + sat(Math.abs(c.u) / 40) * I.steer * 0.25 + (I.side || 0) * 0.2, -0.45, 0.45) : 0, 2.4, dt); c.spin += dt * 34 * c.rpm; c.depth = 0; c.power = Math.abs(I.throttle) * 0.5 + Math.max(0, I.lift) * 0.5; c.ground = !up; c.alt = c.y - floor;
    const over = w.pulse.levelAt(c.x, c.z); if (c.y - over < 14 && over > w.floorAt(c.x, c.z, over) + 0.2 && c.rpm > 0.7) { this.water.wake(c.x, c.z, 0.35); if (Math.random() < dt * 40) { const a = Math.random() * 6.3; this.fx.puff(1, c.x + Math.cos(a) * 4, over + 0.1, c.z + Math.sin(a) * 4, Math.cos(a) * 7, 0.6, Math.sin(a) * 7, 0.5, 0.8, [0.9, 0.95, 1], 0.2, 3); } }
  }

  // ---------------------------------------------------------------- drawing
  // sees(x, z): whether the camera could see something there
  draw(cam, night, sees) {
    const all = [...Object.values(this.fleets), ...Object.values(this.far), this.wheels, this.hubs, this.rotors, this.props]; for (const f of all) f.begin(); this.contact.begin(); const v = this.view, blink = Math.floor(this.time * 4.4) % 2; let sirens = 0; for (const c of this.list) if (c.siren && Math.abs(c.x - cam.x) + Math.abs(c.z - cam.z) < 90) sirens++; const dim = 1 / Math.max(1, sirens * 0.6);
    for (const c of this.list) {
      const d = hypot(c.x - cam.x, c.z - cam.z); c.dist = d; if (d > 900 && c.s.type === 'car') continue; const s = c.s;
      const seen = !sees || sees(c.x, c.z), on = c.driver && !c.drowned ? (night > 0.2 || U.uRain.value > 0.25 ? 1 : 0.05) : 0; if (seen) { M.compose(P.set(c.x, c.y - c.squat, c.z), Q.setFromEuler(E.set(c.pitch, c.yaw, c.roll)), ONE); ((d > FAR && this.far[c.id]) || this.fleets[c.id]).add(M, c.paint, c.brake && c.driver ? 1 : 0, on, c.siren ? 1 : 0, c.dirt); }
      if (seen && s.type === 'car' && d < 85 && c.depth < 0.05) this.contact.under(M, s.W * 0.62, s.L * 0.56, 0.72 * (1 - smooth(55, 85, d)));
      if (seen && s.type === 'car' && d < 130) for (const [ax, front] of [[s.axles[0], 1], [s.axles[1], 0]]) for (const q of [-1, 1]) { N.makeRotationX(c.spin); if (front) N.premultiply(R.makeRotationY(-c.steer)); N.multiply(R.makeScale(s.tread, s.r, s.r)); N.setPosition(q * (s.W / 2 - s.tread * 0.5 - 0.015), s.r + c.squat, ax); (d < 38 ? this.wheels : this.hubs).add(N.premultiply(M), WHITE); }
      if (seen && s.type === 'heli') { N.makeRotationY(c.spin); N.setPosition(0, 3.2, 0); this.rotors.add(N.premultiply(M), WHITE); N.makeRotationX(c.spin * 1.7).multiply(R.makeRotationZ(Math.PI / 2)).multiply(R.makeScale(0.2, 1, 0.2)); N.setPosition(0.16, 2.35, -5.45); this.rotors.add(N.premultiply(M), WHITE); }
      if (seen && s.id === 'airboat') { N.makeRotationZ(c.spin); N.setPosition(0, 1.75, -2.3); this.props.add(N.premultiply(M), WHITE); }
      if (night > 0.05 && d < 210 && on > 0.5 && s.type !== 'heli') { const fx = c.fx, fz = c.fz, h = c.siren ? dim : 1; v.light(c.x + fx * s.L * 0.45, c.z + fz * s.L * 0.45, 7.5, 15, fx, fz, 1, 0.95 * h, 0.86 * h, 0.68 * h); v.light(c.x - fx * s.L * 0.6, c.z - fz * s.L * 0.6, 3, 3, 1, 0, 0, 0.32 + c.brake * 0.5, 0.012, 0.008); }
      if (c.siren && d < 210 && night > 0.05) v.light(c.x, c.z, 13, 13, 1, 0, 0, (blink ? 1.3 : 0.05) * dim, 0.05 * dim, (blink ? 0.08 : 1.7) * dim);
    }
    for (const f of all) f.end();
  }
}
const R = new THREE.Matrix4(), WHITE = [1, 1, 1];

// Steer a free vehicle towards a point. Used by the police, by rivals and by drivers who have
// been knocked out of their lane. Returns the distance left.
export function driveTo(c, tx, tz, want, dt, cars = null) {
  const d = hypot(tx - c.x, tz - c.z), I = c.in, u = c.u || 0; let off = turn(c.yaw, Math.atan2(tx - c.x, tz - c.z)); I.hand = false;
  c.stuck = (c.stuck || 0) + (Math.abs(u) < 1 && want > 2 ? dt : -dt * 2); if (c.stuck < 0) c.stuck = 0;
  if (c.stuck > 1.1) { c.stuck = 0; c.back = 1.2 + Math.random() * 0.5; c.veer = (Math.random() < 0.5 ? -1 : 1) * 0.6; }
  if (c.back > 0) { c.back -= dt; I.throttle = -0.9; I.steer = clamp(off * 1.5 + c.veer, -1, 1); c.dodge = 0; return d; }
  if (Math.abs(off) > 2.1 && d < 26 && u < 7 && c.s.type === 'car') { I.throttle = -0.7; I.steer = clamp(off, -1, 1); return d; }
  // look ahead for trunks, walls and other cars, and lean away from them
  if (cars) { if ((c.scan = (c.scan || 0) - dt) < 0) { c.scan = 0.12; c.dodge = feel(c, cars, Math.min(d, 7 + Math.abs(u) * 0.75)); } off += c.dodge || 0; if (c.dodge) want = Math.min(want, 17); }
  I.steer = clamp(-off * 2.1, -1, 1); const slow = want * clamp(1.25 - Math.abs(off) * 0.85, 0.28, 1);
  I.throttle = clamp((slow - u) * 0.3, -1, 1); if (Math.abs(off) > 0.9 && u > 13) I.hand = true;
  return d;
}
function feel(c, cars, far) {
  const s = Math.sin(c.yaw), k = Math.cos(c.yaw), hw = c.s.W / 2 + 0.55, hl = c.s.L / 2, w = cars.world; let best = far + hl, side = 0;
  const test = (x, z, r) => { const dx = x - c.x, dz = z - c.z, al = dx * s + dz * k, si = -dx * k + dz * s; if (al < hl * 0.6 || al > best + r || Math.abs(si) > hw + r) return; best = al; side = si || 0.01; };
  if (cars.posts) cars.posts.near(c.x + s * far * 0.6, c.z + k * far * 0.6, far * 0.6 + 4, (p) => { if (!p.gone && !p.soft && Math.abs(p.y - c.y) < 2.5) test(p.x, p.z, p.hard); });
  for (const o of cars.list) if (o !== c && o.driver !== 'me' && Math.abs(o.x - c.x) + Math.abs(o.z - c.z) < 60 && Math.abs(o.y - c.y) < 2 && o.speed < Math.max(3, c.speed * 0.7)) test(o.x, o.z, o.s.W * 0.7);
  if (side) return Math.sign(side) * lerp(0.62, 0.16, sat((best - hl) / far));
  // walls: feel with three whiskers
  const y = c.y + 0.7, ray = (a) => w.sight(c.x, y, c.z, c.x + Math.sin(c.yaw + a) * (far + hl), y, c.z + Math.cos(c.yaw + a) * (far + hl)); if (ray(0) > 0.99) return 0; const l = ray(0.45), r = ray(-0.45); return l > r ? 0.6 : -0.6;
}
