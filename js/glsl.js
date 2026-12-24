// One lighting model for the whole city. Every material shares these uniforms, so changing
// the time of day or the weather in one place changes it everywhere.

import * as THREE from 'three';

const v = (value) => ({ value });
export const U = {
  uTime: v(0),
  uSun: v(new THREE.Vector3(0, 1, 0)),           // direction to the sun, or to the moon at night
  uSunCol: v(new THREE.Vector3(1, 1, 1)),
  uTop: v(new THREE.Vector3()), uSide: v(new THREE.Vector3()), uLow: v(new THREE.Vector3()),
  uGlow: v(new THREE.Vector3()),                  // extra sky light from the sunset side
  uNight: v(0), uWet: v(0), uRain: v(0),
  uSky: v(null),
  uFog: v(new THREE.Vector2(1 / 5200, 1 / 420)),
  uSh0: v(null), uSh1: v(null), uSh2: v(null),
  uShM0: v(new THREE.Matrix4()), uShM1: v(new THREE.Matrix4()), uShM2: v(new THREE.Matrix4()),
  uLM: v(null), uLMc: v(new THREE.Vector4(0, 0, 480, 0)),
  uGround: v(null), uSize: v(new THREE.Vector2(1, 1)),
  uFlood: v(null), uLevel: v(new THREE.Vector2(0, 0)), uBed: v(null),
  uClip: v(new THREE.Vector2(0, 0)),
  uRefl: v(null), uReflM: v(new THREE.Matrix4()), uReflOn: v(0),
  uWind: v(new THREE.Vector2(1, 0)),
  uHour: v(12),
  uTex: v(null),
};

// Fine detail for surfaces, drawn once here instead of loaded: grain, blotches, blades of
// grass and hairline cracks, one in each colour channel. The edges join up.
export function detailTexture(renderer) {
  const N = 512, px = new Uint8Array(N * N * 4), f = new Float32Array(N * N);
  let s = 7; const R = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) ^ Math.imul(s ^ (s >>> 13), 3266489917)) >>> 0) / 4294967296;
  const layer = (cells) => { const g = new Float32Array(cells * cells); for (let i = 0; i < g.length; i++) g[i] = R(); return (x, y) => { const u = x / N * cells, v = y / N * cells, i = Math.floor(u), j = Math.floor(v); let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const G = (p, q) => g[(q % cells) * cells + (p % cells)]; return (G(i, j) * (1 - a) + G(i + 1, j) * a) * (1 - b) + (G(i, j + 1) * (1 - a) + G(i + 1, j + 1) * a) * b; }; };
  const L = [4, 8, 16, 32, 64, 128, 256].map(layer), C = [6, 12, 24, 48].map(layer);
  for (let q = 0; q < 15000; q++) {                       // blades
    let x = R() * N, y = R() * N; const a = R() * 6.283, l = 5 + R() * 11, b = 0.35 + R() * 0.65, dx = Math.cos(a), dy = Math.sin(a);
    for (let t = 0; t < l; t++) { const k = ((y | 0) & (N - 1)) * N + ((x | 0) & (N - 1)); f[k] = Math.max(f[k] * 0.35, b * (0.55 + 0.45 * t / l)); x += dx; y += dy; }
  }
  for (let y = 0, k = 0; y < N; y++) for (let x = 0; x < N; x++, k += 4) {
    const v = L.map((g) => g(x, y));
    px[k] = 255 * Math.min(1, Math.max(0, R() * 0.45 + v[6] * 0.35 + v[5] * 0.2));
    px[k + 1] = 255 * Math.min(1, v[0] * 0.36 + v[1] * 0.26 + v[2] * 0.18 + v[3] * 0.12 + v[4] * 0.08);
    px[k + 2] = 255 * f[k >> 2];
    const c = Math.abs(C[0](x, y) * 0.5 + C[1](x, y) * 0.28 + C[2](x, y) * 0.15 + C[3](x, y) * 0.07 - 0.5);
    px[k + 3] = 255 * Math.min(1, c * 26);
  }
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true;
  U.uTex.value = t;
}

export const NOISE = /* glsl */`
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
`;

export const SKYUV = /* glsl */`
vec2 skyUv(vec3 d){return vec2(atan(d.z,d.x)*.15915494+.5,sqrt(clamp(d.y,0.,1.)));}
vec3 skyDir(vec2 uv){float y=uv.y*uv.y,a=(uv.x-.5)*6.2831853,r=sqrt(max(1.-y*y,0.));return vec3(cos(a)*r,y,sin(a)*r);}
`;

// Fragment-side toolkit. Needs varying vP, the point in the world.
export const LIGHT = /* glsl */`
precision highp float;precision highp int;precision highp sampler2DShadow;
uniform float uTime,uNight,uWet,uRain,uReflOn,uHour;
uniform vec3 uSun,uSunCol,uTop,uSide,uLow,uGlow;
uniform sampler2D uSky,uLM,uGround,uFlood,uRefl,uTex;
uniform highp sampler2DShadow uSh0,uSh1,uSh2;
uniform mat4 uShM0,uShM1,uShM2,uReflM;
uniform vec4 uLMc;uniform vec2 uFog,uSize,uLevel,uClip,uWind;
in vec3 vP;
layout(location=0) out highp vec4 outCol;
${NOISE}${SKYUV}
vec2 gridUv(sampler2D t,vec2 p){vec2 n=vec2(textureSize(t,0));return (((p/uSize)*.5+.5)*(n-1.)+.5)/n;}
float groundY(vec2 p){return texture(uGround,gridUv(uGround,p)).r;}
float waterY(vec2 p){return uLevel.x+uLevel.y*texture(uFlood,gridUv(uFlood,p)).r;}
void clipIt(){if(uClip.x>.5&&vP.y<uClip.y)discard;}
float pcf(sampler2DShadow m,vec3 c,float t){
 return .28*texture(m,c)+.18*(texture(m,c+vec3(t,t*.4,0))+texture(m,c+vec3(-t*.4,t,0))+texture(m,c+vec3(-t,-t*.4,0))+texture(m,c+vec3(t*.4,-t,0)));}
float shadow(vec3 p,vec3 n){
 if(uClip.x>.5)return 1.;
 float nl=clamp(dot(n,uSun),0.,1.);
 vec3 a=(uShM0*vec4(p+n*(.03+.12*(1.-nl)),1.)).xyz;   // offsets below are parts of the 5,000 m range: 4 cm, 25 cm, 2.5 m
 vec2 e=abs(a.xy-.5);
 if(max(e.x,e.y)<.49&&a.z<1.)return pcf(uSh0,a-vec3(0,0,.000008),.00075);
 vec3 b=(uShM1*vec4(p+n*(.25+.9*(1.-nl)),1.)).xyz;
 e=abs(b.xy-.5);
 if(max(e.x,e.y)<.49&&b.z<1.)return pcf(uSh1,b-vec3(0,0,.00005),.0007);
 vec3 c=(uShM2*vec4(p+n*(2.+3.*(1.-nl)),1.)).xyz;
 e=abs(c.xy-.5);float m=max(e.x,e.y);
 if(m<.495&&c.z<1.)return mix(pcf(uSh2,c-vec3(0,0,.0005),.0006),1.,smoothstep(.40,.495,m));
 return 1.;}
vec3 ambient(vec3 n){
 float u=n.y*.5+.5;
 vec3 c=mix(uLow,mix(uSide,uTop,smoothstep(.5,1.,u)),smoothstep(0.,.55,u));
 return c+uGlow*pow(clamp(dot(n,normalize(vec3(uSun.x,.18,uSun.z)))*.5+.5,0.,1.),3.);}
// Light from street lamps, signs and headlights: a map of the ground around the player.
vec3 lamps(vec3 p,vec3 n){
 if(uLMc.w<.01)return vec3(0);
 vec2 uv=(p.xz+n.xz*1.6-uLMc.xy)/uLMc.z+.5;
 vec2 e=abs(uv-.5);float edge=1.-smoothstep(.42,.5,max(e.x,e.y));
 if(edge<=0.)return vec3(0);
 float y=p.y-groundY(p.xz);
 vec3 l=texture(uLM,uv).rgb;float m=max(l.r,max(l.g,l.b));if(m>1.)l*=(1.+log(m))/m;
 return l*edge*uLMc.w*exp(-max(y-4.,0.)*.22)*(.56+.44*max(n.y,0.));}
vec3 skyRefl(vec3 r,float rough){
 vec3 c=textureLod(uSky,skyUv(vec3(r.x,max(r.y,.004),r.z)),rough*7.).rgb;
 return mix(c,uLow*1.6+c*.12,smoothstep(.02,-.18,r.y));}
vec3 haze(vec3 c,vec3 p,vec3 dir,float d){
 float f=1.-exp(-pow(d*uFog.x*(1.+uRain*1.6),1.35)*exp(-max(p.y,0.)*uFog.y));
 vec3 h=textureLod(uSky,skyUv(normalize(vec3(dir.x,max(dir.y,0.)+.015,dir.z))),4.).rgb;
 return mix(c,h,clamp(f,0.,1.));}
// Everything solid ends up here.
vec3 surface(vec3 alb,vec3 n,vec3 dir,float rough,float f0,float ao,vec3 emit){
 float sh=dot(n,uSun)>0.?shadow(vP,n):0.;
 float nl=max(dot(n,uSun),0.);
 vec3 c=alb*(uSunCol*nl*sh+ambient(n)*ao+lamps(vP,n)*ao);
 float fr=f0+(1.-f0)*pow(1.-max(dot(-dir,n),0.),5.)*(1.-rough)*(1.-rough);
 c=c*(1.-fr)+skyRefl(reflect(dir,n),rough)*fr*ao;
 vec3 h=normalize(uSun-dir);float g=mix(1400.,6.,sqrt(rough));
 c+=uSunCol*pow(max(dot(n,h),0.),g)*(g+8.)*.02*(f0+.02)*sh*step(0.,dot(n,uSun));
 return c+emit;}
// Mirror image of the city in flat water or on a wet street.
vec3 mirror(vec3 p,vec3 r,vec2 bend,float rough){
 vec3 s=skyRefl(r,rough);
 if(uReflOn<.5||uClip.x>.5)return s;
 vec4 q=uReflM*vec4(p,1.);vec2 uv=q.xy/q.w+bend;
 vec2 e=abs(uv-.5);
 vec4 m=textureLod(uRefl,clamp(uv,.002,.998),rough*3.);
 return mix(s,m.rgb,m.a*(1.-smoothstep(.44,.5,max(e.x,e.y))));}
`;

export const VERT_HEAD = /* glsl */`
precision highp float;precision highp int;
uniform float uTime,uNight,uRain;uniform vec2 uWind;
out vec3 vP;
`;

// Build a material and, with it, the depth-only twin the shadow pass uses.
export function material({ vertex, fragment, uniforms = {}, defines = {}, ...rest }) {
  const shared = { ...U, ...uniforms };
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: shared, defines,
    vertexShader: VERT_HEAD + vertex, fragmentShader: LIGHT + fragment, ...rest,
  });
  m.depthTwin = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: shared, defines: { ...defines, DEPTH: 1 },
    vertexShader: VERT_HEAD + vertex,
    fragmentShader: 'precision highp float;in vec3 vP;layout(location=0) out highp vec4 o;void main(){o=vec4(1.);}',
    side: THREE.DoubleSide, colorWrite: false,
  });
  return m;
}

// ---------------------------------------------------------------- the ground

export const groundMaterial = (opts = {}) => material({
  vertex: /* glsl */`
    in vec4 aMat;out vec3 vN;flat out float vM;out float vU;
    void main(){vP=position;vN=normal;vM=aMat.x;vU=aMat.y/255.;
     gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
  fragment: /* glsl */`
    in vec3 vN;flat in float vM;in float vU;
    void main(){
     clipIt();
     vec3 dir=vP-cameraPosition;float d=length(dir);dir/=d;
     vec3 n=normalize(vN);vec2 p=vP.xz;int m=int(vM+.5);
     float near=exp(-d*.012),mid=exp(-d*.003);
     vec4 t1=texture(uTex,p*.42),t2=texture(uTex,p.yx*.071+.37),t3=texture(uTex,p*.011+.11);
     float g1=t1.r*near+.5*(1.-near),g2=t2.g*.55+t3.g*.45,g3=vn(p*.045);g2=clamp((g2-.5)*1.7+.5,0.,1.);
     vec3 a;float rough=.92,f0=.03,grip=1.;
     if(n.y<.4){ // kerbs, bridge sides, pillars
       a=vec3(.46,.45,.43)*(.82+.25*vn(vec2(p.x+p.y,vP.y*2.)*1.7));grip=.2;
     }else if(m==1){ // asphalt
       a=mix(vec3(.060,.062,.068),vec3(.110,.108,.106),g2)*(.62+.76*g1);
       a*=mix(1.,.70,smoothstep(.60,.64,vn(p*.11+7.))*.55);                       // newer patches
       a*=mix(1.,.45+.55*texture(uTex,p*.045).a,near*.85);
       rough=.8;f0=.04;
     }else if(m==2){a=mix(vec3(.115,.115,.12),vec3(.19,.187,.18),g2)*(.7+.6*g1)*mix(1.,.55+.45*texture(uTex,p*.05+.3).a,near*.7);rough=.85;
     }else if(m==3){ // pavement slabs
       vec2 s=p/1.5;vec2 f=abs(fract(s)-.5),w=fwidth(s);
       float j=smoothstep(.485-w.x,.5,f.x)+smoothstep(.485-w.y,.5,f.y);
       a=vec3(.345,.332,.308)*(.62+.14*h21(floor(s))+.26*g2+.30*g1);a*=1.-.4*clamp(j,0.,1.)*near;
     }else if(m==4){ // beach
       float rip=sin((p.x*.9+p.y*.35+vn(p*.4)*5.)*3.2)*.5+.5;
       a=mix(vec3(.74,.64,.49),vec3(.88,.80,.65),g2)*(.80+.09*rip*near+.24*g1)*(1.-.22*(1.-smoothstep(.0,.5,t1.g))*near);
       float wetS=1.-smoothstep(.15,.75,vP.y-waterY(p));a=mix(a,a*vec3(.55,.52,.5),wetS);rough=mix(.95,.35,wetS);
     }else if(m==5){ // grass
       float bl=mix(.42,max(t1.b,texture(uTex,p.yx*.93+.2).b*.9),near*.9);
       a=mix(vec3(.085,.150,.035),vec3(.20,.265,.080),g2)*(.42+1.35*bl);a=mix(a,vec3(.34,.31,.17)*(.5+bl),smoothstep(.55,.9,g3*.6+g2*.4)*.55);
       rough=.97;grip=.35;
     }else if(m==6){ // pools
       float ca=pow(vn(p*1.6+uTime*.4)*vn(p*1.9-uTime*.33)*2.,2.);
       a=vec3(.05,.55,.62)*(.8+ca*.6);rough=.06;f0=.05;
       a+=vec3(.02,.5,.6)*uNight*.8;
     }else if(m==10){a=vec3(.72,.72,.70)*(.62+.45*vn(p*3.1));
     }else if(m==11){a=vec3(.80,.55,.10)*(.65+.42*vn(p*3.1));
     }else if(m==12){a=vec3(.42,.41,.39)*(.85+.25*g2);
     }else{ // the space between: gardens in the suburbs, paving downtown
       float bl=mix(.42,t1.b,near*.9);
       vec3 gr=mix(vec3(.095,.155,.045),vec3(.215,.262,.10),g2)*(.45+1.3*bl);gr=mix(gr,vec3(.36,.32,.22)*(.6+.6*g1),smoothstep(.5,.8,g3)*.6);
       vec2 s=p/2.4;vec2 f=abs(fract(s)-.5);
       vec3 pa=vec3(.295,.284,.262)*(.60+.30*g2+.12*h21(floor(s))+.28*g1)*(1.-.3*near*smoothstep(.47,.5,max(f.x,f.y)));
       a=mix(gr,pa,smoothstep(.35,.65,vU+.35*(vn(p*.09)-.5)));grip=mix(.4,1.,vU);
     }
     // rain: darker, shinier, with puddles where the ground dips
     vec3 em=vec3(0);
     float pud=smoothstep(.55,.70,t2.g*.45+t3.g*.35+vn(p*.4)*.2+uWet*.13)*uWet*grip*step(.4,n.y);
     float wet=max(uWet*.75*grip,pud);
     a*=mix(1.,.5,wet*step(.4,n.y));rough=mix(rough,.12,pud);rough=mix(rough,.45,wet*.7);f0=mix(f0,.035,wet);
     if(uRain>.05&&pud>.1&&d<45.){vec2 q=p*2.2;vec2 i=floor(q);vec2 o=h22(i);float t=fract(uTime*1.3+o.x);
       float r=length(fract(q)-.3-.4*o);n=normalize(n+vec3(1,0,1)*(1.-smoothstep(0.,.05,abs(r-t*.4)))*(1.-t)*.35*uRain);}
     vec3 c=surface(a,n,dir,rough,f0,1.,em);
     if(wet>.02&&n.y>.4){
       float fr=.03+.97*pow(1.-max(dot(-dir,n),0.),5.);
       vec2 b=vec2(vn(p*2.3+uTime*.2)-.5,vn(p*2.1+9.)-.5)*.012;
       vec3 r=mirror(vP,reflect(dir,n),b,mix(.55,.08,pud));
       c=mix(c,r,clamp(fr*mix(.35,1.,pud)*wet*1.4,0.,.9));}
     outCol=vec4(haze(c,vP,dir,d),1.);}`,
  ...opts,
});

// ---------------------------------------------------------------- buildings

export const buildingMaterial = () => material({
  side: THREE.DoubleSide,
  vertex: /* glsl */`
    in vec4 aCol,aInf;in vec2 aUv;out vec3 vN;out vec2 vUv2;flat out vec3 vC;flat out vec4 vI;
    void main(){vP=position;vN=normal;vUv2=aUv;vC=aCol.rgb;vI=vec4(aInf.xyz,aCol.a);
     gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
  fragment: /* glsl */`
    in vec3 vN;in vec2 vUv2;flat in vec3 vC;flat in vec4 vI;
    float bx(vec2 f,vec2 lo,vec2 hi,vec2 w){vec2 a=smoothstep(lo-w,lo+w,f)*(1.-smoothstep(hi-w,hi+w,f));return a.x*a.y;}
    vec3 pal(float t){return .5+.5*cos(6.2831853*(t+vec3(0.,.33,.67)));}
    void main(){
     clipIt();
     vec3 dir=vP-cameraPosition;float d=length(dir);dir/=d;
     vec3 n=normalize(gl_FrontFacing?vN:-vN);
     int ty=int(vI.x+.5);float seed=vI.y,floors=vI.z,flag=vI.w*255.;
     vec3 a=vC*vC;float rough=.88,f0=.035,ao=1.;vec3 em=vec3(0);
     vec2 du=ty>=32?vP.xz:vec2(dot(vP.xz,vec2(-n.z,n.x)),vP.y);
     float dirt=texture(uTex,du*vec2(.05,.016)+seed*.1).g*.6+texture(uTex,du*.3).r*.4;
     if(ty>=32){ // roofs
       vec2 p=vP.xz;float g=fbm(p*.6+seed);
       if(ty==33){ // tiles on a pitched roof
         float r=fract(vUv2.y*3.2),w=fwidth(vUv2.y*3.2);a*=mix(.72+.42*r,.93,smoothstep(.2,.8,w));a*=.8+.35*g;rough=.8;
       }else{a*=.78+.4*g;a*=1.-.3*smoothstep(.55,.75,vn(p*.17+seed*3.));}
     }else if(ty==40){ // plain: machinery, awnings, ledges
       a*=.85+.2*dirt;
     }else if(ty==41){ // neon tube
       float fl=step(.02,h11(floor(uTime*9.)+seed))*.85+.15;
       em=vC*vC*(.12+7.5*uNight*fl);a*=.4;
     }else if(n.y<.5){
       vec2 uv=vUv2,id=floor(uv),f=fract(uv),w=max(fwidth(uv),vec2(1e-4));
       float far=smoothstep(.28,.85,max(w.x,w.y));
       vec2 rn=h22(id+seed*7.31);float r3=h21(id.yx*1.7+seed*3.7);
       bool street=id.y<.5;float top=floors-1.-id.y;
       a*=.9+.18*dirt;
       vec3 glass=vec3(.018,.026,.032);float win=0.,mean=.3,shine=.09,litP=.32,room=1.;
       if(ty==3){ // condo tower: white floor slabs, glass balconies, doors behind
         float slab=1.-smoothstep(.09,.09+w.y*2.,f.y)+smoothstep(1.-w.y,1.,f.y)*.5;
         float party=1.-smoothstep(.035,.035+w.x*2.,abs(fract(uv.x*.5)-.5)*2.);party=0.;
         float rail=step(.09,f.y)*(1.-smoothstep(.36,.36+w.y,f.y));
         win=bx(f,vec2(.05,.12),vec2(.95,.9),w);mean=.7;
         float bal=step(.4,h11(floor(uv.x)+seed*5.));
         vec3 slabC=mix(vec3(.80,.79,.76),a,.35);
         a=mix(a,slabC,clamp(slab,0.,1.));
         glass=mix(glass,vec3(.05,.10,.11),rail*bal);shine=mix(.13,.07,rail*bal);
         ao*=mix(1.,.62,bal*win*smoothstep(1.,.55,f.y)*(1.-far));litP=.4;
       }else if(ty==4){ // office: glass skin
         win=bx(f,vec2(.03,.02),vec2(.97,.98),w);mean=.92;
         float sp=1.-smoothstep(.2,.2+w.y,f.y);
         vec3 tint=mix(vec3(.02,.05,.07),mix(vec3(.02,.06,.05),vec3(.05,.045,.03),step(.6,fract(seed*.37))),step(.4,fract(seed*.71)));
         glass=mix(tint,tint*.5+.01,sp);shine=.34;litP=.38;room=1.-sp;
       }else if(ty==1||ty==5){
         if(street){ // shopfronts
           float dr=step(.72,h11(id.x*1.3+seed));
           win=bx(f,vec2(.05,.10-dr*.1),vec2(.95,.70),w);mean=.55;shine=.09;litP=.78;
           float sg=smoothstep(.765,.775,f.y)*(1.-smoothstep(.955,.965,f.y));
           float sh=floor(uv.x*.5);vec3 sc=mix(vec3(.9),pal(h11(sh+seed*2.1)),.75);
           float tx=step(.42,h21(vec2(floor(uv.x*13.),sh+seed)))*bx(vec2(.5,f.y),vec2(0.,.81),vec2(1.,.92),w)*(1.-smoothstep(.15,.6,w.x*13.));
           float on=step(.35,h11(sh*2.3+seed));
           a=mix(a,mix(sc*.35,vec3(.95),tx),sg*on);em+=(sc*sc*.55+tx*1.5)*sg*on*uNight*1.3;
         }else if(ty==5){ // art deco
           win=bx(f,vec2(.16,.26),vec2(.84,.74),w);mean=.33;
           float band=step(.80,f.y)*step(f.y,.86)+step(.12,f.y)*step(f.y,.16);
           a=mix(a,vec3(.93,.92,.88),band*.85*(1.-far));litP=.42;
           float mu=1.-smoothstep(.0,.02+w.x,abs(f.x-.5));glass=mix(glass,vec3(.6),mu*.7*(1.-far));
         }else{win=bx(f,vec2(.2,.3),vec2(.8,.78),w);mean=.29;litP=.2;}
       }else if(ty==0){ // houses
         float has=step(.38,rn.x);win=bx(f,vec2(.26,.34),vec2(.74,.76),w)*has;mean=.13;litP=.5;
         float tr=bx(f,vec2(.21,.29),vec2(.79,.81),w)*has-win;a=mix(a,vec3(.86,.85,.82),clamp(tr,0.,1.)*(1.-far));
         if(street){float dr=step(.8,rn.y)*bx(f,vec2(.3,.0),vec2(.7,.72),w)*(1.-has);a=mix(a,pal(seed*.13)*.28+.05,dr);}
       }else if(ty==7){ // parking garage
         win=bx(f,vec2(-.1,.36),vec2(1.1,.94),w);mean=.58;glass=vec3(.012);shine=.0;litP=.85;room=0.;
         em+=vec3(1.,.86,.6)*win*uNight*.22*step(.3,f.y);
       }else if(ty==6&&flag<.5){ // sheds
         float c=abs(fract(uv.x*7.)-.5);a*=mix(.8+.4*c,1.,smoothstep(.1,.5,fwidth(uv.x*7.)));win=0.;mean=0.;rough=.6;
       }else if(ty==10){win=bx(f,vec2(.28,.14),vec2(.72,.88),w);mean=.33;litP=.4;
       }else{ // flats
         win=bx(f,vec2(.17,.27),vec2(.83,.82),w);mean=.36;litP=.42;
         float b=step(.55,h11(id.x*2.1+seed*3.));float sl=b*(1.-smoothstep(.07,.07+w.y,f.y));a=mix(a,vec3(.8),sl*(1.-far));
         glass=mix(glass,vec3(.10,.12,.12),b*step(f.y,.42)*win);ao*=mix(1.,.7,b*win*(1.-far));
       }
       if(flag>.5){ // painted walls, as in the mural district
         vec2 q=vec2(uv.x*(ty==6?7.:3.4),uv.y*3.6)*.16+seed;
         vec2 o=vec2(fbm(q*1.3),fbm(q*1.3+7.7));float z=fbm(q*1.1+o*2.6);
         vec3 A=pal(seed*.0137),Bc=pal(seed*.0137+.38),Cc=pal(seed*.0137+.62);
         float e1=smoothstep(.42,.43,z),e2=smoothstep(.56,.57,z),e3=smoothstep(.30,.31,abs(sin((z+o.x)*21.)));
         vec3 mu=mix(A,Bc,e1);mu=mix(mu,Cc,e2);mu=mix(mu,vec3(.95),(1.-e3)*step(.5,o.y)*.9);
         mu*=1.-.9*(1.-smoothstep(.0,.012,abs(z-.425)))-.6*(1.-smoothstep(0.,.01,abs(z-.565)));
         win*=.35*step(.7,rn.x)*step(uv.y,1.);a=mix(a,mu*mu*.9,(1.-win)*.95);mean*=.1;
       }
       win=mix(win,mean,far);
       // lit rooms: a different crowd every evening
       float hr=uHour,eve=smoothstep(17.,20.5,hr)*(1.-smoothstep(22.5,26.,hr))+(1.-smoothstep(0.,2.5,hr))*.45+.12;
       if(ty==4)eve=.45;
       if(ty==1||ty==5)eve=max(eve,.55);
       float chance=litP*clamp(eve*1.25,.1,1.),on=step(rn.y,chance);vec3 lk=vec3(rn.x,r3,0.);
       if(far>0.){ // windows too small to see gather into lights at least two pixels wide
         float lod=max(0.,log2(max(w.x,w.y)*2.4)),l0=floor(lod),lb=step(.5,fract(lod));l0+=lb;
         vec2 cell=floor(uv/exp2(l0))+seed*3.1+l0*17.;vec2 g=h22(cell);float dim=.30+.55*g.x;
         on=mix(on,step(g.y,chance*.8)*dim+chance*.06,far);lk.xy=mix(lk.xy,vec2(.5,h21(cell.yx*1.3+3.)),step(.5,far));
       }
       vec3 lc=mix(vec3(1.,.66,.34),mix(vec3(1.,.86,.66),vec3(.62,.82,1.),step(.82,lk.y)),step(.45,lk.y))*(.55+.9*lk.x);
       float inside=mix(1.,.55+.45*smoothstep(.15,.85,f.y),1.-far)*mix(1.,.55+.6*vn(vec2(uv.x*5.,id.y+seed)),1.-far);
       em+=lc*on*win*room*inside*uNight*1.55;
       // rooms you can look into, close up
       if(room>.5&&d<70.&&win>.4&&ty!=4){
         vec3 T=normalize(cross(vec3(0,1,0),n));vec3 rd=vec3(dot(dir,T)*.34,dir.y*.32,-dot(dir,n)*.3);
         vec3 ro=vec3(f,0.);vec3 t3=(step(vec3(0),rd)-ro)/(rd+1e-5);t3.z=.85/max(rd.z,1e-3);
         float t=min(min(t3.x,t3.y),t3.z);vec3 h=ro+rd*t;
         vec3 wall=mix(vec3(.55,.48,.40),pal(rn.x)*.5+.25,.35);
         if(t==t3.z){wall*=.75;wall=mix(wall,pal(h21(floor(h.xy*vec2(5.,3.))+id))*.5,step(.62,h21(floor(h.xy*vec2(5.,3.))+id*3.))*.7);}
         else if(t==t3.y)wall*=rd.y<0.?.45:1.25;
         float li=mix(.05+.22*(1.-uNight),1.05,on*uNight);
         float cur=step(.55,r3)*smoothstep(.0,.02,abs(f.x-.5)-.18*rn.x-.12);
         vec3 rc=mix(wall*li*mix(vec3(1),lc,on*uNight),vec3(.6,.57,.5)*(.12+li*.45),cur*.8);
         float k=(1.-smoothstep(45.,70.,d))*win;glass=mix(glass,rc,k);em*=1.-.75*k;
       }
       vec2 tilt=(h22(id*1.13+seed)-.5)*.022*(1.-far);
       n=normalize(n+cross(n,vec3(0,1,0))*tilt.x*win+vec3(0,tilt.y*win,0));
       a=mix(a,glass,win);rough=mix(rough,.05,win);f0=mix(f0,shine,win);
       float y=vUv2.y;ao*=mix(.62,1.,smoothstep(0.,1.1,y));
       // tall towers wear coloured light on their crowns
       if(floors>26.&&top<1.5&&(ty==3||ty==4)&&fract(seed*.61)<.55){float t=uTime*.03+seed*.11;
         em+=mix(vec3(1.,.12,.45),mix(vec3(.1,.75,1.),vec3(.7,.2,1.),step(.6,fract(seed*.43))),step(.34,fract(seed*.29)))*uNight*.85*(.75+.25*sin(t*6.));}
     }
     if(uWet>.01&&n.y>.6){a*=1.-.35*uWet;rough=mix(rough,.25,uWet*.7);}
     vec3 c=surface(a,n,dir,rough,f0,ao,em);
     outCol=vec4(haze(c,vP,dir,d),1.);}`,
});

// ---------------------------------------------------------------- objects

// Cars, lamps, boats, trees. Vertex colour carries the shade, and its fourth number says
// what the part is made of. Instances may add a paint colour and a state.
export const objectMaterial = ({ sway = false, instanced = true, ...opts } = {}) => material({
  defines: { ...(sway ? { SWAY: 1 } : {}), ...(instanced ? { INST: 1 } : {}) },
  vertex: /* glsl */`
    in vec4 aCol;
    #ifdef INST
    in vec4 aState;in vec3 aPaint;
    #else
    uniform vec4 uState;uniform vec3 uPaint;
    #endif
    out vec3 vN;out vec3 vC;flat out float vF;flat out vec4 vS;flat out vec3 vPaint;out vec3 vL;
    void main(){
     #ifdef INST
      mat4 M=modelMatrix*instanceMatrix;vS=aState;vPaint=aPaint;
     #else
      mat4 M=modelMatrix;vS=uState;vPaint=uPaint;
     #endif
     vL=position;vec4 w=M*vec4(position,1.);
     #ifdef SWAY
      float hh=max(position.y,0.);float ph=dot(M[3].xz,vec2(.13,.17));
      float g=sin(uTime*1.1+ph)+.5*sin(uTime*2.7+ph*2.3+position.x);
      float k=length(uWind)*.0011*hh*hh+.00012*hh*hh;
      w.xz+=(uWind*.13+vec2(g*.45,g*.3))*k*(1.+aCol.a*2.);
      w.y-=abs(g)*k*.12*aCol.a*8.;
     #endif
     vP=w.xyz;vN=normalize(mat3(M)*normal);vC=aCol.rgb;vF=floor(aCol.a*255.+.5);
     gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragment: /* glsl */`
    in vec3 vN;in vec3 vC;flat in float vF;flat in vec4 vS;flat in vec3 vPaint;in vec3 vL;
    void main(){
     clipIt();
     vec3 dir=vP-cameraPosition;float d=length(dir);dir/=d;
     vec3 n=normalize(gl_FrontFacing?vN:-vN);
     vec3 a=vC*vC,em=vec3(0);float rough=.75,f0=.035;int k=int(vF);
     if(k==1){ // car paint under lacquer
       a=vPaint*vPaint*mix(.9,1.05,vC.r);float gr=vS.w;a=mix(a,vec3(.12,.10,.08),gr*.7*vn(vL.zy*3.));
       rough=.16+gr*.5;f0=.06+.05*(1.-gr);
     }else if(k==2){a=vec3(.012,.015,.018);rough=.04;f0=.1;                        // glass
     }else if(k==3){rough=.28;f0=.45;a*=.6;                                         // metal
     }else if(k==4){a=vec3(.75);rough=.1;f0=.1;em=vec3(1.,.93,.8)*(vS.y*7.);         // headlamp
     }else if(k==5){a=vec3(.35,.01,.01);rough=.2;em=vec3(1.,.03,.02)*(vS.y*1.1+vS.x*6.); // tail lamp
     }else if(k==6){em=vPaint*vPaint*(.1+6.*uNight);                                // neon
     }else if(k==7){em=vPaint*vPaint*(9.*smoothstep(.25,.6,uNight));a=vec3(.8);     // street lamp
     }else if(k==8){float f=step(.5,fract(uTime*2.2));em=vec3(1.,.02,.03)*vS.z*f*14.;a=vec3(.3,.02,.02);
     }else if(k==9){float f=step(.5,fract(uTime*2.2+.5));em=vec3(.05,.15,1.)*vS.z*f*16.;a=vec3(.02,.04,.3);
     }else if(k==10){rough=.95;f0=.02;a*=1.2;                                        // leaves: light passes through
       em=a*vec3(1.1,1.25,.5)*uSunCol*(max(dot(-n,uSun),0.)*.38+pow(max(dot(dir,uSun),0.),4.)*.3)*shadow(vP,uSun);
     }else if(k==11){a=vPaint*vPaint*vC;                                            // dyed cloth, matte paint
     }else if(k==12){em=vC*vC*(.35+5.*uNight);                                      // lit sign
     }else if(k>=13&&k<=15){ // traffic light: red, amber, green
       vec3 L=k==13?vec3(1.,.03,.02):k==14?vec3(1.,.5,.03):vec3(.03,1.,.42);
       em=L*(abs(vS.x-float(k-13))<.5?mix(5.,9.,uNight):.05);a=L*.15;
     }
     if(uWet>.01&&n.y>.5&&k!=1&&k!=2){a*=1.-.3*uWet;rough=mix(rough,.35,uWet*.6);}
     vec3 c=surface(a,n,dir,rough,f0,1.,em);
     outCol=vec4(haze(c,vP,dir,d),1.);}`,
  uniforms: instanced ? {} : { uState: { value: new THREE.Vector4() }, uPaint: { value: new THREE.Vector3(1, 1, 1) } },
  side: sway ? THREE.DoubleSide : THREE.FrontSide,
  ...opts,
});
