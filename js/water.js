// One sheet of water for the ocean, the bay, the river and every flooded street. Its height at
// each spot is the tide plus the river's rise there, from the flood model's table (see Pulse in world.js).

import * as THREE from 'three';
import { material, U } from './glsl.js';

export function buildWater(world, scene) {
  // rings around the viewer: fine nearby, coarse towards the horizon
  const seg = 128, radii = [0];
  for (let r = 0.8, s = 0.8; r < 14000; r += s, s *= 1.095) radii.push(r);
  const P = [], I = [];
  for (const r of radii) for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2; P.push(Math.cos(a) * r, 0, Math.sin(a) * r); }
  for (let j = 0; j < radii.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = j * seg + i, b = j * seg + (i + 1) % seg, c = a + seg, d = b + seg;
    I.push(a, b, d, a, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  g.setIndex(I);
  let east = -1e9;                                    // where the open ocean starts
  for (let z = -world.hz + 50; z < world.hz; z += 100) for (let x = world.hx - 4; x > 0; x -= 8) if (world.classAt(x, z) !== 0) { east = Math.max(east, x); break; }
  const uEye = { value: new THREE.Vector3() }, uCoast = { value: east };
  // Foam left behind by boats, swimmers and cars in the flood: one texel per 0.75 m, wrapped
  // around the world so that nothing has to scroll, and cleared at the far edge of the window.
  const F = 256, CELL = 0.75, SPAN = F * CELL, foam = new Float32Array(F * F), bytes = new Uint8Array(F * F), tex = new THREE.DataTexture(bytes, F, F, THREE.RedFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.unpackAlignment = 1; tex.needsUpdate = true;
  const uFoam = { value: tex }, waves = []; let wx = null, wz = null, clock = 0, busy = 0;
  const dab = (x, z, r, k) => { const cx = x / CELL, cz = z / CELL, q = Math.ceil(r / CELL), i0 = Math.floor(cx) - q, j0 = Math.floor(cz) - q; if (Math.abs(cx - wx) > F / 2 - q - 2 || Math.abs(cz - wz) > F / 2 - q - 2) return; for (let j = j0; j <= j0 + 2 * q + 1; j++) for (let i = i0; i <= i0 + 2 * q + 1; i++) { const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cz) * CELL / r; if (d >= 1) continue; const n = (((j % F) + F) % F) * F + (((i % F) + F) % F), v = k * (1 - d * d); if (v > foam[n]) foam[n] = v; } busy = 14; };
  const SHARED = /* glsl */`
    uniform vec3 uEye;uniform float uCoast;
    float open(vec2 p){return smoothstep(uCoast+20.,uCoast+320.,p.x);}`;
  const m = material({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uEye, uCoast, uFoam },
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    vertex: /* glsl */`
      uniform sampler2D uFlood,uBed;uniform vec2 uSize,uLevel;${SHARED}
      vec2 gu(sampler2D t,vec2 p){vec2 n=vec2(textureSize(t,0));return (((p/uSize)*.5+.5)*(n-1.)+.5)/n;}
      void main(){
       vec2 p=position.xz+uEye.xz;
       float y=uLevel.x+uLevel.y*textureLod(uFlood,gu(uFlood,p),0.).r;
       float r=length(position.xz),o=open(p),w=length(uWind);
       float dep=clamp(y-textureLod(uBed,gu(uBed,p),0.).r,0.,3.5);
       float a=mix(.018,.10+.035*w,o)*smoothstep(.2,3.,dep)*(1.-smoothstep(500.,1400.,r));
       y+=a*(sin(p.x*.21+uTime*1.15+sin(p.y*.05)*1.4)+.6*sin(p.x*.13-p.y*.23+uTime*.9)+.35*sin(p.x*.5+p.y*.41+uTime*1.9));
       vP=vec3(p.x,y,p.y);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    fragment: /* glsl */`
      uniform sampler2D uBed,uFoam;${SHARED}
      float fm(vec2 p){return texture(uFoam,p*(1./192.)).r;}
      vec2 dn(vec2 p){float e=.12;float a=vn(p);return vec2(vn(p+vec2(e,0))-a,vn(p+vec2(0,e))-a)/e;}
      void main(){
       vec2 p=vP.xz;float bed=texture(uBed,gridUv(uBed,p)).r;
       float lvl=waterY(p),dep=lvl-bed;
       if(dep<.004)discard;
       vec3 dir=vP-cameraPosition;float d=length(dir);dir/=d;
       float o=open(p),wind=length(uWind);
       float land=smoothstep(-1.4,-.5,bed);                    // 1 over streets, 0 over sea and river
       float fl=clamp(texture(uFlood,gridUv(uFlood,p)).r,0.,1.);     // how much of it is river water
       // ripples, fading with distance so far water stays calm instead of glittering
       float calm=mix(1.,.45,land),n1=1./(1.+d*.05),n2=1./(1.+d*.012);
       vec2 wd=uWind/(wind+.01);vec2 q=p+wd*uTime*.35;
       vec2 g=dn(q*1.9+uTime*.35)*.055*n1+dn(q*.62-uTime*.21)*.085*n2+dn(p*.17+vec2(uTime*.12,-uTime*.09))*.10*mix(.5,1.5,o);
       g*=calm*(.55+wind*.085);
       float foam=0.;
       vec2 fq=abs(p-uEye.xz);float fk=1.-smoothstep(74.,92.,max(fq.x,fq.y));
       if(fk>0.){float w=fm(p)*fk;vec2 e=vec2(.8,0.);
        if(w>.004){g+=vec2(fm(p+e.xy)-w,fm(p+e.yx)-w)*-1.5;float t=vn(p*2.3+uTime*.25)*.55+vn(p*5.7-uTime*.5)*.45;foam+=smoothstep(t*.86,t*.86+.34,w)*(.42+.55*w);}}
       if(uRain>.03&&d<70.){for(int i=0;i<2;i++){vec2 s=p*(1.7+float(i)*.9)+float(i)*17.;vec2 c=floor(s);vec2 h=h22(c);float t=fract(uTime*1.15+h.x);
        vec2 v=fract(s)-.25-.5*h;float r=length(v);g+=v/(r+1e-3)*(1.-smoothstep(0.,.05,abs(r-t*.45)))*(1.-t)*.55*uRain*(1.-smoothstep(35.,70.,d));}}
       vec3 n=normalize(vec3(-g.x,1.,-g.y));
       // what the water itself looks like
       float sh=shadow(vP,vec3(0,1,0));
       vec3 li=uSunCol*max(uSun.y,.05)*sh*.9+ambient(vec3(0,1,0));
       vec3 bay=mix(vec3(.055,.27,.27),vec3(.012,.085,.115),1.-exp(-dep*.42));
       vec3 sea=mix(vec3(.10,.46,.43),vec3(.006,.085,.15),1.-exp(-(dep+smoothstep(0.,700.,p.x-uCoast)*4.)*.34));
       vec3 mud=vec3(.115,.095,.055);
       vec3 body=mix(mix(bay,sea,o),mud,clamp(land*.85+fl*.9,0.,.92));
       body*=li;body+=lamps(vP,vec3(0,1,0))*mix(.05,.13,land);
       float murk=mix(mix(.9,.55,o),2.3,max(land,fl));
       float a=1.-exp(-dep*murk);a=mix(a,1.,smoothstep(300.,900.,d));
       // surf, and scum along flooded kerbs
       float edge=1.-smoothstep(.0,mix(.30,.75,o),dep),wv=sin(dep*mix(16.,9.,o)-uTime*1.5+vn(p*.3)*5.)*.5+.5;
       foam+=edge*smoothstep(.45,.85,vn(p*2.4+uTime*.1)*.6+wv*.6)*mix(.35,1.,o)*(1.-land*.7);
       foam+=o*smoothstep(.70,.86,vn(p*.09+uTime*.05)*.6+vn(p*.6-uTime*.2)*.5)*smoothstep(5.,13.,wind)*.6;
       foam=clamp(foam,0.,1.);
       float fr=.02+.98*pow(1.-max(dot(-dir,n),0.),5.);
       vec3 r=reflect(dir,n);r.y=abs(r.y);
       vec3 rf=mirror(vP,normalize(r),g*vec2(.35,.55)*(1.-smoothstep(200.,900.,d)*.7),mix(.06,.34,smoothstep(20.,900.,d)));
       vec3 h=normalize(uSun-dir);float gl=max(dot(n,h),0.);
       vec3 sp=uSunCol*(pow(gl,520.)*5.5+pow(gl,90.)*.35)*sh*(.12+fr);
       a=max(a,foam*.9);
       vec3 c=mix(body,li*vec3(.80,.82,.82),foam)*a*(1.-fr)+rf*fr*(1.-foam*.6)+sp;
       float al=clamp(a*(1.-fr)+fr,0.,1.);
       outCol=vec4(haze(c/max(al,.02),vP,dir,d)*al,al);}`,
  });
  // the vertex stage reads these too
  m.uniforms.uWind = U.uWind;
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = 60; mesh.matrixAutoUpdate = false;
  scene.add(mesh);
  // the sea floor, seen through clear shallows
  const bedM = material({
    vertex: 'uniform vec3 uEye;void main(){vec3 q=position;q.xz+=uEye.xz;q.y=-3.25;vP=q;gl_Position=projectionMatrix*viewMatrix*vec4(q,1.);}',
    fragment: `void main(){vec3 dir=vP-cameraPosition;float d=length(dir);dir/=d;vec2 p=vP.xz;
      vec3 a=mix(vec3(.30,.36,.30),vec3(.10,.17,.13),smoothstep(.4,.65,fbm(p*.06)));vec3 li=uSunCol*max(uSun.y,.05)*.5+ambient(vec3(0,1,0));
      outCol=vec4(haze(a*li*vec3(.35,.8,.8),vP,dir,d),1.);}`,
    uniforms: { uEye }, side: THREE.DoubleSide,
  });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(14000, 24).rotateX(-Math.PI / 2), bedM);
  floor.frustumCulled = false; floor.renderOrder = 40; scene.add(floor);
  // the graphics card's copy of the water's height, renewed whenever the river or the tide has moved on
  const river = world.pulse; let seen = -1;
  const heights = () => { if (river.count === seen) return; seen = river.count; const t = U.uFlood.value, a = t.image.data; for (let j = 0; j < river.wz; j++) for (let i = 0, k = j * river.wx; i < river.wn; i++, k++) a[k] = THREE.DataUtils.toHalfFloat(river.R[k]); t.needsUpdate = true; };
  return {
    mesh, floor, east,
    update(cam, now, dt = 0.016) {
      uEye.value.copy(cam); U.uLevel.value.set(now.sea, 1); heights(); const cx = Math.floor(cam.x / CELL), cz = Math.floor(cam.z / CELL), H = F / 2, m = (v) => ((v % F) + F) % F;
      if (wx === null || Math.abs(cx - wx) >= F || Math.abs(cz - wz) >= F) foam.fill(0); else { for (let i = wx; i !== cx; i += Math.sign(cx - wx)) { const c = m(cx > wx ? i + H : i - H - 1); for (let j = 0; j < F; j++) foam[j * F + c] = 0; } for (let j = wz; j !== cz; j += Math.sign(cz - wz)) { const r = m(cz > wz ? j + H : j - H - 1) * F; foam.fill(0, r, r + F); } } wx = cx; wz = cz;
      for (let i = waves.length - 1; i >= 0; i--) { const w = waves[i]; w.t -= dt; if (w.t <= 0) { waves[i] = waves[waves.length - 1]; waves.pop(); continue; } w.x += w.vx * dt; w.z += w.vz * dt; dab(w.x, w.z, 0.95, w.k * Math.min(1, w.t / w.t0 * 1.5)); }
      clock += dt; if (clock < 0.032) return; const k = Math.exp(-clock * 0.42); clock = 0; if (busy <= 0) return; busy -= 0.032; for (let i = 0; i < foam.length; i++) { const v = foam[i] = foam[i] * k - 0.0012 > 0 ? foam[i] * k - 0.0012 : 0; bytes[i] = v * 255; } tex.needsUpdate = true;
    },
    // Something moves through the water here. With a heading it also throws a bow wave to
    // each side, which spreads into the V behind a boat.
    wake(x, z, k, hx = 0, hz = 0, v = 0, half = 1) {
      if (wx === null || k < 0.02) return; dab(x, z, 0.8 + half * 0.7, Math.min(1, k)); if (v < 3 || waves.length > 420) return;
      const s = Math.min(3.4, 0.7 + v * 0.1), t = 1.7 + Math.random() * 1.1; for (const q of [-1, 1]) waves.push({ x: x - hz * q * half, z: z + hx * q * half, vx: -hz * q * s + hx * v * 0.06, vz: hx * q * s + hz * v * 0.06, k: Math.min(0.9, k * 0.85), t, t0: t });
    },
  };
}
