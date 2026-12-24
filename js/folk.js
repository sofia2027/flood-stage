// The people of the city who are not the player: walking the pavements, lying on the beach,
// dancing outside the bars at night, running from trouble, and getting up again after a fall.

import { Figure, look } from './people.js';
import { U } from './glsl.js';
import { WATER, SAND } from './world.js';
import { carried } from './danger.js';
import { clamp, damp, sat, smooth, hypot, hash, turn, pick, TAU } from './util.js';

const H = {}, CUR = { x: 0, z: 0 };
export const BARKS = {
  bump: ['Hey, watch it.', 'Easy!', 'You good?', 'Excuse you.', 'Personal space, friend.'],
  near: ['Slow down!', 'Are you crazy?!', 'This is a sidewalk!', 'Learn to drive!'],
  hit: ['My back…', 'I have a lawyer!', 'Somebody call the cops!', 'Ay, qué dolor…'],
  steal: ['That’s my car!', 'Come back here!', 'I just washed that!', 'Thief!'],
  flood: ['The river’s in my kitchen.', 'Never seen it this high.', 'Get to high ground!', 'It’s salt water AND river water. Great.'],
  rain: ['It said ten percent.', 'Every day at four, like clockwork.', 'There goes my hair.'],
  heat: ['Ninety-one and it’s not even July.', 'It’s the humidity.', 'I need a cafecito.'],
  night: ['Which way to the music?', 'One more song.', 'You coming inside?'],
  punch: ['What is wrong with you?', 'Okay, okay!', 'I’m calling somebody!'],
};

export class Folk {
  constructor(world, q) { this.world = world; this.list = []; this.most = Math.round(92 * q); this.tick = 0; this.serial = 1; this.say = null; this.onHit = null; this.beds = []; this.bars = world.places.filter((p) => p.kind === 'nightclub' || p.kind === 'bar'); this.quiet = 1; }

  add(x, y, z, o = {}) {
    const n = this.serial++, a = { f: new Figure(o.look || look(n * 13 + 5, o.kind || 'street')), n, x, y, z, yaw: o.yaw || 0, v: 0, vx: 0, vy: 0, vz: 0, mode: 'stand', t: 0, jams: 0, pace: 1.05 + Math.random() * 0.55, mood: 0, ...o }; a.f.yaw = a.yaw; this.list.push(a); return a;
  }
  remove(a) { const i = this.list.indexOf(a); if (i >= 0) this.list.splice(i, 1); a.gone = true; }
  near(x, z, r, ok) { let b = null, bd = r; for (const a of this.list) { const d = hypot(a.x - x, a.z - z); if (d < bd && (!ok || ok(a))) { bd = d; b = a; } } return b; }

  bark(a, kind, chance = 1) { if (Math.random() < chance && this.say && (!a.quiet || a.quiet < this.time)) { a.quiet = this.time + 6; this.say(a, pick(BARKS[kind]), 3.2); } }
  scare(x, z, r, from) { for (const a of this.list) if (!a.keep && a.mode !== 'down' && a.mode !== 'rise' && hypot(a.x - x, a.z - z) < r) { a.mode = 'flee'; a.from = from || { x, z }; a.t = 5 + Math.random() * 5; } }

  // Someone is knocked over by a car or a shove. Everyone gets up again.
  knock(a, vx, vz, by) { if (a.mode === 'down') return; a.mode = 'down'; a.vx = vx; a.vz = vz; a.vy = Math.min(4.2, 1 + hypot(vx, vz) * 0.24); a.t = 3.2 + Math.random() * 3; a.front = Math.sin(a.yaw) * vx + Math.cos(a.yaw) * vz < 0; if (this.onHit) this.onHit(a, by); this.bark(a, 'hit', 0.6); }

  // ---------------------------------------------------------------- each frame
  update(dt, time, hour, me, cam, cars, look2) {
    this.time = time; const w = this.world; this.tick -= dt;
    if (this.tick <= 0) { this.tick = 0.16; this.fill(hour, me, cam, look2); }
    for (const a of this.list) {
      const d = hypot(a.x - me.x, a.z - me.z); a.dist = d; if (a.frozen) { a.f.x = a.x; a.f.y = a.y; a.f.z = a.z; a.f.yaw = a.yaw; if (d < 160) a.f.animate(dt); continue; }
      if (!this.carry(a, a.deep, dt)) this.act(a, dt, time, me, cars); const level = w.pulse.levelAt(a.x, a.z), deep = level - a.y; a.deep = deep; const f = a.f;
      if (a.swept) f.set(deep > 0.5 ? 'swim' : 'trip'); else if (a.mode === 'down') f.set(a.front ? 'fall' : 'trip'); else if (a.mode === 'rise') f.set('rise'); else if (deep > 1.15 && !a.pose) { f.set(a.v > 0.5 ? 'swim' : 'tread'); } else f.set(a.pose || 'move');
      f.x = a.x; f.y = f.pose === 'swim' || f.pose === 'tread' ? level : a.y; f.z = a.z; f.yaw = a.yaw; f.speed = a.v; if (d < 170) f.animate(d > 60 ? dt : dt);
    }
    // cars and people do not mix
    for (const c of cars.list) {
      if (c.dist > 140 || c.speed < 2 || c.s.type === 'heli') continue; const sx = c.fx, sz = c.fz, hl = c.s.L / 2 + 0.25, hw = c.s.W / 2 + 0.22;
      for (const a of this.list) { if (a.frozen || Math.abs(a.y - c.y) > 1.6) continue; const dx = a.x - c.x, dz = a.z - c.z; if (dx * dx + dz * dz > 400) continue; const al = dx * sx + dz * sz, si = -dx * sz + dz * sx;
        if (Math.abs(al) < hl && Math.abs(si) < hw) { if (a.mode !== 'down') { this.knock(a, c.vx * 0.62 - sz * Math.sign(si) * 1.5, c.vz * 0.62 + sx * Math.sign(si) * 1.5, c); if (c.mode === 'free') { c.vx *= 0.96; c.vz *= 0.96; } } }
        else if (c.driver === 'me' && c.speed > 7 && al > 0 && al < 6 + c.speed * 0.9 && Math.abs(si) < 2.6 && a.mode !== 'down' && a.mode !== 'rise' && a.mode !== 'dodge' && !a.keep) { a.mode = 'dodge'; a.t = 0.9; a.from = { x: c.x, z: c.z }; a.yaw = Math.atan2(-sz * Math.sign(si || 1), sx * Math.sign(si || 1)); this.bark(a, 'near', 0.35); } }
    }
  }

  // What the current does to them. True while the water has them; then they get up again further down.
  carry(a, deep, dt) {
    if (!a.swept && (!(deep > 0.2) || a.fixed || a.pose || a.friend || a.mode === 'down' || a.mode === 'rise')) { a.lose = 0; return false; }
    const w = this.world; w.pulse.currentAt(a.x, a.z, CUR, deep); if (!a.swept && deep > 1.15) { a.x += CUR.x * dt; a.z += CUR.z * dt; return false; }      // swimming
    const had = a.swept; if (!carried(a, deep, hypot(CUR.x, CUR.z), dt)) { if (had) { a.mode = 'rise'; a.t = 0.9; a.vx = a.vz = a.vy = 0; } return false; }
    a.vx = damp(a.vx, CUR.x, 3, dt); a.vz = damp(a.vz, CUR.z, 3, dt); a.x += a.vx * dt; a.z += a.vz * dt; if (w.collide(a.x, a.z, 0.35, a.y, H)) { a.x = H.x; a.z = H.z; }
    a.y = damp(a.y, w.floorAt(a.x, a.z, a.y + 0.8), 8, dt); a.yaw += turn(a.yaw, Math.atan2(a.vx, a.vz)) * (1 - Math.exp(-2 * dt)); a.v = 0.6; return true;
  }

  act(a, dt, time, me, cars) {
    const w = this.world; a.t -= dt; let want = 0, head = a.yaw;
    switch (a.mode) {
      case 'walk': {
        const e = a.e, p = e.pts, n = p.length / 2; a.s += a.pace * dt * (a.wait > 0 ? 0 : 1); if (a.s >= e.len) { const N = w.walkNodes[a.dir > 0 ? e.b : e.a], from = e; let o = null; for (let i = 0; i < 4 && !o; i++) { const q = pick(N.out); if (q.e !== from || N.out.length === 1) o = q; } o = o || N.out[0]; a.e = o.e; a.dir = o.dir; a.s = 0; a.checked = false; return; }
        let s = a.dir > 0 ? a.s : e.len - a.s, i = 0, acc = 0, l = 0; for (; i < n - 1; i++) { l = hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]); if (acc + l >= s || i === n - 2) break; acc += l; }
        const t = clamp((s - acc) / (l || 1), 0, 1), ux = (p[i * 2 + 2] - p[i * 2]) / (l || 1) * a.dir, uz = (p[i * 2 + 3] - p[i * 2 + 1]) / (l || 1) * a.dir, off = e.cross ? 0.3 * a.side : 0.75 * a.side, tx = p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * t - uz * off, tz = p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * t + ux * off;
        if (e.cross && !a.checked) { let clear = true; for (const c of cars.list) if (c.speed > 1.5 && c.dist < 160) { const dx = a.x - c.x, dz = a.z - c.z, al = dx * c.fx + dz * c.fz; if (al > 0 && al < 6 + c.speed * 2.6 && Math.abs(-dx * c.fz + dz * c.fx) < 9) { clear = false; break; } } if (clear || a.wait > 9) { a.checked = true; a.wait = 0; } else a.wait = (a.wait || 0) + dt; }
        const dx = tx - a.x, dz = tz - a.z, d = hypot(dx, dz); if (d > 8) { a.x = tx; a.z = tz; } if (a.wait > 0) { want = 0; } else { want = Math.min(a.pace * 1.5, d * 2.5); head = d > 0.12 ? Math.atan2(dx, dz) : Math.atan2(ux, uz); } if (e.cross) want *= 1.15;
        if (w.pulse.levelAt(a.x, a.z) - a.y > 0.45 && a.t < 0) { a.t = 6; this.bark(a, 'flood', 0.4); } break;
      }
      case 'flee': case 'dodge': { const dx = a.x - a.from.x, dz = a.z - a.from.z; if (a.mode === 'flee') head = Math.atan2(dx, dz) + Math.sin(time * 0.7 + a.n) * 0.4; want = a.mode === 'dodge' ? 4.6 : 4.4 + a.pace * 0.6; if (a.t <= 0) { a.mode = a.home || 'lost'; a.pose = a.homePose; } else a.pose = null; break; }
      case 'lost': { const e = this.pavement(a.x, a.z, 40); if (e) { const p = e.e.pts; let bd = 1e9, bs = 0, acc = 0; for (let i = 0; i < p.length / 2 - 1; i++) { const l = hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]) || 1e-3, t = clamp(((a.x - p[i * 2]) * (p[i * 2 + 2] - p[i * 2]) + (a.z - p[i * 2 + 1]) * (p[i * 2 + 3] - p[i * 2 + 1])) / (l * l), 0, 1), d = hypot(a.x - p[i * 2] - (p[i * 2 + 2] - p[i * 2]) * t, a.z - p[i * 2 + 1] - (p[i * 2 + 3] - p[i * 2 + 1]) * t); if (d < bd) { bd = d; bs = acc + l * t; } acc += l; } if (bd < 7.5) { a.mode = 'walk'; a.e = e.e; a.dir = Math.random() < 0.5 ? 1 : -1; a.s = a.dir > 0 ? bs : e.e.len - bs; a.side = a.side || (Math.random() < 0.5 ? 1 : -1); } else { head = Math.atan2(e.x - a.x, e.z - a.z); want = a.pace; } } else { want = a.pace * 0.7; if (a.t < 0) { a.t = 4; a.yaw += (Math.random() - 0.5) * 2; } } break; }
      case 'down': { a.vy -= 13 * dt; a.y += a.vy * dt; const g = w.floorAt(a.x, a.z, a.y + 0.8); if (a.y <= g) { a.y = g; a.vy = 0; const k = Math.exp(-4.2 * dt); a.vx *= k; a.vz *= k; } a.x += a.vx * dt; a.z += a.vz * dt; if (w.collide(a.x, a.z, 0.35, a.y, H)) { a.x = H.x; a.z = H.z; a.vx *= 0.3; a.vz *= 0.3; } a.v = 0; if (a.t <= 0) { a.mode = 'rise'; a.t = 0.9; } return; }
      case 'rise': a.v = 0; if (a.t <= 0) { a.mode = a.after || 'flee'; a.t = 5; a.from = a.from || { x: me.x, z: me.z }; } return;
      case 'talk': case 'listen': { head = Math.atan2(me.x - a.x, me.z - a.z); a.pose = a.mode === 'talk' ? 'talk' : null; break; }
      case 'follow': { const d = hypot(me.x - a.x, me.z - a.z); head = Math.atan2(me.x - a.x, me.z - a.z); want = d > 2.6 ? Math.min(6.4, (d - 2) * 1.6) : 0; break; }
      case 'goto': { const dx = a.to.x - a.x, dz = a.to.z - a.z, d = hypot(dx, dz); head = Math.atan2(dx, dz); want = d > 0.5 ? a.run || a.pace : 0; if (d <= 0.6 && a.done) { const f = a.done; a.done = null; f(a); } break; }
      case 'fight': { const d = hypot(me.x - a.x, me.z - a.z); head = Math.atan2(me.x - a.x, me.z - a.z); want = d > 1.1 ? 4.8 : 0; a.cool = (a.cool || 0) - dt; if (a.pose === 'punch' && a.f.since > 0.36) a.pose = null; if (d < 1.4 && a.cool <= 0 && !me.car) { a.cool = 1.3; a.pose = 'punch'; a.f.pose = ''; if (me.hurt) me.hurt(7, a); } if (a.t <= 0 || d > 40) a.mode = 'lost'; break; }
      default: if (a.face) head = Math.atan2(a.face.x - a.x, a.face.z - a.z);
    }
    if (a.slipT > 0) { a.slipT -= dt; head += a.slip; }
    a.v = damp(a.v, want, 7, dt); if (a.deep > 0.35) a.v = Math.min(a.v, 1.6); a.yaw += turn(a.yaw, head) * (1 - Math.exp(-9 * dt)); a.f.look = 0;
    if (a.v > 0.03) { a.x += Math.sin(a.yaw) * a.v * dt; a.z += Math.cos(a.yaw) * a.v * dt; if (a.dist < 90 && a.mode !== 'walk' && w.collide(a.x, a.z, 0.32, a.y, H)) { a.x = H.x; a.z = H.z; if (want > 1 && !(a.slipT > 0) && (a.jam = (a.jam || 0) + dt) > 0.3) { a.jam = 0; a.way = a.jams++ % 3 === 2 ? -(a.way || 1) : a.way || (Math.random() < 0.5 ? 1 : -1); a.slip = a.way * 1.35; a.slipT = 0.9; } } }
    // step aside for the player
    if (a.dist < 0.75 && !me.car && Math.abs(me.y - a.y) < 1.2) { const dx = (a.x - me.x) / (a.dist || 1), dz = (a.z - me.z) / (a.dist || 1), k = 0.75 - a.dist; a.x += dx * k; a.z += dz * k; if (me.speed > 3.5) { a.f.look = 0.6; this.bark(a, 'bump', 0.5); } }
    if (a.dist < 5 && a.mode === 'walk' && !me.car) a.f.look = clamp(turn(a.yaw, Math.atan2(me.x - a.x, me.z - a.z)), -0.9, 0.9) * smooth(5, 2.5, a.dist);
    if (!a.fixed && (a.dist < 90 || (a.skip = (a.skip || 0) + 1) % 6 === 0)) { const g = w.floorAt(a.x, a.z, a.y + 0.5); if (g > a.y - 0.6) { a.y = damp(a.y, g, 16, dt); a.vy = 0; } else { a.vy -= 12 * dt; a.y = Math.max(g, a.y + a.vy * dt); } if (a.y < w.pulse.levelAt(a.x, a.z) - 2.6) a.y = w.pulse.levelAt(a.x, a.z) - 2.6; }
  }

  // ---------------------------------------------------------------- keeping the pavements busy
  pavement(x, z, r) { let best = null, bd = r; this.world.walkGrid.near(x, z, r, (e) => { const p = e.pts; for (let i = 0; i < p.length - 2; i += 2) { const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], t = clamp(((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz || 1e-6), 0, 1), px = p[i] + dx * t, pz = p[i + 1] + dz * t, d = hypot(px - x, pz - z); if (d < bd) { bd = d; best = { e, x: px, z: pz }; } } }); return best; }
  fill(hour, me, cam, L) {
    const w = this.world, night = U.uNight.value, rain = U.uRain.value; let street = 0, beach = 0, club = 0;
    for (let i = this.list.length - 1; i >= 0; i--) { const a = this.list[i]; if (a.keep) continue; const d = hypot(a.x - me.x, a.z - me.z), far = a.kind === 'beach' ? 190 : 150; if (d > far || (a.deep > 0.9 && a.kind !== 'beach' && d > 45)) { this.remove(a); continue; } if (a.kind === 'beach') beach++; else if (a.kind === 'club') club++; else street++; }
    const busy = this.quiet * (hour < 6 ? 0.22 : hour < 8.5 ? 0.55 : hour > 22.5 ? 0.6 : 1) * (1 - 0.55 * rain) * (me.speed > 22 ? 0.5 : 1), seen = (x, z) => { const dx = x - cam.x, dz = z - cam.z, d = hypot(dx, dz) || 1; return (dx * L.x + dz * L.z) / d > 0.5 ? d : 999; };
    const town = 0.35 + 0.65 * sat(w.urban.at(me.x, me.z) * 2.2 + (me.x > 2300 ? 0.45 : 0)), most = this.most * busy * town;
    for (let q = 0; q < 3 && street < most; q++) {
      const a = Math.random() * TAU, d = 22 + Math.random() * 100, g = this.pavement(me.x + Math.sin(a) * d, me.z + Math.cos(a) * d, 26); if (!g || g.e.cross || g.e.len < 6) continue; const s = seen(g.x, g.z); if (s < 75 && !me.fresh && w.sight(cam.x, cam.y, cam.z, g.x, w.heightAt(g.x, g.z) + 1.2, g.z) > 0.98) continue; const y = w.floorAt(g.x, g.z, w.heightAt(g.x, g.z) + 2.4); if (w.pulse.levelAt(g.x, g.z) - y > 0.3 || w.classAt(g.x, g.z) === WATER && y < w.heightAt(g.x, g.z) - 1) continue;
      const p = this.add(g.x, y, g.z, { kind: 'street', look: look(this.serial * 13 + 5, Math.random() < 0.3 * w.urban.at(g.x, g.z) * 2 && hour > 7 && hour < 19 ? 'office' : 'street'), mode: 'lost', yaw: Math.random() * TAU, side: Math.random() < 0.5 ? 1 : -1 }); if (Math.random() < 0.12) { p.mode = 'stand'; p.home = 'stand'; p.pose = p.homePose = Math.random() < 0.5 ? 'phone' : 'talk'; p.x += Math.random(); if (p.pose === 'talk') { const o = this.add(p.x + 1.05, y, p.z + 0.3, { kind: 'street', mode: 'stand', home: 'stand', face: p }); p.face = o; } } street++;
    }
    // the beach fills while the sun is up
    if (me.x > 3300) {
      const day = smooth(7.5, 10.5, hour) * (1 - smooth(17.8, 19.8, hour)) * (1 - rain); for (let q = 0; q < 6 && beach < this.most * 0.5 * day; q++) {
        const b = pick(this.beds); if (!b) break; const d = hypot(b.x - me.x, b.z - me.z); if (d > 170 || (d < 60 && !me.fresh && seen(b.x, b.z) < 90) || b.used && !b.used.gone) continue; b.used = this.add(b.x - 0.55, b.y + 0.36, b.z, { kind: 'beach', mode: 'stand', home: 'stand', pose: 'lie', homePose: 'lie', yaw: Math.PI / 2, fixed: true }); beach++;
      }
      if (beach < this.most * 0.7 * day && Math.random() < 0.6) { const z = me.z + (Math.random() - 0.5) * 240; let x = 4700; while (x > 3300 && w.classAt(x, z) !== SAND) x -= 4; const inSea = Math.random() < 0.4; x += inSea ? 9 + Math.random() * 14 : -3 - Math.random() * 26; if (w.classAt(x - (inSea ? 34 : 0), z) === SAND && seen(x, z) > 70) { const p = this.add(x, w.floorAt(x, z, 3), z, { kind: 'beach', look: look(this.serial * 13 + 5, 'beach'), mode: 'stand', home: 'stand', yaw: Math.random() * TAU }); p.homePose = p.pose = inSea ? null : pick([null, 'talk', 'phone', 'dance']); beach++; } }
    }
    // and the bars at night
    if (night > 0.5 && club < 26) { const b = pick(this.bars), d = hypot(b.x - me.x, b.z - me.z); if (d < 130) { const g = this.pavement(b.x, b.z, 45); if (g) { const x = g.x + (Math.random() - 0.5) * 7, z = g.z + (Math.random() - 0.5) * 7; if (!w.collide(x, z, 0.4, w.heightAt(x, z), H) && w.kerb(x, z) > 0.4 && (d > 50 || me.fresh)) { this.add(x, w.floorAt(x, z, w.heightAt(x, z) + 1), z, { kind: 'club', mode: 'stand', home: 'stand', pose: pick(['dance', 'dance', 'talk', 'phone']), homePose: 'dance', yaw: Math.random() * TAU }); } } } }
    me.fresh = false;
  }
}
export { hash };
