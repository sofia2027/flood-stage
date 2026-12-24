// The story: six missions over five days in October 2025, and the jobs that come after.
// A mission is an ordinary async function that waits for things to happen in the world.

import { Figure, look } from './people.js';
import { WATER } from './world.js';
import { VEHICLES } from './garage.js';
import { clamp, sat, hypot, turn, pick, damp, dayOf, dateText, times } from './util.js';

const GOLD = [1, 0.82, 0.29], CYAN = [0.34, 0.78, 0.94], CORAL = [1, 0.35, 0.43], O = {};
const rgb = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export const CAST = {
  Nesta: { slim: 1, skin: rgb('a86f48'), hair: rgb('c9c6c0'), hairKind: 2, top: rgb('2f6f73'), topKind: 0, legs: rgb('3a3f4a'), legKind: 0, shoes: rgb('8a5a2b'), extra: 0, tall: 0.95, wide: 1.06 },
  Teo: { slim: 0, skin: rgb('6b4128'), hair: rgb('15100e'), hairKind: 1, top: rgb('e8e4d6'), topKind: 1, legs: rgb('4a5a6a'), legKind: 0, shoes: rgb('2a2a2a'), extra: 2, tall: 1.06, wide: 0.92 },
  Rafa: { slim: 0, skin: rgb('c58f66'), hair: rgb('201612'), hairKind: 1, top: rgb('7a4fd0'), topKind: 0, legs: rgb('f0ece2'), legKind: 1, shoes: rgb('ffffff'), extra: 1, tall: 1.0, wide: 1.1 },
};

// How to move: with keys, on a touch screen, and how many metres you have to get before the help goes away.
const HOW = {
  foot: ['W A S D or the arrow keys to walk, Shift to run, the mouse to look around', 'Slide on the left of the screen to walk, on the right to look around', 3],
  car: ['W and S drive, A and D steer, Space slides the back', 'Go, Stop and Slide are on the right. The left side of the screen steers', 30],
  boat: ['W drives the boat, A and D steer, S slows it down', 'Go and Stop are on the right. The left side of the screen steers', 15],
  heli: ['Space climbs, Shift comes down, W flies forward', 'Up climbs, Down descends. The left side of the screen steers', 30],
};
// the way a boat has to point to follow a route: at the first part of it that is 20 m off
export const ahead = (way, x, z, yaw) => { const p = (way || []).find((q) => hypot(q.x - x, q.z - z) >= 20); return p ? Math.atan2(p.x - x, p.z - z) : yaw; };

export class Story {
  constructor(G) {
    this.G = G; this.done = G.chapter || 0; this.run = null; this.told = {}; this.cast = {}; this.black = 0; this.blackTo = 0; const w = this.w = G.world;
    // every place is looked up in the real map, so nobody ever starts inside a wall
    this.yard = this.land(-2962, 252, 40, 3.2); this.dock = this.water(this.yard.x, this.yard.z, 60, 4); this.beach = this.kerbside(4190, -120); this.lummus = this.land(-2925, 118, 60, 7); w;
    G.police.onNab = () => this.nabbed(); G.me.on.out = () => this.washed(); G.police.onStars = (n, up) => { if (up && G.audio) G.audio.hit(1800, 2, 0.12, 0.3); };
  }

  // ---------------------------------------------------------------- finding room
  land(x, z, R = 50, need = 4, road = 2.6) { const w = this.w; let best = null, bd = 1e9; for (let r = 0; r <= R && !best; r += 2.5) for (let i = 0, n = Math.max(1, Math.round(r * 2)); i < n; i++) { const a = x + Math.sin(i / n * 6.283) * r, b = z + Math.cos(i / n * 6.283) * r, c = w.classAt(a, b); if (c === WATER || c === 6 || c === 8 || w.kerb(a, b) < road) continue; if (w.collide(a, b, need, w.heightAt(a, b) + 0.5, O)) continue; if (this.G.props.posts.near && this.post(a, b, need * 0.6)) continue; let dry = true; for (let k = 0; k < 6 && dry; k++) if (w.classAt(a + Math.sin(k * 1.05) * need, b + Math.cos(k * 1.05) * need) === WATER) dry = false; if (!dry) continue; if (r < bd) { bd = r; best = { x: a, z: b, y: w.floorAt(a, b, w.heightAt(a, b) + 1) }; } } return best || { x, z, y: w.floorAt(x, z, w.heightAt(x, z) + 1) }; }
  post(x, z, r) { let hit = false; this.G.props.posts.near(x, z, r + 1, (p) => { if (!p.gone && hypot(p.x - x, p.z - z) < r) hit = true; }); return hit; }
  water(x, z, R = 150, need = 5) { const w = this.w, l = w.pulse.now ? Math.min(-0.45, w.pulse.now.sea) : -0.45; for (let r = 0; r <= R; r += 2.5) for (let i = 0, n = Math.max(1, Math.round(r * 2)); i < n; i++) { const a = x + Math.sin(i / n * 6.283) * r, b = z + Math.cos(i / n * 6.283) * r; let ok = true; for (let k = 0; k < 9 && ok; k++) { const p = a + (k ? Math.sin(k * 0.785) * need : 0), q = b + (k ? Math.cos(k * 0.785) * need : 0); if (l - w.floorAt(p, q, 1) < 0.9) ok = false; } if (ok) return { x: a, z: b, y: l }; } return null; }
  // A parking place on the right of the nearest street: beside it where there is room, so traffic can pass, else in the lane.
  // It looks a little up and down the street for one, and `ok` can refuse a place.
  kerbside(x, z, R = 700, wide = true, ok = null) {
    const w = this.w; if (!w.net) w.connect(); const is = (e) => e.main && e.cls >= 3 && e.cls < (wide ? 7 : 8) && !e.raised, g = w.nearestRoad(x, z, R, is); if (!g) return null;
    const spot = (q, o) => { const a = q.x - q.hz * o, b = q.z + q.hx * o; return { x: a, z: b, y: w.floorAt(a, b, q.y + 0.5), yaw: Math.atan2(q.hx, q.hz) }; };
    const free = (p, q) => { const c = w.classAt(p.x, p.z); if (c === WATER || c === 6 || c === 8 || Math.abs(p.y - q.y) > 0.7 || w.collide(p.x, p.z, 1.3, p.y, O)) return false; for (const k of [-1, 1]) if (w.kerb(p.x + q.hx * 2.6 * k, p.z + q.hz * 2.6 * k) < 0) return false; for (const k of [-1.6, 0, 1.6, 3.4, 5.2, 7]) if (this.post(p.x + q.hx * k, p.z + q.hz * k, 1.2)) return false; return true; };
    for (let i = 0; i < 17; i++) { const d = Math.ceil(i / 2) * (i % 2 ? 3 : -3); const q = d ? w.nearestRoad(g.x + g.hx * d, g.z + g.hz * d, 12, is) : g; if (!q) continue; const p = spot(q, q.e.w / 2 + 1.02); if (free(p, q) && (!ok || ok(p))) return p; }
    const p = spot(g, g.e.w / 2 - 1.3); return ok && !ok(p) ? null : p;
  }
  // Whatever traffic has left here makes way for a car the story needs.
  room(p, id) { const G = this.G, L = VEHICLES[id].L; for (const o of [...G.cars.list]) if (!o.keep && o !== G.me.car && Math.abs(o.y - p.y) < 3 && hypot(o.x - p.x, o.z - p.z) < (o.s.L + L) / 2 - 0.3) G.cars.remove(o); }

  // ---------------------------------------------------------------- the clock and the light
  at(month, day, hour, rate = 1) { this.when(dayOf(2025, month, day) * 24 + hour, rate); }
  when(t, rate = 1) { const G = this.G; G.t = t; G.fast = rate; G.hold = rate === 0; G.sky.cover = undefined; G.sky.storm = undefined; let r = 0; for (let h = 0; h < 3; h++) r += this.w.pulse.rain(G.t - h); G.sky.wet = sat(r / 2.5); this.w.pulse.update(G.t); }
  async fade(to, secs = 0.8) { this.blackTo = to; this.blackK = 1 / Math.max(0.05, secs); await this.wait(secs); }
  wait(s) { return new Promise((r) => (this.timers = this.timers || []).push({ t: s, r })); }

  // ---------------------------------------------------------------- the people at the yard
  // the chapter being played, which on a replay is not the furthest one reached
  get act() { return this.run && this.run.chapter >= 0 ? this.run.chapter : this.done; }
  clearCast() { for (const a of Object.values(this.cast)) if (a && !a.gone) this.G.folk.remove(a); this.cast = {}; }
  person(name, x, z, o = {}) { const G = this.G, y = o.y ?? this.w.floorAt(x, z, this.w.heightAt(x, z) + 1.4); const a = G.folk.add(x, y, z, { kind: name, look: CAST[name] || look(o.seed || 3, o.kind || 'street'), keep: true, mode: 'stand', home: 'stand', friend: name, face: G.me, ...o }); return a; }
  staff() { for (const [n, dx, dz] of [['Nesta', 0, 0], ['Teo', 2.6, 1.5]]) { if (n === 'Teo' && this.act < 1) continue; const c = this.cast[n]; if (c && !c.gone && hypot(c.x - this.yard.x, c.z - this.yard.z) < 9) continue; if (c && !c.gone) this.G.folk.remove(c); const p = this.land(this.yard.x + dx, this.yard.z + dz, 8, 0.6); this.cast[n] = this.person(n, p.x, p.z, { yaw: 1.2 }); } }
  // the yard's own stock, put back whenever nobody is looking
  stock() {
    const G = this.G, Y = this.yard; this.kept = (this.kept || []).filter((c) => !c.gone); const has = (k) => this.kept.some((c) => c.job === k && hypot(c.x - c.x0, c.z - c.z0) < 25 && c.health > 60 && !c.drowned);
    const put = (k, id, p, yaw, paint) => { if (!p || has(k) || this.w.pulse.levelAt(p.x, p.z) - p.y > 0.5 && !p.wet) return; this.room(p, id); const c = G.cars.add(id, p.x, p.y, p.z, yaw, { paint, keep: true, mine: true, mode: 'parked' }); c.job = k; c.x0 = p.x; c.z0 = p.z; this.kept.push(c); return c; };
    if (!this.bays) { const r = this.kerbside(Y.x, Y.z), s = Math.sin(r.yaw), k = Math.cos(r.yaw), had = [], along = (d) => { const p = this.kerbside(r.x + s * d, r.z + k * d, 700, true, (q) => had.every((o) => hypot(o.x - q.x, o.z - q.z) > 7)) || this.kerbside(r.x + s * d, r.z + k * d); had.push(p); return p; }; this.bays = { r, a: along(-2), b: along(9), c: along(-14), w: this.dock && this.water(this.dock.x + s * 12, this.dock.z + k * 12, 60, 4) }; } const { r, a, b, c, w } = this.bays; put('car', 'sedan', a, a.yaw, rgb('ff5a6e')); put('truck', 'pickup', b, b.yaw, rgb('2f6f73')); if (this.act >= 2) put('fast', 'coupe', c, c.yaw, rgb('ffd24a'));
    if (this.dock) { put('boat', 'speedboat', { ...this.dock, wet: true }, r.yaw, rgb('ffffff')); if (this.act >= 3) put('air', 'airboat', w && { ...w, wet: true }, r.yaw, rgb('ffd24a')); }
  }
  get(k) { this.stock(); return this.kept.find((c) => c.job === k && !c.gone && c.health > 0 && !c.drowned); }

  begin(story) {
    const G = this.G; if (story === 'flood') { this.black = this.blackTo = 1; this.flood(); return; } if (story && this.done === 0) { this.play(0); return; }
    this.at(10, [8, 9, 10, 10, 11, 12, 14][this.done], [17.35, 7.5, 14.4, 22.1, 16.8, 6.6, 17.2][this.done]); this.staff(); this.stock();
    if (story) { G.me.place(this.yard.x + 5, this.yard.z + 4, -2); G.hud.card(dateText(2025, Math.floor(G.t / 24)), 'Nesta is waiting at the yard', '', 4); }
    else { this.at(10, 8, 17.65); const b = this.beach, w = this.land(b.x - Math.cos(b.yaw) * 2.2, b.z + Math.sin(b.yaw) * 2.2, 20, 0.7, 0.4); G.cars.add('classic', b.x, b.y, b.z, b.yaw, { keep: true, mine: true, paint: rgb('57c7f0') }); G.me.place(w.x, w.z, b.yaw); G.hud.card('Ocean Drive', 'The car is yours. So is the rest of the city.', '', 4.5); }
    this.wait(1).then(() => this.teach('foot'));
  }
  // The rescue on its own, for somebody who came to see the flood. It only counts for a player who has got that far.
  async flood() {
    if (this.done === 4) return this.play(4);
    await this.start(STORY[4], () => this.flood(), async () => { this.G.hud.note(`That was chapter 5 of 6. The story ${this.done ? 'goes on' : 'begins'} at Nesta’s yard, the gold dot on the map`, 14); });
  }
  // How to move is said once for each way of moving, and stays on the screen until you have got somewhere with it.
  teach(kind) {
    const G = this.G, me = G.me, run = this.run; if (!HOW[kind] || this.told[kind]) return; this.told[kind] = true; const [keys, touch, far] = HOW[kind], { x, z } = me;
    G.hud.note(G.key(G.input.locked ? keys : keys.replace('the mouse', 'drag with the mouse'), touch), 3, () => { const got = hypot(me.x - x, me.z - z) > far; if (!got && this.run !== run) this.told[kind] = false; return got || this.run !== run; });
  }
  // dots on the corner map
  dots() { const G = this.G, L = []; if (!this.run) { L.push({ x: this.yard.x, z: this.yard.z, col: '#ffd24a', r: 5.4 }); } for (const c of this.run ? this.run.dots || [] : []) L.push({ x: c.x, z: c.z, col: c.col || '#ff9a4a', r: 4 }); void G; return L; }

  // ---------------------------------------------------------------- every frame
  update(dt, I) {
    const G = this.G; this.black += clamp(this.blackTo - this.black, -(this.blackK || 1) * dt, (this.blackK || 1) * dt); if (!G.shot || G.cutting) G.black = this.black;
    if (this.timers) for (let i = this.timers.length - 1; i >= 0; i--) { const t = this.timers[i]; if ((t.t -= dt) <= 0) { this.timers.splice(i, 1); t.r(); } }
    if (I && (I.ok || I.skip || (G.mode === 'cut' && (I.jump || I.hit || I.use)))) if (G.hud.now && (G.mode === 'cut' || I.skip || I.ok)) { G.hud.now.t = Math.min(G.hud.now.t, 0.02); if (G.hush) G.hush(); }
    if (this.run) this.run.step(dt, I); else if (this.retry && I && I.ok) this.tryAgain();
    if ((this.tick = (this.tick || 0) - dt) < 0) {
      this.tick = 1.1; const m = G.me, far = hypot(m.x - this.yard.x, m.z - this.yard.z); if (!this.run && far < 260) { this.staff(); this.stock(); }
      // cars left behind go to the tow truck
      for (let i = G.cars.list.length - 1; i >= 0; i--) { const c = G.cars.list[i]; if (c.driver || c.keep || c.spot !== undefined || c.mode === 'rail' || c === m.last && hypot(c.x - m.x, c.z - m.z) < 700) continue; if (hypot(c.x - m.x, c.z - m.z) > 280) G.cars.remove(c); }
    }
    if (!this.run && G.mode === 'play') this.idle();
  }
  // standing in the marker at the yard starts what comes next
  idle() {
    const G = this.G, m = G.me, M = this.sign || (this.sign = { r: 1.5, col: GOLD, tall: 1 }); const next = this.done < STORY.length; const Y = this.spot || (this.spot = this.land(this.yard.x - 2.4, this.yard.z + 0.6, 8, 0.8)); M.x = Y.x; M.z = Y.z; M.y = Math.max(Y.y, this.w.pulse.levelAt(Y.x, Y.z)); const i = G.fx.markers.indexOf(M); if (next) { if (i < 0) G.fx.markers.push(M); } else if (i >= 0) G.fx.markers.splice(i, 1);
    if (next && !m.car && G.police.stars === 0 && hypot(m.x - Y.x, m.z - Y.z) < 1.6 && Math.abs(m.y - Y.y) < 1.5) { if (!this.left) return; this.play(this.done); } else this.left = true;
  }
  unsign() { const i = this.G.fx.markers.indexOf(this.sign); if (i >= 0) this.G.fx.markers.splice(i, 1); }

  // ---------------------------------------------------------------- starting, passing, failing
  async play(n, from = 0) { const def = STORY[n]; await this.start(def, (at) => this.play(n, at), async () => { this.done = Math.max(this.done, n + 1); this.G.save(); }, from); }
  async start(def, again, won, from = 0) {
    const G = this.G, H = G.hud; this.forget(); H.hint('', ''); this.unsign(); this.left = false; H.hush(); if (def.when && def !== STORY[0]) H.card(def.name, def.when, '', 3); G.police.clear(); G.police.off = false; const run = this.run = new Run(this, def); run.chapter = STORY.indexOf(def); this.w.pulse.set(undefined, run.chapter >= 0); run.from = run.point = from; G.police.ease = Math.min(3, (def.slack || 0) + (def.tries || 0)); run.again = () => again(run.point);
    try { await def.run(run); } catch (e) { if (e !== run.dead) { console.error(e); run.fail('Something went wrong'); } return; } if (run.over) return;
    run.clean(); this.run = null; def.tries = 0; G.cash += def.cash || 0; if (won) await won(); G.fast = 1; G.hold = false; G.police.off = false; if (G.audio) G.audio.chime(true); H.goal('', ''); H.card(def.name, def.cash ? `+$${def.cash}` : def.end || '', 'good', 5); G.save(); if (def.after) def.after(this);
  }
  drop(say) { const G = this.G, r = this.run; this.forget(); G.hud.hush(); G.hud.goal('', ''); if (r) { r.over = true; r.waits = []; r.clean(); this.run = null; } G.police.clear(); G.police.off = false; G.fast = 1; G.hold = false; this.blackTo = 0; this.blackK = 1; G.me.tied = false; this.left = false; if (say && r) G.hud.note(`You left ${r.def.name}. Nesta will ask again.`); }
  async failed(run, why) {
    const G = this.G, H = G.hud; this.run = null; run.def.tries = (run.def.tries || 0) + 1; H.hush(); H.clear(); H.goal('', ''); G.cutOff(); if (G.audio) G.audio.chime(false); H.card(why.big || 'Not this time', why.small || why, 'bad', 4.5); G.fast = 1; G.hold = false; G.police.off = false;
    if (why.where) await this.wake(why.where); else { G.police.clear(); G.me.tied = true; await this.wait(1.6); G.me.tied = false; }
    if (this.run) return; this.left = false; this.retry = run.again; this.retryName = run.def.name; const { x, z } = G.me, gone = () => hypot(G.me.x - x, G.me.z - z) > 60, k = G.key('Enter', ''), s = `ry ${run.def.name} again`;
    this.retryNote = k ? H.note(`${k} to t${s}`, 14, gone) : H.offer(`T${s}`, () => this.tryAgain(), gone);
  }
  // the same mission, from the last point that was reached
  tryAgain() { const r = this.retry; this.forget(); if (r) r(); }
  forget() { this.retry = null; if (this.retryNote) this.retryNote.remove(); this.retryNote = null; }
  // back on your feet somewhere sensible
  async wake(where) { const G = this.G; G.me.tied = true; G.me.safe = true; await this.wait(1.6); await this.fade(1, 0.9); const p = where === 'police' ? this.land(-2494, -128, 60, 1) : this.land(-3905, -1580, 80, 1); G.me.place(p.x, p.z, where === 'police' ? 1.5 : 3); G.me.health = 100; G.me.sore = 0; G.me.tied = false; G.me.pose = null; G.me.safe = false; G.police.clear(); this.busyEnd = false; await this.wait(0.5); await this.fade(0, 1.1); }
  nabbed() { const G = this.G, fine = Math.min(G.cash, 150); G.cash -= fine; const s = `Fine: $${Math.round(fine)}`; if (this.busyEnd) return; this.busyEnd = true; if (!G.me.car) G.me.pose = 'up'; if (this.run) this.run.fail({ big: 'Nabbed', small: s, where: 'police' }); else { G.hud.card('Nabbed', s, 'bad', 4); G.police.clear(); this.wake('police'); } }
  washed() { const G = this.G, bill = Math.min(G.cash, 200); if (this.busyEnd) return; this.busyEnd = true; G.cash -= bill; if (G.me.car) G.me.leave(true); G.me.pose = 'fall'; G.me.down = 0; const s = `Hospital bill: $${Math.round(bill)}`; if (this.run) this.run.fail({ big: 'Washed out', small: s, where: 'hospital' }); else { G.hud.card('Washed out', s, 'bad', 4); G.police.clear(); this.wake('hospital'); } }
}

// One attempt at a mission. Everything it puts in the world goes away with it.
const STOP = new Promise(() => {});
export class Run {
  constructor(S, def) { this.S = S; this.G = S.G; this.def = def; this.waits = []; this.checks = []; this.marks = []; this.cars = []; this.folk = []; this.over = false; this.dead = {}; this.t = 0; }
  until(ok, each) { return new Promise((res) => this.waits.push({ ok, each, res })); }
  // a stopped mission never hears back, so nothing after an `await` runs once it is over
  async fade(to, s) { await this.S.fade(to, s); if (this.over) await STOP; }
  // where to begin again after a failure
  save(k) { this.point = k; }
  sleep(s) { const e = this.t + s; return this.until(() => this.t >= e); }
  step(dt) { if (this.over) return; this.t += dt; if (this.left !== undefined && this.left !== null) { this.left -= dt; this.G.hud.clock(this.left); if (this.left < 10 && Math.ceil(this.left) !== this.tk) { this.tk = Math.ceil(this.left); if (this.G.audio) this.G.audio.tick(); } if (this.left <= 0) return this.fail(this.late || 'Out of time'); } for (const c of this.checks) { const why = c(dt); if (why) return this.fail(why); } for (const w of [...this.waits]) { if (this.over) return; if (w.each) w.each(dt); if (w.ok(dt)) { const i = this.waits.indexOf(w); if (i >= 0) this.waits.splice(i, 1); w.res(); } } }
  timer(s, late) { this.left = s; this.late = late; if (s === null) this.G.hud.clock(null); }
  fail(why) { if (this.over) return; this.over = true; this.waits = []; this.clean(); this.S.failed(this, typeof why === 'string' ? { small: why } : why); }
  clean() { const G = this.G; for (const m of this.marks) { const i = G.fx.markers.indexOf(m); if (i >= 0) G.fx.markers.splice(i, 1); } this.marks = []; for (const c of this.cars) if (!c.gone) { if (G.me.car === c || hypot(c.x - G.me.x, c.z - G.me.z) < 60) { c.keep = false; if (c.driver && c.driver !== 'me') c.driver = null; } else G.cars.remove(c); } for (const f of this.folk) if (!f.gone && !f.stay) { f.keep = false; if (f.fixed) G.folk.remove(f); else f.mode = 'lost'; } G.guide(null); G.map.fixed = null; G.hud.clock(null); G.me.tied = false; G.police.cap = 5; G.police.ease = 0; this.S.w.pulse.set(undefined, false); G.cutOff(); }

  // ---------------------------------------------------------------- words
  goal(s) { if (!this.over) this.G.hud.goal(this.def.name, s); }
  // Lines wait for one another. A scene, or a line that cannot wait, clears the queue first.
  say(who, line, now = false) { if (now) this.quiet(); const my = this.turn || 0; return (this.chain = (this.chain || Promise.resolve()).then(() => (this.over ? STOP : my !== (this.turn || 0) ? null : this.line(who, line)))); }
  line(who, line) { return new Promise((res) => { this.G.hud.speak(who, line).done = () => { if (!this.over) res(); }; }); }
  quiet() { this.turn = (this.turn || 0) + 1; this.chain = null; this.G.hud.hush(); }
  tell(...L) { for (const [w, l] of L) this.say(w, l); }
  // A scene: the camera moves in, and the two of them talk.
  async scene(L, who = {}) {
    const G = this.G, me = G.me, S = this.S; this.quiet(); G.hud.hint('', ''); G.mode = 'cut'; me.safe = true; document.body.classList.add('cut'); G.cutting = true; const f = (n) => (n === 'Skip' ? me : who[n] || S.cast[n]); let side = 1, last = null;
    for (const [n, line] of L) {
      if (this.over) return STOP; const a = f(n), other = n === 'Skip' ? f(L.find((q) => q[0] !== 'Skip')?.[0]) : me; for (const q of [...Object.values(who), ...Object.values(S.cast)]) if (q && !q.gone && q.mode === 'stand') { q.pose = q === a ? 'talk' : null; q.face = q === a ? other : a; } if (a === me) { me.pose = 'talk'; } else me.pose = null; if (a && other && !me.car) { const h = a === me ? other : a; if (h) me.yaw = Math.atan2(h.x - me.x, h.z - me.z); }
      if (n !== last && a && !me.car) { side = -side; let ang = null; const b = other || a, w = S.w, base = Math.atan2(b.x - a.x, b.z - a.z), hy = a.y + 1.5; for (const [o, d] of [[0.55 * side, 2.5], [-0.55 * side, 2.5], [0.95 * side, 2.1], [-0.95 * side, 2.1], [0.3, 1.7], [0, 1.4]]) { const x = a.x + Math.sin(base + o) * d, z = a.z + Math.cos(base + o) * d; if (w.sight(a.x, hy, a.z, x, hy, z) > 0.98 && !S.post(x, z, 0.5)) { ang = [x, hy + 0.1, z]; break; } } ang = ang || [a.x + Math.sin(base) * 1.4, hy, a.z + Math.cos(base) * 1.4]; let t = 0; const drift = (Math.random() - 0.5) * 0.09; G.shot = (dt, cam) => { t += dt; if (cam.fov !== 40) { cam.fov = 40; cam.updateProjectionMatrix(); } cam.position.set(ang[0] + drift * t * Math.cos(base), ang[1], ang[2] - drift * t * Math.sin(base)); cam.up.set(0, 1, 0); const s = 0.16 * side; cam.lookAt(a.x + Math.cos(base) * s, a.y + 1.42, a.z - Math.sin(base) * s); }; }
      last = n; if (S.black > 0.25 && S.blackTo < 0.5) await this.until(() => S.black < 0.25); await this.line(n, line);
    }
    this.G.cutOff();
  }

  // ---------------------------------------------------------------- things in the world
  car(id, p, o = {}) { this.S.room(p, id); const c = this.G.cars.add(id, p.x, p.y, p.z, o.yaw ?? p.yaw ?? 0, { keep: true, mine: true, ...o }); this.cars.push(c); return c; }
  needs(c, why) { c.sturdy = 0.5; c.health = Math.max(c.health, 100); this.checks.push(() => (c.gone || c.health <= 0 || (c.drowned && c.fill > 0.6) ? why : null)); }
  man(name, p, o) { const a = this.S.person(name, p.x, p.z, o); this.folk.push(a); return a; }
  mark(x, z, r = 3, col = GOLD, y) { const m = { x, z, r, col, y: y ?? this.S.w.floorAt(x, z, this.S.w.heightAt(x, z) + 1.4) }; const l = this.S.w.pulse.levelAt(x, z); if (l > m.y) m.y = l; m.y0 = m.y; this.G.fx.markers.push(m); this.marks.push(m); return m; }
  // the height of the road here, which on a bridge is not the height of the ground
  road(x, z) { const g = this.S.w.nearestRoad(x, z, 12); return g ? this.S.w.floorAt(x, z, g.y + 0.6) : undefined; }
  unmark(m) { for (const L of [this.G.fx.markers, this.marks]) { const i = L.indexOf(m); if (i >= 0) L.splice(i, 1); } }
  async enter(c, text) { const me = this.G.me; if (!me.car) { me.yaw = me.cam.yaw = Math.atan2(c.x - me.x, c.z - me.z); me.cam.snap = true; } this.goal(text); const m = this.mark(c.x, c.z, 1.1, CYAN, c.y + c.s.H + 0.4); this.G.guide(c.x, c.z); await this.until(() => this.G.me.car === c, () => { m.x = c.x; m.z = c.z; m.y = c.y + c.s.H + 0.4; }); this.unmark(m); this.G.guide(null); }
  // go somewhere; `by` insists on a vehicle
  async go(p, text, { r = 4.5, stop = true, by = null, y, walk = false, high = 3.5 } = {}) {
    const G = this.G, me = G.me; this.goal(text); const m = this.mark(p.x, p.z, r, GOLD, y ?? p.y); let back = null; G.guide(p.x, p.z);
    await this.until(() => (!by || me.car === by) && (!walk || !me.car) && hypot(me.x - p.x, me.z - p.z) < r + (me.car ? 1 : 0.3) && Math.abs(me.y - m.y) < high && (!stop || (me.speed < 1.8 && (!me.car || me.car.s.type !== 'heli' || me.car.ground))), () => {
      if (!by) return; if (me.car !== by && !back) { back = this.mark(by.x, by.z, 1.1, CYAN, by.y + by.s.H + 0.4); this.goal(`Get back in the ${by.s.type === 'boat' ? 'boat' : by.s.name}`); G.guide(by.x, by.z); } else if (me.car === by && back) { this.unmark(back); back = null; this.goal(text); G.guide(p.x, p.z); } if (back) { back.x = by.x; back.z = by.z; back.y = by.y + by.s.H + 0.4; } });
    this.unmark(m); if (back) this.unmark(back); G.guide(null);
  }
  async lose(text = 'Lose the police') { const G = this.G; this.goal(text); await this.until(() => G.police.stars === 0); }
  // `cap` is as bad as it can get in this mission
  stars(n, cap = 5) { const m = this.G.me; this.G.police.cap = cap; this.G.police.set(n, m.x, m.z); }
}

// ---------------------------------------------------------------- the six missions
// `m.from` is the checkpoint a second attempt starts at. `m.save(n)` sets it.
export const STORY = [
  {
    name: 'First Water', when: 'Wednesday 8 October, evening', cash: 300,
    async run(m) {
      const { G, S } = m, me = G.me, T = S.kerbside(-1204, 38); let car; if (m.from) await m.fade(1, 0.6); S.black = S.blackTo = 1; S.at(10, 8, m.from ? 17.95 : 17.35, 0.45); G.police.off = true; S.clearCast(); S.staff(); S.stock(); const Y = S.yard, N = S.cast.Nesta;
      if (m.from) { car = m.car('sedan', T, { paint: rgb('ff5a6e') }); me.place(T.x, T.z, T.yaw, T.y); me.enter(car); me.cam.yaw = T.yaw; me.cam.snap = true; m.needs(car, 'The Cayo is finished, and Nesta liked it'); S.fade(0, 1); }
      else {
        const p = S.land(N.x + 1.7, N.z + 0.5, 6, 0.6); me.place(p.x, p.z, Math.atan2(N.x - p.x, N.z - p.z)); await m.fade(1, 0.6);
        G.hud.card('Miami', `Wednesday 8 October 2025. The river is at ${Math.round(G.world.pulse.now.flow)} m³/s.`, '', 4); S.fade(0, 1.8); await m.sleep(2.4);
        await m.scene([['Nesta', 'Eleven months, Skip. No postcard, and you turn up with one bag.'], ['Skip', 'You said you had work.'], ['Nesta', 'I have a sunken tug, two dogs and a river that smells wrong. So yes. Work.'], ['Nesta', 'There’s a man at the marina. Teo. He reads the river for the county, and he won’t take a taxi.'], ['Skip', 'Why not?'], ['Nesta', 'Ask him. Take the red Cayo by the kerb. It’s mine. Mostly.']]);
        car = S.get('car'); m.needs(car, 'The Cayo is finished, and Nesta liked it'); S.teach('foot'); await m.enter(car, 'Get in Nesta’s red Cayo');
        G.hud.note(G.key('M opens the map, R changes the station', 'The map button shows the whole city'), 12);
        const spot = S.land(T.x + 3, T.z + 2, 20, 0.7, 0.5), teo = m.man('Teo', spot, { mode: 'stand', pose: 'wave' }); m.tell(['Nesta', 'He’ll be the only person at Bayside looking at the water and not the boats.']);
        await m.go(T, 'Drive to the marina and find Teo', { r: 5, by: car }); teo.pose = null; teo.face = null; teo.mode = 'goto'; teo.to = car; teo.run = 3.4; me.tied = true; await Promise.race([m.until(() => hypot(teo.x - car.x, teo.z - car.z) < 2.6), m.sleep(6)]); G.folk.remove(teo); if (G.audio) G.audio.door(); me.tied = false; m.save(1);
        m.tell(['Teo', 'You’re Skip? Good. Drive. Sorry. I’ve been awake since Sunday.'], ['Teo', 'Do you know what four is?'], ['Skip', 'Wheels, if we’re lucky.'], ['Teo', 'It’s the river on a normal day. Four cubic metres of water, every second.'], ['Teo', 'On Saturday it will be eight hundred and twenty-eight.']);
      }
      m.goal('Take Teo to the yard'); m.checks.push(() => (hypot(me.x - car.x, me.z - car.z) > 60 ? 'You left Teo in the car' : null));
      let hot = false; m.until(() => hypot(me.x - T.x, me.z - T.z) > 260).then(async () => { hot = true; G.police.off = false; m.stars(2, 2); await m.say('Teo', 'That patrol car has been behind me since Monday. Can you lose it?', true); }); const go = m.go(Y, 'Take Teo to the yard', { r: 12, by: car, stop: false }); await m.until(() => hot); await m.sleep(1); G.guide(null); await m.lose('Lose the police: get out of their sight and stay there'); G.police.off = true;
      m.tell(['Teo', 'You’ve done that before.'], ['Skip', 'Who else knows about Saturday?'], ['Teo', 'Everyone I told. Then a lawyer from Vance Meridian rang my boss, and the warning was gone by lunch.']); m.goal('Take Teo to the yard'); G.guide(Y.x, Y.z); await go; await m.until(() => me.speed < 3); m.checks.length = 0;
      me.leave(true); S.staff(); const q = S.land(Y.x + 3.4, Y.z - 1.4, 8, 0.7); S.cast.Teo = S.person('Teo', q.x, q.z, { stay: true }); const u = S.land(S.cast.Nesta.x + 1.6, S.cast.Nesta.z + 1, 6, 0.6); me.place(u.x, u.z, 0);
      await m.scene([['Nesta', 'He looks worse than the tug.'], ['Teo', 'The Everglades is full. It goes past us, thirty kilometres west, because there are gates at Krome Avenue. On Friday night Vance Meridian opens them.'], ['Nesta', 'By accident?'], ['Teo', 'They booked it. I have the work order.'], ['Nesta', 'Then show me. Skip, this is for the petrol. Come back when it’s light.']]); m.folk = [];
    },
  },
  {
    name: 'Gauge', when: 'Thursday 9 October, 07:40', cash: 450,
    async run(m) {
      const { G, S } = m, me = G.me, P = S.w.pulse; await m.fade(1, 0.6); S.at(10, 9, m.from ? 8.3 : 7.7, 0.5); S.staff(); S.stock(); G.police.off = true; let b;
      const s0 = P.along(S.dock.x, S.dock.z).s, marks = [s0 - 520, s0 - 1250, s0 - 2020].map((s) => ({ ...P.pointAt(Math.max(160, s)), s }));
      if (m.from) { const k = marks[2], a = P.pointAt(Math.max(160, k.s + 40)), yaw = Math.atan2(a.x - k.x, a.z - k.z); b = m.car('speedboat', { x: k.x, z: k.z, y: P.levelAt(k.x, k.z) }, { yaw, paint: rgb('ffffff') }); me.place(k.x, k.z, yaw, b.y); me.enter(b); me.cam.yaw = yaw; me.cam.snap = true; m.needs(b, 'The boat is wrecked'); S.fade(0, 1); await m.sleep(1); }
      else {
        const N = S.cast.Teo, p = S.land(N.x + 1.6, N.z + 0.6, 6, 0.6); me.place(p.x, p.z, 0); S.fade(0, 1);
        await m.scene([['Teo', 'Every gauge on this river went quiet on Tuesday. All of them, in the same minute.'], ['Skip', 'Bad luck.'], ['Teo', 'Bad lawyers. I need numbers nobody can argue with, from before the gates open. Three loggers, dropped where I mark.'], ['Teo', 'The river is at four and a half times its usual, and that’s only the rain. The rest comes tomorrow night.'], ['Nesta', 'The white boat. Bring it back the same shape.']]);
        b = S.get('boat'); m.needs(b, 'The boat is wrecked'); await m.enter(b, 'Take the white speedboat at the dock'); m.timer(170, 'The harbour patrol got there first');
        const lines = [[['Teo', 'One. Under the bridge, keep to the middle.']], [['Teo', 'Two. Look at the wall. All that dry stone. Remember it.']], [['Teo', 'Three. It’s reading.']]];
        for (let i = 0; i < 3; i++) { await m.go(marks[i], `Drop logger ${i + 1} of 3`, { r: 9, stop: false, by: b }); G.fx.splash(marks[i].x, P.levelAt(marks[i].x, marks[i].z), marks[i].z, 1.4); if (G.audio) { G.audio.chime(true); G.audio.splash(0.6); } m.tell(...lines[i]); }
        m.timer(null); m.save(1); await m.sleep(1.5); await m.say('Teo', `${Math.round(P.now.flow)} cubic metres a second. On Sunday it was nine.`);
      }
      G.police.off = false; m.stars(2, 3); m.tell(['Teo', 'Harbour patrol, coming up from the bay. Somebody really does not like thermometers.'], ['Skip', 'These aren’t thermometers.'], ['Teo', 'I know what they are, Skip.']);
      await m.lose('Lose the harbour patrol'); G.police.off = true; await m.go(S.dock, 'Bring the boat back to the yard', { r: 11, by: b }); m.checks.length = 0; me.leave(true); S.staff(); const q = S.land(S.cast.Teo.x + 1.6, S.cast.Teo.z + 0.8, 6, 0.6); me.place(q.x, q.z, 0);
      await m.scene([['Teo', 'It’s all there. What the river can hold, and what’s coming. They open the gates tomorrow at nine in the evening. On Saturday the water comes over the wall by breakfast.'], ['Nesta', 'Then we need two things. A pump, and a boat that can drive down a street.'], ['Skip', 'You know someone with a boat that can drive down a street.'], ['Nesta', 'I know Rafa. It’s not the same as liking him.']]);
    },
  },
  {
    name: 'Venetian Run', when: 'Friday 10 October, 12:35', cash: 600,
    async run(m) {
      const { G, S } = m, me = G.me, w = S.w, start = { x: -1178, z: -1400 }, end = { x: 2860, z: -1648 }; await m.fade(1, 0.6); S.at(10, 10, m.from ? 12.9 : 12.58, 0.14); S.staff(); S.stock(); G.police.off = true;
      const R = w.route(start.x, start.z, end.x, end.z), yaw = Math.atan2(R[2].x - R[0].x, R[2].z - R[0].z), grid = (back, side) => { const x = R[0].x - Math.sin(yaw) * back - Math.cos(yaw) * side, z = R[0].z - Math.cos(yaw) * back + Math.sin(yaw) * side; return { x, z, y: m.road(x, z) ?? w.floorAt(x, z, w.heightAt(x, z) + 2), yaw }; }, mine0 = grid(9, 1.6); let c;
      if (m.from) { c = m.car('coupe', mine0, { yaw, paint: rgb('ffd24a') }); me.place(mine0.x, mine0.z, yaw, mine0.y); me.enter(c); me.cam.yaw = yaw; me.cam.snap = true; m.needs(c, 'The yellow car is finished'); S.fade(0, 1); }
      else {
        const N = S.cast.Nesta, p = S.land(N.x + 1.6, N.z + 0.6, 6, 0.6); me.place(p.x, p.z, 0); S.fade(0, 1);
        await m.scene([['Nesta', 'Rafa Quiroz has the only airboat this side of the Everglades. He won’t sell it.'], ['Skip', 'And?'], ['Nesta', 'And he can’t say no to a race. Venetian Way, one o’clock, to the beach. Five islands and a lot of bridge.'], ['Nesta', 'Take the yellow one. If you scratch it, scratch it in first place.']]);
        c = S.get('fast') || m.car('coupe', S.kerbside(S.yard.x, S.yard.z), { paint: rgb('ffd24a') }); m.needs(c, 'The yellow car is finished'); await m.enter(c, 'Get in the yellow Viento'); m.tell(['Nesta', 'It’s been spitting since breakfast, and it comes down properly at one. It always comes down at one.']); await m.go(mine0, 'Drive to the start on Venetian Way', { r: 5, by: c }); m.save(1);
      }
      const cars = [[2, 1.6, 'super', 'b14fd0'], [2, -1.6, 'classic', '57c7f0'], [9, -1.6, 'coupe', 'ff5a6e']].map(([b, s, id, col], i) => { const q = grid(b, s), k = m.car(id, q, { yaw, paint: rgb(col), driver: 'rival', mode: 'free', tough: true }); k.ri = { c: k, path: R, i: 1 }; k.pace = [1, 0.93, 0.96][i]; return k; }); me.tied = true; const rafa = cars[0]; Object.assign(c, { yaw, vx: 0, vz: 0, x: mine0.x, z: mine0.z });
      const len = [0]; for (let i = 1; i < R.length; i++) len.push(len[i - 1] + hypot(R[i].x - R[i - 1].x, R[i].z - R[i - 1].z)); const total = len[len.length - 1], prog = (k, st) => { let i = st.i; while (i < R.length - 1) { const a = R[i - 1], b = R[i], dx = b.x - a.x, dz = b.z - a.z, L = hypot(dx, dz) || 1; if (((k.x - a.x) * dx + (k.z - a.z) * dz) / L > L - 1 && hypot(k.x - b.x, k.z - b.z) < 45) i++; else break; } st.i = i; const a = R[i - 1], b = R[i], L = hypot(b.x - a.x, b.z - a.z) || 1; return len[i - 1] + clamp(((k.x - a.x) * (b.x - a.x) + (k.z - a.z) * (b.z - a.z)) / L, 0, L); };
      // the real rain of that day was heaviest between one and two: the race starts just before it
      await m.say('Rafa', 'Nesta’s stray. The boat’s yours if you’re first. If you’re not, I keep the car.'); if (G.t % 24 < 12.96) G.t += 12.96 - G.t % 24; for (const n of [3, 2, 1]) { G.hud.card(String(n), '', '', 0.7); if (G.audio) G.audio.tone(440, 440, 0.2, 0.18, 'square'); await m.sleep(0.9); } G.hud.card('Go', '', 'good', 0.8); if (G.audio) G.audio.tone(880, 880, 0.24, 0.4, 'square'); me.tied = false; m.race = true; c.health = 100; c.dirt = 0;
      const st = { i: 1 }; let mine = 0, place = 4;
      // a car that ends up in the bay is put back on the road where it left it
      const back = () => {
        const a = R[st.i - 1], b = R[st.i], L = hypot(b.x - a.x, b.z - a.z) || 1, s = clamp(mine - len[st.i - 1], 0, L) / L, x = a.x + (b.x - a.x) * s, z = a.z + (b.z - a.z) * s;
        Object.assign(c, { x, z, y: m.road(x, z) ?? c.y, vx: 0, vy: 0, vz: 0, wy: 0, yaw: Math.atan2(b.x - a.x, b.z - a.z), pitch: 0, roll: 0, sink: 0, stall: 0, depth: 0, drowned: false, held: null, mode: 'free', health: Math.max(c.health, 45) });
        me.cam.yaw = c.yaw; me.cam.snap = true; G.hud.note('Back on the road', 3);
      };
      const easy = 1 - 0.05 * Math.min(3, m.def.tries || 0);
      m.checks.unshift(() => { if (m.race && me.car === c && (c.drowned || c.depth > 0.75)) back(); return null; });
      m.checks.push((dt) => { mine = prog(c, st); let ahead = 0; for (const k of cars) { if (k.end) { k.in.throttle = -1; k.in.hand = true; ahead++; continue; } const d = prog(k, (k.st ||= { i: 1 })); k.ri.i = Math.max(k.ri.i, k.st.i); const gap = mine - d, top = 34 * k.pace * easy + clamp(gap * 0.055, -9, 9); G.police.along(k.ri, dt, top); if (d > total - 14) k.end = true; if (d > mine) ahead++; } place = ahead + 1; return null; });
      G.map.fixed = R; G.map.route = R; m.dots = cars; let next = 0; const gates = [0.16, 0.33, 0.5, 0.67, 0.84, 1].map((u) => { const s = u * total; let i = 1; while (i < R.length - 1 && len[i] < s) i++; return { ...R[i], s }; }); let mk = m.mark(gates[0].x, gates[0].z, 8, GOLD, m.road(gates[0].x, gates[0].z));
      m.tell(['Rafa', 'Keep up, stray!']); await m.until(() => mine > total - 12, () => { m.goal(`${['First', 'Second', 'Third', 'Fourth'][place - 1]} of four. ${Math.max(0, (total - mine) / 1000).toFixed(1)} km to the beach`); if (next < 5 && mine > gates[next].s - 10) { next++; m.unmark(mk); mk = m.mark(gates[next].x, gates[next].z, 8, GOLD, m.road(gates[next].x, gates[next].z)); if (G.audio) G.audio.tick(); } if (me.car !== c && hypot(me.x - c.x, me.z - c.z) > 40) m.fail('You left the car'); });
      m.unmark(mk); G.map.fixed = null; if (place > 1) return m.fail('Rafa was first. The boat stays his.'); m.checks.length = 0; me.tied = true;     // the brakes, before the road ends in the canal
      for (const k of cars) { k.in.throttle = 0; k.in.hand = true; } if (rafa.driver) rafa.driver = null; m.goal(''); await m.say('Rafa', 'I slipped. It was wet. Everybody saw it was wet.'); me.tied = false; await m.say('Skip', 'It was wet for everybody, Rafa.'); await m.say('Rafa', 'Take it. It pulls to the left and it hates you already.');
    },
  },
  {
    name: 'Borrowed Time', when: 'Friday 10 October, 22:25', cash: 800, slack: 2,   // the van is slow, so the police give it room
    async run(m) {
      const { G, S } = m, me = G.me; await m.fade(1, 0.6); S.at(10, 10, m.from ? 22.9 : 22.4, 0.5); S.staff(); S.stock(); G.police.off = true;
      const at = S.kerbside(-372, 262), van = m.car('van', at, { paint: [0.84, 0.84, 0.82], tough: true }); m.needs(van, 'The pump is scrap'); const guards = [[5, 3], [-6, 4], [3, -7]].map(([dx, dz], i) => { const q = S.land(at.x + dx, at.z + dz, 14, 0.6, 0.3); return m.man('Guard', q, { look: look(40 + i, 'cop', { top: rgb('1c1f26'), legs: rgb('1c1f26'), extra: 1 }), face: null, yaw: i * 2, pose: i === 1 ? 'phone' : 'lean', friend: undefined }); });
      if (m.from) { const k = S.kerbside(-411, 60), c = m.car('sedan', k, { paint: rgb('4a76a3') }); me.place(k.x, k.z, k.yaw, k.y); me.enter(c); me.cam.yaw = k.yaw; me.cam.snap = true; S.fade(0, 1); }
      else {
        const N = S.cast.Nesta, p = S.land(N.x + 1.6, N.z + 0.6, 6, 0.6); me.place(p.x, p.z, 0); S.fade(0, 1);
        await m.scene([['Teo', 'They opened the gates at nine. It’s on its way.'], ['Nesta', 'So we need the pump.'], ['Teo', 'Vance Meridian hired every pump in the county last week. Eleven of them. They’re sitting in the port, switched off.'], ['Skip', 'Why hire a pump and switch it off?'], ['Teo', 'So that nobody else can switch it on.'], ['Nesta', 'One’s in a white van by the container yard. The keys are in it. I know, because I sold them the van.'], ['Nesta', 'The shelter on Third Street has two hundred beds and a basement full of batteries. Bring the pump there.']]);
      }
      await m.go({ x: at.x, z: at.z }, 'Go to the container yard in PortMiami', { r: 42, stop: false, high: 30 }); m.save(1); let seen = false; m.tell(['Nesta', 'Three men on the gate, and one of them’s asleep. It’s never the one you think.']); m.checks.push(() => { if (!seen) for (const g of guards) if (!g.gone && g.mode === 'stand' && hypot(g.x - me.x, g.z - me.z) < (me.car && me.speed > 6 ? 24 : me.speed > 5 ? 13 : 6.5) && S.w.sight(g.x, g.y + 1.6, g.z, me.x, me.y + 1.2, me.z) > 0.98) { seen = true; for (const q of guards) if (!q.gone && q.mode === 'stand') { q.pose = null; q.mode = 'fight'; q.t = 25; } G.hud.bubble(g, 'Hey! That’s private!'); } return null; });
      await m.enter(van, 'Take the white van'); seen = true; for (const g of guards) if (!g.gone && g.mode === 'stand') { g.mode = 'fight'; g.pose = null; g.t = 18; } G.police.off = false; m.stars(3, 3); m.tell(['Skip', 'It’s awake now. Everybody’s awake now.'], ['Nesta', 'Then drive like it’s stolen. Which it is.']);
      await m.sleep(2); await m.lose('Lose the police. The van is heavy, so use the corners and the bridges'); G.police.off = true; m.tell(['Teo', `The logger by Twelfth Avenue just passed ${times(S.w.pulse.now.ratio)} times normal.`], ['Teo', `And the gates are only ${S.w.pulse.now.gate < 0.29 ? 'a quarter' : S.w.pulse.now.gate < 0.42 ? 'a third' : 'half'} open.`]); const to = S.kerbside(-3384, 703); await m.go(to, 'Take the pump to the shelter on Third Street', { r: 6, by: van }); m.checks.length = 0; me.leave(true);
      const vol = m.man('Ines', S.land(to.x + 4, to.z + 3, 14, 0.7, 0.4), { look: look(77, 'worker'), pose: 'wave' }); await m.sleep(0.3); await m.scene([['Ines', 'Is that a pump? Tell me that’s a pump.'], ['Skip', 'It’s a van with a pump in it.'], ['Ines', 'I’m not going to ask where it’s from.'], ['Skip', 'That’s kind.']], { Ines: vol });
    },
  },
  {
    name: 'Crest', when: 'Saturday 11 October, 17:05', cash: 1200,
    async run(m) {
      const { G, S } = m, me = G.me, w = S.w, P = w.pulse; await m.fade(1, 0.6); S.at(10, 11, 17.1, 0.3); G.police.off = true; const deck = S.water(S.dock.x, S.dock.z, 60, 4) || S.dock;
      // the yard's own boats make room, and are back when the mission is over
      for (const c of S.kept || []) if (!c.gone && c.s.type === 'boat') G.cars.remove(c);
      const want = [[-3371, -274], [-3730, -274], [-3817, -523], [-3911, -577], [-4069, -626], [-3810, -348], [-3516, -290], [-4048, -454], [-3700, -454], [-3348, -35]];   // streets the flood model puts under half a metre and more
      const nose = ahead(w.sail(deck.x, deck.z, ...want[0], true), deck.x, deck.z, -0.9), air = m.car('airboat', { x: deck.x, z: deck.z, y: P.levelAt(deck.x, deck.z), yaw: nose }, { paint: rgb('ffd24a'), tough: true }); S.clearCast(); me.place(air.x, air.z, nose, air.y); me.enter(air); me.cam.yaw = nose; me.cam.snap = true; m.needs(air, 'The airboat is gone'); G.hud.card('Saturday 11 October', `${Math.round(P.now.flow)} cubic metres a second`, '', 4.5); await m.fade(0, 1.6);
      G.hud.note('The gold line on the small map keeps to water that is deep enough for the airboat', 10); m.tell(['Teo', 'Eight hundred and twenty-eight at noon. I hate being right.'], ['Nesta', 'There are people on car roofs between here and Twelfth Avenue. The county says an hour.'], ['Skip', 'They haven’t got an hour.'], ['Nesta', 'That’s why I rang you and not the county.']);
      const spots = [];
      for (const [x, z] of want) { if (spots.length === 5) break; const g = w.nearestRoad(x, z, 60, (e) => e.cls < 8 && !e.raised); if (!g) continue; const y = w.floorAt(g.x, g.z, g.y + 0.5), d = P.levelAt(g.x, g.z) - y; if (d < 0.35 || spots.some((q) => hypot(q.x - g.x, q.z - g.z) < 95)) continue; spots.push({ x: g.x, z: g.z, y, yaw: Math.atan2(g.hx, g.hz) }); }
      const said = [['Woman on the roof', 'Finally. I’ve been arguing with a pelican for an hour.'], ['Man with a cat', 'Take the cat first. Please. Take the cat.'], ['Student', 'My phone said light showers.'], ['Old man', 'I’ve lived here since seventy-one. It never came past the step.'], ['Mrs Alvarado', 'A man in a white car came on Wednesday. He offered cash for the house, and he said the price drops on Saturday.']];
      const left = spots.map((q, i) => { const c = m.car(['sedan', 'suv', 'hatch', 'taxi', 'van'][i], { ...q, y: Math.max(q.y, P.levelAt(q.x, q.z) - 1.05) }, { yaw: q.yaw + 0.3, mode: 'prop' }), a = m.man(said[i][0], q, { y: c.y + c.s.H - 0.03, seed: 60 + i * 7, pose: 'wave', fixed: true, face: me }); a.car = c; a.i = i; a.col = '#ff5a6e'; return a; }); m.dots = [...left]; m.timer(500, 'The water got there first'); let aboard = 0;
      const mk = left.map((a) => m.mark(a.x, a.z, 5.5, CORAL, P.levelAt(a.x, a.z))); while (left.length) {
        m.goal(`Reach the people on the roofs: ${aboard} of ${spots.length} aboard`); let got = null; await m.until(() => { let near = null, bd = 1e9; for (const a of left) { const d = hypot(a.x - me.x, a.z - me.z); if (d < bd) { bd = d; near = a; } } if (near && (!G.goalAt || G.goalAt.x !== near.x)) G.goalAt = { x: near.x, z: near.z }; if (me.car === air && bd < 6.8 && me.speed < 4.5) { got = near; return true; } return false; });
        const i = left.indexOf(got); left.splice(i, 1); m.unmark(mk[i]); mk.splice(i, 1); m.dots = [...left]; got.pose = 'jump'; G.fx.splash(got.x, P.levelAt(got.x, got.z), got.z, 0.8); G.folk.remove(got); aboard++; if (G.audio) G.audio.chime(true); m.tell(said[got.i]);
      }
      m.timer(null); G.goalAt = null; m.tell(['Teo', 'Lummus Park is the highest ground on the river. People worked that out a hundred years before I did.']); let bank = { x: -3012, z: 98 }; for (let x = -3060; x < -2930; x += 4) if (w.classAt(x, 98) === WATER || P.levelAt(x, 98) - w.heightAt(x, 98) > 0.3) bank = { x, z: 98 }; await m.go(bank, 'Bring everyone to high ground at Lummus Park', { r: 12, by: air, stop: true, high: 6 });
      await m.say('Mrs Alvarado', 'Vance Meridian. It was on his folder. Nineteen houses on my street alone.'); await m.say('Teo', 'Nineteen. All of them below the line I drew. The line only one company asked to see.'); await m.say('Nesta', 'Skip. How do you feel about heights?');
    },
  },
  {
    name: 'High Ground', when: 'Sunday 12 October, 06:45', cash: 5000,
    async run(m) {
      const { G, S } = m, me = G.me, w = S.w, P = w.pulse, top = { x: -1718, z: 1575 }; await m.fade(1, 0.6); S.at(10, 12, m.from ? 7.3 : 6.75, 0.15); G.police.off = true; S.clearCast(); let ry = w.floorAt(top.x, top.z, 400), heli;
      if (m.from) { heli = m.car('heli', { x: top.x, z: top.z, y: ry, yaw: 1.2 }, { paint: [0.95, 0.96, 0.97] }); }
      else {
        const L = S.lummus, h = S.land(L.x + 4, L.z + 6, 60, 8); heli = m.car('heli', { ...h, yaw: 2.4 }, { paint: [0.95, 0.96, 0.97] }); m.needs(heli, 'The helicopter is finished'); const n = S.land(h.x - 13, h.z + 5, 14, 0.8, 0.4), N = m.man('Nesta', n), T = m.man('Teo', S.land(n.x + 1.6, n.z + 0.7, 5, 0.6, 0.3)), p = S.land(n.x + 0.6, n.z + 2, 5, 0.6, 0.3); me.place(p.x, p.z, 0); S.fade(0, 1.4);
        await m.scene([['Nesta', 'The news people landed to film the flood. Then they went to find coffee.'], ['Skip', 'And left the keys.'], ['Nesta', 'News people.'], ['Teo', 'Lucinda Vance lives at the top of the tallest building in the city. My forecast went to her on Monday. So did a list of who to pay to be quiet about it.'], ['Teo', 'It’s on a drive in the roof office. She thinks nobody can get up there without passing the front desk.'], ['Skip', 'She’s nearly right.']], { Nesta: N, Teo: T });
        await m.enter(heli, 'Take the news helicopter'); m.tell(['Vance', 'This is a private line, so I’ll be brief. You must be the one from the salvage yard.'], ['Vance', 'Do you know what land is? Land is what’s left when people leave.'], ['Skip', 'They haven’t left.'], ['Vance', 'It’s early.']);
        await m.go(top, `Land on the roof of the tallest tower, ${Math.round(ry)} m up`, { r: 13, y: ry, stop: true, high: 2.5 }); ry = w.floorAt(me.x, me.z, me.y + 0.5); m.checks.length = 0;
      }
      const flat = (q) => Math.abs(w.floorAt(q.x, q.z, ry + 1) - ry) < 0.6 && !w.collide(q.x, q.z, 0.8, ry + 0.3, O), around = (c, L) => L.map(([a, b]) => ({ x: c.x + a, z: c.z + b })).filter(flat);
      if (m.from) { const p = around(top, [[0, 7], [7, 0], [-7, 0], [0, -7], [5, 5]])[0] || top; me.place(p.x, p.z, 1.57, ry); S.fade(0, 1); }
      else { const d = around(me, [[7, 4], [-7, 4], [6, -6], [-6, -6], [0, 9], [9, 0]])[0] || { x: me.x + 4, z: me.z }; await m.go(d, 'Get out and take the drive', { r: 1.4, y: ry, walk: true, stop: false }); if (G.audio) G.audio.chime(true); m.save(1); }
      // the way down: a boat in the bay, straight east of the tower
      const sea = S.water(top.x + 340, top.z, 260, 6) || { x: -1300, z: 1500, y: -0.4 }, boat = m.car('speedboat', { ...sea, y: P.levelAt(sea.x, sea.z) }, { yaw: 1.57, paint: [0.98, 0.98, 0.96] });
      heli.noEntry = true; G.police.off = false; m.stars(2, 2); const men = around(me, [[11, 9], [-10, 8], [9, -10], [-11, -7], [0, 13], [13, 0]]).slice(0, 3).map((q, i) => m.man('Guard', q, { y: ry, mode: 'fight', t: 90, look: look(44 + i, 'cop', { top: rgb('1c1f26'), legs: rgb('1c1f26'), extra: 1 }), friend: undefined, face: null })); if (men[0]) G.hud.bubble(men[0], 'Up here! He’s up here!');
      m.tell(['Nesta', 'The lift is full of security, and they have your helicopter. How do you feel about falling?'], ['Skip', 'You packed a parachute.'], ['Nesta', 'I packed something. There’s a white boat in the bay, straight east of you.']);
      m.goal('Jump off the roof and glide east to the white boat'); G.guide(boat.x, boat.z); const mb = m.mark(boat.x, boat.z, 2.4, CYAN, boat.y + 1.2); G.hud.note(`Run off the edge. ${G.key('Space', 'Jump')} opens the parachute`, 10);
      await m.until(() => me.y < ry - 6); for (const g of men) { g.mode = 'stand'; g.pose = null; } await m.until(() => me.car || (!me.chute && me.air < 0.1), () => { mb.x = boat.x; mb.z = boat.z; });
      const pier = { x: 4338, z: 1450 }; pier.y = w.floorAt(pier.x, pier.z, 6); if (!me.car) { m.goal('Take the white boat, or anything else with an engine'); await m.until(() => me.car); } m.unmark(mb); m.stars(4, 4); G.police.locked = 1;
      m.tell(['Teo', 'The station’s mast is on South Pointe Pier. They’ll read it out live. They promised.'], ['Nesta', 'Any car. Any boat. Skip, any anything.']);
      m.until(() => me.x > 1200).then(() => m.tell(['Vance', 'Name a number. Everyone I’ve met this week had one.'], ['Skip', 'Eight hundred and twenty-eight.'])); await m.go(pier, 'Get to the radio mast on South Pointe Pier', { r: 13, y: pier.y, stop: false, high: 4 }); G.police.clear(); G.police.off = true; me.safe = true; await m.fade(1, 1.2); if (me.car) me.leave(true); S.at(10, 12, Math.max(7.75, G.t % 24), 0.2); me.place(pier.x, pier.z, 1.1, pier.y); let t = 0; G.cutting = true; G.mode = 'cut'; document.body.classList.add('cut'); G.shot = (dt, cam) => { t += dt; cam.fov = 48; cam.updateProjectionMatrix(); cam.position.set(pier.x - 14 - t * 0.5, 4 + t * 0.35, pier.z + 9 + t * 0.3); cam.lookAt(pier.x + 12, 4 + t * 0.12, pier.z - 8); }; await m.fade(0, 1.6);
      await m.say('Radio', 'This is Pulse 94.7. We have a list to read you. It has names on it, and it has prices.', true); await m.say('Radio', 'First, though. If you live near the river, the water is still high. Go up. Take the neighbours. Take the cat.'); await m.say('Teo', 'They’ve sent a crew to Krome Avenue. The gates will be shut by tonight.'); await m.say('Nesta', 'Come home, Skip. There’s a tug to lift.'); await m.fade(1, 1.4); G.cutOff();
    },
    after(S) { const G = S.G; S.at(10, 14, 17.2); S.clearCast(); S.staff(); S.stock(); G.me.place(S.yard.x + 4, S.yard.z + 4, -2); S.fade(0, 2); G.hud.card('Flood Stage', 'On 11 October 2025 GloFAS had 802 m³/s going south through the Everglades. It never came here. The city is yours.', 'good', 9); G.hud.note(`${G.key('J', 'Menu')} finds you work`, 12); },
  },
];
export { Figure, turn, damp, pick };
