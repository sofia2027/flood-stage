// Drawing many copies of one shape in a single go.

import * as THREE from 'three';
import { material } from './glsl.js';
import { Grid, hypot } from './util.js';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S = new THREE.Vector3();

// Copies that move every frame: call begin(), add() for each, then end().
export class Fleet {
  constructor(view, geometry, material, max, { cast = true, mirror = true, still = false } = {}) {
    const g = geometry; this.max = max; this.n = 0;
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.paint = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    const use = still ? THREE.StaticDrawUsage : THREE.DynamicDrawUsage; this.state.setUsage(use); this.paint.setUsage(use);
    g.setAttribute('aState', this.state); g.setAttribute('aPaint', this.paint);
    const m = this.mesh = new THREE.InstancedMesh(g, material, max);
    m.instanceMatrix.setUsage(use); m.frustumCulled = false; m.matrixAutoUpdate = false; m.count = 0;
    if (cast) { m.layers.enable(1); view.casters.add(m); }
    if (mirror) m.layers.enable(2);
    view.scene.add(m);
  }
  begin() { this.n = 0; }
  add(matrix, paint, a = 0, b = 0, c = 0, d = 0) {
    if (this.n >= this.max) return -1;
    const i = this.n++;
    matrix.toArray(this.mesh.instanceMatrix.array, i * 16);
    const p = this.paint.array, s = this.state.array;
    p[i * 3] = paint[0]; p[i * 3 + 1] = paint[1]; p[i * 3 + 2] = paint[2];
    s[i * 4] = a; s[i * 4 + 1] = b; s[i * 4 + 2] = c; s[i * 4 + 3] = d;
    return i;
  }
  put(x, y, z, yaw, scale, paint, a, b, c, d) { return this.add(M.compose(P.set(x, y, z), Q.setFromEuler(E.set(0, yaw, 0)), S.setScalar(scale)), paint, a, b, c, d); }
  end() {
    const m = this.mesh; m.count = this.n; m.visible = this.n > 0; if (!this.n) return;
    for (const a of [m.instanceMatrix, this.state, this.paint]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
  }
}

// The soft dark patch where something meets the ground. Without it, things in the shade float.
const DARK = [0, 0, 0];
export class Contact extends Fleet {
  constructor(view, max = 170) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]), 3)); g.setIndex([0, 2, 1, 0, 3, 2]);
    super(view, g, material({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      vertex: 'in vec4 aState;out vec2 q;flat out vec2 s;void main(){vec4 w=instanceMatrix*vec4(position,1.);vP=w.xyz;q=position.xz;s=aState.xy;gl_Position=projectionMatrix*viewMatrix*w;}',
      // s.y is 0 for a round patch and 1 for a square one
      fragment: 'in vec2 q;flat in vec2 s;void main(){vec2 k=abs(q);float r=mix(length(q),pow(pow(k.x,5.)+pow(k.y,5.),.2),s.y);outCol=vec4(0.,0.,0.,s.x*(1.-smoothstep(mix(.1,.5,s.y),1.,r)));}',
    }), max, { cast: false, mirror: false }); this.mesh.renderOrder = -5;
  }
  // a patch of half-width w and half-length l under the matrix m, or round at (x, y, z)
  under(m, w, l, dark) { this.add(M.makeScale(w, 1, l).setPosition(0, 0.035, 0).premultiply(m), DARK, dark, 1); }
  spot(x, y, z, r, dark) { this.add(M.makeScale(r, 1, r).setPosition(x, y + 0.03, z), DARK, dark, 0); }
}

// Copies that stay put: only those near the viewer, in a band of distances, are sent.
export class Scatter {
  // items: [{ x, y, z, yaw, s, paint, state }]
  constructor(view, geometry, material, items, { near = 0, far = 300, max = 1500, cast = true, mirror = true, grid = 80 } = {}) {
    this.near = near; this.far = far; this.grid = new Grid(grid); this.items = items; this.size = grid;
    this.fleet = new Fleet(view, geometry, material, Math.min(max, items.length || 1), { cast, mirror, still: true });
    this.fleet.mesh.userData = { near, far }; this.lim = 1;
    for (const it of items) {
      it.m = it.m || new THREE.Matrix4().compose(P.set(it.x, it.y, it.z), Q.setFromEuler(E.set(it.tilt || 0, it.yaw || 0, it.roll || 0)), S.set(it.s || 1, it.sy || it.s || 1, it.s || 1)).elements.slice();
      this.grid.add(it.x, it.z, it);
    }
    this.at = [1e9, 1e9]; this.dir = [0, 0]; this.dirty = true; this.wrap = new THREE.Matrix4();
  }
  // (fx, fz) is the way the viewer looks. Things outside the view are left out: `lim` is the
  // cosine of the widest angle that can still be seen.
  update(x, z, fx, fz, force = false, lim = -0.15) {
    const moved = hypot(x - this.at[0], z - this.at[1]);
    if (!force && !this.dirty && moved < Math.max(6, this.far * 0.03) && fx * this.dir[0] + fz * this.dir[1] > 0.93 && lim > this.lim - 0.08) return;
    this.at = [x, z]; this.dir = [fx, fz]; this.dirty = false; this.lim = lim;
    const f = this.fleet, n2 = this.near * this.near, r2 = this.far * this.far; f.begin();
    this.grid.near(x, z, this.far, (it) => {
      if (it.gone) return;
      const dx = it.x - x, dz = it.z - z, d = dx * dx + dz * dz;
      if (d < n2 || d >= r2) return;
      if (d > 4900 && dx * fx + dz * fz < lim * Math.sqrt(d)) return;
      this.wrap.fromArray(it.m); const s = it.state;
      f.add(this.wrap, it.paint || ONE, s ? s[0] : 0, s ? s[1] : 0, s ? s[2] : 0, s ? s[3] : 0);
    });
    f.end();
  }
}
const ONE = [1, 1, 1];
