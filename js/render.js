// How a frame is put together: shadows, the pool of street light on the ground, the mirror
// image in the water, the city itself, then glow and colour.

import * as THREE from 'three';
import { U } from './glsl.js';
import { clamp, lerp, sat } from './util.js';

export const QUALITY = {
  high: { shadow: 2048, msaa: 4, mirror: 0.5, max: 1.0, lamp: 640, trees: 1 },
  medium: { shadow: 1536, msaa: 2, mirror: 0.4, max: 0.85, lamp: 512, trees: 0.8 },
  low: { shadow: 1024, msaa: 0, mirror: 0.3, max: 0.7, lamp: 384, trees: 0.55 },
};

const TRI = new THREE.BufferGeometry();
TRI.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const FLAT_V = 'out vec2 uv0;void main(){uv0=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
const pass = (fragment, uniforms, extra = {}) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, vertexShader: FLAT_V, uniforms, depthTest: false, depthWrite: false,
  fragmentShader: 'precision highp float;in vec2 uv0;layout(location=0) out highp vec4 o;\n' + fragment, ...extra,
});

export class View {
  constructor(canvas, quality = 'high', scale = 0.85) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    r.autoClear = false; r.info.autoReset = false; r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false;
    this.cam = new THREE.PerspectiveCamera(60, 1, 0.3, 14000);
    this.q = QUALITY[quality]; this.quality = quality;
    this.scale = clamp(scale, 0.55, 1) * this.q.max; this.casters = new Set(); this.frame = 0; this.black = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.black.needsUpdate = true;
    this.fx = { flash: 0, hurt: 0, drops: 0, sat: 1, blur: 0 };
    this._shadows(); this._lamps(); this._post();
    this.mirrorCam = new THREE.PerspectiveCamera(); this.mirrorCam.layers.set(2); this.mirrorCam.userData.detail = 400;
    this._timer();
    this.resize();
  }

  // -------------------------------------------------------------- sizes

  resize() {
    const c = this.r.domElement, w = Math.max(2, c.clientWidth || innerWidth), h = Math.max(2, c.clientHeight || innerHeight);
    const px = Math.min(devicePixelRatio || 1, 2), cap = Math.min(1, Math.sqrt(2.6e6 / (w * h * px * px)));   // no more than about 2.6 million pixels
    this.full = [Math.round(w * px * cap), Math.round(h * px * cap)];
    this.r.setPixelRatio(1); this.r.setSize(this.full[0], this.full[1], false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this._targets();
  }

  _targets() {
    const w = Math.max(2, Math.round(this.full[0] * this.scale)), h = Math.max(2, Math.round(this.full[1] * this.scale));
    if (this.main && this.main.width === w && this.main.height === h) return;
    const make = (a, b, o = {}) => new THREE.WebGLRenderTarget(Math.max(2, a), Math.max(2, b), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
    if (this.main) { this.main.dispose(); this.mirror.dispose(); this.blooms.forEach((b) => b.dispose()); }
    this.main = make(w, h, { depthBuffer: true, samples: this.q.msaa, resolveDepthBuffer: false });
    this.mirror = make(Math.round(w * this.q.mirror), Math.round(h * this.q.mirror), { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.blooms = [];
    for (let i = 0, a = w >> 1, b = h >> 1; i < 6 && b > 6; i++, a >>= 1, b >>= 1) this.blooms.push(make(a, b));
  }

  // -------------------------------------------------------------- shadows: sharp close by, coarse far away

  _shadows() {
    const S = this.q.shadow, mk = (size) => {
      const d = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
      d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
      return new THREE.WebGLRenderTarget(size, size, { depthTexture: d, depthBuffer: true, format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    };
    this.sh = [[40, 1, S], [230, 3, S], [1500, 24, S]].map(([half, every, size], i) => {
      const cam = new THREE.OrthographicCamera(-half, half, half, -half, 1, 5000);
      cam.layers.set(1); cam.userData.detail = [820, 300, -1][i];          // how far out buildings keep their small parts
      const rt = mk(size);
      U['uSh' + i].value = rt.depthTexture;
      return { half, every, size, cam, rt, m: U['uShM' + i].value, age: 1e9, at: new THREE.Vector3(1e9, 0, 0) };
    });
    this.bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  }

  shadows(focus, forward) {
    const L = U.uSun.value, due = [];
    this.sh.forEach((s, i) => {
      s.age++;
      if (s.age >= s.every || (i === 2 && s.at.distanceTo(focus) > 500)) due.push(s);
    });
    // never redraw both far layers in the same frame
    if (due.length === 3 && this.shadowed) due.splice(1, 1);
    if (!due.length || (this.shadowed && U.uSunCol.value.lengthSq() < 1e-7)) return;
    this.shadowed = true;
    for (const m of this.casters) { m._main = m.material; m.material = m.material.depthTwin; }
    const v = new THREE.Vector3(), up = Math.abs(L.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    for (const s of due) {
      const c = v.copy(focus).addScaledVector(forward, s.half * 0.62);
      s.cam.position.copy(c).addScaledVector(L, 2500); s.cam.up.copy(up); s.cam.lookAt(c); s.cam.updateMatrixWorld();
      // move in whole texels, so edges do not crawl
      const t = 2 * s.half / s.size, inv = s.cam.matrixWorldInverse.copy(s.cam.matrixWorld).invert();
      const o = new THREE.Vector3(0, 0, 0).applyMatrix4(inv), dx = Math.round(o.x / t) * t - o.x, dy = Math.round(o.y / t) * t - o.y;
      s.cam.position.addScaledVector(new THREE.Vector3().setFromMatrixColumn(s.cam.matrixWorld, 0), -dx).addScaledVector(new THREE.Vector3().setFromMatrixColumn(s.cam.matrixWorld, 1), -dy);
      s.cam.updateMatrixWorld();
      s.m.copy(this.bias).multiply(s.cam.projectionMatrix).multiply(s.cam.matrixWorldInverse);
      const i = this.sh.indexOf(s), out = [];
      for (const m of this.casters) { const u = m.userData; if (m.visible && (i === 0 ? u.near >= 70 && L.y > 0.35 : i === 2 && u.far <= 120)) { m.visible = false; out.push(m); } }
      this.r.setRenderTarget(s.rt); this.r.clear(true, true, false); this.r.render(this.scene, s.cam); for (const m of out) m.visible = true;
      s.age = 0; s.at.copy(focus);
    }
    for (const m of this.casters) m.material = m._main;
  }

  // -------------------------------------------------------------- a map of the light on the ground

  _lamps() {
    const N = this.lampMax = 2000;
    this.lampRT = new THREE.WebGLRenderTarget(this.q.lamp, this.q.lamp, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    U.uLM.value = this.lampRT.texture;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.lampA = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.lampB = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); this.lampC = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    for (const [n, a] of [['aA', this.lampA], ['aB', this.lampB], ['aC', this.lampC]]) { a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); }
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: { uLMc: U.uLMc },
      vertexShader: `in vec4 aA;in vec3 aB,aC;uniform vec4 uLMc;out vec2 q;flat out vec3 c;flat out float k;
        void main(){q=position.xy;c=aC;k=aB.z;vec2 l=q*aA.zw;vec2 w=aA.xy+vec2(-aB.y,aB.x)*l.x+aB.xy*l.y;gl_Position=vec4((w-uLMc.xy)/uLMc.z*2.,0.,1.);}`,
      fragmentShader: `precision highp float;in vec2 q;flat in vec3 c;flat in float k;layout(location=0) out highp vec4 o;
        void main(){float a;
         if(k<.5){float r=dot(q,q);a=max(1.-r,0.);a=a*a*(.35+.65*a);}                          // a lamp overhead
         else if(k<1.5){float v=q.y*.5+.5;float w=.10+v*.75;a=exp(-pow(abs(q.x)/w,2.)*2.2)*smoothstep(0.,.10,v)*pow(1.-v,1.3)*1.5;} // headlights
         else{vec2 e=1.-abs(q);a=smoothstep(0.,.35,e.x)*pow(max(e.y,0.),1.5);}                  // a lit shop window
         o=vec4(c*a,1.);}`,
    });
    this.lampMesh = new THREE.Mesh(g, m); this.lampMesh.frustumCulled = false; this.lampScene = new THREE.Scene(); this.lampScene.add(this.lampMesh); this.lampCam = new THREE.Camera(); this.lampN = 0;
  }
  // kind 0: round, 1: headlight beam ahead of (x, z), 2: shop window. (ux, uz) is the way it points.
  light(x, z, hw, hl, ux, uz, kind, r, g, b) {
    const i = this.lampN; if (i >= this.lampMax) return; this.lampN++;
    if (kind === 1) { x += ux * hl; z += uz * hl; }
    this.lampA.array.set([x, z, hw, hl], i * 4); this.lampB.array.set([ux, uz, kind], i * 3); this.lampC.array.set([r, g, b], i * 3);
  }
  drawLamps(x, z, strength) {
    const L = U.uLMc.value, t = L.z / this.q.lamp;
    L.x = Math.round(x / t) * t; L.y = Math.round(z / t) * t; L.w = strength;
    if (strength > 0.01) {
      this.lampMesh.geometry.instanceCount = this.lampN;
      for (const a of [this.lampA, this.lampB, this.lampC]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.lampN * a.itemSize); a.needsUpdate = true; }
      this.r.setRenderTarget(this.lampRT); this.r.clear(true, false, false); this.r.render(this.lampScene, this.lampCam);
    }
    this.lampN = 0;
  }

  // -------------------------------------------------------------- glow, shafts of light, colour

  _post() {
    const v = (value) => ({ value });
    this.postCam = new THREE.Camera(); this.postScene = new THREE.Scene(); this.quad = new THREE.Mesh(TRI, null); this.quad.frustumCulled = false; this.postScene.add(this.quad);
    this.down = pass(`uniform sampler2D t;uniform vec2 px;uniform float first,expo;
      void main(){vec2 u=uv0;
       vec3 a=texture(t,u+px*vec2(-1,-1)).rgb,b=texture(t,u+px*vec2(1,-1)).rgb,c=texture(t,u+px*vec2(-1,1)).rgb,d=texture(t,u+px*vec2(1,1)).rgb,e=texture(t,u).rgb;
       if(first>.5){ // keep single bright dots from flickering
         vec4 w=1./(1.+vec4(max(a.r,max(a.g,a.b)),max(b.r,max(b.g,b.b)),max(c.r,max(c.g,c.b)),max(d.r,max(d.g,d.b)))*expo);
         vec3 s=(a*w.x+b*w.y+c*w.z+d*w.w)/dot(w,vec4(1));float l=mix(max(s.r,max(s.g,s.b)),dot(s,vec3(.2126,.7152,.0722)),.7)*expo; // sunlit colours should not glow like lamps
        
         o=vec4(min(s*smoothstep(.75,1.9,l),vec3(24.)/expo),1.);}
       else o=vec4(e*.5+(a+b+c+d)*.125,1.);}`, { t: v(null), px: v(new THREE.Vector2()), first: v(0), expo: v(1) });
    this.up = pass(`uniform sampler2D t;uniform vec2 px;uniform float k;
      void main(){vec3 s=vec3(0);for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){float w=(2.-abs(float(i)))*(2.-abs(float(j)));s+=texture(t,uv0+vec2(i,j)*px).rgb*w;}o=vec4(s/16.*k,1.);}`,
    { t: v(null), px: v(new THREE.Vector2()), k: v(1) }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.final = pass(`uniform sampler2D t,b,b2;uniform vec2 res,sun;uniform vec4 fx;uniform float expo,time,night,shaft,drops,wetSat;uniform vec3 shaftCol;
      float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      vec3 film(vec3 x){ // Stephen Hill's fit of the ACES film curve
        const mat3 A=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777);
        const mat3 B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
        x=A*x;x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081);return clamp(B*x,0.,1.);}
      vec2 lens(vec2 u){ // beads of rain on the glass
        vec2 s=vec2(0);for(int i=0;i<2;i++){float z=(i==0?9.:17.);vec2 g=u*vec2(res.x/res.y,1.)*z;g.y+=time*(i==0?.10:.03);vec2 c=floor(g);float n=h(c+float(i)*37.);
          float life=fract(n*7.+time*(.12+.1*n));vec2 p=fract(g)-.5-(vec2(h(c+3.),h(c+9.))-.5)*.6;float r=.20*(1.-life)*step(.62,n);float d=length(p*vec2(1.,.8));
          s-=p*smoothstep(r,r*.35,d)*(i==0?.10:.05);}
        return s;}
      void main(){
       vec2 u=uv0;if(drops>.02)u+=lens(u)*drops;
       vec2 q=u-.5;
       vec3 c=texture(t,u).rgb;
       if(fx.x>.001){vec3 s=c;for(int i=1;i<7;i++)s+=texture(t,.5+q*(1.-fx.x*.022*float(i))).rgb;c=mix(c,s/7.,smoothstep(.08,.5,length(q)));}   // speed
       vec3 g=texture(b,u).rgb;c=mix(c,g,.10)+g*.055;
       if(shaft>.001){vec3 s=vec3(0);vec2 d=(sun-u)/14.;vec2 w=u+d*h(gl_FragCoord.xy+time);for(int i=0;i<13;i++){s+=min(texture(b2,w).rgb,vec3(6.))*(1.-float(i)/15.);w+=d;}
         c+=s*shaft*.030*exp(-distance(sun,u)*1.6);}
       c*=expo;
       float l=dot(c,vec3(.2126,.7152,.0722));
       c=mix(vec3(l),c,wetSat);
       c=film(c*1.42);
       // cool shadows, warm lights
       float y=dot(c,vec3(.299,.587,.114));
       c+=vec3(-.010,.002,.022)*(1.-smoothstep(0.,.45,y))*(1.+night*.6)+vec3(.016,.004,-.014)*smoothstep(.4,1.,y);
       c=pow(max(c,0.),vec3(1./2.2));
       c=mix(c,c*c*(3.-2.*c),.16);
       c*=1.-dot(q,q)*.42;
       c=mix(c,vec3(.75,.05,.08),fx.y*smoothstep(.15,.75,length(q)));
       c=mix(c,vec3(1.),fx.z);
       c*=1.-fx.w;
       c+=(h(gl_FragCoord.xy+fract(time)*61.)-.5)*.016;
       o=vec4(c,1.);}`, {
      t: v(null), b: v(null), b2: v(null), res: v(new THREE.Vector2()), sun: v(new THREE.Vector2()), fx: v(new THREE.Vector4()), expo: v(1), time: U.uTime, night: U.uNight,
      shaft: v(0), drops: v(0), wetSat: v(1.08), shaftCol: v(new THREE.Vector3()) });
  }
  _draw(m, target) { this.quad.material = m; this.r.setRenderTarget(target); this.r.render(this.postScene, this.postCam); }

  // Compile every shader before play starts, so nothing stutters the first time it is seen.
  async warm() {
    const jobs = [this.r.compileAsync(this.scene, this.cam)];
    for (const m of this.casters) { m._main = m.material; m.material = m.material.depthTwin; }
    jobs.push(this.r.compileAsync(this.scene, this.sh[0].cam)); for (const m of this.casters) m.material = m._main;
    await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 9000))]);
  }

  // -------------------------------------------------------------- one frame

  // o: { focus, mirrorY (or null), mirrorFar, exposure, lampX, lampZ, blur, hurt, white, fade, drops }
  render(o) {
    const r = this.r, cam = this.cam; this.frame++;
    r.info.reset(); this._begin();
    cam.updateMatrixWorld(); this.scene.updateMatrixWorld();
    const fwd = new THREE.Vector3(); cam.getWorldDirection(fwd); const flat = fwd.clone(); flat.y = 0; if (flat.lengthSq() > 1e-6) flat.normalize();
    this.shadows(o.focus, flat);
    this.drawLamps(o.lampX, o.lampZ, sat(U.uNight.value * 1.4 - 0.15));

    // the mirror image, only when there is water or a wet street to show it in
    U.uReflOn.value = 0;
    if (o.mirrorY !== null && cam.position.y > o.mirrorY + 0.06 && cam.position.y < o.mirrorY + 160) {
      const m = this.mirrorCam, y = o.mirrorY, t = cam.position.clone().add(fwd);
      m.position.set(cam.position.x, 2 * y - cam.position.y, cam.position.z);
      m.up.set(0, 1, 0).applyQuaternion(cam.quaternion); m.up.y *= -1;
      m.lookAt(t.x, 2 * y - t.y, t.z); m.projectionMatrix.copy(cam.projectionMatrix); m.projectionMatrixInverse.copy(cam.projectionMatrixInverse); m.updateMatrixWorld();
      m.matrixWorldInverse.copy(m.matrixWorld).invert();
      U.uReflM.value.copy(this.bias).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
      U.uClip.value.set(1, y - 0.02); U.uRefl.value = this.black;
      // a wet street only mirrors what stands near it; open water mirrors the whole skyline
      m.userData.reach = o.mirrorFar ? Infinity : 900; const out = []; if (!o.mirrorFar) for (const q of this.casters) if (q.visible && q.userData.near >= 70) { q.visible = false; out.push(q); }
      r.setRenderTarget(this.mirror); r.clear(true, true, false); r.render(this.scene, m); for (const q of out) q.visible = true;
      U.uClip.value.set(0, 0); U.uRefl.value = this.mirror.texture; U.uReflOn.value = 1;
    } else U.uRefl.value = this.black;

    r.setRenderTarget(this.main); r.clear(true, true, false); r.render(this.scene, cam);

    // glow
    const B = this.blooms, d = this.down.uniforms, up = this.up.uniforms;
    let src = this.main; d.expo.value = o.exposure;
    for (let i = 0; i < B.length; i++) { d.t.value = src.texture; d.px.value.set(1 / src.width, 1 / src.height); d.first.value = i === 0 ? 1 : 0; this._draw(this.down, B[i]); src = B[i]; }
    const shaftSrc = B[Math.min(2, B.length - 1)];
    for (let i = B.length - 1; i > 0; i--) { up.t.value = B[i].texture; up.px.value.set(1 / B[i].width, 1 / B[i].height); up.k.value = 0.86; this._draw(this.up, B[i - 1]); }
    const f = this.final.uniforms;
    f.t.value = this.main.texture; f.b.value = B[0].texture; f.b2.value = shaftSrc.texture; f.res.value.set(this.full[0], this.full[1]); f.expo.value = o.exposure;
    const s = U.uSun.value.clone().multiplyScalar(5000).add(cam.position).project(cam), seen = s.z < 1 && fwd.dot(U.uSun.value) > 0.1;
    f.sun.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5);
    f.shaft.value = seen ? (1 - U.uNight.value) * sat(1.6 - Math.max(Math.abs(s.x), Math.abs(s.y))) * (1 - sat(U.uSun.value.y * 1.3)) : 0;
    f.fx.value.set(o.blur || 0, o.hurt || 0, o.white || 0, o.fade || 0); f.drops.value = o.drops || 0; f.wetSat.value = o.saturation ?? 1.1;
    r.setRenderTarget(null); this.quad.material = this.final; r.render(this.postScene, this.postCam);
    this._end();
  }

  // -------------------------------------------------------------- keep it smooth: measure the card, adjust the resolution

  _timer() {
    const gl = this.r.getContext(); this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.queries = []; this.gpu = 0; this.auto = true; this.settle = 0; this.cpu = 0;
  }
  _begin() {
    this.q0 = null;
    if (this.ext && this.queries.length < 4 && this.frame % 4 === 0) { this.q0 = this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.q0); }
  }
  _end() {
    if (this.q0) { this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.queries.push(this.q0); }
    while (this.queries.length && this.gl.getQueryParameter(this.queries[0], this.gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.queries.shift(), bad = this.gl.getParameter(this.ext.GPU_DISJOINT_EXT), ms = this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) / 1e6; this.gl.deleteQuery(q);
      if (!bad && ms > 0.2 && ms < 400) this.gpu = this.gpu ? lerp(this.gpu, ms, 0.12) : ms;
    }
  }
  // Called with the time between frames, in ms. The picture gets coarser only when frames come late
  // and the card is the reason, and finer again when there is room; after a step down it waits a
  // while before trying again, so it does not swing back and forth.
  adapt(dt) {
    this.pace = this.pace ? lerp(this.pace, Math.min(dt, 42), 0.04) : 17; this.wait = Math.max(0, (this.wait || 0) - dt);
    if (!this.auto || ++this.settle < 45) return;
    this.settle = 0;
    const late = this.pace > 18.4, cost = this.gpu || (late ? 15 : 10); let want = this.scale;
    if (late && cost > 11) { want = this.scale * clamp(Math.sqrt(13 / Math.max(cost, this.pace * 0.72)), 0.82, 0.96); this.wait = 9000; }
    else if (!late && cost < 12 && !this.wait) want = this.scale * 1.05;
    want = clamp(want, 0.55, this.q.max);
    if (Math.abs(want - this.scale) > 0.012) { this.scale = want; this._targets(); }
  }
  setQuality(name) {
    if (!QUALITY[name]) return;
    this.quality = name; this.q = QUALITY[name]; this.scale = this.q.max;
    this.sh.forEach((s) => { s.rt.depthTexture.dispose(); s.rt.dispose(); }); this.shadowed = false; this._shadows();
    this.lampRT.setSize(this.q.lamp, this.q.lamp);
    this.main.dispose(); this.main = null; this.mirror.dispose(); this.blooms.forEach((b) => b.dispose()); this._targets(); this.gpu = 0;
  }
}
