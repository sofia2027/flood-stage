// Flood Stage. Loads the city, then runs it.

import * as THREE from 'three';
import { World } from './world.js';
import { buildCity } from './city.js';
import { buildWater } from './water.js';
import { Sky } from './sky.js';
import { View } from './render.js';
import { U, detailTexture, objectMaterial } from './glsl.js';
import { buildProps } from './props.js';
import { Effects } from './fx.js';
import { Flotsam } from './flotsam.js';
import { Cars } from './cars.js';
import { Traffic } from './traffic.js';
import { Folk } from './folk.js';
import { Police } from './police.js';
import { Player } from './player.js';
import { Crowd, Figure, LEADS } from './people.js';
import { Ribbon } from './ribbon.js';
import { CityMap } from './map.js';
import { Hud, $, css } from './hud.js';
import { Input } from './input.js';
import { neighbourhood } from './miami.js';
import { WATER } from './world.js';
import { extend } from './extend.js';
import { STORY } from './story.js';
import { clamp, lerp, damp, sat, hypot, dayOf, dateText, trouble } from './util.js';

const DAY = 1440;                                                // real seconds in one day of the game
const PHONE = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
const G = window.flood = { mode: 'title', t: 0, cash: 120, time: 0, set: { quality: PHONE ? 'medium' : 'high', gates: 'story', sound: 0.8, music: 0.6, sens: 1, invert: false, voice: false, who: 0 } };

// ---------------------------------------------------------------- saved between visits
const KEY = 'flood-stage-1';
G.save = () => { try { if (G.view) G.set.scale = +(G.view.scale / G.view.q.max).toFixed(2); localStorage.setItem(KEY, JSON.stringify({ set: G.set, cash: G.cash, chapter: G.story ? G.story.done : G.chapter || 0, t: G.t })); } catch { /* private window: play without saving */ } };
try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) { Object.assign(G.set, s.set); G.cash = s.cash ?? G.cash; G.chapter = s.chapter || 0; } } catch { /* start fresh */ }

// ---------------------------------------------------------------- loading, with honest progress
const note = (s, k) => { $('t-note').textContent = s; if (k !== undefined) $('t-bar').firstElementChild.style.width = Math.round(k * 100) + '%'; };
async function fetchJson(url, size, got) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url} answered ${r.status}`); if (!r.body) return r.json();
  const reader = r.body.getReader(), parts = []; let n = 0; for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length; got(n, size); } return JSON.parse(await new Blob(parts).text());
}

// Let the page draw between two steps. In a tab nobody is looking at, timers run once a second, so use a message there.
const breathe = () => new Promise((r) => { if (!document.hidden) return setTimeout(r); const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

async function load() {
  const sizes = [9.69e6, 2.67e6], got = [0, 0], show = () => { const a = got[0] + got[1], b = sizes[0] + sizes[1]; note(`Fetching the city: ${(a / 1e6).toFixed(1)} of ${(b / 1e6).toFixed(1)} MB`, Math.min(1, a / b) * 0.45); };
  const [d, p] = await Promise.all([fetchJson('data/world.json', sizes[0], (n) => { got[0] = n; show(); }), fetchJson('data/pulse.json', sizes[1], (n) => { got[1] = n; show(); })]);
  const tick = async (s, k) => { note(s, 0.45 + k * 0.5); await breathe(); };
  await tick('Reading the map', 0); const world = G.world = new World(d, p); world.pulse.set(G.set.gates);
  const view = G.view = new View($('view'), G.set.quality, G.set.scale); detailTexture(view.r);
  let step = 0; G.city = await buildCity(world, view.scene, async (s) => tick(s, Math.min(0.62, 0.05 + 0.1 * step++))); for (const c of G.city.casters) { c.layers.enable(1); view.casters.add(c); }
  G.solid = objectMaterial(); G.props = await buildProps(world, view, (s, k) => tick(s, 0.62 + k * 0.2), G.solid);
  await tick('Filling the bay', 0.86); G.water = buildWater(world, view.scene); G.sky = new Sky(view.r, view.scene, { lat: 25.777, lon: -80.173, utc: -4 }); G.fx = new Effects(view, world); G.flotsam = new Flotsam(view, world, G.solid);
  await tick('Starting the engines', 0.9); G.cars = new Cars(view, world, G.solid, G.fx, G.water); G.cars.posts = G.props.posts; const q = view.q.trees; G.traffic = new Traffic(world, G.cars, G.props, q); G.folk = new Folk(world, q); G.folk.beds = G.props.beds; G.traffic.folk = G.folk.list; G.police = new Police(world, G.cars, G.folk, G.traffic, G.fx); G.crowd = new Crowd(view);
  G.me = new Player(world, G.cars, G.folk, G.police, G.fx, G.water); G.me.f.setLook(LEADS[G.set.who]); G.ribbon = new Ribbon(world, view.scene); G.map = new CityMap(world); G.hud = new Hud(world, G.map); G.input = new Input($('view')); G.input.sens = G.set.sens; G.input.invert = G.set.invert; G.hood = neighbourhood;
  await tick('Waking the neighbours', 0.95); await extend(G);
  await tick('Polishing the chrome', 0.98); await view.warm();
}

// ---------------------------------------------------------------- places on the corner map
G.places = () => { const L = []; for (const m of G.fx.markers) L.push({ x: m.x, z: m.z, col: css(m.col), r: 5 }); if (G.goalAt) L.push({ x: G.goalAt.x, z: G.goalAt.z, col: '#ffd24a', r: 5.2 }); if (G.story) L.push(...G.story.dots()); if (G.me.last && !G.me.car && !G.me.last.gone && G.me.last.mode !== 'rail') L.push({ x: G.me.last.x, z: G.me.last.z, col: '#e8f3fa', r: 3, clip: true }); return L; };

G.guide = (x, z) => { G.goalAt = x === null || x === undefined ? null : { x, z }; G.routeT = 0; if (!G.goalAt) G.map.route = null; };
function reroute(dt) {
  if (!G.goalAt) return; if ((G.routeT -= dt) > 0) return; G.routeT = 2.2; const b = G.me.car;
  if (b && b.s.type === 'boat') {
    const air = b.id === 'airboat';
    // a boat keeps its line until it strays from it
    const R = G.map.route; if (R && R.sail && R.gx === G.goalAt.x && R.gz === G.goalAt.z) { let bi = 0, bd = 1e9; for (let i = 0; i < R.length - 1; i++) { const p = R[i], q = R[i + 1], dx = q.x - p.x, dz = q.z - p.z, t = clamp(((b.x - p.x) * dx + (b.z - p.z) * dz) / (dx * dx + dz * dz || 1), 0, 1), d = hypot(b.x - p.x - dx * t, b.z - p.z - dz * t); if (d < bd) { bd = d; bi = i; } } if (bd < (air ? 25 : 45)) { R.splice(0, bi + 1, { x: b.x, z: b.z }); return; } }
    const L = hypot(G.goalAt.x - b.x, G.goalAt.z - b.z) > (air ? 25 : 60) ? G.world.sail(b.x, b.z, G.goalAt.x, G.goalAt.z, air) : null; if (L) { L.sail = true; L.gx = G.goalAt.x; L.gz = G.goalAt.z; } G.map.route = L; return;
  }
  if (b && b.s.type !== 'car') { G.map.route = null; return; } if (hypot(G.goalAt.x - G.me.x, G.goalAt.z - G.me.z) < 25) { G.map.route = null; return; } const r = G.world.route(G.me.x, G.me.z, G.goalAt.x, G.goalAt.z, false, G.me.y); G.map.route = r;
}
G.reroute = () => { G.routeT = 0; reroute(0); };

// ---------------------------------------------------------------- is there water in sight?
function wetNear(c) { const w = G.world; for (const r of [25, 70, 150, 290]) for (let i = 0; i < 10; i++) { const a = i * 0.6283 + r; if (w.classAt(c.x + Math.sin(a) * r, c.z + Math.cos(a) * r) === WATER) return true; } return w.pulse.depthAt(c.x, c.z) > 0; }

// ---------------------------------------------------------------- one frame
const NONE = { mx: 0, my: 0, throttle: 0, steer: 0, lift: 0 };
G.step = (dt) => {
  const w = G.world, me = G.me, P = w.pulse, driving = me.car ? me.car.s.type : null, I = G.input.read(driving); G.I = I; const play = G.mode === 'play'; if (play) G.controls(I);
  const live = G.mode === 'play' || G.mode === 'talk' || G.mode === 'title' || G.mode === 'cut'; if (live) {
    if (!G.hold) G.t += dt * 24 / DAY * (G.fast || 1); if (G.t >= 365 * 24) G.t -= 365 * 24; G.time += dt; const now = G.now = P.update(G.t), hour = G.t % 24; void now;
    U.uTime.value = G.time; if (G.mode !== 'title') me.update(dt, play ? I : NONE, G.time);   // behind the title page nobody is in the city yet
    G.police.view = { x: me.cam.x, y: me.cam.y, z: me.cam.z, dx: me.cam.lx, dz: me.cam.lz };
    G.traffic.update(dt, G.time, hour, me, me.cam, { x: me.cam.lx, z: me.cam.lz }); G.cars.update(dt, G.time); G.police.update(dt, G.time, me); G.folk.update(dt, G.time, hour, me, me.cam, G.cars, { x: me.cam.lx, z: me.cam.lz }); if (G.story && G.mode !== 'title') G.story.update(dt, I); if (G.tick) G.tick(dt, I); if (G.audio) G.audio.update(G, dt); if (G.mode !== 'title') G.hud.frame(G, dt); reroute(dt);
  }
  return I;
};
G.draw = (dt, I) => {
  const w = G.world, me = G.me, view = G.view, cam = view.cam, day = Math.floor(G.t / 24), hour = G.t % 24, now = w.pulse.now; if (G.shot) G.shot(dt, cam); else me.look(dt, G.mode === 'play' ? I : NONE, cam, G.fx.shake); const c = cam.position, look = cam.getWorldDirection(V1), L = hypot(look.x, look.z) || 1, fx = look.x / L, fz = look.z / L, night = U.uNight.value;
  G.sky.update(w.pulse.year, day, hour, now, w.pulse.windDir(G.t), dt); G.water.update(c, now, dt); G.city.update(c.x, c.z); const th = Math.tan(cam.fov * 0.00873), wide = Math.atan2(th * cam.aspect, L - th * Math.abs(look.y)); const lim = Math.cos(Math.min(Math.PI, wide + 0.42)), sees = (x, z) => { const dx = x - c.x, dz = z - c.z, d = hypot(dx, dz); return d < 22 || dx * fx + dz * fz > lim * d; }; G.props.update(c, fx, fz, G.time, dt, now.sea, lim); G.focus = G.shot ? V2.set(c.x + fx * 30, w.heightAt(c.x + fx * 30, c.z + fz * 30), c.z + fz * 30) : V2.set(me.x, me.y, me.z);
  if (night > 0.02) { G.props.shine(G.focus.x, G.focus.z); } G.cars.draw(c, night, sees); G.ribbon.update(G.t, dt, view, G.focus);
  const b = G.police.beam; if (b) { const y = w.floorAt(b.spot.x, b.spot.z, b.c.y - 4); G.fx.searchlight({ x: b.c.x, y: b.c.y + 0.4, z: b.c.z }, { x: b.spot.x, y, z: b.spot.z }, 7.5); view.light(b.spot.x, b.spot.z, 11, 11, 1, 0, 0, 1.1, 1.25, 1.4); } else G.fx.searchlight(null);
  G.crowd.begin(); if (G.mode !== 'title' && (me.shown || !me.car)) G.crowd.add(me.f); for (const a of G.folk.list) if ((a.dist ?? 0) < 175 && sees(a.f.x, a.f.z)) G.crowd.add(a.f); if (G.extra) for (const f of G.extra) G.crowd.add(f); feet(G); G.crowd.end(c.x, c.z); G.fx.dry = c.y > 260; G.fx.update(dt, c); if (c.y < 90) { G.flotsam.update(dt, c.x, c.z, fx, fz); G.flotsam.draw(dt, G.time); } if (G.chute) G.chute(me);
  if ((G.wetT = (G.wetT || 0) - dt) < 0) { G.wetT = 0.4; G.wet = wetNear(c); } const lv = w.pulse.levelAt(c.x, c.z), dry = !G.wet && U.uWet.value > 0.22 && now.sea < 9, mirrorY = G.wet ? lv : dry ? w.floorAt(G.focus.x, G.focus.z, G.focus.y + 0.6) + 0.02 : null;
  G.blur = damp(G.blur || 0, me.car && me.car.s.type !== 'heli' ? sat((me.speed - 24) / 40) : 0, 3, dt); view.render({ focus: G.focus, mirrorY, mirrorFar: !!G.wet, exposure: G.sky.exposure, lampX: G.focus.x, lampZ: G.focus.z, blur: G.blur, hurt: (me.flash || 0) * 0.8, white: 0, fade: G.black || 0, drops: U.uRain.value * (me.car ? 0.7 : 0.5) * (G.shot ? 0 : 1), saturation: 1.1 });
};
const V1 = new THREE.Vector3(), V2 = new THREE.Vector3();
// soft shadows where people stand, lie or sit on dry ground
function feet(G) {
  const S = G.cars.contact, me = G.me, c = G.view.cam.position; if (G.mode !== 'title' && !me.car && me.depth < 0.05 && !(me.air > 0.12)) S.spot(me.x, me.y, me.z, 0.5, 0.6);
  for (const a of G.folk.list) { const d = Math.hypot(a.f.x - c.x, a.f.z - c.z); if (d < 48 && !(a.deep > 0.05)) S.spot(a.f.x, a.f.y, a.f.z, 0.5, 0.6 * (1 - sat((d - 30) / 18))); }
  S.end();
}

let last = 0; function loop(ts) {
  requestAnimationFrame(loop); if (G.halt) return; const ms = last ? ts - last : 16; last = ts; if (G.mode === 'pause' && !G.redraw) return; G.redraw = false; const dt = clamp(ms / 1000, 0.001, 0.05); const I = G.step(dt); G.draw(dt, I); G.view.adapt(ms);
}

// ---------------------------------------------------------------- buttons that work everywhere
G.controls = (I) => {
  const me = G.me, H = G.hud; if (I.menu) return G.open('menu'); if (I.map) return G.open('atlas'); if (I.pulse) return G.open('pulse'); if (I.river) { G.ribbon.on = !G.ribbon.on; H.note(G.ribbon.on ? 'River ribbon on' : 'River ribbon off'); }
  if (I.radio && G.audio) G.audio.nextStation(); const a = !me.car && me.near; if (a) H.hint(G.key('E', 'Get in'), `Get in the ${a.s.name}`.replace('the Taxi', 'taxi')); else if (!me.car && G.talkTo) H.hint(G.key('T', 'Talk'), G.talkTo.friend ? `Talk to ${G.talkTo.friend}` : 'Talk'); else if (me.fell > 5 && !me.chute && me.vy < -9) H.hint(G.key('Space', 'Jump'), 'Open the parachute'); else H.hint('', '');
  G.talkTo = me.car ? null : G.folk.near(me.x, me.z, 2.5, (p) => p.mode !== 'down' && p.mode !== 'rise' && p.mode !== 'flee' && p.kind !== 'cop'); if (I.talk && G.talkTo && G.talk) G.talk(G.talkTo);
};
G.key = (k, touch) => (G.input.device === 'touch' ? touch : G.input.device === 'pad' ? { E: 'Y', T: '▼', Space: 'X', M: 'View', Enter: 'A' }[k] || k : k);

// ---------------------------------------------------------------- pages over the game
G.open = (id) => { G.before = G.mode === 'pause' ? G.before : G.mode; G.mode = 'pause'; G.sheet = id; $(id).hidden = false; document.body.classList.add('reading'); G.input.unlock(); G.input.free = true; if (G.audio) G.audio.pause(true); if (G.mind) G.mind.hold(true); if (G['open_' + id]) G['open_' + id](); };
G.shut = () => { if (!G.sheet) return; $(G.sheet).hidden = true; G.sheet = null; document.body.classList.remove('reading'); G.mode = G.before || 'play'; G.input.free = false; G.input.tap = {}; last = 0; if (G.audio) G.audio.pause(false); if (G.mind) G.mind.hold(false); $('view').focus({ preventScroll: true }); if (G.input.device !== 'touch') G.input.lock(); G.save(); };
addEventListener('keydown', (e) => { if (G.sheet && (e.code === 'Escape' || (e.code === 'KeyM' && G.sheet === 'atlas') || (e.code === 'KeyP' && G.sheet === 'pulse') || (e.code === 'KeyJ' && G.sheet === 'phone'))) { e.preventDefault(); e.stopImmediatePropagation(); G.shut(); } }, true);
document.querySelectorAll('[data-shut]').forEach((b) => b.addEventListener('click', () => G.shut())); $('resume').addEventListener('click', () => G.shut());

// ---------------------------------------------------------------- the title: a slow flight over the evening city
G.fly = () => { let s = 0; const P = [[-300, 95, 900, -1700, 60, -300], [3900, 40, 700, 4150, 12, -500], [-2300, 70, 620, -3600, 25, -700]], K = 17; G.shot = (dt, cam) => { s += dt; const i = Math.floor(s / K) % P.length, u = (s % K) / K, a = P[i]; cam.fov = 56; cam.updateProjectionMatrix(); cam.position.set(a[0] + (u - 0.5) * 190, a[1] + u * 12, a[2] - (u - 0.5) * 130); cam.lookAt(a[3], a[4], a[5]); G.black = Math.max(0, 1 - Math.min(u, 1 - u) * K * 1.3); const m = G.me; m.x = cam.position.x + (a[3] - a[0]) * 0.05; m.z = cam.position.z + (a[5] - a[2]) * 0.05; m.y = 2; m.cam.x = cam.position.x; m.cam.y = cam.position.y; m.cam.z = cam.position.z; }; };

// Another tab in front: the picture stops by itself, so the sound has to stop too.
document.addEventListener('visibilitychange', () => { last = 0; if (G.audio) G.audio.pause(document.hidden || !!G.sheet); });
// The graphics card can be taken away, after sleep for instance. The city lives on the card, so it has to be loaded again.
addEventListener('webglcontextrestored', (e) => e.stopImmediatePropagation(), true);
$('view').addEventListener('webglcontextlost', () => {
  const why = 'The graphics card was reset. Click or press a key to load the city again.'; G.halt = true; G.save(); if (G.audio) G.audio.pause(true);
  if (G.hud && G.mode !== 'title') { if (G.sheet) $(G.sheet).hidden = true; document.body.classList.remove('reading', 'cut'); $('hud').hidden = false; G.hud.card('The picture stopped', why, 'bad', 1e9); } else { $('t-load').hidden = false; $('t-go').hidden = true; note(why, 0); }
  setTimeout(() => { for (const k of ['keydown', 'pointerdown']) addEventListener(k, () => location.reload(), { once: true, capture: true }); }, 700);
});

// `how` is true for the story, 'flood' for the rescue alone, and false to look around
G.begin = (how) => {
  const t = $('title'); t.classList.add('off'); setTimeout(() => (t.hidden = true), 900); G.shot = null; G.black = 0; $('hud').hidden = false; G.hud.size(); G.input.free = false; G.input.lock(); G.mode = 'play'; G.traffic.me = G.me; for (const c of [...G.cars.list]) G.cars.remove(c); G.folk.list.length = 0; if (G.audio) G.audio.start(); $('view').focus({ preventScroll: true });
  if (G.story) G.story.begin(how); else G.me.place(-2925, 560, 1.2); G.me.fresh = true;
};

load().then(() => {
  note('Ready', 1); const P = G.world.pulse; G.t = dayOf(P.year, 10, 12) * 24 + 7.9; P.update(G.t); G.me.place(-1500, 0, 1); G.fly(); $('t-load').hidden = true; $('t-go').hidden = false; const box = $('t-who');
  LEADS.forEach((l, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(i === G.set.who)); b.innerHTML = `<i style="background:${css(l.skin)};border-color:${css(l.top)}"></i>`; b.append(l.name); b.addEventListener('click', () => { G.set.who = i; G.me.f.setLook(l); [...box.children].forEach((c, j) => c.setAttribute('aria-checked', String(j === i))); }); box.append(b); });
  if (G.chapter) { const [a, b] = $('t-start').children, s = STORY[G.chapter]; a.textContent = 'Carry on'; b.textContent = s ? `Chapter ${G.chapter + 1} of ${STORY.length}: ${s.name}` : 'The story is told, the city is yours'; }
  $('t-start').addEventListener('click', () => G.begin(true)); $('t-flood').addEventListener('click', () => G.begin('flood')); $('t-free').addEventListener('click', () => G.begin(false)); addEventListener('resize', () => { G.view.resize(); G.redraw = true; }); G.ready = true; requestAnimationFrame(loop);
}).catch((e) => { console.error(e); $('t-bar').hidden = true; note(trouble(e)); });
export { G, lerp, dateText, Figure };
