// Desk, candlelight and the camera.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { makeBaker, canvasTexture } from './textures.js';
import { rng } from './illuminate.js';
import { W, H } from './book.js';

const lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

export class Stage {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.debug.checkShaderErrors = import.meta.env.DEV && location.hash === '#shaders';
    this.maxDpr = Math.min(devicePixelRatio || 1, 1.75); this.dpr = this.maxDpr;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x080403); this.scene.fog = new THREE.Fog(0x080403, 9, 19);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
    this.baker = makeBaker(r); this.time = 0; this.focus = 0; this.focusTarget = 0;
    this.mouse = { x: 0, y: 0, sx: 0, sy: 0 };
    this.view = { az: -0.16, pol: 0.86, zoom: 1, x: 0, z: 0 }; this.cur = { ...this.view, dist: 12, y: 0 }; this.readX = 0;
    addEventListener('resize', () => this.resize()); this.resize();
  }
  // The still props, their baked candlelight and the room the gold reflects all
  // come from Blender (scripts/make-set.py).
  async init() {
    const tl = new THREE.TextureLoader(), tex = (f, flip) => tl.loadAsync('set/' + f).then(t => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = flip; t.anisotropy = 4; return t; });
    const [gltf, room, tall, short, light] = await Promise.all([new GLTFLoader().loadAsync('set/props.glb'), new HDRLoader().loadAsync('set/room.hdr'), tex('waxTall.jpg', false), tex('waxShort.jpg', false), tex('deskLight.jpg', true), this.baker.prepare()]);
    this.environment(room); this.desk(light); this.lights(); this.props(gltf.scene, { waxTall: tall, waxShort: short }); this.motes();
  }
  get narrow() { return this.aspect < 0.95; }
  resize() { const w = innerWidth, h = innerHeight; this.aspect = w / h; this.camera.aspect = this.aspect; this.camera.updateProjectionMatrix(); this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(w, h, false); this.onresize?.(); }

  environment(room) {
    room.mapping = THREE.EquirectangularReflectionMapping; const p = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = p.fromEquirectangular(room).texture; this.scene.environmentRotation.y = Math.PI / 2; this.scene.environmentIntensity = 1; room.dispose(); p.dispose();
  }
  desk(light) {
    const t = this.baker.surface('oak', 2560, 2560, { depth: 1.1, detail: 0.7, seed: 3, wrap: THREE.MirroredRepeatWrapping });
    const g = new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.5) * 40 / 8.4 + 0.52, (uv.getY(i) - 0.5) * 40 / 8.4 + 0.47);
    const p = g.attributes.position, uv1 = []; for (let i = 0; i < p.count; i++) uv1.push((p.getX(i) + 8) / 16, (8 - p.getZ(i)) / 16); g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2)); light.channel = 1;
    this.deskMat = new THREE.MeshStandardMaterial({ ...t, envMapIntensity: 0.55, lightMap: light, lightMapIntensity: 14 }); const m = new THREE.Mesh(g, this.deskMat); m.receiveShadow = true; this.scene.add(m);
  }
  lights() {
    const key = this.key = new THREE.SpotLight(0xffb469, 150, 0, 0.82, 0.65, 2); key.position.set(-3.7, 4.3, -2.7); key.target.position.set(0.35, 0, 0.25);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.camera.near = 1.5; key.shadow.camera.far = 13; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.022; key.shadow.radius = 5;
    this.fill = new THREE.DirectionalLight(0xffd7a6, 0.5); this.fill.position.set(3, 7, 4);
    this.hemi = new THREE.HemisphereLight(0xffe2bb, 0x3a2214, 0.5);
    this.scene.add(key, key.target, this.fill, this.hemi);
  }
  props(set, baked) {
    const std = o => new THREE.MeshStandardMaterial(o), b = this.baker.surface('brass', 512, 512, { depth: 0.35, wrap: THREE.RepeatWrapping });
    const fc = document.createElement('canvas'); fc.width = 128; fc.height = 512; const f = fc.getContext('2d'), Q = rng(8), gr = f.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, '#8d6f52'); gr.addColorStop(0.3, '#d9c7a4'); gr.addColorStop(0.62, '#efe4cb'); gr.addColorStop(1, '#c9a765'); f.fillStyle = gr; f.fillRect(0, 0, 128, 512);
    for (let k = 0; k < 900; k++) { f.fillStyle = Q() < 0.5 ? 'rgba(90,62,40,.16)' : 'rgba(255,248,230,.16)'; f.fillRect(Q() * 128, Q() * 512, 20 + Q() * 50, 1 + Q() * 2); } f.fillStyle = '#d8bd84'; f.fillRect(61, 0, 6, 512);
    const ft = canvasTexture(fc, 4); ft.flipY = false; ft.needsUpdate = true;
    const brass = std({ color: 0xb98a3e, metalness: 1, roughness: 0.62, roughnessMap: b.roughnessMap, normalMap: b.normalMap, normalScale: new THREE.Vector2(0.25, 0.25), envMapIntensity: 1.15, side: THREE.DoubleSide }), glaze = new THREE.MeshPhysicalMaterial({ color: 0x10202a, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide }), feather = std({ map: ft, roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.8 });
    this.wax = []; this.flames = [];
    set.traverse(o => { if (!o.isMesh) return; const n = o.name; o.castShadow = !baked[n]; o.receiveShadow = !baked[n];
      if (baked[n]) { o.material = std({ color: 0x6b5232, roughness: 0.4, emissive: 0xffffff, emissiveMap: baked[n] }); this.wax.push(o.material); } else o.material = n.startsWith('holder') ? brass : n === 'inkpot' ? glaze : feather; });
    this.scene.add(set);
    const candle = (x, z, y0, h, seed) => {
      const q = new THREE.Group(); q.position.set(x, 0, z);
      const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.12, 6), std({ color: 0x120a06 })); wick.position.y = y0 + h - 0.02; q.add(wick);
      const fm = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.56), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, s: { value: seed } }, vertexShader: 'varying vec2 v; void main(){ v=uv; vec4 c=modelViewMatrix*vec4(0.,0.,0.,1.); vec3 up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); up=normalize(mix(vec3(0.,1.,0.),up,.75)); vec3 rt=normalize(cross(up,vec3(0.,0.,1.))); c.xyz+=rt*position.x+up*position.y; gl_Position=projectionMatrix*c; }', fragmentShader: `varying vec2 v; uniform float t,s; void main(){ vec2 p=vec2((v.x-.5)*2.,v.y); float sw=sin(t*3.1+s)*.05+sin(t*7.7+s*3.)*.025; p.x+=sw*p.y*p.y*2.; float y=clamp((p.y-.1)/(.78+.05*sin(t*5.+s)),0.,1.); float w=.42*pow(y,.42)*pow(1.-y,.72)*1.75; float d=abs(p.x)/max(w,.001); float f=(1.-smoothstep(.55,1.05,d))*step(.1,p.y)*(1.-smoothstep(.86,1.,y)); vec3 c=mix(vec3(1.,.42,.08),vec3(1.,.86,.50),smoothstep(1.,.2,d)); c=mix(vec3(.12,.22,.9)*.7,c,smoothstep(.02,.24,y)); float core=1.-smoothstep(0.,.5,length(vec2(p.x*3.4,(y-.2)*2.6))); gl_FragColor=vec4(c*2.1*f*(1.-core*.45),f); #include <colorspace_fragment>\n }`.replace('; #include', ';\n#include') }));
      fm.position.y = y0 + h + 0.23; q.add(fm); this.flames.push(fm);
      const gc = document.createElement('canvas'); gc.width = gc.height = 128; const k = gc.getContext('2d'), rg = k.createRadialGradient(64, 64, 0, 64, 64, 64); rg.addColorStop(0, 'rgba(255,170,80,.55)'); rg.addColorStop(0.25, 'rgba(255,120,40,.18)'); rg.addColorStop(1, 'rgba(255,90,20,0)'); k.fillStyle = rg; k.fillRect(0, 0, 128, 128);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(gc, 1), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); halo.scale.setScalar(2.6); halo.position.y = y0 + h + 0.25; q.add(halo); fm.halo = halo;
      this.scene.add(q);
    };
    candle(-3.35, -1.75, 0.36, 1.08, 2); candle(-2.5, -2.7, 0, 0.6, 5);
  }
  motes() {
    const n = 70, R = rng(4), p = new Float32Array(n * 3); for (let i = 0; i < n; i++) p.set([(R() - 0.6) * 7, 0.6 + R() * 2.6, (R() - 0.5) * 5], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); this.dust = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffb870, size: 0.014, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending })); this.scene.add(this.dust);
  }

  // Works out where the camera should be, and glides there.
  update(dt, openness) {
    this.time += dt; const t = this.time, c = this.cur, v = this.view, k = 1 - Math.exp(-dt * (calm.matches ? 30 : 4.2));
    this.focus = lerp(this.focus, this.focusTarget, 1 - Math.exp(-dt * (calm.matches ? 30 : 3.4))); const f = this.focus, T = Math.tan(THREE.MathUtils.degToRad(16)), nar = this.narrow;
    const m = this.mouse; m.sx = lerp(m.sx, m.x, k * 0.6); m.sy = lerp(m.sy, m.y, k * 0.6);
    const par = calm.matches ? 0 : 1 - this.focusTarget;
    const wideAll = nar ? 4.75 : 6.7, over = Math.max((nar ? 5.2 : 4.3) / (2 * T), wideAll / (2 * T * this.aspect)) + 0.6;
    const hud = 74 / innerHeight, rw = nar ? W + 0.12 : W * 2 + 0.36, read = Math.max((H + 0.12) / (2 * T * (1 - hud - 0.02)), rw / (2 * T * this.aspect));
    const reading = this.focusTarget; const cx = lerp(W * 0.42, 0, openness);
    const goal = reading ? { az: 0, pol: 0.012, dist: read / v.zoom, x: this.readX + v.x, y: 0.42, z: v.z + 0.5 * hud * 2 * T * read / v.zoom } : { az: v.az + m.sx * 0.07 * par, pol: v.pol + m.sy * 0.045 * par, dist: over / v.zoom, x: cx, y: 0.15, z: nar ? 0.35 : 0.05 };
    for (const q in goal) c[q] = lerp(c[q], goal[q], k);
    const s = Math.sin(c.pol); this.camera.position.set(c.x + Math.sin(c.az) * s * c.dist, c.y + Math.cos(c.pol) * c.dist, c.z + Math.cos(c.az) * s * c.dist); this.camera.lookAt(c.x, c.y, c.z);
    this.scene.fog.near = c.dist + 1.5; this.scene.fog.far = c.dist + 11.5; // haze starts behind the book however far back the camera is
    this.visible = { w: 2 * T * c.dist * this.aspect, h: 2 * T * c.dist };

    const fl = calm.matches ? 0 : Math.sin(t * 9.1) * 0.022 + Math.sin(t * 13.7 + 1) * 0.018 + Math.sin(t * 2.3) * 0.03 + Math.sin(t * 31) * 0.008, soft = 1 - f * 0.6;
    this.key.intensity = 150 * (1 + fl * soft) * lerp(1, 0.6, f); this.key.position.set(-3.7 + Math.sin(t * 6.3) * 0.02 * soft, 4.3 + fl * 0.4 * soft, -2.7 + Math.sin(t * 4.9 + 2) * 0.02 * soft); this.deskMat.lightMapIntensity = 14 * (1 + fl * 1.6); for (const w of this.wax) w.emissiveIntensity = 0.92 * (1 + fl * 1.2);
    this.fill.intensity = lerp(0.35, 0.85, f); this.hemi.intensity = lerp(0.3, 0.7, f);
    for (const x of this.flames) { x.material.uniforms.t.value = calm.matches ? 0 : t; x.halo.material.opacity = 0.85 + fl * 3; }
    this.dust.material.opacity = 0.5 * (1 - f); this.dust.visible = f < 0.98;
    this.dust.rotation.y = calm.matches ? 0 : Math.sin(t * 0.05) * 0.3; this.dust.position.y = Math.sin(t * 0.13) * 0.2;
  }
  // Drops resolution a step if frames run long, so modest laptops stay smooth.
  pace(ms) {
    this.acc = (this.acc || 0) + ms; this.cnt = (this.cnt || 0) + 1; if (this.cnt < 90) return; const avg = this.acc / this.cnt; this.acc = this.cnt = 0; this.frameMs = avg;
    if (avg < 23) return; const floor = Math.min(1, this.maxDpr);
    if (this.dpr > floor) { this.dpr = Math.max(floor, this.dpr * 0.85); this.resize(); } else this.thrift = true; // text stays sharp; shadows refresh less often instead
  }
  orbit(dx, dy) { const v = this.view; if (this.focusTarget) { if (v.zoom > 1.02) { const k = this.visible.h / innerHeight; v.x = clamp(v.x - dx * k, -W, W); v.z = clamp(v.z - dy * k, -H / 2, H / 2); } } else { v.az = clamp(v.az - dx * 0.005, -1.1, 1.1); v.pol = clamp(v.pol - dy * 0.004, 0.12, 1.22); } }
  zoomBy(f) { const v = this.view; v.zoom = clamp(v.zoom * f, this.focusTarget ? 1 : 0.8, this.focusTarget ? 3.5 : 2.2); if (v.zoom <= 1.02 && this.focusTarget) v.x = v.z = 0; }
  setFocus(on) { this.focusTarget = on ? 1 : 0; Object.assign(this.view, { zoom: 1, x: 0, z: 0 }); }
  render(moving) { this.tick = (this.tick || 0) + 1; this.renderer.shadowMap.autoUpdate = !this.thrift || moving || this.tick % 4 === 0; this.renderer.render(this.scene, this.camera); }
}
