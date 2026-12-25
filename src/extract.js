// Turns each PDF page into an ordered list of semantic blocks (headings,
// paragraphs, list items, captions, figures) for the storybook view.
import { OPS, Util } from 'pdfjs-dist';
import { Deck, isDeck } from './slides.js';
import { fractions, halves } from './math.js';
import { median, area, near, join } from './boxes.js';

const TERMINAL = /[.!?:;”"’)\]]\s*$/;
const BULLET = /^([\u25A0-\u25B1\u25B4-\u25BC\u25BE-\u25FF\u2605\u2606\u2610-\u2612\u2713-\u2718\u2726-\u2767\u2794-\u27BE\u2B1B\u2B1C\u2B24\u0E4F\uF020-\uF0FF•◦▪●○■◼◻◾▸–—*·‣❖➢✓-]|\(?\d{1,2}[.)]|\(?[a-z][.)]|\(?[A-Z]\))\s+/;

// How many pictures a drawing step prints: a row of them is packed into one step when a page is drawn.
const IMAGES = new Map([[OPS.paintImageXObject, () => 1], [OPS.paintInlineImageXObject, () => 1], [OPS.paintImageMaskXObject, () => 1], [OPS.paintImageXObjectRepeat, a => a[3].length / 2], [OPS.paintImageMaskXObjectRepeat, a => a[5].length / 2], [OPS.paintImageMaskXObjectGroup, a => a[0].length], [OPS.paintInlineImageXObjectGroup, a => a[1].length]]);
// What a font's name says about it. Only whole parts count: Corsiva by Monotype is no typewriter, and Digital is not italic.
function fontStyle(name, o) {
  const thick = /(?<=[a-z\d,_-])(Black|Heavy|Demi)(?![a-z])/.test(name);
  return { i: !!o.italic || /italic|obliq|cmti|sfti/i.test(name) || /Ital(?![a-z])/.test(name), b: !!o.bold || thick || /bold|semib|demib|cmbx|sfbx/i.test(name), m: /mono(?!t[yo])|courier|consol|menlo|cmtt|sftt/i.test(name), d: /dingbat|wingding|webding/i.test(name), x: /CMMI|CMSY|CMEX|MSBM|MSAM|math/i.test(name), e: /CMEX|MathExt/i.test(name) };
}

// Some fonts keep small capitals, old figures and joined letters under private codes, which print as nothing elsewhere.
// Adobe's codes are the same in every font. Libertine and Biolinum, common in TeX books, have their own.
const OWN = new Map(), own = (at, l) => l.forEach((t, i) => OWN.set(at + i, t)), AZ = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'], NUM = [...'0123456789'];
own(0xe030, ['fb', 'ff', 'ffh', 'ffj', 'ffk', 'fft', 'fh', 'fj', 'fk', 'ft', 'ck', 'ch', 'tt', 'ct']); OWN.delete(0xe031); own(0xe048, ['Qu', 'Th', 'tz']); own(0xe051, AZ); OWN.set(0xe06d, '-').set(0xe0bd, '&').set(0xe042, 'tz').set(0xe00f, '0');
own(0xe070, [...'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖŒØÙÚÛÜÝÞŸ']); own(0xe097, [...'ĐĂĄĆČĎĘĚĞĹŁŃŇŊŐŔŘŚŞŠŢŦŮŰŹŻŽĽŤŢȘ']); for (const at of [0xe010, 0xe020, 0xe108, 0xe118]) own(at, NUM); for (const at of [0xe0c0, 0xe148]) own(at, AZ.map(c => c.toLowerCase()));
const plain = (t, own) => /[\ue000-\uf7ff]/.test(t) ? t.replace(/[\uf721-\uf77a\uf7a1-\uf7fe]/g, c => String.fromCharCode(c.charCodeAt() - 0xf700).toUpperCase()).replace(/[\ue000-\ue1ff]/g, c => own && OWN.get(c.charCodeAt()) || c) : t;

export class Source {
  constructor(pdf, info, task) {
    this.pdf = pdf; this.info = info; this.task = task;
    this.numPages = pdf.numPages;
    this.furniture = new Map(); // running heads and feet, seen page after page
    this.renders = new Map();
    this.bodySize = 0;
    this.texts = new Map();     // where the words are on each original page
    this.pitch = new Map();     // how wide the letters of each font are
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
        const operationsFilter = !gone.size ? null : (i, list) => { while (at.length <= i) { const k = at.length, f = list.fnArray[k]; at.push(f === OPS.showText ? [seen++] : Array.from({ length: IMAGES.get(f)?.(list.argsArray[k]) || 0 }, () => 'i' + shown++)); } return !at[i].length || !at[i].every(v => gone.has(v)); };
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
    this.lastBackdrop = null; const { figs, pics, grids, marks, bars } = this.figures(ol, vp, items), redo = () => this.figures(ol, vp, items);
    if (this.lastBackdrop === 'img') for (const t of items) t.st = { ...t.st, m: false }; // a scan's hidden text is often in a typewriter font
    this.texts.set(n, { w: vp.width, h: vp.height, items: items.map(({ str, x0, x1, y0, y1 }) => ({ str, x0, x1, y0, y1 })) });
    page.cleanup();
    return { n, w: vp.width, h: vp.height, items, figs, pics, grids, marks, bars, redo, backdrop: this.lastBackdrop, chars, unreadable: chars > 0 && junk / chars > 0.15 };
  }
  pieces(page, vp, tc, ol) {
    const styles = {}, drawn = ol && this.link(tc.items, ol); if (ol) this.measure(ol);
    for (const f of Object.keys(tc.styles)) {
      let name = tc.styles[f].fontFamily || '', o = {};
      try { if (page.commonObjs.has(f)) { o = page.commonObjs.get(f) || {}; name += ' ' + (o.name || ''); } } catch { /* unnamed font */ }
      styles[f] = fontStyle(name, o); styles[f].l = /libertin|biolinum/i.test(name); if (this.even(f)) { styles[f].m = true; styles[f].w = this.pitch.get(f).max / 1000; }
    }
    const items = [];
    let junk = 0, chars = 0;
    for (const [k, it] of tc.items.entries()) {
      if (!it.str || !it.str.trim()) continue;
      const own = styles[it.fontName]?.l, said = plain(it.str, own);
      const m = Util.transform(vp.transform, it.transform);
      const size = Math.hypot(m[2], m[3]);
      if (size < 2 || Math.abs(m[1]) > 0.15 * Math.hypot(m[0], m[1])) continue; // rotated side-notes
      chars += it.str.length;
      junk += (said.match(/[\u0000-\u0008\uE000-\uF8FF\uFFFD\u0590-\u08FF]/g) || []).length;
      // Trim padding spaces so the box covers the ink only.
      const sign = styles[it.fontName]?.d && /^[\p{L}\p{N}]$/u.test(it.str.trim()) ? '▪' : ''; // a font of signs, where a letter stands for an arrow or a tick
      const lead = it.str.length - it.str.trimStart().length, cw = it.width / it.str.length;
      const x0 = m[4] + lead * cw * 0.6;
      items.push({ str: sign || drawn?.[k].words && plain(drawn[k].words, own) || said.trim(), x0, x1: Math.max(x0 + 1, m[4] + it.width - (it.str.length - it.str.trimEnd().length) * cw * 0.6), base: m[5], y0: m[5] - size * 0.78, y1: m[5] + size * 0.22, size, st: styles[it.fontName] || {}, fn: it.fontName, ...drawn?.[k] });
      if (items.at(-1).st.e || it.str.trim() === '√' && items.at(-1).st.x) { // tall brackets and roots hang down from their line, and the wider they are the taller
        const t = items.at(-1), w = (t.x1 - t.x0) / size, k = /[()]/.test(t.str) ? [0.53, 0.66, 0.76] : /[[\]{}]/.test(t.str) ? [0.45, 0.5, 0.56] : null, h = k ? 1.2 + 0.6 * k.filter(v => w > v).length : t.st.e ? 1.6 : 1; t.y0 = t.base; t.y1 = t.base + size * h; t.base += size * (h / 2 + 0.25);
      }
      // A shadow is the same words printed twice, a hair apart. Only the top copy is kept.
      const top = items.at(-1), under = items.findLastIndex((o, i) => i < items.length - 1 && o.str === top.str && Math.abs(o.size - top.size) < 0.5 && Math.abs(o.x0 - top.x0) < size * 0.13 && Math.abs(o.base - top.base) < size * 0.13);
      if (under >= 0) { const [o] = items.splice(under, 1); if (top.ops) top.ops = [...top.ops, ...(o.ops || [])]; chars -= it.str.length; }
    }
    return { items, chars, junk };
  }
  // Program code is set in a font whose letters are all equally wide, whatever the font is called.
  measure(ol) {
    let font = ''; const stack = [];
    ol.fnArray.forEach((f, i) => {
      const a = ol.argsArray[i]; if (f === OPS.save) stack.push(font); else if (f === OPS.restore) font = stack.pop() ?? font; else if (f === OPS.setFont) font = a[0];
      else if (f === OPS.showText) { let p = this.pitch.get(font); if (!p) this.pitch.set(font, p = { min: Infinity, max: 0, slim: false, broad: false, cjk: false }); for (const g of a[0]) { const c = g?.unicode; if (!c || !c.trim() || !(g.width > 0)) continue; p.min = Math.min(p.min, g.width); p.max = Math.max(p.max, g.width); p.slim ||= /^[fijlrtI]$/.test(c); p.broad ||= /^[mwMWGOQD]$/.test(c); p.cjk ||= /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(c); } }
    });
  }
  // Only told once a slim and a broad letter have been seen. Chinese and Japanese books are set in even fonts too.
  even(font) { const p = this.pitch.get(font); return !!p && p.slim && p.broad && !p.cjk && p.max - p.min < 2; }
  // Which drawing steps printed each piece of text, and in what colour.
  link(items, ol) {
    const flat = t => t.normalize('NFKC').replace(/\s+/g, ''), shows = []; let col = '', k = 0; const stack = [];
    ol.fnArray.forEach((f, i) => { const a = ol.argsArray[i]; if (f === OPS.save) stack.push(col); else if (f === OPS.restore) col = stack.pop() ?? col; else if (f === OPS.setFillRGBColor) col = String(a.length > 1 ? [...a] : a[0]); else if (f === OPS.showText) shows.push({ k: k++, col, t: flat(a[0].map(g => g?.unicode || '').join('')), said: a[0].map(g => g?.unicode || '').join('') }); });
    if (shows.map(s => s.t).join('') !== items.map(t => flat(t.str || '')).join('')) return null;
    const out = []; let s = 0, used = 0;
    for (const it of items) { let left = flat(it.str || '').length; const ops = []; let c; const from = [s, used]; while (left > 0) { while (used >= shows[s].t.length) { s++; used = 0; } c ??= shows[s].col; if (ops.at(-1) !== shows[s].k) ops.push(shows[s].k); const take = Math.min(left, shows[s].t.length - used); left -= take; used += take; } const o = { ops, col: c }; if (/^(\S ){4,}\S$/.test((it.str || '').trim())) { let i = 0, said = ''; for (const k of shows.slice(from[0], s + 1).map(q => q.said).join('')) { const w = !k.trim(); if (!w) i++; if (i > from[1] && i <= from[1] + flat(it.str).length) said += k; } if (/\S{2}/.test(said)) o.words = said.replace(/\s+/g, ' ').trim(); } out.push(o); }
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
    const inside = (r, t) => { const x = (t.x0 + t.x1) / 2, y = (t.y0 + t.y1) / 2; return x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1; };
    const thin = this.deck ? [] : boxes.filter(b => !b.img && b.y1 - b.y0 < 1.8 && b.x1 - b.x0 > 3 && b.x1 - b.x0 < PW * 0.7), bars = new Set(thin.filter(b => halves(b, items)));
    const cells = boxes.filter(b => !b.img), words = items.filter(t => t.str.length > 24),
      // Not drawings: what every page has, the line under a link, and a panel of colour behind a text.
      plain = b => bars.has(b) || this.fixed?.has(spot(b)) || !b.img && (b.y1 - b.y0 < 2.5 && items.some(t => b.x0 > t.x0 - 3 && b.x1 < t.x1 + 3 && b.y0 > t.base - 1 && b.y0 < t.base + t.size * 0.35) || !this.deck && this.lastBackdrop === 'img' && b.y1 - b.y0 < PH * 0.5 && items.some(t => inside(b, t)) || !this.deck && area(b) > PW * PH * 0.06 && words.filter(t => t.x0 > b.x0 - 2 && t.x1 < b.x1 + 2 && t.y0 > b.y0 - 2 && t.y1 < b.y1 + 2).length > 2);
    const gather = (boxes, d = 7) => { const cl = [];
    for (let b of boxes) {
      if (!b.img && (b.x1 - b.x0 < 0.5 && b.y1 - b.y0 < 0.5)) continue;
      for (let k = cl.length - 1; k >= 0; k--) if (near(cl[k], b, d)) { const c = cl.splice(k, 1)[0]; b = { ...join(b, c), n: b.n + c.n, img: b.img || c.img, m: [...(b.m || [b]), ...(c.m || [c])] }; k = cl.length; }
      cl.push(b);
    } return cl; }, cl = gather(boxes.filter(b => !plain(b)));
    const find = (cl, own) => { const l = cl.filter(c => !c.img && c.n > 3 && c.x1 - c.x0 > 120 && c.y1 - c.y0 > 40).map(c => grid(c, own ? c.m : cells.filter(b => inside(c, b) || near(c, b, 0.5)), items)).filter(g => g && (!g.odd || !this.deck)); if (!this.deck) for (const g of l) g.ruled = ruled(g, cells); return l; };
    // Decoration close to a table hides it. The cells of a table touch each other, so it is looked for among what does.
    const grids = find(cl).flatMap(g => { if (!g.odd || g.ruled || g.x1 - g.x0 < PW * 0.95) return [g]; const l = find(gather(cells.filter(b => inside(g, b) && b.x1 - b.x0 < PW * 0.9 && b.y1 - b.y0 < PH * 0.8), 0.6), true).filter(g => g.ruled && g.C > 3 && g.R > 4 && items.filter(t => inside(g, t)).length > g.C * g.R * 0.3); return l.length ? l.map(g => ({ ...g, close: true })) : [g]; });
    // A table with words in it is never part of the template, even if every page has the same one.
    const own = grids.filter(g => g.y1 - g.y0 > PH * 0.12 && (!g.odd || g.ruled && items.filter(t => inside(g, t)).length > 3)), marks = boxes.filter(b => (!b.img || edgy(b, PW, PH)) && !own.some(g => b.x0 > g.x0 - 3 && b.x1 < g.x1 + 3 && b.y0 > g.y0 - 3 && b.y1 < g.y1 + 3)).map(spot);
    const figs = cl.filter(c => {
      const w = c.x1 - c.x0, h = c.y1 - c.y0;
      if (c.img) return w > 26 && h > 26;
      const t = items.filter(i => inside(c, i));               // a boxed paragraph is text, not a drawing
      if (c.n < 4 || w < 60 || h < 40 && !(h > 12 && t.length > 3 && t.every(i => i.str.length < 5) && c.m.filter(b => t.filter(i => inside(b, i)).length === 1).length > 3)) return false; // a row of boxes is one
      const long = t.filter(i => i.str.length > 34).reduce((s, i) => s + i.str.length, 0);
      return long < 160;
    });
    const pics = figs.flatMap(f => apart(f, items, gather));
    // Pull in short labels hugging the figure (axis ticks, callouts).
    for (const f of figs) for (let pass = 0; pass < 2; pass++) for (const t of items)
      if (t.str.length < 22 && !BULLET.test(t.str + ' ') && !/^(fig|table|plate|chart)/i.test(t.str) && !inside(f, t) && near(f, t, 9) && !items.some(o => o !== t && Math.abs(o.base - t.base) < 3 && o.x0 < t.x1 + 14 && t.x0 < o.x1 + 14 && o.str.length > 26 && !inside(f, o))) Object.assign(f, join(f, t));
    const outer = (f, i, all) => !all.some((g, j) => j !== i && area(g) > area(f) && inside(g, f));
    return { grids, marks, bars: thin, pics: pics.filter(f => outer(f, 0, pics) && !grids.some(g => inside(g, f))), figs: figs.map(f => ({ x0: Math.max(0, f.x0 - 3), y0: Math.max(0, f.y0 - 3), x1: Math.min(PW, f.x1 + 3), y1: Math.min(PH, f.y1 + 3), fig: true })).filter(outer) };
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
    this.first = []; let why; const get = n => this.raw(n).catch(e => { why = e; return null; }); // a broken page is passed over
    const hist = new Map(), seen = new Map();
    for (let n = 1; n <= Math.min(count, this.numPages); n++) {
      const r = await get(n); if (!r) continue; this.first[n] = r;
      for (const it of r.items) {
        const k = Math.round(it.size * 2) / 2; hist.set(k, (hist.get(k) || 0) + it.str.length);
        if (it.y1 < r.h * 0.1 || it.y0 > r.h * 0.9) { const s = furn(it); seen.set(s, (seen.get(s) || 0) + 1); }
      }
    }
    if (!this.first.some(Boolean)) throw why;
    // Lines, boxes and small signs in the same place on most pages belong to the template.
    const far = this.numPages > count + 8 ? [0.35, 0.55, 0.75, 0.95].map(f => Math.round(f * this.numPages)) : [], sample = this.first.filter(Boolean), found = []; for (const n of far) found.push(await get(n)); const late = found.filter(Boolean);
    const times = l => { const m = new Map(); for (const r of l) for (const k of new Set(r.marks)) m.set(k, (m.get(k) || 0) + 1); return m; }, all = times([...sample, ...late]), end = times(late);
    this.fixed = new Set([...all].filter(([k, c]) => c > 2 && c >= (sample.length + late.length) * 0.6 && (!late.length || end.get(k) > 1)).map(([k]) => k));
    this.bodySize = [...hist].sort((a, b) => b[1] - a[1])[0]?.[0] || 11;
    for (const [s, c] of seen) if (c >= 3) this.furniture.set(s, c);
    this.folios = folios([...this.first.map((r, n) => r && [n, r]).filter(Boolean), ...far.map((n, i) => found[i] && [n, found[i]]).filter(Boolean)]);
    if (isDeck(this.first.filter(Boolean))) { this.deck = new Deck(this); this.template = this.first.filter(p => p?.backdrop === 'img' && (p.items.length || p.pics.length)).length > 2; }
    for (const r of sample) { Object.assign(r, r.redo()); delete r.redo; }
    if (this.deck) await this.deck.learn(this.first);
  }

  async blocks(n) {
    const read = async n => (this.first ??= [])[n] ??= await this.raw(n), r = await read(n), next = this.deck && n < this.numPages ? await read(n + 1).catch(() => null) : null;
    delete this.first[n];
    if (this.deck && !r.unreadable) {
      r.photo = r.backdrop === 'img' && !this.template; const l = this.deck.blocks(r, next);
      // Where a slide has nothing else to print, the picture behind it is the slide.
      if (l.length || r.photo || r.backdrop !== 'img' || n === 1 && this.deck.lead || this.deck.buildsUp(r, next)) return l; r.photo = true; return this.deck.blocks(r, next);
    }
    const whole = [{ type: 'fig', page: n, rect: { x0: 0, y0: 0, x1: r.w, y1: r.h }, aspect: r.w / r.h, whole: true }];
    const edge = it => it.y1 < r.h * 0.1 || it.y0 > r.h * 0.9, stock = it => edge(it) && this.furniture.has(furn(it)), folio = it => FOLIO.test(it.str) && (edge(it) || this.folios?.some(y => Math.abs(y - it.base) < 2.5) && alone(it, r.items));
    // A page number stands by itself; a number or a letter close to other words is part of a line.
    const kept = new Set(r.items.filter(it => !stock(it) && !folio(it))), loose = r.items.filter(it => !kept.has(it) && it.str.length < 5);
    for (let grew = true; grew;) { grew = false; for (const it of loose) if (!kept.has(it) && [...kept].some(o => { const d = Math.max(o.size, it.size) * 0.7; return o.x0 < it.x1 + d && it.x0 < o.x1 + d && o.y0 < it.y1 + 1.2 && it.y0 < o.y1 + 1.2; })) { kept.add(it); grew = true; } }
    let items = r.items.filter(it => kept.has(it));
    r.figs = r.figs.filter(f => f.y0 < r.h * 0.85 || !r.items.some(t => near(f, t, 0)) || r.items.some(t => near(f, t, 0) && items.includes(t)));
    if (r.chars < 20 && r.marks.length > 150) return whole; // words drawn as shapes: there is nothing to set, so the page is shown as it is
    if (r.unreadable || !items.length && !r.figs.length) return r.chars || r.backdrop === 'img' ? whole : items.length ? whole : [];
    // Ruled tables: set as tables, or kept as pictures where cells are joined.
    const tables = r.grids.filter(g => g.ruled).map(g => ({ ...g, fig: true })), within = (g, t) => (t.x0 + t.x1) / 2 > g.x0 && (t.x0 + t.x1) / 2 < g.x1 && (t.y0 + t.y1) / 2 > g.y0 && (t.y0 + t.y1) / 2 < g.y1;
    r.figs = [...r.figs.filter(f => !tables.some(g => within(g, f))), ...tables.filter(g => g.close || !r.figs.some(f => area(f) > area(g) * 1.1 && within(f, g)))];
    const inFig = it => r.figs.some(f => (it.x0 + it.x1) / 2 > f.x0 && (it.x0 + it.x1) / 2 < f.x1 && (it.y0 + it.y1) / 2 > f.y0 && (it.y0 + it.y1) / 2 < f.y1);
    items = items.filter(it => !inFig(it));
    const body = this.bodySize;
    if (r.backdrop === 'img') for (const t of items) if (t.size > body * 0.7 && t.size < body * 1.4) t.size = body; // sizes read from a scan are rough
    if (!this.deck) items = columns(initials(items, body, this.first));
    // Notes in the margin, small and outside the column, are read after the text beside them.
    const notes = aside(items, body, r.w); if (notes.length) items = items.filter(t => !notes.includes(t));
    const sums = fractions(items, r.bars, body), out = []; items = sums.items;
    for (const g of regions([...items, ...r.figs, ...sums.figs], body)) {
      if (g.table) { const b = g.items.reduce(join); out.push(fig(n, { x0: Math.max(0, b.x0 - 5), y0: Math.max(0, b.y0 - 5), x1: Math.min(r.w, b.x1 + 5), y1: Math.min(r.h, b.y1 + 5) })); }
      else out.push(...paragraphs(g.items, body, n));
    }
    if (notes.length) { const last = out.at(-1), open = last?.type === 'p' && out.length > 1 && !TERMINAL.test(last.text); out.splice(open ? -1 : out.length, 0, ...paragraphs(notes, median(notes.map(t => t.size)), n).filter(b => b.text).map(b => ({ ...b, type: 'cap', text: (b.mark ? b.mark + ' ' : '') + b.text, runs: b.mark ? [{ t: b.mark + ' ', i: false, b: false }, ...b.runs] : b.runs, rag: true, align: undefined }))); }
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
  const odd = C > 1 && R > 3 && C < 13 && R < 61 ? { x0: xs[0], x1: xs[C], y0: ys[0], y1: ys[R], odd: true, C, R } : null;
  if (C < 2 || R < 2 || C > 12 || R > 60) return null; const rows = Array.from({ length: R }, () => Array.from({ length: C }, () => []));
  for (const t of items) { const y = (t.y0 + t.y1) / 2, x = t.x0 + 2, r = ys.findLastIndex(v => v <= y), q = xs.findLastIndex(v => v <= x); if (r >= 0 && r < R && q >= 0 && q < C) { if (t.x1 > xs[q + 1] + 6) return odd; rows[r][q].push(t); } }
  const used = rows.filter(r => r.some(q => q.length)), full = used.flat().filter(q => q.length).length; return used.length > 1 && full >= used.length * C * 0.6 && used.length >= R * 0.6 ? { x0: xs[0], x1: xs[C], y0: ys[0], y1: ys[R], rows: used, C, R } : odd;
}
const spot = b => [b.x0, b.y0, b.x1, b.y1].map(v => Math.round(v / 2)).join() + (b.img ? 'i' : ''), edgy = (b, W, H) => (b.x1 < W * 0.2 || b.x0 > W * 0.8 || b.y1 < H * 0.12 || b.y0 > H * 0.88) && area(b) < W * H * 0.05;
// In a real table the lines run all the way across, and close it at both sides.
function ruled(g, boxes) {
  const run = (l, a, b) => { let end = a, sum = 0; for (const [s, e] of l.sort((p, q) => p[0] - q[0])) { const from = Math.max(s, end), to = Math.min(e, b); if (to > from) { sum += to - from; end = to; } } return sum / (b - a); };
  const h = new Map(), near = boxes.filter(b => b.x1 > g.x0 - 3 && b.x0 < g.x1 + 3 && b.y1 > g.y0 - 3 && b.y0 < g.y1 + 3), at = (m, v, s) => { const k = [...m.keys()].find(q => Math.abs(q - v) < 3) ?? v; if (!m.has(k)) m.set(k, []); m.get(k).push(s); };
  for (const b of near) if (b.x1 - b.x0 > 8) { at(h, b.y0, [b.x0, b.x1]); if (b.y1 - b.y0 > 3) at(h, b.y1, [b.x0, b.x1]); }
  const side = x => run(near.filter(b => b.y1 - b.y0 > 3 && (Math.abs(b.x0 - x) < 3 || Math.abs(b.x1 - x) < 3)).map(b => [b.y0, b.y1]), g.y0, g.y1);
  const full = [...h.values()].filter(l => run(l, g.x0, g.x1) > 0.9).length; return full > 2 && full > h.size * 0.5 && side(g.x0) > 0.8 && side(g.x1) > 0.8;
}
const furn = it => it.str.replace(/\d+/g, '#').trim() + '@' + Math.round(it.y0 / 6);
const table = (page, g) => { const rows = g.rows.map(r => r.map(cell => { const lines = []; for (const t of [...cell].sort((a, b) => a.base - b.base || a.x0 - b.x0)) { const l = lines.findLast(l => Math.abs(l[0].base - t.base) < t.size * 0.45); if (l) l.push(t); else lines.push([t]); }
  const runs = []; for (const l of lines) l.sort((a, b) => a.x0 - b.x0).forEach((t, k) => { const sp = !runs.length ? '' : !k || t.x0 - l[k - 1].x1 > 0.13 * t.size ? ' ' : '', i = !!t.st.i, b = !!t.st.b, last = runs.at(-1); if (last && last.i === i && last.b === b) last.t += sp + t.str; else runs.push({ t: sp + t.str, i, b }); }); return { text: runs.map(q => q.t).join(''), runs }; })); return { type: 'table', page, text: rows.flat().map(c => c.text).join('\n'), rows }; };
const fig = (page, r) => ({ type: 'fig', page, rect: r, aspect: (r.x1 - r.x0) / (r.y1 - r.y0) });

// Page numbers stand by themselves at one height, a little inside the page in some books, and count up with the pages.
const FOLIO = /^[-–—\s]*(page\s*)?(\d{1,4}|[ivxl]{1,6})(\s*(of|\/)\s*\d+)?[-–—\s]*$/i, alone = (it, items) => !items.some(o => o !== it && o.y0 < it.y1 && it.y0 < o.y1);
const count = t => { const m = FOLIO.exec(t)?.[2].toLowerCase(); if (!m) return 0; if (/\d/.test(m)) return +m; const v = [...m].map(c => ({ i: 1, v: 5, x: 10, l: 50 })[c]); return v.reduce((a, x, i) => a + (x < v[i + 1] ? -x : x), 0); };
function folios(pages) {
  const at = new Map(), out = [];
  for (const [n, r] of pages) for (const it of r.items) if (FOLIO.test(it.str) && (it.y1 < r.h * 0.2 || it.y0 > r.h * 0.8) && alone(it, r.items) && !(it.y0 > r.h / 2 ? r.items.some(o => o.y0 > it.y1) : r.items.some(o => o.y1 < it.y0))) { const y = [...at.keys()].find(y => Math.abs(y - it.base) < 2.5) ?? it.base; at.set(y, [...at.get(y) || [], count(it.str) - n]); }
  for (const [y, l] of at) if (l.length > 2 && l.some((v, i) => l.indexOf(v) !== i)) out.push(y);
  return out;
}
// A big first letter that hangs down beside the first lines belongs to the word it begins, at the top.
function initials(items, body, pages) {
  let out = items;
  for (const c of items) {
    if (c.fig || !/^[“"‘'«]?\p{Lu}$/u.test(c.str || '') || c.size < body * 1.7) continue;
    const by = items.filter(t => t !== c && !t.fig && t.str && t.size < c.size * 0.6 && t.x0 > c.x0 && t.x0 - c.x1 < body * 1.2 && t.x0 - c.x1 > -body * 0.5 && t.base > c.base - c.size * 0.9 && t.base < c.base + body * 0.35), top = by.reduce((a, t) => !a || t.base < a.base ? t : a, null);
    if (!top || c.base - top.base < body * 0.7 || !by.some(t => Math.abs(t.base - c.base) < body * 0.35) || !/^\p{L}/u.test(top.str)) continue;
    // "A" and "I" may be words of their own: then the next word is one that is used elsewhere, and the two together are not.
    const next = /^\p{L}+/u.exec(top.str)[0].toLowerCase(), first = c.str.at(-1).toLowerCase(), words = new Set([items, ...(pages || []).filter(Boolean).map(r => r.items)].flat().filter(t => t !== top && t.str).flatMap(t => t.str.toLowerCase().match(/\p{L}+/gu) || []));
    const apart = /[aio]/.test(first) && next.length > 1 && words.has(next) && !words.has(first + next);
    out = out.filter(t => t !== c).map(t => t === top ? { ...t, str: c.str + (apart ? ' ' : '') + t.str, x0: c.x0, ops: [...(c.ops || []), ...(t.ops || [])] } : by.includes(t) && !by.some(o => o !== t && Math.abs(o.base - t.base) < 1 && o.x0 < t.x0) ? { ...t, x0: c.x0 } : t);
  }
  return out;
}
// A line of code printed in pieces is one line. Its letters stand on a grid, so each gap is a number of spaces,
// unless the page has columns of its own, which the text around the code never crosses.
function columns(items) {
  const code = items.filter(t => t.st?.m && !t.fig).sort((a, b) => a.base - b.base || a.x0 - b.x0); if (code.length < 2) return items;
  const prose = items.filter(t => t.str?.length > 30 && !t.st.m), gone = new Set(), made = new Map();
  for (let i = 0, last = null; i < code.length; i++) {
    const t = code[i], a = last && (made.get(last) || last), ch = t.size * (t.st.w || 0.6);
    if (a && Math.abs(a.base - t.base) < 1 && Math.abs(a.size - t.size) < 0.2 && t.x0 > a.x1 - 1) {
      const n = (t.x0 - a.x1) / ch, k = Math.round(n), clear = !items.some(o => o !== last && o !== t && !o.st?.m && o.x0 < t.x0 && o.x1 > a.x1 && o.y0 < t.base - 1 && o.y1 > t.base - 1);
      if (clear && Math.abs(n - k) < 0.12 && (!!a.st.b === !!t.st.b && !!a.st.i === !!t.st.i || !items.some(o => o.st && !o.st.m && Math.abs(o.base - t.base) < 1)) && (k < 3 || !prose.length || prose.some(p => p.x0 < a.x1 && p.x1 > t.x0))) { made.set(last, { ...a, str: a.str + ' '.repeat(k) + t.str, x1: t.x1, y0: Math.min(a.y0, t.y0), y1: Math.max(a.y1, t.y1) }); gone.add(t); continue; }
    }
    last = t;
  }
  return items.filter(t => !gone.has(t)).map(t => made.get(t) || t);
}

function aside(items, body, W) {
  const main = items.filter(t => Math.abs(t.size - body) < body * 0.08 && t.str.length > 12), at = (l, q) => [...l].sort((a, b) => a - b)[Math.floor(l.length * q)]; if (main.length < 8) return [];
  const x0 = at(main.map(t => t.x0), 0.1), x1 = at(main.map(t => t.x1), 0.9), out = items.filter(t => t.size < body * 0.87 && (t.x1 < x0 - 2 || t.x0 > x1 + 2));
  // Small words close beside the text on their line are part of it, however far it runs.
  const line = items.filter(t => !out.includes(t)), beside = (t, o) => o.y0 < t.y1 && t.y0 < o.y1 && Math.max(t.x0 - o.x1, o.x0 - t.x1) < Math.max(o.size, t.size) * 0.6;
  for (let k = 0; k < line.length; k++) for (const t of out.filter(t => beside(t, line[k]))) { out.splice(out.indexOf(t), 1); line.push(t); }
  return x1 - x0 > W * 0.4 && out.some(t => t.str.length > 3) ? out : [];
}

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
  const bw = 2, N = Math.ceil((X1 - X0) / bw) + 1, minGap = Math.max(9, body * 0.95), slim = Math.max(5, body * 0.55);
  let best = null;
  for (let i = 0; i < rows.length; i++) {
    const cov = new Uint8Array(N); let band = [];
    for (let j = i; j < rows.length; j++) {
      for (const it of rows[j].items) cov.fill(1, Math.max(0, Math.floor((it.x0 - X0) / bw)), Math.ceil((it.x1 - X0) / bw));
      band = band.concat(rows[j].items);
      const gaps = []; let run = 0, started = false;
      for (let k = 0; k < N; k++) { if (cov[k]) { if (started && run * bw >= slim) gaps.push({ x: X0 + (k - run / 2) * bw, slim: run * bw < minGap }); run = 0; started = true; } else run++; }
      if (!gaps.length) { if (cov.reduce((a, b) => a + b, 0) > N * 0.62) break; continue; } // one side may start higher
      if (best && band.length <= best.items.length) continue;
      const good = gaps.map(g => gutter(band, g.x, body, g.slim)).filter(Boolean);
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

function gutter(band, x, body, slim) {
  const side = f => {
    const it = band.filter(f), text = it.filter(t => !t.fig), lines = new Map();
    for (const t of text) { const k = [...lines.keys()].find(b => Math.abs(b - t.base) < body * 0.4) ?? t.base; lines.set(k, (lines.get(k) || 0) + t.str.length + 1); }
    return { rows: lines.size, avg: lines.size ? [...lines.values()].reduce((a, b) => a + b, 0) / lines.size : 0, figs: it.length - text.length, w: Math.max(...it.map(t => t.x1)) - Math.min(...it.map(t => t.x0)), marks: text.every(t => t.str.length < 4 || BULLET.test(t.str + ' ')) };
  };
  const L = side(t => t.x1 <= x + 1), R = side(t => t.x1 > x + 1);
  if (slim) return L.rows > 7 && R.rows > 7 && L.avg > 20 && R.avg > 20 ? { x } : null; // columns set close together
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
      const last = l.runs.at(-1), i = !!t.st.i, b = !!t.st.b, sup = prev && t.size < l.size * 0.76 && t.str.length < 8 && t.base < l.base - l.size * 0.15 ? (l.base - t.base) / l.size : 0;
      if (last && last.i === i && last.b === b && !last.sup === !sup) last.t += sp + t.str; else l.runs.push({ t: sp + t.str, i, b, ...(sup && { sup }) });
      prev = t;
    }
    l.text = l.runs.map(r => r.t).join('');
    l.bold = l.runs.every(r => r.b); l.mono = l.items.every(t => t.st.m);
  }
  // The right edge of the column is where its own words end: small ones may stick out of a line.
  const X0 = Math.min(...lines.map(l => l.x0)), X1 = Math.max(...lines.map(l => Math.max(...l.items.filter(t => t.size > l.size * 0.87).map(t => t.x1)))), W = X1 - X0;
  const lead = median(lines.slice(1).map((l, i) => (l.base - lines[i].base) / l.size).filter(v => v > 0.8 && v < 2.2)) || 1.25;
  const drop = median(lines.slice(1).map((l, i) => l.mono && lines[i].mono ? (l.base - lines[i].base) / l.size : 0).filter(v => v > 0.8 && v < 2.2)) || lead; // from one line of code to the next
  const leftEdge = median(lines.map(l => Math.round(l.x0)));
  const wide = lines.length >= 3;
  // A list of references: the first line of each entry stands out to the left, and the line above an inset one is full.
  const steps = lines.slice(1).map((l, i) => [lines[i], l]).filter(([a, b]) => b.x0 - a.x0 > b.size * 0.75 && b.x0 - a.x0 < b.size * 4 && Math.abs(a.x0 - X0) < b.size * 0.5), hung = steps.length > 2 && steps.filter(([a]) => a.x1 > X1 - W * 0.12).length > steps.length * 0.7 && lines.filter(l => l.x0 - X0 > l.size * 0.75).length > lines.length * 0.35;
  const out = []; let cur = null, pl = null;
  const seq = [...lines.map(l => ({ y: l.y0, l })), ...figs.map(f => ({ y: f.y0, f }))].sort((a, b) => a.y - b.y);
  // Bold lines that run on, or that begin or end in the middle of a sentence, are not a heading.
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].bold) continue; let z = i; while (lines[z + 1]?.bold && Math.abs(lines[z + 1].size - lines[i].size) < 0.5 && lines[z + 1].base - lines[z].base < lines[i].size * lead * 1.32 && lines[z].x1 > X1 - W * 0.12) z++;
    const t = lines.slice(i, z + 1).map(l => l.text).join(' '), solid = t.length < 120 && !/[.,;]$/.test(t) && !/^\p{Ll}/u.test(t) && t.split('(').length === t.split(')').length; for (; i <= z; i++) lines[i].head = solid; i--;
  }
  const headingish = l => l.size > body * 1.14 || l.bold && l.head;
  for (const { l, f } of seq) {
    if (f) { out.push(f.rows ? table(page, f) : { ...fig(page, f), ...(f.plain && { plain: true, box: { x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1 } }) }); cur = pl = null; continue; }
    const mark = !headingish(l) && BULLET.exec(l.text);
    let fresh = !cur, tight = false, indent = false;
    if (cur) {
      const gap = (l.base - pl.base) / l.size;
      indent = l.x0 - pl.x0 > l.size * 0.75 && l.x0 - leftEdge < l.size * 5 && Math.abs(pl.x0 - leftEdge) < l.size * 0.5;
      const first = l.text.split(/\s/)[0].length * l.size * 0.5;
      const short = wide && pl.x1 + first + l.size * 1.2 < X1 - W * 0.02;
      if (Math.abs(l.size - pl.size) > 0.12 * pl.size || headingish(l) !== headingish(pl) || l.mono !== pl.mono) fresh = true;
      else if (gap > lead * 1.32) fresh = true;
      else if (/([.·…]\s?){4,}\s*[\d–-]+$/.test(pl.text)) fresh = tight = true; // a line of a table of contents
      else if (hung && !mark) fresh = l.x0 - X0 < l.size * 0.5;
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
      if (last.i === first.i && last.b === first.b && !last.sup && !first.sup) { last.t += glue + first.t; cur.runs.push(...l.runs.slice(1)); }
      else { first.t = glue + first.t; cur.runs.push(...l.runs); }
      cur.lines.push(l);
    } else {
      cur = { type: 'p', page, runs: l.runs, lines: [l], tight, size: l.size };
      if (l.mono) { cur.type = 'code'; cur.indent = (l.x0 - X0) / l.size * 0.6 / (l.items[0].st.w || 0.6); cur.blank = !!pl?.mono && (l.base - pl.base) / l.size > drop * 1.6; }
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
      if (b.runs.length > 1 && /^[^\p{L}\p{N}(“"'‘¿¡§#$]$/u.test(b.runs[0].t.trim())) { b.runs[1].t = b.runs[0].t.trim() + ' ' + b.runs[1].t.trimStart(); b.runs.shift(); }
      const sign = /^[^\p{L}\p{N}(“"'‘¿¡§#$]\s+/u.exec(b.runs[0].t); if (sign) { b.runs[0].t = b.runs[0].t.slice(sign[0].length); b.text = t.slice(sign[0].length); } // a bullet before a heading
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
    if (!out[i].math && !out[i].plain) continue;
    let a = i, z = i; const tall = (p, q) => q.box && Math.max(p.box.y1, q.box.y1) - Math.min(p.box.y0, q.box.y0) > body * 18, stub = b => b && (b.plain && b.box || b.type === 'p' && (b.math || b.text.length < 7));
    while (stub(out[a - 1]) && !tall(out[z], out[a - 1])) a--; while (stub(out[z + 1]) && !tall(out[a], out[z + 1])) z++;
    const r = out.slice(a, z + 1).map(b => b.box).reduce(join), p = body * 0.35, top = out[a - 1]?.box?.y1 ?? 0, foot = out[z + 1]?.box?.y0 ?? Infinity;
    out.splice(a, z - a + 1, fig(page, { x0: r.x0 - p, y0: Math.min(r.y0, Math.max(r.y0 - p, top)), x1: r.x1 + p, y1: Math.max(r.y1, Math.min(r.y1 + p, foot)) })); out[a].plain = true; i = a;
  }
  return out.filter(b => b.type === 'fig' || b.text);
}
