// Keyboard, mouse, gamepad and touch, all turned into the same few numbers.

import { clamp } from './util.js';

const KEYS = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'space', ShiftLeft: 'shift', ShiftRight: 'shift', ControlLeft: 'ctrl' };
const TAPS = { KeyE: 'use', KeyT: 'talk', KeyF: 'hit', KeyM: 'map', KeyR: 'radio', KeyJ: 'job', KeyV: 'river', KeyP: 'pulse', KeyH: 'help', Escape: 'menu', Enter: 'ok', KeyC: 'back', KeyK: 'photo', KeyX: 'skip', KeyG: 'gps' };

export class Input {
  constructor(el) {
    this.el = el; this.key = {}; this.tap = {}; this.mouse = [0, 0]; this.locked = false; this.typing = false; this.touch = { on: false, x: 0, y: 0, btn: {} }; this.pad = null; this.sens = 1; this.invert = false; this.free = true; this.wheel = 0; this.drag = null;
    // Escape opens the menu here. Saying so early keeps claude.ai from also taking it as "stop reading aloud".
    addEventListener('keydown', (e) => { if (e.code === 'Escape' && !this.free && !this.typing) e.preventDefault(); }, true);
    addEventListener('keydown', (e) => { if (this.typing || e.metaKey || (e.ctrlKey && e.code !== 'ControlLeft')) return; const k = KEYS[e.code], t = TAPS[e.code]; if (k) { if (!this.key[k] && k === 'space') this.tap.jump = true; this.key[k] = true; } if (t && !e.repeat) this.tap[t] = true; if (k || (t && e.code !== 'Escape')) { this.device = 'keys'; if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); } });
    addEventListener('keyup', (e) => { const k = KEYS[e.code]; if (k) this.key[k] = false; });
    addEventListener('blur', () => { this.key = {}; });
    document.addEventListener('pointerlockchange', () => { const was = this.locked; this.locked = document.pointerLockElement === el; if (was && !this.locked && this.onFree) this.onFree(); });
    el.addEventListener('mousedown', (e) => { if (this.free) return; this.device = 'keys'; if (!this.locked) { this.drag = [e.clientX, e.clientY]; this.lock(); } else if (e.button === 0) this.tap.hit = true; if (e.button === 2) this.key.back = true; });
    addEventListener('mouseup', (e) => { this.drag = null; if (e.button === 2) this.key.back = false; }); el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => { if (this.locked) { this.mouse[0] += e.movementX; this.mouse[1] += e.movementY; } else if (this.drag) { this.mouse[0] += (e.clientX - this.drag[0]) * 1.6; this.mouse[1] += (e.clientY - this.drag[1]) * 1.6; this.drag = [e.clientX, e.clientY]; } });
    el.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true }); this._touch();
  }
  lock() { try { const p = this.el.requestPointerLock && this.el.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* dragging still turns the camera */ } }
  unlock() { if (this.locked) document.exitPointerLock(); }

  _touch() {
    const T = this.touch, ids = {}; const start = (e) => { if (this.free) return; for (const t of e.changedTouches) { T.on = true; this.device = 'touch'; if (t.clientX < innerWidth * 0.42 && t.clientY > innerHeight * 0.3) ids[t.identifier] = { kind: 'stick', x: t.clientX, y: t.clientY }; else ids[t.identifier] = { kind: 'look', x: t.clientX, y: t.clientY }; } e.preventDefault(); };
    const move = (e) => { for (const t of e.changedTouches) { const q = ids[t.identifier]; if (!q) continue; if (q.kind === 'stick') { T.x = clamp((t.clientX - q.x) / 52, -1, 1); T.y = clamp((q.y - t.clientY) / 52, -1, 1); if (this.onStick) this.onStick(q.x, q.y, T.x, T.y); } else { this.mouse[0] += (t.clientX - q.x) * 2.4; this.mouse[1] += (t.clientY - q.y) * 2.4; q.x = t.clientX; q.y = t.clientY; } } e.preventDefault(); };
    const end = (e) => { for (const t of e.changedTouches) { const q = ids[t.identifier]; if (q && q.kind === 'stick') { T.x = T.y = 0; if (this.onStick) this.onStick(null); } delete ids[t.identifier]; } };
    this.el.addEventListener('touchstart', start, { passive: false }); this.el.addEventListener('touchmove', move, { passive: false }); this.el.addEventListener('touchend', end); this.el.addEventListener('touchcancel', end);
  }
  // buttons drawn on the screen call these
  press(name, down) { if (down) this.tap[name] = true; this.touch.btn[name] = down; this.device = 'touch'; }

  // What the player is asking for right now.
  read(driving) {
    const K = this.key, T = this.touch, B = T.btn, o = { mx: (K.right ? 1 : 0) - (K.left ? 1 : 0), my: (K.up ? 1 : 0) - (K.down ? 1 : 0), run: !!K.shift || !!B.run, hand: !!K.space || !!B.hand, back: !!K.back, jump: !!this.tap.jump, lift: (K.space || B.hand ? 1 : 0) - (K.shift || K.ctrl || B.run ? 1 : 0), horn: false, side: 0 };
    o.throttle = o.my; o.steer = o.mx; for (const t of ['use', 'talk', 'hit', 'map', 'radio', 'job', 'river', 'pulse', 'help', 'menu', 'ok', 'photo', 'skip', 'gps']) o[t] = !!this.tap[t]; if (this.tap.back) o.flip = true;
    const s = 0.0024 * this.sens; o.lx = this.mouse[0] * s; o.ly = this.mouse[1] * s * (this.invert ? -1 : 1); this.mouse[0] = this.mouse[1] = 0; o.wheel = this.wheel; this.wheel = 0;
    if (T.x || T.y) { o.mx = o.steer = T.x; o.my = T.y; o.throttle = Math.abs(T.y) > 0.2 ? T.y : 0; if (T.y > 0.92 && !driving) o.run = true; }
    if (B.gas) o.throttle = 1; if (B.stop) o.throttle = -1; if (driving === 'heli' && B.gas) o.lift = 1; if (driving === 'heli' && B.stop) o.lift = -1; if (driving === 'heli' && (B.gas || B.stop)) o.throttle = T.y;
    const g = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p && p.connected) : null;
    if (g) {
      const d = (v) => (Math.abs(v) < 0.14 ? 0 : v), b = (i) => (g.buttons[i] ? g.buttons[i].value : 0), was = this.pad || [], hit = (i) => b(i) > 0.5 && !(was[i] > 0.5); if (d(g.axes[0]) || d(g.axes[1]) || g.buttons.some((q) => q.pressed)) this.device = 'pad';
      if (this.device === 'pad') { o.mx = d(g.axes[0]); o.my = -d(g.axes[1]); o.steer = o.mx; const a = d(g.axes[2]) * 0.05 * this.sens, e = d(g.axes[3]) * 0.034 * this.sens; o.lx += a; o.ly += e * (this.invert ? -1 : 1); o.throttle = b(7) - b(6); o.hand = b(0) > 0.5; o.run = b(0) > 0.5; o.jump = hit(2); if (driving === 'heli') { o.lift = b(7) - b(6); o.throttle = o.my; } }
      if (hit(3)) o.use = true; if (hit(1)) o.hit = true; if (hit(13)) o.talk = true; if (hit(14)) o.radio = true; if (hit(15)) o.river = true; if (hit(12)) o.job = true; if (hit(8)) o.map = true; if (hit(9)) o.menu = true; if (b(11) > 0.5) o.back = true; if (hit(0)) o.ok = true; this.pad = g.buttons.map((q) => q.value);
    }
    this.tap = {}; return o;
  }
}
