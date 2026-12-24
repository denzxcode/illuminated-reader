// Procedural surfaces, baked once on the GPU at start-up.
import * as THREE from 'three';
import { rng } from './illuminate.js';

const NOISE = /* glsl */`
precision highp float; varying vec2 vUv; uniform vec2 px; uniform float seed; uniform sampler2D tool;
float h1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*ns(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.1; a*=.5; } return s; }
vec2 cell(vec2 p){ vec2 i=floor(p),f=fract(p); float a=9.,b=9.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),o=h2(i+g); float d=length(g+o-f); if(d<a){b=a;a=d;}else if(d<b)b=d; } return vec2(a,b); }
vec3 srgb(vec3 c){ return pow(c,vec3(2.2)); }
`;
// Heights are baked first, then this one small shader turns any of them into normals.
const NORMAL = /* glsl */`
precision highp float; varying vec2 vUv; uniform vec2 px; uniform float depth; uniform sampler2D tool;
void main(){ float e=texture2D(tool,vUv).r, dx=texture2D(tool,vUv+vec2(px.x,0.)).r-e, dy=texture2D(tool,vUv+vec2(0.,px.y)).r-e;
gl_FragColor=vec4(normalize(vec3(-dx*depth,-dy*depth,1.))*.5+.5,1.); }`;
const OUT = { colour: 'vec4(colour(vUv),1.)', orm: 'vec4(orm(vUv),1.)', height: 'vec4(height(vUv),0.,0.,1.)', sheet: 'vec4(pow(colour(vUv),vec3(1./2.2)),1.)' };

const SURF = {
  leather: /* glsl */`
    float grain(vec2 u){ vec2 p=u*vec2(62.,88.); p+=fbm(u*14.)*2.; vec2 c=cell(p); return smoothstep(0.,.42,c.y-c.x)*.55+fbm(u*vec2(210.,290.))*.35; }
    float height(vec2 u){ vec4 t=texture2D(tool,u); float cr=smoothstep(.47,.5,fbm(u*vec2(7.,10.)+3.))*(1.-smoothstep(.5,.53,fbm(u*vec2(7.,10.)+3.))); return grain(u)*(1.-t.g*.75)-t.r*1.5-cr*.35; }
    vec3 colour(vec2 u){ vec4 t=texture2D(tool,u); float w=fbm(u*vec2(5.,7.)+seed), g=grain(u); vec2 e=min(u,1.-u)*vec2(1.,1.4); float rub=1.-smoothstep(.0,.055,min(e.x,e.y)+.03*w);
      vec3 c=mix(srgb(vec3(.235,.095,.06)),srgb(vec3(.45,.215,.12)),w*w*1.5); c*=.55+.6*g; c=mix(c,srgb(vec3(.60,.38,.22)),rub*.65*fbm(u*60.)); c*=1.-t.r*.55;
      return mix(c,srgb(vec3(.90,.68,.30)),t.g*smoothstep(.22,.42,fbm(u*vec2(90.,120.)))); }
    vec3 orm(vec2 u){ vec4 t=texture2D(tool,u); float g=t.g*smoothstep(.22,.42,fbm(u*vec2(90.,120.))); return vec3(1.,mix(.62+.22*fbm(u*30.),.33,g),g); }`,
  oak: /* glsl */`
    float P=5.;
    vec3 plank(vec2 u){ float y=u.y*P, i=floor(y); return vec3(i,fract(y),h1(vec2(i,seed))); }
    float rings(vec2 u,vec3 k){ vec2 p=vec2(u.x*5.+k.z*40.,(k.y+k.x*3.7)*2.4); p.y+=(fbm(p*vec2(.55,.8)+k.z*9.)-.5)*2.6; return p.y; }
    float seam(vec3 k){ return smoothstep(0.,.018,min(k.y,1.-k.y)); }
    float pores(vec2 u,vec3 k){ return smoothstep(.55,.95,ns(vec2(u.x*95.+k.z*50.+ns(u*vec2(40.,900.))*1.5,u.y*1100.)))*ns(vec2(u.x*16.,u.y*150.))*.7; }
    float height(vec2 u){ vec3 k=plank(u); float r=rings(u,k); float s=sin(r*22.)*.5+.5; float scr=smoothstep(.735,.75,fbm(vec2(u.x*9.+u.y*30.,u.y*4.-u.x*20.))); return seam(k)*2.4+s*.12+fbm(u*vec2(26.,260.))*.5-pores(u,k)*.7-scr*.3; }
    vec3 colour(vec2 u){ vec3 k=plank(u); float r=rings(u,k), s=pow(sin(r*22.)*.5+.5,1.6), f=fbm(vec2(u.x*46.+k.z*30.,u.y*420.)); 
      vec3 c=mix(srgb(vec3(.15,.092,.058)),srgb(vec3(.37,.245,.155)),s*.45+f*.55); c*=.72+.5*k.z; c*=1.-.65*pores(u,k); c*=mix(.12,1.,seam(k)); c*=.62+.65*fbm(u*vec2(4.,7.)+2.);
      return c; }
    vec3 orm(vec2 u){ return vec3(1.,.42+.34*fbm(u*vec2(30.,120.))+.12*pores(u,plank(u)),0.); }`,
  parchment: /* glsl */`
    float vein(vec2 p){ float n=fbm(p); return 1.-smoothstep(0.,.03,abs(n-.5)); }
    float height(vec2 u){ return fbm(u*vec2(150.,210.)+seed)*.6+fbm(u*vec2(9.,13.)+seed)*2.2; }
    vec3 colour(vec2 u){ vec2 p=u*vec2(1.,1.39)+seed*3.1; float a=fbm(p*2.6),b=fbm(p*11.),c=fbm(p*vec2(260.,240.)); vec2 e=min(u,1.-u)*vec2(1.,1.39); float ed=min(e.x,e.y)+(.5-b)*.07;
      vec3 k=mix(srgb(vec3(.905,.835,.685)),srgb(vec3(.965,.92,.80)),smoothstep(.25,.7,a)); k*=.95+.07*c+.05*b; k=mix(k,srgb(vec3(.80,.67,.47)),smoothstep(.60,.80,fbm(p*1.7+9.))*.35);
      k=mix(k,srgb(vec3(.74,.58,.38)),vein(p*2.1+4.)*.07); k=mix(k,srgb(vec3(.62,.42,.22)),(1.-smoothstep(-.02,.085,ed))*.62); k=mix(k,srgb(vec3(.36,.20,.09)),(1.-smoothstep(-.03,.022,ed))*.6);
      float sp=smoothstep(.0,.05,cell(p*22.).x); k=mix(srgb(vec3(.66,.48,.29)),k,mix(1.,sp,step(.93,h1(floor(p*22.))))); return k; }
    vec3 orm(vec2 u){ return vec3(1.,.85,0.); }`,
  marble: /* glsl */`
    float height(vec2 u){ return fbm(u*200.)*.4; }
    vec3 colour(vec2 u){ vec2 p=u*vec2(3.2,4.4); p.x+=sin(p.y*7.)*.16; p+=vec2(fbm(p*1.6),fbm(p*1.6+5.))*1.5; float n=fbm(p*1.9); float b=fract(n*8.);
      vec3 c=b<.34?srgb(vec3(.44,.12,.085)):b<.52?srgb(vec3(.80,.66,.43)):b<.8?srgb(vec3(.13,.19,.27)):srgb(vec3(.64,.40,.16)); c=mix(c,srgb(vec3(.09,.05,.04)),1.-smoothstep(.0,.07,min(b,1.-b))); c=mix(c,vec3(.13,.05,.03),.32); return c*(.7+.3*fbm(u*90.)); }
    vec3 orm(vec2 u){ return vec3(1.,.55,0.); }`,
  brass: /* glsl */`
    float height(vec2 u){ vec4 t=texture2D(tool,u); return t.r*2.4+cell(u*16.).x*.35+fbm(u*50.)*.22; }
    vec3 colour(vec2 u){ vec4 t=texture2D(tool,u); float a=fbm(u*9.); vec3 c=mix(srgb(vec3(.80,.59,.27)),srgb(vec3(.93,.75,.42)),a); c=mix(c*vec3(.42,.36,.26),c,.35+.65*max(t.r,smoothstep(.3,.6,a))); return c; }
    vec3 orm(vec2 u){ vec4 t=texture2D(tool,u); return vec3(1.,.36+.34*fbm(u*24.)-.1*t.r,1.); }`,
};

export function makeBaker(renderer) {
  const scene = new THREE.Scene(), cam = new THREE.Camera(), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(geo); mesh.frustumCulled = false; scene.add(mesh);
  const black = new THREE.DataTexture(new Uint8Array(4), 1, 1); black.needsUpdate = true;
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const mats = {}, vertexShader = 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }';
  const material = key => mats[key] ??= (([name, out]) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { px: { value: new THREE.Vector2() }, seed: { value: 1 }, tool: { value: black }, depth: { value: 1 } }, vertexShader, fragmentShader: name === 'normal' ? NORMAL : NOISE + SURF[name] + `void main(){ gl_FragColor=${OUT[out]}; }` }))(key.split(':'));
  function run(key, w, h, { srgb = false, seed = 1, tool = black, depth = 1, wrap, float } = {}) {
    const rt = new THREE.WebGLRenderTarget(w, h, float ? { depthBuffer: false, type: THREE.HalfFloatType, format: THREE.RedFormat } : { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace });
    if (!float) rt.texture.anisotropy = aniso; if (wrap) rt.texture.wrapS = rt.texture.wrapT = wrap;
    const m = mesh.material = material(key), u = m.uniforms; u.px.value.set(1 / w, 1 / h); u.seed.value = seed; u.tool.value = tool; u.depth.value = depth;
    renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null); u.tool.value = black;
    return rt;
  }
  return {
    aniso,
    // Compiles every surface shader at once, which the driver can do in parallel.
    async prepare() {
      const all = new THREE.Scene(), rt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
      for (const k of ['normal', 'parchment:sheet', ...Object.keys(SURF).flatMap(n => n === 'parchment' ? [n + ':height'] : ['colour', 'orm', 'height'].map(o => n + ':' + o))]) { const m = new THREE.Mesh(geo, material(k)); m.frustumCulled = false; all.add(m); }
      renderer.setRenderTarget(rt); const done = renderer.compileAsync(all, cam); renderer.setRenderTarget(null); await done; rt.dispose();
    },
    normals(name, w, h, o = {}) {
      const tall = run(name + ':height', w, h, { ...o, float: true }), n = run('normal', w, h, { ...o, tool: tall.texture }).texture; tall.dispose(); return n;
    },
    surface(name, w, h, o = {}) {
      const k = o.detail || 1, orm = run(name + ':orm', w >> 1, h >> 1, o).texture;
      return { map: run(name + ':colour', w, h, { ...o, srgb: true }).texture, normalMap: this.normals(name, w * k | 0, h * k | 0, o), roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1 };
    },
    // Reads a parchment sheet back to a 2D canvas and tears its deckle edge.
    parchment(w, h, seed, spineRight) {
      const rt = run('parchment:sheet', w, h, { seed }), buf = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf); rt.dispose();
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), im = g.createImageData(w, h);
      for (let y = 0; y < h; y++) im.data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      g.putImageData(im, 0, 0);
      const R = rng(seed * 31 + 7), edge = n => { const p = []; const big = Array.from({ length: 14 }, () => R()), mid = Array.from({ length: 60 }, () => R()); const at = (a, t) => { const x = t * (a.length - 1), i = Math.floor(x), f = x - i; return a[i] + ((a[i + 1] ?? a[i]) - a[i]) * f * f * (3 - 2 * f); }; for (let i = 0; i <= n; i++) p.push(3 + at(big, i / n) * 13 + at(mid, i / n) * 7 + R() * 0.8); return p; };
      const top = edge(260), bot = edge(260), out = edge(360);
      g.globalCompositeOperation = 'destination-in'; g.beginPath();
      for (let i = 0; i <= 260; i++) g.lineTo(i / 260 * w, top[i]);
      if (!spineRight) for (let i = 0; i <= 360; i++) g.lineTo(w - out[i], i / 360 * h); else { g.lineTo(w, 0); g.lineTo(w, h); }
      for (let i = 260; i >= 0; i--) g.lineTo(i / 260 * w, h - bot[i]);
      if (spineRight) for (let i = 360; i >= 0; i--) g.lineTo(out[i], i / 360 * h); else { g.lineTo(0, h); g.lineTo(0, 0); }
      g.fill(); g.globalCompositeOperation = 'source-over'; return c;
    },
  };
}

export function canvasTexture(c, aniso, srgb = true) {
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t;
}
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); return [c, g]; };
const curl = (g, x, y, r, a0, d, turns = 7) => { g.beginPath(); for (let q = 0; q <= 60; q++) { const t = q / 60, a = a0 + d * t * turns, k = r * (1 - t * 0.86); g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k); } g.stroke(); };

// Tooling for the boards. Red presses in, green is gold leaf (and yellow does both).
export function toolCover(title) {
  const [c, g] = mk(1024, 1440), W = 1024, H = 1440, gold = '#c8ff00', blind = '#ff0000';
  g.lineJoin = 'round';
  const box = (o, w, s) => { g.strokeStyle = s; g.lineWidth = w; g.strokeRect(o, o, W - 2 * o, H - 2 * o); };
  box(66, 7, blind); box(84, 4, gold); box(152, 4, gold); box(170, 9, blind);
  g.lineWidth = 3.4; g.strokeStyle = gold; g.fillStyle = gold;
  const run = (x0, y0, x1, y1, n) => { for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; curl(g, x, y, 21, k * Math.PI, k % 2 ? 1 : -1, 6); g.beginPath(); const u = (k + 1) / n; g.arc(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, 5, 0, 7); g.fill(); } };
  run(150, 118, W - 150, 118, 14); run(150, H - 118, W - 150, H - 118, 14); run(118, 150, 118, H - 150, 22); run(W - 118, 150, W - 118, H - 150, 22);
  const cx = W / 2, cy = 860;
  const loz = (r, w, s) => { g.lineWidth = w; g.strokeStyle = s; g.beginPath(); for (let k = 0; k <= 80; k++) { const a = k / 80 * Math.PI * 2, q = r * (0.80 + 0.2 * Math.abs(Math.cos(a * 4))); g.lineTo(cx + Math.cos(a) * q * 0.86, cy + Math.sin(a) * q * 1.12); } g.stroke(); };
  loz(300, 11, blind); loz(282, 4, gold); loz(120, 4, gold);
  g.strokeStyle = gold; g.lineWidth = 4.4; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + Math.PI / 8; curl(g, cx + Math.cos(a) * 178 * 0.86, cy + Math.sin(a) * 178 * 1.12, 52, a, k % 2 ? 1 : -1, 8); }
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo(cx + Math.cos(a - 0.35) * 70, cy + Math.sin(a - 0.35) * 90, cx + Math.cos(a) * 92, cy + Math.sin(a) * 118); g.quadraticCurveTo(cx + Math.cos(a + 0.35) * 70, cy + Math.sin(a + 0.35) * 90, cx, cy); g.fill(); }
  g.textAlign = 'center'; let px = 112, lines; const f = () => { g.font = `600 ${px}px "Grenze Gotisch", Georgia, serif`; };
  do { px -= 6; f(); lines = []; let l = ''; for (const w of title.split(/\s+/)) { const n = l ? l + ' ' + w : w; if (l && g.measureText(n).width > 640) { lines.push(l); l = w; } else l = n; } lines.push(l); } while (px > 40 && (lines.length * px > 290 || lines.some(l => g.measureText(l).width > 640)));
  lines = lines.slice(0, 6); lines.forEach((l, i) => g.fillText(l, cx, 370 + (i - (lines.length - 1) / 2) * px * 1.02 + px * 0.3, 660));
  return c;
}
export function toolCorner() {
  const [c, g] = mk(512, 512); g.strokeStyle = '#f00'; g.fillStyle = '#f00'; g.filter = 'blur(1.6px)'; g.lineCap = 'round';
  g.lineWidth = 12; g.strokeRect(26, 26, 460, 460);
  for (const [x, y, r, a, d] of [[370, 370, 92, 0.8, 1], [210, 400, 62, 2.4, -1], [400, 210, 62, -0.8, 1], [100, 420, 34, 0, 1], [420, 100, 34, 1, -1], [290, 260, 48, 4, 1]]) { g.lineWidth = 13; curl(g, x, y, r, a, d, 7.5); g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); }
  return c;
}
export function pageEdges() {
  const [c, g] = mk(512, 512), R = rng(5); g.fillStyle = '#cdb588'; g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 1) { const v = R(); g.fillStyle = v < 0.36 ? `rgba(74,45,20,${0.25 + R() * 0.5})` : `rgba(245,226,184,${R() * 0.6})`; g.fillRect(0, y, 512, 1); }
  for (let k = 0; k < 420; k++) { const w = 30 + R() * 160; g.fillStyle = R() < 0.6 ? 'rgba(52,30,12,.45)' : 'rgba(255,240,205,.4)'; g.fillRect(R() * 512, R() * 512, w, 1 + R() * 1.4); }
  return c;
}
