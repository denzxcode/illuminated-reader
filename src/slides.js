// Reads slide decks. A slide is a few loose boxes, not a column of prose, so it
// gets its own reader: repeated headers go, titles become chapters and headings,
// bullets become lists, formulas stay whole, and each slide is kept together.
import { median, near, join } from './boxes.js';

const box = l => l.reduce(join), mid = r => (r.y0 + r.y1) / 2;
const key = t => t.toLowerCase().replace(/\d+/g, '#').replace(/[^\p{L}\p{N}#]+/gu, ' ').trim();
const LONE = /^[\u25A0-\u25B1\u25B4-\u25BC\u25BE-\u25FF\u2605\u2606\u2610-\u2612\u2713-\u2718\u2726-\u2767\u2794-\u27BE\u2B1B\u2B1C\u2B24\u0E4F\uF020-\uF0FF•◦▪▫●○■□◼◻◾▸◆➢➤▶►✓❖–—*·‣-]$/;
const MARK = /^\s*(?:([\u25A0-\u25B1\u25B4-\u25BC\u25BE-\u25FF\u2605\u2606\u2610-\u2612\u2713-\u2718\u2726-\u2767\u2794-\u27BE\u2B1B\u2B1C\u2B24\u0E4F\uF020-\uF0FF•◦▪▫●○■□◼◻◾▸◆➢➤▶►✓❖–—·‣]|\*(?!\*)|-(?![\d-])|\.(?=\p{Lu}\p{Ll}))\s*|(\(?\d{1,2}[.)]|[a-z][.)])\s+)(?=\S)/u;
const MATH = /[\u0391-\u03C9√∑∏∫∂∇∞≤≥±−×÷≈≠∝]/;
const DEFINES = /^\p{L}[^\s=]{0,2}\s*=\s*\p{L}{3}/u; // "v = velocity", a line of its own
const longWords = t => (t.match(/\p{L}{4,}/gu) || []).length;
const tidy = t => t.replace(/={1,}>/g, '→').replace(/-{3,}/g, '—').replace(/\s+([?!])/g, '$1').replace(/[ \t]+/g, ' ');

// Landscape pages with little on them.
export const isDeck = pages => pages.length > 2 && pages.filter(p => p.w / p.h > 1.15).length >= pages.length * 0.8 && median(pages.map(p => p.chars)) < 900;

// Pieces of text side by side on one line, with superscripts tucked in.
function segments(items) {
  const rows = [];
  for (const it of [...items].sort((a, b) => b.size - a.size || a.base - b.base)) {
    const small = rows.find(r => it.size < r.size * 0.76 && mid(it) > r.y0 - r.size * 0.3 && mid(it) < r.y1 + r.size * 0.25 && r.items.some(o => !o.sup && it.x0 - o.x1 > -2 && it.x0 - o.x1 < r.size * 0.4));
    if (small) { small.items.push({ ...it, of: it.of || it, sup: (small.base - it.base) / small.size || 0.01 }); continue; }
    const row = rows.find(r => Math.abs(r.base - it.base) < Math.min(r.size, it.size) * 0.3 && (it.size > r.size * 0.76 || LONE.test(it.str) && it.size > r.size * 0.5));
    if (row) row.items.push(it); else rows.push({ ...it, items: [it] });
  }
  const segs = [];
  for (const r of rows) {
    let s = null; const end = l => Math.max(...l.items.map(t => t.x1));
    for (const it of r.items.sort((a, b) => a.x0 - b.x0)) {
      const gap = s ? it.x0 - end(s) : 0, lone = s && s.items.length === 1 && LONE.test(s.items[0].str);
      if (s && (gap < r.size || lone && gap < r.size * 4)) { s.items.push(it); if (gap > r.size * 0.6 && !lone) s.cells++; } else segs.push(s = { base: r.base, size: r.size, items: [it], cells: 0 });
    }
  }
  return segs.map(finish);
}
function finish(s) { const first = s.items.find(t => !LONE.test(t.str)) || s.items[0]; Object.assign(s, box(s.items), { col: first.col, i: !!first.st.i }); s.text = s.items.map((t, k) => (k && !t.sup && t.x0 - s.items[k - 1].x1 > 0.13 * s.size ? ' ' : '') + t.str).join(''); return s; }

// Neighbours on one line that belong together although there is a wide gap.
function bridge(segs) {
  segs.sort((a, b) => a.x0 - b.x0);
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const a = segs[i], b = segs[j], gap = b.x0 - a.x1; if (Math.abs(a.base - b.base) > a.size * 0.3 || gap < 0 || gap > a.size * 2.5 || a.col !== b.col || a.i !== b.i || Math.abs(a.size - b.size) > a.size * 0.12) continue;
    if (segs.filter(s => s !== b && Math.abs(s.x0 - b.x0) < b.size * 0.5).length > 1) continue; // the start of a column of its own
    a.items.push(...b.items); a.cells += b.cells + 1; finish(a); segs.splice(j, 1); j = i;
  }
  return segs;
}

// Lines stacked under each other, split where a new thought starts.
function paragraphs(segs) {
  const stacks = [];
  for (const s of [...segs].sort((a, b) => a.base - b.base)) {
    const st = stacks.findLast(t => { const l = t.at(-1), d = (s.base - l.base) / s.size, x = MARK.exec(t.findLast(q => MARK.test(q.text))?.text || '') ? s.size * 2.2 : s.size; return Math.abs(l.size - s.size) < s.size * 0.12 && l.col === s.col && l.i === s.i && d > 0.7 && d <= 1.5 && (Math.abs(s.x0 - l.x0) < x || Math.abs(s.x0 + s.x1 - l.x0 - l.x1) < s.size * 1.2); });
    if (st) st.push(s); else stacks.push([s]);
  }
  const out = [];
  for (const st of stacks) {
    const right = Math.max(...st.map(s => s.x1)); let cur = null;
    st.forEach((s, k) => {
      const l = st[k - 1], w0 = s.text.split(/\s/)[0], word = w0.length * s.size * 0.5, again = l && w0.length > 3 && /^\p{Lu}/u.test(w0) && l.text.startsWith(w0 + ' '); // a row like the one above it
      const fresh = !cur || MARK.test(s.text) || DEFINES.test(s.text) || again || s.cells && l.cells || l.x1 + word + s.size * 0.8 < right && !/^\p{Ll}/u.test(s.text);
      if (fresh) out.push(cur = { lines: [s] }); else cur.lines.push(s);
    });
  }
  for (const p of out) { Object.assign(p, box(p.lines), { base: p.lines[0].base, size: p.lines[0].size, tx: p.lines[0].x0 }); p.text = tidy(p.lines.map(l => l.text).join(' ').replace(/(\p{L}-) (?=\p{Ll})/gu, '$1')); p.items = p.lines.flatMap(l => l.items); }
  return out;
}
function runsOf(p, plainBold) {
  const runs = []; let prev = null;
  for (const l of p.lines) l.items.forEach((t, k) => {
    const i = !!t.st.i, b = !!t.st.b && !plainBold, sup = t.sup || 0, last = runs.at(-1); let sp = prev ? k ? !t.sup && t.x0 - prev.x1 > 0.13 * l.size ? ' ' : '' : ' ' : '';
    if (!k && last && /\p{Ll}-$/u.test(last.t) && /^\p{Ll}/u.test(t.str)) sp = '';
    if (last && last.i === i && last.b === b && last.sup === sup) last.t += sp + t.str; else runs.push({ t: sp + t.str, i, b, sup }); prev = t;
  });
  for (const r of runs) r.t = tidy(r.t);
  return runs;
}

// Formulas: loose symbols close together, found by their characters and fonts.
function formulas(items) {
  const seed = new Set(items.filter(t => /^([\p{L}\d]{1,3}\s*)?=$/u.test(t.str) || MATH.test(t.str) && (longWords(t.str) < 2 || t.str.length < 24 && /^\S{1,3}\s*=/.test(t.str)))); if (!seed.size) return [];
  const fonts = new Map(); for (const t of items) { const f = fonts.get(t.fn) || [0, 0]; f[0]++; f[1] += t.str.length < 4; fonts.set(t.fn, f); }
  const mathy = t => { const f = fonts.get(t.fn); return f[1] / f[0] > 0.5; }, loose = t => !LONE.test(t.str) && (t.str.length < 4 && longWords(t.str) < 1 || mathy(t) && t.str.length < 24 && longWords(t.str) < 3);
  let groups = [...seed].map(t => [t]);
  const pool = new Set(items.filter(t => !seed.has(t) && loose(t))); let grew = true;
  while (grew) {
    grew = false;
    for (const g of groups) { const b = box(g), d = Math.min(30, Math.max(...g.map(t => Math.min(t.size, 48))) * 0.45); for (const t of pool) if (near(b, t, d)) { g.push(t); pool.delete(t); grew = true; } }
    for (let i = 0; i < groups.length; i++) for (let j = groups.length - 1; j > i; j--) { const a = box(groups[i]), b = box(groups[j]), s = Math.min(48, groups[i][0].size), row = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0; if (near(a, b, s * 0.5) || row && near(a, b, s * 3.2) && !items.some(t => !seed.has(t) && !groups[i].includes(t) && !groups[j].includes(t) && near(join(a, b), t, -2))) { groups[i].push(...groups.splice(j, 1)[0]); grew = true; } }
  }
  // Plain letters around an equals sign are a formula if some stand over others, as in a fraction.
  const over = g => g.some(e => e.str.endsWith('=') && g.some(a => a.base < e.base - e.size * 0.25 && g.some(b => b.base > e.base + e.size * 0.25 && b.base - a.base < e.size * 2.2 && Math.min(a.size, b.size) > Math.max(a.size, b.size) * 0.75 && Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0))));
  return groups.filter(g => (g.some(t => MATH.test(t.str)) || over(g)) && g.reduce((n, t) => n + t.str.length, 0) > 2 && !g.some(t => items.some(o => !g.includes(o) && longWords(o.str) && Math.abs(o.base - t.base) < t.size * 0.2 && (Math.abs(o.x0 - t.x1) < t.size * 3 || Math.abs(t.x0 - o.x1) < t.size * 3))));
}

// Program code: lines in a typewriter font, kept as they were typed. In a deck that
// uses such a font for everything, half the lines have to look like code as well.
function listings(items, all) {
  const rows = [], len = l => l.reduce((n, t) => n + t.str.length, 0);
  for (const t of [...items].sort((a, b) => a.base - b.base || a.x0 - b.x0)) { const r = rows.find(r => Math.abs(r[0].base - t.base) < t.size * 0.35); if (r) r.push(t); else rows.push([t]); }
  const lines = [], groups = [];
  for (const r of rows) { let l = null; for (const t of r.sort((a, b) => a.x0 - b.x0)) { const gap = l ? t.x0 - l.at(-1).x1 : 0; if (l && gap < t.size * (t.st.m && l.at(-1).st.m ? 8 : 1.5)) l.push(t); else lines.push(l = [t]); } }
  for (const l of lines) {
    if (len(l.filter(t => t.st.m)) < len(l) * 0.6 || !l[0].st.m) continue; const b = { ...box(l), items: l, base: l[0].base, size: median(l.map(t => t.size)) };
    const g = groups.findLast(g => { const p = g.at(-1); return b.base - p.base < b.size * 3.2 && Math.abs(b.size - p.size) < b.size * 0.15 && b.x0 < Math.max(...g.map(q => q.x1)) && b.x1 > Math.min(...g.map(q => q.x0)) - b.size * 6; }); if (g) g.push(b); else groups.push([b]);
  }
  const said = g => g.map(l => l.items.map(t => t.str).join(' ')); if (all) return groups.filter(g => said(g).filter(t => /[;{}]|[=!<>]=|\w\(.*\)|\w = \S/.test(t)).length >= g.length / 2);
  return groups.filter(g => g.length > 1 || len(g[0].items) > 9 && /[;{}()<>=]/.test(g[0].items.map(t => t.str).join('')));
}
const typed = (g, page) => { const x = Math.min(...g.map(l => l.x0)), lead = median(g.slice(1).map((l, i) => l.base - g[i].base)); return g.map((l, i) => { const text = l.items.map((t, k) => (k ? ' '.repeat(Math.max(0, Math.round((t.x0 - l.items[k - 1].x1) / (l.size * 0.6)))) : '') + t.str).join(''); return { type: 'code', page, text, runs: [{ t: text, i: false, b: false }], size: l.size, indent: (l.x0 - x) / l.size, blank: i > 0 && l.base - g[i - 1].base > lead * 1.6 }; }); };

// Reading order: across the slide in bands, and down each column of a band that has them.
function arrange(parts, S) {
  if (parts.length < 2) return parts;
  const byY = [...parts].sort((a, b) => a.r.y0 - b.r.y0), bands = []; for (const p of byY) { const l = bands.at(-1); if (l && p.r.y0 < l.y1 - 1) { l.p.push(p); l.y1 = Math.max(l.y1, p.r.y1); } else bands.push({ p: [p], y1: p.r.y1 }); }
  const split = l => { const s = [...l].sort((a, b) => a.r.x0 - b.r.x0), cols = []; let end = -1e9; for (const p of s) { if (p.r.x0 - end > S * 1.1) cols.push([p]); else cols.at(-1).push(p); end = Math.max(end, p.r.x1); } return cols; };
  const plain = l => l.sort((a, b) => Math.abs(a.y - b.y) < S * 0.45 ? a.x - b.x : a.y - b.y), out = [];
  for (let i = 0; i < bands.length;) {
    let j = i, best = null, l = []; for (; j < bands.length; j++) { if (best && (!bands[j].p.every(p => best.c.some(q => Math.abs(Math.min(...q.map(o => o.r.x0)) - p.r.x0) < S * 1.2) || best.c.every(q => { const b = box(q.map(o => o.r)); return p.r.x0 > b.x1 || p.r.x1 < b.x0; })) || j - i > 1 && bands[j].p.length < best.c.length && Math.min(...bands[j].p.map(p => p.r.y0)) - bands[j - 1].y1 > S * 2.2)) break; l = l.concat(bands[j].p); const c = split(l); const bridged = c.some(q => bands.slice(i, j + 1).some(b => split(b.p.filter(p => q.includes(p))).length > 1)); if (c.length < 2 || bridged) { if (l.length > 1 || best) break; continue; } if (!best || c.length >= best.c.length) best = { j, c }; else break; }
    if (!best) { out.push(...plain(bands[i].p)); i++; continue; }
    // Short lines level with each other in every column are a table without rules.
    const { c } = best, n = best.j - i + 1; if (n > 2 && c.every(q => q.length === n && q.every(p => p.words && !p.b.mark && p.b.text.length < 60)) && c[0].every((p, k) => c.every(q => Math.abs(q[k].r.base - p.r.base) < S * 0.4))) out.push({ grid: true, y: c[0][0].y, x: c[0][0].x, r: box(c.flat().map(p => p.r)), b: { type: 'table', page: c[0][0].b.page, text: c.flat().map(p => p.b.text).join('\n'), rows: c[0].map((_, k) => c.map(q => ({ text: q[k].b.text, runs: q[k].b.runs }))) } });
    else for (const q of c) out.push(...arrange(q, S)); i = best.j + 1;
  }
  return out;
}

export class Deck {
  constructor(src) { this.src = src; this.head = new Set(); this.top = new Map(); this.sections = new Set(); this.decor = new Set(); this.foot = new Map(); this.path = []; this.section = ''; this.title = ''; this.boldAll = false; }

  // Goes through the words of the whole deck once, to learn what repeats.
  async learn(first) {
    const { src } = this, N = Math.min(src.numPages, 150), all = new Map(), lead = new Map(), after = new Map(), rects = new Map(), pages = []; let bold = 0, chars = 0;
    for (let n = 1; n <= N; n++) pages.push(first[n] || await src.words(n).catch(() => null));
    const some = pages.find(Boolean); pages.forEach((p, i) => { if (!p) pages[i] = { n: i + 1, w: some.w, h: some.h, items: [], pics: [], chars: 0 }; }); // a broken slide counts as an empty one
    const letters = l => l.reduce((n, t) => n + t.str.length, 0), said = pages.flatMap(p => p.items); this.mono = letters(said.filter(t => t.st.m)) > letters(said) * 0.8;
    const coded = s => (this.mono ? /[;{}]/ : /[;{}()<>=]/).test(s.text) && s.items.every(t => t.st.m); // a line of program code is never a header
    const segs = pages.map(p => segments(p.items));
    segs.forEach((l, i) => { for (const k of new Set(l.filter(s => (s.y1 < pages[i].h * 0.25 || s.y0 > pages[i].h * 0.88) && !coded(s)).map(s => key(s.text) + '@' + Math.round(s.y0 / pages[i].h * 12)))) all.set(k, (all.get(k) || 0) + 1); });
    for (const [k, c] of all) if (k[0] !== '@' && c >= Math.max(3, N * (/@(1[01]|12)$/.test(k) ? 0.35 : 0.65))) this.head.add(k.split('@')[0]);
    // A section name that fills most of a deck sits under the real header, so it stays.
    for (const k of [...this.head]) { let below = 0, seen = 0; segs.forEach((l, i) => { const me = l.find(s => key(s.text) === k && s.y1 < pages[i].h * 0.25); if (!me) return; seen++; if (l.some(s => s.base < me.base - me.size * 0.5 && this.head.has(key(s.text)))) below++; }); if (below > seen / 2) this.head.delete(k); }
    segs.forEach((l, i) => { for (const k of new Set(l.filter(s => s.y0 > pages[i].h * 0.88).flatMap(s => s.text.split(/\s+[·|•]\s+/)).map(key))) this.foot.set(k, (this.foot.get(k) || 0) + 1); });
    segs.forEach((l, i) => {
      const t = l.filter(s => s.y1 < pages[i].h * 0.3 && !this.head.has(key(s.text)) && !MARK.test(s.text) && !coded(s) && s.text.length < 80).sort((a, b) => Math.round((a.base - b.base) / 12) || a.x0 - b.x0);
      t.forEach((s, k) => { const q = key(s.text); if (!q) return; this.top.set(q, (this.top.get(q) || 0) + 1); if (k) after.set(q, (after.get(q) || 0) + 1); else lead.set(q, (lead.get(q) || 0) + 1); });
    });
    for (const [k, c] of lead) if (c >= 3 && c < N * 0.9 && (after.get(k) || 0) < c * 0.25) this.sections.add(k);
    for (const p of first) if (p) { for (const t of p.items) { chars += t.str.length; if (t.st.b) bold += t.str.length; } for (const f of p.pics) { const k = this.spot(f); rects.set(k, (rects.get(k) || 0) + 1); } }
    this.boldAll = bold > chars * 0.6; for (const [k, c] of rects) if (c >= 4) this.decor.add(k);
    // A deck without a name of its own is called what its first slide says.
    const p = pages[0], open = paragraphs(bridge(segments(p.items))).filter(q => !MARK.test(q.text) && q.y1 < p.h * 0.88 && q.text.length < 90).sort((a, b) => b.size - a.size || a.base - b.base);
    if (open[0] && p.chars < 500) { this.lead = open[0].text; const sub = open.find(q => q !== open[0] && q.size > open[0].size * 0.7 && q.base > open[0].base); this.title = sub && (this.lead + sub.text).length < 80 ? `${this.lead}: ${sub.text}` : this.lead; }
  }
  spot(f) { return [f.x0, f.y0, f.x1, f.y1].map(v => Math.round(v / 4)).join(); }

  // Slides that only build up to the next one are left to the finished slide.
  buildsUp(r, next) {
    if (!next || !r.items.length) return false; const has = new Set(next.items.map(t => t.str + '@' + Math.round(t.x0 / 3) + ',' + Math.round(t.base / 3))), ids = new Set(next.pics.map(f => f.id + this.spot(f)));
    return r.items.every(t => has.has(t.str + '@' + Math.round(t.x0 / 3) + ',' + Math.round(t.base / 3))) && r.pics.every(f => f.img ? f.id && f.id[0] === 'g' && ids.has(f.id + this.spot(f)) : next.pics.some(g => near(f, g, 0))) && !r.photo && !r.grids.length;
  }

  blocks(r, next) {
    if (this.buildsUp(r, next)) return [];
    const { n, w: PW, h: PH } = r, known = t => /\p{L}/u.test(t) && this.head.has(key(t)), W = f => f.x1 - f.x0, items = [], words = [];
    const pics = r.pics.filter(f => !this.decor.has(this.spot(f))).map(f => ({ ...f }));
    const segs = segments(r.items), title = new Set(segs.filter(s => s.y1 < PH * 0.3 && !(s.items.every(t => t.st.m) && segs.some(q => q.y1 < s.y1 && q.size > s.size * 1.3)) && (this.top.get(key(s.text)) > 1)).flatMap(s => s.items));
    for (const s of segs) for (const t of s.items) if (!(known(s.text) || (s.y0 > PH * 0.88 || s.y1 < PH * 0.08) && /^[-–—\s]*(page\s*)?\d{1,4}(\s*(of|\/)\s*\d+)?[-–—\s]*$/i.test(s.text))) items.push(t);
    const cells = new Set(r.grids.flatMap(g => g.rows.flat(2))), foot = [];
    for (let i = items.length - 1; i >= 0; i--) if (cells.has(items[i].of || items[i])) items.splice(i, 1);
    // Axis ticks and callouts stay with a drawing; words that only cross a picture are set as text.
    for (const f of pics) if (!f.img) for (const t of items) if (!title.has(t) && t.str.length < 22 && !MARK.test(t.str) && near(f, t, 8)) Object.assign(f, join(f, t));
    // Words a picture was later laid over cannot be read on the slide, so the book prints them.
    const covered = t => t.ops?.length && pics.some(f => (f.m || [f]).some(b => b.img && b.at > Math.max(...t.ops) && Math.min(b.x1, t.x1) - Math.max(b.x0, t.x0) > W(t) * 0.5 && Math.min(b.y1, t.y1) - Math.max(b.y0, t.y0) > (t.y1 - t.y0) * 0.5));
    const inside = t => !title.has(t) && !covered(t) && pics.some(f => (Math.min(f.x1, t.x1) - Math.max(f.x0, t.x0)) > W(t) * 0.85 && Math.min(f.y1, t.y1) - Math.max(f.y0, t.y0) > (t.y1 - t.y0) * 0.95);
    const code = listings(items.filter(t => !inside(t) && !title.has(t)), this.mono), inCode = new Set(code.flatMap(g => g.flatMap(l => l.items)));
    const math = formulas(items.filter(t => !inside(t) && !covered(t) && !inCode.has(t))), inMath = new Set(math.flat());
    for (const t of items) if (!inside(t) && !inMath.has(t) && !inCode.has(t)) words.push(t);
    const kept = new Set([...inMath, ...items.filter(inside)].map(t => t.of || t)), hide = r.items.filter(t => !kept.has(t)).flatMap(t => t.ops || []);
    const fig = (b, o) => ({ type: 'fig', page: n, rect: b, aspect: (b.x1 - b.x0) / (b.y1 - b.y0), hide, slide: PW, ...o });
    // A formula is printed without a picture that only laps over its edge.
    const laps = b => { const l = pics.flatMap(f => (f.m || [f]).filter(i => i.img && i.k >= 0)).filter(i => near(i, b, 0) && (Math.min(i.x1, b.x1) - Math.max(i.x0, b.x0)) * (Math.min(i.y1, b.y1) - Math.max(i.y0, b.y0)) < W(i) * (i.y1 - i.y0) * 0.5); return l.length ? { hide: [...hide, ...l.map(i => 'i' + i.k)] } : {}; };
    const paras = paragraphs(bridge(segments(words))), parts = [], size = median(paras.flatMap(p => Array(Math.ceil(p.text.length / 8)).fill(p.size))) || 20;
    // The line at the foot of a slide: what every slide says goes, a source or a note stays.
    for (let i = paras.length - 1; i >= 0; i--) { const p = paras[i]; if (p.y0 < PH * 0.88 || p.size > size * 1.05) continue; const t = p.text.split(/\s+[·|•]\s+/), left = n === 1 ? t : t.filter(q => !paras.some(o => o !== p && key(o.text) === key(q)) && !(this.foot.get(key(q)) > 1) && !this.sections.has(key(q)) && key(q).replace(/^# /, '') !== this.section); paras.splice(i, 1); if (left.length) foot.unshift({ type: 'cap', page: n, runs: [{ t: left.join(' · '), i: false, b: false }], text: left.join(' · '), size: p.size, rag: true }); }
    for (const p of paras) { const m = MARK.exec(p.text); p.runs = runsOf(p, this.boldAll); if (m) { p.li = m[1] || m[2]; let cut = m[0].length; while (cut > 0 && p.runs.length) { const q = p.runs[0], c = Math.min(cut, q.t.length); q.t = q.t.slice(c); cut -= c; if (!q.t) p.runs.shift(); } p.text = p.text.slice(m[0].length); } }
    // Titles: whatever leads the slide, then names seen at the top of other slides too.
    const line = (a, b) => Math.abs(a.base - b.base) < 14 ? a.x0 - b.x0 : a.base - b.base, heads = [], small = []; let rest = paras.filter(p => p.text.trim()).sort(line);
    const wordy = rest.filter(p => /\p{L}{2}/u.test(p.text) && !p.li), lead1 = l => { const big = Math.max(0, ...l.map(p => p.size)); return big > size * 1.25 && l.find(p => p.size > big * 0.9); }, main = lead1(wordy.filter(p => p.lines[0].y1 < PH * 0.3)) || lead1(wordy), lone = main && !pics.length && !math.length && !code.length && !r.grids.length && rest.filter(p => p.base > main.base).length < 3;
    if (lone && rest[1] === main && /^\d{1,2}$/.test(rest[0].text.trim())) rest.shift(); // the number of a part, over its name
    // A small label above the title: the name of the section, usually.
    if (main && (main.lines[0].y1 < PH * 0.35 || lone)) while (rest[0] !== main && rest[0].size < main.size * 0.7 && rest[0].base < main.base && rest[0].text.length < 80 && !rest[0].li) small.push(rest.shift());
    const label = small.map(p => key(p.text).replace(/^# /, '')), known2 = small.findIndex((p, i) => this.sections.has(key(p.text)) || label[i] === this.section), divider = lone && rest[0] === main && !(known2 >= 0 && label[known2] === this.section) && n > 1 && main.size > size * 1.5 && main.lines[0].y1 > PH * 0.3;
    if (divider || n === 1 && lone && rest[0] === main) heads.push(rest.shift());
    while (!divider && rest.length && heads.filter(h => !this.sections.has(key(h.text))).length < 2) { const p = rest[0], to = heads.at(-1); if (to && /^→/.test(p.text) && Math.abs(to.base - p.base) < 14 && (to.text + p.text).length < 90) { to.text += ' ' + p.text; rest = rest.slice(1); continue; } const often = this.top.get(key(p.text)) > 1 || n === 1 && this.title.endsWith(p.text), row = heads.at(-1) && Math.abs(heads.at(-1).base - p.base) < 14; if (p.li || !/^[\p{L}\p{N}“‘"'¿(]/u.test(p.text) || row && !often || p.lines[0].y1 > PH * 0.3 || p.text.length > 100 || p.lines[0].cells > 1 && !p.text.includes('→') || heads.some(h => !this.sections.has(key(h.text))) && !often) break; heads.push(p); rest = rest.slice(1); }
    const out = [], body = rest, S = median(body.flatMap(p => Array(Math.ceil(p.text.length / 8)).fill(p.size))) || 20;
    for (const g of r.grids) parts.push({ y: g.y0, x: g.x0, r: g, grid: true, b: { type: 'table', page: n, text: '', rows: g.rows.map(q => q.map(t => { const ps = paragraphs(segments(t)), runs = ps.flatMap((p, i) => { const x = runsOf(p, this.boldAll); if (i && x[0]) x[0].t = ' ' + x[0].t; return x; }); return { text: runs.map(x => x.t).join(''), runs }; })) } });
    for (const p of parts) if (p.grid) p.b.text = p.b.rows.flat().map(q => q.text).join('\n');
    for (const g of math) { const b = box(g), p = Math.min(10, S * 0.3), q = { x0: Math.max(0, b.x0 - p), y0: Math.max(0, b.y0 - p), x1: Math.min(PW, b.x1 + p), y1: Math.min(PH, b.y1 + p) }; parts.push({ y: b.y0, x: b.x0, b: fig(q, { math: true, ...laps(q) }), r: b }); }
    for (const g of code) { const b = box(g); parts.push({ y: b.y0, x: b.x0, r: b, grid: true, b: typed(g, n) }); }
    if (r.photo) pics.push({ x0: 0, y0: 0, x1: PW, y1: PH, img: true });
    const caps = new Set();
    for (const f of pics) {
      const beside = body.filter(p => mid(p) > f.y0 && mid(p) < f.y1), over = body.filter(p => near(f, p, -1)), under = body.filter(p => p.y0 >= f.y1 - 2 && p.y0 < f.y1 + p.size * 1.3 && Math.abs(p.x0 + p.x1 - f.x0 - f.x1) < W(f) * 0.25 && p.text.length < 90);
      const cap = [over, under].find(l => l.length === 1 && !l[0].li && l[0].text.length < 90 && !caps.has(l[0]))?.[0]; if (cap) caps.add(cap);
      parts.push({ y: Math.max(f.y0, ...beside.filter(p => p !== cap).map(p => p.y0 + 1)), x: f.x0, b: fig({ x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1 }, { raster: !!f.img, ...(f.over?.length && { hide: [...hide, ...f.over] }) }), r: f, cap });
    }
    const steps = []; for (const x of body.filter(p => p.li).map(p => p.tx).sort((a, b) => a - b)) if (!steps.length || x - steps.at(-1) > S * 0.95) steps.push(x);
    const text = p => { const b = { type: 'p', page: n, runs: p.runs, text: p.text.trim(), size: p.size, rag: true, tight: true }; if (p.li) { b.type = 'li'; b.mark = p.li; b.deep = Math.min(2, Math.max(0, steps.findLastIndex(x => p.tx >= x - 1))); } return b; };
    for (const p of body) if (!caps.has(p)) parts.push({ y: p.y0, x: p.x0, b: text(p), r: p, words: true });
    parts.splice(0, parts.length, ...arrange([...parts], S));
    // The heading of a card, or of a group of points: larger than the words it introduces.
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i], nx = parts[i + 1]; if (!p.words || p.b.type !== 'p' || p.b.size < S * 0.98 || p.b.text.length > 70 || !nx) continue; const num = /^\d{1,2}$/.test(p.b.text);
      if (nx.words && p.b.size > S * 1.12 && nx.b.type === 'p' && nx.b.size >= S * 1.12 && nx.b.size < p.b.size * 0.9 && (p.b.text.length < 12) && nx.b.text.length < 60) { nx.b.text = p.b.text + (num ? '. ' : ' ') + nx.b.text; nx.b.runs = [{ t: nx.b.text, i: false, b: false }]; parts.splice(i--, 1); continue; }
      const face = q => q.r.items?.[0]?.fn, other = !nx.b.mark && p.b.text.length < 50 && !/[.,;:]$/.test(p.b.text) && face(p) && face(p) !== face(nx) && nx.b.size <= p.b.size * 1.02;
      if (nx.words && nx.b.text.length > p.b.text.length * 0.8 && (nx.b.size < p.b.size * 0.84 || other) || nx.grid) Object.assign(p.b, { type: 'h', level: 3, quiet: true });
    }
    // Pictures side by side on the slide stay side by side.
    for (let i = 0; i < parts.length - 1; i++) { const a = parts[i], b = parts[i + 1], both = Math.min(a.r.y1, b.r.y1) - Math.max(a.r.y0, b.r.y0); if (a.words || b.words || a.b.math || b.b.math || a.grid || b.grid || (a.b.pals?.length || 0) > 1 || both < Math.min(a.r.y1 - a.r.y0, b.r.y1 - b.r.y0) * 0.5 || near(a.r, b.r, -4)) continue; const [l, r] = a.r.x0 < b.r.x0 ? [a, b] : [b, a]; l.b.pals = [...(l.b.pals || []), r.b, ...(r.b.pals || [])]; delete r.b.pals; l.caps = [...(l.caps || [l.cap]), ...(r.caps || [r.cap])].filter(Boolean); l.r = join(l.r, r.r); parts.splice(i--, 2, l); }
    for (const p of parts) { out.push(...[p.b].flat()); for (const c of p.caps || []) out.push({ ...text(c), type: 'cap' }); if (p.cap && !p.caps) out.push({ ...text(p.cap), type: 'cap' }); }

    const h = (p, level) => ({ type: 'h', level, page: n, text: p.text.trim(), runs: p.runs, rag: true }), top = [];
    if (n === 1 && this.lead) { const i = heads.findIndex(p => p.text === this.lead); if (i >= 0 && this.src.named === this.title) { heads.splice(i, 1); if (!out.length && heads.every(p => this.title.endsWith(p.text))) return []; } if (!heads.length && !out.length) return []; }
    const lead = small.filter((p, i) => divider || i !== known2).map(p => ({ type: 'p', page: n, runs: p.runs.map(x => ({ ...x, i: true })), text: p.text, size: p.size, rag: true, tight: true }));
    if (divider) { this.path = []; this.section = key(heads[0].text); top.push(h(heads.shift(), 1)); }
    else if (known2 >= 0 && label[known2] !== this.section) { const s = small[known2], t = s.text.replace(/^\d{1,2}\s*[·.:|–—-]\s*/, ''); this.section = label[known2]; this.path = []; top.push(h({ ...s, text: t, runs: [{ t }] }, 1)); }
    if (heads.length && this.sections.has(key(heads[0].text))) { const s = heads.shift(); if (key(s.text) !== this.section) { this.section = key(s.text); this.path = []; top.push(h(s, 1)); } }
    else if (heads.length === 1 && n > 1 && !parts.length) { this.path = []; this.section = key(heads[0].text); top.push(h(heads.shift(), 1)); } // a divider slide
    heads.forEach((p, i) => { const k = key(p.text); if (this.path[i] === k) return; this.path = this.path.slice(0, i); this.path[i] = k; top.push(h(p, i ? 3 : 2)); });
    const list = [...top, ...lead, ...out, ...foot]; if (list.length) list[0].start = list; return list;
  }
}
