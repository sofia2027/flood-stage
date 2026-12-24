// What moving water carries: streaks of foam, palm fronds, planks and crates. They drift just as fast as the flood model
// says the water runs, and in the same direction, so a current can be seen before it is felt. On still water there are none.

import * as THREE from 'three';
import { Fleet } from './instances.js';
import { material } from './glsl.js';
import { Model } from './shapes.js';
import { WATER, BUILDING } from './world.js';
import { hypot, sat, turn, TAU } from './util.js';

const CUR = { x: 0, z: 0 }, LEAST = 0.15, NEAR = 75;      // m/s, and m around the viewer

// Where the pieces are, without drawing any. Every fifth one is a thing, the rest is foam.
export class Drift {
  constructor(world, n) { this.world = world; this.turn = 0; this.list = Array.from({ length: n }, (_, i) => ({ i, on: false, thing: i % 5 === 0 ? 1 + (i / 5) % 3 : 0, seed: Math.random() })); }
  // Take the speed and level of the water at (x, z). False where a piece cannot float or the water is slower than `least`.
  read(q, x, z, least) {
    const w = this.world, P = w.pulse, cls = w.classAt(x, z); if (cls === BUILDING) return false; const y = P.levelAt(x, z), depth = cls === WATER ? 3 : y - w.heightAt(x, z); if (depth < (q.thing ? 0.2 : 0.06)) return false;
    P.currentAt(x, z, CUR, depth); const v = hypot(CUR.x, CUR.z); if (v < least) return false; q.vx = CUR.x; q.vz = CUR.z; q.v = v; q.y = y; return true;
  }
  // (x, z) is where the viewer is and (fx, fz) where they look
  update(dt, x, z, fx, fz) {
    this.turn = (this.turn + 1) % 4; let tries = 16;
    for (const q of this.list) {
      if (q.on) { q.t += dt; q.x += q.vx * dt; q.z += q.vz * dt; if (q.t > q.life || hypot(q.x - x, q.z - z) > NEAR * 1.3 || (q.i % 4 === this.turn && !this.read(q, q.x, q.z, LEAST * 0.6))) q.on = false; continue; }
      if (tries-- <= 0) continue; const a = Math.atan2(fx, fz) + (Math.random() - 0.5) * 2.6, d = 4 + Math.sqrt(Math.random()) * NEAR, px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d;
      if (this.read(q, px, pz, LEAST)) { q.on = true; q.x = px; q.z = pz; q.t = 0; q.life = 6 + Math.random() * 7; q.yaw = Math.random() * TAU; }
    }
  }
}

const LEAF = [92, 104, 52], DRY = [128, 104, 62], WOOD = [146, 116, 80];
const frond = () => { const m = new Model(); m.box(0.05, 0.04, 2.1, DRY); for (let i = 0; i < 9; i++) for (const s of [-1, 1]) m.save().move(s * 0.2, 0.015, -0.8 + i * 0.21).turn('Y', s * 0.75).box(0.44, 0.012, 0.05, i % 3 ? LEAF : DRY).back(); return m; };
const planks = () => { const m = new Model(); for (const [x, y, a] of [[0, 0, 0], [0.17, 0.02, 0.06], [-0.18, 0.01, -0.05]]) m.save().move(x, y, a).turn('Y', a).box(0.14, 0.04, 1.7, WOOD).back(); return m.save().move(0, 0.05, 0.5).box(0.6, 0.04, 0.1, DRY).back(); };
const crate = () => new Model().box(0.52, 0.26, 0.36, [255, 255, 255], 1);
const COLOURS = [[0.78, 0.2, 0.16], [0.16, 0.36, 0.6], [0.88, 0.86, 0.8], [0.2, 0.45, 0.35], [0.9, 0.62, 0.16]], WHITE = [1, 1, 1];
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S = new THREE.Vector3();

export class Flotsam extends Drift {
  constructor(view, world, solid, n = 200) {
    super(world, n); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]), 3)); g.setIndex([0, 2, 1, 0, 3, 2]);
    this.foam = new Fleet(view, g, material({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      vertex: 'in vec4 aState;out vec2 q;flat out vec2 s;void main(){vec4 w=instanceMatrix*vec4(position,1.);vP=w.xyz;q=position.xz;s=aState.xy;gl_Position=projectionMatrix*viewMatrix*w;}',
      fragment: 'in vec2 q;flat in vec2 s;void main(){float e=(1.-q.x*q.x)*(1.-q.y*q.y),b=vn(vP.xz*5.+s.y*40.);vec3 up=vec3(0,1,0);outCol=vec4(vec3(.86,.9,.92)*(uSunCol*max(uSun.y,0.)*.8+ambient(up)+lamps(vP,up)),s.x*smoothstep(.25,.8,e*(.55+.75*b)));}',
    }), n, { cast: false, mirror: false }); this.foam.mesh.renderOrder = 61;      // right after the water
    this.things = [frond, planks, crate].map((f) => new Fleet(view, f().build(), solid, Math.ceil(n / 15) + 1, { cast: false, mirror: false }));
  }
  draw(dt, time) {
    const F = this.foam; F.begin(); for (const f of this.things) f.begin();
    for (const q of this.list) {
      if (!q.on) continue; const seen = sat(q.t / 0.9) * sat((q.life - q.t) / 0.9);
      if (!q.thing) { F.add(M.compose(P.set(q.x, q.y + 0.035, q.z), Q.setFromEuler(E.set(0, Math.atan2(q.vx, q.vz), 0)), S.set(0.1 + 0.16 * q.seed, 1, (0.35 + q.seed * 0.5) * (0.5 + 1.3 * q.v))), WHITE, seen * sat(q.v * 1.4) * 0.62, q.seed); continue; }
      q.yaw += turn(q.yaw, Math.atan2(q.vx, q.vz)) * (1 - Math.exp(-0.35 * dt)); const bob = time * 1.7 + q.seed * 9; this.things[q.thing - 1].add(M.compose(P.set(q.x, q.y + 0.015 * Math.sin(bob) - 0.3 * (1 - seen), q.z), Q.setFromEuler(E.set(0.05 * Math.sin(bob * 0.8), q.yaw, 0.06 * Math.cos(bob))), S.setScalar(0.75 + 0.5 * q.seed)), COLOURS[q.i % COLOURS.length]);
    }
    F.end(); for (const f of this.things) f.end();
  }
}
