// Turns each PDF page into an ordered list of semantic blocks (headings,
// paragraphs, list items, captions, figures) for the storybook view.
import { OPS, Util } from 'pdfjs-dist';
import { Deck, isDeck } from './slides.js';

const median = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0;
const area = r => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
const near = (a, b, d) => a.x0 - d < b.x1 && b.x0 - d < a.x1 && a.y0 - d < b.y1 && b.y0 - d < a.y1;
const join = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const TERMINAL = /[.!?:;”"’)\]]\s*$/;
const BULLET = /^([•◦▪●○■–—*·‣❖➢✓-]|\(?\d{1,2}[.)]|\(?[a-z][.)])\s+/;

const IMAGES = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);

export class Source {
  constructor(pdf, info, task) {
    this.pdf = pdf; this.info = info; this.task = task;
    this.numPages = pdf.numPages;
    this.furniture = new Map(); // running heads and feet, seen page after page
    this.renders = new Map();
    this.bodySize = 0;
    this.texts = new Map();     // where the words are on each original page
  }
  destroy() { this.renders.clear(); return this.task.destroy(); }

  // Renders a page to a canvas `width` pixels wide; the few most recent are kept.
  // `hide` numbers the pieces of text to leave out, because the book sets them itself,
  // and pictures ('i2' is the third) that lie over the one being printed.
  render(n, width, hide = []) {
    const key = n + ':' + width + ':' + hide.join();
    let p = this.renders.get(key);
    if (!p) {
      p = (async () => {
        const page = await this.pdf.getPage(n);
        const vp1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: Math.min(width / vp1.width, 4200 / vp1.height) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(vp.width + 0.01)); canvas.height = Math.max(1, Math.floor(vp.height + 0.01)); // never wider than the page, or its edge shows as a white line
        const gone = new Set(hide), at = []; let seen = 0, shown = 0;
        const operationsFilter = !gone.size ? null : (i, list) => { while (at.length <= i) { const f = list.fnArray[at.length]; at.push(f === OPS.showText ? seen++ : IMAGES.has(f) ? 'i' + shown++ : -1); } return !gone.has(at[i]); };
        await page.render({ canvas, viewport: vp, operationsFilter }).promise;
        return mend(canvas);
      })();
      this.renders.set(key, p);
      p.catch(() => this.renders.delete(key));
      if (this.renders.size > 4) this.renders.delete(this.renders.keys().next().value);
    }
    return p;
  }

  forget(n, width, hide = []) { this.renders.delete(n + ':' + width + ':' + hide.join()); }

  // Only the words of a page, without following its drawing.
  async words(n) {
    const page = await this.pdf.getPage(n), vp = page.getViewport({ scale: 1 }), r = this.pieces(page, vp, await page.getTextContent()); page.cleanup();
    return { n, w: vp.width, h: vp.height, ...r };
  }
  async raw(n) {
    const page = await this.pdf.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const [tc, ol] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
    const { items, chars, junk } = this.pieces(page, vp, tc, ol);
    this.lastBackdrop = null; const { figs, pics, grids } = this.figures(ol, vp, items); this.texts.set(n, { w: vp.width, h: vp.height, items: items.map(({ str, x0, x1, y0, y1 }) => ({ str, x0, x1, y0, y1 })) });
    page.cleanup();
    return { n, w: vp.width, h: vp.height, items, figs, pics, grids, backdrop: this.lastBackdrop, chars, unreadable: chars > 0 && junk / chars > 0.15 };
  }
  pieces(page, vp, tc, ol) {
    const styles = {}, drawn = ol && this.link(tc.items, ol);
    for (const f of Object.keys(tc.styles)) {
      let name = tc.styles[f].fontFamily || '', o = {};
      try { if (page.commonObjs.has(f)) { o = page.commonObjs.get(f) || {}; name += ' ' + (o.name || ''); } } catch { /* unnamed font */ }
      styles[f] = { i: !!o.italic || /ital|obliq/i.test(name), b: !!o.bold || /bold|black|heavy|semib|demi/i.test(name), m: /mono|courier|consol|menlo/i.test(name), x: /CMMI|CMSY|CMEX|MSBM|MSAM|math/i.test(name) };
    }
    const items = [];
    let junk = 0, chars = 0;
    for (const [k, it] of tc.items.entries()) {
      if (!it.str || !it.str.trim()) continue;
      const m = Util.transform(vp.transform, it.transform);
      const size = Math.hypot(m[2], m[3]);
      if (size < 2 || Math.abs(m[1]) > 0.15 * Math.hypot(m[0], m[1])) continue; // rotated side-notes
      chars += it.str.length;
      junk += (it.str.match(/[\u0000-\u0008\uE000-\uF8FF\uFFFD\u0590-\u08FF]/g) || []).length;
      // Trim padding spaces so the box covers the ink only.
      const lead = it.str.length - it.str.trimStart().length, cw = it.width / it.str.length;
      const x0 = m[4] + lead * cw * 0.6;
      items.push({ str: it.str.trim(), x0, x1: Math.max(x0 + 1, m[4] + it.width - (it.str.length - it.str.trimEnd().length) * cw * 0.6), base: m[5], y0: m[5] - size * 0.78, y1: m[5] + size * 0.22, size, st: styles[it.fontName] || {}, fn: it.fontName, ...drawn?.[k] });
      // A shadow is the same words printed twice, a hair apart. Only the top copy is kept.
      const top = items.at(-1), under = items.findLastIndex((o, i) => i < items.length - 1 && o.str === top.str && Math.abs(o.size - top.size) < 0.5 && Math.abs(o.x0 - top.x0) < size * 0.13 && Math.abs(o.base - top.base) < size * 0.13);
      if (under >= 0) { const [o] = items.splice(under, 1); if (top.ops) top.ops = [...top.ops, ...(o.ops || [])]; chars -= it.str.length; }
    }
    return { items, chars, junk };
  }
  // Which drawing steps printed each piece of text, and in what colour.
  link(items, ol) {
    const flat = t => t.normalize('NFKC').replace(/\s+/g, ''), shows = []; let col = '', k = 0; const stack = [];
    ol.fnArray.forEach((f, i) => { const a = ol.argsArray[i]; if (f === OPS.save) stack.push(col); else if (f === OPS.restore) col = stack.pop() ?? col; else if (f === OPS.setFillRGBColor) col = String(a.length > 1 ? [...a] : a[0]); else if (f === OPS.showText) shows.push({ k: k++, col, t: flat(a[0].map(g => g?.unicode || '').join('')) }); });
    if (shows.map(s => s.t).join('') !== items.map(t => flat(t.str || '')).join('')) return null;
    const out = []; let s = 0, used = 0;
    for (const it of items) { let left = flat(it.str || '').length; const ops = []; let c; while (left > 0) { while (used >= shows[s].t.length) { s++; used = 0; } c ??= shows[s].col; if (ops.at(-1) !== shows[s].k) ops.push(shows[s].k); const take = Math.min(left, shows[s].t.length - used); left -= take; used += take; } out.push({ ops, col: c }); }
    return out;
  }

  // Finds pictures and vector drawings by following the drawing operators.
  figures(ol, vp, items) {
    let ctm = vp.transform; const stack = []; const boxes = []; let shown = 0, said = 0; // pictures and pieces of text drawn so far
    const PW = vp.width, PH = vp.height;
    const push = (r, kind, id) => {
      const v = Util.transform(ctm, [1, 0, 0, 1, 0, 0]);
      const pts = [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]].map(([x, y]) => [v[0] * x + v[2] * y + v[4], v[1] * x + v[3] * y + v[5]]);
      const b = { x0: Math.max(0, Math.min(...pts.map(p => p[0]))), x1: Math.min(PW, Math.max(...pts.map(p => p[0]))), y0: Math.max(0, Math.min(...pts.map(p => p[1]))), y1: Math.min(PH, Math.max(...pts.map(p => p[1]))) };
      if (!(b.x1 >= b.x0 && b.y1 >= b.y0)) return;
      if (area(b) > 0.8 * PW * PH) { this.lastBackdrop = kind; return; }
      boxes.push({ ...b, n: 1, img: kind === 'img', id, k: shown, at: said });
    };
    const unit = [0, 0, 1, 1];
    for (let i = 0; i < ol.fnArray.length && boxes.length < 6000; i++) {
      const a = ol.argsArray[i];
      switch (ol.fnArray[i]) {
        case OPS.save: stack.push(ctm); break;
        case OPS.restore: ctm = stack.pop() || ctm; break;
        case OPS.transform: ctm = Util.transform(ctm, a); break;
        case OPS.paintFormXObjectBegin: stack.push(ctm); if (a?.[0]) ctm = Util.transform(ctm, a[0]); break;
        case OPS.paintFormXObjectEnd: ctm = stack.pop() || ctm; break;
        case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject: push(unit, 'img', typeof a[0] === 'string' ? a[0] : ''); shown++; break;
        case OPS.showText: said++; break;
        case OPS.constructPath: if (a[0] !== OPS.endPath && a[2]) push(a[2], 'path'); break;
      }
    }
    // Merge neighbours into whole figures.
    const cells = boxes.filter(b => !b.img), gather = boxes => { const cl = [];
    for (let b of boxes) {
      if (!b.img && (b.x1 - b.x0 < 0.5 && b.y1 - b.y0 < 0.5)) continue;
      for (let k = cl.length - 1; k >= 0; k--) if (near(cl[k], b, 7)) { const c = cl.splice(k, 1)[0]; b = { ...join(b, c), n: b.n + c.n, img: b.img || c.img, m: [...(b.m || [b]), ...(c.m || [c])] }; k = cl.length; }
      cl.push(b);
    } return cl; }, cl = gather(boxes);
    const inside = (r, t) => { const x = (t.x0 + t.x1) / 2, y = (t.y0 + t.y1) / 2; return x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1; };
    const grids = cl.filter(c => !c.img && c.n > 3 && c.x1 - c.x0 > 120 && c.y1 - c.y0 > 40).map(c => grid(c, cells.filter(b => inside(c, b) || near(c, b, 0.5)), items)).filter(Boolean);
    const figs = cl.filter(c => {
      const w = c.x1 - c.x0, h = c.y1 - c.y0;
      if (c.img) return w > 26 && h > 26;
      if (c.n < 4 || w < 60 || h < 40) return false;
      const t = items.filter(i => inside(c, i));               // a boxed paragraph is text, not a drawing
      const long = t.filter(i => i.str.length > 34).reduce((s, i) => s + i.str.length, 0);
      return long < 160;
    });
    const pics = figs.flatMap(f => apart(f, items, gather));
    // Pull in short labels hugging the figure (axis ticks, callouts).
    for (const f of figs) for (let pass = 0; pass < 2; pass++) for (const t of items)
      if (t.str.length < 22 && !BULLET.test(t.str + ' ') && !/^(fig|table|plate|chart)/i.test(t.str) && !inside(f, t) && near(f, t, 9) && !items.some(o => o !== t && Math.abs(o.base - t.base) < 3 && o.x0 < t.x1 + 14 && t.x0 < o.x1 + 14 && o.str.length > 26 && !inside(f, o))) Object.assign(f, join(f, t));
    const outer = (f, i, all) => !all.some((g, j) => j !== i && area(g) > area(f) && inside(g, f));
    return { grids, pics: pics.filter(f => outer(f, 0, pics) && !grids.some(g => inside(g, f))), figs: figs.map(f => ({ x0: Math.max(0, f.x0 - 3), y0: Math.max(0, f.y0 - 3), x1: Math.min(PW, f.x1 + 3), y1: Math.min(PH, f.y1 + 3), fig: true })).filter(outer) };
  }

  // The PDF's own table of contents, if it has a useful one.
  outline() {
    return this.toc ??= (async () => {
      const out = [], walk = async (list, level) => { for (const o of list || []) { if (out.length > 400) return; try { const d = typeof o.dest === 'string' ? await this.pdf.getDestination(o.dest) : o.dest, r = d?.[0], page = typeof r === 'number' ? r + 1 : r ? await this.pdf.getPageIndex(r) + 1 : 0; if (page && o.title.trim()) out.push({ text: o.title.trim(), level, page }); } catch { /* a broken link in the file */ } if (level < 3) await walk(o.items, level + 1); } };
      await walk(await this.pdf.getOutline().catch(() => null), 1); return out.length > 2 ? out : null;
    })();
  }

  // Learns the body size and running headers from the opening pages.
  async survey(count = 8) {
    this.first = [];
    const hist = new Map(), seen = new Map();
    for (let n = 1; n <= Math.min(count, this.numPages); n++) {
      const r = await this.raw(n); this.first[n] = r;
      for (const it of r.items) {
        const k = Math.round(it.size * 2) / 2; hist.set(k, (hist.get(k) || 0) + it.str.length);
        if (it.y1 < r.h * 0.1 || it.y0 > r.h * 0.9) { const s = furn(it); seen.set(s, (seen.get(s) || 0) + 1); }
      }
    }
    this.bodySize = [...hist].sort((a, b) => b[1] - a[1])[0]?.[0] || 11;
    for (const [s, c] of seen) if (c >= 3) this.furniture.set(s, c);
    if (isDeck(this.first.filter(Boolean))) { this.deck = new Deck(this); this.template = this.first.filter(p => p?.backdrop === 'img').length > 2; await this.deck.learn(this.first); }
  }

  async blocks(n) {
    const read = async n => (this.first ??= [])[n] ??= await this.raw(n), r = await read(n), next = this.deck && n < this.numPages ? await read(n + 1) : null;
    delete this.first[n];
    if (this.deck && !r.unreadable) { r.photo = r.backdrop === 'img' && !this.template; return this.deck.blocks(r, next); }
    const whole = [{ type: 'fig', page: n, rect: { x0: 0, y0: 0, x1: r.w, y1: r.h }, aspect: r.w / r.h, whole: true }];
    let items = r.items.filter(it => !((it.y1 < r.h * 0.1 || it.y0 > r.h * 0.9) && (this.furniture.has(furn(it)) || /^[-–—\s]*(page\s*)?(\d{1,4}|[ivxl]{1,6})(\s*(of|\/)\s*\d+)?[-–—\s]*$/i.test(it.str))));
    if (r.unreadable || !items.length && !r.figs.length) return r.chars || r.backdrop === 'img' ? whole : items.length ? whole : [];
    const inFig = it => r.figs.some(f => (it.x0 + it.x1) / 2 > f.x0 && (it.x0 + it.x1) / 2 < f.x1 && (it.y0 + it.y1) / 2 > f.y0 && (it.y0 + it.y1) / 2 < f.y1);
    items = items.filter(it => !inFig(it));
    const body = this.bodySize;
    const out = [];
    for (const g of regions([...items, ...r.figs], body)) {
      if (g.table) { const b = g.items.reduce(join); out.push(fig(n, { x0: Math.max(0, b.x0 - 5), y0: Math.max(0, b.y0 - 5), x1: Math.min(r.w, b.x1 + 5), y1: Math.min(r.h, b.y1 + 5) })); }
      else out.push(...paragraphs(g.items, body, n));
    }
    return out;
  }
}

// On a slide, a box of text with a picture laid over it is text and a picture,
// and photographs that overlap are printed one by one, each whole.
function apart(f, items, gather) {
  if (!f.img || !f.m) return [{ ...f }]; const whole = (r, t) => t.x0 > r.x0 - 2 && t.x1 < r.x1 + 2 && t.y0 > r.y0 - 3 && t.y1 < r.y1 + 3;
  const imgs = f.m.filter(b => b.img), panels = f.m.filter(b => !b.img && b.y1 - b.y0 > 14 && items.some(t => t.str.length > 30 && /\p{L}{3,}\s+\p{L}{3,}/u.test(t.str) && whole(b, t) && !imgs.some(i => whole(i, t))));
  const rest = panels.length ? gather(f.m.filter(b => b.img || !panels.includes(b) && !panels.some(p => whole(p, b)))).filter(c => c.img) : [f];
  return rest.flatMap(c => {
    const l = (c.m || [c]).filter(b => b.img).sort((a, b) => a.k - b.k), cross = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const laid = (a, b) => { const s = cross(a, b) / Math.min(area(a), area(b)); return s > 0.04 && s < 0.9 && Math.min(area(a), area(b)) > 3000; };
    if (l.length < 2 || l.length > 6 || !l.every((a, i) => l.some((b, j) => i !== j && laid(a, b)))) return [{ ...c }];
    return l.map((a, i) => ({ ...a, over: l.slice(i + 1).filter(b => cross(a, b) > 0).map(b => 'i' + b.k) }));
  });
}

// Some dark slides stop a hair short of the page's edge, which shows as a white
// line. The colour beside it is drawn over the gap.
function mend(c) {
  const g = c.getContext('2d'), W = c.width, H = c.height;
  for (const [side, far] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
    const L = side ? H : W, S = side ? W : H, deep = Math.ceil(L * 0.004) + 2; if (deep * 4 > L) continue;
    const d = (side ? g.getImageData(0, far ? H - deep : 0, W, deep) : g.getImageData(far ? W - deep : 0, 0, deep, H)).data, at = (k, s) => { const e = far ? deep - 1 - k : k, i = (side ? e * W + s : s * deep + e) * 4; return Math.max(d[i], d[i + 1], d[i + 2]); };
    const spots = Array.from({ length: 24 }, (_, i) => Math.floor((i + 0.5) / 24 * S)), all = (k, f) => spots.filter(s => f(at(k, s))).length >= 22; if (!all(0, v => v > 120) || !all(deep - 1, v => v < 70)) continue;
    let k = 1; while (k < deep - 1 && !all(k, v => v < 70)) k++; const from = far ? L - 1 - k : k, to = far ? L - k : 0;
    if (side) g.drawImage(c, 0, from, W, 1, 0, to, W, k); else g.drawImage(c, from, 0, 1, H, to, 0, k, H);
  }
  return c;
}

// A ruled table: its lines give the rows and columns, and most cells hold words.
function grid(c, boxes, items) {
  const edges = v => { const out = []; for (const x of v.sort((a, b) => a - b)) if (!out.length || x - out.at(-1) > 5) out.push(x); return out; };
  const xs = edges(boxes.filter(b => b.y1 - b.y0 > 9).flatMap(b => [b.x0, b.x1])), ys = edges(boxes.filter(b => b.x1 - b.x0 > 20).flatMap(b => [b.y0, b.y1])), C = xs.length - 1, R = ys.length - 1;
  if (C < 2 || R < 2 || C > 12 || R > 60) return null; const rows = Array.from({ length: R }, () => Array.from({ length: C }, () => []));
  for (const t of items) { const y = (t.y0 + t.y1) / 2, x = t.x0 + 2, r = ys.findLastIndex(v => v <= y), q = xs.findLastIndex(v => v <= x); if (r >= 0 && r < R && q >= 0 && q < C) { if (t.x1 > xs[q + 1] + 6) return null; rows[r][q].push(t); } }
  const used = rows.filter(r => r.some(q => q.length)), full = used.flat().filter(q => q.length).length; return used.length > 1 && full >= used.length * C * 0.6 && used.length >= R * 0.6 ? { x0: xs[0], x1: xs[C], y0: ys[0], y1: ys[R], rows: used } : null;
}
const furn = it => it.str.replace(/\d+/g, '#').trim() + '@' + Math.round(it.y0 / 6);
const fig = (page, r) => ({ type: 'fig', page, rect: r, aspect: (r.x1 - r.x0) / (r.y1 - r.y0) });

// Splits a page into reading-order regions by finding the tallest band of rows
// that shares an empty vertical gutter. Narrow cells mark the band as a table.
function regions(items, body) {
  if (!items.length) return [];
  const rows = [];
  for (const it of [...items].sort((a, b) => a.y0 - b.y0)) {
    const r = rows.at(-1);
    if (r && it.y0 < r.y1 - Math.min(2, body * 0.25)) { r.items.push(it); r.y1 = Math.max(r.y1, it.y1); } else rows.push({ y1: it.y1, items: [it] });
  }
  const X0 = Math.min(...items.map(i => i.x0)), X1 = Math.max(...items.map(i => i.x1));
  const bw = 2, N = Math.ceil((X1 - X0) / bw) + 1, minGap = Math.max(9, body * 0.95);
  let best = null;
  for (let i = 0; i < rows.length; i++) {
    const cov = new Uint8Array(N); let band = [];
    for (let j = i; j < rows.length; j++) {
      for (const it of rows[j].items) cov.fill(1, Math.max(0, Math.floor((it.x0 - X0) / bw)), Math.ceil((it.x1 - X0) / bw));
      band = band.concat(rows[j].items);
      const gaps = []; let run = 0, started = false;
      for (let k = 0; k < N; k++) { if (cov[k]) { if (started && run * bw >= minGap) gaps.push(X0 + (k - run / 2) * bw); run = 0; started = true; } else run++; }
      if (!gaps.length) { if (cov.reduce((a, b) => a + b, 0) > N * 0.62) break; continue; } // one side may start higher
      if (best && band.length <= best.items.length) continue;
      const good = gaps.map(x => gutter(band, x, body)).filter(Boolean);
      if (good.length) best = { i, j, items: band, cut: good.find(g => !g.table) || good[0] };
    }
  }
  if (!best) return [{ items }];
  if (best.cut.table) { // rows with text on one side only are headings or prose, not table rows
    const both = r => r.items.some(t => t.x1 <= best.cut.x + 1) && r.items.some(t => t.x1 > best.cut.x + 1);
    while (best.i < best.j && !both(rows[best.i])) best.i++;
    while (best.j > best.i && !both(rows[best.j])) best.j--;
    best.items = rows.slice(best.i, best.j + 1).flatMap(r => r.items);
  }
  const pick = (a, b) => regions(rows.slice(a, b).flatMap(r => r.items), body);
  const mid = best.cut.table ? [{ items: best.items, table: true }]
    : [...regions(best.items.filter(t => t.x1 <= best.cut.x + 1), body), ...regions(best.items.filter(t => t.x1 > best.cut.x + 1), body)];
  return [...pick(0, best.i), ...mid, ...pick(best.j + 1, rows.length)];
}

function isMath(lines, t) {
  if (t.length > 90 || (t.match(/\p{L}{4,}/gu) || []).length > 1) return false;
  const all = lines.flatMap(l => l.items), n = all.reduce((s, i) => s + i.str.length, 0), m = all.filter(i => i.st.x).reduce((s, i) => s + i.str.length, 0) + (t.match(/[\u{1D400}-\u{1D7FF}∑∫√∏∂∞≤≥±]/gu) || []).length;
  return m / n > 0.22;
}

function gutter(band, x, body) {
  const side = f => {
    const it = band.filter(f), text = it.filter(t => !t.fig), lines = new Map();
    for (const t of text) { const k = [...lines.keys()].find(b => Math.abs(b - t.base) < body * 0.4) ?? t.base; lines.set(k, (lines.get(k) || 0) + t.str.length + 1); }
    return { rows: lines.size, avg: lines.size ? [...lines.values()].reduce((a, b) => a + b, 0) / lines.size : 0, figs: it.length - text.length, w: Math.max(...it.map(t => t.x1)) - Math.min(...it.map(t => t.x0)), marks: text.every(t => t.str.length < 4 || BULLET.test(t.str + ' ')) };
  };
  const L = side(t => t.x1 <= x + 1), R = side(t => t.x1 > x + 1);
  if (L.marks && L.w < body * 3 && !L.figs) return null;               // list bullets
  if ((L.figs && !L.rows) || (R.figs && !R.rows)) return L.rows + R.rows >= 4 || L.figs && R.figs ? { x } : null;
  if (L.rows >= 4 && R.rows >= 4 && L.avg > 20 && R.avg > 20) return { x };
  if (L.rows >= 3 && R.rows >= 3 && (L.avg < 20 || R.avg < 20)) return { x, table: true };
  return null;
}

function paragraphs(items, body, page) {
  const lines = [], figs = [];
  for (const it of [...items].sort((a, b) => a.base - b.base || a.x0 - b.x0)) {
    if (it.fig) { figs.push(it); continue; }
    // Superscripts and subscripts join the line they overlap.
    const l = lines.findLast(l => Math.abs(l.base - it.base) < Math.max(l.size, it.size) * 0.45 && it.y0 < l.y1 - 1);
    if (l) { l.items.push(it); if (it.size > l.size) { l.size = it.size; l.base = it.base; } l.x0 = Math.min(l.x0, it.x0); l.x1 = Math.max(l.x1, it.x1); l.y0 = Math.min(l.y0, it.y0); l.y1 = Math.max(l.y1, it.y1); }
    else lines.push({ ...it, items: [it] });
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x0 - b.x0);
    l.runs = []; let prev = null;
    const main = new Map(); for (const t of l.items) main.set(t.size, (main.get(t.size) || 0) + t.str.length);
    l.size = [...main].sort((a, b) => b[1] - a[1])[0][0];
    for (const t of l.items) {
      const sp = prev && t.x0 - prev.x1 > 0.13 * l.size ? ' ' : '';
      const last = l.runs.at(-1), i = !!t.st.i, b = !!t.st.b;
      if (last && last.i === i && last.b === b) last.t += sp + t.str; else l.runs.push({ t: sp + t.str, i, b });
      prev = t;
    }
    l.text = l.runs.map(r => r.t).join('');
    l.bold = l.runs.every(r => r.b); l.mono = l.items.every(t => t.st.m);
  }
  const X0 = Math.min(...lines.map(l => l.x0)), X1 = Math.max(...lines.map(l => l.x1)), W = X1 - X0;
  const lead = median(lines.slice(1).map((l, i) => (l.base - lines[i].base) / l.size).filter(v => v > 0.8 && v < 2.2)) || 1.25;
  const leftEdge = median(lines.map(l => Math.round(l.x0)));
  const wide = lines.length >= 3;
  const out = []; let cur = null, pl = null;
  const seq = [...lines.map(l => ({ y: l.y0, l })), ...figs.map(f => ({ y: f.y0, f }))].sort((a, b) => a.y - b.y);
  const headingish = l => l.size > body * 1.14 || (l.bold && l.text.length < 90 && !/[.,;]$/.test(l.text));
  for (const { l, f } of seq) {
    if (f) { out.push(fig(page, f)); cur = pl = null; continue; }
    const mark = !headingish(l) && BULLET.exec(l.text);
    let fresh = !cur, tight = false, indent = false;
    if (cur) {
      const gap = (l.base - pl.base) / l.size;
      indent = l.x0 - pl.x0 > l.size * 0.75 && l.x0 - leftEdge < l.size * 5 && Math.abs(pl.x0 - leftEdge) < l.size * 0.5;
      const first = l.text.split(/\s/)[0].length * l.size * 0.5;
      const short = wide && pl.x1 + first + l.size * 1.2 < X1 - W * 0.02;
      if (Math.abs(l.size - pl.size) > 0.12 * pl.size || headingish(l) !== headingish(pl) || l.mono !== pl.mono) fresh = true;
      else if (gap > lead * 1.32) fresh = true;
      else if (mark && (cur.type === 'li' || short)) fresh = true;
      else if (cur.type === 'h') fresh = false;
      else if (l.mono) fresh = tight = true;
      else if (indent && cur.type !== 'li') fresh = true;
      else if (short) { fresh = true; tight = !TERMINAL.test(pl.text) || lines.length > 3 && pl.x1 < X0 + W * 0.7 && l.x1 < X0 + W * 0.7; }
    }
    if (!fresh) {
      const last = cur.runs.at(-1), first = l.runs[0];
      let glue = ' ';
      if (/[a-zà-ÿ]-$/.test(last.t) && /^[a-zà-ÿ]/.test(first.t)) { last.t = last.t.slice(0, -1); glue = ''; }
      if (last.i === first.i && last.b === first.b) { last.t += glue + first.t; cur.runs.push(...l.runs.slice(1)); }
      else { first.t = glue + first.t; cur.runs.push(...l.runs); }
      cur.lines.push(l);
    } else {
      cur = { type: 'p', page, runs: l.runs, lines: [l], tight, size: l.size };
      if (l.mono) { cur.type = 'code'; cur.indent = (l.x0 - X0) / l.size; }
      else if (mark) { cur.type = 'li'; cur.mark = mark[1]; l.runs[0].t = l.runs[0].t.slice(mark[0].length); if (!l.runs[0].t && l.runs.length > 1) l.runs.shift(); }
      else if (headingish(l)) cur.type = 'h';
      out.push(cur);
    }
    pl = l;
  }
  for (const b of out) {
    if (!b.lines) continue;
    const t = b.runs.map(r => r.t).join('').trim();
    b.text = t;
    if (b.type === 'h') {
      if (t.length > 170 || b.lines.length > 4 || !/[\p{L}\p{N}]/u.test(t)) { b.type = 'p'; if (b.runs.every(r => r.b)) b.runs.forEach(r => r.b = t.length < 200); }
      else b.level = b.size > body * 1.55 ? 1 : b.size > body * 1.14 ? 2 : 3;
    }
    if (b.type === 'p' && /^(fig(ure|\.)?|table|plate|chart)\s*[\dIVX]+/i.test(t) && t.length < 420) b.type = 'cap';
    if (b.type === 'p' && b.lines.length <= 3 && b.lines.every(l => Math.abs((l.x0 + l.x1) / 2 - (X0 + X1) / 2) < W * 0.03 && l.x1 - l.x0 < W * 0.92) && (b.lines.length > 1 || b.lines[0].x0 - X0 > W * 0.035)) b.align = 'center';
    b.box = b.lines.reduce(join); b.math = b.type === 'p' && isMath(b.lines, t);
    delete b.lines;
  }
  // Displayed formulas are kept as pictures: loose text would scramble them.
  for (let i = 0; i < out.length; i++) {
    if (!out[i].math) continue;
    let a = i, z = i; const stub = b => b && b.type === 'p' && (b.math || b.text.length < 7);
    while (stub(out[a - 1])) a--; while (stub(out[z + 1])) z++;
    const r = out.slice(a, z + 1).map(b => b.box).reduce(join), p = body * 0.35, top = out[a - 1]?.box?.y1 ?? 0, foot = out[z + 1]?.box?.y0 ?? Infinity;
    out.splice(a, z - a + 1, fig(page, { x0: r.x0 - p, y0: Math.min(r.y0, Math.max(r.y0 - p, top)), x1: r.x1 + p, y1: Math.max(r.y1, Math.min(r.y1 + p, foot)) })); out[a].plain = true; i = a;
  }
  return out.filter(b => b.type === 'fig' || b.text);
}
