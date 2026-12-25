// The physical book: cloth boards, spine, page blocks and the curling leaves.
import * as THREE from 'three';
import { dieCover, dieSpine, endpaper, pageEdges, canvasTexture } from './textures.js';
import { PW, PH } from './page.js'; import { rng } from './art.js';

export const W = 2.1, H = W * PH / PW, BT = 0.066;          // leaf size, board thickness
const WB = W + 0.065, HB = H + 0.12, THICK = 0.36;
const N = 52, M = 18;                                       // leaf segments along, across
const S = Array.from({ length: N + 1 }, (_, i) => W * Math.pow(i / N, 1.35));
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, smooth = t => t * t * (3 - 2 * t);
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));

const index = []; for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; index.push(a, c, b, b, c, d); }

// Leaves under the top one only show at their rims, so only the rims are drawn.
const rim = []; for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) if (i > N - 7 || (i > 12 && (j < 1 || j > M - 2))) rim.push(...index.slice((j * N + i) * 6, (j * N + i) * 6 + 6));

class Leaf {
  constructor(mats, ix = index) {
    this.pos = new THREE.BufferAttribute(new Float32Array((N + 1) * (M + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.nor = new THREE.BufferAttribute(new Float32Array((N + 1) * (M + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const mk = back => {
      const g = new THREE.BufferGeometry(), uv = []; for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) uv.push(back ? 1 - S[i] / W : S[i] / W, 1 - j / M);
      g.setAttribute('position', this.pos); g.setAttribute('normal', this.nor); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
      const m = new THREE.Mesh(g, mats[+back]); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 9); m.frustumCulled = false; m.receiveShadow = true; m.castShadow = !back; return m;
    };
    this.front = mk(false); this.back = mk(true); this.group = new THREE.Group(); this.group.add(this.front, this.back);
  }
  // t runs from 0 (lying right) to 1 (lying left). The free edge leads and the
  // root follows, so the sheet rolls over in a travelling curl.
  shape(b, t, lead = 1, eps = 0, row = 1) {
    const p = this.pos.array, L = 0.62; let k = 0;
    const flying = t > 0 && t < 1, arc = Math.sin(Math.PI * t);
    for (let j = 0; j <= M; j++) {
      const v = j / M, z = (v - 0.5) * H, tv = clamp(t + (flying ? 0.065 * (0.55 - Math.abs(v - row)) * arc : 0));
      let x = 0, y = (t === 1 ? b.rootL : b.root) + eps;
      p[k++] = 0; p[k++] = y; p[k++] = z;
      for (let i = 1; i <= N; i++) {
        const u = (S[i] + S[i - 1]) / 2 / W, off = L * (lead * (1 - u) + (1 - lead) * u);
        const q = smooth(clamp(tv * (1 + L) - off)), th = lerp(b.thR[i], Math.PI - b.thL[i], q), ds = S[i] - S[i - 1];
        x += Math.cos(th) * ds; y += Math.sin(th) * ds;
        const uu = S[i] / W, cv = 2 * v - 1;
        p[k++] = x; p[k++] = y + 0.012 * uu ** 3 * cv ** 4 + 0.003 * Math.sin(v * 7 + 1) * uu; p[k++] = z;
      }
    }
    this.pos.needsUpdate = true; this.normals();
  }
  normals() {
    const p = this.pos.array, n = this.nor.array, R = N + 1;
    for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) {
      const a = (j * R + Math.max(0, i - 1)) * 3, b = (j * R + Math.min(N, i + 1)) * 3, c = (Math.max(0, j - 1) * R + i) * 3, d = (Math.min(M, j + 1) * R + i) * 3, o = (j * R + i) * 3;
      const ax = p[b] - p[a], ay = p[b + 1] - p[a + 1], az = p[b + 2] - p[a + 2], bx = p[d] - p[c], by = p[d + 1] - p[c + 1], bz = p[d + 2] - p[c + 2];
      const x = by * az - bz * ay, y = bz * ax - bx * az, z = bx * ay - by * ax, l = Math.hypot(x, y, z) || 1; n[o] = x / l; n[o + 1] = y / l; n[o + 2] = z / l;
    }
    this.nor.needsUpdate = true;
  }
}

const ease = t => lerp(t, smooth(t), 0.75);

export class Book {
  constructor(baker) {
    this.baker = baker; this.group = new THREE.Group(); this.title = ''; this.author = ''; this.art = null; this.skins = {};
    this.open = 0; this.openTarget = 0; this.progress = 0; this.TL = 0; this.TR = THICK; this.flights = []; this.speed = 1 / 1.25; this.mateOf = () => null;
    this.u = { uThrough: { value: 0 }, uPaper: { value: 0.85 }, uInk: { value: 0.5 }, uGutter: { value: 0.3 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() } };
    const dot = v => { const t = new THREE.DataTexture(new Uint8Array(v), 1, 1); t.needsUpdate = true; return t; }; this.clear = dot([0, 0, 0, 0]); this.blank = { map: dot([235, 235, 230, 255]) };
    this.tooth = baker.normals('paper', 1024, 1024, { depth: 1.5, wrap: THREE.RepeatWrapping }).texture; this.tooth.repeat.set(2, 2.78);
    const cloth = () => new THREE.MeshStandardMaterial({ envMapIntensity: 0.9, roughness: 1, metalness: 1 }); this.back = cloth(); this.cover = cloth(); this.spineMat = cloth(); 
    this.build(); this.update(0);
  }
  material(back) {
    const m = new THREE.MeshStandardMaterial({ map: this.blank.map, normalMap: this.tooth, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.94, metalness: 0, side: back ? THREE.BackSide : THREE.FrontSide, shadowSide: THREE.DoubleSide });
    const u = m.userData.u = { ...this.u, uMate: { value: this.blank.map }, uOver: { value: this.clear }, uGlow: { value: 0 }, uBack: { value: +back } };
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, u);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D uMate, uOver; uniform float uThrough, uPaper, uInk, uGutter, uGlow, uBack; uniform vec3 uSun, uSunCol;`)
        // Favour the sharper mip level: lettering matters more than shimmer here.
        .replace('#include <map_fragment>', `vec3 pg = texture2D(map, vMapUv, -0.7).rgb;
        // Shrunk type goes grey in the middle tones; put the weight of the ink back.
        float ink = clamp((dot(pg, vec3(.3333)) - uPaper) / (uInk > 0. ? -uPaper : .75), 0., 1.); pg = mix(vec3(uPaper), pg, 1. + uInk * (1. - ink) * smoothstep(.04, .2, ink)); pg = max(pg, 0.);
        float behind = 1. - min(1., dot(texture2D(uMate, vec2(1. - vMapUv.x, vMapUv.y), 1.6).rgb, vec3(.4)));   // print on the other side, faint through the sheet
        pg *= 1. - uThrough * behind; vec4 ov = texture2D(uOver, vMapUv); pg = mix(pg, ov.rgb, ov.a);
        float gd = mix(vMapUv.x, 1. - vMapUv.x, uBack); pg *= 1. - uGutter * (.62 * exp(-gd * 13.) + .38 * exp(-gd * 60.)); diffuseColor.rgb *= pg;`)
        // Solid black ink on black paper is matte, or the paper's sheen would hide it.
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        if (uInk < 0.) { float sheen = mix(.12, 1., smoothstep(.001, .008, max(ink * .75, dot(texture2D(map, vMapUv, -0.7).rgb, vec3(.3333))))); material.specularColor *= sheen; material.specularColorBlended *= sheen; }`)
        // Light coming through a lifted sheet from its far side.
        .replace('#include <opaque_fragment>', `outgoingLight += uGlow * max(0., -dot(normal, uSun)) * uSunCol * diffuseColor.rgb * (1. - .6 * behind);
        #include <opaque_fragment>`);
    }; m.customProgramCacheKey = () => 'leaf'; return m;
  }
  leaf(ix) { return new Leaf([this.material(false), this.material(true)], ix); }
  dress(leaf, face, back) { const m = back ? leaf.back : leaf.front; m.face = face || this.blank; m.material.map = m.face.map; }
  // Marks and the print behind each page can change at any time.
  refresh() { for (const l of [this.rightPage, this.leftPage, ...this.pool]) for (const m of [l.front, l.back]) { const u = m.material.userData.u; u.uOver.value = m.face?.over || this.clear; u.uMate.value = this.mateOf(m.face)?.map || this.blank.map; } }

  build() {
    const g = this.group;
    const rr = (w, h, r) => { const s = new THREE.Shape(), y = h / 2; s.moveTo(0, -y); s.lineTo(w - r, -y); s.quadraticCurveTo(w, -y, w, -y + r); s.lineTo(w, y - r); s.quadraticCurveTo(w, y, w - r, y); s.lineTo(0, y); s.closePath(); return s; };
    const board = outer => {
      const b = 0.013, geo = new THREE.ExtrudeGeometry(rr(WB - b, HB - 2 * b, 0.02), { depth: BT - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 4, curveSegments: 5 }).rotateX(-Math.PI / 2).translate(0, b, 0);
      const p = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < p.count; i++) { const e = BT - p.getY(i), x = p.getX(i), z = p.getZ(i); uv.setXY(i, (x < WB / 2 ? x + e : x - e) / WB, 0.5 - (z - Math.sign(z) * e) / HB); } // the cloth is folded over the edges, so it never runs off its texture
      const m = new THREE.Mesh(geo, outer); m.castShadow = m.receiveShadow = true; return m;
    };
    this.right = new THREE.Group(); this.left = new THREE.Group(); g.add(this.right, this.left);
    this.turned = new THREE.Group(); g.add(this.turned); // every page left of the gutter, which closes along with the cover
    this.right.add(board(this.back)); this.left.add(board(this.cover));
    this.endMat = new THREE.MeshStandardMaterial({ roughness: 0.95, normalMap: this.tooth, normalScale: new THREE.Vector2(0.3, 0.3) });
    const paste = up => { const g = new THREE.PlaneGeometry(W, H - 0.01).rotateX(up ? -Math.PI / 2 : Math.PI / 2); if (!up) { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, 1 - u.getX(i), 1 - u.getY(i)); } const m = new THREE.Mesh(g, this.endMat); m.position.set(W / 2 + 0.01, up ? BT + 0.002 : -0.002, 0); m.receiveShadow = true; return m; };
    this.right.add(paste(true)); this.left.add(paste(false));

    // Spine: a strip of cloth, reshaped as the cover opens.
    this.SU = 14; this.SV = 90; const sg = new THREE.PlaneGeometry(1, 1, this.SU, this.SV); this.spine = new THREE.Mesh(sg, this.spineMat); this.spine.castShadow = this.spine.receiveShadow = true; this.spine.frustumCulled = false; g.add(this.spine); this.lining = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.BackSide })); this.lining.frustumCulled = false; this.lining.receiveShadow = true; g.add(this.lining);

    const em = this.edgeMat = new THREE.MeshStandardMaterial({ bumpScale: 0.5, roughness: 0.92, side: THREE.DoubleSide });
    this.blocks = [1, -1].map(d => { const geo = new THREE.BufferGeometry(); const m = new THREE.Mesh(geo, em); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; (d > 0 ? g : this.turned).add(m); return m; }); this.initBlocks();

    this.under = [0, 1].map(s => [0, 1, 2].map(k => { const l = this.leaf(rim); l[s ? 'front' : 'back'].visible = false; l.group.position.set((s ? -1 : 1) * [0.004, 0.008, -0.004][k], 0, [0.003, -0.004, 0.002][k]); l.group.rotation.y = [0.001, -0.0014, 0.001][k]; l.front.castShadow = false; (s ? this.turned : g).add(l.group); return l; }));
    this.rightPage = this.leaf(); this.leftPage = this.leaf(); g.add(this.rightPage.group); this.turned.add(this.leftPage.group);
    this.rightPage.back.visible = false; this.leftPage.front.visible = false; this.rightPage.front.castShadow = false; this.leftPage.back.castShadow = false;
    this.pool = Array.from({ length: 4 }, () => { const l = this.leaf(); l.group.visible = false; g.add(l.group); return l; });

    // Soft contact shade where the boards press on the desk.
    const sc = document.createElement('canvas'); sc.width = sc.height = 256; { const s1 = document.createElement('canvas'); s1.width = s1.height = 14; const a = s1.getContext('2d'); a.fillStyle = '#000'; a.fillRect(3, 3, 8, 8); const q = sc.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(s1, 0, 0, 256, 256); }
    const st = canvasTexture(sc, 1); this.shade = [1, -1].map(d => { const m = new THREE.Mesh(new THREE.PlaneGeometry(WB * 1.52, HB * 1.52).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false, opacity: 0.8 })); m.position.set(d * WB / 2, 0.003 + (d > 0 ? 0 : 0.001), 0); g.add(m); return m; });

    // Ribbon: comes out of the gutter at the foot and lies across the desk.
    const pts = [[0.05, 0.16, H / 2 - 0.5], [0.05, 0.19, H / 2 - 0.02], [0.06, 0.17, H / 2 + 0.09], [0.13, 0.045, H / 2 + 0.14], [0.27, 0.014, H / 2 + 0.19], [0.48, 0.012, H / 2 + 0.215], [0.72, 0.013, H / 2 + 0.19], [0.95, 0.014, H / 2 + 0.22]].map(p => new THREE.Vector3(...p));
    const curve = new THREE.CatmullRomCurve3(pts), rn = 60, rw = 0.042, rp = [], ru = [], ri = [];
    for (let i = 0; i <= rn; i++) { const q = curve.getPointAt(i / rn), t = curve.getTangentAt(i / rn), s = new THREE.Vector3(t.z, 0, -t.x).normalize(); for (const e of [-1, 0, 1]) { const v = i === rn ? (e ? 0.05 : -0.05) : 0; rp.push(q.x + s.x * e * rw + t.x * v, q.y + (e ? 0 : 0.006), q.z + s.z * e * rw + t.z * v); ru.push((e + 1) / 2, i / rn * 14); } if (i < rn) for (const e of [0, 1]) { const a = i * 3 + e; ri.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); } }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2)); rg.setIndex(ri); rg.computeVertexNormals();
    const wc = document.createElement('canvas'); wc.width = wc.height = 64; const w = wc.getContext('2d'), R = rng(3); for (let y = 0; y < 64; y += 2) for (let x = 0; x < 64; x += 2) { const v = 255 * (((x + y) / 2) % 2 ? 0.82 : 1) * (0.85 + R() * 0.15) * (x < 5 || x > 58 ? 0.7 : 1) | 0; w.fillStyle = `rgb(${v},${v},${v})`; w.fillRect(x, y, 2, 2); }
    const wt = canvasTexture(wc, 4); wt.wrapT = THREE.RepeatWrapping;
    this.ribbon = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ map: wt, bumpMap: wt, bumpScale: 0.6, roughness: 0.55, side: THREE.DoubleSide })); this.ribbon.castShadow = this.ribbon.receiveShadow = true; g.add(this.ribbon);
  }

  // Everything that differs between the white and the black book.
  setTheme(theme, blank, end) {
    const d = theme === 'dark', k = this.skins[theme] ??= (() => { const e = canvasTexture(pageEdges(d), this.baker.aniso); e.wrapS = e.wrapT = THREE.RepeatWrapping; return { back: this.baker.surface('cloth', 1024, 1440, { depth: 2.2, seed: 4, dark: d }).maps, edge: e, end: canvasTexture(endpaper(d, end), this.baker.aniso) }; })();
    this.theme = theme; for (const l of [this.rightPage, this.leftPage, ...this.pool, ...this.under.flat()]) for (const m of [l.front, l.back]) if (!m.face || m.face === this.blank) { m.face = blank; m.material.map = blank.map; } this.blank = blank;
    Object.assign(this.back, k.back); this.edgeMat.map = this.edgeMat.bumpMap = this.edgeMat.emissiveMap = k.edge; this.edgeMat.emissive.setScalar(d ? 0.12 : 0.2); this.lining.material.color.set(d ? 0x1c1c1c : 0xcfccc6); this.endMat.map = k.end; this.ribbon.material.color.set(d ? 0xbdbab3 : 0x2b2a29); for (const m of [this.back, this.edgeMat, this.endMat]) m.needsUpdate = true;
    this.u.uThrough.value = d ? 0 : 0.055; this.u.uPaper.value = d ? 0.01 : 0.83; this.u.uInk.value = d ? -0.25 : 0.7; this.u.uGutter.value = d ? 0.72 : 0.5; for (const s of this.shade) s.material.userData.k = d ? 1 : 0.62; this.settled = false; this.bind();
  }
  setTitle(title, author, art) { this.title = title; this.author = author; this.art = art; this.bind(); }
  bind() { // presses the title and drawing into the cloth
    const d = this.theme === 'dark', put = (m, die, w, h, cells) => { const tool = canvasTexture(die, 4, false), s = this.baker.surface('cloth', w, h, { depth: 2.2, seed: 4, dark: d, tool, cells }); m.userData.own?.dispose(); m.userData.own = s; Object.assign(m, s.maps); m.needsUpdate = true; tool.dispose(); };
    put(this.cover, dieCover(this.title, this.author, this.art), 1024, 1440); put(this.spineMat, dieSpine(this.title), 256, 1440, [30, 208]);
  }

  initBlocks() {
    this.BL = 7; this.BZ = 14; this.jit = Array.from({ length: (this.BL + 1) * (this.BZ + 1) }, (_, i) => rng(i + 1)());
    for (const m of this.blocks) {
      const nF = (this.BL + 1) * (this.BZ + 1), nS = (N + 1) * 2, nW = (this.BZ + 1) * 2, total = nF + nS * 2 + nS + nW, ix = [];
      for (let l = 0; l < this.BL; l++) for (let z = 0; z < this.BZ; z++) { const a = l * (this.BZ + 1) + z, b = a + 1, c = a + this.BZ + 1; ix.push(a, b, c, b, c + 1, c); }
      for (let s = 0; s < 3; s++) for (let i = 0; i < N; i++) { const a = nF + s * nS + i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      for (let z = 0; z < this.BZ; z++) { const a = nF + nS * 3 + z * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      m.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(total * 3), 3)); m.geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(total * 2), 2)); m.geometry.setIndex(ix);
    }
  }
  shapeBlock(m, th, T, dir, root, o) {
    m.visible = T > 0.012; if (!m.visible) return;
    const p = m.geometry.attributes.position.array, uv = m.geometry.attributes.uv.array; let k = 0, q = 0; const z0 = H / 2 - 0.004, top = [[0, root - 0.012]];
    for (let i = 1; i <= N; i++) { const ds = (S[i] - S[i - 1]) * 0.991, [x, y] = top[i - 1]; top.push([x + Math.cos(th[i]) * ds, y + Math.sin(th[i]) * ds]); }
    const v = (x, y, z, a, b) => { p[k++] = x * dir; p[k++] = y; p[k++] = z; uv[q++] = a; uv[q++] = b; };
    const [ex, ey] = top[N], base = BT + 0.004, foot = x => x < 0.088 ? base - 0.056 * o : base; // by the gutter there is no board underneath, so the pages reach down to the spine
    for (let l = 0; l <= this.BL; l++) for (let z = 0; z <= this.BZ; z++) { const f = l / this.BL, zz = (z / this.BZ * 2 - 1) * z0; v(ex + f * T * 0.05 + (this.jit[l * (this.BZ + 1) + z] - 0.5) * 0.004, lerp(ey, base, f), zz, zz * 0.7, f * T * 2.6); }
    for (const s of [-1, 1]) for (let i = 0; i <= N; i++) { const [x, y] = top[i]; v(x, y, s * z0, x * 0.7, 0); v(x + (x / W) * T * 0.05, foot(x), s * z0, x * 0.7, T * 2.6); }
    for (let i = 0; i <= N; i++) { const [x, y] = top[i]; v(x, y, -z0, x, 0); v(x, y, z0, x, 0.001); }
    for (let z = 0; z <= this.BZ; z++) { const zz = (z / this.BZ * 2 - 1) * z0; v(0, top[0][1], zz, zz * 0.7, 0); v(0, foot(0), zz, zz * 0.7, (top[0][1] - foot(0)) * 2.6); } // the bound side, seen when the book lies open near its start or end
    for (const a of ['position', 'uv']) m.geometry.attributes[a].needsUpdate = true; m.geometry.computeVertexNormals();
  }

  // Resting slope of each side: steep out of the gutter, a soft crown, then flat.
  rest(T, o, root) {
    const th = new Float32Array(N + 1), hump = 0.055 * o; let y = root;
    const h = u => lerp(root, BT + T, 1 - Math.exp(-u * 11)) + hump * (1 - Math.exp(-u * 11)) * Math.exp(-u * 3.4) * 1.5;
    for (let i = 1; i <= N; i++) { const ds = S[i] - S[i - 1], dy = clamp(h(S[i] / W) - y, -0.94 * ds, 0.94 * ds); th[i] = Math.asin(dy / ds); y += dy; }
    return th;
  }
  get busy() { return this.flights.length > 0 || Math.abs(this.open - this.openTarget) > 0.001; }

  // Starts a turn. dir 1 lifts the right-hand leaf, -1 brings the left one back.
  // A held leaf follows the hand until it is let go.
  turn(dir, faces, held = null) {
    const F = this.flights, home = dir > 0 ? 0 : 1, f = dir > 0 ? F.find(f => f.to === 0) : F.findLast(f => f.to === 1);
    for (const q of F) if (q.held && q !== f) this.release(q, false);
    if (f) { if (held) { f.held = true; Object.assign(f, held); } else { if (f.held) this.release(f, true); f.to = 1 - home; } return f; }
    const leaf = this.pool.find(l => !l.group.visible); if (!leaf) return null; const { front, back, under } = faces; leaf.group.visible = true; this.dress(leaf, front, false); this.dress(leaf, back, true);
    const fl = { leaf, dir, t: home, to: held ? home : 1 - home, lead: 1 - home, front, back, row: 1, held: !!held, want: home, ...held };
    if (dir > 0) { F.push(fl); this.dress(this.rightPage, under, false); } else { F.unshift(fl); this.setLeft(under); } return fl;
  }
  // Where the free edge of a leaf is at time t, and the time that brings it to
  // the hand. `short` says whether a point of the edge has yet to get there.
  edge(t, lead) { let x = 0, y = this.root; for (let i = 1; i <= N; i++) { const u = (S[i] + S[i - 1]) / 2 / W, q = smooth(clamp(t * 1.62 - 0.62 * (lead * (1 - u) + (1 - lead) * u))), a = lerp(this.thR[i], Math.PI - this.thL[i], q), d = S[i] - S[i - 1]; x += Math.cos(a) * d; y += Math.sin(a) * d; } return [x, y]; }
  reach(f, short) { let a = 0, b = 1; for (let k = 0; k < 13; k++) { const m = (a + b) / 2; if (short(...this.edge(m, f.dir > 0 ? 1 : 0))) a = m; else b = m; } return (a + b) / 2; }
  release(f, over) { if (!f.held) return; f.held = false; let a = 0, b = 1; for (let k = 0; k < 16; k++) { const m = (a + b) / 2; if (ease(m) < f.t) a = m; else b = m; } f.t = (a + b) / 2; f.to = over ? +(f.dir > 0) : +(f.dir < 0); }
  letGo() { for (const f of this.flights) this.release(f, false); }
  setLeft(face) { this.settled = false; this.leftFace = face; this.dress(this.leftPage, face, true); }
  setSpread(left, right) { this.settled = false; for (const f of this.flights) f.leaf.group.visible = false; this.flights = []; this.setLeft(left); this.dress(this.rightPage, right, false); }

  update(dt) {
    this.refresh();
    this.open = this.openTarget > this.open ? Math.min(this.openTarget, this.open + dt / 1.9) : Math.max(this.openTarget, this.open - dt / 1.6);
    const o = smooth(this.open);
    const tl = this.progress <= 0 ? 0 : THICK * (0.28 + 0.44 * this.progress); const T0 = this.TL;
    // Before the first left-hand page has landed, its stack rises only beneath the falling leaf.
    if (!this.leftFace) this.TL = this.flights.length ? THICK * 0.28 * smooth(clamp((this.flights[0].t - 0.72) / 0.28)) : 0;
    else if (this.open === 0) this.TL = tl; // out of sight, so it need not settle
    else { this.TL = damp(this.TL, tl, 4, dt); if (Math.abs(this.TL - tl) < 0.0004) this.TL = tl; }
    this.moving = this.TL !== T0 || this.open !== this.openTarget || this.flights.length > 0; if (!this.moving && this.settled) return; this.settled = !this.moving; this.TR = THICK - this.TL;
    this.root = BT + lerp(this.TR, 0.4 * Math.min(this.TL, this.TR) + 0.8 * Math.abs(this.TR - this.TL), o);
    this.rootL = lerp(BT + this.TL, this.root, o); this.thR = this.rest(this.TR, o, this.root); this.thL = this.rest(this.TL, o, this.rootL);

    // Cover: right board slides out as the spine lays flat beneath the gutter.
    const xr = lerp(-0.05, 0.09, o), a = lerp(Math.PI / 2, Math.PI, o), Ls = lerp(THICK + 0.035, 0.18, o);
    this.right.position.set(xr, 0, 0); const px = xr + Math.cos(a) * Ls, py = BT + Math.sin(a) * Ls; this.left.position.set(px, py, 0); this.left.rotation.z = smooth(clamp(this.open * 1.04)) * Math.PI;
    { const t = this.left.rotation.z, k = lerp(0.05, -0.09, o), g = -0.035 * (1 - o), c = Math.cos(t), s = Math.sin(t); this.turned.rotation.z = t - Math.PI; this.turned.position.set(px + c * k - s * g - s * BT, py + s * k + c * g + c * BT, 0); } // lies on the inside of the cover
    this.shade[0].position.x = xr + WB / 2; this.shade[1].position.x = px - WB / 2; this.shade[0].material.opacity = this.shade[0].material.userData.k ?? 0.6; this.shade[1].material.opacity = this.shade[0].material.opacity * clamp(o * 3 - 2); this.shade[1].visible = o > 0.67;
    { const p = this.spine.geometry.attributes.position, A = [xr + 0.03, 0.012], la = this.left.rotation.z, B = [px + Math.cos(la) * 0.03 - Math.sin(la) * (BT - 0.012), py + Math.sin(la) * 0.03 + Math.cos(la) * (BT - 0.012)], dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy) || 1, bulge = lerp(0.055, 0.0, o);
      for (let j = 0; j <= this.SV; j++) { const v = j / this.SV; for (let i = 0; i <= this.SU; i++) { const u = i / this.SU, s = Math.sin(Math.PI * u), k = bulge * Math.sqrt(s); p.setXYZ(j * (this.SU + 1) + i, A[0] + dx * u - dy / l * k, Math.max(0.006, A[1] + dy * u + dx / l * k), (v - 0.5) * (HB - 0.02)); } }
      p.needsUpdate = true; this.spine.geometry.computeVertexNormals(); }

    this.shapeBlock(this.blocks[0], this.thR, this.TR, 1, this.root, o); this.shapeBlock(this.blocks[1], this.thL, this.TL, -1, this.rootL, o);
    this.under.forEach((set, s) => set.forEach((l, k) => { l.group.visible = (s ? this.leftFace && this.TL : this.TR) > 0.03; if (l.group.visible) l.shape(this, s, 1, -0.0035 * (k + 1)); }));
    this.rightPage.shape(this, 0); this.leftPage.group.visible = !!this.leftFace; if (this.leftFace) this.leftPage.shape(this, 1);
    const F = this.flights, n = F.length;
    F.forEach((f, i) => {
      let e; const glow = f.leaf.front.material.userData.u.uGlow; f.row = damp(f.row, f.held ? f.wantRow ?? 1 : 1, 8, dt);
      if (f.held) { e = f.t = damp(f.t, f.want, 17, dt); f.lead = damp(f.lead, f.dir > 0 ? 1 : 0, 7, dt); }
      else { f.t = f.to ? Math.min(1, f.t + dt * this.speed) : Math.max(0, f.t - dt * this.speed); f.lead = damp(f.lead, f.to, 7, dt); e = ease(f.t); }
      glow.value = f.leaf.back.material.userData.u.uGlow.value = Math.min(1, Math.sin(Math.PI * e) * 3); f.leaf.shape(this, e, f.lead, 0.004 + 0.003 * lerp(n - i, i + 1, e), f.row);
    });
    while (F.length && !F[0].held && F[0].to === 1 && F[0].t === 1) { const f = F.shift(); this.setLeft(f.back); f.leaf.group.visible = false; if (this.leftPage) { this.leftPage.group.visible = true; this.leftPage.shape(this, 1); } }
    while (F.length && !F.at(-1).held && F.at(-1).to === 0 && F.at(-1).t === 0) { const f = F.pop(); this.dress(this.rightPage, f.front, false); f.leaf.group.visible = false; }
  }
}
