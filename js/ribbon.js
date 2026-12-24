// The river as riverpulse draws it: a ribbon standing on the water. Its height is the
// library's own rule, the smaller of k·√flow and a ceiling, and its colour is the library's
// own scale, today's flow against that reach's usual flow. Here it is made of light.

import * as THREE from 'three';
import { material, U } from './glsl.js';
import { clamp, lerp, hypot, sat } from './util.js';

export class Ribbon {
  constructor(world, scene) {
    this.world = world; this.on = true; this.fade = 1; const P = world.pulse, D = P.d; this.reaches = D.reaches; const N = this.N = Math.min(16, D.reaches.length);
    const pos = [], inf = [], ix = [];
    // Inside the city the two lowest reaches follow the mapped river bed, which is finer than
    // the river network riverpulse reads; everywhere else the library's own lines are used.
    const own = (r) => { const o = []; for (let i = 0; i < r.line.length; i += 2) o.push(r.line[i], r.line[i + 1]); return o; }, bed = []; for (let i = 0; i < P.line.length; i += 2) bed.push([P.line[i], -P.line[i + 1]]);
    const cut = D.reaches[0].line[0], lines = D.reaches.slice(0, N).map((r, id) => (id === 0 ? bed.filter((p) => p[0] >= cut).flat() : id === 1 ? [...own(r).reduce((a, v, i, all) => (i % 2 === 0 && v < bed[0][0] - 60 ? [...a, v, all[i + 1]] : a), []), ...bed.filter((p, i) => p[0] < cut || (bed[i - 1] && bed[i - 1][0] < cut)).flat()] : own(r)));
    lines.forEach((L, id) => {
      const n = L.length / 2; let s = 0;
      const pts = []; for (let i = 0; i < n; i++) { const x = L[i * 2], z = -L[i * 2 + 1]; if (i) { const px = L[i * 2 - 2], pz = -L[i * 2 - 1], d = hypot(x - px, z - pz), k = Math.max(1, Math.round(d / 40)); for (let q = 1; q <= k; q++) pts.push([lerp(px, x, q / k), lerp(pz, z, q / k), s + d * q / k]); s += d; } else pts.push([x, z, 0]); }
      pts.forEach(([x, z, a], i) => { const v = pos.length / 3; for (const up of [0, 0.5, 1]) { pos.push(x, up, z); inf.push(id, a, i === 0 || i === pts.length - 1 ? 0 : 1); } if (i) for (const o of [0, 1]) ix.push(v - 3 + o, v + o, v + 1 + o, v - 3 + o, v + 1 + o, v - 2 + o); });
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('aI', new THREE.BufferAttribute(new Float32Array(inf), 3)); g.setIndex(ix);
    this.u = { uH: { value: new Float32Array(N) }, uC: { value: Array.from({ length: N }, () => new THREE.Vector3()) }, uV: { value: new Float32Array(N) }, uShow: { value: 1 }, uBase: { value: 0 } };
    const m = material({ defines: { N_R: N }, uniforms: this.u,
      vertex: `in vec3 aI;uniform float uH[N_R];uniform vec3 uC[N_R];uniform float uV[N_R];uniform float uBase;out vec2 q;out vec3 c;out float sp;out float hh;
        void main(){int i=int(aI.x+.5);float s=aI.y,h=uH[i];q=vec2(s,position.y);c=uC[i];sp=uV[i];
         float w=sin(s*.011-uTime*sp*.5)*.5+sin(s*.027-uTime*sp*.9)*.3;h*=1.+.10*w;hh=h;
         vP=vec3(position.x,uBase+position.y*h,position.z);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
      fragment: `in vec2 q;in vec3 c;in float sp;in float hh;uniform float uShow;
        void main(){float d=distance(vP,cameraPosition),up=q.y;
         float n=vn(vec2(q.x*.016-uTime*sp*.32,up*2.6))*.6+vn(vec2(q.x*.05-uTime*sp*.8,up*7.))*.4;
         float body=(.16+.52*n*n)*(1.-.55*up),edge=smoothstep(1.-2.2/hh,1.,up)*smoothstep(1.,1.-.25/hh,up);
         float beat=pow(max(0.,sin(q.x*.0052-uTime*sp*.42)),22.);                    // the pulse going downstream
         float a=body*(.62+beat*1.5)+edge*(1.5+beat*3.5)+smoothstep(.06,0.,up)*.6;
         a*=mix(.34,1.,uNight)*uShow*smoothstep(5.,60.,d);
         vec3 l=c*c*1.55*a;vec3 dir=(vP-cameraPosition)/d;float f=exp(-pow(d*uFog.x*.55,1.3));
         outCol=vec4(l*f*mix(1.7,1.25,uNight),0.);}`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 72; this.mesh.layers.enable(2); scene.add(this.mesh); this.col = [1, 1, 1];
  }
  // riverpulse: h = min(k * sqrt(q), h_max)
  height(q) { const D = this.world.pulse.d; return Math.min(D.hk * Math.sqrt(Math.max(q, 0)), D.hmax); }
  update(t, dt, view, me) {
    const P = this.world.pulse, D = P.d, f = clamp(t / 24 - 0.5, 0, P.days - 1.001), i = f | 0, u = f - i, k = u * u * (3 - 2 * u); this.fade += ((this.on ? 1 : 0) - this.fade) * (1 - Math.exp(-3 * dt)); this.mesh.visible = this.fade > 0.01; this.u.uShow.value = this.fade; this.u.uBase.value = P.now.sea;
    for (let r = 0; r < this.N; r++) { const R = this.reaches[r], q = lerp(R.q[i], R.q[i + 1], k) + (R.gates ? P.now.gate * lerp(P.far[i], P.far[i + 1], k) : 0), c = P.colour((q + D.eps) / (R.usual + D.eps)); this.u.uH.value[r] = this.height(q); this.u.uC.value[r].fromArray(c); this.u.uV.value[r] = 0.7 + Math.min(2.6, Math.sqrt(q) * 0.09); if (r === D.head) this.col = c; }
    // the ribbon lights its banks after dark
    const n = U.uNight.value * this.fade; if (n > 0.05) { const a = P.along(me.x, me.z); if (a && a.d < 260) for (let s = a.s - 260; s <= a.s + 260; s += 52) { if (s < 0 || s > P.length) continue; const p = P.pointAt(s), c = this.col, g = 0.34 * n * sat(1.2 - a.d / 260); view.light(p.x, p.z, 62, 62, 1, 0, 0, c[0] * c[0] * g, c[1] * c[1] * g, c[2] * c[2] * g); } }
  }
}
