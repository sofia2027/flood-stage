// Everything written on the screen.

import * as THREE from 'three';
import { warn } from './danger.js';
import { clamp, hypot, clockText, dateText, times, weekday } from './util.js';

const CUR = { x: 0, z: 0 }, $ = (id) => document.getElementById(id), css = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;
const WAVE = '<svg viewBox="0 0 24 24"><path d="M12 2.6 14.7 9l6.9.5-5.3 4.5 1.7 6.8L12 17.1l-6 3.7 1.7-6.8L2.4 9.5 9.3 9Z"/></svg>';

export class Hud {
  constructor(world, map) {
    this.world = world; this.map = map; this.last = {}; this.t = 0; this.bubbles = []; this.v = new THREE.Vector3(); $('stars').innerHTML = WAVE.repeat(5); this.yearDay = -1; this.noteList = $('notes'); this.dpr = Math.min(2, devicePixelRatio || 1); this.size();
    addEventListener('resize', () => this.size());
  }
  size() { const m = $('mini'), r = m.getBoundingClientRect(); m.width = Math.max(40, Math.round((r.width || 236) * this.dpr)); m.height = Math.max(30, Math.round((r.height || 166) * this.dpr)); this.g = m.getContext('2d'); }
  text(id, s) { if (this.last[id] !== s) { this.last[id] = s; $(id).textContent = s; } }
  cls(id, c, on) { const k = id + c; if (this.last[k] !== on) { this.last[k] = on; $(id).classList.toggle(c, on); } }

  // the year's flow as one line of coloured bars, in front of the Everglades' water, with today marked
  drawYear(day) {
    if (this.yearDay === day && this.yearGates === this.world.pulse.q) return; this.yearDay = day; this.yearGates = this.world.pulse.q; const c = $('year'), g = c.getContext('2d'), P = this.world.pulse, W = c.width, H = c.height, n = P.days, top = Math.sqrt(Math.max(...P.far, ...P.q)); g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(147,179,202,.34)'; for (let i = 0; i < n; i++) { const h = Math.sqrt(P.far[i]) / top * (H - 8); g.fillRect(i / n * W, H - h, W / n + 0.4, h); }      // the water behind the gates
    for (let i = 0; i < n; i++) { const h = Math.sqrt(P.q[i]) / top * (H - 8), past = i <= day; g.globalAlpha = past ? 1 : 0.42; g.fillStyle = css(P.colour((P.q[i] + P.d.eps) / (P.usual + P.d.eps)).map((v) => v * 0.9 + 0.1)); g.fillRect(i / n * W, H - h, W / n + 0.4, h); } g.globalAlpha = 1; g.fillStyle = '#e8f3fa'; g.fillRect((day + 0.5) / n * W - 1, 0, 2.5, H);
  }

  frame(G, dt) {
    this.t += dt; const me = G.me, P = this.world.pulse, day = Math.floor(G.t / 24), hour = G.t % 24;
    if ((this.fast = (this.fast || 0) - dt) < 0) {
      this.fast = 0.08; const car = me.car; this.show('dash', !!car); if (car) { this.text('speed', String(Math.round(Math.abs(car.s.type === 'heli' ? me.speed : car.u) * 3.6))); this.text('ride', car.health <= 0 ? 'Engine dead' : car.drowned ? 'Flooded' : car.s.type === 'heli' ? `${car.s.name}, ${Math.round(Math.max(0, car.alt || 0))} m up` : car.s.name); }
      this.mini(G); const l = $('life').firstElementChild; l.style.width = me.health + '%'; this.cls('life', 'low', me.health < 32);
    }
    if ((this.slow = (this.slow || 0) - dt) < 0) {
      this.slow = 0.35; this.text('date', dateText(P.year, day)); this.text('time', `${weekday(P.year, day)}, ${clockText(G.t % 24)}`); this.drawYear(day); const q = P.now.flow; this.text('q', q < 100 ? q.toFixed(0) : String(Math.round(q))); this.text('usual', P.now.ratio >= 1.25 ? `${times(P.now.ratio)} times its usual` : 'in the river, about usual');
      this.text('cash', '$' + Math.round(G.cash).toLocaleString('en-US')); const n = G.police.stars; if (this.stars !== n) { this.stars = n; [...$('stars').children].forEach((s, i) => s.classList.toggle('on', i < n)); } this.cls('stars', 'hid', n > 0 && !G.police.inView);
      this.water(me, P); this.text('street', this.world.streetName(me.x, me.z) || (me.depth > 1 || (me.car && me.car.s.type === 'boat') ? 'Open water' : '')); this.text('hood', G.hood(me.x, me.z)); void hour;
    }
    this.subtitle(dt); this.float(G, dt); this.age(dt);
  }
  // how deep and how fast the water is here, and what that means for you
  water(me, P) {
    const c = me.car, y = this.world.floorAt(me.x, me.z, c ? c.y + 0.5 : me.y + 0.5), depth = Math.max(0, P.levelAt(me.x, me.z) - y);
    const on = c ? c.s.type === 'car' && c.depth > 0.08 : me.swim || (me.depth > 0.1 && depth > 0.05); this.show('wet', on); if (!on) return; P.currentAt(me.x, me.z, CUR, depth); const v = hypot(CUR.x, CUR.z), [level, words] = c && c.adrift && c.depth > 0 ? [2, c.ground ? 'stronger than your tyres' : 'the car is afloat'] : me.swept ? [2, 'it has you'] : warn(c && c.s, depth, v, c ? c.fill : 0);
    const box = $('wet'), s = `${depth.toFixed(1)} m deep, ${v.toFixed(1)} m/s`; if (this.last.wet !== s) { this.last.wet = s; box.children[0].textContent = s; } if (this.last.wetWords !== words) { this.last.wetWords = words; box.children[1].textContent = words; } this.cls('wet', 'risky', level === 1); this.cls('wet', 'bad', level === 2);
  }
  show(id, on) { if (this.last['h' + id] !== on) { this.last['h' + id] = on; $(id).hidden = !on; } }

  mini(G) {
    const c = $('mini'), W = c.width, H = c.height, g = this.g, me = G.me, v = me.speed, want = (v > 24 ? 0.62 : v > 10 ? 0.85 : 1.15) * this.dpr; this.scale = this.scale ? this.scale + (want - this.scale) * 0.08 : want; const o = this.map.mini(g, W, H, me, me.cam.yaw, this.scale, 0.08); g.setTransform(1, 0, 0, 1, 0, 0); const D = this.dpr;
    const dot = (x, z, r, col, ring, edge = 9 * D, clip = false) => { const [a, b, out] = this.map.spot(o, W, H, me, x, z, edge); if (out && clip) return; g.beginPath(); g.arc(a, b, r * D, 0, 7); g.fillStyle = col; g.fill(); if (ring) { g.lineWidth = 1.6 * D; g.strokeStyle = ring; g.stroke(); } };
    const beam = G.police.beam; if (beam) { const [a, b, out] = this.map.spot(o, W, H, me, beam.spot.x, beam.spot.z, 0); if (!out) { g.beginPath(); g.arc(a, b, 11 * this.scale, 0, 7); g.fillStyle = 'rgba(232,243,250,.32)'; g.fill(); } }
    const blink = Math.floor(this.t * 4) % 2; for (const u of G.police.units) dot(u.c.x, u.c.z, 3.4, blink ? '#ff5a6e' : '#57c7f0', null, 6 * D, true); for (const f of G.police.feet) dot(f.x, f.z, 2.4, '#57c7f0', null, 6 * D, true);
    for (const p of G.places()) dot(p.x, p.z, p.r || 4.6, p.col, '#061a2b', 9 * D, p.clip); const n = $('needle'); n.style.transform = `rotate(${(me.cam.yaw - (me.car ? me.car.yaw : me.yaw)) * 57.2958}deg)`;
  }

  // ---------------------------------------------------------------- words
  goal(name, text) { this.show('goal', !!(name || text)); this.text('gname', name || ''); this.text('gtext', text || ''); if (!text) this.clock(null); }
  clock(s) { const v = s === null || s === undefined ? '' : `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`; this.text('gtime', v); this.cls('gtime', 'low', v !== '' && s < 15); }
  hint(key, text) { const s = text ? `${key}|${text}` : ''; if (this.last.hint === s) return; this.last.hint = s; const h = $('hint'); h.classList.toggle('on', !!text); if (text) { h.innerHTML = '<kbd></kbd><span></span>'; h.firstChild.textContent = key; h.lastChild.textContent = text; } }
  // `until` makes it help: it stays, and stays on top, until that has happened
  note(s, t = 5, until = null) {
    const L = this.noteList, d = document.createElement('div'); d.textContent = s; d.t = t; d.until = until; if (until) { d.className = 'help'; L.prepend(d); } else L.append(d);
    while (L.children.length > 3) ([...L.children].find((c) => !c.until) || L.lastChild).remove(); return d;
  }
  // a message to tap, for screens without a keyboard
  offer(s, go, until) { const d = this.note('', 14, until), b = document.createElement('button'); d.classList.add('offer'); b.className = 'main'; b.textContent = s; b.addEventListener('click', go); d.append(b); return d; }
  // Takes all messages away. Help hears about it, so that it can come again if nobody has used it yet.
  clear() { for (const d of [...this.noteList.children]) { if (d.until) d.until(); d.remove(); } }
  card(big, small = '', kind = '', t = 4) { $('big').textContent = big; $('small').textContent = small; const c = $('card'); c.className = kind + ' on'; this.cardT = t; }
  // spoken lines follow one another
  speak(who, line, t = 0) { const n = { who, line, t: t || clamp(1.4 + line.length * 0.05, 2, 8) }; this.queue = this.queue || []; this.queue.push(n); return n; }
  hush() { const L = [this.now, ...(this.queue || [])]; this.queue = []; this.now = null; $('subs').classList.remove('on'); for (const n of L) if (n && n.done) n.done(); }
  get talking() { return !!this.now || (this.queue && this.queue.length > 0); }
  subtitle(dt) { if (this.now) { this.now.t -= dt; if (this.now.t <= 0) { const d = this.now.done; this.now = null; if (!this.queue || !this.queue.length) $('subs').classList.remove('on'); if (d) d(); } } if (!this.now && !(this.cardT > 0) && this.queue && this.queue.length) { const n = this.now = this.queue.shift(), s = $('subs'); s.firstChild.textContent = n.who; s.lastChild.textContent = n.line; s.classList.add('on'); if (this.onLine) this.onLine(n); } }
  radio(name, line) { const r = $('radio'); r.innerHTML = '<b></b><span></span>'; r.firstChild.textContent = name; r.lastChild.textContent = line || ''; r.classList.add('on'); this.radT = 6; }
  // Messages last for so many seconds on the screen, so none is missed behind a title, in a scene or while the game is paused.
  // A small screen shows one at a time, and only help while somebody speaks.
  age(dt) {
    const B = document.body.classList, small = B.contains('touching'), L = [...this.noteList.children];
    if (!(this.cardT > 0) && !B.contains('cut')) for (const d of small ? L.slice(0, 1) : L) if (!(small && this.now && !d.until) && (d.t -= dt) < 0 && (!d.until || d.until())) d.remove();
    if (this.cardT > 0 && (this.cardT -= dt) <= 0) $('card').classList.remove('on'); if (this.radT > 0 && (this.radT -= dt) <= 0) $('radio').classList.remove('on');
  }

  // words over people's heads
  bubble(at, text, t = 3.2) { let b = this.bubbles.find((q) => q.at === at); if (!b) { if (this.bubbles.length > 4) return; b = { at, el: document.createElement('div') }; $('bubbles').append(b.el); this.bubbles.push(b); } b.el.textContent = text; b.t = t; }
  float(G, dt) { const cam = G.view.cam, w = innerWidth, h = innerHeight; for (let i = this.bubbles.length - 1; i >= 0; i--) { const b = this.bubbles[i]; b.t -= dt; const d = hypot(b.at.x - cam.position.x, b.at.z - cam.position.z); if (b.t <= 0 || b.at.gone || d > 48) { b.el.remove(); this.bubbles.splice(i, 1); continue; } const v = this.v.set(b.at.x, b.at.y + (b.at.mode === 'down' ? 0.8 : 2.0), b.at.z).project(cam); b.el.hidden = v.z > 1 || Math.abs(v.x) > 1.1; b.el.style.transform = `translate(${Math.round((v.x * 0.5 + 0.5) * w)}px,${Math.round((0.5 - v.y * 0.5) * h)}px) translate(-50%,-100%)`; b.el.style.opacity = clamp(Math.min(b.t * 3, (48 - d) / 12), 0, 1); } }
}
export { $, css };
