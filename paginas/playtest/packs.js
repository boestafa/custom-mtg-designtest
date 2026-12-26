/* ================= BOOSTER PACKS =================
   Booster packs as 3D foil: a small WebGL2 renderer without a library, and below it the stage that the tabs Sealed and Draft share. The packs come from
   set/boosters/ (boosters.json): per design a print (img) and a foil map (d: red = hologram, green = its direction, blue = gold). Without them, without WebGL2
   or without animations everything still works: then a booster is a picture, or the plain leather one. */
const FOIL = (() => {
const LEN = 1.8, THICK = .085, TEAR = .118;          // length (width = 1), half the thickness, where it tears (v)
const MAX = 40;                                      // the most packs on a table
const NX = 30, NY = 54, HALF = Math.PI / 180;

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 a; // u, v, side (+1 front, -1 back)
uniform mat4 uVP, uM; uniform float uPart, uPeel, uGape;
out vec2 vUv; out vec3 vP, vL; out float vS;
float body(float v){ return smoothstep(.045,.2,v)*smoothstep(.955,.8,v); }
void main(){
  vec2 uv=a.xy; vec3 p;
  if(uPart>2.5){ p=vec3((uv.x-.5)*.88, a.z*.004, (uv.y-.5)*1.23); }
  else {
    float s=body(uv.y), x=2.*uv.x-1., h=${THICK}*pow(max(1.-pow(abs(x),2.8),0.),.62)*s;
    if(uPart>.5&&uPart<1.5) h=max(h, uGape*${(THICK * 1.25).toFixed(4)}*pow(max(1.-x*x,0.),.5)*smoothstep(.34,.1,uv.y));
    p=vec3((uv.x-.5)*(1.-.045*s), a.z*(h+.002), (uv.y-.5)*${LEN});
    p.y+=.006*sin(uv.x*9.)*(1.-s);
    if(uPart>1.5){ // the strip curls away
      float k=smoothstep(1.-uPeel*1.5,1.45-uPeel*1.5,1.-uv.x)*uPeel; p.y+=k*.35*(1.-uv.x+.2); p.z-=k*.2; }
  }
  vL=p; vUv=uv; vS=a.z; vec4 w=uM*vec4(p,1.); vP=w.xyz; gl_Position=uVP*w;
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vUv; in vec3 vP, vL; in float vS; out vec4 o;
uniform sampler2D uArt, uFoil, uCrump; uniform mat4 uM; uniform vec3 uEye; uniform vec2 uPtr;
uniform float uT, uPart, uSeed, uSweep, uGlint, uGape;
float body(float v){ return smoothstep(.045,.2,v)*smoothstep(.955,.8,v); }
float hh(vec2 q){ float x=2.*q.x-1.; return ${THICK}*pow(max(1.-pow(abs(x),2.8),.0),.62)*body(q.y); }
float strip(float x,float c,float w,float e){ return smoothstep(w+e,w,abs(x-c)); }
// what the foil reflects, a tavern: dark beams, rows of candles, a cool window and a slowly moving band of light
vec3 env(vec3 r){
  vec2 q=r.xz/(abs(r.y)+.32); float up=smoothstep(-.15,.35,r.y);
  vec3 c=mix(vec3(.05,.03,.02),vec3(.17,.115,.075),up);
  float f=.93+.07*sin(uT*2.3+sin(uT*3.7));
  c+=vec3(1.25,.80,.42)*strip(q.y+.18*q.x,-.62,.10,.16)*f*(.6+.4*smoothstep(1.6,.2,abs(q.x)));
  c+=vec3(.50,.66,.92)*strip(q.x-.35*q.y,.95,.13,.12)*.9;
  c+=vec3(1.1,.72,.40)*strip(q.x+.25*q.y,-1.15,.09,.2)*.75;
  c+=vec3(1.75,1.55,1.25)*strip(q.x+.45*q.y,uSweep,.07,.13);
  c+=vec3(1.0,.9,.75)*exp(-dot(q-uPtr,q-uPtr)*7.)*.85;
  return c*mix(.35,1.,up);
}
vec3 rain(float h){ return clamp(.5+.62*cos(6.2832*(h+vec3(0.,.33,.67))),0.,1.3); }
float tearLine(float x){ return ${TEAR}+.006*sin(x*41.)+.004*sin(x*97.+1.)+.003*sin(x*190.); }
void main(){
  vec2 uv=vUv; vec3 V=normalize(uEye-vP);
  if(uPart>2.5){ // a card
    vec3 N=normalize(mat3(uM)*vec3(0,vS,0)); vec2 e=(abs(uv-.5)-vec2(.5-.05,.5-.036))/vec2(.05,.036);
    if(e.x>0.&&e.y>0.&&length(e)>1.) discard;
    vec3 c=texture(uArt,uv).rgb; o=vec4(c*(.62+.5*max(dot(N,normalize(vec3(-.3,1.,.5))),0.))+env(reflect(-V,N))*.10,1.); return; }
  if(uPart>.5&&uPart<1.5&&uv.y<tearLine(uv.x)) discard;
  if(uPart>1.5&&uv.y>tearLine(uv.x)) discard;
  // zigzag edge
  float z=abs(fract(uv.x*30.)-.5)*.016, d=min(uv.y,1.-uv.y)-z*.55, aa=max(fwidth(d),1e-5), al=smoothstep(0.,aa*1.4,d); if(al<.02) discard;
  bool inside=(vS>0.)!=gl_FrontFacing; 
  float crimp=smoothstep(.0475,.0445,min(uv.y,1.-uv.y));
  float E=.008; vec2 gr=vec2(hh(uv+vec2(E,0))-hh(uv-vec2(E,0)),(hh(uv+vec2(0,E))-hh(uv-vec2(0,E)))/${LEN})/(2.*E);
  gr=clamp(gr,-1.1,1.1);
  vec2 cu=uSeed>.5?vec2(1.-uv.x,uv.y):uv; vec3 k=texture(uCrump,cu).rgb; vec2 kg=(k.rg-.5)*vec2(uSeed>.5?-1.:1.,1.)*2.7*(1.-crimp);
  vec4 fo=texture(uFoil,uv); float hol=fo.r, ph=fo.g, met=smoothstep(.35,.75,fo.b);
  
  float rib=cos(uv.x*188.5); float rw=1.-smoothstep(.25,.7,fwidth(uv.x*30.));
  vec2 g=gr*.95+kg+vec2(rib*.34*crimp*rw,0.);
  float side=vS*(inside?-1.:1.);
  vec3 N=normalize(mat3(uM)*vec3(-g.x,side,-g.y)); if(dot(N,V)<0.) N=normalize(N-1.02*dot(N,V)*V);
  vec3 R=reflect(-V,N), L=env(R); float nv=max(dot(N,V),0.), F=.28+.72*pow(1.-nv,4.);
  float df=max(dot(N,normalize(vec3(-.35,1.,.45))),0.)*.62+.42;
  if(inside){ o=vec4((vec3(.55,.56,.60)*.35*df+L*.45),1.); return; }
  vec3 c;
  if(vS<0.){ c=textureLod(uArt,vec2(1.-uv.x,.965),5.).rgb*df; c=c*.8+L*.35; }
  else {
    vec3 p=texture(uArt,uv).rgb;
    c=p*df*(1.+.12*(k.b-.5));
    c+=L*(p*.55+.085+F*.10)*(1.-met)*(.45+.55*max(hol,.35))*(1.-.6*dot(p,vec3(.33)));
    c=mix(c, p*(.30*df)+p*L*1.75+L*L*.10, met*.92);
    // hologram: every facet has a direction of its own
    vec3 T=normalize(mat3(uM)*vec3(1,0,0)), B=normalize(mat3(uM)*vec3(0,0,1)), H=normalize(V+normalize(vec3(-.25+uPtr.x*.5,1.,.15+uPtr.y*.5)));
    float an=ph*6.2832; vec2 ht=vec2(dot(H,T),dot(H,B))+g*.42; float s=dot(ht,vec2(cos(an),sin(an)));
    float lum=dot(L,vec3(.33)); float on=smoothstep(.15,.85,.5+.5*sin(s*17.+ph*31.+uT*.22));
    vec3 rb=rain(s*2.6+ph*.35+uv.y*.35+uT*.018);
    float pl=dot(p,vec3(.33)), q=hol*on*(1.-crimp)*(1.-smoothstep(.04,.16,fwidth(ph)));
    c=mix(c,c*(.5+.95*rb),q*.55*pl);
    c+=rb*q*(.10+.42*lum+.28*uGlint)*(.42+.75*pl)*(1.-.62*pl);
    c=mix(c, (p*.55+vec3(.42,.36,.26))*(df*.62+L*1.1), crimp);
    c*=1.-.45*crimp*(.5-.5*rib)*mix(.6,1.,rw); c*=1.-.35*smoothstep(.0035,.0,abs(min(uv.y,1.-uv.y)-.046));
  }
  float ed=min(uv.x,1.-uv.x); c*=.72+.28*smoothstep(0.,.045,ed);
  c=c/(1.+max(c-.72,0.)*.95);
  o=vec4(c*al,al);
}`;

// soft shadows and glow: a rounded rectangle within a square
const VS2 = `#version 300 es
layout(location=0) in vec3 a; uniform mat4 uVP,uM; uniform vec2 uS; out vec2 q;
void main(){ q=(a.xy-.5)*2.*uS; gl_Position=uVP*uM*vec4(q.x,0.,q.y,1.); }`;
const FS2 = `#version 300 es
precision highp float; in vec2 q; out vec4 o; uniform vec2 uH; uniform float uB; uniform vec4 uC; uniform float uGl;
void main(){ vec2 d=abs(q)-uH; float r=length(max(d,0.))+min(max(d.x,d.y),0.); float a=smoothstep(uB,-uB*.6,r);
  if(uGl>.5){ a=exp(-dot(q/uH,q/uH)*2.2); o=vec4(uC.rgb*a*uC.a,0.); } else o=vec4(uC.rgb,1.)*a*uC.a; }`;
const VS3 = `#version 300 es
layout(location=0) in vec4 a; uniform mat4 uVP; uniform float uPx; out float A; void main(){ gl_Position=uVP*vec4(a.xyz,1.); A=a.w; gl_PointSize=uPx*(.35+a.w)/gl_Position.w; }`;
const FS3 = `#version 300 es
precision highp float; in float A; out vec4 o; void main(){ vec2 p=gl_PointCoord*2.-1.; float d=exp(-dot(p,p)*5.)+.6*exp(-abs(p.x*p.y)*60.-dot(p,p)*3.); o=vec4(vec3(1.,.78,.42)*d*min(A*1.6,1.),0.); }`;

// matrices, columns first
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const persp = (f, asp, n, z) => { const t = 1 / Math.tan(f / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0]); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
const look = (e, t) => { const z = norm(sub(e, t)), x = norm(cross([0, 1, 0], z)), y = cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]); };
// T · Ry(yaw) · Rx(pitch) · Rz(roll) · S
const pose = (p, yaw, pit, rol, s) => { const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pit), sx = Math.sin(pit), cz = Math.cos(rol), sz = Math.sin(rol);
  return new Float32Array([(cy * cz + sy * sx * sz) * s, cx * sz * s, (-sy * cz + cy * sx * sz) * s, 0, (-cy * sz + sy * sx * cz) * s, cx * cz * s, (sy * sz + cy * sx * cz) * s, 0, sy * cx * s, -sx * s, cy * cx * s, 0, p[0], p[1], p[2], 1]); };
const at = (m, v) => [0, 1, 2].map(r => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ease = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const rnd = i => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

// designs: [{ img, d }], crump: url of the creases, back: url of the card back or '', onTap(i), onLost()
async function create(cv, opt) {
  const N = opt.designs.length, gl = cv.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return {p, u}; };
  const P = prog(VS, FS), Q = prog(VS2, FS2), S = prog(VS3, FS3);
  // the grid: front and back
  const vs = [], ix = []; for (const s of [-1, 1]) { const b = vs.length / 3; for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) { const t = i / NX * 2 - 1; vs.push(.5 + .5 * Math.sin(t * Math.PI / 2) * .6 + t * .2, j / NY, s); }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const q = b + j * (NX + 1) + i, r = q + NX + 1; s > 0 ? ix.push(q, r, q + 1, q + 1, r, r + 1) : ix.push(q, q + 1, r, q + 1, r + 1, r); } }
  const grid = gl.createVertexArray(); gl.bindVertexArray(grid);
  const buf = (t, d) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b; };
  buf(gl.ARRAY_BUFFER, new Float32Array(vs)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); buf(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix));
  const quad = gl.createVertexArray(); gl.bindVertexArray(quad); buf(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1])); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  const NS = 70, sp = new Float32Array(NS * 4), dust = gl.createVertexArray(); gl.bindVertexArray(dust); const sb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, sb); gl.bufferData(gl.ARRAY_BUFFER, sp.byteLength, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  const an = gl.getExtension('EXT_texture_filter_anisotropic');
  const tex = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4); ok(t); }; im.onerror = () => no(new Error('texture')); im.src = src; });
  const plain = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, plain); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([92, 52, 30, 255])); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const [crump, ...tt] = await Promise.all([opt.crump, ...opt.designs.flatMap(d => [d.img, d.d])].map(tex)); let back = plain, backUrl = '';
  // the packs: where they are and where they go
  const packs = Array.from({ length: MAX }, (_, i) => ({ i, d: i % N, p: [0, 5, 0], yaw: 0, pit: 0, rol: 0, s: .001, to: null, wait: 0, y0: 0 }));
  let name = 'table', heap = null, sel = 0, count = 5, hov = -1, feat = -1, featT = 0, t = 0, last = 0, W = 1, H = 1, dpr = 1, VP, eye = [0, 9, 5], cam = null, open = -1, opening = false, done = null, deal = null;
  let cards = 15, ptr = [0, .1], ptrTo = [0, .1];
  const EL = 60 * HALF, FACE = Math.PI / 2 - EL, FOV = 26 * HALF;
  // the layout: one or two rows, whichever makes the packs largest
  const rows = () => { let best = 1, top = 0; for (const r of [1, 2]) { const c = Math.ceil(count / r), s = Math.min(W / (c * 1.13 + .25), H / ((r * 1.95 + .3) * .87)); if (s > top * 1.02) { top = s; best = r; } } return best; };
  // a messy heap: spread over the table, each at its own angle, and on top of the packs it covers. The nth pack keeps about the same place when others join.
  const quadOf = q => { const c = Math.cos(q.yaw), s = Math.sin(q.yaw); return [[-.5, -.9], [.5, -.9], [.5, .9], [-.5, .9]].map(([x, z]) => [q.x + c * x + s * z, q.z - s * x + c * z]); };
  const covers = (a, b) => { for (const q of [a, b]) for (const [x, z] of [[Math.cos(q.yaw), -Math.sin(q.yaw)], [Math.sin(q.yaw), Math.cos(q.yaw)]]) { const [m, n] = [a, b].map(o => o.c.map(v => v[0] * x + v[1] * z)); if (Math.max(...m) < Math.min(...n) + .06 || Math.max(...n) < Math.min(...m) + .06) return false; } return true; };
  function pile() {
    const asp = W / H * .87, area = count * 1.8 * (.6 + .9 / Math.sqrt(count)), th = Math.max(2.3, Math.sqrt(area / asp)), tw = Math.max(1.9, area / th), l = [];
    for (let i = 0; i < count; i++) { // of a few spots the one farthest from the others, so that every pack stays visible
      let x = 0, z = 0, far = -1; for (let k = 0; k < 24; k++) { const a = (rnd(i * 24 + k) - .5) * (tw - 1.1), b = (rnd(i * 24 + k + 999) - .5) * (th - 1.8), d = Math.min(9, ...l.map(o => Math.hypot(o.x - a, (o.z - b) / 1.5))); if (d > far) { far = d; x = a; z = b; } }
      const q = { x, z, yaw: (rnd(i + 60) - .5) * (count < 3 ? .5 : 1.5), y: .09, top: true };
      q.c = quadOf(q); for (const o of l) if (covers(q, o)) { q.y = Math.max(q.y, o.y + .13); o.top = false; } l.push(q); }
    const v = l.flatMap(q => q.c), mid = k => (Math.max(...v.map(c => c[k])) + Math.min(...v.map(c => c[k]))) / 2, mx = mid(0), mz = mid(1);
    l.forEach(q => { q.x -= mx; q.z -= mz; }); heap = { l, box: [Math.max(...v.map(c => c[0])) - mx + .1, Math.max(...v.map(c => c[1])) - mz + .24] };
  }
  // Dealing: the heap lies where the page says (mid), and every pack goes to a spot on the page. px → the table, seen from where the camera will be
  const near = (bx, bz) => { const fh = Math.tan(FOV / 2), asp = W / H, dir = [0, Math.sin(EL), Math.cos(EL)]; let D = 4; for (let n = 0; n < 90; n++) { let ok = true; for (const z of [-bz, bz]) { const dz = D - z * dir[2], sy = Math.abs(z * dir[1]) / dz, sx = bx / dz; if (sx > fh * asp * .97 || sy > fh * .97) ok = false; } if (ok) break; D *= 1.035; } return D; };
  const ground = (x, y, D) => { const fh = Math.tan(FOV / 2), a = (x / W * 2 - 1) * fh * W / H, b = (1 - y / H * 2) * fh, dy = -Math.sin(EL) + b * Math.cos(EL), dz = -Math.cos(EL) - b * Math.sin(EL), k = -Math.sin(EL) * D / dy; return [a * k, Math.cos(EL) * D + dz * k]; };
  function planDeal() {
    const o = deal.spots() || deal.was; if (!o) return; deal.was = o; pile(); const D = deal.D = near(heap.box[0] * W / o.mid.w, heap.box[1] * H / o.mid.h), [mx, mz] = ground(o.mid.x, o.mid.y, D), unit = H / (2 * D * Math.tan(FOV / 2));
    for (const g of heap.l) { g.x += mx; g.z += mz; }
    if (!deal.order) {   // from the top of the heap down, one for every seat and then the next round
      const left = heap.l.map((_, i) => i).sort((a, b) => heap.l[b].y - heap.l[a].y || a - b); deal.order = [];
      for (let k = 0; k < deal.each; k++) for (let s = 0; s < deal.seats && left.length; s++) { const w = deal.want(s, k), j = w == null ? 0 : Math.max(0, left.findIndex(i => packs[i].d === w % N)), i = left.splice(j, 1)[0]; if (w != null) packs[i].d = w % N; deal.order.push({ i, s, k }); }
    }
    packs.forEach((q, i) => { const g = heap.l[i]; q.to = g ? { ...g, s: 1, show: true } : { x: q.p[0], y: q.p[1], z: q.p[2], yaw: q.yaw, s: .001, show: false }; });
    deal.order.forEach((d, j) => { const e = o.seats[d.s], s = e.w / unit, m = d.k - (deal.each - 1) / 2, [x, z] = ground(e.x + (deal.stack ? 0 : m * e.w * .5), e.y, D);
      d.to = { x, z, y: .09 * s + d.k * (deal.stack ? .075 : .06) * s, yaw: deal.stack ? (rnd(d.i + 7) - .5) * .16 : -m * .16, s: deal.gone ? .001 : s, show: !deal.gone }; if (j < deal.sent) packs[d.i].to = d.to; });
  }
  function stepDeal(dt) {
    const d = deal, n = d.order.length, at = j => d.wait + j * d.gap; d.t += dt;
    while (d.sent < n && d.t > at(d.sent)) { const o = d.order[d.sent++]; packs[o.i].to = o.to; packs[o.i].up = d.sent; }
    while (d.landed < n && d.t > at(d.landed) + .55) { const o = d.order[d.landed++]; d.land(o.s, o.k + 1); }
    if (d.stack && !d.gone && d.t > at(n - 1) + 1) { d.gone = true; d.land(-1); for (const o of d.order) { o.to.s = .001; o.to.show = false; } }
    if (d.t > at(n - 1) + (d.stack ? 2.5 : 1.35) && done) { const f = done; done = null; f(); }
  }
  function plan() {
    if (name === 'deal') return planDeal();
    if (heap && name === 'table') { pile(); packs.forEach((q, i) => { const g = heap.l[i]; q.to = g ? { ...g, s: 1, show: true } : { x: q.p[0], y: q.p[1], z: q.p[2], yaw: q.yaw, s: .001, show: false }; }); return; }
    const R = rows(), C = Math.ceil(count / R);
    packs.forEach((q, i) => {
      if (name === 'open') { q.to = { x: q.p[0], y: q.p[1], z: q.p[2], yaw: 0, s: i === sel ? .84 : .001, show: i === sel }; return; }
      const r = Math.min(R - 1, i / C | 0), n = r < R - 1 ? C : count - C * r, k = i - r * C - (n - 1) / 2;
      q.to = { x: k * 1.13, y: .09, z: (r - (R - 1) / 2) * 1.95 + k * k * (R > 1 ? .03 : .06), yaw: -k * .06, s: i < count ? 1 : .001, show: i < count };
    });
  }
  const box = () => { if (name === 'open') return [.56, .83]; if (heap) return heap.box; const R = rows(), C = Math.ceil(count / R); return [C * 1.13 / 2 + .12, R * .975 + .16]; };
  function camera(dt) { // as close as possible with everything in view
    const [bx, bz] = box(), fh = Math.tan(FOV / 2), asp = W / H; let D;
    if (name === 'deal') D = deal.D;
    else if (name === 'open') D = 2 + Math.max(bz / (fh), bx / (fh * asp));
    else D = near(bx, bz);
    cam = cam ? cam + (D - cam) * (1 - Math.exp(-dt * 4.2)) : D; eye = [0, Math.sin(EL) * cam, Math.cos(EL) * cam]; VP = mul(persp(FOV, asp, .2, 80), look(eye, [0, 0, 0]));
  }
  

  function step(dt, real) {
    t += dt; const k0 = 1 - Math.exp(-dt * 5.2), kp = 1 - Math.exp(-dt * 7);
    for (const i of [0, 1]) { ptr[i] += (ptrTo[i] - ptr[i]) * kp; }
    // now and then a pack calmly comes up to shine
    if (name === 'table') { featT += dt; if (featT > 6.4) { featT = 0; feat = (feat + 2) % count; if (heap) for (let n = 0; n < count && !heap.l[feat].top; n++) feat = (feat + 1) % count; } } else { feat = -1; featT = 3; }
    if (name === 'deal') stepDeal(real);
    if (opening) open += real;   // a slow device skips frames, but isn't kept waiting
    packs.forEach((q, i) => {
      if (q.wait > 0) { q.wait -= dt; return; }
      const g = q.to; let x = g.x, y = g.y, z = g.z, yaw = g.yaw, pit = 0, rol = 0, s = g.s; q.y0 = heap && name !== 'open' ? Math.max(0, g.y - .09) : 0;
      const on = g.show, far = Math.hypot(g.x - q.p[0], g.z - q.p[2]); q.gl = 0;
      if (on && name !== 'open') y += Math.min(far * .55, 1.1);
      if (on && name === 'table') {
        const f = i === feat ? ease(featT / 1.5) * ease((5.2 - featT) / 1.6) : 0, h = i === hov ? 1 : 0, up = Math.max(f, h);
        const calm = heap ? 0 : 1;   // in a heap they lie still
        y += calm * (.03 + .018 * Math.sin(t * .9 + i * 1.7)) + up * (heap ? .35 : .5); pit += calm * .02 * Math.sin(t * .62 + i * 2.1) + up * .3; rol += calm * .03 * Math.sin(t * .5 + i * 1.3) + f * .30 * Math.sin((featT - .6) * 1.5) + (h ? ptr[0] * .15 : 0); yaw *= 1 - up * .7; z += up * .1; q.gl = up; }
      if (on && name === 'open') { const n = [0, Math.sin(EL), Math.cos(EL)]; const L = 2.0, o = openPose(); x = 0; y = n[1] * L; z = n[2] * L; // facing the camera
        y -= o.d * Math.cos(EL); z += o.d * Math.sin(EL); pit = FACE + .05 * Math.sin(t * .7) + o.sh * .02; rol = .13 * Math.sin(t * .55) * (open < 0 ? 1 : .2) + o.sh * .03; yaw = o.sh * .012; s = .84; q.gl = .5; }
      const k = open >= 0 && name === 'open' ? 1 - Math.exp(-dt * 14) : k0;
      q.p[0] += (x - q.p[0]) * k; q.p[1] += (y - q.p[1]) * k; q.p[2] += (z - q.p[2]) * k; q.yaw += (yaw - q.yaw) * k; q.pit += (pit - q.pit) * k; q.rol += (rol - q.rol) * k; q.s += (s - q.s) * (on ? k : Math.min(1, k * 1.8));
    });
    if (open > OUT && done) { const f = done; done = null; f(); }
  }
  // opening: tension until 0.7 s, tearing until 1.7 s, then the foil sinks and the cards come out
  const openPose = () => open < 0 ? {d: 0, sh: 0} : {sh: open < .7 ? Math.sin(open * 46) * ease(open / .7) : 0, d: ease((open - 1.6) / 1.1) * 1.0 + ease((open - 2.6) / 1.0) * 1.7};

  const quadDraw = (m, size, half, blur, col, glow) => { gl.useProgram(Q.p); gl.bindVertexArray(quad); gl.uniformMatrix4fv(Q.u.uVP, false, VP); gl.uniformMatrix4fv(Q.u.uM, false, m); gl.uniform2f(Q.u.uS, ...size); gl.uniform2f(Q.u.uH, ...half); gl.uniform1f(Q.u.uB, blur); gl.uniform4f(Q.u.uC, ...col); gl.uniform1f(Q.u.uGl, glow ? 1 : 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
  function mesh(M, part, d, o = {}) {
    gl.useProgram(P.p); gl.bindVertexArray(grid); const u = P.u; gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniformMatrix4fv(u.uM, false, M); gl.uniform3f(u.uEye, ...eye); gl.uniform2f(u.uPtr, ptr[0], ptr[1]);
    gl.uniform1f(u.uT, t); gl.uniform1f(u.uPart, part); gl.uniform1f(u.uPeel, o.peel || 0); gl.uniform1f(u.uGape, o.gape || 0); gl.uniform1f(u.uSeed, o.seed || 0); gl.uniform1f(u.uGlint, o.gl || 0); gl.uniform1f(u.uSweep, o.sweep ?? 9);
    [part === 3 ? back : tt[d * 2], tt[d * 2 + 1], crump].forEach((x, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x); }); gl.uniform1i(u.uArt, 0); gl.uniform1i(u.uFoil, 1); gl.uniform1i(u.uCrump, 2);
    if (o.half) gl.drawElements(gl.TRIANGLES, ix.length / 2, gl.UNSIGNED_SHORT, ix.length); else gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0);   // half: the front only, lying down nobody sees the back
  }
  function draw() {
    gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const list = packs.filter(q => q.s > .02).sort((a, b) => a.p[1] - b.p[1]);
    for (const q of list) {
      const M = pose(q.p, q.yaw, q.pit, q.rol, q.s), isOpen = name === 'open' && q.i === sel && open >= 0;
      const hgt = Math.max(0, q.p[1] - q.y0 - .1);   // above what it lies on, so its shadow falls there
      gl.disable(gl.DEPTH_TEST);
      const sh = {y: q.y0 + .004, b: .07 + hgt * .38, a: .62 / (1 + hgt * .9), dx: .05 + hgt * .3, dz: .05 + hgt * .3};
      const cz = Math.cos(q.pit), sc = q.s; quadDraw(pose([q.p[0] + sh.dx, sh.y, q.p[2] + sh.dz], q.yaw, 0, 0, 1), [.5 * sc + sh.b * 1.1 + .05, .9 * sc * cz + sh.b * 1.1 + .05], [.46 * sc, .86 * sc * cz], sh.b, [.02, .01, .005, sh.a * (isOpen ? 1 - ease((open - 1.6)) : 1)]);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
      // every few seconds the band of light glides over the packs, from left to right
      const ph = ((t * .16 - q.p[0] * .035 - (name === 'open' ? .12 : 0)) % 1 + 1) % 1, sweep = -2.6 + ph * 7;
      const o = {seed: q.i % 2, gl: q.gl || 0, sweep};
      if (!isOpen) { mesh(M, 0, q.d, { ...o, half: heap && name !== 'open' }); continue; }
      const peel = ease((open - .7) / .8), away = clamp((open - 1.25) / 1.1), pose1 = openPose();
      // glow behind the tear
      const N = pose(q.p, q.yaw, q.pit, q.rol, q.s), up = ease((open - 1.0) / .7) * (1 - .72 * ease((open - 2.4) / 1.6));
      gl.disable(gl.DEPTH_TEST); quadDraw(mul(N, pose([0, -.02, -.66 - .25 * ease((open - 1.6) / 1.5)], 0, 0, 0, 1)), [1.9, 1.5], [.95, .62], 1, [1.0, .72, .34, up * .85], true); gl.enable(gl.DEPTH_TEST);
      // kaarten: eerst als stapel omhoog, dan in een waaier
      const rise = ease((open - 1.55) / 1.2), fan = ease((open - 3.0) / 1.3), center = pose([0, Math.sin(EL) * 2.0, Math.cos(EL) * 2.0], 0, FACE, 0, .84);
      const n = cards, fit = Math.min(1, Math.tan(FOV / 2) * W / H * (cam - 2) * .9 / 1.06); const inPack = mul(M, pose([0, 0, -.05], 0, 0, 0, 1));
      const base = rise <= 0 ? inPack : center; const zoff = -.05;
      for (let c = 0; c < n; c++) { const f = (c - (n - 1) / 2) / ((n - 1) / 2), a = -f * .62 * fan, R = 2.3, sF = (1 - .42 * fan) * (1 + (fit - 1) * fan); const m = pose([Math.sin(-a) * R * fan * sF, (c - n / 2) * .0045 + fan * c * .004, (zoff + (R - Math.cos(a) * R) * fan * sF - .02 * fan)], a, 0, 0, sF); mesh(mul(base, m), 3, q.d); }
      mesh(M, 1, q.d, {...o, gape: ease((open - 1.0) / .6)});
      if (away < 1) mesh(mul(M, pose([away * away * 1.9, .1 * peel + away * .5, -.12 * peel - away * 1.1 + away * away * 1.4], -away * 2.2, away * 1.5, away * 2.6, 1)), 2, q.d, {...o, peel});
      // sparks
      if (open > .9 && open < 4) { const T = open - .9; for (let i = 0; i < NS; i++) { const a = (rnd(i) - .5) * 2.6, v = .5 + rnd(i + 99) * 1.5, life = clamp(1 - T / (.8 + rnd(i + 50) * 2)); const w = at(center, [(rnd(i + 7) - .5) * .8 + Math.sin(a) * v * T * .9, .1 + rnd(i + 3) * .4, -.72 - Math.cos(a) * v * T * .75 + T * T * .28]); sp.set([...w, life * (T > .02 ? 1 : 0)], i * 4); }
        gl.useProgram(S.p); gl.bindVertexArray(dust); gl.bindBuffer(gl.ARRAY_BUFFER, sb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, sp); gl.uniformMatrix4fv(S.u.uVP, false, VP); gl.uniform1f(S.u.uPx, cv.height * .16); gl.depthMask(false); gl.drawArrays(gl.POINTS, 0, NS); gl.depthMask(true); }
    }
  }
  const px = v => { const m = VP, w = m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15]; return [(.5 + .5 * (m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12]) / w) * W, (.5 - .5 * (m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13]) / w) * H]; };
  function pick(x, y) { // the topmost pack that surrounds the point
    let best = -1, by = -9; for (const q of packs) if (q.s > .1 && q.p[1] > by) { const M = pose(q.p, q.yaw, q.pit, q.rol, q.s), c = [[-.5, -.9], [.5, -.9], [.5, .9], [-.5, .9]].map(([a, b]) => px(at(M, [a, 0, b]))); let s = 0; for (let i = 0; i < 4; i++) { const [ax, ay] = c[i], [bx, bb] = c[(i + 1) % 4]; s += Math.sign((bx - ax) * (y - ay) - (bb - ay) * (x - ax)); } if (Math.abs(s) === 4) best = q.i, by = q.p[1]; } return best; }

  const OUT = 2.75;   // seconds until the cards are out
  let quality = 2, slow = 0, lag = 0, seen = true, run = 0;
  function size() { const r = cv.getBoundingClientRect(); W = Math.max(1, r.width); H = Math.max(1, r.height); dpr = Math.min(devicePixelRatio || 1, quality); const w = Math.round(W * dpr), h = Math.round(H * dpr); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } plan(); }
  function frame(now) { run = 0; const raw = last ? (now - last) / 1000 : .016, dt = Math.min(.05, raw); last = now;
    // a slow device gets fewer pixels instead of a stutter
    if (raw < .3) { slow = slow * .95 + raw * .05; if (slow > .03 && quality > 1 && t > 2) { quality = Math.max(1, quality - .5); slow = .016; size(); } }
    // and one that can't draw them at all (no graphics card, say) gets the pictures
    lag = raw > .1 ? lag + Math.min(raw, .35) : 0; if (lag > 1.6) { lag = 0; if (opt.onSlow) opt.onSlow(); if (!seen) return; }
    step(dt, Math.min(.25, raw)); camera(dt); draw(); api.frames++; go(); }
  const go = () => { if (!run && seen && !document.hidden) run = requestAnimationFrame(frame); };
  new ResizeObserver(size).observe(cv);
  new IntersectionObserver(e => { seen = !api.off && e[e.length - 1].isIntersecting; last = 0; go(); }).observe(cv);   // out of sight, or no longer on the page: stand still
  document.addEventListener('visibilitychange', () => { last = 0; go(); });
  cv.addEventListener('webglcontextlost', () => { seen = false; opt.onLost(); });
  const rel = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointermove', e => { const [x, y] = rel(e); ptrTo = [(x / W - .5) * 1.8, (y / H - .5) * 1.6]; if (e.pointerType === 'mouse') { hov = name === 'table' ? pick(x, y) : -1; cv.style.cursor = api.tap && (hov >= 0 || name !== 'table') ? 'pointer' : ''; } });
  cv.addEventListener('pointerleave', () => { hov = -1; });
  cv.addEventListener('click', e => { if (api.tap) { const i = name === 'table' ? pick(...rel(e)) : name === 'deal' ? 0 : sel; if (i >= 0) api.tap(i); } });
  const api = {
    tap: null, frames: 0,
    // the packs with these designs come flying onto the table, in rows or as a messy heap; the ones that already lie there just stay
    table(designs, messy) { designs = designs.slice(0, messy ? MAX : 6).map(d => d % N); const was = name === 'table' && !!heap === !!messy ? packs.slice(0, count).map(q => q.d) : [], stay = messy ? was.length : was.join() === designs.join() ? count : 0;
      done = null; open = -1; opening = false; name = 'table'; heap = messy ? {} : null; const n = count = designs.length; if (stay === n) { size(); return go(); }
      hov = feat = -1; featT = 2; packs.forEach((q, i) => { if (i < stay) return; q.wait = 0; if (i >= n) { if (!stay) q.s = .001; return; } q.d = designs[i];
        const k = n < 7 ? i - (n - 1) / 2 : (rnd(i) - .5) * 5; q.p = [k * .5, 4.5, 3]; q.yaw = k * -.4; q.pit = q.rol = 0; q.s = .9; q.wait = (i - stay) * Math.min(.09, 1.3 / (n - stay)); }); if (!stay) cam = null; size(); go(); },
    // The heap is dealt. o: seats, each (packs per seat), want(seat, n) = its design or null, spots() = { mid: { x, y, w, h }, seats: [{ x, y, w }] } in pixels, land(seat, n), after(), stack: all on one pile, which then
    // makes way for what the page shows there (land(-1))
    deal(designs, o) { designs = designs.slice(0, MAX); const lay = name === 'table' && heap && count === designs.length && packs[count - 1].s > .5; if (!lay) this.table(designs, true);
      deal = { ...o, t: 0, sent: 0, landed: 0, gone: false, order: null, wait: lay ? .7 : 1.9, gap: Math.min(.24, 2.3 / designs.length) }; name = 'deal'; hov = feat = -1; open = -1; opening = false; done = o.after; cam = null; size(); go(); },
    // one pack comes up (from where it lies, if it lies on the table), tears open, and after() is called once the cards are out
    open(i, design, n, after) { const from = name === 'table' && packs[i] && packs[i].d === design % N && packs[i].s > .5; name = 'open'; sel = from ? i : 0; cards = Math.max(1, Math.min(20, n)); const q = packs[sel]; if (!from) { q.d = design % N; q.p = [0, 1, 2.6]; q.yaw = 0; q.s = .3; } q.wait = 0; packs.forEach(o => { if (o !== q) o.s = .001; }); open = -.35; opening = true; done = after; if (!from) cam = null; size(); go(); },
    back(url) { if (url === backUrl) return; backUrl = url; back = plain; if (url) tex(url).then(x => { if (backUrl === url) back = x; }).catch(() => {}); },
    stop() { api.off = true; seen = false; },
    get mode() { return name; }
  };
  size(); return api;
}
return { create };
})();

// ---- the stage: one canvas for the whole page, because a browser allows only a few of them. It moves along to where it is needed.
const PK = { api: null, wait: null, cv: null, key: '', after: null, dead: false };
const packArt = () => SET.packs || [], packOf = n => (packArt().length ? n % packArt().length : 0), packsMove = () => !PK.dead && packArt().length > 0 && fxOn();
const packPic = (d, cls = '') => h('span', { class: 'ppic ' + cls, style: `background-image:url("${packArt()[d].img}")` });
// An element with the packs in it, or null if they can't move here. run(api) says what they do; with the same key they just go on with what they were doing.
function foilStage(key, label, run, tap, after) {
  if (!packsMove()) return null;
  if (!PK.cv) { PK.cv = h('canvas', { class: 'foil' }); const lost = () => { PK.dead = true; PK.cv.remove(); if (PK.after) PK.after(); else renderView(); };
    PK.wait = FOIL.create(PK.cv, { designs: packArt(), crump: (/url\(["']?(.*?)["']?\)/.exec(getComputedStyle(document.documentElement).getPropertyValue('--kreuk')) || [])[1], onLost: lost, onSlow: () => { PK.api.stop(); lost(); } }).then(a => { if (a) PK.api = a; else lost(); }).catch(lost); }
  const fresh = PK.key !== key; PK.key = key; PK.after = after || null; const el = h('div', { class: 'foils', role: 'img', 'aria-label': label }, PK.cv);
  PK.wait.then(() => { if (PK.api && PK.key === key) { PK.api.tap = tap || null; PK.api.back((rugOf(myLook()) || {}).img || ''); if (fresh) run(PK.api); } });
  return el;
}
// One booster tears open; then() draws what comes after it. Tapping it skips the rest.
function foilOpen(key, i, design, cards, then) { const end = () => { if (PK.key !== key) return; PK.key = ''; const f = PK.after; PK.after = null; if (f) f(); }; return foilStage(key, 'A booster is being opened', a => a.open(i, design, cards, end), end, then); }
// The boosters on the table of a draft that hasn't started: as many as will be played with, in a messy heap
function packHeap(n) { return h('div', { class: 'ppics heap' }, Array.from({ length: n }, (_, i) => { const e = packPic(packOf(i)); e.style.transform = `rotate(${((i * 37) % 41) - 20}deg)`; return e; })); }   // the same heap as a still picture
function foilTable(n) {
  if (!packArt().length) return null; const l = Array.from({ length: n }, (_, i) => packOf(i));
  return foilStage('heap' + n, `${many(n, 'booster pack')} on the table`, a => a.table(l, true), null, () => renderDraft()) || packHeap(n);
}
// The heap is dealt over the seats of a draft that starts. o as for api.deal, without after; then() draws what comes after it. Tapping it skips the rest.
function foilDeal(key, n, label, o, then) { const end = () => { if (PK.key !== key) return; PK.key = ''; const f = PK.after; PK.after = null; if (f) f(); }; return foilStage(key, label, a => a.deal(Array.from({ length: n }, (_, i) => packOf(i)), { ...o, after: end }), end, then); }
