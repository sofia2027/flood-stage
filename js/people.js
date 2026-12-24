// People. One body is modelled once, in two levels of detail, and drawn many times. The joint
// angles of everyone in view go to the graphics card in one small texture, and the vertex
// shader bends the body there. Clothes, hair and skin come from the same texture.

import * as THREE from 'three';
import { Model } from './shapes.js';
import { material } from './glsl.js';
import { clamp, lerp, sat, smooth, hash, TAU } from './util.js';

const TEXELS = 12, JOINTS = 22;
// joint numbers, in the order they are stored
export const J = { Y: 0, PITCH: 1, ROLL: 2, TWIST: 3, CHEST: 4, SIDE: 5, NOD: 6, LOOK: 7, AL: 8, ALO: 9, EL: 10, AR: 11, ARO: 12, ER: 13, TL: 14, KL: 15, TR: 16, KR: 17, SL: 18, SR: 19, FL: 20, FR: 21 };

// ---------------------------------------------------------------- the body

// Part numbers: 0 skin, 1 shirt, 2 upper sleeve, 3 lower sleeve, 4 hips and thighs, 5 shins,
// 6 shoes, 7 short hair, 8 long hair, 9 cap, 10 sunglasses, 11 eyes, 12 skirt, 13 belt.
class Body extends Model {
  constructor() { super(); this.b = []; this.limb = 0; }
  v(x, y, z, nx, ny, nz, col, k) {
    const i = super.v(x, y, z, nx, ny, nz, col, k), Y = this.p[i * 3 + 1], L = this.limb;
    if (L === 0) this.b.push(0, smooth(0.92, 1.22, Y), 0, 0);
    else if (L === 5) this.b.push(5, smooth(1.46, 1.56, Y), 0, 0);
    else if (L <= 2) this.b.push(L, smooth(1.47, 1.37, Y) * 0.6 + 0.4, smooth(1.2, 1.08, Y), 0);
    else if (L <= 4) this.b.push(L, smooth(1.0, 0.86, Y), smooth(0.57, 0.43, Y), smooth(0.13, 0.075, Y));
    else this.b.push(6, smooth(0.98, 0.72, Y), 0, 0);
    return i;
  }
  build() { const g = super.build(); g.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(this.b), 4)); return g; }
}
const W = [255, 255, 255];

function body(fine) {
  const m = new Body(), S = fine ? 14 : 7, T = fine ? 9 : 5;
  // rows of [y, half width, half depth, centre x, centre z]
  const ring = (rows, seg, part, heart = 0, square = 1) => {
    const g = rows.map(([y, a, b, cx = 0, cz = 0]) => { const r = []; for (let i = 0; i <= seg; i++) { const t = (i % seg) / seg * TAU, c = Math.cos(t), s = Math.sin(t); r.push([cx + Math.sign(c) * Math.pow(Math.abs(c), square) * a, y, cz + s * b]); } return r; });
    m.skin(g, (i) => { const p = typeof part === 'function' ? part((rows[i][0] + rows[i + 1][0]) / 2) : part; return [W, p]; }, (i) => [rows[i][3] || heart, (rows[i][0] + rows[i + 1][0]) / 2, rows[i][4] || 0]);
  };
  m.limb = 0;
  ring([[0.82, 0.03, 0.03], [0.835, 0.115, 0.08], [0.88, 0.158, 0.108, 0, -0.008], [0.95, 0.163, 0.112, 0, -0.006], [1.0, 0.152, 0.105]], S, 4, 0, 0.9);
  ring([[0.925, 0.150, 0.102], [0.928, 0.173, 0.122, 0, -0.004], [1.02, 0.157, 0.110], [1.12, 0.152, 0.106], [1.22, 0.168, 0.116, 0, 0.004], [1.31, 0.184, 0.119, 0, 0.004], [1.385, 0.180, 0.104, 0, -0.004], [1.43, 0.135, 0.082, 0, -0.012], [1.462, 0.070, 0.066, 0, -0.012]], S, 1, 0, 0.88);
  ring([[1.44, 0.060, 0.060, 0, -0.012], [1.50, 0.052, 0.056, 0, -0.006], [1.56, 0.051, 0.058, 0, 0.0]], fine ? 10 : 5, 0);
  ring([[0.935, 0.176, 0.126], [0.94, 0.182, 0.131], [0.985, 0.176, 0.126], [0.99, 0.166, 0.116]], S, 13, 0, 0.88);
  for (const s of [1, -1]) {
    m.limb = s > 0 ? 1 : 2;
    ring([[1.448, 0.012, 0.012, s * 0.160], [1.432, 0.042, 0.046, s * 0.166], [1.395, 0.059, 0.062, s * 0.183], [1.33, 0.056, 0.058, s * 0.196], [1.25, 0.050, 0.051, s * 0.202], [1.205, 0.052, 0.053, s * 0.204]].concat(fine ? [[1.203, 0.044, 0.045, s * 0.204]] : []), T, 2);
    ring([[1.215, 0.043, 0.044, s * 0.204], [1.14, 0.040, 0.041, s * 0.207], [1.06, 0.040, 0.041, s * 0.211, 0.004], [0.97, 0.033, 0.035, s * 0.216, 0.008], [0.888, 0.026, 0.029, s * 0.221, 0.012]], T, 3);
    ring([[0.892, 0.024, 0.028, s * 0.221, 0.012], [0.86, 0.022, 0.038, s * 0.222, 0.016], [0.80, 0.019, 0.040, s * 0.222, 0.020], [0.752, 0.015, 0.030, s * 0.218, 0.024], [0.738, 0.004, 0.008, s * 0.216, 0.026]], fine ? 8 : 4, 0);
    m.limb = s > 0 ? 3 : 4;
    ring([[0.985, 0.060, 0.085, s * 0.088], [0.90, 0.088, 0.100, s * 0.090, -0.004], [0.78, 0.081, 0.090, s * 0.090], [0.66, 0.069, 0.076, s * 0.090, 0.003], [0.57, 0.061, 0.068, s * 0.090, 0.004]], T, 4);
    ring([[0.575, 0.058, 0.064, s * 0.090, 0.004], [0.50, 0.053, 0.058, s * 0.090, 0.004], [0.42, 0.051, 0.057, s * 0.090, -0.006], [0.34, 0.052, 0.060, s * 0.090, -0.014], [0.22, 0.041, 0.046, s * 0.090, -0.012], [0.10, 0.035, 0.040, s * 0.090, -0.008]], T, 5);
    const foot = [[-0.085, 0.012, 0.05], [-0.07, 0.038, 0.095], [-0.01, 0.043, 0.112], [0.05, 0.045, 0.088], [0.11, 0.050, 0.062], [0.16, 0.041, 0.046], [0.185, 0.012, 0.026]], n = fine ? 10 : 5;
    m.skin(foot.map(([z, a, h]) => { const r = []; for (let i = 0; i <= n; i++) { const t = (i % n) / n * TAU; r.push([s * 0.092 + Math.cos(t) * a, Math.max(0.002, h * 0.5 + Math.sin(t) * h * 0.52), z]); } return r; }), () => [W, 6], (i) => [s * 0.092, foot[i][2] * 0.5, foot[i][0]]);
  }
  m.limb = 5;
  ring([[1.512, 0.012, 0.018, 0, 0.040], [1.522, 0.032, 0.042, 0, 0.034], [1.548, 0.049, 0.062, 0, 0.024], [1.585, 0.062, 0.079, 0, 0.014], [1.625, 0.069, 0.089, 0, 0.007], [1.665, 0.072, 0.093, 0, 0.002], [1.705, 0.066, 0.086, 0, -0.003], [1.735, 0.046, 0.062, 0, -0.008], [1.75, 0.012, 0.016, 0, -0.010]], fine ? 14 : 7, 0);
  const shell = (cx, cy, cz, rx, ry, rz, seg, rows, part, keep) => { const g = []; for (let j = 0; j <= rows; j++) { const b = j / rows * Math.PI, r = []; for (let i = 0; i <= seg; i++) { const a = (i % seg) / seg * TAU; r.push([cx + Math.cos(a) * Math.sin(b) * rx, cy + Math.cos(b) * ry, cz + Math.sin(a) * Math.sin(b) * rz]); } g.push(r); } m.skin(g, (i, j) => { const p = g[i][j], q = g[i + 1][j + 1]; return keep((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2) ? [W, part] : null; }, [cx, cy, cz]); };
  const h = fine ? 14 : 8, v = fine ? 10 : 6;
  shell(0, 1.655, -0.010, 0.080, 0.108, 0.104, h, v, 7, (x, y, z) => y > 1.55 && !(z > 0.030 && y < 1.702) && !(z > -0.02 && y < 1.62));
  shell(0, 1.585, -0.030, 0.092, 0.178, 0.090, h, v, 8, (x, y, z) => z < 0.022 && y < 1.74);
  shell(0, 1.688, -0.004, 0.084, 0.078, 0.108, h, v, 9, (x, y) => y > 1.690);
  m.save().move(0, 1.694, 0.128).turn('X', 0.16).box(0.125, 0.012, 0.085, W, 9, [0.9, 0.95]).back();
  if (fine) {
    m.save().move(0, 1.608, 0.098).box(0.022, 0.040, 0.026, W, 0, [0.45, 0.3]).back();
    for (const s of [1, -1]) {
      m.save().move(s * 0.0275, 1.640, 0.0885).ball(0.0095, 0.0075, 0.006, 6, 4, W, 11).back();
      m.save().move(s * 0.029, 1.6585, 0.0905).turn('Z', s * -0.08).box(0.030, 0.0065, 0.008, W, 7).back();
      m.save().move(s * 0.072, 1.625, -0.004).ball(0.010, 0.024, 0.016, 6, 4, W, 0).back();
      m.save().move(s * 0.030, 1.640, 0.095).box(0.046, 0.030, 0.012, W, 10).back();
      m.save().move(s * 0.066, 1.645, 0.045).box(0.006, 0.008, 0.095, W, 10).back();
    }
    m.save().move(0, 1.576, 0.0915).box(0.034, 0.0055, 0.006, [170, 90, 90], 0).back();
  }
  m.limb = 6;
  ring([[0.985, 0.160, 0.112], [0.90, 0.190, 0.140], [0.76, 0.215, 0.165], [0.60, 0.235, 0.185], [0.595, 0.225, 0.176]], S, 12);
  return m.build();
}

const VERT = /* glsl */`
in vec4 aCol,aB;uniform highp sampler2D uPose;uniform float uBase;
out vec3 vN;out vec3 vC;flat out float vK;out vec3 vL;
vec4 T(int i){return texelFetch(uPose,ivec2(i,gl_InstanceID+int(uBase)),0);}
void rx(inout vec3 p,inout vec3 n,float a){float c=cos(a),s=sin(a);p.yz=vec2(p.y*c-p.z*s,p.y*s+p.z*c);n.yz=vec2(n.y*c-n.z*s,n.y*s+n.z*c);}
void rz(inout vec3 p,inout vec3 n,float a){float c=cos(a),s=sin(a);p.xy=vec2(p.x*c-p.y*s,p.x*s+p.y*c);n.xy=vec2(n.x*c-n.y*s,n.x*s+n.y*c);}
void ry(inout vec3 p,inout vec3 n,float a){float c=cos(a),s=sin(a);p.xz=vec2(p.x*c+p.z*s,-p.x*s+p.z*c);n.xz=vec2(n.x*c+n.z*s,-n.x*s+n.z*c);}
void main(){
 vec4 t0=T(0),t1=T(1),t2=T(2),t3=T(3),t4=T(4),t5=T(5),t6=T(6),top=T(7),bot=T(8),skin=T(9),hair=T(10),shoe=T(11);
 vec3 p=position,n=normal;int L=int(aB.x+.5),k=int(aCol.a*255.+.5);
 float slim=shoe.w,gone=0.;vec3 c=skin.rgb;
 int tt=int(top.w+.5),bt=int(bot.w+.5),ht=int(hair.w+.5)%4,ex=int(hair.w+.5)/4;
 if(k==1)c=top.rgb;
 else if(k==2){if(tt!=2){c=top.rgb;p+=n*.004;}}
 else if(k==3){if(tt==1){c=top.rgb;p+=n*.007;}}
 else if(k==4)c=bot.rgb;
 else if(k==5){if(bt==0){c=bot.rgb;p+=n*(.006+.014*smoothstep(.5,.1,p.y));}}
 else if(k==6)c=shoe.rgb;
 else if(k==7){c=hair.rgb;if(ht==0&&p.y>1.67)gone=1.;}
 else if(k==8){c=hair.rgb;if(ht!=2)gone=1.;}
 else if(k==9){c=ex==3?vec3(.10,.13,.22):shoe.rgb;if(ex!=1&&ex!=3)gone=1.;}
 else if(k==10){c=vec3(.05);if(ex!=2&&ex!=3)gone=1.;}
 else if(k==11)c=vec3(.10,.07,.06);
 else if(k==12){c=bot.rgb;if(bt!=2)gone=1.;}
 else if(k==13){c=vec3(.10);if(ex!=3)gone=1.;}
 // slimmer waist and shoulders, a little more hip
 float y=p.y;if(L==0)p.x*=1.-slim*(.13*smoothstep(.98,1.12,y)*(1.-smoothstep(1.2,1.34,y))+.12*smoothstep(1.2,1.36,y)-.05*smoothstep(1.0,.9,y));
 if(L==1||L==2)p.x-=sign(p.x)*slim*.022;
 if(L==1||L==2){
  float s=L==1?1.:-1.;vec3 A=L==1?vec3(t3.z,t3.w,t4.x):t4.yzw;
  vec3 e=vec3(s*.207,1.14,.0);p-=e;rx(p,n,-A.z*aB.z);p+=e;
  vec3 h=vec3(s*.178,1.405,-.002);p-=h;rz(p,n,s*A.y*aB.y);rx(p,n,-A.x*aB.y);p+=h;
 }else if(L==3||L==4){
  float s=L==3?1.:-1.;vec4 A=L==3?vec4(t5.xy,t6.x,t6.z):vec4(t5.zw,t6.y,t6.w);
  vec3 a=vec3(s*.09,.085,-.01);p-=a;rx(p,n,-A.w*aB.w);p+=a;
  vec3 q=vec3(s*.09,.50,.006);p-=q;rx(p,n,A.y*aB.z);p+=q;
  vec3 h=vec3(s*.088,.925,0.);p-=h;rz(p,n,s*A.z*aB.y);rx(p,n,-A.x*aB.y);p+=h;
 }else if(L==6){
  float th=p.z>0.?max(t5.x,t5.z):min(t5.x,t5.z);vec3 h=vec3(0,.95,0.);p-=h;rx(p,n,-th*aB.y*.82);p+=h;
 }
 if(L==5){vec3 h=vec3(0,1.49,-.006);p-=h;rx(p,n,t3.x*aB.y);ry(p,n,t3.y*aB.y);p+=h;}
 if(L<=2||L==5){float s=L==0?aB.y:1.;vec3 b=vec3(0,1.02,0);p-=b;rx(p,n,t2.z*s);rz(p,n,t2.w*s);ry(p,n,t2.y*s);p+=b;}
 vL=p;
 vec3 h=vec3(0,.925,0);p-=h;rx(p,n,t1.w);rz(p,n,t2.x);p+=h;p.y+=t1.z;
 p*=t1.x;p.xz*=t1.y;ry(p,n,t0.w);
 vP=p+t0.xyz;vN=n;vC=c*c*(aCol.rgb*aCol.rgb);vK=float(k);
 gl_Position=gone>.5?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(vP,1.);
}`;
const FRAG = /* glsl */`
in vec3 vN;in vec3 vC;flat in float vK;in vec3 vL;
void main(){
 clipIt();vec3 dir=vP-cameraPosition;float d=length(dir);dir/=d;vec3 n=normalize(vN);if(dot(n,dir)>.25)n=-n;
 int k=int(vK);float rough=.85,f0=.03;vec3 a=vC,em=vec3(0);
 bool bare=k==0||k==11;if(bare){rough=.5;}
 if(k==7||k==8){rough=.45;f0=.05;}if(k==10||k==11){rough=.08;f0=.08;}if(k==6)rough=.6;
 if(k==1||k==4||k==12)a*=.90+.16*texture(uTex,vL.xy*2.3+vL.z*1.7).g;                       // folds
 // light glows a little at the edge of skin
 em=a*uSunCol*pow(clamp(1.-abs(dot(n,dir)),0.,1.),3.)*(bare?.10:.05)*max(dot(dir,uSun),0.);
 if(uWet>.3&&!bare)a*=.8;
 outCol=vec4(haze(surface(a,n,dir,rough,f0,.55+.45*smoothstep(-.7,.4,n.y),em),vP,dir,d),1.);
}`;

// Everyone in view, drawn in two calls.
export class Crowd {
  constructor(view, max = 190) {
    this.view = view; this.max = max; this.list = [];
    this.data = new Float32Array(max * TEXELS * 4);
    const t = this.tex = new THREE.DataTexture(this.data, TEXELS, max, THREE.RGBAFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false;
    this.mesh = [true, false].map((fine) => {
      const src = body(fine), g = new THREE.InstancedBufferGeometry(); g.index = src.index;
      for (const n of ['position', 'normal', 'aCol', 'aB']) g.setAttribute(n, src.attributes[n]);
      g.instanceCount = 0;
      const m = new THREE.Mesh(g, material({ vertex: VERT, fragment: FRAG, uniforms: { uPose: { value: t }, uBase: { value: 0 } }, side: THREE.DoubleSide }));
      m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; m.layers.enable(1); m.layers.enable(2); view.casters.add(m); view.scene.add(m); return m;
    });
  }
  begin() { this.list.length = 0; }
  add(f) { this.list.push(f); }
  end(cx, cz) {
    const L = this.list; for (const f of L) f.far2 = (f.x - cx) ** 2 + (f.z - cz) ** 2;
    L.sort((a, b) => a.far2 - b.far2); if (L.length > this.max) L.length = this.max;
    let near = 0; while (near < L.length && L[near].far2 < 900) near++;
    for (let i = 0; i < L.length; i++) L[i].write(this.data, i * TEXELS * 4);
    this.tex.needsUpdate = L.length > 0;
    const [a, b] = this.mesh; a.geometry.instanceCount = near; a.visible = near > 0;
    b.geometry.instanceCount = L.length - near; b.visible = L.length > near; b.material.uniforms.uBase.value = near;
  }
}

// ---------------------------------------------------------------- how people look

const rgb = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const SKIN = ['f0c8a8', 'e2b08a', 'cf9a72', 'b97f56', '9a6440', '7c4d30', '5e3824', 'f4d6bc'].map(rgb);
const HAIR = ['1c1512', '2a1d15', '3f2a1c', '6b4526', 'a8783e', 'd8b46a', '8e8a86', '120f10', 'a03a24'].map(rgb);
const TOPS = ['f4f1ea', 'ff5a6e', '57c7f0', 'ffd24a', '2b3a55', '101418', 'e9e2d0', '4fae8a', 'f28c3a', 'b65cc0', '8fb7d8', 'd64545', '6d7f8c', 'f7a8b8', 'cfe3c8'].map(rgb);
const LEGS = ['26324a', '3b4a68', '1a1c20', 'c9b48c', 'e9e4d8', '5a5f66', '7a5a40', '2f4f4a', 'd8dde2'].map(rgb);
const SHOES = ['f2f2f0', '20201f', '6a4a34', 'd84a4a', '3a76b8', 'c8b08a'].map(rgb);
const of = (list, r) => list[Math.floor(r * list.length) % list.length];

// kind: 'street', 'beach', 'office', 'cop', 'worker', or an object that overrides single choices
export function look(seed, kind = 'street', own = {}) {
  const h = (n) => hash(seed, n), slim = h(1) < 0.5 ? 1 : 0, beach = kind === 'beach';
  const l = {
    top: of(TOPS, h(2)), topKind: beach ? (h(3) < 0.55 ? 2 : 0) : h(3) < 0.64 ? 0 : h(3) < 0.84 ? 1 : 2, legs: of(LEGS, h(4)), legKind: beach ? 1 : slim && h(5) < 0.3 ? 2 : h(5) < 0.62 ? 0 : 1,
    skin: of(SKIN, h(6)), hair: of(HAIR, h(7)), hairKind: slim ? (h(8) < 0.7 ? 2 : 1) : h(8) < 0.14 ? 0 : 1, shoes: of(SHOES, h(9)), extra: h(10) < 0.14 ? 1 : h(10) < 0.36 ? 2 : 0,
    slim, tall: lerp(0.93, 1.07, h(11)) * (slim ? 0.965 : 1.01), wide: lerp(0.94, 1.12, h(12) ** 1.6),
  };
  if (kind === 'office') Object.assign(l, { topKind: 1, legKind: slim && h(5) < 0.5 ? 2 : 0, top: of(TOPS.filter((_, i) => [0, 4, 6, 10, 12].includes(i)), h(2)), legs: of(LEGS.slice(0, 3), h(4)), extra: h(10) < 0.2 ? 2 : 0 });
  if (kind === 'cop') Object.assign(l, { topKind: 0, legKind: 0, top: rgb('23304a'), legs: rgb('1a2438'), shoes: rgb('141414'), extra: 3 });
  if (kind === 'worker') Object.assign(l, { topKind: 0, legKind: 0, top: rgb('ff8a2a'), legs: rgb('2b3a55'), shoes: rgb('d8a030'), extra: 1 });
  return Object.assign(l, own);
}
export const LEADS = [
  { name: 'Coral', top: rgb('ff5a6e'), topKind: 0, legs: rgb('26324a'), legKind: 0, skin: rgb('b97f56'), hair: rgb('1c1512'), hairKind: 1, shoes: rgb('f2f2f0'), extra: 2, slim: 0, tall: 1.03, wide: 1 },
  { name: 'Tide', top: rgb('57c7f0'), topKind: 2, legs: rgb('e9e4d8'), legKind: 1, skin: rgb('cf9a72'), hair: rgb('2a1d15'), hairKind: 2, shoes: rgb('f2f2f0'), extra: 2, slim: 1, tall: 0.99, wide: 0.98 },
  { name: 'Noon', top: rgb('ffd24a'), topKind: 0, legs: rgb('1a1c20'), legKind: 0, skin: rgb('7c4d30'), hair: rgb('120f10'), hairKind: 1, shoes: rgb('ffd24a'), extra: 1, slim: 0, tall: 1.05, wide: 1.05 },
  { name: 'Ember', top: rgb('1a1c20'), topKind: 1, legs: rgb('6b1f3a'), legKind: 0, skin: rgb('f0c8a8'), hair: rgb('a03a24'), hairKind: 2, shoes: rgb('1a1a1a'), extra: 0, slim: 1, tall: 1.0, wide: 0.96 },
];

// ---------------------------------------------------------------- how people move

export class Figure {
  constructor(looks) {
    this.x = 0; this.y = 0; this.z = 0; this.yaw = 0; this.speed = 0; this.pose = 'move'; this.t = Math.random() * 50; this.phase = Math.random() * TAU; this.since = 0;
    this.p = new Float32Array(JOINTS); this.q = new Float32Array(JOINTS); this.setLook(looks); this.far2 = 0; this.nod = 0; this.look = 0;
  }
  setLook(l) {
    this.looks = l; const s = this.style = new Float32Array(20);
    s.set([...l.top, l.topKind, ...l.legs, l.legKind, ...l.skin, 0, ...l.hair, l.hairKind + 4 * l.extra, ...l.shoes, l.slim]);
  }
  set(pose) { if (pose === this.pose) return; this.pose = pose; this.since = 0; for (let i = 1; i < JOINTS; i++) { let a = this.p[i] % TAU; if (a > Math.PI) a -= TAU; if (a < -Math.PI) a += TAU; this.p[i] = a; } }
  write(d, o) {
    const p = this.p, l = this.looks; d[o] = this.x; d[o + 1] = this.y; d[o + 2] = this.z; d[o + 3] = this.yaw; d[o + 4] = l.tall; d[o + 5] = l.wide;
    for (let i = 0; i < JOINTS; i++) d[o + 6 + i] = p[i];
    d.set(this.style, o + 28);
  }
  // Work out the joint angles for this moment and ease towards them.
  animate(dt) {
    const q = this.q, t = (this.t += dt), v = this.speed; this.since += dt; q.fill(0);
    q[J.ALO] = q[J.ARO] = 0.10; q[J.EL] = q[J.ER] = 0.18; q[J.KL] = q[J.KR] = 0.04; q[J.CHEST] = 0.015 * Math.sin(t * 1.7); let k = 14;
    const stand = () => { const w = Math.sin(t * 0.37 + this.phase); q[J.ROLL] = 0.022 * w; q[J.SIDE] = -0.03 * w; q[J.SL] = q[J.SR] = 0.05; q[J.TL] = 0.04 + 0.05 * Math.max(0, w); q[J.KL] = 0.06 + 0.12 * Math.max(0, w); q[J.LOOK] = 0.3 * Math.sin(t * 0.23 + this.phase * 2); };
    switch (this.pose) {
      case 'move': {
        if (v < 0.12) { stand(); break; }
        const run = smooth(2.2, 4.4, v), L = lerp(lerp(0.95, 1.5, sat(v / 1.5)), 2.9, run), go = sat(v * 1.6); this.phase += v / L * TAU * dt;
        const s = Math.sin(this.phase), c = Math.cos(this.phase), A = Math.asin(clamp(L / 3.45, 0, 0.86)) * go, K = lerp(0.95, 1.95, run) * go, kc = Math.cos(this.phase - 0.25);
        q[J.TL] = A * s + run * 0.22; q[J.TR] = -A * s + run * 0.22; q[J.KL] = K * Math.pow(Math.max(0, kc), 1.3) + 0.07 + run * 0.15; q[J.KR] = K * Math.pow(Math.max(0, -kc), 1.3) + 0.07 + run * 0.15;
        q[J.FL] = 0.25 * s * go; q[J.FR] = -0.25 * s * go;
        const B = lerp(0.42, 0.95, run) * go; q[J.AL] = -B * s + run * 0.1; q[J.AR] = B * s + run * 0.1; q[J.EL] = lerp(0.22, 1.5, run) + 0.15 * Math.max(0, -s); q[J.ER] = lerp(0.22, 1.5, run) + 0.15 * Math.max(0, s);
        q[J.Y] = -0.018 - 0.045 * run + (0.02 + 0.05 * run) * Math.abs(c); q[J.PITCH] = 0.03 + run * 0.17; q[J.TWIST] = 0.10 * s; q[J.SIDE] = 0.02 * c; q[J.NOD] = -run * 0.12; k = 26; break;
      }
      case 'talk': stand(); q[J.AR] = 0.55 + 0.35 * Math.sin(t * 2.3); q[J.ER] = 1.25 + 0.4 * Math.sin(t * 3.1); q[J.ARO] = 0.2; q[J.AL] = 0.25 + 0.2 * Math.sin(t * 1.7 + 1); q[J.EL] = 0.9 + 0.3 * Math.sin(t * 2.2); q[J.NOD] = 0.07 * Math.sin(t * 2.9); q[J.LOOK] = 0; break;
      case 'phone': stand(); q[J.AR] = 0.85; q[J.ARO] = 0.32; q[J.ER] = 2.3; q[J.NOD] = 0.08; q[J.LOOK] = -0.15; break;
      case 'lean': stand(); q[J.PITCH] = -0.12; q[J.AL] = 0.6; q[J.AR] = 0.6; q[J.EL] = q[J.ER] = 1.9; q[J.TL] = 0.5; q[J.KL] = 1.0; break;
      case 'wave': stand(); q[J.AR] = 2.75; q[J.ARO] = 0.25 + 0.35 * Math.sin(t * 7); q[J.ER] = 0.35; q[J.AL] = 2.6; q[J.ALO] = 0.3 + 0.3 * Math.sin(t * 7 + 1); break;
      case 'up': stand(); q[J.AL] = q[J.AR] = 2.6; q[J.ALO] = q[J.ARO] = 0.35; q[J.EL] = q[J.ER] = 0.7; q[J.LOOK] = 0; break;
      case 'cower': q[J.Y] = -0.42; q[J.TL] = 1.7; q[J.TR] = 1.2; q[J.KL] = 2.1; q[J.KR] = 2.0; q[J.PITCH] = 0.45; q[J.AL] = q[J.AR] = 2.0; q[J.EL] = q[J.ER] = 2.2; q[J.NOD] = 0.5; break;
      case 'sit': q[J.Y] = -0.80; q[J.TL] = 1.46; q[J.TR] = 1.46; q[J.KL] = q[J.KR] = 1.42; q[J.PITCH] = -0.08; q[J.AL] = q[J.AR] = 0.55; q[J.EL] = q[J.ER] = 0.85; q[J.SL] = q[J.SR] = 0.12; q[J.LOOK] = 0.4 * Math.sin(t * 0.3 + this.phase); break;
      case 'drive': q[J.Y] = -0.80; q[J.TL] = q[J.TR] = 1.38; q[J.KL] = 0.95; q[J.KR] = 0.85; q[J.PITCH] = -0.16; q[J.AL] = 1.05 + 0.3 * this.look; q[J.AR] = 1.05 - 0.3 * this.look; q[J.ALO] = q[J.ARO] = -0.02; q[J.EL] = q[J.ER] = 0.62; q[J.LOOK] = -0.35 * this.look; break;
      case 'ride': q[J.Y] = -0.76; q[J.TL] = q[J.TR] = 1.05; q[J.KL] = q[J.KR] = 1.55; q[J.SL] = q[J.SR] = 0.34; q[J.PITCH] = 0.24; q[J.AL] = q[J.AR] = 1.0; q[J.EL] = q[J.ER] = 0.45; q[J.ALO] = q[J.ARO] = 0.12; q[J.NOD] = -0.2; q[J.ROLL] = 0.2 * this.look; break;
      case 'swim': { this.phase += (0.9 + v * 0.8) * TAU * 0.55 * dt; const s = this.phase; q[J.Y] = -1.00; q[J.PITCH] = 1.38; q[J.NOD] = -0.75; q[J.AL] = -s; q[J.AR] = -s + Math.PI; q[J.EL] = 0.35 + 0.3 * Math.sin(s); q[J.ER] = 0.35 - 0.3 * Math.sin(s); q[J.ROLL] = 0; q[J.TWIST] = 0.35 * Math.sin(s); q[J.TL] = 0.28 * Math.sin(s * 3); q[J.TR] = -q[J.TL]; q[J.KL] = q[J.KR] = 0.2; k = 22; break; }
      case 'tread': q[J.Y] = -1.43 + 0.03 * Math.sin(t * 2.2); q[J.PITCH] = 0.12; q[J.ALO] = 0.9 + 0.3 * Math.sin(t * 2.4); q[J.ARO] = 0.9 + 0.3 * Math.sin(t * 2.4 + 0.4); q[J.AL] = 0.5 + 0.35 * Math.cos(t * 2.4); q[J.AR] = 0.5 + 0.35 * Math.cos(t * 2.4 + 0.4); q[J.TL] = 0.35 + 0.35 * Math.sin(t * 3.4); q[J.TR] = 0.35 - 0.35 * Math.sin(t * 3.4); q[J.KL] = q[J.KR] = 0.6; break;
      case 'fall': q[J.Y] = -0.82; q[J.PITCH] = -1.52; q[J.ALO] = 1.15; q[J.ARO] = 0.7; q[J.AR] = 0.4; q[J.EL] = 0.5; q[J.TL] = 0.35; q[J.KL] = 0.7; q[J.SL] = q[J.SR] = 0.22; q[J.LOOK] = 0.5; k = 11; break;
      case 'trip': q[J.Y] = -0.80; q[J.PITCH] = 1.5; q[J.AL] = 2.2; q[J.AR] = 1.7; q[J.EL] = q[J.ER] = 0.9; q[J.KL] = 0.6; q[J.NOD] = -0.3; k = 11; break;
      case 'rise': q[J.Y] = -0.48; q[J.TL] = 1.75; q[J.KL] = 1.9; q[J.TR] = 0.5; q[J.KR] = 1.9; q[J.PITCH] = 0.45; q[J.AL] = 0.7; q[J.EL] = 0.4; q[J.AR] = 0.3; k = 8; break;
      case 'jump': q[J.TL] = 0.75; q[J.KL] = 1.15; q[J.TR] = -0.1; q[J.KR] = 0.55; q[J.ALO] = 0.75; q[J.ARO] = 0.75; q[J.AL] = -0.3; q[J.AR] = 0.5; q[J.EL] = q[J.ER] = 0.5; q[J.PITCH] = 0.08; break;
      case 'punch': { stand(); const a = clamp(this.since / 0.34, 0, 1), hit = Math.sin(Math.min(a * 1.25, 1) * Math.PI); q[J.AR] = 1.5; q[J.ER] = lerp(2.0, 0.12, hit); q[J.TWIST] = lerp(-0.35, 0.5, hit); q[J.AL] = 0.9; q[J.EL] = 1.9; q[J.PITCH] = 0.12 * hit; q[J.TL] = 0.35 * hit; q[J.LOOK] = 0; k = 34; break; }
      case 'lie': q[J.Y] = -0.80; q[J.PITCH] = -1.38; q[J.AL] = 0.1; q[J.ALO] = 0.3; q[J.ARO] = 0.35; q[J.TL] = 0.15 + (this.phase > 3 ? 0.6 : 0); q[J.KL] = 0.1 + (this.phase > 3 ? 1.1 : 0); q[J.TR] = 0.1; q[J.CHEST] = 0.25; break;
      case 'carry': stand(); q[J.AL] = q[J.AR] = 0.95; q[J.EL] = q[J.ER] = 1.15; q[J.PITCH] = -0.08; break;
      case 'dance': { const b = t * TAU * 1.03, s = Math.sin(b), c = Math.cos(b / 2 + this.phase); q[J.Y] = -0.05 - 0.04 * Math.abs(s); q[J.ROLL] = 0.09 * c; q[J.SIDE] = -0.16 * c; q[J.TWIST] = 0.35 * c; q[J.TL] = 0.2 + 0.18 * c; q[J.TR] = 0.2 - 0.18 * c; q[J.KL] = 0.42 + 0.2 * c; q[J.KR] = 0.42 - 0.2 * c; const hi = this.phase > 3; q[J.AL] = hi ? 2.4 + 0.3 * s : 0.7 + 0.4 * c; q[J.AR] = hi ? 2.3 - 0.3 * s : 0.7 - 0.4 * c; q[J.EL] = q[J.ER] = 1.2 + 0.3 * s; q[J.ALO] = q[J.ARO] = 0.35; q[J.NOD] = 0.1 * s; break; }
      default: stand();
    }
    q[J.NOD] += this.nod; if (this.pose === 'move' || this.pose === 'talk') q[J.LOOK] += this.look;
    const a = 1 - Math.exp(-k * dt), p = this.p; for (let i = 0; i < JOINTS; i++) p[i] += (q[i] - p[i]) * a;
  }
  snap() { this.animate(0); this.p.set(this.q); }
}
