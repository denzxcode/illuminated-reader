// Sets extracted text as the pages of a storybook, and paints those pages.
import { ART, choose, tail, drawArt, rng } from './art.js';
export const PW = 1400, PH = 1948;
const BODY = 40, LEAD = 1.36;
export const INK = { light: { ink: '#1f1e1c', soft: '#4c4a46', faint: '#77746e' }, dark: { ink: '#e4e2dc', soft: '#b9b6af', faint: '#8d8a84' } };
const serif = '"Times New Roman", Tinos, Times, serif';
const font = (s, px) => `${s?.i ? 'italic ' : ''}${s?.b ? 700 : 400} ${px}px ${serif}`;
const mctx = document.createElement('canvas').getContext('2d');
const measure = (f, t, ls = 0) => { if (mctx.font !== f) mctx.font = f; mctx.letterSpacing = ls + 'px'; return mctx.measureText(t).width; };

export async function loadFonts(text = '') {
  const sample = [...new Set('AaQ’“—é' + text)].slice(0, 1500).join('');
  await Promise.all(['400', '700', 'italic 400', 'italic 700'].map(s => document.fonts.load(`${s} 40px "Times New Roman", Tinos`, sample).catch(() => {})));
}
// Text frame; the inner margin is a little wider, for the gutter.
export const frame = verso => ({ x: verso ? 148 : 172, y: 196, w: 1080, h: PH - 196 - 216 });

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
function words(runs, px) { // into measured words, each made of same-font pieces
  const out = []; let glue = false;
  for (const r of runs) {
    const f = font(r, r.sup ? px * 0.66 : px), dy = r.sup ? Math.max(-0.2, Math.min(0.42, r.sup)) * px : 0;
    for (const part of r.t.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) { glue = false; continue; }
      const bits = CJK.test(part) ? [...part] : [part];
      bits.forEach((t, k) => {
        const piece = { t, f, w: measure(f, t), ...(dy && { dy }) };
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
    for (const p of w.p) { let s = ''; for (const ch of p.t) { if (s && measure(p.f, s + ch, p.ls) > max) { parts.push({ p: [{ t: s, f: p.f, w: measure(p.f, s, p.ls), ls: p.ls }], w: measure(p.f, s, p.ls), tight: parts.length > 0, id: w.id, pg: w.pg }); s = ch; } else s += ch; } parts.push({ p: [{ t: s, f: p.f, w: measure(p.f, s, p.ls), ls: p.ls }], w: measure(p.f, s, p.ls), tight: parts.length > 0, id: w.id, pg: w.pg }); }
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

const plain = t => (t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
// Streams blocks into leaves. Leaves are only ever appended, so a long book can
// be read while the rest is still being set.
export class Setter {
  constructor(typeScale = 1, title = '') { this.title = plain(title); this.px = BODY * typeScale; this.leaves = []; this.leaf = null; this.hold = null; this.opening = false; this.wid = 0; this.heads = []; this.lastArt = -9; this.run = ''; this.used = {}; this.since = 0; this.headPage = 0; }
  get H() { return frame(false).h; }
  fresh(page) { this.leaf = { items: [], page, pageEnd: page, y: 0, seed: this.leaves.length + 3, run: this.run }; this.leaves.push(this.leaf); }
  room(h, page) { if (!this.leaf || this.leaf.y + h > this.H + 2) this.fresh(page); this.leaf.pageEnd = Math.max(this.leaf.pageEnd, page); }
  put(it, h) { it.y = this.leaf.y; this.leaf.items.push(it); this.leaf.y += h; }
  // Every word keeps the same number however the text is set, so marks can follow it.
  number(ws, page) { for (const w of ws) { w.id = this.wid++; w.pg = page; } return ws; }
  // Re-measures words in another font, as one piece each.
  recast(ws, f, ls = 0, caps = false) { return ws.map(w => { let t = w.p.map(p => p.t).join(''); if (caps) t = t.toUpperCase(); const m = measure(f, t, ls); return { p: [{ t, f, w: m, ls }], w: m, tight: w.tight, id: w.id, pg: w.pg }; }); }

  add(blocks) {
    // The book has its own title page, so a PDF's opening page that only repeats the title is left out.
    if (blocks[0]?.page === 1 && !blocks[0].start && this.title && !blocks.some(b => b.type === 'fig')) { const t = plain(blocks.map(b => b.text).join('')); if (t.startsWith(this.title) && t.length < this.title.length + 90) return; }
    blocks.forEach(b => {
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
  finish() { if (this.hold) this.set(this.hold, null); this.hold = null; this.close(); }
  // A short last page of a chapter ends with a small drawing.
  close() { const l = this.leaf; if (!l || l.pic || l.bare || l.y > this.H * 0.5 || !l.y) return; const n = tail(this.used, ''), w = frame(false).w * ART[n].size * 0.8, h = w * ART[n].h / ART[n].w; if (l.y + h + 150 < this.H) l.items.push({ k: 'art', n, x: (frame(false).w - w) / 2, y: l.y + 110, w }); }

  set(b, next) {
    const W = frame(false).w, px = this.px, lh = px * LEAD, page = b.page;
    if (b.start && !(b.type === 'h' && b.level === 1)) this.slide(b.start);
    if (b.type === 'fig') return this.figure(b, next);
    if (b.type === 'table') return this.table(b);
    if (b.type === 'h') { if (b.level > 1) return this.heading(b); this.chapter(b, next); if (b.start) this.slide(b.start.slice(1)); return; }
    if (b.type === 'p' && /^([*•·⁂#~–—-]\s*){1,5}$/.test(b.text) && b.text.length < 12) { this.room(lh * 2.6, page); this.number(words(b.runs, px), page); this.put({ k: 'pause' }, lh * 1.7); this.lastType = 'pause'; return; }
    this.gapBefore(b);
    if (b.type === 'code') {
      const s = px * 0.62, f = `500 ${s}px Consolas, "Courier New", monospace`, x = Math.min(b.indent * s, W * 0.4); if (b.blank && this.leaf?.y) this.leaf.y += s * 0.7;
      // Spaces typed in a row stay, behind the word they follow, so that columns line up.
      const ws = this.recast(this.number(words([{ t: b.text }], 10), page), f), gaps = [...b.text.trim().matchAll(/\s+/g)].map(m => m[0].length - 1); let n = -1;
      ws.forEach((w, i) => { if (!w.tight) n++; if (gaps[n] > 0 && i < ws.length - 1 && !ws[i + 1].tight) { const p = w.p[0]; p.t += ' '.repeat(gaps[n]); w.w = p.w = measure(f, p.t); } });
      const sp = measure(f, ' '), hang = sp * 4; // the rest of a line that is too long stands further in, so it does not pass for a line of its own
      for (const l of breakLines(splitLong(ws, W - x - hang), W - x - hang, sp, -hang)) { this.room(s * 1.35, page); this.put({ k: 'line', l: { ...l, x: l.x + x + hang, last: true }, sp, px: s, lh: s * 1.35, align: 'left' }, s * 1.35); }
      this.lastType = 'code'; return;
    }
    this.since += b.text.length;
    const small = b.type === 'cap', p = small ? px * 0.84 : px, sp = measure(font(null, p), ' ') * 1.02, l1 = p * LEAD;
    const runs = small ? b.runs.map(r => ({ ...r, i: !r.i })) : b.runs;
    let drop = null, ws; const plain = b.text.replace(/^[“"‘'(\s]+/, '');
    if (this.opening && b.type === 'p' && !b.align && !b.rag && b.text.length > 90 && /^\p{Lu}/u.test(plain)) {
      const letter = plain[0], size = (2 * lh + 0.65 * px) / 0.65, f = `400 ${size}px ${serif}`, r = runs.map(q => ({ ...q })); r[0].t = r[0].t.trimStart().replace(/^[“"‘'(\s]*\S/u, '');
      if (r[0].t || r[1]) {
        const lead = b.text.trimStart().slice(0, b.text.trimStart().indexOf(letter)); mctx.font = f; mctx.letterSpacing = '0px'; const m = mctx.measureText(letter), w = m.actualBoundingBoxRight + Math.max(0, m.actualBoundingBoxLeft);
        drop = { lines: 3, w: w + px * 0.24, tuck: 0, letter, f, dx: Math.max(0, m.actualBoundingBoxLeft), base: 2 * lh + lh * 0.72, lead };
        const alone = /^\s/.test(r[0].t || r[1]?.t || ''); if (alone) { drop.id = this.wid++; drop.pg = page; }
        ws = this.number(words(r, p), page); if (!alone && ws[0]) ws[0].pre = letter;
      }
    }
    ws = splitLong(ws || this.number(words(runs, p), page), W - px * 2);
    if (!ws.length) return;
    const li = b.type === 'li', hang = li ? px * (1.5 + (b.deep || 0) * 1.3) : 0, centre = b.align === 'center' || small;
    const indent = !centre && !li && !b.tight && this.lastType === 'p' && !drop ? px * 1.25 : 0;
    const lines = breakLines(ws, W - hang - (small ? W * 0.14 : 0), sp, indent, drop);
    if (drop) { while (lines.length < drop.lines) lines.push({ ws: [], nat: 0, x: 0, W, last: true }); this.room(lh * drop.lines, page); this.put({ k: 'cap', drop, lh }, 0); }
    else if (lines.length > 1) this.room(l1 * 2, page);
    lines.forEach((l, k) => {
      this.room(k === lines.length - 2 && lines.length > 3 ? l1 * 2 : l1, page); // no lone last line on a new leaf
      if (li && k === 0) this.put({ k: 'mark', mark: b.mark, px: p, lh: l1, x: hang - px * 1.5 }, 0);
      this.put({ k: 'line', l: { ...l, x: l.x + hang }, sp, px: p, lh: l1, soft: small, align: centre ? 'center' : b.rag && b.text.length < 220 ? 'left' : 'just' }, l1);
    });
    this.opening = false; this.lastType = b.type;
  }
  // A table set in the book's own type, with a rule under its heading row.
  tableRows(b) {
    const W = frame(false).w, C = b.rows[0].length; for (const s of [this.px * 0.86, this.px * 0.74, this.px * 0.62]) {
      const f = font(null, s), pad = s * 0.9, need = Array.from({ length: C }, (_, c) => Math.max(...b.rows.map(r => measure(f, r[c].text)), s * 2)), least = Array.from({ length: C }, (_, c) => Math.max(...b.rows.flatMap(r => r[c].text.split(' ').map(w => measure(font({ b: true }, s), w))))), room = W - pad * (C - 1), all = need.reduce((a, v) => a + v, 0);
      if (least.reduce((a, v) => a + v, 0) > room && s > this.px * 0.65) continue;
      let w = need; if (all > room) { const spare = room - least.reduce((a, v) => a + v, 0), more = need.map((v, c) => Math.max(1, Math.min(v, room * 0.7) - least[c])), sum = more.reduce((a, v) => a + v, 0); w = least.map((v, c) => Math.max(s * 2, v + more[c] / sum * spare)); } else if (all > room * 0.6) w = need.map(v => v * room / all);
      const rows = b.rows.map((r, k) => r.map((q, c) => { const runs = k ? q.runs : q.runs.map(x => ({ ...x, b: true })); return { runs, n: Math.max(1, breakLines(splitLong(words(runs, s), w[c]), w[c], measure(f, ' '), 0).length) }; })); return { s, w, pad, rows, h: rows.reduce((a, r) => a + Math.max(...r.map(q => q.n)) * s * 1.24 + s * 0.6, 0) };
    }
  }
  table(b) {
    const { s, w, pad, rows } = this.tableRows(b), lh = s * 1.24, sp = measure(font(null, s), ' '); if (this.leaf?.y) this.leaf.y += this.px * 0.45;
    rows.forEach((r, k) => {
      const n = Math.max(...r.map(q => q.n)), h = n * lh + s * 0.6, long = h > this.H, cells = r.map((q, c) => breakLines(splitLong(this.number(words(q.runs, s), b.page), w[c]), w[c], sp, 0)); this.room(long ? lh * 3 + s * 0.6 : h, b.page);
      for (let from = 0; from < n;) { // a row longer than a page goes on over the next one
        if (from) this.fresh(b.page); const top = this.leaf.y, fit = long ? Math.min(n - from, Math.floor((this.H - top - s * 0.6) / lh)) : n; let x = 0;
        cells.forEach((q, c) => { this.leaf.y = top + s * 0.2; for (const l of q.slice(from, from + fit)) this.put({ k: 'line', l: { ...l, x: l.x + x }, sp, px: s, lh, align: 'left' }, lh); x += w[c] + pad; });
        from += fit; this.leaf.y = top + fit * lh + s * 0.6; if (from >= n) this.leaf.items.push({ k: 'rule', y: this.leaf.y - s * 0.12, w: x - pad, bold: !k });
      }
    }); this.leaf.y += this.px * 0.2; this.lastType = 'fig';
  }
  // How large a slide's picture is printed: in step with its size on the slide.
  slideFigure(b) { const all = [b, ...(b.pals || [])], W = frame(false).w - (all.length - 1) * this.px * 0.6, part = all.reduce((s, f) => s + (f.rect.x1 - f.rect.x0) / f.slide, 0), aspect = all.reduce((s, f) => s + f.aspect, 0); let w = Math.min(W, W * part * (b.math ? 1.25 : 1.9)), h = w / aspect; const max = this.H * (b.math ? 0.28 : 0.38); if (h > max) { h = max; w = h * aspect; } return [w * (b.k || 1), h * (b.k || 1)]; }
  // Keeps a slide on one page: it moves to a new page, or its pictures shrink a little, rather than being cut in two.
  slide(all) {
    const W = frame(false).w, px = this.px, list = all, figs = list.filter(b => b.type === 'fig'), after = this.lastType === 'h1'; for (const b of figs) b.k = 1;
    if (!list.length || !this.leaf) return; let tall = 0, pics = 0; const rows = (t, f, w) => Math.max(1, Math.ceil(measure(f, t) * 1.05 / w));
    for (const b of list) {
      if (b.type === 'fig') { const h = this.slideFigure(b)[1]; pics += h; tall += h + px * 0.9; }
      else if (b.type === 'table') tall += this.tableRows(b).h + px * 0.7;
      else if (b.quiet) tall += rows(b.text, `700 ${px}px ${serif}`, W) * px * 1.18 + px * 0.75;
      else if (b.type === 'h') { const s = b.level === 2 ? px * 1.3 : px * 1.06; tall += rows(b.text, `700 ${s}px ${serif}`, W) * s * 1.18 + px * 1.25; }
      else tall += rows(b.text, font(null, px), W - (b.type === 'li' ? px * (1.5 + (b.deep || 0) * 1.3) : 0)) * px * LEAD + px * 0.3;
    }
    const gap = this.leaf.y && !after && list[0].type !== 'h' ? px * 1.1 : 0, left = this.H - this.leaf.y - gap, fit = room => (room - tall + pics) / pics - 0.01, shrink = k => { for (const b of figs) b.k = k; };
    if (this.leaf.y && tall > left) { if (pics && fit(left) > 0.55) shrink(fit(left)); else if (this.leaf.y > this.H * 0.42 && !after) { this.fresh(all[0].page); if (pics && tall > this.H && fit(this.H) > 0.5) shrink(fit(this.H)); return; } }
    if (this.leaf.y) { this.leaf.y += gap; if (gap) this.lastType = 'pause'; }
  }
  // A chapter opens with a drawing: above the title, on the page facing it, or
  // with the title standing in the drawing's own sky.
  chapter(b, next) {
    const W = frame(false).w, px = this.px, page = b.page, art = !this.leaf || this.leaves.length - this.lastArt >= 2 || /^(chapter|part|book)\s+\S/i.test(b.text) || page > this.headPage && this.since > 220; this.headPage = page; this.since = 0;
    if (art) this.close(); if (this.leaf?.y && (art || this.leaf.y > this.H * 0.55)) this.fresh(page); else if (!this.leaf) this.fresh(page);
    const id = this.wid, ws = this.number(words([{ t: b.text }], 10), page), txt = ws.map(w => w.p.map(p => p.t).join(''));
    this.run = this.leaf.run = b.text.replace(/^(chapter|part)\s+\S+\s*[:.—–-]*\s*/i, '') || b.text; this.leaf.head = b.text;
    this.heads.push({ text: b.text, level: 1, page, leaf: this.leaves.length, w: id });
    const n = art && choose(this.run, this.used), A = n && ART[n], verso = this.leaves.length % 2 === 1, sky = A?.sky && verso, facing = sky || (A?.tall && verso && (next?.text?.length || 0) > 560);
    // “Chapter 4: Title” or “4. Title” gives the number its own line.
    const named = /^(chapter|part|book)$/i.test(txt[0]) && /^(\d{1,3}|[ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten)[.:—–-]*$/i.test(txt[1] || ''), bare = !named && ws.length > 1 && /^\d{1,2}[.):]?$/.test(txt[0]);
    const rows = []; let rest = ws; const line = (ws, f, ls, caps, s) => { const r = this.recast(ws, f, ls, caps); rows.push({ ws: r, nat: r.reduce((a, w, i) => a + w.w + (i ? s * 0.3 + ls : 0), 0) - ls, s, sp: s * 0.3 + ls }); };
    if (named || bare) { const q = txt[named ? 1 : 0].replace(/[^\da-z]/gi, ''), num = /^\d/.test(q) || /^[ivxlc]+$/i.test(q) ? q.toUpperCase() : String(NUM[q.toLowerCase()]), at = ws[named ? 1 : 0], cast = { ...at, p: [{ ...at.p[0], t: num }] }; if (named) line([ws[0], cast], `400 ${px * 0.9}px ${serif}`, px * 0.17, true, px * 0.9); else line([cast], `400 ${px * 1.5}px ${serif}`, 0, true, px * 1.5); rest = ws.slice(named ? 2 : 1).filter((w, i) => i || !/^[:.—–-]+$/.test(w.p[0].t)); }
    const box = sky ? W * (A.sky[2] - A.sky[0]) : W * 0.9, most = sky ? 330 : 260;
    if (rest.length) {
      let s = px * 1.75, set;
      do { const f = `400 ${s}px ${serif}`, ls = s * 0.055, r = this.recast(rest, f, ls, true); set = { ls, sp: s * 0.3 + ls, lines: breakLines(splitLong(r, box), box, s * 0.3 + ls, 0) }; if (r.every(w => w.w <= box) && set.lines.length * s * 1.24 <= most) break; s *= 0.93; } while (s > px * 0.7);
      const again = w => breakLines(set.lines.flatMap(l => l.ws), w, set.sp, 0); for (let w = box; set.lines.length > 1 && w > box * 0.4; w -= box * 0.03) { const l = again(w); if (l.length > set.lines.length || l.some(l => l.nat > w)) break; set.lines = l; } // even lines, not one long and one short
      for (const l of set.lines) rows.push({ ws: l.ws, nat: l.nat - set.ls, s, sp: s * 0.3 + set.ls });
    }
    const tall = r => r.s * (rows.length > 1 && r === rows[0] && (named || bare) ? 1.9 : 1.24), H = rows.reduce((a, r) => a + tall(r), 0), title = (x, y, w) => { for (const r of rows) { this.leaf.y = y; this.put({ k: 'line', l: { ws: r.ws, nat: r.nat, x, W: w, last: true }, sp: r.sp, px: r.s, lh: tall(r), align: 'center' }, 0); y += tall(r); } this.leaf.y = y; };
    this.opening = true; this.lastType = 'h1'; if (art) this.lastArt = this.leaves.length;
    if (facing) { // the drawing has the left-hand page to itself
      const h = Math.min(this.H, W * A.h / A.w), w = h * A.w / A.h, x = (W - w) / 2, y = (this.H - h) / 2, l = this.leaf; l.art = l.pic = l.plate = true;
      if (sky) { const [a, t, c, d] = A.sky, sx = x + a * w, sw = (c - a) * w, sy = y + (t + d) / 2 * h - H / 2, wide = Math.max(...rows.map(r => r.nat)); this.put({ k: 'art', n, x, w, clear: [sx - x + (sw - wide) / 2 - 20, sy - y - 14, wide + 40, H + 20] }, 0); l.items.at(-1).y = y; title(sx + sw / 2 - W / 2, sy, W); }
      else { this.put({ k: 'art', n, x, w }, 0); l.items.at(-1).y = y; }
      l.y = this.H; this.fresh(page); this.leaf.art = true; if (sky) return; this.heads.at(-1).leaf = this.leaves.length; this.leaf.head = b.text; title(0, 150, W); this.leaf.y += px * 1.3; return;
    }
    if (!art) { if (this.leaf.y) this.leaf.y += px * 1.4; title(0, this.leaf.y, W); this.leaf.y += px * 0.8; return; }
    // Long openings get a smaller drawing, so the text still starts on the page.
    const max = b.start ? 470 : Math.max(430, Math.min(A.tall ? 860 : 740, this.H - H - 170 - Math.min(9, Math.ceil((next?.text?.length || 300) / 60) + 1) * px * LEAD)); let w = W * (A.size || 1), h = w * A.h / A.w; if (h > max) { w *= max / h; h = max; }
    this.leaf.art = this.leaf.pic = true; this.put({ k: 'art', n, x: (W - w) / 2, w }, h); title(0, this.leaf.y + px * 1.5, W); this.leaf.y += px * 0.95;
  }
  heading(b) {
    const id = this.wid, W = frame(false).w, px = this.px, page = b.page, s = b.level === 2 ? px * 1.3 : b.quiet ? px : px * 1.06, f = `${b.level === 2 || b.quiet ? '700' : 'italic 700'} ${s}px ${serif}`;
    const lines = breakLines(splitLong(this.recast(this.number(words([{ t: b.text }], 10), page), f), W), W, measure(f, ' '), 0), hl = s * 1.18, pre = this.leaf?.y ? b.quiet ? this.lastType === 'h' ? px * 0.1 : px * 0.45 : px * 0.95 : 0;
    this.room(pre + lines.length * hl + px * 0.3 + px * LEAD * 2.4, page); this.leaf.y += this.leaf.y ? pre : 0; if (!b.quiet) this.heads.push({ text: b.text, level: b.level, page, leaf: this.leaves.length, w: id });
    for (const l of lines) this.put({ k: 'line', l: { ...l, last: true }, sp: measure(f, ' '), px: s, lh: hl, align: 'left' }, hl);
    this.leaf.y += px * 0.28; this.opening = this.opening && this.lastType === 'h1'; this.lastType = 'h';
  }
  gapBefore(b) {
    if (!this.leaf?.y) return; const px = this.px, l = this.lastType;
    this.leaf.y += b.type === 'cap' ? px * 0.1 : l === 'cap' || l === 'fig' ? px * 0.8 : l === 'h1' || l === 'h' || l === 'pause' ? 0 : b.rag ? px * 0.2 : b.tight ? 0 : b.type !== l ? px * 0.4 : b.type === 'li' ? px * 0.14 : b.align ? px * 0.3 : 0;
  }
  figure(b, next) {
    const W = frame(false).w, H = this.H;
    const cap = next?.type === 'cap' ? this.px * 1.3 * Math.ceil(next.text.length / 60) + 10 : 0;
    if (b.whole) { this.fresh(b.page); const w = Math.min(W, H * b.aspect), h = w / b.aspect; this.put({ k: 'fig', fig: b, x: (W - w) / 2, w, h }, h); this.leaf.y = H; this.leaf.bare = true; this.lastType = 'fig'; return; }
    const pt = b.rect.x1 - b.rect.x0; // never blow a small figure up past 2.7x its printed size at body scale
    let w = Math.min(W, pt * (b.plain ? 3.5 : 5.4)), h = w / b.aspect; if (b.slide) [w, h] = this.slideFigure(b); const max = H * 0.8 - cap; if (h > max) { h = max; w = h * b.aspect; }
    const gap = this.leaf?.y ? this.px * 0.6 : 0, need = h + cap;
    if (this.leaf && this.leaf.y + gap + need > H) { const left = H - this.leaf.y - gap - cap; if (left > h * 0.72) { h = left; w = h * b.aspect; } else this.fresh(b.page); if (b.pals && h < this.slideFigure(b)[1]) w = this.slideFigure(b)[0] * h / this.slideFigure(b)[1]; }
    if (!this.leaf) this.fresh(b.page);
    if (this.leaf.y) this.leaf.y += gap;
    this.leaf.pageEnd = Math.max(this.leaf.pageEnd, b.page);
    if (b.pals) { const gap = this.px * 0.6, all = [b, ...b.pals]; let x = (W - w - gap * b.pals.length) / 2; all.forEach((f, i) => { this.put({ k: 'fig', fig: f, x, w: h * f.aspect, h }, i < b.pals.length ? 0 : h + this.px * 0.3); x += h * f.aspect + gap; }); }
    else this.put({ k: 'fig', fig: b, x: (W - w) / 2, w, h }, h + this.px * 0.3); this.lastType = 'fig';
  }
}

/* ---------------------------------------------------------------- painting */

// Where each word of a set line sits.
function place(it, x, W) {
  const { l } = it; let gap = it.sp, X = x + l.x; const gaps = l.ws.filter((w, i) => i && !w.tight).length;
  if (it.align === 'center') X = x + (W - l.nat) / 2;
  else if (it.align === 'just' && gaps) { const s = it.sp + (l.W - l.nat) / gaps; if (s < it.sp || (!l.last && s < it.sp * (gaps > 3 ? 7 : 3))) gap = s; }
  return l.ws.map((w, i) => { if (i && !w.tight) X += gap; const at = X; X += w.w; return at; });
}
// Every word on a leaf with its box, for finding, selecting and marking text.
export function wordsOn(leaf, index) {
  const f = frame(index % 2 === 1), out = [];
  for (const it of leaf.items) {
    if (it.k === 'cap' && it.drop.id !== undefined) out.push({ id: it.drop.id, pg: it.drop.pg, t: it.drop.letter, x: f.x, y: f.y + it.y, w: it.drop.w, h: it.lh * 3 });
    if (it.k !== 'line') continue; const at = place(it, f.x, f.w);
    it.l.ws.forEach((w, i) => out.push({ id: w.id, pg: w.pg, t: (w.pre || '') + w.p.map(p => p.t).join(''), tight: w.tight, x: at[i], y: f.y + it.y, w: w.w, h: it.lh }));
  }
  return out;
}

// A break in the text: three spaced asterisks.
function pause(g, x, y, col) { g.fillStyle = col; g.textAlign = 'center'; g.font = `400 40px ${serif}`; for (const d of [-62, 0, 62]) g.fillText('*', x + d, y + 14); }
// Prints part of a PDF page in the book's own ink: greys only, and turned to
// light-on-dark for black paper unless it is a photograph. What is already light
// on dark stays that way on black paper, and formulas turn to suit the paper.
export function inked(src, sx, sy, sw, sh, w, h, dark, grey = true, fig = {}) {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (!dark && !grey) return { c, photo: false, black: false }; const im = g.getImageData(0, 0, c.width, c.height), d = im.data; let mid = 0, n = 0;
  for (let i = 0; i < d.length; i += 4 * 37) { const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; n++; if (v > 40 && v < 225) mid++; } 
  const edge = [], at = (x, y) => { const i = (Math.min(c.height - 1, y) * c.width + Math.min(c.width - 1, x)) * 4; edge.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11); }; const m = Math.ceil(Math.min(c.width, c.height) * 0.012); for (let k = 0; k < 64; k++) { const x = m + Math.floor(k / 64 * (c.width - 2 * m)), y = m + Math.floor(k / 64 * (c.height - 2 * m)); at(x, m); at(x, c.height - 1 - m); at(m, y); at(c.width - 1 - m, y); }
  const rim = edge.sort((a, b) => a - b)[128], black = rim < 90, photo = mid / n > (fig.raster ? 0.3 : 0.5) || !!fig.raster && !black && rim < 200, flip = dark ? !black : black && !!fig.math;
  // A formula from a tinted box: only its ink is printed, not the tint.
  if (grey && fig.math && rim > 40 && rim < 235) {
    const off = i => Math.abs(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 - rim); let far = 40; for (let i = 0; i < d.length; i += 4) far = Math.max(far, off(i));
    for (let i = 0; i < d.length; i += 4) { const u = 255 * Math.max(0, off(i) - 12) / (far - 12); d[i] = d[i + 1] = d[i + 2] = dark ? u : 255 - u; } g.putImageData(im, 0, 0); return { c, photo: false };
  }
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
    if (grey) { const u = black && !fig.raster ? Math.max(d[i], d[i + 1], d[i + 2]) : v; d[i] = d[i + 1] = d[i + 2] = flip && !photo ? 255 - u : u; }
    else if (!photo && flip) { const k = 255 - 2 * v; d[i] += k; d[i + 1] += k; d[i + 2] += k; } // flip lightness, keep the hue
  }
  g.putImageData(im, 0, 0); return { c, photo };
}
function print(g, art, x, y, w, h, dark) { g.save(); g.globalCompositeOperation = art.photo && dark ? 'source-over' : dark ? 'screen' : 'multiply'; g.globalAlpha = dark ? 0.88 : 1; g.drawImage(art.c, x, y, w, h); g.restore(); }
async function drawFigure(g, src, f, x, y, w, h, dark, k) {
  const page = await src.pdf.getPage(f.page), pw = page.getViewport({ scale: 1 }).width;
  const need = Math.min(4000, Math.ceil(pw * (w * k * 1.1) / (f.rect.x1 - f.rect.x0) / 500) * 500);
  const c = await src.render(f.page, need, f.hide), q = c.width / pw;
  print(g, inked(c, f.rect.x0 * q, f.rect.y0 * q, (f.rect.x1 - f.rect.x0) * q, (f.rect.y1 - f.rect.y0) * q, w * k, h * k, dark, true, f), x, y, w, h, dark);
}
const spaced = (g, t, x, y, f, ls, align) => { g.font = f; g.letterSpacing = ls + 'px'; g.textAlign = 'left'; const w = g.measureText(t).width - ls; g.fillText(t, align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, y); g.letterSpacing = '0px'; };
const clip = (t, f, ls, W) => { if (measure(f, t, ls) <= W) return t; while (t.length > 4 && measure(f, t + '…', ls) > W) t = t.slice(0, -1); return t.trimEnd() + '…'; };

// Pages are painted at `k` times normal size when they are about to be magnified.
export async function paintLeaf(g, leaf, { index, paper, src, title, theme = 'light', k = 1 }) {
  const verso = index % 2 === 1, f = frame(verso), ink = INK[theme], dark = theme === 'dark';
  g.setTransform(k, 0, 0, k, 0, 0); g.drawImage(paper, 0, 0, PW, PH); g.textBaseline = 'alphabetic';
  for (const it of [...leaf.items].sort((a, b) => (b.k === 'art') - (a.k === 'art'))) {
    const y = f.y + it.y;
    if (it.k === 'line') {
      const at = place(it, f.x, f.w), base = y + it.lh * 0.72; g.fillStyle = it.soft ? ink.soft : ink.ink; g.textAlign = 'left';
      it.l.ws.forEach((w, i) => { let X = at[i]; for (const p of w.p) { g.font = p.f; g.letterSpacing = (p.ls || 0) + 'px'; g.fillText(p.t, X, base - (p.dy || 0)); X += p.w; } }); g.letterSpacing = '0px';
    } else if (it.k === 'cap') { const d = it.drop; g.fillStyle = ink.ink; g.textAlign = 'left'; g.font = d.f; g.fillText(d.letter, f.x + d.dx, y + d.base); if (d.lead) { g.font = font(null, it.lh / LEAD); g.textAlign = 'right'; g.fillText(d.lead, f.x + d.dx - 4, y + it.lh * 0.72); } }
    else if (it.k === 'art') await drawArt(g, it.n, f.x + it.x, y, it.w, dark, it.clear);
    else if (it.k === 'rule') { g.fillStyle = it.bold ? ink.soft : ink.faint; g.globalAlpha = it.bold ? 1 : 0.45; g.fillRect(f.x, y, it.w, it.bold ? 2.4 : 1.4); g.globalAlpha = 1; }
    else if (it.k === 'pause') pause(g, f.x + f.w / 2, y + 30, ink.soft);
    else if (it.k === 'mark') {
      g.fillStyle = ink.ink; if (/[\dA-Za-z]/.test(it.mark)) { g.font = font(null, it.px); g.textAlign = 'right'; g.fillText(it.mark, f.x + (it.x || 0) + it.px * 1.24, y + it.lh * 0.72); }
      else { g.beginPath(); g.arc(f.x + (it.x || 0) + it.px * 0.86, y + it.lh * 0.5, it.px * 0.095, 0, 7); g.fill(); }
    } else if (it.k === 'fig') await drawFigure(g, src, it.fig, f.x + it.x, y, it.w, it.h, dark, k);
  }
  if (leaf.plate) return;
  g.fillStyle = ink.soft; const small = `400 25px ${serif}`;
  if (!leaf.art && !leaf.bare) { const name = verso ? title : leaf.run || title; spaced(g, clip((measure(small, name.toUpperCase(), 4.4) > 860 ? name.split(': ')[0] : name).toUpperCase(), small, 4.4, 860), f.x + f.w / 2, 126, small, 4.4, 'center'); }
  g.font = `400 32px ${serif}`; g.textAlign = 'center'; g.fillText(String(index + 1), f.x + f.w / 2, PH - 112);
}

function wrap(text, f, W) { const out = []; let l = ''; for (const w of text.split(/\s+/).flatMap(w => measure(f, w) > W ? w.match(/.{1,16}/gu) : [w])) { const n = l ? l + ' ' + w : w; if (l && measure(f, n) > W) { out.push(l); l = w; } else l = n; } if (l) out.push(l); return out; }


export async function paintTitle(g, { title, author, note, paper, theme = 'light', k = 1 }) {
  const ink = INK[theme]; g.setTransform(k, 0, 0, k, 0, 0); g.drawImage(paper, 0, 0, PW, PH); g.fillStyle = ink.ink; const cx = PW / 2 + 12, T = title.toUpperCase();
  let px = 128, f, lines; do { px -= 6; f = `400 ${px}px ${serif}`; lines = wrap(T, f, 1010 - px * 0.9); } while (px > 46 && (lines.length > 4 || lines.length * px > 520));
  lines = lines.slice(0, 8); let y = 470 - lines.length * px * 0.58; for (const l of lines) { spaced(g, l, cx, y, f, px * 0.05, 'center'); y += px * 1.16; }
  g.textAlign = 'center'; if (author) { y += 10; g.font = `italic 400 50px ${serif}`; for (const l of wrap(author, g.font, 820).slice(0, 3)) { g.fillText(l, cx, y); y += 60; } }
  const n = TITLES[hash(title) % TITLES.length], w = ART[n].size ? 560 : 1040, h = w * ART[n].h / ART[n].w; await drawArt(g, n, cx - w / 2, PH - 330 - h, w, theme === 'dark'); g.fillStyle = ink.soft; g.textAlign = 'center'; g.font = `400 32px ${serif}`; g.fillText(note, cx, PH - 170);
}
const TITLES = ['trees', 'fox', 'heron', 'stag'];
export const hash = t => { let h = 7; for (const c of t) h = (h * 31 + c.codePointAt(0)) >>> 0; return h % 97; };
export function paintEnd(g, { colophon, paper, theme = 'light', k = 1 }) {
  const ink = INK[theme]; g.setTransform(k, 0, 0, k, 0, 0); g.drawImage(paper, 0, 0, PW, PH); if (!colophon) return;
  g.fillStyle = ink.ink; g.textAlign = 'center'; g.font = `italic 400 58px ${serif}`; g.fillText('The End', PW / 2 + 12, PH * 0.42); g.fillStyle = ink.soft; g.font = `400 30px ${serif}`; g.fillText('Drawings by Arthur Rackham, 1912', PW / 2 + 12, PH - 170);
}
export async function paintOriginal(g, { page, paper, src, theme = 'light', k = 1 }) {
  g.setTransform(k, 0, 0, k, 0, 0); g.drawImage(paper, 0, 0, PW, PH); const dark = theme === 'dark', c = await src.render(page, PW * k), b = originalBox(c.width / c.height);
  print(g, inked(c, 0, 0, c.width, c.height, b.w * k, b.h * k, dark, false), b.x, b.y, b.w, b.h, dark);
}
export function originalBox(aspect) { const W = PW - 60, H = PH - 60, w = Math.min(W, H * aspect), h = w / aspect; return { x: (PW - w) / 2, y: (PH - h) / 2, w, h }; }
export { rng };
