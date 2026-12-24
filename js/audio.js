// All sound is made here, with no recordings: engines, tyres, water, rain, thunder, sirens,
// and three radio stations. The tune on Pulse 94.7 is the river's own year, one note a day.

import { U } from './glsl.js';
import { clamp, lerp, sat, smooth, hypot, dateText, rng } from './util.js';

const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
export const STATIONS = ['Pulse 94.7', 'Marea 101.3', 'Low Tide 88.1', 'Radio off'];

export class Audio {
  constructor(set) { this.set = set; this.on = false; this.station = 0; this.beat = 0; this.next = 0; this.sirens = []; this.r = rng(7); }

  start() {
    if (this.on) return; const C = window.AudioContext || window.webkitAudioContext; if (!C) return; let c; try { c = this.c = new C(); } catch { return; } this.on = true;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; comp.connect(c.destination); this.master = this.gain(this.set.sound, comp); this.world = this.gain(1, this.master); this.radio = this.gain(0, this.master); this.duck = this.gain(1, this.radio);
    const n = this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = n.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.985 * b + 0.015 * w; d[i] = w * 0.55 + b * 3; }
    // a room for the music to sit in
    const L = Math.floor(c.sampleRate * 1.8), ir = c.createBuffer(2, L, c.sampleRate); for (let q = 0; q < 2; q++) { const x = ir.getChannelData(q); for (let i = 0; i < L; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / L, 2.8); } const rv = this.rv = c.createConvolver(); rv.buffer = ir; const wet = this.gain(0.26, this.duck); rv.connect(wet);
    // engine: two saws a fifth apart, a sub, and breath, through one filter
    const e = this.eng = { f: this.filter('lowpass', 400), g: this.gain(0, this.world) }; e.f.connect(e.g); e.o = [1, 1.498, 0.5].map((k, i) => { const o = c.createOscillator(); o.type = i === 2 ? 'square' : 'sawtooth'; const g = this.gain([0.32, 0.16, 0.24][i], e.f); o.connect(g); o.start(); return { o, k }; }); e.n = this.loop(e.f, 0.12);
    this.tyre = this.bed('bandpass', 1500, 4); this.roll = this.bed('lowpass', 300, 0.5); this.wind = this.bed('bandpass', 500, 0.4); this.rain = this.bed('highpass', 1700, 0.3); this.sea = this.bed('lowpass', 420, 0.4); this.wash = this.bed('bandpass', 850, 0.5); this.rush = this.bed('lowpass', 240, 0.7); this.chop = this.bed('lowpass', 330, 1.6);
    this.crick = c.createOscillator(); this.crick.type = 'triangle'; this.crick.frequency.value = 4300; const cg = this.crickG = this.gain(0, this.world); this.crick.connect(cg); this.crick.start(); this.next = c.currentTime + 0.3; if (c.state === 'suspended') c.resume().catch(() => {});
  }
  gain(v, to) { const g = this.c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }
  filter(t, f, q = 0.7, to) { const b = this.c.createBiquadFilter(); b.type = t; b.frequency.value = f; b.Q.value = q; if (to) b.connect(to); return b; }
  loop(to, v) { const s = this.c.createBufferSource(); s.buffer = this.noise; s.loop = true; const g = this.gain(v, to); s.connect(g); s.start(0, Math.random() * 2); return g; }
  bed(type, f, q) { const g = this.gain(0, this.world), b = this.filter(type, f, q, g); this.loop(b, 1); return { g, b }; }
  to(p, v, k = 0.08) { p.setTargetAtTime(v, this.c.currentTime, k); }
  pause(p) { if (!this.on) return; if (p) this.c.suspend().catch(() => {}); else { this.c.resume().catch(() => {}); this.next = this.c.currentTime + 0.1; } }
  level() { if (this.on) this.to(this.master.gain, this.set.sound, 0.05); }

  // ---------------------------------------------------------------- single sounds
  hit(f, q, v, t, type = 'bandpass', to = this.world, rate = 1) { if (!this.on) return; const c = this.c, s = c.createBufferSource(), n = c.currentTime; s.buffer = this.noise; s.playbackRate.value = rate; const g = this.gain(0, to), b = this.filter(type, f, q, g); s.connect(b); g.gain.setValueAtTime(v, n); g.gain.exponentialRampToValueAtTime(0.0008, n + t); s.start(n, Math.random() * 2); s.stop(n + t + 0.05); }
  tone(f0, f1, v, t, type = 'sine', to = this.world) { if (!this.on) return; const c = this.c, o = c.createOscillator(), g = this.gain(0, to), n = c.currentTime; o.type = type; o.frequency.setValueAtTime(f0, n); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), n + t); g.gain.setValueAtTime(v, n); g.gain.exponentialRampToValueAtTime(0.0008, n + t); o.connect(g); o.start(n); o.stop(n + t + 0.05); }
  far(x, z) { const m = this.me; return m ? 1 / (1 + hypot(x - m.x, z - m.z) * 0.07) : 1; }
  crash(v, x, z) { const k = sat(v / 22) * this.far(x, z); if (k < 0.02) return; this.hit(260, 0.8, k * 0.9, 0.34, 'lowpass'); this.hit(2400, 1.2, k * 0.35, 0.5); this.tone(120, 45, k * 0.55, 0.28, 'triangle'); if (v > 11) for (let i = 0; i < 4; i++) setTimeout(() => this.tone(2600 + Math.random() * 2600, 1800, k * 0.05, 0.16, 'triangle'), 60 + i * 55); }
  knock(x, z) { this.hit(700, 0.9, 0.3 * this.far(x, z), 0.18); }
  thump(x, z) { const k = this.far(x, z); this.hit(190, 0.8, 0.6 * k, 0.2, 'lowpass'); }
  splash(k = 1, x, z) { const f = x === undefined ? 1 : this.far(x, z); this.hit(900, 0.5, 0.4 * k * f, 0.7); this.hit(2800, 0.6, 0.16 * k * f, 0.45); }
  swing() { this.hit(1100, 1.6, 0.16, 0.14); } punch() { this.hit(320, 0.9, 0.6, 0.12, 'lowpass'); this.tone(150, 70, 0.3, 0.1); }
  thunder(far) { if (!this.on) return; const n = 1.4 + far * 1.6; setTimeout(() => { this.hit(90 + (1 - far) * 90, 0.6, 0.95 - far * 0.55, n, 'lowpass', this.world, 0.55); if (far < 0.35) this.hit(1500, 0.4, 0.4, 0.3); }, 250 + far * 3600); }
  horn(x, z, low) { const k = 0.14 * this.far(x, z); if (k < 0.008) return; for (const f of low ? [233, 294] : [392, 494]) this.tone(f, f * 0.995, k, 0.42, 'square'); }
  chime(good = true) { for (const [i, n] of (good ? [0, 4, 7, 12] : [0, -3, -7]).entries()) setTimeout(() => this.tone(hz(74 + n), hz(74 + n), 0.13, 0.55, 'triangle', this.master), i * 95); }
  tick() { this.tone(1250, 1150, 0.09, 0.05, 'square', this.master); }
  door() { this.hit(420, 1.1, 0.4, 0.13, 'lowpass'); setTimeout(() => this.hit(260, 1, 0.5, 0.12, 'lowpass'), 210); }

  // ---------------------------------------------------------------- everything that goes on by itself
  update(G, dt) {
    if (!this.on || this.c.state !== 'running') return; const me = this.me = G.me, c = me.car, w = G.world, v = me.speed, T = (p, x, k) => this.to(p, x, k), rain = U.uRain.value, night = U.uNight.value; const type = c ? c.s.type : null;
    if (c && !c.drowned && c.health > 0) {
      const r = c.rpm, heli = type === 'heli', boat = type === 'boat', base = heli ? 38 : boat ? 46 : c.s.mass > 3000 ? 34 : c.s.power > 11 ? 56 : 46, f = heli ? 60 + r * 40 : base + r * (boat ? 92 : 128) + (this.jit = (this.jit || 0) * 0.9 + (Math.random() - 0.5) * 0.7); for (const { o, k } of this.eng.o) T(o.frequency, f * k, 0.03);
      T(this.eng.f.frequency, 260 + r * 1500 + c.power * 700, 0.06); T(this.eng.g.gain, heli ? 0.05 : 0.10 + r * 0.10 + c.power * 0.06); T(this.eng.n.gain, 0.05 + r * 0.16); this.ph = ((this.ph || 0) + dt * (heli ? 7 + r * 7 : 0)) % 1; T(this.chop.g.gain, heli ? (this.ph < 0.45 ? 0.75 : 0.12) * (0.3 + r * 0.6) : 0, 0.018);
    } else { T(this.eng.g.gain, 0); T(this.chop.g.gain, 0); }
    const dryC = type === 'car' && c.ground; T(this.tyre.g.gain, dryC ? sat(c.skid - 0.15) * 0.22 : 0, 0.04); T(this.tyre.b.frequency, 900 + Math.min(1100, v * 40)); T(this.roll.g.gain, dryC ? sat(v / 45) * 0.30 : 0); T(this.wind.g.gain, sat((me.car ? v : Math.abs(me.vy)) / 60) * 0.34 + (w.pulse.now.wind || 0) * 0.003 + (me.chute ? 0.16 : 0)); T(this.wind.b.frequency, 380 + v * 9);
    T(this.rain.g.gain, rain * (c && !c.s.open && type === 'car' ? 0.07 : 0.16)); T(this.rain.b.frequency, c && !c.s.open && type === 'car' ? 700 : 1700); T(this.wash.g.gain, (type === 'boat' ? sat(v / 20) * 0.34 : c && c.depth > 0.05 ? sat(v / 12) * 0.3 : me.swim ? 0.05 + sat(me.speed / 3) * 0.08 : me.depth > 0.1 ? sat(me.speed / 4) * 0.12 : 0));
    const shore = smooth(3900, 4500, me.x) * (0.6 + 0.4 * Math.sin(G.time * 0.55)), wet = G.wet ? 0.05 : 0; T(this.sea.g.gain, shore * 0.34 + wet, 0.4); const L = w.pulse.along(me.x, me.z), near = L ? sat(1 - L.d / 240) : 0; T(this.rush.g.gain, near * sat((w.pulse.now.ratio - 1.4) / 8) * 0.55, 0.4);
    this.cr = ((this.cr || 0) + dt) % 1.05; const green = w.classAt(me.x, me.z); T(this.crickG.gain, night * (1 - rain) * (v < 6 ? 1 : 0.2) * (this.cr < 0.34 && Math.floor(this.cr * 46) % 2 ? 0.010 : 0) * (green === 5 || green === 7 ? 1.6 : 0.7), 0.004);
    // sirens, the three nearest
    const S = G.cars.list.filter((q) => q.siren && q.id !== 'policeheli').map((q) => [hypot(q.x - me.x, q.z - me.z), q]).sort((a, b) => a[0] - b[0]).slice(0, 3); for (let i = 0; i < 3; i++) { let s = this.sirens[i]; if (!s) { const o = this.c.createOscillator(); o.type = 'triangle'; const g = this.gain(0, this.world), p = this.c.createStereoPanner ? this.c.createStereoPanner() : null; if (p) { o.connect(g); g.disconnect(); g.connect(p); p.connect(this.world); } else o.connect(g); o.start(); s = this.sirens[i] = { o, g, p, t: i * 0.7 }; } const e = S[i]; if (!e) { T(s.g.gain, 0); continue; } s.t += dt; const fast = e[0] < 45, u = (s.t * (fast ? 3.4 : 0.42)) % 1; T(s.o.frequency, 620 + 640 * (u < 0.5 ? u * 2 : 2 - u * 2), 0.02); T(s.g.gain, 0.2 / (1 + e[0] * 0.045)); if (s.p) { const dx = e[1].x - me.x, dz = e[1].z - me.z, a = me.cam.yaw; T(s.p.pan, clamp((-Math.cos(a) * dx + Math.sin(a) * dz) / (e[0] + 6), -0.9, 0.9)); } }
    const talk = G.hud && G.hud.now; T(this.duck.gain, talk || G.mode === 'talk' ? 0.35 : 1, 0.15); const inside = me.car && !me.car.drowned; T(this.radio.gain, this.station < 3 && inside ? this.set.music * (type === 'car' ? 0.62 : 0.5) : 0, 0.25); if (inside && this.station < 3) this.play(G); else this.next = Math.max(this.next, this.c.currentTime + 0.1);
  }

  nextStation() { this.station = (this.station + 1) % 4; this.beat = 0; if (this.on) this.next = this.c.currentTime + 0.15; this.hit(3000, 0.7, 0.12, 0.25, 'bandpass', this.master || undefined); if (this.onStation) this.onStation(this.station); }

  // ---------------------------------------------------------------- the radio
  note(t, n, len, v, type, cut, to = this.duck, wet = 0.4, det = 0) { const c = this.c, o = c.createOscillator(), g = this.gain(0), f = this.filter('lowpass', cut, 0.9); o.type = type; o.frequency.value = hz(n); o.detune.value = det; o.connect(f); f.connect(g); g.connect(to); if (wet) { const s = this.gain(wet, this.rv); g.connect(s); } g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.012); g.gain.setTargetAtTime(v * 0.55, t + 0.03, 0.12); g.gain.setTargetAtTime(0, t + len, 0.05); o.start(t); o.stop(t + len + 0.35); }
  drum(t, kind, v) { const c = this.c, g = this.gain(0, this.duck); g.gain.setValueAtTime(v, t); if (kind === 'k') { const o = c.createOscillator(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); g.gain.exponentialRampToValueAtTime(0.001, t + 0.26); o.connect(g); o.start(t); o.stop(t + 0.3); return; } const s = c.createBufferSource(); s.buffer = this.noise; const [f, q, len, type] = { s: [1700, 0.7, 0.16, 'bandpass'], h: [7800, 0.8, 0.045, 'highpass'], o: [7000, 0.8, 0.2, 'highpass'], c: [2600, 3, 0.05, 'bandpass'], b: [420, 6, 0.12, 'bandpass'], t: [900, 8, 0.07, 'bandpass'] }[kind], b = this.filter(type, f, q, g); s.connect(b); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.start(t, this.r() * 2); s.stop(t + len + 0.02); }
  play(G) {
    const now = this.c.currentTime; if (this.next < now) this.next = now + 0.05; const P = G.world.pulse;
    while (this.next < now + 0.25) {
      const s = this.beat, t = this.next, bar = Math.floor(s / 16), k = s % 16; let len;
      if (this.station === 0) {           // Pulse 94.7: neon synths; the lead reads the river, one day a step
        len = 60 / 104 / 4; const ch = [[45, 0, 3, 7], [41, 0, 4, 7], [48, 0, 4, 7], [43, 0, 4, 7]][Math.floor(bar / 2) % 4], sc = [0, 2, 3, 5, 7, 8, 10]; if (k % 4 === 0) this.drum(t, 'k', 0.6); if (k === 4 || k === 12) this.drum(t, 's', 0.32); if (k % 2) this.drum(t, 'h', 0.07 + (k % 4 === 3 ? 0.05 : 0)); this.note(t, ch[0] - 12 + (k % 4 === 2 ? 12 : 0), len * 0.8, 0.19, 'sawtooth', 520, this.duck, 0.02);
        if (k === 0) for (const q of [1, 2, 3]) for (const d of [-7, 7]) this.note(t, ch[0] + 12 + ch[q], len * 15, 0.035, 'sawtooth', 1500, this.duck, 0.6, d);
        if (k % 2 === 0 && bar % 8 > 1) { const day = this.day = ((this.day ?? Math.max(0, Math.floor(G.t / 24) - 40)) + 1) % P.days, r = clamp((Math.log2((P.q[day] + 0.2) / (P.usual + 0.2)) + 2) / 5.6, 0, 1), i = Math.round(r * 13), n = 57 + 12 * Math.floor(i / 7) + sc[i % 7]; if (n !== this.lastN || k % 8 === 0) this.note(t, n + 12, len * 1.7, 0.05 + r * 0.05, 'square', 1200 + r * 3600, this.duck, 0.8); this.lastN = n; this.dayPlayed = day; }
      } else if (this.station === 1) {    // Marea: congas and piano montuno
        len = 60 / 96 / 4; const ch = [[57, 60, 64], [62, 65, 69], [55, 59, 65], [60, 64, 67]][bar % 4]; if ([0, 3, 6, 10, 12].includes(k)) this.drum(t, 'c', 0.3); if ([4, 12].includes(k)) this.drum(t, 't', 0.42); if ([6, 7, 14, 15].includes(k)) this.drum(t, 'b', 0.5); if (k % 2 === 0) this.drum(t, 'h', 0.05); if (k === 0 || k === 7) this.drum(t, 'k', 0.42);
        if ([0, 3, 5, 6, 8, 10, 11, 13, 14].includes(k)) { const n = ch[[0, 1, 2, 1, 0, 2, 1, 2, 0][[0, 3, 5, 6, 8, 10, 11, 13, 14].indexOf(k)]]; this.note(t, n + 12, len * 0.9, 0.09, 'triangle', 3200, this.duck, 0.35); this.note(t, n + 24, len * 0.6, 0.035, 'sine', 4000, this.duck, 0.35); } if ([3, 6, 12].includes(k)) this.note(t, ch[k === 12 ? 2 : 0] - 24, len * 2.4, 0.26, 'sine', 700, this.duck, 0); if (bar % 4 === 3 && k % 4 === 2) this.note(t, 76 + [0, 3, 5, 7][k >> 2], len * 1.5, 0.06, 'sawtooth', 2100, this.duck, 0.5);
      } else {                            // Low Tide: slow, for after dark
        len = 60 / 72 / 4 * (k % 2 ? 0.86 : 1.14); const ch = [[50, 53, 57, 60, 64], [43, 53, 57, 59, 62], [48, 52, 55, 59, 62], [45, 55, 57, 60, 64]][bar % 4]; if (k === 0 || k === 7 || k === 10) this.drum(t, 'k', 0.5); if (k === 4 || k === 12) this.drum(t, 's', 0.22); if (k % 2 === 0) this.drum(t, 'h', 0.05); if (k === 0 || k === 10) this.note(t, ch[0] - 12, len * 5, 0.24, 'sine', 500, this.duck, 0);
        if (k === 0) for (const n of ch.slice(1)) this.note(t, n + 12, len * 14, 0.045, 'triangle', 1100, this.duck, 0.7); if (this.r() < 0.2 && k % 2 === 0) this.note(t, ch[1 + Math.floor(this.r() * 4)] + 24, len * 2, 0.045, 'sine', 2600, this.duck, 1);
      }
      this.next += len; this.beat++;
    }
  }
  // what the riverside station has just played, for the display
  get line() { return this.station === 0 ? 'The melody is the river’s 2025, one note a day' : this.station === 1 ? 'Montuno from the river to the beach' : this.station === 2 ? 'Slow water, late hours' : ''; }
  get playing() { return this.station === 0 && this.dayPlayed !== undefined ? dateText(2025, this.dayPlayed) : ''; }
}
export { lerp };
