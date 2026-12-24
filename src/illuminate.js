// Typesets extracted blocks into manuscript leaves, and paints leaves onto
// two canvases: colour, and a surface map in which gold leaf is real metal.
export const PW = 1400, PH = 1948;
const BODY = 37, LEAD = 1.4;
const C = { ink: '#1b0d05', red: '#96271c', blue: '#24477f', green: '#4c6b3c', gold: '#d9a63e', pale: '#f1dfb4' };
const serif = 'Alegreya, "Palatino Linotype", Georgia, serif';
const goth = '"Grenze Gotisch", Alegreya, Georgia, serif';
const font = (s, px) => `${s?.i ? 'italic ' : ''}${s?.b ? 700 : 500} ${px}px ${serif}`;
const mctx = document.createElement('canvas').getContext('2d');
const measure = (f, t) => { if (mctx.font !== f) mctx.font = f; return mctx.measureText(t).width; };

export function rng(seed) { let a = (seed * 2654435761) >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export async function loadFonts(text = '') {
  const sample = [...new Set('AaQ’“—é' + text)].slice(0, 1500).join('');
  await Promise.all([...['400', '500', '700', 'italic 400', 'italic 500', 'italic 700'].map(s => `${s} 40px Alegreya`), '600 40px "Grenze Gotisch"', '40px "Uncial Antiqua"'].map(f => document.fonts.load(f, sample).catch(() => {})));
}

// Text frame: the outer margin is wider, leaving room for the vine.
export const frame = verso => ({ x: verso ? 238 : 162, y: 178, w: 1000, h: PH - 178 - 236 });

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
function words(runs, px) {
  const out = []; let glue = false;
  for (const r of runs) {
    const f = font(r, px);
    for (const part of r.t.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) { glue = false; continue; }
      const bits = CJK.test(part) ? [...part] : [part];
      bits.forEach((t, k) => {
        const piece = { t, f, w: measure(f, t) };
        if (glue && !k) { const w = out.at(-1); w.p.push(piece); w.w += piece.w; } else out.push({ p: [piece], w: piece.w, tight: k > 0 });
      });
      glue = true;
    }
  }
  return out;
}
function splitLong(ws, max) {
  return ws.flatMap(w => {
    if (w.w <= max) return [w];
    const parts = [];
    for (const p of w.p) { let s = ''; for (const ch of p.t) { if (s && measure(p.f, s + ch) > max) { parts.push({ p: [{ t: s, f: p.f, w: measure(p.f, s) }], w: measure(p.f, s), tight: parts.length > 0 }); s = ch; } else s += ch; } parts.push({ p: [{ t: s, f: p.f, w: measure(p.f, s) }], w: measure(p.f, s), tight: parts.length > 0 }); }
    return parts;
  });
}
// The first `drop.lines` lines sit beside an initial and are set greedily;
// the rest are broken for the most even spacing overall.
function breakLines(ws, width, sp, ind, drop) {
  const lines = []; let i = 0;
  const glue = w => w.tight ? 0 : sp;
  const take = W => { let j = i, w = 0; while (j < ws.length && (j === i || w + glue(ws[j]) + ws[j].w <= W)) { w += (j === i ? 0 : glue(ws[j])) + ws[j].w; j++; } const l = { ws: ws.slice(i, j), nat: w }; i = j; return l; };
  if (drop) while (lines.length < drop.lines && i < ws.length) { const x = drop.w - (lines.length === 0 ? drop.tuck : 0); lines.push({ ...take(width - x), x, W: width - x }); }
  const rest = ws.slice(i), n = rest.length;
  if (n) {
    const cost = new Float64Array(n + 1).fill(Infinity), from = new Int32Array(n + 1); cost[0] = 0;
    for (let e = 1; e <= n; e++) {
      let w = 0;
      for (let s = e - 1; s >= 0; s--) {
        w += rest[s].w + (s < e - 1 ? glue(rest[s + 1]) : 0);
        const W = width - (s === 0 && !drop ? ind : 0), gaps = e - 1 - s, slack = W - w;
        if (slack < -gaps * sp * 0.18 && s < e - 1) break;
        const r = e === n && slack > 0 ? 0 : Math.abs(slack) / Math.max(1, gaps) / sp;
        const c = cost[s] + (1 + r) ** 3 + (e === n && gaps < 1 && s > 0 ? 8 : 0);
        if (c < cost[e]) { cost[e] = c; from[e] = s; }
      }
    }
    const cuts = []; for (let e = n; e > 0; e = from[e]) cuts.unshift([from[e], e]);
    cuts.forEach(([s, e], k) => { const x = k === 0 && !drop ? ind : 0, l = rest.slice(s, e); lines.push({ ws: l, nat: l.reduce((a, w, q) => a + w.w + (q ? glue(w) : 0), 0), x, W: width - x }); });
  }
  if (lines.length) lines.at(-1).last = true;
  return lines;
}

// Streams blocks into leaves. Leaves are only ever appended, so a long book can
// be read while the rest is still being copied out.
export class Scribe {
  constructor(typeScale = 1) { this.px = BODY * typeScale; this.leaves = []; this.leaf = null; this.hold = null; this.opening = true; this.count = 0; }
  get H() { return frame(false).h; }
  fresh(page) { this.leaf = { items: [], page, pageEnd: page, y: 0, seed: this.leaves.length + 3 }; this.leaves.push(this.leaf); }
  room(h, page) { if (!this.leaf || this.leaf.y + h > this.H + 2) this.fresh(page); this.leaf.pageEnd = Math.max(this.leaf.pageEnd, page); }
  put(it, h) { it.y = this.leaf.y; this.leaf.items.push(it); this.leaf.y += h; }

  add(blocks) {
    blocks.forEach((b, k) => {
      const h = this.hold;
      if (h) {
        // A paragraph broken by a column or page is joined back together.
        if (h.type === 'p' && b.type === 'p' && !b.tight && !h.align && !b.align && h.text.length > 40 && !/[.!?:”"]\s*$/.test(h.text) && /^\p{Ll}/u.test(b.text)) {
          const hy = /\p{Ll}-$/u.test(h.text); const r = h.runs.map(r => ({ ...r })); if (hy) r.at(-1).t = r.at(-1).t.slice(0, -1);
          this.hold = { ...h, runs: [...r, ...b.runs.map((q, i) => i || hy ? q : { ...q, t: ' ' + q.t })], text: h.text + b.text }; return;
        }
        this.set(h, b);
      }
      this.hold = b;
    });
  }
  finish() { if (this.hold) this.set(this.hold, null); this.hold = null; }

  set(b, next) {
    const W = frame(false).w, px = this.px, lh = px * LEAD, page = b.page;
    const starting = !this.leaf || this.leaf.y === 0;
    if (b.type === 'fig') return this.figure(b, next);
    if (b.type === 'h') {
      const big = b.level === 1, s = big ? px * 2.35 : b.level === 2 ? px * 1.5 : px * 1.2;
      const f = `600 ${s}px ${goth}`; const ws = splitLong(words([{ t: b.text }], 10).map(w => { const t = w.p.map(p => p.t).join(''); const m = measure(f, t); return { p: [{ t, f, w: m }], w: m, tight: w.tight }; }), W);
      const lines = breakLines(ws, W * (big ? 0.94 : 1), measure(f, ' '), 0), hl = s * (big ? 1.06 : 1.12);
      if (big && !starting && this.leaf.y > this.H * 0.12 && this.lastType !== 'h1') this.fresh(page);
      const pre = this.leaf?.y ? (big ? px * 1.2 : px * 0.85) : 0, post = big ? px * 1.0 : px * 0.3;
      this.room(pre + lines.length * hl + post + lh * 3.2, page);
      this.leaf.y += this.leaf.y ? pre : 0;
      const col = big ? C.red : this.count++ % 2 ? C.blue : C.red;
      for (const l of lines) this.put({ k: 'line', l: { ...l, last: true }, sp: measure(f, ' '), px: s, lh: hl, col, align: big ? 'center' : 'left' }, hl);
      if (big) this.put({ k: 'flourish', px }, post); else this.leaf.y += post;
      this.opening = big ? 5 : this.opening === 5 ? 5 : 3; this.lastType = big ? 'h1' : 'h'; return;
    }
    this.gapBefore(b);
    if (b.type === 'code') {
      const s = px * 0.68, f = `500 ${s}px Consolas, "Courier New", monospace`, x = Math.min(b.indent * s, W * 0.4);
      for (const l of breakLines(splitLong(words([{ t: b.text }], 10).map(w => { const t = w.p[0].t, m = measure(f, t); return { p: [{ t, f, w: m }], w: m, tight: w.tight }; }), W - x), W - x, measure(f, ' '), 0)) { this.room(s * 1.35, page); this.put({ k: 'line', l: { ...l, x: l.x + x, last: true }, sp: measure(f, ' '), px: s, lh: s * 1.35, col: C.ink, align: 'left' }, s * 1.35); }
      this.lastType = 'code'; return;
    }
    const small = b.type === 'cap', p = small ? px * 0.84 : px, sp = measure(font(null, p), ' ') * 1.04, l1 = p * LEAD;
    const runs = small ? b.runs.map(r => ({ ...r, i: !r.i })) : b.runs;
    let drop = null, ws;
    const plain = b.text.replace(/^[“"‘'(\s]+/, '');
    if (this.opening && b.type === 'p' && !b.align && b.text.length > 110 && /^\p{Lu}/u.test(plain)) {
      const n = this.opening === 3 ? 3 : 4, size = n * lh - lh * 0.16;
      const letter = plain[0].normalize('NFD')[0], r = runs.map(q => ({ ...q })); r[0].t = r[0].t.trimStart().replace(/^[“"‘'(\s]*\S/u, '');
      if (r[0].t || r[1]) {
        drop = { lines: n, w: size + px * 0.55, tuck: 0, letter, size };
        ws = words(r, p);
      }
    }
    ws = splitLong(ws || words(runs, p), W - px * 2);
    if (!ws.length) return;
    const li = b.type === 'li', hang = li ? px * 1.45 : 0;
    const centre = b.align === 'center' || small;
    const indent = !centre && !li && !b.tight && this.lastType === 'p' && !drop ? px * 1.1 : 0;
    const lines = breakLines(ws, W - hang - (small ? W * 0.12 : 0), sp, indent, drop);
    if (drop) { while (lines.length < drop.lines) lines.push({ ws: [], nat: 0, x: 0, W, last: true }); this.room(lh * drop.lines, page); this.put({ k: 'cap', drop, lh, big: this.opening !== 3, tone: this.count++ % 2 }, 0); }
    else if (lines.length > 1) this.room(l1 * 2, page);
    lines.forEach((l, k) => {
      this.room(k === lines.length - 2 && lines.length > 3 ? l1 * 2 : l1, page); // no lone last line on a new leaf
      if (li && k === 0) this.put({ k: 'mark', mark: b.mark, px: p, lh: l1 }, 0);
      this.put({ k: 'line', l: { ...l, x: l.x + hang }, sp, px: p, lh: l1, col: small ? '#3d2212' : C.ink, align: centre ? 'center' : 'just' }, l1);
    });
    this.opening = false; this.lastType = b.type;
  }
  gapBefore(b) {
    if (!this.leaf?.y) return; const px = this.px, l = this.lastType;
    this.leaf.y += b.type === 'cap' ? px * 0.1 : l === 'cap' || l === 'fig' ? px * 0.9 : b.tight || l === 'h1' || l === 'h' ? 0 : b.type !== l ? px * 0.4 : b.type === 'li' ? px * 0.18 : b.align ? px * 0.3 : 0;
  }
  figure(b, next) {
    const W = frame(false).w, H = this.H, pad = 16;
    const cap = next?.type === 'cap' ? this.px * 1.3 * Math.ceil(next.text.length / 60) + 10 : 0;
    if (b.whole) { this.fresh(b.page); const w = Math.min(W, H * b.aspect), h = w / b.aspect; this.put({ k: 'fig', fig: b, x: (W - w) / 2, w, h, bare: true }, h); this.leaf.y = H; this.lastType = 'fig'; return; }
    const pt = b.rect.x1 - b.rect.x0; // never blow a small figure up past 2.7x its printed size at body scale
    let w = Math.min(W - pad * 2, pt * (b.plain ? 3.4 : 5.4)), h = w / b.aspect; const max = H * 0.8 - cap; if (h > max) { h = max; w = h * b.aspect; }
    const gap = this.leaf?.y ? this.px * 0.7 : 0, need = h + pad * 2 + cap;
    if (this.leaf && this.leaf.y + gap + need > H) { const left = H - this.leaf.y - gap - pad * 2 - cap; if (left > h * 0.72) { h = left; w = h * b.aspect; } else this.fresh(b.page); }
    if (!this.leaf) this.fresh(b.page);
    if (this.leaf.y) this.leaf.y += gap;
    this.leaf.pageEnd = Math.max(this.leaf.pageEnd, b.page);
    this.put({ k: 'fig', fig: b, x: (W - w) / 2, w, h, pad, bare: b.plain }, h + pad * 2 + this.px * 0.25); this.lastType = 'fig';
  }
}

/* ---------------------------------------------------------------- painting */

class Brush {
  constructor(g, s) { this.g = g; this.s = s; }
  gild(path, { stroke = 0, edge = 2.4 } = {}) {       // raised, burnished leaf
    const { g, s } = this;
    if (stroke) { g.lineWidth = stroke + edge; g.strokeStyle = '#5a3510'; path(g); g.stroke(); g.lineWidth = stroke; g.strokeStyle = C.gold; path(g); g.stroke(); s.lineWidth = stroke; s.strokeStyle = 'rgb(0,72,255)'; path(s); s.stroke(); return; }
    g.fillStyle = C.gold; path(g); g.fill(); if (edge) { g.lineWidth = edge; g.strokeStyle = '#5a3510'; g.stroke(); }
    s.fillStyle = 'rgb(0,72,255)'; path(s); s.fill();
  }
  dot(x, y, r) { this.gild(g => { g.beginPath(); g.arc(x, y, r, 0, 7); }); const g = this.g; g.strokeStyle = '#5a3510'; g.lineWidth = 1.3; for (let k = 0; k < 5; k++) { const a = k * 1.256 + x; g.beginPath(); g.moveTo(x + Math.cos(a) * (r + 3), y + Math.sin(a) * (r + 3)); g.lineTo(x + Math.cos(a) * (r + 8), y + Math.sin(a) * (r + 8)); g.stroke(); } }
  leaf(x, y, a, len, col) {
    const g = this.g; g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = col; g.strokeStyle = 'rgba(42,26,16,.75)'; g.lineWidth = 1.5;
    for (const [da, l] of [[-0.75, 0.72], [0.75, 0.72], [0, 1]]) { g.save(); g.rotate(da); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * l * 0.25, -len * 0.3, len * l * 0.75, -len * 0.24, len * l, 0); g.bezierCurveTo(len * l * 0.75, len * 0.24, len * l * 0.25, len * 0.3, 0, 0); g.fill(); g.stroke(); g.restore(); }
    g.strokeStyle = 'rgba(255,240,205,.6)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(len * 0.1, 0); g.lineTo(len * 0.8, 0); g.stroke(); g.restore();
  }
  flower(x, y, r, col) { const g = this.g; g.fillStyle = col; g.strokeStyle = 'rgba(42,26,16,.8)'; g.lineWidth = 1.5; for (let k = 0; k < 5; k++) { const a = k * Math.PI * 0.4 - 1.57; g.beginPath(); g.arc(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.48, 0, 7); g.fill(); g.stroke(); } this.dot0(x, y, r * 0.34); }
  dot0(x, y, r) { this.gild(g => { g.beginPath(); g.arc(x, y, r, 0, 7); }, { edge: 1.5 }); }
  // A wandering stem with curling tendrils, leaves, flowers and gold bezants.
  vine(x0, y0, x1, y1, reach, seed, grow = 1) {
    const g = this.g, R = rng(seed), L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, nx = -uy, ny = ux, n = Math.max(2, Math.round(L / 150)), amp = reach * 0.2;
    const at = t => { const s = Math.sin(t * n * Math.PI) * amp; return [x0 + ux * L * t + nx * s, y0 + uy * L * t + ny * s]; };
    const cols = [C.blue, C.red, C.green]; g.lineCap = 'round';
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, [bx, by] = at(t), sg = Math.sin(t * n * Math.PI) > 0 ? -1 : 1, r0 = reach * (0.3 + R() * 0.12) * (1 - 0.25 * k / n);
      // spiral tendril thrown to alternate sides
      const cx = bx + nx * sg * r0 * 1.0 + ux * r0 * 0.4, cy = by + ny * sg * r0 * 1.0 + uy * r0 * 0.4, a0 = Math.atan2(by - cy, bx - cx), rr = Math.hypot(bx - cx, by - cy), turns = 4.6 + R(), dir = sg * grow;
      const sp = q => { const a = a0 + dir * q * turns, r = rr * (1 - q * 0.78); return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, a + dir * 1.57]; };
      g.strokeStyle = '#39502c'; for (let q = 0; q < 26; q++) { g.lineWidth = 4 - q * 0.09; g.beginPath(); g.moveTo(...sp(q / 26).slice(0, 2)); g.lineTo(...sp((q + 1) / 26).slice(0, 2)); g.stroke(); }
      for (const [q, o] of [[0.3, 1], [0.52, 1]]) { const [x, y, a] = sp(q); this.leaf(x, y, a - dir * 0.8 * o, reach * 0.17, cols[(k + (q > 0.4 ? 1 : 0)) % 3]); }
      const e = sp(1); R() > 0.45 ? this.flower(e[0], e[1], reach * 0.115, cols[(k + 1) % 2]) : this.dot0(e[0], e[1], reach * 0.07);
      const [dx, dy] = at((k + 0.98) / n); this.dot(dx - nx * sg * reach * 0.17, dy - ny * sg * reach * 0.17, 6 + R() * 2);
    }
    g.strokeStyle = '#39502c'; g.lineWidth = 5; g.beginPath(); for (let i = 0; i <= n * 14; i++) g.lineTo(...at(i / (n * 14))); g.stroke();
    this.leaf(...at(1), Math.atan2(uy, ux), reach * 0.24, C.red);
  }
}

function initial(b, x, y, s, letter, tone, seed) {
  const g = b.g, bg = tone ? C.red : C.blue, inn = tone ? C.blue : C.red, m = s * 0.065;
  const sq = (o, i = o) => c => { c.beginPath(); c.rect(x + o, y + i, s - o * 2, s - i * 2); };
  b.gild(sq(0)); g.fillStyle = bg; sq(m)(g); g.fill(); g.strokeStyle = '#3a200c'; g.lineWidth = 2; g.stroke();
  g.save(); sq(m)(g); g.clip();
  g.strokeStyle = 'rgba(255,240,214,.75)'; g.lineWidth = Math.max(1.6, s * 0.011); const R = rng(seed);
  for (const [cx, cy, d] of [[0.2, 0.2, 1], [0.8, 0.22, -1], [0.2, 0.8, -1], [0.8, 0.8, 1]]) { g.beginPath(); for (let q = 0; q <= 40; q++) { const a = d * q * 0.27 + cx * 9, r = s * 0.2 * (1 - q / 46); g.lineTo(x + cx * s + Math.cos(a) * r, y + cy * s + Math.sin(a) * r); } g.stroke(); g.fillStyle = inn; for (let k = 0; k < 3; k++) { const a = R() * 6; g.beginPath(); g.arc(x + cx * s + Math.cos(a) * s * 0.12, y + cy * s + Math.sin(a) * s * 0.12, s * 0.026, 0, 7); g.fill(); g.stroke(); } }
  g.restore();
  // Fit the letter to its box whatever its width.
  let fs = s * 0.92; const f = () => `${fs}px "Uncial Antiqua", "Grenze Gotisch", Georgia, serif`; g.textAlign = 'left'; g.font = f(); let mt = g.measureText(letter);
  const k = Math.min(1.25, (s * 0.72) / (mt.actualBoundingBoxAscent + mt.actualBoundingBoxDescent), (s * 0.76) / (mt.actualBoundingBoxLeft + mt.actualBoundingBoxRight)); fs *= k; g.font = f(); mt = g.measureText(letter);
  const lx = x + s / 2 - (mt.actualBoundingBoxRight - mt.actualBoundingBoxLeft) / 2, ly = y + s / 2 + (mt.actualBoundingBoxAscent - mt.actualBoundingBoxDescent) / 2;
  g.textAlign = 'left'; g.lineJoin = 'round'; g.lineWidth = s * 0.05; g.strokeStyle = '#2a1408'; g.strokeText(letter, lx, ly);
  const gr = g.createLinearGradient(x, y, x + s * 0.3, y + s); gr.addColorStop(0, '#f6d784'); gr.addColorStop(0.5, '#dba63c'); gr.addColorStop(1, '#b98025'); g.fillStyle = gr; g.fillText(letter, lx, ly);
  b.s.font = g.font; b.s.textAlign = 'left'; b.s.fillStyle = 'rgb(0,62,255)';
  b.s.save(); b.s.fillStyle = 'rgb(0,215,0)'; sq(m)(b.s); b.s.fill(); b.s.fillStyle = 'rgb(0,62,255)'; b.s.fillText(letter, lx, ly); b.s.restore();
}

function ground(g, s, parchment, verso) {
  g.clearRect(0, 0, PW, PH); g.drawImage(parchment, 0, 0, PW, PH);
  const gr = g.createLinearGradient(verso ? PW : 0, 0, verso ? PW - 190 : 190, 0); gr.addColorStop(0, 'rgba(38,18,6,.72)'); gr.addColorStop(0.22, 'rgba(58,29,10,.34)'); gr.addColorStop(0.55, 'rgba(70,36,12,.1)'); gr.addColorStop(1, 'rgba(70,36,12,0)');
  g.save(); g.globalCompositeOperation = 'source-atop'; g.fillStyle = gr; g.fillRect(0, 0, PW, PH); g.restore();
  s.fillStyle = 'rgb(0,215,0)'; s.fillRect(0, 0, PW, PH);
}
function ruling(g, f) {
  g.strokeStyle = 'rgba(140,62,38,.24)'; g.lineWidth = 1.6; g.beginPath();
  for (const x of [f.x - 16, f.x + f.w + 16]) { g.moveTo(x, 70); g.lineTo(x, PH - 70); }
  for (const y of [f.y - 22, f.y + f.h + 26]) { g.moveTo(70, y); g.lineTo(PW - 70, y); }
  g.stroke();
}
function folio(b, f, verso, label) {
  const g = b.g, x = verso ? f.x : f.x + f.w, y = PH - 122; g.font = `600 40px ${goth}`; g.fillStyle = C.red; g.textAlign = verso ? 'left' : 'right'; g.fillText(label, x, y);
}
function flourish(b, cx, y, w) {
  const g = b.g; b.gild(c => { c.beginPath(); c.moveTo(cx, y - 11); c.lineTo(cx + 11, y); c.lineTo(cx, y + 11); c.lineTo(cx - 11, y); c.closePath(); });
  g.strokeStyle = C.red; for (const d of [-1, 1]) { g.lineWidth = 2.6; g.beginPath(); g.moveTo(cx + d * 24, y); g.bezierCurveTo(cx + d * w * 0.2, y - 15, cx + d * w * 0.3, y + 15, cx + d * w * 0.5, y); g.stroke(); b.dot0(cx + d * w * 0.5 + d * 7, y, 5); }
}
const roman = n => { let r = ''; for (const [v, s] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v) { r += s; n -= v; } return r; };

function drawLine(g, it, x, y, W) {
  const { l } = it; g.fillStyle = it.col; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  let gap = it.sp, X = x + l.x; const gaps = l.ws.filter((w, i) => i && !w.tight).length;
  if (it.align === 'center') X = x + (W - l.nat) / 2;
  else if (it.align === 'just' && gaps) { const s = it.sp + (l.W - l.nat) / gaps; if (s < it.sp || (!l.last && s < it.sp * (gaps > 3 ? 7 : 3))) gap = s; }
  const base = y + it.lh * 0.72;
  l.ws.forEach((w, i) => { if (i && !w.tight) X += gap; for (const p of w.p) { g.font = p.f; g.fillText(p.t, X, base); X += p.w; } });
}

// Crops a figure from the rendered PDF page and prints it into the parchment.
async function drawFigure(g, src, f, x, y, w, h) {
  const page = await src.pdf.getPage(f.page), pw = page.getViewport({ scale: 1 }).width;
  const need = Math.min(4000, Math.ceil(pw * (w * 1.15) / (f.rect.x1 - f.rect.x0) / 500) * 500);
  const c = await src.render(f.page, need), k = c.width / pw;
  g.save(); g.globalCompositeOperation = 'multiply'; g.imageSmoothingQuality = 'high';
  g.drawImage(c, f.rect.x0 * k, f.rect.y0 * k, (f.rect.x1 - f.rect.x0) * k, (f.rect.y1 - f.rect.y0) * k, x, y, w, h); g.restore();
}

export async function paintLeaf(g, s, leaf, { index, parchment, src }) {
  const verso = index % 2 === 1, f = frame(verso), b = new Brush(g, s);
  // Pictures first: fetching them is asynchronous, so nothing is half-painted.
  ground(g, s, parchment, verso); ruling(g, f);
  const has = leaf.items.find(i => i.k === 'cap'), title = leaf.items.some(i => i.k === 'flourish');
  const ox = verso ? 128 : PW - 128;
  if (has || title) {
    const ix = verso ? 196 : PW - 196, top = f.y - 10, end = f.y + f.h + 10;
    b.gild(c => { c.beginPath(); c.rect(ix - 3, top, 6, end - top); }, { edge: 1.6 });
    g.fillStyle = verso ? C.blue : C.red; g.fillRect(ix + (verso ? -13 : 7), top + 8, 6, end - top - 16);
    b.vine(ox, top + 20, ox, end - 20, 96, leaf.seed * 7 + 1, verso ? 1 : -1);
    if (title) { const y = PH - 158; b.vine(verso ? 250 : PW - 250, y, verso ? PW - 330 : 330, y, 84, leaf.seed * 11 + 5, verso ? 1 : -1); }
  } else b.vine(ox, PH - 260, ox, PH - 620, 84, leaf.seed * 13 + 2, verso ? -1 : 1);
  for (const it of leaf.items) {
    const y = f.y + it.y;
    if (it.k === 'line') drawLine(g, it, f.x, y, f.w);
    else if (it.k === 'flourish') flourish(b, f.x + f.w / 2, y + it.px * 0.42, 460);
    else if (it.k === 'cap') initial(b, f.x, y + it.lh * 0.08, it.drop.size, it.drop.letter, it.tone, leaf.seed);
    else if (it.k === 'mark') {
      if (/[\dA-Za-z]/.test(it.mark)) { g.font = `600 ${it.px * 1.02}px ${goth}`; g.fillStyle = C.red; g.textAlign = 'left'; g.fillText(it.mark, f.x, y + it.lh * 0.72); }
      else { const x = f.x + it.px * 0.62, c = y + it.lh * 0.49, r = it.px * 0.23; b.gild(q => { q.beginPath(); q.moveTo(x, c - r); q.lineTo(x + r, c); q.lineTo(x, c + r); q.lineTo(x - r, c); q.closePath(); }, { edge: 2 }); }
    } else if (it.k === 'fig') {
      const p = it.pad || 0, x = f.x + it.x, yy = y + p;
      if (!it.bare) { g.strokeStyle = 'rgba(90,40,18,.75)'; g.lineWidth = 2.4; g.strokeRect(x - p, yy - p, it.w + p * 2, it.h + p * 2); g.lineWidth = 1; g.strokeRect(x - p + 6, yy - p + 6, it.w + p * 2 - 12, it.h + p * 2 - 12); g.fillStyle = 'rgba(255,246,222,.35)'; g.fillRect(x, yy, it.w, it.h); }
      await drawFigure(g, src, it.fig, x, yy, it.w, it.h);
    }
  }
  const last = leaf.y; // a tailpiece fills a short leaf
  if (last < f.h * 0.8 && last > 0) tailpiece(b, f.x + f.w / 2, f.y + last + Math.min(150, (f.h - last) * 0.4), Math.min(1, (f.h - last) / 480), leaf.seed);
  folio(b, f, verso, roman(index));
}

function tailpiece(b, cx, cy, k, seed) {
  b.vine(cx + 34 * k, cy, cx + 330 * k, cy, 104 * k, seed + 40, 1); b.vine(cx - 34 * k, cy, cx - 330 * k, cy, 104 * k, seed + 40, 1);
  b.flower(cx, cy, 34 * k, C.red);
}
function fullBorder(b, seed) {
  const m = 118, g = b.g;
  for (const [o, w] of [[196, 6], [212, 2]]) b.gild(c => { c.beginPath(); c.rect(o, o, PW - o * 2, PH - o * 2); }, { stroke: w, edge: 2 });
  b.vine(PW / 2 + 40, m, PW - 210, m, 104, seed, 1); b.vine(PW / 2 - 40, m, 210, m, 104, seed, -1);
  b.vine(PW / 2 + 40, PH - m, PW - 210, PH - m, 104, seed + 1, -1); b.vine(PW / 2 - 40, PH - m, 210, PH - m, 104, seed + 1, 1);
  b.vine(m, 230, m, PH - 230, 104, seed + 2, 1); b.vine(PW - m, 230, PW - m, PH - 230, 104, seed + 2, -1);
  for (const x of [m, PW - m]) for (const y of [m, PH - m]) { b.flower(x, y, 40, C.blue); }
  for (const y of [m, PH - m]) b.flower(PW / 2, y, 34, C.red); g.textAlign = 'center';
}
function wrap(text, f, W) { const out = []; let l = ''; for (const w of text.split(/\s+/).flatMap(w => measure(f, w) > W ? w.match(/.{1,16}/gu) : [w])) { const n = l ? l + ' ' + w : w; if (l && measure(f, n) > W) { out.push(l); l = w; } else l = n; } if (l) out.push(l); return out; }

export function paintTitle(g, s, { title, author, note, parchment }) {
  const b = new Brush(g, s); ground(g, s, parchment, false); fullBorder(b, 21);
  let px = 168, f, lines; do { px -= 8; f = `600 ${px}px ${goth}`; lines = wrap(title, f, 850); } while (px > 64 && (lines.length > 4 || lines.length * px > 640));
  lines = lines.slice(0, 8); let y = 760 - lines.length * px * 0.5;
  initial(b, PW / 2 - 130, y - px * 0.6 - 330, 260, (title.match(/\p{L}/u) || ['B'])[0].toUpperCase(), 0, 9);
  g.textAlign = 'center'; g.fillStyle = C.red; g.font = f; for (const l of lines) { g.fillText(l, PW / 2, y + px * 0.3); y += px * 1.02; }
  y += 24; flourish(b, PW / 2, y, 560); y += 100;
  g.textAlign = 'center'; g.fillStyle = C.ink; if (author) { g.font = `italic 400 52px ${serif}`; for (const l of wrap(author, g.font, 820).slice(0, 3)) { g.fillText(l, PW / 2, y); y += 62; } }
  tailpiece(b, PW / 2, PH - 470, 1, 3); g.textAlign = 'center'; g.font = `400 38px ${serif}`; g.fillStyle = '#5b3a22'; g.fillText(note, PW / 2, PH - 290);
}
export function paintEnd(g, s, { colophon, parchment, verso }) {
  const b = new Brush(g, s); ground(g, s, parchment, verso);
  if (!colophon) { const f = frame(verso); ruling(g, f); tailpiece(b, PW / 2, PH * 0.42, 1.25, 8); return; }
  fullBorder(b, 33); g.fillStyle = C.red; g.font = `600 170px ${goth}`; g.fillText('Finis', PW / 2, PH / 2 - 30); flourish(b, PW / 2, PH / 2 + 40, 520); tailpiece(b, PW / 2, PH / 2 + 260, 1, 5);
}
export async function paintOriginal(g, s, { page, index, parchment, src }) {
  const verso = index % 2 === 1; ground(g, s, parchment, verso);
  const c = await src.render(page, PW), W = PW - 116, H = PH - 116, k = Math.min(W / c.width, H / c.height), w = c.width * k, h = c.height * k;
  g.save(); g.globalCompositeOperation = 'multiply'; g.imageSmoothingQuality = 'high'; g.drawImage(c, (PW - w) / 2, (PH - h) / 2, w, h); g.restore();
}
