// Joins the parts: what things sound like, what flies off when you hit it, what the buttons on
// a phone do, who comes along, and what the screen does when the story takes over.

import * as THREE from 'three';
import { Audio } from './audio.js';
import { Story } from './story.js';
import { Mind, Jobs } from './mind.js';
import { setupPages } from './pages.js';
import { Fleet } from './instances.js';
import * as S from './shapes.js';
import { NEIGHBOURHOODS } from './miami.js';
import { $ } from './hud.js';
import { clamp, damp, hypot, pick, sat, turn, TAU } from './util.js';

const ONE = [1, 1, 1], UP = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), T = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), V = new THREE.Vector3(), Z = new THREE.Vector3();
const VOICE = { Nesta: 'glassy', Teo: 'rounded', Rafa: 'buttery', Vance: 'airy', 'Marisol, Pulse 94.7': 'buttery', Radio: 'buttery', Skip: 'rounded', Ines: 'airy', 'Mrs Alvarado': 'glassy', 'Old man': 'rounded', Student: 'airy', 'Woman on the roof': 'glassy', 'Man with a cat': 'buttery' };

// ---------------------------------------------------------------- loose things
// A lamp post, a bin or a parasol that has been hit becomes a tumbling body for a while.
const CUR = { x: 0, z: 0 };
class Loose {
  constructor(G) {
    this.G = G; this.list = []; this.gone = []; this.jets = []; this.tick = 0; this.kinds = { lamp: [S.lamp, 6.4, 0.12], bin: [S.bin, 0.97, 0.3], hydrant: [S.hydrant, 0.75, 0.16], bench: [S.bench, 0.8, 0.5], stop: [S.busStop, 2.5, 1.0], umbrella: [S.umbrella, 2.2, 0.9], lounger: [S.lounger, 0.6, 0.6] }; this.fleets = {};
  }
  knock(p, c) {
    const G = this.G, k = this.kinds[p.what]; if (!k) return; const [, h, r] = k, v = c.speed, up = 1.2 + v * 0.13 * (h > 4 ? 0.5 : 1); this.gone.push(p); if (this.list.length > 40) this.list.shift(); const dx = c.vx / (v || 1), dz = c.vz / (v || 1), q = new THREE.Quaternion().setFromAxisAngle(UP, p.yaw || 0);
    this.list.push({ k: p.what, h, r, x: p.x, y: p.y + h / 2, z: p.z, vx: c.vx * (h > 4 ? 0.45 : 0.8) + (Math.random() - 0.5) * 2, vy: up, vz: c.vz * (h > 4 ? 0.45 : 0.8) + (Math.random() - 0.5) * 2, q, w: new THREE.Vector3(dz, (Math.random() - 0.5) * 0.7, -dx).multiplyScalar(h > 4 ? 1 + v * 0.05 : 2 + v * 0.22), paint: p.paint || ONE, s: p.s || 1, st: p.state || [0, 0, 0, 0], t: 70 });
    if (p.what === 'hydrant') this.jets.push({ x: p.x, y: p.y, z: p.z, t: 40 });
  }
  update(dt) {
    const G = this.G, w = G.world, F = this.fleets; for (const f of Object.values(F)) f.begin();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i]; if ((b.t -= dt) < 0) { this.list.splice(i, 1); continue; }
      if (!b.still) {
        b.vy -= 13 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; const a = b.w.length() * dt; if (a > 1e-5) b.q.premultiply(Q.setFromAxisAngle(V.copy(b.w).normalize(), a)); const u = V.copy(UP).applyQuaternion(b.q), lie = Math.abs(u.y), rest = lie * b.h / 2 + Math.sqrt(1 - Math.min(1, lie * lie)) * b.r, g = w.floorAt(b.x, b.z, b.y + 0.4) + rest, l = w.pulse.levelAt(b.x, b.z);
        if (b.y < g) { if (b.vy < -2.5) G.audio.knock(b.x, b.z); b.y = g; b.vy = b.vy < -1.6 ? -b.vy * 0.28 : 0; const f = Math.exp(-3.2 * dt); b.vx *= f; b.vz *= f; b.w.multiplyScalar(Math.exp(-3.4 * dt)); if (lie > 0.12 && b.h > 0.7) { P.set(u.x, 0, u.z); if (P.lengthSq() < 1e-3) P.set(1, 0, 0); P.normalize().multiplyScalar(Math.sign(u.y) || 1); b.w.addScaledVector(Z.copy(u).cross(P).normalize(), dt * 9); } if (hypot(b.vx, b.vz) < 0.12 && Math.abs(b.vy) < 0.2 && b.w.length() < 0.12) b.still = true; }
        else if (b.y < l) { const c = w.pulse.currentAt(b.x, b.z, CUR, l - g + rest), k = Math.exp(-1.5 * dt); b.vy += (l - b.y) * 30 * dt; b.vy *= Math.exp(-4 * dt); b.vx = c.x + (b.vx - c.x) * k; b.vz = c.z + (b.vz - c.z) * k; b.w.multiplyScalar(Math.exp(-2 * dt)); }      // afloat, it goes with the current
      }
      const f = F[b.k] || (F[b.k] = new Fleet(G.view, this.kinds[b.k][0](), G.solid, 24, { mirror: false })); M.compose(P.set(b.x, b.y, b.z), b.q, Z.setScalar(b.s)).multiply(T.makeTranslation(0, -b.h / 2, 0)); f.add(M, b.paint, 0, 0, 0, 0);
    }
    for (const f of Object.values(F)) f.end();
    for (let i = this.jets.length - 1; i >= 0; i--) { const j = this.jets[i]; if ((j.t -= dt) < 0) { this.jets.splice(i, 1); continue; } if (hypot(j.x - G.me.x, j.z - G.me.z) > 160) continue; const k = sat(j.t / 6); for (let n = 0; n < 2; n++) G.fx.puff(1, j.x, j.y + 0.2, j.z, (Math.random() - 0.5) * 1.3, (7.5 + Math.random() * 3) * (0.3 + 0.7 * k), (Math.random() - 0.5) * 1.3, 0.2, 1.3, ONE, 0.42, 3.2, 8.5, 1.5); }
    if ((this.tick -= dt) < 0) { this.tick = 1.5; for (let i = this.gone.length - 1; i >= 0; i--) { const p = this.gone[i]; if (hypot(p.x - G.me.x, p.z - G.me.z) > 420) { p.gone = false; if (p.owner) p.owner.dirty = true; this.gone.splice(i, 1); } } }
  }
}

// ---------------------------------------------------------------- the parachute, in the colours of the river scale
function parachute(G) {
  const m = new S.Model(), pulse = G.world.pulse, N = 9, R = 4.7, arc = 1.02, cell = (i) => pulse.colour([0.3, 0.8, 1.6, 4, 12, 4, 1.6, 0.8, 0.3][i]).map((v) => v * 255), rows = [], shape = [[1.25, 0], [1.1, 0.24], [0.5, 0.36], [-0.3, 0.27], [-1.05, 0.05], [-0.3, 0], [0.5, -0.03], [1.25, 0]];
  for (let i = 0; i <= N * 2; i++) { const a = (i / N - 1) * arc, puff = i % 2 ? 1.25 : 0.72, s = Math.sin(a), c = Math.cos(a), row = []; for (const [z, t] of shape) { const r = R + t * puff; row.push([s * r, 1.35 + c * r, z * (1 - 0.18 * Math.abs(i / N - 1))]); } rows.push(row); }
  m.skin(rows, (i) => [cell(Math.floor(i / 2)), 11], (i) => { const a = ((i + 0.5) / N - 1) * arc; return [Math.sin(a) * (R + 0.12), 1.35 + Math.cos(a) * (R + 0.12), 0.2]; });
  const line = (a, b) => { const w = 0.008; for (const [ox, oz] of [[w, 0], [0, w]]) { const p = [a[0] - ox, a[1], a[2] - oz], q = [a[0] + ox, a[1], a[2] + oz], r = [b[0] + ox, b[1], b[2] + oz], s = [b[0] - ox, b[1], b[2] - oz]; m.quad(p, q, r, s, [225, 232, 238]); m.quad(s, r, q, p, [225, 232, 238]); } };
  for (let i = 0; i <= N; i += 1) for (const z of [0.9, -0.6]) { const a = (i / N * 2 - 1) * arc; line([Math.sin(a) * R, 1.35 + Math.cos(a) * R, z], [Math.sign(a || 1) * 0.2, 1.46, 0.02]); }
  const g = m.build(); const f = new Fleet(G.view, g, G.solid, 1); let open = 0, lean = 0;
  G.chute = (me) => { f.begin(); if (me.chute) { open = Math.min(1, open + 0.03); lean += ((me.car ? 0 : clamp(turn(me.yaw, Math.atan2(me.vx, me.vz)) * 0.5, -0.35, 0.35)) - lean) * 0.06; const k = 0.25 + 0.75 * (1 - Math.pow(1 - open, 3)); M.compose(P.set(me.x, me.y, me.z), Q.setFromEuler(new THREE.Euler(0.06, me.yaw, lean, 'YXZ')), Z.set(k, 0.7 + 0.3 * k, k)); f.add(M, ONE); } else open = 0; f.end(); };
}

export async function extend(G) {
  const A = G.audio = new Audio(G.set), me = G.me, H = G.hud, loose = G.loose = new Loose(G); G.pals = []; G.hoods = NEIGHBOURHOODS; parachute(G);

  // ---------------------------------------------------------------- scenes and conversations borrow the camera
  G.cutOff = () => { if (!G.cutting) return; G.cutting = false; G.shot = null; if (G.mode === 'cut' || G.mode === 'talk') G.mode = 'play'; else if (G.before === 'cut' || G.before === 'talk') G.before = 'play'; me.safe = false; me.pose = null; document.body.classList.remove('cut'); me.cam.snap = true; };
  G.mind = new Mind(G); G.story = new Story(G); G.jobs = new Jobs(G); G.talk = (a) => G.mind.open(a); G.hush = () => G.mind.hush();
  H.onLine = (n) => { if (!G.set.voice) return; const p = G.mind.speak(n.line, VOICE[n.who] || 'rounded'); if (!p) return; n.t = Math.max(n.t, n.line.length * 0.085 + 3); p.then((ok) => { n.t = ok ? Math.min(n.t, 0.25) : Math.min(n.t, 1.5 + n.line.length * 0.05); }); };

  // ---------------------------------------------------------------- sounds, damage and trouble
  G.sky.onThunder = (a, far) => A.thunder(far); const near = (x, z, r) => hypot(x - me.x, z - me.z) < r;
  G.cars.onCrash = (c, v, x, z) => { if (near(x, z, 130)) A.crash(v, x, z); if (c !== me.car) return; G.fx.shake = Math.max(G.fx.shake, Math.min(0.75, v * 0.035)); if (v > 12) me.hurt((v - 12) * 1.25, c); if (v > 21) G.mind.heard('somebody drove very hard into something that did not move'); };
  G.cars.onKnock = (p, c) => { A.knock(p.x, p.z); loose.knock(p, c); if (c === me.car && p.what !== 'bin') G.police.crime(p.what === 'hydrant' ? 0.2 : 0.06, p.x, p.z, false, true); if (c === me.car && p.what === 'hydrant') G.mind.heard('a fire hydrant went off like a fountain'); };
  G.cars.onSplash = (c) => { if (near(c.x, c.z, 120)) A.splash(clamp(c.speed / 11, 0.5, 2), c.x, c.z); if (c === me.car && c.s.type === 'car' && c.speed > 9) G.mind.heard('a car went into the water, on purpose or not'); };
  G.cars.onBump = (a, b, v) => { const o = a === me.car ? b : b === me.car ? a : null; if (!o) return; if (o.driver === 'cop') { if (v > 6 && me.speed > 7 && !(o.sore > G.time)) { o.sore = G.time + 6; G.police.crime(G.police.stars > 2 ? 0.08 : 0.2, o.x, o.z, true); } } else if (o.driver === 'ai' && v > 5) { if (v > 8) G.police.crime(v > 15 ? 0.35 : 0.15, o.x, o.z, false, true); if (Math.random() < 0.6) setTimeout(() => A.horn(o.x, o.z, o.s.mass > 3000), 350); } };
  G.cars.onAdrift = (c, floats) => { if (c !== me.car || G.toldAdrift > G.time) return; G.toldAdrift = G.time + 25; H.note(floats ? 'The car is afloat. Get out before it fills' : 'The water is stronger than your tyres', 6); };
  G.folk.say = (a, text, t) => { if ((a.dist ?? 0) < 40) H.bubble(a, text, t); };
  G.folk.onHit = (a, by) => { A.thump(a.x, a.z); if (a.sore > G.time) return; a.sore = G.time + 8; if (by && by === me.car) G.police.crime((a.kind === 'cop' ? 1.1 : 0.55) / (1 + G.police.stars * 0.5), a.x, a.z, a.kind === 'cop'); };
  G.traffic.onHorn = (c) => A.horn(c.x, c.z, c.s.mass > 3000);
  G.traffic.onLeave = (c) => { if (c.id === 'police' || !near(c.x, c.z, 120)) return; const s = c.s.W / 2 + 0.7, x = c.x + c.fz * s, z = c.z - c.fx * s, a = G.folk.add(x, G.world.floorAt(x, z, c.y + 1), z, { kind: 'street', mode: 'lost' }); if (c.drowned) G.folk.bark(a, 'flood', 0.8); };
  Object.assign(me.on, {
    hurt: (n) => { if (n > 3) A.thump(me.x, me.z); G.fx.shake = Math.max(G.fx.shake, Math.min(0.5, n * 0.02)); }, taken: (s) => G.traffic.taken.add(s), splash: (k) => A.splash(k), swing: () => A.swing(), hit: () => A.punch(), struck: () => A.thump(me.x, me.z), land: (v) => { if (v > 5) A.thump(me.x, me.z); }, chute: () => { A.hit(600, 0.6, 0.6, 0.45); G.mind.heard('somebody came down over the rooftops under a striped parachute'); },
    enter: (c, was) => { A.door(); H.hint('', ''); if (c.s.type === 'car' && G.audio.station < 3) { const s = G.audio.station; setTimeout(() => { if (me.car === c && G.audio.onStation && !G.quietRadio) G.audio.onStation(s); }, 900); } if (was === 'ai') G.mind.heard('a car was borrowed at a red light'); G.story.teach(c.s.type); },
    leave: () => { A.door(); G.story.teach('foot'); },
    jam: (c) => { const w = G.world, g = G.police.nabbing ? null : w.nearestRoad(c.x, c.z, 70, (e) => e.main && e.cls < 7, c.y); if (!g) return; const o = g.e.one ? 0 : g.e.w / 2 - 1.8, f = g.e.one || Math.sin(c.yaw) * g.hx + Math.cos(c.yaw) * g.hz > 0 ? 1 : -1; c.x = g.x - g.hz * o * f; c.z = g.z + g.hx * o * f; c.y = w.floorAt(c.x, c.z, g.y + 0.5) + 0.05; c.yaw = Math.atan2(g.hx * f, g.hz * f); c.vx = c.vy = c.vz = c.wy = c.pitch = c.roll = 0; c.held = null; me.cam.snap = true; H.note('Back on the road'); }, sunk: () => { A.splash(1.6); H.note('The car is full of water'); },
    swept: () => { A.splash(1.2); H.note(G.toldSwept ? 'The current has you' : 'The current has you. Swim across it, not against it, to where it is slower', 7); G.toldSwept = true; },
  });

  // ---------------------------------------------------------------- people who come along ride with you
  G.pals = []; const ride = () => {
    for (let i = G.pals.length - 1; i >= 0; i--) {
      const a = G.pals[i], c = me.car; if (a.inside) { if (!c) { a.inside = false; const L = me.last || me, side = 1.2 + i * 0.7, x = me.x + Math.cos(me.yaw) * side, z = me.z - Math.sin(me.yaw) * side; a.x = x; a.z = z; a.y = G.world.floorAt(x, z, me.y + 0.8); a.gone = false; void L; if (!G.folk.list.includes(a)) G.folk.list.push(a); } continue; }
      if (a.gone || !G.folk.list.includes(a)) { G.pals.splice(i, 1); continue; } const d = hypot(a.x - me.x, a.z - me.z); if (d > 170) { a.keep = false; a.mode = 'lost'; G.pals.splice(i, 1); H.note(`${G.mind.who(a).name} lost sight of you`); continue; }
      if (c && c.s.type !== 'heli' ? d < 5.5 + c.s.L / 2 && c.speed < 3 : c && d < 9) { a.inside = true; G.folk.list.splice(G.folk.list.indexOf(a), 1); A.door(); } else if (a.mode === 'lost' || a.mode === 'walk' || a.mode === 'stand') a.mode = 'follow';
    }
  };

  // ---------------------------------------------------------------- screens without a keyboard
  if (matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches) G.input.device = 'touch';
  const bar = $('touch'), B = {}; for (const b of bar.querySelectorAll('button')) B[b.dataset.b] = b; let state = '';
  const buttons = () => {
    const on = G.input.device === 'touch' && (G.mode === 'play' || G.mode === 'cut'), c = me.car, k = c ? c.s.type : 'foot', use = c ? c.speed < 12 : !!me.near, talk = !c && !!G.talkTo, s = [on, k, use, talk, G.mode, me.chute].join(); if (s === state) return; state = s; bar.hidden = !on; const t = G.input.device === 'touch', b = document.body.classList; if (b.contains('touching') !== t) { b.toggle('touching', t); H.size(); } const cut = G.mode === 'cut', set = (id, show, text) => { B[id].hidden = !show; if (text) B[id].textContent = text; };
    set('gas', c && !cut, k === 'heli' ? 'Up' : 'Go'); set('stop', c && !cut, k === 'heli' ? 'Down' : 'Stop'); set('hand', k === 'car' && !cut, 'Slide'); set('run', !c && !cut); set('jump', !c || cut, cut ? 'Next' : 'Jump'); set('hit', !c && !cut); set('use', use && !cut, c ? 'Get out' : 'Get in'); set('talk', talk && !cut); set('map', !cut); set('menu', true); set('job', !cut); set('radio', k === 'car' && !cut);
  };

  // ---------------------------------------------------------------- every frame
  let t1 = 0, talkT = 100; G.tick = (dt, I) => {
    loose.update(dt); ride(); if ((t1 -= dt) < 0) { t1 = 0.12; buttons(); } if (me.car && A.station === 0 && G.mode === 'play' && !G.story.run) { if (G.mind.due) { talkT = Math.min(talkT, G.mind.due); G.mind.due = 0; } if ((talkT -= dt) < 0) { talkT = 210 + Math.random() * 120; G.mind.host(); } }
    if (I && G.mode === 'play') { if (I.job) G.open('phone'); else if (I.help) G.open('menu'); else if (I.gps && !G.story.run) G.guide(null); if (I.photo) document.body.classList.toggle('photo'); if (I.flip && !me.car) me.cam.yaw = me.yaw; }
    if (I && I.menu && G.mode === 'cut') G.open('menu');
  };
  G.input.onFree = () => { if (G.mode === 'play' || G.mode === 'cut') G.open('menu'); };
  setupPages(G);
}
export { pick, damp, TAU };
