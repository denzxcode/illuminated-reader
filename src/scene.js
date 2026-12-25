// The room: painted boards, one strong light, soft fill, and the camera.
import * as THREE from 'three';
import { makeBaker, canvasTexture, gobo } from './textures.js';
import { W, H } from './book.js';

const lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
// White: low sun through a window. Black: one cool lamp in a dark room.
const ROOM = {
  light: { back: 0xd9d8d5, sun: 0xfff6ea, sunK: 4.15, fade: 0, pos: [-6.1, 4.5, -3.5], sky: 0xeef1f6, floor: 0xd8d4cc, sky1: 1.15, env: 0.46, exp: 0.9 },
  dark: { back: 0x080808, sun: 0xfcfbfa, sunK: 410, fade: 2, pos: [-4.0, 5.6, -3.4], sky: 0xc3c4c6, floor: 0x3a3a3a, sky1: 0.8, env: 0.55, exp: 1.12 },
};

export class Stage {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NeutralToneMapping;
    r.debug.checkShaderErrors = import.meta.env.DEV && location.hash === '#shaders';
    this.maxDpr = Math.min(devicePixelRatio || 1, 1.75); this.dpr = this.maxDpr;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(); this.scene.fog = new THREE.Fog(0, 9, 19);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
    this.baker = makeBaker(r); this.time = 0; this.focus = 0; this.focusTarget = 0; this.desks = {}; this.gobos = {};
    this.mouse = { x: 0, y: 0, sx: 0, sy: 0 };
    this.view = { az: -0.16, pol: 0.86, zoom: 1, x: 0, z: 0 }; this.cur = { ...this.view, dist: 12, y: 0 }; this.readX = 0;
    this.calmFor = 0; for (const e of ['pointerdown', 'pointermove', 'wheel']) addEventListener(e, () => { this.touched = this.time; }, { passive: true, capture: true });
    addEventListener('resize', () => this.resize()); this.resize();
  }
  async init(theme) {
    await this.baker.prepare(); this.environment(); this.lights(); this.desk(); this.setTheme(theme);
  }
  get narrow() { return this.aspect < 0.95; }
  resize() { const w = innerWidth, h = innerHeight; this.aspect = w / h; this.camera.aspect = this.aspect; this.camera.updateProjectionMatrix(); this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(w, h, false); this.onresize?.(); }

  // A plain grey room with one big window, for reflections and soft fill.
  environment() {
    const s = new THREE.Scene(), p = new THREE.PMREMGenerator(this.renderer), wall = new THREE.Mesh(new THREE.BoxGeometry(20, 12, 20), new THREE.MeshBasicMaterial({ color: 0x5c5c5e, side: THREE.BackSide })); s.add(wall);
    const pane = (w, h, x, y, z, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    pane(7, 6, -8.6, 3.2, -3, 7); pane(12, 5, 0, 5.8, 0, 1.6); pane(4, 6, 9, 2, 5, 1.2); this.scene.environment = p.fromScene(s, 0.03).texture; p.dispose();
  }
  desk() {
    const g = new THREE.PlaneGeometry(44, 44).rotateX(-Math.PI / 2), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.5) * 44 / 9 + 0.52, (uv.getY(i) - 0.5) * 44 / 9 + 0.41);
    this.deskMat = new THREE.MeshStandardMaterial({ envMapIntensity: 0.8, metalness: 0 }); const m = new THREE.Mesh(g, this.deskMat); m.receiveShadow = true; this.scene.add(m);
  }
  lights() {
    const key = this.key = new THREE.SpotLight(0xffffff, 1, 0, 0.66, 0.85, 2); key.target.position.set(0.2, 0, 0.1);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.camera.near = 2; key.shadow.camera.far = 16; key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
    key.map = canvasTexture(document.createElement('canvas'), 1, false); this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1); this.scene.add(key, key.target, this.hemi);
  }
  setTheme(theme) {
    const d = theme === 'dark', q = this.room = ROOM[theme]; this.theme = theme;
    this.desks[theme] ??= this.baker.surface('boards', 2560, 2560, { depth: 1.5, seed: 3, dark: d, wrap: THREE.MirroredRepeatWrapping }).maps;
    this.gobos[theme] ??= canvasTexture(gobo(d ? 'lamp' : 'window'), 1, false);
    const { map, normalMap, roughnessMap } = this.desks[theme], fresh = !this.deskMat.map; Object.assign(this.deskMat, { map, normalMap, roughnessMap, roughness: 1 }); if (fresh) this.deskMat.needsUpdate = true;
    this.key.map = this.gobos[theme]; this.key.color.set(q.sun); this.key.decay = q.fade; this.hemi.color.set(q.sky); this.hemi.groundColor.set(q.floor);
    this.scene.background.set(q.back); this.scene.fog.color.set(q.back); this.scene.environmentIntensity = q.env; this.renderer.toneMappingExposure = q.exp;
  }

  // Works out where the camera should be, and glides there.
  update(dt, openness) {
    this.time += dt; const t = this.time, c = this.cur, v = this.view, k = 1 - Math.exp(-dt * (calm.matches ? 30 : 4.2)), q = this.room;
    this.focus = lerp(this.focus, this.focusTarget, 1 - Math.exp(-dt * (calm.matches ? 30 : 3.4))); const f = this.focus, T = Math.tan(THREE.MathUtils.degToRad(16)), nar = this.narrow;
    const ins = nar ? 0 : this.inset = lerp(this.inset || 0, this.insetTarget || 0, k), wide = this.aspect - ins / innerHeight; // room taken by a side panel
    const m = this.mouse; m.sx = lerp(m.sx, m.x, k * 0.6); m.sy = lerp(m.sy, m.y, k * 0.6);
    const par = calm.matches || this.steady ? 0 : 1 - this.focusTarget;
    const wideAll = nar ? 4.75 : 6.2, over = Math.max((nar ? 5.2 : 4.0) / (2 * T), wideAll / (2 * T * this.aspect)) + 0.6;
    const hud = (innerWidth > 520 ? 74 : 98) / innerHeight, top = (nar ? 0 : 48) / innerHeight, rw = nar ? W + 0.12 : W * 2 + 0.36, read = Math.max((H + 0.1) / (2 * T * (1 - hud - top - (nar ? 0.02 : 0))), rw / (2 * T * wide));
    const reading = this.focusTarget; const cx = lerp(W * 0.42, 0, openness);
    const goal = reading ? { az: 0, pol: 0.012, dist: read / v.zoom, x: this.readX + v.x, y: 0.42, z: v.z + 0.5 * (hud - top) * 2 * T * read / v.zoom } : { az: v.az + m.sx * 0.07 * par, pol: v.pol + m.sy * 0.045 * par, dist: over / v.zoom, x: cx, y: 0.15, z: nar ? 0.35 : 0.05 };
    goal.x += ins / 2 / innerHeight * 2 * T * goal.dist * Math.cos(goal.az); goal.z -= ins / 2 / innerHeight * 2 * T * goal.dist * Math.sin(goal.az);
    this.off = 0; for (const p in goal) { this.off = Math.max(this.off, Math.abs(goal[p] - c[p])); c[p] = lerp(c[p], goal[p], k); }
    this.calmFor = reading && this.off < (this.calmFor ? 0.06 : 0.03) ? this.calmFor + dt : 0;
    const s = Math.sin(c.pol); this.camera.position.set(c.x + Math.sin(c.az) * s * c.dist, c.y + Math.cos(c.pol) * c.dist, c.z + Math.cos(c.az) * s * c.dist); this.camera.lookAt(c.x, c.y, c.z);
    this.scene.fog.near = c.dist + 2; this.scene.fog.far = c.dist + 14; // haze starts behind the book however far back the camera is
    this.visible = { w: 2 * T * c.dist * this.aspect, h: 2 * T * c.dist };
    // A breath of wind in the leaves outside.
    const w = calm.matches ? 0 : 1; this.key.position.set(q.pos[0] + w * Math.sin(t * 0.31) * 0.05, q.pos[1] + w * Math.sin(t * 0.23 + 2) * 0.04, q.pos[2] + w * Math.sin(t * 0.47 + 1) * 0.035);
    this.key.intensity = q.sunK * lerp(1, this.theme === 'dark' ? 1.05 : 0.86, f); this.hemi.intensity = q.sky1 * lerp(1, this.theme === 'dark' ? 1.5 : 1.3, f);
  }
  // While a page lies still to be read it is drawn with every pixel the screen has, up to 3 for each point.
  // Turns and camera moves keep to the lighter drawing, and so does a machine that is too slow for it.
  get sharp() { return Math.max(this.dpr, Math.min(devicePixelRatio || 1, 3, Math.sqrt(6e6 / (innerWidth * innerHeight)))); }
  detail(moving) {
    if (moving) this.calmFor = 0; const fine = this.calmFor > 0.2 && !this.plain, want = fine ? this.sharp : this.dpr;
    if (Math.abs(this.renderer.getPixelRatio() - want) > 0.01) { this.renderer.setPixelRatio(want); this.acc = this.cnt = 0; this.drawn = false; } this.fine = want > this.dpr + 0.01;
  }
  // Drops resolution a step if frames run long, so modest laptops stay smooth.
  pace(ms) {
    this.acc = (this.acc || 0) + ms; this.cnt = (this.cnt || 0) + 1; if (this.cnt < 90) return; const avg = this.acc / this.cnt; this.acc = this.cnt = 0; this.frameMs = avg;
    if (avg < 23 || this.capped) return; if (this.fine) { this.plain = true; return; } const floor = Math.min(1, this.maxDpr); this.slow ??= avg;
    if (this.dpr <= floor && avg > this.slow * 0.93) { this.capped = this.thrift = true; this.plain = false; this.dpr = this.maxDpr; this.resize(); return; } // fewer pixels changed nothing: the screen itself is held back, as when a phone saves its battery
    if (this.dpr > floor) { this.dpr = Math.max(floor, this.dpr * 0.85); this.resize(); } else this.thrift = true; // text stays sharp; shadows refresh less often instead
  }
  orbit(dx, dy) { const v = this.view; if (this.focusTarget) { if (v.zoom > 1.02) { const k = this.visible.h / innerHeight; v.x = clamp(v.x - dx * k, -W, W); v.z = clamp(v.z - dy * k, -H / 2, H / 2); } } else { v.az = clamp(v.az - dx * 0.005, -1.1, 1.1); v.pol = clamp(v.pol - dy * 0.004, 0.12, 1.22); } }
  zoomBy(f) { const v = this.view; v.zoom = clamp(v.zoom * f, this.focusTarget ? 1 : 0.8, this.focusTarget ? 4 : 2.2); if (v.zoom <= 1.02 && this.focusTarget) v.x = v.z = 0; }
  // How far a point on screen is from the middle of the view, in book units.
  get reach() { return this.visible.h / innerHeight; }
  setFocus(on) { this.focusTarget = on ? 1 : 0; Object.assign(this.view, { zoom: 1, x: 0, z: 0 }); }
  // Tells the paper where the sun is, so lifted pages can glow with it.
  sunInto(u) { const k = this.key; u.uSun.value.copy(k.position).normalize().transformDirection(this.camera.matrixWorldInverse); u.uSunCol.value.copy(k.color).multiplyScalar(k.intensity / (k.decay ? k.position.lengthSq() : 1) / Math.PI * 0.95); }
  // The reading glass draws the scene again, magnified, into a small round window.
  lens() {
    const g = this.glass; if (!g?.on) return; const r = this.renderer, px = Math.round(g.r * 2 * r.getPixelRatio());
    if (!g.rt) {
      g.rt = new THREE.WebGLRenderTarget(px, px, { type: THREE.HalfFloatType, samples: 4 }); g.cam = new THREE.PerspectiveCamera(); g.scene = new THREE.Scene();
      g.mat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { t: { value: g.rt.texture }, at: { value: new THREE.Vector4() }, dark: { value: 0 } },
        vertexShader: 'uniform vec4 at; varying vec2 p; void main(){ p=position.xy*1.3; gl_Position=vec4(at.xy+position.xy*at.zw*1.3,0.,1.); }',
        fragmentShader: `uniform sampler2D t; uniform float dark; varying vec2 p; void main(){ float r=length(p), w=fwidth(r)*1.2; vec2 q=p-vec2(.05,-.08); float shade=smoothstep(1.28,.86,length(q))*.42;
          vec2 s=p*mix(.90,1.,pow(min(r,1.),5.)); vec3 c=texture2D(t,s*.5+.5).rgb; float glare=smoothstep(.55,1.,dot(normalize(p+1e-4),vec2(-.6,.8)))*smoothstep(.60,.93,r)*.10; c=c*(1.-.35*smoothstep(.80,.96,r))+glare;
          float rim=smoothstep(.925-w,.925,r); float a=atan(p.y,p.x); vec3 metal=mix(vec3(.018),vec3(.42),dark)*(.55+.9*pow(.5+.5*sin(a*2.-1.1),3.))+pow(max(0.,1.-abs(r-.955)/.02),3.)*mix(.12,.5,dark); c=mix(c,metal,rim);
          float in1=1.-smoothstep(1.-w,1.,r); gl_FragColor=vec4(mix(vec3(0.),c,in1),mix(shade,1.,in1)); #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`.replace('; #include', ';\n#include') });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), g.mat); m.frustumCulled = false; g.scene.add(m);
    }
    if (g.rt.width !== px) g.rt.setSize(px, px); const d = g.r * 2 / g.m; g.cam.copy(this.camera, false); g.cam.setViewOffset(innerWidth, innerHeight, g.x - d / 2, g.y - d / 2, d, d);
    r.shadowMap.autoUpdate = false; r.setRenderTarget(g.rt); r.render(this.scene, g.cam); r.setRenderTarget(null);
    g.mat.uniforms.at.value.set(g.x / innerWidth * 2 - 1, 1 - g.y / innerHeight * 2, g.r * 2 / innerWidth, g.r * 2 / innerHeight); g.mat.uniforms.dark.value = +(this.theme === 'dark'); r.autoClear = false; r.render(g.scene, g.cam); r.autoClear = true;
  }
  render(moving) {
    this.detail(moving); this.tick = (this.tick || 0) + 1;
    if (this.fine && this.drawn && this.tick % 2 && this.time - (this.touched ?? -9) > 1) return; this.drawn = true; // only the light moves on a still page, so half the frames will do
    this.renderer.shadowMap.autoUpdate = moving || this.tick % (this.thrift ? 6 : 2) === 0; this.renderer.render(this.scene, this.camera); this.lens();
  }
}
