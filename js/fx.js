// Short-lived things: spray, smoke, sparks, rain, skid marks, and the markers that show where
// to go next.

import * as THREE from 'three';
import { material, U } from './glsl.js';
import { clamp, sat, hypot, TAU } from './util.js';

const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
const OVER = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

export class Effects {
  constructor(view, world) {
    this.view = view; this.world = world; this.shake = 0;
    this._puffs(); this._rain(); this._skids(); this._markers(); this._beam();
  }

  // ---------------------------------------------------------------- puffs
  _puffs() {
    const N = this.N = 900; this.live = []; this.pool = [];
    const g = quad(), at = (n, k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * k), k); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
    this.aP = at('aP', 4); this.aC = at('aC', 4); this.aR = at('aR', 4);
    const m = this.puffMesh = new THREE.Mesh(g, material({
      vertex: `in vec4 aP,aC,aR;out vec2 q;out vec4 vC;flat out vec4 vR;
        void main(){q=position.xy;vC=aC;vR=aR;vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),u=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
        float c=cos(aR.x),s=sin(aR.x);vec2 k=vec2(q.x*c-q.y*s,(q.x*s+q.y*c)*aR.z);vP=aP.xyz+(r*k.x+u*k.y)*aP.w;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
      fragment: `in vec2 q;in vec4 vC;flat in vec4 vR;
        void main(){float r=length(q);if(r>1.)discard;float a;
         if(vR.y<.5){float n=texture(uTex,q*.21+vR.x*.13).g*.6+texture(uTex,q*.6+vR.x).g*.4;a=smoothstep(1.,.15,r+(n-.45)*.9);}else a=pow(1.-r,1.5);
         a*=vC.a;if(a<.004)discard;vec3 dir=normalize(vP-cameraPosition);
         vec3 c=vC.rgb*vC.rgb;if(vR.y<1.5)c*=uSunCol*.42+ambient(vec3(0,1,0))*.9+lamps(vP,vec3(0,1,0));
         c=haze(c,vP,dir,distance(vP,cameraPosition));outCol=vec4(c*a,vR.y>1.5?0.:a);}`, ...OVER }));
    m.frustumCulled = false; m.renderOrder = 80; m.visible = false; this.view.scene.add(m);
  }
  // kind 0 smoke or dust, 1 drops of water, 2 sparks and glow
  puff(kind, x, y, z, vx, vy, vz, size, life, col, a = 1, grow = 1, fall = 0, tall = 1) {
    if (this.live.length >= this.N) return;
    const p = this.pool.pop() || {}; p.kind = kind; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.size = size; p.life = p.full = life; p.col = col; p.a = a; p.grow = grow; p.fall = fall; p.turn = Math.random() * TAU; p.tall = tall; this.live.push(p);
  }
  splash(x, y, z, k = 1) {
    const n = Math.min(36, 8 + k * 12); for (let i = 0; i < n; i++) { const a = Math.random() * TAU, s = (0.6 + Math.random() * 1.6) * Math.sqrt(k); this.puff(1, x + Math.cos(a) * 0.3 * k, y, z + Math.sin(a) * 0.3 * k, Math.cos(a) * s, (1.6 + Math.random() * 3) * Math.sqrt(k), Math.sin(a) * s, 0.04 + Math.random() * 0.08 * Math.sqrt(k), 0.5 + Math.random() * 0.4, WHITE, 0.6, 1.8, 9); }
  }
  spray(x, y, z, vx, vz, k) { for (let i = 0; i < 2; i++) this.puff(1, x, y + 0.05, z, vx + (Math.random() - 0.5) * 2, 1.2 + Math.random() * 2.4 * k, vz + (Math.random() - 0.5) * 2, 0.16 + 0.2 * k, 0.45 + Math.random() * 0.35, WHITE, 0.32 + 0.2 * k, 2.8, 8); }
  sparks(x, y, z, n, vx = 0, vz = 0) { for (let i = 0; i < n; i++) this.puff(2, x, y, z, vx * 0.4 + (Math.random() - 0.5) * 7, 1 + Math.random() * 4, vz * 0.4 + (Math.random() - 0.5) * 7, 0.035 + Math.random() * 0.03, 0.25 + Math.random() * 0.4, SPARK, 1, 0.8, 11); }
  smoke(x, y, z, k, dark = 0.7) { this.puff(0, x, y, z, (Math.random() - 0.5) * 0.7 + U.uWind.value.x * 0.2, 0.7 + Math.random() * 0.8, (Math.random() - 0.5) * 0.7 + U.uWind.value.y * 0.2, 0.3 * k, 1.2 + Math.random() * 1.2, [dark, dark, dark * 1.02], 0.34, 4.5); }

  // ---------------------------------------------------------------- rain
  _rain() {
    const N = 3000, g = quad(), s = new Float32Array(N * 4); for (let i = 0; i < s.length; i++) s[i] = Math.random();
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4)); this.rainG = g;
    const m = this.rain = new THREE.Mesh(g, material({
      vertex: `in vec4 aS;out float vA;
        void main(){vec3 B=vec3(26.,16.,26.);float sp=17.+aS.w*6.;vec3 v=vec3(uWind.x*.55,-sp,uWind.y*.55);
        vec3 p=mod(aS.xyz*B+v*uTime-cameraPosition,B)-B*.5+cameraPosition;vec3 d=normalize(v),e=normalize(p-cameraPosition),r=normalize(cross(d,e));
        float L=distance(p,cameraPosition);vA=smoothstep(12.8,8.,L)*smoothstep(.5,1.8,L);
        vP=p+r*position.x*(.0045+L*.00045)+d*position.y*(.22+aS.w*.16);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
      fragment: `in float vA;void main(){vec3 c=ambient(vec3(0,1,0))*.85+lamps(vP,vec3(0,1,0))*.7+uSunCol*.05;float a=vA*.30;outCol=vec4(c*a,a*.55);}`, ...OVER, side: THREE.DoubleSide }));
    m.frustumCulled = false; m.renderOrder = 85; m.visible = false; this.view.scene.add(m);
  }

  // ---------------------------------------------------------------- skid marks
  _skids() {
    const N = this.skidN = 700, g = new THREE.BufferGeometry(); this.sp = new THREE.BufferAttribute(new Float32Array(N * 12), 3); this.sa = new THREE.BufferAttribute(new Float32Array(N * 4), 1); this.sp.setUsage(THREE.DynamicDrawUsage); this.sa.setUsage(THREE.DynamicDrawUsage);
    const ix = new Uint16Array(N * 6); for (let i = 0; i < N; i++) ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    g.setAttribute('position', this.sp); g.setAttribute('aA', this.sa); g.setIndex(new THREE.BufferAttribute(ix, 1));
    const m = this.skids = new THREE.Mesh(g, material({ vertex: 'in float aA;out float vA;void main(){vA=aA;vP=position;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);gl_Position.z-=.0004*gl_Position.w;}', fragment: 'in float vA;void main(){float a=vA*(.6+.4*texture(uTex,vP.xz*.8).r);outCol=vec4(0.,0.,0.,a);}', ...OVER, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    m.frustumCulled = false; m.renderOrder = 3; this.view.scene.add(m); this.si = 0; this.trail = new Map();
  }
  skid(key, x, y, z, k) {
    const last = this.trail.get(key);
    if (k <= 0.05) { if (last) this.trail.delete(key); return; }
    if (!last || hypot(last.x - x, last.z - z) > 3) { this.trail.set(key, { x, y, z, k: 0, nx: 0, nz: 0 }); return; }
    const dx = x - last.x, dz = z - last.z, l = hypot(dx, dz); if (l < 0.35) return;
    const nx = -dz / l * 0.11, nz = dx / l * 0.11, i = this.si; this.si = (i + 1) % this.skidN;
    if (!last.k) { last.nx = nx; last.nz = nz; }
    this.sp.array.set([last.x - last.nx, last.y + 0.025, last.z - last.nz, last.x + last.nx, last.y + 0.025, last.z + last.nz, x - nx, y + 0.025, z - nz, x + nx, y + 0.025, z + nz], i * 12);
    this.sa.array.set([last.k, last.k, k, k].map((v) => v * 0.62), i * 4); this.sp.needsUpdate = this.sa.needsUpdate = true;
    this.trail.set(key, { x, y, z, k, nx, nz });
  }

  // ---------------------------------------------------------------- where to go next
  _markers() {
    this.markers = []; this.pins = [];
    const g = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true); g.translate(0, 0.5, 0);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { uTime: U.uTime, uNight: U.uNight, c: { value: new THREE.Vector3(1, 0.8, 0.2) }, k: { value: 1 } },
        vertexShader: 'out vec3 q;void main(){q=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `precision highp float;in vec3 q;uniform vec3 c;uniform float uTime,k,uNight;layout(location=0) out highp vec4 o;void main(){float h=clamp(q.y,0.,1.);float a=atan(q.z,q.x);
          float l=k>.5?pow(1.-h,2.2)*(.55+.25*sin(a*6.+uTime*1.6)+.35*smoothstep(.06,.0,abs(fract(h*2.-uTime*.35)-.5)-.40)):pow(1.-h,1.4)*.35;o=vec4(c*c*l*mix(2.6,1.5,uNight),1.);}` }));
      m.renderOrder = 75; m.visible = false; this.view.scene.add(m); this.pins.push(m);
    }
  }
  // markers: [{ x, y, z, r, col, tall }]
  _drawMarkers(cam) {
    let n = 0; const put = (x, y, z, r, h, col, k) => { const m = this.pins[n++]; if (!m) return; m.visible = true; m.position.set(x, y, z); m.scale.set(r, h, r); m.material.uniforms.c.value.fromArray(col); m.material.uniforms.k.value = k; };
    for (const p of this.markers) { const d = hypot(p.x - cam.x, p.z - cam.z); put(p.x, p.y + 0.02, p.z, p.r, 2.2 + p.r * 0.25, p.col, 1); if (d > 26) put(p.x, p.y, p.z, clamp(d * 0.0022, 0.22, 3.2), clamp(d * 0.4, 30, 260), p.col, 0); }
    for (; n < this.pins.length; n++) this.pins[n].visible = false;
  }

  // ---------------------------------------------------------------- the helicopter's searchlight
  _beam() {
    const g = new THREE.CylinderGeometry(0.02, 1, 1, 32, 1, true); g.translate(0, -0.5, 0);
    const m = this.beam = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { uNight: U.uNight },
      vertexShader: 'out vec3 q;out float f;void main(){q=position;vec4 v=modelViewMatrix*vec4(position,1.);vec3 n=normalize(normalMatrix*normal);f=abs(dot(n,normalize(-v.xyz)));gl_Position=projectionMatrix*v;}',
      fragmentShader: 'precision highp float;in vec3 q;in float f;uniform float uNight;layout(location=0) out highp vec4 o;void main(){o=vec4(vec3(.8,.92,1.)*pow(f,2.)*(.02+.10*uNight)*(1.+q.y*.6),1.);}' }));
    m.renderOrder = 76; m.visible = false; this.view.scene.add(m);
  }
  searchlight(from, to, r) {
    if (!from) { this.beam.visible = false; return; }
    const d = new THREE.Vector3(to.x - from.x, to.y - from.y, to.z - from.z), L = d.length(); this.beam.visible = true; this.beam.position.set(from.x, from.y, from.z);
    this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize()); this.beam.scale.set(r, L, r);
  }

  // ---------------------------------------------------------------- each frame
  update(dt, cam) {
    const L = this.live, P = this.aP.array, C = this.aC.array, R = this.aR.array; let n = 0;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i]; p.life -= dt; if (p.life <= 0) { L[i] = L[L.length - 1]; L.pop(); this.pool.push(p); }
    }
    for (const p of L) {
      p.vy -= p.fall * dt; const k = Math.exp(-(p.kind === 0 ? 1.1 : 0.4) * dt); p.vx *= k; p.vz *= k; if (!p.fall) p.vy *= k; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const u = p.life / p.full, s = p.size * (1 + (1 - u) * p.grow); P.set([p.x, p.y, p.z, s], n * 4); C.set([p.col[0], p.col[1], p.col[2], p.a * Math.min(1, u * 2.2) * sat((1 - u) * 14)], n * 4); if (p.kind === 2) for (let c = 0; c < 3; c++) C[n * 4 + c] *= 2.4; R.set([p.turn, p.kind, p.tall, 0], n * 4); n++;
    }
    const g = this.puffMesh.geometry; g.instanceCount = n; this.puffMesh.visible = n > 0; for (const a of [this.aP, this.aC, this.aR]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = n > 0; }
    const wet = U.uRain.value; this.rain.visible = wet > 0.02 && !this.dry; this.rainG.instanceCount = Math.floor(3000 * Math.min(1, wet * 1.2));
    this.shake = Math.max(0, this.shake - dt * (1.4 + this.shake * 2.5));
    this._drawMarkers(cam);
  }
}
const WHITE = [0.94, 0.97, 1], SPARK = [1, 0.72, 0.3];
