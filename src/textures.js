// Every surface in the room, in greys only, made on the GPU at start-up. Each
// comes in a white and a black version.
import * as THREE from 'three';
import { rng, printArt } from './art.js';

const NOISE = /* glsl */`
precision highp float; varying vec2 vUv; uniform vec2 px; uniform float seed, dark; uniform vec2 cells; uniform sampler2D tool;
float h1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*ns(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.1; a*=.5; } return s; }
// The same noise, but seamless over a unit tile.
float tn(vec2 p,float n){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 a=mod(i,n),b=mod(i+1.,n); return mix(mix(h1(a),h1(vec2(b.x,a.y)),f.x),mix(h1(vec2(a.x,b.y)),h1(b),f.x),f.y); }
vec3 srgb(vec3 c){ return pow(c,vec3(2.2)); }
`;
const NORMAL = /* glsl */`
precision highp float; varying vec2 vUv; uniform vec2 px; uniform float depth; uniform sampler2D tool;
void main(){ float e=texture2D(tool,vUv).r, dx=texture2D(tool,vUv+vec2(px.x,0.)).r-e, dy=texture2D(tool,vUv+vec2(0.,px.y)).r-e;
gl_FragColor=vec4(normalize(vec3(-dx*depth,-dy*depth,1.))*.5+.5,1.); }`;
const OUT = { colour: 'vec4(colour(vUv),1.)', orm: 'vec4(orm(vUv),1.)', height: 'vec4(height(vUv),0.,0.,1.)', sheet: 'vec4(pow(colour(vUv),vec3(1./2.2)),1.)' };

const SURF = {
  // Uncoated book paper: a felt tooth in the relief, a trace of fibre in the tone.
  paper: /* glsl */`
    float height(vec2 u){ float a=tn(u*96.,96.)*.5+tn(u*192.+3.,192.)*.34+tn(u*384.+9.,384.)*.2; float fibre=tn(vec2(u.x*64.+tn(u*32.,32.)*3.,u.y*256.),256.); return a+smoothstep(.62,.95,fibre)*.22+tn(u*24.,24.)*.5; }
    vec3 colour(vec2 u){ vec2 p=u*vec2(1.,1.39)+seed*3.1; float a=fbm(p*2.4),c=fbm(p*vec2(260.,250.)),f=smoothstep(.70,.86,ns(vec2(p.x*90.+ns(p*60.)*6.,p.y*420.)))*step(.6,ns(p*30.));
      vec3 w=srgb(vec3(.932,.926,.910)-.018*a-.022*(c-.5)-.03*f), k=srgb(vec3(.080,.080,.081)+.012*a+.026*(c-.5)+.022*f); return mix(w,k,dark); }
    vec3 orm(vec2 u){ return vec3(1.,.95,0.); }`,
  // Bookcloth: a plain weave, with pressed lines (red) and foil (green).
  cloth: /* glsl */`
    vec2 weave(vec2 u){ vec2 n=cells, p=u*n+vec2(fbm(u*vec2(5.,90.))*.7,fbm(u*vec2(90.,5.))*.7); vec2 i=floor(p),f=fract(p)-.5; float o=mod(i.x+i.y,2.); float a=(1.-4.*f.x*f.x)*mix(.62,1.,o)*(1.-.35*4.*f.y*f.y*(1.-o)), b=(1.-4.*f.y*f.y)*mix(1.,.62,o)*(1.-.35*4.*f.x*f.x*o); return vec2(max(a,b),mix(h1(vec2(i.x,3.)),h1(vec2(i.y,7.)),o)); }
    float height(vec2 u){ vec4 t=texture2D(tool,u); return weave(u).x*(1.-.85*max(t.r,t.g))*.62-t.r*1.5-t.g*.8+fbm(u*8.)*.25; }
    vec3 colour(vec2 u){ vec4 t=texture2D(tool,u); vec2 w=weave(u); vec2 e=min(u,1.-u)*vec2(1.,1.4); float rub=1.-smoothstep(0.,.016,min(e.x,e.y)+.012*(fbm(u*40.)-.5)); float v=(.80+.20*w.x)*(.94+.12*w.y)*(.95+.1*fbm(u*3.+seed));
      vec3 c=mix(srgb(vec3(.875,.868,.85))*v*(1.-.10*rub),srgb(vec3(.118,.118,.119))*v*(1.+1.3*rub),dark); c*=1.-t.r*mix(.24,.45,dark);
      return mix(c,mix(srgb(vec3(.13,.13,.135)),srgb(vec3(.80,.80,.79)),dark),t.g*smoothstep(.16,.30,fbm(u*vec2(140.,190.)))); }
    vec3 orm(vec2 u){ vec4 t=texture2D(tool,u); return vec3(1.,mix(.9,mix(.42,.34,dark),t.g),t.g*dark*.85); }`,
  // Painted boards: white over oak, or black stain with the grain still open.
  boards: /* glsl */`
    vec3 plank(vec2 u){ float y=u.y*4.+.012*(fbm(vec2(u.x*7.,floor(u.y*4.+.5)*3.1))-.5), i=floor(y); return vec3(i,fract(y),h1(vec2(i,seed))); }
    float rings(vec2 u,vec3 k){ vec2 p=vec2(u.x*3.+k.z*40.,(k.y+k.x*3.7)*2.); p.y+=(fbm(p*vec2(.4,.75)+k.z*9.)-.5)*2.3; return p.y; }
    float seam(vec3 k){ return smoothstep(0.,.012,min(k.y,1.-k.y)); }
    float pores(vec2 u,vec3 k){ return smoothstep(.58,.95,ns(vec2(u.x*64.+k.z*50.+ns(u*vec2(40.,900.))*1.5,u.y*1150.)))*(.3+.7*ns(vec2(u.x*12.,u.y*120.))); }
    float late(vec2 u,vec3 k){ float s=fract(rings(u,k)*6.); return smoothstep(0.,.8,s)*(1.-smoothstep(.86,1.,s)); }
    float height(vec2 u){ vec3 k=plank(u); return seam(k)*2.2+late(u,k)*.22+fbm(u*vec2(28.,300.))*.42-pores(u,k)*mix(.38,.7,dark); }
    vec3 colour(vec2 u){ vec3 k=plank(u); float l=late(u,k),q=pores(u,k),f=fbm(vec2(u.x*mix(64.,30.,dark)+k.z*30.,u.y*400.)),m=fbm(u*vec2(3.,5.)+2.);
      float w=.655+.05*k.z+.028*f-.034*l-.05*q+.05*m, b=.112+.022*k.z+.035*f+.03*l-.05*q+.02*m; float g=mix(w,b,dark); vec3 c=srgb(vec3(g)*mix(vec3(1.,.992,.975),vec3(1.),dark)); return c*mix(.3,1.,seam(k)); }
    vec3 orm(vec2 u){ vec3 k=plank(u); return vec3(1.,mix(.72,.50,dark)+.18*fbm(u*vec2(26.,110.))+.12*pores(u,k),0.); }`,
};

export function makeBaker(renderer) {
  const sc = new THREE.Scene(), cam = new THREE.Camera(), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(geo); mesh.frustumCulled = false; sc.add(mesh);
  const black = new THREE.DataTexture(new Uint8Array(4), 1, 1); black.needsUpdate = true;
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const mats = {}, vertexShader = 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }';
  const material = key => mats[key] ??= (([name, out]) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { px: { value: new THREE.Vector2() }, seed: { value: 1 }, dark: { value: 0 }, cells: { value: new THREE.Vector2(150, 208) }, tool: { value: black }, depth: { value: 1 } }, vertexShader, fragmentShader: name === 'normal' ? NORMAL : NOISE + SURF[name] + `void main(){ gl_FragColor=${OUT[out]}; }` }))(key.split(':'));
  function run(key, w, h, { srgb = false, seed = 1, dark = 0, tool = black, depth = 1, wrap, float, cells = [150, 208] } = {}) {
    const rt = new THREE.WebGLRenderTarget(w, h, float ? { depthBuffer: false, type: THREE.HalfFloatType, format: THREE.RedFormat, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping } : { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace });
    if (!float) rt.texture.anisotropy = aniso; if (wrap) rt.texture.wrapS = rt.texture.wrapT = wrap;
    const m = mesh.material = material(key), u = m.uniforms; u.px.value.set(1 / w, 1 / h); u.seed.value = seed; u.dark.value = +dark; u.cells.value.set(...cells); u.tool.value = tool; u.depth.value = depth;
    renderer.setRenderTarget(rt); renderer.render(sc, cam); renderer.setRenderTarget(null); u.tool.value = black;
    return rt;
  }
  return {
    aniso,
    // Compiles every surface shader at once, which the driver can do in parallel.
    async prepare() {
      const all = new THREE.Scene(), rt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
      for (const k of ['normal', 'paper:sheet', 'paper:height', ...['cloth', 'boards'].flatMap(n => ['colour', 'orm', 'height'].map(o => n + ':' + o))]) { const m = new THREE.Mesh(geo, material(k)); m.frustumCulled = false; all.add(m); }
      renderer.setRenderTarget(rt); const done = renderer.compileAsync(all, cam); renderer.setRenderTarget(null); await done; rt.dispose();
    },
    normals(name, w, h, o = {}) { const tall = run(name + ':height', w, h, { ...o, float: true }), n = run('normal', w, h, { ...o, tool: tall.texture }); tall.dispose(); return n; },
    surface(name, w, h, o = {}) {
      const orm = run(name + ':orm', w >> 1, h >> 1, o), map = run(name + ':colour', w, h, { ...o, srgb: true }), normal = this.normals(name, w, h, o);
      // Only disposing the targets themselves gives their memory back; disposing their textures does nothing.
      return { maps: { map: map.texture, normalMap: normal.texture, roughnessMap: orm.texture, metalnessMap: orm.texture }, dispose() { for (const t of [orm, map, normal]) t.dispose(); } };
    },
    // Reads a sheet of paper back to a 2D canvas, ready to be printed on.
    sheet(w, h, seed, dark) {
      const rt = run('paper:sheet', w, h, { seed, dark }), buf = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf); rt.dispose();
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), im = g.createImageData(w, h);
      for (let y = 0; y < h; y++) im.data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      g.putImageData(im, 0, 0); return c;
    },
  };
}

// A small flat picture of a bound cover, for the shelf.
export function coverPicture(c, title, author, art, dark) { const die = dieCover(title, author, art, 512, 720), w = c.width = 320, h = c.height = 450, g = c.getContext('2d'); g.drawImage(die, 0, 0, w, h); const im = g.getImageData(0, 0, w, h), d = im.data, R = rng(9); for (let i = 0; i < d.length; i += 4) { const n = (R() - 0.5) * 9 + ((i / 4 + (i / 4 / w | 0)) % 2 ? 3 : -3), base = (dark ? 36 : 218) * (1 - d[i] / 255 * 0.3) + n, v = base + ((dark ? 212 : 34) - base) * d[i + 1] / 255; d[i] = v; d[i + 1] = v * 0.996; d[i + 2] = v * (dark ? 1 : 0.982); d[i + 3] = 255; } g.putImageData(im, 0, 0); }

export function canvasTexture(c, aniso, srgb = true) {
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t;
}
const mk = (w, h, fill = '#000') => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = fill; g.fillRect(0, 0, w, h); return [c, g]; };
const F = px => `400 ${px}px "Times New Roman", Tinos, Times, serif`;
function fit(g, text, W, H, max, min) { // spaced capitals, as large as the space allows
  let px = max, lines; for (;;) { g.font = F(px); g.letterSpacing = px * 0.08 + 'px'; lines = []; let l = ''; for (const w of text.split(/\s+/)) { const n = l ? l + ' ' + w : w; if (l && g.measureText(n).width > W) { lines.push(l); l = w; } else l = n; } lines.push(l); if (px <= min || (lines.length * px * 1.18 <= H && lines.every(l => g.measureText(l).width <= W))) return { px, lines: lines.slice(0, Math.max(1, H / (px * 1.18) | 0)) }; px *= 0.94; }
}
// Dies for the front board. Red presses the cloth in, green lays foil. `art` is
// a drawing already in green.
export function dieCover(title, author, art, w = 1024, h = 1440) {
  const [c, g] = mk(w, h), foil = '#00ff00', cx = 541; g.scale(w / 1024, w / 1024);
  g.strokeStyle = '#ff0000'; g.lineWidth = 10; g.beginPath(); g.moveTo(58, 0); g.lineTo(58, 1440); g.stroke(); // hinge
  g.fillStyle = foil; g.textAlign = 'center'; const t = fit(g, title.toUpperCase(), 740, 380, 112, 40); let y = 300 - (t.lines.length - 1) * t.px * 0.5; for (const s of t.lines) { g.fillText(s, cx + t.px * 0.04, y); y += t.px * 1.18; }
  if (author) { g.letterSpacing = '0px'; g.font = `italic ${F(38)}`; g.fillText(author, cx, y + 4, 700); }
  if (art) { const k = Math.min(620 / art.width, 560 / art.height); g.imageSmoothingQuality = 'high'; g.drawImage(art, cx - art.width * k / 2, 1240 - art.height * k, art.width * k, art.height * k); } return c;
}
export function dieSpine(title, w = 192, h = 1440) {
  const [c, g] = mk(w, h); g.fillStyle = '#00ff00'; for (const y of [84, h - 84]) g.fillRect(0, y, w, 3);
  g.save(); g.translate(w / 2, h / 2); g.rotate(Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle'; const t = fit(g, title.toUpperCase(), 1080, 130, 76, 24); t.lines.forEach((s, i) => g.fillText(s, 0, (i - (t.lines.length - 1) / 2) * t.px * 1.18, 1100)); g.restore();
  return c;
}
// Endpapers carry one of the drawings, printed large and faint, fading out before
// the edges so no scrap of it shows past the pages of an open book.
export function endpaper(dark, art, w = 1024, h = 1424) { const [c, g] = mk(w, h, dark ? '#1b1b1c' : '#d8d6d1'); if (art) { const k = Math.max(w / art.width, h / art.height); printArt(g, art, (w - art.width * k) / 2, (h - art.height * k) / 2, art.width * k, art.height * k, dark, dark ? 0.26 : 0.34); } const e = dark ? '27,27,28' : '216,214,209'; for (const [x, y, X, Y] of [[0, 0, w * 0.17, 0], [w, 0, w * 0.83, 0], [0, 0, 0, h * 0.09], [0, h, 0, h * 0.91]]) { const q = g.createLinearGradient(x, y, X, Y); q.addColorStop(0.5, `rgb(${e})`); q.addColorStop(1, `rgba(${e},0)`); g.fillStyle = q; g.fillRect(0, 0, w, h); } return c; }
export function pageEdges(dark) {
  const [c, g] = mk(512, 512, dark ? '#3c3c3b' : '#eceae4'), R = rng(5);
  for (let y = 0; y < 512; y++) { const v = R(); g.fillStyle = dark ? (v < 0.4 ? `rgba(0,0,0,${0.3 + R() * 0.5})` : `rgba(130,130,128,${R() * 0.34})`) : v < 0.34 ? `rgba(110,106,98,${0.10 + R() * 0.30})` : `rgba(255,254,250,${R() * 0.6})`; g.fillRect(0, y, 512, 1); }
  for (let k = 0; k < 300; k++) { const w = 40 + R() * 200; g.fillStyle = dark ? (R() < 0.6 ? 'rgba(0,0,0,.4)' : 'rgba(110,110,112,.25)') : R() < 0.5 ? 'rgba(80,76,70,.25)' : 'rgba(255,255,255,.4)'; g.fillRect(R() * 512, R() * 512, w, 1); }
  return c;
}
// What the light passes through on its way in: a window's bars and the leaves
// outside it. Drawn tiny and scaled up, which softens it in every browser.
export function gobo(kind) {
  const small = document.createElement('canvas'); small.width = small.height = 128; const g = small.getContext('2d'), R = rng(12);
  if (kind === 'lamp') { const q = g.createRadialGradient(64, 64, 6, 64, 64, 64); q.addColorStop(0, '#fff'); q.addColorStop(0.45, '#c9c9c9'); q.addColorStop(1, '#4a4a4a'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); }
  else {
    g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128); g.fillStyle = 'rgba(0,0,0,.6)'; g.save(); g.translate(64, 64); g.rotate(0.16); for (const x of [-46, 2, 50]) g.fillRect(x - 2.4, -100, 4.8, 200); for (const y of [-40, 26]) g.fillRect(-100, y - 2, 200, 4); g.restore();
    const spray = (x, y, a, n) => { for (let k = 0; k < n; k++) { a += (R() - 0.5) * 0.35; x += Math.cos(a) * 4.4; y += Math.sin(a) * 4.4; for (const s of [-1, 1]) { if (R() < 0.25) continue; const b = a + s * (0.7 + R() * 0.5), l = 5 + R() * 5; g.save(); g.translate(x + Math.cos(b) * l * 0.6, y + Math.sin(b) * l * 0.6); g.rotate(b); g.fillStyle = `rgba(0,0,0,${0.42 + R() * 0.32})`; g.beginPath(); g.ellipse(0, 0, l * 0.62, l * 0.25, 0, 0, 7); g.fill(); g.restore(); } } };
    for (const [x, y, a, n] of [[-6, 8, 0.5, 13], [2, -6, 1.0, 13], [-8, 36, 0.12, 9], [40, -8, 1.25, 9], [134, 96, 3.5, 9], [128, 130, 4.0, 10], [84, 134, 4.4, 7]]) spray(x, y, a, n);
  }
  const c = document.createElement('canvas'); c.width = c.height = 512; const q = c.getContext('2d'); q.imageSmoothingQuality = 'high'; const m = document.createElement('canvas'); m.width = m.height = 256; m.getContext('2d').drawImage(small, 0, 0, 256, 256); q.drawImage(m, 0, 0, 512, 512); return c;
}
