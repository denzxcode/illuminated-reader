// The physical book: boards, spine, brass, page blocks and the curling leaves.
import * as THREE from 'three';
import { toolCover, toolCorner, pageEdges, canvasTexture } from './textures.js';
import { PW, PH, rng } from './illuminate.js';

export const W = 2.1, H = W * PH / PW, BT = 0.085;          // leaf size, board thickness
const WB = W + 0.13, HB = H + 0.2, THICK = 0.42;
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
      const m = new THREE.Mesh(g, mats[+back]); m.frustumCulled = false; m.receiveShadow = true; m.castShadow = !back; return m;
    };
    this.front = mk(false); this.back = mk(true); this.group = new THREE.Group(); this.group.add(this.front, this.back);
  }
  // t runs from 0 (lying right) to 1 (lying left). The free edge leads and the
  // root follows, so the sheet rolls over in a travelling curl.
  shape(b, t, lead = 1, eps = 0) {
    const p = this.pos.array, L = 0.62; let k = 0;
    const flying = t > 0 && t < 1, arc = Math.sin(Math.PI * t);
    for (let j = 0; j <= M; j++) {
      const v = j / M, z = (v - 0.5) * H, tv = clamp(t + (flying ? 0.13 * (v - 0.45) * arc : 0));
      let x = 0, y = b.root + eps;
      p[k++] = 0; p[k++] = y; p[k++] = z;
      for (let i = 1; i <= N; i++) {
        const u = (S[i] + S[i - 1]) / 2 / W, off = L * (lead * (1 - u) + (1 - lead) * u);
        const q = smooth(clamp(tv * (1 + L) - off)), th = lerp(b.thR[i], Math.PI - b.thL[i], q), ds = S[i] - S[i - 1];
        x += Math.cos(th) * ds; y += Math.sin(th) * ds;
        const uu = S[i] / W, cv = 2 * v - 1;
        p[k++] = x; p[k++] = y + 0.03 * uu ** 3 * cv ** 4 + (0.004 * Math.sin(v * 9 + 1) * uu); p[k++] = z;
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

export class Book {
  constructor(baker, blank) {
    this.baker = baker; this.group = new THREE.Group();
    this.open = 0; this.openTarget = 0; this.progress = 0; this.TL = 0; this.TR = THICK; this.flights = []; this.speed = 1 / 1.25;
    const surf = (n, w, h, o) => new THREE.MeshStandardMaterial(baker.surface(n, w, h, o));
    this.paperNormal = baker.normals('parchment', 512, 712, { depth: 1.1 });
    this.blankFaces = blank;                                   // [recto, verso] {map, orm}
    this.leather = surf('leather', 1024, 1440, { depth: 2.6, seed: 4 });
    this.cover = surf('leather', 1024, 1440, { depth: 2.6, seed: 4 });
    const brass = surf('brass', 512, 512, { depth: 2.2, tool: canvasTexture(toolCorner(), 4, false) });
    const marble = surf('marble', 1024, 1440, { depth: 1 });
    this.brass = brass; this.build(brass, marble);
    this.update(0);
  }
  material(face, back) {
    const m = new THREE.MeshStandardMaterial({ map: face.map, metalnessMap: face.orm, roughnessMap: face.orm, metalness: 0.94, roughness: 1, normalMap: this.paperNormal, normalScale: new THREE.Vector2(0.35, 0.35), alphaTest: 0.5, alphaToCoverage: true, side: back ? THREE.BackSide : THREE.FrontSide, shadowSide: THREE.DoubleSide, envMapIntensity: 1 });
    // Favour the sharper mip level: lettering matters more than shimmer here.
    m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D( map, vMapUv, -0.8 );'); }; m.customProgramCacheKey = () => 'leaf';
    return m;
  }
  leaf(ix) { return new Leaf([this.material(this.blankFaces[0], false), this.material(this.blankFaces[1], true)], ix); }
  dress(leaf, face, back) { const m = (back ? leaf.back : leaf.front).material; face ||= this.blankFaces[+back]; m.map = face.map; m.metalnessMap = m.roughnessMap = face.orm; }

  build(brass, marble) {
    const g = this.group;
    const rr = (w, h, r) => { const s = new THREE.Shape(), y = h / 2; s.moveTo(0, -y); s.lineTo(w - r, -y); s.quadraticCurveTo(w, -y, w, -y + r); s.lineTo(w, y - r); s.quadraticCurveTo(w, y, w - r, y); s.lineTo(0, y); s.closePath(); return s; };
    const board = outer => {
      const b = 0.022, geo = new THREE.ExtrudeGeometry(rr(WB - b, HB - 2 * b, 0.07), { depth: BT - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 4, curveSegments: 8 }).rotateX(-Math.PI / 2).translate(0, b, 0);
      const p = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, clamp((p.getX(i) + p.getY(i) * 0.7) / WB, 0, 1.05), 0.5 - (p.getZ(i) + p.getY(i) * 0.7) / HB);
      const m = new THREE.Mesh(geo, outer); m.castShadow = m.receiveShadow = true; return m;
    };
    this.right = new THREE.Group(); this.left = new THREE.Group(); g.add(this.right, this.left);
    this.right.add(board(this.leather)); this.left.add(board(this.cover));
    const paste = up => { const m = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.02, H - 0.04).rotateX(up ? -Math.PI / 2 : Math.PI / 2), marble); m.position.set(W / 2 + 0.03, up ? BT + 0.003 : -0.003, 0); m.receiveShadow = true; return m; };
    this.right.add(paste(true)); this.left.add(paste(false));

    // Brass corners sleeve the board, so they show inside and out.
    const c = 0.46, sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(-c, 0); sh.quadraticCurveTo(-c * 0.94, c * 0.2, -c * 0.72, c * 0.2); sh.quadraticCurveTo(-c * 0.5, c * 0.22, -c * 0.47, c * 0.47); sh.quadraticCurveTo(-c * 0.22, c * 0.5, -c * 0.2, c * 0.72); sh.quadraticCurveTo(-c * 0.2, c * 0.94, 0, c); sh.closePath();
    const cg = new THREE.ExtrudeGeometry(sh, { depth: BT + 0.012, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3, curveSegments: 10 }).rotateX(-Math.PI / 2);
    { const p = cg.attributes.position, uv = cg.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, 1 + (p.getX(i) - p.getY(i)) / c, -(p.getZ(i) + p.getY(i)) / c); }
    const stud = new THREE.SphereGeometry(0.034, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1);
    const corner = flip => {
      const q = new THREE.Group(), geo = flip ? cg.clone().scale(1, 1, -1) : cg;
      if (flip) { const ix = geo.index, a = geo.attributes; if (!ix) for (const k in a) { const arr = a[k].array, n = a[k].itemSize; for (let i = 0; i < a[k].count; i += 3) for (let e = 0; e < n; e++) { const t = arr[(i + 1) * n + e]; arr[(i + 1) * n + e] = arr[(i + 2) * n + e]; arr[(i + 2) * n + e] = t; } } geo.computeVertexNormals(); }
      const m = new THREE.Mesh(geo, brass); m.castShadow = m.receiveShadow = true; q.add(m);
      for (const [x, z] of [[-0.075, 0.075], [-0.36, 0.05], [-0.05, 0.36]]) for (const s of [1, -1]) { const d = new THREE.Mesh(stud, brass); d.position.set(x, s > 0 ? BT + 0.022 : -0.01, flip ? z : -z); d.scale.y = s; q.add(d); }
      return q;
    };
    for (const side of [this.right, this.left]) for (const flip of [false, true]) { const q = corner(flip); q.position.set(WB + 0.012, -0.006, (HB / 2 + 0.012) * (flip ? -1 : 1)); side.add(q); }
    // Fore-edge clasp plates.
    const plate = new THREE.ExtrudeGeometry(rr(0.34, 0.2, 0.09), { depth: BT + 0.014, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 }).rotateX(-Math.PI / 2);
    { const p = plate.attributes.position, uv = plate.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) * 1.4, 0.72 - p.getZ(i) * 1.6); }
    for (const side of [this.right, this.left]) for (const z of [-0.72, 0.72]) { const m = new THREE.Mesh(plate, brass); m.position.set(WB - 0.27, -0.007, z); m.castShadow = true; const d = new THREE.Mesh(stud, brass); d.position.set(WB - 0.2, BT + 0.02, z); const e = d.clone(); e.scale.y = -1; e.position.y = -0.01; side.add(m, d, e); }

    // Spine: a leather strip with raised bands, reshaped as the cover opens.
    this.SU = 14; this.SV = 90; const sg = new THREE.PlaneGeometry(1, 1, this.SU, this.SV); this.spine = new THREE.Mesh(sg, this.leather.clone()); this.spine.material.side = THREE.DoubleSide; this.spine.castShadow = this.spine.receiveShadow = true; this.spine.frustumCulled = false; g.add(this.spine);

    const et = canvasTexture(pageEdges(), this.baker.aniso); et.wrapS = et.wrapT = THREE.RepeatWrapping;
    const em = new THREE.MeshStandardMaterial({ map: et, bumpMap: et, bumpScale: 0.6, roughness: 0.9, side: THREE.DoubleSide });
    this.blocks = [1, -1].map(() => { const geo = new THREE.BufferGeometry(); const m = new THREE.Mesh(geo, em); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; g.add(m); return m; }); this.initBlocks();

    this.under = [0, 1].map(s => [0, 1, 2].map(k => { const l = this.leaf(rim); l[s ? 'front' : 'back'].visible = false; l.group.position.set((s ? -1 : 1) * [0.016, 0.03, -0.012][k], 0, [0.014, -0.016, 0.006][k]); l.group.rotation.y = [0.004, -0.005, 0.003][k]; l.front.castShadow = false; g.add(l.group); return l; }));
    this.rightPage = this.leaf(); this.leftPage = this.leaf(); g.add(this.rightPage.group, this.leftPage.group);
    this.rightPage.back.visible = false; this.leftPage.front.visible = false; this.rightPage.front.castShadow = false; this.leftPage.back.castShadow = false;
    this.pool = Array.from({ length: 4 }, () => { const l = this.leaf(); l.group.visible = false; g.add(l.group); return l; });

    // Soft contact shade where the boards press on the desk.
    const sc = document.createElement('canvas'); sc.width = sc.height = 256; const q2 = sc.getContext('2d'); q2.filter = 'blur(17px)'; q2.fillStyle = 'rgba(0,0,0,.95)'; q2.fillRect(44, 44, 168, 168);
    const st = canvasTexture(sc, 1); this.shade = [1, -1].map(d => { const m = new THREE.Mesh(new THREE.PlaneGeometry(WB * 1.52, HB * 1.52).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false, opacity: 0.8 })); m.position.set(d * WB / 2, 0.003 + (d > 0 ? 0 : 0.001), 0); g.add(m); return m; });

    // Ribbon: comes out of the gutter at the foot and lies across the desk.
    const pts = [[0.05, 0.16, H / 2 - 0.5], [0.05, 0.19, H / 2 - 0.02], [0.06, 0.17, H / 2 + 0.09], [0.09, 0.045, H / 2 + 0.25], [0.17, 0.014, H / 2 + 0.5], [0.33, 0.012, H / 2 + 0.78], [0.36, 0.014, H / 2 + 1.02]].map(p => new THREE.Vector3(...p));
    const curve = new THREE.CatmullRomCurve3(pts), rn = 60, rw = 0.052, rp = [], ru = [], ri = [];
    for (let i = 0; i <= rn; i++) { const q = curve.getPointAt(i / rn), t = curve.getTangentAt(i / rn), s = new THREE.Vector3(t.z, 0, -t.x).normalize(); for (const e of [-1, 0, 1]) { rp.push(q.x + s.x * e * rw, q.y + (e ? 0 : 0.006), q.z + s.z * e * rw + (i === rn ? (e ? 0.05 : -0.05) : 0)); ru.push((e + 1) / 2, i / rn * 14); } if (i < rn) for (const e of [0, 1]) { const a = i * 3 + e; ri.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); } }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2)); rg.setIndex(ri); rg.computeVertexNormals();
    const wc = document.createElement('canvas'); wc.width = wc.height = 64; const w = wc.getContext('2d'), R = rng(3); for (let y = 0; y < 64; y += 2) for (let x = 0; x < 64; x += 2) { const v = ((x + y) / 2) % 2 ? 0.82 : 1, k = v * (0.85 + R() * 0.15), edge = x < 5 || x > 58 ? 0.6 : 1; w.fillStyle = `rgb(${150 * k * edge},${26 * k * edge},${24 * k * edge})`; w.fillRect(x, y, 2, 2); }
    const wt = canvasTexture(wc, 4); wt.wrapT = THREE.RepeatWrapping;
    const ribbon = new THREE.Mesh(rg, new THREE.MeshPhysicalMaterial({ map: wt, bumpMap: wt, bumpScale: 0.8, roughness: 0.62, sheen: 0.7, sheenColor: 0xc05040, side: THREE.DoubleSide })); ribbon.castShadow = ribbon.receiveShadow = true; g.add(ribbon);
  }

  setTitle(title) {
    const tool = canvasTexture(toolCover(title), 4, false), s = this.baker.surface('leather', 1024, 1440, { depth: 2.6, seed: 4, tool });
    const m = this.cover; for (const k of ['map', 'normalMap', 'roughnessMap']) m[k]?.dispose(); Object.assign(m, s); m.needsUpdate = true; tool.dispose();
  }

  initBlocks() {
    this.BL = 7; this.BZ = 14; this.jit = Array.from({ length: (this.BL + 1) * (this.BZ + 1) }, (_, i) => rng(i + 1)());
    for (const m of this.blocks) {
      const nF = (this.BL + 1) * (this.BZ + 1), nS = (N + 1) * 2, total = nF + nS * 2 + nS, ix = [];
      for (let l = 0; l < this.BL; l++) for (let z = 0; z < this.BZ; z++) { const a = l * (this.BZ + 1) + z, b = a + 1, c = a + this.BZ + 1; ix.push(a, b, c, b, c + 1, c); }
      for (let s = 0; s < 3; s++) for (let i = 0; i < N; i++) { const a = nF + s * nS + i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      m.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(total * 3), 3)); m.geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(total * 2), 2)); m.geometry.setIndex(ix);
    }
  }
  shapeBlock(m, th, T, dir) {
    m.visible = T > 0.012; if (!m.visible) return;
    const p = m.geometry.attributes.position.array, uv = m.geometry.attributes.uv.array; let k = 0, q = 0; const z0 = H / 2 - 0.022, top = [[0, this.root - 0.012]];
    for (let i = 1; i <= N; i++) { const ds = (S[i] - S[i - 1]) * 0.991, [x, y] = top[i - 1]; top.push([x + Math.cos(th[i]) * ds, y + Math.sin(th[i]) * ds]); }
    const v = (x, y, z, a, b) => { p[k++] = x * dir; p[k++] = y; p[k++] = z; uv[q++] = a; uv[q++] = b; };
    const [ex, ey] = top[N], base = BT + 0.004;
    for (let l = 0; l <= this.BL; l++) for (let z = 0; z <= this.BZ; z++) { const f = l / this.BL, zz = (z / this.BZ * 2 - 1) * z0; v(ex + f * T * 0.09 + (this.jit[l * (this.BZ + 1) + z] - 0.5) * 0.012, lerp(ey, base, f), zz, zz * 0.7, f * T * 2.6); }
    for (const s of [-1, 1]) for (let i = 0; i <= N; i++) { const [x, y] = top[i]; v(x, y, s * z0, x * 0.7, 0); v(x + (x / W) * T * 0.09, base, s * z0, x * 0.7, T * 2.6); }
    for (let i = 0; i <= N; i++) { const [x, y] = top[i]; v(x, y, -z0, x, 0); v(x, y, z0, x, 0.001); }
    for (const a of ['position', 'uv']) m.geometry.attributes[a].needsUpdate = true; m.geometry.computeVertexNormals();
  }

  // Resting slope of each side: steep out of the gutter, a soft crown, then flat.
  rest(T, o) {
    const th = new Float32Array(N + 1), hump = 0.055 * o; let y = this.root;
    const h = u => lerp(this.root, BT + T, 1 - Math.exp(-u * 11)) + hump * (1 - Math.exp(-u * 11)) * Math.exp(-u * 3.4) * 1.5;
    for (let i = 1; i <= N; i++) { const ds = S[i] - S[i - 1], dy = clamp(h(S[i] / W) - y, -0.94 * ds, 0.94 * ds); th[i] = Math.asin(dy / ds); y += dy; }
    return th;
  }
  get busy() { return this.flights.length > 0 || Math.abs(this.open - this.openTarget) > 0.001; }

  // Starts a turn. dir 1 lifts the right-hand leaf, -1 brings the left one back.
  turn(dir, { front, back, under }) {
    const F = this.flights;
    if (dir > 0) { const f = F.find(f => f.to === 0); if (f) { f.to = 1; return; } }
    else { const f = F.findLast(f => f.to === 1); if (f) { f.to = 0; return; } }
    const leaf = this.pool.find(l => !l.group.visible); leaf.group.visible = true; this.dress(leaf, front, false); this.dress(leaf, back, true);
    const fl = { leaf, t: dir > 0 ? 0 : 1, to: dir > 0 ? 1 : 0, lead: dir > 0 ? 1 : 0, front, back };
    if (dir > 0) { F.push(fl); this.dress(this.rightPage, under, false); } else { F.unshift(fl); this.setLeft(under); }
  }
  setLeft(face) { this.settled = false; this.leftFace = face; this.dress(this.leftPage, face, true); }
  setSpread(left, right) { this.settled = false; for (const f of this.flights) f.leaf.group.visible = false; this.flights = []; this.setLeft(left); this.dress(this.rightPage, right, false); }

  update(dt) {
    this.open = this.openTarget > this.open ? Math.min(this.openTarget, this.open + dt / 1.9) : Math.max(this.openTarget, this.open - dt / 1.6);
    const o = smooth(this.open);
    const tl = this.progress <= 0 ? 0 : THICK * (0.28 + 0.44 * this.progress); const T0 = this.TL;
    // Before the first left-hand page has landed, its stack rises only beneath the falling leaf.
    if (!this.leftFace) this.TL = this.flights.length ? THICK * 0.28 * smooth(clamp((this.flights[0].t - 0.72) / 0.28)) : 0;
    else { this.TL = damp(this.TL, tl, 4, dt); if (Math.abs(this.TL - tl) < 0.0004) this.TL = tl; }
    this.moving = this.TL !== T0 || this.open !== this.openTarget || this.flights.length > 0; if (!this.moving && this.settled) return; this.settled = !this.moving; this.TR = THICK - this.TL;
    this.root = BT + lerp(this.TR, 0.4 * Math.min(this.TL, this.TR) + 0.8 * Math.abs(this.TR - this.TL), o);
    this.thR = this.rest(this.TR, o); this.thL = this.rest(this.TL, o);

    // Cover: right board slides out as the spine lays flat beneath the gutter.
    const xr = lerp(-0.05, 0.09, o), a = lerp(Math.PI / 2, Math.PI, o), Ls = lerp(THICK + 0.035, 0.18, o);
    this.right.position.set(xr, 0, 0); const px = xr + Math.cos(a) * Ls, py = BT + Math.sin(a) * Ls; this.left.position.set(px, py, 0); this.left.rotation.z = smooth(clamp(this.open * 1.04)) * Math.PI;
    this.shade[0].position.x = xr + WB / 2; this.shade[1].position.x = px - WB / 2; this.shade[1].material.opacity = 0.8 * clamp(o * 3 - 2); this.shade[1].visible = o > 0.67;
    { const p = this.spine.geometry.attributes.position, A = [xr + 0.03, 0.012], la = this.left.rotation.z, B = [px + Math.cos(la) * 0.03 - Math.sin(la) * (BT - 0.012), py + Math.sin(la) * 0.03 + Math.cos(la) * (BT - 0.012)], dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy) || 1, bulge = lerp(0.13, 0.0, o);
      for (let j = 0; j <= this.SV; j++) { const v = j / this.SV, band = Math.max(0, ...[0.12, 0.31, 0.5, 0.69, 0.88].map(c => 1 - ((v - c) / 0.014) ** 2)); for (let i = 0; i <= this.SU; i++) { const u = i / this.SU, s = Math.sin(Math.PI * u), k = (bulge + band * 0.035 * (1 - o)) * Math.sqrt(s); p.setXYZ(j * (this.SU + 1) + i, A[0] + dx * u - dy / l * k, Math.max(0.006, A[1] + dy * u + dx / l * k), (v - 0.5) * (HB - 0.02)); } }
      p.needsUpdate = true; this.spine.geometry.computeVertexNormals(); }

    this.shapeBlock(this.blocks[0], this.thR, this.TR, 1); this.shapeBlock(this.blocks[1], this.thL, this.TL, -1);
    this.under.forEach((set, s) => set.forEach((l, k) => { l.group.visible = (s ? this.leftFace && this.TL : this.TR) > 0.03; if (l.group.visible) l.shape(this, s, 1, -0.0035 * (k + 1)); }));
    this.rightPage.shape(this, 0); this.leftPage.group.visible = !!this.leftFace; if (this.leftFace) this.leftPage.shape(this, 1);
    const F = this.flights, n = F.length;
    F.forEach((f, i) => {
      f.t = f.to ? Math.min(1, f.t + dt * this.speed) : Math.max(0, f.t - dt * this.speed); f.lead = damp(f.lead, f.to, 7, dt);
      const e = lerp(f.t, smooth(f.t), 0.75); f.leaf.shape(this, e, f.lead, 0.004 + 0.003 * lerp(n - i, i + 1, e));
    });
    while (F.length && F[0].to === 1 && F[0].t === 1) { const f = F.shift(); this.setLeft(f.back); f.leaf.group.visible = false; if (this.leftPage) { this.leftPage.group.visible = true; this.leftPage.shape(this, 1); } }
    while (F.length && F.at(-1).to === 0 && F.at(-1).t === 0) { const f = F.pop(); this.dress(this.rightPage, f.front, false); f.leaf.group.visible = false; }
  }
}
