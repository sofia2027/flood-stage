// The sky over Miami for a real date and hour: where the sun and moon stand, what colour the
// light is, and how much cloud the weather record says there was.

import * as THREE from 'three';
import { U, NOISE, SKYUV } from './glsl.js';
import { clamp, lerp, sat, smooth, TAU } from './util.js';

const RAD = Math.PI / 180;

// Sun and moon as directions (x east, y up, z south). `day` counts from 1 January, `hour` is
// clock time, `utc` the clock's offset. Good to about a degree, which is plenty to look at.
export function heavens(year, day, hour, lat, lon, utc) {
  const n = day + 1 + hour / 24, B = TAU * (n - 81) / 364;
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const solar = hour + (4 * (lon - utc * 15) + eot) / 60, H = 15 * (solar - 12) * RAD;
  const L = TAU * (n - 80.5) / 365.25, dec = Math.asin(Math.sin(23.44 * RAD) * Math.sin(L)), phi = lat * RAD;
  const dir = (d, h) => new THREE.Vector3(-Math.cos(d) * Math.sin(h), Math.sin(d) * Math.sin(phi) + Math.cos(d) * Math.cos(h) * Math.cos(phi),
    -(Math.sin(d) * Math.cos(phi) - Math.cos(d) * Math.cos(h) * Math.sin(phi)));
  // a known new moon: 6 January 2000, 18:14 UTC
  const days = (Date.UTC(year, 0, 1) - Date.UTC(2000, 0, 6, 18, 14)) / 864e5 + day + (hour - utc) / 24;
  const age = ((days / 29.530588) % 1 + 1) % 1;
  const md = Math.asin(Math.sin(23.44 * RAD) * Math.sin(L + age * TAU));
  return { sun: dir(dec, H), moon: dir(md, H - age * TAU), age, lit: (1 - Math.cos(age * TAU)) / 2 };
}

// Colours of the clear sky for each height of the sun, in degrees.
//      height  zenith               middle               horizon              glow                 sunlight           exposure
const K = [
  [-18, [0.006, 0.010, 0.030], [0.011, 0.016, 0.042], [0.036, 0.032, 0.058], [0.00, 0.00, 0.00], [0, 0, 0], 2.10],
  [-11, [0.010, 0.017, 0.055], [0.026, 0.029, 0.082], [0.085, 0.055, 0.096], [0.10, 0.03, 0.05], [0, 0, 0], 1.95],
  [-6, [0.022, 0.038, 0.115], [0.080, 0.068, 0.170], [0.300, 0.145, 0.205], [0.62, 0.17, 0.13], [0, 0, 0], 1.50],
  [-2, [0.050, 0.080, 0.215], [0.210, 0.140, 0.300], [0.780, 0.320, 0.320], [1.75, 0.50, 0.19], [0.10, 0.03, 0.01], 1.15],
  [1, [0.080, 0.120, 0.310], [0.340, 0.220, 0.390], [1.080, 0.450, 0.330], [2.40, 0.74, 0.22], [1.50, 0.46, 0.11], 1.00],
  [5, [0.095, 0.165, 0.410], [0.400, 0.310, 0.470], [1.080, 0.580, 0.390], [2.30, 0.92, 0.30], [3.20, 1.32, 0.42], 0.92],
  [11, [0.095, 0.210, 0.520], [0.340, 0.420, 0.620], [0.960, 0.720, 0.540], [1.60, 0.86, 0.38], [3.90, 2.15, 0.95], 0.84],
  [22, [0.085, 0.245, 0.620], [0.260, 0.490, 0.800], [0.760, 0.800, 0.820], [0.85, 0.62, 0.38], [4.20, 3.05, 1.90], 0.76],
  [45, [0.060, 0.235, 0.660], [0.210, 0.510, 0.880], [0.580, 0.790, 0.960], [0.45, 0.42, 0.34], [4.40, 3.75, 2.90], 0.70],
  [90, [0.050, 0.225, 0.660], [0.190, 0.500, 0.890], [0.540, 0.770, 0.960], [0.36, 0.38, 0.34], [4.50, 4.00, 3.30], 0.68],
];
function key(e) {
  let i = 1; while (i < K.length - 1 && K[i][0] < e) i++;
  const a = K[i - 1], b = K[i], t = sat((e - a[0]) / (b[0] - a[0])), m = (k) => a[k].map((v, j) => lerp(v, b[k][j], t));
  return { zen: m(1), mid: m(2), hor: m(3), glow: m(4), sun: m(5), exposure: lerp(a[6], b[6], t) };
}

const SKY = /* glsl */`
uniform vec3 cZen,cMid,cHor,cGlow,cSun,cCity,uDisc,uMoon;uniform vec4 uCloud;uniform vec4 uBolt;uniform float uStars,uAge,uT;
float fb3(vec2 p){float a=.5,s=0.;for(int i=0;i<3;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s*1.14;}
float fb5(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.52;}return s;}
float puff(vec2 p){vec2 q=vec2(vn(p*1.3+9.),vn(p*1.3+31.))-.5;return fb3(p*.95+q*.35)*.66+fb5(p*3.3+q*.9+5.)*.36;}
vec3 sky(vec3 d,float fine){
 float y=max(d.y,0.);
 vec3 c=mix(cHor,cMid,smoothstep(0.,.24,y));c=mix(c,cZen,smoothstep(.10,.78,y));
 vec2 sa=normalize(uDisc.xz+vec2(1e-4,0.)),da=normalize(d.xz+vec2(1e-5,0.));
 float az=max(dot(sa,da)*.5+.5,0.),sd=clamp(dot(d,uDisc),0.,1.);
 c+=cGlow*pow(az,4.5)*exp(-y*4.2)*.62;
 c+=cGlow*pow(sd,14.)*(fine>.5?.10:.05);
 c+=cCity*exp(-y*5.5)*(.55+.45*smoothstep(.6,-.6,da.x));
 vec3 disc=cSun*(pow(sd,120.)*.14+pow(sd,1500.)*.9)*(fine>.5?1.:.45);
 if(fine>.5)disc+=cSun*smoothstep(.99990,.99995,sd)*26.;
 if(uStars>.01&&fine>.5){
  vec2 q=d.xz/(1.+d.y)*170.,i=floor(q);vec2 o=h22(i);float h=h21(i+31.);
  float s=smoothstep(.955,1.,h)*smoothstep(.16,.0,length(fract(q)-.25-.5*o));
  c+=vec3(.85,.92,1.)*s*uStars*(.5+.5*sin(uT*3.+h*90.))*smoothstep(.02,.3,y)*.8;
  vec3 mr=normalize(cross(vec3(0,1,0),uMoon)),mu=cross(uMoon,mr);
  vec2 m=vec2(dot(d,mr),dot(d,mu))/.021;float r=dot(m,m);
  if(r<1.&&dot(d,uMoon)>0.){vec3 n=vec3(m,sqrt(1.-r));float l=max(dot(n,vec3(-sin(uAge*6.28318),0.,-cos(uAge*6.28318))),0.);
   c+=vec3(1.,.96,.86)*(l*1.5+.012)*(.72+.35*fb3(m*2.2+4.))*smoothstep(1.,.93,r)*uStars;}
  c+=vec3(.35,.42,.6)*pow(max(dot(d,uMoon),0.),260.)*.16*uStars;
 }
 float cover=uCloud.x,storm=uCloud.y;vec2 dr=uCloud.zw;float hide=0.;
 vec3 lit=cSun*.42+cGlow*.35+cMid*.5,shade=mix(cMid*.62+cZen*.3,cHor*.5,.35)+cCity*.22;
 lit=mix(lit,vec3(dot(lit,vec3(.33)))*.55,storm*.8);shade=mix(shade,vec3(dot(shade,vec3(.33)))*.6,storm*.9);
 if(d.y>.004){
  // thin high cloud, combed by the wind
  vec2 h=d.xz/(d.y+.22);float ci=fb3(vec2(h.x*1.1+h.y*.5,h.y*3.4-h.x*.8)*.9+dr*.3+3.);
  float cir=smoothstep(.50,.86,ci+cover*.10)*.55*smoothstep(.02,.22,y)*(1.-storm);
  c=mix(c,lit*1.15+cGlow*.25*pow(az,2.),cir);hide=cir*.5;
  // the main deck
  vec2 p=d.xz/(d.y+.14)*1.05+dr;
  float n=puff(p),th=mix(.72,.33,cover),den=smoothstep(th,th+mix(.09,.26,cover),n);
  if(den>.001){
   float s2=puff(p+sa*.20*(1.2-uDisc.y)),sh=smoothstep(th-.05,th+.42,s2);
   vec3 cc=mix(lit*1.35,shade,clamp(sh*1.15+(n-th)*.9,0.,1.));
   cc+=cSun*.55*pow(sd,18.)*(1.-smoothstep(0.,.35,n-th));
   float fade=smoothstep(.015,.14,y);
   c=mix(c,mix(c,cc,.94),den*fade);hide=max(hide,den*fade);
  }
 }
 // heaped cloud standing on the horizon
 float a=atan(d.z,d.x),bank=0.;
 for(int i=0;i<2;i++){ // twice near the join behind the viewer's back, so it cannot be seen
  float join=smoothstep(2.75,3.1416,a);if(i==1&&join<=0.)break;if(i==1)a-=6.2831853;float part=i==1?join:1.;
  float hh=.03+.19*pow(fb3(vec2(a*2.6+dr.x*.05,2.)),2.2)*(.6+cover);
  float e=fb5(vec2(a*13.+dr.x*.12,d.y*19.));float k=hh-d.y+(e-.5)*.085;
  bank=smoothstep(.0,.016,k)*smoothstep(-.01,.03,d.y+.012)*(1.-storm*.7);
  float e2=fb5(vec2(a*13.+dr.x*.12-sign(sa.x*da.y-sa.y*da.x)*.16,d.y*19.+.55));
  vec3 cc=mix(shade*1.05,lit*1.18,smoothstep(-.16,.20,e-e2+.05+(d.y-hh*.45)*1.6));
  cc=mix(cc,cHor+cGlow*pow(az,4.)*.4,exp(-max(d.y,0.)*19.)*.72);
  bank*=part;c=mix(c,cc,bank*.93);hide=max(hide,bank*.95);}
 c+=disc*(1.-hide);
 float b=pow(max(dot(da,uBolt.xy),0.),12.);
 c+=vec3(.75,.82,1.)*uBolt.z*(.12+b*.9*exp(-y*2.5)+hide*.25);
 return c;}
`;

export class Sky {
  constructor(renderer, scene, place) {
    this.r = renderer; this.place = place;
    const v = (value) => ({ value });
    this.S = {
      cZen: v(new THREE.Vector3()), cMid: v(new THREE.Vector3()), cHor: v(new THREE.Vector3()), cGlow: v(new THREE.Vector3()),
      cSun: v(new THREE.Vector3()), cCity: v(new THREE.Vector3()), uDisc: v(new THREE.Vector3(0, 1, 0)), uMoon: v(new THREE.Vector3(0, 1, 0)),
      uCloud: v(new THREE.Vector4()), uBolt: v(new THREE.Vector4(1, 0, 0, 0)), uStars: v(0), uAge: v(0), uT: U.uTime,
    };
    this.target = new THREE.WebGLRenderTarget(512, 128, {
      type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, wrapS: THREE.RepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    });
    U.uSky.value = this.target.texture;
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const map = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.S, depthTest: false, depthWrite: false,
      vertexShader: 'out vec2 q;void main(){q=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `precision highp float;in vec2 q;layout(location=0) out highp vec4 o;${NOISE}${SKYUV}${SKY}void main(){o=vec4(min(sky(skyDir(q),0.),vec3(40.)),1.);}`,
    });
    this.mapScene = new THREE.Scene(); this.mapCam = new THREE.Camera();
    const q = new THREE.Mesh(tri, map); q.frustumCulled = false; this.mapScene.add(q);
    const dome = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthWrite: false, depthFunc: THREE.LessEqualDepth,
      uniforms: { ...this.S, uInv: v(new THREE.Matrix4()), uEye: v(new THREE.Matrix4()) },
      vertexShader: `uniform mat4 uInv,uEye;out vec3 d;void main(){vec4 p=uInv*vec4(position.xy,1.,1.);d=mat3(uEye)*(p.xyz/p.w);gl_Position=vec4(position.xy,1.,1.);}`,
      fragmentShader: `precision highp float;in vec3 d;layout(location=0) out highp vec4 o;${NOISE}${SKY}void main(){vec3 n=normalize(d);
        vec3 c=sky(vec3(n.x,max(n.y,-.02),n.z),1.);o=vec4(min(c,vec3(60.)),1.);}`,
    });
    this.dome = new THREE.Mesh(tri, dome); this.dome.frustumCulled = false; this.dome.renderOrder = 50;
    this.dome.onBeforeRender = (r, s, cam) => { dome.uniforms.uInv.value.copy(cam.projectionMatrixInverse); dome.uniforms.uEye.value.copy(cam.matrixWorld); };
    scene.add(this.dome);
    this.drift = new THREE.Vector2(); this.flash = 0; this.next = 4; this.wet = 0; this.frame = 0;
    this.exposure = 1; this.onThunder = null;
  }

  // year, whole days and clock hours, then the weather of that hour, then seconds passed.
  update(year, day, hour, now, windDir, dt) {
    const S = this.S, h = heavens(year, day, hour, this.place.lat, this.place.lon, this.place.utc);
    const deg = Math.asin(clamp(h.sun.y, -1, 1)) / RAD, k = key(deg);
    this.sunDeg = deg; this.moonLit = h.lit;
    const cover = clamp(now.cloud * 0.92 + 0.06, 0.12, 1), storm = smooth(1.5, 9, now.rain);
    this.cover = this.cover === undefined ? cover : lerp(this.cover, cover, 1 - Math.exp(-dt * 0.3));
    this.storm = this.storm === undefined ? storm : lerp(this.storm, storm, 1 - Math.exp(-dt * 0.35));
    const grey = smooth(0.78, 1, this.cover) * 0.55 + this.storm * 0.45;
    const night = 1 - smooth(-5, 3.5, deg);
    const mute = (c, a, g) => { const l = (c[0] + c[1] + c[2]) / 3 * g; return [lerp(c[0], l, a), lerp(c[1], l * 1.02, a), lerp(c[2], l * 1.06, a)]; };
    const zen = mute(k.zen, grey, 1.05 - this.storm * 0.35), mid = mute(k.mid, grey, 0.95 - this.storm * 0.35), hor = mute(k.hor, grey * 0.9, 0.85 - this.storm * 0.3);
    const glow = k.glow.map((v) => v * (1 - grey * 0.85)), sun = k.sun.map((v) => v * (1 - grey * 0.9));
    S.cZen.value.fromArray(zen); S.cMid.value.fromArray(mid); S.cHor.value.fromArray(hor); S.cGlow.value.fromArray(glow); S.cSun.value.fromArray(sun);
    const moonUp = smooth(-0.02, 0.2, h.moon.y) * h.lit * smooth(-5, -10, deg) * (1 - grey * 0.8);
    S.cCity.value.set(0.085, 0.050, 0.055).multiplyScalar(night * (1 + this.cover * 0.8));
    S.uDisc.value.copy(h.sun); S.uMoon.value.copy(h.moon); S.uAge.value = h.age; S.uStars.value = smooth(-5, -13, deg) * (1 - grey);
    this.drift.x += Math.sin(windDir) * -(0.0016 + now.wind * 0.0005) * dt; this.drift.y += Math.cos(windDir) * (0.0016 + now.wind * 0.0005) * dt;
    S.uCloud.value.set(this.cover, this.storm, this.drift.x, this.drift.y);

    // lightning, when it rained hard that hour
    this.flash = Math.max(0, this.flash - dt * 5.5);
    if (this.storm > 0.35) {
      this.next -= dt;
      if (this.next < 0) {
        const a = Math.random() * TAU, far = Math.random();
        S.uBolt.value.set(Math.cos(a), Math.sin(a), 0, 0); this.flash = 1.1 - far * 0.6; this.next = 3 + Math.random() * 14;
        if (this.onThunder) this.onThunder(a, far);
      }
    }
    const fl = this.flash * (Math.sin(this.flash * 40) > -0.3 ? 1 : 0.3);
    S.uBolt.value.z = fl;

    // the light everything else is drawn with
    const useMoon = deg < -5.5;
    U.uSun.value.copy(useMoon && h.moon.y > 0.05 ? h.moon : h.sun);
    if (!useMoon && U.uSun.value.y < 0.03) { U.uSun.value.y = 0.03; U.uSun.value.normalize(); }
    if (useMoon && h.moon.y <= 0.05) U.uSun.value.set(0.4, 0.8, 0.3).normalize();
    if (useMoon) U.uSunCol.value.set(0.075, 0.105, 0.17).multiplyScalar(moonUp * 1.3);
    else U.uSunCol.value.fromArray(sun).multiplyScalar(smooth(-1.2, 1.5, deg));
    const amb = (a, b, t, m) => a.map((v, i) => lerp(v, b[i], t) * m);
    const base = night * 0.012 + fl * 0.35;
    U.uTop.value.set(...zen.map((v, i) => v * 0.42 + mid[i] * 0.52 + hor[i] * 0.26)).addScalar(base);
    U.uSide.value.fromArray(amb(mid, hor, 0.5, 0.74)).addScalar(base * 0.8);
    U.uLow.value.fromArray(amb(mid, hor, 0.6, 0.27)).addScalar(base * 0.35);
    U.uLow.value.addScaledVector(U.uSunCol.value, 0.055 * Math.max(U.uSun.value.y, 0.12));
    U.uGlow.value.fromArray(glow).multiplyScalar(0.16);
    U.uNight.value = night; U.uHour.value = hour < 6 ? hour + 24 : hour;
    U.uRain.value = lerp(U.uRain.value, sat(now.rain / 7) * (now.rain > 0.15 ? 1 : 0), 1 - Math.exp(-dt * 0.8));
    this.wet = clamp(this.wet + (now.rain > 0.15 ? dt * 0.09 * (0.4 + now.rain / 4) : -dt * 0.012), 0, 1);
    U.uWet.value = this.wet;
    const mist = 1 + this.storm * 2.1 + smooth(0.5, 1, this.cover) * 0.25;
    U.uFog.value.set(mist / lerp(10500, 6800, night), 1 / lerp(460, 280, this.storm));
    U.uWind.value.set(-Math.sin(windDir), Math.cos(windDir)).multiplyScalar(now.wind);
    this.exposure = k.exposure * (1 + grey * 0.25 * (1 - night));
    if (this.frame++ % 6 === 0) this.render();
  }

  render() {
    const r = this.r, old = r.getRenderTarget();
    r.setRenderTarget(this.target); r.render(this.mapScene, this.mapCam); r.setRenderTarget(old);
  }
}
